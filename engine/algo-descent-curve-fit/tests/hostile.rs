//! Input meant to break it: every case must give an error value or an honest result, never a panic or a hang.
mod common;
use curve_fit::*;
use std::cell::Cell;

fn line() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] + b[1] * x[0])
}
fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
fn data<'a>(x: &'a [f64], y: &'a [f64], sy: Option<&'a [f64]>) -> Data<'a> {
    Data { x, k: 1, y, sy }
}

#[test]
fn bad_arguments() {
    let m = line();
    let (x, y) = ([0.0, 1.0, 2.0, 3.0], [1.0, 2.0, 2.5, 4.5]);
    let fit = |d: Data, b: &[f64]| Problem::new(&m, d).fit(b).map(|_| ()).unwrap_err();
    assert!(matches!(fit(data(&[], &[], None), &[0.0, 0.0]), Error::Empty(_)));
    assert!(matches!(fit(data(&x, &y, None), &[]), Error::Empty(_)));
    assert!(matches!(fit(data(&x[..3], &y, None), &[0.0, 0.0]), Error::Shape(_)));
    assert!(matches!(fit(data(&x, &y, Some(&[1.0])), &[0.0, 0.0]), Error::Shape(_)));
    assert!(matches!(fit(data(&x, &y, None), &[f64::NAN, 0.0]), Error::Option(_)));
    assert_eq!(fit(Data { x: &x, k: usize::MAX, y: &y, sy: None }, &[0.0, 0.0]).to_string(), "x must have as many rows as y has entries");
    for bad in [0.0, -1.0, f64::INFINITY, 1e-320] {
        assert_eq!(fit(data(&x, &y, Some(&[1.0, 1.0, bad, 1.0])), &[0.0, 0.0]), Error::BadSigma { row: 2 });
    }
    assert_eq!(fit(data(&x, &[1.0, f64::NAN, 2.0, 3.0], None), &[0.0, 0.0]), Error::BadData { row: 1 });
    assert_eq!(fit(data(&[0.0, 1.0, 2.0, f64::INFINITY], &y, None), &[0.0, 0.0]), Error::BadData { row: 3 });
    let with = |f: &dyn Fn(&mut FitOptions)| {
        let mut pr = Problem::new(&m, data(&x, &y, None));
        f(&mut pr.options);
        pr.fit(&[0.0, 1.0]).map(|_| ()).unwrap_err()
    };
    assert_eq!(with(&|o| o.errors = Errors::Absolute), Error::MissingErrors);
    assert!(matches!(with(&|o| o.fixed = vec![2]), Error::Empty(_)));
    assert!(matches!(with(&|o| o.linear = vec![9]), Error::Empty(_)));
    assert!(matches!(with(&|o| o.bounds = Some(vec![(0.0, 1.0)])), Error::Shape(_)));
    assert_eq!(with(&|o| o.bounds = Some(vec![(0.0, 1.0), (2.0, 3.0)])), Error::OutsideBounds { parameter: 1 });
    assert_eq!(with(&|o| o.bounds = Some(vec![(f64::NAN, 1.0), (0.0, 3.0)])), Error::OutsideBounds { parameter: 0 });
    assert!(matches!(with(&|o| o.scale = Scale::Fixed(0.0)), Error::Option(_)));
    assert!(matches!(with(&|o| o.offset_tol = f64::NAN), Error::Option(_)));
    assert!(matches!(with(&|o| o.radius = 0.0), Error::Option(_)));
    assert!(matches!(with(&|o| o.max_iter = 0), Error::Option(_)));
    assert!(matches!(with(&|o| o.typical = Some(vec![1.0, -1.0])), Error::Option(_)));
    assert!(matches!(with(&|o| (o.linear, o.loss) = (vec![0], Loss::Huber)), Error::Option(_)));
    assert!(matches!(with(&|o| (o.linear, o.bounds) = (vec![0], Some(vec![(0.0, 1.0); 2]))), Error::Option(_)));
    let pr = Problem::new(&m, data(&x, &y, None));
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    assert!(matches!(f.limits(1.0), Err(Error::Option(_))));
    assert!(matches!(pr.profile(&f, 7, 0.9, 1), Err(Error::Empty(_))));
    assert!(matches!(pr.profile(&f, 0, f64::NAN, 1), Err(Error::Option(_))));
    assert!(matches!(pr.bands(&f, &[f64::NAN], BandKind::Curve, 0.9, None), Err(Error::BadData { row: 0 })));
    assert!(matches!(pr.bands(&f, &[1.0], BandKind::Curve, 0.9, Some(&[])), Err(Error::Shape(_))));
    assert_eq!(pr.bands(&f, &[], BandKind::ObservationsSimultaneous, 0.9, None), Ok(vec![]));
    assert!(matches!(pr.lack_of_fit(&f), Err(Error::NotAvailable(_))));
    assert!(matches!(multi_start(&pr, &[(0.0, f64::INFINITY)], 3), Err(Error::Option(_))));
    assert!(matches!(multi_start(&pr, &[(0.0, 1.0); 2], 0), Err(Error::Option(_))));
    assert!(matches!(GlobalModel::new(vec![]), Err(Error::Empty(_))));
    // a data set that names a parameter that does not exist
    let g = GlobalModel::new(vec![DataSet { model: &m, x: &x, k: 1, y: &y, sy: None, map: vec![0, 5] }]).unwrap();
    assert!(matches!(Problem::new(&g, g.data()).fit(&[0.0, 0.0]), Err(Error::Model(_))));
}

#[test]
fn many_parameters() {
    // the discrete sum of 60 bumps: linear, 60 parameters, 120 data
    let m = PointModel::new(|x, b| b.iter().enumerate().map(|(k, c)| c * (-(x[0] - k as f64).powi(2)).exp()).sum());
    let x: Vec<f64> = (0..120).map(|i| i as f64 / 2.0).collect();
    let y: Vec<f64> = x.iter().map(|x| (0.3 * x).sin()).collect();
    let mut pr = Problem::new(&m, data(&x, &y, None));
    let f = pr.fit(&[0.1; 60]).unwrap();
    assert_eq!((f.status, f.rank, f.dof), (Status::Converged, 60, 60));
    pr.options.linear = (0..60).collect();
    let g = pr.fit(&[0.0; 60]).unwrap();
    assert!((f.rss - g.rss).abs() <= 1e-9 * f.rss);
}

#[test]
fn nan_rows() {
    let m = line();
    let (x, y) = ([0.0, 1.0, f64::NAN, 2.0, 3.0], [1.0, 2.0, 0.0, f64::NAN, 4.0]);
    let mut pr = Problem::new(&m, data(&x, &y, None));
    pr.options.nan = Nan::Omit;
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    assert_eq!((&f.rows[..], f.dof), (&[0, 1, 4][..], 1));
    near(f.params[0], 1.0, 1e-9);
    near(f.params[1], 1.0, 1e-9);
    let all = [f64::NAN; 5];
    pr.data.y = &all;
    assert!(matches!(pr.fit(&[0.0, 0.0]), Err(Error::Empty(_))));
}

#[test]
fn too_few_data() {
    let m = line();
    // n = p: relative errors do not exist, absolute ones do: se(b0) = sy0, se(b1) = hypot(sy0, sy1)
    let sy = [0.3, 0.4];
    let mut pr = Problem::new(&m, data(&[0.0, 1.0], &[1.0, 3.0], Some(&sy)));
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    assert_eq!((f.status, f.dof), (Status::Interpolates, 0));
    assert!(f.std_errors.is_none() && f.covariance.is_none() && f.sigma.is_none() && f.leverage.is_none());
    assert!(f.limits(0.95).is_err() && f.sandwich(Sandwich::Hc0).is_err());
    pr.options.errors = Errors::Absolute;
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    let se = f.std_errors.unwrap();
    near(se[0], 0.3, 1e-9);
    near(se[1], 0.5, 1e-9);
    // n < p: never any errors
    let mut pr = Problem::new(&m, data(&[1.0], &[3.0], Some(&[1.0])));
    pr.options.errors = Errors::Absolute;
    let f = pr.fit(&[0.5, 0.5]).unwrap();
    assert_eq!((f.status, f.rank, f.undetermined.len()), (Status::Interpolates, 1, 1));
    assert!(f.std_errors.is_none() && f.rss < 1e-20);
    // every parameter fixed: nothing to fit, all data are left
    pr.options.fixed = vec![0, 1];
    let f = pr.fit(&[1.0, 1.0]).unwrap();
    assert_eq!((f.rss, f.dof, f.params), (1.0, 1, vec![1.0, 1.0]));
}

#[test]
fn scales_from_1e_200_to_1e200() {
    // Misra1a with x, y and the parameters in absurd units: the same digits
    let s = &common::ALL[0];
    let m = common::model(s.name, false);
    let (x, y) = common::data(s);
    for (ux, uy) in [(1e-200, 1e200), (1e150, 1e-200), (1e-3, 1e-12), (1e30, 1e130)] {
        let (x, y): (Vec<f64>, Vec<f64>) = (x.iter().map(|v| v * ux).collect(), y.iter().map(|v| v * uy).collect());
        let pr = Problem::new(&*m, data(&x, &y, None));
        let f = pr.fit(&[250.0 * uy, 0.0005 / ux]).unwrap();
        assert_eq!(f.status, Status::Converged);
        near(f.params[0] / uy, s.params[0], 1e-8);
        near(f.params[1] * ux, s.params[1], 1e-8);
        let se = f.std_errors.as_ref().unwrap();
        near(se[0] / uy, s.sd[0], 1e-6);
        near(se[1] * ux, s.sd[1], 1e-6);
        near(pr.profile(&f, 1, 0.95, 0).unwrap().upper.value * ux, 5.660298972764437e-4, 1e-8);
        near(f.s.unwrap() / uy, s.rsd, 1e-8);
    }
    // a parameter whose true value is 0, from a start of 0, with a tiny natural size
    let m = line();
    let x: Vec<f64> = (0..5).map(|i| i as f64 * 1e9).collect();
    let f = Problem::new(&m, data(&x, &[1.0, 1.2, 0.8, 1.2, 1.0], None)).fit(&[0.0, 0.0]).unwrap();
    assert_eq!(f.status, Status::Converged);
    near(f.params[0], 1.04, 1e-7);
    assert!(f.params[1].abs() < 1e-17);
}

#[test]
fn walls_of_non_finite_values() {
    // ln(b x): not finite for b <= 0. From a bad start the steps must shrink back
    let m = PointModel::new(|x, b| (b[0] * x[0]).ln() + b[1] * x[0]);
    let x = [1.0, 2.0, 3.0, 4.0, 5.0];
    let y: Vec<f64> = x.iter().map(|x| (0.01f64 * x).ln() + 2.0 * x).collect();
    let f = Problem::new(&m, data(&x, &y, None)).fit(&[50.0, -3.0]).unwrap();
    near(f.params[0], 0.01, 1e-9);
    near(f.params[1], 2.0, 1e-9);
    let pr = Problem::new(&m, data(&x, &y, None));
    assert_eq!(pr.fit(&[-1.0, 0.0]).unwrap_err(), Error::NonFiniteStart);
    // nothing is ever finite
    let bad = PointModel::new(|_, _| f64::NAN);
    assert_eq!(Problem::new(&bad, data(&x, &y, None)).fit(&[1.0]).unwrap_err(), Error::NonFiniteStart);
    assert!(matches!(multi_start(&Problem::new(&bad, data(&x, &y, None)), &[(0.0, 1.0)], 5), Err(Error::NotAvailable(_))));
    // finite only at the start itself: no derivative
    let point = PointModel::new(|_, b| if b[0] == 1.0 { 1.0 } else { f64::INFINITY });
    assert_eq!(Problem::new(&point, data(&x, &y, None)).fit(&[1.0]).unwrap_err(), Error::NonFiniteStart);
}

#[test]
fn degenerate_data() {
    let m = line();
    // all y equal, all y zero, an exact fit, all x equal
    let x = [1.0, 2.0, 3.0, 4.0];
    for y in [[5.0; 4], [0.0; 4], [2.0, 4.0, 6.0, 8.0]] {
        let pr = Problem::new(&m, data(&x, &y, None));
        let f = pr.fit(&[1.0, 1.0]).unwrap();
        assert_eq!(f.status, Status::Converged, "{y:?} {:?}", f.certificate);
        assert!(f.rss < 1e-20);
        let c = pr.criteria(&f).unwrap();
        assert!(y[0] != y[1] || c.r2.is_nan());
        let _ = (f.runs(), pr.lack_of_fit(&f), f.sandwich(Sandwich::Hc3), pr.profile(&f, 0, 0.95, 2));
    }
    let f = Problem::new(&m, data(&[2.0; 4], &[1.0, 2.0, 3.0, 4.0], None)).fit(&[0.0, 0.0]).unwrap();
    assert_eq!((f.rank, f.dof), (1, 3));
    assert!(f.std_errors.unwrap().iter().all(|s| s.is_infinite()));
    // a model that ignores its parameters
    let c = PointModel::new(|_, _| 1.0);
    let f = Problem::new(&c, data(&x, &x, None)).fit(&[0.0, 0.0]).unwrap();
    assert_eq!((f.rank, f.undetermined.len(), f.params), (0, 2, vec![0.0, 0.0]));
    assert!(f.std_errors.unwrap()[0].is_infinite());
    // more than half of the residuals are zero: a scale from the median does not exist
    let mut pr = Problem::new(&m, data(&x, &[1.0, 2.0, 3.0, 9.0], None));
    pr.options.loss = Loss::Bisquare;
    pr.options.scale = Scale::Mad(4.685);
    let r = pr.fit(&[0.0, 1.0]);
    assert!(matches!(&r, Err(Error::ZeroScale)) || r.as_ref().is_ok_and(|f| f.loss_scale.unwrap() > 0.0), "{r:?}");
    // one residual with leverage 1 has no HC3
    let f = Problem::new(&m, data(&[0.0, 0.0, 1.0], &[1.0, 2.0, 5.0], None)).fit(&[0.0, 0.0]).unwrap();
    assert!(f.sandwich(Sandwich::Hc3).unwrap().entry(1, 1).unwrap().is_nan());
    assert!(f.sandwich(Sandwich::Hc0).unwrap().entry(1, 1).unwrap().is_finite());
}

#[test]
fn a_wrong_derivative_is_found_on_request() {
    let x = [0.0, 1.0, 2.0, 3.0];
    let good = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp()).with_grad_b(|x, b, g| {
        g[0] = (-b[1] * x[0]).exp();
        g[1] = -b[0] * x[0] * g[0];
    });
    let wrong = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp()).with_grad_b(|x, b, g| {
        g[0] = (-b[1] * x[0]).exp();
        g[1] = b[0] * x[0] * g[0];
    });
    for (m, ok) in [(&good, true), (&wrong, false)] {
        let mut pr = Problem::new(m, data(&x, &[3.0, 2.0, 1.4, 0.8], None));
        pr.options.check_derivative = true;
        let r = pr.fit(&[2.0, 0.5]);
        assert!(if ok { r.is_ok() } else { r.unwrap_err() == Error::WrongDerivative { parameter: 1 } });
    }
}

#[test]
fn the_caller_can_stop_it() {
    let s = &common::ALL[11]; // MGH17: hundreds of iterations from start 1
    let m = common::model(s.name, false);
    let (x, y) = common::data(s);
    for after in [0, 1, 5, 50, 500] {
        let calls = Cell::new(0);
        let stop = || {
            calls.set(calls.get() + 1);
            calls.get() > after
        };
        let mut pr = Problem::new(&*m, data(&x, &y, None));
        pr.options.stop = &stop;
        assert_eq!(pr.fit(s.start[0]).unwrap_err(), Error::Cancelled);
        assert_eq!(calls.get(), after + 1);
        let o = OdrOptions { stop: &stop, ..Default::default() };
        assert_eq!(fit_odr(&*m, OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None }, s.start[1], &o).unwrap_err(), Error::Cancelled);
    }
    struct Failing;
    impl Model for Failing {
        fn eval(&self, _: Rows, _: &[f64], _: &mut [f64]) -> Result<(), String> {
            Err("no".into())
        }
    }
    assert_eq!(Problem::new(&Failing, data(&x, &y, None)).fit(&[1.0]).unwrap_err(), Error::Model("no".into()));
}

#[test]
fn odr_arguments_and_degenerate_points() {
    let m = line();
    let (x, y) = ([0.0, 1.0, 2.0, 3.0], [0.1, 0.9, 2.2, 2.8]);
    let base = OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None };
    let run = |d: OdrData, b: &[f64]| fit_odr(&m, d, b, &OdrOptions::default()).map(|_| ()).unwrap_err();
    assert!(matches!(run(OdrData { k: 0, ..base }, &[0.0, 1.0]), Error::Empty(_)));
    assert!(matches!(run(OdrData { k: 3, ..base }, &[0.0, 1.0]), Error::Shape(_)));
    assert!(matches!(run(base, &[]), Error::Empty(_)));
    assert!(matches!(run(OdrData { sx: Some(&[1.0]), ..base }, &[0.0, 1.0]), Error::Shape(_)));
    assert_eq!(run(OdrData { sx: Some(&[1.0, -1.0, 1.0, 1.0]), ..base }, &[0.0, 1.0]), Error::BadSigma { row: 1 });
    assert_eq!(run(OdrData { sy: Some(&[1.0, 1.0, 0.0, 1.0]), ..base }, &[0.0, 1.0]), Error::BadSigma { row: 2 });
    assert_eq!(run(OdrData { y: Some(&[1.0, 1.0, 0.0, f64::NAN]), ..base }, &[0.0, 1.0]), Error::BadData { row: 3 });
    assert!(matches!(run(OdrData { y: None, sy: Some(&y), ..base }, &[0.0, 1.0]), Error::Option(_)));
    assert_eq!(run(OdrData { y: None, sx: Some(&[1.0, 1.0, 0.0, 1.0]), ..base }, &[0.0, 1.0]), Error::BadSigma { row: 2 });
    let abs = OdrOptions { errors: Errors::Absolute, ..Default::default() };
    assert_eq!(fit_odr(&m, base, &[0.0, 1.0], &abs).unwrap_err(), Error::MissingErrors);
    // a point at the centre of the circle: the nearest point of the curve is not unique and f has no gradient there
    let c = PointModel::new(|x, b| (x[0] - b[0]).powi(2) + (x[1] - b[1]).powi(2) - b[2] * b[2]);
    let x = [1.0, 0.0, 0.0, 1.0, -1.0, 0.0, 0.0, -1.0, 0.0, 0.0];
    match fit_odr(&c, OdrData { x: &x, k: 2, sx: None, y: None, sy: None }, &[0.0, 0.0, 1.0], &OdrOptions::default()) {
        Ok(f) => assert!(f.status != Status::Converged || f.infeasibility < 1e-3, "{f:?}"),
        Err(e) => assert!(matches!(e, Error::NotAvailable(_) | Error::NonFiniteStart)),
    }
    // exact data
    let f = fit_odr(&line(), OdrData { x: &[0.0, 1.0, 2.0], k: 1, sx: None, y: Some(&[1.0, 3.0, 5.0]), sy: None }, &[0.0, 1.0], &OdrOptions::default()).unwrap();
    assert_eq!(f.status, Status::Converged);
    near(f.params[1], 2.0, 1e-9);
}

/// Random problems of every shape, with random options: no panic, and a certificate that keeps its word.
#[test]
fn random_problems() {
    let mut state = 7u64;
    let mut next = |n: u64| {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (state >> 33) % n
    };
    let models: Vec<PointModel> = vec![
        line(),
        PointModel::new(|x, b| b[0] * (b[1] * x[0]).exp()),
        PointModel::new(|x, b| b[0] / (b[1] + x[0])),
        PointModel::new(|x, b| b[0] * x[0].abs().powf(b[1])),
        PointModel::new(|x, b| (b[0] * x[0]).sin() + b[1].sqrt()),
        PointModel::new(|x, b| b[0] * b[1] * x[0]),
    ];
    let specials = [0.0, -0.0, 1.0, -1.0, 1e-8, 1e8, 1e-150, 1e150, 0.5, 3.0, 1e-300, 1e300, f64::MAX, f64::MIN_POSITIVE];
    let (mut done, mut converged) = (0, 0);
    for _ in 0..2000 {
        let m = &models[next(models.len() as u64) as usize];
        let n = next(7) as usize + 1;
        let wild = next(3) == 0;
        let value = |next: &mut dyn FnMut(u64) -> u64| if wild { specials[next(14) as usize] } else { next(2001) as f64 / 500.0 - 2.0 };
        let x: Vec<f64> = (0..n).map(|_| value(&mut next)).collect();
        let y: Vec<f64> = (0..n).map(|_| value(&mut next)).collect();
        let sy: Vec<f64> = (0..n).map(|_| value(&mut next).abs()).collect();
        let b = [value(&mut next), value(&mut next)];
        let mut pr = Problem::new(m, data(&x, &y, (next(2) == 0).then_some(&sy)));
        pr.options.loss = [Loss::Squared, Loss::Squared, Loss::SoftL1, Loss::Huber, Loss::Cauchy, Loss::Bisquare][next(6) as usize];
        pr.options.scale = if next(2) == 0 { Scale::Fixed(1.0) } else { Scale::Mad(1.5) };
        pr.options.geodesic = next(2) == 0;
        pr.options.max_iter = 60;
        if next(3) == 0 {
            pr.options.bounds = Some(vec![(b[0], b[0] + 1.0), (b[1] - 1.0, b[1])]);
        }
        if next(3) == 0 {
            pr.options.linear = vec![0];
        }
        if next(4) == 0 {
            pr.options.fixed = vec![next(2) as usize];
        }
        if let Ok(f) = pr.fit(&b) {
            done += 1;
            assert!(f.params.iter().all(|v| v.is_finite()));
            if let Some(w) = &pr.options.bounds {
                assert!(f.params.iter().zip(w).all(|(v, w)| *v >= w.0 && *v <= w.1));
            }
            if f.status == Status::Converged {
                converged += 1;
                assert!(f.certificate.passes(1e-3));
            }
            if f.rank < f.free && f.std_errors.is_some() {
                assert!(f.std_errors.as_ref().unwrap().iter().any(|s| s.is_infinite()), "{f:?}");
            }
            let _ = (pr.profile(&f, 0, 0.9, 1), pr.bands(&f, &x, BandKind::ObservationsSimultaneous, 0.9, None), pr.lack_of_fit(&f));
            let _ = (pr.criteria(&f), f.runs(), f.sandwich(Sandwich::Hc2), pr.function(&f, &|b| b[0] / b[1], 0.9), f.limits(0.5));
        }
        let o = OdrOptions { max_iter: 60, ..Default::default() };
        let odr = fit_odr(m, OdrData { x: &x, k: 1, sx: (next(2) == 0).then_some(&sy), y: (next(4) > 0).then_some(&y), sy: None }, &b, &o);
        if let Ok(f) = odr {
            assert!(f.params.iter().chain(&f.delta).all(|v| v.is_finite()));
        }
    }
    println!("{done} fits, {converged} converged");
    assert!(done > 700 && converged > 400);
}
