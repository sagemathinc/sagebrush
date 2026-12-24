// Python ints past 2**53. Compiled code is exact there too, but often no faster than the interpreter: which is faster
// depends on what else the loop does. So it is measured: where most of a call's time goes to such integers, a call is now
// and then undone and repeated by the interpreter, with the same arguments, and the faster of the two is kept.
import type { Spec } from "./state";

export interface Weighing {
  /** The interpreter has run a while: its first calls are slower than its later ones. */
  warm: boolean;
  /** The next call that is mostly wide is run both ways. */
  due: boolean;
  /** The calls run both ways since the last decision: their number, their time compiled and in the interpreter. */
  n: number;
  compiled: number;
  python: number;
  /** Compiled time since the last decision, in calls that are mostly wide and in others. */
  wide: number;
  other: number;
  /** How often in a row the interpreter, or compiled code, was faster; the compiled time before the next look. */
  worse: number;
  fine: number;
  wait: number;
}
const WARM = 3, WARM_CALLS = 300; // (ms, or calls)
const ENOUGH = 0.5, MANY = 32; // (ms measured, or calls, for a decision)

/** A compiled call took `ms`, most of it on wide integers or not. Whether it is to be undone and repeated by the interpreter. */
export function repeats(s: Spec, ms: number, mostly: boolean): boolean {
  const w = s.weighing ??= { warm: false, due: false, n: 0, compiled: 0, python: 0, wide: 0, other: 0, worse: 0, fine: 0, wait: 0 };
  if (!mostly) {
    w.other += ms;
    w.worse = 0;
    return false;
  }
  w.wide += ms;
  if (!w.warm) {
    w.warm = w.due = true;
    s.rest = Math.min(WARM_CALLS, Math.ceil(WARM / Math.max(ms, 1e-3)));
    return false;
  }
  return w.due ||= w.wide >= w.wait;
}

/** The two times of a call that ran both ways. */
export function settle(s: Spec, compiled: number, python: number): void {
  const w = s.weighing!;
  w.n++;
  w.compiled += compiled;
  w.python += python;
  if (w.compiled + w.python < ENOUGH && w.n < MANY) return;
  // (calls with few wide integers gain by being compiled: where they take most of the time, all of them are)
  if (w.python <= w.compiled && w.other <= w.wide) {
    w.worse = Math.min(4, w.worse + 1);
    w.fine = 0;
    s.rest = w.n * (4 ** w.worse - 1);
  } else {
    w.worse = 0;
    w.wait = (w.compiled + w.python) * 5 * 2 ** w.fine;
    w.fine = Math.min(6, w.fine + 1);
    w.due = false;
  }
  w.n = w.compiled = w.python = w.wide = 0;
  w.other /= 2;
}
