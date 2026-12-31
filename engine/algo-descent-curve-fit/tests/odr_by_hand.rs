//! Fits with errors in x and y whose results are worked out by hand, in the comment beside them.
use curve_fit::*;

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs(), "{a:?} is not {b:?}");
}
fn line<'a>() -> PointModel<'a> {
    PointModel::new(|x, b| b[0] + b[1] * x[0]).with_grad_b(|x, _, g| (g[0], g[1]) = (1.0, x[0])).with_grad_x(|_, b, g| g[0] = b[1])
}

#[test]
fn entries_of_a_matrix() {
    // rows 1 2 3 and 4 5 6, stored by columns; nothing beside them, also where the place in `data` exists
    let m = Matrix { rows: 2, cols: 3, data: vec![1.0, 4.0, 2.0, 5.0, 3.0, 6.0] };
    assert_eq!([m.entry(0, 0), m.entry(1, 0), m.entry(0, 2), m.entry(1, 2)], [Some(1.0), Some(4.0), Some(3.0), Some(6.0)]);
    assert_eq!([m.entry(2, 0), m.entry(3, 1), m.entry(0, 3), m.entry(2, 3), m.entry(usize::MAX, 1), m.entry(0, usize::MAX)], [None; 6]);
}

#[test]
fn one_degree_of_freedom() {
    // (-2, 0), (0, 3), (2, 0): the centre is (0, 1), the sums of squares about it are 8 in x and 6 in y, the products cancel.
    // The nearest line is y = 1, with the sum 6; 3 - 2 = 1 degree of freedom, so s = sqrt 6
    let (x, y) = ([-2.0, 0.0, 2.0], [0.0, 3.0, 0.0]);
    let f = fit_odr(&line(), OdrData { x: &x, k: 1, sx: None, y: Some(&y), sy: None }, &[0.8, 0.1], &OdrOptions::default()).unwrap();
    assert_eq!((f.status, f.rank, f.dof, f.nu), (Status::Converged, 2, 1, 1.0));
    assert!((f.params[0] - 1.0).abs() < 1e-7 && f.params[1].abs() < 1e-7, "{:?}", f.params);
    near(f.sum, 6.0, 1e-12);
    near(f.s.unwrap(), 6f64.sqrt(), 1e-12);
    // at slope 0 the shifts are 0 and the rows of the reduced problem are (1, x): variances 6/3 and 6/8
    let se = f.std_errors.unwrap();
    near(se[0], 2f64.sqrt(), 1e-6);
    near(se[1], 0.75f64.sqrt(), 1e-6);
}

#[test]
fn rounding_level_in_any_units_of_the_errors() {
    // the judgement compares residuals and rounding errors in units of sx and sy: the same factor in both changes nothing
    let x: Vec<f64> = (0..9).map(|i| 0.7 * i as f64 - 2.3).collect();
    let exact: Vec<f64> = x.iter().map(|x| 0.3 + 0.9 * x).collect();
    // far more than rounding errors, and far below them if they were counted in the wrong units
    let off: Vec<f64> = exact.iter().enumerate().map(|(i, y)| y + 1e-9 * [1.0, -2.0, 1.0][i % 3]).collect();
    for unit in [1e-6, 1.0, 1e6] {
        let e = vec![unit; 9];
        let at = |y: &[f64], b: [f64; 2]| {
            let o = OdrOptions { max_iter: 1, ..Default::default() };
            fit_odr(&line(), OdrData { x: &x, k: 1, sx: Some(&e), y: Some(y), sy: Some(&e) }, &b, &o).unwrap().certificate
        };
        assert!(at(&exact, [0.3, 0.9]).at_rounding_level, "{unit}");
        // the first step from here ends about 1e-8 from the best line
        let c = at(&off, [0.3 + 1e-4, 0.9 + 1e-4]);
        assert!(!c.at_rounding_level, "{unit}: {c:?}");
    }
}

#[test]
fn the_gradient_in_the_parameters() {
    // y = exp(b x) from a start far away, one step: with sx = 1e-6 the shifts hardly matter, and the largest scaled gradient is
    // the one in b, |sum g e| / (|g| sqrt(sum)), g = x exp(b x)
    let (x, y) = ([0.5, 1.0, 1.5, 2.0], [1.7, 2.6, 4.6, 7.3]);
    let m = PointModel::new(|x, b| (b[0] * x[0]).exp()).with_grad_b(|x, b, g| g[0] = x[0] * (b[0] * x[0]).exp()).with_grad_x(|x, b, g| g[0] = b[0] * (b[0] * x[0]).exp());
    let d = OdrData { x: &x, k: 1, sx: Some(&[1e-6; 4]), y: Some(&y), sy: None };
    let f = fit_odr(&m, d, &[2.5], &OdrOptions { max_iter: 1, ..Default::default() }).unwrap();
    let g: Vec<f64> = x.iter().zip(&f.delta).map(|(x, d)| (x + d) * (f.params[0] * (x + d)).exp()).collect();
    let (ge, gg): (f64, f64) = (g.iter().zip(&f.eps).map(|(g, e)| g * e).sum(), g.iter().map(|g| g * g).sum());
    let want = ge.abs() / (gg * f.sum).sqrt();
    assert!(f.status == Status::IterationLimit && want > 0.5, "{want} {f:?}");
    near(f.certificate.scaled_gradient, want, 1e-9);
}

#[test]
fn one_iteration_of_an_implicit_fit_is_one() {
    // a circle about the origin through (+-2, 0), (0, +-2), from the radius 1: one step is allowed, made and counted
    let m = PointModel::new(|x, b| x[0] * x[0] + x[1] * x[1] - b[0] * b[0]);
    let x = [2.0, 0.0, 0.0, 2.0, -2.0, 0.0, 0.0, -2.0];
    let fit = |max_iter| fit_odr(&m, OdrData { x: &x, k: 2, sx: None, y: None, sy: None }, &[1.0], &OdrOptions { max_iter, ..Default::default() }).unwrap();
    let one = fit(1);
    assert_eq!((one.iterations, one.status), (1, Status::IterationLimit));
    assert!(one.params[0] > 1.01, "{one:?}");
    near(fit(1000).params[0], 2.0, 1e-9);
}
