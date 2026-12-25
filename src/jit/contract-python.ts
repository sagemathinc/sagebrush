// The Python and NumPy contract for inference (design/jit.md §4.1): each op's result type, with NumPy 2's promotion
// (Python scalars weak) as the njit prototype has it, and the joins it allows (unions of numbers, or of bools).
// Python's scalars box as "py" (int, float, bool), NumPy's as "np" (np.int64, np.float64, np.bool_).

import { type Inst, type ScalarTy, type Ty, scalar, tuple, union } from "./ir";
import { type Contract, joinStructural, plain, refuse } from "./infer";

export const PY_INT = scalar("int", "py"), PY_FLOAT = scalar("f64", "py"), PY_BOOL = scalar("bool", "py");
export const NP_INT = scalar("i64", "np"), NP_FLOAT = scalar("f64", "np"), NP_BOOL = scalar("bool", "np");
export const NP_F32 = scalar("f32", "np"), NP_I32 = scalar("i32", "np");

const isNum = (t: ScalarTy) => t.rep !== "bool";
export const isFloat = (t: ScalarTy) => t.rep === "f64" || t.rep === "f32";
export const INDEX = ["int", "i64", "i32"];
const isNp = (t: ScalarTy) => t.box === "np";
const count = (n: number) => (n === 1 ? "one index" : `${n} indices`);
const SIGN: Record<string, string> = { add: "+", sub: "-", mul: "*", div: "/", fdiv: "//", mod: "%", pow: "**", band: "&", bor: "|", bxor: "^", shl: "<<", shr: ">>" };
const sign = (op: string) => SIGN[op] ?? op;

function scalarOf(t: Ty, what: string): ScalarTy {
  if (t.k !== "scalar") return refuse(`${what} of ${plain(t)} is not supported`);
  return t;
}
// (a union operand: the op for each member, the results joined; the code generator switches on the tag)
const membersOf = (t: Ty, what: string): ScalarTy[] => (t.k === "union" ? t.members : [scalarOf(t, what)]);
function lift1(a: Ty, what: string, f: (a: ScalarTy) => Ty): Ty {
  let r: Ty | null = null;
  for (const x of membersOf(a, what)) { const t = f(x); r = r === null ? t : PYTHON.join(r, t); }
  return r!;
}
function lift2(a: Ty, b: Ty, what: string, f: (a: ScalarTy, b: ScalarTy) => Ty): Ty {
  let r: Ty | null = null;
  for (const x of membersOf(a, what)) for (const y of membersOf(b, what)) { const t = f(x, y); r = r === null ? t : PYTHON.join(r, t); }
  return r!;
}

// (the scalars this contract models: Python's int, float and bool, NumPy's int64, float64 and bool_; any other
//  (np.float32, np.uint64, ...) promotes by rules not modelled here, so it is refused: Codex review of #6544)
const MODELLED = new Set(["int:py", "f64:py", "bool:py", "i64:np", "f64:np", "bool:np", "f32:np", "i32:np"]);
const modelled = (t: ScalarTy): ScalarTy => (MODELLED.has(`${t.rep}:${t.box}`) && !t.na ? t : refuse(`${plain(t)} is not supported`));
// (a NumPy function given Python scalars (np.add(1, 2)) sees NumPy scalars: np.int64, np.float64, np.bool_)
const asNp = (t: ScalarTy): ScalarTy => (isNp(t) ? t : t.rep === "int" ? NP_INT : t.rep === "f64" ? NP_FLOAT : NP_BOOL);

/** The type of `a op b` for scalars: NumPy 2's promotion, Python's scalars weak (njit prototype's resultType). */
export function arith(op: string, a: ScalarTy, b: ScalarTy, flavor?: string): ScalarTy {
  a = modelled(a); b = modelled(b);
  if (flavor === "np") { a = asNp(a); b = asNp(b); }
  const np = isNp(a) || isNp(b);
  // (an np type with a bool: the prototype's refusal, kept)
  if (np && (!isNum(a) || !isNum(b))) return refuse(`the operator ${sign(op)} of ${plain(a)} and ${plain(b)} is not supported`);
  // (Python's numbers take the type of the NumPy one beside them; an integer type and a float32 meet in float64)
  const types = [a, b].filter(isNp), float = isFloat(a) || isFloat(b), single = np && types.every(t => t.rep === "f32");
  if (single && (op === "fdiv" || op === "mod")) return refuse(`the operator ${sign(op)} of a float32 is not supported`);
  if (op === "div") return single ? NP_F32 : np ? NP_FLOAT : PY_FLOAT;
  if (["band", "bor", "bxor", "shl", "shr"].includes(op)) {
    // (Python's bools are ints: True & False is False, a bool, 3 & True is 1, an int; True << 1 is 2)
    if (!np && a.rep !== "f64" && b.rep !== "f64") return a.rep === "bool" && b.rep === "bool" && op !== "shl" && op !== "shr" ? PY_BOOL : PY_INT;
    return refuse(`the operator ${sign(op)} of ${plain(a)} and ${plain(b)} is not supported`);
  }
  if (np && !float && types.every(t => t.rep === "i32")) return NP_I32;
  return single ? NP_F32 : np ? (float ? NP_FLOAT : NP_INT) : float ? PY_FLOAT : PY_INT;
}

// (the intrinsics `math` names, with their arities)
const MATH: Record<string, number> = {
  sqrt: 1, exp: 1, expm1: 1, log: 1, log2: 1, log10: 1, log1p: 1, sin: 1, cos: 1, tan: 1, asin: 1, acos: 1, atan: 1,
  sinh: 1, cosh: 1, tanh: 1, asinh: 1, acosh: 1, atanh: 1, floor: 1, ceil: 1, trunc: 1, fabs: 1,
  isnan: 1, isinf: 1, isfinite: 1, atan2: 2, hypot: 2, copysign: 2, fmod: 2,
};
// (those that never raise nor warn; every other one, and /, // and %, can (math.sqrt(-1) raises, np.log(0) warns,
//  1 / 0 raises, np.float64(1) / 0 warns), so the lowering must give it its deopt guard, or it is refused)
const QUIET = new Set(["isnan", "isinf", "isfinite", "fabs", "copysign"]);
const needsGuard = (inst: Inst, what: string) => {
  if (inst.deopt === undefined) refuse(`${what} without its deopt guard (it can raise or warn)`);
};

export const PYTHON: Contract = {
  name: "python",
  result(inst: Inst, args: Ty[]): Ty {
    switch (inst.op) {
      case "pow": {
        // (the prototype's refusals: int ** int only with a constant non-negative exponent (a number or a BigInt), as
        //  2 ** -1 is a float; an integer power with an np.int64 refused, as NumPy raises on a negative one)
        const e = inst.args[1] as Inst;
        const constNonNeg = e.op === "const" && ((typeof e.imm === "number" && Number.isInteger(e.imm) && e.imm >= 0) || (typeof e.imm === "bigint" && e.imm >= 0n));
        return lift2(args[0], args[1], "**", (a, b) => {
          // (np.power sees NumPy scalars: np.power(2.0, 3.0) is np.float64, np.power(2, -1) raises)
          if (inst.flavor === "np") { a = asNp(modelled(a)); b = asNp(modelled(b)); }
          const float = isFloat(a) || isFloat(b);
          // (an integer power with an np.int64 in it raises on a negative exponent: refused; a float base or exponent
          //  makes it a float power, np.float64 ** np.int64 included)
          if (!float && (isNp(a) || isNp(b))) return refuse(`${plain(a)} ** ${plain(b)} is not supported (NumPy raises for a negative exponent)`);
          if (!float && !(args[0].k === "scalar" && args[1].k === "scalar" && constNonNeg)) return refuse("an int ** an int is not supported here: the result can be an int or a float");
          // (a float power can be complex ((-1.0) ** 0.5) or raise (0.0 ** -1): guarded, Codex review of #6544)
          if (float) needsGuard(inst, "a float **");
          return arith("pow", a, b, inst.flavor);
        });
      }
      case "div": case "fdiv": case "mod":
        needsGuard(inst, inst.op === "div" ? "/" : inst.op === "fdiv" ? "//" : "%");
        return lift2(args[0], args[1], inst.op, (a, b) => arith(inst.op, a, b, inst.flavor));
      case "add": case "sub": case "mul":
      case "band": case "bor": case "bxor": case "shl": case "shr":
        return lift2(args[0], args[1], inst.op, (a, b) => arith(inst.op, a, b, inst.flavor));
      case "addc": case "subc": case "mulc": {
        const a = scalarOf(args[0], inst.op), b = scalarOf(args[1], inst.op);
        if (a.rep !== "int" || b.rep !== "int") refuse(`${inst.op} needs Python ints`);
        return PY_INT;
      }
      case "neg": case "abs":
        // (each member of a union keeps its class; -True is -1: Python's bools are ints)
        return lift1(args[0], inst.op, (a) => (a.rep === "bool" ? (isNp(a) ? refuse(`${inst.op === "neg" ? "-" : "abs"} of a NumPy bool is not supported`) : PY_INT) : a));
      case "inv":
        return lift1(args[0], "~", (a) => (a.rep === "int" || (a.rep === "bool" && !isNp(a)) ? PY_INT : refuse(`~ of ${plain(a)} is not supported`)));
      case "not": return PY_BOOL;
      // (a NumPy comparison (np.less(1, 2)) is np.bool_ whatever its operands)
      case "cmp": return lift2(args[0], args[1], "comparison", (a, b) => (inst.flavor === "np" || isNp(a) || isNp(b) ? NP_BOOL : PY_BOOL));
      case "math": {
        const fn = String(inst.imm), np = inst.flavor === "np";
        if (!Object.hasOwn(MATH, fn)) return refuse(`the intrinsic ${fn}`);
        if (args.length !== MATH[fn]) return refuse(`${fn} of ${args.length} arguments`);
        // (scalars only: NumPy's functions on arrays (ufuncs) are not modelled yet)
        for (const t of args) if (t.k !== "scalar" && t.k !== "union") return refuse(`${fn} of ${plain(t)} is not supported`);
        for (const t of args) membersOf(t, fn).forEach(modelled);
        const rounding = fn === "floor" || fn === "ceil" || fn === "trunc";
        // (np.floor, np.ceil and np.trunc of an integer are that integer type (NumPy 2.5); of a bool, refused)
        if (np && rounding) {
          return lift1(args[0], fn, (a) => (a.rep === "bool" ? refuse(`np.${fn} of a bool`) : a.rep === "f32" || a.rep === "i32" ? a : isFloat(a) ? NP_FLOAT : NP_INT));
        }
        if (!(np && rounding) && !QUIET.has(fn)) needsGuard(inst, `${np ? "np" : "math"}.${fn}`);
        if (["isnan", "isinf", "isfinite"].includes(fn)) return np ? NP_BOOL : PY_BOOL;
        // (math.floor, math.ceil and math.trunc give ints)
        if (rounding) return PY_INT;
        return np ? NP_FLOAT : PY_FLOAT;
      }
      case "len": {
        // (len(a, d): d a constant within a's rank, so the emitter reads a.shape[d]; anything else is refused)
        const a = args[0], d = inst.args[1] as Inst;
        if (a.k !== "arr") return refuse(`len of ${plain(a)} is not supported`);
        const k = d.op === "const" ? d.imm : undefined;
        if (!(typeof k === "number" && Number.isInteger(k) && k >= 0 && k < a.rank)) return refuse(`len with a dimension that is not a constant in [0, ${a.rank})`);
        return PY_INT;
      }
      case "load": {
        const a = args[0];
        if (a.k !== "arr") return refuse(`${plain(a)} can't be indexed here`);
        if (args.length - 1 !== a.rank) return refuse(`${count(args.length - 1)} into ${plain(a)}: the result is a row, which is not supported here`);
        // (an index is an int: a bool index (a[True]) adds an axis, an array result not modelled: Codex review of #6544)
        for (const t of args.slice(1)) for (const m of membersOf(t, "an index")) if (!INDEX.includes(m.rep)) return refuse(`${plain(m)} is used as an index`);
        return a.el;
      }
      case "store": {
        const a = args[0];
        if (a.k !== "arr") return refuse(`it assigns to an item of ${plain(a)}`);
        if (args.length - 2 !== a.rank) return refuse(`it assigns to a whole row or part of an array (${count(args.length - 2)} into ${plain(a)}): only single elements can be assigned`);
        for (const t of args.slice(1, -1)) for (const m of membersOf(t, "an index")) if (!INDEX.includes(m.rep)) return refuse(`${plain(m)} is used as an index`);
        return { k: "none" };
      }
      case "shape": {
        const a = args[0];
        if (a.k === "arr") return tuple(Array.from({ length: a.rank }, () => PY_INT));
        return a.k === "scalar" ? tuple([]) : refuse(`the shape of ${plain(a)} is not supported`);
      }
      case "bshape": {
        const rank = (t: Ty) => (t.k === "arr" ? t.rank : t.k === "scalar" ? 0 : refuse(`broadcasting a ${t.k}`));
        return tuple(Array.from({ length: Math.max(rank(args[0]), rank(args[1])) }, () => PY_INT));
      }
      case "copy": return args[0];
      case "gather": {
        const a = args[0], ix = args[1];
        if (a.k !== "arr" || a.rank !== 1 || ix.k !== "arr" || ix.rank !== 1 || ix.el.rep !== "i64") return refuse("an array can be indexed only by a 1-D array of integers, if it is 1-D itself");
        return { k: "arr", el: a.el, rank: 1, layout: "C" };
      }
      case "reduce": {
        const a = args[0];
        if (a.k !== "arr") return refuse(`np.${String(inst.imm)} of ${plain(a)} is not supported`);
        if (!["f64", "i64", "bool", "f32", "i32"].includes(a.el.rep)) return refuse(`reducing an array of ${a.el.rep}`);
        if (a.el.rep === "f32") return inst.imm === "median" ? refuse("np.median of a float32 array is not supported") : a.el;
        if (inst.imm === "mean" || inst.imm === "median") return NP_FLOAT;
        // (sum and prod of bools count: np.int64)
        if ((inst.imm === "sum" || inst.imm === "prod") && (a.el.rep === "bool" || a.el.rep === "i32")) return NP_INT;
        return a.el;
      }
      case "tuple": return tuple(args);
      case "item": {
        const t = args[0], k = Number(inst.imm);
        if (t.k !== "tuple" || !Number.isInteger(k) || !(k >= 0 && k < t.els.length)) return refuse("this item of a tuple");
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
      return refuse(`${plain(union(sa))} in one place and ${plain(union(sb))} in another`);
    });
  },
};
