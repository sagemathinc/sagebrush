//! Linear parameters, errors in both variables, bounds, many starts, shared parameters, coverage.
mod common;
use common::digits;
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs().max(1e-300) || a == b, "{a:?} is not {b:?}");
}

#[test]
fn osborne_and_variable_projection() {
    // minima published by More, Garbow and Hillstrom, problems 17 and 19
    let x1: Vec<f64> = (0..33).map(|i| 10.0 * i as f64).collect();
    let x2: Vec<f64> = (0..65).map(|i| i as f64 / 10.0).collect();
    let b1 = [0.5, 1.5, -1.0, 0.01, 0.02];
    let b2 = [1.3, 0.65, 0.65, 0.7, 0.6, 3.0, 5.0, 7.0, 2.0, 4.5, 5.5];
    for (name, x, y, b0, linear, rss) in [
        ("Osborne1", &x1, &common::OSBORNE1[..], &b1[..], vec![0, 1, 2], 5.46489e-5),
        ("Osborne2", &x2, &common::OSBORNE2[..], &b2[..], vec![0, 1, 2, 3], 4.01377e-2),
    ] {
        let m = common::model(name, true);
        let mut pr = Problem::new(&*m, Data { x, k: 1, y, sy: None });
        let plain = pr.fit(b0).unwrap();
        near(plain.rss, rss, 1e-5);
        pr.options.linear = linear;
        for kind in [Separable::Full, Separable::Kaufman] {
            pr.options.separable = kind;
            let f = pr.fit(b0).unwrap();
            assert_eq!(f.status, Status::Converged);
            for (a, b) in f.params.iter().zip(&plain.params) {
                near(*a, *b, 1e-10);
            }
            for (a, b) in f.std_errors.unwrap().iter().zip(plain.std_errors.as_ref().unwrap()) {
                near(*a, *b, 1e-8);
            }
        }
    }
}

#[test]
fn projection_needs_no_start_for_linear_parameters() {
    let s = &common::ALL[3]; // Lanczos3
    let m = common::model(s.name, false);
    let (x, y) = common::data(s);
    let mut pr = Problem::new(&*m, Data { x: &x, k: 1, y: &y, sy: None });
    pr.options.linear = vec![0, 2, 4];
    let f = pr.fit(&[0.0, 0.3, 0.0, 5.5, 0.0, 7.6]).unwrap();
    for (a, b) in f.params.iter().zip(s.params) {
        assert!(digits(*a, *b) > 6.0);
    }
    pr.options.linear = vec![1];
    assert_eq!(pr.fit(s.start[1]).unwrap_err(), Error::NotLinear { parameter: 1 });
    // b0 b1 is linear in each, but not in both
    let p = PointModel::new(|x, b| b[0] * b[1] * x[0]);
    let mut pr = Problem::new(&p, Data { x: &x, k: 1, y: &y, sy: None });
    pr.options.linear = vec![0, 1];
    assert!(matches!(pr.fit(&[1.0, 1.0]), Err(Error::NotLinear { .. })));
}

fn line() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] + b[1] * x[0])
}

#[test]
fn orthogonal_regression() {
    // (0,0), (1,2), (2,1) with equal errors: slope 1 and intercept 0 exactly, sum of squares 1
    let m = line();
    let (x, y) = ([0.0, 1.0, 2.0], [0.0, 2.0, 1.0]);
    let f = fit_odr(&m, OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None }, &[0.3, 0.5], &OdrOptions::default()).unwrap();
    assert_eq!(f.status, Status::Converged);
    assert!((f.params[0]).abs() < 1e-7 && (f.params[1] - 1.0).abs() < 1e-7, "{:?}", f.params);
    near(f.sum, 1.0, 1e-12);
    // sx = 0 is ordinary least squares, here with NIST's Misra1a and its certified values
    let s = &common::ALL[0];
    let m = common::model(s.name, false);
    let (x, y) = common::data(s);
    let f = fit_odr(&*m, OdrData { x: &x, k: 1, sx: Some(&[0.0; 14]), y: Some(&y), sy: None }, s.start[1], &OdrOptions::default()).unwrap();
    for (a, b) in f.params.iter().chain(f.std_errors.as_ref().unwrap()).zip(s.params.iter().chain(s.sd)) {
        near(*a, *b, 1e-7);
    }
    assert!(f.delta.iter().all(|d| *d == 0.0));
    // a fixed parameter: the line through the origin; slope from the closed form of the principal axis
    let (x, y) = ([1.0, 2.0, 3.0], [1.0, 3.0, 2.0]);
    let o = OdrOptions { fixed: vec![0], ..Default::default() };
    let f = fit_odr(&line(), OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None }, &[0.0, 0.5], &o).unwrap();
    // sum xx = 14, yy = 14, xy = 13: slope 1, sum = 14 - 13
    near(f.params[1], 1.0, 1e-7);
    near(f.sum, 1.0, 1e-12);
    assert_eq!((f.params[0], f.std_errors.as_ref().unwrap()[0], f.dof), (0.0, 0.0, 2));
}

#[test]
fn implicit_circle() {
    // four points at distance 1 +- 0.1 from the origin in turn: by symmetry the centre stays, radius 1
    let x = [1.1, 0.0, 0.0, 0.9, -1.1, 0.0, 0.0, -0.9];
    let m = PointModel::new(|x, b| (x[0] - b[0]).powi(2) + (x[1] - b[1]).powi(2) - b[2] * b[2]);
    let f = fit_odr(&m, OdrData { x: &x, k: 2, sx: None, y: None, sy: None }, &[0.05, -0.03, 1.2], &OdrOptions::default()).unwrap();
    assert_eq!(f.status, Status::Converged);
    assert!(f.params[0].abs() < 1e-7 && f.params[1].abs() < 1e-7);
    near(f.params[2], 1.0, 1e-9);
    near(f.sum, 0.04, 1e-9);
    assert!(f.infeasibility < 1e-10);
    assert_eq!(f.sum, f.sum_x);
}

#[test]
fn bounds_and_fixed_parameters() {
    // y = b0 + b1 x with b1 <= 1: b1 = 1 and b0 the mean of y - x
    let (x, y) = ([0.0, 1.0, 2.0, 3.0], [0.0, 2.5, 3.5, 6.5]);
    let m = line();
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    pr.options.bounds = Some(vec![(-10.0, 10.0), (0.0, 1.0)]);
    let f = pr.fit(&[0.0, 0.5]).unwrap();
    assert_eq!((f.status, f.params[1], &f.at_bound[..], f.free, f.dof), (Status::Converged, 1.0, &[1][..], 1, 3));
    near(f.params[0], 1.625, 1e-9);
    // residuals -1.625, -0.125, -0.125, 1.875: rss 6.1875, s^2 = rss/3, se(b0) = s/2
    near(f.rss, 6.1875, 1e-12);
    near(f.std_errors.as_ref().unwrap()[0], (6.1875f64 / 3.0).sqrt() / 2.0, 1e-9);
    assert!(f.std_errors.unwrap()[1].is_nan());
    // the same by fixing it
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    pr.options.fixed = vec![1];
    let f = pr.fit(&[0.0, 1.0]).unwrap();
    near(f.params[0], 1.625, 1e-9);
    assert_eq!((f.std_errors.unwrap()[1], f.at_bound.len()), (0.0, 0));
    // a profile that meets the bound, and one that never ends: y = exp(-b x) has a limit for b -> infinity
    let m = PointModel::new(|x, b| (-b[0] * x[0]).exp());
    let (x, y) = ([1.0, 2.0, 3.0], [0.05, -0.04, 0.03]);
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    let f = pr.fit(&[1.0]).unwrap();
    let p = pr.profile(&f, 0, 0.95, 2).unwrap();
    assert_eq!((p.upper.kind, p.upper.value, p.lower.kind), (LimitKind::Open, f64::INFINITY, LimitKind::Crossing));
    pr.options.bounds = Some(vec![(0.0, 20.0)]);
    let f = pr.fit(&[1.0]).unwrap();
    let p = pr.profile(&f, 0, 0.95, 2).unwrap();
    assert_eq!((p.upper.kind, p.upper.value), (LimitKind::Bound, 20.0));
}

#[test]
fn robust_scale_weights_and_geodesic() {
    // the geodesic acceleration changes the path, not the minimum
    for name in ["Lanczos3", "MGH17", "Bennett5"] {
        let s = common::ALL.iter().find(|s| s.name == name).unwrap();
        let m = common::model(name, true);
        let (x, y) = common::data(s);
        let mut pr = Problem::new(&*m, Data { x: &x, k: 1, y: &y, sy: None });
        let slow = pr.fit(s.start[0]).unwrap();
        pr.options.geodesic = true;
        let f = pr.fit(s.start[0]).unwrap();
        assert!(f.iterations < slow.iterations, "{name}");
        for (a, b) in f.params.iter().zip(s.params) {
            assert!(digits(*a, *b) > 7.0, "{name}");
        }
    }
}

#[test]
fn starts_and_shared_parameters() {
    // sin(b x) on a grid has several minima; the best is the true one
    let x: Vec<f64> = (0..30).map(|i| i as f64 / 6.0).collect();
    let y: Vec<f64> = x.iter().map(|x| (3.0 * x).sin()).collect();
    let m = PointModel::new(|x, b| (b[0] * x[0]).sin());
    let pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    let r = multi_start(&pr, &[(0.0, 8.0)], 40).unwrap();
    near(r.best.params[0], 3.0, 1e-9);
    assert!(r.minima.len() > 2 && r.minima[0].cost < 1e-20 && r.minima[1].cost > 1.0);
    assert_eq!(r.minima.iter().map(|m| m.hits).sum::<usize>() + r.failed, 40);

    // two lines with one slope: the slope is the pooled one, sum of Sxy / sum of Sxx
    let l = line();
    let (x1, y1) = ([0.0, 1.0, 2.0], [0.0, 1.5, 2.0]);
    let (x2, y2) = ([0.0, 2.0, 4.0, 6.0], [5.0, 6.0, 9.5, 11.0]);
    let set = |x, y, map| DataSet { model: &l, x, k: 1, y, sy: None, map };
    let g = GlobalModel::new(vec![set(&x1, &y1, vec![0, 2]), set(&x2, &y2, vec![1, 2])]).unwrap();
    let pr = Problem::new(&g, g.data());
    let f = pr.fit(&[0.0, 0.0, 0.0]).unwrap();
    // Sxx = 2 + 20, Sxy = 2 + 21.5
    let b = 23.5 / 22.0;
    near(f.params[2], b, 1e-9);
    near(f.params[0], 7.0 / 6.0 - b, 1e-8);
    near(f.params[1], 7.875 - 3.0 * b, 1e-9);
    let parts = g.parts(&f);
    // sum of squares of a set: Syy - 2 b Sxy + b^2 Sxx, with Syy1 = 13/6
    let syy2 = 25.0 + 36.0 + 90.25 + 121.0 - 4.0 * 7.875 * 7.875;
    near(parts[0], 13.0 / 6.0 - 2.0 * b * 2.0 + b * b * 2.0, 1e-11);
    near(parts[1], syy2 - 2.0 * b * 21.5 + b * b * 20.0, 1e-11);
    near(f.rss, parts[0] + parts[1], 1e-12);
    let at = pr.bands(&f, &g.row(1, &[3.0]), BandKind::Curve, 0.95, None).unwrap();
    near(at[0].value, 7.875, 1e-9);
}

#[test]
fn undetermined_directions() {
    // y = (b0 + b1) x + b2: only the sum of b0 and b1 is determined
    let m = PointModel::new(|x, b| (b[0] + b[1]) * x[0] + b[2]);
    let (x, y) = ([0.0, 1.0, 2.0, 3.0], [1.0, 2.1, 2.9, 4.2]);
    let pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    let f = pr.fit(&[1.0, 2.0, 0.0]).unwrap();
    assert_eq!((f.rank, f.free, f.dof, f.undetermined.len()), (2, 3, 2, 1));
    let d = &f.undetermined[0];
    assert!((d[0] + d[1]).abs() < 1e-6 && d[2] == 0.0 && (d[0].abs() - 1.0).abs() < 1e-6);
    let se = f.std_errors.as_ref().unwrap();
    assert!(se[0].is_infinite() && se[1].is_infinite() && se[2].is_finite());
    // the same line with two parameters; its slope is 5.2/5
    let two = line();
    let q = Problem::new(&two, Data { x: &x, k: 1, y: &y, sy: None });
    let g = q.fit(&[0.0, 0.0]).unwrap();
    near(se[2], g.std_errors.as_ref().unwrap()[0], 1e-8);
    near(f.params[0] + f.params[1], 1.04, 1e-9);
    let sum = pr.function(&f, &|b| b[0] + b[1], 0.95).unwrap();
    near(sum.se, g.std_errors.as_ref().unwrap()[1], 1e-8);
    assert!(pr.function(&f, &|b| b[0], 0.95).unwrap().se.is_infinite());
    let c = f.covariance.as_ref().unwrap();
    assert!(c.entry(0, 0).unwrap().is_infinite() && c.entry(0, 2).unwrap().is_nan() && c.entry(0, 9).is_none() && c.entry(9, 0).is_none());
    assert!(matches!(pr.profile(&f, 0, 0.95, 2), Err(Error::NotAvailable(_))));
    // the curve itself is determined
    assert!(pr.bands(&f, &[1.5], BandKind::Curve, 0.95, None).unwrap()[0].se.is_finite());
}

/// 2000 simulated data sets of y = 10 exp(-0.5 x), sigma 0.3: how often the 95 % limits hold the truth.
#[test]
fn coverage() {
    let mut state = 20261225u64;
    let mut uniform = || {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((state >> 11) as f64 + 0.5) / (1u64 << 53) as f64
    };
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp());
    let x: Vec<f64> = (0..12).map(|i| i as f64 / 3.0).collect();
    let (mut t, mut p) = ([0; 2], [0; 2]);
    for _ in 0..2000 {
        let y: Vec<f64> = x
            .iter()
            .map(|x| {
                let z = (-2.0 * uniform().ln()).sqrt() * (2.0 * std::f64::consts::PI * uniform()).cos();
                10.0 * (-0.5 * x).exp() + 0.3 * z
            })
            .collect();
        let pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
        let f = pr.fit(&[8.0, 0.4]).unwrap();
        for (k, truth) in [(0, 10.0), (1, 0.5)] {
            let l = f.limits(0.95).unwrap()[k];
            t[k] += usize::from(l.0 < truth && truth < l.1);
            let q = pr.profile(&f, k, 0.95, 0).unwrap();
            p[k] += usize::from(q.lower.value < truth && truth < q.upper.value);
        }
    }
    println!("coverage of 2000: t limits {t:?}, profile limits {p:?}");
    // 1900 +- 4 standard deviations of the binomial law
    for c in t.iter().chain(&p) {
        assert!((1861..=1939).contains(c), "{t:?} {p:?}");
    }
}
