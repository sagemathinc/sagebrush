//! The interrupt hooks are process-wide, so run this test on its own.
#![cfg(not(target_arch = "wasm32"))]
use sagebrush_arith::cost::{tallied, Family};
use sagebrush_arith::zpoly::mul;
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::{catch, clear, hooks};

#[test]
fn large_product_charges_and_stops() {
    let a = vec![(BigInt::from(1) << 1000usize) - 1; 1000];
    let expected = mul(&a, &a); // warm the transform tables
    hooks::reset();
    let start = tallied();
    assert_eq!(mul(&a, &a), expected);
    let end = tallied();
    for f in [Family::Move, Family::MulNtt, Family::MulSchool, Family::ModArith] {
        assert!(end.get(f) > start.get(f));
    }
    let total = hooks::total();
    for i in [1, total / 2, total] {
        hooks::reset();
        hooks::arm_at(i);
        assert!(catch(|| mul(&a, &a)).is_err());
        clear();
    }
    hooks::reset();
    assert_eq!(mul(&a, &a), expected);
}
