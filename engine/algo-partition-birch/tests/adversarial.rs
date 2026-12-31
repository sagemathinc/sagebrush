//! Error cases and hostile data: every error is a value, nothing panics.
mod common;
use al_l_birch::*;
use common::*;

fn p(t: f64, b: usize) -> Params {
    Params { threshold: t, branching: b, form: FeatureForm::Betula }
}

#[test]
fn bad_parameters() {
    for t in [0.0, -1.0, f64::NAN, f64::INFINITY, -0.0, f64::NEG_INFINITY] {
        assert_eq!(Tree::new(p(t, 50)).err(), Some(BirchError::BadThreshold), "t = {t}");
    }
    for b in [0usize, 1] {
        assert_eq!(Tree::new(p(0.5, b)).err(), Some(BirchError::BadBranching));
    }
    assert!(Tree::new(p(f64::MIN_POSITIVE, 2)).is_ok());
    for b in [4096, 4097, usize::MAX] {
        assert!(Tree::new(p(f64::MAX, b)).is_ok());
    }
}

#[test]
fn bad_points_leave_the_tree_unchanged() {
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    t.insert_batch(dense(&[1.0, 2.0, 3.0, 4.0], 2), None, &no).unwrap();
    let before = t.leaf_entries();
    let cases: Vec<(Vec<f64>, usize, BirchError)> = vec![
        (vec![1.0, f64::NAN], 2, BirchError::NonFinite { row: 0, col: 1 }),
        (vec![0.0, 0.0, f64::INFINITY, 0.0], 2, BirchError::NonFinite { row: 1, col: 0 }),
        (vec![1.1e145, 0.0], 2, BirchError::OutOfRange { row: 0, col: 0 }),
        (vec![1.0, 2.0, 3.0], 3, BirchError::DimensionMismatch { expected: 2, got: 3 }),
    ];
    for (data, d, err) in cases {
        assert_eq!(t.insert_batch(dense(&data, d), None, &no).err(), Some(err));
    }
    // valid rows before a bad row are not inserted either
    assert!(t.insert_batch(dense(&[5.0, 5.0, f64::NAN, 1.0], 2), None, &no).is_err());
    assert_eq!(t.insert_batch(Points::Dense { data: &[1.0, 2.0, 3.0], rows: 2, cols: 2 }, None, &no).err().map(|e| matches!(e, BirchError::BadShape(_))), Some(true));
    assert!(matches!(t.insert_batch(Points::Dense { data: &[], rows: usize::MAX, cols: 2 }, None, &no), Err(BirchError::TooLarge(_))));
    assert_eq!(t.leaf_entries(), before);
}

#[test]
fn zero_columns_on_a_tree_with_a_dimension() {
    // SPEC section 4: BadDimension only while the tree has no dimension yet
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    t.insert_batch(Points::Dense { data: &[1.0, 2.0], rows: 1, cols: 2 }, None, &no).unwrap();
    let before = t.leaf_entries();
    for (rows, cols) in [(0, 0), (1, 0), (0, 1_000_001)] {
        let r = t.insert_batch(Points::Dense { data: &[], rows, cols }, None, &no);
        assert_eq!(r.err(), Some(BirchError::DimensionMismatch { expected: 2, got: cols }), "{rows} x {cols}");
    }
    assert_eq!(t.leaf_entries(), before);
}

#[test]
fn zero_dimension_and_empty_batch() {
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    assert_eq!(t.insert_batch(Points::Dense { data: &[], rows: 0, cols: 0 }, None, &no).err(), Some(BirchError::BadDimension));
    // empty batch is fine and does not fix d
    assert!(t.insert_batch(Points::Dense { data: &[], rows: 0, cols: 4 }, None, &no).unwrap().is_empty());
    assert_eq!(t.dim(), None);
    assert!(t.leaf_entries().is_empty());
    assert!(t.root_feature().is_none());
    assert_eq!(t.nearest_labels(dense(&[1.0, 2.0], 2), &no).unwrap(), vec![None]);
}

#[test]
fn bad_csr() {
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    let bad: Vec<(Vec<usize>, Vec<usize>, Vec<f64>)> = vec![
        (vec![0, 2, 1], vec![0, 1], vec![1.0, 2.0]),  // decreasing
        (vec![0, 1], vec![0, 1], vec![1.0, 2.0]),     // wrong indptr length for 2 rows
        (vec![1, 1, 2], vec![0, 1], vec![1.0, 2.0]),  // not starting at 0
        (vec![0, 1, 3], vec![0, 1], vec![1.0, 2.0]),  // end != nnz
        (vec![0, 2, 2], vec![1, 1], vec![1.0, 2.0]),  // repeated column
        (vec![0, 1, 2], vec![0, 5], vec![1.0, 2.0]),  // column >= d
        (vec![0, 1, 2], vec![0], vec![1.0, 2.0]),     // indices/data lengths differ
    ];
    for (ip, ix, vs) in bad {
        let r = t.insert_batch(Points::Csr { indptr: &ip, indices: &ix, data: &vs, rows: 2, cols: 3 }, None, &no);
        assert!(matches!(r, Err(BirchError::BadShape(_))), "{ip:?} {ix:?}: {r:?}");
    }
    // the first column that isn't there
    let r = t.insert_batch(Points::Csr { indptr: &[0, 1, 2], indices: &[0, 3], data: &[1.0, 2.0], rows: 2, cols: 3 }, None, &no);
    assert_eq!(r, Err(BirchError::BadShape("column 3 >= 3 in row 1".into())));
    let r = t.insert_batch(Points::Csr { indptr: &[0, 1, 2], indices: &[0, 2], data: &[1.0, f64::NAN], rows: 2, cols: 3 }, None, &no);
    assert_eq!(r.err(), Some(BirchError::NonFinite { row: 1, col: 2 }));
    assert!(t.leaf_entries().is_empty());
}

/// The values are looked through 2^22 at a time; here the bad one is in the third part.
#[test]
fn a_bad_value_in_long_data_has_its_place() {
    let (d, at) = (3, (1 << 23) + 5);
    let mut data = vec![1.0; 3 << 22];
    data[at] = f64::NAN;
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    assert_eq!(t.insert_batch(dense(&data, d), None, &no), Err(BirchError::NonFinite { row: at / d, col: at % d }));
}

#[test]
fn bad_weights_and_limits() {
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    let x = [1.0, 3.0];
    assert_eq!(t.insert_batch(dense(&x, 1), Some(&[1.0]), &no).err(), Some(BirchError::BadShape("1 weights for 2 rows".into())));
    for w in [0.0, -1.0, f64::NAN, f64::INFINITY, 1e101, 1e-101] {
        assert_eq!(t.insert_batch(dense(&x, 1), Some(&[1.0, w]), &no).err(), Some(BirchError::BadWeight { row: 1 }), "w = {w}");
    }
    assert_eq!(t.insert_batch_limited(dense(&x, 1), None, 0, &no).err(), Some(BirchError::BadLimit));
    t.insert_batch(dense(&x, 1), None, &no).unwrap();
    assert_eq!(t.rebuild(0.4, &no).err(), Some(BirchError::BadThreshold));
    assert_eq!(t.rebuild(f64::NAN, &no).err(), Some(BirchError::BadThreshold));
    assert_eq!(t.global_labels(&Global::Ward { k: 0, weighted: false }, &no).err(), Some(BirchError::BadK));
    assert!(matches!(t.global_labels(&Global::Caller(vec![0]), &no), Err(BirchError::BadLabels(_))));
    assert_eq!(t.global_labels(&Global::Caller(vec![7, 9]), &no).unwrap(), vec![7, 9]);
}

#[test]
fn extreme_weights_and_values_stay_finite() {
    let mut t = Tree::new(p(1e300, 2)).unwrap();
    let data = [1e50, -1e50, 1e50, -1e50, -1e50, 1e50];
    t.insert_batch(dense(&data, 2), Some(&[1e100, 1e-100, 1e100]), &no).unwrap();
    let (n, m, s) = t.root_feature().unwrap();
    assert!(n.is_finite() && s.is_finite() && m.iter().all(|v| v.is_finite()));
    let mut t = Tree::new(p(f64::MIN_POSITIVE, 2)).unwrap();
    let data = [5e-324, 0.0, 1e-323, 0.0, 5e-324, 0.0];
    let ids = t.insert_batch(dense(&data, 2), None, &no).unwrap();
    assert_eq!(ids.len(), 3);
}

#[test]
fn all_identical_points_and_b2_deep_trees() {
    for b in [2usize, 3, 4096] {
        let mut t = Tree::new(p(1e-12, b)).unwrap();
        let data = vec![3.25; 2000];
        t.insert_batch(dense(&data, 2), None, &no).unwrap();
        assert_eq!(t.leaf_entry_count(), 1);
    }
    // B = 2, distinct points, tiny T: deep tree, all invariants
    let mut r = Rng(3);
    let pts: Vec<Vec<i64>> = (0..3000).map(|_| vec![r.int(-100000, 100000), r.int(-100000, 100000)]).collect();
    let data = flat_f64(&pts);
    let mut t = Tree::new(p(1e-6, 2)).unwrap();
    let ids = t.insert_batch(dense(&data, 2), None, &no).unwrap();
    println!("B=2, 3000 distinct points: height {}", t.height());
    assert!(t.height() < 64);
    check_tree_exact(&t, &pts, &vec![1; pts.len()], &ids, 1e-9).unwrap();
}

#[test]
fn badly_scaled_columns() {
    // one column ~1e-30, one ~1e30: no panic, structure intact, totals right
    let mut r = Rng(4);
    let mut data = Vec::new();
    for _ in 0..3000 {
        data.push(r.normal() * 1e-30);
        data.push(r.normal() * 1e30);
    }
    let mut t = Tree::new(p(1e29, 5)).unwrap();
    t.insert_batch(dense(&data, 2), None, &no).unwrap();
    let (n, _, _) = t.root_feature().unwrap();
    assert_eq!(n, 3000.0);
    let le = t.leaf_entries();
    assert!(le.iter().all(|e| e.n < 2.0 || e.radius <= 1e29 * (1.0 + 1e-12)));
}

#[test]
fn collinear_and_high_dimensional() {
    let mut r = Rng(9);
    let d = 100;
    let mut data = Vec::new();
    for i in 0..2000 {
        let s = i as f64 * 0.01;
        for k in 0..d {
            data.push(s * (k as f64 + 1.0) + r.normal() * 1e-3);
        }
    }
    let mut t = Tree::new(p(0.05, 20)).unwrap();
    t.insert_batch(dense(&data, d), None, &no).unwrap();
    let total: f64 = t.leaf_entries().iter().map(|e| e.n).sum();
    assert_eq!(total, 2000.0);
}

#[test]
fn wide_sparse_input_is_bounded() {
    // 1e6 columns, a few non-zeros: 16 MB are counted per entry. Three leaf entries fit in
    // 70 MB; the fourth splits the leaf, which needs two non-leaf entries as well.
    let mut t = Tree::new(p(1e-3, 3)).unwrap();
    t.set_max_bytes(70_000_000);
    let ip: Vec<usize> = (0..=20).collect();
    let ix: Vec<usize> = (0..20).map(|i| i * 50_000).collect();
    let vs = vec![1.0; 20];
    let pts = Points::Csr { indptr: &ip, indices: &ix, data: &vs, rows: 20, cols: 1_000_000 };
    assert_eq!(t.insert_batch(pts, None, &no).err(), Some(BirchError::TreeFull { inserted: 3 }));
    assert_eq!(t.root_feature().unwrap().0, 3.0);
}

#[test]
fn threshold_extremes_reach_one_entry_under_a_limit() {
    // smallest and tiny T with far apart points: the rounds stay under the cap
    for t0 in [5e-324, 1e-200] {
        let mut t = Tree::new(p(t0, 2)).unwrap();
        let data = [0.0, 1e50, -1e50, 1.0, 1e-300, 7.0];
        t.insert_batch_limited(dense(&data, 1), None, 1, &no).unwrap();
        assert_eq!(t.leaf_entry_count(), 1);
        assert_eq!(t.root_feature().unwrap().0, 6.0);
    }
}

/// Bytes really held by the tree's vectors (without allocator overhead), from outside.
fn held_bytes(t: &Tree, ids: usize) -> u64 {
    let mut b = std::mem::size_of_val(t.nodes()) + 8 * ids;
    for nd in t.nodes() {
        b += nd.entries.capacity() * std::mem::size_of::<Entry>();
        b += nd.entries.iter().map(|e| 8 * (e.cf.mean.capacity() + e.cf.low.capacity() + e.cf.ls.capacity())).sum::<usize>();
    }
    b as u64
}

#[test]
fn memory_bound_counts_non_leaf_entries() {
    // Uniform points in [0,1]^100 with B = 2: the height is about n and there are about n^2/2
    // nodes. The leaf entries alone (at most 0.4 MB here) would never reach the bound.
    let (n, d) = (500, 100);
    let mut r = Rng(5);
    let data: Vec<f64> = (0..n * d).map(|_| r.unif()).collect();
    let bound = 64 << 20;
    let mut t = Tree::new(p(0.5, 2)).unwrap();
    t.set_max_bytes(bound);
    let Err(BirchError::TreeFull { inserted }) = t.insert_batch(dense(&data, d), None, &no) else { panic!("no TreeFull") };
    assert!(inserted > 100 && inserted < n);
    assert!(t.counted_bytes() <= bound && t.counted_bytes() > bound * 9 / 10);
    assert!(held_bytes(&t, inserted) <= t.counted_bytes());
    assert!(t.nodes().len() > 20 * inserted, "{} nodes for {inserted} points", t.nodes().len());
    // the tree holds exactly the first `inserted` points
    let mut u = Tree::new(p(0.5, 2)).unwrap();
    u.insert_batch(dense(&data[..inserted * d], d), None, &no).unwrap();
    assert_eq!(t.leaf_entries(), u.leaf_entries());
    assert_eq!(t.node_counts(), u.node_counts());
    // a cancelled or refused step does not stop later points that need no memory
    t.insert_batch(dense(&data[..d], d), None, &no).unwrap();
}

#[test]
fn counted_bytes_bound_the_held_bytes() {
    for form in [FeatureForm::Betula, FeatureForm::Classic] {
        for (d, b, t0) in [(1usize, 2usize, 1e-9), (1, 50, 1e-9), (3, 7, 0.3), (20, 3, 1.0), (40, 300, 1e-9)] {
            let mut r = Rng(17);
            let data: Vec<f64> = (0..3000 * d).map(|_| r.normal()).collect();
            let mut t = Tree::new(Params { threshold: t0, branching: b, form }).unwrap();
            let ids = t.insert_batch(dense(&data, d), None, &no).unwrap();
            let made = ids.iter().max().unwrap() + 1;
            let (held, counted) = (held_bytes(&t, made), t.counted_bytes());
            assert!(held <= counted && counted <= 6 * held, "d {d} B {b}: held {held}, counted {counted}");
            t.rebuild(2.0 * t0, &no).unwrap();
            assert!(held_bytes(&t, made) <= t.counted_bytes());
        }
    }
}

#[test]
fn a_full_tree_still_absorbs() {
    let mut t = Tree::new(p(0.5, 3)).unwrap();
    t.insert_batch(dense(&[1.0], 1), None, &no).unwrap();
    t.set_max_bytes(t.counted_bytes());
    t.insert_batch(dense(&[1.0, 1.25, 1.0], 1), None, &no).unwrap();
    assert_eq!(t.insert_batch(dense(&[1.0, 9.0], 1), None, &no).err(), Some(BirchError::TreeFull { inserted: 1 }));
    assert_eq!(t.root_feature().unwrap().0, 5.0);
}

#[test]
fn cancel_is_asked_by_work_done() {
    // One-hot rows, B = 100, d = 2000: from point 101 on nearly every insertion splits the root
    // leaf or a node on its path, 1e7 differences each. So nearly every one must ask first.
    let (n, d) = (300, 2000);
    let ip: Vec<usize> = (0..=n).collect();
    let ix: Vec<usize> = (0..n).collect();
    let vs = vec![1.0; n];
    let pts = Points::Csr { indptr: &ip, indices: &ix, data: &vs, rows: n, cols: d };
    let polls = std::cell::Cell::new(0usize);
    let count = || {
        polls.set(polls.get() + 1);
        false
    };
    let mut t = Tree::new(p(0.5, 100)).unwrap();
    t.insert_batch(pts, None, &count).unwrap();
    assert!(polls.get() >= 190, "{} polls in the insertion", polls.get());
    polls.set(0);
    t.rebuild(0.6, &count).unwrap();
    assert!(polls.get() >= 100, "{} polls in the rebuild", polls.get());
    // the search for the next threshold can be cancelled too
    assert_eq!(t.next_threshold(&|| true).err(), Some(BirchError::Cancelled { inserted: 0 }));
}
