//! Fixed values for every public function.  Sources, test by test:
//! "published" with the reference, or "check" for values computed by
//! check/exact.py in rational arithmetic and rounded to the nearest f64
//! (tests/table is written by check/make_table.py).

mod table;
use std::cell::Cell;
use table::*;
use tb_quantiles::*;
use Prob::{Float, Ratio};

fn go() -> bool {
    false
}
fn stop() -> bool {
    true
}
const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;

fn opt(t: u8) -> Options {
    Options { kind: QuantileType::new(t).unwrap(), ..Options::default() }
}
fn q(x: &[f64], p: Prob, t: u8) -> Result<f64, Error> {
    quantiles(x, &[p], &opt(t), &go).map(|r| r.values[0])
}
fn floats(p: &[f64]) -> Vec<Prob> {
    p.iter().map(|&v| Float(v)).collect()
}

/// Published: the values of the queue entry, derived by hand from Hyndman and Fan's Definitions 1 to 9.
#[test]
fn one_to_ten_at_a_quarter() {
    let x: Vec<f64> = (1..=10).rev().map(f64::from).collect();
    let want = [3.0, 3.0, 2.0, 2.5, 3.0, 2.75, 3.25, 35.0 / 12.0, 2.9375];
    for t in 1..=9 {
        assert_eq!(q(&x, Float(0.25), t), Ok(want[t as usize - 1]), "type {t}");
        assert_eq!(q(&x, Ratio(1, 4), t), Ok(want[t as usize - 1]), "type {t}");
    }
}

/// Published: NIST/SEMATECH e-Handbook 7.2.6.2, 90th percentile 95.1981 (type 6).
#[test]
fn nist_wafers() {
    let x = [
        95.1772, 95.1567, 95.1937, 95.1959, 95.1442, 95.0610, 95.1591, 95.1195, 95.1065, 95.0925, 95.1990, 95.1682,
    ];
    let v = q(&x, Ratio(9, 10), 6).unwrap();
    assert!((v - 95.19807).abs() < 1e-10);
}

/// Check.
#[test]
fn nine_types() {
    for t in 1..=9u8 {
        for (x, want) in [(&X[..], &ODD), (&X[..10], &EVEN)] {
            let r = quantiles(x, &floats(&P), &opt(t), &go).unwrap();
            assert_eq!(r.values, want[t as usize - 1], "type {t}");
            assert_eq!((r.n, r.dropped_nan, r.status), (x.len(), 0, Status::Ok));
        }
    }
    assert_eq!(Options::default().kind.number(), 7);
    assert_eq!(QuantileType::new(3).map(QuantileType::number), Ok(3));
    assert_eq!(QuantileType::new(0), Err(Error::BadType));
    assert_eq!(QuantileType::new(10), Err(Error::BadType));
}

/// Check: places among 7 values at 0.3; by hand: the rest.
#[test]
fn positions() {
    for (t, want) in (4..=9).zip(PLACES) {
        let kind = QuantileType::new(t).unwrap();
        let r = position(7, Float(0.3), kind, false).unwrap();
        assert_eq!((r.lower, r.upper, r.weight), want, "type {t}");
    }
    let at = |n, p, t, fuzz| position(n, p, QuantileType::new(t).unwrap(), fuzz).map(|r| (r.lower, r.upper, r.weight));
    // the f64 0.1 is above 1/10, 0.3 below 3/10
    assert_eq!(at(30, Float(0.1), 1, false), Ok((3, 4, 1.0)));
    assert_eq!(at(30, Float(0.1), 1, true), Ok((3, 4, 0.0)));
    assert_eq!(at(30, Ratio(1, 10), 1, false), Ok((3, 4, 0.0)));
    assert_eq!(at(30, Float(0.1), 2, true), Ok((3, 4, 0.5)));
    assert_eq!(at(10, Float(0.3), 1, false), Ok((2, 3, 1.0)));
    assert_eq!(at(10, Float(0.3), 1, true), Ok((3, 4, 0.0)));
    assert_eq!(at(10, Float(0.3), 4, true), Ok((3, 4, 0.0)));
    // type 3: 2.5 goes to 2, 3.5 to 4
    assert_eq!(at(10, Ratio(1, 4), 3, false), Ok((2, 3, 0.0)));
    assert_eq!(at(10, Ratio(7, 20), 3, false), Ok((3, 4, 1.0)));
    // the width of fuzz: 4 eps max(1, np), np = 1/2 and np = 64
    let e = f64::EPSILON;
    assert_eq!(at(1 << 20, Float(3.9 * e / 1048576.0), 7, true), Ok((1, 2, 0.0)));
    assert_eq!(at(1 << 20, Float(4.1 * e / 1048576.0), 7, true).map(|r| r.2 > 0.0), Ok(true));
    assert_eq!(at(128, Float(0.5 + 1.5 * e), 4, true), Ok((64, 65, 0.0)));
    assert_eq!(at(128, Float(0.5 + 2.5 * e), 4, true), Ok((64, 65, 320.0 * e)));
    // the same border for p < 2^-57 (check): 261 p just below and just above 2^-50
    for (p, w) in BORDER {
        assert_eq!(at(262, Float(p), 7, true), Ok((1, 2, w)));
    }
    let mut x = [2f64.powi(50); 262];
    x[7] = 0.0;
    let fuzzy = Options { fuzz: true, ..opt(7) };
    assert_eq!(quantiles(&x, &[Float(BORDER[0].0)], &fuzzy, &go).map(|r| r.values), Ok(vec![0.0]));
    // p = 2^-125 has a longer denominator than 128-bit products allow
    assert_eq!(at(3, Float(0.5f64.powi(125)), 9, true), Ok((1, 1, 0.0)));
    assert_eq!(at(3, Float(0.5f64.powi(125)), 7, false), Ok((1, 2, 0.5f64.powi(124))));
    // p far below 2^-57
    assert_eq!(at(3, Float(1e-300), 7, false), Ok((1, 2, 2e-300)));
    assert_eq!(at(3, Float(1e-300), 7, true), Ok((1, 2, 0.0)));
    assert_eq!(at(3, Float(1e-300), 8, false).map(|r| (r.0, r.1)), Ok((1, 1)));
    assert_eq!(at(MAX_LEN, Ratio(u64::MAX - 1, u64::MAX), 9, true).map(|r| r.1), Ok(MAX_LEN));
    assert_eq!(at(0, Float(0.5), 7, false), Err(Error::Empty));
    assert_eq!(at(MAX_LEN + 1, Float(0.5), 7, false), Err(Error::TooLarge));
    assert_eq!(at(5, Float(1.5), 7, false), Err(Error::BadProbability(0)));
}

/// By hand from the definitions.
#[test]
fn infinities_and_extremes() {
    assert_eq!(q(&[INF, 1.0, INF], Float(0.75), 7), Ok(INF));
    assert_eq!(q(&[-INF, 1.0], Float(0.25), 7), Ok(-INF));
    assert_eq!(q(&[-INF, INF], Float(0.0), 7), Ok(-INF));
    assert_eq!(q(&[-INF, INF], Float(1.0), 7), Ok(INF));
    let r = quantiles(&[-INF, INF], &floats(&[0.0, 0.5]), &opt(7), &go);
    assert_eq!(r, Err(Error::OppositeInfinities(1)));
    assert_eq!(q(&[-1.7e308, 1.7e308], Float(0.75), 7), Ok(8.5e307));
    assert_eq!(q(&[f64::MAX, f64::MAX], Float(0.3), 7), Ok(f64::MAX));
    assert_eq!(q(&[0.0, 1e300], Float(0.25), 7), Ok(2.5e299));
    assert_eq!(q(&[0.0, 4.0 * f64::from_bits(1)], Float(0.25), 7), Ok(f64::from_bits(1)));
    assert_eq!(q(&[-1.0, 1.0], Float(0.5), 7), Ok(0.0));
    assert_eq!(q(&[-0.0], Float(0.5), 1).map(f64::to_bits), Ok(0));
    // 1/3 of the way from -1 to 2 as the f64 1/3 has it: 3 (1/3 - 2^-54/3) - 1 = -2^-54
    assert_eq!(q(&[-1.0, 2.0], Float(1.0 / 3.0), 7), Ok(-f64::EPSILON / 4.0));
    assert_eq!(q(&[-1.0, 2.0], Ratio(1, 3), 7).map(|v| v.abs() < 1e-30), Ok(true));
}

#[test]
fn empty_nan_and_errors() {
    let r = quantiles(&[], &floats(&[0.5, 1.0]), &opt(7), &go).unwrap();
    assert!(r.values.len() == 2 && r.values.iter().all(|v| v.is_nan()));
    assert_eq!((r.n, r.status), (0, Status::Empty));
    assert_eq!(q(&[5.0], Float(0.9), 6), Ok(5.0));
    assert_eq!(q(&[1.0, NAN], Float(0.5), 7), Err(Error::NanInData(1)));
    let drop = Options { nan: NanPolicy::Drop, ..Options::default() };
    let r = quantiles(&[1.0, NAN, 3.0, NAN], &[Float(0.5)], &drop, &go).unwrap();
    assert_eq!((r.values[0], r.n, r.dropped_nan, r.status), (2.0, 2, 2, Status::Ok));
    for p in [Float(-1e-300), Float(1.0 + f64::EPSILON), Float(NAN), Ratio(1, 0), Ratio(3, 2)] {
        assert_eq!(quantiles(&[1.0], &[Float(0.5), p], &opt(7), &go), Err(Error::BadProbability(1)));
    }
    let fuzzy = Options { fuzz: true, ..opt(1) };
    let x: Vec<f64> = (1..=30).map(f64::from).collect();
    assert_eq!(q(&x, Float(0.1), 1), Ok(4.0));
    assert_eq!(quantiles(&x, &[Float(0.1)], &fuzzy, &go).map(|r| r.values[0]), Ok(3.0));
}

const WIDE_X: [f64; 3] = [1.0, 2.0, 4.0];
const WIDE_W: [f64; 3] = [5e-324, f64::MAX, 1e-300];
fn wide_p() -> Vec<Prob> {
    floats(&[5e-324, 0.5, 0.7, 1.0 - f64::EPSILON / 2.0, 1.0])
}

/// Check, and by hand for the integer weights.
#[test]
fn weighted_step() {
    let r = weighted_inverse_cdf(&X, &W, &floats(&P), false, NanPolicy::Error, &go).unwrap();
    assert_eq!(r.values, STEP);
    assert_eq!((r.n, r.dropped_zero, r.dropped_nan, r.status), (10, 1, 0, Status::Ok));
    // 1 1 2 3 3 3 3 3: F(2) = 3/8
    let (x, w) = ([3.0, 1.0, 2.0, NAN], [5.0, 2.0, 1.0, 0.0]);
    let run = |p, average| weighted_inverse_cdf(&x, &w, &[p], average, NanPolicy::Error, &go).map(|r| r.values[0]);
    assert_eq!(run(Ratio(3, 8), false), Ok(2.0));
    assert_eq!(run(Ratio(3, 8), true), Ok(2.5));
    assert_eq!(run(Float(0.375 + f64::EPSILON), true), Ok(3.0));
    assert_eq!(run(Float(0.25), true), Ok(1.5));
    assert_eq!(run(Float(0.0), true), Ok(1.0));
    assert_eq!(run(Float(1.0), true), Ok(3.0));
    // F(1) = 3/4: neither p = 1/2 nor p = 5/8 (threshold 2.5 of 4) is met exactly
    let r = weighted_inverse_cdf(&[1.0, 2.0], &[3.0, 1.0], &[Ratio(1, 2), Ratio(5, 8), Ratio(3, 4)], true, NanPolicy::Error, &go);
    assert_eq!(r.map(|r| r.values), Ok(vec![1.0, 1.0, 1.5]));
    // ties are one value: the mean is taken after the last of them
    let split = weighted_inverse_cdf(&[1.0, 1.0, 5.0], &[1.0, 1.0, 2.0], &[Ratio(1, 4), Ratio(1, 2)], true, NanPolicy::Error, &go);
    assert_eq!(split.map(|r| r.values), Ok(vec![1.0, 3.0]));
    // sums far beyond 53, and beyond 128, bits
    let w = [1e300, f64::from_bits(1), 1e300];
    let run = |p| weighted_inverse_cdf(&[1.0, 2.0, 3.0], &w, &[p], false, NanPolicy::Error, &go).map(|r| r.values[0]);
    assert_eq!(run(Float(0.5)), Ok(2.0));
    assert_eq!(run(Float(0.5 + f64::EPSILON)), Ok(3.0));
    let r = weighted_inverse_cdf(&WIDE_X, &WIDE_W, &wide_p(), false, NanPolicy::Error, &go);
    assert_eq!(r.map(|r| r.values), Ok(WIDE_STEP.to_vec()));
    // Float and Ratio mixed, not in order, some twice: F = 1/4, 1/2, 3/4, 1
    let ps = [Ratio(3, 4), Float(0.1), Ratio(1, 4), Float(0.75), Float(1e-300), Ratio(1, 3), Float(0.5), Ratio(0, 5)];
    let r = weighted_inverse_cdf(&[1.0, 2.0, 3.0, 4.0], &[1.0; 4], &ps, false, NanPolicy::Error, &go);
    assert_eq!(r.map(|r| r.values), Ok(vec![3.0, 1.0, 1.0, 3.0, 1.0, 2.0, 2.0, 1.0]));
}

/// Check, and the examples of SPEC.md.
#[test]
fn weighted_line() {
    for (a, want) in [Ratio(0, 1), Ratio(1, 3), Float(0.375), Float(1.0)].into_iter().zip(LINE) {
        let r = weighted_interpolated(&X, &W, &floats(&P), a, NanPolicy::Error, &go).unwrap();
        assert_eq!(r.values, want, "a = {a:?}");
        assert_eq!((r.n, r.dropped_zero, r.dropped_nan, r.status), (10, 1, 0, Status::Ok));
    }
    let one = |x: &[f64], w: &[f64], p, a| weighted_interpolated(x, w, &[p], a, NanPolicy::Drop, &go).map(|r| r.values[0]);
    assert_eq!(one(&[1.0, 2.0], &[2.0, 2.0], Float(0.25), Float(1.0)), Ok(1.25));
    assert_eq!(one(&[1.0, 1.0, 2.0], &[1.0, 1.0, 2.0], Float(0.25), Float(1.0)), Ok(1.0));
    assert_eq!(one(&[1.0, 2.0, 3.0], &[2.0, 2.0, 1.0], Float(1.0), Float(1.0)), Ok(2.6666666666666665));
    assert_eq!(one(&[7.0], &[2.0], Float(0.3), Float(1.0)), Ok(7.0));
    // p = P_2 exactly: x_2, whatever its neighbour
    assert_eq!(one(&[-INF, 5.0, 6.0], &[1.0; 3], Ratio(1, 2), Float(1.0)), Ok(5.0));
    // words instead of 128 bits: the last weight is as good as all, so p = 1/4 lies halfway
    // between P_2 = 0 + tiny and P_3 = 1/2 + tiny for a = 1/2
    assert_eq!(one(&[1.0, 2.0, 4.0], &[1e-300, 1e-300, 1e300], Float(0.25), Float(0.5)), Ok(3.0));
    // the longest integers there are
    let r = weighted_interpolated(&WIDE_X, &WIDE_W, &wide_p(), Float(5e-324), NanPolicy::Error, &go);
    assert_eq!(r.map(|r| r.values), Ok(WIDE_LINE.to_vec()));
    let x: Vec<f64> = X[..10].to_vec();
    for (a, t) in [(Ratio(0, 1), 6), (Ratio(1, 3), 8), (Float(0.375), 9), (Float(0.5), 5), (Ratio(1, 1), 7)] {
        let r = weighted_interpolated(&x, &[0.1; 10], &floats(&P), a, NanPolicy::Error, &go).unwrap();
        assert_eq!(r.values, EVEN[t - 1]);
    }
}

#[test]
fn weighted_errors() {
    let e = |x: &[f64], w: &[f64], p, nan| {
        let a = weighted_inverse_cdf(x, w, &[p], true, nan, &go);
        let b = weighted_interpolated(x, w, &[p], Float(0.5), nan, &go);
        assert_eq!(a.as_ref().err(), b.as_ref().err());
        a
    };
    let no = NanPolicy::Error;
    assert_eq!(e(&[1.0], &[], Float(0.5), no), Err(Error::LengthMismatch));
    for w in [-1.0, NAN, INF] {
        assert_eq!(e(&[1.0, 2.0], &[1.0, w], Float(0.5), no), Err(Error::BadWeight(1)));
    }
    assert_eq!(e(&[1.0, NAN], &[1.0, 1.0], Float(0.5), no), Err(Error::NanInData(1)));
    assert_eq!(e(&[1.0], &[1.0], Float(2.0), no), Err(Error::BadProbability(0)));
    assert_eq!(e(&[-INF, INF], &[1.0, 1.0], Float(0.5), no), Err(Error::OppositeInfinities(0)));
    let r = e(&[1.0, NAN, 9.0], &[1.0, 1.0, 0.0], Float(0.5), NanPolicy::Drop).unwrap();
    assert_eq!((r.values[0], r.n, r.dropped_nan, r.dropped_zero, r.status), (1.0, 1, 1, 1, Status::Ok));
    let r = e(&[1.0], &[0.0], Float(0.5), no).unwrap();
    assert!(r.values[0].is_nan() && r.status == Status::Empty && r.dropped_zero == 1);
    let bad = weighted_interpolated(&[1.0], &[1.0], &[], Float(1.5), no, &go);
    assert_eq!(bad, Err(Error::BadConstant));
    // the first probability in the caller's order is named
    let ps = [Float(0.0), Float(0.55), Float(0.5)];
    let r = weighted_inverse_cdf(&[-INF, INF], &[1.0, 1.0], &[Float(0.5), Ratio(1, 2)], true, no, &go);
    assert_eq!(r, Err(Error::OppositeInfinities(0)));
    let r = weighted_interpolated(&[-INF, INF], &[1.0, 1.0], &ps, Float(0.5), no, &go);
    assert_eq!(r, Err(Error::OppositeInfinities(1)));
}

/// Published: Gimond, ES218 lecture notes, section 24.2 (1, 9.5, 18, 23, 26); the others by hand.
#[test]
fn five_numbers() {
    let x = [22.0, 8.0, 11.0, 3.0, 26.0, 1.0, 14.0, 18.0, 20.0, 25.0, 24.0];
    let r = five_number(&x, NanPolicy::Error, &go).unwrap();
    assert_eq!((r.min, r.lower_hinge, r.median, r.upper_hinge, r.max), (1.0, 9.5, 18.0, 23.0, 26.0));
    let x = [24.0, 3.0, 5.0, 10.0, 13.0, 6.0, 16.0, 22.0, 4.0, 19.0, 17.0];
    let r = five_number(&x, NanPolicy::Error, &go).unwrap();
    // sorted: 3 4 5 6 10 13 16 17 19 22 24, depths 6 and 3.5
    assert_eq!((r.min, r.lower_hinge, r.median, r.upper_hinge, r.max), (3.0, 5.5, 13.0, 18.0, 24.0));
    assert_eq!((r.n, r.dropped_nan, r.status), (11, 0, Status::Ok));
    let r = five_number(&[4.0, 1.0, 2.0, NAN, 3.0], NanPolicy::Drop, &go).unwrap();
    assert_eq!((r.min, r.lower_hinge, r.median, r.upper_hinge, r.max), (1.0, 1.5, 2.5, 3.5, 4.0));
    assert_eq!((r.n, r.dropped_nan), (4, 1));
    let r = five_number(&[2.0], NanPolicy::Error, &go).unwrap();
    assert_eq!((r.min, r.lower_hinge, r.median, r.upper_hinge, r.max), (2.0, 2.0, 2.0, 2.0, 2.0));
    let r = five_number(&[], NanPolicy::Error, &go).unwrap();
    assert!(r.min.is_nan() && r.lower_hinge.is_nan() && r.median.is_nan() && r.upper_hinge.is_nan() && r.max.is_nan());
    assert_eq!(r.status, Status::Empty);
    assert_eq!(five_number(&[-INF, INF], NanPolicy::Error, &go), Err(Error::OppositeInfinities(2)));
    assert_eq!(five_number(&[-INF, INF, INF, INF], NanPolicy::Error, &go), Err(Error::OppositeInfinities(1)));
    assert_eq!(five_number(&[-INF, -INF, -INF, INF], NanPolicy::Error, &go), Err(Error::OppositeInfinities(3)));
    assert_eq!(five_number(&[NAN], NanPolicy::Error, &go), Err(Error::NanInData(0)));
}

/// Check for the seven classes from -0.3 to 1.1; the rest by hand.
#[test]
fn edges() {
    assert_eq!(equal_width_edges(-0.3, 1.1, 7, &go).unwrap().values(), WIDTH);
    let e = equal_width_edges(-1.5e308, 1.5e308, 3, &go).unwrap();
    assert_eq!(e.values(), [-1.5e308, -5e307, 5e307, 1.5e308]);
    assert_eq!((e.classes(), e.dropped()), (3, 0));
    assert_eq!(equal_width_edges(1.0, 1.0 + f64::EPSILON, 2, &go), Err(Error::DuplicateEdges(1)));
    for (lo, hi) in [(1.0, 1.0), (2.0, 1.0), (NAN, 1.0), (0.0, INF)] {
        assert_eq!(equal_width_edges(lo, hi, 2, &go), Err(Error::BadRange));
    }
    for k in [0, MAX_CLASSES + 1] {
        assert_eq!(equal_width_edges(0.0, 1.0, k, &go), Err(Error::BadClassCount));
        assert_eq!(equal_count_edges(&[1.0, 2.0], k, &opt(7), Duplicates::Drop, &go), Err(Error::BadClassCount));
    }
    let of = |x: &[f64], nan| equal_width_edges_of(x, 2, nan, &go).map(|e| e.values().to_vec());
    assert_eq!(of(&[3.0, NAN, -1.0, 2.0], NanPolicy::Drop), Ok(vec![-1.0, 1.0, 3.0]));
    assert_eq!(of(&[3.0, NAN], NanPolicy::Error), Err(Error::NanInData(1)));
    assert_eq!(of(&[NAN], NanPolicy::Drop), Err(Error::Empty));

    let x: Vec<f64> = (1..=10).map(f64::from).collect();
    let count = |x: &[f64], k, t, d| equal_count_edges(x, k, &opt(t), d, &go);
    assert_eq!(count(&x, 4, 7, Duplicates::Error).unwrap().values(), [1.0, 3.25, 5.5, 7.75, 10.0]);
    assert_eq!(count(&x, 4, 6, Duplicates::Error).unwrap().values(), [1.0, 2.75, 5.5, 8.25, 10.0]);
    let tied = [1.0, 1.0, 1.0, 2.0, 3.0];
    assert_eq!(count(&tied, 4, 7, Duplicates::Error), Err(Error::DuplicateEdges(1)));
    let e = count(&tied, 4, 7, Duplicates::Drop).unwrap();
    assert_eq!((e.values(), e.dropped(), e.classes()), (&[1.0, 2.0, 3.0][..], 2, 2));
    assert_eq!(count(&[1.0, 1.0], 2, 7, Duplicates::Drop), Err(Error::TooFewEdges));
    assert_eq!(count(&[], 2, 7, Duplicates::Drop), Err(Error::Empty));
    assert_eq!(count(&[-INF, INF], 2, 7, Duplicates::Drop), Err(Error::OppositeInfinities(1)));
    // NaN dropped; thirds of 1..5, type 7: 1, 7/3, 11/3, 5
    let drop = Options { nan: NanPolicy::Drop, ..opt(7) };
    let e = equal_count_edges(&[5.0, NAN, 1.0, 3.0, 2.0, 4.0], 3, &drop, Duplicates::Error, &go).unwrap();
    assert_eq!(e.values(), [1.0, 7.0 / 3.0, 11.0 / 3.0, 5.0]);
    assert_eq!(count(&[1.0, NAN], 2, 7, Duplicates::Drop), Err(Error::NanInData(1)));

    assert_eq!(given_edges(&[0.0, NAN], Duplicates::Drop, &go), Err(Error::NanEdge(1)));
    assert_eq!(given_edges(&[0.0, 2.0, 1.0], Duplicates::Drop, &go), Err(Error::EdgesNotIncreasing(2)));
    assert_eq!(given_edges(&[-0.0, 0.0, 1.0], Duplicates::Error, &go), Err(Error::DuplicateEdges(1)));
    assert_eq!(given_edges(&[-0.0, 0.0, 1.0], Duplicates::Drop, &go).map(|e| e.dropped()), Ok(1));
    let e = given_edges(&[1.0, 2.0, 2.0, 2.0, 5.0], Duplicates::Drop, &go).unwrap();
    assert_eq!((e.values(), e.dropped(), e.classes()), (&[1.0, 2.0, 5.0][..], 2, 2));
    assert_eq!((MAX_LEN, MAX_CLASSES), (140_737_488_355_328, 2_147_483_646));
    assert_eq!(given_edges(&[], Duplicates::Drop, &go), Err(Error::TooFewEdges));
}

/// By hand from the table in SPEC.md section 4.
#[test]
fn classes() {
    let e = given_edges(&[0.0, 1.0, 3.0], Duplicates::Error, &go).unwrap();
    let x = [0.0, 0.5, 1.0, 2.0, 3.0, 4.0, -1.0, NAN, INF];
    let run = |c, low| classify(&x, &e, c, low, NanPolicy::Drop, &go).unwrap();
    let r = run(Closed::Right, false);
    assert_eq!(r.codes, [-1, 0, 0, 1, 1, -1, -1, -1, -1]);
    assert_eq!((&r.counts[..], r.outside, r.nan), (&[2, 2][..], 4, 1));
    assert_eq!(run(Closed::Right, true).codes, [0, 0, 0, 1, 1, -1, -1, -1, -1]);
    assert_eq!(run(Closed::Left, false).codes, [0, 0, 1, 1, -1, -1, -1, -1, -1]);
    let r = run(Closed::Left, true);
    assert_eq!(r.codes, [0, 0, 1, 1, 1, -1, -1, -1, -1]);
    assert_eq!((&r.counts[..], r.outside, r.nan), (&[2, 3][..], 3, 1));
    assert_eq!(classify(&x, &e, Closed::Left, true, NanPolicy::Error, &go), Err(Error::NanInData(7)));
    let all = given_edges(&[-INF, 0.0, INF], Duplicates::Error, &go).unwrap();
    let r = classify(&[-INF, 0.0, INF], &all, Closed::Right, false, NanPolicy::Error, &go).unwrap();
    assert_eq!(r.codes, [-1, 0, 1]);
}

/// The texts are those of Python's "%.{d}g" (check/check.py compares many more).
#[test]
fn interval_labels() {
    let run = |e: &[f64], c, low| labels(&given_edges(e, Duplicates::Error, &go).unwrap(), c, low, &go).unwrap();
    let r = run(&[0.0, 0.25, 1234567.0], Closed::Right, true);
    assert_eq!(r.digits, 3);
    assert_eq!(r.edges, ["0", "0.25", "1.23e+06"]);
    assert_eq!(r.classes, ["[0,0.25]", "(0.25,1.23e+06]"]);
    assert_eq!(run(&[0.0, 0.25, 0.5], Closed::Right, false).classes, ["(0,0.25]", "(0.25,0.5]"]);
    assert_eq!(run(&[0.0, 0.25, 0.5], Closed::Left, false).classes, ["[0,0.25)", "[0.25,0.5)"]);
    assert_eq!(run(&[0.0, 0.25, 0.5], Closed::Left, true).classes, ["[0,0.25)", "[0.25,0.5]"]);
    let r = run(&[-100.0, 0.00012345, 1000.0, 1001.0], Closed::Left, false);
    assert_eq!((r.digits, r.edges), (4, vec!["-100".into(), "0.0001234".into(), "1000".into(), "1001".into()]));
    assert_eq!(run(&[0.0, 999.0, 1000.0], Closed::Left, false).edges, ["0", "999", "1e+03"]);
    let r = run(&[-INF, -0.000012, 100.0, INF], Closed::Left, false);
    assert_eq!(r.edges, ["-inf", "-1.2e-05", "100", "inf"]);
    let r = run(&[0.1, 0.1 + f64::EPSILON / 16.0], Closed::Left, false);
    assert_eq!((r.digits, r.edges), (17, vec!["0.10000000000000001".into(), "0.10000000000000002".into()]));
}

/// By hand: the texts.
#[test]
fn error_texts() {
    for (e, text) in [
        (Error::BadProbability(4), "probability 4 is not in [0, 1]"),
        (Error::BadConstant, "the interpolation constant is not in [0, 1]"),
        (Error::BadType, "the quantile type must be 1 to 9"),
        (Error::NanInData(5), "value 5 is NaN"),
        (Error::OppositeInfinities(6), "result 6 lies between -inf and inf"),
        (Error::LengthMismatch, "values and weights differ in length"),
        (Error::BadWeight(7), "weight 7 is negative or not finite"),
        (Error::Empty, "no data"),
        (Error::TooLarge, "too many values"),
        (Error::BadClassCount, "the number of classes is out of range"),
        (Error::BadRange, "the range is not finite or has no width"),
        (Error::NanEdge(8), "edge 8 is NaN"),
        (Error::EdgesNotIncreasing(9), "edge 9 is below the one before"),
        (Error::DuplicateEdges(1), "edge 1 equals the one before"),
        (Error::TooFewEdges, "fewer than two different edges"),
        (Error::OutOfMemory, "out of memory"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

/// Every function asks at its start and then for each block of its input,
/// and a yes stops it at once.  The least numbers of questions were counted
/// by this test and agree with one for each block of 2^16 in every loop.
#[test]
fn every_long_function_can_be_stopped() {
    // K is a little over two blocks of 2^16
    const K: usize = 140_000;
    let no = NanPolicy::Error;
    let long: Vec<f64> = (0..=K).map(|i| i as f64).collect();
    let p: Vec<Prob> = (0..K as u64).map(|i| Ratio(i, K as u64)).collect();
    let (two, w) = ([1.0, 2.0], [1e300, 5e-324]);
    let e = given_edges(&two, Duplicates::Error, &go).unwrap();
    let many = given_edges(&long, Duplicates::Error, &go).unwrap();
    // name, the least number of questions, the call
    type Call<'a> = Box<dyn Fn(Cancel) -> Option<Error> + 'a>;
    let calls: Vec<(&str, usize, Call)> = vec![
        // p checked, placed, two ranks listed, results written
        ("quantiles, many p", 17, Box::new(|c| quantiles(&two, &p, &opt(7), c).err())),
        ("quantiles, no data", 8, Box::new(|c| quantiles(&[], &p, &opt(7), c).err())),
        ("quantiles, many x", 5, Box::new(|c| quantiles(&long, &[], &opt(7), c).err())),
        ("five_number", 12, Box::new(|c| five_number(&long, no, c).err())),
        // p checked, listed and sorted, results filled, and one question for 2^10 probabilities (136)
        ("weighted (a), many p", 151, Box::new(|c| weighted_inverse_cdf(&two, &two, &p, true, no, c).err())),
        ("weighted (b), many p", 151, Box::new(|c| weighted_interpolated(&two, &w, &p, Float(0.5), no, c).err())),
        // rows read, summed, walked through
        ("weighted (a), many x", 15, Box::new(|c| weighted_inverse_cdf(&long, &long, &[Float(1.0)], true, no, c).err())),
        ("weighted (b), many x", 15, Box::new(|c| weighted_interpolated(&long, &long, &[Float(1.0)], Float(1.0), no, c).err())),
        // probabilities listed, 17 questions of quantiles, edges checked
        ("equal_count_edges", 25, Box::new(|c| equal_count_edges(&two, K, &opt(7), Duplicates::Error, c).err())),
        ("equal_width_edges", 7, Box::new(|c| equal_width_edges(0.0, 1.0, K, c).err())),
        ("equal_width_edges_of", 7, Box::new(|c| equal_width_edges_of(&long, 1, no, c).err())),
        ("given_edges", 4, Box::new(|c| given_edges(&long, Duplicates::Error, c).err())),
        ("classify, many x", 5, Box::new(|c| classify(&long, &e, Closed::Left, true, no, c).err())),
        ("classify, many classes", 5, Box::new(|c| classify(&two, &many, Closed::Left, true, no, c).err())),
        // 3 and 4 digits fail in the first block, 5 in the second, 6 serve for all; then the texts and the classes
        ("labels", 13, Box::new(|c| labels(&many, Closed::Left, true, c).err())),
    ];
    for (name, least, call) in &calls {
        assert_eq!(call(&stop), Some(Error::Cancelled), "{name}");
        let asked = Cell::new(0);
        let count = |at: usize| {
            let asked = &asked;
            move || {
                asked.set(asked.get() + 1);
                asked.get() == at
            }
        };
        assert_eq!(call(&count(usize::MAX)), None, "{name}");
        let all = asked.get();
        assert!(all >= *least, "{name}: {all} questions");
        for at in [2, all / 2, all] {
            asked.set(0);
            assert_eq!(call(&count(at)), Some(Error::Cancelled), "{name}: question {at} of {all}");
            assert_eq!(asked.get(), at, "{name}");
        }
    }
}
