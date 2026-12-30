//! Nonnegative integers of any size: only what the Smith form needs.

use std::cmp::Ordering;

/// A nonnegative integer.
#[derive(Clone, Debug, PartialEq, Eq, Hash, Default)]
pub struct Nat(Vec<u64>); // little endian, no leading zero; 0 is empty

impl From<u64> for Nat {
    fn from(x: u64) -> Self {
        Nat(if x == 0 { vec![] } else { vec![x] })
    }
}

impl PartialOrd for Nat {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}

impl Ord for Nat {
    fn cmp(&self, o: &Self) -> Ordering {
        self.0.len().cmp(&o.0.len()).then_with(|| self.0.iter().rev().cmp(o.0.iter().rev()))
    }
}

impl Nat {
    fn trim(mut self) -> Nat {
        while self.0.last() == Some(&0) {
            self.0.pop();
        }
        self
    }

    /// The 64-bit words, least significant first; none for 0.
    pub fn words(&self) -> &[u64] {
        &self.0
    }

    pub fn is_zero(&self) -> bool {
        self.0.is_empty()
    }

    pub fn is_one(&self) -> bool {
        self.0 == [1]
    }

    /// The value, if it is below 2^64.
    pub fn to_u64(&self) -> Option<u64> {
        match self.0[..] {
            [] => Some(0),
            [x] => Some(x),
            _ => None,
        }
    }

    /// self = self * m + a
    pub(crate) fn mul_add_small(&mut self, m: u64, a: u64) {
        let mut carry = a as u128;
        for w in self.0.iter_mut() {
            let t = *w as u128 * m as u128 + carry;
            *w = t as u64;
            carry = t >> 64;
        }
        if carry != 0 {
            self.0.push(carry as u64);
        }
        if m == 0 {
            *self = std::mem::take(self).trim();
        }
    }

    /// self = self / d, returning the remainder; d > 0.
    fn div_small(&mut self, d: u64) -> u64 {
        let mut r = 0u128;
        for w in self.0.iter_mut().rev() {
            let t = (r << 64) | *w as u128;
            *w = (t / d as u128) as u64;
            r = t % d as u128;
        }
        *self = std::mem::take(self).trim();
        r as u64
    }

    pub(crate) fn add(&self, o: &Nat) -> Nat {
        let (a, b) = if self.0.len() >= o.0.len() { (self, o) } else { (o, self) };
        let mut out = Vec::with_capacity(a.0.len() + 1);
        let mut carry = 0u128;
        for (i, x) in a.0.iter().enumerate() {
            let t = *x as u128 + b.0.get(i).copied().unwrap_or(0) as u128 + carry;
            out.push(t as u64);
            carry = t >> 64;
        }
        if carry != 0 {
            out.push(carry as u64);
        }
        Nat(out)
    }

    /// self - o, for o <= self.
    pub(crate) fn sub(&self, o: &Nat) -> Nat {
        debug_assert!(*self >= *o);
        let mut borrow = false;
        let out = self.0.iter().enumerate().map(|(i, x)| {
            let (t, b1) = x.overflowing_sub(o.0.get(i).copied().unwrap_or(0));
            let (t, b2) = t.overflowing_sub(borrow as u64);
            borrow = b1 || b2;
            t
        });
        Nat(out.collect()).trim()
    }

    pub(crate) fn mul(&self, o: &Nat) -> Nat {
        let mut out = vec![0u64; self.0.len() + o.0.len()];
        for (i, x) in self.0.iter().enumerate() {
            let mut carry = 0u128;
            for (w, y) in out[i..].iter_mut().zip(&o.0) {
                let t = *x as u128 * *y as u128 + *w as u128 + carry;
                *w = t as u64;
                carry = t >> 64;
            }
            out[i + o.0.len()] = carry as u64;
        }
        Nat(out).trim()
    }

    /// Quotient and remainder by d > 0 (schoolbook division, SPEC.md 3.6).
    pub(crate) fn div_rem(&self, d: &Nat) -> (Nat, Nat) {
        if *self < *d {
            return (Nat::default(), self.clone());
        }
        if d.0.len() == 1 {
            let mut q = self.clone();
            let r = q.div_small(d.0[0]);
            return (q, Nat::from(r));
        }
        let n = d.0.len();
        let shift = d.0[n - 1].leading_zeros();
        let v = d.shl(shift);
        let mut u = self.shl(shift);
        u.resize(self.0.len() + 1, 0);
        let m = self.0.len() - n;
        let mut q = vec![0u64; m + 1];
        let (top, next) = (v[n - 1] as u128, v[n - 2] as u128);
        for j in (0..=m).rev() {
            let head = ((u[j + n] as u128) << 64) | u[j + n - 1] as u128;
            let (mut qh, mut rh) = (head / top, head % top);
            while qh >> 64 != 0 || qh * next > ((rh << 64) | u[j + n - 2] as u128) {
                qh -= 1;
                rh += top;
                if rh >> 64 != 0 {
                    break;
                }
            }
            // u[j..=j+n] -= qh * v
            let (mut carry, mut borrow) = (0u128, false);
            for i in 0..=n {
                let p = qh * v.get(i).copied().unwrap_or(0) as u128 + carry;
                carry = p >> 64;
                let (t, b1) = u[j + i].overflowing_sub(p as u64);
                let (t, b2) = t.overflowing_sub(borrow as u64);
                u[j + i] = t;
                borrow = b1 || b2;
            }
            if borrow {
                qh -= 1;
                let mut carry = 0u128;
                for i in 0..=n {
                    let t = u[j + i] as u128 + v.get(i).copied().unwrap_or(0) as u128 + carry;
                    u[j + i] = t as u64;
                    carry = t >> 64;
                }
            }
            q[j] = qh as u64;
        }
        u.truncate(n);
        if shift > 0 {
            for i in 0..n {
                let hi = u.get(i + 1).copied().unwrap_or(0);
                u[i] = (u[i] >> shift) | (hi << (64 - shift));
            }
        }
        (Nat(q).trim(), Nat(u).trim())
    }

    /// The greatest common divisor.
    pub(crate) fn gcd(&self, ctx: &mut crate::Ctx, o: &Nat) -> crate::Result<Nat> {
        let (mut a, mut b) = (self.clone(), o.clone());
        while !b.is_zero() {
            // (the steps of the division: quotient times divisor)
            let quotient = a.0.len().saturating_sub(b.0.len()) + 1;
            ctx.tick(quotient.saturating_mul(b.0.len()) + a.0.len() + 8)?;
            let r = a.div_rem(&b).1;
            (a, b) = (b, r);
        }
        Ok(a)
    }

    /// The words of self * 2^s, s < 64, with a leading word only if nonzero.
    fn shl(&self, s: u32) -> Vec<u64> {
        let mut out = Vec::with_capacity(self.0.len() + 2);
        let mut carry = 0u64;
        for x in &self.0 {
            out.push((x << s) | carry);
            carry = if s == 0 { 0 } else { x >> (64 - s) };
        }
        if carry != 0 {
            out.push(carry);
        }
        out
    }
}

impl std::fmt::Display for Nat {
    /// In decimal.
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        const TEN19: u64 = 10_000_000_000_000_000_000;
        let mut x = self.clone();
        let mut parts = vec![];
        while !x.is_zero() {
            parts.push(x.div_small(TEN19));
        }
        let mut s = parts.pop().unwrap_or(0).to_string();
        while let Some(p) = parts.pop() {
            s.push_str(&format!("{p:019}"));
        }
        f.pad_integral(true, "", &s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn division_identity_and_decimal() {
        let mut s = 7u64;
        let mut next = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            match s % 5 {
                0 => 0,
                1 => u64::MAX,
                2 => 1 << 63,
                _ => s.wrapping_mul(0x9e37_79b9_7f4a_7c15),
            }
        };
        for i in 0..40_000usize {
            let a = Nat((0..i % 9).map(|_| next()).collect()).trim();
            let d = Nat((0..1 + i % 5).map(|_| next()).collect()).trim();
            if d.is_zero() {
                continue;
            }
            let (q, r) = a.div_rem(&d);
            assert!(r < d);
            assert_eq!(q.mul(&d).add(&r), a);
            assert_eq!(a.add(&d).sub(&d), a);
        }
        let mut f = Nat::from(1);
        for i in 1..=30 {
            f.mul_add_small(i, 0);
        }
        assert_eq!(f.to_string(), "265252859812191058636308480000000"); // 30!
        assert_eq!(Nat::from(0).to_string(), "0");
    }
}
