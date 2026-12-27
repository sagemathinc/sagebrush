// The general real eigenproblem as LAPACK's dgeev computes it, so that the eigenvalues come in the order NumPy gives
// them: Hessenberg reduction (dgehd2, dorghr), the QR algorithm (dhseqr: dlahqr, and past 75 rows the small-bulge
// multishift dlaqr0 with aggressive early deflation, dlaqr1-5, dtrexc, dlaexc, dlasy2, dlanv2) and the eigenvectors of
// the Schur form (dtrevc3, dlaln2, dladiv). Ported from the reference LAPACK Fortran (modified BSD, see NOTICE.md).
// This is the code of kernels/geev, whose comments say what each function does, operation for operation: it
// runs where WebAssembly doesn't and for the smallest matrices, and the results are the same bits.
//
// Matrices are by columns and indices start at 1, as in LAPACK: a(i, j) is a[ao + i + j * ld], ao = its offset - 1 - ld.

import { pollInterrupt } from "./ops";

type F = Float64Array;

const SAFMIN = 2 ** -1022, ULP = 2 ** -52;
const NMIN = 75, NTINY = 15, NIBBLE = 14, BACK = 64, NL = 49;

const { abs, sqrt } = Math;
const mx = (a: number, b: number) => (a > b ? a : b);
const mn = (a: number, b: number) => (a < b ? a : b);
const sign = (a: number, b: number) => (b < 0 || (b === 0 && 1 / b < 0) ? -abs(a) : abs(a));
const half = (n: number) => Math.trunc(n / 2);

function lapy2(x: number, y: number): number {
  x = abs(x);
  y = abs(y);
  const w = mx(x, y), z = mn(x, y);
  if (z === 0 || !Number.isFinite(w)) return w;
  const q = z / w;
  return w * sqrt(1 + q * q);
}

// [c, s]
function lartg(f: number, g: number): [number, number] {
  const safmax = 1 / SAFMIN, rtmin = sqrt(SAFMIN), rtmax = sqrt(safmax / 2);
  const f1 = abs(f), g1 = abs(g);
  if (g === 0) return [1, 0];
  if (f === 0) return [0, sign(1, g)];
  if (f1 > rtmin && f1 < rtmax && g1 > rtmin && g1 < rtmax) {
    const d = sqrt(f * f + g * g);
    return [f1 / d, g / sign(d, f)];
  }
  const u = mn(safmax, mx(SAFMIN, mx(f1, g1))), fs = f / u, gs = g / u;
  const d = sqrt(fs * fs + gs * gs);
  return [abs(fs) / d, gs / sign(d, f)];
}

// Positive numbers m 2^e of 64 bits, the x87 registers' format; p 2^e rounded to it, to nearest even
type Ext = [bigint, number] | null;
function ext(p: bigint, e: number): Ext {
  const s = p.toString(2).length - 64;
  if (s <= 0) return [p << BigInt(-s), e + s];
  const m = roundShift(p, s);
  return m >> 64n ? [m >> 1n, e + s + 1] : [m, e + s];
}
// p / 2^s, to nearest even
function roundShift(p: bigint, s: number): bigint {
  const b = BigInt(s), m = p >> b, rest = p - (m << b), mid = 1n << (b - 1n);
  return rest > mid || (rest === mid && m & 1n) ? m + 1n : m;
}
function extAdd(a: Ext, b: Ext): Ext {
  if (!a) return b;
  if (!b) return a;
  if (a[1] < b[1]) [a, b] = [b, a];
  // (past 130 places the smaller is below the rounding, and a bit stands for it)
  const d = a[1] - b[1];
  return d > 130 ? ext((a[0] << 130n) + 1n, a[1] - 130) : ext((a[0] << BigInt(d)) + b[0], b[1]);
}
const bits = new DataView(new ArrayBuffer(8));
function extSquare(x: number): Ext {
  bits.setFloat64(0, x);
  const b = bits.getBigUint64(0), t = Number((b >> 52n) & 2047n), f = b & 0xfffffffffffffn, m = t ? f | (1n << 52n) : f;
  return m ? ext(m * m, 2 * (Math.max(t, 1) - 1075)) : null;
}
// The square root, rounded to 64 bits and that to a double
function extSqrt([m, e]: [bigint, number]): number {
  const s = 63 + (Math.abs(e - 63) % 2), n = m << BigInt(s);
  let q = BigInt(Math.floor(sqrt(Number(n)))), last = -1n;
  while (q !== last && q !== last + 1n) {
    last = q;
    q = (q + n / q) >> 1n;
  }
  while (q * q > n) q--;
  while ((q + 1n) * (q + 1n) <= n) q++;
  const r = ext(n - q * q > q ? q + 1n : q, (e - s) / 2)!;
  const sh = Math.max(11, -1074 - r[1]);
  if (sh > 64) return 0;
  const k = r[1] + sh, h = Math.trunc(k / 2);
  return Number(roundShift(r[0], sh)) * 2 ** h * 2 ** (k - h);
}

// (Dekker: the rounding error of p = v v, exactly)
function squareError(v: number, p: number): number {
  const t = 134217729 * v, h = t - (t - v), l = v - h;
  return h * h - p + 2 * h * l + l * l;
}

// dnrm2 of x[o + i st], i < n, to the bit as NumPy's OpenBLAS computes it on x86-64, in the 80-bit registers: the
// squares and their sums rounded to 64 bits, summed in fours. A last bit here can decide which eigenvalue deflates
// first. The double-double sum is the answer where it shows how the extended result rounds, as in the Rust.
export function nrm2x87(x: F, o: number, n: number, st: number): number {
  let hi = 0, lo = 0;
  for (let i = 0, p = o; i < n; i++, p += st) {
    const v = x[p], q = v * v, s = hi + q, b = s - hi;
    lo += hi - (s - b) + (q - b) + squareError(v, q);
    hi = s;
  }
  const s = hi + lo;
  if (s > 1e-240 && s < 1e280) {
    const r = sqrt(s), p = r * r;
    const d = (s - p - squareError(r, p) + (lo - (s - hi))) / (2 * r), b = r * (n * 0.125 + 5) * 2 ** -64;
    if (r + (d - b) === r + (d + b)) return r + d;
  }
  const w: Ext[] = [null, null, null, null], whole = n - (n % 8);
  for (let i = 0; i < n; i++) {
    const k = i < whole ? i % 4 : 0;
    w[k] = extAdd(w[k], extSquare(x[o + i * st]));
  }
  const a = extAdd(extAdd(extAdd(w[0], w[2]), w[1]), w[3]);
  return a ? extSqrt(a) : 0;
}
const norm = (x: F, o: number, n: number) => nrm2x87(x, o, n, 1);

// The reflector of (alpha, x[o..o+n-1]): returns beta, sets TAU
let TAU = 0;
function larfg(n: number, alpha: number, x: F, o: number): number {
  TAU = 0;
  if (n <= 1) return alpha;
  let xnorm = norm(x, o, n - 1);
  if (xnorm === 0) return alpha;
  let beta = -sign(lapy2(alpha, xnorm), alpha);
  const safmin = SAFMIN / (ULP / 2);
  let knt = 0;
  if (abs(beta) < safmin) {
    const r = 1 / safmin;
    do {
      knt++;
      for (let i = 0; i < n - 1; i++) x[o + i] *= r;
      beta *= r;
      alpha *= r;
    } while (abs(beta) < safmin && knt < 20);
    xnorm = norm(x, o, n - 1);
    beta = -sign(lapy2(alpha, xnorm), alpha);
  }
  TAU = (beta - alpha) / beta;
  const s = 1 / (alpha - beta);
  for (let i = 0; i < n - 1; i++) x[o + i] *= s;
  for (; knt > 0; knt--) beta *= safmin;
  return beta;
}

// y[yo..] -= f x[xo..]
function axpyNeg(y: F, yo: number, x: F, xo: number, f: number, n: number): void {
  for (let i = 0; i < n; i++) y[yo + i] -= f * x[xo + i];
}

// (dlarf1f leaves v's last zeros out, and the last columns or rows that are zero in the others: they keep the signs of
// their zeros, which can decide which of two eigenvalues comes first)
function last(m: number, v: F, o: number): number {
  while (m > 1 && v[o + m - 1] === 0) m--;
  return m;
}
function zeros(x: F, o: number, n: number, step: number): boolean {
  let i = 0;
  while (i < n && x[o + i * step] === 0) i++;
  return i === n;
}

// (v's first element is 1, not read; its term is added last)
function larfLeft(m: number, nc: number, v: F, vo: number, tau: number, a: F, o: number, lda: number): void {
  if (tau === 0) return;
  m = last(m, v, vo);
  while (nc > 0 && zeros(a, o + (nc - 1) * lda, m, 1)) nc--;
  for (let j = 0; j < nc; j++, o += lda) {
    let s = 0;
    for (let i = 1; i < m; i++) s += v[vo + i] * a[o + i];
    const t = tau * (s + a[o]);
    a[o] -= t;
    axpyNeg(a, o + 1, v, vo + 1, t, m - 1);
  }
}
function larfRight(m: number, nc: number, v: F, vo: number, tau: number, a: F, o: number, lda: number, w: F): void {
  if (tau === 0) return;
  nc = last(nc, v, vo);
  while (m > 0 && zeros(a, o + m - 1, nc, lda)) m--;
  w.fill(0, 0, m);
  for (let j = 1; j < nc; j++) {
    const c = o + j * lda, x = v[vo + j];
    for (let i = 0; i < m; i++) w[i] += x * a[c + i];
  }
  for (let i = 0; i < m; i++) w[i] += a[o + i];
  axpyNeg(a, o, w, 0, tau, m);
  for (let j = 1; j < nc; j++) axpyNeg(a, o + j * lda, w, 0, tau * v[vo + j], m);
}

function gehd2(n: number, ilo: number, ihi: number, a: F, lda: number, tau: F, w: F): void {
  const ao = -1 - lda;
  for (let i = ilo; i < ihi; i++) {
    pollInterrupt();
    const v = ao + i + 1 + i * lda;
    a[v] = larfg(ihi - i, a[v], a, v + 1);
    const t = TAU;
    larfRight(ihi, ihi - i, a, v, t, a, i * lda, lda, w);
    larfLeft(ihi - i, n - i, a, v, t, a, ao + i + 1 + (i + 1) * lda, lda);
    tau[i - 1] = t;
  }
}

// Three (two) columns, or rows, times the reflector I - (t1, t2, t3)'(1, v2, v3), of `len` elements from p, its next
// row or column dc away, the next element dr away: columns (dc = ld, dr = 1), rows (dc = 1, dr = ld)
function app3(a: F, p: number, dc: number, dr: number, len: number, v2: number, v3: number, t1: number, t2: number, t3: number): void {
  for (let i = 0; i < len; i++, p += dr) {
    const x = a[p], y = a[p + dc], z = a[p + 2 * dc];
    const s = x + v2 * y + v3 * z;
    a[p] = x - s * t1;
    a[p + dc] = y - s * t2;
    a[p + 2 * dc] = z - s * t3;
  }
}
function app2(a: F, p: number, dc: number, dr: number, len: number, v2: number, t1: number, t2: number): void {
  for (let i = 0; i < len; i++, p += dr) {
    const x = a[p], y = a[p + dc];
    const s = x + v2 * y;
    a[p] = x - s * t1;
    a[p + dc] = y - s * t2;
  }
}
function rot(a: F, p: number, dc: number, dr: number, len: number, cs: number, sn: number): void {
  for (let i = 0; i < len; i++, p += dr) {
    const x = a[p], y = a[p + dc];
    a[p] = cs * x + sn * y;
    a[p + dc] = -sn * x + cs * y;
  }
}

// a, b, c, d, rt1r, rt1i, rt2r, rt2i, cs, sn (valid until the next call)
const NV = new Float64Array(10);
function lanv2(a: number, b: number, c: number, d: number): F {
  const safmn2 = 2 ** -485, safmx2 = 1 / safmn2;
  let cs = 1, sn = 0;
  if (c === 0) {
    // (already triangular)
  } else if (b === 0) {
    cs = 0;
    sn = 1;
    [a, d] = [d, a];
    b = -c;
    c = 0;
  } else if (a - d === 0 && b < 0 !== c < 0) {
    // (already in standard form)
  } else {
    let temp = a - d, p = 0.5 * temp;
    const bcmax = mx(abs(b), abs(c)), bcmis = mn(abs(b), abs(c)) * sign(1, b) * sign(1, c);
    let scale = mx(abs(p), bcmax);
    let z = (p / scale) * p + (bcmax / scale) * bcmis;
    if (z >= 4 * ULP) {
      z = p + sign(sqrt(scale) * sqrt(z), p);
      a = d + z;
      d -= (bcmax / z) * bcmis;
      const tau = lapy2(c, z);
      cs = z / tau;
      sn = c / tau;
      b -= c;
      c = 0;
    } else {
      let sigma = b + c;
      for (let count = 1; ; count++) {
        scale = mx(abs(temp), abs(sigma));
        if (scale >= safmx2) {
          sigma *= safmn2;
          temp *= safmn2;
          if (count <= 20) continue;
        }
        if (scale <= safmn2) {
          sigma *= safmx2;
          temp *= safmx2;
          if (count <= 20) continue;
        }
        break;
      }
      p = 0.5 * temp;
      let tau = lapy2(sigma, temp);
      cs = sqrt(0.5 * (1 + abs(sigma) / tau));
      sn = -(p / (tau * cs)) * sign(1, sigma);
      const aa = a * cs + b * sn, bb = -a * sn + b * cs, cc = c * cs + d * sn, dd = -c * sn + d * cs;
      a = aa * cs + cc * sn;
      b = bb * cs + dd * sn;
      c = -(aa * sn) + cc * cs;
      d = -bb * sn + dd * cs;
      temp = 0.5 * (a + d);
      a = temp;
      d = temp;
      if (c !== 0) {
        if (b !== 0) {
          if (b < 0 === c < 0) {
            const sab = sqrt(abs(b)), sac = sqrt(abs(c));
            p = sign(sab * sac, c);
            tau = 1 / sqrt(abs(b + c));
            a = temp + p;
            d = temp - p;
            b -= c;
            c = 0;
            const c2 = sab * tau, s2 = sac * tau;
            temp = cs * c2 - sn * s2;
            sn = cs * s2 + sn * c2;
            cs = temp;
          }
        } else {
          b = -c;
          c = 0;
          temp = cs;
          cs = -sn;
          sn = temp;
        }
      }
    }
  }
  const im = c === 0 ? 0 : sqrt(abs(b)) * sqrt(abs(c));
  NV[0] = a;
  NV[1] = b;
  NV[2] = c;
  NV[3] = d;
  NV[4] = a;
  NV[5] = im;
  NV[6] = d;
  NV[7] = c === 0 ? 0 : -im;
  NV[8] = cs;
  NV[9] = sn;
  return NV;
}

function tiny(h10: number, h01: number, h00: number, h11: number, smlnum: number): boolean {
  const a = abs(h10), b = abs(h01), ab = mx(a, b), ba = mn(a, b);
  const g = abs(h11), f = abs(h00 - h11), aa = mx(g, f), bb = mn(g, f);
  const s = aa + ab;
  return ba * (ab / s) <= mx(smlnum, ULP * (bb * (aa / s)));
}

// (z null: no Schur vectors; r: the offset of the eigenvalues in wr, wi)
const V3 = new Float64Array(3);
function lahqr(wantt: boolean, n: number, ilo: number, ihi: number, h: F, ldh: number, wr: F, wi: F, r: number,
               iloz: number, ihiz: number, z: F | null, ldz: number): number {
  const o = -1 - ldh, zo = -1 - ldz + iloz;
  r--;
  if (n === 0) return 0;
  if (ilo === ihi) {
    wr[r + ilo] = h[o + ilo + ilo * ldh];
    wi[r + ilo] = 0;
    return 0;
  }
  for (let j = ilo; j <= ihi - 3; j++) h[o + j + 2 + j * ldh] = h[o + j + 3 + j * ldh] = 0;
  if (ilo <= ihi - 2) h[o + ihi + (ihi - 2) * ldh] = 0;
  const nh = ihi - ilo + 1, nz = ihiz - iloz + 1;
  const smlnum = SAFMIN * (nh / ULP);
  let i1 = 1, i2 = n;
  const itmax = 30 * Math.max(10, nh);
  let kdefl = 0;
  const v = V3;
  for (let i = ihi; i >= ilo;) {
    let l = ilo, found = false;
    for (let its = 0; its <= itmax; its++) {
      pollInterrupt();
      let k = i;
      for (; k > l; k--) {
        const kk = o + k + k * ldh, sub = abs(h[kk - ldh]); // (h(k, k), h(k, k - 1))
        if (sub <= smlnum) break;
        let tst = abs(h[kk - ldh - 1]) + abs(h[kk]);
        if (tst === 0) {
          if (k - 2 >= ilo) tst += abs(h[kk - 1 - 2 * ldh]);
          if (k + 1 <= ihi) tst += abs(h[kk + 1]);
        }
        if (sub <= ULP * tst && tiny(sub, h[kk - 1], h[kk - ldh - 1], h[kk], smlnum)) break;
      }
      l = k;
      if (l > ilo) h[o + l + (l - 1) * ldh] = 0;
      if (l >= i - 1) {
        found = true;
        break;
      }
      kdefl++;
      if (!wantt) {
        i1 = l;
        i2 = i;
      }
      const ii = o + i + i * ldh, ll = o + l + l * ldh;
      let h11: number, h21: number, h12: number, h22: number;
      if (kdefl % 20 === 0) {
        const s = abs(h[ii - ldh]) + abs(h[ii - 1 - 2 * ldh]);
        h11 = 0.75 * s + h[ii];
        h12 = -0.4375 * s;
        h21 = s;
        h22 = h11;
      } else if (kdefl % 10 === 0) {
        const s = abs(h[ll + 1]) + abs(h[ll + 2 + ldh]);
        h11 = 0.75 * s + h[ll];
        h12 = -0.4375 * s;
        h21 = s;
        h22 = h11;
      } else {
        h11 = h[ii - 1 - ldh];
        h21 = h[ii - ldh];
        h12 = h[ii - 1];
        h22 = h[ii];
      }
      const s0 = abs(h11) + abs(h12) + abs(h21) + abs(h22);
      let rt1r = 0, rt1i = 0, rt2r = 0, rt2i = 0;
      if (s0 !== 0) {
        h11 /= s0;
        h21 /= s0;
        h12 /= s0;
        h22 /= s0;
        const tr = (h11 + h22) / 2;
        const det = (h11 - tr) * (h22 - tr) - h12 * h21;
        const rtdisc = sqrt(abs(det));
        if (det >= 0) {
          rt1r = tr * s0;
          rt2r = rt1r;
          rt1i = rtdisc * s0;
          rt2i = -rt1i;
        } else {
          rt1r = tr + rtdisc;
          rt2r = tr - rtdisc;
          if (abs(rt1r - h22) <= abs(rt2r - h22)) {
            rt1r *= s0;
            rt2r = rt1r;
          } else {
            rt2r *= s0;
            rt1r = rt2r;
          }
        }
      }
      let m = i - 2;
      for (; ; m--) {
        const mm = o + m + m * ldh, d = h[mm], e = h[mm + 1 + ldh]; // (h(m, m), h(m + 1, m + 1))
        let h21s = h[mm + 1];
        let s = abs(d - rt2r) + abs(rt2i) + abs(h21s);
        h21s /= s;
        v[0] = h21s * h[mm + ldh] + (d - rt1r) * ((d - rt2r) / s) - rt1i * (rt2i / s);
        v[1] = h21s * (d + e - rt1r - rt2r);
        v[2] = h21s * h[mm + 2 + ldh];
        s = abs(v[0]) + abs(v[1]) + abs(v[2]);
        v[0] /= s;
        v[1] /= s;
        v[2] /= s;
        if (m <= l) break;
        if (abs(h[mm - ldh]) * (abs(v[1]) + abs(v[2])) <= ULP * abs(v[0]) * (abs(h[mm - 1 - ldh]) + abs(d) + abs(e))) break;
      }
      for (let k = m; k < i; k++) {
        const nr = Math.min(3, i - k + 1), c = o + k + (k - 1) * ldh; // (h(k, k - 1))
        if (k > m) for (let q = 0; q < nr; q++) v[q] = h[c + q];
        const beta = larfg(nr, v[0], v, 1), t1 = TAU;
        if (k > m) {
          h[c] = beta;
          h[c + 1] = 0;
          if (k < i - 1) h[c + 2] = 0;
        } else if (m > l) h[c] *= 1 - t1;
        const v2 = v[1], t2 = t1 * v2, q = o + i1 + k * ldh;
        if (nr === 3) {
          const v3 = v[2], t3 = t1 * v3;
          app3(h, c + ldh, 1, ldh, i2 - k + 1, v2, v3, t1, t2, t3);
          app3(h, q, ldh, 1, Math.min(k + 3, i) - i1 + 1, v2, v3, t1, t2, t3);
          if (z) app3(z, zo + k * ldz, ldz, 1, nz, v2, v3, t1, t2, t3);
        } else {
          app2(h, c + ldh, 1, ldh, i2 - k + 1, v2, t1, t2);
          app2(h, q, ldh, 1, i - i1 + 1, v2, t1, t2);
          if (z) app2(z, zo + k * ldz, ldz, 1, nz, v2, t1, t2);
        }
      }
    }
    if (!found) return i;
    const ii = o + i + i * ldh;
    if (l === i) {
      wr[r + i] = h[ii];
      wi[r + i] = 0;
    } else {
      const q = lanv2(h[ii - 1 - ldh], h[ii - 1], h[ii - ldh], h[ii]);
      h[ii - 1 - ldh] = q[0];
      h[ii - 1] = q[1];
      h[ii - ldh] = q[2];
      h[ii] = q[3];
      wr[r + i - 1] = q[4];
      wi[r + i - 1] = q[5];
      wr[r + i] = q[6];
      wi[r + i] = q[7];
      if (wantt) {
        rot(h, ii - 1 + ldh, 1, ldh, i2 - i, q[8], q[9]);
        rot(h, o + i1 + (i - 1) * ldh, ldh, 1, i - i1 - 1, q[8], q[9]);
      }
      if (z) rot(z, zo + (i - 1) * ldz, ldz, 1, nz, q[8], q[9]);
    }
    kdefl = 0;
    i = l - 1;
  }
  return 0;
}

// x (into X) and scale (returned), of D (4 x 4 by columns)
const X = new Float64Array(4), D = new Float64Array(16);
function lasy2(n1: number, n2: number): number {
  const smlnum = SAFMIN / ULP, x = X;
  const tl = (i: number, j: number) => D[i - 1 + 4 * (j - 1)];
  const tr = (i: number, j: number) => D[n1 + i - 1 + 4 * (n1 + j - 1)];
  const b = (i: number, j: number) => D[i - 1 + 4 * (n1 + j - 1)];
  x.fill(0);
  let scale = 1;
  if (n1 + n2 === 3) {
    let tmp: number[], b1: number, b2: number, big: number;
    if (n1 === 1) {
      big = mx(mx(mx(mx(abs(tl(1, 1)), abs(tr(1, 1))), abs(tr(1, 2))), abs(tr(2, 1))), abs(tr(2, 2)));
      tmp = [tl(1, 1) - tr(1, 1), -tr(1, 2), -tr(2, 1), tl(1, 1) - tr(2, 2)];
      b1 = b(1, 1);
      b2 = b(1, 2);
    } else {
      big = mx(mx(mx(mx(abs(tr(1, 1)), abs(tl(1, 1))), abs(tl(1, 2))), abs(tl(2, 1))), abs(tl(2, 2)));
      tmp = [tl(1, 1) - tr(1, 1), tl(2, 1), tl(1, 2), tl(2, 2) - tr(1, 1)];
      b1 = b(1, 1);
      b2 = b(2, 1);
    }
    const smin = mx(ULP * big, smlnum);
    let p = 0;
    for (let k = 1; k < 4; k++) if (abs(tmp[k]) > abs(tmp[p])) p = k;
    let u11 = tmp[p];
    if (abs(u11) <= smin) u11 = smin;
    const u12 = tmp[p ^ 2], l21 = tmp[p ^ 1] / u11;
    let u22 = tmp[3 - p] - u12 * l21;
    if (abs(u22) <= smin) u22 = smin;
    if (p & 1) {
      const t = b2;
      b2 = b1 - l21 * t;
      b1 = t;
    } else b2 -= l21 * b1;
    if (2 * smlnum * abs(b2) > abs(u22) || 2 * smlnum * abs(b1) > abs(u11)) {
      scale = 0.5 / mx(abs(b1), abs(b2));
      b1 *= scale;
      b2 *= scale;
    }
    const y2 = b2 / u22, y1 = b1 / u11 - (u12 / u11) * y2;
    x[0] = p >= 2 ? y2 : y1;
    x[n1 === 1 ? 2 : 1] = p >= 2 ? y1 : y2;
    return scale;
  }
  let big = 0;
  for (let i = 1; i < 3; i++) for (let j = 1; j < 3; j++) big = mx(big, mx(abs(tr(i, j)), abs(tl(i, j))));
  const smin = mx(ULP * big, smlnum);
  const t = [
    [tl(1, 1) - tr(1, 1), tl(1, 2), -tr(2, 1), 0],
    [tl(2, 1), tl(2, 2) - tr(1, 1), 0, -tr(2, 1)],
    [-tr(1, 2), 0, tl(1, 1) - tr(2, 2), tl(1, 2)],
    [0, -tr(1, 2), tl(2, 1), tl(2, 2) - tr(2, 2)],
  ];
  const y = [b(1, 1), b(2, 1), b(1, 2), b(2, 2)], piv = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    let xmax = 0, ip = i, jp = i;
    for (let r = i; r < 4; r++) for (let c = i; c < 4; c++) if (abs(t[r][c]) >= xmax) {
      xmax = abs(t[r][c]);
      ip = r;
      jp = c;
    }
    [t[ip], t[i]] = [t[i], t[ip]];
    [y[ip], y[i]] = [y[i], y[ip]];
    for (const row of t) [row[jp], row[i]] = [row[i], row[jp]];
    piv[i] = jp;
    if (abs(t[i][i]) < smin) t[i][i] = smin;
    for (let j = i + 1; j < 4; j++) {
      t[j][i] /= t[i][i];
      y[j] -= t[j][i] * y[i];
      for (let k = i + 1; k < 4; k++) t[j][k] -= t[j][i] * t[i][k];
    }
  }
  if (abs(t[3][3]) < smin) t[3][3] = smin;
  const e = 8 * smlnum;
  if (y.some((q, k) => e * abs(q) > abs(t[k][k]))) {
    scale = 0.125 / mx(mx(mx(abs(y[0]), abs(y[1])), abs(y[2])), abs(y[3]));
    for (let k = 0; k < 4; k++) y[k] *= scale;
  }
  for (let k = 3; k >= 0; k--) {
    const q = 1 / t[k][k];
    x[k] = y[k] * q;
    for (let j = k + 1; j < 4; j++) x[k] -= q * t[k][j] * x[j];
  }
  for (let i = 2; i >= 0; i--) [x[i], x[piv[i]]] = [x[piv[i]], x[i]];
  return scale;
}

// The reflector (u, tau) times three rows (dc = 1, dr = ld) or columns (dc = ld, dr = 1), of len elements from p
function refl(u: F, tau: number, a: F, p: number, dc: number, dr: number, len: number): void {
  if (tau === 0) return;
  const t1 = tau * u[0], t2 = tau * u[1], t3 = tau * u[2];
  for (let i = 0; i < len; i++, p += dr) {
    const s = u[0] * a[p] + u[1] * a[p + dc] + u[2] * a[p + 2 * dc];
    a[p] -= s * t1;
    a[p + dc] -= s * t2;
    a[p + 2 * dc] -= s * t3;
  }
}

function laexc(n: number, t: F, ldt: number, q: F, ldq: number, j1: number, n1: number, n2: number): boolean {
  if (n === 0 || n1 === 0 || n2 === 0 || j1 + n1 > n) return true;
  const o = -1 - ldt, j2 = j1 + 1, j3 = j1 + 2, j4 = j1 + 3;
  const at = (i: number, j: number) => o + i + j * ldt, qp = (j: number) => (j - 1) * ldq;
  if (n1 === 1 && n2 === 1) {
    const t11 = t[at(j1, j1)], t22 = t[at(j2, j2)];
    const [cs, sn] = lartg(t[at(j1, j2)], t22 - t11);
    rot(t, at(j1, j3), 1, ldt, n - j1 - 1, cs, sn);
    rot(t, at(1, j1), ldt, 1, j1 - 1, cs, sn);
    t[at(j1, j1)] = t22;
    t[at(j2, j2)] = t11;
    rot(q, qp(j1), ldq, 1, n, cs, sn);
    return true;
  }
  const nd = n1 + n2;
  let dnorm = 0;
  D.fill(0);
  for (let j = 0; j < nd; j++) for (let i = 0; i < nd; i++) {
    D[i + 4 * j] = t[at(j1 + i, j1 + j)];
    dnorm = mx(dnorm, abs(D[i + 4 * j]));
  }
  const thresh = mx(10 * ULP * dnorm, SAFMIN / ULP);
  const scale = lasy2(n1, n2), x = X;
  if (n1 === 1) {
    const u = Float64Array.of(scale, x[0], x[2]);
    larfg(3, u[2], u, 0);
    const tau = TAU;
    u[2] = 1;
    const t11 = t[at(j1, j1)];
    refl(u, tau, D, 0, 1, 4, 3);
    refl(u, tau, D, 0, 4, 1, 3);
    if (mx(mx(abs(D[2]), abs(D[6])), abs(D[10] - t11)) > thresh) return false;
    refl(u, tau, t, at(j1, j1), 1, ldt, n - j1 + 1);
    refl(u, tau, t, at(1, j1), ldt, 1, j2);
    t[at(j3, j1)] = t[at(j3, j2)] = 0;
    t[at(j3, j3)] = t11;
    refl(u, tau, q, qp(j1), ldq, 1, n);
  } else if (n2 === 1) {
    const u = Float64Array.of(-x[0], -x[1], scale);
    larfg(3, u[0], u, 1);
    const tau = TAU;
    u[0] = 1;
    const t33 = t[at(j3, j3)];
    refl(u, tau, D, 0, 1, 4, 3);
    refl(u, tau, D, 0, 4, 1, 3);
    if (mx(mx(abs(D[1]), abs(D[2])), abs(D[0] - t33)) > thresh) return false;
    refl(u, tau, t, at(1, j1), ldt, 1, j3);
    refl(u, tau, t, at(j1, j2), 1, ldt, n - j1);
    t[at(j1, j1)] = t33;
    t[at(j2, j1)] = t[at(j3, j1)] = 0;
    refl(u, tau, q, qp(j1), ldq, 1, n);
  } else {
    const u1 = Float64Array.of(-x[0], -x[1], scale);
    larfg(3, u1[0], u1, 1);
    const tau1 = TAU;
    u1[0] = 1;
    const temp = -tau1 * (x[2] + u1[1] * x[3]);
    const u2 = Float64Array.of(-temp * u1[1] - x[3], -temp * u1[2], scale);
    larfg(3, u2[0], u2, 1);
    const tau2 = TAU;
    u2[0] = 1;
    refl(u1, tau1, D, 0, 1, 4, 4);
    refl(u1, tau1, D, 0, 4, 1, 4);
    refl(u2, tau2, D, 1, 1, 4, 4);
    refl(u2, tau2, D, 4, 4, 1, 4);
    if (mx(mx(abs(D[2]), abs(D[6])), mx(abs(D[3]), abs(D[7]))) > thresh) return false;
    refl(u1, tau1, t, at(j1, j1), 1, ldt, n - j1 + 1);
    refl(u1, tau1, t, at(1, j1), ldt, 1, j4);
    refl(u2, tau2, t, at(j2, j1), 1, ldt, n - j1 + 1);
    refl(u2, tau2, t, at(1, j2), ldt, 1, j4);
    t[at(j3, j1)] = t[at(j3, j2)] = t[at(j4, j1)] = t[at(j4, j2)] = 0;
    refl(u1, tau1, q, qp(j1), ldq, 1, n);
    refl(u2, tau2, q, qp(j2), ldq, 1, n);
  }
  for (const [two, j] of [[n2 === 2, j1], [n1 === 2, j1 + n2]] as [boolean, number][]) {
    if (!two) continue;
    const k = j + 1;
    const r = lanv2(t[at(j, j)], t[at(j, k)], t[at(k, j)], t[at(k, k)]);
    t[at(j, j)] = r[0];
    t[at(j, k)] = r[1];
    t[at(k, j)] = r[2];
    t[at(k, k)] = r[3];
    rot(t, at(j, j + 2), 1, ldt, n - j - 1, r[8], r[9]);
    rot(t, at(1, j), ldt, 1, j - 1, r[8], r[9]);
    rot(q, qp(j), ldq, 1, n, r[8], r[9]);
  }
  return true;
}

// [whether the block got there, where it is]
function trexc(n: number, t: F, ldt: number, q: F, ldq: number, ifst: number, ilst: number): [boolean, number] {
  const two = (i: number) => t[i + (i - 1) * ldt] !== 0;
  const ex = (j: number, a: number, b: number) => laexc(n, t, ldt, q, ldq, j, a, b);
  if (n <= 1) return [true, ilst];
  if (ifst > 1 && two(ifst - 1)) ifst--;
  let nbf = ifst < n && two(ifst) ? 2 : 1;
  if (ilst > 1 && two(ilst - 1)) ilst--;
  const nbl = ilst < n && two(ilst) ? 2 : 1;
  if (ifst === ilst) return [true, ilst];
  let here = ifst;
  if (ifst < ilst) {
    if (nbf === 2 && nbl === 1) ilst--;
    if (nbf === 1 && nbl === 2) ilst++;
    while (here < ilst) {
      if (nbf < 3) {
        const nx = here + nbf + 1 <= n && two(here + nbf) ? 2 : 1;
        if (!ex(here, nbf, nx)) return [false, here];
        here += nx;
        if (nbf === 2 && !two(here)) nbf = 3;
      } else {
        let nx = here + 3 <= n && two(here + 2) ? 2 : 1;
        if (!ex(here + 1, 1, nx)) return [false, here];
        if (nx === 1) {
          ex(here, 1, nx);
          here++;
        } else {
          if (!two(here + 1)) nx = 1;
          if (nx === 2) {
            if (!ex(here, 1, nx)) return [false, here];
          } else {
            ex(here, 1, 1);
            ex(here + 1, 1, 1);
          }
          here += 2;
        }
      }
    }
  } else {
    while (here > ilst) {
      let nx = here >= 3 && two(here - 2) ? 2 : 1;
      if (nbf < 3) {
        if (!ex(here - nx, nx, nbf)) return [false, here];
        here -= nx;
        if (nbf === 2 && !two(here)) nbf = 3;
      } else {
        if (!ex(here - nx, nx, 1)) return [false, here];
        if (nx === 1) {
          ex(here, nx, 1);
          here--;
        } else {
          if (!two(here - 1)) nx = 1;
          if (nx === 2) {
            if (!ex(here - 1, 2, 1)) return [false, here];
          } else {
            ex(here, 1, 1);
            ex(here - 1, 1, 1);
          }
          here -= 2;
        }
      }
    }
  }
  return [true, here];
}

// w (m x c, by columns) = a (m x k at p) u (k x c at uo), each element's terms added in order, from 0
function mul(m: number, k: number, c: number, a: F, p: number, lda: number, u: F, uo: number, ldu: number, w: F): void {
  w.fill(0, 0, m * c);
  for (let j = 0; j < c; j++) {
    const d = j * m;
    let q = p, e = uo + j * ldu, l = 0;
    for (; l + 4 <= k; l += 4, q += 4 * lda, e += 4) {
      const x0 = u[e], x1 = u[e + 1], x2 = u[e + 2], x3 = u[e + 3], q1 = q + lda, q2 = q1 + lda, q3 = q2 + lda;
      for (let i = 0; i < m; i++) w[d + i] = w[d + i] + x0 * a[q + i] + x1 * a[q1 + i] + x2 * a[q2 + i] + x3 * a[q3 + i];
    }
    for (; l < k; l++, q += lda, e++) for (let i = 0; i < m; i++) w[d + i] += u[e] * a[q + i];
  }
}
// a (m x k at p) = a u (k x k at uo)
function mulRight(m: number, k: number, a: F, p: number, lda: number, u: F, uo: number, ldu: number): void {
  if (m <= 0) return;
  const w = new Float64Array(m * k);
  mul(m, k, k, a, p, lda, u, uo, ldu, w);
  for (let j = 0; j < k; j++) a.set(w.subarray(j * m, j * m + m), p + j * lda);
}
// a (k x m at p) = u' a
function mulLeft(m: number, k: number, a: F, p: number, lda: number, u: F, uo: number, ldu: number): void {
  if (m <= 0) return;
  const t = new Float64Array(k * k), w = new Float64Array(k * m);
  for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) t[j + i * k] = u[uo + i + j * ldu];
  mul(k, k, m, t, 0, k, a, p, lda, w);
  for (let j = 0; j < m; j++) a.set(w.subarray(j * k, j * k + k), p + j * lda);
}

// [shifts, deflated]
function aed(wantt: boolean, n: number, ktop: number, kbot: number, nw: number, h: F, ldh: number, iloz: number, ihiz: number,
             z: F | null, ldz: number, sr: F, si: F, r: number, deep: boolean): [number, number] {
  if (ktop > kbot || nw < 1) return [0, 0];
  const o = -1 - ldh, smlnum = SAFMIN * (n / ULP);
  const jw = Math.min(nw, kbot - ktop + 1), kw = kbot - jw + 1;
  const kk = o + kw + kw * ldh;
  let s = kw === ktop ? 0 : h[kk - ldh];
  if (kbot === kw) {
    sr[r + kw - 1] = h[kk];
    si[r + kw - 1] = 0;
    if (abs(s) <= mx(smlnum, ULP * abs(h[kk]))) {
      if (kw > ktop) h[kk - ldh] = 0;
      return [0, 1];
    }
    return [1, 0];
  }
  const t = new Float64Array(jw * jw), v = new Float64Array(jw * jw), q = -1 - jw;
  for (let j = 0; j < jw; j++) {
    for (let i = 0; i <= Math.min(j + 1, jw - 1); i++) t[i + j * jw] = h[kk + i + j * ldh];
    v[j + j * jw] = 1;
  }
  const ro = r + kw - 1, wo = ro - 1;
  const infqr = deep && jw > NMIN
    ? laqr0(true, jw, 1, jw, t, jw, sr, si, ro, 1, jw, v, jw, false)
    : lahqr(true, jw, 1, jw, t, jw, sr, si, ro, 1, jw, v, jw);
  for (let j = 1; j <= jw; j++) for (let i = j + 2; i <= jw; i++) t[q + i + j * jw] = 0;
  let ns = jw, ilst = infqr + 1;
  while (ilst <= ns) {
    const e = q + ns + ns * jw, bulge = ns > 1 && t[e - jw] !== 0;
    let foo = abs(t[e]), tip = abs(s * v[q + 1 + ns * jw]);
    if (bulge) {
      foo += sqrt(abs(t[e - jw])) * sqrt(abs(t[e - 1]));
      tip = mx(tip, abs(s * v[q + 1 + (ns - 1) * jw]));
    }
    if (foo === 0) foo = abs(s);
    const size = bulge ? 2 : 1;
    if (tip <= mx(smlnum, ULP * foo)) ns -= size;
    else ilst = trexc(jw, t, jw, v, jw, ns, ilst)[1] + size;
  }
  if (ns === 0) s = 0;
  if (ns < jw) {
    // (the size of the eigenvalue or pair at i)
    const size = (i: number, one: boolean) => {
      const e = q + i + i * jw;
      return one ? abs(t[e]) : abs(t[e]) + sqrt(abs(t[e + 1])) * sqrt(abs(t[e + jw]));
    };
    const zero = (i: number) => t[q + i + 1 + i * jw] === 0;
    for (let i = ns + 1, sorted = false; !sorted;) {
      sorted = true;
      const kend = i - 1;
      i = infqr + 1;
      let k = i === ns || zero(i) ? i + 1 : i + 2;
      while (k <= kend) {
        if (size(i, k === i + 1) >= size(k, k === kend || zero(k))) i = k;
        else {
          sorted = false;
          const [ok, to] = trexc(jw, t, jw, v, jw, i, k);
          i = ok ? to : k;
        }
        k = i === kend || zero(i) ? i + 1 : i + 2;
      }
    }
  }
  for (let i = jw; i >= infqr + 1;) {
    const e = q + i + i * jw;
    if (i === infqr + 1 || t[e - jw] === 0) {
      sr[wo + i] = t[e];
      si[wo + i] = 0;
      i--;
    } else {
      const p = lanv2(t[e - 1 - jw], t[e - 1], t[e - jw], t[e]);
      sr[wo + i - 1] = p[4];
      si[wo + i - 1] = p[5];
      sr[wo + i] = p[6];
      si[wo + i] = p[7];
      i -= 2;
    }
  }
  if (ns < jw || s === 0) {
    const spike = ns > 1 && s !== 0;
    const tau = new Float64Array(jw), x = new Float64Array(jw), w = new Float64Array(jw);
    if (spike) {
      for (let i = 0; i < ns; i++) x[i] = v[i * jw];
      larfg(ns, x[0], x, 1);
      const tk = TAU;
      for (let j = 1; j <= jw - 2; j++) for (let i = j + 2; i <= jw; i++) t[q + i + j * jw] = 0;
      larfLeft(ns, jw, x, 0, tk, t, 0, jw);
      larfRight(ns, ns, x, 0, tk, t, 0, jw, w);
      larfRight(jw, ns, x, 0, tk, v, 0, jw, w);
      gehd2(jw, 1, ns, t, jw, tau, w);
    }
    if (kw > 1) h[kk - ldh] = s * v[0];
    for (let j = 0; j < jw; j++) for (let i = 0; i <= Math.min(j + 1, jw - 1); i++) h[kk + i + j * ldh] = t[i + j * jw];
    if (spike) for (let i = 1; i < ns; i++) larfRight(jw, ns - i, t, q + i + 1 + i * jw, tau[i - 1], v, i * jw, jw, w);
    const ltop = wantt ? 1 : ktop;
    mulRight(kw - ltop, jw, h, o + ltop + kw * ldh, ldh, v, 0, jw);
    if (z) mulRight(ihiz - iloz + 1, jw, z, iloz - 1 + (kw - 1) * ldz, ldz, v, 0, jw);
    if (wantt) mulLeft(n - kbot, jw, h, o + kw + (kbot + 1) * ldh, ldh, v, 0, jw);
  }
  return [ns - infqr, jw - ns];
}

// (h(1, 1) at p; the vector into V1)
const V1 = new Float64Array(3);
function laqr1(m: number, h: F, p: number, ldh: number, sr1: number, si1: number, sr2: number, si2: number): F {
  const h11 = h[p], h21 = h[p + 1], h12 = h[p + ldh], h22 = h[p + 1 + ldh];
  V1.fill(0);
  if (m === 2) {
    const s = abs(h11 - sr2) + abs(si2) + abs(h21);
    if (s === 0) return V1;
    const h21s = h21 / s;
    V1[0] = h21s * h12 + (h11 - sr1) * ((h11 - sr2) / s) - si1 * (si2 / s);
    V1[1] = h21s * (h11 + h22 - sr1 - sr2);
    return V1;
  }
  const h31 = h[p + 2];
  const s = abs(h11 - sr2) + abs(si2) + abs(h21) + abs(h31);
  if (s === 0) return V1;
  const h21s = h21 / s, h31s = h31 / s;
  V1[0] = (h11 - sr1) * ((h11 - sr2) / s) - si1 * (si2 / s) + h12 * h21s + h[p + 2 * ldh] * h31s;
  V1[1] = h21s * (h11 + h22 - sr1 - sr2) + h[p + 1 + 2 * ldh] * h31s;
  V1[2] = h31s * (h11 + h[p + 2 + 2 * ldh] - sr1 - sr2) + h21s * h[p + 2 + ldh];
  return V1;
}

// x(i), x(i + 1), x(i + 2) = the second, the third and the first of them
function turn3(x: F, i: number, d: number): void {
  const t = x[i];
  x[i] = x[i + d];
  x[i + d] = x[i + 2 * d];
  x[i + 2 * d] = t;
}

// (the shifts sr[r..], si[r..])
function laqr5(wantt: boolean, accum: boolean, n: number, ktop: number, kbot: number, nshfts: number, sr: F, si: F, r: number,
               h: F, ldh: number, iloz: number, ihiz: number, z: F | null, ldz: number): void {
  if (nshfts < 2 || ktop >= kbot) return;
  const o = -1 - ldh, zo = -1 - ldz + iloz;
  r--;
  for (let i = 1; i <= nshfts - 2; i += 2) if (si[r + i] !== -si[r + i + 1]) {
    turn3(sr, r + i, 1);
    turn3(si, r + i, 1);
  }
  const ns = nshfts - (nshfts % 2), smlnum = SAFMIN * (n / ULP);
  if (ktop + 2 <= kbot) h[o + ktop + 2 + ktop * ldh] = 0;
  const nb = ns / 2, kdu = 4 * nb, nz = ihiz - iloz + 1;
  const v = new Float64Array(3 * nb), u = new Float64Array(accum ? kdu * kdu : 0), uo = -1 - kdu;
  const deflate = (k: number) => {
    const kk = o + k + k * ldh; // (h(k, k))
    const sub = abs(h[kk + 1]), h11 = h[kk + 1 + ldh];
    if (sub === 0) return;
    let tst = abs(h[kk]) + abs(h11);
    if (tst === 0) {
      if (k >= ktop + 1) tst += abs(h[kk - ldh]);
      if (k >= ktop + 2) tst += abs(h[kk - 2 * ldh]);
      if (k >= ktop + 3) tst += abs(h[kk - 3 * ldh]);
      if (k <= kbot - 2) tst += abs(h[kk + 2 + ldh]);
      if (k <= kbot - 3) tst += abs(h[kk + 3 + ldh]);
      if (k <= kbot - 4) tst += abs(h[kk + 4 + ldh]);
    }
    if (sub <= mx(smlnum, ULP * tst)) {
      const b = abs(h[kk + ldh]), h12 = mx(sub, b), h21 = mn(sub, b);
      const g = abs(h11), f = abs(h[kk] - h11), m11 = mx(g, f), m22 = mn(g, f);
      const scl = m11 + h12, tst2 = m22 * (m11 / scl);
      if (tst2 === 0 || h21 * (h12 / scl) <= mx(smlnum, ULP * tst2)) h[kk + 1] = 0;
    }
  };
  for (let incol = ktop - 2 * nb + 1; incol <= kbot - 2; incol += 2 * nb) {
    const jtop = accum ? Math.max(ktop, incol) : wantt ? 1 : ktop;
    const ndcol = incol + kdu;
    if (accum) {
      u.fill(0);
      for (let j = 0; j < kdu; j++) u[j + j * kdu] = 1;
    }
    const jbot = accum ? Math.min(ndcol, kbot) : wantt ? n : kbot;
    for (let krcol = incol; krcol <= Math.min(incol + 2 * nb - 1, kbot - 2); krcol++) {
      const mtop = Math.max(1, half(ktop - krcol) + 1), mbot = Math.min(nb, half(kbot - krcol - 1));
      if (mbot < nb && krcol + 2 * mbot === kbot - 2) {
        const m = mbot, k = krcol + 2 * m, vm = 3 * m, sm = r + 2 * m + 1, c = o + k + 1 + k * ldh; // (h(k + 1, k))
        if (k === ktop - 1) {
          const q = laqr1(2, h, c + ldh, ldh, sr[sm], si[sm], sr[sm + 1], si[sm + 1]);
          v[vm + 1] = q[1];
          larfg(2, q[0], v, vm + 1);
        } else {
          v[vm + 1] = h[c + 1];
          h[c] = larfg(2, h[c], v, vm + 1);
          h[c + 1] = 0;
        }
        v[vm] = TAU;
        const t1 = v[vm], v2 = v[vm + 1], t2 = t1 * v2;
        app2(h, o + jtop + (k + 1) * ldh, ldh, 1, Math.min(kbot, k + 3) - jtop + 1, v2, t1, t2);
        app2(h, c + ldh, 1, ldh, jbot - k, v2, t1, t2);
        if (k >= ktop) deflate(k);
        if (accum) {
          const j0 = Math.max(1, ktop - incol);
          app2(u, uo + j0 + (k - incol + 1) * kdu, kdu, 1, kdu - j0 + 1, v2, t1, t2);
        } else if (z) app2(z, zo + (k + 1) * ldz, ldz, 1, nz, v2, t1, t2);
      }
      for (let m = mbot; m >= mtop; m--) {
        const k = krcol + 2 * (m - 1), vm = 3 * (m - 1), sm = r + 2 * m - 1, c = o + k + 1 + k * ldh; // (h(k + 1, k))
        if (k === ktop - 1) {
          const q = laqr1(3, h, c + ldh, ldh, sr[sm], si[sm], sr[sm + 1], si[sm + 1]);
          v[vm + 1] = q[1];
          v[vm + 2] = q[2];
          larfg(3, q[0], v, vm + 1);
          v[vm] = TAU;
        } else {
          const t1 = v[vm], t2 = t1 * v[vm + 1], t3 = t1 * v[vm + 2];
          const s = v[vm + 2] * h[c + 2 + 2 * ldh];
          h[c + 2] = -s * t1;
          h[c + 2 + ldh] = -s * t2;
          h[c + 2 + 2 * ldh] -= s * t3;
          v[vm + 1] = h[c + 1];
          v[vm + 2] = h[c + 2];
          const beta = larfg(3, h[c], v, vm + 1);
          v[vm] = TAU;
          let keep = true;
          if (!(h[c + 2] !== 0 || h[c + 2 + ldh] !== 0 || h[c + 2 + 2 * ldh] === 0)) {
            const q = laqr1(3, h, c + ldh, ldh, sr[sm], si[sm], sr[sm + 1], si[sm + 1]);
            larfg(3, q[0], q, 1);
            const w1 = TAU, w2 = w1 * q[1], w3 = w1 * q[2];
            const s1 = h[c] + q[1] * h[c + 1];
            if (!(abs(h[c + 1] - s1 * w2) + abs(s1 * w3) > ULP * (abs(h[c - 1]) + abs(h[c + ldh]) + abs(h[c + 1 + 2 * ldh])))) {
              keep = false;
              h[c] -= s1 * w1;
              v[vm] = w1;
              v[vm + 1] = q[1];
              v[vm + 2] = q[2];
            }
          }
          if (keep) h[c] = beta;
          h[c + 1] = 0;
          h[c + 2] = 0;
        }
        const t1 = v[vm], v2 = v[vm + 1], v3 = v[vm + 2], t2 = t1 * v2, t3 = t1 * v3;
        app3(h, o + jtop + (k + 1) * ldh, ldh, 1, Math.min(kbot, k + 3) - jtop + 1, v2, v3, t1, t2, t3);
        app3(h, c + ldh, 1, ldh, 1, v2, v3, t1, t2, t3);
        if (k >= ktop) deflate(k);
      }
      for (let m = mbot; m >= mtop; m--) {
        const k = krcol + 2 * (m - 1), vm = 3 * (m - 1), t1 = v[vm], v2 = v[vm + 1], v3 = v[vm + 2];
        const j0 = Math.max(ktop, krcol + 2 * m);
        app3(h, o + k + 1 + j0 * ldh, 1, ldh, jbot - j0 + 1, v2, v3, t1, t1 * v2, t1 * v3);
      }
      if (accum || z) for (let m = mbot; m >= mtop; m--) {
        const k = krcol + 2 * (m - 1), vm = 3 * (m - 1), t1 = v[vm], v2 = v[vm + 1], v3 = v[vm + 2];
        if (accum) {
          const kms = k - incol;
          const i2 = Math.max(1, ktop - incol, kms - (krcol - incol) + 1), i4 = Math.min(kdu, krcol + 2 * (mbot - 1) - incol + 5);
          app3(u, uo + i2 + (kms + 1) * kdu, kdu, 1, i4 - i2 + 1, v2, v3, t1, t1 * v2, t1 * v3);
        } else app3(z!, zo + (k + 1) * ldz, ldz, 1, nz, v2, v3, t1, t1 * v2, t1 * v3);
      }
    }
    if (accum) {
      const jt = wantt ? 1 : ktop, jb = wantt ? n : kbot;
      const k1 = Math.max(1, ktop - incol), nu = kdu - Math.max(0, ndcol - kbot) - k1 + 1;
      const up = uo + k1 + k1 * kdu, j0 = Math.min(ndcol, kbot) + 1;
      mulLeft(jb - j0 + 1, nu, h, o + incol + k1 + j0 * ldh, ldh, u, up, kdu);
      mulRight(Math.max(ktop, incol) - jt, nu, h, o + jt + (incol + k1) * ldh, ldh, u, up, kdu);
      if (z) mulRight(nz, nu, z, zo + (incol + k1) * ldz, ldz, u, up, kdu);
    }
  }
}

function shifts(nh: number): number {
  const ns = nh >= 6000 ? 256 : nh >= 3000 ? 128 : nh >= 590 ? 64
    : nh >= 150 ? Math.max(10, Math.trunc(nh / (nh < 182 ? 7 : nh < 363 ? 8 : 9)))
    : nh >= 60 ? 10 : nh >= 30 ? 4 : 2;
  return Math.max(2, ns - (ns % 2));
}

function laqr0(wantt: boolean, n: number, ilo: number, ihi: number, h: F, ldh: number, wr: F, wi: F, r: number,
               iloz: number, ihiz: number, z: F | null, ldz: number, deep: boolean): number {
  if (n === 0) return 0;
  if (n <= NTINY) return lahqr(wantt, n, ilo, ihi, h, ldh, wr, wi, r, iloz, ihiz, z, ldz);
  const o = -1 - ldh, ro = r - 1;
  const at = (i: number, j: number) => h[o + i + j * ldh];
  const nh0 = ihi - ilo + 1, nsp = shifts(nh0), nwmax = Math.trunc((n - 1) / 3), n6 = Math.trunc((n - 3) / 6);
  const nwr = Math.min(nh0, nwmax, nh0 <= 500 ? nsp : half(3 * nsp));
  let nsr = Math.min(nsp, n6, ihi - ilo);
  nsr = Math.max(2, nsr - (nsr % 2));
  const accum = nsp >= 14, nsmax = n6 - (n6 % 2);
  let nw = nwmax, ndfl = 1, ndec = -1, kbot = ihi;
  // the eigenvalues of [a b; c d] into places i - 1 and i
  const pair = (i: number, a: number, b: number, c: number, d: number) => {
    const q = lanv2(a, b, c, d);
    wr[ro + i - 1] = q[4];
    wi[ro + i - 1] = q[5];
    wr[ro + i] = q[6];
    wi[ro + i] = q[7];
  };
  for (let it = 30 * Math.max(10, nh0); it > 0; it--) {
    pollInterrupt();
    if (kbot < ilo) return 0;
    let ktop = kbot;
    while (ktop > ilo && at(ktop, ktop - 1) !== 0) ktop--;
    const nh = kbot - ktop + 1, nwupbd = Math.min(nh, nwmax);
    nw = Math.min(nwupbd, ndfl < 5 ? nwr : 2 * nw);
    if (nw < nwmax) {
      if (nw >= nh - 1) nw = nh;
      else {
        const kw = kbot - nw + 1;
        if (abs(at(kw, kw - 1)) > abs(at(kw - 1, kw - 2))) nw++;
      }
    }
    if (ndfl < 5) ndec = -1;
    else if (ndec >= 0 || nw >= nwupbd) {
      ndec++;
      if (nw - ndec < 2) ndec = 0;
      nw -= ndec;
    }
    const [ls, ld] = aed(wantt, n, ktop, kbot, nw, h, ldh, iloz, ihiz, z, ldz, wr, wi, r, deep);
    kbot -= ld;
    let ks = kbot - ls + 1;
    if (ld === 0 || (100 * ld <= nw * NIBBLE && kbot - ktop + 1 > Math.min(NMIN, nwmax))) {
      let ns = Math.min(nsmax, nsr, Math.max(2, kbot - ktop));
      ns -= ns % 2;
      if (ndfl % 6 === 0) {
        ks = kbot - ns + 1;
        for (let i = kbot; i >= Math.max(ks + 1, ktop + 2); i -= 2) {
          const ss = abs(at(i, i - 1)) + abs(at(i - 1, i - 2)), aa = 0.75 * ss + at(i, i);
          pair(i, aa, ss, -0.4375 * ss, aa);
        }
        if (ks === ktop) {
          wr[ro + ks] = wr[ro + ks + 1] = at(ks + 1, ks + 1);
          wi[ro + ks] = wi[ro + ks + 1] = 0;
        }
      } else {
        if (kbot - ks + 1 <= half(ns)) {
          ks = kbot - ns + 1;
          const t = new Float64Array(ns * ns);
          for (let j = 0; j < ns; j++) for (let i = 0; i <= Math.min(j + 1, ns - 1); i++) t[i + j * ns] = at(ks + i, ks + j);
          ks += deep && ns > NMIN
            ? laqr0(false, ns, 1, ns, t, ns, wr, wi, ro + ks, 1, 1, null, 1, false)
            : lahqr(false, ns, 1, ns, t, ns, wr, wi, ro + ks, 1, 1, null, 1);
          if (ks >= kbot) {
            pair(kbot, at(kbot - 1, kbot - 1), at(kbot - 1, kbot), at(kbot, kbot - 1), at(kbot, kbot));
            ks = kbot - 1;
          }
        }
        if (kbot - ks + 1 > ns) {
          for (let k = kbot, sorted = false; k > ks && !sorted; k--) {
            sorted = true;
            for (let i = ro + ks; i < ro + k; i++) if (abs(wr[i]) + abs(wi[i]) < abs(wr[i + 1]) + abs(wi[i + 1])) {
              sorted = false;
              [wr[i], wr[i + 1]] = [wr[i + 1], wr[i]];
              [wi[i], wi[i + 1]] = [wi[i + 1], wi[i]];
            }
          }
        }
        for (let i = kbot; i >= ks + 2; i -= 2) if (wi[ro + i] !== -wi[ro + i - 1]) {
          turn3(wr, ro + i, -1);
          turn3(wi, ro + i, -1);
        }
      }
      if (kbot - ks + 1 === 2 && wi[ro + kbot] === 0) {
        const c = at(kbot, kbot);
        if (abs(wr[ro + kbot] - c) < abs(wr[ro + kbot - 1] - c)) wr[ro + kbot - 1] = wr[ro + kbot];
        else wr[ro + kbot] = wr[ro + kbot - 1];
      }
      ns = Math.min(ns, kbot - ks + 1);
      ns -= ns % 2;
      ks = kbot - ns + 1;
      laqr5(wantt, accum, n, ktop, kbot, ns, wr, wi, ro + ks, h, ldh, iloz, ihiz, z, ldz);
    }
    ndfl = ld > 0 ? 1 : ndfl + 1;
  }
  return kbot < ilo ? 0 : kbot;
}

// (p + iq into PQ)
const PQ = new Float64Array(2);
function ladiv2(a: number, b: number, c: number, d: number, r: number, t: number): number {
  if (r === 0) return (a + d * (b / c)) * t;
  const br = b * r;
  return br !== 0 ? (a + br) * t : a * t + b * t * r;
}
function ladiv(a: number, b: number, c: number, d: number): void {
  const flip = !(abs(d) <= abs(c));
  const ab = mx(abs(a), abs(b)), cd = mx(abs(c), abs(d));
  const most = 0.5 * Number.MAX_VALUE, eps = ULP / 2, small = (SAFMIN * 2) / eps, be = 2 / (eps * eps);
  let s = 1;
  if (ab >= most) {
    a *= 0.5;
    b *= 0.5;
    s *= 2;
  }
  if (cd >= most) {
    c *= 0.5;
    d *= 0.5;
    s *= 0.5;
  }
  if (ab <= small) {
    a *= be;
    b *= be;
    s /= be;
  }
  if (cd <= small) {
    c *= be;
    d *= be;
    s *= be;
  }
  if (flip) [a, b, c, d] = [b, a, d, c];
  const r = d / c, t = 1 / (c + d * r);
  const q = ladiv2(b, -a, c, d, r, t);
  PQ[0] = ladiv2(a, b, c, d, r, t) * s;
  PQ[1] = (flip ? -q : q) * s;
}

// (a and b by columns; x into X; returns scale, sets XNORM)
let XNORM = 0;
function laln2(na: number, nw: number, smin: number, a: number[], b: number[], wr: number, wi: number): number {
  const smlnum = 2 * SAFMIN, bignum = 1 / smlnum, smini = mx(smin, smlnum), x = X;
  let scale = 1;
  x.fill(0);
  if (na === 1) {
    let csr = a[0] - wr, csi = nw === 1 ? 0 : -wi;
    let cnorm = abs(csr) + abs(csi);
    if (cnorm < smini) {
      csr = smini;
      csi = 0;
      cnorm = smini;
    }
    const bnorm = abs(b[0]) + abs(b[2]);
    if (cnorm < 1 && bnorm > 1 && bnorm > bignum * cnorm) scale = 1 / bnorm;
    if (nw === 1) x[0] = (b[0] * scale) / csr;
    else {
      ladiv(scale * b[0], scale * b[2], csr, csi);
      x[0] = PQ[0];
      x[2] = PQ[1];
    }
    XNORM = abs(x[0]) + abs(x[2]);
    return scale;
  }
  const cr = [a[0] - wr, a[1], a[2], a[3] - wr], ci = nw === 1 ? [0, 0, 0, 0] : [-wi, 0, 0, -wi];
  let cmax = 0, p = 4;
  for (let j = 0; j < 4; j++) {
    const c = abs(cr[j]) + abs(ci[j]);
    if (c > cmax) {
      cmax = c;
      p = j;
    }
  }
  if (cmax < smini) {
    const bnorm = mx(abs(b[0]) + abs(b[2]), abs(b[1]) + abs(b[3]));
    if (smini < 1 && bnorm > 1 && bnorm > bignum * smini) scale = 1 / bnorm;
    const t = scale / smini;
    for (let k = 0; k < 4; k++) x[k] = t * b[k];
    XNORM = t * bnorm;
    return scale;
  }
  const ur11 = cr[p], cr21 = cr[p ^ 1], ur12 = cr[p ^ 2], cr22 = cr[3 - p];
  const i1 = p & 1, i2 = 1 - i1, k1 = p >> 1, k2 = 1 - k1; // (the rows of b, the rows of x)
  let br1 = b[i1], br2 = b[i2];
  if (nw === 1) {
    const ur11r = 1 / ur11, lr21 = ur11r * cr21;
    let ur22 = cr22 - ur12 * lr21;
    if (abs(ur22) < smini) ur22 = smini;
    br2 -= lr21 * br1;
    const bbnd = mx(abs(br1 * (ur22 * ur11r)), abs(br2));
    if (bbnd > 1 && abs(ur22) < 1 && bbnd >= bignum * abs(ur22)) scale = 1 / bbnd;
    const xr2 = (br2 * scale) / ur22, xr1 = scale * br1 * ur11r - xr2 * (ur11r * ur12);
    x[k1] = xr1;
    x[k2] = xr2;
    XNORM = mx(abs(xr1), abs(xr2));
  } else {
    const ui11 = ci[p], ci21 = ci[p ^ 1], ui12 = ci[p ^ 2], ci22 = ci[3 - p];
    let ur11r: number, ui11r: number, lr21: number, li21: number, ur12s: number, ui12s: number, ur22: number, ui22: number;
    if (p === 0 || p === 3) {
      if (abs(ur11) > abs(ui11)) {
        const t = ui11 / ur11;
        ur11r = 1 / (ur11 * (1 + t * t));
        ui11r = -t * ur11r;
      } else {
        const t = ur11 / ui11;
        ui11r = -1 / (ui11 * (1 + t * t));
        ur11r = -t * ui11r;
      }
      lr21 = cr21 * ur11r;
      li21 = cr21 * ui11r;
      ur12s = ur12 * ur11r;
      ui12s = ur12 * ui11r;
      ur22 = cr22 - ur12 * lr21;
      ui22 = ci22 - ur12 * li21;
    } else {
      ur11r = 1 / ur11;
      ui11r = 0;
      lr21 = cr21 * ur11r;
      li21 = ci21 * ur11r;
      ur12s = ur12 * ur11r;
      ui12s = ui12 * ur11r;
      ur22 = cr22 - ur12 * lr21 + ui12 * li21;
      ui22 = -ur12 * li21 - ui12 * lr21;
    }
    const u22abs = abs(ur22) + abs(ui22);
    if (u22abs < smini) {
      ur22 = smini;
      ui22 = 0;
    }
    let bi1 = b[2 + i1], bi2 = b[2 + i2];
    br2 = br2 - lr21 * br1 + li21 * bi1;
    bi2 = bi2 - li21 * br1 - lr21 * bi1;
    const bbnd = mx((abs(br1) + abs(bi1)) * (u22abs * (abs(ur11r) + abs(ui11r))), abs(br2) + abs(bi2));
    if (bbnd > 1 && u22abs < 1 && bbnd >= bignum * u22abs) {
      scale = 1 / bbnd;
      br1 *= scale;
      bi1 *= scale;
      br2 *= scale;
      bi2 *= scale;
    }
    ladiv(br2, bi2, ur22, ui22);
    const xr2 = PQ[0], xi2 = PQ[1];
    const xr1 = ur11r * br1 - ui11r * bi1 - ur12s * xr2 + ui12s * xi2;
    const xi1 = ui11r * br1 + ur11r * bi1 - ui12s * xr2 - ur12s * xi2;
    x[k1] = xr1;
    x[k2] = xr2;
    x[2 + k1] = xi1;
    x[2 + k2] = xi2;
    XNORM = mx(abs(xr1) + abs(xi1), abs(xr2) + abs(xi2));
  }
  if (XNORM > 1 && cmax > 1 && XNORM > bignum / cmax) {
    const t = cmax / bignum;
    for (let k = 0; k < 4; k++) x[k] *= t;
    XNORM *= t;
    scale *= t;
  }
  return scale;
}

function trevc(n: number, t: F, z: F): void {
  const o = -1 - n, smlnum = SAFMIN * (n / ULP), bignum = (1 - ULP) / smlnum;
  const at = (i: number, j: number) => t[o + i + j * n];
  const cn = new Float64Array(n + 1);
  for (let j = 1; j <= n; j++) for (let i = 1; i < j; i++) cn[j] += abs(at(i, j));
  const scal = (p: number, s: number, len: number) => {
    for (let i = 1; i <= len; i++) t[p + i] *= s;
  };
  for (let ki = n; ki >= 1;) {
    const wr = at(ki, ki), pair = ki > 1 && at(ki, ki - 1) !== 0, kj = ki - 1;
    // the columns of the vector: x(i) = t[x + i] (and y(i), the imaginary parts)
    const y = o + ki * n, x = pair ? y - n : y;
    let wi = 0;
    if (pair) {
      const tkj = at(ki, kj), tjk = at(kj, ki);
      wi = sqrt(abs(tkj)) * sqrt(abs(tjk));
      const [a, b] = abs(tjk) >= abs(tkj) ? [1, wi / tjk] : [-wi / tkj, 1];
      for (let k = 1; k < kj; k++) {
        t[x + k] = -a * t[x + k];
        t[y + k] = -b * t[y + k];
      }
      t[x + kj] = a;
      t[y + ki] = b;
      t[x + ki] = 0;
      t[y + kj] = 0;
    } else {
      for (let k = 1; k < ki; k++) t[x + k] = -t[x + k];
      t[x + ki] = 1;
    }
    const smin = mx(ULP * (abs(wr) + abs(wi)), smlnum), nw = pair ? 2 : 1;
    for (let j = pair ? kj - 1 : ki - 1; j >= 1;) {
      const na = j > 1 && at(j, j - 1) !== 0 ? 2 : 1, i = j - na + 1;
      const xi = pair ? [t[y + i], na === 2 ? t[y + j] : 0] : [0, 0];
      let scale = na === 1
        ? laln2(1, nw, smin, [at(j, j)], [t[x + j], 0, xi[0], 0], wr, wi)
        : laln2(2, nw, smin, [at(i, i), at(j, i), at(i, j), at(j, j)], [t[x + i], t[x + j], xi[0], xi[1]], wr, wi);
      if (XNORM > 1 && mx(cn[i], cn[j]) > bignum / XNORM) {
        if (pair && na === 2) {
          const rec = 1 / XNORM;
          for (let k = 0; k < 4; k++) X[k] *= rec;
          scale *= rec;
        } else {
          for (let k = 0; k < 4; k++) X[k] /= XNORM;
          scale /= XNORM;
        }
      }
      if (scale !== 1) {
        scal(x, scale, ki);
        if (pair) scal(y, scale, ki);
      }
      for (let k = 0; k < na; k++) t[x + i + k] = X[k];
      for (let k = 0; k < na; k++) axpyNeg(t, x + 1, t, o + 1 + (i + k) * n, X[k], i - 1);
      if (pair) {
        for (let k = 0; k < na; k++) t[y + i + k] = X[2 + k];
        for (let k = 0; k < na; k++) axpyNeg(t, y + 1, t, o + 1 + (i + k) * n, X[2 + k], i - 1);
      }
      j = i - 1;
    }
    ki -= nw;
  }
  // z times them, the last BACK columns first: column j needs z's first j only
  const w = new Float64Array(BACK * n);
  for (let je = n; je >= 1; je -= BACK) {
    const js = Math.max(0, je - BACK), c = je - js;
    mul(n, je, c, z, 0, n, t, js * n, n, w);
    z.set(w.subarray(0, c * n), js * n);
  }
}

// kernels/geev's dgeev: the eigenvalues d + i e, and with `vectors` the eigenvectors (z's columns, before their
// normalization), of the balanced matrix h (n x n by columns, destroyed), whose rows and columns outside lo..hi (from
// 1) are already triangular; null if the QR algorithm did not converge. "schur" stops at the Schur form, as dgees: it is
// left in h, and z has the Schur vectors.
export function geev(h: F, n: number, lo: number, hi: number, vectors: boolean | "schur"): { d: F; e: F; z: F | null } | null {
  const d = new Float64Array(n), e = new Float64Array(n), tau = new Float64Array(n), w = new Float64Array(n);
  gehd2(n, lo, hi, h, n, tau, w);
  let z: F | null = null;
  if (vectors) {
    z = new Float64Array(n * n);
    for (let i = 0; i < n; i++) z[i + i * n] = 1;
    for (let i = hi - 1; i >= lo; i--) {
      pollInterrupt();
      larfLeft(hi - i, hi - i, h, i + (i - 1) * n, tau[i - 1], z, i + i * n, n);
    }
  }
  for (let j = 1; j <= n; j++) {
    for (let i = j + 2; i <= n; i++) h[i - 1 + (j - 1) * n] = 0;
    if (j < lo || j > hi || lo === hi) d[j - 1] = h[j - 1 + (j - 1) * n];
  }
  if (lo !== hi) {
    let info = 1, kbot = hi;
    if (n <= NMIN) kbot = info = lahqr(!!vectors, n, lo, hi, h, n, d, e, 0, lo, hi, z, n);
    if (info !== 0 && n >= NL) info = laqr0(!!vectors, n, lo, kbot, h, n, d, e, 0, lo, hi, z, n, true);
    else if (info !== 0) {
      const l = new Float64Array(NL * NL);
      for (let j = 0; j < n; j++) l.set(h.subarray(j * n, j * n + n), j * NL);
      info = laqr0(!!vectors, NL, lo, kbot, l, NL, d, e, 0, lo, hi, z, n, true);
      for (let j = 0; j < n; j++) h.set(l.subarray(j * NL, j * NL + n), j * n);
    }
    if (info !== 0) return null;
  }
  if (vectors === "schur") {
    for (let j = 1; j <= n; j++) for (let i = j + 2; i <= n; i++) h[i - 1 + (j - 1) * n] = 0;
  } else if (z) trevc(n, h, z);
  return { d, e, z };
}
