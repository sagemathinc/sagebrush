//! What the check must accept and what it must refuse.
use quad_check::*;
use sagebrush_ball::Ball;

fn i(x: i64) -> Ball {
    Ball::from_i64(x)
}
fn zeta2() -> Ball {
    sagebrush_ball::pi(PREC).sqr(PREC).div_i64(6, PREC)
}
fn squares(n: i64) -> Vec<Ball> {
    (1..=n).map(|k| i(k * k).recip(PREC).unwrap()).collect()
}
/// the integral of (x + 1)^-2 from j/2 on
fn rest(j: u64) -> Option<Ball> {
    i(j as i64 + 2).mul_2exp(-1).recip(PREC)
}

#[test]
fn enclosures() {
    let s = sum(&squares(2000), &rest).unwrap();
    assert!(s.contains(&zeta2()) && s.rad_f64_approx() < 1e-10);
    let f: Vec<Ball> = (1..=2000).map(|k| i(k).recip(PREC).unwrap()).collect();
    let s = alternating_sum(&f).unwrap();
    assert!(s.contains(&sagebrush_ball::ln2(PREC)) && s.rad_f64_approx() < 1e-6);
    let s = alternating_sum(&f[..1999]).unwrap();
    assert!(s.contains(&sagebrush_ball::ln2(PREC)));
    let s = convex_integral(&|x| x.exp(PREC), 0.0, 1.0, 500).unwrap();
    assert!(s.contains(&i(1).exp(PREC).unwrap().sub(&i(1), PREC)) && s.rad_f64_approx() < 1e-6);
}

#[test]
fn wrong_hypotheses() {
    // terms that rise, that are not convex, a wrong integral, a concave function
    let up: Vec<Ball> = (1..50).map(i).collect();
    assert!(sum(&up, &rest).is_err() && alternating_sum(&up).is_err());
    let mut bent = squares(50);
    bent[20] = bent[19].clone();
    assert!(sum(&bent, &rest).is_err() && alternating_sum(&bent).is_err());
    assert!(sum(&squares(50), &|j| rest(j).map(|r| r.mul_i64(2, PREC))).is_ok_and(|s| !s.contains(&zeta2())));
    assert!(sum(&squares(50), &|_| rest(98)).is_err());
    assert!(convex_integral(&|x| x.sqrt(PREC), 0.0, 1.0, 100).is_err());
}

#[test]
fn claims() {
    let z = zeta2();
    let good = Claim { value: 1.6449340668482264, error: 4e-16, converged: Some((0.0, 1e-12)) };
    assert_eq!(against(&good, &z, 10.0, 1e-50), Ok(()));
    let loose = Claim { value: 1.64493, error: 5e-6, converged: None };
    assert_eq!(against(&loose, &z, 1.0, 1e-50), Ok(()));
    let bad = [
        Claim { value: 1.6449340668482364, ..good },
        Claim { value: -1.6449340668482264, ..good },
        Claim { value: f64::NAN, ..good },
        Claim { value: f64::INFINITY, ..good },
        Claim { error: f64::NAN, ..good },
        Claim { error: f64::INFINITY, ..good },
        Claim { error: -1e-3, value: 1.6449, converged: None },
        Claim { error: 1e-3, ..good },
        Claim { value: 1.6449, error: 1e-7, converged: None },
        Claim { value: 0.0, error: 0.0, converged: Some((0.0, 1e-12)) },
    ];
    for (k, c) in bad.iter().enumerate() {
        assert!(against(c, &z, 10.0, 1e-50).is_err(), "number {k} of the broken claims was accepted");
    }
    assert!(against(&good, &Ball::indeterminate(), 10.0, 1e-50).is_err());
}

/// Wrong results that src/ has given, as claims: they must be refused, and the right ones accepted.
#[test]
fn wrong_results_of_the_first_version() {
    let q = |a: i64, b: i64| i(a).div_i64(b, PREC);
    let claim = |value: f64, error: f64, rtol: f64| Claim { value, error, converged: Some((0.0, rtol)) };
    let rtol = 2f64.powi(-39);
    // sum of 2^(x - 2^52) from -2^52 (or below) to 2^52 (or above) without the last term; with signs; from 2^53 - 1 on with a term twice
    for (value, error, truth) in [(1.0, 2.2e-16, i(2)), (0.5, 1.2e-16, i(2)), (1.2333333333333334, 2.8e-16, i(2)), (2.2333333333333334, 5e-16, i(2)), (-1.0 / 3.0, 2.2e-16, q(2, 3)), (-1.0 / 6.0, 1.2e-16, q(-2, 3)), (0.1, 2.8e-16, q(-2, 3))] {
        assert!(against(&claim(value, error, rtol), &truth, 10.0, 1e-50).is_err(), "{value}");
        assert_eq!(against(&claim(truth.to_f64_approx(), error, rtol), &truth, 10.0, 1e-50), Ok(()));
    }
    // sum over |k| <= 68 of (-1)^k (1 + |k|)^-1/2, and of (-1)^k/(1 + |k|)
    let both = |g: &dyn Fn(i64) -> Ball| (1..=68).fold(i(1), |s, k| { let t = g(k + 1).mul_2exp(1); if k % 2 == 0 { s.add(&t, PREC) } else { s.sub(&t, PREC) } });
    let root = both(&|k| i(k).sqrt(PREC).unwrap().recip(PREC).unwrap());
    let one = both(&|k| i(k).recip(PREC).unwrap());
    assert!(against(&claim(0.21003072993102123, 0.0004668862380787968, 1e-2), &root, 10.0, 1e-50).is_err());
    assert!(against(&claim(0.3863222629056048, 5.580365709074489e-5, 1e-2), &one, 10.0, 1e-50).is_err());
    assert_eq!(against(&claim(0.3297469879222371, 7e-15, 1e-2), &root, 10.0, 1e-50), Ok(()));
    assert_eq!(against(&Claim { value: 0.21003072993102123, error: 0.123, converged: None }, &root, 1.0, 1e-50), Ok(()));
}

/// Wrong results of the second and the third version, for sums over a + k step where the f64 next to these points are asked: the truth is over the exact points, by closed
/// forms in balls, a, step and scale being the f64 given.
#[test]
fn wrong_results_of_later_versions() {
    let x = |v: f64| Ball::from_f64_exact(v).unwrap();
    // the sum of (+-1)^k e^(-k step/s) for k = 0..n, or without an end
    let falls = |step: f64, s: f64, n: Option<i64>, signs: bool| {
        let h = x(step).neg().div(&x(s), PREC).unwrap();
        let sign = |k: i64| if signs && k % 2 == 1 { -1 } else { 1 };
        let q = |k: i64| h.mul_i64(k, PREC).exp(PREC).unwrap().mul_i64(sign(k), PREC);
        i(1).sub(&n.map_or(Ball::zero(), |n| q(n + 1)), PREC).div(&i(1).sub(&q(1), PREC), PREC).unwrap()
    };
    let t = 2f64.powi(-39);
    // 1 + 3/2 k, k = 0..1343131
    let rise = i(1343132).add(&i(1343131 * 1343132 / 2).mul_i64(3, PREC).mul_2exp(-1), PREC);
    assert_eq!(against(&Claim { value: 1353003012851.0, error: 0.0, converged: None }, &rise, 1.0, 1e-50), Ok(()));
    let wrong = [
        // the second: the points of the integral rounded twice
        (rise.clone(), 1353003347607.767, 719.7785771996965, 1e-8),
        (rise, 1353003347607.767, 719.7785771996965, 1e-9),
        // the third: the rounding of x in the terms added not in the estimate
        (falls(2.5, 2.5 * 65069.0 / 3.0, Some(65069), false), 20610.326642282074, 4.58e-12, t),
        (falls(1.0, 30.0, None, false), 30.515070265890664, 6.78e-15, 1e-9),
        (falls(1.0, 30.0, None, true), 0.01652854617838251, 7.53e-15, 1e-9),
        (falls(1.0, 1e3, None, true), 0.000499875020830709, 2.22e-13, 1e-9),
        (falls(2.0, 1e3, None, false), 500.2504790104381, 1.68e-13, 1e-9),
        // the sum over the rounded points, which was called the sum before
        (falls(1.7500000018626454, 16777216.0, None, true), 0.500000025976577, 3.43e-13, t),
    // the fourth: e^-x and, from 5000 on, e^(-(x - 5000)/10^4): what begins behind terms that died away not looked at
        (falls(1.0, 1.0, None, true).add(&falls(1.0, 1e4, None, true), PREC), 0.7310585786300049, 3.51e-16, t),
    ];
    for (truth, value, error, rtol) in wrong {
        let claim = Claim { value, error, converged: Some((0.0, rtol)) };
        assert!(against(&claim, &truth, 10.0, 1e-50).is_err(), "{value}");
        assert_eq!(against(&Claim { value: truth.to_f64_approx(), error: 0.0, ..claim }, &truth, 10.0, 1e-50), Ok(()));
    }
    // what the third gave for the reviewers' series is right, and so is what the fourth says where it can't be exact
    for (truth, value, error, rtol) in [
        (falls(1.7500000004656615, 4194304.0, None, true), 0.5000001043081281, 3.43e-13, Some((0.0, t))),
        (falls(1.7500000018626454, 16777216.0, None, true), 0.5000000260770323, 3.43e-13, Some((0.0, t))),
        (falls(1.7500000074505808, 67108864.0, None, true), 0.5000000065192564, 3.43e-13, Some((0.0, t))),
        (falls(1.0000000004656613, 1048576.0000000002, None, true), 0.5000002384185784, 3.43e-13, Some((0.0, t))),
        (falls(0.06250000046566129, 524288.0000000001, None, true), 0.5000000298023219, 3.43e-13, Some((0.0, t))),
        (falls(1.0, 30.0, None, true), 0.01652854617838251, 0.7303, None),
        (falls(1.0, 2e4, Some(200000), true), 0.03017519426155151, 0.7047, None),
        (falls(2.5, 2.5 * 65069.0 / 3.0, Some(65069), false), 20610.326642282074, 4.3601e-6, Some((0.0, 1e-9))),
    ] {
        assert_eq!(against(&Claim { value, error, converged: rtol }, &truth, 1.0, 1e-50), Ok(()), "{value}");
    }
    // `Converged` with an estimate above the tolerance: 57 times the least f64
    let least = f64::from_bits(1);
    let truth = x(least).mul_i64(57, PREC);
    assert!(against(&Claim { value: 57.0 * least, error: least, converged: Some((0.0, 1e-3)) }, &truth, 1.0, 1e-50).is_err());
    assert_eq!(against(&Claim { value: 57.0 * least, error: least, converged: Some((least, 1e-3)) }, &truth, 1.0, 1e-50), Ok(()));
}

#[test]
fn bad_arguments() {
    let f = squares(5);
    for n in 0..3 {
        assert!(sum(&f[..n], &rest).is_err() && alternating_sum(&f[..n]).is_err(), "{n}");
    }
    assert!(alternating_sum(&[i(-5), i(3)]).is_err());
    assert!(sum(&f[..3], &rest).is_ok() && alternating_sum(&f[..3]).is_ok() && sum(&f, &|_| None).is_err());
    for n in [0, -1, i64::MIN, i64::MAX, (1 << 24) + 1] {
        assert!(convex_integral(&|x| x.exp(PREC), 0.0, 1.0, n).is_err(), "{n}");
    }
    assert!(convex_integral(&|x| x.exp(PREC), 0.0, 1.0, 1).is_ok() && convex_integral(&|x| x.exp(PREC), 0.0, f64::INFINITY, 4).is_err());
    let z = zeta2();
    let good = Claim { value: 1.6449340668482264, error: 4e-16, converged: Some((0.0, 1e-12)) };
    // tolerances that are none, and slack that is none
    for t in [(f64::NAN, f64::NAN), (0.0, f64::NAN), (f64::NAN, 1e-12), (-1.0, 1e-12), (1e-9, -1.0), (0.0, f64::INFINITY), (f64::INFINITY, 1e-12), (f64::INFINITY, f64::INFINITY)] {
        assert!(against(&Claim { converged: Some(t), ..good }, &z, 10.0, 1e-50).is_err(), "{t:?}");
    }
    assert!(against(&good, &z, f64::NAN, 1e-50).is_err() && against(&good, &z, 10.0, f64::NAN).is_err());
    // a true value that could not tell 1.65 from pi^2/6
    let vague = sum(&squares(5), &rest).unwrap();
    assert!(against(&Claim { value: 1.6450, error: 1e-16, converged: None }, &vague, 10.0, 1e-50).is_err());
}
