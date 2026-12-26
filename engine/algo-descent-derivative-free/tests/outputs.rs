//! Output fields and small rules that no other test fixed.  Expected values by hand from the definitions in SPEC.md, in exact fractions, or from
//! SciPy 1.18.1 as a black box (tests/data/mod.rs); the source stands at each test.
mod data;
use data::*;
use sagebrush_dfo::*;

fn no() -> bool {
    false
}
fn at(x0: &[f64]) -> Problem<'_> {
    Problem { x0, ..Default::default() }
}
fn traced() -> Common {
    Common { trace: 5000, ..Default::default() }
}
fn near(a: &[f64], b: &[f64], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(p, q)| (p - q).abs() <= tol), "{a:?} is not {b:?}");
}

/// f = x + 2y has a value only on the axes, first radius = last radius = 1/2.  By hand: after the first set the one step, of length 1/2 along -(1, 2),
/// has no value, and the run ends: one iteration, no repair.  Best points: -1/2 on the y axis for the symmetric set of 5 points (f = -1), the start
/// for the simplex (0, 0), (1/2, 0), (0, 1/2).  For the residuals (1e3 + x + 2y) the sum of squares is best at the start, 1e6.
#[test]
fn every_field_of_the_model_methods() {
    let f = |x: &[f64]| if x[0] == 0.0 || x[1] == 0.0 { x[0] + 2.0 * x[1] } else { f64::NAN };
    let p = at(&[0.0, 0.0]);
    let o = LinearOptions { common: traced(), rho_begin: 0.5, rho_end: 0.5, ..Default::default() };
    let q = minimize_quadratic(&mut |x| f(x), &p, &QuadraticOptions { common: traced(), rho_begin: 0.5, rho_end: 0.5, points: 0 }, &no).unwrap();
    // The constraints 1 + x >= 0 and y = 1/4 with f constant: the violations at the three points are 1/4, 1/4 and 1/4.
    let mut g = |x: &[f64], c: &mut [f64]| {
        (c[0], c[1]) = (1.0 + x[0], x[1] - 0.25);
        f(x)
    };
    let one = LinearOptions { common: Common { max_evals: 3, ..traced() }, ..o.clone() };
    let c = minimize_constrained(&mut g, 1, 1, &p, &one, &no).unwrap();
    let u = minimize_constrained(&mut |x, _| f(x), 0, 0, &p, &o, &no).unwrap();
    let l = least_squares(&mut |x, r| r[0] = 1e3 + f(x), 1, &p, &o, &no).unwrap();
    let row = |r: &Outcome| (r.status, r.evals, r.iters, r.restarts, r.trace.len());
    assert_eq!(row(&q), (Status::Converged, 6, 1, 0, 6));
    assert_eq!(row(&u), (Status::Converged, 4, 1, 0, 4));
    assert_eq!(row(&l), (Status::Converged, 4, 1, 0, 4));
    assert_eq!(row(&c), (Status::EvalLimit, 3, 1, 0, 3));
    assert_eq!((&q.x[..], q.f, q.f_start, q.radius, q.violation, q.values.len(), q.noise_level), (&[0.0, -0.5][..], -1.0, 0.0, 0.5, 0.0, 0, 0.0));
    assert_eq!((&u.x[..], u.f, u.f_start, u.radius, u.violation, u.values.len(), u.noise_level), (&[0.0, 0.0][..], 0.0, 0.0, 0.5, 0.0, 0, 0.0));
    assert_eq!((&l.x[..], l.f, l.f_start, l.radius, l.violation, &l.values[..], l.noise_level), (&[0.0, 0.0][..], 1e6, 1e6, 0.5, 0.0, &[1e3][..], 0.0));
    assert_eq!((&c.x[..], c.f, c.f_start, c.radius, c.violation, &c.values[..], c.noise_level), (&[0.0, 0.0][..], 0.0, 0.0, 0.5, 0.25, &[1.0, -0.25][..], 0.0));
    let points: Vec<_> = c.trace.iter().map(|e| (e.x.clone(), e.f, e.violation)).collect();
    assert_eq!(points, [(vec![0.0, 0.0], 0.0, 0.25), (vec![0.5, 0.0], 0.5, 0.25), (vec![0.0, 0.5], 1.0, 0.25)]);
}

/// `restarts` of the model methods counts the repairs of the interpolation set.  A repair is seen from outside: it is the only step that evaluates
/// points which differ from an earlier point in one coordinate only.  The linear models put one point on each axis, at equal distances.
/// The quadratic models replace the points they cannot keep by points of the first pattern, here one or two on an axis through the best point.
#[test]
fn repairs_are_counted() {
    let o = LinearOptions { common: traced(), rho_begin: 0.1, ..Default::default() };
    let r = minimize_constrained(&mut |x, c| ((c[0], c[1]) = (x[0] * x[1] - 1.0, x[0]), x[0] + x[1]).1, 2, 0, &at(&[5.0, 0.3]), &o, &no).unwrap();
    let t = &r.trace;
    let mut repairs = 0;
    for i in 3..t.len() - 1 {
        let (a, b) = (&t[i].x, &t[i + 1].x);
        repairs += usize::from(t[..i].iter().any(|e| e.x[1] == a[1] && e.x[0] == b[0] && a[0] != e.x[0] && a[0] - e.x[0] == b[1] - e.x[1]));
    }
    assert_eq!((repairs, r.restarts), (12, 12));

    let o = QuadraticOptions { common: traced(), ..Default::default() };
    let r = minimize_quadratic(&mut |x| x[0].floor() + x[1].floor().abs(), &at(&[3.0, 2.0]), &o, &no).unwrap();
    let t = &r.trace;
    let (mut repairs, mut last) = (0, 0);
    for i in 5..t.len() {
        let best = t[..i].iter().fold(&t[0], |b, e| if e.f < b.f { e } else { b });
        if (best.x[0] == t[i].x[0]) != (best.x[1] == t[i].x[1]) {
            repairs += usize::from(last + 1 != i);
            last = i;
        }
    }
    assert_eq!((repairs, r.restarts), (6, 6));
}

/// -x with values up to 9 only, from 0 with first radius 1.  By hand: the steps succeed and double the radius, 2, 4, 8; the next one, to 16, has no value,
/// and each step without a value halves the radius: 12, 10, 9.  `iters` counts these seven steps.
#[test]
fn a_step_without_a_value_halves_the_radius() {
    let o = LinearOptions { common: Common { max_iters: 7, ..traced() }, ..Default::default() };
    let r = minimize_constrained(&mut |x, _| if x[0] <= 9.0 + 1e-6 { -x[0] } else { f64::NAN }, 0, 0, &at(&[0.0]), &o, &no).unwrap();
    near(&r.trace.iter().map(|e| e.x[0]).collect::<Vec<_>>(), &[0.0, 1.0, 2.0, 4.0, 8.0, 16.0, 12.0, 10.0, 9.0], 1e-6);
    assert_eq!((r.status, r.iters, r.evals), (Status::IterLimit, 7, 9));
}

/// The bounded line search ends when the interval is as short as 2/3 of its tolerance 1e-4 (plus rounding); boxes a little wider show the third.
/// Values and rounds from SciPy.
#[test]
fn powell_in_a_box_as_narrow_as_the_tolerance() {
    for (width, x, want) in [(1.3e-4, SP_PW_NARROW_X, SP_PW_NARROW), (1.05e-4, SP_PW_NARROWER_X, SP_PW_NARROWER)] {
        let p = Problem { x0: &[0.5e-4], lower: Some(&[0.0]), upper: Some(&[width]), scale: None };
        let r = powell(&mut |x| 1e8 * (x[0] - 0.3e-4) * (x[0] - 0.3e-4), &p, &PowellOptions::default(), &no).unwrap();
        assert_eq!((r.status, r.evals, r.iters), (Status::Converged, want.1, want.2), "{width}");
        near(&r.x, x, 1e-18);
    }
}

/// After a collapse the edges keep their proportions.  theta = 0.999 calls the simplex collapsed at the first test, after n = 2 iterations.
/// In exact fractions: (1, 1), (2, 1), (1, 5) become (3/4, -1), (1, 1), (7/4, -1) on x^2 + y^2; the size is 2, so the new edges, of the proportions
/// 1 : 4 and the other sign, are (-1/2, 0) and (0, -2).
#[test]
fn nelder_mead_rebuilds_in_proportion() {
    let o = NelderMeadOptions {
        common: Common { max_iters: 2, ..traced() },
        simplex: Some(vec![vec![1.0, 1.0], vec![2.0, 1.0], vec![1.0, 5.0]]),
        theta: 0.999,
        restarts: 1,
        ..Default::default()
    };
    let r = nelder_mead(&mut |x| x[0] * x[0] + x[1] * x[1], &at(&[0.0, 0.0]), &o, &no).unwrap();
    let n = r.trace.len();
    assert_eq!((&r.trace[n - 2].x[..], &r.trace[n - 1].x[..]), (&[0.25, -1.0][..], &[0.75, -3.0][..]));
    assert_eq!((r.status, r.iters, r.restarts, r.evals), (Status::IterLimit, 2, 1, n));
}

/// 1.05 x0 is beyond the range of a double and there is no bound to go to: the vertex is 0.95 x0.
#[test]
fn nelder_mead_at_the_end_of_the_range() {
    let o = NelderMeadOptions { common: traced(), ..Default::default() };
    let r = nelder_mead(&mut |x| (x[0] / 1e300).abs(), &at(&[1.75e308]), &o, &no).unwrap();
    assert_eq!(r.trace[1].x, [0.95 * 1.75e308]);
}

/// `forcing` c asks for a fall of more than c |step|^2 with the true length of the step.  The directions of the second Halton poll have |d|^2 =
/// 0.390625^2 + 0.921875^2 = 1.00244140625 (exact fractions, tests/data/mod.rs), so at step 1/2 the fall must exceed 0.25061: 0.2503 fails, 0.2508 does not.
#[test]
fn forcing_uses_the_length_of_the_step() {
    let d = HALTON_2[4];
    assert_eq!(d[0] * d[0] + d[1] * d[1], 1.00244140625);
    for (fall, step) in [(0.2503, 0.5), (0.2508, 1.0)] {
        let o = PatternOptions { common: Common { max_iters: 2, ..traced() }, forcing: 1.0, ..Default::default() };
        let r = pattern_search(&mut |x| if x == [0.0, 0.0] { 0.0 } else { -fall }, &at(&[0.0, 0.0]), &Default::default(), &o, &no).unwrap();
        assert_eq!((r.outcome.status, r.poll_step, &r.center[..], r.center_f, r.conforming), (Status::IterLimit, step, &[0.0, 0.0][..], 0.0, true));
    }
}

/// The start may break x + y <= 1 by 8 (n + 1) eps (|a|.|x| + |b|) = 7.5e-15 (row normalised), not by more.
#[test]
fn the_tolerance_of_a_linear_constraint() {
    let c = LinearConstraints { a: vec![vec![1.0, 1.0]], b: vec![1.0] };
    let run = |y: f64| pattern_search(&mut |x| x[0] * x[0] + x[1] * x[1], &at(&[0.5, y]), &c, &PatternOptions::default(), &no).map(|r| r.outcome.status);
    assert_eq!(run(0.5 + 4e-15), Ok(Status::Converged));
    assert_eq!(run(0.5 + 2e-14), Err(Error::StartInfeasible));
}

/// The seven noise samples in the box [0, 3/5]^2 from its corner: spacing 1 does not fit, so the seventh lies in the far corner and the others are
/// 1/10 apart in each coordinate.
#[test]
fn noise_samples_fit_into_the_box() {
    let noise = NoiseOptions { level: NoiseLevel::Estimate(1.0), ..Default::default() };
    let common = Common { noise, max_evals: 8, ..Default::default() };
    let p = Problem { x0: &[0.0, 0.0], lower: Some(&[0.0, 0.0]), upper: Some(&[0.6, 0.6]), scale: None };
    for m in 0..6 {
        let mut seen = Vec::new();
        let mut f = |x: &[f64]| {
            seen.push(x.to_vec());
            1.0 + x[0] + x[1]
        };
        match m {
            0 => nelder_mead(&mut f, &p, &NelderMeadOptions { common, ..Default::default() }, &no),
            1 => pattern_search(&mut f, &p, &Default::default(), &PatternOptions { common, ..Default::default() }, &no).map(|r| r.outcome),
            2 => powell(&mut f, &p, &PowellOptions { common, ..Default::default() }, &no),
            3 => minimize_quadratic(&mut f, &p, &QuadraticOptions { common, ..Default::default() }, &no),
            4 => minimize_constrained(&mut |x, _| f(x), 0, 0, &p, &LinearOptions { common, ..Default::default() }, &no),
            _ => least_squares(&mut |x, r| r[0] = f(x), 1, &p, &LinearOptions { common, ..Default::default() }, &no),
        }
        .unwrap();
        assert_eq!(seen.len(), 8, "{m}");
        for (k, x) in seen[1..].iter().enumerate() {
            near(x, &[0.1 * k as f64; 2], 1e-15);
        }
    }
}

/// +1, -1, ...: all k-th differences are 2^k in size, so sigma_1 = sqrt 2 (More and Wild's formula).  5 and 1000 values are the limits.
#[test]
fn noise_of_five_and_of_a_thousand_values() {
    for count in [5, 1000] {
        let v: Vec<f64> = (0..count).map(|i| if i % 2 == 0 { 1.0 } else { -1.0 }).collect();
        let e = estimate_noise(&v).unwrap();
        assert!(e.order == 1 && (e.level - 2f64.sqrt()).abs() < 1e-14, "{e:?}");
    }
}
