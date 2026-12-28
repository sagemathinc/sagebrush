//! Real and complex numbers, exact scaling by powers of two, and sums over long columns.

use std::fmt::Debug;
use std::ops::{Add, Mul, Neg, Sub};

/// The unit roundoff, 2^-53.
pub(crate) const U: f64 = f64::EPSILON / 2.0;

/// x 2^e for any e, with at most one rounding (when the result is below the normal range).
pub(crate) fn ldexp(x: f64, e: i32) -> f64 {
    if x == 0.0 || !x.is_finite() || e == 0 {
        return x;
    }
    let a = exponent(x);
    let t = a + e.clamp(-3000, 3000);
    if t > 1023 {
        return f64::INFINITY.copysign(x);
    }
    if t < -1080 {
        return 0f64.copysign(x);
    }
    // m = x 2^-a, in [1, 2)
    let x = if a < -1022 { x * pow2(54) } else { x };
    let m = f64::from_bits((x.to_bits() & !(0x7ff << 52)) | (1023 << 52));
    if t >= -1022 {
        m * pow2(t)
    } else {
        m * pow2(t + 100) * pow2(-100)
    }
}

/// 2^e for -1022 <= e <= 1023.
fn pow2(e: i32) -> f64 {
    f64::from_bits(((1023 + e) as u64) << 52)
}

/// floor(log2 |x|) for finite x != 0.
pub(crate) fn exponent(x: f64) -> i32 {
    let b = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if b == 0 {
        let y = x * pow2(54);
        ((y.to_bits() >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        b - 1023
    }
}

/// A complex number.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const ONE: C64 = C64 { re: 1.0, im: 0.0 };
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}

impl Add for C64 {
    type Output = C64;
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C64 {
    type Output = C64;
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Neg for C64 {
    type Output = C64;
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::C64 {}
}

/// f64 or C64.
pub trait Scalar: sealed::Sealed + Copy + Default + Debug + PartialEq + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + 'static {
    const REAL: bool;
    fn from_f64(x: f64) -> Self;
    fn re(self) -> f64;
    fn im(self) -> f64;
    fn conj(self) -> Self;
    fn abs(self) -> f64;
    /// times a real number
    fn scale(self, s: f64) -> Self;
    /// self / b for b != 0. The relative error is at most 9 units roundoff if no part of the result underflows.
    fn div(self, b: Self) -> Self;
    fn ldexp(self, e: i32) -> Self;
    fn finite(self) -> bool;
    fn lift(self) -> C64 {
        C64::new(self.re(), self.im())
    }
    /// sum of conj(a_i) b_i
    fn dotc(a: &[Self], b: &[Self]) -> Self;
    /// Infinity, for a value at a pole.
    fn infinity() -> Self {
        Self::from_f64(f64::INFINITY)
    }
    fn nan() -> Self;
}

/// Terms added in one running sum before the partial sum is put aside: the error of a sum of n equal terms then grows
/// like n / 1024, not like n.
const BLOCK: usize = 1024;

impl Scalar for f64 {
    const REAL: bool = true;
    fn from_f64(x: f64) -> f64 {
        x
    }
    fn re(self) -> f64 {
        self
    }
    fn im(self) -> f64 {
        0.0
    }
    fn conj(self) -> f64 {
        self
    }
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    fn div(self, b: f64) -> f64 {
        self / b
    }
    fn ldexp(self, e: i32) -> f64 {
        ldexp(self, e)
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
    fn nan() -> f64 {
        f64::NAN
    }
    fn dotc(a: &[f64], b: &[f64]) -> f64 {
        let mut total = 0.0;
        for (a, b) in a.chunks(BLOCK).zip(b.chunks(BLOCK)) {
            let mut s = [0.0f64; 8];
            let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
            let rest: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
            for (x, y) in ca.zip(cb) {
                for l in 0..8 {
                    s[l] += x[l] * y[l];
                }
            }
            total += ((s[0] + s[1]) + (s[2] + s[3])) + ((s[4] + s[5]) + (s[6] + s[7])) + rest;
        }
        total
    }
}

impl Scalar for C64 {
    const REAL: bool = false;
    fn from_f64(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    fn re(self) -> f64 {
        self.re
    }
    fn im(self) -> f64 {
        self.im
    }
    fn conj(self) -> C64 {
        C64::new(self.re, -self.im)
    }
    fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    fn scale(self, s: f64) -> C64 {
        C64::new(self.re * s, self.im * s)
    }
    fn div(self, b: C64) -> C64 {
        // a / b = a conj(b) / |b|^2, with b's larger part first brought into [1, 2)
        let m = b.re.abs().max(b.im.abs());
        let ma = self.re.abs().max(self.im.abs());
        let middle = 1e-70..1e70;
        if middle.contains(&m) && middle.contains(&ma) {
            // (the same digits without the scaling: all products stay in the range)
            return (self * b.conj()).scale(1.0 / (b.re * b.re + b.im * b.im));
        }
        if m == 0.0 || !m.is_finite() {
            return C64::new(self.re / m, self.im / m);
        }
        let e = exponent(m);
        let b = b.ldexp(-e);
        // (and a's, so that its products can't leave the range)
        if ma == 0.0 || !ma.is_finite() {
            return if ma == 0.0 { C64::ZERO } else { self * b.conj() };
        }
        let ea = exponent(ma);
        let a = self.ldexp(-ea);
        let q = 1.0 / (b.re * b.re + b.im * b.im);
        (a * b.conj()).scale(q).ldexp(ea - e)
    }
    fn ldexp(self, e: i32) -> C64 {
        C64::new(ldexp(self.re, e), ldexp(self.im, e))
    }
    fn finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    fn nan() -> C64 {
        C64::new(f64::NAN, f64::NAN)
    }
    fn dotc(a: &[C64], b: &[C64]) -> C64 {
        let mut total = C64::ZERO;
        for (a, b) in a.chunks(BLOCK).zip(b.chunks(BLOCK)) {
            let mut s = [C64::ZERO; 4];
            let (ca, cb) = (a.chunks_exact(4), b.chunks_exact(4));
            let mut rest = C64::ZERO;
            for (x, y) in ca.remainder().iter().zip(cb.remainder()) {
                rest = rest + x.conj() * *y;
            }
            for (x, y) in ca.zip(cb) {
                for l in 0..4 {
                    s[l].re += x[l].re * y[l].re + x[l].im * y[l].im;
                    s[l].im += x[l].re * y[l].im - x[l].im * y[l].re;
                }
            }
            total = total + ((s[0] + s[1]) + (s[2] + s[3])) + rest;
        }
        total
    }
}

/// m 2^e with m's larger component in [1, 2), or m = 0: products, quotients and sums of numbers from the whole range of
/// f64, whose own exponents would leave it. A number that isn't finite stays as it is, with e = 0.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Wide {
    pub m: C64,
    pub e: i32,
}

impl Wide {
    pub fn of(x: C64) -> Wide {
        let big = x.re.abs().max(x.im.abs());
        if big == 0.0 || !x.finite() {
            return Wide { m: x, e: 0 };
        }
        let e = exponent(big);
        Wide { m: x.ldexp(-e), e }
    }
    fn raised(x: C64, e: i32) -> Wide {
        let w = Wide::of(x);
        Wide { m: w.m, e: w.e + e }
    }
    pub fn times(self, o: Wide) -> Wide {
        Wide::raised(self.m * o.m, self.e + o.e)
    }
    /// self / o; infinite for o = 0
    pub fn over(self, o: Wide) -> Wide {
        if o.m == C64::ZERO {
            return Wide { m: C64::infinity(), e: 0 };
        }
        Wide::raised(self.m.div(o.m), self.e - o.e)
    }
    pub fn minus(self, o: Wide) -> Wide {
        Wide::sum(&[self, Wide { m: -o.m, e: o.e }])
    }
    /// The sum, all terms brought to the largest exponent first.
    pub fn sum(terms: &[Wide]) -> Wide {
        let top = terms.iter().filter(|t| t.m != C64::ZERO).map(|t| t.e).max().unwrap_or(0);
        Wide::raised(terms.iter().fold(C64::ZERO, |s, t| s + t.m.ldexp(t.e - top)), top)
    }
    /// The number times 2^e.
    pub fn value(self, e: i32) -> C64 {
        self.m.ldexp(self.e + e)
    }
}

/// b += s a
pub(crate) fn axpy<T: Scalar>(s: T, a: &[T], b: &mut [T]) {
    for (b, a) in b.iter_mut().zip(a) {
        *b = *b + s * *a;
    }
}

/// The 2-norm. The entries are scaled first when their squares could leave the range.
pub(crate) fn nrm2<T: Scalar>(a: &[T]) -> f64 {
    let s = T::dotc(a, a).re();
    if s > 1e-250 && s < 1e250 {
        return s.sqrt();
    }
    let big = a.iter().fold(0.0f64, |m, x| m.max(x.re().abs()).max(x.im().abs()));
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    let e = exponent(big);
    let s: f64 = a
        .iter()
        .map(|x| {
            let x = x.ldexp(-e);
            x.re() * x.re() + x.im() * x.im()
        })
        .sum();
    ldexp(s.sqrt(), e)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_divided_by_zero_is_nan() {
        // a residue whose denominator is 0 is infinite, whatever its numerator
        let zero = Wide::of(C64::ZERO);
        for a in [C64::ZERO, C64::ONE, C64::new(-1e-300, 1e300)] {
            assert_eq!(Wide::of(a).over(zero).value(-5), C64::infinity());
        }
    }

    #[test]
    fn long_sums_do_not_drift() {
        // n equal terms round alike: at most 1024 block sums and 128 terms a lane here, so less than 6e-14
        let n = 1 << 20;
        for x in [0.1, 0.7, 1.0 / 3.0] {
            let exact = x * x * n as f64;
            let r = f64::dotc(&vec![x; n], &vec![1.0; n]) * x;
            assert!((r / exact - 1.0).abs() < 6e-14, "{x} {:e}", r / exact - 1.0);
            let c = C64::new(x, -x);
            let r = C64::dotc(&vec![c; n], &vec![C64::ONE; n]);
            assert!((r.re / (x * n as f64) - 1.0).abs() < 6e-14 && (r.im / (x * n as f64) - 1.0).abs() < 6e-14, "{x} {r:?}");
        }
    }

    #[test]
    fn powers_of_two() {
        for x in [1.0, 1.7, -3e-310, 5e-324, 1e308, -2.5e-200] {
            for e in [-2100, -1100, -1074, -1023, -500, -1, 0, 1, 700, 1023, 2098] {
                // the same by single steps, which round at most once on the way down when they start above 2^-1022
                let (mut y, mut k) = (x, e);
                while k > 0 {
                    y *= 2.0;
                    k -= 1;
                }
                if e < 0 {
                    let low = exponent(x) + e;
                    let first = if low < -1022 { (exponent(x) + 1022).max(0) } else { -e };
                    for _ in 0..first {
                        y *= 0.5;
                    }
                    let left = -e - first;
                    y = if left > 1000 { 0.0 * y } else { y * 0.5f64.powi(left) };
                }
                assert_eq!(ldexp(x, e), y, "{x:e} {e}");
            }
        }
    }
}
