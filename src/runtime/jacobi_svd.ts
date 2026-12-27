// The singular value decomposition of a matrix whose rows or columns are of very different sizes, every singular value,
// the small ones too, to nearly full relative accuracy: QR with the rows sorted by size and the columns pivoted, then
// one-sided Jacobi on R's rows (J. Demmel, K. Veselic, Jacobi's method is more accurate than QR, 1992; Z. Drmac, K. Veselic,
// New fast and accurate Jacobi SVD algorithm, 2008; A. J. Cox, N. J. Higham, Stability of Householder QR factorization for
// weighted least squares problems, 1998).  That holds for D1 B D2 with diagonal D1 and D2 and a well-conditioned B, which
// scaledSVD asks of the matrix first: of another (one of low rank, with rounding errors in place of its zeros) its entries do
// not determine the small values, and the usual decomposition stays.
import { pollInterrupt } from "./ops";

const EPS = 2 ** -53;

// ||x[from ...]||, no square leaving the range
function norm(x: Float64Array, from: number): number {
  let big = 0;
  for (let i = from; i < x.length; i++) big = Math.max(big, Math.abs(x[i]));
  if (big === 0) return 0;
  const k = 2 ** Math.max(-1000, Math.min(1000, -Math.floor(Math.log2(big))));
  let s = 0;
  for (let i = from; i < x.length; i++) s += x[i] * k * (x[i] * k);
  return Math.sqrt(s) / k;
}

// The columns a (each of length m, overwritten by the reflectors, v[k] = 1 left out, and R above them), the largest column
// left taken at each step: the order of the columns, the factors tau and R's diagonal.  Ends early where the largest one
// left is 0, or below `least` times the first.
function pivotedQR(a: Float64Array[], m: number, least: number) {
  const n = a.length, order = Array.from(a, (_, j) => j), tau: number[] = [], diag: number[] = [], len = a.map((x) => norm(x, 0));
  const given = len.slice();
  for (let k = 0; k < n; k++) {
    pollInterrupt();
    let p = k;
    for (let j = k + 1; j < n; j++) if (len[j] > len[p]) p = j;
    if (len[p] === 0 || len[p] < least * (diag.length ? Math.abs(diag[0]) : 0)) return { order, tau, diag, left: len[p] };
    for (const x of [a, order, len, given] as any[][]) [x[k], x[p]] = [x[p], x[k]];
    const v = a[k], up = len[k] < 2 ** -900 ? 2 ** 600 : 1;
    // (numbers near the smallest double have lost digits: the reflector made of them larger)
    if (up > 1) for (let i = k; i < m; i++) v[i] *= up;
    const r = norm(v, k), beta = v[k] < 0 ? r : -r, d = v[k] - beta;
    tau.push(-d / beta);
    diag.push(beta / up);
    for (let i = k + 1; i < m; i++) v[i] /= d;
    v[k] = beta / up;
    for (let j = k + 1; j < n; j++) {
      const x = a[j];
      let s = x[k];
      for (let i = k + 1; i < m; i++) s += v[i] * x[i];
      s *= tau[k];
      x[k] -= s;
      for (let i = k + 1; i < m; i++) x[i] -= s * v[i];
      // (the length of what is left, computed again where the subtraction has lost its digits)
      const t = x[k] / len[j], q = 1 - t * t;
      len[j] = q > 0.01 && len[j] > 1e-3 * given[j] ? len[j] * Math.sqrt(q) : (given[j] = norm(x, k + 1));
    }
  }
  return { order, tau, diag, left: 0 };
}

// Whether A (by columns), its rows and columns scaled to one size, is well conditioned but for rows and columns of zeros
function wellScaled(a: Float64Array[], m: number): boolean {
  const b = a.map((x) => x.slice()), n = b.length;
  const size = (x: number) => (x === 0 ? 1 : 2 ** Math.max(-1000, Math.min(1000, -Math.floor(Math.log2(x)))));
  for (let round = 0; round < 3; round++) {
    const row = new Float64Array(m);
    for (const x of b) for (let i = 0; i < m; i++) row[i] = Math.max(row[i], Math.abs(x[i]));
    for (let i = 0; i < m; i++) row[i] = size(row[i]);
    for (const x of b) {
      let big = 0;
      for (let i = 0; i < m; i++) big = Math.max(big, Math.abs((x[i] *= row[i])));
      const c = size(big);
      for (let i = 0; i < m; i++) x[i] *= c;
    }
  }
  const least = 2 ** -36 / n;
  const { left } = pivotedQR(b, m, least);
  return left === 0;
}

// The rows of W completed to n orthonormal ones of length n
function completed(W: Float64Array[], n: number): void {
  for (let e = 0; W.length < n && e < n; e++) {
    const x = new Float64Array(n);
    x[e] = 1;
    for (let pass = 0; pass < 2; pass++) for (const w of W) {
      let s = 0;
      for (let i = 0; i < n; i++) s += w[i] * x[i];
      for (let i = 0; i < n; i++) x[i] -= s * w[i];
    }
    const r = norm(x, 0);
    if (r * r * 2 * n >= 1) {
      for (let i = 0; i < n; i++) x[i] /= r;
      W.push(x);
    }
  }
}

// U's n columns, the singular values from the largest down and V's n columns of the m x n matrix A (by rows, m >= n, finite);
// null where A isn't well conditioned but for the sizes of its rows and columns, or the rotations don't end
export function scaledSVD(A: Float64Array, m: number, n: number): [Float64Array[], Float64Array, Float64Array[]] | null {
  // (the rows from the largest down)
  const size = new Float64Array(m);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) size[i] = Math.max(size[i], Math.abs(A[i * n + j]));
  const rows = Array.from({ length: m }, (_, i) => i).sort((i, j) => size[j] - size[i] || i - j);
  const a = Array.from({ length: n }, (_, j) => Float64Array.from(rows, (i) => A[i * n + j]));
  if (!wellScaled(a, m)) return null;
  const { order, tau, diag } = pivotedQR(a, m, 0), rank = diag.length;
  // R's rows as unit vectors w and their lengths d; J the product of the rotations
  const w: Float64Array[] = [], d: number[] = [], J: Float64Array[] = [];
  for (let k = 0; k < rank; k++) {
    const x = new Float64Array(n);
    for (let j = k; j < n; j++) x[j] = a[j][k];
    d.push(norm(x, 0));
    w.push(unit(x, d[k]));
    J.push(Float64Array.from({ length: n }, (_, i) => (i === k ? 1 : 0)));
  }
  const tol = EPS * Math.sqrt(n) * 2;
  for (let sweep = 0, turned = true; turned; sweep++) {
    if (sweep === 60) return null;
    turned = false;
    for (let i = 0; i < rank; i++) {
      pollInterrupt();
      for (let j = i + 1; j < rank; j++) {
        const [p, q] = d[i] >= d[j] ? [i, j] : [j, i], u = w[p], v = w[q];
        let c = 0;
        for (let k = 0; k < n; k++) c += u[k] * v[k];
        if (!(Math.abs(c) > tol)) continue;
        turned = true;
        // (the rotation by the angle of tangent t, with t / r found itself: the ratio r of the lengths may be tiny)
        const r = d[q] / d[p], g = (1 - r) * (1 + r), over = (-2 * c) / (g + Math.sqrt(g * g + 4 * c * c * r * r)), t = over * r;
        const cs = 1 / Math.sqrt(1 + t * t), tr = t * r;
        for (let k = 0; k < n; k++) {
          const x = u[k], y = v[k];
          u[k] = cs * (x - tr * y);
          v[k] = cs * (y + over * x);
        }
        for (const k of [p, q]) {
          const s = norm(w[k], 0);
          d[k] *= s;
          for (let l = 0; l < n; l++) w[k][l] /= s;
        }
        const x = J[p], y = J[q];
        for (let k = 0; k < rank; k++) {
          const f = x[k], h = y[k];
          x[k] = cs * (f - t * h);
          y[k] = cs * (h + t * f);
        }
      }
    }
  }
  completed(w, n);
  if (w.length < n) return null;
  for (let k = rank; k < n; k++) {
    d.push(0);
    J.push(Float64Array.from({ length: n }, (_, i) => (i === k ? 1 : 0)));
  }
  const by = Array.from(d, (_, i) => i).sort((i, j) => d[j] - d[i]);
  const U = by.map((j) => {
    const x = new Float64Array(m), out = new Float64Array(m);
    x.set(J[j]);
    for (let k = rank - 1; k >= 0; k--) {
      const v = a[k];
      let s = x[k];
      for (let i = k + 1; i < m; i++) s += v[i] * x[i];
      s *= tau[k];
      x[k] -= s;
      for (let i = k + 1; i < m; i++) x[i] -= s * v[i];
    }
    rows.forEach((i, k) => (out[i] = x[k]));
    return out;
  });
  const V = by.map((j) => {
    const out = new Float64Array(n);
    order.forEach((i, k) => (out[i] = w[j][k]));
    return out;
  });
  return [U, Float64Array.from(by, (j) => d[j]), V];
}

// x divided in place by its length r, which may be too small to have an inverse
function unit(x: Float64Array, r: number): Float64Array {
  for (let i = 0; i < x.length; i++) x[i] /= r;
  const s = norm(x, 0);
  for (let i = 0; i < x.length; i++) x[i] /= s;
  return x;
}
