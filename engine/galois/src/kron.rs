//! Products of polynomials with nonnegative integer coefficients by
//! Kronecker substitution: the coefficients are packed into one big integer
//! (slots of whole 64-bit words, wide enough for the product's coefficients)
//! and multiplied with the big integers' own (subquadratic) product.  The
//! certificate generator (prove.rs) uses it for the arithmetic of Z_q / p^k
//! of large degree and for its products of polynomials over Z / p^k.

use num_integer::Integer;
use num_traits::{Signed, Zero};
use sagebrush_bigint::{BigInt, BigUint, Sign};

/// a * b for polynomials with integer coefficients, constant term first (no
/// reduction): packed when every coefficient is in [0, 2^bits), else (a sign,
/// or a coefficient too wide for the slots) coefficient by coefficient.
pub fn mul_raw(a: &[BigInt], b: &[BigInt], bits: u64) -> Vec<BigInt> {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let out = a.len() + b.len() - 1;
    let packable = |v: &[BigInt]| v.iter().all(|c| !c.is_negative() && c.bits() <= bits);
    if a.len().min(b.len()) <= 6 || !packable(a) || !packable(b) {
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

/// a * b mod pk (residues in [0, pk) out; any integers in, reduced first
/// when they are not residues already).
pub fn mul_mod(a: &[BigInt], b: &[BigInt], pk: &BigInt) -> Vec<BigInt> {
    let reduced = |v: &[BigInt]| -> Option<Vec<BigInt>> { v.iter().any(|c| c.is_negative() || c >= pk).then(|| v.iter().map(|c| c.mod_floor(pk)).collect()) };
    let (ra, rb) = (reduced(a), reduced(b));
    if ra.is_some() || rb.is_some() {
        return mul_mod(ra.as_deref().unwrap_or(a), rb.as_deref().unwrap_or(b), pk);
    }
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

    /// Random signed and over-wide coefficients: the packed product would drop
    /// a sign or overlap its slots, so they take the coefficient-by-coefficient
    /// path; residues take the packed one; both equal the schoolbook product.
    #[test]
    fn signed_and_wide_coefficients_match_schoolbook() {
        let bits = 300u64;
        let pk = BigInt::from(3u64).pow(189); // 300 bits
        let mut s = 0x9e37_79b9_7f4a_7c15u64;
        let mut rnd = |width: u64| -> BigInt {
            let mut x = BigInt::zero();
            for _ in 0..width.div_ceil(64) {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                x = (x << 64u32) + BigInt::from(s);
            }
            let x: BigInt = x >> (64 * width.div_ceil(64) - width) as u32;
            if s & 1 == 1 { -x } else { x }
        };
        for trial in 0..40 {
            let (la, lb) = (7 + trial % 5, 8 + trial % 7);
            // (some all residues, some signed, some wider than the slots)
            let width = [bits - 1, bits, bits + 70][trial % 3];
            let a: Vec<BigInt> = (0..la).map(|_| if trial % 4 == 0 { rnd(width).abs() } else { rnd(width) }).collect();
            let b: Vec<BigInt> = (0..lb).map(|_| rnd(width)).collect();
            let mut want = vec![BigInt::zero(); la + lb - 1];
            for i in 0..la {
                for j in 0..lb {
                    want[i + j] += &a[i] * &b[j];
                }
            }
            assert_eq!(mul_raw(&a, &b, bits), want, "trial {}", trial);
            let want_mod: Vec<BigInt> = want.iter().map(|c| c.mod_floor(&pk)).collect();
            assert_eq!(mul_mod(&a, &b, &pk), want_mod, "trial {} mod p^k", trial);
        }
    }
}
