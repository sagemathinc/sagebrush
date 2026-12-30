//! Against the definitions, with all search methods, on small and tied and extreme inputs.
mod common;
use common::*;
use dbscan::*;
use dbscan_check as ck;

const MODES: [Arithmetic; 2] = [Arithmetic::Exact, Arithmetic::Rounded];

#[test]
fn every_small_line() {
    // All subsets with repetition of {0..4} of size <= 6, in every order for size <= 5: 1-D points, eps 1 and 2.
    let mut cases = 0;
    for n in 1..=5usize {
        for code in 0..5usize.pow(n as u32) {
            let pts: Vec<f64> = (0..n).map(|k| (code / 5usize.pow(k as u32) % 5) as f64).collect();
            for min in 1..=4 {
                for eps in [1.0, 2.0] {
                    all_ways(&pts, 1, &Params::new(eps, min), None);
                    cases += 1;
                }
            }
        }
    }
    assert_eq!(cases, (5 + 25 + 125 + 625 + 3125) * 8);
}

#[test]
fn lattices_with_many_ties() {
    let mut r = Rng(1);
    for round in 0..rounds(1500, 4) {
        let d = 1 + r.below(4);
        let n = 1 + r.below(90);
        let span = 2 + r.below(12);
        let step = [1.0, 0.25, 0.1, 1e-3][r.below(4)];
        let pts: Vec<f64> = (0..n * d).map(|_| r.below(span) as f64 * step).collect();
        let eps = [1.0, 5f64.sqrt(), 5.0, 2.0, 3.0][r.below(5)] * step;
        let w: Option<Vec<f64>> = match r.below(3) {
            0 => None,
            1 => Some((0..n).map(|_| r.below(7) as f64 - 2.0).collect()),
            _ => Some((0..n).map(|_| (r.below(21) as f64 - 6.0) * 0.1).collect()),
        };
        let (metric, _) = METRICS[r.below(3)];
        let p = Params { metric, arithmetic: MODES[round % 2], ..Params::new(eps, 1 + r.below(6)) };
        all_ways(&pts, d, &p, w.as_deref());
    }
}

#[test]
fn blobs_and_higher_dimension() {
    let mut r = Rng(2);
    for round in 0..rounds(150, 10) {
        let d = [1, 2, 3, 5, 9, 17, 24][r.below(7)];
        let n = 100 + r.below(200);
        let centres: Vec<f64> = (0..4 * d).map(|_| r.unit() * 10.0).collect();
        let pts: Vec<f64> = (0..n).flat_map(|_| {
            let c = r.below(4);
            (0..d).map(|k| centres[c * d + k] + r.normal()).collect::<Vec<_>>()
        }).collect();
        let (metric, norm) = METRICS[r.below(3)];
        let size = match norm { 0 => 0.5, 1 => 0.6 * d as f64, _ => 0.8 * (d as f64).sqrt() };
        let p = Params { metric, arithmetic: MODES[round % 2], ..Params::new(size * (0.4 + r.unit()), 1 + r.below(12)) };
        all_ways(&pts, d, &p, None);
    }
}

#[test]
fn extreme_sizes() {
    let mut r = Rng(3);
    let units = [f64::from_bits(1), f64::from_bits(1000), f64::MIN_POSITIVE, 1e-200, 1e-162, 1e-154, 1e-10, 1.0, 1e10, 1e100, 1e153, 1e154, 1e200, f64::MAX / 8.0];
    for round in 0..rounds(1200, 5) {
        let d = 1 + r.below(3);
        let n = 1 + r.below(80);
        let unit = units[r.below(units.len())];
        let noise = r.below(3) == 0;
        let pts: Vec<f64> = (0..n * d).map(|_| {
            let v = (r.below(9) as f64 - 4.0) * unit;
            if noise && r.below(4) == 0 { v.next_up() } else { v }
        }).collect();
        let eps = unit * (1 + r.below(5)) as f64;
        let (metric, _) = METRICS[r.below(3)];
        all_ways(&pts, d, &Params { metric, arithmetic: MODES[round % 2], ..Params::new(eps, 1 + r.below(5)) }, None);
    }
    // Mixed magnitudes in one set, with opposite ends of the range.
    for _ in 0..rounds(300, 5) {
        let n = 1 + r.below(80);
        let pts: Vec<f64> = (0..n * 2).map(|_| units[r.below(units.len())] * [1.0, -1.0, 8.0, 0.0][r.below(4)]).collect();
        let eps = units[r.below(units.len())] * (1 + r.below(8)) as f64;
        for (metric, _) in METRICS {
            all_ways(&pts, 2, &Params { metric, ..Params::new(eps, 1 + r.below(4)) }, None);
        }
    }
}

#[test]
fn minkowski() {
    let mut r = Rng(4);
    // Integer powers of small integers are exact: compare with the integer check.
    for _ in 0..rounds(300, 10) {
        let (d, n, q) = (1 + r.below(3), 70 + r.below(60), 3 + r.below(4) as u32);
        let int: Vec<i64> = (0..n * d).map(|_| r.below(12) as i64).collect();
        let pts: Vec<f64> = int.iter().map(|&x| x as f64).collect();
        let e = 1 + r.below(7) as u64;
        let p = Params { metric: Metric::Minkowski(q as f64), ..Params::new(e as f64, 1 + r.below(9)) };
        let c = all_ways(&pts, d, &p, None);
        assert_eq!(ck::verify_int(&int, d, q, ((e as u128).pow(q), 1), None, p.min_samples, &claim(&c)), Ok(()));
    }
    // 3^3 + 4^3 + 5^3 = 6^3 is a tie.
    let c = dbscan(&[0., 0., 0., 3., 4., 5.], 2, 3, &Params { metric: Metric::Minkowski(3.0), ..Params::new(6.0, 2) }, None, &mut || false).unwrap();
    assert_eq!(c.labels, [0, 0]);
    let mut clear = 0;
    // Real and huge p, and extreme eps: the methods agree, and the pair test agrees with logarithms.
    for _ in 0..rounds(400, 5) {
        let (d, n) = (1 + r.below(3), 70 + r.below(60));
        let unit = [1e-300, 1.0, 1e300, 1e-320][r.below(4)];
        let pts: Vec<f64> = (0..n * d).map(|_| r.unit() * unit * 9.0).collect();
        let q = [1.5, 2.5, 7.25, 500.0, 512.0, 513.0, 1e6, 1e300][r.below(8)];
        let p = Params { metric: Metric::Minkowski(q), ..Params::new(unit * (0.2 + r.unit()), 3) };
        let c = all_ways(&pts, d, &p, None);
        for _ in 0..200 {
            let (i, j) = (r.below(n) * d, r.below(n) * d);
            let (x, y) = (&pts[i..i + d], &pts[j..j + d]);
            if let Some(a) = ck::near_power_clear(x, y, p.eps, q).filter(|_| unit > 1e-310) {
                assert_eq!(a, ck::near_power(x, y, p.eps, q), "{x:?} {y:?} {} {q}", p.eps);
                clear += 1;
            }
        }
        if q >= 1e6 {
            assert_eq!(c, all_ways(&pts, d, &Params { metric: Metric::Chebyshev, ..p }, None));
        }
    }
    assert!(clear > rounds(50000, 5), "{clear}");
}

#[test]
fn integers_exactly() {
    let mut r = Rng(5);
    for _ in 0..rounds(1500, 10) {
        let (d, n) = (1 + r.below(3), 1 + r.below(120));
        let q = r.below(5) as u32;
        let big = r.below(4) == 0;
        let base = if big { i64::MAX - 20 } else { 0 };
        let pts: Vec<i64> = (0..n * d).map(|_| {
            let v = base + r.below(10) as i64;
            if big && r.below(3) == 0 { -v } else { v }
        }).collect();
        let den = 1 + r.below(4) as u128;
        let num = if big && r.below(3) == 0 { u128::MAX - r.below(3) as u128 } else { 1 + r.below(60) as u128 };
        let metric = if q == 0 { IntMetric::Chebyshev } else { IntMetric::Power(q) };
        let min = 1 + r.below(6);
        let go = |s| dbscan_int(&pts, n, d, metric, IntRadius { num, den }, min, s, None, &mut || false).unwrap();
        let c = go(Search::Brute);
        assert_eq!(c, go(Search::Tree));
        assert_eq!(c, go(Search::Auto));
        assert_eq!(ck::verify_int(&pts, d, q, (num, den), None, min, &claim(&c)), Ok(()));
    }
    let far = dbscan_int(&[i64::MIN, i64::MAX], 2, 1, IntMetric::Power(u32::MAX), IntRadius { num: u128::MAX, den: 1 }, 1, Search::Tree, None, &mut || false);
    assert_eq!(far.unwrap().labels, [0, 1]);
}

#[test]
fn integer_and_real_input_agree_and_isometries_keep_labels() {
    let mut r = Rng(6);
    for _ in 0..rounds(300, 5) {
        let n = 1 + r.below(150);
        let pts: Vec<i64> = (0..2 * n).map(|_| r.below(25) as i64).collect();
        let (e, min) = (1 + r.below(5), 1 + r.below(6));
        let radius = IntRadius { num: (e * e) as u128, den: 1 };
        let int = |p: &[i64]| dbscan_int(p, n, 2, IntMetric::Power(2), radius, min, Search::Auto, None, &mut || false).unwrap();
        let a = int(&pts);
        let real: Vec<f64> = pts.iter().map(|&x| x as f64).collect();
        assert_eq!(a, all_ways(&real, 2, &Params::new(e as f64, min), None));
        // A quarter turn and a shift; a (3,4)-turn, which scales by 5.
        let turned: Vec<i64> = pts.chunks(2).flat_map(|p| [1000 - p[1], p[0] - 77]).collect();
        assert_eq!(a, int(&turned));
        let slanted: Vec<i64> = pts.chunks(2).flat_map(|p| [3 * p[0] - 4 * p[1], 4 * p[0] + 3 * p[1]]).collect();
        let r5 = IntRadius { num: (25 * e * e) as u128, den: 1 };
        assert_eq!(a, dbscan_int(&slanted, n, 2, IntMetric::Power(2), r5, min, Search::Tree, None, &mut || false).unwrap());
    }
}

#[test]
fn integer_weights_are_repeated_points() {
    let mut r = Rng(7);
    for _ in 0..rounds(400, 10) {
        let n = 1 + r.below(80);
        let pts: Vec<f64> = (0..2 * n).map(|_| r.below(14) as f64).collect();
        let w: Vec<f64> = (0..n).map(|_| 1.0 + r.below(4) as f64).collect();
        let p = Params::new(1.0 + r.below(3) as f64, 1 + r.below(12));
        let a = all_ways(&pts, 2, &p, Some(&w));
        let copies: Vec<f64> = (0..n).flat_map(|i| pts[2 * i..2 * i + 2].repeat(w[i] as usize)).collect();
        let b = all_ways(&copies, 2, &p, None);
        let first: Vec<usize> = w.iter().scan(0, |s, &x| { let v = *s; *s += x as usize; Some(v) }).collect();
        for i in 0..n {
            assert_eq!(a.labels[i], b.labels[first[i]]);
            assert_eq!(a.core.contains(&i), b.core.contains(&first[i]));
        }
    }
}

#[test]
fn permuting_changes_only_numbers_and_borders() {
    let mut r = Rng(8);
    for _ in 0..rounds(300, 6) {
        let n = 2 + r.below(150);
        let pts: Vec<f64> = (0..2 * n).map(|_| r.unit() * 12.0).collect();
        let mut perm: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            perm.swap(i, r.below(i + 1));
        }
        let moved: Vec<f64> = perm.iter().flat_map(|&i| pts[2 * i..2 * i + 2].to_vec()).collect();
        let p = Params::new(1.0, 1 + r.below(6));
        let (a, b) = (all_ways(&pts, 2, &p, None), all_ways(&moved, 2, &p, None));
        assert_eq!(a.n_clusters, b.n_clusters);
        let mut back: Vec<usize> = b.core.iter().map(|&k| perm[k]).collect();
        back.sort();
        assert_eq!(a.core, back);
        let mut name = vec![None; a.n_clusters];
        for (k, &i) in perm.iter().enumerate() {
            assert_eq!(a.labels[i] < 0, b.labels[k] < 0);
            if a.core.binary_search(&i).is_ok() {
                let l = a.labels[i] as usize;
                assert_eq!(*name[l].get_or_insert(b.labels[k]), b.labels[k]);
            }
        }
    }
}

#[test]
fn matrices_and_graphs() {
    let mut r = Rng(9);
    for _ in 0..500 {
        let n = r.below(60);
        let mut m = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..i {
                let v = r.below(8) as f64 * 0.5;
                m[i * n + j] = v;
                m[j * n + i] = v;
            }
        }
        let (eps, min) = (0.5 * (1 + r.below(3)) as f64, 1 + r.below(12));
        let w: Option<Vec<f64>> = (r.below(2) == 0).then(|| (0..n).map(|_| r.below(9) as f64 * 0.3 - 0.5).collect());
        let c = dbscan_matrix(&m, n, eps, min, w.as_deref(), &mut || false).unwrap();
        assert_eq!(ck::verify_matrix(&m, n, eps, w.as_deref(), min, &claim(&c)), Ok(()));
        // As lists: with some far pairs left out, the rows shuffled, and the diagonal present or not.
        let (mut indptr, mut indices, mut dist) = (vec![0], vec![], vec![]);
        let diagonal = r.below(2) == 0;
        for i in 0..n {
            let mut row: Vec<usize> = (0..n).filter(|&j| if i == j { diagonal } else { m[i * n + j] <= 2.5 }).collect();
            for k in (1..row.len()).rev() {
                row.swap(k, r.below(k + 1));
            }
            dist.extend(row.iter().map(|&j| m[i * n + j]));
            indices.extend(row);
            indptr.push(indices.len());
        }
        let g = Graph { n, indptr: &indptr, indices: &indices, distances: Some((&dist, eps)) };
        assert_eq!(dbscan_graph(&g, min, w.as_deref(), &mut || false).as_ref(), Ok(&c));
        assert_eq!(ck::verify_graph(&indptr, &indices, Some((&dist, eps)), w.as_deref(), min, &claim(&c)), Ok(()));
        let bare = dbscan_graph(&Graph { distances: None, ..g }, min, w.as_deref(), &mut || false).unwrap();
        assert_eq!(ck::verify_graph(&indptr, &indices, None, w.as_deref(), min, &claim(&bare)), Ok(()));
        assert_eq!(bare, dbscan_graph(&Graph { distances: Some((&dist, 2.5)), ..g }, min, w.as_deref(), &mut || false).unwrap());
    }
}

#[test]
fn larger_sets_agree() {
    let mut r = Rng(10);
    for (n, d, eps, min) in [(6000, 2, 0.02, 5), (6000, 2, 0.3, 40), (5000, 3, 0.08, 6), (4000, 1, 1e-4, 3), (3000, 6, 0.3, 5)] {
        let n = rounds(n, 4);
        let pts: Vec<f64> = (0..n * d).map(|k| if k % 3 == 0 { r.unit() } else { r.unit().powi(2) }).collect();
        let w: Vec<f64> = (0..n).map(|_| r.unit() * 2.0).collect();
        if n <= 4000 && (d != 2 || full_run()) {
            // The check itself on longer input.
            all_ways(&pts, d, &Params::new(eps, min), Some(&w));
        }
        for weights in [None, Some(&w[..])] {
            let go = |search| dbscan(&pts, n, d, &Params { search, ..Params::new(eps, min) }, weights, &mut || false);
            let b = go(Search::Brute).unwrap();
            assert_eq!(go(Search::Tree).as_ref(), Ok(&b));
            if d <= 3 {
                assert_eq!(go(Search::Grid).as_ref(), Ok(&b));
            }
        }
    }
}

#[test]
fn pairs_at_the_edge() {
    // eps next to the distance of two points, where rounding decides the wrong way without the exact test.
    let mut r = Rng(11);
    let mut wrong = 0;
    for round in 0..6000 {
        let d = 1 + r.below(40);
        let pts: Vec<f64> = (0..2 * d).map(|_| r.normal()).collect();
        let gaps = || (0..d).map(|k| (pts[k] - pts[d + k]).abs());
        let (metric, near) = match round % 3 {
            0 => (Metric::Euclidean, gaps().map(|g| g * g).sum::<f64>().sqrt()),
            1 => (Metric::Manhattan, gaps().sum()),
            _ => (Metric::Chebyshev, gaps().fold(0.0, f64::max)),
        };
        for eps in [near.next_down(), near, near.next_up()] {
            let p = Params { metric, ..Params::new(eps, 2) };
            let a = all_ways(&pts, d, &p, None);
            wrong += (a != all_ways(&pts, d, &Params { arithmetic: Arithmetic::Rounded, ..p }, None)) as usize;
        }
    }
    assert!(wrong > 500, "{wrong}");
}

#[test]
fn huge_whole_weights() {
    // Sums above 2^53 depend on the order, which is the ascending one for every method.
    let mut r = Rng(12);
    let big = 9007199254740992.0;
    for _ in 0..rounds(500, 10) {
        let n = 70 + r.below(60);
        let pts: Vec<f64> = (0..2 * n).map(|_| r.below(8) as f64).collect();
        let w: Vec<f64> = (0..n).map(|_| [1.0, 1.0, 3.0, big, -big, big / 2.0, -big / 2.0][r.below(7)]).collect();
        all_ways(&pts, 2, &Params::new(1.0 + r.below(3) as f64, 1 + r.below(5)), Some(&w));
    }
}

#[test]
fn radius_a_rounded_square_root() {
    // eps = fl(sqrt k) for integer points: whether two points at squared distance k are neighbours depends on the last bit of eps.
    let mut seen = [0; 2];
    for a in 0..40 {
        for b in 1..40 {
            let k = (a * a + b * b) as f64;
            let eps = k.sqrt();
            let c = all_ways(&[0.0, 0.0, a as f64, b as f64], 2, &Params::new(eps, 2), None);
            // Not trivial: eps*eps rounds to k, though it isn't k.
            if eps * eps == k && eps.fract() != 0.0 {
                seen[c.n_clusters] += 1;
            }
        }
    }
    assert!(seen[0] > 50 && seen[1] > 50, "{seen:?}");
}

/// Whole weights whose sizes add up to 2^53 exactly in f64, but not in truth: the order of adding counts.
#[test]
fn whole_weights_at_the_limit() {
    let big = 9007199254740992.0f64;
    let mut x = vec![1.0, 2.0, 0.0];
    let mut w = vec![big, -1.0, 1.0];
    for k in 0..97 {
        x.push(100.0 + 10.0 * k as f64);
        w.push(0.0);
    }
    if usize::BITS == 64 {
        // The ball of point 0 (x = 1): 2^53 - 1 + 1 in the order of the points.
        let c = all_ways(&x, 1, &Params::new(1.0, big as usize), Some(&w));
        assert_eq!((c.core, &c.labels[..4]), (vec![0, 2], &[0, 0, 0, -1][..]));
    }
    let mut r = Rng(13);
    for _ in 0..rounds(1500, 15) {
        let n = 70 + r.below(60);
        let pts: Vec<f64> = (0..n).map(|_| r.below(30) as f64).collect();
        let mut w: Vec<f64> = (0..n).map(|_| [1.0, -1.0, 0.0][r.below(3)]).collect();
        w[r.below(n)] = big - r.below(4) as f64;
        // Brings the sums back to small numbers where a rounded one shows
        w[r.below(n)] = -big + r.below(4) as f64;
        all_ways(&pts, 1, &Params::new(1.0 + r.below(3) as f64, 1 + r.below(4)), Some(&w));
    }
}

/// Rounding errors of the difference and of the sum decide at eps.
#[test]
fn points_just_outside() {
    let t = 2f64.powi(-60);
    assert_eq!(all_ways(&[1.0, -t], 1, &Params::new(1.0, 2), None).labels, [-1, -1]);
    assert_eq!(all_ways(&[1.0, t], 1, &Params::new(1.0, 2), None).labels, [0, 0]);
    assert_eq!(all_ways(&[0.0, 0.0, 1.0, 2f64.powi(-30)], 2, &Params::new(1.0, 2), None).labels, [-1, -1]);
}

/// `Auto` leaves the grid when its cells are crowded. All pairs would be 1.6e9 tests here; the requests count the work.
#[test]
fn auto_on_crowded_cells() {
    let n = 40_000;
    let equal = vec![0.5; 2 * n];
    // Two heaps in one cell, further apart than eps: found again and again by a grid.
    let heaps: Vec<f64> = (0..n).flat_map(|i| if i % 2 == 0 { [0.0, 0.0] } else { [0.8, 0.8] }).collect();
    let ones = vec![1.0; n];
    for (pts, min, w, clusters) in [(&equal, 5, Some(&ones[..]), 1), (&equal, n, None, 1), (&heaps, 1, None, 2)] {
        let run = |search| {
            let mut asked = 0;
            let c = dbscan(pts, n, 2, &Params { search, ..Params::new(1.0, min) }, w, &mut || { asked += 1; false }).unwrap();
            assert_eq!(c.n_clusters, clusters);
            (c, asked)
        };
        let (a, asked) = run(Search::Auto);
        let (b, tree) = run(Search::Tree);
        assert_eq!(a, b);
        // At most 2048 pairs of 2 coordinates per point for the grid, and the set-up. The first two sets never start with the grid.
        assert!(asked < tree + if min == 1 { 2 * 2048 * n / 65536 + 50 } else { 50 }, "{asked} {tree}");
    }
}

/// Real weights whose sums hit `min_samples` or miss it by a rounding: the exact sum decides, with every search.
#[test]
fn sums_at_the_threshold() {
    assert_eq!(all_ways(&[0.0; 10], 1, &Params::new(1.0, 1), Some(&[0.1; 10])).core.len(), 10);
    assert_eq!(all_ways(&[0.0; 10], 1, &Params::new(1.0, 7), Some(&[0.7; 10])).core.len(), 0);
    let mut r = Rng(17);
    let mut other = 0;
    for k in 0..3000 {
        let step = [0.1, 0.05, 0.01][k % 3];
        let n = 5 + r.below(40);
        let pts: Vec<f64> = (0..n).map(|_| r.below(6) as f64).collect();
        let w: Vec<f64> = (0..n).map(|_| (r.below(30) + 1) as f64 * step).collect();
        let ball: Vec<f64> = (0..n).filter(|&j| (pts[j] - pts[0]).abs() <= 1.0).map(|j| w[j]).collect();
        let min = (ball.iter().sum::<f64>().round() as usize).max(1);
        let c = all_ways(&pts, 1, &Params::new(1.0, min), Some(&w));
        other += (c.core.first() == Some(&0)) as usize ^ (ball.iter().fold(0.0, |s, x| s + x) >= min as f64) as usize;
    }
    // (else this test sees nothing that adding in f64 wouldn't)
    assert!(other > 0);
}
