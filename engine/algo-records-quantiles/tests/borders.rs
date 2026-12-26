//! Fixed values at the limits between two branches, and the output fields that
//! tests/fixed.rs leaves out.  By hand from SPEC.md unless a test says otherwise.

mod killer;
use std::cell::Cell;
use tb_quantiles::*;
use Prob::{Float, Ratio};

fn go() -> bool {
    false
}
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
const NO: NanPolicy = NanPolicy::Error;
const DROP: NanPolicy = NanPolicy::Drop;

fn opt(t: u8) -> Options {
    Options { kind: QuantileType::new(t).unwrap(), ..Options::default() }
}
fn q(x: &[f64], p: Prob, t: u8) -> f64 {
    quantiles(x, &[p], &opt(t), &go).unwrap().values[0]
}

/// `fuzz` wants a distance below 4 eps max(1, np) = 2^-50; here it is exactly 2^-50.
#[test]
fn fuzz_is_strict() {
    let at = |n, p, t| position(n, Float(p), QuantileType::new(t).unwrap(), true).map(|r| (r.lower, r.upper, r.weight));
    let d = 0.5f64.powi(50);
    // type 7: h = 1 + p
    assert_eq!(at(2, d, 7), Ok((1, 2, d)));
    assert_eq!(at(2, d * (1.0 - f64::EPSILON), 7), Ok((1, 2, 0.0)));
    // type 1: h = 2 p = 1 - 2^-50, then one step of p nearer to 1
    let p = 0.5 - d / 2.0;
    assert_eq!(at(2, p, 1), Ok((1, 1, 1.0)));
    assert_eq!(at(2, p + f64::EPSILON / 4.0, 1), Ok((1, 2, 0.0)));
}

#[test]
fn smallest_numbers_and_infinities() {
    // halfway between 1 and 2 times 2^-1074: the exact 1.5 goes to the even 2
    let u = f64::from_bits(1);
    assert_eq!(q(&[u, 2.0 * u], Ratio(1, 2), 7), 2.0 * u);
    // 1/4 of the way from 1 to 6: the exact 2.25 goes to 2
    assert_eq!(q(&[u, 6.0 * u], Ratio(1, 4), 7), 2.0 * u);
    assert_eq!(q(&[1.0, INF], Ratio(1, 2), 7), INF);
    let r = weighted_interpolated(&[1.0, INF], &[1.0; 2], &[Ratio(1, 2)], Float(1.0), NO, &go);
    assert_eq!(r.unwrap().values, [INF]);
}

/// Weights 1, 2^-130, 1 need 131 bits.  W/2 = 1 + 2^-131 lies above C_1 = 1 and below C_2.
#[test]
fn weights_just_too_wide_for_128_bits() {
    let (x, w) = ([1.0, 2.0, 3.0], [1.0, 0.5f64.powi(130), 1.0]);
    let r = weighted_inverse_cdf(&x, &w, &[Float(0.5), Float(0.5 + f64::EPSILON), Ratio(1, 3)], false, NO, &go);
    assert_eq!(r.unwrap().values, [2.0, 3.0, 1.0]);
    // a = 1/2: P = 1/4, 1/2, 3/4 but for 2^-130; so x_2 at 1/2 by symmetry, and 1.5 at 3/8 but for 2^-130
    let r = weighted_interpolated(&x, &w, &[Float(0.5), Float(0.375)], Float(0.5), NO, &go);
    assert_eq!(r.unwrap().values, [2.0, 1.5]);
}

#[test]
fn edges_at_the_limits() {
    // -0.0 does not come back
    let e = given_edges(&[-0.0, 1.0], Duplicates::Error, &go).unwrap();
    assert_eq!(e.values()[0].to_bits(), 0);
    let e = equal_width_edges(-0.0, 1.0, 1, &go).unwrap();
    assert_eq!(e.values()[0].to_bits(), 0);
    // the most classes are allowed, and so are more than 2^24 given ones: the next check speaks
    assert_eq!(equal_width_edges(1.0, 1.0, MAX_CLASSES, &go), Err(Error::BadRange));
    assert_eq!(given_edges(&vec![0.0; (1 << 24) + 2], Duplicates::Drop, &go), Err(Error::TooFewEdges));
    let e = equal_width_edges_of(&[4.0, NAN, 0.0], 4, DROP, &go).unwrap();
    assert_eq!((e.values(), e.dropped(), e.classes()), (&[0.0, 1.0, 2.0, 3.0, 4.0][..], 0, 4));
    // fuzz reaches equal-count edges, and i/k is too coarse for it to change them
    let fuzzy = Options { fuzz: true, ..opt(1) };
    let e = equal_count_edges(&[1.0, 2.0, 3.0, 4.0, 5.0], 2, &fuzzy, Duplicates::Error, &go).unwrap();
    assert_eq!(e.values(), [1.0, 3.0, 5.0]);
}

/// All counts, for each side and with and without the outer edge.
#[test]
fn class_counts() {
    let e = given_edges(&[0.0, 1.0, 3.0], Duplicates::Error, &go).unwrap();
    let x = [0.0, 0.5, 1.0, 2.0, 3.0, 4.0, -1.0, NAN, INF, NAN];
    for (closed, low, counts, outside) in [
        (Closed::Right, false, [2, 2], 4),
        (Closed::Right, true, [3, 2], 3),
        (Closed::Left, false, [2, 2], 4),
        (Closed::Left, true, [2, 3], 3),
    ] {
        let r = classify(&x, &e, closed, low, DROP, &go).unwrap();
        assert_eq!((&r.counts[..], r.outside, r.nan), (&counts[..], outside, 2), "{closed:?} {low}");
    }
}

/// Every count of the results when rows are dropped, or all of them.
#[test]
fn counts_of_dropped_rows() {
    let (x, w) = ([1.0, NAN, 3.0, NAN, 9.0], [1.0, 1.0, 1.0, 0.0, 0.0]);
    let a = weighted_inverse_cdf(&x, &w, &[Ratio(1, 2)], true, DROP, &go).unwrap();
    assert_eq!(a, WeightedQuantiles { values: vec![2.0], n: 2, dropped_nan: 1, dropped_zero: 2, status: Status::Ok });
    let b = weighted_interpolated(&x, &w, &[Ratio(1, 4)], Float(1.0), DROP, &go).unwrap();
    assert_eq!(b, WeightedQuantiles { values: vec![1.5], n: 2, dropped_nan: 1, dropped_zero: 2, status: Status::Ok });
    let b = weighted_interpolated(&[NAN], &[1.0], &[], Float(1.0), DROP, &go).unwrap();
    assert_eq!(b, WeightedQuantiles { values: vec![], n: 0, dropped_nan: 1, dropped_zero: 0, status: Status::Empty });
    let r = quantiles(&[NAN, NAN], &[], &Options { nan: DROP, ..opt(7) }, &go).unwrap();
    assert_eq!(r, Quantiles { values: vec![], n: 0, dropped_nan: 2, status: Status::Empty });
    let r = five_number(&[NAN, NAN], DROP, &go).unwrap();
    assert_eq!((r.n, r.dropped_nan, r.status), (0, 2, Status::Empty));
}

/// Labels round the exact binary value, ties to the even digit, as C's printf does:
/// 1.125 and 1.375 are ties at three digits.
#[test]
fn label_ties_go_to_even() {
    let e = given_edges(&[1.125, 1.375, 2.0], Duplicates::Error, &go).unwrap();
    let r = labels(&e, Closed::Right, false, &go).unwrap();
    assert_eq!((r.digits, r.edges), (3, vec!["1.12".into(), "1.38".into(), "2".into()]));
}

/// The data are a permutation of 0..n, so the type 1 median is n/2 - 1.  Without the medians of
/// medians, or with more rounds before them, the selection asks far more often.
#[test]
fn bad_pivots_are_given_up() {
    let n = 1_200_000;
    let x = killer::killer(n, n / 2 - 1);
    let asked = Cell::new(0);
    let count = || {
        asked.set(asked.get() + 1);
        false
    };
    let r = quantiles(&x, &[Ratio(1, 2)], &opt(1), &count).unwrap();
    assert_eq!(r.values, [n as f64 / 2.0 - 1.0]);
    // 40 rounds of 19 blocks and one question more are 800
    assert!((800..1000).contains(&asked.get()), "{}", asked.get());
}
