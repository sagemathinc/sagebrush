// Dense linear algebra for numpy.linalg, on row-major Float64Arrays:
// LU with partial pivoting (det, solve, inv), Householder QR, Cholesky,
// symmetric eigenproblems (Householder tridiagonalization + implicit QL,
// EISPACK's tred2/tql2 in JAMA's form), general eigenproblems (LAPACK's dgeev: balancing and
// normalization here, the rest in geev.ts), and the SVD by one-sided Jacobi.  Batched (stacked) matrices are handled in
// lib/numpy/linalg.py, which calls these on one matrix at a time.

import { qrPanelWork, scipyQR } from "./scipy_qr";
import { special } from "./special-load";
import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { NDArray, empty, toDtype, ascontig, fma64, gemvT, gemvN, copy as npcopy, admitWork } from "./numpy";
import { glibcLog, glibcExp, fmaExact } from "./libm";
import { gemmBuffers, wasmFusedFMA, wasmKernels, wasmLU, wasmLuSolve, wasmQr, wasmQrUnits, wasmSymEig, wasmGenEig, wasmSVD } from "./kernels";
import { nrm2x87 } from "./nrm2x87";
import * as FD from "./fdlibm";
import { useNd, ndCholesky, ndLu, ndMatlabSolve, ndUpperInverse, ndMemoryMax, ndPath, ndProducts, ndRequestWarm, ndScratch, ndThreads, ndWarmState } from "./nd";
import { ndHasUpperInverse, ndUpperInverseCalls } from "./nd";
import { pollInterrupt } from "./ops";
import { certified, scaledSVD } from "./jacobi_svd";
import { ndLuFactors } from "./nd";
import { asked, exactlySingular, maybeSingular, maybeSingularComplex } from "./exact_singular";
import { ndHasQr, ndQr, ndQrUnits, ndTranspose } from "./nd";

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

// A float64 copy of a 2-D matrix: [data, rows, cols] (one copy, a view's contiguous one included)
function mat(a: NDArray): [Float64Array, number, number] {
  if (a.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${a.ndim}-dimensional array given. Array must be two-dimensional`);
  const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
  const x = c.data.subarray(0, a.shape[0] * a.shape[1]) as Float64Array;
  return [c === a ? Float64Array.from(x) : x, a.shape[0], a.shape[1]];
}
function out(data: Float64Array | number[], shape: number[]): NDArray {
  const r = empty(shape, F64());
  r.data.set(data);
  return r;
}
// (upper_inverse's columns by its own loops in this session, for the tests: _upper_inverse_columns)
let upperInverseColumns = 0;
// The smallest n at which cholesky runs on engine/nd, where that runs: below it the TypeScript loop is faster
// (the public call, Node: n = 40 0.026 vs 0.028 ms, n = 48 0.038 vs 0.035; the hardening review's VM1 PERF, n = 16 slower on
// engine/nd; a local benchmark). Per input, so a given matrix always takes the same path.
const CHOL_ND_MIN = 48;
// The smallest n at which solve, det, slogdet and inv run on engine/nd's LU, where that runs; below it, and for an
// A or B with an Inf or NaN (which the module doesn't compute), lu() and luSolve() run, as before. Steady calls win
// from n = 32 (solve) and 64 (det, slogdet, inv), but a session's first call there also pays the module's loading,
// about 2 ms: first calls are slower until about n = 256 and clearly faster from 512 (the hardening review's cold PERF on #684;
// the coordinator's ruling: one threshold, never slower cold). The notebook worker's compile-ahead (src/runtime/nd.ts
// ndWarm) removes the compile but not the memory and instance, so first calls there are still slower below 256
// (the hardening review's PERF on #703): the threshold comes down only after a full idle preparation, in its own PR.
const LU_ND_MIN = 256;

// A 2-D float64 matrix's elements, row-major: its own data when contiguous float64, else a copy
function view(a: NDArray): Float64Array {
  const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
  return c.data.subarray(0, a.shape[0] * a.shape[1]);
}

// engine/nd's LU of the n x n A and X = A^-1 B (src/runtime/nd.ts ndLu); null where A or B has an Inf or NaN (the
// caller's own LU then computes it). Past the module's memory's maximum, or a grow refused: a MemoryError
// `exact`: a matrix that is singular as stored has `singular` true, whatever its pivots are (`found`: none of them 0)
function luNd(A: Float64Array, n: number, B: Float64Array | null, r: number, what: string, exact = false) {
  let near = false;
  const N = ndLu(A, n, B, r, exact ? (f, at, order) => (near = maybeSingular(A, f, at, 1, n, n, order())) : undefined);
  if (!N) return N;
  const found = near && askExactly(A, n, what);
  return { ...N, singular: N.singular || found, found };
}

// Whether the n x n A is singular (exact_singular.ts, part 2). Its copies and the prime's elimination: 6 n^2, and the entries' limbs
// (53 bits and the range of the exponents by 20s). An Inf or NaN isn't asked
function askExactly(A: Float64Array, n: number, what: string): boolean {
  let least = Infinity, most = 0;
  for (let i = 0; i < n * n; i++) {
    const x = Math.abs(A[i]);
    if (!(x < Infinity)) return false;
    if (x && x < least) least = x;
    if (x > most) most = x;
  }
  work((6 + Math.min(4 * n * n, 5 + (Math.log2(most) - Math.log2(least)) / 20)) * n * n, what);
  return exactlySingular(A, n, pollInterrupt);
}

// The same from lu()'s factors
function luSingular(A: Float64Array, n: number, L: { lu: Float64Array; piv: ArrayLike<number>; singular: boolean }, what: string): boolean {
  return L.singular || maybeSingular(A, L.lu, 0, n, 1, n, L.piv) && askExactly(A, n, what);
}

// det's and slogdet's factors of the n x n a: P's sign and U's diagonal, every s-th element of d (all 0 for one found singular)
function detLU(a: NDArray, n: number, nd: boolean, what: string, exact: boolean): { sign: number; d: Float64Array; s: number } {
  const N = nd ? luNd(view(a), n, null, 0, what, exact) : null;
  if (N) return N.found ? { sign: 1, d: new Float64Array(n), s: 1 } : { sign: N.sign, d: N.diag, s: 1 };
  const [A] = mat(a);
  const L = lu(A, n, exact);
  if (exact && !L.singular && luSingular(A, n, L, what)) return { sign: 1, d: new Float64Array(n), s: 1 };
  return { sign: L.sign, d: L.lu, s: n + 1 };
}

// MATLAB's dense LU of the m x n A (row-major), as lib/_matlab.py lu_ forms it and reference LAPACK's dgetf2 does:
// partial pivoting on the first largest magnitude in the column (numpy's argmax: the first NaN, if any, as lu_'s
// np.argmax chooses it after an overflow), the multipliers by the pivot's reciprocal when the pivot is at least the
// smallest normal number and by division below it, each row update a - l*u (two roundings); past an exactly zero
// pivot, on to the next column. The packed factors (L's multipliers below the diagonal, U on and above), the row
// order (perm[i]: A's row now at row i), the permutation's sign, and the first zero pivot's column (1-based), 0 if
// none. `divide`: every multiplier by division, as _lu_factors (rcond) and eigs' _dense_lu form them; `stop`: done
// at the first zero pivot, as det, rcond and eigs stop there. (`diagOnly` in lu_factors: only U's diagonal back, det's)
const SFMIN = 2.2250738585072014e-308;
function luMatlab(a: Float64Array, m: number, n: number, divide = false, stop = false): { lu: Float64Array; perm: number[]; sign: number; info: number } {
  // (in place: `a` is the caller's own copy)
  const k = Math.min(m, n);
  const perm = Array.from({ length: m }, (_, i) => i);
  let sign = 1, info = 0;
  for (let j = 0; j < k; j++) {
    if ((j & 15) === 15) pollInterrupt();
    let p = j, big = Math.abs(a[j * n + j]);
    if (big === big) {
      for (let i = j + 1; i < m; i++) {
        const v = Math.abs(a[i * n + j]);
        if (v !== v) {
          p = i;
          break;
        }
        if (v > big) {
          big = v;
          p = i;
        }
      }
    }
    if (p !== j) {
      for (let c = 0; c < n; c++) [a[j * n + c], a[p * n + c]] = [a[p * n + c], a[j * n + c]];
      [perm[j], perm[p]] = [perm[p], perm[j]];
      sign = -sign;
    }
    const d = a[j * n + j];
    if (d === 0) {
      if (!info) info = j + 1;
      if (stop) break;
      continue;
    }
    const recip = !divide && Math.abs(d) >= SFMIN, r = 1 / d;
    for (let i = j + 1; i < m; i++) {
      const l = recip ? a[i * n + j] * r : a[i * n + j] / d;
      a[i * n + j] = l;
      for (let c = j + 1; c < n; c++) a[i * n + c] = a[i * n + c] - l * a[j * n + c];
    }
  }
  return { lu: a, perm, sign, info };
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

// floor(log2 x) for finite x > 0, subnormals included, from the bits.
const F64B = new Float64Array(1), U32B = new Uint32Array(F64B.buffer);
function ilogb(x: number): number {
  F64B[0] = x;
  const hi = U32B[1], lo = U32B[0], ex = (hi >>> 20) & 0x7ff;
  if (ex) return ex - 1023;
  const mhi = hi & 0xfffff;
  return -1075 + (mhi ? 64 - Math.clz32(mhi) : 32 - Math.clz32(lo));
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

// Whether every number of x is finite (Inf and NaN times 0 are NaN), in four sums at once: one sum, each step waiting for
// the last, took twice as long, a tenth of a det's or inv's time at n = 20 to 50
function allFinite(x: Float64Array): boolean {
  const n = x.length, m = n & ~3;
  let s = 0, t = 0, u = 0, v = 0, i = 0;
  for (; i < m; i += 4) {
    s += x[i] * 0;
    t += x[i + 1] * 0;
    u += x[i + 2] * 0;
    v += x[i + 3] * 0;
  }
  for (; i < n; i++) s += x[i] * 0;
  return s + t + u + v === 0;
}

// The factors of the n x n A. A row whose multiplier is 0 is skipped: subtracting 0 times a row of finite numbers changes
// nothing. With `numpy` (numpy.linalg's own calls) and an Inf or NaN in A none is (`every`): 0 times either is NaN, and
// LAPACK's elimination does that step too, so np.linalg.det([[1, nan], [0, 1]]) is nan. luSolve() does the same for such
// an A, and for a B with an Inf or NaN. The other languages' modes call without it and keep their answers: over RDF,
// what doesn't depend on a NaN stays a number
function lu(A: Float64Array, n: number, numpy = false): { lu: Float64Array; piv: number[]; sign: number; singular: boolean; every?: boolean } {
  const every = numpy && !allFinite(A);
  const w = every ? null : wasmLU(A, n);
  if (w) return w;
  const a = Float64Array.from(A);
  const piv = Array.from({ length: n }, (_, i) => i);
  let sign = 1, singular = false;
  for (let k = 0; k < n; k++) {
    if ((k & 15) === 15) pollInterrupt();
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
      if (f === 0 && !every) continue;
      for (let j = k + 1; j < n; j++) a[i * n + j] -= f * a[k * n + j];
    }
  }
  return { lu: a, piv, sign, singular, every };
}

function luSolve(L: { lu: Float64Array; piv: number[]; every?: boolean }, n: number, B: Float64Array, m: number, numpy = false): Float64Array {
  const every = L.every || (numpy && !allFinite(B));
  const w = every ? null : wasmLuSolve(L, n, B, m);
  if (w) return w;
  const a = L.lu;
  const x = new Float64Array(n * m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) x[i * m + j] = B[L.piv[i] * m + j];
  for (let k = 0; k < n; k++) {
    if ((k & 15) === 15) pollInterrupt();
    for (let i = k + 1; i < n; i++) {
      const f = a[i * n + k];
      if (f !== 0 || every) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    if ((k & 15) === 15) pollInterrupt();
    const d = a[k * n + k];
    for (let j = 0; j < m; j++) x[k * m + j] /= d;
    for (let i = 0; i < k; i++) {
      const f = a[i * n + k];
      if (f !== 0 || every) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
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

// The least m n min(m, n) from which a QR runs on engine/nd (src/runtime/nd.ts ndQr), where that runs: below it the
// unblocked code runs (qrJob). Per input, so a given matrix always takes the same path.
// For Q and R from 160 x 160 on: the unblocked kernel is as fast up to about 96 x 96, and until 150 a session's first
// call would be slower by the module's loading (as LU_ND_MIN's rule). For the factors alone (modes "r" and "raw") and
// lstsq, whose unblocked code is slower, from 96 x 96 on.
const QR_ND_MIN = 160 ** 3, QR_RAW_ND_MIN = 96 ** 3;
// Up to this m n min(m, n) scipy.linalg.qr computes a real QR in SciPy's summation orders
const SCIPY_QR_WORK = 512;
const qrNd = (m: number, n: number, min = QR_RAW_ND_MIN) => m * n * Math.min(m, n) >= min && useNd() && ndHasQr();

// ndQr between two polls: the module can't be interrupted while it runs,
// so a Ctrl-C pressed before it costs nothing and one pressed during it is taken at its end.
function qrRun(...job: Parameters<typeof ndQr>): ReturnType<typeof ndQr> {
  pollInterrupt();
  const N = ndQr(...job);
  pollInterrupt();
  return N;
}

// x[p], x[p + st], ... (len elements) times 2^e, in two steps (each factor a normal power of two)
function scalePow2(x: Float64Array, p: number, len: number, st: number, e: number): void {
  const e1 = Math.trunc(e / 2), s1 = 2 ** e1, s2 = 2 ** (e - e1);
  for (let i = 0; i < len; i++, p += st) x[p] = x[p] * s1 * s2;
}

// The exponent e of the 2^-e at which a QR computes each column of the row-major m x n X (engine/nd's column_scales,
// the same rule): 0 where its largest entry is in [2^-400, 2^1001), and for a column with an Inf or NaN (not `finite`).
// A reflector doesn't change with its column's scale, so the other columns don't either. X is scaled in place, except a
// column that this would change (scaled down, digits near the bottom of the range would be lost): `lossy`, and left
// as it is unless `force`.
function qrScale(X: Float64Array, m: number, n: number, force = false): { e: Float64Array; finite: boolean; lossy: boolean } {
  const e = new Float64Array(n);
  let finite = true, lossy = false;
  for (let i = 0, p = 0; i < m; i++) for (let j = 0; j < n; j++, p++) {
    const v = Math.abs(X[p]);
    if (v > e[j]) e[j] = v;
    else if (v !== v) e[j] = NaN;
  }
  for (let j = 0; j < n; j++) {
    const big = e[j];
    e[j] = 0;
    if (!(big < Infinity)) {
      finite = false;
      continue;
    }
    const b = big > 0 ? ilogb(big) : 0, by = b > 1000 ? b - 1000 : b < -400 ? b : 0;
    if (!by) continue;
    if (by > 0 && !force) {
      const down = 2 ** -by, up = 2 ** by;
      let same = true;
      for (let i = 0, p = j; same && i < m; i++, p += n) same = X[p] * down * up === X[p];
      if (!same) {
        lossy = true;
        continue;
      }
    }
    e[j] = by;
    scalePow2(X, j, m, n, -by);
  }
  return { e, finite, lossy };
}

// A QR job's result: column-major matrices without padding in f64, at the places a (the m x n factored A: R on and
// above the diagonal, the reflectors' vectors below it), tau and c (Q, or Q^T B)
type Factors = { f64: Float64Array; a: number; tau: number; c: number };

const finiteAt = (x: Float64Array, p: number, len: number): boolean => {
  for (const end = p + len; p < end; p++) if (!Number.isFinite(x[p])) return false;
  return true;
};

// The Householder QR of the row-major m x n A (overwritten), LAPACK's storage and signs: "r" factors it (dgeqrf), "q"
// also forms Q's first nc columns (dorgqr), "qtc" also Q^T B of the m x nc B (overwritten; dormqr). On engine/nd from
// `min` on (qrNd); else, and for an A with an Inf or NaN, unblocked, by the WebAssembly kernel or the loops, the same
// bits: an Inf or NaN then spreads as in dgeqr2 and dorg2r (NumPy's LAPACK is blocked for large matrices, and a blocked
// update spreads them further). What is in B changes neither the path nor the factors.
function qrJob(op: "r" | "q" | "qtc", A: Float64Array, m: number, n: number, nc: number, min: number, B: Float64Array | null = null): Factors {
  const small = m * n * Math.min(m, n) < QR_ND_MIN;
  const load = (f: Float64Array, a: number, _t: number, c: number) => {
    ndTranspose(A, 0, m, n, f, a);
    if (B) ndTranspose(B, 0, m, nc, f, c);
  };
  // (a large job that is not for engine/nd, by the loops, which poll for a Ctrl-C: the kernel can't be interrupted)
  const run = (nd: boolean, last?: Factors): Factors =>
    (nd && qrNd(m, n, min) ? qrRun(op, m, n, nc, load) : null) ?? (small || nd ? wasmQr(op, m, n, nc, load) : null) ?? qrLoops(op, m, n, nc, load, last);
  const { e, finite, lossy } = qrScale(A, m, n), t = B && qrScale(B, m, nc);
  let F = run(finite && !lossy && !t?.lossy);
  if ((lossy && finite) || t?.lossy) {
    // (a column left at its own scale overflowed on the way: scaled after all)
    let over = lossy && finite && !finiteAt(F.f64, F.a, m * n);
    const f = B && t?.lossy ? qrScale(B, m, nc, true).e : null;
    if (f) for (let j = 0; j < nc; j++) over ||= f[j] !== 0 && !finiteAt(F.f64, F.c + j * m, m);
    if (over) {
      const g = lossy ? qrScale(A, m, n, true).e : null;
      if (g) for (let j = 0; j < n; j++) e[j] += g[j];
      if (f && t) for (let j = 0; j < nc; j++) t.e[j] += f[j];
      F = run(false, F);
    }
  }
  for (let j = 0; j < n; j++) if (e[j]) scalePow2(F.f64, F.a + j * m, Math.min(m, j + 1), 1, e[j]);
  if (t) for (let j = 0; j < nc; j++) if (t.e[j]) scalePow2(F.f64, F.c + j * m, m, 1, t.e[j]);
  return F;
}

// qrJob's loops, the operations and bits of the kernel's dgeqr and dqtb: LAPACK's dgeqr2, dorg2r and dorm2r. `last`: the
// result of an earlier run of the same job, whose arrays are used again.
function qrLoops(op: "r" | "q" | "qtc", m: number, n: number, nc: number, load: Parameters<typeof wasmQr>[4], last?: Factors): Factors {
  const k = Math.min(m, n), F = last ?? { f64: new Float64Array(m * n + k + m * nc), a: 0, tau: m * n, c: m * n + k };
  const { f64: a, tau, c } = F;
  load(a, 0, tau, c);
  for (let j = 0; j < k; j++) {
    if ((j & 15) === 15) pollInterrupt();
    const d = j * m + j, t = (a[tau + j] = larfg(a, d, d + 1, m - j - 1, 1));
    if (j < n - 1) larfLeft(a, d, 1, m - j, t, a, m, j, j + 1, n);
    if (op === "qtc") larfLeft(a, d, 1, m - j, t, a, m, j, 0, nc, c);
  }
  if (op === "q") {
    a.fill(0, c, c + m * nc);
    for (let j = 0; j < nc; j++) a[c + j * m + j] = 1;
    // (dorg2r: each reflector on the columns right of its own, then its own column, e_j - tau v)
    for (let j = k - 1; j >= 0; j--) {
      if ((j & 15) === 15) pollInterrupt();
      const d = j * m + j, t = a[tau + j];
      larfLeft(a, d, 1, m - j, t, a, m, j, j + 1, nc, c);
      a[c + d] = 1 - t;
      for (let i = 1; i < m - j; i++) a[c + d + i] = -t * a[d + i];
    }
  }
  return F;
}

/** What a qrJob allocates, in float64s: the module's or the kernel's workspace, or the loops' arrays (fewer); and the
 *  columns' scales. */
const qrUnits = (m: number, n: number, nc: number, min: number, nb = 0): number =>
  (qrNd(m, n, min) ? ndQrUnits(m, n, nc) : wasmQrUnits(m, n, nc)) + 2 * (n + nb);

// Q R of the m x n A (row-major; overwritten), Q m x qc (qc = m when complete, else min(m, n)), in LAPACK's signs: a
// diagonal element of R is minus the sign of the column's own there times its norm, and a column already zero below the
// diagonal is left as it is (dlarfg's tau = 0). A pivot that is rounding error (a column dependent on those before it)
// has that error's sign: the one the reference order of operations gives, which NumPy's own builds share only on
// some processors.
function qr(A: Float64Array, m: number, n: number, complete: boolean): [Float64Array, Float64Array, number] {
  const qc = complete ? m : Math.min(m, n), F = qrJob("q", A, m, n, qc, QR_ND_MIN);
  const Q = new Float64Array(m * qc);
  ndTranspose(F.f64, F.c, qc, m, Q, 0);
  return [Q, upperOf(F.f64, F.a, m, n, qc), qc];
}

// Q^T B for the m x n matrix A and the m x nb matrix B (both row-major, overwritten), without forming Q: [C (rr x nb),
// R (rr x n)], rr = m when complete, else min(m, n): C is Q^T B (complete) or its first min(m, n) rows (reduced).
function qrQtb(A: Float64Array, m: number, n: number, B: Float64Array, nb: number, complete: boolean): [Float64Array, Float64Array] {
  const rr = complete ? m : Math.min(m, n), F = qrJob("qtc", A, m, n, nb, QR_ND_MIN, B);
  return [rowsOf(F.f64, F.c, m, nb, rr), upperOf(F.f64, F.a, m, n, rr)];
}

// R (rr x n, row-major) of the factored column-major m x n matrix at f[a]
function upperOf(f: Float64Array, a: number, m: number, n: number, rr: number): Float64Array {
  const R = new Float64Array(rr * n);
  for (let j = 0; j < n; j++) for (let i = 0, t = Math.min(rr, j + 1); i < t; i++) R[i * n + j] = f[a + j * m + i];
  return R;
}

// The first rr rows, row-major, of the column-major m x nb matrix at f[c]
function rowsOf(f: Float64Array, c: number, m: number, nb: number, rr: number): Float64Array {
  const C = new Float64Array(rr * nb);
  for (let j = 0; j < nb; j++) for (let i = 0; i < rr; i++) C[i * nb + j] = f[c + j * m + i];
  return C;
}

// LAPACK's dlapy2: sqrt(x^2 + y^2) without overflow, a NaN argument returned
export function lapy2(x: number, y: number): number {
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
  let t = (beta - alpha) / beta, sc = 1 / (alpha - beta), down = 1;
  // (near the top of the range alpha - beta overflows, or its reciprocal is subnormal: from both times 2^-60)
  if (Math.abs(alpha - beta) > 2 ** 1000) {
    down = 2 ** -60;
    t = (beta * down - alpha * down) / (beta * down);
    sc = 1 / (alpha * down - beta * down);
  }
  for (let i = 0, p = ix; i < len; i++, p += st) a[p] = a[p] * down * sc;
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

// LAPACK's dlarf1f from the left: C = (I - tau v v^T) C, C the rows r0..r0+lv-1 and columns c0..c1-1 of the
// column-major matrix at c[co] (ld rows), v = [1, a[iv + st], a[iv + 2 st], ...] (lv elements); its last nonzero row of v
// and last nonzero column of C first (which matter only for an Inf or NaN). A column's w = v^T c is summed as there, by
// dgemv and then daxpy: the rows below the first in four partial sums, the last (lv - 1) mod 4 of them their own sum, and
// the first row's element (v's 1) last. Where a column depends on earlier ones what is left of it is this sum's rounding,
// its sign with it.
function larfLeft(a: Float64Array, iv: number, st: number, lv: number, tau: number, c: Float64Array, ld: number, r0: number, c0: number, c1: number, co = 0, fused = false): void {
  if (tau === 0 || lv <= 0) return;
  // (a column's vector is read where it lies)
  const v = st === 1 ? a : lvec(a, iv, st, lv), v0 = st === 1 ? iv : 0;
  while (lv > 1 && v[v0 + lv - 1] === 0) lv--;
  r0 += co;
  let lc = c1;
  for (; lc > c0; lc--) {
    const off = (lc - 1) * ld + r0;
    let nz = false;
    for (let i = 0; i < lv; i++) if (c[off + i] !== 0) { nz = true; break; }
    if (nz) break;
  }
  // (the scaled SciPy reduction's fused rank-one update keeps the small residual of nearly dependent columns at rcond=0)
  if (fused) {
    for (let col = c0; col < lc; col++) {
      const p = col * ld + r0;
      let w = c[p];
      for (let i = 1; i < lv; i++) w += c[p + i] * v[v0 + i];
      const tw = -tau * w;
      c[p] = fmaExact(1, tw, c[p]);
      for (let i = 1; i < lv; i++) c[p + i] = fmaExact(v[v0 + i], tw, c[p + i]);
    }
    return;
  }
  let col = c0;
  // (tau NaN: every element becomes NaN, whatever v and c hold)
  if (tau !== tau) for (; col < lc; col++) c.fill(NaN, col * ld + r0, col * ld + r0 + lv);
  const l4 = 1 + ((lv - 1) & ~3);
  // (two columns at once, each with the operations it has alone: the sums' latencies overlap)
  for (; col < lc; col += 2) {
    const p = col * ld + r0, two = col + 1 < lc, q = two ? p + ld : p;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0, t0 = 0, t1 = 0, t2 = 0, t3 = 0;
    for (let i = 1; i < l4; i += 4) {
      const x0 = v[v0 + i], x1 = v[v0 + i + 1], x2 = v[v0 + i + 2], x3 = v[v0 + i + 3];
      s0 += c[p + i] * x0;
      s1 += c[p + i + 1] * x1;
      s2 += c[p + i + 2] * x2;
      s3 += c[p + i + 3] * x3;
      t0 += c[q + i] * x0;
      t1 += c[q + i + 1] * x1;
      t2 += c[q + i + 2] * x2;
      t3 += c[q + i + 3] * x3;
    }
    let w = s0 + s2 + (s1 + s3), z = t0 + t2 + (t1 + t3);
    if (l4 < lv) {
      let s = c[p + l4] * v[v0 + l4], t = c[q + l4] * v[v0 + l4];
      for (let i = l4 + 1; i < lv; i++) {
        s += c[p + i] * v[v0 + i];
        t += c[q + i] * v[v0 + i];
      }
      w += s;
      z += t;
    }
    w = -tau * (w + c[p]);
    z = -tau * (z + c[q]);
    c[p] += w;
    if (two) {
      c[q] += z;
      for (let i = 1; i < lv; i++) {
        const x = v[v0 + i];
        c[p + i] += x * w;
        c[q + i] += x * z;
      }
    } else for (let i = 1; i < lv; i++) c[p + i] += v[v0 + i] * w;
  }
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
export function lartg(f: number, g: number): [number, number, number] {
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
    const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx, q = ga / fhmx, au = q * q;
    return fhmn * (2 / (Math.sqrt(as * as + au) + Math.sqrt(at * at + au)));
  }
  const au = fhmx / ga;
  if (au === 0) return (fhmn * fhmx) / ga;
  const as = 1 + fhmn / fhmx, at = (fhmx - fhmn) / fhmx;
  const x = as * au, y = at * au, c = 1 / (Math.sqrt(1 + x * x) + Math.sqrt(1 + y * y));
  const r = fhmn * c * au;
  return r + r;
}

// LAPACK's dlasv2: the SVD of [f g; 0 h], [ssmin, ssmax, snr, csr, snl, csl]
export function lasv2(f: number, g: number, h: number): number[] {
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
function rotRows(A: Float64Array, nc: number, r1: number, r2: number, c: number, s: number, fused = false): void {
  for (let j = 0, p = r1 * nc, q = r2 * nc; j < nc; j++, p++, q++) {
    const x = A[p], y = A[q];
    A[p] = fused ? fma64(c, x, s * y) : c * x + s * y;
    A[q] = fused ? fma64(c, y, -s * x) : c * y - s * x;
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
// when it doesn't converge.  fine: an entry of e is 0 where it is a rounding error, not the reference's 90 of them (pinv
// has entries of such a size)
function bdsqr(n: number, d: Float64Array, e: Float64Array, vt: Float64Array, nvt: number, c: Float64Array, nc: number, descending = false, fused = false, fine = false): boolean {
  // (1-based, as the reference: D[i] = d[i - 1], E[i] = e[i - 1], row i of vt and c is i - 1)
  const D = (i: number) => d[i - 1], E = (i: number) => e[i - 1];
  const maxitr = 6, tol = Math.max(10, Math.min(100, LS_EPS ** -0.125)) * LS_EPS, near = fine ? 2 ** -52 : tol;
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
    const thresh = Math.max(near * sminoa, maxitr * (n * (n * LS_SAFMIN)));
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
        rotRows(vt, nvt, m - 2, m - 1, cosr, sinr, fused);
        rotRows(c, nc, m - 2, m - 1, cosl, sinl, fused);
        m -= 2;
        continue;
      }
      if (ll > oldm || m < oldll) idir = Math.abs(D(ll)) >= Math.abs(D(m)) ? 1 : 2;
      let smin = 0, conv = false;
      if (idir === 1) {
        if (Math.abs(E(m - 1)) <= near * Math.abs(D(m))) {
          e[m - 2] = 0;
          continue;
        }
        let mu = Math.abs(D(ll));
        smin = mu;
        for (let lll = ll; lll <= m - 1; lll++) {
          if (Math.abs(E(lll)) <= near * mu) {
            e[lll - 1] = 0;
            conv = true;
            break;
          }
          mu = Math.abs(D(lll + 1)) * (mu / (mu + Math.abs(E(lll))));
          smin = Math.min(smin, mu);
        }
      } else {
        if (Math.abs(E(ll)) <= near * Math.abs(D(ll))) {
          e[ll - 1] = 0;
          continue;
        }
        let mu = Math.abs(D(m));
        smin = mu;
        for (let lll = m - 1; lll >= ll; lll--) {
          if (Math.abs(E(lll)) <= near * mu) {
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
        const q = shift / sll;
        if (sll > 0 && q * q < LS_EPS) shift = 0;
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
  if (descending) return true;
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

// dlarf1f as used by dgesdd. The unit term of the reflector is added
// after the gemv. Apply from the left for U, from the right for V^T.
// The BLAS updates fuse complete 16-row groups, leaving a scalar tail.
function mvnReflect(a: Float64Array, iv: number, st: number, len: number, tau: number,
                    c: Float64Array, n: number, start: number, first: number, right: boolean): void {
  if (!tau) return;
  const count = n - first, w = new Float64Array(count);
  const row = right && c === a ? n : 1, col = right && c === a ? 1 : n;
  const off = start * row + first * col;
  if (right) gemvN(false, count, len - 1, c, off + row, col, row, n, a, iv + st, st, false, w);
  else gemvT(false, count, len - 1, c, off + row, col, row, a, iv + st, st, w);
  for (let j = 0; j < count; j++) {
    const p = off + j * col, z = w[j] + c[p], tw = -tau * z;
    c[p] = right && j < count - count % 16 ? fma64(-tau, z, c[p]) : c[p] + tw;
    for (let i = 1; i < len; i++) {
      const v = a[iv + i * st], t = p + i * row;
      const x = right ? -tau * v : tw, y = right ? z : v;
      const fused = right ? j < count - count % 16 : i <= len - 1 - (len - 1) % 16;
      c[t] = fused ? fma64(x, y, c[t]) : c[t] + x * y;
    }
  }
}

// dgebd2's upper bidiagonalization of the column-major M x N a (M >= N), in place: d (N), e (N - 1); H(i) = I -
// tq[i] v v^T with v = [1, a[i+1.., i]] (rows i..), G(i) = I - tp[i] v v^T with v = [1, a[i, i+2..]] (rows i+1..)
function gebd2(a: Float64Array, M: number, N: number, fused = false, mvn = false) {
  const d = new Float64Array(N), e = new Float64Array(Math.max(0, N - 1));
  const tq = new Float64Array(N), tp = new Float64Array(Math.max(0, N - 1));
  for (let i = 0; i < N; i++) {
    pollInterrupt();
    const ii = i * M + i;
    tq[i] = larfg(a, ii, ii + 1, M - i - 1, 1);
    d[i] = a[ii];
    if (i < N - 1) {
      if (mvn) mvnReflect(a, ii, 1, M - i, tq[i], a, M, i, i + 1, false);
      else larfLeft(a, ii, 1, M - i, tq[i], a, M, i, i + 1, N, 0, fused);
      const ij = (i + 1) * M + i;
      tp[i] = larfg(a, ij, ij + M, N - i - 2, M);
      e[i] = a[ij];
      if (mvn) mvnReflect(a, ij, M, N - i - 1, tp[i], a, M, i + 1, i + 1, true);
      else larfRight(a, ij, M, N - i - 1, tp[i], a, M, i + 1, M, i + 1);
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
    // (dgeqrf, dormqr: R's upper triangle, n x n; on engine/nd where it is large enough, else unblocked)
    const F = qrNd(m, n) ? qrRun("qtc", m, n, k, (f, pa, _t, pc) => (f.set(a, pa), f.set(b, pc))) : null;
    if (F) {
      a.set(F.f64.subarray(F.a, F.a + m * n));
      b.set(F.f64.subarray(F.c, F.c + m * k));
    } else for (let j = 0; j < n; j++) {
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
      const tau = (lqTau = new Float64Array(m));
      const F = qrNd(n, m) ? qrRun("r", n, m, 0, (f, pa) => f.set(at, pa)) : null;
      if (F) {
        at.set(F.f64.subarray(F.a, F.a + n * m));
        tau.set(F.f64.subarray(F.tau, F.tau + m));
      } else for (let j = 0; j < m; j++) {
        pollInterrupt();
        const dj = j * n + j;
        tau[j] = larfg(at, dj, dj + 1, n - j - 1, 1);
        if (j < m - 1) larfLeft(at, dj, 1, n - j, tau[j], at, n, j, j + 1, m);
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
  if (lq && lqTau) {
    const at = lq, tau = lqTau;
    const F = qrNd(n, m) ? qrRun("qc", n, m, k, (f, pa, pt, pc) => (f.set(at, pa), f.set(tau, pt), f.set(z, pc))) : null;
    if (F) z.set(F.f64.subarray(F.c, F.c + n * k));
    else for (let j = m - 1; j >= 0; j--) larfLeft(at, j * n + j, 1, n - j, tau[j], z, n, j, 0, k);
  }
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

// The eigenvalues (ascending) and eigenvectors (columns) of the symmetric matrix A.  The reduction and the QL iteration
// (qlSymEig) take what is small beside the largest entry so far for 0, so eigh([[1e20, 0, 0], [0, 2, 1], [0, 1, 3]])
// had 2 and 3, not 1.38 and 3.62.  So a matrix with rows of very different sizes, by UNEVEN or more, is taken apart: the
// parts that no nonzero entry connects are solved each by itself.
const UNEVEN = 2 ** 20;
function symEig(A: Float64Array, n: number, upper = false): [Float64Array, Float64Array] {
  const size = rowSizes(A, n), [least, most] = range(size);
  if (!(most >= UNEVEN * least && most < Infinity)) return evenSymEig(A, n, most, upper);
  const values = new Float64Array(n), rows: Float64Array[] = [];
  const met = new Uint8Array(n);
  let done = 0;
  for (let first = 0; first < n; first++) {
    if (met[first]) continue;
    const part = [first];
    met[first] = 1;
    for (let q = 0; q < part.length; q++) {
      const row = part[q] * n;
      for (let j = 0; j < n; j++) if (!met[j] && A[row + j] !== 0) met[j] = part.push(j) && 1;
    }
    const m = part.length, [low, high] = range(Float64Array.from(part, (i) => size[i])), uneven = high >= UNEVEN * low;
    const entries = (rows: number[]) => {
      const B = new Float64Array(m * m);
      for (let i = 0; i < m; i++) for (let j = 0; j < m; j++) B[i * m + j] = A[rows[i] * n + rows[j]];
      return B;
    };
    let found: [Float64Array, Float64Array] | null = null;
    if (uneven && m <= JACOBI_ROWS) {
      part.sort((i, j) => size[i] - size[j] || i - j);
      found = jacobiEig(entries(part), m, high);
    }
    if (!found) {
      part.sort((i, j) => i - j);
      const B = entries(part);
      // (scaled down, small rows beside entries over 2^400 would vanish: only if the numbers overflow as they are)
      if (uneven && high > 1) {
        found = qlSymEig(B, m);
        if (found.some((x) => x.some((v) => !Number.isFinite(v)))) found = null;
      }
      found ??= evenSymEig(B, m, high, upper, n <= SMALL_EIG);
    }
    const [w, V] = found;
    for (let c = 0; c < m; c++) {
      const v = new Float64Array(n);
      for (let i = 0; i < m; i++) v[part[i]] = V[i * m + c];
      values[done++] = w[c];
      rows.push(v);
    }
  }
  const order = Array.from(values.keys()).sort((x, y) => values[x] - values[y]);
  const vec = new Float64Array(n * n);
  // (each vector's sign as LAPACK's has it)
  const like = n <= SMALL_EIG ? smallSymEig(A, n, upper) : null;
  order.forEach((src, dst) => {
    let dot = 0;
    if (like) for (let i = 0; i < n; i++) dot += rows[src][i] * like[1][i * n + dst];
    for (let i = 0; i < n; i++) vec[i * n + dst] = dot < 0 ? -rows[src][i] : rows[src][i];
  });
  return [Float64Array.from(order, (i) => values[i]), vec];
}

// LAPACK's dsyevd of n <= SMALL_EIG rows (dsytd2, dsteqr on the tridiagonal, dormtr), for a finite A: the eigenvalues
// (ascending) and the eigenvectors (columns), with the signs NumPy's have. upper: as from the upper triangle, whose
// reduction is the lower one's of the reversed matrix. Null when it doesn't converge.
const SMALL_EIG = 25;
function smallSymEig(A: Float64Array, n: number, upper: boolean): [Float64Array, Float64Array] | null {
  const a = new Float64Array(n * n), d = new Float64Array(n), e = new Float64Array(n), tau = new Float64Array(n);
  const at = (i: number) => (upper ? n - 1 - i : i);
  // (its scaling, by a factor that is no power of 2: [[9, 15], [15, 25]] * 2^600 has the eigenvalue 0 with it)
  const [, most] = range(rowSizes(A, n));
  const scale = most > 0 && most < 2 ** -485 ? 2 ** -485 / most : most > 2 ** 485 ? 2 ** 485 / most : 1;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) a[j * n + i] = A[at(i) * n + at(j)] * scale;
  for (let i = 0; i < n - 1; i++) {
    const c = i * n, t = larfg(a, c + i + 1, c + i + 2, n - i - 2, 1), len = n - i - 1;
    e[i] = a[c + i + 1];
    if (t !== 0) {
      const v = lvec(a, c + i + 1, 1, len), w = new Float64Array(len);
      // (the upper triangle's matrix lies reversed here: its loops run from the other end, by sg)
      const top = (i + 1) * (n + 1), sg = upper ? -1 : 1, v0 = upper ? len - 1 : 0, a0 = top + v0 * (n + 1);
      symv(len, t, a, a0, n, v, v0, sg, w);
      let dot = 0;
      for (let j = 0; j < len; j++) dot += w[j] * v[v0 + sg * j];
      const half = -0.5 * t * dot;
      for (let j = 0; j < len; j++) w[j] += half * v[v0 + sg * j];
      for (let j = 0; j < len; j++) {
        const vj = -v[j], wj = -w[v0 + sg * j];
        // (two updates, each rounded, as dsyr2's)
        for (let k = j, q = top + j * n; k < len; k++) a[q + k] = a[q + k] + vj * w[v0 + sg * k] + wj * v[k];
      }
    }
    tau[i] = t;
  }
  for (let i = 0; i < n; i++) d[i] = a[i * n + i];
  if (upper) {
    flip(d, 0, n);
    flip(e, 0, n - 1);
  }
  // (row j of z: the tridiagonal's eigenvector j)
  const z = new Float64Array(n * n);
  for (let i = 0; i < n; i++) z[i * n + i] = 1;
  if (!steqr(n, d, e, z)) return null;
  if (upper) for (let j = 0; j < n; j++) flip(z, j * n, n);
  for (let i = n - 2; i >= 0; i--) larfLeft(a, i * n + i + 1, 1, n - i - 1, tau[i], z, n, i + 1, 0, n);
  const V = new Float64Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) V[at(i) * n + j] = z[j * n + i];
  if (scale !== 1) for (let i = 0; i < n; i++) d[i] *= 1 / scale;
  return [d, V];
}

// OpenBLAS's dsymv, w = t A x from the lower (or upper) triangle, in its order of operations (four columns at a time in
// the lower one): the signs of the eigenvectors, and an eigenvalue that is exactly 0, depend on the last bits of the
// reduction.  Up to 13 rows its kernels for every processor give these
function symv(n: number, t: number, a: Float64Array, a0: number, ld: number, x: Float64Array, x0: number, sg: number, w: Float64Array): void {
  // (the entry in row r, column c is a[a0 + sg (c ld + r)], x's entry i x[x0 + sg i]; sg -1: the upper triangle)
  w.fill(0);
  let j = 0;
  if (sg > 0) for (; j + 4 <= n; j += 4) {
    const c0 = a0 + j * ld, c1 = c0 + ld, c2 = c1 + ld, c3 = c2 + ld;
    const p0 = t * x[x0 + j], p1 = t * x[x0 + j + 1], p2 = t * x[x0 + j + 2], p3 = t * x[x0 + j + 3];
    let q0 = 0, q1 = 0, q2 = 0, q3 = 0;
    w[j] += p0 * a[c0 + j];
    w[j + 1] += p1 * a[c1 + j + 1];
    w[j + 2] += p2 * a[c2 + j + 2];
    w[j + 3] += p3 * a[c3 + j + 3];
    for (let i = j + 1; i < n; i++) {
      const xi = x[x0 + i];
      let y = w[i] + p0 * a[c0 + i];
      q0 += a[c0 + i] * xi;
      if (i > j + 1) {
        y += p1 * a[c1 + i];
        q1 += a[c1 + i] * xi;
      }
      if (i > j + 2) {
        y += p2 * a[c2 + i];
        q2 += a[c2 + i] * xi;
      }
      if (i > j + 3) {
        y += p3 * a[c3 + i];
        q3 += a[c3 + i] * xi;
      }
      w[i] = y;
    }
    w[j] += t * q0;
    w[j + 1] += t * q1;
    w[j + 2] += t * q2;
    w[j + 3] += t * q3;
  }
  for (; j < n; j++) {
    const p = t * x[x0 + sg * j], c = a0 + sg * j * ld;
    let q = 0;
    if (sg > 0) w[j] += p * a[c + j];
    for (let i = sg > 0 ? j + 1 : 0, to = sg > 0 ? n : j; i < to; i++) {
      const e = a[c + sg * i];
      w[i] += p * e;
      q += e * x[x0 + sg * i];
    }
    w[j] += sg > 0 ? t * q : p * a[c - j] + t * q;
  }
}

// the len entries of x from o, in the opposite order
function flip(x: Float64Array, o: number, len: number): void {
  for (let i = o, j = o + len - 1; i < j; i++, j--) [x[i], x[j]] = [x[j], x[i]];
}

// LAPACK's dsteqr: the eigenvalues of the symmetric tridiagonal d (n), e (n - 1) into d, ascending, the rows of z (n x n)
// rotated with them, by QL or QR on each block, whichever starts from its smaller end. False when it doesn't converge
function steqr(n: number, d: Float64Array, e: Float64Array, z: Float64Array): boolean {
  const eps2 = LS_EPS * LS_EPS, big = Math.sqrt(1 / LS_SAFMIN) / 3, small = Math.sqrt(LS_SAFMIN) / eps2;
  const cs = new Float64Array(n), sn = new Float64Array(n);
  let left = 30 * n;
  for (let start = 0; start < n; ) {
    let stop = start;
    for (; stop < n - 1; stop++) {
      const t = Math.abs(e[stop]);
      if (t <= Math.sqrt(Math.abs(d[stop])) * Math.sqrt(Math.abs(d[stop + 1])) * LS_EPS) {
        e[stop] = 0;
        break;
      }
    }
    const first = start, len = stop - start + 1;
    if (len === 1) {
      start++;
      continue;
    }
    let norm = 0;
    for (let i = first; i <= stop; i++) norm = Math.max(norm, Math.abs(d[i]), i < stop ? Math.abs(e[i]) : 0);
    const to = norm > big ? big : norm < small ? small : norm;
    const rescale = (from: number, to: number) => {
      lascl(d, from, to, first, len);
      lascl(e, from, to, first, len - 1);
    };
    if (to !== norm) rescale(norm, to);
    // dir 1: QL, l going up to end; -1: QR, l going down. off(i): the entry of e between i and i + dir
    const dir = Math.abs(d[stop]) < Math.abs(d[first]) ? -1 : 1, off = dir === 1 ? 0 : -1;
    const end = dir === 1 ? stop : first;
    let l = dir === 1 ? first : stop;
    while ((end - l) * dir >= 0) {
      let m = l;
      for (; m !== end; m += dir) {
        const t = Math.abs(e[m + off]);
        if (t * t <= eps2 * Math.abs(d[m]) * Math.abs(d[m + dir]) + LS_SAFMIN) {
          e[m + off] = 0;
          break;
        }
      }
      if (m === l) {
        l += dir;
        continue;
      }
      const lo = Math.min(l, m);
      if (m === l + dir) {
        [d[lo], d[lo + 1], cs[0], sn[0]] = laev2(d[lo], e[lo], d[lo + 1]);
        e[lo] = 0;
        lasrRows(false, z, n, lo, 2, cs, sn);
        l += 2 * dir;
        continue;
      }
      if (left-- === 0) return false;
      pollInterrupt();
      let p = d[l], g = (d[l + dir] - p) / (2 * e[l + off]);
      g = d[m] - p + e[l + off] / (g + fsign(lapy2(g, 1), g));
      let s = 1, c = 1;
      p = 0;
      for (let i = m - dir; (i - l) * dir >= 0; i -= dir) {
        const f = s * e[i + off], b = c * e[i + off];
        let r: number;
        [c, s, r] = lartg(g, f);
        if (i !== m - dir) e[i + dir + off] = r;
        g = d[i + dir] - p;
        r = (d[i] - g) * s + 2 * c * b;
        p = s * r;
        d[i + dir] = g + p;
        g = c * r - b;
        cs[i + off - lo] = c;
        sn[i + off - lo] = -s * dir;
      }
      lasrRows(dir === 1, z, n, lo, Math.abs(m - l) + 1, cs, sn);
      d[l] -= p;
      e[l + off] = g;
    }
    if (to !== norm) rescale(to, norm);
    start = stop + 1;
  }
  for (let i = 0; i < n - 1; i++) {
    let k = i;
    for (let j = i + 1; j < n; j++) if (d[j] < d[k]) k = j;
    if (k === i) continue;
    [d[i], d[k]] = [d[k], d[i]];
    for (let j = 0; j < n; j++) [z[i * n + j], z[k * n + j]] = [z[k * n + j], z[i * n + j]];
  }
  return true;
}

// LAPACK's dlaev2: [[a, b], [b, c]]'s eigenvalues rt1 (the larger in size) and rt2, and rt1's unit vector (cs, sn)
function laev2(a: number, b: number, c: number): [number, number, number, number] {
  const sm = a + c, df = a - c, adf = Math.abs(df), tb = b + b, ab = Math.abs(tb);
  const [mx, mn] = Math.abs(a) > Math.abs(c) ? [a, c] : [c, a];
  const rt = adf > ab ? adf * Math.sqrt(1 + (ab / adf) ** 2) : adf < ab ? ab * Math.sqrt(1 + (adf / ab) ** 2) : ab * Math.SQRT2;
  const s1 = sm < 0 ? -1 : 1, s2 = df >= 0 ? 1 : -1;
  const rt1 = 0.5 * (sm + s1 * rt), rt2 = sm === 0 ? -0.5 * rt : (mx / rt1) * mn - (b / rt1) * b;
  const q = df + s2 * rt;
  let cs1: number, sn1: number;
  if (Math.abs(q) > ab) {
    const ct = -tb / q;
    sn1 = 1 / Math.sqrt(1 + ct * ct);
    cs1 = ct * sn1;
  } else if (ab === 0) [cs1, sn1] = [1, 0];
  else {
    const tn = -q / tb;
    cs1 = 1 / Math.sqrt(1 + tn * tn);
    sn1 = tn * cs1;
  }
  return s1 === s2 ? [rt1, rt2, -sn1, cs1] : [rt1, rt2, cs1, sn1];
}

// the largest size of an entry in each row
function rowSizes(A: Float64Array, n: number): Float64Array {
  const size = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let t = 0;
    for (let j = 0; j < n; j++) t = Math.max(t, Math.abs(A[i * n + j])); // (NaN stays NaN)
    size[i] = t;
  }
  return size;
}

// the smallest one that isn't 0 (Infinity: none) and the largest one of size
function range(size: Float64Array): [number, number] {
  let least = Infinity, most = 0;
  for (const t of size) {
    if (t > 0) least = Math.min(least, t);
    most = Math.max(most, t);
  }
  return [least, most];
}

// x 2^k, 2^k in two factors, each in range
function timesPower2(x: Float64Array, k: number): Float64Array {
  const a = 2 ** (k >> 1), b = 2 ** (k - (k >> 1));
  const y = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] * a * b;
  return y;
}

// smallSymEig (small: the whole matrix has at most SMALL_EIG rows), or qlSymEig with the largest entry, of size most,
// brought to about 1 where its square may be out of range
function evenSymEig(A: Float64Array, n: number, most: number, upper: boolean, small = n <= SMALL_EIG): [Float64Array, Float64Array] {
  const found = small && most < Infinity ? smallSymEig(A, n, upper) : null;
  if (found) return found;
  if (!(most > 2 ** 400 || most < 2 ** -400) || most === 0 || most === Infinity) return qlSymEig(A, n);
  const k = ilogb(most), [w, V] = qlSymEig(timesPower2(A, -k), n);
  return [timesPower2(w, k), V];
}

// Jacobi's eigenvalue iteration on the symmetric matrix A, its rows in ascending order of size: the eigenvalues, in no
// order, and the eigenvectors as columns; null for one to leave to QL.  Each entry is brought below a rounding error of its own row's and column's
// diagonal ones, not of the largest one, which keeps the digits of small eigenvalues (Demmel and Veselic, SIAM J. Matrix
// Anal. Appl. 13, 1992).  The rows of large entries first: a rotation of two small rows before the large ones that both
// connect to are out of the way would mix them for good.  Of JACOBI_ROWS rows at most, as each sweep takes n^3 steps.
const JACOBI_ROWS = 200;
function jacobiEig(A0: Float64Array, n: number, most: number): [Float64Array, Float64Array] | null {
  // (no entry is squared.  Small matrices are scaled up, away from the subnormal numbers; large ones down only if the
  // eigenvalues' sums overflow)
  let k = Math.max(Math.min(ilogb(most) - 1000, 0), -2000);
  // (a matrix that isn't positive definite, which the rotations soon show, has no such guarantee: in twice the
  // precision if its numbers have the range, or, where that is too slow, by QL)
  let least = 2000;
  for (const x of A0) if (x !== 0) least = Math.min(least, ilogb(x));
  const wide = ilogb(most) - least >= 1700;
  for (;;) {
    const A = timesPower2(A0, -k), V = new Float64Array(n * n); // (V: the eigenvectors as rows)
    for (let i = 0; i < n; i++) V[i * n + i] = 1;
    let left = true;
    for (let sweep = 0; left; sweep++) {
      if (sweep > 100) linalgError("Eigenvalues did not converge");
      left = false;
      for (let j = n - 1; j > 0; j--) {
        pollInterrupt();
        for (let i = j - 1; i >= 0; i--) {
          const x = A[i * n + j], p = A[i * n + i], q = A[j * n + j];
          if (Math.abs(x) <= 2 ** -53 * Math.sqrt(Math.abs(p)) * Math.sqrt(Math.abs(q))) continue;
          left = true;
          if (!(p > 0 && q > 0 && Math.abs(x) < Math.sqrt(p) * Math.sqrt(q))) {
            if (n > JACOBI2_ROWS) return null;
            if (!wide) return jacobiEig2(A0, n, most);
          }
          const half = q / 2 - p / 2;
          const t = half === 0 ? 1 : (half > 0 ? x : -x) / (Math.abs(half) + hypot(half, x));
          const c = 1 / Math.sqrt(1 + t * t), s = t * c;
          rotate(A, i * n, j * n, n, c, s);
          rotate(V, i * n, j * n, n, c, s);
          for (let k = 0; k < n; k++) {
            A[k * n + i] = A[i * n + k];
            A[k * n + j] = A[j * n + k];
          }
          A[i * n + i] = p - t * x;
          A[j * n + j] = q + t * x;
          A[i * n + j] = A[j * n + i] = 0;
        }
      }
    }
    const w = new Float64Array(n), U = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      w[i] = A[i * n + i];
      for (let j = 0; j < n; j++) U[j * n + i] = V[i * n + j];
    }
    let finite = true;
    for (const x of w) finite &&= Number.isFinite(x);
    if (k > 0 || finite) return [timesPower2(w, k), U];
    k = Math.max(ilogb(most) - 1000, 1);
  }
}

// jacobiEig in double-double arithmetic: each number the sum of two float64s, h + l, l at most a rounding error of h
// (Dekker, Numer. Math. 18, 1971).  The functions leave their result in H and L.
const JACOBI2_ROWS = 40;
let H = 0, L = 0;
function mul2(ah: number, al: number, bh: number, bl: number): void {
  const p = ah * bh, u = 134217729 * ah, v = 134217729 * bh;
  const a1 = u - (u - ah), a2 = ah - a1, b1 = v - (v - bh), b2 = bh - b1;
  const e = a1 * b1 - p + a1 * b2 + a2 * b1 + a2 * b2 + (ah * bl + al * bh);
  H = p + e;
  L = e - (H - p);
}
function add2(ah: number, al: number, bh: number, bl: number): void {
  let h = ah + bh;
  const t = h - ah;
  let e = ah - (h - t) + (bh - t);
  const g = al + bl, u = g - al, f = al - (g - u) + (bl - u);
  e += g;
  const w = h + e;
  e = e - (w - h) + f;
  h = w + e;
  L = e - (h - w);
  H = h;
}
function div2(ah: number, al: number, bh: number, bl: number): void {
  const q = ah / bh;
  mul2(q, 0, bh, bl);
  add2(ah, al, -H, -L);
  const r = H / bh;
  mul2(r, 0, bh, bl);
  // (a - q b - r b, over b)
  const rh = H, rl = L;
  mul2(q, 0, bh, bl);
  add2(ah, al, -H, -L);
  add2(H, L, -rh, -rl);
  const z = H / bh;
  add2(q, 0, r, 0);
  add2(H, L, z, 0);
}
function sqrt2(ah: number, al: number): void {
  const r = Math.sqrt(ah);
  mul2(r, 0, r, 0);
  add2(ah, al, -H, -L);
  add2(r, 0, H / (2 * r), 0);
}

function jacobiEig2(A0: Float64Array, n: number, most: number): [Float64Array, Float64Array] {
  // (the largest entry about 2^850, so that no product with one near 1 overflows, nor its error underflows)
  const k = ilogb(most) - 850;
  const A = timesPower2(A0, -k), E = new Float64Array(n * n), V = new Float64Array(n * n);
  for (let i = 0; i < n; i++) V[i * n + i] = 1;
  let left = true;
  for (let sweep = 0; left; sweep++) {
    if (sweep > 100) linalgError("Eigenvalues did not converge");
    left = false;
    for (let j = n - 1; j > 0; j--) {
      pollInterrupt();
      for (let i = j - 1; i >= 0; i--) {
        const ij = i * n + j, ii = i * n + i, jj = j * n + j;
        const x = A[ij], xl = E[ij], p = A[ii], pl = E[ii], q = A[jj], ql = E[jj];
        if (Math.abs(x) <= 2 ** -80 * Math.sqrt(Math.abs(p)) * Math.sqrt(Math.abs(q)) || Math.abs(x) < 2 ** -1000) continue;
        left = true;
        // (t, the smaller root of t^2 + 2 z t = 1, z = (q - p) / (2 x))
        add2(q, ql, -p, -pl);
        const d = H, dl = L;
        let t: number, tl: number;
        if (Math.abs(d) > 2 ** 110 * Math.abs(x)) div2(x, xl, d, dl);
        else {
          div2(d / 2, dl / 2, x, xl);
          const neg = H < 0, z = neg ? -H : H, zl = neg ? -L : L;
          mul2(z, zl, z, zl);
          add2(H, L, 1, 0);
          sqrt2(H, L);
          add2(H, L, z, zl);
          div2(neg ? -1 : 1, 0, H, L);
        }
        t = H, tl = L;
        mul2(t, tl, t, tl);
        add2(H, L, 1, 0);
        sqrt2(H, L);
        div2(1, 0, H, L);
        const c = H, cl = L;
        mul2(t, tl, c, cl);
        const s = H, sl = L;
        for (let m = 0; m < n; m++) {
          if (m === i || m === j) continue;
          const im = i * n + m, jm = j * n + m, y = A[im], yl = E[im], z = A[jm], zl = E[jm];
          if (y === 0 && z === 0) continue;
          mul2(c, cl, y, yl);
          let h = H, l = L;
          mul2(s, sl, z, zl);
          add2(h, l, -H, -L);
          A[im] = A[m * n + i] = H;
          E[im] = E[m * n + i] = L;
          mul2(s, sl, y, yl);
          h = H, l = L;
          mul2(c, cl, z, zl);
          add2(h, l, H, L);
          A[jm] = A[m * n + j] = H;
          E[jm] = E[m * n + j] = L;
        }
        rotate(V, i * n, j * n, n, c, s);
        mul2(t, tl, x, xl);
        const g = H, gl = L;
        add2(p, pl, -g, -gl);
        A[ii] = H, E[ii] = L;
        add2(q, ql, g, gl);
        A[jj] = H, E[jj] = L;
        A[ij] = A[j * n + i] = E[ij] = E[j * n + i] = 0;
      }
    }
  }
  const w = new Float64Array(n), U = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    w[i] = A[i * n + i];
    for (let j = 0; j < n; j++) U[j * n + i] = V[i * n + j];
  }
  return [timesPower2(w, k), U];
}

// the rows of A at o and p, n long, turned by the angle of cosine c and sine s
function rotate(A: Float64Array, o: number, p: number, n: number, c: number, s: number): void {
  for (let k = 0; k < n; k++) {
    const y = A[o + k], z = A[p + k];
    A[o + k] = c * y - s * z;
    A[p + k] = s * y + c * z;
  }
}

// (TINY, FAINT and UP as in kernels/src/eigen.rs, which says what they are for: numbers that have lost digits, below
// 2^-1022, make neither a rotation nor a reflection)
const TINY = 2 ** -966, FAINT = 2 ** -900, UP = 2 ** 600;
function qlSymEig(A: Float64Array, n: number): [Float64Array, Float64Array] {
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
      if (Math.abs(e[m]) <= eps * tst1 + TINY) break;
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
      } while (Math.abs(e[l]) > eps * tst1 + TINY);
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

// ------------------------------------------------------------------ general eigenproblem

// Balancing, as LAPACK 3.12's dgebal with job 'B' (ported from its Fortran, modified BSD: NOTICE.md): first a
// permutation P that moves rows and columns isolating an eigenvalue (all other entries in the active block zero) to
// the bottom and top, then a diagonal similarity D^-1 B D of the remaining block lo..hi by powers of two, making its
// rows and columns of comparable size. LAPACK's dgeev, so NumPy's eig, and MATLAB's eig balance by default; without it
// a badly scaled companion matrix loses its small eigenvalues ((x^2 + 1e20 x + 1)(x^2 + 3x + 2) gave 0 for -1e-20).
// a: n x n by columns, overwritten. Returns lo, hi (from 1) and scale: D(j) for j in lo..hi, else the row and column
// exchanged with j. A sweep that changes nothing ends it, as dgebal (each change makes a row and its column together 5%
// smaller, so one comes); interrupts are polled at each row or column searched and scaled. permuteOnly: job 'P'.
function balance(a: Float64Array, n: number, permuteOnly = false): { lo: number; hi: number; scale: Float64Array } {
  const scale = new Float64Array(n + 1).fill(1), o = -1 - n;
  // (columns i and m of rows 1..l, rows i and m of columns k..n)
  const exchange = (i: number, m: number, k: number, l: number) => {
    scale[m] = i;
    if (i === m) return;
    for (let r = 1; r <= l; r++) {
      const p = o + r + i * n, q = o + r + m * n, t = a[p];
      a[p] = a[q];
      a[q] = t;
    }
    for (let c = k; c <= n; c++) {
      const p = o + i + c * n, q = o + m + c * n, t = a[p];
      a[p] = a[q];
      a[q] = t;
    }
  };
  let k = 1, l = n;
  // (rows isolating an eigenvalue, to the bottom)
  for (let again = true; again;) {
    again = false;
    for (let i = l; i >= 1; i--) {
      pollInterrupt();
      let j = 1;
      while (j <= l && (j === i || a[o + i + j * n] === 0)) j++;
      if (j <= l) continue;
      exchange(i, l, k, l);
      again = true;
      if (l === 1) return { lo: 1, hi: 1, scale };
      l--;
    }
  }
  // (columns isolating one, to the top)
  for (let again = true; again;) {
    again = false;
    for (let j = k; j <= l; j++) {
      pollInterrupt();
      let i = k;
      while (i <= l && (i === j || a[o + i + j * n] === 0)) i++;
      if (i <= l) continue;
      exchange(j, k, k, l);
      again = true;
      k++;
    }
  }
  if (permuteOnly) return { lo: k, hi: l, scale };
  const sfmin1 = 2 ** -970, sfmax1 = 2 ** 970, sfmin2 = 2 ** -969, sfmax2 = 2 ** 969;
  for (let again = true; again;) {
    again = false;
    for (let i = k; i <= l; i++) {
      pollInterrupt();
      // (the norms over the active block; ca and ra, the largest entries of the whole column and row, which the
      // scaling applies to)
      let c = nrm2x87(a, o + k + i * n, l - k + 1, 1), r = nrm2x87(a, o + i + k * n, l - k + 1, n), ca = 0, ra = 0;
      for (let j = 1; j <= l; j++) ca = Math.max(ca, Math.abs(a[o + j + i * n]));
      for (let j = k; j <= n; j++) ra = Math.max(ra, Math.abs(a[o + i + j * n]));
      if (c === 0 || r === 0) continue;
      let g = r / 2, f = 1;
      const s = c + r;
      while (c < g && Math.max(f, c, ca) < sfmax2 && Math.min(r, g, ra) > sfmin2) {
        f *= 2;
        c *= 2;
        ca *= 2;
        r /= 2;
        g /= 2;
        ra /= 2;
      }
      g = c / 2;
      while (g >= r && Math.max(r, ra) < sfmax2 && Math.min(f, c, g, ca) > sfmin2) {
        f /= 2;
        c /= 2;
        g /= 2;
        ca /= 2;
        r *= 2;
        ra *= 2;
      }
      if (c + r >= 0.95 * s) continue;
      if (f < 1 && scale[i] < 1 && f * scale[i] <= sfmin1) continue;
      if (f > 1 && scale[i] > 1 && scale[i] >= sfmax1 / f) continue;
      scale[i] *= f;
      again = true;
      for (let j = k; j <= n; j++) a[o + i + j * n] *= 1 / f;
      for (let j = 1; j <= l; j++) a[o + j + i * n] *= f;
    }
  }
  return { lo: k, hi: l, scale };
}

// z (by columns) = P z, P balance's permutation
function unpermute(z: Float64Array, n: number, lo: number, hi: number, scale: Float64Array): void {
  const back = (i: number) => {
    for (let j = 0, p = i - 1, q = scale[i] - 1; j < n; j++, p += n, q += n) {
      const t = z[p];
      z[p] = z[q];
      z[q] = t;
    }
  };
  for (let i = lo - 1; i >= 1; i--) back(i);
  for (let i = hi + 1; i <= n; i++) back(i);
}

function transposed(a: Float64Array, n: number): Float64Array {
  const r = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) r[j * n + i] = a[i * n + j];
  return r;
}

// The index in w of the number nearest to each of `target`, none used twice, the first of equals (n complex numbers,
// interleaved, in each)
function pairSpectra(w: Float64Array, target: Float64Array, n: number): Int32Array {
  const left = Array.from({ length: n }, (_, i) => i), out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 255) pollInterrupt();
    let best = 0, least = Infinity;
    for (let h = 0; h < left.length; h++) {
      const j = left[h], x = FD.v8hypot(w[2 * j] - target[2 * i], w[2 * j + 1] - target[2 * i + 1]);
      if (x < least) {
        least = x;
        best = h;
      }
    }
    out[i] = left[best];
    left.splice(best, 1);
  }
  return out;
}

function indices(ix: Int32Array): NDArray {
  const r = empty([ix.length], toDtype("int64"));
  r.data.set(ix);
  return r;
}

// Eigenvalues and eigenvectors of the general matrix A as LAPACK's dgeev gives them, in its order, balanced first
// unless nobalance: the real parts, the imaginary parts, and with `vectors` the eigenvectors by columns, each of length
// 1 (a pair's two columns are the real and the imaginary part of the vector of the eigenvalue above the axis, its
// largest component made real).
function genEig(A: Float64Array, n: number, nobalance: boolean, vectors: boolean): { d: Float64Array; e: Float64Array; z: Float64Array | null } {
  const h = new Float64Array(n * n);
  let anrm = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = A[i * n + j];
    h[j * n + i] = x;
    anrm = Math.max(anrm, Math.abs(x));
  }
  const smlnum = 2 ** -459, bignum = 2 ** 459;
  const cscale = anrm > 0 && anrm < smlnum ? smlnum : anrm > bignum ? bignum : 0;
  if (cscale) lascl(h, anrm, cscale);
  const { lo, hi, scale } = nobalance ? { lo: 1, hi: n, scale: null } : balance(h, n);
  const g = wasmGenEig(h, n, lo, hi, vectors) ?? special().geev(h, n, lo, hi, vectors);
  if (!g || g === "noconv") return linalgError("Eigenvalues did not converge");
  const { d, e, z } = g;
  if (z) {
    const times = (j: number, s: number) => {
      for (let i = j * n; i < j * n + n; i++) z[i] *= s;
    };
    for (let j = 0; j < n; j++) {
      const pair = e[j] !== 0, x = j * n, y = x + n;
      // (first to a largest element of 1, as dtrevc3: undoing the balancing then stays in range)
      let big = 0;
      for (let i = 0; i < n; i++) big = Math.max(big, Math.abs(z[x + i]) + (pair ? Math.abs(z[y + i]) : 0));
      times(j, 1 / big);
      if (pair) times(++j, 1 / big);
    }
    if (scale) {
      for (let i = lo; i <= hi; i++) if (scale[i] !== 1) for (let j = 0; j < n; j++) z[j * n + i - 1] *= scale[i];
      unpermute(z, n, lo, hi, scale);
    }
    for (let j = 0; j < n; j++) {
      const x = j * n, y = x + n;
      if (e[j] === 0) {
        times(j, 1 / nrm2x87(z, x, n, 1));
        continue;
      }
      const s = 1 / lapy2(nrm2x87(z, x, n, 1), nrm2x87(z, y, n, 1));
      times(j, s);
      times(++j, s);
      let k = 0, most = 0;
      for (let i = 0; i < n; i++) {
        const m = z[x + i] * z[x + i] + z[y + i] * z[y + i];
        if (m > most) {
          most = m;
          k = i;
        }
      }
      const [cs, sn] = lartg(z[x + k], z[y + k]);
      for (let i = 0; i < n; i++) {
        const t = cs * z[x + i] + sn * z[y + i];
        z[y + i] = cs * z[y + i] - sn * z[x + i];
        z[x + i] = t;
      }
      z[y + k] = 0;
    }
  }
  if (cscale) {
    lascl(d, cscale, anrm);
    lascl(e, cscale, anrm);
    // (an eigenvalue the exchanges isolate is a diagonal entry: that entry, not what the scaling and back leave of it,
    // which can be 0: NumPy's eigvals(diag([1e300, 1e-300])) is [1e300, 0])
    if (scale && hi - lo + 1 < n) {
      const at = Array.from({ length: n + 1 }, (_, i) => i);
      const swap = (i: number) => { [at[i], at[scale[i]]] = [at[scale[i]], at[i]]; };
      for (let i = n; i > hi; i--) swap(i);
      for (let i = 1; i < lo; i++) swap(i);
      for (let i = 1; i <= n; i++) if (i < lo || i > hi || lo === hi) d[i - 1] = A[(at[i] - 1) * (n + 1)];
    }
  }
  return { d, e, z };
}

// ------------------------------------------------------------------ SVD (one-sided Jacobi)

// Golub-Kahan-Reinsch SVD of an m x n matrix with m >= n (Householder
// bidiagonalization, then implicit shifted QR on the bidiagonal), as JAMA's
// SingularValueDecomposition (public domain).  Returns U's columns, S, V's columns.
function gkrSVD(Ain: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] {
  const r = wasmSVD(Ain, m, n);
  if (r === "noconv") linalgError("SVD did not converge");
  if (r) return r;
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
      const faint = s[k] < FAINT;
      if (s[k] !== 0) {
        if (faint) {
          for (let i = k; i < m; i++) work[i] = A[i][k] *= UP;
          s[k] = nrm2(work, k, m - k, 1);
        }
        if (A[k][k] < 0) s[k] = -s[k];
        for (let i = k; i < m; i++) A[i][k] /= s[k];
        A[k][k] += 1;
        if (faint) s[k] /= UP;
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
      const faint = e[k] < FAINT;
      if (e[k] !== 0) {
        if (faint) {
          for (let i = k + 1; i < n; i++) e[i] *= UP;
          e[k] = nrm2(e, k + 1, n - k - 1, 1);
        }
        if (e[k + 1] < 0) e[k] = -e[k];
        for (let i = k + 1; i < n; i++) e[i] /= e[k];
        e[k + 1] += 1;
        if (faint) e[k] /= UP;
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
  const up = n > GRADED_COLUMNS ? spread(n, s, e) : 0;
  if (up) {
    const rows = (X: Float64Array[], len: number) => Float64Array.from({ length: n * len }, (_, t) => X[t % len][Math.floor(t / len)]);
    const ut = rows(U, m), vt = rows(V, n);
    for (let i = 0; i < n; i++) s[i] *= up, e[i] *= up;
    if (!bdsqr(n, s, e, vt, n, ut, m, true, false, true)) linalgError("SVD did not converge");
    for (let i = 0; i < n; i++) s[i] /= up;
    return [columns(ut, n, m), s, columns(vt, n, n)];
  }
  const pp = p - 1, eps = 2 ** -52, tiny = TINY;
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
  // as columns
  const Ucols = Array.from({ length: nu }, (_, j) => Float64Array.from({ length: m }, (_, i) => U[i][j]));
  const Vcols = Array.from({ length: n }, (_, j) => Float64Array.from({ length: n }, (_, i) => V[i][j]));
  return [Ucols, s.slice(0, n), Vcols];
}

// gkrSVD's own iteration takes what is small beside the largest singular value for 0, so svd([[1e-50, 1, 0], [0, 1, 1], [0, 0,
// 1]]) had 0 for 5.77e-51.  So where the singular values span GRADED or more, dbdsqr's iteration (bdsqr) finds them, which
// keeps each one's own digits: above GRADED_COLUMNS columns gkrSVD itself takes it, where a bound on the bidiagonal matrix
// (spread) says that they may; up to there they are found again.  The
// bidiagonal matrix itself may have lost them, though: svdvals([[1e142, 0, 1e142], [0, 1, 0], [0, 0, 1e142]]) had 0 for 1.
// So where they differ from scaledSVD's, and those are proved right (certified), the result is that one
// (refinedSVD, of the whole matrix: a tall one's QR below loses them too).  Anything else stays as it was.
const GRADED = 2 ** 30, GRADED_COLUMNS = 50;
function gradedSVD(A: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] {
  const found = gkrSVD(A, m, n);
  return n <= GRADED_COLUMNS && graded(found[1]) ? bidiagonalSVD(A, m, n) ?? found : found;
}

function graded(S: Float64Array): boolean {
  let least = Infinity, most = 0;
  for (const x of S) {
    least = Math.min(least, x);
    most = Math.max(most, x);
  }
  return most < Infinity && most > 0 && least * GRADED <= most;
}

// 0 if the singular values of the n x n bidiagonal (d, e) surely span less than GRADED: the least of the numbers mu,
// dbdsqr's bound, is at most sqrt(n) times the smallest one, and at least a sqrt(n)-th of it.  Else the power of 2 to
// multiply d and e by, so that their largest entry is about 2^500 and no other one is small beside bdsqr's least number
function spread(n: number, d: Float64Array, e: Float64Array): number {
  let mu = Math.abs(d[0]), least = mu, most = mu;
  for (let i = 1; i < n; i++) {
    const x = Math.abs(d[i]), y = Math.abs(e[i - 1]);
    most = Math.max(most, x, y);
    if (mu !== 0) mu = x * (mu / (mu + y));
    if (mu < least) least = mu;
  }
  if (!(most < Infinity && most > 0 && least * GRADED <= most)) return 0;
  let up = 1;
  while (up < 2 ** 1000 && most * up < 2 ** 500) up *= 2;
  return up;
}

// the n rows of x, each of length len
function columns(x: Float64Array, n: number, len: number): Float64Array[] {
  return Array.from({ length: n }, (_, j) => x.slice(j * len, j * len + len));
}

// (of GRADED_COLUMNS columns at most: it takes 5 times as long there, 10 ms more, and 10 times and more above.  vectors: whether
// U and V are wanted; inverse: for a pseudoinverse)
function refinedSVD(A: Float64Array, m: number, n: number, found: [Float64Array[], Float64Array, Float64Array[]], vectors: boolean, inverse: boolean) {
  if (n > GRADED_COLUMNS || !graded(found[1])) return found;
  const exact = scaledSVD(A, m, n);
  if (!exact) return found;
  const [U, d, V] = found, [Ux, dx, Vx] = exact, order = Array.from(d.keys()).sort((i, j) => d[j] - d[i]);
  if (order.every((i, j) => Math.abs(d[i] - dx[j]) <= 1e-10 * dx[j]) || !certified(A, m, n, Ux, dx, Vx, vectors, inverse)) return found;
  // (the signs of the vectors as before)
  order.forEach((i, j) => {
    let s = 0;
    for (let k = 0; k < m; k++) s += U[i][k] * Ux[j][k];
    for (let k = 0; k < n; k++) s += V[i][k] * Vx[j][k];
    if (s < 0) for (const x of [Ux[j], Vx[j]]) for (let k = 0; k < x.length; k++) x[k] = -x[k];
  });
  return exact;
}

function bidiagonalSVD(A: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] | null {
  const { d, e, ut, vt } = bidiagonal(A, m, n, n, false);
  if (!bdsqr(n, d, e, vt, n, ut, m, true)) return null;
  return [columns(ut, n, m), d, columns(vt, n, n)];
}

// the m x n A (row-major, m >= n) as U B V^T: B's diagonal d and the one above it e, k rows of U^T and all of V^T
function bidiagonal(A: Float64Array, m: number, n: number, k: number, fused: boolean) {
  const W = new Float64Array(m * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < m; i++) W[j * m + i] = A[i * n + j];
  const { d, e, tq, tp } = gebd2(W, m, n, fused);
  const ut = new Float64Array(k * m), vt = new Float64Array(n * n);
  for (let i = 0; i < k; i++) ut[i * m + i] = 1;
  for (let i = 0; i < n; i++) vt[i * n + i] = 1;
  for (let i = n - 1; i >= 0; i--) {
    pollInterrupt();
    larfLeft(W, i * m + i, 1, m - i, tq[i], ut, m, i, i, k);
    if (i < n - 1) larfLeft(W, (i + 1) * m + i, m, n - i - 1, tp[i], vt, n, i + 1, i + 1, n);
  }
  return { d, e, ut, vt };
}

function svd(A: Float64Array, m: number, n: number, vectors: boolean, inverse = false): [Float64Array, Float64Array, Float64Array] {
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
    // (of a copy where refinedSVD needs it: it is overwritten)
    const [Q, R] = qr(N > GRADED_COLUMNS ? T : T.slice(), M, N, false);
    const [Wr, Sr, Vr] = gradedSVD(R, N, N);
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
  } else [Wcols, S, Vcols] = gradedSVD(T, M, N);
  [Wcols, S, Vcols] = refinedSVD(T, M, N, [Wcols, S, Vcols], vectors, inverse);
  // descending singular values
  const order = Array.from(S.keys()).sort((a, b) => S[b] - S[a]);
  const So = Float64Array.from(order.map((i) => S[i]));
  const Uo = new Float64Array(M * N), Vo = new Float64Array(N * N);
  order.forEach((src, dst) => {
    for (let i = 0; i < M; i++) Uo[i * N + dst] = Wcols[src][i];
    for (let i = 0; i < N; i++) Vo[i * N + dst] = Vcols[src][i];
  });
  // (the columns of zero singular values are orthonormal too: products of reflections and rotations like the others)
  return trans ? [Vo, So, Uo] : [Uo, So, Vo];
}

// Products used in Gaussian KDE covariance and resampling. NumPy's
// Haswell BLAS uses a fused sum for each matrix entry, or a 16-lane
// dot product for a pair of vectors. Even a rounded zero in the
// covariance can change a singular vector's sign and hence the draws.
function mvnDot(x: Float64Array, y: Float64Array, n: number) {
  const w = new Float64Array(16);
  let i = 0;
  for (; i < n - n % 16; i++) w[i % 16] = fma64(x[i], y[i], w[i % 16]);
  for (let d = 2; d <= 8; d *= 2) for (let j = 0; j < 16; j += 2 * d) {
    w[j] += w[j + d];
    w[j + 1] += w[j + 1 + d];
  }
  let s = w[0] + w[1];
  for (; i < n; i++) s += x[i] * y[i];
  return s;
}

// ------------------------------------------------------------------ the module

newBuiltinModule("_nplinalg", (m) => {
  // (numpy's import: where the host has an idle moment, it compiles engine/nd's module ahead)
  ndRequestWarm();
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  fn("set_error", (cls: any) => ((globalThis as any).__npLinAlgError = cls, null));
  fn("wasm", () => wasmKernels());
  fn("wasm_fma", () => wasmFusedFMA());
  // (det, slogdet, solve and inv with `exact`, as numpy.linalg calls them: a matrix that is singular as stored is so here
  // too, where rounding leaves a last pivot near 1e-16. Any other gets the same bits with and without it)
  fn("singular", (a: NDArray) => {
    // whether the square a is singular as stored, by its LU factorization, then exactly; false with an Inf or NaN
    const [n, c0] = dims(a);
    if (a.ndim !== 2 || n !== c0) raise(T.ValueError, "singular: A must be square");
    work(3 * n * n, "singular");
    const [A] = mat(a), L = lu(A, n);
    // (a computed pivot of 0 says nothing yet: rounding makes one for a regular matrix too)
    return (L.singular || maybeSingular(A, L.lu, 0, n, 1, n, L.piv)) && askExactly(A, n, "singular");
  });
  fn("_singular_asked", () => tuple([asked.tested, asked.exactly]));
  fn("maybe_singular", (re: NDArray, im: NDArray, f: NDArray, g: NDArray, order: NDArray) => {
    // whether the complex matrix re + i im has to be asked, by its packed factors f + i g and their rows' order
    const [n] = dims(re);
    for (const a of [re, im, f, g]) if (a.ndim !== 2 || a.shape[0] !== n || a.shape[1] !== n) raise(T.ValueError, "maybe_singular: the matrices must be square");
    if (order.ndim !== 1 || order.shape[0] !== n) raise(T.ValueError, "maybe_singular: the order must have n numbers");
    work(4 * n * n + 16 * n, "maybe_singular");
    const [A, B, F, G] = [re, im, f, g].map((a) => mat(a)[0]), o = ascontig(order.dt.name === "float64" ? order : npcopy(order, F64())).data;
    return maybeSingularComplex(A, B, F, G, n, Array.from({ length: n }, (_, i) => Number(o[i])));
  });
  fn("det", (a: NDArray, exact = false) => {
    // (mat's two copies, LU's working copy and WebAssembly's; on engine/nd, A as contiguous float64, A and the
    // work in the module's memory, and its scratch)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "det");
    const L = detLU(a, r0, nd, "det", !!exact), r = r0;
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
  fn("slogdet", (a: NDArray, exact = false) => {
    // (as det's)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "slogdet");
    const L = detLU(a, r0, nd, "slogdet", !!exact), r = r0;
    let sign = L.sign, logdet = 0;
    for (let i = 0; i < r; i++) {
      const v = L.d[i * L.s];
      if (v === 0) return tuple([0, -Infinity]);
      if (v < 0) sign = -sign;
      logdet += glibcLog(Math.abs(v));
    }
    return tuple([sign, logdet]);
  });
  fn("solve", (a: NDArray, b: NDArray, exact = false) => {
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
    const N = nd ? luNd(view(a), n, view(b2), bc, "solve", !!exact) : null;
    if (N) {
      if (N.singular) linalgError("Singular matrix");
      return out(N.x, vec ? [n] : [n, bc]);
    }
    const [A] = mat(a), [B] = mat(b2);
    const L = lu(A, n, !!exact);
    if (exact ? luSingular(A, n, L, "solve") : L.singular) linalgError("Singular matrix");
    const X = luSolve(L, n, B, bc, !!exact);
    return out(X, vec ? [n] : [n, bc]);
  });
  fn("upper_inverse", (a: NDArray) => {
    // U^-1 for the upper triangle of the real square U (Rill's chol2inv, lib/_rill/mat.py): column by column, rows
    // c down to 0, x[i][c] = (0 - u[i][i+1] x[i+1][c] - ... - u[i][c] x[c][c]) / u[i][i] (x[c][c] = 1 / u[c][c]),
    // each product subtracted in that order, never fused; X's strictly lower part 0. engine/nd's trinv where its
    // module has it (one built before it, from an older pin, hasn't), these loops elsewhere: the same IEEE operations
    // in the same order, so the same bits. Only the upper triangle is read; None if it has an Inf or NaN or its
    // diagonal a zero. Stop is checked between engine/nd's pieces and after each column here. (Memory: U's view or
    // copy, X and the result, 3 n^2; on engine/nd also its operands, 2 n^2)
    const [n, c0] = dims(a);
    if (a.ndim !== 2 || n !== c0) raise(T.ValueError, "upper_inverse: U must be square");
    const nd = useNd() && ndHasUpperInverse();
    work(3 * n * n + (nd ? 2 * n * n : 0), "upper_inverse");
    const U = view(a);
    if (nd) {
      // (past the module's memory's maximum, or a grow refused: a MemoryError, never the loops below)
      const X = ndUpperInverse(U, n, pollInterrupt);
      return X ? out(X, [n, n]) : null;
    }
    for (let i = 0; i < n; i++) {
      if (U[i * n + i] === 0) return null;
      for (let j = i; j < n; j++) if (!isFinite(U[i * n + j])) return null;
    }
    const X = new Float64Array(n * n);
    for (let c = 0; c < n; c++) {
      for (let i = c; i >= 0; i--) {
        let acc = i === c ? 1 : 0;
        for (let j = i + 1; j <= c; j++) acc -= U[i * n + j] * X[j * n + c];
        X[i * n + c] = acc / U[i * n + i];
      }
      upperInverseColumns++;
      pollInterrupt();
    }
    return out(X, [n, n]);
  });
  // (how many inverses, or pieces of one, upper_inverse has computed on engine/nd in this session, and how many
  // columns its own loops have: the tests' check of the backend, and of where a Stop ended it)
  fn("_upper_inverse_calls", () => ndUpperInverseCalls());
  fn("_upper_inverse_columns", () => upperInverseColumns);
  fn("mldivide", (a: NDArray, b: NDArray, exact = false) => {
    // MATLAB's A \ B for the real square A and the 2-D B (lib/_matlab.py _solve): (X, code, column, structure,
    // rcond) with code 1 solved, 2 singular (X holds MATLAB's Inf and NaN), 3 an
    // Inf or NaN in A or B (nothing computed, X None), 4 nearly singular (0 < rcond < eps); with `exact` (SciPy's calls,
    // never MATLAB's) 5 for a matrix that went to LU and is singular as stored though no pivot is 0. On engine/nd at every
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
      let near = false;
      const N = ndMatlabSolve(A, n, Bv, bc, exact ? (f, at, order) => (near = maybeSingular(A, f, at, 1, n, n, order())) : undefined);
      if (!N) return tuple([null, 3, 0, 0, NaN]);
      if (near && askExactly(A, n, "mldivide")) N.code = 5;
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
    if (exact && luSingular(A, n, L, "mldivide")) return tuple([out(X, [n, bc]), 5, 0, structure, rc]);
    return tuple([out(X, [n, bc]), rc > 0 && rc < 2.220446049250313e-16 ? 4 : 1, 0, structure, rc]);
  });
  // MATLAB's lu, det, rcond and eigs' shift-invert (lib/_matlab.py _lu_engine): the m x n real A's factors as
  // luMatlab forms them (with `divide` and `stop` as there), (LU, perm, sign, info, blocked). With `blocked` (lu
  // itself), a finite square A from LU_ND_MIN rows on engine/nd's blocked dgetrf (the same pivot rule; the blocked
  // schedule rounds differently, within about n*eps*growth: the coordinator's ruling, Dec 8), `blocked` true in the
  // result; det, rcond and eigs keep their own elimination at every size.
  fn("lu_factors", (a: NDArray, divide = false, blocked = false, stop = false, diagOnly = false, exact = false) => {
    const [m, n] = dims(a);
    if (a.ndim !== 2) raise(T.ValueError, "lu_factors: A must be a matrix");
    const nd = !!blocked && m === n && m >= LU_ND_MIN && useNd();
    // (the working copy and the output (only U's diagonal with `diagOnly`: det's), and a float64 copy of an A of
    // another type; on engine/nd, A, A and the work in the module's memory and its scratch, and the output)
    work((nd ? 4 : diagOnly ? 2 + +!!exact : 3) * m * n + (nd ? ndScratch() : 0), "lu");
    // (engine/nd's blocked LU has no Stop of its own: asked before and after it)
    if (nd) pollInterrupt();
    const N = nd ? ndLuFactors(view(a), n) : null;
    if (nd) pollInterrupt();
    if (N) {
      let info = 0;
      if (N.singular) for (let j = 0; j < n && !info; j++) if (N.lu[j * n + j] === 0) info = j + 1;
      return tuple([out(N.lu, [m, n]), out(N.perm, [m]), N.sign, info, true]);
    }
    // (one working copy, owned: ascontig's own copy where it made one; an Inf or NaN anywhere: info -1, and the
    // caller's own elimination runs instead)
    const c = ascontig(a.dt.name === "float64" ? a : npcopy(a, F64()));
    const A = c === a ? Float64Array.from(c.data.subarray(0, m * n)) : c.data.subarray(0, m * n);
    for (let i = 0; i < m * n; i++) if (!Number.isFinite(A[i])) return tuple([out([], [0]), out([], [0]), 1, -1, false]);
    const given = exact && m === n ? Float64Array.from(A) : null;
    const L = luMatlab(A, m, n, !!divide, !!stop);
    // (`exact`: info -2 for a square A that is singular as stored though no pivot is 0)
    if (given && !L.info && luSingular(given, n, { lu: L.lu, piv: L.perm, singular: false }, "lu")) L.info = -2;
    if (diagOnly) {
      const k = Math.min(m, n), d = new Float64Array(k);
      for (let i = 0; i < k; i++) d[i] = L.lu[i * n + i];
      return tuple([out(d, [k]), out(L.perm, [m]), L.sign, L.info, false]);
    }
    return tuple([out(L.lu, [m, n]), out(L.perm, [m]), L.sign, L.info, false]);
  });
  // X = A \ B from lu_factors' factors of a square A (LU, perm) and B (n x r), as lib/_matlab_eigs.py _lu_solve
  // solves: B's rows in perm's order, then x[i] - dot for L (its unit diagonal) and (x[i] - dot) / u_ii for U, each
  // dot summed in order from 0 (as numpy's 1-D dot here), column by column
  fn("lu_solve", (lu: NDArray, perm: NDArray, b: NDArray) => {
    const [n] = dims(lu), [br, r] = dims(b);
    if (br !== n || perm.ndim !== 1 || perm.shape[0] !== n) raise(T.ValueError, "lu_solve: the factors and B must have as many rows");
    work(n * n + 3 * n * r + n, "lu_solve");
    const [F] = mat(lu), [B] = mat(b), P = ascontig(perm.dt.name === "float64" ? perm : npcopy(perm, F64())).data;
    const X = new Float64Array(n * r);
    for (let i = 0; i < n; i++) for (let j = 0; j < r; j++) X[i * r + j] = B[P[i] * r + j];
    for (let j = 0; j < r; j++) {
      for (let i = 1; i < n; i++) {
        if ((i & 15) === 15) pollInterrupt();
        let s = 0;
        for (let c = 0; c < i; c++) s += F[i * n + c] * X[c * r + j];
        X[i * r + j] = X[i * r + j] - s;
      }
      for (let i = n - 1; i >= 0; i--) {
        if ((i & 15) === 15) pollInterrupt();
        let s = 0;
        for (let c = i + 1; c < n; c++) s += F[i * n + c] * X[c * r + j];
        X[i * r + j] = (X[i * r + j] - s) / F[i * n + i];
      }
    }
    return out(X, [n, r]);
  });
  // One of rcond's triangular solves with lu_factors' packed factors of a square A, as lib/_matlab.py _tri_solve
  // computes it: x[i] = (x[i] - dot) / diagonal, each dot summed in order from 0 (as numpy's 1-D dot here).
  // `kind`: 0 L \\ x (L's unit diagonal), 1 U \\ x, 2 U' \\ x, 3 L' \\ x.
  fn("lu_tri", (lu: NDArray, b: NDArray, kind: any) => {
    const [n] = dims(lu), k = Number(kind);
    if (b.ndim !== 1 || b.shape[0] !== n) raise(T.ValueError, "lu_tri: x must have as many elements as the factors' rows");
    // (the factors read in place where they are contiguous float64, as lu_factors returns them; x's copy)
    work(n * n + 2 * n, "lu_tri");
    const F = view(lu), x = Float64Array.from(ascontig(b.dt.name === "float64" ? b : npcopy(b, F64())).data.subarray(0, n));
    // (M's element (i, c): L or U itself, or its transpose)
    const M = k >= 2 ? (i: number, c: number) => F[c * n + i] : (i: number, c: number) => F[i * n + c];
    const unit = k === 0 || k === 3;
    if (k === 0 || k === 2) {
      for (let i = 0; i < n; i++) {
        if ((i & 15) === 15) pollInterrupt();
        let s = 0;
        for (let c = 0; c < i; c++) s += M(i, c) * x[c];
        x[i] = (x[i] - s) / (unit ? 1 : M(i, i));
      }
    } else {
      for (let i = n - 1; i >= 0; i--) {
        if ((i & 15) === 15) pollInterrupt();
        let s = 0;
        for (let c = i + 1; c < n; c++) s += M(i, c) * x[c];
        x[i] = (x[i] - s) / (unit ? 1 : M(i, i));
      }
    }
    return out(x, [n]);
  });
  fn("inv", (a: NDArray, exact = false) => {
    // (as det's, and the identity, the solution and the output)
    // (on engine/nd, at most as many: A as contiguous float64, A, the identity, the work and its scratch in the
    // module's memory, X and the output)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(10 * r0 * c0 + (nd ? ndScratch() : 0), "inv");
    const N = nd ? luNd(view(a), r0, null, r0, "inv", !!exact) : null;
    if (N) {
      if (N.singular) linalgError("Singular matrix");
      return out(N.x, [r0, r0]);
    }
    const [A, n] = mat(a);
    const L = lu(A, n, !!exact);
    if (exact ? luSingular(A, n, L, "inv") : L.singular) linalgError("Singular matrix");
    const I = new Float64Array(n * n);
    for (let i = 0; i < n; i++) I[i * n + i] = 1;
    return out(luSolve(L, n, I, n), [n, n]);
  });
  fn("qr", (a: NDArray, complete: any) => {
    // (mat's copy, the job, and Q (r x r when complete) and R, each with its output)
    const [r0, c0] = dims(a);
    const q0 = complete ? r0 : Math.min(r0, c0);
    work(r0 * c0 + qrUnits(r0, c0, q0, QR_ND_MIN) + 2 * r0 * q0 + 2 * q0 * c0, "qr");
    const [A, r, c] = mat(a);
    const [Q, R, qc] = qr(A, r, c, !!complete);
    return tuple([out(Q, [r, qc]), out(R, [complete ? r : Math.min(r, c), c])]);
  });
  // Q^T B without forming Q (MATLAB's [C, R] = qr(S, B)): (C, R), C with m rows when complete, else min(m, n)
  fn("qr_qtb", (sa: NDArray, sb: NDArray, complete: any) => {
    const [r0, c0] = dims(sa), [br, bc] = dims(sb);
    if (br !== r0) raise(T.ValueError, "qr_qtb: A and B must have the same number of rows");
    const rr = complete ? r0 : Math.min(r0, c0);
    // (mat's copies of A and B, the job, and C and R, each with its output)
    work(r0 * (c0 + bc) + qrUnits(r0, c0, bc, QR_ND_MIN, bc) + 2 * rr * (c0 + bc), "qr");
    const [A, r, c] = mat(sa);
    const [B, , nb] = mat(sb);
    const [C, R] = qrQtb(A, r, c, B, nb, !!complete);
    return tuple([out(C, [rr, nb]), out(R, [rr, c])]);
  });
  fn("scipy_qr", (a: NDArray, rq: boolean, mode: string, pivoting: boolean) => {
    const [m, n] = dims(a), k = Math.min(m, n), size = rq ? n : m;
    if (a.ndim !== 2 || !["float32", "float64", "complex64", "complex128"].includes(a.dt.name))
      raise(T.TypeError, "expected a real or complex floating-point matrix");
    const d = a.dt.cplx ? 2 : 1;
    const nq = mode === "raw" || mode === "r" ? 0 : mode === "economic" ? k : size;
    // A real matrix, without pivoting: the QR that numpy.linalg.qr runs (float32 computed in double, and rounded). A
    // very small one takes SciPy's own summation orders below, so a pivot that is rounding error has SciPy's sign.
    if (d === 1 && !rq && !pivoting && m * n * k > SCIPY_QR_WORK) {
      const min = nq ? QR_ND_MIN : QR_RAW_ND_MIN;
      work(m * n + qrUnits(m, n, nq, min) + 2 * m * n + m * nq + n + k, "qr");
      const [A] = mat(a), F = qrJob(nq ? "q" : "r", A, m, n, nq, min);
      const [h, t, p, Q] = [empty([m, n], a.dt), empty([k], a.dt), empty([n], toDtype("int32")), empty([m, nq], a.dt)];
      ndTranspose(F.f64, F.a, n, m, h.data as Float64Array, 0);
      if (nq) ndTranspose(F.f64, F.c, nq, m, Q.data as Float64Array, 0);
      t.data.set(F.f64.subarray(F.tau, F.tau + k));
      for (let i = 0; i < n; i++) p.data[i] = i;
      return tuple([h, t, p, Q]);
    }
    // Contiguous input, packed copy and output, Q and its output,
    // permutation, norms, tau, matrix-vector and panel workspaces.
    work(d * (3 * m * n + 2 * nq * size + 8 * (m + n) + qrPanelWork(m, n)), rq ? "rq" : "qr");
    const h = npcopy(a);
    const { q, tau, perm } = scipyQR(h.data, m, n, d, !!rq, nq, !!pivoting);
    const Q = empty(rq ? [nq, n] : [m, nq], a.dt);
    const t = empty([k], a.dt), p = empty([n], toDtype("int32"));
    Q.data.set(q);
    t.data.set(tau);
    p.data.set(perm);
    return tuple([h, t, p, Q]);
  });
  // scipy.linalg.qz of a square float64 or complex128 pencil: (AA, BB, alpha, beta, Q, Z, info), alpha complex and
  // beta of the pencil's type. info counts the eigenvalues that didn't converge.
  const pencil = (what: string, ...xs: NDArray[]): [number, number] => {
    const [n] = dims(xs[0]), dt = xs[0].dt;
    if (!["float64", "complex128"].includes(dt.name) || xs.some((x) => x.ndim !== 2 || x.shape[0] !== n || x.shape[1] !== n || x.dt.name !== dt.name))
      raise(T.TypeError, "expected square float64 or complex128 matrices of one shape");
    const d = dt.cplx ? 2 : 1;
    // Contiguous inputs, the four factors, their outputs, and the vectors and small blocks.
    work(12 * d * n * n + 32 * n + 1024, what);
    return [n, d];
  };
  const packed = (x: NDArray, n: number, d: number): Float64Array =>
    Float64Array.from(ascontig(x).data.subarray(0, d * n * n));
  const flipped = (x: Float64Array, n: number, d: number): Float64Array => {
    const r = new Float64Array(x.length);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let h = 0; h < d; h++) r[d * (j * n + i) + h] = x[d * (i * n + j) + h];
    return r;
  };
  const schurPair = (m: { n: number; d: number; a: Float64Array; b: Float64Array; q: Float64Array; z: Float64Array; alpha: Float64Array; beta: Float64Array }, last: any) => {
    const { n, d } = m, cdt = toDtype("complex128"), dt = d === 2 ? cdt : F64();
    const nd = (x: Float64Array, shape: number[], t = dt) => {
      const r = empty(shape, t);
      r.data.set(x);
      return r;
    };
    return tuple([
      nd(m.a, [n, n]), nd(m.b, [n, n]), nd(m.alpha, [n], cdt), nd(m.beta, [n]),
      nd(flipped(m.q, n, d), [n, n]), nd(flipped(m.z, n, d), [n, n]), last,
    ]);
  };
  fn("scipy_qz", (a: NDArray, b: NDArray) => {
    const [n, d] = pencil("qz", a, b);
    const m = special().generalizedSchur(packed(a, n, d), packed(b, n, d), n, d);
    return schurPair(m, m.info);
  });
  // scipy.linalg.ordqz's exchange: the eigenvalues whose entry of select isn't 0 go first. The same tuple, with
  // whether every exchange was accepted in place of info.
  fn("scipy_ordqz", (a: NDArray, b: NDArray, q: NDArray, z: NDArray, select: NDArray) => {
    const [n, d] = pencil("ordqz", a, b, q, z);
    if (select.ndim !== 1 || select.shape[0] !== n || select.dt.name !== "float64") raise(T.TypeError, "expected one flag for each eigenvalue");
    const m = {
      n, d, a: packed(a, n, d), b: packed(b, n, d), q: flipped(packed(q, n, d), n, d), z: flipped(packed(z, n, d), n, d),
      alpha: new Float64Array(2 * n), beta: new Float64Array(d * n),
    };
    return schurPair(m, special().reorderSchur(m, ascontig(select).data));
  });
  // LAPACK dgeqrf's output (numpy.linalg.qr's modes "raw" and "economic"): (the factored A, m x n, tau); with
  // `upper` (mode "r") R alone, min(m, n) x n, zero below the diagonal
  fn("qr_raw", (a: NDArray, upper = false) => {
    const [r0, c0] = dims(a);
    const k = Math.min(r0, c0);
    // (mat's copy, the job, and the results, each with its output)
    work(r0 * c0 + qrUnits(r0, c0, 0, QR_RAW_ND_MIN) + 2 * (upper ? k * c0 : r0 * c0 + k), "qr");
    const [A, r, c] = mat(a);
    const F = qrJob("r", A, r, c, 0, QR_RAW_ND_MIN);
    if (upper) return out(upperOf(F.f64, F.a, r, c, k), [k, c]);
    const H = new Float64Array(r * c);
    ndTranspose(F.f64, F.a, c, r, H, 0);
    return tuple([out(H, [r, c]), out(F.f64.slice(F.tau, F.tau + k), [k])]);
  });
  // numpy.linalg.lstsq (LAPACK dgelsd) of the m x n A and the m x k B: (x, the residual sums of squares, rank, s)
  fn("gelsd", (sa: NDArray, sb: NDArray, rcond: any) => {
    const [m, n] = dims(sa), [br, k] = dims(sb);
    if (br !== m) raise(T.ValueError, "gelsd: A and B must have the same number of rows");
    // (mat's copies, A's column-major copy and the bidiagonalized one, B's (max(m, n) rows), the bidiagonal's
    // right vectors, the solution's copies and the outputs)
    const mn = Math.min(m, n), mx = Math.max(m, n);
    // (and, where a QR first runs on engine/nd, its job in the module's memory)
    const nd = mx >= Math.floor(mn * 1.6) && qrNd(mx, mn) ? ndQrUnits(mx, mn, k) : 0;
    work(5 * m * n + 3 * mn * mn + 3 * m * k + 4 * mx * k + 8 * (m + n) + k + nd, "lstsq");
    const [A] = mat(sa), [B] = mat(sb);
    const [x, resid, rank, s] = gelsd(A, m, n, B, k, rcond instanceof Obj.FloatBox ? rcond.v : Number(rcond));
    return tuple([out(x, [n, k]), out(resid, [k]), rank, out(s, [mn])]);
  });
  // nanPivots: NumPy's rule (OpenBLAS potrf), refusing a pivot only when it is <= 0, so a NaN pivot passes and the
  // rest of the factor fills with NaN; without it, MATLAB's (and reference LAPACK's), refusing any pivot that is not
  // > 0, NaN included (real MATLAB R2026b: chol of a NaN pivot is MATLAB:posdef, an Inf pivot passes)
  fn("cholesky", (a: NDArray, reportFailure = false, nanPivots = false) => {
    // (square and 2-D before anything is admitted or the module loaded: np.linalg.cholesky checks this, but this
    // backend function can be called directly; the correctness review ND657-ADMIT-2)
    if (a.ndim !== 2) raise(T.ValueError ?? T.TypeError, `${a.ndim}-dimensional array given. Array must be two-dimensional`);
    if (a.shape[0] !== a.shape[1]) linalgError("Last 2 dimensions of the array must be square");
    const [r0, c0] = dims(a);
    // engine/nd's blocked Cholesky, where it runs in this session (src/runtime/nd.ts: decided at the first call,
    // then fixed); else the loop below. Either way 5 n^2 (and on engine/nd its scratch): the loop's are mat's two
    // copies, L and the output; engine/nd's are A as contiguous float64 (a copy only when it isn't one already),
    // A and the work in the module's memory, L and the output (the correctness review ND657-ADMIT-1). Below CHOL_ND_MIN rows the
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
        // (engine/nd refuses a NaN pivot; NumPy's rule passes it: the loop below then gives OpenBLAS's NaN pattern, the
        // trailing triangle from that pivot. Only a refused matrix with a NaN in it takes this path. An indexed loop,
        // not .some: a callback per element costs about 10x on this refusal path, the hardening review PERF-P1)
        let nan = false;
        if (nanPivots) for (let i = 0, d = c.data, m = n * n; i < m; i++) if (d[i] !== d[i]) { nan = true; break; }
        if (!nan) linalgError("Matrix is not positive definite");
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
  fn("eigh", (a: NDArray, upper: any) => {
    // (mat's copies, the symmetric copy, the eigenvectors in and out of
    // WebAssembly, the outputs)
    const [r0, c0] = dims(a);
    work(10 * r0 * c0 + 8 * r0, "eigh");
    const [A, n] = mat(a);
    // use one triangle, as LAPACK (UPLO='L' by default)
    const S = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) S[i * n + j] = upper ? (i <= j ? A[i * n + j] : A[j * n + i]) : i >= j ? A[i * n + j] : A[j * n + i];
    const [w, v] = n ? symEig(S, n, !!upper) : [new Float64Array(0), new Float64Array(0)];
    return tuple([out(w, [n]), out(v, [n, n])]);
  });
  // the eigenvalues of a, with `vectors` (them, the eigenvectors); real arrays where the eigenvalues are real
  const eig = (a: NDArray, nobalance: any, vectors: boolean) => {
    // (mat's copies, the balanced matrix, the vectors, WebAssembly's buffers and workspace, the outputs)
    const [r0, c0] = dims(a);
    work(20 * r0 * c0 + 300 * r0, "eig");
    const [A, n, c] = mat(a);
    if (n !== c) linalgError("Last 2 dimensions of the array must be square");
    for (const v of A) if (!Number.isFinite(v)) linalgError("Array must not contain infs or NaNs");
    const { d, e, z } = genEig(A, n, nobalance === true, vectors);
    const cplx = e.some((v) => v !== 0), cdt = toDtype("complex128");
    let w: NDArray;
    if (cplx) {
      w = empty([n], cdt);
      for (let i = 0; i < n; i++) {
        w.data[2 * i] = d[i];
        w.data[2 * i + 1] = e[i];
      }
    } else w = out(d, [n]);
    if (!z) return w;
    const v = empty([n, n], cplx ? cdt : F64()), V = v.data;
    for (let j = 0; j < n; j++) {
      const x = j * n, y = x + n;
      if (!cplx) for (let i = 0; i < n; i++) V[i * n + j] = z[x + i];
      else if (e[j] === 0) for (let i = 0; i < n; i++) V[2 * (i * n + j)] = z[x + i];
      else {
        for (let i = 0; i < n; i++) {
          const p = 2 * (i * n + j);
          V[p] = V[p + 2] = z[x + i];
          V[p + 1] = z[y + i];
          V[p + 3] = -z[y + i];
        }
        j++;
      }
    }
    return tuple([w, v]);
  };
  fn("eig", (a: NDArray, nobalance: any) => eig(a, nobalance, true));
  fn("eigvals", (a: NDArray, nobalance: any) => eig(a, nobalance, false));
  // scipy.linalg.schur: (T, Z), as LAPACK's dgees
  fn("real_schur", (a: NDArray) => {
    const [m, n] = dims(a);
    if (m !== n) linalgError("expected square matrix");
    work(16 * n * n + 300 * n, "schur");
    const [A] = mat(a), h = transposed(A, n), { lo, hi, scale } = balance(h, n, true);
    const g = special().geev(h, n, lo, hi, "schur");
    if (!g) return linalgError("Schur form not found. Possibly ill-conditioned.");
    unpermute(g.z!, n, lo, hi, scale);
    return tuple([out(transposed(h, n), [n, n]), out(transposed(g.z!, n), [n, n])]);
  });
  // For each of the complex numbers `target`, the index of the nearest one in w not taken before (the first of equals)
  fn("pair_spectra", (w: NDArray, target: NDArray) => {
    const n = w.size;
    if (target.size !== n || w.dt.name !== "complex128" || target.dt.name !== "complex128") raise(T.ValueError, "pair_spectra: two complex128 arrays of one size expected");
    work(6 * n, "eig");
    return indices(pairSpectra(npcopy(w).data as Float64Array, npcopy(target).data as Float64Array, n));
  });
  // Upper bidiagonal reduction for scipy.linalg.svd. Apply the reflectors to
  // identity columns in reverse order, then rotate their transposes in bdsqr.
  fn("svd_bidiagonal", (a: NDArray, full: boolean, transposed: boolean) => {
    const [m, n] = dims(a), k = full ? m : n;
    if (!n || m < n) linalgError("expected a nonempty tall matrix");
    work(6 * m * k + 6 * m * n + 32 * m, "svd");
    const { d, e, ut, vt } = bidiagonal(mat(a)[0], m, n, k, true);
    if (transposed) {
      // The original wide matrix has a lower bidiagonal. Rotate it to
      // upper form on the left, accumulating those rotations in U^T.
      for (let i = 0; i < n - 1; i++) {
        const [cs, sn, r] = lartg(d[i], e[i]);
        d[i] = r;
        e[i] = sn * d[i + 1];
        d[i + 1] *= cs;
        rotRows(vt, n, i, i + 1, cs, sn);
      }
      if (!bdsqr(n, d, e, ut, m, vt, n, true)) linalgError("SVD did not converge");
      return tuple([out(vt, [n, n]), out(d, [n]), out(ut, [k, m])]);
    }
    if (!bdsqr(n, d, e, vt, n, ut, m, true)) linalgError("SVD did not converge");
    return tuple([out(ut, [k, m]), out(d, [n]), out(vt, [n, n])]);
  });
  // KDE uses the lower triangle. POTRF subtracts a dot at the pivot,
  // but updates the rest of the column with GEMV. In particular, its
  // one-term tail fuses the product with the existing covariance entry.
  fn("mvn_cholesky", (a: NDArray) => {
    const [n, m] = dims(a);
    if (n !== m || !n) raise(T.ValueError, "expected a square covariance matrix");
    work(3 * n * n + n + 28, "cholesky");
    const [x] = mat(a), result = empty([n, n], F64()), l = result.data;
    const col = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      pollInterrupt();
      const row = l.subarray(j * n, j * n + j);
      const pivot = x[j * n + j] - mvnDot(row, row, j);
      if (pivot <= 0) linalgError("Matrix is not positive definite");
      const diag = Math.sqrt(pivot), inv = 1 / diag;
      l[j * n + j] = diag;
      const count = n - j - 1;
      // Accumulate into the negated column so the final FMA includes it.
      for (let i = 0; i < count; i++) col[i] = -x[(j + 1 + i) * n + j];
      gemvT(false, count, j, l, (j + 1) * n, n, 1, row, 0, 1, col, 1, true);
      for (let i = 0; i < count; i++) l[(j + 1 + i) * n + j] = -col[i] * inv;
    }
    return result;
  });
  fn("mvn_dot", (a: NDArray, b: NDArray) => {
    const [m, n] = dims(a), [p, k] = dims(b);
    if (n !== k) raise(T.ValueError, "incompatible row lengths");
    work(3 * (m + p) * n + 2 * m * p + 16, "multivariate_normal");
    const [x] = mat(a), [y] = mat(b);
    const z = new Float64Array(m * p);
    if (m === 1 && p === 1) {
      z[0] = mvnDot(x, y, n);
    } else {
      for (let i = 0; i < m; i++) {
        pollInterrupt();
        for (let j = 0; j < p; j++) {
          let s = 0;
          // Haswell dgemm packs K in panels of 256, splitting the
          // last pair evenly with the first rounded up to four.
          for (let l = 0; l < n;) {
            const r = n - l, end = l + (r >= 512 ? 256 : r > 256 ? Math.ceil(Math.floor(r / 2) / 4) * 4 : r);
            let part = 0, b = 0, c = 0, d = 0;
            // Its 1 x 4 tail kernel interleaves four accumulators for
            // each complete group of eight products in the last row.
            if (m % 2 && i === m - 1 && j < p - p % 4) {
              const stop = end - (end - l) % 8;
              for (; l < stop; l += 4) {
                const u = i * n + l, v = j * n + l;
                part = fma64(x[u], y[v], part);
                b = fma64(x[u + 1], y[v + 1], b);
                c = fma64(x[u + 2], y[v + 2], c);
                d = fma64(x[u + 3], y[v + 3], d);
              }
            }
            for (; l < end; l++) part = fma64(x[i * n + l], y[j * n + l], part);
            s += part + b + (c + d);
          }
          z[i * p + j] = s;
        }
      }
    }
    return out(z, [m, p]);
  });
  // Sampling with NumPy's multivariate_normal depends on the signs of
  // LAPACK's singular vectors. Use the same bidiagonal reduction as gelsd,
  // accumulating both rotations on identities (dbdsdc's QR path).
  fn("mvn_svd", (a: NDArray) => {
    const [n, m] = dims(a);
    if (n !== m || !n) raise(T.ValueError, "expected a square covariance matrix");
    work(10 * n * n + 16 * n, "multivariate_normal");
    const [A] = mat(a);
    let norm = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
      norm = Math.max(norm, Math.abs(A[i * n + j]), Math.abs(A[j * n + i]));
      [A[i * n + j], A[j * n + i]] = [A[j * n + i], A[i * n + j]];
    }
    if (!Number.isFinite(norm)) linalgError("SVD did not converge");
    const small = Math.sqrt(LS_SAFMIN) / (2 * LS_EPS);
    const scale = Math.min(Math.max(norm, small), 1 / small);
    if (norm && norm !== scale) lascl(A, norm, scale);
    const { d, e, tq, tp } = gebd2(A, n, n, false, true);
    // Column-major U and V are row-major U^T and V^T for bdsqr.
    const u = new Float64Array(n * n), v = new Float64Array(n * n);
    for (let i = 0; i < n; i++) u[i * n + i] = v[i * n + i] = 1;
    // LAPACK's SMLSIZ chooses QR directly or a scaled problem split
    // into independent blocks. Do not substitute a different set of
    // singular vectors when a block requires the secular equation merge.
    const smlsiz = 25, eps = 0.9 * LS_EPS;
    let top = 0;
    if (n > smlsiz) {
      for (const x of [d, e]) for (const f of x) top = Math.max(top, Math.abs(f));
      if (top) {
        lascl(d, top, 1);
        lascl(e, top, 1);
        for (let i = 0; i < n; i++) if (Math.abs(d[i]) < eps) d[i] = fsign(eps, d[i]);
      }
    }
    let start = 0;
    for (let i = 0; i < n; i++) {
      if (i < n - 1 && (n <= smlsiz || Math.abs(e[i]) >= eps)) continue;
      const size = i + 1 - start;
      if (size > smlsiz) raise(T.NotImplementedError, "gaussian_kde.resample: divide-and-conquer SVD merge required");
      if (!bdsqr(size, d.subarray(start, i + 1), e.subarray(start, i),
                 v.subarray(start * n), n, u.subarray(start * n), n, false, true)) linalgError("SVD did not converge");
      start = i + 1;
    }
    if (top) lascl(d, 1, top);
    // dbdsdc's descending selection sort (including the tie order).
    for (let i = 0; i < n - 1; i++) {
      let k = i;
      for (let j = i + 1; j < n; j++) if (d[j] > d[k]) k = j;
      if (i === k) continue;
      [d[i], d[k]] = [d[k], d[i]];
      for (const x of [u, v]) for (let j = 0; j < n; j++) {
        const p = i * n + j, q = k * n + j;
        [x[p], x[q]] = [x[q], x[p]];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      pollInterrupt();
      mvnReflect(A, i * n + i, 1, n - i, tq[i], u, n, i, 0, false);
      if (i < n - 1) mvnReflect(A, (i + 1) * n + i, n, n - i - 1, tp[i], v, n, i + 1, 0, true);
    }
    if (norm && norm !== scale) lascl(d, scale, norm);
    return tuple([out(u, [n, n]), out(d, [n]), out(v, [n, n])]);
  });
  // (nanKept: pinv's, for which a NaN the iteration passed over changes nothing, as NumPy's)
  fn("svd", (a: NDArray, fullMatrices: any, computeUV: any, hermitian?: any, nanKept?: any) => {
    // (mat's copies, U and V as rows and as columns, the transpose work,
    // WebAssembly's buffers, the completed bases and the outputs; of a small one scaledSVD's two copies, its factors and its result,
    // which only the singular values found decide on, and a tall one's copy; and a tall matrix's QR)
    const [r0, c0] = dims(a);
    const k0 = Math.min(r0, c0), K0 = Math.max(r0, c0);
    const more = k0 <= GRADED_COLUMNS ? 5 * r0 * c0 + 4 * k0 * k0 + 8 * (r0 + c0) : 0;
    work(10 * r0 * c0 + 10 * k0 * k0 + more + (fullMatrices && computeUV ? 6 * K0 * K0 : 0) + 4 * (r0 + c0) + (K0 > k0 + k0 / 2 ? qrUnits(K0, k0, k0, QR_ND_MIN) : 0), "svd");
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
    // (LAPACK's refuses every matrix with a NaN; a column that begins with one passed for a zero column here.  NumPy
    // takes hermitian=True to the eigenvalues instead: [nan] for [[nan]], and a NaN above the diagonal isn't read)
    const k = Math.min(r, c);
    const hasNaN = A.some(Number.isNaN);
    if (hasNaN && !hermitian) linalgError("SVD did not converge");
    let U: Float64Array, S: Float64Array, V: Float64Array;
    const hasInf = () => A.some((x) => x === Infinity || x === -Infinity);
    if (hermitian ? k === 2 && ((hasNaN && !computeUV) || hasInf()) : k > 1 && hasInf()) {
      // (an Inf: NaN singular values and no error, as NumPy's; the iteration stopped with an error on some.  With
      // hermitian=True only for 2 x 2, since NumPy's eigenvalues of a larger one mostly stop with an error too; the values
      // alone of a 2 x 2 with a NaN were finite here.  No vectors belong to them, so U and V are NaN, where LAPACK
      // leaves columns of the identity and NumPy's pinv reads 0 from them)
      [U, S, V] = [r * k, k, c * k].map((size) => new Float64Array(size).fill(NaN));
      if (computeUV && fullMatrices) {
        const nan = (n: number) => out(new Float64Array(n * n).fill(NaN), [n, n]);
        return tuple([nan(r), out(S, [k]), nan(c)]);
      }
    } else {
      [U, S, V] = svd(A, r, c, !!computeUV, !!nanKept);
      // (hermitian=True: a NaN the iteration passed over is in no value: none of them is known)
      if (hasNaN && !nanKept && !S.some(Number.isNaN)) for (const x of [U, S, V]) x.fill(NaN);
    }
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
