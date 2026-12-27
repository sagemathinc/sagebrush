//! The inputs of the fourth round: bounds missed by a rounding error, "better" points that are not, rank and difference derivatives,
//! squares that underflow, cut fields, limits on sizes. Numbers called "40 digits" come from `fourth` in check/make_expected.py.
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}

#[test]
fn a_bound_is_met_also_when_every_parameter_ends_there() {
    // all y negative: b = 0, rss = sum y^2 = 20.653046 and dof 10, by hand
    let y = [-1.07, -1.042, -0.802, -1.248, -1.456, -1.871, -1.786, -2.168, -1.121, -1.206];
    let up = y.map(|v| -v);
    let one = PointModel::new(|_, b| b[0]).with_grad_b(|_, _, g| g[0] = 1.0);
    let diff = PointModel::new(|_, b| b[0]);
    for m in [&one, &diff] {
        for start in [0.5, 0.25, 0.37, 1e-9, 1e-12, 1e-14, 1e-16, 0.0] {
            for (y, sign, bound) in [(&y, 1.0, (0.0, f64::INFINITY)), (&up, -1.0, (f64::NEG_INFINITY, 0.0))] {
                for loss in [Loss::Squared, Loss::Huber] {
                    let mut pr = Problem::new(m, Data { x: &[], k: 0, y, sy: None });
                    (pr.options.bounds, pr.options.loss) = (Some(vec![bound]), loss);
                    let f = pr.fit(&[sign * start]).unwrap();
                    assert_eq!((f.status, &f.params[..], &f.at_bound[..], f.free, f.dof), (Status::Converged, &[0.0][..], &[0][..], 0, 10), "{start:e} {loss:?}");
                    near(f.rss, 20.653046, 1e-12);
                    if loss == Loss::Squared {
                        assert!(f.std_errors.unwrap()[0].is_nan());
                        near(f.s.unwrap(), 2.0653046f64.sqrt(), 1e-12);
                    }
                }
            }
        }
    }
    // a plane with bounds that are not 0, the last one from above
    let plane = PointModel::new(|x, b| b[0] + b[1] * x[0] + b[2] * x[1]);
    let x: Vec<f64> = (0..8).flat_map(|i| [f64::from(i) / 3.0, -f64::from((i * 3) % 5) / 2.0]).collect();
    let y: Vec<f64> = (0..8).map(|i| 0.7 + 0.7 * x[2 * i] + 0.7 * x[2 * i + 1] - 1.0 - 0.1 * i as f64 - 0.5 * x[2 * i + 1]).collect();
    for start in [1.0, 1e-12] {
        let mut pr = Problem::new(&plane, Data { x: &x, k: 2, y: &y, sy: None });
        pr.options.bounds = Some(vec![(0.7, 9.0), (0.7, 9.0), (-9.0, 0.7)]);
        let f = pr.fit(&[0.7 + start, 0.7 + start, 0.7 - start]).unwrap();
        // whatever is within rounding errors of a bound is on it
        for (k, v) in f.params.iter().enumerate() {
            assert_eq!((v - 0.7).abs() < 1e-9, f.at_bound.contains(&k), "{f:?}");
        }
        assert_eq!(f.status, Status::Converged);
    }
}

#[test]
fn a_sum_made_small_by_rounding_is_not_better() {
    let (x, y) = ([1.932, 2.618, 2.775, 2.904, 3.172, 5.692], [1.5014, 1.308, 1.488, 1.2976, 1.3419, 1.0901]);
    let g = |x: &[f64], b: &[f64]| b[0] * (-b[1] * x[0]).exp() + b[2];
    let exact = PointModel::new(g).with_grad_b(|x, b, g| {
        g[0] = (-b[1] * x[0]).exp();
        g[1] = -x[0] * b[0] * g[0];
        g[2] = 1.0;
    });
    for m in [&exact, &PointModel::new(g)] {
        let pr = Problem::new(m, Data { x: &x, k: 1, y: &y, sy: None });
        let f = pr.fit(&[4.193677824481583, 0.907913279966596, 1.0665418046297754]).unwrap();
        assert_eq!(f.status, Status::Converged);
        // 40 digits
        for (v, want) in f.params.iter().zip([1.10029966948192, 0.207267527585218, 0.753364735387889]) {
            near(*v, want, 1e-7);
        }
        near(f.rss, 0.0244431696186955, 1e-10);
        let p = pr.profile(&f, 0, 0.95, 2).unwrap();
        assert_eq!(p.better, None);
        assert_eq!((p.lower.kind, p.upper.kind), (LimitKind::Crossing, LimitKind::Open));
        near(p.lower.value, 0.0380577820975597, 1e-7);
        // b2 -> -inf and inf: the best straight line stays, |tau| = 0.363652536411212 (40 digits). Rounding errors may move tau^2
        // by 1 % of the critical value
        let p = pr.profile(&f, 2, 0.95, 3).unwrap();
        assert_eq!(p.better, None);
        let far: Vec<_> = p.points.iter().filter(|q| q.value.abs() > 1e9 && q.tau.is_finite()).collect();
        assert!(far.len() >= 2);
        for q in far {
            assert!((q.tau * q.tau - 0.363652536411212f64.powi(2)).abs() < 0.01 * p.critical * p.critical, "{q:?}");
        }
    }
}

#[test]
fn a_nearly_straight_curve_has_nothing_better() {
    // b0 = 6.3e11 with b1 = 7.8e-14 gives a sum that looks smaller in doubles; in 40 digits it is 0.0122194, that of the fit 0.0122101
    let x = [0.308, 1.496, 2.521, 2.7, 3.298, 4.534, 5.4, 5.728, 5.758, 5.814];
    let y = [1.867, 1.8436, 1.7646, 1.8144, 1.7134, 1.638, 1.5821, 1.6818, 1.5969, 1.6217];
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    let f = pr.fit(&[0.3, 0.3, 1.9]).unwrap();
    assert_eq!(f.status, Status::Converged);
    near(f.rss, 0.0122100990801, 1e-9);
    for k in [0, 2] {
        assert_eq!(pr.profile(&f, k, 0.95, 1).unwrap().better, None);
    }
}

const DECAY: [f64; 25] = [
    2.0, 1.495, 1.117, 0.83, 0.608, 0.438, 0.312, 0.226, 0.171, 0.138, 0.115, 0.094, 0.069, 0.043, 0.019, 0.003, -0.001, 0.005, 0.016, 0.024, 0.025, 0.016, 0.001,
    -0.012, -0.018,
];

#[test]
fn errors_of_the_derivative_are_no_direction() {
    // b0 exp(-(b1 + b2) x): only the sum of b1 and b2 is determined. 40 digits, from the model with two parameters:
    let (b0, sum, s) = (2.01087851244496, 1.50133618784899, 0.014321614157983);
    let (e0, esum) = (0.836147160886313, 1.01850687430276);
    let m = PointModel::new(|x, b| b[0] * (-(b[1] + b[2]) * x[0]).exp());
    let x: Vec<f64> = (0..25).map(|i| 0.2 * f64::from(i)).collect();
    let clean: Vec<f64> = x.iter().map(|x| 2.0 * (-1.5 * x).exp()).collect();
    let sy = [0.02; 25];
    for i in 0..120 {
        let start = [1.5 + 0.3 * f64::from(i % 4), 0.1 + 0.2 * f64::from(i / 4 % 5), 0.3 + 0.2 * f64::from(i / 20)];
        for (y, errors) in [(&clean[..], Errors::Relative), (&DECAY, Errors::Relative), (&DECAY, Errors::Absolute)] {
            let mut pr = Problem::new(&m, Data { x: &x, k: 1, y, sy: Some(&sy) });
            pr.options.errors = errors;
            let f = pr.fit(&start).unwrap();
            assert_eq!((f.status, f.rank, f.dof, f.undetermined.len()), (Status::Converged, 2, 23, 1), "{start:?}");
            let (d, se) = (&f.undetermined[0], f.std_errors.as_ref().unwrap());
            assert!(d[0] == 0.0 && (d[1] + d[2]).abs() < 1e-6 && d[1].abs().max(d[2].abs()) == 1.0, "{d:?}");
            assert!(se[0].is_finite() && se[1] == f64::INFINITY && se[2] == f64::INFINITY);
            if y != clean {
                let sigma = if errors == Errors::Absolute { 0.02 } else { s };
                near(f.params[0], b0, 1e-7);
                near(f.params[1] + f.params[2], sum, 1e-7);
                near(se[0], sigma * e0, 1e-6);
                near(pr.function(&f, &|b| b[1] + b[2], 0.95).unwrap().se, sigma * esum, 1e-6);
            } else {
                near(f.params[0], 2.0, 1e-9);
                near(f.params[1] + f.params[2], 1.5, 1e-9);
            }
        }
    }
    // steps fixed by the caller: their truncation errors differ from column to column
    let m = PointModel::new(|x, b| b[0] / (b[1] + b[2] * (-b[3] * x[0]).exp()));
    for i in 0..200 {
        let t = [0.5 + 0.005 * f64::from(i), 0.6 + 0.013 * f64::from(i * 7 % 60), 0.5 + 0.017 * f64::from(i * 11 % 50), 0.5 + 0.01 * f64::from(i * 3 % 90)];
        let y: Vec<f64> = x.iter().map(|x| t[0] / (t[1] + t[2] * (-t[3] * x).exp())).collect();
        let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
        pr.options.typical = Some(vec![1.0; 4]);
        let f = pr.fit(&[1.2 * t[0], 0.9 * t[1], 1.1 * t[2], 0.8 * t[3]]).unwrap();
        assert_eq!((f.rank, f.std_errors.unwrap()[0]), (3, f64::INFINITY), "{t:?}");
    }
    // the orthogonal fit, too
    let m = PointModel::new(|x, b| b[0] * (-(b[1] + b[2]) * x[0]).exp());
    let t = [1.4098536295910455, 1.334203118454815, 0.5101606771916434];
    let y: Vec<f64> = (0..25).map(|i| t[0] * (-(t[1] + t[2]) * (0.2 * i as f64)).exp()).collect();
    let f = fit_odr(&m, OdrData { x: &x, k: 1, sx: Some(&[0.0; 25]), y: Some(&y), sy: Some(&[0.03; 25]) }, &[2.1, 2.0, 0.4], &OdrOptions::default()).unwrap();
    assert_eq!((f.status, f.rank, f.dof), (Status::Converged, 2, 23));
    assert_eq!(&f.std_errors.unwrap()[1..], &[f64::INFINITY; 2]);
}

#[test]
fn a_small_but_real_effect_keeps_its_rank() {
    // columns 1, x, x + 1e-6 x^2: the ratio of the singular values is some 1e-6, far above the errors of the derivatives
    let g = |x: &[f64], b: &[f64]| b[0] + b[1] * x[0] + b[2] * (x[0] + 1e-6 * x[0] * x[0]);
    let exact = PointModel::new(g).with_grad_b(|x, _, g| (g[0], g[1], g[2]) = (1.0, x[0], x[0] + 1e-6 * x[0] * x[0]));
    let x: Vec<f64> = (0..12).map(f64::from).collect();
    let y: Vec<f64> = x.iter().map(|x| 1.0 + 2.0 * x + 0.1 * (3.0 * x).sin()).collect();
    let [a, b] = [&PointModel::new(g), &exact].map(|m| Problem::new(m, Data { x: &x, k: 1, y: &y, sy: None }).fit(&[0.5, 1.5, 0.4]).unwrap());
    assert_eq!((a.rank, b.rank), (3, 3));
    assert!(a.sv_ratio() < 1e-6 && a.sv_ratio() > 1e-7);
    near(a.std_errors.unwrap()[2], b.std_errors.unwrap()[2], 1e-3);
}

#[test]
fn orthogonal_fits_of_tiny_numbers() {
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let x: Vec<f64> = (0..8).map(f64::from).collect();
    let y = [1.1, 2.8, 5.15, 7.0, 8.9, 11.2, 12.95, 14.9];
    let o = OdrOptions::default();
    let fit = |m: &PointModel, u: f64, v: f64, start: [f64; 2]| {
        let (x, y): (Vec<f64>, Vec<f64>) = (x.iter().map(|x| x * u).collect(), y.iter().map(|y| y * v).collect());
        fit_odr(m, OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None }, &start, &o)
    };
    // so flat a line has no use for shifts in x: the ordinary line, intercept 1.025 and slope 83.7/42 by hand
    for v in [1e-100, 1e-125] {
        let f = fit(&line, 1.0, v, [0.0, 0.0]).unwrap();
        assert_eq!(f.status, Status::Converged);
        near(f.params[0], 1.025 * v, 1e-9);
        near(f.params[1], 83.7 / 42.0 * v, 1e-9);
    }
    for (u, v) in [(1.0, 1e-165), (1.0, 1e-170), (1e-165, 1e-165), (1e-200, 1e-200), (1e-165, 1.0)] {
        for start in [[0.0, 0.0], [1.0, 1.0]] {
            assert!(matches!(fit(&line, u, v, start), Err(Error::Option(_))), "{u:e} {v:e}");
        }
    }
    // y = 0, the tiny numbers inside the model
    let inside = PointModel::new(|x, b| b[0] - 1e-165 * (1.0 + x[0]));
    let zeros = OdrData { x: &x, k: 1, sx: None, y: Some(&[0.0; 8]), sy: None };
    assert!(matches!(fit_odr(&inside, zeros, &[0.0], &o), Err(Error::Option(_))));
    // but a model that is 0 on zeros is a fit
    let f = fit_odr(&PointModel::new(|x, b| b[0] * x[0]), zeros, &[0.0], &o).unwrap();
    assert_eq!((f.status, f.params[0], f.sum), (Status::Converged, 0.0, 0.0));
}

#[test]
fn a_fit_with_a_cut_matrix_is_refused() {
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0, 3.0], k: 1, y: &[0.1, 0.9, 2.2, 2.9], sy: None });
    let f = pr.fit(&[0.0, 1.0]).unwrap();
    assert!(pr.profile(&f, 0, 0.95, 2).is_ok());
    let cut: [fn(&mut Fit); 4] = [
        |f| f.covariance.as_mut().unwrap().data.clear(),
        |f| f.covariance.as_mut().unwrap().rows = usize::MAX,
        |f| f.covariance.as_mut().unwrap().cols = 0,
        |f| f.correlation.as_mut().unwrap().data.truncate(1),
    ];
    for c in cut {
        let mut g = f.clone();
        c(&mut g);
        assert!(matches!(pr.profile(&g, 0, 0.95, 2), Err(Error::Shape(_))));
        assert!(matches!(pr.bands(&g, &[1.0], BandKind::Curve, 0.95, None), Err(Error::Shape(_))));
        assert!(matches!(g.sandwich(Sandwich::Hc0), Err(Error::Shape(_))));
    }
    // a changed width of a global model
    let set = DataSet { model: &m, x: &[0.0, 1.0, 2.0, 3.0], k: 1, y: &[0.1, 0.9, 2.2, 2.9], sy: None, map: vec![0, 1] };
    let mut g = GlobalModel::new(vec![set]).unwrap();
    let f = Problem::new(&g, g.data()).fit(&[0.0, 1.0]).unwrap();
    near(g.parts(&f)[0], f.rss, 1e-14);
    g.k = usize::MAX;
    assert_eq!(g.parts(&f).len(), 1);
}

#[test]
fn tails_stay_between_0_and_1() {
    // with nearly 0 degrees of freedom above, F is 0 but for a chance of about 1e-298; with nearly 0 below, it is infinite
    let (a, b) = (dist::f_sf(1.0, 1e-300, 1.0), dist::f_sf(1.0, 1.0, 1e-300));
    assert!((0.0..1e-12).contains(&a) && b <= 1.0 && b > 1.0 - 1e-12, "{a:e} {b:e}");
}

#[test]
fn infeasibility_of_an_implicit_fit_that_was_stopped() {
    // a circle: the distance to the curve is |f|/|grad f| to first order, the gradient 2 (x + d - centre) by hand; sx differs by column
    let circle = PointModel::new(|x, b| (x[0] - b[0]).powi(2) + (x[1] - b[1]).powi(2) - b[2] * b[2]);
    let x: Vec<f64> = (0..9).flat_map(|i| [1.0 + (2.0 + 0.1 * f64::from(i % 3)) * (0.7 * f64::from(i)).cos(), 2.0 + 2.0 * (0.7 * f64::from(i)).sin()]).collect();
    let sx: Vec<f64> = (0..18).map(|i| if i % 2 == 0 { 0.1 } else { 0.3 }).collect();
    let fit = |max_iter| fit_odr(&circle, OdrData { x: &x, k: 2, sx: Some(&sx), y: None, sy: None }, &[0.2, 1.0, 1.0], &OdrOptions { max_iter, ..Default::default() }).unwrap();
    let f = fit(1);
    let gap = |i: usize| {
        let g = |c: usize| 2.0 * (x[2 * i + c] + f.delta[2 * i + c] - f.params[c]) * sx[2 * i + c];
        f.eps[i].abs() / g(0).hypot(g(1))
    };
    let shifts = (0..18).map(|e| (f.delta[e] / sx[e]).powi(2)).sum::<f64>();
    let want = (0..9).map(gap).fold(0.0, f64::max) / (shifts / 9.0).sqrt();
    assert!(f.status == Status::IterationLimit && want > 0.01, "{want}");
    near(f.infeasibility, want, 1e-6);
    near(f.sum_x, shifts, 1e-12);
    assert!(fit(1000).status == Status::Converged);
}
