// memoryview: a one-dimensional view of the bytes of a buffer exporter
// (bytes, bytearray, array.array), sharing memory with it.

import { T, DONE, PyBytes, PyByteArray, NotImplemented, Ellipsis, raise, typeName, typeOf, tuple, isinstance, lookupType, table, sig, unbox } from "./object";
import * as O from "./ops";
import { ssizeArg } from "./argconv";
import * as Ty from "./types";
import { PyArray, SIZES } from "./array";
import { builtins } from "./builtins";
import { halfFloat, halfNan, toHalf } from "./struct";

const FORMATS: Record<string, number> = table({ ...SIZES, c: 1, "?": 1, n: 8, N: 8, P: 8, e: 2 });

// A Python-level exporter's managed buffer (PEP 688, CPython's _PyManagedBufferObject): the exporter, the view its
// __buffer__ gave, and how many views share it (the first, its slices, casts and views of them); the last one's
// release calls the exporter's __release_buffer__ with that view
type Managed = { exp: any; view: PyMemoryView; views: number };

export class PyMemoryView {
  released = false;
  hash: number | undefined;
  // (a zero-dimensional view, cast with shape []: its one item, no length, indexed by () alone)
  zeroDim = false;
  mbuf: Managed | null = null;
  // (the buffers of it held now by a method running: not released meanwhile)
  $exports = 0;
  constructor(
    public obj: any, // the exporter (bytes, bytearray or array)
    public fmt: string,
    public itemsize: number,
    public start: number, // byte offset of item 0
    public n: number, // number of items
    public step: number, // stride in items
    public readonly: boolean
  ) {}
  // The exporter's current bytes (re-read: a bytearray may reallocate).
  raw(): Uint8Array {
    if (this.released) raise(T.ValueError, "operation forbidden on released memoryview object");
    const o = this.obj;
    const b = o instanceof PyBytes ? o.a.subarray(0, o.n) : (o as PyArray).bytes();
    // (a view whose items no longer all lie in its exporter, a bytearray or array shrunk under it, which CPython
    // refuses at the re-size and Sagebrush allows (design/python-deviations.md): refused at every use, never read
    // past the end)
    if (this.n > 0 && Math.max(this.start, this.offset(this.n - 1)) + this.itemsize > b.length)
      raise(T.BufferError, "memoryview: its exporter was re-sized under it and no longer holds every item of the view (a re-size CPython refuses while a view exists)");
    return b;
  }
  offset(i: number): number {
    return this.start + i * this.step * this.itemsize;
  }
  get(i: number): any {
    const b = this.raw();
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const o = this.offset(i);
    switch (this.fmt) {
      case "B": return b[o];
      case "b": return dv.getInt8(o);
      case "c": return new PyBytes(b.slice(o, o + 1));
      case "?": return b[o] !== 0;
      case "h": return dv.getInt16(o, true);
      case "H": return dv.getUint16(o, true);
      case "i": return dv.getInt32(o, true);
      case "I": return dv.getUint32(o, true);
      case "u": return String.fromCodePoint(dv.getUint32(o, true));
      case "l": case "q": case "n": return O.normBig(dv.getBigInt64(o, true));
      case "L": case "Q": case "N": case "P": return O.normBig(dv.getBigUint64(o, true));
      case "e": return halfFloat(dv.getUint16(o, true));
      case "f": return O.mkfloat(dv.getFloat32(o, true));
      case "d": {
        // (a NaN with its bits, which a list of plain numbers would not keep)
        const x = dv.getFloat64(o, true);
        return x === x ? O.mkfloat(x) : O.floatFromBits(dv.getBigUint64(o, true));
      }
    }
    raise(T.NotImplementedError, `memoryview: format ${this.fmt} not supported`);
  }
  // (the value converted, then the memory read: the conversion may run Python code, which may move it)
  set(i: number, v: any) {
    if (this.readonly) raise(T.TypeError, "cannot modify read-only memory");
    let x: any;
    try {
      if (this.fmt === "c") {
        if (!(v instanceof PyBytes) || v.n !== 1) raise(T.ValueError, "memoryview: invalid value for format 'c'");
        x = v.a[0];
      } else if (this.fmt === "?") x = O.truth(v) ? 1 : 0;
      else {
        const tc: Record<string, string> = { n: "q", N: "Q", P: "Q", e: "d" };
        x = PyArray.prototype.conv.call({ tc: tc[this.fmt] ?? this.fmt } as any, v);
        if (this.fmt === "e") {
          const bits = O.floatNanBits(v);
          x = bits !== undefined ? halfNan(bits) : toHalf(x);
        }
      }
    } catch (e: any) {
      if (this.fmt === "c" || this.fmt === "?") throw e;
      if (isinstance(e, T.OverflowError)) raise(T.ValueError, `memoryview: invalid value for format '${this.fmt}'`);
      if (isinstance(e, T.TypeError)) raise(T.TypeError, `memoryview: invalid type for format '${this.fmt}'`);
      throw e;
    }
    const b = this.raw();
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const o = this.offset(i);
    switch (this.fmt) {
      case "B": case "c": case "?": b[o] = x; return;
      case "b": dv.setInt8(o, x); return;
      case "h": dv.setInt16(o, x, true); return;
      case "H": case "e": dv.setUint16(o, x, true); return;
      case "i": dv.setInt32(o, x, true); return;
      case "I": case "u": dv.setUint32(o, x, true); return;
      case "l": case "q": case "n": dv.setBigInt64(o, BigInt(x), true); return;
      case "L": case "Q": case "N": case "P": dv.setBigUint64(o, BigInt(x), true); return;
      case "f": dv.setFloat32(o, x, true); return;
      case "d": dv.setFloat64(o, x, true); return;
    }
  }
  bytes(): Uint8Array {
    const b = this.raw();
    if (this.step === 1) return b.slice(this.start, this.start + this.n * this.itemsize);
    const out = new Uint8Array(this.n * this.itemsize);
    for (let i = 0; i < this.n; i++) out.set(b.subarray(this.offset(i), this.offset(i) + this.itemsize), i * this.itemsize);
    return out;
  }
  items(): any[] {
    const out = new Array(this.n);
    for (let i = 0; i < this.n; i++) out[i] = this.get(i);
    return out;
  }
}

// (a view of m's buffer, sharing m's managed buffer)
function share(m: PyMemoryView, v: PyMemoryView): PyMemoryView {
  if (m.mbuf !== null) {
    v.mbuf = m.mbuf;
    m.mbuf.views++;
  }
  return v;
}
// (m released, once: the last view of a managed buffer calls its exporter's __release_buffer__ with the view
// __buffer__ gave, as CPython's mbuf_release; an exception from it is CPython's unraisable one, not raised, as
// types.ts simpleBuffer's)
function release(m: PyMemoryView): null {
  if (m.released) return null;
  m.released = true;
  const b = m.mbuf;
  if (b !== null && --b.views === 0) {
    const rel = O.lookupSpecial(b.exp, "__release_buffer__");
    if (rel !== undefined) {
      try {
        rel(b.exp, b.view);
      } catch (e: any) {
        if (!(e !== null && typeof e === "object" && isinstance(e, T.BaseException) && !isinstance(e, T.KeyboardInterrupt))) throw e;
      }
    }
  }
  return null;
}

const releaseCall = (m: PyMemoryView): null =>
  m.$exports > 0 ? raise(T.BufferError, `memoryview has ${m.$exports} exported buffer${m.$exports === 1 ? "" : "s"}`) : release(m);

// (a view of a bytes' or bytearray's own storage, a subclass's too)
const ownView = (b: PyBytes): PyMemoryView => new PyMemoryView(b, "B", 1, 0, b.n, 1, !(b instanceof PyByteArray));

// A view like m, another object, its readonly flag given.
function like(m: PyMemoryView, readonly: boolean): PyMemoryView {
  const r = share(m, new PyMemoryView(m.obj, m.fmt, m.itemsize, m.start, m.n, m.step, readonly));
  r.zeroDim = m.zeroDim;
  return r;
}
const zeroDimIndex = (): never => raise(T.TypeError, "invalid indexing of 0-dim memory");
// (k indexes a zero-dimensional view: the empty tuple, or ... for the view itself)
const zeroDimKey = (k: any): boolean => k === Ellipsis || (Array.isArray(k) && (k as any).$t === true && k.length === 0);

function make(x: any): PyMemoryView {
  if (x instanceof PyMemoryView) {
    x.raw();
    return like(x, x.readonly);
  }
  // (a Python-level exporter, PEP 688, a bytes, bytearray or array subclass's own __buffer__ too: the view it gives
  // for PyBUF_FULL_RO, viewed again in a managed buffer of its own, as slot_bf_getbuffer; NumPy's str_ scalar is one.
  // Not bytes' or bytearray's builtin __buffer__, which is memoryview of the object itself: Ty.pyExporter)
  const getbuf = Ty.pyExporter(x) ? O.lookupSpecial(x, "__buffer__") : undefined;
  if (getbuf !== undefined) {
    const v = getbuf(x, 0x11c);
    if (!(v instanceof PyMemoryView)) raise(T.TypeError, "__buffer__ returned non-memoryview object");
    v.raw();
    const m = new PyMemoryView(v.obj, v.fmt, v.itemsize, v.start, v.n, v.step, v.readonly);
    m.zeroDim = v.zeroDim;
    m.mbuf = { exp: x, view: v, views: 1 };
    return m;
  }
  if (x instanceof PyBytes) return ownView(x);
  if (x instanceof PyArray) return new PyMemoryView(x, x.tc, x.itemsize, 0, x.n, 1, false);
  raise(T.TypeError, `memoryview: a bytes-like object is required, not '${typeName(x)}'`);
}

// (each item read when it is asked for; of a view released since, CPython's ValueError at each step)
class MemoryIter {
  i = 0;
  constructor(public m: PyMemoryView | null) {
    m!.raw();
  }
  $next(): any {
    if (this.m !== null) {
      if (this.i < this.m.n) {
        const v = this.m.get(this.i);
        this.i++;
        return v;
      }
      this.m = null;
    }
    return DONE;
  }
}
Ty.iteratorType("memory_iterator", MemoryIter);

// A view of another buffer, held, with its release, for a comparison and slice assignment; undefined for what is none
// here: an ndarray, whose __buffer__ has a way of its own, and np.str_, one item of UCS4 characters in NumPy, its bytes
// here.
function viewOf(o: any): [PyMemoryView, () => void] | undefined {
  if (Ty.pyExporter(o)) {
    if (lookupType(typeOf(o), "__buffer__") === O.ndarrayBytes.ofStr || O.ndarrayBytes.of?.(o, true) !== undefined) return undefined;
  } else if (!(o instanceof PyMemoryView || o instanceof PyArray || o instanceof PyBytes)) return undefined;
  const v = make(o), unpin = O.bytesHooks.pin(o instanceof PyMemoryView ? o : v);
  return [v, () => (unpin(), release(v), undefined)];
}
// (whether two views have the same shape and items, as CPython's memory_richcompare: the bytes of one integer format as
// they are, else the items unpacked fresh and compared by value alone, as its unpack_cmp: a NaN is never equal)
const INTEGERS = new Set("BbhHiIlLqQnNP");
function sameItems(a: PyMemoryView, b: PyMemoryView): boolean {
  if (a.zeroDim !== b.zeroDim || a.n !== b.n) return false;
  if (a.fmt !== b.fmt || !INTEGERS.has(a.fmt)) return O.seqCmp(a.items(), b.items(), "__eq__", false);
  const bytes = (m: PyMemoryView) => (m.step === 1 ? m.raw().subarray(m.start, m.start + m.n * m.itemsize) : m.bytes());
  // (a loop, not Buffer.compare: the browser's Buffer, web/shims/process.ts, has no compare)
  const x = bytes(a), y = bytes(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return x.length === y.length;
}

const MV = Ty.builtinTypeFor("memoryview", PyMemoryView, "builtins", make);
(MV as any).$collFlag = "seq"; // (Py_TPFLAGS_SEQUENCE, finishType)
const M = (name: string, f: any) => Ty.method(MV, name, f);
// (bytes' and bytearray's own __buffer__, as CPython 3.12+'s: a view of the object's own storage, never the type's
// __buffer__ again, so a subclass's __buffer__ may call super().__buffer__(flags), as bytearray_getbuffer)
Ty.method(T.bytes, "__buffer__", (b: PyBytes, _flags: any) => ownView(b));
Ty.method(T.bytearray, "__buffer__", (b: PyByteArray, _flags: any) => ownView(b));
M("__len__", (m: PyMemoryView) => {
  m.raw();
  if (m.zeroDim) raise(T.TypeError, "0-dim memory has no length");
  return m.n;
});
// (a key of a one-dimensional view that is no slice, as CPython's memory_subscript: an index, or a tuple of one)
function itemKey(m: PyMemoryView, k: any, multiSlice: string): number {
  const isIndex = (x: any): boolean => O.isPyInt(x) || Ty.lookupDunder(x, "__index__") !== undefined;
  if (Array.isArray(k) && !isIndex(k) && isinstance(k, T.tuple)) {
    if (k.every(isIndex)) {
      if (k.length === 0) raise(T.NotImplementedError, "sub-views are not implemented");
      if (k.length > 1) raise(T.TypeError, `cannot index 1-dimension view with ${k.length}-element tuple`);
      k = k[0];
    } else if (k.every((x) => x instanceof O.PySlice)) raise(T.NotImplementedError, multiSlice);
  }
  if (!isIndex(k)) raise(T.TypeError, "memoryview: invalid slice key");
  let i = O.seqIndexRaw(k, "memoryview");
  if (i < 0) i += m.n;
  if (i < 0 || i >= m.n) raise(T.IndexError, "index out of bounds on dimension 1");
  return i;
}
M("__getitem__", (m: PyMemoryView, k: any) => {
  m.raw();
  if (m.zeroDim) return k === Ellipsis ? m : zeroDimKey(k) ? m.get(0) : zeroDimIndex();
  if (k instanceof O.PySlice) {
    const [start, step, n] = O.sliceIndices(k, m.n);
    return share(m, new PyMemoryView(m.obj, m.fmt, m.itemsize, m.offset(start), n, m.step * step, m.readonly));
  }
  return m.get(itemKey(m, k, "multi-dimensional slicing is not implemented"));
});
// (deletion never re-sizes a view: refused, a released view's ValueError first, as CPython's memory_ass_sub)
M("__delitem__", (m: PyMemoryView, _k: any) => {
  if (m.released) raise(T.ValueError, "operation forbidden on released memoryview object");
  raise(T.TypeError, "cannot delete memory");
});
M("__setitem__", (m: PyMemoryView, k: any, v: any) => {
  if (m.released) raise(T.ValueError, "operation forbidden on released memoryview object");
  if (m.readonly) raise(T.TypeError, "cannot modify read-only memory");
  if (m.zeroDim) {
    if (!zeroDimKey(k)) zeroDimIndex();
    m.set(0, v);
    return null;
  }
  if (k instanceof O.PySlice) {
    // (the source's buffer taken before the slice is converted, then its bytes copied as they are, as CPython's
    // memory_ass_sub and copy_single)
    const [src, done] = viewOf(v) ?? raise(T.TypeError, `a bytes-like object is required, not '${typeName(v)}'`);
    try {
      const [start, step, n] = O.sliceIndices(k, m.n), size = m.itemsize;
      m.raw();
      if (src.fmt !== m.fmt || src.zeroDim || src.n !== n) raise(T.ValueError, "memoryview assignment: lvalue and rvalue have different structures");
      const from = src.bytes(), to = m.raw();
      if (step * m.step === 1) to.set(from, m.offset(start));
      else for (let i = 0; i < n; i++) for (let j = 0, at = m.offset(start + i * step); j < size; j++) to[at + j] = from[i * size + j];
    } finally {
      done();
    }
    return null;
  }
  m.set(itemKey(m, k, "memoryview slice assignments are currently restricted to ndim = 1"), v);
  return null;
});
M("__iter__", (m: PyMemoryView) => (m.zeroDim ? zeroDimIndex() : new MemoryIter(m)));
M("__eq__", (m: PyMemoryView, o: any) => {
  // (a released one equals only itself, and asks nothing of the other)
  if (m.released) return m === o;
  if (o instanceof PyMemoryView) return !o.released && sameItems(m, o);
  let b: [PyMemoryView, () => void] | undefined;
  try {
    b = viewOf(o);
  } catch (e) {
    if (!O.bytesHooks.cleared(e)) throw e;
  }
  if (b === undefined) return NotImplemented;
  try {
    return sameItems(m, b[0]);
  } finally {
    b[1]();
  }
});
M("__ne__", (m: PyMemoryView, o: any) => {
  const r = MV.$dict.get("__eq__")(m, o);
  return r === NotImplemented ? r : !r;
});
M("__hash__", (m: PyMemoryView) => {
  if (m.hash !== undefined) return m.hash;
  m.raw();
  if (!m.readonly) raise(T.ValueError, "cannot hash writable memoryview object");
  if (m.fmt !== "B" && m.fmt !== "b" && m.fmt !== "c") {
    raise(T.ValueError, "memoryview: hashing is restricted to formats 'B', 'b' or 'c'");
  }
  // A read-only view of a mutable, unhashable exporter is still unhashable
  // (array.array named as CPython's tp_name has it).
  if (m.obj instanceof PyArray && typeOf(m.obj) === (T as any).$arrayType) raise(T.TypeError, "unhashable type: 'array.array'");
  // (the exporter hashed first, as CPython's memory_hash: a read-only view of a bytearray is unhashable as it is;
  // an exact bytes always hashes, so a view of one skips it: rehashing a large exporter for each small view was quadratic)
  const o = m.obj;
  if (o !== null && o !== undefined && !(o instanceof PyBytes && typeOf(o) === T.bytes)) O.hashExact(o);
  return (m.hash = O.hashAny(new PyBytes(m.bytes())));
});
M("__repr__", (m: PyMemoryView) => `<${m.released ? "released " : ""}memory at 0x${O.id(m).toString(16)}>`);
// (a view never counts as an export of a bytearray's buffer: a view merely dropped is never released here (no
// reference counting, no deterministic finalization of an abandoned generator's with block), so counting one would
// lock the bytearray for good: design/python-deviations.md)
M("__enter__", (m: PyMemoryView) => m);
M("__exit__", (m: PyMemoryView, ..._a: any[]) => releaseCall(m));
M("release", (m: PyMemoryView) => releaseCall(m));
M("tobytes", (m: PyMemoryView, _order: any = null) => new PyBytes(m.bytes()));
M("tolist", (m: PyMemoryView) => (m.zeroDim ? m.get(0) : m.items()));
// (each item, read when its turn comes, compared with the value by == alone: a NaN is never found)
Ty.method(MV, "count", (m: PyMemoryView, value: any) => {
  m.raw();
  if (m.zeroDim) zeroDimIndex();
  let k = 0;
  for (let i = 0; i < m.n; i++) if (O.truth(O.eq(m.get(i), value))) k++;
  return k;
}, null, undefined, "memoryview.count");
M("index", (m: PyMemoryView, value: any, start: any = 0, stop: any = undefined) => {
  const bound = (v: any): number => {
    if (v === null) raise(T.TypeError, "slice indices must be integers or have an __index__ method");
    try {
      return O.sliceIndex(v, 0);
    } catch (e) {
      if (O.isPyInt(v) || Ty.lookupDunder(v, "__index__") !== undefined || !isinstance(e, T.TypeError)) throw e;
      return raise(T.TypeError, "slice indices must be integers or have an __index__ method");
    }
  };
  let i = bound(start), end = stop === undefined ? Infinity : bound(stop);
  m.raw();
  if (m.zeroDim) raise(T.TypeError, "invalid lookup on 0-dim memory");
  if (i < 0) i = Math.max(0, i + m.n);
  if (end < 0) end = Math.max(0, end + m.n);
  end = Math.min(end, m.n);
  for (; i < end; i++) if (O.truth(O.eq(m.get(i), value))) return i;
  return raise(T.ValueError, "memoryview.index(x): x not found");
});
Ty.clinicMethod(MV, "hex", ["sep", "bytes_per_sep"], 0, (m: PyMemoryView, sep: any = undefined, bps: any = undefined) => Ty.bytesHex(m.bytes(), sep, bps));
M("toreadonly", (m: PyMemoryView) => like(m, true));
Ty.method(MV, "cast", (m: PyMemoryView, fmt: any, shape: any = undefined) => {
  if (!isinstance(fmt, T.str)) raise(T.TypeError, `cast() argument 'format' must be str, not ${typeName(fmt)}`);
  fmt = unbox(fmt);
  m.raw();
  // (CPython's memory_cast, its checks in its order)
  if (!cContiguous(m)) raise(T.TypeError, "memoryview: casts are restricted to C-contiguous views");
  if (shape !== undefined && !m.zeroDim && m.n === 0) raise(T.TypeError, "memoryview: cannot cast view with zeros in shape or strides");
  if (shape !== undefined) {
    if (!Array.isArray(shape)) raise(T.TypeError, "shape must be a list or a tuple");
    if (shape.length > 64) raise(T.ValueError, "memoryview: number of dimensions must not exceed 64");
    if (m.zeroDim && shape.length !== 1) raise(T.TypeError, "memoryview: cast must be 1D -> ND or ND -> 1D");
  }
  if (/[^\x00-\x7f]/.test(fmt)) Ty.encode(fmt, "ascii"); // (its UnicodeEncodeError)
  if (!(fmt in FORMATS)) raise(T.ValueError, "memoryview: destination format must be a native single character format prefixed with an optional '@'");
  const byteFormat = (f: string) => f === "B" || f === "b" || f === "c";
  if (!byteFormat(m.fmt) && !byteFormat(fmt)) raise(T.TypeError, "memoryview: cannot cast between two non-byte formats");
  const nbytes = m.n * m.itemsize, size = FORMATS[fmt];
  if (nbytes % size !== 0) raise(T.TypeError, "memoryview: length is not a multiple of itemsize");
  const r = share(m, new PyMemoryView(m.obj, fmt, size, m.start, nbytes / size, 1, m.readonly));
  if (shape === undefined) return r;
  if (shape.length === 0) {
    if (nbytes !== size) raise(T.TypeError, "memoryview: product(shape) * itemsize != buffer size");
    r.zeroDim = true;
    return r;
  }
  let product = 1;
  for (const x of shape) {
    if (!isinstance(x, T.int)) raise(T.TypeError, "memoryview.cast(): elements of shape must be integers");
    const dim = Number(ssizeArg(x));
    if (dim <= 0) raise(T.ValueError, "memoryview.cast(): elements of shape must be integers > 0");
    product *= dim;
  }
  if (product * size !== nbytes) raise(T.TypeError, "memoryview: product(shape) * itemsize != buffer size");
  if (shape.length > 1) raise(T.NotImplementedError, "memoryview.cast: shapes of more than one dimension are not supported");
  return r;
}, sig(["self", "format", "shape"], { posonly: 1 }));
Ty.getset(MV, "obj", (m: PyMemoryView) => m.obj);
Ty.getset(MV, "nbytes", (m: PyMemoryView) => m.n * m.itemsize);
Ty.getset(MV, "readonly", (m: PyMemoryView) => m.readonly);
Ty.getset(MV, "itemsize", (m: PyMemoryView) => m.itemsize);
Ty.getset(MV, "format", (m: PyMemoryView) => m.fmt);
Ty.getset(MV, "ndim", (m: PyMemoryView) => (m.zeroDim ? 0 : 1));
Ty.getset(MV, "shape", (m: PyMemoryView) => tuple(m.zeroDim ? [] : [m.n]));
Ty.getset(MV, "strides", (m: PyMemoryView) => tuple(m.zeroDim ? [] : [m.step * m.itemsize]));
Ty.getset(MV, "c_contiguous", cContiguous);
Ty.getset(MV, "f_contiguous", cContiguous);
Ty.getset(MV, "contiguous", cContiguous);
Ty.getset(MV, "released", (m: PyMemoryView) => m.released);
MV.$dict.set("__class_getitem__", Ty.genericClassGetitem);
builtins.memoryview = MV;
O.bufferHooks.push((x) => (x instanceof PyMemoryView ? x.bytes() : undefined));
// (a C-contiguous one's bytes as a view, for int(): no copy; one item, or
// a stride of one item, as CPython's c_contiguous.  Any other, or a
// released one: null, no bytes for int(), as CPython's TypeError)
O.bufferViewHooks.push((x) => {
  if (!(x instanceof PyMemoryView)) return undefined;
  if (x.released || !cContiguous(x)) return null;
  return x.raw().subarray(x.start, x.start + x.n * x.itemsize);
});

// A one-dimensional view is contiguous, C and Fortran alike, as CPython's
// PyBuffer_IsContiguous: a stride of one item, or a single item whatever its
// stride; an empty view with another stride is not.  (A hoisted function at
// the end, so it re-scopes no line above it for test/limit_sites.py.)
export function cContiguous(m: PyMemoryView): boolean {
  return m.step === 1 || m.n === 1;
}
