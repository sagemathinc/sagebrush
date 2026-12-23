//! Stop during L(E, s) (lfun.rs), with the interrupt crate's test hooks: an
//! evaluation stopped in its main pass or in Dokchitser's check unwinds, the
//! next evaluation works and gives the same value, and a check that was
//! stopped is never recorded as passed (the next evaluation of the same data
//! runs it again).  One test in its own binary: the hooks and the request flag
//! are process-wide.

use sagebrush_ap::lfun::{l_values_checked, Check};
use sagebrush_ball::{Ball, CBall};
use sagebrush_interrupt::{catch, hooks};

/// [0, a_1, ..., a_n] of 389a1 (a_389 = 1).
fn an389(n: usize) -> Vec<i64> {
    let e = sagebrush_ap::EllipticCurve::new([0, 1, 1, -2, 0]).unwrap();
    let mut an = vec![0i64; n + 1];
    an[1] = 1;
    for (p, v) in sagebrush_ap::aplist(&e, n as u64) {
        let p = p as usize;
        let (good, a_p) = match v {
            Some(x) => (true, x),
            None => (false, 1),
        };
        let (mut pk, mut prev, mut cur) = (p, 1i64, a_p);
        while pk <= n {
            an[pk] = cur;
            let next = if good { a_p * cur - p as i64 * prev } else { a_p * cur };
            prev = cur;
            cur = next;
            pk *= p;
        }
    }
    for k in 2..=n {
        let mut m = k;
        let mut p = 2;
        while p * p <= m && m % p != 0 {
            p += 1;
        }
        if p * p > m {
            continue;
        }
        let mut pk = 1;
        while m % p == 0 {
            m /= p;
            pk *= p;
        }
        if m > 1 {
            an[k] = an[pk] * an[m];
        }
    }
    an
}

/// The polls of the main pass alone and of a whole checked evaluation, in a
/// thread of their own (the record of a passed check is per thread: this
/// thread's stays empty).
fn polls(an: &[i64], s: &CBall, prec: u64) -> (u64, u64) {
    let (an, s) = (an.to_vec(), s.clone());
    std::thread::spawn(move || {
        hooks::reset();
        l_values_checked(&an, 389, Some(1), &s, 1, prec, Check::Skip).unwrap();
        let main = hooks::total();
        hooks::reset();
        l_values_checked(&an, 389, None, &s, 1, prec, Check::Always).unwrap();
        (main, hooks::total())
    })
    .join()
    .unwrap()
}

#[test]
fn stop_in_the_sum_or_the_check_leaves_nothing_recorded() {
    let an = an389(4000);
    let s = CBall::new(Ball::from_f64_exact(0.5).unwrap(), Ball::from_f64_exact(3.0).unwrap());
    // (each case at a precision of its own: no record of one covers the other)
    // (rising precisions: a record covers the lower ones; 100 and 128 bits run
    // on the fixed-width balls, 200 on the BigInt balls)
    for (prec, in_check) in [(100u64, false), (128, true), (200, true)] {
        let (main, all) = polls(&an, &s, prec);
        assert!(all > main + 10, "the check makes its own polls: {} vs {}", all, main);
        let at = if in_check { main + (all - main) / 2 } else { main / 2 };
        hooks::reset();
        hooks::arm_at(at.max(1));
        let r = catch(|| l_values_checked(&an, 389, None, &s, 1, prec, Check::Once));
        assert!(r.is_err(), "prec {}: stopped at poll {} of {}", prec, at, all);
        sagebrush_interrupt::clear();
        hooks::reset();
        // the next evaluation works and runs the check afresh: a stopped
        // check was not recorded as passed
        let again = l_values_checked(&an, 389, None, &s, 1, prec, Check::Once).unwrap();
        assert!(!again.check.is_zero(), "prec {}: after Stop at poll {} the check must run again", prec, at);
        // its value is the unstopped one's
        let skipped = l_values_checked(&an, 389, Some(1), &s, 1, prec, Check::Skip).unwrap();
        assert!(again.derivs[0].overlaps(&skipped.derivs[0]) && again.derivs[1].overlaps(&skipped.derivs[1]));
        // and now it is recorded: the next evaluation reuses it
        let reused = l_values_checked(&an, 389, None, &s, 1, prec, Check::Once).unwrap();
        assert!(reused.check.is_zero());
    }
}
