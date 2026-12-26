//! Weights versus repeated points.
mod common;
use al_l_birch::*;
use common::*;

#[test]
fn weight_is_not_repetition_in_general() {
    // entry {0}; then x = 1 with weight 3, T = 0.45
    let p = Params { threshold: 0.45, branching: 50, form: FeatureForm::Betula };
    let mut a = Tree::new(p).unwrap();
    a.insert_batch(dense(&[0.0, 1.0], 1), Some(&[1.0, 3.0]), &no).unwrap();
    let mut b = Tree::new(p).unwrap();
    b.insert_batch(dense(&[0.0, 1.0, 1.0, 1.0], 1), None, &no).unwrap();
    // weighted: R = sqrt(3)/4 = 0.433 <= 0.45 merges; copies: R = 0.5 > 0.45 for the first copy
    assert_eq!(a.leaf_entry_count(), 1);
    assert_eq!(b.leaf_entry_count(), 2);
}

#[test]
fn weight_equals_consecutive_copies_in_a_single_leaf_with_small_t() {
    for seed in 0..20u64 {
        let mut r = Rng(seed);
        // distinct integer points (pairwise distance >= 1), consecutive runs of copies
        let mut distinct: Vec<i64> = (0..60).map(|_| r.int(-500, 500)).collect();
        distinct.sort();
        distinct.dedup();
        let mut order = distinct.clone();
        for i in (1..order.len()).rev() {
            let j = (r.next() % (i as u64 + 1)) as usize;
            order.swap(i, j);
        }
        let w: Vec<f64> = order.iter().map(|_| r.int(1, 4) as f64).collect();
        let total: f64 = w.iter().sum();
        // T below delta_min * sqrt(W - 1) / W with delta_min = 1
        let t = 0.5 * (total - 1.0).sqrt() / total;
        let p = Params { threshold: t, branching: 200, form: FeatureForm::Betula };
        let xs: Vec<f64> = order.iter().map(|&v| v as f64).collect();
        let mut a = Tree::new(p).unwrap();
        a.insert_batch(dense(&xs, 1), Some(&w), &no).unwrap();
        let mut rep = Vec::new();
        for (x, &k) in xs.iter().zip(&w) {
            for _ in 0..k as usize {
                rep.push(*x);
            }
        }
        let mut b = Tree::new(p).unwrap();
        b.insert_batch(dense(&rep, 1), None, &no).unwrap();
        assert_eq!(a.height(), 1);
        let (la, lb) = (a.leaf_entries(), b.leaf_entries());
        assert_eq!(la.len(), lb.len());
        for (x, y) in la.iter().zip(&lb) {
            assert_eq!((x.n, &x.mean, x.s), (y.n, &y.mean, y.s));
        }
    }
}

#[test]
fn a_far_point_of_tiny_weight_does_not_destroy_the_mean() {
    // exact mean 1 + 1e-21, exact radius sqrt(0.1); the order must not matter
    for (x, w) in [([1e20, 1.0], [1e-41, 1.0]), ([1.0, 1e20], [1.0, 1e-41])] {
        let mut t = Tree::new(Params { threshold: 0.5, branching: 50, form: FeatureForm::Betula }).unwrap();
        t.insert_batch(dense(&x, 1), Some(&w), &no).unwrap();
        let le = t.leaf_entries();
        assert_eq!(le.len(), 1);
        assert_eq!(le[0].mean, vec![1.0]);
        assert!((le[0].radius - 0.1f64.sqrt()).abs() < 1e-15);
    }
}
