// Real confluent hypergeometric functions M(a, b, x) and U(a, b, x),
// DLMF 13.2, 13.3, 13.4, 13.7 and 13.29. The region map and the error
// estimates are described in notes/hyp1f1-design.md.
//
// Every route returns a value with an estimate of its own relative error,
// accounting for the cancellation that took place. An estimate above GOAL
// passes the element on: binary64, then two words, then exact inputs with
// adaptive precision (hyp1f1-big.ts). When that costs too much, an earlier
// value is still used if its estimate is below ACCEPT. Otherwise the result
// is NaN and the caller refuses by name.
import { glibcPow as pow } from "./libm";
import { exp, log, log1p, expm1, hypot, lgamma, sin } from "./fdlibm";
import { bigM, bigTerminating, bigU, dyadic, plus } from "./hyp1f1-big";

const { abs, ceil, floor, max, min, round, sqrt } = Math;
const EPS = 2 ** -53, EPS2 = 2 ** -100;
const GOAL = 1e-13, ACCEPT = 2e-11;

// Second results of a route: its relative error and a binary exponent to
// apply to its value. SLOW is set when an element took a slow route and STEPS
// counts the steps of all loops that can be long, so that the array loop can
// look for an interrupt.
export const status = { slow: false, steps: 0 };
const out = { err: 0, e: 0 };
function result(v: number, err: number, e = 0): number {
  out.err = err >= 0 ? err : Infinity; // (NaN fails too)
  out.e = e;
  return v;
}

const pole = (a: number) => a <= 0 && Number.isInteger(a);
const gammaSign = (a: number) => a < 0 && floor(a) % 2 !== 0 ? -1 : 1;

/** v 2^e, rounding once except for subnormal results. */
function scaleB(v: number, e: number): number {
  while (e > 1000 && v && abs(v) < Infinity) { v *= 2 ** 1000; e -= 1000; }
  while (e < -1000 && v) {
    if (e < -2200) return 0 * v;
    // Bring v near 1 first: only the last product may be subnormal.
    const s = min(floor(Math.log2(abs(v))), 1000);
    if (s > 0) { v *= 2 ** -s; e += s; if (e >= -1000) break; }
    if (e < -1080) return 0 * v;
    return v * 2 ** -500 * 2 ** (e + 500);
  }
  return v * 2 ** e;
}

// Two-word arithmetic. s = a + b and p = a b with the words these lose.
function tail(a: number, b: number, s: number): number {
  const t = s - a;
  return (a - (s - t)) + (b - t);
}
function lost(a: number, b: number, p: number): number {
  const ca = 134217729 * a, cb = 134217729 * b;
  const ah = ca - (ca - a), bh = cb - (cb - b);
  const al = a - ah, bl = b - bh;
  return (((ah * bh - p) + ah * bl) + al * bh) + al * bl;
}
/** The same with n an integer below 2^26: only b needs splitting. */
function lostInt(n: number, b: number, p: number): number {
  const c = 134217729 * b, h = c - (c - b);
  return (n * h - p) + n * (b - h);
}
type Two = [number, number];
function two(a: number, b: number): Two {
  const s = a + b;
  return [s, tail(a, b, s)];
}
function add2(a: Two, b: Two): Two {
  const s = a[0] + b[0], t = tail(a[0], b[0], s) + a[1] + b[1], h = s + t;
  return [h, t - (h - s)];
}
function mul2(a: Two, b: Two): Two {
  const p = a[0] * b[0], t = lost(a[0], b[0], p) + (a[0] * b[1] + a[1] * b[0]), h = p + t;
  return [h, t - (h - p)];
}
function div2(a: Two, b: Two): Two {
  const q = a[0] / b[0], p = q * b[0];
  const t = ((a[0] - p - lost(q, b[0], p)) + a[1] - q * b[1]) / b[0], h = q + t;
  return [h, t - (h - q)];
}
const LN2: Two = [.6931471805599453, 2.3190468138462996e-17];
const ODD = Array.from({ length: 24 }, (_, n) => div2([1, 0], [2 * n + 1, 0]));

/** log x = k log 2 + 2 atanh((f-1)/(f+1)), .7 < f < 1.42. */
function log2w(x: Two): Two {
  let k = round(Math.log2(x[0]));
  const f: Two = k < -1000 ? [x[0] * 2 ** 900 * 2 ** (-k - 900), 0] : [x[0] * 2 ** -k, x[1] * 2 ** -k];
  const s = div2(add2(f, [-1, 0]), add2(f, [1, 0])), q = mul2(s, s);
  let r = ODD[23];
  for (let n = 22; n >= 0; --n) r = add2(mul2(r, q), ODD[n]);
  r = mul2(r, s);
  return add2(mul2(LN2, [k, 0]), [2 * r[0], 2 * r[1]]);
}

// mpmath.taylor(rgamma, 1, 19) at 60 digits, for |u| <= 1/2.
const reciprocal = [
  1, .5772156649015329, -.6558780715202539, -.04200263503409524, .16653861138229148,
  -.04219773455554433, -.009621971527876973, .0072189432466631, -.0011651675918590652,
  -.00021524167411495098, .0001280502823881162, -2.013485478078824e-5, -1.2504934821426706e-6,
  1.133027231981696e-6, -2.056338416977607e-7, 6.116095104481416e-9, 5.002007644469223e-9,
  -1.18127457048702e-9, 1.0434267116911005e-10, 7.782263439905071e-12,
];
/** Gamma(x + low) for |x| <= 32, relative error about (2 + |x|) EPS. */
function gamma(x: number, low = 0): number {
  const n = floor(x + .5), u = x - n + low, u2 = u * u;
  // Even and odd powers in turn: the two sums do not wait for each other.
  let v = reciprocal[18], w = reciprocal[19];
  for (let j = 16; j >= 0; j -= 2) { v = reciprocal[j] + u2 * v; w = reciprocal[j + 1] + u2 * w; }
  v += u * w;
  let p = 1;
  if (n > 0) {
    for (let j = 1; j < n; ++j) p *= (x - j) + low;
    return p / v;
  }
  for (let j = 0; j <= -n; ++j) p *= x + j + low;
  return 1 / (p * v);
}

// A product of gammas, powers and exponentials, as m 2^e exp(log).
const product = { m: 1, e: 0, log: [0, 0] as Two, err: 0 };
function begin(m: number, e: number, err: number) {
  product.m = m; product.e = e; product.log = [0, 0]; product.err = err;
}
function factor(v: number, sign: number) {
  // Keep the running mantissa near one.
  let e = 0;
  if (v && (abs(v) > 1e100 || abs(v) < 1e-100)) { e = floor(Math.log2(abs(v))); v = scaleB(v, -e); }
  product.m = sign > 0 ? product.m * v : product.m / v;
  product.e += sign * e;
  const m = abs(product.m);
  if (m > 1e100 || (m < 1e-100 && m)) { product.m *= m > 1 ? 2 ** -300 : 2 ** 300; product.e += m > 1 ? 300 : -300; }
}
function logFactor(l: Two, sign = 1) {
  product.log = add2(product.log, sign > 0 ? l : [-l[0], -l[1]]);
  product.err += EPS2 * abs(l[0]);
}
/** Gamma(z + low)^sign. 1/Gamma is zero at a pole. */
function gammaFactor(z: number, low: number, sign: number) {
  product.err += EPS * 6;
  if (abs(z) <= 32) {
    product.err += EPS * abs(z);
    if (abs(z) < 1e-100) factor(z + low, -sign);
    else factor(gamma(z, low), sign);
    return;
  }
  if (z < 0) {
    // Past 2^53 the low word has units of its own.
    const n = round(z), t = z - n + low, k = round(t), f = t - k;
    if (!f) { product.m = sign > 0 ? Infinity : 0; return; }
    factor(((n % 2 + k % 2) % 2 ? -1 : 1) * Math.PI / sin(Math.PI * f), sign);
    const w = two(1, -z);
    gammaFactor(w[0], w[1] - low, -sign);
    return;
  }
  // Stirling. Only the correction, below .003, is in one word.
  const w: Two = [z, low], r = 1 / z, q = r * r;
  const l = add2(mul2(add2(w, [-.5, 0]), log2w(w)), [-z, -low]);
  logFactor(add2(l, add2([.9189385332046728, -3.878294158067242e-17],
    [r * (1 / 12 - q * (1 / 360 - q * (1 / 1260 - q * (1 / 1680 - q / 1188)))), 0])), sign);
}
/** x^(p + low), low at most a rounding of p. */
function powerFactor(x: number, p: number, low: number) {
  product.err += EPS * 4;
  if (abs(p) < 100) {
    const l = log(x);
    if (abs(p * l) < 200) { factor(pow(x, p) * (1 + low * l), 1); return; }
  }
  logFactor(mul2([p, low], log2w([x, 0])));
}
/** Finish the product as the result of a route. */
function take(): number {
  let v = product.m;
  const [h, l] = product.log;
  if (h) {
    const k = round(h / LN2[0]);
    // The first word of log 2 is short enough for an exact product.
    v *= exp((h - k * .6931471803691238) - k * 1.9082149292705877e-10 + l);
    product.e += k;
    product.err += 3 * EPS;
  }
  return result(v, product.err, product.e);
}
/** The route's result times exp(x). */
function timesExp(v: number, x: number): number {
  if (!x) return v;
  begin(v, out.e, out.err);
  logFactor([x, 0]);
  return take();
}

/** p q / (n d) for a term ratio, n a small count. The products overflow long
 * before the ratio does for parameters or an argument near the largest double. */
function termRatio(p: number, q: number, n: number, d: number): number {
  const u = p * q, v = n * d;
  if (abs(u) < Infinity && abs(v) < Infinity) return u / v;
  return abs(p) > abs(q) ? p / d * (q / n) : q / d * (p / n);
}

/** Whether the tail of a Taylor series is negligible from term n - 1 on,
 * u = a+n-1 and w = b+n-1 > 0. Later ratios of terms u z / (w n) are below
 * the present one if (1-a) w <= u n, which then stays true. Otherwise
 * |u| / w still tends to one monotonically. The tail is geometric. */
function decided(u: number, w: number, n: number, z: number, size: number, goal: number): boolean {
  if (!(w > 0) || !(size < goal)) return false;
  const q = (u > 0 && (n - u) * w <= u * n ? u : max(w, abs(u))) / w * (z / n);
  return q <= .5 || (q < .99 && size < .01 * goal);
}

/** log |Gamma(z + low)|, one word, right next to a pole too. */
function logGamma(z: number, low: number): number {
  if (z > .5) return lgamma(z);
  const f = z - round(z) + low;
  return log(Math.PI) - log(abs(sin(Math.PI * f))) - lgamma(1 - z);
}

/** log2 of a bound on the terms after the ones near j = -b, relative to the
 * first term. Up to there the terms fall and then rise again at most once,
 * so a sum may stop early if both this and its last term are negligible. */
function hump(a: number, low: number, b: number, x: number): number {
  const ends = low === 0 && pole(a), z = abs(x), m = ends ? -a : ceil(-b);
  const left = 1 - b - m;
  if (!(left > 0)) return Infinity;
  let v = m * log(z) - lgamma(1 - b) + lgamma(left);
  if (!ends) {
    v += logGamma(a + m, low) - logGamma(a, low) - lgamma(m + 1);
    v += z * max(1, abs(a + m) / (m + 1)) - log(b + m || 1);
  }
  return (v + log(m + 2)) / LN2[0];
}

// The Taylor series of M(a+low, b, x). An error of about 3 EPS enters with
// each factor and stays in all later terms, so term j weighs j + 1.
function series(a: number, low: number, b: number, x: number): number {
  if ((abs(x) < 1e-280 || abs(b) < 1e-280 || abs(a) < 1e-200) && (abs(a) * abs(x) < 1e-280 * max(1, abs(b)) || abs(b) < 1e-200)) {
    // The products below would underflow. One term is enough if tiny.
    const t = (a + low) / b * x;
    if (abs(t) < 1e-40 && abs(x) <= 1 && abs(b) > 1e-200) return result(1, EPS);
    return result(NaN, Infinity);
  }
  let s = 1, t = 1, mass = 0, err = 0, e = 0, late = false;
  const z = abs(x);
  for (let j = 0; j < 20000; ++j) {
    if ((j & 1023) === 1023) status.steps += 1024;
    const u = a + j, w = b + j, n = j + 1;
    if (u === 0 && low === 0) { t = 0; break; }
    t *= termRatio(u + low, x, n, w);
    const v = s + t, size = abs(t);
    err += tail(s, t, v);
    s = v;
    mass += n * size;
    // For negative b this must wait for the sign change of b + j: the terms
    // grow again.
    if (size < 1e-17 * abs(s) && decided(u + 1, w + 1, n + 1, z, size, 1e-17 * abs(s))) {
      return result(s + err, EPS * (2 + 3 * mass / abs(s)), e);
    }
    if (size < 1e-20 * abs(s) && b < 0 && !late && abs(u + 1) * z < .5 * abs(w + 1) * (n + 1)) {
      late = true;
      if (!e && hump(a, low, b, x) < Math.log2(abs(s)) - 62) return result(s + err, EPS * (3 + 3 * mass / abs(s)), e);
    }
    if (size < 1e-280) return result(NaN, Infinity);
    if (mass > 1e280) { s *= 2 ** -900; t *= 2 ** -900; err *= 2 ** -900; mass *= 2 ** -900; e += 900; }
  }
  if (t) return result(NaN, Infinity);
  return result(s + err, s + err ? EPS * (2 + 3 * mass / abs(s)) : Infinity, e);
}

// The same series in two words at b + shift, with x M' unless not wanted.
const pair = { y: 0, yl: 0, d: 0, dl: 0, e: 0, err: 0 };
function seriesTwo(a: number, low: number, b: number, shift: number, x: number, goal = 1e-33, slope = true): boolean {
  let y = 1, yl = 0, t = 1, tl = 0, d = 0, dl = 0, mass = 0, e = 0, late = false;
  const z = abs(x);
  if (z < 1e-120 || abs(b) < 1e-120 || (a && abs(a) < 1e-120)) return false;
  if (max(abs(a), 1) * max(z, 1) > 1e280 || abs(b) > 1e280) return false; // (the products would overflow)
  const xc = 134217729 * x, xh = xc - (xc - x), xd = x - xh;
  for (let j = 0; ; ++j) {
    if ((j & 255) === 255) status.steps += 1024; // (a step here takes four times as long)
    const n = j + 1;
    let u = a + j;
    if (u === 0 && low === 0) break;
    const ul = tail(a, j, u) + low, uu = u + ul, ut = tail(u, ul, uu);
    const w = b + (shift + j), wl = tail(b, shift + j, w);
    const p = uu * x, uc = 134217729 * uu, uh = uc - (uc - uu), ud = uu - uh;
    const pl = (((uh * xh - p) + uh * xd) + ud * xh) + ud * xd + ut * x;
    const q = w * n, ql = lostInt(n, w, q) + wl * n;
    // r need not be the rounded quotient: rl holds what it misses. The rest
    // is lost(r, q, rq) and lost(t, r, v), splitting r once.
    const iq = 1 / q, r = p * iq, rq = r * q;
    const rc = 134217729 * r, rh = rc - (rc - r), rd = r - rh;
    const qc = 134217729 * q, qh = qc - (qc - q), qd = q - qh;
    const rl = ((p - rq - ((((rh * qh - rq) + rh * qd) + rd * qh) + rd * qd)) + (pl - r * ql)) * iq;
    const v = t * r, tc = 134217729 * t, th = tc - (tc - t), td = t - th;
    const vl = (((th * rh - v) + th * rd) + td * rh) + td * rd + (t * rl + tl * r);
    t = v + vl; tl = vl - (t - v);
    const s = y + t;
    yl += tail(y, t, s) + tl;
    y = s;
    if (slope) {
      const f = n * t, g = d + f;
      dl += tail(d, f, g) + lostInt(n, t, f) + n * tl;
      d = g;
    }
    const size = abs(t);
    mass += n * size;
    u = uu + 1;
    if (size < goal * abs(y) && (!slope || size * n < goal * abs(d)) && decided(u, w + 1, n + 1, z, size * n, goal * abs(y))) break;
    if (size * n < 1e-36 * abs(y) && b < 0 && !shift && !late && abs(u) * z < .5 * abs(w + 1) * (n + 1)) {
      late = true;
      if (!e && hump(a, low, b, x) < Math.log2(abs(y)) - 115) break;
    }
    if (size < 1e-250 || j > 400000) return false;
    if (mass > 1e250) {
      y *= 2 ** -800; yl *= 2 ** -800; t *= 2 ** -800; tl *= 2 ** -800;
      d *= 2 ** -800; dl *= 2 ** -800; mass *= 2 ** -800; e += 800;
    }
  }
  pair.y = y + yl; pair.yl = yl - (pair.y - y);
  pair.d = d + dl; pair.dl = dl - (pair.d - d);
  pair.e = e;
  pair.err = 16 * EPS2 * mass + goal * abs(y); // absolute, for y
  return true;
}

/** Bound on |c+i| |d+i| / (i+1) from i = j until both factors are positive
 * and the terms of 2F0 start to grow for good. */
function laterRatio(c: number, d: number, j: number): number {
  const end = max(j, -c, -d) + 1;
  return max(1, abs(c + j) / (j + 1)) * max(abs(d + j), d + end);
}

// Large x > 0, DLMF 13.7.1, for M or its reflection. The part left out,
// Gamma(b)/Gamma(b-a) x^-a, enters as an error.
function growing(a: number, low: number, b: number, x: number, e0: number): number {
  // a may be a rounded difference with b, and low as large as b - a or a - b
  // (for |b| from 1e8 or so): the pairs are normalized.
  const c0 = b - a, [c, cl] = two(c0, tail(b, -a, c0) - low), d = 1 - a, dl = tail(1, -a, d) - low;
  let s = 1, t = 1, mass = 0, ok = false;
  for (let j = 0; j < 400; ++j) {
    const r = termRatio((c + j) + cl, (d + j) + dl, j + 1, x);
    if (abs(t) < 3e-17 * abs(s) && laterRatio(c, d, j) < .5 * x) { ok = true; break; }
    if (r > .9 && j > -c && j > -d && j * j > abs(c * d)) break;
    t *= r;
    s += t;
    mass += (j + 1) * abs(t);
  }
  if (!ok) return result(NaN, Infinity);
  // log of x^-a 2F0(a, a-b+1; ; -1/x) in the part left out, from above.
  const rest = abs(c) * log1p((abs(a) + abs(c)) / x) - x;
  const p0 = a - b, [p, pl] = two(p0, tail(a, -b, p0) + low), y = x + e0, base = EPS * (4 + 4 * mass / abs(s));
  if (a > .05 && a <= 30 && abs(b) <= 30 && abs(c) <= 32 && y < 600) {
    const g = gamma(a, low), lx = log(x), left = abs(g / gamma(c, cl)) * exp((b - 2 * a) * lx + rest);
    const v = s * (gamma(b) / g) * (pow(x, p) * (1 + pl * lx)) * (y ? exp(y) : 1);
    if (left < 1e-13 * abs(s) && abs(v) > 1e-290 && abs(v) < 1e290)
      return result(v, base + EPS * (8 + a + 2 * abs(b)) + 2 * left / abs(s));
  }
  const left = logGamma(a, low) - logGamma(c, cl) + (b - 2 * a) * log(x) + rest;
  if (left > -29) return result(NaN, Infinity);
  begin(s, 0, base + exp(left) / abs(s) * 2);
  gammaFactor(b, 0, 1);
  gammaFactor(a, low, -1);
  powerFactor(x, p, pl);
  if (y) logFactor(two(x, e0));
  return take();
}

// The error of a pair (y, d) that a recurrence maps linearly is followed
// as a covariance: each step maps it by the same matrix and adds its own
// rounding. This sees both decay and growth of an old error, which a sum of
// absolute values greatly overestimates in the oscillating regions.
// The variances cancel as well, and then keep only their own rounding: NOISE
// times the sizes of their addends is added, so that none ends below it.
const SIGMA = 3, NOISE = 2 ** -50;
/** Steps of the recurrences for U, up to 0.1 microseconds each. */
const STEPS_MAX = 3e5;

/** From (M, x M') at b + n down to b, by M(b) = M(b+1) + x M'(b+1)/b and
 * Kummer's equation. M/Gamma(b) is recessive as b grows. */
function descend(a: number, low: number, b: number, x: number, n: number): number {
  const top = max(abs(pair.y), abs(pair.d)), s = 2 ** -floor(Math.log2(top));
  let y = pair.y * s, d = pair.d * s, e = 0;
  const seed = max(EPS, pair.err / top);
  let yy = seed * seed, yd = 0, dd = yy;
  const a2 = a * a, twice = 2 * a;
  status.steps += n;
  for (let j = n - 1; j >= 0; --j) {
    const g = 1 / (b + j), h = x * g, q = d * g, p = a * y, r = p + low * y + d;
    const v = y + q, w = r * h;
    const ev = EPS * (2 * abs(q) + abs(v)), ew = EPS * ((2 * abs(p) + abs(r)) * abs(h) + 3 * abs(w));
    const s1 = 2 * g * yd, s2 = g * g * dd, s3 = a2 * yy, s4 = twice * yd;
    const vv = yy + s1 + s2 + ev * ev + NOISE * (yy + abs(s1) + s2);
    const vw = h * (a * yy + (1 + a * g) * yd + g * dd);
    dd = h * h * (s3 + s4 + dd + NOISE * (s3 + abs(s4) + dd)) + ew * ew;
    yy = vv; yd = vw; y = v; d = w;
    if (j & 3) continue;
    const m = abs(y) + abs(d);
    if (m > 1e60 || m < 1e-60) {
      const k = m > 1 ? 2 ** -200 : 2 ** 200;
      y *= k; d *= k; yy *= k * k; yd *= k * k; dd *= k * k;
      e += m > 1 ? 200 : -200;
    }
  }
  sigma.v = SIGMA * sqrt(yy); sigma.e = e;
  return result(y, sigma.v / abs(y) + EPS, e - Math.log2(s) + pair.e);
}
const sigma = { v: 0, e: 0 };

/** The same in two words, after `descend` measured the propagation. */
function descendTwo(a: number, low: number, b: number, x: number, n: number): number {
  const top = max(abs(pair.y), abs(pair.d)), s = 2 ** -floor(Math.log2(top));
  let y = pair.y * s, yl = pair.yl * s, d = pair.d * s, dl = pair.dl * s, e = 0;
  status.steps += 4 * n;
  for (let j = n - 1; j >= 0; --j) {
    const w = b + j, wl = tail(b, j, w);
    let q = d / w, p = q * w;
    const ql = ((d - p - lost(q, w, p)) + dl - q * wl) / w;
    // a y + d, then times x / w
    p = a * y;
    const pl = lost(a, y, p) + (a * yl + low * y);
    const r = p + d, rl = tail(p, d, r) + pl + dl;
    const m = r * x, ml = lost(r, x, m) + rl * x;
    const h = m / w, hw = h * w;
    const hl = ((m - hw - lost(h, w, hw)) + ml - h * wl) / w;
    const v = y + q, vl = tail(y, q, v) + yl + ql;
    y = v + vl; yl = vl - (y - v);
    d = h + hl; dl = hl - (d - h);
    const z = abs(y) + abs(d);
    if (z > 1e60 || z < 1e-60) {
      const k = z > 1 ? 2 ** -200 : 2 ** 200;
      y *= k; yl *= k; d *= k; dl *= k;
      e += z > 1 ? 200 : -200;
    }
  }
  const noise = sigma.v * (2 ** (sigma.e - e) * 2 ** -44 + pair.err / top / EPS);
  return result(y, noise / abs(y) + EPS, e - Math.log2(s) + pair.e);
}

/** M(-n, b, x), b > 0: the Laguerre recurrence, carrying differences. */
function laguerre(n: number, b: number, x: number): number {
  let q = 1, d = 0, e = 0, qq = 0, qd = 0, dd = 0;
  status.steps += n;
  for (let j = 0; j < n; ++j) {
    const g = 1 / (b + j), u = j * d, v = x * q, h = (u - v) * g, w = q + h;
    const eh = EPS * ((abs(u) + abs(v)) * g + 3 * abs(h)), ew = EPS * abs(w);
    const c = g * (j * qd - x * qq);
    const s1 = j * j * dd, s2 = 2 * j * x * qd, s3 = x * x * qq;
    dd = g * g * (s1 - s2 + s3 + NOISE * (s1 + abs(s2) + s3)) + eh * eh;
    qd = c + dd;
    qq += 2 * c + dd + ew * ew + NOISE * (qq + 2 * abs(c) + dd);
    q = w; d = h;
    if (abs(q) > 1e60) { q *= 2 ** -200; d *= 2 ** -200; e += 200; qq *= 2 ** -400; qd *= 2 ** -400; dd *= 2 ** -400; }
  }
  return result(q, SIGMA * sqrt(qq) / abs(q) + EPS, e);
}

// Kummer's equation by Taylor steps in x, two words, for a < 0 < b with
// |a| x large. With b > 0 no other solution grows faster than M as x
// grows. Steps cover a phase of about ten and at most a quarter of x.
function steps(a: number, low: number, b0: number, shift: number, x: number): boolean {
  const b = b0 + shift, bl = tail(b0, shift, b);
  let z = min(x, 60 / -a), zl = 0;
  if (!seriesTwo(a, low, b0, shift, z)) return false;
  let y = pair.y, yl = pair.yl, d = pair.d, dl = pair.dl, e = pair.e, count = 0;
  while (z < x) {
    const c = (b - z) / (2 * z), rate = sqrt(abs(a) / z + c * c);
    let h = min(z / 4, 10 / rate);
    // A short word for h makes z + h exact in two words.
    h = Math.fround(h);
    let next: Two = add2([z, zl], [h, 0]), hh: Two = [h, 0];
    if (next[0] >= x) { hh = two(x, -z); hh[1] -= zl; next = [x, 0]; }
    const eta = div2(hh, [z, zl]), g = mul2(eta, hh), bz = add2(two(b, -z), [bl - zl, 0]);
    // u(n) = coefficient times h^n.
    // (n+2)(n+1) u(n+2) = (a+n) (h^2/z) u(n) - (n+1)(n+b-z) (h/z) u(n+1)
    const [e0, e1] = eta, [g0, g1] = g, [c0, c1] = bz;
    let u = y, ul = yl, [v, vl] = mul2([d, dl], eta);
    let s = u + v, sl = tail(u, v, s) + ul + vl, t = v, tl = vl, n = 0;
    const tiny = 1e-34 * max(abs(u), abs(v));
    for (; n < 400; ++n) {
      const m = n + 1, k = m * (m + 1);
      let f = a + n, fl = tail(a, n, f) + low;
      let p = f * g0, pl = lost(f, g0, p) + (f * g1 + fl * g0);
      f = p * u; fl = lost(p, u, f) + (p * ul + pl * u);
      p = c0 + n; pl = tail(c0, n, p) + c1;
      let q = p * e0, ql = lost(p, e0, q) + (p * e1 + pl * e0);
      p = q * v; pl = lost(q, v, p) + (q * vl + ql * v);
      q = m * p; ql = lost(m, p, q) + m * pl;
      p = f - q; pl = tail(f, -q, p) + (fl - ql);
      f = p / k; q = f * k;
      fl = ((p - q - lost(f, k, q)) + pl) / k;
      u = v; ul = vl;
      v = f + fl; vl = fl - (v - f);
      p = s + v; sl += tail(s, v, p) + vl; s = p;
      q = (n + 2) * v; p = t + q;
      tl += tail(t, q, p) + lost(n + 2, v, q) + (n + 2) * vl; t = p;
      if (n > 8 && abs(u) + abs(v) < tiny) break;
    }
    if (n === 400) return false;
    // t = h y', wanted x y' at the new point.
    y = s + sl; yl = sl - (y - s);
    [d, dl] = mul2(div2([t, tl], hh), next);
    [z, zl] = next;
    const size = abs(y) + abs(d);
    if (size > 1e100 || size < 1e-100) {
      const k = size > 1 ? 2 ** -300 : 2 ** 300;
      y *= k; yl *= k; d *= k; dl *= k;
      e += size > 1 ? 300 : -300;
    }
    if (++count > 10000) return false;
  }
  pair.y = y; pair.yl = yl; pair.d = d; pair.dl = dl; pair.e = e;
  // Each step loses at most exp(10) to cancellation. Next to an integer a
  // the growing part of M is smaller by the distance, an error is not.
  const near = abs(a - round(a) + low);
  pair.err = 1e5 * (count + 10) * EPS2 * (abs(y) + abs(d)) / (near || 1);
  return true;
}

/** exp(e0) M(a+low, b, x) for x > 0, or a terminating series for any x.
 * (original is the parameter before Kummer's reflection) */
function kummer(a: number, low: number, b: number, x: number, e0: number, original: number): number {
  const ends = low === 0 && pole(a), k = -a * x, waves = a < 0 && b > 0 && x > 0;
  let best = NaN, err = Infinity, e = 0, v: number;
  const keep = (v: number) => { if (out.err < err) { best = v; err = out.err; e = out.e; } };
  if (x > 28 && !ends && abs(1 - a) * abs(b - a) < 5 * x) {
    v = growing(a, low, b, x, e0);
    if (out.err <= GOAL) return v;
  }
  if (ends && b > 0 && (k > 3 || a < -100)) {
    if (a >= -1e6) {
      v = timesExp(laguerre(-a, b, x), e0);
      if (out.err <= GOAL) return v;
      keep(v);
    }
  } else if (!waves || k < 5) {
    v = timesExp(series(a, low, b, x), e0);
    if (out.err <= GOAL) return v;
    keep(v);
  }
  if ((!waves || k < 200) && seriesTwo(a, low, b, 0, x, 1e-24, false)) {
    v = timesExp(result(pair.y, pair.err / abs(pair.y) + EPS, pair.e), e0);
    if (out.err <= GOAL) return v;
    keep(v);
  }
  if (!pole(b) && x > 0 && (a < 0 || b < 0)) {
    // Raise b until the two-word series has enough digits left, then come
    // back. A second try starts higher and comes back in two words.
    const least = max(0, ceil(1 - b));
    const start = (f: number, g: number) => a < 0 ? max(least, ceil(max(x + f * sqrt(k), k / g) - b)) : least;
    const longest = max(2000, 2 * least);
    let n = start(1.2, 13);
    if (n > 1000) status.slow = true;
    if (n <= longest && n < 20000 && seriesTwo(a, low, b, n, x, 1e-18)) {
      v = timesExp(descend(a, low, b, x, n), e0);
      if (out.err <= GOAL) return v;
      keep(v);
    }
    n = start(1.5, 11);
    let seeded = false;
    if (n <= longest && n < 20000) seeded = seriesTwo(a, low, b, n, x);
    else if (a < 0 && least < 20000) seeded = steps(a, low, b, n = least, x);
    if (seeded) {
      v = timesExp(descend(a, low, b, x, n), e0);
      if (out.err <= GOAL) return v;
      keep(v);
      v = timesExp(descendTwo(a, low, b, x, n), e0);
      if (out.err <= GOAL) return v;
      keep(v);
    }
  }
  status.slow = true;
  // A terminating series is summed before the reflection: it may be zero.
  const direct = !e0 || pole(original);
  const r = bigM(direct ? dyadic(original) : plus(dyadic(b), dyadic(original), -1), dyadic(b), direct && e0 ? e0 : x,
    b < 0 ? hump(direct ? original : a, direct ? 0 : low, b, x) : Infinity);
  if (r) return timesExp(result(r[0], EPS, r[1]), direct ? 0 : e0);
  if (err > ACCEPT) return result(NaN, Infinity);
  return result(best, err, e);
}

export function hyp1f1(a: number, b: number, x: number): number {
  if (a !== a || b !== b || x !== x) return NaN;
  const ends = pole(a);
  if (pole(b) && !(ends && b <= a)) return Infinity;
  if (a === 0) return 1;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(x)) return edgeM(a, b, x);
  if (x === 0) return 1;
  if (a === b && !pole(b)) return exp(x);
  if (a === 1 && b === 2) {
    if (x < 700) return expm1(x) / x;
    const h = exp(x / 2);
    return h / x * h;
  }
  let v: number;
  if (x > 0 || pole(b)) v = kummer(a, 0, b, x, 0, a);
  else {
    const c = b - a;
    v = kummer(c, tail(b, -a, c), b, -x, x, a);
  }
  return scaleB(v, out.e);
}

/** Limits as one argument goes to infinity; NaN without one, or for two. */
function edgeM(a: number, b: number, x: number): number {
  const wide = [a, b, x].filter(v => abs(v) === Infinity).length;
  if (wide > 1) return NaN;
  // (for b = -inf only a polynomial has a limit: the poles of M lie on the way)
  if (abs(b) === Infinity) return b > 0 || x === 0 || pole(a) ? 1 : NaN;
  if (abs(x) === Infinity) {
    const c = b - a, cl = tail(b, -a, c);
    if (pole(a)) return (x > 0 && a % 2 ? -1 : 1) * leading(a, b) * Infinity;
    if (x > 0) return gammaSign(b) * gammaSign(a) * Infinity;
    if (a > 0 || (pole(c) && !cl)) return 0;
    return gammaSign(b) * gammaSign(cl < 0 && Number.isInteger(c) ? c - .5 : c) * Infinity;
  }
  if (x === 0) return 1;
  // M ~ Gamma(b) exp(x/2) (.)^(1/2-b/2) I or J of order b-1 at 2 sqrt(|a x|)
  if ((a > 0) === (x > 0)) return gammaSign(b) * Infinity;
  return b > .5 ? 0 : NaN;
}
/** Sign of 1/((b)_n), n = -a. */
function leading(a: number, b: number): number {
  const n = min(-a, max(0, ceil(-b)));
  return n % 2 ? -1 : 1;
}

// U by the terminating sum x^a U = 2F0(a, c; ; -1/x), c = a-b+1.
function terminating(a: number, c: number, cl: number, x: number, n: number): number {
  let s = 1, t = 1, mass = 0, err = 0, e = 0;
  for (let j = 0; j < n; ++j) {
    t *= -termRatio(a + j, (c + j) + cl, j + 1, x);
    const v = s + t;
    err += tail(s, t, v);
    s = v;
    mass += (j + 1) * abs(t);
    if (mass > 1e280) { s *= 2 ** -900; t *= 2 ** -900; err *= 2 ** -900; mass *= 2 ** -900; e += 900; }
    if (abs(t) < 1e-280 || mass === Infinity) return result(NaN, Infinity);
  }
  return result(s + err, s + err ? EPS * (2 + 5 * mass / abs(s)) : Infinity, e);
}

/** Large x: the same series. Its remainder is below the first term left
 * out once a + j and c + j are positive (DLMF 13.7.3 and 13.4.4). Before
 * that the terms up to there are bounded by a geometric series. */
function decaying(a: number, c: number, cl: number, x: number): number {
  let s = 1, t = 1, mass = 0;
  for (let j = 0; j < 300; ++j) {
    const r = -termRatio(a + j, (c + j) + cl, j + 1, x), next = t * r;
    if ((abs(next) < 1e-17 * abs(s) && laterRatio(a, c, j) < .5 * x) || (j > -a && j > -c && j * j > abs(a * c) && abs(r) >= 1)) {
      begin(s, 0, EPS * (2 + 4 * mass / abs(s)) + 3 * abs(next / s));
      if (product.err > GOAL) break;
      powerFactor(x, -a, 0);
      return take();
    }
    t = next;
    s += t;
    mass += (j + 1) * abs(t);
  }
  return result(NaN, Infinity);
}

/** Small x: DLMF 13.2.42, b not an integer. */
function connection(a: number, c: number, cl: number, b: number, x: number): number {
  const d = 1 - b, dl = tail(1, -b, d), b2 = 1 + d;
  const m = series(a, 0, b, x), em = out.err, xm = out.e;
  if (!(em < 1e-10)) return result(NaN, Infinity);
  const n = series(c, cl, b2, x), en = out.err + EPS * (1 + abs(b)), xn = out.e;
  if (!(en < 1e-10)) return result(NaN, Infinity);
  if (abs(a) < 30 && abs(b) < 30 && abs(c) < 32 && abs(a) > 1e-90 && x > 1e-9 && !xm && !xn) {
    const u = gamma(d, dl) / gamma(c, cl) * m;
    const power = dl ? pow(x, d) * (1 + dl * log(x)) : pow(x, d);
    const v = gamma(-d, -dl) / gamma(a) * power * n, s = u + v;
    const g = EPS * (16 + abs(a) + 2 * abs(b) + abs(c));
    return result(s, (abs(u) * (em + g) + abs(v) * (en + g)) / abs(s));
  }
  begin(m, xm, em);
  gammaFactor(d, dl, 1); gammaFactor(c, cl, -1);
  const u = take(), eu = out.err, xu = out.e;
  begin(n, xn, en);
  gammaFactor(-d, -dl, 1); gammaFactor(a, 0, -1); powerFactor(x, d, dl);
  const v = take(), ev = out.err, xv = out.e;
  if (!u || !v) return result(NaN, Infinity);
  const e = max(xu + Math.log2(abs(u)), xv + Math.log2(abs(v))), k = round(e);
  const us = scaleB(u, xu - k), vs = scaleB(v, xv - k), s = us + vs;
  return result(s, (abs(us) * eu + abs(vs) * ev) / abs(s) + EPS, k);
}

// (U, -x U') times Gamma(A) x^A for A > 0: DLMF 13.4.4 with the variable
// log(x t), by the trapezoidal rule, whose error decays like
// exp(-2 pi d/h) for an integrand analytic in a strip of half width d. The
// sum over odd points against even points gives the error of the mesh 2h.
// That of h is about its square. C = b - 1 - A.
const state = { t: 0, o: 0, err: 0, errO: 0 };
function integral(A: number, Al: number, C: number, Cl: number, x: number, both = true): boolean {
  const d = (A + C) - x, root = hypot(d, 2 * sqrt(A) * sqrt(x));
  let rho = (d >= 0 ? (d + root) / 2 : 2 * A * (x / (root - d))) / x;
  // For a tiny A begin where the flat part of the integrand ends.
  rho = max(rho, .0005 / (1 + abs(C) + x));
  const z0 = rho * x, l0 = log1p(rho), width = sqrt(A + max(0, A + C + 1));
  if (!(rho > 1e-290 && z0 > 1e-290 && rho < 1e290 && A > 1e-280)) return false;
  let h = min(.18, 1.35 / (4 + width), .68 / width);
  for (let trial = 0; trial < 3; ++trial, h /= 1.5) {
    let total = 0, other = 0, odd = 0, oddO = 0, noise = 0, noiseO = 0, ok = true;
    for (let side = -1; side <= 1 && ok; side += 2) {
      // em = exp(u) - 1 and ex = exp(u) step along, afresh at every eighth.
      const em1 = expm1(side * h), ex1 = exp(side * h);
      let em = 0, ex = 1;
      for (let j = side < 0 ? 0 : 1; ; ++j) {
        if (j > 20000) { ok = false; break; }
        const u = side * h * j;
        if (j & 7) { em += (1 + em) * em1; ex *= ex1; }
        else if (j) { status.steps += 32; em = expm1(u); ex = u < -.5 ? exp(u) : 1 + em; }
        const z = z0 * ex, t = rho * ex, sign = j & 1 ? -1 : 1;
        if (side < 0 && z + (1 + abs(C)) * t < .001) {
          // The rest of the left side: expand exp(-z) (1+t)^C at zero and
          // sum each power over the mesh as a geometric series.
          let p = 0, q = 1;
          const l = A * u + z0 - C * l0, base = exp(l);
          for (let n = 0; n <= 6; ++n) {
            const r = -(A + n) * h, f = base * q;
            total += f / -expm1(r);
            odd += sign * f / (1 + exp(r));
            other += z * f / -expm1(r - h);
            oddO += sign * z * f / (1 + exp(r - h));
            const next = (((C - n) * t - z) * q - z * t * p) / (n + 1);
            p = q; q = next;
          }
          const wide = base * (2 + abs(A * u) + z0 + abs(C) * l0);
          noise += wide / -expm1(-A * h);
          noiseO += z * wide / -expm1(-A * h - h);
          break;
        }
        const arg = rho * em / (1 + rho), near = arg > -.5;
        // (a difference of two logarithms would lose digits for a large rho)
        const delta = near ? log1p(arg) : log((1 + t) / (1 + rho));
        const p1 = A * u, p2 = z0 * em, p3 = C * delta;
        const f = exp(p1 - p2 + p3 + (Al * u + Cl * delta));
        // For a small A the first sum is large, about 1/A, and the second not.
        if (f < 1e-19 * total && (side > 0 ? f * z < 1e-19 * other : f < 1e-19 * A * total)) break;
        if (!(f < 1e290)) { ok = false; break; }
        const g = f * z, w = 2 + abs(p1) + 2 * abs(p2) + 2 * abs(p3) + (near ? 0 : 3 * abs(C));
        total += f; odd += sign * f; other += g; oddO += sign * g;
        noise += f * w; noiseO += g * w;
      }
    }
    if (!ok) return false;
    const mesh = 4 * (odd / total) ** 2, meshO = 4 * (oddO / other) ** 2;
    if (mesh > 5e-15 || (both && meshO > 5e-15 && trial < 2)) continue;
    state.err = EPS * (2 + noise / total) + mesh;
    state.errO = EPS * (2 + noiseO / other) + meshO;
    // exp(A log(rho) - rho x + C log(1 + rho)) / Gamma(A)
    begin(h, 0, 0);
    const l1 = log(rho);
    if (abs(A * l1) + z0 + abs(C * l0) < 12) {
      factor(exp(A * l1 - z0 + C * l0), 1);
      product.err += EPS * (3 + 2 * (abs(A * l1) + z0 + abs(C * l0)));
    } else {
      logFactor(mul2([A, Al], log2w([rho, 0])));
      logFactor([-z0, -lost(rho, x, z0)]);
      logFactor(mul2([C, Cl], log2w(two(1, rho))));
    }
    gammaFactor(A, Al, -1);
    state.t = total; state.o = other;
    return true;
  }
  return false;
}

/** U(p, .) x^(...) by n steps down in the first parameter from p + n, then s
 * steps up in b. q = p - b + 1 at the final b, b = [bh, bl] its value. */
function recur(p: Two, q: Two, bh: number, bl: number, x: number, n: number, s: number): number {
  // Bring the pair near one before squaring anything.
  status.steps += n + s;
  let e = round(Math.log2(abs(state.t) + abs(state.o)));
  let t = scaleB(state.t, -e), o = scaleB(state.o, -e);
  let tt = (state.err * t) ** 2 + (EPS * t) ** 2, ot = 0, oo = (state.errO * o) ** 2 + (EPS * o) ** 2;
  const scale = () => {
    const m = abs(t) + abs(o);
    if (m > 1e60 || m < 1e-60) {
      const k = 2 ** -round(Math.log2(m));
      t *= k; o *= k; tt = tt * k * k; ot = ot * k * k; oo = oo * k * k;
      e -= Math.log2(k);
    }
  };
  for (let i = n - 1; i >= 0; --i) {
    const pi = (p[0] + i) + p[1], r = q[0] + (s + i), c = x + r;
    // What c rounds off has the same sign in many steps, so keep it.
    const cl = tail(x, r, c) + (tail(q[0], s + i, r) + q[1]);
    const xt = x * t, f = c * t, g = xt + o;
    const v = f + (o + cl * t), w = pi * g;
    const ev = EPS * (2 * abs(f) + abs(o) + abs(v)), ew = EPS * (abs(pi) * (abs(xt) + abs(g)) + 2 * abs(w));
    const s1 = c * c * tt, s2 = 2 * c * ot;
    const vv = s1 + s2 + oo + ev * ev + NOISE * (s1 + abs(s2) + oo);
    const vw = pi * (c * x * tt + (c + x) * ot + oo);
    const s3 = x * x * tt, s4 = 2 * x * ot;
    oo = pi * pi * (s3 + s4 + oo + NOISE * (s3 + abs(s4) + oo)) + ew * ew;
    tt = vv; ot = vw; t = v; o = w;
    if (abs(t) + abs(o) > 1e60 || abs(t) + abs(o) < 1e-60) scale();
  }
  for (let j = 0; j < s; ++j) {
    // (dividing afresh: a rounded 1/x would be off the same way each time)
    const y = 1 / x, g = o / x, bj = (bh - s + j) + bl, u = p[0] * t, r = bj * g;
    const v = t + g, w = u + p[1] * t + r;
    const ev = EPS * (abs(g) + abs(v)), ew = EPS * (abs(u) + 3 * abs(r) + abs(w)), by = bj * y;
    const s1 = 2 * y * ot, s2 = y * y * oo, s3 = p[0] * p[0] * tt, s4 = 2 * p[0] * by * ot, s5 = by * by * oo;
    const vv = tt + s1 + s2 + ev * ev + NOISE * (tt + abs(s1) + s2);
    const vw = p[0] * tt + (by + p[0] * y) * ot + by * y * oo;
    oo = s3 + s4 + s5 + ew * ew + NOISE * (s3 + abs(s4) + s5);
    tt = vv; ot = vw; t = v; o = w;
    if (abs(t) + abs(o) > 1e60 || abs(t) + abs(o) < 1e-60) scale();
  }
  sigma.v = SIGMA * sqrt(tt); sigma.e = e;
  // (100 EPS: the most by which an error was seen to pass the rest)
  return result(t, sigma.v / abs(t) + 100 * EPS, e);
}

/** U(-n, ...) from the exact start (1, 0) in two words. `recur` has measured
 * the propagation of its rounding errors. */
function recurTwo(q: Two, x: number, n: number): number {
  let t: Two = [1, 0], o: Two = [0, 0], e = 0;
  status.steps += 8 * n;
  for (let i = n - 1; i >= 0; --i) {
    const g = add2(mul2([x, 0], t), o);
    t = add2(mul2(add2(add2(two(q[0], i), [q[1], 0]), [x, 0]), t), o);
    o = mul2([i - n, 0], g);
    const m = abs(t[0]) + abs(o[0]);
    if (m > 1e60 || m < 1e-60) {
      const k = 2 ** -round(Math.log2(m));
      t = [t[0] * k, t[1] * k]; o = [o[0] * k, o[1] * k];
      e -= Math.log2(k);
    }
  }
  return result(t[0], sigma.v * 2 ** (sigma.e - e) * 2 ** -44 / abs(t[0]) + EPS, e);
}

/** U when a or c = a-b+1 is a nonpositive integer. */
function polynomial(a: number, c: Two, b: number, x: number): number {
  const byC = !c[1] && pole(c[0]) && !(pole(a) && a >= c[0]), n = byC ? -c[0] : -a;
  const d = two(1, -b);
  let best = NaN, err = Infinity, e = 0;
  if (n <= 200) {
    const v = terminating(a, c[0], c[1], x, n);
    begin(v, out.e, out.err);
    powerFactor(x, -a, 0);
    const w = take();
    if (out.err <= GOAL) return w;
    best = w; err = out.err; e = out.e;
  }
  if (n <= STEPS_MAX) {
    const q: Two = byC ? [a, 0] : c;
    state.t = 1; state.o = 0; state.err = state.errO = 0;
    for (const f of [() => recur([-n, 0], q, b, 0, x, n, 0), () => n <= 20000 ? recurTwo(q, x, n) : result(NaN, Infinity)]) {
      const v = f();
      begin(v, out.e, out.err);
      if (byC) powerFactor(x, d[0], d[1]);
      const w = take();
      if (out.err <= GOAL) return w;
      if (out.err < err) { best = w; err = out.err; e = out.e; }
    }
  }
  status.slow = true;
  const A = dyadic(a), C = plus(plus(A, dyadic(b), -1), dyadic(1)), r = bigTerminating(A, C, x);
  if (r) {
    begin(r[0], r[1], EPS);
    powerFactor(x, -a, 0);
    return take();
  }
  return err <= ACCEPT ? result(best, err, e) : result(NaN, Infinity);
}

function tricomi(a: number, b: number, x: number): number {
  // c = a - b + 1 in two words. If the subtraction or the sum cancels, the
  // words left are exact.
  const s = a - b, sl = tail(a, -b, s), r = s + 1, rl = tail(s, 1, r) + sl;
  const c0 = r + rl, c: Two = [c0, tail(r, rl, c0)];
  if (!c[0]) {
    begin(1, 0, EPS);
    powerFactor(x, -a, 0);
    return take();
  }
  if (pole(a) || (!c[1] && pole(c[0]))) return polynomial(a, c, b, x);
  let best = NaN, err = Infinity, e = 0;
  if (x > 25 && abs(a * c[0]) < 4 * x + 40) {
    const v = decaying(a, c[0], c[1], x);
    if (out.err <= GOAL) return v;
  }
  if (b !== round(b) && x <= 1 && x * (1 + abs(a)) < 4 * (1 + abs(b))) {
    const v = connection(a, c[0], c[1], b, x);
    if (out.err <= GOAL) return v;
    best = v; err = out.err; e = out.e;
  }
  // Kummer's reflection x^(1-b) U(c, 2-b, x) exchanges a and c. Take a
  // positive first parameter if there is one, else b >= 1.
  const flip = a <= 0 && (c[0] > 0 || b < 1);
  const p: Two = flip ? c : [a, 0], q: Two = flip ? [a, 0] : c;
  const B: Two = flip ? two(2, -b) : [b, 0], d = two(1, -b);
  const n = p[0] > 0 ? 0 : ceil(-p[0]);
  if (n <= STEPS_MAX) {
    // A large b against x hides the solution that lowering p must follow.
    // Lower p at a small b first and then raise b.
    const up = n && B[0] > 2 && B[0] > x ? floor(B[0] - 1) : 0;
    for (const s of up ? [up, 0] : [0]) {
      if (n + s > STEPS_MAX) continue;
      if (n + s > 50000) status.slow = true;
      const A = add2(two(p[0], n), [p[1], 0]), C = add2(two(-q[0], -(n + s)), [-q[1], 0]);
      if (!(A[0] > 0) || !integral(A[0], A[1], C[0], C[1], x, n + s > 0)) continue;
      const u = recur(p, q, B[0], B[1], x, n, s);
      const ue = out.e, uerr = out.err;
      product.err += uerr;
      factor(u, 1);
      product.e += ue;
      // The integral carries Gamma(A) x^A, which `integral` took out in rho.
      if (flip) powerFactor(x, d[0], d[1]);
      const v = take();
      if (out.err <= GOAL) return v;
      if (out.err < err) { best = v; err = out.err; e = out.e; }
    }
  }
  status.slow = true;
  const w = bigU(a, b, x);
  if (w) return result(w[0], EPS, w[1]);
  return err <= ACCEPT ? result(best, err, e) : result(NaN, Infinity);
}

export function hyperu(a: number, b: number, x: number): number {
  if (a !== a || b !== b || x !== x || x < 0) return NaN;
  if (a === 0) return 1;
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(x)) return edgeU(a, b, x);
  if (x === 0) return atZero(a, b);
  // This moves U by about |b| relative to itself.
  if (abs(b) < 1e-100 && !pole(a)) b = 0;
  if (x <= .3 && x > 1e-9 && abs(a) < 30 && abs(b) < 30 && b !== floor(b)) {
    const s = a - b, r = s + 1, rl = tail(s, 1, r) + tail(a, -b, s), c = r + rl;
    if (a !== floor(a) || a > 0) {
      const v = connection(a, c, tail(r, rl, c), b, x);
      if (out.err <= GOAL) return scaleB(v, out.e);
    }
  }
  if (a < 0 && a > -TINY) return tinyA(a, b, x);
  const v = tricomi(a, b, x);
  return scaleB(v, out.e);
}

/** U(a, b, x) for a tiny a < 0, where a product with a would be subnormal.
 * U - 1 is linear in a there, up to a factor 1 + O(a log) from 1/Gamma(a)
 * and the powers: take it from 2^200 a. */
const TINY = 2 ** -960;
function tinyA(a: number, b: number, x: number): number {
  const v = tricomi(a * 2 ** 200, b, x), err = out.err, w = scaleB(v, out.e - 200), u = 1 + w;
  return err * abs(w) <= ACCEPT * abs(u) ? u : NaN; // (NaN too for a NaN)
}

/** The limit x -> 0+: (-1)^n (b)_n for a = -n, Gamma(1-b)/Gamma(a-b+1)
 * for b < 1, otherwise infinite with the sign of 1/Gamma(a). */
function atZero(a: number, b: number): number {
  const s = a - b, sl = tail(a, -b, s), r = s + 1, u = tail(s, 1, r), rl = u + sl, d = two(1, -b);
  if (!(b < 1) && !pole(a)) return gammaSign(a) * Infinity;
  const c0 = r + rl, cl = tail(r, rl, c0);
  if (b < 1 && c0 <= 0) {
    // c = a - b + 1 may be an integer that is no double; the fractions tell.
    const p = a % 1, q = b % 1, f = p - q;
    if (Number.isInteger(f) && !tail(p, -q, f)) return 0;
    // An integer in two words, but not in three: a < -2^53, b within 1 of 0,
    // and 1/Gamma(c) is infinite with the sign of the third word's side.
    if (Number.isInteger(c0) && Number.isInteger(cl))
      return ((c0 % 2 + cl % 2) % 2 !== 0) !== (tail(u, sl, rl) < 0) ? -Infinity : Infinity;
  }
  begin(1, 0, EPS);
  if (pole(a) && a >= -30) { // (-1)^n (b)_n, each factor rounded once
    for (let j = 0; j < -a; ++j) factor(-(b + j), 1);
    product.err += -2 * a * EPS;
    return scaleB(product.m, product.e);
  }
  const z = b < 1 ? d[0] : b;
  if (z > 1e15 && a * a < 1e-8 * z) {
    // The gammas' logarithms would cancel. DLMF 5.11.13 with two terms; the
    // next is below (a^2/z)^2.
    if (b >= 1 && a % 2) product.m = -1;
    product.m *= 1 - (b < 1 ? a * (a - 1) / 2 + a * d[1] : -a * (a + 1) / 2) / z;
    powerFactor(z, -a, 0);
  } else if (b < 1) {
    gammaFactor(d[0], d[1], 1);
    gammaFactor(c0, cl, -1);
  } else {
    if (a % 2) product.m = -1;
    const t = two(b, -a);
    gammaFactor(t[0], t[1], 1);
    gammaFactor(b, 0, -1);
  }
  const v = take();
  return out.err <= ACCEPT ? scaleB(v, out.e) : NaN;
}

/** Limits as one argument goes to infinity; NaN without one, or for two. */
function edgeU(a: number, b: number, x: number): number {
  if ([a, b, x].filter(v => abs(v) === Infinity).length > 1) return NaN;
  if (x === Infinity) return a > 0 ? 0 : Infinity;
  if (a === Infinity) return x > 0 || b < 1 ? 0 : NaN;
  if (a === -Infinity) return NaN;
  if (b === -Infinity) return a > 0 ? 0 : Infinity;
  if (x === 0) return pole(a) ? (a % 2 ? -1 : 1) * Infinity : gammaSign(a) * Infinity;
  return (pole(a) ? (a % 2 ? -1 : 1) : gammaSign(a)) * Infinity;
}
