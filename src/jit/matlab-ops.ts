// The MATLAB contract (design/jit.md §4.2) and the operations compiled MATLAB code calls. A number is a double, a
// comparison a logical, an array a column-major NDArray whose stored shape is MATLAB's reversed (lib/_matlab.py's
// values). Nothing here answers differently from lib/_matlab.py: what it would refuse, or answer with a value of
// another kind (a complex root, a grown array), deopts, and the interpreter runs the call from its start. The one
// difference: which sign bit a NaN has, which JavaScript does not say.
import { NDArray, empty, jitSupport } from "../runtime/numpy";
import { glibcPow } from "../runtime/libm";
import { T, isinstance } from "../runtime/object";
import { type Inst, type ScalarTy, type Ty, NONE, arr, scalar, tuple, tyKey, union } from "./ir";
import { type Contract, joinStructural, refuse } from "./infer";
import { type Ctx, H, INTR, bail } from "./rt";
import { matlabHost } from "./state";

export const NUM = scalar("f64", "ml"), LOGICAL = scalar("bool", "ml");
export const NUMS = arr(NUM, 2, "F"), LOGICALS = arr(LOGICAL, 2, "F");
const { D, f64Unary } = jitSupport();

const isArr = (t: Ty) => t.k === "arr";
const members = (t: Ty): ScalarTy[] => (t.k === "scalar" ? [t] : t.k === "union" ? t.members : refuse(`a ${name(t)} where a number is needed`));
export const isScalar = (t: Ty) => t.k === "scalar" || t.k === "union";
export function name(t: Ty): string {
  if (t.k === "arr") return `${name(t.el)} array`;
  if (t.k === "union") return t.members.map(name).join(" or ");
  if (t.k === "none") return "variable without a value";
  return { [tyKey(NUM)]: "double", [tyKey(LOGICAL)]: "logical" }[tyKey(t)] ?? t.k;
}

/** What an operation becomes once its operands' types are known: its type, and the function that does it if no
 * instruction does. */
export interface Resolution { ty: Ty; imm?: (c: Ctx, ...args: any[]) => any }
/** What the lowering says of an instruction beyond its op: a comparison's relation, whether * or / is the matrix
 * operator, a function's name, whether a condition is a whole one (an array may decide it), or its own rule. */
export interface Note { rel?: string; matrix?: boolean; fn?: string; whole?: boolean; rule?: (ts: Ty[]) => Resolution }
export interface MInst extends Inst { note?: Note }

// ------------------------------------------------------------------ arrays

const poll = (c: Ctx) => { if (INTR[0] & 17) H.intr(c); };
// (MATLAB refuses an array of 5 GB or more here, lib/_matlab.py _made; the interpreter says so)
const MOST = 2 ** 29;
/** An array of n elements, zeros, where this host has room for it; else the interpreter's to refuse. */
function room(shape: number[], dt: any): NDArray {
  const bytes = shape.reduce((a, b) => a * b) * dt.ctor.BYTES_PER_ELEMENT;
  if (bytes > 1 << 22) {
    try { matlabHost.admit?.(bytes); } catch (e) { return isinstance(e, T.KeyboardInterrupt) ? (() => { throw e; })() : bail("not enough memory for an array"); }
  }
  return empty(shape, dt);
}
export function make(rows: number, cols: number, logical = false): NDArray {
  if (!(Number.isInteger(rows) && Number.isInteger(cols) && rows >= 0 && cols >= 0 && rows * cols < MOST)) return bail("these array sizes");
  return room([cols + 0, rows + 0], logical ? D.bool : D.float64);
}
export const rowsOf = (a: NDArray) => a.shape[1], colsOf = (a: NDArray) => a.shape[0];

type Loop = (z: any, x: any, xo: number, xs: number, y: any, yo: number, ys: number, from: number, to: number, zo: number) => void;
const loops = new Map<string, Loop>();
// (one loop per operator, so that each stays monomorphic; xs and ys are 0 for an operand of one element)
function loopOf(op: string): Loop {
  let f = loops.get(op);
  if (!f) {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    f = new Function("z", "x", "xo", "xs", "y", "yo", "ys", "from", "to", "zo",
      `for (let k = from; k < to; k++) z[zo + k] = x[xo + k * xs] ${op} y[yo + k * ys];`) as Loop;
    loops.set(op, f);
  }
  return f;
}
const SYMBOL: Record<string, string> = { add: "+", sub: "-", mul: "*", div: "/", lt: "<", le: "<=", gt: ">", ge: ">=", eq: "===", ne: "!==" };
// (elements between two polls of Stop)
const CHUNK = 65536;

/** x op y elementwise, a dimension of 1 expanding to the other's (implicit expansion). */
function elementwise(op: string, x: any, y: any, c: Ctx, compare: boolean): NDArray {
  const X = x instanceof NDArray ? x : null, Y = y instanceof NDArray ? y : null;
  const xr = X ? rowsOf(X) : 1, xc = X ? colsOf(X) : 1, yr = Y ? rowsOf(Y) : 1, yc = Y ? colsOf(Y) : 1;
  if ((xr !== yr && xr !== 1 && yr !== 1) || (xc !== yc && xc !== 1 && yc !== 1)) return bail("arrays of incompatible sizes");
  const m = xr === 1 ? yr : xr, n = xc === 1 ? yc : xc;
  const out = make(m, n, compare), z = out.data, f = loopOf(SYMBOL[op]);
  let xd: any = X?.data, yd: any = Y?.data;
  if (!X) { xd = new Float64Array(1); xd[0] = Number(x); }
  if (!Y) { yd = new Float64Array(1); yd[0] = Number(y); }
  const xo = X?.offset ?? 0, yo = Y?.offset ?? 0;
  // (no element, however many columns)
  if (m === 0) return out;
  const whole = (r: number, k: number) => (r === m && k === n) || (r === 1 && k === 1);
  if (whole(xr, xc) && whole(yr, yc)) {
    const xs = xr === m && xc === n ? 1 : 0, ys = yr === m && yc === n ? 1 : 0;
    for (let k = 0; k < m * n; k += CHUNK) { poll(c); f(z, xd, xo, xs, yd, yo, ys, k, Math.min(m * n, k + CHUNK), 0); }
    return out;
  }
  for (let j = 0; j < n; j++) {
    if ((j & 255) === 0) poll(c);
    f(z, xd, xo + (xc === 1 ? 0 : j * xr), xr === 1 ? 0 : 1, yd, yo + (yc === 1 ? 0 : j * yr), yr === 1 ? 0 : 1, 0, m, j * m);
  }
  return out;
}

function map(c: Ctx, x: NDArray, f: (v: number) => number, logical = false): NDArray {
  const out = make(rowsOf(x), colsOf(x), logical), z = out.data, d = x.data, o = x.offset, n = x.size;
  for (let k = 0; k < n; k++) {
    if ((k & 0xffff) === 0) poll(c);
    z[k] = f(d[o + k]);
  }
  return out;
}

/** An array condition of if and while: nonempty, and every element nonzero. */
function all(_: Ctx, x: NDArray): boolean {
  const d = x.data, o = x.offset, n = x.size;
  let r = n > 0;
  for (let k = 0; k < n; k++) {
    if (d[o + k] !== d[o + k]) return bail("NaN as a condition");
    if (d[o + k] === 0) r = false;
  }
  return r;
}

function transpose(c: Ctx, x: NDArray): NDArray {
  const m = rowsOf(x), n = colsOf(x), out = make(n, m, x.dt === D.bool), z = out.data, d = x.data, o = x.offset;
  for (let j = 0; m > 0 && j < n; j++) {
    if ((j & 255) === 0) poll(c);
    for (let i = 0; i < m; i++) z[i * n + j] = d[o + j * m + i];
  }
  return out;
}

/** The value of an output, which must not be an array the caller holds (an argument, or an output before it):
 * lib/_matlab.py's own. */
export function own(_: Ctx, v: any, ...held: any[]): any {
  return v instanceof NDArray && held.includes(v) ? H.copy(v) : v;
}

// ------------------------------------------------------------------ numbers

const EXACT = 2 ** 52;
/** The last value of start:stop (step 1), for a loop that counts by it: whole numbers a double holds exactly. */
export function lastOf(_: Ctx, start: number | boolean, stop: number | boolean, step: number): number {
  const a = Number(start), b = Number(stop);
  if (!(Number.isInteger(a) && Math.abs(a) <= EXACT && Math.abs(b) <= EXACT) || Object.is(a, -0)) return bail("this range");
  const n = Math.floor((b - a) / step);
  // (the quotient of a stop that is not whole is rounded, so the count is checked)
  const last = a + n * step;
  if (!Number.isInteger(b) && (step > 0 ? last > b || last + step <= b : last < b || last + step >= b)) return bail("this range");
  return n < 0 ? a - step : last;
}
// (Python's round of a double: to the nearest whole number, a tie to the even one)
function halfEven(x: number): number {
  const f = Math.floor(x), d = x - f;
  return d < 0.5 ? f : d > 0.5 ? f + 1 : f % 2 === 0 ? f : f + 1;
}
/** start:step:stop by lib/_matlab.py's _colon_plan: how many steps it has (-1: no element), and its last element. */
function plan(a: number, d: number, b: number): [number, number] {
  if (![a, d, b].every((v) => Math.abs(v) <= EXACT) || Object.is(a, -0)) return bail("this range");
  if (d === 0 || (a < b && d < 0) || (b < a && d > 0)) return [-1, a];
  if (Number.isInteger(a) && Number.isInteger(d)) {
    const n = Math.floor((b - a) / d);
    return [n, a + n * d];
  }
  if (a === b) return [0, a];
  let n = halfEven((b - a) / d);
  const tol = 2 * 2.220446049250313e-16 * Math.max(Math.abs(a), Math.abs(b));
  if ((d > 0 ? 1 : -1) * (a + n * d - b) > tol) n -= 1;
  const last = a + n * d;
  return n > EXACT ? bail("this range") : [n, Math.abs(last - b) <= tol ? b : last];
}
export const rangeSteps = (_: Ctx, a: any, d: any, b: any) => plan(+a, +d, +b)[0];
export const rangeLast = (_: Ctx, a: any, d: any, b: any) => plan(+a, +d, +b)[1];
/** Element k (from 0) of the range with n steps: the second half counted back from the last (_colon_iter). */
export function rangeAt(_: Ctx, start: any, step: any, n: number, last: number, k: number): number {
  const a = +start, d = +step;
  if (2 * k === n) return (a + last) / 2;
  return 2 * k < n ? a + k * d : last - (n - k) * d;
}

/** a^b of two real numbers, lib/_matlab.py's power; a complex result is the interpreter's. */
export function power(_: Ctx, x: any, y: any): number {
  const a = +x, b = +y;
  if ((a === 1 && b !== b) || (a !== a && b === 0)) return NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return bail("a power of Inf or NaN");
  const whole = Number.isInteger(b);
  if (a < 0 && !whole) return bail("a complex power");
  if (a === 0 && b < 0) return Infinity;
  const r = glibcPow(a, b);
  return r === 0 && !(whole && b % 2 !== 0) ? 0 : r;
}

// (whether a/b is a whole number but for rounding, lib/_matlab.py _whole_quot1; where that takes exact fractions, a deopt)
function wholeQuotient(a: number, b: number): boolean {
  if (Number.isInteger(b) || !Number.isFinite(b)) return false;
  const q = Math.abs(a / b);
  if (q === Infinity || q < 0.5) return false;
  const d = Math.abs(q - Math.floor(q + 0.5));
  return d === 0 ? true : d <= q * 2 ** -52 ? bail("a remainder near a whole quotient") : false;
}
const signed = (zero: number, like: number) => (like < 0 || Object.is(like, -0) ? -zero : zero);
function mod(_: Ctx, x: any, y: any): number {
  const a = +x, b = +y;
  if (b === 0) return a === 0 ? b : a;
  if (a !== a || b !== b || a === Infinity || a === -Infinity) return NaN;
  if (b === Infinity || b === -Infinity) return a === 0 ? signed(0, b) : a < 0 === b < 0 ? a : b;
  let r = a % b;
  if (r !== 0 && wholeQuotient(a, b)) r = 0;
  if (r !== 0 && r < 0 !== b < 0) r += b;
  return r === 0 ? signed(0, b) : r;
}
function rem(_: Ctx, x: any, y: any): number {
  const a = +x, b = +y;
  if (b === 0 || a !== a || b !== b || a === Infinity || a === -Infinity) return NaN;
  const r = a % b;
  return r !== 0 && wholeQuotient(a, b) ? signed(0, a) : r;
}
function round(x: number): number {
  if (!(Math.abs(x) < EXACT)) return x;
  const t = Math.trunc(x);
  return signed(Math.abs(t + Math.trunc(2 * (x - t))), x);
}

// The functions of one number: how they are computed, and where their result is complex (the interpreter's then).
const kernel = (op: string) => (x: number) => f64Unary(op, x) ?? bail(op);
const UNARY: Record<string, { f: (x: number) => number; complex?: (x: number) => boolean }> = {
  round: { f: round }, sign: { f: kernel("sign") },
  exp: { f: kernel("exp") }, expm1: { f: kernel("expm1") }, sin: { f: kernel("sin") }, cos: { f: kernel("cos") }, tan: { f: kernel("tan") },
  atan: { f: kernel("arctan") }, sinh: { f: kernel("sinh") }, cosh: { f: kernel("cosh") }, tanh: { f: kernel("tanh") }, asinh: { f: kernel("arcsinh") },
  log: { f: kernel("log"), complex: (x) => x < 0 }, log2: { f: kernel("log2"), complex: (x) => x < 0 },
  log10: { f: kernel("log10"), complex: (x) => x < 0 }, log1p: { f: kernel("log1p"), complex: (x) => x < -1 },
  asin: { f: kernel("arcsin"), complex: (x) => Math.abs(x) > 1 }, acos: { f: kernel("arccos"), complex: (x) => Math.abs(x) > 1 },
  acosh: { f: kernel("arccosh"), complex: (x) => x < 1 }, atanh: { f: kernel("arctanh"), complex: (x) => Math.abs(x) > 1 },
};
// (those the code generator writes in place for a number)
const INLINE: Record<string, ((x: number) => number) | undefined> = Object.assign(Object.create(null), {
  abs: Math.abs, floor: Math.floor, ceil: Math.ceil, fix: Math.trunc, sqrt: (x: number) => (x < 0 ? bail("a complex square root") : Math.sqrt(x) + 0),
});
const TESTS: Record<string, ((x: number) => boolean) | undefined> = Object.assign(Object.create(null), {
  isnan: (x: number) => x !== x, isinf: (x: number) => x === Infinity || x === -Infinity, isfinite: (x: number) => x - x === 0,
});

const size = (a: any, d: number) => (a instanceof NDArray ? (d === 1 ? rowsOf(a) : d === 2 ? colsOf(a) : 1) : 1);
function length(_: Ctx, a: any): number {
  return a instanceof NDArray ? (a.size === 0 ? 0 : Math.max(rowsOf(a), colsOf(a))) : 1;
}

/** The built-in functions compiled code calls, by name: each given its arguments' types. */
export const BUILTINS: Record<string, (ts: Ty[], args: Inst[]) => Resolution> = Object.assign(Object.create(null), {
  numel: ([a]: Ty[]) => (known(a), { ty: NUM, imm: (_: Ctx, x: any) => (x instanceof NDArray ? x.size : 1) }),
  length: ([a]: Ty[]) => (known(a), { ty: NUM, imm: length }),
  isempty: ([a]: Ty[]) => (known(a), { ty: LOGICAL, imm: (_: Ctx, x: any) => x instanceof NDArray && x.size === 0 }),
  size: (ts: Ty[], args: Inst[]) => {
    const d = args[1]?.op === "const" ? args[1].imm : undefined;
    if (ts.length !== 2 || typeof d !== "number" || !Number.isInteger(d) || d < 1) return refuse("size without a constant dimension");
    known(ts[0]);
    return { ty: NUM, imm: (_: Ctx, x: any) => size(x, d) };
  },
  mod: (ts: Ty[]) => numbers("mod", ts, mod),
  rem: (ts: Ty[]) => numbers("rem", ts, rem),
  // (a NaN is left out, and a tie gives the first)
  max: (ts: Ty[]) => numbers("max", ts, (_: Ctx, a: number, b: number) => (a !== a ? b : b !== b ? a : a >= b ? a : b)),
  min: (ts: Ty[]) => numbers("min", ts, (_: Ctx, a: number, b: number) => (a !== a ? b : b !== b ? a : a <= b ? a : b)),
  zeros: (ts: Ty[]) => filled("zeros", ts, NUMS, 0),
  ones: (ts: Ty[]) => filled("ones", ts, NUMS, 1),
  true: (ts: Ty[]) => filled("true", ts, LOGICALS, 1),
  false: (ts: Ty[]) => filled("false", ts, LOGICALS, 0),
});
const arity: Record<string, number> = { numel: 1, length: 1, isempty: 1, mod: 2, rem: 2, max: 2, min: 2 };
for (const [f, { f: g, complex }] of Object.entries(UNARY)) {
  arity[f] = 1;
  BUILTINS[f] = ([a]) => {
    const h = complex ? (x: number) => (complex(x) ? bail(`a complex ${f}`) : g(x)) : g;
    if (isArr(a)) return { ty: NUMS, imm: (c: Ctx, x: NDArray) => map(c, x, h) };
    members(a);
    return { ty: NUM, imm: (_: Ctx, x: any) => h(+x) };
  };
}
export const CONSTANTS: Record<string, [Ty, unknown]> = Object.assign(Object.create(null), {
  pi: [NUM, Math.PI], Inf: [NUM, Infinity], inf: [NUM, Infinity], NaN: [NUM, NaN], nan: [NUM, NaN], eps: [NUM, 2 ** -52],
  true: [LOGICAL, true], false: [LOGICAL, false],
});

export function builtin(f: string, ts: Ty[], args: Inst[]): Resolution {
  const g = BUILTINS[f];
  if (!g) return refuse(`${f} is not a function it compiles`);
  if (arity[f] !== undefined && arity[f] !== ts.length) return refuse(`${f} with ${ts.length} arguments`);
  return g(ts, args);
}
const known = (t: Ty) => (t.k === "arr" || isScalar(t) ? t : refuse(`a ${name(t)}`));
function numbers(f: string, ts: Ty[], imm: (c: Ctx, a: number, b: number) => number): Resolution {
  for (const t of ts) if (tyKey(t) !== tyKey(NUM)) return refuse(`${f} of a ${name(t)}`);
  return { ty: NUM, imm };
}
function filled(f: string, ts: Ty[], ty: Ty, value: number): Resolution {
  if (ts.length < 1 || ts.length > 2) return refuse(`${f} with ${ts.length} arguments`);
  for (const t of ts) if (tyKey(t) !== tyKey(NUM)) return refuse(`${f} of a ${name(t)}`);
  return { ty, imm: (_: Ctx, m: number, n = m) => {
    const a = make(m, n, ty === LOGICALS);
    if (value) a.data.fill(1);
    return a;
  } };
}

/** A signalling NaN made quiet, as the interpreter's brackets make it (typecast can give one). */
function quiet(d: any): void {
  if (!(d instanceof Float64Array)) return;
  let bits: Uint32Array | undefined;
  for (let k = 0; k < d.length; k++) if (d[k] !== d[k]) (bits ??= new Uint32Array(d.buffer, d.byteOffset, 2 * d.length))[2 * k + 1] |= 0x80000;
}

/** [a b; c d] of numbers: rows of equal length. */
export function matrix(rows: number, cols: number, ts: Ty[]): Resolution {
  for (const t of ts) if (tyKey(t) !== tyKey(NUM)) return refuse(`[...] with a ${name(t)} in it`);
  if (ts.length === 1) return { ty: NUM, imm: (_: Ctx, x: number) => x };
  return { ty: NUMS, imm: (_: Ctx, ...xs: number[]) => {
    const a = make(rows, cols);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) a.data[j * rows + i] = xs[i * cols + j];
    quiet(a.data);
    return a;
  } };
}

// ------------------------------------------------------------------ the contract

const GROWS = "it changes an array's size";
/** Each operation's result (design/jit.md §4.2). An operation on arrays is given the function that does it (`imm`). */
export function resolve(i: MInst, ts: Ty[]): Resolution {
  const note = i.note ?? {};
  // (a variable whose type is not known yet, in inference's first rounds)
  if (ts.some((t) => t.k === "none")) return { ty: NONE };
  if (note.rule) return note.rule(ts);
  switch (i.op) {
    case "add": case "sub": case "mul": case "div": case "cmp": {
      const compare = i.op === "cmp", op = compare ? note.rel! : i.op;
      if (!ts.some(isArr)) { ts.forEach(members); return { ty: compare ? LOGICAL : NUM }; }
      if (note.matrix && ts.every(isArr)) return refuse(i.op === "mul" ? "a matrix product (.* is elementwise)" : "a matrix division (./ is elementwise)");
      if (note.matrix && i.op === "div" && isArr(ts[1])) return refuse("a division by a matrix (./ is elementwise)");
      return { ty: compare ? LOGICALS : NUMS, imm: (c, x, y) => elementwise(op, x, y, c, compare) };
    }
    case "neg":
      if (isArr(ts[0])) return { ty: NUMS, imm: (c, x) => map(c, x, (v) => -v) };
      members(ts[0]);
      return { ty: NUM };
    case "pow":
      for (const t of ts) if (isArr(t)) return refuse("a power of an array");
      return { ty: NUM, imm: power };
    case "not":
      if (isArr(ts[0])) return { ty: LOGICALS, imm: (c, x) => map(c, x, (v) => (v !== v ? bail("NaN as a logical") : +(v === 0)), true) };
      members(ts[0]);
      return { ty: LOGICAL };
    case "math": {
      const f = note.fn!, [a] = ts;
      if (f === "truth") {
        if (isArr(a)) return note.whole ? { ty: LOGICAL, imm: all } : refuse("an array as one condition of several");
        members(a);
        return { ty: LOGICAL };
      }
      const test = TESTS[f];
      if (isArr(a)) return { ty: test ? LOGICALS : NUMS, imm: (c, x) => map(c, x, (test ? (v: number) => +test(v) : INLINE[f]) as any, !!test) };
      members(a);
      return { ty: test ? LOGICAL : NUM };
    }
    case "len":
      known(ts[0]);
      return { ty: NUM };
    case "load": {
      const [a, ...ix] = ts;
      for (const t of ix) if (tyKey(t) !== tyKey(NUM)) return refuse(`a ${name(t)} as an index`);
      if (a.k !== "arr") {
        if (a.k !== "scalar") return refuse(`indexing a ${name(a)}`);
        return { ty: a, imm: (_, x, ...ks: number[]) => (ks.every((k) => k === 1) ? x : bail("index out of range")) };
      }
      if (ix.length > 2) return refuse("more than two indices");
      return { ty: a.el };
    }
    case "store": {
      const a = ts[0], v = ts[ts.length - 1];
      for (const t of ts.slice(1, -1)) if (tyKey(t) !== tyKey(NUM)) return refuse(`a ${name(t)} as an index`);
      if (a.k !== "arr") return refuse(GROWS);
      if (ts.length > 4) return refuse("more than two indices");
      if (isArr(v)) return refuse("an array assigned to a part of an array");
      if (a.el.rep === "bool" && v.k === "union") return refuse("a double or a logical assigned into a logical array");
      members(v);
      return { ty: NONE };
    }
    case "copy": return { ty: known(ts[0]) };
    case "tuple": {
      // (inference holds no wider tuple, and an output among several has no place for its class)
      if (ts.length > 16) return refuse("more than 16 outputs");
      const u = ts.find((t) => t.k === "union");
      return u ? refuse(`an output that is a ${name(u)}`) : { ty: tuple(ts) };
    }
    default: return refuse(`${i.op} in the MATLAB contract`);
  }
}
export { transpose };

export const MATLAB: Contract = {
  name: "matlab",
  result: (i, ts) => resolve(i, ts).ty,
  join(a, b) {
    // (a variable not set yet on one path: reading it there is checked, so its type is the other path's)
    if (a.k === "none") return b;
    if (b.k === "none") return a;
    if (isArr(a) !== isArr(b) || (isArr(a) && tyKey(a) !== tyKey(b))) return refuse(`a variable that is a ${name(a)} and then a ${name(b)}`);
    return joinStructural(a, b, (x, y) => union([...x, ...y]));
  },
};
export { INLINE, TESTS };
