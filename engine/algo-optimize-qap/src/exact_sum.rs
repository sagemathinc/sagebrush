//! Sums of products of f64 numbers without rounding.
//!
//! A finite f64 is m * 2^e with an integer |m| < 2^53 and -1074 <= e <= 971. A product of two is an integer
//! below 2^106 times 2^(e1 + e2), so every sum of products is an integer multiple of 2^-2148. The sum is kept in
//! base 2^32 in signed 64-bit places, whose carries are left until the sum is read.

use std::cmp::Ordering;

const PLACES: usize = 136;
/// The exponent of the unit of place 0.
const LOW: i32 = -2148;
/// A place grows by less than 2^33 with each product: carries are due long before this many.
const CARRY_AFTER: u32 = 1 << 28;

/// An exact sum of products.
#[derive(Clone)]
pub struct ExactSum {
    place: [i64; PLACES],
    since: u32,
}

/// |x| = m * 2^e.
fn split(x: f64) -> (u64, i32) {
    let bits = x.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i32;
    let m = bits & ((1 << 52) - 1);
    if e == 0 {
        (m, -1074)
    } else {
        (m | 1 << 52, e - 1075)
    }
}

impl Default for ExactSum {
    fn default() -> Self {
        Self::new()
    }
}

impl ExactSum {
    pub fn new() -> Self {
        ExactSum { place: [0; PLACES], since: 0 }
    }

    /// Add x * y. Both must be finite.
    pub fn add(&mut self, x: f64, y: f64) {
        self.add_signed(x, y, false)
    }

    /// Subtract x * y. Both must be finite.
    pub fn sub(&mut self, x: f64, y: f64) {
        self.add_signed(x, y, true)
    }

    fn add_signed(&mut self, x: f64, y: f64, minus: bool) {
        let ((m, e), (n, f)) = (split(x), split(y));
        if m == 0 || n == 0 {
            return;
        }
        if self.since >= CARRY_AFTER {
            self.carry();
        }
        self.since += 1;
        let negative = (x.is_sign_negative() != y.is_sign_negative()) != minus;
        let product = u128::from(m) * u128::from(n);
        let shift = (e + f - LOW) as usize;
        let (at, r) = (shift / 32, shift % 32);
        // (the product times 2^r may pass 128 bits: its two halves apart)
        let low = u128::from(product as u64) << r;
        let high = (product >> 64) << r;
        let mask = 0xffff_ffffu128;
        for (k, part) in [
            (0, low & mask),
            (1, (low >> 32) & mask),
            (2, low >> 64),
            (2, high & mask),
            (3, (high >> 32) & mask),
            (4, high >> 64),
        ] {
            let part = part as i64;
            self.place[at + k] += if negative { -part } else { part };
        }
    }

    /// Every place but the last in 0..2^32, the last with the sign.
    fn carry(&mut self) {
        let mut c = 0i64;
        for p in &mut self.place[..PLACES - 1] {
            let t = *p + c;
            *p = t & 0xffff_ffff;
            c = t >> 32;
        }
        self.place[PLACES - 1] += c;
        self.since = 0;
    }

    /// The sum against 0.
    pub fn sign(&self) -> Ordering {
        let mut s = self.clone();
        s.carry();
        match s.place[PLACES - 1].cmp(&0) {
            Ordering::Equal if s.place.iter().any(|&p| p != 0) => Ordering::Greater,
            other => other,
        }
    }

    /// self - other, both of fewer than 2^28 products since their last carry.
    pub fn minus(&self, other: &ExactSum) -> ExactSum {
        let (mut a, mut b) = (self.clone(), other.clone());
        a.carry();
        b.carry();
        for (p, q) in a.place.iter_mut().zip(&b.place) {
            *p -= q;
        }
        a.since = 1;
        a
    }

    /// The nearest f64, a tie to the even one; None past the largest finite one.
    pub fn round(&self) -> Option<f64> {
        let mut s = self.clone();
        s.carry();
        let negative = s.place[PLACES - 1] < 0;
        if negative {
            for p in &mut s.place {
                *p = -*p;
            }
            s.carry();
        }
        let Some(top) = s.place.iter().rposition(|&p| p != 0) else {
            return Some(0.0);
        };
        let bit = |i: i32| i >= 0 && s.place[i as usize / 32] >> (i % 32) & 1 == 1;
        let high = top as i32 * 32 + 63 - s.place[top].leading_zeros() as i32;
        // the last bit kept: 52 below the first, but not below 2^-1074
        let last = (high - 52).max(-1074 - LOW);
        let mut m = 0u64;
        for i in (last..=high).rev() {
            m = m << 1 | u64::from(bit(i));
        }
        if bit(last - 1) && (m & 1 == 1 || (0..last - 1).any(bit)) {
            m += 1;
        }
        let mut e = last + LOW;
        if m == 1 << 53 {
            m = 1 << 52;
            e += 1;
        }
        let size = if m < 1 << 52 {
            f64::from_bits(m) // (e = -1074: a subnormal number)
        } else if e > 971 {
            return None;
        } else {
            f64::from_bits(((e + 1075) as u64) << 52 | (m & ((1 << 52) - 1)))
        };
        Some(if negative { -size } else { size })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// As after 2^28 products: the next one carries first, and the sum stays the same.
    #[test]
    fn carries_when_due() {
        let mut s = ExactSum::new();
        // 2^28 digits of 2^32 - 1 in the place whose unit is 2^(32 * 67 - 2148) = 1/16
        s.place[67] = ((1i64 << 32) - 1) << 28;
        s.since = CARRY_AFTER;
        s.add(-2.0, 4.0);
        assert_eq!(s.since, 1);
        assert!(s.place.iter().all(|p| p.abs() < 1 << 33));
        assert_eq!(s.round(), Some(((1u64 << 56) - (1 << 24) - 8) as f64));
    }
}
