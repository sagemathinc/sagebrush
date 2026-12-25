// Functions compiled without a marker, behind a switch that is off (design/jit-auto.md). src/emit.ts puts a look at
// the function's `Hot` in front of those that pass the source filter (watch.ts):
//
// - cold: the interpreter runs, and its time is added up;
// - hot: the next call with arrays and numbers is compiled, in the exact mode;
// - now and then a call runs both ways, and the interpreter's result is the one returned. If they differ, the function
//   is the interpreter's for good, and a report is kept on this machine.
import { R } from "../runtime/index";
import * as Obj from "../runtime/object";
import { NDArray } from "../runtime/numpy";
import { autos, newDispatcher, plain, type Dispatcher } from "./state";
import { typeOf, unfit } from "./types";
import type { Held } from "./emit-js";
import type * as Jit from "./compiler";

/** Milliseconds in the interpreter before a function is hot. */
const HOT = 2;
/** An argument of more elements makes it hot at once. */
const LARGE = 1000;
/** Calls in a row without arguments a compiled function takes, before it is left alone. */
const MISSES = 8;
/** A check may cost this part of the time saved so far. */
const CHECK = 0.01;
/** How much faster a compiled call is taken to be until a check has measured it. */
const ASSUMED = 5;
/** The time saved by a compiled call counts as at least this part of its own: where it gains next to nothing, the next check must come too. */
const LEAST = 0.5;
/** A check of a call shorter than this (ms), both ways, times it so many times each way. */
const SHORT = 0.02, TIMES = 8;

/** (check: Infinity, every call is checked) */
export const tuning = { hot: HOT, check: CHECK };
let compiler: () => typeof Jit | null = () => null;
export const setCompiler = (f: typeof compiler) => { compiler = f; };

/** It has been asked for, and is there. */
let ready = false;

export class Hot {
  on = true;
  readonly d: Dispatcher;
  private ms = 0;
  private start = 0;
  private misses = 0;
  private saved = 0;
  /** The body repeats a compiled call, to be timed against it (wide.ts). */
  private again: Dispatcher["repeat"];
  private ratio = ASSUMED;
  checks = 0;
  /** What a check found. */
  differs: string | null = null;
  constructor(readonly f: any) {
    this.d = newDispatcher(f);
    this.d.exact = true;
    autos.set(f, this.d);
  }
  /** A call with these arguments: its result; true, the function's body runs and `leave` ends it; null, it just runs. */
  enter(args: any[]): { value: any } | true | null {
    if (plain.on) return null;
    if (this.ms < tuning.hot && !args.some(x => x instanceof NDArray && x.size > LARGE)) {
      // (the calls it makes of itself are part of this one)
      this.on = false;
      this.start = performance.now();
      return true;
    }
    const { d } = this, before = d.deopts;
    // (a call it would refuse for an argument does not load the compiler, nor make it read the function)
    const at = ready && d.specs.size ? -1 : args.findIndex(x => typeOf(x) === null);
    if (at >= 0) {
      if (d.unfit.size < 4) d.unfit.add(unfit(d, args, at));
      return this.miss();
    }
    const jit = compiler();
    if (jit === null) return null;
    ready = true;
    const t0 = performance.now(), check = tuning.check === Infinity ? Infinity : this.saved * tuning.check, kept: { held: Held | null } = { held: null };
    const r = jit.tryCall(d, args, make => {
      const t = performance.now() - t0;
      // (a check costs the interpreter's time and the compiled call's)
      if (check >= t * (this.ratio + 1)) (kept.held = make()).ms = t;
      else this.saved += t * Math.max(this.ratio - 1, LEAST);
    });
    if (r && kept.held) return this.compare(args, kept.held);
    if (r) { this.misses = 0; return r; }
    this.start = 0;
    if (d.repeat) {
      this.again = d.repeat;
      d.repeat = undefined;
      this.on = false;
      this.start = performance.now();
      return true;
    }
    if (d.deopts !== before) { this.on = false; return true; }
    return this.miss();
  }
  private miss(): null {
    if (++this.misses >= MISSES && ![...this.d.specs.values()].some(s => s.code)) this.on = false;
    return null;
  }
  leave() {
    const ms = this.start && performance.now() - this.start;
    this.ms += ms;
    this.again?.(ms);
    this.again = undefined;
    this.start = 0;
    this.on = this.differs === null;
  }
  private compare(args: any[], held: Held): { value: any } {
    this.on = false;
    this.checks++;
    held.undo();
    const t0 = performance.now();
    let value: any;
    plain.on = true;
    try { value = this.f(...args); } catch (e) {
      plain.on = false;
      // (Stop, or a limit reached, says nothing about the result)
      const { T } = Obj;
      if (!Obj.isinstance(e, T.Exception) || Obj.isinstance(e, T.MemoryError) || Obj.isinstance(e, T.RecursionError)) { this.on = true; throw e; }
      this.wrong("the compiled code gave a result where Python raises " + Obj.typeName(e), args);
      throw e;
    }
    plain.on = false;
    let t = performance.now() - t0;
    const why = held.differs(value);
    if (why !== null) this.wrong(why, args);
    else {
      this.saved = 0;
      const short = held.pure && t < SHORT && held.ms < SHORT && tuning.check !== Infinity;
      if (short) t = this.shortest(args, held, t);
      this.on = true;
      // (half the last measurement: one slow moment is not the rule. The shortest of several says enough, once the
      //  engine has compiled both, which the first checks come too early for)
      const measured = t / Math.max(held.ms, 1e-4);
      this.ratio = short && this.checks > 2 ? measured : (this.ratio + measured) / 2;
      if (this.ratio < 1 && tuning.check !== Infinity) this.on = false;
    }
    return { value };
  }
  /**
   * One call of a microsecond says little: the interpreter's comes after hundreds of compiled ones and takes several
   * times as long as when it is in use. So both are run again, each several times in a row, and the shortest of each counts.
   */
  private shortest(args: any[], held: Held, t: number): number {
    const begin = performance.now();
    plain.on = true;
    try {
      for (let i = 0; i < TIMES; i++) {
        const t0 = performance.now();
        this.f(...args);
        t = Math.min(t, performance.now() - t0);
      }
    } finally { plain.on = false; this.on = true; }
    // (the whole of a compiled call: also what giving its result back takes)
    const jit = compiler()!;
    let ms = Infinity;
    for (let i = 0; i < TIMES; i++) {
      const t0 = performance.now();
      if (jit.tryCall(this.d, args)) ms = Math.min(ms, performance.now() - t0);
      this.d.repeat = undefined;
    }
    if (ms < Infinity) held.ms = ms;
    // (it counts as part of the check: the next one is that much later)
    this.saved = (begin - performance.now()) / CHECK;
    return t;
  }
  private wrong(why: string, args: any[]) {
    this.on = false;
    this.differs = why;
    const { d } = this;
    d.wrong = true;
    const types = args.map(x => x instanceof NDArray ? `${x.ndim}-D array of ${x.dt.name}` : Obj.typeName(x)).join(", ");
    const text = `The compiled form of ${d.py.__qualname__}(${types}) gave another result than Python.\n${why}\n` +
      `Python's result was used. The function runs as ordinary Python from now on.\n\n${compiler()!.sourceOf(d) ?? ""}\n`;
    problems.push(text);
    let where = "_njit.report() shows it";
    try { where = keep.report?.(text) ?? where; } catch {}
    R.jitProblem?.(`${d.py.__qualname__} is no longer compiled: a check found a result that differs from Python's, which was used. Nothing was sent anywhere; ${where}.`);
  }
}
/** Where a report is kept: set where there is a disk (src/compile.ts). It returns what to tell the person. */
export const keep: { report: ((text: string) => string) | null } = { report: null };
export const problems: string[] = [];
const all = new Set<WeakRef<Hot>>();
const remove = new FinalizationRegistry<WeakRef<Hot>>(ref => all.delete(ref));
export const watched = () => [...all].map(r => r.deref()).filter((h): h is Hot => h !== undefined);

R.hot = (f: any) => {
  const h = new Hot(f);
  f.$hot = h;
  const ref = new WeakRef(h);
  all.add(ref);
  remove.register(h, ref);
};
