//! Integral elements: coordinates over the integral basis, in i64 exactly when every coordinate fits (S1), so that
//! the derived equality is equality of elements.
use num_traits::{ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Elt {
    /// every coordinate fits in an i64
    S(Vec<i64>),
    /// some coordinate doesn't
    B(Vec<BigInt>),
}

impl Elt {
    pub fn from_big(v: Vec<BigInt>) -> Elt {
        match v.iter().map(|c| c.to_i64()).collect::<Option<Vec<_>>>() {
            Some(s) => Elt::S(s),
            None => Elt::B(v),
        }
    }

    pub(crate) fn from_i128(v: &[i128]) -> Elt {
        match v.iter().map(|&c| i64::try_from(c).ok()).collect::<Option<Vec<_>>>() {
            Some(s) => Elt::S(s),
            None => Elt::B(v.iter().map(|&c| BigInt::from(c)).collect()),
        }
    }

    pub fn from_i64(v: &[i64]) -> Elt {
        Elt::S(v.to_vec())
    }

    /// The coordinates as big integers.
    pub fn to_big(&self) -> Vec<BigInt> {
        match self {
            Elt::S(a) => a.iter().map(|&c| BigInt::from(c)).collect(),
            Elt::B(a) => a.clone(),
        }
    }

    pub fn is_zero(&self) -> bool {
        match self {
            Elt::S(a) => a.iter().all(|&c| c == 0),
            Elt::B(a) => a.iter().all(|c| c.is_zero()),
        }
    }

    pub fn len(&self) -> usize {
        match self {
            Elt::S(a) => a.len(),
            Elt::B(a) => a.len(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Whether p divides every coordinate.
    pub(crate) fn divisible_by(&self, p: u64) -> bool {
        match self {
            // (for p > 2^63 - 1, |c| <= 2^63 < p and p isn't 2^63: only 0 is divisible)
            Elt::S(a) if p > i64::MAX as u64 => a.iter().all(|&c| c == 0),
            Elt::S(a) => a.iter().all(|&c| c % p as i64 == 0),
            Elt::B(a) => a.iter().all(|c| sagebrush_bigint::rem_u64(c, p) == 0),
        }
    }

    /// x / p, for p dividing every coordinate.
    pub(crate) fn div_exact(&self, p: u64) -> Elt {
        match self {
            Elt::S(a) => Elt::S(a.iter().map(|&c| (c as i128 / p as i128) as i64).collect()),
            Elt::B(a) => {
                let bp = BigInt::from(p);
                Elt::from_big(a.iter().map(|c| c / &bp).collect())
            }
        }
    }
}
