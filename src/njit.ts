// @njit, a prototype (#4191): numba's decorator for Sagebrush, a specialising compiler for a typed subset of Python.
//
// The numba package's njit/jit (optional/numba) wrap a function in a dispatcher made here (`_njit.dispatcher`). On a call, the dispatcher reads
// the arguments' types (int, float, bool, NumPy's float64/int64/bool_ scalars, 1-D and 2-D float64/int64/bool arrays);
// for a new signature it finds the function's own source (the script the runtime ran, R.scripts), parses it, infers a
// static type for every local over the supported subset, and emits JavaScript working on the arrays' typed storage,
// compiled once with new Function and kept per signature. Anything outside the subset makes that signature
// unsupported, for good, with its reason (numba._sagebrush_report()), and the function runs as plain Python.
//
// The rule that keeps it correct: whatever the specialised code can't answer exactly as the Python run would, it
// doesn't answer. A rare case (an int past 2**53, a division by zero, an index out of range, a NaN in a median, a
// non-finite np.float64, an exception of any kind) "deopts": the call is undone (the global RandomState's generator
// put back as it was before the call's first draw, every store into an array the call didn't make put back, in
// reverse) and run again as plain Python, which raises or answers as it always does. So results, errors, warnings and
// the random stream are the plain run's, by construction. A Stop (KeyboardInterrupt) is the one exception passed on
// as it is: the loops poll the interrupt word as compiled Python's loops do (src/emit.ts).
//
// Draws use RandomState's own legacy bounded routine (numpy_random.ts maskedBounded) and generator; medians, sums and
// means the runtime's own orders (numpy.ts pairwise); anything less common (math.exp, //, ** of floats, array
// arithmetic) calls the runtime's own operation on the boxed values and checks the result's type.
//
// numba (BSD-2-Clause) was read for its interface only (njit/jit's keyword arguments, prange, the dispatcher's
// py_func); nothing of its implementation is ported.

import * as A from "./ast";
import { parse } from "./parse";
import { R, scripts } from "./runtime/index";
import * as Obj from "./runtime/object";
import * as O from "./runtime/ops";
import { newBuiltinModule, sysModules } from "./runtime/modules";
import { NDArray, empty, copy as ndCopy, njitSupport as NS } from "./runtime/numpy";
import { MT19937, maskedBounded } from "./runtime/numpy_random";
import { INTR } from "./runtime/interrupt";

const { T, raise } = Obj;
const D = NS.D;
const SAFE_INT = 9007199254740991;

// ------------------------------------------------------------------ types
// A type is a short string: "i" int, "f" float, "b" bool, "I" np.int64, "F" np.float64, "B" np.bool_, "N" None,
// "A<dt><nd>" an ndarray (dt f/i/b for float64/int64/bool, nd 1 or 2), "T(<t>,<t>...)" a tuple of those.
type Ty = string;
const isArr = (t: Ty) => t[0] === "A";
const isTup = (t: Ty) => t[0] === "T";
const isScalar = (t: Ty) => t.length === 1 && "ifbIFB".includes(t);
const isNp = (t: Ty) => t === "I" || t === "F" || t === "B";
const isBoolT = (t: Ty) => t === "b" || t === "B";
// (a number: int, float, np.int64, np.float64, or a union of them)
const isNumT = (t: Ty) => (t.length === 1 && "ifIF".includes(t)) || (t[0] === "U" && t !== "UBb");
const tupEls = (t: Ty): Ty[] => (t === "T()" ? [] : t.slice(2, -1).split(","));
const arrT = (dt: string, nd: number) => "A" + dt + nd;
const DT_OF: Record<string, any> = { f: D.float64, i: D.int64, b: D.bool };
const TYNAME: Record<string, string> = { i: "int", f: "float", b: "bool", I: "np.int64", F: "np.float64", B: "np.bool_", N: "None" };
// A union "U<members>" of scalar types, all numbers (i f I F) or all bools (b B): a variable assigned values of each
// (s = 0.0, then s += a[i], an np.float64), its value a JS number (or boolean) and its type a tag in another variable
const isUnion = (t: Ty) => t[0] === "U";
const members = (t: Ty): Ty[] => (isUnion(t) ? t.slice(1).split("") : [t]);
function mkType(ts: Iterable<Ty>): Ty {
  const set = new Set<Ty>();
  for (const t of ts) for (const m of members(t)) set.add(m);
  const ms = [...set].sort();
  if (ms.length === 1) return ms[0];
  if (ms.every((m) => "ifIF".includes(m) && m.length === 1) || ms.every((m) => m === "b" || m === "B")) return "U" + ms.join("");
  return unsup(`values of the types ${ms.map(tyName).join(" and ")} in one place`);
}
const tyName = (t: Ty): string => TYNAME[t] ?? (isArr(t) ? `array(${{ f: "float64", i: "int64", b: "bool" }[t[1]]}, ${t[2]}d)` : isUnion(t) ? members(t).map(tyName).join(" | ") : isTup(t) ? `tuple(${tupEls(t).map(tyName).join(", ")})` : t);
// The type of a op b for scalar types (NumPy 2's promotion, Python scalars weak); Unsupported where the compiled code
// doesn't take it (an np type with a bool, an int ** that may be negative: the caller's case)
const RT_MEMO = new Map<string, Ty | string>();
function resultType(op: string, a: Ty, b: Ty): Ty {
  const key = op + a + b;
  let r = RT_MEMO.get(key);
  if (r === undefined) {
    const ts = a + b, np = isNp(a) || isNp(b);
    if (np && (ts.includes("b") || ts.includes("B"))) r = "!";
    else if (op === "/") r = np ? "F" : "f";
    else if (["+", "-", "*", "//", "%", "**"].includes(op)) r = np ? (ts.includes("F") || ts.includes("f") ? "F" : "I") : ts.includes("f") ? "f" : "i";
    else if (["<<", ">>", "&", "|", "^"].includes(op)) r = ts === "ii" ? "i" : "!";
    else r = "!";
    RT_MEMO.set(key, r);
  }
  return r === "!" ? unsup(`${op} of ${tyName(a)} and ${tyName(b)}`) : r;
}

class Unsupported extends Error {}
const unsup = (why: string): never => {
  throw new Unsupported(why);
};
// (a name whose type isn't known yet, during inference)
class Unknown extends Error {}
const UNKNOWN = new Unknown("unknown");

// ------------------------------------------------------------------ deopt
const DEOPT = { deopt: true };
let deoptWhy = "";
function bail(why: string): never {
  deoptWhy = why;
  throw DEOPT;
}

interface Ctx {
  log: any[] | null; // (data, index, old value) triples of stores into arrays the call didn't make
  snaps: Map<any, any> | null; // (past the log's bound: each such array's data as it was then)
  rng: { g: MT19937; key: Uint32Array; pos: number; hasGauss: boolean; gauss: number } | null;
  g: MT19937 | null;
  intr: boolean;
  rk: Ty; // (the type of a union-typed return value)
}
const newCtx = (): Ctx => ({ log: null, snaps: null, rng: null, g: null, intr: false, rk: "" });
function rollback(c: Ctx): void {
  if (c.snaps !== null) for (const [d, copy] of c.snaps) d.set(copy);
  const log = c.log;
  if (log !== null) for (let k = log.length - 3; k >= 0; k -= 3) log[k][log[k + 1]] = log[k + 2];
  const s = c.rng;
  if (s !== null) {
    s.g.key.set(s.key);
    s.g.pos = s.pos;
    s.g.hasGauss = s.hasGauss;
    s.g.gauss = s.gauss;
  }
}

// ------------------------------------------------------------------ boxing
const f64Ctor = () => O.f64Class();
let i64Ctor: any, boolCtor: any;
function scalarClasses(): void {
  i64Ctor ??= NS.scalarClass("int64");
  boolCtor ??= NS.scalarClass("bool");
}
// An argument's type, or null where the specialised code doesn't take it
function argType(x: any): Ty | null {
  switch (typeof x) {
    case "number":
      return Number.isInteger(x) ? "i" : "f";
    case "boolean":
      return "b";
    case "object": {
      if (x === null) return null;
      if (x instanceof NDArray) {
        // (numpy.ndarray itself, not a subclass's instance)
        if ((x as any).$cls !== (NDArray.prototype as any).$cls || x.ro) return null;
        const nd = x.shape.length;
        if (nd !== 1 && nd !== 2) return null;
        const dt = x.dt === D.float64 ? "f" : x.dt === D.int64 ? "i" : x.dt === D.bool ? "b" : null;
        return dt === null ? null : "A" + dt + nd;
      }
      if (x instanceof Obj.FloatBox) return x.nanBits === undefined ? "f" : null;
      const c = x.constructor;
      if (c === undefined) return null;
      if (c === f64Ctor() && c !== undefined) {
        if (!O.f64FastOk()) return null;
        const v = x.$v;
        return typeof v === "number" || (v instanceof Obj.FloatBox && v.nanBits === undefined) ? "F" : null;
      }
      scalarClasses();
      if (c === i64Ctor && c !== undefined) return typeof x.$v === "number" ? "I" : null;
      if (c === boolCtor && c !== undefined) return "B";
      return null;
    }
  }
  return null;
}
function unbox(t: Ty, x: any): any {
  switch (t) {
    case "f":
      return typeof x === "number" ? x : x.v;
    case "F": {
      const v = x.$v;
      return typeof v === "number" ? v : v.v;
    }
    case "I":
      return x.$v;
    case "B":
      return O.truth(x);
  }
  return x;
}
function box(t: Ty, v: any): any {
  switch (t) {
    case "i":
    case "b":
      return v;
    case "f":
      return O.mkfloat(v);
    case "F":
      return O.f64Make(v);
    case "I":
      return NS.scalar("int64", v);
    case "B": {
      const [tt, ff] = O.f64Bools();
      return tt !== null ? (v ? tt : ff) : NS.scalar("bool", v ? 1 : 0);
    }
    case "N":
      return null;
  }
  if (isTup(t)) {
    const els = tupEls(t);
    return Obj.tuple(els.map((e, k) => box(e, v[k])));
  }
  return v;
}
// A runtime value as type t exactly, else a deopt (the generic operations' results)
function expect(t: Ty, x: any): any {
  const got = argType(x);
  if (got !== t) {
    // (an array the runtime made may be read-only or a view of another dtype: only an exact match is taken)
    bail(`a runtime result of type ${got === null ? Obj.typeName(x) : tyName(got)}, not ${tyName(t)}`);
  }
  return unbox(t, x);
}

// ------------------------------------------------------------------ helpers the generated code calls
// (the median's working copy, its first n elements used: kept between calls up to 2**16 elements)
let medBuf = new Float64Array(64);
const H = {
  bail,
  // (the type tag of the last union-typed result)
  k: "",
  // a op b for union-typed operands: the static rules', chosen by the tags
  dop(op: string, a: any, ka: Ty, b: any, kb: Ty): number {
    const rt = resultType(op, ka, kb);
    const x = +a, y = +b;
    let r: number;
    switch (op) {
      case "+":
        r = x + y;
        break;
      case "-":
        r = x - y;
        break;
      case "*":
        r = x * y;
        break;
      case "/":
        if (y === 0) bail("division by zero");
        r = x / y;
        break;
      default:
        r = rt === "i" && op === "//" ? H.ifd(x, y) : rt === "i" && op === "%" ? H.imod(x, y) : H.op2(BIN[op], ka, a, kb, b, rt);
    }
    if (rt === "i" || rt === "I") {
      if (r > SAFE_INT || r < -SAFE_INT) bail("int past 2**53");
      r += 0;
    } else if (rt === "F" && !(r - r === 0)) bail("np.float64 result not finite");
    H.k = rt;
    return r;
  },
  neg(x: number, k: Ty): number {
    return k === "i" || k === "I" ? 0 - x : -x;
  },
  // (a comparison's type: np.bool_ when either side is a NumPy scalar)
  ck(ka: Ty, kb: Ty): Ty {
    return isNp(ka) || isNp(kb) ? "B" : "b";
  },
  unboxGlobal(g: any, name: string, t: Ty): any {
    const v = readGlobal(g, name);
    if (argType(v) !== t) bail(`the global ${name} changed type`);
    return unbox(t, v);
  },
  intr(c: Ctx): void {
    c.intr = true;
    R.interrupted();
    c.intr = false;
  },
  // Python int arithmetic, exact in the safe range; past it the Python run answers (a BigInt)
  ia(a: number, b: number): number {
    const r = a + b;
    return r > SAFE_INT || r < -SAFE_INT ? bail("int past 2**53") : r;
  },
  is(a: number, b: number): number {
    const r = a - b;
    return r > SAFE_INT || r < -SAFE_INT ? bail("int past 2**53") : r;
  },
  im(a: number, b: number): number {
    const r = a * b;
    return r > SAFE_INT || r < -SAFE_INT ? bail("int past 2**53") : r + 0;
  },
  ifd(a: number, b: number): number {
    if (b === 0) bail("integer division by zero");
    let r = a % b;
    if (r !== 0 && r < 0 !== b < 0) r += b;
    return (a - r) / b + 0;
  },
  imod(a: number, b: number): number {
    if (b === 0) bail("integer modulo by zero");
    const r = a % b;
    return (r !== 0 && r < 0 !== b < 0 ? r + b : r) + 0;
  },
  fdiv(a: number, b: number): number {
    return b === 0 ? bail("division by zero") : a / b;
  },
  // np.float64 results: finite, as ops.ts's fast path computes them; else the Python run (its warnings)
  F(r: number): number {
    return r - r === 0 ? r : bail("np.float64 result not finite");
  },
  Fdiv(a: number, b: number): number {
    if (b === 0) bail("np.float64 division by zero");
    const r = a / b;
    return r - r === 0 ? r : bail("np.float64 result not finite");
  },
  safe(r: number): number {
    return r > SAFE_INT || r < -SAFE_INT ? bail("int64 value past 2**53") : r + 0;
  },
  trunc(x: number): number {
    if (!(x - x === 0)) bail("int() of a non-finite float");
    const r = Math.trunc(x);
    return r > SAFE_INT || r < -SAFE_INT ? bail("int past 2**53") : r + 0;
  },
  ix(i: number, n: number): number {
    const j = i < 0 ? i + n : i;
    return j >= 0 && j < n ? j : bail("index out of range");
  },
  // a store into an array the call didn't make: logged, so a deopt puts it back
  st(c: Ctx, d: any, k: number, v: number): void {
    const snaps = c.snaps;
    if (snaps !== null) {
      if (!snaps.has(d)) snaps.set(d, d.slice());
      d[k] = v;
      return;
    }
    const log = (c.log ??= []);
    log.push(d, k, d[k]);
    d[k] = v;
    // (a long log: each array it names copied as it is now, and no more entries; a deopt puts the copies back, then
    // the log's older values)
    if (log.length >= 3 * 65536) {
      c.snaps = new Map();
      for (let i = 0; i < log.length; i += 3) if (!c.snaps.has(log[i])) c.snaps.set(log[i], log[i].slice());
    }
  },
  sqrt(x: number): number {
    return x >= 0 ? Math.sqrt(x) : bail("sqrt of a negative number or NaN");
  },
  min(a: number, b: number): number {
    return b < a ? b : a;
  },
  max(a: number, b: number): number {
    return b > a ? b : a;
  },
  alloc(dt: string, shape: number[], fillOne: boolean): NDArray {
    for (const n of shape) if (n < 0) bail("negative dimensions");
    const a = empty(shape, DT_OF[dt]);
    if (fillOne) a.data.fill(1);
    return a;
  },
  copy(a: NDArray): NDArray {
    return ndCopy(a);
  },
  // the global RandomState's generator, its state kept the first time this call draws
  gen(c: Ctx, rs: any): MT19937 {
    let g = c.g;
    if (g === null) {
      g = rs._g;
      if (!(g instanceof MT19937)) bail("np.random's generator is not MT19937");
      c.g = g;
    }
    if (c.rng === null) c.rng = { g, key: Uint32Array.from(g.key), pos: g.pos, hasGauss: g.hasGauss, gauss: g.gauss };
    return g;
  },
  // RandomState.randint(lo, hi, n), exclusive hi: _nprandom.bounded's draws, one by one
  randint(c: Ctx, rs: any, lo: number, hi: number, n: number): NDArray {
    if (hi <= lo) bail("randint: low >= high");
    if (n < 0) bail("negative dimensions");
    const g = H.gen(c, rs), rng = hi - 1 - lo;
    const a = empty([n], D.int64), d = a.data;
    for (let k = 0; k < n; k++) d[k] = lo + maskedBounded(g, rng);
    return a;
  },
  randint1(c: Ctx, rs: any, lo: number, hi: number): number {
    if (hi <= lo) bail("randint: low >= high");
    return lo + maskedBounded(H.gen(c, rs), hi - 1 - lo);
  },
  // a[randint(lo, hi, n)] at once: the same draws, each index used as it is drawn
  // (`reuse`: this site's previous result, when nothing else can hold it (FnCompiler.scratchVars): filled again when
  // it has the length)
  gatherRand(c: Ctx, rs: any, a: NDArray, lo: number, hi: number, n: number, reuse: NDArray | null = null): NDArray {
    if (hi <= lo) bail("randint: low >= high");
    if (n < 0) bail("negative dimensions");
    const g = H.gen(c, rs), rng = hi - 1 - lo;
    const len = a.shape[0], ad = a.data, ao = a.offset, as = a.strides[0];
    const out = reuse && reuse !== a && reuse.shape[0] === n ? reuse : empty([n], a.dt), od = out.data;
    for (let k = 0; k < n; k++) {
      const raw = lo + maskedBounded(g, rng);
      const v = raw < 0 ? raw + len : raw;
      if (v < 0 || v >= len) bail("index out of range");
      od[k] = ad[ao + v * as];
    }
    return out;
  },
  random(c: Ctx, rs: any): number {
    return H.gen(c, rs).nextDouble();
  },
  randomArray(c: Ctx, rs: any, n: number): NDArray {
    if (n < 0) bail("negative dimensions");
    const g = H.gen(c, rs);
    const a = empty([n], D.float64), d = a.data;
    for (let k = 0; k < n; k++) d[k] = g.nextDouble();
    return a;
  },
  gather(a: NDArray, idx: NDArray, reuse: NDArray | null = null): NDArray {
    const n = idx.shape[0], len = a.shape[0], ad = a.data, ao = a.offset, as = a.strides[0];
    const kd = idx.data, ko = idx.offset, ks = idx.strides[0];
    const out = reuse && reuse !== a && reuse !== idx && reuse.shape[0] === n ? reuse : empty([n], a.dt), od = out.data;
    for (let k = 0; k < n; k++) {
      const raw = kd[ko + k * ks];
      const v = raw < 0 ? raw + len : raw;
      if (v < 0 || v >= len) bail("index out of range");
      od[k] = ad[ao + v * as];
    }
    return out;
  },
  // np.median of a whole float64 or int64 array: the middle value, or the mean of the two, as lib/numpy's median
  // (its sort and mean); an empty array, a NaN and a zero middle value (its sign is the sort's) are the Python run's
  median(a: NDArray): number {
    const n = a.size;
    if (n === 0) bail("median of an empty array");
    let buf = medBuf;
    if (n > buf.length) {
      buf = new Float64Array(Math.max(n, 2 * buf.length));
      if (buf.length <= 65536) medBuf = buf;
    }
    const d = a.data;
    if (a.shape.length === 1) {
      const o = a.offset, s = a.strides[0];
      for (let k = 0, p = o; k < n; k++, p += s) {
        const v = d[p];
        if (v !== v) bail("NaN in a median");
        buf[k] = v;
      }
    } else {
      let k = 0;
      const [n0, n1] = a.shape, [s0, s1] = a.strides;
      for (let i = 0; i < n0; i++) for (let j = 0, p = a.offset + i * s0; j < n1; j++, p += s1) {
        const v = d[p];
        if (v !== v) bail("NaN in a median");
        buf[k++] = v;
      }
    }
    const h = n >> 1;
    // (the middle order statistics, by selection: the values a sort puts there)
    select(buf, 0, n - 1, h);
    const hi = buf[h];
    if (hi === 0) bail("a zero middle value in a median");
    if (n % 2) return hi;
    let lo = buf[0];
    for (let k = 1; k < h; k++) if (buf[k] > lo) lo = buf[k];
    if (lo === 0) bail("a zero middle value in a median");
    return (lo + hi) / 2;
  },
  // np.sum / np.mean of a contiguous 1-D float64 array: numpy.ts's pairwise sum
  sumF(a: NDArray): number {
    if (a.strides[0] !== 1 && a.shape[0] > 1) bail("a strided sum");
    return NS.pairwise(a.data, a.offset, a.shape[0], 1);
  },
  meanF(a: NDArray): number {
    const n = a.shape[0];
    if (n === 0) bail("mean of an empty array");
    return H.sumF(a) / n;
  },
  sumI(a: NDArray): number {
    const d = a.data, o = a.offset, s = a.strides[0], n = a.shape[0];
    let r = 0;
    for (let k = 0; k < n; k++) {
      r += d[o + k * s];
      if (r > SAFE_INT || r < -SAFE_INT) bail("int64 sum past 2**53");
    }
    return r + 0;
  },
  // the runtime's own operation on the boxed values, its result taken only as the inferred type
  op1(op: string, ta: Ty, a: any, tr: Ty): any {
    return expect(tr, (R as any)[op](box(ta, a)));
  },
  op2(op: string, ta: Ty, a: any, tb: Ty, b: any, tr: Ty): any {
    return expect(tr, (R as any)[op](box(ta, a), box(tb, b)));
  },
  call(f: any, ts: Ty[], args: any[], tr: Ty): any {
    return expect(tr, Obj.callObj(f, args.map((v, k) => box(ts[k], v))));
  },
};

// Hoare's selection: buf[k] becomes the k-th smallest, buf[lo..k-1] <= it (no NaN here)
function select(buf: Float64Array, lo: number, hi: number, k: number): void {
  while (hi > lo) {
    if (hi - lo < 16) {
      for (let i = lo + 1; i <= hi; i++) {
        const v = buf[i];
        let j = i - 1;
        while (j >= lo && buf[j] > v) {
          buf[j + 1] = buf[j];
          j--;
        }
        buf[j + 1] = v;
      }
      return;
    }
    const mid = (lo + hi) >> 1;
    // (median of three as the pivot)
    let a = buf[lo], b = buf[mid], c = buf[hi];
    if (a > b) [a, b] = [b, a];
    if (b > c) [b, c] = [c, b];
    if (a > b) [a, b] = [b, a];
    const p = b;
    let i = lo, j = hi;
    while (i <= j) {
      while (buf[i] < p) i++;
      while (buf[j] > p) j--;
      if (i <= j) {
        const t = buf[i];
        buf[i] = buf[j];
        buf[j] = t;
        i++;
        j--;
      }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else return;
  }
}

// ------------------------------------------------------------------ what a global name or attribute is
interface Known {
  kind: string;
  value: any;
}
let knownTable: Map<any, string> | null = null;
let knownOf = "";
const rangeLikes = new Set<any>();
let npRandomState: any = null;
// (a module the program has imported, or null: compiling never imports one)
function loaded(name: string): any {
  const m = Obj.dictGet(sysModules, name);
  return m === undefined || m === null ? null : m;
}
function known(): Map<any, string> {
  const np = loaded("numpy"), math = loaded("math");
  const of = `${np !== null}|${math !== null}`;
  if (knownTable !== null && knownOf === of) return knownTable;
  const m = new Map<any, string>();
  const B = R.builtins;
  for (const n of ["range", "len", "abs", "min", "max", "int", "float", "bool"]) m.set(B[n], n);
  // (numba's prange, whose call is range's: registered by the numba package)
  for (const r of rangeLikes) m.set(r, "range");
  if (np !== null) try {
    m.set(np, "module:numpy");
    const put = (v: any, k: string) => v !== undefined && m.set(v, k);
    for (const n of ["empty", "zeros", "ones", "median", "mean", "sum", "sqrt", "sort", "copy", "abs", "exp", "log", "sin", "cos", "floor", "ceil", "isnan", "isinf", "isfinite"]) put(readAttr(np, n), "np." + n);
    for (const n of ["float64", "int64", "bool_"]) put(readAttr(np, n), "dtype:" + n);
    const npr = Obj.getattr(np, "random");
    m.set(npr, "module:numpy.random");
    npRandomState = Obj.getattr(npr, "_global");
    for (const n of ["randint", "random", "rand", "random_sample"]) {
      const f = readAttr(npr, n);
      // (the global RandomState's own methods, not something put in their place)
      if (f?.$self === npRandomState) m.set(f, "np.random." + n);
    }
  } catch {
    // (a numpy without them: none of its names is known)
  }
  if (math !== null) {
    m.set(math, "module:math");
    for (const n of ["sqrt", "fabs", "exp", "log", "log2", "log10", "sin", "cos", "tan", "atan", "atan2", "floor", "ceil", "isnan", "isinf", "isfinite", "pow", "hypot", "erf", "lgamma", "gamma"]) {
      const v = readAttr(math, n);
      if (v !== undefined) m.set(v, "math." + n);
    }
  }
  knownTable = m;
  knownOf = of;
  return m;
}
// (dtype arguments: builtins float/int/bool name both a function and a dtype)
const DTYPE_OF: Record<string, string> = { "dtype:float64": "f", "dtype:int64": "i", "dtype:bool_": "b", float: "f", int: "i", bool: "b" };

// A guard: obj[key] is still `value` (by Object.is), checked before each call of the specialised code
// (obj, key, value, whether obj is a function's globals: then a name it lacks is the builtin's)
type Guard = [any, string, any, boolean];
const readAttr = (o: any, k: string): any => {
  try {
    return Obj.getattr(o, k);
  } catch {
    return undefined;
  }
};
// (module and function globals: the namespace object's own property, as compiled code reads them)
function readGlobal(g: any, name: string): any {
  const v = g[name];
  return v === undefined ? R.builtins[name] : v;
}
function guardsHold(gs: Guard[]): boolean {
  for (let k = 0; k < gs.length; k++) {
    const g = gs[k], o = g[0], key = g[1], v = g[2];
    // (the same object where it was: a module's attribute, a global; else by the lookup itself)
    if (o[key] === v) continue;
    if (!Object.is(g[3] ? readGlobal(o, key) : readAttr(o, key), v)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ finding a function's source
const parsedScripts = new WeakMap<object, A.Module | null>();
function functionDef(fn: any): A.Stmt & { k: "FunctionDef" } {
  const g = fn.$globals, line = fn.$line, name = fn.__name__;
  if (name === "<lambda>") unsup("a lambda");
  if (g === undefined || typeof line !== "number") unsup("not a compiled Python function");
  let found: any = null;
  for (const info of scripts.values()) {
    if (info.globals?.deref() !== g && info.filename !== g.__file__) continue;
    let mod = parsedScripts.get(info);
    if (mod === undefined) {
      try {
        mod = parse(info.lines.join("\n"), info.filename, "exec");
      } catch {
        mod = null;
      }
      parsedScripts.set(info, mod);
    }
    if (mod === null) continue;
    for (const st of mod.body) {
      if (st.k === "FunctionDef" && st.name === name && (st.line === line || st.decorators.some((d) => d.line === line))) found = st;
    }
  }
  // (the last script that defines it there: a cell run again)
  if (found === null) unsup("its source is not found at module level (a nested function, a method, or code not from a file or cell)");
  return found;
}

// ------------------------------------------------------------------ the compiler
interface Spec {
  ok: boolean;
  reason: string;
  types: Ty[];
  ret: Ty;
  run: any;
  guards: Guard[];
  deps: Disp[];
}
interface Disp {
  py: any;
  name: string;
  specs: Map<string, Spec>;
  last: Spec | null;
  def: (A.Stmt & { k: "FunctionDef" }) | null;
  defErr: string | null;
  jit: number;
  python: number;
  deopts: number;
  deoptWhy: Map<string, number>;
}
const dispatchers: Disp[] = [];
const compiling: Set<string> = new Set();
let dispIds = new WeakMap<Disp, number>();
const dispId = (d: Disp) => {
  let k = dispIds.get(d);
  if (k === undefined) dispIds.set(d, (k = dispatchers.indexOf(d)));
  return k;
};

const BIN: Record<string, string> = { "+": "add", "-": "sub", "*": "mul", "/": "truediv", "//": "floordiv", "%": "mod", "**": "pow", "<<": "lshift", ">>": "rshift", "&": "and", "|": "or", "^": "xor" };
const CMP: Record<string, string> = { "<": "lt", "<=": "le", ">": "gt", ">=": "ge", "==": "eq", "!=": "ne" };
const SIMPLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

interface Ex {
  c: string; // JavaScript
  t: Ty;
  k?: string; // a union's type tag, JavaScript read right after c is evaluated
}
const kOf = (x: Ex): string => x.k ?? JSON.stringify(x.t);

class FnCompiler {
  env = new Map<string, Set<Ty>>();
  types = new Map<string, Ty>();
  locals = new Set<string>();
  params: string[];
  infer = true;
  changed = false;
  guards: Guard[] = [];
  guardKeys = new Set<string>();
  consts: any[] = [];
  callees: any[] = [];
  deps: Disp[] = [];
  tmp = 0;
  tmps: string[] = [];
  rets = new Set<Ty>();
  fresh = new Map<string, boolean>();
  assigned = new Set<string>(); // (definitely assigned at the statement being emitted)
  globalLoads = new Map<string, string>();
  retT: Ty = "N";
  scratchVars = new Set<string>();
  scratchSite: string | null = null; // (the reusable buffer's variable for the gather being assigned)

  constructor(public disp: Disp, public def: A.Stmt & { k: "FunctionDef" }, public argTypes: Ty[]) {
    const a = def.args;
    if (a.vararg !== null || a.kwarg !== null || a.kwonly.length) unsup("*args, **kwargs or keyword-only parameters");
    this.params = a.args.map((p) => p.name);
    if (this.params.length !== argTypes.length) unsup("a call with fewer arguments than parameters");
    for (const p of this.params) if (!SIMPLE_NAME.test(p)) unsup(`the parameter name ${p}`);
    this.params.forEach((p, k) => {
      this.env.set(p, new Set([argTypes[k]]));
      this.locals.add(p);
      this.fresh.set(p, false);
    });
    this.collectLocals(def.body);
    this.scratchVars = noEscape(def.body, this.locals, new Set(this.params));
  }

  collectLocals(body: A.Stmt[]): void {
    const target = (e: A.Expr) => {
      if (e.k === "Name") {
        if (!SIMPLE_NAME.test(e.id)) unsup(`the name ${e.id}`);
        this.locals.add(e.id);
      } else if (e.k === "Tuple") e.elts.forEach(target);
    };
    for (const st of body) {
      switch (st.k) {
        case "Assign":
          st.targets.forEach(target);
          break;
        case "AugAssign":
        case "AnnAssign":
          target(st.target);
          break;
        case "For":
          target(st.target);
          this.collectLocals(st.body);
          this.collectLocals(st.orelse);
          break;
        case "While":
        case "If":
          this.collectLocals(st.body);
          this.collectLocals(st.orelse);
          break;
        case "Global":
        case "Nonlocal":
          unsup("global or nonlocal statements");
          break;
        case "FunctionDef":
        case "ClassDef":
          unsup("a nested def or class");
          break;
      }
    }
  }

  // ---- types of locals
  local(name: string): Ty {
    if (this.infer) {
      const s = this.env.get(name);
      if (s === undefined || s.size === 0) throw UNKNOWN;
      return mkType(s);
    }
    return this.types.get(name)!;
  }
  bind(name: string, t: Ty): void {
    let s = this.env.get(name);
    if (s === undefined) this.env.set(name, (s = new Set()));
    for (const m of members(t)) {
      if (s.has(m)) continue;
      s.add(m);
      this.changed = true;
      mkType(s);
    }
  }
  t(): string {
    const n = "$t" + this.tmp++;
    this.tmps.push(n);
    return n;
  }
  constant(v: any): string {
    let k = this.consts.indexOf(v);
    if (k < 0) k = this.consts.push(v) - 1;
    return `K[${k}]`;
  }
  guard(obj: any, key: string, value: any, global = false): void {
    const id = `${this.constant(obj)}|${key}`;
    if (this.guardKeys.has(id)) return;
    this.guardKeys.add(id);
    this.guards.push([obj, key, value, global]);
  }

  // ---- what a non-local name or attribute chain refers to (resolved now, guarded at each call)
  resolve(e: A.Expr): Known | null {
    if (e.k === "Name") {
      if (this.locals.has(e.id)) return null;
      const g = this.disp.py.$globals;
      const v = readGlobal(g, e.id);
      if (v === undefined) unsup(`the name ${e.id} is not defined`);
      const k = this.classify(v);
      // (a global number is read at each call, its type checked then: H.unboxGlobal)
      if (k.kind !== "const") this.guard(g, e.id, v, true);
      return k;
    }
    if (e.k === "Attribute") {
      const base = this.resolve(e.value);
      if (base === null) return null;
      if (!base.kind.startsWith("module:")) unsup(`the attribute ${e.attr} of ${base.kind}`);
      const v = readAttr(base.value, e.attr);
      if (v === undefined) unsup(`${base.kind.slice(7)}.${e.attr} is not defined`);
      this.guard(base.value, e.attr, v);
      return this.classify(v);
    }
    return null;
  }
  classify(v: any): Known {
    const k = known().get(v);
    if (k !== undefined) return { kind: k, value: v };
    if (typeof v === "function" && v.$njit !== undefined) return { kind: "njit", value: v };
    const t = argType(v);
    if (t !== null && isScalar(t)) return { kind: "const", value: v };
    if (v !== null && typeof v === "object" && Obj.typeName(v) === "module") return { kind: "module:" + String(v.__name__), value: v };
    return { kind: "other:" + Obj.typeName(v), value: v };
  }

  // ---- expressions
  num(x: Ex): string {
    return isBoolT(x.t) || x.t === "UBb" ? `(+${x.c})` : x.c;
  }
  truth(x: Ex): string {
    if (isBoolT(x.t) || x.t === "UBb") return x.c;
    if (isScalar(x.t) || isUnion(x.t)) return `(${x.c} !== 0)`;
    return unsup(`the truth value of ${tyName(x.t)}`);
  }
  readName(name: string): Ex {
    const t = this.local(name);
    const v = name + "$";
    const k = isUnion(t) ? `${name}$k` : undefined;
    if (this.infer || this.assigned.has(name)) return { c: v, t, k };
    return { c: `(${v} === undefined ? H.bail("unbound local") : ${v})`, t, k };
  }

  expr(e: A.Expr): Ex {
    switch (e.k) {
      case "Const": {
        const v = e.value;
        if (v.t === "int") {
          if (v.v > BigInt(SAFE_INT) || v.v < -BigInt(SAFE_INT)) unsup("an int constant past 2**53");
          return { c: `${Number(v.v)}`, t: "i" };
        }
        if (v.t === "float") return { c: numLit(v.v), t: "f" };
        if (v.t === "bool") return { c: String(v.v), t: "b" };
        if (v.t === "None") return { c: "undefined", t: "N" };
        return unsup(`a ${v.t} constant`);
      }
      case "Name": {
        if (this.locals.has(e.id)) return this.readName(e.id);
        const r = this.resolve(e)!;
        if (r.kind === "const") return this.globalConst(e.id, r.value);
        return unsup(`the global ${e.id} (${r.kind}) as a value`);
      }
      case "Attribute":
        return this.attribute(e);
      case "BinOp":
        return this.binop(e.op, this.expr(e.left), this.expr(e.right));
      case "UnaryOp": {
        const x = this.expr(e.operand);
        if (e.op === "not") return { c: `!${this.truth(x)}`, t: "b" };
        if (isUnion(x.t) && x.t !== "UBb" && (e.op === "-" || e.op === "+")) {
          if (e.op === "+") return x;
          const tv = this.t(), tk = this.t();
          return { c: `(${tv} = ${x.c}, ${tk} = ${kOf(x)}, H.neg(${tv}, ${tk}))`, t: x.t, k: tk };
        }
        if (!isScalar(x.t)) {
          if (isArr(x.t) && e.op === "-" && x.t[1] !== "b") return { c: `H.op1("neg", "${x.t}", ${x.c}, "${x.t}")`, t: x.t };
          return unsup(`unary ${e.op} of ${tyName(x.t)}`);
        }
        if (e.op === "+") return { c: this.num(x), t: x.t === "b" ? "i" : x.t === "B" ? unsup("+ of np.bool_") : x.t };
        if (e.op === "-") {
          if (x.t === "B") return unsup("- of np.bool_");
          const t = x.t === "b" ? "i" : x.t;
          return { c: t === "i" || t === "I" ? `(0 - ${this.num(x)})` : `(-(${x.c}))`, t };
        }
        return unsup(`the operator ${e.op}`);
      }
      case "BoolOp": {
        const xs = e.values.map((v) => this.expr(v));
        const t = xs[0].t;
        if (xs.some((x) => x.t !== t)) unsup(`${e.op} of values of different types`);
        // (Python's: the first falsy operand (and) or truthy one (or), else the last)
        let c = xs[xs.length - 1].c;
        for (let k = xs.length - 2; k >= 0; k--) {
          const tv = this.t();
          const test = this.truth({ c: `(${tv} = ${xs[k].c})`, t });
          c = e.op === "and" ? `(${test} ? ${c} : ${tv})` : `(${test} ? ${tv} : ${c})`;
        }
        return { c, t };
      }
      case "Compare":
        return this.compare(e);
      case "IfExp": {
        const test = this.test(e.test), a = this.expr(e.body), b = this.expr(e.orelse);
        if (a.t === b.t && !isUnion(a.t)) return { c: `(${test} ? ${a.c} : ${b.c})`, t: a.t };
        if (![a, b].every((x) => isScalar(x.t) || isUnion(x.t))) unsup("a conditional expression with branches of different types");
        const t = mkType([a.t, b.t]), tv = this.t(), tk = this.t();
        return { c: `(${test} ? (${tv} = ${a.c}, ${tk} = ${kOf(a)}) : (${tv} = ${b.c}, ${tk} = ${kOf(b)}), ${tv})`, t, k: tk };
      }
      case "Call":
        return this.call(e);
      case "Subscript":
        return this.subscript(e);
      case "Tuple": {
        const xs = e.elts.map((v) => this.expr(v));
        if (xs.some((x) => isTup(x.t))) unsup("a nested tuple");
        return { c: `[${xs.map((x) => x.c).join(", ")}]`, t: `T(${xs.map((x) => x.t).join(",")})` };
      }
    }
    return unsup(`the expression ${e.k}`);
  }
  // (a test whose types aren't known yet, during inference: the bodies are still walked)
  inferTest(e: A.Expr): string {
    try {
      return this.test(e);
    } catch (x) {
      if (x !== UNKNOWN || !this.infer) throw x;
      return "true";
    }
  }
  test(e: A.Expr): string {
    if (e.k === "BoolOp") {
      const parts = e.values.map((v) => this.test(v));
      return `(${parts.join(e.op === "and" ? " && " : " || ")})`;
    }
    if (e.k === "UnaryOp" && e.op === "not") return `!${this.test(e.operand)}`;
    return this.truth(this.expr(e));
  }
  globalConst(name: string, v: any): Ex {
    const t = argType(v)!;
    let jsName = this.globalLoads.get(name);
    if (jsName === undefined) {
      jsName = `$g${this.globalLoads.size}`;
      this.globalLoads.set(name, jsName);
    }
    return { c: jsName, t };
  }

  attribute(e: A.Expr & { k: "Attribute" }): Ex {
    if (e.value.k === "Name" && this.locals.has(e.value.id)) {
      const x = this.readName(e.value.id);
      if (!isArr(x.t)) return unsup(`the attribute ${e.attr} of ${tyName(x.t)}`);
      const v = this.arrayName(e.value).v;
      if (e.attr === "size") return { c: x.t[2] === "1" ? `${v}$n0` : `(${v}$n0 * ${v}$n1)`, t: "i" };
      if (e.attr === "ndim") return { c: x.t[2], t: "i" };
      if (e.attr === "shape") return x.t[2] === "1" ? { c: `[${v}$n0]`, t: "T(i)" } : { c: `[${v}$n0, ${v}$n1]`, t: "T(i,i)" };
      return unsup(`the array attribute ${e.attr}`);
    }
    const r = this.resolve(e);
    if (r === null) return unsup("an attribute of an expression");
    if (r.kind === "const") {
      const t = argType(r.value)!;
      return { c: t === "f" ? numLit(unbox("f", r.value)) : t === "i" || t === "b" ? String(r.value) : unsup("a NumPy scalar constant"), t };
    }
    return unsup(`${r.kind} as a value`);
  }

  binop(op: string, a: Ex, b: Ex): Ex {
    if (isArr(a.t) || isArr(b.t)) return this.arrayOp(BIN[op], a, b, op === "/" ? "f" : null);
    if (isUnion(a.t) || isUnion(b.t)) return this.dynBinop(op, a, b);
    if (!isScalar(a.t) || !isScalar(b.t)) return unsup(`${op} of ${tyName(a.t)} and ${tyName(b.t)}`);
    const np = isNp(a.t) || isNp(b.t);
    const ts = a.t + b.t;
    if (np && (ts.includes("b") || ts.includes("B"))) return unsup(`${op} of ${tyName(a.t)} and ${tyName(b.t)}`);
    const x = this.num(a), y = this.num(b);
    // (the result's type: NumPy 2's with Python scalars weak)
    const rt: Ty = np ? (ts.includes("F") || ts.includes("f") ? "F" : "I") : ts.includes("f") ? "f" : "i";
    switch (op) {
      case "+":
      case "-":
      case "*": {
        const js = op;
        if (rt === "i" || rt === "I") return { c: `H.${{ "+": "ia", "-": "is", "*": "im" }[op]}(${x}, ${y})`, t: rt };
        if (rt === "F") return { c: `H.F(${x} ${js} ${y})`, t: "F" };
        return { c: `(${x} ${js} ${y})`, t: "f" };
      }
      case "/":
        if (np) return { c: `H.Fdiv(${x}, ${y})`, t: "F" };
        return { c: `H.fdiv(${x}, ${y})`, t: "f" };
      case "//":
      case "%":
        if (rt === "i") return { c: `H.${op === "//" ? "ifd" : "imod"}(${x}, ${y})`, t: "i" };
        return this.generic(BIN[op], a, b, rt);
      case "**":
        if (rt === "i") {
          if (b.c.match(/^\d+$/) === null) return unsup("int ** a non-constant or negative exponent");
          return this.generic("pow", a, b, "i");
        }
        return this.generic("pow", a, b, rt === "I" ? unsup("np.int64 ** ") : rt);
      case "<<":
      case ">>":
      case "&":
      case "|":
      case "^":
        if (rt === "i" && !ts.includes("b")) return this.generic(BIN[op], a, b, "i");
        return unsup(`${op} of ${tyName(a.t)} and ${tyName(b.t)}`);
    }
    return unsup(`the operator ${op}`);
  }
  // a op b with a union operand: each pair of member types must be supported; the value by H.dop, at run time
  dynBinop(op: string, a: Ex, b: Ex): Ex {
    if (![a, b].every((x) => isScalar(x.t) || isUnion(x.t))) unsup(`${op} of ${tyName(a.t)} and ${tyName(b.t)}`);
    if (BIN[op] === undefined) unsup(`the operator ${op}`);
    const rts: Ty[] = [];
    for (const x of members(a.t)) for (const y of members(b.t)) {
      const r = resultType(op, x, y);
      if (op === "**" && r === "i") unsup("int ** int of a variable that is not always an int");
      rts.push(r);
    }
    const t = mkType(rts);
    const ta = this.t(), tka = this.t(), tb = this.t(), tkb = this.t();
    const c = `(${ta} = ${a.c}, ${tka} = ${kOf(a)}, ${tb} = ${b.c}, ${tkb} = ${kOf(b)}, H.dop(${JSON.stringify(op)}, ${ta}, ${tka}, ${tb}, ${tkb}))`;
    return isUnion(t) ? { c, t, k: "H.k" } : { c, t };
  }
  generic(op: string, a: Ex, b: Ex, rt: Ty): Ex {
    return { c: `H.op2("${op}", "${a.t}", ${a.c}, "${b.t}", ${b.c}, "${rt}")`, t: rt };
  }
  // Array arithmetic and comparisons: the runtime's own (a new array), taken only as the type NumPy's rules give
  arrayOp(op: string, a: Ex, b: Ex, forceDt: string | null): Ex {
    for (const x of [a, b]) if (!isArr(x.t) && !isScalar(x.t)) unsup(`array arithmetic with ${tyName(x.t)}`);
    const dts = [a, b].map((x) => (isArr(x.t) ? x.t[1] : x.t === "f" || x.t === "F" ? "f" : x.t === "i" || x.t === "I" ? "i" : "b"));
    const nd = Math.max(...[a, b].map((x) => (isArr(x.t) ? +x.t[2] : 0)));
    let dt: string;
    if (["lt", "le", "gt", "ge", "eq", "ne"].includes(op)) dt = "b";
    else if (forceDt !== null) dt = forceDt;
    else if (dts.includes("f")) dt = "f";
    else if (dts.includes("i")) dt = "i";
    else return unsup("arithmetic of bool arrays");
    if (op === "floordiv" || op === "mod" || op === "pow") {
      if (dt !== "f") unsup(`${op} of integer arrays`);
    }
    return this.generic(op, a, b, arrT(dt, nd));
  }

  compare(e: A.Expr & { k: "Compare" }): Ex {
    const parts: string[] = [];
    let left = this.expr(e.left);
    let np = false;
    for (let k = 0; k < e.ops.length; k++) {
      const op = e.ops[k];
      if (CMP[op] === undefined) unsup(`the comparison ${op}`);
      let right = this.expr(e.comparators[k]);
      if (isArr(left.t) || isArr(right.t)) {
        if (e.ops.length > 1) unsup("a chained comparison of arrays");
        return this.arrayOp(CMP[op], left, right, null);
      }
      if (isUnion(left.t) || isUnion(right.t)) {
        if (e.ops.length > 1) unsup("a chained comparison of a variable of several types");
        if (![left, right].every((x) => isScalar(x.t) || isUnion(x.t))) unsup(`${op} of ${tyName(left.t)} and ${tyName(right.t)}`);
        const rts = members(left.t).flatMap((x) => members(right.t).map((y) => (isNp(x) || isNp(y) ? "B" : "b")));
        const t = mkType(rts);
        const ta = this.t(), tka = this.t(), tb = this.t(), tkb = this.t();
        const c = `(${ta} = ${left.c}, ${tka} = ${kOf(left)}, ${tb} = ${right.c}, ${tkb} = ${kOf(right)}, (+${ta}) ${jsCmp(op)} (+${tb}))`;
        return isUnion(t) ? { c, t, k: `H.ck(${tka}, ${tkb})` } : { c, t };
      }
      if (!isScalar(left.t) || !isScalar(right.t)) unsup(`${op} of ${tyName(left.t)} and ${tyName(right.t)}`);
      np ||= isNp(left.t) || isNp(right.t);
      // (a middle operand evaluated once)
      if (k < e.ops.length - 1) {
        const tv = this.t();
        right = { c: `(${tv} = ${right.c})`, t: right.t };
        parts.push(`(${this.num(left)} ${jsCmp(op)} ${this.num(right)})`);
        left = { c: tv, t: right.t };
      } else parts.push(`(${this.num(left)} ${jsCmp(op)} ${this.num(right)})`);
    }
    return { c: parts.length === 1 ? parts[0] : `(${parts.join(" && ")})`, t: np ? "B" : "b" };
  }

  arrayName(e: A.Expr): { v: string; t: Ty } {
    if (e.k !== "Name" || !this.locals.has(e.id)) return unsup("indexing an expression that is not a local array");
    const x = this.readName(e.id);
    if (!isArr(x.t)) unsup(`indexing ${tyName(x.t)}`);
    if (!this.infer && !this.assigned.has(e.id)) unsup(`the array ${e.id} may be unbound where it is used`);
    return { v: e.id, t: x.t };
  }
  intIndex(e: A.Expr): string {
    const i = this.expr(e);
    if (i.t !== "i" && i.t !== "I") unsup(`an index of type ${tyName(i.t)}`);
    return i.c;
  }
  // the element offset of a[i] or a[i, j]
  offset(v: string, nd: string, idx: A.Expr): string {
    if (nd === "1") {
      if (idx.k === "Tuple" || idx.k === "Slice") unsup("a slice or tuple index of a 1-d array");
      return `${v}$o + H.ix(${this.intIndex(idx)}, ${v}$n0) * ${v}$s0`;
    }
    if (idx.k !== "Tuple" || idx.elts.length !== 2 || idx.elts.some((x) => x.k === "Slice")) unsup("indexing a 2-d array other than a[i, j]");
    const [i, j] = (idx as any).elts as A.Expr[];
    return `${v}$o + H.ix(${this.intIndex(i)}, ${v}$n0) * ${v}$s0 + H.ix(${this.intIndex(j)}, ${v}$n1) * ${v}$s1`;
  }
  subscript(e: A.Expr & { k: "Subscript" }): Ex {
    // x.shape[k]
    if (e.value.k === "Attribute" && e.value.attr === "shape" && e.value.value.k === "Name" && this.locals.has(e.value.value.id)) {
      const a = this.arrayName(e.value.value);
      const nd = +a.t[2];
      if (e.index.k !== "Const" || e.index.value.t !== "int") return unsup("shape indexed by a non-constant");
      let k = Number(e.index.value.v);
      if (k < 0) k += nd;
      if (k < 0 || k >= nd) return unsup("shape index out of range");
      return { c: `${a.v}$n${k}`, t: "i" };
    }
    const a = this.arrayName(e.value);
    // a[idx] with an int array: a gather; a[np.random.randint(lo, hi, n)] draws and gathers at once
    if (a.t[2] === "1" && e.index.k !== "Tuple" && e.index.k !== "Slice") {
      const fused = this.randintCall(e.index);
      const site = this.scratchSite;
      this.scratchSite = null;
      const reuse = site === null ? "" : `, ${site}`;
      if (fused !== null) return { c: `H.gatherRand($c, ${fused.rs}, ${a.v}$, ${fused.lo}, ${fused.hi}, ${fused.n}${reuse})`, t: a.t };
      const i = this.expr(e.index);
      if (isArr(i.t)) {
        if (i.t !== "Ai1") unsup(`indexing with ${tyName(i.t)}`);
        return { c: `H.gather(${a.v}$, ${i.c}${reuse})`, t: a.t };
      }
      if (i.t !== "i" && i.t !== "I") unsup(`an index of type ${tyName(i.t)}`);
      return this.load(a, `${a.v}$o + H.ix(${i.c}, ${a.v}$n0) * ${a.v}$s0`);
    }
    return this.load(a, this.offset(a.v, a.t[2], e.index));
  }
  load(a: { v: string; t: Ty }, off: string): Ex {
    const r = `${a.v}$d[${off}]`;
    switch (a.t[1]) {
      case "f":
        return { c: r, t: "F" };
      case "i":
        return { c: `H.safe(${r})`, t: "I" };
      default:
        return { c: `(${r} !== 0)`, t: "B" };
    }
  }
  // a value converted for a store into an array of dtype dt
  storeValue(dt: string, x: Ex): string {
    if (isUnion(x.t)) {
      if (dt === "i" && members(x.t).some((m) => m === "f" || m === "F")) unsup("storing a value that may be a float into an int64 array");
      return dt === "b" ? (x.t === "UBb" ? `(${x.c} ? 1 : 0)` : `(${x.c} !== 0 ? 1 : 0)`) : this.num(x);
    }
    if (!isScalar(x.t)) unsup(`storing ${tyName(x.t)} into an array element`);
    if (dt === "f") return this.num(x);
    if (dt === "i") {
      if (x.t === "f" || x.t === "F") unsup("storing a float into an int64 array");
      return this.num(x);
    }
    return isBoolT(x.t) ? `(${x.c} ? 1 : 0)` : `(${x.c} !== 0 ? 1 : 0)`;
  }

  // a call np.random.randint(lo, hi, n) (or size=n), its parts; null for anything else
  randintCall(e: A.Expr): { rs: string; lo: string; hi: string; n: string } | null {
    if (e.k !== "Call") return null;
    const r = this.resolve(e.func);
    if (r === null || r.kind !== "np.random.randint") return null;
    const p = this.randintArgs(e);
    if (p.n === null) return null;
    return { rs: this.constant(npRandomState), lo: p.lo, hi: p.hi, n: p.n };
  }
  randintArgs(e: A.Expr & { k: "Call" }): { lo: string; hi: string; n: string | null } {
    const kw = new Map(e.keywords.map((k) => [k.arg, k.value]));
    for (const k of kw.keys()) if (k !== "size" && k !== "high" && k !== "low") unsup(`randint's ${k}=`);
    const pos = [...e.args];
    const low = pos[0] ?? kw.get("low"), high = pos[1] ?? kw.get("high"), size = pos[2] ?? kw.get("size");
    if (pos.length > 3 || low === undefined) unsup("randint's arguments");
    const int = (x: A.Expr) => {
      const v = this.expr(x);
      if (v.t !== "i") unsup(`randint with an argument of type ${tyName(v.t)}`);
      return v.c;
    };
    const lo = high === undefined ? "0" : int(low), hi = high === undefined ? int(low) : int(high);
    return { lo, hi, n: size === undefined ? null : int(size) };
  }

  call(e: A.Expr & { k: "Call" }): Ex {
    // methods of a local array
    if (e.func.k === "Attribute" && e.func.value.k === "Name" && this.locals.has(e.func.value.id)) {
      const a = this.arrayName(e.func.value);
      if (e.args.length || e.keywords.length) unsup(`arguments to the method ${e.func.attr}`);
      return this.arrayFn(e.func.attr, { c: `${a.v}$`, t: a.t });
    }
    const r = this.resolve(e.func);
    if (r === null) return unsup("calling an expression");
    const nokw = () => e.keywords.length === 0 || unsup(`keyword arguments to ${r.kind}`);
    if (!["len", "np.median", "np.mean", "np.sum"].includes(r.kind) && e.args.some((x) => x.k === "Name" && this.scratchVars.has(x.id))) unsup("internal: a reused array passed on");
    const args = () => e.args.map((x) => this.expr(x));
    if (r.kind === "njit") {
      nokw();
      return this.callJit(r.value, args());
    }
    switch (r.kind) {
      case "len": {
        nokw();
        const [x] = args();
        if (e.args.length !== 1 || !isArr(x.t)) unsup("len of something not an array");
        return { c: `${x.c}.shape[0]`, t: "i" };
      }
      case "abs": {
        nokw();
        const [x] = args();
        if (!isNumT(x.t) || e.args.length !== 1) unsup("abs of " + tyName(x.t));
        // (+ 0: an int's -0 is 0; abs never gives a float -0.0)
        if (isUnion(x.t)) {
          const tv = this.t();
          return { c: `(${tv} = Math.abs(${x.c}) + 0)`, t: x.t, k: x.k };
        }
        return { c: `(Math.abs(${x.c}) + 0)`, t: x.t };
      }
      case "min":
      case "max": {
        nokw();
        const xs = args();
        if (xs.length < 2) unsup(`${r.kind} of one argument`);
        if (xs.some((x) => x.t !== xs[0].t || !isScalar(x.t))) unsup(`${r.kind} of values of different types`);
        let c = xs[0].c;
        for (let k = 1; k < xs.length; k++) c = `H.${r.kind}(${c}, ${xs[k].c})`;
        return { c, t: xs[0].t };
      }
      case "int":
      case "float":
      case "bool": {
        nokw();
        const xs = args();
        if (xs.length !== 1 || !(isScalar(xs[0].t) || isUnion(xs[0].t))) unsup(`${r.kind}() of that`);
        const x = xs[0];
        if (r.kind === "bool") return { c: this.truth(x), t: "b" };
        if (r.kind === "float") return { c: this.num(x), t: "f" };
        return { c: x.t === "f" || x.t === "F" || isUnion(x.t) ? `H.trunc(${x.c})` : this.num(x), t: "i" };
      }
      case "np.empty":
      case "np.zeros":
      case "np.ones": {
        const kw = new Map(e.keywords.map((k) => [k.arg, k.value]));
        for (const k of kw.keys()) if (k !== "dtype") unsup(`${r.kind}'s ${k}=`);
        const dtE = e.args[1] ?? kw.get("dtype");
        if (e.args.length > 2 || e.args.length === 0) unsup(`${r.kind}'s arguments`);
        let dt = "f";
        if (dtE !== undefined) {
          const d = this.resolve(dtE);
          dt = (d && DTYPE_OF[d.kind]) ?? unsup(`${r.kind} with that dtype`);
        }
        const sh = e.args[0];
        let dims: string[];
        if (sh.k === "Tuple") dims = sh.elts.map((x) => this.intOf(x));
        else {
          const s = this.expr(sh);
          if (s.t === "i") dims = [s.c];
          else if (s.t === "T(i)" || s.t === "T(i,i)") dims = tupEls(s.t).map((_, k) => `${s.c}[${k}]`);
          else return unsup(`${r.kind} of a shape of type ${tyName(s.t)}`);
        }
        if (dims.length < 1 || dims.length > 2) unsup(`${r.kind} of ${dims.length} dimensions`);
        return { c: `H.alloc("${dt}", [${dims.join(", ")}], ${r.kind === "np.ones"})`, t: arrT(dt, dims.length) };
      }
      case "np.median":
      case "np.mean":
      case "np.sum":
      case "np.sort":
      case "np.copy": {
        nokw();
        const xs = args();
        if (xs.length !== 1 || !isArr(xs[0].t)) unsup(`${r.kind} of that`);
        return this.arrayFn(r.kind.slice(3), xs[0]);
      }
      case "np.sqrt": {
        nokw();
        const xs = args();
        if (xs.length !== 1) unsup("np.sqrt's arguments");
        if (isArr(xs[0].t)) return this.callGeneric(r.value, xs, arrT("f", +xs[0].t[2]));
        if (!isNumT(xs[0].t)) unsup("np.sqrt of " + tyName(xs[0].t));
        return { c: `H.sqrt(${xs[0].c})`, t: "F" };
      }
      case "math.sqrt": {
        nokw();
        const xs = args();
        if (xs.length !== 1 || !isNumT(xs[0].t)) unsup("math.sqrt of that");
        return { c: `H.sqrt(${xs[0].c})`, t: "f" };
      }
      case "math.fabs": {
        nokw();
        const xs = args();
        if (xs.length !== 1 || !isNumT(xs[0].t)) unsup("math.fabs of that");
        return { c: `Math.abs(${xs[0].c})`, t: "f" };
      }
      case "np.random.randint": {
        const p = this.randintArgs(e);
        const rs = this.constant(npRandomState);
        if (p.n === null) return { c: `H.randint1($c, ${rs}, ${p.lo}, ${p.hi})`, t: "i" };
        return { c: `H.randint($c, ${rs}, ${p.lo}, ${p.hi}, ${p.n})`, t: "Ai1" };
      }
      case "np.random.random":
      case "np.random.random_sample":
      case "np.random.rand": {
        const rs = this.constant(npRandomState);
        const kw = new Map(e.keywords.map((k) => [k.arg, k.value]));
        for (const k of kw.keys()) if (k !== "size" || r.kind === "np.random.rand") unsup(`${r.kind}'s ${k}=`);
        const sz = e.args[0] ?? kw.get("size");
        if (e.args.length > 1) unsup(`${r.kind}'s arguments`);
        if (sz === undefined) return { c: `H.random($c, ${rs})`, t: "f" };
        return { c: `H.randomArray($c, ${rs}, ${this.intOf(sz)})`, t: "Af1" };
      }
    }
    // the rest of math and NumPy's scalar functions: called as they are, their result's type checked
    if (r.kind.startsWith("math.") || r.kind.startsWith("np.")) {
      nokw();
      const xs = args();
      if (xs.some((x) => !isScalar(x.t))) unsup(`${r.kind} of ${xs.map((x) => tyName(x.t)).join(", ")}`);
      const name = r.kind.slice(r.kind.indexOf(".") + 1);
      let rt: Ty;
      if (["isnan", "isinf", "isfinite"].includes(name)) rt = r.kind.startsWith("np.") ? "B" : "b";
      else if (r.kind.startsWith("math.")) rt = ["floor", "ceil"].includes(name) ? "i" : "f";
      else rt = "F";
      return this.callGeneric(r.value, xs, rt);
    }
    const shown = e.func.k === "Name" ? e.func.id : e.func.k === "Attribute" ? `.${e.func.attr}` : "it";
    return unsup(`calling ${shown} (${r.kind.replace(/^other:/, "an object of type ")})`);
  }
  intOf(x: A.Expr): string {
    const v = this.expr(x);
    if (v.t !== "i") unsup(`a size of type ${tyName(v.t)}`);
    return v.c;
  }
  callGeneric(f: any, xs: Ex[], rt: Ty): Ex {
    if (xs.some((x) => isUnion(x.t))) {
      const pre: string[] = [], vs: string[] = [], ks: string[] = [];
      for (const x of xs) {
        const tv = this.t(), tk = this.t();
        pre.push(`${tv} = ${x.c}`, `${tk} = ${kOf(x)}`);
        vs.push(tv);
        ks.push(tk);
      }
      return { c: `(${pre.join(", ")}, H.call(${this.constant(f)}, [${ks.join(", ")}], [${vs.join(", ")}], "${rt}"))`, t: rt };
    }
    return { c: `H.call(${this.constant(f)}, [${xs.map((x) => `"${x.t}"`).join(", ")}], [${xs.map((x) => x.c).join(", ")}], "${rt}")`, t: rt };
  }
  arrayFn(name: string, x: Ex): Ex {
    const dt = x.t[1], nd = x.t[2];
    switch (name) {
      case "copy":
        return { c: `H.copy(${x.c})`, t: x.t };
      case "median":
        if (dt === "b") unsup("the median of a bool array");
        return { c: `H.median(${x.c})`, t: "F" };
      // (a 1-d float64 array's at once, in numpy.ts's pairwise order; any other the runtime's own np.sum or np.mean,
      // its result's type checked)
      case "sum":
        if (nd === "1" && dt === "f") return { c: `H.sumF(${x.c})`, t: "F" };
        if (nd === "1") return { c: `H.sumI(${x.c})`, t: "I" };
        return this.callGeneric(readAttr(loaded("numpy"), "sum"), [x], dt === "f" ? "F" : "I");
      case "mean":
        if (nd === "1" && dt === "f") return { c: `H.meanF(${x.c})`, t: "F" };
        return this.callGeneric(readAttr(loaded("numpy"), "mean"), [x], "F");
      case "sort":
        if (nd !== "1") unsup("np.sort of a 2-d array");
        return this.callGeneric(readAttr(loaded("numpy"), "sort"), [x], x.t);
    }
    return unsup(`the array method ${name}`);
  }
  callJit(f: any, xs: Ex[]): Ex {
    const d: Disp = f.$njit;
    if (xs.some((x) => isUnion(x.t))) unsup(`a call of ${d.name} with an argument of several types`);
    const spec = specFor(d, xs.map((x) => x.t));
    if (!spec.ok) unsup(`it calls ${d.name}, unsupported for (${xs.map((x) => tyName(x.t)).join(", ")}): ${spec.reason}`);
    let k = this.callees.indexOf(spec);
    if (k < 0) {
      k = this.callees.push(spec) - 1;
      this.deps.push(d);
      for (const g of spec.guards) this.guards.push(g);
    }
    const c = `C[${k}].run($c${xs.map((x) => `, ${x.c}`).join("")})`;
    // (a callee whose returns differ in type leaves the type in $c.rk)
    return isUnion(spec.ret) ? { c, t: spec.ret, k: "$c.rk" } : { c, t: spec.ret };
  }

  // ---- statements
  block(body: A.Stmt[], out: string[]): void {
    for (const st of body) this.stmt(st, out);
  }
  assignName(name: string, x: Ex, out: string[]): void {
    if (this.infer) this.bind(name, x.t);
    const t = this.infer ? this.local(name) : this.types.get(name)!;
    if (t !== x.t && !(isUnion(t) && members(x.t).every((m) => members(t).includes(m)))) unsup(`the variable ${name}: ${tyName(t)} and ${tyName(x.t)}`);
    if (isArr(x.t)) {
      out.push(`${name}$ = ${x.c};`);
      this.refresh(name, x.t, out);
    } else if (isUnion(t)) out.push(`${name}$ = ${x.c}; ${name}$k = ${kOf(x)};`);
    else out.push(`${name}$ = ${x.c};`);
    this.assigned.add(name);
  }
  refresh(name: string, t: Ty, out: string[]): void {
    out.push(`${name}$d = ${name}$.data; ${name}$o = ${name}$.offset; ${name}$s0 = ${name}$.strides[0]; ${name}$n0 = ${name}$.shape[0];`);
    if (t[2] === "2") out.push(`${name}$s1 = ${name}$.strides[1]; ${name}$n1 = ${name}$.shape[1];`);
  }
  // (an array made here, or one the caller can see: a store into it is logged)
  isFresh(e: A.Expr): boolean {
    // (a gather a[idx] copies)
    if (e.k === "Subscript") return true;
    if (e.k !== "Call") return false;
    if (e.func.k === "Attribute" && e.func.value.k === "Name" && this.locals.has(e.func.value.id)) return e.func.attr === "copy";
    const r = this.resolve(e.func);
    return r !== null && ["np.empty", "np.zeros", "np.ones", "np.copy", "np.sort", "np.random.randint", "np.random.random", "np.random.rand", "np.random.random_sample"].includes(r.kind);
  }
  stmt(st: A.Stmt, out: string[]): void {
    if (this.infer) {
      // (a statement whose types aren't known yet waits for the next round)
      try {
        this.stmt1(st, []);
      } catch (e) {
        if (e !== UNKNOWN) throw e;
      }
      return;
    }
    this.stmt1(st, out);
  }
  stmt1(st: A.Stmt, out: string[]): void {
    switch (st.k) {
      case "Pass":
        return;
      case "Expr":
        if (st.value.k === "Const" && st.value.value.t === "str") return;
        out.push(`${this.expr(st.value).c};`);
        return;
      case "Assign": {
        if (st.targets.length !== 1) unsup("chained assignment");
        const tgt = st.targets[0];
        if (tgt.k === "Name") {
          // (a gather into a variable nothing else can hold: its buffer filled again at the next pass)
          const site = !this.infer && this.scratchVars.has(tgt.id) && st.value.k === "Subscript" ? this.t() : null;
          this.scratchSite = site;
          const x = this.expr(st.value);
          this.scratchSite = null;
          if (site !== null && isArr(x.t)) {
            this.assignName(tgt.id, x, out);
            out.push(`${site} = ${tgt.id}$;`);
            return;
          }
          if (x.t === "N") unsup("assigning None");
          if (this.infer && isArr(x.t)) this.fresh.set(tgt.id, (this.fresh.get(tgt.id) ?? true) && this.isFresh(st.value));
          this.assignName(tgt.id, x, out);
          return;
        }
        if (tgt.k === "Subscript") return this.store(tgt, st.value, null, out);
        if (tgt.k === "Tuple") {
          if (tgt.elts.some((x) => x.k !== "Name")) unsup("unpacking into anything but names");
          const names = tgt.elts.map((x) => (x as any).id as string);
          let vals: Ex[];
          if (st.value.k === "Tuple") {
            if (st.value.elts.length !== names.length) unsup("unpacking a tuple of another length");
            vals = st.value.elts.map((x) => this.expr(x));
          } else {
            const x = this.expr(st.value);
            if (!isTup(x.t)) unsup(`unpacking ${tyName(x.t)}`);
            const els = tupEls(x.t);
            if (els.length !== names.length) unsup("unpacking a tuple of another length");
            const tv = this.t();
            out.push(`${tv} = ${x.c};`);
            vals = els.map((t, k) => ({ c: `${tv}[${k}]`, t }));
          }
          // (every value first, then the names, left to right)
          const tvs = vals.map((v) => {
            const tv = this.t();
            out.push(`${tv} = ${v.c};`);
            return { c: tv, t: v.t };
          });
          names.forEach((n, k) => {
            if (isArr(tvs[k].t)) this.fresh.set(n, false);
            this.assignName(n, tvs[k], out);
          });
          return;
        }
        return unsup(`assigning to ${tgt.k}`);
      }
      case "AnnAssign":
        if (st.value === null || st.target.k !== "Name") return unsup("an annotation without a value");
        return this.stmt1({ k: "Assign", line: st.line, targets: [st.target], value: st.value }, out);
      case "AugAssign": {
        if (st.target.k === "Name") {
          const cur = this.readName(st.target.id);
          if (isArr(cur.t)) unsup("an in-place operation on an array");
          const x = this.binop(st.op, cur, this.expr(st.value));
          this.assignName(st.target.id, x, out);
          return;
        }
        if (st.target.k === "Subscript") return this.store(st.target, st.value, st.op, out);
        return unsup(`augmented assignment to ${st.target.k}`);
      }
      case "If": {
        const test = this.inferTest(st.test);
        const before = new Set(this.assigned);
        const a: string[] = [], b: string[] = [];
        this.block(st.body, a);
        const afterA = this.assigned;
        this.assigned = new Set(before);
        this.block(st.orelse, b);
        const afterB = this.assigned;
        this.assigned = new Set([...afterA].filter((n) => afterB.has(n)));
        out.push(`if (${test}) {`, ...a, b.length ? "} else {" : "}", ...(b.length ? [...b, "}"] : []));
        return;
      }
      case "While": {
        if (st.orelse.length) unsup("while ... else");
        const before = new Set(this.assigned);
        const body: string[] = [];
        const test = this.inferTest(st.test);
        this.block(st.body, body);
        this.assigned = before;
        out.push("for (;;) {", "if (INTR[0] & 17) H.intr($c);", `if (!${test}) break;`, ...body, "}");
        return;
      }
      case "For":
        return this.forRange(st, out);
      case "Break":
        out.push("break;");
        return;
      case "Continue":
        out.push("continue;");
        return;
      case "Return": {
        const x = st.value === null ? { c: "undefined", t: "N" } : this.expr(st.value);
        if (isTup(x.t) && tupEls(x.t).some((t) => !isScalar(t) && !isArr(t))) unsup("returning that tuple");
        this.rets.add(x.t);
        if (this.infer) return;
        if (isUnion(this.retT)) {
          // (the value's type for the caller in $c.rk)
          const tv = this.t();
          out.push(`return (${tv} = ${x.c}, $c.rk = ${kOf(x)}, ${tv});`);
        } else if (x.t !== this.retT) unsup(`it returns ${tyName(x.t)} and ${tyName(this.retT)}`);
        else out.push(`return ${x.c};`);
        return;
      }
      case "Raise":
        out.push(`H.bail("raise");`);
        return;
      case "Assert":
        out.push(`if (!${this.test(st.test)}) H.bail("assert");`);
        return;
    }
    return unsup(`the statement ${st.k}`);
  }
  store(tgt: A.Expr & { k: "Subscript" }, value: A.Expr, op: string | null, out: string[]): void {
    const a = this.arrayName(tgt.value);
    const dt = a.t[1];
    const tv = this.t(), kv = this.t();
    // (Python's order: the value, then the index; for a[i] op= v the index, then the value)
    if (op !== null) out.push(`${kv} = ${this.offset(a.v, a.t[2], tgt.index)};`);
    let x = this.expr(value);
    out.push(`${tv} = ${x.c};`);
    x = { c: tv, t: x.t };
    if (op === null) out.push(`${kv} = ${this.offset(a.v, a.t[2], tgt.index)};`);
    if (op !== null) {
      const cur = this.load(a, kv);
      x = this.binop(op, cur, x);
    }
    const v = this.storeValue(dt, x);
    const fresh = this.fresh.get(a.v) === true;
    out.push(fresh ? `${a.v}$d[${kv}] = ${v};` : `H.st($c, ${a.v}$d, ${kv}, ${v});`);
  }
  forRange(st: A.Stmt & { k: "For" }, out: string[]): void {
    if (st.orelse.length) unsup("for ... else");
    if (st.target.k !== "Name") unsup("a for loop's target other than a name");
    const it = st.iter;
    const r = it.k === "Call" ? this.resolve(it.func) : null;
    if (it.k !== "Call" || r === null || r.kind !== "range" || it.keywords.length) return unsup("a for loop over anything but range()");
    const xs = it.args.map((x) => this.expr(x));
    if (xs.length < 1 || xs.length > 3 || xs.some((x) => x.t !== "i")) unsup("range() of those arguments");
    const [s, e, st1] = xs.length === 1 ? ["0", xs[0].c, "1"] : [xs[0].c, xs[1].c, xs[2]?.c ?? "1"];
    const ts = this.t(), te = this.t(), tst = this.t(), tk = this.t();
    out.push(`${ts} = ${s}; ${te} = ${e}; ${tst} = ${st1};`);
    const lit = /^-?\d+$/.test(st1) ? Number(st1) : null;
    if (lit === 0 || lit === null) out.push(`if (${tst} === 0) H.bail("range() step 0");`);
    const cond = lit !== null ? (lit > 0 ? `${tk} < ${te}` : `${tk} > ${te}`) : `(${tst} > 0 ? ${tk} < ${te} : ${tk} > ${te})`;
    const name = (st.target as A.Expr & { k: "Name" }).id;
    if (this.infer) this.bind(name, "i");
    const tag = !this.infer && isUnion(this.types.get(name)!) ? ` ${name}$k = "i";` : "";
    const before = new Set(this.assigned);
    this.assigned.add(name);
    const body: string[] = [];
    this.block(st.body, body);
    this.assigned = before;
    out.push(`for (${tk} = ${ts}; ${cond}; ${tk} += ${tst}) {`, "if (INTR[0] & 17) H.intr($c);", `${name}$ = ${tk};${tag}`, ...body, "}");
  }

  // ---- the whole function
  compile(): Spec {
    const body = this.def.body;
    // types: rounds until nothing changes
    for (let round = 0; ; round++) {
      if (round > 30) unsup("internal: type inference did not settle");
      this.changed = false;
      this.rets.clear();
      this.tmp = 0;
      this.tmps = [];
      this.assigned = new Set(this.params);
      this.block(body, []);
      if (!this.changed) break;
    }
    for (const n of this.locals) {
      const s = this.env.get(n);
      if (s === undefined || s.size === 0) unsup(`the type of ${n} is never known (assigned from an unsupported or unreachable expression)`);
      this.types.set(n, mkType(s!));
    }
    // (the return type: one, or a union of numbers or of bools; None only alone)
    const always = alwaysReturns(body);
    this.retT = mkType([...this.rets, ...(always ? [] : ["N"])]);
    // emission
    this.infer = false;
    this.rets.clear();
    this.tmp = 0;
    this.tmps = [];
    this.assigned = new Set(this.params);
    const out: string[] = [];
    this.block(body, out);
    if (!always) out.push("return undefined;");
    const ret = this.retT;
    const decl: string[] = [];
    for (const n of this.locals) {
      if (this.params.includes(n)) continue;
      decl.push(`${n}$`);
    }
    for (const n of this.locals) {
      const t = this.types.get(n)!;
      if (isArr(t)) decl.push(`${n}$d`, `${n}$o`, `${n}$s0`, `${n}$n0`, ...(t[2] === "2" ? [`${n}$s1`, `${n}$n1`] : []));
      if (isUnion(t)) decl.push(`${n}$k`);
    }
    decl.push(...this.tmps);
    const pre: string[] = [];
    this.params.forEach((p, k) => {
      if (isArr(this.argTypes[k])) this.refresh(p, this.argTypes[k], pre);
    });
    // global scalar constants: read once (nothing here can rebind a global), their types guarded
    const gl: string[] = [];
    for (const [name, js] of this.globalLoads) {
      const t = argType(readGlobal(this.disp.py.$globals, name))!;
      gl.push(`const ${js} = H.unboxGlobal(G, ${JSON.stringify(name)}, "${t}");`);
    }
    const fname = `${this.disp.name.replace(/[^A-Za-z0-9_]/g, "_")}$njit`;
    const src = `"use strict";\nreturn function ${fname}($c${this.params.map((p) => `, ${p}$`).join("")}) {\n${decl.length ? `let ${decl.join(", ")};\n` : ""}${gl.join("\n")}${gl.length ? "\n" : ""}${pre.join("\n")}${pre.length ? "\n" : ""}${out.join("\n")}\n};`;
    const run = new Function("H", "INTR", "C", "K", "G", src)(H, INTR, this.callees, this.consts, this.disp.py.$globals);
    if (typeof process !== "undefined" && process.env?.SAGEBRUSH_NJIT_DUMP) console.error(`// ${this.disp.name}(${this.argTypes.map(tyName).join(", ")}) -> ${tyName(ret)}\n${src}`);
    return { ok: true, reason: "", types: this.argTypes, ret, run, guards: this.guards, deps: this.deps };
  }
}

const jsCmp = (op: string) => (op === "==" ? "===" : op === "!=" ? "!==" : op);
const numLit = (v: number) => (Number.isNaN(v) ? "NaN" : v === Infinity ? "Infinity" : v === -Infinity ? "-Infinity" : Object.is(v, -0) ? "-0" : String(v));

// The locals whose arrays nothing else can hold: assigned only gathers (a[idx], which copy), and read only where
// the value is used up at once (an element, len, .shape/.size/.ndim, np.median/mean/sum, .sum()/.mean()/.copy(), a
// gather from it). A gather into one may fill the array it made at its last pass instead of a new one: no one can
// see the difference. Syntactic and conservative; FnCompiler.call refuses a scratch variable passed anywhere else.
const SCRATCH_FNS = new Set(["median", "mean", "sum"]);
function noEscape(body: A.Stmt[], locals: Set<string>, params: Set<string>): Set<string> {
  const cand = new Set<string>();
  const bad = new Set<string>(params);
  const assigns = (sts: A.Stmt[]) => {
    for (const st of sts) {
      if (st.k === "Assign") {
        for (const t of st.targets) {
          if (t.k === "Name") (st.targets.length === 1 && st.value.k === "Subscript" && st.value.index.k !== "Tuple" && st.value.index.k !== "Slice" && st.value.index.k !== "Const" ? cand : bad).add(t.id);
          else if (t.k === "Tuple") for (const x of t.elts) if (x.k === "Name") bad.add(x.id);
        }
      } else if (st.k === "AugAssign" || st.k === "AnnAssign") {
        if (st.target.k === "Name") bad.add(st.target.id);
      } else if (st.k === "For") {
        if (st.target.k === "Name") bad.add(st.target.id);
      }
      for (const key of ["body", "orelse"]) if (Array.isArray((st as any)[key])) assigns((st as any)[key]);
    }
  };
  assigns(body);
  const visit = (e: any, parent: any, key: string, grand: any): void => {
    if (e === null || typeof e !== "object") return;
    if (Array.isArray(e)) {
      for (const x of e) visit(x, parent, key, grand);
      return;
    }
    if (e.k === "Name") {
      if (!cand.has(e.id)) return;
      const ok =
        (parent?.k === "Subscript" && key === "value") ||
        (parent?.k === "Attribute" && key === "value" && (["shape", "size", "ndim"].includes(parent.attr) || (grand?.k === "Call" && grand.func === parent && grand.args.length === 0 && ["sum", "mean", "copy"].includes(parent.attr)))) ||
        (parent?.k === "Call" && key === "args" && parent.args.length === 1 && parent.keywords.length === 0 &&
          ((parent.func.k === "Name" && parent.func.id === "len" && !locals.has("len")) ||
            (parent.func.k === "Attribute" && SCRATCH_FNS.has(parent.func.attr) && parent.func.value.k === "Name" && !locals.has(parent.func.value.id))));
      if (!ok) bad.add(e.id);
      return;
    }
    if (typeof e.k !== "string") return;
    for (const [k, v] of Object.entries(e)) {
      if (k === "k" || k === "line") continue;
      // (an assignment's own target is not a use)
      if (e.k === "Assign" && k === "targets") {
        for (const t of v as any[]) if (t.k !== "Name") visit(t, e, k, parent);
        continue;
      }
      if ((e.k === "AugAssign" || e.k === "For") && k === "target") continue;
      visit(v, e, k, parent);
    }
  };
  visit(body, null, "", null);
  for (const n of bad) cand.delete(n);
  return cand;
}

function alwaysReturns(body: A.Stmt[]): boolean {
  for (const st of body) {
    if (st.k === "Return" || st.k === "Raise") return true;
    if (st.k === "If" && st.orelse.length && alwaysReturns(st.body) && alwaysReturns(st.orelse)) return true;
  }
  return false;
}

function specFor(d: Disp, types: Ty[]): Spec {
  const key = types.join(",");
  let s = d.specs.get(key);
  if (s !== undefined) return s;
  const stackKey = `${dispId(d)}:${key}`;
  if (compiling.has(stackKey)) return { ok: false, reason: "recursion", types, ret: "N", run: null, guards: [], deps: [] };
  compiling.add(stackKey);
  try {
    if (d.def === null && d.defErr === null) {
      try {
        d.def = functionDef(d.py);
      } catch (e) {
        d.defErr = e instanceof Unsupported ? e.message : `internal: ${(e as Error)?.message ?? e}`;
      }
    }
    if (d.def === null) s = { ok: false, reason: d.defErr!, types, ret: "N", run: null, guards: [], deps: [] };
    else s = new FnCompiler(d, d.def, types).compile();
  } catch (e) {
    const reason = e instanceof Unsupported ? e.message : `internal: ${e instanceof Error ? e.message : Obj.isinstance?.(e, T.BaseException) ? "a Python exception while compiling" : String(e)}`;
    s = { ok: false, reason, types, ret: "N", run: null, guards: [], deps: [] };
  } finally {
    compiling.delete(stackKey);
  }
  d.specs.set(key, s);
  return s;
}

// ------------------------------------------------------------------ the dispatcher
let enabled = typeof process === "undefined" || process.env?.SAGEBRUSH_NJIT !== "0";

function makeDispatcher(py: any): any {
  if (typeof py !== "function" || py.$pyfn !== true || py.$self !== undefined) raise(T.TypeError, "njit() takes a Python function");
  const d: Disp = { py, name: String(py.__qualname__ ?? py.__name__), specs: new Map(), last: null, def: null, defErr: null, jit: 0, python: 0, deopts: 0, deoptWhy: new Map() };
  dispatchers.push(d);
  const n: number = py.$sig?.args?.length ?? -1;
  const simple = py.$sig !== undefined && py.$sig.vararg === null && py.$sig.kwarg === null && py.$sig.kwonly.length === 0;
  const slow = (args: any[]): any => {
    d.python++;
    return py(...args);
  };
  const f: any = function (...args: any[]): any {
    if (!enabled || !simple || args.length !== n) return slow(args);
    // (the signature: the last one's first, then the table)
    let s = d.last;
    if (s !== null) {
      const ts = s.types;
      for (let k = 0; k < n; k++) {
        if (argType(args[k]) !== ts[k]) {
          s = null;
          break;
        }
      }
    }
    if (s === null) {
      const ts: Ty[] = [];
      for (let k = 0; k < n; k++) {
        const t = argType(args[k]);
        if (t === null) return slow(args);
        ts.push(t);
      }
      s = specFor(d, ts);
      d.last = s;
    }
    if (!s.ok) return slow(args);
    if (!guardsHold(s.guards)) {
      d.deoptWhy.set("a global or module attribute it uses changed", (d.deoptWhy.get("a global or module attribute it uses changed") ?? 0) + 1);
      return slow(args);
    }
    const c = newCtx();
    let r: any;
    try {
      const ts = s.types;
      switch (n) {
        case 0:
          r = s.run(c);
          break;
        case 1:
          r = s.run(c, unbox(ts[0], args[0]));
          break;
        case 2:
          r = s.run(c, unbox(ts[0], args[0]), unbox(ts[1], args[1]));
          break;
        default:
          r = s.run(c, ...args.map((a, k) => unbox(ts[k], a)));
      }
    } catch (e) {
      if (c.intr) throw e;
      rollback(c);
      const why = e === DEOPT ? deoptWhy : `exception: ${e instanceof Error ? e.message : Obj.isinstance(e, T.BaseException) ? Obj.typeName(e) : String(e)}`;
      d.deopts++;
      d.deoptWhy.set(why, (d.deoptWhy.get(why) ?? 0) + 1);
      return slow(args);
    }
    d.jit++;
    return box(isUnion(s.ret) ? c.rk : s.ret, r);
  };
  f.$njit = d;
  f.$pyfn = true;
  f.$sig = py.$sig;
  f.__name__ = py.__name__;
  f.__qualname__ = py.__qualname__;
  f.__module__ = py.__module__;
  f.__doc__ = py.__doc__;
  f.__defaults__ = py.__defaults__ ?? null;
  f.__kwdefaults__ = py.__kwdefaults__ ?? null;
  f.$globals = py.$globals;
  f.$line = py.$line;
  // (keyword calls: the Python function's)
  f.$kw = (pos: any[], names: string[], values: any[]) => {
    d.python++;
    return Obj.callKw(py, pos, names, values);
  };
  f.$kwPos = true;
  f.$attrs = new Map<string, any>([["py_func", py], ["__wrapped__", py]]);
  return f;
}

function report(): string {
  const lines: string[] = [];
  for (const d of dispatchers) {
    lines.push(`${d.name}: ${d.jit} specialised calls, ${d.python} Python calls, ${d.deopts} deopts`);
    if (d.defErr !== null) lines.push(`  unsupported: ${d.defErr}`);
    for (const s of d.specs.values()) {
      const sig = `(${s.types.map(tyName).join(", ")})`;
      lines.push(s.ok ? `  ${sig} -> ${tyName(s.ret)}: compiled` : `  ${sig}: unsupported: ${s.reason}`);
    }
    for (const [why, k] of d.deoptWhy) lines.push(`  deopt x${k}: ${why}`);
  }
  return lines.join("\n");
}

newBuiltinModule("_njit", (m) => {
  m.dispatcher = Obj.builtin((f: any) => makeDispatcher(f), "dispatcher");
  m.report = Obj.builtin(() => report(), "report");
  m.register_range = Obj.builtin((r: any) => {
    rangeLikes.add(r);
    knownTable = null;
    return null;
  }, "register_range");
  m.enable = Obj.builtin((on: any) => {
    const was = enabled;
    enabled = O.truth(on);
    return was;
  }, "enable");
  // (tests: a function's signatures, each (types, ok, reason))
  m.signatures = Obj.builtin((f: any) => {
    const d: Disp | undefined = f?.$njit;
    if (d === undefined) return raise(T.TypeError, "not an njit dispatcher");
    return [...d.specs.values()].map((s) => Obj.tuple([s.types.map(tyName).join(", "), s.ok, s.ok ? tyName(s.ret) : s.reason]));
  }, "signatures");
  m.stats = Obj.builtin((f: any) => {
    const d: Disp | undefined = f?.$njit;
    if (d === undefined) return raise(T.TypeError, "not an njit dispatcher");
    return Obj.tuple([d.jit, d.python, d.deopts]);
  }, "stats");
});
