//! Numbers of twice the length of a double, the sum of two of them, for the smoothing spline on very uneven sites (SPEC.md, section 5).
//! Sum and product are Algorithms 6 and 10 of Joldes, Muller, Popescu, ACM Trans. Math. Software 44 (2017), article 15res.

use std::ops::{Add, Div, Mul, Neg, Sub};

/// What the smoothing solver needs of a number.
pub(crate) trait Real:
    Copy + PartialOrd + From<f64> + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> + Neg<Output = Self>
{
    fn sqrt(self) -> Self;
    fn abs(self) -> Self;
}

impl Real for f64 {
    fn sqrt(self) -> f64 {
        f64::sqrt(self)
    }
    fn abs(self) -> f64 {
        f64::abs(self)
    }
}

/// The number .0 + .1, |.1| at most half a unit in the last place of .0.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd)]
pub(crate) struct Dd(pub f64, pub f64);

/// a + b and its rounding error
fn sum(a: f64, b: f64) -> Dd {
    let s = a + b;
    let t = s - a;
    Dd(s, (a - (s - t)) + (b - t))
}

/// The same for |a| >= |b|.
fn quick(a: f64, b: f64) -> Dd {
    let s = a + b;
    Dd(s, b - (s - a))
}

fn product(a: f64, b: f64) -> Dd {
    let p = a * b;
    Dd(p, a.mul_add(b, -p))
}

impl From<f64> for Dd {
    fn from(a: f64) -> Dd {
        Dd(a, 0.0)
    }
}

impl Neg for Dd {
    type Output = Dd;
    fn neg(self) -> Dd {
        Dd(-self.0, -self.1)
    }
}

impl Add for Dd {
    type Output = Dd;
    fn add(self, o: Dd) -> Dd {
        let (s, t) = (sum(self.0, o.0), sum(self.1, o.1));
        let u = quick(s.0, s.1 + t.0);
        quick(u.0, u.1 + t.1)
    }
}

impl Sub for Dd {
    type Output = Dd;
    fn sub(self, o: Dd) -> Dd {
        self + -o
    }
}

impl Mul for Dd {
    type Output = Dd;
    fn mul(self, o: Dd) -> Dd {
        let p = product(self.0, o.0);
        quick(p.0, p.1 + (self.0 * o.1 + self.1 * o.0))
    }
}

impl Div for Dd {
    type Output = Dd;
    fn div(self, o: Dd) -> Dd {
        let a = self.0 / o.0;
        let r = self - o * Dd(a, 0.0);
        let b = r.0 / o.0;
        let r = r - o * Dd(b, 0.0);
        let q = quick(a, b);
        q + Dd(r.0 / o.0, 0.0)
    }
}

impl Real for Dd {
    fn sqrt(self) -> Dd {
        if self.0 <= 0.0 {
            return Dd(self.0.sqrt(), 0.0);
        }
        // one step of Newton's method from the root in doubles
        let a = self.0.sqrt();
        let r = self - product(a, a);
        quick(a, r.0 / (2.0 * a))
    }
    fn abs(self) -> Dd {
        if self.0 < 0.0 {
            -self
        } else {
            self
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn twice_the_digits() {
        let n = |a: f64| Dd::from(a);
        let small = |a: Dd, unit: f64| assert!(a.abs() < n(unit), "{a:?}");
        // sums that a double loses, also by cancellation
        assert_eq!(n(1.0) + n(1e-20) - n(1.0), n(1e-20));
        assert_eq!((n(1e20) + n(1.0) - n(1e20)).0, 1.0);
        // (2^53 - 1)^2 = 2^106 - 2^54 + 1
        let a = 2f64.powi(53) - 1.0;
        assert_eq!(n(a) * n(a) - n(2f64.powi(106)) + n(2f64.powi(54)), n(1.0));
        for i in 1..200 {
            let (a, b) = (n(f64::from(i)), n(f64::from(i * i + 7)));
            let q = a / b;
            small(q * b - a, 1e-30 * a.0);
            assert_eq!(-q + q, n(0.0));
            let r = b.sqrt();
            small(r * r - b, 1e-30 * b.0);
            small(((a + b) / r) * r - a - b, 1e-29 * (a + b).0);
        }
        assert_eq!((n(0.0).sqrt(), n(-3.0).abs(), Dd(1.0, -1e-20) < n(1.0)), (n(0.0), n(3.0), true));
    }
}
