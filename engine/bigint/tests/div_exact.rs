//! div_exact(x, &d) where d divides x: the quotient, signs as division's, for zero (by a small or a large divisor:
//! dashu's own exact division refuses zero over a larger divisor), small and large values, and the divisor kept.

use num_traits::Zero;
use sagebrush_bigint::{div_exact, from_limbs, BigInt};

#[test]
fn exact_quotients() {
    let big = from_limbs(true, &[3, 5, 7, 11]);
    for d in [BigInt::from(1), BigInt::from(-7), BigInt::from(u64::MAX), from_limbs(false, &[0, 0, 1]), big.clone()] {
        // (zero, by every divisor)
        assert_eq!(div_exact(BigInt::zero(), &d), BigInt::zero(), "0 / {d}");
        for q in [BigInt::from(1), BigInt::from(-1), BigInt::from(12345), from_limbs(true, &[9, 8, 7, 6, 5]), big.clone()] {
            let x = &q * &d;
            assert_eq!(div_exact(x, &d), q, "({q} * {d}) / {d}");
        }
    }
}

#[test]
#[should_panic(expected = "does not divide")]
fn a_divisor_that_does_not_divide_is_refused() {
    let _ = div_exact(BigInt::from(7), &BigInt::from(2));
}

#[test]
#[should_panic(expected = "division by zero")]
fn zero_over_zero_is_refused() {
    let _ = div_exact(BigInt::zero(), &BigInt::zero());
}

#[test]
#[should_panic(expected = "division by zero")]
fn a_zero_divisor_is_refused() {
    let _ = div_exact(BigInt::from(6), &BigInt::zero());
}
