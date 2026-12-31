//! What a caller that keeps the tree between batches relies on, a branching factor without a limit, and the ends of the
//! arithmetic.
mod common;
use al_l_birch::*;
use common::*;
use std::cell::Cell;

fn new(t: f64, b: usize) -> Tree {
    Tree::new(Params { threshold: t, branching: b, form: FeatureForm::Betula }).unwrap()
}

/// Everything later insertions compute with, the leaves in their order.
fn bits(t: &Tree) -> Vec<u64> {
    let p = t.to_parts(&no).unwrap();
    let floats = [p.n, p.s, p.mean, p.low].concat();
    p.counts.iter().chain(&p.links).map(|&x| x as u64).chain(floats.iter().map(|x| x.to_bits())).collect()
}

#[test]
fn batches_with_the_parts_between_give_the_same_tree() {
    let mut r = Rng(11);
    for (d, b, t0, shift) in [(1usize, 2usize, 1e-9, 0.0), (2, 3, 0.2, 1e12), (3, 7, 0.3, 0.0), (5, 50, 1e-9, 1e6), (2, 300, 0.01, 0.0), (1, 4, 1e9, 0.0)] {
        let data: Vec<f64> = (0..900 * d).map(|_| shift + if d == 2 { r.normal() } else { r.int(-40, 40) as f64 }).collect();
        let mut whole = new(t0, b);
        whole.insert_batch(dense(&data, d), None, &no).unwrap();
        let mut t = new(t0, b);
        for batch in data.chunks(97 * d) {
            let p = t.to_parts(&no).unwrap();
            t = Tree::from_parts(t.params(), &p, &no).unwrap();
            t.insert_batch(dense(batch, d), None, &no).unwrap();
        }
        assert_eq!(t.height(), whole.height());
        assert_eq!(t.leaf_entry_count(), whole.leaf_entry_count());
        assert_eq!(t.node_counts(), whole.node_counts());
        assert_eq!(t.counted_bytes(), whole.counted_bytes());
        // (non-leaf nodes are numbered by when they were made: once through the parts, and they agree)
        let again = |t: &Tree| bits(&Tree::from_parts(t.params(), &t.to_parts(&no).unwrap(), &no).unwrap());
        assert_eq!(leaves(&t), leaves(&whole));
        assert_eq!(walk(&t, t.root()), walk(&whole, whole.root()));
        assert_eq!(again(&t), bits(&t));
        // the first entries are the leaf entries, and `nearest_means` of them is `nearest_labels`
        let (p, le) = (t.to_parts(&no).unwrap(), t.leaf_entries());
        let m = le.len();
        assert_eq!(p.mean[..m * d], le.iter().flat_map(|e| e.mean.clone()).collect::<Vec<_>>()[..]);
        assert_eq!(p.n[..m], le.iter().map(|e| e.n).collect::<Vec<_>>()[..]);
        assert_eq!(nearest_means(dense(&data, d), &p.mean[..m * d], &p.low[..m * d], &no), t.nearest_labels(dense(&data, d), &no));
    }
}

fn leaves(t: &Tree) -> Vec<(f64, Vec<f64>, f64)> {
    t.leaf_entries().into_iter().map(|e| (e.n, e.mean, e.s)).collect()
}

/// The tree below a node, without the nodes' numbers.
fn walk(t: &Tree, i: usize) -> Vec<u64> {
    let mut out = vec![t.nodes()[i].entries.len() as u64];
    for e in &t.nodes()[i].entries {
        out.extend([e.cf.n.to_bits(), e.cf.s.to_bits()]);
        out.extend(e.cf.mean.iter().map(|x| x.to_bits()));
        // (no low part is a low part of zeros)
        out.extend((0..e.cf.mean.len()).map(|k| (e.cf.low.get(k).copied().unwrap_or(0.0) + 0.0).to_bits()));
        if !t.nodes()[i].leaf {
            out.extend(walk(t, e.link));
        }
    }
    out
}

#[test]
fn parts_that_are_no_tree_are_refused() {
    let mut t = new(0.1, 2);
    assert_eq!(t.to_parts(&no).unwrap(), Parts::default());
    assert_eq!(Tree::from_parts(t.params(), &Parts::default(), &no).unwrap().leaf_entry_count(), 0);
    t.insert_batch(dense(&(0..9).map(f64::from).collect::<Vec<_>>(), 1), None, &no).unwrap();
    let good = t.to_parts(&no).unwrap();
    assert!(Tree::from_parts(t.params(), &good, &no).is_ok());
    let last = good.links.len() - 1;
    let spoil: [&dyn Fn(&mut Parts); 9] = [
        &|p| p.dim = 0,
        &|p| p.dim = 2,
        &|p| p.leaves = 0,
        &|p| p.leaves = p.counts.len() + 1,
        &|p| p.counts[0] += 1,
        &|p| p.links[0] = p.links[1],
        &|p| p.links[0] = u32::MAX,
        &|p| p.links[last] = p.counts.len() as u32 - 1,
        &|p| p.low.truncate(1),
    ];
    for (i, f) in spoil.iter().enumerate() {
        let mut p = good.clone();
        f(&mut p);
        assert!(matches!(Tree::from_parts(t.params(), &p, &no), Err(BirchError::Internal(_))), "{i}");
    }
}

/// Six points in 2^20 columns: 6 x 2^20 numbers go into the parts, and more come out of them.
#[test]
fn the_way_to_parts_and_back_is_cancelled() {
    let mut t = new(1e-3, 9);
    let points = Points::Csr { indptr: &[0, 1, 2, 3, 4, 5, 6], indices: &[0, 1, 2, 3, 4, 5], data: &[1.0; 6], rows: 6, cols: 1 << 20 };
    t.insert_batch(points, None, &no).unwrap();
    let p = t.to_parts(&no).unwrap();
    assert_eq!(p.n, [1.0; 6]);
    assert_eq!(t.to_parts(&|| true), Err(BirchError::Cancelled { inserted: 0 }));
    assert_eq!(Tree::from_parts(t.params(), &p, &|| true).err(), Some(BirchError::Cancelled { inserted: 0 }));
}

#[test]
fn a_long_split_is_cancelled_and_the_tree_says_so() {
    // B = 5000 (no limit of ours), d = 40: the first split takes 5e8 differences, the insertions before it are asked about
    // on their own
    let (b, d) = (5000usize, 40usize);
    let mut r = Rng(3);
    let data: Vec<f64> = (0..(b + 1) * d).map(|_| r.normal()).collect();
    let (before, last) = data.split_at(b * d);
    let mut t = new(1e-9, b);
    t.insert_batch(dense(before, d), None, &no).unwrap();
    let asked = Cell::new(0usize);
    // (the first question comes before the point)
    let r = t.clone().insert_batch(dense(last, d), None, &|| {
        asked.set(asked.get() + 1);
        false
    });
    assert_eq!(r, Ok(vec![b]));
    assert!(asked.get() > 50, "{}", asked.get());
    asked.set(0);
    let r = t.insert_batch(dense(last, d), None, &|| {
        asked.set(asked.get() + 1);
        asked.get() == 5
    });
    assert_eq!((r, asked.get()), (Err(BirchError::Cancelled { inserted: 0 }), 5));
    assert_eq!(t.insert_batch(dense(last, d), None, &no), Err(BirchError::Broken));
    assert_eq!(t.rebuild(1.0, &no), Err(BirchError::Broken));
    assert_eq!(t.next_threshold(&no), Err(BirchError::Broken));
    assert_eq!(t.to_parts(&no), Err(BirchError::Broken));
}

#[test]
fn the_check_of_a_batch_is_cancelled() {
    let data = vec![1.0; 1 << 23];
    let mut t = new(1.0, 50);
    assert_eq!(t.insert_batch(dense(&data, 1), None, &|| true), Err(BirchError::Cancelled { inserted: 0 }));
    assert_eq!(t.dim(), None);
}

#[test]
fn the_ends_of_the_arithmetic() {
    // at the largest coordinates: two groups at 1e145 and -1e145, 1e143 wide
    let data = [1e145, -1e145, 0.99e145, -0.99e145, 0.995e145, -0.995e145];
    let mut t = new(1e143, 2);
    t.insert_batch(dense(&data, 1), None, &no).unwrap();
    let le = t.leaf_entries();
    assert_eq!(le.iter().map(|e| e.n).collect::<Vec<_>>(), [3.0, 3.0]);
    assert!(le.iter().all(|e| (e.radius / 1e145 - (0.00005f64 / 3.0).sqrt()).abs() < 1e-9), "{le:?}");
    // weights that make the sum of squares infinite: an error, no wrong tree
    let mut t = new(1e145, 2);
    assert_eq!(t.insert_batch(dense(&[1e145, 0.9e145], 1), Some(&[1e100, 1e100]), &no), Err(BirchError::Overflow));
    assert_eq!(t.insert_batch(dense(&[1.0], 1), None, &no), Err(BirchError::Broken));
    // three points of weight 1.2e20 at -1e144, 0 and 1e144: their sum of squares is 2.4e308, their weight is finite
    let mut t = new(1.0, 3);
    let r = t.insert_batch(dense(&[-1e144, 0.0, 1e144, 5e144], 1), Some(&[1.2e20, 1.2e20, 1.2e20, 1.0]), &no);
    assert_eq!(r, Err(BirchError::Overflow));
    // and so in the Ward step
    assert_eq!(ward_labels(&[1e145, -1e145, 0.0], &[1e120; 3], 1, 2, &no), Err(BirchError::Overflow));
    assert_eq!(ward_labels(&[1e145, -1e145, 0.9e145], &[1.0; 3], 1, 2, &no), Ok(vec![0, 1, 0]));
}
