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
import { gemmBuffers, wasmFusedFMA, wasmKernels, wasmLU, wasmLuSolve, wasmQR, wasmQRQtb, wasmSymEig, wasmGenEig, wasmSVD } from "./kernels";
import * as FD from "./fdlibm";
import { useNd, ndCholesky, ndLu, ndMemoryMax, ndPath, ndRequestWarm, ndScratch, ndWarmState } from "./nd";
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

// det's and slogdet's factors of the n x n a: P's sign and U's diagonal, every s-th element of d; and the floating-
// point exceptions the factorization raises in NumPy's (LAPACK's) arithmetic, which NumPy's det and slogdet report
// (as np.errstate says): a NaN in the factors (made, or compared as a pivot), "invalid"; an Inf in the factors of a
// finite matrix, "overflow"
function detLU(a: NDArray, n: number, nd: boolean, what: string): { sign: number; d: Float64Array; s: number; fpe: number; singular: boolean } {
  // (a matrix with entries past 2^400, nonzero ones below 2^-400, or an Inf or NaN, where the factorization may
  // overflow or underflow: the loops, which note it, not the kernels)
  const v0 = view(a);
  let wide = false;
  for (let i = 0; i < v0.length && !wide; i++) {
    const x = Math.abs(v0[i]);
    wide = !(x <= 2.5822498780869086e120) || (x !== 0 && x < 3.872591914849318e-121);
  }
  const N = nd && !wide ? luNd(v0, n, null, 0, what) : null;
  // (engine/nd factors only finite matrices; factors with an Inf, a NaN or a tiny pivot, or where an exception could
  // be missed (luTiny), are recomputed by lu())
  if (N && !luOdd(N.diag, n, 1) && !N.tiny) return { sign: N.sign, d: N.diag, s: 1, fpe: 0, singular: N.singular };
  const [A] = mat(a);
  const L = lu(A, n, !wide, true);
  const finiteIn = allFinite(A);
  let fpe = L.fpe ?? 0;
  // (an Inf in the factors of a finite matrix: overflow; a NaN in A or in its factors: invalid)
  for (let i = 0; i < L.lu.length; i++) {
    const v = L.lu[i];
    if (v !== v) fpe |= 4;
    else if (finiteIn && (v === Infinity || v === -Infinity)) fpe |= 1;
  }
  if (!finiteIn) for (let i = 0; i < A.length; i++) if (A[i] !== A[i]) fpe |= 4;
  return { sign: L.sign, d: L.lu, s: n + 1, fpe, singular: L.singular };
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

// At or below this n, the LU is left-looking in the order of OpenBLAS's unblocked getf2 (getf2() below), which
// NumPy's dgetrf runs there (OpenBLAS's getrf_single factors a matrix unblocked while its blocking, min(m, n) / 2
// rounded up to the GEMM kernel's 8 columns, is at most 16), in plain double arithmetic: an exactly singular matrix
// gets an exact zero pivot where NumPy's does (B112: [[-1,-1,0],[-3,0,2],[2,-1,-2]] is singular to NumPy, while the
// right-looking order leaves 3.3e-16). The order only, not the bits: CPU kernels may fuse multiply-adds, so a few
// singular verdicts can differ (test/numpy-b112-lu-known.test.ts lists such rows). Above it, the elimination below
// (and engine/nd's from LU_ND_MIN), as before.
export const LU_GETF2_MAX = 33;
const DBL_MIN = 2.2250738585072014e-308;

// Whether the product v (or the quotient q = x / y) of nonzero finite x and y raises x86's underflow: v (q) rounded
// and tiny after rounding (IEEE's choice x86 makes: the result rounded to 53 bits with an unbounded exponent is below
// 2^-1022), so 2^-1022 * 0.5 (exact) raises none, and 2^-1022 * (1 - 2^-53), which rounds up to 2^-1022, does
function underProduct(x: number, y: number, v: number): boolean {
  return v === 0 || underScaled(x, y, v, false);
}
function underQuotient(x: number, y: number, q: number): boolean {
  return q === 0 || underScaled(x, y, q, true);
}

// x * 2^k, exactly (in steps that stay in range, for an x whose result is a normal number)
function scale2(x: number, k: number): number {
  for (; k > 1000; k -= 1000) x *= 2 ** 1000;
  for (; k < -1000; k += 1000) x *= 2 ** -1000;
  return x * 2 ** k;
}

// underProduct's and underQuotient's test (nonzero finite x, y, v): x and y scaled by powers of two to about 1
// (exactly), their product (quotient) rounded to 53 bits there, so with an unbounded exponent; v is exact when it is that
// product at that scale with no rounding error (Dekker's two-product, no fused multiply-add needed; for a quotient,
// v * y is x), and tiny when the scaled result is below 2^-1022 at that scale
function underScaled(x: number, y: number, v: number, quotient: boolean): boolean {
  const kx = -Math.floor(Math.log2(Math.abs(x))), ky = -Math.floor(Math.log2(Math.abs(y)));
  const a = scale2(x, kx), b = scale2(y, ky), k = quotient ? kx - ky : kx + ky;
  const p = quotient ? a / b : a * b;
  if (quotient ? exactProduct(v, y, x) : exactProduct(x, y, v)) return false;
  return Math.abs(v) < DBL_MIN || Math.abs(p) < scale2(DBL_MIN, k);
}

// Whether v is exactly x * y (nonzero finite x, y, v), at a scale where neither the product nor its error is tiny
function exactProduct(x: number, y: number, v: number): boolean {
  const kx = -Math.floor(Math.log2(Math.abs(x))), ky = -Math.floor(Math.log2(Math.abs(y)));
  const a = scale2(x, kx), b = scale2(y, ky), p = a * b;
  const ca = 134217729 * a, ah = ca - (ca - a), al = a - ah;
  const cb = 134217729 * b, bh = cb - (cb - b), bl = b - bh;
  const e = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
  return e === 0 && scale2(v, kx + ky) === p;
}

// The floating-point exceptions (bits: 1 overflow, 2 underflow, 4 invalid) of m = x * y and of s = x + y, as x86's
// arithmetic raises them: a NaN from non-NaN operands (0 * Inf, Inf - Inf), invalid; an Inf from finite ones,
// overflow; a tiny rounded product, underflow (underProduct; a sum's tiny result is exact)
function mulFpe(x: number, y: number, m: number): number {
  if (m !== m) return x === x && y === y ? 4 : 0;
  if (m - m !== 0) return x - x === 0 && y - y === 0 ? 1 : 0;
  return x !== 0 && y !== 0 && underProduct(x, y, m) ? 2 : 0;
}
function addFpe(x: number, y: number, s: number): number {
  if (s !== s) return x === x && y === y ? 4 : 0;
  return x - x === 0 && y - y === 0 ? 1 : 0;
}
const DBL_MAX = Number.MAX_VALUE;

function allFinite(x: Float64Array): boolean {
  for (let i = 0; i < x.length; i++) if (x[i] - x[i] !== 0) return false;
  return true;
}

// The left-looking LU of OpenBLAS's getf2 (lapack/getf2/getf2_k.c) on the row-major n x n A, its sums grouped as
// its BLAS kernels group them (ddot's strided loop, two partial sums; dgemv_n's 4-row blocks, columns in groups of
// 4, 2, 1), in plain double arithmetic: column j updated by the interchanges so far, its U part by dot products with
// L's rows, its L part by one matrix-vector product, then the pivot (the first largest |a|) and the scaling by its
// reciprocal. Nothing is skipped for a zero multiplier, so an Inf or NaN reaches what LAPACK's arithmetic reaches.
// As OpenBLAS: a zero pivot is recorded and its column left as it is; a NaN pivot, or a nonzero one below LAPACK's
// safe minimum, is neither swapped nor divided by (its interchange is still recorded); an infinite one zeroes its
// column (its reciprocal is 0, and OpenBLAS's scal by 0 stores zeros); the reciprocal is computed only where there
// are rows below (so det([[1e308]]) raises no underflow, det(diag([1e308, 1])) does).
// The pivot search: the first largest |a|, NaNs passed over unless the first element is one. OpenBLAS's idamax
// kernel (SSE2 max reductions) answers otherwise for some columns holding a NaN: its choice depends on where the
// NaNs fall among its SIMD lanes and on the column's length (in eye(n) with [[0,1e-310,1],[1,0,1],[0,1,inf]] in its
// corner, NumPy's third pivot is -inf for n <= 8, a NaN from n = 16), which is not emulated, so results there can
// differ from NumPy's (test/numpy-b112-lu-known.test.ts holds such rows).
function getf2(A: Float64Array, n: number, seq = false): { lu: Float64Array; piv: number[]; sign: number; singular: boolean } {
  const a = Float64Array.from(A);
  const ipiv = new Int32Array(n);
  const fin = new Float64Array(seq ? n : 0), redo = new Uint8Array(seq ? n : 0);
  let singular = false;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const p = ipiv[i];
      if (p !== i) {
        const t = a[i * n + j];
        a[i * n + j] = a[p * n + j];
        a[p * n + j] = t;
      }
    }
    // U's column j above the diagonal: b[i] -= L[i, 0:i] . b[0:i] (ddot, non-unit stride: two partial sums)
    for (let i = 1; i < j; i++) {
      let t1 = 0, t2 = 0, k = 0;
      const n1 = i & -4, ri = i * n;
      for (; k < n1; k += 4) {
        const m1 = a[k * n + j] * a[ri + k], m2 = a[(k + 1) * n + j] * a[ri + k + 1];
        const m3 = a[(k + 2) * n + j] * a[ri + k + 2], m4 = a[(k + 3) * n + j] * a[ri + k + 3];
        t1 += m1 + m3;
        t2 += m2 + m4;
      }
      for (; k < i; k++) t1 += a[k * n + j] * a[ri + k];
      const t = t1 + t2, u = seq && !(Math.abs(t) <= DBL_MAX) ? colSum(a, n, ri, j, 0, i) : t;
      a[ri + j] -= Math.abs(u) <= DBL_MAX ? u : t;
    }
    // b[j:n] -= A[j:n, 0:j] b[0:j] (dgemv_n's grouping: rows in blocks of 4, columns in groups of 4, 2, 1; the last
    // n mod 4 rows each by one running sum)
    if (j > 0) {
      const m = n - j, mm = m - (m & 3), r1 = j + mm;
      // (column group by column group, each row's updates in the kernel's order; with seq, a row a group of which
      // sums to an Inf or NaN gets A[r, j] - colSum over all of 0:j where that sum is finite)
      if (seq) for (let r = j; r < r1; r++) fin[r] = a[r * n + j];
      let c = 0;
      for (; c + 4 <= j; c += 4) {
        const x0 = a[c * n + j], x1 = a[(c + 1) * n + j], x2 = a[(c + 2) * n + j], x3 = a[(c + 3) * n + j];
        for (let r = j; r < r1; r++) {
          const ro = r * n, t = a[ro + c] * x0 + a[ro + c + 2] * x2 + (a[ro + c + 1] * x1 + a[ro + c + 3] * x3);
          if (seq && !redo[r] && !(Math.abs(t) <= DBL_MAX)) {
            const u = colSum(a, n, ro, j, 0, j);
            if (Math.abs(u) <= DBL_MAX) {
              redo[r] = 1;
              fin[r] -= u;
            }
          }
          a[ro + j] -= t;
        }
      }
      if (j & 2) {
        const x0 = a[c * n + j], x1 = a[(c + 1) * n + j];
        for (let r = j; r < r1; r++) a[r * n + j] -= a[r * n + c] * x0 + a[r * n + c + 1] * x1;
        c += 2;
      }
      if (j & 1) {
        const x0 = a[c * n + j];
        for (let r = j; r < r1; r++) a[r * n + j] -= a[r * n + c] * x0;
      }
      if (seq) {
        for (let r = j; r < r1; r++) {
          if (redo[r]) a[r * n + j] = fin[r];
          redo[r] = 0;
        }
      }
      for (let r = j + mm; r < n; r++) {
        const ro = r * n;
        let t = 0;
        for (let c = 0; c < j; c++) t += a[ro + c] * a[c * n + j];
        a[ro + j] -= t;
      }
    }
    let p = j, big = Math.abs(a[j * n + j]);
    for (let i = j + 1; i < n; i++) {
      const v = Math.abs(a[i * n + j]);
      if (v > big) {
        big = v;
        p = i;
      }
    }
    ipiv[j] = p;
    const t = a[p * n + j];
    if (t === 0) {
      singular = true;
      continue;
    }
    if (!(Math.abs(t) >= DBL_MIN)) continue;
    if (p !== j) {
      for (let c = 0; c <= j; c++) {
        const u = a[j * n + c];
        a[j * n + c] = a[p * n + c];
        a[p * n + c] = u;
      }
    }
    if (j + 1 === n) continue;
    const r = 1 / t;
    if (r === 0) for (let i = j + 1; i < n; i++) a[i * n + j] = 0;
    else for (let i = j + 1; i < n; i++) a[i * n + j] *= r;
  }
  return { lu: a, ...lupiv(ipiv, n), singular };
}

// (getf2's seq, above LU_GETF2_MAX: where its grouping of a sum is an Inf or NaN and the sum in column order, as
// getrf's matrix products take a panel's updates of the later columns, is finite, the latter: in eye(34) with
// A[30, 0:4] = 1, A[0:4, 30] = [1e308, -1e308, 1e308, -1e308] and A[30, 30] = 1e308, NumPy's U[30, 30] is 1e308,
// the grouping's (1e308 + 1e308) + (-1e308 - 1e308) a NaN. Below the diagonal the whole row's sum, not the group's:
// with A[30, 13:18] = 1, A[13:18, 30] = [1e308, -1e308, 1e308, -1e308, 1] and A[30, 30] = 0, U[30, 30] is -1, the
// two groups' sums 1e308 and -1e308 + 1 losing the 1.) The sum over c in [c0, c1) of A[r, c] A[c, j], ro = r n
function colSum(a: Float64Array, n: number, ro: number, j: number, c0: number, c1: number): number {
  let t = 0;
  for (let c = c0; c < c1; c++) t += a[ro + c] * a[c * n + j];
  return t;
}

// The pivots ipiv (row j interchanged with row ipiv[j], in order) as the permutation and its sign
function lupiv(ipiv: Int32Array, n: number): { piv: number[]; sign: number } {
  const piv = Array.from({ length: n }, (_, i) => i);
  let sign = 1;
  for (let j = 0; j < n; j++) {
    const p = ipiv[j];
    if (p !== j) {
      [piv[j], piv[p]] = [piv[p], piv[j]];
      sign = -sign;
    }
  }
  return { piv, sign };
}

// getf2 with every multiplication and addition noting its floating-point exceptions (mulFpe, addFpe), the same values;
// det and slogdet report them (solve and inv don't look at them)
function getf2Fpe(A: Float64Array, n: number, seq = false): { lu: Float64Array; piv: number[]; sign: number; singular: boolean; fpe: number } {
  const a = Float64Array.from(A);
  const ipiv = new Int32Array(n);
  const fin = new Float64Array(seq ? n : 0), redo = new Uint8Array(seq ? n : 0);
  let singular = false, fpe = 0;
  // (a product and a sum, their exceptions noted; the values are the plain ones)
  const mul = (x: number, y: number) => {
    const m = x * y;
    if (!(Math.abs(m) > DBL_MIN && Math.abs(m) <= DBL_MAX) && (m !== 0 || (x !== 0 && y !== 0 && x === x && y === y))) fpe |= mulFpe(x, y, m);
    return m;
  };
  const add = (x: number, y: number) => {
    const s = x + y;
    if (!(Math.abs(s) <= DBL_MAX)) fpe |= addFpe(x, y, s);
    return s;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const p = ipiv[i];
      if (p !== i) {
        const t = a[i * n + j];
        a[i * n + j] = a[p * n + j];
        a[p * n + j] = t;
      }
    }
    // U's column j above the diagonal: b[i] -= L[i, 0:i] . b[0:i] (ddot, non-unit stride: two partial sums)
    // (each dot product, and each row's update below, plainly first; where a product is tiny (not 0 from a zero
    // operand) or the result is an Inf or NaN (which an Inf or NaN product or sum makes), again with every operation
    // checked, to the same values)
    for (let i = 1; i < j; i++) {
      let t1 = 0, t2 = 0, k = 0, ok = true;
      const n1 = i & -4, ri = i * n;
      for (; k < n1; k += 4) {
        const u0 = a[k * n + j], u1 = a[(k + 1) * n + j], u2 = a[(k + 2) * n + j], u3 = a[(k + 3) * n + j];
        const l0 = a[ri + k], l1 = a[ri + k + 1], l2 = a[ri + k + 2], l3 = a[ri + k + 3];
        const m1 = u0 * l0, m2 = u1 * l1, m3 = u2 * l2, m4 = u3 * l3;
        ok = ok && (Math.abs(m1) > DBL_MIN || u0 === 0 || l0 === 0) && (Math.abs(m2) > DBL_MIN || u1 === 0 || l1 === 0);
        ok = ok && (Math.abs(m3) > DBL_MIN || u2 === 0 || l2 === 0) && (Math.abs(m4) > DBL_MIN || u3 === 0 || l3 === 0);
        t1 += m1 + m3;
        t2 += m2 + m4;
      }
      for (; k < i; k++) {
        const u = a[k * n + j], l = a[ri + k], m = u * l;
        ok = ok && (Math.abs(m) > DBL_MIN || u === 0 || l === 0);
        t1 += m;
      }
      const v = a[ri + j] - (t1 + t2);
      if (ok && Math.abs(v) <= DBL_MAX) {
        a[ri + j] = v;
        continue;
      }
      if (seq && !(Math.abs(t1 + t2) <= DBL_MAX) && Math.abs(colSum(a, n, ri, j, 0, i)) <= DBL_MAX) {
        let t = 0;
        for (k = 0; k < i; k++) t = add(t, mul(a[k * n + j], a[ri + k]));
        a[ri + j] = add(a[ri + j], -t);
        continue;
      }
      t1 = t2 = k = 0;
      for (; k < n1; k += 4) {
        const m1 = mul(a[k * n + j], a[ri + k]), m2 = mul(a[(k + 1) * n + j], a[ri + k + 1]);
        const m3 = mul(a[(k + 2) * n + j], a[ri + k + 2]), m4 = mul(a[(k + 3) * n + j], a[ri + k + 3]);
        t1 = add(t1, add(m1, m3));
        t2 = add(t2, add(m2, m4));
      }
      for (; k < i; k++) t1 = add(t1, mul(a[k * n + j], a[ri + k]));
      a[ri + j] = add(a[ri + j], -add(t1, t2));
    }
    // b[j:n] -= A[j:n, 0:j] b[0:j] (dgemv_n's grouping: rows in blocks of 4, columns in groups of 4, 2, 1; the last
    // n mod 4 rows each by one running sum)
    if (j > 0) {
      const m = n - j, mm = m - (m & 3), r1 = j + mm;
      // (column group by column group, each row's updates in the kernel's order)
      // (with seq, as getf2's: such a row's later groups skipped, then A[r, j] - the column-order sum, noted)
      if (seq) for (let r = j; r < r1; r++) fin[r] = a[r * n + j];
      let c = 0;
      for (; c + 4 <= j; c += 4) {
        const x0 = a[c * n + j], x1 = a[(c + 1) * n + j], x2 = a[(c + 2) * n + j], x3 = a[(c + 3) * n + j];
        for (let r = j; r < r1; r++) {
          if (seq && redo[r]) continue;
          const ro = r * n, y0 = a[ro + c], y1 = a[ro + c + 1], y2 = a[ro + c + 2], y3 = a[ro + c + 3];
          const m0 = y0 * x0, m1 = y1 * x1, m2 = y2 * x2, m3 = y3 * x3, t = m0 + m2 + (m1 + m3), v = a[ro + j] - t;
          const ok = (Math.abs(m0) > DBL_MIN || y0 === 0 || x0 === 0) && (Math.abs(m1) > DBL_MIN || y1 === 0 || x1 === 0);
          if (ok && (Math.abs(m2) > DBL_MIN || y2 === 0 || x2 === 0) && (Math.abs(m3) > DBL_MIN || y3 === 0 || x3 === 0) && Math.abs(v) <= DBL_MAX) a[ro + j] = v;
          else if (seq && !(Math.abs(t) <= DBL_MAX) && Math.abs(colSum(a, n, ro, j, 0, j)) <= DBL_MAX) redo[r] = 1;
          else a[ro + j] = add(a[ro + j], -add(add(mul(y0, x0), mul(y2, x2)), add(mul(y1, x1), mul(y3, x3))));
        }
      }
      if (j & 2) {
        const x0 = a[c * n + j], x1 = a[(c + 1) * n + j];
        for (let r = j; r < r1; r++) if (!(seq && redo[r])) a[r * n + j] = add(a[r * n + j], -add(mul(a[r * n + c], x0), mul(a[r * n + c + 1], x1)));
        c += 2;
      }
      if (j & 1) {
        const x0 = a[c * n + j];
        for (let r = j; r < r1; r++) if (!(seq && redo[r])) a[r * n + j] = add(a[r * n + j], -mul(a[r * n + c], x0));
      }
      if (seq) {
        for (let r = j; r < r1; r++) {
          if (!redo[r]) continue;
          const ro = r * n;
          let t = 0;
          for (let k = 0; k < j; k++) t = add(t, mul(a[ro + k], a[k * n + j]));
          a[ro + j] = add(fin[r], -t);
          redo[r] = 0;
        }
      }
      for (let r = j + mm; r < n; r++) {
        const ro = r * n;
        let t = 0;
        for (let c = 0; c < j; c++) t = add(t, mul(a[ro + c], a[c * n + j]));
        a[ro + j] = add(a[ro + j], -t);
      }
    }
    let p = j, big = Math.abs(a[j * n + j]);
    for (let i = j + 1; i < n; i++) {
      const v = Math.abs(a[i * n + j]);
      if (v > big) {
        big = v;
        p = i;
      }
    }
    ipiv[j] = p;
    const t = a[p * n + j];
    if (t === 0) {
      singular = true;
      continue;
    }
    if (!(Math.abs(t) >= DBL_MIN)) continue;
    if (p !== j) {
      for (let c = 0; c <= j; c++) {
        const u = a[j * n + c];
        a[j * n + c] = a[p * n + c];
        a[p * n + c] = u;
      }
    }
    if (j + 1 === n) continue;
    const r = 1 / t;
    if (r === 0) for (let i = j + 1; i < n; i++) a[i * n + j] = 0;
    else {
      if (Math.abs(r) <= DBL_MIN && underQuotient(1, t, r)) fpe |= 2;
      for (let i = j + 1; i < n; i++) a[i * n + j] = mul(a[i * n + j], r);
    }
  }
  return { lu: a, ...lupiv(ipiv, n), singular, fpe };
}

// Whether a factorization's elements (all of them) could hide an underflow or an overflow of NumPy's arithmetic from
// the kernels (which don't note exceptions) for a finite matrix with entries in [2^-400, 2^400] (or 0): a nonzero
// factor below 2^-511 (a product of two factors, every product of the elimination, can then be tiny) or past 2^1021
// (a pivot whose reciprocal is tiny); an Inf or NaN is luOdd's
function luTiny(x: Float64Array): boolean {
  for (let i = 0; i < x.length; i++) {
    const v = Math.abs(x[i]);
    if ((v !== 0 && v < 1.4916681462400413e-154) || v > 2.247116418577895e307) return true;
  }
  return false;
}

// With fpe true (det and slogdet), the exceptions of NumPy's arithmetic noted (mulFpe, addFpe): the plain getf2's
// and the WebAssembly kernel's factors are used only where luTiny says none can be missed (kernels true: a finite
// matrix whose entries are in [2^-400, 2^400] or 0)
function lu(A: Float64Array, n: number, kernels = true, fpe0 = false): { lu: Float64Array; piv: number[]; sign: number; singular: boolean; fpe?: number } {
  if (n <= LU_GETF2_MAX) {
    if (!fpe0) return getf2(A, n);
    // (for a finite matrix with entries in [2^-400, 2^400] or 0 (kernels true), factors that luTiny passes and with
    // no Inf or NaN show that no exception was raised: the plain getf2's are taken)
    const L = kernels ? getf2(A, n) : null;
    return L && allFinite(L.lu) && !luTiny(L.lu) ? { ...L, fpe: 0 } : getf2Fpe(A, n);
  }
  // (the WebAssembly kernel skips a zero multiplier, which an Inf or NaN must not be, and divides by a pivot below
  // the safe minimum: for those (an Inf or NaN in A, or made in the factors, or such a pivot), getf2's left-looking
  // order, which OpenBLAS's getrf runs on each panel of columns: a column's updates summed before they are subtracted
  // (eye(65) with [[-4,-14,4],[5,-1,5],[1,-15,9]] in its corner, its third row the sum of the others, and 2^-1023
  // last: NumPy's U[2,2] is 0, the right-looking order leaves 8.9e-16; a grouped sum that is an Inf or NaN in column
  // order where that is finite, as colSum says), multipliers scaled by the pivot's reciprocal
  // (eye(256) with [[1e308, 1], [1e308, 1]] in its corner: NumPy's det is 1.1e292), and the same pivot rules)
  const w = kernels && allFinite(A) ? wasmLU(A, n) : null;
  if (w && !luOdd(w.lu, n, n + 1) && !(fpe0 && luTiny(w.lu))) return w;
  return fpe0 ? getf2Fpe(A, n, true) : getf2(A, n, true);
}

// Whether factors (every s-th element of d, n of them: U's diagonal) or a whole factorization hold what the
// WebAssembly and engine/nd kernels don't compute as LAPACK does: an Inf or NaN, or a nonzero pivot below the safe
// minimum
function luOdd(x: Float64Array, n: number, s: number): boolean {
  if (!allFinite(x)) return true;
  for (let i = 0; i < n; i++) {
    const v = Math.abs(x[i * s]);
    if (v !== 0 && v < DBL_MIN) return true;
  }
  return false;
}

// X = A^-1 B from lu()'s factors: B (n x m, row-major) permuted, then the two substitutions, every term included
// (0 * Inf and 0 * NaN are NaN, as in OpenBLAS's: solve(eye(2), [nan, 1]) is [nan, nan], B112)
function luSolve(L: { lu: Float64Array; piv: number[] }, n: number, B: Float64Array, m: number): Float64Array {
  // (the WebAssembly kernel, the same arithmetic, skips zero factors: only for finite factors and B)
  // (and where a pivot's reciprocal overflows, a matrix B takes the loop below: OpenBLAS's trsm multiplies by the
  // reciprocals, its trsv for one column divides, so solve([[1e-310]], [[1e-310, 0]]) is [[inf, nan]]; and a solution
  // with an Inf or NaN is recomputed there, where 0 * Inf is NaN)
  let tiny = false;
  if (m > 1) for (let k = 0; k < n && !tiny; k++) tiny = 1 / L.lu[k * n + k] - 1 / L.lu[k * n + k] !== 0 && L.lu[k * n + k] !== 0;
  const w = !tiny && allFinite(B) && allFinite(L.lu) ? wasmLuSolve(L, n, B, m) : null;
  if (w && allFinite(w)) return w;
  const a = L.lu;
  const x = new Float64Array(n * m);
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) x[i * m + j] = B[L.piv[i] * m + j];
  // (a zero factor's row is skipped only where row k of x is finite, which it then leaves as it is)
  const finiteRow = (k: number) => {
    for (let j = 0; j < m; j++) if (x[k * m + j] - x[k * m + j] !== 0) return false;
    return true;
  };
  for (let k = 0; k < n; k++) {
    const fin = finiteRow(k);
    for (let i = k + 1; i < n; i++) {
      const f = a[i * n + k];
      if (f !== 0 || !fin) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
    }
  }
  for (let k = n - 1; k >= 0; k--) {
    const d = a[k * n + k], rd = 1 / d;
    if (m > 1 && rd - rd !== 0 && d === d && d !== 0) for (let j = 0; j < m; j++) x[k * m + j] *= rd;
    else for (let j = 0; j < m; j++) x[k * m + j] /= d;
    const fin = finiteRow(k);
    for (let i = 0; i < k; i++) {
      const f = a[i * n + k];
      if (f !== 0 || !fin) for (let j = 0; j < m; j++) x[i * m + j] -= f * x[k * m + j];
    }
  }
  return x;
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
      if (s[k] !== 0) {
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
      if (e[k] !== 0) {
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
  // complete zero columns of U to an orthonormal set
  for (let j = 0; j < N; j++) {
    if (So[j] > 0) continue;
    for (let e = 0; e < M; e++) {
      const col = new Float64Array(M);
      col[e] = 1;
      for (let k = 0; k < N; k++) {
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
  fn("wasm_fma", () => wasmFusedFMA());
  // det and slogdet: with flags true, [value, exceptions] (bits 1 overflow, 2 underflow, 4 invalid, 8 divide by zero, of the
  // factorization and, for det, of its exp), which lib/numpy's det and slogdet report as NumPy's do
  fn("det", (a: NDArray, flags: any = false) => {
    // (mat's two copies, LU's working copy and WebAssembly's; on engine/nd, A as contiguous float64, A and the
    // work in the module's memory, and its scratch)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "det");
    const L = detLU(a, r0, nd, "det"), r = r0;
    let fl = L.fpe;
    const done = (v: number) => (!!flags ? tuple([v, fl]) : v);
    // as numpy/linalg/umath_linalg.cpp: sign * exp(sum of log|u_ii|); 0 after a zero pivot (dgetrf's info)
    // (after a zero pivot (dgetrf's info) 0; otherwise, a zero U_ii past a skipped tiny pivot included, the logs:
    // log 0 divides by zero, and -inf + inf is invalid)
    if (L.singular) return done(0);
    let sign = L.sign, logdet = 0, nan = false;
    for (let i = 0; i < r; i++) {
      const v = L.d[i * L.s];
      if (v < 0) sign = -sign;
      if (v === 0) fl |= 8;
      if (v !== v) nan = true;
      logdet += glibcLog(Math.abs(v));
    }
    if (logdet !== logdet && !nan) fl |= 4;
    const v = sign * glibcExp(logdet);
    // (exp's own: past the largest double, overflow; below the smallest normal one, underflow)
    if (Number.isFinite(logdet)) {
      if (!Number.isFinite(v)) fl |= 1;
      else if (Math.abs(v) < DBL_MIN) fl |= 2;
    }
    return done(v);
  });
  fn("slogdet", (a: NDArray, flags: any = false) => {
    // (as det's)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(5 * r0 * c0 + (nd ? ndScratch() : 0), "slogdet");
    const L = detLU(a, r0, nd, "slogdet"), r = r0;
    let fl = L.fpe;
    const done = (s: number, l: number) => (!!flags ? tuple([s, l, fl]) : tuple([s, l]));
    if (L.singular) return done(0, -Infinity);
    let sign = L.sign, logdet = 0, nan = false;
    for (let i = 0; i < r; i++) {
      const v = L.d[i * L.s];
      if (v < 0) sign = -sign;
      if (v === 0) fl |= 8;
      if (v !== v) nan = true;
      logdet += glibcLog(Math.abs(v));
    }
    if (logdet !== logdet && !nan) fl |= 4;
    return done(sign, logdet);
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
    const N0 = nd ? luNd(view(a), n, view(b2), bc, "solve") : null;
    const N = N0 && !luOdd(N0.diag, n, 1) && (N0.singular || allFinite(N0.x)) ? N0 : null;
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
  fn("inv", (a: NDArray) => {
    // (as det's, and the identity, the solution and the output)
    // (on engine/nd, at most as many: A as contiguous float64, A, the identity, the work and its scratch in the
    // module's memory, X and the output)
    const [r0, c0] = dims(a);
    if (a.ndim === 2 && r0 !== c0) linalgError("Last 2 dimensions of the array must be square");
    const nd = r0 >= LU_ND_MIN && useNd();
    work(10 * r0 * c0 + (nd ? ndScratch() : 0), "inv");
    const N0 = nd ? luNd(view(a), r0, null, r0, "inv") : null;
    const N = N0 && !luOdd(N0.diag, r0, 1) && (N0.singular || allFinite(N0.x)) ? N0 : null;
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
    const [C, R] = qrQtb(A, r, c, B, nb, !!complete);
    return tuple([out(C, [rr, nb]), out(R, [rr, c])]);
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
        // (engine/nd refuses a NaN pivot; NumPy's rule passes it: the loop below then gives OpenBLAS's NaN pattern, the
        // trailing triangle from that pivot. Only a refused matrix with a NaN in it takes this path. An indexed loop,
        // not .some: a callback per element costs about 10x on this refusal path, daybreak4 PERF-P1)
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
  fn("eigh", (a: NDArray, upper: any) => {
    // (mat's copies, the symmetric copy, the eigenvectors in and out of
    // WebAssembly, the outputs)
    const [r0, c0] = dims(a);
    work(10 * r0 * c0 + 8 * r0, "eigh");
    const [A, n] = mat(a);
    // use one triangle, as LAPACK (UPLO='L' by default)
    const S = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) S[i * n + j] = upper ? (i <= j ? A[i * n + j] : A[j * n + i]) : i >= j ? A[i * n + j] : A[j * n + i];
    const [w, v] = n ? symEig(S, n) : [new Float64Array(0), new Float64Array(0)];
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
    const [wr, wi, vecs] = genEig(A, n, nobalance === true);
    const cplx = wi.some((v) => v !== 0);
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
