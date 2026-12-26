//! Tree invariants after every insertion, recomputed exactly from integer points.
mod common;
use al_l_birch::*;
use common::*;

fn run(seed: u64, n: usize, d: usize, range: i64, t: f64, b: usize, weighted: bool) {
    let mut r = Rng(seed);
    let mut tree = Tree::new(Params { threshold: t, branching: b, form: FeatureForm::Betula }).unwrap();
    let mut pts = Vec::new();
    let mut ws = Vec::new();
    let mut ids = Vec::new();
    for _ in 0..n {
        let x: Vec<i64> = (0..d).map(|_| r.int(-range, range)).collect();
        let w = if weighted { r.int(1, 5) } else { 1 };
        let xf: Vec<f64> = x.iter().map(|&v| v as f64).collect();
        let wf = [w as f64];
        let got = tree.insert_batch(dense(&xf, d), if weighted { Some(&wf) } else { None }, &no).unwrap();
        pts.push(x);
        ws.push(w);
        ids.extend(got);
        check_tree_exact(&tree, &pts, &ws, &ids, 1e-9).unwrap_or_else(|e| panic!("seed {seed} after {} points: {e}", pts.len()));
    }
}

#[test]
fn invariants_every_insertion() {
    let mut cases = 0;
    for seed in 0..12u64 {
        for &(b, t) in &[(2usize, 1.0f64), (3, 2.5), (5, 4.0), (8, 0.3)] {
            let d = 1 + (seed as usize % 4);
            run(seed * 31 + b as u64, 160, d, 12, t, b, seed % 3 == 0);
            cases += 1;
        }
    }
    assert_eq!(cases, 48);
}

#[test]
fn invariants_with_duplicates_and_ties() {
    // tiny integer range: many duplicates and exact distance ties
    for seed in 0..8u64 {
        run(1000 + seed, 200, 2, 2, 0.7, 3, false);
        run(2000 + seed, 200, 1, 1, 0.1, 2, false);
    }
}

#[test]
fn leaf_order_matches_chain_and_counts() {
    let mut r = Rng(7);
    let d = 3;
    let data: Vec<f64> = (0..3000).map(|_| r.normal() * 5.0).collect();
    let mut tree = Tree::new(Params { threshold: 0.6, branching: 6, form: FeatureForm::Betula }).unwrap();
    let ids = tree.insert_batch(dense(&data, d), None, &no).unwrap();
    let le = tree.leaf_entries();
    assert_eq!(le.len(), tree.leaf_entry_count());
    let total: f64 = le.iter().map(|e| e.n).sum();
    assert_eq!(total, 1000.0);
    let res = tree.resolve_all(&ids).unwrap();
    let mut cnt = vec![0.0; le.len()];
    for x in res {
        cnt[x.unwrap()] += 1.0;
    }
    for (c, e) in cnt.iter().zip(&le) {
        assert_eq!(*c, e.n);
    }
    let (lc, ic) = tree.node_counts();
    assert!(lc >= 1 && tree.height() >= 2 && ic >= 1);
}
