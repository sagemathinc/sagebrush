// The discrete Fourier transform for numpy.fft: iterative radix-2
// Cooley-Tukey for powers of two, Bluestein's chirp-z algorithm (on top of
// radix-2) for every other length.  Works on one interleaved complex vector
// at a time; lib/numpy/fft.py handles axes, norms and dtypes.  Single
// precision, and inf and nan, go through pocketfft's own arithmetic
// (numpy_pocketfft.ts) instead: execRows chooses.

import * as Obj from "./object";
import { newBuiltinModule } from "./modules";
import { wasmFFT, wasmRfftRows } from "./kernels";
import { admitWork, ARRAY_LIMITS, NDArray, isBoolScalar, ObjArray, objEmpty } from "./numpy";
import * as O from "./ops";
import * as Ty from "./types";
import * as FD from "./fdlibm";
import * as PF from "./numpy_pocketfft";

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
function stockhamI(x: Float64Array, N: number, factors: number[], inverse: boolean) {
  if (wasmFFT(x, N, factors, inverse, twiddle(N), RADIX_CONSTS)) return;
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
        const t1 = jm * step, t2 = 2 * t1, t3 = 3 * t1;
        const w1r = TC[t1], w1i = sg * TS[t1], w2r = TC[t2], w2i = sg * TS[t2], w3r = TC[t3], w3i = sg * TS[t3];
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += 4 * N2) {
          const x0r = X[src], x0i = X[src + 1];
          let ar = X[src + S2], ai = X[src + S2 + 1];
          const x1r = ar * w1r - ai * w1i, x1i = ar * w1i + ai * w1r;
          ar = X[src + 2 * S2];
          ai = X[src + 2 * S2 + 1];
          const x2r = ar * w2r - ai * w2i, x2i = ar * w2i + ai * w2r;
          ar = X[src + 3 * S2];
          ai = X[src + 3 * S2 + 1];
          const x3r = ar * w3r - ai * w3i, x3i = ar * w3i + ai * w3r;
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
        const t1 = jm * step, w1r = TC[t1], w1i = sg * TS[t1];
        for (let blk = 0, src = 2 * jm, dst = 2 * jm; blk < blocks; blk++, src += N2, dst += 2 * N2) {
          const ar = X[src + S2], ai = X[src + S2 + 1];
          const x1r = ar * w1r - ai * w1i, x1i = ar * w1i + ai * w1r;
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
            vr[r] = ar * wr[r] - ai * wi[r];
            vi[r] = ar * wi[r] + ai * wr[r];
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
            vr[r] = ar * wr[r] - ai * wi[r];
            vi[r] = ar * wi[r] + ai * wr[r];
          }
          for (let k = 0; k < R; k++) {
            let sr = vr[0], si = vi[0];
            for (let r = 1; r < R; r++) {
              const t = ((r * k) % R) * st;
              const cr = TC[t], ci = sg * TS[t];
              sr += vr[r] * cr - vi[r] * ci;
              si += vr[r] * ci + vi[r] * cr;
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
  for (let k = 0; k < n; k++) {
    ar[k] = re[k] * cr[k] - im[k] * ci[k];
    ai[k] = re[k] * ci[k] + im[k] * cr[k];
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
    re[k] = r * cr[k] - i * ci[k];
    im[k] = r * ci[k] + i * cr[k];
  }
}

// The FFT of a real sequence of even length n through one complex FFT of
// length n/2 (even samples real, odd samples imaginary) and a split step.
function rfftEven(x: Float64Array, xo: number, n: number, outRe: Float64Array, outIm: Float64Array) {
  const h = n >> 1;
  // the real samples, read as h interleaved complex numbers, are z
  const z = x.slice(xo, xo + n);
  const f = factorize(h);
  if (f && h > 1) stockhamI(z, h, f, false);
  else if (h > 1) {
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
  for (let k = 0; k <= h; k++) {
    const a = k % h, b = (h - k) % h;
    const zar = z[2 * a], zai = z[2 * a + 1], zbr = z[2 * b], zbi = z[2 * b + 1];
    const er = (zar + zbr) / 2, ei = (zai - zbi) / 2; // (Z[k] + conj Z[h-k]) / 2
    const or = (zai + zbi) / 2, oi = -(zar - zbr) / 2; // (Z[k] - conj Z[h-k]) / 2i
    const c = k < n ? TC[k] : 1, sn = k < n ? -TS[k] : 0;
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

// rows x n real values (n even) from d[off..] -> rows x (n/2+1) complex into od from complex index ooff
function rfftRows(d: Float64Array, off: number, R: number, N: number, od: Float64Array, ooff: number): void {
  const H = N / 2 + 1;
  admitFFT(R, N, true);
  const f = factorize(N / 2);
  if (f && wasmRfftRows(d, off, R, N, od, 2 * ooff, f, twiddle(N / 2), twiddle(N), RADIX_CONSTS)) return;
  const re = new Float64Array(H), im = new Float64Array(H);
  for (let r = 0; r < R; r++) {
    rfftEven(d, off + r * N, N, re, im);
    for (let k = 0; k < H; k++) {
      od[2 * (ooff + r * H + k)] = re[k];
      od[2 * (ooff + r * H + k) + 1] = im[k];
    }
  }
}

// rows x n interleaved complex values from complex index off of d, transformed in place
function complexRows(d: Float64Array, off: number, R: number, N: number, inverse: boolean): void {
  admitFFT(1, N, false);
  const f = factorize(N);
  if (f && N > 1) {
    for (let r = 0; r < R; r++) {
      const base = 2 * (off + r * N);
      stockhamI(d.subarray(base, base + 2 * N), N, f, inverse);
    }
    return;
  }
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let r = 0; r < R; r++) {
    const base = 2 * (off + r * N);
    for (let k = 0; k < N; k++) {
      re[k] = d[base + 2 * k];
      im[k] = d[base + 2 * k + 1];
    }
    dft(re, im, inverse);
    for (let k = 0; k < N; k++) {
      d[base + 2 * k] = re[k];
      d[base + 2 * k + 1] = im[k];
    }
  }
}

// pocketfft's plans (numpy_pocketfft.ts), in the table cache
function pfPlan(n: number, real: boolean, single: boolean): PF.Plan {
  return cached("p" + (real ? "r" : "c") + (single ? "s" : "d") + n, PF.planBytes(n, real), () => PF.makePlan(n, real, single));
}

// One transform per row, as NumPy's pocketfft ufuncs do it (numpy/fft/_pocketfft_umath.cpp): src holds rows of nin
// values (complex for kinds 0, a complex FFT, and 2, a real inverse; real for 1, a real forward FFT), cut or padded
// with zeros to the n points transformed; dst gets rows of n complex values (kind 0), n/2+1 complex (1) or n reals
// (2); each times fct (applied to the real and imaginary parts, as pocketfft does, not as a complex product).
// prec 2 is single precision (NumPy's float32 loops), 1 double precision to be rounded to single after (its float64
// loops on float32 data: rounded, their last bits show, and their exact zeros), both pocketfft's own arithmetic,
// operation for operation; prec 0 double precision: pocketfft's arithmetic for a row with an inf or a nan, or with
// values large enough that a sum could overflow (where only its order of operations says which overflow), each row
// decided by its own values; any other row through the faster transforms above, which agree with it to rounding.
function execRows(src: Float64Array, so: number, dst: Float64Array, dO: number, R: number, nin: number, n: number,
                  kind: number, fwd: boolean, fct: number, prec: number): void {
  const cplxIn = kind !== 1, m = Math.min(nin, n), single = prec === 2, H = (n >> 1) + 1;
  // (kind 2 reads the first n/2+1 values only)
  const used = kind === 2 ? Math.min(nin, H) : m;
  // (admitted before anything is allocated: the rows copied, twice that for an odd real transform's complex copy;
  //  a row's scratch and the tables; Bluestein's buffers, powers of two past 2n, for a length with a large prime;
  //  a byte per row)
  let mb = 1;
  if (factorize(n) === null) while (mb < 2 * n) mb *= 2;
  const need = 8 * (3 * R * n + 10 * n + 16 * mb) + R;
  cacheRoom(need);
  admitWork(cacheBytes + need, "the FFT");
  // (a value past big could overflow a fast transform's partial sums, which reach n times the largest value; with
  //  Bluestein's algorithm, for a length L with a prime factor past 13 (n/2 for an even real transform), m L (2L-1)
  //  times, m its power of two, where pocketfft's own transforms may not overflow at all)
  const L = kind === 1 && n % 2 === 0 ? n / 2 : n;
  let sc = n;
  if (L > 1 && factorize(L) === null) {
    let m = 1;
    while (m < 2 * L - 1) m *= 2;
    sc = Math.max(n, m * L * (2 * L - 1));
  }
  const ex = new Uint8Array(R), big = 2 ** 1020 / sc;
  let nex = 0;
  for (let r = 0; r < R; r++) {
    let e = prec > 0;
    const base = (cplxIn ? 2 : 1) * (so + r * nin), len = (cplxIn ? 2 : 1) * used;
    for (let i = 0; i < len && !e; i++) {
      const v = src[base + i];
      if (!(Math.abs(v) < big)) e = true;
    }
    if (e) {
      ex[r] = 1;
      nex++;
    }
  }
  if (nex < R) fastRows(src, so, dst, dO, R, nin, n, kind, fwd, fct);
  if (nex === 0) return;
  const at = (r: number, k: number, im: number) => (k < nin ? src[2 * (so + r * nin + k) + im] : 0);
  const plan = pfPlan(n, kind !== 0, single), row = new Float64Array(kind === 0 ? 2 * n : n);
  for (let r = 0; r < R; r++) {
    if (!ex[r]) continue;
    row.fill(0);
    if (kind === 0) {
      row.set(src.subarray(2 * (so + r * nin), 2 * (so + r * nin + m)));
      PF.execC(plan, row, fct, fwd, single);
      dst.set(row, 2 * (dO + r * n));
    } else if (kind === 1) {
      row.set(src.subarray(so + r * nin, so + r * nin + m));
      PF.execR(plan, row, fct, true, single);
      // (FFTPACK's halfcomplex order R0, R1, I1, ... unpacked; the zero frequency's imaginary part, and the
      //  Nyquist frequency's for n even, are 0)
      const o = 2 * (dO + r * H);
      dst[o] = row[0];
      dst[o + 1] = 0;
      for (let k = 1; k < H; k++) {
        dst[o + 2 * k] = row[2 * k - 1];
        dst[o + 2 * k + 1] = 2 * k < n ? row[2 * k] : 0;
      }
    } else {
      // (the real inverse of the first n/2+1 values: the zero frequency's imaginary part, and the Nyquist
      //  frequency's for n even, ignored)
      row[0] = at(r, 0, 0);
      for (let k = 1; 2 * k < n; k++) {
        row[2 * k - 1] = at(r, k, 0);
        row[2 * k] = at(r, k, 1);
      }
      if (n % 2 === 0 && n > 1) row[n - 1] = at(r, n >> 1, 0);
      PF.execR(plan, row, fct, false, single);
      dst.set(row, dO + r * n);
    }
  }
}

// execRows's faster transforms, of every row
function fastRows(src: Float64Array, so: number, dst: Float64Array, dO: number, R: number, nin: number, n: number,
                  kind: number, fwd: boolean, fct: number): void {
  const m = Math.min(nin, n), H = (n >> 1) + 1;
  if (kind === 0) {
    const x = new Float64Array(2 * R * n);
    for (let r = 0; r < R; r++) x.set(src.subarray(2 * (so + r * nin), 2 * (so + r * nin + m)), 2 * r * n);
    complexRows(x, 0, R, n, !fwd);
    if (fct !== 1) for (let i = 0; i < x.length; i++) x[i] *= fct;
    dst.set(x, 2 * dO);
    return;
  }
  if (kind === 1) {
    const x = new Float64Array(R * n);
    for (let r = 0; r < R; r++) x.set(src.subarray(so + r * nin, so + r * nin + m), r * n);
    if (n >= 2 && n % 2 === 0) rfftRows(x, 0, R, n, dst, dO);
    else {
      const z = new Float64Array(2 * R * n);
      for (let i = 0; i < R * n; i++) z[2 * i] = x[i];
      complexRows(z, 0, R, n, false);
      for (let r = 0; r < R; r++) dst.set(z.subarray(2 * r * n, 2 * (r * n + H)), 2 * (dO + r * H));
    }
    // (the zero frequency's imaginary part, and the Nyquist frequency's for n even, stay 0, as pocketfft leaves
    //  them: not multiplied, so an infinite or negative fct gives 0 there, not nan or -0)
    if (fct !== 1) {
      for (let i = 2 * dO; i < 2 * (dO + R * H); i++) dst[i] *= fct;
      for (let r = 0; r < R; r++) {
        dst[2 * (dO + r * H) + 1] = 0;
        if (n % 2 === 0) dst[2 * (dO + r * H + H - 1) + 1] = 0;
      }
    }
    return;
  }
  // (the Hermitian-symmetric spectrum rebuilt, and transformed as a complex sequence)
  const at = (r: number, k: number, im: number) => (k < nin ? src[2 * (so + r * nin + k) + im] : 0);
  const z = new Float64Array(2 * R * n);
  for (let r = 0; r < R; r++) {
    const b = 2 * r * n;
    z[b] = at(r, 0, 0);
    for (let k = 1; 2 * k < n; k++) {
      z[b + 2 * k] = z[b + 2 * (n - k)] = at(r, k, 0);
      z[b + 2 * k + 1] = at(r, k, 1);
      z[b + 2 * (n - k) + 1] = -at(r, k, 1);
    }
    if (n % 2 === 0 && n > 1) z[b + n] = at(r, n >> 1, 0);
  }
  complexRows(z, 0, R, n, true);
  for (let i = 0; i < R * n; i++) dst[dO + i] = fct !== 1 ? z[2 * i] * fct : z[2 * i];
}

newBuiltinModule("_npfft", (m) => {
  // rows of a contiguous real float64 buffer (rows x n, n even) -> rows x (n/2+1) complex (out buffer)
  m.rfft_rows = Obj.builtin((data: any, rows: any, n: any, out: any) => {
    rfftRows(data.data as Float64Array, data.offset, Number(rows), Number(n), out.data as Float64Array, out.offset);
    return null;
  }, "rfft_rows");
  // transform the rows of an interleaved complex buffer (rows x n), in place
  m.rows = Obj.builtin((data: any, rows: any, n: any, inverse: any) => {
    complexRows(data.data as Float64Array, data.offset, Number(rows), Number(n), !!inverse);
    return null;
  }, "rows");
  // numpy.fft's transforms (lib/numpy/fft.py): src and dst contiguous (complex128 or float64), rows x nin -> rows
  // x n points (kind 0 complex, 1 real forward, 2 real inverse), each times fct (None: "backward", 1), in precision
  // prec (execRows)
  // (fct: a float, or NumPy's reciprocal of a length given as a NumPy scalar or array, which convert as float() does)
  m.exec = Obj.builtin((src: any, dst: any, rows: any, nin: any, n: any, kind: any, fwd: any, fct: any, prec: any) => {
    execRows(src.data as Float64Array, src.offset, dst.data as Float64Array, dst.offset, Number(rows), Number(nin),
      Number(n), Number(kind), !!fwd, fct === null ? 1 : Ty.asDouble(fct)!, Number(prec));
    return null;
  }, "exec");
  // The normalization factor of length n, as NumPy's reciprocal(n) ("forward") or reciprocal(sqrt(n)) ("ortho")
  // computes it in the transform's precision (f4: float32, each step rounded), n converted as NumPy converts it into
  // an array: an int subclass by its int() (its own __int__), an array by its value, anything else by float() (a
  // float subclass's own __float__)
  m.fct = Obj.builtin((n: any, ortho: any, f4: any) => {
    const r = f4 ? Math.fround : (x: number) => x;
    let v: number;
    if (n instanceof NDArray) v = Ty.asDouble(n)!;
    else if (Obj.isinstance(n, Obj.T.int)) {
      // (past int64, NumPy's OverflowError, as its conversion to an int64 array refuses it)
      const i = Ty.intCall(n);
      if (typeof i === "bigint" && (i > 2n ** 63n - 1n || i < -(2n ** 63n))) Obj.raise(Obj.T.OverflowError, "Python int too large to convert to C long");
      v = Number(i);
    } else v = O.fv(Ty.floatCall(n))!;
    return O.mkfloat(r(1 / (ortho ? r(Math.sqrt(r(v))) : r(v))));
  }, "fct");
  // An object array's conjugate as NumPy's conjugate ufunc computes it (hfft and ihfft, lib/numpy/fft.py): each
  // element's own conjugate(), whatever it returns (a list too); without a callable one, a TypeError in NumPy's words
  // (the attribute lookup's error its __cause__). In NumPy's iteration order, so that the element that fails first is
  // NumPy's: axes by decreasing |stride|, C order among equal ones, an axis of negative stride not reversed. A new
  // C-ordered object array of x's shape
  m.conj = Obj.builtin((x: ObjArray) => {
    const sh = x.shape, nd = sh.length, st = x.strides;
    const ax = [...sh.keys()].sort((i, j) => Math.abs(st[j]) - Math.abs(st[i]) || i - j);
    // (the result admitted, as any object array, before any conjugate() is called)
    const res = objEmpty(sh), out = res.data, cs = res.strides, idx: number[] = new Array(nd).fill(0);
    for (let k = 0; k < out.length; k++) {
      let src = x.offset, dst = 0;
      for (let d = 0; d < nd; d++) {
        src += idx[d] * st[d];
        dst += idx[d] * cs[d];
      }
      const v = x.data[src];
      let f: any, cause: any;
      try {
        f = Obj.getattr(v, "conjugate");
      } catch (e) {
        if (!Obj.isinstance(e, Obj.T.BaseException)) throw e;
        cause = e;
      }
      if (cause !== undefined || (typeof f !== "function" && Obj.lookupType(Obj.typeOf(f), "__call__") === undefined)) {
        const e = Obj.newException(Obj.T.TypeError, [`loop of ufunc does not support argument 0 of type ${Obj.typeName(v)} which has no callable conjugate method`]);
        throw cause !== undefined ? Obj.raiseExc(e, cause) : e;
      }
      out[dst] = Obj.callObj(f, []);
      for (let i = nd - 1; i >= 0; i--) {
        if (++idx[ax[i]] < sh[ax[i]]) break;
        idx[ax[i]] = 0;
      }
    }
    return res;
  }, "conj");
  // out=(o,) as numpy.fft's gufunc takes it (lib/numpy/fft.py, axis within o): o's length m along axis gives the
  // transform's length n, returned (m, or 2m-2 and 2m-1 for rfft_n_even and rfft_n_odd); its other dimensions are the
  // loop's, a's broadcast to them, else refused in the words of NumPy's iterator, which shows each operand's
  // dimensions with the transformed one moved last. For n < 1, None (o given back untouched), or, for a single row,
  // NumPy's error: its loop asks pocketfft for a plan of length 0. (With 2 rows or more, NumPy's double-precision
  // loops hand the rows to pocketfft's vectorized transform, which returns at once for no points; its single-precision
  // ones do that from as many rows as a vector of floats holds, 4 in its wheels, and otherwise ask for the plan too:
  // a difference that depends on NumPy's build, test/numpy-fft-deviations.test.ts. Its rfft, for m = 0, takes n
  // as -1 or -2 and crashes the interpreter: here as its fft for m = 0.)
  m.out_dims = Obj.builtin((name: any, a: any, o: any, axis: any) => {
    const ax = Number(axis), os: number[] = o.shape, as: number[] = a.shape;
    const sig = name === "ifft" || name === "irfft" ? "(m),()->(n)" : "(n),()->(m)";
    if (os.length < 1)
      Obj.raise(Obj.T.ValueError, `${name}: Output operand 0 does not have enough dimensions (has 0, gufunc core with signature ${sig} requires 1)`);
    const nOut = os[ax], other = os.filter((_, i) => i !== ax), mine = as.filter((_, i) => i !== ax);
    const fmt = (sh: (number | string)[]) => "(" + sh.join(",") + ")";
    const L = Math.max(other.length, mine.length), b: number[] = [];
    for (let i = 0; i < L; i++) {
      const x = other[other.length - L + i] ?? 1, y = mine[mine.length - L + i] ?? 1;
      if (x !== y && x !== 1 && y !== 1)
        Obj.raise(Obj.T.ValueError, `operands could not be broadcast together with remapped shapes [original->remapped]: ${fmt(as)}->${fmt([...mine, "newaxis"])} ()->() ${fmt(os)}->${fmt([...other, nOut])}  and requested shape (${nOut})`);
      b.push(x === 1 ? y : x);
    }
    if (b.length > other.length)
      Obj.raise(Obj.T.ValueError, "output operand requires a reduction along dimension -1, but the reduction is not enabled. The dimension size of 1 does not match the expected output shape.");
    if (b.some((d, i) => d !== other[i]))
      Obj.raise(Obj.T.ValueError, `non-broadcastable output operand with shape ${fmt(os)} [remapped to ${fmt([nOut, ...other.slice().reverse()])}] doesn't match the broadcast shape ${fmt([...b, nOut])}`);
    const n = name === "rfft_n_even" ? 2 * nOut - 2 : name === "rfft_n_odd" ? 2 * nOut - 1 : nOut;
    if (n >= 1) return n;
    if (other.reduce((p, d) => p * d, 1) === 1) Obj.raise(Obj.T.RuntimeError, "zero-length FFT requested");
    return null;
  }, "out_dims");
  // A transform's output length as NumPy's empty_like takes it in a shape (PyArray_PyIntAsIntp): a bool refused, an
  // array of one or more dimensions too (whatever its size); else operator.index's integer
  m.length = Obj.builtin((v: any) => {
    if (isBoolScalar(v)) Obj.raise(Obj.T.TypeError, "an integer is required");
    if (v instanceof NDArray && v.ndim > 0) Obj.raise(Obj.T.TypeError, "only integer scalar arrays can be converted to a scalar index");
    return O.index(v);
  }, "length");
});
