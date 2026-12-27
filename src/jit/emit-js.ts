// The JIT's JS backend (design/jit.md §3.3): a typed, verified IR function to one JavaScript function, made once with
// `new Function` per specialisation.  Values are typed locals (a JS number or boolean, an NDArray, a JS array for a
// tuple); a union-typed value carries its current member's type key in a second local, its tag.  Blocks become the
// cases of one dispatch loop, block parameters plain locals assigned on each edge; a checked op's overflow edge is a
// jump to its block from the middle of the source block (only values before the op are used there: the verifier's
// rule).  Every operation is the interpreter's, exactly, or a deopt (src/jit/rt.ts): the emitter never answers
// differently from the interpreter, it declines to answer.
//
import { type Block, type Fn, type Inst, type ScalarTy, type Ty, type Value, rpo, tyKey, verify } from "./ir";
import { isFloat } from "./contract-python";
import { type Contract, atLine, plain, refuse } from "./infer";
import { type Ctx, Deopt, H, INTR, box, genNow, newCtx, rollback, unbox, unboxValue, whole } from "./rt";
import { structured } from "./structured";
import { always, fast as flexible, type Spec } from "./state";
import { repeats } from "./wide";
import { type Callee, type Shares, exactObjects, sharing } from "./identity";
import { type Direct, drawPlan, gather, median, reduce32, sample } from "./python-ops";
import { arrayLocals, deadArrays, matlabInst } from "./emit-matlab";
import * as Obj from "../runtime/object";
import { repr } from "../runtime/format";
import { NDArray, admitWork, copy as ndCopy } from "../runtime/numpy";


export interface Compiled {
  /** What its result shares with its arguments (identity.ts). */
  shares: Shares | null;
  /** The globals' arrays it uses, and its callees'. */
  arrays?: (() => NDArray)[];
  fn: Fn;
  exactInts: boolean;
  /** The generated source, for tests and `SAGEBRUSH_JIT_DUMP`. */
  src: string;
  /** The compiled function: the context, then the parameters unboxed. */
  run: (c: Ctx, ...args: any[]) => any;
  /** The kinds of the parameters and of the result ("arr": an array), null for the others. */
  keys: (string | null)[];
  result: string | null;
}

/** The `imm` of a call that is the function being compiled itself. */
export const SELF = (): never => { throw new Error("SELF is a marker"); };

const SAFE_LIT = "9007199254740991";
const name = (v: Value) => `v${v.id}`;
const tagName = (v: Value) => `k${v.id}`;

/** A JS literal for a constant of type `t`. */
function lit(x: unknown, t: Ty): string {
  if (t.k === "none" && x === null) return "null";
  if (t.k === "opaque" && typeof x === "string") return JSON.stringify(x);
  if (t.k !== "scalar") return refuse(`a constant of a ${t.k}`);
  if (t.rep === "bool") {
    if (typeof x !== "boolean") return refuse("a bool constant that is not a boolean");
    return String(x);
  }
  if (typeof x === "bigint" && t.rep === "int") return String(x) + "n";
  if (typeof x !== "number") return refuse("this constant");
  if ((t.rep === "int" || t.rep === "i64") && !(Number.isSafeInteger(x) && !Object.is(x, -0))) return refuse(`the int constant ${x} past 2**53`);
  return Object.is(x, -0) ? "-0" : String(x);
}

type Bin = (x: string, y: string) => string;
// (each arithmetic op by its result type: the interpreter's operation, or a deopt where it would raise, warn or leave
//  the safe range)
const ARITH: Record<string, Record<string, Bin>> = {
  add: { "int:py": (x, y) => `H.ia(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} + ${y})`, "f64:py": (x, y) => `(${x} + ${y})`, "f64:np": (x, y) => `H.F(${x} + ${y})`,
    "f32:np": (x, y) => `H.F32(Math.fround(${x}) + Math.fround(${y}))`, "i32:np": (x, y) => `H.i32(H.i32(${x}) + H.i32(${y}))` },
  sub: { "int:py": (x, y) => `H.is(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} - ${y})`, "f64:py": (x, y) => `(${x} - ${y})`, "f64:np": (x, y) => `H.F(${x} - ${y})`,
    "f32:np": (x, y) => `H.F32(Math.fround(${x}) - Math.fround(${y}))`, "i32:np": (x, y) => `H.i32(H.i32(${x}) - H.i32(${y}))` },
  mul: { "int:py": (x, y) => `H.im(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} * ${y})`, "f64:py": (x, y) => `(${x} * ${y})`, "f64:np": (x, y) => `H.F(${x} * ${y})`,
    "f32:np": (x, y) => `H.F32(Math.fround(${x}) * Math.fround(${y}))`, "i32:np": (x, y) => `H.i32(H.i32(${x}) * H.i32(${y}))` },
  div: { "f64:py": (x, y) => `H.fdiv(${x}, ${y})`, "f64:np": (x, y) => `H.Fdiv(${x}, ${y})`, "f32:np": (x, y) => `H.F32div(Math.fround(${x}), Math.fround(${y}))` },
  fdiv: { "int:py": (x, y) => `H.ifd(${x}, ${y})`, "i64:np": (x, y) => `H.safe(H.ifd(${x}, ${y}))`, "f64:py": (x, y) => `H.ffd(${x}, ${y})`, "f64:np": (x, y) => `H.Ffd(${x}, ${y})`, "i32:np": (x, y) => `H.i32(H.ifd(H.i32(${x}), H.i32(${y})))` },
  mod: { "int:py": (x, y) => `H.imod(${x}, ${y})`, "i64:np": (x, y) => `H.imod(${x}, ${y})`, "f64:py": (x, y) => `H.fmod(${x}, ${y})`, "f64:np": (x, y) => `H.Fmod(${x}, ${y})`, "i32:np": (x, y) => `H.imod(H.i32(${x}), H.i32(${y}))` },
  pow: { "f64:py": (x, y) => `H.fpow(${x}, ${y})`, "f64:np": (x, y) => `H.Fpow(${x}, ${y})`, "f32:np": (x, y) => `H.F32pow(Math.fround(${x}), Math.fround(${y}))` },
  band: { "int:py": (x, y) => `H.bit("band", ${x}, ${y})` },
  bor: { "int:py": (x, y) => `H.bit("bor", ${x}, ${y})` },
  bxor: { "int:py": (x, y) => `H.bit("bxor", ${x}, ${y})` },
  shl: { "int:py": (x, y) => `H.shl(${x}, ${y})` },
  shr: { "int:py": (x, y) => `H.shr(${x}, ${y})` },
};
// (bool & bool, | and ^: a bool, Python's)
const SYMBOL: Record<string, string> = { add: "+", sub: "-", mul: "*", div: "/", fdiv: "//", mod: "%", pow: "**", band: "&", bor: "|", bxor: "^", shl: "<<", shr: ">>" };
const BOOL_BIT: Record<string, string> = { band: "&", bor: "|", bxor: "^" };
const UNARY: Record<string, Record<string, (x: string) => string>> = {
  neg: { "int:py": (x) => `(0 - ${x})`, "i64:np": (x) => `(0 - ${x})`, "f64:py": (x) => `(-${x})`, "f64:np": (x) => `(-${x})`, "f32:np": (x) => `(-${x})`, "i32:np": (x) => `H.i32(0 - ${x})` },
  abs: { "int:py": (x) => `Math.abs(${x})`, "i64:np": (x) => `Math.abs(${x})`, "f64:py": (x) => `Math.abs(${x})`, "f64:np": (x) => `Math.abs(${x})`, "f32:np": (x) => `Math.abs(${x})`, "i32:np": (x) => `H.i32(Math.abs(${x}))` },
};
const CMP: Record<string, string> = { lt: "<", le: "<=", eq: "===", ne: "!==", ge: ">=", gt: ">" };

/**
 * The JavaScript for `fn`, typed by inference under `contract`, and the function made from it.  A refusal (an op
 * this backend does not cover) throws a Refusal, as inference's do.
 */
export function emitJs(fn: Fn, contract: Contract, exactInts = false): Compiled {
  const matlab = contract.name === "matlab";
  // (nested blocks and loops in place of the dispatch loop: with exactInts a second, wide copy follows them)
  const direct = exactInts || matlab;
  const errs = verify(fn);
  if (errs.length) throw new Error(`emitJs of an IR function that does not verify: ${errs.join("; ")}`);
  const order = rpo(fn);
  const plan = drawPlan(order);
  // A caller can transfer a disposable contiguous gather to a one-argument
  // helper. Only consume it if the parameter is used exactly once, for a
  // copy in the entry block. Ordinary calls leave the flag undefined.
  const param = !matlab && fn.params.length === 1 ? fn.params[0] : null;
  const refs = param && plan.uses.get(param);
  const take = refs?.length === 1 && refs[0]?.op === "copy" && fn.entry.insts.includes(refs[0]) ? refs[0] : null;
  const fname = fn.name.replace(/[^A-Za-z0-9_$]/g, "_");
  const K: unknown[] = [];
  const konst = (x: unknown) => `K[${K.push(x) - 1}]`;
  const tyOf = (v: Value): Ty => v.ty ?? refuse(`%${v.id} has no type`);
  const keyOf = (v: Value) => tyKey(tyOf(v));
  const isU = (v: Value) => tyOf(v).k === "union";
  const members = (v: Value): ScalarTy[] => {
    const t = tyOf(v);
    return t.k === "union" ? t.members : t.k === "scalar" ? [t] : refuse(`${plain(t)} is used where a number is needed`);
  };
  // (a scalar operand as a number: a bool coerced, as Python's bools are ints)
  const num = (v: Value) => (members(v).some((m) => m.rep === "bool") ? `(+${name(v)})` : name(v));
  const tag = (v: Value) => (isU(v) ? tagName(v) : JSON.stringify(keyOf(v)));
  // Python's number beside a float32 is one itself, also in a comparison.
  const weak = (v: Value, other: Value, e: string) => {
    if (!members(v).some(m => m.box === "py") || !members(other).some(m => m.rep === "f32")) return e;
    const when = [...(isU(v) ? [`${tag(v)}.endsWith("py")`] : []), ...(isU(other) ? [`${tag(other)} === "f32:np"`] : [])];
    return when.length ? `(${when.join(" && ")} ? H.f32(${e}) : ${e})` : `H.f32(${e})`;
  };
  // Lowered tuple literals can carry tags. A join of separately built tuples cannot.
  const unionInTuple = (t: Ty, inTuple: boolean): boolean =>
    t.k === "tuple" ? t.els.some((e) => unionInTuple(e, true)) : t.k === "union" && inTuple;
  // (the function's own parameters and return type included: they are not in any block)
  for (const v of fn.params) if (v.ty && unionInTuple(v.ty, false)) refuse("a tuple whose items change type");
  const taggedTuple = (v: Value | null) => (v as Inst)?.op === "tuple" && (v as Inst).flavor === "py";
  if (fn.ret && unionInTuple(fn.ret, false) && order.some(b => b.term?.k === "ret" && !taggedTuple(b.term.value))) refuse("it returns a tuple whose items change type");
  // (each return builds its own tuple: one of ints and one of floats carry no tags for the joined type)
  if (fn.ret && unionInTuple(fn.ret, false) && order.some(b => b.term?.k === "ret" && tyKey(b.term.value!.ty!) !== tyKey(fn.ret!))) refuse("it returns tuples of different types");
  for (const b of order) for (const v of [...b.params, ...b.insts]) if (v.ty && unionInTuple(v.ty, false) && !taggedTuple(v)) refuse("a tuple whose items change type");
  // (the arrays this call made: stores into them need no log)
  const fresh = new Set<number>();
  for (const b of order) for (const i of b.insts) if (i.op === "alloc" || i.op === "copy") fresh.add(i.id);

  // A binary op's result type for each pair of member types, by the contract (as inference had it).
  const table2 = (inst: Inst, a: Value, b: Value): Record<string, string> => {
    const t: Record<string, string> = {};
    for (const x of members(a)) for (const y of members(b)) t[`${tyKey(x)}|${tyKey(y)}`] = tyKey(contract.result(inst, [x, y]));
    return t;
  };
  const table1 = (inst: Inst, a: Value): Record<string, string> => {
    const t: Record<string, string> = {};
    for (const x of members(a)) t[tyKey(x)] = tyKey(contract.result(inst, [x]));
    return t;
  };
  // (`out = rk`-dispatched code: one case per result type the value may have)
  const byResult = (out: Value, rkExpr: string, each: (rk: string) => string): string[] => {
    if (!isU(out)) return [`${name(out)} = ${each(keyOf(out))};`];
    const lines = [`${tagName(out)} = ${rkExpr};`, `switch (${tagName(out)}) {`];
    for (const m of members(out)) lines.push(`case ${JSON.stringify(tyKey(m))}: ${name(out)} = ${each(tyKey(m))}; break;`);
    lines.push("}");
    return lines;
  };

  // Each slow block has its own switch label. Additional labels *inside*
  // those blocks mark the instruction to retry (or the continuation of a
  // call that returned a wide integer). Fall-through emits each suffix once.
  const offset = fn.blocks.length;
  const resume = (i: Inst) => 2 * offset + i.id;
  const holdsInt = (v: Value) => { const t = tyOf(v); return (t.k === "scalar" || t.k === "union") && members(v).some(m => m.rep === "int"); };
  const checked = (i: Inst) => ["add", "sub", "mul", "pow", "band", "bor", "bxor", "shl", "inv"].includes(i.op) && holdsInt(i);
  const external = (i: Inst) => (typeof i.imm === "bigint" || ["item", "callRuntime", "call"].includes(i.op)) && holdsInt(i);
  // (a * b + c) & m and % 2**k need only the low 32 bits of their integers, and those of a sum, product or shift up
  // are the same whatever is above them. The fast copy computes them in 32-bit arithmetic: no overflow, no BigInt. The
  // operations so replaced have no other use, and nothing between them can go on in the slow copy, which has them all.
  const lowBits = new Map<Inst, { of: Value; mask: number }>(), replaced = new Set<Inst>();
  const LOW = ["add", "sub", "mul", "band", "bor", "bxor", "shl", "neg"];
  const pyInt = (v: Value) => keyOf(v) === "int:py";
  const fixed = (v: Value): number | null => {
    const i = v as Inst;
    if (i.op === "const") return typeof i.imm === "number" && Number.isSafeInteger(i.imm) ? i.imm : null;
    if (!["pow", "shl", "sub"].includes(i.op) || !pyInt(v)) return null;
    const x = fixed(i.args[0]), y = fixed(i.args[1]);
    if (x === null || y === null || (i.op !== "sub" && (y < 0 || y > 64))) return null;
    const r = i.op === "sub" ? x - y : i.op === "pow" ? x ** y : x * 2 ** y;
    return Number.isSafeInteger(r) ? r : null;
  };
  const shift = (i: Inst) => { const n = fixed(i.args[1]); return n !== null && n >= 0 ? n : null; };
  if (exactInts) for (const b of order) b.insts.forEach((i, at) => {
    // (of a whole Rational too)
    const whole = (v: Value) => (tyOf(v).k === "scalar" || isU(v)) && members(v).every(m => m.rep === "int");
    if ((i.op !== "band" && i.op !== "mod") || !pyInt(i) || !i.args.every(whole)) return;
    const second = fixed(i.args[1]), first = i.op === "band" ? fixed(i.args[0]) : null;
    const m = i.op === "mod" ? (second !== null && second > 0 && Number.isInteger(Math.log2(second)) ? second - 1 : null) : second ?? first;
    if (m === null || m < 0 || m > 0xffffffff) return;
    const of = i.args[second === null ? 1 : 0];
    lowBits.set(i, { of, mask: m });
    const tree = new Set<Inst>();
    let from = at;
    const grow = (v: Value) => {
      const x = v as Inst, k = b.insts.indexOf(x);
      if (k < 0 || !LOW.includes(x.op) || !pyInt(x) || fixed(x) !== null || plan.uses.get(x)?.length !== 1 || (x.op === "shl" && shift(x) === null)) return;
      tree.add(x);
      from = Math.min(from, k);
      x.args.forEach(grow);
    };
    grow(of);
    if (b.insts.slice(from, at).every(x => tree.has(x) || (x.op === "const" && typeof x.imm !== "bigint") || fixed(x) !== null || (!checked(x) && !external(x)))) for (const x of tree) replaced.add(x);
  });
  function low(v: Value): string {
    const i = v as Inst;
    if (!replaced.has(i)) return `(${num(v)} | 0)`;
    const [x, y] = i.args;
    switch (i.op) {
      case "neg": return `(0 - ${low(x)} | 0)`;
      case "mul": return `Math.imul(${low(x)}, ${low(y)})`;
      case "shl": return shift(i)! > 31 ? "0" : `(${low(x)} << ${shift(i)})`;
      default: return `(${low(x)} ${{ add: "+", sub: "-", band: "&", bor: "|", bxor: "^" }[i.op as string]} ${low(y)} | 0)`;
    }
  }
  let slow = false;
  function inst(i: Inst, b: Block): string[] {
    const a = i.args, v = name(i);
    if (matlab && i.flavor === "ml") return matlabInst(i, { name, tag, num, konst, isUnion: isU, type: tyOf });
    if (plan.omit.has(i) || (!slow && replaced.has(i))) return [];
    const bits = !slow && lowBits.get(i);
    if (bits) return [`${v} = (${low(bits.of)} & ${bits.mask | 0}) >>> 0;`];
    const fused = plan.fused.get(i);
    if (fused) {
      const args = (a[1] as Inst).args.map(name).join(", ");
      return [`${v} = ${konst(sample)}(c, ${konst(fused.state)}, ${name(a[0])}, ${args}, ${fused.reuse ? v : "null"});`];
    }
    switch (i.op) {
      case "call": case "callRuntime": case "rng": case "slice": case "broadcast": {
        if (i.op === "callRuntime" && i.imm === "power")
          return [`${v} = H.power(c, ${a.map(name).join(", ")});`, `${tagName(i)} = c.rk;`];
        if (typeof i.imm !== "function") return refuse("unresolved " + i.op);
        const direct = i.imm as Direct;
        if ((a.some(isU) && !direct.union) || (isU(i) && i.op !== "call"))
          return refuse(`it calls a function with ${a.filter(isU).map(x => plain(tyOf(x))).join(" and ")}, and the type has to be one of them`);
        const xs = a.map(name).join(", ");
        if (direct.kernel) {
          // (the wide copy's integers may be BigInts, which only the boxed call takes)
          const wide = slow ? a.filter(x => members(x).some(m => m.rep === "int")).map(x => `typeof ${name(x)} === "bigint"`) : [];
          const skip = wide.length ? `${wide.join(" || ")} ? NaN : ` : "";
          const off = direct.normal ? `!(Math.abs(${v}) >= 2.2250738585072014e-308 && ${v} - ${v} === 0)` : `!(${v} - ${v} === 0)`;
          // (a kernel's zero may be negative: an int's never is)
          const zero = holdsInt(i) ? " + 0" : "";
          return [`${v} = ${skip}${konst(direct.kernel)}(${a.map(num).join(", ")})${zero};`, `if (${off}) ${v} = ${konst(direct)}(c, ${xs});`];
        }
        const owned = i.op === "call" && a.length === 1 && plan.fused.get(a[0] as Inst)?.reuse;
        const target = i.imm === SELF ? fname + "$jit" : konst(i.imm);
        const run = `${i.op === "call" ? "c.deep = true; " : ""}${v} = ${target}(c${a.map(x => ", " + name(x)).join("")}${owned ? ", true" : ""});`;
        return isU(i) ? [run, `${tagName(i)} = c.rk;`] : [run];
      }
      case "gather":
        return [`${v} = ${konst(gather)}(c, ${a.map(name).join(", ")});`];
      case "const":
        return [`${v} = ${lit(i.imm, tyOf(i))};`];
      case "add": case "sub": case "mul": case "div": case "fdiv": case "mod": case "pow":
      case "band": case "bor": case "bxor": case "shl": case "shr": {
        const [x, y] = a;
        const whole = [x, y].every(v => members(v).every(m => m.rep !== "f64"));
        const binary = (type: string) => {
          // (a whole Rational is held as its numerator: +, -, * and ** as an int's)
          const qq = type === "int:qq", rk = qq ? "int:py" : type;
          const bits = BOOL_BIT[i.op] || i.op === "shl" || i.op === "shr";
          const l = num(x), r = num(y);
          if (qq && (i.op === "div" || i.op === "fdiv")) return slow ? `H.exactWide(c, ${l}, ${r})` : `H.exact(${l}, ${r})`;
          if (rk === "int:py") {
            if (slow && ["add", "sub", "mul", "pow", "mod", "fdiv"].includes(i.op))
              return `H.wide(c, "${i.op}", ${l}, ${r})`;
            if (slow && bits) return `H.wideBit(c, "${i.op}", ${l}, ${r})`;
            if (exactInts && i.op === "shl") return `H.shiftUp(${l}, ${r})`;
            const op = ({ add: "+", sub: "-", mul: "*" } as Record<string, string>)[i.op];
            if (exactInts && op) return `(${l} ${op} ${r}) + 0`;
            // (written out, so that each place learns that its integers are small)
            if (exactInts && i.op === "mod") return `(${l} >= 0 && ${r} > 0 ? ${l} % ${r} : H.imod(${l}, ${r}))`;
            // (a square or a cube past 2^53 is still past it when rounded)
            if (i.op === "pow") return y && [2, 3].includes((y as Inst).imm as number) && (y as Inst).op === "const" ? `${Array((y as Inst).imm).fill(l).join(" * ")} + 0` : `Math.pow(${l}, ${r}) + 0`;
          }
          const f = ARITH[i.op]?.[rk] ?? refuse(`${i.op} giving ${rk} in the JS backend`);
          if (flexible.on && !slow && i.op === "pow" && (rk === "f64:py" || rk === "f64:np")) return `H.${rk === "f64:py" ? "fpow" : "Fpow"}(${l}, ${r}, Math.pow)`;
          // (a Python int that is no int64 raises beside an np.int64, also where the result would be small)
          if (slow && rk === "i64:np" && (i.op === "fdiv" || i.op === "mod")) return f(`H.narrow(${l})`, `H.narrow(${r})`);
          if (slow && rk === "f64:py") {
            // The result tag alone cannot distinguish int/int from float division.
            if (i.op === "div") {
              const integer = (v: Value) => isU(v) ? `${tag(v)} === "int:py"` : String(keyOf(v) !== "f64:py");
              return `(${integer(x)} && ${integer(y)} ? H.intDiv(${l}, ${r}) : H.fdiv(H.asFloat(${l}), H.asFloat(${r})))`;
            }
            return f(`H.asFloat(${l})`, `H.asFloat(${r})`);
          }
          return f(l, r);
        };
        if (isU(x) || isU(y) || isU(i)) {
          if (((i.op === "pow" || i.op === "fdiv" || i.op === "mod") && !whole) || BOOL_BIT[i.op] || i.op === "shl" || i.op === "shr") refuse(`the operator ${SYMBOL[i.op]} is used on ${plain(tyOf(isU(x) ? x : y))}: the type has to be one of them`);
          const tbl = konst(table2(i, x, y));
          return byResult(i, `${tbl}[${tag(x)} + "|" + ${tag(y)}]`, binary);
        }
        const rk = keyOf(i);
        if (rk === "bool:py" && BOOL_BIT[i.op]) return [`${v} = (${name(x)} ${BOOL_BIT[i.op]} ${name(y)}) !== 0;`];
        return [`${v} = ${binary(rk)};`];
      }
      case "addc": case "subc": case "mulc": {
        // (the result, or the overflow edge: the overflow block re-does the op on the BigInt path, from values before it)
        const [x, y] = a, op = { addc: "+", subc: "-", mulc: "*" }[i.op];
        return [
          `${v} = ${num(x)} ${op} ${num(y)} + 0;`,
          `if (${v} > ${SAFE_LIT} || ${v} < -${SAFE_LIT}) { $b = ${i.overflow!.id}; continue; }`,
        ];
      }
      case "neg": case "abs": {
        const [x] = a;
        const f = (type: string, rk = type === "int:qq" ? "int:py" : type) => slow && rk === "int:py"
          ? (i.op === "neg" ? `H.wide(c, "sub", 0, ${num(x)})` : `(${num(x)} < 0 ? -${num(x)} : ${num(x)})`)
          : (UNARY[i.op][rk] ?? refuse(`${i.op} giving ${rk}`))(num(x));
        if (isU(x) || isU(i)) return byResult(i, `${konst(table1(i, x))}[${tag(x)}]`, rk => f(rk));
        return [`${v} = ${f(keyOf(i))};`];
      }
      case "inv":
        if (isU(a[0])) refuse(`~ is used on ${plain(tyOf(a[0]))}: the type has to be one of them`);
        // (~True is -2 with a DeprecationWarning: the interpreter's)
        if (members(a[0]).some((m) => m.rep === "bool")) refuse("~ of a bool (it warns)");
        return [`${v} = ${slow ? `H.wide(c, "sub", -1, ${num(a[0])})` : exactInts ? `-1 - ${num(a[0])}` : `H.inv(${num(a[0])})`};`];
      case "not":
        // (Python's truth: a number is false only at zero, so not NaN is False)
        return [`${v} = ${num(a[0])} === 0;`];
      case "cmp": {
        const [x, y] = a, op = CMP[String(i.imm)] ?? refuse(`the comparison ${String(i.imm)}`);
        // JS compares a BigInt exactly. NumPy can promote it to a double
        // first, and Python's runtime handles integers outside float range.
        const operand = (v: Value, other: Value) => {
          if (!slow || !members(v).some(m => m.rep === "int")) return num(v);
          if (members(other).some(m => m.box === "np")) return `H.compareInt(${num(v)}, true)`;
          if (members(other).some(m => m.rep === "f64")) return `H.compareInt(${num(v)}, false)`;
          return num(v);
        };
        const e = `${weak(x, y, operand(x, y))} ${slow ? op.replace("===", "==").replace("!==", "!=") : op} ${weak(y, x, operand(y, x))}`;
        if (isU(i)) return [`${tagName(i)} = ${konst(table2(i, x, y))}[${tag(x)} + "|" + ${tag(y)}];`, `${v} = ${e};`];
        return [`${v} = ${e};`];
      }
      case "cast": {
        const [x] = a;
        const from = members(x)[isU(x) ? members(x).findIndex(isFloat) : 0] ?? members(x)[0], to = tyOf(i);
        if (to.k !== "scalar") return refuse(`a cast to a ${to.k}`);
        if (to.rep === "bool") return [`${v} = ${from.rep === "bool" ? name(x) : `${name(x)} !== 0`};`];
        if (to.rep === "f64") return [`${v} = H.asFloat(${num(x)});`];
        if (to.rep === "f32") return [`${v} = H.f32(H.asFloat(${num(x)}));`];
        if (to.rep === "int" || to.rep === "i64" || to.rep === "i32") {
          const e = !isFloat(from) ? num(x) : isU(x) && slow ? `(typeof ${name(x)} === "bigint" ? ${name(x)} : H.trunc(${name(x)}))` : `H.trunc(${num(x)})`;
          return [`${v} = ${to.rep === "i32" ? `H.i32(${slow ? `H.asFloat(${e})` : e})` : to.rep === "i64" && slow ? `H.safe(H.asFloat(${e}))` : e};`];
        }
        return refuse(`a cast to ${tyKey(to)}`);
      }
      case "math": {
        const fnm = String(i.imm), [x] = a;
        if (a.some(isU) && fnm !== "sqrt") refuse(`math.${fnm} of ${plain(tyOf(x))}: the type has to be one of them`);
        const rk = keyOf(i), np = i.flavor === "np";
        // (NumPy's functions of a bool give float16, which is not modelled: the interpreter's)
        if (np && a.some((x) => members(x).some((m) => m.rep === "bool"))) refuse(`np.${fnm} of a bool`);
        const wideFloat = slow ? `H.asFloat(${num(x)})` : num(x);
        const e = (() => {
          switch (fnm) {
            case "isnan": return `(${num(x)} !== ${num(x)})`;
            case "isinf": return `(${num(x)} === Infinity || ${num(x)} === -Infinity)`;
            case "isfinite": return `(${num(x)} - ${num(x)} === 0)`;
            case "fabs": return `Math.abs(${wideFloat})`;
            case "sqrt": return `H.sqrt(${wideFloat})`;
            case "floor": case "ceil": case "trunc":
              // (math's give an int, NumPy's of an int that int, of a float a float)
              if (!np) return !members(x).some(isFloat) ? num(x) : `H.${fnm}(${num(x)})`;
              return rk === "i64:np" || rk === "i32:np" ? num(x) : `Math.${fnm}(${num(x)})`;
            default: return refuse(`the intrinsic ${fnm}: the runtime's kernel is wired in phase C`);
          }
        })();
        return [`${v} = ${e};`];
      }
      case "len": {
        // (the contract has checked the dimension: a constant within the rank)
        const d = (a[1] as Inst).imm;
        if (!(typeof d === "number" && Number.isInteger(d) && d >= 0)) return refuse("len with a dimension that is not a constant");
        // (a dimension past 2^53, an empty array's, deopts)
        return [`${v} = H.safe(${name(a[0])}.shape[${d}]);`];
      }
      case "load": {
        const arr = tyOf(a[0]);
        if (arr.k !== "arr") return refuse("a load from a non-array");
        const p = place(a[0], a.slice(1));
        // (an int64 element past 2^53, inexact in its Float64Array storage, deopts)
        const e = `${name(a[0])}.data[${p}]`;
        return [`${v} = ${arr.el.rep === "bool" ? `${e} !== 0` : arr.el.rep === "i64" ? `H.safe(${e})` : arr.el.rep === "f32" ? `H.ld32(${name(a[0])}.data, ${p})` : e};`];
      }
      case "store": {
        const arr = tyOf(a[0]), val = a[a.length - 1];
        if (arr.k !== "arr") return refuse("a store into a non-array");
        if (isU(val) && (arr.el.rep === "i64" || arr.el.rep === "i32")) refuse(`it stores ${plain(tyOf(val))} into an array of integers`);
        const vt = members(val)[0], el = arr.el.rep;
        const x = el === "bool"
          ? `(${num(val)} !== 0 ? 1 : 0)`
          : el === "f32" ? `H.f32(${slow ? `H.asFloat(${num(val)})` : num(val)})`
          : slow && el === "f64" ? `H.asFloat(${num(val)})`
          : (el === "i64" || el === "i32") && isFloat(vt) ? refuse("it stores a float into an array of integers")
          : el === "i32" ? `H.i32(${slow ? `H.asFloat(${num(val)})` : num(val)})` : num(val);
        const p = place(a[0], a.slice(1, -1));
        return [fresh.has(a[0].id) ? `${name(a[0])}.data[${p}] = ${x};` : `H.st(c, ${name(a[0])}.data, ${p}, ${x});`];
      }
      case "alloc": {
        const t = tyOf(i);
        if (t.k !== "arr") return refuse("an alloc of a non-array");
        if (typeof i.imm === "function") return [`${v} = ${konst(i.imm)}(c${a.map(x => ", " + name(x)).join("")});`];
        const dims = tyOf(a[0]).k === "tuple" ? name(a[0]) : `[${a.map(num).join(", ")}]`;
        const make = `H.alloc(${JSON.stringify(tyKey(t.el))}, ${dims})`;
        return [`${v} = ${i.imm === "np.ones" ? `H.ones(${make})` : make};`];
      }
      case "copy":
        if (tyOf(a[0]).k !== "arr") refuse("copy of a non-array");
        if (i === take) return [`${v} = $owned ? ${name(a[0])} : H.copy(${name(a[0])});`];
        return [`${v} = H.copy(${name(a[0])});`];
      case "reduce": {
        const arr = tyOf(a[0]), how = String(i.imm);
        if (arr.k !== "arr") return refuse("a reduction of a non-array");
        // (Stop polled before a reduction, as the interpreter's own loops are; an int64 sum also inside)
        const poll = "if (INTR[0] & 17) H.intr(c);";
        if (arr.el.rep === "f32") return [poll, `${v} = ${konst(reduce32(how))}(${name(a[0])});`];
        if (how === "median") return [poll, `${v} = ${konst(median)}(c, ${name(a[0])}, ${plan.partition.has(i)});`];
        if (how === "sum") return [poll, `${v} = ${arr.el.rep === "f64" ? `H.sumF(${name(a[0])})` : `H.sumI(c, ${name(a[0])})`};`];
        if (how === "mean") return [poll, `${v} = H.meanF(c, ${name(a[0])});`];
        return refuse(`np.${how} of an array of ${arr.el.rep}`);
      }
      case "tuple":
        if (!a.some(x => tyOf(x).k === "scalar" && /^f/.test((tyOf(x) as { rep: string }).rep)))
          return [`${v} = [${a.map(x => isU(x) ? `[${name(x)}, ${tag(x)}]` : name(x)).join(", ")}];`];
        // (an array that has held an object keeps a NaN's bits; one of nothing but floats need not)
        return [`${v} = [${a.map(() => "null").join(", ")}];`, ...a.map((x, k) => `${v}[${k}] = ${isU(x) ? `[${name(x)}, ${tag(x)}]` : name(x)};`)];
      case "item":
        if (isU(i)) refuse("item with a union type");
        return [`${v} = ${name(a[0])}[${Number(i.imm)}];`];
      case "shape": {
        const t = tyOf(a[0]);
        if (i.flavor === "py" && t.k !== "arr") refuse("shape of a non-array");
        return [`${v} = ${t.k === "arr" ? `${name(a[0])}.shape.map(H.safe)` : "[]"};`];
      }
      case "bshape": {
        const sh = (x: Value) => (tyOf(x).k === "arr" ? `${name(x)}.shape` : "[]");
        return [`${v} = H.bshape(${sh(a[0])}, ${sh(a[1])});`];
      }
      default:
        return refuse(`${i.op} in the JS backend (phase C)`);
    }
    // (the element's place: offset plus each in-range index times its stride)
    function place(arr: Value, idx: Value[]): string {
      const A = name(arr);
      return [`${A}.offset`, ...idx.map((x, d) => `H.${i.flavor === "py" ? "wrap" : "bx"}(${num(x)}, ${A}.shape[${d}]) * ${A}.strides[${d}]`)].join(" + ");
    }
  }

  // an edge: the target's parameters assigned at once (each argument read before any parameter is written)
  function edge(to: Block, args: Value[]): string[] {
    const out: string[] = [];
    const tmp = args.map((x, k) => `t${k}`);
    if (args.length) {
      out.push(`{ const ${args.map((x, k) => `${tmp[k]} = ${name(x)}`).join(", ")};`);
      to.params.forEach((p, k) => {
        if (isU(p)) out.push(`const ${tmp[k]}k = ${tag(args[k])};`);
      });
      to.params.forEach((p, k) => {
        out.push(`${name(p)} = ${tmp[k]};`);
        if (isU(p)) out.push(`${tagName(p)} = ${tmp[k]}k;`);
        // (null: a variable without a value yet)
        if (matlab && tyOf(args[k]).k === "arr") out.push(`if (${name(p)} !== null) { ${arrayLocals(p, name).set[0]} }`);
      });
      out.push("}");
    }
    if (!slow && direct) out.push(visited.has(to) ? `continue l${to.id};` : `break f${to.id};`);
    else out.push(`$b = ${to.id + (slow ? offset : 0)}; continue;`);
    return out;
  }

  const lines: string[] = [];
  const decl: string[] = [];
  const init = (v: Value) => {
    const t = v.ty!;
    return t.k === "scalar" ? (t.rep === "bool" ? "false" : "0") : t.k === "union" ? (t.members[0].rep === "bool" ? "false" : "0") : "null";
  };
  if (matlab) for (const v of [...fn.params, ...order.flatMap(b => [...b.params, ...b.insts])]) if (tyOf(v).k === "arr") decl.push(...arrayLocals(v, name).declare);
  for (const b of order) {
    for (const p of b.params) {
      decl.push(`${name(p)} = ${init(p)}`);
      if (isU(p)) decl.push(`${tagName(p)} = ""`);
    }
    for (const i of b.insts) {
      decl.push(`${name(i)} = ${init(i)}`);
      if (isU(i)) decl.push(`${tagName(i)} = ""`);
    }
  }
  const dead = matlab ? deadArrays(order, fn.params) : null;
  const free = (vs: Iterable<Value> | undefined) => { for (const v of vs ?? []) lines.push(`${name(v)} = ${name(v)}d = null;`); };
  const visited = new Set<Block>();
  const fast = new Map<Block, string[]>();
  const retU = fn.ret?.k === "union";
  for (const wide of exactInts ? [false, true] : [false]) {
    slow = wide;
    for (const b of order) {
      visited.add(b);
      const from = lines.length;
      if (slow || !direct) lines.push(`case ${b.id + (slow ? offset : 0)}:`);
      if (b.poll) lines.push("if (INTR[0] & 17) H.intr(c);");
      if (dead) free(dead.at.get(b));
      for (const i of b.insts) {
        if (slow && checked(i)) lines.push(`case ${resume(i)}:`);
        lines.push(...atLine(i.line, () => inst(i, b)));
        if (matlab && tyOf(i).k === "arr") lines.push(...arrayLocals(i, name).set);
        if (dead) free(dead.after.get(i));
        if (!matlab && !slow && checked(i) && !lowBits.has(i) && !replaced.has(i)) {
          const guard = isU(i) ? `${tag(i)}.startsWith("int:") && ` : "";
          const jump = exactInts ? `$b = ${resume(i)}; break fast;` : 'H.bail("int past 2**53");';
          lines.push(`if (${guard}Math.abs(${name(i)}) > ${SAFE_LIT}) { ${jump} }`);
        }
        if (exactInts && external(i)) lines.push(slow ? `case ${resume(i)}:` :
          `if (typeof ${name(i)} === "bigint") { $b = ${resume(i)}; break fast; }`);
      }
      const t = b.term!;
      if (t.k === "br") lines.push(...edge(t.to, t.args));
      else if (t.k === "cbr") {
        const cv = atLine(t.line, () => members(t.cond).every((m) => m.rep === "bool") ? name(t.cond) : `${num(t.cond)} !== 0`);
        lines.push(`if (${cv}) {`, ...edge(t.then, t.thenArgs), "} else {", ...edge(t.else, t.elseArgs), "}");
      } else if (t.k === "ret") {
        if (t.value === null) lines.push("return null;");
        else {
          if (retU) lines.push(`c.rk = ${tag(t.value)};`);
          lines.push(`return ${name(t.value)};`);
        }
      } else lines.push(`H.bail(${JSON.stringify(t.reason)});`);
      if (!slow && direct) fast.set(b, lines.splice(from));
    }
  }
  const params = fn.params.map(name);
  if (take) params.push("$owned");
  const large = fn.params.filter(p => keyOf(p).startsWith("int:")).map(p => `typeof ${name(p)} === "bigint"`).join(" || ");
  const src = [
    `return function ${fname}$jit(c${params.map((p) => `, ${p}`).join("")}) {`,
    ...(decl.length ? [`let ${decl.join(", ")};`] : []),
    ...(matlab ? fn.params.filter(p => keyOf(p).startsWith("arr")).flatMap(p => arrayLocals(p, name).set) : []),
    `let $b = ${exactInts && large ? `(${large}) ? ${fn.entry.id + offset} : ` : ""}${fn.entry.id};`,
    ...(direct ? [`fast: if ($b === ${fn.entry.id}) {`, ...structured(order, fast), "}"] : []),
    "for (;;) switch ($b) {",
    ...lines,
    `default: H.bail("no block " + $b);`,
    "}",
    "};",
  ].join("\n");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const run = new Function("H", "INTR", "K", src)(H, INTR, K), shares = (run as Callee).shares = sharing(fn);
  // (the kinds of numbers and arrays, looked up once)
  const key = (t: Ty) => t.k === "scalar" ? tyKey(t) : t.k === "arr" ? "arr" : null;
  return { fn, src, run, shares, exactInts, keys: fn.params.map(p => key(p.ty!)), result: fn.ret!.k === "scalar" ? tyKey(fn.ret!) : null };
}

/**
 * A NaN equals nothing, but `in`, list.index and a set find the same object again. (Python's own NaN is a plain number
 * here and always finds itself. An np.float64 is an object.) So a result that holds an np.float64 NaN more than once, or
 * one this call may not have made (an argument, a global's, a callee's), is the interpreter's to give: the call is
 * undone. Asked for only where a function was compiled without a marker.
 */
function exactNaN(fn: Fn, r: any, rk: string, args: any[]): void {
  const made = (t: Ty, v: any, k: string, box = /^f..:np$/): number =>
    t.k === "tuple" ? t.els.reduce((n, e, i) => n + (e.k === "union" ? made(e, v[i][0], v[i][1], box) : made(e, v[i], "", box)), 0) :
    t.k === "scalar" || t.k === "union" ? +((t.k === "union" ? k : tyKey(t)) .match(box) !== null && v !== v) : 0;
  const given = (x: any): boolean => Array.isArray(x) ? x.some(given) :
    x !== null && typeof x === "object" && "$v" in x && (typeof x.$v === "number" ? x.$v !== x.$v : x.$v instanceof Obj.FloatBox && x.$v.v !== x.$v.v);
  const n = made(fn.ret!, r, rk);
  // (a Python float NaN has an identity where float() made it, and none where arithmetic did: the interpreter's to say)
  if (made(fn.ret!, r, rk, /^f64:py$/)) H.bail("a float NaN that may be an object of its own");
  if (n > 1 || n && (args.some(given) || rpo(fn).some(b => b.insts.some(i => i.op === "call" || i.op === "callRuntime"))))
    H.bail("an np.float64 NaN that may be the same object as another");
}

/** A compiled call that a check undoes, to compare it with the interpreter's (auto.ts). */
export interface Held {
  ms: number;
  /** It used no array from outside the call, returned none and drew no random number: it can be run again. */
  readonly pure: boolean;
  undo(): void;
  /** After the interpreter's call: how its result, its stores or its random numbers differ from the compiled call's. */
  differs(value: any): string | null;
}
/** Told that a compiled call has answered; `make` keeps what it did. */
export type Hold = (make: () => Held) => void;

const arraysIn = (x: any): NDArray[] => x instanceof NDArray ? [x] : Array.isArray(x) ? x.flatMap(arraysIn) : [];
/** `given`: the arrays the call did not make, its arguments' and the globals' it uses. */
function holdCall(c: Ctx, given: NDArray[], value: any): Held {
  const after = new Map<any, any>(), touched = new Set<any>(given.map(x => x.data)), made = new Map<any, any>();
  let bytes = 0;
  for (const d of touched) bytes += d.byteLength;
  admitWork(bytes, "the JIT's check");
  for (const d of touched) after.set(d, d.slice());
  // (kept before the call is undone: its log can name arrays it made)
  for (const a of arraysIn(value)) if (!touched.has(a.data)) made.set(a, ndCopy(a).data);
  const gens = [...(c.gens ?? [])].map(([g, { spare }]) => ({ g, ...genNow(g, spare) }));
  const list = (a: any, b: any) => {
    for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return i;
    return -1;
  };
  const show = (x: any) => { try { return repr(x); } catch { return "?"; } };
  const same = (a: any, b: any): boolean => {
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return Object.is(a, b);
    if (a instanceof NDArray) {
      if (!(b instanceof NDArray) || a.dt !== b.dt || a.ro !== b.ro || list(a.shape, b.shape) >= 0 || a.ndim !== b.ndim || list(a.strides, b.strides) >= 0) return false;
      // (an array that shares memory with one given to the call has to be that array, or the same view of it)
      if (touched.has(a.data) || touched.has(b.data)) return a.data === b.data && a.offset === b.offset && given.includes(a) === given.includes(b) && (!given.includes(a) || a === b);
      return list(made.get(a), ndCopy(b).data) < 0;
    }
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && Obj.typeOf(a) === Obj.typeOf(b) && a.every((x, i) => same(x, b[i]));
    if (a instanceof Obj.FloatBox) return b instanceof Obj.FloatBox && Object.is(a.v, b.v);
    if (whole(a)) return whole(b) && Obj.getattr(a, "_numerator") === Obj.getattr(b, "_numerator");
    return a.constructor === b.constructor && "$v" in a && same(a.$v, b.$v);
  };
  return {
    ms: 0,
    pure: !given.length && !made.size && !gens.length,
    undo: () => rollback(c),
    differs(v) {
      if (!same(value, v)) return value instanceof NDArray || v instanceof NDArray ? "The array it returned differs." :
        `Compiled: ${show(value)}. Python: ${show(v)}.`;
      for (const [d, was] of after) {
        const i = list(was, d);
        if (i >= 0) return `Element ${i} of an array it stores into differs: compiled ${was[i]}, Python ${d[i]}.`;
      }
      for (const s of gens)
        if (s.pos !== s.g.pos || s.hasGauss !== s.spare.hasGauss || !Object.is(s.gauss, s.spare.gauss) || list(s.key, s.g.key) >= 0) return "The random numbers it drew differ.";
      return null;
    },
  };
}

/** The outcome of a compiled call: its value boxed for the interpreter, or the deopt's reason (the call undone). */
export type Outcome = { ok: true; value: any } | { ok: false; why: string; /** Not a deopt: to be repeated by the interpreter, this many ms. */ repeat?: number };

/**
 * Calls `comp` with interpreter values `args`, of the types its parameters were specialised to: unboxed, run, the
 * result boxed.  On a deopt, or any exception other than the interrupt, the call is rolled back and the reason
 * returned: the caller runs the interpreter.
 */
export function invoke(comp: Compiled, args: any[], counters?: { bigints: number; exact?: boolean }, spec?: Spec, hold?: Hold): Outcome {
  const c = newCtx(), start = spec?.wide ? performance.now() : 0;
  if (start) c.timed = true;
  // (it can be undone after its last store: exactNaN, a check, wide.ts)
  if (start || counters?.exact) c.deep = true;
  try {
    // (the context first: an array of nothing but floats need not keep a NaN's bits)
    const { keys, run } = comp, all: any[] = [c];
    for (let k = 0; k < keys.length; k++) {
      const x = args[k], key = keys[k];
      all.push(key === null ? unboxValue(comp.fn.params[k].ty!, x, comp.exactInts) : typeof x === "bigint" && comp.exactInts ? x : unbox(key, x));
    }
    const xs = all.length === 2 || all.length === 3 ? all : all.slice(1);
    const r = all.length === 2 ? run(c, all[1]) : all.length === 3 ? run(c, all[1], all[2]) : run(c, ...xs);
    if (counters?.exact) exactNaN(comp.fn, r, c.rk, args);
    if (spec && !always.on && (c.bigints || start)) {
      const end = start && performance.now();
      if (!start) spec.wide = true;
      else if (repeats(spec, end - start, c.bigints > 0 && (end - c.since) * 2 > end - start)) {
        rollback(c);
        return { ok: false, why: "", repeat: end - start };
      }
    }
    const value = comp.result ? H.boxed(comp.result, r) : box(comp.fn.ret!, r, c.rk);
    if (counters?.exact && comp.shares) exactObjects(comp.shares, value, args);
    hold?.(() => holdCall(c, [...arraysIn(args), ...(comp.arrays ?? []).map(read => read())], value));
    return { ok: true, value };
  } catch (e) {
    if (c.intr || Obj.isinstance(e, Obj.T.KeyboardInterrupt)) throw e;
    rollback(c);
    const why = e instanceof Deopt ? e.why : `exception: ${e instanceof Error ? e.message : Obj.isinstance(e, Obj.T.BaseException) ? Obj.typeName(e) : String(e)}`;
    return { ok: false, why };
  } finally {
    if (counters) counters.bigints += c.bigints;
  }
}
