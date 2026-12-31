//! The built-in Ward step against a brute-force greedy Ward.
mod common;
use al_l_birch::*;
use common::*;

fn canon(l: &[usize]) -> Vec<usize> {
    let mut map = std::collections::HashMap::new();
    l.iter().map(|x| { let k = map.len(); *map.entry(*x).or_insert(k) }).collect()
}

fn greedy(means: &[Vec<f64>], sizes: &[f64], k: usize) -> Vec<usize> {
    let mut cl: Vec<(Vec<usize>, Vec<f64>, f64)> = means.iter().zip(sizes).enumerate().map(|(i, (m, &s))| (vec![i], m.clone(), s)).collect();
    while cl.len() > k {
        let mut best = (f64::INFINITY, 0, 0);
        for a in 0..cl.len() {
            for b in a + 1..cl.len() {
                let d2: f64 = cl[a].1.iter().zip(&cl[b].1).map(|(x, y)| (x - y).powi(2)).sum();
                let v = cl[a].2 * cl[b].2 / (cl[a].2 + cl[b].2) * d2;
                if v < best.0 {
                    best = (v, a, b);
                }
            }
        }
        let (_, a, b) = best;
        let cb = cl.remove(b);
        let ca = &mut cl[a];
        let n = ca.2 + cb.2;
        ca.1 = ca.1.iter().zip(&cb.1).map(|(x, y)| (x * ca.2 + y * cb.2) / n).collect();
        ca.2 = n;
        ca.0.extend(cb.0);
    }
    let mut lab = vec![0; means.len()];
    for (j, c) in cl.iter().enumerate() {
        for &i in &c.0 {
            lab[i] = j;
        }
    }
    canon(&lab)
}

#[test]
fn ward_matches_greedy() {
    let mut cases = 0;
    for seed in 0..30u64 {
        let mut r = Rng(seed);
        let m = 5 + (seed as usize * 7) % 60;
        let d = 1 + seed as usize % 3;
        let means: Vec<Vec<f64>> = (0..m).map(|_| (0..d).map(|_| r.normal() * 4.0).collect()).collect();
        let sizes: Vec<f64> = (0..m).map(|_| r.int(1, 20) as f64).collect();
        let flat: Vec<f64> = means.iter().flatten().cloned().collect();
        for weighted in [false, true] {
            let sz = if weighted { sizes.clone() } else { vec![1.0; m] };
            for k in [1usize, 2, 3, m / 2 + 1, m - 1, m, m + 5] {
                let got = ward_labels(&flat, &sz, d, k, &no).unwrap();
                let want = if k >= m { (0..m).collect() } else { greedy(&means, &sz, k) };
                assert_eq!(got, want, "seed {seed} m {m} k {k} weighted {weighted}");
                cases += 1;
            }
        }
    }
    println!("ward cases: {cases}");
}

#[test]
fn ward_through_the_tree() {
    let mut r = Rng(77);
    let mut data = Vec::new();
    for c in 0..4 {
        for _ in 0..300 {
            data.push(c as f64 * 20.0 + r.normal());
            data.push(r.normal());
        }
    }
    let mut t = Tree::new(Params { threshold: 0.8, branching: 10, form: FeatureForm::Betula }).unwrap();
    t.insert_batch(dense(&data, 2), None, &no).unwrap();
    for weighted in [false, true] {
        let g = t.global_labels(&Global::Ward { k: 4, weighted }, &no).unwrap();
        let lab = t.nearest_labels(dense(&data, 2), &no).unwrap();
        // each true cluster gets one label, all four distinct
        let mut seen = Vec::new();
        for c in 0..4 {
            let l: std::collections::BTreeSet<usize> = (c * 300..(c + 1) * 300).map(|i| g[lab[i].unwrap()]).collect();
            assert_eq!(l.len(), 1);
            seen.push(*l.iter().next().unwrap());
        }
        seen.sort();
        seen.dedup();
        assert_eq!(seen.len(), 4);
    }
    assert_eq!(t.global_labels(&Global::Identity, &no).unwrap(), (0..t.leaf_entry_count()).collect::<Vec<_>>());
}

/// Lattices, duplicates and thirds: exact ties everywhere, so rounding decides. The result
/// must still be a partition into exactly k classes, and no internal error may appear.
#[test]
fn ward_with_ties_gives_exactly_k_classes() {
    let mut cases = 0;
    for seed in 0..600u64 {
        let mut r = Rng(5000 + seed);
        let m = 3 + (seed as usize * 13) % 120;
        let d = 1 + seed as usize % 3;
        let step = [1.0, 1.0 / 3.0, 0.1, 1e8 + 1.0 / 3.0][seed as usize % 4];
        let side = 1 + r.int(0, 5);
        let flat: Vec<f64> = (0..m * d).map(|_| r.int(0, side) as f64 * step + 0.7).collect();
        let sizes: Vec<f64> = (0..m).map(|_| r.int(1, 1 + (seed % 3) as i64) as f64).collect();
        for k in [1usize, 2, m / 2 + 1, m - 1] {
            let l = ward_labels(&flat, &sizes, d, k, &no).unwrap_or_else(|e| panic!("seed {seed} m {m} k {k}: {e}"));
            assert_eq!(l.iter().max().map(|x| x + 1), Some(k), "seed {seed} m {m} k {k}");
            assert_eq!(canon(&l), l);
            cases += 1;
        }
    }
    assert_eq!(cases, 2400);
}

#[test]
fn ward_labels_refuses_bad_values() {
    let one = [1.0; 4];
    let f = |m: &[f64], s: &[f64], k| ward_labels(m, s, 1, k, &no).err();
    for k in [2, 4] {
        assert_eq!(f(&[0.0, f64::NAN, 1.0, 5.0], &one, k), Some(BirchError::NonFinite { row: 1, col: 0 }));
        assert_eq!(f(&[0.0, f64::INFINITY, 1.0, 5.0], &one, k), Some(BirchError::NonFinite { row: 1, col: 0 }));
        assert_eq!(f(&[0.0, 1.0, 1e200, -1e200], &one, k), Some(BirchError::OutOfRange { row: 2, col: 0 }));
        for bad in [0.0, -1.0, f64::NAN, f64::INFINITY, 1e-101, 1e121] {
            assert_eq!(f(&[0.0, 0.1, 9.0, 9.1], &[1.0, 1.0, bad, 1.0], k), Some(BirchError::BadWeight { row: 2 }), "{bad}");
        }
    }
    // the place in rows of two
    let g = |x| ward_labels(&[0.0, 1.0, 2.0, 3.0, 4.0, x], &[1.0; 3], 2, 2, &no).err();
    assert_eq!(g(f64::NAN), Some(BirchError::NonFinite { row: 2, col: 1 }));
    assert_eq!(g(1e200), Some(BirchError::OutOfRange { row: 2, col: 1 }));
    assert_eq!(f(&[0.0, 1.0, 2.0, 3.0], &one, 0), Some(BirchError::BadK));
    assert_eq!(ward_labels(&[0.0, 0.1, 9.0, 9.1], &one, 1, 2, &no).unwrap(), vec![0, 0, 1, 1]);
    // the ends of the ranges
    assert_eq!(ward_labels(&[-1e50, 1e50, 1e50], &[1e120, 1e-100, 1e120], 1, 2, &no).unwrap(), vec![0, 1, 1]);
}

/// Integer points moved by 1e15, where doubles are 1/8 apart: a centre rounded to double after
/// every merge picks other merges. The partition must be that of the unmoved points.
#[test]
fn ward_centres_do_not_drift_far_from_zero() {
    let mut differ = 0;
    for seed in 0..40u64 {
        let mut r = Rng(900 + seed);
        let (m, d) = (200, 2);
        let base: Vec<f64> = (0..m * d).map(|_| r.int(0, 300) as f64).collect();
        let moved: Vec<f64> = base.iter().map(|v| v + 1e15).collect();
        let sizes: Vec<f64> = (0..m).map(|_| r.int(1, 1000) as f64).collect();
        for k in [2, 3, 5, 10, 20, 40] {
            let a = ward_labels(&base, &sizes, d, k, &no).unwrap();
            let b = ward_labels(&moved, &sizes, d, k, &no).unwrap();
            differ += (a != b) as usize;
        }
    }
    assert_eq!(differ, 0, "of 240 partitions");
}

#[test]
fn the_low_parts_count() {
    // equal gaps in the means, which are whole even numbers here; the low parts make one of them the smaller
    let means = [1e16, 1e16 + 2.0, 1e16 + 4.0];
    assert_eq!(ward_labels_low(means.to_vec(), vec![0.0, 0.9, -0.9], &[1.0; 3], 1, 2, &no), Ok(vec![0, 1, 1]));
    assert_eq!(ward_labels_low(means.to_vec(), vec![0.9, -0.9, 0.9], &[1.0; 3], 1, 2, &no), Ok(vec![0, 0, 1]));
    assert!(matches!(ward_labels_low(vec![0.0], vec![], &[1.0], 1, 1, &no), Err(BirchError::BadShape(_))));
}
