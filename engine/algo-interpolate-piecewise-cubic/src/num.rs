//! The arithmetic of the slope rules: doubles; pairs of doubles; and either with a separate exponent, for data whose
//! secants or products leave the range of a double. The rules in slopes.rs are written once, for all four.
use crate::dd::Dw;
use std::ops::{Add, Div, Mul, Sub};

/// 2^e; 0 or infinity if that isn't a double.
pub(crate) fn pow2(e: i32) -> f64 {
    match e {
        -1022..=1023 => f64::from_bits(((1023 + e) as u64) << 52),
        -1074..=-1023 => f64::from_bits(1u64 << (e + 1074)),
        1024.. => f64::INFINITY,
        _ => 0.0,
    }
}

/// v = m 2^e with 1 <= |m| < 2. Zero, NaN and infinities: e = 0.
pub(crate) fn split(v: f64) -> (f64, i32) {
    if v == 0.0 || !v.is_finite() {
        return (v, 0);
    }
    let field = |v: f64| ((v.to_bits() >> 52) & 0x7ff) as i32;
    let (v, add) = if field(v) == 0 { (v * pow2(60), -60) } else { (v, 0) };
    let e = field(v) - 1023;
    (v * pow2(-e.min(1022)) * if e > 1022 { 0.5 } else { 1.0 }, e + add)
}

/// v 2^e, rounded once.
pub(crate) fn ldexp(v: f64, e: i32) -> f64 {
    if e == 0 {
        return v;
    }
    let (m, k) = split(v);
    let e = k.saturating_add(e);
    if v == 0.0 || !v.is_finite() {
        v
    } else if e > 1023 {
        f64::INFINITY.copysign(v)
    } else if e >= -1022 {
        m * pow2(e)
    } else {
        // (2^-1022 m is normal, so only the last product rounds)
        m * pow2(-1022) * pow2(e.saturating_add(1022))
    }
}

pub(crate) trait Num: Copy + From<f64> + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> {
    /// The value rounded to m 2^e. For a plain number e = 0.
    fn parts(self) -> (f64, i32);
    /// A double with the sign of the value (NaN for NaN).
    fn lead(self) -> f64 {
        self.parts().0
    }
    fn neg(self) -> Self {
        Self::from(-1.0) * self
    }
    fn abs(self) -> Self {
        if self.lead() < 0.0 { self.neg() } else { self }
    }
    fn less(self, o: Self) -> bool {
        (self - o).lead() < 0.0
    }
    /// self/o. For pairs: nearer than the proved bound of `/` wherever the quotient is close to a double (PROVENANCE.md, "Secants").
    fn over(self, o: Self) -> Self {
        self / o
    }
}
impl Num for f64 {
    fn parts(self) -> (f64, i32) {
        (self, 0)
    }
    fn neg(self) -> f64 {
        -self
    }
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    fn less(self, o: f64) -> bool {
        self < o
    }
}

/// Pairs of doubles: dd.rs, which names the paper and the proved error of each operation.
impl Num for Dw {
    fn parts(self) -> (f64, i32) {
        (self.hi, 0)
    }
    fn neg(self) -> Dw {
        Dw::neg(self)
    }
    fn over(self, o: Dw) -> Dw {
        // (the double next to the quotient, then the quotient of what is left)
        let q = (self / o).hi;
        // (never so in this pack, whose pairs stay far from the limit: without this line an infinite quotient would become NaN)
        if q.is_infinite() {
            return Dw::from_f64(q);
        }
        (self - o.mul_f64(q)) / o + q
    }
}

/// A number that can sit under a separate exponent.
pub(crate) trait Core: Num {
    fn scaled(self, by: f64) -> Self;
}
impl Core for f64 {
    fn scaled(self, by: f64) -> f64 {
        self * by
    }
}
impl Core for Dw {
    // (`by` is a power of two and nothing leaves the range: both products are exact, so hi stays hi + lo rounded)
    fn scaled(self, by: f64) -> Dw {
        Dw::new(self.hi * by, self.lo * by)
    }
}

/// v 2^e, with the leading double of v in [1, 2) in absolute value, or zero or NaN with e = 0. Nothing overflows or underflows, and
/// the operations round exactly as those of T do on data in the middle of the range.
#[derive(Clone, Copy)]
pub(crate) struct Wide<T>(T, i32);
/// Beyond this difference of exponents the smaller term can't change a sum, not even of pairs.
const APART: i32 = 300;

fn wide<T: Core>(v: T, e: i32) -> Wide<T> {
    let a = v.lead();
    if a == 0.0 || !a.is_finite() {
        return Wide(v, 0);
    }
    let k = split(a).1;
    Wide(v.scaled(pow2(-k)), e + k)
}
impl Wide<f64> {
    pub(crate) fn pair(self) -> Wide<Dw> {
        Wide(Dw::from_f64(self.0), self.1)
    }
}
impl<T: Core> From<f64> for Wide<T> {
    fn from(v: f64) -> Self {
        let (m, e) = split(v);
        Wide(T::from(m), e)
    }
}
impl<T: Core> Add for Wide<T> {
    type Output = Self;
    fn add(self, o: Self) -> Self {
        if self.0.lead() == 0.0 {
            return o;
        }
        if o.0.lead() == 0.0 {
            return self;
        }
        let (a, b) = if self.1 >= o.1 { (self, o) } else { (o, self) };
        if a.0.lead().is_nan() || b.0.lead().is_nan() {
            return Wide(T::from(f64::NAN), 0);
        }
        if a.1 - b.1 > APART { a } else { wide(a.0 + b.0.scaled(pow2(b.1 - a.1)), a.1) }
    }
}
impl<T: Core> Sub for Wide<T> {
    type Output = Self;
    fn sub(self, o: Self) -> Self {
        self + Wide(o.0.neg(), o.1)
    }
}
impl<T: Core> Mul for Wide<T> {
    type Output = Self;
    fn mul(self, o: Self) -> Self {
        wide(self.0 * o.0, self.1 + o.1)
    }
}
impl<T: Core> Div for Wide<T> {
    type Output = Self;
    fn div(self, o: Self) -> Self {
        wide(self.0 / o.0, self.1 - o.1)
    }
}
impl<T: Core> Num for Wide<T> {
    fn parts(self) -> (f64, i32) {
        (self.0.parts().0, self.1)
    }
    fn over(self, o: Self) -> Self {
        wide(self.0.over(o.0), self.1 - o.1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A quotient out of range is infinite, as with `/`, not NaN; the nearest ones to it that are doubles are exact.
    #[test]
    fn over_at_the_limit() {
        let n = Dw::from_f64;
        for s in [1.0, -1.0] {
            assert_eq!(n(s * 1e300).over(n(1e-300)).hi, s * f64::INFINITY);
            assert_eq!(n(s * pow2(1000)).over(n(pow2(-20))).hi, s * pow2(1020));
        }
        assert!(n(f64::NAN).over(n(1.0)).hi.is_nan());
    }
}
