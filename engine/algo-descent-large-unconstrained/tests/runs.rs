//! Whole runs: published minima, paths known in advance, statuses, options, counts.
mod common;
use common::*;
use nu_opt_large_unconstrained::*;
use std::cell::{Cell, RefCell};

fn opts(m: Method) -> Options {
    Options { method: m, ..Options::default() }
}
fn go(p: &mut dyn Problem, x0: &[f64], b: Option<&Bounds>, o: &Options) -> Report {
    minimize(p, x0, b, o, Hooks::default()).unwrap()
}
fn boxed(m: Method) -> bool {
    matches!(m, Method::LbfgsB | Method::ProjectedNewton)
}

/// Counts calls and keeps the points; may hide second derivatives.
struct Spy<'a> {
    p: &'a mut dyn Problem,
    seen: Vec<Vec<f64>>,
    n: [usize; 4],
    hide: bool,
}
impl<'a> Spy<'a> {
    fn new(p: &'a mut dyn Problem) -> Self {
        Spy { p, seen: Vec::new(), n: [0; 4], hide: false }
    }
}
impl Problem for Spy<'_> {
    fn dim(&self) -> usize {
        self.p.dim()
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        self.n[0] += 1;
        self.seen.push(x.to_vec());
        self.p.value(x)
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.n[1] += 1;
        self.seen.push(x.to_vec());
        self.p.gradient(x, g)
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        let h = if self.hide { None } else { self.p.hessian(x) };
        self.n[3] += usize::from(h.is_some());
        h
    }
    fn hess_vec(&mut self, x: &[f64], v: &[f64], out: &mut [f64]) -> bool {
        self.seen.push(x.to_vec());
        let ok = !self.hide && self.p.hess_vec(x, v, out);
        self.n[2] += usize::from(ok);
        ok
    }
}

#[test]
fn published_minima() {
    // More, Garbow, Hillstrom; the other minima of Freudenstein-Roth and of the badly started chains are known too
    for mut p in unconstrained() {
        for m in ALL {
            let (x0, fstar) = (p.x0.clone(), p.fstar);
            let mut spy = Spy::new(&mut p);
            let r = go(&mut spy, &x0, None, &opts(m));
            let n = spy.n;
            let name = p.name;
            if name == "Brown badly scaled" && m == Method::CgPolakRibiere {
                continue;
            }
            assert_eq!(r.status, Status::GradientSmall, "{name} {m:?}");
            assert!(r.pg_norm <= 1e-5 && r.g.iter().fold(0.0f64, |a, v| a.max(v.abs())) == r.pg_norm);
            let mut g = vec![0.0; p.n];
            assert!(p.value_gradient(&r.x, &mut g) == r.f && g == r.g);
            let c = r.counts;
            assert_eq!([c.f + c.check_f, c.g + c.check_g, c.h], [n[0], n[1], n[3]], "{name} {m:?}");
            assert!(r.active.iter().all(|a| *a == 0) && !r.start_projected && r.log.is_empty());
            if let (true, Some(fstar)) = (p.n < 100, fstar) {
                let low = (r.f - fstar).abs() <= 3e-6 * fstar.abs().max(1.0);
                assert!(low || name == "Freudenstein-Roth" && (r.f - 48.98425367924).abs() < 1e-8, "{name} {m:?} {}", r.f);
            }
        }
    }
}

#[test]
fn published_bound_problems() {
    // Hock and Schittkowski's x* and f*; HS2 has a second minimum where x_1 < 0
    let r3 = 3f64.sqrt() / 2.0;
    let pi = std::f64::consts::PI;
    for (k, f, x, active) in [
        (1, 0.0, vec![1.0, 1.0], vec![0, 0]),
        (2, 4.9412293179891855, vec![-1.2210262421071017, 1.5], vec![0, -1]),
        (3, 0.0, vec![0.0, 0.0], vec![0, -1]),
        (4, 8.0 / 3.0, vec![1.0, 0.0], vec![-1, -1]),
        (5, -(r3 + pi / 3.0), vec![0.5 - pi / 3.0, -0.5 - pi / 3.0], vec![0, 0]),
        (38, 0.0, vec![1.0; 4], vec![0; 4]),
        (45, 1.0, vec![1.0, 2.0, 3.0, 4.0, 5.0], vec![1; 5]),
        (110, -45.778469707446269, vec![9.3502658330693852; 10], vec![0; 10]),
    ] {
        for m in [Method::LbfgsB, Method::ProjectedNewton] {
            let mut p = hs(k);
            let (x0, b) = (p.x0.clone(), p.bounds.clone().unwrap());
            let mut spy = Spy::new(&mut p);
            let o = Options { gtol: 1e-7, second_check: SecondCheck::Always, ..opts(m) };
            let r = go(&mut spy, &x0, Some(&b), &o);
            assert_eq!(r.status, Status::GradientSmall, "HS{k} {m:?}");
            if k == 2 && r.x[0] > 0.0 {
                assert!((r.f - 0.050426187893607085).abs() < 1e-9 && (r.x[0] - 1.2243707487363525).abs() < 1e-7);
                continue;
            }
            assert!((r.f - f).abs() < 1e-9, "HS{k} {m:?} {}", r.f);
            if k != 3 {
                assert!(r.x.iter().zip(&x).all(|(a, b)| (a - b).abs() < 1e-5), "HS{k} {m:?} {:?}", r.x);
            }
            assert_eq!(r.active, active, "HS{k} {m:?}");
            assert_eq!(r.start_projected, k == 2);
            for x in &spy.seen {
                assert!((0..x.len()).all(|i| b.lower[i] <= x[i] && x[i] <= b.upper[i]), "HS{k} {m:?} {x:?}");
            }
            let free = active.iter().any(|a| *a == 0);
            assert_eq!(r.second.verdict == Verdict::NoFreeVariables, !free);
            assert!(r.hv_by_differences || m == Method::LbfgsB && k > 0 || spy.n[2] + spy.n[3] > 0);
        }
    }
}

#[test]
fn obstacle() {
    // energy 0.109080937789 from an independent active-set solution, check/check.py
    let mut p = Obstacle { m: 50, c: 1.0 };
    let b = p.bounds();
    for m in [Method::LbfgsB, Method::ProjectedNewton] {
        let r = go(&mut p, &b.lower, Some(&b), &opts(m));
        assert_eq!(r.status, Status::GradientSmall);
        assert!((r.f - 0.109080937789).abs() < 2e-7, "{}", r.f);
        assert_eq!(r.active.iter().filter(|a| **a == -1).count(), 458);
        assert!((0..2500).all(|i| r.active[i] == 0 && r.g[i].abs() <= 1e-5 || r.active[i] == -1 && r.g[i] >= -1e-5));
        // (96 and 19; the second depends on which points count as near the obstacle)
        assert!(r.counts.f < if m == Method::LbfgsB { 150 } else { 25 }, "{}", r.counts.f);
        assert_eq!(r.second.verdict, Verdict::Minimum);
    }
}

const A: [f64; 9] = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0];
fn quad(products: bool, matrix: bool) -> Quad {
    Quad { a: A.to_vec(), b: vec![-3.0, 1.0, -1.0], products, matrix }
}

#[test]
fn quadratic_paths() {
    // Newton's method: one step to the solution (-1, 1, -1)
    for m in [Method::TrustExact, Method::TrustLanczos, Method::TrustSteihaug, Method::TrustDogleg, Method::NewtonCg, Method::ProjectedNewton] {
        // (the inner iterations stop early far from a solution, so only the exact methods need one step)
        let o = Options { initial_radius: Some(10.0), ..opts(m) };
        let r = go(&mut quad(true, true), &[0.0; 3], None, &o);
        let exact = matches!(m, Method::TrustExact | Method::TrustDogleg);
        assert!(r.iterations == 1 || !exact, "{m:?}");
        assert!(r.x.iter().zip([-1.0, 1.0, -1.0]).all(|(a, b)| (a - b).abs() < 1e-5));
        assert!((r.f + 2.5).abs() < 1e-9);
    }
    for m in [Method::NewtonCg, Method::ProjectedNewton, Method::TrustSteihaug, Method::TrustLanczos] {
        // near the solution they stop late and take full steps
        let r = go(&mut quad(true, true), &[0.0; 3], None, &Options { gtol: 1e-13, keep_log: true, ..opts(m) });
        assert!(r.iterations <= 6 && r.log.iter().all(|s| s.alpha == 1.0), "{m:?} {}", r.iterations);
    }
    // the step (-1, 1, -1) has s'As = 5, slopes g's = -5 and 0
    let o = Options { initial_radius: Some(10.0), keep_log: true, ..opts(Method::TrustExact) };
    let s = go(&mut quad(true, true), &[0.0; 3], None, &o).log[0].clone();
    assert!((s.sy - 5.0).abs() < 1e-13 && (s.slope_old + 5.0).abs() < 1e-13 && s.slope_new.abs() < 1e-13);
    assert!((s.kind, s.alpha, s.stored, s.f_old) == (StepKind::Ratio, 1.0, false, 0.0) && (s.f_new + 2.5).abs() < 1e-13);
    // exact line searches: the points of conjugate gradients, and the step lengths of the matrices (check/reference.py)
    let points = [[-1.0, 1.0 / 3.0, -1.0 / 3.0], [-1.0266666666666667, 1.0266666666666667, -0.73333333333333333], [-1.0, 1.0, -1.0]];
    for (m, third) in [
        (Method::Bfgs, 1.4118457300275482),
        (Method::Lbfgs, 0.99724517906336088),
        (Method::CgHagerZhang, 0.0),
        (Method::CgPolakRibiere, 0.0),
        (Method::LbfgsB, 0.0),
    ] {
        let mut path = Vec::new();
        let mut cb = |i: &Iterate| {
            path.push(i.x.to_vec());
            assert_eq!(i.iteration, path.len());
            i.pg_norm > 1e-9 && i.f < 0.0
        };
        let o = Options { c1: 1e-13, c2: Some(1e-11), gtol: 0.0, keep_log: true, ..opts(m) };
        let r = minimize(&mut quad(false, false), &[0.0; 3], None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        assert!(r.iterations == 3 && matches!(r.status, Status::Stopped | Status::GradientSmall), "{m:?} {:?}", r.status);
        for (x, w) in path.iter().zip(points) {
            assert!(x.iter().zip(w).all(|(a, b)| (a - b).abs() < 1e-9), "{m:?} {x:?}");
        }
        if third > 0.0 {
            // the first direction is -g / 2 (|g| = 3, unit 2 of f), so its step is twice 1/3
            for (s, w) in r.log.iter().zip([2.0 / 3.0, 1.64, third]) {
                assert!((s.alpha - w).abs() < 1e-8, "{m:?} {}", s.alpha);
                assert!(s.stored && s.kind == StepKind::Strong);
            }
        }
        // s'y = alpha (slope_new - slope_old); first: d = (-3, 1, -1) / 2, slope -11/2, s'As = 11/3. LbfgsB's d has length 1
        let s = &r.log[0];
        let slope = if m == Method::LbfgsB { 11f64.sqrt() } else { 5.5 };
        assert!((s.slope_old + slope).abs() < 1e-12 && (s.alpha * slope - 11.0 / 3.0).abs() < 1e-9 && s.slope_new.abs() < 1e-9 && (s.sy - 11.0 / 3.0).abs() < 1e-9);
        assert!(s.f_old == 0.0 && (s.f_new + 11.0 / 6.0).abs() < 1e-12);
    }
    // the matrix after two steps
    let o = Options { c1: 1e-13, c2: Some(1e-11), max_iterations: 2, ..opts(Method::Bfgs) };
    let r = go(&mut quad(false, false), &[0.0; 3], None, &o);
    assert_eq!(r.status, Status::IterationLimit);
    let h = [
        0.27648130081300813, -0.10981463414634146, 0.068520325203252033, -0.10981463414634146, 0.44314796747967480,
        -0.23518699186991870, 0.068520325203252033, -0.23518699186991870, 0.48146341463414634,
    ];
    assert!(r.warm.inverse.unwrap().iter().zip(h).all(|(a, b)| (a - b).abs() < 1e-9));
    // BFGS on a larger quadratic ends in n steps
    let n = 12;
    let mut a = vec![0.0; n * n];
    for i in 0..n {
        a[i * n + i] = 2.0 + i as f64;
        if i > 0 {
            a[i * n + i - 1] = -1.0;
            a[i * n - n + i] = -1.0;
        }
    }
    let mut p = Quad { a, b: (0..n).map(|i| 1.0 + (i % 3) as f64).collect(), products: false, matrix: false };
    let r = go(&mut p, &vec![0.0; n], None, &Options { c1: 1e-13, c2: Some(1e-11), gtol: 1e-7, ..opts(Method::Bfgs) });
    assert!(r.status == Status::GradientSmall && r.iterations <= n, "{}", r.iterations);
}

/// n = 1 with a free choice of f, g, h; notes where f was asked.
struct One<F: FnMut(f64) -> (f64, f64, f64)> {
    fgh: F,
    seen: Vec<f64>,
}
impl<F: FnMut(f64) -> (f64, f64, f64)> One<F> {
    fn new(fgh: F) -> Self {
        One { fgh, seen: Vec::new() }
    }
}
impl<F: FnMut(f64) -> (f64, f64, f64)> Problem for One<F> {
    fn dim(&self) -> usize {
        1
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        self.seen.push(x[0]);
        (self.fgh)(x[0]).0
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        g[0] = (self.fgh)(x[0]).1;
    }
    fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
        Some(Hessian::Dense(vec![(self.fgh)(x[0]).2]))
    }
}

/// f has slope -1 and no curvature in the model; the true decrease is the given ratio of the predicted one.
/// Returns the steps tried.
fn steps(o: &Options, ratios: &[f64], predicted: fn(f64) -> f64) -> Vec<f64> {
    // the point where the run stands, its value, trials so far
    let state = RefCell::new((0.0, 1000.0, 0usize, 0.0, 1000.0));
    let tried = RefCell::new(Vec::new());
    let mut p = One::new(|x| {
        let mut s = state.borrow_mut();
        if x == s.3 {
            return (s.4, -1.0, 0.0);
        }
        // a new point: was the last one accepted?
        if s.2 > 0 && ratios[s.2 - 1] > if o.method == Method::Cubic { 0.1 } else { 1e-4 } {
            (s.0, s.1) = (s.3, s.4);
        }
        let step = x - s.0;
        tried.borrow_mut().push(step);
        let r = ratios[s.2.min(ratios.len() - 1)];
        s.2 += 1;
        (s.3, s.4) = (x, s.1 - r * predicted(step));
        (s.4, -1.0, 0.0)
    });
    let o = Options { max_evaluations: ratios.len() + 1, second_check: SecondCheck::Never, ..o.clone() };
    let r = go(&mut p, &[0.0], None, &o);
    assert_eq!(r.status, Status::EvaluationLimit);
    assert_eq!(r.counts.f, ratios.len() + 1);
    tried.into_inner()
}

#[test]
fn radius_rules() {
    // ratio -> radius: > 0.75 doubles, < 0.25 quarters, <= 1e-4 is a rejection, NaN too
    let ratios = [0.76, 0.74, 0.26, 0.24, 1.0, 1.1e-4, 1.0, 0.9e-4, 1.0, f64::NAN, 0.5];
    let want = [1.0, 2.0, 2.0, 2.0, 0.5, 1.0, 0.25, 0.5, 0.125, 0.25, 0.0625];
    for m in [Method::TrustExact, Method::TrustLanczos, Method::TrustSteihaug, Method::TrustDogleg] {
        let got = steps(&opts(m), &ratios, |s| s);
        assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-12), "{m:?} {got:?}");
    }
    let got = steps(&Options { initial_radius: Some(3.0), max_radius: 7.0, ..opts(Method::TrustExact) }, &[1.0, 1.0, 1.0], |s| s);
    assert!(got.iter().zip([3.0, 6.0, 7.0]).all(|(a, b)| (a - b).abs() < 1e-12), "{got:?}");
    let warm = Some(WarmStart { radius: Some(0.5), ..WarmStart::default() });
    let got = steps(&Options { warm, ..opts(Method::TrustExact) }, &[1.0], |s| s);
    assert!((got[0] - 0.5).abs() < 1e-14);
    // from x = 50 the first radius is 5; the last one is returned
    let mut p = One::new(|x| (-x, -1.0, 0.0));
    let r = go(&mut p, &[50.0], None, &Options { max_iterations: 2, ..opts(Method::TrustExact) });
    assert_eq!((p.seen, r.warm.radius), (vec![50.0, 55.0, 65.0], Some(20.0)));
}

#[test]
fn cubic_rules() {
    // slope -1, no curvature: the step is 1 / sqrt(sigma), the predicted decrease 2/3 of it
    // sigma: 1, > 0.9 halves it, 0.1 < r <= 0.9 keeps it, <= 0.1 doubles it, NaN times 16
    let ratios = [0.91, 0.89, 0.11, 0.09, 1.0, f64::NAN, 0.5];
    let sigma: [f64; 7] = [1.0, 0.5, 0.5, 0.5, 1.0, 0.5, 8.0];
    let warm = Some(WarmStart { sigma: Some(1.0), ..WarmStart::default() });
    let got = steps(&Options { warm, ..opts(Method::Cubic) }, &ratios, |s| 2.0 / 3.0 * s);
    assert!(got.iter().zip(sigma).all(|(a, s)| (a * s.sqrt() - 1.0).abs() < 1e-12), "{got:?}");
    let warm = Some(WarmStart { sigma: Some(25.0), ..WarmStart::default() });
    // a very good step also brings sigma down to |g| = 1
    let got = steps(&Options { warm, ..opts(Method::Cubic) }, &[1.0, 1.0], |s| 2.0 / 3.0 * s);
    assert!((got[0] - 0.2).abs() < 1e-12 && (got[1] - 1.0).abs() < 1e-12, "{got:?}");
    // the first weight is |g| / (10 r^2), r = max(1, |x| / 10): 1/10 at 0 and 1/250 at 50, steps sqrt(10) and sqrt(250)
    let got = steps(&opts(Method::Cubic), &[1.0], |s| 2.0 / 3.0 * s);
    assert!((got[0] - 10f64.sqrt()).abs() < 1e-12, "{got:?}");
    let mut p = One::new(|x| (-x, -1.0, 0.0));
    go(&mut p, &[50.0], None, &Options { max_iterations: 1, ..opts(Method::Cubic) });
    assert!((p.seen[1] - 50.0 - 250f64.sqrt()).abs() < 1e-12, "{:?}", p.seen);
    let r = go(&mut rosenbrock(2), &[-1.2, 1.0], None, &Options { max_iterations: 3, ..opts(Method::Cubic) });
    assert!(r.warm.sigma.is_some_and(|s| s > 0.0));
}

#[test]
fn conjugate_directions() {
    // the directions of a run on Rosenbrock's function, recomputed from its points
    for m in [Method::CgHagerZhang, Method::CgPolakRibiere] {
        let mut p = rosenbrock(2);
        let mut xs = vec![p.x0.clone()];
        let mut cb = |i: &Iterate| {
            xs.push(i.x.to_vec());
            true
        };
        let o = Options { keep_log: true, max_iterations: 12, ..opts(m) };
        let x0 = p.x0.clone();
        let r = minimize(&mut p, &x0, None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        let grad = |x: &[f64]| {
            // in the unit of the run: |g| = 232.8 at the start, so 2^7
            [(-400.0 * x[0] * (x[1] - x[0] * x[0]) - 2.0 * (1.0 - x[0])) / 128.0, 200.0 * (x[1] - x[0] * x[0]) / 128.0]
        };
        let dot = |a: [f64; 2], b: [f64; 2]| a[0] * b[0] + a[1] * b[1];
        let g0 = grad(&xs[0]);
        let mut d = [-g0[0], -g0[1]];
        for k in 0..r.log.len() {
            let a = r.log[k].alpha;
            for i in 0..2 {
                let want = xs[k][i] + a * d[i];
                assert!((xs[k + 1][i] - want).abs() < 1e-7 * (1.0 + a * d[i].abs()), "{m:?} step {k}: {:?} {want}", xs[k + 1]);
            }
            let (g, h) = (grad(&xs[k]), grad(&xs[k + 1]));
            let y = [h[0] - g[0], h[1] - g[1]];
            let beta = if m == Method::CgPolakRibiere {
                (dot(h, y) / dot(g, g)).max(0.0)
            } else {
                let dy = dot(d, y);
                let b = (dot(y, h) - 2.0 * dot(y, y) * dot(d, h) / dy) / dy;
                b.max(-1.0 / (dot(d, d).sqrt() * dot(g, g).sqrt().min(0.01)))
            };
            d = [beta * d[0] - h[0], beta * d[1] - h[1]];
            if dot(d, h) >= 0.0 {
                d = [-h[0], -h[1]];
            }
        }
    }
}

#[test]
fn statuses() {
    use Method::*;
    let x0 = [-1.2, 1.0];
    let ros = |o: &Options| go(&mut rosenbrock(2), &x0, None, o);
    for m in ALL {
        let base = Options { keep_log: true, ..opts(m) };
        let r = ros(&Options { max_iterations: 3, ..base.clone() });
        assert_eq!((r.status, r.iterations, r.log.len()), (Status::IterationLimit, 3, 3));
        let r = ros(&Options { max_evaluations: 9, ..base.clone() });
        assert!(r.status == Status::EvaluationLimit && (8..=9).contains(&r.counts.f), "{m:?} {}", r.counts.f);
        // the last step fulfils the test and no earlier one does
        let r = ros(&Options { ftol: 1e-2, ..base.clone() });
        assert_eq!(r.status, Status::FunctionConverged);
        let small = |s: &Step| (s.f_old - s.f_new).abs() <= 1e-2 * s.f_old.abs().max(s.f_new.abs()).max(1.0);
        assert!(r.log.iter().position(small) == Some(r.log.len() - 1), "{m:?}");
        let mut xs = vec![x0.to_vec()];
        let mut cb = |i: &Iterate| {
            xs.push(i.x.to_vec());
            true
        };
        let o = Options { xtol: 1e-2, ..base.clone() };
        let r = minimize(&mut rosenbrock(2), &x0, None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        assert_eq!(r.status, Status::StepSmall);
        let small = |w: &[Vec<f64>]| {
            let inf = |a: f64, b: f64| a.abs().max(b.abs());
            inf(w[1][0] - w[0][0], w[1][1] - w[0][1]) <= 1e-2 * inf(w[1][0], w[1][1]).max(1.0)
        };
        assert!(xs.windows(2).position(small) == Some(r.iterations - 1), "{m:?}");
        // cancelled at once: the start is returned
        let r = minimize(&mut rosenbrock(2), &x0, None, &base, Hooks { callback: None, cancel: Some(&|| true) }).unwrap();
        assert_eq!((r.status, r.x, r.second.verdict), (Status::Cancelled, x0.to_vec(), Verdict::NotChecked));
        // and after some calls
        let k = Cell::new(0);
        let stop = || {
            k.set(k.get() + 1);
            k.get() > 40
        };
        let r = minimize(&mut wood(100), &vec![-3.0; 100], None, &base, Hooks { callback: None, cancel: Some(&stop) }).unwrap();
        assert_eq!(r.status, Status::Cancelled);
        assert!(k.get() < 60, "{m:?} {}", k.get());
        // no lower bound
        let r = go(&mut One::new(|x| (-x, -1.0, 0.0)), &[0.0], None, &Options { x_limit: 1e20, ..base.clone() });
        assert!(r.status == Status::Unbounded && r.x[0] > 1e20 && r.f == -r.x[0], "{m:?} {r:?}");
        let r = go(&mut One::new(|x| (-x.powi(5), -5.0 * x.powi(4), -20.0 * x.powi(3))), &[1.0], None, &Options { x_limit: f64::INFINITY, max_radius: 1e300, ..base.clone() });
        assert_eq!(r.status, Status::Unbounded, "{m:?} {:e} {:e}", r.x[0], r.f);
        // a wrong gradient: found before the start by option, after the failure without
        for bad in [0, 1] {
            let mut p = rosenbrock(2);
            let mut w = Wrong { p: &mut p, bad: Some(bad) };
            let r = go(&mut w, &x0, None, &Options { check_gradient: true, ..base.clone() });
            let c = r.gradient_check.unwrap();
            assert!(r.status == Status::WrongGradient && !c.ok && c.worst == bad && r.iterations == 0);
            // 4 for each component, 4 more for each shorter step of the wrong one
            assert!(r.counts.check_f > 8 && r.counts.check_f <= 60 && r.counts.check_f % 4 == 0 && r.x == x0, "{}", r.counts.check_f);
        }
        // values that have nothing to do with the gradient
        let mut p = One::new(|x| (1.0 + x * x, -1.0 - x, 1.0));
        let r = go(&mut p, &[1.0], None, &base);
        assert!(r.status == Status::LineSearchFailed && r.gradient_check.is_some_and(|c| !c.ok && c.worst == 0 && c.given == -2.0), "{m:?} {:?}", r.status);
        // gtol = 0: the end is rounding
        let r = go(&mut beale(), &[1.0, 1.0], None, &Options { gtol: 0.0, ..base.clone() });
        assert!(matches!(r.status, Status::NoProgress | Status::GradientSmall), "{m:?} {r:?}");
        assert!(r.f < 1e-20 && (r.x[0] - 3.0).abs() < 1e-7);
    }
    // a gradient that is good enough at the start
    let r = go(&mut rosenbrock(2), &[1.0, 1.0], None, &opts(Lbfgs));
    assert_eq!((r.status, r.iterations, r.counts.f, r.counts.g), (Status::GradientSmall, 0, 1, 1));
}

#[test]
fn second_order() {
    // x^2 - y^2 + y^4 / 4 at the saddle 0, where the run ends at once; H = diag(2, -2)
    struct Saddle(bool);
    impl Problem for Saddle {
        fn dim(&self) -> usize {
            2
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            x[0] * x[0] - x[1] * x[1] + x[1].powi(4) / 4.0
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            (g[0], g[1]) = (2.0 * x[0], -2.0 * x[1] + x[1].powi(3));
        }
        fn hess_vec(&mut self, x: &[f64], v: &[f64], o: &mut [f64]) -> bool {
            (o[0], o[1]) = (2.0 * v[0], (-2.0 + 3.0 * x[1] * x[1]) * v[1]);
            self.0
        }
    }
    let r = go(&mut Saddle(true), &[0.0, 0.0], None, &opts(Method::Lbfgs));
    let s = &r.second;
    assert_eq!((r.status, s.verdict, s.steps), (Status::GradientSmall, Verdict::Saddle, 2));
    assert!((s.lambda + 2.0).abs() < 1e-14 && s.residual < 1e-14 && s.direction[1].abs() > 1.0 - 1e-14);
    assert!(s.tolerance > 0.0 && s.tolerance <= 2e-7 && r.counts.check_hv == 3 && r.counts.hv == 0);
    let o = |c| Options { second_check: c, ..opts(Method::Lbfgs) };
    // without products: only on demand, by differences
    let r = go(&mut Saddle(false), &[0.0, 0.0], None, &o(SecondCheck::Auto));
    assert_eq!((r.second.verdict, r.counts.check_g), (Verdict::NotChecked, 0));
    let r = go(&mut Saddle(false), &[0.0, 0.0], None, &o(SecondCheck::Always));
    assert!(r.second.verdict == Verdict::Saddle && r.hv_by_differences && r.counts.check_g == 2);
    assert!((r.second.lambda + 2.0).abs() < 1e-6);
    let r = go(&mut Saddle(true), &[0.0, 0.0], None, &o(SecondCheck::Never));
    assert_eq!((r.second.verdict, r.counts.check_hv), (Verdict::NotChecked, 0));
    let r = go(&mut Saddle(true), &[0.0, 0.0], None, &Options { second_steps: 1, ..opts(Method::Lbfgs) });
    assert_eq!(r.second.steps, 1);
    // with y at a bound only x counts
    let b = Bounds { lower: vec![-1.0, 0.0], upper: vec![1.0, 1.0] };
    let r = go(&mut Saddle(true), &[0.0, 0.0], Some(&b), &opts(Method::LbfgsB));
    assert!(r.second.verdict == Verdict::Minimum && r.second.lambda == 2.0 && r.second.direction[1] == 0.0);
    // x^4: nothing can be said at 0
    let r = go(&mut One::new(|x| (x.powi(4), 4.0 * x.powi(3), 12.0 * x * x)), &[0.0], None, &opts(Method::TrustExact));
    assert_eq!(r.second.verdict, Verdict::Degenerate);
    // off the saddle every method finds a minimum, y = +-sqrt 2, f = -1
    for m in ALL.iter().filter(|m| !matches!(m, Method::TrustExact | Method::TrustDogleg)) {
        let r = go(&mut Saddle(true), &[0.3, 1e-3], None, &opts(*m));
        assert!(r.second.verdict == Verdict::Minimum && (r.f + 1.0).abs() < 1e-9, "{m:?} {r:?}");
    }
}

#[test]
fn options_and_warm_start() {
    let x0 = [-1.2, 1.0];
    // the longest step
    for m in [Method::Bfgs, Method::Lbfgs, Method::NewtonCg, Method::CgHagerZhang, Method::LbfgsB, Method::ProjectedNewton] {
        let mut last = x0.to_vec();
        let mut cb = |i: &Iterate| {
            assert!((i.x[0] - last[0]).hypot(i.x[1] - last[1]) <= 0.1 * (1.0 + 1e-12), "{m:?}");
            last = i.x.to_vec();
            true
        };
        let o = Options { max_step: 0.1, ..opts(m) };
        let r = minimize(&mut rosenbrock(2), &x0, None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        assert_eq!(r.status, Status::GradientSmall);
    }
    // pairs kept, and used again: the direction after a warm start is the one the first run would have taken
    for m in [Method::Lbfgs, Method::LbfgsB, Method::Bfgs] {
        let run = |k: usize, x: &[f64], warm: Option<WarmStart>| {
            go(&mut powell_singular(100), x, None, &Options { memory: 4, max_iterations: k, warm, ..opts(m) })
        };
        let start = powell_singular(100).x0;
        let whole = run(9, &start, None);
        let first = run(6, &start, None);
        assert_eq!(first.warm.pairs.len(), if m == Method::Bfgs { 0 } else { 4 });
        let rest = run(3, &first.x, Some(first.warm.clone()));
        assert!(whole.x.iter().zip(&rest.x).all(|(a, b)| (a - b).abs() < 1e-9), "{m:?}");
        assert_eq!(whole.counts.f + 1, first.counts.f + rest.counts.f);
        let cold = run(3, &first.x, None);
        assert!(cold.x != rest.x);
    }
    // inner steps, components of a check, noise, c2
    let r = go(&mut trigonometric(100), &vec![0.01; 100], None, &Options { inner_steps: Some(1), max_iterations: 5, second_check: SecondCheck::Never, ..opts(Method::TrustSteihaug) });
    assert_eq!(r.counts.hv, 6); // one more to find out that there are products
    let r = go(&mut trigonometric(100), &vec![0.01; 100], None, &Options { check_gradient: true, check_components: 7, ..opts(Method::Lbfgs) });
    assert!(r.gradient_check.unwrap().checked == 7 && r.counts.check_f == 28);
    // Hessian products by differences
    for m in [Method::TrustSteihaug, Method::TrustLanczos, Method::Cubic, Method::NewtonCg, Method::ProjectedNewton] {
        let mut p = wood(4);
        let mut spy = Spy { hide: true, ..Spy::new(&mut p) };
        let r = go(&mut spy, &[-3.0, -1.0, -3.0, -1.0], None, &opts(m));
        assert!(r.status == Status::GradientSmall && r.f < 1e-9 && r.hv_by_differences && r.counts.hv > 0, "{m:?}");
        assert_eq!(r.counts.g + r.counts.check_g, spy.n[1]);
    }
    // a sparse Hessian with repeated columns gives the run of the dense one
    struct Sp(Prob);
    impl Problem for Sp {
        fn dim(&self) -> usize {
            self.0.n
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            self.0.value(x)
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            self.0.gradient(x, g)
        }
        fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
            let Some(Hessian::Dense(h)) = self.0.hessian(x) else { return None };
            let n = x.len();
            let (mut ptr, mut idx, mut val) = (vec![0], vec![], vec![]);
            for i in 0..n {
                for j in (0..n).filter(|j| h[i * n + j] != 0.0) {
                    idx.extend([j, j]);
                    val.extend([0.25 * h[i * n + j], 0.75 * h[i * n + j]]);
                }
                ptr.push(idx.len());
            }
            Some(Hessian::Sparse { ptr, idx, val })
        }
    }
    for m in [Method::TrustExact, Method::TrustSteihaug, Method::Cubic] {
        let o = Options { max_iterations: 6, ..opts(m) };
        let (a, b) = (go(&mut wood(10), &[-3.0; 10], None, &o), go(&mut Sp(wood(10)), &[-3.0; 10], None, &o));
        assert!(a.iterations == b.iterations && a.x.iter().zip(&b.x).all(|(u, v)| (u - v).abs() < 1e-8), "{m:?}");
    }
}

#[test]
fn units() {
    // f 2^k: the same points, everything reported in the caller's units
    struct Scaled(Prob, f64);
    impl Problem for Scaled {
        fn dim(&self) -> usize {
            self.0.n
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            self.0.value(x) * self.1
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            self.0.gradient(x, g);
            g.iter_mut().for_each(|v| *v *= self.1);
        }
        fn hessian(&mut self, x: &[f64]) -> Option<Hessian> {
            let Some(Hessian::Dense(mut h)) = self.0.hessian(x) else { return None };
            h.iter_mut().for_each(|v| *v *= self.1);
            Some(Hessian::Dense(h))
        }
    }
    for m in ALL.into_iter().filter(|m| !boxed(*m)) {
        for e in [-800, 700] {
            let t = 2f64.powi(e);
            let o = Options { gtol: 1e-5 * t, max_iterations: 4, ..opts(m) };
            let warm = |s| (m == Method::Cubic).then(|| WarmStart { sigma: Some(s), ..WarmStart::default() });
            let a = go(&mut rosenbrock(2), &[-1.2, 1.0], None, &Options { gtol: 1e-5, warm: warm(1.0), ..o.clone() });
            let b = go(&mut Scaled(rosenbrock(2), t), &[-1.2, 1.0], None, &Options { warm: warm(t), ..o });
            if matches!(m, Method::TrustExact | Method::TrustDogleg | Method::Cubic) {
                assert!(a.x.iter().zip(&b.x).all(|(u, v)| (u - v).abs() < 1e-12), "{m:?} {:?} {:?}", a.x, b.x);
                let close = |u: f64, v: f64| (u - v / t).abs() <= 1e-10 * u.abs();
                assert!(close(a.f, b.f) && close(a.g[0], b.g[0]) && close(a.pg_norm, b.pg_norm) && close(a.second.lambda, b.second.lambda));
                assert!(m != Method::Cubic || close(a.warm.sigma.unwrap(), b.warm.sigma.unwrap()));
            }
            let b = go(&mut Scaled(rosenbrock(2), t), &[-1.2, 1.0], None, &Options { gtol: 1e-5 * t, ..opts(m) });
            assert!(b.status == Status::GradientSmall && (b.x[0] - 1.0).abs() < 1e-4, "{m:?} {e} {b:?}");
        }
    }
}

#[test]
fn undefined_values() {
    // -ln x + x is undefined for x <= 0, NaN there; the steps from 1e-3 overshoot
    for m in ALL {
        let mut p = One::new(|x| if x > 0.0 { (x - x.ln(), 1.0 - 1.0 / x, 1.0 / (x * x)) } else { (f64::NAN, f64::NAN, f64::NAN) });
        for x0 in [1e-3, 30.0] {
            let r = go(&mut p, &[x0], None, &opts(m));
            assert!(r.status == Status::GradientSmall && (r.x[0] - 1.0).abs() < 1e-4, "{m:?} {x0} {r:?}");
        }
        assert!(p.seen.iter().any(|x| *x <= 0.0), "{m:?}");
    }
}

#[test]
fn errors() {
    let x0 = [-1.2, 1.0];
    let run = |x: &[f64], b: Option<&Bounds>, o: &Options| minimize(&mut rosenbrock(2), x, b, o, Hooks::default()).map(|r| r.status);
    let d = Options::default;
    assert_eq!(run(&[1.0], None, &d()), Err(Error::Dimension));
    assert_eq!(run(&[1.0, f64::INFINITY], None, &d()), Err(Error::NonFiniteInput));
    assert_eq!(run(&[1e160, 1.0], None, &d()), Err(Error::NonFiniteStart));
    let bad = |o: Options, s| assert_eq!(run(&x0, None, &o), Err(Error::BadOption(s)));
    bad(Options { gtol: -1.0, ..d() }, "gtol");
    bad(Options { ftol: f64::NAN, ..d() }, "ftol");
    bad(Options { xtol: f64::INFINITY, ..d() }, "xtol");
    bad(Options { noise: 0.2, ..d() }, "noise");
    bad(Options { c1: 0.5, ..d() }, "c1");
    bad(Options { c2: Some(1e-4), ..d() }, "c2");
    bad(Options { max_step: 0.0, ..d() }, "max_step");
    bad(Options { memory: 0, ..d() }, "memory");
    bad(Options { max_radius: 0.0, ..d() }, "max_radius");
    bad(Options { initial_radius: Some(1e101), ..d() }, "initial_radius");
    bad(Options { x_limit: 1.0, ..d() }, "x_limit");
    bad(Options { inner_steps: Some(0), ..d() }, "inner_steps");
    bad(Options { second_steps: 0, ..d() }, "second_steps");
    for m in ALL {
        assert_eq!(run(&x0, None, &Options { max_doubles: 3, ..opts(m) }), Err(Error::TooLarge));
        let b = Bounds { lower: vec![-2.0; 2], upper: vec![2.0; 2] };
        assert_eq!(run(&x0, Some(&b), &opts(m)), if boxed(m) { Ok(Status::GradientSmall) } else { Err(Error::BoundsUnsupported) });
    }
    let o = opts(Method::LbfgsB);
    let b = |l: [f64; 2], u: [f64; 2]| Bounds { lower: l.to_vec(), upper: u.to_vec() };
    assert_eq!(run(&x0, Some(&b([0.0, 1.0], [1.0, 0.5])), &o), Err(Error::BadBounds(1)));
    assert_eq!(run(&x0, Some(&b([f64::NAN, 1.0], [1.0, 2.0])), &o), Err(Error::BadBounds(0)));
    assert_eq!(run(&x0, Some(&b([0.0, f64::INFINITY], [f64::INFINITY; 2])), &o), Err(Error::BadBounds(1)));
    assert_eq!(run(&x0, Some(&Bounds { lower: vec![0.0], upper: vec![1.0] }), &o), Err(Error::Dimension));
    let warm = |w: WarmStart| run(&x0, None, &Options { warm: Some(w), ..d() });
    let w = WarmStart::default;
    assert_eq!(warm(WarmStart { radius: Some(0.0), ..w() }), Err(Error::BadWarmStart));
    assert_eq!(warm(WarmStart { sigma: Some(f64::NAN), ..w() }), Err(Error::BadWarmStart));
    assert_eq!(warm(WarmStart { inverse: Some(vec![1.0; 3]), ..w() }), Err(Error::BadWarmStart));
    // a pair with s'y <= 0
    assert_eq!(warm(WarmStart { pairs: vec![(vec![1.0, 0.0], vec![0.0, 1.0])], ..w() }), Err(Error::BadWarmStart));
    assert_eq!(warm(WarmStart { pairs: vec![(vec![1.0, 0.0], vec![1.0, 1.0])], ..w() }), Ok(Status::GradientSmall));
    // Hessians
    struct H(Option<Hessian>);
    impl Problem for H {
        fn dim(&self) -> usize {
            2
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            x[0] * x[0] + x[1] * x[1]
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            (g[0], g[1]) = (2.0 * x[0], 2.0 * x[1]);
        }
        fn hessian(&mut self, _: &[f64]) -> Option<Hessian> {
            self.0.clone()
        }
    }
    let try_h = |h| minimize(&mut H(h), &[1.0, 1.0], None, &opts(Method::TrustExact), Hooks::default()).map(|r| r.status);
    let sp = |ptr: &[usize], idx: &[usize], val: &[f64]| Some(Hessian::Sparse { ptr: ptr.to_vec(), idx: idx.to_vec(), val: val.to_vec() });
    assert_eq!(try_h(None), Err(Error::HessianMissing));
    assert_eq!(try_h(Some(Hessian::Dense(vec![1.0; 3]))), Err(Error::BadHessian("wrong length")));
    assert_eq!(try_h(Some(Hessian::Dense(vec![2.0, f64::NAN, 0.0, 2.0]))), Err(Error::BadHessian("not finite")));
    assert_eq!(try_h(Some(Hessian::Dense(vec![2.0, 1.0, 0.0, 2.0]))), Err(Error::BadHessian("not symmetric")));
    assert_eq!(try_h(sp(&[0, 1], &[0], &[2.0])), Err(Error::BadHessian("wrong length")));
    assert_eq!(try_h(sp(&[0, 1, 2], &[0, 2], &[2.0; 2])), Err(Error::BadHessian("bad index")));
    assert_eq!(try_h(sp(&[0, 1, 2], &[0, 1], &[2.0, f64::INFINITY])), Err(Error::BadHessian("not finite")));
    assert_eq!(try_h(sp(&[0, 1, 2], &[1, 1], &[2.0; 2])), Err(Error::BadHessian("not symmetric")));
    assert_eq!(try_h(sp(&[0, 1, 2], &[0, 1], &[2.0; 2])), Ok(Status::GradientSmall));
    // every error has a text
    for e in [
        Error::Dimension, Error::NonFiniteInput, Error::BadBounds(7), Error::BadOption("c1"), Error::NonFiniteStart, Error::HessianMissing,
        Error::BadHessian("wrong length"), Error::BoundsUnsupported, Error::TooLarge, Error::BadWarmStart, Error::Cancelled, Error::NotConverged, Error::OutOfRange,
    ] {
        assert!(e.to_string().len() > 8);
    }
}

#[test]
fn large() {
    // extended Rosenbrock with n = 1000, value published: 0
    for m in [Method::Lbfgs, Method::LbfgsB, Method::CgHagerZhang, Method::NewtonCg, Method::TrustSteihaug, Method::TrustLanczos, Method::ProjectedNewton] {
        let mut p = Ros(1000);
        let x0: Vec<f64> = (0..1000).map(|i| if i % 2 == 0 { -1.2 } else { 1.0 }).collect();
        let r = go(&mut p, &x0, None, &opts(m));
        assert!(r.status == Status::GradientSmall && r.f < 1e-7, "{m:?} {:?} {}", r.status, r.f);
        assert!(r.counts.f < 150, "{m:?} {}", r.counts.f);
    }
}

/// Extended Rosenbrock without matrices.
struct Ros(usize);
impl Problem for Ros {
    fn dim(&self) -> usize {
        self.0
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        x.chunks_exact(2).map(|c| 100.0 * (c[1] - c[0] * c[0]).powi(2) + (1.0 - c[0]).powi(2)).sum()
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        for (c, d) in x.chunks_exact(2).zip(g.chunks_exact_mut(2)) {
            let t = c[1] - c[0] * c[0];
            (d[0], d[1]) = (-400.0 * c[0] * t - 2.0 * (1.0 - c[0]), 200.0 * t);
        }
    }
}
