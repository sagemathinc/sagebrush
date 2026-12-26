//! Every public function and every output against fixed numbers, each with the options that change it. Those in numbers.rs are independent results in 60 digits or
//! fractions (tools/fixed.py); published ones, and those that follow by hand, are named where they stand.
mod numbers;
use calibration::*;
use numbers::*;

fn no() -> impl FnMut() -> bool {
    || false
}

/// Relative to |b|.
fn near(a: &[f64], b: &[f64], e: f64) {
    assert_eq!(a.len(), b.len());
    for (i, (a, b)) in a.iter().zip(b).enumerate() {
        assert!((a - b).abs() <= e * b.abs(), "{i}: {a:?} {b:?}");
    }
}

const ULP: f64 = f64::EPSILON;

#[test]
fn fixed_sigmoid() {
    let far = |v: &[f64]| v.iter().map(|v| 1e6 + v / 1024.0).collect::<Vec<_>>();
    let tiny = |v: &[f64]| v.iter().map(|v| v * 2f64.powi(-900)).collect::<Vec<_>>();
    // Both bounds are 8 u times a mean size of the margins, so within a few powers of ten of u.
    for (f, w, at, want) in [
        (SCORES.to_vec(), None, AT.to_vec(), PLAIN),
        (SCORES.to_vec(), Some(&ROW_WEIGHTS[..]), AT.to_vec(), WEIGHTED),
        (far(&SCORES), None, far(&AT), FAR),
        (tiny(&SCORES), None, tiny(&AT), TINY),
    ] {
        let s = Sigmoid::fit(&f, &CLASSES, w, &mut no()).unwrap();
        near(&[s.a(), s.b()], &want[..2], 1e-14);
        near(&at.iter().map(|&f| s.log_odds_against(f)).collect::<Vec<_>>(), &want[2..6], 5e-14);
        near(&s.predict(&at, &mut no()).unwrap(), &want[6..10], 2e-14);
        near(&at.iter().map(|&f| s.probabilities(f)[1]).collect::<Vec<_>>(), &want[6..10], 2e-14);
        near(&at.iter().map(|&f| s.probabilities(f)[0]).collect::<Vec<_>>(), &want[10..], 2e-14);
        let e = s.error().unwrap();
        assert!((8.0 * ULP / 2.0..2e-13).contains(&e), "{e:e}");
    }
    // One class: the target 5/6 or 1/6 of Platt (Lin, Lin and Weng, section 2), so B = -+ln 5. With weights 0.5, 1, 0 and 2: 4.5/5.5, so -ln 4.5.
    let f = [1.0, 2.0, 3.0, 4.0];
    let one = |yes: bool, w: Option<&[f64]>| Sigmoid::fit(&f, &[yes; 4], w, &mut no()).unwrap();
    for (s, b) in [(one(true, None), -5f64.ln()), (one(false, None), 5f64.ln()), (one(true, Some(&[0.5, 1.0, 0.0, 2.0])), -4.5f64.ln())] {
        assert_eq!((s.a(), s.error()), (0.0, Some(2f64.powi(-48))));
        near(&[s.b(), s.log_odds_against(7.0)], &[b, b], 4.0 * ULP);
    }
    // One score with the weights 3 and 1: the mean target (3 * 4/5 + 1/3)/4 = 41/60.
    let s = Sigmoid::fit(&[2.0; 2], &[true, false], Some(&[3.0, 1.0]), &mut no()).unwrap();
    near(&s.probabilities(2.0), &[19.0 / 60.0, 41.0 / 60.0], 4.0 * ULP);
    // No bound: weights over 160 powers of ten.
    let s = Sigmoid::fit(&[0.08114872756566785, 0.09888756226323783, -0.3036938609214193, -0.36201453810441403], &[true, false, true, false], Some(&[0.19692454074702068, 1.9091117724277454e-89, 9.215622448028141e22, 2.283794992089108e-20]), &mut no());
    assert_eq!(s.unwrap().error(), None);
}

#[test]
fn fixed_isotonic() {
    let p = IsotonicParams::default();
    let bounds = IsotonicParams { low: Some(1.75), high: Some(8.0), ..p };
    let down = IsotonicParams { direction: Direction::Decreasing, ..p };
    let auto = IsotonicParams { direction: Direction::Auto, ..p };
    let w = Some(&W[..]);
    for (y, w, p, up, tx, ty, at) in [
        (&Y, None, p, true, &UP_X[..], &UP_Y[..], &UP_AT),
        (&Y, w, p, true, &UP_WEIGHTED_X, &UP_WEIGHTED_Y, &UP_WEIGHTED_AT),
        (&Y, w, auto, true, &UP_WEIGHTED_X, &UP_WEIGHTED_Y, &UP_WEIGHTED_AT),
        (&D, w, down, false, &DOWN_X, &DOWN_Y, &DOWN_AT),
        (&D, w, auto, false, &DOWN_X, &DOWN_Y, &DOWN_AT),
        (&Y, w, bounds, true, &BOUNDED_X, &BOUNDED_Y, &BOUNDED_AT),
    ] {
        let fit = |outside| Isotonic::fit(&X, y, w, &IsotonicParams { outside, ..p }, &mut no()).unwrap();
        let m = fit(Outside::Clip);
        assert_eq!((m.increasing(), m.thresholds().0), (up, tx));
        near(m.thresholds().1, ty, ULP);
        near(&m.predict(&POINTS, &mut no()).unwrap(), at, 4.0 * ULP);
        // The first and the last point are outside.
        let inside = |x: f64| (0.5..=7.0).contains(&x);
        let nan = fit(Outside::Nan).predict(&POINTS, &mut no()).unwrap();
        for (i, &x) in POINTS.iter().enumerate() {
            assert_eq!((m.value(x).is_some(), nan[i].is_nan()), (inside(x), !inside(x)));
            if inside(x) {
                near(&[m.value(x).unwrap(), nan[i]], &[at[i]; 2], 4.0 * ULP);
            }
        }
        let refuse = fit(Outside::Refuse);
        assert_eq!(refuse.predict(&POINTS[1..], &mut no()), Err(Error::Outside { row: 6 }));
        near(&refuse.predict(&POINTS[1..7], &mut no()).unwrap(), &at[1..7], 4.0 * ULP);
    }
}

#[test]
fn fixed_regression() {
    let fit = |y: &[f64], w: Option<&[f64]>, up| isotonic_regression(y, w, up, &mut no()).unwrap();
    near(&fit(&Y, None, true), &REGRESSION_UP, ULP);
    let mut w = W;
    w[9] = 0.5;
    near(&fit(&D, Some(&w), false), &REGRESSION_DOWN_WEIGHTED, ULP);
    // Published: the examples of scipy.optimize.isotonic_regression (SciPy 1.18.1) and sklearn.isotonic.isotonic_regression (scikit-learn 1.9.1), where these
    // means are printed rounded, 5.56666667 and 7.33.
    let y = [1.5, 1.0, 4.0, 6.0, 5.7, 5.0, 7.8, 9.0, 7.5, 9.5, 9.0];
    let a = 16.7 / 3.0;
    near(&fit(&y, None, true), &[1.25, 1.25, 4.0, a, a, a, 7.8, 8.25, 8.25, 9.25, 9.25], 2.0 * ULP);
    let b = 44.0 / 6.0;
    near(&fit(&[5.0, 3.0, 1.0, 2.0, 8.0, 10.0, 7.0, 9.0, 6.0, 4.0], None, true), &[2.75, 2.75, 2.75, 2.75, b, b, b, b, b, b], ULP);
}

/// Published: the example of sklearn.isotonic.check_increasing (scikit-learn 1.9.1). Then rank sums by hand.
#[test]
fn fixed_direction() {
    let up = |x: &[f64], y: &[f64]| increases(x, y, &mut no()).unwrap();
    let x = [1.0, 2.0, 3.0, 4.0, 5.0];
    assert!(up(&x, &[2.0, 4.0, 6.0, 8.0, 10.0]));
    assert!(!up(&x, &[10.0, 8.0, 6.0, 4.0, 2.0]));
    // Ranks, not values: with ranks 2, 3, 4, 5, 1 the sum of the products of the centred ranks is 0; with 3, 2, 4, 5, 1 it is -1.
    assert!(up(&x, &[20.0, 30.0, 40.0, 50.0, -1e9]));
    assert!(!up(&x, &[30.0, 20.0, 40.0, 50.0, 0.0]));
    // Ties have mean ranks: -1, -1, 1/2, 3/2 against 3/2, 1/2, -1, -1, centred, is -4. A constant has no correlation.
    assert!(!up(&[1.0, 1.0, 2.0, 3.0], &[2.0, 1.0, 0.0, 0.0]));
    assert!(up(&[1.0, 1.0, 2.0, 3.0], &[5.0, 5.0, 5.0, 5.0]));
}

#[test]
fn fixed_temperature() {
    // By hand: the printed digits of e^-10 and e^10.
    near(&[default_range().0, default_range().1], &[4.5399929762484854e-5, 22026.465794806718], ULP);
    let w = Some(&Z_WEIGHTS[..]);
    for (z, k, y, w, kind, want) in [
        (&Z[..], 3, Z_LABELS, None, Kind::Logits, &LOGITS[..]),
        (&Z, 3, Z_LABELS, w, Kind::Logits, &LOGITS_WEIGHTED),
        (&S, 1, TWO_LABELS, w, Kind::Scores, &SINGLE),
        (&Q, 3, Z_LABELS, w, Kind::Probabilities, &SHARES),
        (&R, 1, TWO_LABELS, w, Kind::Probabilities, &SHARES_SINGLE),
    ] {
        let fit = |range| Temperature::fit(z, k, &y, w, kind, range, &mut no()).unwrap();
        let t = fit(default_range());
        let beta = want[0];
        assert_eq!(t.minimum, Minimum::Inside);
        near(&[t.beta], &[beta], 1e-14);
        // `beta` is rounded: it can be half a unit outside.
        assert!(t.bracket.0 <= beta * (1.0 + ULP) && beta * (1.0 - ULP) <= t.bracket.1 && t.bracket.1 - t.bracket.0 < 1e-12 * beta, "{t:?} {beta}");
        near(&t.predict(z, k, kind, &mut no()).unwrap(), &want[1..], 1e-13);
        // The range ends before the minimum, or begins after it: that end.
        for (range, minimum, end) in [((beta / 4.0, beta / 2.0), Minimum::Upper, beta / 2.0), ((beta * 2.0, beta * 4.0), Minimum::Lower, beta * 2.0)] {
            assert_eq!(fit(range), Temperature { beta: end, minimum, bracket: (end, end) });
        }
    }
    let flat = Temperature::fit(&[2.0, 2.0], 2, &[1], None, Kind::Logits, (3.0, 5.0), &mut no()).unwrap();
    assert_eq!(flat, Temperature { beta: 3.0, minimum: Minimum::Flat, bracket: (3.0, 5.0) });
    // By hand: 2^1 and 2^3 with the factor ln 2 / 2.
    let t = Temperature { beta: std::f64::consts::LN_2 / 2.0, ..flat };
    near(&t.predict(&[2.0, 6.0], 2, Kind::Logits, &mut no()).unwrap(), &[0.2, 0.8], 4.0 * ULP);
    near(&t.predict(&[2.0], 1, Kind::Scores, &mut no()).unwrap(), &[0.2, 0.8], 4.0 * ULP);
}

#[test]
fn fixed_classes() {
    let w = Some(&Z_WEIGHTS[..]);
    for (z, k, y, method, want) in [
        (&Z[..], 3, Z_LABELS, Method::Sigmoid, &REST_SIGMOID[..]),
        (&Z, 3, Z_LABELS, Method::Isotonic, &REST_ISOTONIC),
        (&S, 1, TWO_LABELS, Method::Sigmoid, &REST_SINGLE_SIGMOID),
        (&S, 1, TWO_LABELS, Method::Isotonic, &REST_SINGLE_ISOTONIC),
    ] {
        let m = OneVsRest::fit(z, k, &y, w, method, &mut no()).unwrap();
        near(&m.predict(z, &mut no()).unwrap(), want, if method == Method::Sigmoid { 5e-14 } else { 4.0 * ULP });
        // The fits of the columns.
        for j in 0..k {
            let column: Vec<f64> = z.iter().skip(j).step_by(k).copied().collect();
            let yes = y.map(|y| y == if k == 1 { 1 } else { j });
            let s = Sigmoid::fit(&column, &yes, w, &mut no()).unwrap();
            let p = IsotonicParams { outside: Outside::Clip, ..Default::default() };
            let i = Isotonic::fit(&column, &yes.map(|y| y as u8 as f64), w, &p, &mut no()).unwrap();
            let right = if method == Method::Sigmoid { (Some(&s), None) } else { (None, Some(&i)) };
            assert_eq!((m.sigmoid(j), m.isotonic(j)), right);
        }
        assert_eq!((m.sigmoid(k), m.isotonic(k)), (None, None));
    }
    // All columns 0: uniform. Beyond the ends: the value there.
    let m = OneVsRest::fit(&[1.0, 0.0, 0.0, 1.0], 2, &[0, 1], None, Method::Isotonic, &mut no()).unwrap();
    assert_eq!(m.predict(&[-3.0, -3.0, 9.0, -3.0, 0.5, 9.0], &mut no()).unwrap(), [0.5, 0.5, 1.0, 0.0, 1.0 / 3.0, 2.0 / 3.0]);
}

#[test]
fn fixed_curves() {
    let same = |p: &[f64], y: &[bool], bins, convention, want: &[f64]| {
        let c = calibration_curve(p, y, bins, convention, &mut no()).unwrap();
        let mut got: Vec<f64> = c.bins.iter().flat_map(|b| [b.index as f64, b.count as f64, b.positives as f64, b.mean_score, b.share]).collect();
        got.extend([c.expected_error, c.maximum_error]);
        near(&got, want, 2.0 * ULP);
    };
    use Convention::*;
    let all = |bins, convention, want: &[f64]| same(&P, &P_CLASSES, bins, convention, want);
    all(Bins::Uniform(10), Exact, &UNIFORM);
    all(Bins::Uniform(10), ScikitLearn, &UNIFORM_SCIKIT);
    all(Bins::Uniform(3), Exact, &UNIFORM_THREE);
    all(Bins::Uniform(3), ScikitLearn, &UNIFORM_THREE);
    all(Bins::Quantile(5), Exact, &QUANTILE);
    all(Bins::Quantile(5), ScikitLearn, &QUANTILE);
    // Published: the example of sklearn.calibration.calibration_curve (scikit-learn 1.9.1), shares 0, 0.5, 1 and mean scores 0.2, 0.525, 0.85.
    let p = [0.1, 0.2, 0.3, 0.4, 0.65, 0.7, 0.8, 0.9, 1.0];
    let y = [false, false, false, false, true, true, true, true, true];
    let c = calibration_curve(&p, &y, Bins::Uniform(3), ScikitLearn, &mut no()).unwrap();
    near(&c.bins.iter().flat_map(|b| [b.share, b.mean_score]).collect::<Vec<_>>(), &[0.0, 0.2, 0.5, 0.525, 1.0, 0.85], 2.0 * ULP);
}

#[test]
fn fixed_constants() {
    assert_eq!(WEIGHTS, (1e-100, 1e100));
    assert_eq!(Error::BadLabel { row: 3 }.to_string(), "BadLabel { row: 3 }");
    let e: &dyn std::error::Error = &Error::Cancelled;
    assert_eq!(e.to_string(), "Cancelled");
}
