// The discrete Fourier transform for numpy.fft: NumPy 2.x's pocketfft, ported
// in src/runtime/pocketfft.ts (and in kernels/pocketfft, which runs the rows
// it can), row by row as NumPy's gufunc loops run it
// (numpy/fft/_pocketfft_umath.cpp); lib/numpy/fft.py handles axes, norms,
// lengths and output arrays.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { admitWork, ARRAY_LIMITS } from "./numpy";
import { NDArray, ObjArray, StrArray } from "./numpy";
import * as P from "./pocketfft";
import { wasmPocketfft, type PackedPlan } from "./kernels";

// The plans kept between transforms (each length's twiddles, and Bluestein's
// tables), in one cache that counts their bytes (LIMIT-PR56-2):
// before a transform is admitted, the oldest are dropped until what stays
// cached and what the transform needs fit the cache's bound together
// (admitFFT); and as each table is made, the oldest give way until it fits, so
// what stays cached never passes the bound, however a transform nests its
// tables. A table that alone passes the bound is used and not kept: the
// transform still runs, uncached. Least recently used first. The bound is 4
// GiB, a browser's array cap, wherever the arrays' cap is larger: the desktop
// app's engine keeps no more tables than a browser does.
let fftCacheMax = 2 ** 32;
const cacheBound = () => Math.min(fftCacheMax, ARRAY_LIMITS.bytes);
const cache = new Map<string, { bytes: number; v: any }>();
let cacheBytes = 0;
function cached<V extends { bytes: number }>(key: string, make: () => V): V {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.v;
  }
  const v = make();
  if (v.bytes > cacheBound()) return v;
  cacheRoom(v.bytes);
  cache.set(key, { bytes: v.bytes, v });
  cacheBytes += v.bytes;
  return v;
}
function cacheRoom(need: number, keep: string[] = []): void {
  for (const [key, e] of cache) {
    if (cacheBytes + need <= cacheBound()) break;
    if (keep.includes(key)) continue;
    cache.delete(key);
    cacheBytes -= e.bytes;
  }
}
/** (tests only: a smaller bound for the cache, so an oversize table is cheap to make) */
export function setFftCacheBytes(n: number): number {
  const was = fftCacheMax;
  fftCacheMax = n;
  return was;
}
// (for tests: what is cached, in bytes and entries)
export function fftCacheBytes(): [number, number] {
  return [cacheBytes, cache.size];
}

// A plan's tables are in the transform's type (float32 twiddles for NumPy's
// float32 loops), so the key names the precision.
const prec = (single: boolean) => (single ? "f" : "d");
function cfftp(n: number, single: boolean): P.Cfftp {
  return cached("c" + n + prec(single), () => P.makeCfftp(n));
}
function rfftp(n: number, single: boolean): P.Rfftp {
  return cached("r" + n + prec(single), () => P.makeRfftp(n));
}
function blue(n: number, single: boolean): P.Blue {
  return cached("b" + n + prec(single), () => P.makeBlue(n, cfftp(P.blueLength(n), single)));
}

// What a transform of `rows` rows of length n allocates (its plan, where not
// cached, its scratch and a row's copies), all admitted before any is
// allocated (LIMIT-PR55-3). First with the least it can need, so that an
// absurd length is refused before its plan is chosen (which factors n); then
// with its plan's tables.
interface Need {
  bluestein: boolean;
  n2: number;
}
function admitFFT(n: number, real: boolean, single: boolean): Need {
  const row = 8 * 2 * n; // a row's buffer (complex)
  cacheRoom(row);
  admitWork(cacheBytes + row, "the FFT");
  const bluestein = P.usesBluestein(n, real);
  const n2 = bluestein ? P.blueLength(n) : 0;
  let need = row + 8 * (bluestein ? P.blueScratch(n, n2, real) : 2 * n);
  // (the plan's tables, where not cached; those cached are kept while the others give way)
  const keys = bluestein ? ["b" + n, "c" + n2] : [(real ? "r" : "c") + n];
  const keep = keys.map((k) => k + prec(single)).filter((k) => cache.has(k));
  if (bluestein) {
    if (!keep.includes("b" + n + prec(single))) need += P.blueBytes(n, n2);
    if (!keep.includes("c" + n2 + prec(single))) need += P.packBytes(n2, false);
  } else if (!keep.length) need += P.packBytes(n, real);
  cacheRoom(need, keep);
  admitWork(cacheBytes + need, "the FFT");
  return { bluestein, n2 };
}

function allFinite(d: Float64Array, start: number, end: number): boolean {
  for (let k = start; k < end; k++) if (!Number.isFinite(d[k])) return false;
  return true;
}
function anyNaN(d: Float64Array, start: number, end: number): boolean {
  for (let k = start; k < end; k++) if (d[k] !== d[k]) return true;
  return false;
}

// One transform of each row, with the IEEE flags NumPy's loop raises (bit 0
// overflow, 1 underflow, 2 invalid), and bit 3 where some row's input is not
// finite (only then can the input hold a signaling NaN, which the conversion to
// float64 may have quieted: lib/numpy/fft.py looks for it by its bits in the
// input). A row of finite values raises overflow exactly where its result has
// a non-finite value (an infinity, once made, stays non-finite to the end), and
// invalid exactly where it has a NaN; it can raise underflow anywhere, but that is reported only when np.errstate
// asks (under is "ignore" by default). Where those don't decide, the row's
// operations are tracked (the same values, more slowly).
// The WebAssembly kernels (kernels/pocketfft) do the same operations: they
// transform the rows of finite input whose results are finite, to the same
// values; every other row (every row, when underflow is asked for) runs here.
interface Rows {
  kind: number; // kernels/pocketfft's: 0 complex, 1 rfft, 2 irfft
  rows: number;
  n: number;
  single: boolean;
  plan: PackedPlan;
  scratch: number; // the transform's scratch, in elements
  fct: number;
  fwd: boolean;
  src: Float64Array; // the input's rows, from off
  off: number;
  dst: Float64Array; // the output's rows, from doff
  doff: number;
  len: number; // the length of a row's buffer: the transform's data
  load(buf: Float64Array, r: number): void;
  exec(buf: Float64Array): void;
  store(buf: Float64Array, r: number): void;
}
const FLAG_NONFINITE_INPUT = 8, FLAG_NAN_UNREAD = 16;
function runRows(t: Rows, trackUnder: boolean): number {
  let flags = 0;
  const { single, len } = t;
  let buf: Float64Array | null = null;
  P.setMode(single, false);
  const row = (r: number) => {
    buf ??= new Float64Array(len);
    t.load(buf, r);
    const finite = allFinite(buf, 0, len);
    // (bit 3: a row read a value not finite, where lib/numpy/fft.py looks for a signaling NaN in the input)
    if (!finite) flags |= FLAG_NONFINITE_INPUT;
    if (trackUnder || !finite) {
      P.setMode(single, true);
      t.exec(buf);
      flags |= P.flags();
      P.setMode(single, false);
    } else {
      t.exec(buf);
      if (!allFinite(buf, 0, len)) flags |= P.FLAG_OVER | (anyNaN(buf, 0, len) ? P.FLAG_INVALID : 0);
    }
    t.store(buf, r);
  };
  const rowOut = t.kind === 2 ? t.n : t.kind === 1 ? 2 * (Math.floor(t.n / 2) + 1) : 2 * t.n;
  if (!trackUnder && wasmPocketfft(t.kind, single, t.plan, t.src, t.off, t.rows, t.n, t.scratch, t.fct, t.fwd,
    (r0, count, out, status) => {
      let r = 0;
      while (r < count) {
        // (each run of rows done, copied at once; the others transformed here)
        let e = r;
        while (e < count && status[e] === 0) e++;
        if (e > r) t.dst.set(out.subarray(r * rowOut, e * rowOut), t.doff + (r0 + r) * rowOut);
        for (r = e; r < count && status[r] !== 0; r++) row(r0 + r);
      }
    })) return flags;
  for (let r = 0; r < t.rows; r++) row(r);
  return flags;
}

// The plans packed for kernels/pocketfft: the header [kind, n, nf, n2, bk, bkf, 0, 0], then per factor [ip, tw, w1,
// w2], offsets into the table (in elements; -1 where there is none).
function packC(p: P.Cfftp, hdr: number[], tabs: Float64Array[], at: number): number {
  for (const f of p.fact) {
    hdr.push(f.ip, at);
    tabs.push(f.tw);
    at += f.tw.length;
    if (f.walF) {
      hdr.push(at, at + f.walF.length);
      tabs.push(f.walF, f.walB!);
      at += 2 * f.walF.length;
    } else hdr.push(-1, -1);
  }
  return at;
}
function packed(key: string, hdr: number[], tabs: Float64Array[]): PackedPlan {
  const tab = tabs.reduce((s, t) => s + t.length, 0);
  return {
    key, hdr: hdr.length, tab,
    fill(h, t) {
      for (let i = 0; i < hdr.length; i++) h[i] = hdr[i];
      let o = 0;
      for (const x of tabs) {
        t.set(x, o);
        o += x.length;
      }
    },
  };
}
function packCfftp(p: P.Cfftp, single: boolean): PackedPlan {
  const hdr = [0, p.n, p.fact.length, 0, -1, -1, 0, 0], tabs: Float64Array[] = [];
  packC(p, hdr, tabs, 0);
  return packed("pc" + p.n + prec(single), hdr, tabs);
}
function packRfftp(p: P.Rfftp, single: boolean): PackedPlan {
  const hdr = [1, p.n, p.fact.length, 0, -1, -1, 0, 0], tabs: Float64Array[] = [];
  let at = 0;
  for (const f of p.fact) {
    hdr.push(f.ip, f.tw ? at : -1);
    if (f.tw) tabs.push(f.tw), (at += f.tw.length);
    hdr.push(f.tws ? at : -1, -1);
    if (f.tws) tabs.push(f.tws), (at += f.tws.length);
  }
  return packed("pr" + p.n + prec(single), hdr, tabs);
}
function packBlue(b: P.Blue, plan: P.Cfftp, single: boolean): PackedPlan {
  const hdr = [2, b.n, plan.fact.length, b.n2, 0, 0, 0, 0], tabs: Float64Array[] = [];
  const at = packC(plan, hdr, tabs, 0);
  hdr[4] = at;
  hdr[5] = at + b.bk.length;
  tabs.push(b.bk, b.bkf);
  return packed("pb" + b.n + prec(single), hdr, tabs);
}

const num = (x: any) => (x instanceof Obj.FloatBox ? x.v : Number(x));

// Retain the original positional and keyword arguments for __array_function__,
// while exposing the Python entry point's signature and defaults.
function dispatchFFT(fn: any): any {
  const outIndex = fn.$sig.args.indexOf("out");
  const invoke = (pos: any[], names: string[], values: any[]) => {
    const bound = Obj.bindArgs(fn.__name__, fn.$sig, pos, names, values, wrapped);
    const candidates: { operand: any; type: Obj.PyType; method: any }[] = [];
    for (const operand of [bound[0], bound[outIndex]]) {
      if (operand == null) continue;
      const type = Obj.typeOf(operand), method = Obj.hooks.special(operand, "__array_function__");
      // (an array of any dtype, object and string arrays too, is among the types, as NumPy's ndarray)
      const array = operand instanceof NDArray || operand instanceof ObjArray || operand instanceof StrArray;
      if (method === undefined && !array) continue;
      if (candidates.some((e) => e.type === type)) continue;
      const before = candidates.findIndex((e) => type.$mro.includes(e.type));
      candidates.splice(before < 0 ? candidates.length : before, 0, { operand, type, method });
    }
    if (!candidates.some((e) => e.method !== undefined)) return fn(...bound);
    const types = Obj.tuple(candidates.map((e) => e.type));
    const args = Obj.tuple(pos.slice());
    const kwargs = new Obj.PyDict();
    names.forEach((name, i) => Obj.dictSet(kwargs, name, values[i]));
    for (const { operand, method } of candidates) {
      if (method === undefined) continue;
      const result = method(operand, wrapped, types, args, kwargs);
      if (result !== Obj.NotImplemented) return result;
    }
    const namesText = candidates.map((e) => Obj.hooks.repr(e.type)).join(", ");
    return Obj.raise(Obj.T.TypeError, `no implementation found for 'numpy.fft.${fn.__name__}' on types that implement __array_function__: [${namesText}]`);
  };
  const wrapped: any = (...pos: any[]) => invoke(pos, [], []);
  Object.assign(wrapped, fn);
  wrapped.$kw = invoke;
  wrapped.$kwPos = true;
  return wrapped;
}

// Whether out shares a's memory other than as the very same view (NumPy's ufunc then computes into a copy, and
// reports its errors before out is written): one buffer, and their element ranges meet (a view of the buffer as
// another dtype taken to meet).
function overlaps(a: any, o: any): boolean {
  if (!(a instanceof NDArray) || !(o instanceof NDArray) || a.data !== o.data) return false;
  if (a.dt !== o.dt) return true;
  const same = a.offset === o.offset && a.shape.length === o.shape.length
    && a.shape.every((k, i) => k === o.shape[i] && (k === 1 || a.strides[i] === o.strides[i]));
  if (same) return false;
  const range = (x: NDArray) => {
    let lo = x.offset, hi = x.offset;
    for (let i = 0; i < x.shape.length; i++) {
      if (x.shape[i] === 0) return null;
      const s = x.strides[i] * (x.shape[i] - 1);
      if (s < 0) lo += s;
      else hi += s;
    }
    return [lo, hi];
  };
  const ra = range(a), ro = range(o);
  return ra !== null && ro !== null && ra[0] <= ro[1] && ro[0] <= ra[1];
}

newBuiltinModule("_npfft", (m) => {
  m.dispatch = Obj.builtin(dispatchFFT, "dispatch");
  m.overlaps = Obj.builtin((a: any, o: any) => overlaps(a, o), "overlaps");
  // fft and ifft: the rows of a contiguous complex128 buffer (rows x n), transformed in place, times fct
  m.rows = Obj.builtin((data: any, rows: any, n: any, inverse: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), s = num(fct), sg = !!single, fwd = !inverse;
    const need = admitFFT(N, false, sg);
    const d = data.data as Float64Array, base = 2 * data.offset;
    let exec: (buf: Float64Array) => void, plan: PackedPlan, scratch: number;
    P.setMode(sg, false);
    if (need.bluestein) {
      const cp = cfftp(need.n2, sg), b = blue(N, sg);
      scratch = P.blueScratch(N, need.n2, false);
      let work: Float64Array | null = null;
      exec = (buf) => P.blueC(b, cp, buf, (work ??= new Float64Array(scratch)), s, fwd);
      plan = packBlue(b, cp, sg);
    } else {
      const cp = cfftp(N, sg);
      scratch = 2 * N;
      let work: Float64Array | null = null;
      exec = (buf) => P.execCfftp(cp, buf, (work ??= new Float64Array(scratch)), s, fwd);
      plan = packCfftp(cp, sg);
    }
    return runRows({
      kind: 0, rows: R, n: N, single: sg, plan, scratch, fct: s, fwd, src: d, off: base, dst: d, doff: base,
      len: 2 * N, exec,
      load: (buf, r) => buf.set(d.subarray(base + 2 * N * r, base + 2 * N * (r + 1))),
      store: (buf, r) => d.set(buf, base + 2 * N * r),
    }, !!under);
  }, "rows");
  // rfft: rows of a contiguous float64 buffer (rows x n) -> rows x (n/2 + 1) complex128 (out, contiguous), times fct
  m.rfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), H = Math.floor(N / 2) + 1, s = num(fct), sg = !!single;
    const need = admitFFT(N, true, sg);
    const d = data.data as Float64Array, base = data.offset, od = out.data as Float64Array, obase = 2 * out.offset;
    P.setMode(sg, false);
    let exec: (buf: Float64Array) => void, plan: PackedPlan, scratch: number;
    if (need.bluestein) {
      const cp = cfftp(need.n2, sg), b = blue(N, sg);
      scratch = P.blueScratch(N, need.n2, true);
      let work: Float64Array | null = null;
      exec = (buf) => P.blueR(b, cp, buf, (work ??= new Float64Array(scratch)), s, true);
      plan = packBlue(b, cp, sg);
    } else {
      const rp = rfftp(N, sg);
      scratch = N;
      let work: Float64Array | null = null;
      exec = (buf) => P.execRfftp(rp, buf, (work ??= new Float64Array(scratch)), s, true);
      plan = packRfftp(rp, sg);
    }
    // (NumPy's unpacking of FFTPACK's order: the DC bin's imaginary part, and an even length's Nyquist bin's, +0)
    return runRows({
      kind: 1, rows: R, n: N, single: sg, plan, scratch, fct: s, fwd: true, src: d, off: base, dst: od, doff: obase,
      len: N, exec,
      load: (buf, r) => buf.set(d.subarray(base + N * r, base + N * (r + 1))),
      store: (buf, r) => {
        const o = obase + 2 * H * r;
        od[o] = buf[0];
        od[o + 1] = 0;
        for (let k = 1; k < H; k++) {
          od[o + 2 * k] = buf[2 * k - 1];
          od[o + 2 * k + 1] = 2 * k < N ? buf[2 * k] : 0;
        }
      },
    }, !!under);
  }, "rfft_rows");
  // irfft: rows of a contiguous complex128 buffer (rows x (n/2 + 1)) -> rows x n float64 (out, contiguous), times fct;
  // the DC bin's imaginary part, and an even length's Nyquist bin's, are not read
  m.irfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), H = Math.floor(N / 2) + 1, s = num(fct), sg = !!single;
    const need = admitFFT(N, true, sg);
    const d = data.data as Float64Array, base = 2 * data.offset, od = out.data as Float64Array, obase = out.offset;
    P.setMode(sg, false);
    let exec: (buf: Float64Array) => void, plan: PackedPlan, scratch: number;
    if (need.bluestein) {
      const cp = cfftp(need.n2, sg), b = blue(N, sg);
      scratch = P.blueScratch(N, need.n2, true);
      let work: Float64Array | null = null;
      exec = (buf) => P.blueR(b, cp, buf, (work ??= new Float64Array(scratch)), s, false);
      plan = packBlue(b, cp, sg);
    } else {
      const rp = rfftp(N, sg);
      scratch = N;
      let work: Float64Array | null = null;
      exec = (buf) => P.execRfftp(rp, buf, (work ??= new Float64Array(scratch)), s, false);
      plan = packRfftp(rp, sg);
    }
    // (bit 4: a NaN where no row is read, the DC bin's imaginary part or an even length's Nyquist bin's)
    let unread = 0;
    for (let r = 0, i = base + 1; r < R && !unread; r++, i += 2 * H) {
      if (d[i] !== d[i] || (N % 2 === 0 && H > 1 && d[i + 2 * (H - 1)] !== d[i + 2 * (H - 1)])) unread = FLAG_NAN_UNREAD;
    }
    return unread | runRows({
      kind: 2, rows: R, n: N, single: sg, plan, scratch, fct: s, fwd: false, src: d, off: base, dst: od, doff: obase,
      len: N, exec,
      load: (buf, r) => {
        const i = base + 2 * H * r;
        buf[0] = d[i];
        for (let k = 1; k < N; k++) buf[k] = d[i + 2 * ((k + 1) >> 1) + ((k + 1) & 1)];
      },
      store: (buf, r) => od.set(buf, obase + N * r),
    }, !!under);
  }, "irfft_rows");
});
