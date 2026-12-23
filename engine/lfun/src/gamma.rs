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
//!   - otherwise Legendre's continued fraction (A&S 6.5.31, DLMF 8.9.2):
//!     a forward pass finds how many terms are needed, a backward one gives
//!     the value (PROVENANCE.md).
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
pub const CF_MAX_ITER: usize = 40_000;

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

/// Gamma(a, z) = exp(ln) * m with ln = a ln z - z and m = F(a, z), by Legendre's continued fraction (DLMF 8.9.2,
/// A&S 6.5.31), for Re z >= 0, z != 0:
///     F = 1/(b_0 - c_1/(b_1 - c_2/(b_2 - ...))),   b_n = z + 2n + 1 - a,   c_n = n (n - a).
/// A forward pass finds how many terms N are needed, a backward pass from b_N gives the value.
/// Where the convergents settle on another function before they go on to F see late_convergence.
fn continued_fraction(a: C64, z: C64) -> Result<Scaled, String> {
    let _phase = sagebrush_interrupt::enter("lfun.gamma_cf");
    let fail = || Err("gamma_inc: the continued fraction did not converge".into());

    // With a power of two h the fraction for F/h has b_n = h z - h a + (2n + 1) h and c_n = (n h)(n h - h a). h = 1 but
    // for huge arguments, where it keeps the products below finite.
    let size = z.re.abs().max(z.im.abs()).max(a.re.abs()).max(a.im.abs());
    if !(size < f64::INFINITY) {
        return fail();
    }
    let ln_front = a * z.ln() - z;
    if !ln_front.is_finite() {
        return fail();
    }
    let h = if size < 1e12 {
        1.0
    } else {
        f64::from_bits((2046 - (size.to_bits() >> 52)).max(1) << 52)
    };
    let (ha, hz) = (a * h, z * h);
    let w = hz - ha;
    let b = |n: usize| C64::new(w.re + (2 * n + 1) as f64 * h, w.im);
    // c_n q
    let c_times = |n: usize, q: C64| {
        let t = n as f64 * h;
        let (re, im) = (t * (t - ha.re), t * ha.im);
        C64::new(re * q.re + im * q.im, re * q.im - im * q.re)
    };
    let norm = |v: C64| v.re * v.re + v.im * v.im;

    // The fixed points of r = b_n - c_n/r are (B +- s)/2 with s^2 = (z - a)^2 + 4 n z, B = z - a + 2n, up to O(1). The
    // convergents start out along s = z - a, and F belongs to s ~ 2 sqrt(n z), n -> oo. If continuing the first leads to
    // the negative of the second, that is if Re((z - a) conj sqrt z) < 0 (n z runs along a ray), the convergents first
    // come near F - G, G = Gamma(a) z^(-a) e^z, and only later go to F. That matters unless G is negligible, by Stirling.
    let root = C64::new(hz.re + hz.abs(), hz.im); // a positive multiple of sqrt z
    if w.re * root.re + w.im * root.im <= 0.0 {
        let ln_g = (ha * (ha.ln() - hz.ln() - C64::ONE) + hz).re / h + 0.92 - 0.5 * (ha.abs() / h).ln()
            + (w.abs() / h + 1.0).ln();
        if !(ln_g < -37.5) {
            return match late_convergence(ha, hz, h, ln_g.max(0.0)) {
                Some(m) if m.is_finite() => Ok(Scaled { ln: ln_front, m }),
                _ => fail(),
            };
        }
    }

    // Forward: A_n = b_n A_(n-1) - c_n A_(n-2), A_(-1) = 0, A_0 = 1 (the numerators of the convergents, DLMF 3.10.5)
    // and P_n = c_1 ... c_n. Step n changes 1/F by -P_n/(A_(n-1) A_n) (determinant formula). Every block of terms is
    // followed by the division of (A_(n-1), A_n) by A_n and of P_n by A_n^2, which changes no such quotient.
    let (mut p, mut q, mut prod) = (C64::ZERO, C64::ONE, C64::ONE);
    let mut n = 0;
    // |1/F| is about |w + 1|, or sqrt|z| where that is small; checked at the end against the value itself.
    let mut tol = 1e-17 * (0.5 * w.re.abs().max(w.im.abs())).max(0.5 * (size * h).sqrt() * h.sqrt());
    let im_scale = ha.im.abs().max(hz.im.abs());
    loop {
        let tail = loop {
            if n >= CF_MAX_ITER {
                return fail();
            }
            let end = if n < 8 { n + 4 } else { n + 8 };
            while n < end {
                n += 1;
                let next = b(n) * q - c_times(n, p);
                p = q;
                q = next;
                prod = c_times(n, prod);
            }
            if n % 32 == 0 {
                sagebrush_interrupt::check();
            }
            if norm(q) == 0.0 {
                continue;
            }
            let s = q.recip();
            p = p * s;
            q = C64::ONE;
            prod = prod * s * s;
            if prod.re == 0.0 && prod.im == 0.0 {
                break C64::ZERO; // c_m = 0: the fraction ends
            }
            // What follows changes 1/F by -(P_n/(A_(n-1) A_n)) T/(A_n/A_(n-1) - T), T = c_(n+1)/(b_(n+1) - ...), exactly.
            // With A_(n+1)/A_n = b_(n+1) - y, y = c_(n+1) A_(n-1)/A_n, for the denominator of T that is
            // P_n c_(n+1)/(b_(n+1) - 2 y).
            let den = b(n + 1) - c_times(n + 1, p) * 2.0;
            let next = c_times(n + 1, prod);
            if norm(prod) <= tol * tol * norm(p) && norm(next) <= tol * tol * norm(den) {
                let tail = next * den.recip();
                if tail.im.abs() <= 1e-17 * im_scale {
                    break tail;
                }
            }
        };

        // Backward: Q_N = b_N, Q_(N+1) = 1, Q_(k-1) = b_(k-1) Q_k - c_k Q_(k+1), so that Q_k/Q_(k+1) is the tail
        // b_k - c_(k+1)/(b_(k+1) - ...). Each block is followed by the division of the pair by Q_k.
        let (mut k, mut u, mut v) = (n, C64::ONE, b(n));
        while k > 1 {
            let stop = if k > 8 { (k - 1) / 8 * 8 } else { 1 };
            while k > stop {
                let next = b(k - 1) * v - c_times(k, u);
                u = v;
                v = next;
                k -= 1;
            }
            u = u * v.recip();
            v = C64::ONE;
            if k % 32 == 0 {
                sagebrush_interrupt::check();
            }
        }
        // 1/F = b_0 - c_1 Q_2/Q_1
        let t = c_times(1, u);
        let inv = C64::new(w.re + (h - t.re), w.im - t.im);
        let bound = 2e-17 * inv.re.abs().max(inv.im.abs());
        if tail.re.abs().max(tail.im.abs()) <= bound {
            let m = inv.recip() * h;
            if !m.is_finite() {
                return fail();
            }
            return Ok(Scaled { ln: ln_front, m });
        }
        if !(bound > 0.0) {
            return fail();
        }
        tol = 0.5 * bound;
    }
}

/// An unevaluated sum of two f64, and what the recurrence needs of its arithmetic: the exact sum (Knuth's) and product
/// (Dekker's, Numer. Math. 18, 1971) of two f64, and the sum and product of pairs made of them. add and mul were
/// written without a source open and compared afterwards with Joldes, Muller and Popescu (ACM TOMS 44(2), 2017,
/// hal-01351529v3): they take the steps of its Algorithms 6 and 10 (Dekker's mul2), with the exact sum where those use
/// the shorter one for ordered terms, so its bounds hold: relative errors below 3 u^2 + 13 u^3 and 7 u^2, u = 2^-53.
#[derive(Clone, Copy)]
struct Twofold(f64, f64);

impl Twofold {
    #[inline(always)]
    fn sum(a: f64, b: f64) -> Twofold {
        let s = a + b;
        let t = s - a;
        Twofold(s, (a - (s - t)) + (b - t))
    }
    #[inline(always)]
    fn prod(a: f64, b: f64) -> Twofold {
        let halves = |x: f64| {
            let t = 134217729.0 * x;
            let hi = t - (t - x);
            (hi, x - hi)
        };
        let ((a1, a0), (b1, b0)) = (halves(a), halves(b));
        let p = a * b;
        Twofold(p, ((a1 * b1 - p) + a1 * b0 + a0 * b1) + a0 * b0)
    }
    #[inline(always)]
    fn add(self, o: Twofold) -> Twofold {
        let (s, t) = (Twofold::sum(self.0, o.0), Twofold::sum(self.1, o.1));
        let u = Twofold::sum(s.0, s.1 + t.0);
        Twofold::sum(u.0, u.1 + t.1)
    }
    #[inline(always)]
    fn mul(self, o: Twofold) -> Twofold {
        let p = Twofold::prod(self.0, o.0);
        Twofold::sum(p.0, p.1 + (self.0 * o.1 + self.1 * o.0))
    }
    #[inline(always)]
    fn scale(self, s: f64) -> Twofold {
        Twofold(self.0 * s, self.1 * s) // s a power of two, or -1
    }
}

/// F(a, z) (h, ha = h a, hz = h z as in continued_fraction) where the terms of 1/F fall, rise again, and fall at last.
/// The same two passes in double-double arithmetic, since the rounding errors made at the least term grow with the
/// terms after it. If the terms fall below the rounding of an f64 before they rise, the convergents there are F - G to
/// full precision, and G = Gamma(a) z^(-a) e^z is added by Stirling's series (DLMF 5.11.1). None if neither works.
/// exp(ln_g) is about how much larger F may be than 1/(z - a + 1).
#[cold]
fn late_convergence(ha: C64, hz: C64, h: f64, ln_g: f64) -> Option<C64> {
    type Pair = (Twofold, Twofold);
    let w = (Twofold::sum(hz.re, -ha.re), Twofold::sum(hz.im, -ha.im));
    let mul = |x: Pair, y: Pair| -> Pair {
        (x.0.mul(y.0).add(x.1.mul(y.1).scale(-1.0)), x.0.mul(y.1).add(x.1.mul(y.0)))
    };
    let b = |n: usize| (w.0.add(Twofold((2 * n + 1) as f64 * h, 0.0)), w.1);
    let c = |n: usize| {
        let t = Twofold(n as f64 * h, 0.0);
        (Twofold::sum(t.0, -ha.re).mul(t), Twofold::prod(t.0, -ha.im))
    };
    // b x - c y
    let step = |b: Pair, x: Pair, c: Pair, y: Pair| -> Pair {
        let (s, t) = (mul(b, x), mul(c, y));
        (s.0.add(t.0.scale(-1.0)), s.1.add(t.1.scale(-1.0)))
    };
    let round = |x: Pair| C64::new(x.0 .0, x.1 .0);
    // a power of two that brings x near 1
    let unit = |x: C64| {
        let e = (x.re.abs().max(x.im.abs()).to_bits() >> 52).clamp(1, 2045);
        f64::from_bits((2046 - e) << 52)
    };
    let zero = Twofold(0.0, 0.0);
    let one = Twofold(1.0, 0.0);

    // Forward, as in continued_fraction, but with powers of two instead of the divisions.
    let (mut p, mut q, mut prod) = ((zero, zero), (one, zero), C64::ONE);
    let scale = (round(w).abs() + h) * (-ln_g).exp(); // about |1/F|
    let tol = 1e-18 * scale;
    let low = 6e-17 * (round(w).abs() + h);
    let im_scale = ha.im.abs().max(hz.im.abs());
    let root = C64::new(hz.re + hz.abs(), hz.im);
    let (mut least, mut loss) = (f64::INFINITY, 0.0f64);
    let mut n = 0;
    let tail = loop {
        if n >= CF_MAX_ITER {
            return None;
        }
        for _ in 0..4 {
            n += 1;
            let cn = c(n);
            let next = step(b(n), q, cn, p);
            p = q;
            q = next;
            prod = prod * round(cn);
        }
        if n % 32 == 0 {
            sagebrush_interrupt::check();
        }
        let s = unit(round(q));
        p = (p.0.scale(s), p.1.scale(s));
        q = (q.0.scale(s), q.1.scale(s));
        prod = prod * s * s;
        if prod.re == 0.0 && prod.im == 0.0 {
            break Some(C64::ZERO);
        }
        let (p1, b1) = (round(p) * round(q).recip(), round(b(n)));
        let term = prod * round(p).recip() * round(q).recip();
        // A rounding error at the least term reaches F multiplied by (later term)^2/(least term), and while the terms
        // rise, what the forward recurrence rounds grows against A_n like (term)/(least term).
        let size = term.abs();
        least = least.min(size);
        loss = loss.max(size * (size / least));
        if size > low {
            continue;
        }
        // The terms have fallen for good only if the root s with the larger |B + s| is the one that goes on to +2 sqrt(n z), and
        // the ratio r = A_n/A_(n-1) is by then near (B + s)/2, not near (B - s)/2.
        let (w1, t) = (round(w), n as f64 * h);
        let s = (w1 * w1 + hz * (4.0 * t)).ln();
        let s = (s * 0.5).exp();
        let s = if s.re * b1.re + s.im * b1.im < 0.0 { -s } else { s };
        let excess = p1.recip() * 2.0 - b1;
        if s.re * root.re + s.im * root.im <= 0.0 || s.re * excess.re + s.im * excess.im <= 0.0 {
            break None;
        }
        if size > tol {
            continue;
        }
        let c1 = round(c(n + 1));
        let y = c1 * p1;
        let tail = term * y * (round(b(n + 1)) - y * 2.0).recip();
        if tail.abs() <= 10.0 * tol && tail.im.abs() <= 1e-17 * im_scale {
            break Some(tail);
        }
    };

    // Backward, down to Q_0 and Q_1: F = Q_1/Q_0.
    let (mut u, mut v) = ((one, zero), b(n));
    for k in (1..=n).rev() {
        let next = step(b(k - 1), v, c(k), u);
        u = v;
        v = next;
        if k % 4 == 0 {
            let s = unit(round(v));
            u = (u.0.scale(s), u.1.scale(s));
            v = (v.0.scale(s), v.1.scale(s));
        }
        if k % 32 == 0 {
            sagebrush_interrupt::check();
        }
    }
    let r = round(v);
    let size = r.abs();
    let m = round(mul(u, (v.0, v.1.scale(-1.0)))) * (1.0 / size) * (1.0 / size) * h;
    match tail {
        Some(tail) => {
            let inv = size / round(u).abs(); // |1/F|
            (tail.abs() <= 3e-17 * inv && loss <= 3e16 * inv).then_some(m)
        }
        None => {
            // G = Gamma(a) z^(-a) e^z: its exponent is a (d - ln(1 + d)) but for Stirling's small terms, d = (z - a)/a,
            // by the series d^2/2 - d^3/3 + ... for small d; else it is a ln(a/z) + z - a, with an error of |a| 2^-52 or so
            let a = ha * (1.0 / h);
            let size = a.abs();
            let (r, d) = (a.recip(), round(w) * ha.recip());
            let near = d.abs() < 0.1;
            if size < 20.0 || (size > 1e5 && !near) {
                return None;
            }
            let main = if near {
                let mut sum = C64::ZERO;
                for k in (2..=19).rev() {
                    sum = sum * (-d) + C64::real(1.0 / k as f64);
                }
                a * d * d * sum
            } else {
                a * (ha * hz.recip()).ln() + (hz - ha) * (1.0 / h)
            };
            let r2 = r * r;
            let mut series = C64::real(-691.0 / 360360.0);
            for coeff in [1.0 / 1188.0, -1.0 / 1680.0, 1.0 / 1260.0, -1.0 / 360.0, 1.0 / 12.0] {
                series = series * r2 + C64::real(coeff);
            }
            let half_ln_2pi = 0.918_938_533_204_672_7;
            let ln_g = main - a.ln() * 0.5 + series * r + C64::real(half_ln_2pi);
            Some(m + ln_g.exp())
        }
    }
}
