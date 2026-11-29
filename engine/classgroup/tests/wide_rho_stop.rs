//! Stop inside the arbitrary-precision rho attempt on a cofactor above 1024 bits (its own test binary: the
//! interrupt flag and the check counters are process-wide).  Its polls are traced on a full run, then Stop
//! is armed at one of them midway: the call unwinds there, and the next call works.
use sagebrush_bigint::BigInt;
use sagebrush_classgroup::api::factor_integer;
use sagebrush_interrupt::hooks;

#[test]
fn stop_inside_wide_rho() {
    // (2^607 - 1)(2^521 - 1): 1128 bits, no small factor and not a power, so the whole bounded attempt runs
    let one = BigInt::from(1);
    let n = (num_traits::pow(BigInt::from(2), 607) - &one) * (num_traits::pow(BigInt::from(2), 521) - &one);
    let f = || {
        let _ = factor_integer(&n);
    };
    sagebrush_interrupt::clear();
    hooks::reset();
    hooks::trace();
    f();
    let idx = hooks::traced("wide rho");
    hooks::reset();
    // one coarse poll per 2^16 limb products: 18 limbs, so every 202 steps of about 828,000
    assert!(idx.len() > 1000, "{} polls", idx.len());
    hooks::arm_at(idx[idx.len() / 2]);
    let r = sagebrush_interrupt::catch(&f);
    let at = hooks::stopped_in();
    hooks::reset();
    sagebrush_interrupt::clear();
    assert!(r.is_err(), "not interrupted");
    assert_eq!(at, "wide rho");
    // and afterwards it runs normally
    assert_eq!(factor_integer(&BigInt::from(91)).unwrap(), vec![(BigInt::from(7), 1), (BigInt::from(13), 1)]);
}
