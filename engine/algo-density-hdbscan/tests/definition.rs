//! Against the definitions, with ties, duplicates and all settings.
mod common;
use common::*;
use hdbscan::*;
use hdbscan_check as ck;

const METRICS: [Metric; 5] = [Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(3.0), Metric::Minkowski(1.5)];

#[test]
fn every_small_line() {
    // All sequences of 2 to 5 points from {0..3}, with every convention, selection and root rule.
    let mut cases = 0;
    for n in 2..=5usize {
        for code in 0..4usize.pow(n as u32) {
            let pts: Vec<f64> = (0..n).map(|k| (code / 4usize.pow(k as u32) % 4) as f64).collect();
            for bits in 0..24 {
                let p = Params {
                    min_cluster_size: 2,
                    min_samples: Some(1 + bits / 12),
                    allow_single_cluster: bits & 1 == 1,
                    selection: if bits & 2 == 0 { Selection::Eom } else { Selection::Leaf },
                    convention: CONVENTIONS[bits / 4 % 3],
                    ..Params::default()
                };
                checked(&pts, 1, &p);
                cases += 1;
            }
        }
    }
    assert_eq!(cases, (16 + 64 + 256 + 1024) * 24);
}

#[test]
fn lattices_with_ties_and_duplicates() {
    let mut r = Rng(1);
    for _ in 0..5000 {
        let (d, n) = (1 + r.below(3), 2 + r.below(50));
        let span = 2 + r.below(20);
        let step = [1.0, 0.25, 0.1][r.below(3)];
        let pts: Vec<f64> = (0..n * d).map(|_| r.below(span) as f64 * step).collect();
        let p = Params { metric: METRICS[r.below(5)], ..settings(&mut r, n, step) };
        checked(&pts, d, &p);
    }
}

#[test]
fn huge_and_tiny_coordinates() {
    let mut r = Rng(10);
    for _ in 0..1500 {
        let (d, n) = (1 + r.below(3), 2 + r.below(40));
        let unit = 2f64.powi([-1000, -600, 600, 1000][r.below(4)]);
        let span = 2 + r.below(30);
        let pts: Vec<f64> = (0..n * d).map(|_| r.below(span) as f64 * unit).collect();
        checked(&pts, d, &Params { metric: METRICS[r.below(3)], ..settings(&mut r, n, unit) });
    }
}

// In two parts, so that they can run at the same time.
#[test]
fn blobs() {
    blobs_from(2);
}
#[test]
fn more_blobs() {
    blobs_from(22);
}

fn blobs_from(seed: u64) {
    let mut r = Rng(seed);
    let mut found = [0; 4];
    for _ in 0..200 {
        let (d, n) = ([1, 2, 3, 5, 12][r.below(5)], 40 + r.below(120));
        let centres: Vec<f64> = (0..4 * d).map(|_| r.unit() * 12.0).collect();
        let pts: Vec<f64> = (0..n)
            .flat_map(|_| {
                let c = r.below(4);
                (0..d).map(|k| centres[c * d + k] + r.normal() * (0.3 + c as f64 * 0.3)).collect::<Vec<_>>()
            })
            .collect();
        let p = Params { metric: METRICS[r.below(5)], ..settings(&mut r, n, 0.5) };
        found[checked(&pts, d, &p).selected.len().min(3)] += 1;
    }
    assert!(found[2] > 10 && found[3] > 25, "{found:?}");
}

#[test]
fn matrices_with_missing_distances() {
    let mut r = Rng(3);
    for _ in 0..3000 {
        let n = 2 + r.below(40);
        let holes = r.below(3);
        let mut m = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..i {
                let v = if holes > 0 && r.below(3) < holes { f64::INFINITY } else { r.below(9) as f64 * 0.5 };
                m[i * n + j] = v;
                m[j * n + i] = v;
            }
        }
        let p = settings(&mut r, n, 0.5);
        let c = hdbscan_matrix(&m, n, &p, &mut || false).unwrap();
        assert_eq!(ck::verify(&question(&p, n, &m), &answer(&c)), Ok(()), "{p:?} {m:?}");
        assert!(c.probabilities.iter().chain(&c.stabilities).all(|x| !x.is_nan()));
    }
}

#[test]
fn selection_is_optimal() {
    let mut r = Rng(4);
    let mut sizes = [0; 14];
    for _ in 0..3000 {
        let n = 20 + r.below(60);
        let pts: Vec<f64> = (0..n).map(|_| if r.below(2) == 0 { r.unit() * 40.0 } else { (r.below(8) as f64) * 5.0 + r.unit() }).collect();
        let p = Params { epsilon: 0.0, selection: Selection::Eom, min_cluster_size: 2 + r.below(2), convention: CONVENTIONS[r.below(3)], ..settings(&mut r, n, 1.0) };
        let c = hdbscan(&pts, n, 1, &p, &mut || false).unwrap();
        let count = c.stabilities.len();
        if count >= sizes.len() {
            continue;
        }
        sizes[count] += 1;
        let mut parent = vec![0; count];
        let mut size = vec![n; count];
        for row in c.condensed.iter().filter(|x| x.child >= n) {
            parent[row.child - n] = row.parent - n;
            size[row.child - n] = row.size;
        }
        if p.convention != Convention::Merged {
            size[0] = (1..count).filter(|&k| parent[k] == 0).map(|k| size[k]).sum();
        }
        let allowed: Vec<bool> = (0..count).map(|k| (k > 0 || p.allow_single_cluster) && p.max_cluster_size.map_or(true, |m| size[k] <= m)).collect();
        let best = ck::best_by_brute_force(&parent, &c.stabilities, &allowed);
        let ours: f64 = c.selected.iter().map(|&k| c.stabilities[k - n]).sum();
        assert!((best - ours).abs() <= 1e-12 * best, "{best} {ours}");
        assert!(c.selected.iter().all(|&k| allowed[k - n]));
    }
    assert!(sizes[7..].iter().sum::<i32>() > 300, "{sizes:?}");
}

#[test]
fn merged_does_not_depend_on_the_order() {
    let mut r = Rng(5);
    for _ in 0..1500 {
        let (d, n) = (1 + r.below(2), 2 + r.below(100));
        let span = 3 + r.below(30);
        let pts: Vec<f64> = (0..n * d).map(|_| r.below(span) as f64).collect();
        let p = Params { convention: Convention::Merged, ..settings(&mut r, n, 1.0) };
        let a = hdbscan(&pts, n, d, &p, &mut || false).unwrap();
        let perm = r.shuffled(n);
        let moved: Vec<f64> = perm.iter().flat_map(|&i| pts[i * d..i * d + d].to_vec()).collect();
        let b = hdbscan(&moved, n, d, &p, &mut || false).unwrap();
        assert_eq!(a.selected.len(), b.selected.len());
        let mut name = vec![None; a.selected.len()];
        for (k, &i) in perm.iter().enumerate() {
            assert_eq!(a.probabilities[i], b.probabilities[k], "{p:?}");
            assert_eq!(a.labels[i] < 0, b.labels[k] < 0);
            if a.labels[i] >= 0 {
                let l = a.labels[i] as usize;
                assert_eq!(*name[l].get_or_insert(b.labels[k]), b.labels[k]);
            }
        }
        let sorted = |c: &Clustering| {
            let mut s = c.stabilities.clone();
            s.sort_by(f64::total_cmp);
            s
        };
        assert_eq!(sorted(&a), sorted(&b));
    }
}

#[test]
fn scaling_by_powers_of_two() {
    let mut r = Rng(6);
    for round in 0..1500 {
        let (d, n) = (1 + r.below(3), 2 + r.below(60));
        let pts: Vec<f64> = (0..n * d).map(|_| if round % 2 == 0 { r.below(9) as f64 } else { r.normal() }).collect();
        let p = Params { metric: METRICS[r.below(3)], ..settings(&mut r, n, 1.0) };
        let a = hdbscan(&pts, n, d, &p, &mut || false).unwrap();
        // With 2^+-1000 the sums of squares overflow and underflow; whole coordinates still give correctly rounded roots there.
        let far = if round % 2 == 0 { 1000 } else { 400 };
        for s in [2f64.powi(-far), 2f64.powi(far), 0.5] {
            let moved: Vec<f64> = pts.iter().map(|x| x * s).collect();
            let b = hdbscan(&moved, n, d, &Params { epsilon: p.epsilon * s, ..p }, &mut || false).unwrap();
            assert_eq!((&a.labels, &a.probabilities), (&b.labels, &b.probabilities), "{p:?} {s} {pts:?}");
            assert!(a.core_distances.iter().zip(&b.core_distances).all(|(x, y)| x * s == *y));
        }
    }
}

#[test]
fn accuracy_of_distances() {
    let mut r = Rng(7);
    for _ in 0..20000 {
        let d = 1 + r.below(12);
        let bits = 1 + r.below(50);
        let int: Vec<i64> = (0..2 * d).map(|_| (r.bits() >> (64 - bits)) as i64 * if r.below(2) == 0 { 1 } else { -1 }).collect();
        let pts: Vec<f64> = int.iter().map(|&x| x as f64).collect();
        for (metric, p, ulps) in [(Metric::Euclidean, 2, d as u32 / 2 + 2), (Metric::Manhattan, 1, d as u32)] {
            let params = Params { metric, min_cluster_size: 2, ..Params::default() };
            let c = hdbscan(&pts, 2, d, &params, &mut || false).unwrap();
            assert_eq!(c.core_distances[0], c.mst[0].weight);
            assert!(ck::distance_within(&int[..d], &int[d..], p, c.mst[0].weight, ulps), "{int:?}");
        }
    }
    assert!(!ck::distance_within(&[3, 4], &[0, 0], 2, 5.0f64 * (1.0 + 1e-14), 5));
    assert!(ck::distance_within(&[3, 4], &[0, 0], 2, 5.0, 0));
}

#[test]
fn larger_sets_with_both_searches() {
    let mut r = Rng(8);
    for (n, d, whole) in [(3000, 2, false), (3000, 2, true), (2000, 5, false), (2500, 1, true), (1200, 8, false), (1500, 12, false)] {
        let pts: Vec<f64> = (0..n * d).map(|_| if whole { r.below(70) as f64 } else { r.normal() + 6.0 * r.below(2) as f64 }).collect();
        for alpha in [1.0, 1.7] {
            let p = Params { min_samples: Some(4), alpha, ..Params::default() };
            let a = hdbscan(&pts, n, d, &Params { search: Search::Prim, ..p }, &mut || false).unwrap();
            let b = hdbscan(&pts, n, d, &Params { search: Search::Tree, ..p }, &mut || false).unwrap();
            assert_eq!(Clustering { mst: vec![], ..a }, Clustering { mst: vec![], ..b });
        }
    }
    // The check itself on a longer input.
    let pts: Vec<f64> = (0..800).map(|_| r.below(90) as f64).collect();
    checked(&pts, 2, &Params::default());
}
