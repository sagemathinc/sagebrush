//! Non-negative integers of up to 72 words, only what the exact weighted sums
//! need.  They live on the stack, so no step of a computation can run out of memory.

use crate::exact::{ratio, Dd};
use std::cmp::Ordering;

/// The longest number formed in weighted.rs is below 2^4341 (SPEC.md section
/// 2), which is 68 words; a shift or a product needs one more for its carry.
const WORDS: usize = 72;

/// Little-endian words; all from `len` on are zero, and the one before is not.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Big {
    words: [u64; WORDS],
    len: usize,
}

impl Big {
    pub const ZERO: Big = Big { words: [0; WORDS], len: 0 };

    pub fn from_u128(v: u128) -> Big {
        let mut b = Big::ZERO;
        b.put(0, v as u64);
        b.put(1, (v >> 64) as u64);
        b
    }

    /// Sets word i, which must be zero before.
    fn put(&mut self, i: usize, v: u64) {
        if v != 0 {
            debug_assert!(i < WORDS);
            if let Some(w) = self.words.get_mut(i) {
                *w = v;
                self.len = self.len.max(i + 1);
            }
        }
    }

    fn used(&self) -> &[u64] {
        &self.words[..self.len]
    }

    fn trim(&mut self) {
        while self.len > 0 && self.words[self.len - 1] == 0 {
            self.len -= 1;
        }
    }

    pub fn is_zero(&self) -> bool {
        self.len == 0
    }

    pub fn bits(&self) -> u64 {
        match self.used().last() {
            Some(t) => self.len as u64 * 64 - t.leading_zeros() as u64,
            None => 0,
        }
    }

    /// self += m 2^sh
    pub fn add_shifted(&mut self, m: u64, sh: u64) {
        let (at, v) = ((sh / 64) as usize, (m as u128) << (sh % 64));
        let mut carry = false;
        for (i, w) in self.words.iter_mut().enumerate().skip(at) {
            let add = match i - at {
                0 => v as u64,
                1 => (v >> 64) as u64,
                _ if !carry => break,
                _ => 0,
            };
            let (s, c1) = w.overflowing_add(add);
            let (s, c2) = s.overflowing_add(carry as u64);
            *w = s;
            carry = c1 || c2;
            if s != 0 {
                self.len = self.len.max(i + 1);
            }
        }
        debug_assert!(!carry);
    }

    pub fn add_one(&mut self) {
        self.add_shifted(1, 0);
    }

    pub fn mul(&self, m: u64) -> Big {
        let mut out = Big::ZERO;
        let mut carry = 0u128;
        for (i, &w) in self.used().iter().enumerate() {
            let t = w as u128 * m as u128 + carry;
            out.put(i, t as u64);
            carry = t >> 64;
        }
        out.put(self.len, carry as u64);
        out
    }

    pub fn shl(&self, s: u64) -> Big {
        let (at, s) = ((s / 64) as usize, s % 64);
        let mut out = Big::ZERO;
        let mut carry = 0u64;
        for (i, &w) in self.used().iter().enumerate() {
            let t = (w as u128) << s;
            out.put(at + i, t as u64 | carry);
            carry = (t >> 64) as u64;
        }
        out.put(at + self.len, carry);
        out
    }

    /// floor(self / 2^s), and whether that is exact.
    pub fn shr(&self, s: u64) -> (Big, bool) {
        let (at, s) = ((s / 64) as usize, s % 64);
        let mut out = Big::ZERO;
        if at >= self.len {
            return (out, self.is_zero());
        }
        let mut carry = 0u64;
        for i in (at..self.len).rev() {
            let t = ((self.words[i] as u128) << 64) >> s;
            out.put(i - at, (t >> 64) as u64 | carry);
            carry = t as u64;
        }
        (out, carry == 0 && self.words[..at].iter().all(|&w| w == 0))
    }

    /// floor(self / d) for d > 0, and whether that is exact.
    pub fn div(&self, d: u64) -> (Big, bool) {
        let d = d.max(1) as u128;
        let mut out = Big::ZERO;
        let mut r = 0u128;
        for (i, &w) in self.used().iter().enumerate().rev() {
            let t = r << 64 | w as u128;
            out.put(i, (t / d) as u64);
            r = t % d;
        }
        (out, r == 0)
    }

    /// self - o, or 0 if o is larger.
    pub fn sub(&self, o: &Big) -> Big {
        if self.cmp_to(o) != Ordering::Greater {
            return Big::ZERO;
        }
        let mut out = self.clone();
        let mut borrow = false;
        for (w, &v) in out.words[..self.len].iter_mut().zip(&o.words) {
            let (s, b1) = w.overflowing_sub(v);
            let (s, b2) = s.overflowing_sub(borrow as u64);
            *w = s;
            borrow = b1 || b2;
        }
        out.trim();
        out
    }

    pub fn cmp_to(&self, o: &Big) -> Ordering {
        self.len.cmp(&o.len).then_with(|| self.used().iter().rev().cmp(o.used().iter().rev()))
    }

    /// The leading 120 bits (cut) and the exponent that belongs to them.
    fn top(&self) -> (u128, i64) {
        let cut = self.bits().saturating_sub(120);
        let (t, _) = self.shr(cut);
        (t.to_u128().unwrap_or(0), cut as i64)
    }

    pub fn to_u128(&self) -> Option<u128> {
        (self.len <= 2).then_some((self.words[1] as u128) << 64 | self.words[0] as u128)
    }

    /// self / o for positive numbers, relative error below 2^-103.
    pub fn over(&self, o: &Big) -> Dd {
        let ((n, ne), (d, de)) = (self.top(), o.top());
        if n == 0 || d == 0 {
            return Dd { hi: 0.0, lo: 0.0 };
        }
        ratio(n, ne, d, de)
    }
}

/// A running sum of weights m 2^sh, in 128 bits or in words.
pub(crate) trait Sum {
    const ZERO: Self;
    fn add(&mut self, m: u64, sh: u64);
    fn reaches(&self, t: &Self) -> bool;
    /// (more than 128 bits: the greatest u128, which no short sum reaches)
    fn from_big(b: &Big) -> Self;
    fn to_big(&self) -> Big;
}

impl Sum for u128 {
    const ZERO: Self = 0;
    // (the caller picks u128 only if the total stays below 2^126)
    fn add(&mut self, m: u64, sh: u64) {
        *self = self.saturating_add((m as u128) << (sh as u32 & 127));
    }
    fn reaches(&self, t: &Self) -> bool {
        self >= t
    }
    fn from_big(b: &Big) -> Self {
        b.to_u128().unwrap_or(u128::MAX)
    }
    fn to_big(&self) -> Big {
        Big::from_u128(*self)
    }
}

impl Sum for Big {
    const ZERO: Self = Big::ZERO;
    fn add(&mut self, m: u64, sh: u64) {
        self.add_shifted(m, sh);
    }
    fn reaches(&self, t: &Self) -> bool {
        self.cmp_to(t) != Ordering::Less
    }
    fn from_big(b: &Big) -> Self {
        b.clone()
    }
    fn to_big(&self) -> Big {
        self.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arithmetic() {
        let mut a = Big::from_u128(u128::MAX);
        a.add_one();
        assert_eq!(a, Big::from_u128(1).shl(128));
        assert_eq!(a.bits(), 129);
        assert_eq!(a.sub(&Big::from_u128(1)), Big::from_u128(u128::MAX));
        assert_eq!(a.shr(127), (Big::from_u128(2), true));
        assert_eq!(a.shr(129), (Big::ZERO, false));
        assert_eq!(a.shr(1000), (Big::ZERO, false));
        // 2^128 = 4 mod 7, checked by multiplying back
        let (q, exact) = a.div(7);
        assert!(!exact);
        let mut back = q.mul(7);
        back.add_shifted(4, 0);
        assert_eq!(back, a);
        assert_eq!(Big::from_u128(35).mul(1 << 63).div(7), (Big::from_u128(5 << 63), true));
        assert_eq!(a.to_u128(), None);
        assert_eq!(a.over(&Big::from_u128(3).shl(127)).hi, 2.0 / 3.0);
        // 1 + 2^-100 needs more digits than hi has
        assert_eq!(Big::from_u128(1 << 100 | 1).over(&Big::from_u128(1 << 100)), Dd { hi: 1.0, lo: 0.5f64.powi(100) });
        let mut c = Big::ZERO;
        c.add_shifted(3, 63);
        c.add_shifted(1, 64);
        assert_eq!(c.to_u128(), Some(5 << 63));
        assert_eq!(c.cmp_to(&a), Ordering::Less);
        // the longest numbers: 2^4351 fills 68 words, and one carry more fits
        let top = Big::from_u128(1).shl(4351);
        assert_eq!((top.bits(), top.shl(1).bits(), top.mul(3).bits()), (4352, 4353, 4353));
        assert_eq!(top.shr(4300), (Big::from_u128(1 << 51), true));
        assert_eq!(top.sub(&Big::from_u128(1)).bits(), 4351);
    }
}
