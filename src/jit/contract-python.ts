// The Python and NumPy contract for inference (design/jit.md §4.1): each op's result type, with NumPy 2's promotion
// (Python scalars weak) as the njit prototype has it, and the joins it allows (unions of numbers, or of bools).
// Python's scalars box as "py" (int, float, bool), NumPy's as "np" (np.int64, np.float64, np.bool_).

import { type Inst, type ScalarTy, type Ty, scalar, tuple, union } from "./ir";
import { type Contract, joinStructural, refuse } from "./infer";

export const PY_INT = scalar("int", "py"), PY_FLOAT = scalar("f64", "py"), PY_BOOL = scalar("bool", "py");
export const NP_INT = scalar("i64", "np"), NP_FLOAT = scalar("f64", "np"), NP_BOOL = scalar("bool", "np");

const isNum = (t: ScalarTy) => t.rep !== "bool";
const isFloat = (t: ScalarTy) => t.rep === "f64";
const isNp = (t: ScalarTy) => t.box === "np";
const name = (t: Ty): string => (t.k === "scalar" ? (t.box === "np" ? `np.${{ i64: "int64", f64: "float64", bool: "bool_" }[t.rep as string] ?? t.rep}` : { int: "int", f64: "float", bool: "bool" }[t.rep as string] ?? t.rep) : t.k);

function scalarOf(t: Ty, what: string): ScalarTy {
  if (t.k !== "scalar") return refuse(`${what} of a ${t.k}`);
  return t;
}
// (a union operand: the op for each member, the results joined; the code generator switches on the tag)
const membersOf = (t: Ty, what: string): ScalarTy[] => (t.k === "union" ? t.members : [scalarOf(t, what)]);
function lift2(a: Ty, b: Ty, what: string, f: (a: ScalarTy, b: ScalarTy) => Ty): Ty {
  let r: Ty | null = null;
  for (const x of membersOf(a, what)) for (const y of membersOf(b, what)) { const t = f(x, y); r = r === null ? t : PYTHON.join(r, t); }
  return r!;
}

/** The type of `a op b` for scalars: NumPy 2's promotion, Python's scalars weak (njit prototype's resultType). */
export function arith(op: string, a: ScalarTy, b: ScalarTy): ScalarTy {
  const np = isNp(a) || isNp(b);
  // (an np type with a bool: the prototype's refusal, kept)
  if (np && (!isNum(a) || !isNum(b))) return refuse(`${op} of ${name(a)} and ${name(b)}`);
  if (op === "div") return np ? NP_FLOAT : PY_FLOAT;
  if (["band", "bor", "bxor", "shl", "shr"].includes(op)) {
    if (a.rep === "int" && b.rep === "int" && !np) return PY_INT;
    return refuse(`${op} of ${name(a)} and ${name(b)}`);
  }
  const float = isFloat(a) || isFloat(b);
  return np ? (float ? NP_FLOAT : NP_INT) : float ? PY_FLOAT : PY_INT;
}

export const PYTHON: Contract = {
  name: "python",
  result(inst: Inst, args: Ty[]): Ty {
    switch (inst.op) {
      case "pow": {
        // (the prototype's refusals: int ** int only with a constant non-negative exponent, as 2 ** -1 is a float;
        //  np.int64 ** refused, as NumPy raises on a negative integer power; a float power is a float, and the code
        //  generator deopts where Python's would be complex)
        const e = inst.args[1] as Inst;
        const constNonNeg = e.op === "const" && typeof e.imm === "number" && Number.isInteger(e.imm) && (e.imm as number) >= 0;
        return lift2(args[0], args[1], "**", (a, b) => {
          if ((isNp(a) && !isFloat(a)) || (isNp(b) && !isFloat(b))) return refuse(`** of ${name(a)} and ${name(b)}`);
          if (!isFloat(a) && !isFloat(b) && !(args[0].k === "scalar" && args[1].k === "scalar" && constNonNeg)) return refuse("int ** int with an exponent that is not a constant non-negative int");
          return arith("pow", a, b);
        });
      }
      case "add": case "sub": case "mul": case "div": case "fdiv": case "mod":
      case "band": case "bor": case "bxor": case "shl": case "shr":
        return lift2(args[0], args[1], inst.op, (a, b) => arith(inst.op, a, b));
      case "addc": case "subc": case "mulc": {
        const a = scalarOf(args[0], inst.op), b = scalarOf(args[1], inst.op);
        if (a.rep !== "int" || b.rep !== "int") refuse(`${inst.op} needs Python ints`);
        return PY_INT;
      }
      case "neg": case "abs": {
        const a = scalarOf(args[0], inst.op);
        // (-True is -1: Python's bools are ints)
        return a.rep === "bool" ? (isNp(a) ? refuse(`${inst.op} of np.bool_`) : PY_INT) : a;
      }
      case "inv": {
        const a = scalarOf(args[0], inst.op);
        return a.rep === "int" || (a.rep === "bool" && !isNp(a)) ? PY_INT : refuse(`~ of ${name(a)}`);
      }
      case "not": return PY_BOOL;
      case "cmp": return lift2(args[0], args[1], "comparison", (a, b) => (isNp(a) || isNp(b) ? NP_BOOL : PY_BOOL));
      case "math": {
        const fn = String(inst.imm), np = inst.flavor === "np";
        // (scalars only: NumPy's functions on arrays (ufuncs) are not modelled yet)
        for (const t of args) if (t.k !== "scalar" && t.k !== "union") return refuse(`${fn} of a ${t.k}`);
        if (["isnan", "isinf", "isfinite"].includes(fn)) return np ? NP_BOOL : PY_BOOL;
        // (math.floor and math.ceil give ints; NumPy's give floats)
        if (!np && (fn === "floor" || fn === "ceil" || fn === "trunc")) return PY_INT;
        return np ? NP_FLOAT : PY_FLOAT;
      }
      case "len": return PY_INT;
      case "load": {
        const a = args[0];
        if (a.k !== "arr") return refuse(`indexing a ${a.k}`);
        if (args.length - 1 !== a.rank) return refuse(`${args.length - 1} indices into a ${a.rank}-d array`);
        return a.el;
      }
      case "store": return { k: "none" };
      case "copy": return args[0];
      case "gather": {
        const a = args[0], ix = args[1];
        if (a.k !== "arr" || a.rank !== 1 || ix.k !== "arr" || ix.rank !== 1 || ix.el.rep !== "i64") return refuse("this gather");
        return { k: "arr", el: a.el, rank: 1, layout: "C" };
      }
      case "reduce": {
        const a = args[0];
        if (a.k !== "arr") return refuse(`reducing a ${a.k}`);
        // (phase 1's arrays: float64, int64, bool; a float32 mean is float32 in NumPy, not modelled)
        if (!["f64", "i64", "bool"].includes(a.el.rep)) return refuse(`reducing an array of ${a.el.rep}`);
        if (inst.imm === "mean" || inst.imm === "median") return NP_FLOAT;
        // (sum and prod of bools count: np.int64)
        if ((inst.imm === "sum" || inst.imm === "prod") && a.el.rep === "bool") return NP_INT;
        return a.el;
      }
      case "tuple": return tuple(args);
      case "item": {
        const t = args[0], k = Number(inst.imm);
        if (t.k !== "tuple" || !(k >= 0 && k < t.els.length)) return refuse("this tuple item");
        return t.els[k];
      }
      // (the lowering states these: an allocation's array type, a random draw's, a call's expected result)
      case "alloc": case "rng": case "call": case "callRuntime": case "broadcast": case "slice":
        return inst.ty ?? refuse(`${inst.op} without its type`);
      default:
        return refuse(`${inst.op} in the Python contract`);
    }
  },
  join(a: Ty, b: Ty): Ty {
    return joinStructural(a, b, (sa, sb) => {
      const all = [...sa, ...sb];
      // (the prototype's unions: all numbers, or all bools)
      if (all.every(isNum) || all.every((t) => !isNum(t))) return union(all);
      return refuse(`values of the types ${all.map(name).join(" and ")} in one place`);
    });
  },
};
