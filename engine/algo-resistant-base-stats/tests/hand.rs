//! Small cases worked out by hand from the definitions in SPEC.md, error values, and NaN flags.

use sagebrush_stats_small::*;

const NAN: f64 = f64::NAN;
const NEVER: Cancel<'static> = Cancel::NEVER;

#[track_caller]
fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= tol || g.is_nan() && w.is_nan() || g == w, "element {i}: {g} for {w}");
    }
}

#[test]
fn refused_and_nan() {
    let x = [1.0, NAN, 4.0];
    let trend = |breaks: &[f64], t: Option<&[f64]>| detrend(&x, Trend { degree: 1, breaks, continuous: true }, t, NanFlag::Omit, NEVER);
    assert!(matches!(trend(&[NAN], None), Err(Error::Argument(_))));
    assert!(matches!(trend(&[], Some(&[1.0, 1.0, 2.0])), Err(Error::Argument(_))));
    assert!(matches!(trend(&[], Some(&[1.0, 2.0])), Err(Error::Shape(_))));
    for w in [Window::Length(0.0), Window::Length(2.5), Window::Around(-1.0, 1.0), Window::Around(NAN, 1.0)] {
        assert!(matches!(movmedian(&x, w, NanFlag::Omit, Endpoints::Shrink, None, NEVER), Err(Error::Argument(_))));
    }
    let find = |m, f| is_outlier(&x, m, f, None, NEVER);
    assert!(matches!(find(Method::Median, Some(-1.0)), Err(Error::Argument(_))));
    assert!(matches!(find(Method::Grubbs, Some(1.5)), Err(Error::Argument(_))));
    assert!(matches!(find(Method::Gesd(Some(0)), None), Err(Error::Argument(_))));
    assert!(matches!(find(Method::Percentiles(50.0, 50.0), None), Err(Error::Argument(_))));
    assert!(matches!(find(Method::Percentiles(5.0, 50.0), Some(1.0)), Err(Error::Argument(_))));
    let marks = [false, true, false];
    assert!(matches!(fill_outliers(&x, &marks, None, Fill::Clip, None), Err(Error::Argument(_))));
    assert!(matches!(fill_outliers(&x, &marks[..2], None, Fill::Next, None), Err(Error::Shape(_))));
    assert!(matches!(t_two_sided(1.0, 0.5), Err(Error::Argument(_))));
    assert!(matches!(t_upper_quantile(0.6, 5.0), Err(Error::Argument(_))));
    assert!(matches!(grubbs_critical(2, 0.05), Err(Error::Argument(_))));
    let s = |b: &[f64], w| lscov(&[1.0, 1.0], 2, 1, b, 1, w, NEVER);
    let singular = Weighting::Covariance { c: &[1.0, 1.0, 1.0, 1.0], orthogonal: false };
    assert!(s(&[1.0, 2.0], singular) == Err(Error::Inconsistent));
    assert!(s(&[1.0, 2.0], Weighting::Covariance { c: &[1.0, 2.0, 2.0, 1.0], orthogonal: false }) == Err(Error::NotSemidefinite));
    assert!(s(&[1.0, 2.0], Weighting::Covariance { c: &[1.0, 0.5, 0.25, 1.0], orthogonal: false }) == Err(Error::NotSemidefinite));
    assert!(matches!(s(&[1.0, NAN], Weighting::None), Err(Error::NotFinite(_))));
    assert!(matches!(s(&[1.0], Weighting::None), Err(Error::Shape(_))));
    assert_eq!(Error::NotSemidefinite.to_string(), "the covariance matrix must be symmetric positive semidefinite");
    assert_eq!(Error::Inconsistent.to_string(), "the right-hand side is not in the range of [A T]");
    assert_eq!(Error::Cancelled.to_string(), "cancelled");
    // (the longest window: 2^53 elements on a side)
    let long = |b| movmedian(&[1.0, 2.0], Window::Around(b, 0.0), NanFlag::Omit, Endpoints::Shrink, None, NEVER);
    assert_eq!(long(9007199254740992.0), Ok(vec![1.0, 1.5]));
    assert!(matches!(long(9007199254740994.0), Err(Error::Argument(_))));
}

#[test]
fn by_hand() {
    // (small cases worked out on paper from the definitions in SPEC.md)
    let o = is_outlier(&[1.0, 2.0, 3.0], Method::MovMean(Window::Length(99.0)), None, None, NEVER).unwrap();
    assert_eq!((o.lower, o.upper, o.center), (vec![-1.0; 3], vec![5.0; 3], Some(vec![2.0; 3])));
    // (both ends equally far: the upper one goes first)
    assert_eq!(gesd_table(&[-9.0, -1.0, 0.0, 1.0, 9.0], 1, 0.05, NEVER).unwrap()[0].index, 4);
    // (of equal values the last goes first at the upper end, the first at the lower end)
    let order = |x: &[f64]| gesd_table(x, 2, 0.05, NEVER).unwrap().iter().map(|s| s.index).collect::<Vec<_>>();
    assert_eq!(order(&[9.0, 9.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0]), [1, 0]);
    assert_eq!(order(&[-9.0, -9.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0]), [0, 1]);
    // (at level 0 nothing is an outlier: a single spike has the largest statistic possible)
    for n in [5, 10, 15, 19, 28, 29, 36] {
        let mut x = vec![0.0; n];
        x[2] = 1.0;
        for m in [Method::Grubbs, Method::Gesd(Some(1))] {
            assert!(!is_outlier(&x, m, Some(0.0), None, NEVER).unwrap().flags[2]);
            assert!(is_outlier(&x, m, Some(1e-3), None, NEVER).unwrap().flags[2]);
        }
    }
    // (an infinite value: no finite standard deviation, so the tests find nothing)
    let o = is_outlier(&[1.0, 2.0, 1.0, 1e6, f64::INFINITY], Method::Grubbs, None, None, NEVER).unwrap();
    assert_eq!(o.flags, [false; 5]);
    assert!(o.lower[0].is_nan() && o.upper[0].is_nan());
    // (pchip: the end slope 25/3 is cut to 3)
    let f = fill_outliers(&[0.0, 7.0, 2.0, -8.0], &[false, true, false, false], None, Fill::Pchip, None).unwrap();
    near(&f, &[0.0, 1.75, 2.0, -8.0], 1e-15);
}

/// Rows with variance 0 hold exactly. A = (1, 1, 1)', and x = 1 is what the exact row says; the others are off by 2 and 4, with
/// variances 1 and 4: mse = (4/1 + 16/4)/2 = 4, and x has no error.
#[test]
fn rows_without_variance() {
    let near = |got: f64, want: f64| assert!((got - want).abs() < 1e-14, "{got} {want}");
    for orthogonal in [false, true] {
        for k in 0..3 {
            let (mut c, mut b) = ([0.0; 9], [1.0; 3]);
            for (i, var, off) in [((k + 1) % 3, 1.0, 2.0), ((k + 2) % 3, 4.0, 4.0)] {
                (c[4 * i], b[i]) = (var, 1.0 + off);
            }
            let s = lscov(&[1.0; 3], 3, 1, &b, 1, Weighting::Covariance { c: &c, orthogonal }, NEVER).unwrap();
            near(s.x[0], 1.0);
            near(s.std_err[0], 0.0);
            near(s.mse[0], 4.0);
        }
        // two exact rows that agree, and two that don't
        let c = [0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];
        let two = |b: &[f64]| lscov(&[1.0; 3], 3, 1, b, 1, Weighting::Covariance { c: &c, orthogonal }, NEVER);
        near(two(&[1.0, 3.0, 1.0]).unwrap().x[0], 1.0);
        assert_eq!(two(&[1.0, 3.0, 2.0]), Err(Error::Inconsistent));
    }
}
