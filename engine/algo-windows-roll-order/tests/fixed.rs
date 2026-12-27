//! Fixed numbers for every public function, option and output. tests/fixed_cases.txt comes from tools/make_fixed_cases.py
//! (definitions of SPEC.md, rational arithmetic); the numbers in this file are worked out by hand.
mod common;
use common::*;
use roll_order::*;

const NAN: f64 = f64::NAN;

fn floats(s: &str) -> Vec<f64> {
    s.split(',').map(|t| if t == "." { NAN } else { t.parse().unwrap() }).collect()
}
fn ints(s: &str) -> Vec<usize> {
    s.split(',').map(|t| t.parse().unwrap()).collect()
}

fn window(spec: &str, n: usize) -> Windows {
    let f: Vec<&str> = spec.split(' ').collect();
    let closed = |s| CLOSED[["right", "left", "both", "neither"].iter().position(|c| *c == s).unwrap()];
    let int = |i: usize| f[i].parse::<usize>().unwrap();
    match f[0] {
        "fixed" => Windows::fixed(n, int(1), f[2] == "1", closed(f[3]), int(4)).unwrap(),
        "time" => Windows::time(&ints(f[4]).iter().map(|&t| t as i64).collect::<Vec<_>>(), int(1) as i64, f[2] == "1", closed(f[3]), &mut || false).unwrap(),
        "around" => Windows::around(n, int(1), int(2)),
        "expanding" => Windows::expanding(n),
        _ => Windows::listed(n, ints(f[1]), ints(f[2]), &mut || false).unwrap(),
    }
}

fn operation(s: &str) -> Op {
    let f: Vec<&str> = s.split(' ').collect();
    match f[0] {
        "min" => Op::Min,
        "max" => Op::Max,
        "median" => Op::Median,
        "quantile" => Op::Quantile(f[1].parse().unwrap(), HOW[["linear", "lower", "higher", "midpoint", "nearest"].iter().position(|h| *h == f[2]).unwrap()]),
        _ => Op::Rank(RankOptions {
            ties: TIES[["average", "min", "max"].iter().position(|h| *h == f[1]).unwrap()],
            ascending: f[2] == "1",
            pct: f[3] == "1",
            of: if f[4] == "last" { RankOf::Last } else { RankOf::Row },
        }),
    }
}

#[test]
fn from_the_definitions() {
    let (mut sets, mut calls) = (0, 0);
    for line in include_str!("fixed_cases.txt").lines() {
        let f: Vec<&str> = line.split('|').collect();
        let w = window(f[1], 12);
        if f[0] == "w" {
            let (bounds, rows): (Vec<&str>, _) = (f[2].split(',').collect(), ints(f[3]));
            assert_eq!((w.rows(), w.len(), w.is_empty()), (12, rows.len(), false), "{line}");
            for r in 0..rows.len() {
                let (s, e) = w.bounds(r).unwrap();
                assert_eq!(if s == e { "-".to_string() } else { format!("{s}:{e}") }, bounds[r], "{line}");
                assert_eq!(w.row(r), Some(rows[r]), "{line}");
            }
            assert_eq!((w.row(rows.len()), w.bounds(rows.len())), (None, None));
            sets += 1;
        } else {
            let o: Vec<&str> = f[3].split(' ').collect();
            let o = Options { min_periods: o[0].parse().unwrap(), missing: if o[1] == "omit" { Missing::Omit } else { Missing::Propagate }, infinite_is_missing: o[2] == "1" };
            let got = run(&floats(f[4]), &w, operation(f[2]), &o).unwrap();
            assert!(same(&got, &floats(f[5])), "{line}\n{got:?}");
            calls += 1;
        }
    }
    assert_eq!((sets, calls), (26, 26 * 36));
}

#[test]
fn defaults() {
    assert_eq!(Options::default(), Options { min_periods: 1, missing: Missing::Omit, infinite_is_missing: false });
    assert_eq!(RankOptions::default(), RankOptions { ties: Ties::Average, ascending: true, pct: false, of: RankOf::Last });
    assert!(Windows::expanding(0).is_empty() && !Windows::expanding(1).is_empty());
}

/// Median and quantiles where the sign of zero, overflow or an infinity decides (SPEC.md, "Quantiles" and difference 2).
#[test]
fn zeros_overflow_infinities() {
    let q = |a: f64, b: f64, q, how| run(&[a, b], &Windows::expanding(2), Op::Quantile(q, how), &Options::default()).unwrap()[1];
    let median = |a: f64, b: f64| run(&[a, b], &Windows::expanding(2), Op::Median, &Options::default()).unwrap()[1];
    // median(-x) = -median(x) as numbers only: {-1, 1} is its own mirror image, and its median is +0
    assert_eq!((median(-1.0, 1.0).to_bits(), median(1.0, -1.0).to_bits()), (0, 0));
    for v in [1.7e308, -1.7e308] {
        assert_eq!(median(v, v), v);
        assert_eq!((q(v, v, 0.5, Interpolation::Midpoint), q(v, v, 0.5, Interpolation::Linear)), (v, v));
    }
    assert_eq!(q(1.6e308, 1.7e308, 0.5, Interpolation::Midpoint), 1.6499999999999999e308); // the mean of the two doubles, by rational arithmetic
    // the exception to "non-decreasing in q": between -inf and +inf there is no value
    let inf = f64::INFINITY;
    let along: Vec<f64> = [0.0, 0.25, 0.5, 0.75, 1.0].iter().map(|&p| q(inf, -inf, p, Interpolation::Linear)).collect();
    assert!(same(&along, &[-inf, NAN, NAN, NAN, inf]));
}

/// pandas' FixedForwardWindowIndexer(window_size = 2) as listed windows: pandas' default min_periods is the indexer's
/// window_size, so the last result is NaN; with min_periods 1 it would be 3. Both seen in pandas 3.1.2.
#[test]
fn forward_indexer() {
    let w = Windows::listed(3, vec![0, 1, 2], vec![2, 3, 3], &mut || false).unwrap();
    let max = |min_periods| rolling_max(&[1.0, 2.0, 3.0], &w, &Options { min_periods, ..Options::default() }, &mut || false).unwrap();
    assert!(same(&max(2), &[2.0, 3.0, NAN]) && same(&max(1), &[2.0, 3.0, 3.0]));
}

/// The numbers 0..199 in mixed order: a window that spans several words of the bitmap.
#[test]
fn long_windows() {
    let x: Vec<f64> = (0..200).map(|i| (i * 77 % 200) as f64).collect();
    let last = |op| *run(&x, &Windows::expanding(200), op, &Options::default()).unwrap().last().unwrap();
    assert_eq!((last(Op::Min), last(Op::Max), last(Op::Median)), (0.0, 199.0, 99.5));
    for (q, want) in [(0.25, 49.75), (0.5, 99.5), (0.75, 149.25)] {
        assert_eq!(last(Op::Quantile(q, Interpolation::Linear)), want);
    }
    // the last value is 199 * 77 mod 200 = 123: 123 are smaller
    assert_eq!(last(Op::Rank(RankOptions::default())), 124.0);
    assert_eq!(last(Op::Rank(RankOptions { ascending: false, pct: true, ..RankOptions::default() })), 77.0 / 200.0);
}

#[test]
fn messages() {
    for (e, want) in [
        (Error::Cancelled, "cancelled"),
        (Error::Memory, "out of memory"),
        (Error::TooLong, "more than 4294967294 rows"),
        (Error::Length { expected: 2, found: 1 }, "lengths differ: 2 and 1"),
        (Error::ZeroStep, "step must be at least 1"),
        (Error::Width, "the width of a time window must be positive"),
        (Error::TimesDecrease { row: 4 }, "times decrease at row 4"),
        (Error::BoundsDecrease { result: 5 }, "window bounds decrease at window 5"),
        (Error::BoundOutside { result: 6 }, "window 6 ends outside the data"),
        (Error::Quantile, "the quantile must be in [0, 1]"),
    ] {
        assert_eq!(e.to_string(), want);
    }
}
