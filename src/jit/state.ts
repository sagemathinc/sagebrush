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

/** lib/_matlab.py's check that this host has room for an array of so many bytes: it raises where it hasn't. */
export const matlabHost: { admit: ((bytes: number) => unknown) | null } = { admit: null };

/** A MATLAB function marked %#jit (src/jit/matlab-dispatch.ts), and what each signature of it became. */
export interface MatlabSpec {
  types: Ty[];
  nargout: number;
  /** What the code relies on, once each: a callee's are its callers' too. */
  guards: Map<string, Guard>;
  code?: Compiled;
  reason?: string;
  jit: number;
  deopts: number;
}
export interface MatlabDispatcher {
  id: number;
  name: string;
  /** The function's syntax tree as JSON (src/matlab.ts), read when it is first compiled. */
  tree: string;
  def?: any;
  /** The functions of its file: their names in the generated Python, whose globals hold them. */
  names: Record<string, string>;
  globals: any;
  /** Whether a name in this function is the built-in function of that name now. */
  builtin(name: string): unknown;
  /** The marked function a value of the globals is, if it is one. */
  marked(f: any): MatlabDispatcher | undefined;
  specs: Map<string, MatlabSpec>;
  jit: number;
  python: number;
  deopts: number;
  why: Map<string, number>;
  /** Arguments compiled code does not take, and how many calls had one. */
  refused: Map<string, number>;
}
