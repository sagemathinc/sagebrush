import type { Ty } from "./ir";
import type { Compiled } from "./emit-js";

export type Guard = () => boolean;
export interface Spec {
  types: Ty[];
  guards: Guard[];
  code?: Compiled;
  reason?: string;
}
export interface Dispatcher {
  py: any;
  specs: Map<string, Spec>;
  jit: number;
  python: number;
  deopts: number;
  bigints: number;
  why: Map<string, number>;
}

export const known = new WeakMap<object, string>();
export const dispatchers = new WeakMap<object, Dispatcher>();
