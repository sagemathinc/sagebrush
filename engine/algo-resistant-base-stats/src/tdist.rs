//! The tail of Student's t distribution and its inverse, for the critical values of Grubbs' and the generalized
//! ESD test.
//!
//! P(|T| > t) = I_x(nu/2, 1/2) with x = nu/(nu + t^2).  I is evaluated by its continued fraction (DLMF 8.17.22 and
//! 8.17.23) with Steed's algorithm (DLMF 3.10.16 and 3.10.17).

use crate::Error;

/// ln(Gamma(a + 1/2)/Gamma(a)) for a > 0, from Stirling's series (DLMF 5.11.1) after shifting a up to 20.
fn ln_gamma_half_ratio(mut a: f64) -> f64 {
    let mut shift = 0.0;
    while a < 20.0 {
        // Gamma(a + 1/2)/Gamma(a) = a/(a + 1/2) Gamma(a + 3/2)/Gamma(a + 1)
        shift += (a / (a + 0.5)).ln();
        a += 1.0;
    }
    // (the series' tail: B_2k/(2k(2k - 1) z^(2k - 1)), k = 1..5)
    let tail = |z: f64| {
        let w = 1.0 / (z * z);
        (1.0 / 12.0 - w * (1.0 / 360.0 - w * (1.0 / 1260.0 - w * (1.0 / 1680.0 - w / 1188.0)))) / z
    };
    shift + a * (0.5 / a).ln_1p() + 0.5 * a.ln() - 0.5 + (tail(a + 0.5) - tail(a))
}

/// The continued fraction of DLMF 8.17.22, by Steed's algorithm.
fn beta_fraction(x: f64, a: f64, b: f64) -> f64 {
    let (mut d, mut step, mut c) = (1.0f64, 1.0f64, 1.0f64);
    for j in 1..100_000u32 {
        let m = f64::from(j / 2);
        let e = if j % 2 == 0 {
            m * (b - m) * x / ((a + 2.0 * m - 1.0) * (a + 2.0 * m))
        } else {
            -(a + m) * (a + b + m) * x / ((a + 2.0 * m) * (a + 2.0 * m + 1.0))
        };
        let q = e.mul_add(d, 1.0);
        d = 1.0 / if q == 0.0 { f64::MIN_POSITIVE } else { q };
        step *= d - 1.0;
        c += step;
        if step.abs() <= 1e-17 * c.abs() {
            break;
        }
    }
    c
}

/// The same fraction over a, for b = 1/2, from its even part, 1/(beta_0 - alpha_1/(beta_1 - alpha_2/(beta_2 - ...)))
/// with beta_0 = 1 + d_1, beta_m = 1 + d_2m + d_2m+1 and alpha_m = d_2m-1 d_2m, again by Steed's algorithm.  Every beta
/// is written in y = 1 - x with positive terms only, so that nothing cancels when x is near 1.  For large a the betas
/// are of the size of 1/a: they are taken times a, the alphas times a^2, and both as products of quotients.
fn beta_fraction_even(x: f64, y: f64, a: f64) -> f64 {
    const B: f64 = 0.5;
    let mut d = 1.0 / ((1.0 - B + (a + B) * y) * (a / (a + 1.0)));
    let (mut step, mut c) = (d, d);
    for j in 1..100_000u32 {
        let m = f64::from(j);
        let k = a + 2.0 * m;
        let alpha = m * (m - B) * ((a + m - 1.0) / (k - 2.0)) * ((a + B + m - 1.0) / (k - 1.0)) * (a / (k - 1.0)) * (a / k) * x * x;
        let beta = (y * (a * (a + B + 2.0 * m - 1.0) + 2.0 * m * m - B) + a * (1.0 - B + 2.0 * m) + B + 2.0 * m * m - 1.0)
            / (k - 1.0) * (a / (k + 1.0));
        let q = beta - alpha * d;
        d = 1.0 / if q == 0.0 { f64::MIN_POSITIVE } else { q };
        step *= beta * d - 1.0;
        c += step;
        if step.abs() <= 1e-17 * c.abs() {
            break;
        }
    }
    c
}

/// ln of the density-like factor x^(nu/2) (1 - x)^(1/2)/B(nu/2, 1/2), and x and 1 - x.
fn factor(t: f64, nu: f64) -> (f64, f64, f64) {
    let r = t / nu.sqrt();
    let (x, y) = if r > 1e8 { (1.0 / r / r, 1.0) } else { (1.0 / (1.0 + r * r), r * r / (1.0 + r * r)) };
    let ln_x = if r > 1e8 { -2.0 * r.ln() } else { -(r * r).ln_1p() };
    // (Gamma(1/2) = sqrt(pi))
    let ln_inv_beta = ln_gamma_half_ratio(0.5 * nu) - 0.5 * std::f64::consts::PI.ln();
    (0.5 * nu * ln_x + 0.5 * y.ln() + ln_inv_beta, x, y)
}

/// (ln P, t times its derivative) for t > 0, with P = P(|T| > t), or P(|T| < t) for `inner`.
fn ln_law(t: f64, nu: f64, inner: bool) -> (f64, f64) {
    // (P differs from the normal law's by about t^4/(4 nu) of itself, and is 0 or 1 beyond t = 40: past 1e100 degrees of
    // freedom nothing changes)
    let nu = nu.min(1e100);
    let (lf, x, y) = factor(t, nu);
    let a = 0.5 * nu;
    // (DLMF 8.17.22 converges fast for x < (a + 1)/(a + b + 2); in y, which doesn't round to 0 as 1 - x does)
    let outside = y > 1.5 / (a + 2.5);
    let f = if outside { beta_fraction_even(x, y, a) } else { beta_fraction(y, 0.5, a) / 0.5 };
    // (dI_x/dx = x^(a-1) (1-x)^(b-1)/B, and x'(t) t = -2 x (1 - x): the slope is 2 e^lf/P, taken without the
    // difference of two logarithms where P = e^lf f, as they can be so large that it has no digits)
    let sign = if inner { 2.0 } else { -2.0 };
    let l = lf + f.ln();
    if outside == inner {
        let l = (-l.exp()).ln_1p();
        (l, sign * (lf - l).exp())
    } else {
        (l, sign / f)
    }
}

fn degrees(nu: f64) -> Result<(), Error> {
    if nu >= 1.0 && nu.is_finite() {
        Ok(())
    } else {
        Err(Error::Argument("the degrees of freedom must be at least 1"))
    }
}

/// P(|T| > |t|) for Student's t distribution with `nu >= 1` degrees of freedom.
pub fn t_two_sided(t: f64, nu: f64) -> Result<f64, Error> {
    degrees(nu)?;
    let t = t.abs();
    Ok(if t.is_nan() {
        f64::NAN
    } else if t == 0.0 {
        1.0
    } else if t.is_infinite() {
        0.0
    } else {
        ln_law(t, nu, false).0.exp().min(1.0)
    })
}

/// The t with P(T > t) = q, for 0 <= q <= 1/2 and `nu >= 1` degrees of freedom; infinite for q = 0 (and when t is
/// above the largest number).
pub fn t_upper_quantile(q: f64, nu: f64) -> Result<f64, Error> {
    degrees(nu)?;
    if !(0.0..=0.5).contains(&q) {
        return Err(Error::Argument("the tail probability must be between 0 and 1/2"));
    }
    if q == 0.0 {
        return Ok(f64::INFINITY);
    }
    if q == 0.5 {
        return Ok(0.0);
    }
    // (Newton on ln P against ln t, which is concave there, kept inside a bracket; near q = 1/2 on the probability
    // 1 - 2q between -t and t, which is exact)
    let inner = q > 0.25;
    let goal = if inner { (1.0 - 2.0 * q).ln() } else { q.ln() + std::f64::consts::LN_2 };
    let (mut lo, mut hi) = (-745.0f64, 709.7f64);
    if !inner && ln_law(hi.exp(), nu, false).0 > goal {
        return Ok(f64::INFINITY);
    }
    // (from t^2/2 = -ln P, the normal law's tail but for a factor, or t = P: from far outside a step is only 1/2)
    let mut u = if inner { goal } else { 0.5 * (-2.0 * goal).ln() };
    for _ in 0..200 {
        let (l, slope) = ln_law(u.exp(), nu, inner);
        let g = l - goal;
        if g == 0.0 {
            break;
        }
        if (g > 0.0) != inner {
            lo = u;
        } else {
            hi = u;
        }
        let mut next = u - g / slope;
        if !(next > lo && next < hi) {
            next = 0.5 * (lo + hi);
        }
        let done = (next - u).abs() <= 2e-16 * u.abs().max(1.0);
        u = next;
        if done {
            break;
        }
    }
    Ok(u.exp())
}
