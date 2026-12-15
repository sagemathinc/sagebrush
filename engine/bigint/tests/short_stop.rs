//! A separate binary because Stop is process-wide.
#![cfg(all(not(feature = "num-backend"), target_pointer_width = "64"))]

use num_integer::Integer;
use sagebrush_bigint::{from_limbs, BigInt};
use sagebrush_interrupt::{catch, clear, request};

#[test]
fn long_word_division_polls() {
    let a = from_limbs(true, &[!0; 3907]);
    let b = BigInt::from(7);
    request();
    let result = catch(|| a.div_rem(&b));
    clear();
    assert!(result.is_err());
    let (q, r) = a.div_rem(&b);
    assert_eq!(q * b + r, a);
}
