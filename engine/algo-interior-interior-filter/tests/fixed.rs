//! Fixed numbers for every public function, output field and option. Where they come from: "by hand" is a closed form that
//! the comment gives; "check/fixed.py" is Newton's method on the first-order conditions in 40 digits; "check/trace.py" is the
//! algorithm written a second time in 40 digits; Hock and Schittkowski's book is named where a value is theirs.
#[path = "common/trace_data.rs"]
#[allow(dead_code)]
mod data;
use nlp_interior_filter::ldl::{Inertia, LdlError, Symbolic};
use nlp_interior_filter::*;

const INF: f64 = f64::INFINITY;
/// The coefficients of `a_second_correction`: c = -1 + x + QA x^2 + QB x^3 + QC x^4 through the four values given there.
const QA: f64 = 154091.0 / 15390.0;
const QB: f64 = 2917.0 / 7695.0;
const QC: f64 = -13684.0 / 1539.0;

fn close(what: &str, got: &[f64], want: &[f64], e: f64) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (g, w) in got.iter().zip(want) {
        assert!((g - w).abs() <= e, "{what}: {got:?} for {want:?}");
    }
}
/// n variables without bounds, f and its gradient.
fn plain(n: usize, f: fn(&[f64]) -> f64, g: fn(&[f64], &mut [f64])) -> Problem<'static, ()> {
    Problem::free(n, Box::new(move |x| Ok(f(x)))).grad(Box::new(move |x, o| { g(x, o); Ok(()) }))
}
/// min f = k x with a lower side at 2, as a constraint or as a bound.
fn slope_to_2(k: f64, bound: bool) -> Problem<'static, ()> {
    let mut p: Problem<()> = Problem::free(1, Box::new(move |x| Ok(k * x[0]))).grad(Box::new(move |_, g| { g[0] = k; Ok(()) }));
    if bound {
        p.xl = vec![2.0];
        p
    } else {
        p.constraints(vec![2.0], vec![INF], Box::new(|x, c| { c[0] = x[0]; Ok(()) })).jac(None, Box::new(|_, j| { j[0] = 1.0; Ok(()) }))
    }
}
fn go(mut p: Problem<()>, x0: &[f64], o: &Options) -> Solution {
    solve(&mut p, x0, o, &mut NoHooks).unwrap()
}

fn hs71() -> Problem<'static, ()> {
    Problem::new(vec![1.0; 4], vec![5.0; 4], Box::new(|x| Ok(x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2])))
        .grad(Box::new(|x, g| { g.copy_from_slice(&[x[3] * (2.0 * x[0] + x[1] + x[2]), x[0] * x[3], x[0] * x[3] + 1.0, x[0] * (x[0] + x[1] + x[2])]); Ok(()) }))
        .constraints(vec![25.0, 40.0], vec![INF, 40.0], Box::new(|x, c| { (c[0], c[1]) = (x[0] * x[1] * x[2] * x[3], x.iter().map(|a| a * a).sum()); Ok(()) }))
        .jac(None, Box::new(|x, j| {
            j.copy_from_slice(&[x[1] * x[2] * x[3], x[0] * x[2] * x[3], x[0] * x[1] * x[3], x[0] * x[1] * x[2], 2.0 * x[0], 2.0 * x[1], 2.0 * x[2], 2.0 * x[3]]);
            Ok(())
        }))
        .hess(None, Box::new(|x, s, w, h| {
            let ((a, b, c, d), t) = ((x[0], x[1], x[2], x[3]), 2.0 * w[1]);
            h.copy_from_slice(&[2.0 * s * d + t, s * d + w[0] * c * d, t, s * d + w[0] * b * d, w[0] * a * d, t, s * (2.0 * a + b + c) + w[0] * b * c, s * a + w[0] * a * c, s * a + w[0] * a * b, t]);
            Ok(())
        }))
}
const HS71_X0: [f64; 4] = [1.0, 5.0, 5.0, 1.0];

/// `solve`, all fields. Hock and Schittkowski give f = 17.0140173; the digits here are check/fixed.py's.
#[test]
fn solution_of_hs71() {
    let s = go(hs71(), &HS71_X0, &Options { relax_c: 0.0, ..Options::default() });
    assert_eq!(s.status, Status::Converged);
    assert!((s.f - 17.0140173).abs() < 5.1e-8 + 1e-7);
    close("f", &[s.f], &[17.014017289156302], 5e-8);
    close("x", &s.x, &[1.0, 4.7429996372644171, 3.8211499841848739, 1.3794082931726724], 1e-7);
    close("c", &s.c, &[25.0, 40.0], 5e-8);
    close("y", &s.y, &[0.55229366012072683, -0.16146856677050584], 1e-7);
    close("z", &s.z, &[1.0878712286669411, 0.0, 0.0, 0.0], 1e-7);
    close("grad", &s.grad, &[14.5722755981441, 1.3794082931726724, 2.3794082931726724, 9.564149621449291], 1e-6);
    close("jac", &s.jac, &[25.0, 5.2709259776412412, 6.542533034157514, 18.12371298892179, 2.0, 9.4859992745288342, 7.6422999683697479, 2.7588165863453448], 1e-6);
    close("hess", &s.hess, &[
        3.0817537198863565, -1.531690707244229, -2.2339912227229453, 0.55453783982011771,
        -1.531690707244229, 0.32293713354101167, -0.76183845503721985, -1.1103969106357214,
        -2.2339912227229453, -0.76183845503721985, 0.32293713354101167, -1.6195286296160446,
        0.55453783982011771, -1.1103969106357214, -1.6195286296160446, 0.32293713354101167], 1e-6);
    assert_eq!(s.second_order, Some(true));
    let b = s.best_feasible.unwrap();
    assert!(b.violation <= 1e-6 && (b.f - 17.014017289156302).abs() < 3e-5);
}

/// The run of check/trace.py seen from outside: 8 full steps, so 9 points; mu after 0.1, 0.02 is mu^1.5 each time.
#[test]
fn counts_and_run_of_hs71() {
    let s = go(hs71(), &HS71_X0, &Options::default());
    let c = s.counts;
    println!("{c:?}");
    assert_eq!((s.status, c.iterations, c.restoration_iterations), (Status::Converged, 8, 0));
    assert_eq!((c.f, c.c, c.grad, c.jac), (9, 9, 9, 9));
    // one Hessian per step, one for `second_order`, one for the returned matrix
    assert_eq!(c.hess, 10);
    // one factorisation for the first multipliers, one per step, two for `second_order`
    assert_eq!(c.factor, 11);
    // the same but for one of `second_order`, and the refinements
    assert!(c.solve >= 10 && c.solve <= 60, "{}", c.solve);
    assert!((s.mu / 2.5059035596800592e-9 - 1.0).abs() < 1e-10);
    let (l, m) = (data::HS71[8].0, data::HS71[7].0);
    close("last_step", &[s.last_step], &[l.iter().zip(m).map(|(a, b)| (a - b) * (a - b)).sum::<f64>().sqrt()], 1e-11);
    close("x", &s.x, l, 1e-11);
}

/// By hand: min 200 a + 2 b with 0.001 a >= 0.001, 1000 b = 3000. Largest entries at most 100: f times 1/2, rows times 1 and
/// 1/10. y = (2e5, 0.002), scaled 1e5 and 0.01; s_d = (1e5 + 0.01) / 4 / 100, s_c = 1e5 / 3 / 100 (one side with a slack, two x).
#[test]
fn scales_of_the_report() {
    let p = || plain(2, |x| 200.0 * x[0] + 2.0 * x[1], |_, g| (g[0], g[1]) = (200.0, 2.0))
        .constraints(vec![0.001, 3000.0], vec![INF, 3000.0], Box::new(|x, c| { (c[0], c[1]) = (0.001 * x[0], 1000.0 * x[1]); Ok(()) }))
        .jac(None, Box::new(|_, j| { j.copy_from_slice(&[0.001, 0.0, 0.0, 1000.0]); Ok(()) }));
    let s = go(p(), &[5.0, 1.0], &Options { relax_c: 0.0, compl_tol: 1e-2, dual_tol: 1e-2, ..Options::default() });
    let r = &s.report;
    assert_eq!(s.status, Status::Converged, "{r:?}");
    close("x", &s.x, &[1.0, 3.0], 1e-6);
    assert!((s.y[0] / 2e5 - 1.0).abs() < 1e-7 && (s.y[1] - 0.002).abs() < 1e-6, "{:?}", s.y);
    assert_eq!((r.f_scale, &r.c_scale[..]), (0.5, &[1.0, 0.1][..]));
    assert!((r.dual_scale / 250.000025 - 1.0).abs() < 1e-6 && (r.compl_scale / 333.3333333333 - 1.0).abs() < 1e-6, "{r:?}");
    assert!(r.violation <= 1e-6 && r.scaled_error <= 1e-8 && r.dual_infeasibility <= 1e-2 && r.complementarity <= 1e-2);
    // no scaling; and to entries of at most 10
    let s = go(p(), &[5.0, 1.0], &Options { scale_max: 0.0, ..Options::default() });
    assert_eq!((s.report.f_scale, &s.report.c_scale[..]), (1.0, &[1.0, 1.0][..]));
    let s = go(p(), &[5.0, 1.0], &Options { scale_max: 10.0, max_iter: 0, ..Options::default() });
    assert_eq!((s.status, s.report.f_scale, &s.report.c_scale[..]), (Status::IterationLimit, 0.05, &[1.0, 0.01][..]));
    // at the start x = (5, 1), y and z from the first estimate: violation 2000 of the second row
    assert_eq!((s.report.violation, &s.c[..], s.f, &s.grad[..], &s.jac[..]), (2000.0, &[0.005, 1000.0][..], 1002.0, &[200.0, 2.0][..], &[0.001, 0.0, 0.0, 1000.0][..]));
}

/// By hand: min 3 x, x >= 2: x = 2 minus the relaxation r (relative to 2, at most viol_tol / 2), multiplier 3, plus mu / 3.
#[test]
fn relaxation_and_the_violated_side() {
    for (relax, viol_tol, r) in [(0.0, 1e-3, 0.0), (1e-4, 1e-3, 2e-4), (1e-4, 1e-6, 5e-7)] {
        for bound in [false, true] {
            let o = Options { viol_tol, relax_c: if bound { 0.0 } else { relax }, relax_x: if bound { relax } else { 0.0 }, ..Options::default() };
            let s = go(slope_to_2(3.0, bound), &[7.0], &o);
            assert_eq!(s.status, Status::Converged, "{s:?}");
            close("x, f, violation", &[s.x[0], s.f, s.report.violation], &[2.0 - r, 6.0 - 3.0 * r, r], 1e-8);
            close("multiplier", if bound { &s.z } else { &s.y }, &[3.0], 1e-6);
            assert!(s.report.complementarity <= 1e-8);
            // counted in full: 3 r, which is too much for tol
            let s = go(slope_to_2(3.0, bound), &[7.0], &Options { strict_compl: true, compl_tol: 1e-2, ..o });
            assert_eq!(s.status, if r == 0.0 { Status::Converged } else { Status::Stalled });
            close("complementarity", &[s.report.complementarity], &[3.0 * r], 2e-8);
        }
    }
}

/// Each tolerance alone: the run goes on until its own measure is met, and stops earlier where it is loose.
#[test]
fn tolerances() {
    let loose = Options { tol: 0.03, viol_tol: 1e3, dual_tol: 1e3, compl_tol: 1e3, relax_c: 1e-12, ..Options::default() };
    // the first errors below 0.03 and 0.001 in check/trace.py's HS71 are in iterations 4 (0.02198) and 6 (0.000423)
    assert_eq!(go(hs71(), &HS71_X0, &loose).counts.iterations, 4);
    assert_eq!(go(hs71(), &HS71_X0, &Options { tol: 1e-3, ..loose.clone() }).counts.iterations, 6);
    let all = |s: &Solution| [s.report.violation, s.report.dual_infeasibility, s.report.complementarity];
    let early = go(hs71(), &HS71_X0, &loose);
    for k in 0..3 {
        let t = 1e-4;
        assert!(all(&early)[k] > t, "{early:?}");
        let mut o = loose.clone();
        *[&mut o.viol_tol, &mut o.dual_tol, &mut o.compl_tol][k] = t;
        let s = go(hs71(), &HS71_X0, &o);
        assert!(s.status == Status::Converged && all(&s)[k] <= t && s.counts.iterations > 4, "{k}: {s:?}");
    }
}

#[test]
fn limits() {
    // max_iter: the third iterate of check/trace.py
    let s = go(hs71(), &HS71_X0, &Options { max_iter: 3, ..Options::default() });
    assert_eq!((s.status, s.counts.iterations), (Status::IterationLimit, 3));
    close("x", &s.x, data::HS71[3].0, 1e-11);
    // max_evals, one call per step
    let s = go(hs71(), &HS71_X0, &Options { max_evals: 4, ..Options::default() });
    assert_eq!((s.status, s.counts.f, s.counts.iterations), (Status::EvaluationLimit, 4, 3));
    // mu0: as given, then min(mu / 5, mu^1.5) where the start is good enough for the first
    for (mu0, second) in [(0.3, 0.06), (1e-3, 3.1622776601683793e-5)] {
        let mut mu = vec![];
        let mut h = WithHooks { cancel: || false, iterate: |i: &IterInfo| { if mu.last() != Some(&i.mu) { mu.push(i.mu) } false } };
        solve(&mut hs71(), &HS71_X0, &Options { mu0, ..Options::default() }, &mut h).unwrap();
        assert!(mu[0] == mu0 && (mu[1] / second - 1.0).abs() < 1e-12, "{mu:?}");
    }
    // objective_limit and diverge: f = -x runs away
    let away = || plain(1, |x| -x[0], |_, g| g[0] = -1.0);
    let s = go(away(), &[0.0], &Options { objective_limit: -50.0, ..Options::default() });
    assert!(s.status == Status::ObjectiveLimit && s.f <= -50.0 && s.f == -s.x[0], "{s:?}");
    let s = go(away(), &[0.0], &Options { diverge: 1e4, ..Options::default() });
    assert!(s.status == Status::Diverging && s.x[0] > 1e4 && s.x[0] < 1e12, "{s:?}");
    // step_tol: every step is short, so the run ends after the first five in a row with the mu of the step before them
    let mut mu = vec![];
    let mut h = WithHooks { cancel: || false, iterate: |i: &IterInfo| { mu.push(i.mu); false } };
    let s = solve(&mut plain(1, |x| x[0].powi(4), |x, g| g[0] = 4.0 * x[0].powi(3)), &[3.0], &Options { step_tol: 1e9, ..Options::default() }, &mut h).unwrap();
    mu.push(s.mu);
    let first = mu.windows(6).position(|w| w.iter().all(|m| *m == w[0])).unwrap();
    assert_eq!((s.status, s.counts.iterations), (Status::Stalled, first + 5), "{mu:?}");
    let e = solve(&mut hs71(), &HS71_X0, &Options { max_factor: 20, ..Options::default() }, &mut NoHooks).unwrap_err();
    assert_eq!(e, Error::TooLarge);
}

/// The ends that aren't a solution.
#[test]
fn other_ends_and_errors() {
    // x^2 + 1 <= 0, by hand: least violation 1 at 0, y = -1 there and z = 0, certificate exact to 1e-6
    let mut p = plain(1, |x| x[0], |_, g| g[0] = 1.0).constraints(vec![-INF], vec![0.0], Box::new(|x, c| { c[0] = x[0] * x[0] + 1.0; Ok(()) }));
    let s = solve(&mut p, &[2.0], &Options::default(), &mut NoHooks).unwrap();
    assert_eq!((s.status, s.second_order, s.best_feasible.clone()), (Status::LocallyInfeasible, None, None));
    close("x, c, y, z, violation", &[s.x[0], s.c[0], s.y[0], s.z[0], s.report.violation], &[0.0, 1.0, -1.0, 0.0, 1.0], 1e-6);
    assert!(s.counts.restoration_iterations > 0 && s.counts.restoration_iterations < s.counts.iterations);
    // stopped by the callback, cancelled
    let mut h = WithHooks { cancel: || false, iterate: |i: &IterInfo| i.iteration == 2 };
    let s = solve(&mut hs71(), &HS71_X0, &Options::default(), &mut h).unwrap();
    assert_eq!((s.status, s.counts.iterations), (Status::Stopped, 2));
    close("x", &s.x, data::HS71[2].0, 1e-11);
    let mut h = WithHooks { cancel: || true, iterate: |_: &IterInfo| false };
    assert_eq!(solve(&mut hs71(), &HS71_X0, &Options::default(), &mut h).unwrap_err(), Error::Cancelled);
    // a Hessian that isn't finite; f not finite at the start; an error of the user's; sides that cross
    let bad = plain(1, |x| x[0] * x[0], |x, g| g[0] = 2.0 * x[0]).hess(None, Box::new(|_, _, _, h| { h[0] = f64::NAN; Ok(()) }));
    assert_eq!(go(bad, &[1.0], &Options::default()).status, Status::DerivativeFailure);
    let e = solve(&mut plain(1, |x| x[0].ln(), |x, g| g[0] = 1.0 / x[0]), &[-1.0], &Options::default(), &mut NoHooks).unwrap_err();
    assert_eq!(e, Error::NonFiniteStart("the objective"));
    let mut p: Problem<&str> = Problem::free(1, Box::new(|_| Err("mine")));
    assert_eq!(solve(&mut p, &[0.0], &Options::default(), &mut NoHooks).unwrap_err(), Error::User("mine"));
    let mut p: Problem<()> = Problem::new(vec![1.0], vec![0.0], Box::new(|x| Ok(x[0])));
    assert_eq!(solve(&mut p, &[0.0], &Options::default(), &mut NoHooks).unwrap_err(), Error::BadInput("a lower bound is above its upper bound"));
}

/// By hand: f = e^a sin b + a b^3 and c = a^2 b, cos(a b) at (0.3, 0.7). Three-point differences are right to 1e-10, inside
/// bounds and one-sided next to one; a known entry is used as given.
#[test]
fn derivatives_by_differences() {
    let (a, b) = (0.3f64, 0.7f64);
    let e = a.exp();
    let make = |xl: Vec<f64>, xu: Vec<f64>| -> Problem<()> {
        Problem::new(xl, xu, Box::new(|x| Ok(x[0].exp() * x[1].sin() + x[0] * x[1].powi(3)))).constraints(vec![-9.0; 2], vec![9.0; 2], Box::new(|x, c| { (c[0], c[1]) = (x[0] * x[0] * x[1], (x[0] * x[1]).cos()); Ok(()) }))
    };
    let start = Options { max_iter: 0, ..Options::default() };
    let grad = |a: f64, b: f64| [a.exp() * b.sin() + b.powi(3), a.exp() * b.cos() + 3.0 * a * b * b];
    let jac = |a: f64, b: f64| [2.0 * a * b, a * a, -b * (a * b).sin(), -a * (a * b).sin()];
    let s = go(make(vec![-INF; 2], vec![INF; 2]), &[a, b], &start);
    close("grad", &s.grad, &grad(a, b), 1e-10);
    close("jac", &s.jac, &jac(a, b), 1e-10);
    // (four calls for the gradient, one for f; the columns of c meet: four and one)
    assert_eq!((s.counts.f, s.counts.c, s.counts.grad, s.counts.jac), (5, 5, 0, 0));
    // sides nearer than the step 6e-6: the start is moved 1e-2 of the width inside
    let s = go(make(vec![a, b - 1e-4], vec![a + 1e-4, b]), &[a, b], &start);
    close("x", &s.x, &[a + 1e-6, b - 1e-6], 1e-15);
    close("grad", &s.grad, &grad(s.x[0], s.x[1]), 5e-10);
    close("jac", &s.jac, &jac(s.x[0], s.x[1]), 5e-10);
    let mut p = make(vec![-INF; 2], vec![INF; 2]);
    p.jac_known = vec![(1, 77.0)];
    assert_eq!(go(p, &[a, b], &start).jac[1], 77.0);
    // the Hessian by differences of f - y'c with y = 0 at a point without active constraints
    let mut p = Problem::free(2, Box::new(|x: &[f64]| Ok(x[0].exp() * x[1].sin() + x[0] * x[1].powi(3)))).grad(Box::new(move |x, g| { g.copy_from_slice(&grad(x[0], x[1])); Ok::<(), ()>(()) }));
    p.hess_pattern = Some(Pattern::new(vec![0, 0, 1], vec![0, 1, 1]));
    let s = solve(&mut p, &[a, b], &Options { hessian: HessianMode::Differences, ..start }, &mut NoHooks).unwrap();
    let cross = e * b.cos() + 3.0 * b * b;
    close("hess", &s.hess, &[e * b.sin(), cross, cross, -e * b.sin() + 6.0 * a * b], 1e-7);
}

/// By hand: min 0.01 x - k x^2 / 2 near x = 0. The multiplier is z = 0.01 and x = mu / z = 1e-8 with the last mu, tol / 10 = 1e-10.
/// A positive answer needs k < 2 z / (1000 x) = 2000. At the maximum of -x^2 there is no side near and the answer is negative.
#[test]
fn reach_of_second_order() {
    for (k, want) in [(10.0, Some(true)), (1900.0, Some(true)), (2100.0, None), (1e4, None)] {
        let mut p: Problem<()> = Problem::new(vec![0.0], vec![1e-6], Box::new(move |x| Ok(0.01 * x[0] - 0.5 * k * x[0] * x[0])))
            .grad(Box::new(move |x, g| { g[0] = 0.01 - k * x[0]; Ok(()) }))
            .hess(None, Box::new(move |_, s, _, h| { h[0] = -k * s; Ok(()) }));
        let s = solve(&mut p, &[0.0], &Options { mu0: 1e-9, tol: 1e-9, ..Options::default() }, &mut NoHooks).unwrap();
        println!("{k}: {:?} x {:?} z {:?} mu {:e} {:?}", s.status, s.x, s.z, s.mu, s.second_order);
        assert_eq!((s.status, s.second_order), (Status::Converged, want), "{k}");
        close("x", &s.x, &[1e-8], 3e-10);
    }
    let p = plain(1, |x| -x[0] * x[0], |x, g| g[0] = -2.0 * x[0]).hess(None, Box::new(|_, s, _, h| { h[0] = -2.0 * s; Ok(()) }));
    let s = go(p, &[0.0], &Options::default());
    assert_eq!((s.status, s.second_order), (Status::Converged, Some(false)));
}

/// By hand: min y with y >= -x^2 + a x and y >= -x^2 - a x has a strict local minimum at 0 (|a x| - x^2) with multipliers (1/2, 1/2)
/// and the curvature -2 in x. The gradients (-a, 1) and (a, 1) are 2 a apart: for a = 1e-6 they count as dependent, and
/// the negative curvature shows nothing.
#[test]
fn no_denial_with_dependent_gradients() {
    let a = 1e-6;
    let mut p = plain(2, |x| x[1], |_, g| (g[0], g[1]) = (0.0, 1.0))
        .constraints(vec![0.0; 2], vec![INF; 2], Box::new(move |x, c| { (c[0], c[1]) = (x[1] + x[0] * x[0] - a * x[0], x[1] + x[0] * x[0] + a * x[0]); Ok(()) }))
        .jac(None, Box::new(move |x, j| { j.copy_from_slice(&[2.0 * x[0] - a, 1.0, 2.0 * x[0] + a, 1.0]); Ok(()) }))
        .hess(None, Box::new(|_, _, w, h| { h.copy_from_slice(&[2.0 * (w[0] + w[1]), 0.0, 0.0]); Ok(()) }));
    let s = solve(&mut p, &[0.0, 1.0], &Options::default(), &mut NoHooks).unwrap();
    println!("{s:?}");
    assert_eq!((s.status, s.second_order), (Status::Converged, None));
    close("x, y", &[s.x[0], s.x[1], s.y[0], s.y[1]], &[0.0, 0.0, 0.5, 0.5], 1e-6);
}

/// By hand, one variable and one equation c = 0 from 0, where c(0) = -1, c'(0) = 1, c(1) = 3/2, c(-1/2) = 2/5, c(-9/10) = 1/10. The full
/// step goes to 1 and is refused; the correction to 1 - 3/2 = -1/2, where f isn't a number; the violation has more than
/// halved, so a second one follows, to -1/2 - 2/5 = -9/10. A quarter of the violation is left there, and it is taken.
#[test]
fn a_second_correction() {
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(if (x[0] + 0.5).abs() < 0.1 { f64::NAN } else { x[0] }))).grad(Box::new(|_, g| { g[0] = 1.0; Ok(()) }))
        .constraints(vec![0.0], vec![0.0], Box::new(|x, c| { let x = x[0]; c[0] = -1.0 + x * (1.0 + x * (QA + x * (QB + x * QC))); Ok(()) }))
        .jac(None, Box::new(|x, j| { let x = x[0]; j[0] = 1.0 + x * (2.0 * QA + x * (3.0 * QB + x * 4.0 * QC)); Ok(()) }));
    let mut seen = vec![];
    let mut h = WithHooks { cancel: || false, iterate: |i: &IterInfo| { seen.push((i.x[0], i.theta, i.step)); false } };
    let s = solve(&mut p, &[0.0], &Options { max_iter: 1, ..Options::default() }, &mut h).unwrap();
    // (the start and the three trial points)
    assert_eq!(s.counts.f, 4);
    let (x, theta, step) = seen[1];
    close("x, theta, step", &[x, theta, step], &[-0.9, 0.1, 1.0], 1e-12);
}

/// Without a Hessian: a dense matrix up to 200 free variables, above that 10 pairs; `Bfgs` is dense up to 500.
#[test]
fn which_matrix_is_used() {
    // sum of (i + 1) (x_i - 1)^2 + (x_i - 1)^4: many different curvatures
    let run = |n: usize, hessian: HessianMode| {
        let f = |x: &[f64]| x.iter().enumerate().map(|(i, x)| { let t = (x - 1.0).powi(2); (i + 1) as f64 * t + t * t }).sum();
        let g = |x: &[f64], g: &mut [f64]| g.iter_mut().zip(x).enumerate().for_each(|(i, (g, x))| *g = 2.0 * (i + 1) as f64 * (x - 1.0) + 4.0 * (x - 1.0).powi(3));
        go(plain(n, f, g), &vec![0.0; n], &Options { hessian, max_iter: 13, ..Options::default() }).x
    };
    assert_eq!(run(200, HessianMode::Auto), run(200, HessianMode::Bfgs));
    assert_ne!(run(200, HessianMode::Auto), run(200, HessianMode::LimitedBfgs(10)));
    assert_eq!(run(201, HessianMode::Auto), run(201, HessianMode::LimitedBfgs(10)));
    for pairs in [9, 11] {
        assert_ne!(run(201, HessianMode::Auto), run(201, HessianMode::LimitedBfgs(pairs)));
    }
    assert_ne!(run(201, HessianMode::Auto), run(201, HessianMode::Bfgs));
}

/// `fmincon`, all fields, by hand: the sum of (x_i - t_i)^2 with one condition for each x_i, of each kind.
/// x >= 1, t 0: lower 2. x <= 3, t 5: upper 4. 2 x <= 4, t 5: 3. 4 x = 4, t 3: 1. x^2 <= 4, t 3: 1/2. x^2 = 9, t 0: -1.
#[test]
fn fmincon_with_every_multiplier() {
    const T: [f64; 6] = [0.0, 5.0, 5.0, 3.0, 3.0, 0.0];
    let make = || {
        let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(x.iter().zip(T).map(|(x, t)| (x - t).powi(2)).sum())));
        p.grad = Some(Box::new(|x, g| { g.iter_mut().zip(x).zip(T).for_each(|((g, x), t)| *g = 2.0 * (x - t)); Ok(()) }));
        p.a = Linear::by_rows(&[0.0, 0.0, 2.0, 0.0, 0.0, 0.0], 6, &[4.0]);
        p.aeq = Linear::by_columns(&[0.0, 0.0, 0.0, 4.0, 0.0, 0.0], &[4.0]);
        p.lb = vec![1.0, -INF, -INF, -INF, -INF, -INF];
        p.ub = vec![INF, 3.0, INF, INF, INF, INF];
        p.nonlcon = Some(Nonlcon {
            nc: 1,
            nceq: 1,
            f: Box::new(|x, c, e| { (c[0], e[0]) = (x[4] * x[4] - 4.0, x[5] * x[5] - 9.0); Ok(()) }),
            grad: Some(Box::new(|x, c, e| { (c[4], e[5]) = (2.0 * x[4], 2.0 * x[5]); Ok(()) })),
        });
        p.hess = Some(Box::new(|_, l, e, h| { for i in 0..6 { h[7 * i] = 2.0; } h[28] += 2.0 * l[0]; h[35] += 2.0 * e[0]; Ok(()) }));
        p.optimality_tolerance = 1e-8;
        p
    };
    let r = fmincon(make(), &[2.0; 6], &mut NoHooks).unwrap();
    println!("{r:?}");
    let (l, o) = (&r.lambda, &r.output);
    assert_eq!((r.exitflag, o.status), (1, Status::Converged));
    assert!(o.message.starts_with("Local minimum possible"));
    close("x", &r.x, &[1.0, 3.0, 2.0, 1.0, 2.0, 3.0], 1e-7);
    close("fval", &[r.fval], &[28.0], 1e-6);
    close("grad", &r.grad, &[2.0, -4.0, -6.0, -4.0, -2.0, 6.0], 1e-6);
    close("lower", &l.lower, &[2.0, 0.0, 0.0, 0.0, 0.0, 0.0], 1e-6);
    close("upper", &l.upper, &[0.0, 4.0, 0.0, 0.0, 0.0, 0.0], 1e-6);
    close("ineqlin, eqlin, ineqnonlin, eqnonlin", &[l.ineqlin[0], l.eqlin[0], l.ineqnonlin[0], l.eqnonlin[0]], &[3.0, 1.0, 0.5, -1.0], 1e-6);
    let mut h = [0.0; 36];
    [2.0, 2.0, 2.0, 2.0, 3.0, 0.0].iter().enumerate().for_each(|(i, v)| h[7 * i] = *v);
    close("hessian", &r.hessian, &h, 1e-6);
    assert!(o.firstorderopt <= 1e-8 && o.constrviolation <= 1e-9 && o.stepsize > 0.0 && o.stepsize < 1e-3);
    assert_eq!(o.second_order, Some(true));
    assert!(o.iterations == o.counts.iterations && o.func_count == o.counts.f && o.func_count > o.iterations && o.iterations < 30);
    let b = o.bestfeasible.clone().unwrap();
    assert!((b.f - 28.0).abs() < 1e-4 && b.violation <= 1e-6 && b.x.len() == 6);
    // the options one by one
    let flag = |p| { let r = fmincon(p, &[2.0; 6], &mut NoHooks).unwrap(); (r.exitflag, r.output.status) };
    let it = o.iterations;
    let early = fmincon(Fmincon { optimality_tolerance: 1e-2, ..make() }, &[2.0; 6], &mut NoHooks).unwrap();
    assert!(early.exitflag == 1 && early.output.iterations < it && early.output.firstorderopt <= 1e-2 && early.output.firstorderopt > 1e-8);
    assert_eq!(flag(Fmincon { max_iterations: 2, ..make() }), (0, Status::IterationLimit));
    assert_eq!(flag(Fmincon { max_function_evaluations: 3, ..make() }), (0, Status::EvaluationLimit));
    assert_eq!(flag(Fmincon { objective_limit: 1e3, ..make() }), (-3, Status::ObjectiveLimit));
    assert_eq!(flag(Fmincon { step_tolerance: 1e9, optimality_tolerance: 1e-12, constraint_tolerance: 1e3, ..make() }), (2, Status::Stalled));
    // (the BFGS matrix is another one)
    let r = fmincon(Fmincon { hessian: HessianMode::Bfgs, ..make() }, &[2.0; 6], &mut NoHooks).unwrap();
    assert!(r.exitflag == 1 && r.output.second_order.is_none() && r.output.counts.hess == 0);
    // constraint_tolerance: x <= 0 and x >= 1e-4 is feasible to 1e-3 only
    for (tol, want) in [(1e-3, 2), (1e-6, -2)] {
        let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(3.0 * x[0])));
        p.a = Linear::by_rows(&[1.0, -1.0], 1, &[0.0, -1e-4]);
        p.constraint_tolerance = tol;
        let r = fmincon(p, &[1.0], &mut NoHooks).unwrap();
        assert_eq!(r.exitflag, want);
        // lambda is 0 then, so the measure is |grad f| = 3
        assert!(r.lambda.ineqlin == [0.0, 0.0] && (r.output.firstorderopt - 3.0).abs() < 1e-9 && r.hessian[0].is_nan());
    }
    let mut h = WithHooks { cancel: || false, iterate: |_: &IterInfo| true };
    assert_eq!(fmincon(make(), &[2.0; 6], &mut h).unwrap().exitflag, -1);
}

/// The measure of `fmincon` counts multiplier times distance: min 3 x, x >= 0 stopped early is x = mu / 3, so lambda x = mu.
#[test]
fn firstorderopt_has_the_complementarity() {
    let mut p: Fmincon<()> = Fmincon::new(Box::new(|x| Ok(3.0 * x[0])));
    p.grad = Some(Box::new(|_, g| { g[0] = 3.0; Ok(()) }));
    (p.lb, p.optimality_tolerance) = (vec![0.0], 1e-3);
    let r = fmincon(p, &[1.0], &mut NoHooks).unwrap();
    let product = r.lambda.lower[0] * r.x[0];
    println!("{r:?}");
    assert!(r.exitflag == 1 && product > 1e-5 && r.output.firstorderopt >= product && r.output.firstorderopt <= 1e-3);
}

/// `Problem::kept`, by hand. (x - 3)^2 + (y - 1)^2 on the unit disc: x = (3, 1)/sqrt 10 with the multiplier sqrt 10 - 1 (negative at an
/// upper side), and on x + y <= 1 from its edge: (1.5, -.5) with 3. f is never asked outside, and no iterate is there, however long the step.
#[test]
fn kept_constraints() {
    struct Inside(fn(&[f64]) -> f64);
    impl Hooks for Inside {
        fn iterate(&mut self, i: &IterInfo) -> bool {
            assert!((self.0)(&i.x) < 0.0, "{:?}", i.x);
            false
        }
    }
    let run = |c: fn(&[f64]) -> f64, slope: fn(&[f64], &mut [f64]), x0: [f64; 2], hessian: HessianMode| {
        let mut p: Problem<()> = Problem::free(2, Box::new(move |x| { assert!(c(x) < 0.0, "f at {x:?}"); Ok((x[0] - 3.0).powi(2) + (x[1] - 1.0).powi(2)) }))
            .grad(Box::new(|x, g| { (g[0], g[1]) = (2.0 * (x[0] - 3.0), 2.0 * (x[1] - 1.0)); Ok(()) }))
            .constraints(vec![-INF], vec![0.0], Box::new(move |x, v| { v[0] = c(x); Ok(()) }))
            .jac(None, Box::new(move |x, j| { slope(x, j); Ok(()) }));
        p.kept = vec![true];
        solve(&mut p, &x0, &Options { hessian, ..Options::default() }, &mut Inside(c))
    };
    let disc = |x: &[f64]| x[0] * x[0] + x[1] * x[1] - 1.0;
    let round = |x: &[f64], j: &mut [f64]| (j[0], j[1]) = (2.0 * x[0], 2.0 * x[1]);
    let line = |x: &[f64]| x[0] + x[1] - 1.0;
    let ones = |_: &[f64], j: &mut [f64]| j.fill(1.0);
    let ten = 10f64.sqrt();
    for hessian in [HessianMode::Bfgs, HessianMode::Differences] {
        for x0 in [[0.1, 0.1], [-0.7, -0.7], [0.0, 0.9999], [0.0, -0.999999]] {
            let s = run(disc, round, x0, hessian).unwrap();
            assert!(s.status == Status::Converged && s.c[0] < 0.0 && s.counts.iterations < 40, "{s:?}");
            close("x", &s.x, &[3.0 / ten, 1.0 / ten], 1e-6);
            close("y", &s.y, &[1.0 - ten], 1e-5);
        }
        let s = run(line, ones, [0.5, 0.5 - 1e-9], hessian).unwrap();
        assert!(s.status == Status::Converged && s.c[0] < 0.0);
        close("x", &s.x, &[1.5, -0.5], 1e-6);
        close("y", &s.y, &[-3.0], 1e-5);
    }
    // beside an equation: x + y = 1.2 is met on the disc, x + y = 3 nowhere, and that is found long before the limit of iterations
    for (sum, x0) in [(1.2, [-0.5, 0.5]), (1.2, [0.0, -0.99]), (3.0, [0.1, 0.1]), (3.0, [-0.7, 0.7])] {
        let mut p: Problem<()> = Problem::free(2, Box::new(move |x| { assert!(disc(x) < 0.0, "f at {x:?}"); Ok((x[0] - 3.0).powi(2) + (x[1] - 1.0).powi(2)) }))
            .constraints(vec![-INF, sum], vec![0.0, sum], Box::new(move |x, v| { (v[0], v[1]) = (disc(x), x[0] + x[1]); Ok(()) }));
        p.kept = vec![true, false];
        p.grad = Some(Box::new(|x, g| { (g[0], g[1]) = (2.0 * (x[0] - 3.0), 2.0 * (x[1] - 1.0)); Ok(()) }));
        let s = solve(&mut p, &x0, &Options { hessian: HessianMode::Bfgs, ..Options::default() }, &mut Inside(disc)).unwrap();
        assert!((s.status == Status::Converged) == (sum == 1.2) && s.counts.iterations < 500, "{s:?}");
        if sum == 1.2 {
            // (0.6 + d, 0.6 - d) with 2 d^2 = 0.28
            let d = 0.14f64.sqrt();
            close("x", &s.x, &[0.6 + d, 0.6 - d], 1e-6);
        }
    }
    // on the limit, and beyond
    for x0 in [[1.0, 0.0], [2.0, 0.0]] {
        assert!(matches!(run(disc, round, x0, HessianMode::Bfgs), Err(Error::BadInput(_))));
    }
}

/// `Options::push`: how far the start is moved off a bound. The first point where f is asked.
#[test]
fn push_of_the_start() {
    for (push, want) in [(1e-2, 0.01), (1.0, 0.01), (1e-6, 1e-6)] {
        let first = std::cell::Cell::new(None);
        let mut p: Problem<()> = Problem::new(vec![0.0], vec![INF], Box::new(|x| { first.set(first.get().or(Some(x[0]))); Ok((x[0] - 1.0).powi(2)) }));
        let s = solve(&mut p, &[0.0], &Options { push, ..Options::default() }, &mut NoHooks).unwrap();
        close("x", &s.x, &[1.0], 1e-6);
        assert_eq!(first.get(), Some(want));
    }
    let mut p: Problem<()> = Problem::free(1, Box::new(|x| Ok(x[0] * x[0])));
    assert!(matches!(solve(&mut p, &[1.0], &Options { push: 0.0, ..Options::default() }, &mut NoHooks), Err(Error::BadInput(_))));
}

/// By hand: the defaults MathWorks documents for the interior-point algorithm, and ours of `Options`.
#[test]
fn defaults() {
    let p: Fmincon<()> = Fmincon::new(Box::new(|_| Ok(0.0)));
    assert_eq!((p.optimality_tolerance, p.constraint_tolerance, p.step_tolerance, p.max_iterations, p.max_function_evaluations, p.objective_limit), (1e-6, 1e-6, 1e-10, 1000, 3000, -1e20));
    assert_eq!(p.hessian, HessianMode::Auto);
    let want = Options {
        tol: 1e-8, viol_tol: 1e-6, dual_tol: 1e-6, compl_tol: 1e-6, max_iter: 3000, max_evals: usize::MAX, mu0: 0.1, push: 1e-2, relax_c: 1e-8, relax_x: 0.0, strict_compl: false,
        scale_max: 100.0, hessian: HessianMode::Auto, objective_limit: -1e20, diverge: 1e20, step_tol: 0.0, max_factor: usize::MAX, full_hess: true,
    };
    assert_eq!(Options::default(), want);
}

/// Matrices and signs, by hand.
#[test]
fn forms_of_the_input() {
    // [1 0 3; 0 5 6]
    let want = |rows: Vec<usize>, cols: Vec<usize>, vals: Vec<f64>| Linear { pattern: Pattern::new(rows, cols), vals, rhs: vec![7.0, 8.0] };
    assert_eq!(Linear::by_rows(&[1.0, 0.0, 3.0, 0.0, 5.0, 6.0], 3, &[7.0, 8.0]), want(vec![0, 0, 1, 1], vec![0, 2, 1, 2], vec![1.0, 3.0, 5.0, 6.0]));
    assert_eq!(Linear::by_columns(&[1.0, 0.0, 0.0, 5.0, 3.0, 6.0], &[7.0, 8.0]), want(vec![0, 1, 0, 1], vec![0, 1, 2, 2], vec![1.0, 5.0, 3.0, 6.0]));
    // ui x - ci >= 0 is -ui x <= -ci
    assert_eq!(Linear::from_constr_optim(&[-1.0, 0.0, 0.0, -5.0, -3.0, -6.0], &[-7.0, -8.0]), want(vec![0, 1, 0, 1], vec![0, 1, 2, 2], vec![1.0, 5.0, 3.0, 6.0]));
    let (v, b) = trust_constr_multipliers(&[2.0, -3.0, 0.0], &[-4.0, 5.0]);
    assert_eq!((v, b), (vec![-2.0, 3.0, 0.0], vec![4.0, -5.0]));
}

/// `ldl`, by hand. Hilbert's matrix of order 3 has the inverse [9 -36 30; -36 192 -180; 30 -180 180].
#[test]
fn factorisation_of_small_matrices() {
    let tri = |n: usize| -> (Vec<usize>, Vec<usize>) { (0..n).flat_map(|i| (0..=i).map(move |j| (i, j))).unzip() };
    let run = |n: usize, v: &[f64], u: f64, b: &[f64]| {
        let (r, c) = tri(n);
        let f = Symbolic::new(n, &r, &c, &vec![false; n], 0, 1000).unwrap().factor(v, u, &mut || false).unwrap();
        let mut x = b.to_vec();
        assert!(f.solve(&mut x) && !f.solve(&mut vec![0.0; n + 1]));
        (f.inertia(), x)
    };
    let (t, x) = run(3, &[1.0, 1.0 / 2.0, 1.0 / 3.0, 1.0 / 3.0, 1.0 / 4.0, 1.0 / 5.0], 0.01, &[1.0, 2.0, 3.0]);
    assert_eq!(t, Inertia { pos: 3, neg: 0, zero: 0 });
    close("Hilbert", &x, &[27.0, -192.0, 210.0], 1e-10);
    // [0 2; 2 0] and [1 3; 3 2]: one eigenvalue of each sign; x = (5/2, 3/2) and (9/7, 4/7)
    for (v, want) in [([0.0, 2.0, 0.0], [2.5, 1.5]), ([1.0, 3.0, 2.0], [9.0 / 7.0, 4.0 / 7.0])] {
        let (t, x) = run(2, &v, 0.5, &[3.0, 5.0]);
        assert_eq!(t, Inertia { pos: 1, neg: 1, zero: 0 });
        close("2 by 2", &x, &want, 1e-14);
    }
    // the third is the sum of the first two rows (0.1 + 0.2 isn't 0.3 in doubles): a zero eigenvalue to rounding
    let (t, _) = run(3, &[0.1, 0.7, 0.2, 0.8, 0.9, 1.7], 0.01, &[0.0; 3]);
    assert_eq!(t, Inertia { pos: 1, neg: 1, zero: 1 });
    // sizes: a diagonal of 5 holds 5 numbers, a full matrix of 40 one front of 1600
    let d: Vec<usize> = (0..5).collect();
    let s = Symbolic::new(5, &d, &d, &[false; 5], 0, 1000).unwrap();
    let f = s.factor(&[2.0, -3.0, 0.0, 4.0, -5.0], 0.01, &mut || false).unwrap();
    assert_eq!((s.predicted_entries(), f.entries(), f.delayed(), f.inertia()), (5, 4, 0, Inertia { pos: 2, neg: 2, zero: 1 }));
    let (r, c) = tri(40);
    let v: Vec<f64> = r.iter().zip(&c).map(|(i, j)| if i == j { 50.0 } else { 1.0 }).collect();
    let s = Symbolic::new(40, &r, &c, &[false; 40], 0, 1600).unwrap();
    assert_eq!((s.predicted_entries(), s.peak_entries()), (1600, 1600));
    let f = s.factor(&v, 0.01, &mut || false).unwrap();
    assert_eq!((f.entries(), f.delayed(), f.inertia().pos), (1600, 0, 40));
    // 49 I + 11': the row sums are 89
    let mut x = vec![89.0; 40];
    f.solve(&mut x);
    close("49 I + 11'", &x, &[1.0; 40], 1e-13);
    assert_eq!(Symbolic::new(40, &r, &c, &[false; 40], 0, 1599).err(), Some(LdlError::TooLarge));
}

/// By hand: 10 pivots that share 5 rows with a full block of 40. One of them has the diagonal 0 and 1e-12 beside the other
/// nine: no pivot may be taken there, so it waits. 9 x 15 numbers in the first front, 41 x 41 in the second; without
/// waiting 10 x 15 and 40 x 40.
#[test]
fn a_pivot_that_waits() {
    let (mut r, mut c, mut v) = (vec![], vec![], vec![]);
    let mut add = |i: usize, j: usize, x: f64| (r.push(i), c.push(j), v.push(x));
    for i in 0..40 {
        for j in 0..=i {
            add(10 + i, 10 + j, if i == j { 100.0 } else { 1.0 });
        }
    }
    for i in 0..10 {
        for j in 0..=i {
            add(i, j, if i == 9 { if j == 9 { 0.0 } else { 1e-12 } } else if i == j { 100.0 } else { 1.0 });
        }
        for j in 0..5 {
            add(10 + j, i, 1.0);
        }
    }
    let s = Symbolic::new(50, &r, &c, &[false; 50], 0, 10_000).unwrap();
    let f = s.factor(&v, 0.01, &mut || false).unwrap();
    assert_eq!((s.predicted_entries(), f.entries(), f.delayed()), (150 + 1600, 135 + 1681, 1));
    assert_eq!(f.inertia(), Inertia { pos: 49, neg: 1, zero: 0 });
    // the right-hand side made from x = 1, 2, 3, ...
    let mut b = vec![0.0; 50];
    for ((&i, &j), v) in r.iter().zip(&c).zip(&v) {
        b[i] += v * (j + 1) as f64;
        if i != j {
            b[j] += v * (i + 1) as f64;
        }
    }
    assert!(f.solve(&mut b));
    close("x", &b, &(1..=50).map(f64::from).collect::<Vec<f64>>(), 1e-10);
}
