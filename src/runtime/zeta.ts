import { glibcExp2, glibcLog1p, glibcPow, zetaLow, zetaPow, zetaTail } from "./libm";
import { expm1, sin } from "./fdlibm";
import { pollInterrupt } from "./ops";

// Interpolate smooth factors, leaving the pole, leading Dirichlet term
// and gamma growth outside the polynomials. See notes/zeta-design.md
// for the functions, intervals and coefficient generation.
const middle = [
  2.7736138027875155e-29, -1.2180567957808034e-27, 2.2982288313763433e-26,
  -1.8498143417460214e-25, -2.802472737685348e-24, 1.517490912899028e-22, -3.56124006041742e-21,
  5.171332468713362e-20, -2.913010136129678e-19, -8.269713897733349e-18, 3.097167180143485e-16,
  -5.723632000885099e-15, 6.124396650104661e-14, -4.320497373180868e-14, -1.3651688191307406e-11,
  3.226676507552672e-10, -4.277819485547832e-09, 2.8238892829656203e-08, 2.023722385045366e-07,
  -9.156636490817681e-06, 0.0001564822629886935, -0.0018655834951530202, 0.01750621071159545,
  -0.13877978665919852,
];
const large = [
  -1.4172604738917323e-44, 4.678023458356537e-43, 2.7073701475032476e-41, -8.934385720254506e-40,
  -2.790714563634005e-38, 9.207140068321951e-37, 1.5684942141045824e-35, -5.180839904623551e-34,
  -7.333816961963108e-33, 2.417690012156348e-31, 1.0482832651289324e-30, -3.356033616433873e-29,
  -1.336754694331134e-27, 4.669099577041638e-26, -1.1733999010041725e-24, 4.068770157818181e-23,
  -1.4107747513483453e-21, 4.41486369352519e-20, -1.2825115319087244e-18, 3.449594395894985e-17,
  -8.46821240205888e-16, 1.874178485268545e-14, -3.6913919585510687e-13, 6.366466358873063e-12,
  -9.415475998159478e-11, 1.160672847637494e-09, -1.1447986997055371e-08, 8.469269237037556e-08,
  -4.1772710518499825e-07, 1.0302004703608645e-06,
];
const gamma = [
  2.8989237937532527e-10, -4.20308586410256e-09, 2.9689665800922216e-08, -1.374720472646875e-07,
  4.7558034052259857e-07, -1.334561781808159e-06, 3.2336762085330007e-06, -7.120175633744792e-06,
  1.4830879850441496e-05, -3.004146358931383e-05, 6.0101000069735903e-05, -0.00011954117725974623,
  0.00023677573951383794, -0.0004666965579883395, 0.000913634744815034, -0.0017711898966387178,
  0.0033858900201292337, -0.006344454897669141, 0.011554328911758498, -0.0202045447623106,
  0.03332619102631435, -0.05045578586822093, 0.06705997012314138, -0.07168943525004343,
  0.05066059182116889,
];

// Euler's constant as a double and the rest.
const EULER = 0.5772156649015329, EULER_LOW = -4.942915152430645e-18;
// 1/(2 pi e) as a double and the rest.
const BASE_HI = 0.05854983152431916, BASE_LO = 4.121231590292303e-19;

function evaluate(x: number, coefficients: number[]): number {
  let t = coefficients[0];
  for (let i = 1; i < coefficients.length; i++) t = t * x + coefficients[i];
  return t;
}

// 1/d + p(d), d = s - 1. For s near 1 the reciprocal can dwarf the
// correction, so its rounding error (Dekker's product with d) and the
// low part of Euler's constant enter the final sum.
function aroundPole(s: number): number {
  const d = s - 1, x = 1 / d;
  if (d === 0) return Infinity;
  const a = 134217729 * x, xh = a - (a - x), xl = x - xh;
  const b = 134217729 * d, dh = b - (b - d), dl = d - dh;
  const error = xh * dh - 1 + xh * dl + xl * dh + xl * dl;
  // The hot path on (0, 2]: literals, and the small inner terms paired.
  const u = d * d, w = u * u;
  const odd = 0.07281584548367673 + u * (-0.000342305736717227 + u * (-6.611031810824989e-06 + u * 1.046209458012715e-07 +
    w * (9.478281861239162e-11 - u * 6.768681234487991e-12 + w * (4.373796817668989e-15 + u * 2.328000319174554e-16))));
  const even = -0.004845181596436159 + u * (9.689041939446568e-05 + u * (-3.316240908462377e-07 - u * 8.733218181536134e-09 +
    w * (5.658433574276575e-11 + u * 3.491333146390952e-13 - w * (2.3848701404994523e-15 + u * 5.588203376356576e-18))));
  const rest = d * (odd + d * even);
  const y = EULER + rest, t = x + y;
  const low = EULER - y + rest + EULER_LOW;
  return t + (x - t + y + (low - error * x));
}

function positive(s: number): number {
  if (s <= 2) return aroundPole(s);
  if (s <= 14) return 1 + (1 / (s - 1) + evaluate(s - 8, middle));
  if (s > 54) return 1;
  return 1 + glibcExp2(-s) * (1 + evaluate(s - 34, large));
}

// Γ(1+a) / (π (2π)^a), times the signed reflection factor.
// Stirling's series (DLMF 5.11.1) above 8, recurrence below it.
function reflected(a: number, factor: number): number {
  if (a < 8) {
    let w = factor;
    while (a >= 2) {
      w *= a / (2 * Math.PI);
      a--;
    }
    return w * evaluate(a - 1, gamma);
  }
  if (a > 272) return factor * Infinity;
  const inv = 1 / a, r = inv * inv;
  const t = inv * (1/12 + r * (-1/360 + r * (1/1260 + r * (-1/1680 + r *
    (1/1188 + r * (-691/360360 + r * (1/156 + r * (-3617/122400 + r * 43867/244188))))))));
  // Carry the residual of a/(2πe) into the exponent. Dekker's split
  // recovers the low product without a platform-dependent FMA.
  const c = BASE_HI, base = a * c;
  const u = 134217729 * a, ah = u - (u - a), al = a - ah;
  const v = 134217729 * c, ch = v - (v - c), cl = c - ch;
  const err = ah * ch - base + ah * cl + al * ch + al * cl - a * BASE_LO;
  const d = t + err / c;
  const residual = 1 + d * (1 + d * (1/2 + d * (1/6 + d * (1/24 + d * (1/120 + d * (1/720 + d/5040))))));
  // The half powers stay finite even when a tiny sine rescues the result.
  const power = glibcPow(base, a / 2);
  return factor * Math.sqrt(2 * a / Math.PI) * residual * power * power;
}

function riemann(s: number): number {
  if (s === -1) return -1 / 12;
  if (Math.abs(s) < 1e-9) return -0.5 - 0.9189385332046728 * s;
  if (s >= -1) return positive(s);
  if (!Number.isFinite(s)) return NaN;
  if (s % 2 === 0) return 0;
  // DLMF 25.4.2. Reduce before multiplying by pi, including at the
  // binary64 neighbours of a trivial zero.
  let r = s / 2 - 2 * Math.round(s / 4);
  if (r > 0.5) r = 1 - r;
  if (r < -0.5) r = -1 - r;
  return reflected(-s, sin(Math.PI * r) * positive(1 - s));
}

// B_2j / (2j)!
const correction = [
  1/12, -1/720, 1/30240, -1/1209600, 2.08767569878681e-8, -5.284190138687493e-10,
  1.3382536530684679e-11, -3.3896802963225827e-13, 8.586062056277845e-15,
  -2.174868698558062e-16, 5.5090028283602295e-18, -1.3954464685812522e-19,
  3.534707039629467e-21, -8.953517427037546e-23, 2.267952452337683e-24, -5.744790668872202e-26,
];
// An omitted remainder below NEGLIGIBLE times the sum moves it by less
// than a tenth of an ulp.
const NEGLIGIBLE = 1e-17;
const SPLIT = 134217729; // 2^27 + 1, Veltkamp's

const rest = new Float64Array(1);
function parts(y: number, low: number): number {
  rest[0] = low;
  return y;
}

// zeta(s, q + ql) for s > 1 and q > 0, as the returned double plus rest[0].
// The rest of the sum is dropped once it is negligible next to the sum
// or to `beside`, a value the caller adds.
function shifted(s: number, q: number, ql: number, beside: number): number {
  // Above 1100 the sum underflows unless q < 2, and then the second term is
  // below 1.5^-1100 of the first.
  if (s > 1100) return parts(glibcPow(q, -s), 0);
  const y = eulerMaclaurin(s, q, ql, beside, 0);
  // (0 without a head: the tail is below 2^-1080)
  if (y > 2 ** -1000 || (y === 0 && q >= 8 + 0.5 * s)) return y;
  // Again, scaled: subnormal terms would each round.
  const big = eulerMaclaurin(s, q, ql, beside, 128), small = big * 2 ** -128;
  return parts(small + (big - small * 2 ** 128 + rest[0]) * 2 ** -128, 0);
}

// The sum times 2^up. DLMF 25.11.5 from v >= 8 + s/2, where 16 corrections
// leave less than 2^-56 v^-s for every s (see the note).
function eulerMaclaurin(s: number, q: number, ql: number, beside: number, up: number): number {
  const integral = 1 / (s - 1);
  const split = SPLIT * s, sh = split - (split - s);
  const n = Math.max(0, Math.ceil(8 + 0.5 * s - q));
  let head = 0, low = 0;
  for (let k = 0; k < n; k++) {
    const v = q + k;
    const term = zetaPow(v, -s, -sh, up);
    if (term === Infinity) return parts(term, 0);
    const next = head + term;
    low += head - next + term + zetaLow[0];
    // q + k can round where it crosses a binade; restore the low part by
    // the derivative of the summand. Below q = 1 the first term hides it.
    if (q > 1) {
      const delta = (q >= k ? q - v + k : k - v + q) + ql;
      if (delta !== 0) low -= term * (s * delta / v);
    }
    head = next;
    // (what follows is below this term's integral, or for k = 0 and a
    // small q below zeta(s) <= 1 + integral)
    const after = k === 0 && q < 1 ? 1 + integral : term * v * integral;
    if (after <= Math.max(head, beside) * NEGLIGIBLE) return parts(head, low);
  }
  const v = q + n, inv = 1 / v, inv2 = inv * inv;
  const delta = (q >= n ? q - v + n : n - v + q) + ql;
  let f = s * inv2, t = 0, slope = 1 + 0.5 * s * inv;
  for (let j = 0; j < correction.length; j++) {
    const term = correction[j] * f;
    t += term;
    if (delta !== 0) slope += (s + 2*j + 1) * term;
    if (Math.abs(term) < NEGLIGIBLE * integral) break;
    f *= (s + 2*j + 1) * (s + 2*j + 2) * inv2;
  }
  const tail = zetaTail(v, s - 1, integral, inv, t, up);
  low += zetaLow[0];
  if (delta !== 0) low -= tail * (slope * delta * inv / (integral + 0.5 * inv + t));
  const sum = head + tail, b = sum - head;
  return parts(sum, head - (sum - b) + (tail - b) + low);
}

// zeta(x, q) for an integer x > 1 and -10^6 <= q < 0 not an integer. With
// n = ceil(-q), f = q + n and g = 1 - f, the terms at negative bases are
// (-1)^x (g + j)^-x and the first n at positive ones (f + j)^-x, j < n.
// For odd x their sums can cancel to nothing (at f = 1/2 exactly), so
// subtract term by term, where each difference is found accurately and
// all have the sign of g - f. What is left is zeta(x, f + n).
function negative(x: number, q: number): number {
  const n = Math.ceil(-q), odd = x % 2 === 1;
  // g is exact. So is f, except for -1 < q < 0 where g can have bits below
  // f's last. For q < -1 both f + j and g + j are exact too.
  const g = 1 - n - q, f = 1 - g, fl = 1 - f - g;
  const integral = 1 / (x - 1), split = SPLIT * x, xh = split - (split - x);
  const gap = Math.abs(g - f - fl), near = Math.min(f, g), far = Math.max(f, g);
  const sign = odd && g < f ? -1 : 1;
  let head = 0, low = 0;
  for (let j = 0; j < n; j++) {
    if ((j & 4095) === 4095) pollInterrupt();
    const m = near + j;
    if (odd && gap === 0) break;
    const p = zetaPow(m, -x, -xh, 0), pl = zetaLow[0];
    let term = 0;
    if (!odd && p === Infinity) return Infinity;
    if (p > 2 ** 1000) {
      // Only for j = 0. The power can overflow and the difference still be
      // finite: scale by 2^x. Past x = 1100 even gap = 2^-53 overflows.
      if (x > 1100) return sign * Infinity;
      const half = 2 ** Math.floor(x / 2), more = 2 ** (x - Math.floor(x / 2));
      const y = x * glibcLog1p(gap / m);
      term = glibcPow(2 * m, -x) * (odd ? -expm1(-y) : 2 + expm1(-y)) * half * more;
      if (term === Infinity) return sign * Infinity;
    } else if (odd && 4 * x * gap < m) {
      term = (p + pl) * -expm1(-x * glibcLog1p(gap / m));
    } else {
      let r = zetaPow(far + j, -x, -xh, 0), rl = zetaLow[0];
      if (fl !== 0) rl -= r * (x * fl / f);
      if (odd) { r = -r; rl = -rl; }
      term = p + r;
      low += sign * (p - term + r + pl + rl);
    }
    term *= sign;
    // The powers' low parts reach 2^-8 of the terms, so fold low into head
    // each time: over 10^6 terms its own rounding would show.
    const next = head + term;
    low += head - next + term;
    head = next + low;
    low += next - head;
    if (2 * p * (1 + m * integral) < Math.abs(head) * NEGLIGIBLE) return head + low;
  }
  const v = f + n, tail = shifted(x, v, n - v + f + fl, Math.abs(head));
  const sum = head + tail, b = sum - head;
  return sum + (head - (sum - b) + (tail - b) + low + rest[0]);
}

// The terms at negative bases, _hurwitz_work in scipy/special.py.
function count(x: number, q: number): number {
  return q < 0 && x > 1 && Number.isInteger(x) && Number.isFinite(q) && !Number.isInteger(q)
    ? Math.floor(-q) + 1 : 0;
}

// The order of the tests, so what a nan gives, is SciPy's (xsf/zeta.h).
function hurwitz(x: number, q: number): number {
  if (x > 1 && q > 0 && x < Infinity && q < Infinity) {
    const y = shifted(x, q, 0, 0);
    return y + rest[0];
  }
  if (x === 1) return Infinity;
  if (x < 1) return NaN;
  if (q <= 0) {
    if (q === Math.floor(q)) return Infinity;
    if (x !== Math.floor(x)) return NaN;
    return x === Infinity ? Infinity : negative(x, q);
  }
  if (Number.isNaN(x) || Number.isNaN(q)) return NaN;
  if (q === Infinity) return 0;
  // x = inf: q^-x alone up to 1e8, then Cephes's asymptotic 0. Its tail
  // correction makes nan of 0 * inf above q = 1.
  return q > 1e8 ? 0 : q < 1 ? Infinity : q === 1 ? 1 : NaN;
}

type Floats = Float32Array | Float64Array;

function riemannBlock(x: Floats, xo: number, out: Floats, from: number, to: number): void {
  for (let i = from; i < to; i++) {
    const s = x[xo + i];
    out[i] = s >= 1e-9 && s <= 2 ? aroundPole(s) : riemann(s);
  }
}

export function zetaArray(x: Floats, q: Floats | null, out: Floats, xo: number, qo: number): boolean {
  const n = out.length;
  if (q === null) {
    for (let i = 0; i < n; i += 4096) {
      pollInterrupt();
      riemannBlock(x, xo, out, i, Math.min(i + 4096, n));
    }
    return true;
  }
  let work = 0;
  for (let i = 0; i < n; i++) {
    if ((i & 4095) === 0) pollInterrupt();
    if (q[qo + i] < 0) work += count(x[xo + i], q[qo + i]);
    // Return to _admit for the exact refusal (per-value before total).
    if (work > 1_000_000) return false; // scipy.special._WORK_MAX
  }
  for (let i = 0; i < n; i++) {
    if ((i & 4095) === 0) pollInterrupt();
    out[i] = hurwitz(x[xo + i], q[qo + i]);
  }
  return true;
}
