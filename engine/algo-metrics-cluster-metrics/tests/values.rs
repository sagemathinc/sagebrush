//! Fixed numbers for every public function, field and option. Those in values/numbers.rs come from check/golden.py, which computes the
//! definitions in fractions and 50-digit arithmetic; the others follow by hand from the definition. None was taken from this crate.
use cluster_metrics::*;

#[path = "values/numbers.rs"]
#[rustfmt::skip]
#[allow(clippy::all)]
mod numbers;
use numbers as want;

/// What golden.py writes for one table.
pub struct Table {
    pairs: [[u128; 2]; 2],
    rand: f64,
    adjusted_rand: f64,
    fowlkes_mallows: f64,
    entropies: [f64; 2],
    mutual_info: f64,
    expected: f64,
    homogeneity: f64,
    completeness: f64,
    v: [f64; 3],
    normalized: [f64; 4],
    adjusted: [f64; 4],
    adjusted_scikit_learn: [f64; 4],
}

const U: f64 = 1.0 / (1u64 << 53) as f64;
const MEANS: [Mean; 4] = [Mean::Arithmetic, Mean::Geometric, Mean::Min, Mean::Max];

fn never() -> bool {
    false
}

/// Relative error of at most `units` times 2^-53, and one more for the expected number, which is rounded too.
fn near(name: &str, got: f64, want: f64, units: f64) {
    assert!((got - want).abs() <= (units + 1.0) * U * want.abs(), "{name}: {got:e}, expected {want:e}");
}

fn check(name: &str, t: &Contingency, w: &Table) {
    let name = |s: &str| format!("{name}, {s}");
    assert_eq!(t.pair_confusion(), w.pairs, "{}", name("pairs"));
    // Correctly rounded.
    assert_eq!((t.rand(), t.adjusted_rand()), (w.rand, w.adjusted_rand), "{}", name("Rand"));
    near(&name("Fowlkes-Mallows"), t.fowlkes_mallows(), w.fowlkes_mallows, 6.0);
    let (rows, cols) = t.entropies();
    near(&name("entropy of the rows"), rows, w.entropies[0], 7.0);
    near(&name("entropy of the columns"), cols, w.entropies[1], 7.0);
    near(&name("MI"), t.mutual_info(&mut || false).unwrap(), w.mutual_info, 23.0);
    let e = t.expected_mutual_info(&mut never).unwrap();
    near(&name("E"), e, w.expected, 31.0);
    for (beta, v) in [0.0, 1.0, 3.0].into_iter().zip(w.v) {
        let got = t.homogeneity_completeness_v(beta, &mut || false).unwrap();
        near(&name("homogeneity"), got.0, w.homogeneity, 31.0);
        near(&name("completeness"), got.1, w.completeness, 31.0);
        near(&name("V"), got.2, v, 37.0);
    }
    let (a, b) = (w.entropies[0], w.entropies[1]);
    let means = [0.5 * (a + b), (a * b).sqrt(), a.min(b), a.max(b)];
    for (i, m) in MEANS.into_iter().enumerate() {
        near(&name("NMI"), t.normalized_mutual_info(m, &mut || false).unwrap(), w.normalized[i], 34.0);
        for (rule, want) in [(Rule::Exact, w.adjusted[i]), (Rule::ScikitLearn, w.adjusted_scikit_learn[i])] {
            let got = t.adjusted_mutual_info(m, rule, &mut never).unwrap();
            // The bound of SPEC.md; 1e-14 of the value where one of the differences counts as 0.
            let slack = U * (24.0 * w.mutual_info + 32.0 * w.expected + want.abs() * (14.0 * means[i] + 36.0 * w.expected)) / (means[i] - w.expected).abs();
            let slack = if w.adjusted[i] == 0.0 { 1e-14 * want } else { slack };
            assert!((got - want).abs() <= slack, "{} {m:?} {rule:?}: {got:e}, expected {want:e}", name("AMI"));
        }
    }
}

#[test]
fn external_measures() {
    let labels = |a: &[i64], b: &[i64]| Contingency::from_labels(a, b, &mut never).unwrap();
    let counts = |r, c, cells: &[(usize, usize, u64)]| Contingency::from_counts(r, c, cells).unwrap();
    let a = [3, 3, 3, 3, 3, -1, -1, -1, 7, 7, 7, 7];
    let b = [0, 0, 0, 1, 2, 1, 1, 5, 5, 5, 5, 0];
    check("labels", &labels(&a, &b), &want::LABELS);
    check("exchanged", &labels(&b, &a), &want::EXCHANGED);
    let cells = [(0, 0, 10), (0, 2, 3), (1, 0, 2), (1, 1, 9), (1, 2, 2), (2, 2, 40)];
    check("equal rows", &counts(3, 3, &cells), &want::EQUAL_ROWS);
    check("crossed", &labels(&[0, 0, 1, 1], &[0, 1, 0, 1]), &want::CROSSED);
    // MI = E = the smaller entropy: the two rules differ.
    check("singles", &labels(&[0, 0, 1, 1], &[0, 1, 2, 3]), &want::SINGLES);
    // MI - E is about -5e-18, so `Rule::ScikitLearn` puts -2^-52 in its place.
    check("two odd points", &counts(2, 2, &[(0, 0, (1 << 31) - 2), (0, 1, 1), (1, 0, 1)]), &want::TWO_ODD_POINTS);
}

/// The table itself: rows and columns in rising order of the label.
#[test]
fn contents_of_a_table() {
    let t = Contingency::from_labels(&[3, 3, 3, -1, 7], &[0, 0, 9, 9, -4], &mut never).unwrap();
    assert_eq!(t.cells(), [(0, 2, 1), (1, 1, 2), (1, 2, 1), (2, 0, 1)]);
    assert_eq!((t.row_sums(), t.col_sums(), t.total()), (&[1, 3, 1][..], &[1, 2, 2][..], 5));
    assert_eq!(t, Contingency::from_counts(4, 5, &[(3, 0, 1), (1, 2, 1), (2, 2, 1), (1, 4, 0), (2, 1, 1), (2, 1, 1)]).unwrap());
    assert_eq!(MAX_POINTS, 2_147_483_648);
}

/// The conventions of SPEC.md for no points, and for partitions with one cluster.
#[test]
fn degenerate_tables() {
    let all = |a: &[i64], b: &[i64]| {
        let t = Contingency::from_labels(a, b, &mut never).unwrap();
        let nmi = MEANS.map(|m| t.normalized_mutual_info(m, &mut || false).unwrap());
        for rule in [Rule::Exact, Rule::ScikitLearn] {
            assert_eq!(MEANS.map(|m| t.adjusted_mutual_info(m, rule, &mut never).unwrap()), nmi, "{a:?} {b:?}");
        }
        assert!(nmi.iter().all(|v| *v == nmi[0]));
        let pairs = [t.rand(), t.adjusted_rand(), t.fowlkes_mallows()];
        (pairs, t.entropies(), t.mutual_info(&mut || false).unwrap(), t.expected_mutual_info(&mut never).unwrap(), t.homogeneity_completeness_v(0.0, &mut || false).unwrap(), nmi[0])
    };
    let ln2 = std::f64::consts::LN_2;
    assert_eq!(all(&[], &[]), ([1.0, 1.0, 0.0], (1.0, 1.0), 0.0, 0.0, (1.0, 1.0, 1.0), 1.0));
    assert_eq!(all(&[4], &[2]), ([1.0, 1.0, 0.0], (0.0, 0.0), 0.0, 0.0, (1.0, 1.0, 1.0), 1.0));
    assert_eq!(all(&[4, 4], &[2, 2]), ([1.0, 1.0, 1.0], (0.0, 0.0), 0.0, 0.0, (1.0, 1.0, 1.0), 1.0));
    // One trivial partition: V = 0 also for beta = 0, on either side.
    assert_eq!(all(&[0, 0], &[0, 1]), ([0.0, 0.0, 0.0], (0.0, ln2), 0.0, 0.0, (1.0, 0.0, 0.0), 0.0));
    assert_eq!(all(&[0, 1], &[0, 0]), ([0.0, 0.0, 0.0], (ln2, 0.0), 0.0, 0.0, (0.0, 1.0, 0.0), 0.0));
}

const Y: [i64; 10] = [5, 5, 5, 5, -2, -2, -2, 0, 0, 9];
const X: [f64; 20] = [0.0, 0.0, 1.0, 0.5, 0.25, 2.0, 3.5, 3.0, 4.0, 4.0, 5.0, 3.5, 4.5, 6.0, 9.0, 0.125, 8.0, 1.25, 2.0, 9.0];

/// The data as they are, on the slower path for numbers of any size (one 0 replaced by 1e-130, or all of them large), and scaled up from tiny ones.
fn versions() -> Vec<Vec<f64>> {
    let mut v: Vec<Vec<f64>> = [0, 900, -500, -1060].iter().map(|&e| X.iter().map(|x| x * 2f64.powi(e / 2) * 2f64.powi(e / 2)).collect()).collect();
    let mut one = X.to_vec();
    one[1] = 1e-130;
    v.push(one);
    v
}

fn check_silhouette(name: &str, got: &Silhouette, want: (&[f64], f64), units: f64) {
    assert_eq!(got.samples.len(), want.0.len());
    for (i, (g, w)) in got.samples.iter().zip(want.0).enumerate() {
        assert!((g - w).abs() <= (units + 1.0) * U, "{name}, point {i}: {g:e}, expected {w:e}");
    }
    assert!((got.score - want.1).abs() <= (units + 3.0) * U, "{name}: {:e}, expected {:e}", got.score, want.1);
}

#[test]
fn silhouettes() {
    for (metric, want, units) in [(Metric::Euclidean, want::EUCLIDEAN, 16.0), (Metric::SquaredEuclidean, want::SQUARED, 22.0), (Metric::Manhattan, want::MANHATTAN, 22.0)] {
        for (i, x) in versions().iter().enumerate() {
            let got = silhouette(Data::Points { x, d: 2, metric }, &Y, &mut never).unwrap();
            check_silhouette(&format!("{metric:?}, version {i}"), &got, (&want.0, want.1), units);
        }
    }
    // Not symmetric: row i holds the distances from point i.
    #[rustfmt::skip]
    let m = [
        0.0, 3.0, 1.0, 5.0, 2.5,
        2.0, 0.0, 7.0, 0.75, 4.0,
        1.5, 6.0, 0.0, 2.0, 3.0,
        9.0, 4.0, 1.0, 0.0, 2.0,
        6.0, 1.0, 4.0, 2.0, 0.0,
    ];
    for e in [0, 500, -500] {
        let m = m.map(|v| v * 2f64.powi(e) * 2f64.powi(e));
        let got = silhouette(Data::Distances(&m), &[1, 0, 1, 0, 1], &mut never).unwrap();
        check_silhouette(&format!("matrix times 2^{}", 2 * e), &got, (&want::DISTANCES.0, want::DISTANCES.1), 6.0);
    }
}

#[test]
fn calinski_harabasz_and_davies_bouldin() {
    for (i, x) in versions().iter().enumerate() {
        near(&format!("Calinski-Harabasz, version {i}"), calinski_harabasz(x, 2, &Y, &mut never).unwrap(), want::CALINSKI_HARABASZ, 26.0);
        near(&format!("Davies-Bouldin, version {i}"), davies_bouldin(x, 2, &Y, &mut never).unwrap(), want::DAVIES_BOULDIN, 19.0);
    }
    // W = 0, with means that are no short numbers: 1, and Davies-Bouldin is 0 as all S are.
    let (x, y) = ([0.1, 0.1, 0.1, 0.7, 0.7, 0.7], [0, 0, 0, 1, 1, 1]);
    assert_eq!((calinski_harabasz(&x, 1, &y, &mut never), davies_bouldin(&x, 1, &y, &mut never)), (Ok(1.0), Ok(0.0)));
    // Two of three centroids coincide and are skipped as a pair: S = 1 for all, and the third is 10 away.
    let (x, y) = ([-1.0, 1.0, -1.0, 1.0, 9.0, 11.0], [0, 0, 1, 1, 2, 2]);
    near("Davies-Bouldin, coinciding centroids", davies_bouldin(&x, 1, &y, &mut never).unwrap(), 0.2, 18.0);
}

/// The text of every error.
#[test]
fn error_messages() {
    for (e, text) in [
        (Error::Length, "the lengths of the arguments do not match"),
        (Error::TooMany, "more than 2147483648 points"),
        (Error::Clusters { clusters: 4, points: 3 }, "4 clusters of 3 points: from 2 to n-1 clusters are needed"),
        (Error::NotFinite(5), "entry 5 is not finite"),
        (Error::Negative(6), "distance 6 is negative"),
        (Error::Diagonal(7), "the distance of point 7 to itself is not 0"),
        (Error::Beta, "beta must be finite and not negative"),
        (Error::Table(8), "cell 8 lies outside the table"),
        (Error::Cancelled, "cancelled"),
        (Error::Memory, "out of memory"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}
