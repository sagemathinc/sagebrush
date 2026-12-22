//! Products of polynomials with nonnegative integer coefficients by
//! Kronecker substitution: the coefficients are packed into one big integer
//! (slots of whole 64-bit words, wide enough for the product's coefficients)
//! and multiplied with the big integers' own (subquadratic) product.  The
//! certificate generator (prove.rs) uses it for the arithmetic of Z_q / p^k
//! of large degree and for its products of polynomials over Z / p^k.

use num_integer::Integer;
use num_traits::Zero;
use sagebrush_bigint::{BigInt, BigUint, Sign};

/// a * b for polynomials with coefficients in [0, 2^bits), constant term
/// first (no reduction).
pub fn mul_raw(a: &[BigInt], b: &[BigInt], bits: u64) -> Vec<BigInt> {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let out = a.len() + b.len() - 1;
    if a.len().min(b.len()) <= 6 {
        let w = crate::meter::limbs_of(bits);
        crate::meter::products(a.len() as u64 * b.len() as u64, w, w);
        let mut c = vec![BigInt::zero(); out];
        for (i, x) in a.iter().enumerate() {
            if x.is_zero() {
                continue;
            }
            for (j, y) in b.iter().enumerate() {
                c[i + j] += x * y;
            }
        }
        return c;
    }
    let lenbits = 64 - (a.len().min(b.len()) as u64).leading_zeros() as u64;
    let slot = (2 * bits + lenbits + 1).div_ceil(64) as usize;
    let pack = |v: &[BigInt]| -> BigUint {
        let mut limbs = vec![0u64; v.len() * slot];
        for (i, c) in v.iter().enumerate() {
            let (_, d) = c.to_u64_digits();
            limbs[i * slot..i * slot + d.len()].copy_from_slice(&d);
        }
        BigUint::from_slice_u64(&limbs)
    };
    crate::meter::products(1, (a.len() * slot) as u64, (b.len() * slot) as u64);
    let prod = pack(a) * pack(b);
    let d = prod.to_u64_digits();
    (0..out)
        .map(|i| {
            let lo = (i * slot).min(d.len());
            let hi = ((i + 1) * slot).min(d.len());
            BigInt::from_biguint(Sign::Plus, BigUint::from_slice_u64(&d[lo..hi]))
        })
        .collect()
}

/// a * b mod pk, coefficients of a and b in [0, pk).
pub fn mul_mod(a: &[BigInt], b: &[BigInt], pk: &BigInt) -> Vec<BigInt> {
    // (the reductions: a division of 2w limbs by w each)
    let w = crate::meter::limbs_of(pk.bits());
    crate::meter::products((a.len() + b.len()) as u64, w, w);
    mul_raw(a, b, pk.bits()).into_iter().map(|c| c.mod_floor(pk)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kronecker_matches_schoolbook() {
        let pk = BigInt::from(1_000_003u64).pow(40);
        let mut x = BigInt::from(12345u64);
        let mut next = || {
            x = (&x * &x + BigInt::from(7u64)).mod_floor(&pk);
            x.clone()
        };
        for (la, lb) in [(1, 1), (7, 9), (30, 17), (64, 64)] {
            let a: Vec<BigInt> = (0..la).map(|_| next()).collect();
            let b: Vec<BigInt> = (0..lb).map(|_| next()).collect();
            let mut want = vec![BigInt::zero(); la + lb - 1];
            for i in 0..la {
                for j in 0..lb {
                    want[i + j] += &a[i] * &b[j];
                }
            }
            let want: Vec<BigInt> = want.into_iter().map(|c| c.mod_floor(&pk)).collect();
            assert_eq!(mul_mod(&a, &b, &pk), want);
        }
    }
}
