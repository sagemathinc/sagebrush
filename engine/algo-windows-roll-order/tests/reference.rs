//! Against files made by the scripts in tools/: pandas, R and exact rational interpolation.
mod common;
use common::*;
use roll_order::*;

fn floats(s: &str) -> Vec<f64> {
    if s == "-" { return vec![] }
    s.split(',').map(|t| if t == "." { f64::NAN } else { t.trim().parse().unwrap() }).collect()
}
fn ints(s: &str) -> Vec<usize> {
    s.split(',').map(|t| t.parse().unwrap()).collect()
}
fn closed(s: &str) -> Closed {
    CLOSED[["right", "left", "both", "neither"].iter().position(|c| *c == s).unwrap()]
}

/// pandas 3.1.0 computes a rank only when a row enters the window. When rows only leave (the end of a centred
/// series, listed or time windows with equal ends) it repeats the earlier rank, over the new count for pct.
/// It starts from rank 0, which shows for empty windows with min_periods = 0. Turn our ranks into those, and count the results that change.
fn as_pandas_ranks(x: &[f64], w: &Windows, k: RankOptions, least: usize, got: &mut [f64]) -> usize {
    let raw = run(x, w, Op::Rank(RankOptions { pct: false, ..k }), &Options { infinite_is_missing: true, ..Options::default() }).unwrap();
    let (mut kept, mut before, mut changed) = (0.0, 0, 0);
    if (0..w.len()).all(|r| w.bounds(r).is_none_or(|(s, e)| s == e)) {
        return 0;
    }
    for r in 0..w.len() {
        let (s, e) = w.bounds(r).unwrap();
        let m = x[s..e].iter().filter(|v| v.is_finite()).count() as f64;
        if e > before && s < e {
            kept = raw[r];
        } else if m >= least as f64 {
            let v = if k.pct { kept / m } else { kept };
            changed += usize::from(v != got[r] && !(v.is_nan() && got[r].is_nan()));
            got[r] = v;
        }
        before = before.max(e);
    }
    changed
}

#[test]
fn pandas() {
    let (mut cases, mut inexact, mut worst, mut stale) = (0, 0, 0u64, 0);
    for line in include_str!("pandas_cases.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split('|').collect();
        let (win, op, x, want) = (f[0].split(' ').collect::<Vec<_>>(), f[1].split(' ').collect::<Vec<_>>(), floats(f[3]), floats(f[4]));
        let w = match win[0] {
            "fixed" => Windows::fixed(x.len(), win[1].parse().unwrap(), win[2] == "1", closed(win[3]), win[4].parse().unwrap()),
            "time" => Windows::time(&ints(win[4]).iter().map(|&t| t as i64).collect::<Vec<_>>(), win[1].parse().unwrap(), win[2] == "1", closed(win[3]), &mut || false),
            "expanding" => Ok(Windows::expanding(x.len())),
            _ => Windows::listed(x.len(), ints(win[1]), ints(win[2]), &mut || false),
        }.unwrap();
        let op = match op[0] {
            "min" => Op::Min,
            "max" => Op::Max,
            "median" => Op::Median,
            "quantile" => Op::Quantile(op[1].parse().unwrap(), HOW[["linear", "lower", "higher", "midpoint", "nearest"].iter().position(|h| *h == op[2]).unwrap()]),
            _ => Op::Rank(RankOptions { ties: TIES[["average", "min", "max"].iter().position(|h| *h == op[1]).unwrap()], ascending: op[2] == "1", pct: op[3] == "1", of: RankOf::Last }),
        };
        let o = Options { min_periods: f[2].parse().unwrap(), missing: Missing::Omit, infinite_is_missing: true };
        let mut got = run(&x, &w, op, &o).unwrap();
        if let Op::Rank(k) = op {
            stale += as_pandas_ranks(&x, &w, k, o.min_periods, &mut got);
        }
        assert_eq!(got.len(), want.len(), "{line}");
        for (g, p) in got.iter().zip(&want) {
            if g == p || (g.is_nan() && p.is_nan()) { continue }
            // Only linear interpolation may differ: ours is the correctly rounded one (interp_cases, check/).
            assert!(matches!(op, Op::Quantile(_, Interpolation::Linear)), "{line}\n{got:?}");
            let scale = x.iter().filter(|v| !v.is_nan()).fold(0.0f64, |m, v| m.max(v.abs()));
            assert!((g - p).abs() <= 4.0 * f64::EPSILON * scale, "{line}\n{got:?}");
            inexact += 1;
            worst = worst.max(g.to_bits().abs_diff(p.to_bits()));
        }
        cases += 1;
    }
    println!("{cases} cases; {inexact} linear results differ in the last places, by {worst} ulp at most; {stale} stale ranks");
    assert!(stale > 0);
    assert!(cases > 900);
}

#[test]
fn exact_interpolation() {
    let mut n = 0;
    for line in include_str!("interp_cases.txt").lines() {
        let v: Vec<f64> = line.split(' ').map(|t| f64::from_bits(u64::from_str_radix(t, 16).unwrap())).collect();
        // two observations: position h = q
        let w = Windows::expanding(2);
        let r = run(&[v[1], v[0]], &w, Op::Quantile(v[2], Interpolation::Linear), &Options::default()).unwrap();
        assert_eq!(r[1].to_bits(), v[3].to_bits(), "{v:?} {r:?}");
        n += 1;
    }
    assert_eq!(n, 1500);
}

#[test]
fn r_runmed() {
    let mut n = 0;
    for line in include_str!("r_cases.txt").lines().filter(|l| !l.starts_with('#')) {
        let f: Vec<&str> = line.split_whitespace().collect();
        let (k, x, want): (usize, _, _) = (f[1].parse().unwrap(), floats(f[2]), floats(f[3]));
        let got = run(&x, &Windows::fixed(x.len(), k, true, Closed::Right, 1).unwrap(), Op::Median, &Options::default()).unwrap();
        for i in k / 2..x.len() - k / 2 {
            assert_eq!(got[i], want[i], "{line}");
            n += 1;
        }
    }
    assert!(n > 500);
}

/// A decreasing time index: the same call on negated times. Row numbers as values; pandas 3.1.0, rolling("3ns", min_periods=1).
#[test]
fn pandas_decreasing_times() {
    let t: Vec<i64> = [11, 9, 8, 6, 5, 5, 4, 3, 2, 1, 1, 0].iter().map(|t: &i64| -t).collect();
    let x: Vec<f64> = (0..12).map(f64::from).collect();
    for (c, lo, hi) in [(Closed::Right, "0,0,1,2,3,3,3,4,6,7,7,8", "0,1,2,3,4,5,6,7,8,9,10,11"), (Closed::Left, ".,0,0,1,2,2,3,3,4,6,6,7", ".,0,1,2,3,3,5,6,7,8,8,10")] {
        let w = Windows::time(&t, 3, false, c, &mut || false).unwrap();
        assert!(same(&run(&x, &w, Op::Min, &Options::default()).unwrap(), &floats(lo)));
        assert!(same(&run(&x, &w, Op::Max, &Options::default()).unwrap(), &floats(hi)));
    }
}
