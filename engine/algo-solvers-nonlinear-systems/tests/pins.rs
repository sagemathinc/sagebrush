//! Fixed numbers for limits, outputs and formulas, and the known limits of the minimum test. The numbers of check/pins.py come from exact fractions
//! or 40 digits; the others follow by hand, as the comments say.
mod common;
use common::never;
use nu_opt_nonlinear_systems::*;

const ALL: [Method; 5] =
    [Method::NewtonLineSearch, Method::NewtonDogleg, Method::Broyden, Method::BroydenLimited, Method::NewtonKrylov];

/// F, and J by columns. J v is formed from J.
struct Both<F, J>(F, J);

impl<F: FnMut(&[f64], &mut [f64]), J: FnMut(&[f64], &mut [f64])> Problem for Both<F, J> {
    fn f(&mut self, x: &[f64], f: &mut [f64]) -> Result<(), EvalError> {
        (self.0)(x, f);
        Ok(())
    }
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), EvalError> {
        (self.1)(x, j);
        Ok(())
    }
    fn jv(&mut self, x: &[f64], v: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        let n = x.len();
        let mut j = vec![0.0; n * n];
        (self.1)(x, &mut j);
        (0..n).for_each(|i| out[i] = (0..n).map(|k| j[k * n + i] * v[k]).sum());
        Ok(())
    }
}

fn exact(method: Method) -> Options {
    Options { method, derivative: Derivative::User, user_jv: true, ..Options::default() }
}

#[test]
fn known_limit_a_minimum_reported_beside_a_double_zero() {
    // SPEC.md, "Beside a zero with a singular J": these runs end beside an exact zero, and the status is wrong. The test holds what the text
    // says: x and the residual are right, and the residual is below 3e-13 of the largest term of F. A cure of the status must change both
    let cases: [(fn(f64) -> f64, f64, f64, f64); 6] = [
        (|x| x * x * x - 200.0 * x * x + 10000.0 * x, 52.375, 100.0, 2e6),
        (|x| x * x * x - 2000.0 * x * x + 1e6 * x, 501.25, 1000.0, 2e9),
        (|x| x * x * x * x - 600.0 * x * x * x + 130000.0 * x * x - 1.2e7 * x + 4e8, 0.45, 100.0, 1.3e9),
        (|x| 1e6 * (x * x * x * x - 6.0 * x * x * x + 13.0 * x * x - 12.0 * x + 4.0), -2.9865, 1.0, 1.3e7),
        (|x| 1e4 + (x - 1.0) * (x - 1.0) - 1e4, 0.5, 1.0, 1e4),
        (|x| 1e6 + 1e3 * (x - 1.0) * (x - 1.0) - 1e6, 0.5, 1.0, 1e6),
    ];
    for (k, (f, start, zero, term)) in cases.into_iter().enumerate() {
        for m in &ALL[..2] {
            let mut p = from_fn(move |x: &[f64], out: &mut [f64]| out[0] = f(x[0]));
            let s = solve(&mut p, &[start], &Options { method: *m, ..Options::default() }, &mut never).unwrap();
            assert_eq!(s.status, Status::LocalMinimum, "{k} {m:?} {s:?}");
            assert!((s.x[0] / zero - 1.0).abs() < 5e-5 && s.residual > 1e-10 && s.residual < 3e-13 * term, "{k} {m:?} {s:?}");
            assert_eq!((s.residual, s.f[0]), (f(s.x[0]).abs(), f(s.x[0])));
        }
    }
    // with the exact J the constant that cancels does no harm
    for m in ALL {
        let mut p = Both(|x: &[f64], f: &mut [f64]| f[0] = 1e4 + (x[0] - 1.0) * (x[0] - 1.0) - 1e4, |x: &[f64], j: &mut [f64]| j[0] = 2.0 * (x[0] - 1.0));
        for x0 in [0.02, 0.5, 1.9] {
            assert_ne!(solve(&mut p, &[x0], &exact(m), &mut never).unwrap().status, Status::LocalMinimum, "{m:?} {x0}");
        }
    }
}

#[test]
fn known_limit_a_minimum_reported_at_a_zero_on_a_bound() {
    // 1e5 (x - z)^3 written out, on [0, z] with the exact J: x is the zero, F there is only rounding
    let z = 2.3;
    let mut p = Both(
        |x: &[f64], f: &mut [f64]| f[0] = 1e5 * (x[0] * x[0] * x[0] - 3.0 * z * x[0] * x[0] + 3.0 * z * z * x[0] - z * z * z),
        |x: &[f64], j: &mut [f64]| j[0] = 1e5 * (3.0 * x[0] * x[0] - 6.0 * z * x[0] + 3.0 * z * z),
    );
    let o = Options { lower: vec![0.0], upper: vec![z], ..exact(ALL[0]) };
    let s = solve(&mut p, &[0.1035], &o, &mut never).unwrap();
    assert!(s.status == Status::LocalMinimum && s.at_bound && s.x == [z] && s.residual > 1e-10 && s.residual < 1e-9, "{s:?}");
}

#[test]
fn known_limit_of_limited_broyden_at_a_singular_zero() {
    // ((x - y)^2, x + y - 2) has the only zero (1, 1), where J has the rank 1
    for x0 in [[0.0, 0.0], [2.0, 0.0], [3.0, 1.0], [0.5, 1.6], [-1.0, 4.0]] {
        let run = |method| {
            let mut p = from_fn(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = ((x[0] - x[1]).powi(2), x[0] + x[1] - 2.0));
            solve(&mut p, &x0, &Options { method, ..Options::default() }, &mut never).unwrap()
        };
        let s = run(Method::BroydenLimited);
        assert!(s.status == Status::StepTooSmall && s.residual > 1e-3 && s.residual < 0.2, "{x0:?} {s:?}");
        assert_eq!(run(Method::NewtonLineSearch).status, Status::Converged);
    }
}

#[test]
fn condition_estimates() {
    // check/pins.py, exact fractions: the largest of the products with the inverse is the third, the second, and the one with the vector of
    // alternating signs. The true condition number of the last matrix is 13.333333333333334: the estimate can be too small
    for (rows, c) in [
        ([[-3, 0, 0, -2], [-3, 1, 2, -3], [-2, -3, -3, -3], [-2, 3, -2, -3]], 18.26),
        ([[-2, 1, 3, 3], [3, -3, -1, -3], [0, 3, 0, 0], [2, 0, 3, -2]], 21.09090909090909),
        ([[-3, -3, 0, 3], [-3, 2, 2, 2], [-3, 3, -3, 3], [-3, 1, -2, 1]], 6.814814814814815),
    ] {
        let a = |i: usize, j: usize| f64::from(rows[i][j]);
        let mut p = Both(
            |x: &[f64], f: &mut [f64]| (0..4).for_each(|i| f[i] = 1.0 + (0..4).map(|j| a(i, j) * x[j]).sum::<f64>()),
            |_: &[f64], out: &mut [f64]| (0..16).for_each(|k| out[k] = a(k % 4, k / 4)),
        );
        for m in &ALL[..3] {
            let s = solve(&mut p, &[0.0; 4], &Options { max_iter: 0, ..exact(*m) }, &mut never).unwrap();
            assert!((s.condition.unwrap() / c - 1.0).abs() < 1e-12, "{m:?} {:?} {c}", s.condition);
        }
    }
}

#[test]
fn a_levenberg_step_in_a_permuted_band() {
    // check/pins.py, 40 digits: a singular tridiagonal matrix in another order, whose columns have different lengths
    let n = 12;
    let at = |i: usize| 5 * i % n;
    let r = [3.0, 6.0, 1.0, -2.0, 4.0, 5.0, -1.0, 2.0, 0.0, 3.0, 1.0, -4.0];
    let entry = |i: usize, j: usize| match (i, j) {
        (0, 0) => 1.0,
        (0, 1) | (1, 0) => 2.0,
        (1, 1) => 4.0,
        (1, 2) => 0.0,
        _ if i == j => (3 + i % 4) as f64,
        _ if j + 1 == i => (1 + i % 2) as f64,
        _ if i + 1 == j => -((1 + i % 3) as f64),
        _ => 0.0,
    };
    // the new number of a natural one is `at`; 5 * 5 = 25 = 1 modulo 12, so `at` is its own inverse
    let a = |i: usize, j: usize| entry(at(i), at(j));
    let (mut ptr, mut rows) = (vec![0], vec![]);
    for j in 0..n {
        rows.extend((0..n).filter(|&i| a(i, j) != 0.0));
        ptr.push(rows.len());
    }
    let places: Vec<(usize, usize)> = (0..n).flat_map(|j| (0..n).map(move |i| (i, j))).filter(|&(i, j)| a(i, j) != 0.0).collect();
    let mut p = Both(
        |x: &[f64], f: &mut [f64]| (0..n).for_each(|i| f[i] = (0..n).map(|j| a(i, j) * x[j]).sum::<f64>() - r[at(i)]),
        |_: &[f64], out: &mut [f64]| out.iter_mut().zip(&places).for_each(|(v, &(i, j))| *v = a(i, j)),
    );
    let o = Options { pattern: Pattern::new(n, ptr, rows).ok(), max_iter: 1, ..exact(ALL[0]) };
    let s = solve(&mut p, &[0.0; 12], &o, &mut never).unwrap();
    let want = [
        1.513814753796361, 0.33545905159211735, -0.15255101610425991, -0.072450036737713844, 0.36147955225544336, 0.74309258403091424,
        -0.16530610429271884, -0.61581629655738154, 1.581122637920274, 0.5311224169899991, 0.0079114563320600495, 0.50892852643771039,
    ];
    assert_eq!((s.iterations, s.trace[1].kind, s.trace[1].control), (1, StepKind::Perturbed, 1.0));
    assert!(s.x.iter().zip(want).all(|(a, b)| (a - b).abs() < 1e-7), "{:?}", s.x);
    assert!((s.residual - 2.2616112660208691e-7).abs() < 1e-10, "{}", s.residual);
}

#[test]
fn the_largest_size_with_a_test_for_a_minimum() {
    // n = 1: diagnose_max_n = 1 forms J, 0 does not
    for (diagnose_max_n, status) in [(1, Status::LocalMinimum), (0, Status::StepTooSmall)] {
        let mut p = from_fn(|x: &[f64], f: &mut [f64]| f[0] = x[0] * x[0] + 1.0);
        let o = Options { method: Method::BroydenLimited, diagnose_max_n, ..Options::default() };
        assert_eq!(solve(&mut p, &[3.0], &o, &mut never).unwrap().status, status);
    }
}

#[test]
fn the_part_of_the_reduction_that_a_levenberg_step_must_bring() {
    // J = (1 0; 0 0): Newton has no step. F = (1, 0) at (1, 0) and wherever |x0| >= 1e-3, (1 - d, 0) near 0, where the first step leads. The model
    // gives all of |F|^2 = 1, so a tenth is asked: 1 - (1 - d)^2 >= 0.1, d >= 0.0513. Else more steps are tried, which costs evaluations
    for (reduction, once) in [(0.099, false), (0.101, true)] {
        let low = (1.0f64 - reduction).sqrt();
        let mut p = Both(
            |x: &[f64], f: &mut [f64]| (f[0], f[1]) = (if x[0].abs() < 1e-3 { low } else { 1.0 }, 0.0),
            |_: &[f64], j: &mut [f64]| j.copy_from_slice(&[1.0, 0.0, 0.0, 0.0]),
        );
        let s = solve(&mut p, &[1.0, 0.0], &Options { max_iter: 1, ..exact(ALL[0]) }, &mut never).unwrap();
        assert_eq!((s.iterations, s.trace[1].kind, s.trace[1].evaluations == 2), (1, StepKind::Perturbed, once), "{s:?}");
    }
}

#[test]
fn the_shortest_factor_of_newtons_step() {
    // F = 1, J = 1 at x = 1, so x = 1 - t; F is not defined for t > limit, and each such trial halves t: 2^-9 = 1.95e-3 is
    // still Newton's, 2^-10 = 9.8e-4 is below 1e-3
    for (limit, kind) in [(1.5 / 512.0, StepKind::Newton), (0.75 / 512.0, StepKind::Perturbed)] {
        let mut p = Both(
            |x: &[f64], f: &mut [f64]| f[0] = if x[0] == 1.0 { 1.0 } else if 1.0 - x[0] > limit { f64::NAN } else { 0.5 },
            |_: &[f64], j: &mut [f64]| j[0] = 1.0,
        );
        let s = solve(&mut p, &[1.0], &Options { max_iter: 1, ..exact(ALL[0]) }, &mut never).unwrap();
        assert_eq!((s.iterations, s.trace[1].kind), (1, kind), "{s:?}");
        if kind == StepKind::Newton {
            assert_eq!((s.trace[1].control, s.x[0], s.counts.f), (1.0 / 512.0, 1.0 - 1.0 / 512.0, 11));
        }
    }
}

#[test]
fn the_radius_after_a_step_of_the_dogleg() {
    // F = J = 1 at x = 1: the step is 1 long and the model gives |F|^2 = 0. The ratio of the reductions is 1 - F(0)^2. The first radius is 100
    for (rho, radius) in [(0.24, 0.5), (0.26, 100.0), (0.74, 100.0), (0.76, 100.0)] {
        let low = (1.0f64 - rho).sqrt();
        let run = |trust_factor| {
            let mut p = Both(|x: &[f64], f: &mut [f64]| f[0] = if x[0] == 1.0 { 1.0 } else { low }, |_: &[f64], j: &mut [f64]| j[0] = 1.0);
            solve(&mut p, &[1.0], &Options { max_iter: 1, trust_factor, ..exact(ALL[1]) }, &mut never).unwrap()
        };
        assert_eq!((run(100.0).x[0], run(100.0).trace[1].control), (0.0, radius), "{rho}");
        // the first radius 1 is just enough; it is doubled from 0.75 on
        let doubled = if rho > 0.75 { 2.0 } else { radius.min(1.0) };
        assert_eq!((run(1.0).x[0], run(1.0).trace[1].control), (0.0, doubled), "{rho}");
    }
}

#[test]
fn what_gmres_must_reach() {
    // F = (x - 1, 3 y - 1) at 0, taken as converged: J^-1 F = (-1, -1/3). GMRES(1) reaches |r - 0.4 J r| = sqrt(0.2) |F| only: no estimate
    let run = |gmres_m| {
        let mut p = Both(|x: &[f64], f: &mut [f64]| (f[0], f[1]) = (x[0] - 1.0, 3.0 * x[1] - 1.0), |_: &[f64], j: &mut [f64]| j.copy_from_slice(&[1.0, 0.0, 0.0, 3.0]));
        let o = Options { tol_f: 1.0, gmres_m, gmres_cycles: 1, ..exact(Method::NewtonKrylov) };
        solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap()
    };
    let (one, two) = (run(1), run(2));
    assert_eq!((one.status, one.error_estimate, one.condition, one.counts.jv), (Status::Converged, None, Some(1.0), 2));
    assert!((two.error_estimate.unwrap() - 1.0).abs() < 1e-14 && two.counts.jv == 3 && two.counts.f == 1, "{two:?}");
    // J turns by almost 90 degrees, with the cosine c: GMRES(1) reaches sqrt(1 - c^2) = 1 - 4.5e-4. That is little, but no failure
    let (c, s) = (0.03, (1.0f64 - 0.03 * 0.03).sqrt());
    let mut p = Both(
        |x: &[f64], f: &mut [f64]| (f[0], f[1]) = (c * x[0] + s * x[1] - 1.0, c * x[1] - s * x[0]),
        |_: &[f64], j: &mut [f64]| j.copy_from_slice(&[c, -s, s, c]),
    );
    let o = Options { max_iter: 1, gmres_m: 1, gmres_cycles: 1, ..exact(Method::NewtonKrylov) };
    let r = solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap();
    assert_eq!((r.status, r.iterations), (Status::IterationLimit, 1), "{r:?}");
    assert!((r.f[0].hypot(r.f[1]) - s).abs() < 1e-14 && (r.x[0] - c).abs() < 1e-14 && r.x[1].abs() < 1e-14, "{r:?}");
}

#[test]
fn how_often_newton_krylov_asks_cancel() {
    // x - 1 from 0 with J v = v: the start, one GMRES vector and its product, the product for the true residual, F(1) = 0
    let mut p = Both(|x: &[f64], f: &mut [f64]| f[0] = x[0] - 1.0, |_: &[f64], j: &mut [f64]| j[0] = 1.0);
    let mut asked = 0;
    let s = solve(&mut p, &[0.0], &exact(Method::NewtonKrylov), &mut || {
        asked += 1;
        false
    });
    let s = s.unwrap();
    assert_eq!((s.x[0], s.counts.f, s.counts.jv, asked), (1.0, 2, 2, 5));
}

#[test]
fn the_pairs_of_limited_broyden() {
    // J turns by almost 90 degrees, with the cosine c = 0.005 = s.y / (|s| |y|), above the limit 1e-8: the pair is kept, but its step is about
    // |F| / c long, and the factors 1, 1/2, 1/10 fail. F is evaluated at the start, after the first step, three times, after the second step
    let (c, s) = (0.005, (1.0f64 - 0.005 * 0.005).sqrt());
    let mut p = Both(
        |x: &[f64], f: &mut [f64]| (f[0], f[1]) = (c * x[0] + s * x[1] - 1.0, c * x[1] - s * x[0]),
        |_: &[f64], j: &mut [f64]| j.copy_from_slice(&[c, -s, s, c]),
    );
    let o = Options { max_iter: 2, ..exact(Method::BroydenLimited) };
    let r = solve(&mut p, &[0.0, 0.0], &o, &mut never).unwrap();
    assert_eq!((r.iterations, r.counts.f, r.counts.jv, r.counts.restarts), (2, 6, 2, 1), "{r:?}");
    // F = 1, 1/2, 0.45 at 1, 0, -1 with J v = v: the pair (s, y) = (-1, -1/2) makes H = 2, so the second step is -1. It reduces |F|^2 by the part
    // 0.19 only and is taken
    let mut p = Both(
        |x: &[f64], f: &mut [f64]| f[0] = if x[0] == 1.0 { 1.0 } else if x[0] == 0.0 { 0.5 } else { 0.45 },
        |_: &[f64], j: &mut [f64]| j[0] = 1.0,
    );
    let r = solve(&mut p, &[1.0], &o, &mut never).unwrap();
    assert_eq!((r.x[0], r.f[0], r.trace[2].control, r.trace[2].kind), (-1.0, 0.45, 1.0, StepKind::Broyden), "{r:?}");
    assert_eq!((r.counts.f, r.counts.jv, r.counts.restarts), (3, 1, 0));
}

#[test]
fn anderson_with_nearly_parallel_differences() {
    // Walker and Ni, Theorem 2.2, with n = 2: three steps, also when the second difference is nearly a multiple of the first one
    let mut p = from_fn(|x: &[f64], g: &mut [f64]| (g[0], g[1]) = (0.5 * x[0] + 1.0, 0.5001 * x[1] + 1.0));
    let s = fixed_point(&mut p, &[0.0, 0.0], &FixedPointOptions { max_iter: 3, ..FixedPointOptions::default() }, &mut never).unwrap();
    assert_eq!((s.status, s.iterations, s.counts.f), (Status::Converged, 3, 4), "{s:?}");
    assert!((s.x[0] - 2.0).abs() < 1e-9 && (s.x[1] - 1.0 / 0.4999).abs() < 1e-9, "{s:?}");
}

#[test]
fn rows_of_the_trace() {
    // x + 1 never ends; the trace keeps `trace_max` rows, the counts go on
    let o = ScalarOptions { max_iter: 5, trace_max: 2, ..ScalarOptions::default() };
    for f in [steffensen, wegstein] {
        let s = f(&mut |x: f64| x + 1.0, 0.0, &o, &mut never).unwrap();
        assert_eq!((s.trace.len(), s.iterations, s.x[0], s.f[0], s.at_bound), (2, 5, 5.0, 1.0, false));
        assert_eq!((s.trace[1].iteration, s.trace[1].residual, s.trace[1].step), (1, 1.0, 1.0));
        assert_eq!((s.error_estimate, s.condition), (None, None));
    }
    // g = 1 - 2 x from 1: f = g - x = -2, a negative value; its size is the residual
    let o = ScalarOptions { max_iter: 0, typx: 4.0, ..ScalarOptions::default() };
    let s = wegstein(&mut |x: f64| 1.0 - 2.0 * x, 1.0, &o, &mut never).unwrap();
    assert_eq!((s.status, s.f[0], s.residual), (Status::IterationLimit, -2.0, 0.5));
}
