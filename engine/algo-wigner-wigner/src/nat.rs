//! Natural numbers of any size: just the operations that the sums and the canonical form need.
//! Our own, so that neither the size nor a fault of a large library matters: every product here is the schoolbook one.
use crate::{Error, Poll};
use std::cmp::Ordering;
use std::fmt;

/// A natural number: 64-bit words, the least significant first, without leading zero words (0 has no words).
#[derive(Clone, Debug, PartialEq, Eq, Hash, Default)]
pub struct Nat(Vec<u64>);

#[inline]
fn wide(a: u64, b: u64, add: u64) -> (u64, u64) {
    let t = u128::from(a) * u128::from(b) + u128::from(add);
    (t as u64, (t >> 64) as u64)
}

/// The inverse of the odd number d modulo 2^64.
fn inverse(d: u64) -> u64 {
    let mut inv = d; // right modulo 2^3; every step doubles the number of right digits
    for _ in 0..5 {
        inv = inv.wrapping_mul(2u64.wrapping_sub(d.wrapping_mul(inv)));
    }
    inv
}

impl Nat {
    pub(crate) fn from_u64(x: u64) -> Nat {
        Nat(if x == 0 { vec![] } else { vec![x] })
    }

    /// The 64-bit words, the least significant first; none for 0.
    pub fn words(&self) -> &[u64] {
        &self.0
    }

    pub fn is_zero(&self) -> bool {
        self.0.is_empty()
    }

    pub fn is_one(&self) -> bool {
        self.0 == [1]
    }

    /// The number of binary digits; 0 for 0.
    pub fn bits(&self) -> u64 {
        self.0.last().map_or(0, |x| self.0.len() as u64 * 64 - u64::from(x.leading_zeros()))
    }

    /// The value if it is below 2^64.
    pub fn to_u64(&self) -> Option<u64> {
        match self.0[..] {
            [] => Some(0),
            [x] => Some(x),
            _ => None,
        }
    }

    fn trim(&mut self) {
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
    }

    pub(crate) fn mul_word(&mut self, m: u64) {
        let mut carry = 0;
        for x in &mut self.0 {
            (*x, carry) = wide(*x, m, carry);
        }
        if carry != 0 {
            self.0.push(carry);
        }
        self.trim();
    }

    pub(crate) fn add_assign(&mut self, b: &Nat) {
        if self.0.len() < b.0.len() {
            self.0.resize(b.0.len(), 0);
        }
        let mut carry = false;
        for (i, x) in self.0.iter_mut().enumerate() {
            let y = match b.0.get(i) {
                Some(&y) => y,
                None if carry => 0,
                None => break,
            };
            let (s, c) = x.overflowing_add(y);
            let (s, d) = s.overflowing_add(u64::from(carry));
            *x = s;
            carry = c | d;
        }
        if carry {
            self.0.push(1);
        }
    }

    /// |self - b|, and whether self < b.
    pub(crate) fn distance(self, b: Nat) -> (Nat, bool) {
        let less = self < b;
        let (mut a, b) = if less { (b, self) } else { (self, b) };
        let mut borrow = false;
        for (i, x) in a.0.iter_mut().enumerate() {
            let (s, c) = x.overflowing_sub(b.0.get(i).copied().unwrap_or(0));
            let (s, d) = s.overflowing_sub(u64::from(borrow));
            *x = s;
            borrow = c | d;
        }
        a.trim();
        (a, less)
    }

    /// How many words it has, as a measure of the work of one pass over it.
    pub(crate) fn len(&self) -> usize {
        self.0.len()
    }

    pub(crate) fn mul(&self, b: &Nat, poll: &mut Poll) -> Result<Nat, Error> {
        let mut r = vec![0; self.0.len() + b.0.len()];
        for (i, &x) in self.0.iter().enumerate() {
            poll.work(b.0.len())?;
            let mut carry = 0;
            for (j, &y) in b.0.iter().enumerate() {
                // at most (2^64 - 1)^2 + 2 (2^64 - 1) = 2^128 - 1
                let t = u128::from(x) * u128::from(y) + u128::from(r[i + j]) + u128::from(carry);
                r[i + j] = t as u64;
                carry = (t >> 64) as u64;
            }
            r[i + b.0.len()] = carry;
        }
        let mut r = Nat(r);
        r.trim();
        Ok(r)
    }

    pub(crate) fn shl(&self, k: u64) -> Nat {
        if self.is_zero() {
            return Nat(vec![]);
        }
        let s = (k % 64) as u32;
        let mut r = vec![0; (k / 64) as usize];
        let mut low = 0;
        for &x in &self.0 {
            r.push(x << s | low);
            low = if s == 0 { 0 } else { x >> (64 - s) };
        }
        r.push(low);
        let mut r = Nat(r);
        r.trim();
        r
    }

    /// The quotient by 2^k, rounded down.
    pub(crate) fn shr(&mut self, k: u64) {
        let words = ((k / 64) as usize).min(self.0.len());
        self.0.drain(..words);
        let k = k % 64;
        if k > 0 {
            let mut high = 0;
            for x in self.0.iter_mut().rev() {
                let t = *x;
                *x = t >> k | high;
                high = t << (64 - k);
            }
        }
        self.trim();
    }

    /// Divides by d > 0, which must divide self (then no true division is needed: the inverse of d modulo 2^64 gives
    /// the quotient word by word, from the lowest).
    pub(crate) fn div_exact(&mut self, d: u64) {
        let k = d.trailing_zeros();
        if k > 0 {
            self.shr(u64::from(k));
        }
        let d = d >> k;
        if d == 1 {
            return;
        }
        let inv = inverse(d);
        let mut borrow = 0;
        for x in &mut self.0 {
            let (t, c) = x.overflowing_sub(borrow);
            *x = t.wrapping_mul(inv);
            borrow = wide(*x, d, 0).1 + u64::from(c);
        }
        debug_assert_eq!(borrow, 0);
        self.trim();
    }

    /// Divides by d > 0; the remainder.
    pub(crate) fn div_word(&mut self, d: u64) -> u64 {
        let mut r = 0;
        for x in self.0.iter_mut().rev() {
            let t = u128::from(r) << 64 | u128::from(*x);
            *x = (t / u128::from(d)) as u64;
            r = (t % u128::from(d)) as u64;
        }
        self.trim();
        r
    }

    /// A number that has the same prime factors in common with the odd number d as self has: the borrow r that an exact
    /// division would leave, self = (a multiple of d) - r 2^(64 words).
    pub(crate) fn borrow(&self, d: u64) -> u64 {
        let inv = inverse(d);
        self.0.iter().fold(0, |r, x| {
            let (t, c) = x.overflowing_sub(r);
            wide(t.wrapping_mul(inv), d, 0).1 + u64::from(c)
        })
    }

    pub(crate) fn divisible(&self, p: u64) -> bool {
        if p == 2 { self.0.first().is_none_or(|x| x % 2 == 0) } else { self.borrow(p) % p == 0 }
    }

    /// (m, e) with m 2^e at most self and more than self (1 - 2^-52), m < 2^53; self > 0.
    pub(crate) fn leading(&self) -> (f64, i64) {
        let n = self.0.len();
        let top = self.0.last().copied().unwrap_or(0);
        let s = top.leading_zeros();
        let next = if n > 1 { self.0[n - 2] } else { 0 };
        let m = if s == 0 { top } else { top << s | next >> (64 - s) };
        ((m >> 11) as f64, n as i64 * 64 - 64 - i64::from(s) + 11)
    }
}

impl Ord for Nat {
    fn cmp(&self, b: &Nat) -> Ordering {
        self.0.len().cmp(&b.0.len()).then_with(|| self.0.iter().rev().cmp(b.0.iter().rev()))
    }
}

impl PartialOrd for Nat {
    fn partial_cmp(&self, b: &Nat) -> Option<Ordering> {
        Some(self.cmp(b))
    }
}

impl fmt::Display for Nat {
    /// Decimal digits.
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut x = self.clone();
        let mut parts = vec![];
        while !x.is_zero() {
            parts.push(x.div_word(10_000_000_000_000_000_000));
        }
        let mut s = parts.pop().unwrap_or(0).to_string();
        for p in parts.iter().rev() {
            s += &format!("{p:019}");
        }
        f.pad_integral(true, "", &s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn nat(w: &[u64]) -> Nat {
        let mut n = Nat(w.to_vec());
        n.trim();
        n
    }

    const M: u64 = u64::MAX;

    fn mul(a: &Nat, b: &Nat) -> Nat {
        a.mul(b, &mut Poll::new(&mut || false)).unwrap()
    }

    #[test]
    fn carries() {
        let mut a = nat(&[M, M]);
        a.add_assign(&nat(&[1]));
        assert_eq!(a, nat(&[0, 0, 1]));
        let mut a = nat(&[1]);
        a.add_assign(&nat(&[M, M, 5]));
        assert_eq!(a, nat(&[0, 0, 6]));
        // a carry from the sum of two words and one from adding the carry itself
        let mut a = nat(&[M, M, 1]);
        a.add_assign(&nat(&[M, M]));
        assert_eq!(a, nat(&[M - 1, M, 2]));
        let mut a = nat(&[M, 0]);
        a.add_assign(&nat(&[1, M]));
        assert_eq!(a, nat(&[0, 0, 1]));
        assert_eq!(nat(&[0, 0, 1]).distance(nat(&[1])), (nat(&[M, M]), false));
        assert_eq!(nat(&[1]).distance(nat(&[0, 0, 1])), (nat(&[M, M]), true));
        assert_eq!(nat(&[0, 0, 1]).distance(nat(&[1, M])), (nat(&[M]), false));
        assert_eq!(nat(&[7, 7]).distance(nat(&[7, 7])), (nat(&[]), false));
        let a = nat(&[M, M, M]);
        assert_eq!(mul(&a, &a), nat(&[1, 0, 0, M - 1, M, M]));
        let mut b = a.clone();
        b.mul_word(M);
        assert_eq!(b, mul(&a, &nat(&[M])));
        assert_eq!(mul(&a, &nat(&[])), nat(&[]));
        b.mul_word(0);
        assert!(b.is_zero());
    }

    #[test]
    fn quotients_and_shifts() {
        let a = nat(&[0x0123_4567_89ab_cdef, 0xfedc_ba98_7654_3210, 3, M]);
        for d in [1, 2, 3, 5, 48, 1 << 63, M, M - 1, 0x8000_0000_0000_0001, 1_000_003] {
            let mut b = a.clone();
            b.mul_word(d);
            let mut c = b.clone();
            c.div_exact(d);
            assert_eq!(c, a, "{d}");
            b.add_assign(&nat(&[d - 1]));
            assert_eq!(b.div_word(d), d - 1);
            assert_eq!(b, a);
        }
        for k in [0, 1, 63, 64, 65, 130] {
            let mut b = a.clone();
            for _ in 0..k {
                b.mul_word(2);
            }
            assert_eq!(a.shl(k), b);
            assert_eq!(b.bits(), 256 + k);
        }
        for p in [2, 3, 5, 7, 3001] {
            for k in 0..2 * p {
                let mut b = a.clone();
                b.add_assign(&nat(&[k]));
                assert_eq!(b.divisible(p), b.clone().div_word(p) == 0, "{p} {k}");
                if p > 2 && p < 3001 {
                    // several primes at once
                    let r = b.borrow(3 * 5 * 7 * 11);
                    assert_eq!(r % p == 0, b.divisible(p));
                }
            }
        }
        let mut b = a.shl(130);
        b.shr(130);
        assert_eq!(b, a);
        b.shr(256);
        assert!(b.is_zero());
        assert!(nat(&[]).shl(200).is_zero());
        assert_eq!(nat(&[]).bits(), 0);
    }

    #[test]
    fn leading_digits() {
        assert_eq!(nat(&[1]).leading(), (4503599627370496.0, -52));
        assert_eq!(nat(&[M, M]).leading(), (9007199254740991.0, 75));
        assert_eq!(nat(&[M, 1]).leading(), (9007199254740991.0, 12));
        assert_eq!(nat(&[0, 1 << 63]).leading(), (4503599627370496.0, 75));
    }

    #[test]
    fn order_and_digits() {
        assert!(nat(&[M, 1]) < nat(&[0, 2]) && nat(&[M]) < nat(&[0, 1]) && nat(&[1, 1]) < nat(&[2, 1]));
        assert_eq!(nat(&[0, 1]).to_string(), "18446744073709551616");
        assert_eq!(nat(&[]).to_string(), "0");
        let mut a = nat(&[1]);
        for _ in 0..40 {
            a.mul_word(10);
        }
        a.add_assign(&nat(&[7]));
        assert_eq!(a.to_string(), format!("1{}7", "0".repeat(39)));
        assert_eq!(a.to_u64(), None);
        assert_eq!(nat(&[9]).to_u64(), Some(9));
        assert_eq!(nat(&[]).to_u64(), Some(0));
    }
}
