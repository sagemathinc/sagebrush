//! The inputs of the fifth round: parameters without effect (columns of zeros) in front of, between and after others, and made by
//! the elimination itself. "40 digits": computed with `newton` and `jac` of check/check.py (`fifth` in check/make_expected.py).
use curve_fit::*;

const X: [f64; 8] = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0];
const Y: [f64; 8] = [3.0, 2.8, 5.15, 7.0, 8.9, 11.2, 12.95, 14.9];
/// The straight line through these data, 40 digits: intercept, slope, sum of squares, the two standard errors.
const LINE: [f64; 5] = [1.8166666666666667, 1.8345238095238095, 2.5236904761904762, 0.41863621805665963, 0.10007319694497425];

fn near(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() <= tol * b.abs() || a == b, "{a:?} is not {b:?}");
}
fn data() -> Data<'static> {
    Data { x: &X, k: 1, y: &Y, sy: None }
}
/// The fit has the line in the parameters `at`, and the others undetermined.
fn is_line(f: &Fit, at: [usize; 2]) {
    assert_eq!((f.status, f.rank, f.dof, f.undetermined.len()), (Status::Converged, 2, 6, f.params.len() - 2), "{f:?}");
    let se = f.std_errors.as_ref().unwrap();
    near(f.rss, LINE[2], 1e-12);
    for m in 0..2 {
        near(f.params[at[m]], LINE[m], 1e-8);
        near(se[at[m]], LINE[3 + m], 1e-8);
    }
    for k in (0..se.len()).filter(|k| !at.contains(k)) {
        assert_eq!((se[k], f.limits(0.95).unwrap()[k]), (f64::INFINITY, (f64::NEG_INFINITY, f64::INFINITY)));
    }
}

#[test]
fn a_dead_parameter_in_any_place() {
    for dead in 0..3 {
        let live = [[1, 2], [0, 2], [0, 1]][dead];
        let value = move |x: &[f64], b: &[f64]| 0.0 * b[dead] + b[live[0]] + b[live[1]] * x[0];
        let diff = PointModel::new(value);
        let exact = PointModel::new(value).with_grad_b(move |x, _, g| (g[dead], g[live[0]], g[live[1]]) = (0.0, 1.0, x[0]));
        for m in [&diff, &exact] {
            for way in 0..4 {
                let mut pr = Problem::new(m, data());
                match way {
                    1 => pr.options.geodesic = true,
                    2 => pr.options.linear = vec![0, 1, 2],
                    3 => (pr.options.linear, pr.options.separable) = (vec![0, 1], Separable::Kaufman),
                    _ => {}
                }
                let f = pr.fit(&[1.0, 0.5, 1.0]).unwrap();
                is_line(&f, live);
                // by hand: at the mean of x the curve is the mean of y, with the error s/sqrt(8)
                let b = &pr.bands(&f, &[3.5], BandKind::Curve, 0.95, None).unwrap()[0];
                near(b.value, 8.2375, 1e-12);
                near(b.se, (LINE[2] / 48.0).sqrt(), 1e-9);
                near(f.leverage.as_ref().unwrap()[0], 1.0 / 8.0 + 3.5 * 3.5 / 42.0, 1e-9);
                // the slope alone is a function of b that is determined; its profile is that of a linear model
                near(pr.function(&f, &|b| b[live[1]], 0.95).unwrap().se, LINE[4], 1e-8);
                let p = pr.profile(&f, live[1], 0.95, 1).unwrap();
                near(p.lower.value, f.limits(0.95).unwrap()[live[1]].0, 1e-8);
                near(p.upper.value, f.limits(0.95).unwrap()[live[1]].1, 1e-8);
            }
        }
    }
}

#[test]
fn a_break_beyond_the_data() {
    let m = PointModel::new(|x, b| b[0] * (x[0] - b[1]).max(0.0) + b[2] + b[3] * x[0]);
    is_line(&Problem::new(&m, data()).fit(&[1.0, 10.0, 1.0, 1.0]).unwrap(), [2, 3]);
}

#[test]
fn groups_without_members() {
    // means of groups: 1, 2, 3 and 5, 6, 10; by hand 2 and 7, sum of squares 2 + 14, 4 degrees of freedom, s = 2
    let m = PointModel::new(|x, b| b[x[0] as usize]);
    for (x, live) in [([1.0, 1.0, 1.0, 2.0, 2.0, 2.0], [1, 2]), ([0.0, 0.0, 0.0, 2.0, 2.0, 2.0], [0, 2])] {
        for linear in [vec![], vec![0, 1, 2]] {
            let mut pr = Problem::new(&m, Data { x: &x, k: 1, y: &[1.0, 2.0, 3.0, 5.0, 6.0, 10.0], sy: None });
            pr.options.linear = linear;
            let f = pr.fit(&[1.0; 3]).unwrap();
            assert_eq!((f.status, f.rank), (Status::Converged, 2));
            near(f.rss, 16.0, 1e-12);
            for (k, mean) in [(live[0], 2.0), (live[1], 7.0)] {
                near(f.params[k], mean, 1e-9);
                near(f.std_errors.as_ref().unwrap()[k], 2.0 / 3f64.sqrt(), 1e-9);
            }
        }
    }
}

#[test]
fn a_column_that_the_elimination_makes_zero_or_nearly() {
    // two parameters on row 0 alone, so that the line has the other 7 rows: 40 digits. In the second column these rows have t: 0, or
    // so small that its norm has few digits (this column is then still no direction of its own)
    let want = [0.97142857142857143, 2.0035714285714286, 0.12321428571428571, 0.13267268300719079, 0.029666513796135982];
    for t in [0.0, 5e-324, 1.5e-323, 1e-310, 1e-200] {
        let first = |x: &[f64]| f64::from(x[0] == 0.0);
        let m = PointModel::new(move |x, b| b[0] * first(x) + b[1] * (first(x) + t * (1.0 - first(x))) + b[2] + b[3] * x[0])
            .with_grad_b(move |x, _, g| (g[0], g[1], g[2], g[3]) = (first(x), first(x) + t * (1.0 - first(x)), 1.0, x[0]));
        let f = Problem::new(&m, data()).fit(&[1.0; 4]).unwrap();
        assert_eq!((f.status, f.rank, f.dof), (Status::Converged, 3, 5), "{t:e}");
        near(f.rss, want[2], 1e-10);
        near(f.params[0] + f.params[1] + f.params[2], 3.0, 1e-9); // row 0 is met exactly
        for k in 0..2 {
            near(f.params[2 + k], want[k], 1e-9);
            near(f.std_errors.as_ref().unwrap()[2 + k], want[3 + k], 1e-9);
        }
    }
}

#[test]
fn a_data_set_without_rows() {
    let line = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let set = |y, map| DataSet { model: &line, x: &X, k: 1, y, sy: None, map };
    let g = GlobalModel::new(vec![set(&[f64::NAN; 8], vec![0, 2]), set(&Y, vec![1, 2])]).unwrap();
    let mut pr = Problem::new(&g, g.data());
    pr.options.nan = Nan::Omit;
    let f = pr.fit(&[1.0, 1.0, 1.0]).unwrap();
    is_line(&f, [1, 2]);
    assert_eq!(g.parts(&f)[0], 0.0);
    near(g.parts(&f)[1], LINE[2], 1e-12);
}

#[test]
fn a_robust_fit_whose_exponential_has_died() {
    // exp(-800 x) is 0 for x >= 1: a constant is left. By hand: Huber's equation with s = 1 for 1, 2.5, 3, 4, 100 is
    // -1 + (2.5 - m) + (3 - m) + (4 - m) + 1 = 0, m = 19/6; the cost 197 + 1/6
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let mut pr = Problem::new(&m, Data { x: &[1.0, 2.0, 3.0, 4.0, 5.0], k: 1, y: &[1.0, 2.5, 3.0, 4.0, 100.0], sy: None });
    pr.options.loss = Loss::Huber;
    let f = pr.fit(&[1.0, 800.0, 3.0]).unwrap();
    assert_eq!((f.status, f.rank), (Status::Converged, 1));
    near(f.params[2], 19.0 / 6.0, 1e-9);
    near(f.cost, 197.0 + 1.0 / 6.0, 1e-12);
}

#[test]
fn the_certificate_counts_what_a_dead_parameter_leaves() {
    // the data of `certificate_with_two_parameters` in fields.rs, by hand: tangent part squared 44.5, normal part 12.5, of 57
    for dead in 0..3 {
        let live = [[1, 2], [0, 2], [0, 1]][dead];
        let m = PointModel::new(move |x, b| 0.0 * b[dead] + b[live[0]] + b[live[1]] * x[0]);
        let mut pr = Problem::new(&m, Data { x: &[-1.0, 1.0, -1.0, 1.0], k: 1, y: &[1.0, 2.0, 4.0, 6.0], sy: None });
        (pr.options.max_iter, pr.options.radius) = (1, 1e-12);
        let c = pr.fit(&[0.0; 3]).unwrap().certificate;
        near(c.relative_offset, (44.5f64 / 12.5).sqrt(), 1e-9);
        near(c.cos_angle, (44.5f64 / 57.0).sqrt(), 1e-9);
        near(c.scaled_gradient, (42.25f64 / 57.0).sqrt(), 1e-9);
    }
}

#[test]
fn an_orthogonal_fit_with_a_dead_parameter() {
    // sx = sy = 1; 40 digits, from the full problem in b and all shifts
    let want = [1.7280116217117164, 1.859853822368081, 0.57201298653935628, 0.42243530223863369, 0.10114176403765901];
    for dead in 0..3 {
        let live = [[1, 2], [0, 2], [0, 1]][dead];
        let m = PointModel::new(move |x, b| 0.0 * b[dead] + b[live[0]] + b[live[1]] * x[0]);
        let f = fit_odr(&m, OdrData { x: &X, k: 1, sx: None, y: Some(&Y), sy: None }, &[1.0; 3], &OdrOptions::default()).unwrap();
        assert_eq!((f.status, f.rank, f.dof), (Status::Converged, 2, 6));
        near(f.sum, want[2], 1e-10);
        let se = f.std_errors.unwrap();
        for k in 0..2 {
            near(f.params[live[k]], want[k], 1e-7);
            near(se[live[k]], want[3 + k], 1e-7);
        }
        assert_eq!(se[dead], f64::INFINITY);
    }
}

#[test]
fn an_infinite_tolerance_is_refused() {
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let mut pr = Problem::new(&m, data());
    pr.options.offset_tol = f64::INFINITY;
    assert!(matches!(pr.fit(&[0.0, 1.0]), Err(Error::Option(_))));
    let o = OdrOptions { offset_tol: f64::INFINITY, ..Default::default() };
    assert!(matches!(fit_odr(&m, OdrData { x: &X, k: 1, sx: None, y: Some(&Y), sy: None }, &[0.0, 1.0], &o), Err(Error::Option(_))));
}
