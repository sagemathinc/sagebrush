//! A stop pending during an extended gcd answered from the operands' tops (a
//! large common factor) ends the call, as the half-gcd's rounds do.  Its own
//! test binary: Stop is process-wide, and no other test runs beside it.  The
//! half-gcd is the dashu backend's (none with the feature `num-backend`).
#![cfg(not(feature = "num-backend"))]

use dashu_int::{IBig, UBig};
use sagebrush_bigint::hgcd::xgcd;
use sagebrush_interrupt::{catch, clear, hooks, request};

#[test]
fn a_pending_stop_ends_a_common_factor_xgcd() {
    let g = (UBig::ONE << ((1usize << 20) + 10)) - UBig::ONE;
    let (a, b) = (&g * UBig::from(89u8), &g * UBig::from(55u8));
    // without a stop: the answer, (g, -21, 34)
    hooks::reset();
    clear();
    assert_eq!(xgcd(&a, &b), (g.clone(), IBig::from(-21), IBig::from(34)));
    // with one pending: the call ends with it
    request();
    let r = catch(|| xgcd(&a, &b));
    clear();
    hooks::reset();
    assert!(r.is_err(), "a pending stop was not honoured");
}
