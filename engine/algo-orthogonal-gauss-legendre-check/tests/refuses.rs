//! The check on its own: rules in closed form pass, broken ones don't. (Rules with more nodes: tests/rules.rs of the pack.)
use quad_gauss_legendre_check::*;

/// A rule made by the check's own second route.
fn own(n: u64) -> (Vec<f64>, Vec<f64>) {
    (1..=n)
        .map(|k| {
            let s = second(n, k.min(n + 1 - k));
            (if 2 * k == n + 1 { 0.0 } else if 2 * k <= n { -s.cos } else { s.cos }, s.w)
        })
        .unzip()
}

#[test]
fn closed_forms_pass() {
    assert!(whole(&[0.0], &[2.0]).is_ok());
    let r = (1.0f64 / 3.0).sqrt();
    assert!(whole(&[-r, r], &[1.0, 1.0]).is_ok());
    let r = 0.6f64.sqrt();
    assert!(whole(&[-r, 0.0, r], &[5.0 / 9.0, 8.0 / 9.0, 5.0 / 9.0]).is_ok());
}

#[test]
fn gamma_ratio_is_what_the_stieltjes_route_needs() {
    // at n = 101, 102 (Stieltjes) and 99, 100 (recurrence) the sum of all weights is 2
    for n in [99, 100, 101, 102, 1001] {
        let (x, w) = own(n);
        assert!(whole(&x, &w).is_ok(), "{n}: {:?}", whole(&x, &w));
    }
}

#[test]
fn refuses_broken_rules() {
    for n in [9u64, 50, 100, 101, 400, 3001] {
        let (x, w) = own(n);
        let at = |k: u64| k as usize - 1;
        for k in [1, 2, n / 4 + 1, n / 2, n - 1, n] {
            for by in [1.0e-13, -1.0e-13, 5.0e-15] {
                let mut y = x.clone();
                y[at(k)] += by;
                assert_eq!(whole(&y, &w), Err(Refusal::Symmetry(k.min(n + 1 - k))), "{n} {k}");
                y[at(n + 1 - k)] = -y[at(k)];
                assert!(matches!(whole(&y, &w), Err(Refusal::Node(j, _)) if j == k.min(n + 1 - k)), "{n} {k} {by}");
                assert!(matches!(nodes(n, k, &y[at(k)..at(k) + 1], &w[at(k)..at(k) + 1]), Err(Refusal::Node(j, _)) if j == k));
                let mut v = w.clone();
                v[at(k)] *= 1.0 + by;
                assert_eq!(whole(&x, &v), Err(Refusal::Symmetry(k.min(n + 1 - k))));
                v[at(n + 1 - k)] = v[at(k)];
                assert!(matches!(whole(&x, &v), Err(Refusal::Weight(j, _)) if j == k.min(n + 1 - k)), "{n} {k} {by}");
            }
        }
        let mut y = x.clone();
        y.swap(3, 4);
        assert_eq!(whole(&y, &w), Err(Refusal::Order(5)));
        y = x.clone();
        y[4] = y[3];
        assert_eq!(whole(&y, &w), Err(Refusal::Order(5)));
        y[4] = f64::NAN;
        assert_eq!(whole(&y, &w), Err(Refusal::Order(5)));
        assert!(matches!(nodes(n, 1, &y, &w), Err(Refusal::Node(5, _))));
        let mut v = w.clone();
        v[4] = f64::NAN;
        assert!(matches!(nodes(n, 1, &x, &v), Err(Refusal::Weight(5, _))));
        // the right numbers under a wrong n or a wrong k
        assert!(nodes(n + 1, 1, &x, &w).is_err());
        assert!(nodes(n, 2, &x[..5], &w[..5]).is_err());
        assert_eq!(nodes(n, 2, &x, &w), Err(Refusal::Shape));
    }
}

#[test]
fn sums_refuse_on_their_own() {
    let (x, w) = own(200);
    assert!(moments(&x, &w).is_ok() && waves(&x, &w).is_ok());
    let scaled: Vec<f64> = w.iter().map(|w| w * (1.0 + 2.0e-15)).collect();
    assert!(matches!(moments(&x, &scaled), Err(Refusal::Moment(0, _))));
    let moved: Vec<f64> = x.iter().map(|x| x + 1.0e-15).collect();
    assert!(matches!(moments(&moved, &w), Err(Refusal::Moment(1, _))));
    let wide: Vec<f64> = x.iter().map(|x| x * (1.0 + 2.0e-15)).collect();
    assert!(matches!(moments(&wide, &w), Err(Refusal::Moment(2, _))));
    // Chebyshev's points with weights pi/n sin t: right to about n^-2 only
    let t = |k: usize| (k as f64 + 0.5) * std::f64::consts::PI / 200.0;
    let (y, v): (Vec<f64>, Vec<f64>) = (0..200).map(|k| (-t(k).cos(), std::f64::consts::PI / 200.0 * t(k).sin())).unzip();
    assert!(moments(&y, &v).is_err() && waves(&y, &v).is_err() && nodes(200, 1, &y, &v).is_err());
    // what the sums alone don't see: a pair moved by 1e-13 among many nodes
    let (mut x, w) = own(100_000);
    x[30_000] += 1.0e-13;
    x[69_999] -= 1.0e-13;
    assert!(moments(&x, &w).is_ok() && whole(&x, &w).is_err());
}

#[test]
fn angles_and_gaps() {
    for n in [7u64, 100, 101, 1_000_000_000] {
        for k in [1, 2, 4, n / 2, n - 1, n] {
            let s = second(n, k.min(n + 1 - k));
            let t = if 2 * k <= n + 1 { s.t } else { std::f64::consts::PI - s.t };
            assert!(ends(n, k, &[t], &[s.gap]).is_ok());
            assert!(matches!(ends(n, k, &[t * (1.0 + 2.0e-15)], &[s.gap]), Err(Refusal::Angle(..))));
            assert!(matches!(ends(n, k, &[t], &[s.gap * (1.0 + 2.0e-15)]), Err(Refusal::Gap(..))));
        }
    }
    assert_eq!(ends(5, 1, &[], &[]), Err(Refusal::Shape));
    assert_eq!(ends(5, 0, &[1.0], &[1.0]), Err(Refusal::Shape));
    assert_eq!(ends(5, 6, &[1.0], &[1.0]), Err(Refusal::Shape));
    assert_eq!(ends(5, 1, &[1.0], &[]), Err(Refusal::Shape));
}
