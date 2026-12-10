// The discrete Fourier transform for numpy.fft: NumPy 2.x's pocketfft, ported
// in src/runtime/pocketfft.ts, row by row as NumPy's gufunc loops run it
// (numpy/fft/_pocketfft_umath.cpp); lib/numpy/fft.py handles axes, norms,
// lengths and output arrays.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { admitWork, ARRAY_LIMITS } from "./numpy";
import { NDArray, ObjArray, StrArray } from "./numpy";
import * as P from "./pocketfft";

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
// overflow, 1 underflow, 2 invalid). A row of finite values raises overflow
// exactly where its result has a non-finite value (an infinity, once made,
// stays non-finite to the end), and invalid exactly where it has a NaN; it
// can raise underflow anywhere, but that is reported only when np.errstate
// asks (under is "ignore" by default). Where those don't decide, the row's
// operations are tracked (the same values, more slowly).
function runRows(rows: number, len: number, buf: Float64Array, trackUnder: boolean, single: boolean,
                 load: (r: number) => void, exec: () => void, store: (r: number) => void): number {
  let flags = 0;
  P.setMode(single, false);
  for (let r = 0; r < rows; r++) {
    load(r);
    if (trackUnder || !allFinite(buf, 0, len)) {
      P.setMode(single, true);
      exec();
      flags |= P.flags();
      P.setMode(single, false);
    } else {
      exec();
      if (!allFinite(buf, 0, len)) flags |= P.FLAG_OVER | (anyNaN(buf, 0, len) ? P.FLAG_INVALID : 0);
    }
    store(r);
  }
  return flags;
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

newBuiltinModule("_npfft", (m) => {
  m.dispatch = Obj.builtin(dispatchFFT, "dispatch");
  // fft and ifft: the rows of a contiguous complex128 buffer (rows x n), transformed in place, times fct
  m.rows = Obj.builtin((data: any, rows: any, n: any, inverse: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), s = num(fct), sg = !!single, fwd = !inverse;
    const need = admitFFT(N, false, sg);
    const d = data.data as Float64Array, base = 2 * data.offset;
    const buf = new Float64Array(2 * N);
    let exec: () => void;
    if (need.bluestein) {
      P.setMode(sg, false);
      const plan = cfftp(need.n2, sg), b = blue(N, sg), work = new Float64Array(P.blueScratch(N, need.n2, false));
      exec = () => P.blueC(b, plan, buf, work, s, fwd);
    } else {
      P.setMode(sg, false);
      const plan = cfftp(N, sg), work = new Float64Array(2 * N);
      exec = () => P.execCfftp(plan, buf, work, s, fwd);
    }
    return runRows(R, 2 * N, buf, !!under, sg,
      (r) => buf.set(d.subarray(base + 2 * N * r, base + 2 * N * (r + 1))), exec,
      (r) => d.set(buf, base + 2 * N * r));
  }, "rows");
  // rfft: rows of a contiguous float64 buffer (rows x n) -> rows x (n/2 + 1) complex128 (out, contiguous), times fct
  m.rfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), H = Math.floor(N / 2) + 1, s = num(fct), sg = !!single;
    const need = admitFFT(N, true, sg);
    const d = data.data as Float64Array, base = data.offset, od = out.data as Float64Array, obase = 2 * out.offset;
    const buf = new Float64Array(N);
    P.setMode(sg, false);
    let exec: () => void;
    if (need.bluestein) {
      const plan = cfftp(need.n2, sg), b = blue(N, sg), work = new Float64Array(P.blueScratch(N, need.n2, true));
      exec = () => P.blueR(b, plan, buf, work, s, true);
    } else {
      const plan = rfftp(N, sg), work = new Float64Array(N);
      exec = () => P.execRfftp(plan, buf, work, s, true);
    }
    // (NumPy's unpacking of FFTPACK's order: the DC bin's imaginary part, and an even length's Nyquist bin's, +0)
    return runRows(R, N, buf, !!under, sg,
      (r) => buf.set(d.subarray(base + N * r, base + N * (r + 1))), exec,
      (r) => {
        const o = obase + 2 * H * r;
        od[o] = buf[0];
        od[o + 1] = 0;
        for (let k = 1; k < H; k++) {
          od[o + 2 * k] = buf[2 * k - 1];
          od[o + 2 * k + 1] = 2 * k < N ? buf[2 * k] : 0;
        }
      });
  }, "rfft_rows");
  // irfft: rows of a contiguous complex128 buffer (rows x (n/2 + 1)) -> rows x n float64 (out, contiguous), times fct;
  // the DC bin's imaginary part, and an even length's Nyquist bin's, are not read
  m.irfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any, fct: any = 1, single: any = false, under: any = false) => {
    const R = Number(rows), N = Number(n), H = Math.floor(N / 2) + 1, s = num(fct), sg = !!single;
    const need = admitFFT(N, true, sg);
    const d = data.data as Float64Array, base = 2 * data.offset, od = out.data as Float64Array, obase = out.offset;
    const buf = new Float64Array(N);
    P.setMode(sg, false);
    let exec: () => void;
    if (need.bluestein) {
      const plan = cfftp(need.n2, sg), b = blue(N, sg), work = new Float64Array(P.blueScratch(N, need.n2, true));
      exec = () => P.blueR(b, plan, buf, work, s, false);
    } else {
      const plan = rfftp(N, sg), work = new Float64Array(N);
      exec = () => P.execRfftp(plan, buf, work, s, false);
    }
    return runRows(R, N, buf, !!under, sg,
      (r) => {
        const i = base + 2 * H * r;
        buf[0] = d[i];
        for (let k = 1; k < N; k++) buf[k] = d[i + 2 * ((k + 1) >> 1) + ((k + 1) & 1)];
      }, exec,
      (r) => od.set(buf, obase + N * r));
  }, "irfft_rows");
});
