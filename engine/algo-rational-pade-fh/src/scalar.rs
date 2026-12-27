//! Real and complex doubles under one name, and exact scaling by powers of two.
use std::ops::{Add, Mul, Neg, Sub};

/// A complex double.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
impl C64 {
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}
impl Add for C64 {
    type Output = C64;
    #[inline(always)]
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C64 {
    type Output = C64;
    #[inline(always)]
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    #[inline(always)]
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Neg for C64 {
    type Output = C64;
    #[inline(always)]
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::C64 {}
}

/// `f64` or [`C64`].
pub trait Scalar:
    sealed::Sealed + Copy + PartialEq + std::fmt::Debug + Default + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + 'static
{
    #[doc(hidden)]
    const REAL: bool;
    #[doc(hidden)]
    fn from_re(x: f64) -> Self;
    #[doc(hidden)]
    fn re(self) -> f64;
    #[doc(hidden)]
    fn im(self) -> f64;
    #[doc(hidden)]
    fn conj(self) -> Self;
    /// Times a real number.
    #[doc(hidden)]
    fn scale(self, s: f64) -> Self;
    /// |x|^2, which may over- or underflow.
    #[doc(hidden)]
    fn abs2(self) -> f64;
    /// |x|, without undue over- or underflow.
    #[doc(hidden)]
    fn abs(self) -> f64;
    /// |re| + |im|: a cheap size, within sqrt 2 of |x| (LAPACK's cabs1).
    #[doc(hidden)]
    fn abs1(self) -> f64;
    #[doc(hidden)]
    fn finite(self) -> bool;
    #[doc(hidden)]
    fn div(self, o: Self) -> Self;
    #[doc(hidden)]
    fn ldexp(self, e: i64) -> Self;
}

impl Scalar for f64 {
    const REAL: bool = true;
    #[inline(always)]
    fn from_re(x: f64) -> f64 {
        x
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self
    }
    #[inline(always)]
    fn im(self) -> f64 {
        0.0
    }
    #[inline(always)]
    fn conj(self) -> f64 {
        self
    }
    #[inline(always)]
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    #[inline(always)]
    fn abs2(self) -> f64 {
        self * self
    }
    #[inline(always)]
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    #[inline(always)]
    fn abs1(self) -> f64 {
        f64::abs(self)
    }
    #[inline(always)]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline(always)]
    fn div(self, o: f64) -> f64 {
        self / o
    }
    fn ldexp(self, e: i64) -> f64 {
        ldexp(self, e)
    }
}

impl Scalar for C64 {
    const REAL: bool = false;
    #[inline(always)]
    fn from_re(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline(always)]
    fn re(self) -> f64 {
        self.re
    }
    #[inline(always)]
    fn im(self) -> f64 {
        self.im
    }
    #[inline(always)]
    fn conj(self) -> C64 {
        C64::new(self.re, -self.im)
    }
    #[inline(always)]
    fn scale(self, s: f64) -> C64 {
        C64::new(self.re * s, self.im * s)
    }
    #[inline(always)]
    fn abs2(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    fn abs(self) -> f64 {
        let (a, b) = (self.re.abs(), self.im.abs());
        let (hi, lo) = if a >= b { (a, b) } else { (b, a) };
        if hi.is_infinite() || lo.is_infinite() {
            return f64::INFINITY;
        }
        if hi == 0.0 || lo == 0.0 || hi.is_nan() || lo.is_nan() {
            return hi + lo;
        }
        let q = lo / hi;
        hi * (1.0 + q * q).sqrt()
    }
    #[inline(always)]
    fn abs1(self) -> f64 {
        self.re.abs() + self.im.abs()
    }
    #[inline(always)]
    fn finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    /// (a + ib)/(x + iy), |x| >= |y|, r = y/x: times (1 - ir)/(1 - ir) it is ((a + br) + i(b - ar))/(x + yr); the other case by symmetry.
    /// No square is formed (known as Smith's division).
    #[inline(always)]
    fn div(self, o: C64) -> C64 {
        if o.re.abs() >= o.im.abs() {
            let r = o.im / o.re;
            let d = o.re + o.im * r;
            if o.im == 0.0 {
                return C64::new(self.re / o.re, self.im / o.re);
            }
            C64::new((self.re + self.im * r) / d, (self.im - self.re * r) / d)
        } else {
            let r = o.re / o.im;
            let d = o.re * r + o.im;
            C64::new((self.re * r + self.im) / d, (self.im * r - self.re) / d)
        }
    }
    fn ldexp(self, e: i64) -> C64 {
        C64::new(ldexp(self.re, e), ldexp(self.im, e))
    }
}

/// 2^e for -1022 <= e <= 1023.
fn pow2(e: i64) -> f64 {
    f64::from_bits(((e + 1023) as u64) << 52)
}

/// x 2^e, rounded once (also when the result is subnormal).
pub(crate) fn ldexp(x: f64, e: i64) -> f64 {
    let (mut x, mut e) = (x, e.clamp(-2200, 2200));
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    while e > 1023 {
        x *= pow2(1023);
        e -= 1023;
    }
    // (stepping down, stay 53 bits above the subnormals until the last step)
    while e < -1022 {
        x *= pow2(-1022 + 53);
        e += 1022 - 53;
    }
    x * pow2(e)
}

/// floor(log2 |x|), None for 0 (and for NaN and infinities).
pub(crate) fn exponent(x: f64) -> Option<i64> {
    let b = x.to_bits() & 0x7fff_ffff_ffff_ffff;
    let e = (b >> 52) as i64;
    if b == 0 || e == 0x7ff {
        None
    } else if e == 0 {
        Some(-1074 + 63 - b.leading_zeros() as i64)
    } else {
        Some(e - 1023)
    }
}

/// floor(log2 max(|re|, |im|)).
pub(crate) fn exponent_of<T: Scalar>(x: T) -> Option<i64> {
    exponent(f64::max(x.re().abs(), x.im().abs()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn powers() {
        for x in [1.0, 1.5, 5e-324, f64::MIN_POSITIVE, f64::MAX, -3.0, 1e-310] {
            let e = exponent(x).unwrap();
            let m = ldexp(x, -e);
            assert!((1.0..2.0).contains(&m.abs()), "{x} {m}");
            assert_eq!(ldexp(m, e), x);
        }
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(1.0, -1075), 0.0); // (a tie, to even)
        assert_eq!(ldexp(1.5, -1075), 5e-324);
        assert_eq!(ldexp(1.0, 1024), f64::INFINITY);
        assert_eq!(ldexp(5e-324, 2097), ldexp(1.0, 1023));
        assert_eq!(ldexp(1.0, i64::MIN), 0.0);
        assert_eq!(exponent(0.0), None);
        // one rounding only: 1 + 2^-52 + ... just above a tie of the subnormal grid
        let x = 1.0 + f64::EPSILON;
        assert_eq!(ldexp(x, -1075), 5e-324);
    }
    #[test]
    fn complex() {
        let a = C64::new(3.0, 4.0);
        assert_eq!(a.abs(), 5.0);
        let q = (a * C64::new(-2.0, 7.0)).div(C64::new(-2.0, 7.0));
        assert!((q - a).abs() < 1e-14);
        assert!(C64::new(1e300, 1e300).abs() < 1.5e300);
        assert_eq!(C64::new(1e300, 1e300).div(C64::new(1e300, 1e300)), C64::new(1.0, 0.0));
    }
}
