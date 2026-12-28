//! Numbers: binary64 scalars (real and complex), double-double numbers with the exponent kept apart (`Big`), and magnitudes (`Mag`).
//!
//! `Big` holds m 2^e with the largest component of m in [1, 2) and e an i64, so exponents don't over- or underflow. The error of every
//! operation is at most `Scalar::EPS` times the size of the result, for complex sums of the summands (SPEC.md, section 2).
use crate::dd::{two_sum, Dw};
use std::fmt::Debug;
use std::ops::{Add, Mul, Neg, Sub};

/// The unit roundoff, 2^-53.
pub const U: f64 = 1.0 / 9007199254740992.0;

/// 2^k for k from -1022 to 1023.
#[inline]
pub fn pow2(k: i64) -> f64 {
    debug_assert!((-1022..=1023).contains(&k));
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// floor(log2 |x|), x finite and not 0.
#[inline]
pub fn exponent(x: f64) -> i64 {
    let e = (x.to_bits() >> 52 & 0x7ff) as i64;
    if e == 0 {
        let z = (x.to_bits() << 12).leading_zeros() as i64;
        return -1023 - z;
    }
    e - 1023
}

/// x 2^k with one rounding.
pub fn ldexp(x: f64, k: i64) -> f64 {
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    let e = exponent(x);
    // m in [1, 2), exact
    let m = if e < -1022 { x * pow2(1000) * pow2(-e - 1000) } else { f64::from_bits(x.to_bits() & !(0x7ff << 52) | 1023 << 52) };
    let to = e.saturating_add(k);
    if to > 1023 {
        m * f64::INFINITY
    } else if to >= -1022 {
        m * pow2(to)
    } else if to >= -1080 {
        m * pow2(-1022) * pow2(to + 1022)
    } else {
        m * 0.0
    }
}

/// A complex number.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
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
    #[inline]
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C64 {
    type Output = C64;
    #[inline]
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl Neg for C64 {
    type Output = C64;
    #[inline]
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}

/// A complex double-double number.
#[derive(Clone, Copy, Debug)]
pub struct Cw {
    re: Dw,
    im: Dw,
}

/// What `Big` needs of its mantissas.
pub trait Wide: Copy + Debug {
    /// The largest component's absolute value.
    fn big(self) -> f64;
    /// Times p, a power of 2 that keeps the numbers in range.
    fn scale(self, p: f64) -> Self;
    /// Times 2^k for any k.
    fn ldexp(self, k: i64) -> Self;
    fn plus(self, o: Self) -> Self;
    fn times(self, o: Self) -> Self;
    fn over(self, o: Self) -> Self;
    fn minus(self) -> Self;
}

impl Wide for Dw {
    #[inline]
    fn big(self) -> f64 {
        self.hi.abs()
    }
    #[inline]
    fn scale(self, p: f64) -> Dw {
        Dw::new(self.hi * p, self.lo * p)
    }
    fn ldexp(self, k: i64) -> Dw {
        Dw::new(ldexp(self.hi, k), ldexp(self.lo, k))
    }
    #[inline]
    fn plus(self, o: Dw) -> Dw {
        self.add(o)
    }
    #[inline]
    fn times(self, o: Dw) -> Dw {
        self.mul(o)
    }
    #[inline]
    fn over(self, o: Dw) -> Dw {
        self.div(o)
    }
    #[inline]
    fn minus(self) -> Dw {
        self.neg()
    }
}

impl Wide for Cw {
    #[inline]
    fn big(self) -> f64 {
        self.re.big().max(self.im.big())
    }
    #[inline]
    fn scale(self, p: f64) -> Cw {
        Cw { re: self.re.scale(p), im: self.im.scale(p) }
    }
    fn ldexp(self, k: i64) -> Cw {
        Cw { re: self.re.ldexp(k), im: self.im.ldexp(k) }
    }
    #[inline]
    fn plus(self, o: Cw) -> Cw {
        Cw { re: self.re.add(o.re), im: self.im.add(o.im) }
    }
    #[inline]
    fn times(self, o: Cw) -> Cw {
        Cw { re: self.re.mul(o.re).sub(self.im.mul(o.im)), im: self.re.mul(o.im).add(self.im.mul(o.re)) }
    }
    #[inline]
    fn over(self, o: Cw) -> Cw {
        let n = self.times(Cw { re: o.re, im: o.im.neg() });
        let d = o.re.sqr().add(o.im.sqr());
        Cw { re: n.re.div(d), im: n.im.div(d) }
    }
    #[inline]
    fn minus(self) -> Cw {
        Cw { re: self.re.neg(), im: self.im.neg() }
    }
}

mod sealed {
    pub trait Sealed {}
    impl Sealed for f64 {}
    impl Sealed for super::C64 {}
}

/// `f64` or `C64`. The hidden items are the crate's own.
pub trait Scalar:
    sealed::Sealed + Copy + Debug + Default + PartialEq + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Neg<Output = Self> + 'static
{
    #[doc(hidden)]
    type W: Wide;
    /// The relative error of `a * b`, in units of U.
    #[doc(hidden)]
    const TIMES: f64;
    /// The relative error of `over`, in units of U.
    #[doc(hidden)]
    const OVER: f64;
    /// The relative error of an operation of `Big<Self>`.
    #[doc(hidden)]
    const EPS: f64;
    #[doc(hidden)]
    const ONE: Self;
    #[doc(hidden)]
    fn real(x: f64) -> Self;
    #[doc(hidden)]
    fn finite(self) -> bool;
    /// The largest component's absolute value.
    #[doc(hidden)]
    fn big(self) -> f64;
    /// The absolute value, to within 4 U.
    #[doc(hidden)]
    fn size(self) -> f64;
    #[doc(hidden)]
    fn over(self, d: Self) -> Self;
    #[doc(hidden)]
    fn ldexp(self, k: i64) -> Self;
    #[doc(hidden)]
    fn two_sum(self, o: Self) -> (Self, Self);
    #[doc(hidden)]
    fn wide(self) -> Self::W;
    #[doc(hidden)]
    fn real_wide(x: Dw) -> Self::W;
    /// (x + xl) - (y + yl) as mantissa and exponent: exact for xl = yl = 0, but for an error far below U^2 near the end of the range.
    #[doc(hidden)]
    fn apart(x: Self, xl: Self, y: Self, yl: Self) -> (Self::W, i64);
    #[doc(hidden)]
    fn narrow(w: Self::W) -> Self;
    /// How many numbers a mantissa has, and the way to them and back.
    #[doc(hidden)]
    const PARTS: usize;
    #[doc(hidden)]
    fn put(w: Self::W, out: &mut Vec<f64>);
    #[doc(hidden)]
    fn get(from: &[f64]) -> Self::W;
}

fn apart(x: f64, xl: f64, y: f64, yl: f64) -> (Dw, i64) {
    if xl != 0.0 || yl != 0.0 {
        return (Dw::new(x, xl).sub(Dw::new(y, yl)), 0);
    }
    let top = pow2(1022);
    let (x, y, e) = if x.abs() < top && y.abs() < top { (x, y, 0) } else { (x / 4.0, y / 4.0, 2) };
    let (hi, lo) = two_sum(x, -y);
    (Dw::new(hi, lo), e)
}

impl Scalar for f64 {
    type W = Dw;
    const TIMES: f64 = 1.0;
    const OVER: f64 = 1.0;
    const EPS: f64 = 10.0 * U * U;
    const ONE: f64 = 1.0;
    fn real(x: f64) -> f64 {
        x
    }
    #[inline]
    fn finite(self) -> bool {
        self.is_finite()
    }
    #[inline]
    fn big(self) -> f64 {
        self.abs()
    }
    #[inline]
    fn size(self) -> f64 {
        self.abs()
    }
    #[inline]
    fn over(self, d: f64) -> f64 {
        self / d
    }
    fn ldexp(self, k: i64) -> f64 {
        ldexp(self, k)
    }
    #[inline]
    fn two_sum(self, o: f64) -> (f64, f64) {
        two_sum(self, o)
    }
    fn wide(self) -> Dw {
        Dw::from_f64(self)
    }
    fn real_wide(x: Dw) -> Dw {
        x
    }
    #[inline]
    fn apart(x: f64, xl: f64, y: f64, yl: f64) -> (Dw, i64) {
        apart(x, xl, y, yl)
    }
    #[inline]
    fn narrow(w: Dw) -> f64 {
        w.hi
    }
    const PARTS: usize = 2;
    fn put(w: Dw, out: &mut Vec<f64>) {
        out.extend([w.hi, w.lo]);
    }
    fn get(from: &[f64]) -> Dw {
        Dw::new(from[0], from[1])
    }
}

impl Scalar for C64 {
    type W = Cw;
    const TIMES: f64 = 2.83;
    const OVER: f64 = 5.84;
    const EPS: f64 = 30.0 * U * U;
    const ONE: C64 = C64::new(1.0, 0.0);
    fn real(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    #[inline]
    fn finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    #[inline]
    fn big(self) -> f64 {
        self.re.abs().max(self.im.abs())
    }
    #[inline]
    fn size(self) -> f64 {
        let (a, b) = (self.re.abs(), self.im.abs());
        let (a, b) = if a >= b { (a, b) } else { (b, a) };
        if b == 0.0 {
            return a;
        }
        let r = b / a;
        a * (1.0 + r * r).sqrt()
    }
    #[inline]
    fn over(self, d: C64) -> C64 {
        let n = self * C64::new(d.re, -d.im);
        let s = d.re * d.re + d.im * d.im;
        C64::new(n.re / s, n.im / s)
    }
    fn ldexp(self, k: i64) -> C64 {
        C64::new(ldexp(self.re, k), ldexp(self.im, k))
    }
    #[inline]
    fn two_sum(self, o: C64) -> (C64, C64) {
        let (a, b) = (two_sum(self.re, o.re), two_sum(self.im, o.im));
        (C64::new(a.0, b.0), C64::new(a.1, b.1))
    }
    fn wide(self) -> Cw {
        Cw { re: Dw::from_f64(self.re), im: Dw::from_f64(self.im) }
    }
    fn real_wide(x: Dw) -> Cw {
        Cw { re: x, im: Dw::ZERO }
    }
    fn apart(x: C64, xl: C64, y: C64, yl: C64) -> (Cw, i64) {
        let (re, e) = apart(x.re, xl.re, y.re, yl.re);
        let (im, f) = apart(x.im, xl.im, y.im, yl.im);
        // a 0 must not scale a subnormal number away
        if re.hi == 0.0 {
            return (Cw { re, im }, f);
        }
        if im.hi == 0.0 {
            return (Cw { re, im }, e);
        }
        // the exponents are 0 or 2: bring both to the larger one
        let g = e.max(f);
        (Cw { re: re.scale(pow2(e - g)), im: im.scale(pow2(f - g)) }, g)
    }
    #[inline]
    fn narrow(w: Cw) -> C64 {
        C64::new(w.re.hi, w.im.hi)
    }
    const PARTS: usize = 4;
    fn put(w: Cw, out: &mut Vec<f64>) {
        out.extend([w.re.hi, w.re.lo, w.im.hi, w.im.lo]);
    }
    fn get(from: &[f64]) -> Cw {
        Cw { re: Dw::new(from[0], from[1]), im: Dw::new(from[2], from[3]) }
    }
}

/// m 2^e, the largest component of m in [1, 2); 0 has e = 0.
#[derive(Clone, Copy, Debug)]
pub struct Big<T: Scalar> {
    pub m: T::W,
    pub e: i64,
}

impl<T: Scalar> Big<T> {
    pub fn zero() -> Self {
        Big { m: T::default().wide(), e: 0 }
    }
    pub fn one() -> Self {
        Big { m: T::ONE.wide(), e: 0 }
    }
    pub fn of(x: T) -> Self {
        Self::lift(x.wide(), 0)
    }
    /// Any finite mantissa, subnormal ones too (one component of a complex sum can cancel and leave a tiny one).
    #[inline]
    pub fn lift(m: T::W, e: i64) -> Self {
        let b = m.big();
        if b == 0.0 {
            return Self::zero();
        }
        let k = exponent(b);
        if k == 0 {
            return Big { m, e };
        }
        if k.abs() < 900 {
            return Big { m: m.scale(pow2(-k)), e: e + k };
        }
        Big { m: m.ldexp(-k), e: e + k }
    }
    /// How many numbers `save` appends: the mantissa's and the exponent.
    pub const NUMBERS: usize = T::PARTS + 1;
    pub fn save(&self, out: &mut Vec<f64>) {
        T::put(self.m, out);
        // (far below 2^53 in absolute value: exact)
        out.push(self.e as f64);
    }
    /// From `NUMBERS` finite numbers.
    pub fn restore(from: &[f64]) -> Self {
        Self::lift(T::get(from), from[T::PARTS] as i64)
    }
    /// The difference of two points; see `Scalar::apart`.
    #[inline]
    pub fn apart(x: T, xl: T, y: T, yl: T) -> Self {
        let (m, e) = T::apart(x, xl, y, yl);
        Self::lift(m, e)
    }
    #[inline]
    pub fn is_zero(&self) -> bool {
        self.m.big() == 0.0
    }
    #[inline]
    pub fn times(self, o: Self) -> Self {
        Self::lift(self.m.times(o.m), self.e + o.e)
    }
    /// o is not 0.
    #[inline]
    pub fn over(self, o: Self) -> Self {
        Self::lift(self.m.over(o.m), self.e - o.e)
    }
    #[inline]
    pub fn minus(self) -> Self {
        Big { m: self.m.minus(), e: self.e }
    }
    #[inline]
    pub fn plus(self, o: Self) -> Self {
        if o.is_zero() {
            return self;
        }
        if self.is_zero() {
            return o;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > 220 {
            return a;
        }
        Self::lift(a.m.plus(b.m.scale(pow2(-d))), a.e)
    }
    #[inline]
    pub fn size(&self) -> Mag {
        Mag::of(T::narrow(self.m).size(), self.e)
    }
}

/// A magnitude m 2^e, m in [1, 2) or 0, with binary64 rounding in m.
#[derive(Clone, Copy, Debug)]
pub struct Mag {
    m: f64,
    e: i64,
}

impl Mag {
    pub const ZERO: Mag = Mag { m: 0.0, e: 0 };
    pub const ONE: Mag = Mag { m: 1.0, e: 0 };
    /// m 2^e, m finite and >= 0.
    #[inline]
    pub fn of(m: f64, e: i64) -> Mag {
        if m == 0.0 {
            return Mag::ZERO;
        }
        let k = exponent(m);
        if k == 0 {
            Mag { m, e }
        } else if k.abs() < 1000 {
            Mag { m: m * pow2(-k), e: e + k }
        } else {
            Mag { m: ldexp(m, -k), e: e + k }
        }
    }
    #[inline]
    pub fn plus(self, o: Mag) -> Mag {
        if o.m == 0.0 {
            return self;
        }
        if self.m == 0.0 {
            return o;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > 100 {
            return a;
        }
        Mag::of(a.m + b.m * pow2(-d), a.e)
    }
    #[inline]
    pub fn times(self, o: Mag) -> Mag {
        Mag::of(self.m * o.m, self.e + o.e)
    }
    /// o is not 0.
    #[inline]
    pub fn over(self, o: Mag) -> Mag {
        Mag::of(self.m / o.m, self.e - o.e)
    }
    pub fn save(&self) -> [f64; 2] {
        [self.m, self.e as f64]
    }
    pub fn restore(m: f64, e: f64) -> Mag {
        Mag::of(m, e as i64)
    }
    pub fn below(&self, o: &Mag) -> bool {
        o.m != 0.0 && (self.m == 0.0 || (self.e, self.m) < (o.e, o.m))
    }
    /// Times 2^k.
    pub fn shifted(self, k: i64) -> Mag {
        if self.m == 0.0 {
            self
        } else {
            Mag { m: self.m, e: self.e + k }
        }
    }
    pub fn exponent(&self) -> i64 {
        self.e
    }
    pub fn get(self) -> f64 {
        ldexp(self.m, self.e)
    }
}

/// `value` 2^e in binary64, and its error bound when |value - exact| <= `bound`: the last rounding is added. An overflow gives an
/// infinite value and an infinite bound.
pub fn round<T: Scalar>(value: T, bound: f64, e: i64) -> (T, f64) {
    let v = value.ldexp(e);
    // (NaN: a value 0 times an unlimited relative error)
    if !v.finite() || bound.is_nan() {
        return (v, f64::INFINITY);
    }
    let b = ldexp(bound, e) * (1.0 + 4.0 * U);
    (v, if value.big() != 0.0 || bound > 0.0 { with_subnormal(b, v) } else { b })
}

/// Below 2^-969 a rounding to subnormal numbers, in one component or in the bound itself, can be more than the slack in the bound.
fn with_subnormal<T: Scalar>(b: f64, v: T) -> f64 {
    if v.size() < pow2(-969) {
        b + pow2(-1022) * pow2(-51)
    } else {
        b
    }
}

/// v in binary64 with its error bound, when v is within f times `size` of the exact number.
pub fn narrow<T: Scalar>(v: Big<T>, size: Mag, f: f64) -> (T, f64) {
    if size.m == 0.0 {
        return (T::default(), 0.0);
    }
    let m = T::narrow(v.m);
    let r = m.ldexp(v.e);
    if !r.finite() || f.is_infinite() {
        return (r, f64::INFINITY);
    }
    let b = size.times(Mag::of(f, 0)).plus(Mag::of(m.size() * (1.01 * U), v.e)).get();
    (r, with_subnormal(b * (1.0 + 4.0 * U), r))
}

/// The sum of terms with the rounding errors of the additions summed too (Ogita, Rump, Oishi 2005, Algorithm 4.4), and the sum of sizes.
#[derive(Clone, Copy, Default)]
pub struct Sum<T> {
    s: T,
    c: T,
    /// A running sum, up to n U off: good enough in an error bound. `total` is the accurate one.
    pub sizes: f64,
    rest: f64,
}

impl<T: Scalar> Sum<T> {
    #[inline]
    pub fn push(&mut self, t: T) {
        let (s, r) = self.s.two_sum(t);
        self.s = s;
        self.c = self.c + r;
        let (sizes, r) = two_sum(self.sizes, t.size());
        self.sizes = sizes;
        self.rest += r;
    }
    /// The sum of sizes to within 1.01 U, for any number of terms allowed here.
    pub fn total(&self) -> f64 {
        self.sizes + self.rest
    }
    pub fn end(&self) -> T {
        self.s + self.c
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The largest errors met in complex products and quotients: below the constants, and near enough to show that they are needed.
    #[test]
    fn complex_constants() {
        let mut seed = 1u64;
        let mut next = || {
            seed = seed.wrapping_mul(5u64.pow(27)).wrapping_add(1);
            1.0 + (seed >> 12) as f64 / (1u64 << 52) as f64 * 0.3
        };
        let (mut times, mut over) = (0f64, 0f64);
        for _ in 0..200000 {
            let (a, b) = (C64::new(next(), next()), C64::new(next(), next()));
            let far = |v: C64, exact: Big<C64>| {
                let d = Big::of(v).plus(exact.minus()).size().over(exact.size()).get();
                d / U
            };
            times = times.max(far(a * b, Big::of(a).times(Big::of(b))));
            over = over.max(far(a.over(b), Big::of(a).over(Big::of(b))));
        }
        assert!(times > 1.5 && times <= C64::TIMES, "{times}");
        assert!(over > 2.0 && over <= C64::OVER, "{over}");
    }

    #[test]
    fn scaling() {
        let tiny = f64::from_bits(1);
        assert_eq!((exponent(tiny), exponent(1.0), exponent(-f64::MAX), exponent(f64::MIN_POSITIVE / 2.0)), (-1074, 0, 1023, -1023));
        assert_eq!((ldexp(tiny, 1074), ldexp(1.0, -1074), ldexp(-3.0, i64::MIN), ldexp(1.5, 1023)), (1.0, tiny, 0.0, 1.5 * pow2(1023)));
        assert_eq!((ldexp(f64::MAX, 1), ldexp(-1.0, i64::MAX), ldexp(0.0, 5), ldexp(tiny, 2097)), (f64::INFINITY, f64::NEG_INFINITY, 0.0, pow2(1023)));
        // one rounding: 1 + 2^-52 and a tie, to 2^-1074 steps
        assert_eq!((ldexp(1.0 + 2.0 * U, -1074), ldexp(1.5, -1074), ldexp(2.5, -1074), ldexp(1.0, -1075), ldexp(1.0 + 2.0 * U, -1075)), (tiny, 2.0 * tiny, 2.0 * tiny, 0.0, tiny));
    }
}
