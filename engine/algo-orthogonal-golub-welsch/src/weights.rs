//! The named weights: recurrence coefficients, factors and total masses in double-double arithmetic (SPEC.md, 2).
//! All formulas are checked in exact arithmetic by tools/formulas.py.

use crate::dd::Dw;
use crate::elem::{dw, ln, ln_gamma, sin_cos, LN2};
use crate::wide::Wide;
use crate::{fill, Error, Stop, Weight, MAX_JACOBI, MAX_PARAMETER};

/// A weight with its parameters shifted to the end of their range, where that is exact.
pub(crate) enum Class {
    /// (1-x)^s (1+x)^t: s + 1, t + 1
    Jacobi(Dw, Dw),
    /// s + 1
    Laguerre(Dw),
    /// s + 1/2
    Hermite(Dw),
    /// lambda, sin phi, cos phi
    Pollaczek(f64, Dw, Dw),
}

pub(crate) fn class(w: &Weight) -> Result<Class, Error> {
    let up_to = |most: f64, x: f64, end: f64| if x > end && x <= most { Ok(Dw::from_sum(x, -end)) } else { Err(Error::Parameter) };
    let over = |x: f64, end: f64| up_to(MAX_PARAMETER, x, end);
    Ok(match *w {
        Weight::Legendre => Class::Jacobi(dw(1.0), dw(1.0)),
        Weight::Chebyshev1 => Class::Jacobi(dw(0.5), dw(0.5)),
        Weight::Chebyshev2 => Class::Jacobi(dw(1.5), dw(1.5)),
        Weight::Jacobi { s, t } => Class::Jacobi(up_to(MAX_JACOBI, s, -1.0)?, up_to(MAX_JACOBI, t, -1.0)?),
        Weight::Gegenbauer { alpha } => {
            let s = up_to(MAX_JACOBI, alpha, -0.5)?;
            Class::Jacobi(s, s)
        }
        Weight::Laguerre { s } => Class::Laguerre(over(s, -1.0)?),
        Weight::Hermite { s } => Class::Hermite(over(s, -0.5)?),
        Weight::MeixnerPollaczek { lambda, phi } => {
            over(lambda, 0.0)?;
            if !(1.0e-60..=std::f64::consts::PI).contains(&phi) {
                return Err(Error::Parameter);
            }
            let (s, c) = sin_cos(phi);
            Class::Pollaczek(lambda, s, c)
        }
    })
}

impl Class {
    /// ln of the integral of the weight
    pub(crate) fn log_mass(&self) -> Dw {
        match self {
            // 2^(s+t+1) Gamma(s+1) Gamma(t+1) / Gamma(s+t+2)
            Class::Jacobi(s, t) => LN2 * (*s + *t - 1.0) + ln_gamma(*s) + ln_gamma(*t) - ln_gamma(*s + *t),
            Class::Laguerre(s) => ln_gamma(*s),
            Class::Hermite(s) => ln_gamma(*s),
            // Gamma(2 lambda) / (2 sin phi)^(2 lambda)
            Class::Pollaczek(l, s, _) => ln_gamma(dw(2.0 * l)) - ln(s.mul_pow2(1)) * (2.0 * l),
        }
    }

    /// is the measure symmetric about 0?
    pub(crate) fn symmetric(&self) -> bool {
        match self {
            Class::Jacobi(s, t) => s == t,
            Class::Laguerre(_) => false,
            Class::Hermite(_) => true,
            Class::Pollaczek(_, _, c) => *c == Dw::ZERO,
        }
    }

    /// (a_j, b_j), b_0 = 0 here: of the weights whose coefficients are rational in the parameters to 380 bits, otherwise to double-double
    pub(crate) fn coefficients(&self, n: usize, stop: Stop) -> Result<Vec<(Wide, Wide)>, Error> {
        let w = |x: usize| Wide::new(x as f64);
        let one = Wide::new(1.0);
        match self {
            Class::Jacobi(s, t) => {
                // S = s + 1, T = t + 1, q = S + T, c = 2j + s + t; differences word by word, as s and t can be 1e-300 apart
                let parts = |x: f64, y: f64, z: f64, u: f64| Wide::new(x).add(Wide::new(y)).add(Wide::new(z).add(Wide::new(u)));
                let dif = parts(t.hi, -s.hi, t.lo, -s.lo);
                let q2 = parts(s.hi, t.hi, -2.0, 0.0).add(parts(s.lo, t.lo, 0.0, 0.0)); // s + t
                let top = dif.mul(q2);
                let (sw, tw) = (Wide::from_dw(*s), Wide::from_dw(*t));
                let q = sw.add(tw);
                let coef = |j: usize| {
                    if j == 0 {
                        return (dif.div(q), Wide::ZERO);
                    }
                    let c = q.add(w(2 * j - 2));
                    let a = top.div(c.mul(c.add(w(2))));
                    let ends = sw.add(w(j - 1)).mul(tw.add(w(j - 1))).mul(w(4 * j));
                    // (for j = 1 the factors j + s + t and c - 1 are the same and can be 0)
                    let b = if j == 1 { ends.div(c.mul(c).mul(c.add(one))) } else { ends.mul(q2.add(w(j))).div(c.mul(c).mul(c.mul(c).sub(one))) };
                    (a, b)
                };
                fill(n, stop, coef)
            }
            Class::Laguerre(s) => {
                let s = Wide::from_dw(*s);
                fill(n, stop, |j| (s.add(w(2 * j)), if j == 0 { Wide::ZERO } else { s.add(w(j - 1)).mul(w(j)) }))
            }
            Class::Hermite(s) => {
                let s = Wide::from_dw(*s);
                fill(n, stop, |j| (Wide::ZERO, if j % 2 == 1 { s.add(w(j / 2)) } else { w(j).scale(-1) }))
            }
            Class::Pollaczek(l, s, c) => {
                let (cot, q) = (*c / *s, s.sqr().mul_pow2(2));
                let (cot, q, l) = (Wide::from_dw(cot), Wide::from_dw(q), Wide::new(*l));
                let a = |j: usize| cot.mul(l.add(w(j))).neg();
                let b = |j: usize| if j == 0 { Wide::ZERO } else { l.scale(1).add(w(j - 1)).mul(w(j)).div(q) };
                fill(n, stop, |j| (a(j), b(j)))
            }
        }
    }

    /// b_j, j >= 1, of a symmetric Jacobi or Hermite weight
    pub(crate) fn even_b(&self, j: usize) -> Dw {
        let x = j as f64;
        match self {
            Class::Jacobi(s, _) => {
                let u = s.mul_pow2(1);
                if j == 1 {
                    dw(1.0) / (u + 1.0)
                } else {
                    (u + (x - 2.0)) * x / ((u + (2.0 * x - 3.0)) * (u + (2.0 * x - 1.0)))
                }
            }
            Class::Hermite(s) if j % 2 == 1 => *s + ((j - 1) / 2) as f64,
            _ => dw(x * 0.5),
        }
    }
}

/// b_m of the Lobatto rule with m + 1 nodes and end points -1, 1 for (1-x^2)^(s-1). For m = 1 both nodes are prescribed and the value has
/// no influence (it is 0/0 for s = 1/2).
pub(crate) fn even_lobatto_b(s: Dw, m: usize) -> Dw {
    let (u, x) = (s.mul_pow2(1), m as f64);
    (u + (x - 2.0)) / (u + (2.0 * x - 3.0))
}

/// J + 1 = L L^T for the Jacobi weight, s and t shifted by 1
pub(crate) fn jacobi_factors(s: Dw, t: Dw, n: usize, stop: Stop) -> Result<(Vec<Dw>, Vec<Dw>), Error> {
    let q = s + t;
    let r = |j: usize| {
        let x = j as f64;
        if j == 0 {
            t.mul_pow2(1) / q
        } else {
            ((t + x) * (q + (x - 1.0))).mul_pow2(1) / ((q + (2.0 * x - 1.0)) * (q + 2.0 * x))
        }
    };
    let g = |j: usize| {
        let x = j as f64;
        if j == 0 {
            Dw::ZERO
        } else {
            (s + (x - 1.0)) * (2.0 * x) / ((q + (2.0 * x - 2.0)) * (q + (2.0 * x - 1.0)))
        }
    };
    Ok((fill(n, stop, r)?, fill(n, stop, g)?))
}

/// the last g of the Lobatto rule with m + 1 nodes and end points -1, 1
pub(crate) fn jacobi_lobatto_g(s: Dw, t: Dw, m: usize) -> Dw {
    let x = (m - 1) as f64;
    (s + x).mul_pow2(1) / (s + t + 2.0 * x)
}

pub(crate) fn laguerre_factors(s: Dw, n: usize, stop: Stop) -> Result<(Vec<Dw>, Vec<Dw>), Error> {
    Ok((fill(n, stop, |j| s + j as f64)?, fill(n, stop, |j| dw(j as f64))?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coefficients_have_all_digits() {
        // a_0 = (t - s) / (s + t + 2), a_1 = (t - s)(s + t) / ((s + t + 2)(s + t + 4)), b_1 = 4 (s + 1)(t + 1) / ((s + t + 2)^2 (s + t + 3))
        let w = Wide::new;
        for (x, y) in [(0.3, 1e-40), (0.3, 1234567.891), (1.7e-6, 7.7e9 + 0.1), (-0.123456789, 98765.4321), (0.1, 1e-9)] {
            let (s, t) = (w(x), w(y));
            let (d, q) = (t.sub(s), t.add(s));
            let c = class(&Weight::Jacobi { s: x, t: y }).unwrap().coefficients(2, &mut || false).unwrap();
            let q2 = q.add(w(2.0));
            let want = [d.div(q2), d.mul(q).div(q2.mul(q.add(w(4.0)))), w(4.0).mul(s.add(w(1.0))).mul(t.add(w(1.0))).div(q2.mul(q2).mul(q.add(w(3.0))))];
            for (x, y) in [c[0].0, c[1].0, c[1].1].into_iter().zip(want) {
                let e = x.sub(y);
                assert!(e.is_zero() || e.exponent() < y.exponent() - 370);
            }
        }
    }
}
