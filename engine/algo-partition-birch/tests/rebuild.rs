//! Rebuild with a larger threshold, the memory limit, cancellation.
mod common;
use al_l_birch::*;
use common::*;
use std::cell::Cell;

fn int_points(seed: u64, n: usize, d: usize, range: i64) -> Vec<Vec<i64>> {
    let mut r = Rng(seed);
    (0..n).map(|_| (0..d).map(|_| r.int(-range, range)).collect()).collect()
}

#[test]
fn rebuild_keeps_totals_and_invariants() {
    for seed in 0..6 {
        let pts = int_points(seed, 1500, 2, 300);
        let data = flat_f64(&pts);
        let mut t = Tree::new(Params { threshold: 3.0, branching: 6, form: FeatureForm::Betula }).unwrap();
        let ids = t.insert_batch(dense(&data, 2), None, &no).unwrap();
        let (n0, m0, s0) = t.root_feature().unwrap();
        let c0 = t.leaf_entry_count();
        for &t2 in &[3.0, 10.0, 40.0] {
            t.rebuild(t2, &no).unwrap();
            let (n1, m1, s1) = t.root_feature().unwrap();
            assert_eq!(n0, n1);
            for (a, b) in m0.iter().zip(&m1) {
                assert!((a - b).abs() <= 1e-12 * (1.0 + a.abs()));
            }
            assert!((s0 - s1).abs() <= 1e-12 * s0);
            assert!(t.leaf_entry_count() <= c0 || t2 == 3.0);
            check_tree_exact(&t, &pts, &vec![1; pts.len()], &ids, 1e-9).unwrap();
        }
    }
}

#[test]
fn memory_limit_is_respected() {
    for &lim in &[1usize, 7, 50] {
        let pts = int_points(40 + lim as u64, 3000, 3, 1000);
        let data = flat_f64(&pts);
        let mut t = Tree::new(Params { threshold: 1e-3, branching: 8, form: FeatureForm::Betula }).unwrap();
        let rep = t.insert_batch_limited(dense(&data, 3), None, lim, &no).unwrap();
        assert!(t.leaf_entry_count() <= lim);
        assert!(rep.rebuilds > 0);
        println!("limit {lim}: {} rebuilds, final T {}", rep.rebuilds, t.params().threshold);
        check_tree_exact(&t, &pts, &vec![1; pts.len()], &rep.ids, 1e-9).unwrap();
    }
}

#[test]
fn limit_with_classic_form_terminates() {
    let mut r = Rng(8);
    let data: Vec<f64> = (0..2000).map(|_| 1e8 + r.normal() * 1e-3).collect();
    let mut t = Tree::new(Params { threshold: 1e-9, branching: 4, form: FeatureForm::Classic }).unwrap();
    t.insert_batch_limited(dense(&data, 1), None, 3, &no).unwrap();
    assert!(t.leaf_entry_count() <= 3);
}

#[test]
fn cancel_in_insertion_keeps_a_prefix() {
    let mut r = Rng(1);
    let data: Vec<f64> = (0..3000 * 2).map(|_| r.normal()).collect();
    let calls = Cell::new(0);
    let cancel = || {
        calls.set(calls.get() + 1);
        calls.get() > 3
    };
    let mut t = Tree::new(Params::default()).unwrap();
    let e = t.insert_batch(dense(&data, 2), None, &cancel).err();
    assert_eq!(e, Some(BirchError::Cancelled { inserted: 768 }));
    assert_eq!(t.root_feature().unwrap().0, 768.0);
    // the tree goes on working
    t.insert_batch(dense(&data[..20], 2), None, &no).unwrap();
    assert_eq!(t.root_feature().unwrap().0, 778.0);
}

#[test]
fn cancel_in_rebuild_leaves_the_tree_unchanged() {
    let mut r = Rng(2);
    let data: Vec<f64> = (0..3000 * 2).map(|_| r.normal()).collect();
    let mut t = Tree::new(Params { threshold: 0.05, branching: 10, form: FeatureForm::Betula }).unwrap();
    t.insert_batch(dense(&data, 2), None, &no).unwrap();
    let before = t.leaf_entries();
    let calls = Cell::new(0);
    let cancel = || {
        calls.set(calls.get() + 1);
        calls.get() > 2
    };
    assert!(matches!(t.rebuild(1.0, &cancel), Err(BirchError::Cancelled { .. })));
    assert_eq!(t.leaf_entries(), before);
    assert_eq!(t.params().threshold, 0.05);
    let lab = t.nearest_labels(dense(&data, 2), &|| true);
    assert!(matches!(lab, Err(BirchError::Cancelled { .. })));
}

#[test]
fn partial_batches_equal_one_batch() {
    let mut r = Rng(6);
    let data: Vec<f64> = (0..2000 * 3).map(|_| r.normal() * 2.0).collect();
    let p = Params { threshold: 0.6, branching: 9, form: FeatureForm::Betula };
    let mut a = Tree::new(p).unwrap();
    let ia = a.insert_batch(dense(&data, 3), None, &no).unwrap();
    let mut b = Tree::new(p).unwrap();
    let mut ib = Vec::new();
    for chunk in data.chunks(3 * 137) {
        ib.extend(b.insert_batch(dense(chunk, 3), None, &no).unwrap());
    }
    assert_eq!(ia, ib);
    assert_eq!(a.leaf_entries(), b.leaf_entries());
}
