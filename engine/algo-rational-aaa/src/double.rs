//! Numbers as unevaluated sums of two f64, about 31 digits, for the roots only: x = hi + lo, |lo| <= U |hi|.
//! `two_sum` and `two_prod` are exact (Knuth; Dekker and Veltkamp) as long as nothing leaves the range; the rest follows
//! from them. PROVENANCE.md.

use crate::scalar::{exponent, ldexp, C64};
use std::ops::{Add, Mul, Sub};

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct D(pub f64, pub f64);

/// a + b = s + e exactly
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// The same for |a| >= |b|.
fn quick(a: f64, b: f64) -> D {
    let s = a + b;
    D(s, b - (s - a))
}

/// a = x + y, both with at most 26 bits (|a| < 2^996)
fn split(a: f64) -> (f64, f64) {
    let c = 134_217_729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}

/// a b = p + e exactly
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let ((a1, a2), (b1, b2)) = (split(a), split(b));
    (p, a2 * b2 - (((p - a1 * b1) - a2 * b1) - a1 * b2))
}

impl Add for D {
    type Output = D;
    fn add(self, o: D) -> D {
        // (both parts added exactly: no digits are lost when the leading parts cancel)
        let (s, e) = two_sum(self.0, o.0);
        let (t, f) = two_sum(self.1, o.1);
        let r = quick(s, e + t);
        quick(r.0, r.1 + f)
    }
}

impl Sub for D {
    type Output = D;
    fn sub(self, o: D) -> D {
        self + D(-o.0, -o.1)
    }
}

impl Mul for D {
    type Output = D;
    fn mul(self, o: D) -> D {
        let (p, e) = two_prod(self.0, o.0);
        quick(p, e + (self.0 * o.1 + self.1 * o.0))
    }
}

impl D {
    fn over(self, o: D) -> D {
        // (long division with three partial quotients)
        let a = self.0 / o.0;
        let r = self - o * D(a, 0.0);
        let b = r.0 / o.0;
        let r = r - o * D(b, 0.0);
        quick(a, b) + D(r.0 / o.0, 0.0)
    }
}

/// A complex number with parts of this kind.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Cd {
    pub re: D,
    pub im: D,
}

impl Add for Cd {
    type Output = Cd;
    fn add(self, o: Cd) -> Cd {
        Cd { re: self.re + o.re, im: self.im + o.im }
    }
}

impl Sub for Cd {
    type Output = Cd;
    fn sub(self, o: Cd) -> Cd {
        Cd { re: self.re - o.re, im: self.im - o.im }
    }
}

impl Mul for Cd {
    type Output = Cd;
    fn mul(self, o: Cd) -> Cd {
        Cd { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
}

impl Cd {
    pub(crate) const ZERO: Cd = Cd { re: D(0.0, 0.0), im: D(0.0, 0.0) };

    pub(crate) fn of(z: C64) -> Cd {
        Cd { re: D(z.re, 0.0), im: D(z.im, 0.0) }
    }

    pub(crate) fn near(self) -> C64 {
        C64::new(self.re.0, self.im.0)
    }

    pub(crate) fn shift(self, e: i32) -> Cd {
        let f = |d: D| D(ldexp(d.0, e), ldexp(d.1, e));
        Cd { re: f(self.re), im: f(self.im) }
    }

    /// 1 / self; the divisor is brought near 1 first, its square stays in range.
    pub(crate) fn inverse(self) -> Cd {
        let e = exponent(self.re.0.abs().max(self.im.0.abs()));
        let a = self.shift(-e);
        let n = a.re * a.re + a.im * a.im;
        Cd { re: a.re.over(n), im: D(-a.im.0, -a.im.1).over(n) }.shift(-e)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whole numbers and powers of 2, so that the exact results are known from integer arithmetic.
    #[test]
    fn exact_sums_and_products() {
        let big = 9007199254740991.0; // 2^53 - 1
        // (2^53 - 1)^2 = 2^106 - 2^54 + 1
        assert_eq!(two_prod(big, big), (2f64.powi(106) - 2f64.powi(54), 1.0));
        assert_eq!(two_sum(2f64.powi(60), 1.0), (2f64.powi(60), 1.0));
        assert_eq!(D(1.0, 2f64.powi(-80)) - D(1.0, 0.0), D(2f64.powi(-80), 0.0));
        // (1 + 2^-60)^2 = 1 + 2^-59 + 2^-120
        assert_eq!(D(1.0, 2f64.powi(-60)) * D(1.0, 2f64.powi(-60)), D(1.0, 2f64.powi(-59)));
    }

    /// 3 (1/3) - 1 and (3 + 4i) / (3 + 4i) - 1, near 1 and at the ends of the range.
    #[test]
    fn quotients() {
        for e in [0, -950, 900] {
            let a = Cd::of(C64::new(3.0, 4.0)).shift(e);
            let r = a * a.inverse() - Cd::of(C64::ONE);
            assert!(r.re.0.abs() < 1e-31 && r.im.0.abs() < 1e-31, "{e}: {r:?}");
        }
        // 1/3 = 0.333.. : the second part is 2^-54 / 3
        let t = D(1.0, 0.0).over(D(3.0, 0.0));
        assert!(t.0 == 1.0 / 3.0 && (t.1 / (2f64.powi(-54) / 3.0) - 1.0).abs() < 1e-15);
    }
}
