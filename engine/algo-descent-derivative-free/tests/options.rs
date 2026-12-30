//! Limits, statuses, errors, noise options, scaling, invariance.  Expected values follow from the
//! definitions in SPEC.md by hand, or from the source named at the test.
use sagebrush_dfo::*;
use std::cell::Cell;

fn no() -> bool {
    false
}
fn at(x0: &[f64]) -> Problem<'_> {
    Problem { x0, ..Default::default() }
}
fn bowl(x: &[f64]) -> f64 {
    x.iter().enumerate().map(|(i, v)| (i + 1) as f64 * (v - 0.75) * (v - 0.75)).sum::<f64>() + 1.0
}
const METHODS: usize = 6;

/// All six methods on one function (sum of squares of one residual for the last).
fn any(m: usize, f: &mut dyn FnMut(&[f64]) -> f64, p: &Problem<'_>, common: Common, cancel: &dyn Fn() -> bool) -> Result<Outcome, Error> {
    match m {
        0 => nelder_mead(f, p, &NelderMeadOptions { common, ..Default::default() }, cancel),
        1 => pattern_search(f, p, &Default::default(), &PatternOptions { common, ..Default::default() }, cancel).map(|r| r.outcome),
        2 => powell(f, p, &PowellOptions { common, ..Default::default() }, cancel),
        3 => minimize_quadratic(f, p, &QuadraticOptions { common, ..Default::default() }, cancel),
        4 => minimize_constrained(&mut |x, _| f(x), 0, 0, p, &LinearOptions { common, ..Default::default() }, cancel),
        _ => least_squares(&mut |x, r| r[0] = f(x), 1, p, &LinearOptions { common, ..Default::default() }, cancel),
    }
}

#[test]
fn limits_target_trace_cancel() {
    let p = at(&[2.0, -1.0]);
    for m in 0..METHODS {
        let calls = Cell::new(0usize);
        let mut f = |x: &[f64]| {
            calls.set(calls.get() + 1);
            bowl(x)
        };
        let start = if m == 5 { bowl(&[2.0, -1.0]).powi(2) } else { bowl(&[2.0, -1.0]) };
        let r = any(m, &mut f, &p, Common { max_evals: 7, trace: 4, ..Default::default() }, &no).unwrap();
        assert_eq!((r.status, r.evals, calls.get(), r.trace.len(), r.f_start), (Status::EvalLimit, 7, 7, 4, start), "{m}");
        assert_eq!((&r.trace[0].x[..], r.trace[0].f, r.trace[0].violation), (&[2.0, -1.0][..], start, 0.0));
        let r = any(m, &mut f, &p, Common { max_iters: 1, ..Default::default() }, &no).unwrap();
        assert_eq!((r.status, r.iters), (Status::IterLimit, 1), "{m}");
        // The target stops at the first value at or below it; the start itself counts.
        let r = any(m, &mut f, &p, Common { target: Some(3.0), trace: 1000, ..Default::default() }, &no).unwrap();
        assert_eq!(r.status, Status::Target, "{m}");
        assert!(r.trace.iter().rev().skip(1).all(|e| e.f > 3.0) && r.f <= 3.0 && r.trace.len() == r.evals);
        let r = any(m, &mut f, &p, Common { target: Some(start), ..Default::default() }, &no).unwrap();
        assert_eq!((r.status, r.evals, &r.x[..]), (Status::Target, 1, &[2.0, -1.0][..]));
        // Cancelled before the 1st and before the 11th call.
        assert_eq!(any(m, &mut f, &p, Common::default(), &|| true).unwrap_err(), Error::Cancelled);
        calls.set(0);
        let r = any(m, &mut f, &p, Common::default(), &|| calls.get() >= 10).unwrap();
        assert_eq!((r.status, r.evals), (Status::Cancelled, 10), "{m}");
        // The default budget 1000 (n + 1) = 3000 on a function without minimum.
        let mut g = |x: &[f64]| if m == 5 { (-x[0]).exp() + 1.0 } else { -x[0] - x[1] };
        let r = any(m, &mut g, &p, Common::default(), &no).unwrap();
        assert!(r.evals <= 3000);
        if m == 0 {
            assert_eq!(any(m, &mut |x| -x[0] - x[1] + 1e-3 * x[0].sin(), &p, Common { max_iters: 100_000, ..Default::default() }, &no).unwrap().evals, 3000);
        }
    }
    // The default iteration limit is 10000 (n + 1): a coordinate search with steps of at most 2^-10 on a slope.
    let o = PatternOptions {
        common: Common { max_evals: 1 << 20, ..Default::default() },
        step: 0.0009765625,
        max_step: 0.0009765625,
        directions: Directions::Coordinate,
        ..Default::default()
    };
    let r = pattern_search(&mut |x| -x[0], &at(&[0.0]), &Default::default(), &o, &no).unwrap().outcome;
    assert_eq!((r.status, r.iters, r.evals, r.x[0]), (Status::IterLimit, 20000, 20001, 20000.0 / 1024.0));
}

#[test]
fn fixed_variables_and_bounds() {
    let (lo, hi) = ([-1.0, 0.25, -1.0], [0.5, 0.25, 9.0]);
    let p = Problem { x0: &[7.0, 7.0, 0.0], lower: Some(&lo), upper: Some(&hi), scale: None };
    for m in 0..METHODS {
        let r = any(m, &mut |x| bowl(x), &p, Common { trace: 100_000, ..Default::default() }, &no).unwrap();
        assert_eq!(r.trace[0].x, [0.5, 0.25, 0.0]); // the start moved into the box
        assert!(r.trace.iter().all(|e| (0..3).all(|i| lo[i] <= e.x[i] && e.x[i] <= hi[i])));
        assert!((r.x[0] - 0.5).abs() < 1e-6 && r.x[1] == 0.25 && (r.x[2] - 0.75).abs() < 1e-2, "{m} {:?}", r.x);
        // Nothing to vary: one evaluation.
        let p = Problem { x0: &[1.0], lower: Some(&[2.0]), upper: Some(&[2.0]), scale: None };
        let r = any(m, &mut |x| x[0], &p, Common::default(), &no).unwrap();
        assert_eq!((r.status, r.evals, r.x[0]), (Status::Converged, 1, 2.0));
    }
}

/// Scales 2^k: the run on f(x / s) with scale s from s x0 is the run on f from x0, point by point.  A scale
/// between powers of two is rounded down.
#[test]
fn scale() {
    let s = [1024.0, 0.125];
    let given = [1500.0, 0.2];
    let c = Common { trace: 5000, ..Default::default() };
    for m in 0..METHODS {
        let a = any(m, &mut |x| bowl(x), &at(&[2.0, -1.0]), c, &no).unwrap();
        let p = Problem { x0: &[2048.0, -0.125], lower: None, upper: None, scale: Some(&given) };
        let b = any(m, &mut |x| bowl(&[x[0] / s[0], x[1] / s[1]]), &p, c, &no).unwrap();
        assert_eq!((a.status, a.evals, a.f, a.radius), (b.status, b.evals, b.f, b.radius), "{m}");
        for (u, v) in a.trace.iter().zip(&b.trace) {
            assert_eq!([u.x[0] * s[0], u.x[1] * s[1]], v.x[..]);
        }
    }
}

/// Dividing a tiny bound by the scale rounds it up here; the point must still not pass the bound.
#[test]
fn bound_kept_when_scaling_rounds() {
    let hi = [1.5 * 2f64.powi(-1000)];
    let scale = [2f64.powi(74)];
    let p = Problem { x0: &[0.0], lower: Some(&[-1.0]), upper: Some(&hi), scale: Some(&scale) };
    for m in 0..5 {
        let r = any(m, &mut |x| -x[0] * 2f64.powi(1000), &p, Common { trace: 5000, ..Default::default() }, &no).unwrap();
        assert!(r.trace.iter().all(|e| e.x[0] <= hi[0]), "{m}");
    }
    let r = any(1, &mut |x| -x[0] * 2f64.powi(1000), &p, Common::default(), &no).unwrap();
    assert_eq!(r.x[0], hi[0]);
}

#[test]
fn values_that_are_not_finite() {
    for m in 0..METHODS {
        for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let e = any(m, &mut |_| bad, &at(&[1.0, 1.0]), Common::default(), &no).unwrap_err();
            assert_eq!(e, Error::StartNotFinite);
            // Outside the disc of radius 1.5 f is not finite; the minimum over the plane lies inside.
            let c = Common { trace: 5000, ..Default::default() };
            let mut f = |x: &[f64]| if x[0] * x[0] + x[1] * x[1] > 2.25 { bad } else { bowl(x) };
            let r = any(m, &mut f, &at(&[1.0, -1.0]), c, &no).unwrap();
            assert!(r.f - 1.0 < 0.01, "{m} {bad} {} {:?}", r.f, r.status);
            assert!(r.trace.iter().all(|e| !e.f.is_nan() && e.f > 0.0));
        }
    }
}

#[test]
fn errors() {
    let c = Common::default();
    let err = |p: &Problem<'_>, c: Common| {
        let e: Vec<Error> = (0..METHODS).map(|m| any(m, &mut |x| bowl(x), p, c, &no).unwrap_err()).collect();
        assert!(e.windows(2).all(|w| w[0] == w[1]), "{e:?}");
        e[0].clone()
    };
    assert_eq!(err(&at(&[]), c), Error::Dimension);
    assert_eq!(err(&at(&[f64::NAN]), c), Error::BadOption("x0"));
    let x0 = [0.0];
    let b = |lo: &'static [f64], hi: &'static [f64]| Problem { x0: &[0.0], lower: Some(lo), upper: Some(hi), scale: None };
    assert_eq!(err(&b(&[1.0], &[0.0]), c), Error::BadBounds);
    assert_eq!(err(&b(&[f64::NAN], &[0.0]), c), Error::BadBounds);
    assert_eq!(err(&b(&[f64::INFINITY], &[f64::INFINITY]), c), Error::BadBounds);
    assert_eq!(err(&b(&[1.0, 2.0], &[3.0]), c), Error::Dimension);
    for s in [0.0, -1.0, f64::NAN, 1e-160, f64::INFINITY] {
        assert_eq!(err(&Problem { x0: &x0, scale: Some(&[s]), ..Default::default() }, c), Error::BadOption("scale"));
    }
    assert_eq!(err(&at(&x0), Common { target: Some(f64::NAN), ..c }), Error::BadOption("target"));
    let nz = |n: NoiseOptions| Common { noise: n, ..c };
    let d = NoiseOptions::default();
    assert_eq!(err(&at(&x0), nz(NoiseOptions { repeats: 0, ..d })), Error::BadOption("noise.repeats"));
    assert_eq!(err(&at(&x0), nz(NoiseOptions { factor: 0.0, ..d })), Error::BadOption("noise.factor"));
    assert_eq!(err(&at(&x0), nz(NoiseOptions { level: NoiseLevel::Given(-1.0), ..d })), Error::BadOption("noise.level"));
    assert_eq!(err(&at(&x0), nz(NoiseOptions { level: NoiseLevel::Estimate(0.0), ..d })), Error::BadOption("noise.level"));
    assert_eq!(err(&at(&x0), Common { max_evals: 1, ..nz(NoiseOptions { repeats: 2, ..d }) }), Error::BadOption("max_evals"));

    let p = at(&[0.0, 0.0]);
    let bad = |name: &'static str| Error::BadOption(name);
    let nm = |o: NelderMeadOptions| nelder_mead(&mut |x| bowl(x), &p, &o, &no).unwrap_err();
    let d = NelderMeadOptions::default;
    assert_eq!(nm(NelderMeadOptions { xatol: -1.0, ..d() }), bad("xatol"));
    assert_eq!(nm(NelderMeadOptions { fatol: f64::NAN, ..d() }), bad("fatol"));
    assert_eq!(nm(NelderMeadOptions { theta: 1.0, ..d() }), bad("theta"));
    assert_eq!(nm(NelderMeadOptions { simplex: Some(vec![vec![0.0, 0.0]; 2]), ..d() }), Error::Dimension);
    assert_eq!(nm(NelderMeadOptions { simplex: Some(vec![vec![0.0, f64::NAN]; 3]), ..d() }), bad("simplex"));
    let line = vec![vec![0.0, 0.0], vec![1.0, 1.0], vec![2.0, 2.0]];
    assert_eq!(nm(NelderMeadOptions { simplex: Some(line.clone()), ..d() }), Error::DegenerateSimplex);
    let q = Problem { lower: Some(&[0.0, -1.0]), upper: Some(&[0.0, 1.0]), ..p };
    let e = nelder_mead(&mut |x| bowl(x), &q, &NelderMeadOptions { simplex: Some(line), ..d() }, &no).unwrap_err();
    assert_eq!(e, bad("simplex with fixed variables"));

    let ps = |o: PatternOptions, l: LinearConstraints| pattern_search(&mut |x| bowl(x), &p, &l, &o, &no).unwrap_err();
    let d = PatternOptions::default;
    let none = LinearConstraints::default;
    assert_eq!(ps(PatternOptions { step: 0.0, ..d() }, none()), bad("step"));
    assert_eq!(ps(PatternOptions { step_tol: 0.0, ..d() }, none()), bad("step_tol"));
    assert_eq!(ps(PatternOptions { max_step: 0.5, ..d() }, none()), bad("max_step"));
    assert_eq!(ps(PatternOptions { f_tol: -1.0, ..d() }, none()), bad("f_tol"));
    assert_eq!(ps(PatternOptions { forcing: f64::INFINITY, ..d() }, none()), bad("forcing"));
    assert_eq!(ps(d(), LinearConstraints { a: vec![vec![1.0, 1.0]], b: vec![] }), Error::Dimension);
    assert_eq!(ps(d(), LinearConstraints { a: vec![vec![1.0]], b: vec![1.0] }), Error::Dimension);
    assert_eq!(ps(d(), LinearConstraints { a: vec![vec![1.0, f64::NAN]], b: vec![1.0] }), bad("linear constraints"));
    assert_eq!(ps(d(), LinearConstraints { a: vec![vec![0.0, 0.0]], b: vec![-1.0] }), Error::StartInfeasible);

    let pw = |o: PowellOptions| powell(&mut |x| bowl(x), &p, &o, &no).unwrap_err();
    let d = PowellOptions::default;
    assert_eq!(pw(PowellOptions { xtol: 0.0, ..d() }), bad("xtol"));
    assert_eq!(pw(PowellOptions { ftol: -1.0, ..d() }), bad("ftol"));
    assert_eq!(pw(PowellOptions { directions: Some(vec![vec![1.0, 0.0]]), ..d() }), Error::Dimension);
    assert_eq!(pw(PowellOptions { directions: Some(vec![vec![1.0, 0.0]; 2]), ..d() }), bad("directions"));

    let qu = |o: QuadraticOptions| minimize_quadratic(&mut |x| bowl(x), &p, &o, &no).unwrap_err();
    let d = QuadraticOptions::default;
    assert_eq!(qu(QuadraticOptions { rho_begin: 0.0, ..d() }), bad("rho_begin"));
    assert_eq!(qu(QuadraticOptions { rho_end: 2.0, ..d() }), bad("rho_end"));
    assert_eq!(qu(QuadraticOptions { points: 3, ..d() }), bad("points"));
    assert_eq!(qu(QuadraticOptions { points: 7, ..d() }), bad("points"));

    let li = |o: LinearOptions| {
        let a = minimize_constrained(&mut |x, _| bowl(x), 0, 0, &p, &o, &no).unwrap_err();
        let b = least_squares(&mut |x, r| r[0] = bowl(x), 1, &p, &o, &no).unwrap_err();
        assert_eq!(a, b);
        a
    };
    let d = LinearOptions::default;
    assert_eq!(li(LinearOptions { rho_begin: f64::NAN, ..d() }), bad("rho_begin"));
    assert_eq!(li(LinearOptions { rho_end: 0.0, ..d() }), bad("rho_end"));
    assert_eq!(li(LinearOptions { ctol: -1.0, ..d() }), bad("ctol"));
    assert_eq!(least_squares(&mut |_, _| (), 0, &p, &d(), &no).unwrap_err(), Error::Dimension);
    assert_eq!(least_squares(&mut |_, _| (), usize::MAX / 8, &p, &d(), &no).unwrap_err(), Error::TooLarge);
    assert_eq!(minimize_constrained(&mut |_, _| 0.0, usize::MAX, 1, &p, &d(), &no).unwrap_err(), Error::TooLarge);
    assert_eq!(minimize_constrained(&mut |_, _| 0.0, usize::MAX, 0, &p, &d(), &no).unwrap_err(), Error::TooLarge);
    for e in [Error::Dimension, Error::TooLarge, Error::BadBounds, Error::StartNotFinite, Error::StartInfeasible] {
        assert!(!e.to_string().is_empty());
    }
    assert_eq!(bad("xtol").to_string(), "option out of range: xtol");
}

/// More and Wild, "Estimating computational noise", Table 3.1: seven values printed to 4 digits, accepted order 2.
/// The second differences of the printed values are (2, 2, -4, 1, 0)/1000, so sigma_2^2 = 1/6 * 25/5 * 1e-6 by hand
/// (the table's 8.69e-4 comes from the unrounded values).
#[test]
fn noise_table() {
    let v = [1.003, 1.011, 1.021, 1.033, 1.041, 1.050, 1.059];
    let e = estimate_noise(&v).unwrap();
    assert!(e.order == 2 && (e.level - (5.0f64 / 6.0).sqrt() * 1e-3).abs() < 1e-12, "{e:?}");
    // By hand: +1, -1, ... has k-th differences 2^k in size, sigma_k^2 = 4^k (k!)^2/(2k)!, sigma_1 = sqrt(2).
    let v: Vec<f64> = (0..9).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let e = estimate_noise(&v).unwrap();
    assert!(e.order == 1 && (e.level - 2f64.sqrt()).abs() < 1e-14);
    // The same table values minus 7.5e-3 per step: all first differences positive, sigma_1 = 1.6e-3 is within the
    // factor 4 of the others, but without a change of sign order 1 is refused.
    let v: Vec<f64> = [3.0f64, 11.0, 21.0, 33.0, 41.0, 50.0, 59.0].iter().enumerate().map(|(i, v)| v - 7.5 * i as f64).collect();
    let e = estimate_noise(&v).unwrap();
    assert!(e.order == 2 && (e.level - (5.0f64 / 6.0).sqrt()).abs() < 1e-12, "{e:?}");
    // (i - 4)^2 / 10 +- 1/1000: order 1 has both signs but is far too large, order 2 has one sign; order 3 has
    // differences +-8/1000 and gamma_3 = 1/20.
    let v: Vec<f64> = (0..9).map(|i: i32| 0.1 * ((i - 4) * (i - 4)) as f64 + if i % 2 == 0 { 1e-3 } else { -1e-3 }).collect();
    let e = estimate_noise(&v).unwrap();
    assert!(e.order == 3 && (e.level - 8e-3 / 20f64.sqrt()).abs() < 1e-12, "{e:?}");
    assert_eq!(estimate_noise(&[1.0, 2.0, 1.0, 2.0]), None);
    assert_eq!(estimate_noise(&[1.0; 9]), None);
    assert_eq!(estimate_noise(&[1.0, 2.0, f64::NAN, 2.0, 1.0]), None);
    assert_eq!(estimate_noise(&(0..9).map(|i| (i * i * i) as f64).collect::<Vec<_>>()), None);
    let v: Vec<f64> = (0..5001).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
    let e = estimate_noise(&v).unwrap();
    assert!(e.order == 1 && (e.level - 2f64.sqrt()).abs() < 1e-12);
}

#[test]
fn noise_options() {
    let p = at(&[2.0, -1.0]);
    for m in 0..METHODS {
        // Repeats: errors +e, 0, -e in turn cancel in the mean of three.
        let calls = Cell::new(0usize);
        let mut f = |x: &[f64]| {
            calls.set(calls.get() + 1);
            bowl(x) + [0.25, 0.0, -0.25][calls.get() % 3]
        };
        let noise = NoiseOptions { repeats: 3, ..Default::default() };
        let r = any(m, &mut f, &p, Common { noise, trace: 3, max_evals: 90, ..Default::default() }, &no).unwrap();
        assert!(r.evals == calls.get() && r.evals % 3 == 0 && r.evals <= 90, "{m}");
        let first = bowl(&[2.0, -1.0]);
        let first = if m == 5 { first * first } else { first };
        assert!((r.f_start - first).abs() < 1e-12 && (r.trace[1].f.is_finite()));
        // A given level: the run ends by it, and a larger level ends it no later.
        let run = |level: f64, factor: f64, repeats: u32| {
            let noise = NoiseOptions { repeats, level: NoiseLevel::Given(level), factor };
            // The coupling keeps Powell's method from ending in one round.
            any(m, &mut |x| bowl(x) + 1.75 * x[0] * x[1], &p, Common { noise, ..Default::default() }, &no).unwrap()
        };
        let (a, b) = (run(1e-3, 4.0, 1), run(1e-1, 4.0, 1));
        assert_eq!((a.status, b.status, a.noise_level), (Status::NoiseLevel, Status::NoiseLevel, 1e-3), "{m}");
        assert!(b.evals <= a.evals);
        // Only factor * level / sqrt(repeats) counts.
        assert_eq!(run(1e-3, 4.0, 1).evals, run(4e-3, 1.0, 1).evals);
        assert_eq!(run(1e-3, 4.0, 1).x, run(2e-3, 4.0, 4).x);
        assert_eq!(run(1e-3, 4.0, 1).evals * 4, run(2e-3, 4.0, 4).evals);
        // An estimate from 7 extra values: noise +-1e-3 alternating has sigma_k with sigma_1 = sqrt(2) 1e-3.
        let calls = Cell::new(0usize);
        let mut f = |x: &[f64]| {
            calls.set(calls.get() + 1);
            // Flat near the start, so that the differences see the alternation only.
            let v = if calls.get() <= 8 { 3.0 } else { bowl(x) };
            v + if calls.get() % 2 == 0 { 1e-3 } else { -1e-3 }
        };
        let noise = NoiseOptions { level: NoiseLevel::Estimate(1e-3), ..Default::default() };
        let r = any(m, &mut f, &p, Common { noise, max_evals: 8, trace: 100, ..Default::default() }, &no).unwrap();
        let want = 2f64.sqrt() * 1e-3 * if m == 5 { 6.0 } else { 1.0 };
        assert!((r.noise_level - want).abs() < 1e-3 * want, "{m} {}", r.noise_level);
        assert_eq!((r.evals, r.trace.len()), (8, 1));
    }
}

/// Integer values, so that adding 2^10 and multiplying by 2^20 are exact: the same points.
#[test]
fn invariance() {
    let g = |x: &[f64]| (bowl(x) * 1048576.0).round();
    let c = Common { trace: 5000, max_evals: 300, ..Default::default() };
    for m in 0..5 {
        let a = any(m, &mut |x| g(x), &at(&[2.0, -1.0]), c, &no).unwrap();
        let b = any(m, &mut |x| g(x) * 1048576.0, &at(&[2.0, -1.0]), c, &no).unwrap();
        let k = a.trace.len().min(b.trace.len()).min(60);
        assert!(k >= 20);
        assert!((0..k).all(|i| a.trace[i].x == b.trace[i].x), "{m}");
        if m != 2 {
            // (Powell's method stops by a relative test and its Brent step has an absolute constant.)
            let b = any(m, &mut |x| g(x) + 1024.0, &at(&[2.0, -1.0]), c, &no).unwrap();
            assert!((0..k.min(b.trace.len())).all(|i| a.trace[i].x == b.trace[i].x), "{m}");
        }
    }
}

/// A step below the rounding unit of x cannot be told from no step: not `Converged`.
#[test]
fn steps_below_rounding() {
    let p = at(&[1.0, 1.0]);
    let mut f = |x: &[f64]| x[0] + x[1];
    let o = PatternOptions { step: 1e-20, step_tol: 1e-20, ..Default::default() };
    assert_eq!(pattern_search(&mut f, &p, &Default::default(), &o, &no).unwrap().outcome.status, Status::Stalled);
    let o = QuadraticOptions { rho_begin: 1e-20, rho_end: 1e-20, ..Default::default() };
    assert_eq!(minimize_quadratic(&mut f, &p, &o, &no).unwrap().status, Status::Stalled);
    let o = LinearOptions { rho_begin: 1e-20, rho_end: 1e-20, ..Default::default() };
    assert_eq!(minimize_constrained(&mut |x, _| f(x), 0, 0, &p, &o, &no).unwrap().status, Status::Stalled);
}

/// The order of the results: a feasible point before an infeasible one, then the lower violation, then the lower f.
#[test]
fn constrained_result_order() {
    // Infeasible for every x: c = -1 - x^2.  The least violation is 1 at x = 0.
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = -1.0 - x[0] * x[0];
        x[0]
    };
    let r = minimize_constrained(&mut f, 1, 0, &at(&[2.0]), &LinearOptions::default(), &no).unwrap();
    assert!((r.violation - 1.0).abs() < 1e-6 && r.x[0].abs() < 1e-3 && r.f_start == 2.0, "{r:?}");
    // An equation counts with both signs: h = x - 3.
    let mut f = |x: &[f64], c: &mut [f64]| {
        c[0] = x[0] - 3.0;
        x[0]
    };
    let o = LinearOptions { common: Common { max_evals: 1, ..Default::default() }, ..Default::default() };
    let r = minimize_constrained(&mut f, 0, 1, &at(&[1.0]), &o, &no).unwrap();
    assert_eq!((r.violation, &r.values[..], r.status), (2.0, &[-2.0][..], Status::EvalLimit));
    // The start has the lower f, but it is infeasible.
    let r = minimize_constrained(&mut f, 0, 1, &at(&[1.0]), &LinearOptions::default(), &no).unwrap();
    assert!((r.f - 3.0).abs() < 1e-6 && r.violation < 1e-6 && r.f_start == 1.0);
    // ctol: a violation of 1/2 is no violation for ctol = 1/2.
    let o = LinearOptions { ctol: 0.5, common: Common { target: Some(2.5), ..Default::default() }, ..Default::default() };
    let r = minimize_constrained(&mut f, 0, 1, &at(&[2.5]), &o, &no).unwrap();
    assert_eq!((r.evals, r.status, r.violation), (1, Status::Target, 0.5));
}

/// Sizes are limited by memory alone: what earlier versions refused (n above 500 or 200, more than 100000 outputs, 10000 rows
/// or repeats, a long trace) starts and keeps to its budget.
#[test]
fn no_limit_of_our_own_on_sizes() {
    let x0 = vec![1.0; 501];
    for m in 0..METHODS {
        let c = Common { max_evals: 3, trace: usize::MAX, ..Default::default() };
        let r = any(m, &mut |x| bowl(x), &at(&x0), c, &no).unwrap();
        assert_eq!((r.status, r.evals, r.trace.len()), (Status::EvalLimit, 3, 3), "method {m}");
        let c = Common { max_evals: 10_001, noise: NoiseOptions { repeats: 10_001, ..Default::default() }, ..Default::default() };
        assert_eq!(any(m, &mut |x| bowl(x), &at(&[1.0]), c, &no).unwrap().status, Status::EvalLimit);
    }
    let p = at(&[2.0, 2.0]);
    let r = least_squares(&mut |x, r| r.iter_mut().enumerate().for_each(|(i, v)| *v = x[i % 2]), 100_002, &p, &Default::default(), &no).unwrap();
    assert!(r.status == Status::Converged && r.f < 1e-20, "{:?} {}", r.status, r.f);
    let rows = LinearConstraints { a: vec![vec![-1.0, -1.0]; 10_001], b: vec![-1.0; 10_001] };
    let r = pattern_search(&mut |x| bowl(x), &p, &rows, &Default::default(), &no).unwrap();
    assert!(r.outcome.status == Status::Converged && r.outcome.x[0] + r.outcome.x[1] >= 1.0 - 1e-12);
}

/// The watcher hears of each iteration once, in order, and can end the run.
#[test]
fn watchers() {
    let p = at(&[2.0, -1.0]);
    let run = |m: usize, last: usize| {
        let mut seen: Vec<(usize, f64)> = Vec::new();
        let mut w = |q: &Progress<'_>| {
            assert!(q.x.len() == 2 && q.violation == 0.0);
            seen.push((q.iters, q.f));
            q.iters == last
        };
        let r = match m {
            0 => powell_watched(&mut |x| bowl(x), &p, &Default::default(), &no, Some(&mut w)),
            1 => minimize_quadratic_watched(&mut |x| bowl(x), &p, &Default::default(), &no, Some(&mut w)),
            _ => minimize_constrained_watched(&mut |x, _| bowl(x), 0, 0, &p, &Default::default(), &no, Some(&mut w)),
        }
        .unwrap();
        (r, seen)
    };
    for m in 0..3 {
        let (r, seen) = run(m, usize::MAX);
        assert_eq!(r.status, Status::Converged);
        assert_eq!(seen.iter().map(|s| s.0).collect::<Vec<_>>(), (1..=r.iters).collect::<Vec<_>>(), "method {m}");
        assert!(seen.windows(2).all(|w| w[1].1 <= w[0].1) && seen[seen.len() - 1].1 >= r.f);
        let (r, seen) = run(m, 1);
        assert_eq!((r.status, r.iters, seen.len()), (Status::Stopped, 1, 1), "method {m}");
    }
}

/// `powell` gives its last directions, and a limit on the rounds ends it before the values of the next one, as in SciPy.
#[test]
fn directions_and_rounds() {
    let mut f = |x: &[f64]| (x[0] - 1.0).powi(2) + (x[1] + 0.5).powi(2) + x[0] * x[1];
    let o = PowellOptions { common: Common { max_iters: 1, ..Default::default() }, ..Default::default() };
    let r = powell(&mut f, &at(&[0.0, 0.0]), &o, &no).unwrap();
    // (SciPy 1.18.1: 16 values, x = (1, -1), the unit directions)
    assert_eq!((r.status, r.evals, r.iters), (Status::IterLimit, 16, 1));
    assert_eq!(r.directions, [[1.0, 0.0], [0.0, 1.0]]);
    let r = powell(&mut f, &at(&[0.0, 0.0]), &Default::default(), &no).unwrap();
    assert_eq!((r.status, r.evals, r.iters), (Status::Converged, 103, 3));
    assert_eq!(r.directions[0], [0.0, 1.0]);
    assert!((r.directions[1][0] - 1.0 / 6.0).abs() < 1e-6 && (r.directions[1][1] + 1.0 / 12.0).abs() < 1e-6);
}

/// A stop while the given directions, or the given simplex, are factored is no fault of theirs.
#[test]
fn cancelled_in_the_checks_of_the_input() {
    let rows = |n: usize, m: usize| (0..m).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.01 }).collect()).collect::<Vec<Vec<f64>>>();
    for last in 0..40 {
        for method in 0..2 {
            let asked = Cell::new(0);
            let cancel = || {
                asked.set(asked.get() + 1);
                asked.get() > last
            };
            let x0 = [0.0; 6];
            let r = if method == 0 {
                powell(&mut |x| bowl(x), &at(&x0), &PowellOptions { directions: Some(rows(6, 6)), ..Default::default() }, &cancel)
            } else {
                nelder_mead(&mut |x| bowl(x), &at(&x0), &NelderMeadOptions { simplex: Some(rows(6, 7)), ..Default::default() }, &cancel)
            };
            match r {
                Err(e) => assert_eq!(e, Error::Cancelled, "{method} {last}"),
                Ok(r) => assert_eq!(r.status, Status::Cancelled, "{method} {last}"),
            }
        }
    }
}
