// Real scipy.special.hyp2f1, Gauss's F(a, b; c; x). Three tiers, each returning
// a value only with an error estimate: doubles, then pairs of doubles, then
// integers of growing size with a bound (computed in doubles, with a margin). The
// region map, the estimates and the literature are in notes/hyp2f1-design.md.
// DLMF = dlmf.nist.gov.
import { glibcLog, glibcPow } from "./libm";
import { pollInterrupt } from "./ops";

const { abs, max, min, floor, sqrt, round } = Math;
const L = new Float64Array(1); // the low part of the last pair returned
export const hyp2f1Tiers = new Float64Array(5); // values from each tier: closed, double, pair, integer, refused

// x 2^n, for any n
function ldexp(x: number, n: number): number {
  const h = floor(n / 2);
  return x * 2 ** h * 2 ** (n - h);
}

// ---------------------------------------------------------------- pairs (Dekker 1971; Knuth's two-sum)

function norm(h: number, l: number): number {
  const s = h + l;
  L[0] = l - (s - h);
  return s;
}
function perr(p: number, a: number, b: number): number {
  let t = 134217729 * a;
  const ah = t - (t - a), al = a - ah;
  t = 134217729 * b;
  const bh = t - (t - b), bl = b - bh;
  return ah * bh - p + ah * bl + al * bh + al * bl;
}
function add(a: number, al: number, b: number, bl: number): number {
  const s = a + b, v = s - a, e = a - (s - v) + (b - v);
  const t = al + bl, w = t - al, f = al - (t - w) + (bl - w);
  const h = s + (e + t), g = e + t - (h - s);
  return norm(h, g + f);
}
function mul(a: number, al: number, b: number, bl: number): number {
  const p = a * b;
  return norm(p, perr(p, a, b) + (a * bl + al * b));
}
function div(a: number, al: number, b: number, bl: number): number {
  const q = a / b, p = q * b, e = perr(p, q, b) + q * bl;
  const s = a - p, v = s - a, r = a - (s - v) + (-p - v);
  return norm(q, (s + (r + al - e)) / b);
}

const LN2 = 0.6931471805599453, LN2L = 2.3190468138462996e-17;
let xe = 0; // the binary exponent of the last expo() or rgam()
// exp(x) as a pair times 2^xe
function expo(x: number, xl: number): number {
  const k = round(x / LN2);
  let h = mul(k, 0, LN2, LN2L);
  h = add(x, xl, -h, -L[0]);
  const r = h / 64, rl = L[0] / 64;
  let y = r / 7 * (1 + r / 8 * (1 + r / 9 * (1 + r / 10))), yl = 0;
  for (let j = 6; j >= 1; j--) { // r (1 + r/2 (1 + r/3 (...)))
    y = add(1, 0, y, yl);
    y = mul(y, L[0], r, rl);
    y = div(y, L[0], j, 0);
    yl = L[0];
  }
  for (let j = 0; j < 6; j++) { // (1 + y)^2 - 1
    const q = mul(y, yl, y, yl);
    y = add(2 * y, 2 * yl, q, L[0]);
    yl = L[0];
  }
  xe = k;
  return add(1, 0, y, yl);
}
function logp(x: number, xl: number): number {
  if (x > 2 ** 900) {
    const h = logp(x * 2 ** -400, xl * 2 ** -400), l = L[0], k = mul(400, 0, LN2, LN2L);
    return add(h, l, k, L[0]);
  }
  const y = glibcLog(x);
  let d = expo(-y, 0);
  d = mul(d, L[0], x, xl);
  const s = 2 ** xe;
  d = add(d * s, L[0] * s, -1, 0);
  return add(y, 0, d, L[0] - d * d / 2);
}

// 1/Gamma(1 + t) = sum G t^k (DLMF 5.7.1), pairs, from mpmath at 80 digits
const G = [
  1.0, 0.0, 0.5772156649015329, -4.942915152430645e-18, -0.6558780715202539, 2.137185197068536e-17,
  -0.04200263503409524, 1.4920306285650505e-18, 0.16653861138229148, 1.0189144546842026e-17,
  -0.04219773455554433, -3.3579992682480134e-18, -0.009621971527876973, -5.300031368830263e-19,
  0.0072189432466631, -3.6006537063394283e-19, -0.0011651675918590652, 5.659947853880981e-20,
  -0.00021524167411495098, 2.3758686180729364e-21, 0.0001280502823881162, -9.359124499198967e-21,
  -2.013485478078824e-05, 3.0488773972037385e-23, -1.2504934821426706e-06, -2.66214092271898e-23,
  1.133027231981696e-06, -4.622235212104869e-23, -2.056338416977607e-07, -3.0061601618645134e-24,
  6.116095104481416e-09, -2.693458298171306e-25, 5.002007644469223e-09, -1.538123614056751e-26,
  -1.18127457048702e-09, -1.0052356155716208e-25, 1.0434267116911005e-10, -2.9298419956825035e-27,
  7.782263439905071e-12, 4.397255556595848e-28, -3.696805618642206e-12, 2.7050034921703885e-28,
  5.100370287454476e-13, 2.253001461085878e-29, -2.0583260535665066e-14, -1.4747481491954336e-30,
  -5.348122539423018e-15, -1.6208384686356568e-31, 1.2267786282382608e-15, -5.072915146023867e-32,
  -1.1812593016974588e-16, 6.422257838149681e-33, 1.1866922547516004e-18, -4.2037265494226014e-35,
  1.4123806553180319e-18, -7.576946701116294e-35, -2.29874568443537e-19, 1.3335481917069145e-36,
  1.7144063219273374e-20, 5.230715150426935e-38, 1.337351730493693e-22, 2.6434059649079228e-39,
  -2.0542335517666728e-22, 3.6856892424568953e-39, 2.736030048608e-23, -2.8599315416397774e-39,
  -1.7323564459105165e-24, -1.7540883508197598e-40, -2.3606190244992872e-26, -1.260225016995785e-42];
const GAMMA_PAIR = 4000, GAMMA_FAST = 40; // the most factors of the recurrence, per tier

// 1/Gamma(u + ul): the series at the nearest integer n, then the recurrence, whose
// factors f + j are exact near a pole. Doubles:
function rgamma(u: number, ul: number): number {
  const n = round(u), f = u - n + ul;
  if (!(abs(n) <= GAMMA_FAST)) return NaN;
  let y = 0;
  for (let k = 36; k >= 0; k -= 2) y = y * f + G[k];
  let p = 1;
  if (n > 0) {
    for (let j = 1; j < n; j++) p *= f + j;
    return y / p;
  }
  for (let j = n; j <= 0; j++) p *= f + j;
  return y * p;
}
// and pairs, times 2^xe:
const CACHE = 8, memo = new Float64Array(6 * CACHE).fill(NaN);
let slot = 0;
function rgam(u: number, ul: number): number {
  const n = round(u), f = norm(u - n, ul);
  return rgamAt(n, f, L[0]);
}
function rgamAt(n: number, f: number, fl: number): number {
  for (let i = 0; i < 6 * CACHE; i += 6) {
    if (memo[i] === f && memo[i + 1] === fl && memo[i + 2] === n) {
      L[0] = memo[i + 4];
      xe = memo[i + 5];
      return memo[i + 3];
    }
  }
  const y = rgamNew(n, f, fl);
  memo[slot] = f;
  memo[slot + 1] = fl;
  memo[slot + 2] = n;
  memo[slot + 3] = y;
  memo[slot + 4] = L[0];
  memo[slot + 5] = xe;
  slot = (slot + 6) % (6 * CACHE);
  return y;
}
function rgamNew(n: number, f: number, fl: number): number {
  xe = 0;
  if (!(abs(n) <= GAMMA_PAIR)) return NaN;
  // the terms from t^20 on are below 2^-58 of the sum: doubles do
  let y = 0, yl = 0;
  for (let k = 68; k >= 40; k -= 2) y = y * f + G[k];
  for (let k = 38; k >= 0; k -= 2) {
    const q = y * f, e = perr(q, y, f) + (y * fl + yl * f), g = G[k], h = q + g, v = h - q;
    yl = q - (h - v) + (g - v) + (e + G[k + 1]);
    y = h;
  }
  y = norm(y, yl);
  yl = L[0];
  let p = 1, pl = 0, e = 0;
  for (let j = n > 0 ? 1 : n; n > 0 ? j < n : j <= 0; j++) {
    // (the zero's own factor f may be subnormal, or give a product that is)
    if (j === 0 && abs(f) < 2 ** -500) p = mul(p, pl, f * 2 ** 600, fl * 2 ** 600), e -= 600;
    else {
      const q = add(j, 0, f, fl);
      p = mul(p, pl, q, L[0]);
    }
    pl = L[0];
    if (abs(p) > 2 ** 500) p *= 2 ** -500, pl *= 2 ** -500, e += 500;
  }
  y = n > 0 ? div(y, yl, p, pl) : mul(y, yl, p, pl);
  if (y === 0) return 0;
  const m = floor(Math.log2(abs(y)));
  xe = (n > 0 ? -e : e) + m;
  L[0] = ldexp(L[0], -m); // (to 2^1074)
  return ldexp(y, -m);
}

// ---------------------------------------------------------------- the defining series (DLMF 15.2.1)

// From this k on every factor of the term ratio is positive, and none grows
// past its bound in ratioBound.
function settled(a: number, b: number, c: number): number {
  return max(0, -a, -b, -c) + 1;
}
// max |(a + j)(b + j) z / ((c + j)(1 + j))| over j >= k, for k >= settled(a, b, c)
function ratioBound(a: number, b: number, c: number, z: number, k: number): number {
  const hi = max(a, b, 0), lo = max(min(a, b), 0), cp = max(c, 0), cn = max(-c, 0);
  return abs(z) * max(1, (k + hi) / (k + cp)) * max(1, (k + lo) / (k + 1)) / (1 - cn / k);
}

// Terms can shrink and grow again, as c + k or a + k passes 0. A bound on the sum of |t_j| over j > k, for t_k = 1,
// with its weight in j in TW: the terms one by one, each with its own exponent, until ratioBound sums the rest.
// (near, u0): see seriesPair.
let TW = 0;
function tail(a: number, al: number, b: number, bl: number, c: number, cl: number, z: number, k: number, near = -1, u0 = 0): number {
  const k0 = settled(a, b, c);
  let t = 1, e = 0, s = 2 ** -400, w = 2 ** -380;
  for (let i = 0; i < 30000; i++, k++) {
    const p = a + k + al, q = b + k + bl, r = abs(p * q * z / ((k === near ? u0 : c + k + cl) * (k + 1)));
    if (r === 0 && p !== 0 && q !== 0 && z !== 0) break; // (underflow is no end; no input is known to reach this)
    t *= r;
    if (t < 2 ** -500) t *= 2 ** 500, e++;
    else if (e > 0 && t > 1) t *= 2 ** -500, e--;
    if (e === 0) {
      s += t;
      w += (k + 1) * t;
      if (!(s < 2 ** 300)) break;
    } else if (t === 0) return TW = w * 1.001, s * 1.001;
    if (k >= k0 && (k & 7) === 0) {
      const rho = ratioBound(a, b, c, z, k + 1), g = rho / (1 - rho), v = (e === 0 ? t : 2 ** -500) * g;
      if (rho < 1 && v * (k + 2 + 1 / (1 - rho)) < 0.01 * w) {
        TW = w * 1.02;
        return s + v;
      }
    }
  }
  TW = Infinity;
  return Infinity;
}

const TINY = 1e-260; // a term or its factors may have underflowed below this (|c| >= 1e-40): its size is not known
let S = 0, Sl = 0, M = 0, D = 0; // the sum, the sum of |t_k| and the sum of k t_k
// Doubles. b and c may carry a low part (from c - b in Pfaff's transformation).
function series(a: number, al: number, b: number, bl: number, c: number, cl: number, z: number, terms: number): boolean {
  const k0 = settled(a, b, c), az = abs(z), tol = 4e-17 * (1 - az);
  let s = 1, m = 1, d = 0, t = 1, tried = false;
  for (let k = 0; k < terms; k++) {
    const p = a + k + al, q = b + k + bl;
    t *= p * q * z / ((c + k + cl) * (k + 1));
    s += t;
    m += abs(t);
    d += (k + 1) * t;
    if (abs(t) <= tol * abs(s)) {
      if (p !== 0 && q !== 0) { // (else the polynomial ends; a term that underflowed ends nothing)
        // (the ratio can still rise past 1: a factor of it that has just turned positive starts near 0)
        const rho = k < k0 ? 1 : ratioBound(a, b, c, z, k + 1);
        if (!(rho < 1 && abs(t) * rho <= 4e-17 * abs(s) * (1 - rho))) {
          const far = !tried && rho >= 1 && max(abs(t), TINY) * tail(a, al, b, bl, c, cl, z, k + 1) <= 4e-17 * abs(s);
          tried = rho >= 1;
          if (!far && abs(t) < TINY) return false;
          if (!far) continue;
        }
      }
      S = s;
      M = m;
      D = d;
      return m < Infinity;
    }
  }
  return false;
}
// Pairs. TAIL gets the error of the terms summed in doubles, once they fall below
// rough times the sum (0 for none), and of those left out. D is the sum of the |t_k| times the roundings in
// them. The factor c + k at k = near is given, (u0, u0l).
let TAIL = 0;
function seriesPair(a: number, al: number, b: number, bl: number, c: number, cl: number, z: number, zl: number, terms: number, rough: number, near = -1, u0 = 0, u0l = 0): boolean {
  const k0 = settled(a, b, c), aa = al === 0 ? 0 : abs(a) / 16, bb = bl === 0 ? 0 : abs(b) / 16, cc = cl === 0 ? 0 : abs(c) / 16;
  let s = 1, sl = 0, m = 1, d = 0, t = 1, tl = 0, k = 0, er = 0, tried = false;
  TAIL = 0;
  for (; k < terms; k++) {
    // every sum with k is an exact pair; al, bl, cl are below its rounding
    let y = a + k, v = y - a;
    const p = y, pe = a - (y - v) + (k - v) + al;
    y = b + k, v = y - b;
    const q = y, qe = b - (y - v) + (k - v) + bl;
    y = c + k, v = y - c;
    let u = y, ue = c - (y - v) + (k - v) + cl;
    er += 1 + aa / abs(p) + bb / abs(q); // (a rounded a, b or c loses more in a small factor)
    if (k === near) u = u0, ue = u0l;
    else er += cc / abs(u);
    if (p + pe === 0 || q + qe === 0) {
      t = 0;
      break;
    }
    const n = p * q, ne = perr(n, p, q) + (p * qe + q * pe), nz = n * z, nze = perr(nz, n, z) + (ne * z + n * zl);
    const g = u * (k + 1), ge = perr(g, u, k + 1) + ue * (k + 1);
    const f = t * nz, fe = perr(f, t, nz) + (tl * nz + t * nze);
    const h = f / g, hg = h * g, hl = (f - hg - perr(hg, h, g) + fe - h * ge) / g;
    t = h + hl;
    tl = hl - (t - h);
    y = s + t, v = y - s;
    sl += s - (y - v) + (t - v) + tl;
    s = y;
    m += abs(t);
    d += er * abs(t);
    if (!(m < 2 ** 900)) return false;
    if (k < k0) {
      if (!tried && abs(t) <= 1e-32 * m) {
        tried = true;
        const far = max(abs(t), TINY) * tail(a, al, b, bl, c, cl, z, k + 1, near, u0);
        if (far <= 2 ** -70 * abs(s)) {
          TAIL = far;
          t = 0;
          break;
        }
      }
      if (abs(t) < 2 ** -600) return false; // (the products below would lose their low parts)
    }
    if (k >= k0 && abs(t) <= max(1e-32 * m, rough * abs(s))) {
      k++;
      break;
    }
  }
  if (t !== 0) {
    const end = 2 ** -66 * max(rough * abs(s), 2 ** -40 * m);
    let y = 0, r = 0, g = 0;
    for (; k < terms; k++) {
      t *= (a + k) * (b + k) * z / ((c + k) * (k + 1));
      y += t;
      g += (k + 1) * abs(t);
      if (abs(t) > end) continue;
      r = ratioBound(a, b, c, z, k + 1);
      if (r >= 1 && abs(t) < 2 ** -800) return false;
      if (abs(t) * r <= end * (1 - r)) break;
    }
    if (k >= terms) return false;
    TAIL = g * 2 ** -51 + abs(t) * r / (1 - r);
    const x = s + y, v = x - s;
    sl += s - (x - v) + (y - v);
    s = x;
  }
  S = norm(s, sl);
  Sl = L[0];
  M = m;
  D = d;
  return true;
}

// ---------------------------------------------------------------- the value and its error estimate

let V = 0, Vl = 0, Ve = 0, E = 0; // the value (V + Vl) 2^Ve and its relative error's estimate
const PAIR = 2 ** -100, SURE = 2 ** -56; // a pair operation's error, with room; the error a value from pairs may have

// (1 - x)^p times the pair (S, Sl), with 1 - x = (o, ol)
function powerTimes(o: number, ol: number, p: number, pl: number, s: number, sl: number): void {
  let h = logp(o, ol);
  h = mul(h, L[0], p, pl);
  E += (2 + abs(h)) * PAIR;
  // expo loses its remainder from about 1e17 on. The value is 0 or infinite long before that: the exponent of the
  // other factor, a sum of at most TERMS terms, stays far below 1e15.
  if (abs(h) > 1e15) h = h > 0 ? 1e15 : -1e15, L[0] = 0;
  h = expo(h, L[0]);
  V = mul(h, L[0], s, sl);
  Vl = L[0];
  Ve = xe;
}

// Sum of the two scaled pairs p 2^pe and q 2^qe
let P1 = 0, P1l = 0, P1e = 0, P2 = 0, P2l = 0, P2e = 0;

// Near z = 1 with w = 1 - z: DLMF 15.8.4 divided out by the gammas,
//   F = C1 F(a, b; 1 - s; w) + C2 w^s F(c-a, c-b; 1 + s; w),  s = c - a - b,
// for s off the integers. E gets the estimate.
// s = n + (d, dl), n an integer: the gammas and the factors of the series that are d alone must
// not lose digits to n, for the two terms cancel to d of their size.
function reflectPair(a: number, al: number, b: number, bl: number, c: number, n: number, d: number, dl: number, w: number, wl: number, lw: number, lwl: number): boolean {
  const ca = add(c, 0, -a, -al), cal = L[0], cb = add(c, 0, -b, -bl), cbl = L[0];
  const s = add(n, 0, d, dl), sl = L[0];
  const t1 = add(1 - n, 0, -d, -dl), t1l = L[0], t2 = add(1 + n, 0, d, dl), t2l = L[0];
  const gc = rgam(c, 0), gcl = L[0], gce = xe;
  const coef = (p: number, pl: number, q: number, ql: number, sign: number): number => {
    let y = rgam(p, pl), yl = L[0], e = xe;
    const g = rgam(q, ql);
    y = mul(y, yl, g, L[0]);
    yl = L[0];
    e += xe;
    const h = rgamAt(sign * n, sign * d, sign * dl);
    y = div(y, yl, h, L[0]);
    y = div(y, L[0], gc, gcl);
    xe = e - xe - gce;
    return y;
  };
  let y = coef(ca, cal, cb, cbl, 1), yl = L[0], e1 = 0, e2 = 0;
  P1e = xe;
  if (y !== 0) {
    if (!seriesPair(a, al, b, bl, t1, t1l, w, wl, 2000, ROUGH, n - 1, -d, -dl)) return false;
    P1 = mul(y, yl, S, Sl);
    P1l = L[0];
    e1 = abs(y) * (M + D + TAIL / PAIR);
  } else P1 = P1l = 0;
  y = coef(a, al, b, bl, -1);
  yl = L[0];
  P2e = xe;
  if (y !== 0) {
    if (!seriesPair(ca, cal, cb, cbl, t2, t2l, w, wl, 2000, ROUGH, -n - 1, d, dl)) return false;
    y = mul(y, yl, S, Sl);
    yl = L[0];
    let h = mul(lw, lwl, s, sl);
    const grow = 1 + abs(h) / 8;
    h = expo(h, L[0]);
    P2 = mul(y, yl, h, L[0]);
    P2l = L[0];
    P2e += xe;
    e2 = abs(P2 / S) * ((M + D) * grow + TAIL / PAIR);
  } else P2 = P2l = 0;
  Ve = P1 === 0 ? P2e : P2 === 0 ? P1e : max(P1e, P2e);
  const f1 = 2 ** max(P1e - Ve, -1000), f2 = 2 ** max(P2e - Ve, -1000);
  V = add(P1 * f1, P1l * f1, P2 * f2, P2l * f2);
  Vl = L[0];
  // the recurrences' factors, and those of 1/Gamma next to its zeros that a rounded argument spoils
  const lost = (u: number, ul: number): number => ul !== 0 && u < 1 ? abs(u) / (32 * abs(u - round(u) + ul)) : 0;
  const g = 10 + (abs(a) + abs(b) + abs(c)) / 4 + lost(a, al) + lost(b, bl) + lost(ca, cal) + lost(cb, cbl);
  E = (e1 * f1 + e2 * f2) * g * PAIR / abs(V);
  return E < Infinity && abs(V) < Infinity;
}

// The same for any s: next to an integer the two terms cancel, 1/(s - n) times
// their size. F is entire in a, so interpolate it by a cubic over a, a + h t with
// s - t h at -3, -1, 1, 3 steps h from the integer.
let ROUGH = 0;
// s is s1 + s2 + s3, exactly.
function nearOne(a: number, al: number, b: number, bl: number, c: number, s1: number, s2: number, s3: number, w: number, wl: number, lw: number, lwl: number): boolean {
  if (abs(a) < 1e-60 || abs(b) < 1e-60) return false; // (1/Gamma there is subnormal in a product)
  for (ROUGH = 2 ** -46; ; ROUGH = 0) { // with the series' tails in doubles, then without
    const ok = nearOnce(a, al, b, bl, c, s1, s2, s3, w, wl, lw, lwl) && E < SURE;
    if (ok || ROUGH === 0) return ok;
  }
}
const Y = new Float64Array(4), Yl = new Float64Array(4);
function nearOnce(a: number, al: number, b: number, bl: number, c: number, s1: number, s2: number, s3: number, w: number, wl: number, lw: number, lwl: number): boolean {
  const n = round(s1 + s2 + s3);
  // d = s1 + s2 + s3 - n, whose large parts cancel exactly
  const x1 = add(s1, 0, s2, 0), e1 = L[0], x2 = add(x1, 0, s3, 0), e2 = L[0], x3 = add(x2, 0, -n, 0), e3 = L[0];
  let d = add(e1, 0, e2, 0);
  d = add(d, L[0], e3, 0);
  d = add(d, L[0], x3, 0);
  const dl = L[0];
  const h = 2 ** -(17 + Math.ceil(Math.log2(max(8, abs(lw), abs(a) / 8, abs(b) / 8, abs(c) / 8))));
  if (abs(d) >= h) return reflectPair(a, al, b, bl, c, n, d, dl, w, wl, lw, lwl);
  let v = 0, vl = 0, ve = 0, err = 0;
  for (let i = 0; i < 4; i++) {
    const t = 2 * i - 3;
    // a' = a + (d - t h), which puts s' = n + t h
    let u = add(d, dl, -t * h, 0);
    u = add(a, al, u, L[0]);
    if (!reflectPair(u, L[0], b, bl, c, n, t * h, 0, w, wl, lw, lwl)) return false;
    const y = V, yl = Vl, e = E;
    if (i === 0) ve = Ve;
    // Lagrange's weight at d / h on -3, -1, 1, 3
    let q = 1, ql = 0;
    for (let j = 0; j < 4; j++) {
      if (j === i) continue;
      const tj = 2 * j - 3, f = add(d / h, dl / h, -tj, 0);
      q = mul(q, ql, f, L[0]);
      q = div(q, L[0], t - tj, 0);
      ql = L[0];
    }
    q = mul(q, ql, y, yl);
    const f = 2 ** (Ve - ve);
    v = add(v, vl, q * f, L[0] * f);
    vl = L[0];
    err = max(err, abs(y * f) * e);
    Y[i] = y * f;
    Yl[i] = yl * f;
  }
  V = v;
  Vl = vl;
  Ve = ve;
  // The interpolation's error, from the differences of the nodes' values: the fourth, which it leaves out, is about
  // the third times the rate at which they fall. (d stays within a node of the middle: 9/24 h^4 F'''' is 1/43 of it.)
  const size: number[] = [];
  for (let k = 3; k > 0; k--) {
    let m = 0;
    for (let i = 0; i < k; i++) {
      Y[i] = add(Y[i + 1], Yl[i + 1], -Y[i], -Yl[i]);
      Yl[i] = L[0];
      m = max(m, abs(Y[i]));
    }
    size.push(m);
  }
  const [d1, d2, d3] = size, noise = 8 * err;
  const fall = min(1, max(2 ** -16, d2 > noise ? d2 / d1 : 0, d3 > noise ? d3 / d2 : 0));
  E = (noise + max(d3, d2 * fall, d1 * fall * fall) * fall) / abs(v);
  return E < Infinity;
}

// ---------------------------------------------------------------- integers

let work = 0; // terms summed for this element, each times its length in 256 bits
const WORK = 200000, TERMS = 20000, BITS = 6000; // about 0.2 s at most

let polled = 0;
function spend(bits: number): boolean {
  if ((++polled & 1023) === 0) pollInterrupt();
  return (work += 1 + bits / 256) <= WORK;
}
function bitlen(v: bigint): number {
  return v === 0n ? 0 : (v < 0n ? -v : v).toString(16).length * 4;
}
// x + xl exactly, as an integer over 2^ie
let ie = 0;
const f8 = new Float64Array(1), u8 = new BigUint64Array(f8.buffer);
function dyadic(x: number): bigint {
  f8[0] = x;
  const u = u8[0], e = Number((u >> 52n) & 2047n);
  let m = u & 0xfffffffffffffn;
  if (e > 0) m |= 0x10000000000000n;
  ie = 1075 - max(e, 1);
  if (m === 0n) ie = 0;
  else while ((m & 1n) === 0n && ie > 0) m >>= 1n, ie--;
  if (ie < 0) m <<= BigInt(-ie), ie = 0;
  return x < 0 ? -m : m;
}
// integers over one power of two, which goes to ie
function common(v: number[]): bigint[] {
  const m = v.map((x) => ({ n: dyadic(x), e: ie }));
  const e = m.reduce((s, x) => max(s, x.e), 0);
  ie = e;
  return m.map((x) => x.n << BigInt(e - x.e));
}
function ratio(p: bigint, q: bigint): number {
  const n = bitlen(q) - bitlen(p) + 80;
  return ldexp(Number(n > 0 ? (p << BigInt(n)) / q : p / (q << BigInt(-n))), -n);
}
function toPair(v: bigint, scale: number): void {
  const n = max(0, bitlen(v) - 120);
  const t = v >> BigInt(n);
  V = Number(t);
  Vl = Number(t - BigInt(V));
  Ve = n + scale;
}

// A polynomial of degree -A/one by Horner's rule in exact fractions, for a value
// that looks like 0.
function exactPoly(A: bigint, B: bigint, C: bigint, one: bigint, X: bigint, Z: bigint): boolean {
  const n = Number(-A / one);
  if (n > 2000) return false;
  let p = 1n, q = 1n;
  for (let k = n - 1; k >= 0; k--) {
    if (!spend(8 * bitlen(q))) return false;
    const K = BigInt(k) * one;
    q *= (C + K) * BigInt(k + 1) * one * Z;
    p = q + (A + K) * (B + K) * X * p;
  }
  E = 2 ** -100;
  if (p === 0n) {
    V = Vl = Ve = 0;
    return true;
  }
  const s = max(0, bitlen(q) - bitlen(p) + 130);
  toPair((p << BigInt(s)) / q, -s);
  return true;
}

// F(a, b + bl; c; z), z = X/Z < 1 (or any z when a or b ends the series), with a
// bound E < 2^-72 on the relative error: the series at 0 for z <= 0.9, or at 1/2, then Taylor
// steps of the differential equation (DLMF 15.10.1) at 1 - 2^-j, each to half
// the distance from 1. Every term is an integer over 2^P with a bound on its
// error in units; P grows until the bound suffices.
function integers(a: number, al: number, b: number, bl: number, c: number, X: bigint, Z: bigint): boolean {
  const [A0, Al, B0, Bl, C] = common([a, al, b, bl, c]);
  const A = A0 + Al, B = B0 + Bl, e = BigInt(ie), one = 1n << e;
  const z = ratio(X, Z);
  const ends = (v: bigint): boolean => v <= 0n && v % one === 0n;
  const poly = ends(A) || ends(B);
  const nodes = !poly && 10n * X > 9n * Z;
  if (!(abs(z) < 1e300)) return false;
  const k0 = settled(a, b, c);
  // (too many terms before they can fall: nothing is begun)
  if (poly ? min(ends(A) ? -a : Infinity, ends(B) ? -b : Infinity) > TERMS : k0 > TERMS || ratioBound(a, b, c, nodes ? 0.5 : z, TERMS) >= 1) return false;
  for (let P = 160, tries = 0; tries < 16 && P <= BITS; tries++) {
    // the series at 0, to z or to 1/2
    const Xn = nodes ? 1n : X, Zn = nodes ? 2n : Z, z0 = nodes ? 0.5 : z;
    // the errors are kept in 2^ux units, for their range
    let ux = 1000, unit = 2 ** -ux;
    const inUnits = (v: bigint): number => ux === 1000 ? abs(Number(v)) * unit : (abs(Number(v >> BigInt(ux - 200))) + 1) * 2 ** -200;
    let t = 1n << BigInt(P), et = 0, s = t, es = 0, d = 0n, ed = 0, ok = false, tried = -99;
    const den = Zn;
    for (let k = 0; ; k++) {
      if (!spend(P + ux - 1000)) return false;
      const K = BigInt(k) * one, p = (A + K) * (B + K);
      if (p === 0n) {
        ok = true;
        break;
      }
      const q = (C + K) * BigInt(k + 1) * den;
      t = ((t * p * Xn) >> e) / q;
      // (at k = 0, et = 0; a product that underflows is bounded by 1e-290)
      et = et * (max(abs((a + k + al) * (b + k + bl) * z0), 1e-290) / abs((c + k) * (k + 1))) * (1 + 1e-14) + 2 * unit;
      s += t;
      es += et;
      d += BigInt(k + 1) * t;
      ed += (k + 1) * et;
      if (ed > 2 ** 900) {
        et *= 2 ** -900, es *= 2 ** -900, ed *= 2 ** -900;
        ux += 900, unit = 2 ** -1022; // (never 0, so never under the truth)
      }
      if (k < k0 && k > tried + 40) {
        const T = inUnits(t) + et;
        if (T < 20 * unit + 1e-3 * ed) {
          tried = k;
          const far = tail(a, al, b, bl, c, 0, z0, k + 1);
          if (T * TW < 1e3 * unit + ed) {
            es += T * far;
            ed += T * TW;
            ok = true;
            break;
          }
        }
      }
      if (k >= k0 && !poly) {
        const T = inUnits(t) + et, r = ratioBound(a, b, c, z0, k + 1), g = r / (1 - r);
        if (r < 1 && T * g * (k + 2 + 1 / (1 - r)) < 1e3 * unit + ed) {
          es += T * g;
          ed += T * g * (k + 2 + 1 / (1 - r));
          ok = true;
          break;
        }
      }
    }
    let scale = -P;
    if (ok && nodes) {
      const w = ratio(Z - X, Z);
      let y0 = s, e0 = es, y1 = d, e1 = ed;
      for (let j = 1; ; j++) {
        // v = u 2^j = 1/2, or what is left: 1 - (Z - X) 2^j / Z
        const rest = Z - ((Z - X) << BigInt(j)), last = 2n * rest <= Z;
        const Vn = last ? rest : 1n, Vd = last ? Z : 2n, v = last ? 1 - w * 2 ** j : 0.5;
        // y1 is y'(z_j) times the last step, 2^-j; the next one is v 2^-j
        y1 = y1 * Vn / Vd;
        e1 = e1 * v * (1 + 1e-14) + unit;
        // keep P bits
        const shift = P - max(bitlen(y0), bitlen(y1));
        y0 = shift > 0 ? y0 << BigInt(shift) : y0 >> BigInt(-shift);
        y1 = shift > 0 ? y1 << BigInt(shift) : y1 >> BigInt(-shift);
        scale -= shift;
        const again = shift + ux - 1000; // (2 ** again can be 0 where e0 times it is not)
        ux = 1000, unit = 2 ** -ux;
        e0 = ldexp(e0, again) + unit;
        e1 = ldexp(e1, again) + unit;
        const m = (1n << BigInt(j)) - 1n, im = 1 / (2 ** j - 1);
        const w1 = Vn * Vn, w2 = Vn * Vd, w3 = Vd * Vd * one * m;
        const r0 = C * (m + 1n) - (A + B + one) * m, r1 = (1n - m) * one;
        const rf = c * im + (c - a - b - 1), sf = im - 1, slack = 1e-15 * (abs(a) + abs(b) + abs(c) + 1);
        let Y = y0, eY = e0, W = y1, eW = e1;
        s = Y + W, es = eY + eW, d = W, ed = eW;
        ok = false;
        for (let n = 0; ; n++) {
          if (!spend(P + ux - 1000)) return false;
          const K = BigInt(n) * one, n1 = BigInt(n + 1);
          const T = (((w1 * (K + A) * (K + B) * Y) >> e) - w2 * n1 * (r1 * BigInt(n) + r0) * W) / (w3 * n1 * (n1 + 1n));
          const al0 = abs(v * v * im * (n + a + al) * (n + b + bl) / ((n + 1) * (n + 2))) + 1e-290, be = abs(v * (sf * n + rf) / (n + 2)) + slack;
          const eT = (al0 * eY + be * eW) * (1 + 1e-13) + 3 * unit;
          Y = W, eY = eW, W = T, eW = eT;
          s += T, es += eT, d += BigInt(n + 2) * T, ed += (n + 2) * eT;
          // |Y_(n+i)| <= G r^i once be/r + al/r^2 <= 1 for the bounds of be and al from here on
          const f = n + 2, r = 0.75;
          const bb = v * (abs(sf) + abs(rf) / f), ab = v * v * im * (1 + abs(a) / f) * (1 + abs(b) / f);
          if (bb / r + ab / (r * r) <= 1) {
            const G0 = max(inUnits(Y) + eY, (inUnits(W) + eW) / r) * r;
            if (G0 * (f + 4) < 1e3 * unit + ed) {
              es += G0 * r / (1 - r);
              ed += G0 * (f * r / (1 - r) + r / ((1 - r) * (1 - r)));
              ok = true;
              break;
            }
          }
          if (ed > 2 ** 900) {
            eY *= 2 ** -900, eW *= 2 ** -900, es *= 2 ** -900, ed *= 2 ** -900;
            ux += 900, unit = 2 ** -1022; // (never 0, so never under the truth)
          }
        }
        if (!ok || last) break;
        y0 = s, e0 = es, y1 = d, e1 = ed;
      }
    }
    if (ok) {
      const over = max(0, bitlen(s) - 60), size = abs(Number(s >> BigInt(over)));
      const rel = ldexp(es / size, ux - over);
      if (rel < 2 ** -72) {
        toPair(s, scale);
        E = rel + 2 ** -100;
        return true;
      }
      if (poly && rel >= 1 && P >= 400) {
        const first = ends(A) && (!ends(B) || A >= B); // the factor that ends the series
        return exactPoly(first ? A : B, first ? B : A, C, one, X, Z);
      }
      P += rel < Infinity ? floor(Math.log2(rel)) + 90 : P;
    } else return false;
  }
  return false;
}

function integersAt(a: number, al: number, b: number, bl: number, c: number, x: number): boolean {
  const X = dyadic(x);
  return integers(a, al, b, bl, c, X, 1n << BigInt(ie));
}
// at z = x / (x - 1), for x < 0
function integersPfaff(a: number, b: number, bl: number, c: number, x: number): boolean {
  const X = dyadic(x), q = 1n << BigInt(ie);
  return integers(a, 0, b, bl, c, -X, q - X);
}

// ---------------------------------------------------------------- doubles near z = 1

// digamma(u + ul): the recurrence up to 10, then DLMF 5.11.2
function digamma(u: number, ul: number): number {
  let y = 0;
  for (let j = 0; u < 10 && j < 2 * GAMMA_FAST; j++, u++) y -= 1 / (u + ul);
  if (!(u >= 10)) return NaN;
  const v = 1 / (u * u);
  return y + glibcLog(u) + ul / u - 0.5 / u
    - v * (1 / 12 - v * (1 / 120 - v * (1 / 252 - v * (1 / 240 - v * (1 / 132 - v * (691 / 32760 - v / 12))))));
}

// Below LOW a double loses digits, so no factor of a product may be smaller. An addend may: what it loses is far
// below the sum, whose size is checked. The power o^q, which can be anywhere, is pow2(o, q) H: H = 1, or both are
// o^(q/2). (With the products taken in the order p x H, what comes before the last one is no smaller than the result.)
const LOW = 1e-290;
let H = 1;
function pow2(o: number, q: number): number {
  const p = glibcPow(o, q);
  H = 1;
  if (p > LOW && p < 1 / LOW) return p;
  H = glibcPow(o, q / 2);
  return H > LOW && H < 1 / LOW ? H : NaN;
}

let R = 0, DRIFT = 0; // the size of the terms added, for the error estimate
// F at z = 1 - w - wl by DLMF 15.8.4 (s off the integers) or, for s = m >= 0, 15.8.10.
// ca, cb are c - a and c - b.
function reflect(a: number, al: number, b: number, bl: number, ca: number, cal: number, cb: number, cbl: number, c: number, s: number, sl: number, w: number, wl: number): number {
  const m = round(s);
  const off = s - m + sl, lw = glibcLog(w) + wl / w;
  if (abs(a) < 1e-60 || abs(b) < 1e-60) return NaN; // (products of two 1/Gamma would be subnormal)
  let gc = rgamma(c, 0);
  if (abs(off) > 2 ** -54 * abs(c)) {
    if (abs(s - m) < 0.02) return NaN;
    const c1 = rgamma(ca, cal) * rgamma(cb, cbl) / (gc * rgamma(s, sl));
    const c2 = rgamma(a, al) * rgamma(b, bl) / (gc * rgamma(-s, -sl));
    if (!series(a, al, b, bl, 1 - s, perr2(1, s) - sl, w, 300)) return NaN;
    const y1 = c1 * (S + D * wl / w), m1 = abs(c1) * M;
    if (!series(ca, cal, cb, cbl, 1 + s, perr2(1, -s) + sl, w, 300)) return NaN;
    const p = c2 * pow2(w, s) * (1 + s * wl / w + sl * lw);
    R = m1 + abs(p) * M * H;
    return y1 + p * (S + D * wl / w) * H;
  }
  // F at c - off, half an ulp of c away: all of the parameters have to agree on it. DRIFT is the
  // relative change off can make in the terms, through w^s and the gammas.
  DRIFT = off === 0 ? 0 : abs(off) * (abs(lw) + abs(digamma(a, al)) + abs(digamma(b, bl)) + abs(digamma(ca, cal)) + abs(digamma(cb, cbl)) + abs(digamma(c, 0)));
  gc = rgamma(c, -off);
  cal -= off;
  cbl -= off;
  if (m < 0) { // Euler (DLMF 15.8.1)
    const p = glibcPow(w, m) * (1 + m * wl / w), y = logCase(ca, cal, cb, cbl, a, al, b, bl, gc, -m, w, lw);
    R *= p * (1 + DRIFT * 2 ** 48); // (at most NARROW 2^-48 = 4e-14 of the value)
    return abs(y) > LOW ? p * y : NaN; // (p >= 1)
  }
  const y = logCase(a, al, b, bl, ca, cal, cb, cbl, gc, m, w, lw);
  R *= 1 + DRIFT * 2 ** 48;
  return y;
}
function logCase(a: number, al: number, b: number, bl: number, ca: number, cal: number, cb: number, cbl: number, gc: number, m: number, w: number, lw: number): number {
  if (m > GAMMA_FAST) return NaN;
  // the finite sum: Gamma(c) / (Gamma(a+m) Gamma(b+m)) sum_(k<m) (a)_k (b)_k (m-k-1)! / k! (-w)^k
  let f = 1; // m!
  for (let k = 2; k <= m; k++) f *= k;
  let y = 0, r = 0;
  if (m > 0) {
    let t = f / m;
    for (let k = 0; k < m; k++) {
      y += t;
      r += abs(t);
      if (k < m - 1) t *= -(a + k + al) * (b + k + bl) * w / ((k + 1) * (m - k - 1));
    }
    const q = rgamma(ca, cal) * rgamma(cb, cbl) / gc;
    y *= q;
    r *= abs(q);
  }
  // minus Gamma(c) / (Gamma(a) Gamma(b)) (-w)^m sum (a+m)_k (b+m)_k / (k! (k+m)!) w^k (log w - psi ...)
  // (here a + m = c - b and b + m = c - a)
  let g = lw - digamma(1, 0) - digamma(m + 1, 0), h = digamma(ca, cal), i = digamma(cb, cbl);
  let u = 1 / f, v = 0, q = 0;
  const size = abs(h) + abs(i), k0 = settled(ca, cb, m + 1);
  g += h + i;
  for (let k = 0; k < 300; k++) {
    v += u * g;
    q += abs(u) * (abs(g) + size + abs(lw));
    const p1 = ca + k + cal, p2 = cb + k + cbl, step = p1 * p2 * w / ((k + 1) * (k + m + 1));
    if (abs(u) * (abs(g) + 1) < 1e-17 * abs(v) && k >= k0 && ratioBound(ca, cb, m + 1, w, k + 1) < 0.6 || step === 0) break;
    g += 1 / p1 + 1 / p2 - 1 / (k + 1) - 1 / (k + m + 1);
    u *= step;
    if (k === 299) return NaN;
  }
  const o = rgamma(a, al) * rgamma(b, bl) / gc * pow2(w, m) * (m & 1 ? 1 : -1);
  R = r + abs(o) * q * H;
  return y + o * v * H;
}

// ---------------------------------------------------------------- one value

function ends(x: number, xl: number): boolean {
  return x <= 0 && xl === 0 && Number.isInteger(x);
}
const WIDE = 20, NARROW = 10; // plain relative error: conditioning excuses nothing
// the series' value holds its digits: little cancels, and few roundings add up
function sound(): boolean {
  return M + abs(D) / 4 <= WIDE * abs(S);
} // the accepted size of the terms added over the value's (or its x-derivative's)
const X_SERIES = 0.75, X_ALT = -0.3, Z_SERIES = 0.75, Z_PAIR = 0.9;

function double(a: number, b: number, c: number, x: number): number {
  if (x >= X_ALT && x <= X_SERIES || x > 0 && quick(a, b, c))
    return series(a, 0, b, 0, c, 0, x, 600) && sound() ? S : NaN;
  if (x > 0) {
    const ca = c - a, cal = perr2(c, a), cb = c - b, cbl = perr2(c, b);
    const s = add(ca, cal, -b, 0), y = reflect(a, 0, b, 0, ca, cal, cb, cbl, c, s, L[0], 1 - x, 0);
    return R <= NARROW * abs(y) ? y : NaN;
  }
  // Pfaff (DLMF 15.8.1): (1 - x)^-a F(a, c - b; c; x / (x - 1)), or with a and b exchanged
  if (bad(b, c - a) < bad(a, c - b)) {
    const t = a;
    a = b;
    b = t;
  }
  const o = 1 - x, ol = perr2(1, x), cb = c - b, cbl = perr2(c, b);
  if (!(o < 2 ** 990)) return NaN;
  const p = pow2(o, -a) * (1 - a * ol / o), h = H;
  if (-x <= Z_SERIES * o) {
    const z = -x / o, q = z * o;
    if (!(series(a, 0, cb, cbl, c, 0, z, 600) && sound())) return NaN;
    // D / z is the slope, for z's rounding: it cancels the power's for large a
    return p * (S + D * (-x - q - perr(q, z, o) - z * ol) / -x) * h;
  }
  const w = 1 / o, wl = -(perr(w * o, w, o) + (w * o - 1) + w * ol) / o;
  const ca = c - a, cal = perr2(c, a);
  const s = b - a, y = reflect(a, 0, cb, cbl, ca, cal, b, 0, c, s, perr2(b, a), w, wl);
  return R <= NARROW * abs(y) && abs(y) > LOW ? p * y * h : NaN;
}
// a - b = (a - b rounded) + perr2
function perr2(a: number, b: number): number {
  const s = a - b, v = s - a;
  return a - (s - v) + (-b - v);
}
// how far a pair of parameters is from a series of positive terms
function bad(a: number, b: number): number {
  return max(0, -a) + max(0, -b);
}

// c so large that the terms fall fast at any x < 1
function quick(a: number, b: number, c: number): boolean {
  return c > (abs(a) + 30) * (abs(b) + 30) / 10;
}

// F(-n, b + bl; c; x) for any x by the contiguous relation in a (DLMF 15.5.11), upwards from F(0) = 1:
//   P_(k+1) = (c + 2k - (b + k) x) P_k - k (c + k - 1) (1 - x) P_(k-1),  F = P_n / (c)_n,
// free of divisions, in pairs, x and P scaled by powers of 2. The rounding of step k reaches P_n through a solution
// of the same recurrence: its transpose, run down from n in doubles, weighs each step's rounding, to first order.
let REC = new Float64Array(0);
function polyRec(n: number, b: number, bl: number, c: number, x: number): boolean {
  if (n > TERMS) return false;
  if (REC.length < 4 * n) REC = new Float64Array(max(4 * n, 1024));
  const e = abs(x) > 2 ? floor(Math.log2(abs(x))) : 0, g = 2 ** -e, X = ldexp(x, -e);
  let y = g - X, v = y - g;
  const o = y * g, ol = (g - (y - v) + (-X - v)) * g;
  let p = 1, pl = 0, q = 0, ql = 0, d = 1, dl = 0, ex = 0;
  for (let k = 0; k < n; k++) {
    y = b + k, v = y - b;
    const h = y * X, hl = perr(h, y, X) + (b - (y - v) + (k - v) + bl) * X;
    y = c + 2 * k, v = y - c;
    const u = y * g, ul = (c - (y - v) + (2 * k - v)) * g;
    y = u - h, v = y - u;
    const A = y, Al = u - (y - v) + (-h - v) + (ul - hl);
    y = c + (k - 1), v = y - c;
    const f = k * y, fl = perr(f, k, y) + k * (c - (y - v) + (k - 1 - v));
    const B = f * o, Bl = perr(B, f, o) + (f * ol + fl * o);
    const s = A * p, sl = perr(s, A, p) + (A * pl + Al * p), t = B * q, tl = perr(t, B, q) + (B * ql + Bl * q);
    y = s - t, v = y - s;
    const r = y, rl = s - (y - v) + (-t - v) + (sl - tl);
    REC[4 * k] = A;
    REC[4 * k + 1] = B;
    REC[4 * k + 2] = (abs(u) + abs(h)) * abs(p) + abs(t);
    q = p, ql = pl;
    p = r + rl;
    pl = rl - (p - r);
    y = c + k, v = y - c;
    d = mul(d, dl, y, c - (y - v) + (k - v));
    dl = L[0];
    let m = max(abs(p), abs(q));
    m = m > 2 ** 400 ? 2 ** -400 : m < 2 ** -400 ? 2 ** 400 : 1;
    REC[4 * k + 3] = m;
    if (m !== 1) p *= m, pl *= m, q *= m, ql *= m, ex += m < 1 ? 400 : -400;
    if (abs(d) > 2 ** 400) d *= 2 ** -400, dl *= 2 ** -400, ex -= 400;
    else if (abs(d) < 2 ** -400) d *= 2 ** 400, dl *= 2 ** 400, ex += 400;
  }
  let w = 1, u = 0, err = 0;
  for (let k = n - 1; k >= 0; k--) {
    const m = REC[4 * k + 3];
    w *= m, u *= m;
    err += abs(w) * REC[4 * k + 2];
    const t = w * REC[4 * k] + u;
    u = -w * REC[4 * k + 1];
    w = t;
  }
  V = div(p, pl, d, dl);
  Vl = L[0];
  Ve = ex + e * n;
  E = (err / abs(p) + n + 8) * PAIR;
  return E < SURE;
}
let HARD = false; // the doubles saw the polynomial's terms cancel by 2^40 or more

// The pairs' and the integers' route for x < 1 or a polynomial.
let calls = 0;
function careful(a: number, b: number, c: number, x: number): boolean {
  if ((++calls & 63) === 0) pollInterrupt();
  const pairs = abs(c) >= 1e-40; // (below, products of small factors would be subnormal and then grow)
  const na = ends(a, 0) ? -a : Infinity, nb = ends(b, 0) ? -b : Infinity;
  if (min(na, nb) < Infinity) {
    if (pairs && (!HARD && direct(a, 0, b, 0, c, 0, x, 0)
        || tier(2, na <= nb ? polyRec(na, b, 0, c, x) : polyRec(nb, a, 0, c, x)))) return true;
    return tier(3, integersAt(a, 0, b, 0, c, x));
  }
  const ca = add(c, 0, -a, 0), cal = L[0], cb = add(c, 0, -b, 0), cbl = L[0];
  const o = add(1, 0, -x, 0), ol = L[0];
  if (ends(ca, cal) || ends(cb, cbl)) { // Euler (DLMF 15.8.1): (1 - x)^(c-a-b) times a polynomial
    const s = add(ca, cal, -b, 0), sl = L[0];
    const ma = ends(ca, cal) ? -ca : Infinity, mb = ends(cb, cbl) ? -cb : Infinity;
    if (!(pairs && (direct(ca, cal, cb, cbl, c, 0, x, 0)
        || tier(2, ma <= mb ? polyRec(ma, cb, cbl, c, x) : polyRec(mb, ca, cal, c, x))))
        && !tier(3, integersAt(ca, cal, cb, cbl, c, x))) return false;
    const e = Ve;
    powerTimes(o, ol, s, sl, V, Vl);
    Ve += e;
    return true;
  }
  if (x > 0) {
    const first = x <= Z_PAIR || quick(a, b, c);
    if (pairs && first && direct(a, 0, b, 0, c, 0, x, 0)) return true;
    if (pairs && x > 0.5 && nearOne(a, 0, b, 0, c, c, -a, -b, o, ol, logp(o, ol), L[0])) return tier(2, true);
    // (positive terms, however many)
    if (pairs && !first && x < 0.995 && min(a, b, c) > 0 && direct(a, 0, b, 0, c, 0, x, 0)) return true;
    return tier(3, integersAt(a, 0, b, 0, c, x));
  }
  if (pairs && x > -0.5 && direct(a, 0, b, 0, c, 0, x, 0)) return true;
  const swap = bad(b, ca) < bad(a, cb), p = swap ? b : a, r = swap ? ca : cb, rl = swap ? cal : cbl;
  const w = o > 2 ** 900 ? 1 / o : div(1, 0, o, ol), wl = o > 2 ** 900 ? 0 : L[0], z = add(1, 0, -w, -wl), zl = L[0];
  if (!(pairs && z <= Z_PAIR && direct(p, 0, r, rl, c, 0, z, zl))
      && !(pairs && z > 0.5 && nearOne(p, 0, r, rl, c, swap ? a : b, -p, 0, w, wl, -logp(o, ol), -L[0]) && tier(2, true))
      && !tier(3, integersPfaff(p, r, rl, c, x))) return false;
  const e = Ve;
  powerTimes(o, ol, -p, 0, V, Vl);
  Ve += e;
  return true;
}
// The series in pairs: with a tail in doubles, then without one.
const LONG = 20000; // terms, in pairs
function direct(a: number, al: number, b: number, bl: number, c: number, cl: number, x: number, xl: number): boolean {
  return seriesPair(a, al, b, bl, c, cl, x, xl, LONG, 2 ** -20) && take()
    || TAIL > 0 && seriesPair(a, al, b, bl, c, cl, x, xl, LONG, 0) && take();
}
function take(): boolean {
  E = ((4 + M + D) * 16 * PAIR + TAIL) / abs(S);
  V = S;
  Vl = Sl;
  Ve = 0;
  return E < SURE && tier(2, true);
}
function tier(n: number, ok: boolean): boolean {
  if (ok) hyp2f1Tiers[n]++;
  return ok;
}

const REFUSED = Symbol("refused");
// mode 0: the whole kernel. 1: no doubles. 2: integers only (the tests' and the harness's oracle).
export function hyp2f1(a: number, b: number, c: number, x: number, mode = 0): number | typeof REFUSED {
  work = 0;
  HARD = false;
  // SciPy's values at the special points, in its order (xsf's cephes/hyp2f1.h),
  // with exact tests where it takes 1e-13 for an integer
  if (x === 0 || ((a === 0 || b === 0) && c !== 0)) return 1;
  const ea = ends(a, 0), eb = ends(b, 0), poly = ea || eb, finite = max(abs(a), abs(b), abs(c)) < Infinity;
  const inside = abs(x) < 1 || x === -1;
  if (!finite || !(abs(x) < Infinity)) return special(a, b, c, x);
  if (a === -1 && c !== 0) return linear(b, c, x);
  if (!(max(abs(a), abs(b), abs(c)) < 2 ** 300)) return refuse();
  if (inside) {
    // (b = c = -n: the series stopped at x^n; careful's sums stop at b + k = 0 before they divide by c + k)
    if (b === c && eb) return careful(a, b, c, x) ? scaled() : refuse();
    if (b === c) return power(x, a);
    if (a === c) return power(x, b);
  }
  const pole = ends(c, 0) && !(ea && a > c || eb && b > c);
  if (x >= 1 && !poly || pole) return outside(a, b, c, x, poly, pole);
  if (mode === 0) {
    let y = NaN;
    if (poly) {
      const ok = series(a, 0, b, 0, c, 0, x, 4000);
      HARD = !(ok && M < 2 ** 40 * abs(S));
      if (ok && sound()) y = S;
    } else y = double(a, b, c, x);
    if (abs(y) < Infinity && abs(y) > LOW && abs(c) >= 1e-40) {
      hyp2f1Tiers[1]++;
      return y;
    }
  }
  return (mode === 2 ? only(a, b, c, x, poly) : careful(a, b, c, x)) ? scaled() : refuse();
}
// 1 - b x / c, from factors in [1, 2)
function linear(b: number, c: number, x: number): number {
  const eb = floor(Math.log2(abs(b))), ec = floor(Math.log2(abs(c))), ex = floor(Math.log2(abs(x))), g = ec - eb - ex;
  if (g > 200) return 1;
  let p = -mul(ldexp(b, -eb), 0, ldexp(x, -ex), 0), pl = -L[0];
  const d = ldexp(c, -ec);
  if (g > -200) p = add(ldexp(d, g), 0, p, pl), pl = L[0];
  V = div(p, pl, d, 0);
  Vl = L[0];
  Ve = -g;
  return scaled();
}
// x >= 1 off the polynomials, and c at a pole for x > 1
function outside(a: number, b: number, c: number, x: number, poly: boolean, pole: boolean): number | typeof REFUSED {
  let s = add(c, 0, -a, 0);
  s = add(s, L[0], -b, 0);
  const sl = L[0];
  // an integer s may need more than one word: its parity comes from a, b and c
  let t = add(c % 2, 0, -(a % 2), 0);
  t = add(t, L[0], -(b % 2), 0);
  const whole = Number.isInteger(t) && L[0] === 0, odd = t % 2 !== 0;
  if (pole) return x > 1 && whole && s <= -1 && !poly && odd ? -Infinity : Infinity;
  if (x === 1) {
    if (s > 0) return gauss(a, b, c, s, sl);
    // (1 - x)^s = inf times F(c - a, c - b; c; 1), from s = -1 down
    return s <= -1 && sign(a) * sign(b) * sign(c) < 0 ? -Infinity : Infinity;
  }
  if (!(whole && s <= -1)) return Infinity;
  const ca = add(c, 0, -a, 0), cal = L[0], cb = add(c, 0, -b, 0), cbl = L[0];
  const finite = (v: number, vl: number) => v <= 0 && Number.isInteger(v) && Number.isInteger(vl); // (also in two words)
  if (!(finite(ca, cal) || finite(cb, cbl))) return odd ? -Infinity : Infinity;
  if (!integersAt(ca, cal, cb, cbl, c, x)) return refuse();
  const e = Ve, o = add(x, 0, -1, 0);
  powerTimes(o, L[0], s, sl, odd ? -V : V, odd ? -Vl : Vl);
  Ve += e;
  hyp2f1Tiers[3]++;
  return scaled();
}
function refuse(): typeof REFUSED {
  hyp2f1Tiers[4]++;
  return REFUSED;
}
// SciPy's values at NaN and infinite arguments: the tests and the limits of cephes's
// hyp2f1 (xsf, BSD 3-Clause) in their order, where every series there gives nan.
function special(a: number, b: number, c: number, x: number): number {
  if (x === 0 || ((a === 0 || b === 0) && c !== 0)) return 1;
  if (a === -1 && c !== 0) return 1 - b / c * x;
  const ea = ends(a, 0), eb = ends(b, 0), d = c - a - b, s = 1 - x;
  const pow = (p: number): number => glibcPow(s, p);
  if (!ea && !eb) {
    if (d <= -1 && !(abs(d - round(d)) > 1e-13 && s < 0)) return pow(d) * special(c - a, c - b, c, x);
    if (d <= 0 && x === 1) return Infinity;
  }
  if (abs(x) < 1 || x === -1) {
    if (b - c === 0) {
      if (!eb) return pow(-a);
      let t = 1, y = 1;
      for (let k = 1; k <= -b && k < 9; k++) t *= (a + k - 1) * x / k, y += t; // (nan by then)
      return y;
    }
    if (a - c === 0) return pow(-b);
  }
  if (ends(c, 0) && !(ea && a > c || eb && b > c)) return Infinity;
  if (ea || eb) return first(a, b, c, x);
  if (x < -2 && abs(abs(b - a) - round(abs(b - a))) > 1e-13) {
    if (x > -Infinity || abs(c) === Infinity || c !== c) return NaN;
    // Gamma(c) Gamma(q - p) / (Gamma(q) Gamma(c - p)) inf^-p for (p, q) = (a, b) and (b, a)
    const term = (p: number, q: number): number =>
      (ends(c - p, 0) ? 0 : sign(c) * sign(q - p) * sign(q) * sign(c - p)) * (p > 0 ? 0 : Infinity);
    return term(a, b) + term(b, a);
  }
  if (x < -1) return abs(a) < abs(b) ? pow(-a) * special(a, c - b, c, x / (x - 1)) : pow(-b) * special(b, c - a, c, x / (x - 1));
  if (abs(x) > 1) return Infinity;
  if (ends(c - a, 0) || ends(c - b, 0)) {
    if (d >= 0) return pow(d) * first(c - a, c - b, c, x);
    if (x === 1) return Infinity;
  }
  return c === Infinity && x >= -0.5 && x <= 0.9 && abs(a) + abs(b) < Infinity ? 1 : NaN;
}
// A polynomial there: the sum stops at its first infinite term, unless cephes's
// recurrence in the degree (hyp2f1ra) subtracts infinities.
function first(a: number, b: number, c: number, x: number): number {
  let p = a, q = b, flag = false;
  if (abs(q) > abs(p)) p = b, q = a;
  if (ends(q, 0) && (abs(q) < abs(p) || q === -p)) {
    const t = p;
    p = q;
    q = t;
    flag = abs(p) !== abs(q);
  }
  // (b = -a = +-n: cephes gives a NaN or either infinity. The limit has the sign of (n)_n (-n)_n x^n / (c)_n)
  if (q === -p && abs(p) > 2 && abs(x) === Infinity && abs(c) < Infinity) {
    const n = abs(p), below = min(n, max(0, Math.ceil(-c))); // factors c + k < 0
    return ((x > 0 ? n % 2 : 0) + below % 2) % 2 ? -Infinity : Infinity;
  }
  return (abs(p) > abs(c) + 1 || flag) && abs(c - p) > 2 && abs(p) > 2 ? NaN : 1 + a * b / c * x;
}
function only(a: number, b: number, c: number, x: number, poly: boolean): boolean {
  if (poly || x > -0.5) return integersAt(a, 0, b, 0, c, x);
  const cb = add(c, 0, -b, 0), cbl = L[0], o = add(1, 0, -x, 0), ol = L[0];
  if (!integersPfaff(a, cb, cbl, c, x)) return false;
  const e = Ve;
  powerTimes(o, ol, -a, 0, V, Vl);
  Ve += e;
  return true;
}
function scaled(): number {
  const n = V === 0 ? 0 : floor(Math.log2(abs(V)));
  return ldexp((V + Vl) * 2 ** -n, max(-1200, min(1200, Ve + n)));
}
// the sign of Gamma(x)
function sign(x: number): number {
  return x > 0 ? 1 : floor(x) % 2 ? -1 : 1;
}
function power(x: number, p: number): number { // (1 - x)^-p
  hyp2f1Tiers[0]++;
  const o = add(1, 0, -x, 0);
  powerTimes(o, L[0], -p, 0, 1, 0);
  return scaled();
}
// F(a, b; c; 1) = Gamma(c) Gamma(s) / (Gamma(c-a) Gamma(c-b)), DLMF 15.4.20
function gauss(a: number, b: number, c: number, s: number, sl: number): number | typeof REFUSED {
  hyp2f1Tiers[0]++;
  const p = add(c, 0, -a, 0);
  let y = rgam(p, L[0]), yl = L[0], e = xe;
  const q = add(c, 0, -b, 0), g = rgam(q, L[0]);
  y = mul(y, yl, g, L[0]);
  yl = L[0];
  e += xe;
  const h = rgam(s, sl);
  y = div(y, yl, h, L[0]);
  yl = L[0];
  e -= xe;
  const i = rgam(c, 0);
  V = div(y, yl, i, L[0]);
  Vl = L[0];
  Ve = e - xe;
  return abs(V) < Infinity ? scaled() : REFUSED;
}

type Floats = Float32Array | Float64Array;
// The whole broadcast; the index of the first element refused, or -1.
export function hyp2f1Array(a: Floats, b: Floats, c: Floats, x: Floats, out: Floats): number {
  for (let i = 0; i < x.length; i++) {
    if ((i & 1023) === 0) pollInterrupt();
    const y = hyp2f1(a[i], b[i], c[i], x[i]);
    if (typeof y !== "number") return i;
    out[i] = y;
  }
  return -1;
}
