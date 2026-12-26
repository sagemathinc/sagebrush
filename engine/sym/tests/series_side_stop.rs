//! A limit from the right that ends early, by a Stop or by an error, leaves
//! nothing behind: later two-sided expansions still refuse a branch that
//! holds for x > 0 only.  In its own test binary: the Stop request is the
//! process's.
use sagebrush_interrupt as stop;
use sagebrush_sym::limit::{try_limit, Dir};
use sagebrush_sym::{err, expr::*, parse::parse, series::taylor};

/// sqrt(x^2 + x^3) is |x| sqrt(1 + x): no expansion holds on both sides of 0
/// (x + x^2/2 - ..., the answer for x > 0, has the wrong sign for x < 0).
fn two_sided_is_refused() -> bool {
    match err::catch(|| taylor(&parse("sqrt(x^2 + x^3)"), "x", &zero(), 4)) {
        Err(e) => format!("{:?}", e).contains("branch point"),
        Ok(_) => false,
    }
}

#[test]
fn a_stopped_limit_from_the_right_leaves_later_expansions_two_sided() {
    err::install_quiet_hook();
    assert!(two_sided_is_refused());
    let oo = infinity();
    for (f, a) in [("(sqrt(x^2 + x^3) - x)/x^2", zero()), ("sqrt(x^2 + x) - x", oo)] {
        let f = parse(f);
        let run = || try_limit(&f, "x", &a, Dir::Plus);
        let whole = run().unwrap();
        // Stop at each check of the limit in turn, until it ends by itself
        let mut stopped = 0;
        for k in 1.. {
            stop::hooks::arm_after(k);
            let r = stop::catch(run);
            stop::hooks::reset();
            stop::clear();
            assert!(two_sided_is_refused(), "after a Stop at check {}", k);
            match r {
                Err(_) => stopped += 1,
                Ok(r) => {
                    assert_eq!(r.unwrap(), whole);
                    break;
                }
            }
        }
        assert!(stopped > 5, "{} stops", stopped);
    }
}

#[test]
fn a_right_sided_expansion_that_fails_leaves_later_ones_two_sided() {
    err::install_quiet_hook();
    // (its error is thrown, not returned: the pole of gamma at 0)
    let r = err::catch(|| sagebrush_sym::series::series_right(&parse("gamma(x)"), "x", 4));
    assert!(r.is_err(), "thrown");
    assert!(two_sided_is_refused());
}
