//! The proved bounds, also for iterates that have not converged.
use remez::*;

#[test]
fn lower_bound_holds_for_unconverged_iterates() {
    // known best errors: |x| from a converged run; x^(m+1) from the formula
    let f = |x: f64| Dd::from(x.abs());
    for (m, k) in [(8, 0), (31, 0), (4, 4), (6, 5)] {
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k, breakpoints: &[0.0] };
        let done = best(&p, &Options { f_rel_err: 0.0, ..Options::default() }).unwrap();
        assert_eq!(done.status, Status::Converged);
        for max_iter in 1..8 {
            let r = best(&p, &Options { f_rel_err: 0.0, max_iter, ..Options::default() }).unwrap();
            assert!(r.lower <= done.upper && done.lower <= r.upper, "{m} {k} {max_iter}");
        }
    }
}

#[test]
fn stated_error_of_f_enters_the_bounds() {
    // the callback is wrong by up to 1e-6 relative; the bounds must still hold for exp itself
    let exact = |m| {
        let p = Problem { f: &|x: f64| Dd::from(x.exp()), w: None, a: -1.0, b: 1.0, m, k: 0, breakpoints: &[] };
        best(&p, &Options::default()).unwrap()
    };
    let noisy = |x: f64| Dd::from(x.exp() * (1.0 + 0.99e-6 * (1e4 * x).sin()));
    for m in [1, 3, 5, 6] {
        let e = exact(m);
        let p = Problem { f: &noisy, w: None, a: -1.0, b: 1.0, m, k: 0, breakpoints: &[] };
        let r = best(&p, &Options { f_rel_err: 1e-6, ..Options::default() }).unwrap();
        assert!(r.lower <= e.upper, "m={m} {:e} {:e}", r.lower, e.upper);
        assert!(r.upper >= e.lower * (1.0 - 1e-12), "m={m} {:e} {:e}", r.upper, e.lower);
    }
}

#[test]
fn proved_upper_bound() {
    let f = |x: f64| Dd::from(x.exp());
    let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m: 3, k: 0, breakpoints: &[] };
    let r = best(&p, &Options::default()).unwrap();
    // |e'| <= e + max|r'| <= 2.72 + 2.72 + something: 6 is a safe bound
    let u = prove_upper(&p, &r, f64::EPSILON, &|_, _| 6.0, r.error * 1.001, 200_000, &|| false).unwrap();
    assert!(u >= r.lower && u >= r.error * (1.0 - 1e-12), "{u:e} {:e}", r.error);
    assert!(u <= r.error * 1.01, "{u:e} {:e}", r.error);
    // few cells: still a bound, a worse one
    let v = prove_upper(&p, &r, f64::EPSILON, &|_, _| 6.0, 0.0, 10, &|| false).unwrap();
    assert!(v > u && v.is_finite());
    // useless slopes give no bound
    for s in [f64::NAN, -1.0, f64::INFINITY] {
        assert_eq!(prove_upper(&p, &r, 0.0, &|_, _| s, 0.0, 100, &|| false).unwrap(), f64::INFINITY);
    }
    assert_eq!(prove_upper(&p, &r, 0.0, &|_, _| 6.0, 0.0, 100, &|| true).unwrap_err(), Error::Cancelled);
}

#[test]
fn denominators_are_proved_free_of_zeros() {
    let f = |x: f64| Dd::from(1.0 / (1.0 + 25.0 * x * x) + x.abs());
    for (m, k) in [(2, 2), (3, 4), (6, 6), (5, 9)] {
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.0, m, k, breakpoints: &[0.0] };
        let r = best(&p, &Options::default()).unwrap();
        assert_eq!(r.pole_free, Some(true), "{m} {k}");
    }
}

#[test]
fn both_forms_of_a_polynomial_agree() {
    let f = |x: f64| Dd::from((5.0 * x).sin());
    for m in [0, 1, 5, 60, 200] {
        let p = Problem { f: &f, w: None, a: -1.0, b: 3.0, m, k: 0, breakpoints: &[] };
        let r = best(&p, &Options::default()).unwrap();
        for i in 0..=1000 {
            let x = -1.0 + 0.004 * i as f64;
            let d = (r.r.eval_dd(x) - r.r.eval_barycentric(x)).abs().hi;
            assert!(d < 1e-20, "m={m} x={x} {d:e}");
        }
    }
}
