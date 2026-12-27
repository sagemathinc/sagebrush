//! Limits, defaults and certificates as SPEC.md states them, and output fields in the caller's units.
//! Fixed numbers: by hand where a comment says how; the three marked "reference" are printed by check/reference.py (40 digits).
mod common;
use common::*;
use nu_opt_large_unconstrained::Method::*;
use nu_opt_large_unconstrained::*;
use std::cell::RefCell;

fn opts(m: Method) -> Options {
    Options { method: m, ..Options::default() }
}
fn go(p: &mut dyn Problem, x0: &[f64], b: Option<&Bounds>, o: &Options) -> Report {
    minimize(p, x0, b, o, Hooks::default()).unwrap()
}
fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs(), "{a:e} is not {b:e}");
}
fn norm(v: &[f64]) -> f64 {
    v.iter().map(|x| x * x).sum::<f64>().sqrt()
}
fn times(b: &[f64]) -> impl FnMut(&[f64], &mut [f64]) -> bool + '_ {
    move |v, o| {
        o.iter_mut().zip(b.chunks_exact(v.len())).for_each(|(o, r)| *o = r.iter().zip(v).map(|(a, b)| a * b).sum());
        true
    }
}
/// g'x + x'Ax/2, with the matrix, with products or with neither.
fn quad(a: &[f64], g: &[f64], products: bool, matrix: bool) -> Quad {
    Quad { a: a.to_vec(), b: g.iter().map(|v| -v).collect(), products, matrix }
}
/// n = 1: value and slope.
struct F1<F: FnMut(f64) -> (f64, f64)>(F);
impl<F: FnMut(f64) -> (f64, f64)> Problem for F1<F> {
    fn dim(&self) -> usize {
        1
    }
    fn value(&mut self, x: &[f64]) -> f64 {
        (self.0)(x[0]).0
    }
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        g[0] = (self.0)(x[0]).1;
    }
}

/// Every default that SPEC.md lists.
#[test]
fn defaults() {
    let want = Options {
        method: Lbfgs,
        gtol: 1e-5,
        ftol: 0.0,
        xtol: 0.0,
        max_iterations: 15000,
        max_evaluations: 50000,
        noise: 1e-13,
        c1: 1e-4,
        c2: None,
        max_step: f64::INFINITY,
        memory: 10,
        initial_radius: None,
        max_radius: 1e100,
        x_limit: 1e50,
        check_gradient: false,
        check_components: 1000,
        second_check: SecondCheck::Auto,
        second_steps: 60,
        inner_steps: None,
        keep_log: false,
        max_doubles: usize::MAX,
        warm: None,
    };
    assert_eq!(Options::default(), want);
    let (s, l) = (SubOptions::default(), LanczosOptions::default());
    assert_eq!((s.gap_rtol, s.hint, s.cancel.is_none()), (0.0, 0.0, true));
    assert_eq!((l.tol, l.max_steps, l.restart, l.max_doubles, l.cancel.is_none()), (1e-10, 300, true, usize::MAX, true));
}

/// `max_doubles`: what each method counts, to the last number, and that the matrix of `hessian` isn't counted where H v is used.
#[test]
fn memory_limit() {
    let n = 40;
    let mut a = vec![0.0; n * n];
    (0..n).for_each(|i| a[i * n + i] = 1.0);
    let run = |m, max_doubles| minimize(&mut quad(&a, &vec![-1.0; n], false, true), &vec![0.0; n], None, &Options { max_doubles, ..opts(m) }, Hooks::default());
    for (m, need) in [
        (TrustExact, 6 * n * n),
        (TrustDogleg, 6 * n * n),
        (Bfgs, n * n),
        (Lbfgs, 28 * n),
        (LbfgsB, 32 * n),
        // (these five hold the 1600 numbers of the matrix all the same)
        (TrustSteihaug, 16 * n),
        (TrustLanczos, 16 * n),
        (Cubic, 16 * n),
        (NewtonCg, 16 * n),
        (ProjectedNewton, 16 * n),
        (CgHagerZhang, 16 * n),
        (CgPolakRibiere, 16 * n),
    ] {
        assert_eq!(run(m, need - 1), Err(Error::TooLarge), "{m:?}");
        assert_eq!(run(m, need).unwrap().status, Status::GradientSmall, "{m:?}");
    }
    // `Cubic` factorises if 6 n^2 numbers are allowed, else it uses products
    assert_eq!(run(Cubic, 6 * n * n).unwrap().counts.hv, 0);
    assert!(run(Cubic, 6 * n * n - 1).unwrap().counts.hv > 0);
}

/// Data of extreme ratios: what SPEC.md says about `trs_steihaug` and `trs_dogleg`. By hand: B < 0, so p = -D and the value is -|B| D^2 / 2.
#[test]
fn extreme_ratios() {
    let run = |b: f64, g: f64, d: f64| trs_steihaug(&mut |v, o| { o[0] = b * v[0]; true }, &[g], d, 1e-10, 9, None);
    for (b, g, d, value) in [(-1.0, 1e-5, 1e150, -5e299), (-1.0, 1e-100, 1e50, -5e99), (-1.0, 1e-6, 1e153, -5e305), (-1e59, 2e-41, 2e61, -2e181), (-1.0, 1e-300, 1.0, -0.5)] {
        let s = run(b, g, d).unwrap();
        near(s.p[0], -d, 1e-15);
        assert_eq!(s.kind, SubKind::NegativeCurvature);
        if b.abs() * d / g < 1e157 {
            near(s.value, value, 1e-14);
        } else {
            // the known limit
            assert!(s.value == f64::NEG_INFINITY || (s.value / value - 1.0).abs() < 1e-14, "{s:?}");
        }
        near(trs_exact(&[b], &[g], d, &SubOptions::default()).unwrap().value, value, 1e-14);
    }
    // the product with a vector whose entry is 1.9 overflows; with 1 it doesn't
    assert_eq!(run(1e308, 1.9, 1.0), Err(Error::NonFiniteInput));
    near(run(1e308, 1.0, 1.0).unwrap().p[0], -1e-308, 1e-14);
    // entries more than 1e307 apart: the dogleg's point is right (-g/b in the first variable, to 1e-300), its value may be NaN
    let b = [1.175571492617749, -0.37195930678200995, -0.37195930678200995, f64::MAX];
    let s = trs_dogleg(&b, &[0.8343748775924569, 0.0], 0.7719563745082247).unwrap().unwrap();
    near(s.p[0], -0.8343748775924569 / 1.175571492617749, 1e-15);
    near(s.value.max(-0.5 * 0.8343748775924569 * 0.8343748775924569 / 1.175571492617749), -0.29610, 1e-4);
}

/// The certificate of a rough answer, and of p = 0 where the entries lie too far apart.
#[test]
fn certificates() {
    let (b, g) = ([1.0, 2.0, 0.0, 2.0, -3.0, 1.0, 0.0, 1.0, 2.0], [1.0, 1.0, -1.0]);
    for gap_rtol in [0.01, 0.05] {
        let s = trs_exact(&b, &g, 2.0, &SubOptions { gap_rtol, ..SubOptions::default() }).unwrap();
        let c = s.certificate.unwrap();
        // least value: tests/fixed.rs. The residual isn't small, the gap is what certifies p
        assert!(c.residual > 0.01 && s.value + 9.5594079077034910 <= c.gap && c.gap <= gap_rtol * 9.56, "{s:?}");
    }
    // one factorisation, for mu = 6: the gap is the value less the bound for that mu (reference)
    let s = trs_exact(&b, &g, 2.0, &SubOptions { gap_rtol: 0.9, hint: 6.0, cancel: None }).unwrap();
    let c = s.certificate.unwrap();
    assert_eq!((s.work, s.mu, c.psd_shift), (1, 6.0, 6.0));
    near(c.gap, s.value + 12.286821705426356589, 1e-13);
    // p = 0: the residual is |g| and the complementarity mu D
    let s = trs_exact(&[1e160, -1e-100, -1e-100, -1e-8], &[-3.7, -1e8], 1e8, &SubOptions::default()).unwrap();
    let c = s.certificate.unwrap();
    assert!(s.p == [0.0, 0.0] && s.mu > 0.0 && c.gap > 0.0, "{s:?}");
    near(c.complementarity, s.mu * 1e8, 1e-14);
    near(c.residual, 1e8, 1e-14);
}

/// Where f isn't finite: 4 and 1 are cut to a quarter, then the trials go half-way to the last bad one. By hand.
#[test]
fn half_way_to_a_barrier() {
    let mut seen = Vec::new();
    let mut phi = |a: f64| {
        seen.push(a);
        if a < 1.0 { (-a, -1.0) } else { (f64::NAN, f64::NAN) }
    };
    let r = line_search(&mut phi, 0.0, -1.0, 4.0, f64::INFINITY, 1e-4, 0.1, 0.0, 5).unwrap();
    assert_eq!((r.kind, r.alpha), (Some(StepKind::Decrease), 0.8125));
    assert_eq!(seen, [4.0, 1.0, 0.25, 0.625, 0.8125]);
}

/// Hager and Zhang's beta cut off at -1 / (|d| min(0.01, |g|)). f falls by 1 at each new point, and the gradient there is chosen
/// orthogonal to the step, of length 1, 100, 50, so that every first trial is taken. By hand: d_0 = (1, 0), beta_0 = 100^2,
/// d_1 = (1e4, -100), beta_1 = (|g_2|^2 - g_1'g_2) / 1e4 = -0.25 before the cut.
#[test]
fn hager_zhang_cut() {
    struct Script {
        points: Vec<([f64; 2], [f64; 2])>,
    }
    impl Script {
        fn at(&mut self, x: &[f64]) -> (f64, [f64; 2]) {
            if let Some(k) = self.points.iter().position(|p| p.0 == x) {
                return (-(k as f64), self.points[k].1);
            }
            let (last, k) = (self.points[self.points.len() - 1], self.points.len());
            let s = [x[0] - last.0[0], x[1] - last.0[1]];
            let size = [1.0, 100.0, 50.0, 1.0][k.min(3)] / s[0].hypot(s[1]);
            self.points.push(([x[0], x[1]], [-s[1] * size, s[0] * size]));
            (-(k as f64), self.points[k].1)
        }
    }
    impl Problem for Script {
        fn dim(&self) -> usize {
            2
        }
        fn value(&mut self, x: &[f64]) -> f64 {
            self.at(x).0
        }
        fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
            g.copy_from_slice(&self.at(x).1);
        }
    }
    let mut p = Script { points: vec![([0.0; 2], [-1.0, 0.0])] };
    let o = Options { max_iterations: 3, second_check: SecondCheck::Never, ..opts(CgHagerZhang) };
    assert_eq!(go(&mut p, &[0.0; 2], None, &o).iterations, 3);
    let (d1, g2) = ([1e4, -100.0], p.points[2].1);
    near(g2[0] * d1[0], -g2[1] * d1[1], 1e-10);
    let beta = -1.0 / (norm(&d1) * 0.01);
    let d2 = [beta * d1[0] - g2[0], beta * d1[1] - g2[1]];
    let s = [p.points[3].0[0] - p.points[2].0[0], p.points[3].0[1] - p.points[2].0[1]];
    near(s[0] / s[1], d2[0] / d2[1], 1e-9);
}

/// By hand: a very good step inside the ball leaves the radius as it is; one on the boundary doubles it.
#[test]
fn radius_after_an_inner_step() {
    for m in [TrustExact, TrustSteihaug, TrustLanczos, TrustDogleg] {
        for (x0, radius) in [(0.7, 1.0), (1.0, 2.0), (0.98, 1.0)] {
            let r = go(&mut quad(&[1.0], &[0.0], false, true), &[x0], None, &opts(m));
            assert_eq!((r.status, r.x[0], r.iterations, r.warm.radius), (Status::GradientSmall, 0.0, 1, Some(radius)), "{m:?} {x0}");
        }
    }
}

/// The inner iterations stop at 0.1 |g| (`NewtonCg` and `ProjectedNewton`: 0.5 |g|). H = diag(1, 2), g = (1, 1). By hand: after one step
/// the residual is |g| / 3, after two it is 0. One more product finds out that there are products.
#[test]
fn inner_steps_taken() {
    for (m, hv) in [(TrustSteihaug, 3), (TrustLanczos, 3), (NewtonCg, 2), (ProjectedNewton, 2)] {
        let o = Options { max_iterations: 1, initial_radius: Some(10.0), second_check: SecondCheck::Never, ..opts(m) };
        let r = go(&mut quad(&[1.0, 0.0, 0.0, 2.0], &[1.0, 1.0], true, false), &[0.0; 2], None, &o);
        let (want, tol) = if hv == 3 { ([-1.0, -0.5], 1e-14) } else { ([-2.0 / 3.0, -2.0 / 3.0], 1e-14) };
        assert_eq!((r.counts.hv, r.iterations), (hv, 1), "{m:?}");
        assert!(r.x.iter().zip(want).all(|(a, b)| (a - b).abs() < tol), "{m:?} {:?}", r.x);
    }
}

/// One step of `TrustExact` comes within 0.01 of the model's least value, one of `Cubic` within 0.001 (reference).
#[test]
fn accuracy_of_the_model_step() {
    let o = |m| Options { max_iterations: 1, second_check: SecondCheck::Never, ..opts(m) };
    let r = go(&mut quad(&[2.0, -4.0, -4.0, 1.0], &[-6.0, 6.0], false, true), &[0.0; 2], None, &o(TrustExact));
    let least = -5.852695485511502277;
    assert!(r.iterations == 1 && r.f >= least - 1e-13 && r.f <= 0.99 * least, "{}", r.f);
    let warm = Some(WarmStart { sigma: Some(0.5), ..WarmStart::default() });
    let r = go(&mut quad(&[6.0, -1.0, -1.0, 6.0], &[4.0, 3.0], false, true), &[0.0; 2], None, &Options { warm, ..o(Cubic) });
    let (model, least) = (r.f + 0.5 / 3.0 * norm(&r.x).powi(3), -2.3419771859464840661);
    assert!(r.iterations == 1 && model >= least - 1e-13 && model <= 0.999 * least, "{model}");
}

/// Which variables `ProjectedNewton` treats as near a bound: up to 1e-3 and up to a quarter of the box. (x - c)^2 / 2 + (y - 2)^2 / 2
/// from (x_0, 0), where c < x_0. By hand: a free x goes to c in one Newton step; a near one moves by 10 t |g_1|, 10 t = 1 / |g| = 1/2.
#[test]
fn near_a_bound() {
    for (width, x0, c, near_it) in [(1.0, 9e-4, 5e-4, true), (1.0, 5e-3, 3e-3, false), (2e-3, 4e-4, 2e-4, true), (2e-3, 8e-4, 6e-4, false)] {
        for upper in [false, true] {
            // the same at the upper bound
            let at = |t: f64| if upper { width - t } else { t };
            let b = Bounds { lower: vec![0.0, -9.0], upper: vec![width, 9.0] };
            let o = Options { max_iterations: 1, second_check: SecondCheck::Never, ..opts(ProjectedNewton) };
            let r = go(&mut quad(&[1.0, 0.0, 0.0, 1.0], &[-at(c), -2.0], true, false), &[at(x0), 0.0], Some(&b), &o);
            let g = x0 - c;
            let want = if near_it { x0 - g / g.hypot(2.0) } else { c };
            assert!((r.x[0] - at(want)).abs() < 1e-13 && (r.x[1] - 2.0).abs() < 1e-13, "{width} {x0} {upper} {:?}", r.x);
        }
    }
}

/// The trials of `ProjectedNewton`, by hand. f = -x from 0 shows no curvature: the direction has the length 1000, doubled while f falls;
/// where f isn't finite a step is cut to a quarter.
#[test]
fn projected_newton_trials() {
    let trials = |wall: f64| {
        let mut seen = Vec::new();
        let mut p = F1(|x| {
            // (value and slope are asked for apart, and the products are differences)
            if x > 1.0 || x > wall { seen.push(x) }
            (if x < wall { -x } else { f64::NAN }, -1.0)
        });
        let o = Options { max_evaluations: 4, second_check: SecondCheck::Never, ..opts(ProjectedNewton) };
        go(&mut p, &[0.0], None, &o);
        seen.truncate(3);
        seen
    };
    assert_eq!(trials(f64::INFINITY), [1000.0, 2000.0, 4000.0]);
    assert_eq!(trials(1.0), [1000.0, 250.0, 62.5]);
    // a variable near its bound counts in the decrease asked for, condition (37): slope 1000 from 5e-4 to the bound 0 promises 0.5.
    // c1 = 0.1 asks for 0.05, f falls by 0.005 there: refused, and the next trial is half as long
    let mut p = F1(|x| (if x == 5e-4 { 1.0 } else if x == 0.0 { 0.995 } else { 0.0 }, 1000.0));
    let b = Bounds { lower: vec![0.0], upper: vec![1.0] };
    for (c1, x) in [(0.1, 2.5e-4), (0.009, 0.0)] {
        let o = Options { c1, max_iterations: 1, second_check: SecondCheck::Never, ..opts(ProjectedNewton) };
        assert_eq!(go(&mut p, &[5e-4], Some(&b), &o).x[0], x);
    }
}

const UNIT: f64 = 1048576.0;

/// The results of both checks are in the caller's units, here with f of size 2^20.
#[test]
fn checks_in_the_units_of_f() {
    // the gradient check of tests/fixed.rs: 6.6 for 6
    let o = Options { check_gradient: true, ..opts(Lbfgs) };
    let r = go(&mut F1(|x| (UNIT * x * x, UNIT * 2.2 * x)), &[3.0], None, &o);
    let c = r.gradient_check.unwrap();
    assert_eq!((r.status, c.ok, c.checked, c.worst, r.counts.check_f % 4), (Status::WrongGradient, false, 1, 0, 0));
    near(c.given, 6.6 * UNIT, 1e-15);
    near(c.difference, 6.0 * UNIT, 1e-9);
    near(c.tolerance, 6.6022001383629339e-6 * UNIT, 1e-3);
    // H = 2 I: every unit vector q has |H q| = 2; the factor is 1e-7, and 1e-6 for differences of gradients
    for (products, second_check, factor, tol) in [(true, SecondCheck::Auto, 1e-7, 1e-14), (false, SecondCheck::Always, 1e-6, 1e-6)] {
        let a = [2.0 * UNIT, 0.0, 0.0, 2.0 * UNIT];
        let r = go(&mut quad(&a, &[-UNIT, UNIT], products, false), &[0.0; 2], None, &Options { gtol: 1e-3, second_check, ..opts(Lbfgs) });
        assert_eq!((r.second.verdict, r.hv_by_differences), (Verdict::Minimum, !products));
        near(r.second.lambda, 2.0 * UNIT, 1e-6);
        near(r.second.tolerance, factor * 2.0 * UNIT, tol);
    }
    // one step of the iteration: lambda = v'Hv and |H v - lambda v| for the vector returned, H = diag(2, 6)
    let a = [2.0 * UNIT, 0.0, 0.0, 6.0 * UNIT];
    let r = go(&mut quad(&a, &[-UNIT, UNIT], true, false), &[0.0; 2], None, &Options { gtol: 1e-3, second_steps: 1, ..opts(Lbfgs) });
    let (s, v) = (&r.second, &r.second.direction);
    let l = UNIT * (2.0 * v[0] * v[0] + 6.0 * v[1] * v[1]);
    assert_eq!((s.steps, r.counts.check_hv), (1, 2));
    near(s.lambda, l, 1e-14);
    near(s.residual, (2.0 * UNIT - l).abs() * v[0].abs() / v[1].abs(), 1e-12);
    near(s.tolerance, 1e-7 * UNIT * (4.0 * v[0] * v[0] + 36.0 * v[1] * v[1]).sqrt(), 1e-14);
}

/// `Report::warm` in the caller's units: y = A s for the pairs, H y = s for the BFGS matrix, and the cubic weight. By hand.
#[test]
fn warm_parts() {
    let a = [4.0, 1.0, 0.0, 1.0, 3.0, 1.0, 0.0, 1.0, 2.0].map(|v| v * UNIT);
    let b = [-3.0 * UNIT, UNIT, -UNIT];
    for m in [Lbfgs, LbfgsB, Bfgs] {
        let mut xs = vec![vec![0.0; 3]];
        let mut cb = |i: &Iterate| {
            xs.push(i.x.to_vec());
            i.iteration < 3
        };
        let o = Options { gtol: 0.0, memory: 2, ..opts(m) };
        let r = minimize(&mut quad(&a, &b, false, false), &[0.0; 3], None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        assert_eq!((r.status, r.iterations, r.warm.radius, r.warm.sigma), (Status::Stopped, 3, None, None));
        let step = |k: usize| -> Vec<f64> { (0..3).map(|i| xs[k + 1][i] - xs[k][i]).collect() };
        let mut y = vec![0.0; 3];
        if m == Bfgs {
            let (s, h) = (step(2), r.warm.inverse.unwrap());
            times(&a)(&s, &mut y);
            let mut hy = vec![0.0; 3];
            times(&h)(&y, &mut hy);
            assert!(hy.iter().zip(&s).all(|(u, v)| (u - v).abs() < 1e-12 * norm(&s)), "{hy:?} {s:?}");
            continue;
        }
        // the last two pairs, the older one first
        assert_eq!((r.warm.pairs.len(), r.warm.inverse), (2, None));
        for (k, (s, w)) in r.warm.pairs.iter().enumerate() {
            assert_eq!(*s, step(k + 1), "{m:?}");
            times(&a)(s, &mut y);
            assert!(w.iter().zip(&y).all(|(u, v)| (u - v).abs() < 1e-9 * norm(&y)), "{m:?} {w:?} {y:?}");
        }
    }
    // f = -c x from 0: sigma = c / 10, the ratio is 3/2, so sigma is halved
    let r = go(&mut quad(&[0.0], &[-UNIT], false, true), &[0.0], None, &Options { max_iterations: 1, ..opts(Cubic) });
    near(r.warm.sigma.unwrap(), 0.05 * UNIT, 1e-14);
    near(r.x[0], 10f64.sqrt(), 1e-14);
    // a radius that can't move x is an honest failure at the start
    for m in [TrustExact, TrustSteihaug, TrustLanczos, TrustDogleg, Cubic] {
        let warm = Some(WarmStart { radius: Some(1e-300), sigma: Some(1e300), ..WarmStart::default() });
        let r = go(&mut quad(&[2.0], &[0.0], false, true), &[1.0], None, &Options { warm, ..opts(m) });
        assert_eq!((r.status, r.x[0], r.iterations), (Status::LineSearchFailed, 1.0, 0), "{m:?}");
    }
}

/// `memory`, `c1` and `noise` in runs, and what a callback sees.
#[test]
fn options_in_runs() {
    // ten pairs by default
    let mut p = trigonometric(20);
    let x0 = p.x0.clone();
    for (memory, pairs) in [(None, 10), (Some(3), 3)] {
        for m in [Lbfgs, LbfgsB] {
            let o = Options { memory: memory.unwrap_or(Options::default().memory), gtol: 0.0, max_iterations: 14, ..opts(m) };
            assert_eq!(go(&mut p, &x0, None, &o).warm.pairs.len(), pairs, "{m:?}");
        }
    }
    // x^2 from 0.55: the first trial is -0.45 with |slope| = 0.9 <= 0.9 * 1.1 and the decrease 0.1. c1 = 0.1 asks for 0.11
    for (c1, taken) in [(0.09, true), (0.1, false)] {
        let seen = RefCell::new(Vec::new());
        let mut cb = |i: &Iterate| {
            seen.borrow_mut().push((i.iteration, i.x[0], i.f, i.pg_norm));
            false
        };
        let o = Options { c1, ..opts(Lbfgs) };
        let r = minimize(&mut F1(|x| (x * x, 2.0 * x)), &[0.55], None, &o, Hooks { callback: Some(&mut cb), cancel: None }).unwrap();
        let (k, x, f, pg) = seen.borrow()[0];
        assert!(k == 1 && ((x + 0.45).abs() < 1e-15) == taken && f == x * x && pg == 2.0 * x.abs(), "{c1} {x}");
        assert_eq!((r.x[0], r.f, r.pg_norm), (x, f, pg));
    }
    // f rises by 1e-7 |f| wherever one goes: rounding only if `noise` is above 1e-9
    for (noise, status) in [(1.1e-9, Status::NoProgress), (0.9e-9, Status::LineSearchFailed)] {
        for m in [Bfgs, Lbfgs, LbfgsB, CgHagerZhang, ProjectedNewton] {
            let mut p = F1(|x| (if x == 1.0 { 1.0 } else { 1.0 + 1e-7 }, -1.0));
            let o = Options { noise, check_components: 0, second_check: SecondCheck::Never, ..opts(m) };
            assert_eq!(go(&mut p, &[1.0], None, &o).status, status, "{m:?} {noise:e}");
        }
    }
}
