// The core of sagebrush's numpy: n-dimensional arrays over JS typed arrays.
//
// An ndarray is a typed array plus shape, strides and offset (in elements),
// so slices, transposes and reshapes are views.  Element loops walk strides
// directly (with broadcasting), sums use NumPy's pairwise algorithm, type
// promotion follows NumPy 2 (Python scalars are "weak"), and printing
// follows NumPy's arrayprint rules, so results and output can be compared
// with NumPy itself.  The Python surface (keyword arguments, scalar types,
// most functions) is in lib/numpy, on top of the module _numpy defined here.
//
// Storage: bool -> Uint8Array; int8..int32, uint8..uint32, float32,
// float64 -> their typed arrays; int64 and uint64 -> Float64Array (exact up
// to 2^53: the one deliberate difference from NumPy); complex -> interleaved
// (re, im) Float64Array or Float32Array.

import * as Obj from "./object";
import * as O from "./ops";
import * as F from "./format";
import * as Ty from "./types";
import { PyComplex, complexFunctions as CF } from "./complex";
import type { PyMemoryView } from "./memoryview";
import { newBuiltinModule } from "./modules";
import { glibcLog, glibcExp, glibcExp2, glibcLog1p, EXP_TABLES, LOG_TABLES, glibcPow, glibcPowf, glibcHypot, numpyLogf } from "./libm";
import { gemmBuffers, wasmUnary, wasmSinCos, wasmSort, wasmArgsort } from "./kernels";
import { ND_MATMUL_MIN, ndMatmul, useNd } from "./nd";
import * as FD from "./fdlibm";
import { admitHeap, nativeHost } from "./heap";
import * as CR from "./crmath";
import * as RK from "./rk";
import { ctrlCTakenCount } from "./interrupt";
import { raiseCtrlC } from "./ctrlc";
import { zetaArray } from "./zeta";
import { special } from "./special-load";
import { PyArray } from "./array";
import * as SG from "./signal";

const { T, raise, tuple, typeName, NotImplemented } = Obj;

// ------------------------------------------------------------------ dtypes

type Kind = "b" | "i" | "u" | "f" | "c";
export class DType {
  constructor(
    public name: string,
    public kind: Kind,
    public itemsize: number,
    public char: string,
    public ctor: any,
    public rank: number, // order within its kind, for promotion
    public order = "=",
  ) {}
  // (the type of the same numbers in the machine's order, one object each: what the loops compute in)
  native: DType = this;
  get cplx() {
    return this.kind === "c";
  }
  get isInt() {
    return this.kind === "i" || this.kind === "u";
  }
}

const D: Record<string, DType> = Obj.table({});
const def = (name: string, kind: Kind, size: number, char: string, ctor: any, rank: number) => (D[name] = new DType(name, kind, size, char, ctor, rank));
def("bool", "b", 1, "?", Uint8Array, 0);
def("int8", "i", 1, "b", Int8Array, 1);
def("int16", "i", 2, "h", Int16Array, 2);
def("int32", "i", 4, "i", Int32Array, 3);
def("int64", "i", 8, "l", Float64Array, 4);
def("uint8", "u", 1, "B", Uint8Array, 1);
def("uint16", "u", 2, "H", Uint16Array, 2);
def("uint32", "u", 4, "I", Uint32Array, 3);
def("uint64", "u", 8, "L", Float64Array, 4);
// The long long descriptors compare equal to the native 64-bit integers on LP64, but keep
// their own type code, scalar type and DType class through allocation and views.
D.longlong = new DType("int64", "i", 8, "q", Float64Array, 4);
D.ulonglong = new DType("uint64", "u", 8, "Q", Float64Array, 4);
const scalarName = (dt: DType) => dt.char === "q" ? "longlong" : dt.char === "Q" ? "ulonglong" : dt.name;
def("float32", "f", 4, "f", Float32Array, 3);
def("float64", "f", 8, "d", Float64Array, 4);
def("complex64", "c", 8, "F", Float32Array, 3);
def("complex128", "c", 16, "D", Float64Array, 4);
// float16 is not implemented: NumPy stores and computes it in binary16,
// and float32 in its place gave other values (np.array([1.234],
// dtype=np.float16) was 1.2339999675750732, not 1.234375), so it is refused,
// as is any float ufunc NumPy computes in float16 (of bool, int8 and uint8).
function refuseF16(what: string): never {
  return raise(T.NotImplementedError, `${what}: float16 (half precision) is not supported yet`) as never;
}
// The float type NumPy gives a float ufunc of ints or bools: float16 for
// bool and 8-bit ints (refused), float32 for 16-bit, float64 above (true
// division: always float64)
function floatFor(op: string, dt: DType): DType {
  if (op === "true_divide") return D.float64;
  if (dt.kind === "b" || dt.itemsize === 1) refuseF16(`np.${op} of ${dt.name} (NumPy computes it in float16)`);
  return dt.itemsize === 2 ? D.float32 : D.float64;
}
// A binary float ufunc's loop, as NumPy's type resolver picks it: the
// smallest float type each input (but a Python scalar, which is weak) casts
// to safely, the wider of the two; not the float type of the inputs'
// promoted int type (int8 with uint8 promotes to int16, but its loop is
// float16; int16 with uint16 to int32, but its loop is float32). A Python
// int with a bool array is int64 (its kind is higher), so float64
function floatLoop(op: string, a: { arr: NDArray; weak: Weak | null }, b: { arr: NDArray; weak: Weak | null }, ct: DType): DType {
  let bits = 0;
  for (const x of [a, b]) {
    if (x.weak) {
      const other = x === a ? b : a;
      if (x.weak.kind !== "b" && !other.weak && other.arr.dt.kind === "b") bits = 64;
      continue;
    }
    const dt = x.arr.dt;
    if (dt.kind === "f" || dt.kind === "c") return ct;
    bits = Math.max(bits, dt.kind === "b" || dt.itemsize === 1 ? 16 : dt.itemsize === 2 ? 32 : 64);
  }
  if (bits === 0) return floatFor(op, ct);
  if (bits === 16) refuseF16(`np.${op} of ${a.weak ? "a Python scalar" : a.arr.dt.name} and ${b.weak ? "a Python scalar" : b.arr.dt.name} (NumPy computes it in float16)`);
  return bits === 32 ? D.float32 : D.float64;
}
const ALIASES: Record<string, string> = Obj.table({
  bool: "bool", bool_: "bool", "?": "bool", b1: "bool",
  b: "int8", h: "int16", i: "int32", n: "int64", p: "int64", q: "longlong",
  H: "uint16", I: "uint32", L: "uint64", N: "uint64", P: "uint64", Q: "ulonglong",
  ushort: "uint16", uintc: "uint32", ulong: "uint64", ulonglong: "ulonglong",
  int8: "int8", i1: "int8", byte: "int8", int16: "int16", i2: "int16", short: "int16", int32: "int32", i4: "int32", intc: "int32",
  int64: "int64", i8: "int64", int: "int64", int_: "int64", intp: "int64", long: "int64", longlong: "longlong", l: "int64",
  uint8: "uint8", u1: "uint8", ubyte: "uint8", B: "uint8", uint16: "uint16", u2: "uint16", uint32: "uint32", u4: "uint32", uint: "uint64",
  uint64: "uint64", u8: "uint64", uintp: "uint64", float16: "float16", half: "float16", f2: "float16", e: "float16",
  float32: "float32", f4: "float32", single: "float32", f: "float32", float64: "float64", f8: "float64", float: "float64", double: "float64", d: "float64",
  longdouble: "longdouble", float128: "longdouble", g: "longdouble", f16: "longdouble", clongdouble: "clongdouble",
  complex256: "clongdouble", G: "clongdouble", c32: "clongdouble", complex64: "complex64", c8: "complex64", F: "complex64", csingle: "complex64",
  complex128: "complex128", c16: "complex128", complex: "complex128", D: "complex128", cdouble: "complex128",
});
const RANGE: Record<string, [number, number]> = Obj.table({
  int8: [-128, 127], int16: [-32768, 32767], int32: [-2147483648, 2147483647], uint8: [0, 255], uint16: [0, 65535], uint32: [0, 4294967295],
});

// Python type objects that name dtypes (float -> float64, np.float64 -> float64, ...).
const typeDtypes = new Map<any, DType>();
// (a value's class as its dtype: a NumPy scalar type's, or that of the one a class made in Python derives from)
const subclassDtypes = new WeakMap<any, DType | null>();
function scalarDt(t: any): DType | undefined {
  const d = typeDtypes.get(t);
  if (d !== undefined || t === undefined || t.$heap !== true) return d;
  let r = subclassDtypes.get(t);
  if (r === undefined) {
    r = null;
    for (const c of t.$mro) if (typeDtypes.has(c)) { r = typeDtypes.get(c)!; break; }
    subclassDtypes.set(t, r);
  }
  return r ?? undefined;
}

// Keep the native singletons for the arithmetic loops. Explicit '<' from
// newbyteorder compares equal to native, but reports '<' on the descriptor.
const orderedTypes = new Map<string, DType>();
function orderedDescriptor(dt: DType, order: string): DType {
  const r = new DType(dt.name, dt.kind, dt.itemsize, dt.char, dt.ctor, dt.rank, order);
  r.native = D[scalarName(dt)];
  Object.defineProperty(r, "$cls", { value: (r.native as any).$cls });
  return r;
}
function withOrder(dt: DType, order: string): DType {
  const name = scalarName(dt), native = D[name]; // (longlong a type of its own, q beside l)
  if (dt.itemsize === 1 || order === "=") return native;
  const key = order + name;
  let r = orderedTypes.get(key);
  if (!r) {
    r = orderedDescriptor(dt, order);
    orderedTypes.set(key, r);
  }
  return r;
}
function dtypeCode(dt: DType): string {
  return (dt.itemsize === 1 ? "|" : dt.order === ">" ? ">" : "<") + dt.kind + dt.itemsize;
}
function optionText(v: any, name: string): string {
  if (v instanceof Obj.PyBytes && !(v instanceof Obj.PyByteArray)) return Obj.callObj(Obj.getattr(v, "decode"), ["latin1"]);
  const s = Obj.unbox(v);
  if (typeof s !== "string") raise(T.TypeError, `${name} must be str, not ${typeName(v)}`);
  return s;
}
function newByteOrder(dt: DType, order: any = "S") {
  const key = (optionText(order, "byteorder")[0] ?? "").toUpperCase();
  if (!key || !"<>|=SLBNI".includes(key)) raise(T.ValueError, `byteorder not recognized (got ${F.repr(order)})`);
  if ((dt as any) instanceof ObjDType || (dt instanceof StrDType && (key === "|" || key === "I"))) return dt;
  if (dt instanceof StrDType) raise(T.NotImplementedError, "newbyteorder for Unicode dtypes is not supported yet");
  // newbyteorder returns a fresh descriptor even for native-to-native.
  // construct preserves that identity on a view of equivalent storage.
  const next = dt.itemsize === 1 || key === "|" || key === "I" ? dt.order :
    key === "S" ? (dt.order === ">" ? "<" : ">") :
    key === "B" || key === ">" ? ">" : key === "L" || key === "<" ? "<" : "=";
  return orderedDescriptor(dt, next);
}

// NumPy's dtype() argument parser (one required argument).
function constructorArgs(name: string, params: string[], pos: any[], names: string[], values: any[]): any[] {
  const args = pos.slice();
  if (pos.length + names.length > params.length) raise(T.TypeError, `${name}() takes at most ${params.length} arguments (${pos.length + names.length} given)`);
  if (!pos.length && !names.includes(params[0])) raise(T.TypeError, `${name}() missing required argument '${params[0]}' (pos 1)`);
  names.forEach((key, i) => {
    const k = params.indexOf(key);
    if (k < 0) raise(T.TypeError, `${name}() got an unexpected keyword argument '${key}'`);
    if (k < pos.length) raise(T.TypeError, `argument for ${name}() given by name ('${key}') and position (${k + 1})`);
    args[k] = values[i];
  });
  return args;
}

// Interpret text before looking for a scalar's dtype attribute (np.str_).
function dtypeSpelling(x: any): any {
  // (a dtype with an empty shape, ('f8', ()), is that dtype)
  while (Array.isArray(x) && x.length === 2 && Obj.typeOf(x) === T.tuple && Obj.typeOf(x[1]) === T.tuple && !(x[1] as any).length) x = x[0];
  if (strLike(x)) return Obj.unbox(x);
  if (x instanceof Obj.PyBytes && !(x instanceof Obj.PyByteArray)) {
    try {
      return Ty.decode(x, "ascii");
    } catch (e) {
      if (Obj.isinstance(e, T.UnicodeDecodeError)) raise(T.TypeError, "data type not understood");
      throw e;
    }
  }
  return x;
}

// The size and alignment of valid spellings the scalar reader cannot
// store. Use the same checks for a standalone dtype and a record field.
function extraLayout(x: string): [number, number, string] | undefined {
  const s = /^[<>=|]/.test(x) ? x.slice(1) : x;
  // A signed decimal C int after the type code. Negative sizes, overflow
  // and trailing junk are invalid, even for types we don't implement.
  const width = /^([SVU])(?:[ \t-\r]*([+-]?\d+))?$/.exec(s);
  if (width) {
    const unit = width[1] === "U" ? 4 : 1;
    const size = Number(width[2] ?? 0) * unit;
    if (size >= 0 && size <= 0x7fffffff) return [size, unit, width[1]];
  }
  if (s === "c") return [1, 1, "S"];
  if (x === "bytes" || x === "bytes_") return [0, 1, "S"];
  if (x === "void") return [0, 1, "V"];
  if (/^((bytes|void|str|object|u?int)0|bool8)$/.test(x)) raise(T.TypeError, `Alias '${x}' was removed in NumPy 2.0. Use a name without a digit at the end.`);
  if (/^[<>=|]?(M8|m8|M|m|datetime64|timedelta64)(\[(\d*)(Y|M|W|D|h|m|s|ms|us|\u03bcs|ns|ps|fs|as|generic)\])?$/.test(x)) return [8, 8, "M"];
  const metadata = /^(?:M8?|m8?|datetime64|timedelta64)(\[([^\]]*)\])$/.exec(s);
  if (metadata) {
    const [, text, unit] = metadata;
    if (/^\d*$/.test(unit)) raise(T.TypeError, `Invalid datetime metadata string "${text}"${unit ? " at position " + (unit.length + 1) : ""}`);
    raise(T.TypeError, `Invalid datetime unit in metadata string "${text}"`);
  }
  // Type codes only after an order prefix, never a name like '>int32'.
  if (s === "b") return [1, 1, s];
  if (/^[hH]$/.test(s) || x === "ushort") return [2, 2, s];
  if (/^[iI]$/.test(s) || x === "uintc") return [4, 4, s];
  if (/^([LQnNpP]|O(?:[ \t-\r]*\+?0*[48])?)$/.test(s) || x === "ulong" || x === "ulonglong") return [8, 8, s];
  if (s === "T") return [16, 8, s];
  const code = /^([iufcb])[ \t-\r]*\+?(\d+)$/.exec(s);
  if (code && ALIASES[code[1] + Number(code[2])]) {
    const size = Number(code[2]);
    return [size, code[1] === "c" ? size / 2 : size, code[1]];
  }
}

// For validation only.
function scalarLayout(x: any) {
  if (anyArray(x)) raise(T.TypeError, "Cannot construct a dtype from an array");
  if (x === T.bytes || x === T.memoryview) return tuple([0, 1, false]);
  if (float16Type !== null && x === float16Type) return tuple([2, 2, false]);
  if (typeof x === "string") {
    const extra = extraLayout(x);
    if (extra) return tuple([extra[0], extra[1], extra[2].startsWith("O") || extra[2] === "T"]);
    if (/^([<>=|]?e|half|float16)$/.test(x)) return tuple([2, 2, false]);
    if (/^([<>=|]?g|longdouble|float128)$/.test(x)) return tuple([16, 16, false]);
    if (/^([<>=|]?G|clongdouble|complex256)$/.test(x)) return tuple([32, 16, false]);
  }
  const dt = typeof x === "string" && x.startsWith(">") ? toDtype(x) : anySpec(x);
  return tuple([dt.itemsize, dt.kind === "U" ? 4 : dt.kind === "c" ? dt.itemsize / 2 : dt.itemsize, dt.kind === "O"]);
}

function refuseFlexible(spec: string, bytes: boolean): never {
  return raise(T.NotImplementedError, `dtype '${spec}': ${bytes ? "bytes" : "void"} arrays are not supported by sagebrush's numpy yet`);
}

// A field can itself be a valid but unsupported dtype (S7, >i2, ...). Check the
// whole description, including later fields and offsets, before refusing it.
function compoundSpec(x: any): boolean {
  return Array.isArray(x) || x instanceof Obj.PyDict || (typeof x === "string" && (x.includes(",") || /^[<>=|]?(?:[0-9]|\(\))/.test(x)));
}
function dtypeLayout(x: any, align = false): [number, number, boolean] {
  return Obj.callObj(Obj.getattr(Obj.hooks.importModule("numpy._dtype_checks"), "layout"), [x, align]);
}
function refuseCompound(x: any, align = false): never {
  dtypeLayout(x, align);
  const subarray = Obj.typeOf(x) === T.tuple || (typeof x === "string" && !x.replace(/\([^)]*\)/g, "").includes(","));
  const what = subarray ? "subarray dtype" : "structured dtype";
  return raise(T.NotImplementedError, `${what}${align ? " with align=True" : ""} is not supported yet`);
}

export function toDtype(x: any, dflt: DType | null = null): DType {
  x = settled(dtypeSpelling(x));
  if (x === null || x === undefined) {
    if (dflt) return dflt;
    return D.float64;
  }
  if (x instanceof DType) return x;
  if (anyArray(x)) raise(T.TypeError, "Cannot construct a dtype from an array");
  if (typeof x === "string") {
    // (one byte-order character, and only before a type code ('<i4', '>f8', '|b1', '=?'): never before a name
    // ('<int32') or another order character ('><i4'), which NumPy doesn't understand)
    const ordered = /^[<>=|]/.test(x);
    // (the size after a type code is read as C's strtol reads it: 'i 4', 'f +8' and 'i04' are 'i4', 'f8' and 'i4')
    // (a name that is known already skips that: random draws read their dtype on every call)
    const name = ordered ? x.slice(1) : x;
    const s = ALIASES[name] !== undefined ? name : name.replace(/^([biufc])[ \t-\r]*\+?0*(\d+)$/, "$1$2");
    const n = ordered && !/^[A-Za-z?]\d*$/.test(s) ? undefined : ALIASES[s];
    if (n === "float16") refuseF16(`dtype '${x}'`);
    // (NumPy's longdouble is x87 extended precision, 80 bits: not float64)
    if (n === "longdouble" || n === "clongdouble") return raise(T.NotImplementedError, `dtype '${x}': ${n} (extended precision) is not supported yet`) as never;
    if (n) return x.startsWith(">") ? withOrder(D[n], ">") : D[n];
    if (strSpec(x) !== null) strRefuse();
    if (compoundSpec(x)) refuseCompound(x);
    if (objSpec(x)) objRefuse();
    const extra = extraLayout(x);
    if (extra) {
      const kind = extra[2];
      if (kind === "U") strRefuse();
      if (kind === "S" || kind === "V") refuseFlexible(x, kind === "S");
      if (kind === "M") raise(T.NotImplementedError, `dtype '${x}': datetime64 and timedelta64 are not supported by sagebrush's numpy yet`);
      raise(T.NotImplementedError, `dtype '${x}' is not supported yet`);
    }
    raise(T.TypeError, `data type ${F.repr(x)} not understood`);
  }
  if (compoundSpec(x)) refuseCompound(x);
  const t = typeDtypes.get(x);
  if (t) return t;
  // (a class: NumPy's _convert_from_type, its dtype attribute read once)
  if (Obj.isType(x)) {
    const s = classSpec(x);
    if (s instanceof StrDType) strRefuse();
    if (s instanceof ObjDType) objRefuse();
    return s;
  }
  if (strSpec(x) !== null) strRefuse();
  if (objSpec(x)) objRefuse();
  const dt = dtypeAttr(x);
  if (dt instanceof DType) return dt;
  if (dt instanceof StrDType) strRefuse();
  if (dt instanceof ObjDType) objRefuse();
  return raise(T.TypeError, `Cannot interpret '${F.repr(x)}' as a data type`);
}

// NumPy's 'same_kind' casting, an in-place operator's: a safe cast, or one to the same kind or a higher one
// (b < u < i < f < c: float64 into float32, as NumPy's `a *= b` does, but not float into int)
function sameKind(from: DType, to: DType): boolean {
  const order = { b: 0, u: 1, i: 2, f: 3, c: 4 } as Record<Kind, number>;
  return promote(from, to) === to || order[from.kind] <= order[to.kind];
}

// The common type of two dtypes (np.result_type for arrays).
function promote(a: DType, b: DType): DType {
  a = a.native ?? a;
  b = b.native ?? b;
  if (a === b) return a;
  const order = { b: 0, i: 1, u: 1, f: 2, c: 3 } as Record<Kind, number>;
  if (order[a.kind] < order[b.kind]) [a, b] = [b, a];
  // now a is at least as "high" a kind as b
  if (a.kind === "c") {
    if (b.kind === "c") return a.rank >= b.rank ? a : b;
    if (b.kind === "f") return b.rank > a.rank ? D.complex128 : a;
    if (b.isInt) return b.itemsize >= 4 || a.rank >= 4 ? D.complex128 : a; // int8/16 + complex64 -> complex64
    return a;
  }
  if (a.kind === "f") {
    if (b.kind === "f") return a.rank >= b.rank ? a : b;
    if (b.isInt) return b.itemsize <= 2 && a === D.float32 ? D.float32 : D.float64;
    return a;
  }
  if (a.isInt && b.isInt) {
    if (a.kind === b.kind) return typeNum(a) >= typeNum(b) ? a : b;
    const [s, u] = a.kind === "i" ? [a, b] : [b, a];
    if (u.itemsize < s.itemsize) return s;
    if (u.itemsize === 8) return D.float64;
    return [D.int16, D.int32, D.int64][[1, 2, 4].indexOf(u.itemsize)] ?? D.int64;
  }
  return a; // int with bool
}

// The common type of several dtypes, as NumPy's PyArray_PromoteDTypeSequence: not a pairwise fold (int8, uint16
// and float32 is float32, where (int8 + uint16) + float32 would be float64) but the dtype NumPy numbers last
// (bool, int8, uint8, ..., uint64, float32, float64, complex64, complex128) promoted with each of the others, then
// those results promoted together; the same in any order
const typeNum = (d: DType | StrDType | ObjDType) => "?bBhHiIlLqQfdgFDGOSUV".indexOf(d.char);
function promoteSeq(dts: DType[]): DType {
  if (dts.length < 3 || dts.some((d) => typeNum(d) < 0)) return dts.reduce((r, d) => promote(r, d));
  const main = dts.reduce((m, d) => (typeNum(d) > typeNum(m) ? d : m));
  return dts.map((d) => promote(main, d)).reduce((r, d) => promote(r, d));
}

// A Python scalar's dtype and value, if x is one ("weak": it adapts to arrays).
// (big: a Python int's exact value, when it is a bigint)
type Weak = { kind: "b" | "i" | "f" | "c"; v: number; im?: number; dt: DType | null; inexact?: boolean; big?: bigint; f32?: number; cw?: Uint32Array };
function pyScalar(x: any, exactWide = false): Weak | null {
  if (typeof x === "boolean") return { kind: "b", v: +x, dt: null };
  if (typeof x === "number") return Number.isInteger(x) ? { kind: "i", v: x, dt: null } : { kind: "f", v: x, dt: null };
  if (typeof x === "bigint") {
    // (one past a double's range is Infinity: inexact, without converting
    // back; the range checks name it later)
    const n = Number(x);
    return { kind: "i", v: n, dt: null, inexact: !Number.isFinite(n) || BigInt(n) !== x, big: x };
  }
  if (x instanceof Obj.FloatBox) return { kind: "f", v: x.v, dt: null };
  if (x instanceof PyComplex) return { kind: "c", v: x.re, im: x.im, dt: scalarDt(Obj.typeOf(x)) ?? null, cw: (x as any).$cw };
  if (x instanceof Obj.PrimBox) {
    const dt = scalarDt(Obj.typeOf(x)) ?? null; // a NumPy scalar keeps its dtype
    const s = pyScalar(x.$v);
    // (an int64 or uint64 scalar holds its Python int exactly; one a double
    // does not hold enters no array, refused, never rounded)
    if (s && dt && isWide(dt) && s.inexact && !exactWide) wideRefuse(dt);
    if (s && dt) s.dt = dt;
    // (a float32 NaN's bits, pyScalarOf's)
    if (s && (x as any).$f32 !== undefined) s.f32 = (x as any).$f32;
    return s;
  }
  if (x !== null && typeof x === "object" && x.$npscalar !== undefined) {
    // np.bool_ / np.complex128 (not float/int subclasses)
    const s = pyScalar(x.$npscalar);
    if (s) s.dt = scalarDt(Obj.typeOf(x)) ?? null;
    return s;
  }
  if (!isRational(x)) return null;
  const q = rationalScalar(x);
  // (an int64 no double holds exactly enters no array, as a NumPy integer's above)
  if (q !== null && q.inexact && !exactWide) wideRefuse(D.int64);
  return q;
}
// ------------------------------------------------------------------ Sage's Rational
// Rewritten from public sources: NumPy's manual, "The array interface protocol" (a typestr without data: the object
// assigned as a scalar into an array of no dimensions) and "Data type promotion in NumPy"; NEP 50; NumPy 2.4.4's
// ctors.c (PyArray_FromInterface) and array_coercion.c (PyArray_Pack), BSD-3-Clause; Sage's tutorial "Numerical
// Computing with Sage", page NumPy; answers printed by Sage 10.10.
// A Rational stands for an array of no dimensions, of a dtype of its own (never "weak"): int64 where its denominator is
// 1 and int64 holds it, object where it is an integer past that, float64 otherwise, whatever its size.
const rationalTypes = new WeakMap<object, boolean>();
// (by the class, looked at once: nothing of the object is called)
function isRational(x: any): boolean {
  if (x === null || typeof x !== "object" || Array.isArray(x) || x instanceof NDArray || x instanceof Obj.FloatBox || x instanceof Obj.PrimBox) return false;
  const t = Obj.typeOf(x);
  let is = rationalTypes.get(t);
  if (is === undefined) {
    const module = "sage.rings.rational";
    is = t.$mro.some((c: any) => c.$tpName === `${module}.Rational`
      || (c.$name === "Rational" && (c.$dict.get("__module__") === module || Obj.getattr(c, "__module__", null) === module)));
    rationalTypes.set(t, is!);
  }
  return is!;
}
// (its value and dtype; null for an integer past int64, which no array of numbers holds)
function rationalPart(x: any, name: "numerator" | "denominator"): number | bigint {
  const v = Obj.callObj(Obj.getattr(x, name), []), u = Obj.unbox(v);
  return typeof u === "number" || typeof u === "bigint" ? u : (Obj.unbox(Ty.intCall(v)) as number | bigint);
}
function rationalScalar(x: any): Weak | null {
  if (Number(rationalPart(x, "denominator")) !== 1) return { kind: "f", v: rationalFloat(x), dt: D.float64 };
  const n = rationalPart(x, "numerator");
  if (Number.isSafeInteger(n)) return { kind: "i", v: n as number, dt: D.int64 };
  const big = BigInt(n), v = Number(big);
  if (big < I64MIN || big > I64MAX) return null;
  return { kind: "i", v, dt: D.int64, inexact: BigInt(v) !== big, big };
}
// (float() of it; one past the doubles is an infinity, as Sage's)
function rationalFloat(x: any): number {
  try {
    return toNum(Obj.callObj(T.float, [x]));
  } catch (e) {
    if (!Obj.isinstance(e, T.OverflowError)) throw e;
    return O.truth(O.richCompare(x, 0, "__lt__")) ? -Infinity : Infinity;
  }
}
const pastInt64 = (x: any): boolean => isRational(x) && rationalScalar(x) === null;
// ------------------------------------------------------------------ Sage's Integer
// From answers printed by Sage 10.10: an Integer that int64 does not hold is an object to NumPy, an array of one an
// object array, computed with by its own operators and methods; Python's int is uint64 up to 2**64 - 1. Here Sage's
// Integer is Python's int, with Sage's methods: in a session of Sage's, each int follows Integer's rule.
const sageInts = (): boolean => Obj.lookupType(T.int, "is_prime") !== undefined;
// (a Python int NumPy makes an object of)
const objectInt = (x: any): boolean => typeof x === "bigint" && (x < I64MIN || x > U64MAX || (x > I64MAX && sageInts()));
const sageGlobal = (name: string): any => Obj.getattr(Obj.hooks.importModule("sage_all"), name);
// (an operator of the object loop: in a session of Sage's the quotient of two ints is Sage's, exact)
const objOp = (u: any, v: any, py: string): any => {
  if ((py === "truediv" || py === "pow") && O.isPyInt(u) && O.isPyInt(v) && (py === "truediv" || v < 0) && sageInts()) {
    return Obj.callObj(sageGlobal("_intdiv"), py === "pow" ? [1, O.pow(u, O.neg(v))] : [u, v]);
  }
  return O.binaryDunder(u, v, py);
};
// (its array, cast to dt as NumPy casts an array: an integer wraps, a fraction is cut)
function rationalArray(w: Weak, dt: DType): NDArray {
  const r = empty([], w.kind === "i" ? dt : D.float64);
  r.data[0] = w.kind === "i" ? wideItemTo(dt, scalarBig(w)) : w.v;
  return asarray(r, dt);
}
// (an operand read once, where an operator or a ufunc receives it: a Rational as its array of no dimensions, or, beside
// no array, as NumPy's scalar of that dtype. One no int64 array holds, past int64 or past the doubles' exact integers,
// stays itself, and so does any other value)
function readRational(x: any, scalar = false): any {
  if (!isRational(x)) return x;
  const w = rationalScalar(x);
  if (w === null || w.inexact) return x;
  if (scalar) return scalarCtors[scalarName(w.dt!)] === undefined ? x : pyScalarOf(w.dt!, [w.v], 0);
  const r = empty([], w.dt!);
  r.data[0] = w.v;
  return r;
}

// NEP 50: a Python scalar takes the array's dtype when it fits its kind.
function weakType(arr: DType, w: Weak): DType {
  arr = arr.native ?? arr;
  if (w.dt) return promote(arr, w.dt);
  switch (w.kind) {
    case "b":
      return arr;
    case "i":
      return arr.kind === "b" ? D.int64 : arr;
    case "f":
      return arr.kind === "f" || arr.kind === "c" ? arr : D.float64;
    case "c":
      return arr.kind === "c" ? arr : arr === D.float32 ? D.complex64 : D.complex128;
  }
}
const scalarDtype = (w: Weak): DType => w.dt ?? { b: D.bool, i: D.int64, f: D.float64, c: D.complex128 }[w.kind];

// ------------------------------------------------------------------ ndarray

// NumPy's NPY_MAXDIMS: no array has more dimensions, each way of making one refusing with its own message
const MAX_DIMS = 64;
function tooManyDims(n: number | bigint): never {
  return raise(T.ValueError, `maximum supported dimension for an ndarray is currently ${MAX_DIMS}, found ${n}`) as never;
}

// (the storage of arrays whose strides were rounded: a view of one, its strides copied without their exact values, has
// a stride past 2**53 refused, where elsewhere such a stride is a double's exact integer)
const ROUNDED_STRIDES = new WeakSet<object>();
// A mutable exporter can replace its storage even on same-length slice
// assignment. Views of a particular typed array share one resolver.
type MutableBuffer = Obj.PyByteArray | PyArray;
const mutableStorage = new WeakMap<object, { owner: MutableBuffer; current: () => any }>();
// (whether any array was made over such an exporter yet: until then making an array looks nothing up)
let mutableExporters = false;
export class NDArray {
  constructor(
    public dt: DType,
    public data: any,
    public shape: number[],
    public strides: number[],
    public offset = 0,
    public base: NDArray | null = null,
  ) {
    if (shape.length > MAX_DIMS) tooManyDims(shape.length);
    if ((strides as any).rounded) ROUNDED_STRIDES.add(data);
    if (mutableExporters) {
      const live = mutableStorage.get(data);
      if (live) Object.defineProperty(this, "data", { get: live.current });
    }
  }
  // read-only (broadcast_to's views, and views of them; flags.writeable =
  // False): writes raise
  ro = false;
  // (a read-only array that can never be made writeable: frombuffer of
  // bytes, whose memory NumPy may not write; NumPy's base, the bytes)
  fixedRO = false;
  bufBase: any = null;
  // Explicitly cleared ALIGNED, separate from the physical address check.
  unaligned = false;
  get size(): number {
    let n = 1;
    for (const s of this.shape) n *= s;
    return n;
  }
  get ndim(): number {
    return this.shape.length;
  }
  isC(): boolean {
    // an empty array is contiguous whatever its strides, as NumPy's flags
    if (this.size === 0) return true;
    let want = 1;
    for (let d = this.shape.length - 1; d >= 0; d--) {
      if (this.shape[d] !== 1 && this.strides[d] !== want) return false;
      want *= this.shape[d];
    }
    return true;
  }
}

const cStrides = (shape: number[]): number[] => {
  const st = new Array(shape.length);
  let s = 1;
  for (let d = shape.length - 1; d >= 0; d--) {
    st[d] = s;
    s *= shape[d];
  }
  return keepExact(st, shape, false, false);
};
// (a freshly allocated array's strides: C order, or all 0 when it has no elements, as NumPy's np.empty(0) and
// np.zeros((0, 3)); a view or a reshape keeps its own)
const allocStrides = (shape: number[]): number[] => (prod(shape) === 0 ? shape.map(() => 0) : cStrides(shape));
// (a result NumPy allocates in its final shape, which the runtime made by reshaping its own: a reduction's keepdims
// result, a matrix product's squeezed one; an empty one gets a fresh array's all-zero strides, not the reshape's)
const freshResult = (r: NDArray): NDArray => (r.size === 0 && r.ndim ? new NDArray(r.dt, r.data, r.shape.slice(), allocStrides(r.shape)) : r);
// Strides past 2**53 (an array with no elements can have them: np.zeros(0).reshape((0, d, d)) has d * d) may not be a
// double's integers: their exact values, in BigInt, are kept on the strides array (its `exact`) for the strides
// attribute, which refuses a stride past 2**53 without them, never rounding it. f: Fortran order; skipZero: a
// dimension of size 0 not multiplied in (NumPy's _array_fill_strides)
// (an array's strides exactly: their exact values where kept, else the doubles' own integers; null where a stride past
// 2**53 may have been rounded and its exact value is lost)
function exStrides(a: NDArray): bigint[] | null {
  const ex: bigint[] | undefined = (a.strides as any).exact;
  if (ex !== undefined) return ex;
  if (a.strides.some((v) => Math.abs(v) > Number.MAX_SAFE_INTEGER) && ROUNDED_STRIDES.has(a.data)) return null;
  return a.strides.every(Number.isInteger) ? a.strides.map((v) => BigInt(v)) : null;
}
// (strides from exact values: the doubles, with the exact values kept where one is past 2**53)
function fromExact(ex: bigint[]): number[] {
  const st = ex.map((e) => Number(e));
  if (st.every((v) => Math.abs(v) <= Number.MAX_SAFE_INTEGER)) return st;
  (st as any).exact = ex;
  if (ex.some((e, i) => e !== BigInt(st[i]))) (st as any).rounded = true;
  return st;
}
// (a copy of strides keeping their exact values)
function keepStrides(st: number[]): number[] {
  const c = st.slice();
  if ((st as any).exact !== undefined) (c as any).exact = (st as any).exact;
  return c;
}
function keepExact(st: number[], dims: readonly number[], f: boolean, skipZero: boolean): number[] {
  if (st.every((v) => Math.abs(v) <= Number.MAX_SAFE_INTEGER)) return st;
  const ex: bigint[] = new Array(dims.length);
  let s = 1n;
  for (let i = 0; i < dims.length; i++) {
    const d = f ? i : dims.length - 1 - i;
    ex[d] = s;
    if (!skipZero || dims[d] !== 0) s *= BigInt(dims[d]);
  }
  (st as any).exact = ex;
  if (ex.some((e, i) => e !== BigInt(st[i]))) (st as any).rounded = true;
  return st;
}
const prod = (a: number[]) => a.reduce((x, y) => x * y, 1);

// Every array's storage is admitted before it is allocated (empty, which
// every constructor uses; the hardening review's LIMIT-PR55-1): at most ARRAY_LIMITS.elements
// elements and ARRAY_LIMITS.bytes bytes, both inclusive, the bytes counting any
// scratch the caller reserves too. Counted exactly (BigInt), so no product
// overflows. Past intp it is NumPy's own ValueError, as NumPy refuses on any
// machine; past the caps, NumPy's MemoryError wording (_ArrayMemoryError).
// (one object, so a test can lower the caps to check the boundary cheaply)
// The bytes cap is a browser's: the browser byte cap remains 4 GiB; the element cap is this file's own index arithmetic's,
// everywhere, until that is audited.
export const ARRAY_LIMITS = { elements: 2 ** 32, bytes: 2 ** 32 };
// (on the person's own computer, heap.ts nativeHost: the desktop app's engine and the CLI, no byte cap, as in Sage or
// Magma: code uses the memory the computer has, the operating system the limit; the largest safe
// integer rather than Infinity, since the admission counts in BigInt)
if (nativeHost()) ARRAY_LIMITS.bytes = Number.MAX_SAFE_INTEGER;
// NumPy's limit on an array's size (PyArray_NewFromDescr's): itemsize times the product of the nonzero dimensions past
// the largest intp, so a shape with a zero dimension can still be too big, as NumPy's
const INTP_MAX = 2n ** 63n - 1n;
// (its one loop over the dimensions, first to last, a zero skipped: a negative one refused where it is met, and the
// running product past intp where it is met, so (2**40, 2**40, -1) is too big and (2**62, -1) negative, as NumPy's)
function arrayTooBig(shape: readonly (number | bigint)[], itemsize: number): void {
  let bytes = BigInt(itemsize);
  for (const d0 of shape) {
    const d = BigInt(d0);
    if (d === 0n) continue;
    if (d < 0n) raise(T.ValueError, "negative dimensions are not allowed");
    bytes *= d;
    if (bytes > INTP_MAX) raise(T.ValueError, "array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.");
  }
}
export function admitArray(shape: readonly (number | bigint)[], dt: DType, scratch = 0): void {
  // (NumPy's limit of 64 dimensions first, before any storage is asked for; then its dimensions' loop, arrayTooBig)
  if (shape.length > MAX_DIMS) tooManyDims(shape.length);
  // (the common case in plain numbers, exactly: every dimension a non-negative integer whose nonzero ones' product
  // in bytes, and the elements' with the scratch, stay below 2**53, within the limits; anything else, its message
  // included, is the exact BigInt path below)
  let nz = 1, cnt = 1, plain = true;
  for (const d of shape) {
    if (typeof d !== "number" || !Number.isInteger(d) || d < 0) {
      plain = false;
      break;
    }
    if (d) nz *= d;
    cnt *= d;
  }
  if (plain && nz * dt.itemsize < 2 ** 53 && cnt * dt.itemsize + scratch < 2 ** 53 && cnt <= ARRAY_LIMITS.elements
    && cnt * dt.itemsize + scratch <= ARRAY_LIMITS.bytes) return;
  arrayTooBig(shape, dt.itemsize);
  let n = 1n;
  for (const d of shape) n *= typeof d === "bigint" ? d : BigInt(d);
  const bytes = n * BigInt(dt.itemsize);
  if (n > BigInt(ARRAY_LIMITS.elements) || bytes + BigInt(scratch) > BigInt(ARRAY_LIMITS.bytes)) {
    const dims = shape.map((d) => String(typeof d === "bigint" ? d : BigInt(d)));
    raise(T.MemoryError, `Unable to allocate ${sizeString(bytes)} for an array with shape (${dims.join(", ")}${dims.length === 1 ? "," : ""}) and data type ${dt.name}`);
  }
}

// An operation's working memory: the outputs it makes and its scratch
// together (typed arrays, JS arrays of indices, WebAssembly buffers),
// admitted at its start, before any of them is allocated (the hardening review's
// LIMIT-PR55-3): at most ARRAY_LIMITS.bytes. `bytes` is computed from the
// operands' sizes, never less than what the operation allocates; an
// infinite or NaN estimate is refused too.
export function admitWork(bytes: number, what: string): void {
  if (bytes <= ARRAY_LIMITS.bytes) return;
  const need = Number.isFinite(bytes) ? sizeString(BigInt(Math.ceil(bytes))) : "an unbounded amount";
  raise(T.MemoryError, `${what} needs ${need} of working memory, more than Sagebrush's limit of ${sizeString(BigInt(ARRAY_LIMITS.bytes))}`);
}

// NumPy's _ArrayMemoryError._size_to_string: binary units, 3 significant
// digits (Python's "#.3g", which keeps a trailing point), whole bytes below 1 KiB
function sizeString(bytes: bigint): string {
  const units = ["bytes", "KiB", "MiB", "GiB", "TiB", "PiB", "EiB"];
  let unit = Math.floor(Math.max(bytes.toString(2).length - 1, 1) / 10);
  let v = Number(bytes) / 2 ** (unit * 10);
  if (Math.round(v) === 1024) {
    unit += 1;
    v /= 1024;
  }
  if (unit >= units.length) {
    v *= 2 ** ((unit - (units.length - 1)) * 10);
    unit = units.length - 1;
  }
  if (unit === 0) return `${v.toFixed(0)} ${units[unit]}`;
  let t = Math.round(v) < 1000 ? v.toPrecision(3) : v.toFixed(0);
  if (!t.includes(".")) t += ".";
  return `${t} ${units[unit]}`;
}

// (whether any byteStorage was made yet: until then every array's data is a typed array, and a loop asks nothing more)
let rawBytes = false;
// While elements are only moved between arrays of one dtype (moved, keepWide), a 64-bit integer that no double holds is
// read from bytes as a BigInt and stored from one, and a new int64 or uint64 array holds bytes, not doubles.
let moving = false;
export function moved<R>(f: () => R): R {
  const old = moving;
  moving = true;
  try {
    return f();
  } finally {
    moving = old;
  }
}
const isRawWide = (a: NDArray): boolean => rawBytes && isWide(a.dt) && a.data.raw !== undefined;
// f(), which only moves elements of arrs into new arrays: with an integer among them that no double holds, again, moved
function keepWide<R>(arrs: NDArray[], f: () => R): R {
  if (moving || !arrs.some(isRawWide)) return f();
  try {
    return f();
  } catch (refusal) {
    if (!Obj.isinstance(refusal, T.NotImplementedError)) throw refusal;
    try {
      return moved(f);
    } catch (e) {
      // (a BigInt met a double: more than a move)
      throw e instanceof TypeError ? refusal : e;
    }
  }
}
// The element loops address scalar components (two per complex number).
// Typed arrays cover aligned native storage. A DataView keeps the same
// indexing convention for swapped or unaligned storage and integer bytes
// where the runtime normally stores exact int64 values in doubles. Even
// odd byte strides are exact in element units (item sizes are powers of 2).
// constant: nothing can write the bytes (a bytes object's), so a native copy of 64-bit integers can be kept (constantCopy)
function byteStorage(dt: DType, raw: Uint8Array, constant = false): any {
  rawBytes = true;
  const width = dt.itemsize / (dt.cplx ? 2 : 1);
  const little = dt.order !== ">";
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const suffix = dt.kind === "f" || dt.cplx ? "Float" : dt.kind === "i" ? "Int" : "Uint";
  const name = (isWide(dt) ? "Big" : "") + suffix + 8 * width;
  const read = (dv as any)["get" + name].bind(dv);
  const write = (dv as any)["set" + name].bind(dv);
  const wide = isWide(dt);
  const get = (i: number): number => wide ? wideAt(dv, i * width, little, dt) : read(i * width, little);
  // (a 64-bit integer as its two halves: a double's integer modulo 2**32, then what is left of it)
  const put = wide ? (i: number, v: number | bigint) => {
    if (typeof v === "bigint") return dv.setBigUint64(i * width, BigInt.asUintN(64, v), little);
    dv.setUint32(i * width + (little ? 0 : 4), v, little);
    dv.setUint32(i * width + (little ? 4 : 0), Math.floor(v / 4294967296), little);
  } : (i: number, v: number) => write(i * width, v, little);
  const length = Math.floor(raw.byteLength / width);
  return new Proxy({
    buffer: raw.buffer, byteOffset: raw.byteOffset, BYTES_PER_ELEMENT: width, length,
    // (the bytes, for loopArray, which reads them in bulk)
    raw: dv, little, constant,
    // The gather and mask paths copy floating-point bits, including
    // signaling NaNs. Both ends must use the same number of words.
    words: dt.kind === "f" || dt.cplx ? () => byteStorage(withOrder(D.uint32, dt.order), raw) : undefined,
    sort() {
      admitArray([length], dt);
      const sorted = new dt.ctor(length);
      for (let i = 0; i < length; i++) sorted[i] = get(i);
      sorted.sort();
      for (let i = 0; i < length; i++) put(i, sorted[i]);
    },
    fill(v: number) {
      for (let i = 0; i < length; i++) put(i, v);
    },
    set(src: ArrayLike<number>, start = 0) {
      for (let i = 0; i < src.length; i++) put(start + i, src[i]);
    },
    subarray(start: number, end = length) {
      return byteStorage(dt, raw.subarray(start * width, end * width));
    },
  }, {
    // (an index outside the storage reads undefined and stores nothing, as a typed array's)
    get(target, key) {
      if (typeof key !== "string" || Number.isNaN(+key)) return (target as any)[key];
      const i = +key;
      return i >= 0 && i < length ? get(i) : undefined;
    },
    set(_target, key, v) {
      const i = Number(key);
      if (i >= 0 && i < length) put(i, v);
      return true;
    },
  });
}
// A 64-bit integer at byte p as the double that is exactly it, or refused (admitWide): below 2**53 from its two halves,
// without a BigInt
function wideAt(dv: DataView, p: number, little: boolean, dt: DType): number {
  const h = p + (little ? 4 : 0), l = p + (little ? 0 : 4);
  const hi = dt.kind === "i" ? dv.getInt32(h, little) : dv.getUint32(h, little);
  if (hi >= -2097152 && hi < 2097152) return hi * 4294967296 + dv.getUint32(l, little);
  const v = dt.kind === "i" ? dv.getBigInt64(p, little) : dv.getBigUint64(p, little);
  return moving && BigInt(Number(v)) !== v ? (v as any) : admitWide(v, dt);
}
// (64-bit integers in bulk: n of them from element p, step apart, into out at q)
function wideReader(dv: DataView, little: boolean, dt: DType) {
  const slow = (out: Float64Array, p: number, step: number, n: number, q: number) => {
    for (let i = 0; i < n; i++) out[q + i] = wideAt(dv, (p + i * step) * 8, little, dt);
  };
  if (!little || dv.byteOffset % 4 || !LITTLE_ENDIAN) return slow;
  // (aligned halves, read as they lie)
  const len = Math.floor(dv.byteLength / 4), lo = new Uint32Array(dv.buffer, dv.byteOffset, len);
  const hi = dt.kind === "i" ? new Int32Array(dv.buffer, dv.byteOffset, len) : lo;
  return (out: Float64Array, p: number, step: number, n: number, q: number) => {
    if (!Number.isInteger(2 * p) || !Number.isInteger(2 * step)) return slow(out, p, step, n, q);
    const done = halves(lo, hi, 2 * p, 2 * step, n, out, q);
    if (done < n) slow(out, p + done * step, step, n - done, q + done);
  };
}
function halves(lo: Uint32Array, hi: Uint32Array | Int32Array, p: number, step: number, n: number, out: Float64Array, q: number): number {
  for (let i = 0; i < n; i++, p += step) {
    const h = hi[p + 1];
    if (!(h >= -2097152 && h < 2097152)) return i;
    out[q + i] = h * 4294967296 + lo[p];
  }
  return n;
}
const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
// The 64-bit integers of storage nothing can write as doubles, read once and kept with it: a whole array's repeated
// reads then cost what a native array's do. null where one of them is no double's integer.
const constantCopies = new WeakMap<DataView, Float64Array | null>();
function constantCopy(dv: DataView, little: boolean, dt: DType): Float64Array | null {
  let c = constantCopies.get(dv);
  if (c !== undefined) return c;
  const n = Math.floor(dv.byteLength / 8);
  admitArray([n], dt);
  c = new Float64Array(n);
  const read = wideReader(dv, little, dt);
  try {
    for (let i = 0; i < n; i += 1024) {
      read(c, i, 1, Math.min(1024, n - i), i);
      O.pollInterrupt();
    }
  } catch (e) {
    if (!Obj.isinstance(e, T.NotImplementedError)) throw e;
    c = null;
  }
  constantCopies.set(dv, c);
  return c;
}
// The runs a walks in memory order, outermost stride first, an axis a value is repeated along (stride 0) taken once:
// f(p, step, n, q), n elements from p, step apart, the q-th and on of the walk; the strides of a C-contiguous array
// of the elements walked, laid out as a (its axes in a's order, each in a's direction), its offset and its size
function eachRun(a: NDArray, f: ((p: number, step: number, n: number, q: number) => void) | null): { strides: number[]; offset: number; size: number } {
  const strides = a.shape.map(() => 0);
  if (a.size === 0) return { strides, offset: 0, size: 0 };
  const axes = a.shape.map((_, i) => i).filter((i) => a.strides[i] !== 0)
    .sort((i, j) => Math.abs(a.strides[j]) - Math.abs(a.strides[i]) || i - j);
  let size = 1, offset = 0, start = a.offset;
  const dims: number[] = [], steps: number[] = []; // (innermost first, runs that meet joined)
  for (let k = axes.length - 1; k >= 0; k--) {
    const i = axes[k], n = a.shape[i], back = a.strides[i] < 0, step = Math.abs(a.strides[i]);
    strides[i] = back ? -size : size;
    if (n === 1) continue;
    if (back) {
      offset += (n - 1) * size;
      start -= (n - 1) * step;
    }
    size *= n;
    const last = dims.length - 1;
    if (last >= 0 && step === steps[last] * dims[last]) dims[last] *= n;
    else {
      dims.push(n);
      steps.push(step);
    }
  }
  if (f) {
    const n = dims[0] ?? 1, step = steps[0] ?? 1;
    // (in pieces of 1024 elements, Stop polled after each, as loop1 polls)
    loop1(dims.slice(1).reverse(), steps.slice(1).reverse(), start, (p, k) => {
      for (let i = 0; i < n; i += 1024) {
        f(p + i * step, step, Math.min(1024, n - i), k * n + i);
        O.pollInterrupt();
      }
    });
  }
  return { strides, offset, size };
}
// Whether a bool array may hold a byte other than 0 and 1: only once one is made over memory something else writes.
let foreignBools = false;
// (an object array's elements as doubles, each int checked first; null where they aren't all real numbers)
function objFloats(a: ObjArray, check: (x: any, w: Weak) => void): NDArray | null {
  const xs = empty(a.shape, D.float64);
  let numbers = true;
  loop1(a.shape, a.strides, a.offset, (p, k) => {
    const x = a.data[p], w = numbers && !isRational(x) ? pyScalar(x, true) : null;
    if (w === null || w.kind === "c") return void (numbers = false);
    if (w.kind === "i") check(x, w);
    xs.data[k] = w.v;
  });
  return numbers ? xs : null;
}
// (an object array where numbers are asked for: in a session of Sage's, where a large integer alone makes one, its
// numbers; Sage 10.10 raises a TypeError)
function objNumbers(a: ObjArray): NDArray {
  return (sageInts() ? objFloats(a, (_, w) => {
    if (!Number.isFinite(w.v)) raise(T.OverflowError, "int too large to convert to float");
  }) : null) ?? objRefuse();
}
// The array a loop reads for a, its values as the loops take them. Integers in a buffer's own bytes (64-bit ones, which
// the runtime keeps as doubles, swapped or misaligned ones) are read in bulk into native storage, in the machine's
// byte order; bools with bytes other than 0 and 1 become 0 and 1, as NumPy's loops read them (its copies keep the
// bytes: sort, take, where and concatenate read a itself). Any other array is a itself. The copy is laid out as a, so
// a result in a's order is as before. It is for reading alone: never a view, a target or what a function returns.
function loopArray(a: NDArray): NDArray {
  if (moving && isRawWide(a)) return nativeOrSelf(a);
  const dt = a.dt;
  if (dt.kind === "b") {
    if (!foreignBools) return a;
    const d = a.data;
    let canon = true;
    eachRun(a, (p, step, n) => {
      if (canon) for (let i = 0; i < n; i++) if (d[p + i * step] > 1) canon = false;
    });
    if (canon) return a;
    return compactCopy(a, dt, (out, p, step, n, q) => {
      for (let i = 0; i < n; i++) out[q + i] = d[p + i * step] ? 1 : 0;
    });
  }
  if (!rawBytes || !dt.isInt) return a;
  const { raw: dv, little, constant } = a.data as { raw?: DataView; little: boolean; constant: boolean };
  if (dv === undefined) return a;
  const w = dt.itemsize, u = dt.kind === "u";
  if (w === 8) {
    if (constant && a.size * 64 >= dv.byteLength && Number.isInteger(a.offset) && a.strides.every(Number.isInteger)) {
      const kept = constantCopy(dv, little, dt);
      if (kept !== null) return new NDArray(D[scalarName(dt)], kept, a.shape, a.strides, a.offset);
    }
    return compactCopy(a, D[scalarName(dt)], wideReader(dv, little, dt));
  }
  return compactCopy(a, D[scalarName(dt)], (out, p, step, n, q) => {
    const b = p * w, s = step * w;
    if (w === 4) for (let i = 0; i < n; i++) out[q + i] = dv.getInt32(b + i * s, little);
    else if (w === 2) for (let i = 0; i < n; i++) out[q + i] = dv.getInt16(b + i * s, little);
    else for (let i = 0; i < n; i++) out[q + i] = u ? dv.getUint8(b + i * s) : dv.getInt8(b + i * s);
  });
}
function compactCopy(a: NDArray, dt: DType, read: (out: any, p: number, step: number, n: number, q: number) => void): NDArray {
  const { strides, offset, size } = eachRun(a, null);
  const out = empty([size], dt);
  eachRun(a, (p, step, n, q) => read(out.data, p, step, n, q));
  return new NDArray(dt, out.data, a.shape.slice(), strides, offset);
}
// (loopArray while moving: a itself where an integer of it is one no double holds)
function nativeOrSelf(a: NDArray): NDArray {
  moving = false;
  try {
    return loopArray(a);
  } catch (e) {
    if (!Obj.isinstance(e, T.NotImplementedError)) throw e;
    return a;
  } finally {
    moving = true;
  }
}
// (the same for a function whose result keeps its operand's bytes and dtype, a swapped one's byte order too: only the
// 64-bit integers in the machine's order, read in bulk)
const wideArray = (a: NDArray): NDArray => (isWide(a.dt) && a.dt.order !== ">" ? loopArray(a) : a);
function storage(dt: DType, n: number) {
  const data = new dt.ctor(dt.cplx ? 2 * n : n);
  return dt.order === ">" || (moving && isWide(dt)) ? byteStorage(dt, new Uint8Array(data.buffer)) : data;
}
// (x as m * 2 ** e with 0.5 <= |m| < 1, as C's frexp; a zero, an infinity and a NaN with e = 0)
const EXP_F = new Float64Array(1), EXP_U = new Uint32Array(EXP_F.buffer);
function splitExp(x: number): [number, number] {
  if (x === 0 || x - x !== 0) return [x, 0];
  EXP_F[0] = x;
  let e = (EXP_U[1] >>> 20) & 2047, by = 1022;
  if (!e) EXP_F[0] = x * 18014398509481984, e = (EXP_U[1] >>> 20) & 2047, by = 1076; // (a subnormal: times 2 ** 54)
  EXP_U[1] = (EXP_U[1] & 0x800fffff) | 0x3fe00000;
  return [EXP_F[0], e - by];
}
// (x * 2 ** e rounded once, as C's ldexp)
function scaleExp(x: number, e: number): number {
  const [m, k] = splitExp(x), n = k + e;
  if (n > 1024) return m < 0 ? -Infinity : Infinity;
  if (n < -1080) return m < 0 ? -0 : 0;
  return n > 1000 ? m * 2 ** 100 * 2 ** (n - 100) : n < -1000 ? m * 2 ** (n + 100) * 2 ** -100 : m * 2 ** n;
}
// (how many bits of a 32-bit integer are 1)
function bitsOf(v: number): number {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
export function empty(shape: number[], dt: DType): NDArray {
  admitArray(shape, dt);
  // (a 1-D array, the common small one: its strides made directly)
  if (shape.length === 1) {
    const n = shape[0];
    return new NDArray(dt, storage(dt, n), [n], [n === 0 ? 0 : 1]);
  }
  const n = prod(shape);
  return new NDArray(dt, storage(dt, n), shape.slice(), allocStrides(shape));
}

// Store a JS number into an array of dtype dt (truncating and wrapping as C does).
// ------------------------------------------------------------------ int64 exactness
// Sagebrush's int64 and uint64 arrays hold doubles. A value they hold is an
// integer a double represents exactly (2**62 and -2**63 are; 2**53 + 1 is
// not). A result is kept only when it is exact: inside the safe range
// (|v| < 2**53) a correctly rounded add, subtract or multiply is; outside it,
// or from inputs outside it, the result is computed exactly (BigInt) and
// wrapped as NumPy wraps, then kept if a double holds the wrapped value
// exactly, else refused, never rounded (BigInt64 storage is the later
// numpy stream)
const isWide = (d: DType): boolean => d.isInt && d.ctor === Float64Array;
function wideRefuse(d: DType): never {
  return raise(T.NotImplementedError, `${d.name} values beyond 2**53 are not supported yet`);
}
const MASK64 = (1n << 64n) - 1n;
const babs = (a: bigint): bigint => (a < 0n ? -a : a);
const bgcd = (a: bigint, b: bigint): bigint => {
  while (b !== 0n) [a, b] = [b, a % b];
  return babs(a);
};
const bdiv = (a: bigint, b: bigint): bigint => {
  if (b === 0n) return 0n;
  const q = a / b;
  return (a % b !== 0n) && ((a < 0n) !== (b < 0n)) ? q - 1n : q;
};
const BIG_OPS: Record<string, (a: bigint, b: bigint) => bigint> = {
  add: (a, b) => a + b,
  subtract: (a, b) => a - b,
  multiply: (a, b) => a * b,
  square: (a) => a * a,
  floor_divide: bdiv,
  remainder: (a, b) => (b === 0n ? 0n : a - bdiv(a, b) * b),
  fmod: (a, b) => (b === 0n ? 0n : a % b),
  gcd: bgcd,
  lcm: (a, b) => (a === 0n || b === 0n ? 0n : babs(a / bgcd(a, b) * b)),
  bitwise_and: (a, b) => a & b,
  bitwise_or: (a, b) => a | b,
  bitwise_xor: (a, b) => a ^ b,
  left_shift: (a, b) => (b < 0n || b >= 64n ? 0n : a << b),
  right_shift: (a, b) => (b < 0n || b >= 64n ? (a < 0n ? -1n : 0n) : a >> b),
  maximum: (a, b) => (a > b ? a : b),
  minimum: (a, b) => (a < b ? a : b),
  fmax: (a, b) => (a > b ? a : b),
  fmin: (a, b) => (a < b ? a : b),
  // (modulo 2**64 as it goes: a huge exponent stays cheap)
  power: (a, b) => {
    let r = 1n, x = a & MASK64, e = b;
    while (e > 0n) {
      if (e & 1n) r = (r * x) & MASK64;
      x = (x * x) & MASK64;
      e >>= 1n;
    }
    return r;
  },
};
const wrap64 = (d: DType, b: bigint) => d.kind === "u" ? BigInt.asUintN(64, b) : BigInt.asIntN(64, b);
// (a 64-bit integer exactly as a double, or undefined)
function exact64(d: DType, b: bigint): number | undefined {
  const w = wrap64(d, b);
  const n = Number(w);
  return BigInt(n) === w ? n : undefined;
}
// r: op's result for x and y as computed in doubles
// (the one fast case: a signed add, subtract or multiply whose inputs and
// result are all safe integers, exact as correctly rounded; everything
// else, uint64 always, exactly in BigInt and certified)
const FAST_WIDE = new Set(["add", "subtract", "multiply"]);
function wideExact(d: DType, op: string, r: number, x: number, y: number): number {
  if (d.kind === "i" && FAST_WIDE.has(op) && Number.isSafeInteger(r) && Number.isSafeInteger(x) && Number.isSafeInteger(y)) return r;
  const g = BIG_OPS[op];
  if (g === undefined || !Number.isInteger(x) || !Number.isInteger(y)) return wideRefuse(d);
  return exact64(d, g(BigInt(x), BigInt(y))) ?? wideRefuse(d);
}
// (a sum's adder in int64 or uint64: a partial sum in the safe range kept as it is (in uint64 a negative one, from a
// float operand's negative element, is congruent to NumPy's wrapped value modulo 2**64, and the store wraps it once);
// past the safe range computed exactly and wrapped, or refused, as wideExact)
function wideAdd(d: DType): (x: number, y: number) => number {
  return (x, y) => {
    const r = x + y;
    return Number.isSafeInteger(r) && Number.isSafeInteger(x) && Number.isSafeInteger(y) ? r : wideExact(d, "add", r, x, y);
  };
}
function allNonNeg(a: NDArray): boolean {
  let ok = true;
  loop1(a.shape, a.strides, a.offset, (p) => {
    if (a.data[p] < 0) ok = false;
  });
  return ok;
}
function allSafe(a: NDArray): boolean {
  const d = a.data;
  let ok = true;
  loop1(a.shape, a.strides, a.offset, (p) => {
    if (ok && !Number.isSafeInteger(d[p])) ok = false;
  });
  return ok;
}

function castNum(dt: DType, v: number): number {
  switch (dt.kind) {
    case "b":
      return v !== 0 ? 1 : 0;
    case "i":
    case "u":
      if (dt.ctor === Float64Array) {
        // (an int64 or uint64 store: an integer in its range (a float's
        // truncation is exact there); NaN, infinity or past the range
        // refused, where NumPy's cast is undefined; a negative uint64 the
        // wrapped value if a double holds it exactly)
        if (!Number.isFinite(v)) wideRefuse(dt);
        v = Math.trunc(v);
        if (dt.kind === "u") {
          if (v >= 18446744073709551616) wideRefuse(dt);
          return v >= 0 ? v + 0 : (exact64(dt, BigInt(v)) ?? wideRefuse(dt));
        }
        return v >= -9223372036854775808 && v < 9223372036854775808 ? v + 0 : wideRefuse(dt);
      }
      return Number.isFinite(v) ? Math.trunc(v) : dt.kind === "i" ? RANGE[dt.name][0] : 0;
    case "f":
      return dt.ctor === Float32Array ? Math.fround(v) : v;
    default:
      return v;
  }
}

// ------------------------------------------------------------------ strided loops

// Whether a is a whole dense array of dtype dt, for a loop over its data (signal.ts)
function dense(a: any, dt: DType): a is NDArray {
  return a instanceof NDArray && a.dt === dt && a.offset === 0 && a.isC() && a.data.length === a.size * (dt.cplx ? 2 : 1);
}

// Call f(physicalOffset, k) for every element in C order.
function loop1(shape: number[], st: number[], off: number, f: (p: number, k: number) => void) {
  const nd = shape.length;
  if (nd === 0) return f(off, 0);
  if (prod(shape) === 0) return;
  const last = nd - 1, L = shape[last], s = st[last];
  const idx = new Array(nd).fill(0);
  let base = off, k = 0;
  for (;;) {
    let p = base;
    for (let j = 0; j < L; j++, p += s) {
      f(p, k++);
      // (Stop, every 1024 elements)
      if ((k & 1023) === 0) O.pollInterrupt();
    }
    let d = nd - 2;
    for (; d >= 0; d--) {
      base += st[d];
      if (++idx[d] < shape[d]) break;
      base -= st[d] * shape[d];
      idx[d] = 0;
    }
    if (d < 0) return;
  }
}

export function loop2(shape: number[], s1: number[], o1: number, s2: number[], o2: number, f: (p1: number, p2: number, k: number) => void) {
  const nd = shape.length;
  if (nd === 0) return f(o1, o2, 0);
  if (prod(shape) === 0) return;
  const last = nd - 1, L = shape[last], i1 = s1[last], i2 = s2[last];
  const idx = new Array(nd).fill(0);
  let b1 = o1, b2 = o2, k = 0;
  for (;;) {
    let p1 = b1, p2 = b2;
    for (let j = 0; j < L; j++, p1 += i1, p2 += i2) f(p1, p2, k++);
    let d = nd - 2;
    for (; d >= 0; d--) {
      b1 += s1[d];
      b2 += s2[d];
      if (++idx[d] < shape[d]) break;
      b1 -= s1[d] * shape[d];
      b2 -= s2[d] * shape[d];
      idx[d] = 0;
    }
    if (d < 0) return;
  }
}

function loop3(shape: number[], s1: number[], o1: number, s2: number[], o2: number, s3: number[], o3: number, f: (p1: number, p2: number, p3: number, k: number) => void) {
  const nd = shape.length;
  if (nd === 0) return f(o1, o2, o3, 0);
  if (prod(shape) === 0) return;
  const idx = new Array(nd).fill(0);
  let b1 = o1, b2 = o2, b3 = o3, k = 0;
  const last = nd - 1, L = shape[last];
  for (;;) {
    let p1 = b1, p2 = b2, p3 = b3;
    for (let j = 0; j < L; j++, p1 += s1[last], p2 += s2[last], p3 += s3[last]) f(p1, p2, p3, k++);
    let d = nd - 2;
    for (; d >= 0; d--) {
      b1 += s1[d];
      b2 += s2[d];
      b3 += s3[d];
      if (++idx[d] < shape[d]) break;
      b1 -= s1[d] * shape[d];
      b2 -= s2[d] * shape[d];
      b3 -= s3[d] * shape[d];
      idx[d] = 0;
    }
    if (d < 0) return;
  }
}

// Strides of `a` broadcast to `shape` (0 along stretched or new axes).
function bstrides(a: NDArray, shape: number[]): number[] {
  const nd = shape.length, k = nd - a.ndim;
  const out = new Array(nd).fill(0);
  for (let d = 0; d < a.ndim; d++) {
    const n = a.shape[d];
    if (n === shape[k + d]) out[k + d] = n === 1 ? 0 : a.strides[d];
    else if (n === 1) out[k + d] = 0;
    else raise(T.ValueError, `operands could not be broadcast together with shapes ${shapeStr(a.shape)} ${shapeStr(shape)} `);
  }
  // (a stride kept exactly (keepExact) stays exact through the broadcast)
  const ex: bigint[] | undefined = (a.strides as any).exact;
  if (ex !== undefined) return fromExact(out.map((_, j) => (j < k || out[j] === 0 ? 0n : ex[j - k])));
  return out;
}
function broadcastShapes(...shapes: number[][]): number[] {
  return broadcastOr(shapes, () => raise(T.ValueError, `operands could not be broadcast together with shapes ${shapes.map(shapeStr).join(" ")} `));
}
// (an advanced index's arrays that don't broadcast together: NumPy's IndexError, in its words)
// (shown: the shapes the message lists, NumPy's leaving out an integer index's)
function broadcastIndexShapes(shapes: number[][], shown: number[][] = shapes): number[] {
  return broadcastOr(shapes, () => raise(T.IndexError, `shape mismatch: indexing arrays could not be broadcast together with shapes ${shown.map(shapeStr).join(" ")} `));
}
function broadcastOr(shapes: number[][], fail: () => never): number[] {
  const nd = Math.max(0, ...shapes.map((s) => s.length));
  const out = new Array(nd).fill(1);
  for (const s of shapes) {
    for (let d = 0; d < s.length; d++) {
      const j = nd - s.length + d, n = s[d];
      if (n === 1) continue;
      if (out[j] === 1) out[j] = n;
      else if (out[j] !== n) fail();
    }
  }
  return out;
}
// (a dimension as its exact integer: a double past 2**53 printed by BigInt, never as "4611686018427388000")
const dimStr = (d: number | bigint) => BigInt(d).toString();
const shapeStr = (s: readonly (number | bigint)[]) => (s.length === 1 ? `(${dimStr(s[0])},)` : `(${s.map(dimStr).join(",")})`);

// A contiguous copy in C order (or `a` itself when it already is one).
export function ascontig(a: NDArray): NDArray {
  if (a.isC() && a.offset === 0 && a.data.length === (a.dt.cplx ? 2 : 1) * a.size) return a;
  return copy(a);
}
export function copy(a: NDArray, dt: DType = a.dt): NDArray {
  // (a contiguous 1-D array in its own dtype, the common small one: its buffer's piece, bit for bit, a bool's bytes too;
  // one over a buffer's own bytes (byteStorage), a byte-swapped one, and a string or object array reaching here, are left
  // to what follows)
  if (dt === a.dt && dt.order !== ">" && a instanceof NDArray && a.shape.length === 1 && a.strides[0] === 1 && a.shape[0] > 0 && !(rawBytes && a.data.raw)) {
    admitArray(a.shape, dt);
    const w = dt.cplx ? 2 : 1, n = a.shape[0];
    return new NDArray(dt, a.data.slice(w * a.offset, w * (a.offset + n)), [n], [1]);
  }
  return isRawWide(a) && dt.name === a.dt.name ? keepWide([a], () => copied(a, dt)) : copied(a, dt);
}
function copied(a: NDArray, dt: DType): NDArray {
  const out = empty(a.shape, dt);
  assign(out, a);
  return out;
}

// A view inherits its source's read-only and warn-on-write flags.
const warnOnWrite = new WeakSet<object>();
/** A store into it warns first (np.broadcast_arrays' results). */
export const warnsOnWrite = (a: NDArray): boolean => warnOnWrite.has(a);
function viewOf(v: NDArray, a: NDArray): NDArray {
  v.ro = a.ro;
  v.fixedRO = a.fixedRO;
  if (warnOnWrite.has(a)) warnOnWrite.add(v);
  return scalarMethod(a, v);
}
function orderArg(v: any, strict = true): string {
  if (v === null || v === undefined) return "K";
  // np.copy historically accepts non-string positional arguments.
  if (!strict && !strLike(v) && !(v instanceof Obj.PyBytes)) return "K";
  const o = optionText(v, "order").toUpperCase();
  if (o.length !== 1 || !"CFAK".includes(o)) raise(T.ValueError, `order must be one of 'C', 'F', 'A', or 'K' (got ${F.repr(v)})`);
  return o;
}

// Resolve coordinates relative to the exporter, including when the
// original buffer is a slice. Keep native typed arrays for aligned data
// so kernels that move raw words (e.g. shuffle) still see the same bits.
function exportedStorage(owner: MutableBuffer, raw: Uint8Array, wrap: (bytes: Uint8Array) => any) {
  const start = raw.byteOffset - owner.a.byteOffset, end = start + raw.length;
  let backing = owner.a, data = wrap(raw);
  const live = { owner, current() {
    // An array never pins its buffer's size, as no memoryview does (design/python-deviations.md): the owner may have
    // been re-sized since. The range is checked at each use.
    if (end > owner.n * owner.a.BYTES_PER_ELEMENT) raise(T.BufferError, "buffer has been resized below the size of the array view");
    if (backing !== owner.a) {
      data = wrap(O.bufferViewOf(owner)!.subarray(start, end));
      backing = owner.a;
      mutableStorage.set(data, live);
    }
    return data;
  } };
  mutableStorage.set(data, live);
  mutableExporters = true;
  return data;
}

function arrayBufferProvider(x: any) {
  if (anyArray(x)) return false; // (its __buffer__ is refused; its memory is reached through data)
  return x instanceof Obj.PyByteArray || Obj.typeOf(x) === T.memoryview ||
    (O.arrayHooks.cls && x instanceof O.arrayHooks.cls) || Ty.pyExporter(x);
}

function bufferBytes(buffer: any, cOnly: boolean): Uint8Array {
  const need = cOnly ? "C-contiguous" : "contiguous";
  if (buffer instanceof NDArray) {
    if (!buffer.isC() && (cOnly || !fContig(buffer))) raise(T.ValueError, `ndarray is not ${need}`);
    const d = buffer.data, w = buffer.dt.itemsize;
    // (no elements: the offset, a reversed axis's say, names no byte)
    if (!buffer.size) return new Uint8Array(d.buffer, d.byteOffset, 0);
    return new Uint8Array(d.buffer, d.byteOffset + buffer.offset * w, buffer.size * w);
  }
  if (anyArray(buffer)) raise(T.NotImplementedError, "object and string ndarray buffers are not supported yet");
  if (Obj.typeOf(buffer) === T.memoryview) {
    if (buffer.released) raise(T.ValueError, "operation forbidden on released memoryview object");
    const raw = O.bufferViewOf(buffer);
    if (!raw) return raise(T.BufferError, `memoryview: underlying buffer is not ${need}`);
    return raw;
  }
  if (buffer instanceof Obj.PyBytes) return buffer.a.subarray(0, buffer.n);
  return raise(T.TypeError, `a bytes-like object is required, not '${typeName(buffer)}'`);
}

// Validate both ends of the byte interval before creating any view. The
// greatest address need not be at the last index (negative or zero steps).
function makeArray(dims: bigint[], dt: DType, buffer: any, off: bigint, steps: bigint[] | null, order: string, source?: Uint8Array, iface = false): NDArray {
  if (steps && steps.length !== dims.length) raise(T.ValueError, iface ? "mismatch in length of strides and shape" : "strides, if given, must be the same length as shape");
  const exporter = buffer;
  if (!source && buffer !== null && arrayBufferProvider(buffer)) buffer = Obj.callObj(T.memoryview, [buffer]);
  const raw = buffer === null ? null : source ?? bufferBytes(buffer, false);
  const width = BigInt(dt.itemsize);
  if (!raw) off = 0n;
  if (off < 0n) raise(T.NotImplementedError, "negative buffer offset before the start of storage is not supported");
  if (raw && dims.length === 1 && dims[0] === -1n && !iface) {
    // (strides are checked before the length is known, as for a length of -1: NumPy's order)
    const last = steps ? off - 2n * steps[0] : off;
    if (steps && (last < 0n || (last > off ? last : off) + width > BigInt(raw.length))) raise(T.ValueError, "strides is incompatible with shape of requested array and size of buffer");
    dims = [(BigInt(raw.length) - off) / width];
  }
  arrayTooBig(dims, dt.itemsize);
  const bytes = dims.reduce((n, d) => n * d, width);
  const available = raw ? BigInt(raw.length) : bytes;
  let lo = off, hi = off + bytes;
  if (steps && bytes) {
    hi = off + width;
    for (let i = 0; i < dims.length; i++) {
      const span = steps[i] * (dims[i] - 1n);
      if (span < 0n) lo += span;
      else hi += span;
    }
  }
  if (lo < 0n || hi > available) {
    if (iface) raise(T.NotImplementedError, "__array_interface__ outside the supplied buffer is not supported");
    if (steps && !available && bytes && dims.length && lo >= 0n && hi <= bytes) raise(T.NotImplementedError, "strides over an empty buffer cannot address nonempty data");
    if (steps && (available || off || dims.length)) raise(T.ValueError, "strides is incompatible with shape of requested array and size of buffer");
    raise(T.TypeError, "buffer is too small for requested array");
  }
  admitArray(dims, dt);
  const shape = shapeNums(dims);
  let strides: number[];
  if (!raw && !bytes) strides = shape.map(() => 0);
  else if (steps) strides = shapeNums(steps).map(s => s / dt.itemsize);
  else {
    const f = order === "F";
    const st = new Array(shape.length);
    let n = 1;
    for (let j = 0; j < shape.length; j++) {
      const i = f ? j : shape.length - j - 1;
      st[i] = n;
      n *= shape[i] || 1;
    }
    strides = keepExact(st, shape, f, true);
  }
  const odd = strides.some(s => !Number.isInteger(s));
  // (bools over bytes something else writes, or bytes over bools)
  if (raw && (dt.kind === "b" || (buffer instanceof NDArray && buffer.dt.kind === "b"))) foreignBools = true;
  let a: NDArray;
  if (!raw) {
    a = empty(shape, dt);
    a.strides = strides;
    if (odd && dt.order !== ">") a.data = byteStorage(dt, new Uint8Array(a.data.buffer));
  } else {
    const unit = dt.itemsize / (dt.cplx ? 2 : 1);
    const obj = Obj.typeOf(buffer) === T.memoryview ? buffer.obj : null;
    const owner = buffer instanceof NDArray ? mutableStorage.get(buffer.data)?.owner :
      obj instanceof Obj.PyByteArray || (O.arrayHooks.cls && obj instanceof O.arrayHooks.cls) ? obj : undefined;
    let data: any, offset = Number(off) / dt.itemsize;
    if (buffer instanceof NDArray && isWide(buffer.dt) && buffer.data instanceof Float64Array) {
      // Native int64 arrays store doubles. Never expose those bits as integers.
      if (buffer.dt.name !== dt.name || dt.order === ">" || odd || off % width !== 0n) raise(T.NotImplementedError, "reinterpreting native int64 or uint64 ndarray buffers is not supported yet");
      data = buffer.data;
      offset += buffer.offset;
    } else {
      const constant = [exporter, obj].some((x) => x instanceof Obj.PyBytes && !(x instanceof Obj.PyByteArray));
      const wrap = (bytes: Uint8Array) => !isWide(dt) && dt.order !== ">" && !odd && bytes.byteOffset % unit === 0 && off % width === 0n
        ? new dt.ctor(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / unit)) : byteStorage(dt, bytes, constant);
      data = owner ? exportedStorage(owner, raw, wrap) : wrap(raw);
    }
    a = new NDArray(dt, data, shape, strides, offset);
    if (buffer instanceof NDArray) {
      a.base = buffer.base ?? buffer;
      a.ro = buffer.ro;
      a.fixedRO = buffer.fixedRO;
    } else {
      const mv = Obj.typeOf(buffer) === T.memoryview;
      a.bufBase = !source && Obj.typeOf(exporter) === T.memoryview && !iface ? buffer.obj : exporter;
      a.fixedRO = a.ro = mv ? O.truth(Obj.getattr(buffer, "readonly")) : !(buffer instanceof Obj.PyByteArray);
    }
  }
  return a;
}

function ndarrayCtor(...args: any[]) {
  if (!args.length || args[0] === undefined) raise(T.TypeError, "ndarray() missing required argument 'shape' (pos 1)");
  if (args.length > 6) raise(T.TypeError, `ndarray() takes at most 6 arguments (${args.length} given)`);
  const [shape, dtype = null, buffer = null, offset = 0, strides = null, order = null] = args;
  const dims = shapeBig(shape), dt = toDtype(dtype);
  const off = BigInt(O.index(offset));
  if (off > INTP_MAX || off < -INTP_MAX - 1n) raise(T.OverflowError, "int too big to convert");
  return makeArray(dims, dt, buffer, off, strides === null ? null : shapeBig(strides), orderArg(order));
}

function aligned(a: NDArray) {
  if (!a.size || !(a.dt instanceof DType)) return true;
  const unit = a.dt.itemsize / (a.dt.cplx ? 2 : 1);
  return !((a.data.byteOffset + a.offset * a.dt.itemsize) % unit) &&
    a.strides.every((s, i) => a.shape[i] <= 1 || !(s * a.dt.itemsize % unit));
}
const isUnaligned = (a: NDArray): boolean => a.unaligned || !aligned(a);
function setAligned(a: NDArray, value: boolean) {
  if (value && !aligned(a)) raise(T.ValueError, "cannot set aligned flag of mis-aligned array to True");
  a.unaligned = !value;
}
function warnBroadcastWrite(a: NDArray) {
  if (!warnOnWrite.has(a)) return;
  const msg = "Numpy has detected that you (may be) writing to an array with\n"
    + "overlapping memory from np.broadcast_arrays. If this is intentional\n"
    + "set the WRITEABLE flag True or make a copy immediately before writing.";
  Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, T.DeprecationWarning, 1]);
  warnOnWrite.delete(a);
}
function writable(a: NDArray) {
  if (a.ro) raise(T.ValueError, "assignment destination is read-only");
  warnBroadcastWrite(a);
}
function checkMatmulDims(a: NDArray, b: NDArray) {
  if (a.ndim === 0 || b.ndim === 0) raise(T.ValueError, `matmul: Input operand ${a.ndim === 0 ? 0 : 1} does not have enough dimensions (has 0, gufunc core with signature (n?,k),(k,m?)->(n?,m?) requires 1)`);
}

// a @= b: NumPy's matmul(a, b, out=a), a itself the result (its identity, dtype and memory, so every alias sees
// it), the product cast into a under same_kind casting. NumPy's checks in its order and words: a writable, the cast,
// each operand's dimensions (b at least 2-D: NumPy's in-place message), the core dimensions of the inputs, then of
// the output, then the batch dimensions broadcast (the inputs together, then a against them: a missing dimension
// NumPy's iterator calls a reduction, a 1 a non-broadcastable output)
// (an object array: the product of objects; a string array: no loop, as NumPy's)
// The one a @= b: lib/numpy's ndarray.__imatmul__ is a wrapper that checks the slot's arguments and calls this, with
// check its errstate check of the product (None, or a callable of a, b and the product, called before a is written)
function imatmul(a: any, o: any, check: any): any {
  // The Python wrapper has already dispatched __array_ufunc__, including its None refusal.
  if (matmulDefers(o) && Obj.lookupType(Obj.typeOf(o), "_pyjs_inplace_operand") === undefined) return NotImplemented;
  // (b converted as np.asarray converts it, whatever it is: a range, a list, a generator, a memoryview, an
  // __array__ object, a scalar; first, so a ragged b's error comes before a read-only a's)
  // (b converted once: matmulOperand, then fromPy for the rest; an array b's own method gave, as it is)
  const matmulB = (o: any): any => {
    const y = matmulOperand(o, true);
    return y !== o && (y instanceof NDArray || y instanceof ObjArray || y instanceof StrArray) ? y : fromPy(y, null, undefined, true);
  };
  const bc: any = o instanceof NDArray || pyScalar(o) !== null ? operand(o).arr : o instanceof ObjArray ? o : matmulB(o);
  outWritable(a);
  // (an object b (None, a generator, any other object): NumPy's object loop, whose result an array of numbers
  // refuses under same_kind; a string b: no loop)
  // (a string a: no loop, whatever b is)
  if (isS(a)) ufuncTypeError(`ufunc 'matmul' did not contain a loop with signature matching types (dtype('<U${a.dt.n}'), ${isS(bc) ? `dtype('<U${bc.dt.n}')` : isO(bc) ? "dtype('O')" : `dtype('${bc.dt.name}')`}) -> None`);
  const objects = isO(a);
  if (isO(bc) && !objects) ufuncTypeError(`Cannot cast ufunc 'matmul' output from dtype('O') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
  if (isS(bc) && !objects) ufuncTypeError(`ufunc 'matmul' did not contain a loop with signature matching types (dtype('${a.dt.name}'), dtype('<U${bc.dt.n}')) -> None`);
  const b: NDArray = bc;
  const rt: any = isO(a) ? a.dt : promote(a.dt, b.dt), ct = rt.kind === "b" ? D.bool : rt;
  if (ct !== a.dt && !sameKind(ct, a.dt)) ufuncTypeError(`Cannot cast ufunc 'matmul' output from dtype('${ct.name}') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
  const sig = "with gufunc signature (n?,k),(k,m?)->(n?,m?)";
  checkMatmulDims(a, b);
  if (b.ndim < 2) raise(T.ValueError, "inplace matrix multiplication requires the first operand to have at least one and the second at least two dimensions.");
  const m = a.shape[a.ndim - 1], m2 = b.shape[b.ndim - 2], p = b.shape[b.ndim - 1];
  if (m !== m2) raise(T.ValueError, `matmul: Input operand 1 has a mismatch in its core dimension 0, ${sig} (size ${m2} is different from ${m})`);
  if (p !== m) raise(T.ValueError, `matmul: Output operand 0 has a mismatch in its core dimension ${a.ndim === 1 ? 0 : 1}, ${sig} (size ${m} is different from ${p})`);
  const aB = a.ndim === 1 ? [] : a.shape.slice(0, -2), bB = b.shape.slice(0, -2), core = a.shape.slice(aB.length);
  const nd = Math.max(aB.length, bB.length), at = (s: number[], d: number) => (d < nd - s.length ? -1 : s[d - nd + s.length]);
  // (the batch: -1 where an operand lacks the dimension; a 1 broadcasts, a 0 is a length like any other)
  const S: number[] = [];
  for (let d = 0; d < nd; d++) {
    const x = at(aB, d), y = at(bB, d);
    if (x !== -1 && y !== -1 && x !== 1 && y !== 1 && x !== y) {
      const remap = (s: number[], bt: number[]) => `${shapeStr(s)}->(${[...bt.map(String), "newaxis", "newaxis"].join(",")})`;
      raise(T.ValueError, `operands could not be broadcast together with remapped shapes [original->remapped]: ${remap(a.shape, aB)} ${remap(b.shape, bB)} ${shapeStr(a.shape)}->${shapeStr(a.shape)}  and requested shape ${shapeStr([a.shape[a.ndim - 2], p])}`);
    }
    S.push(x === -1 || x === 1 ? (y === -1 ? 1 : y) : x);
  }
  // (a's 1 against a longer batch first, NumPy's iterator's non-broadcastable output (its remapped shape a's axes
  // reversed, newaxis for the batch axes it lacks); then a lacking an axis the batch has at other than 1)
  for (let d = 0; d < nd; d++)
    if (at(aB, d) === 1 && S[d] !== 1) {
      const remapped = [...Array(nd - aB.length).fill("newaxis"), ...a.shape.map(String)].reverse();
      raise(T.ValueError, `non-broadcastable output operand with shape ${shapeStr(a.shape)} [remapped to (${remapped.join(",")})] doesn't match the broadcast shape ${shapeStr([...S, ...core])}`);
    }
  for (let d = 0; d < nd; d++)
    if (at(aB, d) === -1 && S[d] !== 1) raise(T.ValueError, "output operand requires a reduction along dimension -1, but the reduction is not enabled. The dimension size of 1 does not match the expected output shape.");
  if (objects) {
    objSetitem(a, Obj.Ellipsis, objReshape(objMatmul(a, b), a.shape));
    return a;
  }
  const r = matmul(a, b);
  // (lib/numpy's check of the loop's floating-point errors under np.errstate, which it keeps: called with a, b and
  // the product before a is written, so an error it raises leaves a and its views as they were)
  if (check !== null && check !== undefined) Obj.callObj(check, [a, b, r]);
  assign(a, reshape(r as NDArray, a.shape));
  return a;
}
// Only the built-in sequences can skip the hook lookup. A subclass can define either protocol.
function plainSequence(o: any): boolean {
  if (!Array.isArray(o)) return false;
  const t = Obj.typeOf(o);
  return t === T.list || t === T.tuple;
}
// After checking for ufunc overrides, @ and @= defer to a priority above an ndarray's 0.
function matmulDefers(o: any): boolean {
  if (o instanceof NDArray || o instanceof StrArray || o instanceof ObjArray || pyScalar(o) !== null || plainSequence(o)) return false;
  return arrayPriority(o) > 0;
}
// An object's __array_priority__ as NumPy's PyArray_GetPriority reads it: an attribute of the object (its own dict,
// its class, a property), as a float (PyFloat_AsDouble: a number, or an object with __float__ or __index__, an int
// past the doubles an OverflowError); where reading or converting raises anything (NumPy's PyErr_Clear: SystemExit
// and KeyboardInterrupt the code raised included), or it is no number, the default priority (NPY_SCALAR_PRIORITY),
// below an array's. Sagebrush's one difference: a real Stop (a Ctrl-C taken while the attribute was read, or one
// pending after it) still propagates, as the KeyboardInterrupt it is
function arrayPriority(o: any): number {
  const DEFAULT = -1000000;
  const taken0 = ctrlCTakenCount();
  const cleared = (e: any): number => {
    if (!Obj.isinstance(e, T.BaseException) || ctrlCTakenCount() !== taken0) throw e;
    raiseCtrlC();
    return DEFAULT;
  };
  let v: any;
  try {
    v = Obj.getattr(o, "__array_priority__");
  } catch (e) {
    return cleared(e);
  }
  v = Obj.unbox(v);
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  // (an int past the largest double: PyFloat_AsDouble's OverflowError, cleared)
  if (typeof v === "bigint") return Number.isFinite(Number(v)) ? Number(v) : DEFAULT;
  if (v instanceof Obj.FloatBox) return v.v;
  // (an array of one or more dimensions, of any size: NumPy 2's float() refuses it, only a 0-d array converts; the
  // TypeError cleared)
  if ((v instanceof NDArray || v instanceof StrArray || v instanceof ObjArray) && v.shape.length !== 0) return DEFAULT;
  const t = Obj.typeOf(v);
  if (Obj.lookupType(t, "__float__") === undefined && Obj.lookupType(t, "__index__") === undefined) return DEFAULT;
  try {
    const f = Obj.unbox(Obj.callObj(T.float, [v]));
    return f instanceof Obj.FloatBox ? f.v : Number(f);
  } catch (e) {
    return cleared(e);
  }
}
// (a ufunc's out=, and an in-place operator's target, in NumPy's words)
function outWritable(a: NDArray) {
  if (a.ro) raise(T.ValueError, "output array is read-only");
  warnBroadcastWrite(a);
}

// ------------------------------------------------------------------ flags
// ndarray.flags, NumPy's flagsobj: the contiguity, ownership and
// writeability of an array, read live (a flags object follows its array),
// and writeable, aligned and writebackifcopy set as NumPy's rules allow
const cContig = (a: NDArray) => a.size === 0 || a.isC();
function fContig(a: NDArray | StrArray | ObjArray): boolean {
  if (a.size === 0) return true;
  let want = 1;
  for (let d = 0; d < a.shape.length; d++) {
    if (a.shape[d] !== 1 && a.strides[d] !== want) return false;
    want *= a.shape[d];
  }
  return true;
}
// (as_strided's views: NumPy makes them of an object that isn't an array, so their memory can't be made writeable, and
// their own views have them as base)
const stridedRoots = new WeakSet<object>();
const ownsData = (a: NDArray) => a.base === null && a.bufBase === null;
// (NumPy's NPY_ARRAY_* bits)
const F_C = 0x1, F_F = 0x2, F_OWN = 0x4, F_ALIGNED = 0x100, F_WRITE = 0x400, F_WARN = 0x80000000;
function flagsNum(a: NDArray): number {
  return (cContig(a) ? F_C : 0) | (fContig(a) ? F_F : 0) | (ownsData(a) ? F_OWN : 0) | (isUnaligned(a) ? 0 : F_ALIGNED) | (a.ro ? 0 : F_WRITE)
    | (warnOnWrite.has(a) ? F_WARN : 0);
}
// writeable = True only where the memory may be written: not frombuffer's
// bytes, and not a view of a read-only array (NumPy's check of the base);
// broadcast_to's views may be made writeable, as in NumPy
function setWriteable(a: NDArray, v: boolean) {
  if (!v) {
    warnOnWrite.delete(a);
    a.ro = true;
    return;
  }
  if (a.fixedRO || stridedRoots.has(a) || (a.base !== null && a.base.ro)) raise(T.ValueError, "cannot set WRITEABLE flag to True of this array");
  a.ro = false;
  warnOnWrite.delete(a);
}
// (NumPy's flagsobj is a snapshot: its flags are the array's when it was
// made; setting a flag through it changes the array, not the snapshot)
export class FlagsObj {
  num: number;
  constructor(public a: NDArray) {
    this.num = flagsNum(a);
  }
}

// out[...] = src (an array, broadcast to out's shape), casting as needed.
// A float converted to an integer dtype as NumPy converts it (#2149), each
// element by NumPy's scalar (per-element) loop, which its x86-64 builds
// compile to the truncating conversions: for int8, int16, int32, uint8 and
// uint16 the 32-bit one (INT32_MIN when the truncated value is out of int32's
// range, NaN or infinite; the narrow types keep its low bits, so NaN and
// infinity become 0 there and 300.7 becomes 44 in int8); for uint32 the
// 64-bit one, its low 32 bits kept (NaN, infinity and |x| >= 2**63 become 0,
// -3e9 becomes 1294967296). NumPy's vectorized loop gives some uint32 elements
// of a contiguous array other values (NUMPY.md); one rule
// here, the same for every element and on every machine. An invalid
// conversion sets castInvalid, for the cast's RuntimeWarning; each cast clears
// it first (a cast that threw midway may have left it set). For int64 the
// 64-bit one (INT64_MIN, -2**63, out of range, NaN or infinite); for uint64
// x86-64's unsigned conversion (2**63 for NaN, -infinity and x < -2**63; 0 for
// x >= 2**64 and infinity; a negative x in range wrapped, as a double holds it
// exactly or refused). With congruent, a reduction's operand: a negative x in
// uint64's wrapped range is kept as its truncation, a value congruent to the
// wrapped one modulo 2**64, which the reduction's exact 64-bit arithmetic
// wraps once at the end.
let castInvalid = false;
function floatToInt(dt: DType, v: number, congruent = false): number {
  if (dt.kind === "b") return castNum(dt, v);
  if (dt.ctor === Float64Array) {
    if (v >= -9223372036854775808 && v < 9223372036854775808) {
      const t = Math.trunc(v) + 0;
      return t < 0 && dt.kind === "u" && !congruent ? castNum(dt, t) : t;
    }
    if (dt.kind === "u" && v >= 9223372036854775808 && v < 18446744073709551616) return Math.trunc(v);
    castInvalid = true;
    return dt.kind === "i" ? -9223372036854775808 : v >= 18446744073709551616 ? 0 : 9223372036854775808;
  }
  if (dt.name === "uint32") {
    if (v >= -9223372036854775808 && v < 9223372036854775808) return Math.trunc(v);
    castInvalid = true;
    return 0;
  }
  if (v > -2147483649 && v < 2147483648) return Math.trunc(v);
  castInvalid = true;
  return -2147483648;
}
// (the operation the warning names, as NumPy's does: "cast", or what lib/numpy sets while it stores a result into
// out=, a ufunc's name or "reduce")
let castLabel = "cast";
// (NumPy's warning for a cast with an invalid conversion, once per cast, as np.errstate's 'invalid' mode says)
function warnInvalidCast(): void {
  if (!castInvalid) return;
  castInvalid = false;
  // (stacklevel 1, as NumPy's C code warns: the frames of lib/numpy's functions standing for C are not counted)
  scalarStatus("invalid", castLabel);
}
// (NumPy's ComplexWarning, once per cast of complex values to a real dtype other than bool: the imaginary parts
// dropped; issued through warnings.warn, which a runtime test without the interpreter replaces)
export const castWarnings = {
  complex(): void {
    const ComplexWarning = Obj.getattr(Obj.hooks.importModule("numpy.exceptions"), "ComplexWarning");
    Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), ["Casting complex values to real discards the imaginary part", ComplexWarning, 1]);
  },
};
function warnComplexCast(): void {
  castWarnings.complex();
}
// (the warning of a conversion done inside a reduction, which NumPy names "reduce": a float operand summed in an
// integer dtype)
function warnInvalidReduce(): void {
  const old = castLabel;
  castLabel = "reduce";
  try {
    warnInvalidCast();
  } finally {
    castLabel = old;
  }
}

// A float32 array's data as its bits (any other data as it is): copied element by element, a float32 read as a number
// would quiet a signaling NaN
function f32Bits(d: any): any {
  if (d.words && d.BYTES_PER_ELEMENT === 4) return d.words();
  return d instanceof Float32Array ? new Uint32Array(d.buffer, d.byteOffset, d.length) : d;
}
// A float or complex array's storage as its raw bits, so a copy through it keeps every bit (a signalling NaN stays
// signalling: a float32 read as a JS number is quieted): float32 as one Uint32 word an element, float64 as two;
// [the words, the words an element]. Integer and bool storage holds no NaN, so it is copied as numbers, exactly, as
// it is (int64 and uint64 in their Float64Array too), one an element
export function rawWords(dt: DType, d: any): [any, number] {
  if (dt.kind !== "f" && dt.kind !== "c") return [d, 1];
  if (d.words) return [d.words(), d.BYTES_PER_ELEMENT / 4];
  if (d instanceof Float32Array) return [new Uint32Array(d.buffer, d.byteOffset, d.length), 1];
  if (d instanceof Float64Array) return [new Uint32Array(d.buffer, d.byteOffset, 2 * d.length), 2];
  return [d, 1];
}
function assign(out: NDArray, src: NDArray) {
  if (!fpWatch) return assignRaw(out, src);
  if (src.data.buffer === out.data.buffer) src = copy(src);
  assignRaw(out, src);
  if (out.size > 0) fpCast(src, out);
}
function assignRaw(out: NDArray, src: NDArray) {
  writable(out);
  // overlapping storage (a[1:] = a[:-1], a[:] = a[::-1]): read from a copy
  if (src.data.buffer === out.data.buffer) src = copy(src);
  if (rawBytes && src.data.raw && src.dt.isInt) {
    // (64-bit integers from bytes to bytes: exactly, whatever they are)
    const bytes = isRawWide(out) && src.dt.name === out.dt.name, from = src;
    src = bytes ? moved(() => loopArray(from)) : loopArray(src);
    if (bytes && src.data.raw) {
      const od = out.data, sd = src.data;
      moved(() => loop2(out.shape, out.strides, out.offset, bstrides(src, out.shape), src.offset, (p, q) => (od[p] = sd[q])));
      return;
    }
  }
  // (a float or complex array into one of its dtype and shape, both C-contiguous: the loop below's element-for-element
  // copy, as one copy of the buffer)
  if (src.dt === out.dt && (out.dt.kind === "f" || out.dt.cplx) && !src.data.words && src.data.constructor === out.data.constructor
      && src.size > 0 && src.isC() && out.isC() && src.shape.length === out.shape.length && src.shape.every((d, i) => d === out.shape[i])) {
    const k = out.dt.cplx ? 2 : 1;
    out.data.set(src.data.subarray(k * src.offset, k * (src.offset + src.size)), k * out.offset);
    return;
  }
  const sb = bstrides(src, out.shape);
  // (float32 into float32 by its bits: a float32 read as a number would quiet a signaling NaN, which NumPy copies as
  // it is)
  const same32 = src.dt.name === out.dt.name && (out.dt.kind === "f" || out.dt.cplx) && out.dt.ctor === Float32Array;
  const od = same32 ? f32Bits(out.data) : out.data, sd = same32 ? f32Bits(src.data) : src.data;
  // (a float array into one of its dtype, in one or two dimensions, any strides (a transposed one's copy): the
  // general loop's element-for-element copy, without its call per element)
  if (src.dt === out.dt && out.dt.kind === "f" && !out.dt.cplx && sd.constructor === od.constructor && out.shape.length <= 2) {
    const os = out.strides, nd = out.shape.length;
    // (nothing to copy: no walk along a long dimension beside an empty one)
    if (out.shape.includes(0)) return;
    if (nd === 1) {
      for (let i = 0, p = out.offset, q = src.offset; i < out.shape[0]; i++, p += os[0], q += sb[0]) od[p] = sd[q];
      return;
    }
    if (nd === 2) {
      const [n0, n1] = out.shape;
      for (let i = 0; i < n0; i++) {
        let p = out.offset + i * os[0], q = src.offset + i * sb[0];
        for (let j = 0; j < n1; j++, p += os[1], q += sb[1]) od[p] = sd[q];
      }
      return;
    }
  }
  if (src.dt.kind === "b" && out.dt.kind !== "b") {
    // A nonzero raw byte casts to one regardless of its bit pattern.
    loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => {
      const v = sd[q] ? 1 : 0;
      if (out.dt.cplx) { od[2 * p] = v; od[2 * p + 1] = 0; }
      else od[p] = v;
    });
    return;
  }
  if (out.dt.cplx) {
    if (src.dt.cplx) loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => ((od[2 * p] = sd[2 * q]), (od[2 * p + 1] = sd[2 * q + 1])));
    else loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => ((od[2 * p] = sd[q]), (od[2 * p + 1] = 0)));
    return;
  }
  const dt = out.dt;
  if (src.dt.cplx) {
    // (a complex one by its real part, as NumPy's; to bool, true if either part is nonzero)
    if (dt.kind === "b") loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = sd[2 * q] !== 0 || sd[2 * q + 1] !== 0 ? 1 : 0));
    else {
      const conv = dt.kind === "i" || dt.kind === "u" ? floatToInt : castNum;
      warnComplexCast();
      castInvalid = false;
      loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = conv(dt, sd[2 * q])));
      warnInvalidCast();
    }
  } else if (dt.kind === "b" && src.dt.kind === "b") {
    // Preserve noncanonical true bytes when copying a boolean buffer.
    loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = sd[q]));
  } else if (isWide(dt) && isWide(src.dt) && src.dt !== dt) {
    // (int64 <-> uint64: NumPy's wrap, certified)
    loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = exact64(dt, BigInt(sd[q])) ?? wideRefuse(dt)));
  } else if (dt.kind === "f" || dt.ctor !== Float64Array && dt.kind !== "b" && src.dt.isInt) {
    loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = sd[q]));
  } else {
    const conv = src.dt.kind === "f" && (dt.kind === "i" || dt.kind === "u") ? floatToInt : castNum;
    castInvalid = false;
    loop2(out.shape, out.strides, out.offset, sb, src.offset, (p, q) => (od[p] = conv(dt, sd[q])));
    warnInvalidCast();
  }
}

// ------------------------------------------------------------------ from Python values

let scalarCtors: Record<string, any> = Obj.table({}); // dtype name -> NumPy scalar type (registered by lib/numpy)

function isSeq(x: any): boolean {
  return Array.isArray(x) || (x !== null && typeof x === "object" && typeName(x) === "range");
}
function seqItems(x: any): any[] {
  return Array.isArray(x) && !ownIter(x) ? x : O.toArray(x);
}
// (a list or tuple subclass with an __iter__ of its own: its items are what that gives, as PySequence_Fast's)
const ownIter = (x: any): boolean => Array.isArray(x) && (x as any).$cls !== undefined && !O.arrayByItems(x);
// (a class of Sage's polynomials; one of these is one object to NumPy, as in Sage, but in one variable over the fields
// whose polynomials it reads by their coefficients there)
const sagePoly = (t: any): boolean => Obj.lookupType(t, "leading_coefficient") !== undefined
  && t.$mro.some((c: any) => c.$dict.has("leading_coefficient") && /^_?sage_/.test(String(c.$dict.get("__module__"))));
const polyCoefficients = (x: any): boolean => typeName(x) !== "MPolynomial"
  && /^((Real|Complex) (Double|Interval)|Complex|Number|Cyclotomic|Algebraic( Real)?) Field|^Symbolic Ring$/.test(String(Obj.callObj(T.str, [Obj.callObj(Obj.getattr(x, "base_ring"), [])])));
// Any other sequence as NumPy's discovery finds one (seqLike), a deque, a UserList or a class of the user's own, for an
// operand: no array.array, a buffer, and no scalar of NumPy's
function isOtherSeq(x: any): boolean {
  return seqLike(x) && !(x instanceof PyArray) && !(x instanceof FlatIter) && pyScalar(x) === null;
}
// Its items, read once (userSeq); null for one NumPy takes as a single object
const otherSeqItems = (x: any): any[] | null => (isOtherSeq(x) ? userSeq(x) : null);
// (a sequence holding an item NumPy discovers as an object, such as a Fraction or None: an object array to it)
// (the same for full's list fill, read in one pass to NumPy's 64 dimensions: an item that is no Python or NumPy
// scalar, string, bytes, array or object with __array__, such as a Fraction, a Decimal or None)
function holdsObjectItem(x: any, depth: number): boolean {
  if (depth >= MAX_DIMS) return false;
  const items = seqItems(x);
  for (let i = 0; i < items.length; i++) {
    const v = items[i];
    // (a Python int, bool or float, the common items: nothing more read)
    if (typeof v === "number" || typeof v === "boolean" || v instanceof Obj.FloatBox) continue;
    if (isSeq(v) && !strLike(v) && !protocolSeq(v)) {
      if (holdsObjectItem(v, depth + 1)) return true;
    } else if (typeof v === "object" && pyScalar(v, true) === null && seqLike(v)) {
      const items = userSeq(v);
      if (items === null || holdsObjectItem(items, depth + 1)) return true;
    } else if (!anyArray(v) && !strLike(v) && !(v instanceof Obj.PyBytes) && pyScalar(v, true) === null && !hasArrayProtocol(v)) return true;
  }
  return false;
}
function hasObjectItem(x: any): boolean {
  for (const v of seqItems(x)) {
    if (isSeq(v) && !strLike(v) ? hasObjectItem(v) : !(v instanceof NDArray) && !strLike(v) && pyScalar(v, true) === null) return true;
  }
  return false;
}

function nestedTooDeep(): never {
  return raise(T.ValueError, `setting an array element with a sequence. The requested array would exceed the maximum number of dimension of ${MAX_DIMS}.`) as never;
}


// (sequences walked: an interrupt is looked for every 1024)
let discovered = 0;

// Shape and dtype of nested Python data. (shapeOnly: a dtype was given, so
// an element is converted once, by fill, through that dtype's protocol
// alone, as NumPy's: no other numeric protocol called here first, the correctness review
// CORR-76A-1)
function discover(x: any, depth: number, shape: number[] & { leaf?: number }, kinds: { dt: DType | null; bytes?: boolean; objOK?: boolean }, shapeOnly = false, strings = false) {
  if (x instanceof StrArray && !shapeOnly) throw STRS;
  // With inferred dtype leave object arrays to the protocol walk, so
  // their siblings' __array__ results participate in shape discovery.
  if (x instanceof NDArray || (shapeOnly && (x instanceof StrArray || x instanceof ObjArray))) {
    const s = x.shape;
    if (depth + s.length > MAX_DIMS) nestedTooDeep();
    for (let i = 0; i < s.length; i++) setDim(shape, depth + i, s[i]);
    // (its values are leaves at depth + ndim, as a scalar's at depth: an element of another rank beside it, an
    // array or a scalar, is NumPy's inhomogeneous shape, never broadcast)
    const end = depth + s.length;
    if (shape.length > end) inhomogeneous(end, shape);
    shape.leaf ??= end;
    if (shape.leaf !== end) inhomogeneous(Math.min(end, shape.leaf), shape);
    if (x instanceof NDArray) kinds.dt = kinds.dt ? promote(kinds.dt, x.dt) : x.dt;
    return;
  }
  if (isSeq(x)) {
    if (protocolSeq(x)) throw PROTOCOL;
    if (ownIter(x)) throw SEQS;
    if (depth >= MAX_DIMS) nestedTooDeep();
    const items = seqItems(x);
    setDim(shape, depth, items.length);
    if ((++discovered & 1023) === 0) O.pollInterrupt();
    for (const it of items) discover(it, depth + 1, shape, kinds, shapeOnly, strings);
    // Empty sequences end here too. A sibling array with more dimensions
    // must not supply a trailing shape for the empty sequence.
    if (!items.length) {
      if (shape.length > depth + 1) inhomogeneous(depth + 1, shape);
      shape.leaf = depth + 1;
    }
    return;
  }
  // (a bytearray or memoryview among the elements: an array of its items, as NumPy's discovery reads its buffer)
  const buf = nestedBuffer(x);
  if (buf !== null) return discover(buf, depth, shape, kinds, shapeOnly);
  if (shape.length > depth) {
    if (hasArrayProtocol(x)) throw PROTOCOL;
    if (typeof x === "object" && seqLike(x)) throw SEQS;
    inhomogeneous(depth, shape);
  }
  shape.leaf ??= depth;
  if (shape.leaf !== depth) {
    if (hasArrayProtocol(x)) throw PROTOCOL;
    if (typeof x === "object" && seqLike(x)) throw SEQS;
    inhomogeneous(Math.min(depth, shape.leaf), shape);
  }
  // With an explicit numeric dtype, convert the original Python value in fill.
  // A detour through Unicode would stringify numbers and strip trailing NULs.
  if (shapeOnly && (strings || !strLike(x))) {
    if (hasArrayProtocol(x)) throw PROTOCOL;
    if (typeof x === "object" && seqLike(x)) throw SEQS;
    return;
  }
  // (a Rational's integer no double holds is refused where it is stored: beside None it stays an object)
  const w = pyScalar(x, isRational(x));
  if (w === null) {
    if (hasArrayProtocol(x)) throw PROTOCOL;
    if (strLike(x)) throw STRS;
    if (typeof x === "object" && seqLike(x)) throw SEQS;
    // A later Unicode element promotes bytes to Unicode in either order.
    if (strings && x instanceof Obj.PyBytes) {
      kinds.bytes = true;
      return;
    }
    // (an object that is no Python or NumPy number, one with __float__ or __index__ (a Decimal, a Fraction) too, is
    // an object array's element for a caller that takes one, as NumPy's discovery makes it, its __float__ never
    // called; else read as a float)
    // (nor is a Rational past int64 ever rounded to a float)
    if (kinds.objOK || isRational(x)) throw OBJS;
    const f = Ty.floatCallSafe(x);
    if (f === undefined) throw OBJS;
    kinds.dt = kinds.dt ? promote(kinds.dt, D.float64) : D.float64;
    return;
  }
  // (a Python int that neither int64 nor uint64 holds: an object array, as NumPy's discovery; in any mix, before
  // promotion, so it never becomes a float64)
  if (w.big !== undefined && w.dt === null && objectInt(w.big)) {
    (kinds as { big?: bigint }).big ??= w.big;
    throw OBJS;
  }
  // (a Python int is int64, as NumPy discovers it, or uint64 from 2**63 up to 2**64 - 1, past int64; then the
  // dtypes promote as any others: with an int64, a uint64 makes float64)
  const dt = pyIntDtype(w);
  kinds.dt = kinds.dt ? promote(kinds.dt, dt) : dt;
}
// A scalar's discovered dtype: a Python int is int64, or uint64 from 2**63 up to 2**64 - 1, past int64 (a caller has
// sent one past both to an object array already); anything else its own.
function pyIntDtype(w: Weak): DType {
  return w.kind === "i" && w.dt === null && w.big !== undefined && w.big > I64MAX && w.big <= U64MAX ? D.uint64 : scalarDtype(w);
}
// Whether a Python int is past both int64 and uint64 (Sage's: past int64): an object array's, as NumPy discovers it.
const pyIntPastWide = (w: Weak | null) => w !== null && w.kind === "i" && w.dt === null && w.big !== undefined && objectInt(w.big);
function setDim(shape: number[] & { leaf?: number }, d: number, n: number) {
  if (shape.length === d) shape.push(n);
  else if (shape.length < d) inhomogeneous(d, shape);
  else if (shape[d] !== n) inhomogeneous(d, shape);
  if (shape.leaf !== undefined && d >= shape.leaf) inhomogeneous(shape.leaf, shape);
}
// (NumPy's message names the shape detected up to the inhomogeneous axis)
// (NumPy's NPY_MAXDIMS: data nested deeper, a list that contains itself among them, is refused when the
// dtype is discovered; an object dtype keeps what lies deeper as elements, objFromPy)
const OBJ_MAXDIMS = 64;
function tooDeep(limit = OBJ_MAXDIMS): never {
  return raise(T.ValueError, `setting an array element with a sequence. The requested array would exceed the maximum number of dimension of ${limit}.`);
}
// (the errors a walk raised at the first misfit: fromPy names the shape NumPy's walk of all the data finds)
const RAGGED = new WeakSet<object>();
function inhomogeneous(d: number, shape: number[]): never {
  try {
    return raggedError(d, shape);
  } catch (e) {
    RAGGED.add(e as object);
    throw e;
  }
}
// NumPy's PyArray_DiscoverDTypeAndShape_Recursive and update_shape (numpy/_core/src/multiarray/array_coercion.c), the
// shape alone: a scalar or an array ends the dimensions where it lies, a sequence of another length the ones before it.
// An empty sequence only ends them, so data can keep one shape with an array that doesn't fit it: NumPy's assignment
// then refuses the array, by broadcasting. Raises either error, or what an object's own __array__ or items raise where
// the walk meets them; where the data has a shape, returns it as read: each sequence of a class of its own (userSeq,
// ownIter) as the list of its items, and beside one the arrays its objects gave, so that nothing is read again.
// limit: the dimensions of the part of an array assigned to; dt: the dtype given, which an __array__ is asked for.
function checkRagged(x: any, limit = MAX_DIMS, dt: DType | StrDType | ObjDType | null = null): any {
  const shape: number[] = [];
  let rank = limit, ended = false, ragged = false;
  // (state: how often the walk learned something. A list met again at the same depth, having taught nothing since,
  // teaches nothing now: so lists shared many times over, exponentially many paths, are walked once for each step.
  // Only one holding another sequence is remembered, as the innermost ones, often many, multiply no paths)
  let state = 0, seqs = 0;
  const update = (at: number, dims: number[], seq: boolean): boolean => {
    const rank0 = rank, ended0 = ended, ragged0 = ragged;
    let ok = true, n = dims.length;
    if (at + n > rank) {
      ok = false;
      n = rank - at;
    } else if (!seq && rank !== at + n) {
      rank = at + n;
      if (ended) ok = false;
    }
    for (let i = 0; i < n; i++) {
      if (!ended) {
        if (shape[at + i] !== dims[i]) state++;
        shape[at + i] = dims[i];
      } else if (shape[at + i] !== dims[i]) {
        rank = at + i;
        ok = false;
        break;
      }
    }
    if (!seq) ended = true;
    if (!ok) ragged = true;
    if (rank !== rank0 || ended !== ended0 || ragged !== ragged0) state++;
    return ok;
  };
  const arrays: [number, number[]][] = [];
  const known = new Map<any, number[]>();
  let polled = 0;
  const walk = (v: any, at: number): any => {
    if ((++polled & 4095) === 0) O.pollInterrupt();
    if (at > 0 && v instanceof PyArray && v.tc === "u" && v.n === 0 && !(dt instanceof DType)) {
      // (an empty buffer of characters: its dtype counts)
      arrays.push([at, [0]]);
      update(at, [0], false);
      return strEmpty([0], strDtype(1));
    }
    const b = v instanceof FlatIter ? { n: flatArray(v).size } : anyArray(v) ? null : bufferItems(v);
    if (b !== null || anyArray(v)) {
      const dims = b !== null ? [b.n] : v.shape;
      arrays.push([at, dims]);
      update(at, dims, false);
      return v;
    }
    const list = isSeq(v) && !strLike(v);
    if (v !== null && typeof v === "object" && (list ? Obj.typeOf(v) !== T.list && Obj.typeOf(v) !== T.tuple : !strLike(v))) {
      const own = askedArray(v, dt);
      if (own !== null) {
        // (the value's own array is broadcast as any array given)
        if (at === 0) {
          rank = own.shape.length;
          return v;
        }
        arrays.push([at, own.shape]);
        update(at, own.shape, false);
        // (an array without dimensions: the object is one element, itself)
        return own.shape.length > 0 && anyArray(own) ? own : v;
      }
    }
    if (list || (v !== null && typeof v === "object" && seqLike(v))) {
      if (at === rank) {
        // (no dimension left: the sequence, its items not read, ends the shape here, as a scalar would; one without a
        // length is a scalar)
        if (list || hasLen(v)) {
          if (!ragged) state++;
          ragged = true;
        } else seqsRead?.add(v);
        update(at, [], false);
        return v;
      }
      const inner = ++seqs, seen = known.size > 0 ? known.get(v) : undefined;
      if (seen !== undefined && seen[at] === state) return v;
      const items = list ? seqItems(v) : userSeq(v);
      if (items !== null) {
        const before = state;
        let out: any = list && !ownIter(v) ? v : items;
        if (update(at, [items.length], true)) {
          if (items.length === 0 && (!ended || rank !== at + 1)) {
            ended = true;
            rank = at + 1;
            state++;
          }
          for (let i = 0; i < items.length; i++) {
            const it = items[i], w = walk(it, at + 1);
            if (w !== it) (out === v || out === items ? (out = items.slice()) : out)[i] = w;
          }
        }
        // (a sequence that reading may change is read at each of its places)
        if (out === v && state === before && seqs !== inner) {
          if (seen !== undefined) seen[at] = state;
          else {
            const depths: number[] = [];
            depths[at] = state;
            known.set(v, depths);
          }
        }
        return out;
      }
    }
    update(at, [], false);
    return v;
  };
  const read = walk(x, 0);
  if (ragged && rank === limit) tooDeep(limit);
  if (ragged) raggedError(rank, shape);
  for (const [at, dims] of arrays) if (at + dims.length > rank) objectBroadcast(dims, shape.slice(at, rank));
  return read;
}
// (whether the data holds a sequence of a class of its own, for the walk above to read once, before anything else does)
function holdsSeqs(x: any): boolean {
  let seen: Set<any> | null = null, polled = 0;
  const holds = (v: any, depth: number): boolean => {
    if (v === null || typeof v !== "object" || v instanceof Obj.FloatBox || v instanceof Obj.PrimBox) return false;
    // (an array.array of characters alone is an array of strings, charArray's)
    if (!Array.isArray(v)) return seqLike(v) && !(depth === 0 && v instanceof PyArray);
    const plain = (v as any).$cls === undefined;
    if (!plain && protocolSeq(v)) return false;
    if (!plain && ownIter(v)) return true;
    if (depth >= MAX_DIMS) return false;
    for (let i = 0; i < v.length; i++) {
      if ((++polled & 4095) === 0) O.pollInterrupt();
      const it = v[i];
      if (it === null || typeof it !== "object") continue;
      if (Array.isArray(it)) {
        // (a list shared in the data is looked through once)
        if (seen?.has(it)) continue;
        (seen ??= new Set()).add(it);
      }
      if (holds(it, depth + 1)) return true;
    }
    return false;
  };
  return holds(x, 0);
}
function readData(x: any, limit = MAX_DIMS, dt: DType | StrDType | ObjDType | null = null): any {
  return holdsSeqs(x) ? checkRagged(x, limit, dt) : x;
}
// (whether an error of len() makes an object one without a length, as NumPy's discovery takes it: not one of the stack or
// of memory)
const noLength = (e: unknown): boolean => Obj.isinstance(e, T.Exception) && !Obj.isinstance(e, T.RecursionError) && !Obj.isinstance(e, T.MemoryError);
function hasLen(v: any): boolean {
  try {
    O.len(v);
    return true;
  } catch (e) {
    if (!noLength(e)) throw e;
    return false;
  }
}
// (the shape of what each object's __array__ gave, null for no array, or what it raised, and in which conversion: the
// walk for the shape asks none again. The array itself isn't kept)
const ASKED = new WeakMap<object, { op: number; shape?: number[] | null; e?: unknown }>();
let conversions = 0, conversion = 0;
function askedArray(v: any, dt: DType | StrDType | ObjDType | null): { shape: number[] } | null {
  const had = ASKED.get(v);
  if (had !== undefined && had.op === conversion) {
    if (had.shape === undefined) throw had.e;
    return had.shape !== null ? { shape: had.shape } : raise(T.ValueError, "object __array__ method not producing an array");
  }
  let m: any;
  try {
    m = arrayMethod(v);
  } catch (e) {
    // (a NumPy integer no double holds is a scalar here; an __array__ raising AttributeError is none, as NumPy's)
    if (!Obj.isinstance(e, T.NotImplementedError) && !Obj.isinstance(e, T.AttributeError)) throw e;
    return null;
  }
  return m === undefined ? null : viaArrayProtocol(v, dt, undefined, true, m, true, [], true);
}
// (whether NumPy, which finds the shape before it converts a value, may refuse the shape where e was raised here)
const shapeFirst = (e: unknown): boolean =>
  RAGGED.has(e as object) || (Obj.isinstance(e, T.Exception) && !Obj.isinstance(e, T.MemoryError) && !Obj.isinstance(e, T.RecursionError));
function deeper(v: any, n: number, last: boolean): boolean {
  for (; n > 0; n--) {
    if (!Array.isArray(v) || v.length === 0) return false;
    v = v[last ? v.length - 1 : 0];
  }
  return Array.isArray(v);
}
// (a value read into a part of an array: where it can't be, or doesn't fit, NumPy has looked at its shape first, for no
// more dimensions than the part has. An exception of the data's own code comes out where that walk meets it)
function intoPart<A>(part: number[], value: any, dt: DType | StrDType, make: (value: any) => A): A {
  // (lists nested deeper than the part, by the first and the last items: refused before any is converted)
  if (part.length > 0 && Array.isArray(value) && (deeper(value, part.length, false) || deeper(value, part.length, true))) checkRagged(value, part.length, dt);
  if (part.length > 0) value = readData(value, part.length, dt);
  try {
    return make(value);
  } catch (e) {
    if (part.length > 0 && !anyArray(value) && shapeFirst(e)) checkRagged(value, part.length, dt);
    throw e;
  }
}
// (a dtype that isn't supported here for data of a shape NumPy refuses: the shape's error, as NumPy's)
function dtypeFor(x: any, dtype: any): void {
  try {
    anySpec(dtype);
  } catch (e) {
    if (!Obj.isinstance(e, T.NotImplementedError)) throw e;
    raggedAgain(x, e);
  }
}
// (what a walk raised at the first misfit, or for a value that can't be converted: NumPy looks at the shape first)
function raggedAgain(x: any, e: any, dtype: any = null): never {
  if (shapeFirst(e)) {
    let dt: any = null;
    try {
      dt = dtype === null || dtype === undefined ? null : anySpec(dtype);
    } catch (e2) {
      // (what is no dtype is refused before the data is looked at)
      if (!Obj.isinstance(e2, T.NotImplementedError)) throw e;
    }
    checkRagged(x, MAX_DIMS, dt);
  }
  throw e;
}
function wholeShape<A>(x: any, make: () => A, dtype: any = null): A {
  try {
    return make();
  } catch (e) {
    return raggedAgain(x, e, dtype);
  }
}
function raggedError(d: number, shape: number[]): never {
  const dims = shape.slice(0, d);
  const shown = `(${dims.join(", ")}${dims.length === 1 ? "," : ""})`;
  return raise(T.ValueError, `setting an array element with a sequence. The requested array has an inhomogeneous shape after ${d} dimensions. The detected shape was ${shown} + inhomogeneous part.`);
}

// (an object array made from data whose elements the protocol converted: an element that is an object with the protocol
// (its 0-d array an element of the object array) is kept itself, as NumPy's object array stores the object it was
// given; x the data, y the converted data, walked together)
function protocolLeaves(r: ObjArray, x: any, y: any) {
  const nd = r.ndim, d = r.data;
  const walk = (xv: any, yv: any, k: number, off: number) => {
    if (xv === yv) return;
    if (k === nd) {
      if (d[off] === yv) d[off] = xv;
      return;
    }
    if (!isSeq(xv) || !isSeq(yv)) return;
    const xs = seqItems(xv), ys = seqItems(yv);
    if (xs.length !== ys.length || xs.length !== r.shape[k]) return;
    for (let i = 0; i < xs.length; i++) walk(xs[i], ys[i], k + 1, off + i * r.strides[k]);
  };
  walk(x, y, 0, r.offset);
}
// NumPy's object loop of a numeric array and one object o (a Decimal, a Fraction): each element as an object cast makes
// it (a Python bool, int, float or complex) with o by f, Python's operator, in the order NumPy's iterator visits them
// (iterAxisOrder of the array's strides: a transposed array's memory order); an object array of the results, or with
// cmp a bool array of their truth (NumPy's OO->? loop); of a 0-d array the element itself (a NumPy bool for cmp), as
// NumPy's ufunc unwraps it
function stdNumberLoop(a: NDArray, o: any, f: (x: any, y: any) => any, cmp: boolean): any {
  const out: any = cmp ? empty(a.shape, D.bool) : objEmpty(a.shape), d = a.data, od = out.data;
  const order = iterAxisOrder(a.ndim, [a.strides]).reverse();
  const pick = (xs: number[]) => order.map((i) => xs[i]);
  loop2(pick(a.shape), pick(a.strides), a.offset, pick(out.strides), out.offset, (p, q) => {
    const r = f(pyPlain(a.dt, d, p), o);
    od[q] = cmp ? (r ? 1 : 0) : r;
  });
  if (a.ndim > 0) return out;
  return cmp ? pyScalarOf(D.bool, od, 0) : od[0];
}
// (an element that is a bytearray or a live memoryview: its items as an array, bufferArray's; anything else null)
function nestedBuffer(x: any): NDArray | null {
  if (x === null || typeof x !== "object" || x instanceof NDArray || x instanceof Obj.FloatBox) return null;
  const b = bufferItems(x);
  return b === null ? null : bufferArray(b, null);
}

// Write nested Python data into a fresh array.
function floatCastOverflow(dt: DType, v: number): boolean {
  if (dt.name !== "float32" || !Number.isFinite(v) || Number.isFinite(Math.fround(v))) return false;
  fpWeaks++;
  scalarStatus("over", "cast");
  return true;
}
function fill(out: NDArray, x: any) {
  const d = out.data, cplx = out.dt.cplx, dt = out.dt;
  let k = 0;
  const put = (v: any) => {
    // (a NumPy number into an integer dtype: cast as its array is, where it is the whole data, and an integer into an
    // unsigned dtype anywhere; else read as a Python number of its value, below)
    if (dt.isInt && v instanceof Obj.PrimBox) {
      const from = scalarDt(Obj.typeOf(v));
      if (from !== undefined && (v === x ? from.isInt || from.kind === "f" : dt.kind === "u" && from.isInt)) {
        if (from.isInt) d[k++] = wideItemTo(dt, scalarBig(pyScalar(v, true)!));
        else {
          castInvalid = false;
          d[k++] = floatToInt(dt, pyScalar(v)!.v);
          warnInvalidCast();
        }
        return;
      }
    }
    v = nestedBuffer(v) ?? v;
    if (v instanceof StrArray || v instanceof NDArray || v instanceof ObjArray) {
      const before = fpCasts, c = v instanceof NDArray ? copy(v, dt) :
        (v instanceof StrArray ? strAstype(v, dt) : objAstype(v, dt, "C")) as NDArray;
      if (fpWatch && fpCasts === before) fpCast(v, c);
      const w = cplx ? 2 : 1;
      d.set(c.data.subarray(0, c.size * w), k * w);
      k += c.size;
      return;
    }
    if (isSeq(v)) {
      for (const it of seqItems(v)) put(it);
      return;
    }
    // A NumPy string scalar supplies its stored text, without trailing NULs, to
    // the bool, unsigned and inexact casts, and to a signed one when it is the
    // whole input. In a list int() sees the NULs, as it does a plain Python str's.
    if ((!dt.isInt || dt.kind === "u" || !isSeq(x)) && v instanceof Obj.PrimBox && Obj.typeOf(v) === strScalar && v.$v.endsWith("\0")) {
      v = strScalarOf(stripNuls(v.$v));
    }
    if (dt.kind === "b") {
      d[k++] = +O.truth(v);
      return;
    }
    if (strLike(v) || v instanceof Obj.PyBytes) {
      // (complex() takes no bytes: NumPy reads them as UTF-8 text)
      if (cplx && v instanceof Obj.PyBytes) v = Obj.callObj(Obj.getattr(v, "decode"), ["utf-8"]);
      v = Obj.callObj(cplx ? T.complex : dt.isInt ? T.int : T.float, [v]);
      if (dt.name === "float32" && !fpWatch) floatCastOverflow(dt, toNum(v));
    }
    if (cplx && v !== null && typeof v === "object" && putCplxWords(d, k, v.$cw)) {
      // (a complex scalar's NaN words, pyScalarOf's)
    } else if (cplx) {
      const c = toC(v);
      d[2 * k] = c[0];
      d[2 * k + 1] = c[1];
      if (fpWatch && dt === D.complex64) fpItem(v, c);
    } else if (v !== null && typeof v === "object" && v.$f32 !== undefined && f32Bits(d) !== d) f32Bits(d)[k] = v.$f32; // (a float32 NaN scalar's bits, pyScalarOf's)
    else {
      const n = toNum(v, dt);
      d[k] = castNum(dt, n);
      if (fpWatch && dt.name === "float32") fpItem(v, [n]);
    }
    k++;
  };
  put(x);
}

// NumPy 2: a Python int that does not fit the array's integer type is an error.
// (first, as NumPy 2's: one no C long holds, OverflowError "Python int too
// large to convert to C long" (uint64 takes its own range); then the
// dtype's range; with int64 or uint64, one a double holds exactly:
// Sagebrush's are doubles. A comparison takes any int, exactly: bigCompare)
const I64MIN = -(2n ** 63n), I64MAX = 2n ** 63n - 1n, U64MAX = 2n ** 64n - 1n;
function checkWeak(dt: DType, w: Weak) {
  checkWeakRange(dt, w);
  if (isWide(dt) && w.inexact) wideRefuse(dt);
}
function checkWeakRange(dt: DType, w: Weak) {
  if (w.big !== undefined) cLongRange(dt, w.big);
  checkPyInt(dt, w.v, w.big);
}
// (a Python int no C long holds: NumPy's OverflowError, whatever the integer dtype; uint32 and uint64 convert through
// an unsigned long, up to 2**64 - 1)
function cLongRange(dt: DType, big: bigint) {
  if (dt.kind === "u" && dt.itemsize >= 4 ? big < I64MIN || big > U64MAX : big < I64MIN || big > I64MAX) {
    raise(T.OverflowError, dt === D.longlong || dt === D.ulonglong ? "int too big to convert" : "Python int too large to convert to C long");
  }
}
const MINMAX_OPS: Record<string, boolean> = { maximum: true, minimum: true, fmax: true, fmin: true };
function bigMinMax(op: string, ct: DType, arr: NDArray, big: bigint): NDArray {
  const max = op === "maximum" || op === "fmax";
  const res = empty(arr.shape, ct), od = res.data, d = arr.data;
  loop1(arr.shape, arr.strides, arr.offset, (p, k) => {
    const x = d[p];
    if (max ? BigInt(x) >= big : BigInt(x) <= big) od[k] = x;
    else wideRefuse(ct);
  });
  return res;
}
const CMP_OPS: Record<string, (a: bigint, b: bigint) => boolean> = {
  equal: (a, b) => a === b, not_equal: (a, b) => a !== b, less: (a, b) => a < b,
  less_equal: (a, b) => a <= b, greater: (a, b) => a > b, greater_equal: (a, b) => a >= b,
};
// (an integer array compared with a Python int a double does not hold
// exactly, or past int64: element by element, exactly, as NumPy 2)
function bigCompare(op: string, A: { arr: NDArray; weak: Weak | null }, B: { arr: NDArray; weak: Weak | null }, big: bigint): NDArray {
  const left = A.weak === null, arr = left ? A.arr : B.arr;
  const f = CMP_OPS[op];
  const res = empty(arr.shape, D.bool), od = res.data, d = arr.data;
  loop1(arr.shape, arr.strides, arr.offset, (p, k) => {
    const x = BigInt(d[p]);
    od[k] = +(left ? f(x, big) : f(big, x));
  });
  return res;
}
function checkPyInt(dt: DType, v: number, exact?: bigint) {
  const rg = RANGE[dt.name];
  if (rg && (v < rg[0] || v > rg[1])) raise(T.OverflowError, `Python integer ${exact ?? BigInt(v)} out of bounds for ${dt.name}`);
  if (dt.kind === "u" && v < 0) raise(T.OverflowError, `Python integer ${exact ?? BigInt(v)} out of bounds for ${dt.name}`);
}

// The one admission of a Python value into int64 or uint64 storage
// (creation, assignment, full, NumPy scalars): the ORIGINAL value checked:
// an integer (an __index__ or __int__ object's integer, before any float)
// within the dtype (NumPy's OverflowError) and one a double holds exactly
// (else refused); a float through castNum (finite, truncated, in range)
export function admitWide(v: any, dt: DType): number {
  if (typeof v === "boolean") return +v;
  if (typeof v === "number") {
    if (!Number.isInteger(v)) return castNum(dt, v);
    if (dt.kind === "u" && v < 0) raise(T.OverflowError, `Python integer ${BigInt(v)} out of bounds for ${dt.name}`);
    return v + 0;
  }
  if (typeof v === "bigint") {
    cLongRange(dt, v);
    const lo = dt.kind === "u" ? 0n : -(2n ** 63n), hi = dt.kind === "u" ? 2n ** 64n - 1n : 2n ** 63n - 1n;
    if (v < lo || v > hi) raise(T.OverflowError, `Python integer ${BigInt(v)} out of bounds for ${dt.name}`);
    const n = Number(v);
    return BigInt(n) === v ? n : wideRefuse(dt);
  }
  if (v instanceof Obj.FloatBox) return castNum(dt, v.v);
  // (an int subclass by its own __int__ if it overrides int's, as NumPy
  // converts it; a NumPy scalar or another subclass by its value)
  const t = Obj.typeOf(v);
  const ownInt = Obj.lookupType(t, "__int__");
  if (Obj.isinstance(v, T.int) && ownInt !== undefined && ownInt !== T.int.$dict.get("__int__")) return admitWide(Ty.intCall(v), dt);
  const u = Obj.unbox(v);
  if (u !== v) return admitWide(u, dt);
  if (v !== null && typeof v === "object" && v.$npscalar !== undefined) return admitWide(v.$npscalar, dt);
  if (v instanceof PyComplex) return complexInto(dt, v);
  // (another object as NumPy converts it: __int__, then __index__; one
  // with neither refused, its __float__ never called)
  if (ownInt !== undefined || Obj.lookupType(t, "__index__") !== undefined) return admitWide(Ty.intCall(v), dt);
  return raise(T.TypeError, `int() argument must be a string, a bytes-like object or a real number, not '${typeName(v)}'`);
}
// (a NumPy float scalar: np.float64 or np.float32, a Python float subclass here)
const isFloatScalar = (v: any): boolean => typeName(v) === "float64" || typeName(v) === "float32";
// (a Python float or a NumPy float scalar)
function isPyFloat(v: any): boolean {
  const u = typeof v === "object" && v !== null ? Obj.unbox(v) : v;
  return (typeof u === "number" && !Number.isInteger(u)) || u instanceof Obj.FloatBox || isFloatScalar(v);
}
// (the methods an instance of a subclass of int or float, no NumPy scalar, converts itself by where its class defines
// them: float() for a float dtype, int() for an integer one, complex() for a complex one)
const OWN_METHODS: Record<string, string[]> = { f: ["__float__"], i: ["__int__"], c: ["__complex__"] };
const ownMethods = new WeakMap<object, string>();
function convertsItself(v: any, dt: DType): boolean {
  if (!(v instanceof Obj.PrimBox)) return false;
  const t = Obj.typeOf(v);
  let has = ownMethods.get(t);
  if (has === undefined) {
    has = "";
    const base = scalarDt(t) !== undefined ? null : t.$mro.includes(T.int) ? T.int : t.$mro.includes(T.float) ? T.float : null;
    if (base !== null) {
      for (const k of ["f", "i", "c"]) if (OWN_METHODS[k].some((m) => Obj.lookupType(t, m) !== Obj.lookupType(base, m))) has += k;
      // (complex() takes an int's __float__; a float's value it reads itself)
      if (base === T.int && has.startsWith("f") && !has.endsWith("c")) has += "c";
      // (into bool its truth, never another of its values)
      if (has !== "") has += "b";
    }
    ownMethods.set(t, has);
  }
  return has !== "" && has.includes(dt.isInt ? "i" : dt.kind);
}
function toNum(v: any, dt?: DType): number {
  if (dt !== undefined && dt.kind !== "b" && v instanceof Obj.PrimBox && convertsItself(v, dt)) return toNum(Obj.callObj(dt.isInt ? T.int : T.float, [v]), dt);
  // (None into a float dtype is NaN and into bool False, as NumPy converts it; into an integer one int()'s TypeError
  // below)
  if (v === null && dt !== undefined && (dt.kind === "f" || dt.kind === "b")) return dt.kind === "f" ? NaN : 0;
  // (a complex number into bool: its truth, as NumPy's)
  if (dt !== undefined && dt.kind === "b" && v !== null && typeof v === "object") {
    const c = v instanceof PyComplex ? v : v.$npscalar;
    if (c instanceof PyComplex) return c.re !== 0 || c.im !== 0 ? 1 : 0;
  }
  // (a NumPy float scalar into an unsigned dtype is cast, as NumPy packs it: its per-element conversion, with the
  // warning, #2149; into a signed one, by int(), as a Python float below)
  if (dt && dt.kind === "u" && isFloatScalar(v)) {
    castInvalid = false;
    const r = floatToInt(dt, Number(Obj.unbox(v) instanceof Obj.FloatBox ? (Obj.unbox(v) as any).v : Obj.unbox(v)));
    warnInvalidCast();
    return r;
  }
  // (a Python float into an integer dtype, as NumPy converts it: by int(), NaN and infinity refused in its words,
  // the rest truncated and checked as a Python int, #2149)
  const fu = dt && dt.isInt && typeof v === "object" && v !== null ? Obj.unbox(v) : v;
  if (dt && dt.isInt && ((typeof fu === "number" && !Number.isInteger(fu) && (Object.is(fu, v) || isFloatScalar(v))) || fu instanceof Obj.FloatBox)) {
    const f: number = typeof fu === "number" ? fu : fu.v;
    if (Number.isNaN(f)) raise(T.ValueError, "cannot convert float NaN to integer");
    if (!Number.isFinite(f)) raise(T.OverflowError, "cannot convert float infinity to integer");
    const n = Math.trunc(f) + 0;
    // (as NumPy checks it: first as a C long (an unsigned one for uint32 and uint64), then in the dtype's bounds,
    // which past 2**53 only the 64-bit types have)
    if (!(n >= -9223372036854775808 && n < (dt.kind === "u" && dt.itemsize >= 4 ? 18446744073709551616 : 9223372036854775808))) raise(T.OverflowError, "Python int too large to convert to C long");
    if (!Number.isSafeInteger(n) && !isWide(dt)) raise(T.OverflowError, `Python integer ${BigInt(n)} out of bounds for ${dt.name}`);
    return toNum(Number.isSafeInteger(n) ? n : BigInt(n), dt);
  }
  if (dt && isWide(dt)) return admitWide(v, dt);
  if (typeof v === "number") {
    if (dt && dt.isInt && Number.isInteger(v)) checkPyInt(dt, v);
    return v;
  }
  if (typeof v === "boolean") return +v;
  // (a NumPy complex scalar into a float dtype: its real part, with NumPy's ComplexWarning for each value, as NumPy's
  // cast of the scalar; a Python complex is refused below)
  if (dt && dt.kind === "f" && v !== null && typeof v === "object") {
    const c = v instanceof PyComplex ? v : v.$npscalar;
    if (c instanceof PyComplex && isNpComplex(v)) {
      warnComplexCast();
      return c.re;
    }
  }
  if (typeof v === "bigint") {
    if (dt && dt.isInt) {
      cLongRange(dt, v);
      // (the dtype's range, the int in the message as it is, not as a double; every non-wide integer dtype has one, and
      // int64/uint64 went to admitWide above)
      const rg = RANGE[dt.name];
      if (rg && (v < BigInt(rg[0]) || v > BigInt(rg[1]))) raise(T.OverflowError, `Python integer ${v} out of bounds for ${dt.name}`);
    }
    // (into int64 or uint64 only if a double holds it exactly)
    if (dt && isWide(dt) && BigInt(Number(v)) !== v) wideRefuse(dt);
    if (dt && dt.kind === "f") pastDouble(v);
    return Number(v);
  }
  const u = Obj.unbox(v);
  if (u !== v) return toNum(u, dt);
  if (v instanceof Obj.FloatBox) return v.v;
  if (v !== null && typeof v === "object" && v.$npscalar !== undefined) return toNum(v.$npscalar, dt);
  if (v instanceof PyComplex) {
    if (dt) return complexInto(dt, v);
    raise(T.TypeError, "can't convert complex to float");
  }
  // (into an integer dtype by int(), which takes no __float__)
  if (dt && dt.isInt && v !== null && typeof v === "object" && !INT_METHODS.some((m) => Obj.lookupType(Obj.typeOf(v), m) !== undefined)) notNumber(dt, v);
  if (dt && dt.isInt && v !== null && typeof v === "object" && !anyArray(v) && !hasArrayProtocol(v)) return toNum(Ty.intCall(v), dt);
  const f = isRational(v) ? rationalFloat(v) : Ty.floatCallSafe(v);
  if (f === undefined) return notNumber(dt, v);
  return f;
}
// (a NumPy complex scalar into an integer dtype: its real part cast, with NumPy's ComplexWarning; a Python complex is
// no number there)
function complexInto(dt: DType, v: PyComplex): number {
  // (a subclass of complex with a __float__ or an __int__ of its own, read by it)
  if (!isNpComplex(v) && dt.kind !== "b" && Obj.lookupType(Obj.typeOf(v), dt.isInt ? "__int__" : "__float__") !== undefined)
    return toNum(Obj.callObj(dt.isInt ? T.int : T.float, [v]), dt);
  if (!dt.isInt || !isNpComplex(v)) return notNumber(dt, v);
  warnComplexCast();
  // (into a signed type by int(), checked; into an unsigned one cast)
  if (dt.kind === "i") return toNum(O.mkfloat(v.re), dt);
  castInvalid = false;
  const r = floatToInt(dt, v.re);
  warnInvalidCast();
  return r;
}
const INT_METHODS = ["__int__", "__index__", "__trunc__"];
// (whether an object with items has a conversion of its own into the dtype: one value of it is that number, its items
// never read)
function ownConversion(dt: DType, v: any): boolean {
  const own = dt.isInt ? INT_METHODS : dt.cplx ? ["__complex__", "__float__", "__index__"] : dt.kind === "b" ? [] : ["__float__", "__index__"];
  return own.some((m) => Obj.lookupType(Obj.typeOf(v), m) !== undefined);
}
// (a value that is no number, refused in the words of the Python call NumPy converts it by: int() for an integer dtype)
function notNumber(dt: DType | undefined, v: any): never {
  if (dt?.kind === "f" && v !== null && typeof v === "object" && !anyArray(v)) {
    const t = Obj.typeOf(v);
    if (Obj.lookupType(t, "__getitem__") !== undefined && Obj.lookupType(t, "__len__") !== undefined && !noSeq(t))
      raise(T.ValueError, "setting an array element with a sequence.");
  }
  return raise(T.TypeError, dt?.isInt ? `int() argument must be a string, a bytes-like object or a real number, not '${typeName(v)}'`
    : dt?.cplx ? `must be real number, not ${typeName(v)}` : `float() argument must be a string or a real number, not '${typeName(v)}'`) as never;
}
// (a Python int past a double's range into a float or complex dtype)
function pastDouble(v: any): void {
  if (typeof v === "bigint" && !Number.isFinite(Number(v))) raise(T.OverflowError, "int too large to convert to float");
}
// (whether a list or tuple holds an object with __array__ that is no array)
function holdsProtocol(x: any): boolean {
  if (!isSeq(x)) return !anyArray(x) && hasArrayProtocol(x);
  return protocolSeq(x) || (Array.isArray(x) && x.some(holdsProtocol));
}
// (whether a list or tuple holds an object that is no number, text, sequence or array, or a number that converts itself:
// converted one by one into the array's own dtype)
// (a Rational too, whose int() or truth its float need not give)
function holdsOther(dt: DType, x: any): boolean {
  if (isRational(x)) return true;
  if (Array.isArray(x)) return x.some((v) => holdsOther(dt, v));
  return typeof x === "object" && !(x instanceof Obj.FloatBox) && (x instanceof Obj.PrimBox ? convertsItself(x, dt) : otherObject(x));
}
// (one value packed into dt)
function packed(dt: DType, v: any): NDArray {
  const r = empty([], dt);
  if (v instanceof Obj.PyBytes) fill(r, v);
  else if (dt.cplx) [r.data[0], r.data[1]] = toC(v);
  else if (dt.kind === "b") r.data[0] = O.truth(v) ? 1 : 0;
  else r.data[0] = castNum(dt, toNum(v, dt));
  return r;
}
// (an item set in an int64 array: a NumPy integer checked as a Python int, where np.array(v, int64) casts it)
function itemInto(dt: DType, v: any): NDArray {
  if (dt.kind !== "i" || !isWide(dt) || !(v instanceof Obj.PrimBox) || !scalarDt(Obj.typeOf(v))?.isInt) return fromPy(v, dt, undefined, true);
  const r = empty([], dt);
  r.data[0] = admitWide(v, dt);
  return r;
}
// (None, alone or in a sequence, into a float, complex or bool array: NaN or False, as np.array(v, dtype) converts it;
// such a value goes through fromPy with the array's dtype)
function noneInto(dt: DType, v: any): boolean {
  if ((dt.kind === "f" || dt.kind === "c" || dt.kind === "b") && hasItem(v, (x) => x === null)) return true;
  // (a Python complex among a list's items, into a real dtype: refused there, never its real part)
  return !dt.cplx && dt.kind !== "b" && isSeq(v) && hasItem(v, (x) => x instanceof PyComplex && !isNpComplex(x));
}
function hasItem(v: any, is: (x: any) => boolean): boolean {
  return is(v) || (isSeq(v) && !strLike(v) && seqItems(v).some((x) => hasItem(x, is)));
}
// (ndarray.fill's value is one scalar, as NumPy's: a list, tuple or range is no array there; into bool its truth,
// into a float dtype NumPy's ValueError, into a complex or integer one the scalar conversion's TypeError; an
// ndarray of one or more dimensions likewise, a size-1 one's truth into bool; a Python complex into a real dtype
// float()'s or int()'s TypeError, a NumPy complex scalar cast, its real part, as NumPy's)
// (a NumPy complex scalar: an instance of numpy.complexfloating, a subclass's too, whatever its name; the library's
// own class found along the value's MRO, so rebinding np.complexfloating changes nothing)
const isNpComplex = (v: any): boolean => Obj.typeOf(v).$mro.some((c: any) => c.$name === "complexfloating" && c.$dict.get("__module__") === "numpy");
// (an object that is no number, no sequence and no array: read once, by int(), float() or complex(), into the dtype)
function otherObject(v: any): boolean {
  if (v instanceof Obj.FloatBox || v instanceof NDArray) return false;
  return v !== null && typeof v === "object" && !isSeq(v) && !anyArray(v) && !strLike(v) && !(v instanceof Obj.PyBytes) && !(v instanceof PyComplex)
    && pyScalar(v, true) === null && !hasArrayProtocol(v) && bufferItems(v) === null;
}
function fillValue(dt: DType, v: any): NDArray {
  if (isRational(v)) return packed(dt, v);
  if (dt.kind === "f" && (typeof v === "number" || (v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float))) return operand(v).arr;
  if (strLike(v) || (v instanceof StrArray && v.ndim === 0)) {
    return dt.kind === "b" ? fromPy(O.truth(v instanceof StrArray ? v.data[v.offset] : v), dt) : fromPy(v, dt, undefined, true);
  }
  if (v instanceof Obj.PyBytes && !(v instanceof Obj.PyByteArray)) return packed(dt, v);
  if ((v instanceof NDArray || v instanceof StrArray) && v.ndim > 0) {
    if (dt.cplx) raise(T.TypeError, "only 0-dimensional arrays can be converted to Python scalars");
    if (dt.kind !== "b" || v.size !== 1) raise(T.ValueError, "setting an array element with a sequence.");
    return v instanceof StrArray ? (strAstype(v, dt) as NDArray) : v;
  }
  if (v instanceof PyComplex && !dt.cplx && dt.kind !== "b" && !isNpComplex(v)) {
    // (a subclass's own __float__ or __int__)
    if (Obj.lookupType(Obj.typeOf(v), dt.isInt ? "__int__" : "__float__") !== undefined) return packed(dt, v);
    if (dt.kind === "f") raise(T.TypeError, `float() argument must be a string or a real number, not '${typeName(v)}'`);
    raise(T.TypeError, `int() argument must be a string, a bytes-like object or a real number, not '${typeName(v)}'`);
  }
  if (v instanceof FlatIter) {
    if (dt.kind === "b") return fromPy(O.truth(v), dt);
    raise(T.TypeError, dt.cplx ? "must be real number, not numpy.flatiter" : dt.kind === "f" ? "float() argument must be a string or a real number, not 'numpy.flatiter'"
      : "int() argument must be a string, a bytes-like object or a real number, not 'numpy.flatiter'");
  }
  if (v instanceof Obj.PrimBox && convertsItself(v, dt)) return packed(dt, v);
  if (isSeq(v) || seqLike(v)) {
    if (ownConversion(dt, v)) return packed(dt, v);
    if (dt.kind === "b") return fromPy(O.truth(v), dt);
    if (dt.kind === "f") raise(T.ValueError, "setting an array element with a sequence.");
    if (dt.cplx) raise(T.TypeError, `must be real number, not ${typeName(v)}`);
    raise(T.TypeError, `int() argument must be a string, a bytes-like object or a real number, not '${typeName(v)}'`);
  }
  if (dt.kind === "f" || dt.cplx) pastDouble(v);
  else if (isWide(dt) && (typeof v === "bigint" || v instanceof Obj.PrimBox)) return itemInto(dt, v);
  else if (dt.kind === "i" && v instanceof PyComplex) return packed(dt, v);
  return v === null || otherObject(v) ? fromPy(v, dt) : operand(v).arr;
}
function toC(v: any): [number, number] {
  // (None into a complex dtype is NaN in both parts, as NumPy converts it)
  if (v === null) return [NaN, NaN];
  if (v instanceof PyComplex) return [v.re, v.im];
  if (v instanceof Obj.PrimBox && convertsItself(v, D.complex128)) {
    const c = Obj.callObj(T.complex, [v]) as PyComplex;
    return [c.re, c.im];
  }
  if (v !== null && typeof v === "object" && v.$npscalar instanceof PyComplex) return [v.$npscalar.re, v.$npscalar.im];
  pastDouble(v);
  if (typeof v === "number" || isRational(v) || pyScalar(v, true) !== null) return [toNum(v), 0];
  if (v !== null && typeof v === "object" && !anyArray(v) && Obj.lookupType(Obj.typeOf(v), "__complex__") !== undefined) {
    const c = Obj.callObj(T.complex, [v]);
    if (c instanceof PyComplex) return [c.re, c.im];
  }
  return [Ty.floatCallSafe(v) ?? notNumber(D.complex128, v), 0];
}

// (a function of its own: what it gives is kept with the storage, and must not keep the array viewed)
function storageOver(dt: DType, whole: boolean, constant: boolean): (bytes: Uint8Array) => any {
  const unit = dt.itemsize / (dt.cplx ? 2 : 1);
  return (bytes) => (!isWide(dt) && dt.order !== ">" && whole && bytes.byteOffset % unit === 0
    ? new dt.ctor(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / unit)) : byteStorage(dt, bytes, constant));
}
// a's bytes, shared, as dt's: a's dtype in the other byte order
function swappedStorage(a: NDArray, dt: DType): any {
  const d = a.data;
  // (they are doubles here, whose bytes aren't the integers')
  if (isWide(dt) && d instanceof Float64Array)
    raise(T.NotImplementedError, "ndarray.view of a native int64 or uint64 array in the other byte order is not supported yet (astype gives a converted copy)");
  const wrap = storageOver(dt, Number.isInteger(a.offset) && a.strides.every(Number.isInteger), d.constant);
  // (all the bytes: an unaligned array's need not be a whole number of elements)
  const raw = new Uint8Array(d.buffer, d.byteOffset, d.raw?.byteLength ?? d.length * d.BYTES_PER_ELEMENT), owner = mutableStorage.get(d)?.owner;
  return owner ? exportedStorage(owner, raw, wrap) : wrap(raw);
}
function dtypeView(a: NDArray, dt: DType): NDArray {
  const swap = dt.itemsize > 1 && (dt.order === ">") !== (a.dt.order === ">");
  // (no elements: no bytes to share, even of a native 64-bit array)
  const data = !swap ? a.data : a.size === 0 && a.data instanceof Float64Array ? storage(dt, 0) : swappedStorage(a, dt);
  return viewOf(new NDArray(dt, data, a.shape.slice(), keepStrides(a.strides), a.offset, a.base ?? a), a);
}

export function asarray(x: any, dtype: any = null): NDArray {
  x = unflat(x);
  if (x instanceof NDArray) return dtype === null || toDtype(dtype) === x.dt ? x : copy(x, toDtype(dtype));
  return fromPy(x, dtype);
}
// NumPy's __array__ protocol: an object with an __array__ method stands for
// the array that returns, at the top or nested in lists.  discover meets such
// an object only where it would otherwise refuse it (a leaf that isn't a
// number, or one whose shape doesn't fit), so plain data pays nothing: then
// the data is rebuilt with each such object replaced by its array, once, and
// discovered again.  The method is NumPy's call: no arguments, the requested
// dtype positionally, and np.array's copy= keyword at the top only.  A list
// or tuple subclass with __array__ is its array, not a sequence, as NumPy's.
const PROTOCOL = { mark: "array protocol" };
// (discover meets a string, or the protocol gives a string array: fromPy
// makes a string array if its caller takes one, else refuses)
const STRS = { mark: "strings" };
// (discover meets a value that is no number and no string, None or a dict:
// fromPy makes an object array if its caller takes one, as NumPy's np.array)
const OBJS = { mark: "objects" };
// (discover meets an object NumPy takes as a sequence, userSeq: fromPy reads each one's items into a list, and
// starts again)
const SEQS = { mark: "sequences" };
// The items of an object NumPy takes as a sequence that is no list, tuple or range, a deque or an instance of a class
// with __len__ and __getitem__: PySequence_Check, a length, then its items; null for any other value, a mapping
// type's (a dict's) and one whose items raise a KeyError among them, which NumPy takes as one object.
const NOT_SEQS = new Set(["mappingproxy", "GenericAlias", "ctypes"]);
// (a polynomial of Sage's, which has a parent, is a ring element, never its coefficients)
const noSeq = (t: any): boolean => t.$mro.includes(T.dict) || NOT_SEQS.has(t.$name) || (t.$name === "Polynomial" && Obj.lookupType(t, "parent") !== undefined);
// (the values a fromPy call has found to be one object, not a sequence)
let seqsRead: Set<any> | null = null;
// (whether x's class makes it such a sequence, none of its methods called)
function seqLike(x: any): boolean {
  if (x === null || typeof x !== "object" || Array.isArray(x) || x instanceof Obj.FloatBox || x instanceof Obj.PrimBox) return false;
  const t = Obj.typeOf(x);
  if (Obj.lookupType(t, "__getitem__") === undefined) return false;
  if (sagePoly(t)) return !seqsRead?.has(x) && polyCoefficients(x);
  if (Obj.lookupType(t, "__len__") === undefined || noSeq(t)) return false;
  if (isSeq(x) || x instanceof PyComplex || x instanceof Obj.PyBytes || x instanceof DType || x instanceof StrDType || x instanceof ObjDType || anyArray(x) || Obj.isType(x) || strLike(x)) return false;
  return !seqsRead?.has(x) && bufferItems(x) === null && !hasArrayProtocol(x);
}
function userSeq(x: any): any[] | null {
  const read = seqsRead;
  if (read?.has(x)) return null;
  if (!seqLike(x)) return null;
  // (a deque's items as one list: its iterator, Python code here, ends with an exception)
  const t = Obj.typeOf(x);
  if (sagePoly(t)) return O.toArray(Obj.callObj(Obj.getattr(x, "list"), []));
  // (an array.array of characters is NumPy's '<U1' buffer: a NUL is the empty string)
  if (x instanceof PyArray && x.tc === "u") return O.toArray(x).map((c: any) => (c === "\0" ? "" : c));
  if (t.$name === "deque" && t.$dict.get("__module__") === "collections") {
    return O.toArray(Obj.callObj(Obj.getattr(x, "_items"), []));
  }
  // (its methods may make arrays of their own)
  seqsRead = null;
  let r: any[] | null = null;
  try {
    try {
      O.len(x);
    } catch (e) {
      if (noLength(e)) read?.add(x);
      else throw e;
      return null;
    }
    r = O.toArray(x);
  } catch (e) {
    if (!Obj.isinstance(e, T.KeyError)) throw e;
  } finally {
    seqsRead = read;
  }
  if (r === null) read?.add(x);
  return r;
}
// (an array.array of characters as NumPy reads its buffer: strings of one character each, "<U1" where it has none too)
function charArray(x: PyArray): StrArray {
  const out = strEmpty([x.n], strDtype(1));
  O.toArray(x).forEach((c: any, i: number) => (out.data[i] = strStore(c, 1)));
  return out;
}
const NO_ATTR = { mark: "no __array__" };
// A protocol descriptor is read once. The data object itself owns the
// storage. An address (even zero) can never stand for a managed buffer.
class ArrayInterface {
  constructor(public spec: any) {}
  view(): NDArray {
    if (!(this.spec instanceof Obj.PyDict)) raise(T.ValueError, "Invalid __array_interface__ value, must be a dict");
    const field = (name: string) => Obj.dictGet(this.spec, name);
    const type = field("typestr"), shape = field("shape"), data = field("data");
    const steps = field("strides") ?? null, offset = field("offset");
    if (type === undefined) raise(T.ValueError, "Missing __array_interface__ typestr");
    if (typeof type !== "string" && !(type instanceof Obj.PyBytes)) raise(T.TypeError, "__array_interface__ typestr must be a string");
    if (data === undefined || data === null) raise(T.NotImplementedError, "__array_interface__ without a data buffer is not supported");
    if (Obj.isinstance(data, T.tuple)) {
      if (data.length !== 2) raise(T.TypeError, "__array_interface__ data must be a 2-tuple with (data pointer integer, read-only flag)");
      if (!Obj.isinstance(data[0], T.int)) raise(T.TypeError, "first element of __array_interface__ data tuple must be an integer.");
      raise(T.NotImplementedError, "__array_interface__ integer data pointers are not supported");
    }
    if (Obj.isinstance(data, T.int)) raise(T.NotImplementedError, "__array_interface__ integer data pointers are not supported");
    const dt = toDtype(optionText(type, "typestr"));
    if (shape === undefined) raise(T.ValueError, "Missing __array_interface__ shape");
    if (!Obj.isinstance(shape, T.tuple)) raise(T.TypeError, "shape must be a tuple");
    if (steps !== null && !Obj.isinstance(steps, T.tuple)) raise(T.TypeError, "strides must be a tuple");
    if (offset !== undefined && !Obj.isinstance(offset, T.int)) raise(T.TypeError, "__array_interface__ offset must be an integer");
    const descr = field("descr");
    if (descr != null && !O.eqBool(descr, [tuple(["", type])])) raise(T.NotImplementedError, "__array_interface__ descr is not supported");
    if (field("version") !== undefined && !O.eqBool(field("version"), 3)) raise(T.NotImplementedError, "only __array_interface__ version 3 is supported");
    return makeArray(shapeBig(shape), dt, data, BigInt(O.index(offset ?? 0)), steps === null ? null : shapeBig(steps), "C", undefined, true);
  }
}
function arrayMethod(x: any): any {
  if (x === null || typeof x !== "object" || x instanceof NDArray || x instanceof DType || isRational(x) || pyScalar(x) !== null) return undefined;
  if (Array.isArray(x) && (Obj.typeOf(x) === T.list || Obj.typeOf(x) === T.tuple)) return undefined;
  // (a property or a __getattr__ that raises AttributeError: the object has none, as NumPy looks both names up)
  const own = (name: string) => {
    try {
      return Obj.getattr(x, name, NO_ATTR);
    } catch (e) {
      if (!Obj.isinstance(e, T.AttributeError)) throw e;
      return NO_ATTR;
    }
  };
  const spec = own("__array_interface__");
  if (spec !== NO_ATTR) return new ArrayInterface(spec);
  const m = own("__array__");
  return m === NO_ATTR ? undefined : m;
}
function hasArrayProtocol(x: any): boolean {
  return arrayMethod(x) !== undefined;
}
// (the dtype of a NumPy array or number; null for anything else)
const npDt = (x: any): DType | null => (x instanceof NDArray ? x.dt
  : x instanceof Obj.PrimBox || x instanceof Obj.FloatBox || x instanceof PyComplex || (x !== null && typeof x === "object" && x.$npscalar !== undefined) ? scalarDt(Obj.typeOf(x)) ?? null : null);
// (a list or tuple whose type isn't exactly list or tuple, with __array__)
function protocolSeq(x: any): boolean {
  const t = Obj.typeOf(x);
  return t !== T.list && t !== T.tuple && hasArrayProtocol(x);
}
// (an operand that makes a binary operation's result an array: an ndarray, a
// list, or an object with the protocol)
function isArrayLike(v: any): boolean {
  return v instanceof NDArray || Array.isArray(v) || hasArrayProtocol(v);
}
// (a list or tuple, nested to MAX_DIMS levels, holding an object array)
function holdsObjArray(x: any, path: any[] = []): boolean {
  if (!isSeq(x) || strLike(x) || anyArray(x) || path.length >= MAX_DIMS || path.includes(x)) return false;
  path.push(x);
  const found = seqItems(x).some((v) => v instanceof ObjArray || holdsObjArray(v, path));
  path.pop();
  return found;
}
// (what an __array__ gave; a numpy.matrix, which NumPy has as an array: the array it holds)
function heldArray(r: any): any {
  if (r === null || typeof r !== "object" || anyArray(r) || Obj.lookupType(Obj.typeOf(r), "_reflected_first") === undefined) return r;
  return Obj.getattr(r, "_a");
}
// (an __array__ called with copy= where given, and whether it is one that doesn't take it)
function askArray(m: any, pos: any[], copyKw: any): [any, boolean] {
  let r: any;
  let legacy = false;
  if (copyKw === undefined) r = Obj.callObj(m, pos);
  else {
    try {
      r = Obj.callKw(m, pos, ["copy"], [copyKw]);
    } catch (e) {
      // (NumPy 2's fallback for a method without copy=: only on the
      // TypeError naming that keyword, with its DeprecationWarning; any
      // other error, the method's own, propagates)
      if (!Obj.isinstance(e, T.TypeError) || !String(Obj.callObj(T.str, [e])).includes(COPY_KW_ERROR)) throw e;
      Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [LEGACY_COPY_WARNING, T.DeprecationWarning, 1]);
      // (a method that can't promise no copy: copy=False is refused before
      // the method runs again, as NumPy's)
      if (copyKw === false) raise(T.ValueError, NO_COPY_ERROR);
      r = Obj.callObj(m, pos);
      legacy = true;
    }
  }
  return [heldArray(r), legacy];
}
// (objOK: the caller takes an object array the method returns, at the top only; elsewhere it is refused)
// (method: __array__ already looked up by the caller, so it is looked up once, as NumPy's)
// (inObjOK: x lies inside the data of a caller that takes an object array (objOK at the top): an object array its
// method gives there is kept in place of x, as a numeric one is, and fromPy makes the whole data an object array of
// the converted items (objFromPy, which goes into them): NumPy's np.asarray([orow]) of an object array's row is a
// (1, n) object array, and a list of two 2x2 SymPy matrices a (2, 2, 2) one; elsewhere it is refused)
// (any: a caller that takes whatever array the method gives, a string or an object one too)
function viaArrayProtocol(x: any, dt: DType | StrDType | ObjDType | null, copyKw: any, objOK = false, method: any = undefined, inObjOK = false, path: any[] = [], any = false): any {
  // (a method already found: x has the protocol, a list or tuple subclass too; not looked up again)
  if (method === undefined && isSeq(x) && !protocolSeq(x)) {
    // Leave deeper sequences to shape discovery. It can reject a ragged
    // dimension earlier, even when a later item contains itself.
    if (path.length >= MAX_DIMS || path.includes(x)) return x;
    path.push(x);
    const items = seqItems(x);
    let changed = false;
    const out = items.map((it) => {
      const v = viaArrayProtocol(it, dt, undefined, false, undefined, objOK || inObjOK, path);
      if (v !== it) changed = true;
      return v;
    });
    path.pop();
    return changed ? out : x;
  }
  const m = method !== undefined ? method : arrayMethod(x);
  if (m === undefined) return x;
  if (m instanceof ArrayInterface) {
    const v = m.view();
    return copyKw !== undefined && copyKw !== null && O.truth(copyKw) ? copyOrder(v, v.dt, "K") : v;
  }
  const pos = dt === null ? [] : [dt];
  let r: any;
  let legacy = false;
  // (the method may make arrays of its own: conversions of their own)
  const op = conversion;
  try {
    [r, legacy] = askArray(m, pos, copyKw);
  } catch (e) {
    ASKED.set(x, { op, e });
    throw e;
  } finally {
    conversion = op;
  }
  ASKED.set(x, { op, shape: anyArray(r) ? r.shape : null });
  if (r instanceof StrArray && (any || copyKw === false || (method !== undefined && objOK))) return legacy && O.truth(copyKw) ? strCopy(r) : r;
  if (r instanceof StrArray) throw STRS;
  if ((objOK || any) && r instanceof ObjArray) return legacy && O.truth(copyKw) ? objCopy(r) : r;
  if (inObjOK && r instanceof ObjArray) return r;
  if (!(r instanceof NDArray)) raise(T.ValueError, "object __array__ method not producing an array");
  // (a method that can't promise a copy: np.array's copy=True copies its result)
  if (legacy && O.truth(copyKw)) r = copyOrder(r, r.dt, "K");
  return r;
}
// b of a @ b, a @= b and b @ a, converted once, as NumPy's matmul converts it: one pass of NumPy's discovery over b, in
// order, each __array__ provider in it (b itself, or an occurrence in its lists and tuples, to any depth) read and
// called once where it is met, its array in its place; fromPy then reads no __array__ again (an ndarray's is not
// looked up). The pass checks the shape as it goes, as discover does: a ragged b is refused where its raggedness is
// met, before the rest is walked (a list shared many times over expands no further than NumPy's own pass would); every
// array met, whatever its dtype, a string array a provider gave included, adds its dimensions before more is walked;
// once the shape is complete (its first element, a scalar or an array), a shape no array could hold is refused as
// its allocation would be (zero dimensions included: an empty one passes), and Stop is polled. (objOK:
// an object array from b's own method kept, as fromPy's caller that takes one gets it; a string array from a
// provider kept as it is, for the caller to refuse, never asked for again)
function matmulOperand(x: any, objOK: boolean): any {
  const shape: number[] & { leaf?: number } = [];
  return protocolOnce(x, 0, shape, { n: 0 }, objOK);
}
function protocolOnce(x: any, depth: number, shape: number[] & { leaf?: number }, walked: { n: number }, objOK: boolean): any {
  if ((++walked.n & 1023) === 0) O.pollInterrupt();
  // (an element of b ends its shape at depth L: a scalar at its own depth, an array of any dtype, a 0-d one
  // included, past its own dimensions (NumPy's discovery ends a shape at an array). Every element is checked where it
  // lies, as discover checks a scalar; the first one completes b's shape, which is sized there, before any other
  // element is walked or provider called: more elements than any array holds refused as an array of it would be, in
  // the element's dtype (an ndarray's) or the one discovery defaults to; its bytes are fromPy's to admit, in the dtype
  // it finds. A zero dimension makes it empty: never refused)
  const ends = (L: number, dt: DType) => {
    if (shape.length > L) inhomogeneous(L, shape);
    if (shape.leaf === undefined) {
      shape.leaf = L;
      if (prod(shape) > ARRAY_LIMITS.elements) admitArray(shape, dt);
    }
    if (shape.leaf !== L) inhomogeneous(Math.min(L, shape.leaf), shape);
  };
  // (an array's dimensions, as discover takes an ndarray's, whatever its dtype; then where it ends)
  const arr = <A extends { shape: number[] }>(r: A, dt = r instanceof NDArray ? r.dt : D.float64): A => {
    if (depth + r.shape.length > MAX_DIMS) nestedTooDeep();
    for (let i = 0; i < r.shape.length; i++) setDim(shape, depth + i, r.shape[i]);
    ends(depth + r.shape.length, dt);
    return r;
  };
  if (x instanceof NDArray || x instanceof StrArray || x instanceof ObjArray) return arr(x);
  // (a bytearray or live memoryview contributes one axis, as in fromPy. Size it here, before the next
  // provider is called, and leave its items for fromPy to read in the buffer's dtype and stride)
  const buf = bufferItems(x);
  if (buf !== null) {
    arr({ shape: [buf.n] }, buf.dt);
    return x;
  }
  if (x !== null && typeof x === "object" && pyScalar(x) === null) {
    const t = Obj.typeOf(x);
    if (!Array.isArray(x) || (t !== T.list && t !== T.tuple)) {
      const m = arrayMethod(x);
      if (m !== undefined) {
        const r = heldArray(Obj.callObj(m, []));
        if (r instanceof NDArray || r instanceof StrArray || (objOK && r instanceof ObjArray)) return arr(r);
        raise(T.ValueError, "object __array__ method not producing an array");
      }
    }
    if (isSeq(x)) {
      if (depth >= MAX_DIMS) nestedTooDeep();
      const items = seqItems(x);
      setDim(shape, depth, items.length);
      let changed = false;
      const out = items.map((it) => {
        const v = protocolOnce(it, depth + 1, shape, walked, false);
        if (v !== it) changed = true;
        return v;
      });
      return changed && Array.isArray(x) ? out : x;
    }
  }
  // (an element: discover's checks of where it lies)
  ends(depth, D.float64);
  return x;
}
const COPY_KW_ERROR = "__array__() got an unexpected keyword argument 'copy'";
const LEGACY_COPY_WARNING =
  "__array__ implementation doesn't accept a copy keyword, so passing copy=False failed. __array__ must implement 'dtype' and 'copy' keyword arguments. To learn more, see the migration guide https://numpy.org/devdocs/numpy_2_0_migration_guide.html#adapting-to-changes-in-the-copy-keyword";
const NO_COPY_ERROR =
  "Unable to avoid copy while creating an array as requested.\nIf using `np.array(obj, copy=False)` replace it with `np.asarray(obj)` to allow a copy when needed (no behavior change in NumPy 1.x).\nFor more details, see https://numpy.org/devdocs/numpy_2_0_migration_guide.html#adapting-to-changes-in-the-copy-keyword.";
// fromPy's fast path: a list or tuple (exactly) of exact Python floats into
// float64, or of exact Python ints a double holds (|v| <= 2**53 - 1) into
// int64, with no dtype or one naming that dtype read without any call
// (flatDtype): one pass that checks each element and stores it, as discover
// and fill would (a float's value as toNum gives it, NaN's payload included;
// an int's as admitWide's v + 0); exact np.float64 scalars count as floats.
// Anything else (an empty one, a bool, a subclass, another NumPy scalar, a
// bigint, ints and floats mixed, a nested
// sequence, a limit the array would pass) gives null at once: the general
// path, from the start, as before (nothing is allocated here before every
// element is checked)
const F32_MAX = 3.4028234663852886e38;
function flatFromPy(x: any, dtype: any): NDArray | null {
  if (!Array.isArray(x)) return null;
  const t = Obj.typeOf(x), n = x.length;
  if ((t !== T.list && t !== T.tuple) || n === 0 || n > ARRAY_LIMITS.elements || 8 * n > ARRAY_LIMITS.bytes) return null;
  const want = flatDtype(dtype);
  if (want === undefined) return null;
  // (float32 in a function of its own: these loops meet one kind of float array, and float64 doesn't pay for the range)
  if (want === D.float32) return flatFloat32(x);
  const v0 = x[0];
  const ints = typeof v0 === "number" && Number.isInteger(v0);
  const dt = ints ? D.int64 : D.float64;
  if (want !== null && want !== dt) return null;
  // (every element checked before the array is made: a list the general path takes costs no allocation here)
  if (ints) {
    for (let k = 0; k < n; k++) {
      const v = x[k];
      if (typeof v !== "number" || !Number.isSafeInteger(v)) return null;
    }
  } else {
    // (an exact np.float64 scalar too, alone or among Python floats: float64 as NumPy discovers it, its value the one
    // the general path's pyScalar reads from $v; a delay-equation solver's history list, rebuilt into an array every
    // step, holds them, #16529)
    const f64 = scalarCtors.float64;
    for (let k = 0; k < n; k++) {
      const v = x[k];
      if (typeof v === "number" ? Number.isInteger(v)
        : !((v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float)
          || (f64 !== undefined && v instanceof Obj.PrimBox && Obj.typeOf(v) === f64 && (v as any).$f32 === undefined))) return null;
    }
  }
  const out = empty([n], dt), d = out.data;
  if (ints) for (let k = 0; k < n; k++) d[k] = x[k] + 0;
  else for (let k = 0; k < n; k++) {
    const v = x[k];
    if (typeof v === "number") d[k] = v;
    else if (v instanceof Obj.PrimBox) {
      const w = v.$v;
      d[k] = typeof w === "number" ? w : w.v;
    } else d[k] = v.v;
  }
  return out;
}
// (Python floats in float32's range, rounded once as they are stored; null with any other element, as flatFromPy)
function flatFloat32(x: any[]): NDArray | null {
  const n = x.length;
  for (let k = 0; k < n; k++) {
    const v = x[k];
    if (typeof v === "number" ? Number.isInteger(v) || !(Math.abs(v) <= F32_MAX)
      : !(v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float && Math.abs(v.v) <= F32_MAX)) return null;
  }
  const out = empty([n], D.float32), d = out.data;
  for (let k = 0; k < n; k++) {
    const v = x[k];
    d[k] = typeof v === "number" ? v : v.v;
  }
  return out;
}
// (the dtype flatFromPy takes: null for none, float64 or int64 when the
// argument names it as toDtype reads it, with no call and no error possible;
// undefined for any other, left to toDtype)
function flatDtype(x: any): DType | null | undefined {
  if (x === null || x === undefined) return null;
  let dt: DType | undefined;
  if (x instanceof DType) dt = x;
  else if (typeof x === "string") dt = ALIASES[x] === "float64" ? D.float64 : ALIASES[x] === "int64" ? D.int64 : undefined;
  else if (typeDtypes.has(x)) dt = typeDtypes.get(x);
  else if (x === T.float) dt = D.float64;
  else if (x === T.int) dt = D.int64;
  return dt === D.float64 || dt === D.int64 || dt === D.float32 ? dt : undefined;
}

// (a memoryview's struct format's dtype, as NumPy reads a buffer's: 'c' (bytes) and 'e' (float16) have none here)
const BUFFER_DTYPES: Record<string, string> = Obj.table({ B: "uint8", b: "int8", "?": "bool", h: "int16", H: "uint16", i: "int32", I: "uint32", l: "int64", L: "uint64", q: "longlong", Q: "ulonglong", n: "int64", N: "uint64", f: "float32", d: "float64" });
// (a bytearray's or a live memoryview's items where they lie: its bytes, the item format, the first item's byte offset,
// the count, the step between items in items, the item size and the dtype NumPy reads them as; null for anything else,
// a released memoryview too (NumPy's discovery takes it as one object, the buffer refusing it) and a format with no
// dtype here)
type BufferItems = { raw: Uint8Array; fmt: string; start: number; n: number; step: number; size: number; dt: DType };
function bufferItems(x: any): BufferItems | null {
  if (x === null || typeof x !== "object") return null;
  if (x instanceof Obj.PyByteArray) {
    const raw = O.bufferOf(x)!;
    return { raw, fmt: "B", start: 0, n: raw.length, step: 1, size: 1, dt: D.uint8 };
  }
  // (an array.array of numbers: its typecode's dtype; one of characters is read as text, in fromPy)
  if (x instanceof PyArray) return x.tc === "u" ? null : { raw: x.bytes(), fmt: x.tc, start: 0, n: x.n, step: 1, size: x.itemsize, dt: D[BUFFER_DTYPES[x.tc]] };
  if (Obj.typeOf(x) !== T.memoryview || x.released) return null;
  const name = BUFFER_DTYPES[x.fmt];
  if (name === undefined) return null;
  return { raw: x.raw(), fmt: x.fmt, start: x.start, n: x.n, step: x.step, size: x.itemsize, dt: D[name] };
}
// (a 64-bit integer as a float32: rounded once, to nearest, ties to even, as NumPy's C cast; through a double it would
// be rounded twice, (1 << 62) + (1 << 38) + 1 then landing on 2**62)
function bigToF32(v: bigint): number {
  const neg = v < 0n;
  let m = neg ? -v : v;
  const bits = m.toString(2).length;
  if (bits > 24) {
    const sh = BigInt(bits - 24), q = m >> sh, r = m - (q << sh), half = 1n << (sh - 1n);
    m = (r > half || (r === half && (q & 1n) === 1n) ? q + 1n : q) << sh;
  }
  return Math.fround(neg ? -Number(m) : Number(m));
}
// (a 64-bit integer item cast to dt as NumPy's C casts cast it: to a float rounded once, to a narrower integer wrapped,
// to bool its truth; into int64 or uint64 wrapped and kept where a double holds it, else refused)
function wideItemTo(dt: DType, v: bigint): number {
  if (dt.kind === "b") return v !== 0n ? 1 : 0;
  if (dt.kind === "f" || dt.kind === "c") return dt.name === "float32" || dt.name === "complex64" ? bigToF32(v) : Number(v);
  const w = dt.kind === "u" ? BigInt.asUintN(8 * dt.itemsize, v) : BigInt.asIntN(8 * dt.itemsize, v);
  const f = Number(w);
  if (BigInt(f) !== w) wideRefuse(dt);
  return f;
}
// A bytearray, array.array or memoryview as NumPy's buffer protocol reads it (b), a copy of its items, where NumPy's array
// shares the memory: a bytearray's as uint8, another's as its format's dtype, each item read where it lies (a strided view's
// too), never through a list of Python values. Then cast to dt, if given; a 64-bit item a double doesn't hold
// exactly cast straight from its integer (int64 storage holds doubles: without a dtype, refused)
function bufferArray(b: BufferItems, dt: DType | null): NDArray {
  const { raw, fmt, start, n, step, size } = b;
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const at = (i: number) => start + i * step * size;
  if (b.dt.itemsize === 8 && b.dt.isInt) {
    const signed = b.dt.kind === "i";
    const get = (i: number) => (signed ? dv.getBigInt64(at(i), true) : dv.getBigUint64(at(i), true));
    let exact = true;
    for (let i = 0; i < n && exact; i++) {
      const v = get(i);
      exact = BigInt(Number(v)) === v;
    }
    const target = exact || dt === null ? b.dt : dt;
    const out = empty([n], target), d = out.data, w = target.cplx ? 2 : 1;
    for (let i = 0; i < n; i++) d[w * i] = target === b.dt ? (exact ? Number(get(i)) : wideRefuse(b.dt)) : wideItemTo(target, get(i));
    return dt === null || target === dt ? out : asarray(out, dt);
  }
  const out = empty([n], b.dt), d = out.data;
  if (fmt === "B" && step === 1) d.set(raw.subarray(start, start + n));
  else for (let i = 0; i < n; i++) {
    const p = at(i);
    switch (fmt) {
      case "?": d[i] = raw[p] !== 0 ? 1 : 0; break;
      case "B": d[i] = raw[p]; break;
      case "b": d[i] = dv.getInt8(p); break;
      case "h": d[i] = dv.getInt16(p, true); break;
      case "H": d[i] = dv.getUint16(p, true); break;
      case "i": d[i] = dv.getInt32(p, true); break;
      case "I": d[i] = dv.getUint32(p, true); break;
      case "f": d[i] = dv.getFloat32(p, true); break;
      default: d[i] = dv.getFloat64(p, true);
    }
  }
  return dt === null ? out : asarray(out, dt);
}
// (a 64-bit integer buffer cast to another dtype: its bits read directly, not through a double that may not hold them)
function wideBufferCast(obj: any, given: any): NDArray | ObjArray | null {
  const mv: PyMemoryView = Obj.callObj(T.memoryview, [obj]), items = bufferItems(mv);
  if (items && isWide(items.dt) && given instanceof ObjDType && !mv.zeroDim) return objFromPy(O.toArray(mv));
  if (!items || !isWide(items.dt) || !(given instanceof DType) || given.name === items.dt.name) return null;
  const a = bufferArray(items, given);
  return mv.zeroDim ? (rs(a, []) as NDArray) : a;
}
// (np.array's ndmin as NumPy reads it, a C int: one no C long holds, or no C int, NumPy's OverflowError)
function ndminRange(ndmin: any): void {
  const b = BigInt(ndmin);
  if (b < -(2n ** 63n) || b >= 2n ** 63n) raise(T.OverflowError, "Python int too large to convert to C long");
  if (b < -(2n ** 31n) || b >= 2n ** 31n) raise(T.OverflowError, "Python int too large to convert to C int");
}
// (strOK: the caller takes a string array, which is returned for data with
// strings in it or a string dtype; any other caller gets none: refused)
export function fromPy(x: any, dtype: any = null, copyKw: any = undefined, strOK = false): NDArray {
  const shape: number[] & { leaf?: number } = [];
  dtype = dtypeSpelling(dtype);
  const given = dtype !== null && dtype !== undefined;
  if (given && compoundSpec(dtype)) refuseCompound(dtype);
  // (objOK: a caller that takes an object array, given no dtype: a value that is no number becomes an element of one)
  const kinds = { dt: null as DType | null, bytes: false, objOK: strOK && !given };
  if (x instanceof ObjArray) objRefuse();
  // (a Rational alone is its array, cast to the dtype given: into object Python's number, into str that number's text;
  // one past int64 is an object, below)
  const q = isRational(x) ? pyScalar(x, true) : null;
  if (q !== null) {
    const spec: any = given ? anySpec(dtype) : q.dt;
    if (objSpec(spec)) {
      if (!strOK) objRefuse();
      const r = objEmpty([]);
      r.data[0] = npScalarPlain(x);
      return r as any;
    }
    if (!(spec instanceof StrDType)) return rationalArray(q, spec);
    if (!strOK) strRefuse();
    if (q.kind === "f") return numToStr(rationalArray(q, D.float64), spec) as any;
    // (a whole number's digits, exact: no int64 array need hold it)
    const n = spec.n || defaultLen(D.int64), r = strEmpty([], strDtype(n));
    r.data[0] = strStore(String(scalarBig(q)), n);
    return r as any;
  }
  // (an object whose __array__ gives strings, or that is asked for a string dtype: the method's array, whatever it
  // holds, cast to the dtype given)
  if (strOK && !isSeq(x) && !strLike(x) && !anyArray(x) && !(given && objSpec(dtype))) {
    const method = arrayMethod(x);
    if (method !== undefined) {
      // (str without a width: the method is asked for no dtype, as NumPy asks it, and its strings are the result)
      const spec = given ? anySpec(dtype) : null, bare = spec instanceof StrDType && !spec.n;
      const y = viaArrayProtocol(x, bare ? null : spec, copyKw, true, method, false, [], true);
      if (y instanceof StrArray) return (spec === null || bare || (spec instanceof StrDType && spec.n === y.dt.n) ? y : strAstype(y, spec)) as any;
      if (y instanceof ObjArray) return (spec === null ? y : objAstype(y, spec)) as any;
      return (spec instanceof StrDType ? numToStr(y, spec) : asarray(y, spec)) as any;
    }
  }
  // (an object dtype for an object with the protocol, at the top: its array, the dtype passed to the method as
  // NumPy's, as an object array; sympy's Matrix([X, 1]) gives a (2, 1) one, not itself as one element)
  const am = given && objSpec(dtype) && strOK ? arrayMethod(x) : undefined;
  if (am !== undefined && (!isSeq(x) || (Obj.typeOf(x) !== T.list && Obj.typeOf(x) !== T.tuple))) {
    let y: any;
    try {
      y = viaArrayProtocol(x, OBJ_DT as any, copyKw, true, am, false, [], true);
    } catch (e) {
      if (e !== STRS) throw e;
    }
    if (y instanceof ObjArray) return y as any;
    if (y instanceof NDArray || y instanceof StrArray) return toObj(y) as any;
  }
  if (given && objSpec(dtype)) return strOK ? (objFromPy(x) as any) : objRefuse();
  // (the sequences of classes of their own in the data read once, their items lists: from those)
  const fromLists = (): NDArray => {
    const read = seqsRead;
    seqsRead ??= new Set();
    try {
      let dt: any = null;
      if (given) {
        try {
          dt = anySpec(dtype);
        } catch (e) {
          if (Obj.isinstance(e, T.NotImplementedError)) checkRagged(x);
          throw e;
        }
        if (dt instanceof StrDType && !dt.n) dt = null;
      }
      return fromPy(checkRagged(x, MAX_DIMS, dt), dtype, copyKw, strOK);
    } finally {
      seqsRead = read;
    }
  };
  if (x instanceof PyArray && x.tc === "u") {
    const u = charArray(x), spec = given ? anySpec(dtype) : null;
    if (!strOK && !(spec instanceof DType)) strRefuse();
    return (spec === null || (spec instanceof StrDType && spec.n <= 1) ? u : strAstype(u, spec)) as any;
  }
  if (strOK && given && strSpec(dtype) !== null) {
    if (holdsSeqs(x)) return fromLists();
    return wholeShape(x, () => strFromPy(x, dtype), dtype) as any;
  }
  // (a bytearray or memoryview: its buffer's items, as NumPy's buffer protocol reads them: a bytearray's as uint8, a
  // memoryview's as its format's dtype; then cast to a given dtype. A copy, where NumPy's shares the memory)
  const buf = bufferItems(x);
  if (buf !== null) return bufferArray(buf, given ? toDtype(dtype) : null);
  const flat = flatFromPy(x, dtype);
  if (flat !== null) return flat;
  // (a non-number among the elements: an object array for a caller that takes one, as NumPy's; else NumPy's
  // error for a number expected)
  const objs = (): NDArray => {
    if (holdsSeqs(x)) return fromLists();
    if (strOK && !given) return wholeShape(x, () => objFromPy(x, true)) as any;
    // (only numbers, one of them an int too large for int64: the error a numeric caller had before)
    const big = (kinds as { big?: bigint }).big;
    if (big !== undefined && !given && sageInts()) return objNumbers(objFromPy(x, true));
    if (big !== undefined && firstNonNumber(x) === undefined) raise(T.OverflowError, `Python integer ${big} out of bounds for int64`);
    return notNumber(given ? toDtype(dtype) : undefined, firstNonNumber(x));
  };
  const strs = (): NDArray => {
    if (!strOK) strRefuse();
    if (holdsSeqs(x)) return fromLists();
    try {
      return wholeShape(x, () => strFromPy(x, dtype, true)) as any;
    } catch (e) {
      if (e === OBJS) return objs();
      throw e;
    }
  };
  try {
    discover(x, 0, shape, kinds, given, strOK);
    if (kinds.bytes) return objs();
  } catch (e) {
    if (e === STRS) return strs();
    if (e === OBJS) return objs();
    if (e === SEQS) return fromLists();
    if (e !== PROTOCOL) raggedAgain(x, e, dtype);
    let y: any;
    try {
      // (an object array from the method is taken only without a dtype: with one, it is refused as before)
      y = viaArrayProtocol(x, given ? toDtype(dtype) : null, copyKw, strOK && !given);
    } catch (e2) {
      if (e2 === STRS) return strs();
      if (e2 === OBJS) return objs();
      throw e2;
    }
    // (an object array from the method, for a caller that takes one and gave no dtype: kept)
    if (y instanceof ObjArray) return y as any;
    // (data holding an object array a nested method gave (inObjOK): an object array of the converted data, the
    // arrays' shapes kept, as NumPy's)
    if (strOK && !given && holdsObjArray(y)) return objFromPy(y, true) as any;
    if (y instanceof NDArray) return asarray(y, dtype);
    const r = fromPy(y, dtype, undefined, strOK);
    if (r instanceof ObjArray) protocolLeaves(r, x, y);
    return r;
  }
  const dt = given ? toDtype(dtype) : (kinds.dt ?? D.float64);
  // (a NumPy complex scalar alone is an array without dimensions, cast)
  if (dt.isInt && x instanceof PyComplex && isNpComplex(x)) return asarray(operand(x).arr, dt);
  const out = empty(shape, dt);
  fill(out, x);
  return out;
}

// ------------------------------------------------------------------ elements -> Python

export function pyScalarOf(dt: DType, data: any, p: number): any {
  const ctor = scalarCtors[scalarName(dt)];
  // NumPy's float and int scalar types box the value like any float/int
  // subclass instance: construct them directly (much cheaper than a call)
  if (ctor !== undefined && !dt.cplx && ctor.$ctor !== undefined) {
    const o = new ctor.$ctor();
    const x = rawBytes && isWide(dt) && data.raw !== undefined ? moved(() => data[p]) : data[p];
    o.$v = dt.kind === "f" ? O.mkfloat(x) : dt.kind === "b" ? (x !== 0 ? 1 : 0) : intOf(x);
    // (a float32 NaN keeps its bits, as NumPy's scalar holds them: a signaling one read as a number would be quieted;
    // operand puts them back into a float32 array)
    if (x !== x && dt.itemsize === 4) {
      const bits = f32Bits(data);
      if (bits !== data) o.$f32 = bits[p];
    }
    return o;
  }
  let v: any;
  if (dt.cplx) {
    // (a NaN part keeps its bits, as float32's: the element's words, which operand and fill put back)
    const o = ctor ? Obj.callObj(ctor, [new PyComplex(data[2 * p], data[2 * p + 1])]) : new PyComplex(data[2 * p], data[2 * p + 1]);
    const words = cplxWords(data, p);
    if (words !== undefined) o.$cw = words;
    return o;
  }
  if (dt.kind === "b") v = data[p] !== 0;
  else if (dt.kind === "f") v = O.mkfloat(data[p]);
  else v = intOf(data[p]);
  return ctor ? Obj.callObj(ctor, [v]) : v;
}
// (a ufunc's 0-d result as NumPy returns it, of 0-d arrays too: its scalar, of the result's dtype; an array with axes
// as it is)
function ret0(r: any): any {
  return r instanceof NDArray && r.ndim === 0 ? pyScalarOf(r.dt, r.data, r.offset) : r;
}
// (a complex element's words where a part is a NaN, else undefined: a signaling NaN read as a number is quieted)
function cplxWords(data: any, p: number): Uint32Array | undefined {
  if (data.words) return rawCplxWords(data, p);
  if (!(data instanceof Float32Array || data instanceof Float64Array)) return undefined;
  const re = data[2 * p], im = data[2 * p + 1];
  if (re === re && im === im) return undefined;
  const n = data instanceof Float32Array ? 2 : 4;
  return new Uint32Array(data.buffer, data.byteOffset + 2 * p * data.BYTES_PER_ELEMENT, n).slice();
}
// (those words stored as element k of a complex array of the same width; false where it is another)
function putCplxWords(d: any, k: number, words: Uint32Array | undefined): boolean {
  if (words === undefined) return false;
  if (d.words) {
    const w = d.BYTES_PER_ELEMENT / 4, to = d.words();
    if (words.length !== 2 * w) return false;
    for (let i = 0; i < 2 * w; i++) to[2 * w * k + wordAt(d, i)] = words[i];
    return true;
  }
  const t: Float32Array | Float64Array | null = d instanceof Float32Array && words.length === 2 ? d : d instanceof Float64Array && words.length === 4 ? d : null;
  if (t === null) return false;
  new Uint32Array(t.buffer, t.byteOffset + 2 * k * t.BYTES_PER_ELEMENT, words.length).set(words);
  return true;
}
// (the i-th word, low before high, where a byte-swapped float64's high word comes first)
const wordAt = (d: any, i: number): number => (d.words && !d.little && d.BYTES_PER_ELEMENT === 8 ? i ^ 1 : i);
// (cplxWords over a buffer's own bytes, in the order a native element's words have)
function rawCplxWords(data: any, p: number): Uint32Array | undefined {
  const re = data[2 * p], im = data[2 * p + 1];
  if (re === re && im === im) return undefined;
  const n = data.BYTES_PER_ELEMENT / 2, from = data.words(), out = new Uint32Array(n);
  for (let i = 0; i < n; i++) out[i] = from[n * p + wordAt(data, i)];
  return out;
}
// (src/jit/rt.ts, the JIT's runtime: compiled code reads and makes arrays and scalars with these)
const oneFloat32 = new Float32Array(1);
export function jitSupport() {
  return {
    D,
    pairwise: (d: any, off: number, n: number, st: number): number => pairwise(d, off, n, st),
    f64Unary: (op: string, x: number): number | undefined => f64Unary(op, x),
    unaligned: (a: NDArray): boolean => isUnaligned(a),
    // (np.errstate's 'print' and 'raise': the message goes out where the operation is done)
    prints: (): boolean => printing || fpWatch,
    // (a float32 NaN in an array of its own: the scalar keeps its bits)
    scalar: (name: string, x: number): any => pyScalarOf(D[name], x !== x && name === "float32" ? (oneFloat32[0] = x, oneFloat32) : [x], 0),
    scalarClass: (name: string): any => scalarCtors[name]?.$ctor,
    // (a ufunc of one float64, as its scalar path computes it)
    unary: (op: string) => (x: number): number => f64Unary(op, x) ?? NaN,
  };
}
const intOf = (x: number | bigint) => (typeof x === "number" && Number.isSafeInteger(x) ? x : O.normBig(BigInt(x)));
// (NumPy's limits on a view (broadcast_to's): its iterator's first, the running product of the dimensions, first to
// last, past the largest intp before a zero dimension makes it 0; then the array's, arrayTooBig. Exact, in BigInt)
function tooBig(shape: readonly (number | bigint)[], itemsize: number): void {
  let run = 1n;
  for (const d of shape) {
    run *= BigInt(d);
    if (run > INTP_MAX) raise(T.ValueError, "iterator is too large");
  }
  arrayTooBig(shape, itemsize);
}
// A shape argument's dimensions exactly, as NumPy's PyArray_IntpConverter reads them: more than 64 refused first, then
// each past intp ("Maximum allowed dimension exceeded"), in order
// (each as PyArray_PyIntAsIntp converts it: a bool refused, then operator.index (an __index__ object, a 0-d integer
// array), then the range; one integer, not a sequence, refused with NumPy's message where it isn't one)
function shapeBig(s: any): bigint[] {
  if (s === null || s === undefined) raise(T.TypeError, "Use () not None as shape arguments");
  let failed = false;
  // Check range length before materializing a shape, including BigInt ranges.
  if (s instanceof Ty.PyRange || s instanceof Ty.PyBigRange) {
    if (s.length > MAX_DIMS) tooManyDims(s.length);
    s = O.toArray(s);
  } else if (typeof s === "string") {
    const n = O.len(s);
    if (n > MAX_DIMS) tooManyDims(n);
    s = [...s];
  } else if ((!Array.isArray(s) || (s as any).$cls !== undefined) && !(s instanceof NDArray) && !(s instanceof Obj.PyDict)) {
    // A failed sequence conversion falls back to the scalar index, even when
    // it fails after MAX_DIMS items. Count all items but retain only dimensions
    // we could use.
    const t = Obj.typeOf(s);
    if (anyArray(s) ? s.ndim > 0 : Obj.lookupType(t, "__getitem__") !== undefined && !typeDtypes.has(t)) {
      const items: any[] = [];
      let count = 0;
      try {
        if (Obj.lookupType(t, "__iter__") === undefined) O.lengthHint(s);
        O.forEach(s, (x) => {
          if (++count <= MAX_DIMS) items.push(x);
        });
        s = items;
      } catch (e) {
        if (!Obj.isinstance(e, T.Exception) || Obj.isinstance(e, T.MemoryError)) throw e;
        failed = true;
      }
      if (!failed && count > MAX_DIMS) tooManyDims(count);
    }
  }
  if (failed || (!Array.isArray(s) && !(s instanceof NDArray && s.ndim > 0))) {
    try {
      return [indexIntp(s)];
    } catch (e) {
      if (Obj.isinstance(e, T.TypeError)) raise(T.TypeError, `expected a sequence of integers or a single integer, got '${F.repr(s)}'`);
      throw e;
    }
  }
  // (an array a sequence of its first axis's elements: each a scalar of its dtype, so a 2-d one's rows are refused)
  if (s instanceof NDArray && s.shape[0] > MAX_DIMS) tooManyDims(s.shape[0]);
  if (s instanceof NDArray && s.shape[0] > 0) {
    if (s.ndim > 1) raise(T.TypeError, "only integer scalar arrays can be converted to a scalar index");
    if (s.dt === D.bool) raise(T.TypeError, "an integer is required");
    if (!s.dt.isInt) raise(T.TypeError, `'numpy.${s.dt.name}' object cannot be interpreted as an integer`);
  }
  const xs: any[] = Array.isArray(s) ? s : s.shape[0] > 0 ? tolist(s) : [];
  if (xs.length > MAX_DIMS) tooManyDims(xs.length);
  return xs.map(indexIntp);
}
// (an integer argument as NumPy's PyArray_PyIntAsIntp reads it, exactly)
function indexIntp(x: any): bigint {
  const v = Obj.unbox(x);
  let b: bigint;
  if (typeof v === "boolean" || scalarDt(Obj.typeOf(x)) === D.bool) raise(T.TypeError, "an integer is required");
  // (an array's __index__ only where it has no dimensions, as NumPy's)
  if ((x instanceof NDArray && x.ndim !== 0) || (v !== null && typeof v === "object" && isMatrix(v))) raise(T.TypeError, "only integer scalar arrays can be converted to a scalar index");
  if (typeof v === "number" && Number.isInteger(v)) b = BigInt(v);
  else if (typeof v === "bigint") b = v;
  else if (v !== null && typeof v === "object" && v.$npscalar !== undefined && v.$npscalar !== v) return indexIntp(v.$npscalar);
  else b = BigInt(O.index(x));
  if (b > INTP_MAX || b < -INTP_MAX - 1n) raise(T.ValueError, "Maximum allowed dimension exceeded");
  return b;
}
// Exact dimensions as a shape of doubles, the shapes Sagebrush's arrays keep: one a double doesn't hold exactly (past
// 2**53, 2**53 + 1 say) is refused, never rounded, after NumPy's own checks on the exact values have passed
function shapeNums(dims: readonly bigint[]): number[] {
  return dims.map((d) => {
    const n = Number(d);
    if (BigInt(n) !== d) raise(T.NotImplementedError, `the dimension ${d} is past 2**53 and not a double's integer: exact 64-bit dimensions are not supported yet (the int64 storage project, #2637)`);
    return n;
  });
}
/** the shape s of a new array of dt, checked and admitted by its exact dimensions, one a double doesn't hold refused last */
export function shapeFor(s: any, dt: DType): number[] {
  const dims = shapeBig(s);
  admitArray(dims, dt);
  return shapeNums(dims);
}
// (the product of shape and a factor as a Python int, exact: by BigInt where the double product leaves the safe integers)
function exactCount(shape: number[], factor: number): any {
  let p = factor;
  for (const d of shape) p *= d;
  if (Number.isSafeInteger(p)) return p;
  let b = BigInt(factor);
  for (const d of shape) b *= BigInt(d);
  return O.normBig(b);
}
function pyPlain(dt: DType, data: any, p: number): any {
  if (dt.cplx) return new PyComplex(data[2 * p], data[2 * p + 1]);
  if (dt.kind === "b") return data[p] !== 0;
  if (dt.kind === "f") return O.mkfloat(data[p]);
  return intOf(data[p]);
}

export function tolist(a: NDArray): any {
  if (a.ndim === 0) return pyPlain(a.dt, a.data, a.offset);
  if (a.dt.isInt) a = loopArray(a);
  const rec = (d: number, off: number): any[] => {
    const out = new Array(a.shape[d]);
    for (let i = 0; i < a.shape[d]; i++) out[i] = d === a.ndim - 1 ? pyPlain(a.dt, a.data, off + i * a.strides[d]) : rec(d + 1, off + i * a.strides[d]);
    return out;
  };
  return rec(0, a.offset);
}

// ------------------------------------------------------------------ indexing

// NumPy's AxisError (numpy.exceptions, a ValueError and an IndexError), which the numpy
// package hands over as it loads (set_axis_error); before that, an IndexError
let axisError: any = null;
// NumPy's UFuncTypeError (numpy._core._exceptions, a TypeError), handed over the same way (set_ufunc_type_error):
// an in-place operator's refused cast; before that, a TypeError
let ufuncTypeErrorCls: any = null;
function ufuncTypeError(msg: string): never {
  if (ufuncTypeErrorCls) throw Obj.markRaised(Obj.callObj(ufuncTypeErrorCls, [msg]));
  return raise(T.TypeError, msg);
}
function normAxis(ax: number, nd: number, prefix: string | null = null): number {
  const a = ax < 0 ? ax + nd : ax;
  if (a < 0 || a >= nd || !Number.isInteger(a)) {
    if (axisError) throw Obj.markRaised(Obj.callObj(axisError, [ax, nd, prefix]));
    raise(T.IndexError, `${prefix === null ? "" : prefix + ": "}axis ${ax} is out of bounds for array of dimension ${nd}`);
  }
  return a;
}

// (scalarArr: a 0-d integer array among the indices, so a read gives a copy, never the view, as NumPy's
// HAS_SCALAR_ARRAY: an element where every axis takes an integer and no ellipsis is given, else a new array)
type IndexResult = { view: NDArray; scalarArr?: boolean } | { shape: number[]; pick?: Picked; strides?: number[]; block?: [number, number]; rest: Rest };
// (of an index with arrays: how many elements the slices leave, and the strides of the axes they leave)
type Rest = { size: number; strides: number[] };
// (the elements an index with arrays reads or sets, in the memory order of its result: for each offset in at, over the axes
// [length, stride] in left, outermost first)
type Picked = { at: number[]; left: [number, number][] };
const hasEllipsis = (key: any): boolean => key === Obj.Ellipsis || (Array.isArray(key) && (key as any).$t && key.includes(Obj.Ellipsis));
function isIntLike(k: any): boolean {
  if (typeof k === "number") return Number.isInteger(k);
  if (typeof k === "bigint") return true;
  if (k instanceof Obj.PrimBox) return isIntLike(k.$v);
  return false;
}

// An integer argument (a shape, an axis, an index) as a JS number.  A float
// is refused, as NumPy refuses it: an integral one is a FloatBox, which
// Number() would make NaN.
function intNum(x: any): number {
  const v = Obj.unbox(x);
  if (typeof v === "number" && Number.isInteger(v)) return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "boolean") return +v;
  // (a 0-d integer array, a[0, ...] of one say, as NumPy's __index__ of it)
  if (v instanceof NDArray && v.ndim === 0 && v.dt.isInt) return Number(v.data[v.offset]);
  if (v !== null && typeof v === "object" && v.$npscalar !== undefined && v.$npscalar !== v) return intNum(v.$npscalar);
  return raise(T.TypeError, `'${typeName(x)}' object cannot be interpreted as an integer`);
}

// A boolean scalar index (a Python bool, np.bool_, a 0-d boolean array), as NumPy's: a new axis of length 1, indexed
// by [0] (True) or [] (False), that consumes no axis of the array
class BoolIndex {
  constructor(readonly v: boolean) {}
}
function boolScalarIndex(k: any): boolean | undefined {
  if (typeof k === "boolean") return k;
  if (k instanceof NDArray) return k.dt.kind === "b" && k.ndim === 0 ? !!k.data[k.offset] : undefined;
  if (k instanceof Obj.PrimBox) return scalarDt(Obj.typeOf(k))?.kind === "b" ? !!Obj.unbox(k) : undefined;
  if (k !== null && typeof k === "object" && typeof k.$npscalar === "boolean") return k.$npscalar;
  return undefined;
}
// (a list, tuple or range indexing a flat iterator, as an index array)
function flatSeqIndex(k: any): NDArray {
  const r = fromPy(k);
  return r.size === 0 && !r.dt.isInt && r.dt.kind !== "b" ? new NDArray(D.int64, new D.int64.ctor(0), r.shape.slice(), r.shape.map(() => 0)) : r;
}
const BAD_INDEX = "only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices";
const invalidIndex = () => raise(T.IndexError, BAD_INDEX);

// A range is a 1-D advanced index. Keep it lazy until the broadcast offsets
// have been admitted, including for a range whose values need exact intp.
class RangeIndex {
  readonly shape: number[];
  constructor(readonly seq: Ty.PyRange | Ty.PyBigRange) {
    admitArray([seq.length], D.int64);
    this.shape = [Number(seq.length)];
    if (seq instanceof Ty.PyBigRange && seq.length) {
      const last = seq.start + (seq.length - 1n) * seq.step;
      // Mixed int64 and uint64 promote to float, larger integers to object.
      if (seq.start < I64MIN || last < I64MIN || seq.start > U64MAX || last > U64MAX ||
          (seq.start > I64MAX) !== (last > I64MAX)) invalidIndex();
    }
  }
}

// Convert sequences before counting axes. Normalize nested rows too,
// leaving shape and dtype discovery to fromPy for the whole index.
function seqIndex(k: any, depth = 0): any {
  if (!depth && (k instanceof Ty.PyRange || k instanceof Ty.PyBigRange)) return new RangeIndex(k);
  if (!Array.isArray(k)) {
    if (k === null || typeof k !== "object" || k === Obj.Ellipsis || k instanceof O.PySlice || anyArray(k)
        || strLike(k) || k instanceof Obj.PyDict || (k instanceof Obj.PyBytes && !(k instanceof Obj.PyByteArray))) return k;
    const t = Obj.typeOf(k);
    if (Obj.lookupType(t, "__index__") !== undefined) return k;
    if (Obj.lookupType(t, "__array__") === undefined) {
      if (Obj.lookupType(t, "__getitem__") === undefined || Obj.lookupType(t, "__len__") === undefined) return k;
      const n = O.len(k);
      admitArray([n], D.int64, 8 * Number(n));
      admitHeap(8 * Number(n), "making a sequence index");
      k = O.toArray(k);
    } else if (depth && pyScalar(k) === null) {
      // Inside a boolean mask a 0-d protocol result supplies the dtype,
      // but the element is packed using the original object's truth.
      const row = fromPy(k, null, undefined, true);
      return row.ndim === 0 && row.dt.kind === "b" ? O.truth(k) : row;
    }
  }
  if (Array.isArray(k) && !protocolSeq(k)) {
    if (depth >= MAX_DIMS) nestedTooDeep();
    const original = k;
    for (let i = 0; i < k.length; i++) {
      if (k[i] === null || typeof k[i] !== "object") continue;
      const row = seqIndex(k[i], depth + 1);
      if (row !== k[i]) {
        if (k === original) {
          admitHeap(8 * k.length, "making a sequence index");
          k = k.slice();
        }
        k[i] = row;
      }
    }
  }
  if (depth) return k;
  const r = fromPy(k, null, undefined, true);
  if (r.size === 0 && !r.dt.isInt && r.dt.kind !== "b") return empty(r.shape, D.int64);
  if (!r.dt.isInt && r.dt.kind !== "b") invalidIndex();
  return r;
}
// A scalar index as the integer it is, as NumPy's prepare_index reads it (PyArray_PyIntAsIntp): an int, or what
// operator.index gives (a bool from __index__ is its integer); where that fails (an error from __index__, a result that
// is no int) or leaves int64, the index is read as an array instead: a Python int or a uint64 in [2**63, 2**64) is
// uint64, refused by its OverflowError, anything else is no valid index
function scalarIndex(k: any): number | bigint {
  let v: number | bigint | undefined;
  if (isIntLike(k)) v = O.index(k);
  else {
    try {
      v = O.index(k);
    } catch (e) {
      if (!Obj.isinstance(e, T.Exception)) throw e;
    }
  }
  if (typeof v === "number" && Number.isSafeInteger(v)) return v;
  if (v !== undefined) {
    const w = BigInt(v);
    if (w >= I64MIN && w <= I64MAX) return v;
    if ((isIntLike(k) || typeDtypes.get(Obj.typeOf(k)) === D.uint64) && w <= U64MAX && w > 0n) raise(T.OverflowError, "Python int too large to convert to C long");
  }
  return raise(T.IndexError, BAD_INDEX);
}

// (before: called with an advanced index's result shape before its index arrays are bounded: an assignment's check of
// its value)
// (set while np.take reads: its result is in C order, whatever a's)
let inC = false;
function resolveIndex(a: NDArray, key: any, before?: (shape: number[], single: any) => void): IndexResult {
  let items: any[] = Array.isArray(key) && (key as any).$t ? key.slice() : [key];
  // Each entry classified first, in order, as NumPy's prepare_index: a list or a tuple an index array (a nested boolean
  // one consumes its rank, so before the ellipsis is expanded), a second ellipsis, an array of another dtype or a
  // scalar that is no integer refused, a 0-d integer array read as the integer it is (past int64 refused); only then
  // too many indices, then each boolean array's shape. Integer bounds and slice steps come after, as the view or the
  // gather is built
  let ellipses = 0, scalarArr = false;
  items = items.map((k) => {
    k = unflat(k);
    // Convert sequences once before classifying boolean scalars. Invalid
    // lists and tuples get the generic index error, ragged ones a ValueError.
    try {
      k = seqIndex(k);
    } catch (e) {
      if (!Array.isArray(k)) throw e;
      if (Obj.isinstance(e, T.TypeError) || Obj.isinstance(e, T.NotImplementedError)) raise(T.IndexError, BAD_INDEX);
      throw e;
    }
    if (k instanceof RangeIndex) return k;
    const b = boolScalarIndex(k);
    if (b !== undefined) return new BoolIndex(b);
    if (k === null || k instanceof O.PySlice) return k;
    if (k === Obj.Ellipsis) {
      if (ellipses++) raise(T.IndexError, "an index can only have a single ellipsis ('...')");
      return k;
    }
    if (k instanceof NDArray) {
      if (k.dt.kind !== "b" && !k.dt.isInt) raise(T.IndexError, "arrays used as indices must be of integer (or boolean) type");
      // (a 0-d integer array is the integer it holds, as NumPy's: a basic index, read as a scalar; past int64 refused.
      // Its view is read as a copy, NumPy's HAS_SCALAR_ARRAY: scalarArr)
      if (k.ndim === 0) scalarArr = true;
      return k.ndim === 0 ? scalarIndex(pyScalarOf(k.dt, k.data, k.offset)) : k;
    }
    if (k instanceof StrArray || k instanceof ObjArray) raise(T.IndexError, "arrays used as indices must be of integer (or boolean) type");
    return scalarIndex(k);
  });
  const indexed = (k: any) => k !== null && !(k instanceof O.PySlice);
  // Ellipsis expands to the axes the other entries do not consume
  const consumes = (k: any) => (k === null || k === Obj.Ellipsis || k instanceof BoolIndex ? 0 : k instanceof NDArray && k.dt.kind === "b" ? Math.max(k.ndim, 1) : 1);
  const used = items.reduce((s, k) => s + consumes(k), 0);
  const ei = items.indexOf(Obj.Ellipsis);
  // Even an ellipsis that inserts no slices separates advanced indices.
  const splitByEllipsis = ei >= 0 && used === a.ndim && items.slice(0, ei).some(indexed) && items.slice(ei + 1).some(indexed);
  if (ei >= 0) items.splice(ei, 1, ...new Array(Math.max(0, a.ndim - used)).fill(new O.PySlice(null, null, null)));
  if (used > a.ndim) raise(T.IndexError, `too many indices for array: array is ${a.ndim}-dimensional, but ${used} were indexed`);
  const advanced = items.filter((k) => k instanceof NDArray || k instanceof BoolIndex || k instanceof RangeIndex);
  const hasAdv = advanced.length > 0;
  // (the result's dimensions, counted as NumPy counts them before indexing: the array's, less those an integer or
  // an index array takes, plus each newaxis, plus the index arrays' broadcast rank (a boolean one's nonzero is 1-d))
  const advRank = Math.max(0, ...advanced.map((k) => k instanceof NDArray && k.dt.kind !== "b" ? k.ndim : 1));
  const resultDims = a.ndim - items.reduce((s, k) => s + (k instanceof O.PySlice || k === null ? 0 : consumes(k)), 0) + items.filter((k) => k === null).length + advRank;
  if (resultDims > MAX_DIMS) raise(T.IndexError, `number of dimensions must be within [0, ${MAX_DIMS}], indexing result would have ${resultDims}`);
  // (each boolean array's shape against the axes it takes, after too many indices and the result's rank, before any
  // bound or slice step: a mask axis of length 0 matches any axis, as NumPy's)
  for (let i = 0, d = 0; i < items.length; i++) {
    const k = items[i];
    if (k instanceof NDArray && k.dt.kind === "b") {
      for (let j = 0; j < k.ndim; j++) if (k.shape[j] !== 0 && k.shape[j] !== a.shape[d + j]) raise(T.IndexError, `boolean index did not match indexed array along axis ${d + j}; size of axis is ${dimStr(a.shape[d + j])} but size of corresponding boolean axis is ${dimStr(k.shape[j])}`);
    }
    d += consumes(k);
  }
  if (!hasAdv) {
    const shape: number[] = [], strides: number[] = [];
    // (each stride's source axis and step, -1 a new axis: the strides recomputed exactly, in BigInt, where one is
    // past 2**53, exStrides)
    const axes: number[] = [], steps: bigint[] = [];
    let off = a.offset, d = 0;
    // (an array with no elements: no offset is ever read, so a long axis's start or index moves it by nothing, never
    // refused as a dimension a double doesn't hold)
    const empty0 = a.size === 0;
    for (const k of items) {
      if (k === null) {
        shape.push(1);
        strides.push(0);
        axes.push(-1);
        steps.push(0n);
      } else if (k instanceof O.PySlice) {
        // (a long axis, or a step a double may not hold, read exactly: longSlice; its exact step for the strides)
        let [start, step, n, stepEx]: [number, number, number, bigint | null] = longSliceNeeded(k, a.shape[d]) ? longSlice(k, a.shape[d], empty0 ? 0 : a.strides[d]) : [...O.sliceIndices(k, a.shape[d]), null];
        // (an empty slice's step is 1 and its start 0, as NumPy's get_view_from_index sets them: its stride the axis's)
        if (n === 0) [start, step, stepEx] = [0, 1, 1n];
        off += start * a.strides[d];
        shape.push(n);
        strides.push(a.strides[d] * step);
        axes.push(d);
        steps.push(stepEx ?? BigInt(step));
        d++;
      } else {
        const i = a.shape[d] > Number.MAX_SAFE_INTEGER ? longIndex(k, a.shape[d], d, empty0 ? 0 : a.strides[d]) : intIndex(k, a.shape[d], d);
        off += i * a.strides[d];
        d++;
      }
    }
    for (; d < a.ndim; d++) {
      shape.push(a.shape[d]);
      strides.push(a.strides[d]);
      axes.push(d);
      steps.push(1n);
    }
    let st = strides;
    const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
    if ((a.strides as any).exact !== undefined || strides.some((v) => Math.abs(v) > Number.MAX_SAFE_INTEGER) || steps.some((v) => v > SAFE || v < -SAFE)) {
      // (NumPy's intp product, wrapping past 64 bits as its C arithmetic does)
      const srcEx = exStrides(a);
      if (srcEx !== null) st = fromExact(axes.map((ax, j) => (ax < 0 ? 0n : BigInt.asIntN(64, srcEx[ax] * steps[j]))));
    }
    return { view: viewOf(new NDArray(a.dt, a.data, shape, st, off, a.base ?? a), a), scalarArr };
  }
  const short = advanced.length === 1 ? oneIndex(a, items, ei < 0 && items.length === 1 ? items[0] : undefined, before) : null;
  if (short) return short;
  // Advanced indexing: integer scalars count as advanced too.  The
  // broadcast index shape goes where the advanced indices are, if they are
  // next to each other, else first.
  // (scalar: an integer index, which NumPy leaves out of a shape mismatch's list; axis -1 for a boolean scalar's new axis)
  type Ent = { axis: number; kind: "slice" | "adv" | "new"; n?: number; stride?: number; start?: number; step?: number; exact?: bigint | null; idx?: NDArray | RangeIndex; scalar?: boolean };
  const ents: Ent[] = [];
  let d = 0;
  // (no offset is read from an array with no elements: a long axis's start or index moves it by nothing)
  const empty0 = a.size === 0;
  for (const k of items) {
    if (k === null) ents.push({ axis: -1, kind: "new" });
    else if (k instanceof BoolIndex) ents.push({ axis: -1, kind: "adv", idx: k.v ? fromPy([0]) : new NDArray(D.int64, new D.int64.ctor(0), [0], [0]) });
    else if (k instanceof O.PySlice) {
      // (a long axis's slice exactly, longSlice: its start 0 where the axis is broadcast)
      const [start, step, n, exact]: [number, number, number, bigint | null] = longSliceNeeded(k, a.shape[d]) ? longSlice(k, a.shape[d], empty0 ? 0 : a.strides[d]) : [...O.sliceIndices(k, a.shape[d]), null];
      ents.push({ axis: d, kind: "slice", n, start, step, exact });
      d++;
    } else if (k instanceof RangeIndex) {
      ents.push({ axis: d++, kind: "adv", idx: k });
    } else if (k instanceof NDArray && k.dt.kind === "b") {
      // a boolean mask over k.ndim axes (its shape checked above): its nonzero() positions
      const nz = nonzero(k);
      for (let j = 0; j < Math.max(1, k.ndim); j++) ents.push({ axis: d + j, kind: "adv", idx: nz[j] ?? nz[0] });
      d += Math.max(1, k.ndim);
    } else if (k instanceof NDArray && k.ndim > 0) {
      ents.push({ axis: d, kind: "adv", idx: k });
      d++;
    } else {
      // (an integer, a 0-d integer array's too, as NumPy's: bounded here, even where the other index arrays select
      // nothing)
      ents.push({ axis: d, kind: "adv", idx: fromPy(a.shape[d] > Number.MAX_SAFE_INTEGER ? longIndex(k, a.shape[d], d, empty0 ? 0 : a.strides[d]) : intIndex(k, a.shape[d], d)), scalar: true });
      d++;
    }
  }
  for (; d < a.ndim; d++) ents.push({ axis: d, kind: "slice", n: a.shape[d], start: 0, step: 1 });
  const adv = ents.filter((e) => e.kind === "adv");
  // (NumPy's limit on the index arrays (each boolean one counted once, integers not) when no axis is left to slice)
  const fancy = advanced.filter((k) => !(k instanceof NDArray) || k.dt.kind === "b" || k.ndim > 0).length;
  if (fancy > MAX_DIMS - 1 && !ents.some((e) => e.kind === "slice")) raise(T.IndexError, `when no subspace is given, the number of index arrays cannot be above ${MAX_DIMS - 1}, but ${fancy} index arrays found`);
  const bshape = broadcastIndexShapes(adv.map((e) => e.idx!.shape), adv.filter((e) => !e.scalar).map((e) => e.idx!.shape));
  const bsize = prod(bshape);
  // (the index arrays, the output's offsets (a JS array) and the output
  // itself, admitted together first; LIMIT-PR55-3)
  const basicN = prod(ents.filter((e) => e.kind !== "adv").map((e) => (e.kind === "slice" ? e.n! : 1)));
  admitWork(8 * adv.length * bsize + bsize * basicN * (8 + a.dt.itemsize), "indexing");
  if (advanced.some((k) => k instanceof RangeIndex)) admitHeap(8 * bsize * (adv.length + basicN), "indexing with a range");
  const advPos = ents.map((e, i) => (e.kind === "adv" ? i : -1)).filter((i) => i >= 0);
  const adjacent = !splitByEllipsis && advPos.every((p, i) => i === 0 || p === advPos[i - 1] + 1);
  // output axes: basic entries in order, with the broadcast block inserted
  type Ax = { kind: "basic"; ent: Ent } | { kind: "block" };
  const axes: Ax[] = [];
  let placed = false;
  ents.forEach((e, i) => {
    if (e.kind === "adv") {
      if (adjacent && !placed) {
        axes.push({ kind: "block" });
        placed = true;
      }
      return;
    }
    axes.push({ kind: "basic", ent: e });
  });
  if (!placed) axes.unshift({ kind: "block" });
  const shape: number[] = [];
  for (const ax of axes) {
    if (ax.kind === "block") shape.push(...bshape);
    else shape.push(ax.ent.kind === "new" ? 1 : ax.ent.n!);
  }
  // (the value of an assignment checked against the result's shape before any index array is bounded, as NumPy's)
  // Reuse the converted mask. An explicit ellipsis makes this a multi-entry index even if it inserts no slices.
  before?.(shape, ei < 0 && items.length === 1 ? items[0] : undefined);
  const idxs = adv.map((e) => {
    const idx = e.idx!;
    const out = new Array(bsize);
    // (a boolean scalar's new axis: length 1, moving the offset by nothing)
    const n = e.axis < 0 ? 1 : a.shape[e.axis], stride = e.axis < 0 ? 0 : a.strides[e.axis];
    if (idx instanceof RangeIndex) {
      const r = idx.seq, len = idx.shape[0];
      for (let k = 0; k < bsize; k++) {
        if ((k & 65535) === 0) O.pollInterrupt();
        const j = k % len;
        const v = r instanceof Ty.PyRange ? r.start + j * r.step : BigInt.asIntN(64, r.start + BigInt(j) * r.step);
        out[k] = (typeof v === "bigint" || n > Number.MAX_SAFE_INTEGER ? longIndex(v, n, e.axis, empty0 ? 0 : stride) : intIndex(v, n, e.axis)) * stride;
      }
      return out;
    }
    const s = bstrides(idx, bshape);
    // (a uint64 index is cast to intp as NumPy's: one past int64 wraps to a negative index)
    const wrap = idx.dt.kind === "u" && idx.dt.itemsize === 8;
    // (an axis longer than 2**53: each index wrapped and bounded exactly, in BigInt, as longIndex's, and what it moves
    // the offset by, nothing over a broadcast axis or in an array with no elements)
    if (n > Number.MAX_SAFE_INTEGER) {
      const N = BigInt(n), st = empty0 ? 0 : stride;
      loop1(bshape, s, idx.offset, (p, k) => {
        const i = wrap ? BigInt.asIntN(64, BigInt(idx.data[p])) : BigInt(idx.data[p]);
        let v = i;
        if (v < 0n) v += N;
        if (v < 0n || v >= N) raise(T.IndexError, `index ${wrap ? i : idx.data[p]} is out of bounds for axis ${e.axis} with size ${dimStr(n)}`);
        out[k] = st === 0 ? 0 : shapeNums([v])[0] * st;
      });
      return out;
    }
    loop1(bshape, s, idx.offset, (p, k) => {
      const raw = idx.data[p];
      const big = wrap && raw >= 9223372036854775808 ? BigInt.asIntN(64, BigInt(raw)) : null;
      let v = big === null ? raw : Number(big);
      if (v < 0) v += n;
      if (v < 0 || v >= n) raise(T.IndexError, `index ${big ?? raw} is out of bounds for axis ${e.axis} with size ${n}`);
      out[k] = v * stride;
    });
    return out;
  });
  const at = axes.findIndex((ax) => ax.kind === "block"), block: [number, number] | undefined = at ? [at, bshape.length] : undefined;
  const basics = axes.filter((ax): ax is { kind: "basic"; ent: Ent } => ax.kind === "basic").map((ax) => ax.ent);
  // (an output with no elements reads no offset: its axes, long ones too, are never walked; the indices were bounded)
  if (prod(shape) === 0) return { shape, block, rest: { size: basicN, strides: [] } };
  // (as NumPy's, wrapped to 64 bits for a huge step)
  const byteStride = (e: Ent): number => {
    if (e.kind === "new") return 0;
    const s = a.strides[e.axis] * e.step! * a.dt.itemsize, ex = Math.abs(s) > Number.MAX_SAFE_INTEGER ? exStrides(a) : null;
    return ex === null ? s : Number(BigInt.asIntN(64, ex[e.axis] * (e.exact ?? BigInt(e.step!)) * BigInt(a.dt.itemsize)));
  };
  const rest: Rest = { size: basicN, strides: basics.map(byteStride) };
  // (an assignment goes over the index arrays in C order: the last value for a repeated index stays)
  const order = inC ? null : gatheredOrder(before ? [] : adv.map((e) => e.idx!), bshape, at, rest.strides, basicN, a.ndim === 1 && items.length === 1 && ei < 0);
  // (in the order of the result's memory: the index arrays' offsets, then the axes left, those that lie together one)
  const nf = bshape.length, nd = shape.length, inner = order ?? shape.map((_, i) => nd - 1 - i), left: [number, number][] = [];
  let start = a.offset;
  basics.forEach((e) => (start += e.kind === "new" ? 0 : e.start! * a.strides[e.axis]));
  // (in C order the axes before the index arrays' are walked outside them)
  const outside = inC ? basics.splice(0, at) : [], n0 = outside.length;
  for (const i of inC ? inner.slice(0, nd - nf - n0) : inner.slice(0, nd - nf)) {
    const e = basics[inC ? i - nf - n0 : i < at ? i : i - nf], n = shape[i], st = e.kind === "new" ? 0 : a.strides[e.axis] * e.step!;
    if (n === 1) continue;
    if (left.length && st === left[0][0] * left[0][1]) left[0][0] *= n;
    else left.unshift([n, st]);
  }
  const pick = new Array(bsize), sum = (b: number): number => {
    let o = start;
    for (const ix of idxs) o += ix[b];
    return o;
  };
  if (n0) {
    const starts = runStarts([...outside.map((e): [number, number] => (e.kind === "new" ? [1, 0] : [e.n!, a.strides[e.axis] * e.step!])), [1, 0]]);
    pick.length = 0;
    for (const o of starts) for (let b = 0; b < bsize; b++) pick.push(sum(b) + o);
    return { shape, pick: { at: pick, left }, rest };
  }
  const outer = inner.slice(nd - nf).map((i) => i - at);
  if (outer.every((v, i) => v === nf - 1 - i)) for (let b = 0; b < bsize; b++) pick[b] = sum(b);
  else loop1(bshape, stridesInOrder(bshape, outer), 0, (q, b) => (pick[q] = sum(b)));
  return { shape, pick: { at: pick, left }, strides: order === null ? undefined : stridesInOrder(shape, order), block, rest };
}
const wholeSlice = (k: any): boolean => k instanceof O.PySlice && (k.start ?? null) === null && (k.stop ?? null) === null && (k.step ?? null) === null;
// (resolveIndex's short way for a small result of the commonest kinds: v[k], s[k], s[:, k] with one array or mask k of
// one dimension; null for anything else, an index out of bounds too)
function oneIndex(a: NDArray, items: any[], single: any, before?: (shape: number[], single: any) => void): IndexResult | null {
  const nd = a.ndim, at = items[0] instanceof NDArray ? 0 : 1;
  let k = items[at];
  if (inC || nd > 2 || at >= nd || !(k instanceof NDArray) || k.ndim !== 1 || (items.length > 1 && !(items.length === 2 && wholeSlice(items[1 - at])))) return null;
  const n = nd === 2 ? a.shape[1 - at] : 2, len = a.shape[at];
  if (n < 2 || n > 256 || len > 0x7fffffff || k.shape[0] > 256) return null;
  if (k.dt.kind === "b") k = nonzero(k)[0];
  else if (k.dt.kind !== "i") return null;
  const m = k.shape[0], pick = new Array(m), st = a.strides[at], ks = k.strides[0];
  if (m < 2) return null;
  for (let i = 0, p = k.offset; i < m; i++, p += ks) {
    let v = k.data[p];
    if (v < 0) v += len;
    if (!(v >= 0 && v < len)) return null;
    pick[i] = a.offset + v * st;
  }
  const shape = nd === 1 ? [m] : at ? [n, m] : [m, n], p: Picked = { at: pick, left: nd === 1 ? [] : [[n, a.strides[1 - at]]] };
  before?.(shape, single);
  const rest: Rest = nd === 1 ? { size: 1, strides: [] } : { size: n, strides: [a.strides[1 - at]] };
  return at ? { shape, pick: p, strides: [1, n], block: [1, 1], rest } : { shape, pick: p, rest };
}
// (od, the storage of the result, filled one element after the other with what p picks from ad, w words an element)
function gather(od: any, ad: any, w: number, p: Picked): void {
  const { at, left } = p, m = at.length, [n, st] = left.length ? left[left.length - 1] : [1, 0], runs = runStarts(left);
  const whole = st === 1 && n * w >= 16 && ArrayBuffer.isView(od) && ArrayBuffer.isView(ad);
  let k = 0, poll = 0;
  O.pollInterrupt();
  for (let b = 0; b < m; b++) {
    const o = at[b];
    for (let r = 0; r < runs.length; r++) {
      let q = (o + runs[r]) * w;
      if (whole) {
        (od as any).set((ad as any).subarray(q, q + n * w), k);
        k += n * w;
      } else if (w === 1) for (let i = 0; i < n; i++, q += st) od[k++] = ad[q];
      else for (let i = 0; i < n; i++, q += st * w) {
        od[k++] = ad[q];
        od[k++] = ad[q + 1];
      }
      if ((poll += n) > 65536) {
        poll = 0;
        O.pollInterrupt();
      }
    }
  }
}
// (the offsets of the runs of n elements over the outer axes left)
function runStarts(left: [number, number][]): number[] {
  let runs = [0];
  for (const [len, step] of left.slice(0, -1)) {
    const more = new Array(runs.length * len);
    for (let i = 0, k = 0; i < runs.length; i++) for (let j = 0; j < len; j++) more[k++] = runs[i] + j * step;
    runs = more;
  }
  return runs;
}
// (gather's other way: the elements of td, one after the other, stored where p points in ad)
function scatter(ad: any, td: any, w: number, p: Picked): void {
  const { at, left } = p, m = at.length, [n, st] = left.length ? left[left.length - 1] : [1, 0], runs = runStarts(left);
  const whole = st === 1 && n * w >= 16 && ArrayBuffer.isView(td) && ArrayBuffer.isView(ad);
  let k = 0, poll = 0;
  O.pollInterrupt();
  for (let b = 0; b < m; b++) {
    const o = at[b];
    for (let r = 0; r < runs.length; r++) {
      let q = (o + runs[r]) * w;
      if (whole) {
        (ad as any).set((td as any).subarray(k, k + n * w), q);
        k += n * w;
      } else if (w === 1) for (let i = 0; i < n; i++, q += st) ad[q] = td[k++];
      else for (let i = 0; i < n; i++, q += st * w) {
        ad[q] = td[k++];
        ad[q + 1] = td[k++];
      }
      if ((poll += n) > 65536) {
        poll = 0;
        O.pollInterrupt();
      }
    }
  }
}
// (what an index with arrays gives, out, as NumPy's: with the index arrays' axes, [where, how many], not the first ones
// it is a view, its axes in their places, of the array made with them first)
function blockPlaced<A extends { shape: number[]; strides: number[] }>(out: A, block?: [number, number]): A {
  if (!block) return out;
  const [at, nf] = block, first = out.shape.map((_, i) => (i < nf ? i + at : i < nf + at ? i - nf : i));
  [out.shape, out.strides] = [first.map((i) => out.shape[i]), first.map((i) => out.strides[i])];
  return tr(out as any, first.map((_, i) => first.indexOf(i))) as any;
}
// (the axes, innermost first, in which NumPy lays out in memory what an index with arrays gives, or null for C order
// (PyArray_MapIterNew, numpy/_core/src/multiarray/mapping.c): the axes left by the slices innermost, in the order of
// the operand's strides; those of the index arrays, which stand at position at of the result, outermost, in C order or,
// where the slices leave one element, in the order of the arrays' own strides. alone: one index of a 1-d array, whose
// result NumPy lays out as an int64 array itself, so in F order for an F-contiguous one)
function gatheredOrder(idx: { shape: number[] }[], bshape: number[], at: number, slices: number[], left: number, alone: boolean): number[] | null {
  const nf = bshape.length, nd = nf + slices.length;
  if (nd < 2) return null;
  const arrs = left === 1 && nf > 1 ? idx.filter((x): x is NDArray => x instanceof NDArray) : [];
  const own = alone && arrs.length === 1 && arrs[0].dt.name === "int64" && !swappedKeys.has(arrs[0]) && fContig(arrs[0]) && !cContig(arrs[0]);
  const fancy = own ? bshape.map((_, i) => i) : iterAxisOrder(nf, arrs.map((x) => bshape.map((_, i) => (i < nf - x.ndim || x.shape[i - nf + x.ndim] === 1 ? 0 : x.strides[i - nf + x.ndim]))));
  // (-2**63 has no absolute value in 64 bits: C leaves it, the smallest)
  const mag = slices.map((s) => (s === -(2 ** 63) ? s : Math.abs(s)));
  const kept = slices.map((_, i) => i).sort((i, j) => mag[i] - mag[j] || j - i);
  const order = [...kept.map((i) => (i < at ? i : i + nf)), ...fancy.map((i) => i + at)];
  return order.every((v, i) => v === nd - 1 - i) ? null : order;
}

// (a slice and an index of an axis longer than 2**53, exactly: a length or a start a double doesn't hold refused, never
// rounded; a start or an index is returned as what it moves the offset by over the axis's stride, 0 for a broadcast
// axis, so the start itself is never rounded. The step is clamped to +-intp, as PySlice_Unpack's, and returned also
// exactly, for the strides: as a double it is only multiplied into a stride whose exact value is recomputed)
function longSlice(k: any, len: number, stride: number): [number, number, number, bigint] {
  const [start, stop, step0] = O.sliceLongIndices(k, BigInt(len));
  const step = step0 > INTP_MAX ? INTP_MAX : step0 < -INTP_MAX ? -INTP_MAX : step0;
  let n = 0n;
  if (step > 0n ? start < stop : start > stop) n = (stop - start - (step > 0n ? 1n : -1n)) / step + 1n;
  return [stride === 0 ? 0 : shapeNums([start])[0], Number(step), shapeNums([n])[0], step];
}
// (a slice read by longSlice: a long axis, or a step that is not a plain safe integer, so possibly past 2**53)
const longSliceNeeded = (k: any, len: number): boolean =>
  len > Number.MAX_SAFE_INTEGER || !(k.step === null || k.step === undefined || (typeof k.step === "number" && Number.isSafeInteger(k.step)));
function longIndex(k: any, n: number, axis: number, stride: number): number {
  if (typeof k === "boolean") raise(T.IndexError, "boolean scalar indices are not supported");
  // (an index that is no integer, a float say: NumPy's IndexError, as intIndex's)
  if (!isIntLike(k)) {
    const f = Ty.lookupDunder(k, "__index__");
    if (f === undefined) invalidIndex();
    k = f(k);
  }
  let i = BigInt(O.index(k));
  const N = BigInt(n);
  if (i < 0n) i += N;
  if (i < 0n || i >= N) raise(T.IndexError, `index ${O.index(k)} is out of bounds for axis ${axis} with size ${dimStr(n)}`);
  return stride === 0 ? 0 : shapeNums([i])[0];
}
function intIndex(k: any, n: number, axis: number): number {
  if (typeof k === "boolean") raise(T.IndexError, "boolean scalar indices are not supported");
  if (!isIntLike(k)) {
    const f = Ty.lookupDunder(k, "__index__");
    if (f === undefined) invalidIndex();
    k = f(k);
  }
  let i = intNum(k);
  if (i < 0) i += n;
  // (the index as it is, exactly, past 2**53 too)
  if (i < 0 || i >= n) raise(T.IndexError, `index ${typeof Obj.unbox(k) === "bigint" ? Obj.unbox(k) : intNum(k)} is out of bounds for axis ${axis} with size ${n}`);
  return i;
}

// One index of ndarray.item, made non-negative and bounded by n, as NumPy's:
// an int or an object with __index__ (operator.index), a bool (np.bool_ too)
// none; one past int64 overflows; the error names the axis (axis null: a
// flat index into an array of more than one dimension)
function itemIndex(v: any, n: number, axis: number | null): number {
  let x: number | bigint = v;
  // (a plain int, the common index, as it is)
  if (typeof v !== "number" || !Number.isInteger(v)) {
    if (typeof Obj.unbox(v) === "boolean" || scalarDt(Obj.typeOf(v)) === D.bool) raise(T.TypeError, "an integer is required");
    x = O.index(v);
    if (typeof x === "bigint" && (x > I64MAX || x < I64MIN)) raise(T.OverflowError, "Python int too large to convert to C long");
  }
  const i = Number(x);
  if (i < -n || i >= n) raise(T.IndexError, `index ${x} is out of bounds for ${axis === null ? "" : `axis ${axis} with `}size ${n}`);
  return i < 0 ? i + n : i;
}
// Physical offset of a checked, non-negative C-order index.
function flatPos(a: { shape: number[]; strides: number[]; offset: number }, i: number): number {
  if (a.shape.length === 1) return a.offset + i * a.strides[0];
  let p = a.offset;
  for (let d = a.shape.length - 1; d >= 0; d--) {
    const r = i % a.shape[d];
    p += r * a.strides[d];
    i = (i - r) / a.shape[d];
  }
  return p;
}
// ndarray.item's element, its position in a.data, as NumPy's: no index (a
// size-1 array), one flat C-order index, or one index an axis (or their
// tuple)
function itemPos(a: { shape: number[]; strides: number[]; offset: number; size: number }, idx: any[], unpacked = false): number {
  const nd = a.shape.length;
  if (idx.length === 1) {
    const k = idx[0];
    if (!unpacked && Array.isArray(k) && (k as any).$t) return itemPos(a, k, true);
    // (one flat index: a 1-D array's own axis, else unravelled in C order)
    if (nd === 1) return a.offset + itemIndex(k, a.shape[0], 0) * a.strides[0];
    return flatPos(a, itemIndex(k, a.size, null));
  }
  if (idx.length === 0) {
    if (a.size !== 1) raise(T.ValueError, "can only convert an array of size 1 to a Python scalar");
    return a.offset;
  }
  if (idx.length !== nd) raise(T.ValueError, "incorrect number of indices for array");
  let p = a.offset;
  for (let d = 0; d < nd; d++) p += itemIndex(idx[d], a.shape[d], d) * a.strides[d];
  return p;
}

// (a value stored into one element, a[i, j] = v or a 0-d a[()] = v, as NumPy packs it: a sequence or an array with
// axes is no element; a float dtype's refusal NumPy's ValueError, an integer's and a complex's the conversion's
// TypeError (an array into a complex its own); a bool the truth of a sequence, or of an array's one element; a 0-d
// array is its element)
function elementValue(dt: DType, value: any): any {
  // (a Rational by int(), float(), complex() or its truth, an integer out of range refused)
  if (isRational(value)) return packed(dt, value);
  if ((value instanceof NDArray || value instanceof StrArray || value instanceof ObjArray) && value.ndim > 0) {
    if (dt.kind === "b" && value.size === 1) {
      const p = value.offset;
      if (!(value instanceof NDArray)) return O.truth(value.data[p]);
      return value.dt.cplx ? value.data[2 * p] !== 0 || value.data[2 * p + 1] !== 0 : value.data[p] !== 0;
    }
    // (a complex element converts the array as a Python scalar: NumPy's TypeError)
    if (dt.cplx) raise(T.TypeError, "only 0-dimensional arrays can be converted to Python scalars");
    raise(T.ValueError, "setting an array element with a sequence.");
  }
  if (typeName(value) === "ComplexDoubleElement" && !dt.cplx && dt.kind !== "b") {
    // (an element of Sage's CDF: its float(), refused where it isn't real)
    try {
      return Obj.callObj(T.float, [value]);
    } catch (e) {
      raise(T.ValueError, "setting an array element with a sequence.");
    }
  }
  if (value instanceof Obj.PrimBox && convertsItself(value, dt)) return packed(dt, value);
  // (a sequence of a class of its own is one too, unless it converts itself; its items are not read. A buffer is one, but
  // int() and float() read a bytearray's text)
  const buffer = value instanceof PyArray || Obj.typeOf(value) === T.bytearray || Obj.typeOf(value) === T.memoryview;
  if (!isSeq(value) && !buffer && !seqLike(value)) return value;
  if (!buffer && ownConversion(dt, value)) return packed(dt, value);
  if (dt.kind === "b") return O.truth(value);
  // (a sequence of a class that converts to a number is that number)
  const t = Obj.typeOf(value), has = (...ms: string[]) => t !== T.list && t !== T.tuple && ms.some((m) => Obj.lookupType(t, m) != null);
  if (dt.isInt) return value instanceof PyArray || t === T.bytearray || t === T.memoryview || has("__int__", "__index__") ? Obj.callObj(T.int, [value]) : raise(T.TypeError, `int() argument must be a string, a bytes-like object or a real number, not '${typeName(value)}'`);
  if (dt.cplx) return has("__complex__", "__float__", "__index__") ? Obj.callObj(T.complex, [value]) : raise(T.TypeError, `must be real number, not ${typeName(value)}`);
  if (t === T.bytearray || has("__float__", "__index__")) {
    try {
      return Obj.callObj(T.float, [value]);
    } catch (e) {
      if (!Obj.isinstance(e, T.Exception)) throw e;
    }
  }
  return raise(T.ValueError, "setting an array element with a sequence.");
}

// A 1-D gather's plain run, out[k] = a[idx[k]] while each index is non-negative and below n: getitem's and
// strGetitem's fast paths. Each loop sees one pair of storage types only (an int64 index's Float64Array, and int64 or
// uint64 storage's Float64Array as numbers, float64 storage as its raw words (a Uint32Array, two words an element,
// rawWords), or a string array's JS array), so its element accesses stay monomorphic, and the loop is kept to the
// shape V8 compiles tightest (a negative index, which wraps, or one out of bounds ends the run: the caller's general
// loop goes on from the k returned, m when every element is gathered; Stop polled between runs of 1024 elements, as
// loop1 polls, outside the inner loop, where a call would halve its speed). n is below 2**31 here.
function gatherF64(kd: Float64Array, ko: number, ks: number, m: number, ad: Float64Array, ao: number, as: number, n: number, od: Float64Array): number {
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) {
      const raw = kd[ko + k * ks];
      if (raw >= 0 && raw < n) od[k] = ad[ao + (raw | 0) * as];
      else return k;
    }
    O.pollInterrupt();
  }
  return m;
}
function gatherW2(kd: Float64Array, ko: number, ks: number, m: number, ad: Uint32Array, ao: number, as: number, n: number, od: Uint32Array): number {
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) {
      const raw = kd[ko + k * ks];
      if (raw >= 0 && raw < n) {
        const q = 2 * (ao + (raw | 0) * as);
        od[2 * k] = ad[q];
        od[2 * k + 1] = ad[q + 1];
      } else return k;
    }
    O.pollInterrupt();
  }
  return m;
}
function gatherStr(kd: Float64Array, ko: number, ks: number, m: number, ad: string[], ao: number, as: number, n: number, od: string[]): number {
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) {
      const raw = kd[ko + k * ks];
      if (raw >= 0 && raw < n) od[k] = ad[ao + (raw | 0) * as];
      else return k;
    }
    O.pollInterrupt();
  }
  return m;
}

// a[idx] for choice's draws: a 1-D array (real numeric or string) and indices already in [0, n), in a Float64Array
// that may be a scratch buffer; the output, of the given shape (idx's length of elements), admitted before it is made
export function take1d(a: NDArray | StrArray, kd: Float64Array, shape: number[]): NDArray | StrArray {
  const m = kd.length, n = a.shape[0], ao = a.offset, as = a.strides[0];
  if (a instanceof StrArray) {
    admitArray(shape, a.dt as unknown as DType);
    const od: string[] = new Array(m), ad = a.data;
    for (let k = n < 2 ** 31 ? gatherStr(kd, 0, 1, m, ad, ao, as, n, od) : 0; k < m; k++) od[k] = ad[ao + kd[k] * as];
    O.pollInterrupt();
    return new StrArray(a.dt, od, shape.slice(), allocStrides(shape));
  }
  // (float values copied as their raw bits, integers and bools as numbers: rawWords)
  return isRawWide(a) ? keepWide([a], () => taken1d(a, kd, shape)) : taken1d(a, kd, shape);
}
function taken1d(a: NDArray, kd: Float64Array, shape: number[]): NDArray {
  const m = kd.length, n = a.shape[0], ao = a.offset, as = a.strides[0];
  const out = empty(shape, a.dt), [od, w] = rawWords(a.dt, out.data), [ad] = rawWords(a.dt, a.data);
  if (w === 1 && ad instanceof Float64Array && n < 2 ** 31) {
    for (let k = gatherF64(kd, 0, 1, m, ad, ao, as, n, od); k < m; k++) od[k] = ad[ao + kd[k] * as];
  } else if (w === 2) {
    for (let k = n < 2 ** 31 ? gatherW2(kd, 0, 1, m, ad, ao, as, n, od) : 0; k < m; k++) {
      const q = 2 * (ao + kd[k] * as);
      od[2 * k] = ad[q];
      od[2 * k + 1] = ad[q + 1];
    }
  } else {
    // (Stop polled every 1,024 elements, as the gathers above poll)
    for (let k0 = 0; k0 < m; k0 += 1024) {
      const e = Math.min(m, k0 + 1024);
      for (let k = k0; k < e; k++) od[k] = ad[ao + kd[k] * as];
      O.pollInterrupt();
    }
  }
  // (and once the output is made, whatever its length, as base's gather polls: a Stop never left pending)
  O.pollInterrupt();
  return out;
}

// An index as indexing reads it: a flat iterator, alone or in a tuple, its array; integers in a buffer's bytes in bulk
const swappedKeys = new WeakSet<NDArray>(); // (index arrays that were in the other byte order: gatheredOrder)
function indexKey(key: any): any {
  if (key instanceof NDArray) {
    const own = rawBytes && key.dt.isInt ? loopArray(key) : key;
    if (key.dt.order === ">") swappedKeys.add(own);
    return own;
  }
  if (key instanceof FlatIter) {
    key = flatArray(key);
    if (!(key instanceof NDArray) || (key.dt.kind !== "b" && !key.dt.isInt)) raise(T.IndexError, BAD_INDEX);
  }
  if (key instanceof NDArray) return key.dt.isInt ? loopArray(key) : key;
  return Array.isArray(key) && (key as any).$t && key.some((k) => k instanceof FlatIter) ? tuple(key.map((k) => (k instanceof FlatIter ? indexKey(k) : k))) : key;
}

function getitem(a: NDArray, key: any, tried = false): any {
  // a[i] on a 1-D array
  if (typeof key === "number" && a.ndim === 1 && Number.isInteger(key)) {
    const n = a.shape[0];
    const i = key < 0 ? key + n : key;
    if (i >= 0 && i < n) return pyScalarOf(a.dt, a.data, a.offset + i * a.strides[0]);
  }
  if (!tried && isRawWide(a)) return keepWide([a], () => getitem(a, key, true));
  // (a[idx,] is a[idx])
  if (Array.isArray(key) && (key as any).$t && key.length === 1 && key[0] instanceof NDArray && key[0].ndim > 0) key = key[0];
  key = indexKey(key);
  // (as many elements read as a has, or near: 64-bit integers in a buffer's bytes in bulk)
  if (rawBytes && key instanceof NDArray && key.size * 8 >= a.size) a = wideArray(a);
  // a[idx] on a 1-D array with an integer index array (a resampling loop's gather): each index wrapped once and
  // bounded, with resolveIndex's error, the values copied as their raw bits (rawWords)
  if (key instanceof NDArray && a.ndim === 1 && key.dt.isInt && key.dt.name !== "uint64" && !a.dt.cplx
      && a.shape[0] <= Number.MAX_SAFE_INTEGER && key.size > 0 && key.ndim > 0 && (key.ndim === 1 || key.isC())) {
    const n = a.shape[0], kd = key.data, [ad, w] = rawWords(a.dt, a.data), ao = a.offset, as = a.strides[0];
    const out = empty(key.shape.slice(), a.dt), [od] = rawWords(a.dt, out.data);
    // (a 1-D index read through its stride, a C-ordered one in order; Stop polled every 1024 elements, as loop1)
    // (the count read once: size is a getter, a product over the shape, too dear to run every element)
    const ks = key.ndim === 1 ? key.strides[0] : 1, m = out.data.length;
    O.pollInterrupt();
    // (an int64 index into 64-bit integer storage (numbers) or float64 storage (raw words), the common pairs: the
    // run loop first)
    const k0 = !(kd instanceof Float64Array) || n >= 2 ** 31 ? 0 : w === 2 ? gatherW2(kd, key.offset, ks, m, ad, ao, as, n, od)
      : ad instanceof Float64Array ? gatherF64(kd, key.offset, ks, m, ad, ao, as, n, od) : 0;
    for (let k = k0, p = key.offset + k0 * ks; k < m; k++, p += ks) {
      const raw = kd[p], v = raw < 0 ? raw + n : raw;
      if (v < 0 || v >= n) raise(T.IndexError, `index ${raw} is out of bounds for axis 0 with size ${n}`);
      if (w === 2) {
        const q = 2 * (ao + v * as);
        od[2 * k] = ad[q];
        od[2 * k + 1] = ad[q + 1];
      } else od[k] = ad[ao + v * as];
      if (((k + 1) & 1023) === 0) O.pollInterrupt();
    }
    return out;
  }
  // a[mask] with a boolean mask of a's shape
  if (key instanceof NDArray && key.dt.kind === "b" && key.ndim === a.ndim && key.shape.every((v, i) => v === a.shape[i]) && !a.dt.cplx) {
    // (float32 by its bits, as assign's)
    const ad = f32Bits(a.data), kd = key.data;
    if (a.isC() && key.isC()) {
      const n = a.size, ao = a.offset, ko = key.offset;
      let cnt = 0;
      for (let i = 0; i < n; i++) if (kd[ko + i]) cnt++;
      const res = empty([cnt], a.dt), rd = f32Bits(res.data);
      for (let i = 0, j = 0; i < n; i++) if (kd[ko + i]) rd[j++] = ad[ao + i];
      return res;
    }
    const vals: number[] = [];
    loop2(a.shape, a.strides, a.offset, key.strides, key.offset, (p, q) => {
      if (kd[q]) vals.push(ad[p]);
    });
    const res = empty([vals.length], a.dt);
    f32Bits(res.data).set(vals);
    return res;
  }
  const r = resolveIndex(a, key);
  if ("view" in r) {
    // (an element is the scalar; an index with an Ellipsis stays an array, a 0-d view too, as NumPy's: writes through
    // a[...] reach a, #14753)
    const v = r.view;
    // (with a 0-d integer array among the indices a copy in order 'K', a[np.array(0), ...] a 0-d array, as NumPy's)
    if (r.scalarArr) return v.ndim === 0 && !hasEllipsis(key) ? pyScalarOf(v.dt, v.data, v.offset) : copyOrder(v, v.dt, "K");
    // Ellipsis retains a view, so augmented assignment has a destination.
    if (v.ndim) return v;
    // (a computed complex64 0-d result is NumPy's scalar, never aliased: its a[...] a new array)
    if (hasEllipsis(key)) return computed64.has(a) ? copy(v) : v;
    return pyScalarOf(v.dt, v.data, v.offset);
  }
  const out = empty(r.shape, a.dt);
  // (float32 by its bits, as assign's)
  if (r.pick) gather(f32Bits(out.data), f32Bits(a.data), a.dt.cplx ? 2 : 1, r.pick);
  if (r.strides) out.strides = r.strides;
  // (a 0-d integer array index alone, a[np.array(1)]: the element, as an integer's; with an Ellipsis a 0-d array)
  if (r.block) return blockPlaced(out, r.block);
  return out.ndim === 0 && !hasEllipsis(key) ? pyScalarOf(out.dt, out.data, 0) : out;
}

// A value assigned through an advanced index (r, resolveIndex's gather), checked as NumPy's before anything is stored:
// with a single boolean index of the array's own shape (a boolean array, list or tuple, or a boolean scalar on a 0-d
// array: its HAS_BOOL assignment) a value of at most one dimension, one element or one per True; with any other (a
// mask of another shape, one with an empty axis, too) a value that broadcasts to the indexing result, in NumPy's words.
// A value of more dimensions than the result is first reshaped to its trailing ones, as NumPy's mapiter: allowed only
// where that keeps its size (its extra leading axes all 1, or the value empty and its trailing axes too)
// (whether the one index is a boolean array of the whole array's shape)
function wholeMask(ashape: number[], k: any): boolean {
  return k instanceof BoolIndex ? ashape.length === 0 : k instanceof NDArray && k.dt.kind === "b" && k.ndim === ashape.length && k.shape.every((n, i) => n === ashape[i]);
}
function fancyValueCheck(ashape: number[], k: any, rshape: number[], vshape: number[]): boolean {
  if (wholeMask(ashape, k)) {
    const count = rshape[0], vsize = prod(vshape);
    if (vshape.length > 1) raise(T.TypeError, `NumPy boolean array indexing assignment requires a 0 or 1-dimensional input, input has ${vshape.length} dimensions`);
    if (vsize !== 1 && vsize !== count) raise(T.ValueError, `NumPy boolean array indexing assignment cannot assign ${vsize} input values to the ${count} output values where the mask is true`);
    return count === 0;
  }
  const lead = vshape.length - rshape.length, t = lead > 0 ? vshape.slice(lead) : vshape, off = rshape.length - t.length;
  if ((lead > 0 && prod(t) !== prod(vshape)) || t.some((n, i) => n !== 1 && n !== rshape[i + off])) raise(T.ValueError, `shape mismatch: value array of shape ${shapeStr(vshape)} could not be broadcast to indexing result of shape ${shapeStr(rshape)}`);
  return prod(rshape) === 0;
}
// (a value assigned to a view, refused where it does not broadcast to it in NumPy's words, as its PyArray_AssignArray:
// its leading length-1 axes dropped)
function viewValueCheck<A extends { shape: number[] }>(oshape: number[], src: A): A {
  const v = src.shape;
  let lead = 0;
  while (v.length - lead > oshape.length && v[lead] === 1) lead++;
  const off = oshape.length - (v.length - lead);
  for (let i = lead; i < v.length; i++) if (off < 0 || (v[i] !== 1 && v[i] !== oshape[off + i - lead])) raise(T.ValueError, `could not broadcast input array from shape ${shapeStr(v)} into shape ${shapeStr(oshape)}`);
  return src;
}
// (an assignment's value's shape for fancyValueCheck: an array's own, unconverted, as NumPy casts it only as it is
// stored, after the indices are bounded; any other value converted first, as NumPy's, its errors first)
const valueShape = (value: any, conv: () => { shape: number[] }): number[] => ((value = unflat(value)) instanceof NDArray || value instanceof StrArray || value instanceof ObjArray ? value.shape : conv().shape);

// The one check of Python values written into an int8 to uint32 array (np.full, item and slice assignment, fill),
// as NumPy's integer conversion makes it: an int (a float truncated, where floats count) no C long holds raises
// "Python int too large to convert to C long", one outside the dtype "Python integer N out of bounds for <dtype>".
// NumPy checks a Python int on every path; a float only where its integer setitem converts the value, and np.full
// casts all but a Python int. A NumPy scalar (an int, unsigned or float one) is checked into a signed dtype by basic
// indexing and fill, as a Python int of its value; into an unsigned dtype, and by fancy and mask assignment, it is
// cast as the arrays are, wrapping. A list's values are checked one by one, a NumPy scalar among them as by basic
// indexing (not in np.full).
const isSmallInt = (dt: DType) => dt.isInt && !isWide(dt);
function admitSmallInt(dt: DType, x: any, floats: boolean, npScalars: boolean, lists: boolean) {
  if (!(lists && isSeq(x) && !(x instanceof NDArray))) return admitSmallScalar(dt, x, floats, npScalars);
  // (a nested value: its shape discovered first, as NumPy's, so a dimension or ragged-shape refusal wins over any
  // value's; a value with an __array__ object in it is left to the walk below, which skips that object)
  try {
    discover(x, 0, [], { dt: null }, true);
  } catch (e) {
    if (e !== PROTOCOL && e !== STRS && e !== SEQS) throw e;
  }
  // (every leaf checked, the first refusal kept and raised once the walk is done, so a dimension refusal met
  // anywhere wins)
  let first: unknown = null;
  const walk = (y: any, depth: number) => {
    if (isSeq(y) && !(y instanceof NDArray)) {
      // (a list or tuple subclass with __array__ converts by its protocol, once, later, as NumPy's: its stored items
      // are never what is written, so never checked here)
      if (protocolSeq(y)) return;
      // (nesting past MAX_DIMS, a container holding itself among them: discover's ValueError, at once, ending the
      // whole walk; never a recursion or a revisit without bound)
      if (depth >= MAX_DIMS) nestedTooDeep();
      for (const it of seqItems(y)) walk(it, depth + 1);
      return;
    }
    // (an array among the lists adds its own dimensions, as discover counts them)
    if (y instanceof NDArray) {
      if (depth + y.ndim > MAX_DIMS) nestedTooDeep();
      return;
    }
    if (first !== null) return;
    try {
      admitSmallScalar(dt, y, floats, depth === 0 ? npScalars : true);
    } catch (e) {
      first = e;
    }
  };
  walk(x, 0);
  if (first !== null) throw first;
}
function admitSmallScalar(dt: DType, x: any, floats: boolean, npScalars: boolean) {
  const w = convertsItself(x, dt) ? null : pyScalar(x, isRational(x));
  if (w === null || w.kind === "b" || w.kind === "c" || (w.dt !== null && (!npScalars || (dt.kind === "u" && !isRational(x))))) return;
  if (w.kind === "f" && !floats) return;
  let big: bigint;
  if (w.kind === "i") big = w.big ?? BigInt(w.v);
  else if (isRational(x)) big = BigInt(Obj.unbox(Ty.intCall(x)) as number | bigint);
  else {
    if (Number.isNaN(w.v)) raise(T.ValueError, "cannot convert float NaN to integer");
    if (!Number.isFinite(w.v)) raise(T.OverflowError, "cannot convert float infinity to integer");
    big = BigInt(Math.trunc(w.v));
  }
  cLongRange(dt, big);
  const rg = RANGE[dt.name];
  if (rg && (big < BigInt(rg[0]) || big > BigInt(rg[1]))) raise(T.OverflowError, `Python integer ${big} out of bounds for ${dt.name}`);
}

// An integer no double holds (a Python or NumPy one, in a's dtype's range), for an array a whose 64-bit integers are
// bytes: a 0-d array of it; else null
function exactScalar(a: NDArray, value: any): NDArray | null {
  const v = typeof value === "bigint" ? value : value !== null && typeof value === "object" && typeof value.$v === "bigint" ? value.$v : null;
  if (v === null || !isRawWide(a) || BigInt(Number(v)) === v || (a.dt.kind === "i" ? BigInt.asIntN(64, v) : BigInt.asUintN(64, v)) !== v) return null;
  return moved(() => {
    const r = empty([], a.dt);
    r.data[0] = v;
    return r;
  });
}
// (text anywhere in the data, a string array's too; a list shared in it is looked through once)
function hasText(x: any, seen: Set<any> = new Set()): boolean {
  if (strLike(x) || x instanceof StrArray) return true;
  if (!Array.isArray(x) || seen.has(x)) return false;
  seen.add(x);
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    if (typeof v !== "number" && v !== null && (typeof v === "string" || typeof v === "object") && hasText(v, seen)) return true;
  }
  return false;
}
function setitem(a: NDArray, key: any, value: any) {
  conversion = ++conversions;
  writable(a);
  // (a[i] = x on a 1-D float64 array, x a Python or NumPy float or a small Python int: one store, as the general
  // path's cast gives it)
  if (typeof key === "number" && Number.isInteger(key) && a.ndim === 1 && a.dt === D.float64
      && (typeof value === "number" || (value instanceof Obj.FloatBox && Obj.typeOf(value) === T.float)
        || (scalarCtors.float64 !== undefined && Obj.typeOf(value) === scalarCtors.float64))) {
    const n = a.shape[0], i = key < 0 ? key + n : key;
    if (i >= 0 && i < n) {
      a.data[a.offset + i * a.strides[0]] = toNum(value, D.float64);
      return;
    }
  }
  key = indexKey(key);
  value = exactScalar(a, value) ?? value;
  const flat = value;
  value = unflat(value);
  // (the value converted after the index is read, and for an advanced index checked against its result before its
  // index arrays are bounded, as NumPy's: fancyValueCheck; skip, a result with no elements. view: a basic index's
  // view, which decides the admission's and a NumPy float's checks)
  let src: NDArray | null = null, skip = false;
  const conv = (view: boolean): NDArray => {
    if (src !== null) return src;
    // (a Rational into a part of the array: its array, cast; into one element elementValue has made it)
    if (isRational(value)) return (src = fromPy(value, a.dt));
    if (!view) value = readData(value, MAX_DIMS, a.dt);
    if (value instanceof PyArray && value.tc === "u") return (src = fromPy(value, a.dt, undefined, true));
    // (a float into a float array: nothing below applies to it)
    if (a.dt.kind === "f" && (typeof value === "number" || (value instanceof Obj.FloatBox && Obj.typeOf(value) === T.float))) return (src = operand(value).arr);
    // (text into numbers: each parsed, as float(), int() or complex() reads it)
    if (value instanceof Obj.PyBytes && !(value instanceof Obj.PyByteArray)) return (src = packed(a.dt, value));
    if (a.dt.kind === "f" || a.dt.cplx) pastDouble(value);
    if (view && a.dt.kind === "i" && value instanceof PyComplex) return (src = packed(a.dt, value));
    if ((Array.isArray(value) || strLike(value)) && hasText(value)) return (src = fromPy(value, a.dt, undefined, true));
    // (the admission first, on the value as given: whether it is a NumPy scalar decides its checks)
    if (isSmallInt(a.dt) && !(value instanceof NDArray)) admitSmallInt(a.dt, value, true, view, true);
    // (a Python or NumPy float into an integer array as NumPy packs it, by int(), #2149: toNum's checks; a sequence
    // stays an array, cast)
    // (into a fancy or mask index's places a NumPy float is cast instead, wrapping, as NumPy's)
    const npFloat = typeName(value) === "float64" || typeName(value) === "float32";
    if (value instanceof Obj.PrimBox && convertsItself(value, a.dt)) return (src = packed(a.dt, value));
    if (a.dt.isInt && (npFloat ? view : (typeof value === "number" && !Number.isInteger(value)) || value instanceof Obj.FloatBox)) value = toNum(value, a.dt);
    // (a Python value into int64/uint64 through the admission, its original; a list or a tuple into a smaller
    // integer array refused by admitSmallInt above as np.array(value, dtype) refuses it (a NaN, an out-of-range
    // Python int; a NumPy scalar in it cast, wrapping into an unsigned dtype), then cast as an array)
    return (src = value instanceof NDArray ? value : isWide(a.dt) || noneInto(a.dt, value) || otherObject(value) || holdsOther(a.dt, value) ? itemInto(a.dt, value) : realParts(operand(value).arr, view));
  };
  // (Python complex numbers into a real array: refused, as float() or int() refuses them; a NumPy one loses its
  // imaginary part, with the warning)
  const realParts = (v: NDArray, view: boolean): NDArray => {
    if (a.dt.cplx || a.dt.kind === "b") return v;
    // (a sequence's items one by one; one with an __array__ in it is not asked again)
    if (!(value instanceof PyComplex)) return v.dt.cplx && !holdsProtocol(value) ? fromPy(value, a.dt) : v;
    return !view && isNpComplex(value) ? v : packed(a.dt, value);
  };
  const r = resolveIndex(a, key, (shape, single) => (skip = fancyValueCheck(a.shape, single, shape, isRational(value) && !pastInt64(value) ? [] : valueShape(value, () => conv(false)))));
  // (a Rational into a part with no elements: nothing is stored, and nothing of it is cast)
  if ("view" in r && r.view.size === 0 && isRational(value)) return;
  // (one element, the index's integers taking every axis (no Ellipsis): the value packed as one, never broadcast down;
  // a sequence's refusal before any value's range, as NumPy's: a[0] = [1000] into int8 is the TypeError)
  if ("view" in r && r.view.ndim === 0 && !hasEllipsis(key)) {
    // (a flat iterator there is the object itself: no number, its truth into bool)
    if (flat instanceof FlatIter) return assign(r.view, fillValue(a.dt, flat));
    value = elementValue(a.dt, value);
  }
  // (an Ellipsis' view of no dimensions takes an array of one element, but no sequence, as NumPy's)
  else if ("view" in r && r.view.ndim === 0 && Array.isArray(value)) tooDeep(0);
  const put = fpWatch && fpStored(a.dt, value) ? assignRaw : assign;
  if (skip) return;
  // (an object or string array is cast to the target dtype only for a nonempty assignment, after the index
  // and the original shape have been checked: an object's truth, int() or float(), a string parsed or its truth)
  if (value instanceof ObjArray || value instanceof StrArray) {
    if ("view" in r) {
      viewValueCheck(r.view.shape, value);
      if (!r.view.size) return;
    }
    src = (value instanceof ObjArray ? objAstype(value, a.dt) : strAstype(value, a.dt)) as NDArray;
  }
  if ("view" in r) {
    const part = r.view;
    // (a number or an array holds no lists to look into)
    if (typeof value === "number" || value instanceof Obj.FloatBox || value instanceof NDArray) return put(part, viewValueCheck(part.shape, conv(true)));
    // (nor does a list of plain numbers, into floats)
    const plain = part.ndim > 0 && a.dt.kind === "f" && Array.isArray(value) ? flatFromPy(value, null) : null;
    if (plain !== null) return put(part, viewValueCheck(part.shape, plain));
    return intoPart(part.shape, value, a.dt, (v) => {
      value = v;
      return put(part, viewValueCheck(part.shape, conv(true)));
    });
  }
  const from = conv(false);
  const store = () => {
    const tmp = empty(r.shape, a.dt);
    if (r.strides) tmp.strides = r.strides;
    put(tmp, from);
    // (float32 by its bits, as assign's)
    if (r.pick) scatter(f32Bits(a.data), f32Bits(tmp.data), a.dt.cplx ? 2 : 1, r.pick);
  };
  if (isRawWide(a) && isRawWide(from) && from.dt.name === a.dt.name) moved(store);
  else store();
}

// ------------------------------------------------------------------ shape operations

function reshape(a: NDArray, shape: number[]): NDArray {
  const n = a.size;
  const neg = shape.indexOf(-1);
  if (neg >= 0) {
    const rest = prod(shape.filter((_, i) => i !== neg));
    if (rest === 0 || n % rest !== 0) raise(T.ValueError, `cannot reshape array of size ${n} into shape ${shapeStr(shape)}`);
    shape = shape.slice();
    shape[neg] = n / rest;
  }
  if (prod(shape) !== n) raise(T.ValueError, `cannot reshape array of size ${n} into shape ${shapeStr(shape)}`);
  const c = a.isC() ? a : copy(a);
  return viewOf(new NDArray(c.dt, c.data, shape, cStrides(shape), c.offset, c === a ? (a.base ?? a) : null), c);
}
// np.reshape and ndarray.reshape as NumPy's PyArray_Newshape (numpy/_core/src/multiarray/shape.c, BSD-3-Clause):
// the same shape is a view; one unknown (negative) dimension is solved; then a view where the strides allow it
// in the order asked for ('C' or 'F'; _attempt_nocopy_reshape), else a copy in that order. copy: 0 when needed,
// 1 always, 2 never (NumPy's error). (The runtime's own reshape, above, keeps giving C-contiguous results.)
function npShapeStr(vals: readonly (number | bigint)[]): string {
  // (NumPy's convert_shape_to_string: leading unknown dimensions dropped, later ones named newaxis)
  let i = 0;
  while (i < vals.length && vals[i] < 0) i++;
  if (i === vals.length) return "()";
  let s = `(${dimStr(vals[i++])}`;
  for (; i < vals.length; i++) s += vals[i] < 0 ? ",newaxis" : `,${dimStr(vals[i])}`;
  return s + (vals.length === 1 ? ",)" : ")");
}
function nocopyStrides(a: NDArray, dims: number[], f: boolean): number[] | null {
  const od: number[] = [], os: number[] = [];
  for (let i = 0; i < a.ndim; i++)
    if (a.shape[i] !== 1) {
      od.push(a.shape[i]);
      os.push(a.strides[i]);
    }
  const ns = new Array(dims.length).fill(0);
  let oi = 0, oj = 1, ni = 0, nj = 1;
  while (ni < dims.length && oi < od.length) {
    // (the products exact, in BigInt: a double's, rounded past 2**53, may never meet)
    let np = BigInt(dims[ni]), op = BigInt(od[oi]);
    while (np !== op) {
      if (np < op) np *= BigInt(dims[nj++]);
      else op *= BigInt(od[oj++]);
    }
    for (let ok = oi; ok < oj - 1; ok++) {
      if (f ? os[ok + 1] !== od[ok] * os[ok] : os[ok] !== od[ok + 1] * os[ok + 1]) return null;
    }
    if (f) {
      ns[ni] = os[oi];
      for (let nk = ni + 1; nk < nj; nk++) ns[nk] = ns[nk - 1] * dims[nk - 1];
    } else {
      ns[nj - 1] = os[oj - 1];
      for (let nk = nj - 1; nk > ni; nk--) ns[nk - 1] = ns[nk] * dims[nk];
    }
    ni = nj++;
    oi = oj++;
  }
  // (the strides of the trailing length-1 axes: anything reasonable, as NumPy's)
  let last = ni >= 1 ? ns[ni - 1] : 1;
  if (f && ni >= 1) last *= dims[ni - 1];
  for (let nk = ni; nk < dims.length; nk++) ns[nk] = last;
  return ns;
}
// NumPy's checks on a reshape's exact dimensions, in its order (PyArray_Newshape and _fix_unknown_dimension): the
// same shape passes; the known dimensions' running product past intp is a mismatch, as is a size they don't make; a
// second unknown dimension is refused where it is met; then the new array's size limit. Only then is a dimension a
// double doesn't hold refused (shapeNums)
function reshapeCheck(shape: readonly number[], itemsize: number, dims: readonly bigint[]): number[] {
  if (dims.length === shape.length && dims.every((d, i) => d === BigInt(shape[i]))) return shape.slice();
  // (NumPy's _fix_unknown_dimension, on the exact values)
  let n = 1n;
  for (const d of shape) n *= BigInt(d);
  const mismatch = () => raise(T.ValueError, `cannot reshape array of size ${n} into shape ${npShapeStr(dims)}`);
  const out = dims.slice();
  let unknown = -1, known = 1n;
  for (let i = 0; i < dims.length; i++) {
    if (dims[i] < 0n) {
      if (unknown >= 0) raise(T.ValueError, "can only specify one unknown dimension");
      unknown = i;
    } else {
      known *= dims[i];
      if (known > INTP_MAX) mismatch();
    }
  }
  if (unknown >= 0) {
    if (known === 0n || n % known !== 0n) mismatch();
    out[unknown] = n / known;
  } else if (known !== n) mismatch();
  arrayTooBig(out, itemsize);
  return shapeNums(out);
}
// (checked: the shape is reshapeCheck's, its unknown dimension solved and its size matched exactly, so the size is not
// compared again here in doubles, which round past 2**53)
// asked: the dimensions as given, before the unknown one was solved; NumPy compares those with the array's, so an array
// reshaped with -1 into its own shape gets reshape's strides, not its own: np.empty(0).reshape(-1) has (8,), not its
// own (0,), and np.zeros((4, 3))[::2, :1].reshape(2, -1) has (48, 48), not (48, 8)
function reshapeNp(a: NDArray, shape: number[], order: string, copyMode: number, copyC: (x: NDArray) => NDArray = (x) => copy(x), checked = false, asked: bigint[] | null = null): NDArray {
  const f = order === "F";
  if (copyMode !== 1 && shape.length === a.ndim && shape.every((d, i) => d === a.shape[i]) && !asked?.some((d) => d < 0n))
    return viewOf(new NDArray(a.dt, a.data, a.shape.slice(), keepStrides(a.strides), a.offset, a.base ?? a), a);
  const n = a.size, dims = shape.slice();
  if (!checked) {
  let unknown = -1, known = 1;
  for (let i = 0; i < dims.length; i++) {
    if (dims[i] < 0) {
      if (unknown >= 0) raise(T.ValueError, "can only specify one unknown dimension");
      unknown = i;
    } else known *= dims[i];
  }
  const mismatch = () => raise(T.ValueError, `cannot reshape array of size ${n} into shape ${npShapeStr(shape)}`);
  if (unknown >= 0) {
    if (known === 0 || n % known !== 0) mismatch();
    dims[unknown] = n / known;
  } else if (known !== n) mismatch();
  }
  let src = a, strides: number[] | null = null;
  const copyIn = () => {
    if (copyMode === 2) raise(T.ValueError, "Unable to avoid creating a copy while reshaping.");
    // (a copy in the order asked for: Fortran order as the C copy of the transpose, transposed back)
    return f ? transpose(copyC(transpose(a, null)), null) : copyC(a);
  };
  if (copyMode === 1) src = copyIn();
  else if (n > 0 && !(f ? fContig(a) : cContig(a))) {
    strides = nocopyStrides(a, dims, f);
    if (strides === null) src = copyIn();
  }
  if (strides === null) {
    // (NumPy's _array_fill_strides: a dimension of size 0 isn't multiplied in, so np.empty(0).reshape((0, 2), order="F")
    // has strides (8, 8), not (8, 0))
    strides = new Array(dims.length);
    let s = 1;
    for (let i = 0; i < dims.length; i++) {
      const d = f ? i : dims.length - 1 - i;
      strides[d] = s;
      if (dims[d] !== 0) s *= dims[d];
    }
    keepExact(strides, dims, f, true);
  }
  return viewOf(new NDArray(src.dt, src.data, dims, strides, src.offset, src === a ? (a.base ?? a) : (src.base ?? null)), src);
}
function transpose(a: NDArray, axes: number[] | null): NDArray {
  const ax = axes ?? a.shape.map((_, i) => a.ndim - 1 - i);
  if (ax.length !== a.ndim) raise(T.ValueError, "axes don't match array");
  const norm = ax.map((x) => normAxis(x, a.ndim));
  if (new Set(norm).size !== norm.length) raise(T.ValueError, "repeated axis in transpose");
  const st = norm.map((i) => a.strides[i]), ex: bigint[] | undefined = (a.strides as any).exact;
  if (ex !== undefined) (st as any).exact = norm.map((i) => ex[i]);
  return viewOf(new NDArray(a.dt, a.data, norm.map((i) => a.shape[i]), st, a.offset, a.base ?? a), a);
}

// (einsum's repeated index, as NumPy's: axes i and j of equal length joined into one, last, of stride
// strides[i] + strides[j]; a view, read-only where the array is; exact strides kept past 2**53)
function diagView(a: NDArray, i: number, j: number): NDArray {
  const keep = a.shape.map((_, d) => d).filter((d) => d !== i && d !== j);
  const ex = exStrides(a);
  let st: number[];
  if (ex === null) st = keep.map((d) => a.strides[d]).concat([a.strides[i] + a.strides[j]]);
  else st = fromExact(keep.map((d) => ex[d]).concat([ex[i] + ex[j]]));
  return viewOf(new NDArray(a.dt, a.data, keep.map((d) => a.shape[d]).concat([a.shape[i]]), st, a.offset, a.base ?? a), a);
}

const memoryAt = new WeakMap<object, number>();
let nextMemory = 4096;
// (a's elements under another shape and other strides, in elements: np.lib.stride_tricks.as_strided. One that would reach
// past the ends of the memory that a's owner holds is refused, in bytes, as NumPy's check_bounds=True)
function stridedView(a: NDArray, shape: number[], strides: number[], holder: any): NDArray {
  let low = 0, high = 0;
  shape.forEach((n, d) => (strides[d] < 0 ? (low += (n - 1) * strides[d]) : (high += (n - 1) * strides[d])));
  if (shape.every((n) => n > 0)) {
    // (within the memory of the array that a is a view of, NumPy's check_bounds)
    const w = a.dt.itemsize, out = "Given shape and strides would access memory out of bounds. View ", root = a.base ?? a;
    const of = root.size && memoryKey(a) === memoryKey(root) ? root : a;
    // (an array without elements spans no byte)
    const at = (a.data.byteOffset ?? 0) + a.offset * w, [lo, hi] = of.size ? byteExtent(of) : [at, at];
    if (at + low * w < lo) raise(T.ValueError, `${out}starts ${lo - (at + low * w)} bytes before lowest address`);
    if (at + (high + 1) * w > hi) raise(T.ValueError, `${out}ends ${at + (high + 1) * w - hi} bytes after highest address`);
  }
  const v = viewOf(new NDArray(a.dt, a.data, shape, strides, a.offset), a);
  v.bufBase = holder;
  return v;
}
// (strings and objects, in a plain list)
const listed = (x: any): boolean => Array.isArray(x.data);
// (the memory an array lies in: its elements' list, or the buffer its bytes are in)
const memoryKey = (a: NDArray): object => (listed(a) ? (a.data as any) : a.data.buffer);

// ------------------------------------------------------------------ elementwise operations

type Bin = (x: number, y: number) => number;
type CBin = (ar: number, ai: number, br: number, bi: number) => [number, number];

// The NaN of an invalid operation, as x86-64 (and so NumPy there) makes it: the sign bit set. Read from memory each
// time: V8's compiled code makes a constant NaN, and that of x % 0, the positive one.
const INVALID_NAN = new Float64Array(new BigUint64Array([0xfff8000000000000n]).buffer);

// Python-semantics floor division and modulo for floats (as NumPy's npy_divmod).  (Two functions, not one that gives
// a pair: V8 makes a NaN stored in a new array the positive one, now and then.)
function ffloordiv(a: number, b: number): number {
  if (a !== a) return a;
  if (b !== b) return b;
  if (b === 0) return a === 0 ? INVALID_NAN[0] : a / b;
  if (a === Infinity || a === -Infinity) return INVALID_NAN[0];
  const mod = a % b;
  let div = (a - mod) / b;
  if (mod !== 0 && b < 0 !== mod < 0) div -= 1;
  if (div !== 0) {
    const floordiv = Math.floor(div);
    return div - floordiv > 0.5 ? floordiv + 1 : floordiv;
  }
  const q = a / b; // (its sign: copysign(0, a / b), -0.0 included)
  return q < 0 || Object.is(q, -0) ? -0 : 0;
}
function fremainder(a: number, b: number): number {
  // (of two NaNs, a negative one gives way, as in NumPy's; signBit raises where the engine loses their signs)
  if (a !== a) return b !== b && NAN_SIGN_KEPT && signBit(a) ? b : a;
  if (b !== b) return b;
  if (b === 0 || a === Infinity || a === -Infinity) return INVALID_NAN[0];
  const mod = a % b;
  if (mod === 0) return b < 0 ? -0 : 0;
  return b < 0 !== mod < 0 ? mod + b : mod;
}

// (complex maximum/minimum (skip: fmax/fmin), as NumPy's loops: ordered by the real part, then the imaginary part; a
// NaN in either part of either operand propagates (the first operand's when both are), or is passed over (fmax/fmin);
// on equality the first operand, so a reduction keeps its accumulator)
function cmaxmin(isMax: boolean, skip: boolean): CBin {
  return (ar, ai, br, bi) => {
    const an = ar !== ar || ai !== ai, bn = br !== br || bi !== bi;
    if (an || bn) return skip ? (bn ? [ar, ai] : [br, bi]) : an ? [ar, ai] : [br, bi];
    const bBetter = isMax ? br > ar || (br === ar && bi > ai) : br < ar || (br === ar && bi < ai);
    return bBetter ? [br, bi] : [ar, ai];
  };
}
// (of integers a double holds; lcm32: the product modulo 2**32, as C's of 32 bits, exact where the double isn't)
const igcd: Bin = (a, b) => {
  while (b !== 0) [a, b] = [b, a % b];
  return Math.abs(a);
};
const ilcm: Bin = (x, y) => (x === 0 || y === 0 ? 0 : Math.abs((x / igcd(x, y)) * y));
const lcm32: Bin = (x, y) => (x === 0 || y === 0 ? 0 : Math.imul(Math.abs(x) / igcd(x, y), Math.abs(y)));
const BIN: Record<string, { f: Bin; c?: CBin; out?: "bool" | "float"; int?: Bin; noBool?: boolean }> = Obj.table({
  add: { f: (x, y) => x + y, c: (a, b, c, d) => [a + c, b + d] },
  subtract: { f: (x, y) => x - y, c: (a, b, c, d) => [a - c, b - d], noBool: true },
  multiply: { f: (x, y) => x * y, c: (a, b, c, d) => [a * c - b * d, a * d + b * c] },
  true_divide: { f: (x, y) => x / y, out: "float", c: cdiv },
  floor_divide: { f: (x, y) => ffloordiv(x, y), int: (x, y) => (y === 0 ? 0 : Math.floor(x / y)) },
  remainder: { f: (x, y) => fremainder(x, y), int: (x, y) => (y === 0 ? 0 : x - Math.floor(x / y) * y) },
  // (C's fmod: the dividend's sign; an integer by zero is 0. Of two NaNs the first)
  fmod: { f: (x, y) => (x !== x ? x : y !== y ? y : y === 0 || x === Infinity || x === -Infinity ? INVALID_NAN[0] : x % y), int: (x, y) => (y === 0 ? 0 : x % y + 0) },
  gcd: { f: igcd },
  lcm: { f: ilcm },
  power: { f: glibcPow, c: cpow, int: ipow },
  // (maximum and minimum give the NaN operand itself, its sign kept, the first's if both are NaN, as NumPy's loops)
  maximum: { f: (x, y) => (x !== x ? x : y !== y ? y : Math.max(x, y)), c: cmaxmin(true, false) },
  minimum: { f: (x, y) => (x !== x ? x : y !== y ? y : Math.min(x, y)), c: cmaxmin(false, false) },
  fmax: { f: (x, y) => (x !== x ? y : y !== y ? x : Math.max(x, y)), c: cmaxmin(true, true) },
  fmin: { f: (x, y) => (x !== x ? y : y !== y ? x : Math.min(x, y)), c: cmaxmin(false, true) },
  arctan2: { f: CR.atan2, out: "float" },
  hypot: { f: glibcHypot, out: "float" },
  copysign: { f: (x, y) => withSign(x, signBit(y)), out: "float" },
  logaddexp: { f: (x, y) => { const m = Math.max(x, y); return x === y ? m + Math.LN2 : m + glibcLog1p(glibcExp(-Math.abs(x - y))); }, out: "float" },
  logaddexp2: { f: (x, y) => { const m = Math.max(x, y); return x === y ? m + 1 : m + Math.LOG2E * glibcLog1p(glibcExp2(-Math.abs(x - y))); }, out: "float" },
  equal: { f: (x, y) => +(x === y), out: "bool", c: (a, b, c, d) => [+(a === c && b === d), 0] },
  not_equal: { f: (x, y) => +(x !== y), out: "bool", c: (a, b, c, d) => [+(a !== c || b !== d), 0] },
  less: { f: (x, y) => +(x < y), out: "bool" },
  less_equal: { f: (x, y) => +(x <= y), out: "bool" },
  greater: { f: (x, y) => +(x > y), out: "bool" },
  greater_equal: { f: (x, y) => +(x >= y), out: "bool" },
  logical_and: { f: (x, y) => +(x !== 0 && y !== 0), out: "bool", c: (a, b, c, d) => [+((a !== 0 || b !== 0) && (c !== 0 || d !== 0)), 0] },
  logical_or: { f: (x, y) => +(x !== 0 || y !== 0), out: "bool", c: (a, b, c, d) => [+((a !== 0 || b !== 0) || (c !== 0 || d !== 0)), 0] },
  logical_xor: { f: (x, y) => +((x !== 0) !== (y !== 0)), out: "bool", c: (a, b, c, d) => [+((a !== 0 || b !== 0) !== (c !== 0 || d !== 0)), 0] },
  bitwise_and: { f: (x, y) => Number(BigInt.asIntN(64, BigInt(x) & BigInt(y))) },
  bitwise_or: { f: (x, y) => Number(BigInt.asIntN(64, BigInt(x) | BigInt(y))) },
  bitwise_xor: { f: (x, y) => Number(BigInt.asIntN(64, BigInt(x) ^ BigInt(y))) },
  left_shift: { f: (x, y) => x * 2 ** y },
  right_shift: { f: (x, y) => Math.floor(x / 2 ** y) },
});
// (a + b i) / (c + d i) as NumPy's complex divide loop (umath/loops.c.src)
// and npy_cpow's cdiv: Smith's algorithm, multiplying by the reciprocal of
// the denominator (scl), not dividing by it, which rounds differently (an
// ulp in about 43% of results); a zero divisor gives a / |c|, b / |d|
function cdiv(a: number, b: number, c: number, d: number): [number, number] {
  const ac = Math.abs(c), ad = Math.abs(d);
  if (ac >= ad) {
    if (ac === 0 && ad === 0) return [a / ac, b / ad];
    const rat = d / c, scl = 1 / (c + d * rat);
    return [(a + b * rat) * scl, (b - a * rat) * scl];
  }
  const rat = c / d, scl = 1 / (d + c * rat);
  return [(a * rat + b) * scl, (b * rat - a) * scl];
}
// NumPy 2.5.1, BSD-3-Clause (see NOTICE.md): umath/ufunc_object.c,
// multiarray/nditer_{constr,api}.c and umath/loops_arithm_fp.dispatch.c.src.
// Model the strides seen by the loop. Explicit out= is still written
// after computation, including for overlapping views.
type ComplexLoop = {
  spacing?: boolean;
  target?: NDArray | null; where?: NDArray | null; scalar?: boolean; ufunc?: boolean;
  order?: string; sources?: NDArray[] | null;
};
// Zero-dimensional arithmetic results represent NumPy scalars here.
// Array conversion materializes a new array, scalar methods preserve origin.
const computed64 = new WeakSet<NDArray>();
const scalar64 = (x: any) => !(x instanceof NDArray) || computed64.has(x);
// (every dtype's 0-d arithmetic result, made by an operator, a ufunc (binary's callers for Python, unary) or a ufunc's
// where, none of them into an out or target: a NumPy scalar in NumPy, never an array np.array(copy=None), np.asarray
// or astype(copy=False) returns itself; computed64 above keeps complex64's own loop semantics and is not widened)
const computed0d = new WeakSet<NDArray>();
const isComputed = (a: any): boolean => a instanceof NDArray && (computed64.has(a) || computed0d.has(a));
const markComputed = (r: any, x: any, y: any = undefined, target: any = undefined): any => {
  if (r instanceof NDArray && r.ndim === 0 && r !== x && r !== y && r !== target) computed0d.add(r);
  return r;
};
function scalarMethod(a: NDArray, r: NDArray) {
  if (!r.ndim && r.dt === D.complex64 && computed64.has(a)) computed64.add(r);
  if (!r.ndim && computed0d.has(a)) computed0d.add(r);
  return r;
}

function complexAxes(shape: number[], strides: number[][], order?: string) {
  const o = typeof order === "string" ? order.toUpperCase() : "K";
  if (o === "K") return iterAxisOrder(shape.length, strides);
  const axes = shape.map((_, d) => d);
  if (o === "F" || (o === "A" && strides.every(st => {
    let step = 1;
    return st.every((s, d) => {
      // A scalar or broadcast axis occupies one element of this input.
      if (s === 0 || shape[d] === 1) return true;
      const ok = s === step;
      step *= shape[d];
      return ok;
    });
  }))) return axes;
  return axes.reverse();
}

// Write a new result in iterator order. Permute the loop metadata,
// so the kernel can keep writing consecutive elements without a second buffer.
function complexLayout(out: NDArray, strides: number[][], call: ComplexLoop) {
  const shape = out.shape;
  if (out.ndim < 2 || !out.size || call.target) return [shape, ...strides];
  const sources = call.sources;
  const layout = sources?.every(a => a instanceof NDArray && a.ndim <= shape.length &&
    a.shape.every((n, i) => n === 1 || n === shape[i + shape.length - a.ndim]))
    ? sources.map(a => bstrides(a, shape)) : strides;
  const mask = call.where;
  const withMask = mask && mask.ndim <= shape.length &&
    mask.shape.every((n, i) => n === 1 || n === shape[i + shape.length - mask.ndim]);
  const axes = complexAxes(shape, withMask ? [...layout, bstrides(mask, shape)] : layout, call.order);
  let step = 1;
  for (const d of axes) {
    out.strides[d] = step;
    step *= shape[d];
  }
  axes.reverse();
  return [shape, ...strides].map(st => axes.map(d => st[d]));
}

function simdComplex(dt: DType, src: number[], dst: number): boolean {
  // AVX2 loadable_stride_f32 divides the byte stride by sizeof(float)
  // (unsigned) and checks INT_MAX / 8. Negative loads fail that check.
  // Stores have no such bound. Square needs a contiguous load or store.
  if (dt === D.complex64 && src.some(s => s < 0 || 2 * s > 0x7fffffff / 8)) return false;
  return src.length === 2 ? dst !== 0 : src[0] === 1 || dst === 1;
}

// COPY_IF_OVERLAP can avoid a copy for interleaved slices and a safe
// forward traversal. The SIMD kernel still rejects overlapping byte spans
// unless both pointers and steps agree. "shift" is a safe forward traversal
// that shares elements: the trivial loop runs it in place, but the masked
// iterator (where=) copies the output, as for "copy".
function complexOverlap(a: NDArray, b: NDArray): "same" | "copy" | "span" | "shift" | null {
  if (a.data.buffer !== b.data.buffer || !a.size || !b.size) return null;
  const start = (x: NDArray) => x.data.byteOffset + x.offset * x.dt.itemsize;
  if (start(a) === start(b) && a.dt === b.dt && a.ndim === b.ndim &&
      a.shape.every((n, i) => n === b.shape[i] && a.strides[i] === b.strides[i])) return "same";
  function bounds(x: NDArray) {
    let lo = start(x), hi = lo + x.dt.itemsize - 1;
    for (let i = 0; i < x.ndim; i++) {
      if (x.shape[i] <= 1) continue;
      const step = x.strides[i] * x.dt.itemsize, span = step * (x.shape[i] - 1);
      lo += Math.min(span, 0);
      hi += Math.max(span, 0);
    }
    return [lo, hi];
  }
  const [al, ah] = bounds(a), [bl, bh] = bounds(b);
  if (al > bh || bl > ah) return null;
  if (a.ndim === 1 && b.ndim === 1 && a.dt === b.dt && a.size === b.size) {
    const x = a.strides[0], y = b.strides[0];
    if (x && y) {
      // Test the intersection of the two finite progressions, without
      // allocating indices. Stop at the first shared element.
      const step = Math.abs(x) * a.dt.itemsize, other = Math.abs(y) * b.dt.itemsize;
      let shared = false;
      for (let p = al; p <= Math.min(ah, bh) && !shared; p += step)
        shared = p >= bl && (p - bl) % other === 0;
      if (x >= y && y > 0 && al >= bl) return shared ? "shift" : "span";
      return shared ? "copy" : "span";
    }
  }
  return "copy";
}

function fusedComplex(dt: DType, inputs: NDArray[], call: ComplexLoop): boolean | Uint8Array {
  if (call.scalar) return false;
  if (call.sources?.every(a => a instanceof NDArray)) inputs = call.sources;
  const out = call.target ?? null;
  const ops = out ? [...inputs, out] : inputs;
  const mask = call.where ?? null;
  // Leave incompatible out/mask shapes to the existing store and where checks.
  const shape = broadcastShapes(...inputs.map(a => a.shape));
  for (const extra of [out, mask]) if (extra) {
    while (shape.length < extra.ndim) shape.unshift(1);
    for (let i = 0; i < extra.ndim; i++) {
      const j = i + shape.length - extra.ndim, n = extra.shape[i];
      if (shape[j] === 1) shape[j] = n;
      else if (n !== 1 && n !== shape[j]) return false;
    }
  }
  if (shape.includes(0)) return false;
  const cast = ops.map(a => a.dt !== dt || isUnaligned(a));
  const overlap = out ? inputs.map(a => complexOverlap(a, out)) : [];
  // A where= mask always takes the iterator, whose COPY_IF_OVERLAP copies
  // an output sharing an element with an input, even a safe forward shift.
  const copy = overlap.includes("copy") || (mask !== null && overlap.includes("shift"));
  // Without shared elements no copy is made, and the masked loop calls the
  // kernel once per run of selected elements; each call checks only its own
  // elements' byte extents (see maskedRuns).
  const runs = !copy && mask !== null && overlap.includes("span");
  if (!copy && (overlap.includes("shift") || (overlap.includes("span") && !runs))) return false;
  if (runs && shape.length !== 1) return false;
  // try_trivial_single_output_loop preserves actual 1-D strides, even
  // for length one. A scalar input has stride zero, a fresh output one.
  // Aliased outputs go through the iterator, which zeroes singleton strides.
  const requested = typeof call.order === "string" ? call.order.toUpperCase() : "K";
  let order = requested === "C" ? F_C : requested === "F" ? F_F : 0;
  if (!overlap.some(Boolean) && !mask && (!out || !cast[inputs.length]) &&
      ops.every((a, i) => {
        if (a.ndim === 0 && i < inputs.length) return true;
        if (a.ndim !== shape.length || a.shape.some((n, d) => n !== shape[d])) return false;
        if (cast[i] && (a.ndim !== 1 || a.size > NPY_BUFSIZE)) return false;
        if (a.ndim === 1) return i < inputs.length || a.strides[0] >= 0;
        const flags = (a.isC() ? F_C : 0) | (fContig(a) ? F_F : 0);
        if (!flags || (order && order !== flags)) return false;
        order = flags;
        return true;
      })) {
    const steps = inputs.map((a, i) => a.ndim === 0 ? 0 : a.ndim === 1 && !cast[i] ? a.strides[0] : 1);
    return simdComplex(dt, steps, out?.ndim === 1 ? out.strides[0] : 1);
  }

  const strides = ops.map((a, i) => {
    // check_for_trivial_loop already cast small vectors and scalars.
    if (i < inputs.length && cast[i] && a.ndim <= 1 && a.size <= NPY_BUFSIZE && !mask) {
      cast[i] = false;
      return shape.map((_, d) => d === shape.length - 1 && a.size > 1 ? 1 : 0);
    }
    return bstrides(a, shape);
  });
  if (!out) {
    strides.push(shape.map(() => 0));
    cast.push(false);
  }
  if (mask) {
    strides.push(bstrides(mask, shape));
    cast.push(false);
  }
  const axes = complexAxes(shape, strides, call.order)
    .filter(d => shape[d] !== 1);
  if (!axes.length) return false;
  // Allocate in K order, or flip an axis if all nonzero strides are
  // backwards. Merge adjacent dimensions when every operand permits it.
  const dims: { size: number; steps: number[] }[] = [];
  let size = 1;
  for (const d of axes) {
    const steps = strides.map(st => st[d]);
    const flip = out && steps.every(s => s <= 0);
    if (!out || copy) steps[inputs.length] = size;
    if (flip) for (let i = 0; i < steps.length; i++) steps[i] = -steps[i];
    const prev = dims[dims.length - 1];
    if (prev && steps.every((s, i) => s === prev.size * prev.steps[i])) prev.size *= shape[d];
    else dims.push({ size: shape[d], steps });
    size *= shape[d];
  }

  // npyiter_find_buffering_setup, non-reducing GROWINNER case. Minimize
  // (1 + number of copies) per element, preferring the larger loop on
  // ties. A buffered operand is contiguous, even if read backwards.
  const inner = dims[0].steps;
  const buffered = cast.slice();
  let cost = 1 + cast.filter(Boolean).length, bestCost = cost;
  let span = dims[0].size, bestSize = span;
  const steps = inner.map((s, i) => cast[i] && s !== 0 ? 1 : s);
  for (let j = 1; j < dims.length; j++) {
    if (span >= NPY_BUFSIZE && cost > 1) break;
    const dim = dims[j];
    for (let i = 0; i < inner.length; i++) {
      if (!buffered[i] && inner[i] * span !== dim.steps[i]) {
        buffered[i] = true;
        cost++;
      }
    }
    span *= dim.size;
    if (cost * bestSize <= bestCost * Math.min(span, NPY_BUFSIZE)) {
      bestSize = span;
      bestCost = cost;
      for (let i = 0; i < steps.length; i++) if (buffered[i]) steps[i] = 1;
    }
  }
  const fused = simdComplex(dt, steps.slice(0, inputs.length), steps[inputs.length]);
  return fused && runs ? maskedRuns(inputs, overlap, out!, mask!, shape[0]) : fused;
}

// generic_masked_strided_loop: one kernel call per run of selected lanes.
// A run is fused when no "span" input's elements in it reach into the
// output's elements in it (byte extents, first to last element).
function maskedRuns(inputs: NDArray[], overlap: (string | null)[], out: NDArray, mask: NDArray, n: number): Uint8Array {
  const ms = bstrides(mask, [n])[0], md = mask.data, mo = mask.offset;
  const at = (x: NDArray, k: number) => x.data.byteOffset + (x.offset + k * x.strides[0]) * x.dt.itemsize;
  const extent = (x: NDArray, k: number, e: number) => {
    const p = at(x, k), q = at(x, e);
    return [Math.min(p, q), Math.max(p, q) + x.dt.itemsize - 1];
  };
  admitWork(n, "complex masked runs");
  const lanes = new Uint8Array(n);
  for (let k = 0; k < n;) {
    if (!md[mo + k * ms]) {
      k++;
      continue;
    }
    let e = k;
    while (e + 1 < n && md[mo + (e + 1) * ms]) e++;
    const [ol, oh] = extent(out, k, e);
    if (inputs.every((x, i) => {
      if (overlap[i] !== "span") return true;
      const [xl, xh] = extent(x, k, e);
      return xh < ol || oh < xl;
    })) lanes.fill(1, k, e + 1);
    k = e + 1;
  }
  return lanes;
}

// NumPy's cmul: the product as written, no fused multiply-add
const cmul = (ar: number, ai: number, br: number, bi: number): [number, number] => [ar * br - ai * bi, ar * bi + ai * br];
// The same in float32, each operation rounded to it, as NumPy's complex64 scalar math computes them (its scalar
// division calls the CFLOAT divide loop, its product and integer powers nc_prod and nc_pow in float): the
// double-precision formula rounded once to complex64 differed in the last bits (0.5 / np.complex64(3+2j) is
// 0.11538461-0.07692307j in NumPy; once rounded it was 0.11538462-0.07692308j; f32 is Math.fround, below)
function cdiv32(a: number, b: number, c: number, d: number): [number, number] {
  const ac = Math.abs(c), ad = Math.abs(d);
  if (ac >= ad) {
    if (ac === 0 && ad === 0) return [f32(a / ac), f32(b / ad)];
    const rat = f32(d / c), scl = f32(1 / f32(c + f32(d * rat)));
    return [f32(f32(a + f32(b * rat)) * scl), f32(f32(b - f32(a * rat)) * scl)];
  }
  const rat = f32(c / d), scl = f32(1 / f32(d + f32(c * rat)));
  return [f32(f32(f32(a * rat) + b) * scl), f32(f32(f32(b * rat) - a) * scl)];
}
const cmul32 = (ar: number, ai: number, br: number, bi: number): [number, number] =>
  [f32(f32(ar * br) - f32(ai * bi)), f32(f32(ar * bi) + f32(ai * br))];
// x + y rounded once to float, for x the exact product of two floats (48 bits, exact in double) and y a float: the
// sum in double (s + e exactly, TwoSum) is rounded to float correctly where s lies exactly halfway between two
// floats and e, the part a double could not hold, decides the side (elsewhere rounding s is rounding s + e)
function fusedSum32(x: number, y: number): number {
  const [s, e] = twoSum(x, y);
  const fs = f32(s);
  if (e === 0 || !Number.isFinite(s) || fs === s) return fs;
  const r = s - fs, g = fs + 2 * r;
  if (f32(g) !== g) return fs;
  return (e > 0) === (r > 0) ? g : fs;
}
// complex64 products as NumPy 2.5.1's multiply loop computes them on x86-64 with FMA (its ufunc, np.multiply of two
// scalars included; the operator is cmul32): each part one fused multiply-add of the first product onto the second,
// rounded to float, re = fma(ar, br, -(ai bi)), im = fma(ar, bi, ai br). Bit for bit NumPy's on 200,000 random
// products with parts from 1e-25 to 1e25; np.multiply(np.complex64(1e20+1e20j), same) is -inf+inf j (1e40 - inf).
const cmulFused32 = (ar: number, ai: number, br: number, bi: number): [number, number] =>
  [fusedSum32(ar * br, -f32(ai * bi)), fusedSum32(ar * bi, f32(ai * br))];
// a b + c d as NumPy's fused complex128 loop, fma(a, b, c d), but 0 where the two products cancel exactly: NumPy
// leaves the rounding error of c d there (np.array([0.1+0.1j]) squared has real part -8.3e-19; design/python-deviations.md)
function fusedSum(a: number, b: number, c: number, d: number): number {
  const p = a * b, q = c * d;
  return p !== 0 && p === -q && fma64(a, b, -p) === -fma64(c, d, -q) ? 0 : fma64(a, b, q);
}
// One kernel for multiply and square, including the array ** 2 shortcut.
// In a masked, interleaved view the choice can differ from run to run.
function complexMultiplyKernel(dt: DType, inputs: NDArray[], call: ComplexLoop): CBin {
  const fused = fusedComplex(dt, inputs, call);
  const plain = dt === D.complex64 ? cmul32 : cmul;
  const simd: CBin = dt === D.complex64 ? cmulFused32
    : (ar, ai, br, bi) => [fusedSum(ar, br, -ai, bi), fusedSum(ar, bi, ai, br)];
  // The 1-D loop visits every lane in logical order, including those
  // subsequently discarded by where=. Keep the cursor local to this call.
  let lane = 0;
  const mul: CBin = typeof fused === "boolean" ? (fused ? simd : plain)
    : (ar, ai, br, bi) => (fused[lane++] ? simd : plain)(ar, ai, br, bi);
  return dt === D.complex128 ? mul : (ar, ai, br, bi) => mul(f32(ar), f32(ai), f32(br), f32(bi));
}
// a ** b as NumPy's npy_cpow (npymath/npy_math_complex.c.src): 0 ** b is 0
// for b with a positive real part, else NaN; an integer exponent below 100
// in magnitude by its unrolled 1, 2 and 3 (which keep infinities and signed
// zeros: no product with 1 + 0j), else binary powering from 1 with cmul,
// and Smith's cdiv for a negative one
function cpow(a: number, b: number, c: number, d: number, mul = cmul, div = cdiv, single = false): [number, number] {
  if (c === 0 && d === 0) return [1, 0];
  if (a === 0 && b === 0) return c > 0 ? [0, 0] : [NaN, NaN];
  if (d === 0 && Number.isInteger(c) && c > -100 && c < 100) {
    if (c === 1) return [a, b];
    if (c === 2) return mul(a, b, a, b);
    if (c === 3) {
      const [sr, si] = mul(a, b, a, b);
      return mul(a, b, sr, si);
    }
    let n = Math.abs(c), mask = 1, rr = 1, ri = 0, pr = a, pi = b;
    for (;;) {
      if (n & mask) [rr, ri] = mul(rr, ri, pr, pi);
      mask <<= 1;
      if (n < mask) break;
      [pr, pi] = mul(pr, pi, pr, pi);
    }
    return c < 0 ? div(1, 0, rr, ri) : [rr, ri];
  }
  return cpowGeneral(a, b, c, d, single);
}
// (a + ib) ** (c + id) for an exponent other than an integer below 100 in magnitude, a base not 0, as C11 G.6.4.1
// notes cpow may be computed: cexp(w * clog z), w = c + id, in up to three evaluations:
// - the fast one, in double whatever the dtype, for a finite base and an exponent whose parts are below 2^100
//   (complex64) or 2^960 (complex128): log|z| (clogRealPart near the unit circle, where the plain formula would
//   cancel; log(a^2 + b^2) / 2 elsewhere for complex128), arg z = atan2(b, a), the products c log|z| - d arg z and
//   c arg z + d log|z| error-free (x = xh + xl, y = yh + yl), then e^xh (cos yh + i sin yh) with xl and yl as
//   first-order corrections, rounded once to float for complex64. Taken where xh keeps the result finite and nonzero
//   or nearly (complex64: -110 < xh < 95, float's range being e^-103.3 .. e^88.7; complex128: -708 < xh < 709) and
//   |yh| < 2^40. Its error is a few double roundings plus log z's (an ulp of log|z| and of arg z, times |w|): for
//   complex64 the correctly rounded float but within about |w log z| 2^-29 of a float ulp of a midpoint (every row of
//   a 14,928-row grid; NumPy 2.5.1 rounds w log z to float, 1.1e6 ulps at most there: np.complex64(1+1j) ** 100,
//   exactly -2^50, is -1.1259011e+15-1.655428e+09j in NumPy, -1.1258999e+15+3.4470742j here);
// - complex128's accurate one, where a part's error bound in ulps, |w| |log z| / |cos y| (or / |sin y|), passes
//   2^14 (a part small beside the other, its relative error amplified): cpowAccurate, from log z in double-double;
// - the first evaluation (cpowFirst), the formula as written in the result's precision, for everything else: clog z
//   = log|z| + i arg z (C11 G.6.3.2: an infinite part makes log|z| +inf, a NaN part with no infinite one NaN; arg z
//   is atan2(b, a), correctly rounded, whose C special values give G.6.3.2's imaginary parts); log|z| for complex64
//   the correctly rounded float, for complex128 clogRealPart's double where |z|^2 is in [1/2, 2] and log(hypot(a,
//   b)) elsewhere; each part rounded to float for complex64; the product by C11 G.5.1's multiplication, each
//   operation rounded likewise, so that a complex64 product past float's range is infinite (and inf - inf NaN); then
//   cexp, G.6.3.1's special values for a non-finite product. It gives every result that is NaN or infinite or zero
//   by far, and any whose angle is too large to mean anything: their classes and signs. Where that angle is past
//   double precision, its bits (and so the signs) follow log|z|'s last bit: on 2,000 random bases with |z| in
//   [0.05, 20] and six exponents of parts 1e38 and 1.7e38, NumPy 2.5.1's signs were this log|z|'s on 97% (the
//   correctly rounded log|z|'s on 83%, log(hypot)'s alone on 93%).
// Where the fast or accurate result's part rounds to zero it is the first evaluation's part instead (a zero's sign,
// or, where the exact part is 0 or far below the other, NumPy's tiny nonzero rounding residue: (0.5+0.5j) ** 100.0
// in complex64 is -2^-50 exactly, NumPy's imaginary part -1.3e-21), so that the result's class is NumPy's. On the
// real axis (b = +-0) arg z is the double nearest 0 or +-pi (a half-integer power of a negative real is tiny, not 0,
// in its real part, as in NumPy's).
function cpowGeneral(a: number, b: number, c: number, d: number, single: boolean): [number, number] {
  const lim = single ? 2 ** 100 : 2 ** 960;
  if (!(Number.isFinite(a) && Number.isFinite(b) && Math.abs(c) < lim && Math.abs(d) < lim)) return cpowFirst(a, b, c, d, single);
  let lr: number;
  if (single) lr = clogRealPart(a, b, true);
  else {
    const s = a * a + b * b;
    lr = s > 2 ** -1000 && s < 2 ** 1000 && (s < 0.5 || s > 2) ? glibcLog(s) / 2 : clogRealPart(a, b, false);
  }
  const li = FD.atan2(b, a);
  const [ph, pl] = twoProd(c, lr), [qh, ql] = twoProd(d, li), [uh, ul] = twoProd(c, li), [vh, vl] = twoProd(d, lr);
  const [xh, xe] = twoSum(ph, -qh), [yh, ye] = twoSum(uh, vh);
  const xl = xe + (pl - ql), yl = ye + (ul + vl);
  if (!(xh > (single ? -110 : -760) && xh < (single ? 95 : 760) && Math.abs(yh) < 2 ** 40)) return cpowFirst(a, b, c, d, single);
  // (complex128 past e^+-700: e^x = 2^k e^t, t = x - k log 2 in [-0.35, 0.35], k log 2 subtracted in two pieces
  // (k LN2_HI exact, its rounding error kept by TwoSum and moved to xl), and the result scaled by 2^k last, in two
  // exact factors, so that neither e^x's overflow nor its underflow is an intermediate one: |z| near the largest
  // double has log|z| up to 710.1, and (1.7e308+1.7e308j) ** (1+1j) is about 7.2e307+8.3e307j)
  let k = 0, t = xh, tl = xl;
  if (xh > 700 || xh < -700) {
    k = Math.round(xh / Math.LN2);
    const [th, te] = twoSum(xh, -k * LN2_HI);
    t = th;
    tl = xl + (te - k * LN2_LO);
  }
  const e = glibcExp(t), co = FD.cos(yh), si = FD.sin(yh);
  // (complex128: a part whose error bound in ulps, |w| |log z| / |cos y| or / |sin y|, passes 2^14 is recomputed
  // from log z in double-double; 2^14, not lower, keeps the cost within 1.3x the plain formula's on bench/cpow)
  if (!single && (Math.abs(c) + Math.abs(d)) * (Math.abs(lr) + Math.abs(li)) > 2 ** 14 * Math.min(Math.abs(co), Math.abs(si))) {
    return cpowAccurate(a, b, c, d);
  }
  let re = e * (co + (tl * co - yl * si)), im = e * (si + (tl * si + yl * co));
  if (k !== 0) {
    const s1 = 2 ** (k - (k >> 1)), s2 = 2 ** (k >> 1);
    re = re * s1 * s2;
    im = im * s1 * s2;
  }
  if (single) {
    re = f32(re);
    im = f32(im);
  }
  if (re === 0 || im === 0) {
    const [fr, fi] = cpowFirst(a, b, c, d, single);
    if (re === 0 && Number.isFinite(fr)) re = fr;
    if (im === 0 && Number.isFinite(fi)) im = fi;
  }
  return [re, im];
}
// complex128's accurate evaluation (above): log z in double-double (clogDD), the products error-free, e^x = 2^k
// (1 + expm1(t)) in double-double, cos and sin of y = yh + yl to first order in yl.
function cpowAccurate(a: number, b: number, c: number, d: number): [number, number] {
  const [lh, ll, ah, al] = clogDD(a, b);
  const [xh, xl] = distill([...twoProd(c, lh), c * ll, ...twoProd(-d, ah), -d * al]);
  const [yh, yl] = distill([...twoProd(c, ah), c * al, ...twoProd(d, lh), d * ll]);
  const k = Math.round(xh / Math.LN2);
  const [th, tl] = twoSum(xh - k * LN2_HI, xl - k * LN2_LO);
  const [mh, ml] = expm1DD(th, tl);
  const [eh, el] = twoSum(1, mh);
  const e1 = el + ml, s1 = 2 ** (k - (k >> 1)), s2 = 2 ** (k >> 1);
  const times = (v: number) => {
    const [p, q] = twoProd(eh, v);
    return (p + (q + e1 * v)) * s1 * s2;
  };
  const co = CR.cos(yh), si = CR.sin(yh);
  let re = times(co - yl * si), im = times(si + yl * co);
  if (re === 0 || im === 0) {
    const [fr, fi] = cpowFirst(a, b, c, d, false);
    if (re === 0 && Number.isFinite(fr)) re = fr;
    if (im === 0 && Number.isFinite(fi)) im = fi;
  }
  return [re, im];
}
// In single precision the sine and cosine used by complex logspace
// round before multiplication by exp(x). For the smaller component use
// a degree-7 sine on [-pi/4, pi/4] (relative minimax with slope 1 at
// zero, by Remez exchange). Rounding the double sine instead can change
// the float, e.g. the real part of 10 ** complex64(1j).
function spacingExp32(x: number, y: number): [number, number] {
  const e = f32(glibcExp(x));
  if (!Number.isFinite(e)) return cexpFinite32(x, y);
  const c = CR.cos(y), s = CR.sin(y);
  const small = Math.abs(s) < Math.abs(c);
  const t = small ? CR.atan2(s, Math.abs(c)) : CR.atan2(c, Math.abs(s));
  const z = t * t;
  const v = f32(t + t * z * (-0.16666654609548912 + z * (0.008332160761874341 - z * 0.0001951528319366775)));
  return small ? [e * f32(c), e * v] : [e * v, e * f32(s)];
}

// The first evaluation (above): the formula as written in the result's precision, its special values C11's.
function cpowFirst(a: number, b: number, c: number, d: number, single: boolean, spacing = false): [number, number] {
  const r = single ? f32 : (v: number) => v;
  const isInf = (v: number) => v === Infinity || v === -Infinity;
  let lr = isInf(a) || isInf(b) ? Infinity : NaN;
  if (Number.isFinite(a) && Number.isFinite(b)) {
    const s = a * a + b * b;
    const h = single || (s >= 0.5 && s <= 2) ? 0 : CR.hypot(a, b);
    // (complex128: hypot overflows past the largest double, |z| up to its sqrt(2) times, and is subnormal, so
    // short of precision, below 2^-1022; clogRealPart scales the parts instead)
    lr = h === 0 || h === Infinity || h < 2 ** -1022 ? clogRealPart(a, b, single) : glibcLog(h);
  }
  const [pr, pi] = cmulAnnexG(c, d, r(lr), r(CR.atan2(b, a)), r);
  if (!Number.isFinite(pr) || !Number.isFinite(pi)) {
    const [x, y] = cexpNonFinite(pr, pi);
    return [r(x), r(y)];
  }
  if (spacing && single) return spacingExp32(pr, pi);
  // Round the trigonometric factors before scaling the complex128
  // samples, e.g. sin(log(3) / 2) for the middle power of an array base.
  if (spacing && pr <= 709) {
    const e = glibcExp(pr);
    return [e * CR.cos(pi), e * CR.sin(pi)];
  }
  return single ? cexpFinite32(pr, pi) : cexp(pr, pi);
}

// ---- double-double pieces for cpowAccurate (a value h + l, |l| <= ulp(h); about 2^-104 relative)
const fastTwoSum = (p: number, q: number): [number, number] => {
  const s = p + q;
  return [s, q - (s - p)];
};
// (h + l)(u + v), and (h + l) / n for a small integer n
function ddMul(h: number, l: number, u: number, v: number): [number, number] {
  const [p, e] = twoProd(h, u);
  return fastTwoSum(p, e + (h * v + l * u));
}
function ddDivInt(h: number, l: number, n: number): [number, number] {
  const q = h / n, [p, e] = twoProd(q, n);
  return fastTwoSum(q, (h - p - e + l) / n);
}
// expm1(h + l) for |h + l| <= 0.36: its Taylor series t + t^2/2! + ... to t^24/24! (the next term below 2^-110
// relative), in Horner's form t (1 + t/2 (1 + t/3 (...))), in double-double
function expm1DD(h: number, l: number): [number, number] {
  let qh = 1, ql = 0;
  for (let n = 24; n >= 2; n--) {
    [qh, ql] = ddDivInt(...ddMul(h, l, qh, ql), n);
    [qh, ql] = ddAdd(1, 0, qh, ql);
  }
  return ddMul(h, l, qh, ql);
}
// sin and cos of h + l for |h + l| <= pi/4 + 2^-50: their Taylor series to the 29th and 28th powers (the next terms
// below 2^-110 relative), Horner's form in t^2, in double-double
function sinCosDD(h: number, l: number): [number, number, number, number] {
  const [t2h, t2l] = ddMul(h, l, h, l);
  let sh = 1, sl = 0, ch = 1, cl = 0;
  for (let n = 28; n >= 2; n -= 2) {
    // (sin: 1 - t^2/(n(n+1)) (...), cos: 1 - t^2/((n-1)n) (...))
    [sh, sl] = ddDivInt(...ddMul(t2h, t2l, sh, sl), n * (n + 1));
    [sh, sl] = ddAdd(1, 0, -sh, -sl);
    [ch, cl] = ddDivInt(...ddMul(t2h, t2l, ch, cl), (n - 1) * n);
    [ch, cl] = ddAdd(1, 0, -ch, -cl);
  }
  [sh, sl] = ddMul(h, l, sh, sl);
  return [sh, sl, ch, cl];
}
function ddAdd(h: number, l: number, u: number, v: number): [number, number] {
  const [s, e] = twoSum(h, u);
  return fastTwoSum(s, e + (l + v));
}
// pi/2 as three doubles (from mpmath): PIO2_1 + PIO2_2 + PIO2_3 is pi/2 to about 2^-160
const PIO2_1 = 1.5707963267948966, PIO2_2 = 6.123233995736766e-17, PIO2_3 = -1.4973849048591698e-33;

// log z = log|z| + i arg z of a finite nonzero z = a + ib to double-double precision, as [log|z| high, low, arg z
// high, low]. Both start from a double within an ulp and take one Newton step:
// - log|z|: from l0 = clogRealPart's double, u = 2 l0 and an integer j with |u - 2j log 2| <= log 2 / 2 (z scaled by
//   2^-j, exact, so that |z'| is near 1, and v = u - 2j log 2 in double-double), log|z|^2 = u + log(|z'|^2 e^-v)
//   and |z'|^2 e^-v - 1 = ((|z'|^2 - 1) - expm1(v)) / (1 + expm1(v)) =: eps, |eps| about 2^-52: |z'|^2 - 1 is exact
//   from error-free squares (distilled), and the difference keeps its relative accuracy however small u is (near
//   the unit circle |z'|^2 - 1 and expm1(u) are small together); log1p(eps) = eps to 2^-104 relative of log|z|^2;
// - arg z: from t0 = atan2(b, a) (a double within an ulp), arg z = t0 + atan(delta) with delta = (b cos t0 - a sin
//   t0) / (a cos t0 + b sin t0), the numerator from double-double cos t0, sin t0 and error-free products (|delta|
//   about 2^-52, so atan(delta) = delta); t0 is reduced by pi/2 (three pieces, exact subtraction for |t0| <= pi) to
//   |r| <= pi/4 first. On the real axis (b = +-0) arg z is t0 alone (above).
function clogDD(a: number, b: number): [number, number, number, number] {
  const l0 = clogRealPart(a, b, false), u = 2 * l0;
  const j = Math.round(u / (2 * Math.LN2));
  const sc = (v: number) => v * 2 ** -(j >> 1) * 2 ** -(j - (j >> 1));
  const x = sc(a), y = sc(b);
  const [ph, pl] = twoProd(x, x), [qh, ql] = Math.abs(y) < 2 ** -480 ? [y * y, 0] : twoProd(y, y);
  const [sh, sl] = distill([-1, ph, pl, qh, ql]);
  const [nh, nl] = twoProd(-2 * j, LN2_LO);
  const [vh, vl] = twoSum(u - 2 * j * LN2_HI, nh);
  const [eh, el] = expm1DD(vh, vl + nl);
  const [dh] = ddAdd(sh, sl, -eh, -el);
  const lr = fastTwoSum(l0, dh / (2 * (1 + eh)));
  const t0 = CR.atan2(b, a);
  if (b === 0) return [lr[0], lr[1], t0, 0];
  const n = Math.round(t0 / PIO2_1);
  const [r1, r2] = twoSum(t0 - n * PIO2_1, -n * PIO2_2);
  const [rh, rl] = fastTwoSum(r1, r2 - n * PIO2_3);
  const [s0h, s0l, c0h, c0l] = sinCosDD(rh, rl);
  const q = n & 3;
  const [snh, snl, csh, csl] = q === 0 ? [s0h, s0l, c0h, c0l] : q === 1 ? [c0h, c0l, -s0h, -s0l]
    : q === 2 ? [-s0h, -s0l, -c0h, -c0l] : [-c0h, -c0l, s0h, s0l];
  const [numh] = distill([...twoProd(y, csh), y * csl, ...twoProd(-x, snh), -x * snl]);
  const delta = numh / (x * csh + y * snh);
  const li = fastTwoSum(t0, delta);
  return [lr[0], lr[1], li[0], li[1]];
}

// ---- helpers for a complex power computed as cexp(w * clog(z)) (C11 G.6.4.1's note), written from the C11
// standard's Annex G and the mathematics below; their results were compared with NumPy 2.5.1's and mpmath's.

// Error-free transformations: twoSum, s + e === p + q exactly (Knuth's TwoSum, no ordering needed), and this
// file's twoProd (below; Dekker's product with Veltkamp's splitting), exact while no partial product underflows
// or overflows: for operands' magnitudes in [2^-480, 2^480], as clogRealPart keeps them.
function twoSum(p: number, q: number): [number, number] {
  const s = p + q, qq = s - p;
  return [s, (p - (s - qq)) + (q - qq)];
}
// The exact sum of a few doubles, distilled: TwoSum passes over adjacent terms (each pass keeps the sum exactly)
// repeated until a pass changes nothing; then each term is at most half an ulp of the next, so the last term is the
// sum's rounding to within the terms below it. Returned as [that term, the rest summed]. (The pass bound is only a
// guard; a handful of terms settles in a few passes.)
function distill(v: number[]): [number, number] {
  const n = v.length;
  for (let pass = 0; pass < 4 * n; pass++) {
    let changed = false;
    for (let i = 0; i + 1 < n; i++) {
      const [s, e] = twoSum(v[i], v[i + 1]);
      if (s !== v[i + 1] || e !== v[i]) changed = true;
      v[i] = e;
      v[i + 1] = s;
    }
    if (!changed) break;
  }
  let rest = 0;
  for (let i = 0; i + 1 < n; i++) rest += v[i];
  return [v[n - 1], rest];
}
// ln 2 in three pieces: LN2_HI has 40 fraction bits, so k * LN2_HI is exact for the k = +-600 below; LN2_TAIL is
// ln 2 - Math.LN2 to double precision (from mpmath), so LN2_LO = ln 2 - LN2_HI to about 2^-100.
const LN2_TAIL = 2.3190468138462996e-17;
const LN2_HI = Math.round(Math.LN2 * 2 ** 40) / 2 ** 40, LN2_LO = Math.LN2 - LN2_HI + LN2_TAIL;

// log|x + i*y| of a finite x + i*y. With a >= b the parts' magnitudes, log|z| = log(a^2 + b^2) / 2:
// - parts with a outside [2^-300, 2^300] are first scaled by 2^-600 or 2^600 (exact, but for a b below 2^-700
//   times a, negligible in a^2 + b^2), so the squares neither overflow nor underflow, and 600 log 2 is added back
//   from the pieces above, the leading sum by TwoSum;
// - each square is an exact two-term product (a b below 2^-480 is squared once, rounded: there a >= 2^-474, so b^2
//   is below a^2's last bit, or a = 1 exactly in the case below and b^2 is the whole sum);
// - near |z| = 1 (a^2 + b^2 in (1/2, 2), unscaled) log(a^2 + b^2) would lose the small result to cancellation, so it
//   is log1p(s) / 2 with s = sh + sl = a^2 + b^2 - 1 distilled from 1 and the squares' four terms (s is exact to
//   about 2^-106 relative however much cancels: exp(0.7j)'s s is about 1e-17, not 0), as log1p(sh) + sl / (1 + sh),
//   or for |s| < 2^-20 by log1p's series s - s^2/2 + s^3/3 so that sl isn't lost to a second rounding;
// - elsewhere log(sh) / 2 + sl / (2 sh), sh + sl being a^2 + b^2 distilled; |log| >= (log 2) / 2 there.
// Either way the error is log1p's or log's own rounding, halved exactly, and the final addition's: under an ulp
// (0.97 at most on test/numpy-cpow-helpers.test.ts's sweep against mpmath).
// single (complex64 parts, floats): the squares, and a^2 - 1 for a^2 in [1/4, 2] (Sterbenz's lemma), are exact in
// double, so s takes one rounding; the result is within about an ulp of double precision, 2^-29 of a float's ulp,
// and its rounding to float is the correctly rounded log|z| except within that distance of a midpoint.
function clogRealPart(x: number, y: number, single: boolean): number {
  let a = Math.abs(x), b = Math.abs(y);
  if (a < b) [a, b] = [b, a];
  if (a === 0) return -Infinity;
  if (single) {
    const s = a * a + b * b;
    return s > 0.5 && s < 2 ? glibcLog1p((a * a - 1) + b * b) / 2 : glibcLog(s) / 2;
  }
  const k = a > 2 ** 300 ? 600 : a < 2 ** -300 ? -600 : 0;
  if (k !== 0) {
    a *= 2 ** -k;
    b *= 2 ** -k;
  }
  const [ph, pl] = twoProd(a, a);
  const [qh, ql] = b < 2 ** -480 ? [b * b, 0] : twoProd(b, b);
  const rough = ph + qh;
  if (k === 0 && rough > 0.5 && rough < 2) {
    const [sh, sl] = distill([-1, ph, pl, qh, ql]);
    // (|s| < 2^-20: log1p's series to its cube, the rest below 2^-62 relative, summed onto sh in one rounding)
    if (Math.abs(sh) < 2 ** -20) return (sh + (sl - (sh * sh) / 2 + (sh * sh * sh) / 3)) / 2;
    return (glibcLog1p(sh) + sl / (1 + sh)) / 2;
  }
  const [sh, sl] = distill([ph, pl, qh, ql]);
  const hi = glibcLog(sh) / 2, lo = sl / (2 * sh);
  if (k === 0) return hi + lo;
  const [h2, e] = twoSum(k * LN2_HI, hi);
  return h2 + (e + lo + k * LN2_LO);
}

// exp(x + i*y) of a finite x + i*y, rounded to complex64. Computed in double: exp(x) is finite there up to x = 709.78
// (and exp(x / 2) squared, below, to 1419), far past float's overflow at x = 88.72, so a result float can hold, a
// large exp(x) times a small cos y or sin y, is not lost to an intermediate overflow; and x + 0i (y zero, either
// sign) is exp(x) + y*i, so an infinite exp(x) isn't multiplied by sin 0. Each part takes three or four roundings
// in double (exp, cos or sin correctly rounded, the products), about 2^-51 relative, so its rounding to float is the
// correctly rounded value except within about 2^-27 of a float ulp from a midpoint.
function cexpFinite32(x: number, y: number): [number, number] {
  if (y === 0) return [f32(glibcExp(x)), y];
  const co = CR.cos(y), si = CR.sin(y);
  if (x > 700 || x < -700) {
    const h = glibcExp(x / 2);
    return [f32(h * co * h), f32(h * si * h)];
  }
  const e = glibcExp(x);
  return [f32(e * co), f32(e * si)];
}

// (a + i*b) * (c + i*d) as C11's G.5.1 example multiplication computes it: the four products and the two sums as
// written (no fused multiply-add), then, only where both parts came out NaN, its recovery of infinities: an infinite
// factor is "boxed" (each infinite part to +-1, each finite one to +-0, NaNs in the other factor to +-0), or, with
// neither factor infinite, a product that overflowed has the NaNs changed to +-0; then both parts are recomputed and
// scaled by infinity. r rounds each operation (f32 for complex64, the identity for complex128). JavaScript cannot see
// a NaN's sign, so copysign(0, NaN) is +0 here.
function cmulAnnexG(a: number, b: number, c: number, d: number, r: (v: number) => number): [number, number] {
  const ac = r(a * c), bd = r(b * d), ad = r(a * d), bc = r(b * c);
  const x = r(ac - bd), y = r(ad + bc);
  if (x === x || y === y) return [x, y];
  const isInf = (v: number) => v === Infinity || v === -Infinity;
  const box = (v: number) => (v < 0 || Object.is(v, -0) ? -1 : 1) * (isInf(v) ? 1 : 0);
  const nanToZero = (v: number) => (v !== v ? 0 : v);
  let recalc = false;
  if (isInf(a) || isInf(b)) {
    a = box(a);
    b = box(b);
    c = nanToZero(c);
    d = nanToZero(d);
    recalc = true;
  }
  if (isInf(c) || isInf(d)) {
    c = box(c);
    d = box(d);
    a = nanToZero(a);
    b = nanToZero(b);
    recalc = true;
  }
  if (!recalc && (isInf(ac) || isInf(bd) || isInf(ad) || isInf(bc))) {
    a = nanToZero(a);
    b = nanToZero(b);
    c = nanToZero(c);
    d = nanToZero(d);
    recalc = true;
  }
  if (!recalc) return [x, y];
  return [r(Infinity * r(r(a * c) - r(b * d))), r(Infinity * r(r(a * d) + r(b * c)))];
}

// cexp(x + i*y) where x or y is not finite, C11 G.6.3.1's special values (with cexp(conj z) = conj(cexp z)):
// a finite x with an infinite or NaN y: NaN + NaN*i; +inf + 0i: +inf + 0i (the zero's sign kept); +inf + iy, finite
// y not 0: +inf * cis(y); -inf + iy, finite y: +0 * cis(y); -inf + i*inf or -inf + i*NaN: +-0 +- 0i, signs
// unspecified (+0, and the imaginary zero takes an infinite y's sign, by the conjugate symmetry; NumPy's agree);
// +inf + i*inf or +inf + i*NaN: +-inf + NaN*i, the real sign unspecified (+inf, NumPy's); NaN + 0i: NaN + 0i; NaN +
// iy for y not 0: NaN + NaN*i.
function cexpNonFinite(x: number, y: number): [number, number] {
  if (x !== x) return y === 0 ? [NaN, y] : [NaN, NaN];
  if (x === Infinity) {
    if (y === 0) return [Infinity, y];
    return Number.isFinite(y) ? [Infinity * CR.cos(y), Infinity * CR.sin(y)] : [Infinity, NaN];
  }
  if (x === -Infinity) {
    if (Number.isFinite(y)) return [0 * CR.cos(y), 0 * CR.sin(y)];
    return [0, signBit(y) ? -0 : 0];
  }
  return [NaN, NaN];
}
// (exported for test/numpy-cpow-helpers.test.ts only)
export const cpowHelpersForTests = { clogRealPart, cexpFinite32, cmulAnnexG, cexpNonFinite };
// (complex64 scalar math's kernels, by ufunc: those whose formula takes more than one rounding; a power other than
// a small integer one is NumPy's cpowf: cpow's single path)
const C32: Record<string, CBin> = {
  multiply: cmul32,
  true_divide: cdiv32,
  power: (a, b, c, d) => {
    const [r, i] = cpow(a, b, c, d, cmul32, cdiv32, true);
    return [f32(r), f32(i)];
  },
};
// 1 / z as NumPy's complex reciprocal loop (umath/loops.c.src), which is
// not cdiv(1, z): the larger part's ratio, and 1 / d and -r / d
// a ** o and a **= o as NumPy's array_power (multiarray/number.c,
// fast_scalar_power): an exact Python int 2 is the square ufunc (an array of
// any dtype), an exact int -1 reciprocal and an exact float 0.5 sqrt (float
// and complex arrays), not power; their complex results differ from
// power's in the last bits, and their warnings name them
function fastScalarPower(a: NDArray, o: any): string | null {
  const t = Obj.typeOf(o);
  if (t === T.int) {
    const v = Obj.unbox(o);
    if (v == 2) return "square";
    if (v == -1 && (a.dt.kind === "f" || a.dt.cplx)) return "reciprocal";
  } else if (t === T.float && Obj.unbox(o) === 0.5 && (a.dt.kind === "f" || a.dt.cplx)) return "sqrt";
  return null;
}
// crecip for complex64: each step rounded to float32, as NumPy's single-precision reciprocal loop
function crecip32(a: number, b: number): [number, number] {
  const f = Math.fround;
  a = f(a), b = f(b);
  if (Math.abs(b) <= Math.abs(a)) {
    const r = f(b / a), d = f(a + f(b * r));
    return [f(1 / d), f(-r / d)];
  }
  const r = f(a / b), d = f(f(a * r) + b);
  return [f(r / d), f(-1 / d)];
}
function crecip(a: number, b: number): [number, number] {
  if (Math.abs(b) <= Math.abs(a)) {
    const r = b / a, d = a + b * r;
    return [1 / d, -r / d];
  }
  const r = a / b, d = a * r + b;
  return [r / d, -1 / d];
}
// (an integer power in 8 to 32 bits: modulo 2^32 as it goes, and the store's wrap gives NumPy's value; in
// doubles the product passed 2^53 and lost its low bits, or overflowed to Infinity, stored as 0: int8 3 ** 100
// was 0, NumPy's -47)
function ipow32(x: number, y: number): number {
  if (y < 0) raise(T.ValueError, "Integers to negative integer powers are not allowed.");
  let r = 1;
  while (y > 0) {
    if (y & 1) r = Math.imul(r, x);
    x = Math.imul(x, x);
    y = Math.floor(y / 2);
  }
  return r;
}
// (a shift of a loop of `bits` bits, as NumPy's npy_lshift and npy_rshift: a count below 0 or at least the
// width gives 0 for <<, and 0 or -1 by the sign for >>; otherwise x * 2^y and floor(x / 2^y), exact in a double
// (the store wraps the first, as C's shift does))
function shiftKernel(op: string, bits: number): (x: number, y: number) => number {
  return op === "left_shift"
    ? (x, y) => (y < 0 || y >= bits ? 0 : x * 2 ** y)
    : (x, y) => (y < 0 || y >= bits ? (x < 0 ? -1 : 0) : Math.floor(x / 2 ** y));
}
function ipow(x: number, y: number): number {
  if (y < 0) raise(T.ValueError, "Integers to negative integer powers are not allowed.");
  let r = 1;
  while (y > 0) {
    if (y & 1) r *= x;
    x *= x;
    y = Math.floor(y / 2);
  }
  return r;
}

function operand(x: any): { arr: NDArray; weak: Weak | null } {
  x = unflat(x);
  if (x instanceof NDArray) return { arr: x, weak: null };
  if (x instanceof ObjArray) return { arr: objNumbers(x), weak: null };
  const w = pyScalar(x);
  if (w !== null) {
    const a = empty([], w.dt ?? scalarDtype(w));
    // (a complex scalar's NaN words, pyScalarOf's)
    if (a.dt.cplx && putCplxWords(a.data, 0, w.cw)) {
      // (stored)
    } else if (a.dt.cplx) {
      a.data[0] = w.v;
      a.data[1] = w.im ?? 0;
    } else if (w.dt === null && w.kind === "i" && isWide(a.dt) && (w.inexact || w.v >= 9223372036854775808 || w.v < -9223372036854775808)) {
      // (a Python int no int64 holds exactly: its double here, an operand;
      // checkWeak refuses it, or its range check names it, in an operation)
      a.data[0] = w.v;
    } else if (w.f32 !== undefined && a.data instanceof Float32Array) f32Bits(a.data)[0] = w.f32;
    else a.data[0] = castNum(a.dt, w.v);
    if (fpWatch && w.dt === null) fpSoft.add(a);
    return { arr: a, weak: w.dt ? null : w };
  }
  return { arr: fromPy(x), weak: null };
}

function resultType(a: { arr: NDArray; weak: Weak | null }, b: { arr: NDArray; weak: Weak | null }): DType {
  if (a.weak && b.weak) return promote(scalarDtype(a.weak), scalarDtype(b.weak));
  if (a.weak) return weakType(b.arr.dt, a.weak);
  if (b.weak) return weakType(a.arr.dt, b.weak);
  return promote(a.arr.dt, b.arr.dt);
}

// Tight loops for the common operations on contiguous data (V8 compiles
// these monomorphic loops far better than a per-element callback):
// kind "aa" (two arrays of one shape), "as" (array, scalar), "sa".
const FAST_EXPR: Record<string, (x: string, y: string) => string> = {
  add: (x, y) => `${x} + ${y}`, subtract: (x, y) => `${x} - ${y}`, multiply: (x, y) => `${x} * ${y}`, true_divide: (x, y) => `${x} / ${y}`,
  equal: (x, y) => `+(${x} === ${y})`, not_equal: (x, y) => `+(${x} !== ${y})`, less: (x, y) => `+(${x} < ${y})`,
  less_equal: (x, y) => `+(${x} <= ${y})`, greater: (x, y) => `+(${x} > ${y})`, greater_equal: (x, y) => `+(${x} >= ${y})`,
  maximum: (x, y) => `(${x} !== ${x} ? ${x} : ${y} !== ${y} ? ${y} : ${x} > ${y} ? ${x} : ${y})`,
  minimum: (x, y) => `(${x} !== ${x} ? ${x} : ${y} !== ${y} ? ${y} : ${x} < ${y} ? ${x} : ${y})`,
  power: (x, y) => `POW(${x}, ${y})`,
  // (the power of one exponent for the whole loop, as NumPy's: powerExponent)
  "power -1": (x) => `1 / ${x}`,
  "power 0": () => "1",
  "power 0.5": (x) => `Math.sqrt(${x})`,
  "power 1": (x) => x,
  "power 2": (x) => `${x} * ${x}`,
  // (float32: glibc's powf, as NumPy's float32 loop calls it)
  "power float32": (x, y) => `POW(${x}, ${y})`,
  // (int32 and uint32 products modulo 2^32, as NumPy's wrap them: a double product past 2^53 loses its low bits)
  "multiply imul": (x, y) => `Math.imul(${x}, ${y})`,
};
const POW_ONE: Record<string, (x: number, y: number) => number> = {
  "power -1": (x) => 1 / x,
  "power 0": () => 1,
  "power 0.5": Math.sqrt,
  "power 1": (x) => x,
  "power 2": (x) => x * x,
  "power float32": (x, y) => powf32(x, y),
  "multiply imul": Math.imul,
};
// NumPy's float power loop, given one exponent for the whole loop (a scalar,
// or an array of one element), computes 1 / x, 1, sqrt(x), x and x * x for
// the exponents -1, 0, 0.5, 1 and 2, not pow(x, y), whose last bit differs
// from those for -1, 0.5 and 2 (about one element in 1,000): the kernel's
// name for them, else "power" (float32: "power float32", glibc's powf, which
// NumPy's float32 loop calls, not pow rounded to float)
function powerExponent(ct: DType, b: NDArray): string {
  const general = ct === D.float32 ? "power float32" : "power";
  if ((ct !== D.float64 && ct !== D.float32) || b.size !== 1) return general;
  // (the exponent as the loop's type holds it: a float32 loop's is the
  // float32 nearest, so 0.500000001 is 0.5 there, as NumPy casts it first)
  const e = ct === D.float32 ? Math.fround(Number(b.data[b.offset])) : Number(b.data[b.offset]);
  return e === -1 || e === 0 || e === 0.5 || e === 1 || e === 2 ? `power ${e}` : general;
}
// x^y of float32 operands (a Python float exponent is cast to float32 first,
// as NumPy casts it to the loop's type), as glibc's powf
const powf32 = (x: number, y: number): number => glibcPowf(Math.fround(x), Math.fround(y));
// (logaddexp2 of float32 operands, each step in float32)
const logaddexp2f = (x: number, y: number): number => {
  const a = Math.fround(x), b = Math.fround(y), m = Math.max(a, b), d = Math.fround(-Math.abs(Math.fround(a - b)));
  return a === b ? m + 1 : m + Math.fround(Math.fround(Math.LOG2E) * Math.fround(glibcLog1p(Math.fround(glibcExp2(d)))));
};
const kernels = new Map<string, any>();
function fastKernel(op: string, kind: string): any {
  const key = op + kind;
  let k = kernels.get(key);
  if (k === undefined) {
    if (!Object.hasOwn(FAST_EXPR, op)) throw new Error(`no fast kernel for ${op}`); // generated code: only the table's own entries
    const e = FAST_EXPR[op];
    const x = kind === "sa" ? "av" : "ad[ao + i]", y = kind === "as" ? "bv" : "bd[bo + i]";
    k = new Function("POW", "ad", "ao", "av", "bd", "bo", "bv", "od", "n", `for (let i = 0; i < n; i++) od[i] = ${e(x, y)};`).bind(null, op === "power float32" ? powf32 : glibcPow);
    kernels.set(key, k);
  }
  return k;
}

// The same operations over arbitrary strides (broadcasting, transposes):
// an odometer over the outer axes around a tight inner loop.
const strided = new Map<string, any>();
function stridedKernel(op: string): any {
  let k = strided.get(op);
  if (k === undefined) {
    if (!Object.hasOwn(FAST_EXPR, op)) throw new Error(`no fast kernel for ${op}`);
    k = new Function("POW", "ad", "ao", "as", "bd", "bo", "bs", "od", "shape", `
      const nd = shape.length, last = nd - 1, L = shape[last], ia = as[last], ib = bs[last];
      const idx = new Array(nd).fill(0);
      let pa = ao, pb = bo, o = 0;
      for (;;) {
        let x = pa, y = pb;
        for (let i = 0; i < L; i++, x += ia, y += ib) od[o++] = ${FAST_EXPR[op]("ad[x]", "bd[y]")};
        let d = nd - 2;
        for (; d >= 0; d--) {
          pa += as[d]; pb += bs[d];
          if (++idx[d] < shape[d]) break;
          pa -= as[d] * shape[d]; pb -= bs[d] * shape[d]; idx[d] = 0;
        }
        if (d < 0) return;
      }`).bind(null, op === "power float32" ? powf32 : glibcPow);
    strided.set(op, k);
  }
  return k;
}

// A finite binary32 input has at most 24 significant bits. Its square
// fits exactly in binary64, even at either end of the exponent range.
// Round the sum and sqrt in binary64, then store in binary32. Correcting
// the sqrt as in glibcHypot can move it off a binary32 midpoint, giving
// the other neighbour from NumPy 2.5.1 on x86-64.
function hypotLoop(a: NDArray, b: NDArray, sa: number[], sb: number[], out: NDArray): void {
  const single = out.dt === D.float32;
  const [aw] = rawWords(a.dt, a.data), [bw] = rawWords(b.dt, b.data), [ow, width] = rawWords(out.dt, out.data);
  const quiet = single ? 0x400000 : 0x80000;
  loop2(out.shape, sa, a.offset, sb, b.offset, (p, q, k) => {
    const x = a.data[p], y = b.data[q];
    if (x === x && y === y) {
      out.data[k] = single ? Math.sqrt(x * x + y * y) : glibcHypot(x, y);
      return;
    }
    // NumPy propagates the first NaN, quieted. Infinity wins only against
    // a quiet NaN. Read the original words: loading a float32 as a JS
    // number already quiets it, as does promotion to a float64 loop.
    const left = x !== x;
    const inf = Math.abs(left ? y : x) === Infinity;
    if ((left ? a : b).dt !== out.dt) {
      out.data[k] = inf ? Infinity : left ? x : y;
      return;
    }
    const words = left ? aw : bw, i = left ? p : q;
    const high = words[width * i + width - 1];
    if (inf && (high & quiet)) out.data[k] = Infinity;
    else {
      if (!single) ow[2 * k] = words[2 * i];
      ow[width * k + width - 1] = high | quiet;
    }
  });
}

// With tryOut, the result goes into out only if it has exactly out's dtype
// and shape (out C-contiguous from its start and sharing no memory with the
// operands unless it is one of them, laid out alike): else undefined, before
// anything is computed.
export function binary(op: string, x: any, y: any, out: NDArray | null = null, tryOut = false, call: ComplexLoop = {}): any {
  const spec = BIN[op];
  if (out) outWritable(out);
  const A = operand(x), B = operand(y);
  A.arr = loopArray(A.arr);
  B.arr = loopArray(B.arr);
  let ct = resultType(A, B); // type the computation runs in
  if (spec.noBool && ct.kind === "b") raise(T.TypeError, `numpy boolean ${op}, the \`-\` operator, is not supported, use the bitwise_xor, the \`^\` operator, or the logical_xor function instead.`);
  if (((op.startsWith("bitwise") || op.endsWith("_shift")) && (ct.kind === "f" || ct.cplx)) ||
      (ct.cplx && (op === "floor_divide" || op === "remainder" || op === "fmod"))) {
    raise(T.TypeError, `ufunc '${op}' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''`);
  }
  if ((op === "gcd" || op === "lcm") && !ct.isInt) unsupportedInput(op);
  // (a Python int past what a double or int64 holds, against an integer
  // array: compared exactly; in arithmetic with a float, NumPy's error)
  // (and, as NumPy 2 compares them, a Python int outside an integer array's dtype: exactly, never an
  // OverflowError; a bool array's loop is int64, so past int64 that is NumPy's OverflowError)
  if (CMP_OPS[op] && !out) {
    const w = A.weak ?? B.weak, o = A.weak ? B : A;
    if (w && w.kind === "i" && o.weak === null && (o.arr.dt.isInt || o.arr.dt.kind === "b")) {
      const big = w.big ?? BigInt(w.v), dt = o.arr.dt;
      const beyond64 = big < I64MIN || big > I64MAX;
      const rg = RANGE[dt.name];
      const outside = dt.kind !== "b" && (dt.name === "uint64" ? big < 0n || big > U64MAX : rg ? big < BigInt(rg[0]) || big > BigInt(rg[1]) : beyond64);
      if (outside || (dt.kind === "b" && !beyond64 && w.inexact) || (dt.kind !== "b" && w.inexact)) return bigCompare(op, A, B, big);
    }
  }
  // (minimum and maximum of an integer array and a Python int a double does
  // not hold: compared exactly, the int refused only where it is chosen, so
  // np.clip(a, 0, 2**63 - 1) of a uint64 array keeps its elements)
  if (MINMAX_OPS[op] && !out && ct.isInt) {
    const w = A.weak ?? B.weak, o = A.weak ? B : A;
    if (w && w.kind === "i" && w.inexact && w.big !== undefined && o.weak === null && (o.arr.dt.isInt || o.arr.dt.kind === "b")) {
      checkWeakRange(ct, w);
      return bigMinMax(op, ct, o.arr, w.big);
    }
  }
  // True division of integers casts both inputs straight to float64.
  if (op === "true_divide" && (ct.kind === "b" || ct.isInt)) ct = D.float64;
  for (const w of [A.weak, B.weak]) if (w && w.kind === "i" && w.big !== undefined && !Number.isFinite(w.v) && ct.kind === "f") raise(T.OverflowError, "int too large to convert to float");
  for (const w of [A.weak, B.weak]) if (w && w.kind === "i" && ct.isInt) checkWeak(ct, w);
  if (spec.out === "float" && (ct.kind === "b" || ct.isInt)) ct = floatLoop(op, A, B, ct);
  // (power, the shifts, floor_divide, remainder and fmod have no bool loop in NumPy: two bools take its first integer
  // loop, int8)
  if ((op === "power" || op === "left_shift" || op === "right_shift" || op === "floor_divide" || op === "remainder" || op === "fmod") && ct.kind === "b") ct = D.int8;
  const rt = spec.out === "bool" ? D.bool : ct;
  // Cast weak operands before computing, including both components of a
  // complex scalar. Rounding only the result would even change equality.
  if (ct === D.float32 || ct === D.complex64) {
    for (const w of [A, B]) if (w.weak && w.arr.dt !== ct) w.arr = copy(w.arr, ct);
  }
  const a = A.arr, b = B.arr;
  const kop = op === "power" ? powerExponent(ct, b) : op === "multiply" && (ct === D.int32 || ct === D.uint32) ? "multiply imul" : op; // the kernel
  const ordered = ct.cplx && CMP_OPS[op] && !spec.c;
  const mask = ordered && call.where;
  const shape = mask ? broadcastShapes(a.shape, b.shape, mask.shape) : broadcastShapes(a.shape, b.shape);
  if (tryOut && (rt !== out!.dt || out!.offset !== 0 || !out!.isC() || shape.length !== out!.ndim || shape.some((v, i) => v !== out!.shape[i]))) return undefined;
  // fast paths: real dtypes whose arithmetic needs no wrapping or truncation
  const plain = (d: DType) => d.kind === "f" || d.kind === "b" || (d.isInt && d.ctor !== Float64Array) || d === D.int64;
  // (an int64 result in place only through the checked loop below: a fast
  // kernel's result is checked after, and redone there if it left the safe
  // range, which needs the operands intact)
  const wide = isWide(rt) && spec.out === undefined;
  if ((!out || tryOut) && !(wide && (out || rt.kind !== "i" || (op !== "add" && op !== "subtract"))) && !ct.cplx && FAST_EXPR[kop] && plain(ct) && plain(rt) && !(op === "power" && ct.isInt) && !(ct === D.int64 && op === "multiply")
      && (rt.kind !== "b" || spec.out === "bool") && !(rt.kind === "b" && spec.out !== "bool")) {
    const n = prod(shape);
    const aScalar = a.ndim === 0, bScalar = b.ndim === 0;
    const sameShape = a.ndim === b.ndim && a.shape.every((v, i) => v === b.shape[i]);
    if ((sameShape && a.isC() && b.isC()) || (aScalar && b.isC() && b.ndim > 0) || (bScalar && a.isC() && a.ndim > 0)) {
      const res = out ?? empty(shape, rt);
      const kind = aScalar && !bScalar ? "sa" : bScalar && !aScalar ? "as" : "aa";
      const av = aScalar ? a.data[a.offset] : 0, bv = bScalar ? b.data[b.offset] : 0;
      // operands of different storage types (int8 + float64 ...) read fine as numbers
      fastKernel(kop, kind)(a.data, a.offset, av, b.data, b.offset, bv, res.data, n);
      if (!wide || (allSafe(res) && allSafe(a) && allSafe(b))) return res;
    } else if (shape.length >= 1 && n > 0) {
      const res = out ?? empty(shape, rt);
      // Keep float32's iterator layout: reducing a transposed result along
      // its slow axis sums in a different order from a contiguous row.
      const sa = bstrides(a, shape), sb = bstrides(b, shape);
      const [dims, left, right] = rt === D.float32 && !out ? complexLayout(res, [sa, sb], call) : [shape, sa, sb];
      stridedKernel(kop)(a.data, a.offset, left, b.data, b.offset, right, res.data, dims);
      if (!wide || (allSafe(res) && allSafe(a) && allSafe(b))) return res;
    }
  }
  const res = out ?? empty(shape, rt);
  const sa = bstrides(a, shape), sb = bstrides(b, shape);
  const ad = a.data, bd = b.data, od = res.data, ost = res.strides, oo = res.offset;
  const contigOut = res.isC() && oo === 0;
  if (op === "hypot" && !ct.cplx) {
    const target = contigOut && res.dt === rt ? res : empty(shape, rt);
    hypotLoop(a, b, sa, sb, target);
    if (target !== res) assign(res, target);
    return res;
  }
  if (ordered) {
    // NumPy orders complex numbers lexicographically. A NaN in either
    // part makes the result false, but only a part actually compared
    // signals invalid, once for the whole operation.
    let invalid = false;
    const cast = ct === D.complex64 ? f32 : (v: number) => v;
    const compare = (p: number, q: number, k: number) => {
      const ar = cast(ad[a.dt.cplx ? 2 * p : p]), ai = a.dt.cplx ? cast(ad[2 * p + 1]) : 0;
      const br = cast(bd[b.dt.cplx ? 2 * q : q]), bi = b.dt.cplx ? cast(bd[2 * q + 1]) : 0;
      const nan = ai !== ai || bi !== bi;
      if (ar !== ar || br !== br || (ar === br && nan)) invalid = true;
      od[k] = nan ? 0 : ar === br ? spec.f(ai, bi) : spec.f(ar, br);
    };
    if (mask) loop3(shape, sa, a.offset, sb, b.offset, bstrides(mask, shape), mask.offset, (p, q, m, k) => {
      if (mask.data[m]) compare(p, q, k);
    });
    else loop2(shape, sa, a.offset, sb, b.offset, compare);
    if (invalid) scalarStatus("invalid", op);
    return res;
  }
  if (ct.cplx) {
    if (rt === D.complex64 && !shape.length && !out) computed64.add(res);
    // Scalar operators use step-rounded arithmetic. Complex128 vector
    // products use the same fused loop selection as complex64 arrays.
    // (complex64 division as NumPy's CFLOAT divide loop, in float32, each operand cast to complex64 first)
    // (and its powers as its scalar math's, C32's: an integer exponent's products and quotient each operation in
    // float, the rest cpow's single; NumPy 2.5.1's complex64 power loop and scalar power agreed bit for bit on 20,000
    // bases with |z| from 1e-41 to 1e30 and eleven integer exponents; 1e-40 to the power -1 is inf+nanj in both)
    // Spacing follows NumPy's intermediate roundings. For a logarithmic
    // spiral, even a tiny residual after rotation is visible in repr.
    const fc: CBin | undefined = call.spacing && op === "multiply" && ct === D.complex128
      ? (p, q, u, v) => [fma64(p, u, -(q * v)), fma64(p, v, q * u)]
      : call.spacing && op === "power" ? (p, q, u, v) => {
          const single = ct === D.complex64;
          if (single) { p = f32(p); q = f32(q); }
          if ((p === 0 && q === 0) || (v === 0 && Number.isInteger(u) && Math.abs(u) < 100))
            return single ? C32.power(p, q, u, v) : cpow(p, q, u, v);
          return cpowFirst(p, q, u, v, single, true);
        }
      : ct === D.complex64 && op === "true_divide" ? (p: number, q: number, u: number, v: number) => cdiv32(f32(p), f32(q), f32(u), f32(v))
      : op === "multiply" && (ct === D.complex64 || shape.length === 1) ? complexMultiplyKernel(ct, [a, b], {
          ...call, scalar: !call.ufunc && !shape.length && scalar64(x) && scalar64(y),
        })
      : ct === D.complex64 && op === "power" ? (p: number, q: number, u: number, v: number) => C32.power(f32(p), f32(q), f32(u), f32(v))
      : ct === D.complex64 && (op === "equal" || op === "not_equal") ? (p: number, q: number, u: number, v: number) => spec.c!(f32(p), f32(q), f32(u), f32(v))
      : spec.c;
    if (!fc) return raise(T.TypeError, `ufunc '${op}' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''`);
    const ac = a.dt.cplx, bc = b.dt.cplx;
    const [dims, left, right] = rt === D.complex64 && !out ? complexLayout(res, [sa, sb], call) : [shape, sa, sb];
    loop2(dims, left, a.offset, right, b.offset, (p, q, k) => {
      const r = fc(ac ? ad[2 * p] : ad[p], ac ? ad[2 * p + 1] : 0, bc ? bd[2 * q] : bd[q], bc ? bd[2 * q + 1] : 0);
      if (rt.cplx) {
        od[2 * k] = r[0];
        od[2 * k + 1] = r[1];
      } else od[k] = r[0];
    });
    return res;
  }
  const f0 = kop !== op ? POW_ONE[kop] : op === "power" && ct.isInt && ct.ctor !== Float64Array ? ipow32
    : op === "left_shift" || op === "right_shift" ? shiftKernel(op, 8 * ct.itemsize)
    : op === "lcm" && ct.itemsize <= 4 ? lcm32
    : op === "logaddexp2" && ct === D.float32 ? logaddexp2f
    : ct.isInt || ct.kind === "b" ? (spec.int ?? spec.f) : spec.f;
  const f = wide ? (x: number, y: number) => wideExact(rt, op, f0(x, y), x, y) : f0;
  const store = rt.kind === "f" || (rt.isInt && rt.ctor !== Float64Array) ? null : rt;
  if (contigOut) {
    if (store === null) loop2(shape, sa, a.offset, sb, b.offset, (p, q, k) => (od[k] = f(ad[p], bd[q])));
    else loop2(shape, sa, a.offset, sb, b.offset, (p, q, k) => (od[k] = castNum(store, f(ad[p], bd[q]))));
  } else {
    const tmp = empty(shape, rt);
    const td = tmp.data;
    loop2(shape, sa, a.offset, sb, b.offset, (p, q, k) => (td[k] = store ? castNum(store, f(ad[p], bd[q])) : f(ad[p], bd[q])));
    assign(res, tmp);
  }
  return res;
}

// The sign bit itself, a NaN's too, as C's signbit and copysign read and
// set it, and so NumPy's (x < 0 and Object.is(x, -0) say nothing of a NaN)
const SIGN_F = new Float64Array(1), SIGN_W = new Uint32Array(SIGN_F.buffer);
// Whether this engine keeps a NaN's sign in a JavaScript value: V8 (Node,
// Deno, browsers but Safari) does; JavaScriptCore (Bun, Safari) makes every
// NaN the positive canonical one, so no NaN read from an array, or computed,
// has a sign there, and signbit and copysign of a NaN are refused, not
// answered from a sign that was lost.
const NAN_SIGN_KEPT = (() => {
  const f = new Float64Array(2), w = new Uint32Array(f.buffer);
  w[1] = 0xfff80000;
  f[1] = f[0];
  return w[3] === 0xfff80000;
})();
function nanSignLost(): never {
  return raise(T.NotImplementedError, "signbit and copysign of a NaN: this JavaScript engine (JavaScriptCore, as in Bun) does not keep NaN signs") as never;
}
function signBit(x: number): number {
  if (x !== x && !NAN_SIGN_KEPT) nanSignLost();
  SIGN_F[0] = x;
  return SIGN_W[1] >>> 31;
}
function withSign(x: number, negative: number): number {
  if (x !== x && !NAN_SIGN_KEPT) nanSignLost();
  SIGN_F[0] = x;
  SIGN_W[1] = (SIGN_W[1] & 0x7fffffff) | (negative << 31);
  return SIGN_F[0];
}

type Un = (x: number) => number;
type CUn = (re: number, im: number) => [number, number];
// (complex expm1, log2 and log10 as NumPy's loops compute them)
function cexpm1(a: number, b: number): [number, number] {
  // (a real number's zero imaginary part stays, where NumPy's e^a sin b is a NaN once e^a overflows)
  const h = CR.sin(b / 2);
  return [a > 709 ? grown(CR.cos(b), a) : FD.expm1(a) * CR.cos(b) - 2 * h * h, b === 0 && Number.isFinite(a) ? b : a > 709 && Number.isFinite(a) ? grown(CR.sin(b), a) : glibcExp(a) * CR.sin(b)];
}
// (2^(a + ib): the angle b log 2 of a large b from log 2 to 159 bits, a rotation for each part of the product)
function cexp2(a: number, b: number): [number, number] {
  const big = Math.abs(b);
  if (!(big > 2 ** 30 && big < 2 ** 128) || !Number.isFinite(a)) return cexp(a * Math.LN2, b * Math.LN2);
  const [p, q] = twoProd(b, Math.LN2), [r, s] = twoProd(b, 2.3190468138462996e-17);
  let c = 1, d = 0;
  for (const t of [b * 5.707708438416212e-34, s, r, q, p]) [c, d] = [c * CR.cos(t) - d * CR.sin(t), c * CR.sin(t) + d * CR.cos(t)];
  return [grown(c, a * Math.LN2), grown(d, a * Math.LN2)];
}
// (NumPy's own takes log(hypot(1 + a, b)), which loses a small a and b: 0 for 1e-20; and is infinite where 1 + a and b
// are finite, but not their hypot)
function clog1p(a: number, b: number): [number, number] {
  const h = CR.hypot(a + 1, b);
  let near = 0;
  if (0.7 < h && h < 1.4) {
    // (|1 + z|^2 - 1 = 2a + a^2 + b^2 as an exact pair: 2a and b^2 may cancel)
    const [s, t] = distill([2 * a, ...twoProd(a, a), ...twoProd(b, b)]);
    near = (glibcLog1p(s) + t / (1 + s)) / 2;
  }
  return [0.7 < h && h < 1.4 ? near : h === Infinity ? clog(a, b)[0] : glibcLog(h), CR.atan2(b, a + 1)];
}
const finite = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b);
// (complex sin, cos, sinh, cosh, tan and tanh: a product whose cosh overflows is finite where the whole is; a zero part is
// kept beside an infinite one; for an infinity or a NaN cmath's tables, with NumPy's sign where C leaves it open)
function csinU(a: number, b: number): [number, number] {
  if (!finite(a, b)) return Number.isFinite(a) ? CF.sin(a, b) : [NaN, b === 0 ? b : Math.abs(b) === Infinity ? Infinity : NaN];
  return b === 0 ? [CR.sin(a), CR.cos(a) * b] : [hmul(CR.sin(a), b, "cosh"), hmul(CR.cos(a), b, "sinh")];
}
function ccosU(a: number, b: number): [number, number] {
  if (!finite(a, b)) return a === 0 && b !== b ? [NaN, a] : CF.cos(a, b);
  return b === 0 ? [CR.cos(a), -CR.sin(a) * b] : [hmul(CR.cos(a), b, "cosh"), -hmul(CR.sin(a), b, "sinh")];
}
function csinhU(a: number, b: number): [number, number] {
  if (b === 0) return [FD.sinh(a), b];
  if (a === 0) return [Number.isFinite(b) ? CR.cos(b) * a : a, CR.sin(b)];
  return finite(a, b) ? [hmul(CR.cos(b), a, "sinh"), hmul(CR.sin(b), a, "cosh")] : CF.sinh(a, b);
}
function ccoshU(a: number, b: number): [number, number] {
  if (b === 0) return [FD.cosh(a), a < 0 || Object.is(a, -0) ? -b : b];
  return a !== 0 && finite(a, b) ? [hmul(CR.cos(b), a, "cosh"), hmul(CR.sin(b), a, "sinh")] : CF.cosh(a, b);
}
const ctanhU = (a: number, b: number): [number, number] => (Math.abs(a) === Infinity && Math.abs(b) === Infinity ? [Math.sign(a), b < 0 ? -0 : 0] : CF.tanh(a, b));
function ctanU(a: number, b: number): [number, number] {
  const [p, q] = ctanhU(-b, a);
  return [q, -p];
}
function logTimes(a: number, b: number, k: number): [number, number] {
  const [p, q] = clog(a, b);
  return [p * k, q * k];
}
const UN: Record<string, { f: Un; c?: CUn; c32?: CUn; float?: boolean; keepInt?: boolean; out?: "bool" }> = Obj.table({
  negative: { f: (x) => -x, c: (a, b) => [-a, -b], keepInt: true },
  positive: { f: (x) => x, c: (a, b) => [a, b], keepInt: true },
  absolute: { f: Math.abs, keepInt: true },
  sign: { f: (x) => (x !== x ? NaN : x > 0 ? 1 : x < 0 ? -1 : 0), keepInt: true },
  // (complex: NumPy's loop as written, a a - b b and a b + b a; on hardware
  // with fused multiply-add NumPy's SIMD loop fuses them, in the last bit)
  square: { f: (x) => x * x, c: (a, b) => [a * a - b * b, a * b + b * a], keepInt: true },
  sqrt: { f: Math.sqrt, c: csqrt, float: true },
  cbrt: { f: FD.cbrt, float: true },
  // (a real argument keeps its zero imaginary part: exp(inf+0j) = inf+0j)
  exp: { f: glibcExp, c: cexp, float: true },
  // (as math.exp2: glibc's, not JavaScript's 2 ** x)
  exp2: { f: glibcExp2, c: cexp2, float: true },
  expm1: { f: FD.expm1, c: cexpm1, float: true },
  log: { f: glibcLog, c: clog, float: true },
  log2: { f: CR.log2, c: (a, b) => logTimes(a, b, Math.LOG2E), float: true },
  log10: { f: FD.log10, c: (a, b) => logTimes(a, b, Math.LOG10E), float: true },
  log1p: { f: glibcLog1p, c: clog1p, float: true },
  sin: { f: CR.sin, c: csinU, float: true },
  cos: { f: CR.cos, c: ccosU, float: true },
  tan: { f: CR.tan, c: ctanU, float: true },
  arcsin: { f: CR.asin, c: CF.arcsin, float: true },
  arccos: { f: CR.acos, c: CF.arccos, float: true },
  arctan: { f: CR.atan, c: CF.arctan, float: true },
  sinh: { f: FD.sinh, c: csinhU, float: true },
  cosh: { f: FD.cosh, c: ccoshU, float: true },
  tanh: { f: FD.tanh, c: ctanhU, float: true },
  arcsinh: { f: CR.asinh, c: CF.arcsinh, float: true },
  arccosh: { f: CR.acosh, c: CF.arccosh, float: true },
  arctanh: { f: CR.atanh, c: CF.arctanh, float: true },
  deg2rad: { f: (x) => (x * Math.PI) / 180, float: true },
  rad2deg: { f: (x) => (x * 180) / Math.PI, float: true },
  floor: { f: Math.floor, keepInt: true },
  ceil: { f: Math.ceil, keepInt: true },
  trunc: { f: Math.trunc, keepInt: true },
  rint: { f: roundHalfEven, float: true }, // (of ints: float16, float32 or float64, as NumPy's)
  fabs: { f: Math.abs, float: true },
  reciprocal: { f: (x) => 1 / x, c: crecip, c32: crecip32, keepInt: true },
  isnan: { f: (x) => +(x !== x), out: "bool", c: (a, b) => [+(a !== a || b !== b), 0] },
  isinf: { f: (x) => +(x === Infinity || x === -Infinity), out: "bool", c: (a, b) => [+(Math.abs(a) === Infinity || Math.abs(b) === Infinity), 0] },
  isfinite: { f: (x) => +Number.isFinite(x), out: "bool", c: (a, b) => [+(Number.isFinite(a) && Number.isFinite(b)), 0] },
  signbit: { f: signBit, out: "bool" },
  logical_not: { f: (x) => +(x === 0), out: "bool", c: (a, b) => [+(a === 0 && b === 0), 0] },
  invert: { f: (x) => -x - 1, keepInt: true },
});
// Complex exp, log, sin and cos without spurious overflow, cancellation or
// NaN (the systematic review's R2-NUM-F3: log(1.3e308+1.3e308j) and
// exp(710+pi/4 j) were inf, log(1+1e-8j).real 0, sin(711j) NaN+inf j).
// c * cosh(y) or c * sinh(y): through e^(|y|/2) when cosh(y) would overflow,
// and an exact zero c stays zero (signed) instead of 0 * inf = NaN.
// (m e^a, finite where the whole is though e^a alone is not)
function grown(m: number, a: number): number {
  if (a <= 709 || m === 0) return m && m * glibcExp(a);
  const e = glibcExp(a < 1418 ? a / 2 : 709);
  return a < 1418 ? m * e * e : m * e * e * glibcExp(a - 1418);
}
function hmul(c: number, y: number, f: "cosh" | "sinh"): number {
  if (c === 0 && Number.isFinite(y)) return f === "sinh" && y < 0 ? -c : c;
  const ay = Math.abs(y);
  if (ay < 709 || !Number.isFinite(ay)) return c * (f === "cosh" ? FD.cosh(y) : FD.sinh(y));
  const e = glibcExp(ay / 2);
  const v = ay < 1418 ? c * (e / 2) * e : grown(c, ay) / 2;
  return f === "sinh" && y < 0 ? -v : v;
}
// a * b = p + e exactly (Veltkamp split; no fma in JavaScript)
function twoProd(a: number, b: number): [number, number] {
  const p = a * b;
  const sp = (v: number) => { const c = 134217729 * v, hi = c - (c - v); return [hi, v - hi]; };
  const [ah, al] = sp(a), [bh, bl] = sp(b);
  return [p, ((ah * bh - p) + ah * bl + al * bh) + al * bl];
}
function cexp(a: number, b: number): [number, number] {
  // (a real argument keeps its zero imaginary part: exp(inf+0j) = inf+0j)
  if (b === 0) return [glibcExp(a), b];
  if (!finite(a, b)) return cexpNonFinite(a, b);
  return [grown(FD.cos(b), a), grown(FD.sin(b), a)];
}
function clog(a: number, b: number): [number, number] {
  const im = FD.atan2(b, a);
  let x = Math.abs(a), y = Math.abs(b);
  if (x < y) [x, y] = [y, x];
  if (!Number.isFinite(x) || x !== x || y !== y) return [glibcLog(FD.v8hypot(a, b)), im];
  if (x === 0) return [-Infinity, im];
  if (x > 2 ** 1000) return [glibcLog(FD.v8hypot(x / 4, y / 4)) + 2 * Math.LN2, im];
  if (x < 2 ** -1000) return [glibcLog(FD.v8hypot(x * 2 ** 600, y * 2 ** 600)) - 600 * Math.LN2, im];
  // near the unit circle log|z| = log1p(|z|^2 - 1) / 2, with x^2 + y^2 - 1
  // from error-free products (Dekker): it cancels (0.6+0.8j)
  if (x > 0.5 && x < 2 && y < 1) {
    const h = FD.v8hypot(x, y);
    if (h > 0.7 && h < 1.4) {
      const [xh, xl] = twoProd(x, x), [yh, yl] = twoProd(y, y);
      const t = xh - 1; // exact (Sterbenz)
      const s = t + yh, bb = s - t, err = (t - (s - bb)) + (yh - bb);
      return [glibcLog1p(s + (err + xl + yl)) / 2, im];
    }
  }
  return [glibcLog(FD.v8hypot(x, y)), im];
}

// The principal square root as C99 csqrt: the sign of the imaginary part
// follows b's sign bit (sqrt(-1-0j) = -1j), special values as C99, and
// scaling so that huge or tiny arguments neither overflow nor underflow.
function csqrt(a: number, b: number): [number, number] {
  if (b === Infinity || b === -Infinity) return [Infinity, b];
  if (a !== a) return [NaN, NaN];
  if (a === Infinity) return [Infinity, b !== b ? NaN : Object.is(b, -0) || b < 0 ? -0 : 0];
  if (a === -Infinity) return [b !== b ? NaN : 0, signBit(b) ? -Infinity : Infinity];
  if (b !== b) return [NaN, NaN];
  if (a === 0 && b === 0) return [0, b];
  const m = Math.max(Math.abs(a), Math.abs(b));
  // sqrt(z) = sqrt(z / 4^k) 2^k
  let s = 1;
  if (m > 1e300) (a *= 0.25), (b *= 0.25), (s = 2);
  else if (m < 1e-300) (a *= 2 ** 600), (b *= 2 ** 600), (s = 2 ** -300);
  const t = Math.sqrt((Math.abs(a) + FD.v8hypot(a, b)) / 2);
  const neg = b < 0 || Object.is(b, -0);
  return a >= 0 ? [s * t, s * (b / (2 * t))] : [(s * Math.abs(b)) / (2 * t), neg ? -s * t : s * t];
}
function roundHalfEven(x: number): number {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

// Tight loops for unary operations on real data: contiguous or strided.
const UN_EXPR: Record<string, string> = Obj.table({
  negative: "-v", positive: "v", absolute: "Math.abs(v)", square: "v * v", sqrt: "Math.sqrt(v)", cbrt: "FD.cbrt(v)",
  exp: "EXP(v)", exp2: "EXP2(v)", expm1: "FD.expm1(v)", log: "LOG(v)", log2: "CR.log2(v)", log10: "FD.log10(v)",
  log1p: "LOG1P(v)", sin: "CR.sin(v)", cos: "CR.cos(v)", tan: "CR.tan(v)", arcsin: "CR.asin(v)",
  arccos: "CR.acos(v)", arctan: "CR.atan(v)", sinh: "FD.sinh(v)", cosh: "FD.cosh(v)", tanh: "FD.tanh(v)",
  arcsinh: "CR.asinh(v)", arccosh: "CR.acosh(v)", arctanh: "CR.atanh(v)", floor: "Math.floor(v)", ceil: "Math.ceil(v)",
  trunc: "Math.trunc(v)", isnan: "+(v !== v)", isfinite: "+(v - v === 0)", isinf: "+(v === Infinity || v === -Infinity)",
  deg2rad: "v * (Math.PI / 180)", rad2deg: "v * (180 / Math.PI)", logical_not: "+(v === 0)",
});
const unKernels = new Map<string, any>();
function unaryKernel(op: string, contiguous: boolean): any {
  const key = op + contiguous;
  let k = unKernels.get(key);
  if (k === undefined) {
    if (!Object.hasOwn(UN_EXPR, op)) throw new Error(`no fast kernel for ${op}`);
    const body = contiguous
      ? `for (let i = 0; i < n; i++) { const v = ad[ao + i]; od[i] = ${UN_EXPR[op]}; if ((i & 1023) === 1023) POLL(); }`
      : `const nd = shape.length, last = nd - 1, L = shape[last], s = st[last];
         const idx = new Array(nd).fill(0);
         let p = ao, o = 0;
         for (;;) {
           let x = p;
           for (let i = 0; i < L; i++, x += s) { const v = ad[x]; od[o++] = ${UN_EXPR[op]}; if ((o & 1023) === 0) POLL(); }
           let d = nd - 2;
           for (; d >= 0; d--) { p += st[d]; if (++idx[d] < shape[d]) break; p -= st[d] * shape[d]; idx[d] = 0; }
           if (d < 0) return;
         }`;
    // (Stop polled every 1024 elements: a large array of slow functions stays interruptible)
    k = new Function("EXP", "LOG", "LOG1P", "FD", "POW", "CR", "EXP2", "POLL", "ad", "ao", "st", "shape", "od", "n", body).bind(null, glibcExp, glibcLog, glibcLog1p, FD, glibcPow, CR, glibcExp2, O.pollInterrupt);
    unKernels.set(key, k);
  }
  return k;
}

// (an int64 or uint64 result: computed exactly, wrapped as NumPy wraps,
// when an input or a result left the safe range (-(-2**63) is -2**63);
// an operation without an exact form refused there)
const UN_BIG: Record<string, (a: bigint) => bigint> = { negative: (a) => -a, positive: (a) => a, absolute: (a) => (a < 0n ? -a : a), square: (a) => a * a, invert: (a) => ~a };

// Scalar operators may signal overflow even where the corresponding ufunc wraps silently.
const scalarModes = { divide: "warn", over: "warn", under: "ignore", invalid: "warn" };
let printing = false; // (whether one of them is "print")
const scalarStatusText = { divide: "divide by zero", over: "overflow", under: "underflow", invalid: "invalid value" };
function scalarStatus(flag: keyof typeof scalarModes, label: string): void {
  const mode = scalarModes[flag], kind = scalarStatusText[flag];
  if (mode === "ignore") return;
  let held = fpHeld;
  while (held !== null && held.casts && label === "cast") held = held.outer;
  if (held !== null) {
    if (!held.found.some((e) => e[0] === flag && e[1] === label)) held.found.push([flag, label]);
    return;
  }
  const msg = `${kind} encountered in ${label}`;
  if (mode === "raise") raise(T.FloatingPointError, msg);
  if (mode === "call") raise(T.NameError, `python callback specified for ${kind} (in  ${label}) but no function found.`);
  if (mode === "log") raise(T.NameError, `log specified for ${kind} (in ${label}) but no object with write method found.`);
  if (mode === "print") {
    const stream = Obj.getattr(Obj.hooks.importModule("sys"), "__stderr__");
    Obj.callObj(Obj.getattr(stream, "write"), [`Warning: ${msg}\n`]);
  } else Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, T.RuntimeWarning, 1]);
}

// Whether np.errstate asks for anything but NumPy's default warnings: then an operation's floating-point errors are
// found from its operands and result (fpCheck), after it, and reported as the error state says.
// (a number stored as one element: too large for float32, or a NumPy number, not Python's own, too small for it)
function fpItem(v: any, parts: number[]): void {
  if (parts.some((n) => floatCastOverflow(D.float32, n))) return;
  if (parts.some((n) => Math.abs(f32(n)) < FP_TINY32 && f32(n) !== n) && pyScalar(v, true)?.dt) scalarStatus("under", "cast");
}
let fpWatch = false;
// The errors found while an operation works: it reports them once its result is stored. Each operation has a list of its
// own (fpCatch), put away with it however it ends, so that none sees another's; null, an error is reported at once.
type FpKind = keyof typeof scalarModes;
type FpFound = [FpKind, string][];
// (casts: errors "in cast" are not kept, as a reduction casts its start before it works)
type FpHeld = { found: FpFound; outer: FpHeld | null; casts: boolean };
let fpHeld: FpHeld | null = null;
function fpCatch(f: () => any, casts = false): [any, FpFound] {
  const outer = fpHeld, found: FpFound = [];
  fpHeld = { found, outer, casts };
  try {
    return [f(), found];
  } finally {
    fpHeld = outer;
  }
}
// (each once, in NumPy's order: a label's division by zero, overflow, underflow, then invalid value)
function fpSay(found: FpFound): void {
  for (const label of new Set(found.map((e) => e[1])))
    for (const kind of ["divide", "over", "under", "invalid"] as const) if (found.some((e) => e[0] === kind && e[1] === label)) scalarStatus(kind, label);
}
// (how many operations on 64-bit integers, wideScalarBinary, have reported for themselves, and how many Python numbers
// too large for float32: an operation compares the counts before and after it, and finds neither again)
let fpWides = 0, fpWeaks = 0;
const fpMark = (): [number, number] => [fpWides, fpWeaks + fpCasts];
const FP_TINY = 2 ** -1022, FP_TINY32 = 2 ** -126;
// a finite nonzero double as [m, e], m * 2**e exactly
function bigParts(x: number): [bigint, number] {
  let e = 0;
  if (Math.abs(x) < 2 ** -900) { x *= 2 ** 120; e -= 120; }
  while (Math.abs(x) >= 2 ** 60) { x *= 2 ** -60; e += 60; }
  while (!Number.isInteger(x)) { x *= 2 ** 30; e -= 30; }
  return [BigInt(x), e];
}
const sameBig = ([a, i]: [bigint, number], [b, j]: [bigint, number]): boolean => (i >= j ? a << BigInt(i - j) === b : a === b << BigInt(j - i));
const bigTimes = (x: number, y: number): [bigint, number] => {
  const [a, i] = bigParts(x), [b, j] = bigParts(y);
  return [a * b, i + j];
};
const bigPlus = ([a, i]: [bigint, number], [b, j]: [bigint, number]): [bigint, number] => (i >= j ? [(a << BigInt(i - j)) + b, j] : [a + (b << BigInt(j - i)), i]);
const FP_SMALL = new Set(["arctan2", "sin", "exp"]);
// (x itself for a tiny x: NumPy reports an underflow or not by the processor's instructions; here none)
const FP_SAME = new Set(["tan", "arcsin", "arctan", "arctanh", "sinh", "expm1", "log1p"]);
// (a complex function of growth g and angle t: exp(g + it), sinh and cosh, and sin and cos, whose angle is the real part)
const FP_CIRCULAR = new Set(["exp", "exp2", "expm1", "sinh", "cosh", "tanh", "sin", "cos", "tan"]);
const FP_POLES = new Set(["log", "log2", "log10", "log1p", "arctan", "arctanh"]);
// (f(x + iy) = r0 + i r1 of one of these: its flags; an underflow, which NumPy reports as the steps of the C library have
// one, from the result alone)
function fpComplexFunction(op: string, x: number, y: number, r0: number, r1: number, tiny: number, f: FpFlags): void {
  const low = (v: number) => v !== 0 && Math.abs(v) < tiny;
  if (op === "exp" ? finite(x, y) && (Math.abs(r0) < tiny || (Math.abs(r1) < tiny && y !== 0)) : low(r0) || low(r1) || (op === "log" && r0 === 0 && x !== 0 && y !== 0)) f.under = true;
  const inf = Math.abs(r0) === Infinity || Math.abs(r1) === Infinity;
  if (FP_POLES.has(op)) {
    if (inf && finite(x, y)) f.divide = true;
    return;
  }
  const own = op === "sin" || op === "cos" || op === "tan", g = own ? y : x, t = own ? x : y, exp = op === "exp" || op === "exp2";
  if (Math.abs(t) === Infinity) {
    if (op === "expm1" || exp && g !== -Infinity || (op === "tan" || op === "tanh" ? Math.abs(g) !== Infinity : !exp && g === g)) f.invalid = true;
  } else if (exp || op === "sinh" || op === "sin") {
    if (t !== t ? Number.isFinite(g) && (exp || g !== 0) : exp && g !== g && t !== 0) f.invalid = true;
  }
  if (inf && finite(x, y)) f.over = true;
  if (op === "expm1") {
    if (g === Infinity && t === 0) f.invalid = true;
    if (!Number.isFinite(t) && Number.isFinite(g) && FD.expm1(g) === Infinity) f.over = true;
  }
}
type FpFlags = { divide: boolean; over: boolean; under: boolean; invalid: boolean };
// (x op y = r in a loop whose smallest normal number is tiny: the flags the operation raises, as IEEE 754 has them; a
// quiet NaN operand raises none)
function fpFlags(op: string, x: number, y: number, r: number, tiny: number, f: FpFlags): void {
  if (op === "logaddexp" || op === "logaddexp2") {
    // (the larger plus log1p(exp(-|x - y|)), after an ordered comparison)
    const d = Math.abs(tiny === FP_TINY ? x - y : f32(x - y));
    if (x !== x || y !== y) f.invalid = true;
    else if (Number.isFinite(x) && Number.isFinite(y)) {
      if (d === Infinity || !Number.isFinite(r)) f.over = true;
      else if (d > (op === "logaddexp2" ? (tiny === FP_TINY ? 1022 : 126) : tiny === FP_TINY ? 708.3964185322641 : 87.33654475055310)) f.under = true;
    }
    return;
  }
  if (x !== x || y !== y) return;
  if (r !== r) {
    f.invalid = true;
    return;
  }
  const finite = Number.isFinite(x) && Number.isFinite(y);
  if (!finite) return;
  if (r === Infinity || r === -Infinity) {
    const pole = op === "true_divide" || op === "floor_divide" ? y === 0 : op === "power" || op === "float_power" || op === "reciprocal" || op.startsWith("log") ? x === 0 || op === "log1p" : op === "arctanh";
    if (op === "deg2rad") return; // (x * (pi / 180), which no finite x overflows)
    if (pole) f.divide = true;
    else f.over = true;
    return;
  }
  // (float32's sine and cosine square x, and its exponential reads a subnormal x as an underflow)
  if (tiny === FP_TINY32 && x !== 0 && (op === "exp" ? Math.abs(x) < tiny : (op === "sin" || op === "cos") && x * x < tiny)) f.under = true;
  if (Math.abs(r) >= tiny || x === 0) return;
  // (tiny and rounded; a function of the C library reports it exact or not)
  if (FP_SMALL.has(op)) f.under = true;
  else if (FP_SAME.has(op)) f.under ||= r !== x;
  else if (op === "exp2") f.under ||= r === 0 || !Number.isInteger(x);
  else if (op === "power" || op === "float_power") {
    if (y === 2) fpFlags("square", x, 0, r, tiny, f);
    else if (y === 1) f.under ||= op === "float_power"; // (power's: fpFind)
    else f.under ||= r === 0 || tiny === FP_TINY || Math.pow(x, y) !== r;
  }
  else if (op === "hypot") f.under ||= y !== 0;
  else if (op === "deg2rad" || op === "rad2deg") {
    const by = op === "deg2rad" ? Math.PI / 180 : 180 / Math.PI;
    if (r === 0 || !sameBig(bigTimes(x, tiny === FP_TINY ? by : f32(by)), bigParts(r))) f.under = true;
  } else if (op === "multiply" || op === "square") {
    if ((op === "square" || y !== 0) && (r === 0 || !sameBig(bigTimes(x, op === "square" ? x : y), bigParts(r)))) f.under = true;
  } else if (op === "true_divide") {
    if (r === 0 || !sameBig(bigTimes(r, y), bigParts(x))) f.under = true;
  } else if (op === "reciprocal") {
    if (r === 0 || !sameBig(bigTimes(r, x), [1n, 0])) f.under = true;
  }
}
const fpFresh = (): FpFlags => ({ divide: false, over: false, under: false, invalid: false });
// (the arithmetic of a loop in double or single precision, each operation's flags noted in f)
function fpArith(single: boolean, f: FpFlags) {
  const cast = single ? f32 : (v: number) => v, tiny = single ? FP_TINY32 : FP_TINY;
  const note = (op: string, u: number, v: number, w: number): number => (fpFlags(op, u, v, w, tiny, f), w);
  return {
    add: (u: number, v: number) => note("add", u, v, cast(u + v)),
    mul: (u: number, v: number) => note("multiply", u, v, cast(u * v)),
    div: (u: number, v: number) => note("true_divide", u, v, cast(u / v)),
    // (u v + w rounded once)
    fused: (u: number, v: number, w: number): number => {
      const t = (single ? fma32 : fma64)(u, v, w);
      if (u !== u || v !== v || w !== w) return t;
      if (t !== t) f.invalid = true;
      else if (![u, v, w].every(Number.isFinite)) return t;
      else if (!Number.isFinite(t)) f.over = true;
      else if (Math.abs(t) < tiny && u !== 0 && v !== 0 && !sameBig(bigPlus(bigTimes(u, v), bigParts(w)), bigParts(t))) f.under = true;
      return t;
    },
    // (whether |u| >= |v|: an ordered comparison, invalid of a NaN)
    ge: (u: number, v: number) => {
      if (u !== u || v !== v) f.invalid = true;
      return Math.abs(u) >= Math.abs(v);
    },
  };
}
// (a complex quotient's errors, by NumPy's loop: Smith's algorithm; reciprocal's, which leaves the numerator out)
function fpComplexDivide(op: string, x: [number, number], y: [number, number], single: boolean, f: FpFlags): void {
  const { add, mul, div, ge } = fpArith(single, f);
  if (op === "reciprocal") {
    const [a, b] = ge(x[0], x[1]) ? x : [x[1], x[0]];
    const r = div(b, a), d = add(a, mul(b, r));
    div(1, d);
    div(r, d);
    return;
  }
  const big = ge(y[0], y[1]);
  if (big && y[0] === 0 && y[1] === 0) {
    div(x[0], 0);
    div(x[1], 0);
    return;
  }
  const [a, b] = big ? y : [y[1], y[0]], rat = div(b, a), scl = div(1, add(a, mul(b, rat)));
  mul(big ? add(x[0], mul(x[1], rat)) : add(mul(x[0], rat), x[1]), scl);
  mul(big ? add(x[1], -mul(x[0], rat)) : add(mul(x[1], rat), -x[0]), scl);
}
function fpReport(f: FpFlags, label: string): void {
  if (f.divide) scalarStatus("divide", label);
  if (f.over) scalarStatus("over", label);
  if (f.under) scalarStatus("under", label);
  if (f.invalid) scalarStatus("invalid", label);
}
// Report the floating-point errors of op of x (and y) with result r, only where the mask is true; since: fpMark, before it.
function fpCheck(op: string, label: string, x: any, y: any, r: any, mask: any, since: [number, number]): void {
  if (fpWides !== since[0]) return;
  if (fpWeaks + fpCasts === since[1]) fpWeak(x, y, r);
  const f = fpFresh();
  fpFind(op, x, y, r, mask, f, label.startsWith("scalar ") || (op === "power" && label === "accumulate"));
  fpReport(f, label);
}
// (a Python number cast to the float32 or complex64 of the operation: too large for it, it is reported first. An array's
// float or complex partner was reported as it was cast)
function fpWeak(x: any, y: any, r: any): void {
  const arrays = x instanceof NDArray || y instanceof NDArray;
  let dt: DType | null | undefined;
  for (const v of [x, y]) {
    if (v instanceof NDArray || (arrays && typeof v !== "bigint") || (typeof v === "number" && Math.abs(v) < 2 ** 127)) continue;
    const w = pyScalar(v, true);
    if (w === null || w.dt !== null) continue;
    dt ??= r instanceof NDArray ? r.dt : pyScalar(r, true)?.dt;
    if (dt !== D.float32 && dt !== D.complex64) return;
    if (!floatCastOverflow(D.float32, w.v) && w.im !== undefined) floatCastOverflow(D.float32, w.im);
  }
}
// (scalar: of the operators of NumPy's numbers, which compute apart from its loops)
function fpFind(op: string, x: any, y: any, r: any, mask: any, f: FpFlags, scalar = false): void {
  if ([x, y, r].some((v) => v instanceof StrArray || v instanceof ObjArray)) return;
  const one = y === undefined || y === null;
  const A = operand(x).arr, B = one ? A : operand(y).arr, R = operand(r).arr, M = mask === null ? null : asarray(mask);
  if (!("bifcu".includes(A.dt.kind) && "bifcu".includes(B.dt.kind))) return;
  const shape = M ? broadcastShapes(R.shape, M.shape) : R.shape;
  const sa = bstrides(A, shape), sb = bstrides(B, shape), sr = bstrides(R, shape), sm = M ? bstrides(M, shape) : sa;
  // (an operand of double precision computes in it, though an in-place result is stored in single)
  const wide = (v: any): boolean => {
    const d = v instanceof NDArray ? v.dt : pyScalar(v, true)?.dt;
    return !!d && (d === D.float64 || d === D.complex128 || (d.isInt && d.itemsize >= 4));
  };
  const single = (R.dt === D.float32 || R.dt === D.complex64) && !wide(x) && (one || !wide(y)), tiny = single ? FP_TINY32 : FP_TINY;
  const cast = single ? f32 : (v: number) => v;
  const ints = R.dt.isInt || R.dt.kind === "b";
  const lowest = R.dt.isInt && R.dt.kind === "i" ? -(2 ** (8 * R.dt.itemsize - 1)) : NaN;
  const ad = A.data, bd = B.data, rd = R.data, { add, mul, div, fused } = fpArith(single, f);
  const each = (p: number, q: number, k: number) => {
    if (ints) {
      const u = ad[p], v = bd[q];
      if (op === "reciprocal") { if (u === 0) f.divide = f.invalid = true; }
      else if (op === "floor_divide" || op === "remainder" || op === "fmod") {
        if (v === 0) f.divide = true;
        else if (op === "floor_divide" && v === -1 && u === lowest) f.over = true;
      }
      return;
    }
    const x0 = cast(A.dt.cplx ? ad[2 * p] : ad[p]), y0 = cast(B.dt.cplx ? bd[2 * q] : bd[q]);
    if (!R.dt.cplx) {
      if (A.dt.cplx || B.dt.cplx) return;
      fpFlags(op, x0, one ? 0 : y0, rd[k], tiny, f);
      // (x ** 1.0 copies x where one exponent serves the whole loop; else pow computes it, and reports a subnormal x)
      if (op === "power" && y0 === 1 && x0 !== 0 && Math.abs(x0) < tiny && (scalar ? !single || !Number.isInteger(Math.log2(Math.abs(x0))) : !(B.size === 1 || sb[shape.length - 1] === 0))) f.under = true;
      if (op === "floor_divide" && Number.isFinite(x0) && Number.isFinite(y0) && y0 !== 0) {
        // (NumPy's: (x - x % y) / y, and x / y for the zero's sign)
        const m = x0 % y0, q = div(cast(x0 - m), y0);
        if (q === 0 && (m === 0 || m < 0 === y0 < 0)) div(x0, y0);
        if (Math.abs(q) === Infinity) f.invalid = true; // (its difference from its floor)
      }
      return;
    }
    const x1 = A.dt.cplx ? cast(ad[2 * p + 1]) : 0, y1 = one ? 0 : B.dt.cplx ? cast(bd[2 * q + 1]) : 0;
    const r0 = rd[2 * k], r1 = rd[2 * k + 1];
    if (op === "true_divide" || op === "reciprocal") return fpComplexDivide(op, [x0, x1], [y0, y1], single, f);
    if (op === "multiply" || op === "square") {
      const [u, v] = op === "square" ? [x0, x1] : [y0, y1];
      if (!scalar) {
        // (the loop multiplies by x's imaginary part, then fuses the other product and the sum)
        fused(x0, u, -mul(x1, v));
        fused(x0, v, mul(x1, u));
        return;
      }
      add(mul(x0, u), -mul(x1, v));
      add(mul(x0, v), mul(x1, u));
      return;
    }
    if (FP_CIRCULAR.has(op) || FP_POLES.has(op)) return fpComplexFunction(op, x0, x1, r0, r1, tiny, f);
    const nan = (u: number, v: number) => u !== u || v !== v;
    if (op === "power" || op === "float_power") {
      // (cpow, exp(y log x): a NaN exponent, or an infinite one whose product with log x has a NaN)
      // (a NaN only in its imaginary part raises none for a finite number. |x| is taken as 1 only for 1, -1, 1j and -1j:
      // log keeps the digits a rounded |x| loses)
      if ((y0 !== y0 && (y1 === 0 || (x0 === 0 && x1 === 0) || Math.abs(x0) === Infinity || Math.abs(x1) === Infinity)) || (y0 === y0 && y1 !== y1 && !(Number.isFinite(x0) && Number.isFinite(x1)))) f.invalid = true;
      else if (y0 === y0 && y1 === y1 && (x0 !== 0 || x1 !== 0) && (Math.abs(y0) === Infinity || Math.abs(y1) === Infinity)) {
        const u = Math.log(Math.hypot(x0, x1)) || (x0 !== 0 && x1 !== 0 ? 1e-17 : 0), v = Math.atan2(x1, x0);
        if (nan(y0 * u - y1 * v, y0 * v + y1 * u)) f.invalid = true;
      }
    }
    if (nan(x0, x1) || (!one && nan(y0, y1))) return;
    if (nan(r0, r1)) f.invalid = true;
    if (![x0, x1, one ? 0 : y0, y1].every(Number.isFinite)) return;
    const zero = op === "power" || op === "float_power" ? x0 === 0 && x1 === 0 : false;
    if (zero && (Math.abs(r0) === Infinity || Math.abs(r1) === Infinity)) f.divide = true;
    else if (Math.abs(r0) === Infinity || Math.abs(r1) === Infinity || (r0 !== r0 && !zero)) f.over = true;
  };
  if (M) loop3(shape, sa, A.offset, sb, B.offset, sm, M.offset, (p, q, m, k) => { if (M.data[m]) each(p, q, fpAt(shape, sr, R.offset, k)); });
  else if (R.isC()) loop2(shape, sa, A.offset, sb, B.offset, (p, q, k) => each(p, q, R.offset + k));
  else loop2(shape, sa, A.offset, sb, B.offset, (p, q, k) => each(p, q, fpAt(shape, sr, R.offset, k)));
}
// (the storage position of the k-th element in C order)
function fpAt(shape: number[], st: number[], offset: number, k: number): number {
  for (let d = shape.length - 1; d >= 0; d--) {
    offset += (k % shape[d]) * st[d];
    k = Math.floor(k / shape[d]);
  }
  return offset;
}
// (a cast's errors: a finite number infinite in float32, or below its normal numbers and rounded)
// (the arrays operand() made of a Python number, whose conversion reports an overflow but no underflow, as NumPy's)
const fpSoft = new WeakSet<NDArray>();
let fpCasts = 0; // (how many casts have reported: an operation's own look is left out where its copy reported already)
function fpNarrowed(v: number, f: FpFlags): number {
  const c = f32(v);
  if (c !== v && Number.isFinite(v)) {
    if (!Number.isFinite(c)) f.over = true;
    else if (Math.abs(c) < FP_TINY32) f.under = true;
  }
  return c;
}
const fpNarrows = (from: DType, to: DType): boolean => (from === D.float64 || from === D.complex128) && (to === D.float32 || to === D.complex64);
function fpCast(x: any, r: any, label = castLabel): void {
  if (!(x instanceof NDArray) || !(r instanceof NDArray) || !fpNarrows(x.dt, r.dt)) return;
  // (an operator reports its Python number itself: fpWeak)
  const soft = fpSoft.has(x);
  if (soft && label !== "cast") return;
  const f = fpFresh(), w = x.dt.cplx ? 2 : 1, parts = r.dt.cplx ? w : 1;
  loop1(x.shape, x.strides, x.offset, (p) => {
    for (let i = 0; i < parts; i++) fpNarrowed(x.data[w * p + i], f);
  });
  if (soft) f.under = false;
  if (f.over || f.under) fpCasts++;
  fpReport(f, label);
}
// (value stored in a float32 or complex64 array: its numbers' errors, reported before any is stored, as NumPy converts a
// number or a list first. False for a value holding anything else, whose array's cast reports)
function fpStored(dt: DType, value: any): boolean {
  if (dt !== D.float32 && dt !== D.complex64) return false;
  const items: [any, number[]][] = [];
  const walk = (v: any): boolean => {
    if (Array.isArray(v)) return v.every(walk);
    const w = typeof v === "bigint" || v instanceof NDArray || v instanceof PyComplex && !dt.cplx ? null : pyScalar(v);
    if (w === null) return false;
    return items.push([v, w.im === undefined ? [w.v] : [w.v, w.im]]) > 0;
  };
  if (!walk(value)) return false;
  for (const [v, parts] of items) fpItem(v, parts);
  return true;
}
// (a determinant's, a length's: an infinite result of operands without one overflowed, a NaN of operands without one is
// invalid)
function fpFold(label: string, r: any, xs: any[]): void {
  if ([r, ...xs].some((v) => v instanceof StrArray || v instanceof ObjArray)) return;
  const seen = (v: any): [boolean, boolean] => {
    const a = operand(v).arr;
    let nan = false, inf = false;
    if (a.dt.kind !== "f" && !a.dt.cplx) return [false, false];
    loop1(a.shape, a.strides, a.offset, (p) => {
      for (const c of a.dt.cplx ? [a.data[2 * p], a.data[2 * p + 1]] : [a.data[p]]) {
        if (c !== c) nan = true;
        else if (c === Infinity || c === -Infinity) inf = true;
      }
    });
    return [nan, inf];
  };
  const [nan, inf] = seen(r);
  if (!nan && !inf) return;
  const ins = xs.map(seen);
  const noInf = !ins.some((v) => v[1]), noNan = !ins.some((v) => v[0]);
  fpReport({ divide: false, over: noInf && (inf || (nan && noNan)), under: false, invalid: nan && noNan }, label);
}
// (a run's sum by NumPy's pairwise order, its errors noted in f)
function fpPairwise(v: number[], o: number, n: number, add: (u: number, v: number) => number): number {
  if (n < 8) {
    let t = 0;
    for (let i = 0; i < n; i++) t = add(t, v[o + i]);
    return t;
  }
  if (n <= 128) {
    const r = v.slice(o, o + 8);
    let i = 8;
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] = add(r[j], v[o + i + j]);
    let t = add(add(add(r[0], r[1]), add(r[2], r[3])), add(add(r[4], r[5]), add(r[6], r[7])));
    for (; i < n; i++) t = add(t, v[o + i]);
    return t;
  }
  let h = n >> 1;
  h -= h % 8;
  return add(fpPairwise(v, o, h, add), fpPairwise(v, o + h, n - h, add));
}
// A sum's or product's errors: op, add or multiply, over x's axes (null, all) from start (a complex number's parts, or
// null), where the mask (of x's shape, or null) is true, with result r. A product is taken again step by step; a sum
// only where its result is no finite number, as an infinity met on the way stays
function fpReduce(op: "add" | "multiply", x: NDArray, axes: number[] | null, r: any, start: number[] | null, mask: NDArray | null): void {
  const out = operand(r).arr, rt = out.dt, cplx = rt.cplx, single = rt === D.float32 || rt === D.complex64;
  if (rt.kind !== "f" && !cplx) return;
  const f = fpFresh(), nd = x.ndim, w = x.dt.cplx ? 2 : 1, d = x.data, { add, mul } = fpArith(single, f);
  // (every element is cast, those the mask leaves out too)
  if (fpNarrows(x.dt, rt)) loop1(x.shape, x.strides, x.offset, (p) => {
    for (let i = 0; i < w; i++) fpNarrowed(d[w * p + i], f);
  });
  const cast = single ? f32 : (v: number) => v;
  const re = (p: number) => cast(d[w * p]), im = (p: number) => (w === 2 ? cast(d[2 * p + 1]) : 0);
  const ax = axes === null ? x.shape.map((_, i) => i) : [...axes].sort((u, v) => u - v), keep = x.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  // (the reduced elements in memory order)
  const order = [...ax].sort((u, v) => Math.abs(x.strides[v]) - Math.abs(x.strides[u]) || u - v);
  const shape = order.map((i) => x.shape[i]), st = order.map((i) => x.strides[i]), kshape = keep.map((i) => x.shape[i]), kst = keep.map((i) => x.strides[i]);
  const ms = mask === null ? st : order.map((i) => mask.strides[i]), kms = mask === null ? kst : keep.map((i) => mask.strides[i]), md = mask === null ? null : mask.data;
  const results: number[] = [];
  if (op === "add") {
    let bad = false;
    loop1(out.shape, out.strides, out.offset, (p) => {
      for (let i = 0; i < (cplx ? 2 : 1); i++) {
        const v = out.data[cplx ? 2 * p + i : p];
        results.push(v);
        if (!Number.isFinite(v)) bad = true;
      }
    });
    if (!bad) return fpReport(f, "reduce");
  }
  const note = (v: number, vs: number[], t: number) => {
    // (v, the sum of vs, taken again as t: an infinity from finite numbers overflowed, a NaN from none is invalid)
    if (Number.isFinite(v)) return;
    const g = fpFresh(), arith = fpArith(single, g);
    let s = t;
    if (inner) s = arith.add(s, fpPairwise(vs, 0, vs.length, arith.add));
    else for (const e of vs) s = arith.add(s, e);
    if (g.over || ([t, ...vs].every(Number.isFinite))) f.over = true;
    if (v !== v && (g.invalid || ![t, ...vs].some((e) => e !== e))) f.invalid = true;
  };
  const inner = md === null && (ax.length === nd || (ax.length === 1 && ax[0] === nd - 1));
  loop2(kshape, kst, x.offset, kms, mask === null ? 0 : mask.offset, (p0, m0, k) => {
    const [s0, s1] = start ?? [NaN, NaN];
    if (op === "add") {
      const parts = cplx ? 2 : 1;
      for (let i = 0; i < parts; i++) {
        if (Number.isFinite(results[parts * k + i])) continue;
        const vs: number[] = [];
        loop2(shape, st, p0, ms, m0, (p, q) => {
          if (md === null || md[q]) vs.push(i ? im(p) : re(p));
        });
        note(results[parts * k + i], vs, start === null ? 0 : i ? s1 : s0);
      }
      return;
    }
    let first = start === null, a = first ? 1 : s0, b = first ? 0 : s1;
    loop2(shape, st, p0, ms, m0, (p, q) => {
      if (md !== null && !md[q]) return;
      const u = re(p), v = im(p);
      if (first) [a, b, first] = [u, v, false];
      else if (cplx) [a, b] = [add(mul(a, u), -mul(b, v)), add(mul(a, v), mul(b, u))];
      else a = mul(a, u);
    });
  });
  fpReport(f, "reduce");
}
// (a running sum's or product's: each partial result from the one before it. Its elements are cast first)
function fpAccumulate(op: "add" | "multiply", x: NDArray, axis: any, r: any): void {
  const out = asarray(r);
  if (out.dt.kind !== "f" && !out.dt.cplx) return;
  if (axis === null) x = ravel(x);
  const ax = axis === null ? 0 : axisInt(axis);
  fpCast(x, out, "cast");
  if (x.ndim === 0) x = ravel(x);
  const t = moveAxisToEnd(x, normAxis(ax, x.ndim)), o = moveAxisToEnd(out, normAxis(ax, out.ndim)), n = o.shape[o.ndim - 1];
  if (n < 2) return;
  const part = (a: NDArray, from: number): NDArray => new NDArray(a.dt, a.data, [...a.shape.slice(0, -1), n - 1], a.strides, a.offset + from * a.strides[a.ndim - 1]);
  const f = fpFresh();
  fpFind(op, part(o, 0), part(t, 1), part(o, 1), null, f);
  fpReport(f, "accumulate");
}
// The errors of r, a matrix product of a and b (dot: of np.dot's). A dot product and np.dot's scaling by a lone element
// are computed again in the kernels' own order (dotReal's, dotComplex's, vectorProducts'), each operation looked at. Of
// any other product r tells: a finite sum had no overflow and no invalid operation, and of finite numbers a sum that is
// not finite overflowed. A fused multiply-add rounds once, so that a product too small for a normal number is an
// underflow only where its sum is too. In a matrix times a vector the order of the sum depends on the shape: there an
// underflow is reported only if any order has one
function fpProducts(label: string, a: NDArray, b: NDArray, r: NDArray, dot = false): void {
  const dt = promote(a.dt, b.dt), cplx = dt.cplx;
  if ((dt.kind !== "f" && !cplx) || a.size === 0 || b.size === 0 || a.ndim === 0 || b.ndim === 0) return;
  const single = dt === D.float32 || dt === D.complex64, tiny = single ? FP_TINY32 : FP_TINY, cast = single ? f32 : (v: number) => v;
  const look = (x: NDArray): [number, number] => {
    let hi = 0, lo = Infinity;
    const w = x.dt.cplx ? 2 : 1;
    loop1(x.shape, x.strides, x.offset, (p) => {
      for (let i = 0; i < w; i++) {
        const v = Math.abs(x.data[w * p + i]);
        if (!(v <= hi)) hi = v !== v || v === Infinity ? Infinity : v;
        if (v < lo && v !== 0) lo = v;
      }
    });
    return [hi, lo];
  };
  // (views, which keep a vector's stride)
  const A = a.ndim === 1 ? new NDArray(a.dt, a.data, [1, a.shape[0]], [a.size * a.strides[0], a.strides[0]], a.offset) : a, B = b.ndim === 1 ? new NDArray(b.dt, b.data, [b.shape[0], 1], [b.strides[0], b.strides[0]], b.offset) : b;
  const n = A.shape[A.ndim - 2], m = A.shape[A.ndim - 1], p = B.shape[B.ndim - 1], c = cplx ? 2 : 1;
  const [ha, la] = look(A), [hb, lb] = look(B);
  // (most products can't leave the normal numbers: nothing to look for)
  const large = !(ha * hb * m * c < (single ? 2 ** 127 : 2 ** 1022)), small = scalarModes.under !== "ignore" && la * lb < tiny;
  if (!large && !small) return;
  const f = fpFresh(), { add, mul, fused } = fpArith(single, f);
  const exact = (x: number, y: number, r: number): boolean => (r === 0 ? x === 0 || y === 0 : sameBig(bigTimes(x, y), bigParts(r)));
  const w0 = A.dt.cplx ? 2 : 1, w1 = B.dt.cplx ? 2 : 1, ad = A.data, bd = B.data, rd = r.data;
  const batch = broadcastShapes(A.shape.slice(0, -2), B.shape.slice(0, -2)), nb = batch.length;
  const Ab = bstrides(new NDArray(A.dt, ad, A.shape.slice(0, -2), A.strides.slice(0, -2), A.offset), batch), Bb = bstrides(new NDArray(B.dt, bd, B.shape.slice(0, -2), B.strides.slice(0, -2), B.offset), batch);
  const si = A.strides[A.ndim - 2], sk = A.strides[A.ndim - 1], tk = B.strides[B.ndim - 2], tj = B.strides[B.ndim - 1];
  const rb = r.strides.slice(0, nb), ri = a.ndim === 1 ? 0 : r.strides[nb], rj = b.ndim === 1 ? 0 : r.strides[r.ndim - 1];
  const lone = n === 1 && p === 1, vector = (n === 1) !== (p === 1), mv = p === 1, outs = n * p;
  // (an operand of another dtype is cast first, contiguous)
  const step = (x: NDArray, s: number) => (x.dt === dt ? s : 1), s0 = step(a, sk), s1 = step(b, tk);
  const blas = dot || (m > 1 && s0 >= 1 && s1 >= 1), unit = (s0 === 1 || (dot && s0 <= 0)) && (s1 === 1 || (dot && s1 <= 0));
  const re = (d: any, w: number, u: number) => cast(d[w * u]), im = (d: any, w: number, u: number) => (w === 2 ? cast(d[2 * u + 1]) : 0);
  // (dotReal's and dotComplex's sums: of the products g(k), blocks fused into the parts of four registers, then the rest)
  const registers = (g: (k: number) => [number, number], w: number): number => {
    const all = 4 * w, n1 = m - (m % all), L = new Array(all).fill(0);
    if (!n1) return 0;
    for (let k = 0; k < n1; k++) L[k % all] = fused(...g(k), L[k % all]);
    const h = w / 2, half = (q: number, i: number) => add(L[q * w + i], L[q * w + i + h]);
    if (cplx) {
      const lane = (i: number) => add(add(L[i], L[i + w]), add(L[i + 2 * w], L[i + 3 * w]));
      return single ? add(add(lane(0), lane(2)), add(lane(1), lane(3))) : add(lane(0), lane(1));
    }
    const lane = (i: number) => add(add(half(0, i), half(1, i)), add(half(2, i), half(3, i)));
    return single ? add(add(lane(0), lane(1)), add(lane(2), lane(3))) : add(lane(0), lane(1));
  };
  const real = (x: number, y: number): void => {
    const g = (k: number): [number, number] => [re(ad, 1, x + k * sk), re(bd, 1, y + k * tk)], q = (k: number) => mul(...g(k));
    let k = 0, s = 0, t = 0;
    if (!blas) {
      for (; k < m; k++) s = add(s, q(k));
      return;
    }
    // (float32's sums are kept in double precision, rounded last)
    const wide = (u: number, v: number): number => {
      if (u === u && v === v && u + v !== u + v) f.invalid = true;
      return u + v;
    };
    if (unit) {
      s = registers(g, single ? 8 : 4);
      k = m - (m % (single ? 32 : 16));
      if (!single) for (; k < m; k++) s = add(s, q(k));
      else {
        for (; k < m; k++) t = wide(t, q(k));
        fpNarrowed(wide(t, s), f);
      }
    } else if (single) {
      for (; k + 1 < m; k += 2) s = wide(s, add(q(k), q(k + 1)));
      fpNarrowed(k < m ? wide(s, q(k)) : s, f);
    } else {
      for (; k + 3 < m; k += 4) {
        s = add(s, add(q(k), q(k + 2)));
        t = add(t, add(q(k + 1), q(k + 3)));
      }
      for (; k < m; k++) s = add(s, q(k));
      add(s, t);
    }
  };
  const complex = (x: number, y: number): void => {
    const x0 = (k: number) => re(ad, w0, x + k * sk), x1 = (k: number) => im(ad, w0, x + k * sk), y0 = (k: number) => re(bd, w1, y + k * tk), y1 = (k: number) => im(bd, w1, y + k * tk);
    if (!blas || m > 10_000) {
      for (let k = 0, s = 0, t = 0; k < m; k++) {
        s = add(s, add(mul(x0(k), y0(k)), -mul(x1(k), y1(k))));
        t = add(t, add(mul(x0(k), y1(k)), mul(x1(k), y0(k))));
      }
      return;
    }
    const w = single ? 4 : 2, d = [[x0, y0], [x1, y1], [x0, y1], [x1, y0]].map(([u, v]) => {
      let s = unit ? registers((k) => [u(k), v(k)], w) : 0;
      for (let k = unit ? m - (m % (4 * w)) : 0; k < m; k++) s = add(s, mul(u(k), v(k)));
      return s;
    });
    add(add(d[0], -d[1]), mul(add(d[2], d[3]), 0));
  };
  const scaled = (x: number, y: number): void => {
    // (NumPy's product of two lone elements, and its axpy, which does nothing for a zero scale)
    const [md, wm, pm, sm, xd, wx, px] = mv ? [ad, w0, x, step(a, si), bd, w1, y] : [bd, w1, y, step(b, tj), ad, w0, x], s = mv ? si : tj;
    const dr = re(xd, wx, px), di = im(xd, wx, px), n1 = cplx && outs > 1 && sm <= 1 ? outs - (outs % (single ? 32 : 16)) : 0;
    if (outs > 1 && dr === 0 && di === 0) return;
    for (let j = 0; j < outs; j++) {
      const xr = re(md, wm, pm + j * s), xi = im(md, wm, pm + j * s);
      if (!cplx) mul(xr, dr);
      else if (j < n1) {
        fused(xi, -di, mul(xr, dr));
        fused(xr, di, mul(xi, dr));
      } else {
        add(mul(dr, xr), -mul(di, xi));
        add(mul(dr, xi), mul(di, xr));
      }
    }
  };
  loop2(batch, Ab, A.offset, Bb, B.offset, (p0, q0, bk) => {
    if (m === 1 && dot && (n === 1 || p === 1)) return scaled(p0, q0);
    if (lone) return (cplx ? complex : real)(p0, q0);
    const o = fpAt(batch, rb, r.offset, bk);
    for (let i = 0; i < n; i++) for (let j = 0; j < p; j++) {
      const x = p0 + i * si, y = q0 + j * tj;
      for (let e = 0; e < c; e++) {
        // (the real part, then the imaginary part: two products to each term)
        const term = (k: number, g: number): [number, number] => {
          const u = x + k * sk, v = y + k * tk;
          if (!cplx) return [re(ad, 1, u), re(bd, 1, v)];
          return e === 0 ? (g === 0 ? [re(ad, w0, u), re(bd, w1, v)] : [-im(ad, w0, u), im(bd, w1, v)]) : g === 0 ? [re(ad, w0, u), im(bd, w1, v)] : [im(ad, w0, u), re(bd, w1, v)];
        };
        const v = rd[c * (o + i * ri + j * rj) + e];
        if (large && !Number.isFinite(v)) {
          let nan = false, inf = false, t = 0, s = 0, over = false, invalid = false;
          for (let k = 0; k < m; k++) for (let g = 0; g < c; g++) {
            const [x, y] = term(k, g), q = Number.isFinite(x) && Number.isFinite(y);
            if (x !== x || y !== y) nan = true;
            else if (!q) inf = true;
            // (an infinite operand or a NaN: the sum in order, as far as it is a number)
            if (s !== s) continue;
            t = cast(s + x * y);
            if (!Number.isFinite(t) && x === x && y === y) {
              if (q && Number.isFinite(s)) t = (single ? fma32 : fma64)(x, y, s);
              if (t !== t) invalid = true;
              else if (q && Number.isFinite(s) && !Number.isFinite(t)) over = true;
            }
            s = t;
          }
          if (over || !(nan || inf)) f.over = true;
          if (nan ? invalid : v !== v) f.invalid = true;
        }
        if (small && !f.under) {
          let hit = false, s = 0;
          for (let k = 0; k < m && Math.abs(s) < tiny; k++) for (let g = 0; g < c && Math.abs(s) < tiny; g++) {
            const [u, v] = term(k, g), t = cast(u * v);
            if (u !== 0 && v !== 0 && Math.abs(t) < tiny && !exact(u, v, t)) hit = true;
            if (!(Math.abs(t) < tiny)) s = Infinity;
            else s = cast(s + t);
            if (hit && !vector) s = Infinity;
          }
          // (a vector's: every product was looked at, and none was a normal number)
          if (hit && (!vector || Math.abs(s) < tiny)) f.under = true;
        }
      }
    }
  });
  fpReport(f, label);
}
function matmulWatched(a: any, b: any): any {
  const r = matmul(a, b);
  if (fpWatch) fpProducts("matmul", operand(a).arr, operand(b).arr, operand(r).arr);
  return r;
}
// (fpCheck, a divmod's two results together)
function fpPairs(op: string, label: string, x: any, y: any, r: any, since: [number, number]): void {
  if (op !== "divmod") return fpCheck(op, label, x, y, r, null, since);
  if (fpWides !== since[0]) return;
  const f = fpFresh();
  fpFind("floor_divide", x, y, r[0], null, f);
  fpFind("remainder", x, y, r[1], null, f);
  fpReport(f, label);
}
// Whether an element of a and one of b, of wa and wb places each, overlap: the starts of a's runs and of b's in order, met
// in one pass
function rangesMeet(a: { shape: number[]; strides: number[]; offset: number; dt: any }, wa: number, b: typeof a, wb: number): boolean {
  const runs = (x: typeof a, w: number): [Float64Array, number] => {
    // (the axes from the shortest step on, each turned forwards; those that follow on without a gap make the run longer)
    let start = x.offset * w, run = w;
    const axes = x.shape.map((n, i) => [n, x.strides[i] * w]).filter(([n, s]) => n > 1 && s !== 0);
    for (const ax of axes) if (ax[1] < 0) {
      start += ax[1] * (ax[0] - 1);
      ax[1] = -ax[1];
    }
    axes.sort((p, q) => p[1] - q[1]);
    let first = 0;
    for (; first < axes.length && axes[first][1] <= run; first++) run += axes[first][1] * (axes[first][0] - 1);
    let at = Float64Array.of(start);
    for (const [n, s] of axes.slice(first)) {
      admitWork(8 * at.length * n, "shares_memory");
      const more = new Float64Array(at.length * n);
      for (let k = 0, o = 0; k < n; k++) for (let i = 0; i < at.length; i++) more[o++] = at[i] + k * s;
      at = more;
    }
    return [at.sort(), run];
  };
  const [p, u] = runs(a, wa), [q, v] = runs(b, wb);
  for (let i = 0, j = 0; i < p.length && j < q.length; ) {
    if (p[i] + u <= q[j]) i++;
    else if (q[j] + v <= p[i]) j++;
    else return true;
  }
  return false;
}
// (whether o is another view of a's memory than a itself: NumPy computes into a copy of a then, given back only where no
// error is raised)
// (same: a itself counts too)
function fpOverlaps(a: any, o: any, same = false): boolean {
  if (same && (a instanceof StrArray || a instanceof ObjArray)) {
    // (strings and objects, in a plain list: places in the same one)
    if (!(o instanceof StrArray || o instanceof ObjArray) || !a.size || !o.size || (a.data as any) !== o.data) return false;
    const ends = (x: StrArray | ObjArray): [number, number] => {
      let lo = x.offset, hi = x.offset;
      x.strides.forEach((s, i) => (s < 0 ? (lo += s * (x.shape[i] - 1)) : (hi += s * (x.shape[i] - 1))));
      return [lo, hi];
    };
    const [p, q] = ends(a), [u, v] = ends(o);
    return u <= q && p <= v;
  }
  if (!(o instanceof NDArray) || !(a instanceof NDArray) || o.data.buffer !== a.data.buffer || (!same && o === a) || !a.size || !o.size) return false;
  const span = (x: NDArray): [number, number] => {
    let lo = x.offset, hi = x.offset;
    x.strides.forEach((s, i) => (s < 0 ? (lo += s * (x.shape[i] - 1)) : (hi += s * (x.shape[i] - 1))));
    const w = x.dt.cplx ? 2 : 1, B = x.data.BYTES_PER_ELEMENT;
    return [x.data.byteOffset + lo * w * B, x.data.byteOffset + (hi + 1) * w * B];
  };
  const [p, q] = span(a), [u, v] = span(o);
  return u < q && p < v && (same || !(u === p && o.dt === a.dt && o.shape.length === a.shape.length && o.shape.every((n, i) => n === a.shape[i] && (n === 1 || o.strides[i] === a.strides[i]))));
}
// (an array operator, its errors reported; in place, from the operands as they were, once the array is written. own:
// the operand the array's own loop takes, converted once; undefined for any other, whose own operation answers)
function fpOperator(op: string, reflected: boolean, inplace: boolean, own: (o: any) => any, f: (a: NDArray, o: any) => any): (a: NDArray, o: any) => any {
  const name = op === "true_divide" ? "divide" : op;
  return (a: NDArray, o: any) => {
    if (!fpWatch || !(a instanceof NDArray) || a instanceof StrArray || a instanceof ObjArray) return f(a, o);
    const v = own(o);
    if (v === undefined) return f(a, o);
    // (x ** 2 and x ** -1 by a Python int are square and reciprocal, x ** 0.5 sqrt of a float or complex array)
    const label = op === "power" && !reflected && typeof v === "number" ? (v === 2 ? "square" : v === -1 ? "reciprocal" : v === 0.5 && !a.dt.isInt && a.dt.kind !== "b" ? "sqrt" : name) : name;
    if (!inplace) {
      const since = fpMark(), r = f(a, v);
      if (r !== NotImplemented) fpPairs(op, label, reflected ? v : a, reflected ? a : v, r, since);
      return r;
    }
    const weak = v instanceof NDArray ? null : pyScalar(v, true);
    const over = weak !== null && weak.dt === null && (a.dt === D.float32 || a.dt === D.complex64) && (floatCastOverflow(D.float32, weak.v) || (weak.im !== undefined && floatCastOverflow(D.float32, weak.im)));
    const x = copy(a), y = v instanceof NDArray ? copy(v) : v, back = fpOverlaps(a, v), since = fpMark(), old = castLabel;
    castLabel = name;
    let r: any, found: FpFound;
    try {
      [r, found] = fpCatch(() => {
        const s = f(a, v);
        if (s !== NotImplemented) fpPairs(op, label, x, y, s, since);
        return s;
      });
    } finally {
      castLabel = old;
    }
    try {
      fpSay(found.filter((e) => !(over && e[1] === "cast")));
    } catch (e) {
      if (back) assignRaw(a, x);
      throw e;
    }
    return r;
  };
}

function wideScalarFloat(op: string, left: Weak, right: Weak, label: string): any {
  const a = left.v, b = right.v;
  Ty.intDoubleOverflow(left.big, a);
  Ty.intDoubleOverflow(right.big, b);
  if (op === "divmod") {
    if (b === 0) {
      if (a !== 0) scalarStatus("divide", label);
      scalarStatus("invalid", label);
    }
    return tuple([pyScalarOf(D.float64, Float64Array.of(ffloordiv(a, b)), 0),
      pyScalarOf(D.float64, Float64Array.of(fremainder(a, b)), 0)]);
  }
  const r = BIN[op].f(a, b);
  if (op === "power" && a === 0 && b < 0) scalarStatus("divide", label);
  else if (op === "power" && a !== 0 && Math.abs(r) < 2 ** -1022) scalarStatus("under", label);
  else if ((op === "remainder" || op === "fmod") && b === 0) scalarStatus("invalid", label);
  else if ((op === "true_divide" || op === "floor_divide") && b === 0) scalarStatus(a === 0 ? "invalid" : "divide", label);
  else if (!Number.isFinite(r)) scalarStatus("over", label);
  return pyScalarOf(D.float64, r !== r ? Float64Array.of(r) : [r], 0);
}

const integralScalar = (w: Weak): boolean => w.kind === "i" || w.kind === "b";
const scalarBig = (w: Weak): bigint => w.big ?? BigInt(w.v);
function wideScalarBinary(op: string, a: Weak, b: Weak, operator: boolean): any {
  fpWides++;
  const ct = a.dt === null ? weakType(b.dt!, a) : b.dt === null ? weakType(a.dt, b) : promote(a.dt, b.dt);
  const x = scalarBig(a), y = scalarBig(b);
  if (CMP_OPS[op]) return pyScalarOf(D.bool, [+CMP_OPS[op](x, y)], 0);
  const label = (operator && ct.isInt ? "scalar " : "") + (op === "true_divide" ? "divide" : op);
  if (ct.kind === "f" || op === "true_divide") {
    if (op.startsWith("bitwise") || op.endsWith("_shift")) {
      raise(T.TypeError, `ufunc '${op}' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''`);
    }
    return wideScalarFloat(op, a, b, label);
  }
  for (const w of [a, b]) {
    if (w.dt !== null || w.kind !== "i") continue;
    const value = scalarBig(w);
    cLongRange(ct, value);
    if (ct.kind === "u" && value < 0n) raise(T.OverflowError, `Python integer ${value} out of bounds for uint64`);
  }
  if (op === "floor_divide" || op === "remainder" || op === "divmod" || op === "fmod") {
    if (y === 0n) scalarStatus("divide", label);
    else if (op !== "remainder" && op !== "fmod" && ct.kind === "i" && x === I64MIN && y === -1n) scalarStatus("over", label);
    if (op === "divmod") {
      return tuple([pyScalarOf(ct, [wrap64(ct, bdiv(x, y))], 0), pyScalarOf(ct, [BIG_OPS.remainder(x, y)], 0)]);
    }
  }
  if (op === "power" && y < 0n) raise(T.ValueError, "Integers to negative integer powers are not allowed.");
  const r = BIG_OPS[op](x, y), wrapped = wrap64(ct, r);
  // (an np.bool_ on the left reports no overflow: NumPy's np.True_ + np.int64(2**63-1) takes its generic loop and
  // wraps silently, while Python's True + np.int64(2**63-1) and np.int64(2**63-1) + np.True_ are flagged)
  const boolLeft = a.dt !== null && a.dt.kind === "b";
  if (operator && FAST_WIDE.has(op) && wrapped !== r && !boolLeft) scalarStatus("over", label);
  return pyScalarOf(ct, [wrapped], 0);
}

// unaryRaw's result for a float64 0-d operand of value v, for an operation whose result is float64 (see u_ below),
// else undefined
const ONE_IN = new Float64Array(1), ONE_OUT = new Float64Array(1);
function f64Unary(op: string, v: number): number | undefined {
  const spec = UN[op];
  if (spec === undefined || spec.out === "bool" || typeof spec.f !== "function" || op === "invert") return undefined;
  ONE_IN[0] = v;
  if ((op === "exp" || op === "log") && wasmUnary(op === "exp" ? "vexp" : "vlog", op === "exp" ? EXP_TABLES : LOG_TABLES, ONE_IN, 0, 1, ONE_OUT)) return ONE_OUT[0];
  if ((op === "sin" || op === "cos") && wasmSinCos(op === "cos", CR.SINCOS_TABLE, ONE_IN, 0, 1, ONE_OUT, op === "cos" ? CR.cos : CR.sin)) return ONE_OUT[0];
  const r = spec.f(v);
  return typeof r === "number" ? r : undefined;
}
// (laid out as NumPy's ufunc lays out its result: laidOut, B1429; a complex64 result by complexLayout, the layout of
// the loop NumPy picks for it (#13679), so its operands are not permuted for it)
export function unary(op: string, x: any, call?: ComplexLoop): any {
  if (x instanceof NDArray && x.dt === D.complex64 && op !== "absolute" && UN[op]?.out !== "bool") return unaryC(op, x, call);
  return laidOut([x], (o) => unaryC(op, o[0], call));
}
function unaryC(op: string, x: any, call?: ComplexLoop): any {
  const r = unaryRaw(op, x, call);
  if (r instanceof NDArray && isWide(r.dt)) {
    // (signed, safe inputs and results: exact; else UN_BIG's exact form,
    // wrapped and certified (-uint64(1) is 2**64 - 1, refused); another
    // operation only with safe inputs and results, unsigned ones >= 0)
    const a = operand(x).arr;
    const safe = allSafe(r) && allSafe(a);
    const g = UN_BIG[op];
    if (g !== undefined && !(safe && r.dt.kind === "i" && op !== "square")) {
      const od = r.data;
      loop1(a.shape, a.strides, a.offset, (p, k) => (od[k] = exact64(r.dt, g(BigInt(a.data[p]))) ?? wideRefuse(r.dt)));
    } else if (g === undefined && op !== "reciprocal" && (!safe || (r.dt.kind === "u" && !allNonNeg(r)))) wideRefuse(r.dt);
  }
  return r === call?.target ? r : markComputed(r, x);
}
function unaryRaw(op: string, x: any, call: ComplexLoop = {}): any {
  const spec = UN[op];
  const a = operand(x).arr;
  // (invert has integer and bool loops only: a float or complex input is NumPy's TypeError)
  if (op === "invert" && (a.dt.kind === "f" || a.dt.cplx)) {
    raise(T.TypeError, "ufunc 'invert' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''");
  }
  if (op === "invert" && a.dt.kind === "b") {
    const out = empty(a.shape, D.bool);
    loop1(a.shape, a.strides, a.offset, (p, k) => (out.data[k] = a.data[p] ? 0 : 1));
    return out;
  }
  if (op === "absolute" && a.dt.cplx) {
    const out = empty(a.shape, a.dt.itemsize === 8 ? D.float32 : D.float64);
    loop1(a.shape, a.strides, a.offset, (p, k) => (out.data[k] = CR.hypot(a.data[2 * p], a.data[2 * p + 1])));
    return out;
  }
  if (op === "negative" && a.dt.kind === "b") raise(T.TypeError, "The numpy boolean negative, the `-` operator, is not supported, use the `~` operator or the logical_not function instead.");
  let rt: DType;
  if (spec.out === "bool") rt = D.bool;
  else if (a.dt.cplx) rt = a.dt;
  else if (spec.float && (a.dt.isInt || a.dt.kind === "b")) rt = floatFor(op, a.dt);
  else if ((op === "reciprocal" || op === "square") && a.dt.kind === "b") rt = D.int8;
  else rt = a.dt;
  rt = rt.native ?? rt;
  if (spec.float && a.dt.isInt && a.dt.itemsize >= 4) rt = D.float64;
  const out = empty(a.shape, rt);
  const od = out.data, ad = a.data;
  if (a.dt.cplx) {
    if (rt === D.complex64 && !a.ndim) computed64.add(out);
    const square = a.dt === D.complex64 && op === "square" ? complexMultiplyKernel(a.dt, [a], call) : null;
    const fc = square ? (re: number, im: number) => square(re, im, re, im)
      : (a.dt === D.complex64 && spec.c32) || spec.c;
    if (!fc) return raise(T.TypeError, `ufunc '${op}' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''`);
    const [dims, src] = rt === D.complex64 ? complexLayout(out, [a.strides], call) : [a.shape, a.strides];
    loop1(dims, src, a.offset, (p, k) => {
      const r = fc(ad[2 * p], ad[2 * p + 1]);
      if (rt.cplx) {
        od[2 * k] = r[0];
        od[2 * k + 1] = r[1];
      } else od[k] = r[0];
    });
    return out;
  }
  if ((op === "exp" || op === "log") && a.dt === D.float64 && rt === D.float64 && a.isC()
      && wasmUnary(op === "exp" ? "vexp" : "vlog", op === "exp" ? EXP_TABLES : LOG_TABLES, ad as Float64Array, a.offset, a.size, od as Float64Array)) return out;
  if ((op === "sin" || op === "cos") && a.dt === D.float64 && rt === D.float64 && a.isC()
      && wasmSinCos(op === "cos", CR.SINCOS_TABLE, ad as Float64Array, a.offset, a.size, od as Float64Array, op === "cos" ? CR.cos : CR.sin)) return out;
  // (a float32 log, of float32 or 16-bit integers: NumPy's own float32 loop, not glibc's log rounded)
  if (op === "log" && rt === D.float32) {
    loop1(a.shape, a.strides, a.offset, (p, k) => (od[k] = numpyLogf(Math.fround(ad[p]))));
    return out;
  }
  // (an int32 or uint32 square modulo 2^32, as NumPy's wraps it: v * v past 2^53 loses its low bits)
  if (op === "square" && (rt === D.int32 || rt === D.uint32)) {
    loop1(a.shape, a.strides, a.offset, (p, k) => (od[k] = Math.imul(ad[p], ad[p])));
    return out;
  }
  if (UN_EXPR[op] && a.ndim > 0 && a.size > 0) {
    unaryKernel(op, a.isC())(ad, a.offset, a.strides, a.shape, od, a.size);
    // (an integer has no -0: -v at 0 is -0, which an int64 array would keep
    // and give back as -0.0, so 1 / x would be -inf)
    if (op === "negative" && rt.isInt && rt.ctor === Float64Array) for (let k = 0; k < a.size; k++) od[k] += 0;
    return out;
  }
  // (NumPy casts C's 1.0 / 0 back: the least int32 or int64, 0 in the other integer types)
  const pole = rt.name === "int64" ? -(2 ** 63) : rt.name === "int32" ? -(2 ** 31) : 0;
  const f = op === "reciprocal" && rt.isInt ? (x: number) => (x === 0 ? pole : Math.trunc(1 / x) + 0) : spec.f;
  if (rt.isInt && rt.ctor === Float64Array && op !== "reciprocal") loop1(a.shape, a.strides, a.offset, (p, k) => (od[k] = castNum(rt, f(ad[p]))));
  else loop1(a.shape, a.strides, a.offset, (p, k) => (od[k] = f(ad[p])));
  return out;
}

// ------------------------------------------------------------------ reductions

// NumPy's pairwise summation (numpy/_core/src/umath/loops_utils.h.src), so
// float sums agree with NumPy's to the last bit.
function pairwise(d: any, off: number, n: number, st: number): number {
  if (n < 8) {
    let res = -0;
    for (let i = 0; i < n; i++) res += d[off + i * st];
    return res;
  }
  if (n <= 128) {
    const r = [d[off], d[off + st], d[off + 2 * st], d[off + 3 * st], d[off + 4 * st], d[off + 5 * st], d[off + 6 * st], d[off + 7 * st]];
    let i = 8;
    for (; i < n - (n % 8); i += 8) {
      const p = off + i * st;
      r[0] += d[p];
      r[1] += d[p + st];
      r[2] += d[p + 2 * st];
      r[3] += d[p + 3 * st];
      r[4] += d[p + 4 * st];
      r[5] += d[p + 5 * st];
      r[6] += d[p + 6 * st];
      r[7] += d[p + 7 * st];
    }
    let res = r[0] + r[1] + (r[2] + r[3]) + (r[4] + r[5] + (r[6] + r[7]));
    for (; i < n; i++) res += d[off + i * st];
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwise(d, off, n2, st) + pairwise(d, off + n2 * st, n - n2, st);
}

// pairwise() in float32 arithmetic (NumPy sums float32 in float32): each
// sum of two float32 values rounded to float32, which f64 + fround does
// correctly.
const f32 = Math.fround;
function pairwise32(d: any, off: number, n: number, st: number): number {
  if (n < 8) {
    let res = -0;
    for (let i = 0; i < n; i++) res = f32(res + d[off + i * st]);
    return res;
  }
  if (n <= 128) {
    const r = [d[off], d[off + st], d[off + 2 * st], d[off + 3 * st], d[off + 4 * st], d[off + 5 * st], d[off + 6 * st], d[off + 7 * st]];
    let i = 8;
    for (; i < n - (n % 8); i += 8) {
      const p = off + i * st;
      for (let j = 0; j < 8; j++) r[j] = f32(r[j] + d[p + j * st]);
    }
    let res = f32(f32(f32(r[0] + r[1]) + f32(r[2] + r[3])) + f32(f32(r[4] + r[5]) + f32(r[6] + r[7])));
    for (; i < n; i++) res = f32(res + d[off + i * st]);
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return f32(pairwise32(d, off, n2, st) + pairwise32(d, off + n2 * st, n - n2, st));
}

// NumPy's pairwise sum of a complex array (its CDOUBLE/CFLOAT pairwise_sum),
// for one part: it walks the interleaved parts as doubles, so a run of fewer
// than 4 elements is added in turn, up to 64 in four accumulators per part,
// and a longer one split where a multiple of 4 elements ends near its middle
// (#2088). `round` is f32 for a complex64 part, else the identity.
function pairwiseCplx(d: any, off: number, n: number, st: number, round: (x: number) => number = (x) => x): number {
  if (n < 4) {
    let res = -0;
    for (let i = 0; i < n; i++) res = round(res + d[off + i * st]);
    return res;
  }
  if (n <= 64) {
    const r = [d[off], d[off + st], d[off + 2 * st], d[off + 3 * st]];
    let i = 4;
    for (; i < n - (n % 4); i += 4) for (let j = 0; j < 4; j++) r[j] = round(r[j] + d[off + (i + j) * st]);
    let res = round(round(r[0] + r[1]) + round(r[2] + r[3]));
    for (; i < n; i++) res = round(res + d[off + i * st]);
    return res;
  }
  const n2 = (n - (n % 8)) / 2;
  return round(pairwiseCplx(d, off, n2, st, round) + pairwiseCplx(d, off + n2 * st, n - n2, st, round));
}
const pairwiseCplx32 = (d: any, off: number, n: number, st: number): number => pairwiseCplx(d, off, n, st, f32);

// pairwise() of (d[i] - m)^2: var's sum of squared deviations with NumPy's
// bits (it computes a - mean, squares in place and sums pairwise) and no
// temporary array.
function pairwiseSqDev(d: any, off: number, n: number, m: number): number {
  if (n < 8) {
    let res = -0;
    for (let i = 0; i < n; i++) {
      const t = d[off + i] - m;
      res += t * t;
    }
    return res;
  }
  if (n <= 128) {
    const r = new Array(8);
    for (let j = 0; j < 8; j++) {
      const t = d[off + j] - m;
      r[j] = t * t;
    }
    let i = 8;
    for (; i < n - (n % 8); i += 8) {
      for (let j = 0; j < 8; j++) {
        const t = d[off + i + j] - m;
        r[j] += t * t;
      }
    }
    let res = r[0] + r[1] + (r[2] + r[3]) + (r[4] + r[5] + (r[6] + r[7]));
    for (; i < n; i++) {
      const t = d[off + i] - m;
      res += t * t;
    }
    return res;
  }
  let n2 = Math.floor(n / 2);
  n2 -= n2 % 8;
  return pairwiseSqDev(d, off, n2, m) + pairwiseSqDev(d, off + n2, n - n2, m);
}

// The stride of one run through all of a's elements, when its axes coalesce
// into one in NumPy's iterator order (iterAxisOrder; length-1 axes dropped),
// else null (#2088)
function oneRun(a: NDArray): number | null {
  const order = iterAxisOrder(a.ndim, [a.strides]).filter((i) => a.shape[i] > 1);
  if (!order.length) return 1;
  let len = a.shape[order[0]];
  for (let j = 1; j < order.length; j++) {
    if (a.strides[order[j]] !== a.strides[order[0]] * len) return null;
    len *= a.shape[order[j]];
  }
  return a.strides[order[0]];
}

// Reduce `a` over `axes` with fold(acc, x) from init; `inner` reduces a run of
// the innermost axis at once (pairwise sums). With `first` (a sum without an
// identity: NumPy's initial=None) each result starts from its first element
// and a pairwise run sums the rest, as NumPy's reduction does; init must then
// be -0, which leaves the sequential folds' first element as it is.
function reduceAxes(a: NDArray, axes: number[] | null, keepdims: boolean, rt: DType, init: number, fold: (acc: number, x: number) => number, inner?: (d: any, off: number, n: number, st: number) => number, first = false): NDArray {
  const nd = a.ndim;
  const ax = axes === null ? a.shape.map((_, i) => i) : [...new Set(axes.map((x) => normAxis(x, nd)))];
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  const outShape = keep.map((i) => a.shape[i]);
  // (the output and the row accumulator, a float64 (or float32) per output element)
  admitWork(prod(outShape) * (rt.itemsize + 8), "the reduction");
  const out = empty(outShape, rt);
  const red = ax.slice().sort((x, y) => x - y);
  const rshape = red.map((i) => a.shape[i]), rstr = red.map((i) => a.strides[i]);
  const kstr = keep.map((i) => a.strides[i]);
  const rn = prod(rshape);
  const d = a.data;
  // pairwise only when the reduction is over the last axis (as NumPy's inner loop)
  // reducing the leading axes of a C-contiguous array: accumulate whole rows
  // (NumPy adds slice by slice in this case, so the order is NumPy's too)
  // (not when the reduced axes are empty: there is no first row, and the result is the identity)
  if (inner && a.isC() && red.length < nd && red.every((x, i) => x === i) && !keepdims && prod(outShape) > 1 && rn > 0) {
    const rows = rn, w = prod(outShape);
    const od = out.data;
    const acc = rt === D.float32 ? new Float32Array(w) : new Float64Array(w);
    for (let j = 0; j < w; j++) acc[j] = d[a.offset + j];
    for (let i = 1; i < rows; i++) {
      const base = a.offset + i * w;
      for (let j = 0; j < w; j++) acc[j] += d[base + j];
    }
    for (let j = 0; j < w; j++) od[j] = castNum(rt, init + acc[j]);
    return out;
  }
  // everything that is not reduced has length 1: NumPy's iterator drops those
  // axes, and when the rest coalesce in the order it takes (a C or F array, a
  // complex array's part, a strided view), leaves one run, summed pairwise
  const st = inner && prod(outShape) === 1 && rn > 0 ? oneRun(a) : null;
  if (st !== null) {
    out.data[0] = castNum(rt, first ? fold(d[a.offset], inner!(d, a.offset + st, rn - 1, st)) : fold(init, inner!(d, a.offset, rn, st)));
    return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
  }
  const usePairwise = inner && red.length >= 1 && red[red.length - 1] === nd - 1 && (red.length === 1 || a.isC());
  loop1(outShape, kstr, a.offset, (base, k) => {
    let acc = init;
    const st = red.length === 1 ? rstr[0] : 1;
    if (usePairwise && first && rn > 0 && (red.length === 1 || (a.isC() && red.length === nd))) acc = fold(d[base], inner!(d, base + st, rn - 1, st));
    else if (usePairwise && red.length === 1) acc = fold(acc, inner!(d, base, rn, rstr[0]));
    else if (usePairwise && a.isC() && red.length === nd) acc = fold(acc, inner!(d, base, rn, 1));
    else if (inner && red.length === 1) {
      // over an outer axis NumPy adds slice by slice: sequentially
      for (let i = 0, p = base; i < rn; i++, p += rstr[0]) acc = fold(acc, d[p]);
    } else loop1(rshape, rstr, base, (p) => (acc = fold(acc, d[p])));
    out.data[k] = castNum(rt, acc);
  });
  if (keepdims) {
    const ks = a.shape.map((n, i) => (ax.includes(i) ? 1 : n));
    return reshape(out, ks);
  }
  return out;
}

// (a bool axis, Python's or NumPy's, refused with NumPy's TypeError: True and False are not axes there, though
// Python's bools are ints)
function refuseBoolAxis(axis: any, msg: string): void {
  // (np.bool_ is an int subclass named bool: lib/numpy/__init__.py)
  if (typeof Obj.unbox(axis) === "boolean" || typeName(axis) === "bool") raise(T.TypeError, msg);
}

// (a reduction's axis, each read in turn as NumPy reads them: a bool refused, then the index; its bounds after)
function axisInt(x: any): number {
  refuseBoolAxis(x, "an integer is required");
  // (read as NumPy's C reads it: a C long, then a C int, each in its words, B1429)
  const b = Obj.unbox(x);
  if (typeof b === "bigint" && (b < -(2n ** 63n) || b >= 2n ** 63n)) raise(T.OverflowError, "Python int too large to convert to C long");
  const v = intNum(x);
  if (v < -(2 ** 31) || v >= 2 ** 31) raise(T.ValueError, "integer won't fit into a C int");
  return v;
}

function axesArg(axis: any, nd: number): number[] | null {
  if (axis === null || axis === undefined) return null;
  // (a list is no axis, as NumPy's C reductions take only an int or a tuple: its TypeError, #1944)
  if (Obj.typeOf(axis) === T.list || (Array.isArray(axis) && Obj.typeOf(axis) !== T.tuple)) intNum(axis);
  // (a 0-d array with an integer axis of 0 or -1: no axis to reduce, the value itself, as NumPy's C reductions allow
  // (a legacy allowance, #1907); a tuple of axes, or any other integer, is out of bounds as before)
  if (nd === 0 && !Array.isArray(axis)) {
    const v = axisInt(axis);
    if (v === 0 || v === -1) return [];
  }
  if (Array.isArray(axis)) {
    const axes = axis.map((x) => normAxis(axisInt(x), nd));
    // (an axis named twice, as itself or by its negative: NumPy's ValueError, #1944)
    if (new Set(axes).size !== axes.length) raise(T.ValueError, "duplicate value in 'axis'");
    return axes;
  }
  return [normAxis(axisInt(axis), nd)];
}

function sumType(dt: DType): DType {
  dt = dt.native ?? dt;
  if (dt.kind === "b" || (dt.kind === "i" && dt.itemsize < 8)) return D.int64;
  if (dt.kind === "u" && dt.itemsize < 8) return D.uint64;
  return dt;
}

// A where= sum (#2088), as NumPy's masked reduction: each output from the
// identity, its kept elements only. NumPy's iterator orders the axes for the
// input and the mask (iterAxisOrder; the result it allocates afterwards, in
// that order). When the innermost axes it iterates are reduced (the block, up
// to the first kept axis), its inner loop runs over them: one stretch when
// they coalesce into one dimension for the input and the mask alike;
// otherwise its buffer takes them in chunks: P is the size of the innermost
// dimensions that fit whole in 8192 elements, a chunk as many P as fit, and
// the chunks start again at each step of the next dimension out (one
// innermost row a chunk if it alone is longer). When the input is converted
// to the summing dtype, its buffer takes a stretch or a row 8192 elements at
// a time. Chunks start again for each output too. Its masked loop then adds each run of kept elements in a
// chunk at once, pairwise for a float (`inner`). When a kept axis is
// innermost, each kept element is added in turn. `cast`: a's values are
// converted to rt as they are read, as NumPy's buffer converts them. The mask
// may be a plain array (a broadcast True): only md[q] is read.
// (a masked sum's start: initial, as NumPy's masked loop adds each run to it (B74); else the identity. A complex
// one's imaginary part starts the imaginary parts' sum)
let maskedStart = 0, maskedStartIm = 0;
// (initial= given to the sum (its start maskedStart): NumPy's reduction then has no contiguous fast path)
let sumHasStart = false;
function maskedSum(a: NDArray, mask: NDArray, ax: number[], keepdims: boolean, rt: DType, fold: (acc: number, x: number) => number, inner?: (d: any, off: number, n: number, st: number) => number, cast = false): NDArray {
  const nd = a.ndim;
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  const outShape = keep.map((i) => a.shape[i]);
  const shaped = (r: NDArray) => (keepdims ? reshape(r, a.shape.map((m, i) => (ax.includes(i) ? 1 : m))) : r);
  // (nothing to reduce: each output the identity)
  if (ax.some((i) => a.shape[i] === 0)) {
    admitWork(prod(outShape) * rt.itemsize, "the masked sum");
    const out = empty(outShape, rt);
    for (let k = 0; k < out.size; k++) out.data[k] = castNum(rt, maskedStart);
    return shaped(out);
  }
  // (a float operand into an integer or bool dtype: each element as an array cast converts it, #2149's per-element
  // rule, with its warning, which the caller gives once the sum is done)
  const toInt = a.dt.kind === "f" && (rt.isInt || rt.kind === "b");
  if (toInt) castInvalid = false;
  const conv = cast && rt !== D.float64 ? (toInt ? (x: number) => floatToInt(rt, x, true) : (x: number) => castNum(rt, x)) : null;
  // (the axes innermost first; a length-1 axis is no loop at all)
  const order = iterAxisOrder(nd, [a.strides, mask.strides]).filter((i) => a.shape[i] > 1);
  const block: number[] = [];
  if (inner) for (const i of order) {
    if (!ax.includes(i)) break;
    block.push(i);
  }
  const n = block.reduce((m, i) => m * a.shape[i], 1);
  // (the block's dimensions, innermost first: adjacent axes that continue each other in memory for both operands
  // coalesce into one, walked from its innermost axis's stride)
  const groups: { len: number; st: number; mst: number }[] = [];
  for (let j = 0; j < block.length; ) {
    const i0 = block[j];
    let len = a.shape[i0];
    for (j++; j < block.length; j++) {
      const o = block[j];
      if (a.strides[o] !== a.strides[i0] * len || mask.strides[o] !== mask.strides[i0] * len) break;
      len *= a.shape[o];
    }
    groups.push({ len, st: a.strides[i0], mst: mask.strides[i0] });
  }
  let P = 1, k = 0;
  while (k < groups.length && P * groups[k].len <= 8192) P *= groups[k++].len;
  // (rowwise: the chunks never span two innermost rows (one stretch, or rows longer than 8192), each `rc` long at
  // most; otherwise chunks of whole rows, `chunk` at most and within segments of `seg`)
  const rowwise = groups.length <= 1 || k === 0;
  const rc = groups.length ? (cast ? Math.min(groups[0].len, 8192) : groups[0].len) : 0;
  const chunk = k === groups.length ? n : P * Math.floor(8192 / P), seg = k === groups.length ? n : P * (groups[k]?.len ?? 1);
  // (the other reduced axes, outermost first; the block's rows, outermost first)
  const rest = order.filter((i) => ax.includes(i) && !block.includes(i)).reverse();
  const rshape = rest.map((i) => a.shape[i]), rst = rest.map((i) => a.strides[i]), rmst = rest.map((i) => mask.strides[i]);
  const outer = groups.slice(1).reverse();
  const gshape = outer.map((g) => g.len), gst = outer.map((g) => g.st), gmst = outer.map((g) => g.mst);
  const kshape = keep.map((i) => a.shape[i]), kst = keep.map((i) => a.strides[i]), kmst = keep.map((i) => mask.strides[i]);
  const d = a.data, md = mask.data;
  const L = groups.length ? groups[0].len : 0, s0 = groups.length ? groups[0].st : 0, m0s = groups.length ? groups[0].mst : 0;
  // (a scratch buffer for the values a chunk gathers or converts, at most 8192 elements; admitted with the output
  // before either is allocated)
  const need = !block.length ? 0 : !rowwise ? chunk : conv ? rc : 0;
  admitWork(prod(outShape) * rt.itemsize + need * 9, "the masked sum");
  const out = empty(outShape, rt), od = out.data;
  const buf = new Float64Array(need), bm = new Uint8Array(rowwise ? 0 : need);
  // (the runs of kept elements in [lo, hi) of a buffer, or of a row read in place)
  const runs = (acc: number, data: any, off: number, st: number, mk: (i: number) => boolean, lo: number, hi: number): number => {
    for (let i = lo; i < hi; ) {
      if (!mk(i)) {
        i++;
        continue;
      }
      let j = i + 1;
      while (j < hi && mk(j)) j++;
      acc = fold(acc, inner!(data, off + i * st, j - i, st));
      i = j;
    }
    return acc;
  };
  loop2(kshape, kst, a.offset, kmst, mask.offset, (p0, q0, kk) => {
    let acc = maskedStart;
    loop2(rshape, rst, p0, rmst, q0, (p, q) => {
      if (!block.length) {
        if (md[q]) acc = fold(acc, conv ? conv(d[p]) : d[p]);
        return;
      }
      if (rowwise) {
        loop2(gshape, gst, p, gmst, q, (pr, qr) => {
          const mk = (i: number) => md[qr + i * m0s] !== 0;
          for (let lo = 0; lo < L; lo += rc) {
            const hi = Math.min(lo + rc, L);
            if (conv) {
              for (let i = lo; i < hi; i++) buf[i - lo] = conv(d[pr + i * s0]);
              acc = runs(acc, buf, -lo, 1, mk, lo, hi);
            } else acc = runs(acc, d, pr, s0, mk, lo, hi);
          }
        });
        return;
      }
      // (whole rows gathered into the buffer, a chunk run through when it is full or its segment ends)
      let fill = 0, inSeg = 0;
      const flush = () => {
        acc = runs(acc, buf, 0, 1, (i) => bm[i] !== 0, 0, fill);
        fill = 0;
      };
      loop2(gshape, gst, p, gmst, q, (pr, qr) => {
        for (let i = 0; i < L; i++) {
          const v = d[pr + i * s0];
          buf[fill + i] = conv ? conv(v) : v;
          bm[fill + i] = md[qr + i * m0s] ? 1 : 0;
        }
        fill += L;
        inSeg += L;
        if (fill === chunk || inSeg === seg) {
          flush();
          if (inSeg === seg) inSeg = 0;
        }
      });
      if (fill) flush();
    });
    od[kk] = castNum(rt, acc);
  });
  return shaped(out);
}

// ------------------------------------------------------------------ NumPy's reduction iterator (B1429)
// A float add.reduce as NumPy 2.5.1 runs it (numpy/_core/src/umath/reduction.c, ufunc_object.c's reduce_loop and
// try_reduce_contiguous, multiarray/nditer_constr.c and nditer_api.c), so that its sums are NumPy's to the bit
// whatever the layout: the operands (the result, the operand, a where= mask) laid out as its iterator lays them out
// (npyiter_find_best_axis_ordering, the result taking part; an allocated result in that order), coalesced, the
// buffering setup (npyiter_find_buffering_setup: the core, the outer reduce dimension, 8192-element buffers when an
// operand is cast, unaligned or not one stride), then each buffer: its inner loop (or the reduce double loop's),
// pairwise over a run of reduced elements, element by element where the result advances, a cast result written back
// (rounded) after each buffer and read again unless the iterator reuses its buffer; without an identity each result
// starts from its first element, skipped as reduce_loop skips it.
const NPY_BUFSIZE = 8192;
type IterDim = { n: number; s: number[] };
// (the iterator's dimensions, innermost first, each with every operand's stride: coalesced, then the buffering setup;
// castOp the operands converted on the way, redOp the results of a reduction)
function bufferPlan(dims: IterDim[], nop: number, castOp: boolean[], redOp: boolean[]) {
  if (!dims.length) dims = [{ n: 1, s: new Array(nop).fill(0) }];
  const co: IterDim[] = [{ n: dims[0].n, s: dims[0].s.slice() }];
  for (let j = 1; j < dims.length; j++) {
    const p = co[co.length - 1], q = dims[j];
    let ok = true;
    for (let k = 0; k < nop; k++) {
      if (!((p.n === 1 && p.s[k] === 0) || (q.n === 1 && q.s[k] === 0)) && p.s[k] * p.n !== q.s[k]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      p.n *= q.n;
      for (let k = 0; k < nop; k++) if (p.s[k] === 0) p.s[k] = q.s[k];
    } else co.push({ n: q.n, s: q.s.slice() });
  }
  dims = co;
  const nD = dims.length;
  // npyiter_find_buffering_setup
  let cost = 1;
  for (let k = 0; k < nop; k++) if (castOp[k]) cost++;
  const single = new Array(nop).fill(1), redOuter = new Array(nop).fill(0);
  let outerReduce = 0, size = dims[0].n;
  let bestDim = 0, bestCost = cost, bestSize = size, bestCore = 1;
  for (let id = 1; id < nD; id++) {
    if (outerReduce) break;
    if (size >= NPY_BUFSIZE && cost > 1) break;
    const prev = dims[id - 1], cur = dims[id];
    for (let k = 0; k < nop; k++) {
      if (single[k] === id) {
        if (prev.s[k] * prev.n === cur.s[k]) {
          single[k]++;
          continue;
        }
        if (!castOp[k]) cost++;
      }
      if (redOp[k] && (cur.s[k] === 0 || prev.s[k] === 0)) redOuter[k] = outerReduce = id;
    }
    const core = size;
    size *= cur.n;
    if (size === 0) break;
    const bs = size > NPY_BUFSIZE && cost > 1 ? NPY_BUFSIZE : size;
    if (cost * bestSize <= bestCost * bs) {
      bestCost = cost;
      bestCore = core;
      bestSize = size;
      bestDim = id;
    }
  }
  const usingReduce = outerReduce !== 0 && bestDim === outerReduce;
  const rd = dims[outerReduce];
  const isRed: boolean[] = [], buffered: boolean[] = [], oneStride: boolean[] = [], inSt: number[] = [], outerSt: number[] = [];
  let mustBuffer = false;
  for (let k = 0; k < nop; k++) {
    const r = !usingReduce ? false : redOuter[k] === bestDim ? true : single[k] === bestDim && !castOp[k] ? true : rd.s[k] === 0 && single[k] <= bestDim;
    let b = castOp[k];
    const ss = single[k] + (r ? 1 : 0) > bestDim;
    if (!ss) b = true;
    if (b) {
      if (r) [inSt[k], outerSt[k]] = rd.s[k] === 0 ? [1, 0] : [0, 1];
      else if (ss && dims[0].s[k] === 0) [inSt[k], outerSt[k]] = [0, 0];
      else [inSt[k], outerSt[k]] = [1, bestCore];
    } else [inSt[k], outerSt[k]] = [dims[0].s[k], rd.s[k]];
    isRed.push(r);
    buffered.push(b);
    oneStride.push(ss);
    if (b) mustBuffer = true;
  }
  if (mustBuffer && NPY_BUFSIZE < bestSize) bestSize = bestCore * Math.floor(NPY_BUFSIZE / bestCore);
  return { dims, usingReduce, isRed, buffered, oneStride, inSt, outerSt, bufsize: bestSize, core: bestCore, odim: bestDim };
}
// (two arrays whose memory may overlap, as solve_may_share_memory with max_work 1: their extents intersect)
function extentsOverlap(x: NDArray, y: NDArray): boolean {
  if (x.size === 0 || y.size === 0 || x.data.buffer !== y.data.buffer) return false;
  const [a0, a1] = byteExtent(x), [b0, b1] = byteExtent(y);
  return a0 < b1 && b0 < a1;
}
function byteExtent(a: NDArray): [number, number] {
  const w = a.dt.itemsize;
  let lo = (a.data.byteOffset ?? 0) + a.offset * w, hi = lo + w;
  for (let i = 0; i < a.ndim; i++) {
    const span = a.strides[i] * w * (a.shape[i] - 1);
    if (span < 0) lo += span;
    else hi += span;
  }
  return [lo, hi];
}
// (an array allocated in the order `perm` (axes innermost first), as npyiter_new_temp_array lays out an output)
function emptyInOrder(shape: number[], dt: DType, perm: number[]): NDArray {
  admitArray(shape, dt);
  const n = prod(shape);
  return new NDArray(dt, storage(dt, n), shape.slice(), stridesInOrder(shape, perm));
}
function stridesInOrder(shape: number[], perm: number[]): number[] {
  if (prod(shape) === 0) return allocStrides(shape);
  const st = new Array(shape.length).fill(0);
  let s = 1;
  for (const i of perm) {
    st[i] = s;
    s *= shape[i];
  }
  // (an axis the order leaves out (none here but for safety) in C order outside the rest)
  for (let i = shape.length - 1; i >= 0; i--) if (!perm.includes(i)) {
    st[i] = s;
    s *= shape[i];
  }
  return st;
}
// (the memory order PyArray_NewLikeArray gives a new array like a, innermost axis first, or null for C order: "K"
// keeps a's (C, F, else its axes by descending absolute stride, ties in axis order), "A" is F for an F-contiguous
// array that isn't C-contiguous, B1429)
function likePerm(a: NDArray, order: string): number[] | null {
  const nd = a.ndim, F = a.shape.map((_, i) => i);
  if (order === "F") return nd > 1 ? F : null;
  if (order === "A") return nd > 1 && fContigNd(a) && !a.isC() ? F : null;
  if (order !== "K" || nd <= 1 || a.isC()) return null;
  if (fContigNd(a)) return F;
  const perm = F.slice().sort((i, j) => Math.abs(a.strides[j]) - Math.abs(a.strides[i]) || i - j).reverse();
  return perm.every((v, i) => v === nd - 1 - i) ? null : perm;
}
// (a copy of a in dtype dt laid out as NewLikeArray lays it out for order)
function copyOrder(a: NDArray, dt: DType, order: string): NDArray {
  return isRawWide(a) && dt.name === a.dt.name ? keepWide([a], () => copiedIn(a, dt, order)) : copiedIn(a, dt, order);
}
function copiedIn(a: NDArray, dt: DType, order: string): NDArray {
  const perm = a.size > 0 ? likePerm(a, order) : null;
  if (perm === null) return copy(a, dt);
  const out = emptyInOrder(a.shape, dt, perm);
  assign(out, a);
  return out;
}
// (a binary ufunc's result for Python, laid out as NumPy's ufunc lays it out: laidOut, B1429)
// (a complex64 result laid out by complexLayout instead, the layout of the loop NumPy picks for it (#13679): its operands
// (a sequence converted first, as laidOut converts it) not permuted for it. Only a complex64 RESULT: a comparison or
// logical ufunc of complex64 operands gives bool, laid out by laidOut as any other bool result)
function binaryK(op: string, x: any, y: any, call: ComplexLoop = {}): any {
  // (arrays of at most one axis, and Python numbers beside them: one layout only)
  if (x instanceof NDArray ? x.ndim < 2 && (y instanceof NDArray ? y.ndim < 2 : typeof y === "number") : typeof x === "number" && y instanceof NDArray && y.ndim < 2)
    return markComputed(binary(op, x, y, null, false, call), x, y, call.target);
  const ops = [x, y].map((v) => {
    v = unflat(v);
    if (v instanceof NDArray) return loopArray(v);
    if (!isSeq(v)) return v;
    const W = operand(v);
    return W.weak === null ? W.arr : v;
  });
  if (BIN[op]?.out !== "bool" && ops.some((v) => v instanceof NDArray && v.ndim > 1) && ops.every((v) => v instanceof NDArray || pyScalar(v) !== null)
      && resultType(operand(ops[0]), operand(ops[1])) === D.complex64) return binary(op, ops[0], ops[1], null, false, call);
  return markComputed(laidOut(ops, (o) => binary(op, o[0], o[1], null, false, call)), x, y, call.target);
}
// (the order= of the ufunc call being computed, "C", "F", "A" or "K", set by its Python wrapper)
let ufuncOrder = "K";
// (the memory order, innermost axis first, NumPy's ufunc gives its result for the array operands arrs and the order,
// or null for C order (B1429): C and F as asked; else its trivial loop's for operands all of the result's shape (or
// 0-d) and all C-contiguous (C), or all F-contiguous (F); else its iterator's: A F where every operand is
// F-contiguous, K iterAxisOrder over their broadcast strides (0 along a length-1 axis))
function ufuncPerm(arrs: NDArray[], order: string): number[] | null {
  let nd = 0;
  for (const x of arrs) nd = Math.max(nd, x.ndim);
  if (nd < 2) return null;
  const shape: number[] = new Array(nd).fill(1);
  for (const x of arrs) {
    const lead = nd - x.ndim;
    for (let i = 0; i < x.ndim; i++) {
      const n = x.shape[i];
      if (shape[i + lead] === 1) shape[i + lead] = n;
      else if (n !== 1 && n !== shape[i + lead]) return null; // (not broadcastable: the computation refuses it)
    }
  }
  if (prod(shape) === 0 || order === "C") return null;
  const F = shape.map((_, i) => i);
  if (order === "F") return F;
  const full = arrs.filter((x) => x.ndim > 0);
  if (full.every((x) => x.ndim === nd && x.shape.every((n, i) => n === shape[i]))) {
    if (full.every(cContig)) return null;
    if (full.every(fContig)) return F;
  }
  if (order === "A") return full.every(fContig) ? F : null;
  const st = full.map((x) => {
    const lead = nd - x.ndim;
    return shape.map((n, i) => (i < lead || n === 1 || x.shape[i - lead] === 1 ? 0 : x.strides[i - lead]));
  });
  const perm = iterAxisOrder(nd, st);
  return perm.every((v, i) => v === nd - 1 - i) ? null : perm;
}
// (an elementwise result as NumPy's ufunc allocates it (B1429): in ufuncPerm's order for the operands, computed in
// it, not copied into it: compute runs on the operands' axes permuted (an operand of fewer dimensions given its
// leading length-1 ones), outermost first, so that its C-ordered result is laid out in that order, and the result's
// axes are put back. A list or other sequence operand is converted first, C-ordered, as NumPy converts it; an
// operand of another kind of array leaves the result C-ordered)
function laidOut(ops: any[], compute: (ops: any[]) => any): any {
  const conv = ops.map((x) => {
    x = unflat(x);
    if (x instanceof NDArray) return loopArray(x);
    if (!isSeq(x)) return x;
    const W = operand(x);
    return W.weak === null ? W.arr : x;
  });
  if (conv.some((x) => (anyArray(x) && !(x instanceof NDArray)) || isSeq(x))) return compute(conv);
  const arrs = conv.filter((x): x is NDArray => x instanceof NDArray);
  const perm = ufuncPerm(arrs, ufuncOrder);
  if (perm === null) return compute(conv);
  const nd = perm.length, C = perm.slice().reverse();
  const r = compute(conv.map((x) => {
    if (!(x instanceof NDArray) || x.ndim === 0) return x;
    const k = nd - x.ndim;
    const v = k ? viewOf(new NDArray(x.dt, x.data, [...new Array(k).fill(1), ...x.shape], [...new Array(k).fill(0), ...x.strides], x.offset, x.base ?? x), x) : x;
    return transpose(v, C);
  }));
  if (!(r instanceof NDArray) || r.ndim !== nd) return r;
  const inv: number[] = new Array(nd);
  C.forEach((ax, j) => (inv[ax] = j));
  // (a fresh C-ordered result: its own axes put back, the array its own; anything else a view put back)
  if (r.base !== null || r.offset !== 0 || !r.isC() || arrs.some((x) => x.data === r.data)) return transpose(r, inv);
  r.shape = inv.map((j) => r.shape[j]);
  r.strides = inv.map((j) => r.strides[j]);
  return r;
}
// (an index a flat iterator refuses, in NumPy's words (its prepare_index over one dimension): None, a tuple of more
// than one index, or of one with an ellipsis or None; and, assigned to, an empty tuple or one of an ellipsis alone)
const FLAT_BOOL = "boolean indices for iterators are not supported because of previous behavior that was confusing (valid boolean indices are expected to work in the future)";
function flatIndexCheck(f: FlatIter, k: any, set: boolean): void {
  const only = "only integers, slices (`:`), ellipsis (`...`) and integer or boolean arrays are valid indices";
  if (k === null) raise(T.IndexError, only);
  if (!(Array.isArray(k) && (k as any).$t)) return;
  let used = 0, ell = 0, none = false;
  for (const x of k) {
    // (a boolean scalar in a tuple, Python's too, refused where it is reached)
    if (!(x instanceof NDArray) && !none && boolScalarIndex(x) !== undefined) raise(T.IndexError, FLAT_BOOL);
    if (x === Obj.Ellipsis) {
      if (ell++) raise(T.IndexError, "an index can only have a single ellipsis ('...')");
    } else if (x === null) none = true;
    else used++;
  }
  if (used > 1) raise(T.IndexError, `too many indices for flat iterator: flat iterator is 1-dimensional, but ${used} were indexed`);
  if (none || (ell && used)) {
    // The first valid component rewinds the iterator before the next
    // one is refused. A leading None fails before the rewind.
    if (k[0] !== null) f.seek(0);
    raise(T.IndexError, only);
  }
  if (set && used === 0) raise(T.IndexError, "Assigning to a flat iterator with a 0-D index is not supported");
}
// Admit list conversion, casts, index snapshots and Fortran copies together
// before allocating any of them. A same-dtype assignment normally reads live.
function admitFlat(c: NDArray, value: any, fortran: boolean, need: number) {
  if (isSeq(value)) {
    let leaves = 0, kind = "b", other = false;
    const walk = (x: any): void => {
      if (isSeq(x)) {
        for (const y of seqItems(x)) walk(y);
        return;
      }
      leaves++;
      const w = typeof x === "string" ? null : pyScalar(x, isRational(x));
      if (w === null || w.dt !== null) other = true;
      else if (w.kind === "c" || (w.kind === "f" && kind !== "c") || (w.kind === "i" && kind === "b")) kind = w.kind;
    };
    walk(value);
    const dt = other ? null : { b: D.bool, i: D.int64, f: D.float64, c: D.complex128 }[kind]!;
    need += leaves * (dt ? dt.itemsize : 16) + (dt === c.dt ? 0 : leaves * c.dt.itemsize);
  } else if (value instanceof NDArray && value.dt !== c.dt) need += value.size * c.dt.itemsize;
  const fcopy = fortran && value instanceof NDArray && value.dt === c.dt && !fContig(value);
  if (fcopy) need += value.size * c.dt.itemsize;
  admitWork(need, "flat assignment");
}
interface IterReduce {
  out: NDArray | null; // (a given out=, of a real float dtype)
  mask: NDArray | null; // (where=, broadcast to the operand's shape)
  first: boolean; // (no identity: initial=None)
  start: number; // (the identity or initial, in rt)
  hasStart: boolean; // (initial= given: no contiguous fast path)
  inner: (d: any, off: number, n: number, st: number) => number;
  fold: (x: number, y: number) => number;
  cast: boolean; // (the operand converted to rt as it is read)
  check?: (r: NDArray) => void; // (the result's floating-point errors, read before it is written into out=)
}
function iterReduce(a: NDArray, ax: number[], keepdims: boolean, rt: DType, o: IterReduce): NDArray {
  const nd = a.ndim, { out, mask, inner, fold } = o;
  const red = a.shape.map(() => false);
  for (const i of ax) red[i] = true;
  const outAxis: number[] = new Array(nd);
  const outShape: number[] = [];
  for (let i = 0; i < nd; i++) {
    if (red[i] && !keepdims) outAxis[i] = -1;
    else {
      outAxis[i] = outShape.length;
      outShape.push(red[i] ? 1 : a.shape[i]);
    }
  }
  const castIn = o.cast || a.dt !== rt || isUnaligned(a);
  // try_reduce_contiguous: a whole reduction of a C- or F-contiguous (or 1-d) aligned operand in its own dtype, with no
  // out, mask, initial or keepdims: one pairwise run through memory
  if (!out && !mask && !o.hasStart && !o.first && !keepdims && ax.length === nd && !castIn && a.size > 0 && (nd <= 1 || a.isC() || fContigNd(a))) {
    const r = empty([], rt);
    const st = nd === 1 ? a.strides[0] : 1;
    r.data[0] = fold(o.start, inner(a.data, a.offset, a.size, st));
    return r;
  }
  // (the iterator's strides per axis: 0 along a length-1 axis, and the result's along a reduced one)
  const sA = a.shape.map((n, i) => (n === 1 ? 0 : a.strides[i]));
  const sM = mask ? a.shape.map((n, i) => (n === 1 ? 0 : mask.strides[i])) : null;
  const outSt = (r: NDArray) => a.shape.map((n, i) => (red[i] || n === 1 ? 0 : r.strides[outAxis[i]]));
  let sO = out ? outSt(out) : a.shape.map(() => 0);
  const perm = nd > 1 ? iterAxisOrder(nd, sM ? [sO, sA, sM] : [sO, sA]) : nd === 1 ? [0] : [];
  // (the result: out, or one allocated in the iterator's order; out overlapping an operand is replaced by such a
  // temporary, written back at the end (COPY_IF_OVERLAP))
  const overlap = out !== null && (extentsOverlap(out, a) || (mask !== null && extentsOverlap(out, mask)));
  const order = perm.map((i) => outAxis[i]).filter((j) => j >= 0);
  const own = !out || overlap, rshape = out ? out.shape : outShape;
  // (an allocated result's strides, its storage made once the work is admitted, below)
  const rstrides = own ? stridesInOrder(rshape, order) : out!.strides;
  if (own) sO = a.shape.map((n, i) => (red[i] || n === 1 ? 0 : rstrides[outAxis[i]]));
  const castOut = !own && (out!.dt !== rt || isUnaligned(out!));
  // (the iterator's dimensions, innermost first, then coalesced: per operand (result, operand, mask) its stride)
  const nop = mask ? 3 : 2;
  const plan = bufferPlan(perm.map((i) => ({ n: a.shape[i], s: sM ? [sO[i], sA[i], sM[i]] : [sO[i], sA[i]] })), nop, [castOut, castIn, false], [ax.length > 0, false, false]);
  const { dims, usingReduce, isRed, buffered, oneStride, inSt, outerSt, bufsize, core, odim } = plan, nD = dims.length;
  // (the allocated result and the buffers admitted together, before either is made)
  admitWork((own ? prod(rshape) * rt.itemsize : 0) + (a.size > 0 ? buffered.reduce((m, b) => m + (b ? 8 * bufsize : 0), 0) : 0), "the reduction");
  const res = own ? new NDArray(rt, new rt.ctor(prod(rshape)), rshape.slice(), rstrides) : out!;
  // (an integer or bool out=: each buffer's sums cast into it as NumPy's float-to-int cast, its invalid values warned
  // once, "in reduce"; the starting values written into it by the same cast, as NumPy casts initial into out=)
  const toOut = castOut && !out!.dt.cplx && out!.dt.kind !== "f" ? (v: number) => floatToInt(out!.dt, v) : null;
  if (toOut) castInvalid = false;
  const toRes = toOut && res === out ? toOut : (v: number) => castNum(res.dt, v);
  // (the result's starting values: the identity or initial, else each first element, as PyArray_CopyInitialReduceValues)
  let skip = 0;
  if (!o.first) {
    const v = toRes(o.start);
    loop1(res.shape, res.strides, res.offset, (p) => (res.data[p] = v));
  } else if (a.size > 0) {
    const kept = a.shape.map((_, i) => i).filter((i) => !red[i]);
    const fshape = kept.map((i) => a.shape[i]), fst = kept.map((i) => a.strides[i]), rst = kept.map((i) => res.strides[outAxis[i]]);
    loop2(fshape, fst, a.offset, rst, res.offset, (p, q) => (res.data[q] = toRes(a.data[p])));
    skip = prod(fshape);
  }
  // (that cast's invalid values warned (or raised) as a cast's, out= keeping them; the reduction warns again at its end)
  if (toOut && castInvalid) {
    warnInvalidCast();
    castInvalid = true;
  }
  const done = (): NDArray => {
    // (the errors raised before an overlapping out= is written, as NumPy's iterator writes its copy back after)
    o.check?.(res);
    if (res !== out && out) assign(out, res);
    if (toOut) {
      const old = castLabel;
      castLabel = "reduce";
      try {
        warnInvalidCast();
      } finally {
        castLabel = old;
      }
    }
    return out ?? res;
  };
  if (a.size === 0) return done();
  // (the operands' data and starting offsets; a buffered operand's buffer, of values in rt (a mask's bytes))
  const data = [res.data, a.data, mask?.data], base = [res.offset, a.offset, mask?.offset ?? 0];
  const bufs: any[] = buffered.map((b) => (b ? new Float64Array(bufsize) : null));
  const reusable = new Array(nop).fill(false);
  const itersize = dims.reduce((m, d) => m * d.n, 1);
  const idx = new Array(nD).fill(0), ptr = new Array(nop).fill(0);
  let prevPtr: number[] | null = null;
  // (an operand's transfer between its array and its buffer, as npyiter_fill_buffercopy_params sets it up)
  // (n elements between an operand's array, from p by sst, and its buffer, from j0 by bst; read in rt, NumPy's cast:
  // a float32 rounding, a float64 exact; a mask's bytes as 0 or 1)
  const r32 = rt === D.float32;
  const line = (k: number, write: boolean, p: number, sst: number, j0: number, bst: number, n: number) => {
    const buf = bufs[k], d = data[k];
    if (write && toOut) for (let j = 0, q = j0; j < n; j++, p += sst, q += bst) d[p] = toOut(buf[q]);
    else if (write) for (let j = 0, q = j0; j < n; j++, p += sst, q += bst) d[p] = buf[q];
    else if (k === 2) for (let j = 0, q = j0; j < n; j++, p += sst, q += bst) buf[q] = d[p] ? 1 : 0;
    else if (r32 && !(d instanceof Float32Array)) for (let j = 0, q = j0; j < n; j++, p += sst, q += bst) buf[q] = f32(d[p]);
    else if (sst === 1 && bst === 1) buf.set(d.subarray(p, p + n), j0);
    else for (let j = 0, q = j0; j < n; j++, p += sst, q += bst) buf[q] = d[p];
  };
  // (an operand's transfer between its array and its buffer, as npyiter_fill_buffercopy_params sets it up)
  const transfer = (k: number, ts: number, outersize: number, write: boolean) => {
    if (isRed[k] && dims[odim].s[k] !== 0) return line(k, write, ptr[k], dims[odim].s[k], 0, outerSt[k], outersize);
    let n = ts, bst = inSt[k];
    if (isRed[k] && n > core) n = core;
    if (oneStride[k]) {
      const sst = dims[0].s[k];
      return sst === 0 ? line(k, write, ptr[k], 0, 0, 0, 1) : line(k, write, ptr[k], sst, 0, bst, n);
    }
    // (a multi-dimensional walk from the buffer's start, a run of the innermost dimension at a time)
    const c = idx.slice();
    let p = ptr[k], j = 0;
    while (j < n) {
      const run = Math.min(dims[0].n - c[0], n - j);
      line(k, write, p, dims[0].s[k], j * bst, bst, run);
      j += run;
      p += run * dims[0].s[k];
      c[0] += run;
      let e = 0;
      while (e < nD - 1 && c[e] === dims[e].n) {
        p -= dims[e].s[k] * dims[e].n;
        c[e] = 0;
        e++;
        c[e]++;
        p += dims[e].s[k];
      }
    }
  };
  // (the add loop over n elements: into one result (its stride 0), pairwise, else element by element)
  const addLoop = (od: any, op: number, os: number, id: any, ip: number, is: number, n: number) => {
    if (os === 0) od[op] = fold(od[op], inner(id, ip, n, is));
    else for (let j = 0; j < n; j++, op += os, ip += is) od[op] = fold(od[op], id[ip]);
  };
  let iterindex = 0, polls = 0;
  while (iterindex < itersize) {
    // npyiter_goto_iterindex
    let r = iterindex;
    for (let k = 0; k < nop; k++) ptr[k] = base[k];
    for (let e = 0; e < nD; e++) {
      const n = dims[e].n;
      idx[e] = r % n;
      r = Math.floor(r / n);
      for (let k = 0; k < nop; k++) ptr[k] += idx[e] * dims[e].s[k];
    }
    // npyiter_copy_to_buffers
    const coreoff = iterindex % core;
    let ts = bufsize;
    const remOuter = dims[odim].n - idx[odim];
    if (coreoff) ts = core - coreoff;
    else if (ts > core * remOuter) ts = core * remOuter;
    if (ts > itersize - iterindex) ts = itersize - iterindex;
    let sz = ts, outersize = 0;
    if (usingReduce) {
      outersize = Math.floor(ts / core);
      if (outersize > 1) sz = core;
    }
    for (let k = 0; k < nop; k++) {
      if (!buffered[k]) continue;
      if (prevPtr !== null && prevPtr[k] === ptr[k] && reusable[k]) continue;
      reusable[k] = ts === bufsize || (ts >= core && isRed[k] && dims[odim].s[k] === 0);
      transfer(k, ts, outersize, false);
    }
    // (the inner loop, once, or the reduce double loop's outersize times)
    const calls = usingReduce ? Math.max(1, outersize) : 1;
    const od = buffered[0] ? bufs[0] : data[0], id = buffered[1] ? bufs[1] : data[1];
    const md = mask ? (buffered[2] ? bufs[2] : data[2]) : null;
    const os = inSt[0], is = inSt[1], ms = mask ? inSt[2] : 0;
    for (let pos = 0; pos < calls; pos++) {
      let op = (buffered[0] ? 0 : ptr[0]) + pos * outerSt[0], ip = (buffered[1] ? 0 : ptr[1]) + pos * outerSt[1];
      if (md) {
        // (the masked loop: each run of kept elements through the add loop)
        let mp = (buffered[2] ? 0 : ptr[2]) + pos * outerSt[2];
        for (let j = 0; j < sz; ) {
          if (!md[mp + j * ms]) {
            j++;
            continue;
          }
          let e = j + 1;
          while (e < sz && md[mp + e * ms]) e++;
          addLoop(od, op + j * os, os, id, ip + j * is, is, e - j);
          j = e;
        }
        continue;
      }
      let n = sz;
      if (skip > 0) {
        // (reduce_loop's first visits: the first elements, already in the result, skipped)
        let firstVisit = !(usingReduce && pos !== 0 && outerSt[0] === 0);
        for (let e = 0; e < nD && firstVisit; e++) if (dims[e].s[0] === 0 && idx[e] !== 0) firstVisit = false;
        if (firstVisit) {
          if (os === 0) {
            n--;
            skip--;
            ip += is;
          } else {
            skip -= n;
            n = 0;
          }
        }
      }
      if (n > 0) addLoop(od, op, os, id, ip, is, n);
    }
    iterindex += sz * calls;
    // npyiter_copy_from_buffers: a buffered result written back
    if (buffered[0]) transfer(0, usingReduce ? sz * outersize : sz, outersize, true);
    prevPtr = usingReduce ? ptr.slice() : null;
    if (((polls += sz * calls) & ~1023) !== 0) {
      polls = 0;
      O.pollInterrupt();
    }
  }
  return done();
}
// (an F-contiguous array, its own length-1 axes aside)
function fContigNd(a: NDArray): boolean {
  let want = 1;
  for (let d = 0; d < a.ndim; d++) {
    if (a.shape[d] !== 1 && a.strides[d] !== want) return false;
    want *= a.shape[d];
  }
  return true;
}
// (np.errstate over a float reduction: NumPy's loop raises the overflow flag when two finite values sum past the
// largest float, the invalid flag when infinities of both signs meet; read here from the result, an infinity from
// finite values, a NaN from none, as _check_ufunc_fperr reports them; start: the initial value, as an element)
function reduceFpErrors(r: NDArray, a: NDArray, start = 0, rt: DType | null = null): void {
  // (and a float64 operand read into float32, every element (where= masks the sum, not the cast): its overflow flag
  // where a finite element rounds past float32's largest, B1429)
  let castOver = false;
  if (rt === D.float32 && a.dt === D.float64) loop1(a.shape, a.strides, a.offset, (p) => {
    const v = a.data[p];
    if (!castOver && Number.isFinite(v) && !Number.isFinite(f32(v))) castOver = true;
  });
  let inf = false, nan = false;
  loop1(r.shape, r.strides, r.offset, (p) => {
    const v = r.data[p];
    if (v !== v) nan = true;
    else if (v === Infinity || v === -Infinity) inf = true;
  });
  if (!inf && !nan) {
    if (castOver) scalarStatus("over", "reduce");
    return;
  }
  let ainf = start === Infinity || start === -Infinity, anan = start !== start;
  loop1(a.shape, a.strides, a.offset, (p) => {
    const v = a.data[p];
    if (v !== v) anan = true;
    else if (v === Infinity || v === -Infinity) ainf = true;
  });
  const over = castOver || (inf && !ainf) || (nan && !anan && !ainf), invalid = nan && !anan;
  if (over) scalarStatus("over", "reduce");
  if (invalid) scalarStatus("invalid", "reduce");
}

// A contiguous run's sum and its count of nonzero values: a bool (or uint8) array's Uint8Array in loops of their own,
// so their element reads stay monomorphic, any other storage in the general ones; Stop polled after each 1024
// elements (a pending one taken before any is read, at the caller)
function sumU8(d: Uint8Array, o: number, m: number): number {
  let t = 0;
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) t += d[o + k];
    O.pollInterrupt();
  }
  return t;
}
function sumRun(d: any, o: number, m: number): number {
  let t = 0;
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) t += d[o + k];
    O.pollInterrupt();
  }
  return t;
}
function nonzeroU8(d: Uint8Array, o: number, m: number): number {
  let t = 0;
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    // (branch-free: (b + 255) >> 8 is 1 for each byte 1..255 and 0 for 0, so a random mask costs no mispredictions)
    for (let k = k0; k < e; k++) t += (d[o + k] + 255) >> 8;
    O.pollInterrupt();
  }
  return t;
}
function nonzeroRun(d: any, o: number, m: number): number {
  let t = 0;
  for (let k0 = 0; k0 < m; k0 += 1024) {
    const e = Math.min(m, k0 + 1024);
    for (let k = k0; k < e; k++) t += d[o + k] !== 0 ? 1 : 0;
    O.pollInterrupt();
  }
  return t;
}

// (first: no identity, NumPy's initial=None: each result starts from its first element; see reduceAxes. mask: a
// where= mask of a's shape, maskedSum. part: a complex array's real or imaginary part, summed pairwise as NumPy sums
// the complex array, pairwiseCplx)
// (cast: the operand converted on the way, a real array into a complex dtype: NumPy's buffered loop, 8192 elements a
// time, each converted as read)
function sum(a: NDArray, axis: any, keepdims: boolean, dtype: any = null, first = false, mask: NDArray | null = null, part = false, cast = false): any {
  const rt = dtype !== null ? toDtype(dtype) : sumType(a.dt);
  const axs = axesArg(axis, a.ndim);
  // (the whole of a C-ordered bool or narrow integer array summed in its default int64 or uint64 (np.sum(s == "b"),
  // a resampling loop's count): one loop over the stored values, exact in doubles where every partial sum stays below
  // 2**53, as the fold below adds them; any order of exact integer additions gives the same total)
  // (a byte-swapped float32 is as narrow, and its sum's dtype is another one too, but its sums round)
  if (axs === null && mask === null && !part && !cast && !keepdims && a.ndim > 0 && (a.dt.kind === "b" || a.dt.isInt) && rt === sumType(a.dt) && rt !== a.dt
      && a.size > 0 && a.size * 2 ** (8 * a.dt.itemsize) <= 2 ** 53 && a.isC()) {
    // (a bool element counts 1 whatever nonzero byte it holds (one from frombuffer of raw bytes, say), as NumPy's cast
    // to int64 reads it)
    const d = a.data, o = a.offset, m = a.size;
    O.pollInterrupt();
    const t = a.dt.kind === "b" ? nonzeroU8(d, o, m) : d instanceof Uint8Array ? sumU8(d, o, m) : sumRun(d, o, m);
    const out = empty([], rt);
    out.data[0] = t;
    return finish(out, axis, keepdims);
  }
  const outN = axs === null ? 1 : prod(a.shape.filter((_, i) => !axs.includes(i)));
  if (a.dt.cplx && !rt.cplx && !part) {
    // (a complex operand in a real dtype: its real parts, converted as NumPy's cast converts them, with its
    // ComplexWarning (a bool dtype reads both parts: not this))
    if (rt.kind === "b") a = unary("logical_not", unary("logical_not", a));
    else {
      warnComplexCast();
      a = realPart(a);
      cast = true; // (converted as read, through NumPy's buffer, 8192 at a time, B74)
    }
  }
  if (!a.dt.cplx && rt.cplx) {
    // (a real operand summed in a complex dtype: each element cast to it, so its real parts summed in the part's
    // precision, as NumPy sums the complex array (its pairwise order), and every imaginary part zero)
    const r = sum(a, axis, keepdims, rt === D.complex64 ? D.float32 : D.float64, first, mask, true, true);
    // (the imaginary parts: a masked sum's imaginary start)
    const im = !(r instanceof NDArray) ? maskedStartIm : maskedStartIm ? binary("add", imagPart(r), maskedStartIm) : imagPart(r);
    return combineComplex(r, im, rt);
  }
  if (a.dt.cplx) {
    // (the whole complex sum admitted first: the real and imaginary sums,
    // each with its accumulator, and the combined result; the hardening review's
    // LIMIT-PR56-1; the parts are views, not copies)
    admitWork(outN * (2 * (8 + 8) + 16), "sum");
    const re = realPart(a), im = imagPart(a);
    // (into another complex dtype: each part converted to its precision as read, as NumPy's buffer converts it, B74)
    const pt = rt.cplx && rt !== a.dt ? (rt === D.complex64 ? D.float32 : D.float64) : null;
    const s = maskedStart, r = sum(re, axis, keepdims, pt, first, mask, true, pt !== null);
    maskedStart = maskedStartIm;
    const i = sum(im, axis, keepdims, pt, first, mask, true, pt !== null);
    maskedStart = s;
    return combineComplex(r, i, rt.cplx ? rt : a.dt);
  }
  // (a float sum: NumPy's reduction iterator, iterReduce (B1429), but for the sums whose walk reduceAxes takes as
  // NumPy's does: a C-ordered operand in the sum's own dtype, wholly, over its last axis or its leading axes, from the
  // identity. A where= mask True everywhere by broadcasting changes nothing in NumPy's order: dropped)
  if ((rt === D.float32 || rt === D.float64) && "biuf".includes(a.dt.kind)) {
    const md = mask !== null && !(mask.strides.every((s) => s === 0) && mask.data[mask.offset]) ? mask : null;
    const nd = a.ndim, red = axs === null ? null : [...axs].sort((x, y) => x - y);
    const walked = !first && md === null && !sumHasStart && !cast && a.dt === rt && a.isC() && !isUnaligned(a)
      && (red === null || red.length === nd || red.every((x, i) => x === i) || (red.length === 1 && red[0] === nd - 1));
    const inner = rt === D.float32 ? (part ? pairwiseCplx32 : pairwise32) : part ? pairwiseCplx : pairwise;
    const fold = rt === D.float32 ? (x: number, y: number) => f32(x + y) : (x: number, y: number) => x + y;
    let r: NDArray;
    if (walked) {
      admitWork(outN * (rt.itemsize + 8), "sum");
      r = reduceAxes(a, axs, keepdims, rt, 0, fold, inner, false);
    } else {
      admitWork(outN * rt.itemsize, "sum");
      const ax = axs === null ? a.shape.map((_, i) => i) : [...new Set(axs)];
      r = iterReduce(a, ax, keepdims, rt, { out: null, mask: md, first, start: maskedStart, hasStart: sumHasStart, inner, fold, cast });
    }
    if (!part && !fpWatch) reduceFpErrors(r, a, sumHasStart ? maskedStart : 0, rt);
    return finish(r, axis, keepdims);
  }
  if (mask === null && sumHasStart) mask = new NDArray(D.bool, [1], a.shape.slice(), a.shape.map(() => 0));
  // (a float sum of another dtype sums a converted copy: that copy, the
  // output and its accumulator admitted first; LIMIT-PR55-3)
  const widen = rt !== a.dt && rt.kind === "f";
  // (an unmasked float sum is NumPy's masked sum with every element kept (a mask of one True, broadcast), #2088: so
  // taken, unless it is one reduceAxes walks as NumPy does, a C-ordered array's whole, last axis or leading axes,
  // in its own dtype; a sum that converts its operand goes through NumPy's buffer, 8192 elements at a time)
  // (a float operand summed in an integer or bool dtype: NumPy converts each element before adding it, as the masked
  // sum does)
  if (mask === null && !first && cast) mask = new NDArray(D.bool, [1], a.shape.slice(), a.shape.map(() => 0));
  if (mask === null && !first && (rt.kind === "f" || a.dt.kind === "f")) {
    const nd = a.ndim, red = axs === null ? null : [...axs].sort((x, y) => x - y);
    const walked = rt.kind === "f" && a.isC() && !widen && (red === null || red.length === nd || red.every((x, i) => x === i) || (red.length === 1 && red[0] === nd - 1));
    // (its one element a plain array: no typed buffer before the work is admitted)
    if (!walked) mask = new NDArray(D.bool, [1], a.shape.slice(), a.shape.map(() => 0));
  }
  // (a float operand summed without an identity in an integer or bool dtype: converted first, each element as NumPy
  // converts it before adding, the first included)
  const narrow = mask === null && first && rt.kind !== "f" && a.dt.kind === "f";
  admitWork(((widen || narrow) && mask === null ? a.size * rt.itemsize : 0) + outN * (rt.itemsize + 8), "sum");
  const src = (widen || narrow) && mask === null ? copy(a, rt) : a;
  const init = first ? -0 : 0;
  if (mask !== null) {
    // (the operand itself, in its own layout (NumPy's iterator orders the axes by it), its values converted as read)
    const ax = axs === null ? a.shape.map((_, i) => i) : axs;
    if (rt === D.float32) return finish(maskedSum(a, mask, ax, keepdims, rt, (x, y) => f32(x + y), part ? pairwiseCplx32 : pairwise32, cast || rt !== a.dt), axis, keepdims);
    const add = isWide(rt) ? wideAdd(rt) : (x: number, y: number) => x + y;
    const r = maskedSum(a, mask, ax, keepdims, rt, add, rt.kind === "f" ? (part ? pairwiseCplx : pairwise) : undefined, cast || rt !== a.dt);
    warnInvalidReduce();
    return finish(r, axis, keepdims);
  }
  if (rt === D.float32) return finish(reduceAxes(src, axesArg(axis, a.ndim), keepdims, rt, init, (x, y) => f32(x + y), part ? pairwiseCplx32 : pairwise32, first), axis, keepdims);
  // (int64: each partial sum checked, as wideExact)
  const add = isWide(rt) ? wideAdd(rt) : (x: number, y: number) => x + y;
  return finish(reduceAxes(src, axesArg(axis, a.ndim), keepdims, rt, init, add, rt.kind === "f" ? (part ? pairwiseCplx : pairwise) : undefined, first), axis, keepdims);
}
// The product of a complex array (or of one into a complex dtype) over the
// axes: each output element the product of its reduced elements, one at a
// time from the first, in C order of the reduced axes, with NumPy's complex
// product (ac - bd, ad + bc), rounded to complex64 at each step for that
// dtype. NumPy walks a non-contiguous array in its memory order instead, so
// when products under- or overflow on the way the two can differ: for
// np.array([[1e-200, 1e200], [1e-200, 1e200]], dtype=complex).T NumPy gives
// 1+0j and this 0j (as the real fold does for a real array), a known
// traversal-order limitation.
function complexProd(a: NDArray, axes: number[] | null, keepdims: boolean, rt: DType, init: [number, number] | null = null, mask: NDArray | null = null): NDArray {
  // (prod passes a complex operand in a real dtype as its real parts, with NumPy's ComplexWarning; never here)
  if (a.dt.cplx && !rt.cplx) raise(T.TypeError, `prod: a complex array multiplied in the real dtype ${rt.name} would lose its imaginary parts; take .real first`);
  const nd = a.ndim;
  const ax = axes === null ? a.shape.map((_, i) => i) : [...new Set(axes.map((x) => normAxis(x, nd)))].sort((x, y) => x - y);
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  // (the reduced elements in prodOrder's order, each its value in rt)
  const { off, rshape, rst, order } = prodOrder(a, ax, rt, mask);
  const outShape = keep.map((i) => a.shape[i]);
  const out = empty(outShape, rt);
  const f32 = rt === D.complex64;
  const cin = a.dt.cplx, d = a.data, o = out.data;
  const val = (p: number): [number, number] => {
    const xr = cin ? d[2 * p] : d[p], xi = cin ? d[2 * p + 1] : 0;
    return f32 ? [Math.fround(xr), Math.fround(xi)] : [xr, xi];
  };
  const kshape = keep.map((i) => a.shape[i]), kst = keep.map((i) => a.strides[i]);
  if (mask !== null) {
    // (where=, #1944: as NumPy's masked reduction, from 1 (or initial) through the kept elements only, each multiplied
    // in, in the order its iterator takes for the input, the result and the mask)
    const md = mask.data, kmst = keep.map((i) => mask.strides[i]), rmst = order.map((i) => mask.strides[i]);
    loop2(kshape, kst, off, kmst, mask.offset, (p0, m0, r) => {
      let [re, im] = init ? (f32 ? [Math.fround(init[0]), Math.fround(init[1])] : init) : [1, 0];
      loop2(rshape, rst, p0, rmst, m0, (p, q) => {
        if (!md[q]) return;
        const [xr, xi] = val(p);
        [re, im] = [re * xr - im * xi, re * xi + im * xr];
        if (f32) [re, im] = [Math.fround(re), Math.fround(im)];
      });
      o[2 * r] = re;
      o[2 * r + 1] = im;
    });
    return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
  }
  loop1(kshape, kst, off, (p0, r) => {
    // (from the first element, as NumPy's reduction: 1 only for none;
    // initial= starts the product, as NumPy's)
    let re = 1, im = 0, first = init === null;
    if (init) [re, im] = f32 ? [Math.fround(init[0]), Math.fround(init[1])] : init;
    loop1(rshape, rst, p0, (p) => {
      const [xr, xi] = val(p);
      if (first) {
        [re, im] = [xr, xi];
        first = false;
        return;
      }
      [re, im] = [re * xr - im * xi, re * xi + im * xr];
      if (f32) [re, im] = [Math.fround(re), Math.fround(im)];
    });
    o[2 * r] = re;
    o[2 * r + 1] = im;
  });
  return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
}
function finish(r: NDArray, axis: any, keepdims: boolean): any {
  // (a 0-d result is NumPy's scalar, keepdims or not: a 0-d array's reduction kept as 0-d, #1907)
  return r.ndim === 0 ? pyScalarOf(r.dt, r.data, r.offset) : freshResult(r);
}
// (a complex array's components are views of it, read-only where it is,
// as NumPy's; a real array's imag is a new read-only array of zeros)
function realPart(a: NDArray): NDArray {
  if (!a.dt.cplx) return a;
  const dt = withOrder(a.dt.itemsize === 8 ? D.float32 : D.float64, a.dt.order);
  const v = new NDArray(dt, a.data, a.shape, a.strides.map((s) => 2 * s), 2 * a.offset, a.base ?? a);
  v.ro = a.ro;
  return v;
}
function imagPart(a: NDArray): NDArray {
  if (!a.dt.cplx) {
    const z = empty(a.shape, a.dt);
    z.ro = true;
    return z;
  }
  const dt = withOrder(a.dt.itemsize === 8 ? D.float32 : D.float64, a.dt.order);
  const v = new NDArray(dt, a.data, a.shape, a.strides.map((s) => 2 * s), 2 * a.offset + 1, a.base ?? a);
  v.ro = a.ro;
  return v;
}
// A real scalar as a JS number: through a NumPy scalar's box and an
// integral float's FloatBox.
function realNum(x: any): number {
  let v = Obj.unbox(x);
  if (v instanceof Obj.FloatBox) v = v.v;
  return typeof v === "bigint" ? Number(v) : (v as number);
}

function combineComplex(r: any, i: any, dt: DType): any {
  if (!(r instanceof NDArray)) {
    const v = new PyComplex(realNum(r), realNum(i));
    const ctor = scalarCtors[dt.name];
    return ctor ? Obj.callObj(ctor, [v]) : v;
  }
  // (laid out as the real parts' sum, which NumPy's iterator laid out as the operand (B1429); each part read by its
  // strides)
  const compact = r.offset === 0 && r.data.length === r.size && r.size > 0;
  admitArray(r.shape, dt);
  const out = compact ? new NDArray(dt, new dt.ctor(2 * r.size), r.shape.slice(), r.strides.slice()) : empty(r.shape, dt);
  const od = out.data, rd = r.data, id = i.data;
  loop3(r.shape, out.strides, out.offset, r.strides, r.offset, i.strides, i.offset, (p, q, s) => {
    od[2 * p] = rd[q];
    od[2 * p + 1] = id[s];
  });
  return out;
}

// NumPy's float32/float64 maximum, minimum, fmax and fmin reductions as its loops compute them on x86-64 with AVX2
// (its default dispatch there: 256-bit vectors of W = 4 doubles or 8 floats), modelled lane by lane, so that the
// signed zero a tie leaves, and which NaN, are NumPy's (B74). Its vector max (and min) gives the second operand on a
// tie; maximum/minimum's scalar step too; fmax/fmin's scalar step (C's fmax) as each call site was compiled.
// NumPy's iterator walks the operand's axes by stride, the smallest innermost, coalescing those that chain; each
// result starts from initial, or from its first element (copied first, then skipped). The inner loop is then:
// - a run of reduced elements of stride 1: W lanes from the result so far, each block of 8W elements reduced as a
//   tree of 8 vectors into them, then each block of W, then the lanes as a tree (fmax/fmin's NaN lanes as -inf/+inf
//   unless all are NaN; maximum/minimum's any NaN NaN), then the tail element by element (fmax/fmin keeping the
//   result on a tie);
// - a run of reduced elements of another stride: 8 scalar accumulators from the first 8 elements, each next block
//   of 8 folded in (fmax/fmin keeping the accumulator on a tie), a tree of them folded into the result, then the
//   tail element by element (fmax/fmin taking the element on a tie);
// - a row of kept elements (the reduced axes outer): folded elementwise into the result row, W lanes at a time,
//   then the tail (fmax/fmin's first W/2 elements keep the result on a tie, the rest take the element; a strided
//   float32 row's all take it).
// A broadcast axis (stride 0), a negative stride or an empty operand is null: the caller's fold. Other dispatches
// (AVX-512's 8 doubles, none) give other signed zeros in longer runs: these are AVX2's.
function simdMinmax(a: NDArray, axes: number[] | null, isMax: boolean, fm: boolean, init: number | null, mask: NDArray | null = null): NDArray | null {
  if (a.dt !== D.float32 && a.dt !== D.float64) return null;
  const nd = a.ndim, W = a.dt === D.float32 ? 8 : 4;
  const ax = axes === null ? a.shape.map((_, i) => i) : [...new Set(axes.map((x) => normAxis(x, nd)))];
  if (a.shape.some((n) => n === 0)) return null;
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  const R = ax.filter((i) => a.shape[i] > 1), K = keep.filter((i) => a.shape[i] > 1);
  const st = a.strides;
  // (an axis walked backwards, which NumPy's iterator may flip, or a reduced one broadcast: not modelled; a kept one
  // broadcast is a row read by stride 0)
  if (R.some((i) => st[i] <= 0) || K.some((i) => st[i] < 0)) return null;
  // (where=: a bool mask of a's shape; NumPy's masked loop reduces each run of kept elements, from initial)
  const md = mask ? mask.data : null, mst = mask ? mask.strides : a.shape.map(() => 0);
  const better = isMax ? (x: number, y: number) => x > y : (x: number, y: number) => x < y;
  const mx = (x: number, y: number) => (better(x, y) ? x : y); // (the vector max: the second on a tie or a NaN)
  // (maximum/minimum's step, vector or scalar: a NaN first operand kept, else mx, whose NaN second operand wins)
  const S = (x: number, y: number) => (x !== x ? x : mx(x, y));
  // (fmax/fmin's vector step: a NaN second operand skipped; their scalar steps, a tie to the first or the second)
  const V = fm ? (x: number, y: number) => (y !== y ? x : mx(x, y)) : S;
  const SA = fm ? (x: number, y: number) => (x !== x ? y : y !== y ? x : better(y, x) ? y : x) : S;
  const SB = fm ? (x: number, y: number) => (x !== x ? y : y !== y ? x : mx(x, y)) : S;
  const fill = isMax ? -Infinity : Infinity;
  let d = a.data;
  const lanes = new Float64Array(W);
  const tree = (): number => {
    let l = Array.from(lanes);
    if (fm) {
      if (l.every((x) => x !== x)) return l[0];
      l = l.map((x) => (x !== x ? fill : x));
    } else if (l.some((x) => x !== x)) return NaN;
    while (l.length > 1) {
      const h = l.length / 2;
      l = l.slice(0, h).map((x, i) => mx(x, l[i + h]));
    }
    return l[0];
  };
  const contig = (first: number, p: number, n: number): number => {
    lanes.fill(first);
    let i = 0;
    for (; n - i >= 8 * W; i += 8 * W) {
      for (let l = 0; l < W; l++) {
        const q = p + i + l;
        const r01 = V(d[q], d[q + W]), r23 = V(d[q + 2 * W], d[q + 3 * W]);
        const r45 = V(d[q + 4 * W], d[q + 5 * W]), r67 = V(d[q + 6 * W], d[q + 7 * W]);
        lanes[l] = V(lanes[l], V(V(r01, r23), V(r45, r67)));
      }
      if ((i & 65535) === 0) O.pollInterrupt();
    }
    for (; n - i >= W; i += W) for (let l = 0; l < W; l++) lanes[l] = V(lanes[l], d[p + i + l]);
    let r = tree();
    for (; i < n; i++) r = SA(r, d[p + i]);
    return r;
  };
  const strided = (first: number, p: number, n: number, s: number): number => {
    let out = first, i = 0;
    if (n >= 8) {
      const m = Array.from({ length: 8 }, (_, j) => d[p + j * s]);
      for (i = 8; i + 8 <= n; i += 8) {
        for (let j = 0; j < 8; j++) m[j] = SA(m[j], d[p + (i + j) * s]);
        if ((i & 65535) === 0) O.pollInterrupt();
      }
      out = SB(out, SB(SB(SB(m[0], m[1]), SB(m[2], m[3])), SB(SB(m[4], m[5]), SB(m[6], m[7]))));
    }
    for (; i < n; i++) out = SB(out, d[p + i * s]);
    return out;
  };
  // (the result row's elements, at out's positions k0 + pos[j], folded with a row of n elements from p by s)
  const bin = (od: any, k0: number, pos: number[], p: number, n: number, s: number, j0 = 0) => {
    let j = 0;
    for (; n - j >= W; j += W) for (let l = 0; l < W; l++) od[k0 + pos[j0 + j + l]] = V(od[k0 + pos[j0 + j + l]], d[p + (j + l) * s]);
    for (let c = 0; j < n; j++, c++) od[k0 + pos[j0 + j]] = (c < W / 2 && (s === 1 || a.dt === D.float64) ? SA : SB)(od[k0 + pos[j0 + j]], d[p + j * s]);
  };
  const kshape = keep.map((i) => a.shape[i]);
  admitWork(prod(kshape) * (a.dt.itemsize + 1), "the reduction");
  const out = empty(kshape, a.dt);
  const od = out.data;
  // (out's stride, C order, for each axis of a: 0 for a reduced one; and as NumPy allocates out, its kept axes laid
  // out in the operand's memory order, which decides what coalesces)
  const ost = a.shape.map((_, i) => (keep.includes(i) ? prod(keep.slice(keep.indexOf(i) + 1).map((j) => a.shape[j])) : 0));
  // (the axes in the iterator's order, innermost first, from the operand's strides and the mask's (a zero stride says
  // nothing, C order where they disagree))
  const perm = iterAxisOrder(nd, mask ? [st, mst] : [st]).filter((i) => R.includes(i) || K.includes(i));
  // With axis=() the buffered loop below already walks both operands in perm order.
  // A ones_like mask can determine that order on a broadcast axis (B74).
  if (mask && ax.length && iterAxisOrder(nd, [st]).filter((i) => R.includes(i) || K.includes(i)).join() !== perm.join()) return null;
  const kmem = perm.filter((i) => K.includes(i));
  const oit = a.shape.map((_, i) => (K.includes(i) ? prod(kmem.slice(0, kmem.indexOf(i)).map((j) => a.shape[j])) : 0));
  if (!R.length && init === null) {
    loop1(K.map((i) => a.shape[i]), K.map((i) => st[i]), a.offset, (p, k) => (od[k] = d[p]));
    return out;
  }
  // (the inner run, the chained axes of the innermost one's kind)
  const order = perm;
  const reduceInner = order.length > 0 && R.includes(order[0]);
  const run: number[] = [];
  for (const i of order) {
    if (R.includes(i) !== reduceInner) break;
    const prev = run[run.length - 1];
    if (run.length && (st[i] !== st[prev] * a.shape[prev] || oit[i] !== oit[prev] * a.shape[prev] || mst[i] !== mst[prev] * a.shape[prev])) break;
    run.push(i);
  }
  const outer = order.filter((i) => !run.includes(i)).reverse();
  const L = prod(run.map((i) => a.shape[i])), s = run.length ? st[run[0]] : 1, ms = run.length ? mst[run[0]] : 0;
  // (a row's elements, in memory order, as offsets in out)
  const pos: number[] = [];
  if (!reduceInner) {
    for (let j = 0; j < L; j++) {
      let r = j, q = 0;
      for (const i of run) {
        q += (r % a.shape[i]) * ost[i];
        r = Math.floor(r / a.shape[i]);
      }
      pos.push(q);
    }
  }
  const seen = new Uint8Array(od.length);
  if (init !== null) {
    od.fill(init);
    seen.fill(1);
  }
  if (!order.length) {
    if (!md || md[mask!.offset]) od[0] = SB(od[0], d[a.offset]); // (one element folded into initial: the scalar loop's tail)
    return out;
  }
  const agree = (x: number[]) => iterAxisOrder(nd, [x]).filter((i) => R.includes(i) || K.includes(i)).join() === perm.join();
  // (no axis reduced (axis=()), the kept ones not one run: buffered or not as NumPy's iterator chooses (its
  // npyiter_find_buffering_setup, the axes that chain for every operand merged first: a core of the inner ones,
  // buffered where an operand doesn't chain over it and the cost (1 + the operands buffered) / min(size, 8192) is no
  // worse); unbuffered, each row below, as before (B74))
  const ops = md ? [st, mst] : [st], dn: number[] = [], ds: number[][] = ops.map(() => []), one = ops.map(() => 1);
  for (const i of R.length ? [] : perm) {
    const t = dn.length - 1;
    if (t >= 0 && ops.every((x, o) => ds[o][t] * dn[t] === x[i])) dn[t] *= a.shape[i];
    else {
      dn.push(a.shape[i]);
      ops.forEach((x, o) => ds[o].push(x[i]));
    }
  }
  let size = dn[0] ?? 1, cost = 1, bDim = 0, bCost = 1, bSize = size, bCore = 1;
  for (let k = 1; k < dn.length && !(size >= 8192 && cost > 1); k++) {
    ops.forEach((_, o) => {
      if (one[o] !== k) return;
      if (ds[o][k - 1] * dn[k - 1] === ds[o][k]) one[o]++;
      else cost++;
    });
    const core = size;
    size *= dn[k];
    if (cost * bSize <= bCost * (size > 8192 && cost > 1 ? 8192 : size)) [bCost, bCore, bSize, bDim] = [cost, core, size, k];
  }
  if (!R.length && run.length < K.length && one.some((x) => x <= bDim)) {
    // (buffered: the elements in the iterator's order, in chunks of whole cores up to 8192, none past the outer axis's
    // end, each run of them (of kept ones, masked) folded into out as a row: contiguous, or read by its own stride where
    // the operand chains (only the mask buffered))
    const N = prod(K.map((i) => a.shape[i])), ord = [...perm].reverse(), sh = ord.map((i) => a.shape[i]);
    const blk = bCore * dn[bDim], chunk = bSize > 8192 ? bCore * Math.floor(8192 / bCore) : bSize;
    admitWork(N * 17, "the reduction");
    const buf = new Float64Array(N), at: number[] = new Array(N), bm = md ? new Uint8Array(N) : null;
    const own = one[0] > bDim, s0 = own ? ds[0][0] : 1;
    loop1(sh, ord.map((i) => st[i]), a.offset, (p, k) => (buf[k] = own ? p : d[p]));
    loop1(sh, ord.map((i) => ost[i]), 0, (q, k) => (at[k] = q));
    if (bm) loop1(sh, ord.map((i) => mst[i]), mask!.offset, (q, k) => (bm[k] = md![q] ? 1 : 0));
    if (!own) d = buf;
    for (let b = 0; b < N; b += blk)
      for (let c = b; c < b + blk; c += chunk) {
        const e = Math.min(c + chunk, b + blk);
        for (let i = c, j = c; i < e; i = j) {
          for (j = i + 1; (!bm || bm[i]) && j < e && (!bm || bm[j]); ) j++;
          if (!bm || bm[i]) bin(od, 0, at, own ? buf[i] : i, j - i, s0, i);
        }
      }
    return out;
  }
  if (!K.length && run.length < R.length && (!md || agree(mst))) {
    // (a whole reduction that doesn't coalesce: NumPy's buffer holds its elements in the iterator's order, a stride-1
    // run 8192 at a time, from initial or the first element; masked, each run of kept elements in it, where the mask
    // is laid out as the operand or broadcast (B74))
    const N = prod(R.map((i) => a.shape[i])), ord = [...perm].reverse();
    admitWork(N * 9, "the reduction");
    const buf = new Float64Array(N), bm = md ? new Uint8Array(N) : null;
    loop1(ord.map((i) => a.shape[i]), ord.map((i) => st[i]), a.offset, (p, k) => (buf[k] = d[p]));
    if (bm) loop1(ord.map((i) => a.shape[i]), ord.map((i) => mst[i]), mask!.offset, (q, k) => (bm[k] = md![q] ? 1 : 0));
    d = buf;
    let r = init ?? buf[0];
    for (let c = init === null ? 1 : 0; c < N; c += 8192) {
      const e = c + Math.min(8192, N - c);
      if (!bm) r = contig(r, c, e - c);
      else
        for (let i = c, j; i < e; i = j) {
          for (j = i + 1; bm[i] && j < e && bm[j]; ) j++;
          if (bm[i]) r = contig(r, i, j - i);
        }
    }
    od[0] = r;
    return out;
  }
  // (each combination of the outer axes, in the iterator's order: its element's offset and out's)
  const oshape = outer.map((i) => a.shape[i]), idx = new Array(outer.length).fill(0);
  let p = a.offset, k = 0, q = mask ? mask.offset : 0;
  for (;;) {
    if (md) {
      // (each run of kept elements, from the result so far: initial, which a mask needs)
      for (let i = 0; i < L; ) {
        if (!md[q + i * ms]) {
          i++;
          continue;
        }
        let j = i + 1;
        while (j < L && md[q + j * ms]) j++;
        if (!reduceInner) bin(od, k, pos, p + i * s, j - i, s, i);
        else od[k] = s === 1 ? contig(od[k], p + i * s, j - i) : strided(od[k], p + i * s, j - i, s);
        i = j;
      }
    } else if (reduceInner) {
      od[k] = seen[k] ? (s === 1 ? contig(od[k], p, L) : strided(od[k], p, L, s)) : s === 1 ? contig(d[p], p + 1, L - 1) : strided(d[p], p + s, L - 1, s);
      seen[k] = 1;
    } else if (seen[k]) bin(od, k, pos, p, L, s);
    else {
      for (let j = 0; j < L; j++) od[k + pos[j]] = d[p + j * s];
      seen[k] = 1;
    }
    let dd = outer.length - 1;
    for (; dd >= 0; dd--) {
      const i = outer[dd];
      p += st[i];
      k += ost[i];
      q += mst[i];
      if (++idx[dd] < oshape[dd]) break;
      p -= st[i] * oshape[dd];
      k -= ost[i] * oshape[dd];
      q -= mst[i] * oshape[dd];
      idx[dd] = 0;
    }
    if (dd < 0) break;
    O.pollInterrupt();
  }
  return out;
}

// initial: the fold's start, a value of a's dtype (lib/numpy's amax converts it as NumPy does), so it takes part
// (a NaN propagates) and is the result of a reduction over no elements. Without it there is no identity: NumPy
// refuses any reduction over no elements, even one whose result is empty too, as max(zeros((0, 0)), axis=0)
function minmax(a: NDArray, axis: any, keepdims: boolean, isMax: boolean, initial: any = null, firstWins = false, model = true, src: NDArray | null = null, mask: NDArray | null = null): any {
  const axes = axesArg(axis, a.ndim);
  if (initial === null && (axes === null ? a.size : prod([...new Set(axes)].map((i) => a.shape[i]))) === 0)
    raise(T.ValueError, `zero-size array to reduction operation ${isMax ? "maximum" : "minimum"} which has no identity`);
  if (a.dt.cplx) return finish(cplxMinmax(a, axes, keepdims, isMax, initial, firstWins), axis, keepdims);
  // (firstWins: fmax/fmin, nanmax/nanmin's reduction: a NaN on either side is skipped, so a slice of NaNs alone
  // gives NaN and so does a NaN initial with no other values; without initial the fold starts from the first
  // element, as NumPy's reduce. A tie, as of +0 and -0: maximum/minimum keep the later operand, fmax/fmin the
  // accumulator, as NumPy's element loops)
  const init = initial !== null ? toNum(initial, a.dt) : firstWins ? NaN : isMax ? -Infinity : Infinity;
  // (a float reduction as NumPy's SIMD loops compute it, where its layout is one they take (B74); not one whose
  // masked elements the caller has filled)
  // (a masked reduction's operand before the caller filled it, with its mask)
  const simd = model ? simdMinmax(src ?? a, axes, isMax, firstWins, initial !== null ? init : null, mask) : null;
  if (simd !== null) {
    const ax = axes === null ? a.shape.map((_, i) => i) : axes.map((x) => normAxis(x, a.ndim));
    return finish(keepdims ? reshape(simd, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : simd, axis, keepdims);
  }
  const fold = firstWins
    ? isMax ? (x: number, y: number) => (x !== x ? y : y !== y ? x : y > x ? y : x) : (x: number, y: number) => (x !== x ? y : y !== y ? x : y < x ? y : x)
    : isMax ? (x: number, y: number) => (x !== x || y !== y ? NaN : x > y ? x : y) : (x: number, y: number) => (x !== x || y !== y ? NaN : x < y ? x : y);
  return finish(reduceAxes(a, axes, keepdims, a.dt.native, init, fold), axis, keepdims);
}

// A complex array's extremum, as NumPy orders complex numbers: by the real part, then the imaginary part; a NaN in
// either part propagates (maximum/minimum, the first NaN met) or is passed over (fmax/fmin, firstWins), and a tie
// keeps the accumulator, as NumPy's complex loops (unlike the real fold's maximum/minimum): the first of equal
// values, its signed zeros with it. Each element is its two slots, never one.
const cnan = (r: number, i: number) => r !== r || i !== i;
const cgt = (ar: number, ai: number, br: number, bi: number) => ar > br || (ar === br && ai > bi);
function cplxMinmax(a: NDArray, axes: number[] | null, keepdims: boolean, isMax: boolean, initial: any, firstWins: boolean): NDArray {
  const nd = a.ndim;
  const ax = axes === null ? a.shape.map((_, i) => i) : [...new Set(axes.map((x) => normAxis(x, nd)))];
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  const outShape = keep.map((i) => a.shape[i]);
  // (the reduced axes walked in the operand's memory order, outermost stride first, as NumPy's iterator takes them:
  // which NaN is met first, and which of equal values comes first, follows it)
  const red = ax.slice().sort((x, y) => Math.abs(a.strides[y]) - Math.abs(a.strides[x]) || x - y);
  const rshape = red.map((i) => a.shape[i]), rstr = red.map((i) => a.strides[i]);
  admitWork(prod(outShape) * a.dt.itemsize, "the reduction");
  const out = empty(outShape, a.dt.native);
  const d = a.data, od = out.data;
  let i0r = NaN, i0i = NaN;
  if (initial !== null) {
    const w = pyScalar(initial);
    if (w === null) raise(T.TypeError, `the initial value of a complex ${isMax ? "maximum" : "minimum"} must be a number`);
    i0r = castNum(out.dt === D.complex64 ? D.float32 : D.float64, w!.v);
    i0i = castNum(out.dt === D.complex64 ? D.float32 : D.float64, w!.im ?? 0);
  }
  const better = (xr: number, xi: number, yr: number, yi: number) => (isMax ? cgt(yr, yi, xr, xi) : cgt(xr, xi, yr, yi));
  loop1(outShape, keep.map((i) => a.strides[i]), a.offset, (base, k) => {
    let has = initial !== null, ar = i0r, ai = i0i;
    loop1(rshape, rstr, base, (p) => {
      const vr = d[2 * p], vi = d[2 * p + 1];
      if (!has) {
        ar = vr;
        ai = vi;
        has = true;
        return;
      }
      if (firstWins) {
        // (fmax/fmin: a NaN on either side passed over; a tie keeps the accumulator)
        if (cnan(vr, vi)) return;
        if (cnan(ar, ai) || better(ar, ai, vr, vi)) {
          ar = vr;
          ai = vi;
        }
        return;
      }
      // (maximum/minimum: a NaN propagates, the first one met; otherwise the element only if strictly better, so a
      // tie keeps the accumulator, as NumPy's complex loop)
      if (cnan(ar, ai)) return;
      if (cnan(vr, vi) || better(ar, ai, vr, vi)) {
        ar = vr;
        ai = vi;
      }
    });
    od[2 * k] = ar;
    od[2 * k + 1] = ai;
  });
  return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
}

function argminmax(a: NDArray, axis: any, isMax: boolean): any {
  // (no axis: the flattened array; a 0-d array with an axis: as one of one element, as NumPy's argmax views it, so its
  // axis 0 or -1 gives 0 and any other is out of bounds for dimension 1, #1907)
  if (axis !== null && axis !== undefined) refuseBoolAxis(axis, "an integer is required for the axis");
  if (axis === null || axis === undefined || a.ndim === 0) a = isS(a) ? N(strReshape(a, [a.size])) : ravel(a);
  const ax = axis === null || axis === undefined ? 0 : normAxis(intNum(axis), a.ndim);
  if (a.shape[ax] === 0) raise(T.ValueError, `attempt to get ${isMax ? "argmax" : "argmin"} of an empty sequence`);
  const t = moveAxisToEnd(a, ax);
  const outShape = t.shape.slice(0, -1);
  const out = empty(outShape, D.int64);
  const n = t.shape[t.ndim - 1], st = t.strides[t.ndim - 1];
  if (t.dt.cplx) {
    // (complex: by the real part, then the imaginary part, each element its two slots; the first NaN's index)
    loop1(outShape, t.strides.slice(0, -1), t.offset, (base, k) => {
      let br = t.data[2 * base], bim = t.data[2 * base + 1], bi = 0;
      if (!cnan(br, bim)) {
        for (let i = 1, p = base + st; i < n; i++, p += st) {
          const vr = t.data[2 * p], vi = t.data[2 * p + 1];
          if (cnan(vr, vi)) {
            bi = i;
            break;
          }
          if (isMax ? cgt(vr, vi, br, bim) : cgt(br, bim, vr, vi)) {
            br = vr;
            bim = vi;
            bi = i;
          }
        }
      }
      out.data[k] = bi;
    });
    return out.ndim === 0 ? pyScalarOf(D.int64, out.data, 0) : out;
  }
  loop1(outShape, t.strides.slice(0, -1), t.offset, (base, k) => {
    let best = t.data[base], bi = 0;
    if (best === best) {
      for (let i = 1, p = base + st; i < n; i++, p += st) {
        const v = t.data[p];
        if (v !== v) {
          bi = i;
          break;
        }
        if (t.dt instanceof StrDType ? (isMax ? cpCompare(v, best) > 0 : cpCompare(v, best) < 0) : isMax ? v > best : v < best) {
          best = v;
          bi = i;
        }
      }
    }
    out.data[k] = bi;
  });
  return out.ndim === 0 ? pyScalarOf(D.int64, out.data, 0) : out;
}
function moveAxisToEnd(a: NDArray, ax: number): NDArray {
  const order = a.shape.map((_, i) => i).filter((i) => i !== ax).concat([ax]);
  return transpose(a, order);
}

// One product in dtype rt, as NumPy's multiply loop: a float32 rounded at
// each step (1e-30 * 1e-30 underflows there); an integer wrapped exactly
// to its width (2**40 * 2**40 is 0 in int64), from the exact product when a
// double cannot hold it; an int64 or uint64 result a double cannot hold
// exactly (Sagebrush's int64 arrays are doubles) refused
function mulIn(rt: DType, what: string): (p: number, x: number) => number {
  if (rt === D.float32) return (p, x) => Math.fround(p * x);
  if (rt.kind !== "i" && rt.kind !== "u") return (p, x) => p * x;
  if (isWide(rt)) return (p, x) => wideExact(rt, "multiply", p * x, p, x);
  const bits = rt.itemsize * 8, signed = rt.kind === "i";
  return (p, x) => {
    const r = p * x;
    if (!Number.isSafeInteger(r)) {
      const b = BigInt(Math.trunc(p)) * BigInt(Math.trunc(x));
      const wb = signed ? BigInt.asIntN(bits, b) : BigInt.asUintN(bits, b);
      const w = Number(wb);
      if (BigInt(w) !== wb) raise(T.NotImplementedError, `${what}: the ${rt.name} product ${wb} is not exactly representable in Sagebrush's ${rt.name} arrays (doubles) yet`);
      return w;
    }
    if (bits === 64) return r;
    if (bits === 32) return signed ? r | 0 : r >>> 0;
    return signed ? (r << (32 - bits)) >> (32 - bits) : r & ((1 << bits) - 1);
  };
}

// numpy.prod of a real array: each output the product of its reduced
// elements in NumPy's iterator order, their memory order (the reduced axes
// by decreasing stride, a negative stride walked forward), from 1 (or
// initial: it starts the product, as NumPy's), each element cast to rt and
// each product rounded or wrapped as mulIn
// The order a product's reduced elements are multiplied in (it decides
// overflow and underflow): float32, float16 and complex64, rounded at
// each step, in their logical order (NumPy's inner loop over one axis,
// and its order for a C-contiguous array reduced whole); over several
// axes of another layout NumPy's iterator reorders axes and buffers:
// refused, never a product in another order. Every other dtype in the
// order NumPy's reduction iterator visits them (iterAxisOrder, a
// broadcast axis's zero stride included), each walked in its own
// direction, a negative stride not reversed (the reduction's
// NPY_ITER_DONT_NEGATE_STRIDES: the correctness review CORR-76A-2, CORR-3D5-1, CORR-948-1)
function prodOrder(a: NDArray, ax: number[], rt: DType, mask: NDArray | null = null): { off: number; rshape: number[]; rst: number[]; order: number[] } {
  if (rt === D.float32 || rt.name === "float16" || rt === D.complex64) {
    const rshape = ax.map((i) => a.shape[i]), rst = ax.map((i) => a.strides[i]);
    // (a complex64 F-contiguous array reduced whole, as a K-order product
    // lays it out: NumPy's iterator coalesces it to one axis, memory order)
    if (rt === D.complex64 && mask === null && ax.length === a.ndim && !a.isC() && fContig(a)) {
      const order = [...ax].reverse();
      return { off: a.offset, rshape: order.map((i) => a.shape[i]), rst: order.map((i) => a.strides[i]), order };
    }
    if (rshape.filter((n) => n > 1).length > 1 && !(ax.length === a.ndim && a.isC())) {
      raise(T.NotImplementedError, `${rt.name} prod over several axes or a non-contiguous view is not supported yet`);
    }
    return { off: a.offset, rshape, rst, order: ax };
  }
  // (the reduced axes in the order of all the axes NumPy's iterator
  // chooses for the input and the result, whose reduced axes have stride 0)
  const nd = a.ndim, outSt = new Array(nd).fill(0);
  for (let i = nd - 1, st = 1; i >= 0; i--) if (!ax.includes(i)) {
    outSt[i] = st;
    st *= a.shape[i];
  }
  // (a where= mask is one more operand of NumPy's iterator: its strides take part in the order, #1944)
  const order = iterAxisOrder(nd, mask === null ? [a.strides, outSt] : [a.strides, outSt, mask.strides]).filter((i) => ax.includes(i)).reverse();
  return { off: a.offset, rshape: order.map((i) => a.shape[i]), rst: order.map((i) => a.strides[i]), order };
}
// NumPy's nditer axis ordering (npyiter_find_best_axis_ordering): the
// axes innermost first, an insertion sort from C order that moves an axis
// inward past another while some operand's stride there is larger, a
// zero stride saying nothing (the scan goes on past it), and C order
// winning when operands disagree
function iterAxisOrder(nd: number, strides: number[][]): number[] {
  const perm: number[] = [];
  for (let i = nd - 1; i >= 0; i--) perm.push(i);
  for (let i0 = 1; i0 < nd; i0++) {
    let ipos = i0;
    const a0 = perm[i0];
    for (let i1 = i0 - 1; i1 >= 0; i1--) {
      let ambig = true, swap = false;
      const a1 = perm[i1];
      for (const st of strides) {
        const s0 = st[a0], s1 = st[a1];
        if (s0 !== 0 && s1 !== 0) {
          if (Math.abs(s1) <= Math.abs(s0)) swap = false;
          else if (ambig) swap = true;
          ambig = false;
        }
      }
      if (!ambig) {
        if (swap) ipos = i1;
        else break;
      }
    }
    if (ipos !== i0) {
      perm.splice(i0, 1);
      perm.splice(ipos, 0, a0);
    }
  }
  return perm;
}
function prodReduce(a: NDArray, axes: number[] | null, keepdims: boolean, rt: DType, init: number, hasInitial: boolean, mask: NDArray | null = null): NDArray {
  const nd = a.ndim;
  const ax = axes === null ? a.shape.map((_, i) => i) : [...new Set(axes.map((x) => normAxis(x, nd)))].sort((x, y) => x - y);
  const keep = a.shape.map((_, i) => i).filter((i) => !ax.includes(i));
  const outShape = keep.map((i) => a.shape[i]);
  const out = empty(outShape, rt);
  const { off, rshape, rst, order } = prodOrder(a, ax, rt, mask);
  const mul = mulIn(rt, "prod");
  // (a float operand in an integer or bool dtype: each element cast as NumPy's float-to-int cast, warning "reduce")
  const toInt = a.dt.kind === "f" && (rt.isInt || rt.kind === "b");
  if (toInt) castInvalid = false;
  const cast = (v: number) => (rt.kind === "f" ? castNum(rt, v) : toInt ? floatToInt(rt, v, true) : v);
  const d = a.data, od = out.data;
  const kshape = keep.map((i) => a.shape[i]), kst = keep.map((i) => a.strides[i]);
  if (mask !== null) {
    // (where=, #1944: as NumPy's masked reduction, from the identity (or initial) through the kept elements only, in
    // the order its iterator takes for the input, the result and the mask)
    const md = mask.data, kmst = keep.map((i) => mask.strides[i]), rmst = order.map((i) => mask.strides[i]);
    loop2(kshape, kst, off, kmst, mask.offset, (p0, m0, k) => {
      let acc = init;
      loop2(rshape, rst, p0, rmst, m0, (p, q) => {
        if (md[q]) acc = mul(acc, cast(d[p]));
      });
      od[k] = castNum(rt, acc);
    });
    return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
  }
  loop1(kshape, kst, off, (p0, k) => {
    let acc = init, first = !hasInitial;
    loop1(rshape, rst, p0, (p) => {
      const v = cast(d[p]);
      // (as NumPy's reduction: the first element copied, then multiplied)
      if (first) {
        acc = v;
        first = false;
      } else acc = mul(acc, v);
    });
    od[k] = castNum(rt, acc);
  });
  return keepdims ? reshape(out, a.shape.map((n, i) => (ax.includes(i) ? 1 : n))) : out;
}

function cumulative(a: NDArray, axis: any, isProd: boolean, dtype: any): NDArray {
  // (no axis, or a 0-d array (as one of one element, as NumPy's cumsum views it, so its axis 0 or -1 is that one and
  // any other is out of bounds for dimension 1, #1907): the flattened array)
  if (axis !== null && axis !== undefined) refuseBoolAxis(axis, "an integer is required for the axis");
  if (axis === null || axis === undefined || a.ndim === 0) a = ravel(a);
  if (axis !== null && axis !== undefined) normAxis(intNum(axis), a.ndim);
  // (accumulated in the dtype's own precision and given in the machine's byte order, whatever the operand's or dtype='s)
  if (a.ndim === 1 && a.isC() && (dtype === null || dtype === undefined) && a.dt.kind === "f") {
    // (the first element is copied, as NumPy does: 0 + -0.0 would be +0.0)
    const dt = a.dt.native, out = empty(a.shape, dt), d = a.data, od = out.data, n = a.size;
    if (!n) return out;
    let acc = d[a.offset];
    od[0] = acc;
    if (dt === D.float32) for (let i = 1; i < n; i++) od[i] = acc = Math.fround(isProd ? acc * d[a.offset + i] : acc + d[a.offset + i]);
    else for (let i = 1; i < n; i++) od[i] = acc = isProd ? acc * d[a.offset + i] : acc + d[a.offset + i];
    return out;
  }
  const ax = axis === null || axis === undefined ? 0 : normAxis(intNum(axis), a.ndim);
  const rt = (dtype !== null && dtype !== undefined ? toDtype(dtype) : sumType(a.dt)).native;
  // (a complex operand in a real dtype: its real parts with NumPy's ComplexWarning, as sum's (a bool dtype both parts))
  if (a.dt.cplx && !rt.cplx) {
    if (rt.kind === "b") a = unary("logical_not", unary("logical_not", a));
    else {
      warnComplexCast();
      a = realPart(a);
    }
  }
  const out = empty(a.shape, rt);
  const t = moveAxisToEnd(a, ax), o = moveAxisToEnd(out, ax);
  const n = t.shape[t.ndim - 1], st = t.strides[t.ndim - 1], ost = o.strides[o.ndim - 1];
  if (rt.cplx) {
    // complex: (re, im) pairs, at data[2p] and data[2p + 1]; the first is
    // copied, as NumPy does ((1 + 0j) * (inf + 1j) would be inf + nanj)
    const cin = a.dt.cplx, f32 = rt === D.complex64;
    loop2(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, o.strides.slice(0, -1), o.offset, (p, q) => {
      let re = 0, im = 0;
      for (let i = 0; i < n; i++) {
        // (each element converted to the accumulator's dtype first, as NumPy's cast: a float64 into complex64 rounded)
        const s = p + i * st, xr0 = cin ? t.data[2 * s] : t.data[s], xi0 = cin ? t.data[2 * s + 1] : 0;
        const xr = f32 ? Math.fround(xr0) : xr0, xi = f32 ? Math.fround(xi0) : xi0;
        if (i === 0) [re, im] = [xr, xi];
        else if (isProd) [re, im] = [re * xr - im * xi, re * xi + im * xr];
        else [re, im] = [re + xr, im + xi];
        if (f32) [re, im] = [Math.fround(re), Math.fround(im)];
        const d = q + i * ost;
        o.data[2 * d] = re;
        o.data[2 * d + 1] = im;
      }
    });
    return out;
  }
  // (a complex operand in a real dtype was taken as its real parts above; never here)
  if (a.dt.cplx) raise(T.TypeError, `${isProd ? "cumprod" : "cumsum"}: a complex array accumulated in the real dtype ${rt.name} would lose its imaginary parts; take .real first`);
  const mul = mulIn(rt, "cumprod");
  const add = isWide(rt) ? (x: number, y: number) => wideExact(rt, "add", x + y, x, y) : (x: number, y: number) => x + y;
  // (each element cast to rt before it is accumulated, as NumPy's buffer casts it: a float operand in an integer or bool
  // dtype truncated as floatToInt converts it (a uint64 one kept congruent, wrapped when stored), with the cast's
  // warning; into float32 rounded)
  const toInt = a.dt.kind === "f" && (rt.isInt || rt.kind === "b");
  const el = (v: number) => (toInt ? floatToInt(rt, v, true) : rt.kind === "f" ? castNum(rt, v) : v);
  castInvalid = false;
  loop2(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, o.strides.slice(0, -1), o.offset, (p, q) => {
    let acc = isProd ? 1 : 0;
    for (let i = 0; i < n; i++) {
      acc = i === 0 ? el(t.data[p]) : isProd ? mul(acc, el(t.data[p + i * st])) : add(acc, el(t.data[p + i * st]));
      acc = castNum(rt, acc);
      o.data[q + i * ost] = acc;
    }
  });
  warnInvalidCast();
  return out;
}

function ravel(a: NDArray): NDArray {
  return reshape(a, [a.size]);
}

export function nonzero(a: NDArray): NDArray[] {
  const nd = Math.max(1, a.ndim);
  const shape = a.ndim ? a.shape : [1];
  const strides = a.ndim ? a.strides : [0];
  const idx = new Array(nd).fill(0);
  const cplx = a.dt.cplx;
  const isNz = (p: number) => (cplx ? a.data[2 * p] !== 0 || a.data[2 * p + 1] !== 0 : a.data[p] !== 0);
  // (counted first, then the nd int64 outputs admitted together and filled
  // in place: no JS arrays growing with the count; LIMIT-PR55-3)
  let count = 0;
  loop1(shape, strides, a.offset, (p) => {
    if (isNz(p)) count++;
  });
  admitWork(nd * count * 8, "nonzero");
  // (NumPy's index arrays are views of its (count, nd) result: their stride is never 0, even with no matches)
  const outs = Array.from({ length: nd }, () => {
    const o = empty([count], D.int64);
    o.strides = [1];
    return o;
  });
  let j = 0;
  loop1(shape, strides, a.offset, (p, k) => {
    if (isNz(p)) {
      let r = k;
      for (let d = nd - 1; d >= 0; d--) {
        idx[d] = r % shape[d];
        r = Math.floor(r / shape[d]);
      }
      for (let d = 0; d < nd; d++) outs[d].data[j] = idx[d];
      j++;
    }
  });
  return outs;
}

// ------------------------------------------------------------------ linear algebra basics

// ---- OpenBLAS's gemv, as NumPy's matmul and dot call it for a matrix times a vector
// (NumPy 2.5.1's wheels bundle scipy-openblas 0.3.33, which runs its Haswell kernels on AVX2 machines, Zen included:
// kernel/x86_64/[ds]gemv_[tn]_4.c and their Haswell microkernels, BSD-3-Clause, OpenBLAS (c) 2014.) Each output's sum
// in the kernels' order: their blocks of the summed axis, their SIMD lanes and fused multiply-adds, and the C tails'
// sums as GCC compiled them (fused or not: measured against the wheel)
const gvF = new Float64Array(1), gvU = new Uint32Array(gvF.buffer); // (little-endian: gvU[0] the low word)
// x + y rounded to odd: exact, else the neighbour of the sum whose last bit is 1 (Boldo and Melquiond)
function addOdd(x: number, y: number): number {
  const s = x + y;
  if (!Number.isFinite(s)) return s;
  const bb = s - x, e = x - (s - bb) + (y - bb);
  if (e === 0) return s;
  gvF[0] = s;
  if ((gvU[0] & 1) === 0) {
    // (s is not zero, x + y not exact: one step away from zero where the error has s's sign, else toward it)
    if (e > 0 === s > 0) gvU[0]++;
    else if (gvU[0] === 0) {
      gvU[0] = 0xffffffff;
      gvU[1]--;
    } else gvU[0]--;
  }
  return gvF[0];
}
// a*b + c rounded once, as a hardware FMA. Where |a|, |b| <= 2^995, 2^-900 <= |a*b| <= 2^1000 and |c| <= 2^1000:
// Dekker's exact product, its sum with c (TwoSum), the two errors' sum rounded to odd, then the whole rounded to nearest
// (Boldo and Melquiond's emulated FMA; in that range the split and the partial products neither overflow nor lose
// bits, ulp(a) ulp(b) >= 2^-1006, and the sum stays below 2^1002). Elsewhere (a product that overflows or underflows,
// a sum near the overflow threshold, a sum among the subnormals of a tiny product, infinities, NaN) fmaWide
export function fma64(a: number, b: number, c: number): number {
  const p = a * b, ap = Math.abs(p);
  if (!(ap >= 2 ** -900 && ap <= 2 ** 1000 && Math.abs(c) <= 2 ** 1000 && Math.abs(a) <= 2 ** 995 && Math.abs(b) <= 2 ** 995))
    return fmaWide(a, b, c, p);
  const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
  const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
  const e = ah * bh - p + ah * bl + al * bh + al * bl;
  const s = p + c, bb = s - p, t = p - (s - bb) + (c - bb);
  // (t + e lies within r (1 -+ 2^-52): where both ends give the same sum, that is the answer; else, beside a tie, to odd)
  const r = t + e, u = s + r * (1 + 2 ** -52);
  return u === s + r * (1 - 2 ** -52) && u !== 0 ? u : s + addOdd(t, e);
}
// (a non-finite or zero factor: the product is exact, inf, NaN or a signed zero, and IEEE's sum of it with c is the
// FMA's; a finite product and a non-finite c: c; c zero and a nonzero product: the product rounded once, its sign kept
// when it underflows to zero. Otherwise the exact sum in integers, rounded to nearest even once, with gradual underflow
// and overflow to infinity as IEEE 754's fusedMultiplyAdd)
function fmaWide(a: number, b: number, c: number, p: number): number {
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) return p + c;
  if (!Number.isFinite(c)) return c;
  if (c === 0) return p;
  const [ma, ea] = fmaParts(a), [mb, eb] = fmaParts(b), [mc, ec] = fmaParts(c);
  const ep = ea + eb, e0 = Math.min(ep, ec);
  const m = ((ma * mb) << BigInt(ep - e0)) + (mc << BigInt(ec - e0));
  if (m === 0n) return 0; // (an exact zero sum of nonzero terms: +0 when rounding to nearest)
  const neg = m < 0n, am = neg ? -m : m, len = am.toString(2).length;
  const q = Math.max(e0 + len - 53, -1074); // (the result's last place: 53 bits, or the subnormals' 2^-1074)
  let keep = am;
  if (q > e0) {
    const sh = BigInt(q - e0), rem = am & ((1n << sh) - 1n), half = 1n << (sh - 1n);
    keep = am >> sh;
    if (rem > half || (rem === half && (keep & 1n) === 1n)) keep++;
  }
  // keep * 2^max(q, e0), exact (keep <= 2^53), or infinity past the largest double
  let k = Math.max(q, e0), r = Number(keep);
  if (k > 0) {
    r *= 2 ** Math.min(k, 1023);
    k -= Math.min(k, 1023);
    r *= 2 ** k;
  } else if (k < 0) {
    r *= 2 ** Math.max(k, -1022);
    r *= 2 ** (k - Math.max(k, -1022));
  }
  return neg ? -r : r;
}
// a finite nonzero double as m * 2^e, m a signed integer
export function fmaParts(x: number): [bigint, number] {
  gvF[0] = x;
  const hi = gvU[1], bexp = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(gvU[0]);
  if (bexp !== 0) m |= 1n << 52n;
  return [hi >>> 31 ? -m : m, (bexp === 0 ? 1 : bexp) - 1075];
}
// float32 operands: a*b is exact in a double, its sum with c rounded to odd, then once to float32
export function fma32(a: number, b: number, c: number): number {
  const s = a * b + c, u = Math.fround(s * (1 + 2 ** -52));
  return u === Math.fround(s * (1 - 2 ** -52)) && u !== 0 ? u : Math.fround(addOdd(a * b, c));
}
const fr = Math.fround;

// y[j] = the sum over k < K of A[j, k] x[k], j < N, as dgemv_t (f32: sgemv_t): A[j, k] at ad[pa + j*sj + k*sk], x[k]
// at xd[px + k*sx]. The summed axis in blocks of NBK (OpenBLAS's block length: 2048 doubles, 4096 floats) and a last
// of a multiple of 4, each block's sum added to y; then the last K mod 4 terms
export function gemvT(f32: boolean, N: number, K: number, ad: any, pa: number, sj: number, sk: number, xd: any, px: number, sx: number, y: Float64Array | Float32Array, alpha = 1, accumulate = false): void {
  const NBK = f32 ? 4096 : 2048, m3 = K & 3, m2 = (K & (NBK - 1)) - m3, n4 = N & -4;
  const acc = new Float64Array(8), a9 = new Float64Array(4);
  let m1 = K & -4, NB = NBK, o = 0;
  if (!accumulate) y.fill(0, 0, N);
  while (NB === NBK) {
    m1 -= NB;
    if (m1 < 0) {
      if (m2 === 0) break;
      NB = m2;
    }
    const s4 = NB & 4 ? 4 : 0;
    for (let j = 0; j < N; j++) {
      const r = pa + j * sj + o * sk, xr = px + o * sx;
      let t: number;
      acc.fill(0);
      if (j < n4) {
        // (four outputs at a time, the Haswell microkernel: a vfmadd231 into each lane's accumulator, four lanes of
        // doubles, eight of floats (the first four alone where the block has a 4 over a multiple of 8); the upper
        // half added to the lower, then pairs (vhadd))
        if (f32) {
          for (let i = 0; i < NB; i++) {
            const l = i < s4 ? i : (i - s4) & 7;
            acc[l] = fma32(ad[r + i * sk], xd[xr + i * sx], acc[l]);
          }
          t = fr(fr(fr(acc[0] + acc[4]) + fr(acc[1] + acc[5])) + fr(fr(acc[2] + acc[6]) + fr(acc[3] + acc[7])));
        } else {
          for (let i = 0; i < NB; i++) acc[i & 3] = fma64(ad[r + i * sk], xd[xr + i * sx], acc[i & 3]);
          t = acc[0] + acc[2] + (acc[1] + acc[3]);
        }
      } else if (N & 2 && j < n4 + 2) {
        // (the next two: SSE, a product then a sum, two lanes of doubles, four of floats, then pairs)
        if (f32) {
          for (let i = 0; i < NB; i++) acc[i & 3] = fr(acc[i & 3] + fr(ad[r + i * sk] * xd[xr + i * sx]));
          t = fr(fr(acc[0] + acc[1]) + fr(acc[2] + acc[3]));
        } else {
          for (let i = 0; i < NB; i++) acc[i & 1] += ad[r + i * sk] * xd[xr + i * sx];
          t = acc[0] + acc[1];
        }
      } else if (f32) {
        // (the last: SSE, two accumulators of four floats, the second taking the second four of each eight)
        a9.fill(0);
        for (let i = 0; i < NB; i++) {
          const q = fr(ad[r + i * sk] * xd[xr + i * sx]);
          if (i < s4) acc[i] = fr(acc[i] + q);
          else {
            const l = (i - s4) & 7;
            if (l < 4) acc[l] = fr(acc[l] + q);
            else a9[l - 4] = fr(a9[l - 4] + q);
          }
        }
        t = fr(fr(fr(acc[0] + a9[0]) + fr(acc[1] + a9[1])) + fr(fr(acc[2] + a9[2]) + fr(acc[3] + a9[3])));
      } else {
        // (the last: SSE, two accumulators of two doubles, the second taking the second two of each four)
        for (let i = 0; i < NB; i++) acc[i & 3] += ad[r + i * sk] * xd[xr + i * sx];
        t = acc[0] + acc[2] + (acc[1] + acc[3]);
      }
      y[j] = f32 ? fr(y[j] + fr(alpha * t)) : y[j] + alpha * t;
    }
    o += NB;
  }
  if (m3 === 0) return;
  // (the last K mod 4 terms, C: y += a0*x0 + a1*x1 + a2*x2. GCC fuses the first product into the second's sum, and
  // that into the third's, for doubles, and a lone term into y; for floats, nothing)
  for (let j = 0; j < N; j++) {
    const r = pa + j * sj + o * sk, xr = px + o * sx, a0 = ad[r], x0 = alpha * xd[xr];
    if (f32) {
      let s = fr(a0 * fr(x0));
      if (m3 > 1) s = fr(s + fr(ad[r + sk] * fr(alpha * xd[xr + sx])));
      if (m3 > 2) s = fr(s + fr(ad[r + 2 * sk] * fr(alpha * xd[xr + 2 * sx])));
      y[j] = fr(y[j] + s);
    } else if (m3 === 1) y[j] = fma64(a0, x0, y[j]);
    else {
      let s = fma64(a0, x0, ad[r + sk] * (alpha * xd[xr + sx]));
      if (m3 === 3) s = fma64(ad[r + 2 * sk], alpha * xd[xr + 2 * sx], s);
      y[j] += s;
    }
  }
}

// y[i] = the sum over k < K of A[i, k] x[k], i < M, as dgemv_n (f32: sgemv_n): A[i, k] at ad[pa + i*si + k*sk], the
// kernels' leading dimension lda, x[k] at xd[px + k*sx], ux: x unit-strided. The outputs in blocks of NBK and a last
// of a multiple of 4, each output a sum over the columns in groups; then the last M mod 4 outputs, each a plain sum
export function gemvN(f32: boolean, M: number, K: number, ad: any, pa: number, si: number, sk: number, lda: number, xd: any, px: number, sx: number, ux: boolean, y: Float64Array | Float32Array, add = false, sign = 1): void {
  const NBK = f32 ? 4096 : 2048, m3 = M & 3, m2 = (M & (NBK - 1)) - m3;
  let m1 = M & -4, NB = NBK, o = 0;
  while (NB === NBK) {
    m1 -= NB;
    if (m1 < 0) {
      if (m2 === 0) break;
      NB = m2;
    }
    // (floats: the microkernels take a block's first 4 rows (where it has a 4) and next 8 (where what is left has an
    // 8) apart, two accumulators of alternate columns; the rest sixteen rows at a time, one accumulator in order)
    const s4 = NB & 4 ? 4 : 0, s12 = s4 + ((NB - s4) & 8 ? 8 : 0);
    for (let i = o; i < o + NB; i++) {
      const r = pa + i * si, pre = i - o < s12;
      let yi = add ? y[i] : 0, k = 0;
      if (f32) {
        const g = ux ? 8 : 4;
        // (columns g at a time (8 by 4x8, where x is unit-strided; 4 by 4x4), then 4 by 4x4, then 2 and 1 by SSE)
        const grp = (c: number) => {
          if (pre) {
            let a4 = 0, a5 = 0;
            for (let q = 0; q < c; q += 2) {
              a4 = fma32(ad[r + (k + q) * sk], xd[px + (k + q) * sx], a4);
              a5 = fma32(ad[r + (k + q + 1) * sk], xd[px + (k + q + 1) * sx], a5);
            }
            yi = fr(yi + fr(a4 + a5));
          } else {
            let s = 0;
            for (let q = 0; q < c; q++) s = fma32(ad[r + (k + q) * sk], xd[px + (k + q) * sx], s);
            yi = fr(yi + s);
          }
          k += c;
        };
        for (let n = K - (K % g); k < n; ) grp(g);
        if (ux) {
          if (K & 4) grp(4);
          if (K & 2) {
            yi = fr(fr(yi + fr(ad[r + k * sk] * xd[px + k * sx])) + fr(ad[r + (k + 1) * sk] * xd[px + (k + 1) * sx]));
            k += 2;
          }
        }
        for (; k < K; k++) yi = fr(yi + fr(ad[r + k * sk] * xd[px + k * sx]));
      } else {
        // (columns 4 at a time: (a0 x0 + a2 x2 fused) + (a1 x1 + a3 x3 fused), added to y; then 2 (their sum, where x
        // is unit-strided) and 1)
        for (; k + 3 < K; k += 4) {
          const t = fma64(ad[r + (k + 2) * sk], xd[px + (k + 2) * sx], ad[r + k * sk] * xd[px + k * sx]);
          const u = fma64(ad[r + (k + 3) * sk], xd[px + (k + 3) * sx], ad[r + (k + 1) * sk] * xd[px + (k + 1) * sx]);
          yi += sign * (t + u);
        }
        if (ux && K - k >= 2) {
          yi += sign * (ad[r + k * sk] * xd[px + k * sx] + ad[r + (k + 1) * sk] * xd[px + (k + 1) * sx]);
          k += 2;
        }
        for (; k < K; k++) yi += sign * ad[r + k * sk] * xd[px + k * sx];
      }
      y[i] = yi;
    }
    o += NB;
  }
  // (the last M mod 4 outputs: a plain sum each, in pairs of columns where those rows are the whole matrix (lda 2 or
  // 3) and x is unit-strided)
  for (let i = o; i < M; i++) {
    const r = pa + i * si;
    let t = 0, k = 0;
    if (lda === m3 && ux)
      for (; k + 3 < K; k += 4)
        for (const q of [k, k + 2]) {
          const s = ad[r + q * sk] * xd[px + q * sx], u = ad[r + (q + 1) * sk] * xd[px + (q + 1) * sx];
          t = f32 ? fr(t + fr(fr(s) + fr(u))) : t + (s + u);
        }
    for (; k < K; k++) t = f32 ? fr(t + fr(ad[r + k * sk] * xd[px + k * sx])) : t + ad[r + k * sk] * xd[px + k * sx];
    y[i] = (add ? y[i] : 0) + sign * t;
  }
}

// The sum of x[k] y[k], k < n, x[k] at xd[px + k*sx], y[k] at yd[py + k*sy], as ddot (f32: sdot); unit: both contiguous,
// or copied so. (OpenBLAS 0.3.33's kernel/x86_64/[sdcz]dot.c, [cz]axpy.c and [cz]gemv_[nt]_4.c with their Haswell microkernels, which
// NumPy 2.5.1 runs; the C parts of these fuse nothing)
const lanes = new Float64Array(64);
function dotReal(f32: boolean, n: number, xd: any, px: number, sx: number, yd: any, py: number, sy: number, unit: boolean): number {
  let k = 0;
  if (!unit) {
    let s = 0, t = 0;
    if (f32) {
      for (; k + 1 < n; k += 2) s += fr(fr(xd[px + k * sx] * yd[py + k * sy]) + fr(xd[px + (k + 1) * sx] * yd[py + (k + 1) * sy]));
      return fr(k < n ? s + fr(xd[px + k * sx] * yd[py + k * sy]) : s);
    }
    for (; k + 3 < n; k += 4) {
      const x = px + k * sx, y = py + k * sy;
      s += xd[x] * yd[y] + xd[x + 2 * sx] * yd[y + 2 * sy];
      t += xd[x + sx] * yd[y + sy] + xd[x + 3 * sx] * yd[y + 3 * sy];
    }
    for (; k < n; k++) s += xd[px + k * sx] * yd[py + k * sy];
    return s + t;
  }
  // (four registers of four doubles or eight floats, fused; their halves added, then the registers, then pairs)
  const w = f32 ? 8 : 4, all = 4 * w, h = w / 2, n1 = n - (n % all), L = lanes;
  let d = 0;
  if (n1) {
    L.fill(0, 0, all);
    if (f32) {
      for (; k < n1; k++) L[k & 31] = fma32(xd[px + k * sx], yd[py + k * sy], L[k & 31]);
      const half = (r: number, i: number) => fr(L[r * 8 + i] + L[r * 8 + i + 4]), lane = (i: number) => fr(fr(half(0, i) + half(1, i)) + fr(half(2, i) + half(3, i)));
      d = fr(fr(lane(0) + lane(1)) + fr(lane(2) + lane(3)));
    } else {
      for (; k < n1; k++) L[k & 15] = fma64(xd[px + k * sx], yd[py + k * sy], L[k & 15]);
      const half = (r: number, i: number) => L[r * 4 + i] + L[r * 4 + i + h], lane = (i: number) => half(0, i) + half(1, i) + (half(2, i) + half(3, i));
      d = lane(0) + lane(1);
    }
  }
  if (!f32) {
    for (; k < n; k++) d += xd[px + k * sx] * yd[py + k * sy];
    return d;
  }
  // (the last floats' products are added in double)
  let s = 0;
  for (; k < n; k++) s += fr(xd[px + k * sx] * yd[py + k * sy]);
  return fr(s + d);
}

// The same of complex numbers, as zdotu (f32: cdotu; c = -1: zdotc, cdotc, x conjugated), into to[at] and to[at + 1]: the
// four real sums apart, the result made as re + im*i, so an infinite or NaN imaginary part makes the real part NaN
function dotComplex(f32: boolean, n: number, xd: any, px: number, sx: number, yd: any, py: number, sy: number, unit: boolean, c: number, to: any, at: number): void {
  const w = f32 ? 4 : 2, all = 4 * w, n1 = unit ? n - (n % all) : 0, L = lanes, R = (v: number) => (f32 ? fr(v) : v);
  const d = [0, 0, 0, 0];
  let k = 0;
  if (n1) {
    L.fill(0, 0, 4 * all);
    // (fma32 and fma64 in loops of their own, each inlined)
    if (f32)
      for (; k < n1; k++) {
        const x = 2 * (px + k * sx), y = 2 * (py + k * sy), i = (k & (all - 1)) * 4;
        L[i] = fma32(xd[x], yd[y], L[i]);
        L[i + 1] = fma32(c * xd[x + 1], yd[y + 1], L[i + 1]);
        L[i + 2] = fma32(xd[x], yd[y + 1], L[i + 2]);
        L[i + 3] = fma32(c * xd[x + 1], yd[y], L[i + 3]);
      }
    else
      for (; k < n1; k++) {
        const x = 2 * (px + k * sx), y = 2 * (py + k * sy), i = (k & (all - 1)) * 4;
        L[i] = fma64(xd[x], yd[y], L[i]);
        L[i + 1] = fma64(c * xd[x + 1], yd[y + 1], L[i + 1]);
        L[i + 2] = fma64(xd[x], yd[y + 1], L[i + 2]);
        L[i + 3] = fma64(c * xd[x + 1], yd[y], L[i + 3]);
      }
    for (let q = 0; q < 4; q++) {
      const lane = (i: number) => R(R(L[4 * i + q] + L[4 * (i + w) + q]) + R(L[4 * (i + 2 * w) + q] + L[4 * (i + 3 * w) + q]));
      d[q] = f32 ? fr(fr(lane(0) + lane(2)) + fr(lane(1) + lane(3))) : lane(0) + lane(1);
    }
  }
  for (; k < n; k++) {
    const x = 2 * (px + k * sx), y = 2 * (py + k * sy);
    d[0] = R(d[0] + R(xd[x] * yd[y]));
    d[1] = R(d[1] + R(c * xd[x + 1] * yd[y + 1]));
    d[2] = R(d[2] + R(xd[x] * yd[y + 1]));
    d[3] = R(d[3] + R(c * xd[x + 1] * yd[y]));
  }
  const im = R(d[2] + d[3]);
  to[at] = R(d[0] - d[1]) + im * 0;
  to[at + 1] = im;
}

// y[j] = the sum over k < K of A[j, k] x[k], j < N, of complex numbers, as zgemv_t (f32: cgemv_t); the arguments are
// gemvT's, in complex elements. OpenBLAS multiplies each sum by alpha, 1 + 0i, so an infinity in one part makes the
// other NaN
function gemvTC(f32: boolean, N: number, K: number, ad: any, pa: number, sj: number, sk: number, xd: any, px: number, sx: number, y: Float64Array): void {
  const w = f32 ? 4 : 2, NB = f32 ? 2048 : 1024, k4 = K & -4, L = lanes, R = (v: number) => (f32 ? fr(v) : v);
  for (let j = 0; j < N; j++) {
    const r = pa + j * sj;
    let yr = 0, yi = 0, k = 0;
    const add = (re: number, im: number) => {
      yr = R(yr + (re - im * 0));
      yi = R(yi + (im + re * 0));
    };
    while (k < k4) {
      const end = Math.min(k + NB, k4);
      L.fill(0, 0, 4 * w);
      if (f32)
        for (; k < end; k++) {
          const a = 2 * (r + k * sk), x = 2 * (px + k * sx), i = (k & (w - 1)) * 4;
          L[i] = fma32(ad[a], xd[x], L[i]);
          L[i + 1] = fma32(ad[a + 1], xd[x], L[i + 1]);
          L[i + 2] = fma32(ad[a], xd[x + 1], L[i + 2]);
          L[i + 3] = fma32(ad[a + 1], xd[x + 1], L[i + 3]);
        }
      else
        for (; k < end; k++) {
          const a = 2 * (r + k * sk), x = 2 * (px + k * sx), i = (k & (w - 1)) * 4;
          L[i] = fma64(ad[a], xd[x], L[i]);
          L[i + 1] = fma64(ad[a + 1], xd[x], L[i + 1]);
          L[i + 2] = fma64(ad[a], xd[x + 1], L[i + 2]);
          L[i + 3] = fma64(ad[a + 1], xd[x + 1], L[i + 3]);
        }
      const re = (i: number) => R(L[4 * i] - L[4 * i + 3]), im = (i: number) => R(L[4 * i + 1] + L[4 * i + 2]);
      if (f32) add(fr(fr(re(0) + re(2)) + fr(re(1) + re(3))), fr(fr(im(0) + im(2)) + fr(im(1) + im(3))));
      else add(re(0) + re(1), im(0) + im(1));
    }
    if (k < K) {
      let sr = 0, si = 0;
      for (; k < K; k++) {
        const a = 2 * (r + k * sk), x = 2 * (px + k * sx);
        const u = R(R(ad[a] * xd[x]) - R(ad[a + 1] * xd[x + 1])), v = R(R(ad[a] * xd[x + 1]) + R(ad[a + 1] * xd[x]));
        [sr, si] = k === k4 ? [u, v] : [R(sr + u), R(si + v)];
      }
      add(sr, si);
    }
    y[2 * j] = yr;
    y[2 * j + 1] = yi;
  }
}

// y[i] = the sum over k < K of A[i, k] x[k], i < M, of complex numbers, as zgemv_n (f32: cgemv_n): the columns in fours,
// then two (where x is unit-strided) and one, each group's products by x's real and imaginary parts fused apart; the
// last M mod 4 outputs a plain sum each
function gemvNC(f32: boolean, M: number, K: number, ad: any, pa: number, si: number, sk: number, xd: any, px: number, sx: number, ux: boolean, y: Float64Array): void {
  const m4 = M & -4, R = (v: number) => (f32 ? fr(v) : v);
  for (let i = 0; i < M; i++) {
    let yr = 0, yi = 0;
    for (let k = 0; k < K; ) {
      const g = i >= m4 ? 1 : K - k >= 4 ? 4 : ux && K - k >= 2 ? 2 : 1;
      let a = 2 * (pa + i * si + k * sk), x = 2 * (px + k * sx);
      let rr = R(ad[a] * xd[x]), ir = R(ad[a + 1] * xd[x]), ri = R(ad[a] * xd[x + 1]), ii = R(ad[a + 1] * xd[x + 1]);
      if (f32)
        for (let q = 1; q < g; q++) {
          a += 2 * sk;
          x += 2 * sx;
          rr = fma32(ad[a], xd[x], rr);
          ir = fma32(ad[a + 1], xd[x], ir);
          ri = fma32(ad[a], xd[x + 1], ri);
          ii = fma32(ad[a + 1], xd[x + 1], ii);
        }
      else
        for (let q = 1; q < g; q++) {
          a += 2 * sk;
          x += 2 * sx;
          rr = fma64(ad[a], xd[x], rr);
          ir = fma64(ad[a + 1], xd[x], ir);
          ri = fma64(ad[a], xd[x + 1], ri);
          ii = fma64(ad[a + 1], xd[x + 1], ii);
        }
      yr = R(yr + R(rr - ii));
      yi = R(yi + R(ir + ri));
      k += g;
    }
    y[2 * i] = yr - yi * 0 + 0;
    y[2 * i + 1] = yi + yr * 0 + 0;
  }
}

// matmul(x, y): mode "matmul", NumPy's matmul; "dot", the 1-D and 2-D products of NumPy's dot (cblas_matrixproduct:
// a matrix neither C- nor F-contiguous is copied C-contiguous); "vdot", its vdot's of two vectors; "none", neither's gemv, each sum in order (NumPy's
// dot of more than two dimensions, MATLAB's mtimes, the complex parts below)
// The largest magnitude in an integer array
function largest(a: NDArray): number {
  const d = a.data;
  let r = 0;
  loop2(a.shape, a.strides, a.offset, a.strides, a.offset, (p) => {
    const v = Math.abs(Number(d[p]));
    if (v > r) r = v;
  });
  return r;
}
function matmul(x: any, y: any, laid = true, mode: "matmul" | "dot" | "vdot" | "none" = "matmul"): any {
  const a = loopArray(operand(x).arr), b = loopArray(operand(y).arr);
  checkMatmulDims(a, b);
  const A = a.ndim === 1 ? reshape(a, [1, a.shape[0]]) : a;
  const B = b.ndim === 1 ? reshape(b, [b.shape[0], 1]) : b;
  const n = A.shape[A.ndim - 2], m = A.shape[A.ndim - 1], m2 = B.shape[B.ndim - 2], p = B.shape[B.ndim - 1];
  if (m !== m2) raise(T.ValueError, `matmul: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature (n?,k),(k,m?)->(n?,m?) (size ${m2} is different from ${m})`);
  const batch = broadcastShapes(A.shape.slice(0, -2), B.shape.slice(0, -2));
  const rt = promote(a.dt, b.dt);
  const ct = rt.kind === "b" ? D.bool : rt;
  // (the output, the row buffers or WebAssembly's GEMM buffers, and for
  // complex two copies of each operand in its complex dtype, four real
  // products, each with its own buffers, their two sums and the combined result; LIMIT-PR55-3)
  const outN = prod(batch) * n * p;
  admitWork(ct.cplx
    ? 2 * (A.size + B.size) * ct.itemsize + 6 * outN * 8 + outN * ct.itemsize + 4 * 8 * (n * m + m * p + n * p + 5 * p)
    : outN * ct.itemsize + 8 * (n * m + m * p + n * p + 5 * p), "matmul");
  // (the output in the layout NumPy's gufunc iterator gives it (laid; else C-contiguous, as NumPy's dot of more than
  // two dimensions allocates it), written there directly: ob(bk), the offset of the bk-th batch in C order)
  const { out, ob } = matmulOut(batch, n, p, ct, laid ? a : null, b);
  // (a strided vector as it is: reshape would have copied it)
  const Av = a.ndim === 1 ? new NDArray(a.dt, a.data, [1, m], [m, a.strides[0]], a.offset) : a, Bv = b.ndim === 1 ? new NDArray(b.dt, b.data, [m, 1], [b.strides[0], 1], b.offset) : b;
  if (mode !== "none" && m > 0 && vectorProducts(Av, Bv, ct, batch, mode, out, ob)) return squeezeMatmul(out, a, b, ct);
  if (ct.cplx) {
    // via real arithmetic on the parts
    const ar = realPart(copy(A, ct)), ai = imagPart(copy(A, ct)), br = realPart(copy(B, ct)), bi = imagPart(copy(B, ct));
    const rr = binary("subtract", matmul(ar, br, false, "none"), matmul(ai, bi, false, "none"));
    const ii = binary("add", matmul(ar, bi, false, "none"), matmul(ai, br, false, "none"));
    const rc: NDArray = rr.isC() ? rr : copy(rr), ic: NDArray = ii.isC() ? ii : copy(ii), od = out.data, np_ = n * p;
    for (let bk = 0, nb = prod(batch); bk < nb; bk++) {
      const o = ob(bk);
      for (let t = 0; t < np_; t++) {
        od[2 * (o + t)] = rc.data[rc.offset + bk * np_ + t];
        od[2 * (o + t) + 1] = ic.data[ic.offset + bk * np_ + t];
      }
    }
    return squeezeMatmul(out, a, b, ct);
  }
  const Ab = bstrides(new NDArray(A.dt, A.data, A.shape.slice(0, -2), A.strides.slice(0, -2), A.offset), batch);
  const Bb = bstrides(new NDArray(B.dt, B.data, B.shape.slice(0, -2), B.strides.slice(0, -2), B.offset), batch);
  const as0 = A.strides[A.ndim - 2], as1 = A.strides[A.ndim - 1], bs0 = B.strides[B.ndim - 2], bs1 = B.strides[B.ndim - 1];
  const ad = A.data, bd = B.data, od = out.data;
  // (int64: each product and partial sum checked and wrapped, in order)
  if (isWide(ct)) {
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      for (let i = 0; i < n; i++)
        for (let j = 0; j < p; j++) {
          let sum = 0;
          for (let k = 0; k < m; k++) {
            const x = ad[pa + i * as0 + k * as1], y = bd[pb + k * bs0 + j * bs1];
            const q = wideExact(ct, "multiply", x * y, x, y);
            sum = wideExact(ct, "add", sum + q, sum, q);
          }
          od[ob(bk) + i * p + j] = sum;
        }
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // (int32 and uint32 where a sum may pass 2**53, which a double no longer holds: in 32-bit arithmetic, wrapped as C's)
  if ((ct === D.int32 || ct === D.uint32) && largest(A) * largest(B) * m >= 2 ** 53) {
    const row = new Int32Array(p);
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      const o = ob(bk);
      for (let i = 0; i < n; i++) {
        row.fill(0);
        for (let k = 0; k < m; k++) {
          const x = ad[pa + i * as0 + k * as1];
          for (let j = 0, y = pb + k * bs0; j < p; j++, y += bs1) row[j] += Math.imul(x, bd[y]);
        }
        for (let j = 0; j < p; j++) od[o + i * p + j] = row[j];
      }
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // (float32 and float64, a matrix times a vector or a vector times a matrix, summed over at least two: OpenBLAS's
  // gemv, as NumPy calls it. matmul: where the matrix has a unit stride and the other at least the length that
  // takes, and the vector a positive stride (an operand of another dtype is cast first, C-contiguous): gemv_t where
  // the summed axis is the unit-strided one, else gemv_n; otherwise its own loop, the sums in order, below. dot: the
  // matrix F-contiguous, or else C-contiguous, as it is or copied)
  if (mode !== "none" && (ct === D.float64 || ct === D.float32) && m >= 2 && n > 0 && p > 0 && (n === 1) !== (p === 1)) {
    const f32 = ct === D.float32, mv = p === 1, cA = a.dt !== ct, cB = b.dt !== ct;
    // (the matrix's strides along its outputs and the summed axis, the vector's, as NumPy's loop sees them)
    const vs = mv ? (cB ? 1 : b.ndim === 1 ? b.strides[0] : bs0) : cA ? 1 : a.ndim === 1 ? a.strides[0] : as1;
    const so = mv ? (cA ? m : as0) : cB ? 1 : bs1, sk = mv ? (cA ? 1 : as1) : cB ? p : bs0, outs = mv ? n : p;
    let route = 0, lda = 0, ux = vs === 1;
    if (mode === "dot") {
      // (the matrix F-contiguous, else C-contiguous (as it is, or copied): a matrix times a vector gemv_n, else gemv_t;
      // a vector times a matrix gemv_t, else gemv_n. A matrix of another dtype is cast first in its strides' order)
      const F = mv ? (cA ? Math.abs(as0) < Math.abs(as1) : as0 === 1 && as1 === n) : cB ? Math.abs(bs0) < Math.abs(bs1) : bs0 === 1 && bs1 === m;
      route = mv === F ? 2 : 1;
      lda = outs;
      // (a vector of another dtype, or strided backwards or not at all, copied contiguous)
      ux = (mv ? cB : cA) || vs <= 0 || vs === 1;
    } else if (vs >= 1) {
      if (sk === 1 && so >= m) route = 1;
      else if (so === 1 && sk >= outs) {
        route = 2;
        lda = sk;
      }
    }
    if (route) {
      const yb = new Float64Array(outs), od = out.data;
      loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
        const [md, pm, sm0, sm1, xd, px, sx] = mv ? [ad, pa, as0, as1, bd, pb, bs0] : [bd, pb, bs1, bs0, ad, pa, as1];
        if (route === 1) gemvT(f32, outs, m, md, pm, sm0, sm1, xd, px, sx, yb);
        else gemvN(f32, outs, m, md, pm, sm0, sm1, lda, xd, px, sx, ux, yb);
        const o = ob(bk);
        for (let j = 0; j < outs; j++) od[o + j] = castNum(ct, yb[j]);
      });
      return squeezeMatmul(out, a, b, ct);
    }
  }
  // (float32, a matrix times a vector or a vector times a matrix that gemv does not take: NumPy's own loop, each sum
  // in order in float32, a product then a sum)
  if (mode === "matmul" && ct === D.float32 && (n === 1) !== (p === 1)) {
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      for (let i = 0; i < n; i++)
        for (let j = 0; j < p; j++) {
          let sum = 0;
          for (let k = 0, x = pa + i * as0, y = pb + j * bs1; k < m; k++, x += as1, y += bs0) sum = fr(sum + fr(ad[x] * bd[y]));
          od[ob(bk) + i * p + j] = sum;
        }
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // matrix times vector: dot products
  if (p === 1) {
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let k = 0, x = pa + i * as0, y = pb; k < m; k++, x += as1, y += bs0) sum += ad[x] * bd[y];
        od[ob(bk) + i] = castNum(ct, sum);
      }
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // engine/nd's GEMM, on its thread pool where that is ready (src/runtime/nd.ts): every dimension at least
  // ND_MATMUL_MIN, where the module runs this session; by size alone, so that a product's bits never depend on
  // whether the pool is up (the module's sums are in blocks of k, so not the bits of the paths below)
  // (the operands past the module's memory's fixed maximum, or a grow the computer refuses: a MemoryError, never the
  // paths below)
  if (Math.min(n, m, p) >= ND_MATMUL_MIN && useNd()) {
    const wa = new Float64Array(n * m), wb = new Float64Array(m * p), f64out = ct === D.float64;
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      if (as1 === 1 && as0 === m) wa.set(ad.subarray(pa, pa + n * m) as any);
      else for (let i = 0, t = 0; i < n; i++) for (let k = 0, x = pa + i * as0; k < m; k++, x += as1) wa[t++] = ad[x];
      if (bs1 === 1 && bs0 === p) wb.set(bd.subarray(pb, pb + m * p) as any);
      else for (let k = 0, t = 0; k < m; k++) for (let j = 0, y = pb + k * bs0; j < p; j++, y += bs1) wb[t++] = bd[y];
      const wc = ndMatmul(wa, wb, n, m, p), o = ob(bk);
      if (f64out) (od as Float64Array).set(wc, o);
      else for (let t = 0; t < n * p; t++) od[o + t] = castNum(ct, wc[t]);
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // WebAssembly SIMD (kernels/src/lib.rs), same sums in the same order
  const W = gemmBuffers(n, p, m);
  if (W) {
    const f64out = ct === D.float64;
    loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
      const { a: wa, b: wb, c: wc } = W;
      if (as1 === 1 && as0 === m) wa.set(ad.subarray(pa, pa + n * m) as any);
      else for (let i = 0, t = 0; i < n; i++) for (let k = 0, x = pa + i * as0; k < m; k++, x += as1) wa[t++] = ad[x];
      if (bs1 === 1 && bs0 === p) wb.set(bd.subarray(pb, pb + m * p) as any);
      else for (let k = 0, t = 0; k < m; k++) for (let j = 0, y = pb + k * bs0; j < p; j++, y += bs1) wb[t++] = bd[y];
      W.run();
      const o = ob(bk);
      if (f64out) (od as Float64Array).set(wc, o);
      else for (let t = 0; t < n * p; t++) od[o + t] = castNum(ct, wc[t]);
    });
    return squeezeMatmul(out, a, b, ct);
  }
  // Four rows of the result at a time: each element of B is loaded once per
  // four multiply-adds.  Each output element still sums over k in order.
  const r0 = new Float64Array(p), r1 = new Float64Array(p), r2 = new Float64Array(p), r3 = new Float64Array(p);
  const brow = new Float64Array(p);
  const store = (ob: number, i: number, r: Float64Array) => {
    for (let j = 0; j < p; j++) od[ob + i * p + j] = castNum(ct, r[j]);
  };
  loop2(batch, Ab, A.offset, Bb, B.offset, (pa, pb, bk) => {
    const o = ob(bk);
    let i = 0;
    for (; i + 3 < n; i += 4) {
      r0.fill(0);
      r1.fill(0);
      r2.fill(0);
      r3.fill(0);
      for (let k = 0; k < m; k++) {
        const a0 = ad[pa + i * as0 + k * as1], a1 = ad[pa + (i + 1) * as0 + k * as1];
        const a2 = ad[pa + (i + 2) * as0 + k * as1], a3 = ad[pa + (i + 3) * as0 + k * as1];
        const bk0 = pb + k * bs0;
        if (bs1 === 1) brow.set(bd.subarray(bk0, bk0 + p));
        else for (let j = 0; j < p; j++) brow[j] = bd[bk0 + j * bs1];
        for (let j = 0; j < p; j++) {
          const b = brow[j];
          r0[j] += a0 * b;
          r1[j] += a1 * b;
          r2[j] += a2 * b;
          r3[j] += a3 * b;
        }
      }
      store(o, i, r0);
      store(o, i + 1, r1);
      store(o, i + 2, r2);
      store(o, i + 3, r3);
    }
    for (; i < n; i++) {
      r0.fill(0);
      for (let k = 0; k < m; k++) {
        const aik = ad[pa + i * as0 + k * as1];
        const bk0 = pb + k * bs0;
        for (let j = 0; j < p; j++) r0[j] += aik * bd[bk0 + j * bs1];
      }
      store(o, i, r0);
    }
  });
  return squeezeMatmul(out, a, b, ct);
}
// The products of a vector with a vector, and of a complex matrix with a vector, as NumPy sums them (A [..., n, m], B
// [..., m, p], n or p being 1); false for the others. Past 10,000 terms OpenBLAS shares a vector's sum among its threads,
// so NumPy's last digits depend on the computer: those stay plain sums.
function vectorProducts(A: NDArray, B: NDArray, ct: DType, batch: number[], mode: "matmul" | "dot" | "vdot", out: NDArray, ob: (bk: number) => number): boolean {
  const f32 = ct === D.float32 || ct === D.complex64, [n, m] = A.shape.slice(-2), p = B.shape[B.ndim - 1], both = n === 1 && p === 1;
  if ((!f32 && ct !== D.float64 && ct !== D.complex128) || !(both || (ct.cplx && (n === 1 || p === 1)))) return false;
  // (an operand of another dtype is cast first, C-contiguous)
  const rows = Math.abs(A.strides[A.ndim - 2]), F0 = p === 1 ? rows < Math.abs(A.strides[A.ndim - 1]) : Math.abs(B.strides[B.ndim - 2]) < Math.abs(B.strides[B.ndim - 1]);
  const cA = A.dt !== ct, cB = B.dt !== ct;
  if (cA) A = copy(A, ct);
  if (cB) B = copy(B, ct);
  const lead = (x: NDArray) => bstrides(new NDArray(x.dt, x.data, x.shape.slice(0, -2), x.strides.slice(0, -2), x.offset), batch);
  const as0 = A.strides[A.ndim - 2], as1 = A.strides[A.ndim - 1], bs0 = B.strides[B.ndim - 2], bs1 = B.strides[B.ndim - 1];
  const ad = A.data, bd = B.data, od = out.data, each = (f: (pa: number, pb: number, o: number) => void) => loop2(batch, lead(A), A.offset, lead(B), B.offset, (pa, pb, bk) => f(pa, pb, ob(bk)));
  const c = mode === "vdot" ? -1 : 1; // (vdot: two vectors, the first conjugated)
  // (NumPy's own loop, for strides BLAS isn't given: each sum in order)
  const plain = (pa: number, pb: number, o: number) => {
    const R = (v: number) => (f32 ? fr(v) : v);
    for (let i = 0; i < n * p; i++) {
      let x = pa + (p === 1 ? i * as0 : 0), y = pb + (p === 1 ? 0 : i * bs1), sr = 0, si = 0;
      for (let k = 0; k < m; k++, x += as1, y += bs0) {
        if (!ct.cplx) sr = R(sr + R(ad[x] * bd[y]));
        else {
          sr = R(sr + R(R(ad[2 * x] * bd[2 * y]) - R(c * ad[2 * x + 1] * bd[2 * y + 1])));
          si = R(si + R(R(ad[2 * x] * bd[2 * y + 1]) + R(c * ad[2 * x + 1] * bd[2 * y])));
        }
      }
      if (ct.cplx) [od[2 * (o + i)], od[2 * (o + i) + 1]] = [sr, si];
      else od[o + i] = sr;
    }
  };
  // (vdot asks the stride of a lone second element, not of a lone first one)
  const blas = (as1 >= 1 || (mode === "vdot" && m === 1)) && bs0 >= 1;
  if (m === 1 && mode === "dot") {
    // (NumPy scales by the lone element: zaxpy, which fuses its groups of 16 (float32: 32) contiguous elements)
    const f = f32 ? fma32 : fma64, R = (v: number) => (f32 ? fr(v) : v), mv = p === 1, outs = mv ? n : p, so = mv ? as0 : bs1, n1 = outs > 1 && so <= 1 ? outs & (f32 ? -32 : -16) : 0;
    each((pa, pb, o) => {
      const [md, pm, xd, px] = mv ? [ad, pa, bd, pb] : [bd, pb, ad, pa];
      if (!ct.cplx) {
        od[o] = xd[px] * md[pm];
        return;
      }
      const dr = xd[2 * px], di = xd[2 * px + 1];
      for (let j = 0; j < outs; j++) {
        const xr = md[2 * (pm + j * so)], xi = md[2 * (pm + j * so) + 1], z = 2 * (o + j), y0 = outs > 1 ? 0 : -0;
        od[z] = j < n1 ? f(xi, -di, R(xr * dr)) + 0 : y0 + R(R(dr * xr) - R(di * xi));
        od[z + 1] = j < n1 ? f(xr, di, R(xi * dr)) + 0 : y0 + R(R(dr * xi) + R(di * xr));
      }
    });
    return true;
  }
  if (both) {
    if (mode !== "dot" && (!blas || (m === 1 && mode === "matmul"))) each(plain);
    else if (m > 10_000) {
      if (!ct.cplx) return false;
      each(plain);
    } else {
      // (np.dot copies an operand strided backwards, or not at all)
      const unit = (as1 === 1 || as1 <= 0) && (bs0 === 1 || bs0 <= 0);
      each((pa, pb, o) => {
        if (ct.cplx) dotComplex(f32, m, ad, pa, as1, bd, pb, bs0, unit, c, od, 2 * o);
        else od[o] = dotReal(f32, m, ad, pa, as1, bd, pb, bs0, unit);
      });
    }
    return true;
  }
  // (a complex matrix and a vector: zgemv_t or zgemv_n, chosen as for real numbers below)
  const mv = p === 1, outs = mv ? n : p, so = mv ? as0 : bs1, sk = mv ? as1 : bs0, vs = mv ? bs0 : as1;
  let route = 0;
  if (mode === "dot") route = mv === ((mv ? cA : cB) ? F0 : mv ? as0 === 1 && as1 === n : bs0 === 1 && bs1 === m) ? 2 : 1;
  else if (vs >= 1 && m > 1) route = sk === 1 && so >= m ? 1 : so === 1 && sk >= outs ? 2 : 0;
  if (!route) each(plain);
  else {
    const y = new Float64Array(2 * outs);
    each((pa, pb, o) => {
      const [md, pm, xd, px] = mv ? [ad, pa, bd, pb] : [bd, pb, ad, pa];
      if (route === 1) gemvTC(f32, outs, m, md, pm, so, sk, xd, px, vs, y);
      else gemvNC(f32, outs, m, md, pm, so, sk, xd, px, vs, vs === 1 || (mode === "dot" && vs <= 0), y);
      for (let j = 0; j < 2 * outs; j++) od[2 * o + j] = y[j];
    });
  }
  return true;
}

// matmul's output, [...batch, n, p] of dtype ct, in the layout NumPy's gufunc iterator gives it (a given; else, a null,
// C-contiguous): its batch axes in the order iterAxisOrder takes them for the operands (a length-1 or broadcast axis a
// zero stride, saying nothing; the result not yet allocated, all zeros), the core axes innermost, C-contiguous;
// strides positive, whatever the operands' signs. ob(bk): the offset of the bk-th batch, counted in C order
function matmulOut(batch: number[], n: number, p: number, ct: DType, a: NDArray | null, b: NDArray): { out: NDArray; ob: (bk: number) => number } {
  const out = empty([...batch, n, p], ct), L = batch.length, np_ = n * p;
  const plain = { out, ob: (bk: number) => bk * np_ };
  if (a === null || L < 2 || out.size === 0) return plain;
  const bst = (x: NDArray) => {
    const nb = Math.max(x.ndim - 2, 0);
    return batch.map((_, i) => {
      const j = i - (L - nb);
      return j >= 0 && x.shape[j] !== 1 ? x.strides[j] : 0;
    });
  };
  const order = iterAxisOrder(L, [bst(a), bst(b)]); // innermost first
  if (order.every((ax, i) => ax === L - 1 - i)) return plain;
  const st = new Array(L);
  let s = np_;
  for (const ax of order) {
    st[ax] = s;
    s *= batch[ax];
  }
  out.strides = [...st, p, 1];
  return {
    out,
    ob: (bk: number) => {
      let o = 0;
      for (let d = L - 1; d >= 0; d--) {
        o += (bk % batch[d]) * st[d];
        bk = Math.floor(bk / batch[d]);
      }
      return o;
    },
  };
}
// A fresh copy of out, owning its data, its axes laid out in `order` (innermost first), strides positive
function copyLaid(out: NDArray, order: number[]): NDArray {
  const st = new Array(out.ndim);
  let s = 1;
  for (const ax of order) {
    st[ax] = s;
    s *= out.shape[ax];
  }
  const r = empty(out.shape, out.dt);
  r.strides = st;
  assign(r, out);
  return r;
}
// A numeric result in iterator order for einsum (a length-1 axis
// saying nothing), a fresh array owning its data
function copyK(a: NDArray): NDArray {
  if (a.size === 0) return copy(a);
  return copyLaid(a, iterAxisOrder(a.ndim, [a.strides.map((x, i) => (a.shape[i] === 1 ? 0 : x))]));
}

// ------------------------------------------------------------------ einsum's sums of products
//
// NumPy's unoptimized einsum (PyArray_EinsteinSum, numpy/_core/src/multiarray/einsum.cpp, its kernels in
// einsum_sumprod.c.src, and the iterator it runs them on, nditer_constr.c and nditer_api.c; NumPy 2.5.1,
// BSD-3-Clause), for float and complex dtypes, where the order of the sums is the result: the iterator's axes are
// the output's labels then the summed ones in label order; it orders them by the operands' strides
// (iterAxisOrder), allocates the output in that order, coalesces what it can, then either runs the hand-coded
// unbuffered loops (no cast, one or two operands, two or three axes left) or its buffered iteration (cores and
// chunks of at most NPY_BUFSIZE elements, npyiter_find_buffering_setup); each inner loop is a kernel chosen by the
// strides fixed for it. The kernels as x86-64's baseline (SSE3, no FMA) builds them: a contiguous reduction sums in
// SIMD lanes (2 of float64, 4 of float32, blocks of four vectors) and adds the lanes last; the rest in order.
// The output starts at zeros and each kernel adds into it.
// (the iterator's axes, innermost first, for operands with these labels: the output's then the summed ones in label
// order, sorted by the operands' strides, those of the array given as out= among them; or as order="C", "F" or "A" says)
type EinsumHow = { order?: string; into?: NDArray | null };
function einsumOrder(ops: NDArray[], specs: string[], outSpec: string, how: EinsumHow = {}) {
  const dims = new Map<string, number>();
  specs.forEach((s, o) => [...s].forEach((c, i) => {
    const m = ops[o].shape[i];
    if ((dims.get(c) ?? 1) === 1) dims.set(c, m);
  }));
  const summed = [...dims.keys()].filter((c) => !outSpec.includes(c)).sort();
  const labels = [...outSpec, ...summed];
  // (each operand's stride for each iterator axis: 0 where it lacks the label or has length 1 there)
  const st = ops.map((x, o) => labels.map((c) => {
    const i = specs[o].indexOf(c);
    return i < 0 || x.shape[i] === 1 ? 0 : x.strides[i];
  }));
  const { order = "K", into = null } = how, all = into ? [...ops, into] : ops;
  const forced = order === "A" ? (all.every(fContig) ? "F" : "C") : order;
  const outSt = into ? [labels.map((_, i) => (i < outSpec.length && into.shape[i] !== 1 ? into.strides[i] : 0))] : [];
  const perm = forced === "F" || labels.length < 2 ? labels.map((_, i) => i) : forced === "C" ? labels.map((_, i) => labels.length - 1 - i) : iterAxisOrder(labels.length, [...st, ...outSt]);
  return { dims, summed, labels, st, perm };
}
// (a result computed some other way laid out as NumPy's einsum allocates it: its axes in the iterator's order)
function einsumLaid(r: NDArray, ops: NDArray[], specs: string[], outSpec: string, how?: EinsumHow): NDArray {
  if (r.ndim < 2 || r.size === 0) return r;
  const order = einsumOrder(ops, specs, outSpec, how).perm.filter((ax) => ax < outSpec.length);
  return copyLaid(r, order);
}
// (the zeros of an einsum whose summed letters are empty, allocated as NumPy's einsum allocates its output: its axes in
// the iterator's order)
function einsumZeros(ops: NDArray[], specs: string[], outSpec: string, ct: DType, how?: EinsumHow): NDArray {
  const { dims, perm } = einsumOrder(ops, specs, outSpec, how);
  const shape = [...outSpec].map((c) => dims.get(c)!);
  const out = empty(shape, ct);
  if (out.ndim < 2 || out.size === 0) return out;
  const st = new Array(shape.length).fill(0);
  let s = 1;
  for (const ax of perm) if (ax < shape.length) {
    st[ax] = s;
    s *= shape[ax];
  }
  out.strides = st;
  return out;
}
function einsumSop(ops: NDArray[], specs: string[], outSpec: string, ct: DType, how?: EinsumHow): NDArray {
  const nop = ops.length, cplx = ct.cplx, R = ct === D.float32 || ct === D.complex64 ? Math.fround : (x: number) => x;
  const vstep = ct === D.float32 ? 4 : 2;
  const { dims, summed, labels, st, perm } = einsumOrder(ops, specs, outSpec, how);
  const nOut = outSpec.length, shape = labels.map((c) => dims.get(c)!);
  // (conv: an operand's values converted to ct; cast: those the iterator buffers to convert. A 0-d operand of another
  // dtype is not: NumPy's iterator copies it into ct once, before iterating (npyiter_allocate_arrays), so it needs
  // no cast, and the unbuffered loops may run)
  const conv = ops.map((x) => x.dt !== ct);
  const cast = ops.map((x, o) => conv[o] && x.ndim > 0);
  // (the output, allocated in the iterator's order, a summed axis a zero stride: the only typed buffer made here,
  // admitted by empty; the operands are read where they are)
  const oSt = new Array(nOut).fill(0);
  let size1 = 1;
  for (const ax of perm) if (ax < nOut) {
    oSt[ax] = size1;
    size1 *= shape[ax];
  }
  const out = empty(shape.slice(0, nOut), ct);
  if (nOut && size1 !== 0) out.strides = oSt;
  const od = out.data;
  // (the axes innermost first, each with every operand's stride and the output's last; then coalesced)
  type Ax = { n: number; s: number[] };
  let axes: Ax[] = perm.map((ax) => ({ n: shape[ax], s: [...st.map((x) => x[ax]), ax < nOut && shape[ax] !== 1 ? oSt[ax] : 0] }));
  if (!axes.length) axes = [{ n: 1, s: new Array(nop + 1).fill(0) }];
  const co: Ax[] = [{ n: axes[0].n, s: axes[0].s.slice() }];
  for (let i = 1; i < axes.length; i++) {
    const a0 = co[co.length - 1], a1 = axes[i];
    if (a0.s.every((s0, k) => (a0.n === 1 && s0 === 0) || (a1.n === 1 && a1.s[k] === 0) || s0 * a0.n === a1.s[k])) {
      a0.n *= a1.n;
      a0.s = a0.s.map((s0, k) => (s0 === 0 ? a1.s[k] : s0));
    } else co.push({ n: a1.n, s: a1.s.slice() });
  }
  const n = co.length, S = co.map((a) => a.n);
  if (S.some((x) => x === 0)) return out;
  const reduce = summed.some((c) => dims.get(c)! > 1);
  // (every index of the axes above `hi`, the lowest fastest)
  const odo = (hi: number, f: (idx: number[]) => void) => {
    const idx = new Array(n).fill(0);
    for (;;) {
      f(idx);
      let d = hi + 1;
      while (d < n && ++idx[d] === S[d]) idx[d++] = 0;
      if (d >= n) return;
    }
  };
  // (the calls: each its start, its count, the axes it runs over (innermost first); kst, the strides that choose
  // the kernel)
  let kst: number[];
  let calls: (emit: (start: number[], count: number, nax: number) => void) => void;
  if (!cast.some((c) => c) && nop <= 2 && (n === 2 || n === 3)) {
    // (the hand-coded loops: the inner axis whole, the outer ones in Fortran order)
    kst = co[0].s;
    calls = (emit) => odo(0, (idx) => emit(idx, S[0], 1));
  } else {
    // (npyiter_find_buffering_setup: the outer dimension and core size, which operands are buffered)
    const nio = nop + 1, isRed = (k: number) => k === nop && reduce;
    const single = new Array(nio).fill(1), redOuter = new Array(nio).fill(0);
    let cost = 1 + cast.filter((c) => c).length, outerRed = 0, size = S[0];
    let bestDim = 0, bestCost = cost, bestSize = size, bestCore = 1;
    for (let d = 1; d < n; d++) {
      if (outerRed || size >= NPY_BUFSIZE) break;
      const prev = co[d - 1], cur = co[d];
      for (let k = 0; k < nio; k++) {
        if (single[k] === d) {
          if (prev.s[k] * prev.n === cur.s[k]) {
            single[k]++;
            continue;
          }
          if (!(k < nop && cast[k])) cost++;
        }
        if (isRed(k) && (cur.s[k] === 0 || prev.s[k] === 0)) redOuter[k] = outerRed = d;
      }
      const core = size;
      size *= cur.n;
      const bufsize = size > NPY_BUFSIZE ? NPY_BUFSIZE : size;
      if (cost * bestSize <= bestCost * bufsize) {
        bestCost = cost;
        bestCore = core;
        bestSize = size;
        bestDim = d;
      }
    }
    const usingReduce = outerRed !== 0 && bestDim === outerRed;
    kst = co[0].s.map((s0, k) => {
      const castOp = k < nop && cast[k];
      const isReduceOp = usingReduce && (redOuter[k] === bestDim || (single[k] === bestDim && !castOp) || (co[outerRed].s[k] === 0 && single[k] <= bestDim));
      const singleStride = single[k] + (isReduceOp ? 1 : 0) > bestDim;
      if (!castOp && singleStride) return s0;
      if (isReduceOp) return co[outerRed].s[k] === 0 ? 1 : 0;
      return singleStride && s0 === 0 ? 0 : 1;
    });
    const bufSize = bestSize > NPY_BUFSIZE ? bestCore * Math.floor(NPY_BUFSIZE / bestCore) : bestSize;
    calls = (emit) => odo(bestDim, (idx) => {
      for (let j = 0; j < S[bestDim];) {
        const m = Math.min(bufSize / bestCore, S[bestDim] - j);
        const start = idx.slice();
        start[bestDim] = j;
        if (usingReduce && m > 1) {
          for (let jj = 0; jj < m; jj++) {
            const s2 = start.slice();
            s2[bestDim] = j + jj;
            emit(s2, bestCore, bestDim);
          }
        } else emit(start, m * bestCore, bestDim + 1);
        j += m;
      }
    });
  }
  // (the kernel, as get_sum_of_products_function picks it: 0 a zero stride, 1 contiguous, 2 any other)
  const cls = kst.map((s) => (s === 0 ? 0 : s === 1 ? 1 : 2));
  const code = nop === 2 && !cplx ? [4, 2, 1].reduce((t, w, k) => t + (cls[k] === 0 ? 0 : cls[k] === 1 ? w : 8), 0) : -1;
  const kind = nop === 1 && cls[0] === 1 && cls[1] === 0 ? "sum1" : code === 2 || code === 4 || code === 6 ? `b${code}` : cls[nop] === 0 ? "acc" : "each";
  // (a call's values, read where they are, in its order: pos(o, k) the k-th element's offset in operand o (o = nop:
  // the output); re and im its real and imaginary parts, converted to ct)
  const castv = (v: number) => (cplx ? R(v) : castNum(ct, v));
  const lanes = (lane: number[]) => (vstep === 2 ? lane[0] + lane[1] : R(R(lane[0] + lane[1]) + R(lane[2] + lane[3])));
  // (sum_of_arr: blocks of four vectors summed pairwise into the lanes, then the rest a vector at a time)
  const sumArr = (x: (k: number) => number, cnt: number): number => {
    const lane = new Array(vstep).fill(0);
    let i = 0, c = cnt;
    for (; c >= 4 * vstep; c -= 4 * vstep, i += 4 * vstep) {
      for (let l = 0; l < vstep; l++) {
        const a01 = R(x(i + l) + x(i + vstep + l)), a23 = R(x(i + 2 * vstep + l) + x(i + 3 * vstep + l));
        lane[l] = R(R(a01 + a23) + lane[l]);
      }
    }
    for (; c > 0; c -= vstep, i += vstep) for (let l = 0; l < vstep; l++) lane[l] = R((l < c ? x(i + l) : 0) + lane[l]);
    return lanes(lane);
  };
  // (contig_contig_outstride0_two: each block of four vectors multiplied into the lanes last vector first)
  const dotArr = (a: (k: number) => number, b: (k: number) => number, cnt: number): number => {
    const lane = new Array(vstep).fill(0);
    let i = 0, c = cnt;
    for (; c >= 4 * vstep; c -= 4 * vstep, i += 4 * vstep) {
      for (let l = 0; l < vstep; l++) {
        let t = lane[l];
        for (let q = 3; q >= 0; q--) t = R(R(a(i + q * vstep + l) * b(i + q * vstep + l)) + t);
        lane[l] = t;
      }
    }
    for (; c > 0; c -= vstep, i += vstep) for (let l = 0; l < vstep; l++) lane[l] = R((l < c ? R(a(i + l) * b(i + l)) : 0) + lane[l]);
    return lanes(lane);
  };
  // (P[d]: the count of elements of the axes below d)
  const P: number[] = [1];
  for (let d = 1; d < n; d++) P.push(P[d - 1] * S[d - 1]);
  const base = new Array(nop + 1).fill(0);
  let lin0 = 0, nx = 1;
  const pos = (o: number, k: number): number => {
    if (nx === 1) return base[o] + k * co[0].s[o];
    const L = lin0 + k;
    let p = base[o];
    for (let d = 0; d < nx; d++) p += (Math.floor(L / P[d]) % S[d]) * co[d].s[o];
    return p;
  };
  const re = (o: number, k: number): number => {
    const x = ops[o], p = pos(o, k);
    return x.dt.cplx ? R(x.data[2 * p]) : conv[o] ? castv(x.data[p]) : x.data[p];
  };
  const im = (o: number, k: number): number => (ops[o].dt.cplx ? R(ops[o].data[2 * pos(o, k) + 1]) : 0);
  const re0 = (k: number) => re(0, k), re1 = (k: number) => re(1, k);
  // (two operands of the result's own float type, over one axis: the same operations in the same order, in plain loops)
  const direct = nop === 2 && !cplx && !conv[0] && !conv[1], F32 = ct === D.float32;
  const direct2 = (cnt: number): boolean => {
    const x = ops[0].data, y = ops[1].data, [sx, sy, so] = co[0].s;
    let p = base[0], q = base[1], o = base[2];
    if (kind === "each") {
      if (F32) for (let k = 0; k < cnt; k++, p += sx, q += sy, o += so) od[o] += Math.fround(x[p] * y[q]);
      else if (sx === 0 && sy === 1 && so === 1) for (let k = 0, v = x[p]; k < cnt; k++) od[o + k] += v * y[q + k];
      else for (let k = 0; k < cnt; k++, p += sx, q += sy, o += so) od[o] += x[p] * y[q];
      return true;
    }
    let a = 0, b = 0;
    if (kind === "acc") {
      if (F32) for (let k = 0; k < cnt; k++, p += sx, q += sy) a = Math.fround(a + Math.fround(x[p] * y[q]));
      else for (let k = 0; k < cnt; k++, p += sx, q += sy) a += x[p] * y[q];
      od[o] += a;
      return true;
    }
    if (F32 || kind !== "b6") return false;
    let k = 0;
    for (; k + 8 <= cnt; k += 8) for (let j = 6; j >= 0; j -= 2) {
      a = x[p + k + j] * y[q + k + j] + a;
      b = x[p + k + j + 1] * y[q + k + j + 1] + b;
    }
    for (; k < cnt; k += 2) {
      a = x[p + k] * y[q + k] + a;
      b = (k + 1 < cnt ? x[p + k + 1] * y[q + k + 1] : 0) + b;
    }
    od[o] += a + b;
    return true;
  };
  calls((start, count, nax) => {
    // (a call over one axis: each offset from its start; over several: from the start of the lowest ones, the
    // element's place in them decomposed axis by axis)
    nx = nax;
    lin0 = 0;
    for (let d = 0; d < nax; d++) lin0 += start[d] * P[d];
    for (let o = 0; o <= nop; o++) {
      let b = o < nop ? ops[o].offset : 0;
      for (let d = nax === 1 ? 0 : nax; d < n; d++) b += start[d] * co[d].s[o];
      base[o] = b;
    }
    if (direct && nax === 1 && direct2(count)) return;
    const o0 = pos(nop, 0);
    if (!cplx) {
      if (kind === "sum1") od[o0] = R(sumArr(re0, count) + od[o0]);
      else if (kind === "b2") od[o0] = R(od[o0] + R(re(0, 0) * sumArr(re1, count)));
      else if (kind === "b4") od[o0] = R(od[o0] + R(re(1, 0) * sumArr(re0, count)));
      else if (kind === "b6") od[o0] = R(od[o0] + dotArr(re0, re1, count));
      else {
        let a = 0;
        for (let k = 0; k < count; k++) {
          let p = re(0, k);
          for (let o = 1; o < nop; o++) p = R(p * re(o, k));
          if (kind === "acc") a = R(a + p);
          else {
            const q = pos(nop, k);
            od[q] = R(p + od[q]);
          }
        }
        if (kind === "acc") od[o0] = R(a + od[o0]);
      }
      return;
    }
    if (kind === "sum1") {
      // (the complex contiguous reduction: four elements at a time, in pairs)
      const xr = re0, xi = (k: number) => im(0, k);
      let ar = 0, ai = 0, k = 0, c = count;
      for (; c > 4; c -= 4, k += 4) {
        ar = R(ar + R(R(xr(k) + xr(k + 1)) + R(xr(k + 2) + xr(k + 3))));
        ai = R(ai + R(R(xi(k) + xi(k + 1)) + R(xi(k + 2) + xi(k + 3))));
      }
      for (; c > 0; c--, k++) {
        ar = R(ar + xr(k));
        ai = R(ai + xi(k));
      }
      od[2 * o0] = R(od[2 * o0] + ar);
      od[2 * o0 + 1] = R(od[2 * o0 + 1] + ai);
      return;
    }
    let ar = 0, ai = 0;
    for (let k = 0; k < count; k++) {
      let r = re(0, k), i = im(0, k);
      for (let o = 1; o < nop; o++) {
        const yr = re(o, k), yi = im(o, k);
        const t = R(R(r * yr) - R(i * yi));
        i = R(R(r * yi) + R(i * yr));
        r = t;
      }
      if (kind === "acc") {
        ar = R(ar + r);
        ai = R(ai + i);
      } else {
        const q = pos(nop, k);
        od[2 * q] = R(r + od[2 * q]);
        od[2 * q + 1] = R(i + od[2 * q + 1]);
      }
    }
    if (kind === "acc") {
      od[2 * o0] = R(od[2 * o0] + ar);
      od[2 * o0 + 1] = R(od[2 * o0 + 1] + ai);
    }
  });
  return out;
}
// matmul with a 1-D operand drops the axis it added
function squeezeMatmul(out: NDArray, a: NDArray, b: NDArray, ct: DType): any {
  const rs = out.shape.slice(), st = out.strides.slice();
  if (a.ndim === 1) {
    rs.splice(rs.length - 2, 1);
    st.splice(st.length - 2, 1);
  }
  if (b.ndim === 1) {
    rs.splice(rs.length - 1, 1);
    st.splice(st.length - 1, 1);
  }
  // (the product's own array, not a view of the runtime's: NumPy's result owns its data; a dropped axis has length 1,
  // so the others keep their strides)
  const res = freshResult(new NDArray(out.dt, out.data, rs, out.isC() ? cStrides(rs) : st, out.offset));
  return res.ndim === 0 ? pyScalarOf(ct, res.data, res.offset) : res;
}

// ------------------------------------------------------------------ printing (NumPy's arrayprint)

export const printopts = Obj.table({
  precision: 8, threshold: 1000, edgeitems: 3, linewidth: 75, suppress: false, sign: "-",
  floatmode: "maxprec", nanstr: "nan", infstr: "inf",
  // formatter's functions by kind (bool, int, float, complex), resolved from
  // the formatter dict (lib/numpy set_printoptions); override_repr
  fmt: { b: null, i: null, f: null, c: null, U: null } as Record<string, any>,
  overrideRepr: null as any,
});

// Shortest round-trip digits of x: [digits, exponent] with x = 0.d1d2... * 10^exp
// (round-tripping through float32 while a float32 array is being printed).
let printingF32 = false;
function shortestDigits(x: number, f32 = printingF32): [string, number] {
  if (x === 0) return ["", 0];
  const s = f32 ? shortestF32(Math.abs(x)) : Math.abs(x).toExponential();
  const [m, e] = s.split("e");
  return [m.replace(".", "").replace(/0+$/, ""), Number(e) + 1];
}
// The digits NumPy prints for a float32 x >= 0, as toExponential writes
// them: Dragon4's unique mode (Ryan Juckett's, as NumPy's dragon4.c has
// it), digit by digit until the rest is within the rounding margins (the
// lower one half the upper at a power of two, the bounds inclusive for an
// even mantissa), the last digit rounded by the remainder, a tie to even
const dv32 = new DataView(new ArrayBuffer(4));
function shortestF32(x: number): string {
  if (x === 0) return "0e+0";
  dv32.setFloat32(0, x);
  const bits = dv32.getUint32(0), fe = (bits >>> 23) & 0xff, fm = bits & 0x7fffff;
  // (value = mantissa * 2^exponent; mbit the mantissa's highest bit)
  const normal = fe !== 0;
  const mant = normal ? (1 << 23) | fm : fm, exponent = normal ? fe - 150 : -149, mbit = normal ? 23 : 31 - Math.clz32(fm);
  const unequal = normal && fe !== 1 && fm === 0, isEven = mant % 2 === 0;
  const M = BigInt(mant);
  let value: bigint, scale: bigint, mlow: bigint;
  if (unequal) {
    if (exponent > 0) [value, scale, mlow] = [M << BigInt(exponent + 2), 4n, 1n << BigInt(exponent)];
    else [value, scale, mlow] = [M << 2n, 1n << BigInt(-exponent + 2), 1n];
  } else {
    if (exponent > 0) [value, scale, mlow] = [M << BigInt(exponent + 1), 2n, 1n << BigInt(exponent)];
    else [value, scale, mlow] = [M << 1n, 1n << BigInt(-exponent + 1), 1n];
  }
  const high = () => (unequal ? 2n * mlow : mlow);
  // (the first digit's exponent estimated, then corrected once)
  let dexp = Math.ceil((mbit + exponent) * 0.30102999566398119521373889472449 - 0.69);
  if (dexp > 0) scale *= 10n ** BigInt(dexp);
  else if (dexp < 0) {
    const p = 10n ** BigInt(-dexp);
    value *= p;
    mlow *= p;
  }
  if (value >= scale) dexp++;
  else {
    value *= 10n;
    mlow *= 10n;
  }
  let outExp = dexp - 1;
  const digits: number[] = [];
  let d = 0, lo = false, hi = false;
  for (;;) {
    d = Number(value / scale);
    value %= scale;
    const vh = value + high();
    lo = isEven ? value <= mlow : value < mlow;
    hi = isEven ? vh >= scale : vh > scale;
    if (lo || hi) break;
    digits.push(d);
    value *= 10n;
    mlow *= 10n;
  }
  let roundDown = lo;
  if (lo === hi) {
    const c = 2n * value - scale;
    roundDown = c < 0n || (c === 0n && (d & 1) === 0);
  }
  if (roundDown) digits.push(d);
  else if (d < 9) digits.push(d + 1);
  else {
    // (a carry through the 9s, or a new leading 1)
    let i = digits.length - 1;
    while (i >= 0 && digits[i] === 9) i--;
    if (i < 0) {
      digits.length = 0;
      digits.push(1);
      outExp++;
    } else {
      digits[i]++;
      digits.length = i + 1;
    }
  }
  const s = digits.join("");
  return `${s[0]}${s.length > 1 ? "." + s.slice(1) : ""}e${outExp < 0 ? "-" : "+"}${Math.abs(outExp)}`;
}
// The exact decimal digits of |x| (a double is a dyadic rational): [digits,
// exponent] as above, without trailing zeros.
const dv64 = new DataView(new ArrayBuffer(8));
function exactDigits(x: number): [string, number] {
  x = Math.abs(x);
  if (x === 0) return ["", 0];
  dv64.setFloat64(0, x);
  const hi = dv64.getUint32(0), lo = dv64.getUint32(4), be = (hi >>> 20) & 0x7ff;
  let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e2: number;
  if (be === 0) e2 = -1074;
  else { m |= 1n << 52n; e2 = be - 1075; }
  let s: string, exp: number;
  if (e2 >= 0) { s = (m << BigInt(e2)).toString(); exp = s.length; }
  else { s = (m * 5n ** BigInt(-e2)).toString(); exp = s.length + e2; }
  return [s.replace(/0+$/, ""), exp];
}
// digits (of an exact value) cut to their first n, rounding half to even,
// as NumPy's Dragon4 does: rounding down keeps the digits generated (zeros
// too: 1.04 to one place is 1.0), rounding up drops the 9s it carries
// through (1.96 is 2.), and may add a digit in front (exp + 1); 0 is ["", 0]
function roundDigits(digits: string, exp: number, n: number): [string, number] {
  if (n >= digits.length) return [digits, exp];
  if (n <= 0 && !(n === 0 && (digits[0] > "5" || (digits[0] === "5" && digits.length > 1)))) return ["", 0];
  const keep = digits.slice(0, n), rest = digits.slice(n);
  const up = rest[0] > "5" || (rest[0] === "5" && (rest.length > 1 || (keep.length > 0 && Number(keep[keep.length - 1]) % 2 === 1)));
  if (!up) return [keep, exp];
  let i = keep.length - 1;
  while (i >= 0 && keep[i] === "9") i--;
  if (i < 0) return ["1", exp + 1];
  return [keep.slice(0, i) + String(Number(keep[i]) + 1), exp];
}

export type Trim = "k" | "." | "0" | "-";
interface Dragon4 { precision: number | null; unique: boolean; trim: Trim; sign: boolean; padLeft?: number | null; padRight?: number | null; minDigits?: number | null; f32?: boolean }
// the digits of |x| per NumPy's unique/precision rules; n(exp) is the number of
// digits a precision allows, given the exponent
// (and whether a value that is not 0 rounded to 0: NumPy then prints the
// precision's zeros, 0.00, even in unique mode)
// In unique mode, min_digits makes Dragon4 go on past the shortest digits to
// its place, with the exact value's digits (0.3 to 20 places is
// 0.29999999999999998890, and a large number's integer digits are exact),
// and zeros once those run out.  nMin(exp): the digits min_digits asks for.
// Dragon4 never writes more than `room` digits (its output buffer).
function digitsOf(x: number, o: Dragon4, n: (exp: number) => number, nMin: (exp: number) => number, room: number): [string, number, boolean] {
  const e = exactDigits(x);
  const cut = (k: number, pad = false): [string, number, boolean] => {
    const r = roundDigits(e[0], e[1], k);
    return [pad && r[0].length < k ? r[0].padEnd(k, "0") : r[0], r[1], r[0] === "" && e[0] !== ""];
  };
  const most = (exp: number) => Math.min(o.precision === null ? Infinity : n(exp), room);
  if (o.unique) {
    const s = shortestDigits(x, !!o.f32);
    if (s[0].length > most(s[1])) return cut(most(e[1]));
    if (o.minDigits != null && s[0].length < Math.min(nMin(s[1]), room)) return cut(Math.min(nMin(e[1]), room), true);
    return [s[0], s[1], false];
  }
  return o.precision === null ? [e[0], e[1], false] : cut(most(e[1]));
}
function nonFinite(x: number, sign: boolean): string {
  return x !== x ? "nan" : x < 0 ? "-inf" : sign ? "+inf" : "inf";
}
const signOf = (x: number, sign: boolean) => (x < 0 || Object.is(x, -0) ? "-" : sign ? "+" : "");
// The digits Dragon4 outputs, as [digits, exp] with value 0.d1d2... * 10^exp:
// 0 is one digit 0 (at 10^0), and a value that rounds to 0 at a fraction
// precision p a 0 at 10^-p (NumPy then prints 0.00).
function dragonDigits(x: number, o: Dragon4, n: (exp: number) => number, nMin: (exp: number) => number, p: number, room: number): [string, number] {
  if (x === 0) return ["0", 1];
  const [d, e, toZero] = digitsOf(x, o, n, nMin, room);
  return toZero ? ["0", 1 - p] : [d, e];
}
// NumPy formats into a buffer of DRAGON4_BUFFER chars (with the NUL): the two
// formatters below follow dragon4.c's arithmetic on it, so a result that would
// not fit is refused or cut exactly where NumPy refuses or cuts it.
const DRAGON4_BUFFER = 16384;
const tooLarge = () => raise(T.RuntimeError, "Float formatting result too large");
// np.format_float_positional: NumPy's FormatPositional (dragon4.c)
export function dragon4Positional(x: number, o: Dragon4 & { fractional?: boolean }): string {
  if (!Number.isFinite(x)) return nonFinite(x, o.sign);
  const fractional = o.fractional !== false;
  const p = o.precision ?? 0;
  const minDigits = o.minDigits ?? -1, left = o.padLeft ?? -1, right = o.padRight ?? -1;
  const max = DRAGON4_BUFFER - 1;
  const buf: string[] = [];
  let pos = 0;
  const sign = signOf(x, o.sign);
  const hasSign = sign ? 1 : 0;
  if (sign) buf[pos++] = sign;
  const [digits, exp] = dragonDigits(x, o, (e) => (fractional ? e + p : p), (e) => (fractional ? e : 0) + (o.minDigits ?? 0), p, max - hasSign);
  let numDigits = digits.length, numWhole: number, numFrac = 0;
  if (exp > 0) {
    numWhole = exp;
    if (numDigits <= numWhole) {
      for (let i = 0; i < numDigits; i++) buf[pos++] = digits[i];
      const count = numWhole - numDigits;
      if (count > max - pos) tooLarge();
      for (let i = 0; i < count; i++) buf[pos++] = "0";
    } else {
      numFrac = Math.min(numDigits - numWhole, max - numWhole - 1 - pos);
      for (let i = 0; i < numWhole; i++) buf[pos++] = digits[i];
      buf[pos++] = ".";
      for (let i = 0; i < numFrac; i++) buf[pos++] = digits[numWhole + i];
    }
  } else {
    if (pos + 2 < max) {
      const zeros = Math.min(-exp, max - 2 - pos);
      const start = 2 + zeros;
      const nd = Math.min(numDigits, max - start - pos);
      for (let i = 0; i < zeros; i++) buf[pos + 2 + i] = "0";
      for (let i = 0; i < nd; i++) buf[pos + start + i] = digits[i];
      numFrac = nd + zeros;
    }
    if (pos + 1 < max) buf[pos + 1] = ".";
    if (pos < max) buf[pos] = "0";
    numWhole = 1;
    pos += 2 + numFrac;
  }
  if (o.trim !== "-" && numFrac === 0 && pos < max) buf[pos++] = ".";
  const add = o.unique ? minDigits : (o.precision ?? -1);
  const desired = fractional ? Math.max(add, 0) : add - numWhole;
  if (o.trim === "0") {
    if (numFrac === 0 && pos < max) { buf[pos++] = "0"; numFrac++; }
  } else if (o.trim === "k" && desired > numFrac && pos < max) {
    const count = desired - numFrac;
    if (count > max - pos) tooLarge();
    for (let i = 0; i < count; i++) buf[pos++] = "0";
    numFrac += count;
  }
  if (o.trim !== "k" && numFrac > 0) {
    while (buf[pos - 1] === "0") { pos--; numFrac--; }
    if (buf[pos - 1] === ".") {
      if (o.trim === "0") { buf[pos++] = "0"; numFrac++; }
      else if (o.trim === "-") pos--;
    }
  }
  if (right >= numFrac) {
    const count = right - numFrac;
    if (o.trim === "-" && numFrac === 0 && pos < max) buf[pos++] = " ";
    if (count > max - pos) tooLarge();
    for (let i = 0; i < count; i++) buf[pos++] = " ";
  }
  let out = buf.slice(0, pos).join("");
  if (left > numWhole + hasSign) {
    const shift = left - (numWhole + hasSign);
    if (pos > max - shift) tooLarge();
    out = " ".repeat(shift) + out;
  }
  return out;
}
// np.format_float_scientific: NumPy's FormatScientific (dragon4.c), with its
// buffer bookkeeping as it is (the zeros added for a precision are not counted
// against the room left, so a long result can end past the buffer's size)
export function dragon4Scientific(x: number, o: Dragon4 & { expDigits?: number | null }): string {
  if (!Number.isFinite(x)) return nonFinite(x, o.sign);
  const p = o.precision ?? 0;
  const left = o.padLeft ?? -1;
  const buf: string[] = [];
  let at = 0, room = DRAGON4_BUFFER;
  const sign = signOf(x, o.sign);
  const leftChars = 1 + (sign ? 1 : 0);
  for (let i = 0; i < left - leftChars && room > 1; i++) { buf[at++] = " "; room--; }
  if (sign && room > 1) { buf[at++] = sign; room--; }
  // Dragon4 gets min_digits + 1 as a C int: from 2**31 - 1 that wraps to a
  // negative, no minimum at all (the zeros are still added below)
  const dragon = o.minDigits != null && o.minDigits >= 2147483647 ? { ...o, minDigits: null } : o;
  const [digits, exp] = dragonDigits(x, dragon, () => p + 1, () => (o.minDigits ?? 0) + 1, p, room);
  const e = x === 0 ? 0 : exp - 1;
  for (let i = 0; i < digits.length; i++) buf[at + i] = digits[i];
  if (room > 1) { at++; room--; }
  let numFrac = digits.length - 1;
  if (numFrac > 0 && room > 1) {
    numFrac = Math.min(numFrac, room - 2);
    for (let i = numFrac; i > 0; i--) buf[at + i] = buf[at + i - 1];
    buf[at] = ".";
    at += 1 + numFrac;
    room -= 1 + numFrac;
  }
  if (o.trim !== "-" && numFrac === 0 && room > 1) { buf[at++] = "."; room--; }
  const add = Math.max(o.unique ? (o.minDigits ?? -1) : p, 0);
  if (o.trim === "0") {
    if (numFrac === 0 && room > 1) { buf[at++] = "0"; room--; numFrac++; }
  } else if (o.trim === "k" && add > numFrac) {
    const zeros = Math.min(add - numFrac, room - 1);
    for (let i = 0; i < zeros; i++) buf[at++] = "0";
    numFrac += zeros;
  }
  if (o.trim !== "k" && numFrac > 0) {
    at--;
    while (buf[at] === "0") { at--; room++; numFrac--; }
    if (o.trim === "0" && buf[at] === ".") { buf[++at] = "0"; room--; numFrac++; }
    at++;
  }
  if (room > 1) {
    let ed = o.expDigits ?? -1;
    if (ed > 5) ed = 5;
    if (ed < 0) ed = 2;
    // at least ed digits, without leading zeros past them (exponent 0 with
    // exp_digits=0 has no digits at all)
    const digs = e === 0 ? "0".repeat(ed) : String(Math.abs(e)).padStart(ed, "0");
    const text = ("e" + (e < 0 ? "-" : "+") + digs).slice(0, room - 1);
    for (const c of text) buf[at++] = c;
  }
  return buf.slice(0, at).join("");
}
// (the array printer's former helpers, on Dragon4)
function positional(x: number, precision: number, trimZeros: boolean, minDigits = 0): string {
  return dragon4Positional(x, { precision, unique: true, trim: trimZeros ? "." : "k", sign: false, minDigits });
}

type Fmt = (x: number) => string;
// (a loop, not Math.max(...ns): an array printed in full has more elements than a JS call takes arguments)
function largestOf(ns: number[]): number {
  let m = -Infinity;
  for (const n of ns) if (n > m) m = n;
  return m;
}
// NumPy's FloatingFormat (numpy/_core/arrayprint.py, legacy=False): one
// format for the values shown, by floatmode, suppress and sign.  signMode
// is the sign option ("-", "+" or " "); the imaginary parts use "+".
function floatFormatter(vals: number[], signMode = printopts.sign as string): Fmt {
  const finite = vals.filter((v) => Number.isFinite(v));
  const abs = finite.map(Math.abs).filter((v) => v !== 0);
  const floatmode = printopts.floatmode as string;
  let precision: number | null = floatmode === "unique" ? null : printopts.precision;
  // NumPy hands the precision to Dragon4 as a C int (lib/numpy passes 2**31
  // or 2**63 for any precision that large)
  if (precision !== null && finite.length && precision > 2147483647) {
    raise(T.OverflowError, `Python int too large to convert to C ${precision >= 2 ** 63 ? "long" : "int"}`);
  }
  let expFormat = false;
  if (abs.length) {
    const mx = largestOf(abs), mn = -largestOf(abs.map((v) => -v));
    // (scientific from 10**min(8, finfo(dtype).precision) up: 1e6 for
    // float32 and complex64, 1e8 for float64, as NumPy 2's fillFormat)
    const cutoff = printingF32 ? 1e6 : 1e8;
    if (mx >= cutoff || (!printopts.suppress && (mn < 0.0001 || mx / mn > 1000))) expFormat = true;
  }
  const plus = signMode === "+";
  const f32 = printingF32;
  let padLeft = 0, padRight = 0, expSize = -1, trim: Trim = ".", unique = true, minDigits: number | null = 0;
  if (finite.length === 0) {
    trim = "."; unique = true; minDigits = null;
  } else if (expFormat) {
    const fixed = floatmode === "fixed";
    const strs = finite.map((v) => dragon4Scientific(v, { precision, unique: !fixed, trim: fixed ? "k" : ".", sign: plus, f32 }));
    const parts = strs.map((s) => s.split("e"));
    const ints = parts.map((p) => p[0].split(".")[0]);
    const fracs = parts.map((p) => p[0].split(".")[1] ?? "");
    expSize = largestOf(parts.map((p) => p[1].length)) - 1;
    trim = "k";
    precision = largestOf(fracs.map((f) => f.length));
    minDigits = precision;
    unique = !fixed;
    padLeft = largestOf(ints.map((s) => s.length));
    padRight = expSize + 2 + precision;
  } else {
    const fixed = floatmode === "fixed";
    const strs = finite.map((v) => dragon4Positional(v, { precision, unique: !fixed, trim: fixed ? "k" : ".", sign: plus, f32 }));
    padLeft = largestOf(strs.map((s) => s.split(".")[0].length));
    padRight = largestOf(strs.map((s) => s.split(".")[1]?.length ?? 0));
    unique = !fixed;
    if (fixed || floatmode === "maxprec_equal") {
      precision = minDigits = padRight;
      trim = "k";
    } else {
      trim = ".";
      minDigits = 0;
    }
  }
  // sign " ": room for a sign that is not there
  if (signMode === " " && !finite.some((v) => v < 0 || Object.is(v, -0))) padLeft += 1;
  const nanstr = String(printopts.nanstr), infstr = String(printopts.infstr);
  if (finite.length !== vals.length) {
    const neginf = signMode !== "-" || vals.some((v) => v === -Infinity) ? 1 : 0;
    const offset = padRight + 1;
    padLeft = Math.max(padLeft, nanstr.length - offset, infstr.length + neginf - offset);
  }
  const width = padLeft + padRight + 1;
  const o = { precision, unique, trim, sign: plus, padLeft, minDigits, f32 };
  return (x) => {
    // fitted to no finite values, NumPy's FloatingFormat has min_digits None,
    // which Dragon4 refuses for a finite one (edgeitems <= 0 can show one)
    if (finite.length === 0 && Number.isFinite(x)) raise(T.TypeError, "'NoneType' object cannot be interpreted as an integer");
    if (!Number.isFinite(x)) {
      const s = x !== x ? (plus ? "+" : "") + nanstr : (x < 0 ? "-" : plus ? "+" : "") + infstr;
      return s.padStart(width);
    }
    if (expFormat) return dragon4Scientific(x, { ...o, expDigits: expSize });
    return dragon4Positional(x, { ...o, padRight });
  };
}

// NumPy's IntegerFormat, with the sign option
function intFormatter(strs: string[], signMode: string): (s: string) => string {
  if (!strs.length) return (s) => (signMode !== "-" && !s.startsWith("-") ? (signMode === "+" ? "+" : " ") + s : s);
  const neg = strs.some((s) => s.startsWith("-"));
  const mode = signMode === " " && neg ? "-" : signMode;
  const nums = strs.map((s) => BigInt(s));
  let max = nums[0], min = nums[0];
  for (const v of nums) { if (v > max) max = v; if (v < min) min = v; }
  let w = String(max).length;
  if (max >= 0n && (mode === "+" || mode === " ")) w += 1;
  w = Math.max(w, String(min).length);
  return (s) => (mode !== "-" && !s.startsWith("-") ? (mode === "+" ? "+" : " ") + s : s).padStart(w);
}

// The formatter for an array's elements, by their positions in a.data: its
// widths come from the elements at `positions`.
function elementFormatter(a: NDArray, positions: number[]): (p: number) => string {
  if ((a as unknown) instanceof ObjArray) {
    // (each element's repr, unpadded, as NumPy's; a formatter for 'object' is called with the element)
    const f = printopts.fmt.O;
    return f ? (p) => F.str(Obj.callObj(f, [a.data[p]])) : (p) => objElemRepr(a.data[p]);
  }
  if ((a as unknown) instanceof StrArray) {
    // (each element's repr, unpadded, as NumPy's; a formatter is called with the np.str_)
    const f = printopts.fmt.U;
    return f ? (p) => F.str(Obj.callObj(f, [strScalarOf(a.data[p])])) : (p) => F.repr(a.data[p]);
  }
  const dt = a.dt;
  // a formatter function for the kind: called with each element (as a NumPy scalar)
  const user = printopts.fmt[dt.cplx ? "c" : dt.kind === "b" ? "b" : dt.isInt ? "i" : "f"];
  if (user) return (p) => F.str(Obj.callObj(user, [pyScalarOf(dt, a.data, p)]));
  if (dt.kind === "b") {
    const w = a.ndim === 0 ? 0 : 5; // NumPy's BoolFormat: " True" in arrays
    return (p) => (a.data[p] ? "True" : "False").padStart(w);
  }
  if (dt.isInt) {
    const str = (p: number) => {
      const v = a.data[p] as number;
      return String(Number.isSafeInteger(v) ? v : BigInt(v));
    };
    const f = intFormatter(positions.map(str), printopts.sign as string);
    return (p) => f(str(p));
  }
  if (dt.cplx) {
    const rf = floatFormatter(positions.map((p) => a.data[2 * p] as number));
    const imf = floatFormatter(positions.map((p) => a.data[2 * p + 1] as number), "+");
    return (p) => {
      const r = rf(a.data[2 * p] as number);
      const im = imf(a.data[2 * p + 1] as number);
      const sp = im.trimEnd().length;
      return r + im.slice(0, sp) + "j" + " ".repeat(im.length - sp);
    };
  }
  const f = floatFormatter(positions.map((p) => a.data[p] as number));
  return (p) => f(a.data[p] as number);
}

// The indices of range(n)[start:stop], with Python's slice rules
function sliceRange(n: number, start: number, stop: number): number[] {
  const at = (i: number) => (i < 0 ? Math.max(n + i, 0) : Math.min(i, n));
  const out: number[] = [];
  for (let i = at(start); i < at(stop); i++) out.push(i);
  return out;
}

// The text of an array's elements: a port of NumPy's _formatArray and
// _extendLine (numpy/_core/arrayprint.py, legacy=False).  `prefix` is what
// precedes the "[" ("array(" for repr), `suffix` what follows it.
export function arrayText(a: NDArray, sep: string, prefix: string, suffix = ""): string {
  printingF32 = a.dt.name === "float32" || a.dt.name === "complex64";
  try {
    return arrayText1(a, sep, prefix, suffix);
  } finally {
    printingF32 = false;
  }
}
function arrayText1(a: NDArray, sep: string, prefix: string, suffix: string): string {
  const summarize = a.size > printopts.threshold;
  const edge = printopts.edgeitems;
  // the elements the formatter is fitted to: NumPy's _leading_trailing,
  // a[:edge] and a[-edge:] along each axis (with edgeitems <= 0 these are
  // slices of most or all of it)
  const fitted: number[] = [];
  const fit = (d: number, off: number) => {
    const n = a.shape[d];
    const idx = summarize && n > 2 * edge ? [...sliceRange(n, 0, edge), ...sliceRange(n, -edge, n)] : sliceRange(n, 0, n);
    for (const i of idx) {
      if (d === a.ndim - 1) fitted.push(off + i * a.strides[d]);
      else fit(d + 1, off + i * a.strides[d]);
    }
  };
  // the elements shown, in the order rec shows them (NumPy's _formatArray):
  // the leading ones, the trailing ones and always the last
  const shown: number[] = [];
  const showIdx = (n: number) => {
    const sum = summarize && 2 * edge < n;
    const idx: number[] = [];
    for (let i = 0; i < (sum ? edge : 0); i++) idx.push(i);
    for (let i = sum ? edge : n; i > 1; i--) idx.push(n - i);
    idx.push(n - 1);
    return idx;
  };
  const show = (d: number, off: number) => {
    for (const i of showIdx(a.shape[d])) {
      if (d === a.ndim - 1) shown.push(off + i * a.strides[d]);
      else show(d + 1, off + i * a.strides[d]);
    }
  };
  if (a.ndim === 0) fitted.push(a.offset);
  else fit(0, a.offset);
  const fmtAt = elementFormatter(a, fitted);
  if (a.ndim === 0) return fmtAt(a.offset);
  show(0, a.offset);
  const fmt = (i: number) => fmtAt(shown[i]);
  let pos = 0;
  const lineWidth = printopts.linewidth - suffix.length;
  const nextLinePrefix = " " + " ".repeat(prefix.length);
  const rstrip = (s: string) => Ty.stripChars(s, null, false, true);
  const extend = (st: { s: string; line: string }, word: string, width: number, hanging: string) => {
    // (a word of several lines, an object element's repr such as an array's: _extendLine_pretty, each further
    // line indented to where its first began, and the last padded to the widest)
    const words = splitLines(word);
    if (words.length > 1) {
      // (a loop, not Math.max(...): a repr of very many lines would overflow the argument stack)
      let widest = 0;
      for (const w of words) if (w.length > widest) widest = w.length;
      let indent: string;
      if (st.line.length + widest > width && st.line.length > hanging.length) {
        st.s += rstrip(st.line) + "\n";
        st.line = hanging + words[0];
        indent = hanging;
      } else {
        indent = " ".repeat(st.line.length);
        st.line += words[0];
      }
      for (const w of words.slice(1)) {
        st.s += rstrip(st.line) + "\n";
        st.line = indent + w;
      }
      st.line += " ".repeat(widest - words[words.length - 1].length);
      return;
    }
    let wrap = st.line.length + word.length > width;
    if (st.line.length <= hanging.length) wrap = false; // wrapping would not help
    if (wrap) {
      st.s += rstrip(st.line) + "\n";
      st.line = hanging;
    }
    st.line += word;
  };
  const rec = (d: number, hanging: string, currWidth: number): string => {
    const axesLeft = a.ndim - d;
    const nextHanging = hanging + " ";
    const nextWidth = currWidth - 1;
    const n = a.shape[d];
    const showSummary = summarize && 2 * edge < n;
    const leading = showSummary ? edge : 0;
    const trailing = showSummary ? edge : n;
    let s = "";
    if (axesLeft === 1) {
      const elemWidth = currWidth - Math.max(rstrip(sep).length, 1);
      const st = { s: "", line: hanging };
      for (let i = 0; i < leading; i++) {
        extend(st, fmt(pos++), elemWidth, hanging);
        st.line += sep;
      }
      if (showSummary) {
        extend(st, "...", elemWidth, hanging);
        st.line += sep;
      }
      for (let i = trailing; i > 1; i--) {
        extend(st, fmt(pos++), elemWidth, hanging);
        st.line += sep;
      }
      extend(st, fmt(pos++), elemWidth, hanging);
      s = st.s + st.line;
    } else {
      const lineSep = rstrip(sep) + "\n".repeat(axesLeft - 1);
      for (let i = 0; i < leading; i++) s += hanging + rec(d + 1, nextHanging, nextWidth) + lineSep;
      if (showSummary) s += hanging + "..." + lineSep;
      for (let i = trailing; i > 1; i--) s += hanging + rec(d + 1, nextHanging, nextWidth) + lineSep;
      s += hanging + rec(d + 1, nextHanging, nextWidth);
    }
    return "[" + s.slice(hanging.length) + "]";
  };
  return rec(0, nextLinePrefix, lineWidth);
}

// (Python's str.splitlines: every line boundary it knows, a final one ending the last line, not starting another)
function splitLines(s: string): string[] {
  const out = s.split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (out.length > 1 && out[out.length - 1] === "") out.pop();
  return out;
}
// (a dtype as repr shows it: a string one quoted, dtype='<U3')
const dtypeText = (dt: any): string => dt.order === ">" ? `'${dtypeCode(dt)}'` : (dt instanceof StrDType ? `'${dt.str}'` : dt.name);
export function arrayRepr(a: NDArray, override = true): string {
  // np.set_printoptions(override_repr=f): repr(array) is f(array)
  if (override && printopts.overrideRepr) {
    const r = Obj.callObj(printopts.overrideRepr, [a]);
    if (typeof r !== "string") raise(T.TypeError, `__repr__ returned non-string (type ${Obj.typeName(r)})`);
    return r;
  }
  const skipDtype = a.dt === D.float64 || a.dt === D.int64 || a.dt === D.bool || a.dt === D.complex128;
  if (a.size === 0) {
    const sh = a.ndim === 1 ? "" : `shape=${shapeStr(a.shape).replace(/,/g, ", ").replace(", )", ",)")}, `;
    return `array([], ${sh}dtype=${dtypeText(a.dt)})`;
  }
  const arrStr = "array(" + arrayText(a, ", ", "array(", ")") + ")";
  // NumPy 2.2: a summarized array also shows its shape
  const extras: string[] = [];
  if (a.size > printopts.threshold) extras.push(`shape=${shapeStr(a.shape).replace(/,(?=\d)/g, ", ")}`);
  if (!skipDtype) extras.push(`dtype=${dtypeText(a.dt)}`);
  if (!extras.length) return arrStr;
  const extraStr = extras.join(", ") + ")";
  const lastLine = arrStr.length - (arrStr.lastIndexOf("\n") + 1);
  const spacer = lastLine + extraStr.length + 1 > printopts.linewidth ? "\n" + " ".repeat(6) : " ";
  return arrStr.slice(0, -1) + "," + spacer + extraStr;
}
export function arrayStr(a: NDArray): string {
  if (a.size === 0) return "[]";
  // a 0-d array prints as its element does
  if (a.ndim === 0) return (a as unknown) instanceof StrArray ? a.data[a.offset] : (a as unknown) instanceof ObjArray ? F.str(a.data[a.offset]) : F.str(pyScalarOf(a.dt, a.data, a.offset));
  return arrayText(a, " ", "");
}

// ------------------------------------------------------------------ sorting

// argsort of a 1-D integer array of moderate size and range: pack value and
// index into one double (v * 2^21 + i) and use the native numeric sort; stable.
function argsortInts(a: NDArray): NDArray | null {
  const n = a.size;
  if (a.ndim !== 1 || !a.dt.isInt && a.dt.kind !== "b" || n >= 1 << 21) return null;
  admitWork(16 * n, "argsort");
  const keys = new Float64Array(n), d = a.data, st = a.strides[0];
  for (let i = 0, p = a.offset; i < n; i++, p += st) {
    const v = d[p];
    if (v < -(2 ** 31) || v >= 2 ** 31) return null;
    keys[i] = v * 2097152 + i;
  }
  keys.sort();
  const out = empty([n], D.int64);
  for (let i = 0; i < n; i++) {
    const k = keys[i];
    out.data[i] = k - Math.floor(k / 2097152) * 2097152;
  }
  return out;
}

// NumPy 2.5.1's x86 default float argsort uses a bitonic network for
// short rows. Even with strict comparisons, nonadjacent swaps can reorder
// ties (which changes the simplex in scipy.optimize). Merge sorted halves
// by comparing mirror pairs, then halve the stride down to adjacent pairs.
// Missing lanes in the last block act as padding above every real key.
function bitonicArgsort(vals: Float64Array, idx: number[]) {
  const n = idx.length;
  for (let half = 1; half < n; half *= 2) {
    for (let step = half; step; step >>= 1) {
      const mask = step === half ? 2 * half - 1 : step;
      for (let i = 0; i < n; i++) {
        const j = i ^ mask;
        if (i < j && j < n && vals[idx[i]] > vals[idx[j]]) {
          const t = idx[i];
          idx[i] = idx[j];
          idx[j] = t;
        }
      }
    }
  }
}

// unique without indices or an inverse sorts values, not keys paired with
// indices. NumPy 2.5.1 (X86_V3) uses four doubles or eight floats per vector.
// Model its two-, four- and eight-vector networks here: within one vector
// argsort already gives the same order. Larger networks and rows with NaNs
// take the existing fallback. Only the sign of a tied zero can differ.
function uniqueFloatSort(a: NDArray): NDArray | null {
  if (!(a instanceof NDArray) || a.ndim !== 1 || a.dt.kind !== "f") return null;
  const n = a.size, width = 32 / a.dt.itemsize;
  if (n <= width || n > 8 * width) return null;
  const size = 2 ** Math.ceil(Math.log2(n));
  admitWork(8 * size + a.dt.itemsize * n, "unique");
  const v = new Array<number>(size).fill(Infinity);
  for (let i = 0; i < n; i++) {
    v[i] = a.data[a.offset + i * a.strides[0]];
    if (Number.isNaN(v[i])) return null;
  }
  // Across vectors both min and max take the second lane on equality.
  // In a merge the second vector's groups of lanes are read backwards.
  function pair(lo: number, hi: number, mask = 0) {
    for (let k = 0; k < width; k++) {
      const j = k ^ mask;
      if (k < j) [v[hi + k], v[hi + j]] = [v[hi + j], v[hi + k]];
      const x = v[lo + k], y = v[hi + k];
      v[lo + k] = x < y ? x : y;
      v[hi + k] = x > y ? x : y;
    }
  }
  // Sort each column before merging adjacent groups within each vector.
  const rows = size / width;
  function column(i: number, j: number) { pair(i * width, j * width); }
  for (const gap of [2, 4, 1]) {
    if (gap < rows) for (let i = 0; i < rows; i++) if (!(i & gap)) column(i, i + gap);
  }
  if (rows === 8) {
    column(2, 4); column(3, 5); column(1, 4); column(3, 6);
  }
  for (let i = 1; i + 1 < rows; i += 2) column(i, i + 1);
  for (let half = 1; half < width; half *= 2) {
    const mask = 2 * half - 1;
    for (let step = size / 2; step >= width; step /= 2) {
      for (let i = 0; i < size; i += width) {
        const j = i ^ (2 * step - width);
        if (i < j) pair(i, j, mask);
      }
    }
    for (let step = half; step; step >>= 1) {
      for (let i = 0; i < size; i++) {
        const j = i ^ (step === half ? mask : step);
        if (i < j && v[i] > v[j]) [v[i], v[j]] = [v[j], v[i]];
      }
    }
  }
  const out = empty([n], a.dt);
  for (let i = 0; i < n; i++) out.data[i] = v[i];
  return out;
}

// A row sorted with -0 before 0 given its zeros in the order the unsorted row (data, from o) has them: a stable sort's.
function stableZeros(data: any, o: number, n: number): (row: any, base: number) => void {
  return (row, base) => {
    // (the sorted row's first element that isn't below 0, a NaN counting as above it)
    let lo = 0, hi = n;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (row[mid] < 0) lo = mid + 1;
      else hi = mid;
    }
    // (no -0, or nothing but that: any order is the stable one)
    if (lo === n || !Object.is(row[lo], -0)) return;
    for (let i = 0, k = lo; i < n; i++) if (data[o + base + i] === 0) row[k++] = data[o + base + i];
  };
}

function sortAxis(a: NDArray, axis: number, arg: boolean, stable = false): NDArray {
  // (every path's outputs and scratch, at most: two copies of a (contiguous,
  // and the result moved back), the output (int64 for argsort), and per
  // element float64 values, an index and WebAssembly's sort buffers: 40
  // bytes; a uint8 array's argsort needs 2 * 1 + 8 + 40 = 50 bytes an
  // element; LIMIT-PR55-3)
  admitWork(a.size * (2 * a.dt.itemsize + (arg ? 8 : a.dt.itemsize) + 40), arg ? "argsort" : "sort");
  // 256 is the reference's crossover to partitioning. Rows with NaNs
  // bypass the network and need the NaN-last comparison below.
  const network = arg && !stable && a.dt.kind === "f" && a.shape[axis] <= 256;
  if (!network && arg && a.ndim === 1 && !a.dt.cplx && a.size >= 64) {
    // the WebAssembly radix sort (stable, as the comparison sort below)
    const c = ascontig(a);
    const vals = Float64Array.from(c.data.subarray(c.offset, c.offset + a.size) as any);
    const out = empty([a.size], D.int64);
    if (wasmArgsort(vals, out.data as Float64Array, 0)) return out;
  }
  if (arg && a.ndim === 1) {
    const r = argsortInts(a);
    if (r) return r;
  }
  if (!arg && !a.dt.cplx) {
    // the typed array's own numeric sort (NaN last, as NumPy) on each row
    const t = ascontig(moveAxisToEnd(a, axis));
    const out = copy(t);
    const n = t.shape[t.ndim - 1];
    const f64 = out.data instanceof Float64Array;
    // (these sorts put -0 before 0; a stable one keeps the two, which are equal, as they come)
    const zeros = stable && a.dt.kind === "f" ? stableZeros(t.data, t.offset, n) : null;
    if (n > 1) for (let base = 0; base < out.size; base += n) {
      const row = out.data.subarray(base, base + n);
      if (!(f64 && wasmSort(row as Float64Array))) row.sort();
      zeros?.(row, base);
    }
    const order = a.shape.map((_, i) => i).filter((i) => i !== axis);
    const inv = new Array(a.ndim);
    [...order, axis].forEach((src, dst) => (inv[src] = dst));
    return ascontig(transpose(out, inv));
  }
  const t = moveAxisToEnd(a, axis);
  const n = t.shape[t.ndim - 1], st = t.strides[t.ndim - 1];
  const out = empty(arg ? t.shape : t.shape, arg ? D.int64 : a.dt);
  if (a.dt.cplx) {
    // NumPy's complex order: by real part, then imaginary part, with nan
    // placed last: R + Rj < R + nanj < nan + Rj < nan + nanj (stable)
    const re = new Float64Array(n), im = new Float64Array(n);
    const ix = new Array(n);
    const ccmp = (i: number, j: number) => {
      const ri = re[i] !== re[i], rj = re[j] !== re[j], ii = im[i] !== im[i], ij = im[j] !== im[j];
      if (ri !== rj) return ri ? 1 : -1;
      if (ii !== ij) return ii ? 1 : -1;
      if (!ri && re[i] !== re[j]) return re[i] < re[j] ? -1 : 1;
      if (!ii && im[i] !== im[j]) return im[i] < im[j] ? -1 : 1;
      return i - j;
    };
    // (the elements stored by their bits, a signaling NaN's too)
    const [sd, words] = rawWords(a.dt, t.data), od = arg ? null : rawWords(a.dt, out.data)[0], w = 2 * words;
    loop1(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, (base, k) => {
      for (let i = 0; i < n; i++) {
        re[i] = t.data[2 * (base + i * st)];
        im[i] = t.data[2 * (base + i * st) + 1];
        ix[i] = i;
      }
      ix.sort(ccmp);
      for (let i = 0; i < n; i++) {
        if (arg) out.data[k * n + i] = ix[i];
        else for (let c = 0, p = w * (k * n + i), q = w * (base + ix[i] * st); c < w; c++) od[p + c] = sd[q + c];
      }
    });
    const order = a.shape.map((_, i) => i).filter((i) => i !== axis);
    const inv = new Array(a.ndim);
    [...order, axis].forEach((src, dst) => (inv[src] = dst));
    return ascontig(transpose(out, inv));
  }
  const vals = new Float64Array(n);
  const idx = new Array(n);
  const cmp = (i: number, j: number) => {
    const x = vals[i], y = vals[j];
    if (x !== x) return y !== y ? i - j : 1;
    if (y !== y) return -1;
    return x < y ? -1 : x > y ? 1 : i - j;
  };
  loop1(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, (base, k) => {
    for (let i = 0; i < n; i++) {
      vals[i] = t.data[base + i * st];
      idx[i] = i;
    }
    if (network && !vals.includes(NaN)) bitonicArgsort(vals, idx);
    else idx.sort(cmp);
    for (let i = 0; i < n; i++) out.data[k * n + i] = arg ? idx[i] : vals[idx[i]];
  });
  // move the axis back
  const back = a.shape.map((_, i) => i);
  const order = back.filter((i) => i !== axis);
  const inv = new Array(a.ndim);
  [...order, axis].forEach((src, dst) => (inv[src] = dst));
  return ascontig(transpose(out, inv));
}

// ------------------------------------------------------------------ string arrays
// NumPy's unicode string arrays, dtype '<Un' (n code points an element, 4n
// bytes): made, cast to and from numbers, reshaped and indexed, compared,
// sorted, made unique, chosen between (where) and printed as NumPy's. A
// string array is a StrArray and its dtype a StrDType, deliberately neither
// an NDArray nor a DType: every numeric path tests `instanceof NDArray` (or
// takes a DType from toDtype), so none of them ever sees a string array. One
// given to any other operation is refused there (fromPy, toDtype), and a
// numeric array never pays for strings: the string operations are tested for
// only where an operation begins, never in a loop.
export class StrDType {
  kind = "U";
  char = "U";
  cplx = false;
  isInt = false;
  rank = -1;
  // (a numeric allocation of a string dtype is refused, never made)
  ctor = function () {
    strRefuse();
  };
  constructor(public n: number) {}
  get itemsize() {
    return 4 * this.n;
  }
  get name() {
    return this.n ? `str${32 * this.n}` : "str";
  }
  get str() {
    return `<U${this.n}`;
  }
}
export class StrArray {
  ro = false;
  fixedRO = false;
  bufBase: any = null;
  unaligned = false;
  constructor(
    public dt: StrDType,
    public data: string[],
    public shape: number[],
    public strides: number[],
    public offset = 0,
    public base: StrArray | null = null,
  ) {
    if (shape.length > MAX_DIMS) tooManyDims(shape.length);
  }
}
export interface StrArray {
  readonly size: number;
  readonly ndim: number;
  isC(): boolean;
}
for (const k of ["size", "ndim", "isC"]) Object.defineProperty(StrArray.prototype, k, Object.getOwnPropertyDescriptor(NDArray.prototype, k)!);

export function strRefuse(): never {
  return raise(T.NotImplementedError, "this operation on string arrays is not supported by sagebrush's numpy yet (string arrays have creation, astype, shape and indexing, comparisons, sort, unique, where, isin and printing)");
}
// (a string array where a generic helper reads only its shape, strides and
// offset; and such a helper's view back as a string array)
const N = (a: StrArray): NDArray => a as unknown as NDArray;
function strView(v: NDArray, dt = v.dt as unknown as StrDType): StrArray {
  const s = new StrArray(dt, v.data, v.shape, v.strides, v.offset, v.base as unknown as StrArray | null);
  s.ro = v.ro;
  if (warnOnWrite.has(v)) warnOnWrite.add(s);
  return s;
}
// Only the unsized descriptor is shared. The identity of a supplied
// descriptor determines whether asarray returns its operand or a view.
const UNSIZED_STR = new StrDType(0);
function strDtype(n: number): StrDType {
  if (n < 0) raise(T.ValueError, `Strings cannot have a negative size but a size of ${n} was given`);
  if (n >= 2 ** 29) raise(T.TypeError, "Strings too large to store inside array.");
  return n ? new StrDType(n) : UNSIZED_STR;
}
// NumPy's scalar type for an element (np.str_, registered by lib/numpy)
let strScalar: any = null;
// (np.generic, np.float16 (refused) and the abstract scalar types with NumPy's TypeError for each: lib/numpy's,
// registered)
let genericType: any = null;
let float16Type: any = null;
const abstractScalars = new Map<any, string>();
const strScalarOf = (s: string): any => (strScalar === null ? s : Obj.callObj(strScalar, [s]));
// a Python str, or an instance of a str subclass (np.str_)
const strLike = (x: any): boolean => typeof x === "string" || (x instanceof Obj.PrimBox && typeof x.$v === "string");
// (a string's text as NumPy's string setitem takes it, PyObject_Str of it: a str's or an exact np.str_'s own (its
// trailing NULs dropped where it is stored), a subclass's own __str__ called; its length, the dtype's, stays the
// str's: np.asarray(T('a\0')) is '<U2' of str(T('a\0')))
const strText = (x: any): string => {
  if (typeof x === "string") return x;
  const t = Obj.typeOf(x);
  return t === T.str || t === strScalar ? x.$v : F.str(x);
};
// The string dtype a dtype argument names, or null: 'U', 'U3', '<U3' (' ' or
// '=' or '|' for '<'), 'str', str, np.str_, or a StrDType ('>U3', big-endian,
// is not one: toDtype refuses it)
function strSpec(x: any): StrDType | null {
  if (x === null || x === undefined || x instanceof DType) return null;
  if (x instanceof StrDType) return x;
  if (x === T.str || (strScalar !== null && x === strScalar)) return strDtype(0);
  // (a subclass of NumPy's scalar types whose dtype is np.str_'s (class C(np.str_), never class C(Mixin, np.str_)),
  // as NumPy's)
  if (typeof x !== "string") {
    if (!isScalarClass(x)) return null;
    const s = scalarClassSpec(x);
    return s instanceof StrDType ? s : null;
  }
  if (x === "str" || x === "str_" || x === "unicode") return strDtype(0);
  const m = /^[<=|]?U(?:[ \t-\r]*([+-]?\d+))?$/.exec(x);
  if (m === null) return null;
  const n = m[1] ? Number(m[1]) : 0;
  // Explicit widths have distinct descriptors. Requesting an equal but
  // distinct descriptor gives a view rather than the input array itself.
  return n >= 0 && n < 2 ** 29 ? new StrDType(n) : null;
}

// Code points, as NumPy counts and orders them (a JS string's length and
// order are UTF-16's: an astral character is two units, and sorts below
// U+E000..U+FFFF there)
function cpLen(s: string): number {
  let n = s.length;
  for (let i = 0; i + 1 < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c < 0xdc00) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d < 0xe000) {
        n--;
        i++;
      }
    }
  }
  return n;
}
function cpCut(s: string, n: number): string {
  if (s.length <= n) return s;
  let i = 0;
  for (let k = 0; k < n && i < s.length; k++) {
    const c = s.charCodeAt(i);
    i += c >= 0xd800 && c < 0xdc00 && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) < 0xe000 ? 2 : 1;
  }
  return s.slice(0, i);
}
// (an element as stored: at most n code points, trailing NULs dropped, as
// NumPy's fixed-width storage reads back)
const strStore = (s: string, n: number): string => stripNuls(cpCut(s, n));
// (trailing NULs dropped by a scan from the end: linear, where a /\0+$/
// regex backtracks quadratically over NULs that a non-NUL follows)
function stripNuls(s: string): string {
  let e = s.length;
  while (e > 0 && s.charCodeAt(e - 1) === 0) e--;
  return e === s.length ? s : s.slice(0, e);
}
// (the code points where the strings first differ: a valid pair is one
// code point, a lone surrogate itself; from one unit earlier when the common
// prefix ends in a high surrogate that a low one after it makes a pair in
// either string)
const isHigh = (u: number) => u >= 0xd800 && u < 0xdc00, isLow = (u: number) => u >= 0xdc00 && u < 0xe000;
function cpCompare(a: string, b: string): number {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i === n) return a.length < b.length ? -1 : 1;
  if (i > 0 && isHigh(a.charCodeAt(i - 1)) && (isLow(a.charCodeAt(i)) || isLow(b.charCodeAt(i)))) i--;
  return a.codePointAt(i)! < b.codePointAt(i)! ? -1 : 1;
}

// The length of the strings NumPy makes from a dtype's values (astype(str))
function defaultLen(dt: DType): number {
  if (dt.kind === "b") return 5;
  if (dt.kind === "f") return 32;
  if (dt.cplx) return 64;
  return (dt.kind === "u" ? { 1: 3, 2: 5, 4: 10, 8: 20 } : { 1: 4, 2: 6, 4: 11, 8: 21 } as Record<number, number>)[dt.itemsize];
}
// A float32's repr and str, as NumPy's: its shortest digits, positional
// when 1e-4 <= |x| < 1e6 (float32's six decimal digits) or zero, else
// scientific with a two-digit exponent: 3.8923753e+13, 1e+06
export function f32Text(v: number): string {
  if (!Number.isFinite(v)) return F.floatRepr(v);
  const a = Math.abs(v), sign = v < 0 || Object.is(v, -0) ? "-" : "";
  const d = Number(shortestF32(a));
  if (a === 0 || (a >= 1e-4 && a < 1e6)) return F.floatRepr(d * (sign ? -1 : 1));
  return sign + d.toExponential().replace(/e([+-])(\d)$/, "e$10$2");
}
// An element of a numeric array as NumPy's str of it (a complex64's as
// Python's complex repr is laid out, its parts float32's shortest digits)
function numStr(dt: DType, data: any, p: number): string {
  if (dt.kind === "b") return data[p] ? "True" : "False";
  if (dt.isInt) return String(intOf(data[p]));
  if (dt === D.float64) return F.floatRepr(data[p]);
  if (dt === D.complex64) {
    const part = (x: number) => f32Text(x).replace(/\.0$/, "");
    const re = data[2 * p], im = part(data[2 * p + 1]);
    if (re === 0 && !Object.is(re, -0)) return im + "j";
    return `(${part(re)}${im.startsWith("-") ? "" : "+"}${im}j)`;
  }
  return F.str(pyScalarOf(dt, data, p));
}

export function strEmpty(shape: number[], dt: StrDType): StrArray {
  // (admitArray refuses more than 64 dimensions before the strings are made)
  admitArray(shape, dt as unknown as DType);
  return new StrArray(dt, new Array(prod(shape)).fill(""), shape.slice(), allocStrides(shape));
}
function castLoop(a: NDArray, out: NDArray, order: string, put: (p: number, q: number, k: number) => void) {
  // Use the same axis permutation for string and object conversions as for numeric copies.
  const perm = a.size > 0 ? likePerm(a, order) : null;
  if (perm !== null) out.strides = stridesInOrder(a.shape, perm);
  loop2(a.shape, a.strides, a.offset, out.strides, 0, put);
}
export function strCopy(a: StrArray, dt: StrDType = a.dt, order = "C"): StrArray {
  const out = strEmpty(a.shape, dt), od = out.data, d = a.data;
  castLoop(N(a), N(out), order, (p, q) => {
    od[q] = dt.n >= a.dt.n ? d[p] : strStore(d[p], dt.n);
  });
  return out;
}
function strReshape(a: StrArray, shape: number[]): StrArray {
  return strView(reshape(N(a.isC() ? a : strCopy(a)), shape));
}
function numToStr(a: NDArray, sd: StrDType, order = "C"): StrArray {
  const n = sd.n || defaultLen(a.dt);
  const out = strEmpty(a.shape, sd.n ? sd : strDtype(n)), od = out.data;
  castLoop(a, N(out), order, (p, k) => (od[k] = strStore(numStr(a.dt, a.data, p), n)));
  return out;
}

// Python data with strings in it (or a string dtype) -> a string array, as
// NumPy's: the shape as for numbers; each element's string (a number's as
// str gives it); the length the given one, else the longest element's,
// where a number counts as its type's string length (np.array(['a', 1]) is
// '<U21'), but a Python number's own length with dtype=str (np.array([1,
// 2], dtype=str) is '<U1'). A numeric dtype: the strings are parsed (astype)
function strFromPy(x: any, dtype: any, objOK = false): StrArray | NDArray {
  const sd = dtype === null || dtype === undefined ? null : strSpec(dtype);
  const sized = sd !== null && sd.n > 0, given = sd !== null;
  const shape: number[] & { leaf?: number } = [];
  const vals: (string | Obj.PyBytes)[] = [];
  let len = 0;
  // Discovery promotes numeric types together until the first text value.
  // After that each type widens the existing Unicode dtype independently.
  let numeric: DType | null = null, text = given, itemsAsText = false;
  const width = (dt: DType) => {
    if (text) len = Math.max(len, defaultLen(dt));
    else numeric = numeric ? promote(numeric, dt) : dt;
  };
  const leafAt = (d: number) => {
    if (shape.length > d) inhomogeneous(d, shape);
    shape.leaf ??= d;
    if (shape.leaf !== d) inhomogeneous(Math.min(d, shape.leaf), shape);
  };
  const walk = (v: any, d: number) => {
    // Keep the same buffer shape and numeric dtype when discovery restarts for Unicode.
    v = unflat(v);
    v = nestedBuffer(v) ?? v;
    // (an object array among strings: NumPy's object array, for a caller that takes one; np.array([[3, "z"], orow])
    // of an object array's row is a (2, 2) one)
    if (v instanceof ObjArray && objOK && dtype === null) throw OBJS;
    if (v instanceof StrArray || v instanceof NDArray) {
      if (d + v.ndim > MAX_DIMS) nestedTooDeep();
      for (let i = 0; i < v.ndim; i++) setDim(shape, d + i, v.shape[i]);
      leafAt(d + v.ndim);
      if (v instanceof StrArray) {
        text = true;
        len = Math.max(len, v.dt.n);
        loop1(v.shape, v.strides, v.offset, (p) => vals.push(v.data[p]));
      } else {
        width(v.dt);
        loop1(v.shape, v.strides, v.offset, (p) => vals.push(numStr(v.dt, v.data, p)));
      }
      return;
    }
    if (v !== null && typeof v === "object" && seqLike(v)) v = userSeq(v) ?? v;
    if (isSeq(v)) {
      if (d >= MAX_DIMS) nestedTooDeep();
      const items = seqItems(v);
      setDim(shape, d, items.length);
      if (!items.length) leafAt(d + 1);
      for (const it of items) walk(it, d + 1);
      return;
    }
    leafAt(d);
    if (strLike(v)) {
      text = true;
      vals.push(strText(v));
      len = Math.max(len, cpLen(Obj.unbox(v) as string));
      return;
    }
    // (a bytes among strings, or for a string dtype: its ASCII text, as NumPy's; np.array(['a', b'ab']) is '<U2')
    if (v instanceof Obj.PyBytes) {
      text = true;
      // A later object can still win promotion. Decode only when
      // writing a Unicode result, leaving bytes in object data intact.
      vals.push(v);
      len = Math.max(len, v.n);
      return;
    }
    // (a Rational has items by index, q[0]: NumPy stores no such object as text; one past int64 makes the data objects)
    if (isRational(v)) {
      const w = pyScalar(v, true);
      if (w === null && objOK && dtype === null) throw OBJS;
      itemsAsText = true;
      vals.push("");
      return;
    }
    const w = pyScalar(v);
    // (None, a dict, any object among strings: NumPy's object array, for a caller that takes one)
    if (w === null) {
      if (objOK && dtype === null) throw OBJS;
      // (a string dtype given: None, a date, any other plain object is its str, as NumPy's; bytes (decoded by
      // NumPy), buffers, sequences and array-likes are refused, never their repr)
      if (!given || !plainStrLeaf(v)) strRefuse();
      const s = F.str(v);
      vals.push(s);
      len = Math.max(len, cpLen(s));
      return;
    }
    // (a Python int past int64 and uint64 among strings: an object array, as NumPy's; one past int64 only counts as
    // uint64's 20 characters)
    if (objOK && dtype === null && pyIntPastWide(w)) throw OBJS;
    const s = F.str(v);
    vals.push(s);
    if (given && !w.dt) len = Math.max(len, cpLen(s));
    else width(pyIntDtype(w));
  };
  walk(x, 0);
  if (itemsAsText) raise(T.ValueError, "setting an array element with a sequence");
  if (numeric) len = Math.max(len, defaultLen(numeric));
  const n = sized ? sd.n : Math.max(1, len);
  const dt = sized ? sd : strDtype(n);
  admitArray(shape, dt as unknown as DType);
  const out = new StrArray(dt, vals.map((v) => strStore(typeof v === "string" ? v : Ty.decode(v, "ascii"), n)), shape.slice(), allocStrides(shape));
  return given || dtype === null || dtype === undefined ? out : strAstype(out, dtype);
}
function plainStrLeaf(v: any): boolean {
  if (v === null || v === undefined) return true;
  const t = Obj.typeOf(v);
  if (t === T.bytes || t === T.bytearray || t === T.memoryview || Obj.isinstance(v, T.bytes) || Obj.isinstance(v, T.bytearray)) return false;
  // (NumPy's sequence test: __getitem__ but not a dict's, whose str it takes)
  if (Obj.lookupType(t, "__getitem__") !== undefined && !Obj.isinstance(v, T.dict)) return false;
  for (const name of ["__array__", "__array_interface__", "__array_struct__", "__buffer__"]) {
    if (Obj.lookupType(t, name) !== undefined) return false;
  }
  return true;
}
// a value given to a string array (setitem, fill, full, where): each element
// as str gives it
const strOperand = (v: any): StrArray => ((v = unflat(v)) instanceof StrArray ? v : (wholeShape(v, () => strFromPy(v, strDtype(0))) as StrArray));

// astype from a string array: to a string dtype (cut to its length), or a
// number parsed from each element by Python's int, float or complex of the
// np.str_, as NumPy's (its range checks and messages), a bool its truth
function strAstype(a: StrArray, dtype: any, order = "C"): StrArray | NDArray {
  const sd = strSpec(dtype);
  if (sd !== null) return strCopy(a, sd.n ? sd : a.dt, order);
  const dt = toDtype(dtype);
  const out = empty(a.shape, dt), od = out.data, d = a.data;
  let overflow = false;
  castLoop(N(a), out, order, (p, k) => {
    const s = d[p];
    if (dt.kind === "b") od[k] = s.length > 0 ? 1 : 0;
    else if (dt.isInt) {
      const v = Obj.callObj(T.int, [strScalarOf(s)]);
      const w = pyScalar(v)!;
      checkWeak(dt, w);
      od[k] = w.v;
    } else if (dt.cplx) {
      const c = Obj.callObj(T.complex, [strScalarOf(s)]) as PyComplex;
      od[2 * k] = c.re;
      od[2 * k + 1] = c.im;
    } else {
      const v = toNum(Obj.callObj(T.float, [strScalarOf(s)]));
      od[k] = v;
      if (floatCastOverflow(dt, v)) overflow = true;
    }
  });
  // The Unicode loop reports the aggregate flag after the scalar casts.
  if (overflow) scalarStatus("over", "cast");
  return out;
}

function strGetitem(a: StrArray, key: any): any {
  key = indexKey(key);
  // a[idx] on a 1-D string array with an integer index array (a resampling loop's gather, choice's): getitem's
  // fast path, each element's string copied by reference, the output admitted before it is made
  if (key instanceof NDArray && a.ndim === 1 && key.dt.isInt && key.dt.name !== "uint64" && key.ndim >= 1 && key.size > 0 && (key.ndim === 1 || key.isC())) {
    const n = a.shape[0], kd = key.data, ad = a.data, ao = a.offset, as = a.strides[0];
    admitArray(key.shape, a.dt as unknown as DType);
    const m = key.size, od: string[] = new Array(m);
    const ks = key.ndim === 1 ? key.strides[0] : 1;
    O.pollInterrupt();
    const k0 = kd instanceof Float64Array && n < 2 ** 31 ? gatherStr(kd, key.offset, ks, m, ad, ao, as, n, od) : 0;
    for (let k = k0, p = key.offset + k0 * ks; k < m; k++, p += ks) {
      const raw = kd[p], v = raw < 0 ? raw + n : raw;
      if (v < 0 || v >= n) raise(T.IndexError, `index ${raw} is out of bounds for axis 0 with size ${n}`);
      od[k] = ad[ao + v * as];
      if (((k + 1) & 1023) === 0) O.pollInterrupt();
    }
    return new StrArray(a.dt, od, key.shape.slice(), allocStrides(key.shape));
  }
  const r = resolveIndex(N(a), key);
  if ("view" in r) {
    // (an element is the np.str_; a[...] stays an array, 0-d too, as NumPy's)
    const v = r.view;
    // (with a 0-d integer array among the indices a copy in order 'K', as NumPy's)
    return v.ndim === 0 && !hasEllipsis(key) ? strScalarOf(v.data[v.offset]) : r.scalarArr ? strCopy(strView(v), a.dt, "K") : strView(v);
  }
  if (!r.shape.length && !(Array.isArray(key) && key.includes(Obj.Ellipsis))) return strScalarOf(a.data[r.pick!.at[0]]);
  const out = strEmpty(r.shape, a.dt);
  if (r.pick) gather(out.data, a.data, 1, r.pick);
  if (r.strides) out.strides = r.strides;
  if (r.block) return blockPlaced(out, r.block);
  return out.ndim === 0 && !hasEllipsis(key) ? strScalarOf(out.data[0]) : out;
}
// (one element's text: a sequence, or an array of one or more dimensions, is none, NumPy's error; bytes their
// characters, a flat iterator, as any other object, its str)
function strItem(v: any): StrArray {
  if (anyArray(v) ? v.ndim > 0 : !strLike(v) && (isSeq(v) || v instanceof PyArray || isOtherSeq(v) || Obj.typeOf(v) === T.bytearray || Obj.typeOf(v) === T.memoryview)) raise(T.ValueError, "setting an array element with a sequence");
  return strOperand(v instanceof FlatIter ? F.str(v) : v);
}
function strSetitem(a: StrArray, key: any, value: any) {
  conversion = ++conversions;
  writable(N(a));
  key = indexKey(key);
  // (the value read after the index, before an advanced index's arrays are bounded, as setitem's)
  let src: StrArray | null = null, skip = false, whole = false;
  // (a Rational into a part of the array: its array's text; one element takes none, strItem)
  const conv = (): StrArray => src ?? (src = isRational(value) ? (fromPy(value, a.dt, undefined, true) as any) : strOperand(readData(unflat(value), MAX_DIMS, a.dt)));
  const r = resolveIndex(N(a), key, (shape, single) => {
    skip = fancyValueCheck(a.shape, single, shape, valueShape(value, conv));
    whole = wholeMask(a.shape, single);
  });
  const objs = unflat(value);
  if ((skip && !(objs instanceof ObjArray && !whole)) || ("view" in r && r.view.size === 0 && isRational(value))) return;
  const part = "view" in r ? r.view.shape : null, n = a.dt.n, d = a.data;
  // (an array of objects: each one's text; one place takes only one of no dimensions, as strItem)
  if (objs instanceof ObjArray && (objs === value || part?.length !== 0) && (part?.length !== 0 || hasEllipsis(key) || objs.ndim === 0)) {
    if ("view" in r) {
      viewValueCheck(r.view.shape, objs);
      return objTextInto(d, r.view.shape, r.view.strides, r.view.offset, objs, n);
    }
    const tmp = new Array(prod(r.shape));
    // (a mask over the whole array: each text stored as it is made, those before an error too)
    if (whole && r.pick) gather(tmp, d, 1, r.pick);
    try {
      objTextInto(tmp, r.shape, r.strides ?? cStrides(r.shape), 0, objs, n, whole ? { size: 0, strides: [] } : r.rest, r.block?.[0] ?? 0);
      whole = true;
    } finally {
      if (whole && r.pick) scatter(d, tmp, 1, r.pick);
    }
    return;
  }
  if (part !== null && part.length === 0 && hasEllipsis(key) && Array.isArray(value)) tooDeep(0);
  src = part === null ? conv() : part.length === 0 && !hasEllipsis(key) ? strItem(value)
    : isRational(value) ? conv() : intoPart(part, value, a.dt, (value) => viewValueCheck(part, src ?? (part.length > 0 && !(value instanceof StrArray) ? (strFromPy(value, strDtype(0)) as StrArray) : conv())));
  // (overlapping: read from a copy)
  if (src.data === a.data) src = strCopy(src);
  const sd = src.data;
  if ("view" in r) {
    const v = r.view;
    loop2(v.shape, v.strides, v.offset, bstrides(N(src), v.shape), src.offset, (p, q) => (d[p] = strStore(sd[q], n)));
  } else if (r.pick) {
    const tmp = new Array(prod(r.shape));
    loop2(r.shape, r.strides ?? cStrides(r.shape), 0, bstrides(N(src), r.shape), src.offset, (k, q) => (tmp[k] = strStore(sd[q], n)));
    scatter(d, tmp, 1, r.pick);
  }
}
function strTolist(a: StrArray): any {
  if (a.ndim === 0) return a.data[a.offset];
  const rec = (dd: number, off: number): any[] => {
    const out = new Array(a.shape[dd]);
    for (let i = 0; i < a.shape[dd]; i++) out[i] = dd === a.ndim - 1 ? a.data[off + i * a.strides[dd]] : rec(dd + 1, off + i * a.strides[dd]);
    return out;
  };
  return rec(0, a.offset);
}

// Comparisons, elementwise and broadcast, by code point. With a value that
// isn't a string (a number, None, a numeric array): the operator == is all
// False and != all True, as NumPy's; an order, or any ufunc (np.equal),
// raises, as NumPy's
const STR_CMP: Record<string, (c: number) => boolean> = {
  equal: (c) => c === 0, not_equal: (c) => c !== 0, less: (c) => c < 0, less_equal: (c) => c <= 0, greater: (c) => c > 0, greater_equal: (c) => c >= 0,
};
// (a str or np.str_ as NumPy's 0-d array of it: its length the dtype's, its element its text (strText) as stored,
// trailing NULs dropped, embedded ones kept)
function strScalarArray(o: any): StrArray {
  const n = Math.max(1, cpLen(String(Obj.unbox(o))));
  return new StrArray(strDtype(n), [strStore(strText(o), n)], [], []);
}
// (flipped: the caller swapped the operands, so op is the flipped one; an object operand then compares in the
// original order, None == 'a' by None's == first)
function strCompare(op: string, a: StrArray, o: any, ufunc = false, flipped = false): NDArray {
  let b: StrArray | null = null, other: number[] = [];
  // (an object operand, None or data that makes an object array: NumPy's object loop, the string array's elements
  // as Python strs against the objects; np.equal(np.str_('a\0'), [None, 'a']) is [False, True])
  const objs = (r: any) => (flipped ? objCompare(STR_FLIP[op], toObj(a), r, true) : objCompare(op, toObj(a), r));
  if (o instanceof StrArray) b = o;
  // (a scalar as an element is stored: trailing NULs dropped, embedded ones kept, as NumPy compares it)
  else if (strLike(o)) b = strScalarArray(o);
  else if (isSeq(o)) {
    const r = fromPy(o, null, undefined, true) as any;
    if (r instanceof StrArray) b = r;
    else if (r instanceof ObjArray) return objs(r);
    else other = r.shape;
  } else if (o instanceof NDArray) other = o.shape;
  else if (!(o instanceof Obj.PyBytes) && pyScalar(o, true) === null && !hasArrayProtocol(o)) return objs(o);
  if (b === null) {
    if (ufunc) raise(T.TypeError, `ufunc '${op}' did not contain a loop for a string array and '${typeName(o)}'`);
    if (op !== "equal" && op !== "not_equal") raise(T.TypeError, `'${{ less: "<", less_equal: "<=", greater: ">", greater_equal: ">=" }[op]}' not supported between a string array and '${typeName(o)}'`);
    const out = empty(broadcastShapes(a.shape, other), D.bool);
    if (op === "not_equal") out.data.fill(1);
    return out;
  }
  // (== and != against one string over a C-ordered array (a resampling loop's count of a label): each element
  // against it by JS string equality, the same as a code-point comparison's 0, without the per-element comparator)
  if (b.ndim === 0 && (op === "equal" || op === "not_equal") && a.isC()) {
    const out = empty(a.shape.slice(), D.bool), od = out.data, ad = a.data, m = od.length, ao = a.offset;
    const sv: string = b.data[b.offset], eq = op === "equal" ? 1 : 0, ne = 1 - eq;
    for (let k = 0; k < m; k++) od[k] = ad[ao + k] === sv ? eq : ne;
    return out;
  }
  const shape = broadcastShapes(a.shape, b.shape);
  const out = empty(shape, D.bool), od = out.data, f = STR_CMP[op], ad = a.data, bd = b.data;
  loop2(shape, bstrides(N(a), shape), a.offset, bstrides(N(b), shape), b.offset, (p, q, k) => (od[k] = f(cpCompare(ad[p], bd[q])) ? 1 : 0));
  return out;
}
const STR_FLIP: Record<string, string> = { equal: "equal", not_equal: "not_equal", less: "greater", less_equal: "greater_equal", greater: "less", greater_equal: "less_equal" };
// (a 0-d result is NumPy's scalar, np.True_ or np.False_)
const strCompareOut = (op: string, a: StrArray, o: any, ufunc = false, flipped = false): any => {
  const r = strCompare(op, a, o, ufunc, flipped);
  return r.ndim === 0 ? pyScalarOf(D.bool, r.data, 0) : r;
};

// A direct ufunc loop can repeat scalars, but only traverses arrays of
// the output shape in one common order. Other layouts cast a temporary,
// replacing the whole output field (as do masked and safe-cast writes).
function directStrAdd(a: StrArray, b: StrArray, out: StrArray, order: string): boolean {
  const requested = typeof order === "string" ? order.toUpperCase() : "K";
  let layout = requested === "C" ? F_C : requested === "F" ? F_F : 0;
  for (const x of [a, b, out]) {
    if (x !== out && !x.ndim) continue;
    if (x.ndim !== out.ndim || x.shape.some((n, i) => n !== out.shape[i])) return false;
    if (x.ndim === 1) continue;
    const flags = flagsNum(N(x)) & (F_C | F_F);
    if (!flags || (layout && flags !== layout)) return false;
    layout = flags;
  }
  return out.ndim !== 1 || out.strides[0] >= 0;
}

// Unicode add broadcasts the operands and reserves both field widths.
// (a string array and one of another kind: numbers and bytes have no loop, NumPy's UFuncTypeErrors; Python objects are
// added one pair at a time by Python's +, whose TypeError names the two types)
// (into: the text array an in-place + writes to, which no object result can be cast into)
function strAddOther(a: any, b: any, into?: StrArray): any {
  const objs = [a, b].filter(isO), name = (x: any) => `dtype('${isS(x) ? x.dt.str.replace("=", "<") : x.dt.name}')`;
  if (!objs.length) ufuncTypeError(`ufunc 'add' did not contain a loop with signature matching types (${name(a)}, ${name(b)}) -> None`);
  if (objs.every((x) => x.size > 0 && x.data.every((v: any) => v instanceof Obj.PyBytes))) {
    const kind = (x: any) => (isO(x) ? `dtype('S${Math.max(1, ...x.data.map((v: Obj.PyBytes) => v.n))}')` : name(x));
    ufuncTypeError(`ufunc 'add' cannot use operands with types ${kind(a)} and ${kind(b)}`);
  }
  if (into) ufuncTypeError(`Cannot cast ufunc 'add' output from dtype('O') to ${name(into)} with casting rule 'same_kind'`);
  const shape = broadcastShapes(a.shape, b.shape), out = objEmpty(shape);
  loop2(shape, bstrides(N(a), shape), a.offset, bstrides(N(b), shape), b.offset, (p, q, k) => {
    out.data[k] = O.add(elemObj(a, p), elemObj(b, q));
  });
  return shape.length ? out : out.data[0];
}
function strAdd(x: any, y: any, order = "K", target?: StrArray): any {
  const a: any = isS(x) ? x : fromPy(x, null, undefined, true);
  const b: any = isS(y) ? y : fromPy(y, null, undefined, true);
  if (!isS(a) || !isS(b)) return strAddOther(a, b);
  const n = a.dt.n + b.dt.n;
  if (target && target.dt.n > n && directStrAdd(a, b, target, order)) {
    // Only the first n code points are overwritten, including NUL padding.
    const out = strEmpty(target.shape, target.dt);
    loop3(target.shape, bstrides(N(a), target.shape), a.offset, bstrides(N(b), target.shape), b.offset,
      target.strides, target.offset, (p, q, t, k) => {
        const s = a.data[p] + b.data[q], old = target.data[t];
        const tail = old.slice(cpCut(old, n).length);
        out.data[k] = tail ? s + "\0".repeat(n - cpLen(s)) + tail : s;
      });
    return out;
  }
  const shape = broadcastShapes(a.shape, b.shape);
  const out = strEmpty(shape, strDtype(n));
  const [dims, sa, sb] = complexLayout(N(out), [bstrides(N(a), shape), bstrides(N(b), shape)], { order });
  loop2(dims, sa, a.offset, sb, b.offset, (p, q, k) => {
    out.data[k] = a.data[p] + b.data[q];
  });
  return shape.length ? out : strScalarOf(out.data[0]);
}

// sort and argsort along an axis, by code point
function strSort(a: StrArray, axis: number, arg: boolean, stable = false): NDArray | StrArray {
  admitWork(a.size * (arg ? 24 : 16), arg ? "argsort" : "sort");
  const t = moveAxisToEnd(N(a), axis);
  const n = t.shape[t.ndim - 1], st = t.strides[t.ndim - 1];
  const out: any = arg ? empty(t.shape, D.int64) : strEmpty(t.shape, a.dt);
  const vals = new Array(n), idx = new Array(n);
  const cmp = (i: number, j: number) => cpCompare(vals[i], vals[j]) || i - j;
  loop1(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, (base, k) => {
    for (let i = 0; i < n; i++) {
      vals[i] = t.data[base + i * st];
      idx[i] = i;
    }
    if (arg && !stable) objQuick(vals, idx);
    else idx.sort(cmp);
    for (let i = 0; i < n; i++) out.data[k * n + i] = arg ? idx[i] : vals[idx[i]];
  });
  const order = a.shape.map((_, i) => i).filter((i) => i !== axis);
  const inv = new Array(a.ndim);
  [...order, axis].forEach((src, dst) => (inv[src] = dst));
  return arg ? ascontig(transpose(out, inv)) : strCopy(strView(transpose(N(out), inv)));
}
function strUnique(a: StrArray): StrArray {
  const s = (strSort(strReshape(a, [a.size]), 0, false) as StrArray).data;
  const u: string[] = [];
  for (const v of s) if (u.length === 0 || u[u.length - 1] !== v) u.push(v);
  const out = strEmpty([u.length], a.dt);
  for (let i = 0; i < u.length; i++) out.data[i] = u[i];
  return out;
}
// (an argument a string operation takes: a string array, a string, or a
// list whose first element is a string)
function strArg(x: any): boolean {
  if (x instanceof StrArray || strLike(x)) return true;
  for (let depth = 0; isSeq(x); depth++) {
    if (depth >= MAX_DIMS) nestedTooDeep();
    const items = seqItems(x);
    if (items.length === 0) return false;
    x = items[0];
  }
  return x instanceof StrArray || strLike(x);
}
// Bytes-only and mixed number/bytes sequences have object backing
// here. When a peer promotes them to Unicode, use the original values
// for width discovery and ASCII decoding. Explicit object arrays stay
// object arrays, even when all their elements happen to be bytes.
function byteInput(input: any, a: any): boolean {
  return !anyArray(input) && isO(a) && a.data.some(v => v instanceof Obj.PyBytes) &&
    a.data.every(v => v instanceof Obj.PyBytes || pyScalar(v, true) !== null);
}
function promoteBytes(inputs: any[], arrays: any[]) {
  if (!arrays.some(isS) || arrays.some((a, i) => isO(a) && !byteInput(inputs[i], a))) return;
  for (let i = 0; i < arrays.length; i++) {
    if (isO(arrays[i])) arrays[i] = strFromPy(inputs[i], null);
  }
}
// A Python number is weak in NumPy 2. Boolean and NumPy scalars have
// concrete dtypes, which can promote to Unicode.
function checkTextPromotion(w: Weak | null) {
  if (w && !w.dt && w.kind !== "b") {
    const cls = Obj.getattr(Obj.hooks.importModule("numpy.exceptions"), "DTypePromotionError");
    raise(cls, "a string dtype and a Python number have no common dtype");
  }
}
function strWhere(c: NDArray, x: any, y: any, inputs: any[]): StrArray | ObjArray {
  // (a Rational that has text as a number: its text)
  const arrays = [x, y].map(v => anyArray(v) ? v : fromPy(v, isRational(v) && !pastInt64(v) ? strDtype(0) : null, undefined, true));
  promoteBytes(inputs, arrays);
  const [a, b] = arrays;
  if (isO(a) || isO(b)) return objWhere(c, a, b);
  checkTextPromotion(pyScalar(x, true));
  checkTextPromotion(pyScalar(y, true));
  const X = isS(a) ? a : numToStr(a, strDtype(0)), Y = isS(b) ? b : numToStr(b, strDtype(0));
  const shape = broadcastShapes(c.shape, X.shape, Y.shape);
  const out = strEmpty(shape, strDtype(Math.max(X.dt.n, Y.dt.n))), od = out.data;
  loop3(shape, bstrides(c, shape), c.offset, bstrides(N(X), shape), X.offset, bstrides(N(Y), shape), Y.offset, (pc, px, py, k) => (od[k] = c.data[pc] !== 0 ? X.data[px] : Y.data[py]));
  return out;
}
// (concatenate's shape checks, as NumPy's, for every dtype: each array against the first, its number of
// dimensions and then each dimension but the axis, in NumPy's words with the index of the array that differs)
function concatShapes(shapes: number[][], ax: number): void {
  const first = shapes[0], nd = first.length;
  for (let i = 1; i < shapes.length; i++) {
    const sh = shapes[i];
    if (sh.length !== nd) raise(T.ValueError, `all the input arrays must have same number of dimensions, but the array at index 0 has ${nd} dimension(s) and the array at index ${i} has ${sh.length} dimension(s)`);
    for (let d = 0; d < nd; d++) {
      if (d !== ax && sh[d] !== first[d]) raise(T.ValueError, `all the input array dimensions except for the concatenation axis must match exactly, but along dimension ${d}, the array at index 0 has size ${first[d]} and the array at index ${i} has size ${sh[d]}`);
    }
  }
}

function strConcat(arrs: StrArray[], axis: number): StrArray {
  const nd = arrs[0].ndim;
  if (nd === 0) raise(T.ValueError, "zero-dimensional arrays cannot be concatenated");
  const ax = normAxis(axis, nd);
  concatShapes(arrs.map((a) => a.shape), ax);
  const shape = arrs[0].shape.slice();
  shape[ax] = arrs.reduce((s, a) => s + a.shape[ax], 0);
  const out = strEmpty(shape, strDtype(largestOf(arrs.map((a) => a.dt.n))));
  let at = 0;
  for (const a of arrs) {
    const key = out.shape.map((_, d) => (d === ax ? new O.PySlice(at, at + a.shape[ax], null) : new O.PySlice(null, null, null)));
    strSetitem(out, tuple(key), a);
    at += a.shape[ax];
  }
  return out;
}

// (the ndarray members and module functions that take a string array too:
// its string operation; the rest refuse it by themselves, through operand
// or fromPy)
const isS = (a: any): a is StrArray => a instanceof StrArray;
const tr = (a: any, axes: number[] | null): any => (isS(a) ? strView(transpose(N(a), axes)) : isO(a) ? objView(transpose(NO(a), axes)) : transpose(a, axes));
const cp = (a: any): any => (isS(a) ? strCopy(a) : isO(a) ? objCopy(a) : copy(a));
const rs = (a: any, shape: number[]): any => (isS(a) ? strReshape(a, shape) : isO(a) ? objReshape(a, shape) : reshape(a, shape));
// (a string array printed as itself)
const printed = (a: any): NDArray => (a instanceof StrArray ? N(a) : a instanceof ObjArray ? NO(a) : asarray(a));
// a string array of a shape, every element v (as str gives it, cut to sd's length)
function strFull(shape: number[], v: any, sd: StrDType | null): StrArray {
  const src = sd !== null ? (wholeShape(v, () => strFromPy(v, sd), sd) as StrArray) : strOperand(v);
  const a = strEmpty(shape, sd !== null && sd.n ? sd : src.dt);
  strSetitem(a, Obj.Ellipsis, src);
  return a;
}

// ------------------------------------------------------------------ object arrays

// An object array (dtype=object) holds Python objects themselves, by
// reference, in a JS array: an ObjArray with an ObjDType, as a string array
// is a StrArray with a StrDType, deliberately neither an NDArray nor a DType,
// so that no numeric path takes one by accident. They have creation, astype,
// shape operations and indexing, the comparisons (each element's own ==, <
// ...), sort and argsort (by <, stable), unique, where, take, isin,
// concatenate and printing, and arithmetic: the ufuncs' object loops, by the
// elements' own operators and methods, sums, products, maxima and matmul.
export class ObjDType {
  name = "object";
  kind = "O";
  char = "O";
  str = "|O";
  itemsize = 8;
  isInt = false;
  cplx = false;
  rank = -1;
  // (a numeric allocation of an object dtype is refused, never made)
  ctor = function () {
    objRefuse();
  };
}
export const OBJ_DT = new ObjDType();
// (what a pickle's dtype call gives, and the dtype it stands for)
const STANDS_FOR = new WeakMap<object, DType | StrDType | ObjDType>();
const settled = (d: any): any => (typeof d === "object" && d !== null && STANDS_FOR.get(d)) || d;
export class ObjArray {
  ro = false;
  fixedRO = false;
  bufBase: any = null;
  unaligned = false;
  constructor(
    public dt: ObjDType,
    public data: any[],
    public shape: number[],
    public strides: number[],
    public offset = 0,
    public base: ObjArray | null = null,
  ) {}
}
export interface ObjArray {
  readonly size: number;
  readonly ndim: number;
  isC(): boolean;
}
for (const k of ["size", "ndim", "isC"]) Object.defineProperty(ObjArray.prototype, k, Object.getOwnPropertyDescriptor(NDArray.prototype, k)!);

export function objRefuse(): never {
  return raise(T.NotImplementedError, "this operation on object arrays is not supported by sagebrush's numpy yet (object arrays have creation, astype, shape and indexing, comparisons, arithmetic, sums, products, maxima, matmul, sort, unique, where, take, isin, concatenate and printing)");
}
const isO = (a: any): a is ObjArray => a instanceof ObjArray;
// (an object array where a generic helper reads only its shape, strides and
// offset; and such a helper's view back as an object array)
const NO = (a: ObjArray): NDArray => a as unknown as NDArray;
function objView(v: NDArray): ObjArray {
  const o = new ObjArray(OBJ_DT, v.data, v.shape, v.strides, v.offset, v.base as unknown as ObjArray | null);
  o.ro = v.ro;
  if (warnOnWrite.has(v)) warnOnWrite.add(o);
  return o;
}
// Whether a dtype argument names the object dtype: object, 'O', '|O', 'object',
// np.object_, np.dtype('O')
let objScalarType: any = null;
function objSpec(x: any): boolean {
  if (x === null || x === undefined) return false;
  if (x instanceof ObjDType) return true;
  if (x === T.object || (objScalarType !== null && x === objScalarType)) return true;
  if (Obj.isType(x)) return classSpec(x) instanceof ObjDType;
  return typeof x === "string" && (x === "O" || x === "|O" || x === "=O" || x === "<O" || x === "object" || x === "object_" || x === "O8");
}
// What np.dtype(x) gives: a number dtype, a string or the object dtype (toDtype refuses the last two); a class
// (classSpec) or another object with a dtype attribute as NumPy's
function anySpec(x: any): DType | StrDType | ObjDType {
  x = settled(dtypeSpelling(x));
  if (anyArray(x)) raise(T.TypeError, "Cannot construct a dtype from an array");
  if (x instanceof DType || x instanceof NDArray || x instanceof StrArray || x instanceof ObjArray || typeof x === "string" || x === null || x === undefined) return objSpec(x) ? OBJ_DT : strSpec(x) ?? toDtype(x);
  if (x instanceof StrDType || x instanceof ObjDType) return x;
  if (Obj.isType(x)) return classSpec(x);
  const dt = dtypeAttr(x);
  return dt !== undefined ? dt : toDtype(x);
}
// NumPy's rule for a Python class as a dtype (descriptor.c, _convert_from_type): exactly int, float, complex, bool,
// str, bytes and memoryview have their own dtypes, as do NumPy's scalar types (np.generic's subclasses, a user's
// too: scalarClassSpec) and a class whose dtype attribute is a dtype; every other class is the object dtype
// (np.dtype(datetime.date), a subclass of int, a class claiming __module__ = "numpy", a class with a dtype property
// or method). What this numpy lacks (bytes, memoryview, float16) is refused
function classSpec(x: any): DType | StrDType | ObjDType {
  const b = builtinClassSpec(x);
  if (b !== undefined) return b;
  if (isScalarClass(x)) return scalarClassSpec(x);
  const dt = dtypeAttr(x);
  return dt === undefined ? OBJ_DT : dt;
}
// (the dtype of int, float, complex, bool, str, object and NumPy's own concrete scalar types; undefined for any
// other class)
function builtinClassSpec(c: any): DType | StrDType | ObjDType | undefined {
  const t = typeDtypes.get(c);
  if (t) return t;
  if (c === T.float) return D.float64;
  if (c === T.int) return D.int64;
  if (c === T.bool) return D.bool;
  if (c === T.complex) return D.complex128;
  if (c === T.str || (strScalar !== null && c === strScalar)) return strDtype(0);
  if (c === T.object || (objScalarType !== null && c === objScalarType)) return OBJ_DT;
  // (bytes is NumPy's 'S' dtype, memoryview its 'V')
  if (c === T.bytes || c === T.memoryview) raise(T.NotImplementedError, `dtype ${c === T.bytes ? "bytes ('S')" : "memoryview ('V')"}: ${c === T.bytes ? "bytes" : "void"} arrays are not supported by sagebrush's numpy yet`);
  if (float16Type !== null && c === float16Type) refuseF16("dtype np.float16");
  return undefined;
}
// a subclass of np.generic: NumPy's scalar types, a user's subclass of one too
function isScalarClass(x: any): boolean {
  return genericType !== null && Obj.isType(x) && (x.$mro as any[]).includes(genericType);
}
// NumPy's PyArray_DescrFromTypeObject for a subclass of np.generic: a concrete scalar type's dtype; an abstract
// one's TypeError; else (_descr_from_subtype) that of the class's second MRO entry, followed the same way, never
// its dtype attribute: class C(np.float32) and class C(np.float32, Mixin) are float32, class C(Mixin, np.float32)
// is object (Mixin's MRO ends at object), class C(float16) of a user's float16(np.float32) is float32
function scalarClassSpec(x: any): DType | StrDType | ObjDType {
  let c = x;
  for (;;) {
    const b = builtinClassSpec(c);
    if (b !== undefined) return b;
    const msg = abstractScalars.get(c);
    if (msg !== undefined) raise(T.TypeError, msg);
    const mro = c.$mro as any[];
    if (mro.length < 2) return OBJ_DT;
    c = mro[1];
  }
}
// NumPy's _try_convert_from_dtype_attr: an object's (or a class's) dtype attribute, where it is a dtype (undefined
// where it has none). A class's attribute that is itself a descriptor (a property, a method, a staticmethod's
// function: what the class gives for an instance's dtype) is no dtype of the class, which is then the object
// dtype; any other value that isn't a dtype is NumPy's ValueError (2.5 converts no strings or types there); an
// exception other than AttributeError from the lookup propagates. Read once a conversion, as NumPy reads it (a
// metaclass property may give another dtype each time): within a dtypeScope (one conversion: an entry point's
// dtype argument, or one argument of result_type), a class's reading is kept. Each scope is its own: np.result_type(C,
// C) converts C twice and reads it twice, as NumPy's, and so does a Python callback converting C again inside a
// conversion
type DtypeMemo = Map<any, DType | StrDType | ObjDType | undefined>;
let dtypeMemo: DtypeMemo | null = null;
function dtypeScope<R>(f: () => R, memo: DtypeMemo = new Map()): R {
  const prev = dtypeMemo;
  dtypeMemo = memo;
  try {
    return f();
  } finally {
    dtypeMemo = prev;
  }
}
// (a numpy.matrix, lib/numpy/_matrix.py's class)
const isMatrix = (x: any): boolean => Obj.lookupType(Obj.typeOf(x), "_reflected_first") !== undefined;
function dtypeAttr(x: any): DType | StrDType | ObjDType | undefined {
  if (!Obj.isType(x) && isMatrix(x)) raise(T.TypeError, "Cannot construct a dtype from an array");
  if (dtypeMemo !== null && Obj.isType(x) && dtypeMemo.has(x)) return dtypeMemo.get(x);
  const r = dtypeAttrRead(x);
  if (dtypeMemo !== null && Obj.isType(x)) dtypeMemo.set(x, r);
  return r;
}
function dtypeAttrRead(x: any): DType | StrDType | ObjDType | undefined {
  const v = Obj.getattrOpt(x, "dtype");
  if (v === Obj.NO_ATTR) return undefined;
  if (v instanceof DType || v instanceof StrDType || v instanceof ObjDType) return v;
  // (a bound method, a classmethod's: CPython's method type has __get__, which this runtime's lacks)
  if (Obj.isType(x) && (Obj.lookupType(Obj.typeOf(v), "__get__") !== undefined || (typeof v === "function" && v.$func !== undefined && v.$self !== undefined))) return undefined;
  return raise(T.ValueError, `Could not convert ${F.repr(x)} to a NumPy dtype (via \`.dtype\` value ${F.repr(v)}).`) as never;
}
// (an object array's references: a plain JS array, one 8-byte slot an element, admitted against the session's heap
// before it is made)
const OBJ_REF_BYTES = 8;
// (the discovery walk's memory per item of a level: its reference in the level's JS array (8 bytes), its flag
// (1), its slot in the result's references at the end (8), and V8's holey-array and growth overhead. Measured
// Nov 24 2026 on Node 24 (the CLI), each in a fresh process: np.array of nested shared lists, 2**24 elements,
// peaked at 620 MB RSS against 149 MB with numpy imported and nothing made, about 29.4 bytes an element;
// rounded up to 32, as ENGINE asked)
const OBJ_WALK_ITEM_BYTES = 32;
// (a view of an array the walk goes into, one of two dimensions or more: an NDArray and its shape and
// strides arrays. Measured Nov 24 2026 on Node 24 (the CLI), heap after a full GC, 262144 row views of
// a (262144, 2) and a (262144, 2, 1) float64 array: 469 to 473 bytes a view; rounded up to 512)
const OBJ_VIEW_BYTES = 512;
// (an element of a one-dimensional array the walk takes as its value: a new Python number, str or the like.
// Measured the same way, np.array([np.zeros(262144)], dtype=object): 40.4 bytes an element retained, 8 of
// them its reference in the result (charged by the array admission); 32 for the value)
const OBJ_VALUE_BYTES = 32;
// (an object array's admission: the array admission, then its references against the heap the session has free; no
// count of its own)
export function admitObjects(shape: number[]): void {
  admitArray(shape, OBJ_DT as unknown as DType);
  admitHeap(OBJ_REF_BYTES * prod(shape), `an object array of shape (${shape.join(", ")}${shape.length === 1 ? "," : ""})`);
}
// (an object array's references are a dense JS array, whose length the JS engine bounds, not Sagebrush. V8's bound
// is FixedArray::kMaxLength, 2**27 in its standard builds (deps/v8/src/objects/fixed-array.h in Node 24.21.0), and
// V8 meets a longer array only after building most of it (2**27 + 1 references: 1.4 GB and 6 s before its
// RangeError, measured on Node 24.21.0), so on V8 that standard-build bound is checked up front. Every other bound
// (JavaScriptCore's, SpiderMonkey's, V8's lower-limits testing builds at 2**24) is caught where the array is made:
// the engine's RangeError, on V8 too. Either way a MemoryError naming the engine's storage bound; a sparse array
// grown past it is never made (V8 can't survive that). denseLimit and makeRefs are replaceable by tests)
export const objBackend = { denseLimit: v8DenseLength(), makeRefs: (n: number): any[] => new Array(n).fill(null) };
function v8DenseLength(): number | null {
  const g: any = globalThis;
  const v8 = (typeof g.process?.versions?.v8 === "string" && !g.process.versions.bun) || typeof g.Deno?.version?.v8 === "string" || /\bChrom(e|ium)\/\d/.test(String(g.navigator?.userAgent ?? ""));
  return v8 ? 2 ** 27 : null;
}
function objRefs(shape: number[]): any[] {
  const n = prod(shape);
  const refuse = (): never => {
    const dims = shape.map(String);
    return raise(T.MemoryError, `Unable to allocate ${sizeString(BigInt(n) * 8n)} for an array with shape (${dims.join(", ")}${dims.length === 1 ? "," : ""}) and data type object: more elements than this JavaScript engine's largest dense array holds (its storage bound, not Sagebrush's)`);
  };
  if (objBackend.denseLimit !== null && n > objBackend.denseLimit) refuse();
  try {
    return objBackend.makeRefs(n);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    return refuse();
  }
}
export function objEmpty(shape: number[]): ObjArray {
  admitObjects(shape);
  return new ObjArray(OBJ_DT, objRefs(shape), shape.slice(), allocStrides(shape));
}
// Copy the references (the objects are shared, as NumPy's).
export function objCopy(a: ObjArray, order = "C"): ObjArray {
  const out = objEmpty(a.shape), od = out.data, d = a.data;
  castLoop(NO(a), NO(out), order, (p, k) => (od[k] = d[p]));
  return out;
}
function objReshape(a: ObjArray, shape: number[]): ObjArray {
  return objView(reshape(NO(a.isC() ? a : objCopy(a)), shape));
}
// An element of any array as a Python object: an object array's itself, a
// string array's str, a number's Python int, float, bool or complex (as
// astype(object) and tolist give them)
function anyArray(x: any): boolean {
  return x instanceof NDArray || x instanceof StrArray || x instanceof ObjArray;
}
function elemObj(a: any, p: number): any {
  if (a instanceof ObjArray || a instanceof StrArray) return a.data[p];
  return pyPlain(a.dt, a.data, p);
}

// the array an item of the data makes of itself (__array__), null for any other item. One whose array isn't supported
// here is a Refused; a pandas column or index of dates or categories is its values one by one when the dtype given is
// object
class Refused {
  constructor(readonly error: unknown, readonly len: number) {}
}
function ownArray(v: any, discovered: boolean): any {
  let m: any;
  try {
    m = arrayMethod(v);
  } catch (e) {
    // (a NumPy integer no double holds: a scalar; an __array__ whose own code raises AttributeError: none, as NumPy's)
    if (!Obj.isinstance(e, T.NotImplementedError) && !Obj.isinstance(e, T.AttributeError)) throw e;
    return null;
  }
  if (m === undefined) return null;
  let refused: unknown = null;
  // (asked for an object array first, when that is the dtype given, as NumPy asks; then for the array it has; then, a
  // pandas column of text, by to_numpy alone; and as objects, a column's values as iterating gives them)
  const ways = [() => viaArrayProtocol(v, OBJ_DT, undefined, true, m, true, [], true), () => viaArrayProtocol(v, null, undefined, true, m, true, [], true),
    () => Obj.callObj(Obj.getattr(v, "to_numpy"), []),
    () => Obj.callObj(Obj.getattr(Obj.hooks.importModule("numpy._creation"), "object_values"), [v])];
  const pandas = Obj.typeOf(v).$mro.some((c: any) => c.$dict.get("__module__") === "pandas");
  for (const way of discovered ? ways.slice(1, 3) : ways) {
    try {
      const a = way();
      return anyArray(a) ? a : null;
    } catch (e) {
      if (!Obj.isinstance(e, T.NotImplementedError) && !(ways.indexOf(way) >= 2 && Obj.isinstance(e, T.AttributeError))) throw e;
      refused ??= e;
      // (no object of pandas: its own error)
      if (!pandas) throw refused;
    }
  }
  // (its elements are what the array would hold: never the item itself taken for one)
  const shape = Obj.getattr(v, "shape", null);
  if (!Array.isArray(shape) || typeof shape[0] !== "number") throw refused;
  return new Refused(refused, shape[0]);
}

// (the objects from an item on asked for their arrays (ownArray) and a sequence of a class for its length, for the errors
// of their methods)
function askArrays(level: any[], inArr: Uint8Array, from: number, discovered: boolean, poll: () => void) {
  let none: any = null;
  for (let k = from; k < level.length; k++) {
    poll();
    const v = level[k];
    if (v === null || typeof v !== "object" || inArr[k] !== 0 || v instanceof Obj.FloatBox || (Array.isArray(v) && (v as any).$cls === undefined) || anyArray(v)) continue;
    const t = Obj.typeOf(v);
    if (t === none) continue;
    if (Obj.lookupType(t, "__array__") !== undefined || Obj.lookupType(t, "__array_interface__") !== undefined) ownArray(v, discovered);
    else if (Obj.lookupType(t, "__getitem__") === undefined) none = t;
    else if (seqLike(v)) hasLen(v);
  }
}

// Python data -> an object array, as np.array(x, dtype=object): the shape is
// the deepest one where every item at each depth is a list or tuple (or an
// array) of the same length; what lies below is an element as it is (a
// ragged list stays a list). A string is an element, never a sequence.
// limit: the most dimensions looked for, a target's when the data is assigned into it, as NumPy's: what lies deeper is
// an element as it is. An x that is an array itself has all its own
function objFromPy(x: any, discovered = false, seen?: { obj: boolean }, limit = OBJ_MAXDIMS): ObjArray {
  const shape: number[] = [];
  let level: any[] = [x];
  // (Stop is polled every 4096 items the walk reads or writes, in every loop: one wide list counts too, and
  // so do the scans of the last level)
  let polled = 0;
  const poll = () => {
    if ((++polled & 4095) === 0) O.pollInterrupt();
  };
  // (what each of level's items is: 0 an item of the data; 1 a part of an array the walk went into, a view;
  // 2 an element of an array, its value, which the walk never goes into. One left with dimensions of its own
  // where the walk stops, NumPy assigns whole into its place, broadcasting)
  let inArr = new Uint8Array(1);
  inArr[0] = anyArray(x) ? 1 : 0;
  const some = (f: (v: any, k: number) => boolean): boolean => {
    for (let k = 0; k < level.length; k++) {
      poll();
      if (f(level[k], k)) return true;
    }
    return false;
  };
  // (scalar: the class of the last items that are no sequence, one without __getitem__, looked up once for them all)
  let scalar: any = null;
  const nested = (v: any, k: number) => {
    if (inArr[k] === 2 || v === null || typeof v !== "object") return false;
    if (Array.isArray(v)) return true;
    if (anyArray(v)) return v.ndim > 0;
    const t = Obj.typeOf(v);
    if (t === scalar) return false;
    if (isSeq(v)) return !strLike(v);
    if (Obj.lookupType(t, "__getitem__") === undefined) {
      scalar = t;
      return false;
    }
    return bufferItems(v) !== null || userSeq(v) !== null;
  };
  // When discovery stops partway through an array, assignment must
  // broadcast the original array into the common prefix, even if empty.
  // Revisit only the sequence levels already admitted by the walk, an
  // item the walk read (a sequence of a class, an object with an array of
  // its own) as what it was read as.
  const opened = new Map<any, any>();
  const checkArrays = (v: any, depth: number) => {
    poll();
    if (depth === shape.length) return; // a whole object in one slot
    v = opened.get(v) ?? v;
    if (anyArray(v)) {
      if (depth + v.ndim > shape.length) objectBroadcast(v.shape, shape.slice(depth));
    } else if (Array.isArray(v)) {
      for (const item of v) checkArrays(item, depth + 1);
    }
  };
  const cutArray = () => {
    if (some((v, k) => inArr[k] === 1 && anyArray(v) && v.ndim > 0)) checkArrays(x, 0);
  };
  // (at most NumPy's NPY_MAXDIMS = 64 dimensions: with an object dtype given, what lies deeper stays an
  // element, so a list that contains itself ends; Stop is polled once a level)
  for (;;) {
    if (level.length === 0) break;
    if (shape.length >= limit) {
      // (data whose dtype was discovered, not given: deeper sequences are refused, as NumPy's)
      if (discovered && some(nested)) tooDeep(limit);
      if (shape.length > 0) askArrays(level, inArr, 0, discovered, poll);
      cutArray();
      break;
    }
    O.pollInterrupt();
    let n = -1;
    let ok = true;
    // (the views the next level makes, of arrays with two dimensions or more, and the values it takes from
    // one-dimensional arrays: counted before it is built)
    let views = 0, values = 0, rangeBytes = 0;
    let read: [number, any][] | null = null;
    // (an item whose elements aren't supported here: refused if the walk goes into this level, else kept whole)
    let refused: Refused | null = null;
    for (let k = 0; k < level.length; k++) {
      poll();
      if (level[k] instanceof FlatIter && inArr[k] !== 2) {
        (read ??= []).push([k, level[k]]);
        level[k] = flatArray(level[k]);
        inArr[k] = 1;
      }
      const v = level[k];
      let len: number;
      if (Array.isArray(v) && (v as any).$cls === undefined && inArr[k] !== 2) len = v.length; // (a plain list or tuple)
      else if (inArr[k] === 2) len = -1;
      else if (anyArray(v)) {
        if (shape.length === 0) limit = OBJ_MAXDIMS;
        len = v.ndim === 0 ? -1 : v.shape[0];
        if (v.ndim > 1) views += len;
        else if (v.ndim === 1) values += len;
      } else if (ownIter(v) && !protocolSeq(v)) {
        (read ??= []).push([k, v]);
        level[k] = seqItems(v);
        len = level[k].length;
      } else if (isSeq(v) && !strLike(v) && (k > 0 && n < 0 || !protocolSeq(v))) {
        len = seqLen(v);
        if (!Array.isArray(v)) rangeBytes += len * rangeItemBytes(v);
      } else {
        let own = k > 0 && n < 0 ? null : ownArray(v, discovered);
        const no = own instanceof Refused ? own : null;
        if (no !== null) {
          refused ??= no;
          own = null;
        }
        if (own !== null && shape.length === 0) limit = OBJ_MAXDIMS;
        if (own !== null && own.ndim === 0) {
          // (x's own array without dimensions: its value; an item's, the item as it is)
          if (shape.length === 0) return toObj(own);
          own = null;
        }
        const items = own !== null || no !== null || (k > 0 && n < 0) ? null : bufferItems(v) !== null ? O.toArray(v) : userSeq(v);
        len = no !== null ? no.len : own !== null ? own.shape[0] : items === null ? -1 : items.length;
        if (own !== null) {
          (read ??= []).push([k, v]);
          level[k] = own;
          inArr[k] = 1;
          if (own.ndim > 1) views += len;
          else values += len;
        } else if (items !== null) {
          (read ??= []).push([k, v]);
          level[k] = items;
        }
      }
      if (len < 0 || (n >= 0 && len !== n)) {
        // (NumPy asks the objects of this depth after it for their arrays all the same: an __array__'s error stands)
        askArrays(level, inArr, k + 1, discovered, poll);
        // (the sequences read stay the elements they are)
        for (const [i, v0] of read ?? []) {
          level[i] = v0;
          inArr[i] = 0;
        }
        ok = false;
        break;
      }
      n = len;
    }
    if (!ok) {
      // (a discovered dtype: ragged data is NumPy's inhomogeneous-shape error; a given object dtype keeps its
      // differing sequences as elements). An item that was read is a sequence or an array
      if (discovered && (read !== null || some(nested))) inhomogeneous(shape.length, shape);
      cutArray();
      break;
    }
    if (refused !== null) throw refused.error;
    for (const [k, v0] of read ?? []) opened.set(v0, level[k]);
    shape.push(n);
    // (the next level has as many items as the array so far has elements: admitted as an object array before
    // it is built, so shared sublists, [x, x] nested, can't grow the walk past it; and the walk's own memory
    // with it, through the heap's admission: this level and the next alive together, OBJ_WALK_ITEM_BYTES an
    // item, OBJ_VIEW_BYTES for each view of an array it makes, OBJ_VALUE_BYTES for each value it takes from
    // one, and each new int a range makes (rangeItemBytes). A range's items are made here, after it)
    const count = prod(shape);
    admitObjects(shape);
    admitHeap(OBJ_WALK_ITEM_BYTES * (level.length + count) + OBJ_VIEW_BYTES * views + OBJ_VALUE_BYTES * values + rangeBytes, `making an object array of shape (${shape.join(", ")}${shape.length === 1 ? "," : ""}) from nested data`);
    const next: any[] = objRefs(shape), nextIn = new Uint8Array(count);
    let at = 0;
    for (const v of level) {
      if (anyArray(v)) {
        // (an object array the walk goes into: for a caller that discovers the data's dtype, as NumPy's)
        if (seen !== undefined && v instanceof ObjArray) seen.obj = true;
        // (a one-dimensional array's elements are taken as values, never as views; a larger one's parts are views)
        const st = v.strides[0];
        for (let i = 0; i < v.shape[0]; i++) {
          poll();
          if (v.ndim === 1) {
            nextIn[at] = 2;
            next[at++] = elemObj(v, v.offset + i * st);
          } else {
            nextIn[at] = 1;
            next[at++] = arrayItem(v, i);
          }
        }
      } else if (Array.isArray(v))
        for (let i = 0; i < v.length; i++) {
          poll();
          next[at++] = v[i];
        }
      else at = rangeInto(v, next, at, poll);
    }
    // An empty axis leaves no items to walk. Keep all subsequent axes
    // shared by the arrays before broadcasting into that common prefix.
    if (n === 0) {
      const f = level[0], start = shape.length - 1;
      if (anyArray(f)) {
        for (let i = 1; i < f.ndim; i++) {
          if (some((v) => !anyArray(v) || v.shape[i] !== f.shape[i])) break;
          if (shape.length >= limit) {
            if (discovered) tooDeep(limit);
            break;
          }
          shape.push(f.shape[i]);
        }
      }
      // (a discovered dtype: an array that doesn't fit what the items before it left is ragged data; an empty
      // sequence after arrays only ends the shape, NumPy's update_shape, and they are then broadcast)
      let end = 0;
      if (discovered && some((v) => {
        const e = start + (anyArray(v) ? v.ndim : 1);
        const ragged = end > 0 && anyArray(v) && (e !== end || v.shape.some((d: number, i: number) => i > 0 && d !== f.shape[i]));
        end = e;
        return ragged;
      })) inhomogeneous(shape.length, shape);
      if (some((v) => anyArray(v) && start + v.ndim > shape.length)) checkArrays(x, 0);
      break;
    }
    level = next;
    inArr = nextIn;
  }
  const out = objEmpty(shape);
  if (out.size > 0) {
    // (an element of an array the walk went into: its value; any other item itself, a 0-d array among the
    // data's items too, which NumPy keeps as an array). An array cut
    // above can broadcast to its own shorter prefix only for all ones.
    for (let k = 0; k < level.length; k++) {
      poll();
      const v = level[k];
      out.data[k] = inArr[k] === 1 && anyArray(v) ? elemObj(v, v.offset) : v;
    }
  } else if (shape.length === 0) out.data[0] = x;
  return out;
}
// (a list's or a range's length, never making a range's items: range(2**40) is refused by its length)
function seqLen(v: any): number {
  return Array.isArray(v) ? v.length : Number(v.length);
}
// (the heap each item of a range takes when it is made, bounded from its endpoints: a list's items already
// exist, but a range makes a new int for each. Measured Nov 24 2026 on Node 24 after a full GC, 16384 items:
// a BigInt is 16 bytes and 8 for each 64 bits (1040 at 8192 bits, 24 at 64), charged as 24 and 8 a digit; a
// number past V8's small integers (2**30) is a 16-byte heap number; a small one takes nothing)
function rangeItemBytes(r: any): number {
  const n = seqLen(r);
  if (n === 0) return 0;
  const big = (x: bigint) => (x < 0n ? -x : x);
  if (typeof r.start === "bigint") {
    const last = r.start + BigInt(n - 1) * r.step;
    const m = big(r.start) > big(last) ? big(r.start) : big(last);
    // (bits bounded by the hex digits, never below the true length)
    return 24 + 8 * Math.ceil((m.toString(16).length * 4) / 64);
  }
  const m = Math.max(Math.abs(r.start), Math.abs(r.start + (n - 1) * r.step));
  if (m <= 2 ** 30) return 0;
  if (m <= Number.MAX_SAFE_INTEGER) return 16;
  return 24 + 8 * Math.ceil(Math.log2(m + 1) / 64 + 1);
}
// (a range's items into out from at, polled: each as the int its iteration gives)
function rangeInto(r: any, out: any[], at: number, poll: () => void): number {
  const n = seqLen(r);
  if (typeof r.start === "bigint") for (let i = 0; i < n; i++) {
    poll();
    out[at++] = r.at(BigInt(i));
  }
  else for (let i = 0; i < n; i++) {
    poll();
    const v = r.start + i * r.step;
    out[at++] = Number.isSafeInteger(v) ? v : O.normBig(BigInt(r.start) + BigInt(i) * BigInt(r.step));
  }
  return at;
}
// (an array's i-th item along its first axis: a view, 0-d at the last axis)
function arrayItem(v: any, i: number): any {
  const nd = new NDArray(v.dt as DType, v.data, v.shape.slice(1), v.strides.slice(1), v.offset + i * v.strides[0], v.base ?? v);
  return v instanceof ObjArray ? objView(nd) : v instanceof StrArray ? strView(nd) : nd;
}
// astype(object) of a numeric or string array: each element as a Python object
function toObj(a: NDArray | StrArray, order = "C"): ObjArray {
  const out = objEmpty(a.shape), od = out.data;
  castLoop(a as NDArray, NO(out), order, (p, k) => (od[k] = elemObj(a, p)));
  return out;
}
// astype from an object array: object (a copy), a string dtype (each element
// as str gives it), or a number (each as int(), float(), complex() or bool()
// of it makes it, with Python's errors)
// (whether an object is a sequence that is no text: a list, an array with axes, a buffer, a class of its own)
const itemsOnly = (v: any): boolean => v !== null && typeof v === "object" && !(v instanceof Obj.FloatBox) && !strLike(v)
  && (Array.isArray(v) || (anyArray(v) ? v.ndim > 0 : isSeq(v) || bufferItems(v) !== null || seqLike(v)));
// (an object, an array of no dimensions the element it holds)
function unboxed0(v: any): any {
  while (anyArray(v) && v.ndim === 0) v = v instanceof ObjArray ? v.data[v.offset] : v instanceof StrArray ? strScalarOf(v.data[v.offset]) : pyScalarOf(v.dt, v.data, v.offset);
  return v;
}
// (its text as an element of a string array)
function objText(v: any): string {
  v = unboxed0(v);
  if (itemsOnly(v) || isRational(v)) raise(T.ValueError, "setting an array element with a sequence");
  return v instanceof Obj.PyBytes ? Ty.decode(v, "ascii") : strText(v);
}
// (the texts of an object array broadcast into the places given of d, as NumPy's cast: each asked for as it is stored,
// in the order of the places in memory. rest: d is what an index with arrays, the axes at.. of shape, will store, its
// first axes in C order, the others as the array assigned to and src have them in memory; where the slices leave one
// element (size 1), an array of one object is asked once)
function objTextInto(d: string[], shape: number[], strides: number[], offset: number, src: ObjArray, n: number, rest?: Rest, at = 0): void {
  if (prod(shape) === 0) {
    // (one text, for no places too, where no axis is left to the slices)
    if (rest && rest.size === 1 && src.ndim === 0) objText(src.data[src.offset]);
    return;
  }
  if (rest ? rest.size === 1 && src.size === 1 : src.ndim === 0) {
    const s = strStore(objText(src.data[src.offset]), n);
    return loop1(shape, strides, offset, (p) => (d[p] = s));
  }
  const from = bstrides(NO(src), shape), nf = rest ? shape.length - rest.strides.length : 0;
  const left = shape.map((_, i) => i).filter((i) => i < at || i >= at + nf), own = rest ? rest.strides : strides;
  const flat = (st: number[]) => st.map((x, k) => (shape[left[k]] === 1 ? 0 : x)), to = flat(own), by = flat(left.map((i) => from[i]));
  const inner = rest ? iterAxisOrder(left.length, [to, by]) : left.map((_, k) => k).sort((i, j) => Math.abs(to[i]) - Math.abs(to[j]) || j - i);
  const axes = [...Array.from({ length: nf }, (_, i) => at + i), ...inner.map((k) => left[k]).reverse()];
  const back = new Set(left.filter((_, k) => to[k] < 0 && (!rest || by[k] <= 0)));
  let q0 = src.offset;
  for (const i of back) {
    offset += (shape[i] - 1) * strides[i];
    q0 += (shape[i] - 1) * from[i];
  }
  const turned = (st: number[]) => axes.map((i) => (back.has(i) ? -st[i] : st[i]));
  loop2(axes.map((i) => shape[i]), turned(strides), offset, turned(from), q0, (p, q) => (d[p] = strStore(objText(src.data[q]), n)));
}
function objAstype(a: ObjArray, dtype: any, order = "K"): ObjArray | StrArray | NDArray {
  if (objSpec(dtype)) return objCopy(a, order);
  const sd = strSpec(dtype);
  if (sd !== null) {
    const vals: string[] = [];
    let width = 1;
    loop1(a.shape, a.strides, a.offset, (p) => {
      const v = a.data[p], s = objText(v);
      vals.push(s);
      // NumPy scalars supply their dtype's width, Python numbers their text.
      const dt = sd.n ? null : pyScalar(v, true)?.dt;
      if (!sd.n) width = Math.max(width, dt ? defaultLen(dt) : cpLen(anyArray(v) ? strText(v) : s));
    });
    const n = sd.n || width;
    const out = strEmpty(a.shape, sd.n ? sd : strDtype(n));
    castLoop(NO(a), N(out), order, (_, q, k) => (out.data[q] = strStore(vals[k], n)));
    return out;
  }
  const dt = toDtype(dtype);
  const out = empty(a.shape, dt), od = out.data;
  castLoop(NO(a), out, order, (p, k) => {
    let v = a.data[p];
    // (an array without dimensions among the objects: cast, as NumPy's setitem of one)
    if (anyArray(v) && v.ndim === 0 && dt.kind !== "b") {
      const c = v instanceof NDArray ? copy(v, dt) : ((v instanceof StrArray ? strAstype(v, dt) : objAstype(v, dt, "C")) as NDArray);
      if (dt.cplx) [od[2 * k], od[2 * k + 1]] = [c.data[0], c.data[1]];
      else od[k] = c.data[0];
      return;
    }
    if (anyArray(v) && v.ndim > 0) v = elementValue(dt, v);
    // (complex() takes no bytes: NumPy reads them as UTF-8 text)
    if (dt.cplx && v instanceof Obj.PyBytes && !(v instanceof Obj.PyByteArray)) v = Obj.callObj(Obj.getattr(v, "decode"), ["utf-8"]);
    if (dt.kind === "b") od[k] = O.truth(v) ? 1 : 0;
    else if (dt.kind === "u" && (isFloatScalar(v) || (v instanceof PyComplex && isNpComplex(v)))) od[k] = toNum(v, dt);
    // (a NumPy integer into an unsigned dtype: cast)
    else if (dt.kind === "u" && v instanceof Obj.PrimBox && scalarDt(Obj.typeOf(v))?.isInt) od[k] = wideItemTo(dt, scalarBig(pyScalar(v, true)!));
    else if (dt.isInt) {
      const w = pyScalar(Obj.callObj(T.int, [v]))!;
      checkWeak(dt, w);
      od[k] = castNum(dt, w.v);
    } else if (dt.cplx) {
      // (None: NaN in both parts, as NumPy's astype casts it)
      if (itemsOnly(v) && !ownConversion(dt, v)) notNumber(dt, v);
      const c = v === null ? new PyComplex(NaN, NaN) : (Obj.callObj(T.complex, [v]) as PyComplex);
      od[2 * k] = c.re;
      od[2 * k + 1] = c.im;
      if (fpWatch && dt === D.complex64) fpItem(v, [c.re, c.im]);
    } else {
      let value = NaN;
      try {
        if (v !== null) value = toNum(Obj.callObj(T.float, [v]));
      } catch (e) {
        if (Obj.isinstance(e, T.Exception) && itemsOnly(v)) raise(T.ValueError, "setting an array element with a sequence.");
        throw e;
      }
      if (fpWatch && dt === D.float32) fpItem(v, [value]);
      else if (strLike(v) || v instanceof Obj.PyBytes) floatCastOverflow(dt, value);
      od[k] = castNum(dt, value);
    }
  });
  return out;
}
// an operand of an object array's operation as an object array: one already,
// another array's elements, or any Python value (a sequence as np.array(x,
// dtype=object) makes it, its shape discovered (ragged data NumPy's
// ValueError, a range never made into a list there); anything else a 0-d
// element; a NumPy scalar a 0-d array of its dtype first, so the object loop
// sees the Python value its cast to object gives: np.int64(1) an int,
// np.str_('x') a str, as NumPy's). Data with a string among its elements,
// anywhere, is NumPy's
// asarray of it first, cast to object: a string array of the same elements
// (each its text with trailing NULs dropped, so np.str_('\0') and '\0' meet
// '' as '', a number its str: [1, np.str_('\0')] is ['1', '']), or the
// object array when other objects are among them. An object array anywhere
// in the data, a row or a 0-d one, makes NumPy's discovered dtype object, so
// its elements stay as they are: [a[0]] of an object array a keeps its ints
const objOperand = (v: any): ObjArray => {
  v = unflat(v);
  if (v instanceof ObjArray) return v;
  if (v instanceof NDArray || v instanceof StrArray) return toObj(v);
  const seen = { obj: false };
  const o = objFromPy(npScalarPlain(v), true, seen);
  if (seen.obj || !o.data.some(strLike) || o.data.some((e) => e instanceof ObjArray)) return o;
  const r: any = fromPy(o.data, null, undefined, true);
  return r instanceof StrArray ? toObj(strReshape(r, o.shape)) : o;
};
function npScalarPlain(v: any): any {
  if (v === null || typeof v !== "object") return v;
  if (strScalar !== null && v instanceof Obj.PrimBox && Obj.typeOf(v) === strScalar) return Obj.unbox(v);
  const w = pyScalar(v, true);
  if (w === null || w.dt === null) return v;
  if (w.dt.cplx) return new PyComplex(w.v, w.im ?? 0);
  if (w.dt.kind === "b") return w.v !== 0;
  if (w.dt.kind === "f") return O.mkfloat(w.v);
  return intOf(w.big ?? w.v);
}

function objGetitem(a: ObjArray, key: any): any {
  key = indexKey(key);
  const r = resolveIndex(NO(a), key);
  if ("view" in r) {
    // (an element is the object itself; a[...] stays an array, 0-d too, as NumPy's)
    const v = r.view;
    // (with a 0-d integer array among the indices a copy in order 'K', as NumPy's)
    return v.ndim === 0 && !hasEllipsis(key) ? v.data[v.offset] : r.scalarArr ? objCopy(objView(v), "K") : objView(v);
  }
  const out = objEmpty(r.shape);
  if (r.pick) gather(out.data, a.data, 1, r.pick);
  if (r.strides) out.strides = r.strides;
  if (r.block) return blockPlaced(out, r.block);
  return out.ndim === 0 && !hasEllipsis(key) ? out.data[0] : out;
}
function objSetitem(a: ObjArray, key: any, value: any) {
  writable(NO(a));
  key = indexKey(key);
  // (the value converted after the index, before an advanced index's arrays are bounded, as setitem's)
  let src: ObjArray | null = null, skip = false;
  // (the value converted with the target's object dtype, as NumPy's: ragged or deep sequences stay elements, no more
  // dimensions looked for than the part assigned to has; all of them for a mask over the whole array)
  const conv = (ndim: number): ObjArray => {
    if (src !== null) return src;
    const v = unflat(value);
    return (src = v instanceof ObjArray ? v : isRational(v) ? (fromPy(v, OBJ_DT, undefined, true) as any) : v instanceof NDArray || v instanceof StrArray ? toObj(v) : objFromPy(v, false, undefined, ndim));
  };
  const r = resolveIndex(NO(a), key, (shape, single) => (skip = fancyValueCheck(a.shape, single, shape, valueShape(value, () => conv(wholeMask(a.shape, single) ? OBJ_MAXDIMS : shape.length)))));
  // A single slot keeps the object itself. Ellipsis selects a 0-d view:
  // an ndarray (a .flat, an object with an array of its own) still broadcasts into it, but a Python sequence stays whole.
  if ("view" in r && r.view.ndim === 0) {
    const whole = !hasEllipsis(key);
    if (!whole && !anyArray(value)) {
      const own = value instanceof FlatIter ? unflat(value) : ownArray(value, false);
      if (own instanceof Refused) throw own.error;
      value = own ?? value;
      // (a Rational's array, broadcast: its element as Python's number)
      if (isRational(value)) value = npScalarPlain(value);
    }
    if (whole || !anyArray(value)) {
      a.data[r.view.offset] = value;
      return;
    }
  }
  if (skip) return;
  src = conv("view" in r ? r.view.ndim : r.shape.length);
  if (src.data === a.data) src = objCopy(src);
  src = objInto(src, "view" in r ? r.view.shape : r.shape);
  const d = a.data, sd = src.data;
  if ("view" in r) {
    const v = r.view;
    loop2(v.shape, v.strides, v.offset, bstrides(NO(src), v.shape), src.offset, (p, q) => (d[p] = sd[q]));
  } else if (r.pick) {
    const tmp = new Array(prod(r.shape));
    loop2(r.shape, r.strides ?? cStrides(r.shape), 0, bstrides(NO(src), r.shape), src.offset, (k, q) => (tmp[k] = sd[q]));
    scatter(d, tmp, 1, r.pick);
  }
}
function objTolist(a: ObjArray): any {
  if (a.ndim === 0) return a.data[a.offset];
  const rec = (dd: number, off: number): any[] => {
    const out = new Array(a.shape[dd]);
    for (let i = 0; i < a.shape[dd]; i++) out[i] = dd === a.ndim - 1 ? a.data[off + i * a.strides[dd]] : rec(dd + 1, off + i * a.strides[dd]);
    return out;
  };
  return rec(0, a.offset);
}

// The comparisons: each pair of elements by Python's own operator, broadcast,
// as a bool array (the result's truth, as NumPy's object loops take it)
const OBJ_CMP: Record<string, string> = { equal: "__eq__", not_equal: "__ne__", less: "__lt__", less_equal: "__le__", greater: "__gt__", greater_equal: "__ge__" };
// (an array of numbers as objects, in its own memory order; of strings, in C order)
const objOperandK = (v: any): ObjArray => {
  if (!(v instanceof NDArray) || v.isC()) return objOperand(v);
  const p = likePerm(v, "K"), C = p?.slice().reverse();
  if (C === undefined) return toObj(v);
  const r = toObj(transpose(v, C)), inv: number[] = [];
  C.forEach((ax, j) => (inv[ax] = j));
  return objView(transpose(NO(r), inv));
};
// (in the order NumPy's iterator visits them, the operands' memory order (order: found already), its result laid out so; where: a bool
// array, whose False elements are never compared)
function objCompare(op: string, a: ObjArray, o: any, flip = false, where: NDArray | null = null, order?: number[] | null): NDArray {
  const b = objOperandK(o);
  const wide = broadcastShapes(a.shape, b.shape), shape = where === null ? wide : broadcastShapes(wide, where.shape);
  const perm = order !== undefined ? order : ufuncPerm([NO(a), NO(b)], ufuncOrder), C = perm !== null && perm.length === shape.length ? perm.slice().reverse() : null;
  const out = C === null ? empty(shape, D.bool) : emptyInOrder(shape, D.bool, perm!), od = out.data, ad = a.data, bd = b.data, py = OBJ_CMP[op];
  const at = (v: number[]): number[] => (C === null ? v : C.map((i) => v[i]));
  let sel: Uint8Array | null = null;
  if (where !== null) {
    const m = (sel = new Uint8Array(out.size));
    loop1(at(shape), at(bstrides(where, shape)), where.offset, (p, k) => (m[k] = where.data[p] ? 1 : 0));
  }
  loop2(at(shape), at(bstrides(NO(a), shape)), a.offset, at(bstrides(NO(b), shape)), b.offset, (p, q, k) => {
    if (sel === null || sel[k]) od[k] = O.truth(flip ? O.richCompare(bd[q], ad[p], py) : O.richCompare(ad[p], bd[q], py)) ? 1 : 0;
  });
  return out;
}
// (a 0-d result is NumPy's scalar, np.True_ or np.False_)
const objCompareOut = (op: string, a: ObjArray, o: any, flip = false, where: NDArray | null = null, order?: number[] | null): any => {
  const r = objCompare(op, a, o, flip, where, order);
  return r.ndim === 0 ? pyScalarOf(D.bool, r.data, 0) : r;
};

// sort and argsort along an axis, by the elements' < and >: NumPy's introsort by default (not stable),
// or stable when asked (the next index breaks a tie); an element that doesn't compare raises Python's TypeError
function objLess(x: any, y: any): boolean {
  return O.truth(O.lt(x, y));
}
// NumPy's comparison of two objects (OBJECT_compare): -1 when x < y, else 1 when x > y, else 0
function objCmp(x: any, y: any): number {
  return objLess(x, y) ? -1 : O.truth(O.richCompare(x, y, "__gt__")) ? 1 : 0;
}
// NumPy's default sort of objects (npy_quicksort and npy_aquicksort, numpy/_core/src/npysort/
// quicksort_generic.cpp; Copyright (c) 2005-2025, NumPy Developers, BSD-3-Clause, see NOTICE.md): an introsort, median of three, insertion sort for 16 or fewer, a
// heapsort where the partitions go too deep. Not stable, so equal elements (1, 1.0, True) come out in
// NumPy's order only by following it step by step. With idx, the indices are sorted by v[idx[i]] and v
// stays; without it, v itself is sorted.
const OBJ_QS_SMALL = 15;
function objQuick(v: any[], idx: number[] | null) {
  const n = idx ? idx.length : v.length;
  const at = idx ? (i: number) => v[idx[i]] : (i: number) => v[i];
  const t: any[] = idx ?? v;
  const swap = (i: number, j: number) => {
    const s = t[i];
    t[i] = t[j];
    t[j] = s;
  };
  let pl = 0, pr = n - 1;
  const stack: number[] = [], depth: number[] = [];
  let cdepth = msb(n) * 2;
  for (;;) {
    if (cdepth < 0) objHeap(t, at, pl, pr - pl + 1);
    else {
      while (pr - pl > OBJ_QS_SMALL) {
        O.pollInterrupt();
        const pm = pl + ((pr - pl) >> 1);
        if (objCmp(at(pm), at(pl)) < 0) swap(pm, pl);
        if (objCmp(at(pr), at(pm)) < 0) swap(pr, pm);
        if (objCmp(at(pm), at(pl)) < 0) swap(pm, pl);
        const vp = at(pm);
        let pi = pl, pj = pr - 1;
        swap(pm, pj);
        for (;;) {
          do ++pi;
          while (objCmp(at(pi), vp) < 0 && pi < pj);
          do --pj;
          while (objCmp(vp, at(pj)) < 0 && pi < pj);
          if (pi >= pj) break;
          swap(pi, pj);
        }
        swap(pi, pr - 1);
        // (the larger partition onto the stack)
        if (pi - pl < pr - pi) {
          stack.push(pi + 1, pr);
          pr = pi - 1;
        } else {
          stack.push(pl, pi - 1);
          pl = pi + 1;
        }
        depth.push(--cdepth);
      }
      for (let pi = pl + 1; pi <= pr; pi++) {
        const ti = t[pi], vp = at(pi);
        let pj = pi;
        while (pj > pl && objCmp(vp, at(pj - 1)) < 0) {
          t[pj] = t[pj - 1];
          pj--;
        }
        t[pj] = ti;
      }
    }
    if (stack.length === 0) break;
    pr = stack.pop()!;
    pl = stack.pop()!;
    cdepth = depth.pop()!;
  }
}
// (npy_heapsort / npy_aheapsort, numpy/_core/src/npysort/heapsort.cpp, NumPy's BSD-3-Clause, see NOTICE.md:
// on t[start .. start + n), 1-based as theirs; at(i) reads t[i]'s element)
function objHeap(t: any[], at: (i: number) => any, start: number, n: number) {
  const b = start - 1;
  const sift = (l: number, m: number) => {
    const tmp = t[b + l], tv = at(b + l);
    let i = l, j = l << 1;
    while (j <= m) {
      if (j < m && objCmp(at(b + j), at(b + j + 1)) < 0) j++;
      if (objCmp(tv, at(b + j)) < 0) {
        t[b + i] = t[b + j];
        i = j;
        j += j;
      } else break;
    }
    t[b + i] = tmp;
  };
  for (let l = n >> 1; l > 0; l--) sift(l, n);
  for (; n > 1; ) {
    const tmp = t[b + n];
    t[b + n] = t[b + 1];
    t[b + 1] = tmp;
    n -= 1;
    sift(1, n);
  }
}
// (the index of the highest set bit, npy_get_msb)
function msb(n: number): number {
  let d = 0;
  while ((n = Math.floor(n / 2)) > 0) d++;
  return d;
}
function objSort(a: ObjArray, axis: number, arg: boolean, stable = false): NDArray | ObjArray {
  admitWork(a.size * (arg ? 24 : 16), arg ? "argsort" : "sort");
  const t = moveAxisToEnd(NO(a), axis);
  const n = t.shape[t.ndim - 1], st = t.strides[t.ndim - 1];
  const out: any = arg ? empty(t.shape, D.int64) : objEmpty(t.shape);
  const vals = new Array(n), idx = new Array(n);
  // (a stable sort: by NumPy's comparison, ties by position, as any stable sort orders them)
  const cmp = (i: number, j: number) => objCmp(vals[i], vals[j]) || i - j;
  loop1(t.shape.slice(0, -1), t.strides.slice(0, -1), t.offset, (base, k) => {
    for (let i = 0; i < n; i++) {
      vals[i] = t.data[base + i * st];
      idx[i] = i;
    }
    if (stable) idx.sort(cmp);
    else objQuick(vals, idx);
    for (let i = 0; i < n; i++) out.data[k * n + i] = arg ? idx[i] : vals[idx[i]];
  });
  const order = a.shape.map((_, i) => i).filter((i) => i !== axis);
  const inv = new Array(a.ndim);
  [...order, axis].forEach((src, dst) => (inv[src] = dst));
  return arg ? ascontig(transpose(out, inv)) : objCopy(objView(transpose(NO(out), inv)));
}
// unique: the sorted elements, each kept where it differs (!=) from the one before
function objUnique(a: ObjArray): ObjArray {
  const s = (objSort(objReshape(a, [a.size]), 0, false) as ObjArray).data;
  const u: any[] = [];
  for (const v of s) if (u.length === 0 || O.truth(O.richCompare(u[u.length - 1], v, "__ne__"))) u.push(v);
  const out = objEmpty([u.length]);
  for (let i = 0; i < u.length; i++) out.data[i] = u[i];
  return out;
}
function objWhere(c: NDArray, x: any, y: any): ObjArray {
  // NumPy scalars pass through their array dtype before the cast to
  // object, so the selected element is a Python scalar.
  const arm = (v: any) => isRational(v) ? objOperand(v) : pyScalar(v, true)?.dt ? toObj(fromPy(v)) : strLike(v) ? toObj(strScalarArray(v)) : objOperand(v);
  const X = arm(x), Y = arm(y);
  const shape = broadcastShapes(c.shape, X.shape, Y.shape);
  const out = objEmpty(shape), od = out.data;
  loop3(shape, bstrides(c, shape), c.offset, bstrides(NO(X), shape), X.offset, bstrides(NO(Y), shape), Y.offset, (pc, px, py, k) => (od[k] = c.data[pc] !== 0 ? X.data[px] : Y.data[py]));
  return out;
}
function objConcat(arrs: any[], axis: number): ObjArray {
  const os = arrs.map(objOperand);
  const nd = os[0].ndim;
  if (nd === 0) raise(T.ValueError, "zero-dimensional arrays cannot be concatenated");
  const ax = normAxis(axis, nd);
  concatShapes(os.map((a: ObjArray) => a.shape), ax);
  const shape = os[0].shape.slice();
  shape[ax] = os.reduce((s, a) => s + a.shape[ax], 0);
  const out = objEmpty(shape);
  let at = 0;
  for (const a of os) {
    const key = out.shape.map((_, d) => (d === ax ? new O.PySlice(at, at + a.shape[ax], null) : new O.PySlice(null, null, null)));
    objSetitem(out, tuple(key), a);
    at += a.shape[ax];
  }
  return out;
}
// (an object array of a shape, every element v)
// (src made ready to broadcast into shape, as NumPy's copyto and setitem: its leading length-1 axes beyond
// the target's dropped, and NumPy's error when the rest doesn't broadcast)
function objectBroadcast(src: number[], shape: number[]): number {
  let skip = 0;
  while (src.length - skip > shape.length && src[skip] === 1) skip++;
  const ss = skip ? src.slice(skip) : src, off = shape.length - ss.length;
  if (off < 0 || ss.some((n, i) => n !== 1 && n !== shape[off + i])) raise(T.ValueError, `could not broadcast input array from shape ${shapeStr(ss)} into shape ${shapeStr(shape)}`);
  return skip;
}
function objInto(src: ObjArray, shape: number[]): ObjArray {
  const skip = objectBroadcast(src.shape, shape);
  return !skip ? src : objView(new NDArray(src.dt as unknown as DType, src.data as any, src.shape.slice(skip), src.strides.slice(skip), src.offset, (src.base ?? src) as unknown as NDArray));
}
// (np.full with an object dtype: a sequence or array fill is converted as np.asarray converts it, then
// broadcast into the shape, NumPy's copyto; any other fill is every element)
function objFull(shape: number[], v: any): ObjArray {
  const a = objEmpty(shape);
  if (!anyArray(v) && !(isSeq(v) && !strLike(v))) {
    a.data.fill(v);
    return a;
  }
  const src = objInto(objOperand(v), shape), sd = src.data;
  loop2(shape, cStrides(shape), 0, bstrides(NO(src), shape), src.offset, (k, q) => (a.data[k] = sd[q]));
  return a;
}
// (the first element that is no number and no string, for NumPy's error where numbers are needed)
function firstNonNumber(x: any): any {
  const find = (v: any): any => {
    if (isSeq(v)) {
      for (const it of seqItems(v)) {
        const r = find(it);
        if (r !== undefined) return r;
      }
      return undefined;
    }
    if (anyArray(v)) return undefined;
    return pyScalar(v) === null && !strLike(v) ? v : undefined;
  };
  const r = find(x);
  return r === undefined ? x : r;
}
// (an object array's element as its repr shows it in an array: a list as list([...]), as NumPy's)
function objElemRepr(v: any): string {
  return Obj.typeOf(v) === T.list ? `list(${F.repr(v)})` : F.repr(v);
}

// NumPy's __array_function__ protocol for a lib/numpy function (numpy/_core/overrides.py's array_function_dispatch and
// arrayfunction_override.c, NumPy 2.5.1, BSD 3-Clause): the call's relevant arguments (those its dispatcher names, by
// parameter) whose type has __array_function__, an ndarray's the default, each type once, a subclass before its base
// class; each override called in turn with (the public function, those types, the call's own positional arguments,
// its keyword arguments) until one returns other than NotImplemented; none, NumPy's TypeError. No override among
// them: the function itself.  The wrapped function keeps the entry point's signature and defaults (numpy_fft's
// dispatchFFT, for one function's operands).
function arrayFunctionDispatch(fn: any, relevant: string[], label: string): any {
  const at = relevant.map((name) => fn.$sig.args.indexOf(name));
  const invoke = (pos: any[], names: string[], values: any[]) => {
    const bound = Obj.bindArgs(fn.__name__, fn.$sig, pos, names, values, wrapped);
    const candidates: { type: Obj.PyType; operand: any; method: any }[] = [];
    for (const i of at) {
      const operand = bound[i];
      if (operand == null) continue;
      const isArray = operand instanceof NDArray || operand instanceof StrArray || operand instanceof ObjArray;
      const type = Obj.typeOf(operand);
      // (a type already seen is skipped before its attribute is read, as NumPy's get_implementing_args_and_methods:
      // a descriptor's __get__ runs once per type)
      if (candidates.some((e) => e.type === type)) continue;
      // (the attribute of the type, as NumPy's PyArray_LookupSpecial reads it: a function as it is, a staticmethod's
      // function, a classmethod bound to the class, a property itself; then called with the operand and four more)
      const method = isArray || Obj.lookupType(type, "__array_function__") === undefined ? undefined : Obj.getattr(type, "__array_function__");
      if (method === undefined && !isArray) continue;
      const before = candidates.findIndex((e) => type.$mro.includes(e.type));
      candidates.splice(before < 0 ? candidates.length : before, 0, { type, operand, method });
    }
    if (!candidates.some((e) => e.method !== undefined)) return fn(...bound);
    const types = tuple(candidates.map((e) => e.type));
    const args = tuple(pos.slice());
    const kwargs = new Obj.PyDict();
    names.forEach((name, i) => Obj.dictSet(kwargs, name, values[i]));
    for (const { operand, method } of candidates) {
      // (an ndarray's default defers to the other types: they are no ndarray subclasses)
      if (method === undefined) continue;
      const result = Obj.callObj(method, [operand, wrapped, types, args, kwargs]);
      if (result !== NotImplemented) return result;
    }
    const namesText = candidates.map((e) => Obj.hooks.repr(e.type)).join(", ");
    return raise(T.TypeError, `no implementation found for '${label}' on types that implement __array_function__: [${namesText}]`);
  };
  const wrapped: any = (...pos: any[]) => invoke(pos, [], []);
  Object.assign(wrapped, fn);
  wrapped.$kw = invoke;
  wrapped.$kwPos = true;
  // (__wrapped__ the implementation, as functools.wraps sets it on NumPy's public function; its own attributes, not
  // the implementation's)
  wrapped.$attrs = new Map(fn.$attrs ?? []);
  wrapped.$attrs.set("__wrapped__", fn);
  return wrapped;
}

// A flatiter keeps the actual array (even when it is itself a view). Only
// conversion to an ndarray can take a read-only snapshot of a non-C array.
type FlatBase = NDArray | StrArray | ObjArray;
class FlatIter {
  index = 0;
  private readonly shape: number[];
  private origin = 0;
  // (shown: the array the iterator's base attribute gives, where the elements are those of it broadcast)
  constructor(readonly base: FlatBase, readonly shown: any = base) {
    this.shape = base.shape;
  }

  seek(index: number) {
    this.index = index;
    // A one-dimensional strided seek moves the data pointer but leaves
    // the coordinate at zero. Subsequent next() calls advance it.
    this.origin = this.shape.length === 1 && !this.base.isC() ? index : 0;
  }

  coords() {
    const a = this.base, coords = a.shape.map(() => 0);
    // Reshaping the base changes the number of coordinates exposed, but
    // the iterator still advances through the original dimensions.
    const shape = this.shape;
    let i = this.index - this.origin;
    // On exhaustion the first coordinate can run past the end. NumPy's
    // general strided loop (more than two axes) rolls all axes over.
    for (let d = shape.length - 1; d >= 0 && i; d--) {
      if (d < coords.length) coords[d] = d === 0 && (shape.length <= 2 || a.isC()) ? i : i % shape[d];
      i = Math.floor(i / shape[d]);
    }
    return tuple(coords.map(intOf));
  }

  // (a loop's next element, without a StopIteration made to end it)
  $next(): any {
    return this.index < this.base.size ? this.scalar(this.index++) : Obj.DONE;
  }

  scalar(i: number) {
    const a = this.base, p = a.shape.length === 1 ? a.offset + i * a.strides[0] : flatPos(a, i);
    return isO(a) ? a.data[p] : isS(a) ? strScalarOf(a.data[p]) : pyScalarOf(a.dt, a.data, p);
  }

  copy(): FlatBase {
    const out = cp(this.base);
    out.shape = [out.size];
    out.strides = [out.size ? 1 : 0];
    return out;
  }
}

// The iterator as an array: a view of a C-contiguous base, else a read-only
// copy. Anything else as it is, for a helper that takes any operand.
function flatArray(f: FlatIter): FlatBase {
  const a = f.base, contiguous = a.isC();
  const out = contiguous ? rs(a, [a.size]) : f.copy();
  if (!contiguous) out.ro = true;
  return out;
}
const nestedBufferType = (x: any): boolean => x !== null && typeof x === "object" && !(x instanceof Obj.FloatBox) && bufferItems(x) !== null;
const unflat = (x: any): any => (x instanceof FlatIter ? flatArray(x) : x);
// (an operand or a value: a .flat as its array, another sequence as its items)
// (a matrix or vector of Sage's makes its array itself, one of objects too)
const meetsNumPy = (x: any): boolean =>
  x !== null && typeof x === "object" && !anyArray(x) && x.$npscalar === undefined && Obj.lookupType(Obj.typeOf(x), "_meets_numpy") !== undefined;
const asOperand = (x: any): any =>
  x instanceof FlatIter ? flatArray(x)
  : meetsNumPy(x) ? ownArray(x, true)
  : otherSeqItems(x) ?? x;
// (a sequence of a class of Sage's: a vector, a partition)
const sageSeq = (o: any): boolean => {
  if (o === null || typeof o !== "object" || o instanceof NDArray || !(Array.isArray(o) ? (o as any).$cls !== undefined : isOtherSeq(o))) return false;
  return String(Obj.typeOf(o).$dict.get("__module__")).startsWith("_sage_");
};
// (an arithmetic operand: another sequence, a Sage one too, as the array NumPy makes of it, read once; one holding a
// Fraction, a Decimal or an element of a finite field an object array, whose loop is Python's operators, objArith)
// (and a list that holds a Rational or an int NumPy makes an object of: objects where one is past int64. A list no array is made of here stays as it is,
// refused later in the operation's words)
const holdsRational = (x: any, seen: Set<any>): boolean => {
  if (!Array.isArray(x)) return isRational(x) || objectInt(x);
  if (seen.has(x)) return false;
  seen.add(x);
  for (let i = 0; i < x.length; i++) if ((typeof x[i] === "object" && x[i] !== null && holdsRational(x[i], seen)) || objectInt(x[i])) return true;
  return false;
};
const rationalList = (x: any): any => {
  if (!Array.isArray(x) || !holdsRational(x, new Set())) return x;
  try {
    const r: any = fromPy(x, null, undefined, true);
    return r instanceof StrArray ? x : r;
  } catch (e) {
    if (!Obj.isinstance(e, T.Exception)) throw e;
    return x;
  }
};
// (an object with an array of its own, asked for it once: one of objects has the object loop)
const givesArray = (x: any): boolean => x !== null && typeof x === "object" && !anyArray(x) && !Array.isArray(x) && !(x instanceof Obj.FloatBox) && pyScalar(x, true) === null && !strLike(x) && arrayMethod(x) !== undefined;
const arithOperand = (x: any): any => {
  const own = asOperand(x);
  if (own === x && (sageSeq(x) || givesArray(x))) return fromPy(x, null, undefined, true);
  const v = rationalList(own);
  return Array.isArray(v) && v !== x ? fromPy(v, null, undefined, true) : v;
};
// (a list's items are those of the array NumPy makes of it: Python's numbers where that is one of numbers, so that a list
// of np.uint8 doesn't wrap; where no such array is held here, a list of Python's own numbers as it is)
const objSide = (x: any): ObjArray => {
  if (isS(x) && !x.isC()) {
    // (strings too in their memory order, the order the loop visits)
    const C = likePerm(N(x), "K")?.slice().reverse();
    if (C !== undefined) return objView(transpose(NO(toObj(strView(transpose(N(x), C)))), C.map((_, i) => C.indexOf(i))));
  }
  if (anyArray(x) || !isSeq(x)) return objOperandK(x);
  try {
    return objOperandK(fromPy(x, null, undefined, true));
  } catch (e) {
    const typed = (v: any): boolean => (Array.isArray(v) ? v.some(typed) : npScalarPlain(v) !== v);
    if (!Obj.isinstance(e, T.NotImplementedError) || typed(x)) throw e;
    return objOperandK(x);
  }
};
// The one elementwise loop of objects: f of the operands' elements at each place where a mask holds (everywhere without
// one), in the order NumPy's iterator visits them (ufuncPerm: the operands', out's and the mask's memory order), into
// out, an object array, or a new one laid out in that order, None at the places the mask leaves out. Elements before one
// that fails are written, as NumPy's; an operand that shares out's memory otherwise laid out is read before.
const eachPlace = (shape: number[], sts: number[][], offs: number[], f: (at: number[]) => void): void => {
  const n = prod(shape), nd = shape.length, m = sts.length, at = offs.slice(), idx = new Array(nd).fill(0);
  for (let k = 0; k < n; k++) {
    if ((k & 65535) === 65535) O.pollInterrupt();
    f(at);
    for (let d = nd - 1; d >= 0; d--) {
      if (++idx[d] < shape[d]) {
        for (let j = 0; j < m; j++) at[j] += sts[j][d];
        break;
      }
      idx[d] = 0;
      for (let j = 0; j < m; j++) at[j] -= sts[j][d] * (shape[d] - 1);
    }
  }
};
const overItself = (a: NDArray): boolean => {
  if (a.size < 2) return false;
  // (each axis steps past all the shorter ones: no place is met twice)
  let past = 0;
  if (a.shape.map((n, i) => [Math.abs(a.strides[i]), n]).filter(([, n]) => n > 1).sort((p, q) => p[0] - q[0]).every(([s, n]) => {
    const free = s > past;
    past += s * (n - 1);
    return free;
  })) return false;
  const seen = new Set<number>();
  let twice = false;
  loop1(a.shape, a.strides, a.offset, (p) => (twice ||= seen.size === seen.add(p).size));
  return twice;
};
const objEach = (f: (...v: any[]) => any, xs: ObjArray[], where: NDArray | null = null, out: ObjArray | null = null, order = "K"): ObjArray => {
  const arrs = [...xs.map(NO), ...(out === null ? [] : [NO(out)]), ...(where === null ? [] : [where])];
  const shape = broadcastShapes(...arrs.map((a) => a.shape)), perm = ufuncPerm(arrs, order);
  if (out !== null && (out.ndim !== shape.length || out.shape.some((n, i) => n !== shape[i]))) {
    raise(T.ValueError, `non-broadcastable output operand with shape ${shapeStr(out.shape)} doesn't match the broadcast shape ${shapeStr(shape)}`);
  }
  // (an out whose own elements lie over each other: every operand in its memory is read before)
  const over = out !== null && xs.some((x) => x.data === out.data) && overItself(NO(out));
  const X = xs.map((x) => (out !== null && x.data === out.data && !(!over && x.offset === out.offset && x.ndim === out.ndim && x.strides.every((s, i) => s === out.strides[i] && x.shape[i] === out.shape[i])) ? objCopy(x) : x));
  const r = out ?? (perm === null ? objEmpty(shape) : new ObjArray(OBJ_DT, objEmpty(shape).data, shape.slice(), stridesInOrder(shape, perm), 0, null));
  if (out === null && where !== null) r.data.fill(null);
  const C = perm === null ? shape.map((_, i) => i) : perm.slice().reverse(), rd = r.data, m = xs.length, wd = where?.data;
  const ops = [...X.map(NO), NO(r), ...(where === null ? [] : [where])], sts = ops.map((a) => {
    const st = bstrides(a, shape);
    return C.map((i) => st[i]);
  });
  const D0 = X[0].data, D1 = m > 1 ? X[1].data : D0;
  eachPlace(C.map((i) => shape[i]), sts, ops.map((a) => a.offset), (at) => {
    if (wd !== undefined && !wd[at[m + 1]]) return;
    rd[at[m]] = m === 1 ? f(D0[at[0]]) : m === 2 ? f(D0[at[0]], D1[at[1]]) : f(...X.map((x, i) => x.data[at[i]]));
  });
  return r;
};
// np.frompyfunc's call: f of the operands' elements, its answer (a tuple of them where many is set) put into each output,
// one given (an object array) or null for a new one; in objEach's order, shape the one all are broadcast to
const objCall = (f: any, xs: ObjArray[], outs: (ObjArray | null)[], many: boolean, name: string, where: NDArray | null, order: string): ObjArray[] => {
  const given = outs.filter((o) => o !== null) as ObjArray[], arrs = [...xs, ...given].map(NO).concat(where === null ? [] : [where]);
  const shape = broadcastShapes(...arrs.map((a) => a.shape)), perm = ufuncPerm(arrs, order), C = perm === null ? shape.map((_, i) => i) : perm.slice().reverse();
  const X = xs.map((x) => (given.some((o) => o.data === x.data && (overItself(NO(o)) || !(x.offset === o.offset && x.ndim === o.ndim
    && x.strides.every((s, i) => s === o.strides[i] && x.shape[i] === o.shape[i])))) ? objCopy(x) : x));
  const R = outs.map((o) => {
    if (o !== null) return o;
    const r = objEmpty(shape);
    if (perm !== null) r.strides = stridesInOrder(shape, perm);
    r.data.fill(null);
    return r;
  });
  const ops = [...X.map(NO), ...R.map(NO), ...(where === null ? [] : [where])], n = X.length, m = R.length;
  const sts = ops.map((a) => {
    const st = bstrides(a, shape);
    return C.map((i) => st[i]);
  });
  eachPlace(C.map((i) => shape[i]), sts, ops.map((a) => a.offset), (at) => {
    if (where !== null && !where.data[at[n + m]]) return;
    const r = Obj.callObj(f, X.map((x, i) => x.data[at[i]]));
    if (!many) return void (m && (R[0].data[at[n]] = r));
    if (!m) return;
    // (NumPy gives None in every output, the function's answer lost)
    if (!Array.isArray(r) || !Obj.isinstance(r, T.tuple) || r.length !== m) {
      raise(T.TypeError, `${name}: the function must return a tuple of its ${m} outputs, not ${Obj.isinstance(r, T.tuple) ? `one of ${(r as any).length}` : typeName(r)}`);
    }
    R.forEach((o, i) => (o.data[at[n + i]] = r[i]));
  });
  return R;
};
// (ufunc.reduceat of objects: along the last axis, each line's sections in turn, the lines in the order perm lists the
// other axes in)
const objSections = (f: (u: any, v: any) => any, a: ObjArray, from: number[], to: number[], lines: number[]): ObjArray => {
  const ax = a.ndim - 1, sa = a.strides[ax], out = objEmpty([...a.shape.slice(0, ax), from.length]), so = out.strides[ax];
  if (!from.length) return out;
  eachPlace(lines.map((i) => a.shape[i]), [a.strides, out.strides].map((st) => lines.map((i) => st[i])), [a.offset, 0], (at) => {
    for (let k = 0; k < from.length; k++) {
      let v = a.data[at[0] + from[k] * sa];
      for (let i = from[k] + 1; i < to[k]; i++) {
        if ((i & 65535) === 65535) O.pollInterrupt();
        v = f(v, a.data[at[0] + i * sa]);
      }
      out.data[at[1] + k * so] = v;
    }
  });
  return out;
};
const objArith = (x: any, y: any, f: (x: any, y: any) => any): ObjArray => objEach(f, [objSide(x), objSide(y)]);
// (a @ b of objects, each entry the sum of products by Python's operators; the shapes and their errors matmul's own)
const objMatmul = (x: any, y: any): any => {
  const X = objSide(x), Y = objSide(y), r = matmul(empty(X.shape, D.bool), empty(Y.shape, D.bool));
  const one = X.ndim === 1, last = Y.ndim === 1, m = X.shape[X.ndim - 1], n = one ? 1 : X.shape[X.ndim - 2], p = last ? 1 : Y.shape[Y.ndim - 1];
  const kx = X.strides[X.ndim - 1], ix = one ? 0 : X.strides[X.ndim - 2], ky = Y.strides[last ? 0 : Y.ndim - 2], jy = last ? 0 : Y.strides[Y.ndim - 1];
  const bx = { shape: one ? [] : X.shape.slice(0, -2), strides: one ? [] : X.strides.slice(0, -2) }, by = { shape: last ? [] : Y.shape.slice(0, -2), strides: last ? [] : Y.strides.slice(0, -2) };
  const batch = broadcastShapes(bx.shape, by.shape), B = (b: any) => bstrides({ ...b, ndim: b.shape.length } as NDArray, batch);
  const out = objEmpty(r instanceof NDArray ? r.shape : []);
  loop2(batch, B(bx), X.offset, B(by), Y.offset, (px, py, b) => {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < p; j++) {
        let s: any = 0;
        for (let k = 0; k < m; k++) {
          const v = objOp(X.data[px + i * ix + k * kx], Y.data[py + j * jy + k * ky], "mul");
          s = k === 0 ? v : O.binaryDunder(s, v, "add");
        }
        out.data[(b * n + i) * p + j] = s;
      }
    }
  });
  return one && last ? out.data[0] : out;
};
// (o in a @ o or o @ a, read once: another sequence as the array NumPy makes of it)
const matmulSeq = (o: any): any => (meetsNumPy(o) || sageSeq(o) || isOtherSeq(o) ? arithOperand(o) : matmulOperand(o, false));
const unsupportedInput = (op: string): never => raise(T.TypeError, `ufunc '${op}' not supported for the input types, and the inputs could not be safely coerced to any supported types according to the casting rule ''safe''`);
const noMethod = (op: string, x: any): never => raise(T.TypeError, `loop of ufunc does not support argument 0 of type ${typeName(x)} which has no callable ${op} method`);
// (a ufunc of one such object array: Python's operator or function, else the element's method of the ufunc's name)
const OBJ_UNARY: Record<string, (x: any) => any> = {
  negative: (x) => O.neg(x), positive: (x) => O.pos(x), absolute: (x) => Obj.callObj(Obj.getattr(Obj.hooks.importModule("builtins"), "abs"), [x]), square: (x) => O.binaryDunder(x, x, "mul"),
  reciprocal: (x) => objOp(1, x, "truediv"),
  invert: (x) => Obj.callObj(Obj.getattr(Obj.hooks.importModule("operator"), "invert"), [x]),
  logical_not: (x) => !O.truth(x),
  sign: (x) => (O.truth(O.richCompare(x, 0, "__lt__")) ? -1 : O.truth(O.richCompare(x, 0, "__gt__")) ? 1 : O.truth(O.richCompare(x, 0, "__eq__")) ? 0
    : raise(T.TypeError, "unorderable types for comparison")),
};
// (the logarithm of n/d, d > 0, as a double, within a few units in its last place, also where n/d itself is past the
// doubles: -Infinity of 0, NaN of a negative one)
const ratioLog = (n: bigint, d: bigint): number => {
  if (n <= 0n) return n === 0n ? -Infinity : NaN;
  // (p/q as m 2**-s, m of 64 bits or so)
  const parts = (p: bigint, q: bigint): [number, number] => {
    const s = 64 - 4 * (p.toString(16).length - q.toString(16).length);
    return [Number(s >= 0 ? (p << BigInt(s)) / q : p / (q << BigInt(-s))), s];
  };
  if (2n * n > d && n < 2n * d) {
    if (n === d) return 0;
    const [m, s] = parts(n > d ? n - d : d - n, d), t = m * 2 ** -s;
    return glibcLog1p(n > d ? t : -t);
  }
  const [m, s] = parts(n, d), v = m * 2 ** -s;
  return Number.isFinite(v) && v >= 2 ** -1022 ? glibcLog(v) : glibcLog(m) - s * Math.LN2;
};
// (np.log of objects, a Rational among them and the others real numbers: float64, where Sage's elements are symbolic;
// null for any other objects, whose loop is the elements' log method)
const rationalLog = (a: ObjArray): NDArray | null => {
  const vals: any[] = [];
  loop1(a.shape, a.strides, a.offset, (p) => vals.push(a.data[p]));
  // (beside an integer each element is exact: objUnaryFunction)
  if (!vals.some(isRational) || vals.some((x) => O.isPyInt(x) && typeof x !== "boolean")) return null;
  const out = empty(a.shape, D.float64);
  for (let k = 0; k < vals.length; k++) {
    const x = vals[k];
    let v: number;
    if (isRational(x)) v = ratioLog(BigInt(rationalPart(x, "numerator")), BigInt(rationalPart(x, "denominator")));
    else {
      const w = pyScalar(x, true);
      if (w === null || w.kind === "c") return null;
      v = w.kind === "f" ? glibcLog(w.v) : ratioLog(scalarBig(w), 1n);
      if (w.v !== w.v) { out.data[k] = v; continue; }
    }
    if (v === -Infinity) scalarStatus("divide", "log");
    else if (v !== v) scalarStatus("invalid", "log");
    out.data[k] = v;
  }
  return out;
};
// A ufunc whose loop is the elements' method, of numbers that have no such method: Sage 10.10 raises a TypeError, np.sin of
// [2^63, 1] say. The number itself where doubles hold it: the operands rounded to doubles, as a numeric array's are.
// Not of an integer past the doubles, whose infinity is another number; nor the sine, cosine or tangent of one a double
// only rounds, a number of another angle: the TypeError. null where the elements aren't all real numbers.
const numberUnary = (op: string, a: ObjArray): any => {
  const xs = objFloats(a, (x, w) => {
    if (!Number.isFinite(w.v) || (w.inexact && /^(sin|cos|tan)$/.test(op))) noMethod(op, x);
  });
  return xs === null ? null : unary(op, xs);
};
const SAGE_FUNCTIONS = new Set(["exp", "log", "sqrt"]);
const ownUnary = (op: string): boolean => OBJ_UNARY[op] !== undefined || /^(floor|ceil|trunc)$/.test(op);
const NO_OBJECT_LOOP = /^(is|signbit|spacing|float_power|copysign|nextafter|logaddexp2?|ldexp|heaviside)/;
// (the object loop's function of one element: Python's operator, else the element's method of the ufunc's name. In a
// session of Sage's, exp, log and sqrt of an integer or a Rational are Sage's own, exact, as Sage 10.10 prints them, and
// a number whose type has no such method, for which Sage raises a TypeError, gives its float64 value (numberUnary's))
const objUnaryFunction = (op: string): ((x: any) => any) => {
  if (NO_OBJECT_LOOP.test(op)) unsupportedInput(op);
  if (OBJ_UNARY[op] !== undefined) return OBJ_UNARY[op];
  if (/^(floor|ceil|trunc)$/.test(op)) return (x) => (O.isPyInt(x) && typeof x !== "boolean" ? x : Obj.callObj(Obj.getattr(Obj.hooks.importModule("math"), op), [x]));
  const sage = op !== "conjugate" && sageInts();
  return (x) => {
    if (sage && SAGE_FUNCTIONS.has(op) && typeof x !== "boolean" && (O.isPyInt(x) || isRational(x))) return Obj.callObj(sageGlobal(op), [x]);
    const m = Obj.getattr(x, op, NO_ATTR);
    if (m !== NO_ATTR) return Obj.callObj(m, []);
    const r = sage && typeof x !== "boolean" && !anyArray(x) && pyScalar(x, true) !== null ? numberUnary(op, objFull([], x)) : null;
    return r === null ? noMethod(op, x) : O.mkfloat(r.data[r.offset]);
  };
};
// (whether each element is computed by its own function: exp, log and sqrt, where an element is an integer or has the
// method. Else an array of numbers gives the float64 array)
const exactElements = (op: string, a: ObjArray): boolean => {
  let own = false;
  if (SAGE_FUNCTIONS.has(op)) loop1(a.shape, a.strides, a.offset, (p) => (own ||= (O.isPyInt(a.data[p]) && typeof a.data[p] !== "boolean") || Obj.getattr(a.data[p], op, NO_ATTR) !== NO_ATTR));
  return own;
};
const objUnary = (op: string, a: ObjArray): any => {
  if (!ownUnary(op) && op !== "conjugate" && (a.size || NO_OBJECT_LOOP.test(op)) && sageInts() && !exactElements(op, a)) {
    const r = numberUnary(op, a);
    if (r !== null) return r;
  }
  return objEach(objUnaryFunction(op), [a]);
};
// (of an int NumPy makes an object of: the object the loop gives)
const intUnary = (op: string, x: any): any => {
  const r = objUnary(op, objFromPy(x, true));
  return isO(r) ? r.data[r.offset] : ret0(r);
};
// ------------------------------------------------------------------ reductions of objects
// From NumPy's manual, "Universal functions (ufunc)": ufunc.reduce and ufunc.accumulate, and answers printed by
// NumPy 2.5.1. The first element, then the operator with each of the others in turn; an identity only for none.
const objPick = (max: boolean) => (u: any, v: any): any => (O.truth(max ? O.ge(u, v) : O.le(u, v)) ? u : v);
const objClip = (x: any, lo: any, hi: any): any => objPick(false)(objPick(true)(x, lo), hi);
// (the identities, given only where there is no element; the ufuncs not here have none)
const OBJ_IDENTITY = new Map<string, any>([["add", 0], ["multiply", 1], ["logical_or", false], ["logical_and", true], ["logical_xor", false], ["bitwise_or", 0], ["bitwise_xor", 0],
  ["bitwise_and", -1], ["hypot", 0], ["gcd", 0]]);
// The one reduction of objects, over the axes red: from start (NONE: from the first element, copied), then the operator
// with each of the others where the mask holds, in the order NumPy's iterator visits them (iterAxisOrder over the strides
// of the operand, out and the mask). Into an out of another dtype the partial results live in out: the first is cast into
// it and read back, and so are those of each buffer of NumPy's iterator (bufferPlan), whose length depends on the
// layout; castIn: the operand was no object array, so its elements go through a buffer too. The result is an object
// array, not yet written into out.
const NONE = {};
const objReduce = (f: (u: any, v: any) => any, name: string, a: ObjArray, red: number[], keepdims: boolean, start: any = NONE, mask: NDArray | null = null, out: any = null, castIn = false): ObjArray => {
  const nd = a.ndim, kept = a.shape.map((_, i) => i).filter((i) => !red.includes(i)), small = (st: number[]) => st.map((s, i) => (a.shape[i] === 1 ? 0 : s));
  // (a result's strides by the operand's axes, 0 along a reduced one)
  const along = (st: number[]): number[] => a.shape.map((_, i) => (red.includes(i) ? 0 : st[keepdims ? i : kept.indexOf(i)]));
  const perm = iterAxisOrder(nd, [a.strides, ...(out === null ? [] : [along(out.strides)]), ...(mask === null ? [] : [mask.strides])].map(small));
  const shape = keepdims ? a.shape.map((n, i) => (red.includes(i) ? 1 : n)) : kept.map((i) => a.shape[i]);
  const inner = keepdims ? perm : perm.filter((i) => !red.includes(i)).map((i) => kept.indexOf(i)), size = prod(shape);
  if (a.size === 0 && size > 0 && start === NONE) raise(T.ValueError, `zero-size array to reduction operation ${name} which has no identity`);
  const r = new ObjArray(OBJ_DT, objEmpty(shape).data, shape, stridesInOrder(shape, inner), 0, null), rd: any[] = r.data;
  const other = out !== null && !isO(out);
  let last = -1;
  const touched = new Set<number>(); // (the results of the buffer so far)
  const through = (all = false): void => {
    const at = all ? rd.map((_, j) => j) : [...touched];
    touched.clear();
    last = -1;
    if (!at.length) return;
    const v = toObj(objAstype(new ObjArray(OBJ_DT, at.map((j) => rd[j]), [at.length], [1], 0, null), out.dt) as any).data;
    at.forEach((j, i) => (rd[j] = v[i]));
  };
  rd.fill(start);
  if (start !== NONE && other && size > 0) through(true);
  const C = perm.slice().reverse(), rs = along(r.strides), sts = [a.strides, rs, ...(mask === null ? [] : [mask.strides])].map((st) => C.map((i) => st[i]));
  // (the elements visited, and how many there are when the buffer at hand ends)
  let k = 0, end = Infinity, nextEnd = (): number => Infinity;
  if (other && a.size > 0) {
    const os = small(along(out.strides)), as = small(a.strides), ms = mask === null ? null : small(mask.strides);
    const { dims, bufsize, core, odim } = bufferPlan(perm.map((i) => ({ n: a.shape[i], s: ms ? [os[i], as[i], ms[i]] : [os[i], as[i]] })), ms ? 3 : 2, [true, castIn, false], [red.length > 0, false, false]);
    nextEnd = () => k + Math.min(bufsize, core * (dims[odim].n - (Math.floor(k / core) % dims[odim].n)));
    end = nextEnd();
  }
  if (a.size > 0) eachPlace(C.map((i) => a.shape[i]), sts, [a.offset, 0, ...(mask === null ? [] : [mask.offset])], (at) => {
    const j = at[1], x = a.data[at[0]];
    if (mask === null || mask.data[at[2]]) {
      if (rd[j] !== NONE) {
        rd[j] = f(rd[j], x);
        if (other && j !== last) touched.add((last = j));
      }
      else if (other) rd[j] = toObj(objAstype(new ObjArray(OBJ_DT, [x], [], [], 0, null), out.dt) as any).data[0];
      else rd[j] = x;
    }
    if (++k === end) {
      through();
      end = nextEnd();
    }
  });
  return r;
};
// (the element of a result without dimensions)
const objValue = (r: any): any => (isO(r) && r.ndim === 0 ? r.data[r.offset] : r);
// (sum, prod, max and min of a whole object array, no start or mask given)
const objFold = (f: (u: any, v: any) => any, name: string, a: ObjArray, axis: any, keepdims: boolean, first = false): any => {
  const start = a.size === 0 && !first && OBJ_IDENTITY.has(name) ? OBJ_IDENTITY.get(name) : NONE;
  return objValue(objReduce(f, name, a, axesArg(axis, a.ndim) ?? a.shape.map((_, i) => i), keepdims, start));
};
const objAccumulate = (a: ObjArray, axis: any, f: (u: any, v: any) => any): ObjArray => {
  if (axis !== null) refuseBoolAxis(axis, "an integer is required for the axis");
  if (axis !== null) normAxis(intNum(axis), Math.max(a.ndim, 1));
  if (axis === null || a.ndim === 0) a = objReshape(a, [a.size]);
  const ax = axis === null ? 0 : normAxis(intNum(axis), a.ndim), n = a.shape[ax], perm = likePerm(NO(a), "K");
  const out = objEmpty(a.shape), od = out.data;
  if (perm !== null) out.strides = stridesInOrder(a.shape, perm);
  if (a.size === 0) return out;
  // (each line along the axis in turn, the lines in the memory order)
  const C = (perm === null ? a.shape.map((_, i) => i) : perm.slice().reverse()).filter((i) => i !== ax), sa = a.strides[ax], so = out.strides[ax];
  eachPlace(C.map((i) => a.shape[i]), [a.strides, out.strides].map((st) => C.map((i) => st[i])), [a.offset, 0], (at) => {
    let v = (od[at[1]] = a.data[at[0]]);
    for (let i = 1; i < n; i++) {
      if ((i & 65535) === 65535) O.pollInterrupt();
      v = od[at[1] + i * so] = f(v, a.data[at[0] + i * sa]);
    }
  });
  return out;
};
// (its elements' truth)
const objTruth = (a: ObjArray): NDArray => {
  const out = empty(a.shape, D.bool);
  loop1(a.shape, a.strides, a.offset, (p, k) => (out.data[k] = O.truth(a.data[p]) ? 1 : 0));
  return out;
};
const objArgPick = (a: ObjArray, axis: any, max: boolean): any => {
  if (axis !== null) refuseBoolAxis(axis, "an integer is required for the axis");
  if (axis === null || a.ndim === 0) a = objReshape(a, [a.size]);
  const ax = axis === null ? 0 : normAxis(intNum(axis), a.ndim), n = a.shape[ax];
  if (n === 0) raise(T.ValueError, `attempt to get ${max ? "argmax" : "argmin"} of an empty sequence`);
  const rest = a.shape.map((_, i) => i).filter((i) => i !== ax), v = transpose(NO(a), [...rest, ax]), out = empty(rest.map((i) => a.shape[i]), D.int64);
  let best: any;
  loop1(v.shape, v.strides, v.offset, (p, k) => {
    const x = a.data[p], i = k % n;
    if (i === 0 || O.truth(max ? O.gt(x, best) : O.lt(x, best))) {
      best = x;
      out.data[(k - i) / n] = i;
    }
  });
  return finish(out, axis, false);
};
// (a reduction's operand: objects where dtype=object is asked for, else those cast to the dtype given)
const reduced = (a: any, dtype: any): { a: any; dtype: any } => {
  if (dtype !== null && objSpec(dtype)) return { a: objOperand(anyArray(a) ? a : fromPy(a, null, undefined, true)), dtype: null };
  if (isO(a) && dtype !== null) return { a: objAstype(a, dtype), dtype };
  return { a, dtype };
};

function flatIndexWarning(): void {
  const msg = "Invalid non-array indices for iterator objects are deprecated and will be removed in a future version. (Deprecated NumPy 2.4)";
  Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, T.DeprecationWarning, 1]);
}

// Walk the selected logical indices in C order, without materializing the
// base or a range of its size. An integer array keeps its own shape.
function flatSelection(f: FlatIter, key: any, set = false) {
  const n = f.base.size;
  const tooMany = (d: number) => raise(T.IndexError, `too many indices for flat iterator: flat iterator is 1-dimensional, but ${d} were indexed`);
  // (a.flat = v's own index)
  if (key === Obj.Ellipsis) {
    f.seek(0);
    return { shape: [n], strides: [1], offset: 0 };
  }
  flatIndexCheck(f, key, set);
  if (Array.isArray(key) && (key as any).$t) key = key.length ? key[0] : Obj.Ellipsis;
  key = unflat(key);
  // (a list or tuple, and any other sequence, a range or a deque, or an object with __array__: seqIndex's reading of
  // one, its elements an array)
  const seq = seqIndex(key, 1);
  if (seq !== key || Array.isArray(key)) {
    key = anyArray(seq) ? seq : fromPy(seq, null, undefined, true);
    if (key.size === 0 && !key.dt.isInt && key.dt.kind !== "b") key = empty(key.shape, D.int64);
    if (key.dt.kind === "b") raise(T.IndexError, FLAT_BOOL);
    // NumPy 2.5 still casts a non-array list of floats (or complex numbers) to indices, with this warning.
    if (key.dt.kind === "f" || key.dt.cplx) {
      key = copy(key, D.int64);
      flatIndexWarning();
    }
  }
  const b = boolScalarIndex(key);
  if (b !== undefined) {
    // Only a Python bool or a 0-d array acts at the current cursor, without moving it.
    if (typeof key !== "boolean" && !(key instanceof NDArray)) raise(T.IndexError, FLAT_BOOL);
    const msg = "Indexing flat iterators with a 0-dimensional boolean index is deprecated and may be removed in a future version. (Deprecated NumPy 2.4)";
    Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, T.DeprecationWarning, 1]);
  }
  if (b !== undefined && b && set) return { shape: [1], strides: [1], offset: f.index, cursor: true };
  if (b !== undefined) return b ? itemIndex(f.index, n, null) : { shape: [0], strides: [1], offset: 0 };
  if (key instanceof NDArray && key.dt.kind === "b") {
    if (key.ndim > 1) tooMany(key.ndim);
    if (key.size && key.size !== n) raise(T.IndexError, `boolean index did not match indexed flat iterator along axis 0; size of axis is ${n} but size of corresponding boolean axis is ${key.size}`);
    f.seek(0);
    if (set) return { shape: key.shape, strides: key.strides, offset: key.offset, mask: key };
    const idx = nonzero(key)[0];
    return { shape: idx.shape, strides: idx.strides, offset: idx.offset, idx };
  }
  if (anyArray(key) && !key.dt.isInt) raise(T.IndexError, "arrays used as indices must be of integer (or boolean) type");
  // (one index that is no integer: int() of it, f[1.5] the element 1, as NumPy's flat iterators still take it)
  if (key !== Obj.Ellipsis && !(typeof key === "number" && Number.isInteger(key)) && !(key instanceof O.PySlice) && !anyArray(key)) {
    try {
      key = O.index(key);
    } catch (e) {
      if (!Obj.isinstance(e, T.TypeError)) throw e;
      try {
        key = Ty.intCall(key);
        flatIndexWarning();
      } catch (err) {
        if (!Obj.isinstance(err, T.TypeError) && !Obj.isinstance(err, T.ValueError)) throw err;
        raise(T.IndexError, "only integers, slices (`:`), ellipsis (`...`) and integer or boolean arrays are valid indices");
      }
    }
  }
  f.seek(0);
  if (key === Obj.Ellipsis) return { shape: [n], strides: [1], offset: 0 };
  if (key instanceof O.PySlice) {
    const [start, step, count] = longSliceNeeded(key, n) ? longSlice(key, n, 1) : O.sliceIndices(key, n);
    return { shape: [count], strides: [step], offset: start };
  }
  if (key instanceof NDArray) {
    if (!key.ndim) return itemIndex(key.data[key.offset], n, null);
    return { shape: key.shape, strides: key.strides, offset: key.offset, idx: key, fancy: true };
  }
  return itemIndex(key, n, null);
}

function flatGet(f: FlatIter, key: any) {
  const a = f.base, sel = flatSelection(f, key);
  if (typeof sel === "number") return f.scalar(sel);
  return a instanceof NDArray && isRawWide(a) ? keepWide([a], () => flatGather(a, sel)) : flatGather(a, sel);
}
function flatGather(a: FlatBase, sel: any) {
  const shape = sel.shape.slice();
  const out = isS(a) ? strEmpty(shape, a.dt) : isO(a) ? objEmpty(shape) : empty(shape, a.dt);
  // (integers in a buffer's own bytes read in bulk, where most are read; floats there by their raw words)
  if (rawBytes && a instanceof NDArray && a.data.raw) {
    const from = a.dt.isInt && 8 * prod(shape) >= a.size ? loopArray(a) : a;
    const [fd, w] = rawWords(a.dt, from.data), [td] = rawWords(a.dt, out.data), width = w * (a.dt.cplx ? 2 : 1);
    loop1(shape, sel.strides, sel.offset, (j, k) => {
      const p = flatPos(from, sel.idx ? itemIndex(sel.idx.data[j], a.size, null) : j);
      for (let i = 0; i < width; i++) td[width * k + i] = fd[width * p + i];
    });
    return out;
  }
  const src = f32Bits(a.data), dst = f32Bits(out.data);
  loop1(shape, sel.strides, sel.offset, (j, k) => {
    const p = flatPos(a, sel.idx ? itemIndex(sel.idx.data[j], a.size, null) : j);
    if (a.dt.cplx) {
      dst[2 * k] = src[2 * p];
      dst[2 * k + 1] = src[2 * p + 1];
    } else dst[k] = src[p];
  });
  return out;
}

// ------------------------------------------------------------------ the Python module

// np.searchsorted's index of x among the n values d[o + i * s], in sort order (a NaN after every other number, two
// NaNs tied), by the probes of NumPy 2.5.1's numeric binsearch (binsearch.cpp): the range halved, then one last
// comparison. On unsorted values or interior NaNs its index can differ from the bisect module's. n is below 2**31.
function searchF64(d: ArrayLike<number>, o: number, s: number, n: number, x: number, left: boolean): number {
  // (a NaN x: left before the first NaN met, right after everything; any other x: a NaN compares false, so stays after)
  const nan = x !== x;
  if (n === 0 || (nan && !left)) return n;
  let pos = 0, len = n | 0;
  if (nan) {
    while (len > 1) {
      const half = len >>> 1, y = d[o + (pos + half) * s];
      if (y === y) pos += half;
      len -= half;
    }
    const y = d[o + pos * s];
    return y === y ? pos + 1 : pos;
  }
  if (left) {
    while (len > 1) {
      const half = len >>> 1;
      if (d[o + (pos + half) * s] < x) pos += half;
      len -= half;
    }
    return d[o + pos * s] < x ? pos + 1 : pos;
  }
  while (len > 1) {
    const half = len >>> 1;
    if (d[o + (pos + half) * s] <= x) pos += half;
    len -= half;
  }
  return d[o + pos * s] <= x ? pos + 1 : pos;
}
newBuiltinModule("_numpy", (m) => {
  // (loaded here: a first use, deep in a recursion, has no room for it)
  const S = special();
  // (a lib/numpy function made to dispatch __array_function__ on its parameters named in relevant, a tuple of str;
  // label its name in NumPy's error, 'numpy.diff')
  m.array_function_dispatch = Obj.builtin((f: any, relevant: any, label: any) => {
    const names = O.toArray(relevant).map(String);
    if (f?.$sig == null || names.some((n: string) => !f.$sig.args.includes(n))) raise(T.TypeError, "array_function_dispatch: a Python function and names of its parameters are required");
    return arrayFunctionDispatch(f, names, String(label));
  }, "array_function_dispatch");
  const fn = (name: string, f: any, s: Obj.Signature | null = null) => (m[name] = Obj.builtin(f, name, s));
  // A list or tuple subclass may define either hook, unlike the exact builtins.
  const hookType = (v: any) => {
    if (v === null || typeof v !== "object" || pyScalar(v, true) !== null) return undefined;
    const t = Obj.typeOf(v);
    return t === T.list || t === T.tuple || t === A ? undefined : t;
  };
  const overrides = (v: any) => {
    const t = hookType(v);
    return t !== undefined && Obj.lookupType(t, "__array_ufunc__") !== undefined;
  };
  // (numpy's ufuncs ask this first, NEP 13)
  fn("_no_override", (...xs: any[]) => {
    for (const v of xs) if (overrides(v)) return false;
    return true;
  });
  // (whether a numpy.matrix is in a list or tuple of operands, or, nested, in one inside it)
  const holdsMatrix = (xs: any[], nested: boolean, depth: number): boolean => {
    for (const v of xs) {
      if (v === null || typeof v !== "object" || v instanceof NDArray) continue;
      if (Array.isArray(v)) {
        if (nested && depth < MAX_DIMS && holdsMatrix(v, nested, depth + 1)) return true;
      } else if (isMatrix(v)) return true;
    }
    return false;
  };
  fn("_holds_matrix", (xs: any, nested: any) => holdsMatrix(xs, nested === true, 0));
  // lib/numpy's _keeps_matrix: the Python function g, which a call without a numpy.matrix among its arguments skips for
  // f, called as it is (so such a call costs no tuple and dict of the arguments)
  fn("_matrix_or", (g: any, f: any, nested: any) => {
    const deep = nested === true;
    const w: any = (...a: any[]) => (holdsMatrix(a, deep, 0) ? g(...a) : f(...a));
    for (const k of Object.keys(g)) if (k !== "$kw" && k !== "$raw") w[k] = g[k];
    w.$kw = (pos: any[], names: string[], values: any[]) =>
      Obj.callKw(holdsMatrix(pos, deep, 0) || holdsMatrix(values, deep, 0) ? g : f, pos, names, values);
    w.$kwPos = true;
    return w;
  });
  const opt = (x: any) => (x === undefined ? null : x);
  // (np.seterr's 'invalid' mode, for the casts' warning)
  fn("_set_invalid_mode", (mode: any, divide: any, over: any, under: any) => {
    scalarModes.invalid = String(mode);
    scalarModes.divide = String(divide);
    scalarModes.over = String(over);
    scalarModes.under = String(under);
    printing = Object.values(scalarModes).includes("print");
    fpWatch = Object.values(scalarModes).some((m) => m !== "ignore" && m !== "warn");
    O.fpWatching.on = fpWatch;
    return null;
  });
  // (a ufunc call's errors: its operation, its name, its operands, its result, its where= mask, and _fp_mark before it)
  fn("_fp_check", (op: string, name: string, xs: any[], r: any, mask: any = null, since: any = null) => {
    const from: [number, number] = since ?? fpMark();
    if (op === "divmod") fpPairs(op, name, xs[0], xs[1], r, from);
    else fpCheck(op, name, unflat(xs[0]), xs.length > 1 ? unflat(xs[1]) : null, r, mask, from);
    return null;
  });
  fn("_fp_mark", () => tuple(fpMark()));
  fn("_fp_fold", (name: string, r: any, xs: any[]) => {
    fpFold(name, r, xs.map(unflat));
    return null;
  });
  // (f() and the errors found while it ran, for _fp_say: (kind, name) pairs, kind of name's if kind is given)
  // (casts: those "in cast" are reported at once)
  fn("_fp_catch", (f: any, casts: any = false) => {
    const [r, found] = fpCatch(() => Obj.callObj(f, []), O.truth(casts));
    return tuple([r, found.map((e) => tuple(e))]);
  });
  fn("_fp_say", (found: any[]) => {
    fpSay(found.map((e) => [e[0], e[1]]));
    return null;
  });
  // (an error found by lib/numpy: true, it is kept with those of the operation at work; false, there is none)
  fn("_fp_note", (kind: any, name: string) => {
    if (fpHeld === null) return false;
    scalarStatus(kind, name);
    return true;
  });
  fn("_fp_cast", (x: any, r: any, name: string) => {
    fpCast(x, r, name);
    return null;
  });
  fn("_fp_overlaps", (a: any, o: any, same = false) => fpOverlaps(a, o, same));
  fn("_fp_products", (name: string, a: any, b: any, r: any, dot: any = false) => {
    const x = asarray(a), y = asarray(b);
    // (objects raise their own errors)
    if (!(x instanceof ObjArray) && !(y instanceof ObjArray)) fpProducts(name, x, y, asarray(r), O.truth(dot));
    return null;
  });
  // (the name a cast's warning gives its operation; returns the one it replaces)
  fn("_cast_label", (name: any) => {
    const old = castLabel;
    castLabel = String(name);
    return old;
  });

  // dtype
  fn("_scalar_layout", scalarLayout);
  fn("_dtype_spelling", dtypeSpelling);
  // A pickle names a dtype by dtype('f8', False, True) and then tells it its byte order, which would change the one
  // object every array of that type has. What the call gives is an object of its own that reads as that dtype, and
  // stands for it wherever a dtype is asked for (settled).
  type AnyDType = DType | StrDType | ObjDType;
  const unsettled = (dt: AnyDType): AnyDType => {
    const d = Object.create(dt);
    STANDS_FOR.set(d, dt);
    return d;
  };
  const makeDtype = (pos: any[], names: string[] = [], values: any[] = []) => dtypeScope(() => {
    const [spec, align = false, copy = false, metadata] = pos.length === 1 && !names.length ? pos :
      constructorArgs("dtype", ["dtype", "align", "copy", "metadata"], pos, names, values);
    // (even a scalar dtype validates align before interpreting the spec)
    if (typeof align !== "boolean" && typeDtypes.get(Obj.typeOf(align)) !== D.bool) {
      const category = Obj.getattr(Obj.hooks.importModule("numpy.exceptions"), "VisibleDeprecationWarning");
      const msg = "dtype(): align should be passed as Python or NumPy boolean but got `align=" + F.repr(align) +
        "`. Did you mean to pass a tuple to create a subarray type? (Deprecated NumPy 2.4)";
      Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, category, 1]);
    }
    const aligned = O.truth(align);
    const x = dtypeSpelling(spec);
    if (metadata !== undefined && !(metadata instanceof Obj.PyDict)) raise(T.TypeError, `dtype() argument 4 must be dict, not ${metadata === null ? "None" : typeName(metadata)}`);
    if (aligned && compoundSpec(x)) refuseCompound(x, true);
    const dt = anySpec(x);
    // (as a pickle calls it, dtype('f8', False, True): __setstate__ then gives the byte order)
    if (pos.length === 3 && copy === true) return unsettled(dt);
    if (O.truth(copy) || metadata !== undefined) raise(T.NotImplementedError, "dtype with copy=True or metadata is not supported yet");
    return dt;
  });
  const DT = Ty.builtinTypeFor("dtype", DType, "numpy", (...pos: any[]) => makeDtype(pos));
  DT.$kw = makeDtype;
  Ty.bindClass(StrDType, DT);
  Ty.bindClass(ObjDType, DT);
  const DM = (name: string, f: any) => Ty.method(DT, name, f);
  Ty.getset(DT, "name", (d: DType) => d.name);
  Ty.getset(DT, "kind", (d: DType) => d.kind);
  Ty.getset(DT, "char", (d: DType) => d.char);
  Ty.getset(DT, "num", typeNum);
  Ty.getset(DT, "byteorder", (d: DType | StrDType | ObjDType) => d.itemsize === 1 || d.kind === "O" ? "|" : "=");
  Ty.getset(DT, "itemsize", (d: DType) => d.itemsize);
  // (no structured dtypes here: every dtype is plain, so no field names and no fields, None as NumPy's)
  Ty.getset(DT, "names", (_d: DType) => null);
  Ty.getset(DT, "fields", (_d: DType) => null);
  Ty.getset(DT, "type", (d: DType) => (d instanceof StrDType ? strScalar : (d as unknown) instanceof ObjDType ? objScalarType : scalarCtors[scalarName(d)] ?? null));
  // (the array-protocol type string: a string dtype's '<U3', object's '|O', a number's byte order, kind and size,
  // '|' where one byte has no order: '|b1', '|i1', '<f8')
  Ty.getset(DT, "str", (d: DType) => d instanceof DType ? dtypeCode(d) : (d as any).str);
  Ty.getset(DT, "byteorder", (d: DType) => d.itemsize === 1 || (d as any) instanceof ObjDType ? "|" : d.order ?? "=");
  Ty.getset(DT, "isnative", (d: DType) => d.order !== ">");
  DM("newbyteorder", newByteOrder);
  DM("__repr__", (d: DType) => d instanceof StrDType ? `dtype('${d.n ? d.str : "<U"}')` : (d as any) instanceof ObjDType ? "dtype('O')" : `dtype('${d.order === "=" ? d.name : dtypeCode(d)}')`);
  DM("__str__", (d: DType) => d instanceof StrDType ? d.str : d.order === ">" ? dtypeCode(d) : d.name);
  // (as NumPy's arraydescr_richcompare: the other converted once, any error from that (a class's dtype attribute
  // that is no dtype, a refusal) unequal)
  // (NumPy 2.5.1's arraydescr_reduce: the kind and size, then the version and byte order; the rest is a structured
  // dtype's, and for a string its size again)
  DM("__reduce__", (d0: AnyDType) => {
    const d = settled(d0), text = d instanceof StrDType;
    const order = d instanceof ObjDType || (!text && d.itemsize === 1) ? "|" : (d as any).order === ">" ? ">" : "<";
    const spec = text ? `U${d.n}` : d instanceof ObjDType ? "O8" : `${d.kind}${d.itemsize}`;
    return tuple([DT, tuple([spec, false, true]), tuple([3, order, null, null, null, text ? d.itemsize : -1, text ? 4 : -1, text ? 8 : d instanceof ObjDType ? 63 : 0])]);
  });
  DM("__reduce_ex__", (d: any, _protocol: any) => Obj.callObj(Obj.getattr(d, "__reduce__"), []));
  DM("__setstate__", (d: any, state: any) => {
    const parts = Array.isArray(state) && (state as any).$t === true ? state : [];
    if (parts.length < 5 || parts.length > 9) raise(T.ValueError, "Invalid state while unpickling. Is the pickle corrupted or created with a newer NumPy version?");
    // (version 0 had the byte order first; 4 is 3 with the metadata after it)
    const version = parts.length === 5 ? 0 : O.index(parts[0]);
    if (version < 0 || version > 4) raise(T.ValueError, `can't handle version ${version} of numpy.dtype pickle`);
    const order = parts.length === 5 ? parts[0] : parts[1], metadata = parts[8];
    if (metadata instanceof Obj.PyDict ? metadata.$m.size : metadata !== undefined && metadata !== null) raise(T.NotImplementedError, `this pickle's dtype has metadata, ${F.repr(metadata)}, which is not in Sagebrush yet: in NumPy, pickle the array without it, as a.astype(a.dtype.str)`);
    if (order !== "<" && order !== ">" && order !== "|" && order !== "=") raise(T.ValueError, `dtype.__setstate__(): ${F.repr(order)} is no byte order`);
    const was = settled(d);
    if (was instanceof StrDType) {
      // (strings are held in the machine's order: the array read with it turns its bytes)
      if (order === ">") STANDS_FOR.has(d) ? Object.defineProperty(d, "order", { value: ">" }) : raise(T.NotImplementedError, "dtype.__setstate__(): a dtype here can't be changed");
      return null;
    }
    const now = order === "|" || was instanceof ObjDType ? was : withOrder(was as DType, order === ">" ? ">" : "=");
    if (now === was || dtypeCode(now) === dtypeCode(was as DType)) return null;
    if (!STANDS_FOR.has(d)) raise(T.NotImplementedError, "dtype.__setstate__(): a dtype here can't be changed; newbyteorder gives another");
    Object.setPrototypeOf(d, now);
    STANDS_FOR.set(d, now);
    return null;
  });
  DM("__copy__", (d: any) => settled(d));
  DM("__deepcopy__", (d: any, _memo: any) => settled(d));
  const dtypeEq = (d: any, o: any): boolean =>
    dtypeScope(() => {
      let s: DType | StrDType | ObjDType;
      try {
        s = anySpec(o);
      } catch {
        return false;
      }
      if (d instanceof ObjDType) return s instanceof ObjDType;
      if (d instanceof StrDType) return s instanceof StrDType && s.n === d.n;
      return s === d || (s instanceof DType && d instanceof DType && dtypeCode(s) === dtypeCode(d));
    });
  // (an array answers for each of its values)
  DM("__eq__", (d: DType, o: any) => (anyArray(o) ? NotImplemented : dtypeEq(d, o)));
  DM("__ne__", (d: DType, o: any) => (anyArray(o) ? NotImplemented : !dtypeEq(d, o)));
  DM("__hash__", (d: DType) => O.hashAny(d.name));
  // (each dtype's own class, a subclass of np.dtype from numpy.dtypes, as NumPy 2's: type(np.dtype('f8')) is
  // numpy.dtypes.Float64DType; calling one without arguments gives its dtype, StrDType(n) gives '<Un')
  const dtClass = (name: string, call: (...a: any[]) => any) => Obj.builtinType(name, [DT], call, "numpy.dtypes");
  const noArgs = (d: any) => (...a: any[]) => (a.length ? raise(T.TypeError, "currently only the no-argument instantiation is supported; use `np.dtype` instead.") : d);
  for (const k of Object.keys(D)) {
    const name = k === "longlong" ? "LongLong" : k === "ulonglong" ? "ULongLong" :
      k === "bool" ? "Bool" : k[0] === "u" ? "UInt" + k.slice(4) : k[0].toUpperCase() + k.slice(1);
    Object.defineProperty(D[k], "$cls", { value: dtClass(name + "DType", noArgs(D[k])), enumerable: false });
  }
  Ty.bindClass(StrDType, dtClass("StrDType", (...a: any[]) => {
    if (a.length !== 1) raise(T.TypeError, `function takes exactly 1 positional argument (${a.length} given)`);
    return strDtype(Number(O.index(a[0])));
  }));
  Ty.bindClass(ObjDType, dtClass("ObjectDType", noArgs(OBJ_DT)));
  m.dtype = DT;
  for (const k of Object.keys(D)) m["dtype_" + k] = D[k];

  // ndarray
  const A = Ty.builtinTypeFor("ndarray", NDArray, "numpy", ndarrayCtor);
  const ctorSig = Obj.sig(["shape", "dtype", "buffer", "offset", "strides", "order"]);
  A.$kw = (pos, names, values) => {
    for (const name of names) {
      const i = ctorSig.args.indexOf(name);
      if (i >= 0 && i < pos.length) raise(T.TypeError, `argument for ndarray() given by name ('${name}') and position (${i + 1})`);
    }
    return ndarrayCtor(...Obj.bindArgs("ndarray", ctorSig, pos, names, values));
  };
  const M = (name: string, f: any, s: Obj.Signature | null = null) => Ty.method(A, name, f, s);
  Ty.bindClass(StrArray, A);
  Ty.bindClass(ObjArray, A);
  // (setting the shape: NumPy's reshape in C order, its checks on the exact dimensions and its strides, and never a
  // copy: where one would be needed, NumPy's AttributeError)
  Ty.getset(A, "shape", (a: NDArray) => tuple(a.shape.map(intOf)), (a: NDArray, v: any) => {
    const dims = shapeBig(v);
    const noCopy = (): NDArray => raise(T.AttributeError, "Incompatible shape for in-place modification. Use `.reshape()` to make a copy with the desired shape.");
    const r = reshapeNp(a, reshapeCheck(a.shape, a.dt.itemsize, dims), "C", 0, noCopy, true, dims);
    a.shape = r.shape;
    a.strides = r.strides;
  });
  Ty.getset(A, "ndim", (a: NDArray) => a.ndim);
  // (the element count exactly, past 2**53 too: a broadcast view's shape can multiply beyond a double's integers)
  Ty.getset(A, "size", (a: NDArray) => exactCount(a.shape, 1));
  Ty.getset(A, "dtype", (a: NDArray) => a.dt);
  Ty.getset(A, "device", () => "cpu");
  Ty.getset(A, "itemsize", (a: NDArray) => a.dt.itemsize);
  Ty.getset(A, "nbytes", (a: NDArray) => exactCount(a.shape, a.dt.itemsize));
  // (exact: a stride past 2**53 from its exact value (keepExact), else refused, never rounded)
  Ty.getset(A, "strides", (a: NDArray) => {
    const ex: bigint[] | undefined = (a.strides as any).exact, isz = BigInt(a.dt.itemsize);
    return tuple(a.strides.map((s, i) => {
      // (bytes in intp, wrapping past 64 bits, as NumPy's)
      if (Number.isSafeInteger(s * a.dt.itemsize)) return O.normBig(BigInt(s * a.dt.itemsize));
      if (ex !== undefined) return O.normBig(BigInt.asIntN(64, ex[i] * isz));
      if (ROUNDED_STRIDES.has(a.data)) raise(T.NotImplementedError, "a stride past 2**53, which a double may not hold exactly, is not supported yet (the int64 storage project, #2637)");
      return O.normBig(BigInt.asIntN(64, BigInt(s) * isz));
    }));
  });
  Ty.getset(A, "T", (a: NDArray) => tr(a, null));
  Ty.getset(A, "mT", (a: NDArray) => {
    if (a.ndim < 2) raise(T.ValueError, "matrix transpose with ndim < 2 is undefined");
    return tr(a, [...a.shape.keys()].map((i) => (i === a.ndim - 1 ? a.ndim - 2 : i === a.ndim - 2 ? a.ndim - 1 : i)));
  });
  Ty.getset(A, "base", (a: NDArray) => a.base ?? a.bufBase);
  Ty.getset(A, "flags", (a: NDArray) => new FlagsObj(a));
  M("setflags", (a: NDArray, write: any = null, align: any = null, uic: any = null) => {
    if (uic !== null && uic !== undefined && O.truth(uic)) raise(T.ValueError, "cannot set WRITEBACKIFCOPY flag to True");
    if (align !== null && align !== undefined) setAligned(a, O.truth(align));
    if (write !== null && write !== undefined) setWriteable(a, O.truth(write));
    return null;
  }, Obj.sig(["self", "write", "align", "uic"]));
  const FT = Ty.builtinTypeFor("flagsobj", FlagsObj, "numpy", () => raise(T.TypeError, "cannot create 'numpy.flagsobj' instances"));
  const FM = (name: string, f: any) => Ty.method(FT, name, f);
  // (each flag: its attribute, its keys, and its value)
  // (each flag from the snapshot's bits n)
  const has = (n: number, bit: number) => (n & bit) !== 0;
  const writeFlag = (n: number) => {
    if (has(n, F_WARN)) {
      const msg = "future versions will not create a writeable array from broadcast_array. Set the writable flag explicitly to avoid this warning.";
      Obj.callObj(Obj.getattr(Obj.hooks.importModule("warnings"), "warn"), [msg, T.FutureWarning, 1]);
    }
    return has(n, F_WRITE);
  };
  const FLAG: [string, string[], (n: number) => boolean][] = [
    ["c_contiguous", ["C", "CONTIGUOUS", "C_CONTIGUOUS"], (n) => has(n, F_C)],
    ["f_contiguous", ["F", "FORTRAN", "F_CONTIGUOUS"], (n) => has(n, F_F)],
    ["owndata", ["O", "OWNDATA"], (n) => has(n, F_OWN)],
    ["writeable", ["W", "WRITEABLE"], writeFlag],
    ["aligned", ["A", "ALIGNED"], (n) => has(n, F_ALIGNED)],
    ["writebackifcopy", ["X", "WRITEBACKIFCOPY"], () => false],
    ["fnc", ["FNC"], (n) => has(n, F_F) && !has(n, F_C)],
    ["forc", ["FORC"], (n) => has(n, F_F) || has(n, F_C)],
    ["behaved", ["B", "BEHAVED"], (n) => has(n, F_ALIGNED) && writeFlag(n)],
    ["carray", ["CA", "CARRAY"], (n) => writeFlag(n) && has(n, F_C) && has(n, F_ALIGNED)],
    // (NumPy's farray: any of F, aligned, writeable, and not C contiguous)
    ["farray", ["FA", "FARRAY"], (n) => (n & (F_F | F_ALIGNED | F_WRITE)) !== 0 && !has(n, F_C)],
  ];
  const setFlag = (a: NDArray, name: string, v: any) => {
    if (name === "writeable") setWriteable(a, O.truth(v));
    else if (name === "aligned") setAligned(a, O.truth(v));
    else if (O.truth(v)) raise(T.ValueError, "cannot set WRITEBACKIFCOPY flag to True");
  };
  for (const [name, , get] of FLAG) {
    const settable = name === "writeable" || name === "aligned" || name === "writebackifcopy";
    Ty.getset(FT, name, (f: FlagsObj) => get(f.num), settable ? (f: FlagsObj, v: any) => setFlag(f.a, name, v) : () => raise(T.AttributeError, `attribute '${name}' of 'numpy._core.multiarray.flagsobj' objects is not writable`));
  }
  Ty.getset(FT, "num", (f: FlagsObj) => f.num);
  const keyOf = (k: any): [string, (n: number) => boolean] | undefined => {
    if (typeof k !== "string") return undefined;
    for (const [name, keys, get] of FLAG) if (keys.includes(k)) return [name, get];
    return undefined;
  };
  FM("__getitem__", (f: FlagsObj, k: any) => {
    const hit = keyOf(k);
    if (hit === undefined) throw T.KeyError("Unknown flag");
    return hit[1](f.num);
  });
  FM("__setitem__", (f: FlagsObj, k: any, v: any) => {
    const hit = keyOf(k);
    if (hit === undefined || !["writeable", "aligned", "writebackifcopy"].includes(hit[0])) throw T.KeyError("Unknown flag");
    setFlag(f.a, hit[0], v);
    return null;
  });
  const flagsText = (f: FlagsObj) =>
    ["C_CONTIGUOUS", "F_CONTIGUOUS", "OWNDATA", "WRITEABLE", "ALIGNED", "WRITEBACKIFCOPY"]
      .map((k, i) => k === "WRITEABLE" && has(f.num, F_WARN) ? "  WRITEABLE : True  (with WARN_ON_WRITE=True)"
        : `  ${k} : ${FLAG[i][2](f.num) ? "True" : "False"}`).join("\n") + "\n";
  FM("__repr__", flagsText);
  FM("__str__", flagsText);
  FM("__eq__", (f: FlagsObj, g: any) => (g instanceof FlagsObj ? f.num === g.num : Obj.NotImplemented));
  Ty.getset(A, "real", (a: NDArray) => (isO(a) ? objRefuse() : realPart(a)), (a: NDArray, v: any) => (isS(a) ? strRefuse() : isO(a) ? objRefuse() : assign(realPart(a), asarray(v))));
  Ty.getset(A, "imag", (a: NDArray) => imagPart(a), (a: NDArray, v: any) => assign(imagPart(a), asarray(v)));
  const FI = Ty.builtinTypeFor("flatiter", FlatIter, "numpy", () => raise(T.TypeError, "cannot create 'numpy.flatiter' instances"));
  m.flatiter = FI;
  FI.$dict.set("__hash__", null);
  FI.$dict.set("__reversed__", null);
  Ty.getset(FI, "base", (f: FlatIter) => f.shown);
  Ty.getset(FI, "index", (f: FlatIter) => intOf(f.index));
  Ty.getset(FI, "coords", (f: FlatIter) => f.coords());
  Ty.method(FI, "__len__", (f: FlatIter) => intOf(f.base.size));
  Ty.method(FI, "__iter__", (f: FlatIter) => f);
  Ty.method(FI, "__next__", (f: FlatIter) => f.index < f.base.size ? f.scalar(f.index++) : raise(T.StopIteration));
  Ty.method(FI, "copy", (f: FlatIter) => f.copy());
  Ty.method(FI, "__getitem__", flatGet);
  Ty.method(FI, "__setitem__", flatSet);
  // Direct __array__ takes any arguments and ignores them. np.asarray handles
  // the dtype conversion separately in construct().
  Ty.method(FI, "__array__", (f: FlatIter, ..._args: any[]) => flatArray(f), Obj.sig(["self"], { posonly: 1, vararg: "args", kwarg: "kwargs" }));
  // (a value stored through .flat into an integer array, as NumPy makes an array of it. Alone, a NumPy scalar is its
  // own 0-d array, cast; in a list it is one element: cast into an unsigned dtype, taken by int() into a signed one, a
  // complex one's real part either way, with the ComplexWarning. Anything else as it is)
  // (a ragged list is left as it is, for the shape's error, before any element is cast)
  const evenShape = (v: any): number[] | null => {
    if (anyArray(v)) return v.shape;
    if (!isSeq(v) || protocolSeq(v)) return [];
    const items = seqItems(v);
    let first: number[] | null = null;
    for (const x of items) {
      const s = evenShape(x);
      if (s === null || (first !== null && (s.length !== first.length || s.some((n, i) => n !== first![i])))) return null;
      first ??= s;
    }
    return [items.length, ...(first ?? [])];
  };
  const holdsNp = (v: any): boolean => {
    if (!isSeq(v)) return npNumber(v);
    if (protocolSeq(v)) return false;
    for (const x of seqItems(v)) if (typeof x === "object" && x !== null && holdsNp(x)) return true;
    return false;
  };
  const flatItems = (dt: DType, v: any): any => {
    if (!holdsNp(v)) return v;
    if (!isSeq(v)) return copy(operand(v).arr, dt);
    if (evenShape(v) === null) return v;
    const each = (l: any): any => (!isSeq(l) ? flatItem(dt, l) : protocolSeq(l) ? l : seqItems(l).map(each));
    return each(v);
  };
  const npNumber = (v: any): boolean => v !== null && typeof v === "object" && !anyArray(v) && !isRational(v) && (pyScalar(v, true)?.dt ?? null) !== null;
  const flatItem = (dt: DType, v: any): any => {
    if (!npNumber(v)) return v;
    if (dt.kind === "u") return pyPlain(dt, copy(operand(v).arr, dt).data, 0);
    if (!(v instanceof PyComplex)) return v;
    warnComplexCast();
    return O.mkfloat(v.re);
  };
  // (text as a numeric dtype parses it: bytes without their trailing NULs)
  const text = (v: any): any => {
    if (!(v instanceof Obj.PyBytes)) return v;
    let n = v.n;
    while (n > 0 && v.a[n - 1] === 0) n--;
    return new Obj.PyBytes(v.a.slice(0, n));
  };
  const parsed = (dt: DType, v: any): NDArray => {
    const out = empty([], dt);
    fill(out, v);
    return out;
  };
  function flatSet(f: FlatIter, key: any, value: any, order = "K") {
    const a = f.base;
    if (a.ro) raise(T.ValueError, "underlying array is read-only");
    warnBroadcastWrite(a as NDArray);
    const sel = flatSelection(f, key, true);
    if (typeof sel !== "number" && sel.cursor) {
      // One element at the cursor: the value's own conversion error stands, and comes before a cursor past the end.
      const one: any = f.index < a.size ? a : isS(a) ? strEmpty([1], a.dt) : isO(a) ? objEmpty([1]) : empty([1], a.dt);
      const p = one === a ? flatPos(a, f.index) : 0;
      if (isO(one)) one.data[p] = value;
      else if (isS(one)) strSetitem(new StrArray(one.dt, one.data, [1], [1], p), 0, value);
      else setitem(new NDArray(one.dt, one.data, [1], [1], p), 0, one.dt.kind !== "b" && (strLike(value) || value instanceof Obj.PyBytes) ? parsed(one.dt, value) : value);
      if (one !== a) itemIndex(f.index, a.size, null);
      return null;
    }
    if (typeof sel === "number") {
      const p = flatPos(a, sel);
      // Object slots hold the object itself. For the other dtypes an
      // integer subscript requests scalar conversion, never broadcasting.
      if (isO(a)) a.data[p] = value;
      else if (a.dt.kind === "b") {
        if (anyArray(value) && value.size !== 1) raise(T.ValueError, "Error setting single item of array.");
        a.data[p] = +O.truth(value);
      } else {
        const fail = () => raise(T.ValueError, "Error setting single item of array.");
        if (isSeq(value) || (anyArray(value) && value.ndim)) fail();
        try {
          if (isS(a)) value instanceof Obj.PyByteArray ? fail() : strSetitem(new StrArray(a.dt, a.data, [1], [1], p), 0, value);
          else {
            if (value instanceof PyComplex && !a.dt.cplx && !isNpComplex(value)) fail();
            // (a bytearray is one value here, int()'s or float()'s, never its buffer's items)
            if (value instanceof Obj.PyByteArray) {
              if (a.dt.cplx) fail();
              value = Obj.callObj(a.dt.isInt ? T.int : T.float, [value]);
            }
            const exact = exactScalar(a, value);
            value = exact ?? (a.dt.isInt ? flatItem(a.dt, value) : value);
            // (text of any type, bytes too: parsed, as np.array parses it into the dtype)
            if (strLike(value) || value instanceof Obj.PyBytes) value = parsed(a.dt, value);
            setitem(new NDArray(a.dt, a.data, [1], [1], p), 0, value);
          }
        } catch (e) {
          if (Obj.isinstance(e, T.TypeError) || Obj.isinstance(e, T.ValueError) || Obj.isinstance(e, T.OverflowError)) fail();
          throw e;
        }
      }
      return null;
    }
    // Cycle the values in C order. An overlapping ndarray is read live,
    // so an earlier write can change the value at a later source index.
    // An intp index is live. Other integer widths sharing the target
    // must be converted before the first write changes a later index.
    const idx = sel.idx;
    // (one Python number for a contiguous native float64 array's elements, a.flat = 0.0 and a.flat[:] = 0.0 among them)
    if (a instanceof NDArray && a.dt === D.float64 && !(rawBytes && a.data.raw) && !idx && !sel.mask && sel.strides[0] === 1 && a.ndim > 0
      && (typeof value === "number" || (value instanceof Obj.FloatBox && value.nanBits === undefined)) && a.isC()) {
      const v = typeof value === "number" ? value : value.v;
      for (let p = a.offset + sel.offset, e = p + sel.shape[0]; p < e; p += 4194304) {
        if (sel.shape[0] > 4194304) O.pollInterrupt();
        (a.data as Float64Array).fill(v, p, Math.min(e, p + 4194304));
      }
      return null;
    }
    const snapshot = idx && !(idx.dt.name === "int64" && idx.dt.order !== ">") && a instanceof NDArray && idx.data.buffer === a.data.buffer;
    if (a instanceof NDArray) admitFlat(a, value, order === "F", snapshot ? 8 * idx.size : 0);
    const indices = snapshot ? copy(idx, D.int64) : idx;
    // (nothing selected: an array's elements are not cast, so one the runtime's 64-bit integers can't hold is no
    // error; an empty cast gives its ComplexWarning. A Rational that int64 holds likewise)
    const held = a instanceof NDArray && isWide(a.dt) && isRational(value) && !pastInt64(value);
    if (held || (a instanceof NDArray && isWide(a.dt) && value instanceof NDArray && value.dt !== a.dt)) {
      let any = !sel.mask && prod(sel.shape) > 0;
      if (sel.mask) loop1(sel.shape, sel.strides, sel.offset, (j) => { if (sel.mask!.data[j]) any = true; });
      if (!any) {
        if (held) return null;
        asarray(new NDArray(value.dt, value.data, [0], [1], value.offset, value), a.dt);
        return null;
      }
    }
    if (!isO(a)) value = readData(value, MAX_DIMS, a.dt);
    let values = construct(a instanceof NDArray && a.dt.isInt ? flatItems(a.dt, value) : value, a.dt, null, order);
    const n = values.size;
    if (!n) return null;
    // (64-bit integers in bytes: exactly from bytes to bytes, else as doubles, one refused before any is stored)
    const wideMove = a instanceof NDArray && values instanceof NDArray && isRawWide(a) && isRawWide(values);
    if (!wideMove && values instanceof NDArray && isRawWide(values)) values = loopArray(values);
    // (a buffer's own bytes: by raw words, an element read whole before it is written, as the two may overlap in part)
    const raw = rawBytes && a instanceof NDArray && !!(a.data.raw || (values as any).data.raw);
    const [src, words] = raw ? rawWords(a.dt as DType, values.data) : [f32Bits(values.data), 1];
    const dst = raw ? rawWords(a.dt as DType, a.data)[0] : f32Bits(a.data), width = words * (a.dt.cplx ? 2 : 1), el = new Array(width);
    // (a slice, a.flat[:] and a.flat = v among them, into a numeric array that shares no memory with the values: a run
    // along the last axis at a time, the whole of it at once where both are contiguous)
    if (a instanceof NDArray && !raw && !indices && !sel.mask && sel.strides[0] === 1 && a.ndim > 0 && (values as NDArray).isC() && src.buffer !== dst.buffer) {
      const m = sel.shape[0], w = a.dt.cplx ? 2 : 1, last = a.ndim - 1, L = a.shape[last], whole = a.isC(), s = whole ? 1 : a.strides[last];
      const vo = values.offset;
      // (one value: read again at each element, so its run is as long as the target's)
      const step = n === 1 ? 0 : 1;
      let q = 0;
      for (let k = 0, poll = 0; k < m;) {
        if (k >= poll) {
          O.pollInterrupt();
          poll = k + 65536;
        }
        const i = sel.offset + k, p0 = whole ? a.offset + i : flatPos(a, i), run = Math.min(m - k, 65536, whole ? m : L - (i % L), step ? n - q : m);
        if (whole && step && run > 16) dst.set(src.subarray(w * (vo + q), w * (vo + q + run)), w * p0);
        else if (whole && !step && w === 1) dst.fill(src[vo], p0, p0 + run);
        else if (w === 1) for (let j = 0, p = p0, v = vo + q; j < run; j++, p += s, v += step) dst[p] = src[v];
        else for (let j = 0, p = 2 * p0, v = 2 * (vo + q); j < run; j++, p += 2 * s, v += 2 * step) {
          dst[p] = src[v];
          dst[p + 1] = src[v + 1];
        }
        k += run;
        if (step && (q += run) === n) q = 0;
      }
      return null;
    }
    let count = 0;
    const walk = () => loop1(sel.shape, indices?.strides ?? sel.strides, indices?.offset ?? sel.offset, (j, k) => {
      if (sel.mask && !sel.mask.data[j]) return;
      const i = indices ? itemIndex(indices.data[j], a.size, null) : sel.mask ? k : j;
      if (sel.fancy) f.seek(i);
      const p = flatPos(a, i), q = flatPos(values, count++ % n);
      if (raw) {
        for (let w = 0; w < width; w++) el[w] = src[width * q + w];
        for (let w = 0; w < width; w++) dst[width * p + w] = el[w];
      } else if (a.dt.cplx) {
        dst[2 * p] = src[2 * q];
        dst[2 * p + 1] = src[2 * q + 1];
      } else dst[p] = src[q];
    });
    if (wideMove) moved(walk);
    else walk();
    return null;
  }
  Ty.getset(A, "flat", (a: FlatBase) => {
    // (NumPy's flat iterator is one of its legacy iterators, which take at most 32 dimensions)
    if (a.ndim > 32) raise(T.RuntimeError, `this function only supports up to 32 dimensions but the array has ${a.ndim}.`);
    return new FlatIter(a);
  }, (a: FlatBase, v: any) => {
    if (a.ro) raise(T.ValueError, "array is read-only");
    // The attribute setter requests Fortran layout for every F-contiguous target.
    flatSet(new FlatIter(a), Obj.Ellipsis, v, fContig(a) ? "F" : "K");
  });
  Ty.getset(A, "__array_priority__", () => 0);
  M("__len__", (a: NDArray) => (a.ndim === 0 ? raise(T.TypeError, "len() of unsized object") : intOf(a.shape[0])));
  M("__getitem__", (a: NDArray, k: any) => {
    if (isS(a)) return strGetitem(a, k);
    if (isO(a)) return objGetitem(a, k);
    return getitem(a, k);
  });
  M("__setitem__", (a: NDArray, k: any, v: any) => {
    // (one element of an object array takes a flat iterator itself; anywhere else it is its elements)
    if (isS(a)) strSetitem(a, k, v);
    else if (isO(a)) objSetitem(a, k, v);
    else setitem(a, k, v);
    return null;
  });
  M("__iter__", (a: NDArray) => {
    if (a.ndim === 0) raise(T.TypeError, "iteration over a 0-d array");
    return new ArrayIter(a);
  });
  // (an array's iterator, Python's sequence iterator as NumPy's array_iter returns: a[i] is read when it is asked for, so
  // a loop sees what it or anything else has written since)
  class ArrayIter extends O.GetitemIter {
    num: boolean;
    constructor(a: NDArray) {
      super(a, null);
      this.num = !isS(a) && !isO(a);
    }
    $next(): any {
      if (this.done) return Obj.DONE;
      const a: NDArray = this.o, i = this.i;
      // (the shape as it is now: a.shape = () leaves nothing to index, which ends it, as NumPy's IndexError does)
      if (!(i < a.shape[0])) {
        this.done = true;
        // (the array let go at the end, as NumPy's iterator does)
        this.o = null;
        return Obj.DONE;
      }
      const v = this.num ? (a.shape.length === 1 ? pyScalarOf(a.dt, a.data, a.offset + i * a.strides[0]) : getitem(a, i))
        : isS(a) ? strGetitem(a as any, i) : a.shape.length === 1 ? a.data[a.offset + i * a.strides[0]] : objGetitem(a as any, i);
      this.i = i + 1;
      return v;
    }
  }
  // (unpacking assignment from an exact 1-d real numeric ndarray of the targets' length, while ndarray's __iter__ is this
  // one: each element as that __iter__ makes it, getitem's scalar, without the item list and its iterator; the right-
  // hand side of an ODE, x, y, z = Y, #4276)
  const ndIter = Obj.lookupType(A, "__iter__");
  O.registerNdUnpack((x: any, n: number) => {
    // (plain real numeric dtypes only, bool, int, uint and float: never a str or object array, nor complex)
    if (!(x instanceof NDArray) || isS(x) || isO(x) || !(x.dt instanceof DType) || x.dt.cplx || !(x.dt.kind === "b" || x.dt.kind === "i" || x.dt.kind === "u" || x.dt.kind === "f")) return undefined;
    if (x.shape.length !== 1 || x.shape[0] !== n || Obj.typeOf(x) !== A || Obj.lookupType(A, "__iter__") !== ndIter) return undefined;
    const out = new Array(n), d = x.data, s = x.strides[0];
    for (let i = 0, p = x.offset; i < n; i++, p += s) out[i] = pyScalarOf(x.dt, d, p);
    return out;
  });
  M("__repr__", (a: NDArray) => arrayRepr(a));
  M("__str__", (a: NDArray) => arrayStr(a));
  M("__bool__", (a: NDArray) => {
    if (a.size === 0) raise(T.ValueError, "The truth value of an empty array is ambiguous. Use `array.size > 0` to check that an array is not empty.");
    if (a.size !== 1) raise(T.ValueError, "The truth value of an array with more than one element is ambiguous. Use a.any() or a.all()");
    if (isS(a)) return a.data[a.offset] !== "";
    if (isO(a)) return O.truth(a.data[a.offset]);
    return a.dt.cplx ? a.data[2 * a.offset] !== 0 || a.data[2 * a.offset + 1] !== 0 : a.data[a.offset] !== 0;
  });
  const scalarOf = (a: NDArray) => {
    // (NumPy 2.5's rule: only a 0-d array converts, a one-element array of more dimensions too refused (deprecated
    // since NumPy 1.25), each in these words, whatever its dtype: float(np.array(['1'])) too, before a string or
    // object array's own refusal)
    if (a.ndim !== 0) raise(T.TypeError, "only 0-dimensional arrays can be converted to Python scalars");
    if (isS(a)) strRefuse();
    if (isO(a)) objRefuse();
    const c = ascontig(a);
    return pyPlain(a.dt, c.data, 0);
  };
  // (an object array of one element: Python's float() or int() of it, as NumPy's)
  // (NumPy 2.5's rule for an object array: only a 0-d one converts)
  const objOneElem = (a: any) => {
    if (a.ndim !== 0) raise(T.TypeError, "only 0-dimensional arrays can be converted to Python scalars");
    return a.data[a.offset];
  };
  // (a complex one: Python's float() and int() of its element, a Python complex, which they refuse, as NumPy's)
  const realOf = (a: NDArray, what: string) => {
    const v = scalarOf(a);
    if (a.dt.cplx) raise(T.TypeError, what === "float" ? "float() argument must be a string or a real number, not 'complex'" : "int() argument must be a string, a bytes-like object or a real number, not 'complex'");
    return toNum(v);
  };
  M("__float__", (a: NDArray) => (isO(a) ? Obj.callObj(T.float, [objOneElem(a)]) : O.mkfloat(realOf(a, "float"))));
  M("__int__", (a: NDArray) => (isO(a) ? Obj.callObj(T.int, [objOneElem(a)]) : a.dt.isInt ? intOf(realOf(a, "int")) : Obj.callObj(T.int, [O.mkfloat(realOf(a, "int"))])));
  M("__complex__", (a: NDArray) => {
    const v = scalarOf(a);
    return v instanceof PyComplex ? v : new PyComplex(toNum(v), 0);
  });
  M("__index__", (a: NDArray) => {
    // (a 0-d integer array only, as NumPy's: a one-element array of more dimensions is refused too)
    if (!a.dt.isInt || a.ndim !== 0) raise(T.TypeError, "only integer scalar arrays can be converted to a scalar index");
    return scalarOf(a);
  });
  M("__hash__", () => raise(T.TypeError, "unhashable type: 'numpy.ndarray'"));
  A.$dict.set("__hash__", null);
  const BINOPS: [string, string][] = [
    ["add", "add"], ["sub", "subtract"], ["mul", "multiply"], ["truediv", "true_divide"], ["floordiv", "floor_divide"],
    ["mod", "remainder"], ["pow", "power"], ["and", "bitwise_and"], ["or", "bitwise_or"], ["xor", "bitwise_xor"],
    ["lshift", "left_shift"], ["rshift", "right_shift"],
  ];
  const isOperand = (o: any) => o instanceof NDArray || pyScalar(o) !== null || Array.isArray(o) || hasArrayProtocol(o);
  // (a range, bytearray or memoryview as the array NumPy makes of it)
  const bufferArray = (o: any): any => {
    if (o === null || typeof o !== "object" || Array.isArray(o) || o instanceof NDArray) return o;
    const t = Obj.typeOf(o);
    return t === T.range || t === T.bytearray || t === T.memoryview || o instanceof PyArray ? fromPy(o, null, undefined, true) : o;
  };
  // (a ufunc of two operands, one a sequence of objects)
  const objFunction = (op: string): ((u: any, v: any) => any) => {
    if (NO_OBJECT_LOOP.test(op)) unsupportedInput(op);
    const py = BINOPS.find((b) => b[1] === op)?.[0];
    if (py !== undefined) return (u, v) => objOp(u, v, py);
    if (/^f?(max|min)/.test(op)) return objPick(/max/.test(op));
    // (the operand Python's own and and or give)
    if (op === "logical_and") return (u, v) => (O.truth(u) ? v : u);
    if (op === "logical_or") return (u, v) => (O.truth(u) ? u : v);
    if (OBJ_CMP[op]) return (u, v) => O.richCompare(u, v, OBJ_CMP[op]);
    if (op === "gcd" || op === "lcm") {
      const f = Obj.getattr(Obj.hooks.importModule("numpy._object_loops"), op);
      return (u, v) => Obj.callObj(f, [u, v]);
    }
    return /^(arctan2|hypot|fmod|logical_xor)$/.test(op) ? (u, v) => Obj.callObj(Obj.getattr(u, op), [v]) : objRefuse();
  };
  const objBinary = (op: string, x: any, y: any): any => objArith(x, y, objFunction(op));
  // (an int NumPy makes an object of beside an array of integers, in a session of Sage's: the object loop)
  const besideLarge = (a: any, o: any): boolean => objectInt(o) && a instanceof NDArray && /[iub]/.test(a.dt.kind) && sageInts();
  // (its result for Python: of two operands without dimensions the object itself)
  const objResult = (op: string, x: any, y: any): any => objValue(objBinary(op, x, y));
  // (lib/numpy/_object_loops.py's kernels: f a ufunc's name, or a Python function of the elements)
  const loopOf = (f: any, n: number): ((...v: any[]) => any) => (typeof f !== "string" ? (...v) => Obj.callObj(f, v) : f === "clip" ? objClip : n === 1 ? objUnaryFunction(f) : objFunction(f));
  fn("obj_loop", (f: any, xs: any, where: any = null, out: any = null, order: any = "K") => {
    const X = (xs as any[]).map(objSide);
    return objEach(loopOf(f, X.length), X, opt(where), opt(out), String(order));
  });
  fn("obj_reduce", (f: any, name: string, a: any, axes: any, keepdims: any, start: any = null, mask: any = null, out: any = null) =>
    objReduce(loopOf(f, 2), name, objSide(a), (axes as any[]).map(intNum), !!keepdims, start === null ? NONE : start[0], opt(mask), opt(out), !isO(a)));
  fn("obj_call", (f: any, xs: any, outs: any, many: any, name: string, where: any, order: any) =>
    tuple(objCall(f, (xs as any[]).map(objSide), (outs as any[]).map((o) => o ?? null), !!many, name, opt(where), String(order))));
  fn("obj_sections", (f: any, a: any, from: any, to: any, lines: any) =>
    objSections(loopOf(f, 2), objSide(a), (from as any[]).map(intNum), (to as any[]).map(intNum), (lines as any[]).map(intNum)));
  fn("obj_identity", (op: string) => (OBJ_IDENTITY.has(op) ? tuple([OBJ_IDENTITY.get(op)]) : null));
  fn("obj_accumulate", (f: any, a: any, axis: any) => objAccumulate(objSide(a), axis, loopOf(f, 2)));
  // (ufunc.at: a's elements at the flat positions pos, one after the other, each result cast to a's dtype at once)
  fn("obj_at", (f: any, a: any, pos: any, b: any = null) => {
    const own = isO(a), A = own ? a : toObj(a), P = asarray(pos), B = b === null ? null : objSide(b), g = loopOf(f, b === null ? 1 : 2);
    loop1(P.shape, P.strides, P.offset, (p, k) => {
      if ((k & 65535) === 65535) O.pollInterrupt();
      const q = flatPos(A, P.data[p]), v = B === null ? g(A.data[q]) : g(A.data[q], B.data[flatPos(B, k)]);
      A.data[q] = own ? v : toObj(objAstype(new ObjArray(OBJ_DT, [v], [], [], 0, null), a.dt) as any).data[0];
    });
    if (!own) assign(a, objAstype(A, a.dt) as NDArray);
    return null;
  });
  // (.real of an object array for np.var: a Python complex number's real part, any other element itself)
  fn("obj_real", (a: any) => objEach((x) => (x instanceof PyComplex ? O.mkfloat(x.re) : x), [a]));
  const boolOp = (op: string) => (op === "bitwise_and" ? "logical_and" : op === "bitwise_or" ? "logical_or" : op === "bitwise_xor" ? "logical_xor" : op);
  // (a decimal.Decimal or fractions.Fraction operand, one of a subclass too: no number NumPy discovers, so NumPy's
  // operator takes it as a 0-d object array and runs the object loop, stdNumberLoop)
  const stdNumber = (o: any): boolean => {
    if (o === null || typeof o !== "object" || o instanceof NDArray || o instanceof Obj.FloatBox) return false;
    // (a Rational that is no operand is an integer past int64)
    if (isRational(o)) return true;
    return Obj.typeOf(o).$mro.some((t: any) => t.$tpName === "decimal.Decimal" || (t.$name === "Fraction" && t.$dict.get("__module__") === "fractions"));
  };
  // A comparison of anything with an array or a NumPy scalar, each operand as the array NumPy makes of it: numbers;
  // strings; objects (and bytes, an array of which this numpy hasn't: objects marked bytes); ints that no double-backed
  // int64 or uint64 array holds (objects marked wide)
  type CmpSide = { v: any; bytes?: boolean; wide?: boolean };
  const numpyGet = (name: string): any => Obj.getattr(Obj.hooks.importModule("numpy"), name);
  const isBytes = (o: any): boolean => o instanceof Obj.PyBytes && !(o instanceof Obj.PyByteArray);
  const wideSide = (r: ObjArray): CmpSide => {
    const c = objCopy(r);
    let lo = 0n, hi = 0n, float = false;
    c.data.forEach((e: any, i: number) => {
      const w = pyScalar((c.data[i] = npScalarPlain(e)))!;
      if (w.kind === "f") float = true;
      else {
        const b = w.big ?? BigInt(w.v);
        if (b < lo) lo = b;
        if (b > hi) hi = b;
      }
    });
    return float || (lo < 0n && hi >= 1n << 63n) ? { v: objAstype(c, D.float64) } : { v: c, wide: true };
  };
  const cmpSide = (o: any): CmpSide => {
    o = asOperand(o);
    if (o instanceof NDArray || o instanceof StrArray || o instanceof ObjArray) return { v: o };
    if (strLike(o)) return { v: strScalarArray(o) };
    if (isBytes(o)) return { v: objOperand(o), bytes: true };
    const w = pyScalar(o, true);
    if (w !== null) return w.dt !== null && isWide(w.dt) && w.inexact ? wideSide(objOperand(o)) : { v: o };
    // (NumPy takes a scalar class for an object with __array__, an unbound method: its TypeError)
    if (typeDtypes.has(o)) raise(T.TypeError, `the class ${o.$name} has __array__ but is no array`);
    let r: any;
    try {
      r = fromPy(o, null, undefined, true);
    } catch (e) {
      if (!Obj.isinstance(e, T.NotImplementedError) || !(isSeq(o) || nestedBufferType(o))) throw e;
      r = objFromPy(o, true);
      if (r.data.some((v: any) => !["i", "b", "f"].includes(pyScalar(v, true)?.kind ?? ""))) throw e;
      return wideSide(r);
    }
    // (a sequence of numbers and bytes is an array of bytes; an object array that __array__ gives stays one, and as it is)
    if (r instanceof ObjArray && isSeq(o) && !hasArrayProtocol(o) && r.data.some(isBytes) && r.data.every((v: any) => isBytes(v) || pyScalar(v, true) !== null)) {
      r.data = r.data.map((v: any) => (isBytes(v) ? v : Obj.callObj(T.bytes, [F.str(v), "ascii"])));
      return { v: r, bytes: true };
    }
    return { v: r };
  };
  // (<, <=, > or >= of two scalars, one complex: NumPy's scalar math, not the ufunc's loop; a 0-d array is an array, and
  // np.bool_'s own operators are its array's)
  const complexOrder = (op: string, x: any, y: any): boolean => {
    if (op === "equal" || op === "not_equal") return false;
    const kinds = [x, y].map((v) => {
      if (v instanceof NDArray) return v.ndim === 0 && isComputed(v) ? v.dt.kind : undefined;
      const w = pyScalar(v, true);
      // (a class made from int, float or complex, an IntEnum's member too, is unknown to it: the ufunc's)
      return w !== null && (w.dt !== null || [T.bool, T.int, T.float, T.complex].includes(Obj.typeOf(v))) ? w.kind : undefined;
    });
    return kinds.includes("c") && !kinds.includes(undefined) && !(typeof x !== "boolean" && pyScalar(x, true)?.dt === D.bool);
  };
  const compare = (op: string, x: any, y: any, ufunc: boolean, where: NDArray | null = null, inLoop = false): any => {
    // (an Integer of Sage's past int64 beside an array: the object loop, by value)
    if ([[x, y], [y, x]].some(([u, v]) => objectInt(u) && v instanceof NDArray) && sageInts()) return objCompareOut(op, objOperandK(x), y, false, where);
    const X = cmpSide(x), Y = cmpSide(y);
    const special = (s: CmpSide) => s.v instanceof StrArray || s.bytes === true;
    const arrays = (): any[] => [X.v, Y.v].filter((v) => v instanceof NDArray || v instanceof StrArray || v instanceof ObjArray);
    const objs = () => objCompareOut(op, objOperandK(X.v), Y.v, false, where, ufuncPerm(arrays(), ufuncOrder));
    if ([X, Y].some((s) => s.v instanceof ObjArray && !s.bytes && !s.wide)) return objs();
    if (X.v instanceof StrArray && Y.v instanceof StrArray) return strCompareOut(op, X.v, Y.v, ufunc);
    if (special(X) || special(Y)) {
      if (X.bytes && Y.bytes) return objs();
      // (strings with numbers or bytes: no loop; == and != by operator all False and all True)
      if (ufunc || (op !== "equal" && op !== "not_equal")) {
        const cls = (s: CmpSide) => (s.bytes ? "<class 'numpy.dtypes.BytesDType'>" : F.str(Obj.callObj(numpyGet("_dtype_class"), [Obj.getattr(Obj.callObj(numpyGet("asarray"), [typeof s.v === "bigint" || s.wide ? 0 : s.v]), "dtype")])));
        raise(numpyGet("_UFuncTypeError"), `ufunc '${op}' did not contain a loop with signature matching types (${cls(X)}, ${cls(Y)}) -> None`);
      }
      const arrs = arrays();
      const shape = broadcastShapes(arrs[0]?.shape ?? [], arrs[1]?.shape ?? []), perm = ufuncPerm(arrs, ufuncOrder);
      const out = perm === null ? empty(shape, D.bool) : emptyInOrder(shape, D.bool, perm);
      if (op === "not_equal") out.data.fill(1);
      return out.ndim === 0 ? pyScalarOf(D.bool, out.data, 0) : out;
    }
    if (X.wide || Y.wide) {
      // (ints with ints exactly; with a float or a complex number, as float64)
      const kind = (s: CmpSide) => (s.wide ? "i" : s.v instanceof NDArray ? s.v.dt.kind : pyScalar(s.v)!.kind);
      if ([X, Y].every((s) => "biu".includes(kind(s)))) return objs();
      for (const s of [X, Y]) if (s.wide) s.v = objAstype(s.v, D.float64);
    }
    // (complex numbers in order: lib/numpy's loop, its warnings too; from the ufunc's own loop selection, which computes
    // it for the elements where= selects, the kernel's refusal)
    if (!inLoop && op !== "equal" && op !== "not_equal" && [X, Y].some((s) => (s.v instanceof NDArray ? s.v.dt.cplx : pyScalar(s.v)!.kind === "c"))) {
      const big = (s: CmpSide) => (typeof s.v === "bigint" ? O.mkfloat(Number(s.v)) : s.v);
      if (!ufunc && complexOrder(op, x, y)) return Obj.callObj(numpyGet("_complex_scalar_order"), [op, big(X), big(Y)]);
      return Obj.callObj(numpyGet("_complex_order"), [op, big(X), big(Y), where ?? true]);
    }
    const r = binaryK(op, X.v, Y.v, ufunc ? { ...mulHint, ufunc } : undefined);
    return r instanceof NDArray && r.ndim === 0 ? pyScalarOf(D.bool, r.data, r.offset) : r;
  };
  fn("compare", (op: string, x: any, y: any) => compare(op, x, y, false));
  // (a bytearray or a memoryview on the left compares buffers, as CPython's: a bytearray the bytes of a C-contiguous
  // array, in any order; a memoryview the shape and the values, == and != only. One answer)
  const npScalar = (o: any): boolean => o !== null && typeof o === "object" && !(o instanceof NDArray) && typeDtypes.has(Obj.typeOf(o)) && pyScalar(o, true)?.dt != null;
  const arrayBytes = (a: any): any => Obj.callObj(Obj.getattr(a, "tobytes"), []);
  for (const op of Object.values(OBJ_CMP)) {
    const old = T.bytearray.$mro.map((c: any) => c.$dict?.get(op)).find((f: any) => f !== undefined);
    Ty.method(T.bytearray, op, (b: any, o: any) => {
      if (o instanceof NDArray || npScalar(o)) return npScalar(o) || cContig(o) ? O.richCompare(b, arrayBytes(o), op) : NotImplemented;
      if (o instanceof StrArray || o instanceof ObjArray) return op === "__eq__" ? false : op === "__ne__" ? true : NotImplemented;
      return old === undefined ? NotImplemented : old(b, o);
    });
  }
  const MV = Obj.typeOf(Obj.callObj(T.memoryview, [Obj.callObj(T.bytes, [])])), mvEq = MV.$dict.get("__eq__");
  const sameView = (m: any, o: any): any => ((npScalar(o) && !m.zeroDim) || o instanceof StrArray || o instanceof ObjArray || (o instanceof NDArray && (o.ndim !== (m.zeroDim ? 0 : 1) || m.released)) ? false
    : o instanceof NDArray ? O.seqCmp(m.items(), Obj.callObj(Obj.getattr(ravel(o), "tolist"), []), "__eq__", false) : mvEq(m, o));
  Ty.method(MV, "__eq__", sameView);
  Ty.method(MV, "__ne__", (m: any, o: any) => {
    const r = sameView(m, o);
    return r === NotImplemented ? r : !r;
  });
  // try_trivial_scalar_call uses two zero strides for a bare scalar
  // only after the square ufunc has resolved this dtype once.
  let square64Cached = false;
  function arrayPower(f: string, a: NDArray, target?: NDArray) {
    // (NumPy's square has no boolean loop: a boolean's square is an int8)
    if (f === "square" && a.dt.kind === "b") {
      const two = empty([], D.int8);
      two.data[0] = 2;
      return binaryK("power", a, two);
    }
    if (f !== "square" || a.dt !== D.complex64) return unary(f, a);
    const scalar = scalar64(a);
    if (!scalar) square64Cached = true;
    return unary(f, a, { target, scalar });
  }
  // A scalar result of an ordinary operator is a NumPy scalar. In-place
  // operators and explicit out arrays keep the destination instead.
  const operatorResult = (r: NDArray) => r.ndim ? (O.FRESH.v = r) : ret0(r);
  // (NumPy's binop override, NEP 13: an operand whose type defines __array_ufunc__ takes the operation through the
  // ufunc, np.add(a, o) for a + o, which asks its __array_ufunc__; __array_ufunc__ = None defers to its reflected
  // method (NotImplemented), and an in-place operator refuses it. A wrapping operand also needs the ufunc,
  // so that its hook receives the original operands in the right order)
  // (forward: an operator that defers, in place or not, is asked. DEFER is a wrapper of higher priority: Python then asks
  // its reflected method; null is __array_ufunc__ = None)
  const DEFER = Symbol("defer");
  const overrideOf = (o: any, forward = false): any => {
    const t = hookType(o);
    if (t === undefined) return undefined;
    const au = Obj.lookupType(t, "__array_ufunc__");
    if (au !== undefined) return au;
    if (Obj.lookupType(t, "__array_wrap__") == null) return undefined;
    // A higher priority wrapper (a list subclass too) gets its reflected operator first.
    return forward && priorityDefers(o) ? DEFER : true;
  };
  const viaUfunc = (name: string, args: any[], out?: any) => {
    const f = Obj.getattr(Obj.hooks.importModule("numpy"), name);
    const r = out === undefined ? Obj.callObj(f, args) : Obj.callKw(f, args, ["out"], [tuple([out])]);
    // (what an override returns may be any array, an operand's own: never a fresh temporary to reuse)
    O.FRESH.v = null;
    return r;
  };
  // If both numeric methods decline addition, ndarray's sequence slot refuses concatenation.
  (A as any).$sqConcat = () => raise(T.TypeError, "Concatenation operation is not implemented for NumPy arrays, use np.concatenate() instead. Please do not rely on this error; it may not be given on all Python implementations.");
  const auRefuse = (o: any) => raise(T.TypeError, `operand '${typeName(o)}' does not support ufuncs (__array_ufunc__=None)`);
  // (NumPy's legacy deferral, binop_should_defer: an operand without __array_ufunc__ whose __array_priority__ (read as
  // a float, -1e6 where it has none or it doesn't convert) is above an ndarray's 0.0 is given the forward operator:
  // NotImplemented, so that Python asks its reflected method, whether or not it has one; the in-place operators too.
  // Reflected methods never defer. An ndarray, a Python or NumPy scalar, an exact list or tuple never has a priority: a lookup only for other objects)
  const priorityDefers = (o: any): boolean =>
    !(o instanceof NDArray) && hookType(o) !== undefined && arrayPriority(o) > 0;
  const arrayPriority = (o: any): number => {
    // (NumPy reads it with PyFloat_AsDouble: a number, or an object with __float__ or __index__, never a str or
    // bytes; an error from the lookup or the conversion is cleared, as no priority)
    let f: any;
    try {
      const p = Obj.getattrOpt(o, "__array_priority__");
      if (p === Obj.NO_ATTR) return -1e6;
      if (typeof p !== "number" && typeof p !== "bigint" && typeof p !== "boolean") {
        const pt = Obj.typeOf(p);
        if (Obj.lookupType(pt, "__float__") === undefined && Obj.lookupType(pt, "__index__") === undefined) return -1e6;
      }
      f = Obj.callObj(T.float, [p]);
    } catch {
      return -1e6;
    }
    return typeof f === "number" ? f : f instanceof Obj.FloatBox ? f.v : Number(f);
  };
  // (a class whose reflected operators take an array but which an in-place operator writes from, as pandas' DataFrame,
  // whose __array_ufunc__ NumPy asks there)
  const inplaceDefers = (o: any): boolean => priorityDefers(o) && Obj.lookupType(Obj.typeOf(o), "_pyjs_inplace_operand") === undefined;
  // (a 0-d array and an object that is no sequence and has none of the array protocols: the object loop, as for a
  // NumPy scalar)
  const lone0 = (a: NDArray, o: any): boolean => {
    if (a.ndim !== 0 || isS(a) || o === null || typeof o !== "object" && typeof o !== "function" || o instanceof Obj.FloatBox || o instanceof NDArray) return false;
    const t = Obj.typeOf(o), has = (n: string) => Obj.lookupType(t, n) !== undefined;
    return !["__array_ufunc__", "__array_priority__", "__array__", "__array_interface__", "__array_struct__"].some(has)
      && !(has("__len__") && has("__getitem__"));
  };
  // (a 0-d array and one object that is no array: the object loop is one call of Python's operator, the object's
  // reflected method)
  // (one of a priority below an array's leaves the result unwrapped)
  const lone = (a: NDArray, o: any, au: any): boolean => au === true && a.ndim === 0 && !isOperand(o) && arrayPriority(o) < 0;
  // (a 0-d 64-bit integer array with a scalar or another 0-d array: computed as their scalars, exact past 2**53;
  // undefined for any other pair)
  const wide0 = (op: string, x: any, y: any): any => {
    if (!BIG_OPS[op] && op !== "true_divide") return undefined;
    const a = pyScalar(ret0(x), true), b = pyScalar(ret0(y), true);
    return a && b && integralScalar(a) && integralScalar(b) && ((a.dt && isWide(a.dt)) || (b.dt && isWide(b.dt)))
      ? wideScalarBinary(op, a, b, false) : undefined;
  };
  // (a Sage vector or partition over an array, a permutation times one: Sage's own operator refuses them)
  const sageRefuses = (o: any, py: string): boolean => {
    return (py === "truediv" || py === "mul") && sageSeq(o) && (py === "truediv" || Obj.lookupType(Obj.typeOf(o), "inverse") !== undefined);
  };
  // (an object array beside a Rational q: Python's operator on each element and the number q's array holds, Python's
  // float or int, or q itself past int64. An int beside an integral q meets q itself where int and int would give a
  // rounded float, in / and in a negative power of the int: the result is an exact Rational. left: q is the left operand)
  const besideRational = (q: any, left: boolean, py: string): ((e: any) => any) => {
    const Q = objSide(q), n = Q.data[Q.offset], w = rationalScalar(q);
    const f = (e: any, s: any) => (left ? O.binaryDunder(s, e, py) : O.binaryDunder(e, s, py)), int = (e: any) => Obj.typeOf(e) === T.int;
    if (w?.kind === "i" && py === "truediv") return (e) => f(e, int(e) ? q : n);
    if (w?.kind === "i" && py === "pow" && !left && w.v < 0) return (e) => f(int(e) ? O.binaryDunder(O.binaryDunder(q, 0, "mul"), e, "add") : e, n);
    return (e) => f(e, n);
  };
  // (its elements in memory order, the result laid out as the array; of an array of no dimensions the object itself)
  const objRational = (x: any, y: any, py: string): any => {
    const left = isRational(x), a: ObjArray = left ? y : x, f = besideRational(left ? x : y, left, py);
    const p = likePerm(NO(a), "K"), v = p === null ? NO(a) : transpose(NO(a), p.slice().reverse()), out = objEmpty(v.shape);
    loop1(v.shape, v.strides, v.offset, (i, k) => (out.data[k] = f(a.data[i])));
    if (a.ndim === 0) return out.data[0];
    return p === null ? out : new ObjArray(OBJ_DT, out.data, a.shape.slice(), stridesInOrder(a.shape, p), 0, null);
  };
  // (the operand an array's own loop takes, an array-like converted here, once; undefined for one with a hook of its own,
  // strings, objects, and what is no operand)
  const ownOperand = (o: any): any => {
    if (overrideOf(o, true) !== undefined || priorityDefers(o)) return undefined;
    let v = unflat(o);
    if (!(v instanceof NDArray) && pyScalar(v) === null) {
      v = arithOperand(bufferArray(v));
      if (!anyArray(v) && pyScalar(v) === null && (Array.isArray(v) || hasArrayProtocol(v))) v = operand(v).arr;
    }
    return isOperand(v) && !isO(v) && !isS(v) ? v : undefined;
  };
  for (const [py, op] of BINOPS) {
    // (o read once: beside a bool array its dtype is wanted before the operation)
    const pick = (a: NDArray, o: any) => (a.dt.kind === "b" && operand(o).arr.dt.kind === "b" ? boolOp(op) : op);
    const once = (a: NDArray, o: any) => (Array.isArray(o) && a.dt.kind === "b" ? operand(o).arr : o);
    M(`__${py}__`, fpOperator(op, false, false, ownOperand, (a: NDArray, o: any) => {
      if (a instanceof NDArray) o = readRational(o);
      const au = overrideOf(o, true);
      // (numpy.matrix, a subclass in NumPy, so that Python asks its __rmul__, the matrix product, first)
      if (au !== undefined && py === "mul" && Obj.lookupType(Obj.typeOf(o), "_reflected_first") !== undefined) return NotImplemented;
      if (au !== undefined) return au === null || au === DEFER || lone(a, o, au) ? NotImplemented : viaUfunc(op, [a, o]);
      if (priorityDefers(o)) return NotImplemented;
      o = arithOperand(bufferArray(o));
      if (isO(a) && isRational(o)) return objRational(a, o, py);
      if (isO(a) || isO(o) || besideLarge(a, o)) return objValue(objArith(a, o, (x, y) => objOp(x, y, py)));
      if (op === "add" && (isS(a) || isS(o))) return strAdd(a, o);
      if (!isOperand(o)) return (stdNumber(o) && !isS(a)) || lone0(a, o) ? stdNumberLoop(a, o, (x, y) => O.binaryDunder(x, y, py), false) : NotImplemented;
      const f = py === "pow" ? fastScalarPower(a, o) : null;
      const w = f === null && a.ndim === 0 ? wide0(op, a, o) : undefined;
      if (w !== undefined) return w;
      if (f !== null) return operatorResult(arrayPower(f, a));
      o = once(a, o);
      return operatorResult(binaryK(pick(a, o), a, o));
    })).$fresh = true;
    M(`__r${py}__`, fpOperator(op, true, false, ownOperand, (a: NDArray, o: any) => {
      if (a instanceof NDArray) o = readRational(o);
      const au = overrideOf(o);
      if (au !== undefined) return au === null ? auRefuse(o) : viaUfunc(op, [o, a]);
      if (sageRefuses(o, py)) return NotImplemented;
      o = arithOperand(bufferArray(o));
      if (isO(a) && isRational(o)) return py === "mod" ? raise(T.TypeError, "no remainder of a Sage number by an array of objects") : objRational(o, a, py);
      if (isO(a) || isO(o) || besideLarge(a, o)) return objValue(objArith(o, a, (x, y) => objOp(x, y, py)));
      if (op === "add" && (isS(a) || isS(o))) return strAdd(o, a);
      if (!isOperand(o)) return (stdNumber(o) && !isS(a)) || lone0(a, o) ? stdNumberLoop(a, o, (x, y) => O.binaryDunder(y, x, py), false) : NotImplemented;
      const w = a.ndim === 0 ? wide0(op, o, a) : undefined;
      if (w !== undefined) return w;
      o = once(a, o);
      return operatorResult(binaryK(pick(a, o), o, a));
    })).$fresh = true;
    M(`__i${py}__`, fpOperator(op, false, true, ownOperand, (a: NDArray, o: any) => {
      if (a instanceof NDArray) o = readRational(o);
      const au = overrideOf(o, true);
      if (au === DEFER) return NotImplemented;
      if (au !== undefined) return au === null ? auRefuse(o) : viaUfunc(op, [a, o], a);
      if (inplaceDefers(o)) return NotImplemented;
      // (a DataFrame's values are assigned into the array, which takes a (1, n) one as its n)
      const assigned = priorityDefers(o);
      o = arithOperand(bufferArray(o));
      if ((isO(o) || besideLarge(a, o)) && !isO(a) && !isS(a)) ufuncTypeError(`Cannot cast ufunc '${op}' output from dtype('O') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
      if (isO(a) && isRational(o)) {
        // (element by element: those before one that fails are changed)
        const f = besideRational(o, false, py);
        writable(NO(a));
        loop1(a.shape, a.strides, a.offset, (i) => (a.data[i] = f(a.data[i])));
        return a;
      }
      if (isO(a)) {
        outWritable(NO(a));
        const y = objSide(o);
        broadcastShapes(a.shape, y.shape, a.shape);
        objEach((u, v) => objOp(u, v, py), [a, y], null, a);
        return a;
      }
      if (isO(o)) objRefuse();
      if (op === "add" && isS(o) && !isS(a)) return strAdd(a, o);
      if (op === "add" && isS(a)) {
        outWritable(a);
        const b: any = isS(o) ? o : fromPy(o, null, undefined, true);
        const r = isS(b) ? strAdd(a, b) : strAddOther(a, b, a as any);
        if (isS(r) && r.ndim > a.ndim) raise(T.ValueError, "non-broadcastable output operand");
        strSetitem(a, Obj.Ellipsis, r);
        return a;
      }
      // (the object loop's result can't be cast back into a numeric array: NumPy's error)
      if (!isOperand(o) && stdNumber(o) && !isS(a)) raise(T.UFuncTypeError ?? T.TypeError, `Cannot cast ufunc '${op}' output from dtype('O') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
      if (!isOperand(o)) {
        // (a 0-d array and text or an object with the reflected operator: Python would bind the name to its result,
        // where NumPy's can't be cast back into the array)
        const t = Obj.typeOf(o);
        if (a.ndim === 0 && !isS(a) && (Obj.lookupType(t, `__r${py}__`) != null || (py === "mul" && Obj.lookupType(t, "__mul__") != null)))
          ufuncTypeError(`Cannot cast ufunc '${op}' output from dtype('O') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
        return NotImplemented;
      }
      // (an object with __array__ as its array, converted once: one that shares a's memory is seen below, and read
      // before a is written)
      if (!(o instanceof NDArray) && (Array.isArray(o) || (!isSeq(o) && hasArrayProtocol(o)))) o = operand(o).arr;
      // (the target is the output: NumPy's words, before any computing)
      if (py === "mul" && computed64.has(a)) return binary("multiply", a, o);
      outWritable(a);
      const f = py === "pow" ? fastScalarPower(a, o) : null;
      if (f !== null) {
        const r = arrayPower(f, a, a);
        if (r.dt !== a.dt && !sameKind(r.dt, a.dt)) ufuncTypeError(`Cannot cast ufunc '${f}' output from dtype('${r.dt.name}') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
        assign(a, r);
        return a;
      }
      // in place when the result has a's dtype and shape and o is a itself or
      // shares no memory with it
      if ((o === a || !(o instanceof NDArray && o.data.buffer === a.data.buffer)) && binary(pick(a, o), a, o, a, true, { target: a }) !== undefined) return a;
      const r = binary(pick(a, o), a, o, null, false, { target: a });
      const rt = r.dt;
      if (rt !== a.dt && !sameKind(rt, a.dt)) ufuncTypeError(`Cannot cast ufunc '${op}' output from dtype('${rt.name}') to dtype('${a.dt.name}') with casting rule 'same_kind'`);
      if (assigned && r.ndim > a.ndim && r.shape.slice(0, r.ndim - a.ndim).every((n: number) => n === 1)
          && a.shape.every((n: number, i: number) => n === r.shape[r.ndim - a.ndim + i])) {
        assign(a, viewValueCheck(a.shape, r));
        return a;
      }
      // (the target is never stretched: a result broadcast past its shape is NumPy's ValueError, a unchanged)
      if (r.ndim !== a.ndim || r.shape.some((n: number, i: number) => n !== a.shape[i])) {
        raise(T.ValueError, `non-broadcastable output operand with shape ${shapeStr(a.shape)} doesn't match the broadcast shape ${shapeStr(r.shape)}`);
      }
      assign(a, r);
      return a;
    }));
  }
  // (@ is NumPy's matmul ufunc: an overriding operand is asked through numpy.matmul, as the other operators' ufuncs)
  M("__matmul__", (a: NDArray, o: any) => {
    const au = overrideOf(o, true);
    if (au !== undefined) return au === null || au === DEFER ? NotImplemented : viaUfunc("matmul", [a, o]);
    if (matmulDefers(o)) return NotImplemented;
    const b = matmulSeq(o);
    return (isO(b) || isO(a)) && !isS(a) && !isS(b) ? objMatmul(a, b) : matmulWatched(a, b);
  });
  M("__rmatmul__", (a: NDArray, o: any) => {
    const au = overrideOf(o);
    if (au !== undefined) return au === null ? auRefuse(o) : viaUfunc("matmul", [o, a]);
    const b = matmulSeq(o);
    return (isO(b) || isO(a)) && !isS(a) && !isS(b) ? objMatmul(b, a) : matmulWatched(b, a);
  });
  M("__divmod__", fpOperator("divmod", false, false, ownOperand, (a: NDArray, o: any) => {
    if (a instanceof NDArray) o = readRational(o);
    if (Obj.lookupType(Obj.typeOf(o), "_reflected_first") !== undefined) return NotImplemented; // (numpy.matrix, as in *)
    const au = overrideOf(o, true);
    // (no divmod ufunc to ask an override through: its own reflected method, where it has one)
    if (au !== undefined && au !== true && Obj.lookupType(Obj.typeOf(o), "__rdivmod__") !== undefined) return NotImplemented;
    if ((au !== undefined && au !== true) || priorityDefers(o)) return NotImplemented;
    const items = arithOperand(bufferArray(o));
    if (isO(items) || isO(a) || pastInt64(items) || besideLarge(a, items)) unsupportedInput("divmod");
    if (!isOperand(o = Array.isArray(items) ? operand(items).arr : items)) return NotImplemented;
    return tuple([ret0(binaryK("floor_divide", a, o)), ret0(binaryK("remainder", a, o))]);
  }));
  M("__rdivmod__", fpOperator("divmod", true, false, ownOperand, (a: NDArray, o: any) => {
    if (a instanceof NDArray) o = readRational(o);
    // (an override that refuses, or one of its own, which has no divmod ufunc to be asked through)
    const au = overrideOf(o);
    if (au === null) auRefuse(o);
    if (au !== undefined && au !== true) return NotImplemented;
    const items = arithOperand(bufferArray(o));
    if (isO(items) || isO(a) || pastInt64(items) || besideLarge(a, items)) unsupportedInput("divmod");
    return !isOperand(o = Array.isArray(items) ? operand(items).arr : items) ? NotImplemented : tuple([ret0(binaryK("floor_divide", o, a)), ret0(binaryK("remainder", o, a))]);
  }));
  O.registerArrayBytes((x: any) => {
    if (!(x instanceof NDArray) || !(x as NDArray).isC()) return undefined;
    const b = Obj.callObj(Obj.getattr(x, "tobytes"), []);
    return b instanceof Obj.PyBytes ? b.a.subarray(0, b.n) : undefined;
  });
  const CMPS: [string, string][] = [["eq", "equal"], ["ne", "not_equal"], ["lt", "less"], ["le", "less_equal"], ["gt", "greater"], ["ge", "greater_equal"]];
  for (const [py, op] of CMPS) {
    // (the whole live array in C order for a flatiter on either side, independently of its cursor)
    const method = (left: FlatBase | FlatIter, o: any) => {
      const a = unflat(left);
      if (a instanceof NDArray) o = readRational(o);
      // A flatiter operator passes its C-order array to an override.
      const au = overrideOf(o, true);
      if (au !== undefined) return au === null || au === DEFER ? NotImplemented : viaUfunc(op, [a, o]);
      if (priorityDefers(o)) return NotImplemented;
      return compare(op, a, o, false);
    };
    M(`__${py}__`, method);
    Ty.method(FI, `__${py}__`, method);
  }
  M("__neg__", (a: NDArray) => isO(a) ? objValue(objUnary("negative", a)) : (O.FRESH.v = ret0(unary("negative", a)))).$fresh = true;
  // reuse a temporary operand t (see FRESH in ops.ts) for t op o or o op t
  const REUSE: Record<string, string> = { add: "add", sub: "subtract", mul: "multiply", truediv: "true_divide" };
  const plainOperand = (o: any) => (o instanceof NDArray ? Obj.typeOf(o) === A : typeof o === "number" || typeof o === "boolean" || o instanceof Obj.FloatBox);
  O.FRESH.inplace = (op: string, t: any, o: any, tLeft: boolean) => {
    if (!(t instanceof NDArray) || fpWatch || t.dt.kind === "b" || !plainOperand(o)) return undefined; // (watched: the operator's own way, which reports)
    const r = tLeft ? binary(REUSE[op], t, o, t, true) : binary(REUSE[op], o, t, t, true);
    if (r === undefined) return undefined;
    O.FRESH.v = r;
    return r;
  };
  M("__pos__", (a: NDArray) => isO(a) ? objValue(objUnary("positive", a)) : ret0(unary("positive", a)));
  M("__abs__", (a: NDArray) => isO(a) ? objValue(objUnary("absolute", a)) : ret0(unary("absolute", a)));
  M("__invert__", (a: NDArray) => isO(a) ? objValue(objUnary("invert", a)) : ret0(unary("invert", a)));
  // (each laid out as the array is, NumPy's order="K"; ndarray.copy alone has C order by default)
  const keptOrder = (a: any): any => orderedCopy(a, a.dt, "K");
  M("__copy__", keptOrder);
  // (an object array's elements are copied too, as NumPy's array_deepcopy does)
  M("__deepcopy__", (a: any, memo: any) => {
    const r = keptOrder(a);
    if (r instanceof ObjArray) {
      const deep = Obj.getattr(Obj.hooks.importModule("copy"), "deepcopy");
      for (let i = 0; i < r.data.length; i++) r.data[i] = Obj.callObj(deep, [r.data[i], memo]);
    }
    return r;
  });
  // A pickle in NumPy 2.5.1's format (lib/numpy/_core/multiarray.py), the bytes always inside it: there is no
  // pickle.PickleBuffer here to give them beside it
  const pickled = (name: string): any => Obj.getattr(Obj.hooks.importModule("numpy._core.multiarray"), name);
  M("__reduce__", (a: any) => tuple([pickled("_reconstruct"), tuple([A, tuple([0]), new Obj.PyBytes(new Uint8Array([98]))]), Obj.callObj(pickled("_array_state"), [a])]));
  M("__reduce_ex__", (a: any, protocol: any) => {
    return Obj.callObj(pickled("_reduce_ex"), [a, O.index(protocol)]);
  });
  // (the array itself becomes the one its state describes, whatever its elements: a list in it may already hold it)
  M("__setstate__", (a: any, state: any) => {
    const r = Obj.callObj(pickled("_state_array"), [state]);
    Object.setPrototypeOf(a, Object.getPrototypeOf(r));
    for (const k of ["dt", "data", "shape", "strides", "offset", "base", "ro", "fixedRO", "bufBase", "unaligned"]) Object.defineProperty(a, k, { value: r[k], writable: true, enumerable: true, configurable: true });
    return null;
  });
  // (ndarray.__array__(dtype=None, *, copy=None), array_getarray: the array itself unless its dtype is another or copy is
  // true, then a C-ordered copy, which copy=False refuses. Its arguments are read here, in CPython's order for NumPy's
  // messages: how many, dtype converted (once), how many by position, copy converted, then the names)
  const arrayOf = (a: any, pos: any[], names: string[] = [], values: any[] = []): any => {
    const given = pos.length + names.length;
    if (given > 2) raise(T.TypeError, `__array__() takes at most 2 ${pos.length ? "" : "keyword "}arguments (${given} given)`);
    const kw = new Map(names.map((k, i) => [k, values[i]]));
    const spec = (pos.length ? pos[0] : kw.get("dtype")) ?? null;
    const dt = spec === null ? null : dtypeScope(() => anySpec(spec));
    if (pos.length > 1) raise(T.TypeError, `__array__() takes at most 1 positional argument (${pos.length} given)`);
    const copyArg = kw.get("copy") ?? null;
    if (typeof copyArg === "string" || Obj.isinstance(copyArg, T.str)) raise(T.ValueError, "strings are not allowed for 'copy' keyword. Use True/False/None instead.");
    const force = copyArg !== null && O.truth(copyArg);
    if (pos.length && kw.has("dtype")) raise(T.TypeError, "argument for __array__() given by name ('dtype') and position (1)");
    for (const k of names) if (k !== "dtype" && k !== "copy") Obj.unexpectedKeyword("__array__", k, ["dtype", "copy"]);
    // (an equal descriptor, 'q' for 'l' too, is the array's dtype, PyArray_EquivTypes)
    if (!force && (dt === null || (dt instanceof DType && a.dt instanceof DType ? dtypeCode(dt) === dtypeCode(a.dt) : dt.name === a.dt.name))) return a;
    if (copyArg !== null && !force) raise(T.ValueError, NO_COPY_ERROR);
    return dt === null || (isO(a) && dt instanceof ObjDType) ? cp(a) : scalarMethod(a, orderedCopy(a, dt, "C") as NDArray);
  };
  const arrayMethodOf: any = M("__array__", (a: any, ...pos: any[]) => arrayOf(a, pos));
  arrayMethodOf.$kw = (pos: any[], names: string[], values: any[]) => arrayOf(pos[0], pos.slice(1), names, values);
  // (ndarray.copy(order='C'): NewLikeArray's layout for order, B1429; a complex64 scalar's copy still a scalar, #13679)
  // (order None is C, NumPy's method; any other value as np.copy reads it, refused by name when it is no order)
  M("copy", (a: any, order: any = "C") => {
    const o = order === "C" || order === null ? "C" : Obj.callObj(Obj.getattr(Obj.hooks.importModule("numpy"), "_array_order"), [order]);
    return scalarMethod(a, orderedCopy(a, a.dt, o) as NDArray);
  }, Obj.sig(["self", "order"]));
  M("tolist", (a: NDArray) => (isS(a) ? strTolist(a) : isO(a) ? objTolist(a) : tolist(a)));
  M("item", (a: NDArray, ...idx: any[]) => {
    // (an object array's element itself)
    if (isO(a)) return a.data[itemPos(a, idx)];
    // (a string array's element as a Python str)
    if (isS(a)) return a.data[itemPos(a, idx)];
    // (a 1-D array's a.item(i), the common call, inline: no position to unravel)
    if (idx.length === 1 && typeof idx[0] === "number" && a.shape.length === 1) {
      const n = a.shape[0];
      let i = idx[0];
      if (Number.isInteger(i) && i >= -n && i < n) return pyPlain(a.dt, a.data, a.offset + (i < 0 ? i + n : i) * a.strides[0]);
    }
    return pyPlain(a.dt, a.data, itemPos(a, idx));
  });
  M("reshape", (a: NDArray, ...s: any[]) => rs(a, shapeArg(s.length === 1 ? s[0] : tuple(s))));
  M("ravel", (a: NDArray) => rs(a, [a.size]));
  M("flatten", (a: NDArray) => cp(rs(a, [a.size])));
  M("transpose", (a: NDArray, ...axes: any[]) => tr(a, axes.length === 0 || (axes.length === 1 && axes[0] === null) ? null : permArg(axes.length === 1 ? axes[0] : tuple(axes))));
  M("swapaxes", (a: NDArray, x: any, y: any) => {
    const order = a.shape.map((_, i) => i);
    const i = normAxis(intNum(x), a.ndim, "axis1"), j = normAxis(intNum(y), a.ndim, "axis2");
    [order[i], order[j]] = [order[j], order[i]];
    return tr(a, order);
  });
  M("fill", (a: NDArray, v: any) => {
    if (isS(a)) {
      strSetitem(a, Obj.Ellipsis, strItem(v));
    } else if (isO(a)) {
      writable(a);
      loop1(a.shape, a.strides, a.offset, (p) => (a.data[p] = v));
    } else {
      writable(a);
      // (a Rational whose integer part the dtype holds, into no elements: nothing is stored)
      if (a.size === 0 && isWide(a.dt) && isRational(v)) {
        const n = BigInt(rationalPart(v, "numerator")) / BigInt(rationalPart(v, "denominator"));
        if (wrap64(a.dt, n) === n) return null;
      }
      v = exactScalar(a, v) ?? v;
      if (v instanceof PyArray || isSeq(v) || isOtherSeq(v) || Obj.typeOf(v) === T.bytearray || Obj.typeOf(v) === T.memoryview) v = elementValue(a.dt, v);
      if (isSmallInt(a.dt) && !(v instanceof NDArray)) admitSmallInt(a.dt, v, true, true, false);
      // (a float into int64/uint64 as NumPy packs it, by int(), as setitem does: NaN, infinity and values past the
      // dtype refused; a NumPy float into uint64 is cast instead)
      if (isWide(a.dt)) {
        const npFloat = typeName(v) === "float64" || typeName(v) === "float32";
        if (npFloat ? a.dt.kind !== "u" : (typeof v === "number" && !Number.isInteger(v)) || v instanceof Obj.FloatBox) v = toNum(v, a.dt);
      }
      const one = fillValue(a.dt, v);
      if (fpWatch && fpStored(a.dt, v)) assignRaw(a, one);
      else assign(a, one);
    }
    return null;
  });
  M("conj", (a: NDArray) => (isO(a) ? objValue(objUnary("conjugate", a)) : conj(a)));
  M("conjugate", (a: NDArray) => (isO(a) ? objValue(objUnary("conjugate", a)) : conj(a)));
  M("__buffer__", (_a: NDArray, _flags: any) => raise(T.NotImplementedError, "NumPy ndarray buffer export is not supported yet"));
  M("view", (a: NDArray, dtype: any = undefined) => {
    const dt = dtype === undefined ? a.dt : anySpec(dtype);
    if (dt.name !== a.dt.name) raise(T.NotImplementedError, "ndarray.view with a reinterpretation of storage is not supported yet");
    const v = dtypeView(a, dt instanceof DType ? dt : a.dt);
    return dt instanceof StrDType ? strView(v, dt) : isO(a) ? objView(v) : v;
  }, Obj.sig(["self", "dtype"]));
  m.ndarray = A;

  // (transpose's axes, as JS numbers)
  const permArg = (s: any): number[] => {
    if (Array.isArray(s)) return s.map((x: any) => intNum(x));
    if (s instanceof NDArray) return tolist(ravel(s)).map((x: any) => intNum(x));
    return [intNum(s)];
  };
  // (a shape: NumPy's checks on its exact dimensions, then a shape of doubles, one a double doesn't hold refused)
  const shapeArg = (s: any): number[] => shapeNums(shapeBig(s));
  // (a new array of a shape's exact dimensions: NumPy's checks, negative dimensions, its size limit and the memory
  // admission, on the exact values first; only then a dimension a double doesn't hold is refused)
  // (a str or object array's shape: NumPy's checks on the exact dimensions with its itemsize (4 bytes a character, 8
  // an object) before a dimension a double doesn't hold is refused)
  const shapeOf = (shape: any, itemsize: number): number[] => {
    const dims = shapeBig(shape);
    arrayTooBig(dims, itemsize);
    return shapeNums(dims);
  };
  const emptyOf = (dims: bigint[], dt: DType, like?: NDArray, order?: string): NDArray => {
    admitArray(dims, dt);
    const a = empty(shapeNums(dims), dt);
    // Set the layout before filling, including for non-scalar fill values.
    if (dt === D.complex64 && like && like.ndim === a.ndim) complexLayout(a, [like.strides], { order });
    return a;
  };
  // A copy or cast in a new array, laid out for order as NewLikeArray lays it out, whatever the two dtypes.
  function orderedCopy(a: NDArray | StrArray | ObjArray, dt: DType | StrDType | ObjDType, order: string) {
    if (isO(a)) return objAstype(a, dt, order);
    if (dt instanceof ObjDType) return toObj(a, order);
    if (isS(a)) return strAstype(a, dt, order);
    return dt instanceof StrDType ? numToStr(a, dt, order) : copyOrder(a, dt, order);
  }
  // (whether dt is a's dtype: an equal descriptor, or an unsized string one)
  const sameDtype = (a: FlatBase, dt: DType | StrDType | ObjDType) =>
    dt === a.dt || (dt instanceof DType && (a.dt as any) instanceof DType ? dtypeCode(dt) === dtypeCode(a.dt as DType) : dt.name === a.dt.name) || (isS(a) && dt instanceof StrDType && !dt.n);
  // (whether a's layout satisfies the order without a copy: C C-contiguous, F F-contiguous, K and A any; astype's A
  // needs either)
  const fitsOrder = (a: FlatBase, order: string, astypeA = false) =>
    order === "C" ? cContig(a as NDArray) : order === "F" ? fContig(a) : !(order === "A" && astypeA) || cContig(a as NDArray) || fContig(a);
  // Equivalent storage may be shared only when its layout also fits. On
  // a copy retain the source descriptor (e.g. q for a request for l).
  function arrayFromArray(a: NDArray | StrArray | ObjArray, dtype: any, copyFlag: boolean | null, order: string, converted = false) {
    const dt = dtype === null ? a.dt : anySpec(dtype);
    const same = sameDtype(a, dt);
    if (isComputed(a)) copyFlag ??= true;
    else if (!copyFlag && same && fitsOrder(a, order)) {
      if (a instanceof NDArray && dt instanceof DType && dt !== a.dt) return dtypeView(a, dt);
      if (isS(a) && dt instanceof StrDType && dt.n && dt !== a.dt) return strView(dtypeView(N(a), N(a).dt), dt);
      return a;
    }
    // (NumPy's own words where the dtype given is the array's and only the order needs the copy; not for an __array__ result or a buffer)
    if (copyFlag === false) raise(T.ValueError, same && dtype !== null && !converted && !isComputed(a) ? "Unable to avoid copy while creating a new array." : NO_COPY_ERROR);
    // A makes a plain copy contiguous, but a cast keeps the source axis order.
    return orderedCopy(a, same ? a.dt : dt, !same && order === "A" ? "K" : order);
  }
  // An array over a buffer's own memory. The original byte coordinates of a sliced view (a backwards one too) are kept.
  function sharedArray(obj: any): NDArray {
    const mv: PyMemoryView = Obj.callObj(T.memoryview, [obj]);
    const dt = mv.fmt === "q" ? D.longlong : mv.fmt === "Q" ? D.ulonglong : bufferItems(mv)?.dt ?? Object.values(D).find((d) => d.char === mv.fmt);
    if (!dt) return raise(T.NotImplementedError, `array from memoryview format '${mv.fmt}' is not supported`);
    return makeArray(mv.zeroDim ? [] : [BigInt(mv.n)], dt, mv, BigInt(mv.n ? mv.start : 0),
      mv.zeroDim ? [] : [BigInt(mv.step * mv.itemsize)], "C", mv.raw());
  }
  // array and asarray share the copy rules. A dtype conversion requires
  // storage, while a matching input can be reused when copy is None or False.
  function construct(obj: any, dtype: any, copyKw: any, order: string) {
    // (an array asked for as it is)
    if (obj instanceof NDArray && copyKw === null && order === "K" && (dtype === null || dtype === obj.dt) && !isComputed(obj)) return obj;
    conversion = ++conversions;
    // (a list or tuple of numbers into a numeric dtype or none given, the common small call: nothing below applies to it)
    if ((dtype === null || dtype instanceof DType) && (copyKw === null || copyKw === true) && (Obj.typeOf(obj) === T.list || Obj.typeOf(obj) === T.tuple)) {
      const flat = flatFromPy(obj, dtype);
      if (flat !== null) return flat;
    }
    if (typeof Obj.unbox(copyKw) === "string") raise(T.ValueError, "strings are not allowed for 'copy' keyword. Use True/False/None instead.");
    let mode = copyKw === null ? null : O.truth(copyKw);
    if (obj instanceof FlatIter) return arrayFromArray(flatArray(obj), dtype, mode === false ? false : null, order);
    // copy=False needs existing storage. Ask the protocol once and check
    // the returned array before allocating anything for a cast or re-layout.
    const converted = !anyArray(obj);
    // A buffer comes before an __array__ hook. Its array shares the exporter's memory, whatever the copy rule: what
    // follows copies it where one is asked for or needed.
    // (an array.array of characters is read as strings: its memory holds no string array's elements)
    const chars = obj instanceof PyArray && obj.tc === "u";
    if (chars && mode === false) {
      if (dtype !== null && strSpec(dtype)?.n !== 1) raise(T.ValueError, NO_COPY_ERROR);
      raise(T.NotImplementedError, "an array sharing the memory of an array.array of characters (copy=False) is not supported yet: Sagebrush's string arrays hold strings");
    }
    if (converted && typeof obj !== "number" && !chars && !strLike(obj) && arrayBufferProvider(obj) && !(Obj.typeOf(obj) === T.memoryview && obj.released)) {
      const cast = dtype === null || mode === false ? null : wideBufferCast(obj, anySpec(dtype));
      if (cast) mode = null;
      obj = cast ?? sharedArray(obj);
    }
    // (a Rational announces its array, which copy=False takes)
    // (a cast of it is a copy, refused before the value is looked at)
    if (mode === false && isRational(obj)) {
      const own: any = { dt: rationalScalar(obj)?.dt ?? OBJ_DT };
      if (dtype !== null && !sameDtype(own, anySpec(dtype))) raise(T.ValueError, NO_COPY_ERROR);
      obj = fromPy(obj, null, undefined, true);
    }
    if (mode === false && !anyArray(obj)) {
      const method = arrayMethod(obj);
      if (method === undefined) {
        // Python data is always copied. Its own errors (a dtype not understood, a ragged list) come first.
        if (dtype === null || !objSpec(dtype)) {
          if (dtype !== null) dtypeFor(obj, dtype);
          const dt = dtype === null ? null : anySpec(dtype);
          checkRagged(obj, MAX_DIMS, dt instanceof StrDType && !dt.n ? null : dt);
        }
        raise(T.ValueError, NO_COPY_ERROR);
      }
      if (dtype !== null) dtype = anySpec(dtype);
      // (str without a width, and the strings' own width: as fromPy has them, the method's array itself)
      const bare = dtype instanceof StrDType && !dtype.n;
      obj = viaArrayProtocol(obj, bare ? null : dtype, false, true, method);
      if (isS(obj) && dtype instanceof StrDType && (bare || dtype.n === obj.dt.n)) dtype = null;
    }
    if (anyArray(obj)) return arrayFromArray(obj, dtype, mode, order, converted);
    const a = fromPy(obj, dtype, mode ?? undefined, true);
    // (Python data in F order has F's strides on every axis, a length-1 one too, unlike an existing array's)
    if (order === "F" && isSeq(obj) && !protocolSeq(obj) && a.ndim > 1) return orderedCopy(a, a.dt, order);
    return order === "C" || order === "F" ? arrayFromArray(a, null, mode === false ? false : null, order) : a;
  }
  const conj = (a: NDArray) => {
    if (isS(a)) raise(T.TypeError, "cannot conjugate non-numeric dtype");
    if (!a.dt.cplx) return isO(a) ? objRefuse() : a;
    const c = copyOrder(a, a.dt.native, "K");
    for (let k = 0; k < c.size; k++) c.data[2 * k + 1] = -c.data[2 * k + 1];
    return c;
  };

  fn("array", (obj: any, dtype: any = null, copyFlag: any = true, ndmin: any = 0, order = "K") => dtypeScope(() => {
    // (ndmin checked first, as NumPy's: before any conversion or protocol call)
    // (the default skips the checks)
    if (ndmin === 0) {
      const before = fpCasts, r = construct(obj, dtype, copyFlag, order);
      if (fpWatch && fpCasts === before) fpCast(obj, r);
      return r;
    }
    if (typeof ndmin !== "number" || ndmin !== (ndmin | 0)) {
      if (Obj.isinstance(ndmin, T.float)) raise(T.TypeError, "integer argument expected, got float");
      ndmin = O.index(ndmin);
      ndminRange(ndmin);
    }
    const rank = Number(ndmin);
    if (rank > MAX_DIMS) raise(T.ValueError, `ndmin must be <= ndmax (${MAX_DIMS})`);
    const before = fpCasts, r: any = construct(obj, dtype, copyFlag, order);
    if (fpWatch && fpCasts === before) fpCast(obj, r);
    if (r.ndim >= rank) return r;
    // ndmin only inserts singleton axes. Preserve the offset, strides and
    // writeability of the existing view, even for a reversed or sliced input.
    const pad = rank - r.ndim;
    const first = order === "F" || (fContig(r) && !cContig(r)) || !r.ndim;
    const lead = first ? 1 : r.strides[0] * r.shape[0];
    // (exact integers only where a stride is past 2**53)
    const st = Number.isSafeInteger(lead) && r.strides.every(Number.isSafeInteger) ? null : exStrides(r);
    const strides = st ? fromExact([...Array(pad).fill(first ? 1n : st[0] * BigInt(r.shape[0])), ...st])
                       : [...Array(pad).fill(lead), ...r.strides];
    const v = viewOf(new NDArray(r.dt, r.data, [...Array(pad).fill(1), ...r.shape], strides, r.offset, r.base ?? r), r);
    return isS(r) ? strView(v) : isO(r) ? objView(v) : v;
  }));
  // (nested data as an object array of at most limit dimensions; discovered: deeper data refused)
  fn("_object_array", (obj: any, limit: number, discovered = false) => objFromPy(obj, discovered, undefined, limit));
  fn("asarray", (obj: any, dtype: any = null, copyKw: any = null, order = "K") =>
    dtypeScope(() => {
      const before = fpCasts, r = construct(obj, dtype, copyKw, order);
      if (fpWatch && fpCasts === before) fpCast(obj, r);
      return r;
    }));
  // Prove overlap by byte intervals for contiguous storage, including
  // a strided view wholly or partly inside its contiguous owner.
  // (reduceat's sums of floats: over the last axis of a, in C order, for each of the places at the element there and
  // NumPy's pairwise sum of those after it up to its end)
  fn("sum_sections", (a: NDArray, at: number[], end: number[]) => {
    const n = a.shape[a.ndim - 1], k = at.length, m = n ? a.size / n : 0, w = a.dt.cplx ? 2 : 1, d = a.data;
    const out = empty([...a.shape.slice(0, -1), k], a.dt), od = out.data;
    const sum = a.dt.cplx ? (a.dt === D.complex64 ? pairwiseCplx32 : pairwiseCplx) : a.dt === D.float32 ? pairwise32 : pairwise;
    for (let r = 0; r < m; r++) for (let i = 0; i < k; i++) for (let p = 0; p < w; p++) {
      const q = w * (a.offset + r * n + at[i]) + p, rest = end[i] - at[i] - 1;
      od[w * (r * k + i) + p] = rest > 0 ? d[q] + sum(d, q + w, rest, w) : d[q];
    }
    return out;
  });
  // (modf, frexp, ldexp and bitwise_count, of arrays in C order)
  fn("modf", (a: NDArray) => {
    const f = empty(a.shape, a.dt), t = empty(a.shape, a.dt), d = a.data, o = a.offset, n = a.size;
    for (let i = 0; i < n; i++) {
      const x = d[o + i], w = (t.data[i] = Math.trunc(x));
      // (the fraction has the number's sign, a zero one too; an infinity's is zero)
      f.data[i] = x !== x ? x : withSign(w === x ? 0 : x - w, signBit(x));
    }
    return tuple([f, t]);
  });
  fn("frexp", (a: NDArray) => {
    const m = empty(a.shape, a.dt), e = empty(a.shape, D.int32), d = a.data, o = a.offset, n = a.size;
    for (let i = 0; i < n; i++) [m.data[i], e.data[i]] = splitExp(d[o + i]);
    return tuple([m, e]);
  });
  fn("ldexp", (a: NDArray, b: NDArray) => {
    const r = empty(a.shape, a.dt), d = a.data, o = a.offset, bd = b.data, bo = b.offset, n = a.size, tiny = a.dt === D.float32 ? FP_TINY32 : FP_TINY;
    let over = false, under = false;
    for (let i = 0; i < n; i++) {
      const x = d[o + i], e = Number(bd[bo + i]);
      if (x === 0 || x - x !== 0) { r.data[i] = x; continue; }
      const exact = scaleExp(x, e), v = (r.data[i] = exact, r.data[i]);
      if (v - v !== 0) over = true;
      // (rounded up to the smallest normal number, it was below it)
      else if (Math.abs(v) <= tiny && scaleExp(v, -e) !== x) under = true;
    }
    return tuple([r, over, under]);
  });
  fn("bit_count", (a: NDArray) => {
    const r = empty(a.shape, D.uint8), d = a.data, o = a.offset, n = a.size;
    for (let i = 0; i < n; i++) {
      const v = Math.abs(Number(d[o + i])), low = v % 4294967296;
      r.data[i] = bitsOf(low | 0) + (v > low ? bitsOf(((v - low) / 4294967296) | 0) : 0);
    }
    return r;
  });
  fn("shares_memory", (a: any, b: any) => {
    // (strings and objects, in a plain list: places in the same one)
    if (listed(a) || listed(b)) return listed(a) && listed(b) && a.size > 0 && b.size > 0 && (a.data as any) === b.data && rangesMeet(a, 1, b, 1);
    if (!a.size || !b.size || a.data.buffer !== b.data.buffer) return false;
    const [al, ah] = byteExtent(a), [bl, bh] = byteExtent(b);
    if (al >= bh || bl >= ah) return false;
    if (al === bl || ah === bh || (al < bl && (a.isC() || fContig(a))) || (bl < al && (b.isC() || fContig(b)))) return true;
    // First element whose end lies strictly past the interval start.
    // For two equally spaced progressions it suffices to test the later
    // start against the earlier progression (all relative phases repeat).
    const hits = (x: NDArray, start: number, lo: number, hi: number) => {
      const step = Math.abs(x.strides[0]) * x.dt.itemsize;
      if (!step) return start < hi && start + x.dt.itemsize > lo;
      const i = Math.max(0, Math.floor((lo - start - x.dt.itemsize) / step) + 1);
      return i < x.size && start + i * step < hi;
    };
    if (a.ndim === 1 && (b.isC() || fContig(b))) return hits(a, al, bl, bh);
    if (b.ndim === 1 && (a.isC() || fContig(a))) return hits(b, bl, al, ah);
    if (a.ndim === 1 && b.ndim === 1 && Math.abs(a.strides[0] * a.dt.itemsize) === Math.abs(b.strides[0] * b.dt.itemsize))
      return al < bl ? hits(a, al, bl, bl + b.dt.itemsize) : hits(b, bl, al, al + a.dt.itemsize);
    return rangesMeet(a, a.dt.itemsize, b, b.dt.itemsize);
  });
  fn("_can_cast_to_unicode", (src: NDArray | StrArray | ObjArray, dst: StrArray) => {
    if (src instanceof ObjArray) return false;
    const len = src instanceof StrArray ? src.dt.n : defaultLen(src.dt);
    return len <= dst.dt.n;
  });
  fn("empty", (shape: any, dtype: any = null, castResult = false) => dtypeScope(() => {
    // (an object array's elements start as None, as NumPy's)
    if (objSpec(dtype)) return objEmpty(shapeOf(shape, OBJ_DT.itemsize));
    const sd = strSpec(dtype);
    const out = sd !== null ? strFull(shapeOf(shape, sd.n ? sd.itemsize : 4), "", sd.n ? sd : strDtype(1)) : emptyOf(shapeBig(shape), toDtype(dtype));
    // The final blockwise result uses the whole iterator's layout.
    if (castResult && out instanceof NDArray && out.dt === D.complex64 && mulHint)
      complexLayout(out, [], mulHint);
    return out;
  }));
  fn("zeros", (shape: any, dtype: any = null, like?: NDArray, order?: string) => dtypeScope(() => {
    if (objSpec(dtype)) return objFull(shapeOf(shape, OBJ_DT.itemsize), 0);
    const sd = strSpec(dtype);
    return sd !== null ? strFull(shapeOf(shape, sd.n ? sd.itemsize : 4), "", sd.n ? sd : strDtype(1)) : emptyOf(shapeBig(shape), toDtype(dtype), like, order);
  }));
  fn("ones", (shape: any, dtype: any = null, like?: NDArray, order?: string) => dtypeScope(() => {
    if (objSpec(dtype)) return objFull(shapeOf(shape, OBJ_DT.itemsize), 1);
    const sd = strSpec(dtype);
    if (sd !== null) return strFull(shapeOf(shape, sd.n ? sd.itemsize : 4), "1", sd.n ? sd : strDtype(1));
    const a = emptyOf(shapeBig(shape), toDtype(dtype), like, order);
    if (a.dt.cplx) for (let k = 0; k < a.size; k++) a.data[2 * k] = 1;
    else a.data.fill(1);
    return a;
  }));
  fn("full", (shape: any, value: any, dtype: any = null, like?: NDArray, order?: string) => dtypeScope(() => {
    conversion = ++conversions;
    // (a Rational: its array, cast as NumPy's copyto casts it)
    if (isRational(value) && (dtype !== null || !pastInt64(value))) value = fromPy(value, dtype, undefined, true);
    // (an object dtype, or a value no number or string is, such as None: every element that value)
    // (or a Python int past both int64 and uint64, an object array's, as NumPy discovers it)
    if (objSpec(dtype) || (dtype === null && !anyArray(value) && !isSeq(value) && (pyScalar(value) === null || pyIntPastWide(pyScalar(value))) && !strLike(value))) return objFull(shapeOf(shape, OBJ_DT.itemsize), value);
    // (a sequence whose discovered dtype is object, such as [None, 1]: that object array, broadcast)
    if (dtype === null && isSeq(value) && !strLike(value)) {
      const r: any = fromPy(value, null, undefined, true);
      if (r instanceof ObjArray) return objFull(shapeOf(shape, OBJ_DT.itemsize), r);
    }
    // (an unsized str dtype ('U', str) is U1, as NumPy's full: the value cut to one character)
    const sd0 = dtype !== null ? strSpec(dtype) : null, sd = sd0 !== null && !sd0.n ? strDtype(1) : sd0;
    if (sd !== null || (dtype === null && strArg(value))) return strFull(shapeOf(shape, (sd ?? strOperand(value).dt).itemsize), value, sd);
    if (dtype !== null && value instanceof Obj.PyBytes && !(value instanceof Obj.PyByteArray)) {
      // (bytes into a numeric dtype: parsed; into bool, whether there are any)
      const a = emptyOf(shapeBig(shape), toDtype(dtype), like, order), one = empty([], a.dt), v = text(value);
      if (a.dt.kind === "b") one.data[0] = +(v.n > 0);
      else fill(one, v);
      assign(a, one);
      return a;
    }
    if (strArg(value)) {
      // (strings into a numeric dtype: parsed, as NumPy's np.full(2, '5', dtype=int))
      const a = emptyOf(shapeBig(shape), toDtype(dtype), like, order);
      assign(a, wholeShape(value, () => strFromPy(value, dtype), dtype) as NDArray);
      return a;
    }
    if (dtype !== null && toDtype(dtype).isInt) {
      if (value === null) raise(T.TypeError, "int() argument must be a string, a bytes-like object or a real number, not 'NoneType'");
      // copyto casts complex fills as arrays, with one ComplexWarning.
      if (value instanceof PyComplex) value = fromPy(value);
    }
    // (a Python value into int64/uint64 converted once, by the admission; a float one cast, as NumPy's copyto
    // (casting='unsafe') casts it, #2149)
    if (dtype !== null && ((isWide(toDtype(dtype)) && !(value instanceof NDArray) && !isPyFloat(value)) || noneInto(toDtype(dtype), value))) {
      const a = emptyOf(shapeBig(shape), toDtype(dtype), like, order);
      // (a sequence into int64: its own array first, then cast unsafely, as NumPy's copyto: np.full(1, [2**63],
      // dtype=np.int64) wraps to -2**63; one discovered as an object array, such as [2**64], converted item by item
      // and refused, as is one holding an object, such as [2**63, Fraction(3, 2)]: each item converted as an int)
      const seq = a.dt === D.int64 && isSeq(value) && !strLike(value) && !hasObjectItem(value) ? fromPy(value, null, undefined, true) : null;
      assign(a, seq instanceof NDArray ? seq : fromPy(value, a.dt));
      return a;
    }
    if (dtype !== null && isSmallInt(toDtype(dtype)) && !(value instanceof NDArray)) admitSmallInt(toDtype(dtype), value, false, false, false);
    const v = operand(value);
    // (a Python int discovered as an array's element is: uint64 past int64, #2031)
    const dt = dtype !== null ? toDtype(dtype) : v.weak ? pyIntDtype(v.weak) : v.arr.dt;
    const a = emptyOf(shapeBig(shape), dt, like, order);
    assign(a, isWide(dt) && !(value instanceof NDArray) && !isPyFloat(value) ? fromPy(value, dt) : v.arr);
    return a;
  }));
  fn("arange", (start: any, stop: any = null, step: any = null, dtype: any = null) => {
    if (stop === null) {
      stop = start;
      start = 0;
    }
    if (step === null) step = 1;
    const scalar = (v: any) => v instanceof NDArray && v.ndim === 0 ? pyScalarOf(v.dt, v.data, v.offset) : v;
    const originalStart = start;
    start = scalar(start);
    stop = scalar(stop);
    step = scalar(step);
    const ws = [start, stop, step].map((v) => pyScalar(v));
    const isint = ws.every((w) => w && (w.kind === "i" || w.kind === "b") && (!w.dt || w.dt.isInt));
    const complex = ws.some((w) => w?.kind === "c");
    const quotient = complex ? pyScalar(O.truediv(O.sub(stop, start), step)) : null;
    if (complex && (!quotient || !ws[0])) raise(T.TypeError, "arange: expected scalar arguments");
    if (quotient && !quotient.dt && objSpec(dtype)) raise(T.TypeError, "must be real number, not complex");
    const dt = dtype !== null ? toDtype(dtype) : complex ? D.complex128 : isint ? D.int64 : D.float64;
    // NumPy's _calc_length computes the quotient in the arguments' own
    // arithmetic. For a complex output and a Python complex quotient
    // (including complex128), use the smaller of the two ceilings.
    const ceiling = (q: number) => {
      const c = Math.ceil(q);
      if (Number.isNaN(c)) raise(T.ValueError, "arange: cannot compute length");
      if (!(c >= -9223372036854775808 && c <= 9223372036854775807)) raise(T.ValueError, "Maximum allowed size exceeded");
      return Math.max(0, c);
    };
    let n: number, s0 = 0, second = 0;
    if (quotient) {
      const q = quotient;
      if (!dt.cplx && !q.dt) raise(T.TypeError, "must be real number, not complex");
      // NumPy casts a complex64 quotient to real when computing length,
      // as it does for a NumPy complex scalar with a real output dtype.
      const realLength = !dt.cplx || q.dt === D.complex64;
      if (realLength) warnComplexCast();
      n = ceiling(q.v);
      if (!realLength) n = Math.min(n, ceiling(q.im!));
    } else {
      s0 = toNum(start);
      const span = toNum(stop) - s0, st = toNum(step);
      if (st === 0) raise(T.ZeroDivisionError, "division by zero");
      const q = span / st;
      // A quotient that underflows to 0 from a nonzero span gives one
      // element, or none if negative.
      n = q === 0 && span !== 0 ? (Object.is(q, -0) ? 0 : 1) : ceiling(q);
      second = s0 + st;
    }
    // (an integer progression into int64/uint64: computed exactly, each
    // value admitted: arange(2**53, 2**53 + 4) never rounds)
    if (isint && isWide(dt)) {
      const big = (w: Weak) => w.big ?? BigInt(w.v);
      const [b0, b1, bs] = ws.map((w) => big(w!));
      const span = b1 - b0;
      const nb = span <= 0n === bs > 0n ? 0n : (span + bs - (bs > 0n ? 1n : -1n)) / bs;
      // (the same admission as every array's, before the length is a number)
      admitArray([nb < 0n ? 0n : nb], dt);
      const N = Number(nb < 0n ? 0n : nb);
      const out = empty([N], dt);
      // (every value a safe integer (the first and the last are, the rest lie between; so is every offset i * step from
      // the first, and the step itself, so a huge step of a one-element range is never Infinity times 0), and none negative for uint64: each one exactly in doubles, as admitWide admits it, without a BigInt an element)
      const SAFE = 2n ** 53n - 1n, bl = N > 0 ? b0 + BigInt(N - 1) * bs : b0;
      if (N > 0 && b0 <= SAFE && b0 >= -SAFE && bl <= SAFE && bl >= -SAFE && bl - b0 <= SAFE && b0 - bl <= SAFE && bs <= SAFE && bs >= -SAFE && (dt.kind === "i" || (b0 >= 0n && bl >= 0n))) {
        const d = out.data, x0 = Number(b0), xs = Number(bs);
        for (let i = 0; i < N; i++) d[i] = x0 + i * xs;
        return out;
      }
      for (let i = 0; i < N; i++) out.data[i] = admitWide(b0 + BigInt(i) * bs, dt);
      return out;
    }
    // (the values as NumPy's: the first two set from start and start + step,
    // the rest filled in the dtype's own arithmetic from them, start + i *
    // delta with delta = second - first (arraytypes.c.src, @NAME@_fill): so
    // arange(-1, 1, 0.1)[10] is -2.220446049250313e-16, and
    // arange(0, 5, 0.5, dtype=int) is all zeros, as NumPy's)
    if (dt.kind === "b" && n > 2) raise(T.TypeError, "arange() is only supported for booleans when the result has at most length 2.");
    const a = empty([n], dt);
    const d = a.data, w = dt.cplx ? 2 : 1;
    if (complex) {
      // Pack the first two values independently of the length cast.
      // Python int/float conversions preserve scalar errors and NumPy's
      // per-value warnings. A 0-d array converts through its Python item.
      const put = (i: number, value: any) => {
        if (value instanceof NDArray && !value.ndim) value = pyPlain(value.dt, value.data, value.offset);
        if (dt.cplx) [d[2 * i], d[2 * i + 1]] = toC(value);
        else if (dt.kind === "b") d[i] = +O.truth(value);
        else {
          // Attribute every cast to the arange call, including under
          // the default warning filter (one warning per source line).
          if (value instanceof PyComplex && isNpComplex(value)) {
            warnComplexCast();
            value = O.mkfloat(value.re);
          }
          d[i] = castNum(dt, toNum(dt.isInt ? Ty.intCall(value) : Ty.floatCall(value), dt));
        }
      };
      if (n > 0) put(0, originalStart);
      if (n > 1) put(1, O.add(start, step));
    } else {
      // (set as items: a Python integer past a narrow integer dtype refused, where a later value wraps; a value past
      // float32's range an overflow in the cast)
      const seed = (v: number) => {
        if (dt.isInt && !isWide(dt) && Number.isFinite(v)) checkWeakRange(dt, pyScalar(Number.isSafeInteger(Math.trunc(v)) ? Math.trunc(v) : BigInt(Math.trunc(v)))!);
        if (dt.ctor === Float32Array) floatCastOverflow(dt, v);
        return castNum(dt, v);
      };
      if (n > 0) d[0] = seed(s0);
      if (n > 1) d[w] = seed(second);
    }
    if (n > 2) {
      const x0 = d[0], x1 = d[w];
      if (dt.cplx) {
        // Both parts use the first two values after the dtype cast.
        const round = dt.ctor === Float32Array ? Math.fround : (x: number) => x;
        const re = round(x1 - x0), im = round(d[3] - d[1]);
        for (let i = 2; i < n; i++) {
          d[2 * i] = x0 + round(round(i) * re);
          d[2 * i + 1] = d[1] + round(round(i) * im);
        }
      } else if (dt.kind === "f" && dt.ctor === Float32Array) {
        // (float arithmetic, as C's: i converted to float, each operation rounded)
        const del = Math.fround(x1 - x0);
        for (let i = 2; i < n; i++) d[i] = Math.fround(x0 + Math.fround(Math.fround(i) * del));
      } else if (dt.kind === "f") {
        const del = x1 - x0;
        for (let i = 2; i < n; i++) d[i] = x0 + i * del;
      } else if (isWide(dt)) {
        // (int64 and uint64: exact, and refused past what the store holds)
        const b0 = BigInt(x0), del = BigInt(x1) - b0;
        for (let i = 2; i < n; i++) d[i] = admitWide(b0 + BigInt(i) * del, dt);
      } else {
        // (a narrower integer: delta and each value wrap to the type, as C's store)
        const wrap = new (dt.ctor as any)(1);
        wrap[0] = x1 - x0;
        const del = wrap[0];
        for (let i = 2; i < n; i++) d[i] = x0 + i * del;
      }
    }
    return a;
  });
  fn("_logspace_power", (base: any, exponents: NDArray) => binary("power", base, exponents, null, false, { spacing: true }));
  fn("_geomspace_rotate", (values: NDArray, phase: NDArray) => binary("multiply", values, phase, null, false, { spacing: true }));
  fn("linspace", (start: any, stop: any, num: any = 50, endpoint: any = true, dtype: any = null, retstep: any = false) => {
    // (num as operator.index takes it: an int, not a float; admitted before
    // anything is allocated or computed)
    // (a NumPy scalar refused by its NumPy name, as NumPy's TypeError says it,
    // 'numpy.float32'; NumPy 2's bool has no __index__; the correctness review's CORR-PR55-1)
    const nt = Obj.typeOf(num);
    const npName = nt.$module === "numpy" ? `numpy.${nt.$qualname}` : null;
    const notIndex = () => raise(T.TypeError, `'${npName}' object cannot be interpreted as an integer`);
    if (npName !== null && nt.$qualname === "bool") notIndex();
    let ni: number | bigint;
    try {
      ni = O.index(num);
    } catch (e) {
      if (npName !== null && Obj.isinstance(e, T.TypeError)) notIndex();
      throw e;
    }
    if (ni < 0) raise(T.ValueError, `Number of samples, ${ni}, must be non-negative.`);
    const dt = dtype !== null ? toDtype(dtype) : D.float64;
    admitArray([typeof ni === "bigint" ? ni : BigInt(ni)], dt);
    const n = Number(ni);
    const a = toNum(start), b = toNum(stop);
    const div = O.truth(endpoint) ? n - 1 : n;
    const delta = b - a;
    const step = div > 0 ? delta / div : NaN;
    const out = empty([n], dt);
    // as NumPy's linspace, in float64: arange(num) * step + start (with a
    // step that underflows to 0, arange(num) / div * delta; with div <= 0,
    // arange(num) * delta, so linspace(0, inf, 1) is nan); the end point set
    // exactly; floored for an integer dtype before the cast
    // (each value computed and stored in one pass: no scratch array)
    const last = O.truth(endpoint) && n > 1 ? n - 1 : -1;
    // (and cast as astype casts, with its warning)
    const floor = dt.kind === "i" || dt.kind === "u";
    castInvalid = false;
    for (let i = 0; i < n; i++) {
      const y = i === last ? b : (div > 0 ? (step === 0 ? (i / div) * delta : i * step) : i * delta) + a;
      out.data[(dt.cplx ? 2 : 1) * i] = floor ? floatToInt(dt, Math.floor(y)) : castNum(dt, y);
    }
    if (floor) warnInvalidCast();
    // (with retstep, also the step as NumPy's for float64 endpoints: delta / div, the float64 computed above, or
    // None for div <= 0, whose step is NumPy's Python nan; and div, so lib/numpy computes another endpoints' type's
    // step without reading endpoint again: it is read twice, for div and for the end point, never again, #B1349)
    return O.truth(retstep) ? tuple([out, div > 0 ? pyScalarOf(D.float64, [step], 0) : null, div]) : out;
  });
  fn("eye", (n: any, mm: any = null, k: any = 0, dtype: any = null) => {
    const N = intNum(n), Mm = mm === null ? N : intNum(mm), K = intNum(k);
    const a = empty([N, Mm], toDtype(dtype));
    for (let i = 0; i < N; i++) {
      const j = i + K;
      if (j >= 0 && j < Mm) a.data[(a.dt.cplx ? 2 : 1) * (i * Mm + j)] = 1;
    }
    return a;
  });

  // operations
  // (a comparison ufunc of an object array: each pair by Python's operator, as the operators; any other refuses)
  // (a ufunc call's order=, its result's layout (laidOut), for the call: "C", "F", "A" or "K" (None), B1429)
  const inOrder = <R>(order: any, f: () => R): R => {
    const o = orderArg(order);
    if (o === "K") return f();
    const old = ufuncOrder;
    ufuncOrder = o;
    try {
      return f();
    } finally {
      ufuncOrder = old;
    }
  };
  for (const op of Object.keys(BIN)) fn("u_" + op, (x: any, y: any, order: any = null) => (isO(x) ? (OBJ_CMP[op] ? objCompareOut(op, x, y) : objResult(op, x, y)) : isO(y) ? (OBJ_CMP[op] ? objCompareOut(op, y, x, true) : objResult(op, x, y))
    : !OBJ_CMP[op] && (pastInt64(x) || pastInt64(y)) ? objResult(op, x, y) : inOrder(order, () => binaryK(op, x, y))));
  // (a ufunc's own call, ufunc true: NotImplemented where an operand's type defines __array_ufunc__, NEP 13, so that the
  // ufunc asks it; a Python or NumPy scalar, a list and a plain value are passed without a type lookup)
  for (const op of Object.keys(UN)) fn("u_" + op, (x: any, operator: boolean = false, ufunc: boolean = false, order: any = null) => {
    // (an np.float64 or a Python float: unaryRaw's float64 0-d path on one-element buffers, the same kernels and
    // bits, without making the arrays, #4191)
    x = readRational(x, true);
    const v = O.f64Scalar(x);
    if (v !== undefined) {
      const r = f64Unary(op, v);
      if (r !== undefined) return O.f64Make(r);
    }
    if (ufunc && overrides(x)) return NotImplemented;
    if (Array.isArray(x) || isOtherSeq(x) || sageSeq(x) || givesArray(x)) {
      x = arithOperand(x);
    }
    if (isO(x)) return (op === "log" ? rationalLog(x) : null) ?? objValue(objUnary(op, x));
    if (objectInt(x)) return intUnary(op, x);
    // (a Rational past int64: the object loop)
    if (pastInt64(x)) {
      const o = objFromPy(x, true);
      return op === "log" ? pyScalarOf(D.float64, rationalLog(o)!.data, 0) : objUnary(op, o).data[0];
    }
    if (UN_BIG[op] !== undefined) {
      const w = pyScalar(x, true);
      // (a Python int past 2**53 is an int64 or uint64 scalar, exactly)
      if (w && w.dt === null && w.kind === "i" && w.big !== undefined) {
        // (past those, an object: its own operator's Python int)
        if (w.big < -(2n ** 63n) || w.big >= 2n ** 64n) return UN_BIG[op](w.big);
        w.dt = w.big < 2n ** 63n ? D.int64 : D.uint64;
      }
      if (w?.dt && isWide(w.dt)) {
        const r = UN_BIG[op](scalarBig(w)), wrapped = wrap64(w.dt, r);
        if (operator && (op === "negative" || op === "absolute") && wrapped !== r) scalarStatus("over", `scalar ${op}`);
        return pyScalarOf(w.dt, [wrapped], 0);
      }
    }
    const scalar = square64Cached && scalar64(x) && !mulHint;
    const r = inOrder(order, () => unary(op, x, { ...mulHint, scalar }));
    if (op === "square" && r.dt === D.complex64 && !mulHint?.sources) square64Cached = true;
    if (fpWatch && operator && (op === "negative" || op === "absolute") && !(x instanceof NDArray)) {
      // (an integer scalar whose negative or absolute value wrapped)
      const a = pyScalar(x, true), b = pyScalar(ret0(r), true);
      if (a?.dt?.isInt && b && (op === "negative" || scalarBig(a) < 0n) && -scalarBig(a) !== scalarBig(b)) scalarStatus("over", `scalar ${op}`);
    }
    // (a 0-d result, of a 0-d array too, NumPy's scalar)
    return ret0(r);
  });
  const wideInexact = (x: any): boolean => {
    const w = pyScalar(x, true);
    return w !== null && w.dt !== null && isWide(w.dt) && w.inexact === true;
  };
  fn("binary", (op: string, x: any, y: any, operator: boolean = false, ufunc: boolean = false, order: any = null, target: any = null, where: NDArray | true | null = null) => {
    if (!fpWatch || !operator || CMP_OPS[op]) return binaryFn(op, x, y, operator, ufunc, order, target, where);
    const since = fpMark();
    const r = binaryFn(op, x, y, operator, ufunc, order, target, where);
    if (r !== NotImplemented && op !== "divmod" && !op.startsWith("logical")) {
      const scalars = !(x instanceof NDArray) && !(y instanceof NDArray), name = op === "true_divide" ? "divide" : op;
      fpCheck(op, (scalars ? "scalar " : "") + name, x, y, r, null, since);
      if (scalars && fpWides === since[0]) scalarWraps(op, x, y, r);
    }
    return r;
  });
  // (a scalar operator whose integer result wrapped: an overflow, as no array's is)
  const scalarWraps = (op: string, x: any, y: any, r: any) => {
    if (op !== "add" && op !== "subtract" && op !== "multiply") return;
    const a = pyScalar(x, true), b = pyScalar(y, true), c = pyScalar(r, true);
    if (!a || !b || !c || !integralScalar(a) || !integralScalar(b) || !c.dt?.isInt || a.dt?.kind === "b") return;
    const u = scalarBig(a), v = scalarBig(b);
    if ((op === "add" ? u + v : op === "subtract" ? u - v : u * v) !== scalarBig(c)) scalarStatus("over", `scalar ${op}`);
  };
  const binaryFn = (op: string, x: any, y: any, operator: boolean, ufunc: boolean, order: any, target: any, where: NDArray | true | null): any => {
    // (a Rational beside an array or a number)
    const number = (v: any): boolean => typeof v === "number" || v instanceof Obj.FloatBox || isRational(v);
    if (isRational(x) || isRational(y)) {
      const xa = x instanceof NDArray, ya = y instanceof NDArray;
      if ((xa || number(x)) && (ya || number(y))) [x, y] = [readRational(x, !ya), readRational(y, !xa)];
    }
    if (ufunc && (overrides(x) || overrides(y))) return NotImplemented;
    // A direct ufunc override sees the original iterators before conversion.
    const x0 = x, y0 = y, read = OBJ_CMP[op] ? asOperand : arithOperand;
    x = read(x);
    y = read(y);
    if (objectInt(x) || objectInt(y)) {
      // (a list beside one: its array)
      if (sageInts()) [x, y] = [x, y].map((v) => (Array.isArray(v) ? fromPy(v, null, undefined, true) : v));
      if ((isO(x) || isO(y)) && !OBJ_CMP[op]) return objResult(op, x, y);
      const kind = (v: any): string => (v instanceof NDArray ? v.dt.kind : Array.isArray(v) ? "" : pyScalar(v, true)?.kind ?? "");
      // (the loops that give one of the operands itself)
      const picks = /^(f?(max|min)|logical_(and|or)$)/.test(op), loop = BINOPS.some((b) => b[1] === op) || picks, arrays = x instanceof NDArray || y instanceof NDArray;
      // (integers in a session of Sage's: the object loop, where it has the operation)
      if (loop && [x, y].every((v) => (picks ? /[iubfc]/ : /[iub]/).test(kind(v))) && sageInts()) return objResult(op, x, y);
      const plain = (v: any) => O.isPyInt(v) || (sageInts() && /[iubf]/.test(kind(v)));
      if (OBJ_CMP[op] && !arrays && plain(x) && plain(y)) return objCompareOut(op, objOperand(x), y);
      for (const v of [x, y]) if (loop && objectInt(v) && !Number.isFinite(Number(v)) && kind(v === x ? y : x) !== "") raise(T.OverflowError, "int too large to convert to float");
    }
    if (op === "divmod" || BIG_OPS[op] || CMP_OPS[op] || op === "true_divide") {
      // (a 0-d array as its scalar, in a ufunc's words)
      const zero = target === null && op !== "divmod" ? ret0 : (v: any) => v;
      const a = pyScalar(zero(x), true), b = pyScalar(zero(y), true);
      if (a && b && integralScalar(a) && integralScalar(b) && ((a.dt && isWide(a.dt)) || (b.dt && isWide(b.dt)))) {
        return wideScalarBinary(op, a, b, operator && !(x instanceof NDArray) && !(y instanceof NDArray));
      }
    }
    if (op === "divmod") return NotImplemented;
    // (a comparison ufunc, but of two numbers, below)
    if (OBJ_CMP[op] && !(pyScalar(x, true) !== null && pyScalar(y, true) !== null && !wideInexact(x) && !wideInexact(y)
        && ((!ufunc && !operator && where === null) || op === "equal" || op === "not_equal" || (pyScalar(x, true)!.kind !== "c" && pyScalar(y, true)!.kind !== "c")))) return inOrder(order, () => compare(op, x, y, !(operator && complexOrder(op, x, y)), where === true ? null : where, !ufunc && !operator && where === null));
    // (an object array: a comparison pair by pair by Python's operator; any other ufunc refused)
    if ((isO(x) && !isO(x0)) || (isO(y) && !isO(y0))) return objBinary(op, x, y);
    if (target === null && (where === null || where === true) && ((isO(x) && isRational(y0)) || (isO(y) && isRational(x0)))) {
      const py = BINOPS.find((b) => b[1] === op)?.[0];
      return py === undefined ? objResult(op, x, y) : objRational(isO(x) ? x : x0, isO(y) ? y : y0, py);
    }
    if (isO(x) || isO(y)) return objResult(op, x, y);
    // (a Rational past int64: the object loop)
    if (pastInt64(x) || pastInt64(y)) return objResult(op, x, y);
    if (op === "add") {
      // Discover the entire sequence, including mixed lists and cycles.
      if (Array.isArray(x)) x = fromPy(x, null, undefined, true);
      if (Array.isArray(y)) y = fromPy(y, null, undefined, true);
      if (strArg(x) || strArg(y)) return strAdd(x, y, order ?? mulHint?.order, isS(target) ? target : undefined);
    }
    // two real scalars (np.float64(1.5) + 2 ...): compute directly
    if (!(x instanceof NDArray) && !(y instanceof NDArray)) {
      // (a string array: its comparisons, a flipped one for a string on the left; else refused)
      if (x instanceof StrArray) return STR_CMP[op] ? strCompareOut(op, x, y, true) : strRefuse();
      if (y instanceof StrArray) return STR_CMP[op] ? strCompareOut(STR_FLIP[op], y, x, true, true) : strRefuse();
      // (a string scalar, np.str_ or str: a comparison ufunc as of its 0-d string array, np.equal(np.str_('\0'), '')
      // np.True_)
      if (STR_CMP[op] && strLike(x)) return strCompareOut(op, strScalarArray(x), y, true);
      if (STR_CMP[op] && strLike(y)) return strCompareOut(STR_FLIP[op], strScalarArray(y), x, true, true);
      const wa = pyScalar(x, true), wb = pyScalar(y, true);
      const spec = BIN[op];
      if (wa && wb && wa.kind !== "c" && wb.kind !== "c" && spec) {
        const A = { arr: { dt: wa.dt ?? scalarDtype(wa) } as NDArray, weak: wa.dt ? null : wa };
        const B = { arr: { dt: wb.dt ?? scalarDtype(wb) } as NDArray, weak: wb.dt ? null : wb };
        const ct = resultType(A, B);
        const bitwise = op.startsWith("bitwise") || op.endsWith("_shift");
        // Wide scalars can hold exact integers beyond double precision. Keep these operations in BigInt
        // through wrapping and scalar construction so they never enter double-backed array storage.
        if (isWide(ct) && (bitwise || FAST_WIDE.has(op))) {
          if (A.weak?.kind === "i") checkWeakRange(ct, A.weak);
          if (B.weak?.kind === "i") checkWeakRange(ct, B.weak);
          const a = wa.big ?? BigInt(wa.v), b = wb.big ?? BigInt(wb.v);
          return pyScalarOf(ct, [wrap64(ct, BIG_OPS[op](a, b))], 0);
        }
        for (const w of [wa, wb]) if (w.dt && isWide(w.dt) && w.inexact) wideRefuse(w.dt);
        // Bitwise ufuncs and shifts have no float loop. The array kernel handles those errors.
        // hypot needs the original NaN bits even for two scalars.
        if (ct.kind === "f" && !spec.noBool && !bitwise && op !== "hypot") {
          const rt = spec.out === "bool" ? D.bool : ct;
          const f = op === "logaddexp2" && ct === D.float32 ? logaddexp2f : spec.f;
          // (each operand in the loop's type first: a Python float with a float32 scalar is the float32 nearest)
          const v = ct === D.float32 ? castNum(rt, f(Math.fround(wa.v), Math.fround(wb.v))) : castNum(rt, f(wa.v, wb.v));
          // (a NaN not in a new array, which can lose its sign: ffloordiv)
          return pyScalarOf(rt, v !== v ? Float64Array.of(v) : [v], 0);
        }
      }
    }
    // (two scalars whose loop is complex64: NumPy's scalar math, in float32, each operand cast to complex64 first.
    // Its product is the operator's alone: np.multiply of two scalars runs the array loop, its parts fused
    // multiply-adds (cmulFused32), np.multiply(np.complex64(1e19+1e19j), np.complex64(2-3j)).imag
    // -9.999999980506448e18 where the operator's is -9.99999888099482e18; its quotient and powers are the same
    // kernel either way)
    const k32 = op === "multiply" && !operator ? undefined : C32[op];
    if (k32 !== undefined && !isArrayLike(x) && !isArrayLike(y)) {
      const A = operand(x), B = operand(y);
      if (resultType(A, B) === D.complex64) {
        const a = A.arr, b = B.arr;
        return pyScalarOf(D.complex64, k32(f32(a.data[0]), a.dt.cplx ? f32(a.data[1]) : 0, f32(b.data[0]), b.dt.cplx ? f32(b.data[1]) : 0), 0);
      }
    }
    // (a 0-d result, of 0-d arrays too, NumPy's scalar)
    return ret0(inOrder(order, () => binaryK(op, x, y, { ...mulHint, ufunc: !operator })));
  };
  // The hint lives until ufunc.__call__ clears it in finally. Its presence
  // distinguishes even explicit default keywords from a bare square.
  let mulHint: ComplexLoop | null = null;
  fn("out_hint", (o: any, mask: any = null, order?: string, sources?: NDArray[]) => {
    mulHint = order === undefined ? null : {
      target: o instanceof NDArray ? o : null, where: mask instanceof NDArray ? mask : null, order, sources,
    };
    return null;
  });
  fn("sum", (a: any, axis: any = null, keepdims: any = false, dtype: any = null, first: any = false, mask: any = null, start: any = null) => {
    if (isO(a) || (dtype !== null && objSpec(dtype))) {
      ({ a, dtype } = reduced(a, dtype));
      if (isO(a)) return objFold(objFunction("add"), "add", a, opt(axis), !!keepdims, !!first);
    }
    [maskedStart, maskedStartIm] = opt(start) === null ? [0, 0] : toC(start);
    sumHasStart = opt(start) !== null;
    const x = loopArray(asarray(a));
    // (a start without a mask: sum's float route takes it as NumPy's initial; any other sum as a mask of one True,
    // broadcast, so the masked sum adds each run to it)
    const md = opt(mask) !== null ? loopArray(asarray(mask)) : null;
    try {
      const r = sum(x, opt(axis), !!keepdims, opt(dtype), !!first, md);
      if (fpWatch) fpReduce("add", x, axesArg(opt(axis), x.ndim), r, sumHasStart ? [maskedStart, maskedStartIm] : null, md);
      return r;
    } finally {
      maskedStart = maskedStartIm = 0;
      sumHasStart = false;
    }
  });
  // (add.reduce of a real operand into a float32 or float64 out=, in the float loop dtype: NumPy's reduction iterator
  // with out taking part, its strides in the order, its dtype cast in a buffer rounded after each one (B1429). The
  // caller checked out, the axes and the mask; start: initial packed into dtype, or None)
  fn("sum_out", (a: any, axis: any, keepdims: any, dtype: any, out: any, mask: any = null, first: any = false, start: any = null) => {
    const x = loopArray(asarray(a)), rt = toDtype(dtype);
    if (!(out instanceof NDArray)) raise(T.TypeError, "sum_out: an ndarray out is required");
    outWritable(out);
    const axs = axesArg(opt(axis), x.ndim);
    const ax = axs === null ? x.shape.map((_: number, i: number) => i) : [...new Set(axs)];
    let md = opt(mask) !== null ? asarray(mask) : null;
    if (md !== null && md.strides.every((v) => v === 0) && md.data[md.offset]) md = null;
    const hasStart = opt(start) !== null;
    const inner = rt === D.float32 ? pairwise32 : pairwise;
    const fold = rt === D.float32 ? (u: number, v: number) => f32(u + v) : (u: number, v: number) => u + v;
    const s0 = hasStart ? toNum(start) : 0;
    // (its floating-point errors read from the sums before they go into out, which may overlap the operand)
    return iterReduce(x, ax, !!keepdims, rt, { out, mask: md, first: !!first, start: s0, hasStart, inner, fold, cast: false, check: (r) => (fpWatch ? fpReduce("add", x, axs, r, hasStart ? [s0, 0] : null, md) : reduceFpErrors(r, x, s0, rt)) });
  });
  // np.count_nonzero(a) of a whole real numeric array (a bool mask's count, say), as sum(a != 0) gives it: an
  // np.int64, the stored values tested directly, without the mask; None for any other operand
  fn("count_nonzero_all", (x: any) => {
    if (!(x instanceof NDArray) || x.dt.cplx) return null;
    x = loopArray(x);
    const d = x.data;
    let t = 0;
    O.pollInterrupt();
    if (x.isC()) t = d instanceof Uint8Array ? nonzeroU8(d, x.offset, x.size) : nonzeroRun(d, x.offset, x.size);
    else loop1(x.shape, x.strides, x.offset, (p) => {
      if (d[p] !== 0) t++;
    });
    return pyScalarOf(D.int64, [t], 0);
  });
  // searchsorted(a, v, side) of a 1-D real numeric array a and a real numeric array v (choice's cdf and its uniforms,
  // say): searchF64 over a's values copied once.
  // An int64 array of v's shape. None for any other operand, a 0-d v, or an a of 2**31 knots or more
  // (lib/numpy's a.tolist() refuses a broadcast view past a JS array's length with its MemoryError)
  fn("searchsorted_real", (a: any, v: any, left: any) => {
    const real = (x: any) => x instanceof NDArray && (x.dt.kind === "i" || x.dt.kind === "u" || x.dt.kind === "f");
    if (!real(a) || !real(v) || a.ndim !== 1 || v.ndim === 0 || !(a.shape[0] < 2 ** 31) || (a.strides as any).exact !== undefined) return null;
    // (as much as lib/numpy's a.tolist() would take, at least: past what is admitted, that path and its MemoryError)
    try {
      admitWork(a.size * 8 + v.size * 16, "searchsorted");
    } catch {
      return null;
    }
    a = loopArray(a);
    const n: number = a.shape[0], vd = ascontig(v), out = empty(v.shape.slice(), D.int64), od = out.data;
    const src = a.data, ao: number = a.offset, as: number = a.strides[0], ad = new Float64Array(n);
    O.pollInterrupt();
    for (let i = 0; i < n; i++) {
      ad[i] = src[ao + i * as];
      if ((i & 1023) === 1023) O.pollInterrupt();
    }
    const xd = vd.data, xo = vd.offset, lft = !!left;
    for (let k = 0, m = od.length; k < m; k++) {
      od[k] = searchF64(ad, 0, 1, n, xd[xo + k], lft);
      if ((k & 1023) === 1023) O.pollInterrupt();
    }
    return out;
  });
  // sum((a - m)**2) over a whole C-contiguous float64 array, or None
  fn("sqdev_sum", (x: any, m: any) => {
    if (isO(x)) return null;
    const a = asarray(x);
    if (a.dt !== D.float64 || !a.isC() || a.size === 0) return null;
    return 0 + pairwiseSqDev(a.data, a.offset, a.size, toNum(m));
  });
  fn("prod", (a: any, axis: any = null, keepdims: any = false, dtype: any = null, initial: any = null, where: any = null) => {
    if (isO(a) || (dtype !== null && objSpec(dtype))) {
      ({ a, dtype } = reduced(a, dtype));
      if (isO(a)) return objFold(objFunction("multiply"), "multiply", a, axis, !!keepdims);
    }
    let x = loopArray(asarray(a));
    const rt = dtype !== null ? toDtype(dtype) : sumType(x.dt);
    // (a complex operand in a real dtype: its real parts with NumPy's ComplexWarning, as sum's (a bool dtype both parts))
    if (x.dt.cplx && !rt.cplx) {
      if (rt.kind === "b") x = unary("logical_not", unary("logical_not", x));
      else {
        warnComplexCast();
        x = realPart(x);
      }
    }
    // (where=: a bool mask of x's shape, checked and broadcast by the caller, #1944)
    const m = where === null ? null : asarray(where);

    // (complex: real and imaginary parts multiplied together; a real fold
    // read only the real parts)
    if (x.dt.cplx || rt.cplx) {
      const r = complexProd(x, axesArg(axis, x.ndim), !!keepdims, rt, initial === null ? null : toC(initial), m);
      if (fpWatch) fpReduce("multiply", x, axesArg(axis, x.ndim), r, initial === null ? null : toC(initial), m);
      return finish(r, axis, !!keepdims);
    }
    // (in rt, as NumPy's multiply loop: each element cast to rt, each product
    // rounded to it or wrapped to its integer width; from initial, in the
    // reduced elements' memory order: prodReduce)
    const init = initial === null ? 1 : rt.isInt ? toNum(initial, rt) : castNum(rt, toNum(initial));
    const r = prodReduce(x, axesArg(axis, x.ndim), !!keepdims, rt, init, initial !== null, m);
    warnInvalidReduce();
    if (fpWatch) fpReduce("multiply", x, axesArg(axis, x.ndim), r, initial === null ? null : [init, 0], m);
    return finish(r, axis, !!keepdims);
  });
  // (whether two arrays are views of one buffer: a reduction's out= over its operand, B74)
  fn("is_text", (a: any) => isS(a));
  // (a ufunc's result for operands none of which has an __array_wrap__ to ask: arrays, Python's numbers, lists and
  // tuples, NumPy's scalars, each of exactly that type; a 0-d array as its scalar. NotImplemented for any other)
  const hookless = (x: any): boolean => x instanceof NDArray || typeof x === "number" || typeof x === "boolean" || x instanceof Obj.FloatBox
    || typeDtypes.has(Obj.typeOf(x)) || Obj.typeOf(x) === T.list || Obj.typeOf(x) === T.tuple;
  fn("plain_result", (args: any[], r: any) => {
    for (let i = 0; i < args.length; i++) if (!hookless(args[i])) return NotImplemented;
    return r instanceof NDArray ? (r.ndim ? r : ret0(r)) : anyArray(r) ? NotImplemented : r;
  });
  // (whether every element of a numeric array a is one of dtype dt too, astype's casting="same_value": a complex one's
  // imaginary part 0 where dt is real; false for any other array)
  fn("holds_values", (a: any, dt: any) => {
    if (!(a instanceof NDArray) || !(dt instanceof DType)) return false;
    const d = a.data, single = dt.ctor === Float32Array, bits = 8 * dt.itemsize;
    const hi = 2 ** (dt.kind === "u" ? bits : bits - 1), lo = dt.kind === "u" ? 0 : -hi;
    const fits = dt.isInt ? (v: number) => Number.isInteger(v) && v >= lo && v < hi : single ? (v: number) => v !== v || Math.fround(v) === v : () => true;
    admitArray(a.shape, dt);  // (the array to come: refused before a view of many elements is read through)
    let ok = true;
    loop1(a.shape, a.strides, a.offset, a.dt.cplx ? (p, k) => {
      if ((k & 65535) === 65535) O.pollInterrupt();
      if (ok && !(fits(d[2 * p]) && (dt.cplx ? fits(d[2 * p + 1]) : d[2 * p + 1] === 0))) ok = false;
    } : (p, k) => {
      if ((k & 65535) === 65535) O.pollInterrupt();
      if (ok && !fits(d[p])) ok = false;
    });
    return ok;
  });
  // (take's int64 indices for an axis of n > 0 elements: wrapped into it, or clipped to it)
  // a[key] for np.take: key's array laid out in C order
  fn("indexed_in_c", (a: any, key: any) => {
    inC = true;
    try {
      return isS(a) ? strGetitem(a, key) : isO(a) ? objGetitem(a, key) : getitem(a, key);
    } finally {
      inC = false;
    }
  });
  fn("bound_index", (ind: NDArray, n: number, wrap: boolean) => {
    const r = copy(ind), d = r.data as Float64Array;
    for (let k0 = 0; k0 < d.length; k0 += 65536) {
      O.pollInterrupt();
      const e = Math.min(d.length, k0 + 65536);
      if (wrap) for (let k = k0; k < e; k++) {
        const v = d[k];
        // (% is exact at every size; + 0 makes a multiple's -0 a 0)
        if (v < 0 || v >= n) d[k] = v % n + (v < 0 && v % n !== 0 ? n : 0);
      } else for (let k = k0; k < e; k++) {
        const v = d[k];
        d[k] = v < 0 ? 0 : v >= n ? n - 1 : v;
      }
    }
    return r;
  });
  fn("same_data", (a: any, b: any) => a instanceof NDArray && b instanceof NDArray && a.data === b.data);
  // (whether out, of a reduction of a over the axes red, is laid out as NumPy allocates its result: its kept axes in
  // a's memory order, C-contiguous so, as the reduction models assume (lib/numpy's _out_like, B74))
  fn("out_like", (x: any, red: any, kd: any, o: any) => {
    const keepdims = !!kd, a = asarray(x), out = asarray(o), r = O.toArray(red).map(Number);
    const kept = a.shape.map((_, i) => i).filter((i) => !r.includes(i));
    if (out.ndim !== (keepdims ? a.ndim : kept.length)) return false;
    const ost = (i: number) => out.strides[keepdims ? i : kept.indexOf(i)];
    let want = 1;
    for (const i of kept.filter((i) => a.shape[i] > 1).sort((p, q) => Math.abs(a.strides[p]) - Math.abs(a.strides[q]) || q - p)) {
      if (ost(i) !== want) return false;
      want *= a.shape[i];
    }
    return true;
  });
  fn("amax", (a: any, axis: any = null, keepdims: any = false, initial: any = null, first: any = false, model: any = true, src: any = null, mask: any = null) => isO(a) ? objFold(objPick(true), "maximum", a, opt(axis), !!keepdims) : minmax(loopArray(asarray(a)), opt(axis), !!keepdims, true, opt(initial), !!first, !!model, opt(src) && asarray(src), opt(mask) && asarray(mask)));
  fn("amin", (a: any, axis: any = null, keepdims: any = false, initial: any = null, first: any = false, model: any = true, src: any = null, mask: any = null) => isO(a) ? objFold(objPick(false), "minimum", a, opt(axis), !!keepdims) : minmax(loopArray(asarray(a)), opt(axis), !!keepdims, false, opt(initial), !!first, !!model, opt(src) && asarray(src), opt(mask) && asarray(mask)));
  fn("argmax", (a: any, axis: any = null) => isO(a) ? objArgPick(a, opt(axis), true) : argminmax(isS(a) ? N(a) : loopArray(asarray(a)), opt(axis), true));
  fn("argmin", (a: any, axis: any = null) => isO(a) ? objArgPick(a, opt(axis), false) : argminmax(isS(a) ? N(a) : loopArray(asarray(a)), opt(axis), false));
  // (all's or any's answer for a whole real C-contiguous array: the first element that decides it ends the search)
  const wholeTruth = (x: NDArray, all: boolean): any => {
    const d = x.data, end = x.offset + x.size;
    let r = all;
    for (let p = x.offset; p < end && r === all;) {
      O.pollInterrupt();
      const stop = Math.min(end, p + 65536);
      while (p < stop && (d[p] !== 0) === all) p++;
      if (p < stop) r = !all;
    }
    const out = empty([], D.bool);
    out.data[0] = +r;
    return finish(out, null, false);
  };
  fn("all", (a: any, axis: any = null, keepdims: any = false) => {
    const x = isO(a) ? objTruth(a) : loopArray(asarray(a));
    if (axis === null && !keepdims && !x.dt.cplx && x.isC()) return wholeTruth(x, true);
    return finish(reduceAxes(x.dt.cplx ? unary("logical_not", unary("logical_not", x)) : x, axesArg(axis, x.ndim), !!keepdims, D.bool, 1, (p, v) => +(p !== 0 && v !== 0)), axis, !!keepdims);
  });
  fn("any", (a: any, axis: any = null, keepdims: any = false) => {
    const x = isO(a) ? objTruth(a) : loopArray(asarray(a));
    if (axis === null && !keepdims && !x.dt.cplx && x.isC()) return wholeTruth(x, false);
    return finish(reduceAxes(x.dt.cplx ? unary("logical_not", unary("logical_not", x)) : x, axesArg(axis, x.ndim), !!keepdims, D.bool, 0, (p, v) => +(p !== 0 || v !== 0)), axis, !!keepdims);
  });
  for (const [name, product] of [["cumsum", false], ["cumprod", true]] as const) fn(name, (a: any, axis: any = null, dtype: any = null) => {
    dtype = opt(dtype);
    if (isO(a) || (dtype !== null && objSpec(dtype))) {
      ({ a, dtype } = reduced(a, dtype));
      if (isO(a)) return objAccumulate(a, opt(axis), (u, v) => objOp(u, v, product ? "mul" : "add"));
    }
    const x = loopArray(asarray(a)), r = cumulative(x, opt(axis), product, dtype);
    if (fpWatch) fpAccumulate(product ? "multiply" : "add", x, opt(axis), r);
    return r;
  });
  fn("reshape", (a: any, shape: any, order: any = "C", copyMode: any = 0) => {
    const o = String(order), c = Number(copyMode);
    const dims = shapeBig(shape);
    if (a instanceof StrArray) return strView(reshapeNp(N(a), reshapeCheck(a.shape, a.dt.itemsize, dims), o, c, (x) => N(strCopy(strView(x))), true, dims));
    if (a instanceof ObjArray) return objView(reshapeNp(NO(a), reshapeCheck(a.shape, a.dt.itemsize, dims), o, c, (x) => NO(objCopy(objView(x))), true, dims));
    const x = asarray(a);
    return reshapeNp(x, reshapeCheck(x.shape, x.dt.itemsize, dims), o, c, undefined, true, dims);
  });
  fn("transpose", (a: any, axes: any = null) => tr(a instanceof StrArray || a instanceof ObjArray ? a : asarray(a), axes === null ? null : permArg(axes)));
  fn("diagonal_view", (a: any, i: any, j: any) => (isS(a) ? strView(diagView(N(a), Number(i), Number(j))) : isO(a) ? objView(diagView(NO(a), Number(i), Number(j))) : diagView(asarray(a), Number(i), Number(j))));
  // (np.broadcast's iterators: a's elements where it is broadcast to wide, a itself their base; put back to the start)
  fn("flat_of", (wide: any, a: any) => new FlatIter(wide, a));
  fn("flat_reset", (f: any) => {
    f.seek(0);
    return null;
  });
  // (np.lib.array_utils.byte_bounds: numbers in place of addresses, each memory having a range of its own)
  fn("byte_bounds", (x: any) => {
    const a = isS(x) ? N(x) : isO(x) ? NO(x) : asarray(x), its = a.dt.itemsize;
    const typed = !listed(a), key = memoryKey(a);
    let at = memoryAt.get(key);
    if (at === undefined) {
      memoryAt.set(key, (at = nextMemory));
      nextMemory += Math.ceil((typed ? a.data.buffer.byteLength : a.data.length * its) / 4096 + 1) * 4096;
    }
    let low = at + (typed ? a.data.byteOffset : 0) + a.offset * its, high = low;
    if (a.isC()) high += a.size * its;
    else {
      a.shape.forEach((n, d) => (a.strides[d] < 0 ? (low += (n - 1) * a.strides[d] * its) : (high += (n - 1) * a.strides[d] * its)));
      high += its;
    }
    return tuple([low, high]);
  });
  // (as_strided: the strides in bytes, holder the object that is the view's base)
  fn("strided", (x: any, shape: any, strides: any, holder: any) => {
    const a = isS(x) ? N(x) : isO(x) ? NO(x) : asarray(x), dims = shapeBig(shape), w = a.dt.itemsize;
    arrayTooBig(dims, w);
    const sh = dims.map(Number), st = shapeBig(strides).map((s, d) => {
      if (Number.isSafeInteger(Number(s))) return w ? Number(s) / w : 0;
      // (no element lies a stride away: only its value counts)
      if (sh[d] > 1 && !sh.includes(0)) raise(T.ValueError, "Given shape and strides would access memory out of bounds.");
      return Number(s) / w;
    });
    const v = stridedView(a, sh, st, holder), r: any = isS(x) ? strView(v) : isO(x) ? objView(v) : v;
    r.bufBase = holder;
    stridedRoots.add(r);
    return r;
  });
  fn("ravel", (a: any) => (a instanceof StrArray ? strReshape(a, [a.size]) : a instanceof ObjArray ? objReshape(a, [a.size]) : ravel(asarray(a))));
  fn("copy", (a: any, order = "K") => anyArray(a) ? orderedCopy(a, a.dt, order) : dtypeScope(() => construct(a, null, true, order)));
  // (einsum's sums of products, NumPy's order, for float and complex dtypes: einsumSop)
  const einsumHow = (order: any, into: any): EinsumHow => ({ order: String(order), into: into === null ? null : asarray(into) });
  fn("einsum_sop", (ops: any, spec: any, dt: any, order: any = "K", into: any = null) => {
    const xs = O.toArray(ops).map((x: any) => loopArray(asarray(x)));
    const [ins, outSpec] = String(spec).split("->");
    const r = einsumSop(xs, ins.split(","), outSpec, toDtype(dt), einsumHow(order, into));
    return r.ndim === 0 ? pyScalarOf(r.dt, r.data, r.offset) : r;
  });
  // (the axes of a result, outermost first, in the order in which NumPy's einsum lays them out: for objects)
  fn("einsum_axes", (ops: any, spec: any, order: any = "K", into: any = null) => {
    const [ins, outSpec] = String(spec).split("->"), any = (x: any): NDArray => (anyArray(x) ? (x as any) : asarray(x));
    const { perm } = einsumOrder(O.toArray(ops).map(any), ins.split(","), outSpec, { order: String(order), into: into === null ? null : any(into) });
    return tuple(perm.filter((ax) => ax < outSpec.length).reverse());
  });
  fn("einsum_laid", (r: any, ops: any, spec: any, order: any = "K", into: any = null) => {
    const [ins, outSpec] = String(spec).split("->");
    return einsumLaid(asarray(r), O.toArray(ops).map((x: any) => asarray(x)), ins.split(","), outSpec, einsumHow(order, into));
  });
  fn("einsum_zeros", (ops: any, spec: any, dt: any, order: any = "K", into: any = null) => {
    const [ins, outSpec] = String(spec).split("->");
    const r = einsumZeros(O.toArray(ops).map((x: any) => asarray(x)), ins.split(","), outSpec, toDtype(dt), einsumHow(order, into));
    return r.ndim === 0 ? pyScalarOf(r.dt, r.data, r.offset) : r;
  });
  fn("copy_k", (a: any) => (a instanceof StrArray ? strCopy(a, a.dt, "K") : a instanceof ObjArray ? objCopy(a, "K") : copyK(asarray(a))));
  // raw bytes in and out (little-endian, or '>' dtypes byte-swapped)
  // (the operands joined, the result's axes laid out in memory in the order of the operands' strides, NumPy's
  // PyArray_ConcatenateArrays (PyArray_CreateMultiSortedStridePerm, numpy/_core/src/multiarray/shape.c): joined with their
  // axes in that order, which are then put back; given: the operands as they were before they had one type)
  const joined = (arrs: any[], given: any[], axis: any, join: (arrs: any[], axis: number) => any): any => {
    const nd = arrs.length ? arrs[0].ndim : 0, at = intNum(axis), ax = at < 0 ? at + nd : at;
    if (nd < 2 || ax < 0 || ax >= nd || arrs.some((a) => a.ndim !== nd) || given.every((a) => a.size && a.isC())) return join(arrs, at);
    const perm = joinedOrder(given);
    if (perm.every((p, i) => p === i)) return join(arrs, at);
    concatShapes(arrs.map((a) => a.shape), ax);
    const r = join(arrs.map((a) => tr(a, perm)), perm.indexOf(ax)), back = perm.map((_, i) => perm.indexOf(i));
    [r.shape, r.strides] = [back.map((i) => r.shape[i]), back.map((i) => r.strides[i])];
    return r;
  };
  fn("frombuffer", (buffer: any, dtype: any = null, count: any = -1, offset: any = 0) => {
    const dt = toDtype(dtype);
    const custom = Ty.pyExporter(buffer) ? buffer : undefined;
    if (arrayBufferProvider(buffer)) buffer = Obj.callObj(T.memoryview, [buffer]);
    // (count and offset as C ssize_t, then NumPy's PyArray_FromBuffer checks in its order, exactly: the offset within
    // the buffer, then the count, its count * itemsize C's, wrapping past intp, before the array's own limit)
    const ssize = (v: any): bigint => {
      // (operator.index: an int, an __index__ object, a 0-d integer array)
      if (v instanceof NDArray && v.ndim !== 0) raise(T.TypeError, "only integer scalar arrays can be converted to a scalar index");
      // (a NumPy bool no index, a Python bool one, as NumPy's)
      if (scalarDt(Obj.typeOf(v)) === D.bool) raise(T.TypeError, "'numpy.bool' object cannot be interpreted as an integer");
      const b = BigInt(O.index(v));
      if (b > INTP_MAX || b < -INTP_MAX - 1n) raise(T.OverflowError, "Python int too large to convert to C ssize_t");
      return b;
    };
    const cnt = ssize(count), offB = ssize(offset);
    const raw = bufferBytes(buffer, true);
    const ts = BigInt(raw.length);
    if (offB < 0n || offB > ts) raise(T.ValueError, `offset must be non-negative and no greater than buffer length (${raw.length})`);
    const off = Number(offB);
    const isz = dt.itemsize;
    let n: number;
    if (cnt < 0n) {
      if ((raw.length - off) % isz) raise(T.ValueError, "buffer size must be a multiple of element size");
      n = (raw.length - off) / isz;
    } else {
      // (the wrapped product equals the exact one up to intp: past it, an array too big, unless the wrap is larger
      // than the buffer)
      if (ts - offB < BigInt.asIntN(64, cnt * BigInt(isz))) raise(T.ValueError, "buffer is smaller than requested size");
      if (cnt * BigInt(isz) > INTP_MAX) raise(T.ValueError, "array is too big; `arr.size * arr.dtype.itemsize` is larger than the maximum possible size.");
      n = Number(cnt);
    }
    const a = makeArray([BigInt(n)], dt, buffer, offB, null, "C", raw);
    if (custom) a.bufBase = custom;
    return a;
  });
  fn("_tobytes", (a: any) => {
    // (a contiguous copy, a 64-bit integer staging buffer, and the bytes; LIMIT-PR55-3)
    const a0 = asarray(a);
    // (no elements: the offset, a reversed axis's say, names no byte)
    if (!a0.size) return new Obj.PyBytes(new Uint8Array(0));
    admitWork(a0.size * (2 * a0.dt.itemsize + 8), "tobytes");
    const c = a0.isC() ? a0 : ascontig(a0);
    const dt = c.dt;
    const n = c.size * (dt.cplx ? 2 : 1);
    let view: Uint8Array;
    if (dt.name === "int64" && c.data instanceof Float64Array) view = new Uint8Array(BigInt64Array.from(c.data.subarray(c.offset, c.offset + n), (v: number) => BigInt(Math.trunc(v))).buffer);
    else if (dt.name === "uint64" && c.data instanceof Float64Array) view = new Uint8Array(BigUint64Array.from(c.data.subarray(c.offset, c.offset + n), (v: number) => BigInt(Math.trunc(v))).buffer);
    else {
      const d = c.data;
      view = new Uint8Array(d.buffer, d.byteOffset + c.offset * dt.itemsize, n * d.BYTES_PER_ELEMENT).slice();
    }
    return new Obj.PyBytes(view);
  });
  // (a string or object array has no raw bytes in this layout: refused, never read item by item)
  O.ndarrayBytes.of = (x, simple) => {
    if (x instanceof NDArray) return simple && !cContig(x) ? null : m._tobytes(x).a;
    return x instanceof StrArray || x instanceof ObjArray ? null : undefined;
  };
  // (copy false: the array itself where its dtype and layout are already those asked for)
  fn("astype", (a: any, dtype: any, order = "K", copyFlag: any = true, same = false) => dtypeScope(() => {
    const x = anyArray(a) ? a : asarray(a), dt = anySpec(dtype);
    if (same && dt !== x.dt) return NotImplemented;
    if (!O.truth(copyFlag) && sameDtype(x, dt) && fitsOrder(x, order, true) && !isComputed(x)) return x;
    const before = fpCasts, out = orderedCopy(x, dt, order);
    if (fpWatch && fpCasts === before) fpCast(x, out);
    return out instanceof NDArray ? scalarMethod(a, out) : out;
  }));
  // (the new array make() gives, for elements of arrs to be moved into: one of bytes where they are integers in bytes)
  fn("empty_moved", (make: any, arrs: any[]) => (arrs.some((a) => a instanceof NDArray && isRawWide(a)) ? moved(() => Obj.callObj(make, [])) : Obj.callObj(make, [])));
  fn("nonzero", (a: any) => tuple(nonzero(isO(a) ? objTruth(a) : loopArray(asarray(a)))));
  // (c: the result C-contiguous, as NumPy's dot of more than two dimensions allocates it, its sums not gemv's; d:
  // "dot", the 1-D and 2-D products of NumPy's dot; "plain", each sum in order, not gemv's (MATLAB's mtimes))
  fn("imatmul", (a: any, o: any, check: any = null) => imatmul(a, o, check));
  fn("matmul", (a: any, b: any, c: any = false, d: any = null) => {
    const k = d === null ? "" : String(d);
    if ((c || k === "dot") && a?.shape?.length && b?.shape?.length) {
      const i = a.shape.length - 1, j = Math.max(b.shape.length - 2, 0), n = a.shape[i], m = b.shape[j];
      if (n !== m) raise(T.ValueError, `shapes ${shapeStr(a.shape)} and ${shapeStr(b.shape)} not aligned: ${n} (dim ${i}) != ${m} (dim ${j})`);
    }
    if (isO(a) || isO(b)) return objMatmul(a, b);
    return matmul(a, b, !c, k === "dot" || k === "vdot" ? k : c || k === "plain" ? "none" : "matmul");
  });
  // (from: the operands as they were before a cast, whose strides order the result)
  fn("concatenate", (arrays: any, axis: any = 0, from: any = null) => {
    // Discover each input once, retaining protocol results and inferred
    // object arrays. Only implicit bytes can promote to Unicode.
    const inputs = O.toArray(arrays).map(asOperand);
    const xs = inputs.map((x: any) => anyArray(x) ? x : fromPy(x, null, undefined, true));
    promoteBytes(inputs, xs);
    const given = from === null ? xs : O.toArray(from);
    if (xs.some(isO)) {
      // With no Unicode or actual object operand the common dtype is
      // bytes. Apply the same refusal as an explicit request for 'S'.
      if (xs.every((x: any, i: number) => !isO(x) || byteInput(inputs[i], x))) toDtype("S");
      if (axis === null) return objConcat(xs.map((x: any) => objReshape(objOperand(x), [x.size])), 0);
      return joined(xs.map(objOperand), given, axis, objConcat);
    }
    if (xs.some(isS)) {
      for (const x of inputs) checkTextPromotion(pyScalar(x));
      const sa = xs.map((x: any) => isS(x) ? x : numToStr(x, strDtype(0)));
      if (axis === null) return strConcat(sa.map((a: StrArray) => strReshape(a, [a.size])), 0);
      return joined(sa, given, axis, strConcat);
    }
    const as: NDArray[] = xs.map((x: any) => asarray(x));
    return keepWide(as, () => {
      const arrs = as.map(wideArray);
      if (axis === null) return concat(arrs.map(ravel), 0);
      return joined(arrs, given, axis, concat);
    });
  });
  // (lib/numpy's hstack (vert false) and vstack (vert true) with no dtype, when every item is a float64 operand that
  // atleast_1d / atleast_2d and concatenate take as they are: an exact float64 ndarray (1-d for hstack; 1-d, as its
  // (1, n) row, or 2-d for vstack) or an exact list or tuple of Python floats (for vstack also a list or tuple of such
  // rows, of one length), every item's shape matching the first's but along the axis. The same concat of the same
  // arrays as that general path, without its per-item Python calls (a delay-equation solver's history grown by one
  // row each step, #12139); anything else null, for the general path, its conversions and its errors)
  fn("_stack_f64", (tup: any, vert: any) => {
    const tt = Array.isArray(tup) ? Obj.typeOf(tup) : null;
    if ((tt !== T.list && tt !== T.tuple) || tup.length === 0) return null;
    const arrs: NDArray[] = new Array(tup.length);
    for (let i = 0; i < tup.length; i++) {
      const x = tup[i];
      let a: NDArray | null = null;
      if (x instanceof NDArray) {
        if (Obj.typeOf(x) !== A || x.dt !== D.float64) return null;
        const nd = x.shape.length;
        if (nd === 1) a = vert ? new NDArray(D.float64, x.data, [1, x.shape[0]], [x.shape[0] * x.strides[0], x.strides[0]], x.offset, x.base ?? x) : x;
        else if (nd === 2 && vert === true) a = x;
        else return null;
      } else if (Array.isArray(x)) {
        const r = flatFromPy(x, D.float64);
        if (r !== null) a = vert ? new NDArray(D.float64, r.data, [1, r.shape[0]], [r.shape[0], 1]) : r;
        else if (vert === true) {
          // (rows: an exact list or tuple of exact lists or tuples of floats, all of one length)
          const tx = Obj.typeOf(x);
          if ((tx !== T.list && tx !== T.tuple) || x.length === 0) return null;
          const rows: NDArray[] = [];
          for (const row of x) {
            const rr = flatFromPy(row, D.float64);
            if (rr === null || rr.dt !== D.float64 || (rows.length > 0 && rr.shape[0] !== rows[0].shape[0])) return null;
            rows.push(rr);
          }
          const m = rows[0].shape[0];
          a = empty([x.length, m], D.float64);
          for (let k = 0; k < rows.length; k++) (a.data as Float64Array).set(rows[k].data as Float64Array, k * m);
        }
        if (a === null || a.dt !== D.float64) return null;
      } else return null;
      arrs[i] = a;
    }
    // (the shapes as concatenate requires them, else the general path, which raises its error)
    const s0 = arrs[0].shape;
    for (let i = 1; i < arrs.length; i++) {
      const s = arrs[i].shape;
      if (s.length !== s0.length || (s.length === 2 && s[1] !== s0[1])) return null;
    }
    return s0.length === 2 && joinedOrder(arrs).some((p, i) => p !== i) ? null : concat(arrs, 0);
  });
  fn("broadcast_to", (a: any, shape: any, writeable = false) => {
    // Only broadcast_arrays allows writes, and only over a writeable source.
    // Check the exact dimensions using the source itemsize, including string and object views.
    const x = anyArray(a) ? a : asarray(a), big = shapeBig(shape);
    tooBig(big, x.dt.itemsize);
    const sh = shapeNums(big);
    const strides = bstrides(x, sh), base = x.base ?? x;
    const v = isS(x) ? new StrArray(x.dt, x.data, sh, strides, x.offset, base)
            : isO(x) ? new ObjArray(x.dt, x.data, sh, strides, x.offset, base)
            : new NDArray(x.dt, x.data, sh, strides, x.offset, base);
    v.ro = !writeable || x.ro;
    if (!v.ro) warnOnWrite.add(v);
    return v;
  });
  // (a shape's dimensions as NumPy reads them, exact Python ints: lib/numpy's broadcast_to and broadcast_shapes)
  fn("shape_dims", (s: any) => {
    if (!Array.isArray(s) && isSeq(s)) {
      if (seqLen(s) > MAX_DIMS) tooManyDims(seqLen(s));
      s = seqItems(s);
    }
    return tuple(shapeBig(s).map((b) => O.normBig(b)));
  });
  // (lib/numpy's full: whether a list fill holds an item NumPy discovers as an object, and that list as the object
  // array NumPy's discovery makes of it, ragged data refused)
  // (nested data with each sequence of a class of its own as the list of its items, read once, in at most limit
  // dimensions: deeper data and a ragged shape refused)
  fn("read_data", (x: any) => ((conversion = ++conversions), readData(x)));
  fn("read_within", (x: any, limit: number) => ((conversion = ++conversions), checkRagged(x, limit)));
  // (the same for a dtype asked for, which the data's own __array__ methods are asked for too)
  fn("read_within_as", (x: any, rank: number, dtype: any) => {
    conversion = ++conversions;
    const dt = anySpec(dtype);
    return checkRagged(x, rank, dt instanceof StrDType && !dt.n ? null : dt);
  });
  fn("holds_object_item", (x: any) => ((conversion = ++conversions), wholeShape(x, () => holdsObjectItem(x, 0))));
  fn("check_ragged", (x: any) => (checkRagged(x), null));
  fn("objects_discovered", (x: any) => ((conversion = ++conversions), wholeShape(x, () => objFromPy(x, true))));
  fn("broadcast_shapes", (...shapes: any[]) => tuple(broadcastShapes(...shapes.map(shapeArg))));
  // (lib/numpy's: a view over a copy no one else holds, made the owner of
  // that copy's data, as NumPy's asfortranarray result is)
  fn("_own", (a: any, allDtypes = false) => {
    if (!(a instanceof NDArray) && !(allDtypes && anyArray(a))) raise(T.TypeError, "_own: an ndarray is required");
    a.base = null;
    return a;
  });
  // (a view over the memory of m, a matrix or, for a matrix's own array, an array: m is its base, and it the base of its
  // own views. An array's base is an array where m is a matrix over one, as NumPy looks through bases of its class)
  fn("_over", (a: NDArray, m: any) => {
    const h = m instanceof NDArray ? null : (Obj.getattr(m, "_a") as NDArray), b = h !== null && h.base === null ? h.bufBase : null;
    a.base = b instanceof NDArray ? b.base ?? b : null;
    a.bufBase = a.base === null ? m : null;
    return a;
  });
  // unravel_index stores each coordinate tuple together, in the iterator order of
  // the indices. Empty views retain the running strides over an all-zero-stride owner.
  fn("_unravel_coords", (indices: NDArray, count: number) => {
    if (!(indices instanceof NDArray) || !Number.isSafeInteger(count) || count <= 0) {
      raise(T.TypeError, "_unravel_coords: expected an array and a positive dimension count");
    }
    const dims = [...indices.shape, count];
    const out = empty(dims, D.int64);
    if (!out.size) return new NDArray(out.dt, out.data, dims, cStrides(dims), 0, out);
    const order = iterAxisOrder(indices.ndim, [bstrides(indices, indices.shape)]);
    let stride = count;
    for (const axis of order) {
      out.strides[axis] = stride;
      stride *= dims[axis];
    }
    return out;
  });
  // (a library's own combined admission, admitWork's, for what a Python step
  // keeps at once: lib/scipy/optimize.py's differences and scratch)
  fn("_admit_work", (nbytes: any, what: any) => {
    const b = typeof nbytes === "bigint" ? Number(nbytes) : nbytes;
    if (typeof b !== "number" || typeof what !== "string") raise(T.TypeError, "_admit_work: a byte count and a name are required");
    admitWork(b, what);
    return null;
  });
  // (a library's admission of an array it will make, as empty() admits it, before the work that leads up to it:
  // lib/numpy/fft.py's real inverse result, refused with NumPy's MemoryError before its input is converted)
  fn("_admit_array", (shape: any, dtype: any) => {
    admitArray(shapeBig(shape), toDtype(dtype));
    return null;
  });
  // (a sequence's items where NumPy reads one, None for anything else; an array.array, a bytearray or a memoryview the
  // array of its buffer, or itself without buffers)
  fn("seq_items", (x: any, buffers: any = true) => {
    if (nestedBufferType(x) || x instanceof PyArray) return O.truth(buffers) ? fromPy(x, null, undefined, true) : x;
    return otherSeqItems(x);
  });
  fn("where3", (c: any, x: any, y: any, ufunc = false) => {
    x = asOperand(x);
    y = asOperand(y);
    const rawX = x, rawY = y;
    if (Array.isArray(x)) x = fromPy(x, null, undefined, true);
    if (Array.isArray(y)) y = fromPy(y, null, undefined, true);
    if (strArg(x) || strArg(y)) return strWhere(asarray(c), x, y, [rawX, rawY]);
    // (a Decimal or Fraction is an object, as np.asarray has it, never its nearest double)
    const std = (v: any) => !isRational(v) && stdNumber(v);
    if (isO(x) || isO(y) || x === null || y === null || pastInt64(x) || pastInt64(y) || std(x) || std(y) || ((objectInt(x) || objectInt(y)) && sageInts())) return objWhere(asarray(c), x, y);
    const C = loopArray(asarray(c)), X = operand(x), Y = operand(y);
    const rt = resultType(X, Y);
    const shape = broadcastShapes(C.shape, X.arr.shape, Y.arr.shape);
    // With no destination, the two arms are the very same fresh result.
    // Keep its iterator layout when the mask does not expand its shape.
    if (ufunc && rt === D.complex64 && x === y && x instanceof NDArray &&
        x.ndim === shape.length && shape.every((n, i) => n === x.shape[i])) return x;
    // (np.where's result is in its operands' order in memory, as NumPy's iterator makes it: a later sum adds in it)
    const nd = shape.length, order = ufunc || nd < 2 || shape.includes(0) ? null :
      iterAxisOrder(nd, [bstrides(C, shape), bstrides(X.arr, shape), bstrides(Y.arr, shape)]).reverse();
    const pick = (v: number[]) => (order ? order.map((d) => v[d]) : v);
    const xa = copy(X.arr, rt), ya = copy(Y.arr, rt);
    const out = empty(pick(shape), rt);
    if (ufunc && !shape.length && rt === D.complex64) computed64.add(out);
    if (ufunc && !shape.length) computed0d.add(out);
    const w = rt.cplx ? 2 : 1;
    // (float32 by its bits, as assign's)
    const od = f32Bits(out.data), xd = f32Bits(xa.data), yd = f32Bits(ya.data);
    loop3(pick(shape), pick(bstrides(C, shape)), C.offset, pick(bstrides(xa, shape)), xa.offset, pick(bstrides(ya, shape)), ya.offset, (pc, px, py, k) => {
      const src = C.data[pc] !== 0 ? xd : yd, p = C.data[pc] !== 0 ? px : py;
      for (let j = 0; j < w; j++) od[w * k + j] = src[w * p + j];
    });
    if (order) {
      const st = out.strides.slice();
      order.forEach((d, k) => { out.shape[d] = shape[d]; out.strides[d] = st[k]; });
    }
    return out;
  });
  fn("sort", (a: any, axis: any = -1, stable: any = false) => {
    a = unflat(a);
    if (a instanceof ObjArray) return axis === null ? objSort(objReshape(a, [a.size]), 0, false, O.truth(stable)) : objSort(a, normAxis(intNum(axis), a.ndim), false, O.truth(stable));
    if (a instanceof StrArray) return axis === null ? strSort(strReshape(a, [a.size]), 0, false) : strSort(a, normAxis(intNum(axis), a.ndim), false);
    const x = wideArray(asarray(a));
    if (axis === null) return sortAxis(ravel(x), 0, false, O.truth(stable));
    // (the axis read as an index: a list or tuple is NumPy's TypeError, #1944; a float in sort's own words)
    if (typeName(axis) === "float") raise(T.TypeError, "integer argument expected, got float");
    return sortAxis(x, normAxis(intNum(axis), x.ndim), false, O.truth(stable));
  });
  fn("argsort", (a: any, axis: any = -1, stable: any = false) => {
    a = unflat(a);
    if (a instanceof ObjArray) return axis === null ? objSort(objReshape(a, [a.size]), 0, true, O.truth(stable)) : objSort(a, normAxis(intNum(axis), a.ndim), true, O.truth(stable));
    if (a instanceof StrArray) {
      const s = axis === null || !a.ndim ? strReshape(a, [a.size]) : a;
      return strSort(s, axis === null ? 0 : normAxis(intNum(axis), s.ndim), true, O.truth(stable));
    }
    const x = wideArray(asarray(a));
    if (axis === null) return sortAxis(ravel(x), 0, true, O.truth(stable));
    return sortAxis(x, normAxis(intNum(axis), x.ndim), true, O.truth(stable));
  });
  fn("result_type", (...xs: any[]) => {
    // (a matrix is an array: its type counts)
    xs = xs.map((x) => (x !== null && typeof x === "object" && !(x instanceof DType) && !Obj.isType(x) && isMatrix(x) ? Obj.getattr(x, "_a") : x));
    // (a Python scalar is weak, NEP 50: np.result_type(1, 'i1') is int8)
    const dts: DType[] = [];
    const weak: Weak[] = [];
    let unicode = -1;
    // (each argument its own conversion, as NumPy's: a class's dtype attribute read once for each argument it is,
    // np.result_type(C, C) twice)
    const memos: DtypeMemo[] = xs.map(() => new Map());
    // (an object array or the object dtype among them: object, as NumPy's)
    // (each argument checked, as NumPy converts every one first: np.result_type(object, C) with a class C whose
    // dtype attribute is no dtype is its ValueError)
    // A list here specifies structured fields, never an array of values.
    for (const x of xs) if (Array.isArray(x)) toDtype(x);
    if (xs.map((x, i) => dtypeScope(() => x instanceof ObjArray || objSpec(x), memos[i])).some((o) => o)) return OBJ_DT;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const sd = dtypeScope(() => isS(x) ? x.dt : strLike(x) && Obj.typeOf(x) === strScalar ? strScalarArray(x).dt : strSpec(x), memos[i]);
      if (sd) {
        unicode = Math.max(unicode, sd.n);
        continue;
      }
      const dt = dtypeScope(() => x instanceof DType ? x : x instanceof NDArray ? x.dt : (() => { try { return toDtype(x); } catch (e) { if (x instanceof FlatIter || typeof x === "string" || Obj.isinstance(e, T.NotImplementedError)) throw e; // (float16, longdouble: refused, not float64; an unknown name: TypeError)
 const w = pyScalar(x); if (w && !w.dt) { weak.push(w); return null; } return w ? scalarDtype(w) : D.float64; } })(), memos[i]);
      if (dt !== null) dts.push(dt);
    }
    if (unicode >= 0) {
      for (const w of weak) {
        checkTextPromotion(w);
        dts.push(D.bool);
      }
      for (const dt of dts) unicode = Math.max(unicode, defaultLen(dt));
      return strDtype(unicode);
    }
    let r: DType | null = dts.length ? promoteSeq(dts) : null;
    if (r && r.order !== "=") r = r.native;
    for (const w of weak) r = r ? weakType(r, w) : scalarDtype(w);
    return r ?? D.float64;
  });
  fn("unique_float_sort", (a: NDArray) => uniqueFloatSort(a));
  // sorted distinct values of a real array (np.unique without extras)
  fn("unique1d", (x: any) => {
    x = asOperand(x);
    if (x instanceof ObjArray) return objUnique(x);
    if (strArg(x)) return strUnique(strOperand(x));
    const a = wideArray(asarray(x));
    const s = copy(ravel(a));
    // (0.0 and -0.0 are equal, so one stands for both: the first one in the array, as NumPy's stable path
    // (return_index) keeps; NumPy's plain path keeps whichever its SIMD sort leaves first, which varies with the
    // CPU. The sort below puts -0.0 first, so the first zero's sign is found before it)
    let zero = 0;
    if (a.dt.kind === "f") {
      const o = s.data;
      for (let i = 0; i < o.length; i++)
        if (o[i] === 0) {
          zero = o[i];
          break;
        }
    }
    if (!(s.data instanceof Float64Array && wasmSort(s.data))) s.data.sort();
    const d = s.data, n = d.length;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const v = d[i];
      // (bools alike whatever nonzero byte they hold: the first in the sorted bytes kept, as NumPy's)
      if (m > 0 && a.dt.kind === "b" && v && d[m - 1]) continue;
      if (m === 0 || !(v === d[m - 1] || (v !== v && d[m - 1] !== d[m - 1]))) d[m++] = v === 0 ? zero : v;
    }
    const out = empty([m], a.dt);
    out.data.set(d.subarray(0, m));
    return out;
  });
  // histogram counts with uniform bins, as NumPy (then a correction at the edges)
  fn("hist_uniform", (x: any, lo: any, hi: any, nb: any, edges: any) => {
    const a = ascontig(asarray(x, D.float64));
    const L = toNum(lo), H = toNum(hi), N = Number(nb), e = ascontig(edges).data;
    // (the counts and the output admitted together before either is allocated: LIMIT-PR55-2)
    if (!Number.isSafeInteger(N) || N < 0) raise(T.ValueError, "`bins` must be a positive integer");
    admitArray([N], D.int64, 8 * N);
    const counts = new Float64Array(N);
    const d = a.data, span = H - L; // (N / span can overflow)
    for (let i = 0; i < a.size; i++) {
      const v = d[i];
      if (!(v >= L && v <= H)) continue;
      let k = Math.trunc((v - L) / span * N);
      if (k >= N) k = N - 1;
      if (v < e[k]) k--;
      else if (k < N - 1 && v >= e[k + 1]) k++;
      counts[k]++;
    }
    const out = empty([N], D.int64);
    out.data.set(counts);
    return out;
  });
  // (lib/scipy's interp1d: whether a float64 1-d array is ascending, x[1:] >= x[:-1] at every place, so false at a NaN;
  // the comparison's n - 1 bools admitted first, so that what it refused (a broadcast view too big to compare) is
  // refused here too, with its error, before any scan)
  // (np.median of a whole numeric array, as lib/numpy's median computes it, without its sort and mean: the middle
  // value, or the mean of the two middle ones in float64; null where that path must answer: an empty array, a NaN,
  // a middle value that is a zero (its sign is the sort's), another dtype)
  fn("median_flat", (x: any) => {
    const a = x as NDArray, dt = a.dt;
    if (!(a instanceof NDArray) || dt.cplx || dt.kind === "b" || !(dt === D.float64 || (dt.isInt && dt.name !== "uint64"))) return null;
    // (small arrays only, where a call's overhead is the cost; a 1-D one read through its stride or a C-ordered one
    // in order, its scratch admitted first; Stop polled every 1024 elements, as loop1)
    const n = a.size;
    if (n === 0 || n > 1024 || !(a.ndim === 1 || a.isC())) return null;
    admitArray([n], D.float64);
    // (a pending Stop is taken once per call, as the general path's sort takes it whatever the size)
    O.pollInterrupt();
    const b = loopArray(a), buf = new Float64Array(n), d = b.data, st = b.ndim === 1 ? b.strides[0] : 1;
    for (let k = 0, p = b.offset; k < n; k++, p += st) buf[k] = d[p];
    for (let i = 0; i < n; i++) if (buf[i] !== buf[i]) return null;
    buf.sort();
    const h = n >> 1;
    const m = n % 2 ? buf[h] : (buf[h - 1] + buf[h]) / 2;
    if (buf[h] === 0 || (n % 2 === 0 && buf[h - 1] === 0)) return null;
    return pyScalarOf(D.float64, [m], 0);
  });
  fn("ascending_f64", (x: any) => {
    const a = x as NDArray, d = a.data, n = a.shape[0], s = a.strides[0];
    if (n > 1) admitArray([n - 1], D.bool);
    for (let i = 1, p = a.offset; i < n; i++, p += s) if (!(d[p + s] >= d[p])) return false;
    return true;
  });
  // (lib/scipy's interp1d with copy=True and not assume_sorted, of exact float64 ndarrays x (1-d, n >= 1, ascending as
  // ascending_f64 reads it) and y (an int axis in range, of length n): x's and y's copies, as np.array(copy=True)
  // makes them, which are already C-ordered and writeable, so interp1d's sort and second copies are skipped, with
  // the axis made non-negative and y's shape without it. ascending_f64's admission after the copies, as interp1d's
  // order. Anything else null, before any allocation (the copies' admission is the general path's own, its
  // MemoryError), for interp1d's general path and its errors; a delay-equation
  // solver's history, rebuilt every step, #12139)
  fn("interp1d_prep", (x: any, y: any, axis: any) => {
    if (!(x instanceof NDArray) || !(y instanceof NDArray) || Obj.typeOf(x) !== A || Obj.typeOf(y) !== A) return null;
    if (x.dt !== D.float64 || y.dt !== D.float64 || x.shape.length !== 1 || typeof axis !== "number" || !Number.isSafeInteger(axis)) return null;
    const nd = y.shape.length, n = x.shape[0];
    if (nd === 0 || axis < -nd || axis >= nd) return null;
    const ax = axis < 0 ? axis + nd : axis;
    if (n < 1 || y.shape[ax] !== n) return null;
    // (the copies admitted before the scan, as the general path copies before it reads the order: an x too big to
    // copy, a broadcast one, is its MemoryError at once, not a scan of every element)
    admitArray(x.shape, D.float64);
    admitArray(y.shape, D.float64);
    const d = x.data, s = x.strides[0];
    for (let i = 1, p = x.offset; i < n; i++, p += s) if (!(d[p + s] >= d[p])) return null;
    const xc = copy(x), yc = copy(y);
    if (n > 1) admitArray([n - 1], D.bool);
    const extra = y.shape.slice(0, ax).concat(y.shape.slice(ax + 1));
    return tuple([xc, yc, ax, tuple(extra)]);
  });
  // (lib/scipy's integrators: what a right-hand side returned, when it is exactly a float64 ndarray of the state's n
  // values or a 0-d one, as the list of Python floats asarray, the broadcast of a 0-d one (odeint: its reshape, n = 1)
  // and tolist give; anything else null, for the general path's conversions and errors)
  fn("rhs_floats", (r: any, n: any, odeint: any) => {
    if (!(r instanceof NDArray) || Obj.typeOf(r) !== A || r.dt !== D.float64 || typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) return null;
    const vec = r.shape.length === 1 && r.shape[0] === n;
    if (!vec && (r.shape.length !== 0 || (odeint === true && n !== 1))) return null;
    // (a list whose elements stay boxed: filled with null first, so that V8 never keeps it as an array of doubles,
    // which may canonicalize a NaN's payload as it stores it)
    const out = new Array(n).fill(null);
    const s = vec ? r.strides[0] : 0;
    for (let i = 0; i < n; i++) out[i] = pyPlain(D.float64, r.data, r.offset + i * s);
    return out;
  });
  // (scipy.integrate.ode's Runge-Kutta integrators, one integrate() call's solver work, native and bit-identical to
  // lib/scipy/integrate.py's solver; rkode.ts, #12139)
  S.bindRkOde(A, (n: number) => empty([n], D.float64));
  fn("_rk_ode", S.rkOde);
  fn("_ode_items", S.odeItems);
  fn("_ode_same_items", S.odeSameItems);
  // np.interp's arr_interp (lib/numpy's interp, which converts and checks the arguments as NumPy's: xs float64 of any
  // shape; xp float64, fp float32 or float64, both 1-d of one length n; n >= 1 unless xs is empty; lo and hi the left
  // and right fill values as floats, None for fp's ends).  xp and fp read in place through their strides, never
  // copied, so that a call costs O(log n) per value.  The slopes precomputed where n <= the values' count, as NumPy's
  // (the same quotients either way); a NaN value itself, its payload kept, as NumPy's dres[i] = x_val
  fn("interp_f64", (xs: any, xp: any, fp: any, lo: any, hi: any) => {
    const x = ascontig(xs as NDArray), a = xp as NDArray, f = fp as NDArray;
    interpAdmit(a, f);
    const lenx = x.size, n = a.shape[0];
    // (the output and, where they are precomputed, the slopes, admitted together before either is allocated)
    admitWork(8 * lenx + (n > 1 && n <= lenx ? 8 * (n - 1) : 0), "interp");
    const out = empty(x.shape, D.float64);
    if (lenx === 0) return out;
    const xd = x.data as Float64Array, od = out.data as Float64Array, ad = a.data, fd = f.data;
    const ao = a.offset, as = a.strides[0], fo = f.offset, fs = f.strides[0];
    // (left and right None: fp's ends)
    const L = lo === null ? fd[fo] : toNum(lo, D.float64), H = hi === null ? fd[fo + (n - 1) * fs] : toNum(hi, D.float64);
    if (n === 1) {
      // (one knot: no search, and a NaN value neither below nor above it, so fp[0])
      const xv = ad[ao], fv = fd[fo];
      for (let i = 0; i < lenx; i++) {
        const v = xd[i];
        od[i] = v < xv ? L : v > xv ? H : fv;
      }
      return out;
    }
    let slopes: Float64Array | null = null;
    if (n <= lenx) {
      slopes = new Float64Array(n - 1);
      for (let k = 0; k < n - 1; k++) slopes[k] = (fd[fo + (k + 1) * fs] - fd[fo + k * fs]) / (ad[ao + (k + 1) * as] - ad[ao + k * as]);
    }
    let j = 0;
    for (let i = 0; i < lenx; i++) {
      const v = xd[i];
      if (v !== v) {
        od[i] = v;
        continue;
      }
      j = interpSearch(v, ad, ao, as, n, j);
      if (j === -1) od[i] = L;
      else if (j === n) od[i] = H;
      else if (j === n - 1) od[i] = fd[fo + j * fs];
      else {
        const x0 = ad[ao + j * as], y0 = fd[fo + j * fs];
        // (an exact knot its own value: never through a slope that may not be finite)
        if (x0 === v) od[i] = y0;
        else {
          const x1 = ad[ao + (j + 1) * as], y1 = fd[fo + (j + 1) * fs];
          const slope = slopes !== null ? slopes[j] : (y1 - y0) / (x1 - x0);
          // (NaN from the left knot: from the right one, else, the two values equal, that value)
          let r = slope * (v - x0) + y0;
          if (r !== r) {
            r = slope * (v - x1) + y1;
            if (r !== r) r = y0 === y1 ? y0 : interpNaN(slope, v - x1, y1);
          }
          od[i] = r;
        }
      }
    }
    return out;
  });
  // np.interp's arr_interp_complex: as interp_f64, fp complex128 (its parts at 2p and 2p + 1), the fill values as
  // their parts lr, li, hr, hi (each pair null for fp's end), each part's slope the parts' difference times the reciprocal
  // of the knots' distance and each part's NaN retried on its own; a NaN value NaN + 0j with the value's payload
  fn("interp_c128", (xs: any, xp: any, fp: any, lr: any, li: any, hr: any, hi: any) => {
    const x = ascontig(xs as NDArray), a = xp as NDArray, f = fp as NDArray;
    interpAdmit(a, f);
    const lenx = x.size, n = a.shape[0];
    // (the output and, where they are precomputed, the slopes' parts, admitted together before either is allocated)
    admitWork(16 * lenx + (n > 1 && n <= lenx ? 16 * (n - 1) : 0), "interp");
    const out = empty(x.shape, D.complex128);
    if (lenx === 0) return out;
    const xd = x.data as Float64Array, od = out.data as Float64Array, ad = a.data, fd = f.data;
    const ao = a.offset, as = a.strides[0], fo = f.offset, fs = f.strides[0];
    const e = 2 * (fo + (n - 1) * fs);
    const Lr = lr === null ? fd[2 * fo] : toNum(lr, D.float64), Li = li === null ? fd[2 * fo + 1] : toNum(li, D.float64);
    const Hr = hr === null ? fd[e] : toNum(hr, D.float64), Hi = hi === null ? fd[e + 1] : toNum(hi, D.float64);
    if (n === 1) {
      const xv = ad[ao], fr = fd[2 * fo], fi = fd[2 * fo + 1];
      for (let i = 0; i < lenx; i++) {
        const v = xd[i];
        if (v < xv) (od[2 * i] = Lr), (od[2 * i + 1] = Li);
        else if (v > xv) (od[2 * i] = Hr), (od[2 * i + 1] = Hi);
        else (od[2 * i] = fr), (od[2 * i + 1] = fi);
      }
      return out;
    }
    let slopes: Float64Array | null = null;
    if (n <= lenx) {
      slopes = new Float64Array(2 * (n - 1));
      for (let k = 0; k < n - 1; k++) {
        const p = 2 * (fo + k * fs), q = 2 * (fo + (k + 1) * fs);
        const inv = 1.0 / (ad[ao + (k + 1) * as] - ad[ao + k * as]);
        slopes[2 * k] = (fd[q] - fd[p]) * inv;
        slopes[2 * k + 1] = (fd[q + 1] - fd[p + 1]) * inv;
      }
    }
    let j = 0;
    for (let i = 0; i < lenx; i++) {
      const v = xd[i];
      if (v !== v) {
        od[2 * i] = v;
        od[2 * i + 1] = 0.0;
        continue;
      }
      j = interpSearch(v, ad, ao, as, n, j);
      if (j === -1) (od[2 * i] = Lr), (od[2 * i + 1] = Li);
      else if (j === n) (od[2 * i] = Hr), (od[2 * i + 1] = Hi);
      else {
        const p = 2 * (fo + j * fs), x0 = ad[ao + j * as];
        if (j === n - 1 || x0 === v) (od[2 * i] = fd[p]), (od[2 * i + 1] = fd[p + 1]);
        else {
          const q = 2 * (fo + (j + 1) * fs), x1 = ad[ao + (j + 1) * as];
          let sr: number, si: number;
          if (slopes !== null) (sr = slopes[2 * j]), (si = slopes[2 * j + 1]);
          else {
            const inv = 1.0 / (x1 - x0);
            sr = (fd[q] - fd[p]) * inv;
            si = (fd[q + 1] - fd[p + 1]) * inv;
          }
          let r = sr * (v - x0) + fd[p];
          if (r !== r) {
            r = sr * (v - x1) + fd[q];
            if (r !== r) r = fd[p] === fd[q] ? fd[p] : interpNaN(nanMul(fd[q] - fd[p], 1.0 / (x1 - x0)), v - x1, fd[q]);
          }
          let m = si * (v - x0) + fd[p + 1];
          if (m !== m) {
            m = si * (v - x1) + fd[q + 1];
            if (m !== m) m = fd[p + 1] === fd[q + 1] ? fd[p + 1] : interpNaN(nanMul(fd[q + 1] - fd[p + 1], 1.0 / (x1 - x0)), v - x1, fd[q + 1]);
          }
          od[2 * i] = r;
          od[2 * i + 1] = m;
        }
      }
    }
    return out;
  });
  // np.interp(x, xp, fp) of one Python float x, left, right and period None (lib/numpy's first check): its float64
  // scalar, as interp_f64 of the 0-d array then r[()] give it (one value: the search's guess 0, no slopes); or null
  // where lib/numpy would not take that path or would convert first: xp not exactly a float64 1-d ndarray, fp not
  // exactly a float32 or float64 1-d ndarray of the same length n, 0 < n < 2**31
  fn("interp_float", (x: any, xp: any, fp: any) => {
    let v: number;
    if (typeof x === "number" && !Number.isInteger(x)) v = x;
    else if (x instanceof Obj.FloatBox && Obj.typeOf(x) === T.float) v = x.v;
    else return null;
    if (!(xp instanceof NDArray) || Obj.typeOf(xp) !== A || xp.dt !== D.float64 || xp.shape.length !== 1) return null;
    if (!(fp instanceof NDArray) || Obj.typeOf(fp) !== A || !(fp.dt === D.float64 || fp.dt === D.float32) || fp.shape.length !== 1) return null;
    const n = xp.shape[0];
    if (n === 0 || fp.shape[0] !== n || n >= 2 ** 31) return null;
    interpAdmit(xp, fp);
    const ad = xp.data, fd = fp.data, ao = xp.offset, as = xp.strides[0], fo = fp.offset, fs = fp.strides[0];
    // (interp_f64's steps for one value, the fill values fp's ends)
    let r: number;
    if (n === 1) r = fd[fo];
    else if (v !== v) r = v;
    else {
      const j = interpSearch(v, ad, ao, as, n, 0);
      if (j === -1) r = fd[fo];
      else if (j >= n - 1) r = fd[fo + (n - 1) * fs];
      else {
        const x0 = ad[ao + j * as], y0 = fd[fo + j * fs];
        if (x0 === v) r = y0;
        else {
          const x1 = ad[ao + (j + 1) * as], y1 = fd[fo + (j + 1) * fs];
          const slope = (y1 - y0) / (x1 - x0);
          r = slope * (v - x0) + y0;
          if (r !== r) {
            r = slope * (v - x1) + y1;
            if (r !== r) r = y0 === y1 ? y0 : interpNaN(slope, v - x1, y1);
          }
        }
      }
    }
    // (stored in a float64 buffer and read back as r[()] reads its 0-d result)
    const buf = new Float64Array(1);
    buf[0] = r;
    return pyScalarOf(D.float64, buf, 0);
  });
  // interp1d's point-by-point linear path (lib/scipy's _evaluate_points for kind 'linear' on 1-d data): vs a list of
  // Python floats, x and y the interpolator's, ext whether it extrapolates, else be its bounds_error and below and
  // above its fill values; shape, where not null, _finish_y's for the points.  Each point by np.interp's steps (as
  // interp_f64's), then the fill above, else below, as _evaluate assigns them; the result a view of its rows of one
  // column, as the Python loop's array.  Null where the loop would not give it: x or y not exactly float64 1-d
  // ndarrays of one length n >= 2; a point not a float; be not a bool, or true with a point out of range; a fill not
  // exactly a 1-element float64 1-d ndarray
  // interp1d's point-by-point linear path on 2-d data (lib/scipy's _evaluate_points for _call_linear): vs a list of at
  // most 16 Python floats, x the interpolator's, y its _y (n rows of at most 16 columns), ext whether it
  // extrapolates, else be its bounds_error and below and above its fill values.  Each point as the Python loop's:
  // np.searchsorted over x, the interval clipped to the inner ones, its weights a and b and the row a * y[hi] + b * y[lo];
  // then the fills, above before below.  The rows, a new C-order (k, ncols) float64 array; null wherever the loop
  // returns None (a zero-width interval, an overflowing subtraction, a NaN in any row, be not a bool or true with a
  // point out of range, a fill not exactly a float64 1-d ndarray of 1 or ncols values) or would not run (x or y not
  // exactly float64 ndarrays of those shapes, a point not a float).
  fn("interp1d_linear_rows", (vs: any, xp: any, yp: any, ext: any, be: any, below: any, above: any) => {
    if (!(xp instanceof NDArray && Obj.typeOf(xp) === A && xp.dt === D.float64 && xp.shape.length === 1)) return null;
    if (!(yp instanceof NDArray && Obj.typeOf(yp) === A && yp.dt === D.float64 && yp.shape.length === 2)) return null;
    const n = xp.shape[0], ncols = yp.shape[1];
    // (2**31 knots or more, a broadcast view's: the Python loop, searchF64 counting in int32)
    if (n < 2 || n >= 2 ** 31 || yp.shape[0] !== n || ncols > 16) return null;
    if (!Array.isArray(vs) || Obj.typeOf(vs) !== T.list || vs.length === 0 || vs.length > 16) return null;
    const k = vs.length, pts = new Float64Array(k);
    for (let i = 0; i < k; i++) {
      const v = vs[i];
      if (typeof v === "number" && !Number.isInteger(v)) pts[i] = v;
      else if (v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float) pts[i] = v.v;
      else return null;
    }
    const fills = ext !== true;
    if (fills && typeof be !== "boolean") return null;
    const ad = xp.data, ao = xp.offset, as = xp.strides[0];
    const yd = yp.data, yo = yp.offset, rs = yp.strides[0], cs = yp.strides[1];
    const out = empty([k, ncols], D.float64);
    const od = out.data as Float64Array;
    for (let i = 0; i < k; i++) {
      const v = pts[i];
      const l = searchF64(ad, ao, as, n, v, true);
      const hi = Math.min(Math.max(l, 1), n - 1), lo = hi - 1;
      const xlo = ad[ao + lo * as], xhi = ad[ao + hi * as];
      const dx = xhi - xlo, d = v - xlo, e = xhi - v;
      if (dx === 0) return null;
      // (an overflowing subtraction, an infinite difference of finite values, SciPy's x_hi - x_lo, x_new - x_lo or
      // x_hi - x_new: _call_linear's to report by the over mode)
      const fx = Number.isFinite(xlo), fh = Number.isFinite(xhi), fv = Number.isFinite(v);
      if ((fh && fx && !Number.isFinite(dx)) || (fv && fx && !Number.isFinite(d)) || (fh && fv && !Number.isFinite(e))) {
        return null;
      }
      const a = d / dx, b = e / dx;
      for (let c = 0; c < ncols; c++) {
        const r = a * yd[yo + hi * rs + c * cs] + b * yd[yo + lo * rs + c * cs];
        if (r !== r) return null;
        od[i * ncols + c] = r;
      }
    }
    if (fills) {
      const x0 = ad[ao], x1 = ad[ao + (n - 1) * as];
      let out_ = false;
      for (let i = 0; i < k; i++) if (pts[i] < x0 || pts[i] > x1) out_ = true;
      if (out_ && be) return null;
      // (_fill_row's: a float64 1-d ndarray of ncols values, or of 1 repeated)
      const rows: Float64Array[] = [];
      for (const f of [below, above]) {
        if (!(f instanceof NDArray && Obj.typeOf(f) === A && f.dt === D.float64 && f.shape.length === 1)) return null;
        const m = f.shape[0];
        if (m !== ncols && m !== 1) return null;
        const r = new Float64Array(ncols);
        for (let c = 0; c < ncols; c++) r[c] = f.data[f.offset + (m === 1 ? 0 : c * f.strides[0])];
        rows.push(r);
      }
      const [fb, fa] = rows;
      for (let i = 0; i < k; i++) {
        const f = pts[i] > x1 ? fa : pts[i] < x0 ? fb : null;
        if (f !== null) od.set(f, i * ncols);
      }
    }
    return out;
  });
  fn("interp1d_linear_points", (vs: any, xp: any, fp: any, ext: any, be: any, below: any, above: any, shape: any) => {
    for (const a of [xp, fp]) if (!(a instanceof NDArray && Obj.typeOf(a) === A && a.dt === D.float64 && a.shape.length === 1)) return null;
    // (more knots than a double counts exactly, a broadcast view's: the Python path, whose lists refuse it)
    if (xp.shape[0] < 2 || xp.shape[0] > Number.MAX_SAFE_INTEGER || fp.shape[0] !== xp.shape[0]) return null;
    if (!Array.isArray(vs) || Obj.typeOf(vs) !== T.list || vs.length === 0 || vs.length > 16) return null;
    const k = vs.length, pts = new Float64Array(k);
    for (let i = 0; i < k; i++) {
      const v = vs[i];
      if (typeof v === "number" && !Number.isInteger(v)) pts[i] = v;
      else if (v instanceof Obj.FloatBox && Obj.typeOf(v) === T.float) pts[i] = v.v;
      else return null;
    }
    const n = xp.shape[0], ad = xp.data, fd = fp.data;
    const ao = xp.offset, as = xp.strides[0], fo = fp.offset, fs = fp.strides[0];
    const first = ad[ao], last = ad[ao + (n - 1) * as];
    const fills = ext !== true;
    let lo = 0, hi = 0;
    if (fills) {
      if (typeof be !== "boolean") return null;
      for (const a of [below, above]) if (!(a instanceof NDArray && Obj.typeOf(a) === A && a.dt === D.float64 && a.shape.length === 1 && a.shape[0] === 1)) return null;
      if (be) for (let i = 0; i < k; i++) if (pts[i] < first || pts[i] > last) return null;
      lo = below.data[below.offset];
      hi = above.data[above.offset];
    }
    const out = empty([k, 1], D.float64);
    const od = out.data as Float64Array;
    let j = 0;
    for (let i = 0; i < k; i++) {
      const v = pts[i];
      let r: number;
      // (a filled point's search still run, as np.interp's runs for every point before the fills: its index, n above
      // and -1 below, the next point's guess)
      if (fills && v > last) (r = hi), (j = n);
      else if (fills && v < first) (r = lo), (j = -1);
      // (np.interp's steps, as interp_f64's: a NaN point itself, its payload kept; the search with the previous
      // point's index as the guess)
      else if (v !== v) r = v;
      else {
        j = interpSearch(v, ad, ao, as, n, j);
        if (j === -1) r = fd[fo];
        else if (j >= n - 1) r = fd[fo + (n - 1) * fs];
        else {
          const x0 = ad[ao + j * as], y0 = fd[fo + j * fs];
          if (v === x0) r = y0;
          else {
            const x1 = ad[ao + (j + 1) * as], y1 = fd[fo + (j + 1) * fs];
            const slope = (y1 - y0) / (x1 - x0);
            r = slope * (v - x0) + y0;
            if (r !== r) {
              r = slope * (v - x1) + y1;
              if (r !== r) r = y0 === y1 ? y0 : interpNaN(slope, v - x1, y1);
            }
          }
        }
      }
      od[i] = r;
    }
    if (shape === null) return reshape(out, [k]);
    // (the points' shape, a tuple of non-negative ints of product k; anything else refused)
    if (!Array.isArray(shape) || Obj.typeOf(shape) !== T.tuple) return null;
    for (const d of shape) if (typeof d !== "number" || !Number.isSafeInteger(d) || d < 0) return null;
    return prod(shape) === k ? reshape(out, shape) : null;
  });
  fn("dtype_of_scalar", (x: any) => {
    const w = pyScalar(x);
    return w ? scalarDtype(w) : null;
  });
  // Python-defined methods (with keyword arguments) installed on ndarray
  fn("install", (name: string, f: any) => {
    A.$dict.set(name, f);
    Obj.bumpVersion(A);
    return null;
  });
  fn("str_refuse", () => strRefuse());
  // (lib/numpy's: asarray(x, float64) of data a function computes with in
  // floats, the one numeric path; a string array refused, as NumPy has no
  // loop for it (lib/numpy's own asarray with a dtype would parse it))
  fn("floats", (x: any) => (x instanceof StrArray ? strRefuse() : x instanceof ObjArray ? objNumbers(x) : asarray(x, D.float64)));
  // (lib/numpy's asarray(x) where only numbers may come: a string array or strings refused)
  fn("numeric", (x: any) => (x instanceof NDArray ? x : x instanceof StrArray ? strRefuse() : x instanceof ObjArray ? objNumbers(x) : fromPy(x)));
  fn("register_str", (cls: any) => {
    strScalar = cls;
    O.ndarrayBytes.ofStr = Obj.lookupType(cls, "__buffer__");
    return null;
  });
  // (np.generic, the base of NumPy's scalar types, np.float16 and the abstract types: lib/numpy's)
  fn("register_generic", (cls: any, f16: any, abstract: any) => {
    genericType = cls;
    float16Type = f16;
    for (const pair of O.toArray(abstract)) {
      const [c, msg] = O.toArray(pair);
      abstractScalars.set(c, String(msg));
    }
    return null;
  });
  // (np.object_, the object dtype's type: lib/numpy's)
  fn("register_object", (cls: any) => {
    objScalarType = cls;
    return null;
  });
  // (np.float64's operator fast path in ops.ts, once lib/numpy's methods are final, #4191)
  fn("register_float64_fast", (cls: any, t: any, f: any) => {
    O.registerFloat64Fast(cls, t, f);
    for (const n of Object.keys(scalarCtors)) if (D[n].isInt || D[n].kind === "b") O.registerNpInt(scalarCtors[n]);
    return null;
  });
  fn("_zeta_array", (x: NDArray, q: NDArray | null) => {
    // ravel() supplies dense columns, already rounded to the loop dtype.
    for (const a of q === null ? [x] : [x, q]) {
      if (!(a instanceof NDArray) || a.ndim !== 1 || !cContig(a) || a.offset < 0 || a.offset + a.size > a.data.length ||
          (a.dt !== D.float64 && a.dt !== D.float32) || a.dt !== x.dt || a.size !== x.size) return null;
    }
    const out = empty(x.shape, x.dt);
    return zetaArray(x.data, q === null ? null : q.data, out.data, x.offset, q === null ? 0 : q.offset) ? out : null;
  });
  // The sample loops of np.convolve and scipy.signal (signal.ts), on dense arrays of one dtype from Python.
  // (null: an empty operand, a dtype without a kernel, or integers past what a double sums exactly)
  fn("_convolve_full", (a: NDArray, v: NDArray) => {
    const dt = a.dt, real = dt === D.float64 || dt === D.float32, cplx = dt === D.complex128 || dt === D.complex64;
    if (!dense(a, dt) || !dense(v, dt) || !v.size || !(real || cplx || dt.kind === "i" || dt.kind === "u")) return null;
    if (!real && !cplx && !SG.exactProducts(a.data, v.data)) return null;
    const out = empty([a.size + v.size - 1], dt);
    (cplx ? SG.convolveComplex : SG.convolve)(a.data, v.data, out.data);
    return out;
  });
  for (const [name, loops] of [
    ["_lfilter", [SG.lfilter, SG.lfilterSingle, SG.lfilterComplex]],
    ["_sosfilt", [SG.sosfilt, SG.sosfiltSingle, SG.sosfiltComplex]],
  ] as [string, ((...xs: any[]) => void)[]][])
    fn(name, (...xs: NDArray[]) => {
      const x = xs[xs.length - 2], dt = x.dt, len = x.shape[x.ndim - 1];
      const i = [D.float64, D.float32, D.complex128, D.complex64].indexOf(dt);
      if (i < 0 || !xs.every((a) => dense(a, dt))) raise(T.TypeError, `${name} requires dense arrays of one inexact dtype`);
      loops[Math.min(i, 2)](...xs.map((a) => a.data), len);
      return null;
    });
  fn("_upfirdn_loop", (h: NDArray, x: NDArray, lead: number, n: number, up: number, down: number) => {
    if (!cContig(h) || !cContig(x) || h.dt !== x.dt || !(x.dt.kind === "f" || x.dt.kind === "c")) raise(T.TypeError, "_upfirdn_loop requires C-contiguous arrays of one inexact dtype");
    const out = empty([...x.shape.slice(0, -1), n], x.dt);
    // (each one's own numbers: an array may be part of a longer one)
    const k = x.dt.cplx ? 2 : 1, own = (a: NDArray) => a.data.subarray(k * a.offset, k * (a.offset + a.size));
    if (out.size) SG.upfirdn(own(h), own(x), out.data, x.dt.cplx, x.shape[x.ndim - 1], lead, n, up, down);
    return out;
  });
  fn("_running_median", (x: NDArray, width: number) => {
    if (!dense(x, x.dt) || x.dt.cplx || width > x.size) raise(T.TypeError, "_running_median requires a dense real array");
    const out = empty([x.size - width + 1], x.dt);
    SG.runningMedian(x.data, width, out.data);
    return out;
  });
  fn("_confluent", (name: string, a: NDArray, b: NDArray, x: NDArray) => {
    for (const col of [a, b, x]) {
      if (!(col instanceof NDArray) || col.ndim !== 1 || !cContig(col) ||
          (col.dt !== D.float64 && col.dt !== D.float32) || col.dt !== a.dt || col.size !== a.size) return null;
    }
    const out = empty(a.shape, a.dt), { hyp1f1, hyperu, confluent } = S;
    const f = name === "hyp1f1" ? hyp1f1 : hyperu;
    for (let i = 0; i < a.size; ++i) {
      // One element takes from under a microsecond to some 45 milliseconds.
      // Fifty thousand steps take a few.
      if (confluent.slow || confluent.steps > 50000 || (i & 1023) === 1023) {
        O.pollInterrupt();
        confluent.slow = false;
        confluent.steps = 0;
      }
      const av = a.data[a.offset + i], bv = b.data[b.offset + i], xv = x.data[x.offset + i];
      const y = f(av, bv, xv);
      if (Number.isNaN(y) && Number.isFinite(av) && Number.isFinite(bv) && Number.isFinite(xv) &&
          (f === hyp1f1 || xv >= 0)) return i; // (refused: the facade names it)
      out.data[i] = y;
    }
    return out;
  });
  fn("_hyp2f1_array", (...args: NDArray[]) => {
    // (scipy.special.hyp2f1's columns a, b, c, x, dense and of the loop's dtype; hyp2f1.ts.  The values, or the index
    // of the first element it refuses)
    const x = args[3];
    if (args.length !== 4) raise(T.TypeError, `_hyp2f1_array: four columns are required, not ${args.length}`);
    for (const a of args) {
      if (!(a instanceof NDArray) || a.ndim !== 1 || !cContig(a) || a.offset !== 0 || a.size !== a.data.length ||
          (a.dt !== D.float64 && a.dt !== D.float32) || a.dt !== x.dt || a.size !== x.size) raise(T.TypeError, "_hyp2f1_array: four dense columns of one dtype are required");
    }
    const out = empty(x.shape, x.dt), bad = S.hyp2f1Array(args[0].data, args[1].data, args[2].data, x.data, out.data);
    return bad < 0 ? out : BigInt(bad);
  });
  // (scipy.integrate's Runge-Kutta arithmetic, native and bit-identical to its Python loops; rk.ts, #4220)
  fn("_rk_stage", RK.rkStage);
  fn("_rk_bcomb", RK.rkBcomb);
  fn("_rk_error_norm", RK.rkErrorNorm);
  fn("_rk_scale", RK.rkScale);
  fn("_rk_interp_q", RK.rkInterpQ);
  // Radau's stage transforms and BDF's difference updates. The pinned BLAS
  // accumulates these small real matrix products with one FMA per term.
  fn("_ivp_dot", (a: NDArray, b: NDArray) => {
    if (!(a instanceof NDArray && b instanceof NDArray && a.ndim === 2 && b.ndim === 2 &&
          a.dt === D.float64 && b.dt === D.float64 && a.shape[1] === b.shape[0]))
      return raise(T.TypeError, "_ivp_dot requires compatible float64 matrices");
    const [m, k] = a.shape, n = b.shape[1], out = empty([m, n], D.float64);
    if (!out.size) return out;
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) {
      let s = 0;
      for (let l = 0, x = a.offset + i * a.strides[0], y = b.offset + j * b.strides[1]; l < k;
           l++, x += a.strides[1], y += b.strides[0])
        s = fma64(a.data[x], b.data[y], s);
      out.data[i * n + j] = s;
    }
    return out;
  });
  // (scipy.integrate.odeint's LSODA core, native and bit-identical to lib/scipy/_lsoda.py's port; odeint.ts, #4276)
  S.bindOdeint(A, (n: number) => empty([n], D.float64));
  fn("_odeint_drive", S.odeintDrive);
  fn("register_scalar", (name: string, cls: any) => {
    scalarCtors[name] = cls;
    typeDtypes.set(cls, D[name]);
    if (name === "bool" || name === "float32") O.NP_RIGHT[name] = cls;
    return null;
  });
  fn("is_rational", (x: any) => isRational(x));
  // (whether x is a Python int NumPy makes an object of; sage: and this a session of Sage's)
  fn("object_int", (x: any, sage: any = false) => objectInt(x) && (!sage || sageInts()));
  // (an operator of Sage source beside a literal of it, on the side given: Sage's Integer and its real numbers stand for
  // arrays of no dimensions, as a Rational does: int64 and float64, never "weak". Only a smaller type, uint64 or float32
  // beside one tells the difference. A NumPy integer on the right of an Integer comes into ZZ)
  let float64: any;
  O.SAGE_NP.read = (a: any, b: any, side: number, inplace: boolean) => {
    // (a float64 takes in either as it is: most often one, in a loop)
    float64 ??= scalarCtors.float64;
    if ((a !== null && a.$cls === float64) || (b !== null && b.$cls === float64)) return null;
    const da = npDt(a), db = npDt(b);
    if ((da === null) === (db === null)) return null;
    const left = da !== null, dt = (da ?? db)!, x = left ? a : b, s = left ? b : a, array = x instanceof NDArray;
    if (!(side & (left ? 2 : 1)) || (inplace && left && array)) return null;
    if (!left && !array && dt.isInt && (typeof s === "bigint" || Number.isInteger(s))) return [a, x.$v];
    if (dt === D.float64 || dt === D.int64 || dt === D.complex128 || !"iufc".includes(dt.kind)) return null;
    let v: number, to: DType;
    if (typeof s === "number" && Number.isInteger(s)) [v, to] = [s, D.int64];
    // (one past 2^53 beside a float32: both go to float64)
    else if (typeof s === "bigint" && !dt.isInt && Number.isFinite(Number(s))) [v, to] = [Number(s), D.float64];
    else if (s instanceof Obj.FloatLayout && Obj.typeOf(s).$mro.some((c: any) => c.$name === "RealNumber" || c.$name === "RealDoubleElement"))
      [v, to] = [toNum(s.$v), D.float64];
    else return null; // (an int no double holds: refused beside a smaller type, as an int)
    // (np.float32 on the right takes in what Sage's number is)
    if (!left && !array) return null;
    let strong: any;
    // (s = 0; s += x makes a new s: never an array to write into)
    if (array && !inplace) (strong = empty([], to)).data[0] = v;
    else strong = pyScalarOf(to, [v], 0);
    return left ? [a, strong] : [strong, b];
  };
  // (a Rational q on the right of a NumPy scalar x, as the NumPy scalar its array holds. Two integers: exactly, in 64
  // bits. Otherwise the float64 loop, each operand rounded to a double, its floating-point errors reported. null where
  // the caller goes on: a complex x, whose array takes q, and a q past int64, whose own operator answers)
  fn("scalar_rational", (op: string, x: any, q: any) => {
    const w = rationalScalar(q), a = pyScalar(x, true)!;
    if (op === "divmod" && (w === null || a.kind === "c")) unsupportedInput(op);
    if (w === null || a.kind === "c") return null;
    if (w.kind === "i" && integralScalar(a)) return wideScalarBinary(op, a, w, false);
    const u = a.v, v = w.v, label = op === "true_divide" ? "divide" : op;
    const float = (r: number) => pyScalarOf(D.float64, r !== r ? Float64Array.of(r) : [r], 0);
    if (op === "divmod") {
      const d = ffloordiv(u, v), m = fremainder(u, v);
      if (v === 0 && u !== 0 && Number.isFinite(u)) scalarStatus("divide", label);
      if (m !== m && u === u) scalarStatus("invalid", label);
      return tuple([float(d), float(m)]);
    }
    if (CMP_OPS[op]) return pyScalarOf(D.bool, [+BIN[op].f(u, v)], 0);
    if (op.startsWith("bitwise") || op.endsWith("_shift")) unsupportedInput(op);
    let r: number;
    if (op === "power") {
      // (as the arrays of no dimensions: the loop of one exponent)
      const zero = (n: number) => {
        const z = empty([], D.float64);
        z.data[0] = n;
        return z;
      };
      const p = binaryK(op, a.inexact ? zero(u) : operand(x).arr, w.inexact ? zero(v) : readRational(q));
      r = p.data[p.offset];
    } else r = BIN[op].f(u, v);
    if (r !== r) {
      if (u === u) scalarStatus("invalid", label);
    } else if (!Number.isFinite(r) && Number.isFinite(u) && Number.isFinite(v)) scalarStatus(op === "power" ? (u === 0 ? "divide" : "over") : v === 0 ? "divide" : "over", label);
    return float(r);
  });
  // (q for a complex scalar's array: an int64 no double holds as the double its loop rounds it to)
  fn("rational_operand", (q: any) => {
    const w = rationalScalar(q);
    return w !== null && w.inexact ? pyScalarOf(D.float64, [w.v], 0) : q;
  });
  // (whether the shortest decimal that names a finite float32 is its exact value: Sage reads the decimal, 1/10 for
  // np.float32(0.1), a Rational's own operator here the value)
  const decimal32 = (v: number): boolean => {
    for (let p = 0; p < 9; p++) {
      const s = v.toExponential(p);
      if (Math.fround(Number(s)) !== v) continue;
      const [m, e] = s.split("e"), [M, E] = v.toExponential(99).split("e");
      return e === E && M.startsWith(m) && /^[.]?0*$/.test(M.slice(m.length));
    }
    return false;
  };
  // (a Rational on the left of np.bool or, in divmod, of np.float32: refused before its own operator where that, taking
  // the one for a Python int and the other for a Python float, would give another number or type than Sage)
  O.NP_RIGHT.check = (a: any, b: any, op: string) => {
    const bool = Obj.typeOf(b) === O.NP_RIGHT.bool;
    if (!(bool ? /^(floordiv|mod|divmod)$/ : /^divmod$/).test(op) || !isRational(a)) return;
    if (bool) {
      // (a fraction's // is its quotient, 1/2, where Sage rounds down, 0.0; an integer's is the same number)
      if (op === "floordiv" && Number(rationalPart(a, "denominator")) === 1) return;
    } else {
      const v = pyScalar(b, true)!.v;
      if (v === 0 || !Number.isFinite(v) || Number(rationalPart(a, "numerator")) === 0 || decimal32(v)) return;
    }
    raise(T.TypeError, "this operation between a Sage number and a NumPy scalar is not supported; convert one of them first");
  };
  // (lib/numpy's set_printoptions validates and passes every option)
  fn("set_axis_error", (cls: any) => ((axisError = cls), null));
  fn("set_ufunc_type_error", (cls: any) => ((ufuncTypeErrorCls = cls), null));
  fn("set_printoptions", (precision: any, threshold: any, edgeitems: any, linewidth: any, suppress: any, sign: any, floatmode: any, nanstr: any, infstr: any, fb: any, fi: any, ff: any, fc: any, fU: any, overrideRepr: any) => {
    printopts.precision = Number(precision);
    printopts.threshold = Number(threshold);
    printopts.edgeitems = Number(edgeitems);
    printopts.linewidth = Number(linewidth);
    printopts.suppress = O.truth(suppress);
    printopts.sign = String(sign);
    printopts.floatmode = String(floatmode);
    printopts.nanstr = String(nanstr);
    printopts.infstr = String(infstr);
    printopts.fmt = { b: fb, i: fi, f: ff, c: fc, U: fU };
    printopts.overrideRepr = overrideRepr;
    return null;
  });
  // np.array2string's text (prefix: what the first line follows, for the indent)
  fn("array_text", (a: any, sep: any, prefix: any, suffix: any) => {
    const arr = printed(a);
    if (arr.size === 0) return "[]";
    return arrayText(arr, String(sep), String(prefix), String(suffix));
  });
  fn("array_repr", (a: any) => arrayRepr(printed(a), false));
  fn("array_str", (a: any) => arrayStr(printed(a)));
  const trimOf = (t: any): Trim => t as Trim;
  const optInt = (v: any) => (v === null || v === undefined ? null : Number(v));
  fn("format_float_positional", (x: any, precision: any, unique: any, fractional: any, trim: any, sign: any, padLeft: any, padRight: any, minDigits: any, f32: any) =>
    dragon4Positional(toNum(x), { precision: optInt(precision), unique: O.truth(unique), fractional: O.truth(fractional), trim: trimOf(trim), sign: O.truth(sign), padLeft: optInt(padLeft), padRight: optInt(padRight), minDigits: optInt(minDigits), f32: O.truth(f32) }));
  fn("format_float_scientific", (x: any, precision: any, unique: any, trim: any, sign: any, padLeft: any, expDigits: any, minDigits: any, f32: any) =>
    dragon4Scientific(toNum(x), { precision: optInt(precision), unique: O.truth(unique), trim: trimOf(trim), sign: O.truth(sign), padLeft: optInt(padLeft), expDigits: optInt(expDigits), minDigits: optInt(minDigits), f32: O.truth(f32) }));
  fn("printopt", (k: string) => (typeof k === "string" && Object.hasOwn(printopts, k) ? (printopts as any)[k] : null));
  fn("format_float", (x: any) => positional(toNum(x), printopts.precision, true));
  // (a float32 scalar's repr and str: f32Text)
  fn("format_f32", (x: any) => f32Text(toNum(x)));
  // (a double rounded to the nearest float32, as a cast to float32 rounds it: a complex64 scalar's parts)
  fn("fround", (x: any) => O.mkfloat(Math.fround(toNum(x))));
  fn("from_flat", (data: any, shape: any, dtype: any) => {
    // a Python list of numbers -> array (fast path for lib code)
    const sh = shapeArg(shape);
    const dt = toDtype(dtype);
    const a = empty(sh, dt);
    const items = O.toArray(data);
    for (let i = 0; i < items.length; i++) a.data[i] = castNum(dt, toNum(items[i]));
    return a;
  });
});

// (the axes, outermost first, in the order of the arrays' strides, where they agree; C order where nothing decides)
function joinedOrder(arrs: { shape: number[]; strides: number[] }[]): number[] {
  const nd = arrs[0].shape.length, perm = arrs[0].shape.map((_, i) => i);
  for (let i0 = 1; i0 < nd; i0++) {
    const p = perm[i0];
    let to = i0;
    for (let i1 = i0 - 1; i1 >= 0; i1--) {
      const q = perm[i1];
      let unclear = true, swap = false;
      for (const a of arrs) {
        if (a.shape[p] === 1 || a.shape[q] === 1) continue;
        if (Math.abs(a.strides[p]) <= Math.abs(a.strides[q])) swap = false;
        else if (unclear) swap = true;
        unclear = false;
      }
      if (unclear) continue;
      if (!swap) break;
      to = i1;
    }
    if (to !== i0) {
      perm.splice(i0, 1);
      perm.splice(to, 0, p);
    }
  }
  return perm;
}
function concat(arrs: NDArray[], axis: number): NDArray {
  if (arrs.length === 0) raise(T.ValueError, "need at least one array to concatenate");
  const nd = arrs[0].ndim;
  if (nd === 0) raise(T.ValueError, "zero-dimensional arrays cannot be concatenated");
  const ax = normAxis(axis, nd);
  concatShapes(arrs.map((a) => a.shape), ax);
  const dt = promoteSeq(arrs.map((a) => a.dt.native));
  const shape = arrs[0].shape.slice();
  shape[ax] = arrs.reduce((s, a) => s + a.shape[ax], 0);
  const out = empty(shape, dt);
  // (every input of the result's dtype and in C order: the result is each input's block along the axis, in turn,
  // for each index before the axis, copied whole; the same values the general copy below gives, a solver's history
  // grown by np.hstack every step among them)
  // (not bools, whose stored bytes the general copy makes 0 and 1; an empty result, nothing to walk)
  if (arrs.every((a) => a.dt === dt && !dt.cplx && dt.kind !== "b" && a.data.constructor === out.data.constructor && a.isC())) {
    if (shape.includes(0)) return out;
    let inner = 1;
    for (let d = ax + 1; d < shape.length; d++) inner *= shape[d];
    let outer = 1;
    for (let d = 0; d < ax; d++) outer *= shape[d];
    const od = out.data as any;
    // (float32's short blocks by their bits: a float32 read as a number would quiet a signaling NaN, which set()
    // and NumPy copy as they are)
    const odBits = f32Bits(od), adBits = arrs.map((a) => f32Bits(a.data));
    let dst = 0;
    for (let o = 0; o < outer; o++)
      for (let j = 0; j < arrs.length; j++) {
        const a = arrs[j];
        const chunk = a.shape[ax] * inner, from = a.offset + o * chunk;
        // (a short block element by element: a typed-array view per block costs more than its copy)
        if (chunk >= 32) od.set((a.data as any).subarray(from, from + chunk), dst);
        else {
          const ad = adBits[j];
          for (let k = 0; k < chunk; k++) odBits[dst + k] = ad[from + k];
        }
        dst += chunk;
      }
    return out;
  }
  let at = 0;
  for (const a of arrs) {
    const key = out.shape.map((_, d) => (d === ax ? new O.PySlice(at, at + a.shape[ax], null) : new O.PySlice(null, null, null)));
    const r = resolveIndex(out, tuple(key));
    assign((r as { view: NDArray }).view, a);
    at += a.shape[ax];
  }
  return out;
}

// np.interp's compiled loops, NumPy's arr_interp and arr_interp_complex with their binary_search_with_guess
// (numpy/_core/src/multiarray/compiled_base.c, NumPy 2.5.1, BSD-3-Clause), step for step, so that an unsorted or
// NaN-holding xp gives NumPy's knot: the search the index i with d[i] <= key < d[i + 1] (-1 below d[0], len above
// d[len - 1]), a linear scan for len <= 4, else the previous value's index tried first (it and its neighbours, then
// 8 either side), then bisection; d read as d[o + i * s]
function interpSearch(key: number, d: any, o: number, s: number, len: number, guess: number): number {
  let lo = 0, hi = len;
  if (key > d[o + (len - 1) * s]) return len;
  if (key < d[o]) return -1;
  if (len <= 4) {
    let i = 1;
    while (i < len && key >= d[o + i * s]) i++;
    return i - 1;
  }
  if (guess > len - 3) guess = len - 3;
  if (guess < 1) guess = 1;
  if (key < d[o + guess * s]) {
    // (NumPy's comparisons as they are, never inverted: a NaN compares false either way)
    if (!(key < d[o + (guess - 1) * s])) return guess - 1;
    hi = guess - 1;
    if (guess > 8 && key >= d[o + (guess - 8) * s]) lo = guess - 8;
  } else {
    if (key < d[o + (guess + 1) * s]) return guess;
    if (key < d[o + (guess + 2) * s]) return guess + 1;
    lo = guess + 2;
    if (guess < len - 8 - 1 && key < d[o + (guess + 8) * s]) hi = guess + 8;
  }
  while (lo < hi) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (key >= d[o + mid * s]) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
// (a final NaN's bits as NumPy 2.5.1's compiled loops give them on x86-64, where an operation on a NaN gives that
// NaN, its first operand's where both are, else the default NaN: the product computed as (x - xp[j + 1]) * slope
// and the sum as that product + fp[j + 1], a complex part's slope as its difference * the reciprocal, as measured
// against NumPy over every sign of NaN; the JIT may swap a product's or a sum's operands, so such a NaN is rebuilt
// here in that order)
function nanMul(a: number, b: number): number {
  return a !== a ? a : b !== b ? b : a * b;
}
function interpNaN(slope: number, t: number, y: number): number {
  const m = nanMul(t, slope);
  return m !== m ? m : y !== y ? y : m + y;
}
// (NumPy's contiguous float64 (complex128) copies of xp and fp, where they are not that already: admitted as their
// allocation would be (a broadcast view of more values than the limits allow refused as NumPy's MemoryError), then
// read in place, every value as the copy holds it)
function interpAdmit(a: NDArray, f: NDArray): void {
  const n = a.shape[0], fdt = f.dt.cplx ? D.complex128 : D.float64;
  if (a.dt !== D.float64 || (n > 1 && a.strides[0] !== 1)) admitArray([n], D.float64);
  if (f.dt !== fdt || (n > 1 && f.strides[0] !== 1)) admitArray([n], fdt);
}
