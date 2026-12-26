//! Right answers worked out by hand pass; each kind of wrong output is refused.
use kmedoids_check::*;

fn ints(x: &[i64]) -> Vec<Num> {
    x.iter().map(|&v| Num::I(v)).collect()
}
const X: [i64; 6] = [0, 1, 2, 10, 11, 13];
fn input() -> Input {
    let d: Vec<i64> = X.iter().flat_map(|a| X.iter().map(move |b| (a - b).abs())).collect();
    Input::matrix(6, &ints(&d), None)
}
/// Medoids 1 and 11: 1 + 0 + 1 + 1 + 0 + 2.
fn good(status: End) -> Claim {
    Claim { medoids: vec![1, 4], labels: vec![0, 0, 0, 1, 1, 1], td: 5.0, td_int: Some(5), status, swaps: vec![], passes: 0 }
}
/// All single changes of the common fields.
fn spoiled(c: &Claim) -> Vec<(&'static str, Claim)> {
    let mut r = Vec::new();
    let mut put = |name, f: &dyn Fn(&mut Claim)| {
        let mut d = c.clone();
        f(&mut d);
        r.push((name, d));
    };
    put("label", &|c| c.labels[2] = 1);
    put("label out of range", &|c| c.labels[2] = 2);
    put("label missing", &|c| c.labels.truncate(5));
    put("td one unit up", &|c| c.td = c.td.next_up());
    put("td one unit down", &|c| c.td = c.td.next_down());
    put("td NaN", &|c| c.td = f64::NAN);
    put("td_int", &|c| c.td_int = c.td_int.map(|t| t + 1));
    put("td_int missing", &|c| c.td_int = None);
    put("medoid not a point", &|c| c.medoids[1] = 6);
    put("medoid twice", &|c| c.medoids = vec![4, 4]);
    put("medoid missing", &|c| c.medoids.truncate(1));
    put("order", &|c| c.medoids.reverse());
    put("other medoids", &|c| *c = Claim { medoids: vec![1, 5], td: 7.0, td_int: Some(7), ..c.clone() });
    put("status", &|c| c.status = if c.status == End::Limit { End::Optimal } else { End::Limit });
    put("a swap too many", &|c| c.swaps.push((4, 5, 7.0)));
    put("passes", &|c| c.passes += 1 << 40);
    r
}
fn all_refused(c: &Claim, f: &dyn Fn(&Claim) -> Verdict) {
    assert_eq!(f(c), Ok(()));
    for (name, d) in spoiled(c) {
        assert!(f(&d).is_err(), "accepted: {name}");
    }
}

#[test]
fn every_field_of_every_mode() {
    let g = input();
    all_refused(&good(End::Evaluated), &|c| evaluated(&g, &[4, 1], c));
    // BUILD: totals 37, 33, 31, 31, 33, 41, so 2 (index 2); then 10: 3+... the best second one is 11 (index 4): TD 3 + 3
    assert_eq!(build(&g, 2, &[2, 4]), Ok(()));
    for bad in [&[4, 2][..], &[2, 3], &[3, 2], &[2], &[1, 4]] {
        assert!(build(&g, 2, bad).is_err());
    }
    let mut c = good(End::SwapOptimal);
    c.swaps = vec![(2, 1, 5.0)];
    c.passes = 2;
    for start in [None, Some(&[2, 4][..])] {
        all_refused(&c, &|c| swapped(&g, 2, start, Rule::Best, 9, c));
        // eager from the same start: 1 is the first candidate that improves (0 gives 6 again); the second pass stops at 1
        all_refused(&c, &|c| swapped(&g, 2, start, Rule::Eager, 9, c));
        let edits: [fn(&mut Claim); 5] = [|c| c.swaps[0].0 = 4, |c| c.swaps[0].1 = 0, |c| c.swaps[0].2 = 6.0, |c| c.swaps.clear(), |c| c.passes = 1];
        for f in edits {
            let mut d = c.clone();
            f(&mut d);
            assert!(swapped(&g, 2, start, Rule::Best, 9, &d).is_err() && swapped(&g, 2, start, Rule::Eager, 9, &d).is_err());
        }
    }
    let stop = Claim { medoids: vec![2, 4], labels: vec![0, 0, 0, 1, 1, 1], td: 6.0, td_int: Some(6), status: End::Limit, swaps: vec![], passes: 1 };
    all_refused(&stop, &|c| swapped(&g, 2, None, Rule::Best, 0, c));
    all_refused(&stop, &|c| swapped(&g, 2, None, Rule::Eager, 0, c));
    all_refused(&stop, &|c| alternated(&g, 2, None, 0, c));
    let mut d = stop.clone();
    d.status = End::SwapOptimal;
    assert!(swapped(&g, 2, None, Rule::Best, 0, &d).is_err() && swapped(&g, 2, None, Rule::Best, 9, &d).is_err());
    assert!(swap_optimal(&g, &[2, 4]).is_err() && swap_optimal(&g, &[1, 4]).is_ok());
    c = good(End::Stable);
    c.passes = 2;
    all_refused(&c, &|c| alternated(&g, 2, None, 9, c));
    c = good(End::Optimal);
    all_refused(&c, &|c| line(&ints(&X), None, 2, c));
    c.passes = 10;
    all_refused(&c, &|c| exact(&g, 2, 100, c));
    // CLARA: sample 0 = {0, 3, 5} gives 0 and 10 (TD 1 + 2 + 1 + 3), sample 1 = all but 3 gives 2 and 11, then 1 for 2 (TD 4 in the sample)
    let s = [vec![5, 0, 3], vec![1, 2, 0, 4, 5]];
    let mut c = good(End::Evaluated);
    c.passes = 2;
    c.swaps = vec![(2, 1, 4.0)];
    let start = clara(&g, 2, &s, 9, 1, &c);
    assert_eq!(start, Ok(()));
    all_refused(&c, &|c| clara(&g, 2, &s, 9, 1, c));
    assert!(clara(&g, 2, &s, 9, 0, &c).is_err());
}

#[test]
fn ties() {
    // two equal places: the label is the smaller index, the optimum the first set
    let g = Input::matrix(3, &ints(&[0, 0, 5, 0, 0, 5, 5, 5, 0]), None);
    let c = Claim { medoids: vec![0, 1], labels: vec![0, 0, 0], td: 5.0, td_int: Some(5), status: End::Evaluated, swaps: vec![], passes: 0 };
    assert_eq!(evaluated(&g, &[0, 1], &c), Ok(()));
    let mut d = c.clone();
    d.labels[1] = 1;
    assert!(evaluated(&g, &[0, 1], &d).is_err());
    let e = Claim { medoids: vec![1, 2], labels: vec![0, 0, 1], td: 0.0, td_int: Some(0), status: End::Optimal, swaps: vec![], passes: 3 };
    assert!(exact(&g, 2, 99, &e).is_err());
    let e = Claim { medoids: vec![0, 2], ..e };
    assert_eq!(exact(&g, 2, 99, &e), Ok(()));
}

#[test]
fn gaps() {
    let g = Input::matrix(3, &ints(&[0, 2, 4, 2, 0, 3, 4, 3, 0]), Some(&ints(&[1, 1, 2])));
    // medoids 0 and 1: 1, 1, 1 - 3/4; mean (1 + 1 + 1/2) / 4
    assert_eq!(gap(&g, &[0, 1], &[1.0, 1.0, 0.25], Some(0.625)), Ok(()));
    for (v, m) in [([1.0, 1.0, 0.25 + 1e-15], Some(0.625)), ([1.0, 1.0, 0.75], Some(0.875)), ([1.0, 0.0, 0.25], Some(0.375)), ([1.0, 1.0, 0.25], Some(0.75)), ([1.0, 1.0, 0.25], None), ([1.0, 1.0, f64::NAN], Some(0.625)), ([1.0, 1.0, 0.25], Some(f64::NAN))] {
        assert!(gap(&g, &[0, 1], &v, m).is_err(), "{v:?} {m:?}");
    }
    assert!(gap(&g, &[0, 1], &[1.0, 1.0], Some(1.0)).is_err());
}

#[test]
fn metrics() {
    let p = [0.0, 0.0, 3.0, 4.0];
    for (m, v) in [(Metric::Euclidean, 5.0), (Metric::SquaredEuclidean, 25.0), (Metric::Manhattan, 7.0), (Metric::Chebyshev, 4.0)] {
        assert_eq!(distances(&p, 2, m, &[0.0, v, v, 0.0]), Ok(()));
        let bad = v * (1.0 + 3e-15);
        for o in [[0.0, bad, bad, 0.0], [0.0, v, bad, 0.0], [1e-300, v, v, 0.0], [0.0, 0.0, 0.0, 0.0], [0.0, f64::NAN, f64::NAN, 0.0]] {
            assert!(distances(&p, 2, m, &o).is_err(), "{m:?} {o:?}");
        }
        assert!(distances(&p, 2, m, &[0.0, v, v]).is_err());
    }
}

#[test]
fn rounding() {
    let one = Nat::int(1);
    let sum = |x: &[f64]| {
        let mut s = Nat::zero();
        x.iter().for_each(|&v| s.add(&Num::F(v).size()));
        s
    };
    assert!(nearest(&one, 1.0) && !nearest(&one, 1f64.next_up()) && !nearest(&one, 1f64.next_down()));
    // half way: even
    let e = f64::EPSILON;
    assert!(nearest(&sum(&[1.0, e / 2.0]), 1.0) && !nearest(&sum(&[1.0, e / 2.0]), 1.0 + e));
    assert!(nearest(&sum(&[1.0, e / 2.0, 1e-300]), 1.0 + e) && !nearest(&sum(&[1.0, e / 2.0, 1e-300]), 1.0));
    assert!(nearest(&sum(&[f64::MAX, f64::MAX]), f64::INFINITY) && nearest(&sum(&[f64::MAX, 1.0]), f64::MAX) && !nearest(&sum(&[f64::MAX, 1.0]), f64::INFINITY));
    let t = Num::F(f64::from_bits(1)).size();
    assert!(nearest(&t.mul(&t), 0.0) && !nearest(&t.mul(&t), f64::from_bits(1)) && nearest(&t, f64::from_bits(1)));
}

/// Results for calls that the crate must refuse, and TD = -0.0.
#[test]
fn calls_that_have_no_result() {
    let x = ints(&[0, 1, 2]);
    let g = Input::matrix(3, &ints(&[0, 1, 2, 1, 0, 1, 2, 1, 0]), None);
    let c = Claim { medoids: vec![0, 1], labels: vec![0, 1, 1], td: 1.0, td_int: Some(1), status: End::Evaluated, swaps: vec![], passes: 0 };
    assert_eq!(evaluated(&g, &[1, 0], &c), Ok(()));
    assert!(evaluated(&g, &[0, 0], &c).is_err());
    assert_eq!(gap(&g, &[0, 1], &[1.0, 1.0, 0.5], Some(2.5 / 3.0)), Ok(()));
    assert!(gap(&g, &[0, 0], &[1.0, 0.0, 0.0], Some(1.0 / 3.0)).is_err());
    let c = Claim { medoids: vec![0, 2], labels: vec![0, 0, 1], status: End::Optimal, ..c };
    assert_eq!(line(&x, Some(&ints(&[2, 1, 2])), 2, &c), Ok(()));
    assert!(line(&x, Some(&ints(&[2, -1, 2])), 2, &c).is_err());
    let c = Claim { medoids: vec![0, 1, 2], labels: vec![0, 1, 2], td: 0.0, td_int: Some(0), status: End::Evaluated, ..c };
    assert_eq!(evaluated(&g, &[0, 1, 2], &c), Ok(()));
    assert!(evaluated(&g, &[0, 1, 2], &Claim { td: -0.0, ..c }).is_err());
}
