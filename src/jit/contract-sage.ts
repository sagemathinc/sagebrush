// Sage's integers for inference (design/jit.md §4.4), over the Python contract. An int is Python's. A quotient of two
// ints is a Rational even when it is whole (4/2 is in QQ), so a whole Rational has a type of its own, `int:qq`: held as
// its numerator, a number or a BigInt, and boxed as the Rational. A quotient that is not whole is not compiled: the call
// is undone, and the interpreter answers.
import { type Inst, type ScalarTy, type Ty, scalar } from "./ir";
import { type Contract, refuse } from "./infer";
import { PYTHON, PY_BOOL, PY_INT } from "./contract-python";

export const QQ_INT = scalar("int", "qq");
const members = (t: Ty): ScalarTy[] => t.k === "scalar" ? [t] : t.k === "union" ? t.members : [];
export const hasRational = (t: Ty) => members(t).some(m => m.box === "qq");
/** An int, a whole Rational or a bool, or one of several of these. */
export const integral = (t: Ty) => members(t).length > 0 && members(t).every(m => m.rep === "int" || (m.rep === "bool" && m.box === "py"));
/** The flavor of an operation written in Sage source: there / of two ints is exact, and ^ of an int to a negative one. */
export const inSage = (i: Inst) => i.flavor === "sage" || i.flavor === "sage inplace";

/** The type of `i` for one pair of its operands' types. */
function rule(i: Inst, a: ScalarTy, b?: ScalarTy): Ty {
  const q = a.box === "qq" || b?.box === "qq";
  // (two bools are no Integers: their quotient is Python's float)
  const bools = a.rep === "bool" && b?.rep === "bool";
  if (!q && !(i.op === "div" && inSage(i) && integral(a) && integral(b!) && !bools)) return PYTHON.result(i, b ? [a, b] : [a]);
  switch (i.op) {
    // (// in QQ, a field, is the exact quotient)
    case "add": case "sub": case "mul": case "div": case "fdiv": case "neg": case "abs":
    // (the exponent is a constant)
    case "pow": return QQ_INT;
    case "mod": return PY_INT;
    case "cmp": case "not": return PY_BOOL;
    default: return refuse(`${i.op} of a Rational`);
  }
}
export const SAGE: Contract = {
  name: "sage",
  join: PYTHON.join,
  result(i: Inst, args: Ty[]): Ty {
    if (i.op === "tuple") return PYTHON.result(i, args);
    // (an int literal of Sage source is an Integer: an np.int64 on its right comes into ZZ, so 2*x is an int and 1/x exact)
    if (i.sage && i.sage & 1 && args.length === 2 && members(args[0]).length > 0 && members(args[0]).every(m => m.rep === "int" && m.box === "py")) {
      const zz = (m: ScalarTy) => (m.rep === "i64" && m.box === "np" ? PY_INT : m), t = args[1];
      args = [args[0], t.k === "scalar" ? zz(t) : t.k === "union" ? t.members.map(zz).reduce((a: Ty | null, b: ScalarTy) => (a === null ? b : PYTHON.join(a, b)), null)! : t];
    }
    if (args.some(hasRational)) {
      if (args.length > 2 || !args.every(integral)) return refuse(`${i.op} of a Rational and another kind of number`);
    } else if (i.op !== "div" || !inSage(i) || !args.every(t => members(t).length > 0)) return PYTHON.result(i, args);
    // (each pair of types has its own: x/2 is exact on the path where x is an int, whatever it is on another)
    if (i.op === "pow") {
      const e = i.args[1] as Inst;
      if (e.op !== "const" || !(Number(e.imm) >= 0)) return refuse("a power of a Rational with an exponent that is not a constant");
    }
    let r: Ty | null = null;
    for (const a of members(args[0])) for (const b of args.length > 1 ? members(args[1]) : [undefined]) {
      const t = rule(i, a, b);
      r = r === null ? t : PYTHON.join(r, t);
    }
    return r!;
  },
};
