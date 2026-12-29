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
import { NDArray, StrArray, ObjArray, admitArray, admitWide, admitWork, copy as cast, empty, loop2, moved, pyScalarOf, rawWords, shapeFor, take1d, toDtype } from "./numpy";
import { glibcLog as crlog, glibcExp, glibcExpf, glibcLog1p, glibcLog1pf, glibcLogf, glibcPow, glibcPowf, LOG_TABLES, EXP_TABLES } from "./libm";
import { KI, WI, FI, KE, WE, FE, ZIGGURAT_NOR_R, ZIGGURAT_NOR_INV_R, ZIGGURAT_EXP_R } from "./ziggurat_data";
import { wasmRandom } from "./kernels";
import { cos, acos } from "./crmath";
import { expm1 } from "./fdlibm";

const { T, raise } = Obj;
const M64 = (1n << 64n) - 1n;

// Generators' 64 bits as two 32-bit halves, where draw64 leaves them (signed, as V8 keeps them unboxed)
let HI = 0, LO = 0;
// the high word of a product of two unsigned 32-bit words, exactly: each partial product is below 2^49
const mulHi = (a: number, b: number): number =>
  Math.floor((a * (b >>> 16) + Math.floor(a * (b & 0xffff) * 2 ** -16)) * 2 ** -16);

// ------------------------------------------------------------------ MT19937

function seedKey(key: Uint32Array, x: number): void {
  for (let i = 0; i < 624; i++) {
    key[i] = x;
    x = (Math.imul(1812433253, x ^ (x >>> 30)) + i + 1) | 0;
  }
}

class MT19937 {
  key = new Uint32Array(624);
  pos = 624;
  seed(s: number) {
    seedKey(this.key, s | 0);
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
  draw64(): void {
    HI = this.next32() | 0;
    LO = this.next32() | 0;
  }
  next64(): bigint {
    this.draw64();
    return joined();
  }
}
const joined = (): bigint => (BigInt(HI >>> 0) << 32n) | BigInt(LO >>> 0);

// ------------------------------------------------------------------ PCG64 and SeedSequence

// (NumPy's pcg64.c: a 128-bit linear congruential generator, its high and low halves folded and rotated.  The state and
// the increment are kept as 32-bit words, least significant first, so that a draw makes no BigInt.)
const M0 = 0x9fccf645, M1 = 0x4385df64, M2 = 0x1fc65da4, M3 = 0x2360ed05;
class PCG64 {
  s0 = 0;
  s1 = 0;
  s2 = 0;
  s3 = 0;
  i0 = 0;
  i1 = 0;
  i2 = 0;
  i3 = 0;
  hasU32 = 0;
  u32 = 0;
  // (the 8 words of its SeedSequence: the state's and the increment's high halves first)
  setSeed(w: number[]) {
    this.i0 = (w[6] << 1) | 1;
    this.i1 = (w[7] << 1) | (w[6] >>> 31);
    this.i2 = (w[4] << 1) | (w[7] >>> 31);
    this.i3 = (w[5] << 1) | (w[4] >>> 31);
    // (0 stepped is the increment)
    const a = (this.i0 >>> 0) + w[2], b = (this.i1 >>> 0) + w[3] + (a > 0xffffffff ? 1 : 0);
    const c = (this.i2 >>> 0) + w[0] + (b > 0xffffffff ? 1 : 0), d = (this.i3 >>> 0) + w[1] + (c > 0xffffffff ? 1 : 0);
    this.setWords([a, b, c, d]);
    this.step();
  }
  setWords(w: ArrayLike<number>) {
    this.s0 = w[0] | 0;
    this.s1 = w[1] | 0;
    this.s2 = w[2] | 0;
    this.s3 = w[3] | 0;
  }
  words(): Uint32Array {
    return Uint32Array.from([this.s0, this.s1, this.s2, this.s3, this.i0, this.i1, this.i2, this.i3]);
  }
  get state(): bigint {
    return big128(this.s0, this.s1, this.s2, this.s3);
  }
  set state(v: bigint) {
    this.setWords(words128(v));
  }
  // (the increment never changes between seedings, so its BigInt is made once)
  private whole: bigint | null = null;
  get inc(): bigint {
    return this.whole ??= big128(this.i0, this.i1, this.i2, this.i3);
  }
  set inc(v: bigint) {
    this.whole = null;
    [this.i0, this.i1, this.i2, this.i3] = words128(v);
  }
  save(): () => void {
    const { s0, s1, s2, s3, hasU32, u32 } = this;
    return () => void Object.assign(this, { s0, s1, s2, s3, hasU32, u32 });
  }
  private step() {
    const a = this.s0 >>> 0, b = this.s1 >>> 0, c = this.s2 >>> 0, d = this.s3;
    const r0 = (Math.imul(a, M0) >>> 0) + (this.i0 >>> 0);
    const r1 = mulHi(a, M0) + (Math.imul(a, M1) >>> 0) + (Math.imul(b, M0) >>> 0) + (this.i1 >>> 0) + (r0 > 0xffffffff ? 1 : 0);
    const r2 = mulHi(a, M1) + mulHi(b, M0) + (Math.imul(a, M2) >>> 0) + (Math.imul(b, M1) >>> 0) + (Math.imul(c, M0) >>> 0)
      + (this.i2 >>> 0) + Math.floor(r1 * 2 ** -32);
    this.s3 = (mulHi(a, M2) + mulHi(b, M1) + mulHi(c, M0) + Math.floor(r2 * 2 ** -32)
      + (Math.imul(a, M3) >>> 0) + (Math.imul(b, M2) >>> 0) + (Math.imul(c, M1) >>> 0) + (Math.imul(d, M0) >>> 0) + (this.i3 >>> 0)) | 0;
    this.s0 = r0 | 0;
    this.s1 = r1 | 0;
    this.s2 = r2 | 0;
  }
  draw64(): void {
    this.step();
    const s3 = this.s3, rot = s3 >>> 26, r = rot & 31;
    let lo = this.s2 ^ this.s0, hi = s3 ^ this.s1;
    if (rot > 31) [lo, hi] = [hi, lo];
    LO = r ? (lo >>> r) | (hi << (32 - r)) : lo;
    HI = r ? (hi >>> r) | (lo << (32 - r)) : hi;
  }
  next64(): bigint {
    this.draw64();
    return joined();
  }
  next32(): number {
    if (this.hasU32) {
      this.hasU32 = 0;
      return this.u32;
    }
    this.draw64();
    this.hasU32 = 1;
    this.u32 = HI >>> 0;
    return LO >>> 0;
  }
  nextDouble(): number {
    this.draw64();
    return ((HI >>> 0) * 2097152 + (LO >>> 11)) * (1.0 / 9007199254740992.0);
  }
}
const words128 = (v: bigint): number[] => [0n, 32n, 64n, 96n].map((i) => Number(BigInt.asIntN(32, v >> i)));
const HALVES = BigUint64Array.of(0n, 0n), QUARTERS = new Uint32Array(HALVES.buffer);
function big128(a: number, b: number, c: number, d: number): bigint {
  QUARTERS[0] = a;
  QUARTERS[1] = b;
  QUARTERS[2] = c;
  QUARTERS[3] = d;
  return (HALVES[1] << 64n) | HALVES[0];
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
  draw64(): void {
    const v = this.next64();
    [HI, LO] = [Number(v >> 32n) | 0, Number(v & 0xffffffffn) | 0];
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
    // (the index is the low 8 bits, then the sign, then the 52 of rabs)
    g.draw64();
    const idx = LO & 0xff, rabs = (HI & 0x1fffffff) * 8388608 + (LO >>> 9);
    let x = rabs * WI[idx];
    if (LO & 0x100) x = -x;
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
    g.draw64();
    const idx = (LO >>> 3) & 0xff, ri = (HI >>> 0) * 2097152 + (LO >>> 11);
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
  return masked53(g, max);
}

// masked rejection in [0, rng], 2^32 <= rng < 2^53
function masked53(g: Gen, rng: number): number {
  const mask = mask32(Math.floor(rng / 4294967296));
  for (;;) {
    g.draw64();
    const v = (HI & mask) * 4294967296 + (LO >>> 0);
    if (v <= rng) return v;
  }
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

// lo + narrowBounded's draws in [0, rng], into out: a fill's words are made as many at a time as its elements surely
// need, by words(n), so that none is made in vain
function narrowFill(bits: number, lemire: boolean, lo: number, rng: number, out: any, words: (n: number) => Float64Array): void {
  const n = out.length, full = (1 << bits) - 1, excl = rng + 1, mask = lemire ? full : mask32(rng), per = 32 / bits;
  if (rng === 0) return void out.fill(lo);
  const threshold = (full - rng) % excl;
  let i = 0;
  while (i < n) {
    const W = words(Math.min(Math.ceil((n - i) / per), 65536));
    for (let w = 0; w < W.length; w++) {
      let word = W[w] | 0;
      for (let c = 0; c < per && i < n; c++, word >>>= bits) {
        const v = word & mask;
        if (!lemire) {
          if (v <= rng) out[i++] = lo + v;
        } else {
          const m = v * excl;
          if ((m & full) >= threshold) out[i++] = lo + (m >>> bits);
        }
      }
    }
    O.pollInterrupt();
  }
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
  return masked53(g, rng);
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
    let x = g.next32(), low = Math.imul(x, excl) >>> 0;
    if (low < excl) {
      const threshold = (0xffffffff - rng) % excl;
      while (low < threshold) {
        x = g.next32();
        low = Math.imul(x, excl) >>> 0;
      }
    }
    return mulHi(x, excl);
  }
  return lemire53(g, rng);
}

// ... for 2^32 <= rng < 2^53: the 128-bit product of 64 random bits and rng + 1, by its 32-bit words
function lemire53(g: Gen, rng: number): number {
  const excl = rng + 1, e1 = Math.floor(excl / 4294967296), e0 = excl >>> 0;
  let threshold = -1;
  for (;;) {
    g.draw64();
    const x0 = LO >>> 0, x1 = HI >>> 0;
    const mid = mulHi(x0, e0) + (Math.imul(x0, e1) >>> 0) + (Math.imul(x1, e0) >>> 0);
    // (the low 64 bits rounded to a double: at least excl, which is at most 2^53, exactly when they are)
    const low = (mid >>> 0) * 4294967296 + (Math.imul(x0, e0) >>> 0);
    if (low < excl) {
      if (threshold < 0) threshold = Number((M64 - BigInt(rng)) % BigInt(excl));
      if (low < threshold) continue;
    }
    return mulHi(x0, e1) + mulHi(x1, e0) + (Math.imul(x1, e1) >>> 0) + Math.floor(mid / 4294967296) + mulHi(x1, e1) * 4294967296;
  }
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
      // (one of them underflowed: x / (x + y) by logarithms)
      const delta = crlog(u) / a - crlog(v) / b;
      return delta > 0 ? glibcExp(-glibcLog1p(glibcExp(-delta))) : glibcExp(delta - glibcLog1p(glibcExp(delta)));
    }
  }
  const x = standardGamma(g, a), y = standardGamma(g, b);
  return x / (x + y);
}

// log k! for k below 126, each the double nearest it; past them Stirling's series, as NumPy's logfactorial.c
const LOG_FACTORIAL = [
  0, 0, 0.6931471805599453, 1.791759469228055, 3.1780538303479458, 4.787491742782046, 6.579251212010101,
  8.525161361065415, 10.60460290274525, 12.801827480081469, 15.104412573075516, 17.502307845873887,
  19.987214495661885, 22.552163853123425, 25.19122118273868, 27.89927138384089, 30.671860106080672,
  33.50507345013689, 36.39544520803305, 39.339884187199495, 42.335616460753485, 45.38013889847691, 48.47118135183523,
  51.60667556776438, 54.78472939811232, 58.00360522298052, 61.261701761002, 64.55753862700634, 67.88974313718154,
  71.25703896716801, 74.65823634883016, 78.0922235533153, 81.55795945611504, 85.05446701758152, 88.58082754219768,
  92.1361756036871, 95.7196945421432, 99.33061245478743, 102.96819861451381, 106.63176026064346, 110.32063971475739,
  114.0342117814617, 117.77188139974507, 121.53308151543864, 125.3172711493569, 129.12393363912722,
  132.95257503561632, 136.80272263732635, 140.67392364823425, 144.5657439463449, 148.47776695177302,
  152.40959258449735, 156.3608363030788, 160.3311282166309, 164.32011226319517, 168.32744544842765,
  172.3527971391628, 176.39584840699735, 180.45629141754378, 184.53382886144948, 188.6281734236716,
  192.7390472878449, 196.86618167289, 201.00931639928152, 205.1681994826412, 209.34258675253685, 213.53224149456327,
  217.73693411395422, 221.95644181913033, 226.1905483237276, 230.43904356577696, 234.70172344281826,
  238.97838956183432, 243.2688490029827, 247.57291409618688, 251.8904022097232, 256.22113555000954,
  260.5649409718632, 264.9216497985528, 269.2910976510198, 273.6731242856937, 278.0675734403661, 282.4742926876304,
  286.893133295427, 291.3239500942703, 295.76660135076065, 300.22094864701415, 304.6868567656687, 309.1641935801469,
  313.65282994987905, 318.1526396202093, 322.66349912672615, 327.1852877037752, 331.7178871969285,
  336.26118197919845, 340.815058870799, 345.37940706226686, 349.95411804077025, 354.5390855194408, 359.1342053695754,
  363.73937555556347, 368.35449607240474, 372.979468885689, 377.61419787391867, 382.25858877306, 386.91254912321756,
  391.5759882173296, 396.24881705179155, 400.93094827891576, 405.6222961611449, 410.32277652693733,
  415.03230672824964, 419.7508055995447, 424.4781934182571, 429.21439186665157, 433.9593239950148,
  438.71291418612117, 443.47508812091894, 448.2457727453846, 453.0248962384961, 457.81238798127816,
  462.6081785268749, 467.4121995716082, 472.2243839269806, 477.04466549258564, 481.87297922988796,
];
function logFactorial(k: number): number {
  return k < 126 ? LOG_FACTORIAL[k] : (k + 0.5) * crlog(k) - k + (0.9189385332046728 + (1 / k) * (1 / 12 - 1 / (360 * k * k)));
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
  const logWeight = (k: number) => logFactorial(k) + logFactorial(few - k) + logFactorial(draws - k) + logFactorial(many - draws + k);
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

// C's cast of a double to int64 as x86 makes it: -2**63 for what doesn't fit
const long = (x: number): number => (Math.abs(x) < 9223372036854775808 ? x : -9223372036854775808);
// (the RandomState's: its small samples one uniform an element, and HRUA with loggam)
function legacyHypergeometric(g: Gen, good: number, bad: number, sample: number): number {
  const few = Math.min(good, bad), many = Math.max(good, bad), total = good + bad;
  if (sample <= 10) {
    if (sample <= 0) return 0;
    let y = few, k = sample;
    while (y > 0) {
      y -= Math.floor(g.nextDouble() + y / (total - sample + k));
      if (--k === 0) break;
    }
    return good > bad ? sample - (few - y) : few - y;
  }
  const m = Math.min(sample, total - sample), d4 = few / total, d5 = 1.0 - d4, d6 = m * d4 + 0.5;
  const d7 = Math.sqrt((((total - m) * sample * d4 * d5) / (total - 1)) + 0.5), d8 = 1.7155277699214135 * d7 + 0.8989161620588988;
  const d9 = Math.floor(((m + 1) * (few + 1)) / (total + 2));
  const weight = (z: number): number => loggam(z + 1) + loggam(few - z + 1) + loggam(m - z + 1) + loggam(many - m + z + 1);
  const d10 = weight(d9), d11 = Math.min(Math.min(m, few) + 1.0, Math.floor(d6 + 16 * d7));
  for (;;) {
    const X = g.nextDouble(), Y = g.nextDouble(), W = d6 + (d8 * (Y - 0.5)) / X;
    if (W < 0 || W >= d11) continue;
    let Z = Math.floor(W);
    const T = d10 - weight(Z);
    if (X * (4.0 - X) - 3.0 <= T || (!(X * (X - T) >= 1) && 2.0 * crlog(X) <= T)) {
      if (good > bad) Z = m - Z;
      return m < sample ? good - Z : Z;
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
      const k = long(Math.floor(((2 * a) / us + b) * U + lam + 0.43));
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

// random_standard_gamma_f, in float arithmetic
function standardGammaF(g: Gen, shape: number): number {
  if (shape === 1) return zigExponentialF(g);
  if (shape === 0) return 0;
  const log = glibcLogf, f = fround;
  if (shape < 1) {
    const rest = f(1 - shape), by = f(1 / shape);
    for (;;) {
      const U = nextFloat(g), V = zigExponentialF(g);
      if (U <= rest) {
        const X = glibcPowf(U, by);
        if (X <= V) return X;
      } else {
        const Y = -log(f(f(1 - U) / shape)), X = glibcPowf(f(rest + f(shape * Y)), by);
        if (X <= f(V + Y)) return X;
      }
    }
  }
  const b = f(shape - f(f(1) / 3)), c = f(1 / f(Math.sqrt(f(9 * b))));
  for (;;) {
    let X: number, V: number;
    do {
      X = zigNormalF(g);
      V = f(1 + f(c * X));
    } while (V <= 0);
    V = f(f(V * V) * V);
    const U = nextFloat(g), XX = f(X * X);
    if (U < f(1 - f(f(f(0.0331) * XX) * XX))) return f(b * V);
    if (log(U) < f(f(f(0.5 * X) * X) + f(b * f(f(1 - V) + log(V))))) return f(b * V);
  }
}

// The other distributions (distributions.c; for a Legacy, legacy-distributions.c's of the same name), each a draw with
// up to three parameters
type Source = Gen | Legacy;
const bits = (s: Source): Gen => (s instanceof Legacy ? s.g : s);
const gauss = (s: Source): number => (s instanceof Legacy ? legacyGauss(s) : zigNormal(s));
const exponential = (s: Source): number => (s instanceof Legacy ? -crlog(1.0 - s.g.nextDouble()) : zigExponential(s));
const chisquare = (s: Source, df: number): number => 2.0 * standardGamma(s, df / 2.0);
function noncentralChisquare(s: Source, df: number, nonc: number): number {
  const legacy = s instanceof Legacy;
  if (!legacy && Number.isNaN(nonc)) return NaN;
  if (nonc === 0) return chisquare(s, df);
  if (1 < df) {
    const chi2 = chisquare(s, df - 1), n = gauss(s) + Math.sqrt(nonc);
    return chi2 + n * n;
  }
  if (nonc > 1.8e19 && !Number.isNaN(df)) {
    // (the count NumPy draws doesn't fit into 64 bits; so far out it is the normal's square, as above 1 degree of freedom)
    const n = gauss(s) + Math.sqrt(nonc);
    return n * n;
  }
  const i = poisson(bits(s), nonc / 2.0), out = chisquare(s, df + 2 * i);
  return Number.isNaN(nonc) ? NaN : out;
}
function wald(s: Source, mean: number, scale: number): number {
  let Y = gauss(s), X: number;
  Y = mean * Y * Y;
  if (s instanceof Legacy) X = mean + (mean / (2 * scale)) * (Y - Math.sqrt(4 * scale * Y + Y * Y));
  else X = mean * (1 - 2 / (1 + Math.sqrt(1 + (4 * scale) / Y)));
  return bits(s).nextDouble() <= mean / (mean + X) ? X : (mean * mean) / X;
}
function vonmises(s: Source, mu: number, kappa: number): number {
  const g = bits(s), { PI } = Math;
  if (Number.isNaN(kappa)) return NaN;
  if (kappa < 1e-8) return PI * (2 * g.nextDouble() - 1);
  let t: number;
  if (kappa < 1e-5) t = 1 / kappa + kappa;
  else if (kappa <= 1e6 || s instanceof Legacy) {
    const r = 1 + Math.sqrt(1 + 4 * kappa * kappa), rho = (r - Math.sqrt(2 * r)) / (2 * kappa);
    t = (1 + rho * rho) / (2 * rho);
  } else {
    // (a wrapped normal)
    let x = mu + Math.sqrt(1 / kappa) * gauss(s);
    if (x < -PI) x += 2 * PI;
    if (x > PI) x -= 2 * PI;
    return x;
  }
  for (let n = 1; ; n++) {
    const Z = cos(PI * g.nextDouble()), W = (1 + t * Z) / (t + Z), Y = kappa * (t - W), V = g.nextDouble();
    if ((n & 0xffff) === 0) O.pollInterrupt();
    if (!(Y * (2 - Y) - V >= 0 || crlog(Y / V) + 1 - Y >= 0)) continue;
    const a = acos(W), x = (g.nextDouble() < 0.5 ? -a : a) + mu;
    const mod = ((Math.abs(x) + PI) % (2 * PI)) - PI;
    return x < 0 ? -mod : mod;
  }
}
function logseries(s: Source, p: number): number {
  const g = bits(s), legacy = s instanceof Legacy, r = legacy ? crlog(1.0 - p) : glibcLog1p(-p);
  for (;;) {
    const V = g.nextDouble();
    if (V >= p) return 1;
    const U = g.nextDouble(), q = legacy ? 1.0 - glibcExp(r * U) : -expm1(r * U);
    if (V <= q * q) {
      const k = long(Math.floor(1 + crlog(V) / crlog(q)));
      if (k < 1 || V === 0) continue;
      return k;
    }
    return V >= q ? 1 : 2;
  }
}
function geometric(s: Source, p: number): number | bigint {
  const g = bits(s);
  if (p >= 0.3333333333333333) {
    const q = 1.0 - p, U = g.nextDouble();
    let X = 1, sum = p, prod = p;
    while (U > sum) {
      prod *= q;
      sum += prod;
      X++;
    }
    return X;
  }
  if (s instanceof Legacy) return long(Math.ceil(glibcLog1p(-g.nextDouble()) / crlog(1 - p)));
  const z = Math.ceil(-zigExponential(g) / glibcLog1p(-p));
  return z >= 9223372036854775808 ? 9223372036854775807n : z;
}
function zipf(s: Source, a: number): number {
  const g = bits(s), legacy = s instanceof Legacy;
  // (the RandomState's never returns there in NumPy: 2**(a - 1) overflows)
  if (a >= 1025) return 1;
  const am1 = a - 1.0, b = glibcPow(2, am1), least = legacy ? 0 : glibcPow(9223372036854775807, -am1);
  for (let n = 1; ; n++) {
    if ((n & 0xffff) === 0) O.pollInterrupt();
    const u = g.nextDouble(), U = legacy ? 1.0 - u : u * least + (1 - u), V = g.nextDouble();
    const X = Math.floor(glibcPow(U, -1.0 / am1));
    if (X > 9223372036854775807 || X < 1) continue;
    const T = glibcPow(1.0 + 1.0 / X, am1);
    if ((V * X * (T - 1.0)) / (b - 1.0) <= T / b) return long(X);
  }
}
// (Johnk's algorithm as the RandomState keeps it, without the Generator's cases of tiny shapes)
function legacyBeta(s: Legacy, a: number, b: number): number {
  if (!(a <= 1 && b <= 1)) {
    const x = standardGamma(s, a), y = standardGamma(s, b);
    return x / (x + y);
  }
  for (;;) {
    const U = s.g.nextDouble(), V = s.g.nextDouble(), X = glibcPow(U, 1.0 / a), Y = glibcPow(V, 1.0 / b);
    if (!(X + Y <= 1.0)) continue;
    if (X + Y > 0) return X / (X + Y);
    const x = crlog(U) / a, y = crlog(V) / b, m = x > y ? x : y;
    return glibcExp(x - m - crlog(glibcExp(x - m) + glibcExp(y - m)));
  }
}
// (a uniform draw that isn't 0)
function positive(s: Source): number {
  for (;;) {
    const U = bits(s).nextDouble();
    if (U > 0) return U;
  }
}
const DISTRIBUTIONS: Record<string, (s: Source, a: number, b: number, c: number) => number | bigint> = {
  beta: (s, a, b) => (s instanceof Legacy ? legacyBeta(s, a, b) : beta(s, a, b)),
  chisquare,
  f: (s, m, n) => {
    const x = chisquare(s, m) * n;
    return x / (chisquare(s, n) * m);
  },
  noncentral_chisquare: noncentralChisquare,
  noncentral_f: (s, m, n, nonc) => {
    const t = noncentralChisquare(s, m, nonc) * n;
    return t / (chisquare(s, n) * m);
  },
  standard_cauchy: (s) => {
    const x = gauss(s);
    return x / gauss(s);
  },
  standard_t: (s, df) => {
    const x = gauss(s);
    return (Math.sqrt(df / 2) * x) / Math.sqrt(standardGamma(s, df / 2));
  },
  vonmises,
  pareto: (s, a) => (s instanceof Legacy ? glibcExp(exponential(s) / a) - 1 : expm1(exponential(s) / a)),
  weibull: (s, a) => (a === 0 ? 0 : glibcPow(exponential(s), 1 / a)),
  power: (s, a) => glibcPow(s instanceof Legacy ? 1 - glibcExp(-exponential(s)) : -expm1(-exponential(s)), 1 / a),
  laplace: (s, loc, scale) => {
    const U = positive(s);
    return U >= 0.5 ? loc - scale * crlog(2.0 - U - U) : loc + scale * crlog(U + U);
  },
  gumbel: (s, loc, scale) => loc - scale * crlog(-crlog(1.0 - positive(s))),
  logistic: (s, loc, scale) => {
    const U = positive(s);
    return loc + scale * crlog(U / (1.0 - U));
  },
  lognormal: (s, mean, sigma) => glibcExp(mean + sigma * gauss(s)),
  rayleigh: (s, scale) => scale * Math.sqrt(s instanceof Legacy ? -2.0 * glibcLog1p(-s.g.nextDouble()) : 2.0 * exponential(s)),
  wald,
  triangular: (s, left, mode, right) => {
    const base = right - left, U = bits(s).nextDouble();
    return U <= (mode - left) / base ? left + Math.sqrt(U * ((mode - left) * base)) : right - Math.sqrt((1.0 - U) * ((right - mode) * base));
  },
  negative_binomial: (s, n, p) => poisson(bits(s), ((1 - p) / p) * standardGamma(s, n)),
  zipf,
  geometric,
  logseries,
};
const WHOLE = new Set(["negative_binomial", "zipf", "geometric", "logseries"]);

// ------------------------------------------------------------------ the module

/** The single draws of a NumPy generator (a Generator or a RandomState, over any bit generator), for
 * src/runtime/algos.ts: random(), integers(0, n) (RandomState: randint, which draws otherwise) and the index of a
 * shuffle's exchange, below n. */
export function draws(gen: any): { uniform(): number; below(n: number): number; exchange(n: number): number } | null {
  const g: Gen = Obj.getattr(gen, "_g", null), legacy = Obj.getattr(gen, "_aug", null) !== null;
  if (!(g instanceof MT19937 || g instanceof PCG64 || g instanceof Philox)) return null;
  return {
    uniform: () => g.nextDouble(),
    below: (n) => (legacy ? maskedBounded(g, n - 1) : lemireBounded(g, n - 1)),
    exchange: (n) => randomInterval(g, n - 1),
  };
}

newBuiltinModule("_nprandom", (m) => {
  const fn = (name: string, f: any) => (m[name] = Obj.builtin(f, name));
  // (a small count, as a number or in a list, is its own shape)
  const dtypes = new Map<string, any>();
  const dtypeOf = (name: string): any => {
    let dt = dtypes.get(name);
    if (dt === undefined) dtypes.set(name, dt = toDtype(name));
    return dt;
  };
  const small = (n: any): boolean => typeof n === "number" && n >= 0 && n < 65536 && Number.isInteger(n);
  const shape = (size: any, dt: string): number[] | null => {
    if (size === null || size === undefined) return null;
    if (small(size)) return [size];
    if (Array.isArray(size) && size.length === 1 && small(size[0])) return [size[0]];
    return shapeFor(size, dtypeOf(dt));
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
    const halves = g.words(), words = new BigUint64Array(halves.buffer);
    const meta = Float64Array.of(g.hasU32 ? 1 : 0, g.u32);
    if (!inChunks(a.data, (out) => wasmRandom("pcg", words, meta, dist, out, lo, rng, RANDOM_TABLES))) return false;
    g.setWords(halves);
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
    const a = empty(sh, dtypeOf(dt));
    if (!(g && dist >= 0 && wasm(g, dist, a, lo, rng, aug))) {
      for (let i = 0; i < a.data.length; i++) {
        a.data[i] = f();
        if ((i & 0xffff) === 0) O.pollInterrupt();
      }
    }
    return a;
  };
  // An array of draws (out, C-contiguous, where it is given) whose parameters are numbers or arrays already broadcast to
  // its shape, the draws made in C order.
  const fillEach = (size: any, dt: string, p: any, q: any, f: (p: number, q: number) => number | bigint, out: NDArray | null = null): any => {
    const sh = shape(size, dt);
    if (sh === null) {
      const v = f(num(p), num(q));
      return dt === "int64" ? O.normBig(BigInt(v)) : O.mkfloat(v as number);
    }
    const a = out ?? empty(sh, dtypeOf(dt)), still = sh.map(() => 0), d = a.data, o = a.offset;
    const read = (x: any): any => x instanceof NDArray ? x : { data: [num(x)], strides: still, offset: 0 };
    const P = read(p), Q = read(q);
    loop2(sh, P.strides, P.offset, Q.strides, Q.offset, (i, j, k) => {
      if ((k & 1023) === 0) O.pollInterrupt();
      const v = f(P.data[i], Q.data[j]);
      d[o + k] = typeof v === "number" ? v : admitWide(v, a.dt);
    });
    return a;
  };
  // the words of an integer seed, least significant first (_int_to_uint32_array)
  const seedWords = (s: bigint): number[] => {
    const out: number[] = [];
    do out.push(Number(s & 0xffffffffn)); while ((s >>= 32n) > 0n);
    return out;
  };
  fn("seed_words", (seed: any) => seedWords(big(seed)));
  fn("seed_pool", (entropy: any[], poolSize: any) => seedPool(entropy.map(int), int(poolSize)));
  fn("seed_state", (pool: any[], n: any) => {
    admitWork(8 * int(n), "generate_state");
    return seedState(pool.map(int), int(n));
  });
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
    g.setSeed(w);
    return g;
  });
  // (PCG64(seed) of a Python int >= 0, its SeedSequence's words made here)
  fn("pcg64_int", (seed: any) => {
    const g = new PCG64();
    g.setSeed(seedState(seedPool(seedWords(big(seed)), 4), 8));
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
    if (!(scale instanceof NDArray || loc instanceof NDArray)) {
      const a = z.data, s = num(scale), l = loc === null ? 0 : num(loc);
      for (let i = 0; i < a.length; i += 65536) {
        const e = Math.min(a.length, i + 65536);
        if (loc === null) for (let k = i; k < e; k++) a[k] = s * a[k];
        else for (let k = i; k < e; k++) a[k] = l + s * a[k];
        if (i) O.pollInterrupt();
      }
      return z;
    }
    const still = z.shape.map(() => 0);
    const read = (x: any): any => x instanceof NDArray ? x : { data: [num(x)], strides: still, offset: 0 };
    const S = read(scale), L = read(loc ?? 0), d = z.data;
    loop2(z.shape, S.strides, S.offset, L.strides, L.offset, loc === null
      ? (i, _j, k) => void (d[k] = S.data[i] * d[k])
      : (i, j, k) => void (d[k] = L.data[j] + S.data[i] * d[k]));
    return z;
  });
  // whether a parameter, a number or a float64 array, is all within a constraint (random.py's rules)
  const RULES: ((v: number) => boolean)[] = [
    (v) => !(v < 0 || Object.is(v, -0)), // (NaN passes, -0 doesn't: C's !signbit || isnan)
    (v) => v >= 0,
    (v) => v <= 9223372036854775807 - Math.sqrt(9223372036854775807) * 10,
    (v) => v >= 0 && v <= 1,
    (v) => Number.isFinite(v),
    (v) => !(v < 0),
    (v) => !(v <= 0),
    (v) => !Number.isNaN(v),
    (v) => v > 0 && v <= 1,
    (v) => v >= 0 && v < 1,
    (v) => v > 1,
  ];
  fn("within", (a: any, rule: number) => {
    const ok = RULES[rule];
    if (!(a instanceof NDArray)) return ok(num(a));
    let all = true;
    loop2(a.shape, a.strides, a.offset, a.strides, a.offset, (i, _j, k) => {
      if ((k & 0xffff) === 0xffff) O.pollInterrupt();
      if (!ok(a.data[i])) all = false;
    });
    return all;
  });
  fn("is_float64", (x: any) => x instanceof NDArray && x.dt === dtypeOf("float64"));
  // n words of 32 bits as bytes, least significant first
  fn("random_bytes", (g: Gen, n: any) => {
    const words = int(n);
    admitArray([words], dtypeOf("uint32"));
    const out = new Uint8Array(4 * words);
    for (let i = 0; i < out.length; i += 4) {
      const w = g.next32();
      out[i] = w;
      out[i + 1] = w >>> 8;
      out[i + 2] = w >>> 16;
      out[i + 3] = w >>> 24;
      if ((i & 0xffff) === 0) O.pollInterrupt();
    }
    return new Obj.PyBytes(out);
  });
  fn("doubles", (g: Gen, size: any) => fill(size, "float64", () => g.nextDouble(), g, 0));
  fn("floats", (g: Gen, size: any) => fill(size, "float32", () => nextFloat(g)));
  fn("legacy_gauss", (a: Legacy, size: any) => fill(size, "float64", () => legacyGauss(a), a.g, 1, 0, 0, a));
  fn("legacy_exponential", (g: Gen, size: any) => fill(size, "float64", () => -crlog(1.0 - g.nextDouble()), g, 2));
  fn("standard_gamma", (g: Gen | Legacy, k: any, size: any, out: any) => fillEach(size, "float64", k, 0, (k) => standardGamma(g, k), out));
  fn("standard_gamma_f", (g: Gen, k: any, size: any, out: any) => fillEach(size, "float32", k, 0, (k) => standardGammaF(g, fround(k)), out));
  // draws of DISTRIBUTIONS[name], its parameters numbers or arrays already broadcast to the draws' shape, in C order
  fn("draw", (s: Source, name: string, size: any, params: any[]) => {
    const f = DISTRIBUTIONS[name], dt = WHOLE.has(name) ? "int64" : "float64", arrays = params.map((x) => x instanceof NDArray);
    if (!arrays.includes(true)) {
      const [a = 0, b = 0, c = 0] = params.map(num);
      return orRestore(bits(s), () => fillEach(size, dt, 0, 0, () => f(s, a, b, c)));
    }
    const sh = shape(size, dt)!, out = empty(sh, dtypeOf(dt)), n = out.size, nd = sh.length;
    const v = [0, 0, 0], at = params.map((x, i) => (arrays[i] ? x.offset : ((v[i] = num(x)), 0))), idx = sh.map(() => 0);
    return orRestore(bits(s), () => {
      for (let k = 0; k < n; k++) {
        if ((k & 1023) === 0) O.pollInterrupt();
        for (let i = 0; i < params.length; i++) if (arrays[i]) v[i] = params[i].data[at[i]];
        const x = f(s, v[0], v[1], v[2]);
        out.data[k] = typeof x === "number" ? x : admitWide(x, out.dt);
        for (let d = nd - 1; d >= 0; d--) {
          const back = ++idx[d] === sh[d];
          if (back) idx[d] = 0;
          for (let i = 0; i < params.length; i++) if (arrays[i]) at[i] += params[i].strides[d] * (back ? 1 - sh[d] : 1);
          if (!back) break;
        }
      }
      return out;
    });
  });
  // rows of random_multinomial's draws into out, zeros at first: the counts n, an integer or an array of out's shape without its
  // last axis, and pvals, whose rows are broadcast to them
  fn("multinomial", (s: Source, out: NDArray, n: any, pvals: NDArray) => {
    const N = n instanceof NDArray ? n : { data: [n], strides: out.shape.slice(1).map(() => 0), offset: 0 };
    const g = bits(s), legacy = s instanceof Legacy, d = out.shape[out.ndim - 1], lead = out.shape.slice(0, -1), step = pvals.strides[pvals.ndim - 1], z = out.data;
    let draws = 0;
    // (what is left is kept exactly, as a bigint while it is past 2^53)
    const exact = (x: number | bigint): number | bigint => (Number.isSafeInteger(Number(x)) ? Number(x) : BigInt(x));
    orRestore(g, () => loop2(lead, N.strides, N.offset, pvals.strides.slice(0, -1), pvals.offset, (i, j, k) => {
      let left = 1.0, dn = exact(N.data[i]);
      const o = k * d;
      for (let c = 0; c < d - 1; c++) {
        if ((draws++ & 1023) === 0) O.pollInterrupt();
        const p = pvals.data[j + c * step], got = binomial(g, binomN(BigInt(dn)), p / left, legacy);
        z[o + c] = typeof got === "number" ? got : admitWide(got, out.dt);
        dn = typeof dn === "number" ? dn - (got as number) : exact(dn - BigInt(got));
        if (dn <= 0) break;
        left -= p;
      }
      if (dn > 0) z[o + d - 1] = typeof dn === "number" ? dn : admitWide(dn, out.dt);
    }));
    return out;
  });
  // rows of the multivariate hypergeometric distribution (random_mvhg_count.c, random_mvhg_marginals.c) into out, zeros at first
  fn("mvhg", (g: Gen, out: NDArray, colors: number[], sample: number, count: boolean) => {
    const z = out.data, m = colors.length, total = colors.reduce((a, b) => a + b, 0), more = sample > Math.floor(total / 2);
    if (!total || !sample || !out.size) return out;
    if (more) sample = total - sample;
    let choices: Float64Array | null = null;
    if (count) {
      admitWork(8 * total, "multivariate_hypergeometric");
      choices = new Float64Array(total);
      let k = 0;
      colors.forEach((c, i) => {
        choices!.fill(i, k, k + c);
        k += c;
      });
    }
    for (let o = 0; o < z.length; o += m) {
      O.pollInterrupt();
      if (choices) {
        for (let j = 0; j < sample; j++) {
          if ((j & 0xffff) === 0xffff) O.pollInterrupt();
          const k = j + randomInterval(g, total - j - 1), t = choices[k];
          choices[k] = choices[j];
          choices[j] = t;
          z[o + t]++;
        }
      } else {
        let left = sample, rest = total;
        for (let j = 0; left > 0 && j + 1 < m; j++) {
          if ((j & 1023) === 1023) O.pollInterrupt();
          rest -= colors[j];
          left -= z[o + j] = hypergeometric(g, colors[j], rest, left);
        }
        if (left > 0) z[o + m - 1] = left;
      }
      if (more) for (let k = 0; k < m; k++) z[o + k] = colors[k] - z[o + k];
    }
    return out;
  });
  // the RandomState's hypergeometric draw (random_hypergeometric_original)
  fn("legacy_hypergeometric", legacyHypergeometric);
  fn("hypergeometric", hypergeometric);
  fn("hypergeometric_array", (g: Gen, out: NDArray, good: NDArray, bad: NDArray, sample: NDArray, legacy = false) => {
    for (let k = 0; k < out.size; k++) {
      let j = k, p = good.offset, q = bad.offset, r = sample.offset;
      for (let d = out.ndim - 1; d >= 0; d--) {
        const i = j % out.shape[d];
        j = Math.floor(j / out.shape[d]);
        p += i * good.strides[d];
        q += i * bad.strides[d];
        r += i * sample.strides[d];
      }
      out.data[k] = (legacy ? legacyHypergeometric : hypergeometric)(g, good.data[p], bad.data[q], sample.data[r]);
      if ((k & 1023) === 0) O.pollInterrupt();
    }
    return out;
  });
  fn("dirichlet", (g: Source, alpha: NDArray, size: any) => {
    const out = empty(shape(size, "float64")!, dtypeOf("float64")), n = alpha.size, data = out.data;
    if (!out.size) return out;
    const at = (i: number): number => alpha.data[alpha.offset + i * alpha.strides[0]];
    let max = 0;
    for (let i = 0; i < n; i++) max = Math.max(max, at(i));
    if (max === 0) return out;
    if (max < 0.1 && !(g instanceof Legacy)) {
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
  // (each dtype's range; the 64-bit ones' as far as a number holds it)
  const LIMITS: Record<string, readonly [number, number]> = {
    bool: [0, 1], int8: [-128, 127], uint8: [0, 255], int16: [-32768, 32767], uint16: [0, 65535],
    int32: [-(2 ** 31), 2 ** 31 - 1], uint32: [0, 2 ** 32 - 1], int64: [-Infinity, Infinity], uint64: [0, Infinity],
  };
  // (one draw is a Python int for typed false, else the dtype's scalar; full: for array bounds, already checked, the
  // shape they are broadcast to, whose first places size's draws take)
  fn("bounded", (g: Gen, low: any, high: any, size: any, lemire: boolean, name: string, endpoint: boolean, typed: boolean, full: number[] | null = null) => {
    const dt = dtypeOf(name), bits = name === "bool" ? 1 : dt.itemsize * 8, open = endpoint ? 0 : 1;
    const draw = bits < 32 ? narrowBounded(g, bits, lemire)
      : (rng: number) => lemire ? lemireBounded(g, rng) : maskedBounded(g, rng);
    if (full === null && typeof low === "number" && typeof high === "number") {
      const rng = high - open - low, [least, most] = LIMITS[name];
      if (rng >= 0 && rng <= Number.MAX_SAFE_INTEGER && low >= least && high - open <= most) {
        if (size === null) return typed ? pyScalarOf(dt, [low + draw(rng)], 0) : low + draw(rng);
        if (bits < 32) {
          const a = empty(shape(size, name)!, dt);
          narrowFill(bits, lemire, low, rng, a.data, (n) => {
            const w = new Float64Array(n);
            if (!wasm(g, 3, { data: w } as NDArray, 0, 0xffffffff)) for (let i = 0; i < n; i++) w[i] = g.next32();
            return w;
          });
          return a;
        }
        const one = () => low + draw(rng), dist = rng > 0xffffffff ? -1 : lemire ? 4 : 3;
        if (bits === 64) return fill(size, name, one, g, dist, low, rng);
        const sh = shape(size, name)!;
        // (32 bits: a big fill is the int64 one's numbers, made by its kernel)
        if (bits === 32 && sh.reduce((a, b) => a * b, 1) >= WASM_MIN) return cast(fill(sh, "int64", one, g, dist, low, rng), dt);
        return fill(sh, name, one, g, dist, low, rng);
      }
    }
    const span = 1n << BigInt(bits), lower = dt.kind === "i" ? -(span >> 1n) : 0n;
    const adjust = BigInt(open);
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
      if (size === null) return typed ? pyScalarOf(dt, [exact(lo, rng)], 0) : O.normBig(exact(lo, rng));
      return orRestore(g, () => fill(size, name, () => admitWide(exact(lo, rng), dt)));
    }

    // The smaller dtypes' array bounds come cast to the next larger type (random.py's _narrow_bounds).
    const out = empty(shape(size, name)!, dt), n = out.data.length, still = full.map(() => 0);
    const strides = (a: any) => typeof a === "object" ? a.strides : still;
    // C's arithmetic, wrapped to the dtype's width, as a NaN bound's cast and a fractional interval that truncates
    // to an empty one need
    const width = dt.itemsize * 8;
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
  // np.arange(n), 0 < n < 2^31
  fn("counting", (n: number) => {
    const a = empty([n], dtypeOf("int64")), d = a.data;
    for (let i = 0; i < n; i++) d[i] = i;
    return a;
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
  // (the key's 624 words as a uint32 array, and pos)
  fn("mt_state", (g: MT19937) => [new NDArray(dtypeOf("uint32"), Uint32Array.from(g.key), [624], [1]), g.pos]);
  fn("set_state", (g: MT19937, key: any, pos: any) => {
    if (key instanceof NDArray) {
      for (let i = 0; i < 624; i++) g.key[i] = key.data[key.offset + i * key.strides[0]];
      g.pos = num(pos);
      return null;
    }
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
export { MT19937, maskedBounded, mask32 };
