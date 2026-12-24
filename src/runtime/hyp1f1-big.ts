// Adaptive-precision fallback for the confluent hypergeometric functions
// (hyp1f1.ts). Parameters are the exact binary64 inputs as BigInt
// dyadics. Every sum carries a bound on its own rounding and truncation
// error, so the precision is raised by the cancellation that was measured,
// not until two runs happen to agree.

import { log as ln } from "./fdlibm";

/** m * 2^-k, exact, k >= 0. */
export interface Dyadic { m: bigint; k: number }
/** m * 2^e, correct to the working precision. */
interface Float { m: bigint; e: number }

/** Work allowed for one element, in units of one term of 64-bit precision
 * (about 0.1 microseconds). Past it the caller gets null. */
export const WORK_MAX = 150000;
let work = 0;

const { abs, ceil, floor, log2, max } = Math;
const shift = (m: bigint, s: number) => s >= 0 ? m << BigInt(s) : m >> BigInt(-s);

/** log2 |n|, good to a few units in the last place. */
function lg(n: bigint): number {
  if (n < 0n) n = -n;
  if (n === 0n) return -Infinity;
  const v = Number(n);
  if (v < 1e300) return log2(v);
  const s = max(0, 4 * n.toString(16).length - 200);
  return log2(Number(n >> BigInt(s))) + s;
}

const word = new DataView(new ArrayBuffer(8));
export function dyadic(v: number): Dyadic {
  if (!v) return { m: 0n, k: 0 };
  word.setFloat64(0, v);
  const hi = word.getUint32(0), ex = (hi >>> 20) & 2047;
  let m = (BigInt(ex ? hi & 0xfffff | 0x100000 : hi & 0xfffff) << 32n) | BigInt(word.getUint32(4));
  let k = 1075 - (ex || 1);
  if (v < 0) m = -m;
  const zeros = BigInt.asUintN(64, m & -m).toString(2).length - 1;
  m >>= BigInt(zeros); k -= zeros;
  return k >= 0 ? { m, k } : { m: m << BigInt(-k), k: 0 };
}
export function plus(a: Dyadic, b: Dyadic, sign = 1): Dyadic {
  const k = max(a.k, b.k), y = b.m << BigInt(k - b.k);
  return { m: (a.m << BigInt(k - a.k)) + (sign < 0 ? -y : y), k };
}
const int = (n: number): Dyadic => ({ m: BigInt(n), k: 0 });
const isInt = (a: Dyadic) => (a.m & ((1n << BigInt(a.k)) - 1n)) === 0n;

/** Sum of t(0) = 1, t(j+1) = t(j) z prod(top + j) / (prod(bottom + j) (j+1))
 * with z = xn / xd, to relative precision 2^-prec. `guess` is the
 * expected log2 of the sum. A denominator parameter makes it an infinite
 * 1F1 series, otherwise a factor of the numerator must reach zero.
 * `late` bounds log2 of the terms after j = -b for b < 0.
 * Exact zeros of terminating sums are recognized. Null: over the work cap. */
export function ratioSum(top: Dyadic[], bottom: Dyadic[], xn: Dyadic, xd: bigint, prec: number, guess: number, late = Infinity): Float | null {
  const tv = top.map(num), bv = bottom.map(num);
  const lz = lg(xn.m) - xn.k - lg(xd), z = 2 ** lz;
  // All ratios of terms from j on are below q: the tail is below q/(1-q)
  // times the last term. Needs b + j > 0, where |a+j| / (b+j) tends to 1
  // monotonically.
  const past = (j: number, v: number, F: number) => {
    if (!bv.length) return false;
    // Before b + j > 0 only when `late` bounds what comes after it.
    if (!(bv[0] + j > 0)) return late < v - 4 && abs(tv[0] + j) * z < .5 * abs(bv[0] + j) * (j + 1);
    const q = max(1, abs(tv[0] + j) / (bv[0] + j)) * z / (j + 1);
    return q <= .5 || (q < .99 && v + F < -11);
  };
  const scan = (F: number): [number, number] => {
    // Largest term and the number of terms, from their logarithms.
    let v = 0, big = 0, j = 0;
    for (; ; ++j) {
      if ((j & 63) === 63 && j * (6 + (big + F) / 64) > WORK_MAX) { work = Infinity; break; }
      let r = 1, d = j + 1;
      for (const t of tv) r *= t + j;
      for (const t of bv) d *= t + j;
      if (!r && top.some(t => t.m === -(BigInt(j) << BigInt(t.k)))) break;
      v += log2(abs(r) || 1e-16) - log2(abs(d) || 1e-16) + lz;
      if (v > big) big = v;
      if (v < -F - 4 && past(j + 1, v, F)) break;
    }
    return [big, j + 1];
  };
  let F = ceil(prec - guess) + 8, extra = 0;
  for (let round = 0; round < 40; ++round) {
    const [big, count] = scan(F);
    if (work > WORK_MAX) return null;
    const P = max(64, ceil(big + F + 2 * log2(count + 2)) + 10 + extra);
    work += count * (6 + P / 64);
    if (work > WORK_MAX) return null;
    const u = top.map(t => t.m), du = top.map(t => 1n << BigInt(t.k));
    const w = bottom.map(t => t.m), dw = bottom.map(t => 1n << BigInt(t.k));
    let sh = -xn.k, least = 0;
    for (const t of top) sh -= t.k;
    for (const t of bottom) sh += t.k;
    let T = 1n << BigInt(P), mb = P, e = -P, S = shift(1n, F), peak = 0, n = 0;
    for (let j = 0; ; ++j) {
      n = j + 1;
      let p = xn.m, q = xd * BigInt(j + 1);
      for (let i = 0; i < u.length; ++i) { p *= u[i]; u[i] += du[i]; }
      if (p === 0n) break;
      for (let i = 0; i < w.length; ++i) { q *= w[i]; w[i] += dw[i]; }
      const lq = lg(q), lr = lg(p) - lq, s = P - floor(mb + lr);
      least += lq;
      T = s >= 0 ? ((T * p) << BigInt(s)) / q : ((T * p) / q) >> BigInt(-s);
      mb += lr + s; e += sh - s;
      const v = mb + e;
      if (v > peak) peak = v;
      S += shift(T, e + F);
      if (v < -F - 4 && past(n, v, F)) break;
      if (n > count + 1000) return null;
    }
    // Each term has relative error below 4 j 2^-P. Truncation, the shifts
    // of the terms and the tail are below one unit 2^-F each.
    const err = max(2 * log2(n + 1) + peak + 2 - P, log2(n + 2) - F) + 1;
    const size = lg(S) - F, got = size - err;
    if (got >= prec) return { m: S, e: -F };
    // A nonzero terminating sum is a multiple of 1/denominator.
    if (!bv.length || p0(top)) if (got <= 0 && err < -least - n * max(0, -sh) - 2) return { m: 0n, e: 0 };
    F += got > 0 ? ceil(prec - got) + 4 : max(prec, F, 64);
    if (round > 2) extra += 32;
  }
  return null;
}
const p0 = (top: Dyadic[]) => top.some(t => t.m <= 0n && isInt(t));
function num(a: Dyadic): number {
  const s = a.m ? max(0, floor(lg(a.m)) - 60) : 0, e = s - a.k;
  return Number(a.m >> BigInt(s)) * 2 ** (e >> 1) * 2 ** (e - (e >> 1));
}

// Floats at about P bits.
function trim(m: bigint, e: number, P: number): Float {
  const s = floor(lg(m)) + 1 - P;
  return s > 0 ? { m: m >> BigInt(s), e: e + s } : { m, e };
}
const mul = (a: Float, b: Float, P: number) => trim(a.m * b.m, a.e + b.e, P);
function div(a: Float, b: Float, P: number): Float {
  const s = max(0, P + 2 + ceil(lg(b.m) - lg(a.m)));
  return trim((a.m << BigInt(s)) / b.m, a.e - b.e - s, P);
}
/** a as an integer multiple of 2^-P. */
const fixed = (a: Float, P: number) => shift(a.m, a.e + P);
const float = (a: Dyadic): Float => ({ m: a.m, e: -a.k });
const size = (a: Float) => lg(a.m) + a.e;

// Constants, fixed point, kept at the largest precision seen.
const cache: Record<string, [number, bigint]> = {};
function constant(name: string, P: number, make: (P: number) => bigint): bigint {
  let c = cache[name];
  if (!c || c[0] < P) c = cache[name] = [P + 64, make(P + 80) >> 16n];
  return c[1] >> BigInt(c[0] - P);
}
function atanInverse(n: bigint, P: number, hyperbolic: boolean): bigint {
  let t = (1n << BigInt(P)) / n, s = t;
  const q = n * n;
  for (let k = 3n; t; k += 2n) {
    t /= hyperbolic ? q : -q;
    s += t / k;
  }
  return s;
}
const LN2 = (P: number) => constant("ln2", P, p => 18n * atanInverse(26n, p, true) - 2n * atanInverse(4801n, p, true) + 8n * atanInverse(8749n, p, true));
const PI = (P: number) => constant("pi", P, p => 16n * atanInverse(5n, p, false) - 4n * atanInverse(239n, p, false));

/** exp(y 2^-P) to about P bits, y fixed point. */
function exp(y: bigint, P: number): Float {
  const est = lg(y) - P, up = max(0, ceil(est)) + 4;
  if (est > 40) throw new RangeError("exponent");
  const halvings = 4 + floor(Math.sqrt(P) / 2), Q = P + up + 2 * halvings + 8;
  y = shift(y, Q - P);
  const ln2 = LN2(Q), k = (2n * y + ln2) / (2n * ln2);
  const r = (y - k * ln2) >> BigInt(halvings), q = BigInt(Q);
  let t = r, s = r;
  for (let j = 2n; t !== 0n && t !== -1n; ++j) { t = ((t * r) >> q) / j; s += t; }
  // s = exp(r) - 1. Doubling it loses nothing for small r.
  for (let j = 0; j < halvings; ++j) s = 2n * s + ((s * s) >> q);
  return trim(s + (1n << q), Number(k) - Q, P);
}

/** log(a), fixed point 2^-P, a > 0. */
function log(a: Float, P: number): bigint {
  const n = floor(lg(a.m)), e = a.e + n;
  const x = shift(a.m, P + 8 - n);
  let y = BigInt(Math.round(ln(Number(shift(a.m, 60 - n)) / 2 ** 60) * 2 ** 52));
  let bits = 52;
  // Halley's step on exp triples the number of correct bits.
  while (bits < P + 8) {
    const next = Math.min(P + 8, 3 * bits - 10);
    y = shift(y, next - bits);
    const E = fixed(exp(y << 4n, next + 4), next), z = shift(x, next - P - 8);
    y += ((z - E) << BigInt(next + 1)) / (z + E);
    bits = next;
  }
  return (y >> 8n) + BigInt(e) * LN2(P + 24) / (1n << 24n);
}

// Bernoulli numbers from the tangent numbers.
let bernoulli: [bigint, bigint][] = [];
function bern(k: number): [bigint, bigint] {
  if (bernoulli.length <= k) {
    const n = max(64, 2 * k), T: bigint[] = [0n, 1n];
    for (let i = 2; i <= n; ++i) T[i] = BigInt(i - 1) * T[i - 1];
    for (let i = 2; i <= n; ++i) for (let j = i; j <= n; ++j) T[j] = BigInt(j - i) * T[j - 1] + BigInt(j - i + 2) * T[j];
    bernoulli = T.map((t, i) => [(i % 2 ? 2n : -2n) * BigInt(i) * t, (1n << BigInt(2 * i)) * ((1n << BigInt(2 * i)) - 1n)]);
  }
  return bernoulli[k];
}

/** 1/Gamma(z) to about P bits. Shift z up, then Stirling's series, whose
 * remainder is below its first omitted term for positive argument. */
function rgamma(z: Dyadic, P: number): Float | null {
  if (z.m <= 0n && isInt(z)) return { m: 0n, e: 0 };
  const floorZ = Number(z.m >> BigInt(z.k)), n = max(0, ceil(.25 * P) + 8 - floorZ);
  work += (n + P / 2) * (6 + P / 64) / 2;
  if (work > WORK_MAX) return null;
  let p: Float = { m: 1n, e: 0 };
  const unit = 1n << BigInt(z.k), Q = P + 12;
  let m = z.m;
  for (let i = 0; i < n; ++i) { p = mul(p, { m, e: -z.k }, Q); m += unit; }
  const w: Float = { m, e: -z.k }, up = ceil(size(w) + log2(size(w) + 2)) + 4, W = Q + up;
  const lw = log(w, W);
  // (w - 1/2) log w - w + log(2 pi)/2 + sum B(2k) / (2k (2k-1) w^(2k-1))
  let s = ((2n * m - unit) * lw >> BigInt(z.k + 1)) - fixed(w, W);
  s += constant("log2pi", W, p => log({ m: PI(p) * 2n, e: -p }, p) / 2n);
  // The powers of 1/w keep their relative precision: the Bernoulli numbers
  // grow faster than the powers decay.
  let r = div({ m: 1n, e: 0 }, w, W);
  const r2 = mul(r, r, W);
  for (let k = 1; ; ++k) {
    const [a, b] = bern(k), t = shift(r.m * a / (b * BigInt(2 * k * (2 * k - 1))), r.e + W);
    s += t;
    if (t === 0n || t === -1n) break;
    if (k > P) return null;
    r = mul(r, r2, W);
  }
  return mul(p, exp(-s, W), P);
}

function add(a: Float, b: Float, P: number): Float {
  if (!a.m) return b;
  if (!b.m) return a;
  const top = max(size(a), size(b)), e = floor(top) - P - 8;
  return { m: shift(a.m, a.e - e) + shift(b.m, b.e - e), e };
}

/** Mantissa in [1/2, 1) and exponent, or null when over the work cap. */
function pack(f: Float | null): [number, number] | null {
  if (!f) return null;
  if (!f.m) return [0, 0];
  const s = floor(lg(f.m)) - 62;
  return [Number(shift(f.m, -s)) * 2 ** -63, f.e + s + 63];
}
function guarded(f: () => Float | null): [number, number] | null {
  work = 0;
  return pack(f());
}

/** M(a, b, x) for exact arguments. */
export function bigM(a: Dyadic, b: Dyadic, x: number, late = Infinity): [number, number] | null {
  return guarded(() => ratioSum([a], [b], dyadic(x), 1n, 58, 0, late));
}

/** The terminating sum x^a U(a, b, x), a or c = a-b+1 a nonpositive integer. */
export function bigTerminating(a: Dyadic, c: Dyadic, x: number): [number, number] | null {
  const d = dyadic(x);
  return guarded(() => ratioSum([a, c], [], { m: -(1n << BigInt(d.k)), k: 0 }, d.m, 58, 0));
}

/** U(a, b, x) from the two solutions at zero, DLMF 13.2.42. Integer b is
 * the mean of two symmetric neighbors, whose difference bounds the error. */
export function bigU(av: number, bv: number, xv: number): [number, number] | null {
  const a = dyadic(av), x = dyadic(xv), b0 = dyadic(bv);
  const one = (b: Dyadic, h: number, want: number): Float | null => {
    const d = plus(int(1), b, -1), c = plus(a, d), e = plus(b, int(1), -1), b2 = plus(d, int(1));
    const lx = Number(xv) * 1.4427;
    let P = 80 + 2 * h + ceil(1.5 * lx);
    for (let round = 0; round < 12; ++round) {
      // Two sums, four gammas, a logarithm and an exponential.
      if (work + (5.5 * Number(xv) + 3 * P + abs(av) + abs(bv)) * (6 + P / 64) > WORK_MAX) return null;
      const g = [c, d, a, e].map(z => rgamma(z, P));
      if (g.some(v => !v)) return null;
      const s = ratioSum([a], [b], x, 1n, P, lx), t = ratioSum([c], [b2], x, 1n, P, lx);
      if (!s || !t) return null;
      const L = P + 24, up = max(0, ceil(lg(d.m) - d.k)) + 12;
      const power = exp((log(float(x), L + up) * d.m) >> BigInt(d.k + up), L);
      const u = div(mul(g[0]!, s, P), g[1]!, P);
      const v = div(mul(mul(g[2]!, power, P), t, P), g[3]!, P);
      const r = add(u, v, P), got = P - 6 - (max(u.m ? size(u) : -Infinity, v.m ? size(v) : -Infinity) - (r.m ? size(r) : -Infinity));
      if (got >= want) return r;
      P += got > 0 ? ceil(want - got) + 8 : P;
    }
    return null;
  };
  return guarded(() => {
    if (!isInt(b0)) return one(b0, 0, 60);
    for (let h = 80; h < 500; h += 70) {
      const hi = one({ m: (b0.m << BigInt(h)) + 1n, k: h }, h, h + 40), lo = one({ m: (b0.m << BigInt(h)) - 1n, k: h }, h, h + 40);
      if (!hi || !lo) return null;
      const s = add(hi, lo, h + 60), d = add(hi, { m: -lo.m, e: lo.e }, h + 60);
      if (s.m && (!d.m || size(d) < size(s) - 60)) return { m: s.m, e: s.e - 1 };
    }
    return null;
  });
}
