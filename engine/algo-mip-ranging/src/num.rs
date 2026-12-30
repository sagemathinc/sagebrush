//! The two number types, exact rationals and f64, and the double-double numbers that the f64 mode computes with.

use sagebrush_bigint::{rational, BigInt, BigRational};
use std::cell::Cell;
use std::cmp::Ordering;
use std::fmt;

/// A number type of programs and answers: `Rat` or `f64`.
pub trait Scalar: Clone + fmt::Debug + PartialEq {
    /// The arithmetic that is used inside.
    type Work: Num;
    fn up(&self) -> Self::Work;
    /// The nearest number of this type.
    fn down(x: &Self::Work) -> Self;
}

/// The arithmetic of the solver. `EXACT` types never round; for the others the methods with a tolerance apply.
pub trait Num: Clone + fmt::Debug + PartialEq {
    const EXACT: bool;
    fn zero() -> Self;
    fn one() -> Self;
    fn add(&self, o: &Self) -> Self;
    fn sub(&self, o: &Self) -> Self;
    fn mul(&self, o: &Self) -> Self;
    /// The quotient; the caller has checked that `o` is not zero (zero divided by zero gives zero in exact types).
    fn div(&self, o: &Self) -> Self;
    fn neg(&self) -> Self;
    fn sgn(&self) -> i32;
    fn compare(&self, o: &Self) -> Ordering;
    /// self - a b; an inexact type returns zero if the result is only rounding noise of the two terms.
    fn sub_mul(&self, a: &Self, b: &Self) -> Self;
    /// The size, for pivot choice and tolerances only.
    fn mag(&self) -> f64;
    fn is_finite(&self) -> bool;
    /// How many products and quotients of this thread were too small to keep their digits. Compared before and after a
    /// computation: if it has grown, some number in it cannot be trusted. Always 0 for exact types.
    fn losses() -> u64 {
        0
    }
    /// This number, for error estimates; zero for exact types, which need none.
    fn noise(size: f64) -> Self;
    fn is_zero(&self) -> bool {
        self.sgn() == 0
    }
}

impl Scalar for f64 {
    type Work = Dd;
    fn up(&self) -> Dd {
        Dd(*self, 0.0)
    }
    fn down(x: &Dd) -> f64 {
        // no negative zero
        x.0 + 0.0
    }
}

/// A double-double number: the unevaluated sum of two f64, the first one the nearest f64 to the sum. About 106 bits as
/// long as nothing overflows or underflows; what overflows ends as a number that is not finite. Sources: PROVENANCE.md.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Dd(f64, f64);

thread_local! {
    static LOSSES: Cell<u64> = const { Cell::new(0) };
}

/// Below this the second part of a product, 2^-53 to 2^-106 of the first, comes near the smallest f64 (4.9e-324).
const SMALL: f64 = 1e-270;

#[cold]
fn lose() {
    LOSSES.with(|n| n.set(n.get().wrapping_add(1)));
}

/// s + e = a + b exactly, s rounded
#[inline]
fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let v = s - a;
    (s, (a - (s - v)) + (b - v))
}

/// The same for |a| >= |b|
#[inline]
fn fast_two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    (s, b - (s - a))
}

/// p + e = a b exactly, p rounded (without a fused multiply-add, which std emulates slowly where the target has none)
#[inline]
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let split = |x: f64| {
        let t = 134_217_729.0 * x;
        let h = t - (t - x);
        (h, x - h)
    };
    let p = a * b;
    let ((ah, al), (bh, bl)) = (split(a), split(b));
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

impl Num for Dd {
    const EXACT: bool = false;
    fn zero() -> Dd {
        Dd(0.0, 0.0)
    }
    fn one() -> Dd {
        Dd(1.0, 0.0)
    }
    #[inline]
    fn add(&self, o: &Dd) -> Dd {
        let (s, e) = two_sum(self.0, o.0);
        if !s.is_finite() {
            // the sign stays, as in f64
            return Dd(s, 0.0);
        }
        let (t, f) = two_sum(self.1, o.1);
        let (v, w) = fast_two_sum(s, e + t);
        let (a, b) = fast_two_sum(v, f + w);
        Dd(a, b)
    }
    #[inline]
    fn sub(&self, o: &Dd) -> Dd {
        self.add(&Dd(-o.0, -o.1))
    }
    #[inline]
    fn mul(&self, o: &Dd) -> Dd {
        let p = self.times(o);
        if p.0.abs() < SMALL && self.0 != 0.0 && o.0 != 0.0 {
            lose();
        }
        p
    }
    /// Long division with three partial quotients.
    fn div(&self, o: &Dd) -> Dd {
        let mut rest = *self;
        let mut q = Dd(0.0, 0.0);
        for _ in 0..3 {
            let part = Dd(rest.0 / o.0, 0.0);
            rest = rest.sub(&part.times(o));
            q = q.add(&part);
        }
        if self.0 != 0.0 && (self.0.abs() < SMALL || q.0.abs() < SMALL) {
            lose();
        }
        q
    }
    fn neg(&self) -> Dd {
        Dd(0.0 - self.0, 0.0 - self.1)
    }
    fn sgn(&self) -> i32 {
        i32::from(self.0 > 0.0) - i32::from(self.0 < 0.0)
    }
    /// Not a number is not zero, so that it is not dropped on the way to the test for finite results.
    fn is_zero(&self) -> bool {
        self.0 == 0.0
    }
    fn compare(&self, o: &Dd) -> Ordering {
        self.partial_cmp_parts(o).unwrap_or(Ordering::Equal)
    }
    #[inline]
    fn sub_mul(&self, a: &Dd, b: &Dd) -> Dd {
        let r = self.sub(&a.mul(b));
        // 2^-101
        if r.0.abs() <= 3.944304526105059e-31 * self.0.abs() {
            Dd(0.0, 0.0)
        } else {
            r
        }
    }
    fn mag(&self) -> f64 {
        self.0.abs()
    }
    fn is_finite(&self) -> bool {
        self.0.is_finite() && self.1.is_finite()
    }
    fn losses() -> u64 {
        LOSSES.with(Cell::get)
    }
    fn noise(size: f64) -> Dd {
        Dd(size, 0.0)
    }
}

impl Dd {
    /// The product, without a look at its size.
    #[inline]
    fn times(&self, o: &Dd) -> Dd {
        if self.0 == 0.0 || o.0 == 0.0 {
            return Dd(0.0, 0.0);
        }
        let (p, e) = two_prod(self.0, o.0);
        if !e.is_finite() {
            // the product overflows, or a factor of 2^997 (1 - 2^-27) or more cannot be split
            return Dd(p * f64::INFINITY, 0.0);
        }
        let (a, b) = fast_two_sum(p, e + (self.0 * o.1 + self.1 * o.0));
        Dd(a, b)
    }

    fn partial_cmp_parts(&self, o: &Dd) -> Option<Ordering> {
        Some(self.0.partial_cmp(&o.0)?.then(self.1.partial_cmp(&o.1)?))
    }
}

/// An exact rational number: a reduced 64-bit fraction where it fits, a big one otherwise. The form is canonical.
#[derive(Clone, PartialEq, Eq)]
pub struct Rat(Repr);

#[derive(Clone, PartialEq, Eq)]
enum Repr {
    /// numerator (never i64::MIN), positive denominator, reduced
    S(i64, i64),
    B(Box<BigRational>),
}
use Repr::{B, S};

fn gcd(mut a: u64, mut b: u64) -> u64 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// `n / d` for a reduced fraction with d > 0.
fn pack(n: i128, d: i128) -> Rat {
    match (i64::try_from(n), i64::try_from(d)) {
        (Ok(a), Ok(b)) if a != i64::MIN => Rat(S(a, b)),
        _ => Rat(B(Box::new(BigRational::new_raw(BigInt::from(n), BigInt::from(d))))),
    }
}

impl Rat {
    /// n / d; `None` if d = 0.
    pub fn new(n: i64, d: i64) -> Option<Rat> {
        if d == 0 {
            return None;
        }
        let g = i128::from(gcd(n.unsigned_abs(), d.unsigned_abs()));
        let (n, d) = (i128::from(n) / g, i128::from(d) / g);
        Some(if d < 0 { pack(-n, -d) } else { pack(n, d) })
    }

    pub fn int(n: i64) -> Rat {
        pack(i128::from(n), 1)
    }

    /// From a big rational; `None` if its denominator is zero.
    pub fn from_big(x: &BigRational) -> Option<Rat> {
        if *x.denom() == BigInt::from(0) {
            return None;
        }
        Some(Rat::canon(BigRational::new(x.numer().clone(), x.denom().clone())))
    }

    /// The input is reduced with a positive denominator.
    fn canon(x: BigRational) -> Rat {
        match (i64::try_from(x.numer()), i64::try_from(x.denom())) {
            (Ok(a), Ok(b)) if a != i64::MIN => Rat(S(a, b)),
            _ => Rat(B(Box::new(x))),
        }
    }

    pub fn to_big(&self) -> BigRational {
        match &self.0 {
            S(a, b) => BigRational::new_raw(BigInt::from(*a), BigInt::from(*b)),
            B(x) => (**x).clone(),
        }
    }

    /// The exact value of a finite f64.
    pub fn from_f64(x: f64) -> Option<Rat> {
        if !x.is_finite() {
            return None;
        }
        if x == 0.0 {
            return Some(Rat::int(0));
        }
        let bits = x.to_bits();
        let e = ((bits >> 52) & 0x7ff) as i32;
        let frac = bits & ((1 << 52) - 1);
        let (mut m, mut e) = if e == 0 { (frac, -1074) } else { (frac | (1 << 52), e - 1075) };
        let tz = m.trailing_zeros();
        m >>= tz;
        e += tz as i32;
        let mut n = BigInt::from(m);
        if x < 0.0 {
            n = -n;
        }
        let p = BigInt::from(1u32) << e.unsigned_abs();
        Some(Rat::canon(if e >= 0 { BigRational::new_raw(n * p, BigInt::from(1u32)) } else { BigRational::new_raw(n, p) }))
    }

    /// The nearest f64 up to a few units in the last place (infinite if out of range).
    pub fn to_f64(&self) -> f64 {
        match &self.0 {
            S(a, b) => *a as f64 / *b as f64,
            B(x) => {
                // scale so that the integer quotient has 64 bits or more, then undo the scaling in two halves
                let (n, d) = (x.numer(), x.denom());
                let s = 64 + d.bits() as i64 - n.bits() as i64;
                let q = if s >= 0 { (n.clone() << s as u64) / d } else { n / (d.clone() << s.unsigned_abs()) };
                let q = i128::try_from(&q).map_or(0.0, |q| q as f64); // 63 to 65 bits
                let s = s.clamp(-4000, 4000) as i32;
                let h = s / 2;
                q * 2f64.powi(-h) * 2f64.powi(h - s)
            }
        }
    }

    /// Parse "a", "a/b" with decimal integers; `None` on anything else.
    pub fn parse(s: &str) -> Option<Rat> {
        let int = |t: &str| -> Option<BigInt> {
            let digits = t.strip_prefix('-').unwrap_or(t);
            if digits.is_empty() || !digits.bytes().all(|c| c.is_ascii_digit()) {
                return None;
            }
            t.parse().ok()
        };
        let (n, d) = match s.split_once('/') {
            Some((a, b)) => (int(a)?, int(b)?),
            None => (int(s)?, BigInt::from(1u32)),
        };
        if d == BigInt::from(0) {
            return None;
        }
        Some(Rat::canon(BigRational::new(n, d)))
    }
}

impl fmt::Display for Rat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match &self.0 {
            S(a, 1) => write!(f, "{a}"),
            S(a, b) => write!(f, "{a}/{b}"),
            B(x) => write!(f, "{x}"),
        }
    }
}

impl fmt::Debug for Rat {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        fmt::Display::fmt(self, f)
    }
}

impl Scalar for Rat {
    type Work = Rat;
    fn up(&self) -> Rat {
        self.clone()
    }
    fn down(x: &Rat) -> Rat {
        x.clone()
    }
}

impl Num for Rat {
    const EXACT: bool = true;
    fn zero() -> Rat {
        Rat(S(0, 1))
    }
    fn one() -> Rat {
        Rat(S(1, 1))
    }
    fn add(&self, o: &Rat) -> Rat {
        if let (S(a, b), S(c, d)) = (&self.0, &o.0) {
            let (a, b, c, d) = (i128::from(*a), i128::from(*b), i128::from(*c), i128::from(*d));
            if b == 1 && d == 1 {
                return pack(a + c, 1);
            }
            let g = gcd(b as u64, d as u64);
            let gi = i128::from(g);
            // both products are below 2^126
            let t = a * (d / gi) + c * (b / gi);
            let g2 = i128::from(gcd(g, (t.unsigned_abs() % u128::from(g)) as u64));
            return pack(t / g2, (b / gi) * (d / g2));
        }
        Rat::canon(rational::add(&self.to_big(), &o.to_big()))
    }
    fn sub(&self, o: &Rat) -> Rat {
        self.add(&o.neg())
    }
    fn mul(&self, o: &Rat) -> Rat {
        if let (S(a, b), S(c, d)) = (&self.0, &o.0) {
            if *a == 0 || *c == 0 {
                return Rat::zero();
            }
            let g1 = gcd(a.unsigned_abs(), *d as u64) as i64;
            let g2 = gcd(c.unsigned_abs(), *b as u64) as i64;
            return pack(i128::from(a / g1) * i128::from(c / g2), i128::from(b / g2) * i128::from(d / g1));
        }
        Rat::canon(rational::mul(&self.to_big(), &o.to_big()))
    }
    fn div(&self, o: &Rat) -> Rat {
        let inv = match &o.0 {
            S(0, _) => return Rat::zero(),
            S(a, b) if *a > 0 => Rat(S(*b, *a)),
            S(a, b) => Rat(S(-*b, -*a)),
            B(x) => {
                let (n, d) = (x.numer().clone(), x.denom().clone());
                Rat::canon(if o.sgn() < 0 { BigRational::new_raw(-d, -n) } else { BigRational::new_raw(d, n) })
            }
        };
        self.mul(&inv)
    }
    fn neg(&self) -> Rat {
        match &self.0 {
            S(a, b) => Rat(S(-a, *b)),
            // canon: -(2^63) fits nowhere, but 2^63 negated must not turn into a second form of a small number
            B(x) => Rat::canon(BigRational::new_raw(-x.numer().clone(), x.denom().clone())),
        }
    }
    fn sgn(&self) -> i32 {
        match &self.0 {
            S(a, _) => a.signum() as i32,
            B(x) => {
                let z = BigInt::from(0);
                i32::from(*x.numer() > z) - i32::from(*x.numer() < z)
            }
        }
    }
    fn compare(&self, o: &Rat) -> Ordering {
        if let (S(a, b), S(c, d)) = (&self.0, &o.0) {
            return (i128::from(*a) * i128::from(*d)).cmp(&(i128::from(*c) * i128::from(*b)));
        }
        self.sub(o).sgn().cmp(&0)
    }
    fn sub_mul(&self, a: &Rat, b: &Rat) -> Rat {
        self.sub(&a.mul(b))
    }
    fn mag(&self) -> f64 {
        self.to_f64().abs()
    }
    fn is_finite(&self) -> bool {
        true
    }
    fn noise(_: f64) -> Rat {
        Rat::zero()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Products and quotients below 1e-270 are counted, exact zeros are not.
    #[test]
    fn numbers_that_are_too_small_are_counted() {
        let count = |f: fn(Dd, Dd) -> Dd, a: f64, b: f64| {
            let before = Dd::losses();
            f(a.up(), b.up());
            Dd::losses() - before
        };
        let (mul, div): (fn(Dd, Dd) -> Dd, fn(Dd, Dd) -> Dd) = (|a, b| a.mul(&b), |a, b| a.div(&b));
        assert_eq!([(2e-135, 1e-135), (5e-136, 1e-135), (1e-200, 1e-200), (0.0, 1e-300)].map(|(a, b)| count(mul, a, b)), [0, 1, 1, 0]);
        assert_eq!([(2e-135, 1e135), (5e-136, 1e135), (1e-271, 1e-100), (0.0, 1.0)].map(|(a, b)| count(div, a, b)), [0, 1, 1, 0]);
    }

    /// a - b c is zero if at most 2^-101 of a is left.
    #[test]
    fn a_difference_of_nearly_equal_numbers() {
        let left = |k| Dd::one().sub_mul(&Dd::one(), &Dd(1.0, -2f64.powi(k)));
        assert_eq!((left(-100), left(-102)), (Dd(2f64.powi(-100), 0.0), Dd::zero()));
    }

    /// Double-double operations against exact rationals, with cancellation of the leading parts.
    #[test]
    fn double_double_against_exact() {
        let exact = |x: &Dd| Rat::from_f64(x.0).unwrap().add(&Rat::from_f64(x.1).unwrap());
        let mut h = 88172645463325252u64;
        let mut next = || {
            h ^= h << 13;
            h ^= h >> 7;
            h ^= h << 17;
            h
        };
        let mut worst = [0f64; 4];
        for _ in 0..20_000 {
            let mut one = |near: Option<f64>| {
                let m = |u: u64| (u >> 11) as f64 / 9007199254740992.0 - 0.5;
                let a = near.unwrap_or(m(next()) * 2f64.powi((next() % 60) as i32 - 30));
                let (a, b) = fast_two_sum(a, a * m(next()) * 2f64.powi(-53 - (next() % 9) as i32));
                Dd(a, b)
            };
            let x = one(None);
            let y = one((x.1.to_bits() % 3 == 0).then_some(-x.0));
            if x.is_zero() || y.is_zero() {
                continue;
            }
            let (p, q) = (exact(&x), exact(&y));
            for (k, (r, e)) in [(x.add(&y), p.add(&q)), (x.sub(&y), p.sub(&q)), (x.mul(&y), p.mul(&q)), (x.div(&y), p.div(&q))].iter().enumerate() {
                assert_eq!(r.0, r.0 + r.1);
                if e.is_zero() {
                    assert!(r.is_zero());
                } else {
                    worst[k] = worst[k].max(exact(r).sub(e).div(e).to_f64().abs());
                }
            }
        }
        println!("double-double, largest relative errors in 2^-106: {:.1?}", worst.map(|w| w * 2f64.powi(106)));
        assert!(worst.iter().all(|w| *w < 16.0 * 2f64.powi(-106)));
    }
}
