// The bit generators and distributions behind numpy.random, reproducing
// NumPy's streams: MT19937, PCG64 and Philox, seeded through NumPy's
// SeedSequence (MT19937 also by RandomState's legacy seeding), the
// distributions of Generator, and the legacy algorithms of RandomState
// (np.random.seed / rand / randn / randint ...).
// Algorithms follow numpy/random/src (mt19937, pcg64, philox, distributions,
// legacy-distributions) and numpy/random/bit_generator.pyx.

import * as Obj from "./object";
import * as O from "./ops";
import { newBuiltinModule } from "./modules";
import { NDArray, StrArray, ObjArray, admitArray, admitWide, admitWork, copy as cast, empty, loop2, shapeFor, take1d, toDtype } from "./numpy";
import { glibcLog as crlog, glibcExp, glibcExpf, glibcLog1p, glibcLog1pf, glibcPow, LOG_TABLES, EXP_TABLES } from "./libm";
import { KI, WI, FI, KE, WE, FE, ZIGGURAT_NOR_R, ZIGGURAT_NOR_INV_R, ZIGGURAT_EXP_R } from "./ziggurat_data";
import { wasmRandom } from "./kernels";

const { T, raise } = Obj;
const M64 = (1n << 64n) - 1n;
const M128 = (1n << 128n) - 1n;

// ------------------------------------------------------------------ MT19937

class MT19937 {
  key = new Uint32Array(624);
  pos = 624;
  seed(s: number) {
    let seed = s >>> 0;
    for (let i = 0; i < 624; i++) {
      this.key[i] = seed;
      seed = (Math.imul(1812433253, seed ^ (seed >>> 30)) + i + 1) >>> 0;
    }
    this.pos = 624;
  }
  // MT19937(seed): 624 words of the SeedSequence, the first replaced (NumPy starts at the last word)
  seedWords(words: number[]) {
    this.key.set(words);
    this.key[0] = 0x80000000;
    this.pos = 623;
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
  }
  save(): () => void {
    const key = Uint32Array.from(this.key), pos = this.pos;
    return () => {
      this.key.set(key);
      this.pos = pos;
    };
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
  save(): () => void {
    const { state, hasU32, u32 } = this;
    return () => void Object.assign(this, { state, hasU32, u32 });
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

// Philox 4x64, 10 rounds (Salmon, Moraes, Dror and Shaw, "Parallel random numbers: as easy as 1, 2, 3", 2011), with
// NumPy's buffer of four outputs: the 256-bit counter is stepped before each block
class Philox {
  buffer: bigint[] = [0n, 0n, 0n, 0n];
  pos = 4;
  hasU32 = 0;
  u32 = 0;
  constructor(public key: readonly bigint[], public counter: bigint) {}
  save(): () => void {
    const { buffer, pos, hasU32, u32, counter } = this;
    return () => void Object.assign(this, { buffer, pos, hasU32, u32, counter });
  }
  next64(): bigint {
    if (this.pos === 4) {
      this.counter = BigInt.asUintN(256, this.counter + 1n);
      let [a, b, c, d] = [0n, 64n, 128n, 192n].map((i) => (this.counter >> i) & M64);
      let [k0, k1] = this.key;
      for (let r = 0; r < 10; r++) {
        const p = a * 0xd2e7470ee14c6c93n, q = c * 0xca5a826395121157n;
        [a, b, c, d] = [(q >> 64n) ^ b ^ k0, q & M64, (p >> 64n) ^ d ^ k1, p & M64];
        k0 = (k0 + 0x9e3779b97f4a7c15n) & M64;
        k1 = (k1 + 0xbb67ae8584caa73bn) & M64;
      }
      this.buffer = [a, b, c, d];
      this.pos = 0;
    }
    return this.buffer[this.pos++];
  }
  next32 = PCG64.prototype.next32;
  nextDouble = PCG64.prototype.nextDouble;
}

// numpy.random.SeedSequence's pool, mixed from its entropy words
function seedPool(entropy: number[], poolSize: number): number[] {
  const INIT_A = 0x43b0d7e5, MULT_A = 0x931e8875;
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
  const N = poolSize, pool: number[] = [];
  for (let i = 0; i < N; i++) pool.push(hashmix(i < entropy.length ? entropy[i] : 0));
  for (let s = 0; s < N; s++) {
    if ((s & 255) === 255) O.pollInterrupt();
    for (let d = 0; d < N; d++) if (s !== d) pool[d] = mix(pool[d], hashmix(pool[s]));
  }
  for (let s = N; s < entropy.length; s++) for (let d = 0; d < N; d++) pool[d] = mix(pool[d], hashmix(entropy[s]));
  return pool;
}
// ... and its generate_state(n_words, uint32)
function seedState(pool: number[], nWords: number): number[] {
  const INIT_B = 0x8b51f9dd, MULT_B = 0x58f38ded, XSHIFT = 16;
  const out: number[] = [];
  let hc = INIT_B;
  for (let i = 0; i < nWords; i++) {
    let v = pool[i % pool.length];
    v = (v ^ hc) >>> 0;
    hc = Math.imul(hc, MULT_B) >>> 0;
    v = Math.imul(v, hc) >>> 0;
    v = (v ^ (v >>> XSHIFT)) >>> 0;
    out.push(v);
  }
  return out;
}

type Gen = MT19937 | PCG64 | Philox;

/** A RandomState's view of its bit generator: the spare Gaussian is the RandomState's own, as in NumPy's aug_bitgen_t. */
class Legacy {
  hasGauss = false;
  gauss = 0;
  constructor(readonly g: Gen) {}
}

// ------------------------------------------------------------------ distributions

function legacyGauss(a: Legacy): number {
  const g = a.g;
  if (a.hasGauss) {
    a.hasGauss = false;
    const t = a.gauss;
    a.gauss = 0;
    return t;
  }
  let x1: number, x2: number, r2: number;
  do {
    x1 = 2.0 * g.nextDouble() - 1.0;
    x2 = 2.0 * g.nextDouble() - 1.0;
    r2 = x1 * x1 + x2 * x2;
  } while (r2 >= 1.0 || r2 === 0.0);
  const f = Math.sqrt((-2.0 * crlog(r2)) / r2);
  a.gauss = f * x1;
  a.hasGauss = true;
  return f * x2;
}

// Generator.standard_normal and standard_exponential: NumPy's ziggurats
// (numpy/random/src/distributions/distributions.c), on 64-bit draws
function zigNormal(g: Gen): number {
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
function zigExponential(g: Gen): number {
  for (;;) {
    const r64 = g.next64() >> 3n;
    const idx = Number(r64 & 0xffn), ri = Number(r64 >> 8n);
    const x = ri * WE[idx];
    if (ri < KE[idx]) return x;
    if (idx === 0) return ZIGGURAT_EXP_R - glibcLog1p(-g.nextDouble());
    if ((FE[idx - 1] - FE[idx]) * g.nextDouble() + FE[idx] < glibcExp(-x)) return x;
  }
}

// The float32 streams (random_standard_uniform_f, _normal_f and _exponential_f): 32-bit draws and float arithmetic,
// each operation rounded.  Their tables are the double ones rescaled to 23- and 24-bit integers and rounded, but for
// four entries whose decimals in ziggurat_constants.h round the other way.
const { fround } = Math;
const scaled = (t: Float64Array, by: number, round: (x: number) => number): number[] => Array.from(t, (x) => round(x * by));
const KI_F = scaled(KI, 2 ** -29, Math.round), WI_F = scaled(WI, 2 ** 29, fround), FI_F = scaled(FI, 1, fround);
const KE_F = scaled(KE, 2 ** -30, Math.round), WE_F = scaled(WE, 2 ** 30, fround), FE_F = scaled(FE, 1, fround);
WE_F[226] = fround(4.4002546e-7);
FE_F[128] = fround(0.188181199);
FE_F[154] = fround(0.132445328);
FE_F[171] = fround(0.101322997);
const nextFloat = (g: Gen): number => (g.next32() >>> 8) / 16777216;
function zigNormalF(g: Gen): number {
  for (;;) {
    const r = g.next32(), idx = r & 0xff, rabs = r >>> 9;
    let x = fround(rabs * WI_F[idx]);
    if (r & 0x100) x = -x;
    if (rabs < KI_F[idx]) return x;
    if (idx === 0) {
      for (;;) {
        const xx = fround(fround(-ZIGGURAT_NOR_INV_R) * glibcLog1pf(-nextFloat(g)));
        const yy = -glibcLog1pf(-nextFloat(g));
        if (fround(yy + yy) > fround(xx * xx)) {
          const t = fround(fround(ZIGGURAT_NOR_R) + xx);
          return (rabs >>> 8) & 1 ? -t : t;
        }
      }
    } else if (fround(fround(fround(FI_F[idx - 1] - FI_F[idx]) * nextFloat(g)) + FI_F[idx]) < glibcExp(-0.5 * x * x)) return x;
  }
}
function zigExponentialF(g: Gen): number {
  for (;;) {
    const r = g.next32() >>> 1, idx = r & 0xff, ri = r >>> 8;
    const x = fround(ri * WE_F[idx]);
    if (ri < KE_F[idx]) return x;
    if (idx === 0) return fround(fround(ZIGGURAT_EXP_R) - glibcLog1pf(-nextFloat(g)));
    if (fround(fround(fround(FE_F[idx - 1] - FE_F[idx]) * nextFloat(g)) + FE_F[idx]) < glibcExpf(-x)) return x;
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

// f(), the generator put back as it was when f refuses: a draw past 2**53 that no
// double holds can't be stored in an int64 or uint64 array
function orRestore<R>(g: Gen, f: () => R): R {
  const restore = g.save();
  try {
    return f();
  } catch (e) {
    restore();
    throw e;
  }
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
function standardGamma(from: Gen | Legacy, shape: number): number {
  const legacy = from instanceof Legacy ? from : null, g = from instanceof Legacy ? from.g : from;
  const exponential = () => legacy ? -crlog(1.0 - g.nextDouble()) : zigExponential(g);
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
      X = legacy ? legacyGauss(legacy) : zigNormal(g);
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
function beta(g: Gen, a: number, b: number): number {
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
function hypergeometric(g: Gen, good: number, bad: number, sample: number): number {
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
  // (a small count, as a number or in a list, is its own shape)
  const small = (n: any): boolean => typeof n === "number" && n >= 0 && n < 65536 && Number.isInteger(n);
  const shape = (size: any, dt: string): number[] | null => {
    if (size === null || size === undefined) return null;
    if (small(size)) return [size];
    if (Array.isArray(size) && size.length === 1 && small(size[0])) return [size[0]];
    return shapeFor(size, toDtype(dt));
  };
  // (a Python number, or a NumPy one, which is an object that Number would make NaN)
  const big = (x: any): bigint => BigInt(O.index(x));
  const int = (x: any): number => typeof x === "number" ? x : Number(O.index(x));
  const num = (x: any): number => O.fv(x) ?? int(x);
  // the WebAssembly kernels for big fills (the same streams), else f()
  // (a small fill is JavaScript's: the same stream, without copying the generator's state in and out of the module,
  //  which costs more than the draws below a few hundred)
  const WASM_MIN = 256;
  const wasm = (g: Gen, dist: number, a: NDArray, lo = 0, rng = 0, aug?: Legacy): boolean => {
    if (!(a.data instanceof Float64Array) || a.data.length < WASM_MIN) return false;
    if (g instanceof MT19937) {
      // (the key a copy, as the PCG words are: the generator changes only when every chunk is made, so a fill that
      //  falls back to JavaScript starts from the generator as it was)
      const key = Uint32Array.from(g.key), meta = Float64Array.of(g.pos, aug?.hasGauss ? 1 : 0, aug?.gauss ?? 0);
      if (!inChunks(a.data, (out) => wasmRandom("mt", key, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
      g.key.set(key);
      g.pos = meta[0];
      if (aug) [aug.hasGauss, aug.gauss] = [meta[1] !== 0, meta[2]];
      return true;
    }
    // (a PCG64's kernel keeps no spare Gaussian)
    if (!(g instanceof PCG64) || aug) return false;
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
  const fill = (size: any, dt: string, f: () => number, g?: Gen, dist = -1, lo = 0, rng = 0, aug?: Legacy): any => {
    const sh = shape(size, dt);
    if (sh === null) return dt === "float64" || dt === "float32" ? O.mkfloat(f()) : O.normBig(BigInt(f()));
    const a = empty(sh, toDtype(dt));
    if (!(g && dist >= 0 && wasm(g, dist, a, lo, rng, aug))) {
      for (let i = 0; i < a.data.length; i++) {
        a.data[i] = f();
        if ((i & 0xffff) === 0) O.pollInterrupt();
      }
    }
    return a;
  };
  // An array of draws whose parameters are numbers or arrays already broadcast to its shape, the draws made in C order.
  const fillEach = (size: any, dt: string, p: any, q: any, f: (p: number, q: number) => number | bigint): any => {
    const sh = shape(size, dt);
    if (sh === null) {
      const v = f(num(p), num(q));
      return dt === "float64" ? O.mkfloat(v as number) : O.normBig(BigInt(v));
    }
    const a = empty(sh, toDtype(dt)), still = sh.map(() => 0);
    const read = (x: any): any => x instanceof NDArray ? x : { data: [num(x)], strides: still, offset: 0 };
    const P = read(p), Q = read(q);
    loop2(sh, P.strides, P.offset, Q.strides, Q.offset, (i, j, k) => {
      if ((k & 1023) === 0) O.pollInterrupt();
      const v = f(P.data[i], Q.data[j]);
      a.data[k] = typeof v === "number" ? v : admitWide(v, a.dt);
    });
    return a;
  };
  // the words of an integer seed, least significant first (_int_to_uint32_array)
  fn("seed_words", (seed: any) => {
    let s = big(seed);
    const out: number[] = [];
    do out.push(Number(s & 0xffffffffn)); while ((s >>= 32n) > 0n);
    return out;
  });
  fn("seed_pool", (entropy: any[], poolSize: any) => seedPool(entropy.map(int), int(poolSize)));
  fn("seed_state", (pool: any[], n: any) => {
    admitWork(8 * int(n), "generate_state");
    return seedState(pool.map(int), int(n));
  });
  const pair = (w: number[], i: number) => (BigInt(w[i + 1]) << 32n) | BigInt(w[i]);
  // the bit generators from their SeedSequence's words, and RandomState's legacy seeding in place
  fn("mt19937", (seed: any) => {
    const g = new MT19937();
    g.seed(int(seed));
    return g;
  });
  fn("mt19937_words", (words: number[]) => {
    const g = new MT19937();
    g.seedWords(words);
    return g;
  });
  fn("mt19937_legacy_seed", (g: MT19937, seed: any) => {
    if (Array.isArray(seed)) g.seedArray(seed.map(int));
    else g.seed(int(seed));
    return null;
  });
  fn("pcg64", (w: number[]) => {
    const g = new PCG64();
    g.setSeed((pair(w, 0) << 64n) | pair(w, 2), (pair(w, 4) << 64n) | pair(w, 6));
    return g;
  });
  fn("philox", (key: any, counter: any) => new Philox([big(key) & M64, big(key) >> 64n], big(counter)));
  fn("legacy", (g: Gen) => new Legacy(g));
  fn("gauss_state", (a: Legacy) => [a.hasGauss ? 1 : 0, O.mkfloat(a.gauss)]);
  fn("set_gauss", (a: Legacy, hasGauss: any, gauss: any) => {
    [a.hasGauss, a.gauss] = [!!num(hasGauss), num(gauss)];
    return null;
  });
  // a bit generator's own words: MT19937's are 32 bits, the others' 64
  fn("random_raw", (g: Gen, size: any) => {
    if (size === null) return g instanceof MT19937 ? g.next32() : O.normBig(g.next64());
    const dt = toDtype("uint64");
    return orRestore(g, () => fill(size, "uint64", () => g instanceof MT19937 ? g.next32() : admitWide(g.next64(), dt)));
  });
  fn("skip_raw", (g: Gen, n: any) => {
    const count = int(n);
    for (let i = 0; i < count; i++) {
      if (g instanceof MT19937) g.next32();
      else g.next64();
      if ((i & 1023) === 0) O.pollInterrupt();
    }
    return null;
  });
  fn("pcg_state", (g: PCG64) => [O.normBig(g.state), O.normBig(g.inc), g.hasU32, g.u32]);
  fn("pcg_set_state", (g: PCG64, state: any, inc: any, hasU32: any, u32: any) => {
    [g.state, g.inc, g.hasU32, g.u32] = [big(state), big(inc), int(hasU32), int(u32)];
    return null;
  });
  fn("philox_state", (g: Philox) => [O.normBig(g.key[0] | (g.key[1] << 64n)), O.normBig(g.counter), g.buffer.map((b) => O.normBig(b)), g.pos, g.hasU32, g.u32]);
  fn("philox_set_state", (g: Philox, key: any, counter: any, buffer: any[], pos: any, hasU32: any, u32: any) => {
    [g.key, g.counter, g.buffer] = [[big(key) & M64, big(key) >> 64n], big(counter), buffer.map(big)];
    [g.pos, g.hasU32, g.u32] = [int(pos), int(hasU32), int(u32)];
    return null;
  });
  // z's elements replaced by loc + scale * z, or by scale * z where loc is null (loc and scale numbers or arrays
  // broadcast to z's shape): C's arithmetic, with no floating-point warnings
  fn("affine", (z: NDArray, scale: any, loc: any) => {
    const still = z.shape.map(() => 0);
    const read = (x: any): any => x instanceof NDArray ? x : { data: [num(x)], strides: still, offset: 0 };
    const S = read(scale), L = read(loc ?? 0), d = z.data;
    loop2(z.shape, S.strides, S.offset, L.strides, L.offset, loc === null
      ? (i, _j, k) => void (d[k] = S.data[i] * d[k])
      : (i, j, k) => void (d[k] = L.data[j] + S.data[i] * d[k]));
    return z;
  });
  fn("doubles", (g: Gen, size: any) => fill(size, "float64", () => g.nextDouble(), g, 0));
  fn("floats", (g: Gen, size: any) => fill(size, "float32", () => nextFloat(g)));
  fn("legacy_gauss", (a: Legacy, size: any) => fill(size, "float64", () => legacyGauss(a), a.g, 1, 0, 0, a));
  fn("legacy_exponential", (g: Gen, size: any) => fill(size, "float64", () => -crlog(1.0 - g.nextDouble()), g, 2));
  fn("standard_gamma", (g: Gen | Legacy, k: any, size: any) => fillEach(size, "float64", k, 0, (k) => standardGamma(g, k)));
  fn("hypergeometric", hypergeometric);
  fn("hypergeometric_array", (g: Gen, out: NDArray, good: NDArray, bad: NDArray, sample: NDArray) => {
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
  fn("dirichlet", (g: Gen, alpha: NDArray, out: NDArray) => {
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
  fn("poisson", (g: Gen, lam: any, size: any) => fillEach(size, "int64", lam, 0, (lam) => poisson(g, lam)));
  // (n an int64, exactly, as a number or a bigint, or an array; a draw past 2**53 that is no double is kept only as a
  // scalar)
  fn("binomial", (g: Gen, n: any, p: any, size: any, legacy: any) => {
    if (n instanceof NDArray)
      return orRestore(g, () => fillEach(size, "int64", n, p, (n, p) => binomial(g, binomN(BigInt(n)), p, !!legacy)));
    const N = binomN(big(n)), draws = () => fillEach(size, "int64", 0, p, (_, p) => binomial(g, N, p, !!legacy));
    return size === null ? draws() : orRestore(g, draws);
  });
  // a bound's element (or the number it is), truncated as int() truncates it
  const at = (a: any, i: number): number | bigint => {
    if (typeof a !== "object") return a;
    const v = a.data[i];
    if (typeof v === "bigint") return v;
    if (Number.isFinite(v)) return Math.trunc(v);
    return Number.isNaN(v) ? raise(T.ValueError, "cannot convert float NaN to integer")
      : raise(T.OverflowError, "cannot convert float infinity to integer");
  };
  const elements = (a: any, f: (v: number | bigint) => void): void => {
    if (typeof a !== "object") return f(a);
    loop2(a.shape, a.strides, a.offset, a.strides, a.offset, (i, _j, k) => {
      if ((k & 1023) === 0) O.pollInterrupt();
      f(at(a, i));
    });
  };
  const outOfOrder = (allZero: boolean, endpoint: boolean) =>
    raise(T.ValueError, allZero ? (endpoint ? "high < 0" : "high <= 0") : (endpoint ? "low > high" : "low >= high"));
  // The bounds of a 64-bit dtype (integers or arrays), where NumPy checks them: each one's elements in its range, a low
  // bound's for low null, else a high one's, low the bounds it goes with; then each pair, broadcast to one shape.
  fn("check_bound", (a: any, low: any, name: string, endpoint: boolean) => {
    const lower = name === "int64" ? -(1n << 63n) : 0n, upper = name === "int64" ? (1n << 63n) - 1n : M64;
    const first = low !== null && !endpoint ? lower + 1n : lower, last = low !== null && !endpoint ? upper + 1n : upper;
    elements(a, (v) => {
      if (v > last || (low === null && v < first)) raise(T.ValueError, `${low === null ? "low" : "high"} is out of bounds for ${name}`);
      if (v < first) {
        let allZero = true;
        elements(low, (l) => void (l && (allZero = false)));
        outOfOrder(allZero, endpoint);
      }
    });
    return null;
  });
  fn("check_pairs", (low: any, high: any, shape: number[], endpoint: boolean) => {
    const still = shape.map(() => 0), strides = (a: any) => typeof a === "object" ? a.strides : still;
    let allZero = true, invalid = false;
    loop2(shape, strides(low), low.offset ?? 0, strides(high), high.offset ?? 0, (i, j, k) => {
      if ((k & 1023) === 0) O.pollInterrupt();
      const lo = at(low, i), hi = at(high, j);
      if (lo) allZero = false;
      if (endpoint ? lo > hi : lo >= hi) invalid = true;
    });
    if (invalid) outOfOrder(allZero, endpoint);
    return null;
  });
  // (full: for array bounds, already checked, the shape they are broadcast to, whose first places size's draws take)
  fn("bounded", (g: Gen, low: any, high: any, size: any, lemire: boolean, name: string, endpoint: boolean, full: number[] | null = null) => {
    if (name === "int64" && typeof low === "number" && typeof high === "number") {
      // (integer bounds and a range of 32 bits, at once)
      const rng = high - (endpoint ? 0 : 1) - low;
      if (rng >= 0 && rng <= 0xffffffff) {
        const one = () => low + (lemire ? lemireBounded(g, rng) : maskedBounded(g, rng));
        if (size === null) return one();
        if (full === null) return fill(size, name, one, g, lemire ? 4 : 3, low, rng);
      }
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
    const outside = (bound: string) => raise(T.ValueError, `${bound} is out of bounds for ${name}`);
    if (full === null) {
      const lo = BigInt(low), hi = BigInt(high), rng = hi - adjust - lo;
      if (lo < lower) outside("low");
      if (hi > upper) outside("high");
      if (endpoint ? lo > hi : lo >= hi) outOfOrder(!lo, endpoint);
      if (size === null) return O.normBig(exact(lo, rng));
      if (Number.isSafeInteger(Number(lo)) && Number.isSafeInteger(Number(hi)) && rng <= 0xffffffffn) {
        const start = Number(lo), r = Number(rng);
        // (32 bits: the int64 fill's numbers, made by its kernel)
        if (bits === 32) return cast(fill(size, "int64", () => start + draw(r), g, lemire ? 4 : 3, start, r), dt);
        return fill(size, name, () => start + draw(r), g, bits < 32 ? -1 : lemire ? 4 : 3, start, r);
      }
      return orRestore(g, () => fill(size, name, () => admitWide(exact(lo, rng), dt)));
    }

    // The smaller dtypes' array bounds come cast to the next larger type (random.py's _narrow_bounds).
    const out = empty(shape(size, name)!, dt), n = out.data.length, still = full.map(() => 0);
    const strides = (a: any) => typeof a === "object" ? a.strides : still;
    // C's arithmetic, wrapped to the dtype's width, as a NaN bound's cast and a fractional interval that truncates
    // to an empty one need
    const width = dt.itemsize * 8, open = Number(adjust);
    const wrap = (v: bigint) => Number(BigInt.asUintN(width, v));
    const each = (f: (i: number, j: number, k: number) => void) =>
      loop2(full, strides(low), low.offset ?? 0, strides(high), high.offset ?? 0, (i, j, k) => {
        if ((k & 1023) === 0) O.pollInterrupt();
        if (k < n) f(i, j, k);
      });
    if (bits === 64) {
      orRestore(g, () => each((i, j, k) => {
        const l = at(low, i), h = at(high, j), d = Number(h) - open - Number(l);
        if (d >= 0 && d <= 0xffffffff && Number.isSafeInteger(l) && Number.isSafeInteger(h)) out.data[k] = (l as number) + draw(d);
        else out.data[k] = admitWide(exact(BigInt(l), BigInt(h) - adjust - BigInt(l)), dt);
      }));
      return out;
    }
    // (a bool's range is a byte, as NumPy's, and any but 0 draws one bit)
    each((i, j, k) => {
      const lo = low.data[i], hi = high.data[j], d = hi - open - lo;
      const safe = Number.isSafeInteger(lo) && Number.isSafeInteger(hi);
      const rng = safe && d >= 0 && d < 2 ** width ? d : wrap(BigInt(hi) - adjust - BigInt(lo));
      if (bits === 1 && rng) out.data[k] = draw(1);
      else out.data[k] = (safe ? lo : wrap(BigInt(lo))) + draw(rng);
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
    const n = pop.shape[0], sh = shape(size, "int64");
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
    const N = int(n);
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
    }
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
    return true;
  });
  fn("shuffle_index", (g: Gen, i: number) => randomInterval(g, i));
  // Generator.choice(replace=False): Floyd's algorithm (or a tail shuffle for
  // large populations), then a shuffle, as numpy/random/_generator.pyx
  // (scalar: the one draw itself, exact, rather than an array of it)
  fn("choice_noreplace", (g: Gen, popSize: any, size: any, shuffle: any, scalar: any) => {
    const N = int(popSize), k = int(size), cutoff = shuffle ? 50 : 20;
    if (N > Number.MAX_SAFE_INTEGER) {
      // (Floyd's algorithm in exact integers: a population this large is never shuffled whole)
      const out = empty([k], toDtype("int64")), last = big(popSize);
      admitWork(64 * k, "choice");
      return orRestore(g, () => {
        const taken = new Set<bigint>(), idx: bigint[] = [];
        for (let j = last - BigInt(k); j < last; j++) {
          const val = lemire64(g, j), v = taken.has(val) ? j : val;
          taken.add(v);
          idx.push(v);
          if ((idx.length & 1023) === 0) O.pollInterrupt();
        }
        for (let i = shuffle ? k - 1 : 0; i >= 1; i--) {
          const j = lemireBounded(g, i);
          [idx[i], idx[j]] = [idx[j], idx[i]];
        }
        if (scalar) return O.normBig(idx[0]);
        for (let i = 0; i < k; i++) out.data[i] = admitWide(idx[i], out.dt);
        return out;
      });
    }
    const lem = (i: number) => lemireBounded(g, i);
    const out = empty([k], toDtype("int64"));
    let idx = out.data;
    // (random_shuffle_int: i from the last element down to first)
    const shuffleInts = (a: any, first: number) => {
      for (let i = a.length - 1; i >= first; i--) {
        const j = lem(i), t = a[i];
        a[i] = a[j];
        a[j] = t;
        if ((i & 0xffff) === 0) O.pollInterrupt();
      }
    };
    if (N > 10000 && k > Math.floor(N / cutoff)) {
      admitArray([N], toDtype("int64"));
      const arr = new Float64Array(N);
      for (let i = 0; i < N; i++) arr[i] = i;
      shuffleInts(arr, Math.max(N - k, 1));
      idx.set(arr.subarray(N - k));
    } else {
      const mask = mask32(Math.floor(1.2 * k));
      admitWork(8 * (mask + 1), "choice");
      const hash = new Float64Array(mask + 1).fill(-1);
      for (let j = N - k; j < N; j++) {
        const val = lem(j);
        let loc = (val & mask) >>> 0;
        while (hash[loc] !== -1 && hash[loc] !== val) loc = ((loc + 1) & mask) >>> 0;
        const taken = hash[loc] === val, v = taken ? j : val;
        if (taken) {
          loc = (j & mask) >>> 0;
          while (hash[loc] !== -1) loc = ((loc + 1) & mask) >>> 0;
        }
        hash[loc] = v;
        idx[j - N + k] = v;
      }
      if (shuffle) shuffleInts(idx, 1);
    }
    return scalar ? idx[0] : out;
  });
  fn("zig_normal", (g: Gen, size: any) => fill(size, "float64", () => zigNormal(g), g, 6));
  fn("zig_exponential", (g: Gen, size: any) => fill(size, "float64", () => zigExponential(g), g, 7));
  fn("inv_exponential", (g: Gen, size: any) => fill(size, "float64", () => -glibcLog1p(-g.nextDouble())));
  fn("zig_normal_f", (g: Gen, size: any) => fill(size, "float32", () => zigNormalF(g)));
  fn("zig_exponential_f", (g: Gen, size: any) => fill(size, "float32", () => zigExponentialF(g)));
  fn("inv_exponential_f", (g: Gen, size: any) => fill(size, "float32", () => fround(-glibcLog1p(-nextFloat(g)))));
  // (four items, as set_state takes: a bare generator has no spare Gaussian, which is a RandomState's)
  fn("get_state", (g: MT19937) => [Array.from(g.key), g.pos, 0, 0]);
  fn("set_state", (g: MT19937, key: any, pos: any) => {
    // (O.fv: an integral float, such as a pos of 3.0, is a FloatBox, which Number makes NaN)
    g.key.set(key.map(num));
    g.pos = num(pos);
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
