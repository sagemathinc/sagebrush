import type { Ty } from "./ir";
import type { Compiled } from "./emit-js";
import type { Weighing } from "./wide";

export type Guard = () => boolean;
export interface Spec {
  types: Ty[];
  guards: Guard[];
  code?: Compiled;
  reason?: string;
  /** Where compiling gains nothing (arrays.ts): then only compiled code calls the compiled function. */
  gain?: import("./arrays").Gain;
  /** How often this signature was compiled again, as a name was bound to something else. */
  again?: number;
  /** Rollbacks since the last compiled call that answered, and the calls left to the interpreter after many. */
  undone?: number;
  rest?: number;
  /** It has met integers past 2**53: its calls are timed from then on, and weighed (wide.ts). */
  wide?: boolean;
  weighing?: Weighing;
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
  /** Why calls had arguments no specialization can take. */
  unfit: Set<string>;
  /** A check found that its compiled form differs from Python (auto.ts): no compiled code calls it any more. */
  wrong?: boolean;
  /** Compiled without the person having marked it: a NaN's object is then part of the result (see exactNaN). */
  exact: boolean;
  bigints: number;
  /** fastmath=True: the browser's own exp, sin, ... whose last digits can differ from Python's. */
  fast?: boolean;
  /** The call just made is the interpreter's to run, or to repeat after it was undone (wide.ts); told the time that took. */
  repeat?: (ms: number) => void;
  why: Map<string, number>;
}

/** The function being compiled is marked with fastmath=True. */
export const fast = { on: false };
/** Compile also what gains nothing by it, for the tests. */
export const always = { on: false };
export const known = new WeakMap<object, string>();
export const dispatchers = new WeakMap<object, Dispatcher>();

/** lib/_matlab.py's own functions: admit, the check that this host has room for an array of so many bytes (it raises
 * where it hasn't); range, the elements of start:step:stop as a row. */
export const matlabHost: { admit: ((bytes: number) => unknown) | null; range: ((a: number, d: number, b: number) => unknown) | null } = { admit: null, range: null };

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

/** Compiling without a marker (auto.ts): SAGEBRUSH_AUTO_JIT=1, or _njit.auto(True) for the code compiled from then on. */
export const auto = { on: typeof process !== "undefined" && process.env?.SAGEBRUSH_AUTO_JIT === "1" };
/** False once a person has turned it off: the functions already compiled are the interpreter's as well (_njit.unmarked). */
export const watch = { on: true };
/** The interpreter runs a call to be compared with: nothing it calls runs compiled. */
export const plain = { on: false };
/** The unmarked functions it knows. */
export const autos = new WeakMap<object, Dispatcher>();
export const newDispatcher = (py: any): Dispatcher =>
  ({ py, specs: new Map(), quick: new Map(), jit: 0, python: 0, deopts: 0, undoing: false, exact: false, unfit: new Set(), bigints: 0, why: new Map() });
/** The dispatcher of a function compiled code may call: a marked one, and with `auto` any ordinary Python function.
 *  Once a person has turned that off, a marked one only. */
export function jitOf(f: any): Dispatcher | undefined {
  const d = dispatchers.get(f) ?? (watch.on ? autos.get(f) : undefined);
  if (d || !watch.on || !auto.on || typeof f !== "function" || !f.$pyfn || f.$self !== undefined || !f.$globals) return d;
  const made = newDispatcher(f);
  made.exact = true;
  autos.set(f, made);
  return made;
}

/** All the arguments of a call, by position, with the defaults of those left out. Null: Python has to bind them. */
export function withDefaults(py: any, args: any[], names: string[] = [], values: any[] = []): any[] | null {
  const sig = py.$sig;
  if (!sig || sig.vararg || sig.kwarg || sig.kwonly?.length) return null;
  const n = sig.args.length;
  if (args.length === n && !names.length) return args;
  const defaults: any[] = py.__defaults__ ?? [], all = args.slice();
  if (args.length > n) return null;
  for (let i = 0; i < names.length; i++) {
    const at = sig.args.indexOf(names[i]);
    if (at < args.length || at < (sig.posonly ?? 0) || at in all) return null;
    all[at] = values[i];
  }
  for (let i = args.length; i < n; i++) if (!(i in all)) {
    const k = i - (n - defaults.length);
    if (k < 0) return null;
    all[i] = defaults[k];
  }
  return all;
}
