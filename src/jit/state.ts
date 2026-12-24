import type { Ty } from "./ir";
import type { Compiled } from "./emit-js";

export type Guard = () => boolean;
export interface Spec {
  types: Ty[];
  guards: Guard[];
  code?: Compiled;
  reason?: string;
  /** Rollbacks since the last compiled call that answered, and the calls left to the interpreter after many. */
  undone?: number;
  rest?: number;
  /** It has met integers past 2**53 (its calls are timed then), and how often in a row they took most of a call. */
  wide?: boolean;
  slow?: number;
  /** Calls left to the interpreter before the names it was refused with are looked at again. */
  idle?: number;
  calls?: number;
  /** Too small to gain by a compiled call: then only compiled code calls it. */
  small?: boolean;
}
export interface Dispatcher {
  py: any;
  specs: Map<string, Spec>;
  /** The specialization of a few Python scalars, by their kinds (compiler.ts quickKey). */
  quick: Map<number, Spec>;
  jit: number;
  python: number;
  deopts: number;
  /** It has no loop and does not call itself: with numbers it runs as ordinary Python. Found at the first call. */
  flat?: boolean;
  /** The interpreter is repeating a call that was rolled back. */
  undoing: boolean;
  /** Compiled without the person having marked it: a NaN's object is then part of the result (see exactNaN). */
  exact: boolean;
  bigints: number;
  why: Map<string, number>;
}

/** Compile also what gains nothing by it, for the tests. */
export const always = { on: false };
export const known = new WeakMap<object, string>();
export const dispatchers = new WeakMap<object, Dispatcher>();
