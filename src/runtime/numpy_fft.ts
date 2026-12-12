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

// Whether NumPy's ufunc computes into a copy because out shares a's memory (and then reports its errors before out is
// written): its iterator's check, a view identical to the input and without internal overlap taken as elementwise, and
// otherwise solve_may_share_memory with max_work 1 (numpy/_core/src/common/mem_overlap.c, BSD), whose "too hard" counts
// as sharing. Interleaved views sharing no element (a[::2] and a[1::2]) therefore do not overlap.
type Term = { a: bigint; ub: bigint };
const NO = 0, YES = 1, TOO_HARD = -1;
// (C's truncating division, as BigInt's; the floor and ceiling of a quotient by a positive divisor)
const floorDiv = (a: bigint, b: bigint) => (a >= 0n ? a / b : -((-a + b - 1n) / b));
const ceilDiv = (a: bigint, b: bigint) => -floorDiv(-a, b);
const minB = (a: bigint, b: bigint) => (a < b ? a : b);
function euclid(a1: bigint, a2: bigint): [bigint, bigint, bigint] {
  let g1 = 1n, g2 = 0n, e1 = 0n, e2 = 1n;
  for (;;) {
    if (a2 > 0n) {
      const r = a1 / a2;
      a1 -= r * a2; g1 -= r * g2; e1 -= r * e2;
    } else return [a1, g1, e1];
    if (a1 > 0n) {
      const r = a2 / a1;
      a2 -= r * a1; g2 -= r * g1; e2 -= r * e1;
    } else return [a2, g2, e2];
  }
}
function solveDiophantine(E: Term[], b: bigint, maxWork: number, nontrivial: boolean): number {
  const n = E.length;
  for (const t of E) if (t.ub < 0n) return NO;
  if (nontrivial) b = E.reduce((s, t) => s + t.a * (t.ub / 2n), 0n);
  if (b < 0n) return NO;
  if (n === 0) return nontrivial || b !== 0n ? NO : YES;
  if (n === 1) return !nontrivial && b % E[0].a === 0n && b / E[0].a <= E[0].ub ? YES : NO;
  const Ep: Term[] = E.map(() => ({ a: 0n, ub: 0n })), Gamma: bigint[] = [], Epsilon: bigint[] = [];
  let [g, gm, ep] = euclid(E[0].a, E[1].a);
  Ep[0].a = g; Gamma[0] = gm; Epsilon[0] = ep;
  if (n > 2) Ep[0].ub = E[0].ub * (E[0].a / g) + E[1].ub * (E[1].a / g);
  for (let j = 2; j < n; j++) {
    [g, gm, ep] = euclid(Ep[j - 2].a, E[j].a);
    Ep[j - 1].a = g; Gamma[j - 1] = gm; Epsilon[j - 1] = ep;
    if (j < n - 1) Ep[j - 1].ub = (Ep[j - 2].a / g) * Ep[j - 2].ub + (E[j].a / g) * E[j].ub;
  }
  const x: bigint[] = new Array(n).fill(0n);
  let count = 0;
  const dfs = (v: number, b: bigint): number => {
    if (maxWork >= 0 && count >= maxWork) return TOO_HARD;
    const a1 = v === 1 ? E[0].a : Ep[v - 2].a, u1 = v === 1 ? E[0].ub : Ep[v - 2].ub;
    const a2 = E[v].a, u2 = E[v].ub;
    const gcd = Ep[v - 1].a, gamma = Gamma[v - 1], epsilon = Epsilon[v - 1];
    if (b % gcd !== 0n) return (count++, NO);
    const c = b / gcd, c1 = a2 / gcd, c2 = a1 / gcd;
    // (x1 = gamma c + c1 t, x2 = epsilon c - c2 t, 0 <= x1 <= u1, 0 <= x2 <= u2)
    const x10 = gamma * c, x20 = epsilon * c;
    let tl = ceilDiv(-x10, c1);
    const tl2 = ceilDiv(x20 - u2, c2);
    if (tl2 > tl) tl = tl2;
    let tu = floorDiv(u1 - x10, c1);
    const tu2 = floorDiv(x20, c2);
    if (tu > tu2) tu = tu2;
    if (tl > tu) return (count++, NO);
    const x1 = x10 + c1 * tl, x2 = x20 - c2 * tl;
    tu -= tl;
    if (v === 1) {
      x[0] = x1; x[1] = x2;
      if (nontrivial && E.every((t, j) => x[j] === t.ub / 2n)) return (count++, NO);
      return YES;
    }
    for (let t = 0n; t <= tu; t++) {
      x[v] = x2 - c2 * t;
      const res = dfs(v - 1, b - a2 * x[v]);
      if (res !== NO) return res;
    }
    return (count++, NO);
  };
  return dfs(n - 1, b);
}
// (a view's bytes in its buffer: offset and strides counted in its own elements (a complex one two of the buffer's
// slots, a real view of it one), times its itemsize)
function layout(x: NDArray): { start: bigint; strides: bigint[]; itemsize: bigint } {
  const size = BigInt(x.dt.itemsize);
  return { start: BigInt(x.offset) * size, strides: x.strides.map((s) => BigInt(s) * size), itemsize: size };
}
// (whether a view's elements are whole slots of its buffer, one or (complex) two, so that the byte layout holds)
const slotted = (x: NDArray) => x.data?.BYTES_PER_ELEMENT * (x.dt.cplx ? 2 : 1) === x.dt.itemsize;
// (NumPy's half-open byte range of a view, empty for an array with no elements)
function extents(x: NDArray, l: ReturnType<typeof layout>): [bigint, bigint] {
  let lo = 0n, hi = 0n;
  for (let i = 0; i < x.shape.length; i++) {
    if (x.shape[i] === 0) return [l.start, l.start];
    const s = l.strides[i] * BigInt(x.shape[i] - 1);
    if (s > 0n) hi += s;
    else lo += s;
  }
  return [l.start + lo, l.start + hi + l.itemsize];
}
const terms = (x: NDArray, l: ReturnType<typeof layout>, skipEmpty: boolean): Term[] => {
  const r: Term[] = [];
  x.shape.forEach((k, i) => {
    if (skipEmpty && (k <= 1 || l.strides[i] === 0n)) return;
    r.push({ a: l.strides[i] < 0n ? -l.strides[i] : l.strides[i], ub: BigInt(k - 1) });
  });
  return r;
};
const byA = (s: Term, t: Term) => (s.a < t.a ? 1 : s.a > t.a ? -1 : 0);
function mayShareMemory(a: NDArray, b: NDArray, maxWork: number): number {
  const la = layout(a), lb = layout(b);
  const [s1, e1] = extents(a, la), [s2, e2] = extents(b, lb);
  if (!(s1 < e2 && s2 < e1 && s1 < e1 && s2 < e2)) return NO;
  if (maxWork === 0) return TOO_HARD;
  const rhs = minB(e2 - 1n - s1, e1 - 1n - s2);
  let E = [...terms(a, la, true), ...terms(b, lb, true)];
  if (la.itemsize > 1n) E.push({ a: 1n, ub: la.itemsize - 1n });
  if (lb.itemsize > 1n) E.push({ a: 1n, ub: lb.itemsize - 1n });
  // (diophantine_simplify: identical coefficients combined, bounds trimmed, variables fixed at 0 dropped)
  if (E.some((t) => t.ub < 0n) || rhs < 0n) return solveDiophantine(E, rhs, maxWork, false);
  E.sort(byA);
  const merged: Term[] = [];
  for (const t of E) {
    const last = merged[merged.length - 1];
    if (last !== undefined && last.a === t.a) last.ub += t.ub;
    else merged.push({ ...t });
  }
  E = merged.map((t) => ({ a: t.a, ub: minB(t.ub, rhs / t.a) })).filter((t) => t.ub !== 0n);
  return solveDiophantine(E, rhs, maxWork, false);
}
function mayHaveInternalOverlap(a: NDArray, maxWork: number): number {
  if (a.isC()) return NO;
  const la = layout(a);
  const E0 = terms(a, la, false);
  if (la.itemsize > 1n) E0.push({ a: 1n, ub: la.itemsize - 1n });
  const E: Term[] = [];
  for (const t of E0) {
    if (t.ub === 0n) continue;
    if (t.ub < 0n) return NO;
    if (t.a === 0n) return YES;
    E.push({ a: t.a, ub: 2n * t.ub });
  }
  E.sort(byA);
  return solveDiophantine(E, -1n, maxWork, true);
}
function overlaps(a: any, o: any): boolean {
  if (!(a instanceof NDArray) || !(o instanceof NDArray) || a.data !== o.data) return false;
  const identical = a.dt === o.dt && a.offset === o.offset && a.shape.length === o.shape.length
    && a.shape.every((k, i) => k === o.shape[i] && (k === 1 || a.strides[i] === o.strides[i]));
  if (identical && mayHaveInternalOverlap(o, 1) === NO) return false;
  if (!slotted(a) || !slotted(o)) return true;
  return mayShareMemory(o, a, 1) !== NO;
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
