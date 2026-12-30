// The struct module: pack/unpack of C structs via DataView, with CPython's
// native ('@') sizes and alignment for a 64-bit little-endian platform.

import { T, DONE, PyBytes, PyByteArray, StrLayout, unbox, raise, typeName, tuple, objectType, isinstance, callObj, table, positionalArray, checkArity } from "./object";
import * as O from "./ops";
import * as Ty from "./types";
import { str } from "./format";
import { newBuiltinModule } from "./modules";

interface Item {
  code: string;
  count: number; // repeat count, or the length for 's'/'p'
  size: number;
  offset: number;
}
interface Layout {
  items: Item[];
  size: number;
  little: boolean;
  native: boolean; // ('@': the C types themselves, not PyFloat_Pack/Unpack)
  nargs: number;
}

const STD: Record<string, number> = table({ x: 1, c: 1, b: 1, B: 1, "?": 1, h: 2, H: 2, i: 4, I: 4, l: 4, L: 4, q: 8, Q: 8, e: 2, f: 4, d: 8, s: 1, p: 1 });
const NATIVE: Record<string, number> = table({ ...STD, l: 8, L: 8, n: 8, N: 8, P: 8 });

let StructError: any;
const cache = new Map<string, Layout>();

function layout(fmt: any, struct = false): Layout {
  // (the functions look the format up in a cache first, so an unhashable one is refused as a dict key is, but a bytes
  // or a bytes subclass's; Struct() reads it itself)
  if (typeof fmt !== "string" && (!(fmt instanceof PyBytes) || fmt instanceof PyByteArray)) {
    const name = typeName(fmt);
    if (!struct) {
      try {
        O.hashAny(fmt);
      } catch (e) {
        if (!isinstance(e, T.TypeError)) throw e;
        raise(T.TypeError, `cannot use '${name}' as a dict key (${str(e)})`);
      }
    }
    if (!(fmt instanceof StrLayout)) raise(T.TypeError, `Struct() argument 1 must be a str or bytes object, not ${name}`);
  }
  if (fmt instanceof StrLayout) fmt = fmt.$v; // (a str subclass: its own characters)
  const given = fmt;
  if (fmt instanceof PyBytes) fmt = Ty.decode(fmt, "latin1");
  let L = cache.get(fmt);
  if (L !== undefined) return L;
  // (ASCII only, as CPython's: a str's or the bytes' own character in the error)
  if (/[^\x00-\x7f]/.test(fmt)) Ty.encode(given instanceof PyBytes ? Ty.decode(given, "ascii", "surrogateescape") : fmt, "ascii");
  if (fmt.includes("\0")) raise(StructError, "embedded null character");
  let i = 0;
  let native = true, little = true;
  const c0 = fmt[0];
  if (c0 !== undefined && "@=<>!".includes(c0)) {
    i = 1;
    native = c0 === "@";
    little = c0 === "<" || ((c0 === "@" || c0 === "=") && true);
  }
  const sizes = native ? NATIVE : STD;
  const items: Item[] = [];
  let off = 0, nargs = 0;
  while (i < fmt.length) {
    const ch = fmt[i];
    if (/[\t-\r ]/.test(ch)) {
      i++;
      continue;
    }
    let count = 1, hasCount = false;
    const m = /^\d+/.exec(fmt.slice(i));
    if (m) {
      count = parseInt(m[0]);
      hasCount = true;
      i += m[0].length;
    }
    const code = fmt[i++];
    if (code === undefined) raise(StructError, "repeat count given without format specifier");
    const size = sizes[code];
    if (size === undefined) raise(StructError, "bad char in struct format");
    if (native && code !== "s" && code !== "p" && code !== "x" && size > 1) off = Math.ceil(off / size) * size;
    if (code === "s" || code === "p") {
      items.push({ code, count: hasCount ? count : 1, size: 1, offset: off });
      off += hasCount ? count : 1;
      nargs++;
    } else {
      for (let k = 0; k < count; k++) {
        if (code !== "x") {
          items.push({ code, count: 1, size, offset: off });
          nargs++;
        }
        off += size;
      }
    }
  }
  L = { items, size: off, little, native, nargs };
  cache.set(fmt, L);
  return L;
}

function intArg(v: any, code: string): bigint {
  if (typeof v === "boolean") return BigInt(+v);
  if (O.isPyInt(v)) return BigInt(v);
  const f = Ty.lookupDunder(v, "__index__");
  if (f === undefined) raise(StructError, "required argument is not an integer");
  return BigInt(f(v));
}

const RANGE: Record<string, [bigint, bigint]> = table({});
for (const [c, bits, signed] of [["b", 8, 1], ["B", 8, 0], ["h", 16, 1], ["H", 16, 0], ["i", 32, 1], ["I", 32, 0], ["q", 64, 1], ["Q", 64, 0], ["n", 64, 1], ["N", 64, 0], ["P", 64, 0]] as const) {
  RANGE[c] = signed ? [-(1n << BigInt(bits - 1)), (1n << BigInt(bits - 1)) - 1n] : [0n, (1n << BigInt(bits)) - 1n];
}

function packInto(L: Layout, dv: DataView, base: number, args: any[], name = "pack") {
  if (args.length !== L.nargs) raise(StructError, `${name} expected ${L.nargs} items for packing (got ${args.length})`);
  // (the region zeroed first, as s_pack_internal's memset: pad bytes, and the fields after one that fails, are zero)
  for (let j = 0; j < L.size; j++) dv.setUint8(base + j, 0);
  L.items.forEach((it, k) => {
    const v = args[k];
    const o = base + it.offset;
    const code = it.code;
    switch (code) {
      case "s":
      case "p": {
        if (!(v instanceof PyBytes)) raise(StructError, `argument for '${code}' must be a bytes object`);
        let n = Math.min(v.n, code === "p" ? Math.max(it.count - 1, 0) : it.count);
        if (code === "p" && it.count > 0) {
          dv.setUint8(o, Math.min(n, 255));
          for (let j = 0; j < n; j++) dv.setUint8(o + 1 + j, v.a[j]);
        } else for (let j = 0; j < n; j++) dv.setUint8(o + j, v.a[j]);
        break;
      }
      case "c":
        if (!(v instanceof PyBytes) || v.n !== 1) raise(StructError, "char format requires a bytes object of length 1");
        dv.setUint8(o, v.a[0]);
        break;
      case "?":
        dv.setUint8(o, O.truth(v) ? 1 : 0);
        break;
      case "e":
      case "f":
      case "d": {
        const value = floatArg(v);
        const x = O.fv(value)!;
        const bits = O.floatNanBits(value);
        if (bits !== undefined) {
          if (code === "d") dv.setBigUint64(o, bits, L.little);
          else if (code === "f") {
            // (as CPython 3.14's PyFloat_Pack4: the C cast keeps the top of the payload and quiets
            // it; a signaling NaN is signaling again when some payload is left)
            const sign = (bits >> 32n) & 0x80000000n;
            const payload = (bits >> 29n) & 0x3fffffn;
            const quiet = (bits >> 51n) & 1n || payload === 0n ? 0x400000n : 0n;
            dv.setUint32(o, Number(sign | 0x7f800000n | quiet | payload), L.little);
          } else {
            // (as its PyFloat_Pack2: the quiet bit and the top of the payload, a quiet NaN when
            // none of them is left)
            const sign = (bits >> 48n) & 0x8000n;
            const payload = (bits >> 42n) & 0x3ffn;
            dv.setUint16(o, Number(sign | 0x7c00n | (payload || 0x200n)), L.little);
          }
        } else if (code === "d") dv.setFloat64(o, x, L.little);
        else if (code === "f") {
          // (as PyFloat_Pack4: a finite double whose float32 rounding is infinite)
          if (Number.isFinite(x) && !Number.isFinite(Math.fround(x))) raise(T.OverflowError, "float too large to pack with f format");
          dv.setFloat32(o, x, L.little);
        } else dv.setUint16(o, toHalf(x), L.little);
        break;
      }
      default: {
        let n = intArg(v, code);
        const sz = it.size;
        const r = RANGE[code] ?? (code === "l" ? (sz === 8 ? RANGE.q : RANGE.i) : code === "L" ? (sz === 8 ? RANGE.Q : RANGE.I) : RANGE.q);
        if (n < r[0] || n > r[1]) {
          const signed = r[0] < 0n;
          raise(StructError, signed ? `'${code}' format requires ${r[0]} <= number <= ${r[1]}` : `'${code}' format requires 0 <= number <= ${r[1]}`);
        }
        if (n < 0n) n += 1n << BigInt(8 * sz);
        for (let j = 0; j < sz; j++) {
          dv.setUint8(o + (L.little ? j : sz - 1 - j), Number(n & 255n));
          n >>= 8n;
        }
      }
    }
  });
}

function unpackFrom(L: Layout, a: Uint8Array, base: number): any[] {
  const dv = new DataView(a.buffer, a.byteOffset, a.byteLength);
  return L.items.map((it) => {
    const o = base + it.offset;
    switch (it.code) {
      case "s":
        return new PyBytes(a.slice(o, o + it.count));
      case "p": {
        const n = Math.min(a[o], Math.max(it.count - 1, 0));
        return new PyBytes(a.slice(o + 1, o + 1 + n));
      }
      case "c":
        return new PyBytes(a.slice(o, o + 1));
      case "?":
        return a[o] !== 0;
      case "d":
        return O.floatFromBits(dv.getBigUint64(o, L.little));
      case "f": {
        // (a NaN's sign, signaling bit and payload widened bit for bit, as CPython 3.14's
        // PyFloat_Unpack4; a JS number would quiet it. Native '@f' is its nu_float, a C cast
        // to double: the payload kept, quieted)
        const u = dv.getUint32(o, L.little);
        if ((u & 0x7f800000) === 0x7f800000 && u & 0x7fffff) {
          const quiet = L.native ? 0x0008000000000000n : 0n;
          return O.floatFromBits((BigInt(u >>> 31) << 63n) | 0x7ff0000000000000n | quiet | (BigInt(u & 0x7fffff) << 29n));
        }
        return O.mkfloat(dv.getFloat32(o, L.little));
      }
      case "e": {
        // (likewise as its PyFloat_Unpack2)
        const u = dv.getUint16(o, L.little);
        if ((u & 0x7c00) === 0x7c00 && u & 0x3ff) {
          return O.floatFromBits((BigInt(u >>> 15) << 63n) | 0x7ff0000000000000n | (BigInt(u & 0x3ff) << 42n));
        }
        return O.mkfloat(fromHalf(u));
      }
      default: {
        const sz = it.size;
        let n = 0n;
        for (let j = 0; j < sz; j++) n = (n << 8n) | BigInt(a[o + (L.little ? sz - 1 - j : j)]);
        const r = RANGE[it.code] ?? (it.code === "l" ? (sz === 8 ? RANGE.q : RANGE.i) : sz === 8 ? RANGE.Q : RANGE.I);
        if (r[0] < 0n && n > r[1]) n -= 1n << BigInt(8 * sz);
        return O.normBig(n);
      }
    }
  });
}

// (as CPython's PyFloat_Pack2: rounded once from the double, to nearest with ties to even, an overflow before or
// after the rounding an OverflowError; a NaN without its own bits (a FloatBox's, packed above) the quiet one)
export function toHalf(x: number): number {
  // (the sign bit read from the double itself: a NaN's too, an arithmetic one such as inf - inf negative here, as
  // PyFloat_Pack2 copies it; written with setFloat64, never through an array literal, whose double elements V8 may
  // store as the canonical NaN once the code is optimized)
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, x, true);
  const signBit = dv.getUint32(4, true) >>> 31;
  const sign = signBit ? 0x8000 : 0;
  if (Number.isNaN(x)) return 0x7e00 | sign;
  const ax = Math.abs(x);
  if (ax === Infinity) return sign | 0x7c00;
  if (ax === 0) return sign;
  // (x = f * 2**e, 1 <= f < 2; a double below 2**-1022 is far below binary16's half-ulp, zero)
  dv.setFloat64(0, ax, true);
  const hi = dv.getUint32(4, true);
  let e = ((hi >>> 20) & 0x7ff) - 1023;
  if (e < -1022) return sign;
  let f = ax / 2 ** e;
  if (e >= 16) raise(T.OverflowError, "float too large to pack with e format");
  if (e < -25) {
    f = 0;
    e = 0;
  } else if (e < -14) {
    f = f * 2 ** (14 + e);
    e = 0;
  } else {
    e += 15;
    f -= 1;
  }
  f *= 1024;
  let bits = Math.trunc(f);
  const rest = f - bits;
  if (rest > 0.5 || (rest === 0.5 && bits % 2 === 1)) {
    bits++;
    if (bits === 1024) {
      bits = 0;
      if (++e === 31) raise(T.OverflowError, "float too large to pack with e format");
    }
  }
  return sign | (e << 10) | bits;
}
export function fromHalf(h: number): number {
  const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x3ff;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

// (its bytes as they lie, never a copy: a strided memoryview is refused, and a class's own __buffer__ asked, as CPython's
// y* argument)
function buffer(b: any): Uint8Array {
  const c = b?.constructor;
  if (c === PyBytes || c === PyByteArray) return b.a.subarray(0, b.n);
  const r = O.bytesHooks.take(b);
  if (r !== undefined) {
    r[1]();
    return r[0];
  }
  raise(T.TypeError, `a bytes-like object is required, not '${typeName(b)}'`);
}

function pack(fmt: any, ...args: any[]): PyBytes {
  return packArgs(fmt, args);
}
function packArgs(fmt: any, args: any[]): PyBytes {
  const L = layout(fmt);
  const a = new Uint8Array(L.size);
  packInto(L, new DataView(a.buffer), 0, args);
  return new PyBytes(a);
}
function unpack(fmt: any, b: any): any {
  const L = layout(fmt);
  const a = buffer(b);
  if (a.length !== L.size) raise(StructError, `unpack requires a buffer of ${L.size} bytes`);
  return tuple(unpackFrom(L, a, 0));
}
function unpackFromImpl(fmt: any, b: any, offset: any = 0): any {
  // (required arguments first, before any decoding: CORR-D6E-1)
  if (fmt === undefined) raise(T.TypeError, "unpack_from() missing required argument 'format' (pos 1)");
  if (b === undefined) raise(T.TypeError, "unpack_from() missing required argument 'buffer' (pos 2)");
  const L = layout(fmt);
  const a = buffer(b);
  let off = offsetArg(offset, false);
  if (off < 0) off += a.length;
  if (off < 0 || a.length - off < L.size) raise(StructError, `unpack_from requires a buffer of at least ${L.size + off} bytes for unpacking ${L.size} bytes at offset ${off} (actual buffer size is ${a.length})`);
  return tuple(unpackFrom(L, a, off));
}
function packIntoImpl(fmt: any, b: any, offset: any, ...args: any[]): any {
  return packIntoArgs(fmt, b, offset, args);
}
function packIntoArgs(fmt: any, b: any, offset: any, args: any[]): any {
  const L = layout(fmt);
  if (!(b instanceof PyByteArray)) raise(T.TypeError, `argument must be read-write bytes-like object, not ${typeName(b)}`);
  if (args.length !== L.nargs) raise(StructError, `pack_into expected ${L.nargs} items for packing (got ${args.length})`);
  // (the index taken once; the message's numbers exact from it: an offset past 2**53 isn't a double's)
  const exact = offsetIndex(offset, true);
  let off = Number(exact);
  if (off < 0) off += b.n;
  if (off < 0 || b.n - off < L.size) raise(StructError, `pack_into requires a buffer of at least ${BigInt(L.size) + (exact < 0n ? exact + BigInt(b.n) : exact)} bytes for packing ${L.size} bytes at offset ${exact < 0n ? exact + BigInt(b.n) : exact} (actual buffer size is ${b.n})`);
  packInto(L, new DataView(b.a.buffer, b.a.byteOffset, b.a.byteLength), off, args, "pack_into");
  return null;
}
// (each item read when it is asked for, from what the buffer holds by then; the buffer let go of at the end. That of a
// bytearray or array is held as a memoryview holds it, which doesn't pin its size: design/python-deviations.md)
class UnpackIter {
  at = 0;
  constructor(readonly L: Layout, readonly size: number, public bytes: (() => Uint8Array) | null, readonly release: () => void) {}
  $next(): any {
    if (this.bytes === null) return DONE;
    if (this.at + this.L.size > this.size) {
      this.bytes = null;
      this.release();
      return DONE;
    }
    const r = tuple(unpackFrom(this.L, this.bytes(), this.at));
    this.at += this.L.size;
    return r;
  }
}
const unpackIterator = Ty.iteratorType("unpack_iterator", UnpackIter);
unpackIterator.$dict.set("__module__", "_struct");
Ty.method(unpackIterator, "__length_hint__", (r: UnpackIter) => r.bytes === null ? 0 : (r.size - r.at) / r.L.size);

function iterUnpack(fmt: any, b: any): any {
  const L = layout(fmt);
  if (L.size === 0) raise(StructError, "cannot iteratively unpack with a struct of length 0");
  const [a, release] = O.bytesHooks.take(b) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(b)}'`);
  const own = Ty.pyExporter(b);
  if (!own) release();
  if (a.length % L.size !== 0) {
    if (own) release();
    raise(StructError, `iterative unpacking requires a buffer of a multiple of ${L.size} bytes`);
  }
  if (own || (b instanceof PyBytes && !(b instanceof PyByteArray))) return new UnpackIter(L, a.length, () => a, own ? release : () => {});
  const view = callObj(T.memoryview, [b]);
  return new UnpackIter(L, a.length, () => O.bufferViewOf(view)!, () => {});
}

newBuiltinModule("struct", (m) => {
  StructError = objectType("error", [T.Exception], new Map(), "struct");
  m.error = StructError;
  // (each with its argument count checked: struct.unpack_from(fmt, b, 0, 1)
  // was taken as unpack_from(fmt, b, 0))
  const fn = (name: string, f: any) => {
    f = checkArity(f, name, false);
    f.__name__ = name;
    m[name] = f;
  };
  fn("calcsize", (fmt: any) => layout(fmt).size);
  // (struct.pack(fmt, *xs) of any length: BIG_CALL)
  fn("pack", positionalArray(pack, (a) => packArgs(a[0], a.slice(1))));
  fn("unpack", unpack);
  fn("unpack_from", unpackFromImpl);
  // (keywords bound by CPython's signature, unpack_from(format, /, buffer,
  // offset=0): counts, duplicates and unknown names checked, CORR-A78-1)
  m.unpack_from.$sig = { args: ["format", "buffer", "offset"], posonly: 1, vararg: null, kwonly: [], kwarg: null };
  fn("pack_into", positionalArray(packIntoImpl, (a) => packIntoArgs(a[0], a[1], a[2], a.slice(3))));
  fn("iter_unpack", iterUnpack);
  const Struct = objectType("Struct", [T.object], new Map(), "struct");
  Ty.method(Struct, "__init__", (self: any, fmt: any) => {
    layout(fmt, true);
    self.format = fmt instanceof PyBytes ? Ty.decode(fmt, "latin1") : unbox(fmt);
    self.size = layout(self.format, true).size;
    return null;
  });
  positionalArray(Ty.method(Struct, "pack", (self: any, ...a: any[]) => packArgs(self.format, a)), (a) => packArgs(a[0].format, a.slice(1)));
  Ty.method(Struct, "unpack", (self: any, b: any) => unpack(self.format, b));
  Ty.method(Struct, "unpack_from", (self: any, b: any, off: any = 0) => unpackFromImpl(self.format, b, off));
  positionalArray(Ty.method(Struct, "pack_into", (self: any, b: any, off: any, ...a: any[]) => packIntoArgs(self.format, b, off, a)), (a) => packIntoArgs(a[0].format, a[1], a[2], a.slice(3)));
  Ty.method(Struct, "iter_unpack", (self: any, b: any) => iterUnpack(self.format, b));
  m.Struct = Struct;
  void isinstance;
  void callObj;
});

// A float field's argument as CPython's PyFloat_AsDouble reads it (a float, a subclass's by its value; else its
// type's __float__, an int subclass's own too, its result checked; else __index__), a NaN's bits kept; any Python
// error from it struct.error's "required argument is not a float", as np_double and bp_double replace it
function floatArg(v: any): any {
  let value: any;
  try {
    value = Ty.asDoubleBits(v);
  } catch (e) {
    // (every Python error replaced, SystemExit and GeneratorExit too, as PyErr_SetString replaces it; a
    // KeyboardInterrupt, which Stop raises, and a runtime fault or limit go on)
    if (e === null || typeof e !== "object" || !isinstance(e, T.BaseException) || isinstance(e, T.KeyboardInterrupt)) throw e;
    value = undefined;
  }
  if (value === undefined) raise(StructError, "required argument is not a float");
  return value;
}
// An offset as an index (its __index__; a float a TypeError): pack_into's as PyNumber_AsSsize_t(x, IndexError) reads
// it, unpack_from's as its Py_ssize_t converter (an OverflowError); a JS number either way, bounds checked by the
// caller (an offset past 2**53 is far beyond any buffer)
function offsetArg(x: any, index: boolean): number {
  return Number(offsetIndex(x, index));
}
// (the offset's index, taken once (its __index__ called once, as CPython's), exact: a bigint past 2**53)
function offsetIndex(x: any, index: boolean): bigint {
  const k = O.index(x);
  if (typeof k === "bigint" && (k > 9223372036854775807n || k < -9223372036854775808n)) {
    if (index) raise(T.IndexError, `cannot fit '${typeName(x)}' into an index-sized integer`);
    raise(T.OverflowError, "Python int too large to convert to C ssize_t");
  }
  return BigInt(k);
}
