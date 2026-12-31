//! Tiny and huge thresholds, translation, CSR, nearest labels.
mod common;
use al_l_birch::*;
use common::*;
use std::collections::{BTreeMap, BTreeSet};

fn int_points(seed: u64, n: usize, d: usize, range: i64) -> Vec<Vec<i64>> {
    let mut r = Rng(seed);
    (0..n).map(|_| (0..d).map(|_| r.int(-range, range)).collect()).collect()
}

#[test]
fn tiny_threshold_single_leaf_merges_only_duplicates() {
    for seed in 0..10 {
        let pts = int_points(seed, 400, 2, 6); // 169 distinct values, many duplicates
        let data = flat_f64(&pts);
        let mut t = Tree::new(Params { threshold: 1e-3, branching: 500, form: FeatureForm::Betula }).unwrap();
        let ids = t.insert_batch(dense(&data, 2), None, &no).unwrap();
        assert_eq!(t.height(), 1);
        let distinct: BTreeSet<_> = pts.iter().cloned().collect();
        assert_eq!(t.leaf_entry_count(), distinct.len());
        let res = t.resolve_all(&ids).unwrap();
        let mut by: BTreeMap<usize, BTreeSet<Vec<i64>>> = BTreeMap::new();
        for (i, r) in res.iter().enumerate() {
            by.entry(r.unwrap()).or_default().insert(pts[i].clone());
        }
        assert!(by.values().all(|s| s.len() == 1));
    }
}

#[test]
fn tiny_threshold_multilevel_never_merges_distinct_points() {
    let mut dup_split = 0;
    for seed in 0..10 {
        let pts = int_points(100 + seed, 600, 2, 6);
        let data = flat_f64(&pts);
        let mut t = Tree::new(Params { threshold: 1e-3, branching: 4, form: FeatureForm::Betula }).unwrap();
        let ids = t.insert_batch(dense(&data, 2), None, &no).unwrap();
        assert!(t.height() > 1);
        let res = t.resolve_all(&ids).unwrap();
        let mut by: BTreeMap<usize, BTreeSet<Vec<i64>>> = BTreeMap::new();
        let mut where_: BTreeMap<Vec<i64>, BTreeSet<usize>> = BTreeMap::new();
        for (i, r) in res.iter().enumerate() {
            by.entry(r.unwrap()).or_default().insert(pts[i].clone());
            where_.entry(pts[i].clone()).or_default().insert(r.unwrap());
        }
        assert!(by.values().all(|s| s.len() == 1), "distinct points merged");
        dup_split += where_.values().filter(|s| s.len() > 1).count();
    }
    // SPEC: in a multi-level tree a duplicate can be routed to another leaf; record how often
    println!("duplicate values held by more than one entry (multi-level, 10 runs): {dup_split}");
}

#[test]
fn huge_threshold_one_entry_with_the_mean() {
    let pts = int_points(3, 1000, 3, 1000);
    let data = flat_f64(&pts);
    for b in [2usize, 50] {
        let mut t = Tree::new(Params { threshold: 1e40, branching: b, form: FeatureForm::Betula }).unwrap();
        let ids = t.insert_batch(dense(&data, 3), None, &no).unwrap();
        assert_eq!(t.leaf_entry_count(), 1);
        assert_eq!(t.height(), 1);
        check_tree_exact(&t, &pts, &vec![1; pts.len()], &ids, 1e-12).unwrap();
    }
}

#[test]
fn translation_equivariance_integer_data() {
    let mut runs = 0;
    for seed in 0..10 {
        let pts = int_points(200 + seed, 800, 2, 1000);
        let base = flat_f64(&pts);
        for &shift in &[1024.0f64, -65536.0, 1048576.0] {
            let moved: Vec<f64> = base.iter().map(|v| v + shift).collect();
            let p = Params { threshold: 37.0, branching: 5, form: FeatureForm::Betula };
            let (mut a, mut b) = (Tree::new(p).unwrap(), Tree::new(p).unwrap());
            let ia = a.insert_batch(dense(&base, 2), None, &no).unwrap();
            let ib = b.insert_batch(dense(&moved, 2), None, &no).unwrap();
            let (la, lb) = (a.leaf_entries(), b.leaf_entries());
            assert_eq!(la.len(), lb.len(), "seed {seed} shift {shift}");
            for (x, y) in la.iter().zip(&lb) {
                assert_eq!(x.n, y.n);
                for (p, q) in x.mean.iter().zip(&y.mean) {
                    assert!((p + shift - q).abs() <= 1e-9 * (1.0 + shift.abs()));
                }
            }
            assert_eq!(a.resolve_all(&ia).unwrap(), b.resolve_all(&ib).unwrap());
            runs += 1;
        }
    }
    assert_eq!(runs, 30);
}

#[test]
fn csr_equals_dense() {
    let mut r = Rng(11);
    let (n, d) = (1500, 7);
    let mut data = vec![0.0; n * d];
    let (mut ip, mut ix, mut vs) = (vec![0usize], Vec::new(), Vec::new());
    for i in 0..n {
        // unsorted columns within a row
        let mut cols: Vec<usize> = (0..d).filter(|_| r.unif() < 0.3).collect();
        cols.reverse();
        for c in cols {
            let v = r.normal() * 2.0;
            data[i * d + c] = v;
            ix.push(c);
            vs.push(v);
        }
        ip.push(ix.len());
    }
    let p = Params { threshold: 0.8, branching: 8, form: FeatureForm::Betula };
    let (mut a, mut b) = (Tree::new(p).unwrap(), Tree::new(p).unwrap());
    let ia = a.insert_batch(dense(&data, d), None, &no).unwrap();
    let ib = b.insert_batch(Points::Csr { indptr: &ip, indices: &ix, data: &vs, rows: n, cols: d }, None, &no).unwrap();
    assert_eq!(ia, ib);
    assert_eq!(a.leaf_entries(), b.leaf_entries());
    let la = a.nearest_labels(dense(&data, d), &no).unwrap();
    let lb = a.nearest_labels(Points::Csr { indptr: &ip, indices: &ix, data: &vs, rows: n, cols: d }, &no).unwrap();
    assert_eq!(la, lb);
}

#[test]
fn nearest_labels_brute_force_and_absorbed_may_differ() {
    let mut r = Rng(12);
    let d = 2;
    let data: Vec<f64> = (0..4000).map(|_| r.normal() * 3.0).collect();
    let mut t = Tree::new(Params { threshold: 0.7, branching: 7, form: FeatureForm::Betula }).unwrap();
    let ids = t.insert_batch(dense(&data, d), None, &no).unwrap();
    let le = t.leaf_entries();
    let lab = t.nearest_labels(dense(&data, d), &no).unwrap();
    let abs = t.resolve_all(&ids).unwrap();
    let mut differ = 0;
    for i in 0..data.len() / d {
        let x = &data[i * d..(i + 1) * d];
        let ds: Vec<f64> = le.iter().map(|e| { let g = |k: usize| (x[k] - e.mean[k]) - e.low.get(k).unwrap_or(&0.0); g(0) * g(0) + g(1) * g(1) }).collect();
        let mn = ds.iter().cloned().fold(f64::INFINITY, f64::min);
        let j = lab[i].unwrap();
        assert!(ds[j] <= mn);
        assert!(ds[..j].iter().all(|&v| v > mn), "first on ties");
        if abs[i] != lab[i] {
            differ += 1;
        }
    }
    println!("points whose nearest leaf mean is not their absorbing entry: {differ} of 2000");
    assert!(differ > 0);
}

#[test]
fn nearest_means_refuses_means_of_another_shape() {
    let x = [0.5, 0.5];
    // one and a half means; two means with the low parts of one
    for (means, low) in [(&[0.0; 3][..], &[0.0; 3][..]), (&[0.0; 4], &[0.0; 2])] {
        let r = nearest_means(dense(&x, 2), means, low, &no);
        assert!(matches!(r, Err(BirchError::BadShape(_))), "{r:?}");
    }
}

/// Small integers moved as far as 1e15 (doubles are 1/8 apart there), with many near-ties: the
/// whole tree, the nearest labels and the Ward labels stay the same. A tree that measures its
/// distances from means rounded to double fails this.
#[test]
fn translation_at_the_end_of_the_precision() {
    let mut runs = 0;
    for seed in 0..25u64 {
        let pts = int_points(700 + seed, 1200, 2, 60);
        let base = flat_f64(&pts);
        let p = Params { threshold: 3.7, branching: 5, form: FeatureForm::Betula };
        let f = |x: &[f64]| {
            let mut t = Tree::new(p).unwrap();
            let ids = t.insert_batch(dense(x, 2), None, &no).unwrap();
            let ward = t.global_labels(&Global::Ward { k: 9, weighted: true }, &no).unwrap();
            (t.resolve_all(&ids).unwrap(), t.nearest_labels(dense(x, 2), &no).unwrap(), ward)
        };
        let want = f(&base);
        for shift in [1048576.0, 1e9, 1e12, 1e15] {
            let moved: Vec<f64> = base.iter().map(|v| v + shift).collect();
            let got = f(&moved);
            assert!(got.0 == want.0, "tree, seed {seed} shift {shift}");
            assert!(got.1 == want.1, "nearest labels, seed {seed} shift {shift}");
            assert!(got.2 == want.2, "Ward labels, seed {seed} shift {shift}");
            runs += 1;
        }
    }
    assert_eq!(runs, 100);
}
