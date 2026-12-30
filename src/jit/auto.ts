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
import { fpWatching } from "../runtime/ops";
import { auto, autos, newDispatcher, plain, watch, type Dispatcher } from "./state";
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
/** A check of a call shorter than this (ms), both ways, times several in a row each way: so many, or more by a coarse clock. */
const SHORT = 0.02, TIMES = 8, MOST = 4096;
/** ... also where the compiled call alone took longer, up to this (ms): the machine may have done something else in between. */
const PAUSE = 20;
/** The interpreter runs so long (ms) before some checks, so that its time can decide. */
const WARM = 2;
/** They take at least so many steps of the clock. */
const STEPS = 4;
/** A call of less than this part of the average compiled call does not say whether the function gains. */
const TYPICAL = 0.5;
/**
 * Nor does a call when calls LONGER times as long, or more, took this part of the compiled time: what they gain is
 * more than it loses.  (50 calls of a microsecond and one of 50 have an average of 2, of which the short one is half)
 */
const LONGER = 4, SHARE = 0.25;
/** So many checked calls in a row, each of the usual length and slower compiled than in the interpreter, leave a function to the interpreter. */
const LOSSES = 3;

/** The step of the clock in ms: far below a microsecond in Node, 5 to 100 microseconds in a browser. */
let step = 0;
function clockStep(): number {
  for (let i = 0; !step || i < 3; i++) {
    const a = performance.now();
    let b = a;
    while (b === a) b = performance.now();
    step = step ? Math.min(step, b - a) : b - a;
  }
  return step;
}
/** From here on (ms) a call is much longer than one of `ms`, and longer than one step of the clock (as last measured: every compiled call asks). */
const muchLonger = (ms: number) => Math.max(LONGER * ms, 1.5 * step);
/** The lengths of calls are kept in classes, four to each doubling of the nanoseconds. */
const CLASSES = 128;
function classOf(ms: number): number {
  const ns = Math.max(4, Math.min(ms * 1e6, 2 ** 31 - 1)) | 0, e = 31 - Math.clz32(ns);
  return 4 * e + (ns >> e - 2 & 3);
}
/** The end of a class in ms. */
const classEnd = (b: number) => (5 + (b & 3)) * 2 ** ((b >> 2) - 2) / 1e6;
/** The time of one call of `run`, the shorter of two rounds, and that of all of them. null where the clock is too coarse to tell. */
function timed(run: () => void): { one: number; all: number } | null {
  const enough = STEPS * clockStep();
  for (let n = TIMES, first = 0, runs = 0; n <= MOST;) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) run();
    const ms = performance.now() - t0;
    runs += n;
    if (first) {
      const one = Math.min(first, ms) / n;
      return { one, all: one * runs };
    }
    if (ms >= enough) first = ms;
    else n *= 4;
  }
  return null;
}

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
  /** The compiled calls after the first check and their time; halved when a check of a typical call has said something. */
  private calls = 0;
  private spent = 0;
  /** That time by the length of a call (classOf). */
  private lengths: number[] | null = null;
  /** The compiled time of the call that was timed last in a check. */
  private timedMs = 0;
  /** So many long calls are taken as they are, before one is run again; and how many the next time one was long again. */
  private believe = 0;
  private believed = 1;
  /** A check runs compiled calls to time them. */
  private timing = false;
  /** The check before which the interpreter runs a while. */
  private warm = 3;
  /** The body repeats a compiled call, to be timed against it (wide.ts). */
  private again: Dispatcher["repeat"];
  private ratio = ASSUMED;
  /** Checked calls in a row that were slower compiled, and the compiled time of the last: until it is clear, the next call of about that length is checked too. */
  private losses = 0;
  private lossMs = 0;
  /** The compiled calls before the first check, without the one that compiled, and their time, by length too. */
  private early = { calls: -1, spent: 0, lengths: Array(CLASSES).fill(0) as number[] };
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
    if (plain.on || fpWatching.on || !watch.on) return null;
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
    let doubt = 0;
    const r = jit.tryCall(d, args, make => {
      if (this.timing) return;
      const t = performance.now() - t0;
      // (a check costs the interpreter's time and the compiled call's)
      // (not the first: it compiled, and may have loaded the compiler)
      if (this.checks > 0) {
        if (this.timedMs > 0 && t < PAUSE && t >= muchLonger(this.timedMs) && --this.believe < 0 && this.repeats(args, make)) doubt = t;
        else this.count(t);
      } else if (++this.early.calls > 0) {
        this.early.spent += t;
        this.early.lengths[classOf(t)] += t;
      }
      // (no time at all: the clock has not moved. Over many calls the times still add up)
      // (nor is a loss followed by a check of a call that is much longer than it: that would cost its time in the interpreter)
      const again = this.losses > 0 && t >= this.lossMs / LONGER && t <= this.lossMs * LONGER;
      if (check === Infinity || again || t > 0 && check >= t * (this.ratio + 1)) (kept.held = make()).ms = t;
      else this.saved += t * Math.max(this.ratio - 1, LEAST);
    });
    if (doubt) this.count(this.shortest(args, doubt));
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
      const average = this.spent / (this.calls || 1), losses = this.losses;
      this.saved = this.losses = 0;
      // (one step of a coarse clock can be a very short call)
      const short = tuning.check !== Infinity && t < Math.max(SHORT, 2 * clockStep());
      if (held.pure && short && held.ms < PAUSE) {
        const both = this.bothTimes(args);
        if (both) this.timedMs = both.compiled;
        // (small calls are checked first, and large ones may be what the function is for)
        if (both && both.compiled >= average * TYPICAL && this.longer(both.compiled) <= this.spent * SHARE) {
          const measured = both.python / both.compiled;
          // (the first checks come before the engine has compiled both)
          this.ratio = this.checks > 2 ? measured : (this.ratio + measured) / 2;
          this.spent /= 2;
          this.calls /= 2;
          if (this.lengths) for (let b = 0; b < CLASSES; b++) this.lengths[b] /= 2;
        }
      } else {
        const measured = t / Math.max(held.ms, 1e-4);
        // (half the last one: one call is not the rule. The first replaces what was only assumed)
        const half = (this.ratio + measured) / 2;
        if (short) this.ratio = half;
        else if (!this.usual(held.ms)) this.ratio = Math.max(half, 1);
        else if (measured >= 1) this.ratio = this.checks === 1 ? measured : half;
        else {
          // (one call can be of another kind than most: a search that ends at once)
          this.losses = losses + 1;
          this.lossMs = held.ms;
          this.ratio = this.losses >= LOSSES ? measured : Math.max(half, 1);
        }
      }
      this.on = true;
      if (this.ratio < 1 && tuning.check !== Infinity) this.on = false;
    }
    return { value };
  }
  /** Whether the call can be run again unseen. `make` copies the arrays it used, so one given an array isn't asked, and after a no the next ones wait. */
  private repeats(args: any[], make: () => Held): boolean {
    if (args.some(x => x instanceof NDArray)) return false;
    if (make().pure) return true;
    this.believed = Math.min(this.believed * 2, 1024);
    this.believe = this.believed - 1;
    return false;
  }
  private count(t: number) {
    this.calls++;
    this.spent += t;
    (this.lengths ??= Array(CLASSES).fill(0))[classOf(t)] += t;
  }
  /**
   * A compiled call took `t`, much longer than the one timed last. It may do more; or a busy machine did something else
   * in between, which can be most of the time. So it is run again, twice at most: the shortest time is its own. Where
   * such calls are long again, this is done for one in 2, 4, 8, ... of them.
   */
  private shortest(args: any[], t: number): number {
    const { d } = this, { jit, python, bigints } = d, least = muchLonger(this.timedMs);
    this.timing = true;
    try {
      for (let i = 0; i < 2 && t >= least; i++) {
        const t0 = performance.now(), before = d.jit;
        this.f(...args);
        if (d.jit === before + 1) t = Math.min(t, performance.now() - t0);
      }
    } finally {
      this.timing = false;
      // (nobody has seen these results: they are not counted)
      d.jit = jit;
      d.python = python;
      d.bigints = bigints;
    }
    this.believed = t >= least ? Math.min(this.believed * 2, 1024) : Math.max(this.believed / 2, 1);
    this.believe = this.believed - 1;
    return t;
  }
  /** The compiled time in calls that were much longer than one of `ms` (a class that such calls share with shorter ones counts). */
  private longer(ms: number, lengths = this.lengths): number {
    const least = muchLonger(ms);
    let sum = 0;
    for (let b = 0; lengths && b < CLASSES; b++) if (classEnd(b) >= least) sum += lengths[b];
    return sum;
  }
  /** Whether a call that took `ms` compiled is not a small one among larger ones, those before the first check included. */
  private usual(ms: number): boolean {
    const { early } = this, spent = this.spent + early.spent, calls = this.calls + Math.max(early.calls, 0);
    return ms * calls >= spent * TYPICAL && this.longer(ms) + this.longer(ms, early.lengths) <= spent * SHARE;
  }
  /**
   * One call of a microsecond says little: the interpreter's comes after hundreds of compiled ones and takes several
   * times as long as when it is in use. So both are run again, each several times in a row.
   */
  private bothTimes(args: any[]): { python: number; compiled: number } | null {
    const { d } = this, { jit, python: runs, bigints } = d;
    let python: ReturnType<typeof timed>, begin = performance.now();
    plain.on = true;
    try {
      // (at the checks 3, 6, 12, 24, ...: the engine compiles the interpreter's code only after some use, and it can be
      //  three times as fast then)
      if (this.checks >= this.warm) {
        this.warm *= 2;
        while (performance.now() - begin < WARM) for (let i = 0; i < TIMES; i++) this.f(...args);
        begin = performance.now();
      }
      python = timed(() => this.f(...args));
    } finally {
      plain.on = false;
      this.on = true;
    }
    // (the whole of a compiled call, as a caller makes it: with the look in front of it)
    let compiled: ReturnType<typeof timed> = null, calls = 0;
    this.timing = true;
    try { if (python) compiled = timed(() => { calls++; this.f(...args); }); } finally { this.timing = false; }
    const ok = d.jit - jit === calls;
    // (nobody has seen these results: they are not counted)
    d.jit = jit;
    d.python = runs;
    d.bigints = bigints;
    // (it counts as part of the check: the next one is that much later. The calls' own time does, not what a busy
    //  machine did in between)
    this.saved = -(python && compiled ? python.all + compiled.all : performance.now() - begin) / CHECK;
    return ok && python && compiled ? { python: python.one, compiled: compiled.one } : null;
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

// (code that can change the setting has the look in all its functions: one is watched as the setting is at its line)
R.hot = (f: any) => {
  if (!auto.on) return;
  const h = new Hot(f);
  f.$hot = h;
  const ref = new WeakRef(h);
  all.add(ref);
  remove.register(h, ref);
};
