//! The integers of a search: 128 bits with every operation checked, or big ones.  `None` is an overflow, after which
//! the whole call starts again in big integers: a wrapped value is never used.

use num_integer::{Integer, Roots};
use num_traits::{Signed, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

/// The largest integer below which every integer is a double.
const EXACT: i128 = 1 << 53;

pub trait Num: Clone + Ord {
    fn of(x: &BigInt) -> Option<Self>;
    fn small(x: i64) -> Self;
    fn add(&self, o: &Self) -> Option<Self>;
    fn sub(&self, o: &Self) -> Option<Self>;
    fn mul(&self, o: &Self) -> Option<Self>;
    /// The quotient rounded down; o > 0.
    fn floor(&self, o: &Self) -> Option<Self>;
    /// The largest s with s^2 <= self; self >= 0.
    fn root(&self) -> Self;
    fn sign(&self) -> i32;
    fn big(&self) -> BigInt;
    /// As a double, if it is one exactly.
    fn double(&self) -> Option<f64>;

    fn neg(&self) -> Option<Self> {
        Self::small(0).sub(self)
    }

    /// The quotient rounded up; o > 0.
    fn ceil(&self, o: &Self) -> Option<Self> {
        self.neg()?.floor(o)?.neg()
    }

    fn square(&self) -> Option<Self> {
        self.mul(self)
    }
}

impl Num for i128 {
    fn of(x: &BigInt) -> Option<i128> {
        x.to_i128()
    }
    fn small(x: i64) -> i128 {
        x.into()
    }
    #[inline]
    fn add(&self, o: &i128) -> Option<i128> {
        self.checked_add(*o)
    }
    #[inline]
    fn sub(&self, o: &i128) -> Option<i128> {
        self.checked_sub(*o)
    }
    #[inline]
    fn mul(&self, o: &i128) -> Option<i128> {
        self.checked_mul(*o)
    }
    #[inline]
    fn floor(&self, o: &i128) -> Option<i128> {
        self.checked_div_euclid(*o) // (o > 0: Euclid's quotient is the floor)
    }
    fn root(&self) -> i128 {
        self.isqrt()
    }
    fn sign(&self) -> i32 {
        self.signum() as i32
    }
    fn big(&self) -> BigInt {
        BigInt::from(*self)
    }
    fn double(&self) -> Option<f64> {
        (self.unsigned_abs() <= EXACT as u128).then_some(*self as f64)
    }
}

impl Num for BigInt {
    fn of(x: &BigInt) -> Option<BigInt> {
        Some(x.clone())
    }
    fn small(x: i64) -> BigInt {
        BigInt::from(x)
    }
    fn add(&self, o: &BigInt) -> Option<BigInt> {
        Some(self + o)
    }
    fn sub(&self, o: &BigInt) -> Option<BigInt> {
        Some(self - o)
    }
    fn mul(&self, o: &BigInt) -> Option<BigInt> {
        Some(self * o)
    }
    fn floor(&self, o: &BigInt) -> Option<BigInt> {
        Some(Integer::div_floor(self, o))
    }
    fn root(&self) -> BigInt {
        Roots::sqrt(self)
    }
    fn sign(&self) -> i32 {
        if self.is_zero() { 0 } else if self.is_negative() { -1 } else { 1 }
    }
    fn big(&self) -> BigInt {
        self.clone()
    }
    fn double(&self) -> Option<f64> {
        self.to_i128()?.double()
    }
}
