//! Fits of random data, each one checked by check/, and the invariances of the definitions.
mod util;
use calibration::*;
use calibration_check as check;
use util::*;

fn weights(rng: &mut Rng, n: usize) -> Option<Vec<f64>> {
    let kind = rng.below(4);
    let mut w = rng.vec(n, |r| match kind {
        1 => r.below(4) as f64,
        2 => r.unit() + 0.01,
        _ => 10f64.powf(6.0 * r.unit() - 3.0),
    });
    w[0] = 1.0;
    (kind > 0).then_some(w)
}

fn close(a: f64, b: f64, e: f64) {
    assert!((a - b).abs() <= e * a.abs().max(b.abs()), "{a} {b}");
}

#[test]
fn sigmoid_fits() {
    let mut rng = Rng(1);
    for t in 0..2000 {
        let n = 1 + rng.below(if t % 10 == 0 { 2000 } else { 30 });
        let (steep, shift, coarse) = (10f64.powf(3.0 * rng.unit() - 2.0), rng.normal(), rng.below(3) == 0);
        let f = rng.vec(n, |r| if coarse { r.below(3) as f64 } else { r.normal() });
        let y: Vec<bool> = f.iter().map(|f| rng.unit() < 1.0 / (1.0 + (-steep * f - shift).exp())).collect();
        let w = weights(&mut rng, n);
        let s = sigmoid(&f, &y, w.as_deref());
        assert!(s.error().unwrap() < 1e-9, "{t}: {s:?}");
        let p = s.predict(&f, &mut no()).unwrap();
        for (p, f) in p.iter().zip(&f) {
            let [q, r] = s.probabilities(*f);
            assert_eq!(*p, r);
            close(q + r, 1.0, 1e-15);
            let direct = 1.0 / (1.0 + (s.a() * f + s.b()).exp());
            assert!((direct - r).abs() < 1e-12);
        }
    }
}

#[test]
fn sigmoid_invariances() {
    let mut rng = Rng(2);
    for _ in 0..200 {
        let n = 20 + rng.below(200);
        let f = rng.vec(n, |r| r.normal());
        let y: Vec<bool> = f.iter().map(|f| rng.normal() < 0.5 * f + 0.3).collect();
        let s = sigmoid(&f, &y, None);
        let e = |a: f64, b: f64| assert!((a - b).abs() < 1e-11 * (1.0 + a.abs()), "{a} {b}");
        let c = sigmoid(&f.iter().map(|f| f * 3.7).collect::<Vec<_>>(), &y, None);
        e(c.a() * 3.7, s.a());
        e(c.b(), s.b());
        let c = sigmoid(&f.iter().map(|f| f + 2.5).collect::<Vec<_>>(), &y, None);
        e(c.a(), s.a());
        e(c.b(), s.b() - 2.5 * s.a());
        let c = sigmoid(&f.iter().map(|f| -f).collect::<Vec<_>>(), &y.iter().map(|y| !y).collect::<Vec<_>>(), None);
        e(c.a(), s.a());
        e(c.b(), -s.b());
        // A weight 3 is three rows.
        let w: Vec<f64> = (0..n).map(|_| rng.below(4) as f64 + 1.0).collect();
        let many: Vec<usize> = (0..n).flat_map(|i| vec![i; w[i] as usize]).collect();
        let c = sigmoid(&f, &y, Some(&w));
        let d = sigmoid(&many.iter().map(|&i| f[i]).collect::<Vec<_>>(), &many.iter().map(|&i| y[i]).collect::<Vec<_>>(), None);
        e(c.a(), d.a());
        e(c.b(), d.b());
    }
}

#[test]
fn sigmoid_special_cases() {
    // One class: the mean target for every score, exactly the start of Platt's method.
    let s = sigmoid(&[1.0, 2.0, 5.0], &[true; 3], None);
    assert_eq!(s.a(), 0.0);
    close(s.b(), (1f64 / 4.0).ln(), 1e-15);
    let s = sigmoid(&[1.0, 2.0, 5.0], &[false; 3], None);
    close(s.b(), 4f64.ln(), 1e-15);
    // One score: targets 3/4, 3/4 and 1/3.
    let s = sigmoid(&[2.0; 3], &[true, true, false], None);
    assert_eq!(s.a(), 0.0);
    let mean: f64 = (0.75 + 0.75 + 1.0 / 3.0) / 3.0;
    close(s.b(), ((1.0 - mean) / mean).ln(), 1e-14);
    // The other class has weight 0, and so has the row with another score.
    let s = sigmoid(&[2.0, 2.0, 9.0], &[true, true, false], Some(&[1.0, 1.0, 0.0]));
    assert_eq!(s.a(), 0.0);
    close(s.b(), (1f64 / 3.0).ln(), 1e-15);
    // Both classes at one score, and another score of weight 0.
    let s = sigmoid(&[2.0, 2.0, 9.0], &[true, false, true], Some(&[1.0, 1.0, 0.0]));
    assert_eq!((s.a(), s.b()), (0.0, 0.0));
    // Two scores, one row each: the fit reproduces both targets, 2/3 and 1/3.
    let s = sigmoid(&[0.0, 1.0], &[false, true], None);
    close(s.b(), 2f64.ln(), 1e-14);
    close(s.a(), -2.0 * 2f64.ln(), 1e-14);
    // The same margins if the scores are neighbouring doubles, with no double between them, or a few places apart.
    for x in [1.0, 1.0 - f64::EPSILON / 2.0, 0.1, 1e300, -3e-300, 12345.678] {
        for apart in [1, 2, 3, 5, 1000] {
            let mut two = [x, f64::from_bits(x.to_bits() + apart)];
            two.sort_by(f64::total_cmp);
            let s = sigmoid(&two, &[false, true], None);
            assert!(s.error().is_some_and(|e| e < 1e-12), "{two:?}: {:?}", s.error());
            close(s.log_odds_against(two[0]), 2f64.ln(), 1e-14);
            close(s.log_odds_against(two[1]), -2f64.ln(), 1e-14);
        }
    }
}

#[test]
fn separated_classes() {
    // Platt's targets keep the minimum finite.
    let mut rng = Rng(3);
    for n in [2, 10, 1000, 20000] {
        for gap in [0.0, 1e-9, 1.0, 100.0] {
            let y: Vec<bool> = (0..n).map(|i| i % 2 == 0).collect();
            let f: Vec<f64> = y.iter().map(|&y| if y { gap + rng.unit() } else { -gap - rng.unit() }).collect();
            let s = sigmoid(&f, &y, None);
            assert!(s.error().unwrap() < 1e-10, "{n} {gap} {s:?}");
            assert!(s.a() < 0.0 && s.a().is_finite());
            // Two values: both targets are met.
            let g: Vec<f64> = y.iter().map(|&y| if y { 1.0 + gap } else { -1.0 }).collect();
            let s = sigmoid(&g, &y, None);
            let rest = 1.0 / ((n / 2) as f64 + 2.0);
            close(s.probabilities(-1.0)[1], rest, 1e-11);
            close(s.probabilities(1.0 + gap)[0], rest, 1e-11);
        }
    }
}

#[test]
fn sigmoid_extremes() {
    let mut rng = Rng(4);
    let n = 300;
    let f = rng.vec(n, |r| r.normal() / 8.0);
    let y: Vec<bool> = f.iter().map(|f| rng.normal() < 4.0 * f).collect();
    let s = sigmoid(&f, &y, None);
    // The rounding of the gradient is in the bound: without it, 8 u (1 + |offset|) would be left, 1e-15.
    assert!(s.error().unwrap() > 5e-15);
    for k in [-1000, -500, 500, 1020] {
        let c = 2f64.powi(k / 2) * 2f64.powi(k - k / 2);
        let g: Vec<f64> = f.iter().map(|f| f * c).collect();
        let t = sigmoid(&g, &y, None);
        for (a, b) in margins(&s, &f).iter().zip(margins(&t, &g)) {
            assert!((a - b).abs() < 1e-11);
        }
    }
    // Any finite score has a probability.
    for v in [f64::MAX, f64::MIN, 5e-324] {
        let p = s.probabilities(v)[1];
        assert!((0.0..=1.0).contains(&p));
    }
    assert_eq!(s.probabilities(f64::MAX), [0.0, 1.0]);
    // Subnormal scores, and scores with a difference larger than the largest double.
    sigmoid(&[0.0, 5e-324, 1e-323, 5e-323], &[false, true, false, true], None);
    let s = sigmoid(&[f64::MIN, f64::MAX, -1e308, 1e308], &[false, true, false, true], None);
    assert_eq!(s.a(), scaled_a(&s));
    // Scores that differ in their last digits only: the margins are right, though A f + B is not.
    let g: Vec<f64> = (0..40).map(|i| 1e6 + i as f64 * 1e-9).collect();
    let y: Vec<bool> = (0..40).map(|i| i * 7 % 40 > 20 - i / 3).collect();
    sigmoid(&g, &y, None);
    // Scores of all sizes, labels at random; and three rows of weight 1e100: right fits, and check/ must have accurate steps.
    for t in 0..4 {
        let g = rng.vec(20000, |r| (r.unit() - 0.5).signum() * 10f64.powf(600.0 * r.unit() - 300.0));
        let y: Vec<bool> = g.iter().map(|_| rng.unit() < 0.5).collect();
        let w = rng.vec(g.len(), |r| r.below(3) as f64);
        sigmoid(&g, &y, if t % 2 == 0 { None } else { Some(&w) });
    }
    sigmoid(&[-4634678786.660463, -3.075618029531834e-10, 0.03192329066712507], &[false, true, false], Some(&[1e100; 3]));
    // Weights at both ends of their range.
    for w in [1e-100, 1e100] {
        let s = sigmoid(&f, &f.iter().map(|&f| f > 0.0).collect::<Vec<_>>(), Some(&vec![w; n]));
        assert!(s.a() <= 0.0);
    }
    let mixed: Vec<f64> = (0..n).map(|i| if i % 2 == 0 { 1e-100 } else { 1e100 }).collect();
    let y: Vec<bool> = f.iter().map(|f| rng.normal() < 4.0 * f).collect();
    sigmoid(&f, &y, Some(&mixed));
}

fn scaled_a(s: &Sigmoid) -> f64 {
    (s.log_odds_against(f64::MAX) - s.log_odds_against(-f64::MAX)) / f64::MAX / 2.0 * 1.0
}

#[test]
fn no_bound_rather_than_a_wrong_one() {
    // Weights over 160 powers of ten, for which the two parameters cannot be told apart in doubles.
    let f = [0.08114872756566785, 0.09888756226323783, -0.3036938609214193, -0.36201453810441403];
    let w = [0.19692454074702068, 1.9091117724277454e-89, 9.215622448028141e22, 2.283794992089108e-20];
    let s = Sigmoid::fit(&f, &[true, false, true, false], Some(&w), &mut no()).unwrap();
    assert_eq!(s.error(), None);
    assert!(s.a().is_finite() && s.b().is_finite());
    // One far score next to 60 others has a bound.
    let mut some = 0;
    for far in [1e3, 1e8, 1e15, 1e30, 1e300] {
        for same in [false, true] {
            let mut rng = Rng(5);
            let mut f = rng.vec(60, |r| r.normal());
            let mut y: Vec<bool> = f.iter().map(|f| rng.normal() < 2.0 * f).collect();
            f.push(far);
            y.push(same);
            let s = Sigmoid::fit(&f, &y, None, &mut no()).unwrap();
            outputs(&s, &f);
            if let Some(e) = s.error() {
                check::check_sigmoid(&f, &y, None, &margins(&s, &f), e).unwrap();
                some += 1;
            }
        }
    }
    assert_eq!(some, 10);
}

/// Two heavy rows at 0 and 1 and a light one D away, which moves nothing: the margins are -+ln(1e100 + 1). Scaled by D the two are so close that squares
/// of the derivatives, and at last the second derivative itself, are lost in underflow. Then there may be no bound, but never a false one.
#[test]
fn heavy_rows_side_by_side() {
    let want = 100.0 * std::f64::consts::LN_10;
    let mut some = [0; 2];
    for k in 100..=600 {
        let far = 10f64.powf(k as f64 / 3.0);
        for light in [1e-100, 1e-60] {
            let s = Sigmoid::fit(&[0.0, 1.0, -far], &[true, false, true], Some(&[1e100, 1e100, light]), &mut no()).unwrap();
            if let Some(e) = s.error() {
                for (f, m) in [(0.0, -want), (1.0, want)] {
                    assert!((s.log_odds_against(f) - m).abs() <= (e + 1e-14) * want, "{far:e} {light:e}: {e:e} {}", s.log_odds_against(f));
                }
                some[(far > 1e130) as usize] += 1;
            }
        }
    }
    assert!(some[0] == 582 && some[1] < 60, "{some:?}");
}

/// Weights over up to 36 decades and separated classes: about one fit in a hundred has no bound.
#[test]
fn few_fits_without_a_bound() {
    let mut rng = Rng(11);
    let mut none = 0;
    for _ in 0..4000 {
        let n = 2 + rng.below(40);
        let f = rng.vec(n, |r| r.normal());
        let y: Vec<bool> = f.iter().map(|&f| f > 0.0).collect();
        let s = 36.0 * rng.unit();
        let w = rng.vec(n, |r| 10f64.powf(s * (r.unit() - 0.5)));
        none += Sigmoid::fit(&f, &y, Some(&w), &mut no()).unwrap().error().is_none() as usize;
    }
    println!("{none}");
    assert!(none < 80, "{none}");
    // With more decades and few rows some bounds come out large; they are not given.
    for _ in 0..4000 {
        let n = 2 + rng.below(5);
        let f = rng.vec(n, |r| r.normal());
        let y: Vec<bool> = (0..n).map(|_| rng.below(2) == 0).collect();
        let w = rng.vec(n, |r| 10f64.powf(60.0 * (r.unit() - 0.5)));
        assert!(Sigmoid::fit(&f, &y, Some(&w), &mut no()).unwrap().error().is_none_or(|e| e < 1e-5));
    }
}

#[test]
fn isotonic_fits() {
    let mut rng = Rng(6);
    for t in 0..3000 {
        let n = 1 + rng.below(if t % 10 == 0 { 1000 } else { 14 });
        let (cx, cy) = (rng.below(3), rng.below(3));
        let x = rng.vec(n, |r| if cx == 0 { r.normal() } else { r.below(8) as f64 - 3.0 });
        let y: Vec<f64> = x.iter().map(|x| [rng.normal(), rng.below(2) as f64, 0.5 * x + rng.normal()][cy]).collect();
        let w = weights(&mut rng, n);
        let direction = [Direction::Increasing, Direction::Decreasing, Direction::Auto][rng.below(3)];
        let (low, high) = [(None, None), (Some(-0.2), Some(0.6)), (None, Some(0.5)), (Some(0.1), None)][rng.below(4)];
        let p = IsotonicParams { direction, low, high, outside: Outside::Clip };
        let m = isotonic(&x, &y, w.as_deref(), &p);
        let (tx, ty) = m.thresholds();
        // Predictions: on the line, monotone, and constant outside.
        let mut at = rng.vec(50, |r| 4.0 * r.normal());
        at.sort_by(f64::total_cmp);
        let v = predictions(&m, Outside::Clip, &at);
        for outside in [Outside::Nan, Outside::Refuse] {
            let q = IsotonicParams { outside, ..p };
            let m = isotonic(&x, &y, w.as_deref(), &q);
            predictions(&m, outside, &at);
            predictions(&m, outside, tx);
            predictions(&m, outside, &at[at.partition_point(|a| *a < tx[0])..]);
        }
        assert!(v.windows(2).all(|v| if m.increasing() { v[0] <= v[1] } else { v[0] >= v[1] }));
        assert_eq!(m.predict(tx, &mut no()).unwrap(), ty);
        // The plain regression.
        let w = rng.vec(n, |r| r.unit() + 0.1);
        for up in [true, false] {
            check::check_regression(&y, None, up, &isotonic_regression(&y, None, up, &mut no()).unwrap()).unwrap();
            check::check_regression(&y, Some(&w), up, &isotonic_regression(&y, Some(&w), up, &mut no()).unwrap()).unwrap();
        }
    }
}

#[test]
fn isotonic_invariances() {
    let mut rng = Rng(7);
    for _ in 0..300 {
        let n = 1 + rng.below(60);
        let x = rng.vec(n, |r| r.below(20) as f64);
        let y = rng.vec(n, |r| r.normal());
        let w: Vec<f64> = (0..n).map(|_| rng.below(4) as f64 + 1.0).collect();
        let p = IsotonicParams::default();
        let m = isotonic(&x, &y, Some(&w), &p);
        // Another order of the rows gives the same bits.
        let mut order: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            order.swap(i, rng.below(i + 1));
        }
        let take = |v: &[f64]| order.iter().map(|&i| v[i]).collect::<Vec<_>>();
        assert_eq!(m, isotonic(&take(&x), &take(&y), Some(&take(&w)), &p));
        // Decreasing in x is increasing in -x.
        let minus: Vec<f64> = x.iter().map(|x| -x).collect();
        let d = isotonic(&minus, &y, Some(&w), &IsotonicParams { direction: Direction::Decreasing, ..p });
        let (tx, ty) = d.thresholds();
        assert_eq!(m.thresholds().0, tx.iter().rev().map(|x| 0.0 - x).collect::<Vec<_>>());
        assert_eq!(m.thresholds().1.len(), ty.len());
        for (a, b) in m.thresholds().1.iter().zip(ty.iter().rev()) {
            close(*a, *b, 1e-15);
        }
        // A weight 3 is three rows.
        let many: Vec<usize> = (0..n).flat_map(|i| vec![i; w[i] as usize]).collect();
        let e = isotonic(&many.iter().map(|&i| x[i]).collect::<Vec<_>>(), &many.iter().map(|&i| y[i]).collect::<Vec<_>>(), None, &p);
        for (a, b) in m.thresholds().1.iter().zip(e.thresholds().1) {
            close(*a, *b, 1e-15);
        }
    }
}

#[test]
fn isotonic_special_cases() {
    let p = IsotonicParams::default();
    // -0 and 0 are one point; no value is -0.
    let m = isotonic(&[0.0, -0.0, 1.0], &[1.0, 0.0, -0.0], None, &p);
    assert_eq!(m.thresholds().0.len(), 2);
    let m = isotonic(&[-0.0, 1.0], &[-0.0, 1.0], None, &p);
    assert!(m.thresholds().0[0].is_sign_positive() && m.thresholds().1[0].is_sign_positive());
    // Points closer than 1e-15 stay two points.
    assert_eq!(isotonic(&[0.0, 1e-16], &[0.0, 1.0], None, &p).thresholds().0.len(), 2);
    // One threshold: the same value everywhere, as in scikit-learn.
    for outside in [Outside::Nan, Outside::Clip, Outside::Refuse] {
        let m = isotonic(&[2.0, 2.0], &[1.0, 2.0], None, &IsotonicParams { outside, ..p });
        assert_eq!(m.predict(&[-5.0, 2.0, 9.0], &mut no()).unwrap(), [1.5; 3]);
    }
    let x = [1.0, 2.0, 3.0];
    let at = [0.5, 1.5, 4.0];
    let fit = |outside| isotonic(&x, &x, None, &IsotonicParams { outside, ..p });
    let v = fit(Outside::Nan).predict(&at, &mut no()).unwrap();
    assert!(v[0].is_nan() && v[1] == 1.5 && v[2].is_nan());
    assert_eq!(fit(Outside::Clip).predict(&at, &mut no()).unwrap(), [1.0, 1.5, 3.0]);
    assert_eq!(fit(Outside::Refuse).predict(&at, &mut no()), Err(Error::Outside { row: 0 }));
    assert_eq!(fit(Outside::Refuse).predict(&at[1..], &mut no()), Err(Error::Outside { row: 1 }));
    // Not finite: no value, also with one threshold.
    for v in [f64::NAN, f64::INFINITY] {
        assert_eq!(fit(Outside::Clip).value(v), None);
        assert_eq!(isotonic(&[2.0], &[1.0], None, &p).value(v), None);
    }
    // Sums in another order would differ: 1 + 1e-20 + 1e-40 has not enough room in double-double.
    let thresholds = |y: [f64; 5]| isotonic(&[5.0; 5], &y, None, &p).thresholds().1.to_vec();
    assert_eq!(thresholds([1.0, -1.0, 1e-20, -1e-20, 1e-40]), thresholds([1.0, 1e-20, 1e-40, -1.0, -1e-20]));
    // Next to a threshold the line is not above its value.
    let mut rng = Rng(14);
    for _ in 0..1000 {
        let (a, b) = (rng.unit() - 0.5, rng.unit() + 0.5);
        let v = isotonic(&[-1.0, 1.0], &[a, b], None, &p).value(1.0 - f64::EPSILON / 2.0).unwrap();
        assert!(v <= b, "{v} {b}");
    }
    // The largest error seen on a line, more than 2^-50 of the larger value.
    let (a, b, x) = ((-0.5048945317822718, -1.0088822610299821), (0.5010404122860415, 1.0058087343807474), 0.5002481588736114);
    let v = isotonic(&[a.0, b.0], &[a.1, b.1], None, &p).value(x).unwrap();
    calibration_check::check_line(x, v, a, b).unwrap();
    // The direction uses rows of weight 0 as well.
    let auto = IsotonicParams { direction: Direction::Auto, ..p };
    let m = isotonic(&[1.0, 2.0, 3.0, 4.0], &[2.0, 1.0, 5.0, 9.0], Some(&[1.0, 1.0, 0.0, 0.0]), &auto);
    assert!(m.increasing());
    // Rank correlation exactly 0.
    assert!(increases(&[1.0, 2.0, 3.0], &[1.0, 5.0, 1.0], &mut no()).unwrap());
    assert!(!increases(&[1.0, 2.0, 3.0], &[1.0, 5.0, 0.0], &mut no()).unwrap());
    // Ties at -0 and 0.
    assert!(increases(&[-0.0, 0.0, 0.0, -0.0], &[4.0, 3.0, 2.0, 1.0], &mut no()).unwrap());
}

#[test]
fn isotonic_extremes() {
    let mut rng = Rng(8);
    for t in 0..600 {
        let n = 2 + rng.below(40);
        let wild = |r: &mut Rng| (r.unit() - 0.5) * 2f64.powi(r.below(2040) as i32 - 1020) * 8.0;
        let near = |r: &mut Rng| (r.unit() - 0.5) * 2.0 * f64::MAX;
        let tiny = |r: &mut Rng| r.below(9) as f64 * 5e-324 - 2e-323;
        let of = |r: &mut Rng, k: usize| if k == 0 { r.vec(n, wild) } else if k == 1 { r.vec(n, near) } else { r.vec(n, tiny) };
        let (x, y) = (of(&mut rng, t % 3), of(&mut rng, t / 3 % 3));
        let w = rng.vec(n, |r| 10f64.powf(200.0 * r.unit() - 100.0).clamp(1e-100, 1e100));
        for w in [None, Some(&w[..])] {
            let m = isotonic(&x, &y, w, &IsotonicParams { direction: Direction::Auto, ..Default::default() });
            let (tx, ty) = m.thresholds();
            for i in 1..tx.len() {
                let at = tx[i - 1] / 2.0 + tx[i] / 2.0;
                let v = m.value(at).unwrap();
                check::check_line(at, v, (tx[i - 1], ty[i - 1]), (tx[i], ty[i])).unwrap();
            }
            for up in [true, false] {
                check::check_regression(&y, w, up, &isotonic_regression(&y, w, up, &mut no()).unwrap()).unwrap();
            }
        }
    }
}

#[test]
fn pooling_over_many_pieces() {
    // One block of 200000 points, and a long constant stretch.
    let n = 200_000;
    let y: Vec<f64> = (0..n).map(|i| -(i as f64) / 3.0).collect();
    let v = isotonic_regression(&y, None, true, &mut no()).unwrap();
    check::check_regression(&y, None, true, &v).unwrap();
    assert!(v.iter().all(|&a| a == v[0]));
    let mut rng = Rng(9);
    let x = rng.vec(n, |r| r.unit());
    let y: Vec<f64> = x.iter().map(|x| (rng.unit() < *x) as u8 as f64).collect();
    let m = isotonic(&x, &y, None, &IsotonicParams::default());
    assert!(m.thresholds().0.len() > 50);
}

#[test]
fn temperature_fits() {
    let mut rng = Rng(10);
    let mut seen = [0; 4];
    for t in 0..2000 {
        let n = 1 + rng.below(if t % 10 == 0 { 500 } else { 10 });
        let k = 1 + rng.below(5);
        let kind = if k == 1 { [Kind::Scores, Kind::Probabilities][rng.below(2)] } else { [Kind::Logits, Kind::Probabilities][rng.below(2)] };
        let size = 10f64.powf(5.0 * rng.unit() - 2.5);
        let coarse = rng.below(3) == 0;
        let mut z = rng.vec(n * k, |r| if coarse { r.below(2) as f64 } else { r.normal() } * size);
        if kind == Kind::Probabilities {
            z = if k == 1 { rng.vec(n, |r| if coarse { r.below(3) as f64 / 2.0 } else { r.unit() }) } else { calibration::Temperature { beta: 1.0, minimum: Minimum::Flat, bracket: (1.0, 1.0) }.predict(&z, k, Kind::Logits, &mut no()).unwrap() };
        }
        let (own, c) = logits(&z, k, kind);
        let skill = rng.unit();
        let y: Vec<usize> = own
            .chunks(c)
            .map(|r| if rng.unit() < skill { (0..c).max_by(|&a, &b| r[a].total_cmp(&r[b])).unwrap() } else { rng.below(c) })
            .collect();
        let w = weights(&mut rng, n);
        let fit = temperature(&z, k, &y, w.as_deref(), kind, default_range(), 1e-9);
        seen[fit.minimum as usize] += 1;
        let p = fit.predict(&z, k, kind, &mut no()).unwrap();
        for (p, z) in p.chunks(c).zip(own.chunks(c)) {
            assert!((p.iter().sum::<f64>() - 1.0).abs() < 1e-14);
            let top = z.iter().fold(f64::MIN, |a, &b| a.max(b));
            assert!((0..c).all(|j| z[j] < top || p.iter().all(|v| *v <= p[j])));
        }
    }
    assert!(seen.iter().all(|&s| s > 20), "{seen:?}");
}

/// Probabilities near 1/K, at distances from one unit in the last place to 0.1.
#[test]
fn temperature_of_nearly_equal_probabilities() {
    let mut rng = Rng(22);
    let (mut inside, mut wide) = (0, 0);
    for t in 0..3000 {
        let k = [1, 2, 3, 10][t % 4];
        let c = k.max(2);
        let n = 3 + rng.below(40);
        let spread = [0.0, 1e-14, 1e-12, 1e-9, 1e-6, 1e-4, 1e-3, 1e-2, 0.1][t / 4 % 9];
        let middle = 1.0 / c as f64;
        let p = rng.vec(n * k, |r| if spread == 0.0 { middle * (1.0 + f64::EPSILON * r.below(5) as f64) } else { middle + spread * (r.unit() - 0.5) });
        let y: Vec<usize> = (0..n).map(|_| rng.below(c)).collect();
        let w = weights(&mut rng, n);
        for range in [default_range(), (1e-100, 1e100)] {
            // A minimum so near 0 that the sign of the derivative is lost there has a wide bracket.
            let t = temperature(&p, k, &y, w.as_deref(), Kind::Probabilities, range, f64::INFINITY);
            inside += (t.minimum == Minimum::Inside) as usize;
            wide += (t.minimum == Minimum::Inside && t.bracket.1 - t.bracket.0 > 1e-9 * t.beta) as usize;
        }
    }
    println!("{inside} {wide}");
    assert!(inside > 1000 && wide * 50 < inside, "{inside} {wide}");
}

/// Small sets with logits over up to ten decades: no wide bracket, and few passes.
#[test]
fn small_sets_have_narrow_brackets() {
    let mut rng = Rng(77);
    for _ in 0..200_000 {
        let (n, k) = (2 + rng.below(5), 2 + rng.below(3));
        let s = 10.0 * rng.unit();
        let z = rng.vec(n * k, |r| if r.below(3) == 0 { 0.0 } else { r.normal() * 10f64.powf(s * (r.unit() - 0.5)) });
        let y: Vec<usize> = (0..n).map(|_| rng.below(k)).collect();
        let t = Temperature::fit(&z, k, &y, None, Kind::Logits, (1e-100, 1e100), &mut no()).unwrap();
        assert!(t.minimum != Minimum::Inside || t.bracket.1 - t.bracket.0 <= 1e-6 * t.beta, "{z:?} {y:?} {t:?}");
    }
}

#[test]
fn temperature_special_cases() {
    let range = default_range();
    // Three of four right with the gap 1: softmax gives 3/4 at beta = ln 3.
    let z = [0.0, 1.0].repeat(4);
    let t = temperature(&z, 2, &[1, 1, 1, 0], None, Kind::Logits, range, 1e-13);
    close(t.beta, 3f64.ln(), 1e-15);
    // The same as single scores: the gap is 2 z.
    let t = temperature(&[0.5; 4], 1, &[1, 1, 1, 0], None, Kind::Scores, range, 1e-13);
    close(t.beta, 3f64.ln(), 1e-15);
    // A row of weight 0 with a wrong label does not count; ties for the largest logit are right.
    let t = temperature(&[3.0, 1.0, 1.0, 2.0, 2.0, 0.0], 3, &[0, 0], Some(&[1.0, 0.0]), Kind::Logits, range, 0.0);
    assert_eq!((t.minimum, t.beta), (Minimum::Upper, range.1));
    let t = temperature(&[2.0, 2.0, 0.0], 3, &[1], None, Kind::Logits, range, 0.0);
    assert_eq!(t.minimum, Minimum::Upper);
    // Right by a hair.
    let t = temperature(&[1.0, 1.0 - 1e-16, 5.0, 5.0], 2, &[0, 1], None, Kind::Logits, range, 0.0);
    assert_eq!(t.minimum, Minimum::Upper);
    let t = temperature(&[1.0, 2.0], 2, &[0], None, Kind::Logits, range, 0.0);
    assert_eq!((t.minimum, t.beta), (Minimum::Lower, range.0));
    let t = temperature(&[7.0, 7.0, 0.0, 0.0], 2, &[0, 1], None, Kind::Logits, range, 0.0);
    assert_eq!((t.minimum, t.beta), (Minimum::Flat, 1.0));
    let t = temperature(&[7.0, 7.0], 2, &[0], None, Kind::Logits, (2.0, 3.0), 0.0);
    assert_eq!(t.beta, 2.0);
    // A minimum outside a range of the caller is the nearer end, and a range of one point is that.
    let ok = [1usize, 1, 1, 0];
    assert_eq!(temperature(&z, 2, &ok, None, Kind::Logits, (0.1, 1.0), 0.0).minimum, Minimum::Upper);
    assert_eq!(temperature(&z, 2, &ok, None, Kind::Logits, (1.2, 5.0), 0.0).minimum, Minimum::Lower);
    assert_eq!(temperature(&z, 2, &ok, None, Kind::Logits, (1.0, 1.0), 0.0).beta, 1.0);
    // Uniform probabilities after a small factor.
    let t = Temperature { beta: 1e-100, minimum: Minimum::Lower, bracket: (1e-100, 1e-100) };
    assert_eq!(t.predict(&[1.0, 2.0], 2, Kind::Logits, &mut no()).unwrap(), [0.5, 0.5]);
}

#[test]
fn temperature_extremes() {
    let z = [0.0, 1.0].repeat(4);
    let ok = [1usize, 1, 1, 0];
    for c in [1e-90, 1e-3, 1e90] {
        let t = temperature(&z.iter().map(|z| z * c).collect::<Vec<_>>(), 2, &ok, None, Kind::Logits, (1e-100, 1e100), 1e-13);
        close(t.beta, 3f64.ln() / c, 1e-15);
    }
    for (c, place) in [(1e-200, Minimum::Upper), (1e200, Minimum::Lower)] {
        for w in [1e-100, 1e100] {
            let t = temperature(&z.iter().map(|z| z * c).collect::<Vec<_>>(), 2, &ok, Some(&[w; 4]), Kind::Logits, (1e-100, 1e100), 0.0);
            assert_eq!(t.minimum, place);
        }
    }
    // The derivative at the upper end is -6e-200, below what can be lost to underflow.
    temperature(&[-1.036721157879852e-52, -3.016979079301662e-229, -1.473369702664014e-151, 5.451451326499741e-222], 4, &[1], Some(&[1e-100]), Kind::Logits, (1e-100, 1e100), 1e50);
    // Gaps of very different sizes: the minimum is between them, and the bracket is right.
    let mut z = vec![0.0; 40];
    let y: Vec<usize> = (0..20).map(|i| (i % 5 > 0) as usize).collect();
    let mut rng = Rng(11);
    for i in 0..20 {
        z[2 * i + 1] = 10f64.powf(20.0 * rng.unit() - 10.0);
    }
    let t = temperature(&z, 2, &y, None, Kind::Logits, (1e-100, 1e100), 1e-9);
    assert_eq!(t.minimum, Minimum::Inside);
}

#[test]
fn one_against_the_rest() {
    let mut rng = Rng(12);
    for _ in 0..200 {
        let (n, k) = (30 + rng.below(100), 1 + rng.below(5));
        let y: Vec<usize> = (0..n).map(|_| rng.below(k.max(2))).collect();
        let mut x = rng.vec(n * k, |r| r.normal());
        for i in 0..n {
            if k == 1 { x[i] += y[i] as f64 } else { x[i * k + y[i]] += 1.0 }
        }
        let w = weights(&mut rng, n);
        for method in [Method::Sigmoid, Method::Isotonic] {
            let m = OneVsRest::fit(&x, k, &y, w.as_deref(), method, &mut no()).unwrap();
            let p = m.predict(&x, &mut no()).unwrap();
            let mut raw = vec![0.0; n * k.max(2)];
            for j in 0..k {
                let class = if k == 1 { 1 } else { j };
                let column: Vec<f64> = (0..n).map(|i| x[i * k + j]).collect();
                let yes: Vec<bool> = y.iter().map(|&y| y == class).collect();
                let v = if method == Method::Sigmoid {
                    let s = sigmoid(&column, &yes, w.as_deref());
                    assert_eq!(m.sigmoid(j), Some(&s));
                    s.predict(&column, &mut no()).unwrap()
                } else {
                    let y: Vec<f64> = yes.iter().map(|&y| y as u8 as f64).collect();
                    let s = isotonic(&column, &y, w.as_deref(), &IsotonicParams { outside: Outside::Clip, ..Default::default() });
                    assert_eq!(m.isotonic(j), Some(&s));
                    s.predict(&column, &mut no()).unwrap()
                };
                for i in 0..n {
                    raw[i * k.max(2) + class] = v[i];
                }
            }
            if k == 1 {
                p.chunks(2).zip(raw.chunks(2)).for_each(|(p, raw)| check::check_pair(raw[1], p).unwrap());
            } else {
                check::check_shares(&raw, k, &p).unwrap();
            }
        }
    }
    // All columns say 0 at the left end: uniform.
    let x = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
    let m = OneVsRest::fit(&x, 3, &[0, 0, 1, 2], None, Method::Isotonic, &mut no()).unwrap();
    let m = m.predict(&[-1.0, -1.0, -1.0], &mut no()).unwrap();
    assert!((m.iter().sum::<f64>() - 1.0).abs() < 1e-15);
    let y = [0usize, 1, 2, 0, 1, 2];
    let x: Vec<f64> = y.iter().flat_map(|&c| (0..3).map(move |j| (j == c) as u8 as f64)).collect();
    let m = OneVsRest::fit(&x, 3, &y, None, Method::Isotonic, &mut no()).unwrap();
    assert_eq!(m.predict(&[0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 0.0], &mut no()).unwrap(), [1.0 / 3.0, 1.0 / 3.0, 1.0 / 3.0, 1.0, 0.0, 0.0, 0.5, 0.5, 0.0]);
    // A class without rows.
    let m = OneVsRest::fit(&[0.0, 1.0, 5.0, 1.0, 0.0, 7.0], 3, &[0, 1], None, Method::Sigmoid, &mut no()).unwrap();
    assert_eq!(m.sigmoid(2).unwrap().a(), 0.0);
    assert!(m.isotonic(0).is_none() && m.sigmoid(3).is_none());
    assert!(m.predict(&[], &mut no()).unwrap().is_empty());
}

#[test]
fn curves() {
    let mut rng = Rng(13);
    for t in 0..1500 {
        let n = 1 + rng.below(if t % 10 == 0 { 400 } else { 12 });
        let m = 1 + rng.below(12);
        let kind = rng.below(4);
        let p: Vec<f64> = (0..n)
            .map(|_| match kind {
                0 => rng.unit(),
                // On the edges, as doubles.
                1 => rng.below(m + 1) as f64 / m as f64,
                2 => rng.below(5) as f64 * 0.25,
                _ => rng.unit().powi(200),
            })
            .collect();
        let y: Vec<bool> = p.iter().map(|&p| rng.unit() < p).collect();
        curve(&p, &y, Bins::Uniform(m));
        curve(&p, &y, Bins::Quantile(m));
    }
}

#[test]
fn curve_special_cases() {
    let p = [0.0, 0.1, 0.2, 0.3, 0.6, 0.7, 1.0];
    let y = [false; 7];
    let c = curve(&p, &y, Bins::Uniform(10));
    // The double next to 1/10 is more than 1/10, and that next to 1/5 more than 1/5.
    assert_eq!(c.bins.iter().map(|b| b.index).collect::<Vec<_>>(), [0, 1, 2, 5, 6, 9]);
    let c = calibration_curve(&p, &y, Bins::Uniform(10), Convention::ScikitLearn, &mut no()).unwrap();
    assert_eq!(c.bins.iter().map(|b| b.index).collect::<Vec<_>>(), [0, 1, 2, 5, 6, 9]);
    // Halves are exact: a score on an edge belongs to the lower bin.
    let c = curve(&[0.5, 0.5, 1.0], &[true, false, true], Bins::Uniform(2));
    assert_eq!((c.bins[0].count, c.bins[0].share, c.bins[1].mean_score), (2, 0.5, 1.0));
    assert_eq!((c.expected_error, c.maximum_error), (0.0, 0.0));
    let c = curve(&[0.25, 0.75, 1.0, 1.0], &[true, false, true, false], Bins::Uniform(2));
    assert_eq!(c.expected_error, (0.75 + 1.75) / 4.0);
    assert_eq!(c.maximum_error, 0.75);
    curve(&[5e-324, 1e-300, 1.0 - 1e-16], &[true, false, true], Bins::Uniform(7));
    // More bins than rows, equal scores.
    assert_eq!(curve(&[0.4; 5], &[true; 5], Bins::Quantile(9)).bins.len(), 1);
    assert_eq!(curve(&[0.4], &[true], Bins::Uniform(1 << 20)).bins.len(), 1);
}

/// A sigmoid from its parts and an isotonic fit from its thresholds give the same numbers to the last bit; parts and thresholds that no fit gives are refused.
#[test]
fn functions_from_what_was_kept() {
    let mut rng = Rng(77);
    for t in 0..300 {
        let n = 1 + rng.below(60);
        // Far from 0 the rounded A and B would not do.
        let far = [0.0, 1e6, 1e15][t % 3];
        let x = rng.vec(n, |r| far + r.normal());
        let y = rng.vec(n, |r| r.normal());
        let yes: Vec<bool> = y.iter().map(|&y| y > 0.0).collect();
        let s = Sigmoid::fit(&x, &yes, None, &mut no()).unwrap();
        let again = Sigmoid::from_parts(s.parts()).unwrap();
        assert_eq!(s.predict(&x, &mut no()).unwrap(), again.predict(&x, &mut no()).unwrap());
        assert_eq!((s.a(), s.b(), again.error()), (again.a(), again.b(), None));
        let direction = if t % 2 == 0 { Direction::Increasing } else { Direction::Decreasing };
        let i = Isotonic::fit(&x, &y, None, &IsotonicParams { direction, outside: Outside::Clip, ..Default::default() }, &mut no()).unwrap();
        let (a, b) = i.thresholds();
        let again = Isotonic::from_thresholds(a.to_vec(), b.to_vec(), Outside::Clip, &mut no()).unwrap();
        let q = rng.vec(200, |r| far + 1.5 * r.normal());
        assert_eq!(i.predict(&q, &mut no()).unwrap(), again.predict(&q, &mut no()).unwrap());
    }
    for bad in [[0.5, 0.0, 0.0, 1.0, 1.0], [2000.0, 0.0, 0.0, 1.0, 1.0], [0.0, f64::NAN, 0.0, 1.0, 1.0], [0.0, 0.0, 0.0, f64::INFINITY, 1.0]] {
        assert!(matches!(Sigmoid::from_parts(bad), Err(Error::BadParameter(_))));
    }
    let make = |x: &[f64], y: &[f64]| Isotonic::from_thresholds(x.to_vec(), y.to_vec(), Outside::Nan, &mut no());
    assert_eq!(make(&[], &[]).unwrap_err(), Error::BadShape);
    assert_eq!(make(&[1.0], &[]).unwrap_err(), Error::BadShape);
    assert_eq!(make(&[1.0, f64::NAN], &[1.0, 2.0]).unwrap_err(), Error::NotFinite);
    for (x, y) in [([1.0, 1.0, 2.0], [1.0, 2.0, 3.0]), ([1.0, 3.0, 2.0], [1.0, 2.0, 3.0]), ([1.0, 2.0, 3.0], [1.0, 3.0, 2.0]), ([1.0, 2.0, 3.0], [2.0, 3.0, 1.0])] {
        assert!(matches!(make(&x, &y), Err(Error::BadParameter(_))));
    }
    assert_eq!(Isotonic::from_thresholds(vec![1.0], vec![1.0], Outside::Nan, &mut || true).unwrap_err(), Error::Cancelled);
}

/// More bins than 2^24, which an earlier limit refused: the same bins as by hand.
#[test]
fn many_bins() {
    let m = (1 << 24) + 3;
    for convention in [Convention::Exact, Convention::ScikitLearn] {
        let c = calibration_curve(&[0.0, 0.25, 1.0], &[false, true, true], Bins::Uniform(m), convention, &mut no()).unwrap();
        assert_eq!(c.bins.iter().map(|b| b.index).collect::<Vec<_>>(), [0, m / 4, m - 1]);
    }
}
