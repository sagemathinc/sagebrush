//! The inputs of the third round: false profile limits, values with few digits, rounding errors that belong to one row only.
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
fn data<'a>(x: &'a [f64], y: &'a [f64]) -> Data<'a> {
    Data { x, k: 1, y, sy: None }
}
fn random(s: &mut u64) -> f64 {
    *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    (*s >> 11) as f64 / (1u64 << 53) as f64
}
/// v with fewer digits: rounded to multiples of d, or to single precision for d < 0.
fn coarse(v: f64, d: f64) -> f64 {
    if d < 0.0 {
        v as f32 as f64
    } else {
        (v / d).round() * d
    }
}
fn two_rates() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2] * (-b[3] * x[0]).exp())
}
const X: [f64; 10] = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0];

#[test]
fn the_largest_double_is_no_limit() {
    // the numbers: 40 digits, by the minimiser of check/check.py (check/make_expected.py, `limits`)
    let m = two_rates();
    let y = [5.9, 3.9, 2.9, 2.3, 1.9, 1.6, 1.1, 0.6, 0.4, 0.1];
    let pr = Problem::new(&m, data(&X, &y));
    let f = pr.fit(&[5.0, 0.2, 6.0, 1.2]).unwrap();
    assert_eq!((f.status, f.rank), (Status::Converged, 4));
    let p = pr.profile(&f, 3, 0.95, 1).unwrap();
    assert_eq!(p.lower.kind, LimitKind::Crossing);
    near(p.lower.value, 0.858519709551907, 1e-8);
    // tau rises to 2.10607 and stays there, below the critical value 2.44691; b2 grows like exp(b3) until doubles end
    assert_eq!((p.upper.kind, p.better), (LimitKind::Edge, None));
    near(p.critical, 2.446911851144969, 1e-9);
    near(p.points[2].tau, 2.1060717287, 1e-5);
    let p = pr.profile(&f, 0, 0.95, 1).unwrap();
    assert_eq!((p.lower.kind, p.upper.kind), (LimitKind::Crossing, LimitKind::Crossing));
    near(p.lower.value, 4.40196558340989, 1e-8);
    near(p.upper.value, 6.21057724349513, 1e-8);
}

#[test]
fn limits_do_not_depend_on_the_way_of_the_search() {
    // at these limits b3 has run to infinity, where the first row costs nothing: the values are those of one exponential through the
    // other nine rows; for the last data the two rates are nearly equal. 40 digits, as above
    let m = two_rates();
    let far = [5.0, 0.2, 6.0, 1.2];
    for (y, start, k, side, want) in [
        ([6.02, 3.77, 2.99, 2.3, 1.84, 1.65, 1.24, 0.57, 0.52, 0.29], far, 0, 1, 6.09015888706031),
        ([5.91, 3.83, 3.02, 2.16, 1.97, 1.49, 1.0, 0.64, 0.44, 0.48], far, 0, 1, 6.37075891865054),
        ([2.44, 2.51, 2.35, 1.62, 1.43, 0.92, 0.45, 0.17, 0.08, 0.26], [-20.0, 0.7, 21.0, 0.4], 1, 0, 0.242726163153873),
        ([2.44, 2.51, 2.35, 1.62, 1.43, 0.92, 0.45, 0.17, 0.08, 0.26], [-20.0, 0.7, 21.0, 0.4], 1, 1, 3.52107530736879),
    ] {
        let mut pr = Problem::new(&m, data(&X, &y));
        let f = pr.fit(&start).unwrap();
        assert_eq!((f.status, f.rank), (Status::Converged, 4));
        for (linear, separable) in [(vec![], Separable::Full), (vec![0, 2], Separable::Full), (vec![0, 2], Separable::Kaufman)] {
            (pr.options.linear, pr.options.separable) = (linear, separable);
            let p = pr.profile(&f, k, 0.95, 1).unwrap();
            let l = [p.lower, p.upper][side];
            assert_eq!(l.kind, LimitKind::Crossing);
            near(l.value, want, 1e-7);
        }
    }
}

#[test]
fn a_fit_of_other_rows_is_refused() {
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let (x, y) = ([0.0, 1.0, 2.0, 3.0, 4.0, 5.0], [0.1, 0.9, 2.2, 2.9, 4.1, 4.8]);
    let f = Problem::new(&m, data(&x, &y)).fit(&[0.0, 1.0]).unwrap();
    // fewer rows; and as many, but not the same ones
    let short = Problem::new(&m, data(&x[..5], &y[..5]));
    let (x7, y7) = ([0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [f64::NAN, 0.1, 0.9, 2.2, 2.9, 4.1, 4.8]);
    let mut moved = Problem::new(&m, data(&x7, &y7));
    moved.options.nan = Nan::Omit;
    for pr in [short, moved] {
        assert!(matches!(pr.bands(&f, &[1.0], BandKind::Curve, 0.95, None), Err(Error::Shape(_))));
        assert!(matches!(pr.function(&f, &|b| b[0], 0.95), Err(Error::Shape(_))));
        assert!(matches!(pr.profile(&f, 0, 0.95, 1), Err(Error::Shape(_))));
        assert!(matches!(pr.criteria(&f), Err(Error::Shape(_))));
        assert!(matches!(pr.lack_of_fit(&f), Err(Error::Shape(_))));
    }
}

#[test]
fn functions_with_few_digits() {
    // y = b0 + x/2: se(b0) = s/sqrt(12) by hand; g = (5 - b0)/0.5 has twice that
    let m = PointModel::new(|x, b| b[0] + 0.5 * x[0]);
    let x: Vec<f64> = (0..12).map(f64::from).collect();
    let e: Vec<f64> = x.iter().map(|x| 0.1 * (5.0 * x).sin()).collect();
    let y: Vec<f64> = x.iter().zip(&e).map(|(x, e)| 1.7 + 0.5 * x + e).collect();
    let mean = e.iter().sum::<f64>() / 12.0;
    let s = (e.iter().map(|e| (e - mean).powi(2)).sum::<f64>() / 11.0).sqrt();
    let want = 2.0 * s / 12f64.sqrt();
    let pr = Problem::new(&m, data(&x, &y));
    let f = pr.fit(&[1.0]).unwrap();
    for d in [-1.0, 1e-13, 1e-12, 1e-10, 1e-8, 1e-6] {
        near(pr.function(&f, &|b| coarse((5.0 - b[0]) / 0.5, d), 0.95).unwrap().se, want, 2e-3);
        // found by bisection, as somebody would who asks at which x the line reaches 5
        let root = |b: &[f64]| {
            let (mut l, mut h) = (0.0, 30.0);
            while h - l > d.abs().min(1e-7) {
                let c = 0.5 * (l + h);
                if b[0] + 0.5 * c < 5.0 { l = c } else { h = c }
            }
            0.5 * (l + h)
        };
        near(pr.function(&f, &root, 0.95).unwrap().se, want, 2e-3);
    }
    // 500 lines, two parameters, the exact formula in full precision as the judge
    let m2 = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let (mut seed, mut refused) = (5, 0);
    for _ in 0..500 {
        let y: Vec<f64> = x.iter().map(|x| 1.7 + 0.5 * x + 0.35 * (random(&mut seed) - 0.5)).collect();
        let pr = Problem::new(&m2, data(&x, &y));
        let f = pr.fit(&[1.0, 1.0]).unwrap();
        let se = |d: f64| pr.function(&f, &|b| if d == 0.0 { (5.0 - b[0]) / b[1] } else { coarse((5.0 - b[0]) / b[1], d) }, 0.95).map(|b| b.se);
        let right = se(0.0).unwrap();
        near(se(-1.0).unwrap(), right, 6e-5);
        near(se(1e-6).unwrap(), right, 5e-4);
        match se(1e-4) {
            Ok(v) => near(v, right, 6e-3),
            Err(e) => {
                assert_eq!(e, Error::RoughDerivative { row: 0 });
                refused += 1;
            }
        }
    }
    assert!(refused < 25, "{refused}");
    // a function that does not change at all has the error 0
    assert_eq!(pr.function(&f, &|_| 3.0, 0.95).unwrap().se, 0.0);
    // at 1e15 doubles are 1/8 apart: enough for a straight function, whose steps may be long
    near(pr.function(&f, &|b| 1e15 + (5.0 - b[0]) / 0.5, 0.95).unwrap().se, want, 2e-3);
    // too few for a curved one: refused, not guessed
    let no = pr.function(&f, &|b| 1e15 + (20.0 * b[0]).sin(), 0.95).unwrap_err();
    assert_eq!(no, Error::RoughDerivative { row: 0 });
    assert_eq!(no.to_string(), "the values have too few digits for a derivative by differences (row 0)");
    // a kink at the estimate has no derivative
    let b0 = f.params[0];
    assert_eq!(pr.function(&f, &|b| (b[0] - b0).abs(), 0.95).unwrap_err(), Error::RoughDerivative { row: 0 });
    // the curve's band is refused by the row that has no digits
    let steep = PointModel::new(|x, b| if x[0] > 100.0 { 1e15 + (20.0 * b[0]).sin() } else { b[0] + 0.5 * x[0] });
    let pr = Problem::new(&steep, data(&x, &y));
    assert_eq!(pr.bands(&f, &[1.0, 2.0, 101.0], BandKind::Curve, 0.95, None).unwrap_err(), Error::RoughDerivative { row: 2 });
    near(pr.bands(&f, &[1.0, 2.0], BandKind::Curve, 0.95, None).unwrap()[1].se, want / 2.0, 1e-6);
}

#[test]
fn models_with_few_digits() {
    // the same problems with the plain model and with its values rounded: the same minimum, or no `Converged`
    let plain = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let x: Vec<f64> = (0..12).map(|i| i as f64 * 0.6).collect();
    let (sx, sy) = ([0.03; 12], [0.05; 12]);
    let mut s = 77;
    let mut stalled = 0;
    for i in 0..500 {
        let t = [1.0 + 4.0 * random(&mut s), 0.3 + random(&mut s), random(&mut s)];
        let y: Vec<f64> = x.iter().map(|x| t[0] * (-t[1] * x).exp() + t[2] + 0.17 * (random(&mut s) - 0.5)).collect();
        let b0 = t.map(|t| t * (0.7 + 0.6 * random(&mut s)));
        let odr = OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) };
        let f = Problem::new(&plain, data(&x, &y)).fit(&b0).unwrap();
        let g = fit_odr(&plain, odr, &b0, &OdrOptions::default()).unwrap();
        assert_eq!((f.status, g.status), (Status::Converged, Status::Converged));
        for d in if i < 25 { &[-1.0, 1e-12, 1e-10, 1e-8][..] } else { &[-1.0] } {
            let d = *d;
            let m = PointModel::new(move |x, b| coarse(b[0] * (-b[1] * x[0]).exp() + b[2], d));
            let fc = Problem::new(&m, data(&x, &y)).fit(&b0).unwrap();
            let gc = fit_odr(&m, odr, &b0, &OdrOptions::default()).unwrap();
            stalled += usize::from(gc.status != Status::Converged);
            assert_eq!(fc.status, Status::Converged, "{d:e} {fc:?}");
            for k in 0..3 {
                let (sf, sg) = (f.std_errors.as_ref().unwrap()[k], g.std_errors.as_ref().unwrap()[k]);
                assert!((fc.params[k] - f.params[k]).abs() < 0.01 * sf && (gc.params[k] - g.params[k]).abs() < 0.01 * sg, "{d:e}");
                near(fc.std_errors.as_ref().unwrap()[k], sf, 0.01);
                if gc.status == Status::Converged {
                    near(gc.std_errors.as_ref().unwrap()[k], sg, 0.01);
                }
            }
        }
    }
    assert!(stalled < 10, "{stalled}");
}

#[test]
fn few_digits_on_a_high_background() {
    // a peak of height 1 on 1e10, where doubles are 2e-6 apart: the point is found, but the derivatives are good to 0.5 % only
    let m = PointModel::new(|x, b| b[0] + b[1] * (-0.5 * ((x[0] - b[2]) / b[3]).powi(2)).exp());
    let x: Vec<f64> = (0..40).map(|i| i as f64 / 8.0 - 2.4).collect();
    let run = |bg: f64| {
        let y: Vec<f64> = x.iter().enumerate().map(|(i, x)| bg + (-0.5 * x * x).exp() + 0.05 * (i as f64 * 1.7).sin()).collect();
        let b0 = [bg, 0.8, 0.3, 1.2];
        let f = Problem::new(&m, data(&x, &y)).fit(&b0).unwrap();
        let g = fit_odr(&m, OdrData { x: &x, k: 1, sx: Some(&[0.03; 40]), y: Some(&y), sy: Some(&[0.03; 40]) }, &b0, &OdrOptions::default()).unwrap();
        ((f.status, f.params), (g.status, g.params), f.std_errors.unwrap())
    };
    let ((sf, pf), (sg, pg), se) = run(1.0);
    assert_eq!((sf, sg), (Status::Converged, Status::Converged));
    let ((tf, qf), (tg, qg), _) = run(1e10);
    assert_eq!((tf, tg), (Status::Stalled, Status::Stalled));
    for k in 1..4 {
        assert!((pf[k] - qf[k]).abs() < 0.02 * se[k] && (pg[k] - qg[k]).abs() < 0.02 * se[k]);
    }
}

#[test]
fn shifts_that_are_still_missing_are_seen() {
    // y = b0 + x with equal errors: b0 = mean(y - x) = 3.95, d = (y - x - b0)/2. Started at b0 with shifts 0 and
    // stopped after one step, which is damped by 0.001: b0 is right, but the shifts miss a part in 1000
    let m = PointModel::new(|x, b| b[0] + x[0]).with_grad_b(|_, _, g| g[0] = 1.0).with_grad_x(|_, _, g| g[0] = 1.0);
    let (x, y) = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [5.8, 6.3, 7.2, 7.7, 8.6, 9.1]);
    let q = OdrData { x: &x, k: 1, sx: Some(&[1.0; 6]), y: Some(&y), sy: Some(&[1.0; 6]) };
    let run = |max_iter| fit_odr(&m, q, &[3.95], &OdrOptions { max_iter, ..Default::default() }).unwrap();
    let (one, all) = (run(1), run(100));
    near(all.params[0], 3.95, 1e-12);
    near(all.delta[0], 0.425, 1e-9);
    assert_eq!(all.status, Status::Converged);
    near(one.params[0], 3.95, 1e-14);
    assert!((one.delta[0] - 0.425).abs() > 1e-5);
    assert!(!one.certificate.at_rounding_level && one.certificate.cos_angle > 1e-5, "{:?}", one.certificate);
}

#[test]
fn exact_data_far_from_the_origin() {
    // y = 0.3 (x - a) without noise: b0 x and b1 are large and cancel, so that the values have fewer digits than y
    let m = PointModel::new(|x, b| b[0] * x[0] - b[1]);
    for a in [1e6, 1e8] {
        let x: Vec<f64> = (0..6).map(|i| a + i as f64).collect();
        let y: Vec<f64> = x.iter().map(|x| 0.3 * (x - a)).collect();
        let f = Problem::new(&m, data(&x, &y)).fit(&[1.0, 0.9 * a]).unwrap();
        let g = fit_odr(&m, OdrData { x: &x, k: 1, sx: Some(&[1.0; 6]), y: Some(&y), sy: Some(&[1.0; 6]) }, &[1.0, 0.9 * a], &OdrOptions::default()).unwrap();
        for (status, c, p) in [(f.status, f.certificate, f.params), (g.status, g.certificate, g.params)] {
            assert_eq!((status, c.at_rounding_level), (Status::Converged, true));
            near(p[0], 0.3, 1e-7);
            near(p[1], 0.3 * a, 1e-7);
        }
    }
    // the same with small x and the large number inside the model
    let a = 1e6;
    let inside = PointModel::new(move |x, b| b[0] * (x[0] + a) - b[1]);
    let x: Vec<f64> = (0..6).map(f64::from).collect();
    let y: Vec<f64> = x.iter().map(|x| 0.3 * x).collect();
    let g = fit_odr(&inside, OdrData { x: &x, k: 1, sx: Some(&[1.0; 6]), y: Some(&y), sy: Some(&[1.0; 6]) }, &[1.0, 0.9 * a], &OdrOptions::default()).unwrap();
    assert_eq!((g.status, g.certificate.at_rounding_level), (Status::Converged, true), "{g:?}");
    near(g.params[0], 0.3, 1e-7);
}

#[test]
fn residuals_fitted_to_zeros() {
    // y = 0 and the data inside the model: large values at the start say nothing about the rounding errors at the end
    let d = |x: f64| 3.0 * (0.2 * x).exp() + 0.1 * ((7.0 * x) % 3.0 - 1.0);
    let x: Vec<f64> = (0..11).map(f64::from).collect();
    let (zeros, y) = ([0.0; 11], x.iter().map(|x| d(*x)).collect::<Vec<_>>());
    let inside = PointModel::new(|x, b| b[0] * (b[1] * x[0]).exp() - d(x[0]));
    let outside = PointModel::new(|x, b| b[0] * (b[1] * x[0]).exp());
    let mut pr = Problem::new(&inside, data(&x, &zeros));
    for (limit, status) in [(3, Status::IterationLimit), (10, Status::IterationLimit), (1000, Status::Stalled)] {
        pr.options.max_iter = limit;
        let f = pr.fit(&[3.0, 5.0]).unwrap();
        assert_eq!((f.status, f.certificate.at_rounding_level), (status, false), "{limit}");
    }
    let f = pr.fit(&[2.5, 0.25]).unwrap();
    let g = Problem::new(&outside, data(&x, &y)).fit(&[2.5, 0.25]).unwrap();
    assert_eq!((f.status, g.status), (Status::Converged, Status::Converged));
    near(f.params[0], g.params[0], 1e-9);
    near(f.params[1], g.params[1], 1e-9);
    near(f.rss, g.rss, 1e-9);
    // an exact solution is still recognised by its rounding errors
    let exact = PointModel::new(|x, b| b[0] * (b[1] * x[0]).exp() - 3.0 * (0.2 * x[0]).exp());
    let f = Problem::new(&exact, data(&x, &zeros)).fit(&[2.0, 0.3]).unwrap();
    assert_eq!((f.status, f.certificate.at_rounding_level), (Status::Converged, true));
    near(f.params[0], 3.0, 1e-9);
    near(f.params[1], 0.2, 1e-9);
}

/// exp(-b0 x) + b1 x^2/(1 + x) through (0, 1): the row at 0 fits exactly for all b, whatever its weight.
fn pinned() -> (PointModel<'static>, PointModel<'static>, Vec<f64>, [f64; 9]) {
    let f = |x: &[f64], b: &[f64]| (-b[0] * x[0]).exp() + b[1] * x[0] * x[0] / (1.0 + x[0]);
    let g = |x: &[f64], b: &[f64], g: &mut [f64]| {
        g[0] = -x[0] * (-b[0] * x[0]).exp();
        g[1] = x[0] * x[0] / (1.0 + x[0]);
    };
    (PointModel::new(f), PointModel::new(f).with_grad_b(g), (0..9).map(|i| i as f64 * 0.5).collect(), [1.0, 0.74, 0.58, 0.60, 0.61, 0.66, 0.76, 0.87, 0.99])
}

#[test]
fn one_heavy_row_does_not_judge_the_others() {
    let (diff, exact, x, y) = pinned();
    let (sx, mut sy) = ([0.0; 9], [0.03; 9]);
    let want = {
        // without that row: it says nothing about b
        let mut pr = Problem::new(&exact, Data { x: &x[1..], k: 1, y: &y[1..], sy: Some(&sy[1..]) });
        pr.options.errors = Errors::Absolute;
        pr.fit(&[2.0, 1.0]).unwrap()
    };
    assert_eq!(want.status, Status::Converged);
    for e in [2, 10, 14, 16, 17, 18, 20, 30] {
        sy[0] = 10f64.powi(-e);
        for m in [&diff, &exact] {
            let mut pr = Problem::new(m, Data { x: &x, k: 1, y: &y, sy: Some(&sy) });
            pr.options.errors = Errors::Absolute;
            let f = pr.fit(&[2.0, 1.0]).unwrap();
            let g = fit_odr(m, OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) }, &[3.0, 0.1], &OdrOptions { errors: Errors::Absolute, ..Default::default() }).unwrap();
            assert_eq!((f.status, g.status), (Status::Converged, Status::Converged), "1e-{e}");
            near(f.rss, want.rss, 1e-7);
            near(g.sum, want.rss, 1e-7);
            for k in 0..2 {
                near(f.params[k], want.params[k], 1e-6);
                near(g.params[k], want.params[k], 1e-6);
                near(f.std_errors.as_ref().unwrap()[k], want.std_errors.as_ref().unwrap()[k], 1e-5);
                near(g.std_errors.as_ref().unwrap()[k], want.std_errors.as_ref().unwrap()[k], 1e-5);
            }
        }
        // a robust scale: the median of the residuals is not 0
        let mut pr = Problem::new(&diff, Data { x: &x, k: 1, y: &y, sy: Some(&sy) });
        (pr.options.loss, pr.options.scale) = (Loss::Huber, Scale::Mad(1.345));
        assert_eq!(pr.fit(&[1.0, 0.2]).unwrap().status, Status::Converged);
    }
}

#[test]
fn a_heavy_row_does_not_join_two_minima() {
    // y = 1 + b^2 x + b x^2/30 has a minimum near b = 2 and a worse one near b = -2; the row at 0 is exact for all b
    let m = PointModel::new(|x, b| 1.0 + b[0] * b[0] * x[0] + b[0] * x[0] * x[0] / 30.0);
    let x = [0.0, 1.0, 2.0, 3.0];
    let y = x.map(|x| 1.0 + 4.0 * x + 2.0 * x * x / 30.0);
    for sy in [1.0, 1e-17, 1e-25] {
        let sy = [sy, 1.0, 1.0, 1.0];
        let r = multi_start(&Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: Some(&sy) }), &[(-5.0, 5.0)], 20).unwrap();
        assert_eq!((r.minima.len(), r.failed), (2, 0), "{:?}", r.minima);
        near(r.minima[0].params[0], 2.0, 1e-9);
        assert!((r.minima[1].params[0] + 2.0).abs() < 0.1 && r.minima[1].cost > 1e-3);
    }
}

#[test]
fn bands_choose_their_steps_row_by_row() {
    // the curve falls over 16 decades; at x = 18 only b2 exp(-b3 x) is left, whose gradient is known
    let f = |x: &[f64], b: &[f64]| b[0] * (-b[1] * x[0]).exp() + b[2] * (-b[3] * x[0]).exp();
    let diff = PointModel::new(f);
    let exact = PointModel::new(f).with_grad_b(|x, b, g| {
        (g[0], g[2]) = ((-b[1] * x[0]).exp(), (-b[3] * x[0]).exp());
        (g[1], g[3]) = (-x[0] * b[0] * g[0], -x[0] * b[2] * g[2]);
    });
    let x: Vec<f64> = (0..40).map(|i| i as f64 * 0.5).collect();
    for a in [1e11, 1e14, 1e16] {
        let mut s = 9;
        let v: Vec<f64> = x.iter().map(|x| f(&[*x], &[a, 3.0, 1.0, 0.1])).collect();
        let y: Vec<f64> = v.iter().map(|v| v * (0.92 + 0.16 * random(&mut s))).collect();
        let sy: Vec<f64> = v.iter().map(|v| 0.05 * v).collect();
        let grid = x.clone();
        let bands = |m, x: &[f64]| {
            let pr = Problem::new(m, Data { x: &grid, k: 1, y: &y, sy: Some(&sy) });
            let f = pr.fit(&[1.1 * a, 2.9, 1.1, 0.11]).unwrap();
            assert_eq!(f.status, Status::Converged);
            pr.bands(&f, x, BandKind::Curve, 0.95, None).unwrap()
        };
        let (all, one, right) = (bands(&diff, &x), bands(&diff, &[18.0]), bands(&exact, &x));
        near(one[0].se, right[36].se, 1e-5);
        for (a, r) in all.iter().zip(&right) {
            near(a.se, r.se, 1e-5);
        }
    }
}

#[test]
fn levels_that_doubles_cannot_tell_from_0_are_refused() {
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let (x, y) = ([0.0, 1.0, 2.0, 3.0], [0.1, 0.9, 2.2, 2.9]);
    let pr = Problem::new(&m, data(&x, &y));
    let f = pr.fit(&[0.0, 1.0]).unwrap();
    let g = fit_odr(&m, OdrData { x: &x, k: 1, sx: Some(&[1.0; 4]), y: Some(&y), sy: Some(&[1.0; 4]) }, &[0.0, 1.0], &OdrOptions::default()).unwrap();
    for level in [1e-17, 0.0, 1.0, f64::NAN] {
        assert!(matches!(f.limits(level), Err(Error::Option(_))));
        assert!(matches!(g.limits(level), Err(Error::Option(_))));
        assert!(matches!(pr.profile(&f, 0, level, 1), Err(Error::Option(_))));
        assert!(matches!(pr.bands(&f, &x, BandKind::Curve, level, None), Err(Error::Option(_))));
        assert!(matches!(pr.function(&f, &|b| b[0], level), Err(Error::Option(_))));
    }
    assert!(f.limits(1e-9).unwrap()[0].0 < f.params[0]);
}

#[test]
fn far_tails_of_t() {
    // 60 digits, mpmath: half the regularised incomplete beta function
    near(dist::t_sf(1e170, 0.5), 3.2070097541422290034e-86, 1e-11);
    near(dist::t_sf(1e101, 1.0), 3.1830988618379067154e-102, 1e-11);
    near(dist::t_sf(-1e170, 0.5), 1.0, 0.0);
}
