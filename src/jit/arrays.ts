// Whole-array operations. An expression of elementwise operations becomes one
// loop with no arrays in between: (a[:-2] + a[1:-1] + a[2:]) / 3 reads each
// element once. Every element is computed as NumPy computes it. An element that
// is not finite, or an integer past 2**53, rolls the call back: NumPy can warn.
import * as Obj from "../runtime/object";
import * as O from "../runtime/ops";
import { NDArray, empty, jitSupport } from "../runtime/numpy";
import { glibcPow, glibcPowf } from "../runtime/libm";
import { type Block, type Fn, type Inst, type ScalarTy, type Ty, type Value, arr, rpo, successors, tyKey } from "./ir";
import { NP_BOOL, NP_F32, NP_FLOAT, NP_I32, NP_INT } from "./contract-python";
import { plain, refuse } from "./infer";
import { type Ctx, H, INTR, asked, bail, bitsOf, typeOf, unbox } from "./rt";

type Rep = "f64" | "i64" | "bool" | "f32" | "i32";
/**
 * One elementwise operation: its result's element and its operands', "i64" for a Python int too. `narrow`: the operands
 * that are Python's numbers become this type first, as NumPy has it beside a float32 or an int32.
 */
export class Elementwise { constructor(readonly op: string, readonly rep: Rep, readonly operands: Rep[], readonly weak: boolean[], readonly narrow: "f32" | "i32" | null) {} }

const D = jitSupport().D;
/** One operation on whole arrays, which the interpreter does as fast. */
const single = <F extends Function>(f: F) => Object.assign(f, { single: true });
const dtypeOf = (el: ScalarTy) => el.rep === "f64" ? D.float64 : el.rep === "i64" ? D.int64 : el.rep === "f32" ? D.float32 : el.rep === "i32" ? D.int32 : D.bool;
const SIGN: Record<string, string> = { fdiv: "//", mod: "%", pow: "**", band: "&", bor: "|", bxor: "^", shl: "<<", shr: ">>", inv: "~" };
const COMPARE: Record<string, string> = { lt: "<", le: "<=", eq: "===", ne: "!==", ge: ">=", gt: ">" };
/** The numbers an operand is made of. A union (0.0 or an np.float64) counts if its members are of one kind. */
function repOf(t: Ty): Rep {
  const ts: ScalarTy[] = t.k === "arr" ? [t.el] : t.k === "scalar" ? [t] : t.k === "union" ? t.members : refuse(`an array and ${plain(t)} in one operation are not supported`);
  const reps = ts.map(x => x.rep === "int" ? "i64" : x.rep);
  if (!reps.every(r => r === reps[0]) || !["f64", "i64", "bool", "f32", "i32"].includes(reps[0])) return refuse(`an array and ${plain(t)} in one operation are not supported`);
  return reps[0] as Rep;
}

/** The type and operation of `op` on operands of which at least one is an array. */
export function elementwise(op: string, ts: Ty[]): { ty: Ty; op: "broadcast"; imm: Elementwise } {
  const reps = ts.map(repOf), rank = Math.max(...ts.map(t => t.k === "arr" ? t.rank : 0));
  const from = op === "where" ? 1 : 0, values = reps.slice(from);
  const weak = ts.map(t => t.k === "scalar" && t.box === "py"), strong = values.filter((r, k) => !weak[k + from] && r !== "bool");
  const float = values.includes("f64") || values.includes("f32"), bools = values.every(r => r === "bool");
  if (ts.some(t => t.k === "union" && t.members.some(m => m.box === "py")) && (strong.includes("f32") || strong.includes("i32")))
    return refuse("a number that can be Python's or NumPy's beside an array of float32 or int32 is not supported");
  if (op === "where" && reps[0] !== "bool") return refuse("the condition of np.where is not an array of bools");
  if (!rank) return refuse(`np.${op} of numbers is not supported`);
  // Python's numbers take the type of NumPy's beside them, and so do bools. An integer type and a float32 meet in float64.
  const number: Rep = float ? strong.length && strong.every(r => r === "f32") ? "f32" : "f64" : strong.length && strong.every(r => r === "i32") ? "i32" : "i64";
  let rep: Rep;
  if (op in COMPARE) rep = "bool";
  else if (["band", "bor", "bxor", "inv"].includes(op)) rep = bools ? "bool" : refuse(`the operator ${SIGN[op]} is supported only on arrays of bools`);
  else if (op === "where") rep = bools ? "bool" : !float && values.includes("bool") ? refuse("np.where of a bool and a number is not supported") : number;
  else if (values.includes("bool")) return refuse("arithmetic on arrays of bools is not supported");
  else if (op === "div" || op === "sqrt") rep = float ? number : "f64";
  else if (op === "pow") {
    if (ts[1].k === "arr") return refuse("an array as an exponent is not supported");
    rep = number;
  } else if (op === "fdiv" || op === "mod") rep = number === "f64" ? number : refuse(`the operator ${SIGN[op]} on arrays of ${number === "f32" ? "float32" : "integers"} is not supported`);
  else if (["add", "sub", "mul", "neg", "abs", "maximum", "minimum"].includes(op)) rep = number;
  else return refuse(`the operator ${SIGN[op] ?? op} on whole arrays is not supported`);
  const narrow = number === "f32" || (number === "i32" && rep === "i32") ? number : null;
  return { ty: arr(NP[rep], rank as 1 | 2), op: "broadcast", imm: new Elementwise(op, rep, reps, weak, narrow) };
}
const NP: Record<Rep, ScalarTy> = { f64: NP_FLOAT, i64: NP_INT, bool: NP_BOOL, f32: NP_F32, i32: NP_I32 };
/** a.astype(el). */
export function converted(t: Ty & { k: "arr" }, el: ScalarTy): { ty: Ty; op: "broadcast"; imm: Elementwise } {
  return { ty: arr(el, t.rank), op: "broadcast", imm: new Elementwise("cast", el.rep as Rep, [repOf(t)], [false], null) };
}

const E = {
  // one exponent for the whole loop, as NumPy's: these are not pow(x, e)
  pow(x: number, e: number): number {
    if (e === 2) return x * x;
    if (e === -1) return 1 / x;
    if (e === 0) return 1;
    if (e === 0.5) return Math.sqrt(x);
    if (e === 1) return x;
    const r = glibcPow(x, e);
    return Math.abs(r) >= 2 ** -1022 || x === 0 ? r : NaN;
  },
  // (of two zeros of different signs NumPy's choice depends on the processor)
  max(x: number, y: number): number {
    const r = Math.max(x, y);
    return r === 0 && x === y && 1 / x !== 1 / y ? NaN : r;
  },
  min(x: number, y: number): number {
    const r = Math.min(x, y);
    return r === 0 && x === y && 1 / x !== 1 / y ? NaN : r;
  },
  ipow(x: number, e: number): number {
    if (e < 0 || e > 64) return NaN;
    let r = 1;
    for (let k = 0; k < e; k++) r *= x;
    return r + 0;
  },
  f64: D.float64, i64: D.int64, bool: D.bool, f32: D.float32, i32: D.int32,
  powf(x: number, e: number): number {
    if (e === 2) return x * x;
    if (e === -1) return 1 / x;
    if (e === 0) return 1;
    if (e === 0.5) return Math.sqrt(x);
    if (e === 1) return x;
    const r = glibcPowf(x, e);
    return Math.abs(r) >= 2 ** -126 || x === 0 ? r : NaN;
  },
  make: (dt: typeof D.float64, shape: number[]): NDArray => empty(shape, dt),
  /**
   * Whether NumPy keeps the result of these operations in column order (H.columns): decided for one operation after
   * the other, as each makes an array that is an operand of the next.
   */
  columns(root: Step, xs: any[]): boolean {
    const seen = new Map<Step, { shape: number[]; strides: number[]; ndim: number }>();
    const made = (s: Step): { shape: number[]; strides: number[]; ndim: number } => {
      let r = seen.get(s);
      if (r) return r;
      const from = s.map(x => typeof x !== "number" ? made(x) : xs[x] instanceof NDArray ? xs[x] : null).filter(x => x !== null);
      const shape: number[] = from.map(x => x.shape).reduce(H.bshape), down = H.columns(shape, from);
      r = { shape, ndim: shape.length, strides: shape.length < 2 ? [1] : shape[0] * shape[1] === 0 ? [0, 0] : down ? [1, shape[0]] : [shape[1], 1] };
      seen.set(s, r);
      return r;
    };
    const { strides, shape } = made(root);
    return shape.length === 2 && strides[0] === 1 && shape[0] > 1 && shape[1] > 1;
  },
  /** In a result of no elements: whether an operation on the way has some, and could raise or warn for them. */
  missed(root: Step, xs: any[]): boolean {
    // (each operation once, also where its result is used twice)
    const shapes = new Map<Step, number[]>();
    let some = false;
    const shape = (s: Step | number): number[] => {
      if (typeof s === "number") return xs[s] instanceof NDArray ? xs[s].shape : [];
      let r = shapes.get(s);
      if (!r) {
        shapes.set(s, r = s.map(shape).reduce(H.bshape));
        some ||= !s.sure && !r.includes(0);
      }
      return r;
    };
    shape(root);
    return some;
  },
  take(n: number): Float64Array {
    const r = room;
    room = null;
    return r !== null && r.length >= n ? r : new Float64Array(n);
  },
  /**
   * Whether the result can be written over `a` at once: a rollback needs no old value or finds it kept, and every
   * operand is another array or `a` itself, element for element.
   */
  direct(c: Ctx, a: NDArray, last: boolean, own: boolean, shape: number[], from: NDArray[]): boolean {
    // (two arrays over one buffer can count their elements from different bytes of it, or in elements of another size)
    const like = (x: NDArray) => x.offset === a.offset && x.data.byteOffset === a.data.byteOffset && x.data.BYTES_PER_ELEMENT === a.data.BYTES_PER_ELEMENT && x.ndim === a.ndim && x.shape.every((n, k) => n === a.shape[k]) && x.strides.every((n, k) => n === a.strides[k]);
    if (shape.length !== a.ndim || shape.some((n, k) => n !== a.shape[k]) || !a.isC() || !from.every(x => x.data.buffer !== a.data.buffer || like(x))) return false;
    if (own || c.snaps?.has(a.data)) return true;
    if ((last && !c.deep) || a.size * 4 < a.data.length) return false;
    H.keep(c, a.data);
    return true;
  },
  give(c: Ctx, a: NDArray, last: boolean, own: boolean, o: Float64Array, shape: number[]): void {
    fill(c, a, a, { data: o, shape, ndim: shape.length, offset: 0, strides: shape.length === 2 ? [shape[1], 1] : [1] }, own || (last && !c.deep));
    if (o.length <= ROOM) room = o;
  },
  fdiv: (x: number, y: number) => y === 0 || y - y !== 0 ? NaN : O.floatDivmod(x, y)[0],
  mod: (x: number, y: number) => y === 0 || y - y !== 0 ? NaN : O.floatDivmod(x, y)[1],
};

/** The operands of one operation: other operations, or leaves by their number. */
type Step = (Step | number)[] & { /** It never raises or warns. */ sure?: boolean };
// What is not finite stays so through these: only their result is tested. In x / y that holds for x.
const CARRIES = ["add", "sub", "mul", "neg", "abs", "sqrt"];
/** Room for the result of an operation in place. Taken out of here while in use: a signal handler can call another. */
let room: Float64Array | null = null;
const ROOM = 1 << 20;

/**
 * The loop of a tree of elementwise operations, as a function of the call's context and the tree's leaves. It returns a
 * new array, or with `inplace` stores into the array given before the leaves.
 */
function kernel(root: Inst, inner: Set<Inst>, inplace: boolean): { leaves: Value[]; run: Function; src: string } {
  const leaves: Value[] = [], first: string[] = [], lines: string[] = [], narrowed = new Set<string>(), once: string[] = [];
  const names = new Map<Value, string>(), copies = [root, ...inner].some(i => ["where", "cast"].includes((i.imm as Elementwise).op));
  let n = 0;
  const leaf = (v: Value, rep: Rep) => {
    if (names.has(v)) return names.get(v)!;
    const k = leaves.push(v) - 1, name = `x${k}`;
    if (v.ty!.k === "arr") first.push(`const ${name} = d${k}[AT${k}]${rep === "bool" ? " ? 1 : 0" : ""};`);
    // (np.where and a cast copy it: a signaling NaN read as a number is another)
    if (v.ty!.k === "arr" && rep === "f32" && copies) first.push(`if (${name} !== ${name} && H.loud(d${k}, AT${k})) bad = 1;`);
    if (v.ty!.k === "arr" && rep === "i64") first.push(`if (!(${name} <= S && ${name} >= -S)) bad = 1;`);
    names.set(v, name);
    return name;
  };
  const narrow = (x: string, to: "f32" | "i32" | null) => {
    if (!to) return x;
    if (!narrowed.has(x + to)) once.push(`const ${x + to} = H.${to}(${x});`);
    narrowed.add(x + to);
    return x + to;
  };
  const visit = (i: Inst, tested: boolean): string => {
    if (names.has(i)) return names.get(i)!;
    const e = i.imm as Elementwise, power = (i.args[1] as Inst | undefined)?.op === "const" ? (i.args[1] as Inst).imm : null;
    const [x, y, z] = i.args.map((v, k) => inner.has(v as Inst) ?
      visit(v as Inst, !(CARRIES.includes(e.op) || (e.op === "div" && k === 0))) : narrow(leaf(v, e.operands[k]), e.weak[k] ? e.narrow : null));
    const name = `t${n++}`, float = e.rep === "f64" || e.rep === "f32";
    const pow = !float ? power === 2 ? `${x} * ${x} + 0` : `E.ipow(${x}, ${y})` : power === 2 ? `${x} * ${x}` : power === 0.5 ? `Math.sqrt(${x})` :
      power === -1 ? `1 / ${x}` : power === 1 ? x : `E.pow${e.rep === "f32" ? "f" : ""}(${x}, ${y})`;
    const text = e.op in COMPARE ? `+(${x} ${COMPARE[e.op]} ${y})` : ({
      add: `${x} + ${y}`, sub: `${x} - ${y}`, mul: float ? `${x} * ${y}` : `${x} * ${y} + 0`, div: `${x} / ${y}`, neg: float ? `-${x}` : `0 - ${x}`,
      abs: `Math.abs(${x})`, sqrt: `Math.sqrt(${x})`, pow,
      fdiv: `E.fdiv(${x}, ${y})`, mod: `E.mod(${x}, ${y})`, maximum: `E.max(${x}, ${y})`, minimum: `E.min(${x}, ${y})`,
      band: `${x} & ${y}`, bor: `${x} | ${y}`, bxor: `${x} ^ ${y}`, inv: `1 - ${x}`,
      cast: e.rep === "bool" ? `+(${x} !== 0)` : float ? x : `Math.trunc(${x}) + 0`, where: `${x} ? ${y} : ${z}`,
    } as Record<string, string>)[e.op];
    lines.push(`const ${name} = ${e.rep === "f32" ? `Math.fround(${text})` : text};`);
    // (np.where only copies: it can give NaN)
    if (e.op === "where") {}
    else if (float) { if (tested) lines.push(`if (${name} - ${name} !== 0) bad = 1;`); }
    else if (e.rep === "i64") lines.push(`if (!(${name} <= S && ${name} >= -S)) bad = 1;`);
    else if (e.rep === "i32") lines.push(`if ((${name} | 0) !== ${name}) bad = 1;`);
    names.set(i, name);
    return name;
  };
  const steps = new Map<Inst, Step>();
  const step = (i: Inst): Step => {
    if (!steps.has(i)) steps.set(i, Object.assign(i.args.map(v => inner.has(v as Inst) ? step(v as Inst) : leaves.indexOf(v)), { sure: (i.imm as Elementwise).rep === "bool" || (i.imm as Elementwise).op === "where" }));
    return steps.get(i)!;
  };
  const result = visit(root, true), ty = root.ty as Ty & { k: "arr" };
  const arrays = leaves.map((v, k) => v.ty!.k === "arr" ? k : -1).filter(k => k >= 0);
  const all = (f: (k: number) => string, by: string) => arrays.map(f).join(by);
  const head = leaves.map((v, k) => v.ty!.k === "arr"
    ? `const d${k} = x${k}$.data, w${k} = x${k}$.ndim - 1; let r${k} = w${k} === 1 && x${k}$.shape[0] !== 1 ? x${k}$.strides[0] : 0, s${k} = x${k}$.shape[w${k}] !== 1 ? x${k}$.strides[w${k}] : 0, p${k} = x${k}$.offset;`
    : `if (typeof x${k}$ === "bigint") H.bail("an int past 2**53"); const x${k} = +x${k}$;`);
  const body = (at: (k: number) => string) => [...first.map(l => l.replace(/AT(\d+)/, (_, k) => at(+k))), ...lines, `o[q + j] = ${result};`].join("\n");
  const shape = arrays.length === 1 ? `x${arrays[0]}$.shape.slice()` : `[${all(k => `x${k}$.shape`, ", ")}].reduce(H.bshape).slice()`;
  const src = [
    `return function (c, ${inplace ? "target, last, own" : ""}${leaves.map((_, k) => `${k || inplace ? ", " : ""}x${k}$`).join("")}) {`,
    `let bad = 0; const S = 9007199254740991;`, ...head, ...once,
    `const shape = ${shape};`,
    `let n = shape[shape.length - 1], m = shape.length === 2 ? shape[0] : 1;`,
    inplace ? `const direct = E.direct(c, target, last, own, shape, [${all(k => `x${k}$`, ", ")}]), o = direct ? target.data : E.take(m * n), start = direct ? target.offset : 0;` : [
      // (an operand whose rows are closer together than its columns: the loop runs down the columns)
      `let out; if (m > 1 && (${all(k => `(r${k} !== 0 && Math.abs(r${k}) < Math.abs(s${k}))`, " || ")}) && E.columns(STEPS, [${leaves.map((_, k) => `x${k}$`).join(", ")}])) {`,
      `const t = m; m = n; n = t; ${arrays.map(k => `{ const t = r${k}; r${k} = s${k}; s${k} = t; }`).join(" ")}`,
      `out = H.turned(E.make(E.${ty.el.rep}, [m, n])); } else out = E.make(E.${ty.el.rep}, shape);`, `const o = out.data;`].join("\n"),
    // (nothing to compute, however many rows: an operation in between may have elements, and an error to raise)
    `if (m * n === 0) { ${inner.size ? `if (E.missed(STEPS, [${leaves.map((_, k) => `x${k}$`).join(", ")}])) H.bail("an operation of no elements"); ` : ""}m = 0; }`,
    // (rows that follow each other are one row)
    `if (m > 1 && ${all(k => `s${k} === 1 && r${k} === n`, " && ")}) { n *= m; m = 1; }`,
    `for (let i = 0, q = ${inplace ? "start" : 0}; i < m; i++, q += n) {`, `if (INTR[0] & 17) H.intr(c);`,
    `if (${all(k => `s${k} === 1`, " && ")}) for (let j = 0; j < n; j++) {`, body(k => `p${k} + j`), `}`,
    `else for (let j = 0, ${all(k => `q${k} = p${k}`, ", ")}; j < n; j++, ${all(k => `q${k} += s${k}`, ", ")}) {`, body(k => `q${k}`), `}`,
    ...arrays.map(k => `p${k} += r${k};`), `}`,
    `if (bad !== 0) H.bail("an element that is not finite, or an integer past 2**53");`,
    inplace ? `if (!direct) E.give(c, target, last, own, o, shape); return target;` : `return out;`, `};`,
  ].join("\n");
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  return { leaves, src, run: new Function("H", "INTR", "E", "STEPS", src)(H, INTR, E, step(root)) };
}

/**
 * After inference: each elementwise operation used once, by another in the same block with nothing between that has an
 * effect, becomes part of that one's loop. In-place operations store their result into the array itself.
 */
export function wholeArrays(fn: Fn, dump: boolean): void {
  const blocks = rpo(fn), uses = new Map<Value, (Inst | null)[]>();
  const use = (v: Value, i: Inst | null) => { uses.get(v)?.push(i) ?? uses.set(v, [i]); };
  const replace = new Map<Value, Value>();
  for (const b of blocks) for (const i of b.insts) if (i.op === "broadcast" && i.flavor === "inplace") replace.set(i, i.args[0]);
  const real = (v: Value): Value => { while (replace.has(v)) v = replace.get(v)!; return v; };
  if (replace.size) for (const b of blocks) {
    for (const i of b.insts) i.args = i.args.map(real);
    const t = b.term!;
    if (t.k === "br") t.args = t.args.map(real);
    if (t.k === "cbr") { t.cond = real(t.cond); t.thenArgs = t.thenArgs.map(real); t.elseArgs = t.elseArgs.map(real); }
    if (t.k === "ret" && t.value) t.value = real(t.value);
  }
  for (const b of blocks) {
    for (const i of b.insts) for (const x of i.args) use(x, i);
    const t = b.term!;
    if (t.k === "ret" && t.value) use(t.value, null);
    if (t.k === "cbr") use(t.cond, null);
    for (const [, args] of successors(b)) for (const x of args) use(x, null);
  }
  const made = new Set<Value>();
  for (const b of blocks) for (const i of b.insts)
    if (i.op === "alloc" || i.op === "copy" || (i.op === "broadcast" && i.flavor !== "inplace")) made.add(i);
  for (const b of blocks) {
    const at = new Map(b.insts.map((i, k) => [i, k]));
    // (how many effects come before each instruction)
    const effects: number[] = [];
    let e = 0;
    for (const i of b.insts) { effects.push(e); if (i.effect || i.op === "call" || (i.op === "broadcast" && i.flavor === "inplace")) e++; }
    const inner = new Set<Inst>();
    for (const i of b.insts) {
      if (i.op !== "broadcast" || i.flavor === "inplace") continue;
      const u = uses.get(i);
      const by = u?.length ? u[0] : null;
      if (by && u!.every(x => x === by) && by.op === "broadcast" && at.has(by) && effects[at.get(by)!] === effects[at.get(i)!]) inner.add(i);
    }
    const out: Inst[] = [];
    for (const i of b.insts) {
      if (inner.has(i)) continue;
      if (i.op !== "broadcast") { out.push(i); continue; }
      const inplace = i.flavor === "inplace", alone = narrow(i.ty!) || !i.args.some(x => inner.has(x as Inst)), k = kernel(i, inner, inplace);
      if (dump) console.error(k.src);
      i.op = "callRuntime";
      i.args = k.leaves;
      i.imm = Object.assign(k.run, { union: true, single: alone && ((i.imm as Elementwise).op === "where" ? "fast" : true) });
      if (inplace) {
        const target = real(i), own = made.has(target), last = quiet(b, i);
        i.args = [target, ...k.leaves];
        i.imm = Object.assign((c: Ctx, a: NDArray, ...xs: any[]) => k.run(c, a, last, own, ...xs), { union: true, single: alone });
      }
      out.push(i);
    }
    b.insts = out;
    for (const i of out) if (i.imm instanceof SliceStore) {
      const s = i.imm, own = made.has(i.args[0]), last = quiet(b, i);
      i.imm = Object.assign((c: Ctx, a: NDArray, ...xs: any[]) => s.run(c, a, xs, own || (last && !c.deep)), { union: true, single: s.slow(i.args) ? "slow" : s.masked || i.args[i.args.length - 1].ty!.k !== "arr" ? "fast" : true, store: !s.masked });
    }
  }
}

/** Whether compiled code is faster on arrays of [short, long] rows, and what stores into parts of arrays do, if they are all it does to arrays. */
export type Gain = [short: boolean, long: boolean, stores?: "rows" | "columns"];
/**
 * A function that does nothing but such operations gains on short rows if it has a loop, and on long ones if the loops
 * here are better than the interpreter's.
 */
export function gain(fn: Fn): Gain {
  const blocks = rpo(fn), insts = blocks.flatMap(b => b.insts), loop = blocks.some(b => b.poll);
  const kind = (i: Inst) => i.op === "callRuntime" ? (i.imm as { single?: boolean | "fast" | "slow" }).single : undefined;
  // (without a loop, a few operations on the numbers such calls give cost less than the compiled call itself)
  const sum = (i: Inst) => ["add", "sub", "mul", "div", "neg", "abs", "cast", "cmp"].includes(i.op) && i.ty?.k !== "arr", few = insts.filter(sum).length <= 4;
  // (of float32 and int32 too: the interpreter's loops over them are vectorized)
  const plain = (i: Inst) => i.op === "reduce" && narrow(i.args[0].ty!) ? true : i.op === "callRuntime" ? !!kind(i) || !i.args.length || i.ty?.k === "none" :
    loop ? !["load", "store", "gather", "rng", "call"].includes(i.op) : ["const", "slice", "shape", "len", "item", "tuple"].includes(i.op) || (few && sum(i));
  const light = (i: Inst) => plain(i) || ["load", "store", "gather"].includes(i.op), kinds = insts.filter(i => kind(i) || (i.op === "reduce" && narrow(i.args[0].ty!)));
  const stores = kinds.length > 0 && kinds.every(i => (i.imm as { store?: boolean } | undefined)?.store);
  // (columns, and arrays into 2-D ones: keeping the old values costs as much as the store, which the interpreter does
  // as fast. Loops without such stores gain: over elements in any case, over numbers unless the columns are long)
  if (stores && kinds.some(i => kind(i) === "slow") && insts.every(light)) {
    const at = new Map(blocks.map((b, k) => [b, k])), own: Inst[][] = [];
    for (const end of blocks) for (const [head] of successors(end)) if (at.get(head)! <= at.get(end)!) {
      const body = new Set([head, end]);
      for (const x of body) if (x !== head) for (const b of blocks) if (successors(b).some(([to]) => to === x)) body.add(b);
      const all = [...body].flatMap(b => b.insts);
      if (!all.some(kind)) own.push(all);
    }
    return own.some(l => !l.every(plain)) ? [true, true] : [own.length > 0, false, "columns"];
  }
  return kinds.length && insts.every(plain) ? [loop, kinds.some(i => kind(i) === "fast"), stores ? "rows" : undefined] : [true, true];
}
const narrow = (t: Ty) => t.k === "arr" && (t.el.rep === "f32" || t.el.rep === "i32");
/** Whether a call with these arrays gains. */
export function gains([short, long, stores]: Gain, args: any[]): boolean {
  let some = false;
  for (const x of args) if (x instanceof NDArray) {
    // (rows of an array in column order are columns)
    if (stores && x.ndim === 2 && x.strides[1] !== 1) return false;
    if (x.shape[x.ndim - 1] > LONG_ROW || (stores === "columns" && x.shape[0] > LONG_COLUMN)) some = true;
  }
  return some ? long : short;
}
export const LONG_ROW = 1000, LONG_COLUMN = 500;
/**
 * Whether each of `n` elements of `a` has to be noted before it is stored over. `own`: this call made it, and no rollback needs its old values. A small part of an
 * array is logged element by element; for more of it the array is kept whole.
 */
function putter(c: Ctx, a: NDArray, n: number, own: boolean): boolean {
  if (own || c.snaps?.has(a.data)) return false;
  if (n * 4 < a.data.length) return true;
  H.keep(c, a.data);
  return false;
}
/** Whether nothing after `i` can roll the function back, so that no old value is needed. */
function quiet(b: Block, i: Inst | null): boolean {
  const rest = b.insts.slice(i ? b.insts.indexOf(i) + 1 : 0), t = b.term!;
  return rest.every(x => x.op === "const" || x.op === "tuple") && (t.k === "ret" || (t.k === "br" && !t.to.poll && quiet(t.to, null)));
}
/** Stores `value`, an array or a number, into all of `view`, which is `a` or a view of it. */
function fill(c: Ctx, a: NDArray, view: NDArray, value: any, own: boolean): void {
  let d = view.data;
  const wide = view.ndim === 2;
  let m = wide ? view.shape[0] : 1, n = view.shape[view.ndim - 1];
  const down = wide ? view.strides[0] : 0, step = view.strides[view.ndim - 1];
  let e: any = null, r = 0, across = 0, rows = 0, truth = false;
  if (typeof value === "object") {
    const shape = H.bshape(value.shape, view.shape);
    if (shape.length !== view.ndim || shape.some((x, k) => x !== view.shape[k])) bail("shapes that do not broadcast");
    // (a source in the same memory is read whole first, as NumPy reads it; TypedArray.set does that by itself, the loop over bools below doesn't)
    const v = value.data.buffer === d.buffer && !(m === 1 && step === 1 && n > 16 && value.data === d && value.dt !== D.bool && value.strides[value.ndim - 1] === 1 && value.shape[value.ndim - 1] === n) ? H.copy(value) : value as NDArray;
    e = v.data;
    r = v.offset;
    truth = v.dt === D.bool;
    across = v.shape[v.ndim - 1] !== 1 ? v.strides[v.ndim - 1] : 0;
    rows = v.ndim === 2 && v.shape[0] !== 1 ? v.strides[0] : 0;
  }
  if (m * n === 0) return;
  const data = d;
  if (d instanceof Float32Array && e instanceof Float32Array) { d = bitsOf(d); e = bitsOf(e); }
  // (rows that follow each other are one row)
  if (wide && m > 1 && step === 1 && down === n && (e === null || (across === 1 && rows === n) || (across === 0 && rows === 0))) {
    n *= m;
    m = 1;
  }
  let put = putter(c, a, m * n, own);
  // (rows of a few elements are kept column by column)
  if (put && (n > 4 || m > 4)) {
    if (n >= m || n > 4) for (let i = 0; i < m; i++) H.piece(c, data, view.offset + i * down, n, step);
    else for (let j = 0; j < n; j++) H.piece(c, data, view.offset + j * step, m, down);
    put = false;
  }
  const flat = !put && step === 1 && n > 16;
  for (let i = 0, p = view.offset; i < m; i++, p += down, r += rows) {
    if (INTR[0] & 17) H.intr(c);
    if (flat && e === null) d.fill(value, p, p + n);
    else if (flat && !truth && across === 1) d.set(e.subarray(r, r + n), p);
    else if (!put && e === null) for (let j = 0, q = p; j < n; j++, q += step) d[q] = value;
    else if (!put && !truth) for (let j = 0, q = p, s = r; j < n; j++, q += step, s += across) d[q] = e[s];
    else for (let j = 0, q = p, s = r; j < n; j++, q += step, s += across) {
      if (put) H.note(c, data, q);
      d[q] = e === null ? value : truth ? +!!e[s] : e[s];
    }
  }
}

/** a[key] = value for a key that names part of the array. */
class SliceStore {
  constructor(readonly slices: boolean[], readonly masked: boolean, readonly to: Rep) {}
  /** Whether it stores an array into a 2-D one, or elements that may be apart in memory. (`args`: array, keys, value.) */
  slow(args: Value[]): boolean {
    const s = this.slices, n = args.length, a = args[0].ty!;
    return !this.masked && ((a.k === "arr" && a.rank === 2 && args[n - 1].ty!.k === "arr") || s.slice(0, -1).includes(true) || (s[s.length - 1] && args[n - 2].ty!.k !== "none"));
  }
  run(c: Ctx, a: NDArray, xs: any[], own: boolean): null {
    const value = xs[xs.length - 1];
    let v = value;
    if (!(value instanceof NDArray)) {
      if (typeof value === "bigint") return bail("an int past 2**53");
      v = this.to === "f32" ? H.f32(+value) : this.to === "i32" ? H.i32(+value) : +value;
    }
    if (this.masked) {
      const m = xs[0].data.buffer === a.data.buffer ? H.copy(xs[0]) : xs[0] as NDArray;
      if (m.shape.length !== a.shape.length || m.shape.some((x, k) => x !== a.shape[k])) return bail("a mask of another shape");
      const w = a.shape[a.ndim - 1];
      // (one number, or as many as the mask selects)
      const from = v instanceof NDArray ? v : null;
      if (from && from.data.buffer === a.data.buffer) return bail("a store of an array into itself through a mask");
      if (from && count(m) !== from.size) return bail("as many values as the mask selects");
      const put = putter(c, a, a.size, own);
      const truth = from?.dt === D.bool, small = from?.dt === D.float32 && a.dt === D.float32;
      const to = small ? bitsOf(a.data) : a.data, source = small ? bitsOf(from!.data) : from?.data;
      let used = 0;
      for (let i = 0, k = 0; k < a.size; i++) {
        let p = a.offset + (a.ndim === 2 ? i * a.strides[0] : 0), q = m.offset + (m.ndim === 2 ? i * m.strides[0] : 0);
        for (let j = 0; j < w; j++, k++, p += a.strides[a.ndim - 1], q += m.strides[m.ndim - 1]) if (m.data[q]) {
          const y = from ? source[from.offset + used * from.strides[0]] : v, x = truth ? +!!y : y;
          used++;
          if (put) H.note(c, a.data, p);
          to[p] = x;
        }
      }
      return null;
    }
    let i = 0;
    const keys = this.slices.map(s => s ? new O.PySlice(xs[i++], xs[i++], xs[i++]) : xs[i++]);
    fill(c, a, xs.every((x, k) => x === null || k === xs.length - 1) ? a : O.getitem(a, keys.length === 1 ? keys[0] : Obj.tuple(keys)), v, own);
    return null;
  }
}
const NAME: Record<Rep, string> = { f64: "float64", i64: "int64", f32: "float32", i32: "int32", bool: "bool" };
/** The rule of a store: one element, or part of an array. */
export function storing(ts: Ty[], slices: boolean[]): { ty: Ty; op: "store" | "callRuntime"; imm?: unknown } {
  const a = ts[0], v = ts[ts.length - 1], keys = ts.slice(1, -1);
  if (a.k !== "arr") return refuse(`it assigns to an item of ${plain(a)}`);
  if (slices.length > a.rank) return refuse(`${plain(a)} is indexed by ${slices.length} indices`);
  const masked = keys.length === 1 && keys[0].k === "arr";
  if (!masked) {
    let j = 0;
    for (const s of slices) for (let k = 0; k < (s ? 3 : 1); k++, j++)
      if (!(s && keys[j].k === "none") && !["int:py", "i64:np", "i32:np"].includes(tyKey(keys[j]))) return refuse(`an index is ${plain(keys[j])}`);
  }
  if (!masked && slices.length === a.rank && !slices.includes(true)) return { ty: { k: "none" }, op: "store" };
  const from = repOf(v), to = a.el.rep as Rep;
  const whole = (r: Rep) => r === "i64" || r === "i32" || r === "bool";
  // (an array of a wider type is converted, with a warning past the range; a number is checked)
  const fits = from === to || to === "f64" || (to === "f32" ? from === "bool" || v.k !== "arr" : to === "i64" ? whole(from) : to === "i32" && (from === "bool" || (from === "i64" && v.k !== "arr")));
  if (!fits) return refuse(`it stores ${plain(v)}${v.k === "arr" ? ` of ${NAME[from]}` : ""} into an array of ${NAME[to]}`);
  if (v.k === "arr" && v.rank > (masked ? 1 : a.rank - slices.filter(s => !s).length)) return refuse(masked ? "a 2-D array is stored where a mask is true" : `${plain(v)} is stored into a part of fewer dimensions`);
  if (masked) {
    const m = keys[0] as Ty & { k: "arr" };
    if (m.el.rep !== "bool" || m.rank !== a.rank) return refuse("an array as an index of an assignment is supported only as a mask of the same shape");
  }
  return { ty: { k: "none" }, op: "callRuntime", imm: new SliceStore(slices, masked, to) };
}
function count(m: NDArray): number {
  const d = m.data, w = m.shape[m.ndim - 1], st = m.strides[m.ndim - 1];
  let n = 0;
  for (let i = 0, k = 0; k < m.size; i++, k += w) for (let j = 0, p = m.offset + (m.ndim === 2 ? i * m.strides[0] : 0); j < w; j++, p += st) n += d[p] ? 1 : 0;
  return n;
}
/** a[mask]: the elements where it is true, a new 1-D array. */
export function select(ts: Ty[]): { ty: Ty; imm: Function } | null {
  const [a, m] = ts;
  if (a.k !== "arr" || m?.k !== "arr" || m.el.rep !== "bool") return null;
  if (a.rank !== m.rank) return refuse("a mask of another shape than the array");
  const key = tyKey(a.el);
  return { ty: arr(a.el, 1), imm: single((_: Ctx, x: NDArray, mask: NDArray) => {
    if (mask.shape.some((n, k) => n !== x.shape[k])) return bail("a mask of another shape");
    const out = H.alloc(key, [count(mask)]), o = bitsOf(out.data), d = bitsOf(x.data), w = x.shape[x.ndim - 1], sx = x.strides[x.ndim - 1], sm = mask.strides[x.ndim - 1];
    for (let i = 0, k = 0, r = 0; k < x.size; i++) {
      let p = x.offset + (x.ndim === 2 ? i * x.strides[0] : 0), q = mask.offset + (x.ndim === 2 ? i * mask.strides[0] : 0);
      for (let j = 0; j < w; j++, k++, p += sx, q += sm) if (mask.data[q]) o[r++] = d[p];
    }
    return out;
  }) };
}

// Functions the runtime computes on whole arrays with its own fast loops are called as they are. Their result, and any
// warning, is the interpreter's.
export function arrayFunction(kind: string, value: any, ts: Ty[]): { ty: Ty; imm: Function } {
  const [t] = ts, fn = kind.slice(3);
  if (ts.length !== 1 || t.k !== "arr" || (t.el.rep !== "f64" && t.el.rep !== "f32")) return refuse(`${kind} of ${ts.map(plain).join(" and ")} is supported only for floats`);
  const test = ["isnan", "isinf", "isfinite"].includes(fn), ty = test ? arr(NP_BOOL, t.rank) : t, check = same(ty);
  return { ty, imm: single((_: Ctx, a: NDArray) => asked(() => check(Obj.callObj(value, [a])))) };
}
/** Takes a result of the runtime as a value of type `ty`, or rolls back. */
function same(ty: Ty): (r: any) => any {
  const key = tyKey(ty);
  if (ty.k === "arr") {
    const dt = dtypeOf(ty.el), cls = (NDArray.prototype as any).$cls;
    return r => r instanceof NDArray && r.ndim === ty.rank && r.dt === dt && (r as any).$cls === cls ? r : bail("unexpected runtime result");
  }
  return r => {
    if (key === "f64:np" && r !== null && typeof r === "object" && r.constructor === O.f64Class() && typeof r.$v === "number") return r.$v;
    const t = typeOf(r);
    return t && tyKey(t) === key ? unbox(key, r) : bail("unexpected runtime result");
  };
}

/** a @ b and np.dot of arrays of floats, and np.linalg.norm of one. */
export function product(ts: Ty[], value: any, method = false): { ty: Ty; imm: Function } {
  const [x, y] = ts;
  if (ts.length !== 2 || x.k !== "arr" || y.k !== "arr" || (x.el.rep !== "f64" && x.el.rep !== "f32") || y.el.rep !== x.el.rep) return refuse(`a matrix product of ${ts.map(plain).join(" and ")} is supported only for floats`);
  const rank = x.rank + y.rank - 2, ty = rank ? arr(x.el, rank as 1 | 2) : x.el, check = same(ty);
  return { ty, imm: single((_: Ctx, a: NDArray, b: NDArray) =>
    asked(() => check(value ? Obj.callObj(value, [a, b]) : method ? Obj.callObj(Obj.getattr(a, "dot"), [b]) : O.matmul(a, b)))) };
}
export function norm(value: any, ts: Ty[]): { ty: Ty; imm: Function } {
  const [t] = ts;
  if (ts.length !== 1 || t.k !== "arr" || (t.el.rep !== "f64" && t.el.rep !== "f32")) return refuse("np.linalg.norm is supported only for one array of floats");
  const check = same(t.el);
  return { ty: t.el, imm: single((_: Ctx, a: NDArray) => asked(() => check(Obj.callObj(value, [a])))) };
}
/** np.maximum and np.minimum of two numbers. */
export function extreme(op: string, ts: Ty[]): { ty: Ty; imm: Function } | ReturnType<typeof elementwise> {
  if (ts.some(t => t.k === "arr")) return elementwise(op, ts);
  const reps = ts.map(repOf);
  if (reps.some(r => r !== "f64" && r !== "i64")) return refuse(`np.${op} of a float32, an int32 or a bool is not supported`);
  const f = op === "maximum" ? E.max : E.min;
  return { ty: reps.includes("f64") ? NP_FLOAT : NP_INT, imm: Object.assign((_: Ctx, x: any, y: any) => {
    if (typeof x === "bigint" || typeof y === "bigint") return bail("an int past 2**53");
    const r = f(x, y);
    return r === r ? r : bail("a NaN, or two zeros, in np.maximum or np.minimum");
  }, { union: true }) };
}
/** Sums and the like along one axis. */
export function alongAxis(fn: string, value: any, ts: Ty[], axis: number): { ty: Ty; imm: Function } {
  const [t] = ts;
  if (t.k !== "arr" || !["sum", "mean", "max", "min"].includes(fn)) return refuse(`${fn} with an axis is not supported here`);
  if (axis >= t.rank || axis < -t.rank) return refuse("an axis the array does not have");
  if (t.el.rep === "bool") return refuse(`${fn} of an array of bools with an axis is not supported`);
  const el = fn === "mean" && t.el.rep !== "f32" ? NP_FLOAT : fn === "sum" && t.el.rep === "i32" ? NP_INT : t.el, ty = t.rank === 2 ? arr(el, 1) : el, check = same(ty);
  return { ty, imm: single((_: Ctx, a: NDArray) => {
    if (!a.size) return bail("a reduction of an empty array");
    return asked(() => check(Obj.callKw(value ?? Obj.getattr(a, fn), value ? [a] : [], ["axis"], [axis])));
  }) };
}
