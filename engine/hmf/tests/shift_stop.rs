//! Stop in the factor searches' shifts (EN08-p2 F2): every shift of
//! fpoly::factor_squarefree and gpoly::factor_squarefree asks a WebAssembly
//! host (check_coarse, phase "hmf shift"), so a non-squarefree input that
//! exhausts its deg^2 + 1 shifts is stoppable at each one; a Stop at the
//! middle shift stops it, and the next call gives the same refusal.  (A
//! file of its own: the hooks and the Stop request are process-wide.)

#![cfg(not(target_arch = "wasm32"))]

use sagebrush_bigint::BigInt;
use sagebrush_hmf::fpoly::{self, FInt};
use sagebrush_hmf::gpoly;
use sagebrush_hmf::rqf::{QElt, QuadField};
use sagebrush_interrupt::{catch, hooks};

/// Run f traced: (its result, the shifts' host polls, every host poll).
fn traced<T>(f: impl FnOnce() -> T) -> (T, usize, u64) {
    hooks::reset();
    hooks::trace();
    let r = f();
    let (shifts, coarse) = (hooks::traced("hmf shift").len(), hooks::coarse());
    hooks::reset();
    (r, shifts, coarse)
}

/// A Stop at the middle shift's poll stops f, and the next call agrees.
fn stops_at_the_middle_shift<T: PartialEq + std::fmt::Debug>(f: impl Fn() -> T) {
    let (want, _, _) = traced(&f);
    hooks::reset();
    hooks::trace();
    let _ = f();
    let polls = hooks::traced("hmf shift");
    hooks::reset();
    hooks::arm_at(polls[polls.len() / 2]);
    let r = catch(&f);
    let phase = hooks::stopped_in();
    hooks::reset();
    sagebrush_interrupt::clear();
    assert!(r.is_err() && phase == "hmf shift", "stopped in {:?}", phase);
    assert_eq!(f(), want);
}

#[test]
fn every_shift_is_a_host_poll() {
    // (x - 1)^2 (x + 1): degree 3, so all 3^2 + 1 = 10 shifts are tried
    let fi = |a: i64| FInt::new(BigInt::from(a), BigInt::from(0));
    let f: Vec<FInt> = [1, -1, -1, 1].iter().map(|&a| fi(a)).collect();
    let run = || fpoly::factor_squarefree(&f, &BigInt::from(3));
    let (r, shifts, coarse) = traced(run);
    assert!(r.unwrap_err().contains("10 shifts"));
    // every host poll is a shift's: ten shifts, ten polls
    assert_eq!((shifts, coarse), (10, 10));
    stops_at_the_middle_shift(run);

    let fld = QuadField::new(5).unwrap();
    let g: Vec<QElt> = [1, -1, -1, 1].iter().map(|&a| QElt::new(a, 0)).collect();
    let run = || gpoly::factor_squarefree(&fld, &g, &BigInt::from(3));
    let (r, shifts, coarse) = traced(run);
    assert!(r.unwrap_err().contains("10 shifts"));
    // every host poll is a shift's: ten shifts, ten polls
    assert_eq!((shifts, coarse), (10, 10));
    stops_at_the_middle_shift(run);
}
