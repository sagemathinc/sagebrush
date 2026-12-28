//! Bessel functions of the first kind of real order, their zeros, and ratios of gamma functions.
//! Formulas: DLMF 10.2.2 (series), 10.6.1 (recurrence), 10.17.3 (Hankel's expansion),
//! 10.23.15 (Neumann's series), 5.11.1 (Stirling).

use crate::error::{poll, Cancel, Error};
use std::f64::consts::{FRAC_PI_2, PI};

/// Largest order of `bessel_j`.
pub const NU_MAX: f64 = 1000.0;

/// Stirling's correction `ln Gamma(z) - ((z-1/2) ln z - z + ln(2 pi)/2)` in powers of `1/z`:
/// `B_2k / (2k (2k-1))`, DLMF 5.11.1.
const STIRLING: [f64; 8] = [
    1.0 / 12.0,
    -1.0 / 360.0,
    1.0 / 1260.0,
    -1.0 / 1680.0,
    1.0 / 1188.0,
    -691.0 / 360360.0,
    1.0 / 156.0,
    -3617.0 / 122400.0,
];

/// Gamma(z) for `0 < z <= 170` (relative error a few units in the last place).
fn gamma_pos(z: f64) -> f64 {
    let (mut z, mut p) = (z, 1.0);
    while z < 12.0 {
        p *= z;
        z += 1.0;
    }
    let w = 1.0 / (z * z);
    let c = STIRLING.iter().rev().fold(0.0, |s, a| s * w + a) / z;
    // z^(z-1/2) in two halves: no overflow up to z = 170
    let h = z.powf(0.5 * z - 0.25);
    (2.0 * PI).sqrt() * h * (-z).exp() * h * c.exp() / p
}

/// ln Gamma(z), z > 0.
fn ln_gamma_pos(z: f64) -> f64 {
    if z < 100.0 {
        return gamma_pos(z).ln();
    }
    let w = 1.0 / (z * z);
    let c = STIRLING.iter().rev().fold(0.0, |s, a| s * w + a) / z;
    (z - 0.5) * z.ln() - z + 0.5 * (2.0 * PI).ln() + c
}

pub(crate) fn check_order(nu: f64) -> Result<(), Error> {
    if !nu.is_finite() {
        return Err(Error::NonFinite);
    }
    if !(-0.5..=NU_MAX).contains(&nu) {
        return Err(Error::Domain("order must lie in [-1/2, 1000]"));
    }
    Ok(())
}

/// `J_nu(x)` for `-1/2 <= nu <= 1000` and finite `x >= 0`. Infinite at `x = 0` for `nu < 0` (an error).
pub fn bessel_j(nu: f64, x: f64) -> Result<f64, Error> {
    check_order(nu)?;
    if !x.is_finite() {
        return Err(Error::NonFinite);
    }
    if x < 0.0 {
        return Err(Error::Domain("argument of the Bessel function must be >= 0"));
    }
    if x == 0.0 && nu < 0.0 {
        return Err(Error::Domain("J_nu(0) is infinite for nu < 0"));
    }
    Ok(jv(nu, x))
}

/// 1 / (2^mu Gamma(mu+1)): the coefficient of `x^mu` at the origin.
pub(crate) fn leading_coefficient(mu: f64) -> f64 {
    if mu < 150.0 {
        (-mu).exp2() / gamma_pos(mu + 1.0)
    } else {
        (-mu * std::f64::consts::LN_2 - ln_gamma_pos(mu + 1.0)).exp()
    }
}

/// As `bessel_j` without the checks; for `-1/2 <= nu <= 1001`.
pub(crate) fn jv(nu: f64, x: f64) -> f64 {
    if x == 0.0 {
        return if nu == 0.0 { 1.0 } else { 0.0 };
    }
    if nu == 0.5 {
        return envelope(x) * x.sin();
    }
    if nu == -0.5 {
        return envelope(x) * x.cos();
    }
    if x * x <= 4.0 * (nu + 1.0) {
        return series(nu, x);
    }
    if x >= 25.0 && x >= 0.5 * nu * nu {
        return hankel_expansion(nu, x);
    }
    // nu = mu + n with mu in [0, 1), or mu = nu if nu < 0
    let n = if nu < 0.0 { 0.0 } else { nu.floor() };
    let mu = nu - n;
    let n = n as usize;
    if x >= 25.0 && nu <= x {
        return pair_upward(mu, n, x);
    }
    miller(mu, n, x)
}

/// `sqrt(2/(pi x))`; `x pi/2` may overflow.
fn envelope(x: f64) -> f64 {
    (FRAC_PI_2.sqrt() * x.sqrt()).recip()
}

fn series(nu: f64, x: f64) -> f64 {
    let q = -0.25 * x * x;
    let (mut t, mut s) = (1.0, 1.0);
    for k in 1..60 {
        let k = f64::from(k);
        t *= q / (k * (nu + k));
        s += t;
        if t.abs() < 1e-18 {
            break;
        }
    }
    let lead = if nu < 100.0 {
        // x may be tiny and nu large: powf underflows to 0 correctly; x/2 would be 0 for the smallest x
        x.powf(nu) * (-nu).exp2() / gamma_pos(nu + 1.0)
    } else {
        (nu * (0.5 * x).ln() - ln_gamma_pos(nu + 1.0)).exp()
    };
    lead * s
}

fn hankel_expansion(nu: f64, x: f64) -> f64 {
    let m = 4.0 * nu * nu;
    let (mut p, mut q, mut t) = (1.0, 0.0, 1.0_f64);
    for k in 1..200 {
        let odd = f64::from(2 * k - 1);
        let next = t * (m - odd * odd) / (f64::from(k) * 8.0 * x);
        // the expansion diverges in the end: stop at its smallest term
        if next == 0.0 || (next.abs() > t.abs() && odd > 2.0 * nu) {
            break;
        }
        t = next;
        match k % 4 {
            1 => q += t,
            2 => p -= t,
            3 => q -= t,
            _ => p += t,
        }
        if t.abs() < 1e-18 {
            break;
        }
    }
    // cos(x - phi), sin(x - phi), phi = (nu/2 + 1/4) pi, reduced by its period 2 pi
    let turns = (0.25 * nu + 0.125).fract();
    let (sf, cf) = (2.0 * PI * turns).sin_cos();
    let (sx, cx) = x.sin_cos();
    let c = cx * cf + sx * sf;
    let s = sx * cf - cx * sf;
    envelope(x) * (p * c - q * s)
}

/// `J_(mu+n)(x)` upward from Hankel's expansion; stable for `mu + n <= x`.
fn pair_upward(mu: f64, n: usize, x: f64) -> f64 {
    let mut a = hankel_expansion(mu, x);
    if n == 0 {
        return a;
    }
    let mut b = hankel_expansion(mu + 1.0, x);
    for i in 1..n {
        let c = 2.0 * (mu + i as f64) / x * b - a;
        a = b;
        b = c;
    }
    b
}

fn miller(mu: f64, n: usize, x: f64) -> f64 {
    let extra = 40.0 + 16.0 * (0.5 * x).cbrt();
    let top = (n as f64).max(x) + extra;
    let top = 2 * ((0.5 * top) as usize + 1);
    let neumann = x < 25.0;
    // weights (mu+2k) Gamma(mu+k)/k!, k = top/2 .. 0, made downward
    let mut g = 1.0; // Gamma(mu+k)/k! divided by its value at k = top/2
    let (mut hi, mut lo) = (0.0, 1e-280_f64); // J_(top+1), J_top
    let mut sum = 0.0;
    let mut want = 0.0;
    let mut first = 0.0;
    for j in (0..=top).rev() {
        if j == n {
            want = lo;
        }
        if j == 1 {
            first = lo;
        }
        if neumann && j % 2 == 0 {
            let k = j / 2;
            if k > 0 {
                sum += (mu + j as f64) * g * lo;
                // Gamma(mu+k-1)/(k-1)! = Gamma(mu+k)/k! * k/(mu+k-1), used only for k-1 >= 1
                if k > 1 {
                    g *= k as f64 / (mu + k as f64 - 1.0);
                }
            } else {
                // term k = 0 is Gamma(mu+1) J_mu; g = Gamma(mu+1)/1! in the same scale
                sum += g * lo;
            }
        }
        if j == 0 {
            break;
        }
        let next = 2.0 * (mu + j as f64) / x * lo - hi;
        hi = lo;
        lo = next;
        if lo.abs() > 1e250 {
            for v in [&mut hi, &mut lo, &mut sum, &mut want, &mut first] {
                *v *= 1e-250;
            }
        }
    }
    if neumann {
        // Gamma(mu+k)/k! at k = top/2 relative to Gamma(mu+1): g was divided by it; undo by scaling with Gamma(mu+1)/g
        let scale = (0.5 * x).powf(mu) * g / gamma_pos(mu + 1.0);
        want / sum * scale
    } else {
        // normalise by the larger of J_mu, J_(mu+1): they have no common zero
        let (a, b) = (hankel_expansion(mu, x), hankel_expansion(mu + 1.0, x));
        if a.abs() >= b.abs() {
            want / lo * a
        } else {
            want / first * b
        }
    }
}

/// The first `n` positive zeros of `J_nu`, increasing, none skipped (SPEC.md section 2).
pub fn bessel_zeros(nu: f64, n: usize, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
    check_order(nu)?;
    let mut z = Vec::new();
    extend_zeros(nu, &mut z, n, cancel)?;
    Ok(z)
}

/// Lengthen the list of the first zeros to `n`.
pub(crate) fn extend_zeros(nu: f64, z: &mut Vec<f64>, n: usize, cancel: Cancel<'_>) -> Result<(), Error> {
    while z.len() < n {
        if z.len() % 64 == 0 {
            poll(cancel)?;
        }
        // J_nu has the sign `sign` from the last zero to the next one
        let sign = if z.len() % 2 == 0 { 1.0 } else { -1.0 };
        let mut lo = match z.last() {
            // below the next zero (SPEC.md section 2); pi itself is no lower bound once it is rounded
            Some(&l) => l + if nu > 0.5 { 3.1 } else { 2.99 },
            None => nu.max(1.5),
        };
        let mut hi = lo;
        // the first zero is below nu + 1.9 nu^(1/3) + 3, a gap below 3 pi: 400 steps are ample
        let mut found = false;
        for _ in 0..400 {
            hi = lo + 1.5;
            if sign * jv(nu, hi) <= 0.0 {
                found = true;
                break;
            }
            lo = hi;
        }
        if !found {
            return Err(Error::Domain("a zero of the Bessel function was not found"));
        }
        z.push(refine_zero(nu, lo, hi, sign));
    }
    Ok(())
}

/// Newton's method kept inside a bracket: `sign J(lo) >= 0 >= sign J(hi)`.
fn refine_zero(nu: f64, mut lo: f64, mut hi: f64, sign: f64) -> f64 {
    let mut x = 0.5 * (lo + hi);
    for _ in 0..80 {
        let j = jv(nu, x);
        if j == 0.0 {
            return x;
        }
        if sign * j > 0.0 {
            lo = x;
        } else {
            hi = x;
        }
        let d = nu / x * j - jv(nu + 1.0, x);
        let mut next = x - j / d;
        if !(next > lo && next < hi) {
            // rounding at the end of the iteration, or a bad step: bisect unless the step is negligible
            if (next - x).abs() <= 4.0 * f64::EPSILON * x {
                return x;
            }
            next = 0.5 * (lo + hi);
        }
        if (next - x).abs() <= 2.0 * f64::EPSILON * x {
            return next;
        }
        x = next;
    }
    x
}

/// Complex number as (re, im).
pub(crate) type C = (f64, f64);

/// `ln Gamma(z)` up to multiples of `2 pi i`, by Stirling's series after a shift to `Re z >= 12`.
/// `None` at a pole. `Re z >= -2000` is assumed.
fn ln_gamma(z: C) -> Option<C> {
    let (mut re, im) = z;
    let (mut lr, mut li) = (0.0, 0.0);
    // the product of the skipped factors, its logarithm taken before it can overflow (each factor is below 1e9)
    let (mut pr, mut pi) = (1.0_f64, 0.0_f64);
    while re < 12.0 {
        if re == 0.0 && im == 0.0 {
            return None;
        }
        (pr, pi) = (pr * re - pi * im, pr * im + pi * re);
        let size = pr.abs() + pi.abs();
        if !(1e-100..1e100).contains(&size) {
            lr += pr.hypot(pi).ln();
            li += pi.atan2(pr);
            (pr, pi) = (1.0, 0.0);
        }
        re += 1.0;
    }
    lr += pr.hypot(pi).ln();
    li += pi.atan2(pr);
    let (a, th) = (re.hypot(im).ln(), im.atan2(re));
    // 1/z and 1/z^2
    let n = re * re + im * im;
    let (ir, ii) = (re / n, -im / n);
    let (wr, wi) = (ir * ir - ii * ii, 2.0 * ir * ii);
    let (mut cr, mut ci) = (0.0, 0.0);
    for s in STIRLING.iter().rev() {
        let t = cr * wr - ci * wi + s;
        ci = cr * wi + ci * wr;
        cr = t;
    }
    let (cr, ci) = (cr * ir - ci * ii, cr * ii + ci * ir);
    Some((
        (re - 0.5) * a - im * th - re + 0.5 * (2.0 * PI).ln() + cr - lr,
        (re - 0.5) * th + im * a - im + ci - li,
    ))
}

/// `U_mu(q + i y) = 2^(q+iy) Gamma((mu+1+q+iy)/2) / Gamma((mu+1-q-iy)/2)` as (ln modulus, phase) without the
/// phase `y ln 2`, which the caller joins with its own multiple of `y`. `Ok(None)`: the value is zero. `Err(Singular)`: a pole.
pub(crate) fn hankel_multiplier(mu: f64, q: f64, y: f64) -> Result<Option<C>, Error> {
    let top = ln_gamma((0.5 * (mu + 1.0 + q), 0.5 * y)).ok_or(Error::Singular)?;
    // the conjugate of the denominator's argument: Gamma(conj z) = conj Gamma(z)
    let Some(bot) = ln_gamma((0.5 * (mu + 1.0 - q), 0.5 * y)) else {
        return Ok(None);
    };
    let ln2 = std::f64::consts::LN_2;
    // for q = 0 both moduli are equal and cancel exactly
    Ok(Some((q * ln2 + top.0 - bot.0, top.1 + bot.1)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gamma_values() {
        // mpmath, 20 digits
        for (z, g) in [(0.5, 1.7724538509055160273), (1.0, 1.0), (4.5, 11.631728396567448929), (101.0, 9.3326215443944152682e157)] {
            assert!((gamma_pos(z) / g - 1.0).abs() < 4e-15, "{z}");
            assert!((ln_gamma_pos(z) - f64::ln(g)).abs() < 1e-13 * (1.0 + f64::ln(g).abs()));
        }
    }
}
