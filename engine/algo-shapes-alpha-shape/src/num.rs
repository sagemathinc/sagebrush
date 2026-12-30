//! Exact fractions with a power of two, and their rounding to f64.
use sagebrush_bigint::{gcd, BigInt, Sign};
use std::cmp::Ordering;

/// 2^e for -1074 <= e <= 1023 (clamped outside).
pub fn pow2(e: i32) -> f64 {
    if e >= -1022 {
        f64::from_bits(((e.min(1023) + 1023) as u64) << 52)
    } else {
        f64::from_bits(1u64 << (e.max(-1074) + 1074))
    }
}

/// x * 2^k; exact unless the result overflows or loses bits below 2^-1074.
pub fn ldexp(mut x: f64, mut k: i32) -> f64 {
    k = k.clamp(-4400, 4400);
    while k > 1000 {
        x *= pow2(1000);
        k -= 1000;
    }
    while k < -1000 {
        x *= pow2(-1000);
        k += 1000;
    }
    x * pow2(k)
}

/// x = m 2^e with m odd, or (0, 0). For finite x.
pub fn decode(x: f64) -> (i64, i32) {
    let b = x.to_bits();
    let ex = ((b >> 52) & 0x7ff) as i32;
    let f = b & ((1 << 52) - 1);
    let (m, e) = if ex == 0 { (f, -1074) } else { (f | 1 << 52, ex - 1075) };
    if m == 0 {
        return (0, 0);
    }
    let t = m.trailing_zeros();
    let m = (m >> t) as i64;
    (if x < 0.0 { -m } else { m }, e + t as i32)
}

pub fn big_sign(x: &BigInt) -> Ordering {
    match x.sign() {
        Sign::Minus => Ordering::Less,
        Sign::NoSign => Ordering::Equal,
        Sign::Plus => Ordering::Greater,
    }
}

/// num 2^exp / den, num >= 0, den > 0. Only this crate makes such numbers, so the condition always holds.
/// `==` compares the three parts, not the values: use `compare`, or `reduce` both sides first.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Frac {
    pub(crate) num: BigInt,
    pub(crate) den: BigInt,
    pub(crate) exp: i64,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Round {
    Down,
    Nearest,
    Up,
}

fn strip(x: BigInt) -> (BigInt, i64) {
    match x.trailing_zeros() {
        Some(t) if t > 0 => (x >> t as usize, t as i64),
        _ => (x, 0),
    }
}

impl Frac {
    pub fn num(&self) -> &BigInt {
        &self.num
    }
    pub fn den(&self) -> &BigInt {
        &self.den
    }
    pub fn exp(&self) -> i64 {
        self.exp
    }
    pub fn zero() -> Frac {
        Frac { num: BigInt::from(0), den: BigInt::from(1), exp: 0 }
    }
    /// The square of a finite alpha.
    pub(crate) fn square_of(x: f64) -> Frac {
        let (m, e) = decode(x);
        let m = BigInt::from(m);
        Frac { num: &m * &m, den: BigInt::from(1), exp: 2 * e as i64 }
    }
    /// Numerator and denominator odd (or 0/1), exponent adjusted. Cheap; not yet unique.
    pub fn strip_twos(self) -> Frac {
        if big_sign(&self.num) == Ordering::Equal {
            return Frac::zero();
        }
        let (num, a) = strip(self.num);
        let (den, b) = strip(self.den);
        Frac { num, den, exp: self.exp + a - b }
    }
    /// The unique form: odd coprime numerator and denominator.
    pub fn reduce(self) -> Frac {
        let f = self.strip_twos();
        let g = gcd(&f.num, &f.den);
        if g == BigInt::from(1) {
            return f;
        }
        Frac { num: &f.num / &g, den: &f.den / &g, exp: f.exp }
    }
    pub fn is_zero(&self) -> bool {
        big_sign(&self.num) == Ordering::Equal
    }
    /// floor(log2) up to an error of one: 2^(l-1) < value < 2^(l+1).
    fn log2(&self) -> i64 {
        self.num.bits() as i64 - self.den.bits() as i64 + self.exp
    }
    pub fn compare(&self, o: &Frac) -> Ordering {
        match (self.is_zero(), o.is_zero()) {
            (true, true) => return Ordering::Equal,
            (true, false) => return Ordering::Less,
            (false, true) => return Ordering::Greater,
            _ => {}
        }
        // different sizes need no product (and no huge shift)
        let (a, b) = (self.log2(), o.log2());
        if a - 1 >= b + 1 {
            return Ordering::Greater;
        }
        if b - 1 >= a + 1 {
            return Ordering::Less;
        }
        let l = &self.num * &o.den;
        let r = &o.num * &self.den;
        let d = self.exp - o.exp;
        if d >= 0 {
            (l << d as usize).cmp(&r)
        } else {
            l.cmp(&(r << (-d) as usize))
        }
    }
    /// The f64 next to the value in the given sense; ties to even for `Nearest`.
    pub fn round(&self, mode: Round) -> f64 {
        if self.is_zero() {
            return 0.0;
        }
        let s = 66 + self.den.bits() as i64 - self.num.bits() as i64;
        let (n, d) = if s >= 0 {
            (&self.num << s as usize, self.den.clone())
        } else {
            (self.num.clone(), &self.den << (-s) as usize)
        };
        let q = &n / &d;
        let mut sticky = &q * &d != n;
        let q = q.to_u64_digits().1;
        let q = q.first().copied().unwrap_or(0) as u128 | (q.get(1).copied().unwrap_or(0) as u128) << 64;
        // value = (q + something in [0,1)) 2^low, q has 66 or 67 bits
        let low = self.exp - s;
        let top = low + 127 - q.leading_zeros() as i64;
        if top > 1023 {
            return if mode == Round::Down { f64::MAX } else { f64::INFINITY };
        }
        let lsb = (top - 52).max(-1074);
        let drop = lsb - low; // >= 13
        let (mut m, half) = if drop >= 127 {
            sticky = true;
            (0u64, Ordering::Less)
        } else {
            let rest = q & ((1u128 << drop) - 1);
            let h = rest.cmp(&(1u128 << (drop - 1)));
            let h = if h == Ordering::Equal && sticky { Ordering::Greater } else { h };
            sticky |= rest != 0;
            ((q >> drop) as u64, h)
        };
        let up = match mode {
            Round::Down => false,
            Round::Up => sticky,
            Round::Nearest => half == Ordering::Greater || (half == Ordering::Equal && m & 1 == 1),
        };
        m += up as u64;
        m as f64 * pow2(lsb as i32)
    }
    /// An interval for the square root, a few units in the last place wide. (The value itself may be far below the
    /// smallest f64 when its root is not.)
    pub(crate) fn sqrt_interval(&self) -> (f64, f64) {
        if self.is_zero() {
            return (0.0, 0.0);
        }
        // value = f 4^h with f near 1; one step outward for each rounding: of f, of the root, of the scaling
        let h = self.log2().div_euclid(2);
        let f = Frac { num: self.num.clone(), den: self.den.clone(), exp: self.exp - 2 * h }.round(Round::Down);
        let h = h.clamp(-4000, 4000) as i32;
        let low = ldexp(f.sqrt().next_down(), h).next_down().max(0.0);
        (low, ldexp(f.next_up().sqrt().next_up(), h).next_up())
    }
    /// The smallest f64 x >= 0 with x^2 >= value.
    pub fn sqrt_up(&self) -> f64 {
        if self.is_zero() {
            return 0.0;
        }
        // value = f 4^h with f near 1
        let h = self.log2().div_euclid(2);
        let f = Frac { num: self.num.clone(), den: self.den.clone(), exp: self.exp - 2 * h }.round(Round::Nearest);
        let mut x = ldexp(f.sqrt(), h.clamp(-4000, 4000) as i32);
        let enough = |x: f64| x == f64::INFINITY || Frac::square_of(x).compare(self) != Ordering::Less;
        while !enough(x) {
            x = x.next_up();
        }
        while x > 0.0 && enough(x.next_down()) {
            x = x.next_down();
        }
        x
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fr(n: i64, d: i64, e: i64) -> Frac {
        Frac { num: BigInt::from(n), den: BigInt::from(d), exp: e }
    }
    #[test]
    fn rounding() {
        assert_eq!(fr(1, 3, 0).round(Round::Nearest), 1.0 / 3.0);
        assert_eq!(fr(2, 3, 0).round(Round::Nearest), 2.0 / 3.0);
        assert!(fr(1, 3, 0).round(Round::Up) > fr(1, 3, 0).round(Round::Down));
        assert_eq!(fr(1, 1, -1074).round(Round::Nearest), 5e-324);
        assert_eq!(fr(1, 1, -1075).round(Round::Nearest), 0.0); // tie to even
        assert_eq!(fr(3, 1, -1075).round(Round::Nearest), 1e-323); // tie to even, upwards
        assert_eq!(fr(1, 1, -9000).round(Round::Up), 5e-324);
        assert_eq!(fr(1, 1, 9000).round(Round::Down), f64::MAX);
        assert_eq!(fr(1, 1, 1024).round(Round::Nearest), f64::INFINITY);
        // just below 2^1024: rounds up to infinity, down to MAX
        assert_eq!(fr((1 << 60) - 1, 1, 964).round(Round::Nearest), f64::INFINITY);
        assert_eq!(fr((1 << 60) - 1, 1, 964).round(Round::Down), f64::MAX);
        for (a, b) in [(1u64, 7u64), (123456789, 1000), (u32::MAX as u64, 3), (1, 1 << 40)] {
            assert_eq!(fr(a as i64, b as i64, 0).round(Round::Nearest), a as f64 / b as f64);
        }
    }
    #[test]
    fn roots() {
        assert_eq!(fr(9, 4, 0).sqrt_up(), 1.5);
        assert_eq!(fr(2, 1, 0).sqrt_up(), std::f64::consts::SQRT_2);
        assert_eq!(fr(3, 1, 0).sqrt_up(), 3f64.sqrt().next_up()); // sqrt(3) rounds down
        assert_eq!(fr(1, 1, -6000).sqrt_up(), 5e-324);
        assert_eq!(fr(1, 1, 6000).sqrt_up(), f64::INFINITY);
        assert_eq!(fr(1, 1, 2 * 1023).sqrt_up(), pow2(1023));
    }
    #[test]
    fn root_intervals() {
        for e in (-6000i64..6000).step_by(7).chain([-2148, -2147, -2100, -2044, 2046, 2047, 2048]) {
            for (n, d) in [(1, 1), (2, 1), (9, 4), (1, 3), (i64::MAX, 5), (7, i64::MAX)] {
                let v = fr(n, d, e);
                let (l, h) = v.sqrt_interval();
                assert!(l == 0.0 || Frac::square_of(l).compare(&v) != Ordering::Greater);
                assert!(h == f64::INFINITY || Frac::square_of(h).compare(&v) != Ordering::Less);
                assert!(l >= 0.0 && (h - l <= 2f64.powi(-48) * h || h <= 2f64.powi(-1020) || h == f64::INFINITY), "{e}");
            }
        }
        assert_eq!(Frac::zero().sqrt_interval(), (0.0, 0.0));
    }
    #[test]
    fn decoding() {
        for x in [1.0, -0.1, 5e-324, f64::MAX, 3e-310, -7.25] {
            let (m, e) = decode(x);
            assert_eq!(m & 1, 1);
            assert_eq!(ldexp(m as f64, e), x);
        }
        assert_eq!(fr(4, 6, 1).reduce(), fr(1, 3, 2));
        assert_eq!(fr(1, 3, 0).compare(&fr(3, 9, 0)), Ordering::Equal);
        assert_eq!(fr(1, 3, 0).compare(&fr(3, 8, 0)), Ordering::Less);
        assert_eq!(fr(1, 3, 0).compare(&fr(1, 3, -9999)), Ordering::Greater);
    }
}
