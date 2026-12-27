use kmeans_check::*;

const X: [f64; 5] = [20.0, 20.0, 0.0, 1.0, 5.0];
fn p() -> Problem<'static> {
    Problem { x: &X, n: 5, d: 1, w: None }
}
fn rules() -> Rules {
    Rules { max_iter: 300, tol: 0.0, center: false, stop_on_equal_labels: false }
}
const INIT: [f64; 3] = [15.0, 2.0, 100.0];

#[test]
fn accepts_and_refuses_fits() {
    let good = Outcome { labels: vec![0, 0, 1, 1, 2], inertia: 0.5, centers: vec![20.0, 0.5, 5.0], iterations: 3, why: Why::Tolerance };
    let (r, clear) = replay(&p(), &INIT, 3, &rules());
    assert!(clear, "{r:?}");
    assert_eq!(check_fit(&p(), &INIT, 3, &rules(), &good), Ok(true));
    let no = |o: Outcome, why: &str| assert!(check_fit(&p(), &INIT, 3, &rules(), &o).is_err(), "{why}");
    no(Outcome { labels: vec![0, 0, 1, 1, 1], inertia: 20.75, ..good.clone() }, "a label moved to a farther centre (what the other stop rule returns)");
    no(Outcome { inertia: 0.25, ..good.clone() }, "a factor 1/2");
    no(Outcome { inertia: f64::NAN, ..good.clone() }, "NaN");
    no(Outcome { centers: vec![20.0, 0.5000000001, 5.0], ..good.clone() }, "off its mean");
    no(Outcome { centers: vec![20.0, 0.5, 5.0 + 4e-15], ..good.clone() }, "off its mean by a few units in the last place");
    no(Outcome { centers: vec![20.0, 0.5], ..good.clone() }, "shape");
    no(Outcome { labels: vec![0, 0, 1, 1, 3], ..good.clone() }, "no such label");
    no(Outcome { labels: vec![2, 2, 1, 1, 0], centers: vec![5.0, 0.5, 20.0], ..good.clone() }, "clusters renamed");
    no(Outcome { iterations: good.iterations + 1, ..good.clone() }, "count");
    no(Outcome { why: Why::Labels, ..good.clone() }, "reason");
    no(Outcome { why: Why::Limit, ..good.clone() }, "reason");
    no(Outcome { iterations: 0, ..good.clone() }, "count");
    // the other stop rule: there the stale labels are right, and the good ones wrong
    let other = Rules { stop_on_equal_labels: true, ..rules() };
    let stale = Outcome { labels: vec![0, 0, 1, 1, 1], inertia: 20.75, iterations: 2, why: Why::Labels, ..good.clone() };
    assert_eq!(check_fit(&p(), &INIT, 3, &other, &stale), Ok(true));
    assert!(check_fit(&p(), &INIT, 3, &other, &good).is_err());
}

#[test]
fn ties_weights_and_other_rules() {
    // the point 0 between two centres: the smaller index
    let x = [-1.0, 1.0, 0.0];
    let q = Problem { x: &x, n: 3, d: 1, w: Some(&[1.0, 1.0, 0.0]) };
    let one = Rules { max_iter: 1, ..rules() };
    let good = Outcome { labels: vec![0, 1, 0], inertia: 0.0, centers: vec![-1.0, 1.0], iterations: 1, why: Why::Tolerance };
    assert_eq!(check_fit(&q, &[-1.0, 1.0], 2, &one, &good), Ok(true));
    assert!(check_fit(&q, &[-1.0, 1.0], 2, &one, &Outcome { labels: vec![0, 1, 1], ..good.clone() }).is_err());
    assert!(check_fit(&q, &[-1.0, 1.0], 2, &one, &Outcome { centers: vec![-0.5, 1.0], inertia: 0.25, ..good }).is_err(), "weight ignored");
    // a loose tolerance stops at once
    let y = [0.0, 1.0, 10.0, 11.0, 12.0];
    let q = Problem { x: &y, n: 5, d: 1, w: None };
    let loose = Rules { tol: 10.0, ..rules() };
    let (r, clear) = replay(&q, &[0.0, 1.0], 2, &loose);
    assert!(clear && r.why == Why::Tolerance && r.iterations == 1);
    assert_eq!(check_fit(&q, &[0.0, 1.0], 2, &loose, &r), Ok(true));
    let (tight, _) = replay(&q, &[0.0, 1.0], 2, &rules());
    assert!(check_fit(&q, &[0.0, 1.0], 2, &loose, &tight).is_err(), "tolerance ignored");
    assert!(check_fit(&q, &[0.0, 1.0], 2, &rules(), &r).is_err(), "stopped too early");
    let centred = Rules { center: true, ..rules() };
    assert_eq!(check_fit(&q, &[0.0, 1.0], 2, &centred, &tight), Ok(true));
}

/// With `center`, what is allowed in a column follows from the spread of that column, not from its place or from other columns.
#[test]
fn shifted_columns() {
    let centred = Rules { center: true, ..rules() };
    let x = [1e9, 1e-6, 1e9 + 1000.0, 2e-6, 1e9 + 2000.0, 3e-6];
    let q = Problem { x: &x, n: 3, d: 2, w: None };
    for r in [centred, rules()] {
        let (good, clear) = replay(&q, &x[..2], 1, &r);
        assert!(clear && (good.centers[1] / 2e-6 - 1.0).abs() < 1e-15);
        assert_eq!(check_fit(&q, &x[..2], 1, &r, &good), Ok(true));
        for (c0, c1) in [(1e9 + 1000.0, 0.0), (1e9 + 1000.0, 3e-6), (1e9 + 1000.0, 2e-6 * (1.0 + 1e-14)), (1e9 + 1000.00001, 2e-6)] {
            assert!(check_fit(&q, &x[..2], 1, &r, &Outcome { centers: vec![c0, c1], ..good.clone() }).is_err(), "{c0} {c1}");
        }
    }
    let x = [1e9, 1e9 + 0.001, 1e9 + 0.1, 1e9 + 0.101];
    let q = Problem { x: &x, n: 4, d: 1, w: None };
    let init = [x[0], x[2]];
    let (good, clear) = replay(&q, &init, 2, &centred);
    assert!(clear && (good.inertia / 1e-6 - 1.0).abs() < 1e-3);
    assert_eq!(check_fit(&q, &init, 2, &centred, &good), Ok(true));
    for factor in [0.5, 0.99, 1.0 - 1e-9, 1.0 + 1e-9, 1.0001, 1.01, 2.0] {
        assert!(check_fit(&q, &init, 2, &centred, &Outcome { inertia: good.inertia * factor, ..good.clone() }).is_err(), "{factor}");
    }
}

#[test]
fn seeds() {
    let x = [0.0, 1.0, 10.0, 12.0];
    let q = Problem { x: &x, n: 4, d: 1, w: None };
    // first = 0.3: running shares .25, .5, so row 1; distances 1 0 81 121, sums 1 1 82 203; draws .1, .9 give rows 2, 3 with potentials 5 and 1 + 4
    assert_eq!(check_seeds(&q, 2, 2, 0.3, &[0.1, 0.9], &[1, 2]), Ok(true));
    for bad in [&[1, 3][..], &[0, 2], &[1, 1], &[1], &[1, 4]] {
        assert!(check_seeds(&q, 2, 2, 0.3, &[0.1, 0.9], bad).is_err(), "{bad:?}");
    }
    assert!(check_seeds(&q, 2, 2, 0.25, &[0.1, 0.9], &[0, 2]).is_err(), "strictly above the share");
    assert!(check_seeds(&Problem { w: Some(&[0.0, 0.0, 1.0, 1.0]), ..q }, 2, 1, 0.0, &[0.5], &[0, 2]).is_err(), "weight ignored");
}

/// Ties without rounding are decided, also with weights that a power of two makes fractions; an open step excuses no other row.
#[test]
fn seeds_where_rounding_matters() {
    let q = Problem { x: &[0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0], n: 4, d: 2, w: Some(&[1.0, 3.0, 3.0, 1.0]) };
    // distances 0 1 1 2, sums 0 3 6 8, goals 2 and 4: rows 1 and 2, both with potential 4, so the first
    assert_eq!(check_seeds(&q, 2, 2, 0.0, &[0.25, 0.5], &[0, 1]), Ok(true));
    for bad in [[0, 2], [0, 0], [0, 3], [2, 2], [3, 3], [1, 0]] {
        assert!(check_seeds(&q, 2, 2, 0.0, &[0.25, 0.5], &bad).is_err(), "{bad:?}");
    }
    // tenths: the running sum 0.1 + 0.2 against 0.3 of the whole is a matter of rounding, so rows 1 and 2 are open, 0 and 3 are not
    let q = Problem { x: &[0.0, 1.0, 5.0, 9.0], n: 4, d: 1, w: Some(&[0.1, 0.2, 0.3, 0.4]) };
    for (row, right) in [(0, false), (1, true), (2, true), (3, false)] {
        let a = check_seeds(&q, 1, 1, 0.3, &[], &[row]);
        assert!(if right { a == Ok(false) } else { a.is_err() }, "{row} {a:?}");
    }
    // 0.6 * 5 is rounded to 3, the exact product is less: rows 2 and 3 are open
    let q5 = Problem { x: &[0.0, 1.0, 2.0, 3.0, 4.0], n: 5, d: 1, w: None };
    for (row, right) in [(1, false), (2, true), (3, true), (4, false)] {
        assert_eq!(check_seeds(&q5, 1, 1, 0.6, &[], &[row]).is_ok(), right, "{row}");
    }
    // the next row is clear again: after row 1 or 2 only the far end can follow
    for (a, b, right) in [(1, 3, true), (2, 3, true), (1, 0, false), (1, 1, false), (2, 2, false), (0, 3, false)] {
        assert_eq!(check_seeds(&q, 2, 1, 0.3, &[0.99], &[a, b]).is_ok(), right, "{a} {b}");
    }
}

/// Points at c, c +- 0.1 and c +- 1.3: but for rounding both far ones leave the same potential, so either may be kept, and no near one.
/// In f64 the potential of row 3 is larger by 7e-16 for c = 0.6, and that of row 4 by 4e-16 for c = 1.1.
#[test]
fn potentials_within_rounding() {
    for c in [0.6, 1.1] {
        let x = [c, c + 0.1, c - 0.1, c + 1.3, c - 1.3];
        let q = Problem { x: &x, n: 5, d: 1, w: None };
        for (row, right) in [(0, false), (1, false), (2, false), (3, true), (4, true)] {
            let a = check_seeds(&q, 2, 2, 0.0, &[0.3, 0.8], &[0, row]);
            assert!(if right { a == Ok(false) } else { a.is_err() }, "{c} {row}: {a:?}");
        }
        // the margin is small: with one far point moved by 1e-9 only one row is left
        let y = [x[0], x[1], x[2], x[3] + 1e-9, x[4]];
        let q = Problem { x: &y, ..q };
        assert_eq!((3..5).filter(|row| check_seeds(&q, 2, 2, 0.0, &[0.3, 0.8], &[0, *row]).is_ok()).count(), 1);
    }
}

/// The middle point is a tie within rounding. NaN, infinities and centres far away are refused there, too.
#[test]
fn not_finite() {
    let q = Problem { x: &[0.1, 0.2, 0.3], n: 3, d: 1, w: None };
    let (init, one) = ([0.1, 0.3], Rules { max_iter: 1, ..rules() });
    let (good, clear) = replay(&q, &init, 2, &one);
    assert!(!clear);
    assert_eq!(check_fit(&q, &init, 2, &one, &good), Ok(false));
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e300, 5.0] {
        for (a, b) in [(bad, good.centers[1]), (good.centers[0], bad), (bad, bad)] {
            for (labels, inertia) in [(&good.labels, good.inertia), (&good.labels, 123.0), (&vec![1, 1, 0], 123.0)] {
                let o = Outcome { labels: labels.clone(), inertia, centers: vec![a, b], ..good.clone() };
                assert!(check_fit(&q, &init, 2, &one, &o).is_err(), "{o:?}");
            }
        }
        assert!(bad == 1e300 || check_fit(&q, &init, 2, &one, &Outcome { inertia: bad, ..good.clone() }).is_err(), "{bad}");
    }
}

/// Means below the normal numbers are rounded to multiples of 2^-1074.
#[test]
fn subnormal_means() {
    let t = f64::from_bits;
    let x = [t(1), 0.0, t(2)];
    let q = Problem { x: &x, n: 3, d: 1, w: None };
    let good = Outcome { labels: vec![0, 0, 1], inertia: 0.0, centers: vec![0.0, t(2)], iterations: 1, why: Why::Limit };
    let one = Rules { max_iter: 1, ..rules() };
    let (r, _) = replay(&q, &[0.0, t(2)], 2, &one);
    let good = Outcome { labels: r.labels, iterations: r.iterations, why: r.why, ..good };
    assert!(check_fit(&q, &[0.0, t(2)], 2, &one, &good).is_ok());
    assert!(check_fit(&q, &[0.0, t(2)], 2, &one, &Outcome { centers: vec![t(4), t(2)], ..good }).is_err());
}

#[test]
fn exact_sums() {
    let mut e = Exact::default();
    for x in [1e300, 1.0, -1e300, 1e-300, 3e-5, -1.0] {
        e.add(x, 1e-10);
    }
    assert!((e.value() / 3e-15 - 1.0).abs() < 1e-15);
    let q = Problem { x: &[0.0, 1.0, 5.0, 7.0], n: 4, d: 1, w: None };
    assert_eq!((optimum(&q, 1), optimum(&q, 2), optimum(&q, 4)), (32.75, 2.5, 0.0));
}

#[test]
fn trials() {
    assert!(check_trials(1, 2) && check_trials(2, 2) && check_trials(3, 3) && check_trials(20, 4));
    assert!(!check_trials(1, 1) && !check_trials(1, 3) && !check_trials(2, 3) && !check_trials(3, 2) && !check_trials(20, 5));
}
