//! Fixed values.  The constants in data/mod.rs were computed by check/make_fixed.py in exact fractions,
//! with NumPy from the definitions, or with SciPy as a black box; other sources are named at each test.
mod data;
use data::*;
use sagebrush_dfo::*;

fn no() -> bool {
    false
}
fn traced(max_evals: usize) -> Common {
    Common { max_evals, trace: 5000, ..Default::default() }
}
fn at(x0: &[f64]) -> Problem<'_> {
    Problem { x0, ..Default::default() }
}
fn boxed<'a>(x0: &'a [f64], lo: &'a [f64], hi: &'a [f64]) -> Problem<'a> {
    Problem { x0, lower: Some(lo), upper: Some(hi), scale: None }
}
fn rosen(x: &[f64]) -> f64 {
    100.0 * (x[1] - x[0] * x[0]) * (x[1] - x[0] * x[0]) + (1.0 - x[0]) * (1.0 - x[0])
}
fn chain(x: &[f64]) -> f64 {
    x.windows(2).map(|w| 10.0 * (w[1] - w[0] * w[0]) * (w[1] - w[0] * w[0]) + (1.0 - w[0]) * (1.0 - w[0])).sum()
}
fn near(a: &[f64], b: &[f64], tol: f64) {
    assert_eq!(a.len(), b.len(), "{a:?} {b:?}");
    for (p, q) in a.iter().zip(b) {
        assert!((p - q).abs() <= tol * q.abs().max(1.0), "{a:?} is not {b:?}");
    }
}
fn points(r: &Outcome) -> Vec<Vec<f64>> {
    r.trace.iter().map(|e| e.x.clone()).collect()
}

// ---------------------------------------------------------------- Nelder-Mead

#[test]
fn nelder_mead_exact_points() {
    for (start, want) in [(NM_START_0, NM_POINTS_0), (NM_START_1, NM_POINTS_1), (NM_START_2, NM_POINTS_2)] {
        let o = NelderMeadOptions {
            common: Common { max_iters: 10, trace: 100, ..Default::default() },
            xatol: 0.0,
            fatol: 0.0,
            simplex: Some(start.iter().map(|v| v.to_vec()).collect()),
            restarts: 0,
            theta: 0.0,
            confirm: false,
            adaptive: false,
        };
        let r = nelder_mead(&mut |x| x[0] * x[0] + x[1] * x[1], &at(&[9.0, 9.0]), &o, &no).unwrap();
        assert_eq!(points(&r), want);
        assert_eq!((r.status, r.iters, r.evals), (Status::IterLimit, 10, want.len()));
        assert_eq!(r.f_start, start[0][0] * start[0][0] + start[0][1] * start[0][1]);
    }
}

fn plain(xatol: f64, fatol: f64) -> NelderMeadOptions {
    NelderMeadOptions { xatol, fatol, confirm: false, restarts: 0, ..Default::default() }
}

fn same(r: &Outcome, x: &[f64], want: (f64, usize, usize)) {
    assert_eq!((r.status, r.evals, r.iters), (Status::Converged, want.1, want.2));
    near(&r.x, x, 1e-12);
    assert!((r.f - want.0).abs() <= 1e-9 * want.0.abs() + 1e-20, "{} {}", r.f, want.0);
}

#[test]
fn nelder_mead_equals_scipy() {
    let p = at(&[-1.2, 1.0]);
    let r = nelder_mead(&mut |x| rosen(x), &p, &plain(1e-4, 1e-4), &no).unwrap();
    same(&r, SP_NM_X, SP_NM);
    assert!((r.radius - SP_NM_RADIUS).abs() < 1e-12);
    assert!((r.f_start - 24.2).abs() < 1e-12);
    assert_eq!((r.violation, r.values.len(), r.restarts, r.noise_level, r.trace.len()), (0.0, 0, 0, 0.0, 0));
    same(&nelder_mead(&mut |x| rosen(x), &p, &plain(1e-8, 1e-10), &no).unwrap(), SP_NM_TIGHT_X, SP_NM_TIGHT);
    same(&nelder_mead(&mut |x| rosen(x), &p, &plain(1e-2, 1e-1), &no).unwrap(), SP_NM_LOOSE_X, SP_NM_LOOSE);
    let o = NelderMeadOptions { adaptive: true, ..plain(1e-4, 1e-4) };
    same(&nelder_mead(&mut |x| chain(x), &at(&[2.0, 0.0, -1.0, 0.5]), &o, &no).unwrap(), SP_NM_ADAPT_X, SP_NM_ADAPT);
    let p = boxed(&[-1.2, 1.0], &[-1.25, -0.5], &[0.5, 2.0]);
    // The bound flattens the simplex, so the collapse test must be off for SciPy's answer ...
    let o = NelderMeadOptions { theta: 0.0, ..plain(1e-4, 1e-4) };
    same(&nelder_mead(&mut |x| rosen(x), &p, &o, &no).unwrap(), SP_NM_BOX_X, SP_NM_BOX);
    // ... and with the defaults the confirmation accepts the same point.
    let r = nelder_mead(&mut |x| rosen(x), &p, &NelderMeadOptions::default(), &no).unwrap();
    assert!(r.status == Status::Converged && (r.f - 0.25).abs() < 1e-4);
    let r = nelder_mead(&mut |x| rosen(&[x[0] + 0.5, x[1]]), &at(&[0.0, 1.0]), &plain(1e-4, 1e-4), &no).unwrap();
    same(&r, SP_NM_ZERO_X, SP_NM_ZERO);
    let r = nelder_mead(&mut |x| 1e6 * rosen(x), &at(&[-1.2, 1.0]), &NelderMeadOptions { confirm: false, restarts: 0, ..Default::default() }, &no);
    same(&r.unwrap(), SP_NM_STEEP_X, SP_NM_STEEP);
    let mut ridge = |x: &[f64]| {
        (x[0] + 2.0 * x[1] - x[2]).abs().max((x[0] - x[1]).abs()).max((3.0 * x[2] - 1.0).abs()).max((x[1] + x[2] + x[0]).abs())
    };
    let o = NelderMeadOptions { adaptive: true, theta: 0.0, ..plain(1e-6, 1e-6) };
    same(&nelder_mead(&mut ridge, &at(&[2.0, -1.0, 0.5]), &o, &no).unwrap(), SP_NM_RIDGE_X, SP_NM_RIDGE);
    // n = 1: |x - 1/3| with adaptive coefficients still ends at the minimum.
    let o = NelderMeadOptions { adaptive: true, ..Default::default() };
    let r = nelder_mead(&mut |x| (x[0] - 1.0 / 3.0).abs(), &at(&[2.0]), &o, &no).unwrap();
    assert!(r.status == Status::Converged && r.restarts == 0 && (r.x[0] - 1.0 / 3.0).abs() < 2e-4);
    // The confirmation costs 2n = 4 values and changes nothing here.
    let r = nelder_mead(&mut |x| rosen(x), &at(&[-1.2, 1.0]), &NelderMeadOptions::default(), &no).unwrap();
    same(&r, SP_NM_X, (SP_NM.0, SP_NM.1 + 4, SP_NM.2));
}

/// A shrink with the adaptive coefficients, by hand: f is 0 at the origin, 1 at the unit vectors, 2 elsewhere, so
/// reflection and contraction fail and the vertices move to (1 - 1/n) e_i = 3/4 e_i.
#[test]
fn nelder_mead_adaptive_shrink() {
    let unit = |i: usize, a: f64| (0..4).map(|j| if i == j { a } else { 0.0 }).collect::<Vec<f64>>();
    let mut simplex = vec![vec![0.0; 4]];
    simplex.extend((0..4).map(|i| unit(i, 1.0)));
    let mut f = |x: &[f64]| match (x.iter().filter(|v| **v != 0.0).count(), x.iter().sum::<f64>()) {
        (0, _) => 0.0,
        (1, s) if s == 1.0 => 1.0,
        _ => 2.0,
    };
    let common = Common { max_iters: 1, trace: 100, ..Default::default() };
    let o = NelderMeadOptions { common, adaptive: true, simplex: Some(simplex), ..Default::default() };
    let r = nelder_mead(&mut f, &at(&[0.0; 4]), &o, &no).unwrap();
    assert_eq!(r.evals, 5 + 2 + 4);
    // Reflection of e_4: 2 mean - e_4 with mean (1, 1, 1, 0)/4; inside contraction with psi = 5/8.
    assert_eq!(r.trace[5].x, [0.5, 0.5, 0.5, -1.0]);
    assert_eq!(r.trace[6].x, [0.09375, 0.09375, 0.09375, 0.625]);
    for i in 0..4 {
        assert_eq!(r.trace[7 + i].x, unit(i, 0.75));
    }
}

/// McKinnon (1998), equation (3.1) with tau = 2, theta = 6, phi = 60: the method collapses at (0, 0),
/// where the slope is (0, 1); the minimum is -1/4 at (0, -1/2).
#[test]
fn nelder_mead_does_not_call_a_slope_converged() {
    let mut f = |x: &[f64]| (if x[0] <= 0.0 { 360.0 } else { 6.0 }) * x[0] * x[0] + x[1] + x[1] * x[1];
    let s = 33f64.sqrt();
    let simplex = Some(vec![vec![0.0, 0.0], vec![(1.0 + s) / 8.0, (1.0 - s) / 8.0], vec![1.0, 1.0]]);
    let base = NelderMeadOptions { simplex, xatol: 1e-8, fatol: 1e-8, ..Default::default() };
    let r = nelder_mead(&mut f, &at(&[0.0, 0.0]), &NelderMeadOptions { theta: 0.0, ..base.clone() }, &no).unwrap();
    assert!(r.status == Status::Converged && (r.f + 0.25).abs() < 1e-4 && r.restarts > 0);
    let off = NelderMeadOptions { theta: 0.0, confirm: false, restarts: 0, ..base.clone() };
    let r = nelder_mead(&mut f, &at(&[0.0, 0.0]), &off, &no).unwrap();
    assert!(r.status == Status::Converged && r.x == [0.0, 0.0]); // the published failure
    let r = nelder_mead(&mut f, &at(&[0.0, 0.0]), &NelderMeadOptions { restarts: 0, ..base.clone() }, &no).unwrap();
    assert!(r.status == Status::Stalled && r.f > -0.2);
    let r = nelder_mead(&mut f, &at(&[0.0, 0.0]), &NelderMeadOptions { restarts: 0, confirm: false, ..base.clone() }, &no).unwrap();
    assert_eq!(r.status, Status::Stalled);
    let r = nelder_mead(&mut f, &at(&[0.0, 0.0]), &NelderMeadOptions { confirm: false, ..base }, &no).unwrap();
    assert!(r.status == Status::Converged && (r.f + 0.25).abs() < 1e-4 && r.restarts > 0);
}

// ---------------------------------------------------------------- pattern search

fn ps(o: PatternOptions, p: &Problem<'_>) -> PatternOutcome {
    let mut f = |x: &[f64]| (x[0] - 2.75).powi(2) + 2.0 * (x[1] + 1.125).powi(2) + 0.5 * x[0] * x[1];
    let o = PatternOptions { common: traced(0), directions: Directions::Coordinate, step_tol: 0.0625, ..o };
    pattern_search(&mut f, p, &Default::default(), &o, &no).unwrap()
}

#[test]
fn compass_search_exact_points() {
    let d = PatternOptions::default;
    let p = at(&[0.0, 0.0]);
    let q = boxed(&[0.0, 0.0], &[-9.0, -0.375], &[2.125, 9.0]);
    let cases = [
        (PatternOptions { success_first: false, ..d() }, p, PS_PLAIN, PS_PLAIN_END),
        (d(), p, PS_ORDER, PS_ORDER_END),
        (PatternOptions { success_first: false, opportunistic: false, ..d() }, p, PS_FULL, PS_FULL_END),
        (PatternOptions { forcing: 1.5, ..d() }, p, PS_FORCE, PS_FORCE_END),
        (PatternOptions { max_step: 1.0, ..d() }, p, PS_TOP, PS_TOP_END),
        (PatternOptions { f_tol: 2.0, ..d() }, p, PS_FTOL, PS_FTOL_END),
        (d(), q, PS_BOX, PS_BOX_END),
    ];
    for (k, (o, p, want, end)) in cases.into_iter().enumerate() {
        let r = ps(o, &p);
        assert_eq!(points(&r.outcome), want, "case {k}");
        assert_eq!(r.outcome.evals, want.len());
        assert_eq!((r.outcome.status, r.conforming), (Status::Converged, true));
        assert_eq!((&r.center[..], r.center_f, r.poll_step), (&end[..2], end[2], end[3]), "case {k}");
        assert_eq!(r.outcome.radius, end[3]);
        // With forcing the result is the lowest point seen, which may be lower than the last centre.
        assert_eq!(r.outcome.f, r.outcome.trace.iter().fold(f64::INFINITY, |m, e| m.min(e.f)));
        assert!(k == 3 || r.outcome.x == end[..2]);
        assert_eq!(r.poll, want[want.len() - r.poll.len()..]);
        assert!(r.poll.len() >= 2);
    }
    // The first step as an option: with step 4 the first point is (4, 0).
    assert_eq!(ps(PatternOptions { step: 4.0, ..d() }, &p).outcome.trace[1].x, [4.0, 0.0]);
}

#[test]
fn halton_polls_exact() {
    for (n, want) in [(2, HALTON_2), (3, HALTON_3)] {
        let o = PatternOptions { common: traced(0), step_tol: 0.25, ..Default::default() };
        let r = pattern_search(&mut |x| x.iter().map(|v| v * v).sum(), &at(&vec![0.0; n]), &Default::default(), &o, &no).unwrap();
        assert_eq!(r.outcome.trace.len(), want.len() + 1);
        for (k, d) in want.iter().enumerate() {
            let step = 0.5f64.powi((k / (2 * n)) as i32);
            let y: Vec<f64> = d.iter().map(|v| v * step).collect();
            assert_eq!(r.outcome.trace[k + 1].x, y);
        }
        assert_eq!((r.poll_step, r.outcome.status, r.outcome.iters), (0.25, Status::Converged, 3));
    }
}

/// min (x-2)^2 + (y-1)^2 with x + y <= 1 is 2 at (1, 0); with also 2x + y <= 3/2 (the start is a vertex of
/// neither) it is at the vertex or edge found by hand: on x + y = 1, x <= 1/2: (1/2, 1/2), or on
/// 2x + y = 3/2, x >= 1/2: (0.6, 0.3), f = 2.45.
#[test]
fn linear_constraints() {
    let mut f = |x: &[f64]| (x[0] - 2.0).powi(2) + (x[1] - 1.0).powi(2);
    let one = LinearConstraints { a: vec![vec![1.0, 1.0]], b: vec![1.0] };
    let two = LinearConstraints { a: vec![vec![1.0, 1.0], vec![2.0, 1.0]], b: vec![1.0, 1.5] };
    for d in [Directions::Coordinate, Directions::Halton] {
        for (c, x, v) in [(&one, [1.0, 0.0], 2.0), (&two, [0.6, 0.3], 2.45)] {
            let o = PatternOptions { directions: d, common: traced(0), ..Default::default() };
            let r = pattern_search(&mut f, &at(&[-1.0, -1.0]), c, &o, &no).unwrap();
            assert!(r.outcome.status == Status::Converged && r.conforming);
            near(&r.outcome.x, &x, 2e-5);
            near(&[r.outcome.f], &[v], 2e-5);
            for e in &r.outcome.trace {
                for (a, b) in c.a.iter().zip(&c.b) {
                    assert!(a[0] * e.x[0] + a[1] * e.x[1] <= b + 1e-14 * (1.0 + e.x[0].abs() + e.x[1].abs()));
                }
            }
        }
    }
    // The step is cut exactly at 2x <= 3/2: the poll from 0 with step 1 contains (3/4, 0).
    let c = LinearConstraints { a: vec![vec![2.0, 0.0]], b: vec![1.5] };
    let o = PatternOptions { directions: Directions::Coordinate, common: traced(5), ..Default::default() };
    let r = pattern_search(&mut |x| -x[0], &at(&[0.0, 0.0]), &c, &o, &no).unwrap();
    assert_eq!(r.outcome.x, [0.75, 0.0]);
    // A degenerate vertex: the cone x + y <= 0, x - y <= 0, x <= 0 at the start; the minimum of -y + x is unbounded
    // along (-1, 1), so the budget ends the run, below any fixed value.
    let c = LinearConstraints { a: vec![vec![1.0, 1.0], vec![1.0, -1.0], vec![1.0, 0.0]], b: vec![0.0; 3] };
    let o = PatternOptions { directions: Directions::Coordinate, common: traced(200), ..Default::default() };
    let r = pattern_search(&mut |x| x[0] - x[1], &at(&[0.0, 0.0]), &c, &o, &no).unwrap();
    assert!(r.outcome.status == Status::EvalLimit && r.outcome.f < -1e6 && r.conforming);
    // Too many dependent normals at the start (30 half-spaces through 0 in R^8): listed as not conforming.
    let a: Vec<Vec<f64>> = (0..30).map(|i| (0..8).map(|j| ((i * i + 3 * i * j + j * j * j) % 17) as f64 - 8.0).collect()).collect();
    let c = LinearConstraints { a, b: vec![0.0; 30] };
    let r = pattern_search(&mut |x| x.iter().map(|v| v * v).sum(), &at(&[0.0; 8]), &c, &o, &no).unwrap();
    assert!(!r.conforming && r.outcome.status != Status::Converged);
    assert_eq!(pattern_search(&mut f, &at(&[1.0, 1.0]), &one, &o, &no).unwrap_err(), Error::StartInfeasible);
}

// ---------------------------------------------------------------- Powell

#[test]
fn powell_equals_scipy() {
    let d = PowellOptions::default;
    let p = at(&[-1.2, 1.0]);
    let close = |r: Outcome, x: &[f64], want: (f64, usize, usize)| {
        assert_eq!((r.status, r.evals, r.iters), (Status::Converged, want.1, want.2));
        near(&r.x, x, 1e-10);
        assert!((r.f - want.0).abs() <= 1e-10 * want.0.abs() + 1e-24, "{} {}", r.f, want.0);
    };
    close(powell(&mut |x| rosen(x), &p, &d(), &no).unwrap(), SP_PW_X, SP_PW);
    let o = PowellOptions { xtol: 1e-6, ftol: 1e-9, ..d() };
    close(powell(&mut |x| chain(x), &at(&[2.0, 0.0, -1.0]), &o, &no).unwrap(), SP_PW_TIGHT_X, SP_PW_TIGHT);
    let mut far = |x: &[f64]| (x[0] - 10000.0) * (x[0] - 10000.0) + (x[1] + 300.0) * (x[1] + 300.0) + x[0] * x[1] / 8.0;
    close(powell(&mut far, &at(&[0.0, 1.0]), &d(), &no).unwrap(), SP_PW_FAR_X, SP_PW_FAR);
    let o = PowellOptions { directions: Some(vec![vec![1.0, 1.0], vec![1.0, -2.0]]), ..d() };
    close(powell(&mut |x| rosen(x), &p, &o, &no).unwrap(), SP_PW_DIR_X, SP_PW_DIR);
    let mut rule = |x: &[f64]| {
        let (a, b, c) = (x[0] - 1.0, x[1] - x[0] * x[0] / 5.0, x[0] + x[1] * 4.0 - 3.0);
        a * a + 3.0 * b * b + 7.0 * c * c / 8.0
    };
    close(powell(&mut rule, &at(&[-2.0, 1.0]), &d(), &no).unwrap(), SP_PW_RULE_X, SP_PW_RULE);
    let p = boxed(&[2.0, 0.0, -1.0], &[-3.0; 3], &[3.0; 3]);
    close(powell(&mut |x| chain(x) + x[0] * x[2], &p, &d(), &no).unwrap(), SP_PW_BOX_X, SP_PW_BOX);
    let p = boxed(&[0.5, 2.0], &[0.0; 2], &[f64::INFINITY; 2]);
    let mut f = |x: &[f64]| {
        (x[0] - 1.25) * (x[0] - 1.25) + 2.0 * (x[1] - 0.5) * (x[1] - 0.5) + x[0] * x[1] / 2.0 + x[0] * x[1] * x[0] * x[1] / 4.0
    };
    close(powell(&mut f, &p, &d(), &no).unwrap(), SP_PW_HALF_X, SP_PW_HALF);
}

// ---------------------------------------------------------------- quadratic models

#[test]
fn quadratic_model_steps() {
    // Least-change models solved from their definition in NumPy.
    let o = QuadraticOptions { common: traced(0), rho_end: 1e-3, ..Default::default() };
    let mut f = |x: &[f64]| (x[0] - 0.75).powi(2) + 3.0 * (x[1] + 0.5).powi(2) + x[0] * x[1];
    let r = minimize_quadratic(&mut f, &at(&[0.0, 0.0]), &o, &no).unwrap();
    let want: [&[f64]; 5] = [&[0.0, 0.0], &[1.0, 0.0], &[0.0, 1.0], &[-1.0, 0.0], &[0.0, -1.0]];
    assert_eq!(points(&r)[..5], want);
    for (k, p) in QUAD_STEPS.iter().enumerate() {
        near(&r.trace[5 + k].x, p, 1e-12);
    }
    // The minimum solves 2(x - 3/4) + y = 0, 6(y + 1/2) + x = 0: (12/11, -15/22), f = -93/176.
    near(&r.x, &[12.0 / 11.0, -15.0 / 22.0], 1e-3);
    near(&[r.f], &[-93.0 / 176.0], 1e-6);
    assert_eq!((r.status, r.radius), (Status::Converged, 1e-3));
    // A first step that ends on the trust-region sphere (an approximate subproblem solver).
    let mut f = |x: &[f64]| 2.0 * (x[0] - 3.0).powi(2) + (x[1] + 2.0).powi(2) + x[0];
    let r = minimize_quadratic(&mut f, &at(&[0.0, 0.0]), &o, &no).unwrap();
    let start = r.trace[1].x.clone(); // the best of the five points
    let step: Vec<f64> = r.trace[5].x.iter().zip(&start).map(|(a, b)| a - b).collect();
    assert_eq!(start, [1.0, 0.0]);
    near(&[(step[0] * step[0] + step[1] * step[1]).sqrt()], &[1.0], 1e-12);
    // Gradient (-7, 4), Hessian diag(4, 2) at (1, 0): the exact step has (4 + s) d1 = 7, (2 + s) d2 = -4.
    near(&step, QUAD_BALL, 1e-3);
    // Radii: the first points are at distance rho_begin.
    let o = QuadraticOptions { rho_begin: 0.25, ..o };
    let r = minimize_quadratic(&mut f, &at(&[0.0, 0.0]), &o, &no).unwrap();
    assert_eq!(r.trace[1].x, [0.25, 0.0]);
}

/// With (n+1)(n+2)/2 points a quadratic is its own model: the next steps reach the exact minimum
/// (1/2, -1/4, 1/8), f = -3.
#[test]
fn complete_model_is_exact() {
    let mut f = |x: &[f64]| {
        let (a, b, c) = (x[0] - 0.5, x[1] + 0.25, x[2] - 0.125);
        3.0 * a * a + 2.0 * b * b + c * c + a * b - b * c + 0.5 * a * c - 3.0
    };
    for (points, most) in [(10, 14), (7, 40), (5, 60)] {
        let o = QuadraticOptions { common: traced(0), points, ..Default::default() };
        let r = minimize_quadratic(&mut f, &at(&[0.0; 3]), &o, &no).unwrap();
        assert_eq!(r.status, Status::Converged);
        let first = r.trace.iter().position(|e| e.f < -3.0 + 1e-10).unwrap() + 1;
        assert!(first <= most, "{points} points: {first}");
        near(&r.x, &[0.5, -0.25, 0.125], 1e-6);
    }
}

// ---------------------------------------------------------------- linear models

#[test]
fn linear_model_first_step() {
    // Simplex (2,1), (5/2,1), (2,3/2); f = x^2 + y^2 has the interpolated gradient (9/2, 5/2), so without constraints
    // the step is -(9, 5)/sqrt(106) / 2.
    let o = LinearOptions { common: traced(0), rho_begin: 0.5, ..Default::default() };
    let mut f = |x: &[f64], _: &mut [f64]| x[0] * x[0] + x[1] * x[1];
    let r = minimize_constrained(&mut f, 0, 0, &at(&[2.0, 1.0]), &o, &no).unwrap();
    assert_eq!(points(&r)[..3], [[2.0, 1.0], [2.5, 1.0], [2.0, 1.5]]);
    let s = 106f64.sqrt();
    near(&r.trace[3].x, &[2.0 - 4.5 / s, 1.0 - 2.5 / s], 1e-8);
    assert!(r.status == Status::Converged && r.f < 1e-10 && r.radius == 1e-6);
    // With x - y = 1 exactly on the line through (2,1): the step is (-1, -1)/sqrt(8).
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = x[0] - x[1] - 1.0;
        x[0] * x[0] + x[1] * x[1]
    };
    let r = minimize_constrained(&mut f, 0, 1, &at(&[2.0, 1.0]), &o, &no).unwrap();
    let h = 8f64.sqrt().recip();
    near(&r.trace[3].x, &[2.0 - h, 1.0 - h], 1e-8);
    near(&r.x, &[0.5, -0.5], 1e-5);
    // As an inequality x - y - 5/4 >= 0, violated by 1/4 at the start: first feasible, then downhill along the line.
    // The point has x - y = 5/4 and distance 1/2 from (2,1): x - 2 = 1/8 - w, y - 1 = -1/8 - w, w = sqrt(7/64).
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = x[0] - x[1] - 1.25;
        x[0] * x[0] + x[1] * x[1]
    };
    let r = minimize_constrained(&mut f, 1, 0, &at(&[2.0, 1.0]), &o, &no).unwrap();
    // (5/2, 1) is feasible, the others are not; the model step starts at the best point of the merit function.
    near(&r.x, &[0.625, -0.625], 1e-5);
    near(&[r.f], &[0.78125], 1e-5);
    assert!(r.values.len() == 1 && r.values[0].abs() < 1e-6 && r.violation <= 1e-6 && r.f_start == 5.0);
}

/// Optima printed in Hock and Schittkowski's collection (F(x*) in Schittkowski's 2009 report).
#[test]
fn constrained_published_optima() {
    let o = LinearOptions { rho_end: 1e-7, ctol: 1e-7, ..Default::default() };
    let done = |r: Outcome, best: f64, x: &[f64], tol: f64| {
        assert!(r.status == Status::Converged && r.violation <= 1e-7, "{r:?}");
        near(&[r.f], &[best], 1e-6);
        near(&r.x, x, tol);
    };
    // HS 43 (Rosen-Suzuki): -44 at (0, 1, 2, -1).
    let mut f = |x: &[f64], c: &mut [f64]| {
        let (a, b, d, e) = (x[0], x[1], x[2], x[3]);
        c[0] = 8.0 - a * a - b * b - d * d - e * e - a + b - d + e;
        c[1] = 10.0 - a * a - 2.0 * b * b - d * d - 2.0 * e * e + a + e;
        c[2] = 5.0 - 2.0 * a * a - b * b - d * d - 2.0 * a + b + e;
        a * a + b * b + 2.0 * d * d + e * e - 5.0 * a - 5.0 * b - 21.0 * d + 7.0 * e
    };
    done(minimize_constrained(&mut f, 3, 0, &at(&[0.0; 4]), &o, &no).unwrap(), -44.0, &[0.0, 1.0, 2.0, -1.0], 1e-3);
    // HS 71: 17.0140173 at (1, 4.7429994, 3.8211503, 1.3794082), one inequality, one equation, bounds [1, 5].
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = x[0] * x[1] * x[2] * x[3] - 25.0;
        c[1] = x.iter().map(|v| v * v).sum::<f64>() - 40.0;
        x[0] * x[3] * (x[0] + x[1] + x[2]) + x[2]
    };
    let p = boxed(&[1.0, 5.0, 5.0, 1.0], &[1.0; 4], &[5.0; 4]);
    done(minimize_constrained(&mut f, 1, 1, &p, &o, &no).unwrap(), 17.0140173, &[1.0, 4.7429994, 3.8211503, 1.3794082], 1e-3);
    // HS 7: -sqrt(3) at (0, sqrt(3)).
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = (1.0 + x[0] * x[0]) * (1.0 + x[0] * x[0]) + x[1] * x[1] - 4.0;
        (1.0 + x[0] * x[0]).ln() - x[1]
    };
    done(minimize_constrained(&mut f, 0, 1, &at(&[2.0, 2.0]), &o, &no).unwrap(), -3f64.sqrt(), &[0.0, 3f64.sqrt()], 1e-3);
}

#[test]
fn least_squares_fixed() {
    // Linear residuals: the Gauss-Newton model is exact, so the first step after the simplex is the answer.
    let mut r3 = |x: &[f64], r: &mut [f64]| {
        r[0] = x[0] + x[1] - 2.0;
        r[1] = x[0] - x[1];
        r[2] = 2.0 * x[0] + x[1] - 4.0;
    };
    let o = LinearOptions { common: traced(0), rho_begin: 2.0, ..Default::default() };
    let r = least_squares(&mut r3, 3, &at(&[0.0, 0.0]), &o, &no).unwrap();
    near(&r.trace[3].x, LSQ_X, 1e-12);
    near(&r.x, LSQ_X, 1e-7);
    near(&r.values, LSQ_R, 1e-6);
    assert_eq!((r.f_start, r.violation, r.status), (20.0, 0.0, Status::Converged));
    near(&[r.f], &[2.0 / 7.0], 1e-12);
    // More, Garbow, Hillstrom: Bard, 8.21487e-3 (3 variables, 15 residuals); Kowalik-Osborne 3.07505e-4.
    let y = [0.14, 0.18, 0.22, 0.25, 0.29, 0.32, 0.35, 0.39, 0.37, 0.58, 0.73, 0.96, 1.34, 2.10, 4.39];
    let mut bard = |x: &[f64], r: &mut [f64]| {
        for i in 0..15 {
            let u = (i + 1) as f64;
            let v = 16.0 - u;
            r[i] = y[i] - (x[0] + u / (v * x[1] + u.min(v) * x[2]));
        }
    };
    let r = least_squares(&mut bard, 15, &at(&[1.0; 3]), &LinearOptions::default(), &no).unwrap();
    assert!(r.status == Status::Converged && (r.f - 8.21487e-3).abs() < 6e-8, "{r:?}");
    let mut s = |x: &[f64]| {
        let mut r = [0.0; 15];
        for i in 0..15 {
            let u = (i + 1) as f64;
            let v = 16.0 - u;
            r[i] = y[i] - (x[0] + u / (v * x[1] + u.min(v) * x[2]));
        }
        r.iter().map(|v| v * v).sum()
    };
    let q = minimize_quadratic(&mut s, &at(&[1.0; 3]), &QuadraticOptions::default(), &no).unwrap();
    assert!(q.status == Status::Converged && (q.f - 8.21487e-3).abs() < 6e-8, "{q:?}");
    let yk = [0.1957, 0.1947, 0.1735, 0.1600, 0.0844, 0.0627, 0.0456, 0.0342, 0.0323, 0.0235, 0.0246];
    let uk = [4.0, 2.0, 1.0, 0.5, 0.25, 0.167, 0.125, 0.1, 0.0833, 0.0714, 0.0625];
    let mut kow = |x: &[f64], r: &mut [f64]| {
        for i in 0..11 {
            let u: f64 = uk[i];
            r[i] = yk[i] - x[0] * (u * u + u * x[1]) / (u * u + u * x[2] + x[3]);
        }
    };
    let r = least_squares(&mut kow, 11, &at(&[0.25, 0.39, 0.415, 0.39]), &LinearOptions::default(), &no).unwrap();
    assert!(r.status == Status::Converged && (r.f - 3.07505e-4).abs() < 6e-9, "{r:?}");
    // Bounds: x <= 1 cuts the linear problem at (1, 5/3): minimise (y-1)^2 + (1-y)^2 + (y-2)^2 -> y = 4/3.
    let r = least_squares(&mut r3, 3, &boxed(&[0.0, 0.0], &[-1.0, -9.0], &[1.0, 9.0]), &o, &no).unwrap();
    near(&r.x, &[1.0, 4.0 / 3.0], 1e-6);
    assert_eq!(r.x[0], 1.0);
}

/// Rosenbrock's function from (-1.2, 1): minimum 0 at (1, 1); on the box x <= 1/2 the minimum is 1/4 at (1/2, 1/4).
#[test]
fn rosenbrock_all_methods() {
    let p = at(&[-1.2, 1.0]);
    let o = QuadraticOptions { rho_end: 1e-8, ..Default::default() };
    let r = minimize_quadratic(&mut |x| rosen(x), &p, &o, &no).unwrap();
    assert!(r.status == Status::Converged && r.f < 1e-12);
    let mut res = |x: &[f64], r: &mut [f64]| {
        r[0] = 10.0 * (x[1] - x[0] * x[0]);
        r[1] = 1.0 - x[0];
    };
    let r = least_squares(&mut res, 2, &p, &LinearOptions::default(), &no).unwrap();
    assert!(r.status == Status::Converged && r.f < 1e-15);
    near(&r.x, &[1.0, 1.0], 1e-7);
    let q = boxed(&[-1.2, 1.0], &[-2.0, -2.0], &[0.5, 2.0]);
    let r = minimize_quadratic(&mut |x| rosen(x), &q, &o, &no).unwrap();
    near(&r.x, &[0.5, 0.25], 1e-6);
    assert_eq!(r.x[0], 0.5);
    let r = pattern_search(&mut |x| rosen(x), &q, &Default::default(), &PatternOptions::default(), &no).unwrap();
    near(&r.outcome.x, &[0.5, 0.25], 1e-3);
}
