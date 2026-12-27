// Python ints past 2**53. Compiled code is exact there too, but often no faster than the interpreter: which is faster
// depends on what else the loop does. So it is measured: where most of a call's time goes to such integers, a call is now
// and then undone and repeated by the interpreter, with the same arguments, and the faster of the two is kept.
import type { Spec } from "./state";

export interface Weighing {
  /** The time left for which the interpreter runs the calls; a call takes at least `least` of it. */
  rest: number;
  least: number;
  readonly rested: (ms: number) => void;
  /** The interpreter has run a while: its first calls are slower than its later ones. */
  warm: boolean;
  /** The next call that is mostly wide is run both ways. */
  due: boolean;
  /** The calls run both ways since the last decision: their number, their time compiled and in the interpreter. */
  n: number;
  compiled: number;
  python: number;
  /** Compiled time, in calls that are mostly wide and in others: halved at each decision, so the last ones count most. */
  wide: number;
  other: number;
  /** Compiled time in calls that are mostly wide, since the last decision. */
  since: number;
  /** How often in a row the interpreter, or compiled code, was faster; the compiled time in wide calls before the next look. */
  worse: number;
  fine: number;
  wait: number;
}
const WARM = 3, WARM_CALLS = 300; // (ms, or calls of no time)
const SHORT = 0.1;
const ENOUGH = 0.5, MANY = 32; // (ms measured, or calls, for a decision)

/** A compiled call took `ms`, most of it on wide integers or not. Whether it is to be undone and repeated by the interpreter. */
export function repeats(s: Spec, ms: number, mostly: boolean): boolean {
  const w: Weighing = s.weighing ??= {
    rest: 0, least: 0,
    rested: ms => {
      // (looking at the clock costs a short call something: seven more go by one time)
      s.rest = ms < SHORT ? 7 : 0;
      w.rest -= Math.max(ms, w.least) * (s.rest + 1);
    },
    warm: false, due: false, n: 0, compiled: 0, python: 0, wide: 0, other: 0, since: 0, worse: 0, fine: 0, wait: 0,
  };
  if (mostly) {
    w.wide += ms;
    w.since += ms;
  } else w.other += ms;
  // (few wide integers in all: compiled code it is)
  if (w.other > w.wide) w.worse = 0;
  if (!mostly || w.other > w.wide) return false;
  if (!w.warm) {
    w.warm = w.due = true;
    w.rest = WARM;
    w.least = WARM / WARM_CALLS;
    return false;
  }
  return w.due ||= w.since >= w.wait;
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
    // (counted in time: other calls of the signature may be much longer than these)
    w.rest = w.python * (4 ** w.worse - 1);
    w.least = w.python / w.n;
  } else {
    w.worse = 0;
    w.wait = (w.compiled + w.python) * 5 * 2 ** w.fine;
    w.fine = Math.min(6, w.fine + 1);
    w.due = false;
  }
  w.n = w.compiled = w.python = w.since = 0;
  w.wide /= 2;
  w.other /= 2;
}
