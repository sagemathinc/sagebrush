//! Numbers as unevaluated sums of two doubles, for the few swaps that rounding in doubles spoils. The steps are those of
//! numbered algorithms: "ORO" is Ogita, Rump, Oishi 2005, "JMP" Joldes, Muller, Popescu 2017 (PROVENANCE.md). No operand
//! here is near the upper end of the range; one near the lower end is far below the others and doesn't count.
use crate::scalar::{shift, Num};
use std::ops::{Add, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Twofold {
    pub hi: f64,
    pub lo: f64,
}

/// ORO 3.1 (JMP 2)
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    (x, (a - (x - z)) + (b - z))
}
/// JMP 1, for |a| >= |b| or a = 0
fn fast_two_sum(a: f64, b: f64) -> Twofold {
    let s = a + b;
    Twofold { hi: s, lo: b - (s - a) }
}
/// ORO 3.2
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}
/// ORO 3.3
fn two_product(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let ((a1, a2), (b1, b2)) = (split(a), split(b));
    (x, a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2))
}

impl Add for Twofold {
    type Output = Twofold;
    /// JMP 6
    fn add(self, y: Twofold) -> Twofold {
        let (sh, sl) = two_sum(self.hi, y.hi);
        let (th, tl) = two_sum(self.lo, y.lo);
        let v = fast_two_sum(sh, sl + th);
        fast_two_sum(v.hi, tl + v.lo)
    }
}
impl Neg for Twofold {
    type Output = Twofold;
    fn neg(self) -> Twofold {
        Twofold { hi: -self.hi, lo: -self.lo }
    }
}
impl Sub for Twofold {
    type Output = Twofold;
    fn sub(self, y: Twofold) -> Twofold {
        self + -y
    }
}
impl Mul for Twofold {
    type Output = Twofold;
    /// JMP 10
    fn mul(self, y: Twofold) -> Twofold {
        let (ch, c1) = two_product(self.hi, y.hi);
        let c2 = self.hi * y.lo + self.lo * y.hi;
        fast_two_sum(ch, c1 + c2)
    }
}
impl Num for Twofold {
    fn of(x: f64) -> Twofold {
        Twofold { hi: x, lo: 0.0 }
    }
    fn conj(self) -> Twofold {
        self
    }
    /// JMP 17, with JMP 10 for the product in its line 2
    fn over(self, y: Twofold) -> Twofold {
        let th = self.hi / y.hi;
        let r = y * Twofold::of(th);
        let d = (self.hi - r.hi) + (self.lo - r.lo);
        fast_two_sum(th, d / y.hi)
    }
    fn size(self) -> f64 {
        self.hi.abs()
    }
    /// s + (x - s^2) / (2 s) for the rounded root s: (sqrt(x) - s)^2 / (2 s), what is missing, is below 2^-105 sqrt(x).
    fn root(self) -> Twofold {
        let s = self.hi.sqrt();
        if s == 0.0 {
            return Twofold::default();
        }
        let r = self - Twofold::of(s) * Twofold::of(s);
        fast_two_sum(s, r.hi / (2.0 * s))
    }
    fn round(self) -> f64 {
        self.hi
    }
    fn scaled(self, e: i32) -> Twofold {
        Twofold { hi: shift(self.hi, e), lo: shift(self.lo, e) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn identities() {
        // a^2 - b^2 = (a - b) (a + b), (x / y) y = x and root(x)^2 = x to about 2^-100
        let mut s = 1u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let x = (s >> 11) as f64 / 9007199254740992.0 + 0.1;
            let (hi, lo) = two_sum(x, ((s & 0xfff) as f64 - 2048.0) * 1e-20 * x);
            Twofold { hi, lo }
        };
        for _ in 0..10000 {
            let (a, b) = (next(), next());
            let small = |x: Twofold, y: f64| assert!(x.size() <= y * 2f64.powi(-100), "{x:?} {y}");
            small(a * a - b * b - (a - b) * (a + b), 2.0);
            small(a.over(b) * b - a, a.hi);
            small(a.root() * a.root() - a, a.hi);
            // 53 more bits are there: (1 + lo) - 1 = lo
            let one = Twofold::of(1.0) + Twofold { hi: b.lo, lo: 0.0 };
            assert_eq!((one - Twofold::of(1.0)).hi, b.lo);
        }
    }
}
