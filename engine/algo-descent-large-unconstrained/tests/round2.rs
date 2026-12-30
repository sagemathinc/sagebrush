//! The findings of the first round of reviews, each as a test that failed before its repair.
mod common;
use common::*;
use nu_opt_large_unconstrained::*;

fn opts(m: Method) -> Options {
    Options { method: m, ..Options::default() }
}
fn go(p: &mut dyn Problem, x0: &[f64], b: Option<&Bounds>, o: &Options) -> Report {
    minimize(p, x0, b, o, Hooks::default()).unwrap()
}
fn boxed(m: Method) -> bool {
    matches!(m, Method::LbfgsB | Method::ProjectedNewton)
}
/// Only f, g and H, in any number of variables.
struct Fun<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64>(usize, F);
impl<F: Fn(&[f64], &mut [f64], &mut [f64]) -> f64> Problem for Fun<F> {
    fn dim(&self) -> usize {
        self.0
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        (self.1)(x, &mut vec![0.0; self.0], &mut vec![0.0; self.0 * self.0])
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        (self.1)(x, g, &mut vec![0.0; self.0 * self.0]);
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        let mut h = vec![0.0; self.0 * self.0];
        (self.1)(x, &mut vec![0.0; self.0], &mut h);
        Some(Hessian::Dense(h))
    }
}

/// c times Rosenbrock's function of x / d.
fn rosen(c: f64, d: f64) -> impl Problem {
    Fun(2, move |x, g, h| {
        let (u, v) = (x[0] / d, x[1] / d);
        let t = v - u * u;
        (g[0], g[1]) = (c * (-400.0 * u * t - 2.0 * (1.0 - u)) / d, c * 200.0 * t / d);
        h.copy_from_slice(&[(1200.0 * u * u - 400.0 * v + 2.0), -400.0 * u, -400.0 * u, 200.0].map(|w| c * w / d / d));
        c * (100.0 * t * t + (1.0 - u) * (1.0 - u))
    })
}
/// c ((u-1)^2 + 2 (v+1)^2 + u v), least value -11/7 c at (12/7, -10/7); with v >= -1: -5/4 c at (3/2, -1). By hand.
fn bowl(c: f64, d: f64) -> impl Problem {
    Fun(2, move |x, g, h| {
        let (u, v) = (x[0] / d, x[1] / d);
        (g[0], g[1]) = (c * (2.0 * (u - 1.0) + v) / d, c * (4.0 * (v + 1.0) + u) / d);
        h.copy_from_slice(&[2.0, 1.0, 1.0, 4.0].map(|w| c * w / d / d));
        c * ((u - 1.0) * (u - 1.0) + 2.0 * (v + 1.0) * (v + 1.0) + u * v)
    })
}

/// check 1, hostile 2 and 3: small and large units of f and x.
#[test]
fn units_of_f_and_x() {
    for (c, d) in [(1.0, 1.0), (1e-18, 1.0), (1e-30, 1.0), (1e-50, 1.0), (1.0, 1e9), (1.0, 1.5e11), (1.0, 1e40), (1.0, 1e-9), (1e14, 1.0), (1e50, 1.0)] {
        for m in ALL {
            let o = Options { gtol: 1e-8 * c / d, ..opts(m) };
            let b = Bounds { lower: vec![-10.0 * d, -d], upper: vec![10.0 * d; 2] };
            for b in [None, Some(&b)] {
                // (with bounds |Pg| is at most the width of the box, so gtol must be small against that too)
                if b.is_some() && (!boxed(m) || c > 1.0 || d < 1.0) {
                    continue;
                }
                let r = go(&mut bowl(c, d), &[-1.2 * d, d], b, &o);
                let (x, f) = if b.is_some() { ([1.5, -1.0], -1.25) } else { ([12.0 / 7.0, -10.0 / 7.0], -11.0 / 7.0) };
                assert!(r.status == Status::GradientSmall && (r.f / c - f).abs() < 1e-12, "{m:?} {c:e} {d:e} {:?} {:e}", r.status, r.f / c);
                assert!((0..2).all(|i| (r.x[i] / d - x[i]).abs() < 1e-7), "{m:?} {:?}", r.x);
            }
        }
    }
}
/// hostile 2: the number of evaluations doesn't depend on the unit of f.
#[test]
fn counts_and_units() {
    for m in ALL {
        let run = |c: f64| go(&mut rosen(c, 1.0), &[-1.2, 1.0], None, &Options { gtol: 1e-5 * c, keep_log: true, ..opts(m) });
        let a = run(1.0);
        // a power of two: the same points to the last digit
        for k in [-700, -100, 47, 50, 166, 700] {
            let t = 2f64.powi(k);
            let b = run(t);
            assert_eq!((&a.x, a.counts, a.status), (&b.x, b.counts, b.status), "{m:?} 2^{k}");
            assert!(a.f * t == b.f && a.log.iter().zip(&b.log).all(|(u, v)| u.stored == v.stored && u.kind == v.kind));
        }
        for c in [1e14, 1e15, 1e17, 1e50, 1e-20, 1e-58] {
            let b = run(c);
            assert!(b.status == Status::GradientSmall && b.counts.f < 2 * a.counts.f, "{m:?} {c:e} {:?} {}", b.status, b.counts.f);
        }
    }
}
/// hostile 2: a least-squares line with raw units of t.
#[test]
fn raw_units() {
    let y = |i: usize| 3.0 + 0.2 * (i as f64 + 1.0) + if i % 2 == 0 { 0.1 } else { -0.1 };
    for size in [1.0, 1e7] {
        for m in ALL {
            let mut p = Fun(2, move |x, g, h| {
                let mut f = 0.0;
                (g.fill(0.0), h.fill(0.0));
                for i in 0..50 {
                    let t = (i + 1) as f64 * 0.1 * size;
                    let r = x[0] + x[1] * t - y(i);
                    f += r * r;
                    (g[0], g[1]) = (g[0] + 2.0 * r, g[1] + 2.0 * r * t);
                    (h[0], h[1], h[2], h[3]) = (h[0] + 2.0, h[1] + 2.0 * t, h[2] + 2.0 * t, h[3] + 2.0 * t * t);
                }
                f
            });
            let r = go(&mut p, &[0.0, 0.0], None, &opts(m));
            // the normal equations by hand: sums of t, t^2, y, t y
            let (mut st, mut stt, mut sy, mut sty) = (0.0, 0.0, 0.0, 0.0);
            for i in 0..50 {
                let t = (i + 1) as f64 * 0.1;
                (st, stt, sy, sty) = (st + t, stt + t * t, sy + y(i), sty + t * y(i));
            }
            let b = (50.0 * sty - st * sy) / (50.0 * stt - st * st);
            let a = (sy - b * st) / 50.0;
            assert!(r.status == Status::GradientSmall && (r.x[0] - a).abs() < 1e-5 && (r.x[1] * size - b).abs() < 1e-5, "{m:?} {size:e} {r:?}");
            assert!(r.counts.f <= 120, "{m:?} {size:e} {}", r.counts.f);
        }
    }
}
/// hostile 3: no lower bound.
#[test]
fn unbounded() {
    for m in ALL {
        for (k, x0) in [[0.0, 0.0], [0.01, 2.0], [0.0, 1.0]].iter().enumerate() {
            let mut one = Fun(2, |x, g, h| {
                (g[0], g[1]) = (-1.0, 2.0 * x[1]);
                h.copy_from_slice(&[0.0, 0.0, 0.0, 2.0]);
                x[1] * x[1] - x[0]
            });
            let r = go(&mut one, x0, None, &opts(m));
            // known limits: rounding in the model of the first, slow growth of the second (SPEC.md)
            let cg = matches!(m, Method::CgPolakRibiere | Method::CgHagerZhang);
            let slow = m == Method::TrustLanczos && k > 0 || cg && k == 1;
            assert!(r.status == Status::Unbounded || slow && r.f < -1e18, "{m:?} {k} {:?} {:e}", r.status, r.f);
        }
        for a in [[-1.0, 0.0], [1.0, -2.0], [-1000.0, 0.0], [1e-30, 0.0]] {
            let mut lin = Fun(2, move |x, g, _| {
                g.copy_from_slice(&a);
                a[0] * x[0] + a[1] * x[1]
            });
            let r = go(&mut lin, &[0.0, 0.0], None, &Options { gtol: 1e-40, ..opts(m) });
            assert!(r.status == Status::Unbounded && r.counts.f < 400, "{m:?} {a:?} {:?} {}", r.status, r.counts.f);
        }
    }
}
/// hostile 1: f on a flat tail.
#[test]
fn flat_tail() {
    type F = fn(&[f64], &mut [f64], &mut [f64]) -> f64;
    let list: [(F, f64, f64); 3] = [
        (|x, g, h| { let e = (-x[0] * x[0]).exp(); g[0] = 2.0 * x[0] * e; h[0] = (2.0 - 4.0 * x[0] * x[0]) * e; 1.0 - e }, 27.2, 1.0),
        (|x, g, h| { let e = (-x[0]).exp(); g[0] = e; h[0] = -e; 1.0 / (1.0 + e) }, 740.0, 1.0),
        (|x, g, h| { let e = (-x[0]).exp(); g[0] = -e; h[0] = e; 1000.0 + e }, 705.0, 1000.0),
    ];
    for (f, x0, want) in list {
        for m in ALL {
            let mut p = Fun(1, f);
            let r = go(&mut p, &[x0], None, &opts(m));
            assert!(r.f == want && r.status == Status::GradientSmall && r.g[0] != 0.0, "{m:?} {} {:?}", r.f, r.g);
            let r = go(&mut p, &[x0], None, &Options { gtol: 0.0, ..opts(m) });
            assert!(r.f.is_finite() && r.f <= want, "{m:?} {r:?}");
        }
    }
}
/// check 1 again: whatever the unit of x, a start that is given back isn't called `NoProgress`.
#[test]
fn no_false_end() {
    for m in ALL {
        for hide in [false, true] {
            for k in (-100..=100).filter(|k| *k >= -8 || k % 4 == 0) {
                let d = 10f64.powi(k);
                struct Hide<P>(P, bool);
                impl<P: Problem> Problem for Hide<P> {
                    fn dim(&self) -> usize {
                        self.0.dim()
                    }
                    fn value(&mut self, x: &[f64]) -> f64 {
                        self.0.value(x)
                    }
                    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
                        self.0.gradient(x, g)
                    }
                    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
                        if self.1 { None } else { self.0.hessian(x) }
                    }
                }
                if hide && matches!(m, Method::TrustExact | Method::TrustDogleg) {
                    continue;
                }
                let o = Options { gtol: 1e-6 / d, max_iterations: 300, ..opts(m) };
                let r = go(&mut Hide(rosen(1.0, d), hide), &[-1.2 * d, d], None, &o);
                // (at the minimum, up to rounding, it is the right word)
                assert!(r.status != Status::NoProgress || r.f < 1e-9, "{m:?} {hide} 1e{k} {r:?}");
                assert!(!(0..=60).contains(&k) || r.status == Status::GradientSmall && r.f < 1e-9, "{m:?} {hide} 1e{k} {r:?}");
            }
        }
    }
}
/// hostile 4.
#[test]
fn sizes() {
    let mut op = |v: &[f64], o: &mut [f64]| { o.copy_from_slice(v); true };
    // (more than one array can hold; there is no other limit)
    assert_eq!(smallest_curvature(&mut op, usize::MAX, 5, 1e-7, None), Err(Error::TooLarge));
}
/// hostile 5.
#[test]
fn right_gradients_of_steep_functions() {
    for s in [1.0, 1e6, 1e7, 1e9, 1e12] {
        for bad in [1.0, 1.1, 0.99] {
            let mut p = Fun(1, move |x, g, _| { let e = (-s * x[0]).exp(); g[0] = -bad * 3.0 * s * e / (1.0 + e); 3.0 * e.ln_1p() });
            let c = check_gradient(&mut p, &[2.0 / s], None, 9).unwrap();
            assert_eq!(c.ok, bad == 1.0, "{s:e} {bad} {c:?}");
        }
    }
}
/// hostile 6, and a certificate that claimed too much: g is lost against B, and the answer 0 has the error |g| there.
#[test]
fn entries_far_apart() {
    let b = [2.736606523958373e-46, 0.0, 0.0, 3.7260641089480543e124];
    let g = [-2.9874706874673116e-47, 5.64762409962585e-112];
    // check/reference.py
    let least = -1.2756741431815556436e-48;
    for gap_rtol in [0.0, 0.01] {
        let s = cubic_exact(&b, &g, 1.4039184816810917e-45, &SubOptions { gap_rtol, ..SubOptions::default() }).unwrap();
        let c = s.certificate.unwrap();
        assert!(s.p == [0.0, 0.0] && s.value == 0.0 && c.residual == g[0].abs());
        // R = sqrt(|g| / sigma), gap |g| R
        assert!(c.gap >= -least && (c.gap / 4.3579729825910016e-48 - 1.0).abs() < 1e-12, "{c:?}");
    }
    // definite B, the cubic term below rounding: p = -g / B
    let s = cubic_exact(&[1.0], &[1e-300], 1.0, &SubOptions::default()).unwrap();
    assert_eq!((s.p[0], s.certificate.unwrap().gap), (-1e-300, 0.0));
    // sigma |p|^2 = 1e-10 |g| at p = -g / B: not below rounding, so that p isn't given as exact; the least value is -g^2 / 2B
    let s = cubic_exact(&[1e150, 0.0, 0.0, 1e10], &[0.0, 1e-140], 1e150, &SubOptions::default()).unwrap();
    let c = s.certificate.unwrap();
    assert!(c.residual >= 1e-140 && s.value - c.gap <= -0.49e-290, "{s:?}");
    // the ball: |g| D
    let c = trs_exact(&[1e300, 0.0, 0.0, -1.0], &[1e-300, 0.0], 0.5, &SubOptions::default()).unwrap().certificate.unwrap();
    assert!(c.gap >= 1e-300 * 0.5 && c.residual >= 1e-300);
}
/// hostile 2: the test for a pair doesn't depend on the units of f, x or single variables.
#[test]
fn pairs_and_units() {
    let pair = |s: [f64; 2], y: [f64; 2]| {
        let warm = Some(WarmStart { pairs: vec![(s.to_vec(), y.to_vec())], ..WarmStart::default() });
        minimize(&mut rosen(1.0, 1.0), &[-1.2, 1.0], None, &Options { warm, max_iterations: 0, ..opts(Method::Lbfgs) }, Hooks::default()).map(|r| r.warm.pairs.len())
    };
    for (s, y) in [([1.0, 0.0], [1e20, 0.0]), ([1e-100, 0.0], [1e-100, 0.0]), ([1e200, 1.0], [1e100, 1.0]), ([1.0, 1e-9], [1.0, 1e9])] {
        assert_eq!(pair(s, y), Ok(1), "{s:?} {y:?}");
    }
    // s'y = 0 up to rounding
    for (s, y) in [([1.0, 1.0], [1.0, -1.0]), ([0.1, 0.3], [0.3, -0.1]), ([1.0, 1.0], [1.0, -1.0 + 1.2e-16])] {
        assert_eq!(pair(s, y), Err(Error::BadWarmStart), "{s:?} {y:?}");
    }
    // every step of a convex quadratic gives a pair
    for m in [Method::Bfgs, Method::Lbfgs, Method::LbfgsB] {
        for c in [1e-30, 1.0, 1e16, 1e50] {
            let r = go(&mut bowl(c, 1.0), &[-1.2, 1.0], None, &Options { gtol: 1e-8 * c, keep_log: true, ..opts(m) });
            assert!(r.log.len() > 2 && r.log.iter().all(|s| s.stored && s.sy > 0.0), "{m:?} {c:e}");
        }
    }
    // f linear but for 1e-18 x^2 / 2: y = 1e-18 is rounding of g = 1
    let mut p = Fun(1, |x, g, _| {
        g[0] = -1.0 + 1e-18 * x[0];
        -x[0]
    });
    let r = go(&mut p, &[0.0], None, &Options { max_iterations: 1, max_step: 1000.0, keep_log: true, ..opts(Method::Lbfgs) });
    assert!(!r.log[0].stored && r.x[0] == 1000.0);
}
/// The first trial has the length max(1, |x| / 100), the next one without a model that of the last step.
#[test]
fn trial_lengths() {
    for m in [Method::Bfgs, Method::Lbfgs, Method::LbfgsB, Method::CgHagerZhang, Method::CgPolakRibiere] {
        for (x0, want) in [(0.0, 1.0), (500.0, 5.0)] {
            for c in [1e-30, 1.0, 1e30] {
                let seen = std::cell::RefCell::new(Vec::new());
                let mut p = Fun(1, |x, g, _| {
                    seen.borrow_mut().push(x[0]);
                    g[0] = -c;
                    -c * x[0]
                });
                // with this decrease and slope the search goes on to 1 + 4, ... until the evaluations are used up
                go(&mut p, &[x0], None, &Options { gtol: 0.0, max_evaluations: 3, second_check: SecondCheck::Never, ..opts(m) });
                let seen = seen.borrow();
                let first = seen.iter().find(|x| **x != x0).unwrap() - x0;
                assert!((first - want).abs() < 1e-12, "{m:?} {c:e} {seen:?}");
            }
        }
    }
}
/// check 2: the second case of the label `Projected`. x^2 + 10^6 from 10^-6: f can't tell the step to 0 from rounding.
#[test]
fn projected_label() {
    let mut p = Fun(1, |x, g, h| {
        (g[0], h[0]) = (2.0 * x[0], 2.0);
        x[0] * x[0] + 1e6
    });
    let r = go(&mut p, &[1e-6], None, &Options { gtol: 1e-9, keep_log: true, ..opts(Method::ProjectedNewton) });
    assert_eq!((r.status, r.x[0], r.log.len()), (Status::GradientSmall, 0.0, 1));
    assert!(r.log[0].kind == StepKind::Projected && r.log[0].f_new == r.log[0].f_old);
}
/// No evidence, no `NoProgress`: products that aren't finite, steps shorter than the last digit of x.
#[test]
fn failures_without_evidence() {
    struct Nan;
    impl Problem for Nan {
        fn dim(&self) -> usize {
            1
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            x[0] * x[0]
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            g[0] = 2.0 * x[0];
        }
        fn hess_vec(&mut self, _: &[f64], _: &[f64], o: &mut [f64]) -> bool {
            o[0] = f64::NAN;
            true
        }
    }
    for m in [Method::TrustSteihaug, Method::TrustLanczos, Method::Cubic] {
        let r = go(&mut Nan, &[1.0], None, &opts(m));
        assert!(r.status == Status::LineSearchFailed && r.gradient_check.unwrap().ok, "{m:?}");
    }
    for m in [Method::Bfgs, Method::LbfgsB, Method::ProjectedNewton] {
        let r = go(&mut Nan, &[1.0], None, &Options { max_step: 1e-20, ..opts(m) });
        assert!(r.status == Status::LineSearchFailed && r.x == [1.0], "{m:?} {:?}", r.status);
    }
    // at a minimum up to rounding all of them say `NoProgress`: cosh(x - 1) + 1, gtol = 0
    for m in ALL {
        let mut p = Fun(1, |x, g, h| {
            let t = x[0] - 1.0 / 3.0;
            (g[0], h[0]) = (t.sinh() + 1e-18, t.cosh());
            t.cosh() + 1.0
        });
        let r = go(&mut p, &[2.0], None, &Options { gtol: 0.0, ..opts(m) });
        assert!(r.status == Status::NoProgress && (r.x[0] - 1.0 / 3.0).abs() < 1e-7, "{m:?} {:?} {:?}", r.status, r.x);
    }
}
/// hostile 5: f is undefined at the first differences; a step within the domain is found.
#[test]
fn gradient_check_near_a_border() {
    for (bad, ok) in [(1.0, true), (1.01, false)] {
        let mut p = Fun(1, move |x, g, _| {
            g[0] = bad / x[0];
            if x[0] > 0.0 { x[0].ln() } else { f64::NAN }
        });
        let c = check_gradient(&mut p, &[1e-8], None, 1).unwrap();
        assert_eq!((c.ok, c.checked, c.worst, c.given), (ok, 1, 0, bad / 1e-8), "{c:?}");
        assert!((c.difference / 1e8 - 1.0).abs() < 1e-3, "{c:?}");
    }
    // two wrong components: the one with the larger ratio of error to tolerance is named
    let mut p = Fun(3, |x, g, _| {
        (g[0], g[1], g[2]) = (2.0 * x[0], 2.2 * x[1], 3.0 * x[2]);
        x[0] * x[0] + x[1] * x[1] + x[2] * x[2]
    });
    let c = check_gradient(&mut p, &[1.0, 1.0, 1.0], None, 3).unwrap();
    assert_eq!((c.ok, c.checked, c.worst, c.given), (false, 3, 2, 3.0));
    assert!((c.difference - 2.0).abs() < 1e-8);
}
/// The Newton step of `ProjectedNewton` belongs to the free variables alone: x^2 + y^2 + 1.9 x y + 2 x - 2 y with x >= 0 from 0.
/// By hand: x stays at its bound (slope 2, then 3.9), y = 1 after one step, f = -1.
#[test]
fn newton_step_on_free_variables() {
    let mut p = Fun(2, |x, g, h| {
        (g[0], g[1]) = (2.0 * x[0] + 1.9 * x[1] + 2.0, 2.0 * x[1] + 1.9 * x[0] - 2.0);
        h.copy_from_slice(&[2.0, 1.9, 1.9, 2.0]);
        x[0] * x[0] + x[1] * x[1] + 1.9 * x[0] * x[1] + 2.0 * x[0] - 2.0 * x[1]
    });
    let b = Bounds { lower: vec![0.0, -9.0], upper: vec![9.0, 9.0] };
    let r = go(&mut p, &[0.0, 0.0], Some(&b), &Options { gtol: 1e-12, ..opts(Method::ProjectedNewton) });
    assert_eq!((r.status, r.iterations, r.counts.hv, r.x, r.f, r.g, r.active), (Status::GradientSmall, 1, 1, vec![0.0, 1.0], -1.0, vec![3.9, 0.0], vec![-1, 0]));
}
/// A trust-region step whose predicted decrease (1e-12) is lost in f = 10^6 is accepted by its gradient.
#[test]
fn small_predictions() {
    for m in [Method::TrustExact, Method::TrustSteihaug, Method::TrustLanczos, Method::TrustDogleg] {
        let mut p = Fun(1, |x, g, h| {
            (g[0], h[0]) = (2.0 * x[0], 2.0);
            x[0] * x[0] + 1e6
        });
        let r = go(&mut p, &[1e-6], None, &Options { gtol: 1e-9, ..opts(m) });
        assert_eq!((r.status, r.x[0], r.iterations), (Status::GradientSmall, 0.0, 1), "{m:?}");
    }
}
/// Numbers that leave the range of doubles in the unit of the run (2^800 here) are asked for again at the end.
#[test]
fn lost_in_the_unit() {
    let mut p = Fun(2, |x, g, h| {
        (g[0], g[1]) = (2e250 * x[0], 1e-90);
        h[0] = 2e250;
        1e250 * x[0] * x[0] + 1e-90 * x[1] + 1e-100
    });
    let o = |gtol| Options { gtol, ..opts(Method::TrustExact) };
    let r = go(&mut p, &[1.0, 0.0], None, &o(1e-5));
    assert_eq!((r.status, r.x[0], r.f, r.g.clone(), r.pg_norm), (Status::GradientSmall, 0.0, 1e-100 + 1e-90 * r.x[1], vec![0.0, 1e-90], 1e-90));
    assert_eq!((r.counts.check_f, r.counts.check_g), (1, 1));
    // the lost component is above gtol: no certificate
    let r = go(&mut p, &[1.0, 0.0], None, &o(1e-95));
    assert_eq!((r.status, r.pg_norm), (Status::NoProgress, 1e-90));
    // the other way round: |g| = 2e-260 under f = 1e80, where 2^800 f would be infinite
    let mut p = Fun(1, |x, g, h| {
        (g[0], h[0]) = (2e-260 * (x[0] - 1.0), 2e-260);
        1e80 + 1e-260 * (x[0] - 1.0) * (x[0] - 1.0)
    });
    let r = go(&mut p, &[0.0], None, &Options { gtol: 1e-270, keep_log: true, ..opts(Method::Lbfgs) });
    assert_eq!((r.status, r.x[0], r.f, r.log[0].f_old), (Status::GradientSmall, 1.0, 1e80, 1e80));
}
/// The first trial after a step that gave no pair: as long as that step, but at most |x| / 100 (or 1).
#[test]
fn second_trial_lengths() {
    for (wall, m) in [(false, Method::Lbfgs), (true, Method::Lbfgs), (false, Method::LbfgsB), (true, Method::LbfgsB)] {
        let seen = std::cell::RefCell::new(Vec::new());
        let mut p = Fun(1, |x, g, _| {
            seen.borrow_mut().push(x[0]);
            g[0] = -1.0;
            if wall && x[0] >= 0.3 { f64::NAN } else { -x[0] }
        });
        let mut first = None;
        let mut cb = |i: &Iterate| {
            if first.is_none() {
                first = Some((i.x[0], seen.borrow().len()));
            }
            i.iteration < 2
        };
        let o = Options { second_check: SecondCheck::Never, ..opts(m) };
        minimize(&mut p, &[0.0], None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        let (x1, k) = first.unwrap();
        let want = if wall { x1 + x1 } else { x1 + 0.01 * x1 };
        let got = seen.borrow()[k];
        assert!(if wall { x1 < 0.3 } else { x1 > 1e20 } && (got / want - 1.0).abs() < 1e-14, "{m:?} {x1:e} {got:e}");
    }
}
/// What counts as evidence for `NoProgress`.
#[test]
fn evidence() {
    // a trial that rounds to x, with f(x) = 0
    let mut p = Fun(1, |x, g, _| {
        g[0] = 2.0 * x[0];
        x[0] * x[0] - 1.0
    });
    let r = go(&mut p, &[1.0], None, &Options { max_step: 1e-20, ..opts(Method::Bfgs) });
    assert_eq!((r.status, r.x[0]), (Status::LineSearchFailed, 1.0));
    // a change of 1e-7 |f| isn't noise (100 times 1e-13 is), nor one of 2e-11; one of 5e-12 is
    for (jump, status) in [(1e-7, Status::LineSearchFailed), (2e-11, Status::LineSearchFailed), (5e-12, Status::NoProgress)] {
        for m in ALL {
            let mut p = Fun(1, |x, g, h| {
                (g[0], h[0]) = (-1.0, 1.0);
                if x[0] == 1.0 { 1.0 } else { 1.0 + jump }
            });
            let r = go(&mut p, &[1.0], None, &Options { check_components: 0, second_check: SecondCheck::Never, ..opts(m) });
            assert_eq!((r.status, r.x[0]), (status, 1.0), "{m:?} {jump:e}");
        }
    }
    // the Newton step from the minimiser rounds to nothing; the probe shows that f is flat there
    let mut p = Fun(1, |x, g, h| {
        let t = x[0] - 1.0 / 3.0;
        (g[0], h[0]) = (t.sinh() + 1e-18, t.cosh());
        t.cosh() + 1.0
    });
    let r = go(&mut p, &[1.0 / 3.0], None, &Options { gtol: 0.0, ..opts(Method::TrustExact) });
    assert_eq!((r.status, r.counts.f), (Status::NoProgress, 2));
}
