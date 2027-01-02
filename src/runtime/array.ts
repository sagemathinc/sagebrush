// array.array with typed storage: each typecode keeps its items in the
// matching JS typed array (64-bit codes in BigInt64Array/BigUint64Array), so
// values are exact and the bytes are available for the buffer protocol.

import { T, DONE, PyBytes, PyByteArray, NotImplemented, raise, typeName, tuple, typeOf, table, builtin, hooks, callObj, getattr, hasInstanceDict, isType } from "./object";
import * as O from "./ops";
import * as AC from "./argconv";
import { admitHeap } from "./heap";
import { repr } from "./format";
import * as Ty from "./types";
import { newBuiltinModule } from "./modules";

type TA = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | BigInt64Array | BigUint64Array | Float32Array | Float64Array;
const CTORS: Record<string, any> = table({
  b: Int8Array, B: Uint8Array, u: Uint32Array, h: Int16Array, H: Uint16Array, i: Int32Array, I: Uint32Array,
  l: BigInt64Array, L: BigUint64Array, q: BigInt64Array, Q: BigUint64Array, f: Float32Array, d: Float64Array,
});
const RANGES: Record<string, [bigint, bigint]> = table({
  b: [-128n, 127n], B: [0n, 255n], h: [-32768n, 32767n], H: [0n, 65535n], i: [-2147483648n, 2147483647n], I: [0n, 4294967295n],
  l: [-(2n ** 63n), 2n ** 63n - 1n], L: [0n, 2n ** 64n - 1n], q: [-(2n ** 63n), 2n ** 63n - 1n], Q: [0n, 2n ** 64n - 1n],
});
export const SIZES: Record<string, number> = table({ b: 1, B: 1, u: 4, h: 2, H: 2, i: 4, I: 4, l: 8, L: 8, q: 8, Q: 8, f: 4, d: 8 });
const BIG = new Set(["l", "L", "q", "Q"]);

// (CPython's words for a number x that typecode tc can't hold: it converts x first to the C type of the table's first
// row that x doesn't fit, a signed char by way of a short, an unsigned short by way of an int, each of them by way of a
// long, and that type is named)
const LONG = 2n ** 63n;
const STEPS: Record<string, [bigint, bigint, string][]> = table({
  b: [[-32768n, 32767n, "signed short integer"], [-128n, 127n, "signed char"]],
  B: [[0n, 255n, "unsigned byte integer"]],
  h: [[-32768n, 32767n, "signed short integer"]],
  H: [[-2147483648n, 2147483647n, "signed integer"], [0n, 65535n, "unsigned short"]],
  i: [[-2147483648n, 2147483647n, "signed integer"]],
  I: [[0n, 4294967295n, "unsigned int"]],
  l: [],
});
function outOfRange(tc: string, x: bigint): string {
  if (tc === "q" || (tc === "Q" && x > 0n)) return "int too big to convert";
  if (tc === "Q") return "can't convert negative int to unsigned";
  if (tc === "I" || tc === "L") {
    if (x < 0n) return "can't convert negative value to unsigned int";
    if (x >= 2n * LONG) return "Python int too large to convert to C unsigned long";
  } else if (x < -LONG || x >= LONG) return "Python int too large to convert to C long";
  const [lo, , what] = STEPS[tc].find(([l, h]) => x < l || x > h)!;
  return `${what} is ${x < lo ? "less than minimum" : "greater than maximum"}`;
}

export class PyArray {
  a: TA;
  n = 0;
  // (the buffers of it held now: while there is one it is not re-sized)
  $exports = 0;
  constructor(public tc: string, cap = 0) {
    this.a = new CTORS[tc](Math.max(cap, 4));
  }
  get isFloat() {
    return this.tc === "d" || this.tc === "f";
  }
  get itemsize() {
    return SIZES[this.tc];
  }
  // Python value -> stored value, with CPython's type and range checks.
  conv(v: any): any {
    if (this.tc === "d" || this.tc === "f") {
      const x = O.fv(v) ?? Ty.floatCallSafe(v);
      if (x === undefined) raise(T.TypeError, `must be real number, not ${typeName(v)}`);
      return x;
    }
    if (this.tc === "u") {
      if (typeof v !== "string" || [...v].length !== 1) raise(T.TypeError, `array item must be a unicode character, not ${typeName(v)}`);
      return v.codePointAt(0)!;
    }
    let x: bigint;
    if (typeof v === "boolean") x = BigInt(+v);
    else if (O.isPyInt(v)) x = BigInt(v);
    else {
      if (Ty.lookupDunder(v, "__index__") === undefined) raise(T.TypeError, `'${typeName(v)}' object cannot be interpreted as an integer`);
      x = BigInt(O.index(v));
    }
    const [lo, hi] = RANGES[this.tc];
    if (x < lo || x > hi) raise(T.OverflowError, outOfRange(this.tc, x));
    return BIG.has(this.tc) ? x : Number(x);
  }
  get(i: number): any {
    const x = this.a[i];
    if (typeof x === "bigint") return O.normBig(x);
    if (this.tc === "d" || this.tc === "f") return O.mkfloat(x);
    if (this.tc === "u") return String.fromCodePoint(x);
    return x;
  }
  resizable() {
    if (this.$exports > 0) raise(T.BufferError, "cannot resize an array that is exporting buffers");
  }
  reserve(n: number) {
    if (n !== this.n) this.resizable();
    if (n > this.a.length) {
      const b = new CTORS[this.tc](Math.max(n, this.a.length * 2));
      b.set(this.a.subarray(0, this.n) as any);
      this.a = b;
    }
  }
  push(x: any) {
    this.reserve(this.n + 1);
    this.a[this.n++] = x;
  }
  // (v put before item i, at the end when i is n, as CPython's ins1: converted once to be checked, then, the items
  // moved, converted again to be stored, so a Python class's __index__ or __float__ runs twice)
  insert(i: number, v: any) {
    const n = this.n;
    let x = this.conv(v);
    this.reserve(n + 1);
    this.n = n + 1;
    let j = i < 0 ? Math.max(0, i + n) : Math.min(i, n);
    if (j !== n) this.a.copyWithin(j + 1, j, n);
    if (typeof v === "object") x = this.conv(v);
    if (j >= this.n) raise(T.IndexError, "array assignment index out of range");
    this.a[j] = x;
  }
  items(): any[] {
    const out = new Array(this.n);
    for (let i = 0; i < this.n; i++) out[i] = this.get(i);
    return out;
  }
  // The items' bytes (native little-endian), a live view.
  bytes(): Uint8Array {
    return new Uint8Array(this.a.buffer, this.a.byteOffset, this.n * this.itemsize);
  }
  frombytes(b: Uint8Array) {
    const sz = this.itemsize;
    if (b.length % sz !== 0) raise(T.ValueError, "bytes length not a multiple of item size");
    const k = b.length / sz;
    this.reserve(this.n + k);
    new Uint8Array(this.a.buffer, this.a.byteOffset + this.n * sz, b.length).set(b);
    this.n += k;
  }
}

// (frombytes' argument: its bytes as they lie, a class's own __buffer__ asked, a strided memoryview refused)
function addBytes(r: PyArray, b: any): void {
  if (b instanceof PyBytes && !Ty.pyExporter(b)) return r.frombytes(b.a.subarray(0, b.n));
  const [data, release] = O.bytesHooks.take(b) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(b)}'`);
  try {
    // (an array's own bytes: they may move as it grows)
    r.frombytes(b === r ? data.slice() : data);
  } finally {
    release();
  }
}
// (each item read when it is asked for, up to the array's length by then; at its end for good, as CPython's)
class ArrayIter {
  i = 0;
  constructor(public r: PyArray | null) {}
  $next(): any {
    if (this.r !== null) {
      if (this.i < this.r.n) return this.r.get(this.i++);
      this.r = null;
    }
    return DONE;
  }
}
// (its module in the dict: the type itself stays immutable, as builtin types are)
Ty.iteratorType("arrayiterator", ArrayIter).$dict.set("__module__", "array");

// (the index converted, a user __index__ that may re-size the array, then checked against its length now)
function arrayIndex(o: PyArray, k: any, what: string): number {
  if (!O.isPyInt(k) && Ty.lookupDunder(k, "__index__") === undefined) raise(T.TypeError, "array indices must be integers");
  return O.seqIndexIn(O.seqIndexRaw(k, what), o.n, what);
}
export function arrayGetitem(o: PyArray, k: any): any {
  if (typeof k === "number" && k >= 0 && k < o.n && Number.isInteger(k)) return o.get(k);
  if (k instanceof O.PySlice) {
    const [start, step, n] = O.sliceIndices(k, () => o.n);
    const r = new (Object.getPrototypeOf(o).constructor === PyArray ? PyArray : PyArray)(o.tc, n);
    // (a contiguous slice copies the stored bytes, as CPython's memcpy, so a
    // float array's signaling NaNs stay signaling)
    if (step === 1) r.a.set(o.a.subarray(start, start + n) as any);
    else for (let i = 0, j = start; i < n; i++, j += step) r.a[i] = o.a[j];
    r.n = n;
    return r;
  }
  return o.get(arrayIndex(o, k, "array"));
}

export function arraySetitem(o: PyArray, k: any, v: any): void {
  if (typeof k === "number" && k >= 0 && k < o.n && Number.isInteger(k)) {
    const x = o.conv(v);
    if (k >= o.n) raise(T.IndexError, "array assignment index out of range");
    o.a[k] = x;
    return;
  }
  if (k instanceof O.PySlice) {
    // (the slice first; read again, as CPython's, when the array is given to itself)
    let at = O.sliceIndices(k, () => o.n);
    if (!(v instanceof PyArray) || v.tc !== o.tc) raise(T.TypeError, `can only assign array (not "${typeName(v)}") to array slice`);
    const src = v.a.slice(0, v.n);
    if (v === o) at = O.sliceIndices(k, () => o.n);
    const [start, step, n] = at;
    // (an empty array into an extended slice deletes it, as CPython's array_ass_subscr)
    if (step !== 1 && src.length === 0) return deleteExtended(o, start, step, n);
    if (step === 1) {
      const tail = o.a.slice(start + n, o.n);
      o.reserve(start + src.length + tail.length);
      o.a.set(src as any, start);
      o.a.set(tail as any, start + src.length);
      o.n = start + src.length + tail.length;
      return;
    }
    if (src.length !== n) raise(T.ValueError, `attempt to assign array of size ${src.length} to extended slice of size ${n}`);
    for (let i = 0, j = start; i < n; i++, j += step) o.a[j] = src[i];
    return;
  }
  // (o.a read last: either conversion may re-size the array, which may move it)
  const j = arrayIndex(o, k, "array assignment"), x = o.conv(v);
  if (j >= o.n) raise(T.IndexError, "array assignment index out of range");
  o.a[j] = x;
}

// (an extended slice's n elements deleted: each kept element moved down in order, as stored; i is deleted when
// (i - start) / step is an integer q in [0, n), either sign of step)
function deleteExtended(o: PyArray, start: number, step: number, n: number): void {
  if (n === 0) return;
  o.resizable();
  const a0 = Math.min(start, start + (n - 1) * step), st = Math.abs(step);
  let w = a0;
  for (let i = a0; i < o.n; i++) {
    if ((i - a0) % st === 0 && (i - a0) / st < n) continue;
    o.a.copyWithin(w, i, i + 1);
    w++;
  }
  o.n = w;
}
export function arrayDelitem(o: PyArray, k: any): void {
  if (k instanceof O.PySlice) {
    // (the slice converted before the array's length and contents are read, as CPython's array_ass_subscr: an
    // __index__ that writes to the array is seen; the kept elements moved as stored, so a float's NaN bits stay)
    const [start, step, n] = O.sliceIndices(k, () => o.n);
    if (n === 0) return;
    o.resizable();
    if (step === 1) {
      o.a.copyWithin(start, start + n, o.n);
      o.n -= n;
      return;
    }
    return deleteExtended(o, start, step, n);
  }
  const j = arrayIndex(o, k, "array assignment");
  o.resizable();
  o.a.copyWithin(j, j + 1, o.n);
  o.n--;
}

// (CPython 3.13's 'w' typecode, a UCS-4 str array, is a capability gap:
// refused by name rather than as a bad typecode)
const wideUnavailable = (): never => raise(T.NotImplementedError, 'array typecode "w" is unavailable');

newBuiltinModule("array", (m) => {
  const make = (tc: any, init: any = undefined) => {
    if (typeof tc !== "string" || tc.length !== 1) raise(T.TypeError, `array() argument 1 must be a unicode character, not ${typeof tc === "string" ? "a string of length " + tc.length : typeName(tc)}`);
    if (tc === "w") wideUnavailable();
    if (!(tc in SIZES)) raise(T.ValueError, "bad typecode (must be b, B, u, h, H, i, I, l, L, q, Q, f or d)");
    const r = new PyArray(tc);
    if (init !== undefined) {
      if (init instanceof PyArray) {
        if (tc === "u" && init.tc !== "u") raise(T.TypeError, `cannot use a unicode array to initialize an array with typecode '${tc}'`);
        for (let i = 0; i < init.n; i++) r.push(r.conv(init.get(i)));
      } else if (typeof init === "string") {
        if (tc !== "u") raise(T.TypeError, `cannot use a str to initialize an array with typecode '${tc}'`);
        for (const ch of init) r.push(ch.codePointAt(0)!);
      } else if (init instanceof PyBytes) addBytes(r, init);
      else if (Array.isArray(init)) O.forEach(init, (v) => r.push(r.conv(v)));
      else O.forEach(init, (v) => r.insert(r.n, v));
    }
    return r;
  };
  const A = Ty.builtinTypeFor("array", PyArray, "array", make);
  // (array's __add__ message, ops.ts; a sequence to a match statement, Py_TPFLAGS_SEQUENCE: object.ts's finishType)
  (T as any).$arrayType = A;
  (A as any).$collFlag = "seq";
  Ty.subclassable(A, PyArray, ["a", "n", "tc"]);
  const M = (name: string, f: any) => Ty.method(A, name, f);
  const items = (o: any): any[] | undefined => (o instanceof PyArray ? o.items() : undefined);
  Ty.getset(A, "typecode", (r) => r.tc);
  Ty.getset(A, "itemsize", (r) => SIZES[r.tc]);
  M("__len__", (r: PyArray) => r.n);
  M("__getitem__", (r: PyArray, k: any) => arrayGetitem(r, k));
  M("__setitem__", (r: PyArray, k: any, v: any) => (arraySetitem(r, k, v), null));
  M("__delitem__", (r: PyArray, k: any) => (arrayDelitem(r, k), null));
  M("__iter__", (r: PyArray) => new ArrayIter(r));
  // (an array's items are made fresh at each read, as CPython's getarrayitem: compared by value alone, never by
  // identity, so a NaN is never equal, even to itself)
  const same = (x: any, v: any) => O.truth(O.eq(x, v));
  M("__contains__", (r: PyArray, v: any) => r.items().some((x) => same(x, v)));
  for (const op of ["__eq__", "__ne__", "__lt__", "__le__", "__gt__", "__ge__"]) {
    M(op, (r: PyArray, o: any) => {
      const b = items(o);
      return b === undefined ? NotImplemented : O.seqCmp(r.items(), b, op, false);
    });
  }
  A.$dict.set("__hash__", null);
  M("__add__", (r: PyArray, o: any) => {
    if (!(o instanceof PyArray)) return NotImplemented;
    if (o.tc !== r.tc) raise(T.TypeError, "bad argument type for built-in operation");
    const out = new PyArray(r.tc, r.n + o.n);
    out.a.set(r.a.subarray(0, r.n) as any);
    out.a.set(o.a.subarray(0, o.n) as any, r.n);
    out.n = r.n + o.n;
    return out;
  });
  M("__iadd__", (r: PyArray, o: any) => {
    if (!(o instanceof PyArray)) raise(T.TypeError, `can only extend array with array (not "${typeName(o)}")`);
    if (o.tc !== r.tc) raise(T.TypeError, "can only extend with array of same kind");
    const src = o.a.slice(0, o.n);
    r.reserve(r.n + src.length);
    r.a.set(src as any, r.n);
    r.n += src.length;
    return r;
  });
  const repeat = (r: PyArray, k: any): PyArray => {
    const count = O.ssizeCount(k);
    if (r.n === 0 || count === 0) return new PyArray(r.tc);
    const times = Number(count), size = r.n * times;
    admitHeap(size * r.itemsize, "array repetition");
    const out = new PyArray(r.tc, size);
    const src = r.a.subarray(0, r.n);
    for (let t = 0; t < times; t++) {
      if ((t & 1023) === 0) O.pollInterrupt();
      out.a.set(src as any, t * r.n);
    }
    out.n = size;
    return out;
  };
  M("__mul__", repeat);
  M("__rmul__", repeat);
  M("__imul__", (r: PyArray, k: any) => {
    const x = repeat(r, k);
    if (x.n !== r.n) r.resizable();
    r.a = x.a;
    r.n = x.n;
    return r;
  });
  M("__repr__", (r: PyArray) => {
    const name = typeOf(r) === A ? "array" : typeOf(r).$name;
    return r.n === 0 ? `${name}('${r.tc}')` : `${name}('${r.tc}', ${r.tc === "u" ? repr(r.items().join("")) : repr(r.items())})`;
  });
  M("append", (r: PyArray, v: any) => (r.insert(r.n, v), null));
  M("extend", (r: PyArray, it: any) => {
    // (another array's stored bytes at once, as CPython's memcpy: a.extend(a) adds what a held before)
    if (it instanceof PyArray) {
      if (it.tc !== r.tc) raise(T.TypeError, "can only extend with array of same kind");
      r.frombytes(it.bytes().slice());
      return null;
    }
    O.forEach(it, (v) => r.insert(r.n, v));
    return null;
  });
  M("fromlist", (r: PyArray, l: any) => {
    if (!Array.isArray(l) || (l as any).$t) raise(T.TypeError, "arg must be list");
    const vals = l.map((v: any) => r.conv(v));
    for (const v of vals) r.push(v);
    return null;
  });
  M("frombytes", (r: PyArray, b: any) => (addBytes(r, b), null));
  M("tobytes", (r: PyArray) => new PyBytes(r.bytes().slice()));
  M("fromunicode", (r: PyArray, s: string) => {
    if (r.tc !== "u") raise(T.ValueError, "fromunicode() may only be called on unicode type arrays");
    for (const ch of s) r.push(ch.codePointAt(0)!);
    return null;
  });
  M("tounicode", (r: PyArray) => {
    if (r.tc !== "u") raise(T.ValueError, "tounicode() may only be called on unicode type arrays");
    return r.items().join("");
  });
  M("insert", (r: PyArray, i: any, v: any) => {
    r.insert(Number(AC.ssizeArg(i)), v);
    return null;
  });
  M("pop", (r: PyArray, i: any = -1) => {
    i = AC.ssizeArg(i);
    if (r.n === 0) raise(T.IndexError, "pop from empty array");
    const j = O.seqIndex(i, r.n, "pop");
    const v = r.get(j);
    r.resizable();
    r.a.copyWithin(j, j + 1, r.n);
    r.n--;
    return v;
  });
  M("remove", (r: PyArray, v: any) => {
    const i = r.items().findIndex((x) => same(x, v));
    if (i < 0) raise(T.ValueError, "array.remove(x): x not in array");
    r.resizable();
    r.a.copyWithin(i, i + 1, r.n);
    r.n--;
    return null;
  });
  M("tolist", (r: PyArray) => r.items());
  M("count", (r: PyArray, v: any) => r.items().filter((x) => same(x, v)).length);
  M("index", (r: PyArray, v: any) => {
    const i = r.items().findIndex((x) => same(x, v));
    if (i < 0) raise(T.ValueError, "array.index(x): x not in array");
    return i;
  });
  M("reverse", (r: PyArray) => (r.a.subarray(0, r.n).reverse(), null));
  M("byteswap", (r: PyArray) => {
    const sz = r.itemsize, b = r.bytes();
    for (let i = 0; i < b.length; i += sz) b.subarray(i, i + sz).reverse();
    return null;
  });
  M("buffer_info", (r: PyArray) => tuple([O.id(r), r.n]));
  M("__copy__", (r: PyArray) => arrayGetitem(r, new O.PySlice(null, null, null)));
  M("__deepcopy__", (r: PyArray, _memo: any) => arrayGetitem(r, new O.PySlice(null, null, null)));
  // CPython's machine format codes. Typed array storage is little endian.
  const nativeFormat: Record<string, number> = table({ B: 0, b: 1, H: 2, h: 4, I: 6, i: 8, L: 10, Q: 10, l: 12, q: 12, f: 14, d: 16, u: 20 });
  const formatTypes = ["B", "b", "H", "H", "h", "h", "I", "I", "i", "i", "Q", "Q", "q", "q", "f", "f", "d", "d"];
  const allocate = (cls: any, tc: string, data: any): PyArray => callObj(getattr(A, "__new__"), [cls, tc, data]);
  const reconstruct = builtin((cls: any, tc: any, format: any, data: any) => {
    if (!isType(cls) || !cls.$mro.includes(A)) raise(T.TypeError, "expected an array type");
    if (tc === "w") wideUnavailable();
    if (typeof tc !== "string" || !(tc in nativeFormat)) raise(T.ValueError, "invalid array typecode");
    const code = Number(O.index(format));
    if (code < 0 || code > 21) raise(T.ValueError, "invalid array machine format code");
    if (!(data instanceof PyBytes) || data instanceof PyByteArray) raise(T.TypeError, "expected bytes");
    if (nativeFormat[tc] === code) return allocate(cls, tc, data);
    if (code >= 18) {
      const width = code < 20 ? 16 : 32;
      if (data.n % (width / 8)) raise(T.ValueError, "bytes length is not a multiple of item size");
      const text = callObj(getattr(data, "decode"), [`utf-${width}-${code % 2 ? "be" : "le"}`]);
      return allocate(cls, tc, text);
    }
    const result = allocate(cls, formatTypes[code], data);
    if (code >= 2 && code % 2) callObj(getattr(A, "byteswap"), [result]);
    return code < 14 || result.tc === tc ? result : allocate(cls, tc, result.items());
  }, "_array_reconstructor");
  reconstruct.__module__ = "array";
  M("__reduce_ex__", (r: PyArray, proto: any) => {
    if (!typeOf(proto).$mro.includes(T.int)) raise(T.TypeError, "__reduce_ex__ argument should be an integer");
    // (the protocol is a C long there, as CPython's PyLong_AsLong)
    const p = O.index(proto);
    if (p < -(2n ** 63n) || p >= 2n ** 63n) raise(T.OverflowError, "Python int too large to convert to C long");
    const cls = typeOf(r), state = hasInstanceDict(r) ? getattr(r, "__dict__") : null;
    if (p < 3) return tuple([cls, tuple([r.tc, r.items()]), state]);
    return tuple([m._array_reconstructor, tuple([cls, r.tc, nativeFormat[r.tc], new PyBytes(r.bytes().slice())]), state]);
  });
  m.array = A;
  m.ArrayType = A;
  m._array_reconstructor = reconstruct;
  // (registered as a MutableSequence, as CPython's array module registers itself at its exec; a Buffer by
  // Buffer's hook, _collections_abc)
  const abc = hooks.importModule("_collections_abc");
  callObj(getattr(getattr(abc, "MutableSequence"), "register"), [A]);
  m.typecodes = "bBuhHiIlLqQfd";
});
