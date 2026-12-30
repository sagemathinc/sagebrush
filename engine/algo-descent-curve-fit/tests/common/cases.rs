//! A set of fits with all their output, printed by examples/emit.rs and compared in tests/values.rs.
use super::*;
use curve_fit::*;

type Out = Vec<(String, String, Vec<f64>)>;

thread_local! { static OUT: std::cell::RefCell<Out> = const { std::cell::RefCell::new(vec![]) }; }

fn put(case: &str, key: &str, v: &[f64]) {
    OUT.with(|o| o.borrow_mut().push((case.into(), key.into(), v.to_vec())));
}

/// The status (0 to 3 as declared), and whether the certificate passes by its rounding errors.
fn put_status(case: &str, s: Status, c: &Certificate) {
    put(case, "status", &[s as u8 as f64, f64::from(c.at_rounding_level)]);
    put(case, "certificate", &[c.relative_offset, c.cos_angle, c.scaled_gradient]);
}

fn put_fit(case: &str, f: &Fit) {
    put_status(case, f.status, &f.certificate);
    // how many parameters at a bound and undetermined directions; then these
    let mut v = vec![f.at_bound.len() as f64, f.undetermined.len() as f64];
    v.extend(f.at_bound.iter().map(|&k| k as f64));
    v.extend(f.undetermined.iter().flatten());
    put(case, "ends", &v);
    put(case, "params", &f.params);
    put(case, "rss", &[f.rss]);
    put(case, "cost", &[f.cost]);
    put(case, "fitted", &f.fitted);
    put(case, "residuals", &f.residuals);
    put(case, "counts", &[f.rank as f64, f.free as f64, f.dof as f64]);
    put(case, "nu", &[f.nu]);
    for (key, v) in [("s", f.s), ("sigma", f.sigma), ("loss_scale", f.loss_scale)] {
        if let Some(v) = v {
            put(case, key, &[v]);
        }
    }
    if let (Some(c), Some(r), Some(s)) = (&f.covariance, &f.correlation, &f.std_errors) {
        put(case, "cov", &c.data);
        put(case, "cor", &r.data);
        put(case, "se", s);
        let l = f.limits(0.95).unwrap();
        put(case, "limits95", &l.iter().flat_map(|l| [l.0, l.1]).collect::<Vec<_>>());
        let l = f.limits(0.8).unwrap();
        put(case, "limits80", &l.iter().flat_map(|l| [l.0, l.1]).collect::<Vec<_>>());
    }
    if let Some(h) = &f.leverage {
        put(case, "leverage", h);
    }
}

fn put_profile(case: &str, key: &str, p: &Profile) {
    put(case, key, &[p.parameter as f64, p.lower.value, p.upper.value, p.critical, p.lower.kind as u8 as f64, p.upper.kind as u8 as f64]);
    for q in &p.points {
        let mut v = vec![p.parameter as f64, q.value, q.tau, q.delta];
        v.extend(&q.params);
        put(case, "point", &v);
    }
}

const X: [f64; 14] = [0.5, 0.5, 1.0, 1.5, 2.0, 2.0, 2.0, 3.0, 4.0, 4.0, 5.5, 7.0, 8.0, 10.0];
const SY: [f64; 14] = [0.2, 0.3, 0.1, 0.2, 0.15, 0.25, 0.2, 0.3, 0.1, 0.4, 0.2, 0.3, 0.25, 0.5];

/// (case, key, numbers) of every fit; `nist`: the 27 NIST problems too.
pub fn run(nist: bool) -> Out {
    OUT.with(|o| o.borrow_mut().clear());
    // the quadratic, with weights, and everything that can be asked of it
    let y0 = [1.31, 1.62, 1.9, 2.61, 2.88, 3.35, 3.02, 3.9, 4.31, 4.72, 4.95, 4.61, 4.32, 2.2];
    let y = y0.to_vec();
    let quad = PointModel::new(|x, b| b[0] + x[0] * (b[1] + x[0] * b[2]));
    for (case, sy, errors) in [("quad", Some(&SY[..]), Errors::Relative), ("quadabs", Some(&SY[..]), Errors::Absolute), ("quadone", None, Errors::Relative)] {
        let mut pr = Problem::new(&quad, Data { x: &X, k: 1, y: &y, sy });
        pr.options.errors = errors;
        put(case, "x", &X);
        put(case, "y", &y);
        put(case, "sy", sy.unwrap_or(&[1.0; 14]));
        let f = pr.fit(&[1.0, 1.0, 1.0]).unwrap();
        put_fit(case, &f);
        let at = [0.0, 2.5, 6.0, 12.0];
        let new = [0.1, 0.2, 0.3, 0.4];
        put(case, "at", &at);
        put(case, "new", &new);
        for (kind, key) in [
            (BandKind::Curve, "band_curve"),
            (BandKind::CurveSimultaneous, "band_curve_all"),
            (BandKind::Observation, "band_obs"),
            (BandKind::ObservationsSimultaneous, "band_obs_all"),
        ] {
            let b = pr.bands(&f, &at, kind, 0.9, Some(&new)).unwrap();
            put(case, key, &b.iter().flat_map(|b| [b.value, b.se, b.lower, b.upper]).collect::<Vec<_>>());
        }
        // the abscissa of the top
        let g = pr.function(&f, &|b| -b[1] / (2.0 * b[2]), 0.95).unwrap();
        put(case, "top", &[g.value, g.se, g.lower, g.upper]);
        for (kind, key) in [(Sandwich::Hc0, "hc0"), (Sandwich::Hc1, "hc1"), (Sandwich::Hc2, "hc2"), (Sandwich::Hc3, "hc3")] {
            put(case, key, &f.sandwich(kind).unwrap().data);
        }
        let l = pr.lack_of_fit(&f).unwrap();
        put(case, "lack", &[l.ss_lack, l.df_lack as f64, l.ss_pure, l.df_pure as f64, l.f, l.p_value]);
        let c = pr.criteria(&f).unwrap();
        put(case, "criteria", &[c.log_likelihood, c.k as f64, c.aic, c.aicc, c.bic, c.r2, c.r2_adjusted]);
        let r = f.runs().unwrap();
        put(case, "runs", &[r.runs as f64, r.positive as f64, r.negative as f64, r.z, r.p_normal, r.p_few, r.p_many]);
        for k in 0..3 {
            put_profile(case, "profile95", &pr.profile(&f, k, 0.95, 3).unwrap());
        }
    }
    // robust fits of a line-like curve with outliers
    let yr: Vec<f64> = X.iter().enumerate().map(|(i, x)| 1.0 + 0.7 * x + 0.1 * ((i * 7 % 5) as f64 - 2.0) + if i == 4 { 6.0 } else if i == 11 { -5.0 } else { 0.0 }).collect();
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    for (name, loss) in [("soft_l1", Loss::SoftL1), ("huber", Loss::Huber), ("cauchy", Loss::Cauchy), ("bisquare", Loss::Bisquare)] {
        for (kind, scale) in [("fixed", Scale::Fixed(0.4)), ("mad", Scale::Mad(loss.tuning()))] {
            let case = format!("robust_{name}_{kind}");
            let mut pr = Problem::new(&line, Data { x: &X, k: 1, y: &yr, sy: None });
            pr.options.loss = loss;
            pr.options.scale = scale;
            put(&case, "x", &X);
            put(&case, "y", &yr);
            put_fit(&case, &pr.fit(&[1.0, 0.7]).unwrap());
        }
    }
    // NIST: parameters, errors and profile limits
    for s in ALL.iter().filter(|s| nist || ["Misra1a", "BoxBOD"].contains(&s.name)) {
        let m = model(s.name, true);
        let (x, y) = data(s);
        let mut pr = Problem::new(&*m, Data { x: &x, k: s.k, y: &y, sy: None });
        pr.options.max_iter = 5000;
        let f = pr.fit(s.start[1]).unwrap();
        let case = format!("nist_{}", s.name);
        put(&case, "x", &x);
        put(&case, "y", &y);
        put_fit(&case, &f);
        if ["Misra1a", "DanWood", "BoxBOD", "Rat42", "Chwirut2"].contains(&s.name) {
            for k in 0..f.params.len() {
                let p = pr.profile(&f, k, 0.95, 2).unwrap();
                put_profile(&case, "profile95", &p);
            }
        }
    }
    // hard for difference steps: large offsets, small signals, a start of 0 far from the solution
    let peak = PointModel::new(|x, b| b[0] + b[1] * (-0.5 * ((x[0] - b[2]) / b[3]).powi(2)).exp());
    let sine = PointModel::new(|x, b| b[0] * (b[1] * x[0]).sin());
    let ripple = |i: usize| ((i * 7 % 11) as f64 - 5.0) / 50.0;
    let grid = |a: f64, h: f64, n: usize| (0..n).map(|i| a + h * i as f64).collect::<Vec<f64>>();
    let bell = |x: &[f64], m: f64, w: f64, bg: f64, a: f64, e: f64| -> Vec<f64> { x.iter().enumerate().map(|(i, x)| bg + a * (-0.5 * ((x - m) / w).powi(2)).exp() + e * ripple(i)).collect() };
    let (t, u, v) = (grid(1.7e9 - 1500.0, 150.0, 21), grid(-2.5, 0.25, 21), grid(5e5, 0.25, 40));
    let big = [5.8e10, 6.3e10, 7.2e10, 7.7e10, 8.6e10, 9.1e10];
    let waves: Vec<f64> = v.iter().enumerate().map(|(i, x)| 2.0 * x.sin() + ripple(i)).collect();
    for (case, m, x, y, b0) in [
        ("diff_unix", &peak, &t, bell(&t, 1.7e9, 600.0, 1.0, 5.0, 1.0), vec![1.0, 4.0, 1.7e9 + 240.0, 700.0]),
        ("diff_background", &peak, &u, bell(&u, 0.0, 1.0, 1e8, 1.0, 0.2), vec![1e8, 0.8, 0.4, 1.1]),
        ("diff_sine", &sine, &v, waves, vec![1.8, 1.0 + 1e-7]),
        ("diff_bigline", &line, &grid(1.0, 1.0, 6), big.to_vec(), vec![0.0, 1e10]),
    ] {
        put(case, "x", x);
        put(case, "y", &y);
        put_fit(case, &Problem::new(m, Data { x, k: 1, y: &y, sy: None }).fit(&b0).unwrap());
    }
    // errors in both variables: Pearson's data with York's weights
    let x = [0.0, 0.9, 1.8, 2.6, 3.3, 4.4, 5.2, 6.1, 6.5, 7.4];
    let wx = [1000.0, 1000.0, 500.0, 800.0, 200.0, 80.0, 60.0, 20.0, 1.8, 1.0f64];
    let y = [5.9, 5.4, 4.4, 4.6, 3.5, 3.7, 2.8, 2.8, 2.4, 1.5];
    let wy = [1.0, 1.8, 4.0, 8.0, 20.0, 20.0, 70.0, 70.0, 100.0, 500.0f64];
    let (sx, sy) = (wx.map(|w| 1.0 / w.sqrt()), wy.map(|w| 1.0 / w.sqrt()));
    let decay = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp());
    for (case, m, b0, errors) in [
        ("york", &line, [5.0, -0.5], Errors::Relative),
        ("yorkabs", &line, [5.0, -0.5], Errors::Absolute),
        ("yorkexp", &decay, [6.0, 0.1], Errors::Relative),
    ] {
        let f = fit_odr(m, OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) }, &b0, &OdrOptions { errors, ..Default::default() }).unwrap();
        for (key, v) in [("x", &x), ("sx", &sx), ("y", &y), ("sy", &sy)] {
            put(case, key, v);
        }
        put_odr(case, &f);
    }
    // stopped after one iteration, so that the certificates are large
    let mut pr = Problem::new(&decay, Data { x: &x, k: 1, y: &y, sy: Some(&sy) });
    pr.options.max_iter = 1;
    put_early("early_fit", &x, &y, &pr.fit(&[20.0, 0.6]).unwrap());
    put("early_fit", "sy", &sy);
    let mut pr = Problem::new(&line, Data { x: &X, k: 1, y: &yr, sy: None });
    (pr.options.max_iter, pr.options.loss, pr.options.scale) = (1, Loss::Cauchy, Scale::Fixed(0.4));
    put_early("early_cauchy", &X, &yr, &pr.fit(&[3.0, 0.2]).unwrap());
    let dead_decay = PointModel::new(|x, b| 0.0 * b[0] + b[1] * (-b[2] * x[0]).exp());
    let mut pr = Problem::new(&dead_decay, Data { x: &x, k: 1, y: &y, sy: Some(&sy) });
    pr.options.max_iter = 1;
    put_early("early_dead", &x, &y, &pr.fit(&[1.0, 20.0, 0.6]).unwrap());
    put("early_dead", "sy", &sy);
    let f = fit_odr(&decay, OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) }, &[3.0, 0.4], &OdrOptions { max_iter: 1, ..Default::default() }).unwrap();
    for (key, v) in [("x", &x[..]), ("sx", &sx), ("y", &y), ("sy", &sy), ("params", &f.params), ("delta", &f.delta), ("eps", &f.eps), ("sums", &[f.sum, f.sum_x])] {
        put("early_odr", key, v);
    }
    put_status("early_odr", f.status, &f.certificate);
    // a slope at its bound; an intercept whose profile meets its bound; a sum of which only the whole is determined; and a first parameter
    // without any effect
    let free = (f64::NEG_INFINITY, f64::INFINITY);
    let twice = PointModel::new(|x, b| b[0] + b[1] + b[2] * x[0]);
    let dead = PointModel::new(|x, b| 0.0 * b[0] + b[1] + b[2] * x[0]).with_grad_b(|x, _, g| (g[0], g[1], g[2]) = (0.0, 1.0, x[0]));
    for (case, m, b0, bounds) in [
        ("ends_bound", &line, vec![1.0, 0.1], Some(vec![free, (0.0, 0.25)])),
        ("ends_wall", &line, vec![1.0, 0.1], Some(vec![(f64::NEG_INFINITY, 2.0), free])),
        ("ends_twice", &twice, vec![1.0, 0.5, 0.1], None),
        ("ends_dead", &dead, vec![1.0, 0.5, 0.1], None),
    ] {
        let mut pr = Problem::new(m, Data { x: &X, k: 1, y: &y0, sy: Some(&SY) });
        put(case, "x", &X);
        put(case, "y", &y0);
        put(case, "sy", &SY);
        pr.options.bounds = bounds;
        let f = pr.fit(&b0).unwrap();
        put_fit(case, &f);
        if case == "ends_wall" {
            put_profile(case, "profile95", &pr.profile(&f, 0, 0.95, 3).unwrap());
        }
    }
    // two exponentials, one of them seen in few rows: limits of three kinds
    let two = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2] * (-b[3] * x[0]).exp());
    let (x, y) = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 8.0, 10.0, 12.0, 15.0], [5.9, 3.9, 2.9, 2.3, 1.9, 1.6, 1.1, 0.6, 0.4, 0.1]);
    let pr = Problem::new(&two, Data { x: &x, k: 1, y: &y, sy: None });
    let f = pr.fit(&[5.0, 0.2, 6.0, 1.2]).unwrap();
    put("ends_rates", "x", &x);
    put("ends_rates", "y", &y);
    put_fit("ends_rates", &f);
    for k in 0..4 {
        put_profile("ends_rates", "profile95", &pr.profile(&f, k, 0.95, 3).unwrap());
    }
    let x = grid(1.7e9 - 1500.0, 250.0, 13);
    let y = bell(&x, 1.7e9, 600.0, 1.0, 5.0, 1.0);
    let (sx, sy) = ([20.0; 13], [0.05; 13]);
    let f = fit_odr(&peak, OdrData { x: &x, k: 1, sx: Some(&sx), y: Some(&y), sy: Some(&sy) }, &[1.0, 4.0, 1.7e9 + 240.0, 700.0], &OdrOptions::default()).unwrap();
    for (key, v) in [("x", &x[..]), ("sx", &sx), ("y", &y), ("sy", &sy)] {
        put("odr_unix", key, v);
    }
    put_odr("odr_unix", &f);
    // the ellipse of the ODRPACK guide, 2.C.ii: implicit
    let e = ELLIPSE;
    let ellipse = PointModel::new(|x, b| {
        let (u, v) = (x[0] - b[0], x[1] - b[1]);
        b[2] * u * u + 2.0 * b[3] * u * v + b[4] * v * v - 1.0
    });
    let f = fit_odr(&ellipse, OdrData { x: &e, k: 2, sx: None, y: None, sy: None }, &[-1.0, -3.0, 0.09, 0.02, 0.08], &OdrOptions::default()).unwrap();
    put("ellipse", "x", &e);
    put_odr("ellipse", &f);
    // data that the model meets to rounding errors: profiles, and polynomials through all points
    let x: Vec<f64> = (0..10).map(|i| i as f64 / 10.0).collect();
    let y: Vec<f64> = x.iter().map(|x| 0.1 + 70.0 * x).collect();
    let constant = PointModel::new(|_, b| b[0]);
    for (case, m, x, y, sy, b0) in [
        ("exact_line", &line, &x[..], &y[..], None, &[1.0, 1.0][..]),
        ("exact_constant", &constant, &[0.0; 4], &[299792458.0; 4], Some(&[1e-9; 4][..]), &[1.0]),
    ] {
        let mut pr = Problem::new(m, Data { x, k: 1, y, sy });
        pr.options.errors = if sy.is_some() { Errors::Absolute } else { Errors::Relative };
        let f = pr.fit(b0).unwrap();
        for (key, v) in [("x", x), ("y", y), ("sy", sy.unwrap_or(&[1.0; 10])), ("params", &f.params), ("sigma", &[f.sigma.unwrap()])] {
            put(case, key, v);
        }
        put(case, "status", &[f.status as u8 as f64, f64::from(f.certificate.at_rounding_level)]);
        put_profile(case, "profile95", &pr.profile(&f, b0.len() - 1, 0.95, 1).unwrap());
    }
    let power = PointModel::new(|x, b| b.iter().rev().fold(0.0, |s, b| s * x[0] + b)).with_grad_b(|x, _, g| (0..g.len()).for_each(|k| g[k] = x[0].powi(k as i32)));
    for (case, x, y, linear) in [
        ("exact_quad", &[0.2, 1.4, 2.2][..], &[-1.1, -2.0, 7.6][..], vec![0, 1, 2]),
        ("exact_cubic", &[0.0, 1.6, 2.3, 3.7], &[-6.0, 8.0, -5.2, 1.0], vec![]),
    ] {
        let mut pr = Problem::new(&power, Data { x, k: 1, y, sy: None });
        pr.options.linear = linear;
        let f = pr.fit(&vec![1.0; x.len()]).unwrap();
        for (key, v) in [("x", x), ("y", y), ("params", &f.params), ("counts", &[f.rank as f64, f.free as f64, f.dof as f64])] {
            put(case, key, v);
        }
        put(case, "status", &[f.status as u8 as f64, f64::from(f.certificate.at_rounding_level)]);
    }
    OUT.with(|o| o.take())
}

fn put_early(case: &str, x: &[f64], y: &[f64], f: &Fit) {
    for (key, v) in [("x", x), ("y", y), ("params", &f.params), ("rss", &[f.rss]), ("residuals", &f.residuals)] {
        put(case, key, v);
    }
    put_status(case, f.status, &f.certificate);
}

fn put_odr(case: &str, f: &OdrFit) {
    put(case, "params", &f.params);
    put(case, "delta", &f.delta);
    put(case, "eps", &f.eps);
    put(case, "sums", &[f.sum, f.sum_x]);
    put(case, "s", &[f.s.unwrap()]);
    put(case, "counts", &[f.rank as f64, f.dof as f64]);
    put_status(case, f.status, &f.certificate);
    put(case, "infeasibility", &[f.infeasibility]);
    put(case, "cov", &f.covariance.as_ref().unwrap().data);
    put(case, "se", f.std_errors.as_ref().unwrap());
    put(case, "limits95", &f.limits(0.95).unwrap().iter().flat_map(|l| [l.0, l.1]).collect::<Vec<_>>());
}
