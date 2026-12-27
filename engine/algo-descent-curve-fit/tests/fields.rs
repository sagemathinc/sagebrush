//! The outputs and options that the other files do not pin to a number; every value here is worked out by hand.
use curve_fit::*;
use std::cell::Cell;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
fn line() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] + b[1] * x[0])
}

#[test]
fn certificate_with_two_parameters() {
    // the columns (1,1,1,1) and (-1,1,-1,1) are orthogonal; r = -(1,2,4,6) at the start, where a tiny radius
    // keeps the search. Tangent part squared 13^2/4 + 3^2/4 = 44.5, of |r|^2 = 57
    let m = line();
    let mut pr = Problem::new(&m, Data { x: &[-1.0, 1.0, -1.0, 1.0], k: 1, y: &[1.0, 2.0, 4.0, 6.0], sy: None });
    (pr.options.max_iter, pr.options.radius) = (1, 1e-12);
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    near(f.certificate.relative_offset, (44.5f64 / 12.5).sqrt(), 1e-9);
    near(f.certificate.cos_angle, (44.5f64 / 57.0).sqrt(), 1e-9);
    near(f.certificate.scaled_gradient, (42.25f64 / 57.0).sqrt(), 1e-9);
    // the tolerance decides the status
    pr.options.offset_tol = 2.0;
    assert_eq!((f.status, pr.fit(&[0.0, 0.0]).unwrap().status), (Status::IterationLimit, Status::Converged));
}

#[test]
fn counters() {
    let (values, grads) = (Cell::new(0), Cell::new(0));
    struct Counting<'a>(&'a Cell<usize>, &'a Cell<usize>, bool);
    impl Model for Counting<'_> {
        fn eval(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String> {
            self.0.set(self.0.get() + 1);
            for (i, o) in out.iter_mut().enumerate() {
                *o = b[0] * (b[1] * x.row(i)[0]).exp();
            }
            Ok(())
        }
        fn jac_b(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<bool, String> {
            let n = x.len();
            assert_eq!((n, x.width(), x.is_empty(), x.row(n).len()), (4, 1, false, 0));
            if self.2 {
                self.1.set(self.1.get() + 1);
                for i in 0..n {
                    out[i] = (b[1] * x.row(i)[0]).exp();
                    out[n + i] = b[0] * x.row(i)[0] * out[i];
                }
            }
            Ok(self.2)
        }
    }
    for exact in [true, false] {
        values.set(0);
        grads.set(0);
        let m = Counting(&values, &grads, exact);
        let f = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0, 3.0], k: 1, y: &[1.0, 1.6, 2.8, 4.4], sy: None }).fit(&[1.0, 0.3]).unwrap();
        assert_eq!(f.evaluations, values.get());
        assert!(f.iterations > 1 && f.iterations < 12);
        if exact {
            assert_eq!(f.jacobians, grads.get());
        }
    }
}

#[test]
fn conditioning_and_rank_tolerance() {
    // unit columns with the inner product c = 1/sqrt 2: singular values sqrt(1 +- c), ratio sqrt 2 - 1
    let m = line();
    let mut pr = Problem::new(&m, Data { x: &[0.0, 1.0], k: 1, y: &[1.0, 2.0], sy: None });
    near(pr.fit(&[0.0, 0.0]).unwrap().sv_ratio(), 2f64.sqrt() - 1.0, 1e-9);
    pr.options.rank_tol = 0.5;
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    assert_eq!((f.rank, f.free, f.undetermined.len()), (1, 2, 1));
    // the direction (1, -1) in scaled units, |columns| = (sqrt 2, 1): (-1/sqrt 2, 1)
    near(f.undetermined[0][0] / f.undetermined[0][1], -(0.5f64.sqrt()), 1e-9);
}

#[test]
fn a_profile_that_finds_something_better() {
    // residuals b^2 - 4, (b - 2)/2 and 3: the best point is b = 2, a side minimum lies near -1.9
    let m = PointModel::new(|x, b| [b[0] * b[0], 0.5 * b[0], 0.0][x[0] as usize]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0], k: 1, y: &[4.0, 1.0, 3.0], sy: None });
    let f = pr.fit(&[-3.0]).unwrap();
    assert!(f.status == Status::Converged && f.params[0] < -1.5);
    let p = pr.profile(&f, 0, 0.95, 0).unwrap();
    near(pr.fit(&p.better.expect("a better point")).unwrap().params[0], 2.0, 1e-8);
    // and none from the best one
    assert!(pr.profile(&pr.fit(&[3.0]).unwrap(), 0, 0.5, 0).unwrap().better.is_none());
}

#[test]
fn orthogonal_certificate() {
    // y = b_g x^2 for two groups g with the same data, stopped after one step far from the solution. In one group the
    // rows (e, d) of the extended problem have a one-dimensional complement of the tangent space, along
    // (u, -h u) with u = (g_2, -g_1), g = x^2, h = 2 b x
    let m = PointModel::new(|x, b| b[x[1] as usize] * x[0] * x[0]);
    let x = [1.0, 0.0, 2.0, 0.0, 1.0, 1.0, 2.0, 1.0];
    let d = OdrData { x: &x, k: 2, sx: Some(&[1.0, 0.0, 1.0, 0.0, 1.0, 0.0, 1.0, 0.0]), y: Some(&[1.0, 9.0, 1.0, 9.0]), sy: None };
    let f = fit_odr(&m, d, &[40.0, 40.0], &OdrOptions { max_iter: 1, ..Default::default() }).unwrap();
    assert_eq!((f.status, f.iterations, f.dof, f.rank), (Status::IterationLimit, 1, 2, 2));
    let b = f.params[0];
    let (e, d) = ([f.eps[0], f.eps[1]], [f.delta[0], f.delta[2]]);
    let t = [1.0 + d[0], 2.0 + d[1]];
    let (g, h) = ([t[0] * t[0], t[1] * t[1]], [2.0 * b * t[0], 2.0 * b * t[1]]);
    let u = [g[1], -g[0]];
    let sum = e[0] * e[0] + e[1] * e[1] + d[0] * d[0] + d[1] * d[1];
    let along = u[0] * (e[0] - h[0] * d[0]) + u[1] * (e[1] - h[1] * d[1]);
    let normal2 = along * along / (u[0] * u[0] * (1.0 + h[0] * h[0]) + u[1] * u[1] * (1.0 + h[1] * h[1]));
    let c = &f.certificate;
    near(f.sum, 2.0 * sum, 1e-12);
    near(f.sum_x, 2.0 * (d[0] * d[0] + d[1] * d[1]), 1e-12);
    near(c.relative_offset, (sum / normal2 - 1.0).sqrt(), 1e-6);
    near(c.cos_angle, (1.0 - normal2 / sum).sqrt(), 1e-6);
    let by_b = (g[0] * e[0] + g[1] * e[1]).abs() / (g[0] * g[0] + g[1] * g[1]).sqrt();
    let by_d = |i: usize| (h[i] * e[i] + d[i]).abs() / (1.0 + h[i] * h[i]).sqrt();
    near(c.scaled_gradient, by_b.max(by_d(0)).max(by_d(1)) / (2.0 * sum).sqrt(), 1e-6);
    assert!(!c.at_rounding_level && f.infeasibility == 0.0);
}

#[test]
fn a_profile_that_ends_at_an_edge() {
    // y = b, defined for b < 2 only; mean 1.5, s = sqrt(6)/... wide limits reach over the edge
    let m = PointModel::new(|_, b| if b[0] < 2.0 { b[0] } else { f64::NAN });
    let pr = Problem::new(&m, Data { x: &[], k: 0, y: &[0.0, 1.5, 3.0], sy: None });
    let f = pr.fit(&[1.0]).unwrap();
    let p = pr.profile(&f, 0, 0.95, 1).unwrap();
    assert_eq!(p.upper.kind, LimitKind::Edge);
    assert!(p.upper.value < 2.0 && p.upper.value > 2.0 - 1e-8);
    // below: 1.5 - t(0.975, 2) * 1.5/sqrt 3, with t = 4.302652729911275 (SciPy)
    near(p.lower.value, 1.5 - 4.302652729911275 * 1.5 / 3f64.sqrt(), 1e-9);
    assert_eq!((p.parameter, p.points.len()), (0, 3));
}

#[test]
fn differences_at_a_bound() {
    // the start sits on both bounds of the two parameters, so that only one-sided differences are possible
    let m = PointModel::new(|x, b| if b[0] < 1.0 || b[1] > 5.0 { f64::NAN } else { b[0] * b[0] * x[0] + b[1].powi(3) });
    let x = [0.0, 1.0, 2.0];
    let y: Vec<f64> = x.iter().map(|x| 4.0 * x + 27.0).collect();
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    pr.options.bounds = Some(vec![(1.0, 10.0), (0.0, 5.0)]);
    let f = pr.fit(&[1.0, 5.0]).unwrap();
    near(f.params[0], 2.0, 1e-9);
    near(f.params[1], 3.0, 1e-9);
    assert!(f.iterations < 12, "{}", f.iterations);
    // and with the solution at the corner: b0 = 1, b1 = 5, where the gradient pushes outward
    let y = [130.0, 126.0, 126.0];
    pr.data.y = &y;
    let f = pr.fit(&[2.0, 4.0]).unwrap();
    assert_eq!((&f.at_bound[..], &f.params[..], f.status), (&[0, 1][..], &[1.0, 5.0][..], Status::Converged));
    // residuals y - f = 5, 0, -1
    near(f.rss, 26.0, 1e-14);
    // difference steps by the caller's sizes
    pr.options.bounds = None;
    pr.data.y = &[27.0, 31.0, 35.0];
    pr.options.typical = Some(vec![1.0, 1.0]);
    near(pr.fit(&[1.5, 4.0]).unwrap().params[0], 2.0, 1e-9);
}

#[test]
fn derivative_in_x() {
    // the same orthogonal fit with and without the derivatives, on an exact parabola shifted by hand
    let x = [0.0, 1.0, 2.0, 3.0];
    let y = [0.1, 0.9, 4.2, 8.8];
    let used = Cell::new(0);
    let plain = PointModel::new(|x, b| b[0] * x[0] * x[0] + b[1]);
    let exact = PointModel::new(|x, b| b[0] * x[0] * x[0] + b[1])
        .with_grad_b(|x, _, g| (g[0], g[1]) = (x[0] * x[0], 1.0))
        .with_grad_x(|x, b, g| {
            used.set(used.get() + 1);
            g[0] = 2.0 * b[0] * x[0]
        });
    let d = OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None };
    let f = fit_odr(&plain, d, &[0.8, 0.3], &OdrOptions::default()).unwrap();
    let g = fit_odr(&exact, d, &[0.8, 0.3], &OdrOptions::default()).unwrap();
    assert!(used.get() > 0 && f.iterations > 0 && g.iterations > 0);
    for (a, b) in f.params.iter().zip(&g.params) {
        near(*a, *b, 1e-7);
    }
    // stationary in every shift: d_i = -e_i df/dx
    for i in 0..4 {
        assert!((g.delta[i] + g.eps[i] * 2.0 * g.params[0] * (x[i] + g.delta[i])).abs() < 1e-7);
    }
    let o = OdrOptions { max_iter: 1, ..Default::default() };
    assert_eq!(fit_odr(&exact, d, &[50.0, 30.0], &o).unwrap().status, Status::IterationLimit);
    let o = OdrOptions { rank_tol: 0.999, ..Default::default() };
    assert_eq!(fit_odr(&exact, d, &[0.8, 0.3], &o).unwrap().rank, 1);
    let two = OdrData { x: &x[..2], y: Some(&y[..2]), ..d };
    assert_eq!(fit_odr(&exact, two, &[0.8, 0.3], &OdrOptions::default()).unwrap().status, Status::Interpolates);
}

#[test]
fn global_weights_and_default_noise() {
    // one constant, seen by a set with sy = 1/2 (weight 4) and a set without errors (weight 1)
    let c = PointModel::new(|_, b| b[0]);
    let g = GlobalModel::new(vec![
        DataSet { model: &c, x: &[], k: 0, y: &[1.0, 2.0], sy: Some(&[0.5, 0.5]), map: vec![0] },
        DataSet { model: &c, x: &[], k: 0, y: &[4.0, 5.0], sy: None, map: vec![0] },
    ])
    .unwrap();
    assert_eq!((g.sy.as_deref(), g.k, &g.x[..], &g.y[..]), (Some(&[0.5, 0.5, 1.0, 1.0][..]), 1, &[0.0, 0.0, 1.0, 1.0][..], &[1.0, 2.0, 4.0, 5.0][..]));
    let mut pr = Problem::new(&g, g.data());
    pr.options.errors = Errors::Absolute;
    let f = pr.fit(&[0.0]).unwrap();
    near(f.params[0], (4.0 * 3.0 + 9.0) / 10.0, 1e-9);
    near(f.std_errors.as_ref().unwrap()[0], 0.1f64.sqrt(), 1e-9);
    // a new observation without sy_new has the standard deviation 1: half width z sqrt(1/10 + 1)
    let b = &pr.bands(&f, &g.row(1, &[]), BandKind::Observation, 0.95, None).unwrap()[0];
    near(b.upper - b.lower, 2.0 * 1.959963984540054 * 1.1f64.sqrt(), 1e-9);
}

#[test]
fn one_projected_step() {
    // y = c exp(-a x): one Gauss-Newton step in a, on r(a) = c(a) phi(a) - y with the best c for every a
    let (x, y, a) = ([0.0f64, 1.0, 2.0, 3.0, 4.0], [3.0, 1.0, 1.4, 0.2, 0.9], 0.45);
    let dot = |a: &[f64], b: &[f64]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
    let r = |a: f64| -> Vec<f64> {
        let phi: Vec<f64> = x.iter().map(|x| (-a * x).exp()).collect();
        let c = dot(&phi, &y) / dot(&phi, &phi);
        phi.iter().zip(&y).map(|(p, y)| c * p - y).collect()
    };
    let (h, r0) = (1e-5, r(a));
    let full: Vec<f64> = r(a + h).iter().zip(r(a - h)).map(|(p, m)| (p - m) / (2.0 * h)).collect();
    // Kaufman: the derivative with its component along phi taken out
    let phi: Vec<f64> = x.iter().map(|x| (-a * x).exp()).collect();
    let t = dot(&phi, &full) / dot(&phi, &phi);
    let kaufman: Vec<f64> = full.iter().zip(&phi).map(|(f, p)| f - t * p).collect();
    let m = PointModel::new(|x, b| b[1] * (-b[0] * x[0]).exp());
    let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &y, sy: None });
    (pr.options.linear, pr.options.max_iter, pr.options.radius) = (vec![1], 1, 1e6);
    let mut steps = vec![];
    for (kind, d) in [(Separable::Full, full), (Separable::Kaufman, kaufman)] {
        pr.options.separable = kind;
        let f = pr.fit(&[a, 0.0]).unwrap();
        near(f.params[0] - a, -dot(&d, &r0) / dot(&d, &d), 1e-7);
        steps.push(f.params[0] - a);
    }
    assert!((steps[0] / steps[1] - 1.0).abs() > 1e-3, "{steps:?}");
}

#[test]
fn global_derivatives() {
    // set 0: y = b0 + b1 x; set 1: the same formula with the one global parameter b0 in both places, y = b0 (1 + x)
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]).with_grad_b(|x, _, g| (g[0], g[1]) = (1.0, x[0]));
    let g = GlobalModel::new(vec![
        DataSet { model: &m, x: &[0.0, 1.0], k: 1, y: &[1.0, 4.0], sy: None, map: vec![0, 1] },
        DataSet { model: &m, x: &[1.0, 2.0], k: 1, y: &[3.0, 5.0], sy: None, map: vec![0, 0] },
    ])
    .unwrap();
    let mut j = [9.0; 8];
    assert_eq!(g.jac_b(Rows::new(&g.x, 4, 2).unwrap(), &[0.5, 0.5], &mut j), Ok(true));
    assert_eq!(j, [1.0, 1.0, 2.0, 3.0, 0.0, 1.0, 0.0, 0.0]);
    let mut pr = Problem::new(&g, g.data());
    pr.options.check_derivative = true;
    let f = pr.fit(&[0.5, 0.5]).unwrap();
    // b1 fits the second row exactly; b0 = (1 + 2*3 + 3*5)/(1 + 4 + 9) = 11/7
    near(f.params[0], 11.0 / 7.0, 1e-9);
    near(f.params[1], 4.0 - 11.0 / 7.0, 1e-9);
    assert_eq!((f.status, f.dof), (Status::Converged, 2));
}
