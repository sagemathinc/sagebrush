//! The known limits that SPEC.md states: each sentence there, on the input that showed it.
use remez::*;
use std::cell::RefCell;

fn solve(f: &dyn Fn(f64) -> f64, w: Option<&dyn Fn(f64) -> f64>, (a, b): (f64, f64), (m, k): (usize, usize), opt: &Options) -> Best {
    let g = |x: f64| Dd::from(f(x));
    best(&Problem { f: &g, w, a, b, m, k, breakpoints: &[] }, opt).unwrap()
}

#[test]
fn a_polynomial_that_cannot_follow_an_oscillation_is_not_called_solved() {
    // E* <= 1, the error of r = 0. The exchange stops early here, with an r worse than 0; that must show in the status,
    // and L and U must be right for this r.
    for (c, m) in [(200.0, 100), (150.0, 60), (300.0, 80)] {
        let f = |x: f64| (c * x + 0.3f64).sin();
        let r = solve(&f, None, (-1.0, 1.0), (m, 0), &Options::default());
        assert!(r.lower <= 1.0, "c={c} m={m}: {}", r.lower);
        assert!(r.status == Status::NotConverged || r.upper <= 1.0 + 1e-9, "c={c} m={m}: {:?} {}", r.status, r.upper);
        for i in 0..=4000 {
            let x = i as f64 / 2000.0 - 1.0;
            assert!((f(x) - r.r.eval(x)).abs() <= r.upper + 1e-12, "c={c} m={m} at {x}");
        }
    }
}

#[test]
fn without_a_stated_error_u_is_short_by_no_more_than_the_noise() {
    // exp in doubles is off by less than one unit in the last place, on [0,3] at most 2^-48
    for m in [10, 12] {
        let r = solve(&|x| x.exp(), None, (0.0, 3.0), (m, 0), &Options { f_rel_err: 0.0, ..Options::default() });
        for x in (0..=20_000).map(|i| (i as f64 * 1.5e-4).min(3.0)).chain([2.9406345350663337]) {
            let e = (Dd::from(x.exp()) - r.r.eval_dd(x)).abs().hi;
            assert!(e <= r.upper + 2f64.powi(-48), "m={m} at {x}: {e:e} {:e}", r.upper);
        }
    }
}

#[test]
fn spacing_of_the_samples_when_there_are_few_doubles() {
    // (b-a)/1100 is 2.7 doubles here; the places are rounded to doubles, so 3 are possible, but not more
    let eps = f64::EPSILON;
    let (a, b) = (1.0, 1.0 + 3000.0 * eps);
    let seen = RefCell::new(vec![a, b]);
    let f = |x: f64| {
        seen.borrow_mut().push(x);
        (x - (1.0 + 1000.0 * eps)).abs()
    };
    solve(&f, None, (a, b), (3, 0), &Options::default());
    let mut x = seen.into_inner();
    x.sort_by(f64::total_cmp);
    let gap = x.windows(2).map(|p| p[1] - p[0]).fold(0.0, f64::max);
    assert!(gap <= 3000.0 * eps / 1100.0 + eps, "{} doubles", gap / eps);
}

#[test]
fn r_can_be_above_the_largest_double() {
    // the same problem 2^10 times smaller, where nothing overflows, has the same r and E up to that factor
    let w = |x: f64| 1e-300 * (2.0 + x);
    let run = |s: f64| solve(&|x| s * (1.7e308 * (3.0 * x).cos()), Some(&w), (-1.0, 1.0), (3, 2), &Options::default());
    let (r, small) = (run(1.0), run(2f64.powi(-10)));
    assert_eq!((r.status, small.status), (Status::Converged, Status::Converged));
    assert!((r.error / small.error / 1024.0 - 1.0).abs() < 1e-9, "{:e} {:e}", r.error, small.error);
    let mut infinite = 0;
    for i in 0..=2000 {
        let x = i as f64 / 1000.0 - 1.0;
        let (v, s) = (r.r.eval(x), small.r.eval(x));
        assert!(!v.is_nan() && s.is_finite());
        if v.is_infinite() {
            infinite += 1;
            assert!(s.abs() >= f64::MAX / 1024.0 * (1.0 - 1e-9), "{x}");
        } else {
            assert!((v / 1024.0 - s).abs() <= 1e-9 * f64::MAX / 1024.0, "{x}");
        }
    }
    assert!(infinite > 0);
}
