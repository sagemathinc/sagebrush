// memoryview: a one-dimensional view of the bytes of a buffer exporter
// (bytes, bytearray, array.array), sharing memory with it.

import { T, PyBytes, PyByteArray, NotImplemented, Ellipsis, DONE, raise, typeName, tuple, isinstance, table } from "./object";
import * as O from "./ops";
import * as Ty from "./types";
import { PyArray, SIZES } from "./array";
import { builtins } from "./builtins";
import { fromHalf } from "./struct";

const FORMATS: Record<string, number> = table({ ...SIZES, c: 1, "?": 1, n: 8, N: 8, P: 8, e: 2 });
const SSIZE_MAX = (1n << 63n) - 1n;

type MutableExporter = PyByteArray | PyArray;
// Holdings are weak so an exporter that itself references the view can be
// collected with it. Explicit release does not depend on host GC timing.
const exportsOnCollection = new FinalizationRegistry((ref: WeakRef<MutableExporter>) => {
  const obj = ref.deref();
  if (obj !== undefined) obj.$exports--;
});

export class PyMemoryView {
  released = false;
  private exports = 0;
  private hashValue: number | undefined;

  constructor(
    public obj: PyBytes | PyArray,
    public fmt: string,
    public itemsize: number,
    public start: number, // byte offset of item 0
    public n: number, // number of items
    public stride: bigint, // byte stride, in CPython's signed Py_ssize_t lane
    public readonly: boolean
  ) {
    if (obj instanceof PyByteArray || obj instanceof PyArray) {
      obj.$exports++;
      exportsOnCollection.register(this, new WeakRef(obj), this);
    }
  }
  checkReleased(): void {
    if (this.released) raise(T.ValueError, "operation forbidden on released memoryview object");
  }
  release(): void {
    if (this.released) return;
    if (this.exports !== 0) raise(T.BufferError, "memoryview has exported buffers");
    this.released = true;
    const o = this.obj;
    if (o instanceof PyByteArray || o instanceof PyArray) {
      exportsOnCollection.unregister(this);
      o.$exports--;
    }
  }
  withExport(f: () => void): void {
    this.checkReleased();
    this.exports++;
    try {
      f();
    } finally {
      this.exports--;
    }
  }
  hash(): number {
    if (this.hashValue !== undefined) return this.hashValue;
    this.checkReleased();
    if (!this.readonly) raise(T.ValueError, "cannot hash writable memoryview object");
    if (this.fmt !== "B" && this.fmt !== "b" && this.fmt !== "c") {
      raise(T.ValueError, "memoryview: hashing is restricted to formats 'B', 'b' or 'c'");
    }
    this.withExport(() => O.hashExact(this.obj));
    return this.hashValue = O.hashAny(new PyBytes(this.bytes()));
  }
  // Re-read the current backing store after same-size bytearray writes.
  raw(): Uint8Array {
    this.checkReleased();
    const o = this.obj;
    if (o instanceof PyBytes) return o.a.subarray(0, o.n);
    return o.bytes();
  }
  offset(i: number): number {
    // A stride wider than the buffer only occurs for zero or one item.
    return this.start + i * Number(this.stride);
  }
  sliceGeometry(k: O.PySlice): [number, bigint, number] {
    const [start, stop, step] = O.sliceLongIndices(k, BigInt(this.n));
    const span = step > 0n ? stop - start : start - stop;
    const n = span <= 0n ? 0 : Number((span - 1n) / (step > 0n ? step : -step) + 1n);
    const clamped = step > SSIZE_MAX ? SSIZE_MAX : step < -SSIZE_MAX ? -SSIZE_MAX : step;
    return [this.offset(Number(start)), BigInt.asIntN(64, this.stride * clamped), n];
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
      case "f": return O.mkfloat(dv.getFloat32(o, true));
      case "d": return O.mkfloat(dv.getFloat64(o, true));
      // (a half float read as struct's 'e', as CPython's unpack of it)
      case "e": return O.mkfloat(fromHalf(dv.getUint16(o, true)));
    }
    raise(T.NotImplementedError, `memoryview: format ${this.fmt} not supported`);
  }
  set(i: number, v: any) {
    if (this.readonly) raise(T.TypeError, "cannot modify read-only memory");
    const b = this.raw();
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const o = this.offset(i);
    if (this.fmt === "c") {
      if (!(v instanceof PyBytes) || v.n !== 1) raise(T.ValueError, "memoryview: invalid value for format 'c'");
      b[o] = v.a[0];
      return;
    }
    if (this.fmt === "?") {
      b[o] = O.truth(v) ? 1 : 0;
      return;
    }
    if (this.fmt === "e") raise(T.NotImplementedError, "memoryview: format e not supported");
    let x: any;
    try {
      x = PyArray.prototype.conv.call({ tc: this.fmt === "n" ? "q" : this.fmt === "N" || this.fmt === "P" ? "Q" : this.fmt } as any, v);
    } catch (e: any) {
      if (isinstance(e, T.OverflowError)) raise(T.ValueError, `memoryview: invalid value for format '${this.fmt}'`);
      if (isinstance(e, T.TypeError)) raise(T.TypeError, `memoryview: invalid type for format '${this.fmt}'`);
      throw e;
    }
    switch (this.fmt) {
      case "B": b[o] = x; return;
      case "b": dv.setInt8(o, x); return;
      case "h": dv.setInt16(o, x, true); return;
      case "H": dv.setUint16(o, x, true); return;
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
    if (cContiguous(this)) return b.slice(this.start, this.start + this.n * this.itemsize);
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

function make(x: any): PyMemoryView {
  if (x instanceof PyMemoryView) {
    x.checkReleased();
    return new PyMemoryView(x.obj, x.fmt, x.itemsize, x.start, x.n, x.stride, x.readonly);
  }
  if (x instanceof PyBytes) return new PyMemoryView(x, "B", 1, 0, x.n, 1n, !(x instanceof PyByteArray));
  if (x instanceof PyArray) return new PyMemoryView(x, x.tc, x.itemsize, 0, x.n, BigInt(x.itemsize), false);
  raise(T.TypeError, `memoryview: a bytes-like object is required, not '${typeName(x)}'`);
}

function copySlice(m: PyMemoryView, k: O.PySlice, v: any): void {
  const src = v instanceof PyMemoryView ? v : make(v);
  try {
    src.withExport(() => {
      const [start, stride, n] = m.sliceGeometry(k);
      if (src.fmt !== m.fmt || src.itemsize !== m.itemsize || src.n !== n) {
        raise(T.ValueError, "memoryview assignment: lvalue and rvalue have different structures");
      }
      const dst = m.raw();
      if (n === 0) return;
      const size = m.itemsize;
      if ((n === 1 || stride === BigInt(size)) && cContiguous(src)) {
        // TypedArray.set handles overlap between contiguous ranges.
        dst.set(src.raw().subarray(src.start, src.start + n * size), start);
      } else {
        // Gather the bytes before scattering them, since the views can alias.
        const bytes = src.bytes();
        for (let i = 0; i < n; i++) dst.set(bytes.subarray(i * size, (i + 1) * size), start + i * Number(stride));
      }
    });
  } finally {
    if (src !== v) src.release();
  }
}

class MemoryIter {
  private i = 0;
  constructor(public view: PyMemoryView | null) {}
  $next(): any {
    const m = this.view;
    if (m === null || this.i >= m.n) {
      this.view = null;
      return DONE;
    }
    m.checkReleased();
    return m.get(this.i++);
  }
}
const MI = Ty.builtinTypeFor("memory_iterator", MemoryIter, "builtins", () => raise(T.TypeError, "cannot create 'memory_iterator' instances"));
Ty.method(MI, "__iter__", (it: MemoryIter) => it);
Ty.method(MI, "__next__", (it: MemoryIter) => O.next(it));

const MV = Ty.builtinTypeFor("memoryview", PyMemoryView, "builtins", make);
const M = (name: string, f: any) => Ty.method(MV, name, f);
M("__len__", (m: PyMemoryView) => (m.raw(), m.n));
M("__getitem__", (m: PyMemoryView, k: any) => {
  m.raw();
  if (k instanceof O.PySlice) {
    // Acquire the child's export before calling any Python __index__.
    const child = make(m);
    try {
      [child.start, child.stride, child.n] = child.sliceGeometry(k);
      return child;
    } catch (e) {
      child.release();
      throw e;
    }
  }
  if (k === Ellipsis) return m;
  if (!O.isPyInt(k) && Ty.lookupDunder(k, "__index__") === undefined) raise(T.TypeError, "memoryview: invalid slice key");
  let i = Number(O.index(k));
  if (i < 0) i += m.n;
  if (i < 0 || i >= m.n) raise(T.IndexError, "index out of bounds on dimension 1");
  return m.get(i);
});
M("__setitem__", (m: PyMemoryView, k: any, v: any) => {
  m.checkReleased();
  if (m.readonly) raise(T.TypeError, "cannot modify read-only memory");
  if (k instanceof O.PySlice) {
    copySlice(m, k, v);
    return null;
  }
  let i = Number(O.index(k));
  if (i < 0) i += m.n;
  if (i < 0 || i >= m.n) raise(T.IndexError, "index out of bounds on dimension 1");
  m.set(i, v);
  return null;
});
M("__iter__", (m: PyMemoryView) => (m.checkReleased(), new MemoryIter(m)));
M("__eq__", (m: PyMemoryView, o: any) => {
  if (m.released || (o instanceof PyMemoryView && o.released)) return m === o;
  if (!(o instanceof PyMemoryView || o instanceof PyArray || o instanceof PyBytes)) return NotImplemented;
  if (m.n !== o.n) return false;
  // (one item at a time, each unpacked fresh and compared by value alone, as CPython's unpack_cmp: a NaN is never
  // equal, and no view is copied whole)
  for (let i = 0; i < m.n; i++) {
    if (!O.truth(O.eq(m.get(i), o instanceof PyBytes ? o.a[i] : o.get(i)))) return false;
  }
  return true;
});
M("__ne__", (m: PyMemoryView, o: any) => {
  const r = MV.$dict.get("__eq__")(m, o);
  return r === NotImplemented ? r : !r;
});
M("__hash__", (m: PyMemoryView) => m.hash());
M("__repr__", (m: PyMemoryView) => `<${m.released ? "released " : ""}memory at 0x${O.id(m).toString(16)}>`);
M("__enter__", (m: PyMemoryView) => m);
M("__exit__", (m: PyMemoryView, ..._a: any[]) => (m.release(), null));
M("release", (m: PyMemoryView) => (m.release(), null));
M("tobytes", (m: PyMemoryView, _order: any = null) => new PyBytes(m.bytes()));
M("tolist", (m: PyMemoryView) => m.items());
M("hex", (m: PyMemoryView, sep: any = undefined, bps: any = undefined) => Ty.bytesHex(m.bytes(), sep, bps));
M("toreadonly", (m: PyMemoryView) => {
  m.checkReleased();
  return new PyMemoryView(m.obj, m.fmt, m.itemsize, m.start, m.n, m.stride, true);
});
M("cast", (m: PyMemoryView, fmt: any, shape: any = null) => {
  m.checkReleased();
  if (typeof fmt !== "string" || !(fmt in FORMATS)) raise(T.ValueError, "memoryview: destination format must be a native single character format prefixed with an optional '@'");
  if (shape !== null) raise(T.NotImplementedError, "memoryview.cast with shape is not supported");
  if (!cContiguous(m)) raise(T.TypeError, "memoryview: casts are restricted to C-contiguous views");
  const nbytes = m.n * m.itemsize, size = FORMATS[fmt];
  if (nbytes % size !== 0) raise(T.TypeError, "memoryview: length is not a multiple of itemsize");
  return new PyMemoryView(m.obj, fmt, size, m.start, nbytes / size, BigInt(size), m.readonly);
});
Ty.getset(MV, "obj", (m: PyMemoryView) => m.obj);
Ty.getset(MV, "nbytes", (m: PyMemoryView) => m.n * m.itemsize);
Ty.getset(MV, "readonly", (m: PyMemoryView) => m.readonly);
Ty.getset(MV, "itemsize", (m: PyMemoryView) => m.itemsize);
Ty.getset(MV, "format", (m: PyMemoryView) => m.fmt);
Ty.getset(MV, "ndim", () => 1);
Ty.getset(MV, "shape", (m: PyMemoryView) => tuple([m.n]));
Ty.getset(MV, "strides", (m: PyMemoryView) => tuple([O.normBig(m.stride)]));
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
function cContiguous(m: PyMemoryView): boolean {
  return m.stride === BigInt(m.itemsize) || m.n === 1;
}
