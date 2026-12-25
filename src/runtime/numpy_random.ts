// The bit generators and distributions behind numpy.random, reproducing
// NumPy's streams: MT19937 with NumPy's legacy seeding and the legacy
// algorithms of RandomState (np.random.seed / rand / randn / randint ...),
// and PCG64 seeded through NumPy's SeedSequence for np.random.default_rng.
// Algorithms follow numpy/random/src (mt19937, pcg64, distributions,
// legacy-distributions) and numpy/random/bit_generator.pyx.

import * as Obj from "./object";
import * as O from "./ops";
import { newBuiltinModule } from "./modules";
import { NDArray, StrArray, ObjArray, admitArray, admitWide, admitWork, copy as cast, empty, loop2, moved, rawWords, take1d, toDtype } from "./numpy";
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
  hasGauss = false;
  gauss = 0;
  seed(s: number) {
    let seed = s >>> 0;
    for (let i = 0; i < 624; i++) {
      this.key[i] = seed;
      seed = (Math.imul(1812433253, seed ^ (seed >>> 30)) + i + 1) >>> 0;
    }
    this.pos = 624;
    this.hasGauss = false;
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
    this.hasGauss = false;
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
  hasU32 = 0;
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
      this.hasU32 = 0;
      return this.u32;
    }
    const n = this.next64();
    this.hasU32 = 1;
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
    g.hasGauss = false;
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
  g.hasGauss = true;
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

// random_interval: uniform in [0, max] by masked rejection (legacy shuffle)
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

// One buffer per fill, including across broadcast elements and rejected candidates.
// Only next32's spare half of a PCG64 output survives the call.
function narrowBounded(g: Gen, bits: number, lemire: boolean) {
  const full = (1 << bits) - 1;
  let word = 0, left = 0;
  return (rng: number): number => {
    if (rng === 0) return 0;
    const excl = rng + 1, mask = lemire ? full : mask32(rng);
    for (;;) {
      if (!left) {
        word = g.next32();
        left = 32;
      }
      const v = word & mask;
      word >>>= bits;
      left -= bits;
      if (!lemire) {
        if (v <= rng) return v;
      } else {
        // Even a full-width product fits in 32 bits.
        const m = v * excl;
        if ((m & full) >= (full - rng) % excl) return m >>> bits;
      }
    }
  };
}

// Legacy bounded integers: masked rejection, inclusive range [0, rng]
function maskedBounded(g: Gen, rng: number): number {
  if (rng === 0) return 0;
  if (rng <= 0xffffffff) {
    if (rng === 0xffffffff) return g.next32();
    const m = mask32(rng);
    let v: number;
    while ((v = (g.next32() & m) >>> 0) > rng);
    return v;
  }
  return Number(masked64(g, BigInt(rng)));
}

function masked64(g: Gen, rng: bigint): bigint {
  const mb = mask64(rng);
  let v: bigint;
  while ((v = g.next64() & mb) > rng);
  return v;
}

// Generator's bounded integers: Lemire's method, inclusive range [0, rng]
function lemireBounded(g: Gen, rng: number): number {
  if (rng === 0) return 0;
  if (rng <= 0xffffffff) {
    if (rng === 0xffffffff) return g.next32();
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
  return Number(lemire64(g, BigInt(rng)));
}

function lemire64(g: Gen, rng: bigint): bigint {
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
// NumPy's standard_gamma and legacy_standard_gamma. Marsaglia and Tsang's
// method above 1 uses each generator's normal stream.
function standardGamma(g: Gen, shape: number): number {
  const exponential = () => g instanceof PCG64 ? zigExponential(g) : -crlog(1.0 - g.nextDouble());
  if (shape === 1.0) return exponential();
  if (shape === 0.0) return 0.0;
  if (shape < 1.0) {
    for (;;) {
      const U = g.nextDouble();
      const V = exponential();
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
      X = g instanceof PCG64 ? zigNormal(g) : legacyGauss(g);
      V = 1.0 + c * X;
    } while (V <= 0.0);
    V = V * V * V;
    const U = g.nextDouble();
    if (U < 1.0 - 0.0331 * (X * X) * (X * X)) return b * V;
    if (crlog(U) < 0.5 * X * X + b * (1.0 - V + crlog(V))) return b * V;
  }
}

// NumPy's random_beta: Johnk's algorithm at small shapes, with the
// limiting Bernoulli draw when both shapes are too small for a ratio.
function beta(g: PCG64, a: number, b: number): number {
  if (a <= 1 && b <= 1) {
    if (a < 3e-103 && b < 3e-103) return g.nextDouble() * (a + b) < a ? 1 : 0;
    for (;;) {
      const u = g.nextDouble(), v = g.nextDouble();
      const x = glibcPow(u, 1 / a), y = glibcPow(v, 1 / b);
      if (x + y > 1 || u + v === 0) continue;
      if (x > 0 && y > 0) return x / (x + y);
      const lx = crlog(u) / a, ly = crlog(v) / b;
      return lx > ly ? 1 / (1 + glibcExp(ly - lx)) : glibcExp(lx - ly) / (1 + glibcExp(lx - ly));
    }
  }
  const x = standardGamma(g, a), y = standardGamma(g, b);
  return x / (x + y);
}

// NumPy's random_hypergeometric: direct sampling without replacement for
// fewer than ten draws (including the complement), HRUA otherwise.
function hypergeometric(g: PCG64, good: number, bad: number, sample: number): number {
  const total = good + bad, draws = Math.min(sample, total - sample);
  if (draws < 10) {
    let remaining = total, successes = good;
    for (let i = 0; i < draws; i++) {
      if (successes === 0) break;
      if (successes === remaining) {
        successes -= draws - i;
        break;
      }
      if (randomInterval(g, remaining - 1) < successes) successes--;
      remaining--;
    }
    return draws === sample ? good - successes : successes;
  }
  const few = Math.min(good, bad), many = Math.max(good, bad);
  const p = few / total, q = many / total;
  const a = draws * p + 0.5;
  const c = Math.sqrt((total - draws) * draws * p * q / (total - 1) + 0.5);
  const h = 1.7155277699214135 * c + 0.8989161620588988;
  const mode = Math.floor((draws + 1) * (few + 1) / (total + 2));
  const logWeight = (k: number) => loggam(k + 1) + loggam(few - k + 1) + loggam(draws - k + 1) + loggam(many - draws + k + 1);
  const modeWeight = logWeight(mode), bound = Math.min(draws, few) + 1;
  const limit = Math.min(bound, Math.floor(a + 16 * c));
  for (;;) {
    const u = g.nextDouble(), v = g.nextDouble();
    const x = a + h * (v - 0.5) / u;
    if (!(x >= 0 && x < limit)) continue;
    const k = Math.floor(x), t = modeWeight - logWeight(k);
    if (u * (4 - u) - 3 <= t || (u * (u - t) < 1 && 2 * crlog(u) <= t)) {
      const n = good > bad ? draws - k : k;
      return draws === sample ? n : good - n;
    }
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

// ------------------------------------------------------------------ the module

newBuiltinModule("_nprandom", (m) => {
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  const shape = (size: any): number[] | null => (size === null || size === undefined ? null : Array.isArray(size) ? size.map(Number) : [Number(size)]);
  // the WebAssembly kernels for big fills (the same streams), else f()
  // (a small fill is JavaScript's: the same stream, without copying the generator's state in and out of the module,
  //  which costs more than the draws below a few hundred)
  const WASM_MIN = 256;
  const wasm = (g: Gen, dist: number, a: NDArray, lo = 0, rng = 0): boolean => {
    if (!(a.data instanceof Float64Array) || a.data.length < WASM_MIN) return false;
    if (g instanceof MT19937) {
      // (the key a copy, as the PCG words are: the generator changes only when every chunk is made, so a fill that
      //  falls back to JavaScript starts from the generator as it was)
      const key = Uint32Array.from(g.key), meta = Float64Array.of(g.pos, g.hasGauss ? 1 : 0, g.gauss);
      if (!inChunks(a.data, (out) => wasmRandom("mt", key, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
      g.key.set(key);
      [g.pos, g.hasGauss, g.gauss] = [meta[0], meta[1] !== 0, meta[2]];
      return true;
    }
    if (g.hasU32 !== 0 && g.hasU32 !== 1) return false;
    const words = BigUint64Array.of(g.state & M64, g.state >> 64n, g.inc & M64, g.inc >> 64n);
    const meta = Float64Array.of(g.hasU32 ? 1 : 0, g.u32);
    if (!inChunks(a.data, (out) => wasmRandom("pcg", words, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
    g.state = words[0] | (words[1] << 64n);
    [g.hasU32, g.u32] = [meta[0], meta[1]];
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
    return sh === null ? (dt === "float64" ? O.mkfloat(a.data[0]) : a.data[0]) : a;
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
  fn("pcg_state", (g: PCG64) => [O.normBig(g.state), O.normBig(g.inc), g.hasU32, g.u32]);
  fn("pcg_set_state", (g: PCG64, state: any, inc: any, hasU32: number, u32: number) => {
    [g.state, g.inc, g.hasU32, g.u32] = [BigInt(state), BigInt(inc), hasU32, u32];
    return null;
  });
  fn("doubles", (g: Gen, size: any) => fill(size, "float64", () => g.nextDouble(), g, 0));
  fn("legacy_gauss", (g: MT19937, size: any) => fill(size, "float64", () => legacyGauss(g), g, 1));
  fn("legacy_exponential", (g: MT19937, size: any) => fill(size, "float64", () => -crlog(1.0 - g.nextDouble()), g, 2));
  fn("legacy_gamma", (g: MT19937, shape: any, size: any) => fill(size, "float64", () => standardGamma(g, O.fv(shape) ?? Number(shape))));
  fn("hypergeometric", hypergeometric);
  fn("hypergeometric_array", (g: PCG64, out: NDArray, good: NDArray, bad: NDArray, sample: NDArray) => {
    for (let k = 0; k < out.size; k++) {
      let j = k, p = good.offset, q = bad.offset, r = sample.offset;
      for (let d = out.ndim - 1; d >= 0; d--) {
        const i = j % out.shape[d];
        j = Math.floor(j / out.shape[d]);
        p += i * good.strides[d];
        q += i * bad.strides[d];
        r += i * sample.strides[d];
      }
      out.data[k] = hypergeometric(g, good.data[p], bad.data[q], sample.data[r]);
      if ((k & 1023) === 0) O.pollInterrupt();
    }
    return out;
  });
  fn("dirichlet", (g: PCG64, alpha: NDArray, out: NDArray) => {
    const n = alpha.size, data = out.data;
    if (!out.size) return out;
    const at = (i: number): number => alpha.data[alpha.offset + i * alpha.strides[0]];
    let max = 0;
    for (let i = 0; i < n; i++) max = Math.max(max, at(i));
    if (max === 0) return out;
    if (max < 0.1) {
      // Stick breaking using reverse cumulative sums avoids normalizing
      // gamma variates that would all underflow for very small alphas.
      admitWork(out.size * 8 + n * 8, "dirichlet");
      const tail = new Float64Array(n);
      tail[n - 1] = at(n - 1);
      for (let i = n - 2; i >= 0; i--) tail[i] = tail[i + 1] + at(i);
      for (let k = 0; k < out.size; k += n) {
        let left = 1;
        for (let i = 0; i < n - 1; i++) {
          const v = beta(g, at(i), tail[i + 1]);
          data[k + i] = left * v;
          left *= 1 - v;
          if (tail[i + 1] === 0) break;
        }
        data[k + n - 1] = left;
        if ((k & 1023) === 0) O.pollInterrupt();
      }
    } else {
      for (let k = 0; k < out.size; k += n) {
        let sum = 0;
        for (let i = 0; i < n; i++) {
          const x = standardGamma(g, at(i));
          data[k + i] = x;
          sum += x;
        }
        const inv = 1 / sum;
        for (let i = 0; i < n; i++) data[k + i] *= inv;
        if ((k & 1023) === 0) O.pollInterrupt();
      }
    }
    return out;
  });
  fn("poisson", (g: Gen, lam: any, size: any) => fill(size, "int64", () => poisson(g, O.fv(lam) ?? Number(lam))));
  // (n an int64, exactly; a scalar result exactly, a Python int; with a size, n below 2**53, where every draw is a
  // double (numpy.random draws past that one by one, into int64 storage's own admission))
  fn("binomial", (g: Gen, n: any, p: any, size: any, legacy: any) => {
    const N = binomN(BigInt(n)), pp = O.fv(p) ?? Number(p), leg = !!legacy;
    if (shape(size) === null) return binomial(g, N, pp, leg);
    return fill(size, "int64", () => binomial(g, N, pp, leg) as number);
  });
  fn("bounded", (g: Gen, low: any, high: any, size: any, lemire: boolean, name: string, endpoint: boolean, only = false) => {
    if (size === null && name === "int64" && typeof low === "number" && typeof high === "number") {
      // (one draw in a range of 32 bits, at once)
      const rng = high - (endpoint ? 0 : 1) - low;
      if (rng >= 0 && rng <= 0xffffffff) return low + (lemire ? lemireBounded(g, rng) : maskedBounded(g, rng));
    }
    if (name === "int64" && !only && Array.isArray(size) && Number.isSafeInteger(low) && Number.isSafeInteger(high)) {
      // (an int64 array of draws in a range of 32 bits, at once)
      const rng = high - (endpoint ? 0 : 1) - low;
      if (rng >= 0 && rng <= 0xffffffff) return fill(size, "int64", () => low + (lemire ? lemireBounded(g, rng) : maskedBounded(g, rng)), g, lemire ? 4 : 3, low, rng);
    }
    const dt = toDtype(name), bits = dt.kind === "b" ? 1 : dt.itemsize * 8;
    const span = 1n << BigInt(bits), lower = dt.kind === "i" ? -(span >> 1n) : 0n;
    const adjust = endpoint ? 0n : 1n;
    const draw = bits < 32 ? narrowBounded(g, bits, lemire)
      : (rng: number) => lemire ? lemireBounded(g, rng) : maskedBounded(g, rng);
    // A 64-bit dtype still draws 32-bit words when the interval fits. Keep wide offsets
    // and ranges exact until the final store, even when the high bound is exclusive.
    const exact = (lo: bigint, rng: bigint) => lo + (rng <= 0xffffffffn ? BigInt(draw(Number(rng)))
      : lemire ? lemire64(g, rng) : masked64(g, rng));
    const upper = lower + span - 1n + adjust;
    let allZero = true, invalid = false;
    const check = (lo: number | bigint, hi: number | bigint) => {
      if (lo < lower) raise(T.ValueError, `low is out of bounds for ${name}`);
      if (hi > upper) raise(T.ValueError, `high is out of bounds for ${name}`);
      if (lo) allZero = false;
      if (endpoint ? lo > hi : lo >= hi) invalid = true;
    };
    const checkOrder = () => {
      if (invalid) raise(T.ValueError, allZero ? (endpoint ? "high < 0" : "high <= 0") : (endpoint ? "low > high" : "low >= high"));
    };
    if (!(low instanceof NDArray || high instanceof NDArray)) {
      const lo = BigInt(low), hi = BigInt(high), rng = hi - adjust - lo;
      check(lo, hi);
      checkOrder();
      if (size === null) return O.normBig(exact(lo, rng));
      if (Number.isSafeInteger(Number(lo)) && Number.isSafeInteger(Number(hi)) && rng <= 0xffffffffn) {
        const start = Number(lo), r = Number(rng);
        // (32 bits: the int64 fill's numbers, made by its kernel)
        if (bits === 32) return cast(fill(size, "int64", () => start + draw(r), g, lemire ? 4 : 3, start, r), dt);
        return fill(size, name, () => start + draw(r), g, bits < 32 ? -1 : lemire ? 4 : 3, start, r);
      }
      return fill(size, name, () => admitWide(exact(lo, rng), dt));
    }

    // Validate the entire broadcast before consuming any of the stream. NumPy checks
    // array bounds before truncation for the smaller dtypes, after it for 64 bits.
    const out = empty(shape(size)!, dt);
    const strides = (a: any) => a instanceof NDArray ? a.strides : out.shape.map(() => 0);
    const at = (a: any, i: number) => {
      if (!(a instanceof NDArray)) return a;
      const v = a.data[i];
      if (!Number.isFinite(v)) raise(T.ValueError, "cannot convert non-finite bound to integer");
      return bits === 64 ? Math.trunc(v) : v;
    };
    const each = (f: (lo: number | bigint, hi: number | bigint, k: number) => void) =>
      loop2(out.shape, strides(low), low.offset ?? 0, strides(high), high.offset ?? 0, (i, j, k) => {
        if ((k & 1023) === 0) O.pollInterrupt();
        f(at(low, i), at(high, j), k);
      });
    each(check);
    checkOrder();
    // (only: the bounds of a shape broader than the draws', checked and nothing drawn)
    if (only) return null;
    each((lo, hi, k) => {
      if (bits === 64) out.data[k] = admitWide(exact(BigInt(lo), BigInt(hi) - adjust - BigInt(lo)), dt);
      else {
        const start = Math.trunc(Number(lo)), rng = Math.trunc(Number(hi)) - Number(adjust) - start;
        // A positive fractional interval can truncate to an empty one, wrapping the range.
        out.data[k] = rng < 0 ? (bits === 1 ? draw(1) : start + draw(2 ** bits - 1)) : start + draw(rng);
      }
    });
    return out;
  });
  // choice(a, size) with replacement and no p, for a 1-D array a (real numeric or string) of n > 0 elements: the
  // indices drawn exactly as bounded draws them in [0, n) (the same kernel or loop, the same stream),
  // into a scratch buffer reused from call to call rather than an int64 array, then a[indices]; null (nothing drawn)
  // for any other operand. The size is checked and the draws and the output admitted (its dimensions, elements and
  // bytes, as bounded's int64 array is) before any number is drawn or any buffer made, so a refused call leaves the
  // generator as it was; and a pending Stop is taken before the draws.
  fn("choice_take", (g: Gen, pop: any, size: any, lemire: any) => {
    if (!((pop instanceof NDArray && !pop.dt.cplx) || pop instanceof StrArray) || pop.shape.length !== 1) return null;
    // (a dimension past 2**53, which a number would round, refused before any draw: past int64 in NumPy's words, else
    // as int64 values beyond 2**53 are, so (0, 2**53 + 1) is never made as (0, 2**53))
    for (const d of Array.isArray(size) ? size : size === null || size === undefined ? [] : [size]) {
      if (typeof d === "number" ? Math.abs(d) <= 2 ** 53 : BigInt(d) >= -(2n ** 53n) && BigInt(d) <= 2n ** 53n) continue;
      if (BigInt(d) > 2n ** 63n - 1n || BigInt(d) < -(2n ** 63n)) raise(T.OverflowError, "Python int too large to convert to C long");
      raise(T.NotImplementedError, "int64 values beyond 2**53 are not supported yet");
    }
    const n = pop.shape[0], sh = shape(size);
    if (sh === null || n === 0 || n - 1 > 0xffffffff) return null;
    admitArray(sh, toDtype("int64"));
    admitArray(sh, pop.dt as any);
    let m = 1;
    for (const d of sh) m *= d;
    admitWork(m * (8 + pop.dt.itemsize), "choice");
    O.pollInterrupt();
    // (the scratch replaced by one of exactly m, within what was admitted, when it is too small: never a larger one)
    if (m <= CHOICE_SCRATCH_ELEMS && choiceScratch.length < m) {
      choiceScratch = EMPTY_SCRATCH;
      choiceScratch = new Float64Array(m);
    }
    const idx = m <= CHOICE_SCRATCH_ELEMS ? choiceScratch.subarray(0, m) : new Float64Array(m);
    const rng = n - 1;
    // (the JavaScript draws a block of 1,024 at a time, Stop polled after each, as the gathers poll)
    if (!wasm(g, lemire ? 4 : 3, { data: idx } as NDArray, 0, rng)) {
      for (let i0 = 0; i0 < m; i0 += 1024) {
        const e = Math.min(m, i0 + 1024);
        if (lemire) for (let i = i0; i < e; i++) idx[i] = lemireBounded(g, rng);
        else for (let i = i0; i < e; i++) idx[i] = maskedBounded(g, rng);
        O.pollInterrupt();
      }
    }
    return take1d(pop, idx, sh);
  });
  // in-place Fisher-Yates shuffle of an array's first axis, as NumPy (legacy: masked; Generator: Lemire)
  fn("shuffle_order", (g: Gen, n: any, lemire: any) => {
    const N = Number(n);
    const js: number[] = [];
    for (let i = N - 1; i >= 1; i--) js.push(lemire ? lemireBounded(g, i) : randomInterval(g, i));
    return js;
  });
  // the same Fisher-Yates swaps made in place on a writable 1-D array's storage (numeric, complex by its pairs, string
  // or object), each draw as shuffle_order's, in its order; false (nothing drawn) for any other operand
  fn("shuffle_1d", (g: Gen, x: any, lemire: any) => {
    if (!(x instanceof NDArray || x instanceof StrArray || x instanceof ObjArray) || x.shape.length !== 1 || x.ro) return false;
    O.pollInterrupt();
    // (float and complex storage moved as its raw words, so every bit is kept, a signalling NaN's too (a float32 read
    // as a JS number is quieted): float32 one Uint32 an element, float64 two, a complex number twice its part's;
    // integer and bool storage holds no NaN and moves as numbers, exactly)
    const n = x.shape[0], o = x.offset, st = x.strides[0], raw = x.data;
    const fl = x instanceof NDArray && (x.dt.kind === "f" || x.dt.kind === "c");
    let d: any = raw, w = x instanceof NDArray && x.dt.cplx ? 2 : 1;
    if (fl && raw instanceof Float32Array) d = new Uint32Array(raw.buffer, raw.byteOffset, raw.length);
    else if (fl && raw instanceof Float64Array) {
      d = new Uint32Array(raw.buffer, raw.byteOffset, 2 * raw.length);
      w *= 2;
    } else if (x instanceof NDArray && raw.raw) {
      const [words, each] = rawWords(x.dt, raw);
      d = words;
      w *= each;
    }
    const swaps = () => {
      for (let i = n - 1; i >= 1; i--) {
        const j = lemire ? lemireBounded(g, i) : randomInterval(g, i);
        const p = w * (o + i * st), q = w * (o + j * st);
        for (let c = 0; c < w; c++) {
          const t = d[p + c];
          d[p + c] = d[q + c];
          d[q + c] = t;
        }
        if ((i & 1023) === 0) O.pollInterrupt();
      }
    };
    // (64-bit integers in a buffer's bytes: exactly, whatever they are)
    if (x instanceof NDArray && raw.raw) moved(swaps);
    else swaps();
    return true;
  });
  fn("shuffle_index", (g: PCG64, i: number) => randomInterval(g, i));
  // Generator.choice(replace=False): Floyd's algorithm (or a tail shuffle for
  // large populations), then a shuffle, as numpy/random/_generator.pyx
  fn("choice_noreplace", (g: Gen, popSize: any, size: any, shuffle: any) => {
    const N = Number(popSize), k = Number(size);
    const lem = (i: number) => lemireBounded(g, i);
    let idx: number[];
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
  fn("get_state", (g: MT19937) => [Array.from(g.key), g.pos, g.hasGauss ? 1 : 0, g.gauss]);
  fn("set_state", (g: MT19937, key: any, pos: any, hasGauss: any, gauss: any) => {
    // (O.fv: an integral float, such as a gauss of 0.0 or a pos of 3.0, is a FloatBox, which Number makes NaN)
    const num = (x: any) => O.fv(x) ?? Number(x);
    g.key.set(key.map(num));
    g.pos = num(pos);
    g.hasGauss = !!num(hasGauss);
    g.gauss = num(gauss);
    return null;
  });
  fn("next32", (g: Gen) => g.next32());
});

// choice_take's index buffer, reused by the draws of up to 2**17 elements (1 MiB), replaced by one of the size a draw
// needs when it is too small; a larger draw has its own
const CHOICE_SCRATCH_ELEMS = 2 ** 17;
const EMPTY_SCRATCH = new Float64Array(0);
let choiceScratch = EMPTY_SCRATCH;

// Draws made by the WebAssembly kernel a chunk at a time: 2**24 draws (128 MiB) a chunk, the last part up to 2**25 (256 MiB)
let randomChunk = 2 ** 24;
/** (tests only: a smaller chunk, so a chunked fill's stream can be compared with one call's) */
export function setRandomChunk(n: number): number {
  const was = randomChunk;
  randomChunk = n;
  return was;
}

export { NDArray };
export { MT19937, maskedBounded, mask32 };
