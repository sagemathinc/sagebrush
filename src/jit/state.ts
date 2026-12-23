import type { Ty } from "./ir";
import type { Compiled } from "./emit-js";

export type Guard = () => boolean;
export interface Spec {
  types: Ty[];
  guards: Guard[];
  code?: Compiled;
  reason?: string;
  /** Rollbacks since the last compiled call that answered, and the calls left to the interpreter after many. */
  /** How often this signature was compiled again, as a name was bound to something else. */
  again?: number;
  undone?: number;
  rest?: number;
}
export interface Dispatcher {
  py: any;
  specs: Map<string, Spec>;
  /** The specialization of a few Python scalars, by their kinds (compiler.ts quickKey). */
  quick: Map<number, Spec>;
  jit: number;
  python: number;
  deopts: number;
  /** The interpreter is repeating a call that was rolled back. */
  undoing: boolean;
  /** Why calls had arguments no specialization can take. */
  unfit: Set<string>;
  bigints: number;
  why: Map<string, number>;
}

export const known = new WeakMap<object, string>();
export const dispatchers = new WeakMap<object, Dispatcher>();
