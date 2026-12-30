//! The series in double-double (SPEC.md, section 4).

use crate::dd::{ln_gamma, two_prod, Dd};
use crate::Error;
use std::sync::OnceLock;

/// log k! for k < 256, made once.
fn ln_factorial(k: f64) -> Dd {
    static T: OnceLock<[Dd; 256]> = OnceLock::new();
    let t = T.get_or_init(|| std::array::from_fn(|k| ln_gamma(Dd::from(k as f64 + 1.0))));
    t.get(k as usize).copied().unwrap_or_else(|| ln_gamma(Dd::from(k + 1.0)))
}

/// a k for a whole k <= 2^50: exact for a <= 2^900. Above that the splitting could overflow and a k is rounded, which
/// has no effect: there only the terms k = 0 and k = 1 count, and a 1 is exact.
fn two_prod_safe(a: f64, k: f64) -> Dd {
    if a > 2f64.powi(900) {
        Dd::from(a * k)
    } else if a < 2f64.powi(-900) {
        // both parts are multiples of 2^-1074, as a is, so nothing is lost on the way back
        two_prod(a * 2f64.powi(200), k).scale(-200)
    } else {
        two_prod(a, k)
    }
}

struct Terms {
    a: f64,
    b: f64,
    lx: Dd,
}

impl Terms {
    /// log of x^k/(k! Gamma(a k + b)); a k + b > 0.
    fn log(&self, k: f64) -> Dd {
        if k == 0.0 {
            return -ln_gamma(Dd::from(self.b));
        }
        let z = two_prod_safe(self.a, k);
        if z.hi + self.b > 1e306 {
            return Dd::from(f64::NEG_INFINITY);
        }
        let g = ln_gamma(z + Dd::from(self.b));
        if !g.hi.is_finite() {
            return Dd::from(f64::NEG_INFINITY);
        }
        self.lx * Dd::from(k) - ln_factorial(k) - g
    }
}

/// (L, r, m) with Phi = e^L (1 + r); m is the largest number that went into L. `lx` = log x for x > 0 or None;
/// `near` is a guess of the index of the largest term; not b = 0 together with x = 0 or a = 0.
pub fn series(
    a: f64,
    b: f64,
    lx: Option<Dd>,
    near: f64,
    tol: f64,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Dd, Dd, f64), Error> {
    let Some(lx) = lx else {
        let g = ln_gamma(Dd::from(b));
        return Ok((-g, Dd::from(0.0), g.hi.abs() + b + 1.0));
    };
    let first = if b == 0.0 { 1.0 } else { 0.0 };
    let t = Terms { a, b, lx };
    // the logarithms of the terms are concave in k: go up to the top
    let mut top = near.round().max(first);
    let mut l = t.log(top);
    let (mut up, mut steps) = (t.log(top + 1.0), 0);
    while up.hi > l.hi {
        (top, l) = (top + 1.0, up);
        up = t.log(top + 1.0);
        steps += 1;
        if steps % 64 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
    }
    while top > first {
        let down = t.log(top - 1.0);
        if down.hi <= l.hi {
            break;
        }
        (top, l) = (top - 1.0, down);
        steps += 1;
        if steps % 64 == 0 && cancel() {
            return Err(Error::Cancelled);
        }
    }
    if !l.hi.is_finite() {
        // the largest term is below the doubles' logarithms
        return Ok((l, Dd::from(0.0), f64::INFINITY));
    }
    let z = two_prod_safe(a, top) + Dd::from(b);
    // (the error of log Gamma(z) doesn't fall below that of z + 1, also where the value is small)
    let m = lx.hi.abs() * top + ln_gamma(z).hi.abs() + z.hi + 1.0 + top * (1.0 + (top + 1.0).ln());
    if m > 2f64.powi(62) {
        // quotients of terms are lost in rounding, but log(1 + r) < 40 doesn't show in L either, if L is large
        return if l.hi.abs() > 2f64.powi(61) { Ok((l, Dd::from(0.0), m)) } else { Err(Error::Limit) };
    }
    let mut rest = Dd::from(0.0);
    // where L = 0 is exact, r is the whole logarithm, however small
    let exact = top == 0.0 && l.hi == 0.0;
    let least = if exact { -800.0 } else { -200.0 };
    for sign in [1.0, -1.0] {
        let (mut k, mut before) = (top, 1.0);
        loop {
            k += sign;
            if k < first {
                break;
            }
            steps += 1;
            if steps % 64 == 0 && cancel() {
                return Err(Error::Cancelled);
            }
            let d = t.log(k) - l;
            if d.hi < least || d.hi.is_nan() {
                break;
            }
            let (m, e) = d.exp_split();
            let v = m.scale(e);
            rest = rest + v;
            // the quotient of neighbours falls with the distance from the top: a geometric bound of the tail
            let q = v.hi / before;
            before = v.hi;
            if q < 1.0 && v.hi * q <= tol * (1.0 - q) * if exact { rest.hi } else { 1.0 } {
                break;
            }
        }
    }
    if exact {
        return Ok((l, rest, 0.0)); // Gamma(b) = 1: L is exact
    }
    Ok((l, rest, m))
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_ball::Ball;

    /// a k is exact down to the smallest subnormal number (round 3: rounded to a double for a < 2^-900).
    #[test]
    fn products_are_exact() {
        let f = |x| Ball::from_f64_exact(x).unwrap();
        for a in [5e-324, 1.5e-320, 2.3e-308, 1.3145448298314568e-275, 1.1e-271, 1.2e-271, 1.0 / 3.0, 8.1e270] {
            for k in [1.0, 3.0, 626.0, 4097.0, 16777213.0] {
                let p = two_prod_safe(a, k);
                let d = f(p.hi).add(&f(p.lo), u64::MAX).sub(&f(a).mul(&f(k), u64::MAX), u64::MAX);
                assert!(d.is_exact() && !d.is_nonzero(), "{a:e} {k}");
            }
        }
    }
}
