// The JIT's JS backend (design/jit.md §3.3): a typed, verified IR function to one JavaScript function, made once with
// `new Function` per specialisation.  Values are typed locals (a JS number or boolean, an NDArray, a JS array for a
// tuple); a union-typed value carries its current member's type key in a second local, its tag.  Blocks become the
// cases of one dispatch loop, block parameters plain locals assigned on each edge; a checked op's overflow edge is a
// jump to its block from the middle of the source block (only values before the op are used there: the verifier's
// rule).  Every operation is the interpreter's, exactly, or a deopt (src/jit/rt.ts): the emitter never answers
// differently from the interpreter, it declines to answer.
//
import { type Block, type Fn, type Inst, type ScalarTy, type Ty, type Value, rpo, tyKey, verify } from "./ir";
import { type Contract, refuse } from "./infer";
import { type Ctx, Deopt, H, INTR, box, newCtx, rollback, unboxValue } from "./rt";
import { structured } from "./structured";
import { drawPlan, gather, median, sample } from "./python-ops";
import { arrayLocals, deadArrays, matlabInst } from "./emit-matlab";
import * as Obj from "../runtime/object";


export interface Compiled {
  fn: Fn;
  exactInts: boolean;
  /** The generated source, for tests and `SAGEBRUSH_JIT_DUMP`. */
  src: string;
  /** The compiled function: the context, then the parameters unboxed. */
  run: (c: Ctx, ...args: any[]) => any;
}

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
  if (typeof x !== "number") return refuse(`a ${tyKey(t)} constant that is not a JS number (the BigInt path is the lowering's)`);
  if ((t.rep === "int" || t.rep === "i64") && !(Number.isSafeInteger(x) && !Object.is(x, -0))) return refuse(`the int constant ${x} past 2**53`);
  return Object.is(x, -0) ? "-0" : String(x);
}

type Bin = (x: string, y: string) => string;
// (each arithmetic op by its result type: the interpreter's operation, or a deopt where it would raise, warn or leave
//  the safe range)
const ARITH: Record<string, Record<string, Bin>> = {
  add: { "int:py": (x, y) => `H.ia(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} + ${y})`, "f64:py": (x, y) => `(${x} + ${y})`, "f64:np": (x, y) => `H.F(${x} + ${y})` },
  sub: { "int:py": (x, y) => `H.is(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} - ${y})`, "f64:py": (x, y) => `(${x} - ${y})`, "f64:np": (x, y) => `H.F(${x} - ${y})` },
  mul: { "int:py": (x, y) => `H.im(${x}, ${y})`, "i64:np": (x, y) => `H.safe(${x} * ${y})`, "f64:py": (x, y) => `(${x} * ${y})`, "f64:np": (x, y) => `H.F(${x} * ${y})` },
  div: { "f64:py": (x, y) => `H.fdiv(${x}, ${y})`, "f64:np": (x, y) => `H.Fdiv(${x}, ${y})` },
  fdiv: { "int:py": (x, y) => `H.ifd(${x}, ${y})`, "i64:np": (x, y) => `H.safe(H.ifd(${x}, ${y}))`, "f64:py": (x, y) => `H.ffd(${x}, ${y})`, "f64:np": (x, y) => `H.Ffd(${x}, ${y})` },
  mod: { "int:py": (x, y) => `H.imod(${x}, ${y})`, "i64:np": (x, y) => `H.imod(${x}, ${y})`, "f64:py": (x, y) => `H.fmod(${x}, ${y})`, "f64:np": (x, y) => `H.Fmod(${x}, ${y})` },
  pow: { "f64:py": (x, y) => `H.fpow(${x}, ${y})`, "f64:np": (x, y) => `H.Fpow(${x}, ${y})` },
  band: { "int:py": (x, y) => `H.bit("band", ${x}, ${y})` },
  bor: { "int:py": (x, y) => `H.bit("bor", ${x}, ${y})` },
  bxor: { "int:py": (x, y) => `H.bit("bxor", ${x}, ${y})` },
  shl: { "int:py": (x, y) => `H.shl(${x}, ${y})` },
  shr: { "int:py": (x, y) => `H.shr(${x}, ${y})` },
};
// (bool & bool, | and ^: a bool, Python's)
const BOOL_BIT: Record<string, string> = { band: "&", bor: "|", bxor: "^" };
const UNARY: Record<string, Record<string, (x: string) => string>> = {
  neg: { "int:py": (x) => `(0 - ${x})`, "i64:np": (x) => `(0 - ${x})`, "f64:py": (x) => `(-${x})`, "f64:np": (x) => `(-${x})` },
  abs: { "int:py": (x) => `Math.abs(${x})`, "i64:np": (x) => `Math.abs(${x})`, "f64:py": (x) => `Math.abs(${x})`, "f64:np": (x) => `Math.abs(${x})` },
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
  const K: unknown[] = [];
  const konst = (x: unknown) => `K[${K.push(x) - 1}]`;
  const tyOf = (v: Value): Ty => v.ty ?? refuse(`%${v.id} has no type`);
  const keyOf = (v: Value) => tyKey(tyOf(v));
  const isU = (v: Value) => tyOf(v).k === "union";
  const members = (v: Value): ScalarTy[] => {
    const t = tyOf(v);
    return t.k === "union" ? t.members : t.k === "scalar" ? [t] : refuse(`a ${t.k} where a scalar is needed`);
  };
  // (a scalar operand as a number: a bool coerced, as Python's bools are ints)
  const num = (v: Value) => (members(v).some((m) => m.rep === "bool") ? `(+${name(v)})` : name(v));
  const tag = (v: Value) => (isU(v) ? tagName(v) : JSON.stringify(keyOf(v)));
  // Keep a parallel reference for values that may pass an object through
  // unchanged. Arrays are already objects, Python integers are primitives.
  const boxed = (v: Value) => tyOf(v).k === "tuple" ||
    (["scalar", "union"].includes(tyOf(v).k) && members(v).some(m => m.rep === "f64" || m.box === "np"));
  const track = !matlab && fn.params.some(boxed);
  const nestedOrigins = !matlab && order.some(block => block.insts.some(i => i.op === "call" && i.args.some(boxed)));
  const refsOf = new Map<Value, string>();
  const origin = (v: Value) => refsOf.get(v) ?? "undefined";
  // Lowered tuple literals can carry tags. A join of separately built tuples cannot.
  const unionInTuple = (t: Ty, inTuple: boolean): boolean =>
    t.k === "tuple" ? t.els.some((e) => unionInTuple(e, true)) : t.k === "union" && inTuple;
  // (the function's own parameters and return type included: they are not in any block)
  for (const v of fn.params) if (v.ty && unionInTuple(v.ty, false)) refuse("a tuple holding a union (phase C)");
  const taggedTuple = (v: Value | null) => (v as Inst)?.op === "tuple" && (v as Inst).flavor === "py";
  if (fn.ret && unionInTuple(fn.ret, false) && order.some(b => b.term?.k === "ret" && !taggedTuple(b.term.value))) refuse("a tuple holding a union (phase C)");
  for (const b of order) for (const v of [...b.params, ...b.insts]) if (v.ty && unionInTuple(v.ty, false) && !taggedTuple(v)) refuse("a tuple holding a union (phase C)");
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
  const checked = (i: Inst) => ["add", "sub", "mul", "pow"].includes(i.op) &&
    (keyOf(i) === "int:py" || (isU(i) && members(i).some(t => t.rep === "int")));
  const external = (i: Inst) => (typeof i.imm === "bigint" || ["item", "callRuntime", "call"].includes(i.op)) &&
    (keyOf(i) === "int:py" || (isU(i) && members(i).some(t => t.rep === "int")));
  let slow = false;
  function inst(i: Inst, b: Block): string[] {
    const a = i.args, v = name(i);
    if (matlab && i.flavor === "ml") return matlabInst(i, { name, tag, num, konst, isUnion: isU, type: tyOf });
    if (plan.omit.has(i)) return [];
    const fused = plan.fused.get(i);
    if (fused) {
      const args = (a[1] as Inst).args.map(name).join(", ");
      return [`${v} = ${konst(sample)}(c, ${konst(fused.state)}, ${name(a[0])}, ${args}, ${fused.reuse ? v : "null"});`];
    }
    switch (i.op) {
      case "call": case "callRuntime": case "rng": case "slice": case "broadcast": {
        if (i.op === "callRuntime" && i.imm === "power")
          return [`${v} = H.power(c, ${a.map(name).join(", ")});`, `${tagName(i)} = c.rk;`];
        if (typeof i.imm !== "function" || a.some(isU) || isU(i)) return refuse("unresolved " + i.op);
        const owned = i.op === "call" && a.length === 1 && plan.fused.get(a[0] as Inst)?.reuse;
        const run = `${v} = ${konst(i.imm)}(c${a.map(x => ", " + name(x)).join("")}${owned ? ", true" : ""});`;
        if (i.op !== "call" || !a.some(boxed)) return [run];
        return [`c.originals = [${a.map(origin).join(", ")}];`, run,
          ...(refsOf.has(i) ? [`${origin(i)} = c.original;`] : [])];
      }
      case "gather":
        return [`${v} = ${konst(gather)}(c, ${a.map(name).join(", ")});`];
      case "const":
        return [`${v} = ${lit(i.imm, tyOf(i))};`];
      case "add": case "sub": case "mul": case "div": case "fdiv": case "mod": case "pow":
      case "band": case "bor": case "bxor": case "shl": case "shr": {
        const [x, y] = a;
        const binary = (rk: string) => {
          const bits = BOOL_BIT[i.op] || i.op === "shl" || i.op === "shr";
          const operand = (v: Value) => slow && bits ? `H.bitArg(${num(v)})` : num(v);
          const l = operand(x), r = operand(y);
          if (rk === "int:py") {
            if (slow && ["add", "sub", "mul", "pow", "mod", "fdiv"].includes(i.op))
              return `H.wide(c, "${i.op}", ${l}, ${r})`;
            const op = ({ add: "+", sub: "-", mul: "*" } as Record<string, string>)[i.op];
            if (exactInts && op) return `(${l} ${op} ${r}) + 0`;
            if (i.op === "pow") return `Math.pow(${l}, ${r}) + 0`;
          }
          const f = ARITH[i.op]?.[rk] ?? refuse(`${i.op} giving ${rk} in the JS backend`);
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
          if (i.op === "pow" || i.op === "fdiv" || i.op === "mod" || BOOL_BIT[i.op] || i.op === "shl" || i.op === "shr") refuse(`${i.op} of a union (phase C)`);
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
        const f = (rk: string) => slow && rk === "int:py"
          ? (i.op === "neg" ? `H.wide(c, "sub", 0, ${num(x)})` : `(${num(x)} < 0 ? -${num(x)} : ${num(x)})`)
          : (UNARY[i.op][rk] ?? refuse(`${i.op} giving ${rk}`))(num(x));
        if (isU(x) || isU(i)) return byResult(i, `${konst(table1(i, x))}[${tag(x)}]`, f);
        return [`${v} = ${f(keyOf(i))};`];
      }
      case "inv":
        if (isU(a[0])) refuse("~ of a union (phase C)");
        // (~True is -2 with a DeprecationWarning: the interpreter's)
        if (members(a[0]).some((m) => m.rep === "bool")) refuse("~ of a bool (it warns)");
        return [`${v} = H.inv(${slow ? `H.bitArg(${num(a[0])})` : num(a[0])});`];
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
        const e = `${operand(x, y)} ${slow ? op.replace("===", "==").replace("!==", "!=") : op} ${operand(y, x)}`;
        if (isU(i)) return [`${tagName(i)} = ${konst(table2(i, x, y))}[${tag(x)} + "|" + ${tag(y)}];`, `${v} = ${e};`];
        return [`${v} = ${e};`];
      }
      case "cast": {
        const [x] = a;
        if (isU(x)) refuse("a cast of a union (phase C)");
        const from = members(x)[0], to = tyOf(i);
        if (to.k !== "scalar") return refuse(`a cast to a ${to.k}`);
        if (to.rep === "bool") return [`${v} = ${from.rep === "bool" ? name(x) : `${name(x)} !== 0`};`];
        if (to.rep === "f64") return [`${v} = H.asFloat(${num(x)});`];
        if (to.rep === "int" || to.rep === "i64") return [`${v} = ${from.rep === "f64" ? `H.trunc(${name(x)})` : num(x)};`];
        return refuse(`a cast to ${tyKey(to)}`);
      }
      case "math": {
        const fnm = String(i.imm), [x] = a;
        if (a.some(isU) && fnm !== "sqrt") refuse(`${fnm} of a union (phase C)`);
        const rk = keyOf(i), np = i.flavor === "np";
        // (NumPy's functions of a bool give float16, which is not modelled: the interpreter's)
        if (np && a.some((x) => members(x).some((m) => m.rep === "bool"))) refuse(`np.${fnm} of a bool`);
        const e = (() => {
          switch (fnm) {
            case "isnan": return `(${num(x)} !== ${num(x)})`;
            case "isinf": return `(${num(x)} === Infinity || ${num(x)} === -Infinity)`;
            case "isfinite": return `(${num(x)} - ${num(x)} === 0)`;
            case "fabs": return `Math.abs(${num(x)})`;
            case "sqrt": return `H.sqrt(${num(x)})`;
            case "floor": case "ceil": case "trunc":
              // (math's give an int, NumPy's of an int that int, of a float a float)
              if (!np) return `H.${fnm}(${num(x)})`;
              return rk === "i64:np" ? num(x) : `Math.${fnm}(${num(x)})`;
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
        return [`${v} = ${arr.el.rep === "bool" ? `${e} !== 0` : arr.el.rep === "i64" ? `H.safe(${e})` : e};`];
      }
      case "store": {
        const arr = tyOf(a[0]), val = a[a.length - 1];
        if (arr.k !== "arr") return refuse("a store into a non-array");
        if (isU(val) && arr.el.rep === "i64") refuse("storing a union into an integer or bool array");
        const vt = members(val)[0], el = arr.el.rep;
        const x = el === "bool"
          ? `(${num(val)} !== 0 ? 1 : 0)`
          : slow && el === "f64" ? `H.asFloat(${num(val)})`
          : el === "i64" && vt.rep === "f64" ? refuse("storing a float into an int64 array (NumPy's cast: phase C)") : num(val);
        const p = place(a[0], a.slice(1, -1));
        return [fresh.has(a[0].id) ? `${name(a[0])}.data[${p}] = ${x};` : `H.st(c, ${name(a[0])}.data, ${p}, ${x});`];
      }
      case "alloc": {
        const t = tyOf(i);
        if (t.k !== "arr") return refuse("an alloc of a non-array");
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
        if (how === "median") return [poll, `${v} = ${konst(median)}(c, ${name(a[0])}, ${plan.partition.has(i)});`];
        if (how === "sum") return [poll, `${v} = ${arr.el.rep === "f64" ? `H.sumF(${name(a[0])})` : `H.sumI(c, ${name(a[0])})`};`];
        if (how === "mean") return [poll, `${v} = H.meanF(${name(a[0])});`];
        return refuse(`np.${how} of an array of ${arr.el.rep} (phase C)`);
      }
      case "tuple":
        return [`${v} = [${a.map(x => isU(x) ? `[${name(x)}, ${tag(x)}]` : name(x)).join(", ")}];`];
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
        if (refsOf.has(p)) out.push(`const ${tmp[k]}r = ${origin(args[k])};`);
        if (isU(p)) out.push(`const ${tmp[k]}k = ${tag(args[k])};`);
      });
      to.params.forEach((p, k) => {
        out.push(`${name(p)} = ${tmp[k]};`);
        if (refsOf.has(p)) out.push(`${origin(p)} = ${tmp[k]}r;`);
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
  function reference(v: Value, initial = "undefined") {
    if (!track || !boxed(v)) return;
    refsOf.set(v, `r${v.id}`);
    decl.push(`${origin(v)} = ${initial}`);
  }
  // Save parameter references before any nested call replaces c.originals.
  fn.params.forEach((p, i) => reference(p, `c.originals?.[${i}]`));
  const init = (v: Value) => {
    const t = v.ty!;
    return t.k === "scalar" ? (t.rep === "bool" ? "false" : "0") : t.k === "union" ? (t.members[0].rep === "bool" ? "false" : "0") : "null";
  };
  if (matlab) for (const v of [...fn.params, ...order.flatMap(b => [...b.params, ...b.insts])]) if (tyOf(v).k === "arr") decl.push(...arrayLocals(v, name).declare);
  for (const b of order) {
    for (const p of b.params) {
      reference(p);
      decl.push(`${name(p)} = ${init(p)}`);
      if (isU(p)) decl.push(`${tagName(p)} = ""`);
    }
    for (const i of b.insts) {
      if (i.op === "tuple" || i.op === "item" || (i.op === "call" && i.args.some(boxed))) reference(i);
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
        lines.push(...inst(i, b));
        if (matlab && tyOf(i).k === "arr") lines.push(...arrayLocals(i, name).set);
        if (dead) free(dead.after.get(i));
        if (refsOf.has(i) && i.op === "tuple") lines.push(`${origin(i)} = [${i.args.map(origin).join(", ")}];`);
        if (refsOf.has(i) && i.op === "item") lines.push(`${origin(i)} = ${origin(i.args[0])}?.[${Number(i.imm)}];`);
        if (!matlab && !slow && checked(i)) {
          const guard = isU(i) ? `${tag(i)} === "int:py" && ` : "";
          const jump = exactInts ? `$b = ${resume(i)}; break fast;` : 'H.bail("int past 2**53");';
          lines.push(`if (${guard}Math.abs(${name(i)}) > ${SAFE_LIT}) { ${jump} }`);
        }
        if (exactInts && external(i)) lines.push(slow ? `case ${resume(i)}:` :
          `if (typeof ${name(i)} === "bigint") { $b = ${resume(i)}; break fast; }`);
      }
      const t = b.term!;
      if (t.k === "br") lines.push(...edge(t.to, t.args));
      else if (t.k === "cbr") {
        const cv = members(t.cond).every((m) => m.rep === "bool") ? name(t.cond) : `${num(t.cond)} !== 0`;
        lines.push(`if (${cv}) {`, ...edge(t.then, t.thenArgs), "} else {", ...edge(t.else, t.elseArgs), "}");
      } else if (t.k === "ret") {
        if (track || nestedOrigins)
          lines.push(`c.original = ${t.value ? origin(t.value) : "undefined"};`);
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
  const large = fn.params.filter(p => keyOf(p) === "int:py").map(p => `typeof ${name(p)} === "bigint"`).join(" || ");
  const fname = fn.name.replace(/[^A-Za-z0-9_$]/g, "_");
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
  const run = new Function("H", "INTR", "K", src)(H, INTR, K);
  return { fn, src, run, exactInts };
}

/** The outcome of a compiled call: its value boxed for the interpreter, or the deopt's reason (the call undone). */
export type Outcome = { ok: true; value: any } | { ok: false; why: string };

/**
 * Calls `comp` with interpreter values `args`, of the types its parameters were specialised to: unboxed, run, the
 * result boxed.  On a deopt, or any exception other than the interrupt, the call is rolled back and the reason
 * returned: the caller runs the interpreter.
 */
export function invoke(comp: Compiled, args: any[], counters?: { bigints: number }): Outcome {
  const c = newCtx();
  try {
    const xs = comp.fn.params.map((p, k) => unboxValue(p.ty!, args[k], comp.exactInts));
    c.originals = args;
    const r = comp.run(c, ...xs);
    return { ok: true, value: box(comp.fn.ret!, r, c.rk, c.original) };
  } catch (e) {
    if (c.intr || Obj.isinstance(e, Obj.T.KeyboardInterrupt)) throw e;
    rollback(c);
    const why = e instanceof Deopt ? e.why : `exception: ${e instanceof Error ? e.message : Obj.isinstance(e, Obj.T.BaseException) ? Obj.typeName(e) : String(e)}`;
    return { ok: false, why };
  } finally {
    if (counters) counters.bigints += c.bigints;
  }
}
