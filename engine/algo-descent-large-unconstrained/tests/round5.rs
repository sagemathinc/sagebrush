//! Tests for the findings of the fourth reviews. All fixed numbers are worked out by hand; the comments say how.
use nu_opt_large_unconstrained::*;

const ALL: [Method; 12] = [
    Method::TrustExact,
    Method::TrustSteihaug,
    Method::TrustLanczos,
    Method::TrustDogleg,
    Method::Cubic,
    Method::Bfgs,
    Method::Lbfgs,
    Method::NewtonCg,
    Method::CgHagerZhang,
    Method::CgPolakRibiere,
    Method::LbfgsB,
    Method::ProjectedNewton,
];

/// f, g and H, dense; `far`: was it ever called at a point that isn't finite?
struct Fun<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64> {
    n: usize,
    f: F,
    matrix: bool,
    far: bool,
}
fn fun<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64>(n: usize, f: F) -> Fun<F> {
    Fun { n, f, matrix: true, far: false }
}
impl<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64> Fun<F> {
    fn all(&mut self, x: &[f64]) -> (f64, Vec<f64>, Vec<f64>) {
        self.far |= x.iter().any(|v| !v.is_finite());
        let (mut g, mut h) = (vec![0.0; self.n], vec![0.0; self.n * self.n]);
        ((self.f)(x, &mut g, &mut h), g, h)
    }
}
impl<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64> Problem for Fun<F> {
    fn dim(&self) -> usize {
        self.n
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        self.all(x).0
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        g.copy_from_slice(&self.all(x).1);
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        self.matrix.then(|| Hessian::Dense(self.all(x).2))
    }
}
fn go(p: &mut dyn Problem, x0: &[f64], o: &Options) -> Report {
    minimize(p, x0, None, o, Hooks::default()).unwrap()
}
fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs(), "{a:e} is not {b:e}");
}

/// check H1: f(x) = (x - 1)^4 + x has f(1) = f(0) = 1, and the first trial can be 1.
/// By hand: 4 (x - 1)^3 = -1, so x = 1 - 4^(-1/3), f = x + 4^(-4/3), f'' = 12 * 4^(-2/3) = 4.76.
#[test]
fn equal_values_with_a_valley_between() {
    let best = 1.0 - 0.25f64.cbrt();
    let low = best + 0.25f64.cbrt() / 4.0;
    for m in ALL {
        for c2 in [None, Some(0.1)] {
            for c in [0.0, 1.0] {
                let mut p = fun(1, |x, g, h| {
                    g[0] = 4.0 * (x[0] - 1.0).powi(3) + 1.0;
                    h[0] = 12.0 * (x[0] - 1.0).powi(2);
                    (x[0] - 1.0).powi(4) + x[0] + c
                });
                let r = go(&mut p, &[0.0], &Options { method: m, c2, ..Options::default() });
                assert!(r.status == Status::GradientSmall && r.counts.f <= 20, "{m:?} {c2:?} {c} {r:?}");
                assert!((r.x[0] - best).abs() < 1e-5 / 4.7 && (r.f - low - c).abs() < 1e-10, "{m:?} {r:?}");
            }
        }
    }
    for noise in [0.0, 1e-13] {
        let mut phi = |a: f64| ((a - 1.0f64).powi(4) + a, 4.0 * (a - 1.0f64).powi(3) + 1.0);
        let r = line_search(&mut phi, 1.0, -3.0, 1.0, f64::INFINITY, 1e-7, 1e-6, noise, 40).unwrap();
        assert_eq!(r.kind, Some(StepKind::Strong));
        assert!((r.alpha - best).abs() < 1e-6 && (r.f - low).abs() < 1e-10 && r.evaluations <= 12, "{r:?}");
    }
}

/// When the slopes may stand in for equal values, and when equal values count. phi = 1 everywhere, slope s (a - 1).
/// From the first trial 1/2 the slopes promise a change of 1/2 * 1/2 * 1.5 s = 0.375 s. If that is believed the next trial is
/// 1/2 + 1.1/2 = 1.05 with the slope 0.05 s; else a bracket is closed around a function that doesn't fall.
#[test]
fn slopes_at_rounding_level() {
    let run = |s: f64, noise: f64, first: f64| {
        line_search(&mut |a| (1.0, s * (a - 1.0)), 1.0, -s, first, 9.0, 1e-4, 0.1, noise, 20).unwrap()
    };
    // the limit is 100 noise = 1e-10
    let r = run(2.6e-10, 1e-12, 0.5);
    assert_eq!((r.alpha, r.kind, r.evaluations), (1.05, Some(StepKind::Approximate), 2));
    assert_eq!(run(2.7e-10, 1e-12, 0.5).kind, None);
    // without noise it is 100 * 2^-52 = 2.2e-14; 1 - 1e-4 * 1.05 s rounds to 1, so the step counts as `Strong`
    let r = run(5.9e-14, 0.0, 0.5);
    assert_eq!((r.alpha, r.kind, r.evaluations), (1.05, Some(StepKind::Strong), 2));
    assert!(run(6e-14, 0.0, 0.5).alpha < 0.5);
    // check R2, `Approximate`: the decrease asked for, 1e-4 * 0.95 s, must be within the noise too
    let r = run(1.05e-8, 1e-12, 0.95);
    assert_eq!((r.alpha, r.kind, r.evaluations), (0.95, Some(StepKind::Approximate), 1));
    assert_ne!(run(1.06e-8, 1e-12, 0.95).kind, Some(StepKind::Approximate));
    // the review's e^(-20 x) + (1 - e^-20) x: f(0) = f(1) = 1. By hand: x = ln(20 / (1 - e^-20)) / 20
    let k = 1.0 - (-20f64).exp();
    for m in [Method::CgHagerZhang, Method::CgPolakRibiere] {
        let mut p = fun(1, |x, g, _| {
            g[0] = k - 20.0 * (-20.0 * x[0]).exp();
            (-20.0 * x[0]).exp() + k * x[0]
        });
        let r = go(&mut p, &[0.0], &Options { method: m, keep_log: true, ..Options::default() });
        assert!(r.status == Status::GradientSmall && r.log.iter().all(|s| s.f_new < s.f_old), "{r:?}");
        near(r.x[0], (20.0 / k).ln() / 20.0, 1e-5);
    }
}

/// A step in a bracket whose decrease is within the noise is no `Decrease`. phi is 2 from 0.1 on and 1 - 1e-14 before, with
/// the slope -1e-10 everywhere: the decrease asked for at 0.1 is 1e-15.
#[test]
fn decrease_within_the_noise() {
    let run = |noise: f64| {
        let mut phi = |a: f64| (if a < 0.1 { 1.0 - 1e-14 } else { 2.0 }, -1e-10);
        line_search(&mut phi, 1.0, -1e-10, 1.0, 9.0, 1e-4, 0.5, noise, 40).unwrap()
    };
    assert_eq!(run(1.1e-14).kind, None);
    let r = run(0.9e-14);
    assert_eq!((r.kind, r.f), (Some(StepKind::Decrease), 1.0 - 1e-14));
    // without a bracket the step counts: nothing says that f doesn't go on falling
    let r = line_search(&mut |a| (1.0 - 1e-14 * a, -1e-14), 1.0, -1e-14, 1.0, 9.0, 1e-4, 0.5, 1e-13, 1).unwrap();
    assert_eq!((r.alpha, r.kind), (1.0, Some(StepKind::Decrease)));
}

/// The review's problem: x'Ax/2 - b'x + c with the gradient Ax + b.
fn wrong_sign(c: f64) -> Fun<impl Fn(&[f64], &mut [f64], &mut [f64]) -> f64> {
    let (a, b) = ([4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0], [1.0, 2.0, 3.0]);
    fun(3, move |x, g, h| {
        h.copy_from_slice(&a);
        let ax: Vec<f64> = (0..3).map(|i| (0..3).map(|j| a[3 * i + j] * x[j]).sum()).collect();
        (0..3).for_each(|i| g[i] = ax[i] + b[i]);
        (0..3).map(|i| x[i] * (0.5 * ax[i] - b[i])).sum::<f64>() + c
    })
}

/// hostile 1 and 2: a wrong gradient is reported by every method, whatever constant f has, and soon.
#[test]
fn wrong_gradients_are_reported() {
    for m in ALL {
        for c in [0.0, 1.0, 100.0] {
            for start in [0.0, 1.0] {
                let r = go(&mut wrong_sign(c), &[start; 3], &Options { method: m, ..Options::default() });
                let k = r.gradient_check.clone().unwrap();
                assert!(r.status == Status::LineSearchFailed && !k.ok, "{m:?} {c} {start} {r:?}");
                // the radius goes down to 0 only where nothing says what is short: x = 0 and f = 0
                let most = if c == 0.0 && start == 0.0 { 1001 } else { 400 };
                assert!(r.counts.f <= most, "{m:?} {c} {start} {:?}", r.counts);
                if start == 0.0 {
                    // at 0: given b, the difference is -b
                    assert!(r.x.iter().all(|v| v.abs() < 1e-6) && k.worst == 2 && k.checked == 3, "{m:?} {c} {r:?}");
                    near(k.given, 3.0, 1e-6);
                    near(k.difference, -3.0, 1e-6);
                }
                // what the run hands on can be used
                let warm = Some(r.warm);
                go(&mut wrong_sign(c), &[start; 3], &Options { method: m, warm, max_iterations: 1, ..Options::default() });
            }
        }
    }
    for m in &ALL[..4] {
        for radius in [3.0, 1e-300, 5e-324] {
            let r = go(&mut wrong_sign(0.0), &[0.0; 3], &Options { method: *m, initial_radius: Some(radius), ..Options::default() });
            assert!(r.status == Status::LineSearchFailed && r.gradient_check.unwrap().worst == 2, "{m:?} {radius}");
        }
        // a right gradient at a kink, and f that is finite only at the start
        for kink in [true, false] {
            let mut p = fun(1, |x, g, h| {
                (g[0], h[0]) = (1.0, 1.0);
                if kink || x[0] == 0.0 { x[0].abs() } else { f64::NAN }
            });
            let r = go(&mut p, &[0.0], &Options { method: *m, ..Options::default() });
            assert!(r.status == Status::LineSearchFailed && r.x == [0.0] && r.warm.radius.is_none_or(|v| v > 0.0), "{m:?} {kink} {r:?}");
        }
    }
}

/// Steps judged by the gradient alone: it must fall by a tenth. f = 1e16 + x^4: every predicted decrease is lost in rounding. By hand:
/// Newton's step gives 2x/3, so |g| falls to 8/27 each time, and 4 (2/3)^(3k) <= 1e-5 first for k = 11. For x^4 the decrease can be judged.
#[test]
fn steps_judged_by_the_gradient() {
    for m in ALL[..5].iter().filter(|m| **m != Method::Cubic) {
        let mut p = fun(1, |x, g, h| {
            (g[0], h[0]) = (4.0 * x[0].powi(3), 12.0 * x[0] * x[0]);
            1e16 + x[0].powi(4)
        });
        let r = go(&mut p, &[1.0], &Options { method: *m, ..Options::default() });
        assert_eq!((r.status, r.iterations), (Status::GradientSmall, 11), "{m:?}");
        near(r.x[0], (2f64 / 3.0).powi(11), 1e-12);
        // a gradient that falls by 5 % only, 1 -> 0.95 with H = 20: not enough
        let mut p = fun(1, |x, g, h| {
            (g[0], h[0]) = (1.0 + x[0], 20.0);
            1e17
        });
        let r = go(&mut p, &[0.0], &Options { method: *m, ..Options::default() });
        assert!(r.iterations == 0 && r.x == [0.0], "{m:?} {r:?}");
    }
}

/// The same rule at 0.9 in both places: f = 1e17 and g = 1 + x, with a too large H, so that each step takes g to 0.85 g. 0.85^k <= 1e-5
/// first for k = 71. With 0.95 instead `ProjectedNewton` turns to the step -g of length 1, which ends at g = 0.
#[test]
fn a_fall_by_a_tenth() {
    let run = |m, keep: f64| {
        let mut p = fun(1, |x, g, h| {
            (g[0], h[0]) = (1.0 + x[0], 1.0 / (1.0 - keep));
            1e17
        });
        go(&mut p, &[0.0], &Options { method: m, ..Options::default() })
    };
    for m in [Method::TrustExact, Method::TrustSteihaug, Method::TrustLanczos, Method::TrustDogleg, Method::ProjectedNewton] {
        let r = run(m, 0.85);
        assert_eq!((r.status, r.iterations), (Status::GradientSmall, 71), "{m:?}");
    }
    let r = run(Method::ProjectedNewton, 0.95);
    assert_eq!((r.status, r.iterations, r.x[0]), (Status::GradientSmall, 1, -1.0));
}

/// The same fault in `ProjectedNewton`: f = 1e10 + x^2 from 1/2 without a usable product H v. The first trial has the length 1: f(-1/2) = f(1/2),
/// and |g| is the same. The promise, 1, is far above the noise 1e-3, so half the step is tried: it is the minimum.
#[test]
fn equal_values_in_projected_newton() {
    struct P;
    impl Problem for P {
        fn dim(&self) -> usize {
            1
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            1e10 + x[0] * x[0]
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            g[0] = 2.0 * x[0];
        }
        fn hess_vec(&mut self, _: &[f64], _: &[f64], o: &mut [f64]) -> bool {
            o[0] = f64::NAN;
            true
        }
    }
    let r = go(&mut P, &[0.5], &Options { method: Method::ProjectedNewton, ..Options::default() });
    assert_eq!((r.status, r.x[0], r.counts.f), (Status::GradientSmall, 0.0, 3));
}

/// hostile, remark: f and g are never asked for at a point that isn't finite, not by the differences for H v and the gradient check either.
#[test]
fn only_finite_points() {
    let x0 = [1.79e308];
    for m in ALL.iter().filter(|m| !matches!(m, Method::TrustExact | Method::TrustDogleg)) {
        for slope in [-1e-300, 1e-300] {
            let mut p = fun(1, |x, g, _| {
                g[0] = slope;
                slope * x[0]
            });
            p.matrix = false;
            let o = Options { method: *m, gtol: 0.0, check_gradient: true, second_check: SecondCheck::Always, max_evaluations: 50, x_limit: 1e300, ..Options::default() };
            go(&mut p, &x0, &o);
            assert!(!p.far, "{m:?} {slope}");
            check_gradient(&mut p, &x0, None, 9).unwrap();
            assert!(!p.far);
        }
    }
}

/// `Report::warm` can be passed on: what a later run would refuse (a sum of numbers lost in the caller's unit) isn't in it.
#[test]
fn warm_starts_in_tiny_units() {
    for m in ALL {
        let mut p = fun(2, |x, g, h| {
            let c = 1e-320;
            (g[0], g[1]) = (c * 4.0 * x[0].powi(3), c * 2.0 * (x[1] - 1.0));
            (h[0], h[3]) = (c * 12.0 * x[0] * x[0], 2.0 * c);
            c * (x[0].powi(4) + (x[1] - 1.0) * (x[1] - 1.0))
        });
        // (1, 3 steps: there the inverse BFGS matrix, about 1e320, would be infinite)
        for max_iterations in [1, 3, 60] {
            let o = Options { method: m, gtol: 0.0, max_iterations, ..Options::default() };
            let r = go(&mut p, &[2.0, 3.0], &o);
            go(&mut p, &[2.0, 3.0], &Options { warm: Some(r.warm), ..o });
        }
    }
    // sigma is halved after a good step: from twice the smallest double it goes to 0 in two
    let mut p = fun(1, |x, g, h| {
        (g[0], h[0]) = (1e-300 * x[0].powi(3), 3e-300 * x[0] * x[0]);
        1e-300 * x[0].powi(4) / 4.0
    });
    let warm = Some(WarmStart { sigma: Some(1e-323), ..WarmStart::default() });
    let o = Options { method: Method::Cubic, gtol: 0.0, max_iterations: 3, warm, ..Options::default() };
    let r = go(&mut p, &[2.0], &o);
    assert_eq!((r.iterations, r.warm.sigma), (3, None));
    // a pair whose y = 2.9e308 isn't a double: from 0.55 to -0.45 the slope goes from 1.48e308 to -1.46e308
    for m in [Method::Lbfgs, Method::LbfgsB] {
        let mut p = fun(1, |x, g, _| {
            let w = (0.01 + x[0] * x[0]).sqrt();
            g[0] = 1.5e308 * (x[0] / w);
            1.5e308 * w
        });
        let o = Options { method: m, max_iterations: 1, c2: Some(0.999), keep_log: true, ..Options::default() };
        let r = go(&mut p, &[0.55], &o);
        assert!(r.log[0].stored && r.warm.pairs.is_empty(), "{r:?}");
        near(r.x[0], -0.45, 1e-12);
    }
}
