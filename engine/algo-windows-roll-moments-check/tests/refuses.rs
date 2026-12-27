//! Without the pack: hand-made windows with known answers, and broken outputs that must be refused.
use roll_moments_check::{exact, rolling, window, Kind, Refusal};

const X: [f64; 5] = [1.0, 2.0, 4.0, 8.0, 9.0];

#[test]
fn known_values() {
    let near = |k, x: &[f64], y: &[f64]| exact(k, x, y).unwrap().nearest();
    assert_eq!(near(Kind::Sum, &[0.1, 0.2], &[]), 0.1 + 0.2);
    assert_eq!(near(Kind::Sum, &[1e100, 1.0, -1e100], &[]), 1.0);
    assert_eq!(near(Kind::Mean, &[f64::MAX, f64::MAX], &[]), f64::MAX);
    assert_eq!(near(Kind::Sum, &[f64::MAX, f64::MAX], &[]), f64::INFINITY);
    assert_eq!(near(Kind::Mean, &[5e-324, 0.0, 0.0], &[]), 0.0);
    assert_eq!(near(Kind::Var(1), &[1.0, 2.0, 3.0, 4.0], &[]), 5.0 / 3.0);
    assert_eq!(near(Kind::Std(0), &[1.0, 3.0], &[]), 1.0);
    assert_eq!(near(Kind::Sem(1), &[1.0, 3.0], &[]), 1.0);
    // 0, 0, 0, 1: m2 = 3/16, m3 = 3/32, m4 = 21/256, so g1 = 2/sqrt 3, g2 = 7/3 - 3, G1 = g1 sqrt(12)/2 = 2, G2 = 4
    let z = [0.0, 0.0, 0.0, 1.0];
    assert_eq!(near(Kind::Skew(false), &z, &[]), (4.0f64 / 3.0).sqrt());
    assert_eq!(near(Kind::Skew(true), &z, &[]), 2.0);
    assert_eq!(near(Kind::Skew(true), &[0.0, 1.0, 1.0, 1.0], &[]), -2.0);
    assert_eq!(near(Kind::Kurt(false), &z, &[]), -2.0 / 3.0);
    assert_eq!(near(Kind::Kurt(true), &z, &[]), 4.0);
    assert_eq!(near(Kind::Cov(1), &[1.0, 2.0, 3.0], &[2.0, 1.0, 0.0]), -1.0);
    assert_eq!(near(Kind::Corr, &[1.0, 2.0, 3.0], &[2.0, 1.0, 0.0]), -1.0);
    assert_eq!(near(Kind::Corr, &[1.0, 2.0, 3.0], &[1.0, 3.0, 2.0]), 0.5);
    assert_eq!(near(Kind::WMean, &[1.0, 5.0], &[3.0, 1.0]), 2.0);
    assert_eq!(near(Kind::WVar(0), &[1.0, 5.0], &[3.0, 1.0]), 3.0);
    assert_eq!(near(Kind::WVar(1), &[1.0, 5.0, 7.0], &[3.0, 1.0, 0.0]), 6.0);
    assert!(exact(Kind::Corr, &[1.0, 1.0], &[1.0, 2.0]).is_none());
    assert!(exact(Kind::Skew(true), &[3.0; 4], &[]).is_none());
    assert!(exact(Kind::Var(1), &[3.0], &[]).is_none());
}

#[test]
fn broken_outputs() {
    let (s, e) = ([0, 0, 0, 1, 2], [1, 2, 3, 4, 5]);
    let good = [f64::NAN, f64::NAN, 7.0 / 3.0, 28.0 / 3.0, 7.0];
    let run = |out: &[f64]| rolling(Kind::Var(1), &X, &[], &s, &e, 3, out);
    assert!(run(&good).is_ok());
    let with = |i: usize, v: f64| {
        let mut o = good;
        o[i] = v;
        run(&o)
    };
    assert_eq!(run(&good[1..]), Err(Refusal::Shape));
    assert!(matches!(with(0, 0.0), Err(Refusal::Defined { row: 0, .. })));
    assert!(matches!(with(2, f64::NAN), Err(Refusal::Defined { row: 2, .. })));
    assert!(matches!(with(3, 28.0 / 3.0 * (1.0 + 1e-14)), Err(Refusal::Far { row: 3, .. })));
    assert!(with(3, f64::from_bits((28.0f64 / 3.0).to_bits() + 2)).is_err());
    assert!(with(4, f64::INFINITY).is_err());
    assert!(with(4, -7.0).is_err());
    assert!(with(4, 0.0).is_err());
    // another ddof, another window, min_periods ignored
    assert!(run(&[f64::NAN, f64::NAN, 14.0 / 9.0, 56.0 / 9.0, 14.0 / 3.0]).is_err());
    assert!(run(&[f64::NAN, f64::NAN, 28.0 / 3.0, 7.0, 7.0]).is_err());
    assert!(run(&[f64::NAN, 0.5, 7.0 / 3.0, 28.0 / 3.0, 7.0]).is_err());
}

#[test]
fn refuses_drift_noise_and_wrong_signs() {
    // what add/remove leaves behind
    assert!(window(Kind::Sum, &[1.0, 1.0], &[], 0.0).is_err());
    assert!(window(Kind::Var(1), &[0.1, 0.1, 0.1], &[], 1e-33).is_err());
    assert!(window(Kind::Var(1), &[0.1, 0.1, 0.1], &[], 0.0).is_ok());
    assert!(window(Kind::Mean, &[0.1, 0.1, 0.1], &[], 0.10000000000000002).is_err());
    assert!(window(Kind::Skew(true), &[0.0, 0.0, 0.0, 1.0], &[], -2.0).is_err());
    assert!(window(Kind::Skew(true), &[1.0, 2.0, 3.0], &[], 1e-20).is_err());
    assert!(window(Kind::Kurt(true), &[0.0, 0.0, 0.0, 1.0], &[], 4.0 - 1e-14).is_err());
    assert!(window(Kind::Kurt(false), &[0.0, 0.0, 0.0, 1.0], &[], 4.0).is_err());
    assert!(window(Kind::Corr, &[1.0, 1.0], &[1.0, 2.0], 0.0).is_err());
    assert!(window(Kind::Corr, &[1.0, 2.0], &[1.0, 2.0], 1.0000000000000002).is_err());
    assert!(window(Kind::Cov(1), &[1.0, 2.0, 3.0], &[2.0, 1.0, 0.0], 1.0).is_err());
    assert!(window(Kind::WVar(1), &[1.0, 5.0], &[3.0, 1.0], 3.0).is_err());
    // one unit off at the smallest normal numbers, and just below them, where SPEC.md allows a unit
    let (tiny, next) = (f64::MIN_POSITIVE, |x: f64, k: i64| f64::from_bits((x.to_bits() as i64 + k) as u64));
    for x in [1.25 * tiny, 1.5 * tiny, 1.75 * tiny, 1.99 * tiny] {
        assert!(window(Kind::Sum, &[x], &[], x).is_ok());
        assert!(window(Kind::Sum, &[x], &[], next(x, 1)).is_err());
        assert!(window(Kind::Sum, &[-x], &[], -next(x, 1)).is_err());
        assert!(window(Kind::Sum, &[x], &[], next(x, -1)).is_err());
    }
    assert!(window(Kind::Sum, &[next(tiny, -1)], &[], next(tiny, -2)).is_ok());
    assert!(window(Kind::Sum, &[next(tiny, -5)], &[], next(tiny, -7)).is_err());
    // just beyond a tie, far below the last bit; and at it
    let (tie, up) = ([2f64.powi(900), 2f64.powi(847)], next(2f64.powi(900), 1));
    assert!(window(Kind::Sum, &[tie[0], tie[1], 1e-9], &[], up) == Ok(0.0) && window(Kind::Sum, &[tie[0], tie[1], -1e-9], &[], tie[0]) == Ok(0.0));
    assert!(window(Kind::Sum, &tie, &[], tie[0]) == Ok(0.0) && window(Kind::Sum, &tie, &[], up) != Ok(0.0));
    // infinities that aren't the exact value's
    let (a, i) = (2.4153359518857865e170, f64::INFINITY);
    let (x, y) = ([-a, a, a, -a, 5.4e-15 * a], [a, a, -a, -a, 2.4e-19 * a]);
    assert!(window(Kind::Cov(0), &x, &y, 1.2097066716114778e307).is_ok() && window(Kind::Cov(0), &x, &y, i).is_err() && window(Kind::Cov(0), &x, &y, -i).is_err());
    assert!(window(Kind::Cov(0), &x[..4], &y[..4], i).is_err() && window(Kind::WSum, &[1e200, -1e200], &[1e200, 1e200], -i).is_err());
    // weights that cancel
    let (x, w) = ([1.0, 2.0, 3.0, 4.0, 5.0, 6.0], [1.0, 1e-20, 1e-40, -1.0, -1e-20, -1e-40]);
    assert!(window(Kind::WMean, &x, &w, 3e40).is_err() && window(Kind::WMean, &x, &w, f64::NAN).is_ok());
    assert!(window(Kind::WMean, &[1.0, 5.0], &[3.0, -1.0], f64::NAN).is_err());
    assert!(window(Kind::WMean, &[1.0, 5.0], &[3.0, -1.0], -1.0 - 1e-14).is_err());
    assert!(window(Kind::WMean, &[1.0, 5.0], &[3.0, -1.0], -1.0).is_ok());
    assert!(window(Kind::Sum, &[f64::MAX, f64::MAX], &[], f64::INFINITY).is_ok());
    assert!(window(Kind::Sum, &[f64::MAX, f64::MAX], &[], f64::MAX).is_err());
    assert!(window(Kind::Sum, &[f64::MAX, f64::MAX], &[], f64::NEG_INFINITY).is_err());
}

/// One negative weight, wherever it is, promises exact sums
#[test]
fn weights_of_the_whole_call() {
    let x = [1e100, 1.0, -1e100, f64::NAN];
    let w = [1.0, 1.0, 1.0, -1.0];
    let all = |w: &[f64], out: f64| roll_moments_check::weighted(Kind::WSum, &x, w, 3, 3, &[f64::NAN, f64::NAN, 0.0, out]);
    assert!(all(&[1.0; 4], 0.0).is_ok() && all(&[1.0; 4], 1.0).is_ok());
    let row = |out: f64| roll_moments_check::weighted(Kind::WSum, &x[..3], &w, 2, 3, &[f64::NAN, 2e100, out]);
    assert!(row(0.0).is_err() && row(1.0).is_ok());
    assert!(roll_moments_check::weighted(Kind::WSum, &x[..3], &[1.0, 1.0, 1.0, -0.0], 2, 3, &[f64::NAN, 1e100, 0.0]).is_ok());
    assert!(row(f64::NAN).is_err() && roll_moments_check::weighted(Kind::WSum, &x, &w, 2, 3, &[]).is_err());
}
