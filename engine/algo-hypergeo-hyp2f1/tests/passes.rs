//! A call has no limit but the arithmetic's: the passes grow until none of `Options`'
//! limits matters, a series that can't end is not begun, and `stop` ends any of them.
use spf_hyp2f1::*;

/// Beyond the first pass. The numbers: mpmath, Pfaff's series (DLMF 15.8.1) summed at 1500 and 2500 digits,
/// and (1-z)^-1e6 beyond every double.
#[test]
fn later_passes_reach_what_the_first_does_not() {
    let z = (0.5, 1749.375, -2095.3125, -2.375);
    let first = real_with(z.0, z.1, z.2, z.3, &Options::pass(0));
    assert_eq!(first.status, Status::NotMet);
    let v = real(z.0, z.1, z.2, z.3);
    assert_eq!((v.value, v.status), (0.6750547516914451, Status::Ok), "{v:?}");
    let v = real(0.5, 1e6, 0.7, 0.9999);
    assert_eq!((v.value, v.status), (f64::INFINITY, Status::Overflow), "{v:?}");
}

#[test]
fn limits_grow_to_the_arithmetics_own() {
    let (first, last) = (Options::pass(0), Options::pass(100));
    assert_eq!((first.max_terms, first.max_bits, first.max_work), (200_000, 32_768, 120_000_000));
    assert_eq!((last.max_terms, last.max_bits, last.max_work), (1 << 53, 1 << 24, u64::MAX));
    let two = Options::pass(2);
    assert_eq!((two.max_terms, two.max_bits, two.max_work), (12_800_000, 1 << 21, 7_680_000_000));
}

/// More terms than an index can count (2^53): refused at once, not after years.
#[test]
fn a_series_without_an_end_is_not_begun() {
    for (a, b, c, x, y) in [(1e200, 2.5, 3.5, 0.5, 0.), (1e200, 2.5, 3.5, 0.5, 0.25), (0.5, 1e18, 0.25, -0.5, 0.75), (1e19, 0.5, 0.25, -30., 2.), (1e17, 2., 0.5, 0.5, 0.8)] {
        let mut asked = 0;
        for k in [0, 5, 50] {
            let (v, more) = one_pass(a, b, c, (x, y), false, &Options::pass(k), &mut || { asked += 1; false }).unwrap();
            assert!(v.status == Status::NotMet && !more, "{a} {b} {c} {x} {y}: {v:?} {more}");
        }
        assert!(asked < 3000, "{a} {b} {c} {x} {y}: {asked}");
    }
}

/// `stop` is asked in a series, a polynomial's exact sum, the gamma functions and long terms; the first true ends the call.
#[test]
fn stop_ends_a_call() {
    for (a, b, c, x, y) in [(0.5, 0.25, 1.3, 0.7, 0.), (0.5, 0.25, 1.3, 1., 0.), (-1., 4., 3., 0.75, 0.), (0.5, 0.25, 1.3, 0.5, 0.85), (1e12, 0.5, 0.25, 0.5, 0.), (-1e15, 1e15, 0.25, 0.3, 0.1)] {
        for at in [1, 2, 50] {
            let mut asked = 0;
            let r = one_pass(a, b, c, (x, y), false, &Options::pass(9), &mut || { asked += 1; asked >= at });
            // (an easy one can be done before the last of these)
            if asked >= at {
                assert!(matches!(r, Err(Cancelled)) && asked == at, "{a} {b} {c} {x} {y}: {asked} {r:?}");
            } else {
                assert!(at > 1 && r.is_ok(), "{a} {b} {c} {x} {y}: {asked} {r:?}");
            }
        }
    }
}
