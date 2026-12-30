//! Fixed numbers for every public function, output field and option that the other files compare only with each other or not at all.
//! `merge_data.rs`: calculated in 50 digits by check/make_merge.py. The rest is worked out by hand, in the comment beside it.
#[path = "common/merge_data.rs"]
mod merge_data;
use curve_fit::*;
use merge_data::*;
use std::cell::Cell;

const X: [f64; 10] = [0.0, 0.9, 1.8, 2.6, 3.3, 4.4, 5.2, 6.1, 6.5, 7.4];
const Y: [f64; 10] = [5.9, 5.4, 4.4, 4.6, 3.5, 3.7, 2.8, 2.8, 2.4, 1.5];
const SY: [f64; 10] = [0.5, 0.4, 0.3, 0.4, 0.2, 0.3, 0.2, 0.1, 0.2, 0.3];
const SX: [f64; 10] = [0.1, 0.2, 0.1, 0.3, 0.2, 0.1, 0.4, 0.2, 0.3, 0.1];

fn near(what: &str, got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len(), "{what}");
    for (a, b) in got.iter().zip(want) {
        assert!(a == b || (a - b).abs() <= tol * b.abs(), "{what}: {a:?} is not {b:?}");
    }
}
/// b0 exp(-b1 x) with its derivatives.
fn decay() -> PointModel<'static> {
    PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp())
        .with_grad_b(|x, b, g| (g[0], g[1]) = ((-b[1] * x[0]).exp(), -b[0] * x[0] * (-b[1] * x[0]).exp()))
        .with_grad_x(|x, b, g| g[0] = -b[0] * b[1] * (-b[1] * x[0]).exp())
}
fn pairs(l: Vec<(f64, f64)>) -> Vec<f64> {
    l.into_iter().flat_map(|l| [l.0, l.1]).collect()
}
fn band(b: &Band) -> [f64; 4] {
    [b.value, b.se, b.lower, b.upper]
}

#[test]
fn a_nonlinear_fit_with_relative_and_absolute_errors() {
    let m = decay();
    let mut pr = Problem::new(&m, Data { x: &X, k: 1, y: &Y, sy: Some(&SY) });
    let s = (RSS[0] / 8.0).sqrt();
    let relative = (Errors::Relative, s, 8.0, &LIMITS90_REL, [&CURVE_REL, &CURVE_ALL_REL, &NEW_REL, &NEW_ALL_REL], &AREA_REL, &CRITERIA_REL, &PROFILE_REL);
    let absolute = (Errors::Absolute, 1.0, f64::INFINITY, &LIMITS90_ABS, [&CURVE_ABS, &CURVE_ALL_ABS, &NEW_ABS, &NEW_ALL_ABS], &AREA_ABS, &CRITERIA_ABS, &PROFILE_ABS);
    for (errors, sigma, nu, limits, bands, area, criteria, profile) in [relative, absolute] {
        pr.options.errors = errors;
        let f = pr.fit(&[6.0, 0.1]).unwrap();
        assert_eq!((f.status, f.rank, f.free, f.dof, f.nu, f.loss_scale), (Status::Converged, 2, 2, 8, nu, None));
        assert!(f.at_bound.is_empty() && f.undetermined.is_empty() && f.rows == (0..10).collect::<Vec<_>>());
        near("params", &f.params, &PARAMS, 1e-9);
        near("sums", &[f.rss, f.cost, f.s.unwrap(), f.sigma.unwrap()], &[RSS[0], RSS[0], s, sigma], 1e-10);
        near("covariance", &f.covariance.as_ref().unwrap().data, &INVERSE.map(|v| sigma * sigma * v), 1e-7);
        let r = INVERSE[1] / (INVERSE[0] * INVERSE[3]).sqrt();
        near("correlation", &f.correlation.as_ref().unwrap().data, &[1.0, r, r, 1.0], 1e-8);
        near("errors", f.std_errors.as_ref().unwrap(), &[sigma * INVERSE[0].sqrt(), sigma * INVERSE[3].sqrt()], 1e-8);
        near("leverage", f.leverage.as_ref().unwrap(), &LEVERAGE, 1e-7);
        near("singular values", &[f.sv_ratio()], &SV_RATIO, 1e-8);
        near("limits", &pairs(f.limits(0.9).unwrap()), limits, 1e-8);
        // the sandwich takes the size of the errors from the residuals, whatever `errors` says
        for (kind, want) in [(Sandwich::Hc0, &HC0), (Sandwich::Hc1, &HC1), (Sandwich::Hc2, &HC2), (Sandwich::Hc3, &HC3)] {
            near("sandwich", &f.sandwich(kind).unwrap().data, want, 1e-7);
        }
        for (kind, want) in [BandKind::Curve, BandKind::CurveSimultaneous, BandKind::Observation, BandKind::ObservationsSimultaneous].into_iter().zip(bands) {
            let b = pr.bands(&f, &[1.0, 10.0, 4.0], kind, 0.9, Some(&[0.1, 0.3, 0.7])).unwrap();
            near("band", &b.iter().flat_map(band).collect::<Vec<_>>(), want, 1e-8);
        }
        near("area", &band(&pr.function(&f, &|b| b[0] / b[1], 0.8).unwrap()), area, 1e-8);
        let c = pr.criteria(&f).unwrap();
        near("criteria", &[c.log_likelihood, c.k as f64, c.aic, c.aicc, c.bic, c.r2, c.r2_adjusted], criteria, 1e-9);
        let p = pr.profile(&f, 1, 0.9, 2).unwrap();
        assert!(p.parameter == 1 && p.better.is_none() && (p.lower.kind, p.upper.kind) == (LimitKind::Crossing, LimitKind::Crossing));
        near("profile", &[p.lower.value, p.upper.value, p.critical], &profile[..3], 1e-8);
        assert_eq!(p.points.len(), 5);
        for (q, want) in p.points.iter().zip(profile[3..].chunks(5)) {
            near("point", &[&[q.value, q.tau, q.delta][..], &q.params].concat(), want, 1e-7);
        }
    }
}

#[test]
fn errors_in_both_variables() {
    let m = decay();
    let d = OdrData { x: &X, k: 1, sx: Some(&SX), y: Some(&Y), sy: Some(&SY) };
    for (errors, sigma, nu, limits) in [(Errors::Relative, (ODR_SUMS[0] / 8.0).sqrt(), 8.0, &ODR_LIMITS90_REL), (Errors::Absolute, 1.0, f64::INFINITY, &ODR_LIMITS90_ABS)] {
        let f = fit_odr(&m, d, &[6.0, 0.1], &OdrOptions { errors, ..Default::default() }).unwrap();
        assert_eq!((f.status, f.rank, f.dof, f.nu, f.infeasibility), (Status::Converged, 2, 8, nu, 0.0));
        near("params", &f.params, &ODR_PARAMS, 1e-8);
        near("delta", &f.delta, &ODR_DELTA, 1e-6);
        near("eps", &f.eps, &ODR_EPS, 1e-6);
        near("sums", &[f.sum, f.sum_x, f.s.unwrap()], &[ODR_SUMS[0], ODR_SUMS[1], (ODR_SUMS[0] / 8.0).sqrt()], 1e-7);
        near("covariance", &f.covariance.as_ref().unwrap().data, &ODR_INVERSE.map(|v| sigma * sigma * v), 1e-6);
        near("errors", f.std_errors.as_ref().unwrap(), &[sigma * ODR_INVERSE[0].sqrt(), sigma * ODR_INVERSE[3].sqrt()], 1e-6);
        near("limits", &pairs(f.limits(0.9).unwrap()), limits, 1e-7);
    }
}

#[test]
fn a_circle_as_an_implicit_model() {
    let m = PointModel::new(|x, b| (x[0] - b[0]).powi(2) + (x[1] - b[1]).powi(2) - b[2] * b[2]);
    let x = [3.0, 1.0, 2.5, 2.4, 1.0, 3.1, -0.6, 2.3, -0.9, 0.8, 0.2, -0.9, 1.8, -0.7];
    let d = OdrData { x: &x, k: 2, sx: Some(&[0.2; 14]), y: None, sy: None };
    let (b, sum, se) = (&CIRCLE[..3], CIRCLE[3], &CIRCLE[4..]);
    for (errors, sigma) in [(Errors::Relative, (sum / 4.0).sqrt()), (Errors::Absolute, 1.0)] {
        let f = fit_odr(&m, d, &[0.8, 1.2, 1.7], &OdrOptions { errors, ..Default::default() }).unwrap();
        assert_eq!((f.status, f.rank, f.dof), (Status::Converged, 3, 4));
        near("params", &f.params, b, 1e-8);
        near("sums", &[f.sum, f.sum_x], &[sum, sum], 1e-8);
        near("errors", f.std_errors.as_ref().unwrap(), &[0, 1, 2].map(|k| sigma * se[k]), 1e-6);
        assert!(f.delta.iter().zip(&CIRCLE_DELTA).all(|(a, b)| (a - b).abs() < 1e-8) && f.eps.iter().all(|e| e.abs() < 1e-12) && f.infeasibility < 1e-10);
    }
}

#[test]
fn many_new_observations_after_few_rows() {
    // y = b0 + b1 x through (0,0), (1,3), (2,0): b = (1, 0), rss 6 with one degree of freedom, var of the curve at x: 6 (1/3 + (x-1)^2/2)
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0], k: 1, y: &[0.0, 3.0, 0.0], sy: None });
    let f = pr.fit(&[0.0, 0.0]).unwrap();
    // 40 rows at x = 3: Bonferroni's value is 254.6, Scheffe's 50.0
    let b = pr.bands(&f, &[3.0; 40], BandKind::ObservationsSimultaneous, 0.9, None).unwrap();
    assert!(MANY_NEW[1] < MANY_NEW[0] && b.len() == 40);
    near("half width", &[(b[39].upper - b[39].lower) / 2.0], &[MANY_NEW[1] * (6.0f64 * (7.0 / 3.0 + 1.0)).sqrt()], 1e-8);
}

#[test]
fn a_row_with_leverage_1() {
    // b0 is seen by the first row only; b1 is the mean 2 of the others, residuals -1, 0, 1: HC0 gives (1 + 0 + 1)/3^2
    let m = PointModel::new(|x, b| if x[0] == 0.0 { b[0] } else { b[1] });
    let f = Problem::new(&m, Data { x: &[0.0, 1.0, 1.0, 1.0], k: 1, y: &[7.0, 1.0, 2.0, 3.0], sy: None }).fit(&[1.0, 1.0]).unwrap();
    near("leverage", f.leverage.as_ref().unwrap(), &[1.0, 1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0], 1e-9);
    near("HC0", &[f.sandwich(Sandwich::Hc0).unwrap().entry(1, 1).unwrap()], &[2.0 / 9.0], 1e-8);
    for kind in [Sandwich::Hc2, Sandwich::Hc3] {
        assert!(f.sandwich(kind).unwrap().data.iter().all(|v| v.is_nan()));
    }
    // a mean with one row of weight 1e14 beside three of weight 1: its leverage is 1 - 3e-14, which counts as 1
    let m = PointModel::new(|_, b| b[0]);
    let f = Problem::new(&m, Data { x: &[], k: 0, y: &[1.0, 1.5, 2.5, 3.0], sy: Some(&[1e-7, 1.0, 1.0, 1.0]) }).fit(&[1.0]).unwrap();
    let h = f.leverage.as_ref().unwrap()[0];
    assert!(h < 1.0 && 1.0 - h < 1e-12, "{h:?}");
    assert!(f.sandwich(Sandwich::Hc0).unwrap().data[0].is_finite());
    assert!(f.sandwich(Sandwich::Hc2).unwrap().data[0].is_nan() && f.sandwich(Sandwich::Hc3).unwrap().data[0].is_nan());
}

#[test]
fn weighted_replicates() {
    // a constant through x = 0 (y = 0, 3 with weights 1, 1/4), x = 1 (y = 1), x = 2 (y = 2): group means 3/5, 1, 2, weights 5/4, 1, 1.
    // mean (3/4 + 1 + 2)/(13/4) = 15/13; pure 9/25 + (12/5)^2/4 = 9/5 with 1 degree of freedom; lack: rss 9/4 + 1 + 4 - (15/4)^2/(13/4)
    // = 38/13, less 9/5, with 2
    let m = PointModel::new(|_, b| b[0]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 0.0, 2.0], k: 1, y: &[0.0, 1.0, 3.0, 2.0], sy: Some(&[1.0, 1.0, 2.0, 1.0]) });
    let f = pr.fit(&[1.0]).unwrap();
    near("mean", &f.params, &[15.0 / 13.0], 1e-10);
    let l = pr.lack_of_fit(&f).unwrap();
    let lack: f64 = 38.0 / 13.0 - 1.8;
    let ratio = lack / 2.0 / 1.8;
    // P(F > f) for (2, 1) degrees of freedom is (1 + 2 f)^(-1/2)
    near("lack of fit", &[l.ss_lack, l.ss_pure, l.f, l.p_value], &[lack, 1.8, ratio, (1.0 + 2.0 * ratio).powf(-0.5)], 1e-9);
    assert_eq!((l.df_lack, l.df_pure), (2, 1));
}

#[test]
fn as_many_runs_as_possible() {
    // eight residuals above and two below: + + + - + + + + - +, 5 runs, the largest number there is
    let m = PointModel::new(|_, b| b[0]);
    let f = Problem::new(&m, Data { x: &[], k: 0, y: &[1.0, 1.0, 1.0, -4.0, 1.0, 1.0, 1.0, 1.0, -4.0, 1.0], sy: None }).fit(&[0.5]).unwrap();
    let r = f.runs().unwrap();
    assert_eq!((r.runs, r.positive, r.negative), (5, 8, 2));
    near("runs", &[r.z, r.p_normal, r.p_few, r.p_many], &RUNS, 1e-12);
}

#[test]
fn many_starts() {
    // the mean of 2, 3, 4 by a model that ends at 3.9. The points of the box (2, 6) are 4, 3, 5, 2.5, 4.5, 3.5, 5.5, 2.25: four of them fail
    let m = PointModel::new(|_, b| if b[0] < 3.9 { b[0] } else { f64::NAN });
    let r = multi_start(&Problem::new(&m, Data { x: &[], k: 0, y: &[2.0, 3.0, 4.0], sy: None }), &[(2.0, 6.0)], 8).unwrap();
    assert_eq!((r.failed, r.minima.len(), r.minima[0].hits, r.best.status), (4, 1, 4, Status::Converged));
    near("best", &[r.best.params[0], r.best.cost, r.minima[0].params[0], r.minima[0].cost], &[3.0, 2.0, 3.0, 2.0], 1e-9);
    // two minima, the smaller sum first
    let m = PointModel::new(|x, b| [b[0] * b[0], 0.5 * b[0], 0.0][x[0] as usize]);
    let r = multi_start(&Problem::new(&m, Data { x: &[0.0, 1.0, 2.0], k: 1, y: &[4.0, 1.0, 3.0], sy: None }), &[(-3.0, 3.0)], 16).unwrap();
    assert_eq!((r.minima.len(), r.minima[0].hits + r.minima[1].hits, r.failed), (2, 16, 0));
    let (a, b) = (&r.minima[0], &r.minima[1]);
    near("two minima", &[a.params[0], a.cost, b.params[0], b.cost], &TWO_MINIMA, 1e-8);
    near("best", &[r.best.params[0], r.best.cost], &TWO_MINIMA[..2], 1e-8);
    // `best` has the least sum of all; the list keeps the first hit, which can be larger in the last digits
    assert!(r.best.cost <= a.cost && a.cost - r.best.cost < 1e-12 * a.cost);
}

#[test]
fn sets_of_different_width() {
    // set 0 without regressors, y = b0; set 1 with two, y = b0 + b1 u v
    let (c, p) = (PointModel::new(|_, b| b[0]), PointModel::new(|x, b| b[0] + b[1] * x[0] * x[1]));
    let sets = |sy| {
        vec![
            DataSet { model: &c, x: &[], k: 0, y: &[1.0, 3.0], sy: None, map: vec![0] },
            DataSet { model: &p, x: &[1.0, 2.0, 3.0, 1.0], k: 2, y: &[6.0, 8.0], sy, map: vec![0, 1] },
        ]
    };
    let g = GlobalModel::new(sets(Some(&[0.5, 0.5]))).unwrap();
    assert_eq!((g.k, g.row(0, &[]), g.row(1, &[4.0, 5.0])), (3, vec![0.0; 3], vec![1.0, 4.0, 5.0]));
    assert_eq!((&g.x[..], g.sy.as_deref()), (&[0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 2.0, 1.0, 3.0, 1.0][..], Some(&[1.0, 1.0, 0.5, 0.5][..])));
    let d = g.data();
    assert_eq!((d.x, d.k, d.y, d.sy), (&g.x[..], 3, &g.y[..], g.sy.as_deref()));
    assert!(GlobalModel::new(sets(None)).unwrap().sy.is_none());
    // weights 1, 1, 4, 4: normal equations 10 b0 + 20 b1 = 60, 20 b0 + 52 b1 = 144, so b = (2, 2); residuals -1, 1, 0, 0
    let pr = Problem::new(&g, d);
    let f = pr.fit(&[1.0, 1.0]).unwrap();
    near("params", &f.params, &[2.0, 2.0], 1e-9);
    let parts = g.parts(&f);
    assert!((parts[0] - 2.0).abs() < 1e-9 && parts[1] < 1e-12);
    near("value", &[pr.bands(&f, &g.row(1, &[4.0, 5.0]), BandKind::Curve, 0.9, None).unwrap()[0].value], &[42.0], 1e-9);
}

#[test]
fn models_by_rows() {
    // f = b0 u + v^2 at (1, 2) and (3, 4), b0 = 5; derivatives by columns
    let m = PointModel::new(|x, b| b[0] * x[0] + x[1] * x[1]).with_grad_b(|x, _, g| g[0] = x[0]).with_grad_x(|x, b, g| (g[0], g[1]) = (b[0], 2.0 * x[1]));
    let x = Rows::new(&[1.0, 2.0, 3.0, 4.0], 2, 2).unwrap();
    assert_eq!((x.len(), x.width(), x.is_empty(), x.row(1), x.row(2)), (2, 2, false, &[3.0, 4.0][..], &[][..]));
    assert!(Rows::new(&[1.0; 3], 2, 2).is_none() && Rows::new(&[], usize::MAX, 2).is_none());
    let (mut f, mut b, mut d) = ([0.0; 2], [0.0; 2], [0.0; 4]);
    m.eval(x, &[5.0], &mut f).unwrap();
    assert_eq!((m.jac_b(x, &[5.0], &mut b), m.jac_x(x, &[5.0], &mut d)), (Ok(true), Ok(true)));
    assert_eq!((f, b, d), ([9.0, 31.0], [1.0, 3.0], [5.0, 5.0, 4.0, 8.0]));
}

#[test]
fn laws_at_the_ends() {
    let n = f64::NAN;
    assert!([dist::ln_gamma(0.0), dist::ln_gamma(n), dist::normal_sf(n), dist::t_sf(1.0, 0.0), dist::f_sf(1.0, f64::INFINITY, 3.0)].iter().all(|v| v.is_nan()));
    assert!([dist::t_critical(0.0, 3.0), dist::t_critical(1.0, 3.0), dist::f_critical(0.05, 0.0, 3.0), dist::f_critical(1.0, 2.0, 3.0)].iter().all(|v| v.is_nan()));
    assert_eq!((dist::t_sf(f64::INFINITY, 3.0), dist::t_sf(f64::NEG_INFINITY, 3.0), dist::f_sf(f64::INFINITY, 2.0, 3.0), dist::f_sf(-1.0, 2.0, 3.0)), (0.0, 1.0, 0.0, 1.0));
    // P(T > t) for 1 degree of freedom is 1/(pi t) far out
    near("far tail", &[dist::t_sf(1e200, 1.0)], &[1e-200 / std::f64::consts::PI], 1e-12);
    // Cornish and Fisher's expansion of the chi-square quantile, exact to rounding here
    near("large degrees of freedom", &[dist::f_critical(0.05, 1e10, f64::INFINITY)], &[1.0000232618567759246], 1e-13);
}

#[test]
fn a_start_where_a_parameter_has_no_effect() {
    // b0 exp(-b1 x) + b2 from (0, 0, 0): with b0 = 0 the rate has no effect, and for y symmetric in x the gradient stays 0 in it. The search
    // ends at the constant 6/5 with the sum 14/5: stationary, but no minimum, since b0 = b2 = 1 with a large rate gives the sum 2
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0, 3.0, 4.0], k: 1, y: &[2.0, 1.0, 0.0, 1.0, 2.0], sy: None });
    let f = pr.fit(&[0.0; 3]).unwrap();
    near("the sum", &[f.rss], &[2.8], 1e-9);
    // `status` alone does not show it; the rank and the errors do
    assert_eq!((f.status, f.rank, f.free, f.undetermined.len()), (Status::Converged, 2, 3, 1));
    assert!(f.std_errors.unwrap()[0].is_infinite());
    assert!(pr.fit(&[1.0, 5.0, 1.0]).unwrap().rss < 2.0 + 1e-9);
}

#[test]
fn fewer_rows_than_parameters_and_a_lost_rank() {
    // a peak on a background through 3 points, 4 parameters: the peak has shrunk onto the last row, the other two share the background -0.9
    let m = PointModel::new(|x, b| b[0] * (-0.5 * ((x[0] - b[1]) / b[2]).powi(2)).exp() + b[3]);
    let pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0], k: 1, y: &[-1.2, -0.6, -1.5], sy: None });
    let f = pr.fit(&[1.0, 0.3, 1.0, 0.0]).unwrap();
    // residuals -0.3, 0.3, 0: no rounding errors, and still `Interpolates`, as for every certified fit with n < p
    assert_eq!((f.status, f.rank), (Status::Interpolates, 2));
    near("the sum", &[f.rss], &[0.18], 1e-9);
    assert!(f.std_errors.is_none() && f.sigma.is_none() && f.covariance.is_none() && f.leverage.is_none() && f.limits(0.9).is_err());
}

#[test]
fn a_search_that_cannot_leave_the_start_says_so() {
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2]);
    let mut pr = Problem::new(&m, Data { x: &[0.0, 1.0, 2.0, 3.0], k: 1, y: &[1.0, 2.9, 5.2, 6.8], sy: None });
    for (radius, typical) in [(1e-300, None), (1.0, Some(vec![1e300; 3]))] {
        (pr.options.radius, pr.options.typical) = (radius, typical);
        let f = pr.fit(&[1.0; 3]).unwrap();
        assert_eq!((f.status, &f.params[..]), (Status::Stalled, &[1.0; 3][..]));
    }
}

#[test]
fn a_vertical_line_is_no_function() {
    // all x equal and errors in both variables: the best line is vertical, so the slope grows until the iterations end
    let m = PointModel::new(|x, b| b[0] + b[1] * x[0]);
    let d = OdrData { x: &[1.0; 5], k: 1, sx: None, y: Some(&[0.5, 1.5, 1.0, 2.5, 2.0]), sy: None };
    let f = fit_odr(&m, d, &[1.0, 1.0], &OdrOptions { max_iter: 200, ..Default::default() }).unwrap();
    assert!(f.status == Status::IterationLimit && f.params[1].abs() > 100.0 && f.sum < 1e-3, "{f:?}");
}

/// Every call that takes long, stopped at its `after`-th question: `Cancelled`, and no question more.
#[test]
fn every_long_call_can_be_stopped() {
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp());
    let (after, asked) = (Cell::new(usize::MAX), Cell::new(0));
    let stop = || {
        asked.set(asked.get() + 1);
        asked.get() > after.get()
    };
    let mut pr = Problem::new(&m, Data { x: &X, k: 1, y: &Y, sy: Some(&SY) });
    let f = pr.fit(&[6.0, 0.1]).unwrap();
    pr.options.stop = &stop;
    let o = OdrOptions { stop: &stop, ..Default::default() };
    let d = OdrData { x: &X, k: 1, sx: Some(&SX), y: Some(&Y), sy: Some(&SY) };
    let mut linear = pr.clone();
    linear.options.linear = vec![0];
    let calls: [&dyn Fn() -> Option<Error>; 7] = [
        &|| pr.fit(&[6.0, 0.1]).err(),
        &|| linear.fit(&[6.0, 0.1]).err(),
        &|| pr.profile(&f, 1, 0.9, 1).err(),
        &|| pr.bands(&f, &[1.0, 2.0], BandKind::Curve, 0.9, None).err(),
        &|| pr.function(&f, &|b| b[0] / b[1], 0.9).err(),
        &|| multi_start(&pr, &[(5.0, 7.0), (0.0, 0.3)], 2).err(),
        &|| fit_odr(&m, d, &[6.0, 0.1], &o).err(),
    ];
    for (i, call) in calls.iter().enumerate() {
        asked.set(0);
        after.set(usize::MAX);
        assert!(call().is_none());
        let all = asked.get();
        assert!(all > 3, "call {i} asks {all} times");
        for k in (0..all).step_by((all / 40).max(1)) {
            asked.set(0);
            after.set(k);
            assert_eq!((call(), asked.get()), (Some(Error::Cancelled), k + 1), "call {i}");
        }
    }
    assert!(!never());
}

#[test]
fn sizes_have_no_limit_of_ours() {
    // 1500 parameters, all but two held
    let m = PointModel::new(|x, b| b[0] * (-b[1] * x[0]).exp() + b[2..].iter().sum::<f64>());
    let mut pr = Problem::new(&m, Data { x: &X, k: 1, y: &Y, sy: None });
    pr.options.fixed = (2..1500).collect();
    let mut start = vec![0.0; 1500];
    (start[0], start[1]) = (6.0, 0.1);
    let f = pr.fit(&start).unwrap();
    let two = decay();
    let small = Problem::new(&two, Data { x: &X, k: 1, y: &Y, sy: None });
    let g = small.fit(&[6.0, 0.1]).unwrap();
    assert_eq!((f.status, f.free), (Status::Converged, 2));
    assert!((f.params[1] - g.params[1]).abs() < 1e-9 * g.params[1].abs());
    // more points of a profile than the 10 000 a side that were allowed once
    assert!(small.profile(&g, 0, 0.9, 10_001).unwrap().points.len() >= 10_001);
}

#[test]
fn messages() {
    let all = [
        (Error::Shape("a"), "a"),
        (Error::Empty("b"), "b"),
        (Error::Option("c"), "c"),
        (Error::NotAvailable("d"), "d"),
        (Error::BadData { row: 3 }, "the data are not finite in row 3"),
        (Error::BadSigma { row: 4 }, "the standard deviation in row 4 is not a positive number"),
        (Error::MissingErrors, "absolute errors were asked for, but no standard deviations were given"),
        (Error::OutsideBounds { parameter: 1 }, "parameter 1 does not start inside its bounds"),
        (Error::NotLinear { parameter: 2 }, "the model is not linear in parameter 2"),
        (Error::WrongDerivative { parameter: 5 }, "the derivative given for parameter 5 disagrees with differences"),
        (Error::ZeroScale, "the scale of the residuals is zero"),
        (Error::TooLarge, "the problem is too large"),
        (Error::Cancelled, "cancelled"),
        (Error::Model("e".into()), "the model failed: e"),
    ];
    for (e, text) in all {
        assert_eq!(e.to_string(), text);
    }
    assert!(R2_WARNING.starts_with("R^2 compares the fit with a constant."));
}
