// The bit generators and distributions behind numpy.random, reproducing
// NumPy's streams: MT19937 with NumPy's legacy seeding and the legacy
// algorithms of RandomState (np.random.seed / rand / randn / randint ...),
// and PCG64 seeded through NumPy's SeedSequence for np.random.default_rng.
// Algorithms follow numpy/random/src (mt19937, pcg64, distributions,
// legacy-distributions) and numpy/random/bit_generator.pyx.

import * as Obj from "./object";
import * as O from "./ops";
import { newBuiltinModule } from "./modules";
import { NDArray, empty, toDtype, admitArray, admitWork } from "./numpy";
import { glibcLog as crlog, glibcExp, glibcLog1p, glibcPow, LOG_TABLES, EXP_TABLES } from "./libm";
import { KI, WI, FI, KE, WE, FE, ZIGGURAT_NOR_R, ZIGGURAT_NOR_INV_R, ZIGGURAT_EXP_R } from "./ziggurat_data";
import { wasmRandom } from "./kernels";

const { T, raise } = Obj;
const M64 = (1n << 64n) - 1n;
const M128 = (1n << 128n) - 1n;

// ------------------------------------------------------------------ MT19937

class MT19937 {
  key = new Uint32Array(624);
  pos = 624;
  hasGauss = 0; // (a C int, as NumPy's: set_state keeps the value given, get_state returns it)
  gauss = 0;
  seed(s: number) {
    let seed = s >>> 0;
    for (let i = 0; i < 624; i++) {
      this.key[i] = seed;
      seed = (Math.imul(1812433253, seed ^ (seed >>> 30)) + i + 1) >>> 0;
    }
    this.pos = 624;
    this.hasGauss = 0;
    this.gauss = 0;
  }
  // init_by_array, for array seeds
  seedArray(init: number[]) {
    this.seed(19650218);
    const k = this.key;
    let i = 1, j = 0;
    for (let n = Math.max(624, init.length); n > 0; n--) {
      k[i] = ((k[i] ^ Math.imul(k[i - 1] ^ (k[i - 1] >>> 30), 1664525)) + init[j] + j) >>> 0;
      i++;
      j++;
      if (i >= 624) {
        k[0] = k[623];
        i = 1;
      }
      if (j >= init.length) j = 0;
    }
    for (let n = 623; n > 0; n--) {
      k[i] = ((k[i] ^ Math.imul(k[i - 1] ^ (k[i - 1] >>> 30), 1566083941)) - i) >>> 0;
      i++;
      if (i >= 624) {
        k[0] = k[623];
        i = 1;
      }
    }
    k[0] = 0x80000000;
    this.pos = 624;
    this.hasGauss = 0;
  }
  private gen() {
    const k = this.key;
    let y: number, i: number;
    for (i = 0; i < 624 - 397; i++) {
      y = (k[i] & 0x80000000) | (k[i + 1] & 0x7fffffff);
      k[i] = k[i + 397] ^ (y >>> 1) ^ (-(y & 1) & 0x9908b0df);
    }
    for (; i < 623; i++) {
      y = (k[i] & 0x80000000) | (k[i + 1] & 0x7fffffff);
      k[i] = k[i + (397 - 624)] ^ (y >>> 1) ^ (-(y & 1) & 0x9908b0df);
    }
    y = (k[623] & 0x80000000) | (k[0] & 0x7fffffff);
    k[623] = k[396] ^ (y >>> 1) ^ (-(y & 1) & 0x9908b0df);
    this.pos = 0;
  }
  next32(): number {
    if (this.pos === 624) this.gen();
    let y = this.key[this.pos++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }
  nextDouble(): number {
    const a = this.next32() >>> 5, b = this.next32() >>> 6;
    return (a * 67108864.0 + b) / 9007199254740992.0;
  }
  next64(): bigint {
    return (BigInt(this.next32()) << 32n) | BigInt(this.next32());
  }
}

// ------------------------------------------------------------------ PCG64 and SeedSequence

const PCG_MULT = 0x2360ed051fc65da44385df649fcc_f645n;

class PCG64 {
  state = 0n;
  inc = 0n;
  hasU32 = false;
  u32 = 0;
  setSeed(s: bigint, initseq: bigint) {
    this.state = 0n;
    this.inc = ((initseq << 1n) | 1n) & M128;
    this.step();
    this.state = (this.state + s) & M128;
    this.step();
  }
  private step() {
    this.state = (this.state * PCG_MULT + this.inc) & M128;
  }
  next64(): bigint {
    this.step();
    const s = this.state;
    const v = ((s >> 64n) ^ s) & M64;
    const rot = Number(s >> 122n);
    return ((v >> BigInt(rot)) | (v << BigInt((64 - rot) & 63))) & M64;
  }
  next32(): number {
    if (this.hasU32) {
      this.hasU32 = false;
      return this.u32;
    }
    const n = this.next64();
    this.hasU32 = true;
    this.u32 = Number(n >> 32n);
    return Number(n & 0xffffffffn);
  }
  nextDouble(): number {
    return Number(this.next64() >> 11n) * (1.0 / 9007199254740992.0);
  }
}

// numpy.random.SeedSequence(entropy).generate_state(n_words, uint32)
function seedSequenceState(entropy: number[], nWords: number): number[] {
  const INIT_A = 0x43b0d7e5, MULT_A = 0x931e8875, INIT_B = 0x8b51f9dd, MULT_B = 0x58f38ded;
  const MIX_MULT_L = 0xca01f9dd, MIX_MULT_R = 0x4973f715, XSHIFT = 16;
  let hashConst = INIT_A;
  const hashmix = (value: number) => {
    value = (value ^ hashConst) >>> 0;
    hashConst = Math.imul(hashConst, MULT_A) >>> 0;
    value = Math.imul(value, hashConst) >>> 0;
    value = (value ^ (value >>> XSHIFT)) >>> 0;
    return value;
  };
  const mix = (x: number, y: number) => {
    let r = (Math.imul(MIX_MULT_L, x) - Math.imul(MIX_MULT_R, y)) >>> 0;
    r = (r ^ (r >>> XSHIFT)) >>> 0;
    return r;
  };
  const pool = new Array(4).fill(0);
  for (let i = 0; i < 4; i++) pool[i] = hashmix(i < entropy.length ? entropy[i] : 0);
  for (let s = 0; s < 4; s++) for (let d = 0; d < 4; d++) if (s !== d) pool[d] = mix(pool[d], hashmix(pool[s]));
  for (let s = 4; s < entropy.length; s++) for (let d = 0; d < 4; d++) pool[d] = mix(pool[d], hashmix(entropy[s]));
  const out: number[] = [];
  let hc = INIT_B;
  for (let i = 0; i < nWords; i++) {
    let v = pool[i % 4];
    v = (v ^ hc) >>> 0;
    hc = Math.imul(hc, MULT_B) >>> 0;
    v = Math.imul(v, hc) >>> 0;
    v = (v ^ (v >>> XSHIFT)) >>> 0;
    out.push(v);
  }
  return out;
}

// An integer seed as little-endian 32-bit words (_coerce_to_uint32_array)
function uint32Words(seed: bigint): number[] {
  if (seed < 0n) raise(T.ValueError, "expected non-negative integer");
  if (seed === 0n) return [0];
  const out: number[] = [];
  while (seed > 0n) {
    out.push(Number(seed & 0xffffffffn));
    seed >>= 32n;
  }
  return out;
}

type Gen = MT19937 | PCG64;

// ------------------------------------------------------------------ distributions

function legacyGauss(g: MT19937): number {
  if (g.hasGauss) {
    g.hasGauss = 0;
    const t = g.gauss;
    g.gauss = 0;
    return t;
  }
  let x1: number, x2: number, r2: number;
  do {
    x1 = 2.0 * g.nextDouble() - 1.0;
    x2 = 2.0 * g.nextDouble() - 1.0;
    r2 = x1 * x1 + x2 * x2;
  } while (r2 >= 1.0 || r2 === 0.0);
  const f = Math.sqrt((-2.0 * crlog(r2)) / r2);
  g.gauss = f * x1;
  g.hasGauss = 1;
  return f * x2;
}

// Generator.standard_normal and standard_exponential: NumPy's ziggurats
// (numpy/random/src/distributions/distributions.c), on 64-bit draws
function zigNormal(g: PCG64): number {
  for (;;) {
    const r64 = g.next64();
    const idx = Number(r64 & 0xffn), r = r64 >> 8n;
    const rabs = Number((r >> 1n) & 0x000fffffffffffffn);
    let x = rabs * WI[idx];
    if (r & 1n) x = -x;
    if (rabs < KI[idx]) return x;
    if (idx === 0) {
      for (;;) {
        const xx = -ZIGGURAT_NOR_INV_R * glibcLog1p(-g.nextDouble());
        const yy = -glibcLog1p(-g.nextDouble());
        if (yy + yy > xx * xx) return Math.floor(rabs / 256) & 1 ? -(ZIGGURAT_NOR_R + xx) : ZIGGURAT_NOR_R + xx;
      }
    } else if ((FI[idx - 1] - FI[idx]) * g.nextDouble() + FI[idx] < glibcExp(-0.5 * x * x)) return x;
  }
}
function zigExponential(g: PCG64): number {
  for (;;) {
    const r64 = g.next64() >> 3n;
    const idx = Number(r64 & 0xffn), ri = Number(r64 >> 8n);
    const x = ri * WE[idx];
    if (ri < KE[idx]) return x;
    if (idx === 0) return ZIGGURAT_EXP_R - glibcLog1p(-g.nextDouble());
    if ((FE[idx - 1] - FE[idx]) * g.nextDouble() + FE[idx] < glibcExp(-x)) return x;
  }
}
// LOG_TABLES, EXP_TABLES and the ziggurat tables, for the kernels
const RANDOM_TABLES = Float64Array.from([...LOG_TABLES, ...EXP_TABLES, ...KI, ...WI, ...FI, ...KE, ...WE, ...FE]);

// Smallest 2^k - 1 >= max
function mask32(max: number): number {
  let m = max >>> 0;
  m |= m >>> 1;
  m |= m >>> 2;
  m |= m >>> 4;
  m |= m >>> 8;
  m |= m >>> 16;
  return m >>> 0;
}
function mask64(max: bigint): bigint {
  let m = max;
  for (const s of [1n, 2n, 4n, 8n, 16n, 32n]) m |= m >> s;
  return m;
}

// random_interval: uniform in [0, max] by masked rejection (both shuffles)
function randomInterval(g: Gen, max: number): number {
  if (max === 0) return 0;
  if (max <= 0xffffffff) {
    const m = mask32(max);
    let v: number;
    while ((v = (g.next32() & m) >>> 0) > max);
    return v;
  }
  const mb = mask64(BigInt(max));
  let v: bigint;
  while ((v = g.next64() & mb) > BigInt(max));
  return Number(v);
}

// NumPy's random_bounded_uint64 (distributions.c): uniform in [0, rng], rng up to 2^64 - 1, by the legacy masked
// rejection or the Generator's Lemire method; 32-bit words up to rng = 2^32 - 1, 64-bit words past it, the result a
// number below 2^32, else a bigint (exact)
function bounded64(g: Gen, rng: bigint, lemire: boolean): number | bigint {
  if (rng <= 0xffffffffn) return bounded32(g, Number(rng), lemire);
  if (rng === M64) return g.next64();
  if (!lemire) {
    const mb = mask64(rng);
    let v: bigint;
    while ((v = g.next64() & mb) > rng);
    return v;
  }
  const excl = rng + 1n;
  let m = g.next64() * excl;
  let leftover = m & M64;
  if (leftover < excl) {
    const threshold = (M64 - rng) % excl;
    while (leftover < threshold) {
      m = g.next64() * excl;
      leftover = m & M64;
    }
  }
  return m >> 64n;
}
// (rng at most 2^32 - 1)
function bounded32(g: Gen, rng: number, lemire: boolean): number {
  if (rng === 0) return 0;
  if (rng === 0xffffffff) return g.next32();
  if (!lemire) {
    const m = mask32(rng);
    let v: number;
    while ((v = (g.next32() & m) >>> 0) > rng);
    return v;
  }
  const excl = rng + 1;
  let m = BigInt(g.next32()) * BigInt(excl);
  let leftover = Number(m & 0xffffffffn);
  if (leftover < excl) {
    const threshold = (0xffffffff - rng) % excl;
    while (leftover < threshold) {
      m = BigInt(g.next32()) * BigInt(excl);
      leftover = Number(m & 0xffffffffn);
    }
  }
  return Number(m >> 32n);
}
// Generator's bounded integers, inclusive range [0, rng] (choice's Floyd and tail shuffle: rng below 2^53)
function lemireBounded(g: Gen, rng: number): number {
  return Number(bounded64(g, BigInt(rng), true));
}

// NumPy's 8- and 16-bit and bool draws (buffered_bounded_lemire_uint8 ... buffered_bounded_bool): one 32-bit word
// gives four 8-bit, two 16-bit or 32 one-bit draws, low bits first, the buffer living for one call's fill
class NarrowBuffer {
  cnt = 0;
  buf = 0;
}
function bufferedWord(g: Gen, bits: number, b: NarrowBuffer): number {
  if (!b.cnt) {
    b.buf = g.next32();
    b.cnt = 32 / bits - 1;
  } else {
    b.buf >>>= bits;
    b.cnt--;
  }
  return bits === 32 ? b.buf : b.buf & ((1 << bits) - 1);
}
// uniform in [0, rng] for bits = 1 (bool), 8 or 16, rng at most 2^bits - 1
function boundedNarrow(g: Gen, rng: number, bits: number, lemire: boolean, b: NarrowBuffer): number {
  if (rng === 0) return 0;
  if (bits === 1) return bufferedWord(g, 1, b);
  const full = (1 << bits) - 1;
  if (rng === full) return bufferedWord(g, bits, b);
  if (!lemire) {
    const m = mask32(rng);
    let v: number;
    while ((v = bufferedWord(g, bits, b) & m) > rng);
    return v;
  }
  const excl = rng + 1;
  let m = bufferedWord(g, bits, b) * excl;
  let leftover = m & full;
  if (leftover < excl) {
    const threshold = (full - rng) % excl;
    while (leftover < threshold) {
      m = bufferedWord(g, bits, b) * excl;
      leftover = m & full;
    }
  }
  return m >>> bits;
}
// low + v exactly: a number where it is a safe integer, else a bigint
function offset(low: bigint, v: number | bigint): number | bigint {
  const r = low + BigInt(v), d = Number(r);
  return Number.isSafeInteger(d) ? d : r;
}

const LOGGAM_A = [8.333333333333333e-2, -2.777777777777778e-3, 7.936507936507937e-4, -5.952380952380952e-4, 8.417508417508418e-4, -1.917526917526918e-3, 6.41025641025641e-3, -2.955065359477124e-2, 1.796443723688307e-1, -1.3924322169059];
function loggam(x: number): number {
  if (x === 1.0 || x === 2.0) return 0.0;
  const n = x < 7.0 ? Math.trunc(7 - x) : 0;
  let x0 = x + n;
  const x2 = (1.0 / x0) * (1.0 / x0);
  let gl0 = LOGGAM_A[9];
  for (let k = 8; k >= 0; k--) {
    gl0 *= x2;
    gl0 += LOGGAM_A[k];
  }
  let gl = gl0 / x0 + 0.5 * 1.8378770664093453 + (x0 - 0.5) * crlog(x0) - x0;
  if (x < 7.0) {
    for (let k = 1; k <= n; k++) {
      gl -= crlog(x0 - 1.0);
      x0 -= 1.0;
    }
  }
  return gl;
}
// RandomState's gamma (NumPy's legacy_standard_gamma): Marsaglia and Tsang's method from the legacy gauss for a
// shape of at least 1, the legacy rejection method below 1 (its pow and log glibc's), the exponential at 1
function legacyStandardGamma(g: MT19937, shape: number): number {
  if (shape === 1.0) return -crlog(1.0 - g.nextDouble());
  if (shape === 0.0) return 0.0;
  if (shape < 1.0) {
    for (;;) {
      const U = g.nextDouble();
      const V = -crlog(1.0 - g.nextDouble());
      if (U <= 1.0 - shape) {
        const X = glibcPow(U, 1.0 / shape);
        if (X <= V) return X;
      } else {
        const Y = -crlog((1 - U) / shape);
        const X = glibcPow(1.0 - shape + shape * Y, 1.0 / shape);
        if (X <= V + Y) return X;
      }
    }
  }
  const b = shape - 1.0 / 3.0;
  const c = 1.0 / Math.sqrt(9 * b);
  for (;;) {
    let X: number, V: number;
    do {
      X = legacyGauss(g);
      V = 1.0 + c * X;
    } while (V <= 0.0);
    V = V * V * V;
    const U = g.nextDouble();
    if (U < 1.0 - 0.0331 * (X * X) * (X * X)) return b * V;
    if (crlog(U) < 0.5 * X * X + b * (1.0 - V + crlog(V))) return b * V;
  }
}

function poisson(g: Gen, lam: number): number {
  if (lam >= 10) {
    const slam = Math.sqrt(lam), loglam = crlog(lam);
    const b = 0.931 + 2.53 * slam, a = -0.059 + 0.02483 * b;
    const invalpha = 1.1239 + 1.1328 / (b - 3.4), vr = 0.9277 - 3.6224 / (b - 2);
    for (;;) {
      const U = g.nextDouble() - 0.5, V = g.nextDouble();
      const us = 0.5 - Math.abs(U);
      const k = Math.floor(((2 * a) / us + b) * U + lam + 0.43);
      if (us >= 0.07 && V <= vr) return k;
      if (k < 0 || (us < 0.013 && V > us)) continue;
      if (crlog(V) + crlog(invalpha) - crlog(a / (us * us) + b) <= -lam + k * loglam - loggam(k + 1)) return k;
    }
  }
  if (lam === 0) return 0;
  const enlam = glibcExp(-lam);
  let X = 0, prod = 1.0;
  for (;;) {
    prod *= g.nextDouble();
    if (prod > enlam) X += 1;
    else return X;
  }
}

// NumPy's binomial (random_binomial, distributions.c; the legacy RandomState's too): p reflected to at most 1/2,
// then inversion when n p <= 30, else Kachitvichyanukul and Schmeiser's BTPE.  n is an int64, carried as N: its
// double (where the C code converts n, rounded to nearest as C rounds) and its integer offsets n + c exactly
// before the one rounding (where the C code adds in int64 first, wrapping as it does past 2^63), so n beyond 2^53
// draws NumPy's numbers too.
type BinomN = { d: number; b: bigint; off: (c: number) => number; gt: (y: number) => boolean };
function binomN(b: bigint): BinomN {
  const d = Number(b);
  if (Number.isSafeInteger(d)) return { d, b, off: (c) => d + c, gt: (y) => y > d };
  return { d, b, off: (c) => Number(BigInt.asIntN(64, b + BigInt(c))), gt: (y) => BigInt(y) > b };
}
// (qn: the Generator's exp(n log1p(-p)), the legacy RandomState's exp(n log(q)))
function binomialInversion(g: Gen, N: BinomN, p: number, legacy: boolean): number {
  const n = N.d, q = 1.0 - p, qn = glibcExp(n * (legacy ? crlog(q) : glibcLog1p(-p))), np = n * p;
  const bound = Math.trunc(Math.min(n, np + 10.0 * Math.sqrt(np * q + 1)));
  let X = 0, px = qn, U = g.nextDouble();
  while (U > px) {
    X++;
    if (X > bound) {
      X = 0;
      px = qn;
      U = g.nextDouble();
    } else {
      U -= px;
      px = (N.off(1 - X) * p * px) / (X * q);
    }
  }
  return X;
}
// (p <= 1/2 here: the caller reflects)
function binomialBtpe(g: Gen, N: BinomN, p: number, legacy: boolean): number {
  const n = N.d, r = Math.min(p, 1.0 - p), q = 1.0 - r;
  const fm = n * r + r, m = Math.floor(fm);
  const p1 = Math.floor(2.195 * Math.sqrt(n * r * q) - 4.6 * q) + 0.5;
  const xm = m + 0.5, xl = xm - p1, xr = xm + p1, c = 0.134 + 20.5 / (15.3 + m);
  let a = (fm - xl) / (fm - xl * r);
  const laml = a * (1.0 + a / 2.0);
  a = (xr - fm) / (xr * q);
  const lamr = a * (1.0 + a / 2.0);
  const p2 = p1 * (1.0 + 2.0 * c), p3 = p2 + c / laml, p4 = p3 + c / lamr;
  const nrq = n * r * q;
  // (Stirling's tail terms: the Generator's 13860, the third and fourth subtracted (NumPy's correction to the 1988
  // paper); the legacy RandomState's 13680, all four added, as NumPy keeps them)
  const K = legacy ? 13680 : 13860, sg = legacy ? 1 : -1;
  const tail = (t: number, t2: number) => (K - (462 - (132 - (99 - 140 / t2) / t2) / t2) / t2) / t / 166320;
  for (;;) {
    const u = g.nextDouble() * p4;
    let v = g.nextDouble();
    let y: number;
    if (u <= p1) return Math.floor(xm - p1 * v + u);
    if (u <= p2) {
      const x = xl + (u - p1) / c;
      v = v * c + 1.0 - Math.abs(m - x + 0.5) / p1;
      if (v > 1.0) continue;
      y = Math.floor(x);
    } else if (u <= p3) {
      y = Math.floor(xl + crlog(v) / laml);
      if (y < 0 || v === 0.0) continue;
      v = v * (u - p2) * laml;
    } else {
      y = Math.floor(xr - crlog(v) / lamr);
      if (N.gt(y) || v === 0.0) continue;
      v = v * (u - p3) * lamr;
    }
    const k = Math.abs(y - m);
    if (!(k > 20 && k < nrq / 2.0 - 1)) {
      const s = r / q, aa = s * N.off(1);
      let F = 1.0;
      if (m < y) for (let i = m + 1; i <= y; i++) F *= aa / i - s;
      else if (m > y) for (let i = y + 1; i <= m; i++) F /= aa / i - s;
      if (v > F) continue;
      return y;
    }
    const rho = (k / nrq) * ((k * (k / 3.0 + 0.625) + 0.16666666666666666) / nrq + 0.5);
    // (-k * k in int64, as the C code: wrapped past 2^63, which k past 3037000499 reaches when n is near 2^63)
    const t = (k <= 3037000499 ? -k * k : Number(BigInt.asIntN(64, -BigInt(k) * BigInt(k)))) / (2 * nrq);
    const A = crlog(v);
    if (A < t - rho) return y;
    if (A > t + rho) continue;
    // (z and w from n's double, as the C code; n - m + 0.5 from the exact n - m)
    const x1 = y + 1, f1 = m + 1, z = n + 1 - m, w = n - y + 1;
    if (A > xm * crlog(f1 / x1) + (N.off(-m) + 0.5) * crlog(z / w) + (y - m) * crlog((w * r) / (x1 * q)) +
        tail(f1, f1 * f1) + tail(z, z * z) + sg * tail(x1, x1 * x1) + sg * tail(w, w * w)) continue;
    return y;
  }
}
// (legacy: the RandomState's, which draws for n = 0 and p = 0 too, one uniform each, where the Generator's doesn't;
// the result exactly, a bigint where n - y is past 2^53)
function binomial(g: Gen, N: BinomN, p: number, legacy: boolean): number | bigint {
  if (!legacy && (N.b === 0n || p === 0.0)) return 0;
  if (p <= 0.5) {
    const y = p * N.d <= 30.0 ? binomialInversion(g, N, p, legacy) : binomialBtpe(g, N, p, legacy);
    return Number.isSafeInteger(y) ? y : BigInt(y);
  }
  const q = 1.0 - p;
  const y = q * N.d <= 30.0 ? binomialInversion(g, N, q, legacy) : binomialBtpe(g, N, q, legacy);
  const r = N.b - BigInt(y), d = Number(r);
  return Number.isSafeInteger(d) ? d : r;
}

// A generator's state, to put back when a call refuses after drawing: a failure leaves the stream as it was, as NumPy's
type Snap = () => void;
function snapshot(g: Gen): Snap {
  if (g instanceof MT19937) {
    const key = Uint32Array.from(g.key), { pos, hasGauss, gauss } = g;
    return () => {
      g.key.set(key);
      Object.assign(g, { pos, hasGauss, gauss });
    };
  }
  const { state, inc, hasU32, u32 } = g;
  return () => Object.assign(g, { state, inc, hasU32, u32 });
}
// (binomial draws made exactly; one an int64 array can't hold (they are doubles, exact to 2**53) refuses the call,
// the generator put back first)
function binomials(g: Gen, ns: any[], ps: any[], legacy: boolean): number[] {
  const back = snapshot(g), out: number[] = [];
  for (let i = 0; i < ns.length; i++) {
    const v = binomial(g, binomN(BigInt(ns[i])), O.fv(ps[i]) ?? Number(ps[i]), legacy);
    if (typeof v === "bigint" && BigInt(Number(v)) !== v) {
      back();
      raise(T.NotImplementedError, "int64 values beyond 2**53 are not supported yet");
    }
    out.push(Number(v));
  }
  return out;
}

// A C integer as Cython converts one (RandomState.set_state's has_gauss and position, bytes' length): through int(), so
// a float truncates, a str, bytes, complex or None refused; then within a C long, and for a C int within 32 bits, each
// with CPython's words
function cint(v: any, int32: boolean): bigint {
  if (v === null || v === undefined || [T.str, T.bytes, T.bytearray, T.complex].some((t) => Obj.isinstance(v, t))) raise(T.TypeError, "an integer is required");
  const b = BigInt(Obj.callObj(T.int, [v]));
  if (b >= 2n ** 63n || b < -(2n ** 63n)) raise(T.OverflowError, "Python int too large to convert to C long");
  if (int32 && (b >= 2n ** 31n || b < -(2n ** 31n))) raise(T.OverflowError, "value too large to convert to int");
  return b;
}

// Generator.choice(replace=False) of a population of n, past 2**53 too: Floyd's algorithm on exact integers (the
// draws' indices bigints), a Set for the values taken (the result does not depend on how they are stored), then the
// shuffle, as numpy/random/_generator.pyx
function floydWide(g: Gen, N: bigint, k: number, shuffle: boolean): (number | bigint)[] {
  const taken = new Set<bigint>(), idx: (number | bigint)[] = [];
  for (let j = N - BigInt(k); j < N; j++) {
    const val = BigInt(bounded64(g, j, true)), v = taken.has(val) ? j : val;
    taken.add(v);
    idx.push(v);
  }
  if (shuffle) {
    for (let i = k - 1; i >= 1; i--) {
      const j = lemireBounded(g, i);
      [idx[i], idx[j]] = [idx[j], idx[i]];
    }
  }
  return idx.map((v) => (Number.isSafeInteger(Number(v)) ? Number(v) : v));
}

// ------------------------------------------------------------------ the module

newBuiltinModule("_nprandom", (m) => {
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  const shape = (size: any): number[] | null => (size === null || size === undefined ? null : Array.isArray(size) ? size.map(Number) : [Number(size)]);
  // the WebAssembly kernels for big fills (the same streams), else f()
  const wasm = (g: Gen, dist: number, a: NDArray, lo = 0, rng = 0): boolean => {
    if (!(a.data instanceof Float64Array)) return false;
    if (g instanceof MT19937) {
      // (the key a copy, as the PCG words are: the generator changes only when every chunk is made, so a fill that
      //  falls back to JavaScript starts from the generator as it was)
      const key = Uint32Array.from(g.key), meta = Float64Array.of(g.pos, g.hasGauss, g.gauss);
      if (!inChunks(a.data, (out) => wasmRandom("mt", key, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
      g.key.set(key);
      [g.pos, g.hasGauss, g.gauss] = [meta[0], meta[1], meta[2]];
      return true;
    }
    const words = BigUint64Array.of(g.state & M64, g.state >> 64n, g.inc & M64, g.inc >> 64n);
    const meta = Float64Array.of(g.hasU32 ? 1 : 0, g.u32);
    if (!inChunks(a.data, (out) => wasmRandom("pcg", words, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
    g.state = words[0] | (words[1] << 64n);
    [g.hasU32, g.u32] = [meta[0] !== 0, meta[1]];
    return true;
  };
  // (the module's memory holds one chunk of the output at a time, never all of it, so an array of more than 4 GiB of
  //  draws is made where there is no array cap (numpy.ts ARRAY_LIMITS), past WebAssembly's 4 GiB: the same stream, the
  //  generator's state carried from chunk to chunk in `state` and `meta`; the last part takes the rest, up to twice a
  //  chunk, so none is below the kernel's least length. A chunk the kernel refuses makes the whole fill JavaScript's, from the start.)
  const inChunks = (out: Float64Array, go: (part: Float64Array) => boolean): boolean => {
    if (out.length <= 2 * randomChunk) return go(out);
    let i = 0;
    for (; out.length - i >= 2 * randomChunk; i += randomChunk) if (!go(out.subarray(i, i + randomChunk))) return false;
    return go(out.subarray(i));
  };
  const fill = (size: any, dt: string, f: () => number, g?: Gen, dist = -1, lo = 0, rng = 0): any => {
    const sh = shape(size);
    const a = empty(sh ?? [1], toDtype(dt));
    if (!(g && dist >= 0 && sh !== null && wasm(g, dist, a, lo, rng))) for (let i = 0; i < a.data.length; i++) a.data[i] = f();
    return sh === null ? (dt.startsWith("float") ? O.mkfloat(a.data[0] as number) : a.data[0]) : a;
  };
  fn("mt19937", (seed: any) => {
    const g = new MT19937();
    if (Array.isArray(seed)) g.seedArray(seed.map((x: any) => Number(x) >>> 0));
    else g.seed(Number(seed));
    return g;
  });
  fn("pcg64", (seed: any) => {
    const ent = Array.isArray(seed) ? seed.flatMap((x: any) => uint32Words(BigInt(x))) : uint32Words(BigInt(seed));
    const w = seedSequenceState(ent, 8);
    const word = (lo: number, hi: number) => (BigInt(hi) << 32n) | BigInt(lo);
    const s0 = word(w[0], w[1]), s1 = word(w[2], w[3]), i0 = word(w[4], w[5]), i1 = word(w[6], w[7]);
    const g = new PCG64();
    g.setSeed((s0 << 64n) | s1, (i0 << 64n) | i1);
    return g;
  });
  fn("doubles", (g: Gen, size: any) => fill(size, "float64", () => g.nextDouble(), g, 0));
  fn("legacy_gauss", (g: MT19937, size: any) => fill(size, "float64", () => legacyGauss(g), g, 1));
  fn("legacy_exponential", (g: MT19937, size: any) => fill(size, "float64", () => -crlog(1.0 - g.nextDouble()), g, 2));
  fn("legacy_gamma", (g: MT19937, shape: any, size: any) => fill(size, "float64", () => legacyStandardGamma(g, O.fv(shape) ?? Number(shape))));
  fn("poisson", (g: Gen, lam: any, size: any) => fill(size, "int64", () => poisson(g, O.fv(lam) ?? Number(lam))));
  // (n an int64, exactly; a scalar result exactly, a Python int; with a size, n below 2**53, where every draw is a
  // double (numpy.random draws past that one by one, into int64 storage's own admission))
  fn("binomial", (g: Gen, n: any, p: any, size: any, legacy: any) => {
    const sh = shape(size);
    if (sh === null) return binomial(g, binomN(BigInt(n)), O.fv(p) ?? Number(p), !!legacy);
    // (the array made first: a shape NumPy refuses, more than 64 dimensions say, refuses before any draw)
    const a = empty(sh, toDtype("int64")), cnt = a.data.length;
    const vals = binomials(g, new Array(cnt).fill(n), new Array(cnt).fill(p), !!legacy);
    for (let i = 0; i < cnt; i++) a.data[i] = vals[i];
    return a;
  });
  // one draw per (n, p) pair, in order, exactly (a list of numbers), refused as binomial's
  fn("binomial_each", (g: Gen, ns: any, ps: any, legacy: any) => binomials(g, ns, ps, !!legacy));
  // A size for np.prod, an object's __index__ read once (np.prod reads it twice), anything else as it is; a size
  // with __array__ left to np.prod, which reads it as NumPy's np.prod does (a length in a sequence still __index__)
  fn("once", (x: any) => {
    const f = (d: any) => (d instanceof NDArray || O.lookupSpecial(d, "__index__") === undefined ? d : O.index(d));
    return O.lookupSpecial(x, "__array__") !== undefined ? x : Array.isArray(x) ? x.map(f) : f(x);
  });
  // The flat indices, into an array of shape s, of the first n elements of the broadcast to shape full in C order (s
  // right-aligned, a length-1 axis repeated), as NumPy's multi-iterator walks them; walk = 0 for a bounds check,
  // which NumPy's ufuncs make past 32 dimensions
  fn("bidx", (s: any, full: any, n: any, walk: any = 1) => {
    const S = s.map(Number), F = full.map(Number), N = Number(n), off = F.length - S.length;
    // (a broadcast past NumPy's 64 dimensions refused here, before any draw, as NumPy's multi-iterator refuses it)
    if (F.length > 64) raise(T.ValueError, `maximum supported dimension for an ndarray is currently 64, found ${F.length}`);
    // (and past the 32 of the legacy multi-iterator that NumPy's broadcast draws walk)
    if (F.length > 32 && Number(walk)) raise(T.RuntimeError, `this function only supports up to 32 dimensions but the array has ${F.length}.`);
    const ctr = new Array(F.length).fill(0), st = new Array(F.length).fill(0), out: number[] = [];
    for (let d = S.length - 1, m = 1; d >= 0; m *= S[d], d--) st[d + off] = S[d] === 1 ? 0 : m;
    for (let k = 0, at = 0; k < N; k++) {
      out.push(at);
      for (let d = F.length - 1; d >= 0; d--) {
        at += st[d];
        if (++ctr[d] < F[d]) break;
        at -= st[d] * F[d];
        ctr[d] = 0;
      }
    }
    return out;
  });
  // Integers in [low, low + rng] (inclusive), as NumPy's random_bounded_<type>_fill: the legacy masked method or
  // Lemire's, on draws of `bits` (1 for bool, 8, 16, 32 or 64) as NumPy's dtype makes them.  A scalar draw is exact
  // (a Python int past 2**53); an array is int64's below 32 bits' width or `dt`'s (8 and 16 bits and bool), and is
  // refused, before any draw, where its range leaves the integers a double holds exactly.
  fn("integers", (g: Gen, low: any, rng: any, size: any, bits: any, lemire: any, dt: any) => {
    const lo = BigInt(low), r = BigInt(rng), nb = Number(bits), lem = !!lemire;
    if (nb <= 16) {
      const b = new NarrowBuffer(), l = Number(lo), rn = Number(r);
      return fill(size, String(dt), () => l + boundedNarrow(g, rn, nb, lem, b));
    }
    if (shape(size) === null) return offset(lo, bounded64(g, r, lem));
    // (every integer of [-2^53, 2^53] is a double; past it, only a range of one double's value is kept)
    const S = 2n ** 53n, l = Number(lo), rn = Number(r);
    if (r === 0n && BigInt(l) === lo) return fill(size, "int64", () => l);
    if (lo < -S || lo + r > S) raise(T.NotImplementedError, `${String(dt)} values beyond 2**53 are not supported yet`);
    if (rn <= 0xffffffff) return fill(size, "int64", () => l + bounded32(g, rn, lem), g, lem ? 4 : 3, l, rn);
    return fill(size, "int64", () => Number(lo + BigInt(bounded64(g, r, lem))));
  });
  // One integer per (low, rng) pair, as NumPy's _rand_<type>_broadcast (the 8- and 16-bit and bool buffer shared
  // across the pairs), exactly: a list of numbers, bigints past 2**53
  fn("integers_each", (g: Gen, lows: any, rngs: any, bits: any, lemire: any) => {
    const nb = Number(bits), lem = !!lemire, b = new NarrowBuffer();
    const out: (number | bigint)[] = [];
    for (let i = 0; i < lows.length; i++) {
      const lo = BigInt(lows[i]), r = BigInt(rngs[i]);
      out.push(offset(lo, nb <= 16 ? boundedNarrow(g, Number(r), nb, lem, b) : bounded64(g, r, lem)));
    }
    return out;
  });
  // Generator.random(dtype=float32): (next_uint32 >> 8) 2^-24, NumPy's next_float
  fn("floats", (g: Gen, size: any) => fill(size, "float32", () => (g.next32() >>> 8) * (1.0 / 16777216.0)));
  // Generator.standard_exponential(method="inv"): -log1p(-u), NumPy's random_standard_exponential_inv
  fn("inv_exponential", (g: Gen, size: any) => fill(size, "float64", () => -glibcLog1p(-g.nextDouble())));
  // in-place Fisher-Yates shuffle of an array's first axis, as NumPy (legacy: masked; Generator: Lemire)
  fn("shuffle_order", (g: Gen, n: any, lemire: any) => {
    const N = Number(n);
    const js: number[] = [];
    for (let i = N - 1; i >= 1; i--) js.push(lemire ? lemireBounded(g, i) : randomInterval(g, i));
    return js;
  });
  // Generator.choice(replace=False): Floyd's algorithm (or a tail shuffle for
  // large populations), then a shuffle, as numpy/random/_generator.pyx.  The population an int64 (OverflowError past
  // it, before any draw); the result for shape null one index, exactly (a Python int past 2**53), else an int64
  // array of that shape, refused with the generator put back where an index is past what its doubles hold; the
  // array made after the draws, as NumPy reshapes its flat result (a shape it refuses there has drawn, as NumPy's)
  fn("choice_noreplace", (g: Gen, popSize: any, size: any, shuffle: any, shp: any) => {
    const NB = BigInt(popSize), k = Number(size), sh = shape(shp);
    if (NB >= 2n ** 63n) raise(T.OverflowError, "Python int too large to convert to C long");
    // (the working memory admitted first: the tail shuffle's arange of the population, NumPy's MemoryError past what
    // there is, or Floyd's result and set; the wide path never takes the tail, which no memory holds past 2**53)
    const tail = NB > 10000n && BigInt(k) > NB / (shuffle ? 50n : 20n);
    admitWork(tail ? 8 * Number(NB) : 24 * k, "choice");
    const back = snapshot(g), idx: (number | bigint)[] = NB > 2n ** 53n ? floydWide(g, NB, k, !!shuffle) : choiceIdx(g, Number(NB), k, !!shuffle);
    if (sh === null) return idx[0];
    if (idx.some((v) => typeof v === "bigint" && BigInt(Number(v)) !== v)) {
      back();
      raise(T.NotImplementedError, "int64 values beyond 2**53 are not supported yet");
    }
    const a = empty(sh, toDtype("int64"));
    for (let i = 0; i < idx.length; i++) a.data[i] = Number(idx[i]);
    return a;
  });
  const choiceIdx = (g: Gen, N: number, k: number, shuffle: boolean): number[] => {
    const lem = (i: number) => lemireBounded(g, i);
    let idx: number[];
    // (NumPy's heuristic: a tail shuffle past 10000 when more than a 50th of the population is taken, or a 20th
    // when the result is left unshuffled)
    if (N > 10000 && k > Math.floor(N / (shuffle ? 50 : 20))) {
      const arr = Array.from({ length: N }, (_, i) => i);
      for (let i = N - 1; i >= Math.max(N - k, 1); i--) {
        const j = lem(i);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      idx = arr.slice(N - k);
    } else {
      let setSize = Math.floor(1.2 * k);
      const mask = mask32(setSize);
      setSize = 1 + mask;
      const hash = new Array(setSize).fill(-1);
      idx = new Array(k);
      for (let j = N - k; j < N; j++) {
        const val = lem(j);
        let loc = val & mask;
        while (hash[loc] !== -1 && hash[loc] !== val) loc = (loc + 1) & mask;
        if (hash[loc] === -1) {
          hash[loc] = val;
          idx[j - N + k] = val;
        } else {
          loc = j & mask;
          while (hash[loc] !== -1) loc = (loc + 1) & mask;
          hash[loc] = j;
          idx[j - N + k] = j;
        }
      }
      if (shuffle) {
        for (let i = k - 1; i >= 1; i--) {
          const j = lem(i);
          [idx[i], idx[j]] = [idx[j], idx[i]];
        }
      }
    }
    return idx;
  };
  // bytes(length) as NumPy's RandomState.bytes and Generator.bytes: (length - 1) / 4 + 1 32-bit words (C's division,
  // truncating toward zero, length a C long through int()), each next_uint32 (the uint32 draw of the full range),
  // little-endian, cut as Python's [:length]; the words' array admitted before any draw (NumPy's errors for a negative
  // count or one past memory)
  fn("bytes", (g: Gen, length: any) => {
    const L = cint(length, false), m = L - 1n, n = (m >= 0n ? m / 4n : -(-m / 4n)) + 1n;
    if (n < 0n) raise(T.ValueError, "negative dimensions are not allowed");
    admitArray([n], toDtype("uint32"));
    const N = Number(n), buf = new Uint8Array(4 * N), dv = new DataView(buf.buffer);
    for (let i = 0; i < N; i++) dv.setUint32(4 * i, g.next32(), true);
    const end = L < 0n ? Math.max(0, 4 * N + Number(L)) : Math.min(4 * N, Number(L));
    return new Obj.PyBytes(buf.slice(0, end));
  });
  fn("gauss_polar", (g: Gen, size: any) => {
    // Generator's normals are not NumPy's (NumPy uses a ziggurat); same distribution
    let spare: number | null = null;
    return fill(size, "float64", () => {
      if (spare !== null) {
        const t = spare;
        spare = null;
        return t;
      }
      let x1: number, x2: number, r2: number;
      do {
        x1 = 2.0 * g.nextDouble() - 1.0;
        x2 = 2.0 * g.nextDouble() - 1.0;
        r2 = x1 * x1 + x2 * x2;
      } while (r2 >= 1.0 || r2 === 0.0);
      const f = Math.sqrt((-2.0 * crlog(r2)) / r2);
      spare = f * x1;
      return f * x2;
    }, g, 5);
  });
  fn("zig_normal", (g: PCG64, size: any) => fill(size, "float64", () => zigNormal(g), g, 6));
  fn("zig_exponential", (g: PCG64, size: any) => fill(size, "float64", () => zigExponential(g), g, 7));
  fn("get_state", (g: MT19937) => [Array.from(g.key), g.pos, g.hasGauss, g.gauss]);
  // RandomState.set_state in NumPy's steps: the Gaussian cache, the key's first words, the position
  // (has_gauss a C int, converted before either is set, as NumPy 2.5.1)
  fn("set_gauss", (g: MT19937, hasGauss: any, gauss: any) => {
    g.hasGauss = Number(cint(hasGauss, true));
    g.gauss = O.fv(gauss) ?? Number(gauss);
    return null;
  });
  fn("set_key", (g: MT19937, key: any) => {
    g.key.set(key.map(Number));
    return null;
  });
  // (the position as Cython's C int; then unchecked, as NumPy 2.5.1)
  fn("set_pos", (g: MT19937, pos: any) => {
    g.pos = Number(cint(pos, true));
    return null;
  });
  fn("next32", (g: Gen) => g.next32());
});

// Draws made by the WebAssembly kernel a chunk at a time: 2**24 draws (128 MiB) a chunk, the last part up to 2**25 (256 MiB)
let randomChunk = 2 ** 24;
/** (tests only: a smaller chunk, so a chunked fill's stream can be compared with one call's) */
export function setRandomChunk(n: number): number {
  const was = randomChunk;
  randomChunk = n;
  return was;
}

export { NDArray };
