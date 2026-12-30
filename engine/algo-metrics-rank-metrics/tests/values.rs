//! Every public function and output field against fixed numbers. Those in fixed/mod.rs were computed by check/fixed.py from the definitions, in fractions and with
//! 50-digit logarithms; `published` has the examples of the documentation of scikit-learn 1.9.1.
use rank_metrics::*;

mod fixed;
use fixed::*;

fn never() -> bool {
    false
}

fn same(a: f64, b: f64) -> bool {
    a == b || (a.is_nan() && b.is_nan())
}

/// Within `units` times 2^-53, relative.
fn near(what: &str, got: &[f64], want: &[f64], units: f64) {
    assert_eq!(got.len(), want.len(), "{what}: {got:?}, right: {want:?}");
    for (&g, &w) in got.iter().zip(want) {
        assert!(same(g, w) || (g - w).abs() <= units * f64::EPSILON / 2.0 * w.abs(), "{what}: {got:?}, right: {want:?}");
    }
}

fn curve(what: &str, got: Result<Curve, Error>, want: &Option<Points>, status: Status, units: f64) {
    match want {
        None => assert_eq!(got, Err(Error::OneClass), "{what}"),
        Some([x, y, t]) => {
            let c = got.unwrap();
            near(what, &c.x, x, units);
            near(what, &c.y, y, units);
            near(what, &c.thresholds, t, 0.0);
            assert_eq!(c.status, status, "{what}");
        }
    }
}

#[test]
fn rankings() {
    for c in RANKED {
        let (n, f) = (c.title, &mut never);
        let units = if c.exact { 0.0 } else { 5.0 };
        let r = Ranking::new(c.y, c.s, c.w, f).unwrap();
        // the cumulated weights are the correctly rounded ones here, also when they are not whole
        near(n, r.thresholds(), c.thresholds, 0.0);
        near(n, r.tp(), c.tp, 0.0);
        near(n, r.fp(), c.fp, 0.0);
        assert_eq!(r.status(), c.status, "{n}");
        for (i, drop) in [false, true].into_iter().enumerate() {
            curve(n, r.roc(drop, f), &c.roc[i], c.status, units);
            curve(n, r.precision_recall(drop, f), &c.pr[i], c.status, units);
            curve(n, r.det(drop, f), &c.det[i], c.status, units);
        }
        let (auc, ap) = (r.auc(f).unwrap(), r.average_precision(f).unwrap());
        near(n, &[auc.value], &[c.auc], units);
        near(n, &[ap.value], &[c.ap], 5.0);
        assert_eq!((auc.status, ap.status), (c.status, c.status), "{n}");
        for &(limit, area, standardized) in c.partial {
            let p = r.partial_auc(limit, f).unwrap();
            near(n, &[p.area, p.standardized], &[area, standardized], 5.0);
            assert_eq!(p.status, c.status, "{n}");
        }
    }
}

/// The denominator of the precision is rounded once, from the full sums: here the last bit tells.
#[test]
fn precision_uses_the_low_parts() {
    let c = RANKED.last().unwrap();
    let got = Ranking::new(c.y, c.s, c.w, &mut never).unwrap().precision_recall(false, &mut never).unwrap();
    near(c.title, &got.y, c.pr[0].unwrap()[1], 0.0);
}

/// SPEC.md's example for the rule of the dropped points: the steps 1 + 2^-60 + 2^-170 and 1 + 2^-60 are the same double-double number.
#[test]
fn steps_are_compared_in_double_double() {
    let (a, b) = (2f64.powi(-60), 2f64.powi(-170));
    let kept = |w: &[f64]| {
        let r = Ranking::new(&[true, true, true, true, true, true, false], &[3.0, 2.0, 2.0, 2.0, 1.0, 1.0, 0.0], Some(w), &mut never).unwrap();
        r.roc(true, &mut never).unwrap().thresholds
    };
    assert_eq!(kept(&[5.0, 1.0, a, b, 1.0, a, 1.0]), [f64::INFINITY, 3.0, 1.0, 0.0]);
    assert_eq!(kept(&[5.0, 1.0, a, a, 1.0, a, 1.0]), [f64::INFINITY, 3.0, 2.0, 1.0, 0.0]);
}

fn averaged(what: &str, got: Averaged, mean: f64, parts: &[f64], weights: &[f64], flagged: usize) {
    near(what, &got.parts, parts, 5.0);
    near(what, &got.weights, weights, 3.0);
    near(what, &[got.mean], &[mean], 8.0);
    assert_eq!(got.flagged, flagged, "{what}");
}

#[test]
fn averages() {
    for &(w, m, how, mean, parts, weights, flagged) in AVERAGES {
        let got = average(AY, AS, 3, w, m, how, &mut never).unwrap();
        averaged(&format!("{m:?} {how:?} {w:?}"), got, mean, parts, weights, flagged);
    }
    for &(y, w, scheme, mean, parts, weights, flagged) in MULTICLASS {
        let got = multiclass_auc(y, MS, 3, w, scheme, &mut never).unwrap();
        averaged(&format!("{scheme:?} {y:?} {w:?}"), got, mean, parts, weights, flagged);
    }
}

#[test]
fn losses() {
    for &(w, e, mean, sum, off) in LOG_LOSS {
        let l = log_loss(LY, LP, 3, w, e, &mut never).unwrap();
        near(&format!("log loss {w:?} {e:?}"), &[l.mean, l.sum], &[mean, sum], 8.0);
        assert_eq!(l.off, off, "{w:?} {e:?}");
        assert_eq!(rows_off(LP, 3, w, e, &mut never), Ok(off), "{w:?} {e:?}");
    }
    let two = [0.6, 0.6, 0.1, 0.9, 0.5, 0.4];
    assert_eq!(rows_off(&two, 2, None, Precision::Double, &mut never), Ok(2));
    assert_eq!(rows_off(&two, 2, Some(&[1.0, 1.0, 0.0]), Precision::Double, &mut never), Ok(1));
    for &(w, e, mean, sum, _) in BINARY_LOG_LOSS {
        let l = binary_log_loss(BY, BP, w, e, &mut never).unwrap();
        near(&format!("binary log loss {w:?} {e:?}"), &[l.mean, l.sum], &[mean, sum], 8.0);
    }
    for &(w, mean, sum) in BINARY_BRIER {
        let l = binary_brier(BY, BP, w, &mut never).unwrap();
        near(&format!("binary Brier {w:?}"), &[l.mean, l.sum], &[mean, sum], 3.0);
    }
    for &(k, w, h, mean, sum) in BRIER {
        let y: Vec<usize> = LY.iter().map(|c| c % k).collect();
        let p: Vec<f64> = LP.chunks(3).flat_map(|r| &r[..k]).copied().collect();
        let l = brier(&y, &p, k, w, h, &mut never).unwrap();
        near(&format!("Brier {k} {w:?} {h:?}"), &[l.mean, l.sum], &[mean, sum], 3.0);
    }
}

#[test]
fn rows() {
    let f = &mut never;
    for &(k, ties, w, mean, rows) in DCG {
        let r = dcg(RG, RS, 5, k, ties, w, f).unwrap();
        near(&format!("dcg {k:?} {ties:?} {w:?}"), &[&r.rows[..], &[r.mean]].concat(), &[rows, &[mean]].concat(), 8.0);
    }
    for &(k, ties, w, mean, rows) in NDCG {
        let r = ndcg(RG, RS, 5, k, ties, w, f).unwrap();
        near(&format!("ndcg {k:?} {ties:?} {w:?}"), &[&r.rows[..], &[r.mean]].concat(), &[rows, &[mean]].concat(), 8.0);
    }
    for &(k, ties, w, mean, rows) in TOP_K {
        let r = top_k(RC, RS, 5, k.unwrap(), ties, w, f).unwrap();
        near(&format!("top k {k:?} {ties:?} {w:?}"), &[&r.rows[..], &[r.mean]].concat(), &[rows, &[mean]].concat(), 4.0);
    }
    type F = fn(&[bool], &[f64], usize, Option<&[f64]>, &mut dyn FnMut() -> bool) -> Result<Rows, Error>;
    let all: [(&str, F, &[Lb]); 3] =
        [("coverage", coverage, COVERAGE), ("ranking loss", ranking_loss, RANKING_LOSS), ("ranking AP", ranking_average_precision, RANKING_AVERAGE_PRECISION)];
    for (name, g, cases) in all {
        for &(w, mean, rows) in cases {
            let r = g(RY, RS, 5, w, f).unwrap();
            near(&format!("{name} {w:?}"), &[&r.rows[..], &[r.mean]].concat(), &[rows, &[mean]].concat(), 4.0);
        }
    }
}

/// More than 2^32 pairs in one row. Column j has score n - j and every second one, from the first on, is true, n = 2m: the t-th false column stands below
/// t true ones, so the share of the wrong pairs is m(m-1)/2 / m^2.
#[test]
fn more_than_2_32_pairs() {
    let m = 100_000usize;
    let y: Vec<bool> = (0..2 * m).map(|j| j % 2 == 0).collect();
    let s: Vec<f64> = (0..2 * m).map(|j| (2 * m - j) as f64).collect();
    let got = ranking_loss(&y, &s, 2 * m, None, &mut never).unwrap();
    assert_eq!(got.rows, [(m - 1) as f64 / (2 * m) as f64]);
}

/// Examples of the documentation of scikit-learn 1.9.1, with the digits printed there.
#[test]
fn published() {
    let f = &mut never;
    let shown = |got: f64, want: f64, digits: i32| assert!((got - want).abs() < 10f64.powi(-digits), "{got}, published: {want}");
    // roc_curve, precision_recall_curve, det_curve, average_precision_score
    let (y, s) = ([false, false, true, true], [0.1, 0.4, 0.35, 0.8]);
    let r = Ranking::new(&y, &s, None, f).unwrap();
    let c = r.roc(false, f).unwrap();
    assert_eq!((&c.x[..], &c.y[..]), (&[0.0, 0.0, 0.5, 0.5, 1.0][..], &[0.0, 0.5, 0.5, 1.0, 1.0][..]));
    assert_eq!(c.thresholds, [f64::INFINITY, 0.8, 0.4, 0.35, 0.1]);
    let c = r.precision_recall(false, f).unwrap();
    assert_eq!((&c.x[..], &c.y[..]), (&[1.0, 1.0, 0.5, 0.5, 0.0][..], &[0.5, 2.0 / 3.0, 0.5, 1.0, 1.0][..]));
    assert_eq!(c.thresholds, [0.1, 0.35, 0.4, 0.8]);
    let c = r.det(false, f).unwrap();
    assert_eq!((&c.x[..], &c.y[..], &c.thresholds[..]), (&[0.5, 0.5, 0.0][..], &[0.0, 0.5, 0.5][..], &[0.35, 0.4, 0.8][..]));
    shown(r.average_precision(f).unwrap().value, 0.83, 2);
    // average_precision_score with three classes, one against the rest
    let s = [0.7, 0.2, 0.1, 0.4, 0.3, 0.3, 0.1, 0.8, 0.1, 0.2, 0.3, 0.5, 0.4, 0.4, 0.2, 0.1, 0.2, 0.7];
    let y: Vec<bool> = (0..18).map(|i| i / 3 / 2 == i % 3).collect();
    shown(average(&y, &s, 3, None, Measure::AveragePrecision, Average::Macro, f).unwrap().mean, 0.77, 2);
    // dcg_score and ndcg_score
    let g = [10.0, 0.0, 0.0, 1.0, 5.0];
    let (s, t, u) = ([0.1, 0.2, 0.3, 4.0, 70.0], [1.0, 0.0, 0.0, 0.0, 1.0], [0.05, 1.1, 1.0, 0.5, 0.0]);
    shown(dcg(&g, &s, 5, None, Ties::Average, None, f).unwrap().mean, 9.49, 2);
    shown(dcg(&g, &s, 5, Some(2), Ties::Average, None, f).unwrap().mean, 5.63, 2);
    shown(dcg(&g, &t, 5, Some(1), Ties::Average, None, f).unwrap().mean, 7.5, 12);
    shown(dcg(&g, &t, 5, Some(1), Ties::Last, None, f).unwrap().mean, 5.0, 12);
    shown(ndcg(&g, &s, 5, None, Ties::Average, None, f).unwrap().mean, 0.69, 2);
    shown(ndcg(&g, &u, 5, None, Ties::Average, None, f).unwrap().mean, 0.49, 2);
    shown(ndcg(&g, &u, 5, Some(4), Ties::Average, None, f).unwrap().mean, 0.35, 2);
    shown(ndcg(&g, &t, 5, Some(1), Ties::Average, None, f).unwrap().mean, 0.75, 12);
    // coverage_error, label_ranking_loss, label_ranking_average_precision_score, top_k_accuracy_score
    let v = [1.0, 0.0, 0.0, 0.0, 1.0, 1.0];
    assert_eq!(coverage(&v.map(|v| v == 1.0), &v, 3, None, f).unwrap().mean, 1.5);
    let (y, s) = ([true, false, false, false, false, true], [0.75, 0.5, 1.0, 1.0, 0.2, 0.1]);
    assert_eq!(ranking_loss(&y, &s, 3, None, f).unwrap().mean, 0.75);
    shown(ranking_average_precision(&y, &s, 3, None, f).unwrap().mean, 0.416, 3);
    let s = [0.5, 0.2, 0.2, 0.3, 0.4, 0.2, 0.2, 0.4, 0.3, 0.7, 0.2, 0.1];
    assert_eq!(top_k(&[0, 1, 2, 2], &s, 3, 2, Ties::Last, None, f).unwrap().mean, 0.75);
    // log_loss (ham = 0, spam = 1) and brier_score_loss
    let p = [0.1, 0.9, 0.9, 0.1, 0.8, 0.2, 0.35, 0.65];
    shown(log_loss(&[1, 0, 0, 1], &p, 2, None, Precision::Double, f).unwrap().mean, 0.21616, 5);
    let (y, p) = ([false, true, true, false], [0.1, 0.9, 0.8, 0.3]);
    shown(binary_brier(&y, &p, None, f).unwrap().mean, 0.0375, 12);
    let p = [0.8, 0.1, 0.1, 0.2, 0.7, 0.1, 0.2, 0.2, 0.6];
    shown(brier(&[0, 1, 2], &p, 3, None, Halve::Auto, f).unwrap().mean, 0.146, 3);
}
