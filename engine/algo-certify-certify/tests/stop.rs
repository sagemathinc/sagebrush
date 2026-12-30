//! The engine's process-wide Stop flag (a test of its own process).
use nu_lp_certify::*;

#[test]
fn the_engines_stop_flag_is_a_value() {
    let ctl = Ctl::default();
    let lp = Lp::from_f64(&[1.0], &[(0, 0, 1.0)], &[1.0], &[2.0], &[0.0], &[9.0], &ctl).unwrap();
    let run = || check_basis(&lp, &[Status::Basic], &[Status::AtLower], &ctl);
    sagebrush_interrupt::request();
    assert_eq!(run(), Err(Error::Cancelled));
    sagebrush_interrupt::clear();
    assert!(matches!(run(), Ok(BasisVerdict::ProvedOptimal { .. })));
}
