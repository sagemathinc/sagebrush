// Compiles a marked MATLAB function for the classes of its arguments and the number of outputs asked for, and runs
// it (design/jit.md §3.2, §3.5). The compiled code changes only arrays it made, so giving up needs no undoing.
import { mkfloat } from "../runtime/ops";
import * as Obj from "../runtime/object";
import { NDArray, empty, jitSupport } from "../runtime/numpy";
import { type Ty, tyKey } from "./ir";
import { Refusal, refuse } from "./infer";
import { emitJs } from "./emit-js";
import { type Ctx, Deopt, newCtx } from "./rt";
import type { MatlabDispatcher, MatlabSpec } from "./state";
import { type Def, lowerMatlab } from "./matlab";
import { INTS, LOGICAL, LOGICALS, MATLAB, NUM, NUMS, name, trim } from "./matlab-ops";

const { D } = jitSupport();

/** A MATLAB value's type, or null where compiled code does not take it: a real double or a logical, a scalar or a
 * matrix (lib/_matlab.py's values). A NaN with a payload stays the interpreter's, as compiled code would lose it. */
function typeOf(x: any): Ty | null {
  switch (typeof x) {
    case "number": return Number.isInteger(x) ? null : NUM;
    case "boolean": return LOGICAL;
    case "object":
      if (x instanceof Obj.FloatBox) return x.nanBits === undefined ? NUM : null;
      if (x instanceof NDArray && (x as any).$cls === (NDArray.prototype as any).$cls && !x.ro && x.shape.length === 2 && x.isC())
      {
        if (x.dt === D.float64) return NUMS;
        if (x.dt === D.bool) return LOGICALS;
        // (an integer scalar is an array of one element)
        const int = INT.find((i) => i.dt === x.dt);
        return int ? (x.shape[0] === 1 && x.shape[1] === 1 ? int.ty : int.array) : null;
      }
  }
  return null;
}
const INT = Object.values(INTS).map((i) => ({ ...i, dt: D[i.cls] }));
/** What an argument typeOf refuses is, for the report. */
function argument(x: any): string {
  if (x instanceof Obj.FloatBox) return "a NaN with a payload";
  if (!(x instanceof NDArray)) {
    const type = Obj.typeName(x);
    return ({ complex: "a complex number", Char: "text", Str: "a string", Cell: "a cell array", Struct: "a structure" } as Record<string, string>)[type] ?? `a value of the interpreter's type ${type}`;
  }
  const cls = ({ float32: "single", float64: "double", complex64: "complex single", complex128: "complex double", bool: "logical" } as Record<string, string>)[x.dt.name] ?? x.dt.name;
  return x.shape.length > 2 ? `an array of ${x.shape.length} dimensions (${cls})` : `a value of class ${cls}`;
}
const unbox = (x: any, t: Ty) => (x instanceof Obj.FloatBox ? x.v : t.k === "scalar" && typeof x === "object" ? x.data[x.offset] : x);
function box(t: Ty, x: any, tag: string): any {
  if (t.k === "union") return box(t.members.find((m) => tyKey(m) === tag)!, x, tag);
  if (t.k === "scalar") {
    if (!INTS[t.rep]) return t.rep === "bool" ? x : mkfloat(x);
    const a = empty([1, 1], D[INTS[t.rep].cls]);
    a.data[0] = x;
    return a;
  }
  // (an array of one element is a scalar: lib/_matlab.py's _box)
  const a = trim(x as NDArray);
  if (a.shape[0] !== 1 || a.shape[1] !== 1 || (a.dt !== D.bool && a.dt !== D.float64)) return a;
  return a.dt === D.bool ? a.data[a.offset] !== 0 : mkfloat(a.data[a.offset]);
}

// (the functions being compiled, each called by the one before: past this many, the last is not)
const MOST_CALLS = 50;
const active = new Set<string>();
function holds(guards: MatlabSpec["guards"]): boolean {
  for (const check of guards.values()) if (!check()) return false;
  return true;
}
function specialize(d: MatlabDispatcher, nargout: number, types: Ty[]): MatlabSpec {
  const key = `${nargout}:${types.map(tyKey).join(",")}`;
  const old = d.specs.get(key);
  if (old && holds(old.guards)) return old;
  const spec: MatlabSpec = { types, nargout, guards: new Map(), jit: 0, deopts: 0 };
  const mine = `${d.id}/${key}`;
  // (not kept: from its own call it may well compile)
  const recursive = active.has(mine), deep = active.size >= MOST_CALLS, skip = recursive || deep;
  const builtins = new Set<string>();
  try {
    if (recursive) return refuse("recursion");
    if (deep) return refuse("calls nested too deeply");
    active.add(mine);
    const def: Def & { why?: string } = (d.def ??= JSON.parse(d.tree));
    if (def.why) return refuse(def.why);
    const fn = lowerMatlab(def, types, nargout, {
      local: (n) => Object.hasOwn(d.names, n),
      builtin(n) {
        if (builtins.has(n)) return;
        builtins.add(n);
        const check = () => d.builtin(n) === true;
        spec.guards.set(`${d.id} ${n}`, check);
        if (!check()) refuse(`${n} is not the built-in function here`);
      },
      callee(n, outs, ts) {
        const g = d.globals, k = d.names[n], f = g[k], target = d.marked(f);
        spec.guards.set(`${d.id} ${n}()`, () => g[k] === f);
        if (!target) return refuse(`a call of ${n}, which is not marked %#jit`);
        const s = specialize(target, outs, ts);
        for (const [at, check] of s.guards) spec.guards.set(at, check);
        if (!s.code) return refuse(`a call of ${n}: ${s.reason}`);
        return { ty: s.code.fn.ret!, run: s.code.run };
      },
    });
    spec.code = emitJs(fn, MATLAB);
    if (typeof process !== "undefined" && process.env.SAGEBRUSH_JIT_DUMP) console.error(spec.code.src);
  } catch (e) {
    if (Obj.isinstance(e, Obj.T.KeyboardInterrupt)) throw e;
    spec.reason = e instanceof Refusal ? e.message : "compiler: " + (e as Error).message;
  } finally {
    if (!skip) active.delete(mine);
  }
  if (!skip) d.specs.set(key, spec);
  return spec;
}

/** A call by compiled code: its value, or undefined where the interpreter is to run it. */
export function tryMatlab(d: MatlabDispatcher, nargout: number, args: any[]): { value: any } | undefined {
  const types: Ty[] = [];
  for (const x of args) {
    const t = typeOf(x);
    if (t === null) {
      const what = argument(x);
      d.refused.set(what, 1 + (d.refused.get(what) ?? 0));
      return undefined;
    }
    types.push(t);
  }
  const s = specialize(d, Math.max(1, nargout), types);
  // (a signature that keeps giving up costs its interpreter's time again and again: it is left to the interpreter)
  if (!s.code || (s.deopts >= 4 && s.deopts > s.jit)) return undefined;
  const c: Ctx = newCtx();
  let value: any;
  try {
    const r = s.code.run(c, ...args.map((x, k) => unbox(x, types[k]))), t = s.code.fn.ret!;
    value = t.k === "tuple" ? t.els.map((e, k) => box(e, r[k], "")) : box(t, r, c.rk);
  } catch (e) {
    if (c.intr || Obj.isinstance(e, Obj.T.KeyboardInterrupt)) throw e;
    const why = e instanceof Deopt ? e.why : `exception: ${e instanceof Error ? e.message : Obj.isinstance(e, Obj.T.BaseException) ? Obj.typeName(e) : String(e)}`;
    s.deopts++;
    d.deopts++;
    d.why.set(why, 1 + (d.why.get(why) ?? 0));
    return undefined;
  }
  s.jit++;
  d.jit++;
  return { value };
}

/** What was compiled and what was not, for the report: argument types, outputs, and the reason of a refusal. */
export const matlabSignatures = (d: MatlabDispatcher) => [...d.specs.values()].map((s) => Obj.tuple([
  s.types.map(name).join(", "), s.nargout, !!s.code, s.code ? (s.code.fn.ret!.k === "tuple" ? (s.code.fn.ret as any).els.map(name).join(", ") : name(s.code.fn.ret!)) : s.reason]));
