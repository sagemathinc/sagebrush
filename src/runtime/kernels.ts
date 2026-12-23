// The WebAssembly SIMD kernels of kernels/src (matmul, LU, QR, eigenproblems,
// SVD), compiled
// synchronously on first use.  Operands are copied into the module's linear
// memory above its initial size (the module has no allocator: everything
// below is its stack and data).  Each kernel does the same floating-point
// operations in the same order as the JavaScript code it replaces, so results
// do not depend on whether WebAssembly is available.  Set
// globalThis.__SAGEBRUSH_NO_WASM__ = true (or the environment variable
// SAGEBRUSH_NO_WASM=1) before first use to disable.

import { KERNELS_WASM, KERNELS_RELAXED_WASM } from "./kernels_wasm";
import { checkRoom, growTo } from "./wasm_room";
import { getattr, hooks } from "./object";
import { pollInterrupt } from "./ops";

interface Exports {
  memory: WebAssembly.Memory;
  dgemm(a: number, b: number, c: number, m: number, n: number, k: number, bp: number): void;
  dgetrf(a: number, n: number, piv: number): number;
  dgetrs(lu: number, n: number, x: number, m: number): void;
  dgeqr(c: number, m: number, n: number, v: number, beta: number, q: number, qc: number): void;
  dqtb(v: number, beta: number, m: number, k: number, b: number, nb: number): void;
  dsyev(w: number, n: number, d: number, e: number): number;
  dgesvd(a: number, m: number, n: number, u: number, v: number, s: number, e: number, work: number): number;
  vexp(x: number, y: number, n: number, tab: number): void;
  vlog(x: number, y: number, n: number, tab: number): void;
  vsincos(x: number, y: number, n: number, tab: number, cos: number, idx: number): number;
  mt_fill(key: number, meta: number, dist: number, out: number, n: number, lo: number, rng: number, logtab: number): void;
  pcg_fill(words: number, meta: number, dist: number, out: number, n: number, lo: number, rng: number, logtab: number): void;
  sort_f64(x: number, n: number, tmp: number, hist: number): void;
  argsort_f64(x: number, n: number, idx: number, keys: number, keys2: number, idx2: number, hist: number): void;
  transpose(src: number, rows: number, cols: number, dst: number): void;
  pocketfft_rows(kind: number, single: number, hdr: number, tab: number, data: number, out: number, rows: number,
                 fct: number, fwd: number, work: number, status: number): number;
}

let K: Exports | null | undefined;

// A module's exports, or null where this engine lacks a feature it uses (SIMD, relaxed SIMD): WebAssembly.validate
// decides that, from the module's bytes alone, and only that is cached by the callers. Memory the computer can't give
// while decoding, compiling or instantiating it (a RangeError) is no answer about the engine: refused, as a
// MemoryError, nothing cached, so the next call tries again and gets the same kernel the input and the engine choose
// (the project's rule: free memory decides run or refuse, never which algorithm).
function instantiate(b64: string): WebAssembly.Exports | null {
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (!WebAssembly.validate(bytes)) return null;
    return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
  } catch (e) {
    // (V8 and JavaScriptCore throw a RangeError; other engines say it in words: SpiderMonkey's thrown "out of memory",
    // a CompileError when executable memory runs out)
    const m = String((e as any)?.message ?? e);
    if (e instanceof RangeError || /out of (executable )?memory/i.test(m)) throw setupNoMemory(m);
    return null; // (a valid module this engine still won't compile or link: taken as the feature's absence, as before)
  }
}
// (in the words object.ts's ENGINE_LIMITS names a MemoryError by)
const setupNoMemory = (m: string) => new RangeError(/^WebAssembly\.\w+\(\): Out of memory/.test(m) ? m : `WebAssembly.Instance(): Out of memory: ${m}`);
let base = 0;
let f64 = new Float64Array(0);
let i32 = new Int32Array(0);

function kernels(): Exports | null {
  if (K !== undefined) return K;
  const g = globalThis as any;
  if (g.__SAGEBRUSH_NO_WASM__ || g.process?.env?.SAGEBRUSH_NO_WASM || typeof WebAssembly !== "object") return (K = null);
  // (null: no WebAssembly SIMD here, the JavaScript code is used, for the session; a memory failure throws, K unset)
  const e = instantiate(KERNELS_WASM) as unknown as Exports | null;
  if (e) base = e.memory.buffer.byteLength;
  return (K = e);
}

// Whether the kernels are in use.
export function wasmKernels(): boolean {
  return kernels() !== null;
}

// Which FFT twiddle tables sit at the start of the scratch area (any other
// use of it clears this).
let resident = "";

// (every grow below goes through wasm_room.ts's growTo: a call's workspace past the memory's fixed maximum, or a grow the
//  computer refuses, is a MemoryError for that call, never the JavaScript path; engine/nd's, src/runtime/nd.ts, too)
// Make room for `doubles` float64s at the scratch base; returns the views
// (valid until the next reserve).
function reserve(doubles: number): void {
  resident = "";
  const mem = K!.memory;
  growTo(mem, base + doubles * 8);
  if (f64.buffer !== mem.buffer) {
    f64 = new Float64Array(mem.buffer);
    i32 = new Int32Array(mem.buffer);
  }
}

// Sizes from which the kernels beat JavaScript including the copies.
const GEMM_MIN = 4096, LU_MIN = 12, EIG_MIN = 4, WORK_MIN = 2000;

// Lay out arrays of the given lengths (in doubles) in the scratch area:
// their byte addresses, each 16-byte aligned.  Arrays are 9 cache lines
// apart beyond their lengths, so that buffers of power-of-two sizes do not
// all map to the same cache sets.
function layout(...lens: number[]): number[] {
  const at: number[] = [];
  let o = 0;
  for (const len of lens) {
    at.push(base + o * 8);
    o += len + (len & 1) + 72;
  }
  reserve(o);
  return at;
}
const view = (addr: number, len: number) => f64.subarray(addr / 8, addr / 8 + len);

// For matmul of an (m x k) by a (k x n) matrix: null when the JavaScript
// loops should be used, otherwise views a, b, c into wasm memory and run().
export function gemmBuffers(m: number, n: number, k: number):
  | { a: Float64Array; b: Float64Array; c: Float64Array; run(): void }
  | null {
  if (n < 4 || m * n * k < GEMM_MIN || !kernels()) return null;
  const pa = 0, pb = pa + m * k, pc = pb + k * n, pp = pc + m * n + (((pc + m * n) & 1) ? 1 : 0);
  reserve(pp + 4 * k);
  const at = (o: number, len: number) => new Float64Array(f64.buffer, base + o * 8, len);
  const b0 = base;
  return {
    a: at(pa, m * k),
    b: at(pb, k * n),
    c: at(pc, m * n),
    run: () => K!.dgemm(b0 + pa * 8, b0 + pb * 8, b0 + pc * 8, m, n, k, b0 + pp * 8),
  };
}

// LU with partial pivoting of the n x n row-major matrix A (not modified).
export function wasmLU(A: Float64Array, n: number): { lu: Float64Array; piv: number[]; sign: number; singular: boolean } | null {
  if (n < LU_MIN || !kernels()) return null;
  const nn = n * n;
  reserve(nn + n);
  f64.set(A, base / 8);
  const r = K!.dgetrf(base, n, base + nn * 8);
  const lu = f64.slice(base / 8, base / 8 + nn);
  const piv = Array.from(i32.subarray((base + nn * 8) / 4, (base + nn * 8) / 4 + n));
  return { lu, piv, sign: Math.sign(r), singular: Math.abs(r) === 2 };
}

// Solve with LU factors: B (n x m, row-major) is permuted by piv and solved.
export function wasmLuSolve(L: { lu: Float64Array; piv: number[] }, n: number, B: Float64Array, m: number): Float64Array | null {
  if (n < LU_MIN || !kernels()) return null;
  const nn = n * n, o = base / 8;
  reserve(nn + n * m);
  f64.set(L.lu, o);
  const x = o + nn;
  for (let i = 0; i < n; i++) f64.set(B.subarray(L.piv[i] * m, L.piv[i] * m + m), x + i * m);
  K!.dgetrs(base, n, base + nn * 8, m);
  return f64.slice(x, x + n * m);
}

// Householder QR of the m x n matrix A (row-major), as qr() in
// numpy_linalg.ts: [Q (m x qc), R, qc].
export function wasmQR(A: Float64Array, m: number, n: number, complete: boolean): [Float64Array, Float64Array, number] | null {
  if (m * n * Math.min(m, n) < WORK_MIN || !kernels()) return null;
  const k = Math.min(m, n), qc = complete ? m : k;
  const [a, c, v, beta, q, qt] = layout(m * n, m * n, k * m, k, qc * m, m * qc);
  view(a, m * n).set(A);
  K!.transpose(a, m, n, c);
  const C = view(c, m * n);
  K!.dgeqr(c, m, n, v, beta, q, qc);
  K!.transpose(q, qc, m, qt);
  const Q = view(qt, m * qc).slice();
  const rr = complete ? m : k, R = new Float64Array(rr * n);
  for (let i = 0; i < Math.min(rr, m); i++) for (let col = i; col < n; col++) R[i * n + col] = C[col * m + i];
  return [Q, R, qc];
}

// Q^T B of the m x n matrix A (row-major) without forming Q, as qrQtb() in
// numpy_linalg.ts: B is m x nb (row-major); [C (rr x nb), R (rr x n)], rr = m
// when complete, else min(m, n): dgeqr's factorization, then its reflectors
// applied to B's columns in increasing order (dqtb).
export function wasmQRQtb(A: Float64Array, m: number, n: number, B: Float64Array, nb: number, complete: boolean): [Float64Array, Float64Array] | null {
  if (m * n * Math.min(m, n) < WORK_MIN || !kernels()) return null;
  const k = Math.min(m, n), rr = complete ? m : k;
  const [a, c, v, beta, bs, b] = layout(m * n, m * n, k * m, k, m * nb, m * nb);
  view(a, m * n).set(A);
  K!.transpose(a, m, n, c);
  const C = view(c, m * n);
  K!.dgeqr(c, m, n, v, beta, 0, 0);
  view(bs, m * nb).set(B);
  K!.transpose(bs, m, nb, b);
  K!.dqtb(v, beta, m, k, b, nb);
  const Bc = view(b, m * nb), out = new Float64Array(rr * nb);
  for (let i = 0; i < rr; i++) for (let col = 0; col < nb; col++) out[i * nb + col] = Bc[col * m + i];
  const R = new Float64Array(rr * n);
  for (let i = 0; i < Math.min(rr, m); i++) for (let col = i; col < n; col++) R[i * n + col] = C[col * m + i];
  return [out, R];
}

// Symmetric eigenproblem: eigenvalues d (unsorted) and the eigenvector of
// d[j] in W[j*n .. j*n+n]; "noconv" if QL did not converge.
export function wasmSymEig(A: Float64Array, n: number): { d: Float64Array; W: Float64Array } | "noconv" | null {
  if (n < EIG_MIN || !kernels()) return null;
  const [w, d, e] = layout(n * n, n, n);
  const W = view(w, n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) W[j * n + i] = A[i * n + j];
  if (K!.dsyev(w, n, d, e)) return "noconv";
  return { d: view(d, n).slice(), W: W.slice() };
}

// kernels/geev, a module and memory of its own: its bytes are the library file numpy/_geev_wasm.py, imported here at the
// first eig of 4 rows or more (in the notebook a chunk of its own, fetched then). null: no kernels, the TypeScript runs.
interface Geev {
  memory: WebAssembly.Memory;
  dgeev(h: number, n: number, lo: number, hi: number, z: number, vectors: number, d: number, e: number, work: number): number;
  dgeev_work(n: number): number;
}
let G: Geev | null = null;
let gbase = 0;
function geevKernel(): Geev | null {
  if (G || !kernels()) return G;
  const e = instantiate(getattr(hooks.importModule("numpy._geev_wasm"), "WASM")) as unknown as Geev | null;
  if (e) gbase = e.memory.buffer.byteLength;
  return (G = e);
}

// General eigenproblem, as geev() in geev.ts (h: the balanced matrix by columns); "noconv" if QR did not converge.
export function wasmGenEig(h: Float64Array, n: number, lo: number, hi: number, vectors: boolean):
  { d: Float64Array; e: Float64Array; z: Float64Array | null } | "noconv" | null {
  if (n < EIG_MIN) return null;
  const k = geevKernel();
  if (!k) return null;
  // (each array 9 cache lines past the one before it, as layout())
  const at: number[] = [];
  let o = gbase;
  for (const len of [n * n, vectors ? n * n : 0, n, n, k.dgeev_work(n)]) {
    at.push(o);
    o += (len + (len & 1) + 72) * 8;
  }
  growTo(k.memory, o);
  const [a, z, d, e, w] = at, m = new Float64Array(k.memory.buffer);
  const view = (p: number, len: number) => m.subarray(p / 8, p / 8 + len);
  view(a, n * n).set(h);
  if (k.dgeev(a, n, lo, hi, z, vectors ? 1 : 0, d, e, w)) return "noconv";
  return { d: view(d, n).slice(), e: view(e, n).slice(), z: vectors ? view(z, n * n).slice() : null };
}

// SVD of the m x n (m >= n) matrix A: U's n columns, S (n), V's n columns,
// as gkrSVD() in numpy_linalg.ts; "noconv" if it did not converge.
export function wasmSVD(A: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] | "noconv" | null {
  if (m < n || m * n * n < WORK_MIN || n < 2 || !kernels()) return null;
  const [a0, a, u, v, s, e, work] = layout(m * n, m * n, m * n, n * n, n + 1, n, m);
  view(a0, m * n).set(A);
  K!.transpose(a0, m, n, a);
  if (K!.dgesvd(a, m, n, u, v, s, e, work)) return "noconv";
  const U = Array.from({ length: n }, (_, j) => view(u + j * m * 8, m).slice());
  const V = Array.from({ length: n }, (_, j) => view(v + j * n * 8, n).slice());
  return [U, view(s, n).slice(), V];
}

// numpy.fft's transforms (kernels/pocketfft: NumPy's pocketfft, as src/runtime/pocketfft.ts runs it, operation
// for operation, in f64 or f32). The plan is made by the TS (pocketfft.ts) and packed here: `hdr` ints (the layout
// kernels/pocketfft's HDR describes) and `tab` twiddles, f32 for a single-precision plan (its tables hold floats).
export interface PackedPlan {
  key: string; // names the plan and its precision: while resident, its tables are not copied again
  hdr: number; // the header's length, in int32s
  tab: number; // the tables' length, in elements
  fill(hdr: Int32Array, tab: Float64Array | Float32Array): void;
}
const FFT_CHUNK = 1 << 19; // the rows copied in per call, in float64s (at least one row)

// `rows` transforms (kind 0: complex rows of length n, in place; 1: rfft, n reals to n/2 + 1 complex; 2: irfft, n/2 + 1
// complex to n reals) of src[off..], times fct; `scratch` is the transform's own, in elements. For each chunk of rows,
// sink(first row, rows, results, status) gets the results (rows of the output, in wasm memory, valid during the call)
// and each row's status: 1 where the row's input or result is not finite, which kernels/pocketfft leaves to the caller.
// False if the kernels are not used.
export function wasmPocketfft(kind: number, single: boolean, plan: PackedPlan, src: Float64Array, off: number, rows: number,
                              n: number, scratch: number, fct: number, fwd: boolean,
                              sink: (r0: number, count: number, out: Float64Array, status: Uint8Array) => void): boolean {
  if (!kernels()) return false;
  const h = Math.floor(n / 2) + 1;
  const rowIn = kind === 1 ? n : kind === 0 ? 2 * n : 2 * h, rowOut = kind === 2 ? n : kind === 1 ? 2 * h : 2 * n;
  const el = (len: number) => (single ? Math.ceil(len / 2) : len); // elements to float64s
  const lens = (count: number) => [Math.ceil(plan.hdr / 2), el(plan.tab), count * rowIn, kind === 0 ? 0 : count * rowOut,
    el(2 * n + scratch), Math.ceil(count / 8)];
  // (the whole input's workspace decides refusal, as one layout would; the chunks only bound the copies)
  let full = 0;
  for (const len of lens(rows)) full += len + (len & 1) + 72;
  checkRoom(base + full * 8);
  const per = Math.max(1, Math.floor(FFT_CHUNK / Math.max(rowIn, rowOut)));
  for (let r0 = 0; r0 < rows; r0 += per) {
    const count = Math.min(per, rows - r0);
    const keep = resident === plan.key;
    const [hd, tb, d, o, w, st] = layout(...lens(count));
    if (!keep) {
      const mem = K!.memory.buffer;
      plan.fill(new Int32Array(mem, hd, plan.hdr), single ? new Float32Array(mem, tb, plan.tab) : view(tb, plan.tab));
    }
    view(d, count * rowIn).set(src.subarray(off + r0 * rowIn, off + (r0 + count) * rowIn));
    const out = kind === 0 ? d : o;
    K!.pocketfft_rows(kind, single ? 1 : 0, hd, tb, d, out, count, fct, fwd ? 1 : 0, w, st);
    resident = plan.key;
    sink(r0, count, view(out, count * rowOut), new Uint8Array(K!.memory.buffer, st, count));
    pollInterrupt();
  }
  return true;
}

// exp and log also come in a module built with relaxed SIMD
// (kernels/relaxed), whose fused multiply-adds are the hardware's.  The
// WebAssembly spec lets relaxed_madd round once or twice, so it is used only
// where fma_probe() shows that it rounds once: then results are the same
// bits as the main module's exact software FMA, several times faster.
// SAGEBRUSH_NO_RELAXED=1 turns it off.
interface Relaxed {
  memory: WebAssembly.Memory;
  vexp(x: number, y: number, n: number, tab: number): void;
  vlog(x: number, y: number, n: number, tab: number): void;
  vsincos(x: number, y: number, n: number, tab: number, cos: number, idx: number): number;
  mt_fill: Exports["mt_fill"];
  pcg_fill: Exports["pcg_fill"];
  fma_probe(): number;
}
// layout() in the relaxed module's memory: byte addresses, and the view
function rlayout(R: { e: Relaxed; base: number; f64: Float64Array }, ...lens: number[]): number[] {
  const at: number[] = [];
  let o = 0;
  for (const len of lens) {
    at.push(R.base + o * 8);
    o += len + (len & 1) + 72;
  }
  const mem = R.e.memory;
  growTo(mem, R.base + o * 8);
  if (R.f64.buffer !== mem.buffer) R.f64 = new Float64Array(mem.buffer);
  return at;
}
let RX: { e: Relaxed; base: number; f64: Float64Array; tab: string } | null | undefined;
function relaxed() {
  if (RX !== undefined) return RX;
  if ((globalThis as any).process?.env?.SAGEBRUSH_NO_RELAXED || !kernels()) return (RX = null);
  // (null, for the session: no relaxed SIMD in this engine, or its multiply-add rounds twice; a memory failure throws,
  // RX unset)
  const e = instantiate(KERNELS_RELAXED_WASM) as unknown as Relaxed | null;
  return (RX = e && e.fma_probe() === 1 ? { e, base: e.memory.buffer.byteLength, f64: new Float64Array(0), tab: "" } : null);
}
export function wasmFusedFMA(): boolean {
  return relaxed() !== null;
}

// exp or log (glibc's, as libm.ts) of src[off..off+n] into dst[0..n].
const UNARY_MIN = 64;
export function wasmUnary(op: "vexp" | "vlog", tab: Float64Array, src: Float64Array, off: number, n: number, dst: Float64Array): boolean {
  if (n < UNARY_MIN || !kernels()) return false;
  const R = relaxed();
  if (R) {
    const t = R.base, x = t + 8 * (tab.length + 72), mem = R.e.memory;
    growTo(mem, x + 8 * n);
    if (R.f64.buffer !== mem.buffer) R.f64 = new Float64Array(mem.buffer);
    if (R.tab !== op) R.f64.set(tab, t / 8);
    R.tab = op;
    R.f64.set(src.subarray(off, off + n), x / 8);
    R.e[op](x, x, n, t);
    dst.set(R.f64.subarray(x / 8, x / 8 + n));
    return true;
  }
  const key = op, keep = resident === key;
  const [t, x] = layout(tab.length, n);
  if (!keep) view(t, tab.length).set(tab);
  view(x, n).set(src.subarray(off, off + n));
  K![op](x, x, n, t);
  dst.set(view(x, n));
  resident = key;
  return true;
}

// sin or cos (correctly rounded, as crmath.ts) of src[off..off+n] into
// dst[0..n]: the kernel (kernels/src/crsin.rs) computes crmath's fast path
// and leaves the elements it cannot round, and those not finite or past
// 2^20 pi/2, to slow (crmath's sin or cos itself).
export function wasmSinCos(cos: boolean, tab: Float64Array, src: Float64Array, off: number, n: number, dst: Float64Array, slow: (x: number) => number): boolean {
  if (n < UNARY_MIN || !kernels()) return false;
  const R = relaxed();
  // Preserve the full-input fixed-limit refusal before any copy or native
  // computation. Chunking reduces scratch use, not the admitted input size
  // (PR #4446 workspace regression; same padding/alignment as layout/rlayout).
  let full = 0;
  for (const len of [tab.length, n, Math.ceil(n / 2)]) full += len + (len & 1) + 72;
  checkRoom((R ? R.base : base) + full * 8);
  // HARD-343-1: a single wasm call cannot observe Stop. Bound both its
  // classification pass and copies, then poll between chunks. Scalar slow
  // reductions poll at the same interval as numpy's strided unary kernel.
  const chunk = 1 << 16;
  for (let start = 0; start < n; start += chunk) {
    const count = Math.min(chunk, n - start);
    let left: number, mem: WebAssembly.Memory, ix: number;
    if (R) {
      const [t, x, idx] = rlayout(R, tab.length, count, (count + 1) >> 1);
      if (R.tab !== "sincos") R.f64.set(tab, t / 8);
      R.tab = "sincos";
      R.f64.set(src.subarray(off + start, off + start + count), x / 8);
      left = R.e.vsincos(x, x, count, t, +cos, idx);
      dst.set(R.f64.subarray(x / 8, x / 8 + count), start);
      [mem, ix] = [R.e.memory, idx];
    } else {
      const key = "sincos", keep = resident === key;
      const [t, x, idx] = layout(tab.length, count, (count + 1) >> 1);
      if (!keep) view(t, tab.length).set(tab);
      view(x, count).set(src.subarray(off + start, off + start + count));
      left = K!.vsincos(x, x, count, t, +cos, idx);
      dst.set(view(x, count), start);
      resident = key;
      [mem, ix] = [K!.memory, idx];
    }
    const I = new Int32Array(mem.buffer, ix, left);
    for (let k = 0; k < left; k++) {
      dst[start + I[k]] = slow(src[off + start + I[k]]);
      if ((k & 1023) === 1023) pollInterrupt();
    }
    pollInterrupt();
  }
  return true;
}

// Sorting doubles (kernels/src/sort.rs: a stable radix sort, in the order of
// a typed array's sort: -0 before +0, NaN last).
const SORT_MIN = 64, HIST = (6 * 2048) / 2; // the histograms, in doubles
export function wasmSort(x: Float64Array): boolean {
  const n = x.length;
  if (n < SORT_MIN || !kernels()) return false;
  const [a, t, h] = layout(n, n, HIST);
  view(a, n).set(x);
  K!.sort_f64(a, n, t, h);
  x.set(view(a, n));
  return true;
}
// The stable argsort of x into out[ooff..ooff+n] (as numbers).
export function wasmArgsort(x: Float64Array, out: Float64Array | number[], ooff: number): boolean {
  const n = x.length;
  if (n < SORT_MIN || n >= 2 ** 32 || !kernels()) return false;
  const half = Math.ceil(n / 2);
  const [a, idx, k1, k2, idx2, h] = layout(n, half, n, n, half, HIST);
  view(a, n).set(x);
  K!.argsort_f64(a, n, idx, k1, k2, idx2, h);
  const r = new Uint32Array(f64.buffer, idx, n);
  if (out instanceof Float64Array) out.set(r, ooff);
  else for (let i = 0; i < n; i++) out[ooff + i] = r[i];
  return true;
}

// numpy.random's fills (kernels/src/random.rs); dist as there: 0 uniform,
// 1 legacy normal, 2 legacy exponential, 3 masked bounded, 4 Lemire
// bounded, 5 polar normal, 6 ziggurat normal, 7 ziggurat exponential.  The generator's state is copied in and
// back out: key (624 words) and meta [pos, has_gauss, gauss] for MT19937,
// words [state lo, hi, inc lo, hi] and meta [has_u32, u32] for PCG64.
const RANDOM_MIN = 256;
// tabs: log's, exp's and the ziggurats' tables (RANDOM_TABLES)
export function wasmRandom(gen: "mt" | "pcg", state: Uint32Array | BigUint64Array, meta: Float64Array, dist: number,
                           out: Float64Array, lo: number, rng: number, logtab: Float64Array): boolean {
  const n = out.length;
  if (n < RANDOM_MIN || !kernels()) return false;
  // the relaxed-SIMD build where its FMA is fused (normals call log)
  const R = relaxed();
  const [t, st, m, o] = R ? rlayout(R, logtab.length, gen === "mt" ? 312 : 4, 4, n) : layout(logtab.length, gen === "mt" ? 312 : 4, 4, n);
  const F = R ? R.f64 : f64, E = R ? R.e : K!;
  const v = (addr: number, len: number) => F.subarray(addr / 8, addr / 8 + len);
  v(t, logtab.length).set(logtab);
  const S = gen === "mt" ? new Uint32Array(F.buffer, st, 624) : new BigUint64Array(F.buffer, st, 4);
  S.set(state as any);
  v(m, meta.length).set(meta);
  (gen === "mt" ? E.mt_fill : E.pcg_fill)(st, m, dist, o, n, lo, rng, t);
  state.set(S as any);
  meta.set(v(m, meta.length));
  out.set(v(o, n));
  if (R) R.tab = "";
  return true;
}
