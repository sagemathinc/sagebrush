// Which values compiled code takes, and as what: the compiler's decision, kept outside of it so that a call it would
// refuse for an argument does not load it (auto.ts; in the browser it is a file of its own).
import { R } from "../runtime/index";
import * as Obj from "../runtime/object";
import * as O from "../runtime/ops";
import { NDArray, jitSupport, warnsOnWrite } from "../runtime/numpy";
import type { ScalarTy, Ty } from "./ir";
import type { Dispatcher } from "./state";

const NS = jitSupport(), D = NS.D;
export const MAX_TUPLE_DEPTH = 4, MAX_TUPLE_WIDTH = 16;

/**
 * An interpreter value's IR type, or null where compiled code does not take it.  The scalars and arrays the Python
 * contract models (src/jit/contract-python.ts): int, float, bool; np.int64, np.float64, np.bool_; numpy.ndarray of
 * float64, int64 or bool, rank 1-2, writable, numpy.ndarray itself (no subclass).  A float NaN
 * with a payload deopts in unbox, before any arithmetic.
 */
export function typeOf(x: any): Ty | null {
  return classify(x, 0);
}
function classify(x: any, depth: number): Ty | null {
  switch (typeof x) {
    case "bigint": return PY_INT;
    case "number":
      return Number.isInteger(x) ? PY_INT : PY_FLOAT;
    case "boolean":
      return PY_BOOL;
    case "object": {
      if (x === null) return { k: "none" };
      if (Array.isArray(x) && (x as any).$t && Obj.typeOf(x) === Obj.T.tuple) {
        if (depth >= MAX_TUPLE_DEPTH || x.length > MAX_TUPLE_WIDTH) return null;
        const els = x.map(e => classify(e, depth + 1));
        return els.every((t): t is Ty => t !== null) ? { k: "tuple", els } : null;
      }
      if (x instanceof NDArray) {
        // (elements that are not aligned, or of the other byte order, are read through a DataView: the interpreter's)
        if ((x as any).$cls !== (NDArray.prototype as any).$cls || x.ro || warnsOnWrite(x) || !ArrayBuffer.isView(x.data)) return null;
        const nd = x.shape.length;
        if (nd < 1 || nd > 2) return null;
        const el = x.dt === D.float64 ? NP_FLOAT : x.dt === D.int64 ? NP_INT : x.dt === D.bool ? NP_BOOL : x.dt === D.float32 ? NP_F32 : x.dt === D.int32 ? NP_I32 : null;
        // (the layout is a hint to the code generator; loads and stores always use the strides)
        return el === null ? null : { k: "arr", el, rank: nd as 1 | 2, layout: "C" };
      }
      if (x instanceof Obj.FloatBox) return PY_FLOAT;
      const c = x.constructor;
      if (c === undefined) return whole(x) ? QQ_INT : null;
      if (c === O.f64Class()) {
        if (!O.f64FastOk()) return null;
        const v = x.$v;
        return typeof v === "number" || v instanceof Obj.FloatBox ? NP_FLOAT : null;
      }
      if (c === NS.scalarClass("int64")) return typeof x.$v === "number" || typeof x.$v === "bigint" ? NP_INT : null;
      if (c === NS.scalarClass("bool")) return NP_BOOL;
      if (c === NS.scalarClass("float32")) return typeof x.$v === "number" || x.$v instanceof Obj.FloatBox ? NP_F32 : null;
      if (c === NS.scalarClass("int32")) return typeof x.$v === "number" ? NP_I32 : null;
      return null;
    }
  }
  return null;
}
const PY_INT: ScalarTy = { k: "scalar", rep: "int", box: "py" }, PY_FLOAT: ScalarTy = { k: "scalar", rep: "f64", box: "py" };
const PY_BOOL: ScalarTy = { k: "scalar", rep: "bool", box: "py" };
const NP_INT: ScalarTy = { k: "scalar", rep: "i64", box: "np" }, NP_FLOAT: ScalarTy = { k: "scalar", rep: "f64", box: "np" };
const NP_BOOL: ScalarTy = { k: "scalar", rep: "bool", box: "np" };
const NP_F32: ScalarTy = { k: "scalar", rep: "f32", box: "np" }, NP_I32: ScalarTy = { k: "scalar", rep: "i32", box: "np" };
const QQ_INT: ScalarTy = { k: "scalar", rep: "int", box: "qq" };
/** Sage's class of rationals, or undefined before Sage is loaded. */
let QQ: any;
export function rational(): any {
  return QQ ??= Obj.dictGet(R.sysModules, "sage_all")?.Rational;
}
/** Whether x is one of Sage's Rationals, and a whole one. */
export const whole = (x: any): boolean => rational() !== undefined && Obj.typeOf(x) === QQ && Obj.getattr(x, "_denominator") === 1;

/** For the report: an argument that typeOf has no type for. */
export const unfit = (d: Dispatcher, args: any[], at: number): string => {
  const x = args[at], what = !(x instanceof NDArray) ? `of type ${Obj.typeName(x)}` : x.ro ? "a read-only array" : `a ${x.ndim}-D array of ${x.dt.name}`;
  return `${d.py.$sig?.args[at] ?? "an argument"} is ${what}, which is not supported`;
};
