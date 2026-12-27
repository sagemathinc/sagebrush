//! BETULA against the classic (N, LS, SS) form far from the origin.
mod common;
use al_l_birch::*;
use common::*;

#[test]
fn two_points_shifted_1e8() {
    // two points 0.82 apart at 1e8: exact radius 0.41
    let data = [1e8, 1e8 + 0.82];
    for (form, expect_zero) in [(FeatureForm::Classic, true), (FeatureForm::Betula, false)] {
        let mut t = Tree::new(Params { threshold: 10.0, branching: 50, form }).unwrap();
        t.insert_batch(dense(&data, 1), None, &no).unwrap();
        let le = t.leaf_entries();
        assert_eq!(le.len(), 1);
        let r = le[0].radius;
        if expect_zero {
            assert_eq!(r, 0.0, "classic radius should cancel to 0");
        } else {
            // the stored data is 1e8 and 1e8+0.8199999928..., exact radius is half the gap
            let gap = (1e8 + 0.82) - 1e8;
            assert!((r - gap / 2.0).abs() <= 1e-15 * 1e8, "betula radius {r}");
        }
    }
}

#[test]
fn leaf_test_differs_from_classic_without_near_tie() {
    // SPEC section 2: the leaf test is the third difference from scikit-learn. Exact merged
    // radius 0.41, far from T = 0.3: the BETULA form keeps two entries, the classic form (the
    // steps of scikit-learn, which gives 1 entry here) cancels to radius 0 and merges.
    let data = [1e8, 1e8 + 0.82];
    for (form, entries) in [(FeatureForm::Betula, 2), (FeatureForm::Classic, 1)] {
        let mut t = Tree::new(Params { threshold: 0.3, branching: 50, form }).unwrap();
        t.insert_batch(dense(&data, 1), None, &no).unwrap();
        assert_eq!(t.leaf_entries().len(), entries, "{form:?}");
    }
}

fn rel_err_s(form: FeatureForm, shift: f64) -> f64 {
    let mut r = Rng(99);
    let d = 2;
    let n = 500;
    // integer offsets on a grid of 1/8 so the shifted values are exact in f64
    let base: Vec<i64> = (0..n * d).map(|_| r.int(-8, 8)).collect();
    let data: Vec<f64> = base.iter().map(|&v| shift + v as f64 / 8.0).collect();
    let mut t = Tree::new(Params { threshold: 1e6, branching: 50, form }).unwrap();
    t.insert_batch(dense(&data, d), None, &no).unwrap();
    let (nn, _, s) = t.root_feature().unwrap();
    assert_eq!(nn, n as f64);
    // exact S from integers: S = (N*SS - |LS|^2)/N / 64
    let mut ls = vec![0i128; d];
    let mut ss = 0i128;
    for i in 0..n {
        for k in 0..d {
            let v = base[i * d + k] as i128;
            ls[k] += v;
            ss += v * v;
        }
    }
    let ns = n as i128 * ss - ls.iter().map(|v| v * v).sum::<i128>();
    let exact = ns as f64 / n as f64 / 64.0;
    (s - exact).abs() / exact
}

#[test]
fn sum_of_squares_far_from_zero() {
    for &shift in &[0.0, 1e4, 1e8, 1e12] {
        let eb = rel_err_s(FeatureForm::Betula, shift);
        let ec = rel_err_s(FeatureForm::Classic, shift);
        println!("shift {shift:e}: betula rel err {eb:.3e}, classic rel err {ec:.3e}");
        // betula: the same rounding level at every shift
        assert!(eb <= 1e-14, "betula {eb} at {shift}");
        if shift >= 1e8 {
            assert!(ec > 1e-2, "classic should fail at {shift}: {ec}");
        }
    }
}

#[test]
fn classic_and_betula_agree_near_zero() {
    let mut r = Rng(5);
    let data: Vec<f64> = (0..2000).map(|_| r.normal()).collect();
    let mut a = Tree::new(Params { threshold: 0.5, branching: 10, form: FeatureForm::Betula }).unwrap();
    let mut b = Tree::new(Params { threshold: 0.5, branching: 10, form: FeatureForm::Classic }).unwrap();
    a.insert_batch(dense(&data, 2), None, &no).unwrap();
    b.insert_batch(dense(&data, 2), None, &no).unwrap();
    let (la, lb) = (a.leaf_entries(), b.leaf_entries());
    assert_eq!(la.len(), lb.len());
    for (x, y) in la.iter().zip(&lb) {
        assert_eq!(x.n, y.n);
        for (p, q) in x.mean.iter().zip(&y.mean) {
            assert!((p - q).abs() < 1e-12);
        }
        assert!((x.radius - y.radius).abs() < 1e-7);
    }
}

/// 16500 copies of c, then 16500 copies of c + 1: mean c + 1/2, S = 8250, radius 1/2, and no
/// prefix has a radius above 1/2. Without the low part the mean stops moving.
#[test]
fn ordered_copies_far_from_zero() {
    for (half, c) in [(16500usize, 1e12), (60000, 1e12), (16500, -1e15), (16500, 0.0)] {
        let mut data = vec![c; half];
        data.extend(vec![c + 1.0; half]);
        for t0 in [1e30, 0.51] {
            let mut t = Tree::new(Params { threshold: t0, branching: 50, form: FeatureForm::Betula }).unwrap();
            t.insert_batch(dense(&data, 1), None, &no).unwrap();
            let le = t.leaf_entries();
            assert_eq!(le.len(), 1, "c {c} T {t0}");
            assert_eq!(le[0].mean[0] - c, 0.5);
            assert!((le[0].s / (half as f64 / 2.0) - 1.0).abs() < 1e-11, "S {}", le[0].s);
            assert!((le[0].radius - 0.5).abs() < 1e-11);
        }
    }
}

/// Relative error of S and absolute error of the mean of a one-entry tree over points
/// `shift + v/1024`, against exact integer sums.
fn errors(vals: &[i64], shift: f64) -> (f64, f64) {
    let data: Vec<f64> = vals.iter().map(|&v| shift + v as f64 / 1024.0).collect();
    let mut t = Tree::new(Params { threshold: 1e6, branching: 50, form: FeatureForm::Betula }).unwrap();
    t.insert_batch(dense(&data, 1), None, &no).unwrap();
    let e = &t.leaf_entries()[0];
    let n = vals.len() as i128;
    let ls: i128 = vals.iter().map(|&v| v as i128).sum();
    let ss: i128 = vals.iter().map(|&v| v as i128 * v as i128).sum();
    let s = (n * ss - ls * ls) as f64 / n as f64 / 1048576.0;
    ((e.s - s).abs() / s, (e.mean[0] - shift - ls as f64 / n as f64 / 1024.0).abs())
}

#[test]
fn sorted_data_far_from_zero() {
    for n in [500usize, 10_000, 1_000_000] {
        let mut r = Rng(n as u64);
        let mut v: Vec<i64> = (0..n).map(|_| (r.normal() * 1024.0).round() as i64).collect();
        for order in ["random", "sorted", "reversed"] {
            match order {
                "sorted" => v.sort(),
                "reversed" => v.reverse(),
                _ => {}
            }
            for shift in [0.0, 1e4, 1e8, 1e10, 1e12] {
                let (es, em) = errors(&v, shift);
                println!("n {n} {order} shift {shift:e}: S {es:.1e}, mean {em:.1e}");
                assert!(es < 1e-11, "S {es}");
                // half a unit in the last place of the mean, and rounding at the spread
                assert!(em <= shift * f64::EPSILON / 2.0 + 1e-12, "mean {em}");
            }
        }
    }
}

/// The same through splits and rebuilds: the root feature of a many-level tree.
#[test]
fn multilevel_totals_far_from_zero() {
    let mut v: Vec<i64> = { let mut r = Rng(8); (0..20_000).map(|_| r.int(-4096, 4096)).collect() };
    v.sort();
    let shift = 1e12;
    let data: Vec<f64> = v.iter().map(|&x| shift + x as f64 / 1024.0).collect();
    let mut t = Tree::new(Params { threshold: 0.01, branching: 4, form: FeatureForm::Betula }).unwrap();
    t.insert_batch(dense(&data, 1), None, &no).unwrap();
    assert!(t.height() > 3);
    let n = v.len() as i128;
    let (ls, ss) = v.iter().fold((0i128, 0i128), |(a, b), &x| (a + x as i128, b + x as i128 * x as i128));
    let want = (n * ss - ls * ls) as f64 / n as f64 / 1048576.0;
    for t2 in [0.01, 0.1, 1.0, 100.0] {
        t.rebuild(t2, &no).unwrap();
        let (_, m, s) = t.root_feature().unwrap();
        assert!((s / want - 1.0).abs() < 1e-11, "T {t2}: S {s} vs {want}");
        assert!((m[0] - shift - ls as f64 / n as f64 / 1024.0).abs() <= shift * f64::EPSILON);
    }
    assert_eq!(t.leaf_entry_count(), 1);
}
