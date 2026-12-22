//! The Gamma function and the upper incomplete Gamma function for complex
//! arguments, in double precision, as logarithms or scaled values, to avoid
//! over- and underflow from the size of Gamma at large imaginary parts
//! (|Gamma(1 + it)| is about e^(-pi |t| / 2)).  Inputs must be finite;
//! gamma_inc needs Re a >= -1000, Re z >= 0 and z != 0, and ln_gamma
//! returns None at its poles and for Re z < -1000.
//!
//! * `ln_gamma(z)`: Stirling's series (A&S 6.1.40) after shifting Re z up
//!   with Gamma(z + 1) = z Gamma(z).
//! * `gamma_inc(a, z)`: Gamma(a, z) = int_z^oo w^(a-1) e^(-w) dw for
//!   Re z >= 0, z != 0:
//!   - small |z|: Gamma(a) - gamma(a, z) with the series
//!     gamma(a, z) = z^a e^(-z) sum_k z^k / (a (a+1) ... (a+k)) (A&S 6.5.29);
//!   - small |z| and a within 1/4 of a pole -m of Gamma(a): the pole of
//!     Gamma(a) and the k = m term of gamma(a, z) cancel in closed form
//!     (below), which avoids subtracting the singular terms at and near
//!     a = 0, -1, ...;
//!   - otherwise Legendre's continued fraction (A&S 6.5.31), evaluated by
//!     the modified Lentz method.
//!
//! The error is measured against max(|Gamma(a)|, |Gamma(a, z)|) (against
//! |z^a e^(-z)| at the poles of Gamma(a)): the L-series divides each term
//! by Gamma(s), so that is what an error in one term costs, and Gamma(a, z)
//! itself can be near a zero.

use crate::complex::{scale2, C64};

/// ln 2 in two parts, the first with its low 21 bits zero (k LN2_HI is exact for |k| < 2^21).
const LN2_HI: f64 = 0.693_147_180_369_123_8;
const LN2_LO: f64 = 1.908_214_929_270_587_7e-10;

/// (1/2) ln(2 pi)
const HALF_LN_2PI: f64 = 0.918_938_533_204_672_8;
/// B_2k / (2k (2k - 1)) for k = 1..=10 (A&S 6.1.40)
const STIRLING: [f64; 10] = [
    1.0 / 12.0,
    -1.0 / 360.0,
    1.0 / 1260.0,
    -1.0 / 1680.0,
    1.0 / 1188.0,
    -691.0 / 360_360.0,
    1.0 / 156.0,
    -3617.0 / 122_400.0,
    43867.0 / 244_188.0,
    -174_611.0 / 125_400.0,
];
/// zeta(k) for k = 2..=12; larger k use 1 + 2^-k + ... + 5^-k (the rest is
/// below 6^-13 and is multiplied by |eps|^13 / 13 < 1e-9 where it is used)
const ZETA: [f64; 11] = [
    1.644_934_066_848_226_4,
    1.202_056_903_159_594_3,
    1.082_323_233_711_138_2,
    1.036_927_755_143_37,
    1.017_343_061_984_449,
    1.008_349_277_381_922_8,
    1.004_077_356_197_944_3,
    1.002_008_392_826_082_2,
    1.000_994_575_127_818_1,
    1.000_494_188_604_119_5,
    1.000_246_086_553_308,
];

/// Re z below which ln_gamma refuses (the shift would take too many steps).
pub const RE_MIN: f64 = -1000.0;

/// |z| from which Stirling's series is used: its first omitted term is below
/// |B_22| / (22 * 21 * 15^21) < 1e-23.
const STIRLING_FROM: f64 = 15.0;

/// A value m e^ln: ln carries the size and the phase, m is moderate.
#[derive(Clone, Copy, Debug)]
pub struct Scaled {
    pub ln: C64,
    pub m: C64,
}

impl Scaled {
    pub fn value(self) -> C64 {
        if self.ln.re.abs() < 700.0 || !self.ln.re.is_finite() {
            return self.m * self.ln.exp();
        }
        // (e^ln past the doubles: e^ln = 2^k e^r, |r| <= ln 2 / 2, the power
        // of two applied last, so that m e^ln is a double whenever it is one)
        let k = (self.ln.re / std::f64::consts::LN_2).round();
        let r = (self.ln.re - k * LN2_HI) - k * LN2_LO;
        let w = self.m * C64::new(r, self.ln.im).exp();
        let k = k.clamp(-5000.0, 5000.0) as i32;
        C64::new(scale2(w.re, k), scale2(w.im, k))
    }
}

/// A logarithm of Gamma(z) (a branch; exp of it is Gamma(z)); None at the
/// poles z = 0, -1, -2, ... and for Re z < RE_MIN or non-finite z.
pub fn ln_gamma(z: C64) -> Option<C64> {
    if !z.is_finite() || z.re < RE_MIN {
        return None;
    }
    if z.im == 0.0 && z.re <= 0.0 && z.re == z.re.round() {
        return None;
    }
    // shift: ln Gamma(z) = ln Gamma(z + n) - sum_{k<n} ln(z + k)
    let mut w = z;
    let mut shift = C64::ZERO;
    while w.re < 0.5 || w.abs() < STIRLING_FROM {
        shift = shift + w.ln();
        w = w + 1.0;
    }
    let r = w.recip();
    let r2 = r * r;
    let mut series = C64::ZERO;
    for &c in STIRLING.iter().rev() {
        series = series * r2 + c;
    }
    series = series * r;
    Some((w - 0.5) * w.ln() - w + HALF_LN_2PI + series - shift)
}

/// expm1(x) / x, with its limit 1 at 0.
fn expm1_over(x: C64) -> C64 {
    if x.abs() < 0.5 {
        // sum x^n / (n + 1)!
        let mut term = C64::ONE;
        let mut sum = C64::ONE;
        for n in 2..30 {
            term = term * x * (1.0 / n as f64);
            sum = sum + term;
            if term.abs() < 1e-18 * sum.abs() {
                break;
            }
        }
        sum
    } else {
        (x.exp() - 1.0) / x
    }
}

/// ln(1 + x) / x for |x| <= 1/4 (the series sum (-x)^n / (n + 1)).
fn ln1p_over(x: C64) -> C64 {
    let mut term = C64::ONE;
    let mut sum = C64::ONE;
    for n in 1..40 {
        term = -(term * x);
        let t = term * (1.0 / (n + 1) as f64);
        sum = sum + t;
        if t.abs() < 1e-18 * sum.abs() {
            break;
        }
    }
    sum
}

fn zeta(k: usize) -> f64 {
    if k <= 12 {
        ZETA[k - 2]
    } else {
        (1..=5).map(|n| (n as f64).powi(-(k as i32))).sum()
    }
}

/// Where to switch from the series to the continued fraction.  Measured
/// against mpmath on the rays the L-series uses (|arg z| = pi/2 - 3/|Im a|),
/// relative to max(|Gamma(a)|, |Gamma(a, z)|): at |z| = |a| both keep about
/// 5e-13 up to |Im a| = 1000; the continued fraction loses everything below
/// |z| = 0.85 |a| at Im a = 1000 (0.9 |a| is still 1e-7 there), and the
/// series loses from |z| = 1.1 |a|.  So the switch is at |z| = |a|, and at 2
/// for small |a| (the series' alternating terms lose at most e^2 there).
fn use_series(a: C64, z: C64) -> bool {
    let r = z.abs();
    r <= 2.0 || r <= a.abs()
}

/// Continued-fraction iterations allowed before giving up.
pub const CF_MAX_ITER: usize = 20_000;

/// Gamma(a, z) for Re z >= 0, z != 0, as a scaled value; an error for z
/// outside that half-plane, non-finite input, Re a < RE_MIN, or a
/// continued fraction that does not converge.
pub fn gamma_inc(a: C64, z: C64) -> Result<Scaled, String> {
    if !a.is_finite() || !z.is_finite() {
        return Err("gamma_inc: arguments must be finite".into());
    }
    if z.re < 0.0 || (z.re == 0.0 && z.im == 0.0) {
        return Err("gamma_inc: z must satisfy Re z >= 0 and z != 0".into());
    }
    if a.re < RE_MIN {
        return Err(format!("gamma_inc: Re a must be at least {}", RE_MIN));
    }
    if use_series(a, z) {
        let m = (-a.re).round();
        let (g, loss) = if m >= 0.0 && (a + m).abs() <= 0.25 {
            near_pole(a, m as usize, z)
        } else {
            series(a, z)?
        };
        // (with Re a < 0 the difference Gamma(a) - gamma(a, z) can cancel, or
        // the alternating sum can, far beyond the switch's measurements, which
        // were made at Re a = 1/2; there the continued fraction keeps its
        // digits down to |z| ~ 0.3 |a|: measured against mpmath at 2,448
        // points with -150 < Re a < 0, |Im a| < 60, Re z >= 0, worst 1.1e-12
        // with this rule, against 1.8e156 for the series alone; near a pole
        // the same, the sum past m alternating: Gamma(-171, 30) was
        // -8.7e-260 for +1.2e-268, Codex's #2367 review)
        if a.re < 0.0 && loss > SERIES_LOSS_MAX {
            if let Ok(c) = continued_fraction(a, z) {
                return Ok(c);
            }
        }
        return Ok(g);
    }
    continued_fraction(a, z)
}

/// The series' loss (its largest magnitude over its result's) past which a
/// Re a < 0 argument takes the continued fraction: about two digits of the
/// sixteen.
const SERIES_LOSS_MAX: f64 = 100.0;

/// Gamma(a) - gamma(a, z), gamma by A&S 6.5.29, with its loss: the largest
/// magnitude it subtracts (a term of the sum, carried into gamma, or Gamma(a)
/// itself) over the result's.
fn series(a: C64, z: C64) -> Result<(Scaled, f64), String> {
    let _phase = sagebrush_interrupt::enter("lfun.gamma_series");
    let lg = ln_gamma(a).ok_or("gamma_inc: Gamma(a) has a pole")?;
    let lz = z.ln();
    // sum_k z^k / (a)_(k+1)
    let mut term = a.recip();
    let mut sum = term;
    let mut big = term.abs();
    let mut k = 1.0;
    let za = z.abs();
    loop {
        term = term * z / (a + k);
        sum = sum + term;
        big = big.max(term.abs());
        // (only past the terms' turn: for Re a < 0 they shrink while |a + k| > |z|
        // with k < -Re a, then grow again near k = -Re a; from k > -Re a with
        // |a + k| > |z| they decrease for good)
        if k > -a.re && (a + k).abs() > za && term.abs() <= 1e-17 * sum.abs() {
            break;
        }
        k += 1.0;
        if k > 10_000.0 {
            return Err("gamma_inc: the series did not converge".into());
        }
        if (k as u64).is_multiple_of(256) {
            sagebrush_interrupt::check();
        }
    }
    let lgam = a * lz - z; // gamma(a, z) = e^lgam * sum
    let base = if lg.re >= lgam.re { lg } else { lgam };
    let (p, q) = ((lg - base).exp(), (lgam - base).exp() * sum);
    let m = p - q;
    let loss = p.abs().max(q.abs() * (big / sum.abs())) / m.abs();
    Ok((Scaled { ln: base, m }, loss))
}

/// Gamma(a, z) for a = -m + eps, |eps| <= 1/4, small |z|.  With
/// gamma(a, z) = z^a sum_k (-z)^k / (k! (a + k)) (A&S 6.5.4 and 6.5.29),
///   Gamma(a, z) = [Gamma(a) - (-1)^m z^eps / (m! eps)] - z^a sum_(k != m) ...
/// and, with P(eps) = prod_(j=1..m) (eps - j), Gamma(a) = Gamma(1+eps) / (eps P(eps)):
///   [..] = (g - p) / P(eps) - ln z * E(eps ln z) / P(0),
/// g = (Gamma(1 + eps) - 1) / eps, p = (P(eps)/P(0) - 1) / eps, E(x) = expm1(x)/x,
/// each computed without cancellation (ln Gamma(1 + eps) by A&S 6.1.33).
fn near_pole(a: C64, m: usize, z: C64) -> (Scaled, f64) {
    let eps = a + m as f64;
    // ln Gamma(1 + eps) / eps = -gamma + sum_(k>=2) (-1)^k zeta(k) eps^(k-1) / k
    let mut lg_over = C64::real(-std::f64::consts::EULER_GAMMA);
    let mut pw = C64::ONE; // eps^(k-1)
    for k in 2..60 {
        pw = pw * eps;
        let t = pw * (zeta(k) / k as f64);
        lg_over = if k % 2 == 0 { lg_over + t } else { lg_over - t };
        if t.abs() < 1e-18 {
            break;
        }
    }
    let g = lg_over * expm1_over(lg_over * eps);
    // ln(P(eps)/P(0)) / eps = sum_j ln(1 - eps/j) / eps = -sum_j (1/j) L(-eps/j)
    let mut lp_over = C64::ZERO;
    for j in 1..=m {
        let x = eps * (-1.0 / j as f64);
        lp_over = lp_over - ln1p_over(x) * (1.0 / j as f64);
    }
    let p = lp_over * expm1_over(lp_over * eps);
    let mut p0 = 1.0; // P(0) = (-1)^m m!
    for j in 1..=m {
        p0 *= -(j as f64);
    }
    let lz = z.ln();
    // (the bracket as b e^lb)
    let (bracket, lb) = if p0.is_finite() {
        let pe = (C64::ONE + eps * p) * p0; // P(eps)
        ((g - p) / pe - lz * expm1_over(eps * lz) * (1.0 / p0), 0.0)
    } else {
        // (m! past the doubles, m >= 171: 1/P(0) = (-1)^m e^(-ln m!), the
        // factor kept apart; m! overflowed to inf and 0 * inf made both parts
        // NaN, Gamma(-171, 1) among them: Codex audit A05-F1)
        let ln_fact: f64 = (2..=m).map(|j| (j as f64).ln()).sum();
        let sign = if m.is_multiple_of(2) { 1.0 } else { -1.0 };
        (((g - p) * (C64::ONE + eps * p).recip() - lz * expm1_over(eps * lz)) * sign, -ln_fact)
    };
    // z^a sum_(k != m) (-z)^k / (k! (a + k))
    let mut rest = C64::ZERO;
    let mut big = 0.0f64;
    let mut cut = false;
    let mut pk = C64::ONE; // (-z)^k / k!
    let mut k = 0usize;
    loop {
        if k != m {
            let t = pk / (a + k as f64);
            rest = rest + t;
            big = big.max(t.abs());
            if k > m && t.abs() <= 1e-17 * rest.abs().max(1e-300) {
                break;
            }
        }
        k += 1;
        pk = pk * (-z) * (1.0 / k as f64);
        if k > 400 {
            // (if the terms still matter past k = 400, as for z past about
            // 150, a sum cut short is no value at all, so its loss is
            // infinite: Gamma(-500.2, 350.14) came out e^-2593 for e^-3287;
            // for small z they are long negligible, whatever m)
            // (terms past the doubles, inf or NaN, are a cut sum too)
            cut = !pk.is_finite() || !big.is_finite() || pk.abs() > 1e-17 * big.max(rest.abs());
            break;
        }
    }
    // Gamma(a, z) = bracket - z^a rest, with its loss as series() measures it
    let lt = a * lz;
    if lb == 0.0 && lt.re.abs() < 600.0 {
        // (both terms doubles: as before, bit for bit)
        let t = lt.exp() * rest;
        let m_val = bracket - t;
        let loss = if cut { f64::INFINITY } else { bracket.abs().max(t.abs() * (big / rest.abs())) / m_val.abs() };
        return (Scaled { ln: C64::ZERO, m: m_val }, loss);
    }
    // (z^a, or the bracket's 1/m!, past the doubles: z^a = 2^1026 at
    // Gamma(-171, 2^-6), 4.1e306, which was NaN; both terms taken at the
    // larger one's scale)
    // (each term's own size folded into its scale first: rest alone can be
    // e^76 while z^a is e^-783, and the term, 1e-307, then cancelled against
    // a bracket of the same size unseen, Gamma(-170, 100) = 1.4e-386 coming
    // out 7.4e-308)
    // (x / |x| part by part: 1 / |x| overflowed for a subnormal bracket, and
    // Gamma(-170, 170) came out NaN, Codex's 2c7807a5 review)
    let unit = |x: C64, l: C64| {
        let r = x.abs();
        if r > 0.0 { (C64::new(x.re / r, x.im / r), l + r.ln()) } else { (x, l) }
    };
    let ((bn, lb), (rn, lt)) = (unit(bracket, C64::real(lb)), unit(rest, lt));
    let base = if lb.re >= lt.re { lb } else { lt };
    let (u, v) = (bn * (lb - base).exp(), rn * (lt - base).exp());
    let m_val = u - v;
    let loss = if cut { f64::INFINITY } else { u.abs().max(v.abs() * (big / rest.abs())) / m_val.abs() };
    (Scaled { ln: base, m: m_val }, loss)
}

/// Legendre's continued fraction (A&S 6.5.31):
///   Gamma(a, z) = e^(-z) z^a / (z + 1 - a - 1 (1 - a) / (z + 3 - a - 2 (2 - a) / (z + 5 - a - ...)))
/// by the modified Lentz method.
fn continued_fraction(a: C64, z: C64) -> Result<Scaled, String> {
    let _phase = sagebrush_interrupt::enter("lfun.gamma_cf");
    const TINY: f64 = 1e-300;
    let tiny = C64::real(TINY);
    let mut f = z + 1.0 - a;
    if f.abs() < TINY {
        f = tiny;
    }
    let mut c = f;
    let mut d = C64::ZERO;
    for k in 1..=CF_MAX_ITER {
        let kf = k as f64;
        let an = (a - kf) * kf; // -k (k - a)
        let bn = z + (2.0 * kf + 1.0) - a;
        d = bn + an * d;
        if d.abs() < TINY {
            d = tiny;
        }
        c = bn + an / c;
        if c.abs() < TINY {
            c = tiny;
        }
        d = d.recip();
        let delta = c * d;
        f = f * delta;
        let change = delta - 1.0;
        // Norm convergence alone can miss an imaginary correction when the
        // arguments are almost real, especially near an integer a where a
        // real numerator vanishes. Use the scale of the imaginary parts.
        let imag_scale = f.im.abs().max(a.im.abs()).max(z.im.abs());
        if change.abs() < 1e-16 && (f * change).im.abs() <= 8.0 * f64::EPSILON * imag_scale {
            return Ok(Scaled { ln: a * z.ln() - z, m: f.recip() });
        }
        // (every 32 steps: a sweep of inputs used by the L-series observed about 130 at its slowest sampled point)
        if k.is_multiple_of(32) {
            sagebrush_interrupt::check();
        }
    }
    Err("gamma_inc: the continued fraction did not converge".into())
}
