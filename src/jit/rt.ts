// The JIT's runtime (design/jit.md §2.1, §3.2, §3.4): what code made by src/jit/emit-js.ts calls.  A call's context
// (the store log, the random generators' snapshots, the union return's tag), deopt and rollback, the interrupt poll,
// the checked scalar operations, and boxing between the interpreter's values and the IR's types.
//
// The rule is the njit prototype's (#4191): whatever compiled code cannot answer exactly as the interpreter would,
// it does not answer.  It deopts: the call is undone (every store into an array the call did not make put back, in
// reverse; each random generator it drew from put back as it was before the first draw) and run again in the
// interpreter, which answers, raises or warns as it always does.  A Stop (KeyboardInterrupt) is passed on as it is.
// Ported from the prototype's src/njit.ts (this repository's own code), keyed by the IR's types.

import { R } from "../runtime/index";
import * as Obj from "../runtime/object";
import * as O from "../runtime/ops";
import { NDArray, admitWork, empty, copy as ndCopy, jitSupport, warnsOnWrite } from "../runtime/numpy";
import { glibcPow, glibcPowf } from "../runtime/libm";
import { INTR } from "../runtime/interrupt";
import { MAX_TUPLE_DEPTH, MAX_TUPLE_WIDTH } from "./infer";
import { type ScalarTy, type Ty, tyKey } from "./ir";

const NS = jitSupport(), D = NS.D;
export const SAFE = 9007199254740991;

// ------------------------------------------------------------------ deopt and rollback

/** Thrown by compiled code to deopt; `why` is recorded for the compile report. */
export class Deopt {
  constructor(readonly why: string) {}
}
export function bail(why: string): never {
  throw new Deopt(why);
}

/** An MT19937's state, as the prototype snapshots it (key, position), and the spare Gaussian of the RandomState that
 *  draws from it. */
interface Gen { key: Uint32Array; pos: number }
interface Spare { hasGauss: boolean; gauss: number }
interface GenWas extends Gen, Spare { spare: Spare }

/**
 * One call's context, shared by every compiled function the call reaches (design/jit.md §3.2: rollback spans the
 * compiled call tree, so a callee's stores and draws are undone with its caller's).
 */
export interface Ctx {
  /** (array data, index, old value or values from there) triples: stores into arrays the call did not make. */
  log: any[] | null;
  /** Past the log's bound: each such array's data as it was then. */
  snaps: Map<any, any> | null;
  /** Each random generator drawn from, with its state before the first draw. */
  gens: Map<Gen, GenWas> | null;
  /** The bytes of the snapshots taken, admitted as working memory (admitWork). */
  snapBytes: number;
  /** The elements `piece` has kept. */
  pieces: number;
  /** Set while the interrupt is raised, so that it passes on, not rolled back. */
  intr: boolean;
  /** The tag (a type key) of a union-typed return value. */
  rk: string;
  bigints: number;
  /** Set once a compiled function has called another: a store that ends its function may not end the call. */
  deep?: boolean;
  /** What else a rollback has to put back, newest last. */
  undo?: (() => void)[];
  /** When the first of them came, if `timed`. */
  timed: boolean;
  since: number;
}
/** One operation past 2**53 more. */
export const wider = (c: Ctx) => { if (c.bigints++ === 0 && c.timed) c.since = performance.now(); };
export const newCtx = (): Ctx => ({ log: null, snaps: null, snapBytes: 0, pieces: 0, gens: null, intr: false, rk: "", bigints: 0, timed: false, since: 0 });

const words = new WeakMap<any, Uint32Array>();
/** A float32 array's data as its bits, other data as it is: a signaling NaN read as a number and stored is another. */
export const bitsOf = (d: any): any => d instanceof Float32Array ? new Uint32Array(d.buffer, d.byteOffset, d.length) : d;
/** Old values of elements that are `step` apart. */
class Strided {
  constructor(readonly v: any, readonly step: number) {}
}
export const genNow = (g: Gen, spare: Spare): GenWas =>
  ({ key: Uint32Array.from(g.key), pos: g.pos, spare, hasGauss: spare.hasGauss, gauss: spare.gauss });
export function rollback(c: Ctx): void {
  // (newest first: two views can share memory)
  if (c.snaps !== null) for (const [d, copy] of [...c.snaps].reverse()) d.set(copy);
  const log = c.log;
  if (log !== null) for (let k = log.length - 3; k >= 0; k -= 3) {
    const was = log[k + 2];
    if (typeof was !== "object") log[k][log[k + 1]] = was;
    else if (was instanceof Strided) for (let i = 0, p = log[k + 1], d = bitsOf(log[k]); i < was.v.length; i++, p += was.step) d[p] = was.v[i];
    else log[k].set(was, log[k + 1]);
  }
  if (c.gens !== null) {
    for (const [g, s] of c.gens) {
      g.key.set(s.key);
      g.pos = s.pos;
      s.spare.hasGauss = s.hasGauss;
      s.spare.gauss = s.gauss;
    }
  }
  while (c.undo?.length) c.undo.pop()!();
  c.log = c.snaps = c.gens = null;
  c.snapBytes = c.pieces = 0;
}

/** The log's bound, in entries; past it each logged array is copied whole (`snaps`). */
export const LOG_LIMIT = 65536;

/**
 * Calls a function of the runtime that can warn. A warning is the interpreter's to give: it would be given again if the
 * call were undone later.
 */
export function asked<T>(f: () => T): T {
  if (NS.prints()) return bail("np.errstate that prints");
  const w = R.importModule("warnings"), warn = w.warn;
  w.warn = STOP;
  try { return f(); } finally { w.warn = warn; }
}
const STOP = Obj.builtin(() => bail("a warning"), "warn");

// ------------------------------------------------------------------ boxing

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
let QQ: any, fromInts: any;
function rational(): any {
  return QQ ??= Obj.dictGet(R.sysModules, "sage_all")?.Rational;
}
/** Whether x is one of Sage's Rationals, and a whole one. */
export const whole = (x: any): boolean => rational() !== undefined && Obj.typeOf(x) === QQ && Obj.getattr(x, "_denominator") === 1;

/**
 * An interpreter value of the type keyed `k` (typeOf's) as compiled code holds it: a number, a boolean, an NDArray.
 * A float NaN with a payload deopts (design/jit.md §2.1): compiled code would quiet it.
 */
export function unboxValue(t: Ty, x: any, wide = true): any {
  if (wide && typeof x === "bigint" && tyKey(t) === "int:py") return x;
  if (t.k !== "tuple") return unbox(tyKey(t), x);
  // (made of nulls first, so that it keeps a NaN's bits)
  const r: any[] = t.els.map(() => null);
  t.els.forEach((e, i) => { r[i] = unboxValue(e, x[i], wide); });
  return r;
}
export function unbox(k: string, x: any): any {
  switch (k) {
    case "int:py":
      return typeof x === "number" ? x : bail("an int past 2**53");
    case "int:qq":
      return Obj.getattr(x, "_numerator");
    case "f64:py":
      if (typeof x === "number") return x;
      if (x instanceof Obj.FloatBox && x.nanBits === undefined) return x.v;
      return bail("a float NaN with a payload");
    case "i32:np": return x.$v;
    case "f64:np": case "f32:np": {
      const v = x.$v;
      if (typeof v === "number") return v;
      if (v instanceof Obj.FloatBox && v.nanBits === undefined) return v.v;
      return bail("a NumPy float NaN with a payload");
    }
    case "i64:np":
      return typeof x.$v === "number" && x.$v <= SAFE && x.$v >= -SAFE ? x.$v : bail("an np.int64 past 2**53");
    case "bool:py":
      return x;
    case "bool:np":
      return O.truth(x);
  }
  return x;
}

/**
 * A compiled value of type `t` as the interpreter holds it (design/jit.md §2.1, re-boxing at every exit): an int is
 * never -0; a float is the runtime's (a FloatBox when integral or -0).  A union's value is boxed by its tag `k`.
 * Numbers and tuples are new objects, whatever the interpreter would have shared; arrays are the arrays themselves.
 */
export function box(t: Ty, v: any, k = "", tuples?: Map<any, any>): any {
  switch (t.k) {
    case "scalar":
      return boxScalar(tyKey(t), v);
    case "union":
      return boxScalar(k, v);
    case "none":
      return null;
    case "tuple": {
      tuples ??= new Map();
      if (tuples.has(v)) return tuples.get(v);
      const result = Obj.tuple(t.els.map((e, i) => e.k === "union"
        ? box(e, v[i][0], v[i][1], tuples)
        : box(e, v[i], "", tuples)));
      tuples.set(v, result);
      return result;
    }
    case "arr":
      return v;
  }
  return bail(`returning a ${t.k}`);
}
function boxScalar(k: string, v: any): any {
  switch (k) {
    case "int:py":
      return typeof v === "bigint" ? O.normBig(v) : v + 0;
    case "int:qq":
      fromInts ??= Obj.getattr(rational(), "_from_coprime_ints");
      return Obj.callObj(fromInts, [typeof v === "bigint" ? O.normBig(v) : v + 0, 1]);
    case "bool:py":
      return v;
    case "f64:py":
      return O.mkfloat(v);
    case "f64:np":
      return O.f64Make(v);
    case "i64:np":
      return NS.scalar("int64", v + 0);
    case "f32:np":
      return NS.scalar("float32", v);
    case "i32:np":
      return NS.scalar("int32", v + 0);
    case "bool:np": {
      const [tt, ff] = O.f64Bools();
      return tt !== null ? (v ? tt : ff) : NS.scalar("bool", v ? 1 : 0);
    }
  }
  return bail(`boxing a ${k}`);
}

// ------------------------------------------------------------------ what compiled code calls

const fin = (r: number) => r - r === 0;
const okNpPow = (x: number, y: number, r: number) =>
  Number.isFinite(r) && !(x === 0 && y < 0) && (r === 0 ? x === 0 || y === 0 : Math.abs(r) >= 2 ** -1022);

export const H = {
  bail,
  SAFE,
  /** The interrupt poll's slow path: raises KeyboardInterrupt, passed on without rollback. */
  intr(c: Ctx): void {
    c.intr = true;
    R.interrupted();
    c.intr = false;
  },
  // Integer continuation. Operands can be from either copy, including
  // constants and values that dominated the failing instruction.
  wide(c: Ctx, op: string, a: number | bigint, b: number | bigint) {
    if (typeof a === "number" && typeof b === "number") {
      const r = op === "add" ? a + b : op === "sub" ? a - b : op === "mul" ? a * b : Infinity;
      if (r <= SAFE && r >= -SAFE) return r + 0;
      if (b !== 0 && (op === "mod" || op === "fdiv")) return op === "mod" ? O.mod(a, b) : O.floordiv(a, b);
    }
    wider(c);
    const x = BigInt(a), y = BigInt(b);
    switch (op) {
      case "add": return O.normBig(x + y);
      case "sub": return O.normBig(x - y);
      case "mul": return O.normBig(x * y);
      case "fdiv": return y === 0n ? bail("integer division by zero") : O.floordiv(x, y);
      case "mod": return y === 0n ? bail("integer modulo by zero") : O.mod(x, y);
      case "pow": return O.pow(x, y);
      default: return bail("unknown integer operation");
    }
  },
  power(c: Ctx, x: number | bigint, y: number | bigint) {
    const r = O.pow(x, y);
    if (typeof r === "bigint") wider(c);
    c.rk = y < 0 ? "f64:py" : "int:py";
    return r instanceof Obj.FloatBox ? r.v : r;
  },
  asFloat(x: number | bigint): number {
    if (typeof x === "number") return x;
    const f = Number(x);
    return Number.isFinite(f) ? f : bail("int too large for float");
  },
  narrow: (x: number | bigint): number => typeof x === "bigint" ? bail("an int past 2**53 beside an np.int64") : x,
  compareInt(x: number | bigint, numpy: boolean) {
    if (typeof x === "bigint" && (numpy || !Number.isFinite(Number(x)))) bail("wide integer comparison");
    return x;
  },
  /** a / b of integers where it is whole, in QQ. Else the interpreter answers. */
  exact(a: number, b: number): number {
    if (b === 0) return bail("rational division by zero");
    const q = a / b;
    return Math.floor(q) === q ? q + 0 : bail("a quotient that is not whole");
  },
  exactWide(c: Ctx, a: number | bigint, b: number | bigint) {
    if (typeof a === "number" && typeof b === "number") return H.exact(a, b);
    if (b === 0) return bail("rational division by zero");
    wider(c);
    const x = BigInt(a), y = BigInt(b), q = x / y;
    return q * y === x ? O.normBig(q) : bail("a quotient that is not whole");
  },
  wideBit(c: Ctx, op: string, a: number | bigint, b: number | bigint) {
    if ((op === "shl" || op === "shr") && b < 0) return bail("a negative shift count");
    const r = op === "band" ? O.and(a, b) : op === "bor" ? O.or(a, b) : op === "bxor" ? O.xor(a, b) :
      op === "shl" ? O.lshift(a, b) : O.rshift(a, b);
    if (typeof r === "bigint") wider(c);
    return r;
  },
  /** a << b, past the exact range only as large as it is: compiled code then does it again on integers. */
  shiftUp(a: number, b: number): number {
    if (b < 0) return bail("a negative shift count");
    return a === 0 ? 0 : a * 2 ** b;
  },
  intDiv(a: any, b: any): number {
    if (b === 0) return bail("float division by zero");
    const r = O.truediv(a, b);
    return r instanceof Obj.FloatBox ? r.v : r;
  },
  // Python ints: exact within ±(2^53-1); past it the interpreter answers (its BigInt)
  ia(a: number, b: number): number {
    const r = a + b;
    return r > SAFE || r < -SAFE ? bail("int past 2**53") : r;
  },
  is(a: number, b: number): number {
    const r = a - b;
    return r > SAFE || r < -SAFE ? bail("int past 2**53") : r;
  },
  im(a: number, b: number): number {
    const r = a * b;
    return r > SAFE || r < -SAFE ? bail("int past 2**53") : r + 0;
  },
  /** An np.int64 result within ±(2^53-1) (NumPy's int64 storage here is a Float64Array: exact up to 2^53). */
  safe(r: number): number {
    return r > SAFE || r < -SAFE ? bail("int64 value past 2**53") : r + 0;
  },
  // The rounded a / b is on the same side of every integer as the exact one: for |a| < 2^53, a / b is an integer or at
  // least 1/|b| from one, and there half the distance between doubles is at most |a / b| / 2^53 < 1/|b|.
  ifd(a: number, b: number): number {
    return b === 0 ? bail("integer division by zero") : Math.floor(a / b) + 0;
  },
  imod(a: number, b: number): number {
    if (a >= 0 && b > 0) return a - Math.floor(a / b) * b;
    return b === 0 ? bail("integer modulo by zero") : O.mod(a, b);
  },

  /** ~x: -x - 1, exact. */
  inv(a: number): number {
    return H.ia(0 - a, -1);
  },
  // The bitwise operations on ints. JS's are 32-bit: two halves past that, the high one with the sign.
  bit(op: string, a: number, b: number): number {
    if ((a | 0) === a && (b | 0) === b) return op === "band" ? a & b : op === "bor" ? a | b : a ^ b;
    const x = Math.floor(a / 4294967296), y = Math.floor(b / 4294967296);
    const hi = op === "band" ? x & y : op === "bor" ? x | y : x ^ y;
    const lo = op === "band" ? a & b : op === "bor" ? a | b : a ^ b;
    // (exact, down to -2**53, which the emitted check sends on to integers)
    return hi * 4294967296 + (lo >>> 0);
  },
  shl(a: number, b: number): number {
    if (b < 0) bail("a negative shift count");
    if (a === 0) return 0;
    return b > 53 ? bail("int past 2**53") : H.im(a, 2 ** b);
  },
  shr(a: number, b: number): number {
    if (b < 0) bail("a negative shift count");
    if (b > 53) return a < 0 ? -1 : 0;
    return Math.floor(a / 2 ** b) + 0;
  },
  // Python floats
  fdiv(a: number, b: number): number {
    return b === 0 ? bail("float division by zero") : a / b;
  },
  ffd(a: number, b: number): number {
    return b === 0 ? bail("float floor division by zero") : O.floatDivmod(a, b)[0];
  },
  fmod(a: number, b: number): number {
    return b === 0 ? bail("float modulo by zero") : O.floatDivmod(a, b)[1];
  },
  /** float ** float, as the runtime's floatPow: what raises or is complex deopts. */
  fpow(x: number, y: number, pow = glibcPow): number {
    if (!Number.isFinite(x) || !Number.isFinite(y)) bail("a non-finite float power");
    if (x === 0 && y < 0) bail("zero to a negative power");
    if (x < 0 && !Number.isInteger(y)) bail("a complex power");
    const r = pow(x, y);
    return Number.isFinite(r) ? r : bail("a float power out of range");
  },
  // np.float64 results: finite, as the runtime's fast path computes them; else the interpreter (its warnings)
  F(r: number): number {
    return fin(r) ? r : bail("np.float64 result not finite");
  },
  /** A float32 result, rounded to one, finite. The operands are float32: one double operation, rounded, is exact. */
  F32(r: number): number {
    const x = Math.fround(r);
    return fin(x) ? x : bail("np.float32 result not finite");
  },
  F32div(a: number, b: number): number {
    return b === 0 ? bail("np.float32 division by zero") : H.F32(a / b);
  },
  F32pow(x: number, y: number): number {
    const r = glibcPowf(x, y);
    return fin(r) && (r === 0 ? x === 0 || y === 0 : Math.abs(r) >= 2 ** -126) ? r : bail("an np.float32 power the interpreter answers");
  },
  /** `v` as a float32: NumPy warns where a finite one is past its range. */
  f32(v: number): number {
    const x = Math.fround(v);
    return fin(x) || !fin(v) ? x : bail("a float past float32's range");
  },
  /** An integer that has to be an int32: NumPy raises for one that is not, and a result wraps. */
  i32(v: number): number {
    return (v | 0) === v ? v + 0 : bail("an integer past int32's range");
  },
  Fdiv(a: number, b: number): number {
    return b === 0 ? bail("np.float64 division by zero") : H.F(a / b);
  },
  Ffd(a: number, b: number): number {
    return b === 0 ? bail("np.float64 floor division by zero") : H.F(O.floatDivmod(a, b)[0]);
  },
  Fmod(a: number, b: number): number {
    return b === 0 ? bail("np.float64 modulo by zero") : H.F(O.floatDivmod(a, b)[1]);
  },
  /** np.float64 ** np.float64, where the runtime's fast path answers without a warning. */
  Fpow(x: number, y: number, pow = glibcPow): number {
    if (x !== x || y !== y || (x < 0 && !Number.isInteger(y))) bail("an np.float64 power that is NaN");
    const r = pow(x, y);
    return okNpPow(x, y, r) ? r : bail("an np.float64 power the interpreter answers");
  },
  /** int(x) of a float: the truncation, finite and within ±(2^53-1). */
  trunc(x: number): number {
    if (!fin(x)) bail("int() of a non-finite float");
    const r = Math.trunc(x);
    return r > SAFE || r < -SAFE ? bail("int past 2**53") : r + 0;
  },
  floor(x: number): number {
    return H.trunc(Math.floor(x));
  },
  ceil(x: number): number {
    return H.trunc(Math.ceil(x));
  },
  sqrt(x: number): number {
    return x >= 0 ? Math.sqrt(x) : bail("sqrt of a negative number or NaN");
  },
  /** A 0-based index within [0, n): the lowering has applied its language's base and wrapping. */
  wrap(i: number, n: number): number {
    return H.bx(i < 0 ? i + n : i, n);
  },
  bx(i: number, n: number): number {
    return i >= 0 && i < n ? i : bail("index out of range");
  },
  /** An element of a float32 array. */
  ld32(d: any, k: number): number {
    const v = d[k];
    return v === v || !H.loud(d, k) ? v : bail("a float32 NaN that arithmetic would change");
  },
  /** Whether a NaN is a signaling one: read as a number it becomes another. */
  loud(d: any, k: number): boolean {
    let b = words.get(d);
    if (!b) words.set(d, b = bitsOf(d) as Uint32Array);
    return (b[k] & 0x400000) === 0;
  },
  /** A store into an array the call did not make: logged, so a deopt puts it back. */
  st(c: Ctx, d: any, k: number, v: number): void {
    const snaps = c.snaps;
    if (snaps !== null) {
      if (!snaps.has(d)) H.snap(c, d);
      d[k] = v;
      return;
    }
    const log = (c.log ??= []);
    const was = d[k];
    // (a NaN as its bits)
    log.push(d, k, was === was ? was : d.slice(k, k + 1));
    d[k] = v;
    // (a long log: each array it names copied as it is now, and no more entries; a deopt puts the copies back, then
    //  the log's older values)
    if (log.length >= 3 * LOG_LIMIT) {
      c.snaps = new Map();
      for (let i = 0; i < log.length; i += 3) if (!c.snaps.has(log[i])) H.snap(c, log[i]);
    }
  },
  /** An element about to be stored over in some other way. */
  note(c: Ctx, d: any, k: number): void {
    H.st(c, d, k, d[k]);
  },
  /** An array's data copied for rollback, the copies admitted as working memory first (numpy.ts admitWork: past
   *  the limit a MemoryError, so the call rolls back and the interpreter answers, as its own admission would). */
  snap(c: Ctx, d: any): void {
    c.snapBytes += d.byteLength;
    admitWork(c.snapBytes, "the JIT's rollback snapshots");
    c.snaps!.set(d, d.slice());
  },
  /** `n` elements, `step` apart, about to be stored over: kept, or of a small array, and once such pieces add up to an array, each array whole. */
  piece(c: Ctx, d: any, k: number, n: number, step: number): void {
    // (elements far apart cost several times what a copy of the whole array costs for each of its own)
    if (c.snaps !== null || d.length <= 4096 || (c.pieces += step === 1 ? n : 4 * n) > d.length) return H.keep(c, d);
    const log = (c.log ??= []);
    if (step === 1) { log.push(d, k, d.slice(k, k + n)); return; }
    const from = bitsOf(d), v = new from.constructor(n);
    for (let i = 0, p = k; i < n; i++, p += step) v[i] = from[p];
    log.push(d, k, new Strided(v, step));
  },
  /** An array about to be stored into as a whole: its data kept the first time in this call. */
  keep(c: Ctx, d: any): void {
    if (c.snaps === null) {
      c.snaps = new Map();
      const log = c.log ?? [];
      for (let i = 0; i < log.length; i += 3) if (!c.snaps.has(log[i])) H.snap(c, log[i]);
    }
    if (!c.snaps.has(d)) H.snap(c, d);
  },
  /** A random generator about to be drawn from or seeded: its state kept the first time in this call. */
  gen(c: Ctx, g: Gen, spare: Spare): Gen {
    const gens = (c.gens ??= new Map());
    if (!gens.has(g)) gens.set(g, genNow(g, spare));
    return g;
  },
  alloc(el: string, shape: number[]): NDArray {
    for (const n of shape) if (!(Number.isInteger(n) && n >= 0)) bail("negative dimensions");
    return empty(shape, el === "f64:np" ? D.float64 : el === "i64:np" ? D.int64 : el === "f32:np" ? D.float32 : el === "i32:np" ? D.int32 : D.bool);
  },
  ones(a: NDArray): NDArray {
    a.data.fill(1);
    return a;
  },
  boxed: boxScalar,
  copy(a: NDArray): NDArray {
    return ndCopy(a);
  },
  /**
   * Whether NumPy's iterator runs down the columns of these operands: it then keeps their result in column order, and
   * a later sum adds in that order (numpy.ts iterAxisOrder, for two axes).
   */
  columns(shape: number[], xs: { shape: number[]; strides: number[]; ndim: number }[]): boolean {
    let down = false;
    if (shape.length === 2) for (const x of xs) {
      const across = x.shape[x.ndim - 1] === 1 ? 0 : Math.abs(x.strides[x.ndim - 1]);
      const below = x.ndim < 2 || x.shape[0] === 1 ? 0 : Math.abs(x.strides[0]);
      if (!across || !below) continue;
      if (across <= below) return false;
      down = true;
    }
    return down;
  },
  /** Its elements follow each other in memory, by rows or by columns: a sum of it runs through memory. */
  packed: (a: NDArray): boolean => a.isC() || (a.ndim === 2 && a.strides[0] === 1 && a.strides[1] === a.shape[0]),
  /** An array allocated with its axes exchanged, as one in column order. */
  turned(a: NDArray): NDArray {
    a.shape.reverse();
    a.strides.reverse();
    return a;
  },
  /** The shape two operands broadcast to (NumPy's rule), or a deopt where NumPy raises. */
  bshape(a: number[], b: number[]): number[] {
    const n = Math.max(a.length, b.length), out: number[] = [];
    for (let k = 0; k < n; k++) {
      const x = a[a.length - n + k] ?? 1, y = b[b.length - n + k] ?? 1;
      if (x !== y && x !== 1 && y !== 1) bail("shapes that do not broadcast");
      out.push(x === 1 ? y : x);
    }
    return out;
  },
  /** A contiguous sum with a float64 accumulator (including integer means): the runtime's pairwise sum, in its order. */
  sumF(a: NDArray): number {
    if (!(a.ndim === 1 && a.strides[0] > 0) && !H.packed(a)) bail("a strided sum");
    // (NumPy reads it through a buffer: summed 8,192 elements at a time)
    if (NS.unaligned(a)) bail("a sum of an array that is not aligned");
    // (0 + the pairwise sum, as the interpreter's fold from 0: pairwise starts from -0, so an empty or all -0.0 array
    //  would give -0.0 where NumPy gives 0.0)
    const r = 0 + NS.pairwise(a.data, a.offset, a.size, a.ndim === 1 ? a.strides[0] : 1);
    if (r - r !== 0) H.warns(a);
    return r;
  },
  /** A sum that is not finite: where NumPy warns, or raises under np.errstate, the interpreter does. */
  warns(a: NDArray): void {
    const d = a.data, step = a.ndim === 1 ? a.strides[0] : 1;
    let most = 0, up = false, down = false;
    for (let k = 0, p = a.offset; k < a.size; k++, p += step) {
      const x = d[p];
      if (x === Infinity) up = true;
      else if (x === -Infinity) down = true;
      else if (Math.abs(x) > most) most = Math.abs(x);
    }
    if ((up && down) || most * a.size > 1e308) bail("a sum that overflows, or of both infinities");
  },
  /** A sum of integers in any order, exact while their sizes add up to at most 2**53 - 1. (NumPy adds them as floats.) */
  exactSum(c: Ctx, a: NDArray): number {
    const d = a.data, w = a.shape[a.ndim - 1], step = a.strides[a.ndim - 1], m = a.ndim === 2 ? a.shape[0] : 1;
    let r = 0, size = 0;
    for (let i = 0, p = a.offset; i < m; i++, p += a.ndim === 2 ? a.strides[0] : 0) {
      if (INTR[0] & 17) H.intr(c);
      for (let j = 0, q = p; j < w; j++, q += step) { r += d[q]; size += Math.abs(d[q]); }
    }
    return size > SAFE ? bail("a mean of integers whose sum is past 2**53") : r + 0;
  },
  meanF(c: Ctx, a: NDArray): number {
    const n = a.size;
    return n === 0 ? bail("mean of an empty array") : (a.dt === D.float64 ? H.sumF(a) : H.exactSum(c, a)) / n;
  },
  /** np.sum of an int64 or bool array, exact within ±(2^53-1); Stop polled every 2^16 elements. */
  sumI(c: Ctx, a: NDArray): number {
    if (!H.packed(a)) bail("a strided sum");
    if (a.dt === D.bool) return H.sumB(c, a.data as unknown as Uint8Array, a.offset, a.size);
    const d = a.data, o = a.offset, n = a.size;
    // (while the sizes add up to at most 2**53 - 1, every partial sum is exact)
    let r = 0, size = 0;
    for (let k = 0; k < n;) {
      if (INTR[0] & 17) H.intr(c);
      for (const end = Math.min(n, k + 0x10000); k < end; k++) {
        const v = d[o + k];
        r += v;
        size += Math.abs(v);
      }
      if (size > SAFE) return H.sumBig(c, a);
    }
    return r + 0;
  },
  sumBig(c: Ctx, a: NDArray): number {
    let r = 0;
    for (let k = 0; k < a.size; k++) {
      if ((k & 0xffff) === 0 && INTR[0] & 17) H.intr(c);
      r += a.data[a.offset + k];
      if (r > SAFE || r < -SAFE) bail("int64 sum past 2**53");
    }
    return r + 0;
  },
  sumB(c: Ctx, d: Uint8Array, o: number, n: number): number {
    let r = 0, all = 0;
    for (let k = 0; k < n;) {
      if (INTR[0] & 17) H.intr(c);
      for (const end = Math.min(n, k + 0x10000); k < end; k++) {
        const v = d[o + k];
        r += v;
        all |= v;
      }
    }
    return all > 1 ? bail("noncanonical boolean sum") : r;
  },
};
export type Helpers = typeof H;

/** The interrupt word compiled code polls (design/jit.md §3.4): `if (INTR[0] & 17) H.intr(c)`, as src/emit.ts's. */
export { INTR };
