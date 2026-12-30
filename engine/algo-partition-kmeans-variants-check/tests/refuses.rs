//! Small examples worked out by hand; the many random ones are in the pack's tests/broken.rs.
use kmeans_variants_check::*;

fn refused<T: std::fmt::Debug>(r: Result<T, String>, why: &str) {
    assert!(r.is_err(), "{why}: {r:?}");
}

/// Points 0 1 10 14; centres 0 and 9, weights 1 and 0. First batch rows 1 2 3: 0 and 1 give 1/2 with weight 2; 10 and 14 give 12 with weight 2. Second batch row 0: 1/3 with weight 3.
#[test]
fn two_steps() {
    let p = Problem { x: &[0.0, 1.0, 10.0, 14.0], n: 4, d: 1, w: None };
    let q = Steps { start: &[0.0, 9.0], counts: Some(&[1.0, 0.0]), k: 2, rows: &[1, 2, 3, 0], ends: &[3, 4], picks: &[], tol: 0.0, patience: None, ratio: 0.0, weighted: true };
    let third = 1.0 / 3.0;
    let good = MiniBatch { centers: vec![third, 12.0], counts: vec![3.0, 2.0], labels: vec![0, 0, 1, 1], inertia: 5.0 / 9.0 + 8.0, steps: 2, end: End::Batches, smoothed: Some(0.25), replaced: 0 };
    assert_eq!(check_mini_batch(&p, &q, &good), Ok(Verdict::Clear));
    let no = |b: MiniBatch, why: &str| refused(check_mini_batch(&p, &q, &b), why);
    // one over the number of batches: 1, then (1 + 0) / 2; W forgotten: 1, then 0
    no(MiniBatch { centers: vec![0.5, 12.0], inertia: 0.5 + 8.0, ..good.clone() }, "a rate per batch");
    no(MiniBatch { centers: vec![0.0, 12.0], inertia: 1.0 + 8.0, ..good.clone() }, "the last batch only");
    no(MiniBatch { counts: vec![2.0, 2.0], ..good.clone() }, "the weight at the start forgotten");
    no(MiniBatch { inertia: good.inertia / 2.0, ..good.clone() }, "a factor 1/2");
    no(MiniBatch { inertia: good.inertia / 4.0, ..good.clone() }, "a mean for the sum");
    no(MiniBatch { labels: vec![0, 1, 1, 1], inertia: 1.0 / 9.0 + 121.0 + 8.0, ..good.clone() }, "a farther label");
    no(MiniBatch { smoothed: Some(121.0 / 3.0), ..good.clone() }, "the first batch in the smoothed inertia");
    no(MiniBatch { steps: 1, ..good.clone() }, "steps");
}

/// Points 0 1 8 9, centres 0 and 100, batch of all: the second centre gets nothing. Bar 0.5 * 4, so it is replaced by the row picked, with weight 4.
#[test]
fn a_replacement() {
    let p = Problem { x: &[0.0, 1.0, 8.0, 9.0], n: 4, d: 1, w: None };
    let q = Steps { start: &[0.0, 100.0], counts: None, k: 2, rows: &[0, 1, 2, 3], ends: &[4], picks: &[3, 0], tol: 0.0, patience: None, ratio: 0.5, weighted: true };
    let good = MiniBatch { centers: vec![4.5, 9.0], counts: vec![4.0, 4.0], labels: vec![0, 0, 1, 1], inertia: 4.5 * 4.5 + 3.5 * 3.5 + 1.0, steps: 1, end: End::Batches, smoothed: None, replaced: 1 };
    assert_eq!(check_mini_batch(&p, &q, &good), Ok(Verdict::Clear));
    let no = |b: MiniBatch, why: &str| refused(check_mini_batch(&p, &q, &b), why);
    no(MiniBatch { counts: vec![4.0, 0.0], ..good.clone() }, "a new centre of weight 0");
    no(MiniBatch { centers: vec![4.5, 0.0], labels: vec![1, 1, 0, 0], inertia: 1.0 + 3.5 * 3.5 + 4.5 * 4.5, ..good.clone() }, "the other pick");
    no(MiniBatch { centers: vec![4.5, 100.0], labels: vec![0; 4], inertia: 2.0 * (4.5 * 4.5 + 3.5 * 3.5), counts: vec![4.0, 0.0], replaced: 0, ..good.clone() }, "not replaced");
}

fn bisected() -> (Vec<f64>, Bisecting) {
    // 0 2 | 10 | 13: the root 6.25, first {0, 2} and {10, 13}, then {10} and {13}
    let b = Bisecting {
        labels: vec![0, 0, 1, 2],
        centers: vec![1.0, 10.0, 13.0],
        inertias: vec![2.0, 0.0, 0.0],
        sizes: vec![2, 1, 1],
        inertia: 2.0,
        cuts: vec![Cut { leaf: 0, trial: 0, start: [0, 2], iterations: 2, why: Why::Fixed }, Cut { leaf: 1, trial: 0, start: [2, 3], iterations: 1, why: Why::Fixed }],
        nodes: vec![Ok([1, 2]), Err(0), Ok([3, 4]), Err(1), Err(2)],
        node_centers: vec![6.25, 1.0, 11.5, 10.0, 13.0],
    };
    (vec![0.0, 2.0, 10.0, 13.0], b)
}

#[test]
fn two_splits() {
    let (x, good) = bisected();
    let p = Problem { x: &x, n: 4, d: 1, w: None };
    let q = Cuts { k: 3, draws: &[0.0, 0.5, 0.2, 0.9], trials: 1, max_iter: 300, tol: 0.0, absolute: false, by_size: false };
    assert_eq!(check_bisecting(&p, &q, &good), Ok(Verdict::Clear));
    let no = |b: Bisecting, why: &str| refused(check_bisecting(&p, &q, &b), why);
    // {0, 2} has inertia 2, {10, 13} has 4.5: the left one must wait
    let left = Bisecting {
        labels: vec![0, 1, 2, 2],
        centers: vec![0.0, 2.0, 11.5],
        inertias: vec![0.0, 0.0, 4.5],
        sizes: vec![1, 1, 2],
        inertia: 4.5,
        cuts: vec![good.cuts[0], Cut { leaf: 0, trial: 0, start: [0, 1], iterations: 1, why: Why::Fixed }],
        nodes: vec![Ok([1, 2]), Ok([3, 4]), Err(2), Err(0), Err(1)],
        node_centers: vec![6.25, 1.0, 11.5, 0.0, 2.0],
    };
    no(left.clone(), "the leaf of smaller inertia split");
    // by size they are equal, so the left one is right, and the other wrong
    let size = Cuts { by_size: true, ..q };
    assert_eq!(check_bisecting(&p, &size, &left), Ok(Verdict::Clear));
    refused(check_bisecting(&p, &size, &good), "the second of equal leaves");
    no(Bisecting { nodes: vec![Ok([2, 1]), Err(0), Ok([3, 4]), Err(1), Err(2)], ..good.clone() }, "children exchanged");
    no(Bisecting { node_centers: vec![6.0, 1.0, 11.5, 10.0, 13.0], ..good.clone() }, "the root off its mean");
    no(Bisecting { node_centers: vec![6.25, 1.0, 11.0, 10.0, 13.0], ..good.clone() }, "an inner node off its mean");
    no(Bisecting { inertia: 4.5, ..good.clone() }, "the inertia before the last split");
}

#[test]
fn descents() {
    let (_, b) = bisected();
    // 6.6: nearer to 11.5 than to 1 at the root, then 10. 5.6: left, though 10 is nearer than 1. 6.25: as far from 1 as from 11.5, so left
    let y = Problem { x: &[6.6, 5.6, 6.25], n: 3, d: 1, w: None };
    assert_eq!(check_predict(&b.nodes, &b.node_centers, &y, &[1, 0, 0], &[1, 1, 1]), Ok(()));
    for (down, near) in [([1, 1, 0], [1, 1, 1]), ([1, 0, 0], [1, 0, 1]), ([1, 0, 1], [1, 1, 1]), ([2, 0, 0], [1, 1, 1]), ([1, 0, 0], [1, 1, 3])] {
        refused(check_predict(&b.nodes, &b.node_centers, &y, &down, &near), "prediction");
    }
}

/// (3, 0), (0, 2), (0, 5), (1, 1) from the two axes: (1, 1) is as near to either, so it goes to the first.
#[test]
fn two_directions() {
    let x = [3.0, 0.0, 0.0, 2.0, 0.0, 5.0, 1.0, 1.0];
    let p = Problem { x: &x, n: 4, d: 2, w: None };
    let q = Turns { start: &[1.0, 0.0, 0.0, 7.0], k: 2, max_iter: 300, tol: 0.0 };
    let h = 0.5f64.sqrt();
    let l = ((1.0 + h) * (1.0 + h) + 0.5).sqrt();
    let good = Spherical { labels: vec![0, 1, 1, 0], centers: vec![(1.0 + h) / l, h / l, 0.0, 1.0], objective: 2.0 + l, iterations: 2, why: Why::Fixed };
    assert!(check_spherical(&p, &q, &good).is_ok(), "{:?}", check_spherical(&p, &q, &good));
    let no = |b: Spherical, why: &str| refused(check_spherical(&p, &q, &b), why);
    no(Spherical { labels: vec![0, 1, 1, 1], ..good.clone() }, "a smaller cosine");
    // the sum of the rows as they are: (4, 1)
    let long = 17f64.sqrt();
    no(Spherical { centers: vec![4.0 / long, 1.0 / long, 0.0, 1.0], objective: 4.0 / long + 5.0 * h / long + 2.0, ..good.clone() }, "rows not of length 1");
    no(Spherical { centers: vec![(1.0 + h) / 2.0, h / 2.0, 0.0, 1.0], ..good.clone() }, "means for directions");
    no(Spherical { objective: 4.0 - good.objective, ..good.clone() }, "a sum of 1 - cosine");
}

/// 38 ties that rounding decides: too many runs to try all, and still broken results are refused, by the certificates.
#[test]
fn certificates_alone() {
    // thirds are not exact, so rounding decides the ties of the points halfway
    let n = 40;
    let x: Vec<f64> = (0..n).map(|i| if i < 2 { i as f64 / 3.0 } else if i % 2 == 0 { 0.5 / 3.0 } else { 1.0 / 6.0 }).collect();
    let p = Problem { x: &x, n, d: 1, w: None };
    let q = Steps { start: &[0.0, 1.0 / 3.0], counts: None, k: 2, rows: &[0], ends: &[1], picks: &[], tol: 0.0, patience: None, ratio: 0.0, weighted: true };
    let labels: Vec<u32> = (0..n as u32).map(|i| u32::from(i == 1)).collect();
    let good = MiniBatch { centers: vec![0.0, 1.0 / 3.0], counts: vec![1.0, 0.0], labels, inertia: 38.0 / 36.0, steps: 1, end: End::Batches, smoothed: None, replaced: 0 };
    assert!(check_mini_batch(&p, &q, &good).is_ok());
    let turned = MiniBatch { labels: (0..n as u32).map(|i| u32::from(i % 2 == 1)).collect(), ..good.clone() };
    assert_eq!(check_mini_batch(&p, &q, &turned), Ok(Verdict::Open));
    let no = |b: MiniBatch, why: &str| refused(check_mini_batch(&p, &q, &b), why);
    no(MiniBatch { counts: vec![0.0, 1.0], ..good.clone() }, "weight at the wrong centre");
    no(MiniBatch { centers: vec![1e-9, 1.0 / 3.0], ..good.clone() }, "a centre moved");
    no(MiniBatch { counts: vec![2.0, 0.0], ..good.clone() }, "too much weight");
    no(MiniBatch { inertia: 1.0, ..good.clone() }, "inertia");
}

/// Below the normal numbers the results are multiples of 2^-1074, and above the largest number they are infinite.
#[test]
fn ends_of_the_range() {
    let t = f64::from_bits;
    let p = Problem { x: &[t(1), t(2), t(9)], n: 3, d: 1, w: None };
    let q = Steps { start: &[t(1), t(9)], counts: None, k: 2, rows: &[0, 1, 2], ends: &[3], picks: &[], tol: 0.0, patience: None, ratio: 0.0, weighted: true };
    let good = MiniBatch { centers: vec![t(2), t(9)], counts: vec![2.0, 1.0], labels: vec![0, 0, 1], inertia: 0.0, steps: 1, end: End::Batches, smoothed: None, replaced: 0 };
    assert!(check_mini_batch(&p, &q, &good).is_ok()); // 1.5 rounded to even
    refused(check_mini_batch(&p, &q, &MiniBatch { centers: vec![t(4), t(9)], ..good.clone() }), "two units off");
    let big = 1e300;
    let p = Problem { x: &[-big, big, 0.0], n: 3, d: 1, w: None };
    let q = Steps { start: &[-big], k: 1, ..q };
    let good = MiniBatch { centers: vec![0.0], counts: vec![3.0], labels: vec![0; 3], inertia: f64::INFINITY, ..good };
    assert_eq!(check_mini_batch(&p, &q, &good), Ok(Verdict::Clear));
    refused(check_mini_batch(&p, &q, &MiniBatch { inertia: 1e300, ..good.clone() }), "finite inertia");
    refused(check_mini_batch(&p, &q, &MiniBatch { counts: vec![f64::INFINITY], ..good.clone() }), "infinite weight");
    // three times the largest number
    let heavy = Problem { w: Some(&[f64::MAX; 3]), ..p };
    let good = MiniBatch { counts: vec![f64::INFINITY], ..good };
    assert_eq!(check_mini_batch(&heavy, &q, &good), Ok(Verdict::Clear));
    refused(check_mini_batch(&heavy, &q, &MiniBatch { counts: vec![f64::MAX], ..good }), "a weight cut off");
}
