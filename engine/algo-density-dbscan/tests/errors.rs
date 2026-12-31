//! Error cases, cancelling, and outputs the check must refuse.
mod common;
use common::*;
use dbscan::*;
use dbscan_check as ck;

/// More than any count here, also where usize has 32 bits.
const MANY: usize = if usize::BITS > 40 { (1u64 << 40) as usize } else { usize::MAX };

fn go(pts: &[f64], n: usize, d: usize, p: Params) -> Result<Clustering, Error> {
    dbscan(pts, n, d, &p, None, &mut || false)
}

#[test]
fn bad_input() {
    let p = Params::new(1.0, 2);
    for eps in [0.0, -0.0, -1.0, f64::NAN, f64::INFINITY] {
        assert_eq!(go(&[0.0], 1, 1, Params { eps, ..p }), Err(Error::BadEps));
        assert_eq!(dbscan_matrix(&[0.0], 1, eps, 1, None, &mut || false), Err(Error::BadEps));
    }
    assert_eq!(go(&[0.0], 1, 1, Params { min_samples: 0, ..p }), Err(Error::BadMinSamples));
    assert_eq!(go(&[0.0], 1, 1, Params { min_samples: usize::MAX, ..p }).unwrap().labels, [-1]);
    if usize::BITS == 64 {
        let weighted = |min_samples| dbscan(&[0.0], 1, 1, &Params { min_samples, ..p }, Some(&[1.0]), &mut || false).map(|c| c.labels);
        assert_eq!(weighted(((1u64 << 53) + 1) as usize), Err(Error::BadMinSamples));
        assert_eq!(weighted((1u64 << 53) as usize), Ok(vec![-1]));
    }
    // Above 2^53 only where usize has more than 53 bits.
    let most = dbscan(&[0.0], 1, 1, &Params { min_samples: usize::MAX, ..p }, Some(&[1.0]), &mut || false);
    assert_eq!(most.map(|c| c.labels), if usize::BITS > 53 { Err(Error::BadMinSamples) } else { Ok(vec![-1]) });
    for q in [0.5, f64::NAN, f64::NEG_INFINITY] {
        assert_eq!(go(&[0.0], 1, 1, Params { metric: Metric::Minkowski(q), ..p }), Err(Error::BadP));
    }
    assert_eq!(go(&[0.0, f64::NAN], 2, 1, p), Err(Error::NonFinite(1)));
    assert_eq!(go(&[f64::INFINITY], 1, 1, p), Err(Error::NonFinite(0)));
    assert_eq!(go(&[0.0; 3], 2, 2, p), Err(Error::Shape));
    assert_eq!(go(&[], 2, 0, p), Err(Error::Shape));
    assert_eq!(go(&[], 1 << 31, MANY, p), Err(Error::TooLarge));
    assert_eq!(go(&[], usize::MAX, 1, p), Err(Error::TooLarge));
    assert_eq!(dbscan(&[0.0], 1, 1, &p, Some(&[]), &mut || false), Err(Error::Shape));
    assert_eq!(dbscan(&[0.0], 1, 1, &p, Some(&[f64::NAN]), &mut || false), Err(Error::NonFinite(0)));
    assert_eq!(go(&[0.0; 80], 20, 4, Params { search: Search::Grid, ..p }), Err(Error::GridUnsupported));
    let int = |num, den, m| dbscan_int(&[0], 1, 1, m, IntRadius { num, den }, 1, Search::Auto, None, &mut || false);
    assert_eq!(int(0, 1, IntMetric::Chebyshev), Err(Error::BadEps));
    assert_eq!(int(1, 0, IntMetric::Chebyshev), Err(Error::BadEps));
    assert_eq!(int(1, 1, IntMetric::Power(0)), Err(Error::BadP));
}

#[test]
fn empty_and_noise() {
    let none = Clustering { labels: vec![], core: vec![], n_clusters: 0 };
    assert_eq!(go(&[], 0, 3, Params::new(1.0, 1)).as_ref(), Ok(&none));
    assert_eq!(dbscan_matrix(&[], 0, 1.0, 1, None, &mut || false).as_ref(), Ok(&none));
    assert_eq!(dbscan_graph(&Graph { n: 0, indptr: &[0], indices: &[], distances: None }, 1, None, &mut || false).as_ref(), Ok(&none));
    assert_eq!(go(&[0.0, 5.0], 2, 1, Params::new(1.0, 2)).unwrap().labels, [-1, -1]);
}

#[test]
fn bad_matrices_and_graphs() {
    let m = |v: &[f64]| dbscan_matrix(v, 2, 1.0, 1, None, &mut || false);
    assert_eq!(m(&[0., 1., 2., 0.]), Err(Error::Asymmetric(0, 1)));
    assert_eq!(m(&[0., -1., -1., 0.]), Err(Error::Negative(2)));
    assert_eq!(m(&[0., 1., f64::NAN, 0.]), Err(Error::NonFinite(2)));
    assert_eq!(m(&[0., 1., 1., 3.]), Err(Error::Diagonal(1)));
    // the place named is that of the wrong entry, on either side of the diagonal
    for at in [1, 2, 3, 5, 6, 7] {
        for (v, e) in [(f64::NAN, Error::NonFinite(at)), (f64::INFINITY, Error::NonFinite(at)), (-1.0, Error::Negative(at))] {
            let mut d = [0., 1., 1., 1., 0., 1., 1., 1., 0.];
            d[at] = v;
            assert_eq!(dbscan_matrix(&d, 3, 1.0, 1, None, &mut || false), Err(e));
        }
    }
    assert_eq!(m(&[0.]), Err(Error::Shape));
    assert_eq!(dbscan_matrix(&[], u32::MAX as usize, 1.0, 1, None, &mut || false), Err(Error::TooLarge));
    let g = |n, indptr: &[usize], indices: &[usize], d: Option<&[f64]>| {
        dbscan_graph(&Graph { n, indptr, indices, distances: d.map(|d| (d, 1.0)) }, 1, None, &mut || false).map(|c| c.labels)
    };
    assert_eq!(g(2, &[0, 1, 2], &[1, 0], None), Ok(vec![0, 0]));
    assert_eq!(g(2, &[0, 1, 1], &[1], None), Err(Error::Asymmetric(0, 1)));
    assert_eq!(g(2, &[0, 0, 1], &[0], None), Err(Error::Asymmetric(1, 0)));
    assert_eq!(g(2, &[0, 1, 2], &[1, 0], Some(&[1.0, 0.5])), Err(Error::Asymmetric(0, 1)));
    assert_eq!(g(2, &[0, 2, 3], &[1, 1, 0], None), Err(Error::Duplicate(0, 1)));
    assert_eq!(g(1, &[0, 1], &[0], Some(&[0.5])), Err(Error::Diagonal(0)));
    assert_eq!(g(2, &[0, 1, 2], &[1, 0], Some(&[-1.0, -1.0])), Err(Error::Negative(0)));
    for d in [&[1.0][..], &[1.0; 3]] {
        assert_eq!(g(2, &[0, 1, 2], &[1, 0], Some(d)), Err(Error::Shape));
    }
    assert_eq!(g(2, &[0, 1, 2], &[1, 0], Some(&[f64::INFINITY; 2])), Err(Error::NonFinite(0)));
    assert_eq!(g(2, &[0, 1, 2], &[1, 0], Some(&[1.0, f64::NAN])), Err(Error::NonFinite(1)));
    for (n, p, i) in [(2, &[0, 1][..], &[1][..]), (2, &[1, 1, 1], &[0]), (2, &[0, 2, 1], &[0]), (2, &[0, 0, 1], &[2]), (usize::MAX - 1, &[0], &[]), (1, &[0, 1], &[])] {
        assert!(matches!(g(n, p, i, None), Err(Error::Shape | Error::TooLarge)));
    }
}

/// Runs `f` once to count the requests, then stops it at many of them, always at the first and the last. `least`: the requests expected.
fn stop_everywhere(name: &str, least: usize, f: &dyn Fn(Cancel) -> Result<Clustering, Error>) {
    let mut polls = 0usize;
    f(&mut || { polls += 1; false }).unwrap();
    assert!(polls >= least, "{name}: {polls} requests");
    let parts = rounds(20, 4);
    for part in 0..=parts {
        let stop = 1 + (polls - 1) * part / parts;
        let mut k = 0;
        assert_eq!(f(&mut || { k += 1; k >= stop }), Err(Error::Cancelled), "{name}");
        assert_eq!(k, stop, "{name}");
    }
}

#[test]
fn cancelling() {
    let mut r = Rng(1);
    let n = rounds(6000, 2);
    let pts: Vec<f64> = (0..n * 2).map(|_| r.unit()).collect();
    let w: Vec<f64> = (0..n).map(|_| r.unit()).collect();
    let whole = vec![1.0; n];
    let work = 1 << 16;
    // Without a core point the first pass does everything: all pairs for brute force, the balls for the others.
    let ball = (n as f64 * n as f64 * 0.0314 * 2.0) as usize / work;
    for (search, least) in [(Search::Brute, 2 * n * n / work), (Search::Grid, ball), (Search::Tree, ball / 8)] {
        for weights in [None, Some(&w[..]), Some(&whole[..])] {
            let p = Params { search, ..Params::new(0.1, MANY) };
            stop_everywhere("first pass", least, &|c| dbscan(&pts, n, 2, &p, weights, c));
        }
        // The first pass is over at once here; the second one claims everything.
        let p = Params { search, ..Params::new(0.01, 1) };
        stop_everywhere("second pass", 2, &|c| dbscan(&pts, n, 2, &p, None, c));
    }
    let ints: Vec<i64> = pts.iter().map(|x| (x * 1e4) as i64).collect();
    let radius = IntRadius { num: 1_000_000, den: 1 };
    stop_everywhere("integers", 2 * n * n / work, &|c| dbscan_int(&ints, n, 2, IntMetric::Power(2), radius, MANY, Search::Brute, None, c));
    let m = rounds(1500, 2);
    let dist = vec![0.0; m * m];
    // Validation alone is half of m*m; with min 1 the passes add little.
    stop_everywhere("matrix", m * m / work, &|c| dbscan_matrix(&dist, m, 1.0, 1, None, c));
    let indptr: Vec<usize> = (0..=m).map(|i| i * m).collect();
    let indices: Vec<usize> = (0..m * m).map(|k| k % m).collect();
    let g = Graph { n: m, indptr: &indptr, indices: &indices, distances: Some((&dist, 1.0)) };
    // No edges at all: two rounds of set-up and two passes, each over all rows.
    let rows = rounds(1 << 20, 2);
    let empty = Graph { n: rows, indptr: &vec![0; rows + 1], indices: &[], distances: None };
    stop_everywhere("graph without edges", 4 * rows / work - 4, &|c| dbscan_graph(&empty, 1, None, c));
    let one = vec![1.0; m];
    let half = vec![0.5; m];
    stop_everywhere("graph", 4 * m * m / work, &|c| dbscan_graph(&g, 1, None, c));
    stop_everywhere("graph, whole weights", 5 * m * m / work, &|c| dbscan_graph(&g, 1, Some(&one), c));
    stop_everywhere("graph, real weights", 5 * m * m / work, &|c| dbscan_graph(&g, 1, Some(&half), c));
}

#[test]
fn when_the_grid_is_refused() {
    let go = |pts: &[f64], d, eps, metric, arithmetic, search| {
        dbscan(pts, pts.len() / d, d, &Params { metric, arithmetic, search, ..Params::new(eps, 1) }, None, &mut || false).map(|c| c.labels)
    };
    let line: Vec<f64> = (0..100).map(|k| (k % 2) as f64).collect();
    let far = [vec![-f64::MAX; 50], vec![f64::MAX; 50]].concat();
    for metric in [Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(3.0)] {
        for arithmetic in [Arithmetic::Exact, Arithmetic::Rounded] {
            assert_eq!(go(&far, 1, 1.0, metric, arithmetic, Search::Grid), Err(Error::GridUnsupported));
            assert_eq!(go(&far, 1, f64::MAX, metric, arithmetic, Search::Grid), Err(Error::GridUnsupported));
            assert!(go(&far, 1, 1.0, metric, arithmetic, Search::Auto).is_ok());
            for eps in [1e-200, 1e200] {
                let g = go(&line, 1, eps, metric, arithmetic, Search::Grid);
                let refused = metric == Metric::Euclidean && arithmetic == Arithmetic::Rounded;
                assert_eq!(g == Err(Error::GridUnsupported), refused, "{metric:?} {arithmetic:?} {eps}");
            }
        }
    }
    let ints: Vec<i64> = (0..100).collect();
    let r = dbscan_int(&ints, 100, 1, IntMetric::Chebyshev, IntRadius { num: 1, den: 1 }, 1, Search::Grid, None, &mut || false);
    assert_eq!(r, Err(Error::GridUnsupported));
}

#[test]
fn check_refuses_broken_results() {
    // Two clusters of four with a border point between them, at exactly eps from both, and one far point.
    let pts = [0.0f64, 0.5, 1.0, 1.5, 3.0, 4.5, 5.0, 5.5, 6.0, 20.0];
    let good = dbscan(&pts, 10, 1, &Params::new(1.5, 4), None, &mut || false).unwrap();
    assert_eq!(good.core, [0, 1, 2, 3, 5, 6, 7, 8]);
    assert_eq!(good.labels, [0, 0, 0, 0, 0, 1, 1, 1, 1, -1]);
    let int: Vec<i64> = pts.iter().map(|x| (x * 2.0) as i64).collect();
    let matrix: Vec<f64> = (0..100).map(|k| (pts[k / 10] - pts[k % 10]).abs()).collect();
    let (indptr, indices): (Vec<usize>, Vec<usize>) = ((0..=10).map(|i| 10 * i).collect(), (0..100).map(|k| k % 10).collect());
    // Every entry point of the check must give the same verdict.
    let see = |labels: &[i64], core: &[usize], k| {
        let c = ck::Claim { labels, core, n_clusters: k };
        let v = ck::verify_matrix(&matrix, 10, 1.5, None, 4, &c);
        for test in [ck::Test::Exact(0), ck::Test::Exact(1), ck::Test::Exact(2), ck::Test::Rounded(0), ck::Test::Rounded(1), ck::Test::Rounded(2), ck::Test::Power(3.0), ck::Test::Power(2.5), ck::Test::Power(1e4)] {
            assert_eq!(v, ck::verify_points(&pts, 1, test, 1.5, None, 4, &c));
        }
        for p in 0..4 {
            assert_eq!(v, ck::verify_int(&int, 1, p, (3u128.pow(p.max(1)), 1), None, 4, &c));
        }
        assert_eq!(v, ck::verify_graph(&indptr, &indices, Some((&matrix, 1.5)), None, 4, &c));
        assert_eq!(v, ck::verify_matrix(&matrix, 10, 1.5, Some(&[1.0; 10]), 4, &c));
        v
    };
    assert_eq!(see(&good.labels, &good.core, 2), Ok(()));
    let core = &good.core[..];
    // Joined through the border point only.
    assert_eq!(see(&[0, 0, 0, 0, 0, 0, 0, 0, 0, -1], core, 1), Err(ck::Fault::Merged(0)));
    // The border point in the later cluster, or noise.
    assert_eq!(see(&[0, 0, 0, 0, 1, 1, 1, 1, 1, -1], core, 2), Err(ck::Fault::Border(4)));
    assert_eq!(see(&[0, 0, 0, 0, -1, 1, 1, 1, 1, -1], core, 2), Err(ck::Fault::Border(4)));
    assert_eq!(see(&[1, 1, 1, 1, 0, 0, 0, 0, 0, -1], core, 2), Err(ck::Fault::Numbering(1)));
    assert_eq!(see(&[0, 0, 0, 0, 0, 1, 1, 1, 1, 0], core, 2), Err(ck::Fault::Noise(9)));
    assert_eq!(see(&[-1, 0, 0, 0, 0, 1, 1, 1, 1, -1], core, 2), Err(ck::Fault::Noise(0)));
    assert_eq!(see(&[0, 0, 1, 1, 0, 2, 2, 2, 2, -1], core, 3), Err(ck::Fault::Split(0, 2)));
    assert_eq!(see(&good.labels, core, 3), Err(ck::Fault::Numbering(2)));
    assert_eq!(see(&good.labels, core, 1), Err(ck::Fault::LabelRange(5)));
    assert_eq!(see(&[0, 0, 0, 0, 0, 1, 1, 1, 1, -2], core, 2), Err(ck::Fault::LabelRange(9)));
    assert_eq!(see(&good.labels[..9], core, 2), Err(ck::Fault::Length));
    assert_eq!(see(&good.labels, &[1, 0, 2, 3, 5, 6, 7, 8], 2), Err(ck::Fault::Core(0)));
    assert_eq!(see(&good.labels, &core[..7], 2), Err(ck::Fault::Core(8)));
    // The answer for an open ball (0 has 1.5 at exactly eps), and for balls without the point itself.
    let open = dbscan(&pts, 10, 1, &Params::new(1.5f64.next_down(), 4), None, &mut || false).unwrap();
    assert_eq!(see(&open.labels, &open.core, open.n_clusters), Err(ck::Fault::Core(0)));
    let without = dbscan(&pts, 10, 1, &Params::new(1.5, 5), None, &mut || false).unwrap();
    assert_eq!(see(&without.labels, &without.core, without.n_clusters), Err(ck::Fault::Core(0)));
    // Weights ignored.
    let w = [1.0, 1.0, 1.0, 1.0, -9.0, 1.0, 1.0, 1.0, 1.0, 5.0];
    let c = claim(&good);
    assert_eq!(ck::verify_points(&pts, 1, ck::Test::Exact(2), 1.5, Some(&w), 4, &c), Err(ck::Fault::Core(3)));
    let weighted = dbscan(&pts, 10, 1, &Params::new(1.5, 4), Some(&w), &mut || false).unwrap();
    assert_eq!(ck::verify_points(&pts, 1, ck::Test::Exact(2), 1.5, Some(&w), 4, &claim(&weighted)), Ok(()));
    // The rounded answer to an exact question.
    let edge = [0.0, 0.0, 0.6, 0.8];
    let rounded = Params { arithmetic: Arithmetic::Rounded, ..Params::new(1.0, 2) };
    let r = dbscan(&edge, 2, 2, &rounded, None, &mut || false).unwrap();
    assert_eq!(r.labels, [0, 0]);
    assert_eq!(ck::verify_points(&edge, 2, ck::Test::Rounded(2), 1.0, None, 2, &claim(&r)), Ok(()));
    assert_eq!(ck::verify_points(&edge, 2, ck::Test::Exact(2), 1.0, None, 2, &claim(&r)), Err(ck::Fault::Core(0)));
}

#[test]
fn random_shapes_never_panic() {
    let mut r = Rng(77);
    let odd = [0.0, -0.0, 1.0, -1.0, f64::NAN, f64::INFINITY, f64::MAX, f64::MIN, f64::MIN_POSITIVE, 5e-324, 1e-160, 1e160, 0.1];
    let mut ok = 0;
    for _ in 0..rounds(60000, 10) {
        let clean = r.below(4) > 0;
        let pick = |r: &mut Rng| loop {
            let v = odd[r.below(odd.len())];
            if !clean || v.is_finite() {
                return v;
            }
        };
        let (n, d) = (r.below(90), r.below(5));
        let len = if r.below(10) == 0 { r.below(50) } else { n * d };
        let pts: Vec<f64> = (0..len).map(|_| pick(&mut r)).collect();
        let w: Option<Vec<f64>> = (r.below(3) == 0).then(|| (0..n).map(|_| pick(&mut r)).collect());
        let p = Params {
            eps: pick(&mut r).abs(),
            min_samples: r.below(6),
            metric: [Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(pick(&mut r)), Metric::Minkowski(3.5)][r.below(5)],
            arithmetic: [Arithmetic::Exact, Arithmetic::Rounded][r.below(2)],
            search: [Search::Auto, Search::Brute, Search::Grid, Search::Tree][r.below(4)],
        };
        let c = dbscan(&pts, n, d, &p, w.as_deref(), &mut || false);
        if c.is_ok() {
            ok += 1;
            if p.search != Search::Brute {
                assert_eq!(c, dbscan(&pts, n, d, &Params { search: Search::Brute, ..p }, w.as_deref(), &mut || false), "{p:?} {n} {d} {pts:?} {w:?}");
            }
        }
        let ints: Vec<i64> = pts.iter().map(|&x| x as i64).collect();
        let radius = IntRadius { num: [0, 1, 9, u128::MAX][r.below(4)], den: [0, 1, 3, u128::MAX][r.below(4)] };
        let metric = [IntMetric::Chebyshev, IntMetric::Power(r.below(4) as u32), IntMetric::Power(u32::MAX)][r.below(3)];
        let _ = dbscan_int(&ints, n, d, metric, radius, p.min_samples, p.search, w.as_deref(), &mut || false);
        let _ = dbscan_matrix(&pts, r.below(12), p.eps, p.min_samples, None, &mut || false);
        let indices: Vec<usize> = (0..r.below(6)).map(|_| r.below(4)).collect();
        let indptr: Vec<usize> = (0..r.below(6)).map(|_| r.below(5)).collect();
        let _ = dbscan_graph(&Graph { n: r.below(6), indptr: &indptr, indices: &indices, distances: None }, 1, None, &mut || false);
    }
    assert!(ok > rounds(10000, 10), "{ok}");
}
