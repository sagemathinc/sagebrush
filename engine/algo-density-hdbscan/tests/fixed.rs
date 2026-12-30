//! Fixed numbers for every public function, every field of the result and every parameter.
//! The values in fixed_values/ come from check/fixed.py, a separate calculation from the definitions with 50 digits, rounded to f64. The points are exact in f64, so these are the right values of the
//! questions asked, and the results may differ from them by rounding only.
use hdbscan::*;

#[path = "fixed_values/mod.rs"]
mod fixed_values;
use fixed_values::CASES;

pub struct Case {
    name: &'static str,
    /// 0 for a matrix.
    d: usize,
    input: &'static [f64],
    params: Params,
    labels: &'static [i64],
    probabilities: &'static [f64],
    rows: &'static [usize],
    core: &'static [f64],
    /// In Prim's order.
    mst: &'static [(usize, usize, f64)],
    heights: &'static [f64],
    sizes: &'static [usize],
    start: &'static [usize],
    children: &'static [usize],
    /// Parent, child, height, lambda, size.
    condensed: &'static [(usize, usize, f64, f64, usize)],
    stabilities: &'static [f64],
    selected: &'static [usize],
}

/// Within 32 units of the last place: the longest way to a number here is a sum of about 20 products of rounded differences.
fn close(a: f64, b: f64) -> bool {
    a == b || (a.is_nan() && b.is_nan()) || (a - b).abs() <= 32.0 * f64::EPSILON * b.abs()
}
fn all_close(ours: impl IntoIterator<Item = f64>, right: impl IntoIterator<Item = f64>, what: &str) {
    let (ours, right): (Vec<f64>, Vec<f64>) = (ours.into_iter().collect(), right.into_iter().collect());
    assert!(ours.len() == right.len() && ours.iter().zip(&right).all(|(a, b)| close(*a, *b)), "{what}\n ours {ours:?}\nright {right:?}");
}

fn run(case: &Case, search: Search) -> Result<Clustering, Error> {
    let p = Params { search, ..case.params };
    if case.d == 0 {
        hdbscan_matrix(case.input, case.labels.len(), &p, &mut || false)
    } else {
        hdbscan(case.input, case.labels.len(), case.d, &p, &mut || false)
    }
}

#[test]
fn every_field_with_every_option() {
    let mut runs = 0;
    for case in CASES {
        let tree = case.d > 0 && case.params.convention == Convention::Merged;
        for search in [Search::Auto, Search::Prim, Search::Tree] {
            if search == Search::Tree && !tree {
                assert_eq!(run(case, search), Err(Error::Unsupported));
                continue;
            }
            let at = |field: &str| format!("{}, {search:?}: {field}", case.name);
            let c = run(case, search).unwrap();
            let n = case.rows.len();
            assert_eq!(c.labels, case.labels, "{}", at("labels"));
            all_close(c.probabilities, case.probabilities.iter().copied(), &at("probabilities"));
            assert_eq!(c.rows, case.rows, "{}", at("rows"));
            all_close(c.core_distances, case.core.iter().copied(), &at("core_distances"));
            // The tree search may find another minimum spanning tree, with the same weights.
            let mut ours: Vec<f64> = c.mst.iter().map(|e| e.weight).collect();
            let mut right: Vec<f64> = case.mst.iter().map(|e| e.2).collect();
            if search == Search::Prim || !tree {
                assert_eq!(c.mst.iter().map(|e| (e.a, e.b)).collect::<Vec<_>>(), case.mst.iter().map(|e| (e.0, e.1)).collect::<Vec<_>>(), "{}", at("mst"));
            } else {
                ours.sort_by(f64::total_cmp);
                right.sort_by(f64::total_cmp);
            }
            all_close(ours, right, &at("mst weights"));
            let h = &c.hierarchy;
            assert_eq!((h.n, &h.sizes[..], &h.start[..], &h.children[..]), (n, case.sizes, case.start, case.children), "{}", at("hierarchy"));
            all_close(h.heights.iter().copied(), case.heights.iter().copied(), &at("heights"));
            for v in 0..=n + case.sizes.len() {
                let (children, size) = match v.checked_sub(n) {
                    None => (Some(&[][..]), Some(1)),
                    Some(k) if k < case.sizes.len() => (Some(&case.children[case.start[k]..case.start[k + 1]]), Some(case.sizes[k])),
                    _ => (None, None),
                };
                assert_eq!((h.children(v), h.size(v)), (children, size), "{} {v}", at("children and size"));
            }
            assert_eq!(c.condensed.iter().map(|r| (r.parent, r.child, r.size)).collect::<Vec<_>>(), case.condensed.iter().map(|r| (r.0, r.1, r.4)).collect::<Vec<_>>(), "{}", at("condensed"));
            all_close(c.condensed.iter().map(|r| r.height), case.condensed.iter().map(|r| r.2), &at("condensed heights"));
            all_close(c.condensed.iter().map(|r| r.lambda), case.condensed.iter().map(|r| r.3), &at("condensed lambdas"));
            all_close(c.stabilities, case.stabilities.iter().copied(), &at("stabilities"));
            assert_eq!(c.selected, case.selected, "{}", at("selected"));
            runs += 1;
        }
    }
    assert!(runs > 70, "{runs}");
}

/// Each option decides something in these cases: the results differ from those without it.
#[test]
fn the_options_matter() {
    let case = |name: &str| CASES.iter().find(|c| c.name == name).unwrap();
    let plain = case("plain");
    for name in ["defaults", "leaves", "maximum size", "epsilon", "Prims"] {
        assert_ne!(case(name).labels, plain.labels, "{name}");
    }
    assert_ne!(case("epsilon").labels, case("leaves").labels);
    for name in ["m 4, k 1", "Manhattan", "Chebyshev", "Minkowski 3", "Minkowski 1.5", "alpha", "alpha on the core distances too"] {
        assert_ne!(case(name).stabilities, plain.stabilities, "{name}");
    }
    assert_ne!(case("alpha").stabilities, case("alpha on the core distances too").stabilities);
    assert_ne!(case("Prims, alpha").stabilities, case("Brute, alpha").stabilities);
}

#[test]
fn default_parameters() {
    let p = Params::default();
    assert_eq!((p.metric, p.min_cluster_size, p.min_samples, p.alpha, p.epsilon, p.selection), (Metric::Euclidean, 5, None, 1.0, 0.0, Selection::Eom));
    assert_eq!((p.allow_single_cluster, p.max_cluster_size, p.scale_core, p.convention, p.search), (false, None, false, Convention::Merged, Search::Auto));
}

/// Minkowski's distance for p = 1, 2 and infinity is that of the other metrics.
#[test]
fn special_exponents() {
    let run = |metric| hdbscan(&[0.0, 0.0, 3.0, 4.0], 2, 2, &Params { metric, min_cluster_size: 2, ..Params::default() }, &mut || false).unwrap().mst[0].weight;
    for (p, metric, right) in [(1.0, Metric::Manhattan, 7.0), (2.0, Metric::Euclidean, 5.0), (f64::INFINITY, Metric::Chebyshev, 4.0)] {
        assert_eq!((run(Metric::Minkowski(p)), run(metric)), (right, right));
    }
}

#[test]
fn messages() {
    for (error, text) in [
        (Error::Shape, "the lengths of the input don't fit together"),
        (Error::BadMinClusterSize, "min_cluster_size must be at least 2"),
        (Error::BadMinSamples, "min_samples must be between 1 and the number of points without NaN or infinity"),
        (Error::BadAlpha, "alpha must be a finite number > 0"),
        (Error::BadEpsilon, "epsilon must be a finite number >= 0"),
        (Error::BadP, "the Minkowski exponent must be at least 1"),
        (Error::NotANumber(7), "the distance at position 7 is NaN"),
        (Error::Negative(7), "the distance at position 7 is negative"),
        (Error::Asymmetric(2, 3), "the distances of (2, 3) and (3, 2) differ by more than rounding"),
        (Error::Diagonal(4), "the distance of point 4 to itself is not 0"),
        (Error::TooFewPoints, "at least two points without NaN or infinity are needed"),
        (Error::TooLarge, "the input is too large"),
        (Error::Overflow, "a distance is larger than the largest f64"),
        (Error::OutOfMemory, "not enough memory"),
        (Error::Unsupported, "the tree search needs points and the convention Merged"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(error.to_string(), text);
    }
}
