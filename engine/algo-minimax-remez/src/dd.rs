//! Double-double arithmetic (an unevaluated sum of two doubles, about 31 digits).
//! No error bound is claimed for it anywhere: what this crate proves is proved in
//! integer arithmetic (`exact.rs`).

use std::ops::{Add, Div, Mul, Neg, Sub};

/// The number `hi + lo`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Dd {
    pub hi: f64,
    pub lo: f64,
}

#[inline(always)]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

#[inline(always)]
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}

#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let t = 134_217_729.0 * a;
    let h = t - (t - a);
    (h, a - h)
}

/// 2^990: below it `split` does not overflow.
const LARGE: f64 = 1.0463951242053392e298;

/// a*b = p + e exactly, barring underflow, whenever p is finite.
#[inline(always)]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    if cfg!(target_feature = "fma") {
        return (p, a.mul_add(b, -p));
    }
    if a.abs() > LARGE || b.abs() > LARGE || p.abs() > LARGE {
        return large_prod(a, b);
    }
    small_prod(a, b)
}

/// `two_prod` with the larger factor scaled down first.
#[cold]
#[inline(never)]
fn large_prod(a: f64, b: f64) -> (f64, f64) {
    let (a, b) = if a.abs() > b.abs() { (a, b) } else { (b, a) };
    let (p, e) = small_prod(a * pow2(-100), b);
    (p * pow2(100), e * pow2(100))
}

#[inline(always)]
fn small_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let (ah, al) = split(a);
    let (bh, bl) = split(b);
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

/// 2^e for any e (0 or infinity outside the range of doubles).
pub fn pow2(e: i64) -> f64 {
    if e > 1023 {
        f64::INFINITY
    } else if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else if e >= -1074 {
        f64::from_bits(1u64 << (e + 1074))
    } else {
        0.0
    }
}

/// x * 2^e in at most three exact steps (rounded once if the result is subnormal,
/// up to double rounding).
pub fn ldexp(x: f64, e: i64) -> f64 {
    let mut x = x;
    let mut e = e.clamp(-3000, 3000);
    while e > 1000 {
        x *= pow2(1000);
        e -= 1000;
    }
    while e < -1000 {
        x *= pow2(-1000);
        e += 1000;
    }
    x * pow2(e)
}

/// The exponent e with 2^e <= |x| < 2^(e+1); 0 for x = 0 and non-finite x.
pub fn ilogb(x: f64) -> i64 {
    if x == 0.0 || !x.is_finite() {
        return 0;
    }
    let b = ((x.to_bits() >> 52) & 0x7ff) as i64;
    if b == 0 {
        let y = x * pow2(64);
        return ((y.to_bits() >> 52) & 0x7ff) as i64 - 1023 - 64;
    }
    b - 1023
}

impl Dd {
    pub const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    pub const ONE: Dd = Dd { hi: 1.0, lo: 0.0 };

    /// The sum of two doubles, exactly (barring overflow).
    #[inline(always)]
    pub fn sum(a: f64, b: f64) -> Dd {
        let (hi, lo) = two_sum(a, b);
        Dd { hi, lo }
    }

    /// The difference of two doubles, exactly (barring overflow).
    #[inline(always)]
    pub fn diff(a: f64, b: f64) -> Dd {
        Dd::sum(a, -b)
    }

    #[inline(always)]
    pub fn abs(self) -> Dd {
        if self.hi < 0.0 {
            -self
        } else {
            self
        }
    }

    pub fn is_finite(self) -> bool {
        self.hi.is_finite() && self.lo.is_finite()
    }

    /// Multiply by a double.
    #[inline(always)]
    pub fn scale(self, b: f64) -> Dd {
        let (p, e) = two_prod(self.hi, b);
        let (hi, lo) = fast_two_sum(p, e + self.lo * b);
        Dd { hi, lo }
    }

    /// Multiply by a power of two (given as a double), exactly barring under- and overflow.
    #[inline(always)]
    pub fn mul_pow2(self, p: f64) -> Dd {
        Dd { hi: self.hi * p, lo: self.lo * p }
    }

    pub fn ldexp(self, e: i64) -> Dd {
        Dd { hi: ldexp(self.hi, e), lo: ldexp(self.lo, e) }
    }

    pub fn sqrt(self) -> Dd {
        if !(self.hi > 0.0) {
            return Dd::ZERO;
        }
        let x = self.hi.sqrt();
        let (p, e) = two_prod(x, x);
        let r = self - Dd { hi: p, lo: e };
        Dd::sum(x, r.hi / (2.0 * x))
    }
}

impl From<f64> for Dd {
    #[inline(always)]
    fn from(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
}

impl Add for Dd {
    type Output = Dd;
    #[inline(always)]
    fn add(self, o: Dd) -> Dd {
        let (s, e) = two_sum(self.hi, o.hi);
        let (t, f) = two_sum(self.lo, o.lo);
        let (s, e) = fast_two_sum(s, e + t);
        let (hi, lo) = fast_two_sum(s, e + f);
        Dd { hi, lo }
    }
}

impl Neg for Dd {
    type Output = Dd;
    #[inline(always)]
    fn neg(self) -> Dd {
        Dd { hi: -self.hi, lo: -self.lo }
    }
}

impl Sub for Dd {
    type Output = Dd;
    #[inline(always)]
    fn sub(self, o: Dd) -> Dd {
        self + (-o)
    }
}

impl Mul for Dd {
    type Output = Dd;
    #[inline(always)]
    fn mul(self, o: Dd) -> Dd {
        // DWTimesDW1 (see PROVENANCE.md): both products of the low-order term are rounded
        let (p, e) = two_prod(self.hi, o.hi);
        let (hi, lo) = fast_two_sum(p, e + (self.hi * o.lo + self.lo * o.hi));
        Dd { hi, lo }
    }
}

impl Div for Dd {
    type Output = Dd;
    #[inline(always)]
    fn div(self, o: Dd) -> Dd {
        // one quotient, then a correction from the remainder: DWDivDW2 (see PROVENANCE.md)
        let q = self.hi / o.hi;
        let r = o.scale(q);
        let rest = (self.hi - r.hi) + (self.lo - r.lo);
        let (hi, lo) = fast_two_sum(q, rest / o.hi);
        Dd { hi, lo }
    }
}

/// A double-double with its own exponent, `v * 2^e`, for products of many factors.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Xd {
    pub v: Dd,
    pub e: i64,
}

impl Xd {
    pub const ONE: Xd = Xd { v: Dd::ONE, e: 0 };

    pub fn new(v: Dd) -> Xd {
        Xd { v, e: 0 }.normal()
    }

    fn normal(self) -> Xd {
        let k = ilogb(self.v.hi);
        Xd { v: self.v.ldexp(-k), e: self.e + k }
    }

    #[inline]
    pub fn mul(self, d: Dd) -> Xd {
        let v = self.v * d;
        let a = v.hi.abs();
        if (1e-100..1e100).contains(&a) {
            Xd { v, e: self.e }
        } else {
            // the factor may be tiny or huge: scale it first
            let k = ilogb(d.hi);
            Xd { v: self.v * d.ldexp(-k), e: self.e + k }.normal()
        }
    }

    pub fn mulx(self, o: Xd) -> Xd {
        Xd { v: self.v * o.v, e: self.e + o.e }.normal()
    }

    pub fn divx(self, o: Xd) -> Xd {
        Xd { v: self.v / o.v, e: self.e - o.e }.normal()
    }

    pub fn sqrt(self) -> Xd {
        let s = self.normal();
        let odd = s.e.rem_euclid(2);
        Xd { v: s.v.ldexp(odd).sqrt(), e: (s.e - odd) / 2 }
    }

    pub fn is_zero(self) -> bool {
        self.v.hi == 0.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn about_thirty_digits() {
        let mut s = 7u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let x = (s >> 11) as f64 / (1u64 << 53) as f64 + 0.01;
            if s & 1024 == 0 { x } else { -x }
        };
        for _ in 0..100_000 {
            let a = Dd::sum(next(), next() * 1e-17);
            let b = Dd::sum(next(), next() * 1e-17);
            let small = |x: Dd, size: f64| assert!(x.hi.abs() <= 1e-30 * size, "{x:?} {size}");
            small((a / b) * b - a, a.hi.abs());
            small((a + b) - b - a, a.hi.abs() + b.hi.abs());
            small((a + b) * (a - b) - (a * a - b * b), a.hi * a.hi + b.hi * b.hi);
            let r = a.abs().sqrt();
            small(r * r - a.abs(), a.hi.abs());
            small(a.scale(b.hi) - a * Dd::from(b.hi), 1.0);
        }
    }

    #[test]
    fn products_are_exact() {
        // the product of two 53-bit integers, against 128-bit integers
        let mut s = 3u64;
        let mut next = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) | (1 << 52) | 1
        };
        for _ in 0..100_000 {
            let (a, b) = (next(), next());
            let (p, e) = two_prod(a as f64, b as f64);
            assert_eq!(p as i128 + e as i128, a as i128 * b as i128, "{a} {b}");
            let (p, e) = small_prod(a as f64, b as f64);
            assert_eq!(p as i128 + e as i128, a as i128 * b as i128, "{a} {b}");
        }
    }

    #[test]
    fn powers_of_two() {
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(5e-324, 1074 + 1023), 2f64.powi(1023));
        assert_eq!(ldexp(1.0, i64::MAX), f64::INFINITY);
        assert_eq!(ldexp(1.0, i64::MIN), 0.0);
        for e in [-1074, -1060, -1022, -1, 0, 5, 1023] {
            assert_eq!(ilogb(ldexp(1.0, e)), e);
        }
    }

    #[test]
    fn with_an_exponent() {
        // with an exponent: (3 2^700)(5 2^700) = 15 2^1400, and so on
        let (x, y) = (Xd { v: Dd::from(3.0), e: 700 }, Xd { v: Dd::from(5.0), e: 700 });
        let same = |z: Xd, v: f64, e: i64| assert!((ldexp(z.v.hi, z.e - e) - v).abs() <= 1e-15 * v, "{z:?}, not {v} 2^{e}");
        same(Xd::new(Dd::from(12.0)), 12.0, 0);
        assert_eq!((Xd::new(Dd::from(12.0)).v.hi, Xd::new(Dd::from(12.0)).e), (1.5, 3));
        same(x.mulx(y), 15.0, 1400);
        same(x.divx(y), 0.6, 0);
        same(x.mul(Dd::from(5.0)), 15.0, 700);
        same(x.mul(Dd::from(2f64.powi(900))).mul(Dd::from(2f64.powi(900))), 3.0, 2500);
        same(Xd { v: Dd::from(9.0), e: 700 }.sqrt(), 3.0, 350);
        same(Xd { v: Dd::from(8.0), e: 701 }.sqrt(), 4.0, 350);
        assert_eq!((Xd::ONE.v, Xd::ONE.e, x.is_zero(), Xd { v: Dd::ZERO, e: 5 }.is_zero()), (Dd::ONE, 0, false, true));
    }
}
