//! The line search on the functions (5.1) to (5.4) of Moré and Thuente's paper, against its Tables 5.1 to 5.6.
use nu_opt_large_unconstrained::*;

fn phi(k: usize, a: f64) -> (f64, f64) {
    let gamma = |b: f64| (1.0 + b * b).sqrt() - b;
    let yanai = |b1: f64, b2: f64| {
        let (u, v) = (((1.0 - a).powi(2) + b2 * b2).sqrt(), (a * a + b1 * b1).sqrt());
        (gamma(b1) * u + gamma(b2) * v, gamma(b1) * (a - 1.0) / u + gamma(b2) * a / v)
    };
    match k {
        1 => (-a / (a * a + 2.0), (a * a - 2.0) / (a * a + 2.0).powi(2)),
        2 => {
            let t = a + 0.004;
            (t.powi(5) - 2.0 * t.powi(4), 5.0 * t.powi(4) - 8.0 * t.powi(3))
        }
        3 => {
            let (b, w) = (0.01, 39.0 * std::f64::consts::FRAC_PI_2);
            let (p, q) = if a <= 1.0 - b {
                (1.0 - a, -1.0)
            } else if a >= 1.0 + b {
                (a - 1.0, 1.0)
            } else {
                ((a - 1.0).powi(2) / (2.0 * b) + b / 2.0, (a - 1.0) / b)
            };
            (p + (1.0 - b) / w * (w * a).sin(), q + (1.0 - b) * (w * a).cos())
        }
        4 => yanai(0.001, 0.001),
        5 => yanai(0.01, 0.001),
        _ => yanai(0.001, 0.01),
    }
}

/// function, c1, c2, first trial, evaluations, step, slope as printed in the paper
const TABLES: [(usize, f64, f64, f64, usize, f64, f64); 24] = [
    (1, 0.001, 0.1, 1e-3, 6, 1.4, -9.2e-3),
    (1, 0.001, 0.1, 1e-1, 3, 1.4, 4.7e-3),
    (1, 0.001, 0.1, 1e1, 1, 10.0, 9.4e-3),
    (1, 0.001, 0.1, 1e3, 4, 37.0, 7.3e-4),
    (2, 0.1, 0.1, 1e-3, 12, 1.6, 7.1e-9),
    (2, 0.1, 0.1, 1e-1, 8, 1.6, 1.0e-10),
    (2, 0.1, 0.1, 1e1, 8, 1.6, -5.0e-9),
    (2, 0.1, 0.1, 1e3, 11, 1.6, -2.3e-8),
    (3, 0.1, 0.1, 1e-3, 12, 1.0, -5.1e-5),
    (3, 0.1, 0.1, 1e-1, 12, 1.0, -1.9e-4),
    (3, 0.1, 0.1, 1e1, 10, 1.0, -2.0e-6),
    (3, 0.1, 0.1, 1e3, 13, 1.0, -1.6e-5),
    (4, 0.001, 0.001, 1e-3, 4, 0.08, -6.9e-5),
    (4, 0.001, 0.001, 1e-1, 1, 0.10, -4.9e-5),
    (4, 0.001, 0.001, 1e1, 3, 0.35, -2.9e-6),
    (4, 0.001, 0.001, 1e3, 4, 0.83, 1.6e-5),
    (5, 0.001, 0.001, 1e-3, 6, 0.075, 1.9e-4),
    (5, 0.001, 0.001, 1e-1, 3, 0.078, 7.4e-4),
    (5, 0.001, 0.001, 1e1, 7, 0.073, -2.6e-4),
    (5, 0.001, 0.001, 1e3, 8, 0.076, 4.5e-4),
    (6, 0.001, 0.001, 1e-3, 13, 0.93, 5.2e-4),
    (6, 0.001, 0.001, 1e-1, 11, 0.93, 8.4e-5),
    (6, 0.001, 0.001, 1e1, 8, 0.92, -2.4e-4),
    (6, 0.001, 0.001, 1e3, 11, 0.92, -3.2e-4),
];

#[test]
fn published_tables() {
    let mut equal = 0;
    for (k, c1, c2, first, m, a, g) in TABLES {
        let (f0, s0) = phi(k, 0.0);
        // the function wants c1 < c2
        let c1 = if c1 == c2 { c1 * (1.0 - 1e-9) } else { c1 };
        let r = line_search(&mut |a| phi(k, a), f0, s0, first, f64::INFINITY, c1, c2, 0.0, 60).unwrap();
        assert_eq!(r.kind, Some(StepKind::Strong));
        let (f, g1) = phi(k, r.alpha);
        assert!((f, g1) == (r.f, r.slope));
        assert!(f <= f0 + c1 * r.alpha * s0 && g1.abs() <= c2 * s0.abs());
        // the paper prints two digits; 0.085 is printed as 0.08
        assert!((r.alpha - a).abs() <= 0.065 * a, "{k} {first} {r:?}");
        // the count agrees but for the oscillating function and one other case
        let apart = r.evaluations.abs_diff(m);
        assert!(apart == 0 || apart <= 2 && k == 3 || apart == 1 && k == 6, "{k} {first} {r:?}");
        if apart == 0 && k != 2 && k != 3 && k != 6 {
            assert!((r.slope - g).abs() <= 0.1 * g.abs(), "{k} {first} {r:?}");
        }
        equal += usize::from(apart == 0);
    }
    assert_eq!(equal, 20);
}

type Q = Result<SearchOutcome, Error>;
/// The parabola a^2 - 2 a, searched with c1 = 1e-4 and the given data.
fn para(f0: f64, s0: f64, first: f64, longest: f64, c2: f64, noise: f64, cap: usize) -> Q {
    line_search(&mut |a| (f0 + a * a - 2.0 * a, 2.0 * a - 2.0), f0, s0, first, longest, 1e-4, c2, noise, cap)
}

#[test]
fn simple_cases() {
    // 0.5, then 1.05 = 0.5 + 1.1 * 0.5 (the least extrapolation), then the minimiser of the interpolating cubic
    let r = para(3.0, -2.0, 0.5, f64::INFINITY, 1e-3, 0.0, 20).unwrap();
    assert_eq!((r.alpha, r.f, r.slope, r.kind, r.evaluations), (1.0, 2.0, 0.0, Some(StepKind::Strong), 3));
    assert_eq!((r.change, r.unbounded), (1.0, false));
    // 1.9 has |slope| = 1.8 <= 0.9 * 2, and a^2 - 2 a = -0.19 is a sufficient decrease
    let r = para(3.0, -2.0, 1.9, f64::INFINITY, 0.9, 0.0, 20).unwrap();
    assert_eq!((r.alpha, r.evaluations), (1.9, 1));
    // the longest step
    let r = para(3.0, -2.0, 1.0, 0.25, 0.1, 0.0, 20).unwrap();
    assert_eq!((r.alpha, r.kind, r.evaluations), (0.25, Some(StepKind::AtBound), 1));
    // one evaluation only: a decrease, or nothing
    let r = para(3.0, -2.0, 0.5, f64::INFINITY, 0.1, 0.0, 1).unwrap();
    assert_eq!((r.alpha, r.kind, r.evaluations), (0.5, Some(StepKind::Decrease), 1));
    let r = para(3.0, -2.0, 2.5, f64::INFINITY, 0.1, 0.0, 1).unwrap();
    assert_eq!((r.alpha, r.f, r.slope, r.kind, r.change), (0.0, 3.0, -2.0, None, 1.25));
    // sufficient decrease: a^2 - 2 a <= -2 c1 a fails above a = 2 - 2 c1
    let r = para(0.0, -2.0, 1.9999, f64::INFINITY, 0.99999, 0.0, 1).unwrap();
    assert_eq!(r.kind, None);
    let r = para(0.0, -2.0, 1.9997, f64::INFINITY, 0.99999, 0.0, 1).unwrap();
    assert_eq!(r.kind, Some(StepKind::Strong));
    // values lost in rounding: only with `noise`
    let mut flat = |a: f64| (1.0 + 1e-14, 1e-10 * (a - 1.0));
    let r = line_search(&mut flat, 1.0, -1e-10, 0.5, 9.0, 1e-4, 0.1, 1e-12, 20).unwrap();
    assert_eq!((r.alpha, r.kind, r.evaluations), (1.05, Some(StepKind::Approximate), 2));
    let r = line_search(&mut flat, 1.0, -1e-10, 0.5, 9.0, 1e-4, 0.1, 1e-15, 20).unwrap();
    assert_eq!(r.kind, None);
    // not finite beyond 1: -ln(1 - a) - 3 a has its minimum at 2/3
    let mut log = |a: f64| if a < 1.0 { (-(1.0 - a).ln() - 3.0 * a, 1.0 / (1.0 - a) - 3.0) } else { (f64::NAN, 0.0) };
    let r = line_search(&mut log, 0.0, -2.0, 4.0, f64::INFINITY, 1e-4, 1e-3, 0.0, 40).unwrap();
    assert!((r.alpha - 2.0 / 3.0).abs() < 3e-4 && r.kind == Some(StepKind::Strong), "{r:?}");
    // no lower bound
    let r = line_search(&mut |a| (-(a.powi(200)), -200.0 * a.powi(199)), 0.0, -1.0, 1.0, f64::INFINITY, 1e-4, 0.9, 0.0, 40);
    assert!(r.unwrap().unbounded);
}

#[test]
fn errors() {
    let bad = |r: Q, s| assert_eq!(r, Err(Error::BadOption(s)));
    assert_eq!(para(f64::NAN, -2.0, 1.0, 9.0, 0.9, 0.0, 9), Err(Error::NonFiniteInput));
    bad(para(0.0, 0.0, 1.0, 9.0, 0.9, 0.0, 9), "slope0");
    bad(para(0.0, -2.0, 0.0, 9.0, 0.9, 0.0, 9), "first");
    bad(para(0.0, -2.0, 1.0, 0.0, 0.9, 0.0, 9), "longest");
    bad(para(0.0, -2.0, 1.0, 9.0, 1e-4, 0.0, 9), "c2");
    bad(para(0.0, -2.0, 1.0, 9.0, 0.9, 1.0, 9), "noise");
    bad(para(0.0, -2.0, 1.0, 9.0, 0.9, 0.0, 0), "max_evaluations");
    bad(line_search(&mut |a| (a, a), 0.0, -1.0, 1.0, 1.0, 0.5, 0.9, 0.0, 9), "c1");
}
