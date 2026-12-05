// The discrete Fourier transform for numpy.fft: iterative radix-2
// Cooley-Tukey for powers of two, Bluestein's chirp-z algorithm (on top of
// radix-2) for every other length.  Works on one interleaved complex vector
// at a time; lib/numpy/fft.py handles axes, norms and real transforms.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { wasmFFT, wasmRfftRows } from "./kernels";
import { admitWork, ARRAY_LIMITS } from "./numpy";
import { NDArray } from "./numpy";
import * as FD from "./fdlibm";

// cos/sin of 2 pi/3, 4 pi/3, 2 pi/5, 4 pi/5, for the WebAssembly kernels
// (the same values stockhamI computes)
const RADIX_CONSTS = Float64Array.from([3, 5].flatMap((R) => [
  FD.cos((2 * Math.PI) / R), FD.sin((2 * Math.PI) / R), FD.cos((4 * Math.PI) / R), FD.sin((4 * Math.PI) / R),
]));

// cos and sin of 2 pi k/n, from the angle reduced to the first octant, as
// pocketfft computes its twiddles: quarter turns are exact (cos(pi/2) is 0,
// not 6e-17) and the table is symmetric, so a real input's transform has no
// rounding noise where NumPy's has none.
export function cs2pi(k: number, n: number): [number, number] {
  k %= n;
  const q = Math.floor((4 * k) / n), r = 4 * k - q * n; // 2 pi k/n = q pi/2 + (pi/2) r/n
  let c: number, s: number;
  if (r === 0) [c, s] = [1, 0];
  else if (2 * r <= n) [c, s] = [FD.cos((Math.PI / 2) * (r / n)), FD.sin((Math.PI / 2) * (r / n))];
  else [c, s] = [FD.sin((Math.PI / 2) * ((n - r) / n)), FD.cos((Math.PI / 2) * ((n - r) / n))];
  return q === 0 ? [c, s] : q === 1 ? [-s, c] : q === 2 ? [-c, -s] : [s, -c];
}

// The tables kept between transforms (bit-reversal tables, twiddles,
// Bluestein's chirps), in one cache that counts their bytes (daybreak2's
// LIMIT-PR56-2): before a transform is admitted, the oldest are dropped until
// what stays cached and what the transform needs fit the cache's bound
// together (admitFFT); and as each table is made, the oldest give way until it fits, so what stays cached never
// passes the bound, however a transform nests its tables. A table that alone passes the bound is used and not kept:
// the transform still runs, uncached. Least recently used first. The bound is 4 GiB, a browser's array cap, wherever
// the arrays' cap is larger: the desktop app's engine keeps no more tables than a browser does.
let fftCacheMax = 2 ** 32;
const cacheBound = () => Math.min(fftCacheMax, ARRAY_LIMITS.bytes);
const cache = new Map<string, { bytes: number; v: any }>();
let cacheBytes = 0;
function cached<V>(key: string, bytes: number, make: () => V): V {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit.v;
  }
  const v = make();
  if (bytes > cacheBound()) return v;
  cacheRoom(bytes);
  cache.set(key, { bytes, v });
  cacheBytes += bytes;
  return v;
}
function cacheRoom(need: number): void {
  for (const [key, e] of cache) {
    if (cacheBytes + need <= cacheBound()) break;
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

// Per-size tables: twiddles cos/sin(2*pi*k/n) for k < n/2 and the bit-reversal permutation.
function table(n: number) {
  return cached("t" + n, 12 * n, () => {
    const c = new Float64Array(n >> 1), s = new Float64Array(n >> 1);
    for (let k = 0; k < n >> 1; k++) {
      [c[k], s[k]] = cs2pi(k, n);
    }
    const rev = new Uint32Array(n);
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      rev[i] = j;
    }
    return { c, s, rev };
  });
}

function fft2(re: Float64Array, im: Float64Array, inverse: boolean) {
  const n = re.length;
  if (n <= 1) return;
  const { c, s, rev } = table(n);
  for (let i = 1; i < n; i++) {
    const j = rev[i];
    if (i < j) {
      const tr = re[i], ti = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = tr;
      im[j] = ti;
    }
  }
  const sgn = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const wr = c[t], wi = sgn * s[t];
        const a = i + k, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// Bluestein's chirp z: per length n, the chirp and its transformed conjugate
function chirp(n: number, inverse: boolean) {
  let m = 1;
  while (m < 2 * n - 1) m <<= 1;
  return cached("c" + n + (inverse ? "i" : "f"), 16 * n + 16 * m, () => {
    const sg = inverse ? 1 : -1;
    const cr = new Float64Array(n), ci = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      const t = (Math.PI * ((k * k) % (2 * n))) / n;
      cr[k] = FD.cos(t);
      ci[k] = sg * FD.sin(t);
    }
    const br = new Float64Array(m), bi = new Float64Array(m);
    br[0] = cr[0];
    bi[0] = -ci[0];
    for (let k = 1; k < n; k++) {
      br[k] = br[m - k] = cr[k];
      bi[k] = bi[m - k] = -ci[k];
    }
    dft(br, bi, false);
    return { m, cr, ci, br, bi };
  });
}

// Mixed-radix Stockham autosort FFT for lengths whose prime factors are
// small (as pocketfft handles them): stage by stage, radix R combines
// transforms of size Ns into size Ns*R; twiddles from one table per length.
function factorize(n: number): number[] | null {
  const f: number[] = [];
  while (n % 4 === 0) {
    f.push(4);
    n /= 4;
  }
  for (const p of [2, 3, 5, 7, 11, 13]) {
    while (n % p === 0) {
      f.push(p);
      n /= p;
    }
  }
  return n === 1 ? f : null;
}
function twiddle(n: number) {
  return cached("w" + n, 16 * n, () => {
    const c = new Float64Array(n), s = new Float64Array(n);
    for (let k = 0; k < n; k++) {
      [c[k], s[k]] = cs2pi(k, n);
    }
    return { c, s };
  });
}
// x: interleaved complex (re, im, re, im ...) of length 2N; result back in x.
function stockhamI(x: Float64Array, N: number, factors: number[], inverse: boolean, exactUnit = false) {
  if (!exactUnit && wasmFFT(x, N, factors, inverse, twiddle(N), RADIX_CONSTS)) return;
  const { c: TC, s: TS } = twiddle(N);
  const sg = inverse ? 1 : -1;
  let X: Float64Array<ArrayBufferLike> = x, Y: Float64Array<ArrayBufferLike> = new Float64Array(2 * N);
  const vr = new Float64Array(16), vi = new Float64Array(16), wr = new Float64Array(16), wi = new Float64Array(16);
  let Ns = 1;
  for (const R of factors) {
    const stride = N / R, blocks = stride / Ns, step = N / (Ns * R);
    const S2 = 2 * stride, N2 = 2 * Ns;
    if (R === 4) {
      for (let jm = 0; jm < Ns; jm++) {
        const unit = exactUnit && jm === 0;
        const t1 = jm * step, t2 = 2 * t1, t3 = 3 * t1;
        const w1r = TC[t1], w1i = sg * TS[t1], w2r = TC[t2], w2i = sg * TS[t2], w3r = TC[t3], w3i = sg * TS[t3];
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += 4 * N2) {
          const x0r = X[src], x0i = X[src + 1];
          let ar = X[src + S2], ai = X[src + S2 + 1];
          const x1r = unit ? ar : ar * w1r - ai * w1i, x1i = unit ? ai : ar * w1i + ai * w1r;
          ar = X[src + 2 * S2];
          ai = X[src + 2 * S2 + 1];
          const x2r = unit ? ar : ar * w2r - ai * w2i, x2i = unit ? ai : ar * w2i + ai * w2r;
          ar = X[src + 3 * S2];
          ai = X[src + 3 * S2 + 1];
          const x3r = unit ? ar : ar * w3r - ai * w3i, x3i = unit ? ai : ar * w3i + ai * w3r;
          const s0r = x0r + x2r, s0i = x0i + x2i, d0r = x0r - x2r, d0i = x0i - x2i;
          const s1r = x1r + x3r, s1i = x1i + x3i, d1r = x1r - x3r, d1i = x1i - x3i;
          Y[dst] = s0r + s1r;
          Y[dst + 1] = s0i + s1i;
          Y[dst + N2] = d0r - sg * d1i;
          Y[dst + N2 + 1] = d0i + sg * d1r;
          Y[dst + 2 * N2] = s0r - s1r;
          Y[dst + 2 * N2 + 1] = s0i - s1i;
          Y[dst + 3 * N2] = d0r + sg * d1i;
          Y[dst + 3 * N2 + 1] = d0i - sg * d1r;
        }
      }
    } else if (R === 2) {
      for (let jm = 0; jm < Ns; jm++) {
        const unit = exactUnit && jm === 0;
        const t1 = jm * step, w1r = TC[t1], w1i = sg * TS[t1];
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += 2 * N2) {
          const ar = X[src + S2], ai = X[src + S2 + 1];
          const x1r = unit ? ar : ar * w1r - ai * w1i, x1i = unit ? ai : ar * w1i + ai * w1r;
          const x0r = X[src], x0i = X[src + 1];
          Y[dst] = x0r + x1r;
          Y[dst + 1] = x0i + x1i;
          Y[dst + N2] = x0r - x1r;
          Y[dst + N2 + 1] = x0i - x1i;
        }
      }
    } else if (R === 3 || R === 5) {
      const C1 = FD.cos((2 * Math.PI) / R), SN1 = FD.sin((2 * Math.PI) / R);
      const C2 = FD.cos((4 * Math.PI) / R), SN2 = FD.sin((4 * Math.PI) / R);
      for (let jm = 0; jm < Ns; jm++) {
        for (let r = 1; r < R; r++) {
          const t = r * jm * step;
          wr[r] = TC[t];
          wi[r] = sg * TS[t];
        }
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += R * N2) {
          const x0r = X[src], x0i = X[src + 1];
          for (let r = 1; r < R; r++) {
            const ar = X[src + r * S2], ai = X[src + r * S2 + 1];
            const unit = exactUnit && jm === 0;
            vr[r] = unit ? ar : ar * wr[r] - ai * wi[r];
            vi[r] = unit ? ai : ar * wi[r] + ai * wr[r];
          }
          if (R === 3) {
            const t1r = vr[1] + vr[2], t1i = vi[1] + vi[2], t2r = vr[1] - vr[2], t2i = vi[1] - vi[2];
            const Ar = x0r - 0.5 * t1r, Ai = x0i - 0.5 * t1i, Br = SN1 * t2r, Bi = SN1 * t2i;
            Y[dst] = x0r + t1r;
            Y[dst + 1] = x0i + t1i;
            Y[dst + N2] = Ar - sg * Bi;
            Y[dst + N2 + 1] = Ai + sg * Br;
            Y[dst + 2 * N2] = Ar + sg * Bi;
            Y[dst + 2 * N2 + 1] = Ai - sg * Br;
          } else {
            const t1r = vr[1] + vr[4], t1i = vi[1] + vi[4], t2r = vr[2] + vr[3], t2i = vi[2] + vi[3];
            const t3r = vr[1] - vr[4], t3i = vi[1] - vi[4], t4r = vr[2] - vr[3], t4i = vi[2] - vi[3];
            const A1r = x0r + C1 * t1r + C2 * t2r, A1i = x0i + C1 * t1i + C2 * t2i;
            const A2r = x0r + C2 * t1r + C1 * t2r, A2i = x0i + C2 * t1i + C1 * t2i;
            const B1r = SN1 * t3r + SN2 * t4r, B1i = SN1 * t3i + SN2 * t4i;
            const B2r = SN2 * t3r - SN1 * t4r, B2i = SN2 * t3i - SN1 * t4i;
            Y[dst] = x0r + t1r + t2r;
            Y[dst + 1] = x0i + t1i + t2i;
            Y[dst + N2] = A1r - sg * B1i;
            Y[dst + N2 + 1] = A1i + sg * B1r;
            Y[dst + 4 * N2] = A1r + sg * B1i;
            Y[dst + 4 * N2 + 1] = A1i - sg * B1r;
            Y[dst + 2 * N2] = A2r - sg * B2i;
            Y[dst + 2 * N2 + 1] = A2i + sg * B2r;
            Y[dst + 3 * N2] = A2r + sg * B2i;
            Y[dst + 3 * N2 + 1] = A2i - sg * B2r;
          }
        }
      }
    } else {
      const st = N / R;
      for (let jm = 0; jm < Ns; jm++) {
        for (let r = 1; r < R; r++) {
          const t = r * jm * step;
          wr[r] = TC[t];
          wi[r] = sg * TS[t];
        }
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += R * N2) {
          vr[0] = X[src];
          vi[0] = X[src + 1];
          for (let r = 1; r < R; r++) {
            const ar = X[src + r * S2], ai = X[src + r * S2 + 1];
            const unit = exactUnit && jm === 0;
            vr[r] = unit ? ar : ar * wr[r] - ai * wi[r];
            vi[r] = unit ? ai : ar * wi[r] + ai * wr[r];
          }
          for (let k = 0; k < R; k++) {
            let sr = vr[0], si = vi[0];
            for (let r = 1; r < R; r++) {
              const t = ((r * k) % R) * st;
              const cr = TC[t], ci = sg * TS[t];
              const unit = exactUnit && t === 0;
              sr += unit ? vr[r] : vr[r] * cr - vi[r] * ci;
              si += unit ? vi[r] : vr[r] * ci + vi[r] * cr;
            }
            Y[dst + k * N2] = sr;
            Y[dst + k * N2 + 1] = si;
          }
        }
      }
    }
    [X, Y] = [Y, X];
    Ns *= R;
  }
  if (X !== x) x.set(X);
}

function stockham(re: Float64Array, im: Float64Array, factors: number[], inverse: boolean) {
  const N = re.length, x = new Float64Array(2 * N);
  for (let k = 0; k < N; k++) {
    x[2 * k] = re[k];
    x[2 * k + 1] = im[k];
  }
  stockhamI(x, N, factors, inverse);
  for (let k = 0; k < N; k++) {
    re[k] = x[2 * k];
    im[k] = x[2 * k + 1];
  }
}

function dft(re: Float64Array, im: Float64Array, inverse: boolean) {
  const n = re.length;
  if (n <= 1) return;
  const f = factorize(n);
  if (f) return stockham(re, im, f, inverse);
  const { m, cr, ci, br, bi } = chirp(n, inverse);
  const ar = new Float64Array(m), ai = new Float64Array(m);
  // Bound the growth of both FFTs and the pointwise product. Only reduce
  // inputs near overflow, and use a power of two to preserve significands.
  const growth = 8 * m ** 3;
  let scale = 1;
  for (let k = 0; k < n; k++) {
    const v = Math.max(Math.abs(re[k]), Math.abs(im[k]));
    if (Number.isFinite(v) && v > Number.MAX_VALUE / growth) {
      scale = 1 / growth;
      break;
    }
  }
  for (let k = 0; k < n; k++) {
    const r = re[k] * scale, i = im[k] * scale;
    ar[k] = r * cr[k] - i * ci[k];
    ai[k] = r * ci[k] + i * cr[k];
  }
  dft(ar, ai, false);
  for (let k = 0; k < m; k++) {
    const r = ar[k] * br[k] - ai[k] * bi[k], i = ar[k] * bi[k] + ai[k] * br[k];
    ar[k] = r;
    ai[k] = i;
  }
  dft(ar, ai, true);
  for (let k = 0; k < n; k++) {
    const r = ar[k] / m, i = ai[k] / m;
    re[k] = (r * cr[k] - i * ci[k]) / scale;
    im[k] = (r * ci[k] + i * cr[k]) / scale;
  }
}

function halfSum(a: number, b: number): number {
  const sum = a + b;
  return !Number.isFinite(sum) && Number.isFinite(a) && Number.isFinite(b) ? a / 2 + b / 2 : sum / 2;
}

// The FFT of a real sequence of even length n through one complex FFT of
// length n/2 (even samples real, odd samples imaginary) and a split step.
function rfftEven(x: Float64Array, xo: number, n: number, outRe: Float64Array, outIm: Float64Array, finite: boolean) {
  const h = n >> 1;
  if (!finite && allZero(x, xo + 1, xo + n)) {
    outRe.fill(x[xo]);
    outIm.fill(0);
    return;
  }
  // the real samples, read as h interleaved complex numbers, are z
  const z = x.slice(xo, xo + n);
  const f = factorize(h);
  if (f && h > 1) stockhamI(z, h, f, false, !finite);
  else if (h > 1) {
    if (!finite) refuseNonfiniteReal();
    const zr = new Float64Array(h), zi = new Float64Array(h);
    for (let k = 0; k < h; k++) {
      zr[k] = z[2 * k];
      zi[k] = z[2 * k + 1];
    }
    dft(zr, zi, false);
    for (let k = 0; k < h; k++) {
      z[2 * k] = zr[k];
      z[2 * k + 1] = zi[k];
    }
  }
  const { c: TC, s: TS } = twiddle(n);
  outRe[0] = z[0] + z[1];
  outRe[h] = z[0] - z[1];
  outIm[0] = outIm[h] = 0;
  for (let k = 1; k < h; k++) {
    const a = k, b = h - k;
    const zar = z[2 * a], zai = z[2 * a + 1], zbr = z[2 * b], zbi = z[2 * b + 1];
    // At the quarter turn the two packed bins coincide, so the split
    // reduces to conjugation.
    if (a === b) {
      outRe[k] = zar;
      outIm[k] = -zai;
      continue;
    }
    if (!finite && ![zar, zai, zbr, zbi].every(Number.isFinite)) refuseNonfiniteReal();
    const er = halfSum(zar, zbr), ei = halfSum(zai, -zbi); // (Z[k] + conj Z[h-k]) / 2
    const or = halfSum(zai, zbi), oi = halfSum(zbr, -zar); // (Z[k] - conj Z[h-k]) / 2i
    const c = TC[k], sn = -TS[k];
    outRe[k] = er + (or * c - oi * sn);
    outIm[k] = ei + (or * sn + oi * c);
  }
}

// A transform's scratch: rows x n real (rfft) or complex values copied into
// WebAssembly, a row's re and im, the twiddle tables, and for a length with
// a prime factor past 5 Bluestein's chirp buffers (powers of two past 2n),
// all admitted before any is allocated (LIMIT-PR55-3)
function admitFFT(rows: number, n: number, real: boolean): void {
  let m = 1;
  if (factorize(real ? n / 2 : n) === null) while (m < 2 * n) m *= 2;
  const need = 8 * (2 * rows * n + 8 * n + 16 * m);
  // (the cached tables count too: the oldest dropped first to make room)
  cacheRoom(need);
  admitWork(cacheBytes + need, "the FFT");
}

// The packed real kernel can overflow while doubling a term before halving
// it. Keep its fast path for rows whose input bound makes that safe.
function safePacked(d: Float64Array, base: number, count: number, n: number): boolean {
  const bound = Number.MAX_VALUE / (2 * n);
  for (let i = base; i < base + count; i++) if (!(Math.abs(d[i]) <= bound)) return false;
  return true;
}

// A finite row past a kernel's bound is transformed scaled down by a power
// of two, in its buffer (the caller's copy), and the result scaled back up,
// so that no intermediate term overflows where the result itself is finite.
// rowShift is that power (0 for a row within the bound).
function rowShift(d: Float64Array, base: number, count: number, bound: number): number {
  let top = 0;
  for (let i = base; i < base + count; i++) top = Math.max(top, Math.abs(d[i]));
  let shift = 0;
  for (; top > bound; top /= 2) shift++;
  return shift;
}

function scaleRow(d: Float64Array, base: number, count: number, factor: number): void {
  for (let i = base; i < base + count; i++) d[i] *= factor;
}

// pocketfft's cost model (as NumPy's): whether it transforms a real or
// complex length by Bluestein's algorithm rather than by its own passes.
function fftCost(n: number): number {
  let r = 0, m = n;
  for (; m % 2 === 0; m /= 2) r += 2;
  for (let p = 3; p * p <= m; p += 2) for (; m % p === 0; m /= p) r += p <= 5 ? p : 1.1 * p;
  if (m > 1) r += m <= 5 ? m : 1.1 * m;
  return r * n;
}
function npBluestein(n: number, real: boolean): boolean {
  if (n < 50) return false;
  let top = 1, m = n;
  for (let p = 2; p * p <= m; p++) for (; m % p === 0; m /= p) top = p;
  if (Math.max(top, m) ** 2 <= n) return false;
  return 2 * fftCost(smoothAbove(2 * n - 1)) * 1.5 < (real ? 0.5 : 1) * fftCost(n);
}
// The least 11-smooth number at or above t: each product of powers of 11,
// 7, 5 and 3 below the best so far, doubled up to t.
function smoothAbove(t: number): number {
  let best = Infinity;
  for (let a = 1; a < best; a *= 11) {
    for (let b = a; b < best; b *= 7) {
      for (let c = b; c < best; c *= 5) {
        for (let e = c; e < best; e *= 3) {
          let x = e;
          while (x < t) x *= 2;
          best = Math.min(best, x);
        }
      }
    }
  }
  return best;
}

// The exactly-zero parts of an even-length real forward transform get
// NumPy's signs. The DC and Nyquist bins are sums of the row (alternating
// for Nyquist), -0 only where every term is -0; every other real part is +0,
// and an imaginary part is -0 at the bins k = o 2^(2i+1) below n/2 (o the
// odd part of n), +0 elsewhere. (Lengths NumPy transforms by Bluestein's
// algorithm take the complex kernel: lib/numpy/fft.py.)
function zeroSigns(x: Float64Array, xo: number, d: Float64Array, offset: number, rows: number, n: number): void {
  const H = n / 2 + 1;
  let o = n;
  while (o % 2 === 0) o /= 2;
  for (let r = 0; r < rows; r++) {
    const src = xo + r * n, row = offset + 2 * r * H;
    let dc = true, nyquist = true;
    for (let j = 0; j < n; j++) {
      dc &&= Object.is(x[src + j], -0);
      nyquist &&= Object.is(x[src + j], j % 2 ? 0 : -0);
    }
    for (let k = row; k < row + 2 * H; k++) if (d[k] === 0) d[k] = 0;
    for (let k = 2 * o; k < n / 2; k *= 4) if (d[row + 2 * k + 1] === 0) d[row + 2 * k + 1] = -0;
    if (dc && d[row] === 0) d[row] = -0;
    if (nyquist && d[row + n] === 0) d[row + n] = -0;
  }
}

function finishRow(d: Float64Array, base: number, count: number, scale: number, single: boolean, finite: boolean,
                   step = 1): boolean {
  let overflow = false;
  for (let k = base; k < base + count; k += step) {
    // A single-precision transform holds its unscaled spectrum in single
    // precision before scaling.
    const x = single ? Math.fround(d[k]) : d[k];
    const y = single ? Math.fround(x * scale) : x * scale;
    if (finite && (!Number.isFinite(x) || !Number.isFinite(y))) overflow = true;
    d[k] = y;
  }
  return overflow;
}

function finiteRow(d: Float64Array, base: number, count: number): boolean {
  for (let k = base; k < base + count; k++) if (!Number.isFinite(d[k])) return false;
  return true;
}

function allZero(d: Float64Array, start: number, end: number): boolean {
  for (let k = start; k < end; k++) if (d[k] !== 0) return false;
  return true;
}

// A row of complex zeros: bit 0 set where its real parts are all -0, bit 1
// where its imaginary parts are; -1 for a row with a nonzero part, or (when
// uniform) with a part that mixes -0 and +0.
function zeroRow(d: Float64Array, base: number, n: number, uniform: boolean): number {
  let all = 3, some = 0;
  for (let k = base; k < base + 2 * n; k++) {
    if (d[k] !== 0) return -1;
    const bit = 1 << (k - base) % 2;
    if (Object.is(d[k], -0)) some |= bit;
    else all &= ~bit;
  }
  return uniform && some & ~all ? -1 : all;
}

function refuseNonfiniteReal(): never {
  return Obj.raise(Obj.T.NotImplementedError, "this real FFT cannot transform non-finite data with its current kernel");
}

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
      if (method === undefined && !(operand instanceof NDArray)) continue;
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
  m.bluestein = Obj.builtin((n: any) => npBluestein(Number(n), true), "bluestein");
  // rows of a contiguous real float64 buffer (rows x n, n even) -> rows x (n/2+1) complex (out buffer)
  m.rfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any, scale: any = 1, single: any = false) => {
    const R = Number(rows), N = Number(n), H = N / 2 + 1;
    const s = scale instanceof Obj.FloatBox ? scale.v : Number(scale);
    admitFFT(R, N, true);
    const d = data.data as Float64Array, od = out.data as Float64Array;
    const f = factorize(N / 2);
    const offset = 2 * out.offset;
    if (f && safePacked(d, data.offset, R * N, N) &&
        wasmRfftRows(d, data.offset, R, N, od, offset, f, twiddle(N / 2), twiddle(N), RADIX_CONSTS)) {
      zeroSigns(d, data.offset, od, offset, R, N);
      return finishRow(od, offset, 2 * R * H, s, !!single, true);
    }
    const re = new Float64Array(H), im = new Float64Array(H);
    let overflow = false;
    for (let r = 0; r < R; r++) {
      const base = data.offset + r * N;
      const finite = finiteRow(d, base, N);
      // (safePacked's bound; a row past it is transformed as it is first, and
      // scaled only where that overflows: a part finite unscaled met no
      // overflow and is kept, subnormals included, and only the others are
      // taken from the scaled transform)
      const shift = finite ? rowShift(d, base, N, Number.MAX_VALUE / (2 * N)) : 0;
      rfftEven(d, base, N, re, im, finite);
      const dst = offset + 2 * r * H;
      for (let k = 0; k < H; k++) {
        od[dst + 2 * k] = re[k];
        od[dst + 2 * k + 1] = im[k];
      }
      if (shift && !finiteRow(od, dst, 2 * H)) {
        scaleRow(d, base, N, 2 ** -shift);
        rfftEven(d, base, N, re, im, finite);
        for (let k = 0, up = 2 ** shift; k < H; k++) {
          if (!Number.isFinite(od[dst + 2 * k])) od[dst + 2 * k] = re[k] * up;
          if (!Number.isFinite(od[dst + 2 * k + 1])) od[dst + 2 * k + 1] = im[k] * up;
        }
      }
      zeroSigns(d, base, od, dst, 1, N);
      overflow = finishRow(od, dst, 2 * H, s, !!single, finite) || overflow;
    }
    return overflow;
  }, "rfft_rows");
  // transform the rows of an interleaved complex buffer (rows x n), in place
  m.rows = Obj.builtin((data: any, rows: any, n: any, inverse: any, scale: any = 1, single: any = false, real: any = false) => {
    const R = Number(rows), N = Number(n);
    const s = scale instanceof Obj.FloatBox ? scale.v : Number(scale);
    admitFFT(1, N, false);
    const d = data.data as Float64Array; // an ndarray's buffer (contiguous complex128)
    const f = factorize(N);
    let overflow = false;
    let re: Float64Array | undefined, im: Float64Array | undefined;
    let keep: Float64Array | undefined, first: Float64Array | undefined;
    let blue: boolean | undefined;
    for (let r = 0; r < R; r++) {
      const base = 2 * (data.offset + r * N);
      const finite = finiteRow(d, base, 2 * N);
      // (a stage's terms stay within 4 N times the row's largest component;
      // a row past that is transformed as it is first, and scaled only where
      // that overflows: a part finite unscaled met no overflow and is kept,
      // subnormals included, and only the others are taken from the scaled
      // transform)
      let shift = finite && N > 2 ? rowShift(d, base, 2 * N, Number.MAX_VALUE / (4 * N)) : 0;
      if (shift) (keep ??= new Float64Array(2 * N)).set(d.subarray(base, base + 2 * N));
      for (let scaled = false; ; scaled = true) {
        if (N === 2) {
          // The radix-2 butterfly's unit twiddle leaves both components alone,
          // including when one is infinite.
          const ar = d[base], ai = d[base + 1], br = d[base + 2], bi = d[base + 3];
          d[base] = ar + br;
          d[base + 1] = ai + bi;
          d[base + 2] = ar - br;
          d[base + 3] = ai - bi;
        } else if (N > 1) {
          // A row of zeros of a length NumPy doesn't take to Bluestein's
          // algorithm: NumPy's passes give +0 but at the DC bin, the row's sum,
          // where each part is all -0 or all +0, and (as found) any row of zeros
          // where this kernel takes the length to Bluestein's algorithm. Where
          // both do, it gives NumPy's signs, but at the Nyquist bin below.
          const zeros = finite ? zeroRow(d, base, N, !!f) : -1;
          if (zeros >= 0 && !(real && inverse) && !(blue ??= npBluestein(N, !!real))) {
            d.fill(0, base, base + 2 * N);
            d[base] = zeros & 1 ? -0 : 0;
            d[base + 1] = zeros & 2 ? -0 : 0;
          } else if (!finite && allZero(d, base + 2, base + 2 * N)) {
            for (let k = base + 2; k < base + 2 * N; k += 2) {
              d[k] = d[base];
              d[k + 1] = d[base + 1];
            }
          } else if (f) {
            if (real && !finite && f.length > 1) refuseNonfiniteReal();
            stockhamI(d.subarray(base, base + 2 * N), N, f, !!inverse, !!real && !finite);
          } else {
            if (real && !finite) refuseNonfiniteReal();
            re ??= new Float64Array(N);
            im ??= new Float64Array(N);
            for (let k = 0; k < N; k++) {
              re[k] = d[base + 2 * k];
              im[k] = d[base + 2 * k + 1];
            }
            dft(re, im, !!inverse);
            for (let k = 0; k < N; k++) {
              d[base + 2 * k] = re[k];
              d[base + 2 * k + 1] = im[k];
            }
            // (NumPy's Bluestein transform of zeros: a +0 Nyquist real part
            // forward, imaginary part inverse)
            if (zeros >= 0 && !real && N % 2 === 0) d[base + N + (inverse ? 1 : 0)] = 0;
          }
        }
        if (!shift || scaled) break;
        if (finiteRow(d, base, 2 * N)) {
          shift = 0;
          break;
        }
        (first ??= new Float64Array(2 * N)).set(d.subarray(base, base + 2 * N));
        d.set(keep!, base);
        scaleRow(d, base, 2 * N, 2 ** -shift);
      }
      if (shift) {
        scaleRow(d, base, 2 * N, 2 ** shift);
        for (let k = 0; k < 2 * N; k++) if (Number.isFinite(first![k])) d[base + k] = first![k];
      }
      if (real && !inverse) {
        d[base + 1] = 0; // real DC bin
        if (N % 2 === 0) {
          // (an even length NumPy takes to Bluestein's algorithm: its Nyquist bin's zeros are +0)
          if (d[base + N] === 0) d[base + N] = 0;
          d[base + N + 1] = 0;
        }
      }
      overflow = finishRow(d, base, 2 * N, s, !!single, finite, real && inverse ? 2 : 1) || overflow;
    }
    return overflow;
  }, "rows");
});
