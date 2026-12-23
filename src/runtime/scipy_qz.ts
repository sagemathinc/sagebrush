// The generalized Schur (QZ) decomposition of a real or complex pencil and
// the reordering of its eigenvalues: LAPACK 3.12.0's GGES and TGSEN (IJOB = 0)
// with the routines below them (see NOTICE.md). The algorithm is Moler and
// Stewart's (1973), the direct swapping is Kagstrom and Poromaa's (1996).
//
// Matrices are row-major, complex values interleaved. Q and Z are held
// transposed, so that their columns are contiguous rows here. Indices count
// from zero and the active window ilo..ihi is inclusive.
import { lapy2, lartg, lasv2 } from "./numpy_linalg";
import { pollInterrupt } from "./ops";

type Vec = Float64Array;
const SAFMIN = 2 ** -1022, HUGE = 2 ** 1022, ULP = 2 ** -52, SMLNUM = SAFMIN / ULP;
const { abs, sqrt, hypot } = Math;
const sign = (x: number, s: number) => (s < 0 || Object.is(s, -0) ? -abs(x) : abs(x));

// The largest absolute value in m, NaN if it has one.
function largest(m: ArrayLike<number>): number {
  let big = 0;
  for (let i = 0; i < m.length; i++) {
    const v = abs(m[i]);
    if (v !== v) return NaN;
    if (v > big) big = v;
  }
  return big;
}

// The Frobenius norm of m, scaled as LASSQ scales it.
function fro(m: ArrayLike<number>): number {
  const big = largest(m);
  if (!(big > 0 && big < Infinity)) return big;
  let sum = 0;
  for (let i = 0; i < m.length; i++) sum += (m[i] / big) ** 2;
  return big * sqrt(sum);
}

// The Frobenius norm of x - y.
function distance(x: Vec, y: Vec): number {
  const d = new Float64Array(x.length);
  for (let i = 0; i < x.length; i++) d[i] = x[i] - y[i];
  return fro(d);
}

// The factor by which LARFG first multiplies a column of largest entry size, so that a subnormal one doesn't round its
// own norm: the reflector would not be orthogonal then.
const lifted = (size: number) => (size < 2 ** -400 ? 2 ** 500 : 1);

const lapy3 = (x: number, y: number, z: number) => fro([x, y, z]);

// ---------------------------------------------------------------- real kernels

// Rows i and k, columns j0..j1-1: x = c x + s y, y = c y - s x.
function rotRow(m: Vec, n: number, i: number, k: number, c: number, s: number, j0: number, j1: number) {
  for (let p = i * n + j0, q = k * n + j0, e = i * n + j1; p < e; p++, q++) {
    const x = m[p], y = m[q];
    m[p] = c * x + s * y;
    m[q] = c * y - s * x;
  }
}

// Columns i and k, rows 0..r1-1.
function rotCol(m: Vec, n: number, i: number, k: number, c: number, s: number, r1: number) {
  for (let p = i, q = k, e = r1 * n + i; p < e; p += n, q += n) {
    const x = m[p], y = m[q];
    m[p] = c * x + s * y;
    m[q] = c * y - s * x;
  }
}

// I - tau v v^T with v = [1, v1, v2] on rows i..i+2 from column j0, or on columns j..j+2 of rows 0..r1-1.
function reflectRow(m: Vec, n: number, i: number, tau: number, v1: number, v2: number, j0: number) {
  const t1 = tau * v1, t2 = tau * v2;
  for (let p = i * n + j0, e = (i + 1) * n; p < e; p++) {
    const w = m[p] + v1 * m[p + n] + v2 * m[p + 2 * n];
    m[p] -= w * tau;
    m[p + n] -= w * t1;
    m[p + 2 * n] -= w * t2;
  }
}
function reflectCol(m: Vec, n: number, j: number, tau: number, v1: number, v2: number, r1: number) {
  const t1 = tau * v1, t2 = tau * v2;
  for (let p = j, e = r1 * n + j; p < e; p += n) {
    const w = m[p] + v1 * m[p + 1] + v2 * m[p + 2];
    m[p] -= w * tau;
    m[p + 1] -= w * t1;
    m[p + 2] -= w * t2;
  }
}

// LARFG of order three: [beta, tau, v1, v2].
function larfg3(alpha: number, x: number, y: number): [number, number, number, number] {
  let r = lapy2(x, y);
  if (r === 0) return [alpha, 0, 0, 0];
  const small = SAFMIN / 2 ** -53;
  let beta = -sign(lapy2(alpha, r), alpha), k = 0;
  while (abs(beta) < small && k < 20) {
    k++;
    alpha /= small;
    x /= small;
    y /= small;
    r = lapy2(x, y);
    beta = -sign(lapy2(alpha, r), alpha);
  }
  const f = 1 / (alpha - beta), tau = (beta - alpha) / beta;
  for (; k > 0; k--) beta *= small;
  return [beta, tau, x * f, y * f];
}

// LAG2: the eigenvalues of a 2 x 2 pencil with B upper triangular, scaled
// against overflow: [scale1, scale2, wr1, wr2, wi]. a and b start at p and q.
// It adds two entries of a column, so none may be near the largest number:
// GGES's scaling, and pairValues', see to that.
function lag2(a: Vec, p: number, la: number, b: Vec, q: number, lb: number, safmin: number): number[] {
  const rtmin = sqrt(safmin), rtbig = 1 / rtmin, huge = 1 / safmin;
  const anorm = Math.max(abs(a[p]) + abs(a[p + la]), abs(a[p + 1]) + abs(a[p + la + 1]), safmin);
  const ascale = 1 / anorm;
  const a11 = ascale * a[p], a21 = ascale * a[p + la], a12 = ascale * a[p + 1], a22 = ascale * a[p + la + 1];
  let b11 = b[q], b12 = b[q + 1], b22 = b[q + lb + 1];
  const bmin = rtmin * Math.max(abs(b11), abs(b12), abs(b22), rtmin);
  if (abs(b11) < bmin) b11 = sign(bmin, b11);
  if (abs(b22) < bmin) b22 = sign(bmin, b22);
  const bnorm = Math.max(abs(b11), abs(b12) + abs(b22), safmin), bsize = Math.max(abs(b11), abs(b22));
  const bscale = 1 / bsize;
  b11 *= bscale;
  b12 *= bscale;
  b22 *= bscale;
  const i11 = 1 / b11, i22 = 1 / b22, s1 = a11 * i11, s2 = a22 * i22, ss = a21 * (i11 * i22);
  let as12: number, abi22: number, pp: number, shift: number;
  if (abs(s1) <= abs(s2)) {
    as12 = a12 - s1 * b12;
    abi22 = (a22 - s1 * b22) * i22 - ss * b12;
    pp = 0.5 * abi22;
    shift = s1;
  } else {
    as12 = a12 - s2 * b12;
    abi22 = -ss * b12;
    pp = 0.5 * ((a11 - s2 * b11) * i11 + abi22);
    shift = s2;
  }
  const qq = ss * as12;
  let discr: number, r: number;
  if (abs(pp * rtmin) >= 1) {
    discr = (rtmin * pp) ** 2 + qq * safmin;
    r = sqrt(abs(discr)) * rtbig;
  } else if (pp ** 2 + abs(qq) <= safmin) {
    discr = (rtbig * pp) ** 2 + qq * huge;
    r = sqrt(abs(discr)) * rtmin;
  } else {
    discr = pp ** 2 + qq;
    r = sqrt(abs(discr));
  }
  let wr1: number, wr2: number, wi: number;
  if (discr >= 0 || r === 0) {
    const big = shift + (pp + sign(r, pp));
    let small = shift + (pp - sign(r, pp));
    if (0.5 * abs(big) > Math.max(abs(small), safmin)) small = ((a11 * a22 - a12 * a21) * (i11 * i22)) / big;
    [wr1, wr2] = pp > abi22 ? [Math.min(big, small), Math.max(big, small)] : [Math.max(big, small), Math.min(big, small)];
    wi = 0;
  } else {
    wr1 = wr2 = shift + pp;
    wi = r;
  }
  // Scale each eigenvalue so that neither s A nor w B can overflow.
  const c1 = bsize * (safmin * Math.max(1, ascale)), c2 = safmin * Math.max(1, bnorm), c3 = bsize * safmin;
  const c4 = ascale <= 1 && bsize <= 1 ? Math.min(1, (ascale / safmin) * bsize) : 1;
  const c5 = ascale <= 1 || bsize <= 1 ? Math.min(1, ascale * bsize) : 1;
  const scaled = (w: number): [number, number] => {
    const size = Math.max(safmin, c1, (1 + 1e-5) * (w * c2 + c3), Math.min(c4, 0.5 * Math.max(w, c5)));
    if (size === 1) return [1, ascale * bsize];
    const f = 1 / size, lo = Math.min(ascale, bsize), hi = Math.max(ascale, bsize);
    return [f, size > 1 ? hi * f * lo : lo * f * hi];
  };
  const [f1, scale1] = scaled(abs(wr1) + abs(wi));
  if (wi !== 0) return [scale1, scale1, wr1 * f1, wr1 * f1, wi * f1];
  const [f2, scale2] = scaled(abs(wr2));
  return [scale1, scale2, wr1 * f1, wr2 * f2, 0];
}

// ---------------------------------------------------------------- complex kernels

const abs1 = (m: Vec, p: number) => abs(m[p]) + abs(m[p + 1]);

// x = c x + s y, y = c y - conj(s) x on rows or columns, as rotRow and rotCol.
function zrotRow(m: Vec, n: number, i: number, k: number, c: number, sr: number, si: number, j0: number, j1: number) {
  for (let p = 2 * (i * n + j0), q = 2 * (k * n + j0), e = 2 * (i * n + j1); p < e; p += 2, q += 2)
    zrotAt(m, p, q, c, sr, si);
}
function zrotCol(m: Vec, n: number, i: number, k: number, c: number, sr: number, si: number, r1: number) {
  for (let p = 2 * i, q = 2 * k, e = 2 * (r1 * n + i); p < e; p += 2 * n, q += 2 * n) zrotAt(m, p, q, c, sr, si);
}
function zrotAt(m: Vec, p: number, q: number, c: number, sr: number, si: number) {
  const xr = m[p], xi = m[p + 1], yr = m[q], yi = m[q + 1];
  m[p] = c * xr + (sr * yr - si * yi);
  m[p + 1] = c * xi + (sr * yi + si * yr);
  m[q] = c * yr - (sr * xr + si * xi);
  m[q + 1] = c * yi - (sr * xi - si * xr);
}

function zscale(m: Vec, p: number, stride: number, count: number, r: number, i: number) {
  for (let k = 0; k < count; k++, p += stride) {
    const x = m[p], y = m[p + 1];
    m[p] = r * x - i * y;
    m[p + 1] = r * y + i * x;
  }
}

// The modulus and phase [r, x, y] of the entry of m at p, or null if it is real and nonnegative (with -0 made 0).
// Scaled, as a subnormal entry's own modulus has too few digits for a phase of modulus one.
function polar(m: Vec, p: number): [number, number, number] | null {
  const x = m[p], y = m[p + 1];
  if (x >= 0 && y === 0) {
    m[p] = x + 0;
    m[p + 1] = 0;
    return null;
  }
  const top = Math.max(abs(x), abs(y)), f = top < 2 ** -500 ? 2 ** 1000 : top > 2 ** 1000 ? 2 ** -10 : 1;
  const r = hypot(x * f, y * f);
  return [r / f, (x * f) / r, (y * f) / r];
}

type C = [number, number];
const cmul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const csub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const cmod = (a: C) => hypot(a[0], a[1]);
const c1norm = (a: C) => abs(a[0]) + abs(a[1]);
// Smith's quotient, as Fortran compilers divide complex numbers.
function cdiv(a: C, b: C): C {
  if (abs(b[0]) >= abs(b[1])) {
    const r = b[1] / b[0], d = b[0] + b[1] * r;
    return [(a[0] + a[1] * r) / d, (a[1] - a[0] * r) / d];
  }
  const r = b[0] / b[1], d = b[1] + b[0] * r;
  return [(a[0] * r + a[1]) / d, (a[1] * r - a[0]) / d];
}
function csqrt([x, y]: C): C {
  if (x === 0 && y === 0) return [0, y];
  const t = sqrt(0.5 * (abs(x) + hypot(x, y)));
  return x >= 0 ? [t, y / (2 * t)] : [abs(y) / (2 * t), sign(t, y)];
}
const at = (m: Vec, p: number, f = 1): C => [f * m[p], f * m[p + 1]];

// ZLARTG (3.10): [c, sr, si, rr, ri] with [c s; -conj(s) c] [f; g] = [r; 0].
function zlartg(fr: number, fi: number, gr: number, gi: number): [number, number, number, number, number] {
  if (gr === 0 && gi === 0) return [1, 0, 0, fr, fi];
  const rtmin = 2 ** -511;
  const g1 = Math.max(abs(gr), abs(gi));
  if (fr === 0 && fi === 0) {
    if (gr === 0 || gi === 0) {
      const r = gr === 0 ? abs(gi) : abs(gr);
      return [0, gr / r, -gi / r, r, 0];
    }
    const u = g1 > rtmin && g1 < 2 ** 510 ? 1 : Math.min(HUGE, Math.max(SAFMIN, g1));
    const x = gr / u, y = gi / u, d = sqrt(x * x + y * y);
    return [0, x / d, -y / d, d * u, 0];
  }
  const f1 = Math.max(abs(fr), abs(fi));
  let u = 1, w = 1;
  if (!(f1 > rtmin && f1 < 2 ** 510 && g1 > rtmin && g1 < 2 ** 510)) {
    u = Math.min(HUGE, Math.max(SAFMIN, f1, g1));
    gr /= u;
    gi /= u;
    let v = u;
    if (f1 / u < rtmin) {
      v = Math.min(HUGE, Math.max(SAFMIN, f1));
      w = v / u;
    }
    fr /= v;
    fi /= v;
  }
  const f2 = fr * fr + fi * fi, g2 = gr * gr + gi * gi, h2 = f2 * w * w + g2;
  let c: number, rr: number, ri: number, tr: number, ti: number;
  if (f2 >= h2 * SAFMIN) {
    c = sqrt(f2 / h2);
    rr = fr / c;
    ri = fi / c;
    if (f2 > rtmin && h2 < 2 ** 511) {
      const d = sqrt(f2 * h2);
      tr = fr / d;
      ti = fi / d;
    } else {
      tr = rr / h2;
      ti = ri / h2;
    }
  } else {
    const d = sqrt(f2 * h2);
    c = f2 / d;
    const e = h2 / d;
    rr = c >= SAFMIN ? fr / c : fr * e;
    ri = c >= SAFMIN ? fi / c : fi * e;
    tr = fr / d;
    ti = fi / d;
  }
  return [c * w, gr * tr + gi * ti, gr * ti - gi * tr, rr * u, ri * u];
}

// ---------------------------------------------------------------- reduction

export interface Pencil {
  n: number;
  d: number; // 1 real, 2 complex
  a: Vec;
  b: Vec;
  q: Vec; // the transposes (not conjugated) of Q and Z
  z: Vec;
  // alpha is always complex; a real beta stays real
  alpha: Vec;
  beta: Vec;
}

function identity(n: number, d: number): Vec {
  const m = new Float64Array(d * n * n);
  for (let i = 0; i < n; i++) m[d * i * (n + 1)] = 1;
  return m;
}

function swapRows(m: Vec, n: number, d: number, i: number, k: number, j0: number) {
  if (i === k) return;
  for (let p = d * (i * n + j0), q = d * (k * n + j0), e = d * (i + 1) * n; p < e; p++, q++) {
    const x = m[p];
    m[p] = m[q];
    m[q] = x;
  }
}
function swapCols(m: Vec, n: number, d: number, i: number, k: number, r1: number) {
  if (i === k) return;
  for (let r = 0; r < r1; r++)
    for (let h = 0; h < d; h++) {
      const p = d * (r * n + i) + h, q = d * (r * n + k) + h, x = m[p];
      m[p] = m[q];
      m[q] = x;
    }
}

// GGBAL('P'): permute isolated eigenvalues out of the active window.
function balance({ n, d, a, b }: Pencil, lscale: Int32Array, rscale: Int32Array): [number, number] {
  const zero = (i: number, j: number) => {
    const p = d * (i * n + j);
    return a[p] === 0 && b[p] === 0 && (d === 1 || (a[p + 1] === 0 && b[p + 1] === 0));
  };
  let k = 0, l = n - 1;
  const exchange = (i: number, j: number, m: number) => {
    lscale[m] = i;
    rscale[m] = j;
    for (const x of [a, b]) {
      swapRows(x, n, d, i, m, k);
      swapCols(x, n, d, j, m, l + 1);
    }
  };
  // Rows with one nonzero (or none) go to the bottom.
  search: while (l > 0) {
    for (let i = l; i >= 0; i--) {
      let j = 0;
      while (j < l && zero(i, j)) j++;
      let rest = j + 1;
      while (rest <= l && zero(i, rest)) rest++;
      if (rest <= l) continue;
      exchange(i, j, l);
      l--;
      continue search;
    }
    break;
  }
  if (l === 0) return [0, 0];
  // Columns with one nonzero (or none) go to the left.
  search: while (true) {
    for (let j = k; j <= l; j++) {
      let i = k;
      while (i < l && zero(i, j)) i++;
      let rest = i + 1;
      while (rest <= l && zero(rest, j)) rest++;
      if (rest <= l) continue;
      exchange(i, j, k);
      k++;
      continue search;
    }
    return [k, l];
  }
}

function negateColumn({ n, a, b, z }: Pencil, j: number) {
  for (let p = j; p <= j * n + j; p += n) {
    a[p] = -a[p];
    b[p] = -b[p];
  }
  for (let p = j * n; p < (j + 1) * n; p++) z[p] = -z[p];
}

// Make B's diagonal entry in column j real and nonnegative, by a factor of modulus one for the column.
function normalizeColumn(m: Pencil, j: number) {
  const { n, d, a, b, z } = m, p = d * j * (n + 1);
  if (d === 1) {
    if (b[p] < 0) negateColumn(m, j);
    return;
  }
  // (ZHGEQZ sets an entry of modulus up to safmin to zero; it is a value like any other)
  const phase = polar(b, p);
  if (!phase) return;
  const [r, x, y] = phase;
  b[p] = r;
  b[p + 1] = 0;
  zscale(b, 2 * j, 2 * n, j, x, -y);
  zscale(a, 2 * j, 2 * n, j + 1, x, -y);
  zscale(z, 2 * j * n, 2, n, x, -y);
}

// What triangularize does to an active window of order one, a complex number to make real, without its sums: they could
// overflow or round a subnormal entry.
function realRow({ n, d, a, b, q }: Pencil, k: number) {
  const p = d * k * (n + 1);
  if (d === 1 || b[p + 1] === 0) return;
  const beta = -sign(1, b[p]), [r, u, v] = polar(b, p)!, x = beta * u, y = beta * v;
  b[p] = beta * r;
  b[p + 1] = 0;
  zscale(b, p + 2, 2, n - k - 1, x, -y);
  zscale(a, p, 2, n - k, x, -y);
  zscale(q, 2 * k * n, 2, n, x, y);
}

// The Householder QR factorization of B's active rows, applied to A and
// accumulated in Q (GEQRF, ORMQR and ORGQR).
function triangularize({ n, d, a, b, q }: Pencil, ilo: number, ihi: number) {
  const size = ihi - ilo + 1, v = new Float64Array(d * size), w = new Float64Array(d * n);
  // rows ilo+k.. of m, columns j0..j1-1: m -= tau v (v^H m), with v conjugated for Q's transpose
  const apply = (m: Vec, k: number, tr: number, ti: number, conj: number, j0: number, j1: number) => {
    w.fill(0);
    for (let i = k; i < size; i++) {
      const row = d * (ilo + i) * n, x = v[d * i];
      if (d === 1) for (let j = j0; j < j1; j++) w[j] += x * m[row + j];
      else {
        const y = -conj * v[2 * i + 1];
        for (let j = 2 * j0; j < 2 * j1; j += 2) {
          w[j] += x * m[row + j] - y * m[row + j + 1];
          w[j + 1] += x * m[row + j + 1] + y * m[row + j];
        }
      }
    }
    for (let i = k; i < size; i++) {
      const row = d * (ilo + i) * n;
      if (d === 1) {
        const f = tr * v[i];
        for (let j = j0; j < j1; j++) m[row + j] -= f * w[j];
      } else {
        const x = v[2 * i], y = conj * v[2 * i + 1], fr = tr * x - ti * y, fi = tr * y + ti * x;
        for (let j = 2 * j0; j < 2 * j1; j += 2) {
          m[row + j] -= fr * w[j] - fi * w[j + 1];
          m[row + j + 1] -= fr * w[j + 1] + fi * w[j];
        }
      }
    }
  };
  for (let k = 0; k < size; k++) {
    pollInterrupt();
    const col = ilo + k, p = d * (col * n + col);
    const tail = new Float64Array(d * (size - k - 1));
    for (let i = k + 1; i < size; i++)
      for (let h = 0; h < d; h++) tail[d * (i - k - 1) + h] = b[d * ((ilo + i) * n + col) + h];
    // LARFG. The pencil was scaled away from the ends of the range, but one column can still be tiny.
    let x = b[p], y = d === 2 ? b[p + 1] : 0;
    const big = largest(tail);
    if (big === 0 && y === 0) continue;
    const f = lifted(Math.max(abs(x), abs(y), big));
    x *= f;
    y *= f;
    for (let i = 0; i < tail.length; i++) tail[i] *= f;
    const r = fro(tail);
    const beta = -sign(lapy3(x, y, r), x), tr = (beta - x) / beta, ti = -y / beta;
    const [ur, ui] = cdiv([1, 0], [x - beta, y]);
    v.fill(0);
    v[d * k] = 1;
    for (let i = 0; i < tail.length; i += d) {
      const s = tail[i], t = d === 2 ? tail[i + 1] : 0, o = d * (k + 1) + i;
      v[o] = s * ur - t * ui;
      if (d === 2) v[o + 1] = s * ui + t * ur;
    }
    for (let i = k; i < size; i++) for (let h = 0; h < d; h++) b[d * ((ilo + i) * n + col) + h] = 0;
    b[p] = beta / f;
    apply(b, k, tr, -ti, 1, col + 1, n);
    apply(a, k, tr, -ti, 1, ilo, n);
    apply(q, k, tr, ti, -1, ilo, ihi + 1);
  }
}

// GGHRD: A to Hessenberg form by rotations that keep B triangular.
function hessenbergTriangular({ n, d, a, b, q, z }: Pencil, ilo: number, ihi: number) {
  for (let j = ilo; j < ihi - 1; j++) {
    pollInterrupt();
    for (let i = ihi; i > j + 1; i--) {
      if (d === 1) {
        let [c, s, r] = lartg(a[(i - 1) * n + j], a[i * n + j]);
        a[(i - 1) * n + j] = r;
        a[i * n + j] = 0;
        rotRow(a, n, i - 1, i, c, s, j + 1, n);
        rotRow(b, n, i - 1, i, c, s, i - 1, n);
        rotRow(q, n, i - 1, i, c, s, 0, n);
        [c, s, r] = lartg(b[i * n + i], b[i * n + i - 1]);
        b[i * n + i] = r;
        b[i * n + i - 1] = 0;
        rotCol(a, n, i, i - 1, c, s, ihi + 1);
        rotCol(b, n, i, i - 1, c, s, i);
        rotRow(z, n, i, i - 1, c, s, 0, n);
      } else {
        const p = 2 * ((i - 1) * n + j), o = 2 * (i * n + j);
        let [c, sr, si, rr, ri] = zlartg(a[p], a[p + 1], a[o], a[o + 1]);
        a[p] = rr;
        a[p + 1] = ri;
        a[o] = a[o + 1] = 0;
        zrotRow(a, n, i - 1, i, c, sr, si, j + 1, n);
        zrotRow(b, n, i - 1, i, c, sr, si, i - 1, n);
        zrotRow(q, n, i - 1, i, c, sr, -si, 0, n);
        const t = 2 * (i * n + i);
        [c, sr, si, rr, ri] = zlartg(b[t], b[t + 1], b[t - 2], b[t - 1]);
        b[t] = rr;
        b[t + 1] = ri;
        b[t - 2] = b[t - 1] = 0;
        zrotCol(a, n, i, i - 1, c, sr, si, ihi + 1);
        zrotCol(b, n, i, i - 1, c, sr, si, i);
        zrotRow(z, n, i, i - 1, c, sr, si, 0, n);
      }
    }
  }
}

// The Frobenius norm of the Hessenberg window (LANHS).
function windowNorm(m: Vec, n: number, d: number, ilo: number, ihi: number): number {
  const v: number[] = [];
  for (let i = ilo; i <= ihi; i++)
    for (let p = d * (i * n + Math.max(ilo, i - 1)); p < d * (i * n + ihi + 1); p++) v.push(m[p]);
  return fro(v);
}

// ---------------------------------------------------------------- the QZ iteration

// Where the search for a split leaves off: a finished eigenvalue at the end of
// the window, a zero there on B's diagonal (an infinite eigenvalue), or the
// first row of an unreduced block.
const DONE = -1, INFINITE = -2;

// From the twentieth step without a deflation, the shift is the last ratio of the diagonals plus this much of the
// neighbouring subdiagonal ones, a form DHSEQR uses. The factor varies, so no cycle can depend on it.
const adhoc = (iter: number) => 0.75 + ((iter * 0.0618033988749895) % 1);

// The factor for the entries of H from which a shift is computed. LAPACK's is 1 / norm(H). Where the active rows are so
// much smaller that the products of their entries would underflow, it is a power of two for those rows alone.
function windowScale(H: Vec, n: number, d: number, first: number, last: number, ascale: number): number {
  let size = 0;
  for (let i = first; i <= last; i++)
    size = Math.max(size, largest(H.subarray(d * (i * n + Math.max(first, i - 1)), d * (i * n + last + 1))));
  return ascale * size < 2 ** -400 && size > 0 ? 2 ** Math.min(1000, -Math.floor(Math.log2(size))) : ascale;
}

// DHGEQZ('S', 'V', 'V'). Returns 0, or how many leading eigenvalues didn't converge.
function realQZ(pencil: Pencil, ilo: number, ihi: number): number {
  const { n, a: H, b: T, q: Q, z: Z, alpha, beta } = pencil;
  const anorm = windowNorm(H, n, 1, ilo, ihi), bnorm = windowNorm(T, n, 1, ilo, ihi);
  const atol = Math.max(SAFMIN, ULP * anorm), btol = Math.max(SAFMIN, ULP * bnorm);
  const ascale = 1 / Math.max(SAFMIN, anorm), bscale = 1 / Math.max(SAFMIN, bnorm);

  function store(j: number) {
    normalizeColumn(pencil, j);
    alpha[2 * j] = H[j * n + j];
    alpha[2 * j + 1] = 0;
    beta[j] = T[j * n + j];
  }

  // Test 1: H[j, j-1] = 0 or j = ilo. Test 2: T[j, j] = 0.
  function split(last: number): number {
    const l = last * n + last;
    if (last === ilo) return DONE;
    if (abs(H[l - 1]) <= Math.max(SAFMIN, ULP * (abs(H[l]) + abs(H[l - n - 1])))) {
      H[l - 1] = 0;
      return DONE;
    }
    if (abs(T[l]) <= btol) {
      T[l] = 0;
      return INFINITE;
    }
    for (let j = last - 1; ; j--) {
      const p = j * n + j;
      let zero = j === ilo;
      if (!zero && abs(H[p - 1]) <= Math.max(SAFMIN, ULP * (abs(H[p]) + abs(H[p - n - 1])))) {
        H[p - 1] = 0;
        zero = true;
      }
      if (abs(T[p]) < btol) {
        T[p] = 0;
        // two consecutive small subdiagonals
        let small = false;
        if (!zero) {
          let x = abs(H[p - 1]), y = abs(H[p]);
          const r = Math.max(x, y);
          if (r < 1 && r !== 0) {
            x /= r;
            y /= r;
          }
          small = x * (ascale * abs(H[p + n])) <= y * (ascale * atol);
        }
        if (zero || small) {
          // Split a 1 x 1 block off at the top, repeatedly while the next diagonal entry of T is zero too.
          for (let k = j; k < last; k++) {
            const o = k * n + k, [c, s, r] = lartg(H[o], H[o + n]);
            H[o] = r;
            H[o + n] = 0;
            rotRow(H, n, k, k + 1, c, s, k + 1, n);
            rotRow(T, n, k, k + 1, c, s, k + 1, n);
            rotRow(Q, n, k, k + 1, c, s, 0, n);
            if (small) H[o - 1] *= c;
            small = false;
            if (abs(T[o + n + 1]) >= btol) return k + 1 >= last ? DONE : k + 1;
            T[o + n + 1] = 0;
          }
        } else {
          // Chase the zero down to T[last, last].
          for (let k = j; k < last; k++) {
            const o = k * n + k;
            let [c, s, r] = lartg(T[o + 1], T[o + n + 1]);
            T[o + 1] = r;
            T[o + n + 1] = 0;
            rotRow(T, n, k, k + 1, c, s, k + 2, n);
            rotRow(H, n, k, k + 1, c, s, k - 1, n);
            rotRow(Q, n, k, k + 1, c, s, 0, n);
            [c, s, r] = lartg(H[o + n], H[o + n - 1]);
            H[o + n] = r;
            H[o + n - 1] = 0;
            rotCol(H, n, k, k - 1, c, s, k + 1);
            rotCol(T, n, k, k - 1, c, s, k);
            rotRow(Z, n, k, k - 1, c, s, 0, n);
          }
        }
        return INFINITE;
      }
      if (zero) return j;
    }
  }

  // The rotation of columns j+1 and j that clears T[j+1, j].
  function restore(j: number, last: number) {
    const o = (j + 1) * n + j + 1, [c, s, r] = lartg(T[o], T[o - 1]);
    T[o] = r;
    T[o - 1] = 0;
    rotCol(H, n, j + 1, j, c, s, Math.min(j + 2, last) + 1);
    rotCol(T, n, j + 1, j, c, s, j + 1);
    rotRow(Z, n, j + 1, j, c, s, 0, n);
  }

  function singleShift(first: number, last: number, s1: number, wr: number) {
    let t = Math.min(ascale, 1) * (0.5 * HUGE);
    let scale = s1 > t ? t / s1 : 1;
    t = Math.min(bscale, 1) * (0.5 * HUGE);
    if (abs(wr) > t) scale = Math.min(scale, t / abs(wr));
    s1 *= scale;
    wr *= scale;
    let start = last - 1;
    for (; start > first; start--) {
      const p = start * n + start;
      let x = abs(s1 * H[p - 1]), y = abs(s1 * H[p] - wr * T[p]);
      const r = Math.max(x, y);
      if (r < 1 && r !== 0) {
        x /= r;
        y /= r;
      }
      if (abs(ascale * H[p + n] * x) <= ascale * atol * y) break;
    }
    const p = start * n + start;
    let [c, s] = lartg(s1 * H[p] - wr * T[p], s1 * H[p + n]);
    for (let j = start; j < last; j++) {
      if (j > start) {
        const o = j * n + j - 1;
        let r: number;
        [c, s, r] = lartg(H[o], H[o + n]);
        H[o] = r;
        H[o + n] = 0;
      }
      rotRow(H, n, j, j + 1, c, s, j, n);
      rotRow(T, n, j, j + 1, c, s, j, n);
      rotRow(Q, n, j, j + 1, c, s, 0, n);
      restore(j, last);
    }
  }

  // A trailing 2 x 2 block with complex eigenvalues: make T's block diagonal
  // and positive. False when the eigenvalues turn out real after all.
  function complexPair(k: number): boolean {
    const p = k * n + k, m = k + 1;
    let [b22, b11, sr, cr, sl, cl] = lasv2(T[p], T[p + 1], T[p + n + 1]);
    if (b11 < 0) {
      cr = -cr;
      sr = -sr;
      b11 = -b11;
      b22 = -b22;
    }
    rotRow(H, n, k, m, cl, sl, k, n);
    rotCol(H, n, k, m, cr, sr, m + 1);
    rotRow(T, n, k, m, cl, sl, m + 1, n);
    rotCol(T, n, k, m, cr, sr, k);
    rotRow(Q, n, k, m, cl, sl, 0, n);
    rotRow(Z, n, k, m, cr, sr, 0, n);
    T[p] = b11;
    T[p + 1] = T[p + n] = 0;
    T[p + n + 1] = b22;
    if (b22 < 0) {
      negateColumn(pencil, m);
      b22 = -b22;
    }
    const [s1, , wr, , wi] = lag2(H, p, n, T, p, n, SAFMIN * 100);
    if (wi === 0) return false;
    const a11 = H[p], a12 = H[p + 1], a21 = H[p + n], a22 = H[p + n + 1];
    const c11r = s1 * a11 - wr * b11, c11i = -wi * b11, c12 = s1 * a12;
    const c21 = s1 * a21, c22r = s1 * a22 - wr * b22, c22i = -wi * b22;
    let cz: number, szr: number, szi: number, cq: number, sqr: number, sqi: number;
    if (abs(c11r) + abs(c11i) + abs(c12) > abs(c21) + abs(c22r) + abs(c22i)) {
      const t = lapy3(c12, c11r, c11i);
      [cz, szr, szi] = [c12 / t, -c11r / t, -c11i / t];
    } else {
      cz = lapy2(c22r, c22i);
      if (cz <= SAFMIN) [cz, szr, szi] = [0, 1, 0];
      else {
        const x = c22r / cz, y = c22i / cz, t = lapy2(cz, c21);
        [cz, szr, szi] = [cz / t, (-c21 * x) / t, (c21 * y) / t];
      }
    }
    if (s1 * (abs(a11) + abs(a12) + abs(a21) + abs(a22)) > (abs(wr) + abs(wi)) * (abs(b11) + abs(b22))) {
      [cq, sqr, sqi] = [cz * b11, szr * b22, -szi * b22];
    } else {
      const xr = cz * a11 + szr * a12, xi = szi * a12, yr = cz * a21 + szr * a22, yi = szi * a22;
      cq = lapy2(xr, xi);
      if (cq <= SAFMIN) [cq, sqr, sqi] = [0, 1, 0];
      else {
        const x = xr / cq, y = xi / cq;
        [sqr, sqi] = [x * yr + y * yi, y * yr - x * yi];
      }
    }
    const t = lapy3(cq, sqr, sqi);
    cq /= t;
    sqr /= t;
    sqi /= t;
    const x = sqr * szr - sqi * szi, y = sqr * szi + sqi * szr;
    const b1 = lapy2(cq * cz * b11 + x * b22, y * b22), b2 = lapy2(cq * cz * b22 + x * b11, -y * b11);
    beta[k] = b1;
    beta[m] = b2;
    const inv = 1 / s1;
    alpha.set([wr * b1 * inv, wi * b1 * inv, wr * b2 * inv, -(wi * b2) * inv], 2 * k);
    return true;
  }

  function doubleShift(first: number, last: number) {
    const f = first * n + first, l = last * n + last, k = l - n - 1;
    const scale = windowScale(H, n, 1, first, last, ascale);
    const h = (p: number, diag: number) => (scale * H[p]) / (bscale * T[diag]);
    const ad11 = h(k, k), ad21 = h(k + n, k), ad12 = h(k + 1, l), ad22 = h(l, l), u12 = T[k + 1] / T[l];
    const g = f + n + 1, bd11 = h(f, f), bd21 = h(f + n, f), bd12 = h(f + 1, g), bd22 = h(g, g), bd32 = h(g + n, g);
    const v12 = T[f + 1] / T[g];
    let [, tau, v1, v2] = larfg3(
      (ad11 - bd11) * (ad22 - bd11) - ad12 * ad21 + ad21 * u12 * bd11 + (bd12 - bd11 * v12) * bd21,
      (bd22 - bd11 - bd21 * v12 - (ad11 - bd11) - (ad22 - bd11) + ad21 * u12) * bd21,
      bd32 * bd21,
    );
    for (let j = first; j < last - 1; j++) {
      const p = j * n + j;
      if (j > first) {
        let r: number;
        [r, tau, v1, v2] = larfg3(H[p - 1], H[p + n - 1], H[p + 2 * n - 1]);
        H[p - 1] = r;
        H[p + n - 1] = H[p + 2 * n - 1] = 0;
      }
      reflectRow(H, n, j, tau, v1, v2, j);
      reflectRow(T, n, j, tau, v1, v2, j);
      reflectRow(Q, n, j, tau, v1, v2, 0);
      // Clear column j of T below the diagonal by a reflector from the right: solve for its vector
      // from the lower two rows, with pivoting.
      let w11 = T[p + n + 1], w12 = T[p + n + 2], w21 = T[p + 2 * n + 1], w22 = T[p + 2 * n + 2];
      let u1 = T[p + n], u2 = T[p + 2 * n], scale: number, swap = false;
      const x = Math.max(abs(w11), abs(w12)), y = Math.max(abs(w21), abs(w22));
      if (Math.max(x, y) < SAFMIN) [scale, u1, u2] = [0, 1, 0];
      else {
        if (!(x >= y)) [w11, w21, w12, w22, u1, u2] = [w21, w11, w22, w12, u2, u1];
        if (abs(w12) > abs(w11)) {
          swap = true;
          [w11, w12, w21, w22] = [w12, w11, w22, w21];
        }
        const t = w21 / w11;
        u2 -= t * u1;
        w22 -= t * w12;
        if (abs(w22) < SAFMIN) [scale, u2, u1] = [0, 1, -w12 / w11];
        else {
          scale = 1;
          if (abs(w22) < abs(u2)) scale = abs(w22 / u2);
          if (abs(w11) < abs(u1)) scale = Math.min(scale, abs(w11 / u1));
          u2 = (scale * u2) / w22;
          u1 = (scale * u1 - w12 * u2) / w11;
        }
      }
      if (swap) [u1, u2] = [u2, u1];
      const t1 = sqrt(scale ** 2 + u1 ** 2 + u2 ** 2), vs = -1 / (scale + t1);
      tau = 1 + scale / t1;
      v1 = vs * u1;
      v2 = vs * u2;
      reflectCol(H, n, j, tau, v1, v2, Math.min(j + 3, last) + 1);
      reflectCol(T, n, j, tau, v1, v2, j + 3);
      reflectRow(Z, n, j, tau, v1, v2, 0);
      T[p + n] = T[p + 2 * n] = 0;
    }
    const j = last - 1, o = j * n + j - 1, [c, s, r] = lartg(H[o], H[o + n]);
    H[o] = r;
    H[o + n] = 0;
    rotRow(H, n, j, last, c, s, j, n);
    rotRow(T, n, j, last, c, s, j, n);
    rotRow(Q, n, j, last, c, s, 0, n);
    restore(j, last);
  }

  for (let j = ihi + 1; j < n; j++) store(j);
  const maxit = 30 * (ihi - ilo + 1);
  let last = ihi, iter = 0, eshift = 0;
  for (let step = 0; step < maxit && last >= ilo; step++) {
    pollInterrupt();
    const first = split(last);
    if (first < 0) {
      if (first === INFINITE) {
        const l = last * n + last, [c, s, r] = lartg(H[l], H[l - 1]);
        H[l] = r;
        H[l - 1] = 0;
        rotCol(H, n, last, last - 1, c, s, last);
        rotCol(T, n, last, last - 1, c, s, last);
        rotRow(Z, n, last, last - 1, c, s, 0, n);
      }
      store(last--);
      iter = eshift = 0;
      continue;
    }
    iter++;
    const l = last * n + last, k = l - n - 1;
    if (iter % 10 === 0) {
      // An exceptional shift, LAPACK's at first. That one is the double eigenvalue the ordinary shifts of I + C use,
      // C a cyclic permutation, and each step with it only rotates such a pencil.
      if (iter > 10) eshift = H[l] / T[l] + adhoc(iter) * (abs(H[l - 1] / T[k]) + (last - 1 > first ? abs(H[k - 1] / T[k - n - 1]) : 0));
      else if (maxit * SAFMIN * abs(H[l - 1]) < abs(T[k])) eshift = H[l - 1] / T[k];
      else eshift += 1 / (SAFMIN * maxit);
      singleShift(first, last, 1, eshift);
      continue;
    }
    const [s1, s2, wr, wr2, wi] = lag2(H, k, n, T, k, n, SAFMIN * 100);
    if (wi === 0) {
      const second = abs((wr / s1) * T[l] - H[l]) > abs((wr2 / s2) * T[l] - H[l]);
      singleShift(first, last, second ? s2 : s1, second ? wr2 : wr);
    } else if (first + 1 < last) doubleShift(first, last);
    else if (complexPair(first)) {
      last -= 2;
      iter = eshift = 0;
    }
  }
  if (last >= ilo) return last + 1;
  for (let j = 0; j < ilo; j++) store(j);
  return 0;
}

// ZHGEQZ('S', 'V', 'V')
function complexQZ(pencil: Pencil, ilo: number, ihi: number): number {
  const { n, a: H, b: T, q: Q, z: Z, alpha, beta } = pencil;
  const anorm = windowNorm(H, n, 2, ilo, ihi), bnorm = windowNorm(T, n, 2, ilo, ihi);
  const atol = Math.max(SAFMIN, ULP * anorm), btol = Math.max(SAFMIN, ULP * bnorm);
  const ascale = 1 / Math.max(SAFMIN, anorm), bscale = 1 / Math.max(SAFMIN, bnorm);
  let scale = ascale; // see windowScale
  const row = 2 * n, diag = 2 * (n + 1);

  function store(j: number) {
    normalizeColumn(pencil, j);
    const p = j * diag;
    alpha[2 * j] = H[p];
    alpha[2 * j + 1] = H[p + 1];
    beta[2 * j] = T[p];
    beta[2 * j + 1] = T[p + 1];
  }
  // The rotation that clears m[y] against m[x]: [c, sr, si].
  function clear(m: Vec, x: number, y: number): [number, number, number] {
    const [c, sr, si, rr, ri] = zlartg(m[x], m[x + 1], m[y], m[y + 1]);
    m[x] = rr;
    m[x + 1] = ri;
    m[y] = m[y + 1] = 0;
    return [c, sr, si];
  }

  function split(last: number): number {
    const l = last * diag;
    if (last === ilo) return DONE;
    if (abs1(H, l - 2) <= Math.max(SAFMIN, ULP * (abs1(H, l) + abs1(H, l - diag)))) {
      H[l - 2] = H[l - 1] = 0;
      return DONE;
    }
    if (hypot(T[l], T[l + 1]) <= btol) {
      T[l] = T[l + 1] = 0;
      return INFINITE;
    }
    for (let j = last - 1; ; j--) {
      const p = j * diag;
      let zero = j === ilo;
      if (!zero && abs1(H, p - 2) <= Math.max(SAFMIN, ULP * (abs1(H, p) + abs1(H, p - diag)))) {
        H[p - 2] = H[p - 1] = 0;
        zero = true;
      }
      if (hypot(T[p], T[p + 1]) < btol) {
        T[p] = T[p + 1] = 0;
        let small = !zero && abs1(H, p - 2) * (ascale * abs1(H, p + row)) <= abs1(H, p) * (ascale * atol);
        if (zero || small) {
          for (let k = j; k < last; k++) {
            const o = k * diag, [c, sr, si] = clear(H, o, o + row);
            zrotRow(H, n, k, k + 1, c, sr, si, k + 1, n);
            zrotRow(T, n, k, k + 1, c, sr, si, k + 1, n);
            zrotRow(Q, n, k, k + 1, c, sr, -si, 0, n);
            if (small) {
              H[o - 2] *= c;
              H[o - 1] *= c;
            }
            small = false;
            if (abs1(T, o + diag) >= btol) return k + 1 >= last ? DONE : k + 1;
            T[o + diag] = T[o + diag + 1] = 0;
          }
        } else {
          for (let k = j; k < last; k++) {
            const o = k * diag;
            let [c, sr, si] = clear(T, o + 2, o + diag);
            zrotRow(T, n, k, k + 1, c, sr, si, k + 2, n);
            zrotRow(H, n, k, k + 1, c, sr, si, k - 1, n);
            zrotRow(Q, n, k, k + 1, c, sr, -si, 0, n);
            [c, sr, si] = clear(H, o + row, o + row - 2);
            zrotCol(H, n, k, k - 1, c, sr, si, k + 1);
            zrotCol(T, n, k, k - 1, c, sr, si, k);
            zrotRow(Z, n, k, k - 1, c, sr, si, 0, n);
          }
        }
        return INFINITE;
      }
      if (zero) return j;
    }
  }

  // The eigenvalue of the trailing 2 x 2 block of H T^-1 nearest its last entry.
  function wilkinson(l: number): C {
    const k = l - diag;
    const u12 = cdiv(at(T, l - row, bscale), at(T, l, bscale));
    const ad11 = cdiv(at(H, k, scale), at(T, k, bscale)), ad21 = cdiv(at(H, l - 2, scale), at(T, k, bscale));
    const ad12 = cdiv(at(H, l - row, scale), at(T, l, bscale)), ad22 = cdiv(at(H, l, scale), at(T, l, bscale));
    const shift = csub(ad22, cmul(u12, ad21)), abi12 = csub(ad12, cmul(u12, ad11));
    const t = cmul(csqrt(abi12), csqrt(ad21));
    if (t[0] === 0 && t[1] === 0) return shift;
    const x: C = [0.5 * (ad11[0] - shift[0]), 0.5 * (ad11[1] - shift[1])];
    const big = Math.max(c1norm(t), c1norm(x));
    const xs: C = [x[0] / big, x[1] / big], ts: C = [t[0] / big, t[1] / big];
    const x2 = cmul(xs, xs), t2 = cmul(ts, ts);
    let y = csqrt([x2[0] + t2[0], x2[1] + t2[1]]);
    y = [big * y[0], big * y[1]];
    const m = c1norm(x);
    if (m > 0 && (x[0] / m) * y[0] + (x[1] / m) * y[1] < 0) y = [-y[0], -y[1]];
    return csub(shift, cmul(t, cdiv(t, [x[0] + y[0], x[1] + y[1]])));
  }

  function sweep(first: number, last: number, shift: C) {
    const head = (j: number): C => {
      const p = j * diag;
      return csub(at(H, p, scale), cmul(shift, at(T, p, bscale)));
    };
    let start = last - 1, f = head(start);
    for (; start > first; f = head(--start)) {
      const p = start * diag;
      let x = c1norm(f), y = scale * abs1(H, p + row);
      const r = Math.max(x, y);
      if (r < 1 && r !== 0) {
        x /= r;
        y /= r;
      }
      if (abs1(H, p - 2) * y <= x * atol) break;
    }
    const o = start * diag + row;
    let [c, sr, si] = zlartg(f[0], f[1], scale * H[o], scale * H[o + 1]);
    for (let j = start; j < last; j++) {
      const p = j * diag;
      if (j > start) [c, sr, si] = clear(H, p - 2, p + row - 2);
      zrotRow(H, n, j, j + 1, c, sr, si, j, n);
      zrotRow(T, n, j, j + 1, c, sr, si, j, n);
      zrotRow(Q, n, j, j + 1, c, sr, -si, 0, n);
      [c, sr, si] = clear(T, p + diag, p + row);
      zrotCol(H, n, j + 1, j, c, sr, si, Math.min(j + 2, last) + 1);
      zrotCol(T, n, j + 1, j, c, sr, si, j + 1);
      zrotRow(Z, n, j + 1, j, c, sr, si, 0, n);
    }
  }

  for (let j = ihi + 1; j < n; j++) store(j);
  const maxit = 30 * (ihi - ilo + 1);
  let last = ihi, iter = 0, eshift: C = [0, 0];
  for (let step = 0; step < maxit && last >= ilo; step++) {
    pollInterrupt();
    const first = split(last);
    if (first < 0) {
      if (first === INFINITE) {
        const l = last * diag, [c, sr, si] = clear(H, l, l - 2);
        zrotCol(H, n, last, last - 1, c, sr, si, last);
        zrotCol(T, n, last, last - 1, c, sr, si, last);
        zrotRow(Z, n, last, last - 1, c, sr, si, 0, n);
      }
      store(last--);
      iter = 0;
      eshift = [0, 0];
      continue;
    }
    iter++;
    const now = windowScale(H, n, 2, first, last, ascale);
    if (now !== scale) eshift = [0, 0]; // (a sum in the old units)
    scale = now;
    const l = last * diag;
    if (iter % 10 === 0) {
      // (ZHGEQZ's. Its sum changes from one to the next, and I + C converges.)
      const e =
        iter % 20 === 0 && bscale * abs1(T, l) > SAFMIN
          ? cdiv(at(H, l, scale), at(T, l, bscale))
          : cdiv(at(H, l - 2, scale), at(T, l - diag, bscale));
      eshift = [eshift[0] + e[0], eshift[1] + e[1]];
      sweep(first, last, eshift);
    } else sweep(first, last, wilkinson(l));
  }
  if (last >= ilo) return last + 1;
  for (let j = 0; j < ilo; j++) store(j);
  return 0;
}

// The factor by which GGES first multiplies a matrix of largest entry size:
// to the nearer end of [sqrt(safmin)/ulp, its inverse]. Applied as LASCL
// applies it, dividing by a and multiplying by b apart.
function safeRange(m: Vec): [number, number] {
  const small = sqrt(SAFMIN) / ULP, size = largest(m);
  return size > 0 && size < small ? [size, small] : size > 1 / small ? [size, 1 / small] : [1, 1];
}
// m * to / from, in steps that can't overflow or underflow before the result does.
function rescale(m: Vec, from: number, to: number) {
  if (from === to) return;
  // (an infinite entry: LASCL's 0 and Inf factors, which leave NaN)
  if (from === Infinity || to === Infinity) {
    for (let i = 0; i < m.length; i++) m[i] *= to / from;
    return;
  }
  const steps: number[] = [];
  while (true) {
    const down = from * SAFMIN, up = to / HUGE;
    if (abs(down) > abs(to) && to !== 0) {
      steps.push(SAFMIN);
      from = down;
    } else if (abs(up) > abs(from)) {
      steps.push(HUGE);
      to = up;
    } else {
      steps.push(to / from);
      break;
    }
  }
  for (const f of steps) for (let i = 0; i < m.length; i++) m[i] *= f;
}

// GGES without sorting. a and b are overwritten by the Schur form. info
// counts the leading eigenvalues that didn't converge: their alpha and beta
// are NaN, and the factors still reproduce the pencil.
export function generalizedSchur(a: Vec, b: Vec, n: number, d: number): Pencil & { info: number } {
  const m: Pencil = {
    n, d, a, b, q: identity(n, d), z: identity(n, d),
    alpha: new Float64Array(2 * n).fill(NaN), beta: new Float64Array(d * n).fill(NaN),
  };
  const [asize, ato] = safeRange(a), [bsize, bto] = safeRange(b);
  const scale = () => {
    rescale(a, asize, ato);
    rescale(b, bsize, bto);
  };
  const infinite = asize === Infinity || bsize === Infinity;
  if (infinite) scale();
  const left = new Int32Array(n), right = new Int32Array(n);
  const [ilo, ihi] = balance(m, left, right);
  // The eigenvalues isolated so are entries of A and B. GGES's scaling, which it does first of all, would round them, to
  // zero in the worst case; only the other rows and columns need it. A window of order one is finished too.
  const alone: number[] = [];
  if (!infinite) {
    if (ilo === ihi) realRow(m, ilo);
    for (let j = 0; j < n; j++) if (ilo === ihi || j < ilo || j > ihi) alone.push(j);
  }
  for (const j of alone) normalizeColumn(m, j);
  const entries = alone.map((j) => [a, b].map((x) => x.slice(d * j * (n + 1), d * (j * (n + 1) + 1))));
  const scaled = !infinite && ilo < ihi;
  if (scaled) scale();
  triangularize(m, ilo, ihi);
  hessenbergTriangular(m, ilo, ihi);
  const info = (d === 1 ? realQZ : complexQZ)(m, ilo, ihi);
  // GGBAK: rows of Q and Z, so columns here
  for (const [v, scale] of [[m.q, left], [m.z, right]] as const) {
    for (let i = ilo - 1; i >= 0; i--) swapCols(v, n, d, i, scale[i], n);
    for (let i = ihi + 1; i < n; i++) swapCols(v, n, d, i, scale[i], n);
  }
  if (scaled || infinite) {
    rescale(a, ato, asize);
    rescale(b, bto, bsize);
    rescale(m.alpha, ato, asize);
    rescale(m.beta, bto, bsize);
  }
  alone.forEach((j, i) => {
    const [x, y] = entries[i];
    a.set(x, d * j * (n + 1));
    b.set(y, d * j * (n + 1));
    if (m.beta[d * j] !== m.beta[d * j]) return; // (not reached, as info says)
    m.alpha.set(x, 2 * j);
    m.beta.set(y, d * j);
  });
  // (the zeros below the diagonal blocks, where a scale factor was infinite)
  if (!info)
    for (let i = 1; i < n; i++) {
      a.fill(0, d * i * n, d * (i * n + i - (d === 1 ? 1 : 0)));
      b.fill(0, d * i * n, d * (i * n + i));
    }
  return { ...m, info };
}

// ---------------------------------------------------------------- reordering

// Small row-major matrices for the block exchange.
type Small = { m: number; n: number; v: Vec };
const small = (m: number, n: number, f: (i: number, j: number) => number): Small => {
  const v = new Float64Array(m * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) v[i * n + j] = f(i, j);
  return { m, n, v };
};
const transpose = (x: Small) => small(x.n, x.m, (i, j) => x.v[j * x.n + i]);
const times = (x: Small, y: Small) =>
  small(x.m, y.n, (i, j) => {
    let s = 0;
    for (let k = 0; k < x.n; k++) s += x.v[i * x.n + k] * y.v[k * y.n + j];
    return s;
  });

// The square orthogonal factor of a tall matrix and R (GEQR2, ORG2R).
function smallQR(x: Small): [Small, Small] {
  const { m, n } = x, r = small(m, n, (i, j) => x.v[i * n + j]), q = small(m, m, (i, j) => +(i === j));
  for (let k = 0; k < Math.min(m - 1, n); k++) {
    let tail: number[] = [], alpha = r.v[k * n + k];
    for (let i = k + 1; i < m; i++) tail.push(r.v[i * n + k]);
    const big = largest(tail), f = lifted(Math.max(abs(alpha), big));
    if (big === 0) continue;
    alpha *= f;
    tail = tail.map((t) => t * f);
    const u = fro(tail);
    const beta = -sign(lapy2(alpha, u), alpha), tau = (beta - alpha) / beta;
    const v = [1, ...tail.map((t) => t / (alpha - beta))];
    for (let j = k; j < n; j++) {
      let w = 0;
      v.forEach((t, i) => (w += t * r.v[(k + i) * n + j]));
      v.forEach((t, i) => (r.v[(k + i) * n + j] -= tau * t * w));
    }
    for (let i = k + 1; i < m; i++) r.v[i * n + k] = 0;
    for (let i = 0; i < m; i++) {
      let w = 0;
      v.forEach((t, j) => (w += t * q.v[i * m + k + j]));
      v.forEach((t, j) => (q.v[i * m + k + j] -= tau * t * w));
    }
  }
  return [q, r];
}
// A wide matrix as R Q with Q square: smallQR of the matrix turned about its antidiagonal.
function smallRQ(x: Small): [Small, Small] {
  const flip = (y: Small) => small(y.n, y.m, (i, j) => y.v[(y.m - 1 - j) * y.n + y.n - 1 - i]);
  const [q, r] = smallQR(flip(x));
  return [flip(r), flip(q)];
}

// GETC2 and GESC2: a small system by complete pivoting, the right side scaled
// against overflow. Null when a pivot is negligible.
function solveSmall(a: Small, x: Vec): number | null {
  const { n, v } = a, order = Array.from({ length: n }, (_, i) => i);
  let least = 0;
  for (let k = 0; k < n; k++) {
    let big = 0, r = k, c = k;
    for (let i = k; i < n; i++)
      for (let j = k; j < n; j++)
        if (abs(v[i * n + j]) >= big) [big, r, c] = [abs(v[i * n + j]), i, j];
    if (k === 0) least = Math.max(ULP * big, SMLNUM);
    if (!(big >= least)) return null;
    if (r !== k) {
      for (let j = 0; j < n; j++) [v[k * n + j], v[r * n + j]] = [v[r * n + j], v[k * n + j]];
      [x[k], x[r]] = [x[r], x[k]];
    }
    if (c !== k) {
      for (let i = 0; i < n; i++) [v[i * n + k], v[i * n + c]] = [v[i * n + c], v[i * n + k]];
      [order[k], order[c]] = [order[c], order[k]];
    }
    for (let i = k + 1; i < n; i++) {
      const f = v[i * n + k] / v[k * n + k];
      for (let j = k + 1; j < n; j++) v[i * n + j] -= f * v[k * n + j];
      x[i] -= f * x[k];
    }
  }
  let scale = 1;
  const big = largest(x);
  if (2 * SMLNUM * big > abs(v[n * n - 1])) {
    scale = 0.5 / big;
    for (let i = 0; i < n; i++) x[i] *= scale;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) x[i] -= x[j] * v[i * n + j];
    x[i] /= v[i * n + i];
  }
  const y = x.slice();
  order.forEach((j, i) => (x[j] = y[i]));
  return scale;
}

// LAGV2: standardize the 2 x 2 diagonal block at p of the pencil in place.
// Returns the left and right rotations [csl, snl, csr, snr].
function lagv2(a: Vec, b: Vec, p: number, n: number): [number, number, number, number] {
  const A = Float64Array.of(a[p], a[p + 1], a[p + n], a[p + n + 1]);
  const B = Float64Array.of(b[p], b[p + 1], b[p + n], b[p + n + 1]);
  const anorm = Math.max(abs(A[0]) + abs(A[2]), abs(A[1]) + abs(A[3]), SAFMIN);
  const bnorm = Math.max(abs(B[0]), abs(B[1]) + abs(B[3]), SAFMIN);
  for (let i = 0; i < 4; i++) {
    A[i] *= 1 / anorm;
    B[i] *= 1 / bnorm;
  }
  let cl = 1, sl = 0, cr = 1, sr = 0;
  const left = () => {
    rotRow(A, 2, 0, 1, cl, sl, 0, 2);
    rotRow(B, 2, 0, 1, cl, sl, 0, 2);
  };
  const right = () => {
    rotCol(A, 2, 0, 1, cr, sr, 2);
    rotCol(B, 2, 0, 1, cr, sr, 2);
  };
  if (abs(A[2]) <= ULP) A[2] = B[2] = 0;
  else if (abs(B[0]) <= ULP) {
    [cl, sl] = lartg(A[0], A[2]);
    left();
    A[2] = B[0] = B[2] = 0;
  } else if (abs(B[3]) <= ULP) {
    [cr, sr] = lartg(A[3], A[2]);
    sr = -sr;
    right();
    A[2] = B[2] = B[3] = 0;
  } else {
    const [s1, , w, , wi] = lag2(A, 0, 2, B, 0, 2, SAFMIN);
    if (wi === 0) {
      const h1 = s1 * A[0] - w * B[0], h2 = s1 * A[1] - w * B[1], h3 = s1 * A[3] - w * B[3];
      [cr, sr] = lapy2(h1, h2) > lapy2(s1 * A[2], h3) ? lartg(h2, h1) : lartg(h3, s1 * A[2]);
      sr = -sr;
      right();
      const x = Math.max(abs(A[0]) + abs(A[1]), abs(A[2]) + abs(A[3]));
      const y = Math.max(abs(B[0]) + abs(B[1]), abs(B[2]) + abs(B[3]));
      [cl, sl] = s1 * x >= abs(w) * y ? lartg(B[0], B[2]) : lartg(A[0], A[2]);
      left();
      A[2] = B[2] = 0;
    } else {
      [, , sr, cr, sl, cl] = lasv2(B[0], B[1], B[3]);
      left();
      right();
      B[2] = B[1] = 0;
    }
  }
  for (let i = 0; i < 4; i++) {
    a[p + (i >> 1) * n + (i & 1)] = anorm * A[i];
    b[p + (i >> 1) * n + (i & 1)] = bnorm * B[i];
  }
  return [cl, sl, cr, sr];
}

// The exchanges multiply entries of A by entries of B, which LAPACK leaves to
// overflow or underflow. Here a power of two first brings each block near one.
function normalize(x: Vec): number {
  const size = largest(x);
  const e = size > 0 && size < Infinity ? -Math.floor(Math.log2(size)) : 0;
  shift(x, e);
  return e;
}
function shift(x: Vec, e: number) {
  // in two steps, as 2 ** e alone can overflow
  const f = 2 ** Math.trunc(e / 2), g = 2 ** (e - Math.trunc(e / 2));
  for (let i = 0; i < x.length; i++) x[i] = x[i] * f * g;
}

// The exchange of two eigenvalues x[0] / y[0] and x[2] / y[2] of [x0 x1; 0 x2] - w [y0 y1; 0 y2], for the case that one
// of them has entries so small beside the block's largest that the products below, and the rotations with them, would
// vanish and leave the two where they are. A power of two for x0 and y0, and one for x2 and y2, changes neither
// eigenvalue. Returns [f, g] whose rotation orders the columns, then the pair whose rotation orders the rows; null when
// nothing is that small. x and y are entries of A and B, with ex and ey the exponents that normalize their blocks.
function faintExchange(x: Vec[], ex: number, y: Vec[], ey: number): [Vec, Vec, Vec, Vec] | null {
  const exponent = (v: Vec, by: number) => (largest(v) > 0 ? Math.floor(Math.log2(largest(v))) + by : -Infinity);
  const up = [0, 2].map((i) => -Math.max(exponent(x[i], ex), exponent(y[i], ey)));
  if (!(Math.max(...up) > 400 && Math.max(...up) < Infinity)) return null;
  const by = (v: Vec, e: number) => {
    const w = v.slice();
    shift(w, e);
    return w;
  };
  // p q - r s
  const cross = (p: Vec, q: Vec, r: Vec, s: Vec) =>
    p.length === 1 ? Float64Array.of(p[0] * q[0] - r[0] * s[0]) : Float64Array.from(csub(cmul(at(p, 0), at(q, 0)), cmul(at(r, 0), at(s, 0))));
  const x0 = by(x[0], ex + up[0]), y0 = by(y[0], ey + up[0]), x2 = by(x[2], ex + up[1]), y2 = by(y[2], ey + up[1]);
  const x1 = by(x[1], ex), y1 = by(y[1], ey);
  const f = cross(x2, y0, y2, x0), g = cross(x2, y1, y2, x1), h = cross(y1, x0, x1, y0);
  // f carries both factors, g only the second and h the first
  const rows = largest(h) ? by(f, -up[1]) : f.slice();
  for (let i = 0; i < rows.length; i++) rows[i] = -rows[i];
  return [largest(g) ? by(f, -up[0]) : f, g, h, rows];
}

// DTGEX2: exchange the adjacent diagonal blocks of order n1 and n2 at j. False,
// with nothing changed, when the result would be too far from Schur form.
function swapReal({ n, a, b, q, z }: Pencil, j: number, n1: number, n2: number): boolean {
  const m = n1 + n2, p = j * n + j;
  const block = (x: Vec) => small(m, m, (i, k) => x[p + i * n + k]);
  const s0 = block(a), t0 = block(b), es = normalize(s0.v), et = normalize(t0.v);
  const ta = 20 * ULP * fro(s0.v), tb = 20 * ULP * fro(t0.v);
  if (m === 2) {
    const s = s0.v, t = t0.v;
    const f = s[3] * t[0] - t[3] * s[0], g = s[3] * t[1] - t[3] * s[1];
    const byA = abs(s[3]) * abs(t[0]) >= abs(s[0]) * abs(t[3]);
    const entry = (w: Vec) => [0, 1, n + 1].map((o) => w.slice(p + o, p + o + 1));
    const faint = faintExchange(entry(a), es, entry(b), et);
    let cr = 1, sr = 0;
    const turned = (w: Vec) => {
      const v = w.slice();
      rotCol(v, 2, 0, 1, cr, sr, 2);
      return v;
    };
    // The rotation from the left that clears first's lower entry, if it clears the other's too.
    const attempt = (first: Vec, rows?: Vec[]): [number, number] | null => {
      const v = turned(first), [cl, sl] = rows ? lartg(rows[0][0], rows[1][0]) : lartg(v[0], v[2]);
      for (const [w0, tol] of [[s, ta], [t, tb]] as const) {
        const w = turned(w0);
        rotRow(w, 2, 0, 1, cl, sl, 0, 2);
        if (!(abs(w[2]) <= tol)) return null;
        rotRow(w, 2, 0, 1, cl, -sl, 0, 2);
        rotCol(w, 2, 0, 1, cr, -sr, 2);
        if (!(distance(w, w0) <= tol)) return null;
      }
      return [cl, sl];
    };
    // (LAPACK tries only the first matrix, and so refuses where that one's column is zero, as for A = 0)
    const right = (f: number, g: number) => {
      const [y, x] = lartg(f, g);
      [cr, sr] = [x, -y];
    };
    let left: [number, number] | null = null;
    if (faint) {
      right(faint[0][0], faint[1][0]);
      left = attempt(s, faint.slice(2));
    }
    if (!left) {
      right(f, g);
      left = attempt(byA ? s : t) ?? attempt(byA ? t : s);
    }
    if (!left) return false;
    const [cl, sl] = left;
    for (const w of [a, b]) {
      rotCol(w, n, j, j + 1, cr, sr, j + 2);
      rotRow(w, n, j, j + 1, cl, sl, j, n);
      w[p + n] = 0;
    }
    rotRow(z, n, j, j + 1, cr, sr, 0, n);
    rotRow(q, n, j, j + 1, cl, sl, 0, n);
    return true;
  }
  // Solve S11 R - L S22 = scale S12, T11 R - L T22 = scale T12 (TGSY2).
  const k = n1 * n2, system = small(2 * k, 2 * k, () => 0), x = new Float64Array(2 * k);
  [s0.v, t0.v].forEach((w, e) => {
    for (let c = 0; c < n2; c++)
      for (let r = 0; r < n1; r++) {
        const eq = e * k + c * n1 + r;
        x[eq] = w[r * m + n1 + c];
        for (let i = 0; i < n1; i++) system.v[eq * 2 * k + c * n1 + i] = w[r * m + i];
        for (let i = 0; i < n2; i++) system.v[eq * 2 * k + k + i * n1 + r] = -w[(n1 + i) * m + n1 + c];
      }
  });
  const scale = solveSmall(system, x);
  if (scale === null) return false;
  let [li] = smallQR(small(m, n2, (r, c) => (r < n1 ? -x[k + c * n1 + r] : r - n1 === c ? scale : 0)));
  let [, ir] = smallRQ(small(n1, m, (r, c) => (c < n1 ? (r === c ? scale : 0) : x[(c - n1) * n1 + r])));
  const s1 = times(times(transpose(li), s0), transpose(ir)), t1 = times(times(transpose(li), t0), transpose(ir));
  // Triangularize T by RQ or by QR, whichever leaves the smaller block below the diagonal of S.
  const [tr, qr] = smallRQ(t1), [ql, tl] = smallQR(t1);
  const sr = times(s1, transpose(qr)), sl = times(transpose(ql), s1);
  const low = (w: Small) => fro(small(n1, n2, (r, c) => w.v[(n2 + r) * m + c]).v);
  const br = low(sr), bl = low(sl);
  let s: Small, t: Small;
  if (bl <= br && bl <= ta) {
    [s, t] = [sl, tl];
    li = times(li, ql);
  } else if (br < ta) {
    [s, t] = [sr, tr];
    ir = times(qr, ir);
  } else return false;
  if (!(distance(s0.v, times(times(li, s), ir).v) <= ta && distance(t0.v, times(times(li, t), ir).v) <= tb)) return false;
  for (let r = n2; r < m; r++) s.v.fill(0, r * m, r * m + n2);
  // Standardize the two new diagonal blocks.
  const w = small(m, m, (r, c) => +(r === c)), v = small(m, m, (r, c) => +(r === c));
  for (const [o, size] of [[0, n2], [n2, n1]]) {
    if (size < 2) continue;
    const e = o * (m + 1), [cl, sl, cr, sr] = lagv2(s.v, t.v, e, m);
    w.v[e] = w.v[e + m + 1] = cl;
    w.v[e + m] = sl;
    w.v[e + 1] = -sl;
    v.v[e] = v.v[e + m + 1] = cr;
    v.v[e + m] = sr;
    v.v[e + 1] = -sr;
  }
  const upper = (y: Small, e: number) => {
    // the off-diagonal block, W1^T Y V2
    const g = times(times(transpose(w), small(m, m, (r, c) => (r < n2 && c >= n2 ? y.v[r * m + c] : 0))), v);
    const z = small(m, m, (r, c) => (r < n2 && c >= n2 ? g.v[r * m + c] : y.v[r * m + c]));
    shift(z.v, -e);
    return z;
  };
  li = times(li, w);
  ir = times(transpose(ir), v);
  // rows j.. of y become g^T times them, from column j0
  const tmp = new Float64Array(m);
  const rows = (y: Vec, g: Small, j0: number) => {
    for (let c = j0; c < n; c++) {
      for (let i = 0; i < m; i++) {
        tmp[i] = 0;
        for (let h = 0; h < m; h++) tmp[i] += g.v[h * m + i] * y[(j + h) * n + c];
      }
      for (let i = 0; i < m; i++) y[(j + i) * n + c] = tmp[i];
    }
  };
  for (const [Y, { v: Y1 }] of [[a, upper(s, es)], [b, upper(t, et)]] as const) {
    rows(Y, li, j + m);
    for (let r = 0; r < j; r++) {
      for (let i = 0; i < m; i++) {
        tmp[i] = 0;
        for (let h = 0; h < m; h++) tmp[i] += Y[r * n + j + h] * ir.v[h * m + i];
      }
      Y.set(tmp, r * n + j);
    }
    for (let r = 0; r < m; r++) Y.set(Y1.subarray(r * m, (r + 1) * m), p + r * n);
  }
  rows(q, li, 0);
  rows(z, ir, 0);
  return true;
}

// ZTGEX2: exchange the eigenvalues at j and j+1.
function swapComplex({ n, a, b, q, z }: Pencil, j: number): boolean {
  const p = 2 * (j * n + j);
  const block = (x: Vec) => Float64Array.of(...x.subarray(p, p + 4), ...x.subarray(p + 2 * n, p + 2 * n + 4));
  const s = block(a), t = block(b);
  const entry = (w: Vec) => [0, 2, 2 * n + 2].map((o) => w.slice(p + o, p + o + 2));
  const faint = faintExchange(entry(a), normalize(s), entry(b), normalize(t));
  const ta = 20 * ULP * fro(s), tb = 20 * ULP * fro(t);
  const f = csub(cmul(at(s, 6), at(t, 0)), cmul(at(t, 6), at(s, 0)));
  const g = csub(cmul(at(s, 6), at(t, 2)), cmul(at(t, 6), at(s, 2)));
  const byA = cmod(at(s, 6)) * cmod(at(t, 0)) >= cmod(at(s, 0)) * cmod(at(t, 6));
  const pair = (u: ArrayLike<number>, v: ArrayLike<number>) => zlartg(u[0], u[1], v[0], v[1]);
  let cz = 1, zr = 0, zi = 0;
  const right = (f: ArrayLike<number>, g: ArrayLike<number>) => {
    const [c, x, y] = pair(g, f);
    [cz, zr, zi] = [c, -x, y]; // conj(-s)
  };
  const turned = (w: Vec) => {
    const v = w.slice();
    zrotCol(v, 2, 0, 1, cz, zr, zi, 2);
    return v;
  };
  const attempt = (first: Vec, rows?: Vec[]): [number, number, number] | null => {
    const v = turned(first), [cq, qr, qi] = rows ? pair(rows[0], rows[1]) : pair(v, v.subarray(4));
    for (const [w0, tol] of [[s, ta], [t, tb]] as const) {
      const w = turned(w0);
      zrotRow(w, 2, 0, 1, cq, qr, qi, 0, 2);
      if (!(hypot(w[4], w[5]) <= tol)) return null;
      zrotCol(w, 2, 0, 1, cz, -zr, -zi, 2);
      zrotRow(w, 2, 0, 1, cq, -qr, -qi, 0, 2);
      if (!(distance(w, w0) <= tol)) return null;
    }
    return [cq, qr, qi];
  };
  let left: [number, number, number] | null = null;
  if (faint) {
    right(faint[0], faint[1]);
    left = attempt(s, faint.slice(2));
  }
  if (!left) {
    right(f, g);
    left = attempt(byA ? s : t) ?? attempt(byA ? t : s);
  }
  if (!left) return false;
  const [cq, qr, qi] = left;
  for (const m of [a, b]) {
    zrotCol(m, n, j, j + 1, cz, zr, zi, j + 2);
    zrotRow(m, n, j, j + 1, cq, qr, qi, j, n);
    m[p + 2 * n] = m[p + 2 * n + 1] = 0;
  }
  zrotRow(z, n, j, j + 1, cz, zr, zi, 0, n);
  zrotRow(q, n, j, j + 1, cq, qr, -qi, 0, n);
  return true;
}

// DTGEXC, upwards only: the block at from moves to row to. A 2 x 2 block may
// split into two real eigenvalues on the way, which then move one by one.
function moveReal(m: Pencil, from: number, to: number): boolean {
  const { n, a } = m, joined = (i: number) => i > 0 && i < n && a[i * n + i - 1] !== 0;
  let size = joined(from + 1) ? 2 : 1, here = from;
  while (here > to) {
    const above = joined(here - 1) ? 2 : 1;
    if (size < 3) {
      if (!swapReal(m, here - above, above, size)) return false;
      here -= above;
      if (size === 2 && !joined(here + 1)) size = 3;
      continue;
    }
    if (!swapReal(m, here - above, above, 1)) return false;
    if (above === 1) {
      if (!swapReal(m, here, 1, 1)) return false;
      here--;
    } else if (joined(here)) {
      if (!swapReal(m, here - 1, 2, 1)) return false;
      here -= 2;
    } else {
      if (!swapReal(m, here, 1, 1) || !swapReal(m, here - 1, 1, 1)) return false;
      here -= 2;
    }
  }
  return true;
}

// The exponent by which a matrix with only tiny entries was scaled up, or 0.
function lift(x: Vec): number {
  const size = largest(x);
  return size > 0 && size < 2 ** -900 ? normalize(x) : 0;
}

// The eigenvalues of the pencil's 2 x 2 block at p as [re alpha, im alpha, the same of its conjugate, beta, beta].
function pairValues(a: Vec, b: Vec, p: number, n: number): number[] {
  const b0 = abs(b[p]), b1 = abs(b[p + n + 1]);
  const huge = Math.max(abs(a[p]), abs(a[p + 1]), abs(a[p + n]), abs(a[p + n + 1]), b0, b1) > 2 ** 1000;
  if (!(huge || (Math.min(b0, b1) > 0 && Math.min(b0, b1) < Math.max(SAFMIN, 2 ** -511 * Math.max(b0, b1))))) {
    const [s1, s2, w1, w2, wi] = lag2(a, p, n, b, p, n, SAFMIN);
    return [w1, wi, w2, -wi, s1, s2];
  }
  // LAG2 would raise so small an entry of B, and its sums overflow for so large a one. The block of B is diagonal, so
  // scaling the rows brings it near one, and a diagonal similarity then makes the off-diagonal entries of A alike:
  // neither changes the eigenvalues. Each entry is x * 2 ** k with x near one; the common factor 2 ** e of what becomes of A is put back into the eigenvalues.
  const parts = [a[p], a[p + 1], a[p + n], a[p + n + 1], b[p], b[p + n + 1]].map((v) => {
    const x = Float64Array.of(v), k = -normalize(x);
    return { x: x[0], k };
  });
  const [y0, y1] = parts.slice(4), off = parts[1].k + parts[2].k - y0.k - y1.k, half = Math.floor(off / 2);
  const ks = [parts[0].k - y0.k, half, off - half, parts[3].k - y1.k];
  const e = Math.max(...ks.filter((_, i) => parts[i].x !== 0));
  const A = new Float64Array(4), B = Float64Array.of(y0.x, 0, 0, y1.x);
  ks.forEach((k, i) => {
    const x = Float64Array.of(parts[i].x);
    shift(x, Math.max(k - e, -2000));
    A[i] = x[0];
  });
  const [s, , w, , wi] = lag2(A, 0, 2, B, 0, 2, SAFMIN);
  // alpha / beta = w / s * 2 ** e, the factor shared out so that neither overflows
  const top = (v: number) => (v > 0 ? 1023 - Math.floor(Math.log2(v)) : Infinity);
  const up = Math.min(Math.trunc(e / 2), top(Math.max(abs(w), abs(wi))), e + top(abs(s))), alpha = Float64Array.of(w, wi), beta = Float64Array.of(s);
  shift(alpha, up);
  shift(beta, up - e);
  return [alpha[0], alpha[1], alpha[0], -alpha[1], beta[0], beta[0]];
}

// TGSEN with IJOB = 0: the selected eigenvalues to the top left, alpha and
// beta anew, B's diagonal made nonnegative by rows. False when an exchange was refused.
export function reorderSchur(m: Pencil, select: ArrayLike<number>): boolean {
  const { n, d, a, b, q, alpha, beta } = m;
  const pair = (k: number) => d === 1 && k + 1 < n && a[(k + 1) * n + k] !== 0;
  let ok = true, done = 0, count = 0, blocks = true;
  for (let k = 0; k < n; k++) {
    count += +!!select[k];
    if (pair(k) && pair(k + 1)) blocks = false;
  }
  if (count && count < n) {
    // Subnormal entries would lose digits to every rotation: bring a tiny matrix up, by an exact factor.
    const ea = lift(a), eb = lift(b);
    ok = blocks;
    for (let k = 0; k < n && ok; k++) {
      pollInterrupt();
      const two = pair(k);
      if (select[k] || (two && select[k + 1])) {
        if (d === 1) ok = moveReal(m, k, done);
        else for (let j = k - 1; j >= done && ok; j--) ok = swapComplex(m, j);
        done += two ? 2 : 1;
      }
      if (two) k++;
    }
    if (ea) shift(a, -ea);
    if (eb) shift(b, -eb);
  }
  for (let k = 0; k < n; k++) {
    const p = d * (k * n + k);
    if (d === 1) {
      // (in a 2 x 2 block LAPACK leaves the signs that the exchange gave B's diagonal)
      const back = k > 0 && pair(k - 1);
      if (pair(k)) [alpha[2 * k], alpha[2 * k + 1], alpha[2 * k + 2], alpha[2 * k + 3], beta[k], beta[k + 1]] = pairValues(a, b, p, n);
      if (b[p] < 0 || (Object.is(b[p], -0) && !back && !pair(k)))
        for (let i = 0; i < n; i++) for (const x of [a, b, q]) x[k * n + i] = -x[k * n + i];
      if (back || pair(k)) continue;
      alpha[2 * k] = a[p];
      alpha[2 * k + 1] = 0;
      beta[k] = b[p];
    } else {
      const phase = polar(b, p);
      if (phase) {
        const [r, x, y] = phase;
        b[p] = r;
        b[p + 1] = 0;
        zscale(b, p + 2, 2, n - k - 1, x, -y);
        zscale(a, p, 2, n - k, x, -y);
        zscale(q, 2 * k * n, 2, n, x, y);
      }
      alpha.set(a.subarray(p, p + 2), 2 * k);
      beta.set(b.subarray(p, p + 2), 2 * k);
    }
  }
  return ok;
}
