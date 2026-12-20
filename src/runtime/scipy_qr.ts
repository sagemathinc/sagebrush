// GEQRF, GEQP3 and GERQF, and their explicit Q factors (LAPACK
// 3.12, see NOTICE.md). Row-major, complex values interleaved. The BLAS
// summation orders below are for the single-threaded Haswell oracle.
import { fma32, fma64, fmaParts, gemvN, gemvT } from "./numpy";
import { glibcHypot } from "./libm";
import { pollInterrupt } from "./ops";

// xLAMCH('Epsilon') is half the spacing at one. xLARFG rescales
// below the smallest normal divided by epsilon.
const eps32 = 2 ** -24, eps64 = 2 ** -53;
const safe32 = 2 ** -126 / eps32, safe64 = 2 ** -1022 / eps64;
// ILAENV for GEQRF, GERQF and their explicit Q routines.
const nb = 32, nx = 128;
type Vec = Float64Array | Float32Array;
const identity = (x: number) => x;
const precision = (a: Vec) => a instanceof Float32Array ? Math.fround : identity;
function workspace(a: Vec, n: number): Vec {
  return a instanceof Float32Array ? new Float32Array(n) : new Float64Array(n);
}

// x87 nrm2 rounds the squares, partial sums and square root to 64
// significant bits *before* the store to single or double. All terms are positive.
// Keep an integer significand and a power-of-two scale for each lane.
function rounded(x: bigint, shift: number): bigint {
  if (shift <= 0) return x << BigInt(-shift);
  const n = BigInt(shift);
  return (x + (1n << (n - 1n)) - 1n + ((x >> n) & 1n)) >> n;
}

export function norm(a: Vec, off: number, stride: number, length: number, d: number): number {
  const acc = [0n, 0n, 0n, 0n], exp = [0, 0, 0, 0];
  function add(i: number, x: bigint, e: number) {
    if (!x) return;
    if (acc[i]) {
      const common = Math.min(e, exp[i]);
      x = (x << BigInt(e - common)) + (acc[i] << BigInt(exp[i] - common));
      e = common;
    }
    const shift = x.toString(2).length - 64;
    acc[i] = rounded(x, shift);
    exp[i] = e + shift;
  }
  const end = length * d - (length * d % 8);
  for (let j = 0; j < length; j++, off += stride) {
    for (let h = 0; h < d; h++) {
      const v = a[off + h];
      if (!Number.isFinite(v)) return Math.abs(v);
      if (v === 0) continue;
      const [m, e] = fmaParts(v);
      const sq = m * m, shift = sq.toString(2).length - 64;
      add(j * d < end ? (j * d + h) % 4 : h, rounded(sq, shift), 2 * e + shift);
    }
  }
  for (const j of [2, 1, 3]) add(0, acc[j], exp[j]);
  if (!acc[0]) return 0;
  // Scale to a 64-bit root. One integer Newton step from binary64 is
  // enough for its floor (correct a possible one-unit overshoot).
  const shift = 63 + ((exp[0] - 63) & 1);
  const s = acc[0] << BigInt(shift);
  let r = BigInt(Math.floor(Math.sqrt(Number(s))));
  r = (r + s / r) >> 1n;
  if (r * r > s) --r;
  if (s > r * r + r) ++r;
  const e = (exp[0] - shift) / 2;
  const drop = a instanceof Float32Array ? Math.max(40, -149 - e) : Math.max(11, -1074 - e);
  return precision(a)(Number(rounded(r, drop)) * 2 ** (e + drop));
}

// xLADIV(1, x + iy), with |x| >= |y| after xLARFG's choice of beta.
function inverse(x: number, y: number, single: boolean): [number, number] {
  const f = single ? Math.fround : identity;
  const large = single ? (2 - 2 ** -23) * 2 ** 126 : Number.MAX_VALUE / 2;
  const small = 2 * (single ? safe32 : safe64);
  const scale = Math.abs(x) >= large ? 0.5 : Math.abs(x) <= small ? (single ? 2 ** 49 : 2 ** 107) : 1;
  x *= scale;
  y *= scale;
  const r = f(y / x), t = f(1 / f(x + f(y * r)));
  const im = r === 0 ? 0 + f(y * f(-1 / x)) : -r;
  return [f(t * scale), f(f(im * t) * scale)];
}

// The unit-stride complex SCAL loop always multiplies both components in
// groups of 16 singles or eight doubles. Its tail and strided path special-case zero parts,
// including for zero tau (observable through the signs of zeros).
function scaleVector(a: Vec, p: number, st: number, n: number, d: number, x: number, y: number, unit: boolean) {
  const f = precision(a), bulk = unit ? n - n % (a instanceof Float32Array ? 16 : 8) : 0;
  for (let j = 0; j < n; j++, p += st) {
    if (d === 1) a[p] *= x;
    else {
      const u = a[p], v = a[p + 1];
      if (j < bulk || (x !== 0 && y !== 0)) {
        a[p] = f(u * x) - f(v * y);
        a[p + 1] = f(u * y) + f(v * x);
      } else if (x === 0 && y === 0) a[p] = a[p + 1] = 0;
      else if (y === 0) {
        a[p] = u * x;
        a[p + 1] = v * x;
      } else {
        a[p] = -v * y;
        a[p + 1] = u * y;
      }
    }
  }
}

// xLARFG. The pivot is first for QR, last for RQ. In either case the
// other entries are visited in increasing subscript order.
function larfg(a: Vec, pivot: number, tail: number, st: number, n: number, d: number, tau: Vec, i: number, unit: boolean) {
  const single = a instanceof Float32Array, f = precision(a);
  const small = single ? safe32 : safe64;
  let x = a[pivot], y = d === 2 ? a[pivot + 1] : 0;
  let u = norm(a, tail, st, n, d);
  if (u === 0 && y === 0) return;
  function beta() {
    const w = Math.max(Math.abs(x), Math.abs(y), u);
    if (!Number.isFinite(w)) return x < 0 || Object.is(x, -0) ? w : -w;
    const sq = (v: number) => f(f(v / w) ** 2);
    const sum = d === 1 ? f(1 + sq(Math.min(Math.abs(x), u))) : f(f(sq(x) + sq(y)) + sq(u));
    const z = f(w * f(Math.sqrt(sum)));
    return x < 0 || Object.is(x, -0) ? z : -z;
  }
  let b = beta(), count = 0;
  while (Math.abs(b) < small && count < 20) {
    count++;
    scaleVector(a, tail, st, n, d, 1 / small, 0, unit);
    x /= small;
    y /= small;
    b /= small;
  }
  if (count) {
    u = norm(a, tail, st, n, d);
    b = beta();
  }
  tau[i] = f(b - x) / b;
  if (d === 1) scaleVector(a, tail, st, n, d, f(1 / f(x - b)), 0, unit);
  else {
    tau[i + 1] = -y / b;
    const [r, s] = inverse(f(x - b), y, single);
    scaleVector(a, tail, st, n, d, r, s, unit);
    a[pivot + 1] = 0;
  }
  while (count--) b *= small;
  a[pivot] = b;
}

// GEMV(C) reduces four complex lanes for single precision, two
// for double. GEMV(N) adds groups of four columns to each output.
function cgemv(trans: boolean, rows: number, cols: number, a: Vec, off: number, ld: number,
               x: Vec, start: number, stride: number, work: Vec, ar = 1, ai = 0, add = false, colMajor = false) {
  const single = a instanceof Float32Array, f = precision(a), fma = single ? fma32 : fma64;
  const lanes = trans ? (single ? 4 : 2) : 1;
  const outputs = trans ? cols : rows, k = trans ? rows : cols;
  const si = trans !== colMajor ? 2 : ld, sj = trans !== colMajor ? ld : 2;
  const real = new Float64Array(4), imag = new Float64Array(4);
  function reduce(v: Float64Array) {
    if (lanes === 1) return v[0];
    if (lanes === 2) return v[0] + v[1];
    return f(f(v[0] + v[2]) + f(v[1] + v[3]));
  }
  for (let i = 0; i < outputs; i++) {
    let re = 0, im = 0, j = 0;
    // F times the auxiliary vector is the only unit-stride N product.
    const stop = trans ? k - k % 4 : i >= rows - rows % 4 ? 0 : k - k % (colMajor && add ? 2 : 4);
    while (j < stop) {
      const end = trans ? stop : Math.min(j + 4, stop);
      for (let l = 0; l < lanes; l++) {
        let rr = 0, ri = 0, ir = 0, ii = 0;
        for (let t = j + l; t < end; t += lanes) {
          const p = off + i * si + t * sj, q = start + t * stride;
          rr = fma(a[p], x[q], rr);
          ri = fma(a[p], x[q + 1], ri);
          ir = fma(a[p + 1], x[q], ir);
          ii = fma(a[p + 1], x[q + 1], ii);
        }
        real[l] = f(trans ? rr + ii : rr - ii);
        imag[l] = f(trans ? ri - ir : ri + ir);
      }
      re = f(re + reduce(real));
      im = f(im + reduce(imag));
      j = end;
    }
    let tr = trans ? 0 : re, ti = trans ? 0 : im;
    for (; j < k; j++) {
      const p = off + i * si + j * sj, q = start + j * stride;
      const u = a[p], v = trans ? -a[p + 1] : a[p + 1];
      tr = f(tr + f(f(u * x[q]) - f(v * x[q + 1])));
      ti = f(ti + f(f(u * x[q + 1]) + f(v * x[q])));
    }
    const oldR = add ? work[2 * i] : 0, oldI = add ? work[2 * i + 1] : 0;
    work[2 * i] = (trans ? f(oldR + f(f(ar * re) - f(ai * im))) : oldR) + f(f(ar * tr) - f(ai * ti));
    work[2 * i + 1] = (trans ? f(oldI + f(f(ar * im) + f(ai * re))) : oldI) + f(f(ar * ti) + f(ai * tr));
  }
}

// xLARF on a row-major submatrix. The reflector's implicit one has
// already been installed. xGER(C) scales the second vector first.
function larf(right: boolean, d: number, a: Vec, off: number, ld: number, rows: number, cols: number,
              v: Vec, start: number, stride: number, tr: number, ti: number, w: Vec) {
  if ((tr === 0 && ti === 0) || !rows || !cols) return;
  function zero(x: Vec, i: number) { return x[i] === 0 && (d === 1 || x[i + 1] === 0); }
  if (right) {
    while (cols && zero(v, start + (cols - 1) * stride)) --cols;
    while (rows) {
      let j = 0;
      while (j < cols && zero(a, off + (rows - 1) * ld + j * d)) j++;
      if (j < cols) break;
      rows--;
    }
  } else {
    while (rows && zero(v, start + (rows - 1) * stride)) --rows;
    while (cols) {
      let i = 0;
      while (i < rows && zero(a, off + i * ld + (cols - 1) * d)) i++;
      if (i < rows) break;
      cols--;
    }
  }
  const single = a instanceof Float32Array, f = precision(a), fma = single ? fma32 : fma64;
  if (d === 2) cgemv(!right, rows, cols, a, off, ld, v, start, stride, w);
  else if (right) gemvN(single, rows, cols, a, off, ld, 1, rows + 1, v, start, stride, false, w);
  else gemvT(single, cols, rows, a, off, 1, ld, v, start, stride, w);
  const x = right ? w : v, y = right ? v : w;
  // Only the complete GER strips use fused operations.
  const bulk = rows - rows % (single ? 32 : 16);
  for (let j = 0; j < cols; j++) {
    const q = right ? start + j * stride : j * d;
    // Even zero multipliers participate in the update (signed zeros).
    const r = d === 1 ? f(-tr * y[q]) : f(f(-tr * y[q]) - f(ti * y[q + 1]));
    const s = d === 2 ? f(f(tr * y[q + 1]) - f(ti * y[q])) : 0;
    for (let i = 0, p = off + j * d; i < rows; i++, p += ld) {
      const h = right ? i * d : start + i * stride;
      const fused = i < bulk;
      if (d === 1) a[p] = fused ? fma(x[h], r, a[p]) : a[p] + f(x[h] * r);
      else if (fused) {
        a[p] = fma(-x[h + 1], s, fma(x[h], r, a[p]));
        a[p + 1] = fma(x[h], s, fma(x[h + 1], r, a[p + 1]));
      } else {
        a[p] += f(f(x[h] * r) - f(x[h + 1] * s));
        a[p + 1] += f(f(x[h] * s) + f(x[h + 1] * r));
      }
    }
  }
}

function conjugate(a: Vec, start: number, end: number) {
  for (let j = start + 1; j < end; j += 2) a[j] = -a[j];
}

// C += sign * A B. Each operand may be transposed (by its strides)
// and conjugated. The real kernel uses four accumulators for a lone
// last column. Complex 4 or 8 by 6 tiles interleave real and imaginary
// products, the fringes finish the four dot products separately.
function gemm(d: number, m: number, n: number, k: number, sign: number,
              a: Vec, pa: number, ai: number, ak: number, ca: boolean,
              b: Vec, pb: number, bk: number, bj: number, cb: boolean,
              c: Vec, pc: number, ci: number, cj: number, triangular = false) {
  // Large inner dimensions are packed in chunks. Split the last
  // two roughly in half, aligned to the kernel's row unroll.
  const single = a instanceof Float32Array, f = precision(a), fma = single ? fma32 : fma64;
  const align = single ? 8 : 4;
  const chunk = single ? (d === 1 ? 320 : 256) : (d === 1 ? 256 : 192);
  function panel(len: number) {
    return len <= chunk ? len : Math.min(chunk, Math.ceil(Math.floor(len / 2) / align) * align);
  }
  const firstRows = panel(m);
  while (k > chunk) {
    const size = panel(k);
    gemm(d, m, n, size, sign, a, pa, ai, ak, ca, b, pb, bk, bj, cb, c, pc, ci, cj);
    pa += size * ak;
    pb += size * bk;
    k -= size;
  }
  for (let i = 0; i < m; i++) {
    for (let j = 0; j < n; j++) {
      let u = pa + i * ai, v = pb + j * bj;
      const p = pc + i * ci + j * cj;
      let r = 0, s = 0, t = 0, w = 0;
      if (d === 1) {
        if (single) {
          // SGEMM processes pairs of six-column tiles, then groups of
          // four. Some eight-row strips use separate even and odd sums.
          const rows = m - m % 8, paired = n - n % 12;
          const split = !triangular && i < rows && (j < paired
            ? rows >= 16 && ((i < 8 && j % 12 < 6) || (i >= rows - 8 && (j % 12 < 6) === (rows % 16 === 0)))
            : j < n - n % 4);
          if (split) {
            let h = 0;
            for (; h < k - k % 8; h += 2, u += 2 * ak, v += 2 * bk) {
              r = fma32(a[u], b[v], r);
              s = fma32(a[u + ak], b[v + bk], s);
            }
            for (; h < k; h++, u += ak, v += bk) r = fma32(a[u], b[v], r);
            r = f(r + s);
          } else {
            for (let h = 0; h < k; h++, u += ak, v += bk) r = fma32(a[u], b[v], r);
          }
        } else if (triangular && (i >= m - m % 4 || j >= n - n % 8)) {
          for (let h = 0; h < k; h++, u += ak, v += bk) r += a[u] * b[v];
        } else if (!triangular && j === n - 1 && n % 2 && i < m - m % 4) {
          let h = 0;
          for (; h < k - k % 8; h += 4, u += 4 * ak, v += 4 * bk) {
            r = fma64(a[u], b[v], r);
            s = fma64(a[u + ak], b[v + bk], s);
            t = fma64(a[u + 2 * ak], b[v + 2 * bk], t);
            w = fma64(a[u + 3 * ak], b[v + 3 * bk], w);
          }
          for (; h < k; h++, u += ak, v += bk) r = fma64(a[u], b[v], r);
          r = r + s + (t + w);
        } else {
          for (let h = 0; h < k; h++, u += ak, v += bk) r = fma64(a[u], b[v], r);
        }
      } else {
        // After the first packed block of rows, the four-column
        // remainder also uses the alternating complex kernel.
        const fringe = n % 6;
        const tile = !triangular && i < m - m % align &&
          j < n - fringe + (i >= firstRows && fringe >= 4 ? 4 : 0);
        for (let h = 0; h < k; h++, u += ak, v += bk) {
          const x = ca ? -a[u + 1] : a[u + 1], y = cb ? -b[v + 1] : b[v + 1];
          r = fma(a[u], b[v], r);
          s = fma(x, b[v], tile ? -s : s);
          if (tile) {
            r = fma(-x, y, r);
            s = fma(-a[u], y, -s);
          } else {
            t = fma(x, y, t);
            w = fma(a[u], cb ? -y : y, w);
          }
        }
        const real = f(r - t), imag = tile ? s : f(cb ? w - s : s + w);
        // The alternating add/subtract kernel keeps the imaginary
        // accumulator negated. Include the signed imaginary zero of
        // the coefficient when adding the product back to C.
        if (tile || cb) {
          c[p + 1] = -(-c[p + 1] + sign * imag) + (sign * 0) * real;
          c[p] += sign * real + (sign * 0) * imag;
        } else {
          c[p + 1] += sign * imag + (sign * 0) * real;
          c[p] += sign * real - (sign * 0) * imag;
        }
        continue;
      }
      c[p] += sign * r;
    }
  }
}

// xLAQPS stores the delayed updates in F. A pivot only materializes
// its own column and the current row. A cancellation ends the panel
// early, so exact norms can be refreshed after the matrix update.
function pivoted(a: Vec, m: number, n: number, d: number, tau: Vec, perm: Int32Array, work: Vec, fixed: boolean) {
  const k = Math.min(m, n), ld = n * d;
  const round = precision(a), single = a instanceof Float32Array;
  const threshold = round(Math.sqrt(single ? eps32 : eps64));
  const vn = workspace(a, n), exact = workspace(a, n);
  for (let j = 0; j < n; j++) {
    perm[j] = j;
    if (!fixed) vn[j] = exact[j] = norm(a, j * d, ld, m, d);
  }
  const f = workspace(a, k > nx ? nb * ld : 0), aux = workspace(a, nb * d);
  const refresh = new Int32Array(n);
  let pending = 0;
  let first = 0;
  for (let i = 0; i < k; i++) {
    pollInterrupt();
    const block = !fixed && i < k - nx, prev = i - first;
    // IDAMAX on nonnegative norms. A tie keeps the first column.
    let best = i;
    if (!fixed) for (let j = i + 1; j < n; j++) if (vn[j] > vn[best]) best = j;
    if (best !== i) {
      for (const data of block ? [a, f] : [a]) {
        const end = data === a ? m : prev;
        for (let h = 0; h < end; h++) {
          for (let l = h * ld; l < h * ld + d; l++) {
            const u = l + i * d, v = l + best * d;
            [data[u], data[v]] = [data[v], data[u]];
          }
        }
      }
      [perm[i], perm[best]] = [perm[best], perm[i]];
      vn[best] = vn[i];
      exact[best] = exact[i];
    }
    const p = i * (ld + d), base = i * ld + first * d;
    if (block && prev) {
      // SGEMV takes the sign in the input vector, DGEMV in the sum.
      for (let j = 0; j < prev; j++) {
        aux[j * d] = (d === 1 && single ? -1 : 1) * f[j * ld + i * d];
        if (d === 2) aux[j * d + 1] = -f[j * ld + i * d + 1];
      }
      for (let j = 0; j < m - i; j++)
        for (let l = 0; l < d; l++) work[j * d + l] = a[p + j * ld + l];
      if (d === 1) gemvN(single, m - i, prev, a, base, ld, d, m, aux, 0, d, false, work, true, single ? 1 : -1);
      else cgemv(false, m - i, prev, a, base, ld, aux, 0, d, work, -1, -0, true);
      for (let j = 0; j < m - i; j++)
        for (let l = 0; l < d; l++) a[p + j * ld + l] = work[j * d + l];
    }
    larfg(a, p, p + ld, ld, m - i - 1, d, tau, i * d, true);
    const b = a[p], r = tau[i * d], s = d === 2 ? tau[i * d + 1] : 0;
    a[p] = 1;
    if (block) {
      const col = f.subarray(prev * ld, (prev + 1) * ld);
      col.fill(0);
      const tail = col.subarray((i + 1) * d);
      if (d === 1) gemvT(single, n - i - 1, m - i, a, p + d, d, ld, a, p, ld, tail, r);
      else cgemv(true, m - i, n - i - 1, a, p + d, ld, a, p, ld, tail, r, s);
      if (prev) {
        const y = col.subarray(first * d);
        if (d === 1) {
          gemvT(single, prev, m - i, a, base, d, ld, a, p, ld, aux, -r);
          gemvN(single, n - first, prev, f, first * d, d, ld, n - first, aux, 0, d, true, y, true);
        } else {
          cgemv(true, m - i, prev, a, base, ld, a, p, ld, aux, -r, -s);
          cgemv(false, n - first, prev, f, first * d, ld, aux, 0, d, y, 1, 0, true, true);
        }
      }
      if (d === 1) {
        for (let j = 0; j <= prev; j++) aux[j] = -a[base + j];
        gemvN(single, n - i - 1, prev + 1, f, i + 1, 1, ld, n, aux, 0, 1, false, work);
        for (let j = 0; j < n - i - 1; j++) a[p + 1 + j] += work[j];
      } else gemm(d, 1, n - i - 1, prev + 1, -1, a, base, ld, d, false,
                  f, (i + 1) * d, ld, d, true, a, p + d, ld, d);
    } else {
      larf(false, d, a, p + d, ld, m - i, n - i - 1, a, p, ld, r, -s, work);
    }
    a[p] = b;
    if (fixed) continue;
    for (let j = i + 1; j < n; j++) {
      if (vn[j] === 0) continue;
      const h = i * ld + j * d;
      const size = d === 1 ? Math.abs(a[h]) : single ? round(Math.hypot(a[h], a[h + 1])) : glibcHypot(a[h], a[h + 1]);
      const ratio = round(size / vn[j]);
      // xLAQP2 and xLAQPS round this subtraction differently.
      const t = Math.max(0, block ? round(round(1 + ratio) * round(1 - ratio)) : round(1 - round(ratio * ratio)));
      if (round(t * round(round(vn[j] / exact[j]) ** 2)) <= threshold) refresh[pending++] = j;
      else vn[j] *= round(Math.sqrt(t));
    }
    if (block && (pending || prev + 1 === nb || i + 1 === k - nx)) {
      gemm(d, m - i - 1, n - i - 1, prev + 1, -1, a, base + ld, ld, d, false,
           f, (i + 1) * d, ld, d, true, a, p + ld + d, ld, d);
      first = i + 1;
    }
    while (pending) {
      const j = refresh[--pending];
      vn[j] = exact[j] = norm(a, (i + 1) * ld + j * d, ld, m - i - 1, d);
    }
  }
}

// Matrix views for the block products. The triangular part of V is
// expanded once, so the same strides serve both forward columnwise
// QR and backward rowwise RQ (stored here as its adjoint).
class Matrix {
  constructor(readonly data: Vec, readonly pos: number, readonly row: number,
              readonly col: number, readonly conj = false) {}
  at(i: number, j: number) {
    return new Matrix(this.data, this.pos + i * this.row + j * this.col, this.row, this.col, this.conj);
  }
  adj() { return new Matrix(this.data, this.pos, this.col, this.row, !this.conj); }
}

function product(d: number, m: number, n: number, k: number, a: Matrix, b: Matrix,
                 triangular: boolean, c?: Matrix, sign = 1) {
  const out = c ?? new Matrix(workspace(a.data, m * n * d), 0, n * d, d);
  gemm(d, m, n, k, sign, a.data, a.pos, a.row, a.col, a.conj,
       b.data, b.pos, b.row, b.col, b.conj, out.data, out.pos, out.row, out.col, triangular);
  return out;
}

// xLARFT. For each pair of subpanels form -T1 (V1^H V2) T2,
// starting with the unit triangular part of the second subpanel.
function larft(d: number, rq: boolean, len: number, v: Matrix, tau: Vec) {
  const t = new Matrix(workspace(tau, nb * nb * d), 0, nb * d, d);
  for (let i = 0; i < nb; i++) t.data.set(tau.subarray(i * d, (i + 1) * d), i * (nb + 1) * d);
  for (let h = 1; h < nb; h *= 2) {
    for (let start = 0; start < nb; start += 2 * h) {
      const i = rq ? start + h : start, j = rq ? start : start + h;
      const diag = rq ? len - nb + j : j, tail = rq ? 0 : diag + h;
      const u = product(d, h, h, h, v.at(diag, i).adj(), v.at(diag, j), true);
      product(d, h, h, rq ? diag : len - tail, v.at(tail, i).adj(), v.at(tail, j), false, u);
      const w = product(d, h, h, h, t.at(i, i), u, true);
      product(d, h, h, h, w, t.at(j, j), true, t.at(i, j), -1);
    }
  }
  return t;
}

// xLARFB. C has 'width' rows (RQ) or columns (QR). W starts
// with C V or C^H V and is multiplied by T (GERQF) or T^H.
function blockReflect(d: number, rq: boolean, formingQ: boolean, len: number, width: number,
                      packed: Matrix, tau: Vec, c: Matrix) {
  if (!width) return;
  const v = new Matrix(workspace(tau, len * nb * d), 0, nb * d, d);
  const diag = rq ? len - nb : 0, tail = rq ? 0 : nb;
  for (let j = 0; j < nb; j++) {
    v.data[(diag + j) * v.row + j * d] = 1;
    for (let i = rq ? 0 : j + 1; i < (rq ? diag + j : len); i++) {
      const p = i * v.row + j * d, u = packed.pos + i * packed.row + j * packed.col;
      v.data[p] = packed.data[u];
      if (d === 2) v.data[p + 1] = rq ? -packed.data[u + 1] : packed.data[u + 1];
    }
  }
  const t = larft(d, rq, len, v, tau);
  const a = rq ? c : c.adj(), vd = v.at(diag, 0), vt = v.at(tail, 0);
  const w = product(d, width, nb, nb, a.at(0, diag), vd, true);
  product(d, width, nb, len - nb, a.at(0, tail), vt, false, w);
  const y = product(d, width, nb, nb, w, formingQ ? t.adj() : t, true);
  if (rq) product(d, width, len - nb, nb, y, vt.adj(), false, c.at(0, tail), -1);
  else product(d, len - nb, width, nb, vt, y.adj(), false, c.at(tail, 0), -1);
  const z = product(d, width, nb, nb, y, vd.adj(), true);
  for (let i = 0; i < width; i++) {
    for (let j = 0; j < nb; j++) {
      const p = a.pos + i * a.row + (diag + j) * a.col, u = i * z.row + j * d;
      a.data[p] -= z.data[u];
      if (d === 2) a.data[p + 1] += (rq ? -1 : 1) * z.data[u + 1];
    }
  }
}

// Extra float64 slots for the panel buffers. Includes the delayed
// updates, V, the three work matrices of LARFB and the small triangular
// products. The final Q and the linear work vectors are counted separately.
export function qrPanelWork(m: number, n: number) {
  return nb + (Math.min(m, n) > nx ? nb * (5 * (m + n) + 4 * nb) : 0);
}

// (fixed: private, for SciPy-faithful trust-constr and SLSQP (lib/scipy/_trust.py, _slsqp.py) only: GEQR2 with every
// column fixed, no pivoting, the same reflectors and tail norms as GEQP3; scipy.linalg's public modes never set it)
export function scipyQR(a: Vec, m: number, n: number, d: number, rq: boolean, nq: number, pivoting: boolean, fixed = false) {
  const k = Math.min(m, n), ld = n * d;
  const tau = workspace(a, k * d), perm = new Int32Array(n);
  const work = workspace(a, Math.max(m, n) * d);
  const q = workspace(a, nq * (rq ? n : m) * d);
  const blocks = k > nx ? Math.ceil((k - nx) / nb) * nb : 0;
  if (rq) {
    // xGERQ2 on each panel, followed by the deferred update.
    const rest = k - blocks;
    for (let i = k - 1; i >= 0; i--) {
      pollInterrupt();
      const row = m - k + i, col = n - k + i, v = row * ld, p = v + col * d;
      if (d === 2) conjugate(a, v, p + d);
      larfg(a, p, v, d, col, d, tau, i * d, m === 1);
      const b = a[p];
      a[p] = 1;
      const first = i < rest ? 0 : m - k + rest + Math.floor((i - rest) / nb) * nb;
      larf(true, d, a, first * ld, ld, row - first, col + 1, a, v, d, tau[i * d], d === 2 ? tau[i * d + 1] : 0, work);
      a[p] = b;
      if (d === 2) conjugate(a, v, p);
      if (i >= rest && row === first)
        blockReflect(d, true, false, col + nb, row, new Matrix(a, v, d, ld), tau.subarray(i * d), new Matrix(a, 0, ld, d));
    }
    // xORGR2 / xUNGR2
    for (let j = 0; j < nq - k; j++) q[j * ld + (n - nq + j) * d] = 1;
    for (let i = 0; nq && i < k; i++) {
      pollInterrupt();
      const row = nq - k + i, col = n - k + i, v = row * ld, p = v + col * d;
      const src = (m - k + i) * ld;
      const first = i < rest ? 0 : nq - k + rest + Math.floor((i - rest) / nb) * nb;
      if (i >= rest && row === first)
        blockReflect(d, true, true, col + nb, row, new Matrix(a, src, d, ld), tau.subarray(i * d), new Matrix(q, 0, ld, d));
      q.set(a.subarray(src, src + col * d), v);
      if (d === 2) conjugate(q, v, p);
      q[p] = 1;
      const r = tau[i * d], s = d === 2 ? tau[i * d + 1] : 0;
      larf(true, d, q, first * ld, ld, row - first, col + 1, q, v, d, r, -s, work);
      scaleVector(q, v, d, col, d, -r, -s, nq === 1);
      if (d === 2) conjugate(q, v, p);
      q[p] = 1 - r;
      if (d === 2) q[p + 1] = 0 + s;
    }
  } else {
    if (pivoting || fixed) pivoted(a, m, n, d, tau, perm, work, fixed);
    else {
      // xGEQR2 updates only the current panel. Beyond the crossover
      // xLARFT and xLARFB apply it to all remaining columns at once.
      for (let i = 0; i < k; i++) {
        pollInterrupt();
        const p = i * (ld + d), end = i >= blocks ? n : (Math.floor(i / nb) + 1) * nb;
        larfg(a, p, p + ld, ld, m - i - 1, d, tau, i * d, true);
        const b = a[p];
        a[p] = 1;
        larf(false, d, a, p + d, ld, m - i, end - i - 1, a, p, ld, tau[i * d], d === 2 ? -tau[i * d + 1] : 0, work);
        a[p] = b;
        if (i < blocks && i + 1 === end) {
          const start = end - nb;
          blockReflect(d, false, false, m - start, n - end, new Matrix(a, start * (ld + d), ld, d),
                       tau.subarray(start * d), new Matrix(a, start * ld + end * d, ld, d));
        }
      }
    }
    // xORG2R / xUNG2R
    const lq = nq * d;
    for (let j = k; j < nq; j++) q[j * (lq + d)] = 1;
    for (let i = k - 1; nq && i >= 0; i--) {
      pollInterrupt();
      const p = i * (lq + d), r = tau[i * d], s = d === 2 ? tau[i * d + 1] : 0;
      for (let j = i + 1; j < m; j++) {
        for (let h = i * d; h < i * d + d; h++) q[j * lq + h] = a[j * ld + h];
      }
      q[p] = 1;
      const end = i >= blocks ? nq : (Math.floor(i / nb) + 1) * nb;
      if (i < blocks && i + 1 === end) {
        const start = end - nb;
        blockReflect(d, false, true, m - start, nq - end, new Matrix(a, start * (ld + d), ld, d),
                     tau.subarray(start * d), new Matrix(q, start * lq + end * d, lq, d));
      }
      larf(false, d, q, p + d, lq, m - i, end - i - 1, q, p, lq, r, s, work);
      scaleVector(q, p + lq, lq, m - i - 1, d, -r, -s, true);
      q[p] = 1 - r;
      if (d === 2) q[p + 1] = 0 - s;
    }
  }
  return { a, tau, perm, q };
}
