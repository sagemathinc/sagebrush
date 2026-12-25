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

/** (check: Infinity, every call is checked) */
export const tuning = { hot: HOT, check: CHECK };
let compiler: () => typeof Jit | null = () => null;
export const setCompiler = (f: typeof compiler) => { compiler = f; };

/** The names of the classes written in Python whose objects a compiled function takes: NumPy's numbers, and Sage's
 *  rationals (as ints, when they are whole). */
const TAKEN = /(^|\.)(bool_?|int32|int64|float32|float64|Rational)$/;
/** Surely no argument of a compiled function (rt.ts's typeOf decides the rest): text, a function, a list, a dict, an
 *  object of the person's own class. Told without the compiler, which a program of only such calls then never loads. */
export function never(x: any): boolean {
  if (typeof x !== "object" || x === null) return typeof x === "string" || typeof x === "function" || x === undefined;
  if (Array.isArray(x)) return !(x as any).$t;
  if (x instanceof Obj.PyDict) return true;
  return !(x instanceof NDArray) && (Obj.typeOf(x) as any)?.$heap === true && !TAKEN.test(Obj.typeName(x));
}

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
    const { d } = this, before = d.deopts, at = args.findIndex(never);
    if (at >= 0) {
      if (d.unfit.size < 4) d.unfit.add(`${d.py.$sig?.args[at] ?? "an argument"} is of type ${Obj.typeName(args[at])}, which is not supported`);
      return this.miss();
    }
    const jit = compiler();
    if (jit === null) return null;
    const t0 = performance.now(), check = tuning.check === Infinity ? Infinity : this.saved * tuning.check, kept: { held: Held | null } = { held: null };
    const r = jit.tryCall(d, args, make => {
      const t = performance.now() - t0;
      // (a check costs the interpreter's time and the compiled call's)
      if (check >= t * (this.ratio + 1)) (kept.held = make()).ms = t;
      else this.saved += t * (this.ratio - 1);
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
    const t = performance.now() - t0, why = held.differs(value);
    if (why !== null) this.wrong(why, args);
    else {
      this.on = true;
      this.saved = 0;
      // (half the last measurement: one slow moment is not the rule)
      this.ratio = (this.ratio + t / Math.max(held.ms, 1e-4)) / 2;
      if (this.ratio < 1 && tuning.check !== Infinity) this.on = false;
    }
    return { value };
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
