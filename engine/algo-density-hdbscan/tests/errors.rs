//! Error cases, special rows, cancelling, scikit-learn's oddities, and answers the check must refuse.
mod common;
use common::*;
use hdbscan::*;
use hdbscan_check as ck;

fn go(pts: &[f64], n: usize, d: usize, p: Params) -> Result<Clustering, Error> {
    hdbscan(pts, n, d, &p, &mut || false)
}
fn small() -> Params {
    Params { min_cluster_size: 2, ..Params::default() }
}

#[test]
fn bad_input() {
    let four = [0.0, 1.0, 5.0, 6.0];
    let p = small();
    assert!(go(&four, 4, 1, p).is_ok());
    for m in [0, 1] {
        assert_eq!(go(&four, 4, 1, Params { min_cluster_size: m, ..p }), Err(Error::BadMinClusterSize));
    }
    for k in [0, 5, usize::MAX] {
        assert_eq!(go(&four, 4, 1, Params { min_samples: Some(k), ..p }), Err(Error::BadMinSamples));
        assert_eq!(hdbscan_matrix(&[0.0; 16], 4, &Params { min_samples: Some(k), ..p }, &mut || false), Err(Error::BadMinSamples));
    }
    assert!(go(&four, 4, 1, Params { min_samples: Some(4), ..p }).is_ok());
    // The default of min_samples is min_cluster_size, which can be too large.
    assert_eq!(go(&four, 4, 1, Params::default()), Err(Error::BadMinSamples));
    assert_eq!(go(&four, 4, 1, Params { min_cluster_size: usize::MAX, min_samples: Some(1), ..p }).unwrap().labels, [-1; 4]);
    for alpha in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(go(&four, 4, 1, Params { alpha, ..p }), Err(Error::BadAlpha));
    }
    for epsilon in [-1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(go(&four, 4, 1, Params { epsilon, ..p }), Err(Error::BadEpsilon));
    }
    for q in [0.5, f64::NAN, f64::NEG_INFINITY] {
        assert_eq!(go(&four, 4, 1, Params { metric: Metric::Minkowski(q), ..p }), Err(Error::BadP));
    }
    assert_eq!(go(&four, 4, 1, Params { metric: Metric::Minkowski(f64::INFINITY), ..p }), go(&four, 4, 1, Params { metric: Metric::Chebyshev, ..p }));
    assert_eq!(go(&four, 3, 1, p), Err(Error::Shape));
    assert_eq!(go(&[], 3, 0, p), Err(Error::Shape));
    assert_eq!(go(&[], usize::MAX, 2, p), Err(Error::TooLarge));
    assert_eq!(go(&[], 0, 0, p), Err(Error::TooFewPoints));
    assert_eq!(go(&[1.0], 1, 1, p), Err(Error::TooFewPoints));
    for path in [Path::Prims, Path::Brute] {
        assert_eq!(go(&four, 4, 1, Params { search: Search::Tree, convention: Convention::ScikitLearn(path), ..p }), Err(Error::Unsupported));
    }
    let m = |v: &[f64]| hdbscan_matrix(v, 2, &p, &mut || false);
    assert!(m(&[0., 1., 1., 0.]).is_ok());
    assert_eq!(m(&[0., 1., 2., 0.]), Err(Error::Asymmetric(0, 1)));
    assert_eq!(m(&[0., 1., f64::INFINITY, 0.]), Err(Error::Asymmetric(0, 1)));
    assert_eq!(m(&[0., -1., -1., 0.]), Err(Error::Negative(2)));
    assert_eq!(m(&[0., 1., f64::NAN, 0.]), Err(Error::NotANumber(2)));
    assert_eq!(m(&[0., 1., 1., 3.]), Err(Error::Diagonal(1)));
    // the place named is that of the wrong entry, on either side of the diagonal
    for at in [1, 2, 3, 5, 6, 7] {
        for (v, e) in [(f64::NAN, Error::NotANumber(at)), (-1.0, Error::Negative(at))] {
            let mut d = [0., 1., 1., 1., 0., 1., 1., 1., 0.];
            d[at] = v;
            assert_eq!(hdbscan_matrix(&d, 3, &p, &mut || false), Err(e));
        }
    }
    assert_eq!(m(&[0.]), Err(Error::Shape));
    assert_eq!(hdbscan_matrix(&[0., 1e300, 1e300, 0.], 2, &Params { alpha: 1e-10, ..p }, &mut || false), Err(Error::Overflow));
    assert_eq!(hdbscan_matrix(&[0.; 4], 2, &Params { search: Search::Tree, ..p }, &mut || false), Err(Error::Unsupported));
}

/// -0 is 0, on and off the diagonal, in every convention.
#[test]
fn negative_zeros() {
    let mut r = Rng(31);
    let same = |plain: &[f64], signed: &[f64], n, p: &Params| {
        let (a, b) = (hdbscan_matrix(plain, n, p, &mut || false).unwrap(), hdbscan_matrix(signed, n, p, &mut || false).unwrap());
        assert_eq!(format!("{a:?}"), format!("{b:?}"));
        assert_eq!(ck::verify(&question(p, n, plain), &answer(&b)), Ok(()));
        b
    };
    let two: Vec<f64> = (0..144).map(|at| if (at / 12 < 6) == (at % 12 < 6) { 0.0 } else { 5.0 }).collect();
    let signed: Vec<f64> = two.iter().map(|&v| if v == 0.0 { -0.0 } else { v }).collect();
    for convention in CONVENTIONS {
        let c = same(&two, &signed, 12, &Params { convention, ..Params::default() });
        assert_eq!(c.labels, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
        assert_eq!(c.stabilities[1..], [f64::INFINITY; 2]);
    }
    for _ in 0..5000 {
        let n = 2 + r.below(9);
        let mut m = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..i {
                let v = [0.0, 0.0, 1.0, 2.0, 3.0][r.below(5)];
                (m[i * n + j], m[j * n + i]) = (v, v);
            }
        }
        let signed: Vec<f64> = m.iter().map(|&v| if v == 0.0 && r.below(2) == 0 { -0.0 } else { v }).collect();
        same(&m, &signed, n, &settings(&mut r, n, 1.0));
    }
}

/// Two entries that differ by rounding count as the larger one.
#[test]
fn nearly_symmetric_matrices() {
    let mut r = Rng(32);
    let mut changed = 0;
    for _ in 0..2000 {
        let n = 2 + r.below(20);
        let (mut m, mut large) = (vec![0.0; n * n], vec![0.0; n * n]);
        for i in 0..n {
            for j in 0..i {
                let v = [0.5, 1.0, 2.0, 3.0, f64::INFINITY][r.below(5)];
                let w = v * (1.0 - [0.0, 1e-16, 1e-12, 0.99e-9][r.below(4)]);
                (m[i * n + j], m[j * n + i]) = if r.below(2) == 0 { (v, w) } else { (w, v) };
                (large[i * n + j], large[j * n + i]) = (v, v);
                changed += (v != w) as usize;
            }
        }
        let p = settings(&mut r, n, 1.0);
        let c = hdbscan_matrix(&m, n, &p, &mut || false).unwrap();
        assert_eq!(c, hdbscan_matrix(&large, n, &p, &mut || false).unwrap());
        assert_eq!(ck::verify(&question(&p, n, &large), &answer(&c)), Ok(()));
    }
    assert!(changed > 10000);
    for (a, b, ok) in [(1.0, 1.0 + 0.9e-9, true), (1.0, 1.0 + 1.1e-9, false), (0.0, 5e-324, false), (1e300, 1.1e300, false)] {
        for v in [[0.0, a, b, 0.0], [0.0, b, a, 0.0]] {
            assert_eq!(hdbscan_matrix(&v, 2, &small(), &mut || false).err(), (!ok).then_some(Error::Asymmetric(0, 1)));
        }
    }
}

#[test]
fn nodes_that_do_not_exist() {
    let mut h = go(&[0.0, 1.0, 5.0, 6.0], 4, 1, small()).unwrap().hierarchy;
    assert_eq!((h.size(0), h.size(6), h.size(7), h.size(usize::MAX)), (Some(1), Some(4), None, None));
    assert_eq!((h.children(0), h.children(6), h.children(7), h.children(usize::MAX)), (Some(&[][..]), Some(&[4, 5][..]), None, None));
    // The fields are public, so they may be anything.
    h.start = vec![3, 1, 99];
    assert_eq!((h.children(4), h.children(5)), (None, None));
}

#[test]
fn overflow_is_an_error_only_where_it_matters() {
    for search in [Search::Prim, Search::Tree] {
        for k in [1, 2] {
            let p = Params { search, min_samples: Some(k), ..small() };
            assert_eq!(go(&[-f64::MAX, f64::MAX], 2, 1, p), Err(Error::Overflow), "{search:?}");
            // The two ends are too far apart, but no edge between them is needed.
            let c = go(&[-f64::MAX, 0.0, f64::MAX], 3, 1, p).unwrap();
            assert!(c.mst.iter().all(|e| e.weight == f64::MAX));
            assert_eq!(go(&[0.0, 1e300], 2, 1, Params { alpha: 1e-10, ..p }), Err(Error::Overflow));
        }
    }
}

#[test]
fn rows_with_nan_or_infinity() {
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    let clean = [0.0, 0.0, 0.1, 0.0, 0.0, 0.1, 9.0, 9.0, 9.1, 9.0, 9.0, 9.1];
    let mixed = [nan, 0.0, 0.0, 0.0, 0.1, 0.0, inf, -inf, 0.0, 0.1, 9.0, 9.0, nan, inf, 9.1, 9.0, 9.0, 9.1, -inf, 1.0];
    for convention in CONVENTIONS {
        let p = Params { min_cluster_size: 3, convention, ..Params::default() };
        let (a, b) = (go(&clean, 6, 2, p).unwrap(), go(&mixed, 10, 2, p).unwrap());
        assert_eq!(a.labels, [0, 0, 0, 1, 1, 1]);
        assert_eq!(b.labels, [-3, 0, 0, -2, 0, 1, -3, 1, 1, -2]);
        assert_eq!(b.rows, [1, 2, 4, 5, 7, 8]);
        // The check of the whole input, and its refusals.
        let see = |c: &Clustering| ck::verify_rows(&mixed, 2, &c.rows, &c.labels, &c.probabilities);
        assert_eq!(see(&b), Ok(()));
        for (i, l) in [(0, -2), (0, -1), (3, -3), (3, 0), (1, -2), (9, -1)] {
            let mut bad = b.clone();
            bad.labels[i] = l;
            assert_eq!(see(&bad), Err(ck::Fault::Labels));
        }
        for (i, v) in [(0, 0.0), (3, nan), (9, 1.0)] {
            let mut bad = b.clone();
            bad.probabilities[i] = v;
            assert_eq!(see(&bad), Err(ck::Fault::Membership));
        }
        let mut bad = b.clone();
        bad.rows[0] = 0;
        assert_eq!(see(&bad), Err(ck::Fault::Labels));
        let dist = ck::distance_matrix(&clean, 2, 2.0);
        assert_eq!(ck::verify(&question(&p, 6, &dist), &answer(&b)), Ok(()));
        assert_eq!((&a.condensed, &a.mst, &a.stabilities), (&b.condensed, &b.mst, &b.stabilities));
        assert!(b.probabilities[0].is_nan() && b.probabilities[6].is_nan() && b.probabilities[3] == 0.0 && b.probabilities[9] == 0.0);
        assert!(b.rows.iter().zip(&a.probabilities).all(|(&i, p)| b.probabilities[i] == *p));
    }
    assert_eq!(go(&[nan, 1.0, inf], 3, 1, small()), Err(Error::TooFewPoints));
}

#[test]
fn duplicates_give_no_nan() {
    // Three groups of equal points: their clusters live at lambda = inf only.
    let pts: Vec<f64> = [0.0, 1.0, 50.0].iter().flat_map(|&x| [x; 6]).collect();
    for convention in CONVENTIONS {
        for min_samples in [1, 3] {
            let p = Params { min_cluster_size: 3, min_samples: Some(min_samples), convention, ..Params::default() };
            let c = go(&pts, 18, 1, p).unwrap();
            assert!(c.stabilities.iter().all(|s| !s.is_nan()), "{:?}", c.stabilities);
            assert_eq!(c.labels.iter().collect::<std::collections::BTreeSet<_>>().len(), 3, "{convention:?}");
            assert_eq!(c.probabilities, [1.0; 18]);
        }
    }
}

#[test]
fn clusters_born_at_infinite_lambda() {
    // 1/h overflows for these heights, so all clusters below the top are born and end at lambda = inf.
    let t = f64::from_bits(1);
    let pts: Vec<f64> = [0.0, 1.0, 9.0, 10.0].iter().flat_map(|x| [x * t; 3]).chain([1.0; 4]).collect();
    for convention in CONVENTIONS {
        // Manhattan: the check's distances don't scale, and need not for sums of differences.
        let c = checked(&pts, 1, &Params { metric: Metric::Manhattan, min_cluster_size: 3, min_samples: Some(1), convention, ..Params::default() });
        assert!(c.stabilities.len() >= 7 && c.stabilities[2..].contains(&0.0), "{:?}", c.stabilities);
    }
}

#[test]
fn the_root() {
    // One tight group and a tail: nothing splits.
    let pts = [0.0, 1.0, 2.0, 3.0, 5.0, 9.0];
    let p = Params { min_cluster_size: 4, min_samples: Some(1), ..Params::default() };
    let labels = |p| go(&pts, 6, 1, p).unwrap().labels;
    for convention in CONVENTIONS {
        let p = Params { convention, ..p };
        assert_eq!(labels(p), [-1; 6]);
        let one = Params { allow_single_cluster: true, ..p };
        assert_eq!(labels(one), [0, 0, 0, 0, -1, -1]);
        assert_eq!(labels(Params { epsilon: 2.0, ..one }), [0, 0, 0, 0, 0, -1]);
        // Leaf: SPEC.md, deviation 4; the size of the root: deviation 3.
        let merged = convention == Convention::Merged;
        let root = if merged { [0, 0, 0, 0, -1, -1] } else { [-1; 6] };
        assert_eq!(labels(Params { selection: Selection::Leaf, ..one }), root);
        let limited = if merged { [-1; 6] } else { [0, 0, 0, 0, -1, -1] };
        assert_eq!(labels(Params { max_cluster_size: Some(5), ..one }), limited);
    }
}

#[test]
fn epsilon_at_a_birth() {
    // Pairs: 0,1 | 3,4 | 9,10 with k = 1: the first two join at 2, all at 5. For epsilon = 5 scikit-learn's rule climbs past clusters born at 5.
    let pts = [0.0, 1.0, 3.0, 4.0, 9.0, 10.0];
    let run = |epsilon, convention| go(&pts, 6, 1, Params { min_samples: Some(1), epsilon, convention, selection: Selection::Leaf, allow_single_cluster: true, ..small() }).unwrap();
    assert_eq!(run(2.0, Convention::Merged).labels, [1, 1, 2, 2, 0, 0]);
    for e in [2.1, 5.0] {
        assert_eq!(run(e, Convention::Merged).labels, [0, 0, 0, 0, 1, 1]);
    }
    assert_eq!(run(5.1, Convention::Merged).labels, [0; 4].into_iter().chain([-1, -1]).map(|_| 0).collect::<Vec<i64>>());
    let s = run(5.0, Convention::ScikitLearn(Path::Prims));
    // The root and a cluster inside it.
    assert_eq!(s.selected.len(), 2);
    assert_eq!(s.selected[0], 6);
}

/// Runs `f` once to count the requests, then stops it at many of them, always at the first and the last.
fn stop_everywhere(name: &str, least: usize, f: &dyn Fn(Cancel) -> Result<Clustering, Error>) {
    let mut polls = 0usize;
    f(&mut || { polls += 1; false }).unwrap();
    assert!(polls >= least, "{name}: {polls} requests, {least} expected");
    for part in 0..=20 {
        let stop = 1 + (polls - 1) * part / 20;
        let mut k = 0;
        assert_eq!(f(&mut || { k += 1; k >= stop }), Err(Error::Cancelled), "{name}");
        assert_eq!(k, stop, "{name}");
    }
}

#[test]
fn cancelling() {
    let mut r = Rng(1);
    let n = 2000;
    let pts: Vec<f64> = (0..n * 12).map(|_| r.unit()).collect();
    let work = 1 << 16;
    // Core distances take n^2 d units and the tree half of that; a request can come a little later than after 2^16 of them.
    let work = work + work / 50;
    for (d, least) in [(2, 3 * n * n / work), (12, 18 * n * n / work)] {
        let p = Params { search: Search::Prim, ..Params::default() };
        stop_everywhere("prim", least, &|c| hdbscan(&pts[..n * d], n, d, &p, c));
        stop_everywhere("scikit-learn", n * n / work / 2 * d, &|c| hdbscan(&pts[..n * d], n, d, &Params { convention: CONVENTIONS[1], search: Search::Auto, ..p }, c));
    }
    // In 12 dimensions the tree looks at nearly everything.
    stop_everywhere("tree", 12 * n * n / work, &|c| hdbscan(&pts, n, 12, &Params { search: Search::Tree, ..Params::default() }, c));
    let m = 1500usize;
    let dist: Vec<f64> = (0..m * m).map(|k| (k / m).abs_diff(k % m) as f64).collect();
    // Validation, core distances (twice m^2), and half of m^2 for the tree.
    stop_everywhere("matrix", 7 * m * m / 2 / work, &|c| hdbscan_matrix(&dist, m, &Params::default(), c));
}

/// Never more than 2^17 coordinates between two requests, also in many dimensions.
#[test]
fn requests_in_many_dimensions() {
    for (n, d) in [(300, 300), (100, 3000), (60, 20000)] {
        let mut r = Rng(5);
        let pts: Vec<f64> = (0..n * d).map(|_| r.unit()).collect();
        for search in [Search::Prim, Search::Tree] {
            let mut polls = 0;
            hdbscan(&pts, n, d, &Params { search, ..Params::default() }, &mut || { polls += 1; false }).unwrap();
            // Core distances need all pairs, and here the tree prunes nothing; the spanning tree needs half of them.
            assert!(polls >= n * n * d * 3 / 2 >> 17, "{search:?} {n} {d}: {polls}");
        }
    }
}

#[test]
fn random_shapes_never_panic() {
    let mut r = Rng(77);
    let odd = [0.0, -0.0, 1.0, -1.0, f64::NAN, f64::INFINITY, f64::MAX, f64::MIN, f64::MIN_POSITIVE, 5e-324, 1e-160, 1e160, 0.1];
    let mut ok = [0; 2];
    for _ in 0..60000 {
        let pool = [13, 13, 4, 3][r.below(4)];
        let pick = |r: &mut Rng| odd[r.below(pool)];
        let (n, d) = (r.below(40), r.below(5));
        let len = if r.below(10) == 0 { r.below(50) } else { n * d };
        let pts: Vec<f64> = (0..len).map(|_| pick(&mut r)).collect();
        let p = Params {
            metric: [Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(pick(&mut r).abs()), Metric::Minkowski(3.5), Metric::Minkowski(1e300)][r.below(6)],
            min_cluster_size: 1 + r.below(6),
            min_samples: if r.below(2) == 0 { None } else { Some(r.below(6)) },
            alpha: if r.below(3) == 0 { pick(&mut r) } else { 1.0 },
            epsilon: if r.below(3) == 0 { pick(&mut r) } else { 0.0 },
            selection: [Selection::Eom, Selection::Leaf][r.below(2)],
            allow_single_cluster: r.below(2) == 0,
            max_cluster_size: if r.below(3) == 0 { Some(r.below(30)) } else { None },
            scale_core: r.below(2) == 0,
            convention: CONVENTIONS[r.below(3)],
            search: [Search::Auto, Search::Prim, Search::Tree][r.below(3)],
        };
        let c = go(&pts, n, d, p);
        if let Ok(c) = &c {
            ok[0] += 1;
            assert!(c.stabilities.iter().all(|s| !s.is_nan()));
            assert!(c.rows.iter().all(|&i| (0.0..=1.0).contains(&c.probabilities[i]) && c.labels[i] >= -1));
        }
        if p.convention == Convention::Merged && !matches!(p.metric, Metric::Minkowski(_)) {
            let strip = |c: Result<Clustering, Error>| c.map(|c| (c.labels, c.rows, c.core_distances, c.condensed, c.stabilities));
            assert_eq!(strip(c), strip(go(&pts, n, d, Params { search: Search::Prim, ..p })), "{p:?} {n} {d} {pts:?}");
        }
        let n = r.below(12);
        let mut m: Vec<f64> = (0..n * n).map(|_| pick(&mut r).abs()).collect();
        if r.below(5) > 0 {
            for i in 0..n {
                m[i * n + i] = 0.0;
                for j in 0..i {
                    m[i * n + j] = m[j * n + i];
                }
            }
        }
        ok[1] += hdbscan_matrix(&m, n, &p, &mut || false).is_ok() as usize;
        let _ = hdbscan_matrix(&pts, n, &p, &mut || false);
    }
    assert!(ok[0] > 5000 && ok[1] > 2000, "{ok:?}");
}

#[test]
fn check_refuses_broken_answers() {
    use ck::Fault as F;
    let mut r = Rng(9);
    // Three uneven groups on a lattice, so with ties, duplicates and noise.
    let pts: Vec<f64> = (0..60).flat_map(|i| [(i % 3 * 12) as f64 + r.below(4 + i % 3) as f64, r.below(5) as f64]).chain([30.0, 30.0, -20.0, 4.0]).collect();
    let n = pts.len() / 2;
    let dist = ck::distance_matrix(&pts, 2, 2.0);
    let mut kinds = 0;
    for convention in CONVENTIONS {
        for (selection, allow_single_cluster, epsilon, max) in
            [(Selection::Eom, false, 0.0, None), (Selection::Leaf, false, 0.0, None), (Selection::Eom, true, 0.0, None), (Selection::Eom, false, 1.0, Some(15)), (Selection::Leaf, true, 2.0, None)]
        {
            let p = Params { min_cluster_size: 4, selection, allow_single_cluster, epsilon, max_cluster_size: max, convention, alpha: 1.25, ..Params::default() };
            let c = hdbscan_matrix(&dist, n, &p, &mut || false).unwrap();
            let q = question(&p, n, &dist);
            let good = answer(&c);
            assert_eq!(ck::verify(&q, &good), Ok(()));
            assert!(good.selected.len() >= 2, "{p:?}");
            let mut refuse = |fault, change: &dyn Fn(&mut ck::Answer)| {
                let mut bad = good.clone();
                change(&mut bad);
                assert_eq!(ck::verify(&q, &bad), Err(fault), "{p:?}");
                kinds += 1;
            };
            refuse(F::Core, &|a| a.core[7] = a.core[7].next_up());
            refuse(F::Core, &|a| a.core.pop().map_or((), |_| ()));
            refuse(F::Tree, &|a| a.mst[3].2 += 1.0);
            refuse(F::Tree, &|a| a.mst[3] = a.mst[4]);
            refuse(F::Tree, &|a| a.mst.truncate(n - 2));
            refuse(F::Hierarchy, &|a| a.nodes[2].2 += 1);
            refuse(F::Hierarchy, &|a| a.nodes[0].1.reverse());
            refuse(F::Hierarchy, &|a| a.nodes.pop().map_or((), |_| ()));
            refuse(F::Hierarchy, &|a| { let k = a.nodes.len() - 1; a.nodes[k].0 += 1.0 });
            refuse(F::Condensed, &|a| a.rows.swap(0, 1));
            refuse(F::Condensed, &|a| a.rows[5].4 += 1);
            refuse(F::Condensed, &|a| a.rows[5].3 *= 1.5);
            refuse(F::Condensed, &|a| a.rows.pop().map_or((), |_| ()));
            refuse(F::Stability, &|a| a.stabilities[1] += 0.5);
            refuse(F::Stability, &|a| a.stabilities[0] = f64::NAN);
            // The root, a missing cluster, an overlap.
            refuse(F::Selection, &|a| a.selected = vec![n]);
            refuse(F::Selection, &|a| a.selected.pop().map_or((), |_| ()));
            refuse(F::Selection, &|a| a.selected.insert(0, if a.selected[0] == n { n + 1 } else { n }));
            refuse(F::Labels, &|a| a.labels.iter_mut().for_each(|l| *l = if *l == 0 { 1 } else if *l == 1 { 0 } else { *l }));
            refuse(F::Labels, &|a| a.labels[n - 1] = if a.labels[n - 1] < 0 { 0 } else { -1 });
            refuse(F::Membership, &|a| { let i = (0..n).find(|&i| a.labels[i] >= 0).unwrap(); a.probabilities[i] = if a.probabilities[i] > 0.4 { 0.3 } else { 0.7 } });
            // Right answers to other questions.
            let other = |p: Params| ck::verify(&q, &answer(&hdbscan_matrix(&dist, n, &p, &mut || false).unwrap()));
            assert_eq!(other(Params { min_samples: Some(5), ..p }), Err(F::Core), "one more point, as if the point itself weren't counted");
            assert_eq!(other(Params { alpha: 1.0, ..p }), Err(F::Tree));
            assert_eq!(other(Params { min_cluster_size: 5, min_samples: Some(4), ..p }), Err(F::Condensed));
        }
    }
    assert_eq!(kinds, 15 * 21);
}

/// The requests of loops that the other tests would not miss.
#[test]
fn requests_of_single_loops() {
    let count = |f: &dyn Fn(Cancel) -> Result<Clustering, Error>| {
        let mut polls = 0usize;
        f(&mut || { polls += 1; false }).unwrap();
        polls
    };
    // One coordinate row is a whole step here, so every tick for one asks: 4 rows read, 4 + 16 in the core distances, 3 points read and copied and 6 distances in Prim's tree; 3 or 4 for each of the two copies into columns.
    let (n, d) = (4, 1 << 16);
    let pts: Vec<f64> = (0..n * d).map(|i| (i % 977) as f64).collect();
    let p = Params { search: Search::Prim, ..Params { min_cluster_size: 2, ..Params::default() } };
    let polls = count(&|c| hdbscan(&pts, n, d, &p, c));
    assert!(polls >= 4 + 20 + 3 + 6 + 2 * 3, "{polls}");
    // A matrix that is not exactly symmetric is copied: n^2 more numbers.
    let n = 1500usize;
    let mut m: Vec<f64> = (0..n * n).map(|k| (k / n).abs_diff(k % n) as f64).collect();
    let before = count(&|c| hdbscan_matrix(&m, n, &Params::default(), c));
    m[1] = 1.0 + 1e-12;
    let after = count(&|c| hdbscan_matrix(&m, n, &Params::default(), c));
    assert!(after >= before + n * n / (1 << 17), "{before} {after}");
}

/// The box bound for distances whose squares over- or underflow is weaker, but must still prune: without it the search looks at all pairs.
#[test]
fn huge_coordinates_cost_little_more() {
    let mut r = Rng(12);
    let n = 20000;
    let pts: Vec<f64> = (0..2 * n).map(|_| r.unit()).collect();
    let count = |scale: f64| {
        let moved: Vec<f64> = pts.iter().map(|x| x * scale).collect();
        let mut polls = 0usize;
        hdbscan(&moved, n, 2, &Params { search: Search::Tree, ..Params::default() }, &mut || { polls += 1; false }).unwrap();
        polls
    };
    let plain = count(1.0);
    for k in [510, -500] {
        let scaled = count(2f64.powi(k));
        assert!(scaled <= 2 * plain, "2^{k}: {scaled} requests, {plain} without scaling");
    }
}

/// The larger of two nearly equal entries decides about overflow, on either side of the diagonal.
#[test]
fn overflow_of_one_entry() {
    let a = f64::MAX / 2.0;
    let b = a.next_up();
    let run = |x, y| hdbscan_matrix(&[0.0, x, y, 0.0], 2, &Params { alpha: 0.5, ..small() }, &mut || false).map(|c| c.mst[0].weight);
    assert_eq!((run(a, a), run(a, b), run(b, a)), (Ok(f64::MAX), Err(Error::Overflow), Err(Error::Overflow)));
}
