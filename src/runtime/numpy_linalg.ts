// Dense linear algebra for numpy.linalg, on row-major Float64Arrays:
// LU with partial pivoting (det, solve, inv), Householder QR, Cholesky,
// symmetric eigenproblems (Householder tridiagonalization + implicit QL, as
// EISPACK tred2/tql2), general eigenproblems (Hessenberg reduction + shifted
// QR with eigenvectors, as EISPACK orthes/hqr2, the algorithm of JAMA), and
// the SVD by one-sided Jacobi.  Batched (stacked) matrices are handled in
// lib/numpy/linalg.py, which calls these on one matrix at a time.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { NDArray, empty, toDtype, ascontig, copy as npcopy, admitWork } from "./numpy";
import { glibcLog, glibcExp } from "./libm";
import { gemmBuffers, wasmFusedFMA, wasmKernels, wasmLU, wasmLuSolve, wasmQR, wasmQRQtb, wasmSymEig, wasmGenEig, wasmSVD, svdKernelSize } from "./kernels";
import * as FD from "./fdlibm";
import { useNd, ndCholesky, ndLu, ndMatlabSolve, ndMemoryMax, ndPath, ndProducts, ndRequestWarm, ndScratch, ndThreads, ndWarmState } from "./nd";
import { pollInterrupt } from "./ops";

const { T, raise, tuple } = Obj;
const F64 = () => toDtype("float64");

// An operation's working memory, admitted before anything is allocated
// (LIMIT-PR55-3): `units` float64s, an upper bound of what it allocates (its
// float64 copies of the operands, work arrays, WebAssembly buffers, and the
// outputs), from the matrix sizes alone
function work(units: number, what: string): void {
  admitWork(8 * units, what);
}
const dims = (a: NDArray): [number, number] => (a.ndim === 2 ? [a.shape[0], a.shape[1]] : [0, 0]);

// A float64 copy of a 2-D matrix: [data, rows, cols]
function mat(a: NDArray): [Float64Array, number, number] {
  if (a.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${a.ndim}-dimensional array given. Array must be two-dimensional`);
  const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
  return [Float64Array.from(c.data.subarray(0, a.shape[0] * a.shape[1])), a.shape[0], a.shape[1]];
}
function out(data: Float64Array | number[], shape: number[]): NDArray {
  const r = empty(shape, F64());
  r.data.set(data);
  return r;
}
// The smallest n at which cholesky runs on engine/nd, where that runs: below it the TypeScript loop is faster
// (the public call, Node: n = 40 0.026 vs 0.028 ms, n = 48 0.038 vs 0.035; daybreak2's VM1 PERF, n = 16 slower on
// engine/nd; /scratch/matlab-speed/chol1b-xover). Per input, so a given matrix always takes the same path.
const CHOL_ND_MIN = 48;
// The smallest n at which solve, det, slogdet and inv run on engine/nd's LU, where that runs; below it, and for an
// A or B with an Inf or NaN (which the module doesn't compute), lu() and luSolve() run, as before. Steady calls win
// from n = 32 (solve) and 64 (det, slogdet, inv), but a session's first call there also pays the module's loading,
// about 2 ms: first calls are slower until about n = 256 and clearly faster from 512 (daybreak4's cold PERF on #684;
// @sagebrush's ruling: one threshold, never slower cold). The notebook worker's compile-ahead (src/runtime/nd.ts
// ndWarm) removes the compile but not the memory and instance, so first calls there are still slower below 256
// (daybreak4's PERF on #703): the threshold comes down only after a full idle preparation, in its own PR.
const LU_ND_MIN = 256;

// A 2-D float64 matrix's elements, row-major: its own data when contiguous float64, else a copy
function view(a: NDArray): Float64Array {
  const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
  return c.data.subarray(0, a.shape[0] * a.shape[1]);
}

// engine/nd's LU of the n x n A and X = A^-1 B (src/runtime/nd.ts ndLu); null where A or B has an Inf or NaN (the
// caller's own LU then computes it). Past the module's memory's maximum, or a grow refused: a MemoryError
function luNd(A: Float64Array, n: number, B: Float64Array | null, r: number, _what: string) {
  return ndLu(A, n, B, r);
}

// det's and slogdet's factors of the n x n a: P's sign and U's diagonal, every s-th element of d
function detLU(a: NDArray, n: number, nd: boolean, what: string): { sign: number; d: Float64Array; s: number } {
  const N = nd ? luNd(view(a), n, null, 0, what) : null;
  if (N) return { sign: N.sign, d: N.diag, s: 1 };
  const [A] = mat(a);
  const L = lu(A, n);
  return { sign: L.sign, d: L.lu, s: n + 1 };
}

function linalgError(msg: string): never {
  const E = (globalThis as any).__npLinAlgError;
  if (E) throw Obj.markRaised(Obj.callObj(E, [msg]));
  return raise(T.ValueError, msg);
}

// V8's FD.v8hypot of two numbers (src/builtins/math.tq, whose Kahan sum
// has no compensation to carry with two terms), written out so that every
// engine, and the WebAssembly kernels, compute the same bits.
function hypot(a: number, b: number): number {
  if (a !== a || b !== b) return Math.abs(a) === Infinity || Math.abs(b) === Infinity ? Infinity : NaN;
  a = Math.abs(a);
  b = Math.abs(b);
  const max = a > b ? a : b;
  if (max === Infinity) return Infinity;
  if (max === 0) return 0;
  const x = a / max, y = b / max;
  return Math.sqrt(x * x + y * y) * max;
}

// The dot product of x[xo..xo+n] and y[yo..yo+n] with four partial sums
// (of the terms i = 0, 1, 2, 3 mod 4), combined as (s0 + s2) + (s1 + s3),
// then the last n mod 4 terms in order; as dot4 in kernels/src/lib.rs.
// Four independent sums run about four times faster than one.
function dot4(x: Float64Array, xo: number, y: Float64Array, yo: number, n: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, i = 0;
  for (; i + 4 <= n; i += 4) {
    s0 += x[xo + i] * y[yo + i];
    s1 += x[xo + i + 1] * y[yo + i + 1];
    s2 += x[xo + i + 2] * y[yo + i + 2];
    s3 += x[xo + i + 3] * y[yo + i + 3];
  }
  let r = s0 + s2 + (s1 + s3);
  for (; i < n; i++) r += x[xo + i] * y[yo + i];
  return r;
}

// floor(log2 x) for finite x > 0, subnormals included, from the bits.
const F64B = new Float64Array(1), U32B = new Uint32Array(F64B.buffer);
function ilogb(x: number): number {
  F64B[0] = x;
  const hi = U32B[1], lo = U32B[0], ex = (hi >>> 20) & 0x7ff;
  if (ex) return ex - 1023;
  const mhi = hi & 0xfffff;
  return -1075 + (mhi ? 64 - Math.clz32(mhi) : 32 - Math.clz32(lo));
}

// x * 2^k for any integer k: in steps of 2^1000, so 2^k itself never overflows or underflows (exact unless the
// result is subnormal or overflows; going down, the small step first, so a subnormal result is rounded once)
function ldexp(x: number, k: number): number {
  while (k > 1000) { x *= 2 ** 1000; k -= 1000; }
  if (k >= -1000) return x * 2 ** k;
  const s = Math.ceil((-k - 1000) / 1000);
  x *= 2 ** (k + 1000 * s);
  for (let i = 0; i < s; i++) x *= 2 ** -1000;
  return x;
}

// LAPACK's scaling of a matrix into a safe range before an eigen solver (dgeev, dsyevd): when the largest |entry|
// is finite, nonzero and outside [lo, hi] (powers of two), A is scaled in place by 2^k bringing it into [lo, 2 lo)
// or [hi, 2 hi), and k is returned (the caller scales the eigenvalues by 2^-k); else 0, and nothing is scaled. As
// dlascl brings it to the edge, but by a power of two: exact (but for entries pushed below the normal range), and
// never further than dlascl's factor, so nothing LAPACK keeps is lost (diag(1.1 * 2^1023, 2^-510) keeps 2^-510).
// Always, when outside: a matrix solved unscaled can come back finite and wrong ([[8e307, 1e308], [1e308, -8e307]]
// gave +-8e307 for +-1.28e308: B112 review).
function rangeScale(A: Float64Array, lo: number, hi: number): number {
  let big = 0;
  for (let i = 0; i < A.length; i++) {
    const a = Math.abs(A[i]);
    if (a > big) big = a;
    else if (a !== a) return 0;
  }
  if (big === 0 || big === Infinity || (big >= lo && big <= hi)) return 0;
  const k = big > hi ? ilogb(hi) - ilogb(big) : ilogb(lo) - ilogb(big);
  for (let i = 0; i < A.length; i++) A[i] = ldexp(A[i], k);
  return k;
}

// Euclidean norm of x[off + i*stride], i < n, scaled to avoid overflow (as dnrm2).
function nrm2(x: Float64Array, off: number, n: number, stride: number): number {
  let big = 0;
  for (let i = 0, p = off; i < n; i++, p += stride) {
    const a = Math.abs(x[p]);
    if (a > big) big = a;
  }
  if (big === 0 || !Number.isFinite(big)) return big;
  // scaled by a power of two near 1/big (1/big overflows for a subnormal big:
  // the systematic review's R2-NUM-F4), in two steps past 2^1023; the
  // exponent from the bits, as kernels/src/eigen.rs (bit-identical)
  const k = -ilogb(big);
  const k1 = Math.trunc(k / 2), s1 = 2 ** k1, s2 = 2 ** (k - k1);
  let sum = 0;
  for (let i = 0, p = off; i < n; i++, p += stride) {
    const a = x[p] * s1 * s2;
    sum += a * a;
  }
  return (Math.sqrt(sum) / s1) / s2;
}

// ------------------------------------------------------------------ LU

function lu(A: Float64Array, n: number): { lu: Float64Array; piv: number[]; sign: number; singular: boolean } {
  const w = wasmLU(A, n);
  if (w) return w;
  const a = Float64Array.from(A);
  const piv = Array.from({ length: n }, (_, i) => i);
  let sign = 1, singular = false;
  for (let k = 0; k < n; k++) {
    let p = k, big = Math.abs(a[k * n + k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(a[i * n + k]);
      if (v > big) {
        big = v;
        p = i;
      }
    }
    if (p !== k) {
      for (let j = 0; j < n; j++) [a[k * n + j], a[p * n + j]] = [a[p * n + j], a[k * n + j]];
      [piv[k], piv[p]] = [piv[p], piv[k]];
      sign = -sign;
    }
    const d = a[k * n + k];
    if (d === 0) {
      singular = true;
      continue;
    }
    for (let i = k + 1; i < n; i++) {
      const f = (a[i * n + k] /= d);
      if (f === 0) continue;
      for (let j = k + 1; j < n; j++) a[i * n + j] -= f * a[k * n + j];
    }
  }
  return { lu: a, piv, sign, singular };
}

function luSolve(L: { lu: Float64Array; piv: number[] }, n: number, B: Float64Array, m: number): Float64Array {
  const w = wasmLuSolve(L, n, B, m);
  if (w) return w;
  const a = L.lu;
  const x = new Float64Array(n * m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) x[i * m + j] = B[L.piv[i] * m + j];
  for (let k = 0; k < n; k++) for (let i = k + 1; i < n; i++) {
    const f = a[i * n + k];
    if (f !== 0) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
  }
  for (let k = n - 1; k >= 0; k--) {
    const d = a[k * n + k];
    for (let j = 0; j < m; j++) x[k * m + j] /= d;
    for (let i = 0; i < k; i++) {
      const f = a[i * n + k];
      if (f !== 0) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
    }
  }
  return x;
}

// rcond of the n x n A from lu()'s nonsingular factors (row-major: L unit lower below the diagonal, U on and
// above it), as engine/nd's gecon (engine/nd/src/cond.rs): 1 / (||A||_1 est), est Higham's estimate of
// ||A^-1||_1 (ACM TOMS 14, 1988, Algorithm 674; LAPACK's dlacn2), the same steps; the solves here are row
// dot products in one running sum, so the rounding is this backend's own. 0 if anorm is 0 or the estimate is
// not finite or 0. The TypeScript path of mldivide, where engine/nd doesn't run.
function gecon(L: Float64Array, n: number, anorm: number): number {
  if (n === 0) return Infinity;
  if (anorm === 0) return 0;
  return invNormEst(n, (x: Float64Array, t: boolean) => {
    if (!t) {
      // x := U^-1 L^-1 x
      for (let i = 0; i < n; i++) {
        let s = x[i];
        for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k];
        x[i] = s;
      }
      for (let i = n - 1; i >= 0; i--) {
        let s = x[i];
        for (let j = i + 1; j < n; j++) s -= L[i * n + j] * x[j];
        x[i] = s / L[i * n + i];
      }
    } else {
      // x := L^-T U^-T x
      for (let i = 0; i < n; i++) {
        let s = x[i];
        for (let k = 0; k < i; k++) s -= L[k * n + i] * x[k];
        x[i] = s / L[i * n + i];
      }
      for (let i = n - 1; i >= 0; i--) {
        let s = x[i];
        for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
        x[i] = s;
      }
    }
  }, anorm);
}

// rcond of the n x n symmetric positive definite A from cholUpper()'s factor R (row-major, A = R'R), as
// engine/nd's pocon: the same estimate, with A^-1 x = R^-1 R^-T x for both of its solves (A is symmetric)
function pocon(R: Float64Array, n: number, anorm: number): number {
  if (n === 0) return Infinity;
  if (anorm === 0) return 0;
  return invNormEst(n, (x: Float64Array) => cholSolve1(R, n, x), anorm);
}

// 1 / (anorm est), est Higham's estimate of ||A^-1||_1 (ACM TOMS 14, 1988, Algorithm 674; LAPACK's dlacn2) from
// B(x, t), which overwrites x by A^-1 x (t false) or A^-T x (t true); 0 if the estimate is not finite or 0
function invNormEst(n: number, B: (x: Float64Array, t: boolean) => void, anorm: number): number {
  const asum = (x: Float64Array) => { let s = 0; for (let i = 0; i < n; i++) s += Math.abs(x[i]); return s; };
  const sgn = (v: number) => (v >= 0 ? 1 : -1);
  const firstLargest = (x: Float64Array) => {
    let best = 0, big = Math.abs(x[0]);
    if (big !== big) return 0;
    for (let i = 1; i < n; i++) {
      const v = Math.abs(x[i]);
      if (v !== v) return i;
      if (v > big) { best = i; big = v; }
    }
    return best;
  };
  const x = new Float64Array(n).fill(1 / n), xi = new Float64Array(n);
  B(x, false);
  let est = asum(x);
  if (n > 1 && isFinite(est)) {
    for (let i = 0; i < n; i++) xi[i] = sgn(x[i]);
    x.set(xi);
    B(x, true);
    let j = firstLargest(x), it = 2;
    for (;;) {
      x.fill(0);
      x[j] = 1;
      B(x, false);
      const old = est;
      est = asum(x);
      let same = true;
      for (let i = 0; i < n; i++) if (sgn(x[i]) !== xi[i]) { same = false; break; }
      if (same || est <= old) break;
      for (let i = 0; i < n; i++) xi[i] = sgn(x[i]);
      x.set(xi);
      B(x, true);
      const last = j;
      j = firstLargest(x);
      if (x[last] === Math.abs(x[j]) || it >= 5) break;
      it++;
    }
    for (let i = 0; i < n; i++) { const m = 1 + i / (n - 1); x[i] = i % 2 === 0 ? m : -m; }
    B(x, false);
    // (divided before doubled, as dlacn2 and engine/nd: 2 * sum can overflow; and when the sum itself rounds past
    // the largest double with every entry finite, each entry divided by 3n first: the sum is used unchanged
    // wherever it is finite)
    const s = asum(x), d = 3 * n;
    let t = s / d;
    if (!isFinite(s)) { t = 0; for (let i = 0; i < n; i++) t += Math.abs(x[i]) / d; }
    t *= 2;
    if (t > est) est = t;
  }
  if (!isFinite(est) || est === 0) return 0;
  // (when 1 / est overflows, est a subnormal as for [realmax 0; 1 realmax], whose rcond is 1: (1 / anorm) / est,
  // dtrcon's order and engine/nd's, the same value wherever the first form is finite)
  const r = 1 / est / anorm;
  return r === Infinity ? 1 / anorm / est : r;
}

// The dot product of x[xo..xo+n] and y[yo..yo+n] as engine/nd's (engine/nd/src/cond.rs dot): four partial sums
// of the terms i = 0, 1, 2, 3 mod 4, the last n mod 4 terms added to the first partial sums, combined as
// (s0 + s1) + (s2 + s3). The order of engine/nd's unblocked Cholesky, so the bits below are its own.
function ndDot(x: Float64Array, xo: number, y: Float64Array, yo: number, n: number): number {
  let s0 = 0, s1 = 0, s2 = 0, s3 = 0, i = 0;
  for (; i + 4 <= n; i += 4) {
    s0 += x[xo + i] * y[yo + i];
    s1 += x[xo + i + 1] * y[yo + i + 1];
    s2 += x[xo + i + 2] * y[yo + i + 2];
    s3 += x[xo + i + 3] * y[yo + i + 3];
  }
  if (i < n) s0 += x[xo + i] * y[yo + i];
  if (i + 1 < n) s1 += x[xo + i + 1] * y[yo + i + 1];
  if (i + 2 < n) s2 += x[xo + i + 2] * y[yo + i + 2];
  return s0 + s1 + (s2 + s3);
}

// The upper Cholesky factor R of the n x n symmetric A (row-major; A = R'R), stored by columns (R(k, j) at
// j * n + k, k <= j), as engine/nd's unblocked dpotf2 (engine/nd/src/chol.rs potf2, which it uses up to 64
// columns): r_jj = sqrt(a_jj - r_.j' r_.j), then r_jc = (a_jc - r_.j' r_.c) * (1 / r_jj) to its right, in its
// dot product's order, so these are its bits at those sizes. null when a pivot is not positive (not positive
// definite). mldivide's TypeScript path, for a symmetric A with n >= 17.
function cholUpper(A: Float64Array, n: number): Float64Array | null {
  const R = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let k = 0; k <= j; k++) R[j * n + k] = A[k * n + j];
  for (let j = 0; j < n; j++) {
    const d = R[j * n + j] - ndDot(R, j * n, R, j * n, j);
    if (!(d > 0)) return null;
    const r = Math.sqrt(d), inv = 1 / r;
    R[j * n + j] = r;
    for (let c = j + 1; c < n; c++) R[c * n + j] = (R[c * n + j] - ndDot(R, j * n, R, c * n, j)) * inv;
  }
  return R;
}

// x := A^-1 x for A = R'R (cholUpper's R, by columns), as engine/nd's dpotrs for one column: R' y = x by
// rows (the dot product, then the division), then R x = y by plain column-oriented back substitution
function cholSolve1(R: Float64Array, n: number, x: Float64Array): void {
  for (let i = 0; i < n; i++) x[i] = (x[i] - ndDot(R, i * n, x, 0, i)) / R[i * n + i];
  for (let k = n - 1; k >= 0; k--) {
    if (x[k] === 0) continue;
    x[k] /= R[k * n + k];
    const xk = x[k];
    for (let i = 0; i < k; i++) x[i] -= xk * R[k * n + i];
  }
}

// ------------------------------------------------------------------ QR (Householder)

function qr(A: Float64Array, m: number, n: number, complete: boolean): [Float64Array, Float64Array, number] {
  const w = wasmQR(A, m, n, complete);
  if (w) return w;
  const { cols, vs, betas, k } = qrFactor(A, m, n);
  const qc = complete ? m : k;
  const Qcols: Float64Array[] = [];
  for (let c = 0; c < qc; c++) {
    const q = new Float64Array(m);
    if (c < m) q[c] = 1;
    Qcols.push(q);
  }
  for (let j = k - 1; j >= 0; j--) {
    const v = vs[j], beta = betas[j];
    if (beta === 0) continue;
    for (let c = 0; c < qc; c++) {
      const q = Qcols[c];
      let sum = dot4(v, j, q, j, m - j);
      if (sum === 0) continue;
      sum *= beta;
      for (let i = j; i < m; i++) q[i] -= sum * v[i];
    }
  }
  const Q = new Float64Array(m * qc);
  for (let c = 0; c < qc; c++) {
    const q = Qcols[c];
    for (let i = 0; i < m; i++) Q[i * qc + c] = q[i];
  }
  return [Q, qrR(cols, m, n, complete ? m : k), qc];
}

// Q^T B for the m x n matrix A and the m x nb matrix B (both row-major), without forming Q: the
// factorization of qr(), then its reflectors applied to B's columns in increasing order, so
// H_{k-1} ... H_0 B. [C (rr x nb), R (rr x n)], rr = m when complete, else min(m, n): C is Q^T B
// (complete) or its first min(m, n) rows (reduced), as Q^T B with qr()'s Q. The same operations in
// the same order as the WebAssembly kernel (dqtb).
function qrQtb(A: Float64Array, m: number, n: number, B: Float64Array, nb: number, complete: boolean): [Float64Array, Float64Array] {
  const w = wasmQRQtb(A, m, n, B, nb, complete);
  if (w) return w;
  const { cols, vs, betas, k } = qrFactor(A, m, n);
  const rr = complete ? m : k;
  const bcols: Float64Array[] = [];
  for (let c = 0; c < nb; c++) {
    const b = new Float64Array(m);
    for (let i = 0; i < m; i++) b[i] = B[i * nb + c];
    bcols.push(b);
  }
  for (let j = 0; j < k; j++) {
    const v = vs[j], beta = betas[j];
    if (beta === 0) continue;
    for (let c = 0; c < nb; c++) {
      const b = bcols[c];
      let sum = dot4(v, j, b, j, m - j);
      if (sum === 0) continue;
      sum *= beta;
      for (let i = j; i < m; i++) b[i] -= sum * v[i];
    }
  }
  const C = new Float64Array(rr * nb);
  for (let i = 0; i < rr; i++) for (let c = 0; c < nb; c++) C[i * nb + c] = bcols[c][i];
  return [C, qrR(cols, m, n, rr)];
}

// Whether the m x n A (row-major) is upper triangular (trapezoidal): then every Householder vector LAPACK's dgeqrf
// makes is of a column whose part below the diagonal is 0, for which dlarfg takes tau = 0, the identity, whatever
// the diagonal is (Inf and NaN included), and Q = I, R = A, as NumPy's qr gives them (qr([[inf]]) was
// ([[-1]], [[nan]]), qr([[2]]) ([[-1]], [[-2]]): B112). Other matrices keep the reflections they had.
function upperTrapezoid(A: Float64Array, m: number, n: number): boolean {
  for (let i = 1; i < m; i++) for (let j = 0, e = Math.min(i, n); j < e; j++) if (A[i * n + j] !== 0) return false;
  return true;
}

// R (rr x n, row-major) from qrFactor()'s columns
function qrR(cols: Float64Array[], m: number, n: number, rr: number): Float64Array {
  const R = new Float64Array(rr * n);
  for (let i = 0; i < Math.min(rr, m); i++) for (let c = i; c < n; c++) R[i * n + c] = cols[c][i];
  return R;
}

// qr()'s Householder factorization of the m x n matrix A (row-major): cols, A by columns with R on and above the
// diagonal; vs and betas, the k = min(m, n) reflectors I - beta v v^T
function qrFactor(A: Float64Array, m: number, n: number): { cols: Float64Array[]; vs: Float64Array[]; betas: number[]; k: number } {
  // columns stored contiguously: every Householder step works down columns
  const cols: Float64Array[] = [];
  for (let j = 0; j < n; j++) {
    const c = new Float64Array(m);
    for (let i = 0; i < m; i++) c[i] = A[i * n + j];
    cols.push(c);
  }
  const k = Math.min(m, n);
  const vs: Float64Array[] = [];
  const betas: number[] = [];
  for (let j = 0; j < k; j++) {
    const cj = cols[j];
    const norm = nrm2(cj, j, m - j, 1);
    const v = new Float64Array(m);
    if (norm === 0) {
      vs.push(v);
      betas.push(0);
      continue;
    }
    const alpha = cj[j] > 0 ? -norm : norm;
    // v = (x - alpha e_j) / (x_j - alpha): entries at most 1 in size, so
    // v.v neither underflows (x ~ 1e-200) nor overflows (x ~ 1e200); the
    // reflection I - beta v v^T is unchanged by the scaling
    // (from x / |x|: x_j - alpha itself overflows near 1e308)
    const d = cj[j] / norm - alpha / norm;
    for (let i = j; i < m; i++) v[i] = cj[i] / norm / d;
    v[j] = 1;
    const vv = dot4(v, j, v, j, m - j);
    const beta = vv === 0 ? 0 : 2 / vv;
    for (let c = j; c < n; c++) {
      const cc = cols[c];
      let sum = dot4(v, j, cc, j, m - j);
      sum *= beta;
      for (let i = j; i < m; i++) cc[i] -= sum * v[i];
    }
    vs.push(v);
    betas.push(beta);
  }
  return { cols, vs, betas, k };
}

// LAPACK's dlapy2: sqrt(x^2 + y^2) without overflow, a NaN argument returned
function lapy2(x: number, y: number): number {
  if (x !== x) return x;
  if (y !== y) return y;
  const xa = Math.abs(x), ya = Math.abs(y), w = Math.max(xa, ya), z = Math.min(xa, ya);
  if (z === 0 || w > Number.MAX_VALUE) return w;
  return w * Math.sqrt(1 + (z / w) * (z / w));
}

// The Euclidean norm of x[off + i*stride], i < n, scaled by a power of two as nrm2, its squares summed in double-double
// (Dekker's products, no fused multiply-add) and the square root corrected once: within rounding of the exact norm,
// as an extended-precision dnrm2 gives it (OpenBLAS's x86-64 kernels), so the Householder vectors of qr's "raw" mode
// and lstsq's reductions don't carry nrm2's own summation error
function nrm2Acc(x: Float64Array, off: number, n: number, stride: number): number {
  let big = 0;
  for (let i = 0, p = off; i < n; i++, p += stride) big = Math.max(big, Math.abs(x[p]));
  if (big === 0 || !Number.isFinite(big)) return big;
  const k = -ilogb(big), k1 = Math.trunc(k / 2), s1 = 2 ** k1, s2 = 2 ** (k - k1);
  const SPLIT = 134217729;
  // (the rounding error of p = v * v, exactly)
  const sq = (v: number, p: number) => {
    const t = SPLIT * v, h = t - (t - v), l = v - h;
    return h * h - p + 2 * h * l + l * l;
  };
  let hi = 0, lo = 0;
  for (let i = 0, p = off; i < n; i++, p += stride) {
    const v = x[p] * s1 * s2, q = v * v, s = hi + q, bb = s - hi;
    lo += hi - (s - bb) + (q - bb) + sq(v, q);
    hi = s;
  }
  const S = hi + lo, Se = lo - (S - hi);
  let r = Math.sqrt(S);
  r += (S - r * r - sq(r, r * r) + Se) / (2 * r);
  return r / s1 / s2;
}

// LAPACK's dlarfg on a[ia] (alpha) and the len elements a[ix + i*st] (x): the reflector H = I - tau v v^T, v = [1, x
// after], with H [alpha; x] = [beta; 0]. tau = 0 (H = I, alpha and x left as they are) when x is 0; otherwise
// beta = -sign(alpha) |(alpha, x)|, tau = (beta - alpha) / beta, x scaled by 1 / (alpha - beta), a beta below safmin
// rescaled first (as dlarfg). Returns tau; a[ia] becomes beta.
const LARFG_SAFMIN = 2.2250738585072014e-308 / 1.1102230246251565e-16;
function larfg(a: Float64Array, ia: number, ix: number, len: number, st: number): number {
  if (len <= 0) return 0;
  // (dnrm2 of x, accurately rounded; a NaN gives NaN)
  const norm = () => {
    for (let i = 0, p = ix; i < len; i++, p += st) if (a[p] !== a[p]) return NaN;
    return nrm2Acc(a, ix, len, st);
  };
  let xnorm = norm();
  if (xnorm === 0) return 0;
  let alpha = a[ia];
  const sgn = (v: number, s: number) => (s < 0 || Object.is(s, -0) ? -Math.abs(v) : Math.abs(v));
  let beta = -sgn(lapy2(alpha, xnorm), alpha);
  let knt = 0;
  if (Math.abs(beta) < LARFG_SAFMIN) {
    const r = 1 / LARFG_SAFMIN;
    do {
      knt++;
      for (let i = 0, p = ix; i < len; i++, p += st) a[p] *= r;
      beta *= r;
      alpha *= r;
    } while (Math.abs(beta) < LARFG_SAFMIN && knt < 20);
    xnorm = norm();
    beta = -sgn(lapy2(alpha, xnorm), alpha);
  }
  const t = (beta - alpha) / beta;
  const sc = 1 / (alpha - beta);
  for (let i = 0, p = ix; i < len; i++, p += st) a[p] *= sc;
  for (let i = 0; i < knt; i++) beta *= LARFG_SAFMIN;
  a[ia] = beta;
  return t;
}

// a reflector's vector [1, a[iv + st], a[iv + 2 st], ...] (lv elements), copied
function lvec(a: Float64Array, iv: number, st: number, lv: number): Float64Array {
  const v = new Float64Array(lv);
  for (let i = 1; i < lv; i++) v[i] = a[iv + i * st];
  if (lv) v[0] = 1;
  return v;
}

// LAPACK's dlarf from the left: C = (I - tau v v^T) C, C the rows r0..r0+lv-1 and columns c0..c1-1 of the
// column-major c (ld rows), v = [1, a[iv + st], a[iv + 2 st], ...] (lv elements); its last nonzero row of v and last
// nonzero column of C first (which matter only for an Inf or NaN)
function larfLeft(a: Float64Array, iv: number, st: number, lv: number, tau: number, c: Float64Array, ld: number, r0: number, c0: number, c1: number): void {
  if (tau === 0) return;
  const v = lvec(a, iv, st, lv);
  while (lv > 0 && v[lv - 1] === 0) lv--;
  let lc = c1;
  for (; lc > c0; lc--) {
    const off = (lc - 1) * ld + r0;
    let nz = false;
    for (let i = 0; i < lv; i++) if (c[off + i] !== 0) { nz = true; break; }
    if (nz) break;
  }
  for (let col = c0; col < lc; col++) {
    const off = col * ld + r0;
    let w = 0;
    for (let i = 0; i < lv; i++) w += c[off + i] * v[i];
    const tw = -tau * w;
    for (let i = 0; i < lv; i++) c[off + i] += v[i] * tw;
  }
}

// numpy.linalg.qr(a, mode="raw")'s factorization: LAPACK's dgeqrf (unblocked, as dgeqr2), on the m x n A (row-major):
// each column's reflector from larfg (tau = 0 when the part below the diagonal is 0), applied to the trailing columns
// as dlarf, and to the m x nb B (row-major) when given, as dormqr's Q^T B. [the factored A, row-major (R on and above
// the diagonal, the reflectors' vectors below it), tau (min(m, n)), Q^T B (row-major)]
function qrRaw(A: Float64Array, m: number, n: number, B: Float64Array | null = null, nb = 0): [Float64Array, Float64Array, Float64Array] {
  const a = new Float64Array(m * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) a[j * m + i] = A[i * n + j];
  const b = new Float64Array(m * nb);
  if (B) for (let i = 0; i < m; i++) for (let j = 0; j < nb; j++) b[j * m + i] = B[i * nb + j];
  const k = Math.min(m, n);
  const tau = new Float64Array(k);
  for (let j = 0; j < k; j++) {
    const d = j * m + j;
    const t = (tau[j] = larfg(a, d, d + 1, m - j - 1, 1));
    if (j < n - 1) larfLeft(a, d, 1, m - j, t, a, m, j, j + 1, n);
    if (nb) larfLeft(a, d, 1, m - j, t, b, m, j, 0, nb);
  }
  const R = new Float64Array(m * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) R[i * n + j] = a[j * m + i];
  const C = new Float64Array(m * nb);
  for (let i = 0; i < m; i++) for (let j = 0; j < nb; j++) C[i * nb + j] = b[j * m + i];
  return [R, tau, C];
}

// ------------------------------------------------------------------ least squares (LAPACK dgelsd)
// numpy.linalg.lstsq is LAPACK's dgelsd: a QR (LQ) first when one side is at least 1.6 times the other, Householder
// bidiagonalization (dgebd2), and dlalsd on the bidiagonal: its SVD by implicit QR (dbdsqr, singular values accurate
// relative to themselves), the singular values s <= rcnd max(s) dropped, the rest divided out. Ported step by step
// from the reference routines; what can still differ from NumPy's results is the rounding of its BLAS (summation
// order, fused multiply-adds), and for min(M, N) > 25 dlalsd's divide and conquer, replaced here by the same
// implicit QR on each of its blocks.

const LS_SAFMIN = 2.2250738585072014e-308;
const LS_EPS = 1.1102230246251565e-16; // dlamch("E")

// Fortran's SIGN(a, b): |a| with b's sign, a -0 b negative
const fsign = (a: number, b: number) => (b < 0 || Object.is(b, -0) ? -Math.abs(a) : Math.abs(a));

// LAPACK's dlascl on x[o..o+len): x times cto / cfrom, in steps of safmin or 1/safmin that neither overflow nor
// underflow; a 0 or NaN cfrom or a NaN cto is dlascl's argument error, x left as it is
function lascl(x: Float64Array, cfrom: number, cto: number, o = 0, len = x.length - o): void {
  if (cfrom === 0 || cfrom !== cfrom || cto !== cto) return;
  const small = LS_SAFMIN, big = 1 / LS_SAFMIN;
  let cf = cfrom, ct = cto, done = false;
  while (!done) {
    const cf1 = cf * small;
    let mul: number;
    if (cf1 === cf) {
      mul = ct / cf;
      done = true;
    } else {
      const ct1 = ct / big;
      if (ct1 === ct) {
        mul = ct;
        done = true;
        cf = 1;
      } else if (Math.abs(cf1) > Math.abs(ct) && ct !== 0) {
        mul = small;
        cf = cf1;
      } else if (Math.abs(ct1) > Math.abs(cf)) {
        mul = big;
        ct = ct1;
      } else {
        mul = ct / cf;
        done = true;
        if (mul === 1) return;
      }
    }
    for (let i = o; i < o + len; i++) x[i] *= mul;
  }
}

// LAPACK's dlartg (3.10): [c, s, r] with [c s; -s c] [f; g] = [r; 0]
function lartg(f: number, g: number): [number, number, number] {
  const safmax = 1 / LS_SAFMIN, rtmin = Math.sqrt(LS_SAFMIN), rtmax = Math.sqrt(safmax / 2);
  const f1 = Math.abs(f), g1 = Math.abs(g);
  if (g === 0) return [1, 0, f];
  if (f === 0) return [0, fsign(1, g), g1];
  if (f1 > rtmin && f1 < rtmax && g1 > rtmin && g1 < rtmax) {
    const d = Math.sqrt(f * f + g * g), r = fsign(d, f);
    return [f1 / d, g / r, r];
  }
  const u = Math.min(safmax, Math.max(LS_SAFMIN, f1, g1)), fs = f / u, gs = g / u;
  const d = Math.sqrt(fs * fs + gs * gs), r = fsign(d, f);
  return [Math.abs(fs) / d, gs / r, r * u];
}

// LAPACK's dlas2: the smaller singular value of [f g; 0 h]
function las2(f: number, g: number, h: number): number {
  const fa = Math.abs(f), ga = Math.abs(g), ha = Math.abs(h);
  const fhmn = Math.min(fa, ha), fhmx = Math.max(fa, ha);
  if (fhmn === 0) return 0;
  if (ga < fhmx) {
    const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx, au = (ga / fhmx) ** 2;
    return fhmn * (2 / (Math.sqrt(as * as + au) + Math.sqrt(at * at + au)));
  }
  const au = fhmx / ga;
  if (au === 0) return (fhmn * fhmx) / ga;
  const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx;
  const c = 1 / (Math.sqrt(1 + (as * au) ** 2) + Math.sqrt(1 + (at * au) ** 2));
  const r = fhmn * c * au;
  return r + r;
}

// LAPACK's dlasv2: the SVD of [f g; 0 h], [ssmin, ssmax, snr, csr, snl, csl]
function lasv2(f: number, g: number, h: number): number[] {
  let ft = f, fa = Math.abs(ft), ht = h, ha = Math.abs(h), pmax = 1;
  const swap = ha > fa;
  if (swap) {
    pmax = 3;
    [ft, ht] = [ht, ft];
    [fa, ha] = [ha, fa];
  }
  const gt = g, ga = Math.abs(gt);
  let ssmin: number, ssmax: number, clt: number, crt: number, slt: number, srt: number;
  if (ga === 0) {
    [ssmin, ssmax, clt, crt, slt, srt] = [ha, fa, 1, 1, 0, 0];
  } else {
    let gasmal = true;
    ssmin = ssmax = clt = crt = slt = srt = 0;
    if (ga > fa) {
      pmax = 2;
      if (fa / ga < LS_EPS) {
        gasmal = false;
        ssmax = ga;
        ssmin = ha > 1 ? fa / (ga / ha) : (fa / ga) * ha;
        clt = 1;
        slt = ht / gt;
        srt = 1;
        crt = ft / gt;
      }
    }
    if (gasmal) {
      const d = fa - ha;
      let l = d === fa ? 1 : d / fa;
      const m = gt / ft;
      let t = 2 - l;
      const mm = m * m, tt = t * t, s = Math.sqrt(tt + mm);
      const r = l === 0 ? Math.abs(m) : Math.sqrt(l * l + mm);
      const a = 0.5 * (s + r);
      ssmin = ha / a;
      ssmax = fa * a;
      if (mm === 0) t = l === 0 ? fsign(2, ft) * fsign(1, gt) : gt / fsign(d, ft) + m / t;
      else t = (m / (s + t) + m / (r + l)) * (1 + a);
      l = Math.sqrt(t * t + 4);
      crt = 2 / l;
      srt = t / l;
      clt = (crt + srt * m) / a;
      slt = ((ht / ft) * srt) / a;
    }
  }
  const [csl, snl, csr, snr] = swap ? [srt, crt, slt, clt] : [clt, slt, crt, srt];
  const tsign =
    pmax === 1 ? fsign(1, csr) * fsign(1, csl) * fsign(1, f) : pmax === 2 ? fsign(1, snr) * fsign(1, csl) * fsign(1, g) : fsign(1, snr) * fsign(1, snl) * fsign(1, h);
  return [fsign(ssmin, tsign * fsign(1, f) * fsign(1, h)), fsign(ssmax, tsign), snr, csr, snl, csl];
}

// drot on rows r1 and r2 of the row-major A (nc columns)
function rotRows(A: Float64Array, nc: number, r1: number, r2: number, c: number, s: number): void {
  for (let j = 0, p = r1 * nc, q = r2 * nc; j < nc; j++, p++, q++) {
    const x = A[p], y = A[q];
    A[p] = c * x + s * y;
    A[q] = c * y - s * x;
  }
}

// dlasr("L", "V", "F" or "B") on rows r0..r0+mm-1 of the row-major A (nc columns)
function lasrRows(back: boolean, A: Float64Array, nc: number, r0: number, mm: number, cs: Float64Array, ss: Float64Array): void {
  for (let t = 0; t < mm - 1; t++) {
    const j = back ? mm - 2 - t : t, ct = cs[j], st = ss[j];
    if (ct === 1 && st === 0) continue;
    for (let col = 0, p = (r0 + j) * nc, q = p + nc; col < nc; col++, p++, q++) {
      const temp = A[q];
      A[q] = ct * temp - st * A[p];
      A[p] = st * temp + ct * A[p];
    }
  }
}

// LAPACK's dbdsqr (relative accuracy, tol > 0) on the upper bidiagonal d (n), e (n - 1), rotating the rows of the
// row-major vt (n x nvt) and c (n x nc) as its right and left transformations; then dlasdq's order, ascending. false
// when it doesn't converge
function bdsqr(n: number, d: Float64Array, e: Float64Array, vt: Float64Array, nvt: number, c: Float64Array, nc: number): boolean {
  // (1-based, as the reference: D[i] = d[i - 1], E[i] = e[i - 1], row i of vt and c is i - 1)
  const D = (i: number) => d[i - 1], E = (i: number) => e[i - 1];
  const maxitr = 6, tol = Math.max(10, Math.min(100, LS_EPS ** -0.125)) * LS_EPS;
  const w1 = new Float64Array(n), w2 = new Float64Array(n), w3 = new Float64Array(n), w4 = new Float64Array(n);
  if (n > 1) {
    let sminoa = Math.abs(D(1));
    if (sminoa !== 0) {
      let mu = sminoa;
      for (let i = 2; i <= n; i++) {
        mu = Math.abs(D(i)) * (mu / (mu + Math.abs(E(i - 1))));
        sminoa = Math.min(sminoa, mu);
        if (sminoa === 0) break;
      }
    }
    sminoa = sminoa / Math.sqrt(n);
    const thresh = Math.max(tol * sminoa, maxitr * (n * (n * LS_SAFMIN)));
    const maxitdivn = maxitr * n;
    let iterdivn = 0, iter = -1, oldll = -1, oldm = -1, idir = 0, m = n;
    for (;;) {
      if (m <= 1) break;
      if (iter >= n) {
        iter -= n;
        iterdivn++;
        if (iterdivn >= maxitdivn) return false;
      }
      pollInterrupt();
      let smax = Math.abs(D(m)), ll = 0, split = false;
      for (let lll = 1; lll <= m - 1; lll++) {
        ll = m - lll;
        const abss = Math.abs(D(ll)), abse = Math.abs(E(ll));
        if (abse <= thresh || abse === 0) {
          split = true;
          break;
        }
        smax = Math.max(smax, abss, abse);
      }
      if (split) {
        e[ll - 1] = 0;
        if (ll === m - 1) {
          m--;
          continue;
        }
      } else ll = 0;
      ll++;
      if (ll === m - 1) {
        const [sigmn, sigmx, sinr, cosr, sinl, cosl] = lasv2(D(m - 1), E(m - 1), D(m));
        d[m - 2] = sigmx;
        e[m - 2] = 0;
        d[m - 1] = sigmn;
        rotRows(vt, nvt, m - 2, m - 1, cosr, sinr);
        rotRows(c, nc, m - 2, m - 1, cosl, sinl);
        m -= 2;
        continue;
      }
      if (ll > oldm || m < oldll) idir = Math.abs(D(ll)) >= Math.abs(D(m)) ? 1 : 2;
      let smin = 0, conv = false;
      if (idir === 1) {
        if (Math.abs(E(m - 1)) <= tol * Math.abs(D(m))) {
          e[m - 2] = 0;
          continue;
        }
        let mu = Math.abs(D(ll));
        smin = mu;
        for (let lll = ll; lll <= m - 1; lll++) {
          if (Math.abs(E(lll)) <= tol * mu) {
            e[lll - 1] = 0;
            conv = true;
            break;
          }
          mu = Math.abs(D(lll + 1)) * (mu / (mu + Math.abs(E(lll))));
          smin = Math.min(smin, mu);
        }
      } else {
        if (Math.abs(E(ll)) <= tol * Math.abs(D(ll))) {
          e[ll - 1] = 0;
          continue;
        }
        let mu = Math.abs(D(m));
        smin = mu;
        for (let lll = m - 1; lll >= ll; lll--) {
          if (Math.abs(E(lll)) <= tol * mu) {
            e[lll - 1] = 0;
            conv = true;
            break;
          }
          mu = Math.abs(D(lll)) * (mu / (mu + Math.abs(E(lll))));
          smin = Math.min(smin, mu);
        }
      }
      if (conv) continue;
      oldll = ll;
      oldm = m;
      let shift = 0;
      if (!(n * tol * (smin / smax) <= Math.max(LS_EPS, 0.01 * tol))) {
        let sll: number;
        if (idir === 1) {
          sll = Math.abs(D(ll));
          shift = las2(D(m - 1), E(m - 1), D(m));
        } else {
          sll = Math.abs(D(m));
          shift = las2(D(ll), E(ll), D(ll + 1));
        }
        if (sll > 0 && (shift / sll) ** 2 < LS_EPS) shift = 0;
      }
      iter += m - ll;
      const mm = m - ll + 1;
      if (shift === 0) {
        let cs = 1, oldcs = 1, sn = 0, oldsn = 0, r = 0;
        if (idir === 1) {
          for (let i = ll; i <= m - 1; i++) {
            [cs, sn, r] = lartg(D(i) * cs, E(i));
            if (i > ll) e[i - 2] = oldsn * r;
            [oldcs, oldsn, d[i - 1]] = lartg(oldcs * r, D(i + 1) * sn);
            [w1[i - ll], w2[i - ll], w3[i - ll], w4[i - ll]] = [cs, sn, oldcs, oldsn];
          }
          const h = D(m) * cs;
          d[m - 1] = h * oldcs;
          e[m - 2] = h * oldsn;
          lasrRows(false, vt, nvt, ll - 1, mm, w1, w2);
          lasrRows(false, c, nc, ll - 1, mm, w3, w4);
          if (Math.abs(E(m - 1)) <= thresh) e[m - 2] = 0;
        } else {
          for (let i = m; i >= ll + 1; i--) {
            [cs, sn, r] = lartg(D(i) * cs, E(i - 1));
            if (i < m) e[i - 1] = oldsn * r;
            [oldcs, oldsn, d[i - 1]] = lartg(oldcs * r, D(i - 1) * sn);
            [w1[i - ll - 1], w2[i - ll - 1], w3[i - ll - 1], w4[i - ll - 1]] = [cs, -sn, oldcs, -oldsn];
          }
          const h = D(ll) * cs;
          d[ll - 1] = h * oldcs;
          e[ll - 1] = h * oldsn;
          lasrRows(true, vt, nvt, ll - 1, mm, w3, w4);
          lasrRows(true, c, nc, ll - 1, mm, w1, w2);
          if (Math.abs(E(ll)) <= thresh) e[ll - 1] = 0;
        }
      } else if (idir === 1) {
        let f = (Math.abs(D(ll)) - shift) * (fsign(1, D(ll)) + shift / D(ll)), g = E(ll);
        for (let i = ll; i <= m - 1; i++) {
          const [cosr, sinr, r] = lartg(f, g);
          if (i > ll) e[i - 2] = r;
          f = cosr * D(i) + sinr * E(i);
          e[i - 1] = cosr * E(i) - sinr * D(i);
          g = sinr * D(i + 1);
          d[i] = cosr * D(i + 1);
          const [cosl, sinl, r2] = lartg(f, g);
          d[i - 1] = r2;
          f = cosl * E(i) + sinl * D(i + 1);
          d[i] = cosl * D(i + 1) - sinl * E(i);
          if (i < m - 1) {
            g = sinl * E(i + 1);
            e[i] = cosl * E(i + 1);
          }
          [w1[i - ll], w2[i - ll], w3[i - ll], w4[i - ll]] = [cosr, sinr, cosl, sinl];
        }
        e[m - 2] = f;
        lasrRows(false, vt, nvt, ll - 1, mm, w1, w2);
        lasrRows(false, c, nc, ll - 1, mm, w3, w4);
        if (Math.abs(E(m - 1)) <= thresh) e[m - 2] = 0;
      } else {
        let f = (Math.abs(D(m)) - shift) * (fsign(1, D(m)) + shift / D(m)), g = E(m - 1);
        for (let i = m; i >= ll + 1; i--) {
          const [cosr, sinr, r] = lartg(f, g);
          if (i < m) e[i - 1] = r;
          f = cosr * D(i) + sinr * E(i - 1);
          e[i - 2] = cosr * E(i - 1) - sinr * D(i);
          g = sinr * D(i - 1);
          d[i - 2] = cosr * D(i - 1);
          const [cosl, sinl, r2] = lartg(f, g);
          d[i - 1] = r2;
          f = cosl * E(i - 1) + sinl * D(i - 1);
          d[i - 2] = cosl * D(i - 1) - sinl * E(i - 1);
          if (i > ll + 1) {
            g = sinl * E(i - 2);
            e[i - 3] = cosl * E(i - 2);
          }
          [w1[i - ll - 1], w2[i - ll - 1], w3[i - ll - 1], w4[i - ll - 1]] = [cosr, -sinr, cosl, -sinl];
        }
        e[ll - 1] = f;
        if (Math.abs(E(ll)) <= thresh) e[ll - 1] = 0;
        lasrRows(true, vt, nvt, ll - 1, mm, w3, w4);
        lasrRows(true, c, nc, ll - 1, mm, w1, w2);
      }
    }
  }
  // (singular values made positive, then dbdsqr's descending order, then dlasdq's ascending one, as the rows of vt
  // and c follow)
  const swapRows = (A: Float64Array, nc2: number, i: number, j: number) => {
    for (let col = 0; col < nc2; col++) [A[i * nc2 + col], A[j * nc2 + col]] = [A[j * nc2 + col], A[i * nc2 + col]];
  };
  for (let i = 0; i < n; i++) {
    if (d[i] === 0) d[i] = 0;
    if (d[i] < 0) {
      d[i] = -d[i];
      for (let col = 0; col < nvt; col++) vt[i * nvt + col] = -vt[i * nvt + col];
    }
  }
  for (let i = 1; i <= n - 1; i++) {
    let isub = 1, smin = d[0];
    for (let j = 2; j <= n + 1 - i; j++) if (d[j - 1] <= smin) [isub, smin] = [j, d[j - 1]];
    if (isub !== n + 1 - i) {
      d[isub - 1] = d[n - i];
      d[n - i] = smin;
      swapRows(vt, nvt, isub - 1, n - i);
      swapRows(c, nc, isub - 1, n - i);
    }
  }
  for (let i = 0; i < n; i++) {
    let isub = i, smin = d[i];
    for (let j = i + 1; j < n; j++) if (d[j] < smin) [isub, smin] = [j, d[j]];
    if (isub !== i) {
      d[isub] = d[i];
      d[i] = smin;
      swapRows(vt, nvt, isub, i);
      swapRows(c, nc, isub, i);
    }
  }
  return true;
}

// LAPACK's dlalsd on the n x n bidiagonal (d, e), lower when lower (rotated to upper first, B with it), and the
// row-major n x k B, overwritten by the solution: singular values s <= rcnd max(s) dropped (rcnd = rcond, or
// dlamch("E") when rcond <= 0 or rcond >= 1). Returns the rank, d becoming the singular values, descending; -1
// when the bidiagonal SVD doesn't converge. Past 25 (dlalsd's smlsiz) its divide and conquer's preparation: |d| at
// least eps, the bidiagonal split where |e| < eps, each block by the implicit QR
function lalsd(lower: boolean, n: number, d: Float64Array, e: Float64Array, B: Float64Array, k: number, rcond: number): number {
  const rcnd = rcond <= 0 || rcond >= 1 ? LS_EPS : rcond;
  if (n === 1) {
    if (d[0] === 0) {
      B.fill(0, 0, k);
      return 0;
    }
    lascl(B, d[0], 1, 0, k);
    d[0] = Math.abs(d[0]);
    return 1;
  }
  if (lower) {
    for (let i = 0; i < n - 1; i++) {
      const [cs, sn, r] = lartg(d[i], e[i]);
      d[i] = r;
      e[i] = sn * d[i + 1];
      d[i + 1] = cs * d[i + 1];
      rotRows(B, k, i, i + 1, cs, sn);
    }
  }
  let orgnrm = 0;
  for (let i = 0; i < n; i++) orgnrm = Math.max(orgnrm, Math.abs(d[i]), i < n - 1 ? Math.abs(e[i]) : 0);
  if (orgnrm === 0) {
    B.fill(0, 0, n * k);
    return 0;
  }
  lascl(d, orgnrm, 1);
  lascl(e, orgnrm, 1);
  // blocks [start, size]
  const blocks: [number, number][] = [];
  if (n <= 25) blocks.push([0, n]);
  else {
    for (let i = 0; i < n; i++) if (Math.abs(d[i]) < LS_EPS) d[i] = fsign(LS_EPS, d[i]);
    let st = 0;
    for (let i = 0; i < n - 1; i++) {
      if (Math.abs(e[i]) < LS_EPS || i === n - 2) {
        if (i < n - 2) blocks.push([st, i - st + 1]);
        else if (Math.abs(e[i]) >= LS_EPS) blocks.push([st, n - st]);
        else blocks.push([st, i - st + 1], [n - 1, 1]);
        st = i + 1;
      }
    }
  }
  const vts: Float64Array[] = [];
  for (const [st, sz] of blocks) {
    const vt = new Float64Array(sz * sz);
    for (let i = 0; i < sz; i++) vt[i * sz + i] = 1;
    vts.push(vt);
    if (sz > 1 && !bdsqr(sz, d.subarray(st, st + sz), e.subarray(st, st + sz - 1), vt, sz, B.subarray(st * k, (st + sz) * k), k)) return -1;
  }
  let big = 0;
  for (let i = 0; i < n; i++) big = Math.max(big, Math.abs(d[i]));
  const tol = rcnd * big;
  let rank = 0;
  for (let i = 0; i < n; i++) {
    if (Math.abs(d[i]) <= tol) B.fill(0, i * k, (i + 1) * k);
    else {
      lascl(B, d[i], 1, i * k, k);
      rank++;
    }
    d[i] = Math.abs(d[i]);
  }
  // (each block's solution V (V^T's transpose times B), summed from 0 in order, as dgemm)
  blocks.forEach(([st, sz], bi) => {
    if (sz === 1) return;
    const vt = vts[bi], y = B.slice(st * k, (st + sz) * k);
    for (let i = 0; i < sz; i++) {
      for (let col = 0; col < k; col++) {
        let t = 0;
        for (let l = 0; l < sz; l++) t += vt[l * sz + i] * y[l * k + col];
        B[(st + i) * k + col] = t;
      }
    }
  });
  lascl(d, 1, orgnrm);
  d.sort((x, y) => y - x);
  lascl(B, orgnrm, 1, 0, n * k);
  return rank;
}

// LAPACK's dlarf from the right: C = C (I - tau v v^T), C the rows r0..r1-1 and columns c0..c0+lv-1 of the
// column-major c (ld rows), v = [1, a[iv + st], a[iv + 2 st], ...] (lv elements); as larfLeft, its last nonzero
// element of v and last nonzero row of C first
function larfRight(a: Float64Array, iv: number, st: number, lv: number, tau: number, c: Float64Array, ld: number, r0: number, r1: number, c0: number): void {
  if (tau === 0) return;
  const v = lvec(a, iv, st, lv);
  while (lv > 0 && v[lv - 1] === 0) lv--;
  let lr = r1;
  for (; lr > r0; lr--) {
    let nz = false;
    for (let t = 0; t < lv; t++) if (c[(c0 + t) * ld + lr - 1] !== 0) { nz = true; break; }
    if (nz) break;
  }
  // (dgemv: w = C v, a column at a time; dger: C += w (-tau v)^T)
  const w = new Float64Array(Math.max(0, lr - r0));
  for (let t = 0; t < lv; t++) {
    const vt = v[t];
    for (let r = r0; r < lr; r++) w[r - r0] += vt * c[(c0 + t) * ld + r];
  }
  for (let t = 0; t < lv; t++) {
    const tv = -tau * v[t];
    for (let r = r0; r < lr; r++) c[(c0 + t) * ld + r] += w[r - r0] * tv;
  }
}

// dgebd2's upper bidiagonalization of the column-major M x N a (M >= N), in place: d (N), e (N - 1); H(i) = I -
// tq[i] v v^T with v = [1, a[i+1.., i]] (rows i..), G(i) = I - tp[i] v v^T with v = [1, a[i, i+2..]] (rows i+1..)
function gebd2(a: Float64Array, M: number, N: number) {
  const d = new Float64Array(N), e = new Float64Array(Math.max(0, N - 1));
  const tq = new Float64Array(N), tp = new Float64Array(Math.max(0, N - 1));
  for (let i = 0; i < N; i++) {
    pollInterrupt();
    const ii = i * M + i;
    tq[i] = larfg(a, ii, ii + 1, M - i - 1, 1);
    d[i] = a[ii];
    if (i < N - 1) {
      larfLeft(a, ii, 1, M - i, tq[i], a, M, i, i + 1, N);
      const ij = (i + 1) * M + i;
      tp[i] = larfg(a, ij, ij + M, N - i - 2, M);
      e[i] = a[ij];
      larfRight(a, ij, M, N - i - 1, tp[i], a, M, i + 1, M, i + 1);
    }
  }
  return { d, e, tq, tp };
}

// numpy.linalg.lstsq of the m x n A (row-major) and the m x k B (row-major): [x (n x k, row-major), the residual
// sums of squares (k: rows n.. of the transformed B, as dgelsd leaves them, when the rank is n and m > n, else 0),
// rank, s (min(m, n), descending)]. An A with an Inf or NaN is NumPy's LinAlgError
function gelsd(A: Float64Array, m: number, n: number, B0: Float64Array, k: number, rcond: number): [Float64Array, Float64Array, number, Float64Array] {
  const mn = Math.min(m, n), mx = Math.max(m, n);
  const x = new Float64Array(n * k), resid = new Float64Array(k), s = new Float64Array(mn);
  // (column-major B, max(m, n) rows, those past m zero, as NumPy's buffer)
  const b = new Float64Array(mx * k);
  for (let i = 0; i < m; i++) for (let j = 0; j < k; j++) b[j * mx + i] = B0[i * k + j];
  const finish = (rank: number) => {
    if (rank === n && m > n) {
      for (let j = 0; j < k; j++) {
        let t = 0;
        for (let i = n; i < m; i++) t += b[j * mx + i] * b[j * mx + i];
        resid[j] = t;
      }
    }
    return [x, resid, rank, s] as [Float64Array, Float64Array, number, Float64Array];
  };
  // (dgelsd's quick return: rank 0, B untouched)
  if (m === 0 || n === 0) return finish(0);
  let anrm = 0;
  for (let i = 0; i < m * n; i++) {
    const v = Math.abs(A[i]);
    if (!(v <= Number.MAX_VALUE)) linalgError("SVD did not converge in Linear Least Squares");
    anrm = Math.max(anrm, v);
  }
  if (anrm === 0) {
    b.fill(0);
    return finish(0);
  }
  const SMLNUM = LS_SAFMIN / (2 * LS_EPS), BIGNUM = 1 / SMLNUM;
  // (A column-major when m >= n, else A^T column-major, which is A's row-major copy)
  const a = m >= n ? new Float64Array(m * n) : Float64Array.from(A.subarray(0, m * n));
  if (m >= n) for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) a[j * m + i] = A[i * n + j];
  const iascl = anrm < SMLNUM ? 1 : anrm > BIGNUM ? 2 : 0;
  if (iascl) lascl(a, anrm, iascl === 1 ? SMLNUM : BIGNUM);
  // (dlange: a NaN in B makes bnrm NaN, then no scaling)
  let bnrm = 0;
  for (let j = 0; j < k && bnrm === bnrm; j++) for (let i = 0; i < m; i++) {
    const v = b[j * mx + i];
    if (v !== v) { bnrm = NaN; break; }
    bnrm = Math.max(bnrm, Math.abs(v));
  }
  const ibscl = bnrm > 0 && bnrm < SMLNUM ? 1 : bnrm > BIGNUM ? 2 : 0;
  if (ibscl) lascl(b, bnrm, ibscl === 1 ? SMLNUM : BIGNUM);
  // the reduction to the bidiagonal (d, e): W (column-major, M x N, M >= N) bidiagonalized; Q^T applied to B
  // (rows q0..), the solution's rows y then given by P y (and the LQ's Q^T)
  let W: Float64Array, M: number, N: number, lower = false, lq: Float64Array | null = null, lqTau: Float64Array | null = null;
  const mnthr = Math.floor(mn * 1.6);
  if (m >= n && m >= mnthr) {
    // (dgeqrf, dormqr: R's upper triangle, n x n)
    for (let j = 0; j < n; j++) {
      pollInterrupt();
      const dj = j * m + j, t = larfg(a, dj, dj + 1, m - j - 1, 1);
      if (j < n - 1) larfLeft(a, dj, 1, m - j, t, a, m, j, j + 1, n);
      larfLeft(a, dj, 1, m - j, t, b, mx, j, 0, k);
    }
    W = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i <= j; i++) W[j * n + i] = a[j * m + i];
    [M, N] = [n, n];
  } else if (m >= n) {
    [W, M, N] = [a, m, n];
  } else {
    // (A^T, n x m: dgelqf as dgeqrf of A^T, and dgebrd's lower bidiagonalization of A as the upper one of A^T,
    // with the same arithmetic)
    const at = a;
    if (n >= mnthr) {
      lqTau = new Float64Array(m);
      for (let j = 0; j < m; j++) {
        pollInterrupt();
        const dj = j * n + j;
        lqTau[j] = larfg(at, dj, dj + 1, n - j - 1, 1);
        if (j < m - 1) larfLeft(at, dj, 1, n - j, lqTau[j], at, n, j, j + 1, m);
      }
      lq = at;
      // (L = R^T, m x m, upper bidiagonalized)
      W = new Float64Array(m * m);
      for (let i = 0; i < m; i++) for (let j = 0; j <= i; j++) W[j * m + i] = at[i * n + j];
      [M, N] = [m, m];
    } else {
      [W, M, N, lower] = [at, n, m, true];
    }
  }
  const { d, e, tq, tp } = gebd2(W, M, N);
  // Q^T B: for the upper form H(0), H(1), ... on rows i..M-1; for the lower form A's H(i) are A^T's G(i), on rows
  // i+1..
  if (!lower) for (let i = 0; i < N; i++) larfLeft(W, i * M + i, 1, M - i, tq[i], b, mx, i, 0, k);
  else for (let i = 0; i < N - 1; i++) larfLeft(W, (i + 1) * M + i, M, N - i - 1, tp[i], b, mx, i + 1, 0, k);
  // the bidiagonal's least squares, on rows 0..N-1 of B, row-major
  const y = new Float64Array(N * k);
  for (let i = 0; i < N; i++) for (let j = 0; j < k; j++) y[i * k + j] = b[j * mx + i];
  const rank = lalsd(lower, N, d, e, y, k, rcond);
  if (rank < 0) linalgError("SVD did not converge in Linear Least Squares");
  // (the solution, column-major, n rows: y and zeros)
  const z = new Float64Array(n * k);
  for (let i = 0; i < N; i++) for (let j = 0; j < k; j++) z[j * n + i] = y[i * k + j];
  // P y: G(N-2), ..., G(0) (rows i+1..) for the upper form; A's G(i), A^T's H(i), m of them (rows i..) for the
  // lower one; then the LQ's Q^T: its H(m-1), ..., H(0) (rows j..)
  if (!lower) for (let i = N - 2; i >= 0; i--) larfLeft(W, (i + 1) * M + i, M, N - i - 1, tp[i], z, n, i + 1, 0, k);
  else for (let i = N - 1; i >= 0; i--) larfLeft(W, i * M + i, 1, M - i, tq[i], z, n, i, 0, k);
  if (lq && lqTau) for (let j = m - 1; j >= 0; j--) larfLeft(lq, j * n + j, 1, n - j, lqTau[j], z, n, j, 0, k);
  if (iascl && iascl === ibscl) lascl(z, anrm, bnrm);
  else {
    if (iascl) lascl(z, anrm, iascl === 1 ? SMLNUM : BIGNUM);
    if (ibscl) lascl(z, ibscl === 1 ? SMLNUM : BIGNUM, bnrm);
  }
  s.set(d);
  if (iascl) lascl(s, iascl === 1 ? SMLNUM : BIGNUM, anrm);
  for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) x[i * k + j] = z[j * n + i];
  // (the residual rows: rows n.. of B after Q^T, the QR's or the bidiagonalization's)
  return finish(rank);
}

// ------------------------------------------------------------------ symmetric eigenproblem (tred2 + tql2)

function symEig(A: Float64Array, n: number): [Float64Array, Float64Array] {
  const ws = wasmSymEig(A, n);
  if (ws === "noconv") linalgError("Eigenvalues did not converge");
  if (ws) {
    const { d, W } = ws;
    const order = Array.from(d.keys()).sort((x, y) => d[x] - d[y]);
    const w = new Float64Array(n), vec = new Float64Array(n * n);
    order.forEach((src, dst) => {
      w[dst] = d[src];
      for (let k = 0; k < n; k++) vec[k * n + dst] = W[src * n + k];
    });
    return [w, vec];
  }
  const V: number[][] = [];
  for (let i = 0; i < n; i++) V.push(Array.from(A.subarray(i * n, i * n + n)));
  const d = new Array(n).fill(0), e = new Array(n).fill(0);
  for (let j = 0; j < n; j++) d[j] = V[n - 1][j];
  // Householder reduction to tridiagonal form
  for (let i = n - 1; i > 0; i--) {
    let scale = 0, h = 0;
    for (let k = 0; k < i; k++) scale += Math.abs(d[k]);
    if (scale === 0) {
      e[i] = d[i - 1];
      for (let j = 0; j < i; j++) {
        d[j] = V[i - 1][j];
        V[i][j] = 0;
        V[j][i] = 0;
      }
    } else {
      for (let k = 0; k < i; k++) {
        d[k] /= scale;
        h += d[k] * d[k];
      }
      let f = d[i - 1];
      let g = Math.sqrt(h);
      if (f > 0) g = -g;
      e[i] = scale * g;
      h -= f * g;
      d[i - 1] = f - g;
      for (let j = 0; j < i; j++) e[j] = 0;
      for (let j = 0; j < i; j++) {
        f = d[j];
        V[j][i] = f;
        g = e[j] + V[j][j] * f;
        for (let k = j + 1; k <= i - 1; k++) {
          g += V[k][j] * d[k];
          e[k] += V[k][j] * f;
        }
        e[j] = g;
      }
      f = 0;
      for (let j = 0; j < i; j++) {
        e[j] /= h;
        f += e[j] * d[j];
      }
      const hh = f / (h + h);
      for (let j = 0; j < i; j++) e[j] -= hh * d[j];
      for (let j = 0; j < i; j++) {
        f = d[j];
        g = e[j];
        for (let k = j; k <= i - 1; k++) V[k][j] -= f * e[k] + g * d[k];
        d[j] = V[i - 1][j];
        V[i][j] = 0;
      }
    }
    d[i] = h;
  }
  for (let i = 0; i < n - 1; i++) {
    V[n - 1][i] = V[i][i];
    V[i][i] = 1;
    const h = d[i + 1];
    if (h !== 0) {
      for (let k = 0; k <= i; k++) d[k] = V[k][i + 1] / h;
      for (let j = 0; j <= i; j++) {
        let g = 0;
        for (let k = 0; k <= i; k++) g += V[k][i + 1] * V[k][j];
        for (let k = 0; k <= i; k++) V[k][j] -= g * d[k];
      }
    }
    for (let k = 0; k <= i; k++) V[k][i + 1] = 0;
  }
  for (let j = 0; j < n; j++) {
    d[j] = V[n - 1][j];
    V[n - 1][j] = 0;
  }
  V[n - 1][n - 1] = 1;
  e[0] = 0;
  // implicit QL
  for (let i = 1; i < n; i++) e[i - 1] = e[i];
  e[n - 1] = 0;
  let f = 0, tst1 = 0;
  const eps = 2 ** -52;
  for (let l = 0; l < n; l++) {
    tst1 = Math.max(tst1, Math.abs(d[l]) + Math.abs(e[l]));
    let m = l;
    while (m < n) {
      if (Math.abs(e[m]) <= eps * tst1) break;
      m++;
    }
    if (m > l) {
      let iter = 0;
      do {
        iter++;
        if (iter > 300) linalgError("Eigenvalues did not converge");
        let g = d[l];
        let p = (d[l + 1] - g) / (2 * e[l]);
        let r = hypot(p, 1);
        if (p < 0) r = -r;
        d[l] = e[l] / (p + r);
        d[l + 1] = e[l] * (p + r);
        const dl1 = d[l + 1];
        let h = g - d[l];
        for (let i = l + 2; i < n; i++) d[i] -= h;
        f += h;
        p = d[m];
        let c = 1, c2 = c, c3 = c;
        const el1 = e[l + 1];
        let s = 0, s2 = 0;
        for (let i = m - 1; i >= l; i--) {
          c3 = c2;
          c2 = c;
          s2 = s;
          g = c * e[i];
          h = c * p;
          r = hypot(p, e[i]);
          e[i + 1] = s * r;
          s = e[i] / r;
          c = p / r;
          p = c * d[i] - s * g;
          d[i + 1] = h + s * (c * g + s * d[i]);
          for (let k = 0; k < n; k++) {
            h = V[k][i + 1];
            V[k][i + 1] = s * V[k][i] + c * h;
            V[k][i] = c * V[k][i] - s * h;
          }
        }
        p = (-s * s2 * c3 * el1 * e[l]) / dl1;
        e[l] = s * p;
        d[l] = c * p;
      } while (Math.abs(e[l]) > eps * tst1);
    }
    d[l] = d[l] + f;
    e[l] = 0;
  }
  // ascending order, as LAPACK
  const order = d.map((_, i) => i).sort((x, y) => d[x] - d[y]);
  const w = new Float64Array(n), vec = new Float64Array(n * n);
  order.forEach((src, dst) => {
    w[dst] = d[src];
    for (let k = 0; k < n; k++) vec[k * n + dst] = V[k][src];
  });
  return [w, vec];
}

// eigh of a 2 x 2 symmetric matrix [[a, b], [b, c]] with a NaN or an Inf, as LAPACK's dsyevd (so NumPy's eigh) gives
// it, step by step (B112): dsyevd's scaling (max|entry| is NaN when any is, so nothing is scaled; else Inf, and
// the matrix is multiplied by sigma = rmax / Inf = 0: an Inf becomes NaN, every finite entry 0, and the eigenvalues
// are multiplied by 1 / sigma = Inf at the end); dsytrd, the identity at n = 2 (d = (a, c), e = b); dsteqr: b
// negligible (0, or the test with a NaN, false) leaves the diagonal and the identity, else one 2 x 2 rotation by
// dlaev2, whose NaN comparisons all fail (OpenBLAS's LAPACK, whose dlaev2 takes rt = |2b| sqrt(2) when |a - c| is
// NaN: NumPy's eigh([[nan, .5], [.5, 2.5]]) is (-sqrt(.5), sqrt(.5)), its vectors NaN); then the selection sort,
// which swaps only when d2 < d1. dsterf (eigvalsh, values): no test finds b negligible, a NaN being in the block
// (it has no b = 0 shortcut), and its 2 x 2 is dlae2 (dlaev2's eigenvalues) of a, sqrt(b^2) and c (b = 0 with
// a NaN on the diagonal gives (0, -0)), its sort dlasrt's, likewise swapping only when d2 < d1.
// a finite symmetric 2 x 2 as dsyevd scales it: anrm = dlansy's max, sigma = rmin / anrm below rmin = 2^-485 or
// rmax / anrm above rmax = 2^485, the triangle times sigma by dlascl, then symEig2, the eigenvalues times 1 / sigma
function symEig2Scaled(a: number, b: number, c: number, values = false): [Float64Array, Float64Array] {
  const [w, v] = symEig2Lapack(a, b, c, values);
  // (where LAPACK's eigenvalue of smaller magnitude has no correct digits (dlaev2 cancels it away: a graded rank-one
  // [[2^-750, 2^-540], [2^-540, 2^-330]], whose 0 it gives as 1.7e-226, so a wrong rank and pinv; or the second split
  // test drops an off-diagonal that decides it), the accurate small eigenvalue and the accurate vectors, together, so
  // pinv's V diag(1/w) V^T stays consistent. The large eigenvalue stays LAPACK's, NumPy's, correctly rounded where
  // the accurate one, a few ulps off, would cross DBL_MAX either way (Codex review of a8f83729). Both ascending, the
  // two compared at the small one's place: equal magnitudes, as +-sqrt(65), pair as they should. An accurate small
  // eigenvalue below 2^-1024 is kept too (a representable subnormal is never made 0); pinv's 1 / s then overflows,
  // with NumPy's warning, as the exact pseudoinverse does: [[0, 2^-512], [2^-512, 1]]'s has -2^1024)
  const acc = symEig2Accurate(a, b, c);
  if (acc === null) return [w, v];
  const [aw, av] = acc;
  const small = Math.abs(aw[1]) >= Math.abs(aw[0]) ? 0 : 1, big = 1 - small;
  let rw = w, rv = v;
  if (!(Math.abs(aw[small] - w[small]) <= 2 ** -40 * Math.abs(aw[small]))) {
    rw = new Float64Array(2);
    rw[small] = aw[small];
    rw[big] = w[big];
    rv = av;
  }
  // (the large eigenvalue near overflow, at or past 2^1023: correctly rounded, so DBL_MAX or Inf as the exact one
  // rounds, where LAPACK's few ulps can cross the edge either way: [[MAX/2, MAX/2], [MAX/2, 2^1023]]'s rounds to
  // DBL_MAX, 2^969 below the tie, where LAPACK gives Inf (NUMERIC review of 98116fd4))
  // (each eigenvalue so placed, ascending: the first (a + c - sqrt(...)) / 2, the second (a + c + sqrt(...)) / 2;
  // both, where both are near overflow, as +-lambda)
  for (const i of [0, 1]) {
    if (Math.abs(rw[i]) < 2 ** 1023 || rw[i] !== rw[i]) continue;
    // (only where LAPACK's value is on the wrong side of the edge: past it exactly, +-Inf; a finite value below it
    // stays LAPACK's, NumPy's, bit for bit; an Inf below it becomes the correctly placed finite value)
    const sign = i === 0 ? -1 : 1, past = pastOverflow2(a, b, c, sign);
    if (past === !Number.isFinite(rw[i])) continue;
    const e = past ? sign * Infinity : edgeEig2(a, b, c, sign);
    if (e !== null && e !== rw[i]) {
      rw = Float64Array.from(rw);
      rw[i] = e;
    }
  }
  return [rw, rv];
}

// a finite symmetric 2 x 2's eigensystem, accurate however graded or tiny its entries: the matrix scaled by a power of
// two to a largest entry near 1, LAPACK's dlaev2 there (no split tests): the large eigenvalue and its unit vector
// (cs, sn), accurate to a few ulps; the small eigenvalue as det over the large one, the determinant exact to about an
// ulp (each entry split into a mantissa and a power of two, Dekker's two-product, the products aligned), the quotient
// formed before any scaling back, so a subnormal result is rounded once; ascending, the vectors alike. null where it
// can't be formed (a zero matrix, a NaN or an Inf)
function symEig2Accurate(a: number, b: number, c: number): [Float64Array, Float64Array] | null {
  const m = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (!(m > 0 && Number.isFinite(m))) return null;
  const ex = (t: number) => (t === 0 ? 0 : Math.floor(Math.log2(Math.abs(t))));
  const k = -ex(m);
  const [rt1, , cs, sn] = dlaev2(ldexp(a, k), ldexp(b, k), ldexp(c, k));
  if (rt1 === 0 || !Number.isFinite(rt1)) return null;
  const [ea, eb, ec] = [ex(a), ex(b), ex(c)];
  const [p1, e1] = twoProduct(ldexp(a, -ea), ldexp(c, -ec)), [p2, e2] = twoProduct(ldexp(b, -eb), ldexp(b, -eb));
  const k1 = a === 0 || c === 0 ? -Infinity : ea + ec, k2 = b === 0 ? -Infinity : 2 * eb, E = Math.max(k1, k2);
  let rt2 = 0;
  if (E !== -Infinity) {
    const down = (t: number, kk: number) => (kk === -Infinity ? 0 : ldexp(t, kk - E));
    const det = (down(p1, k1) - down(p2, k2)) + (down(e1, k1) - down(e2, k2));
    // (det * 2^E / (rt1 * 2^-k): the quotient of the scaled values, then one scaling)
    rt2 = ldexp(det / rt1, E + k);
  }
  const big = ldexp(rt1, -k);
  // (dlaev2's columns: (cs, sn) for rt1, (-sn, cs) for rt2, as symEig2 lays them out)
  const w0 = big, w1 = rt2, v = [cs, -sn, sn, cs];
  if (w1 < w0) return [new Float64Array([w1, w0]), new Float64Array([v[1], v[0], v[3], v[2]])];
  return [new Float64Array([w0, w1]), new Float64Array(v)];
}

// a finite symmetric 2 x 2's eigenvalue (a + c + sign sqrt((a - c)^2 + 4 b^2)) / 2, correctly rounded to double
// (+-Inf past the overflow threshold 2^1024 - 2^970, ties to even), in
// double-double arithmetic (about 106 bits) on the matrix scaled by a power of two to a largest entry near 1, then
// rounded once against the threshold scaled alike. null where it can't be formed (a zero matrix, a NaN or an Inf)
function edgeEig2(a: number, b: number, c: number, sign: number): number | null {
  const m = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
  if (!(m > 0 && Number.isFinite(m))) return null;
  const k = -Math.floor(Math.log2(m));
  const [x, y, z] = [ldexp(a, k), ldexp(b, k), ldexp(c, k)];
  type DD = [number, number];
  const quick = (s: number, e: number): DD => { const h = s + e; return [h, e - (h - s)]; };
  const sum = (p: number, q: number): DD => { const s = p + q, bb = s - p; return [s, (p - (s - bb)) + (q - bb)]; };
  const add = (p: DD, q: DD): DD => { const [s, e] = sum(p[0], q[0]); return quick(s, e + p[1] + q[1]); };
  const mul = (p: DD, q: DD): DD => { const [h, e] = twoProduct(p[0], q[0]); return quick(h, e + p[0] * q[1] + p[1] * q[0]); };
  const sqrt = (p: DD): DD => {
    if (p[0] <= 0) return [0, 0];
    const r = Math.sqrt(p[0]), [h, e] = twoProduct(r, r);
    return quick(r, (p[0] - h - e + p[1]) / (2 * r));
  };
  const df = sum(x, -z), sm = sum(x, z);
  const d = sqrt(add(mul(df, df), mul([4 * y, 0], [y, 0])));
  const big = add(sm, [sign * d[0], sign * d[1]]);
  const half: DD = [big[0] / 2, big[1] / 2];
  // (|half| against the threshold 2^(1024+k) - 2^(970+k): at or past it, Inf; else round to double and scale back)
  // (past the threshold or not decided exactly, in integers: a root can sit nearer the threshold than double-double's
  // 106 bits resolve (2^-109 below it: Codex review of 186182ef))
  if (pastOverflow2(a, b, c, sign)) return sign > 0 ? Infinity : -Infinity;
  // (below it: the double-double value rounded, at most DBL_MAX in magnitude)
  const v = ldexp(half[0] + half[1], -k);
  return Number.isFinite(v) ? v : sign > 0 ? Number.MAX_VALUE : -Number.MAX_VALUE;
}

// whether (a + c + sign sqrt((a - c)^2 + 4 b^2)) / 2 is at or past +-(2^1024 - 2^970) (the overflow threshold, where
// it rounds to +-Inf), exactly: each double an integer times 2^-1074, so s = a + c, D = (a - c)^2 + 4 b^2 and the
// threshold T are integers in that scale; the root reaches sign T iff sqrt(D) >= sign (2T - s), i.e. 2T - s <= 0 or
// D >= (2T - s)^2 for the larger root, and alike for the smaller
function pastOverflow2(a: number, b: number, c: number, sign: number): boolean {
  const big = (x: number): bigint => {
    // (x * 2^1074 exactly: its bits' mantissa shifted by its exponent)
    const f = new Float64Array([x]), u = new BigUint64Array(f.buffer)[0];
    const e = Number((u >> 52n) & 0x7ffn), m = u & ((1n << 52n) - 1n);
    const v = e === 0 ? m : (m | (1n << 52n)) << BigInt(e - 1);
    return x < 0 ? -v : v;
  };
  const A = big(a), B = big(b), C = big(c), S = A + C, D = (A - C) * (A - C) + 4n * B * B;
  const T2 = 2n * ((1n << 2098n) - (1n << 2044n));
  const r = sign > 0 ? T2 - S : S + T2;  // (the larger root reaches T iff sqrt(D) >= 2T - s; the smaller reaches -T iff sqrt(D) >= s + 2T)
  return r <= 0n || D >= r * r;
}

function twoProduct(x: number, y: number): [number, number] {
  const split = (t: number) => {
    const u = 134217729 * t, hi = u - (u - t);
    return [hi, t - hi];
  };
  const p = x * y, [xh, xl] = split(x), [yh, yl] = split(y);
  return [p, xh * yh - p + xh * yl + xl * yh + xl * yl];
}

function symEig2Lapack(a: number, b: number, c: number, values = false): [Float64Array, Float64Array] {
  const anrm = Math.max(Math.abs(a), Math.abs(b), Math.abs(c)), rmin = 2 ** -485, rmax = 2 ** 485;
  const sigma = anrm > 0 && anrm < rmin ? rmin / anrm : anrm > rmax ? rmax / anrm : 1;
  if (sigma === 1) return symEig2(a, b, c, values);
  const x = new Float64Array([a, b, c]);
  // (where sigma would push a nonzero entry below the normal range, LAPACK's scaled entry, and so its eigenvalue,
  // loses precision: diag(1.1 * 2^1023, 2^-536)'s 2^-536 came back 1.1 times itself. That silent error isn't copied:
  // an exact power-of-two scaling instead, as before)
  if ([a, b, c].some((t) => t !== 0 && Math.abs(t * sigma) < 2 ** -1022)) {
    const k = rangeScale(x, rmin, rmax);
    const [w, v] = symEig2(x[0], x[1], x[2], values);
    if (k) for (let i = 0; i < 2; i++) w[i] = ldexp(w[i], -k);
    return [w, v];
  }
  lascl(x, 1, sigma);
  const [w, v] = symEig2(x[0], x[1], x[2], values);
  const r = 1 / sigma;
  w[0] *= r;
  w[1] *= r;
  return [w, v];
}

// LAPACK's dlaev2: the eigensystem of the symmetric [[a, b], [b, c]]: [rt1, rt2, cs1, sn1], rt1 the eigenvalue of larger
// absolute value, (cs1, sn1) its unit eigenvector
function dlaev2(a: number, b: number, c: number): [number, number, number, number] {
  const sm = a + c, df = a - c, adf = Math.abs(df), tb = b + b, ab = Math.abs(tb);
  const [acmx, acmn] = Math.abs(a) > Math.abs(c) ? [a, c] : [c, a];
  const rt = adf > ab ? adf * Math.sqrt(1 + (ab / adf) ** 2) : adf < ab ? ab * Math.sqrt(1 + (adf / ab) ** 2) : ab * Math.SQRT2;
  let rt1: number, rt2: number, sgn1: number;
  if (sm < 0) {
    rt1 = 0.5 * (sm - rt);
    sgn1 = -1;
    rt2 = (acmx / rt1) * acmn - (b / rt1) * b;
  } else if (sm > 0) {
    rt1 = 0.5 * (sm + rt);
    sgn1 = 1;
    rt2 = (acmx / rt1) * acmn - (b / rt1) * b;
  } else {
    rt1 = 0.5 * rt;
    rt2 = -0.5 * rt;
    sgn1 = 1;
  }
  const [cs, sgn2] = df >= 0 ? [df + rt, 1] : [df - rt, -1];
  let cs1: number, sn1: number;
  if (Math.abs(cs) > ab) {
    const ct = -tb / cs;
    sn1 = 1 / Math.sqrt(1 + ct * ct);
    cs1 = ct * sn1;
  } else if (ab === 0) {
    cs1 = 1;
    sn1 = 0;
  } else {
    const tn = -cs / tb;
    cs1 = 1 / Math.sqrt(1 + tn * tn);
    sn1 = tn * cs1;
  }
  if (sgn1 === sgn2) [cs1, sn1] = [-sn1, cs1];
  return [rt1, rt2, cs1, sn1];
}

// a finite symmetric 2 x 2 [[a, b], [b, c]] (the tridiagonal dsytrd leaves) as dsteqr solves it (dsterf for values
// only, eigvalsh's): the split test |b| <= sqrt|a| sqrt|c| eps (two 1 x 1 blocks: no scaling, no rotation); the
// block scaled into [ssfmin, ssfmax] by dlascl when its max is outside; the second split test on the scaled entries
// (dsteqr's b^2 <= eps^2 |a| |c| + safmin; dsterf's b^2 <= eps^2 |a c|); else dlaev2 (dsterf: dlae2 of sqrt(b^2)) and,
// for the vectors, the rotation of the identity (dlasr 'R', 'V': the columns [[c, -s], [s, c]]); the eigenvalues
// scaled back; then the selection sort into ascending order, the vectors alike
function symEig2(a: number, b: number, c: number, values = false): [Float64Array, Float64Array] {
  const eps = LS_EPS, eps2 = eps * eps, safmin = 2 ** -1022, ssfmax = Math.sqrt(1 / safmin) / 3, ssfmin = Math.sqrt(safmin) / eps2;
  let w0 = a, w1 = c, v = [1, 0, 0, 1];
  if (!(b === 0 || Math.abs(b) <= Math.sqrt(Math.abs(a)) * Math.sqrt(Math.abs(c)) * eps)) {
    const anorm = Math.max(Math.abs(a), Math.abs(b), Math.abs(c));
    const [to, iscale] = anorm > ssfmax ? [ssfmax, 1] : anorm < ssfmin ? [ssfmin, 2] : [anorm, 0];
    const x = new Float64Array([a, c, b]);
    if (iscale) lascl(x, anorm, to);
    const [d0, d1, e] = x;
    let r0 = d0, r1 = d1;
    if (values) {
      const e2 = e * e;
      if (!(e2 <= eps2 * Math.abs(d0 * d1))) [r0, r1] = dlaev2(d0, Math.sqrt(e2), d1);
    } else if (!(e * e <= eps2 * Math.abs(d0) * Math.abs(d1) + safmin)) {
      const [rt1, rt2, cs, sn] = dlaev2(d0, e, d1);
      [r0, r1] = [rt1, rt2];
      v = [cs, -sn, sn, cs];
    }
    const w = new Float64Array([r0, r1]);
    if (iscale) lascl(w, to, anorm);
    [w0, w1] = [w[0], w[1]];
  }
  if (w1 < w0) return [new Float64Array([w1, w0]), new Float64Array([v[1], v[0], v[3], v[2]])];
  return [new Float64Array([w0, w1]), new Float64Array(v)];
}

function symEig2Nonfinite(a: number, b: number, c: number, values = false): [number[], number[]] {
  const anrm = a !== a || b !== b || c !== c ? NaN : Infinity;
  const scaled = anrm === Infinity;
  if (scaled) {
    a *= 0;
    b *= 0;
    c *= 0;
  }
  let d1 = a, d2 = c;
  // Z, row-major
  let z = [1, 0, 0, 1];
  const eps = 2 ** -53;
  const tst = Math.abs(b);
  if (values) b = Math.sqrt(b * b);
  if (values || !(tst === 0 || tst <= Math.sqrt(Math.abs(a)) * Math.sqrt(Math.abs(c)) * eps)) {
    // (dlaev2(a, b, c): rt1, rt2 and the rotation (cs1, sn1); dlasr applies it to the identity's two columns)
    const sm = a + c, df = a - c, adf = Math.abs(df), tb = b + b, ab = Math.abs(tb);
    const [acmx, acmn] = Math.abs(a) > Math.abs(c) ? [a, c] : [c, a];
    let rt: number;
    if (adf > ab) rt = adf * Math.sqrt(1 + (ab / adf) * (ab / adf));
    else if (adf < ab) rt = ab * Math.sqrt(1 + (adf / ab) * (adf / ab));
    else rt = ab * Math.SQRT2;
    let rt1: number, rt2: number, sgn1: number;
    if (sm < 0) {
      rt1 = 0.5 * (sm - rt);
      sgn1 = -1;
      rt2 = (acmx / rt1) * acmn - (b / rt1) * b;
    } else if (sm > 0) {
      rt1 = 0.5 * (sm + rt);
      sgn1 = 1;
      rt2 = (acmx / rt1) * acmn - (b / rt1) * b;
    } else {
      rt1 = 0.5 * rt;
      rt2 = -0.5 * rt;
      sgn1 = 1;
    }
    let cs: number, sgn2: number;
    if (df >= 0) {
      cs = df + rt;
      sgn2 = 1;
    } else {
      cs = df - rt;
      sgn2 = -1;
    }
    let cs1: number, sn1: number;
    if (Math.abs(cs) > ab) {
      const ct = -tb / cs;
      sn1 = 1 / Math.sqrt(1 + ct * ct);
      cs1 = ct * sn1;
    } else if (ab === 0) {
      cs1 = 1;
      sn1 = 0;
    } else {
      const tn = -cs / tb;
      cs1 = 1 / Math.sqrt(1 + tn * tn);
      sn1 = tn * cs1;
    }
    if (sgn1 === sgn2) [cs1, sn1] = [-sn1, cs1];
    // (dlasr 'R', 'V', 'B' on columns 1, 2 of the identity: column 2 = c z2 - s z1, column 1 = s z2 + c z1)
    z = [sn1 * 0 + cs1 * 1, cs1 * 0 - sn1 * 1, sn1 * 1 + cs1 * 0, cs1 * 1 - sn1 * 0];
    d1 = rt1;
    d2 = rt2;
  }
  if (d2 < d1) {
    [d1, d2] = [d2, d1];
    z = [z[1], z[0], z[3], z[2]];
  }
  if (scaled) {
    d1 *= Infinity;
    d2 *= Infinity;
  }
  return [[d1, d2], z];
}

// ------------------------------------------------------------------ general eigenproblem (orthes + hqr2)

// Balancing, as LAPACK's dgebal with job 'B' does it: first a permutation P that moves rows
// and columns isolating an eigenvalue (all other entries in the active block zero) to the
// bottom and top, then a diagonal similarity D^-1 B D of the remaining block by powers of two
// (EISPACK balanc's iteration), both exact, making its rows and columns of comparable size.
// LAPACK's dgeev, so NumPy's eig, and MATLAB's eig balance by default; without it a badly
// scaled companion matrix loses its small eigenvalues ((x^2 + 1e20 x + 1)(x^2 + 3x + 2) gave 0
// for -1e-20).  A scaling that would take an entry out of [2^-1000, 2^1000], or a row's
// cumulative scale D[i] out of [2^-500, 2^500], is skipped, and at most BALANCE_SWEEPS sweeps are
// made.  (So unscaling the eigenvectors stays exact: hqr2's own overflow control keeps their
// entries below about 1/sqrt(eps), so times D[i] they stay finite, and they only lose bits below
// 2^-522 of the largest.)  Interrupts are polled at each row or column searched and scaled.  Returns B = D^-1 P' A P D, the permutation p (B's row k
// is A's row p[k], scaled) and D.
const BALANCE_SWEEPS = 100;
function balance(A: Float64Array, n: number): [Float64Array, Int32Array, Float64Array] {
  const B = Float64Array.from(A), D = new Float64Array(n).fill(1);
  const p = new Int32Array(n);
  for (let i = 0; i < n; i++) p[i] = i;
  const exchange = (i: number, j: number) => {
    if (i === j) return;
    for (let k = 0; k < n; k++) [B[k * n + i], B[k * n + j]] = [B[k * n + j], B[k * n + i]];
    for (let k = 0; k < n; k++) [B[i * n + k], B[j * n + k]] = [B[j * n + k], B[i * n + k]];
    [p[i], p[j]] = [p[j], p[i]];
  };
  let lo = 0, hi = n - 1;
  // (rows isolating an eigenvalue, to the bottom)
  for (let found = true; found && hi > 0;) {
    found = false;
    for (let j = hi; j >= 0; j--) {
      pollInterrupt();
      let zero = true;
      for (let k = lo; k <= hi; k++) if (k !== j && B[j * n + k] !== 0) { zero = false; break; }
      if (zero) {
        exchange(j, hi);
        hi--;
        found = true;
        break;
      }
    }
  }
  // (columns isolating one, to the top)
  for (let found = true; found && lo < hi;) {
    found = false;
    for (let j = lo; j <= hi; j++) {
      pollInterrupt();
      let zero = true;
      for (let k = lo; k <= hi; k++) if (k !== j && B[k * n + j] !== 0) { zero = false; break; }
      if (zero) {
        exchange(j, lo);
        lo++;
        found = true;
        break;
      }
    }
  }
  const HI = 2 ** 1000, LO = 2 ** -1000;
  for (let sweep = 0, again = true; again && sweep < BALANCE_SWEEPS; sweep++) {
    again = false;
    for (let i = lo; i <= hi; i++) {
      pollInterrupt();
      // (the norms over the active block; the scaling applies to the whole row and column)
      let c = 0, r = 0;
      for (let j = lo; j <= hi; j++) {
        if (j === i) continue;
        c += Math.abs(B[j * n + i]);
        r += Math.abs(B[i * n + j]);
      }
      if (c === 0 || r === 0) continue;
      const s = c + r;
      let f = 1, g = r / 2;
      while (c < g && f < HI) {
        f *= 2;
        c *= 4;
      }
      g = r * 2;
      while (c >= g && f > LO) {
        f /= 2;
        c /= 4;
      }
      if (f === 1 || (c + r) / f >= 0.95 * s) continue;
      // (the row's cumulative scale stays in [2^-500, 2^500])
      const Di = D[i] * f;
      if (Di > 2 ** 500 || Di < 2 ** -500) continue;
      // (column i is multiplied by f and row i divided by it: every entry must stay in range)
      let ok = true;
      for (let j = 0; j < n && ok; j++) {
        if (j === i) continue;
        const cv = Math.abs(B[j * n + i]) * f, rv = Math.abs(B[i * n + j]) / f;
        if (cv > HI || rv > HI || (cv !== 0 && cv < LO) || (rv !== 0 && rv < LO)) ok = false;
      }
      if (!ok) continue;
      D[i] = Di;
      again = true;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        B[j * n + i] *= f;
        B[i * n + j] /= f;
      }
    }
  }
  return [B, p, D];
}

// Eigenvalues and eigenvectors of the general matrix A, balanced first unless nobalance:
// [real parts, imaginary parts, the vectors as eigNormalize gives them].
function genEig(A: Float64Array, n: number, nobalance = false): [Float64Array, Float64Array, Float64Array] {
  if (nobalance) {
    const [d, e, V] = genEigCore(A, n);
    return eigNormalize(n, d, e, V);
  }
  const [B, p, D] = balance(A, n);
  const [d, e, W] = genEigCore(B, n);
  // (A's eigenvectors are P D times B's: exact, a permutation and powers of two)
  const V: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) V[p[k]][j] = W[k][j] * D[k];
  return eigNormalize(n, d, e, V);
}

function genEigCore(A: Float64Array, n: number): [number[], number[], number[][]] {
  const g = wasmGenEig(A, n);
  if (g === "noconv") linalgError("Eigenvalues did not converge");
  if (g) {
    const V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => g.W[j * n + i]));
    return [Array.from(g.d), Array.from(g.e), V];
  }
  const H: number[][] = [];
  for (let i = 0; i < n; i++) H.push(Array.from(A.subarray(i * n, i * n + n)));
  const V: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  const ort = new Array(n).fill(0);
  const d = new Array(n).fill(0), e = new Array(n).fill(0);
  // reduce to Hessenberg form (orthes)
  const low = 0, high = n - 1;
  for (let m = low + 1; m <= high - 1; m++) {
    let scale = 0;
    for (let i = m; i <= high; i++) scale += Math.abs(H[i][m - 1]);
    if (scale !== 0) {
      let h = 0;
      for (let i = high; i >= m; i--) {
        ort[i] = H[i][m - 1] / scale;
        h += ort[i] * ort[i];
      }
      let g = Math.sqrt(h);
      if (ort[m] > 0) g = -g;
      h -= ort[m] * g;
      ort[m] -= g;
      for (let j = m; j < n; j++) {
        let f = 0;
        for (let i = high; i >= m; i--) f += ort[i] * H[i][j];
        f /= h;
        for (let i = m; i <= high; i++) H[i][j] -= f * ort[i];
      }
      for (let i = 0; i <= high; i++) {
        let f = 0;
        for (let j = high; j >= m; j--) f += ort[j] * H[i][j];
        f /= h;
        for (let j = m; j <= high; j++) H[i][j] -= f * ort[j];
      }
      ort[m] = scale * ort[m];
      H[m][m - 1] = scale * g;
    }
  }
  for (let m = high - 1; m >= low + 1; m--) {
    if (H[m][m - 1] !== 0) {
      for (let i = m + 1; i <= high; i++) ort[i] = H[i][m - 1];
      for (let j = m; j <= high; j++) {
        let g = 0;
        for (let i = m; i <= high; i++) g += ort[i] * V[i][j];
        g = g / ort[m] / H[m][m - 1];
        for (let i = m; i <= high; i++) V[i][j] += g * ort[i];
      }
    }
  }
  // hqr2: real Schur form and eigenvectors
  let nn = n, N = nn - 1;
  const eps = 2 ** -52;
  // (the smallest number safely treated as negligible, as dlahqr's smlnum: safmin n / ulp)
  const smlnum = 2 ** -1022 * (n / eps);
  let exshift = 0, p = 0, q = 0, r = 0, s = 0, z = 0, t: number, w: number, x: number, y: number;
  let norm = 0;
  for (let i = 0; i < nn; i++) for (let j = Math.max(i - 1, 0); j < nn; j++) norm += Math.abs(H[i][j]);
  let iter = 0;
  let cdivr = 0, cdivi = 0;
  const cdiv = (xr: number, xi: number, yr: number, yi: number) => {
    let rr: number, dd: number;
    if (Math.abs(yr) > Math.abs(yi)) {
      rr = yi / yr;
      dd = yr + rr * yi;
      cdivr = (xr + rr * xi) / dd;
      cdivi = (xi - rr * xr) / dd;
    } else {
      rr = yr / yi;
      dd = yi + rr * yr;
      cdivr = (rr * xr + xi) / dd;
      cdivi = (rr * xi - xr) / dd;
    }
  };
  while (N >= low) {
    let l = N;
    while (l > low) {
      s = Math.abs(H[l - 1][l - 1]) + Math.abs(H[l][l]);
      // (both diagonal entries 0: the neighbouring subdiagonal entries, as dlahqr does, not the
      // whole matrix's norm, which split a balanced companion matrix at once and returned its 0
      // diagonal entry for -1e-12)
      if (s === 0) {
        if (l - 2 >= low) s += Math.abs(H[l - 1][l - 2]);
        if (l + 1 <= N) s += Math.abs(H[l + 1][l]);
      }
      if (H[l][l - 1] === 0) break; // (JAMA misses the zero matrix)
      if (Math.abs(H[l][l - 1]) < eps * s) {
        // (a small subdiagonal splits the matrix only if the product of the two off-diagonal
        // entries is negligible too: the Ahues-Tisseur test, LAPACK dlahqr's. Otherwise a
        // well-separated small eigenvalue is lost: [-1e20 -1; 1 0] gave 0 for -1e-20)
        const sub = Math.abs(H[l][l - 1]), sup = Math.abs(H[l - 1][l]);
        const ab = Math.max(sub, sup), ba = Math.min(sub, sup);
        const dg = Math.abs(H[l][l]), df = Math.abs(H[l - 1][l - 1] - H[l][l]);
        const aa = Math.max(dg, df), bb = Math.min(dg, df);
        const s2 = aa + ab;
        if (ba * (ab / s2) <= Math.max(smlnum, eps * (bb * (aa / s2)))) break;
      }
      l--;
    }
    if (l === N) {
      H[N][N] = H[N][N] + exshift;
      d[N] = H[N][N];
      e[N] = 0;
      N--;
      iter = 0;
    } else if (l === N - 1) {
      w = H[N][N - 1] * H[N - 1][N];
      p = (H[N - 1][N - 1] - H[N][N]) / 2;
      q = p * p + w;
      z = Math.sqrt(Math.abs(q));
      H[N][N] = H[N][N] + exshift;
      H[N - 1][N - 1] = H[N - 1][N - 1] + exshift;
      x = H[N][N];
      if (q >= 0) {
        z = p >= 0 ? p + z : p - z;
        d[N - 1] = x + z;
        d[N] = d[N - 1];
        if (z !== 0) d[N] = x - w / z;
        e[N - 1] = 0;
        e[N] = 0;
        x = H[N][N - 1];
        s = Math.abs(x) + Math.abs(z);
        p = x / s;
        q = z / s;
        r = Math.sqrt(p * p + q * q);
        p /= r;
        q /= r;
        for (let j = N - 1; j < nn; j++) {
          z = H[N - 1][j];
          H[N - 1][j] = q * z + p * H[N][j];
          H[N][j] = q * H[N][j] - p * z;
        }
        for (let i = 0; i <= N; i++) {
          z = H[i][N - 1];
          H[i][N - 1] = q * z + p * H[i][N];
          H[i][N] = q * H[i][N] - p * z;
        }
        for (let i = low; i <= high; i++) {
          z = V[i][N - 1];
          V[i][N - 1] = q * z + p * V[i][N];
          V[i][N] = q * V[i][N] - p * z;
        }
      } else {
        d[N - 1] = x + p;
        d[N] = x + p;
        e[N - 1] = z;
        e[N] = -z;
      }
      N -= 2;
      iter = 0;
    } else {
      x = H[N][N];
      y = 0;
      w = 0;
      if (l < N) {
        y = H[N - 1][N - 1];
        w = H[N][N - 1] * H[N - 1][N];
      }
      if (iter === 10) {
        exshift += x;
        for (let i = low; i <= N; i++) H[i][i] -= x;
        s = Math.abs(H[N][N - 1]) + Math.abs(H[N - 1][N - 2]);
        x = y = 0.75 * s;
        w = -0.4375 * s * s;
      }
      if (iter === 30) {
        s = (y - x) / 2;
        s = s * s + w;
        if (s > 0) {
          s = Math.sqrt(s);
          if (y < x) s = -s;
          s = x - w / ((y - x) / 2 + s);
          for (let i = low; i <= N; i++) H[i][i] -= s;
          exshift += s;
          x = y = w = 0.964;
        }
      }
      iter++;
      if (iter > 1000) linalgError("Eigenvalues did not converge");
      let m = N - 2;
      while (m >= l) {
        z = H[m][m];
        r = x - z;
        s = y - z;
        p = (r * s - w) / H[m + 1][m] + H[m][m + 1];
        q = H[m + 1][m + 1] - z - r - s;
        r = H[m + 2][m + 1];
        s = Math.abs(p) + Math.abs(q) + Math.abs(r);
        p /= s;
        q /= s;
        r /= s;
        if (m === l) break;
        if (Math.abs(H[m][m - 1]) * (Math.abs(q) + Math.abs(r)) < eps * (Math.abs(p) * (Math.abs(H[m - 1][m - 1]) + Math.abs(z) + Math.abs(H[m + 1][m + 1])))) break;
        m--;
      }
      for (let i = m + 2; i <= N; i++) {
        H[i][i - 2] = 0;
        if (i > m + 2) H[i][i - 3] = 0;
      }
      for (let k = m; k <= N - 1; k++) {
        const notlast = k !== N - 1;
        if (k !== m) {
          p = H[k][k - 1];
          q = H[k + 1][k - 1];
          r = notlast ? H[k + 2][k - 1] : 0;
          x = Math.abs(p) + Math.abs(q) + Math.abs(r);
          if (x === 0) continue;
          p /= x;
          q /= x;
          r /= x;
        }
        s = Math.sqrt(p * p + q * q + r * r);
        if (p < 0) s = -s;
        if (s !== 0) {
          if (k !== m) H[k][k - 1] = -s * x!;
          else if (l !== m) H[k][k - 1] = -H[k][k - 1];
          p += s;
          x = p / s;
          y = q / s;
          z = r / s;
          q /= p;
          r /= p;
          for (let j = k; j < nn; j++) {
            p = H[k][j] + q * H[k + 1][j];
            if (notlast) {
              p += r * H[k + 2][j];
              H[k + 2][j] -= p * z;
            }
            H[k][j] -= p * x;
            H[k + 1][j] -= p * y;
          }
          for (let i = 0; i <= Math.min(N, k + 3); i++) {
            p = x * H[i][k] + y * H[i][k + 1];
            if (notlast) {
              p += z * H[i][k + 2];
              H[i][k + 2] -= p * r;
            }
            H[i][k] -= p;
            H[i][k + 1] -= p * q;
          }
          for (let i = low; i <= high; i++) {
            p = x * V[i][k] + y * V[i][k + 1];
            if (notlast) {
              p += z * V[i][k + 2];
              V[i][k + 2] -= p * r;
            }
            V[i][k] -= p;
            V[i][k + 1] -= p * q;
          }
        }
      }
    }
  }
  // back substitution for the eigenvectors of the Schur form
  if (norm !== 0) {
    for (N = nn - 1; N >= 0; N--) {
      p = d[N];
      q = e[N];
      if (q === 0) {
        let l = N;
        H[N][N] = 1;
        for (let i = N - 1; i >= 0; i--) {
          w = H[i][i] - p;
          r = 0;
          for (let j = l; j <= N; j++) r += H[i][j] * H[j][N];
          if (e[i] < 0) {
            z = w;
            s = r;
          } else {
            l = i;
            if (e[i] === 0) H[i][N] = w !== 0 ? -r / w : -r / (eps * norm);
            else {
              x = H[i][i + 1];
              y = H[i + 1][i];
              q = (d[i] - p) * (d[i] - p) + e[i] * e[i];
              t = (x * s - z * r) / q;
              H[i][N] = t;
              H[i + 1][N] = Math.abs(x) > Math.abs(z) ? (-r - w * t) / x : (-s - y * t) / z;
            }
            t = Math.abs(H[i][N]);
            if (eps * t * t > 1) for (let j = i; j <= N; j++) H[j][N] /= t;
          }
        }
      } else if (q < 0) {
        let l = N - 1;
        if (Math.abs(H[N][N - 1]) > Math.abs(H[N - 1][N])) {
          H[N - 1][N - 1] = q / H[N][N - 1];
          H[N - 1][N] = -(H[N][N] - p) / H[N][N - 1];
        } else {
          cdiv(0, -H[N - 1][N], H[N - 1][N - 1] - p, q);
          H[N - 1][N - 1] = cdivr;
          H[N - 1][N] = cdivi;
        }
        H[N][N - 1] = 0;
        H[N][N] = 1;
        for (let i = N - 2; i >= 0; i--) {
          let ra = 0, sa = 0;
          for (let j = l; j <= N; j++) {
            ra += H[i][j] * H[j][N - 1];
            sa += H[i][j] * H[j][N];
          }
          w = H[i][i] - p;
          if (e[i] < 0) {
            z = w;
            r = ra;
            s = sa;
          } else {
            l = i;
            if (e[i] === 0) {
              cdiv(-ra, -sa, w, q);
              H[i][N - 1] = cdivr;
              H[i][N] = cdivi;
            } else {
              x = H[i][i + 1];
              y = H[i + 1][i];
              let vr = (d[i] - p) * (d[i] - p) + e[i] * e[i] - q * q;
              const vi = (d[i] - p) * 2 * q;
              if (vr === 0 && vi === 0) vr = eps * norm * (Math.abs(w) + Math.abs(q) + Math.abs(x) + Math.abs(y) + Math.abs(z));
              cdiv(x * r - z * ra + q * sa, x * s - z * sa - q * ra, vr, vi);
              H[i][N - 1] = cdivr;
              H[i][N] = cdivi;
              if (Math.abs(x) > Math.abs(z) + Math.abs(q)) {
                H[i + 1][N - 1] = (-ra - w * H[i][N - 1] + q * H[i][N]) / x;
                H[i + 1][N] = (-sa - w * H[i][N] - q * H[i][N - 1]) / x;
              } else {
                cdiv(-r - y * H[i][N - 1], -s - y * H[i][N], z, q);
                H[i + 1][N - 1] = cdivr;
                H[i + 1][N] = cdivi;
              }
            }
            t = Math.max(Math.abs(H[i][N - 1]), Math.abs(H[i][N]));
            if (eps * t * t > 1) for (let j = i; j <= N; j++) {
              H[j][N - 1] /= t;
              H[j][N] /= t;
            }
          }
        }
      }
    }
    for (let j = nn - 1; j >= low; j--) {
      for (let i = low; i <= high; i++) {
        z = 0;
        for (let k = low; k <= Math.min(j, high); k++) z += V[i][k] * H[k][j];
        V[i][j] = z;
      }
    }
  }
  return [d, e, V];
}

// complex eigenvectors: columns (re, im) pairs; normalize each to unit norm as LAPACK
function eigNormalize(n: number, d: number[], e: number[], V: number[][]): [Float64Array, Float64Array, Float64Array] {
  const wr = Float64Array.from(d), wi = Float64Array.from(e);
  const vecs = new Float64Array(2 * n * n); // interleaved complex, row-major
  for (let j = 0; j < n; j++) {
    if (wi[j] === 0) {
      let nrm = 0;
      for (let i = 0; i < n; i++) nrm = FD.v8hypot(nrm, V[i][j]);
      for (let i = 0; i < n; i++) vecs[2 * (i * n + j)] = nrm ? V[i][j] / nrm : V[i][j];
    } else if (wi[j] > 0) {
      let nrm = 0;
      for (let i = 0; i < n; i++) nrm = FD.v8hypot(nrm, V[i][j], V[i][j + 1]);
      // LAPACK makes the component of largest modulus real
      let big = 0, bi = 0;
      for (let i = 0; i < n; i++) {
        const mod = V[i][j] ** 2 + V[i][j + 1] ** 2;
        if (mod > big) {
          big = mod;
          bi = i;
        }
      }
      const [pr, pi] = [V[bi][j], -V[bi][j + 1]];
      const pm = FD.v8hypot(pr, pi);
      const [ur, ui] = pm ? [pr / pm, pi / pm] : [1, 0];
      for (let i = 0; i < n; i++) {
        const re = (V[i][j] * ur - V[i][j + 1] * ui) / nrm, im = (V[i][j] * ui + V[i][j + 1] * ur) / nrm;
        vecs[2 * (i * n + j)] = re;
        vecs[2 * (i * n + j) + 1] = im;
        vecs[2 * (i * n + j + 1)] = re;
        vecs[2 * (i * n + j + 1) + 1] = -im;
      }
      j++;
    }
  }
  return [wr, wi, vecs];
}

// ------------------------------------------------------------------ SVD (one-sided Jacobi)

// Golub-Kahan-Reinsch SVD of an m x n matrix with m >= n (Householder
// bidiagonalization, then implicit shifted QR on the bidiagonal), as JAMA's
// SingularValueDecomposition (public domain).  Returns U's columns, S, V's columns.
const SUBNORMAL = 2 ** -1022;

// Whether the kernel's SVD [U's columns, S, V's columns] of the m x n A (row-major) holds: A x = U (S (V^T x)) for two
// fixed vectors x, to 2^-30 |S| |x|_1 (O(m n), against the SVD's O(m n^2)). The kernel forms its reflections as this
// file did before the subnormal-norm ones; subnormals that arise only in the bidiagonalization (entries of 2^-536:
// 2.414 became 2.337, B112 review) give a non-orthogonal reflection and a wrong SVD, which fails this, and then the
// code below runs. A NaN or an Inf in A: the kernel's result as it was.
function svdHolds(A: Float64Array, m: number, n: number, [U, S, V]: [Float64Array[], Float64Array, Float64Array[]]): boolean {
  let smax = 0;
  for (let i = 0; i < A.length; i++) if (A[i] - A[i] !== 0) return true;
  for (let j = 0; j < n; j++) smax = Math.max(smax, Math.abs(S[j]));
  const y = new Float64Array(m), t = new Float64Array(n);
  for (let probe = 0; probe < 2; probe++) {
    let x1 = 0;
    const x = Float64Array.from({ length: n }, (_, j) => { const v = probe ? Math.cos(1 + 3 * j) : 1 / (1 + j); x1 += Math.abs(v); return v; });
    for (let j = 0; j < n; j++) {
      let d = 0;
      for (let i = 0; i < n; i++) d += V[j][i] * x[i];
      t[j] = d * S[j];
    }
    y.fill(0);
    for (let j = 0; j < n; j++) { const c = U[j], tj = t[j]; if (tj !== 0) for (let i = 0; i < m; i++) y[i] += c[i] * tj; }
    const tol = 2 ** -30 * smax * x1;
    for (let i = 0; i < m; i++) {
      let ax = 0;
      for (let j = 0; j < n; j++) ax += A[i * n + j] * x[j];
      if (!(Math.abs(ax - y[i]) <= tol)) return false;
    }
    // (and U and V orthonormal on x, whatever the singular values' scale: a wrong small block passes the residual
    // above, which scales with the largest (2^-551 entries beside 2^-30 ones: Vh 0.07 from orthogonal, B112 review);
    // U's columns of a 0 singular value left out, which svd() completes itself)
    for (const [Q, rows] of [[V, n], [U, m]] as [Float64Array[], number][]) {
      const q = new Float64Array(rows);
      for (let j = 0; j < n; j++) if (Q === V || S[j] !== 0) for (let i = 0; i < rows; i++) q[i] += Q[j][i] * x[j];
      for (let j = 0; j < n; j++) {
        if (Q === U && S[j] === 0) continue;
        let d = 0;
        for (let i = 0; i < rows; i++) d += Q[j][i] * q[i];
        if (!(Math.abs(d - x[j]) <= 2 ** -30 * x1)) return false;
      }
    }
  }
  return true;
}

// LAPACK's dlasv2: the SVD of the upper triangular [[f, g], [0, h]]: [ssmin, ssmax, snr, csr, snl, csl], with
// [[csl, snl], [-snl, csl]] [[f, g], [0, h]] [[csr, -snr], [snr, csr]] = diag(ssmax, ssmin), |ssmax| >= |ssmin|,
// each singular value to high relative accuracy
function dlasv2(f: number, g: number, h: number): number[] {
  const sign = (a: number, b: number) => (b < 0 || Object.is(b, -0) ? -Math.abs(a) : Math.abs(a));
  let ft = f, fa = Math.abs(ft), ht = h, ha = Math.abs(h);
  let pmax = 1;
  const swap = ha > fa;
  if (swap) {
    pmax = 3;
    [ft, ht] = [ht, ft];
    [fa, ha] = [ha, fa];
  }
  const gt = g, ga = Math.abs(gt);
  let ssmin: number, ssmax: number, clt: number, crt: number, slt: number, srt: number;
  if (ga === 0) {
    ssmin = ha;
    ssmax = fa;
    clt = 1;
    crt = 1;
    slt = 0;
    srt = 0;
  } else {
    let gasmal = true;
    ssmin = ssmax = clt = crt = slt = srt = 0;
    if (ga > fa) {
      pmax = 2;
      if (fa / ga < 2 ** -53) {
        gasmal = false;
        ssmax = ga;
        ssmin = ha > 1 ? fa / (ga / ha) : (fa / ga) * ha;
        clt = 1;
        slt = ht / gt;
        srt = 1;
        crt = ft / gt;
      }
    }
    if (gasmal) {
      const d = fa - ha;
      let l = d === fa ? 1 : d / fa;
      const m = gt / ft;
      let t = 2 - l;
      const mm = m * m, tt = t * t, s = Math.sqrt(tt + mm);
      const r = l === 0 ? Math.abs(m) : Math.sqrt(l * l + mm);
      const a = 0.5 * (s + r);
      ssmin = ha / a;
      ssmax = fa * a;
      if (mm === 0) t = l === 0 ? sign(2, ft) * sign(1, gt) : gt / sign(d, ft) + m / t;
      else t = (m / (s + t) + m / (r + l)) * (1 + a);
      l = Math.sqrt(t * t + 4);
      crt = 2 / l;
      srt = t / l;
      clt = (crt + srt * m) / a;
      slt = ((ht / ft) * srt) / a;
    }
  }
  const [csl, snl, csr, snr] = swap ? [srt, crt, slt, clt] : [clt, slt, crt, srt];
  const tsign = pmax === 1 ? sign(1, csr) * sign(1, csl) * sign(1, f) : pmax === 2 ? sign(1, snr) * sign(1, csl) * sign(1, g) : sign(1, snr) * sign(1, snl) * sign(1, h);
  return [sign(ssmin, tsign * sign(1, f) * sign(1, h)), sign(ssmax, tsign), snr, csr, snl, csl];
}

// LAPACK's dlartg (3.10's): [c, s, r] with [[c, s], [-s, c]] [f, g] = [r, 0]
function dlartg(f: number, g: number): [number, number, number] {
  const safmin = 2 ** -1022, safmax = 2 ** 1022, rtmin = 2 ** -511, rtmax = Math.sqrt(2 ** 1021);
  const f1 = Math.abs(f), g1 = Math.abs(g);
  if (g === 0) return [1, 0, f];
  if (f === 0) return [0, fsign(1, g), g1];
  if (f1 > rtmin && f1 < rtmax && g1 > rtmin && g1 < rtmax) {
    const d = Math.sqrt(f * f + g * g), r = fsign(d, f);
    return [f1 / d, g / r, r];
  }
  const u = Math.min(safmax, Math.max(safmin, f1, g1)), fs = f / u, gs = g / u;
  const d = Math.sqrt(fs * fs + gs * gs), r = fsign(d, f);
  return [Math.abs(fs) / d, gs / r, r * u];
}

// LAPACK's dlas2: the smaller singular value of [[f, g], [0, h]] (dbdsqr's shift)
function dlas2min(f: number, g: number, h: number): number {
  const fa = Math.abs(f), ga = Math.abs(g), ha = Math.abs(h);
  const fhmn = Math.min(fa, ha), fhmx = Math.max(fa, ha);
  if (fhmn === 0) return 0;
  if (ga < fhmx) {
    const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx, au = (ga / fhmx) ** 2;
    return fhmn * (2 / (Math.sqrt(as * as + au) + Math.sqrt(at * at + au)));
  }
  const au = fhmx / ga;
  if (au === 0) return (fhmn * fhmx) / ga;
  const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx;
  const c = 1 / (Math.sqrt(1 + (as * au) ** 2) + Math.sqrt(1 + (at * au) ** 2));
  const smin = fhmn * c * au;
  return smin + smin;
}

// LAPACK's dbdsqr on the n x n upper bidiagonal B (diagonal d, superdiagonal e[0 .. n-2], both overwritten): B =
// Q S P^T, d the singular values (descending, nonnegative), U's first n columns (U, nru rows: U[i][j]) times Q and
// V's (ncv rows) times P, so that U B V^T is kept. Its convergence tests are relative (the estimate of the smallest
// singular value of the remaining block, mu), and its sweeps without a shift (Demmel and Kahan's) where a shift
// would be lost against it: every singular value to high relative accuracy, as NumPy's dgesdd gives them through
// it (n <= 25). The QR iteration this file had (JAMA's) set to 0 any entry below 2^-966 + eps times its
// neighbours: a matrix with entries of 1e-300 beside 1 lost its small singular values, or their vectors (B112
// review). LinAlgError past dbdsqr's iteration limit (6 n^2 inner steps), as dgesdd's info > 0.
function dbdsqr(n: number, d: Float64Array, e: Float64Array, U: Float64Array[], nru: number, V: Float64Array[], ncv: number): void {
  // (1-based, as LAPACK's: D[1 .. n], E[1 .. n-1])
  const D = new Float64Array(n + 1), E = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) D[i + 1] = d[i];
  for (let i = 0; i + 1 < n; i++) E[i + 1] = e[i];
  // (columns j, j+1 (1-based j) of U or V rotated: x' = c x + s y, y' = c y - s x, as drot and dlasr do)
  const rot = (Q: Float64Array[], rows: number, j: number, c: number, s: number) => {
    for (let i = 0; i < rows; i++) {
      const row = Q[i], x = row[j - 1], y = row[j];
      row[j - 1] = c * x + s * y;
      row[j] = c * y - s * x;
    }
  };
  const eps = 2 ** -53, unfl = 2 ** -1022, maxitr = 6;
  const tol = Math.max(10, Math.min(100, eps ** -0.125)) * eps;
  const abs = Math.abs;
  if (n > 1) {
    let smax = 0, smin = 0;
    let sminoa = abs(D[1]);
    if (sminoa !== 0) {
      let mu = sminoa;
      for (let i = 2; i <= n; i++) {
        mu = abs(D[i]) * (mu / (mu + abs(E[i - 1])));
        sminoa = Math.min(sminoa, mu);
        if (sminoa === 0) break;
      }
    }
    sminoa = sminoa / Math.sqrt(n);
    const thresh = Math.max(tol * sminoa, maxitr * (n * (n * unfl)));
    const maxitdivn = maxitr * n;
    let iterdivn = 0, iter = -1, oldll = -1, oldm = -1, M = n, idir = 0;
    for (;;) {
      if (M <= 1) break;
      if (iter >= n) {
        iter -= n;
        iterdivn++;
        if (iterdivn >= maxitdivn) linalgError("SVD did not converge");
      }
      // (a negligible superdiagonal entry splits the matrix: the block [ll, M] is worked on)
      smax = abs(D[M]);
      let ll = 0;
      for (let lll = 1; lll <= M - 1; lll++) {
        const l = M - lll, abss = abs(D[l]), abse = abs(E[l]);
        if (abse <= thresh || abse === 0) {
          ll = l;
          break;
        }
        smax = Math.max(smax, abss, abse);
      }
      if (ll > 0) {
        E[ll] = 0;
        if (ll === M - 1) {
          M--;
          continue;
        }
      }
      ll++;
      if (ll === M - 1) {
        // (a 2 x 2 block: dlasv2)
        const [sigmn, sigmx, sinr, cosr, sinl, cosl] = dlasv2(D[M - 1], E[M - 1], D[M]);
        D[M - 1] = sigmx;
        E[M - 1] = 0;
        D[M] = sigmn;
        rot(V, ncv, M - 1, cosr, sinr);
        rot(U, nru, M - 1, cosl, sinl);
        M -= 2;
        continue;
      }
      // (chase the bulge from the larger end)
      if (ll > oldm || M < oldll) idir = abs(D[ll]) >= abs(D[M]) ? 1 : 2;
      let split = false;
      if (idir === 1) {
        if (abs(E[M - 1]) <= tol * abs(D[M])) {
          E[M - 1] = 0;
          continue;
        }
        let mu = abs(D[ll]);
        smin = mu;
        for (let l = ll; l <= M - 1 && !split; l++) {
          if (abs(E[l]) <= tol * mu) {
            E[l] = 0;
            split = true;
          } else {
            mu = abs(D[l + 1]) * (mu / (mu + abs(E[l])));
            smin = Math.min(smin, mu);
          }
        }
      } else {
        if (abs(E[ll]) <= tol * abs(D[ll])) {
          E[ll] = 0;
          continue;
        }
        let mu = abs(D[M]);
        smin = mu;
        for (let l = M - 1; l >= ll && !split; l--) {
          if (abs(E[l]) <= tol * mu) {
            E[l] = 0;
            split = true;
          } else {
            mu = abs(D[l]) * (mu / (mu + abs(E[l])));
            smin = Math.min(smin, mu);
          }
        }
      }
      if (split) continue;
      oldll = ll;
      oldm = M;
      // (the shift: 0 where it would be lost against the smallest singular value's estimate)
      let shift = 0;
      if (!(n * tol * (smin / smax) <= Math.max(eps, 0.01 * tol))) {
        const sll = idir === 1 ? abs(D[ll]) : abs(D[M]);
        shift = idir === 1 ? dlas2min(D[M - 1], E[M - 1], D[M]) : dlas2min(D[ll], E[ll], D[ll + 1]);
        if (sll > 0 && (shift / sll) ** 2 < eps) shift = 0;
      }
      iter += M - ll;
      if (shift === 0 && idir === 1) {
        let cs = 1, sn = 0, oldcs = 1, oldsn = 0, r = 0;
        for (let i = ll; i <= M - 1; i++) {
          [cs, sn, r] = dlartg(D[i] * cs, E[i]);
          if (i > ll) E[i - 1] = oldsn * r;
          [oldcs, oldsn, D[i]] = dlartg(oldcs * r, D[i + 1] * sn);
          rot(V, ncv, i, cs, sn);
          rot(U, nru, i, oldcs, oldsn);
        }
        const h = D[M] * cs;
        D[M] = h * oldcs;
        E[M - 1] = h * oldsn;
        if (abs(E[M - 1]) <= thresh) E[M - 1] = 0;
      } else if (shift === 0) {
        let cs = 1, sn = 0, oldcs = 1, oldsn = 0, r = 0;
        for (let i = M; i >= ll + 1; i--) {
          [cs, sn, r] = dlartg(D[i] * cs, E[i - 1]);
          if (i < M) E[i] = oldsn * r;
          [oldcs, oldsn, D[i]] = dlartg(oldcs * r, D[i - 1] * sn);
          rot(U, nru, i - 1, cs, -sn);
          rot(V, ncv, i - 1, oldcs, -oldsn);
        }
        const h = D[ll] * cs;
        D[ll] = h * oldcs;
        E[ll] = h * oldsn;
        if (abs(E[ll]) <= thresh) E[ll] = 0;
      } else if (idir === 1) {
        let f = (abs(D[ll]) - shift) * (fsign(1, D[ll]) + shift / D[ll]), g = E[ll];
        for (let i = ll; i <= M - 1; i++) {
          const [cosr, sinr, r] = dlartg(f, g);
          if (i > ll) E[i - 1] = r;
          f = cosr * D[i] + sinr * E[i];
          E[i] = cosr * E[i] - sinr * D[i];
          g = sinr * D[i + 1];
          D[i + 1] = cosr * D[i + 1];
          const [cosl, sinl, r2] = dlartg(f, g);
          D[i] = r2;
          f = cosl * E[i] + sinl * D[i + 1];
          D[i + 1] = cosl * D[i + 1] - sinl * E[i];
          if (i < M - 1) {
            g = sinl * E[i + 1];
            E[i + 1] = cosl * E[i + 1];
          }
          rot(V, ncv, i, cosr, sinr);
          rot(U, nru, i, cosl, sinl);
        }
        E[M - 1] = f;
        if (abs(E[M - 1]) <= thresh) E[M - 1] = 0;
      } else {
        let f = (abs(D[M]) - shift) * (fsign(1, D[M]) + shift / D[M]), g = E[M - 1];
        for (let i = M; i >= ll + 1; i--) {
          const [cosr, sinr, r] = dlartg(f, g);
          if (i < M) E[i] = r;
          f = cosr * D[i] + sinr * E[i - 1];
          E[i - 1] = cosr * E[i - 1] - sinr * D[i];
          g = sinr * D[i - 1];
          D[i - 1] = cosr * D[i - 1];
          const [cosl, sinl, r2] = dlartg(f, g);
          D[i] = r2;
          f = cosl * E[i - 1] + sinl * D[i - 1];
          D[i - 1] = cosl * D[i - 1] - sinl * E[i - 1];
          if (i > ll + 1) {
            g = sinl * E[i - 2];
            E[i - 2] = cosl * E[i - 2];
          }
          rot(U, nru, i - 1, cosr, -sinr);
          rot(V, ncv, i - 1, cosl, -sinl);
        }
        E[ll] = f;
        if (abs(E[ll]) <= thresh) E[ll] = 0;
      }
    }
  }
  // (nonnegative, V's column negated with its value; then dbdsqr's selection sort into descending order)
  for (let i = 1; i <= n; i++) {
    if (D[i] === 0) D[i] = 0;
    if (D[i] < 0) {
      D[i] = -D[i];
      for (let r = 0; r < ncv; r++) V[r][i - 1] = -V[r][i - 1];
    }
  }
  const swapCols = (Q: Float64Array[], rows: number, a: number, b: number) => {
    for (let r = 0; r < rows; r++) {
      const row = Q[r], t = row[a];
      row[a] = row[b];
      row[b] = t;
    }
  };
  for (let i = 1; i <= n - 1; i++) {
    let isub = 1, smin = D[1];
    for (let j = 2; j <= n + 1 - i; j++) {
      if (D[j] <= smin) {
        isub = j;
        smin = D[j];
      }
    }
    if (isub !== n + 1 - i) {
      D[isub] = D[n + 1 - i];
      D[n + 1 - i] = smin;
      swapCols(V, ncv, isub - 1, n - i);
      swapCols(U, nru, isub - 1, n - i);
    }
  }
  for (let i = 0; i < n; i++) d[i] = D[i + 1];
  for (let i = 0; i + 1 < n; i++) e[i] = E[i + 1];
}

function gkrSVD(Ain: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] {
  // (the WebAssembly kernel has the same operations as this code had before its subnormal-norm reflections, below:
  // a matrix with an entry below 2^-960 is done here. A subnormal norm then needs the reflections to cancel below
  // eps times entries that are all at least 2^-960, that is to exactly 0, which takes no reflection; but an entry
  // near 2^-1022, normal or not, can give one (B112 review: 2^-1022 entries, 2.414 became 3.166 on the kernel))
  let sub = false;
  for (let i = 0; i < Ain.length && !sub; i++) { const x = Math.abs(Ain[i]); sub = x !== 0 && x < 2 ** -960; }
  const r = sub ? null : wasmSVD(Ain, m, n);
  if (r === "noconv") linalgError("SVD did not converge");
  if (r && svdHolds(Ain, m, n, r)) return r;
  const A: Float64Array[] = [];
  for (let i = 0; i < m; i++) A.push(Ain.slice(i * n, i * n + n));
  const nu = Math.min(m, n);
  const s = new Float64Array(Math.min(m + 1, n));
  const U: Float64Array[] = Array.from({ length: m }, () => new Float64Array(nu));
  const V: Float64Array[] = Array.from({ length: n }, () => new Float64Array(n));
  const e = new Float64Array(n), work = new Float64Array(m);
  const nct = Math.min(m - 1, n), nrt = Math.max(0, Math.min(n - 2, m));
  for (let k = 0; k < Math.max(nct, nrt); k++) {
    if (k < nct) {
      for (let i = k; i < m; i++) work[i] = A[i][k];
      s[k] = nrm2(work, k, m - k, 1);
      if (s[k] !== 0 && s[k] < SUBNORMAL) {
        // (a subnormal norm has too few bits for x / |x| to be a unit vector, and the reflection made from it is not
        // orthogonal: [[1e-322, 5e-323], [5e-323, 1]] had 1.0009 for 1. So x / |x| is formed from x * 2^600, exact,
        // as dlarfg rescales a tiny column, and |x| rounded once: B112)
        for (let i = k; i < m; i++) work[i] = A[i][k] * 2 ** 600;
        let sc = nrm2(work, k, m - k, 1);
        if (A[k][k] < 0) sc = -sc;
        for (let i = k; i < m; i++) A[i][k] = work[i] / sc;
        A[k][k] += 1;
        s[k] = sc * 2 ** -600;
      } else if (s[k] !== 0) {
        if (A[k][k] < 0) s[k] = -s[k];
        for (let i = k; i < m; i++) A[i][k] /= s[k];
        A[k][k] += 1;
      }
      s[k] = -s[k];
    }
    for (let j = k + 1; j < n; j++) {
      if (k < nct && s[k] !== 0) {
        let t = 0;
        for (let i = k; i < m; i++) t += A[i][k] * A[i][j];
        t = -t / A[k][k];
        for (let i = k; i < m; i++) A[i][j] += t * A[i][k];
      }
      e[j] = A[k][j];
    }
    if (k < nct) for (let i = k; i < m; i++) U[i][k] = A[i][k];
    if (k < nrt) {
      e[k] = nrm2(e, k + 1, n - k - 1, 1);
      if (e[k] !== 0 && e[k] < SUBNORMAL) {
        // (the row's reflection likewise, from e * 2^600)
        for (let i = k + 1; i < n; i++) e[i] *= 2 ** 600;
        let sc = nrm2(e, k + 1, n - k - 1, 1);
        if (e[k + 1] < 0) sc = -sc;
        for (let i = k + 1; i < n; i++) e[i] /= sc;
        e[k + 1] += 1;
        e[k] = sc * 2 ** -600;
      } else if (e[k] !== 0) {
        if (e[k + 1] < 0) e[k] = -e[k];
        for (let i = k + 1; i < n; i++) e[i] /= e[k];
        e[k + 1] += 1;
      }
      e[k] = -e[k];
      if (k + 1 < m && e[k] !== 0) {
        for (let i = k + 1; i < m; i++) work[i] = 0;
        for (let j = k + 1; j < n; j++) for (let i = k + 1; i < m; i++) work[i] += e[j] * A[i][j];
        for (let j = k + 1; j < n; j++) {
          const t = -e[j] / e[k + 1];
          for (let i = k + 1; i < m; i++) A[i][j] += t * work[i];
        }
      }
      for (let i = k + 1; i < n; i++) V[i][k] = e[i];
    }
  }
  let p = Math.min(n, m + 1);
  if (nct < n) s[nct] = A[nct][nct];
  if (m < p) s[p - 1] = 0;
  if (nrt + 1 < p) e[nrt] = A[nrt][p - 1];
  e[p - 1] = 0;
  for (let j = nct; j < nu; j++) {
    for (let i = 0; i < m; i++) U[i][j] = 0;
    U[j][j] = 1;
  }
  for (let k = nct - 1; k >= 0; k--) {
    if (s[k] !== 0) {
      for (let j = k + 1; j < nu; j++) {
        let t = 0;
        for (let i = k; i < m; i++) t += U[i][k] * U[i][j];
        t = -t / U[k][k];
        for (let i = k; i < m; i++) U[i][j] += t * U[i][k];
      }
      for (let i = k; i < m; i++) U[i][k] = -U[i][k];
      U[k][k] = 1 + U[k][k];
      for (let i = 0; i < k - 1; i++) U[i][k] = 0;
    } else {
      for (let i = 0; i < m; i++) U[i][k] = 0;
      U[k][k] = 1;
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    if (k < nrt && e[k] !== 0) {
      for (let j = k + 1; j < nu; j++) {
        let t = 0;
        for (let i = k + 1; i < n; i++) t += V[i][k] * V[i][j];
        t = -t / V[k + 1][k];
        for (let i = k + 1; i < n; i++) V[i][j] += t * V[i][k];
      }
    }
    for (let i = 0; i < n; i++) V[i][k] = 0;
    V[k][k] = 1;
  }
  // (where the WebAssembly kernel does not run (it would at this size had no entry been below 2^-960), a graded
  // bidiagonal has LAPACK's dbdsqr: each singular value to high relative accuracy, and its vectors with it. The
  // iteration below sets an entry below 2^-966 + eps times its neighbours to 0, and its shifted sweeps keep a
  // small singular value only to about eps times the ratio of the largest entry to it: ([[t, 1, 0], [0, 1, 1],
  // [0, 0, 1]], t = -1e-300: column 0 of U S Vh was [-1/3, 1/3, -1/3] t; t = 3e-16, [0.992, 9e-5, 0.008] t; two
  // such blocks gave 0, 0; [[1, 0, 0], [0, t, t], [0, 0, t]] t, t for 1.618 t, 0.618 t: B112 review). Graded: a
  // nonzero entry below 2^-12 times the largest, so that what the iteration keeps is to 2^-40. So too a matrix
  // whose iteration ends with a 0 singular value while no diagonal entry is 0 (det B is not 0), from the start
  // again. Other matrices keep the iteration's bits (Octave's pinv([1 2; 2 4]), with a 0 on the diagonal, to the
  // last bit); where the kernel runs, its own (both modes give the same); a NaN or an Inf, the iteration's)
  let finite = m >= n && p === n && (sub || !svdKernelSize(m, n)), graded = false, big = 0;
  for (let i = 0; i < p && finite; i++) {
    finite = s[i] - s[i] === 0 && e[i] - e[i] === 0;
    big = Math.max(big, Math.abs(s[i]), Math.abs(e[i]));
  }
  for (let i = 0; i < p && finite && !graded; i++) {
    const a = Math.abs(s[i]), b = Math.abs(e[i]);
    graded = (a !== 0 && a < 2 ** -12 * big) || (b !== 0 && b < 2 ** -12 * big);
  }
  const start = finite && !graded && s.subarray(0, n).every((x) => x !== 0) ? [s.slice(), e.slice(), U.map((r) => r.slice()), V.map((r) => r.slice())] as const : null;
  if (graded) {
    dbdsqr(n, s, e, U, m, V, n);
    p = 0;
  }
  const pp = p - 1, eps = 2 ** -52, tiny = 2 ** -966;
  let iter = 0;
  while (p > 0) {
    let k: number, kase: number;
    for (k = p - 2; k >= -1; k--) {
      if (k === -1) break;
      if (Math.abs(e[k]) <= tiny + eps * (Math.abs(s[k]) + Math.abs(s[k + 1]))) {
        e[k] = 0;
        break;
      }
    }
    // (a 2 x 2 block [[s0, e0], [0, s1]] at the end whose nonzero diagonal entry the test below would set to 0 (below
    // eps |e0|) is done by LAPACK's dlasv2, as dbdsqr does a 2 x 2: that singular value keeps its relative accuracy
    // ([[1e-310, 0], [1e-310, 1]] gave 0 for 1e-310, with a third column too: B112 review). Where the WebAssembly
    // kernel could run instead (m n^2 >= 2000), only below the test's absolute part (2^-966), so that matrices it
    // gives the same bits for still get them)
    if (k === p - 3 && p >= 2) {
      const j = p - 2, ej = Math.abs(e[j]);
      const tj = ej + (j !== k + 1 ? Math.abs(e[j - 1]) : 0), tj1 = Math.abs(e[p - 1]) + ej;
      const lost = (x: number, t: number) => x !== 0 && Math.abs(x) <= tiny + eps * t && (m * n * n < 2000 || Math.abs(x) <= tiny);
      if (lost(s[j], tj) || lost(s[j + 1], tj1)) {
        const [ssmin, ssmax, snr, csr, snl, csl] = dlasv2(s[j], e[j], s[j + 1]);
        for (let i = 0; i < m; i++) {
          const u0 = U[i][j], u1 = U[i][j + 1];
          U[i][j] = csl * u0 + snl * u1;
          U[i][j + 1] = -snl * u0 + csl * u1;
        }
        for (let i = 0; i < n; i++) {
          const v0 = V[i][j], v1 = V[i][j + 1];
          V[i][j] = csr * v0 + snr * v1;
          V[i][j + 1] = -snr * v0 + csr * v1;
        }
        s[j] = ssmax;
        s[j + 1] = ssmin;
        e[j] = 0;
        continue;
      }
    }
    if (k === p - 2) kase = 4;
    else {
      let ks: number;
      for (ks = p - 1; ks >= k; ks--) {
        if (ks === k) break;
        const t = (ks !== p ? Math.abs(e[ks]) : 0) + (ks !== k + 1 ? Math.abs(e[ks - 1]) : 0);
        if (Math.abs(s[ks]) <= tiny + eps * t) {
          s[ks] = 0;
          break;
        }
      }
      if (ks === k) kase = 3;
      else if (ks === p - 1) kase = 1;
      else {
        kase = 2;
        k = ks;
      }
    }
    k++;
    if (++iter > 75 * n + 1000) linalgError("SVD did not converge");
    if (kase === 1) {
      let f = e[p - 2];
      e[p - 2] = 0;
      for (let j = p - 2; j >= k; j--) {
        let t = hypot(s[j], f);
        const cs = s[j] / t, sn = f / t;
        s[j] = t;
        if (j !== k) {
          f = -sn * e[j - 1];
          e[j - 1] = cs * e[j - 1];
        }
        for (let i = 0; i < n; i++) {
          t = cs * V[i][j] + sn * V[i][p - 1];
          V[i][p - 1] = -sn * V[i][j] + cs * V[i][p - 1];
          V[i][j] = t;
        }
      }
    } else if (kase === 2) {
      let f = e[k - 1];
      e[k - 1] = 0;
      for (let j = k; j < p; j++) {
        let t = hypot(s[j], f);
        const cs = s[j] / t, sn = f / t;
        s[j] = t;
        f = -sn * e[j];
        e[j] = cs * e[j];
        for (let i = 0; i < m; i++) {
          t = cs * U[i][j] + sn * U[i][k - 1];
          U[i][k - 1] = -sn * U[i][j] + cs * U[i][k - 1];
          U[i][j] = t;
        }
      }
    } else if (kase === 3) {
      const scale = Math.max(Math.abs(s[p - 1]), Math.abs(s[p - 2]), Math.abs(e[p - 2]), Math.abs(s[k]), Math.abs(e[k]));
      const sp = s[p - 1] / scale, spm1 = s[p - 2] / scale, epm1 = e[p - 2] / scale, sk = s[k] / scale, ek = e[k] / scale;
      const b = ((spm1 + sp) * (spm1 - sp) + epm1 * epm1) / 2, c = sp * epm1 * (sp * epm1);
      let shift = 0;
      if (b !== 0 || c !== 0) {
        shift = Math.sqrt(b * b + c);
        if (b < 0) shift = -shift;
        shift = c / (b + shift);
      }
      let f = (sk + sp) * (sk - sp) + shift, g = sk * ek;
      for (let j = k; j < p - 1; j++) {
        let t = hypot(f, g);
        let cs = f / t, sn = g / t;
        if (j !== k) e[j - 1] = t;
        f = cs * s[j] + sn * e[j];
        e[j] = cs * e[j] - sn * s[j];
        g = sn * s[j + 1];
        s[j + 1] = cs * s[j + 1];
        for (let i = 0; i < n; i++) {
          t = cs * V[i][j] + sn * V[i][j + 1];
          V[i][j + 1] = -sn * V[i][j] + cs * V[i][j + 1];
          V[i][j] = t;
        }
        t = hypot(f, g);
        cs = f / t;
        sn = g / t;
        s[j] = t;
        f = cs * e[j] + sn * s[j + 1];
        s[j + 1] = -sn * e[j] + cs * s[j + 1];
        g = sn * e[j + 1];
        e[j + 1] = cs * e[j + 1];
        if (j < m - 1) for (let i = 0; i < m; i++) {
          t = cs * U[i][j] + sn * U[i][j + 1];
          U[i][j + 1] = -sn * U[i][j] + cs * U[i][j + 1];
          U[i][j] = t;
        }
      }
      e[p - 2] = f;
    } else {
      if (s[k] <= 0) {
        s[k] = s[k] < 0 ? -s[k] : 0;
        for (let i = 0; i <= pp; i++) V[i][k] = -V[i][k];
      }
      while (k < pp) {
        if (s[k] >= s[k + 1]) break;
        let t = s[k];
        s[k] = s[k + 1];
        s[k + 1] = t;
        if (k < n - 1) for (let i = 0; i < n; i++) {
          t = V[i][k + 1];
          V[i][k + 1] = V[i][k];
          V[i][k] = t;
        }
        if (k < m - 1) for (let i = 0; i < m; i++) {
          t = U[i][k + 1];
          U[i][k + 1] = U[i][k];
          U[i][k] = t;
        }
        k++;
      }
      iter = 0;
      p--;
    }
  }
  if (start && s.subarray(0, n).some((x) => x === 0)) {
    s.set(start[0]);
    e.set(start[1]);
    start[2].forEach((r, i) => U[i].set(r));
    start[3].forEach((r, i) => V[i].set(r));
    dbdsqr(n, s, e, U, m, V, n);
  }
  // as columns
  const Ucols = Array.from({ length: nu }, (_, j) => Float64Array.from({ length: m }, (_, i) => U[i][j]));
  const Vcols = Array.from({ length: n }, (_, j) => Float64Array.from({ length: n }, (_, i) => V[i][j]));
  return [Ucols, s.slice(0, n), Vcols];
}

function svd(A: Float64Array, m: number, n: number): [Float64Array, Float64Array, Float64Array] {
  // work on the transpose when m < n, so that the matrix is tall
  const trans = m < n;
  const [M, N] = trans ? [n, m] : [m, n];
  let T = A;
  if (trans) {
    T = new Float64Array(M * N);
    for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) T[j * N + i] = A[i * n + j];
  }
  // a tall matrix: QR first, then the SVD of the small R (U = Q U_R)
  let Wcols: Float64Array[], S: Float64Array, Vcols: Float64Array[];
  if (M > N + N / 2) {
    const [Q, R] = qr(T, M, N, false);
    const [Wr, Sr, Vr] = gkrSVD(R, N, N);
    // U = Q W, by matmul when it pays (the same sums in the same order)
    const G = gemmBuffers(M, N, N);
    if (G) {
      G.a.set(Q);
      for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) G.b[k * N + j] = Wr[j][k];
      G.run();
      Wcols = Wr.map((_, j) => {
        const u = new Float64Array(M);
        for (let i = 0, t = j; i < M; i++, t += N) u[i] = G.c[t];
        return u;
      });
    } else Wcols = Wr.map((col) => {
      const u = new Float64Array(M);
      for (let i = 0; i < M; i++) {
        let sum = 0;
        for (let k = 0; k < N; k++) sum += Q[i * N + k] * col[k];
        u[i] = sum;
      }
      return u;
    });
    S = Sr;
    Vcols = Vr;
  } else [Wcols, S, Vcols] = gkrSVD(T, M, N);
  // descending singular values
  const order = Array.from(S.keys()).sort((a, b) => S[b] - S[a]);
  const So = Float64Array.from(order.map((i) => S[i]));
  const Uo = new Float64Array(M * N), Vo = new Float64Array(N * N);
  order.forEach((src, dst) => {
    for (let i = 0; i < M; i++) Uo[i * N + dst] = Wcols[src][i];
    for (let i = 0; i < N; i++) Vo[i * N + dst] = Vcols[src][i];
  });
  // complete zero columns of U to an orthonormal set (each unit vector orthogonalized twice against the columns
  // kept: once, it is orthogonal only to about eps / its residual's norm, 1.8e-8 when e_0 was nearly in their span:
  // B105 #7; twice is enough)
  for (let j = 0; j < N; j++) {
    if (So[j] > 0) continue;
    for (let e = 0; e < M; e++) {
      const col = new Float64Array(M);
      col[e] = 1;
      for (let pass = 0; pass < 2; pass++) for (let k = 0; k < N; k++) {
        if (k === j || (So[k] === 0 && k > j)) continue;
        let dot = 0;
        for (let i = 0; i < M; i++) dot += Uo[i * N + k] * col[i];
        for (let i = 0; i < M; i++) col[i] -= dot * Uo[i * N + k];
      }
      let nrm = 0;
      for (let i = 0; i < M; i++) nrm = FD.v8hypot(nrm, col[i]);
      if (nrm > 1e-8) {
        for (let i = 0; i < M; i++) Uo[i * N + j] = col[i] / nrm;
        break;
      }
    }
  }
  return trans ? [Vo, So, Uo] : [Uo, So, Vo];
}

// ------------------------------------------------------------------ the module

newBuiltinModule("_nplinalg", (m) => {
  // (numpy's import: where the host has an idle moment, it compiles engine/nd's module ahead)
  ndRequestWarm();
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  fn("set_error", (cls: any) => ((globalThis as any).__npLinAlgError = cls, null));
  fn("wasm", () => wasmKernels());
  // whether every element of the float64 array a (any shape) is finite: svd's refusal of a NaN or an Inf, a loop
  // rather than np.isfinite's temporary array
  fn("allfinite", (a: NDArray) => {
    const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
    const d = c.data, n = a.size;
    for (let i = 0; i < n; i++) if (d[i] - d[i] !== 0) return false;
    return true;
  });
  // svd of an m x n matrix with an Inf and no NaN, as NumPy 2.5.1's: (U, S, V^T), or S alone. dgesdd scales it by 0
  // (NaN at each Inf, 0 elsewhere), so its results are the Infs' pattern's: S all NaN, and its factors, followed
  // through LAPACK's steps, where they are known: Infs on the diagonal only (min(m, n) <= 25, so dbdsqr's sort, and
  // dgebrd's lower bidiagonal for m < n < 11 m / 6 not involved) give permutations by that sort, which compares NaN
  // false (for min(m, n) >= 3 an Inf first is LinAlgError: dbdsqr doesn't converge, or NumPy doesn't return); a
  // 2 x 2 whose Infs are in its first column, below the diagonal too (a NaN reflection that the zero column 2 is
  // spared by dlarf), Vh the swap and U NaN; a row or a column, U = +-1 or Vh = 1 (dbdsdc's n = 1, the sign the
  // reflection's NaN's), the other NaN; any other 2 x 2 NaN factors. Elsewhere NumPy's factors are NaN in places,
  // or it raises: LinAlgError, as before (B112)
  fn("svd_inf", (a: NDArray, full: any, uv: any) => {
    // U is r x ur and V^T vr x c: the full factors only where they are asked for (the reduced ones of a 1 x n
    // are 1 x 1 and 1 x n, not n x n: B112). Admitted before anything is allocated: mat's two copies, the
    // factors and the outputs
    const [r0, c0] = dims(a), k0 = Math.min(r0, c0);
    const ur = full ? r0 : k0, vr = full ? c0 : k0;
    work(2 * r0 * c0 + 2 * k0 + (uv ? 2 * (r0 * ur + vr * c0) : 0), "svd");
    const [A, r, c] = mat(a);
    const k = Math.min(r, c), S = new Float64Array(k).fill(NaN);
    if (!uv) return out(S, [k]);
    const inf = (i: number, j: number) => !(A[i * c + j] - A[i * c + j] === 0);
    let off = false;
    for (let i = 0; i < r && !off; i++) for (let j = 0; j < c && !off; j++) off = i !== j && inf(i, j);
    const U = new Float64Array(r * ur), V = new Float64Array(vr * c);
    if (!off) {
      if (k > 25 || (r < c && c < Math.floor((r * 11) / 6)) || (k >= 3 && inf(0, 0))) linalgError("SVD did not converge");
      const z = Array.from({ length: k }, (_, i) => !inf(i, i)), p = Array.from({ length: k }, (_, i) => i);
      for (let i = 0; i < k - 1; i++) {
        let j = 0;
        if (z[0]) for (let t = 1; t < k - i; t++) if (z[t]) j = t;
        const e = k - 1 - i;
        [z[j], z[e]] = [z[e], z[j]];
        [p[j], p[e]] = [p[e], p[j]];
      }
      if (full) for (let i = k; i < r; i++) U[i * r + i] = 1;
      if (full) for (let i = k; i < c; i++) V[i * c + i] = 1;
      p.forEach((src, t) => (U[src * ur + t] = V[t * c + src] = 1));
      if (k === 1) U[0] = -1;
    } else if (r === 2 && c === 2) {
      U.fill(NaN);
      if (inf(1, 0) && !inf(0, 1) && !inf(1, 1)) V.set([0, 1, 1, 0]);
      else V.fill(NaN);
    } else if (r === 1) {
      U[0] = inf(0, 0) ? 1 : -1;
      V.fill(NaN);
    } else if (c === 1) {
      U.fill(NaN);
      V[0] = 1;
    } else linalgError("SVD did not converge");
    return tuple([out(U, [r, ur]), out(S, [k]), out(V, [vr, c])]);
  });
  fn("wasm_fma", () => wasmFusedFMA());
  fn("det", (a: NDArray) => {
    // (mat's two copies, LU's working copy and WebAssembly's; on engine/nd, A as contiguous float64, A and the
    // work in the module's memory, and its scratch)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "det");
    const L = detLU(a, r0, nd, "det"), r = r0;
    // as numpy/linalg/umath_linalg.cpp: sign * exp(sum of log|u_ii|)
    let sign = L.sign, logdet = 0;
    for (let i = 0; i < r; i++) {
      const v = L.d[i * L.s];
      if (v === 0) return 0;
      if (v < 0) sign = -sign;
      logdet += glibcLog(Math.abs(v));
    }
    return sign * glibcExp(logdet);
  });
  fn("slogdet", (a: NDArray) => {
    // (as det's)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "slogdet");
    const L = detLU(a, r0, nd, "slogdet"), r = r0;
    let sign = L.sign, logdet = 0;
    for (let i = 0; i < r; i++) {
      const v = L.d[i * L.s];
      if (v === 0) return tuple([0, -Infinity]);
      if (v < 0) sign = -sign;
      logdet += glibcLog(Math.abs(v));
    }
    return tuple([sign, logdet]);
  });
  fn("solve", (a: NDArray, b: NDArray) => {
    // (A: mat's copies, LU and WebAssembly's; B: its column copy, mat's
    // copies, the solution and the output; on engine/nd, A and B as contiguous float64, A, B and the work, up to
    // max(n^2, n r) and the scratch, in the module's memory, and X)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + 6 * b.size + (nd ? ndScratch() + b.size : 0), "solve");
    const vec = b.ndim === 1;
    const bb = vec ? empty([b.shape[0], 1], F64()) : null;
    if (bb) for (let i = 0; i < b.shape[0]; i++) bb.data[i] = ascontig(b).data[i];
    const b2 = bb ?? b;
    if (b2.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${b2.ndim}-dimensional array given. Array must be two-dimensional`);
    const n = r0, br = b2.shape[0], bc = b2.shape[1];
    if (br !== n) raise(T.ValueError, `solve: Input operand 1 has a mismatch in its core dimension 0, with gufunc signature (m,m),(m,n)->(m,n) (size ${br} is different from ${n})`);
    const N = nd ? luNd(view(a), n, view(b2), bc, "solve") : null;
    if (N) {
      if (N.singular) linalgError("Singular matrix");
      return out(N.x, vec ? [n] : [n, bc]);
    }
    const [A] = mat(a), [B] = mat(b2);
    const L = lu(A, n);
    if (L.singular) linalgError("Singular matrix");
    const X = luSolve(L, n, B, bc);
    return out(X, vec ? [n] : [n, bc]);
  });
  fn("mldivide", (a: NDArray, b: NDArray) => {
    // MATLAB's A \ B for the real square A and the 2-D B (lib/_matlab.py _solve): (X, code, column, structure,
    // rcond) with code 1 solved, 2 singular (X holds MATLAB's Inf and NaN), 3 an
    // Inf or NaN in A or B (nothing computed, X None), 4 nearly singular (0 < rcond < eps). On engine/nd at every
    // size (nd_solve's MATLAB mode: the structure pass, then rcond from its own factors); elsewhere LU and the
    // same estimate (gecon above), structure 0. (Memory: as solve's, and on engine/nd the MATLAB mode's work,
    // n^2 + max(n^2 + 2nr + scratch, 2n))
    const [r0, c0] = dims(a);
    if (a.ndim !== 2 || r0 !== c0 || b.ndim !== 2 || b.shape[0] !== r0) raise(T.ValueError, "mldivide: A must be square and B have as many rows");
    const n = r0, bc = b.shape[1];
    const nd = useNd();
    work(5 * n * n + 6 * b.size + (nd ? 2 * n * n + 2 * n * bc + ndScratch() + b.size : 0), "mldivide");
    const A = view(a), Bv = view(b);
    if (nd) {
      // (past the module's memory's maximum, or a grow refused: a MemoryError, never the TypeScript path below)
      const N = ndMatlabSolve(A, n, Bv, bc);
      if (!N) return tuple([null, 3, 0, 0, NaN]);
      return tuple([out(N.x, [n, bc]), N.code, N.col, N.structure, N.rcond]);
    }
    for (let i = 0; i < n * n; i++) if (!isFinite(A[i])) return tuple([null, 3, 0, 0, NaN]);
    for (let i = 0; i < n * bc; i++) if (!isFinite(Bv[i])) return tuple([null, 3, 0, 0, NaN]);
    // (a diagonal or triangular A, as nd_solve's structure pass sees it: a zero on its diagonal is solved by
    // substitution with no step skipped, MATLAB's Inf and NaN; a nonsingular diagonal by division, with its rcond
    // exactly. Other triangles go to LU below: the same values within the accuracy contract)
    let upper = true, lower = true;
    for (let i = 0; i < n && (upper || lower); i++) for (let j = 0; j < n; j++) {
      if (j < i && A[i * n + j] !== 0) upper = false;
      if (j > i && A[i * n + j] !== 0) lower = false;
    }
    let zeroDiag = false;
    for (let i = 0; i < n; i++) if (A[i * n + i] === 0) zeroDiag = true;
    if ((upper || lower) && zeroDiag) {
      const X = Float64Array.from(Bv);
      for (let j = 0; j < bc; j++) {
        if (lower) {
          // (a diagonal A too: forward substitution, so 0 * Inf reaches the later rows)
          for (let k = 0; k < n; k++) {
            X[k * bc + j] /= A[k * n + k];
            const xk = X[k * bc + j];
            for (let i = k + 1; i < n; i++) X[i * bc + j] -= xk * A[i * n + k];
          }
        } else {
          for (let k = n - 1; k >= 0; k--) {
            X[k * bc + j] /= A[k * n + k];
            const xk = X[k * bc + j];
            for (let i = 0; i < k; i++) X[i * bc + j] -= xk * A[i * n + k];
          }
        }
      }
      return tuple([out(X, [n, bc]), 2, 0, upper && lower ? 1 : upper ? 2 : 3, 0]);
    }
    if (upper && lower) {
      let lo = Infinity, hi = 0;
      for (let i = 0; i < n; i++) {
        const v = Math.abs(A[i * n + i]);
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      const X = new Float64Array(n * bc);
      for (let i = 0; i < n; i++) for (let j = 0; j < bc; j++) X[i * bc + j] = Bv[i * bc + j] / A[i * n + i];
      const rc = lo / hi;
      return tuple([out(X, [n, bc]), rc > 0 && rc < 2.220446049250313e-16 ? 4 : 1, 0, 1, rc]);
    }
    // (symmetric with a positive diagonal and n >= 17: Cholesky, as engine/nd's MATLAB mode and MATLAB itself take
    // it (MATLAB R2026b, observed 2026-11-22: LU for n <= 16, Cholesky from n = 17); if it fails, LU as below,
    // structure 5)
    let candidate = n >= 17;
    for (let i = 0; i < n && candidate; i++) {
      if (!(A[i * n + i] > 0)) candidate = false;
      for (let j = i + 1; j < n && candidate; j++) if (A[i * n + j] !== A[j * n + i]) candidate = false;
    }
    let anorm = 0;
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += Math.abs(A[i * n + j]);
      if (s > anorm || s !== s) anorm = s;
    }
    if (candidate) {
      const R = cholUpper(A, n);
      if (R) {
        const X = new Float64Array(n * bc), col = new Float64Array(n);
        for (let j = 0; j < bc; j++) {
          for (let i = 0; i < n; i++) col[i] = Bv[i * bc + j];
          cholSolve1(R, n, col);
          for (let i = 0; i < n; i++) X[i * bc + j] = col[i];
        }
        const rc = pocon(R, n, anorm);
        return tuple([out(X, [n, bc]), rc > 0 && rc < 2.220446049250313e-16 ? 4 : 1, 0, 4, rc]);
      }
    }
    const structure = candidate ? 5 : 0;
    const L = lu(A, n);
    if (L.singular) {
      // (a zero pivot: P, then L^-1 and U^-1 by column-oriented substitution with no step skipped, MATLAB's Inf and
      // NaN; luSolve skips a zero x_k's update, so [1 2; 3 6] \ [1; 3] would give [1; 0] where MATLAB gives
      // [NaN; NaN])
      const a = L.lu, X = new Float64Array(n * bc);
      for (let i = 0; i < n; i++) for (let j = 0; j < bc; j++) X[i * bc + j] = Bv[L.piv[i] * bc + j];
      for (let j = 0; j < bc; j++) {
        for (let k = 0; k < n; k++) {
          const xk = X[k * bc + j];
          for (let i = k + 1; i < n; i++) X[i * bc + j] -= xk * a[i * n + k];
        }
        for (let k = n - 1; k >= 0; k--) {
          X[k * bc + j] /= a[k * n + k];
          const xk = X[k * bc + j];
          for (let i = 0; i < k; i++) X[i * bc + j] -= xk * a[i * n + k];
        }
      }
      return tuple([out(X, [n, bc]), 2, 0, structure, 0]);
    }
    const rc = gecon(L.lu, n, anorm);
    const X = luSolve(L, n, Bv, bc);
    return tuple([out(X, [n, bc]), rc > 0 && rc < 2.220446049250313e-16 ? 4 : 1, 0, structure, rc]);
  });
  fn("inv", (a: NDArray) => {
    // (as det's, and the identity, the solution and the output)
    // (on engine/nd, at most as many: A as contiguous float64, A, the identity, the work and its scratch in the
    // module's memory, X and the output)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(10 * r0 * c0 + (nd ? ndScratch() : 0), "inv");
    const N = nd ? luNd(view(a), r0, null, r0, "inv") : null;
    if (N) {
      if (N.singular) linalgError("Singular matrix");
      return out(N.x, [r0, r0]);
    }
    const [A, n] = mat(a);
    const L = lu(A, n);
    if (L.singular) linalgError("Singular matrix");
    const I = new Float64Array(n * n);
    for (let i = 0; i < n; i++) I[i * n + i] = 1;
    return out(luSolve(L, n, I, n), [n, n]);
  });
  fn("qr", (a: NDArray, complete: any) => {
    // (mat's copies, Q (r x r when complete), R, WebAssembly's buffers and
    // copies of both, and the outputs)
    const [r0, c0] = dims(a);
    const q0 = complete ? r0 : Math.min(r0, c0);
    work(3 * r0 * c0 + 3 * r0 * q0 + 3 * q0 * c0, "qr");
    const [A, r, c] = mat(a);
    if (upperTrapezoid(A, r, c)) {
      const qc = complete ? r : Math.min(r, c), rr = qc;
      const Q = new Float64Array(r * qc), R = new Float64Array(rr * c);
      for (let i = 0; i < Math.min(r, qc); i++) Q[i * qc + i] = 1;
      // (A's upper part: below the diagonal R is +0, as LAPACK's, whatever zero A has there)
      for (let i = 0; i < Math.min(rr, r); i++) for (let j = i; j < c; j++) R[i * c + j] = A[i * c + j];
      return tuple([out(Q, [r, qc]), out(R, [rr, c])]);
    }
    const [Q, R, qc] = qr(A, r, c, !!complete);
    return tuple([out(Q, [r, qc]), out(R, [complete ? r : Math.min(r, c), c])]);
  });
  // Q^T B without forming Q (MATLAB's [C, R] = qr(S, B)): (C, R), C with m rows when complete, else min(m, n)
  fn("qr_qtb", (sa: NDArray, sb: NDArray, complete: any) => {
    const [r0, c0] = dims(sa), [br, bc] = dims(sb);
    if (br !== r0) raise(T.ValueError, "qr_qtb: A and B must have the same number of rows");
    const rr = complete ? r0 : Math.min(r0, c0);
    // (mat's copies of A and B, R and C, WebAssembly's buffers and copies of both, and the outputs)
    work(4 * r0 * c0 + 4 * r0 * bc + 3 * rr * (c0 + bc), "qr");
    const [A, r, c] = mat(sa);
    const [B, , nb] = mat(sb);
    if (upperTrapezoid(A, r, c)) {
      // (Q = I, as qr's: C = B's first rr rows, R = A's)
      const R = new Float64Array(rr * c);
      for (let i = 0; i < Math.min(rr, r); i++) for (let j = i; j < c; j++) R[i * c + j] = A[i * c + j];
      return tuple([out(B.subarray(0, rr * nb), [rr, nb]), out(R, [rr, c])]);
    }
    const [C, R] = qrQtb(A, r, c, B, nb, !!complete);
    return tuple([out(C, [rr, nb]), out(R, [rr, c])]);
  });
  // LAPACK dgeqrf's output (numpy.linalg.qr's modes "raw", "r" and "economic"): (the factored A, m x n, tau)
  fn("qr_raw", (a: NDArray) => {
    const [r0, c0] = dims(a);
    // (mat's copies, the column-major work, the result and the outputs)
    work(5 * r0 * c0 + 2 * Math.min(r0, c0), "qr");
    const [A, r, c] = mat(a);
    const [R, tau] = qrRaw(A, r, c);
    return tuple([out(R, [r, c]), out(tau, [Math.min(r, c)])]);
  });
  // numpy.linalg.lstsq (LAPACK dgelsd) of the m x n A and the m x k B: (x, the residual sums of squares, rank, s)
  fn("gelsd", (sa: NDArray, sb: NDArray, rcond: any) => {
    const [m, n] = dims(sa), [br, k] = dims(sb);
    if (br !== m) raise(T.ValueError, "gelsd: A and B must have the same number of rows");
    // (mat's copies, A's column-major copy and the bidiagonalized one, B's (max(m, n) rows), the bidiagonal's
    // right vectors, the solution's copies and the outputs)
    const mn = Math.min(m, n), mx = Math.max(m, n);
    work(5 * m * n + 3 * mn * mn + 3 * m * k + 4 * mx * k + 8 * (m + n) + k, "lstsq");
    const [A] = mat(sa), [B] = mat(sb);
    const [x, resid, rank, s] = gelsd(A, m, n, B, k, rcond instanceof Obj.FloatBox ? rcond.v : Number(rcond));
    return tuple([out(x, [n, k]), out(resid, [k]), rank, out(s, [mn])]);
  });
  // nanPivots: NumPy's rule (OpenBLAS potrf), refusing a pivot only when it is <= 0, so a NaN pivot passes and the
  // rest of the factor fills with NaN; without it, MATLAB's (and reference LAPACK's), refusing any pivot that is not
  // > 0, NaN included (real MATLAB R2026b: chol of a NaN pivot is MATLAB:posdef, an Inf pivot passes)
  fn("cholesky", (a: NDArray, reportFailure = false, nanPivots = false) => {
    // (square and 2-D before anything is admitted or the module loaded: np.linalg.cholesky checks this, but this
    // backend function can be called directly; astra ND657-ADMIT-2)
    if (a.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${a.ndim}-dimensional array given. Array must be two-dimensional`);
    if (a.shape[0] !== a.shape[1]) linalgError("Last 2 dimensions of the array must be square");
    const [r0, c0] = dims(a);
    // engine/nd's blocked Cholesky, where it runs in this session (src/runtime/nd.ts: decided at the first call,
    // then fixed); else the loop below. Either way 5 n^2 (and on engine/nd its scratch): the loop's are mat's two
    // copies, L and the output; engine/nd's are A as contiguous float64 (a copy only when it isn't one already),
    // A and the work in the module's memory, L and the output (astra ND657-ADMIT-1). Below CHOL_ND_MIN rows the
    // loop is faster than the module's fixed cost, so it runs there, without loading the module.
    // The status-reporting call needs the completed leading factor on failure,
    // which engine/nd does not return. Keep that internal call on the loop.
    const nd = !reportFailure && r0 >= CHOL_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "cholesky");
    if (nd) {
      if (a.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${a.ndim}-dimensional array given. Array must be two-dimensional`);
      const n = a.shape[0];
      const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
      // (past the module's memory's maximum, or a grow refused: a MemoryError, never the loop below)
      const F: Float64Array | number | null = ndCholesky(c.data.subarray(0, n * n), n);
      if (F !== null) {
        if (typeof F !== "number") return out(F, [n, n]);
        // (engine/nd refuses a NaN pivot, and an Inf's pivots (Inf - Inf, 0 * Inf: NaN); NumPy's rule passes a NaN
        // pivot and MATLAB's an Inf one: the loop below then gives OpenBLAS's NaN pattern, the trailing triangle from
        // that pivot (for 4 I with one Inf off the diagonal, NumPy's factor, not a refusal: B112). Only a refused
        // matrix with a NaN or an Inf in it takes this path. An indexed loop, not .some: a callback per element costs
        // about 10x on this refusal path, measured in a performance review)
        let nonfinite = false;
        for (let i = 0, d = c.data, m = n * n; i < m; i++) if (d[i] - d[i] !== 0) { nonfinite = true; break; }
        if (!nonfinite) linalgError("Matrix is not positive definite");
      }
    }
    const [A, n] = mat(a);
    const L = new Float64Array(n * n);
    for (let j = 0; j < n; j++) {
      let s = A[j * n + j];
      for (let k = 0; k < j; k++) s -= L[j * n + k] * L[j * n + k];
      if (nanPivots ? s <= 0 : !(s > 0)) {
        // MATLAB's two-output chol needs the completed leading block and the
        // first failed pivot. NumPy's ordinary call retains its exception.
        if (reportFailure) return tuple([out(L, [n, n]), j + 1]);
        linalgError("Matrix is not positive definite");
      }
      const d = Math.sqrt(s);
      L[j * n + j] = d;
      for (let i = j + 1; i < n; i++) {
        let t = A[i * n + j];
        for (let k = 0; k < j; k++) t -= L[i * n + k] * L[j * n + k];
        L[i * n + j] = t / d;
      }
    }
    const result = out(L, [n, n]);
    return reportFailure ? tuple([result, 0]) : result;
  });
  // which code the nd-backed functions run in this session, and why (src/runtime/nd.ts): (path, kernel, why, the
  // smallest n of cholesky and of the LU's four, the warm-up's state)
  fn("_kernels", () => {
    const p = ndPath();
    return tuple([p.path, p.kernel, p.why, CHOL_ND_MIN, LU_ND_MIN, ndWarmState(), ndMemoryMax()]);
  });
  // engine/nd's thread pool for large matrix products (src/runtime/nd.ts): (the threads a product gets now, the
  // pool's state, why not more, and the products so far as (participants, count) pairs)
  fn("_threads", () => {
    const t = ndThreads();
    return tuple([t.threads, t.state, t.why, tuple(ndProducts().map(([k, c]) => tuple([k, c])))]);
  });
  // (values: eigvalsh's call, whose eigenvalues of a 2 x 2 with a NaN or an Inf are dsterf's, not dsteqr's)
  fn("eigh", (a: NDArray, upper: any, values: any = false) => {
    // (mat's copies, the symmetric copy, the eigenvectors in and out of
    // WebAssembly, the outputs)
    const [r0, c0] = dims(a);
    work(10 * r0 * c0 + 8 * r0, "eigh");
    const [A, n] = mat(a);
    // use one triangle, as LAPACK (UPLO='L' by default)
    const S = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) S[i * n + j] = upper ? (i <= j ? A[i * n + j] : A[j * n + i]) : i >= j ? A[i * n + j] : A[j * n + i];
    // (n = 1: dsyevd's own case, before anything else: the eigenvalue is the entry, NaN or Inf too, the vector 1)
    if (n === 1) return tuple([out([S[0]], [1]), out([1], [1, 1])]);
    let finite = true;
    for (let i = 0; i < n * n && finite; i++) finite = S[i] - S[i] === 0;
    if (!finite && n === 2) {
      const [w, v] = symEig2Nonfinite(S[0], S[2], S[3], values === true);
      return tuple([out(w, [2]), out(v, [2, 2])]);
    }
    // (scaled into a safe range, as dsyevd: max|a| outside [sqrt(safmin/eps), its inverse] = [2^-485, 2^485], and the
    // eigenvalues scaled back: [[0, 1e308], [1e308, 0]] gave -inf: B112)
    // (a diagonal matrix: dsteqr (dstedc) splits it into 1 x 1 blocks and sorts the diagonal by its selection sort,
    // the vectors permuted alike: exact, signed zeros kept (diag(-0, 2) gave +0, and svd(hermitian=True) lost a
    // sign: B112 review))
    let diag = finite;
    for (let i = 0; i < n && diag; i++) for (let j = 0; j < i; j++) if (S[i * n + j] !== 0) { diag = false; break; }
    if (diag) {
      const d = Array.from({ length: n }, (_, i) => S[i * n + i]), perm = d.map((_, i) => i);
      for (let i = 0; i < n - 1; i++) {
        let k = i, pv = d[i];
        for (let j = i + 1; j < n; j++) if (d[j] < pv) { k = j; pv = d[j]; }
        if (k !== i) {
          [d[k], d[i]] = [d[i], pv];
          [perm[k], perm[i]] = [perm[i], perm[k]];
        }
      }
      const v = new Float64Array(n * n);
      perm.forEach((src, dst) => (v[src * n + dst] = 1));
      return tuple([out(d, [n]), out(v, [n, n])]);
    }
    // (n = 2, finite: dsyevd's own scaling, sigma = rmax / max|a| (or rmin / max|a|) with rmax = 2^485 = 1 / rmin, by
    // dlascl and the eigenvalues back by dscal(1 / sigma): not a power of two, and the scaled entries are what dlaev2
    // sees, so 2^485 [[1, 7], [7, 49]]'s small eigenvalue is exactly 0, as NumPy's (B112 review). A diagonal one keeps the exact
    // path above: LAPACK's scaling round trip would move its entries, or lose a tiny one)
    if (n === 2 && finite) {
      const [w, v] = symEig2Scaled(S[0], S[2], S[3], values === true);
      return tuple([out(w, [2]), out(v, [2, 2])]);
    }
    const k = finite ? rangeScale(S, 2 ** -485, 2 ** 485) : 0;
    // (n = 2: dsyevd's tridiagonal is the matrix itself (dsytrd's reflector is the identity), and dsteqr (dsterf for
    // the values) solves the 2 x 2 by dlaev2: [[1, 1], [1, 1]]'s small eigenvalue is exactly 0, as NumPy's, where the
    // general iteration gave 2.2e-16, and svd(hermitian=True), pinv and matrix_rank then counted it (B112 review))
    const [w, v] = n === 2 ? symEig2(S[0], S[2], S[3]) : n ? symEig(S, n) : [new Float64Array(0), new Float64Array(0)];
    if (k) for (let i = 0; i < n; i++) w[i] = ldexp(w[i], -k);
    return tuple([out(w, [n]), out(v, [n, n])]);
  });
  fn("eig", (a: NDArray, nobalance: any) => {
    // (mat's copies, balancing, the Hessenberg and Schur work (JS arrays of
    // rows), the complex eigenvectors, WebAssembly's buffers, the outputs)
    const [r0, c0] = dims(a);
    work(20 * r0 * c0 + 16 * r0, "eig");
    const [A, n, c] = mat(a);
    if (n !== c) linalgError("Last 2 dimensions of the array must be square");
    for (const v of A) if (!Number.isFinite(v)) linalgError("Array must not contain infs or NaNs");
    // (scaled into a safe range, as dgeev: max|a| outside [sqrt(safmin)/eps, its inverse] = [2^-459, 2^459], and the
    // eigenvalues scaled back; the eigenvectors, normalized, are unchanged. Without it the iteration underflowed
    // (1e-200 i gave 0) or overflowed (1e200 i gave inf i): B112)
    const k = rangeScale(A, 2 ** -459, 2 ** 459);
    const [wr, wi, vecs] = genEig(A, n, nobalance === true);
    const cplx = wi.some((v) => v !== 0);
    if (k) for (let i = 0; i < n; i++) {
      wr[i] = ldexp(wr[i], -k);
      wi[i] = ldexp(wi[i], -k);
    }
    if (!cplx) {
      const vr = new Float64Array(n * n);
      for (let k = 0; k < n * n; k++) vr[k] = vecs[2 * k];
      return tuple([out(wr, [n]), out(vr, [n, n])]);
    }
    const cdt = toDtype("complex128");
    const w = empty([n], cdt);
    for (let i = 0; i < n; i++) {
      w.data[2 * i] = wr[i];
      w.data[2 * i + 1] = wi[i];
    }
    const v = empty([n, n], cdt);
    v.data.set(vecs);
    return tuple([w, v]);
  });
  fn("svd", (a: NDArray, fullMatrices: any, computeUV: any) => {
    // (mat's copies, U and V as rows and as columns, the transpose work,
    // WebAssembly's buffers, the completed bases and the outputs)
    const [r0, c0] = dims(a);
    const k0 = Math.min(r0, c0), K0 = Math.max(r0, c0);
    work(10 * r0 * c0 + 10 * k0 * k0 + (fullMatrices && computeUV ? 6 * K0 * K0 : 0) + 4 * (r0 + c0), "svd");
    const [A, r, c] = mat(a);
    if (r === 0 || c === 0) {
      // (an empty matrix has no singular values: S is empty; U and V^T are the identity of their full sizes, or
      // empty in the reduced form, as NumPy gives)
      const s0 = out(new Float64Array(0), [0]);
      if (!computeUV) return s0;
      const eye = (n: number) => { const I = new Float64Array(n * n); for (let i = 0; i < n; i++) I[i * n + i] = 1; return I; };
      return fullMatrices
        ? tuple([out(eye(r), [r, r]), s0, out(eye(c), [c, c])])
        : tuple([out(new Float64Array(0), [r, 0]), s0, out(new Float64Array(0), [0, c])]);
    }
    const [U, S, V] = svd(A, r, c);
    const k = Math.min(r, c);
    const s = out(S.subarray(0, k), [k]);
    if (!computeUV) return s;
    // U is r x k, V is c x k
    const Ur = new Float64Array(r * k), Vt = new Float64Array(k * c);
    const uc = U.length / r, vc = V.length / c;
    for (let i = 0; i < r; i++) for (let j = 0; j < k; j++) Ur[i * k + j] = U[i * uc + j];
    for (let i = 0; i < k; i++) for (let j = 0; j < c; j++) Vt[i * c + j] = V[j * vc + i];
    if (fullMatrices && (k < r || k < c)) {
      // complete the bases with QR of [U | I] and [V | I]
      const complete = (B: Float64Array, rows: number, cols: number): Float64Array => {
        const aug = new Float64Array(rows * rows);
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) aug[i * rows + j] = B[i * cols + j];
        for (let i = 0; i < rows; i++) for (let j = cols; j < rows; j++) aug[i * rows + j] = i === j - cols ? 1 : 0;
        // Gram-Schmidt on the extra columns
        const Q = Float64Array.from(aug);
        let filled = cols;
        for (let e = 0; e < rows && filled < rows; e++) {
          const col = new Float64Array(rows);
          col[e] = 1;
          for (let pass = 0; pass < 2; pass++) for (let k2 = 0; k2 < filled; k2++) {
            let dot = 0;
            for (let i = 0; i < rows; i++) dot += Q[i * rows + k2] * col[i];
            for (let i = 0; i < rows; i++) col[i] -= dot * Q[i * rows + k2];
          }
          let nrm = 0;
          for (let i = 0; i < rows; i++) nrm = FD.v8hypot(nrm, col[i]);
          if (nrm < 1e-10) continue;
          for (let i = 0; i < rows; i++) Q[i * rows + filled] = col[i] / nrm;
          filled++;
        }
        return Q;
      };
      const Uf = k < r ? complete(Ur, r, k) : Ur;
      let Vf: Float64Array;
      if (k < c) {
        const V2 = new Float64Array(c * k);
        for (let i = 0; i < c; i++) for (let j = 0; j < k; j++) V2[i * k + j] = Vt[j * c + i];
        const Vc = complete(V2, c, k);
        Vf = new Float64Array(c * c);
        for (let i = 0; i < c; i++) for (let j = 0; j < c; j++) Vf[i * c + j] = Vc[j * c + i];
      } else Vf = Vt;
      return tuple([out(Uf, [r, k < r ? r : k]), s, out(Vf, [k < c ? c : k, c])]);
    }
    return tuple([out(Ur, [r, k]), s, out(Vt, [k, c])]);
  });
});
