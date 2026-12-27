//! The tails and quantiles of the normal, chi-square, gamma, beta, Student t and F laws: the one set of functions that
//! every pack uses for them.
//!
//! Each tail is found by itself, as a sum of positive terms or a continued fraction, never as 1 minus the other when it is
//! the small one, so its RELATIVE error stays small far out: SPEC.md has the bounds and how they were tested.  Numbers of
//! degrees of freedom are any positive floats.  An argument outside a function's range (NaN, df <= 0) gives NaN.
//!
//! Sources: the Digital Library of Mathematical Functions (dlmf.nist.gov), by formula number where it is used.

mod quantile;
pub use quantile::*;

use std::f64::consts::PI;

const EPS: f64 = f64::EPSILON / 4.0;

/// ln Gamma(a) - ((a - 1/2) ln a - a + ln(2 pi)/2) for a >= 10: Stirling's series, DLMF 5.11.1.
fn stirling_rest(a: f64) -> f64 {
    let w = 1.0 / (a * a);
    STIRLING.iter().rev().fold(0.0, |s, c| s * w + c) / a
}
const STIRLING: [f64; 8] = [1.0 / 12.0, -1.0 / 360.0, 1.0 / 1260.0, -1.0 / 1680.0, 1.0 / 1188.0, -691.0 / 360360.0, 1.0 / 156.0, -3617.0 / 122400.0];

/// u - ln(1 + u) for u > -1, without cancellation near 0.
fn u_minus_ln1p(u: f64) -> f64 {
    if u.abs() > 0.3 {
        return u - u.ln_1p();
    }
    // ln(1+u) = 2 (r + r^3/3 + r^5/5 + ...), r = u/(2+u) (DLMF 4.6.4), and u - 2r = u r
    let r = u / (2.0 + u);
    let r2 = r * r;
    let (mut s, mut t, mut j) = (0.0, r * r2, 3.0);
    while t.abs() > EPS * r2 {
        s += t / j;
        t *= r2;
        j += 2.0;
    }
    u * r - 2.0 * s
}

/// zeta(k) - 1 for k = 2, 3, ...
const ZETA_M1: [f64; 27] = [
    0.6449340668482264,
    0.2020569031595943,
    0.08232323371113819,
    0.03692775514336993,
    0.01734306198444914,
    0.008349277381922827,
    0.00407735619794434,
    0.0020083928260822143,
    0.0009945751278180853,
    0.0004941886041194645,
    0.0002460865533080483,
    0.00012271334757848915,
    6.124813505870483e-05,
    3.058823630702049e-05,
    1.528225940865187e-05,
    7.637197637899763e-06,
    3.81729326499984e-06,
    1.908212716553939e-06,
    9.539620338727962e-07,
    4.769329867878064e-07,
    2.38450502727733e-07,
    1.1921992596531106e-07,
    5.960818905125948e-08,
    2.980350351465228e-08,
    1.4901554828365043e-08,
    7.45071178983543e-09,
    3.725334024788457e-09,
];
/// 1 - Euler's constant.
const ONE_MINUS_GAMMA: f64 = 0.422_784_335_098_467_14;

/// ln Gamma(2 + u) for |u| <= 1/2: DLMF 5.7.3 with ln(1+u) added.
fn ln_gamma_2p(u: f64) -> f64 {
    let s = ZETA_M1.iter().enumerate().rev().fold(0.0, |s, (i, z)| z / (i as f64 + 2.0) - u * s);
    u * (ONE_MINUS_GAMMA + u * s)
}

/// ln Gamma(1 + u) for -1/2 <= u <= 1/2.
fn ln_gamma_1p(u: f64) -> f64 {
    ln_gamma_2p(u) - u.ln_1p()
}

/// ln Gamma(x) for x > 0.
pub fn ln_gamma(x: f64) -> f64 {
    if !(x > 0.0) {
        return f64::NAN;
    }
    if x == f64::INFINITY {
        return x;
    }
    if x >= 10.0 {
        return (x - 0.5) * (x.ln() - 1.0) + (stirling_rest(x) + 0.5 * ((2.0 * PI).ln() - 1.0));
    }
    // (down to [3/2, 5/2], or up to [1/2, 3/2])
    let (mut y, mut f) = (x, 1.0);
    while y > 2.5 {
        y -= 1.0;
        f *= y;
    }
    if y >= 1.5 {
        return ln_gamma_2p(y - 2.0) + f.ln();
    }
    if y >= 0.5 {
        return ln_gamma_1p(y - 1.0);
    }
    ln_gamma_1p(y) - y.ln()
}

/// Gamma(a) for 0 < a < 10.
fn small_gamma(a: f64) -> f64 {
    let (mut y, mut f) = (a, 1.0);
    while y > 2.5 {
        y -= 1.0;
        f *= y;
    }
    while y < 1.5 {
        f /= y;
        y += 1.0;
    }
    f * ln_gamma_2p(y - 2.0).exp()
}

/// x^a e^-x / Gamma(a + 1) for a > 0, x > 0.
fn gamma_front(a: f64, x: f64) -> f64 {
    if a < 10.0 {
        if x > 2000.0 {
            return 0.0; // below 1e-800
        }
        // (e^-x in two factors, for it may underflow where the product doesn't)
        let half = (-0.5 * x).exp();
        return x.powf(a) * half * half / (a * small_gamma(a));
    }
    // x^a e^-x / (a^a e^-a) = exp(-a (u - ln(1+u))), u = x/a - 1; at small x/a the logarithm itself
    let e = if x < 0.5 * a { x - a - a * (x / a).ln() } else { a * u_minus_ln1p((x - a) / a) };
    (-e - stirling_rest(a)).exp() / (2.0 * PI * a).sqrt()
}

/// The incomplete gamma functions P(a, x) and Q(a, x) = 1 - P(a, x), a > 0, x >= 0.
///
/// P by its series of positive terms (DLMF 8.7.1); Q by the recurrence DLMF 8.8.6, whose terms are positive, down to
/// Q(c, x), 0 < c <= 1, which has a continued fraction; about 6 sqrt(a) terms where x is near a, fewer elsewhere.
pub fn gamma_pq(a: f64, x: f64) -> (f64, f64) {
    if !(a > 0.0 && a < f64::INFINITY && x >= 0.0) {
        return (f64::NAN, f64::NAN);
    }
    if x == 0.0 {
        return (0.0, 1.0);
    }
    if x == f64::INFINITY {
        return (1.0, 0.0);
    }
    if a <= 1.0 && x < 1.0 {
        return small_pq(a, x);
    }
    if a > 1e10 {
        return large_pq(a, x);
    }
    let front = gamma_front(a, x);
    if x < a {
        let (mut s, mut t, mut k) = (0.0, 1.0, a);
        while t > EPS * s {
            s += t;
            k += 1.0;
            t *= x / k;
        }
        let p = (front * s).min(1.0);
        return (p, 1.0 - p);
    }
    // w(c) = x^c e^-x / Gamma(c+1): Q(a) = w(a-1) + w(a-2) + ... + w(c) + Q(c), and w(a-1) = front a/x
    let (mut s, mut t, mut c) = (0.0, 1.0, a);
    while c > 1.0 && t > EPS * s {
        s += t;
        c -= 1.0;
        t *= c / x;
    }
    if c <= 1.0 {
        s += t * tail_fraction(c, x);
    }
    let q = (front * (a / x) * s).min(1.0);
    (1.0 - q, q)
}

/// P and Q for a > 1e10: DLMF 8.12.3, 8.12.4 with the first term of 8.12.7, c_0 = 1/u - 1/eta (8.12.9) = -1/3 + eta/12 - ...; the
/// next is below 1e-16 of the smaller tail.
fn large_pq(a: f64, x: f64) -> (f64, f64) {
    let u = (x - a) / a;
    if u.abs() > 1e-3 {
        return if u < 0.0 { (0.0, 1.0) } else { (1.0, 0.0) }; // the small one is below exp(-4900)
    }
    let half = u_minus_ln1p(u); // eta^2/2
    let eta = (2.0 * half).sqrt().copysign(u);
    let z = eta * a.sqrt();
    let c0 = -1.0 / 3.0 + eta * (1.0 / 12.0 - eta * (2.0 / 135.0));
    let more = (-a * half).exp() / (2.0 * PI * a).sqrt() * c0;
    (norm_sf(-z) - more, norm_sf(z) + more)
}

/// Q(c, x) / (x^(c-1) e^-x / Gamma(c)) for 0 < c <= 1, x >= 1: x/(x+1-c - 1(1-c)/(x+3-c - 2(2-c)/(x+5-c - ...))), the
/// even part of DLMF 8.9.2, from the last quotient to the first.
fn tail_fraction(c: f64, x: f64) -> f64 {
    // (its error falls like exp(-4 sqrt(n x)) at small x, 4 sqrt(110) = 42; at large x ten steps are more than enough)
    let n = (110.0 / x).ceil() as u32 + 10;
    let below = (1..=n).rev().map(f64::from).fold(0.0, |r, j| j * (j - c) / (x + 2.0 * j + 1.0 - c - r));
    x / (x + 1.0 - c - below)
}

/// P and Q for a <= 1, x < 1: DLMF 8.7.1's other series, P = x^a/Gamma(a+1) (1 - a z), with z > 0, so that Q keeps its
/// digits where P is nearly 1.
fn small_pq(a: f64, x: f64) -> (f64, f64) {
    // z = sum over k >= 1 of -(-x)^k / (k! (a+k)): alternating, its terms falling at least by half
    let (mut z, mut t, mut k) = (0.0, x, 1.0);
    while t.abs() > EPS * x {
        z += t / (a + k);
        k += 1.0;
        t *= -x / k;
    }
    let e = a * x.ln() - if a <= 0.5 { ln_gamma_1p(a) } else { ln_gamma_2p(a - 1.0) };
    let (power, gone) = (e.exp(), -e.exp_m1());
    (power * (1.0 - a * z), gone + power * a * z)
}

/// x^a y^b / B(a, b), y = 1 - x.
fn beta_front(a: f64, b: f64, x: f64, y: f64) -> f64 {
    if a > b {
        return beta_front(b, a, y, x);
    }
    // ln y, from the smaller of the two
    let ln = |v: f64, other: f64| if v > 0.5 { (-other).ln_1p() } else { v.ln() };
    if b < 10.0 {
        return x.powf(a) * (b * ln(y, x)).exp() * gamma_ratio(a, b);
    }
    let rest = stirling_rest(a + b) - stirling_rest(b);
    if a < 10.0 {
        // Gamma(a+b)/Gamma(b) = b^a (1+a/b)^(a+b-1/2) e^-a e^rest
        if x * b > 1e6 {
            return 0.0; // y^b <= exp(-x b)
        }
        let r = a / b;
        let half = (0.5 * (b * ln(y, x) - b * u_minus_ln1p(r) + (a - 0.5) * r.ln_1p() + rest)).exp();
        return (x * b).powf(a) * half * half / small_gamma(a);
    }
    // a ln(x(a+b)/a) + b ln(y(a+b)/b) = -(a (u - ln(1+u)) + b (v - ln(1+v))), since a u + b v = 0
    let d = x * b - y * a;
    let part = |v: f64, other: f64, c: f64, u: f64| if u < -0.5 { c * (u - ln(v, other) - ((a + b) / c).ln()) } else { c * u_minus_ln1p(u) };
    let e = part(x, y, a, d / a) + part(y, x, b, -d / b);
    (rest - stirling_rest(a) - e).exp() * (a / (2.0 * PI) * (b / (a + b))).sqrt()
}

/// 1/B(a, b) for a, b < 10.
fn gamma_ratio(a: f64, b: f64) -> f64 {
    let c = a + b;
    let (mut top, mut k) = (1.0, c);
    while k >= 10.0 {
        k -= 1.0;
        top *= k;
    }
    // (Gamma(c)/(Gamma(a) Gamma(b)) = ab/c Gamma(1+c)/(Gamma(1+a) Gamma(1+b)): no overflow at small a and b)
    if c < 0.5 {
        return a * (b / c) * (ln_gamma_1p(c) - ln_gamma_1p(a) - ln_gamma_1p(b)).exp();
    }
    top * small_gamma(k) / small_gamma(b) / small_gamma(a)
}

/// The incomplete beta functions I_x(a, b) and I_y(b, a) = 1 - I_x(a, b), for a, b > 0 and x + y = 1.
///
/// Both x and y are given, so that the one near 0 has all its digits.
pub fn beta_pq(a: f64, b: f64, x: f64, y: f64) -> (f64, f64) {
    if !(a > 0.0 && b > 0.0 && a < f64::INFINITY && b < f64::INFINITY && x >= 0.0 && y >= 0.0 && (x + y - 1.0).abs() < 1e-15) {
        return (f64::NAN, f64::NAN);
    }
    if x == 0.0 || y == 0.0 {
        return if x == 0.0 { (0.0, 1.0) } else { (1.0, 0.0) };
    }
    if x > (a + 1.0) / (a + b + 2.0) {
        let (q, p) = beta_low(b, a, y, x);
        return (p, q);
    }
    beta_low(a, b, x, y)
}

/// The same where x <= (a+1)/(a+b+2).
fn beta_low(a: f64, b: f64, x: f64, y: f64) -> (f64, f64) {
    if a <= 1.0 {
        return beta_small(a, b, x, y);
    }
    let front = beta_front(a, b, x, y) / a;
    let s = if x <= 0.9 {
        // DLMF 8.17.8: 1 + (a+b)/(a+1) x + (a+b)(a+b+1)/((a+1)(a+2)) x^2 + ...
        let (mut s, mut t, mut n) = (0.0, 1.0, 0.0);
        while t > EPS * s {
            s += t;
            t *= x * ((a + b + n) / (a + 1.0 + n));
            n += 1.0;
        }
        s
    } else {
        beta_fraction(a, b, x, y)
    };
    let p = (front * s).min(1.0);
    (p, 1.0 - p)
}

/// The even part of DLMF 8.17.22, 1/(b_0 + a_1/(b_1 + a_2/(b_2 + ...))), a_m = -d_(2m-1) d_(2m) and
/// b_m = 1 + d_(2m) + d_(2m+1), by Steed's algorithm (DLMF 3.10(iii)), for x <= (a+1)/(a+b+2).
///
/// b_m is written with y = 1 - x, which 1 + d_(2m) + d_(2m+1) would lose at x near 1:
/// b_m = y + x ((2m+1-b)/(c+1) + 2m(b-m)/((c-1)(c+1))), c = a + 2m.
fn beta_fraction(a: f64, b: f64, x: f64, y: f64) -> f64 {
    let mut d = 1.0 / (y + x * ((1.0 - b) / (a + 1.0)));
    let (mut step, mut value, mut m) = (d, d, 0.0);
    loop {
        m += 1.0;
        let c = a + 2.0 * m;
        let am = ((a + m - 1.0) / (c - 2.0)) * ((a + b + m - 1.0) / (c - 1.0)) * (m / (c - 1.0)) * ((b - m) / c) * x * x;
        let bm = y + x * ((2.0 * m + 1.0 - b) / (c + 1.0) + 2.0 * (m / (c - 1.0)) * ((b - m) / (c + 1.0)));
        let next = 1.0 / (bm + am * d);
        step *= -am * d * next; // b_m D_m - 1 = -a_m D_(m-1) D_m
        d = next;
        value += step;
        // (NaN ends it too)
        if !(step.abs() > EPS * value.abs()) {
            return value;
        }
    }
}

/// Both for a <= 1 and x <= (a+1)/(a+b+2) (so b x <= 2): the larger isn't taken from 1 to give the smaller, which may be
/// as small as a or b.
fn beta_small(a: f64, b: f64, x: f64, y: f64) -> (f64, f64) {
    // (1-t)^(b-1) as a binomial series, integrated term by term: I_x(a,b) = x^a/(a B(a,b)) (1 + a s),
    // s = sum over k >= 1 of (1-b)_k/k! x^k/(a+k)
    let (mut s, mut t, mut k) = (0.0, 1.0, 1.0);
    loop {
        t *= x * ((k - b) / k);
        s += t / (a + k);
        if t.abs() <= EPS * s.abs() || t == 0.0 {
            break;
        }
        k += 1.0;
    }
    // 1/(a B(a,b)) = Gamma(a+b)/Gamma(b)/Gamma(1+a)
    let ln_x = if x > 0.5 { (-y).ln_1p() } else { x.ln() };
    let e = a * ln_x + ln_gamma_step(a, b) - if a <= 0.5 { ln_gamma_1p(a) } else { ln_gamma_2p(a - 1.0) };
    let p = e.exp() * (1.0 + a * s);
    if p < 0.5 {
        return (p, 1.0 - p);
    }
    let q = -e.exp_m1() - e.exp() * a * s;
    (1.0 - q, q)
}

/// ln Gamma(a + b) - ln Gamma(b), 0 < a <= 1, with a small error relative to a too.
fn ln_gamma_step(a: f64, b: f64) -> f64 {
    let (mut c, mut s) = (b, 0.0);
    while c < 10.0 {
        s -= (a / c).ln_1p();
        c += 1.0;
    }
    // DLMF 5.11.1 at a+c and at c: c ln(1+r) - a = -c (r - ln(1+r)), r = a/c, and each power's difference by itself
    let r = a / c;
    let l = r.ln_1p();
    let mut power = 1.0 / c;
    let mut rest = 0.0;
    for (j, f) in STIRLING.iter().enumerate() {
        rest += f * power * (-(2.0 * j as f64 + 1.0) * l).exp_m1();
        power /= c * c;
    }
    s + a * c.ln() - c * u_minus_ln1p(r) + (a - 0.5) * l + rest
}

/// P(Z > z) for a standard normal Z.
pub fn norm_sf(z: f64) -> f64 {
    if z.is_nan() {
        return z;
    }
    let half = z * z * 0.5;
    if half == f64::INFINITY {
        return if z > 0.0 { 0.0 } else { 1.0 };
    }
    // (what z^2/2 was rounded by: Q changes by about that much of itself)
    let (p, q) = gamma_pq(0.5, half);
    if z > 0.0 { 0.5 * q * (1.0 - 0.5 * z.mul_add(z, -(z * z))) } else { 0.5 + 0.5 * p }
}

/// P(Z <= z) for a standard normal Z.
pub fn norm_cdf(z: f64) -> f64 {
    norm_sf(-z)
}

/// P(X > x) for X chi-square with df > 0 degrees of freedom.
pub fn chi2_sf(x: f64, df: f64) -> f64 {
    gamma_pq(0.5 * df, 0.5 * if x <= 0.0 { 0.0 } else { x }).1
}

/// P(X <= x) for X chi-square with df > 0 degrees of freedom.
pub fn chi2_cdf(x: f64, df: f64) -> f64 {
    gamma_pq(0.5 * df, 0.5 * if x <= 0.0 { 0.0 } else { x }).0
}

/// P(|T| > |t|) for Student's T with df > 0 degrees of freedom (infinity: the normal law).
pub fn t_two_sided(t: f64, df: f64) -> f64 {
    t_both(t.abs(), df).1
}

/// P(|T| <= t) and P(|T| > t), t >= 0.
fn t_both(t: f64, df: f64) -> (f64, f64) {
    if t.is_nan() || !(df > 0.0) {
        return (f64::NAN, f64::NAN);
    }
    if df == f64::INFINITY {
        return if t < 1e100 { (gamma_pq(0.5, 0.5 * t * t).0, 2.0 * norm_sf(t)) } else { (1.0, 0.0) };
    }
    let r = t / df * t;
    if r > 1e40 {
        // the first term of the series in df/t^2, (sqrt(df)/t)^df/((df/2) B(df/2, 1/2)); t^2 may overflow
        let a = 0.5 * df;
        let q = if a < 10.0 { gamma_ratio(a, 0.5) / a * (df.sqrt() / t).powf(df) } else { 0.0 };
        return (1.0 - q, q);
    }
    let (q, p) = beta_pq(0.5 * df, 0.5, 1.0 / (1.0 + r), r / (1.0 + r));
    (p, q)
}

/// P(T > t) for Student's T with df > 0 degrees of freedom.
pub fn t_sf(t: f64, df: f64) -> f64 {
    let both = t_two_sided(t, df);
    if t >= 0.0 { 0.5 * both } else { 1.0 - 0.5 * both }
}

/// P(T <= t) for Student's T with df > 0 degrees of freedom.
pub fn t_cdf(t: f64, df: f64) -> f64 {
    t_sf(-t, df)
}

/// P(F <= f) and P(F > f) for F with d1, d2 > 0 degrees of freedom (d2 may be infinite: chi-square/d1).
fn f_both(f: f64, d1: f64, d2: f64) -> (f64, f64) {
    if f.is_nan() || !(d1 > 0.0 && d2 > 0.0 && d1 < f64::INFINITY) {
        return (f64::NAN, f64::NAN);
    }
    if f <= 0.0 {
        return (0.0, 1.0);
    }
    if d2 == f64::INFINITY {
        return gamma_pq(0.5 * d1, 0.5 * d1 * f);
    }
    let r = d1 / d2 * f;
    if r == f64::INFINITY {
        return (1.0, 0.0);
    }
    beta_pq(0.5 * d1, 0.5 * d2, r / (1.0 + r), 1.0 / (1.0 + r))
}

/// P(F > f) for F with d1 > 0 and d2 > 0 degrees of freedom.
pub fn f_sf(f: f64, d1: f64, d2: f64) -> f64 {
    f_both(f, d1, d2).1
}

/// P(F <= f) for F with d1 > 0 and d2 > 0 degrees of freedom.
pub fn f_cdf(f: f64, d1: f64, d2: f64) -> f64 {
    f_both(f, d1, d2).0
}

#[cfg(test)]
mod tests {
    /// u - ln(1+u) by its power series where that is quick, and by the logarithm where that is good.
    #[test]
    fn u_minus_ln1p_keeps_its_digits() {
        for u in [1e-12f64, -3e-9, 1e-5, -1e-5, 0.003, -0.01] {
            let want = (2..12).rev().fold(0.0, |s, k| 1.0 / k as f64 - u * s) * u * u;
            assert!((super::u_minus_ln1p(u) / want - 1.0).abs() < 1e-15, "{u}");
        }
        for u in [0.29f64, -0.29, 0.31, -0.31, 3.0, -0.9] {
            assert!((super::u_minus_ln1p(u) / (u - u.ln_1p()) - 1.0).abs() < 1e-14, "{u}");
        }
    }
}
