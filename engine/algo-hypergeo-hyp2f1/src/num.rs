//! The two real number types the method is written for once (`Re`): `Dd`
//! (double-double with an error bound, fast) and the engine's `Ball` (any
//! precision). Both enclose the exact value, whatever is computed.
//! `Fld` adds the complex numbers over either, as rectangles.

use crate::dd::Dd;
use crate::par::Par;
use sagebrush_ball::{Ball, Mag};
use sagebrush_bigint::BigInt;

/// Exact sums of doubles in `Ball`: more than the 2100 bits doubles span.
const EXACT: u64 = 5000;

/// An upper bound for a modulus or an error; every operation rounds up.
pub trait Bound: Copy {
    fn of(x: f64) -> Self;
    fn plus(self, o: Self) -> Self;
    fn times(self, o: Self) -> Self;
    /// The smaller of two valid bounds (NaN: no bound).
    fn least(self, o: Self) -> Self;
}
impl Bound for f64 {
    fn of(x: f64) -> f64 {
        x
    }
    fn plus(self, o: f64) -> f64 {
        (self + o) * (1.0 + 1e-15)
    }
    fn times(self, o: f64) -> f64 {
        // (an underflow to 0 is covered by the least double)
        self * o * (1.0 + 1e-15) + 5e-324
    }
    fn least(self, o: f64) -> f64 {
        if self < o || o.is_nan() { self } else { o }
    }
}
impl Bound for Mag {
    fn of(x: f64) -> Mag {
        if !(x < f64::INFINITY) {
            return Mag::INF;
        }
        if x <= 0.0 {
            return Mag::ZERO;
        }
        // (31 leading bits of a normal double, and one more)
        let x = x.max(1e-300);
        let b = x.to_bits();
        let m = ((b & ((1 << 52) - 1)) | (1 << 52)) >> 22;
        Mag::from_u64(m + 1).mul_2exp((b >> 52) as i64 - 1075 + 22)
    }
    fn plus(self, o: Mag) -> Mag {
        self.add(o)
    }
    fn times(self, o: Mag) -> Mag {
        self.mul(o)
    }
    fn least(self, o: Mag) -> Mag {
        if self < o { self } else { o }
    }
}

/// A real number with an error bound; `p` is the precision in bits (ignored by `Dd`).
pub trait Re: Clone {
    fn num(x: f64) -> Self;
    fn par(x: &Par) -> Self;
    fn add(&self, o: &Self, p: u64) -> Self;
    fn sub(&self, o: &Self, p: u64) -> Self;
    fn mul(&self, o: &Self, p: u64) -> Self;
    fn div(&self, o: &Self, p: u64) -> Option<Self>;
    fn neg(&self) -> Self;
    fn half(&self) -> Self;
    fn exp(&self, p: u64) -> Option<Self>;
    fn ln(&self, p: u64) -> Option<Self>;
    fn sincos(&self, p: u64) -> Option<(Self, Self)>;
    fn atan2(y: &Self, x: &Self, p: u64) -> Option<Self>;
    fn pi(p: u64) -> Self;
    /// (L, P): Gamma(x) = e^L / P, for x certainly positive.
    fn gamma_parts(&self, p: u64) -> Option<(Self, Self)>;
    fn digamma(&self, p: u64) -> Option<Self>;
    /// The error grown by |by| f, f >= 0 (NaN or infinite f: no information left).
    fn widen(&self, by: &Self, f: f64) -> Self;
    /// An upper bound for |x|, infinite when a double can't hold it.
    fn up(&self) -> f64;
    type R: Bound;
    /// The price of a term at p bits, about 5 ns each.
    fn cost(p: u64) -> u64;
    /// The midpoint, exact, and the bound for the error apart.
    fn split(&self) -> (Self, Self::R);
    fn grow(&self, r: Self::R) -> Self;
    /// `up`, without a double's range.
    fn upper(&self) -> Self::R;
    /// About log2 |x| (-infinity for 0), for decisions about cost only.
    fn lg(&self) -> f64;
    /// About log2 of the error bound.
    fn lg_err(&self) -> f64;
    /// The nearest double and a bound for |x - it|.
    fn round(&self) -> (f64, f64);
}

/// The binary exponent and a little more of a finite x > 0.
pub fn lg(x: f64) -> f64 {
    if x == 0.0 {
        return f64::NEG_INFINITY;
    }
    if !x.is_finite() {
        return f64::INFINITY;
    }
    let (y, k) = if x.abs() < 1e-290 { (x.abs() * 2f64.powi(200), -200.0) } else { (x.abs(), 0.0) };
    let b = y.to_bits();
    let m = f64::from_bits((b & ((1 << 52) - 1)) | (1023 << 52));
    k + ((b >> 52) as f64 - 1023.0) + (m - 1.0)
}

impl Re for Dd {
    fn num(x: f64) -> Dd {
        Dd::exact(x)
    }
    fn par(x: &Par) -> Dd {
        // (from the largest component down: each sum is a sum of enclosures)
        match x.parts() {
            [] => Dd::ZERO,
            [a] => Dd::exact(*a),
            v => v.iter().rev().fold(Dd::ZERO, |s, &c| if s.h == 0.0 { Dd::exact(c) } else { Dd::add(s, Dd::exact(c)) }),
        }
    }
    #[inline]
    fn add(&self, o: &Dd, _: u64) -> Dd {
        Dd::add(*self, *o)
    }
    #[inline]
    fn sub(&self, o: &Dd, _: u64) -> Dd {
        Dd::sub(*self, *o)
    }
    #[inline]
    fn mul(&self, o: &Dd, _: u64) -> Dd {
        Dd::mul(*self, *o)
    }
    #[inline]
    fn div(&self, o: &Dd, _: u64) -> Option<Dd> {
        Dd::div(*self, *o)
    }
    #[inline]
    fn neg(&self) -> Dd {
        Dd::neg(*self)
    }
    fn half(&self) -> Dd {
        Dd::half(*self)
    }
    fn exp(&self, _: u64) -> Option<Dd> {
        Dd::exp(*self)
    }
    fn ln(&self, _: u64) -> Option<Dd> {
        Dd::ln(*self)
    }
    fn sincos(&self, _: u64) -> Option<(Dd, Dd)> {
        Dd::sincos(*self)
    }
    fn atan2(y: &Dd, x: &Dd, _: u64) -> Option<Dd> {
        Dd::atan2(*y, *x)
    }
    fn pi(_: u64) -> Dd {
        Dd::pi()
    }
    fn gamma_parts(&self, _: u64) -> Option<(Dd, Dd)> {
        Dd::gamma_parts(*self)
    }
    fn digamma(&self, _: u64) -> Option<Dd> {
        Dd::digamma(*self)
    }
    fn widen(&self, by: &Dd, f: f64) -> Dd {
        // (`times`: a product that underflows leaves the least double)
        if by.is_zero() || f == 0.0 { *self } else { Dd::widen(*self, Dd::up(*by).times(f)) }
    }
    type R = f64;
    fn cost(_: u64) -> u64 {
        30
    }
    fn split(&self) -> (Dd, f64) {
        (Dd { e: 0.0, ..*self }, self.e)
    }
    fn grow(&self, r: f64) -> Dd {
        Dd::widen(*self, r)
    }
    fn upper(&self) -> f64 {
        Dd::up(*self)
    }
    fn up(&self) -> f64 {
        let u = Dd::up(*self);
        if u.is_nan() { f64::INFINITY } else { u }
    }
    fn lg(&self) -> f64 {
        if self.e.is_nan() { f64::INFINITY } else { lg(self.h) }
    }
    fn lg_err(&self) -> f64 {
        if self.e.is_nan() { f64::INFINITY } else { lg(self.e) }
    }
    fn round(&self) -> (f64, f64) {
        // (h is the double nearest to h + l: |l| <= ulp(h)/2 after every operation)
        let e = (self.l.abs() + self.e) * (1.0 + 1e-14);
        if e.is_finite() { (self.h, e) } else { (self.h, f64::INFINITY) }
    }
}

/// An upper bound for a `Mag` as a double.
fn mag_up(m: Mag) -> f64 {
    let Some((_, e)) = m.to_dyadic() else { return f64::INFINITY };
    if m.is_zero() {
        return 0.0;
    }
    let top = m.top();
    if top > 1023 {
        return f64::INFINITY;
    }
    if top <= -1074 {
        return 5e-324; // (m < 2^top)
    }
    // (32 bits of mantissa: exact unless subnormal, then padded)
    let (k, _) = m.to_dyadic().unwrap_or_default();
    scale(num_u64(&k) as f64, e) * (1.0 + 1e-15) + 5e-324
}

/// x 2^k for |x| < 2^64 (rounded once: the first factors are exact).
fn scale(mut x: f64, mut k: i64) -> f64 {
    k = k.clamp(-5000, 5000);
    while k > 900 {
        x *= 2f64.powi(900);
        k -= 900;
    }
    // (down: stay normal until the last factor)
    while k < -900 {
        if k < -1900 {
            return x * 0.0;
        }
        x *= 2f64.powi(-900);
        k += 900;
    }
    x * 2f64.powi(k as i32)
}

/// The double nearest m 2^e (ties to even), subnormals and overflow included.
fn nearest(m: &BigInt, e: i64) -> f64 {
    let bits = m.bits() as i64;
    if bits == 0 {
        return 0.0;
    }
    let neg = *m < BigInt::from(0);
    let a = if neg { -m } else { m.clone() };
    let top = bits + e; // 2^(top-1) <= |x| < 2^top
    let r = if top > 1024 {
        f64::INFINITY
    } else if top < -1074 {
        0.0
    } else {
        // keep the bits from 2^ulp up
        let ulp = (top - 53).max(-1074);
        let s = ulp - e;
        let mut q: BigInt = if s > 0 { &a >> s as u64 } else { a.clone() };
        if s > 0 {
            let tail: BigInt = &a - (&q << s as u64);
            let half = BigInt::from(1) << (s - 1) as u64;
            let odd = q.bit(0);
            if tail > half || (tail == half && odd) {
                q += 1u32;
            }
        }
        let shift = if s > 0 { ulp } else { e };
        // q < 2^53 + 1 when s > 0; else m has at most 53 bits and is exact
        let k: u64 = num_u64(&q);
        ldexp_exact(k, shift)
    };
    if neg { -r } else { r }
}

fn num_u64(q: &BigInt) -> u64 {
    let mut v = 0;
    sagebrush_bigint::for_each_u64_limb(q, |l| {
        if v == 0 {
            v = l
        }
    });
    v
}

/// k 2^e, k <= 2^53, the result representable or beyond the largest double.
fn ldexp_exact(k: u64, e: i64) -> f64 {
    let x = k as f64;
    if e < -1000 {
        // k 2^e is a multiple of 2^-1074: the last product is exact
        x * 2f64.powi(-1000) * 2f64.powi((e + 1000) as i32)
    } else if e > 971 {
        x * 2f64.powi(971) * 2f64.powi((e - 971).min(1000) as i32)
    } else {
        x * 2f64.powi(e as i32)
    }
}

pub fn ball(x: f64) -> Ball {
    Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate)
}

impl Re for Ball {
    fn num(x: f64) -> Ball {
        ball(x)
    }
    fn par(x: &Par) -> Ball {
        x.parts().iter().fold(Ball::zero(), |s, &c| s.add(&ball(c), EXACT))
    }
    fn add(&self, o: &Ball, p: u64) -> Ball {
        Ball::add(self, o, p)
    }
    fn sub(&self, o: &Ball, p: u64) -> Ball {
        Ball::sub(self, o, p)
    }
    fn mul(&self, o: &Ball, p: u64) -> Ball {
        Ball::mul(self, o, p)
    }
    fn div(&self, o: &Ball, p: u64) -> Option<Ball> {
        Ball::div(self, o, p)
    }
    fn neg(&self) -> Ball {
        Ball::neg(self)
    }
    fn half(&self) -> Ball {
        self.mul_2exp(-1)
    }
    fn exp(&self, p: u64) -> Option<Ball> {
        if !(self.up() < 1e9) {
            return None;
        }
        Ball::exp(self, p)
    }
    fn ln(&self, p: u64) -> Option<Ball> {
        self.log(p)
    }
    fn sincos(&self, p: u64) -> Option<(Ball, Ball)> {
        if !(self.up() < 1e12) {
            return None;
        }
        Some((self.sin(p)?, self.cos(p)?))
    }
    fn atan2(y: &Ball, x: &Ball, p: u64) -> Option<Ball> {
        if !(y.is_finite() && x.is_finite()) {
            return None;
        }
        // (the quotient of the smaller by the larger; pi/2 or pi added)
        let hp = sagebrush_ball::pi(p + 8).mul_2exp(-1);
        if x.is_nonzero() && x.lower_abs() >= y.upper_abs() {
            let a = y.div(x, p + 8)?.atan(p + 8);
            return Some(match (x.is_positive(), y.is_negative()) {
                (true, _) => a,
                (false, false) => a.add(&hp.mul_2exp(1), p),
                (false, true) => a.sub(&hp.mul_2exp(1), p),
            });
        }
        if !y.is_nonzero() {
            return None;
        }
        let a = x.div(y, p + 8)?.atan(p + 8);
        Some(if y.is_positive() { hp.sub(&a, p) } else { hp.neg().sub(&a, p) })
    }
    fn pi(p: u64) -> Ball {
        sagebrush_ball::pi(p)
    }
    fn gamma_parts(&self, p: u64) -> Option<(Ball, Ball)> {
        Some((sagebrush_ball::lgamma(self, p)?, Ball::one()))
    }
    fn digamma(&self, p: u64) -> Option<Ball> {
        sagebrush_ball::digamma(self, p)
    }
    fn widen(&self, by: &Ball, f: f64) -> Ball {
        if !(f >= 0.0 && f < 1e300) {
            return Ball::indeterminate();
        }
        // (f rounded up to a power of two at most doubles a negligible term)
        let k = if f == 0.0 { return self.clone() } else { lg(f).ceil() as i64 + 1 };
        self.add_error(by.upper_abs().mul_2exp(k))
    }
    type R = Mag;
    fn cost(p: u64) -> u64 {
        300 + p
    }
    fn split(&self) -> (Ball, Mag) {
        let (m, e) = self.mid();
        (Ball::exact(m, e), self.rad())
    }
    fn grow(&self, r: Mag) -> Ball {
        self.add_error(r)
    }
    fn upper(&self) -> Mag {
        self.upper_abs()
    }
    fn up(&self) -> f64 {
        mag_up(self.upper_abs())
    }
    fn lg(&self) -> f64 {
        let (m, e) = self.mid();
        if !self.is_finite() {
            f64::INFINITY
        } else if m.bits() == 0 {
            f64::NEG_INFINITY
        } else {
            (m.bits() as i64 + e) as f64
        }
    }
    fn lg_err(&self) -> f64 {
        let r = self.rad();
        if r.is_inf() {
            f64::INFINITY
        } else if r.is_zero() {
            f64::NEG_INFINITY
        } else {
            r.top() as f64
        }
    }
    fn round(&self) -> (f64, f64) {
        if !self.is_finite() {
            return (f64::NAN, f64::INFINITY);
        }
        let (m, e) = self.mid();
        let v = nearest(&m, e);
        if !v.is_finite() {
            return (v, f64::INFINITY);
        }
        (v, mag_up(self.sub(&ball(v), EXACT).upper_abs()))
    }
}

#[derive(Clone, Debug)]
pub struct Cx<T> {
    pub re: T,
    pub im: T,
}

/// Real or complex numbers over `T`.
pub trait Fld<T: Re>: Clone {
    /// The price of a term, over the real one's.
    const PARTS: u64;
    fn real(x: T) -> Self;
    /// x + iy (y is dropped by the real numbers: only called when complex)
    fn of(x: T, y: T) -> Self;
    fn re(&self) -> &T;
    /// The imaginary part, for complex numbers.
    fn im(&self) -> Option<&T>;
    fn add_k(&self, o: &Self, p: u64) -> Self;
    fn mul_k(&self, o: &Self, p: u64) -> Self;
    fn scale(&self, k: &T, p: u64) -> Self;
    fn div_k(&self, o: &Self, p: u64) -> Option<Self>;
    fn neg_k(&self) -> Self;
    fn exp_k(&self, p: u64) -> Option<Self>;
    fn widen_k(&self, by: &Self, f: f64) -> Self;
    fn up_k(&self) -> f64;
    fn lg_k(&self) -> f64;
    /// The midpoint, exact, and a bound for the modulus of the error.
    fn split_k(&self) -> (Self, T::R);
    /// An error of modulus at most r more.
    fn grow_k(&self, r: T::R) -> Self;
    fn upper_k(&self) -> T::R;
    fn sub_k(&self, o: &Self, p: u64) -> Self {
        self.add_k(&o.neg_k(), p)
    }
}

impl<T: Re> Fld<T> for T {
    const PARTS: u64 = 1;
    fn real(x: T) -> T {
        x
    }
    fn of(x: T, _: T) -> T {
        x
    }
    fn re(&self) -> &T {
        self
    }
    fn im(&self) -> Option<&T> {
        None
    }
    #[inline]
    fn add_k(&self, o: &T, p: u64) -> T {
        Re::add(self, o, p)
    }
    #[inline]
    fn mul_k(&self, o: &T, p: u64) -> T {
        Re::mul(self, o, p)
    }
    #[inline]
    fn scale(&self, k: &T, p: u64) -> T {
        Re::mul(self, k, p)
    }
    fn div_k(&self, o: &T, p: u64) -> Option<T> {
        Re::div(self, o, p)
    }
    fn neg_k(&self) -> T {
        Re::neg(self)
    }
    fn exp_k(&self, p: u64) -> Option<T> {
        Re::exp(self, p)
    }
    fn widen_k(&self, by: &T, f: f64) -> T {
        Re::widen(self, by, f)
    }
    fn split_k(&self) -> (T, T::R) {
        self.split()
    }
    fn grow_k(&self, r: T::R) -> T {
        self.grow(r)
    }
    fn upper_k(&self) -> T::R {
        self.upper()
    }
    fn up_k(&self) -> f64 {
        Re::up(self)
    }
    fn lg_k(&self) -> f64 {
        Re::lg(self)
    }
}

impl<T: Re> Fld<T> for Cx<T> {
    const PARTS: u64 = 3;
    fn real(x: T) -> Self {
        Cx { re: x, im: T::num(0.0) }
    }
    fn of(re: T, im: T) -> Self {
        Cx { re, im }
    }
    fn re(&self) -> &T {
        &self.re
    }
    fn im(&self) -> Option<&T> {
        Some(&self.im)
    }
    #[inline]
    fn add_k(&self, o: &Self, p: u64) -> Self {
        Cx { re: self.re.add(&o.re, p), im: self.im.add(&o.im, p) }
    }
    #[inline]
    fn mul_k(&self, o: &Self, p: u64) -> Self {
        Cx {
            re: self.re.mul(&o.re, p).sub(&self.im.mul(&o.im, p), p),
            im: self.re.mul(&o.im, p).add(&self.im.mul(&o.re, p), p),
        }
    }
    #[inline]
    fn scale(&self, k: &T, p: u64) -> Self {
        Cx { re: self.re.mul(k, p), im: self.im.mul(k, p) }
    }
    fn div_k(&self, o: &Self, p: u64) -> Option<Self> {
        // (scaled by the larger part of o: no overflow in Dd)
        let q = p + 8;
        if o.re.up() >= o.im.up() {
            let r = o.im.div(&o.re, q)?;
            let d = o.re.add(&o.im.mul(&r, q), q);
            Some(Cx {
                re: self.re.add(&self.im.mul(&r, q), q).div(&d, p)?,
                im: self.im.sub(&self.re.mul(&r, q), q).div(&d, p)?,
            })
        } else {
            let r = o.re.div(&o.im, q)?;
            let d = o.im.add(&o.re.mul(&r, q), q);
            Some(Cx {
                re: self.re.mul(&r, q).add(&self.im, q).div(&d, p)?,
                im: self.im.mul(&r, q).sub(&self.re, q).div(&d, p)?,
            })
        }
    }
    fn neg_k(&self) -> Self {
        Cx { re: self.re.neg(), im: self.im.neg() }
    }
    fn exp_k(&self, p: u64) -> Option<Self> {
        let (s, c) = self.im.sincos(p + 8)?;
        let r = self.re.exp(p + 8)?;
        Some(Cx { re: r.mul(&c, p), im: r.mul(&s, p) })
    }
    /// (each part by the modulus of `by`, at most |re| + |im|)
    fn widen_k(&self, by: &Self, f: f64) -> Self {
        let w = |x: &T| x.widen(&by.re, f).widen(&by.im, f);
        Cx { re: w(&self.re), im: w(&self.im) }
    }
    fn split_k(&self) -> (Self, T::R) {
        let ((re, r), (im, s)) = (self.re.split(), self.im.split());
        (Cx { re, im }, r.plus(s))
    }
    fn grow_k(&self, r: T::R) -> Self {
        Cx { re: self.re.grow(r), im: self.im.grow(r) }
    }
    fn upper_k(&self) -> T::R {
        // (as a double when that is in range, else at most the sum)
        let m = self.up_k();
        if m > 1e-290 && m < 1e290 { T::R::of(m) } else { self.re.upper().plus(self.im.upper()) }
    }
    fn up_k(&self) -> f64 {
        let (a, b) = (self.re.up(), self.im.up());
        let m = a.max(b);
        if !(m > 0.0 && m < f64::INFINITY) {
            return m;
        }
        let r = a.min(b) / m;
        m * (1.0 + r * r).sqrt() * (1.0 + 1e-15) + 5e-324
    }
    fn lg_k(&self) -> f64 {
        self.re.lg().max(self.im.lg())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// By hand: ties to even, the last subnormal's half, the largest double's
    /// upper neighbour; and `mag_up` against the numbers themselves.
    #[test]
    fn rounding_to_doubles() {
        let n = |m: i64, e: i64| nearest(&BigInt::from(m), e);
        let t = 1i64 << 53;
        let f = t as f64;
        assert_eq!((n(t + 1, 0), n(t + 3, 0), n(2 * t + 3, -1)), (f, f + 4.0, f + 2.0));
        assert_eq!((n(-t - 1, 0), n(-t - 3, 0), n(0, 5)), (-f, -f - 4.0, 0.0));
        // (from 2^55 on doubles are 8 apart)
        assert_eq!((n(4 * t + 4, 0), n(4 * t + 5, 0), n(4 * t + 12, 0)), (4.0 * f, 4.0 * f + 8.0, 4.0 * f + 16.0));
        // 1/2, 3/2 and 5/4 of the least double; 1/4 of it
        assert_eq!((n(1, -1075), n(3, -1075), n(5, -1076), n(1, -1076)), (0.0, 1e-323, 5e-324, 0.0));
        // 2^1024 - 2^970 is halfway to 2^1024
        assert_eq!((n(t - 1, 971), n(2 * t - 1, 970), n(4 * t - 3, 969)), (f64::MAX, f64::INFINITY, f64::MAX));
        for (m, e) in [(1u64, 0i64), (3, -40), (1, -1074), (5, -1080), (7, 900)] {
            let (x, u) = (m as f64 * 2f64.powi(e.max(-1000) as i32) * 2f64.powi((e + 1000).min(0) as i32), mag_up(Mag::from_u64(m).mul_2exp(e)));
            assert!(u >= x && u <= x * (1.0 + 1e-8) + 1e-323, "{m} {e}: {u:e} {x:e}");
        }
        assert_eq!((mag_up(Mag::ZERO), mag_up(Mag::INF)), (0.0, f64::INFINITY));
    }
}
