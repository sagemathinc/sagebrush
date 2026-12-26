//! No size is refused, and long work without a call of f asks `cancel`.
use remez::*;
use std::cell::Cell;

fn solve(f: &dyn Fn(f64) -> Dd, a: f64, (m, k): (usize, usize), breakpoints: &[f64], eta: f64) -> Best {
    let p = Problem { f, w: None, a, b: 1.0, m, k, breakpoints };
    best(&p, &Options { f_rel_err: eta, ..Options::default() }).unwrap()
}

#[test]
fn degrees_above_500() {
    // T_701 has the size 1 and degree 701: the best approximation of degree 700 is 0, with 702 alternations
    let f = |x: f64| {
        let y = Dd::from(2.0 * x);
        let (mut p, mut q) = (Dd::ONE, Dd::from(x));
        for _ in 1..701 {
            (p, q) = (q, y * q - p);
        }
        q
    };
    let r = solve(&f, -1.0, (700, 0), &[], 1e-28);
    assert_eq!((r.status, r.reference.len()), (Status::Converged, 702));
    assert!(r.lower <= 1.0 + 1e-15 && r.upper >= 1.0 - 1e-15, "{} {}", r.lower, r.upper);
}

#[test]
fn rational_degrees_above_40() {
    // by symmetry |x| of type (2n,2n) on [-1,1] has the error of sqrt of type (n,n) on [0,1]
    let f_abs = |x: f64| Dd::from(x.abs());
    let root = |x: f64| Dd::from(x).sqrt();
    let (r, s) = (solve(&f_abs, -1.0, (42, 42), &[0.0], 1e-30), solve(&root, 0.0, (21, 21), &[], 1e-30));
    assert!((r.error / s.error - 1.0).abs() < 1e-9 && r.lower <= s.upper && s.lower <= r.upper, "{} {}", r.error, s.error);
}

#[test]
fn more_than_ten_thousand_break_points() {
    let cuts: Vec<f64> = (0..=10_500).map(|i| i as f64 / 5250.0 - 1.0).collect();
    let r = solve(&|x| Dd::from(x.abs()), -1.0, (2, 0), &cuts, 0.0);
    // |x| of degree 2: x^2 + 1/8
    assert!(r.status == Status::Converged && (r.error - 0.125).abs() < 1e-12, "{:?} {}", r.status, r.error);
}

/// Between two calls of f there is long work of high degree: `cancel` is asked again and again during it.
#[test]
fn cancel_is_asked_between_calls_of_f() {
    let row = Cell::new(0);
    let f = |x: f64| {
        row.set(0);
        Dd::from((300.0 * x).sin())
    };
    // (counted without the questions inside the loops: at most 24, 2 and 2 in a row)
    for (mk, asked) in [((700, 0), 60), ((90, 90), 60), ((120, 60), 60)] {
        let p = Problem { f: &f, w: None, a: -1.0, b: 1.1, m: mk.0, k: mk.1, breakpoints: &[] };
        let cancel = || {
            row.set(row.get() + 1);
            row.get() >= asked
        };
        assert_eq!(best(&p, &Options { cancel: &cancel, ..Options::default() }).unwrap_err(), Error::Cancelled, "{mk:?}");
    }
}

#[test]
fn an_approximation_from_its_parts() {
    let f = |x: f64| Dd::from(x.exp());
    for mk in [(4, 0), (2, 2), (3, 1)] {
        let r = solve(&f, -1.0, mk, &[], f64::EPSILON).r;
        let again = |alpha: Vec<Dd>| {
            Approx::from_parts((r.a, r.b), r.scale_exp, (r.num_support.clone(), alpha), (r.den_support.clone(), r.beta.clone()), r.cheb.clone())
        };
        let s = again(r.alpha.clone()).unwrap();
        for x in [-1.0, -0.3, 0.0, 0.7, 1.0] {
            assert_eq!(s.eval_dd(x), r.eval_dd(x));
        }
        assert!(again(r.alpha[1..].to_vec()).is_none());
        assert!(again(vec![Dd::from(f64::NAN); mk.0 + 1]).is_none());
    }
}
