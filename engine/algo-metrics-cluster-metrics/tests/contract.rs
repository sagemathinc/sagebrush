//! Errors and their order, cancelling, invariance, extreme input. Fixed numbers for every function are in values.rs.
use cluster_metrics::*;

fn never() -> bool {
    false
}
fn ch(x: &[f64], d: usize, y: &[i64]) -> Result<f64, Error> {
    calinski_harabasz(x, d, y, &mut never)
}
fn db(x: &[f64], d: usize, y: &[i64]) -> Result<f64, Error> {
    davies_bouldin(x, d, y, &mut never)
}
fn sil(x: &[f64], d: usize, metric: Metric, y: &[i64]) -> Result<Silhouette, Error> {
    silhouette(Data::Points { x, d, metric }, y, &mut never)
}
fn manhattan(x: &[f64], d: usize, y: &[i64]) -> Result<f64, Error> {
    sil(x, d, Metric::Manhattan, y).map(|s| s.score)
}
fn table(a: &[i64], b: &[i64]) -> Contingency {
    Contingency::from_labels(a, b, &mut never).unwrap()
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
}

#[test]
fn errors_and_their_order() {
    let nan = f64::NAN;
    for f in [ch, db, manhattan] {
        assert_eq!(f(&[nan; 5], 2, &[0, 0, 0]), Err(Error::Length));
        assert_eq!(f(&[nan; 3], 0, &[0, 0, 0]), Err(Error::Length));
        assert_eq!(f(&[], 0, &[]), Err(Error::Length));
        assert_eq!(f(&[], usize::MAX, &[1, 2]), Err(Error::Length));
        assert_eq!(f(&[], 3, &[]), Err(Error::Clusters { clusters: 0, points: 0 }));
        assert_eq!(f(&[nan; 3], 1, &[7, 7, 7]), Err(Error::Clusters { clusters: 1, points: 3 }));
        assert_eq!(f(&[nan; 3], 1, &[7, 8, 9]), Err(Error::Clusters { clusters: 3, points: 3 }));
        assert_eq!(f(&[0.0, nan, f64::INFINITY], 1, &[7, 8, 8]), Err(Error::NotFinite(1)));
        assert_eq!(f(&[0.0, 1.0, f64::NEG_INFINITY], 1, &[7, 8, 8]), Err(Error::NotFinite(2)));
    }
    let m = |d: &[f64]| silhouette(Data::Distances(d), &[0, 0, 1], &mut never);
    assert_eq!(m(&[0.0; 8]), Err(Error::Length));
    assert_eq!(m(&[0.0, -1.0, 0.0, 0.0, 5.0, 0.0, 0.0, 0.0, nan]), Err(Error::NotFinite(8)));
    assert_eq!(m(&[0.0, 1.0, 0.0, 0.0, 5.0, -1.0, 0.0, 0.0, 0.0]), Err(Error::Negative(5)));
    assert_eq!(m(&[0.0, 1.0, 0.0, 0.0, 1e-300, 1.0, 0.0, 0.0, 0.0]), Err(Error::Diagonal(1)));
    assert_eq!(silhouette(Data::Distances(&[]), &[], &mut never), Err(Error::Clusters { clusters: 0, points: 0 }));
    assert_eq!(silhouette(Data::Distances(&[1.0]), &[], &mut never), Err(Error::Length));
    assert_eq!(Contingency::from_labels(&[1], &[], &mut never), Err(Error::Length));
    assert_eq!(Contingency::from_counts(2, 2, &[(0, 0, 1), (2, 0, 0)]), Err(Error::Table(1)));
    assert_eq!(Contingency::from_counts(2, 2, &[(0, 0, 1), (0, 2, 0)]), Err(Error::Table(1)));
    assert_eq!(Contingency::from_counts(2, 2, &[(0, 0, MAX_POINTS), (1, 0, 1)]), Err(Error::TooMany));
    assert_eq!(Contingency::from_counts(2, 2, &[(0, 0, u64::MAX), (1, 0, u64::MAX)]), Err(Error::TooMany));
    for beta in [-1.0, nan, f64::INFINITY, -0.1] {
        assert_eq!(table(&[1, 2], &[1, 1]).homogeneity_completeness_v(beta, &mut || false), Err(Error::Beta));
    }
}

/// The largest table: all integer arithmetic at its limits.
#[test]
fn largest_total() {
    let h = MAX_POINTS / 2;
    let t = Contingency::from_counts(2, 2, &[(0, 1, h), (1, 0, h)]).unwrap();
    assert_eq!((t.adjusted_rand(), t.rand(), t.fowlkes_mallows(), t.normalized_mutual_info(Mean::Max, &mut || false).unwrap()), (1.0, 1.0, 1.0, 1.0));
    let q = MAX_POINTS / 4;
    let t = Contingency::from_counts(2, 2, &[(0, 0, q), (0, 1, q), (1, 0, q), (1, 1, q)]).unwrap();
    assert_eq!(t.mutual_info(&mut || false).unwrap(), 0.0);
    let n = MAX_POINTS as u128;
    let same = n * (n / 4) - n;
    assert_eq!(t.pair_confusion()[1][1], same);
    assert!(t.adjusted_rand() < 0.0 && t.adjusted_rand() > -1e-9);
    // E is (R-1)(C-1)/(2N) up to a relative error of order 1/N.
    let e = t.expected_mutual_info(&mut never).unwrap();
    assert!((e * 2.0 * MAX_POINTS as f64 - 1.0).abs() < 1e-8, "{e}");
}

#[test]
fn renaming_reordering_exchanging() {
    let mut r = Rng(1);
    for _ in 0..200 {
        let n = 5 + r.below(200) as usize;
        let (ka, kb) = (1 + r.below(9), 1 + r.below(9));
        let a: Vec<i64> = (0..n).map(|_| r.below(ka) as i64).collect();
        let b: Vec<i64> = (0..n).map(|_| r.below(kb) as i64).collect();
        let (t, s) = (table(&a, &b), table(&b, &a));
        // far apart names in the same order: the same table
        let far = |v: &[i64]| v.iter().map(|&l| (l - 4) * (i64::MAX / 5)).collect::<Vec<_>>();
        assert_eq!(t, table(&far(&a), &far(&b)));
        assert_eq!((t.rand(), t.adjusted_rand()), (s.rand(), s.adjusted_rand()));
        let close = |x: f64, y: f64| (x - y).abs() <= 1e-14 * (1.0 + x.abs());
        for m in [Mean::Arithmetic, Mean::Geometric, Mean::Min, Mean::Max] {
            assert!(close(t.normalized_mutual_info(m, &mut || false).unwrap(), s.normalized_mutual_info(m, &mut || false).unwrap()));
            let ami = |t: &Contingency| t.adjusted_mutual_info(m, Rule::Exact, &mut never).unwrap();
            // near a vanishing denominator rounding is magnified
            let slack = 1e-13 * (1.0 + ami(&t).abs()).powi(2) * n as f64;
            assert!((ami(&t) - ami(&s)).abs() <= slack, "{m:?} {} {}", ami(&t), ami(&s));
        }
        let (h, c, v) = t.homogeneity_completeness_v(1.0, &mut || false).unwrap();
        let (h2, c2, v2) = s.homogeneity_completeness_v(1.0, &mut || false).unwrap();
        assert!(close(h, c2) && close(c, h2) && close(v, v2));
        assert!(close(v, t.normalized_mutual_info(Mean::Arithmetic, &mut || false).unwrap()));
    }
}

/// Scaling by powers of two and exact shifts change nothing but the last bits.
#[test]
fn scaling_and_shifting() {
    let mut r = Rng(2);
    for t in 0..60 {
        let (n, d) = (4 + r.below(60) as usize, 1 + r.below(4) as usize);
        let y: Vec<i64> = (0..n).map(|i| if i < 2 { i as i64 } else { r.below(3) as i64 }).collect();
        let x: Vec<f64> = (0..n * d).map(|_| r.below(4096) as f64 / 64.0).collect();
        if y.iter().collect::<std::collections::BTreeSet<_>>().len() == n {
            continue;
        }
        let all = |x: &[f64]| (sil(x, d, Metric::Euclidean, &y).unwrap(), db(x, d, &y).unwrap());
        let base = all(&x);
        for e in [-1000, -500, -30, 30, 500, 1000] {
            let z: Vec<f64> = x.iter().map(|v| v * 2f64.powi(e)).collect();
            let got = all(&z);
            assert!((got.0.score - base.0.score).abs() < 1e-14 && (got.1 / base.1 - 1.0).abs() < 1e-14, "{t} {e}");
            assert!((ch(&z, d, &y).unwrap() / ch(&x, d, &y).unwrap() - 1.0).abs() < 1e-14);
        }
        for shift in [2f64.powi(27), -(2f64.powi(40))] {
            let z: Vec<f64> = x.iter().map(|v| v + shift).collect();
            let got = all(&z);
            assert_eq!(got.0, base.0);
            assert!((got.1 / base.1 - 1.0).abs() < 1e-14);
            assert!((ch(&z, d, &y).unwrap() / ch(&x, d, &y).unwrap() - 1.0).abs() < 1e-14);
        }
    }
}

/// Centroids 2/3 and 2/3 + 2^-200/3 agree in all 106 bits kept, and are still different.
#[test]
fn centroids_apart_by_very_little() {
    let e = 2f64.powi(-200);
    let v = db(&[1.0, 1.0, 0.0, 1.0, 1.0, e], 1, &[0, 0, 0, 1, 1, 1]).unwrap();
    assert!((v * e / (8.0 / 3.0) - 1.0).abs() < 2e-15, "{v:e}");
    assert_eq!(db(&[1.0, 1.0, 0.0, 1.0, 0.0, 1.0], 1, &[0, 0, 0, 1, 1, 1]), Ok(0.0));
    // B = e^2/6 from centroids e/6 from the mean of all points, W = 4/3.
    let v = ch(&[1.0, 1.0, 0.0, 1.0, 1.0, e], 1, &[0, 0, 0, 1, 1, 1]).unwrap();
    assert!((v / 2f64.powi(-401) - 1.0).abs() < 2.1e-15, "{v:e}");
    // 1 + u/3 and that plus 2^-80/3: here the third parts decide. S = 4u/9 and 2/3 + 2u/9.
    let u = f64::EPSILON;
    let v = db(&[1.0, 1.0, 1.0 + u, 2.0, 2f64.powi(-80), 1.0 + u], 1, &[0, 0, 0, 1, 1, 1]).unwrap();
    assert!((v / (2f64.powi(81) * (1.0 + u)) - 1.0).abs() < 2.1e-15, "{v:e}");
}

/// Means that differ by a part of the smallest double, beside a column of ones: S = 4m/9 and 0, their distance m/3, B = 2m^2/15, W = 2m^2/3.
#[test]
fn centroids_apart_by_less_than_any_double() {
    let m = f64::from_bits(1);
    for sign in [1.0, -1.0] {
        let x = [1.0, 0.0, 1.0, 0.0, 1.0, sign * m, 1.0, 0.0, 1.0, 0.0];
        let (v, w) = (db(&x, 2, &[0, 0, 0, 1, 1]).unwrap(), ch(&x, 2, &[0, 0, 0, 1, 1]).unwrap());
        // 4/3 and 3/5, had the distances themselves not lost their digits
        assert!(v > 0.9 && v < 1.4 && w > 0.3 && w < 0.7, "{v} {w}");
    }
    // Without distances lost in the same way: S = 1/2 and 0 in another column, and centroids that differ only by m/2.
    let x = [0.0, 0.0, 1.0, m, 0.5, 0.0, 0.5, 0.0];
    let v = db(&x, 2, &[0, 0, 1, 1]).unwrap();
    assert_eq!(v, f64::INFINITY);
    assert_eq!(db(&[0.0, 0.0, 1.0, 0.0, 0.5, 0.0, 0.5, 0.0], 2, &[0, 0, 1, 1]), Ok(0.0));
}

/// Points with very many columns are worked through in pieces: the same values as from the matrix of distances, summed here.
#[test]
fn many_columns() {
    let mut r = Rng(12);
    for d in [8191usize, 8192, 8193, 16385, 70_000] {
        let n = 19;
        let x: Vec<f64> = (0..n * d).map(|_| r.unit()).collect();
        let y: Vec<i64> = (0..n as i64).map(|i| i64::from(i < 9)).collect();
        let dist = |p: usize, q: usize| (0..d).map(|j| (x[p * d + j] - x[q * d + j]).powi(2)).sum::<f64>().sqrt();
        let m: Vec<f64> = (0..n * n).map(|i| dist(i / n, i % n)).collect();
        let want = silhouette(Data::Distances(&m), &y, &mut never).unwrap();
        let wide: Vec<f64> = x.iter().map(|v| v * 2f64.powi(410)).collect();
        for x in [&x, &wide] {
            let got = sil(x, d, Metric::Euclidean, &y).unwrap();
            for (a, b) in got.samples.iter().zip(&want.samples) {
                assert!((a - b).abs() < 1e-12, "{d}: {a} {b}");
            }
        }
    }
}

/// Clusters that are constant but for one point, by one unit in the last place: every distance to a centroid lies in the low bits of the mean.
/// Cluster A is m times c and once c + s (or m times c + s and once c), cluster B twice c + 10 s.
#[test]
fn nearly_constant_clusters() {
    for m in [1usize, 60, 1000, 100_000] {
        let q = (m + 1) as f64;
        for (c, s) in [(1.0, f64::EPSILON), (2f64.powi(40), 1.0), (2f64.powi(52), 1.0), (0.0, 1.0), (-1.0, -f64::EPSILON)] {
            for (few, gap) in [(c + s, 10.0 * q - 1.0), (c, 9.0 * q + 1.0)] {
                let many = if few == c { c + s } else { c };
                let x: Vec<f64> = (0..m + 3).map(|i| if i > m { c + 10.0 * s } else if i == m { few } else { many }).collect();
                let y: Vec<i64> = (0..m + 3).map(|i| i64::from(i > m)).collect();
                let want = 2.0 * m as f64 / (q * gap);
                let got = db(&x, 1, &y).unwrap();
                assert!((got / want - 1.0).abs() < 2.1e-15, "{m} {c} {s} {got:e} {want:e}");
                // W = s^2 m / q, and B = s^2 (gap / q)^2 2 q / (q + 2)
                let want = 2.0 * gap * gap / (q + 2.0) / m as f64 * q;
                let got = ch(&x, 1, &y).unwrap();
                assert!((got / want - 1.0).abs() < 2.1e-15, "{m} {c} {s} {got:e} {want:e}");
            }
        }
    }
}

/// Means just below and just above the middle of two doubles: rounded parts of 1 and nearly -1 units cancel.
#[test]
fn centroids_on_both_sides_of_a_tie() {
    let m = 50_000;
    let e = f64::EPSILON;
    let x: Vec<f64> = (0..4 * m + 2).map(|i| if i < m || (2 * m + 1..3 * m + 2).contains(&i) { 1.0 + e } else { 1.0 }).collect();
    let y: Vec<i64> = (0..4 * m + 2).map(|i| i64::from(i > 2 * m)).collect();
    // q = 2 m + 1, centroids m/q and (m + 1)/q in units of e, S = 2 m (m + 1)/q^2 for both, 1/q apart
    let (m, q) = (m as f64, (2 * m + 1) as f64);
    let want = 4.0 * m * (m + 1.0) / q;
    let got = db(&x, 1, &y).unwrap();
    assert!((got / want - 1.0).abs() < 2.1e-15, "{got:e} {want:e}");
}

/// Equal centroids that are no doubles: their sums are formed again once, not for each pair.
#[test]
fn equal_centroids_of_many_clusters_cost_no_more() {
    let k = 1500usize;
    let x: Vec<f64> = (0..3 * k).map(|i| f64::from(i % 3 == 2)).collect();
    let y: Vec<i64> = (0..3 * k).map(|i| i as i64 / 3).collect();
    let mut polls = 0u64;
    let v = davies_bouldin(&x, 1, &y, &mut || {
        polls += 1;
        false
    });
    assert_eq!(v, Ok(0.0));
    // K^2/2 pairs are 17 polls, and 64 units per pair would be a thousand.
    assert!(polls < 60, "{polls}");
    let mut polls = 0u64;
    let v = calinski_harabasz(&x, 1, &y, &mut || {
        polls += 1;
        false
    });
    assert_eq!(v, Ok(0.0));
    assert!(polls < 60, "{polls}");
}

/// A factor whose multiples by small integers are exact, and whose square needs all bits.
const F: f64 = 1.0 + 1.0 / (1u64 << 40) as f64;

/// Numbers whose squares leave the range of doubles beside ordinary ones, so that the data can't be scaled as a whole.
#[test]
fn small_and_large_groups_in_one_data_set() {
    for h in [F * 2f64.powi(-530), F * 2f64.powi(-560), F * 2f64.powi(530), F * 2f64.powi(560)] {
        let far = if h < 1.0 { 1.0 } else { 0.0 };
        // Clusters {0, 2h, 4h}, {100h, 102h} and one far point (or one at 0).
        let x = [100.0 * h, 102.0 * h, 104.0 * h, 200.0 * h, 202.0 * h, far];
        let y = [0, 0, 0, 1, 1, 2];
        let b = |v: f64| if h < 1.0 { v } else { v.min(1e300) };
        // a and b in units of h; for large h the point at 0 is 100 and more away and never closer than the other cluster but for cluster 0
        let own = [(3.0, 101.0, 100.0), (2.0, 99.0, 102.0), (3.0, 97.0, 104.0), (2.0, 98.0, 200.0), (2.0, 100.0, 202.0)];
        for m in [Metric::Euclidean, Metric::Manhattan] {
            let got = sil(&x, 1, m, &y).unwrap().samples;
            for (i, (a, other, zero)) in own.into_iter().enumerate() {
                let near = if h < 1.0 { b(other) } else { other.min(zero) };
                assert!((got[i] - (near - a) / near).abs() < 11.0 * 2f64.powi(-53), "{h:e} {m:?} {i} {}", got[i]);
            }
            assert_eq!(got[5], 0.0);
        }
        // Only the two groups count: S = 4/3 h and h, 99 h apart. With the far point nearly at rest.
        if h < 1.0 {
            let got = db(&x, 1, &y).unwrap();
            let want = 2.0 * (4.0 / 3.0 + 1.0) / 99.0 / 3.0;
            assert!((got / want - 1.0).abs() < 2.1e-15, "{h:e} {got:e} {want:e}");
        }
    }
}

/// Rand and adjusted Rand index are the doubles nearest to the exact quotients (values from Python's integer division).
#[test]
fn rand_indices_are_correctly_rounded() {
    let at = |rows: &[&[u64]]| {
        let cells: Vec<_> = rows.iter().enumerate().flat_map(|(i, r)| r.iter().enumerate().map(move |(j, &c)| (i, j, c))).collect();
        let t = Contingency::from_counts(rows.len(), rows[0].len(), &cells).unwrap();
        (t.rand(), t.adjusted_rand())
    };
    assert_eq!(at(&[&[47763590, 105332262], &[13863304, 103333989]]), (0.5069652386758563, 0.008756058887263085));
    assert_eq!(at(&[&[24985137, 24423541], &[312721387, 757029762]]), (0.5790045239454255, 0.0314423735048306));
    assert_eq!(at(&[&[17073, 2294, 5929], &[2657, 10505, 2432], &[9996, 9968, 6470]]), (0.6004374705076411, 0.12580008576560456));
    assert_eq!(at(&[&[195668427, 146110400, 11212389], &[131479185, 22517357, 51526030], &[156068326, 227998392, 137907303]]), (0.5552439815373653, 0.04894821063874204));
    assert_eq!(at(&[&[5, 40000001], &[40000003, 6]]), (0.9999997250000859, 0.9999994500001719));
}

/// 1 by structure is exactly 1, although MI and the entropies are rounded.
#[test]
fn exactly_one_for_nested_partitions() {
    let mut r = Rng(7);
    for _ in 0..500 {
        let n = 10 + r.below(300) as usize;
        let k = 2 + r.below(12);
        let fine: Vec<i64> = (0..n).map(|i| if i < 4 { i as i64 } else { r.below(k + 2) as i64 }).collect();
        let coarse: Vec<i64> = fine.iter().map(|l| l / 2).collect();
        let (t, s) = (table(&coarse, &fine), table(&fine, &coarse));
        assert_eq!((t.normalized_mutual_info(Mean::Min, &mut || false).unwrap(), s.normalized_mutual_info(Mean::Min, &mut || false).unwrap()), (1.0, 1.0));
        assert_eq!((t.homogeneity_completeness_v(1.0, &mut || false).unwrap().0, s.homogeneity_completeness_v(1.0, &mut || false).unwrap().1), (1.0, 1.0));
        let e = table(&fine, &fine.iter().map(|l| -l).collect::<Vec<_>>());
        for beta in [3.0, 0.1, 3.181790997014128, r.unit(), 10.0 * r.unit(), 1e300 * r.unit()] {
            assert_eq!(e.homogeneity_completeness_v(beta, &mut || false), Ok((1.0, 1.0, 1.0)), "{beta}");
        }
        for m in [Mean::Arithmetic, Mean::Geometric, Mean::Min, Mean::Max] {
            assert_eq!(e.normalized_mutual_info(m, &mut || false).unwrap(), 1.0);
        }
    }
}

/// n/e - 1 near 1e-10 in every cell: the cubic term of its series still counts (values of a 60-digit sum over the definition).
#[test]
fn mutual_information_of_large_nearly_independent_tables() {
    for (c, want) in [
        ([315226322u64, 786171464, 102978620, 256827704], 1.5637022143487501681e-20),
        ([261608253, 391399071, 97400109, 145722896], 7.2795818223096971561e-20),
        ([1137055840, 347070167, 310630087, 94815428], 2.1638259484875423182e-21),
    ] {
        let t = Contingency::from_counts(2, 2, &[(0, 0, c[0]), (0, 1, c[1]), (1, 0, c[2]), (1, 1, c[3])]).unwrap();
        assert!((t.mutual_info(&mut || false).unwrap() / want - 1.0).abs() < 23.0 * 2f64.powi(-53), "{c:?} {:e}", t.mutual_info(&mut || false).unwrap());
    }
}

/// E for 2 x 2 tables of more than 2^26 points (values of check/large.py's 50-digit sums).
#[test]
fn expectation_for_large_tables() {
    for (a, b, n, want) in [(500_000_003u64, 700_000_001, 1_500_000_007, 3.3333333216898148565e-10), (90_000_001, 70_000_003, 200_000_033, 2.499999609008416361e-9), (1_000_003, 900_000_007, 2_000_000_011, 2.5000012530832762609e-10)] {
        let low = (a + b).saturating_sub(n);
        let t = Contingency::from_counts(2, 2, &[(0, 0, low), (0, 1, a - low), (1, 0, b - low), (1, 1, n + low - a - b)]).unwrap();
        let got = t.expected_mutual_info(&mut never).unwrap();
        assert!((got / want - 1.0).abs() < 2e-15, "{a} {b} {n} {got:e} {want:e}");
    }
}

/// Points and their distance matrix give the same silhouettes; long clusters use full blocks.
#[test]
fn points_against_matrix() {
    let mut r = Rng(3);
    for n in [3usize, 17, 300, 1500] {
        let d = 3;
        let x: Vec<f64> = (0..n * d).map(|_| r.unit()).collect();
        let y: Vec<i64> = (0..n).map(|i| (i % 2) as i64).collect();
        let mut m = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..n {
                m[i * n + j] = (0..d).map(|k| (x[i * d + k] - x[j * d + k]).abs()).sum();
            }
        }
        let a = sil(&x, d, Metric::Manhattan, &y).unwrap();
        let b = silhouette(Data::Distances(&m), &y, &mut never).unwrap();
        assert!(a.samples.iter().zip(&b.samples).all(|(p, q)| (p - q).abs() < 1e-14));
    }
}

/// 3000 additions of 0.1 drift by many units in the last place when the rounding errors are not kept.
#[test]
fn long_sums_do_not_drift() {
    let n = 3002;
    let x: Vec<f64> = (0..n).map(|i| [0.0, 0.3].get(i).copied().unwrap_or(0.1)).collect();
    let y: Vec<i64> = (0..n).map(|i| i64::from(i > 1)).collect();
    for (m, a, b) in [(Metric::Euclidean, 0.3, 0.1), (Metric::Manhattan, 0.3, 0.1), (Metric::SquaredEuclidean, 0.09, 0.01)] {
        let s = sil(&x, 1, m, &y).unwrap().samples[0];
        assert!((s - (b - a) / a).abs() < 1e-15, "{m:?} {s}");
    }
}

/// The same with distances whose squares leave the ordinary range: one point far from many equal ones.
#[test]
fn long_sums_of_large_and_small_numbers_do_not_drift() {
    let m = 2_500usize;
    for h in [1.1 * 2f64.powi(320), 1.1 * 2f64.powi(-320), 1.1 * 2f64.powi(130)] {
        let x: Vec<f64> = (0..m + 2).map(|i| if i == 0 { h } else { 0.0 }).collect();
        let y: Vec<i64> = (0..m + 2).map(|i| i64::from(i >= m)).collect();
        // W = h^2 (1 - 1/m), B = h^2 (1/m - 1/(m + 2))
        let want = 2.0 * m as f64 / ((m + 2) as f64 * (m - 1) as f64);
        let got = ch(&x, 1, &y).unwrap();
        assert!((got / want - 1.0).abs() < 2e-15, "{h:e} {got:e} {want:e}");
        // S = 2 h (m - 1)/m^2 for the first cluster, 0 for the other, centroids h/m apart
        let want = 2.0 * (m - 1) as f64 / m as f64;
        let got = db(&x, 1, &y).unwrap();
        assert!((got / want - 1.0).abs() < 2e-15, "{h:e} {got:e} {want:e}");
    }
    // point 0 is at 0 with two others at 3 h, the second cluster is m times h: a = 3 h, b = h
    for h in [0.1 * 2f64.powi(700), 0.1 * 2f64.powi(-700)] {
        let x: Vec<f64> = (0..m + 3).map(|i| if i == 0 { 0.0 } else if i < 3 { 3.0 * h } else { h }).collect();
        let y: Vec<i64> = (0..m + 3).map(|i| i64::from(i > 2)).collect();
        for metric in [Metric::Euclidean, Metric::Manhattan] {
            let s = sil(&x, 1, metric, &y).unwrap().samples[0];
            assert!((s + 2.0 / 3.0).abs() < 5e-16, "{metric:?} {h:e} {s}");
        }
    }
}

/// Cells and margins against a map, from labels and from counts with repeated, empty and unused entries.
#[test]
fn table_contents() {
    let mut r = Rng(6);
    for t in 0..300 {
        let n = r.below(80) as usize;
        let k = 1 + r.below(if t % 2 == 0 { 6 } else { 200 });
        let a: Vec<i64> = (0..n).map(|_| r.below(k) as i64).collect();
        let b: Vec<i64> = (0..n).map(|_| r.below(k) as i64).collect();
        let mut map = std::collections::BTreeMap::new();
        for p in a.iter().zip(&b) {
            *map.entry(p).or_insert(0u64) += 1;
        }
        let names = |v: &[i64]| v.iter().copied().collect::<std::collections::BTreeSet<_>>().into_iter().collect::<Vec<_>>();
        let (ra, rb) = (names(&a), names(&b));
        let at = |names: &[i64], v: &i64| names.binary_search(v).unwrap() as u32;
        let cells: Vec<_> = map.iter().map(|((x, y), &c)| (at(&ra, x), at(&rb, y), c)).collect();
        let sizes = |names: &[i64], v: &[i64]| names.iter().map(|m| v.iter().filter(|x| *x == m).count() as u64).collect::<Vec<_>>();
        let mut counts: Vec<_> = a.iter().zip(&b).map(|(&x, &y)| (x as usize, y as usize, 1)).collect();
        counts.push((k as usize, 0, 0));
        for t in [table(&a, &b), Contingency::from_counts(k as usize + 1, k as usize, &counts).unwrap()] {
            assert_eq!((t.cells(), t.total()), (&cells[..], n as u64));
            assert_eq!((t.row_sums(), t.col_sums()), (&sizes(&ra, &a)[..], &sizes(&rb, &b)[..]));
        }
    }
}

/// Cancelling at a poll ends the run there; the least number of polls is a little below what the loops ask today.
#[test]
fn cancelling() {
    let mut r = Rng(4);
    let (n, d) = (1500usize, 2usize);
    let x: Vec<f64> = (0..n * d).map(|_| r.unit()).collect();
    let wild: Vec<f64> = (0..n * d).map(|_| r.unit() * 1e200).collect();
    let y: Vec<i64> = (0..n).map(|i| (i % 500) as i64).collect();
    let two: Vec<i64> = (0..n).map(|i| (i % 2) as i64).collect();
    let m = vec![0.0; n * n];
    let thirds: Vec<f64> = (0..120_000).map(|i| f64::from(i / 2 % 3 == 2)).collect();
    let two_long: Vec<i64> = (0..120_000).map(|i| i % 2).collect();
    let a: Vec<i64> = (0..200_000).map(|_| r.below(5) as i64).collect();
    let b: Vec<i64> = (0..200_000).map(|_| r.next() as i64 >> 40).collect();
    let big = Contingency::from_counts(2, 2, &[(0, 0, 400_000_000), (0, 1, 300_000_000), (1, 1, 300_000_000)]).unwrap();
    let pts = |x, metric| Data::Points { x, d, metric };
    let wide = 70_000;
    let broad: Vec<f64> = (0..10 * wide).map(|i| (i % 7) as f64).collect();
    let broad_wild: Vec<f64> = broad.iter().map(|v| v * 1e200).collect();
    let broad = |wild, metric| Data::Points { x: if wild { &broad_wild } else { &broad }, d: wide, metric };
    // More than two pieces of 2^16 columns, so that a row copied in one go asks less often.
    let long: Vec<f64> = (0..9 * 150_000).map(|i| (i % 7) as f64).collect();
    let ten: Vec<i64> = (0..10).map(|i| i64::from(i > 8)).collect();
    let nine: Vec<i64> = (0..9).map(|i| i64::from(i > 6)).collect();
    let table = if let Data::Points { x, .. } = broad(false, Metric::Euclidean) { x } else { &[] };
    type Job<'a> = (&'a str, u64, Box<dyn Fn(&mut dyn FnMut() -> bool) -> Result<(), Error> + 'a>);
    let jobs: Vec<Job> = vec![
        ("silhouette", 72, Box::new(|f| silhouette(pts(&x, Metric::Euclidean), &two, f).map(drop))),
        ("silhouette, many clusters", 72, Box::new(|f| silhouette(pts(&x, Metric::Euclidean), &y, f).map(drop))),
        ("silhouette, wild", 73, Box::new(|f| silhouette(pts(&wild, Metric::Manhattan), &two, f).map(drop))),
        ("silhouette, matrix", 106, Box::new(|f| silhouette(Data::Distances(&m), &two, f).map(drop))),
        ("silhouette, many columns", 108, Box::new(|f| silhouette(broad(false, Metric::Euclidean), &ten, f).map(drop))),
        ("silhouette, many columns, wild", 205, Box::new(|f| silhouette(broad(true, Metric::Euclidean), &ten, f).map(drop))),
        ("silhouette, many columns, wild, Manhattan", 205, Box::new(|f| silhouette(broad(true, Metric::Manhattan), &ten, f).map(drop))),
        ("silhouette, many columns, 7 and 2 points", 204, Box::new(|f| silhouette(Data::Points { x: &long, d: 150_000, metric: Metric::Manhattan }, &nine, f).map(drop))),
        ("davies_bouldin, many columns", 208, Box::new(|f| davies_bouldin(table, wide, &ten, f).map(drop))),
        ("davies_bouldin", 10, Box::new(|f| davies_bouldin(&x, d, &y, f).map(drop))),
        ("calinski_harabasz", 6, Box::new(|f| calinski_harabasz(&x, d, &y, f).map(drop))),
        ("davies_bouldin, equal centroids", 22, Box::new(|f| davies_bouldin(&thirds, 1, &two_long, f).map(drop))),
        ("table", 18, Box::new(|f| Contingency::from_labels(&a, &b, f).map(drop))),
        ("table, scattered labels", 15, Box::new(|f| Contingency::from_labels(&b, &b, f).map(drop))),
        ("expected", 9, Box::new(|f| big.expected_mutual_info(f).map(drop))),
        ("adjusted", 9, Box::new(|f| big.adjusted_mutual_info(Mean::Max, Rule::Exact, f).map(drop))),
    ];
    for (name, least, job) in jobs {
        let run = |stop: u64| {
            let mut calls = 0;
            let r = job(&mut || {
                calls += 1;
                calls >= stop
            });
            (r, calls)
        };
        let (r, total) = run(u64::MAX);
        r.unwrap();
        assert!(total >= least, "{name}: {total} polls");
        for stop in (1..=total).step_by(1 + total as usize / 3) {
            assert_eq!(run(stop), (Err(Error::Cancelled), stop), "{name}");
        }
    }
}

#[test]
fn no_panic_on_extreme_input() {
    // Centroids further apart than the largest double, and lost to cancellation in one coordinate.
    let m = f64::MAX;
    let v = db(&[m, 1.0, m, 2.0, -m, 1.0, -m, 2.0], 2, &[0, 0, 1, 1]).unwrap();
    assert!((v * m - 0.5).abs() < 1e-15, "{v:e}");
    let vals = [0.0, -0.0, 1.0, -1.0, f64::MAX, -f64::MAX, f64::MIN_POSITIVE, f64::from_bits(1), 1e200, -1e-200, 0.1, 3e-310];
    let mut r = Rng(5);
    for _ in 0..20_000 {
        let (n, d) = (3 + r.below(8) as usize, 1 + r.below(3) as usize);
        let y: Vec<i64> = (0..n).map(|_| [i64::MIN, i64::MAX, 0, 1][r.below(4) as usize]).collect();
        let x: Vec<f64> = (0..n * d).map(|_| vals[r.below(vals.len() as u64) as usize]).collect();
        for v in [ch(&x, d, &y), db(&x, d, &y)] {
            assert!(v.is_err() || v.is_ok_and(|v| v >= 0.0), "{x:?} {y:?} {v:?}");
        }
        for m in [Metric::Euclidean, Metric::SquaredEuclidean, Metric::Manhattan] {
            if let Ok(s) = sil(&x, d, m, &y) {
                assert!(s.samples.iter().all(|v| v.abs() <= 1.0), "{x:?} {y:?} {s:?}");
            }
        }
    }
}

/// The measures made of the mutual information ask on their way through the cells, and end when told to.
#[test]
fn cancelling_the_information() {
    let mut r = Rng(5);
    let mut labels = || -> Vec<i64> { (0..300_000).map(|_| r.below(3000) as i64).collect() };
    let t = table(&labels(), &labels());
    type Measure = fn(&Contingency, &mut dyn FnMut() -> bool) -> Option<Error>;
    let measures: [Measure; 3] = [
        |t, f| t.mutual_info(f).err(),
        |t, f| t.homogeneity_completeness_v(1.0, f).err(),
        |t, f| t.normalized_mutual_info(Mean::Max, f).err(),
    ];
    for f in measures {
        let mut asked = 0;
        assert_eq!(f(&t, &mut || { asked += 1; false }), None);
        assert!(asked >= 4, "{asked}");
        assert_eq!(f(&t, &mut || true), Some(Error::Cancelled));
    }
}
