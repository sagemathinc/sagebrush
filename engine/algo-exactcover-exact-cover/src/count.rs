//! Exact counts of any size: just what the counting search needs.

use crate::{Error, Gate};
use std::fmt::Write;

/// A nonnegative integer of any size.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Count {
    /// base 2^64, least significant first, no zero at the top (zero is empty)
    limbs: Vec<u64>,
}

impl Count {
    /// The base 2^64 digits, least significant first; empty for zero.
    pub fn limbs(&self) -> &[u64] {
        &self.limbs
    }

    /// The value, if it is below 2^128.
    pub fn to_u128(&self) -> Option<u128> {
        match self.limbs[..] {
            [] => Some(0),
            [a] => Some(u128::from(a)),
            [a, b] => Some(u128::from(a) | u128::from(b) << 64),
            _ => None,
        }
    }

    /// Adds the count of another page.
    pub fn add(&mut self, other: &Count) -> Result<(), Error> {
        let len = self.limbs.len().max(other.limbs.len()) + 1;
        self.limbs.try_reserve(len - self.limbs.len()).map_err(|_| Error::Allocation)?;
        self.add_limbs(&other.limbs);
        Ok(())
    }

    /// The decimal digits. Quadratic in the length; asks the cancel check.
    pub fn to_decimal(&self, cancel: &mut dyn FnMut() -> bool) -> Result<String, Error> {
        const CHUNK: u64 = 10_000_000_000_000_000_000; // 10^19
        let mut gate = Gate::new(cancel)?;
        let mut rest: Vec<u64> = crate::room(self.limbs.len())?;
        rest.extend_from_slice(&self.limbs);
        // 64 bits are 19.27 digits, so at most 64 n / 63 + 1 chunks of 19
        let mut chunks: Vec<u64> = crate::room(rest.len() + rest.len() / 63 + 2)?;
        while !rest.is_empty() {
            gate.spend(rest.len() as u64)?;
            let mut carry = 0u64;
            for x in rest.iter_mut().rev() {
                let t = u128::from(carry) << 64 | u128::from(*x);
                *x = (t / u128::from(CHUNK)) as u64; // carry < CHUNK, so it fits
                carry = (t % u128::from(CHUNK)) as u64;
            }
            chunks.push(carry);
            trim(&mut rest);
        }
        let mut s = String::new();
        s.try_reserve_exact(chunks.len().saturating_mul(19).max(1)).map_err(|_| Error::Allocation)?;
        // written in place: every chunk has at most 19 digits
        write!(s, "{}", chunks.pop().unwrap_or(0)).map_err(|_| Error::Allocation)?;
        for c in chunks.iter().rev() {
            gate.spend(1)?;
            write!(s, "{c:019}").map_err(|_| Error::Allocation)?;
        }
        Ok(s)
    }

    /// Zero, with room for n limbs.
    pub(crate) fn with_room(n: usize) -> Result<Count, Error> {
        Ok(Count { limbs: crate::room(n)? })
    }

    pub(crate) fn set_one(&mut self) {
        self.limbs.clear();
        self.limbs.push(1);
    }

    pub(crate) fn mul_small(&mut self, m: u64) {
        let mut carry = 0u64;
        for x in &mut self.limbs {
            let t = u128::from(*x) * u128::from(m) + u128::from(carry); // <= (2^64 - 1) 2^64
            *x = t as u64;
            carry = (t >> 64) as u64;
        }
        if carry > 0 {
            self.limbs.push(carry);
        }
        trim(&mut self.limbs);
    }

    pub(crate) fn add_u128(&mut self, x: u128) {
        self.add_limbs(&[x as u64, (x >> 64) as u64]);
    }

    pub(crate) fn add_limbs(&mut self, b: &[u64]) {
        let mut b = b;
        while let [head @ .., 0] = b {
            b = head;
        }
        if self.limbs.len() < b.len() {
            self.limbs.resize(b.len(), 0);
        }
        let mut carry = false;
        for (i, x) in self.limbs.iter_mut().enumerate() {
            if i >= b.len() && !carry {
                break;
            }
            let (s, c1) = x.overflowing_add(b.get(i).copied().unwrap_or(0));
            let (s, c2) = s.overflowing_add(u64::from(carry));
            *x = s;
            carry = c1 || c2;
        }
        if carry {
            self.limbs.push(1);
        }
    }
}

fn trim(v: &mut Vec<u64>) {
    while v.last() == Some(&0) {
        v.pop();
    }
}
