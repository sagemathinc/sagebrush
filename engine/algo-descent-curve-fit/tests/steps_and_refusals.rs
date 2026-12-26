//! Difference steps, bounds, counted minima and refusals: every case here once gave a wrong answer or a panic.
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
fn line() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] + b[1] * x[0])
}
fn data<'a>(x: &'a [f64], y: &'a [f64]) -> Data<'a> {
    Data { x, k: 1, y, sy: None }
}
fn random(s: &mut u64) -> f64 {
    *s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    (*s >> 11) as f64 / (1u64 << 53) as f64
}
/// b0 + b1 exp(-((x - b2)/b3)^2/2), without and with its gradient.
fn peak(x: &[f64], b: &[f64]) -> f64 {
    b[0] + b[1] * (-0.5 * ((x[0] - b[2]) / b[3]).powi(2)).exp()
}
fn peak_grad(x: &[f64], b: &[f64], g: &mut [f64]) {
    let t = (x[0] - b[2]) / b[3];
    let e = (-0.5 * t * t).exp();
    g.copy_from_slice(&[1.0, e, b[1] * e * t / b[3], b[1] * e * t * t / b[3]]);
}

#[test]
fn a_line_of_any_height_from_a_start_of_zero() {
    // by hand: mean of y 7.45, Sxy = 11.95, Sxx = 17.5: slope 11.95/17.5, intercept 7.45 - 3.5 slope = 5.06;
    // Syy = 8.215, so s^2 = (8.215 - 11.95^2/17.5)/4
    let (m, x, slope) = (line(), [1.0, 2.0, 3.0, 4.0, 5.0, 6.0], 11.95 / 17.5);
    let s2 = (8.215 - 11.95 * slope) / 4.0;
    for u in [1.0, 1e5, 1e10, 1e15, 1e60, 1e100] {
        let y = [5.8, 6.3, 7.2, 7.7, 8.6, 9.1].map(|v| v * u);
        for start in [[0.0, u], [0.0, 0.0], [1.0, 1.0], [1e-20, 1e-20]] {
            let f = Problem::new(&m, data(&x, &y)).fit(&start).unwrap();
            assert_eq!((f.status, f.rank, f.undetermined.len()), (Status::Converged, 2, 0), "{u:e} {start:?}");
            near(f.params[0] / u, 5.06, 1e-9);
            near(f.params[1] / u, slope, 1e-9);
            let se = f.std_errors.unwrap();
            near(se[0] / u, (s2 * (1.0 / 6.0 + 12.25 / 17.5)).sqrt(), 1e-7);
            near(se[1] / u, (s2 / 17.5).sqrt(), 1e-7);
        }
    }
    // errors in both variables, from the same start. The slope is that of Deming's closed form with equal errors
    let u = 1e10;
    let y = [5.8, 6.3, 7.2, 7.7, 8.6, 9.1].map(|v| v * u);
    let (sx, sy) = ([1.0; 6], [u; 6]);
    let f = fit_odr(&m, OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) }, &[0.0, u], &OdrOptions::default()).unwrap();
    let d: f64 = 8.215 - 17.5;
    let slope = (d + (d * d + 4.0 * 11.95 * 11.95).sqrt()) / (2.0 * 11.95);
    assert_eq!((f.status, f.rank), (Status::Converged, 2));
    near(f.params[1] / u, slope, 1e-7);
    near(f.params[0] / u, 7.45 - 3.5 * slope, 1e-7);
}

#[test]
fn differences_agree_with_the_exact_derivative() {
    // peaks whose centre is 1e2 to 1e7 widths from 0, and the check of a right and of a wrong derivative there
    let plain = PointModel::new(peak);
    let exact = PointModel::new(peak).with_grad_b(peak_grad);
    let wrong = PointModel::new(peak).with_grad_b(|x, b, g| {
        peak_grad(x, b, g);
        g[2] *= 1.01;
    });
    let mut s = 11;
    for i in 0..200 {
        let w = 10f64.powf(2.0 * random(&mut s) - 1.0);
        let m = w * 10f64.powf(2.0 + 5.0 * i as f64 / 200.0);
        let x: Vec<f64> = (0..40).map(|i| m + w * (i as f64 / 8.0 - 2.4)).collect();
        let y: Vec<f64> = x.iter().map(|x| peak(&[*x], &[1.0, 5.0, m, w]) + 0.2 * (random(&mut s) - 0.5)).collect();
        let b0 = [1.0, 4.0, m + 0.4 * w, 1.1 * w];
        let f = Problem::new(&plain, data(&x, &y)).fit(&b0).unwrap();
        let mut pr = Problem::new(&exact, data(&x, &y));
        pr.options.check_derivative = true;
        let g = pr.fit(&b0).unwrap();
        assert_eq!((f.status, f.rank, g.status), (Status::Converged, 4, Status::Converged));
        let (sf, sg) = (f.std_errors.unwrap(), g.std_errors.unwrap());
        for k in 0..4 {
            assert!((f.params[k] - g.params[k]).abs() < 1e-4 * sg[k], "{m} {w}");
            near(sf[k], sg[k], 1e-4);
        }
        pr.model = &wrong;
        assert_eq!(pr.fit(&b0).unwrap_err(), Error::WrongDerivative { parameter: 2 });
    }
}

#[test]
fn a_derivative_without_digits_certifies_nothing() {
    // a peak of height 1 on 1e15, where doubles are 1/8 apart
    let m = PointModel::new(peak);
    let x: Vec<f64> = (0..40).map(|i| i as f64 / 8.0 - 2.4).collect();
    let y: Vec<f64> = x.iter().map(|x| peak(&[*x], &[1e15, 1.0, 0.0, 1.0])).collect();
    let f = Problem::new(&m, data(&x, &y)).fit(&[1e15, 0.8, 0.3, 1.2]).unwrap();
    assert_eq!(f.status, Status::Stalled);
}

#[test]
fn a_bound_is_met_exactly() {
    // the free slope is about 1; with b1 <= h < 0.95: b1 = h, b0 = mean(y) - 3.5 h, se(b0) = s/sqrt(8), 7 degrees of freedom
    let m = line();
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let y = [0.1, 1.2, 1.9, 3.2, 3.8, 5.1, 6.2, 6.8];
    for h in 1..=9 {
        for start in -20..h {
            let h = h as f64 / 10.0;
            for sign in [1.0, -1.0] {
                // the same with everything mirrored, for the lower bound
                let y = y.map(|v| v * sign);
                let mut pr = Problem::new(&m, data(&x, &y));
                let wall = if sign > 0.0 { (f64::NEG_INFINITY, h) } else { (-h, f64::INFINITY) };
                pr.options.bounds = Some(vec![(f64::NEG_INFINITY, f64::INFINITY), wall]);
                let f = pr.fit(&[0.0, sign * start as f64 / 10.0]).unwrap();
                assert_eq!((f.status, f.params[1], &f.at_bound[..], f.dof), (Status::Converged, sign * h, &[1][..], 7));
                near(f.params[0], sign * (28.3 / 8.0 - 3.5 * h), 1e-8);
                let se = f.std_errors.as_ref().unwrap();
                near(se[0], (f.rss / 7.0 / 8.0).sqrt(), 1e-8);
                assert!(se[1].is_nan());
            }
        }
    }
}

/// min |A b - y| over the parameters in `free`, the others held at `b`: normal equations by elimination.
fn solve(a: &[[f64; 3]], y: &[f64], free: &[usize], b: &mut [f64; 3]) {
    let q = free.len();
    let mut m = [[0.0; 4]; 3];
    for (r, y) in a.iter().zip(y) {
        let rest = y - (0..3).filter(|k| !free.contains(k)).map(|k| r[k] * b[k]).sum::<f64>();
        for (i, &fi) in free.iter().enumerate() {
            for (j, &fj) in free.iter().enumerate() {
                m[i][j] += r[fi] * r[fj];
            }
            m[i][3] += r[fi] * rest;
        }
    }
    for i in 0..q {
        for k in i + 1..q {
            let t = m[k][i] / m[i][i];
            for j in 0..4 {
                m[k][j] -= t * m[i][j];
            }
        }
    }
    for i in (0..q).rev() {
        let t = (i + 1..q).map(|j| m[i][j] * b[free[j]]).sum::<f64>();
        b[free[i]] = (m[i][3] - t) / m[i][i];
    }
}

#[test]
fn linear_problems_in_a_box() {
    // the minimum over the box by trying all 27 sets of active bounds
    let m = PointModel::new(|x, b| b[0] * x[0] + b[1] * x[1] + b[2] * x[2]);
    let mut s = 12345;
    for _ in 0..1000 {
        let mut u = || 4.0 * random(&mut s) - 2.0;
        let a: Vec<[f64; 3]> = (0..8).map(|_| [u(), u(), u()]).collect();
        let y: Vec<f64> = (0..8).map(|_| u()).collect();
        let w: Vec<(f64, f64)> = (0..3).map(|_| (0.4 * u() - 0.2, 0.4 * u() + 0.2)).map(|(a, b)| (a.min(b), a.max(b))).collect();
        let t: Vec<f64> = w.iter().map(|w| w.0 + (w.1 - w.0) * (0.25 * u() + 0.5)).collect();
        let start: Vec<f64> = t.iter().zip(&w).map(|(t, w)| t.clamp(w.0, w.1)).collect();
        let rss = |b: &[f64]| a.iter().zip(&y).map(|(r, y)| (y - r[0] * b[0] - r[1] * b[1] - r[2] * b[2]).powi(2)).sum::<f64>();
        let mut best = (f64::INFINITY, [0.0; 3]);
        for set in 0..27 {
            let side = [set % 3, set / 3 % 3, set / 9];
            let mut b = [0.0; 3];
            for k in 0..3 {
                b[k] = if side[k] == 1 { w[k].0 } else { w[k].1 };
            }
            let free: Vec<usize> = (0..3).filter(|&k| side[k] == 0).collect();
            solve(&a, &y, &free, &mut b);
            if (0..3).all(|k| b[k] >= w[k].0 && b[k] <= w[k].1) && rss(&b) < best.0 {
                best = (rss(&b), b);
            }
        }
        let x: Vec<f64> = a.concat();
        let mut pr = Problem::new(&m, Data { x: &x, k: 3, y: &y, sy: None });
        pr.options.bounds = Some(w.clone());
        let f = pr.fit(&start).unwrap();
        assert_eq!(f.status, Status::Converged);
        for k in 0..3 {
            assert!((f.params[k] - best.1[k]).abs() < 1e-7, "{f:?} {best:?}");
            assert_eq!(f.at_bound.contains(&k), best.1[k] == w[k].0 || best.1[k] == w[k].1);
        }
    }
}

#[test]
fn one_minimum_is_counted_once() {
    // convex problems: the minimum has a parameter 0, a cost of 0, or neither
    let m = line();
    let x = [0.0, 1.0, 2.0, 3.0];
    for (y, b, cost) in [([1.0, 0.0, 5.0, 6.0], [0.0, 2.0], 6.0), ([0.0, 2.0, 4.0, 6.0], [0.0, 2.0], 0.0), ([1.0, 3.0, 5.0, 7.0], [1.0, 2.0], 0.0), ([1.0, 2.0, 4.0, 4.0], [1.1, 1.1], 0.7)] {
        let r = multi_start(&Problem::new(&m, data(&x, &y)), &[(-5.0, 5.0); 2], 20).unwrap();
        assert_eq!((r.minima.len(), r.minima[0].hits, r.failed), (1, 20, 0), "{:?}", r.minima);
        assert!((r.minima[0].cost - cost).abs() < 1e-12);
        assert!(r.minima[0].params.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-7));
    }
    // two minima, b = 2 and b = -2, that differ in nothing but the sign, stay two; also when they are close together
    for c in [2.0, 1e-3] {
        let m = PointModel::new(|x, b| b[0] * b[0] * x[0]);
        let r = multi_start(&Problem::new(&m, data(&[1.0, 2.0], &[c * c, 2.0 * c * c])), &[(-3.0, 4.0)], 20).unwrap();
        assert_eq!((r.minima.len(), r.minima[0].hits + r.minima[1].hits + r.failed), (2, 20));
    }
    // only the sum of the two parameters is determined: one minimum, not one for every start
    let m = PointModel::new(|x, b| (b[0] + b[1]) * x[0]);
    let r = multi_start(&Problem::new(&m, data(&[1.0, 2.0, 3.0], &[1.0, 2.0, 4.0])), &[(-5.0, 5.0); 2], 20).unwrap();
    assert_eq!(r.minima.len(), 1);
}

#[test]
fn a_loss_that_gives_no_row_a_weight() {
    let m = line();
    let (x, y) = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [101.0, 103.5, 105.0, 107.5, 109.0, 111.5]);
    let mut pr = Problem::new(&m, data(&x, &y));
    pr.options.loss = Loss::Bisquare;
    pr.options.scale = Scale::Fixed(4.685);
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    assert_eq!((f.status, f.iterations), (Status::Stalled, 0));
    assert!(f.certificate.relative_offset.is_nan() && f.certificate.cos_angle.is_nan() && f.certificate.scaled_gradient.is_nan() && !f.certificate.at_rounding_level);
    assert!(matches!(multi_start(&pr, &[(0.0, 1.0); 2], 5), Err(Error::NotAvailable(_))));
    // from near by there is a fit
    let f = pr.fit(&[98.0, 2.0]).unwrap();
    assert!(f.status == Status::Converged && (f.params[0] - 99.0).abs() < 0.3 && (f.params[1] - 2.1).abs() < 0.1);
    // one row with weight does not determine two parameters
    let f = pr.fit(&[0.0, 101.0]).unwrap();
    assert_eq!((f.status, f.rank), (Status::Stalled, 2));
    // the squared loss: a decay so fast that no row sees it
    let decay = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp());
    let f = Problem::new(&decay, data(&x, &y)).fit(&[1.0, 1000.0]).unwrap();
    assert_eq!((f.status, f.rank, f.undetermined.len()), (Status::Stalled, 0, 2));
    let o = OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None };
    let f = fit_odr(&decay, o, &[1.0, 1000.0], &OdrOptions::default()).unwrap();
    assert_eq!((f.status, f.rank), (Status::Stalled, 0));
    assert!(f.certificate.relative_offset.is_nan());
}

#[test]
fn the_rank_never_exceeds_the_rows() {
    let q = PointModel::new(|x, b| b.iter().rev().fold(0.0, |s, b| s * x[0] + b));
    for p in 2..=8 {
        for n in 1..p {
            let x: Vec<f64> = (1..=n).map(|i| i as f64).collect();
            let y: Vec<f64> = x.iter().map(|x| 2.0 * x - 1.0).collect();
            let mut pr = Problem::new(&q, data(&x, &y));
            pr.options.rank_tol = 0.0;
            let f = pr.fit(&vec![1.0; p]).unwrap();
            assert!(f.rank <= n && f.dof == n - f.rank && f.std_errors.is_none(), "{f:?}");
            assert_eq!(f.undetermined.len(), p - f.rank);
        }
    }
    // equal columns: rounding errors are no second direction, whatever the tolerance
    let m = PointModel::new(|x, b| b[0] * x[0] + b[1] * (3.0 * x[0])).with_grad_b(|x, _, g| (g[0], g[1]) = (x[0], 3.0 * x[0]));
    let x = [0.1, 0.7, 1.3, 1.9];
    let mut pr = Problem::new(&m, data(&x, &x));
    pr.options.rank_tol = 0.0;
    assert_eq!(pr.fit(&[1.0, 1.0]).unwrap().rank, 1);
}

#[test]
fn a_fit_of_another_problem() {
    let x: Vec<f64> = (0..10).map(|i| i as f64 / 2.0).collect();
    let y = [5.1, 3.6, 2.9, 2.05, 1.75, 1.35, 1.4, 1.1, 1.2, 1.05];
    let three = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let f = Problem::new(&three, data(&x, &y)).fit(&[4.0, 1.0, 1.0]).unwrap();
    let m = line();
    let mut bounds = Problem::new(&m, data(&x, &y));
    bounds.options.bounds = Some(vec![(-9.0, 9.0); 2]);
    let mut typical = Problem::new(&m, data(&x, &y));
    typical.options.typical = Some(vec![1.0; 2]);
    let refused = |pr: &Problem, f: &Fit| {
        assert!(matches!(pr.bands(f, &[1.0], BandKind::Curve, 0.9, None), Err(Error::Shape(_))));
        assert!(matches!(pr.function(f, &|b| b[0], 0.9), Err(Error::Shape(_))));
        assert!(matches!(pr.profile(f, 0, 0.9, 1), Err(Error::Shape(_))));
        assert!(matches!(pr.lack_of_fit(f), Err(Error::Shape(_))));
        assert!(matches!(pr.criteria(f), Err(Error::Shape(_))));
    };
    refused(&bounds, &f);
    refused(&typical, &f);
    // other rows
    let short = Problem::new(&three, data(&x[..9], &y[..9]));
    assert!(matches!(short.profile(&f, 0, 0.9, 1), Err(Error::Shape(_))) && matches!(short.criteria(&f), Err(Error::Shape(_))));
    // public vectors that were cut
    let own = Problem::new(&three, data(&x, &y));
    for cut in 0..5 {
        let mut g = f.clone();
        match cut {
            0 => g.params.truncate(1),
            1 => g.residuals.truncate(1),
            2 => g.fitted.truncate(1),
            3 => g.leverage.as_mut().unwrap().truncate(1),
            _ => g.std_errors.as_mut().unwrap().truncate(1),
        }
        refused(&own, &g);
        assert!(matches!(g.sandwich(Sandwich::Hc3), Err(Error::Shape(_))));
    }
    // a robust fit has no profile, also when the options were changed afterwards
    let mut pr = Problem::new(&m, data(&x, &y));
    pr.options.loss = Loss::Huber;
    let r = pr.fit(&[1.0, 1.0]).unwrap();
    pr.options.loss = Loss::Squared;
    assert!(matches!(pr.profile(&r, 0, 0.9, 1), Err(Error::NotAvailable(_))));
    assert!(matches!(pr.criteria(&r), Err(Error::NotAvailable(_))) && matches!(pr.lack_of_fit(&r), Err(Error::NotAvailable(_))));
}

#[test]
fn criteria_follow_the_errors_of_the_fit() {
    let (m, x, y, sy) = (line(), [0.0, 1.0, 2.0, 3.0], [0.1, 1.2, 1.9, 3.2], [0.1; 4]);
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: Some(&sy) });
    pr.options.errors = Errors::Absolute;
    let f = pr.fit(&[0.0, 1.0]).unwrap();
    let c = pr.criteria(&f).unwrap();
    pr.options.errors = Errors::Relative;
    assert_eq!(pr.criteria(&f).unwrap(), c);
    assert_eq!(c.k, 2);
}

#[test]
fn narrow_boxes() {
    // b0 in [99, 99.001], where the free intercept is lower: b0 = 99, b1 = (sum x y - 99 sum x)/sum x^2
    let m = line();
    let (x, y) = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [100.9, 103.0, 104.9, 107.0, 108.9, 111.0]);
    let sxy: f64 = x.iter().zip(&y).map(|(x, y)| x * (y - 99.0)).sum();
    let mut pr = Problem::new(&m, data(&x, &y));
    for width in [1e-3, 1e-6, 1e-9] {
        pr.options.bounds = Some(vec![(99.0, 99.0 + width), (0.0, 10.0)]);
        let f = pr.fit(&[99.0 + 0.5 * width, 2.0]).unwrap();
        assert_eq!((f.status, f.params[0], &f.at_bound[..]), (Status::Converged, 99.0, &[0][..]));
        near(f.params[1], sxy / 91.0, 1e-9);
    }
    pr.options.bounds = Some(vec![(99.0, 99.0 + 1e-13), (0.0, 10.0)]);
    let e = pr.fit(&[99.0, 2.0]).unwrap_err();
    assert_eq!(e, Error::NarrowBounds { parameter: 0 });
    assert_eq!(e.to_string(), "the bounds of parameter 0 are too close together for a difference derivative");
}

#[test]
fn arrays_that_are_too_short_and_values_that_overflow() {
    let top = halton(u64::MAX, 3).unwrap();
    assert!(top.iter().all(|v| *v < 1.0) && top[0] == 1.0 - f64::EPSILON / 2.0);
    let m = line().with_grad_b(|x, _, g| (g[0], g[1]) = (1.0, x[0])).with_grad_x(|_, b, g| g[0] = b[1]);
    let x = [0.0, 1.0];
    let rows = Rows::new(&x, 2, 1).unwrap();
    assert!(m.jac_b(rows, &[1.0, 2.0], &mut [0.0; 3]).is_err() && m.jac_x(rows, &[1.0, 2.0], &mut [0.0]).is_err());
    let mut g = GlobalModel::new(vec![DataSet { model: &m, x: &x, k: 1, y: &x, sy: None, map: vec![0, 1] }]).unwrap();
    let rows = Rows::new(&[0.0, 1.0, 0.0, 2.0], 2, 2).unwrap();
    assert!(g.eval(rows, &[1.0, 2.0], &mut [0.0]).is_err() && g.jac_b(rows, &[1.0, 2.0], &mut [0.0; 3]).is_err());
    assert_eq!(g.row(0, &[7.0]), [0.0, 7.0]);
    g.k = 0;
    assert!(g.row(0, &[7.0]).is_empty());
    // the squares of the residuals overflow
    let d = OdrData { x: &[1.0, 2.0, 3.0], k: 1, sx: None, y: Some(&[1e200, -1e200, 1e200]), sy: None };
    assert!(matches!(fit_odr(&line(), d, &[0.0, 1.0], &OdrOptions::default()), Err(Error::Option(_))));
}

#[test]
fn the_orthogonal_offset_counts_the_rank() {
    // y = (b0 + b1) x^2, two rows, stopped after one step: rank 1 of 2 parameters, so offset^2 = |r_T|^2 / |r_N|^2,
    // with the same complement of the tangent space as in `orthogonal_certificate`
    let m = PointModel::new(|x, b| (b[0] + b[1]) * x[0] * x[0]);
    let d = OdrData { x: &[1.0, 2.0], k: 1, sx: None, y: Some(&[1.0, 9.0]), sy: None };
    let f = fit_odr(&m, d, &[20.0, 20.0], &OdrOptions { max_iter: 1, ..Default::default() }).unwrap();
    assert_eq!((f.rank, f.dof, f.iterations), (1, 1, 1));
    let (b, t) = (f.params[0] + f.params[1], [1.0 + f.delta[0], 2.0 + f.delta[1]]);
    let (u, h) = ([t[1] * t[1], -t[0] * t[0]], [2.0 * b * t[0], 2.0 * b * t[1]]);
    let along: f64 = (0..2).map(|i| u[i] * (f.eps[i] - h[i] * f.delta[i])).sum();
    let normal2 = along * along / (0..2).map(|i| u[i] * u[i] * (1.0 + h[i] * h[i])).sum::<f64>();
    near(f.certificate.relative_offset, (f.sum / normal2 - 1.0).sqrt(), 1e-6);
}
