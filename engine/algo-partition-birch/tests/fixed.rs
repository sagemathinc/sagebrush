//! Fixed numbers for every public function and every output field. `cargo test` is all that runs
//! after the merge, so these hold the results in place without the Python programs.
//!
//! The tables are in `fixed_values/mod.rs`, made by `check/fixed_values.py`: EXACT (rational
//! arithmetic), RULE (SPEC section 1 in doubles, by a second program), SKLEARN (scikit-learn
//! 1.9.1). Numbers written in this file are worked out by hand from the rules of SPEC.md.
mod common;
mod fixed_values;
use al_l_birch::*;
use common::{dense, no};
use fixed_values::*;
use std::cell::Cell;
use FeatureForm::{Betula, Classic};

fn tree(threshold: f64, branching: usize, form: FeatureForm) -> Tree {
    Tree::new(Params { threshold, branching, form }).unwrap()
}

/// The tree in brackets; a leaf entry is its place in leaf order.
fn shape(t: &Tree, node: usize) -> String {
    let nd = &t.nodes()[node];
    if nd.leaf {
        let v: Vec<String> = nd.entries.iter().map(|e| t.resolve(e.link).unwrap().to_string()).collect();
        format!("[{}]", v.join(" "))
    } else {
        assert_eq!(nd.next_leaf, None);
        format!("({})", nd.entries.iter().map(|e| shape(t, e.link)).collect::<String>())
    }
}

fn inner<'a>(t: &'a Tree, node: usize, out: &mut Vec<&'a Cf>) {
    for e in t.nodes()[node].entries.iter().filter(|_| !t.nodes()[node].leaf) {
        out.push(&e.cf);
        inner(t, e.link, out);
    }
}

fn near(got: f64, want: f64, tol: f64, what: &str) {
    assert!((got - want).abs() <= tol, "{what}: {got:?}, expected {want:?}");
}

/// A feature against the exact one. BETULA: all to rounding level, `mean + low` to 1e-15.
/// Classic: S cancels (the data is near 1000), so 1e-8 there.
fn feature(cf: &Cf, form: FeatureForm, x: &Exact) {
    near(cf.n, x.n, 1e-14 * x.n, "n");
    for k in 0..2 {
        near(cf.mean[k], x.mean[k], if form == Betula { 1.5e-13 } else { 1e-12 }, "mean");
        if form == Betula {
            let low = cf.low.get(k).copied().unwrap_or(0.0);
            near((cf.mean[k] - x.mean[k]) + low, x.low[k], 2e-15, "mean + low");
        } else {
            near(cf.ls[k], x.ls[k], 1e-14 * x.ls[k].abs() + 1e-13, "LS");
        }
    }
    if form == Betula {
        near(cf.s, x.s, 1e-14 * x.s, "S");
        near(cf.radius(form), x.radius, 1e-14 * x.radius, "radius");
        assert!(cf.ls.is_empty());
    } else {
        near(cf.s, x.ss, 1e-14 * x.ss, "SS");
        near(cf.radius(form).powi(2), x.radius.powi(2), 1e-8, "radius^2");
        assert!(cf.low.is_empty());
    }
    near(cf.sum_sq_dev(form), x.s, if form == Betula { 1e-14 * x.s } else { 1e-7 }, "sum_sq_dev");
}

struct Want<'a> {
    shape: &'a str,
    threshold: f64,
    next_threshold: f64,
    absorbed: &'a [usize],
    nearest: &'a [usize],
    total: &'a Exact,
    leaves: &'a [Exact],
    inner: &'a [Exact],
    ward: [&'a [(usize, &'a [usize])]; 2],
    bits: &'a [([f64; 2], [f64; 2], f64, f64)],
}

macro_rules! want {
    ($s:ident $t:ident $n:ident $a:ident $l:ident $o:ident $e:ident $i:ident $w:ident $v:ident $b:ident) => {
        Want { shape: $s, threshold: $t, next_threshold: $n, absorbed: $a, nearest: $l, total: &$o, leaves: $e, inner: $i, ward: [$w, $v], bits: $b }
    };
}

fn compare(t: &Tree, ids: &[usize], w: &Want) {
    let form = t.params().form;
    assert_eq!(shape(t, t.root()), w.shape);
    assert_eq!(t.height(), 1 + w.shape.chars().take_while(|&c| c == '(').count());
    let count = |c| w.shape.chars().filter(|&x| x == c).count();
    assert_eq!(t.node_counts(), (count('['), count('(')));
    assert_eq!(t.nodes().len(), count('[') + count('('));
    assert_eq!((t.leaf_entry_count(), t.dim()), (w.leaves.len(), Some(2)));
    near(t.params().threshold, w.threshold, 1e-14 * w.threshold, "threshold");
    near(t.next_threshold(&no).unwrap(), w.next_threshold, 1e-14 * w.next_threshold, "next_threshold");

    // leaf entries, in the order of the chain that starts at first_leaf()
    let le = t.leaf_entries();
    let (mut chain, mut cur) = (Vec::new(), Some(t.first_leaf()));
    while let Some(i) = cur {
        assert!(t.nodes()[i].leaf);
        chain.extend(&t.nodes()[i].entries);
        cur = t.nodes()[i].next_leaf;
    }
    assert_eq!((le.len(), chain.len()), (w.leaves.len(), w.leaves.len()));
    for (k, ((e, c), x)) in le.iter().zip(chain).zip(w.leaves).enumerate() {
        feature(&c.cf, form, x);
        assert_eq!((e.id, e.n, &e.mean, &e.low), (c.link, c.cf.n, &c.cf.mean, &c.cf.low));
        assert_eq!((e.s, e.radius), (c.cf.sum_sq_dev(form), c.cf.radius(form)));
        if form == Betula {
            let (mean, low, s, radius) = &w.bits[k];
            assert_eq!((&e.mean[..], e.s, e.radius), (&mean[..], *s, *radius), "leaf entry {k}, last bits");
            assert_eq!(if e.low.is_empty() { &[0.0; 2][..] } else { &e.low }, &low[..], "leaf entry {k}, low part");
        }
    }
    let mut cfs = Vec::new();
    inner(t, t.root(), &mut cfs);
    assert_eq!(cfs.len(), w.inner.len());
    for (c, x) in cfs.into_iter().zip(w.inner) {
        feature(c, form, x);
    }
    let (n, mean, s) = t.root_feature().unwrap();
    near(n, w.total.n, 1e-14 * w.total.n, "total n");
    near(mean[0], w.total.mean[0], 1e-14, "total mean");
    near(mean[1], w.total.mean[1], 1e-12, "total mean");
    near(s, w.total.s, if form == Betula { 1e-14 * s } else { 1e-6 }, "total S");

    // labels
    let some = |v: &[usize]| v.iter().map(|&i| Some(i)).collect::<Vec<_>>();
    assert_eq!(t.resolve_all(ids).unwrap(), some(w.absorbed));
    assert_eq!(t.resolve(ids[7]), Some(w.absorbed[7]));
    assert_eq!(t.nearest_labels(dense(POINTS.as_flattened(), 2), &no).unwrap(), some(w.nearest));
    let means: Vec<f64> = w.leaves.iter().flat_map(|x| x.mean).collect();
    for (weighted, table) in [(false, w.ward[0]), (true, w.ward[1])] {
        let sizes: Vec<f64> = w.leaves.iter().map(|x| if weighted { x.n } else { 1.0 }).collect();
        for &(k, labels) in table {
            assert_eq!(t.global_labels(&Global::Ward { k, weighted }, &no).unwrap(), labels, "k {k}, weighted {weighted}");
            assert_eq!(ward_labels(&means, &sizes, 2, k, &no).unwrap(), labels, "ward_labels, k {k}");
        }
    }
}

const fn weighted() -> Want<'static> {
    want!(A_SHAPE A_THRESHOLD A_NEXT_THRESHOLD A_ABSORBED A_NEAREST A_TOTAL A_LEAVES A_INNER A_WARD_EQUAL A_WARD_WEIGHTED A_BITS)
}
const fn unweighted() -> Want<'static> {
    want!(U_SHAPE U_THRESHOLD U_NEXT_THRESHOLD U_ABSORBED U_NEAREST U_TOTAL U_LEAVES U_INNER U_WARD_EQUAL U_WARD_WEIGHTED U_BITS)
}
const fn rebuilt() -> Want<'static> {
    want!(R_SHAPE R_THRESHOLD R_NEXT_THRESHOLD R_ABSORBED R_NEAREST R_TOTAL R_LEAVES R_INNER R_WARD_EQUAL R_WARD_WEIGHTED R_BITS)
}
const fn limited() -> Want<'static> {
    want!(L_SHAPE L_THRESHOLD L_NEXT_THRESHOLD L_ABSORBED L_NEAREST L_TOTAL L_LEAVES L_INNER L_WARD_EQUAL L_WARD_WEIGHTED L_BITS)
}

#[test]
fn trees_of_45_points() {
    let points = dense(POINTS.as_flattened(), 2);
    for form in [Betula, Classic] {
        let mut t = tree(1.5, 3, form);
        let ids = t.insert_batch(points, Some(WEIGHTS), &no).unwrap();
        compare(&t, &ids, &weighted());
        t.rebuild(2.5, &no).unwrap();
        compare(&t, &ids, &rebuilt());

        let mut t = tree(1.5, 3, form);
        let ids = t.insert_batch(points, None, &no).unwrap();
        compare(&t, &ids, &unweighted());

        let mut t = tree(1.5, 3, form);
        let r = t.insert_batch_limited(points, Some(WEIGHTS), 6, &no).unwrap();
        assert_eq!(r.rebuilds, L_REBUILDS);
        compare(&t, &r.ids, &limited());
        // a limit that is never passed changes nothing
        let mut t = tree(1.5, 3, form);
        let r = t.insert_batch_limited(points, Some(WEIGHTS), 45, &no).unwrap();
        assert_eq!(r.rebuilds, A_REBUILDS);
        compare(&t, &r.ids, &weighted());
    }
}

#[test]
fn classic_form_against_scikit_learn() {
    let mut t = tree(1.5, 3, Classic);
    t.insert_batch(dense(POINTS.as_flattened(), 2), None, &no).unwrap();
    let le = t.leaf_entries();
    assert_eq!(le.len(), SKLEARN_LEAVES.len());
    for (e, (n, centroid, radius)) in le.iter().zip(SKLEARN_LEAVES) {
        // the centroids bit by bit; the radius cancels, and its scalar product is BLAS's there
        assert_eq!((e.n, &e.mean[..]), (*n, &centroid[..]));
        near(e.radius.powi(2), radius.powi(2), 1e-8, "radius^2");
    }
    let labels: Vec<usize> = t.nearest_labels(dense(POINTS.as_flattened(), 2), &no).unwrap().into_iter().flatten().collect();
    assert_eq!(labels, SKLEARN_LABELS);
}

/// By hand from SPEC section 1.
#[test]
fn features_by_hand() {
    let b = Cf::point(Betula, 2.0, &[3.0, 4.0]);
    assert_eq!(b, Cf { n: 2.0, mean: vec![3.0, 4.0], low: vec![], s: 0.0, ls: vec![] });
    let c = Cf::point(Classic, 2.0, &[3.0, 4.0]);
    assert_eq!(c, Cf { n: 2.0, mean: vec![3.0, 4.0], low: vec![], s: 50.0, ls: vec![6.0, 8.0] });
    assert_eq!((b.radius(Betula), b.sum_sq_dev(Betula), c.radius(Classic), c.sum_sq_dev(Classic)), (0.0, 0.0, 0.0, 0.0));
    let b = Cf { n: 4.0, mean: vec![1.0], low: vec![], s: 9.0, ls: vec![] };
    assert_eq!((b.radius(Betula), b.sum_sq_dev(Betula)), (1.5, 9.0));
    // SS/N - c^2 = 10/2 - 1 = 4
    let mut c = Cf { n: 2.0, mean: vec![1.0], low: vec![], s: 10.0, ls: vec![2.0] };
    assert_eq!((c.radius(Classic), c.sum_sq_dev(Classic)), (2.0, 8.0));
    c.s = 1.0; // negative after cancellation: reported as 0
    assert_eq!((c.radius(Classic), c.sum_sq_dev(Classic)), (0.0, 0.0));
}

/// Exact ties, by hand from SPEC section 2.
#[test]
fn ties_by_hand() {
    for form in [Betula, Classic] {
        // radius exactly T: absorbed. 0 is as near to -1 as to 1: the first entry takes it.
        let mut t = tree(0.5, 3, form);
        assert_eq!(t.insert_batch(dense(&[-1.0, 1.0, 0.0], 1), None, &no).unwrap(), [0, 1, 0]);
        assert_eq!(t.leaf_entries()[0].mean, [-0.5]);
        assert_eq!(t.leaf_entries()[0].radius, 0.5);
        // means -0.5 and 1: the point 0.25 is as near to both, the first label counts
        assert_eq!(t.nearest_labels(dense(&[0.25, 0.26], 1), &no).unwrap(), [Some(0), Some(1)]);
        // the corners of a square: both diagonals are farthest, 0-2 comes first; the corners 1
        // and 3 are as near to both seeds and go to the second half
        let mut t = tree(0.1, 3, form);
        let ids = t.insert_batch(dense(&[0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0], 2), None, &no).unwrap();
        assert_eq!(shape(&t, t.root()), "([0][1 2 3])");
        assert_eq!(t.resolve_all(&ids).unwrap(), [Some(0), Some(1), Some(2), Some(3)]);
        assert_eq!((t.height(), t.node_counts()), (2, (2, 1)));
    }
}

/// By hand from SPEC section 6: max(2T, smallest merged radius of two entries of one leaf).
#[test]
fn next_threshold_by_hand() {
    for form in [Betula, Classic] {
        let mut t = tree(1.0, 50, form);
        assert_eq!(t.next_threshold(&no).unwrap(), 2.0);
        t.insert_batch(dense(&[0.0, 10.0, 26.0], 1), None, &no).unwrap();
        assert_eq!(t.next_threshold(&no).unwrap(), 5.0);
        t.rebuild(4.0, &no).unwrap();
        assert_eq!(t.next_threshold(&no).unwrap(), 8.0);
        assert_eq!(tree(f64::MAX, 2, form).next_threshold(&no), Err(BirchError::Overflow));
    }
}

/// SPEC sections 3 and 4: the constants, and both sides of each limit.
#[test]
fn stated_limits() {
    assert_eq!(MAX_ROUNDS, 4096);
    assert_eq!((MAX_ABS, MIN_WEIGHT, MAX_WEIGHT, MAX_SIZE), (1e145, 1e-100, 1e100, 1e120));
    assert_eq!(Params::default(), Params { threshold: 0.5, branching: 50, form: Betula });
    assert!(!never());
    let one = |x: f64, w: f64| tree(1.0, 2, Betula).insert_batch(dense(&[x], 1), Some(&[w]), &no);
    for (x, w) in [(1e145, 1e100), (-1e145, 1e-100)] {
        assert_eq!(one(x, w), Ok(vec![0]));
    }
    assert_eq!(one(-1e145f64.next_up(), 1.0), Err(BirchError::OutOfRange { row: 0, col: 0 }));
    for w in [1e100f64.next_up(), 1e-100f64.next_down()] {
        assert_eq!(one(0.0, w), Err(BirchError::BadWeight { row: 0 }));
    }
    let size = |s: f64| ward_labels(&[0.0, 1.0], &[1.0, s], 1, 1, &no);
    assert_eq!(size(1e120), Ok(vec![0, 0]));
    assert_eq!(size(1e120f64.next_up()), Err(BirchError::BadWeight { row: 1 }));
    let wide = |cols| tree(1.0, 2, Betula).insert_batch(Points::Csr { indptr: &[0, 1], indices: &[0], data: &[1.0], rows: 1, cols }, None, &no);
    assert_eq!(wide(1_000_001), Ok(vec![0]));
    assert_eq!(wide(usize::MAX), Err(BirchError::TooLarge("columns".into())));
    let p = Points::Csr { indptr: &[0, 0, 0], indices: &[], data: &[], rows: 2, cols: 7 };
    assert_eq!((p.rows(), p.cols()), (2, 7));
    assert_eq!((dense(&[0.0; 6], 3).rows(), dense(&[0.0; 6], 3).cols()), (2, 3));
}

/// SPEC section 4: 16 d + 256 bytes per entry, 560 per node, 24 per id (64-bit addresses).
#[test]
#[cfg(target_pointer_width = "64")]
fn counted_bytes_by_hand() {
    let mut t = tree(0.1, 3, Betula);
    assert_eq!(t.counted_bytes(), 560);
    t.insert_batch(dense(&[0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0], 2), None, &no).unwrap();
    // three nodes, four leaf and two non-leaf entries, four ids
    let need = 3 * 560 + 6 * (16 * 2 + 256) + 4 * 24;
    assert_eq!(t.counted_bytes(), need);
    // the bound is met exactly, or missed by one byte
    for (bound, inserted) in [(need, 4), (need - 1, 3)] {
        let mut t = tree(0.1, 3, Betula);
        t.set_max_bytes(bound);
        let r = t.insert_batch(dense(&[0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0], 2), None, &no);
        assert_eq!(r.err(), if inserted == 4 { None } else { Some(BirchError::TreeFull { inserted }) });
        assert_eq!(t.leaf_entry_count(), inserted);
    }
}

/// SPEC section 3: `cancel` is asked before the first step and then after 256 steps or 2^23
/// coordinate differences; at every labelled point; at every step of the Ward chain.
#[test]
fn cancel_is_asked_as_stated() {
    let asked = Cell::new(0);
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let mut t = tree(1e9, 50, Betula);
    t.insert_batch(dense(&[1.0; 1000], 1), None, &count).unwrap(); // points 0, 256, 512, 768
    assert_eq!(asked.replace(0), 4);
    t.nearest_labels(dense(&[1.0; 30], 1), &count).unwrap();
    assert_eq!(asked.replace(0), 30);
    // d = 2^19, one entry: 2^19 differences for the first point, 2^20 for each later one, so
    // 2^23 are reached by point 9 (counted from 1) and again by point 17
    let (ip, d) = (vec![0usize; 21], 1 << 19);
    let mut t = tree(1e9, 50, Betula);
    t.insert_batch(Points::Csr { indptr: &ip, indices: &[], data: &[], rows: 20, cols: d }, None, &count).unwrap();
    assert_eq!(asked.replace(0), 3);
    // two points: one step to the neighbour, one back
    ward_labels(&[0.0, 1.0], &[1.0, 1.0], 1, 1, &count).unwrap();
    assert_eq!(asked.replace(0), 2);

    let stop = || true;
    let cancelled = |inserted| Some(BirchError::Cancelled { inserted });
    let mut t = tree(0.1, 3, Betula);
    t.insert_batch(dense(&[0.0, 1.0, 5.0, 9.0], 1), None, &no).unwrap();
    let before = t.leaf_entries();
    assert_eq!(t.insert_batch(dense(&[7.0], 1), None, &stop).err(), cancelled(0));
    assert_eq!(t.insert_batch_limited(dense(&[7.0], 1), None, 9, &stop).err(), cancelled(0));
    assert_eq!(t.rebuild(1.0, &stop).err(), cancelled(0));
    assert_eq!(t.next_threshold(&stop).err(), cancelled(0));
    assert_eq!(t.nearest_labels(dense(&[7.0], 1), &stop).err(), cancelled(0));
    for weighted in [false, true] {
        assert_eq!(t.global_labels(&Global::Ward { k: 2, weighted }, &stop).err(), cancelled(0));
    }
    assert_eq!(ward_labels(&[0.0, 1.0], &[1.0, 1.0], 1, 1, &stop).err(), cancelled(0));
    assert_eq!(t.leaf_entries(), before);
}

#[test]
fn global_labels_without_ward_and_unknown_ids() {
    let mut t = tree(0.1, 3, Betula);
    t.insert_batch(dense(&[0.0, 1.0, 5.0], 1), None, &no).unwrap();
    assert_eq!(t.global_labels(&Global::Identity, &no).unwrap(), [0, 1, 2]);
    assert_eq!(t.global_labels(&Global::Caller(vec![4, 4, 0]), &no).unwrap(), [4, 4, 0]);
    assert_eq!((t.resolve(2), t.resolve(3)), (Some(2), None));
    assert_eq!(t.resolve_all(&[3, 1]).unwrap(), [None, Some(1)]);
    // an empty tree
    let t = tree(0.1, 3, Betula);
    assert_eq!(t.global_labels(&Global::Ward { k: 2, weighted: true }, &no).unwrap(), Vec::<usize>::new());
    assert_eq!((t.height(), t.node_counts(), t.leaf_entry_count(), t.dim()), (1, (1, 0), 0, None));
    assert_eq!((t.resolve(0), t.root_feature()), (None, None));
}

#[test]
fn error_messages() {
    use BirchError::*;
    for (e, text) in [
        (BadThreshold, "threshold must be finite and > 0 (and not below the current one for a rebuild)"),
        (BadBranching, "branching factor must be >= 2"),
        (BadDimension, "dimension must be >= 1"),
        (DimensionMismatch { expected: 2, got: 3 }, "dimension 3 differs from the tree's 2"),
        (BadShape("x".into()), "bad shape: x"),
        (NonFinite { row: 1, col: 2 }, "non-finite value at row 1, column 2"),
        (OutOfRange { row: 1, col: 2 }, "value of absolute value > 1e145 at row 1, column 2"),
        (BadWeight { row: 4 }, "bad weight at row 4"),
        (BadLimit, "max_entries must be >= 1"),
        (BadLabels("x".into()), "bad labels: x"),
        (BadK, "k must be >= 1"),
        (TooLarge("x".into()), "too large: x"),
        (TreeFull { inserted: 5 }, "tree full after 5 points of the batch"),
        (Overflow, "a weight or sum of squares overflowed"),
        (Cancelled { inserted: 6 }, "cancelled after 6 points"),
        (Broken, "an earlier insertion was cut off in the middle of a point"),
        (Internal("x"), "internal error: x"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}
