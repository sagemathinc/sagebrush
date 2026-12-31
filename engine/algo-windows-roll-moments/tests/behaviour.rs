//! Definitions, options, errors, cost and cancellation
mod common;
use common::*;
use roll_moments::*;

const CLOSED: [Closed; 4] = [Closed::Right, Closed::Left, Closed::Both, Closed::Neither];
const VAR: Stat = Stat::Var { ddof: 1 };

fn roll(x: &[f64], w: usize, s: Stat, o: &Options) -> Vec<f64> {
    let b = Bounds::fixed(x.len(), w, false, Closed::Right, 1, &mut never()).unwrap();
    rolling(x, &b.start, &b.end, s, o, &mut never()).unwrap()
}
fn same(a: &[f64], b: &[f64]) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x == y || x.is_nan() && y.is_nan()), "{a:?} {b:?}");
}

/// The rows of a window, one by one from the interval in SPEC.md
#[test]
fn fixed_bounds_by_definition() {
    for n in 0..9usize {
        for w in 1..12i64 {
            for center in [false, true] {
                for closed in CLOSED {
                    for step in 1..4 {
                        let b = Bounds::fixed(n, w as usize, center, closed, step, &mut never()).unwrap();
                        assert_eq!(b.start.len(), n.div_ceil(step));
                        for (k, i) in (0..n as i64).step_by(step).enumerate() {
                            let last = i + if center { (w - 1) / 2 } else { 0 };
                            let inside = |j: i64| {
                                let first = last - w;
                                match closed {
                                    Closed::Right => first < j && j <= last,
                                    Closed::Left => first <= j && j < last,
                                    Closed::Both => first <= j && j <= last,
                                    Closed::Neither => first < j && j < last,
                                }
                            };
                            let want: Vec<usize> = (0..n).filter(|j| inside(*j as i64)).collect();
                            assert_eq!((b.start[k]..b.end[k]).collect::<Vec<_>>(), want, "n {n} w {w} {center} {closed:?} {step} row {i}");
                        }
                    }
                }
            }
        }
    }
    // window 0, as pandas: empty, but the row before when both ends are closed
    for center in [false, true] {
        for closed in CLOSED {
            let b = Bounds::fixed(4, 0, center, closed, 1, &mut never()).unwrap();
            let out = rolling(&[1.0, 2.0, 4.0, 8.0], &b.start, &b.end, Stat::Sum, &Options::new(0), &mut never()).unwrap();
            assert_eq!(out, if closed == Closed::Both { [0.0, 1.0, 2.0, 4.0] } else { [0.0; 4] });
        }
    }
    let b = Bounds::around(5, 2, 1, 2, &mut never()).unwrap();
    assert_eq!((b.start, b.end), (vec![0, 0, 2], vec![2, 4, 5]));
    let b = Bounds::fixed(3, usize::MAX, true, Closed::Both, usize::MAX, &mut never()).unwrap();
    assert_eq!((b.start, b.end), (vec![0], vec![3]));
}

#[test]
fn time_bounds_by_definition() {
    let mut r = Rng(5);
    for _ in 0..4000 {
        let n = r.below(9);
        let mut t: Vec<i64> = (0..n).map(|_| r.below(12) as i64).collect();
        t.sort();
        let falling = r.below(2) == 1;
        if falling {
            t.reverse();
        }
        let (span, center, closed, step) = (1 + r.below(7) as i64, r.below(2) == 1, CLOSED[r.below(4)], 1 + r.below(2));
        let b = Bounds::time(&t, span, center, closed, step, &mut never()).unwrap();
        for (k, i) in (0..n).step_by(step).enumerate() {
            let inside = |j: usize| {
                let d = 2 * if falling { t[i] - t[j] } else { t[j] - t[i] };
                let (lo, hi) = if center { (-span, span) } else { (-2 * span, 0) };
                let (l, h) = (matches!(closed, Closed::Left | Closed::Both), matches!(closed, Closed::Right | Closed::Both));
                (d > lo || d == lo && l) && (d < hi || d == hi && h) && (center || j <= i)
            };
            assert_eq!((b.start[k]..b.end[k]).collect::<Vec<_>>(), (0..n).filter(|j| inside(*j)).collect::<Vec<_>>(), "{t:?} {span} {center} {closed:?} {i}");
        }
    }
    // the whole range of i64
    let t = [i64::MIN, -1, i64::MAX];
    for center in [false, true] {
        let b = Bounds::time(&t, i64::MAX, center, Closed::Right, 1, &mut never()).unwrap();
        assert_eq!(b.end[0], 1);
    }
    assert_eq!(Bounds::time(&t, i64::MAX, false, Closed::Both, 1, &mut never()).unwrap().start, [0, 0, 2]);
}

#[test]
fn errors() {
    let c = &mut never();
    assert_eq!(Bounds::fixed(3, 2, false, Closed::Right, 0, c), Err(Error::Step));
    assert_eq!(Bounds::fixed(usize::MAX, 2, false, Closed::Right, 1, c), Err(Error::Memory));
    assert_eq!(Bounds::time(&[0, 2, 1], 1, false, Closed::Right, 1, c), Err(Error::NotMonotone { row: 2 }));
    assert_eq!(Bounds::time(&[3, 1, 2], 1, false, Closed::Right, 1, c), Err(Error::NotMonotone { row: 2 }));
    assert_eq!(Bounds::time(&[0], 0, false, Closed::Right, 1, c), Err(Error::Span));
    let o = Options::new(1);
    assert_eq!(rolling(&[1.0], &[0, 0], &[1], VAR, &o, c), Err(Error::Length));
    assert_eq!(rolling(&[1.0], &[0, 0], &[1, 2], VAR, &o, c), Err(Error::Bounds { row: 1 }));
    assert_eq!(rolling_pair(&[1.0], &[], &[0], &[1], PairStat::Corr, &o, c), Err(Error::Length));
    assert_eq!(weighted(&[1.0], &[1.0, -1.0], 1, 1, WeightedStat::Var { ddof: 0 }, &o, c), Err(Error::Weight { index: 1 }));
    assert_eq!(weighted(&[1.0], &[f64::NAN], 0, 1, WeightedStat::Sum, &o, c), Err(Error::Weight { index: 0 }));
    assert_eq!(weighted(&[1.0], &[1.0], 0, 0, WeightedStat::Sum, &o, c), Err(Error::Step));
    assert_eq!(Bounds::grouped(&[(1, Bounds { start: vec![0], end: vec![2] })]), Err(Error::Bounds { row: 0 }));
    // a start after the end is an empty window, wherever it is
    assert_eq!(rolling(&[1.0], &[usize::MAX], &[1], Stat::Sum, &Options::new(0), c), Ok(vec![0.0]));
    assert_eq!(rolling(&[], &[], &[], VAR, &o, c), Ok(vec![]));
}

#[test]
fn huge_values_leave_nothing_behind() {
    // the same results as if the huge value had never been there, bit for bit where all of its windows are over
    let mut r = Rng(6);
    let calm: Vec<f64> = (0..400).map(|_| r.unit()).collect();
    for huge in [1e17, -1e40, 1e200, f64::MAX, f64::INFINITY, f64::NAN] {
        let mut x = calm.clone();
        x[100] = huge;
        let o = Options { infinite: Infinite::Propagate, missing: Missing::Propagate, ..Options::new(1) };
        for s in [Stat::Sum, Stat::Mean, VAR, Stat::Std { ddof: 0 }, Stat::Skew { unbiased: true }, Stat::Kurt { unbiased: true }] {
            let (a, b) = (roll(&calm, 20, s, &o), roll(&x, 20, s, &o));
            for i in (0..100).chain(120..400) {
                // (the centres differ, so skewness and kurtosis may round differently)
                assert!(a[i] == b[i] || a[i].is_nan() && b[i].is_nan() || (a[i] - b[i]).abs() <= 2.3e-16 * a[i].abs(), "{huge} {s:?} {i}: {} {}", a[i], b[i]);
            }
        }
    }
}

#[test]
fn constant_windows() {
    for v in [0.1, 1e-300, -1e300, 5e-324, 1.0 / 3.0] {
        let x = [vec![7.0; 5], vec![v; 60]].concat();
        let o = Options::new(1);
        for i in 5 + 16..65 {
            assert_eq!(roll(&x, 17, Stat::Mean, &o)[i], v);
            assert_eq!(roll(&x, 17, VAR, &o)[i], 0.0);
            assert_eq!(roll(&x, 17, Stat::Std { ddof: 0 }, &o)[i], 0.0);
            assert!(roll(&x, 17, Stat::Skew { unbiased: true }, &o)[i].is_nan());
            assert!(roll(&x, 17, Stat::Kurt { unbiased: false }, &o)[i].is_nan());
        }
        let y: Vec<f64> = (0..65).map(|i| i as f64).collect();
        let b = Bounds::fixed(65, 17, false, Closed::Right, 1, &mut never()).unwrap();
        assert_eq!(rolling_pair(&x, &y, &b.start, &b.end, PairStat::Cov { ddof: 1 }, &o, &mut never()).unwrap()[30], 0.0);
        assert!(rolling_pair(&x, &y, &b.start, &b.end, PairStat::Corr, &o, &mut never()).unwrap()[30].is_nan());
        assert_eq!(weighted(&x, &[0.3, 0.2, 0.7], 1, 1, WeightedStat::Mean, &o, &mut never()).unwrap()[30], v);
        assert_eq!(weighted(&x, &[0.3, 0.2, 0.7], 1, 1, WeightedStat::Var { ddof: 1 }, &o, &mut never()).unwrap()[30], 0.0);
    }
}

#[test]
fn missing_and_infinite() {
    let (i, n) = (f64::INFINITY, f64::NAN);
    let x = [1.0, i, 2.0, -i, 3.0, n, 4.0, 6.0];
    let skip = Options::new(1);
    let ieee = Options { infinite: Infinite::Propagate, missing: Missing::Propagate, ..skip };
    same(&roll(&x, 2, Stat::Sum, &skip), &[1.0, 1.0, 2.0, 2.0, 3.0, 3.0, 4.0, 10.0]);
    same(&roll(&x, 2, Stat::Sum, &ieee), &[1.0, i, i, -i, -i, n, n, 10.0]);
    same(&roll(&x, 3, Stat::Mean, &ieee), &[1.0, i, i, n, -i, n, n, n]);
    same(&roll(&x, 2, VAR, &ieee), &[n, n, n, n, n, n, n, 2.0]);
    same(&roll(&x, 2, Stat::Count, &skip), &[1.0, 2.0, 2.0, 2.0, 2.0, 1.0, 1.0, 2.0]);
    same(&roll(&x, 2, Stat::Sum, &Options { infinite: Infinite::Propagate, ..skip }), &[1.0, i, i, -i, -i, 3.0, 4.0, 10.0]);
    // MATLAB's variance of one value, and an empty window
    let one = Options { single_is_zero: true, ..skip };
    same(&roll(&[5.0, n, n], 2, VAR, &one), &[0.0, 0.0, n]);
    same(&roll(&[5.0, 7.0], 2, Stat::Var { ddof: 2 }, &one), &[n, n]);
    same(&roll(&[n, n], 2, Stat::Sum, &Options::new(0)), &[0.0, 0.0]);
    same(&roll(&[n, n], 2, Stat::Mean, &Options::new(0)), &[n, n]);
    // Count never counts a NaN, whatever the option
    let b = Bounds::expanding(3, 1, &mut never()).unwrap();
    assert_eq!(rolling(&[1.0, n, 3.0], &b.start, &b.end, Stat::Count, &ieee, &mut never()).unwrap(), [1.0, 1.0, 2.0]);
    // weights
    let w = |s, o: &Options| weighted(&x, &[1.0, -1.0], 1, 1, s, o, &mut never()).unwrap();
    same(&w(WeightedStat::Sum, &ieee), &[-1.0, -i, i, i, -i, n, n, -2.0]);
    same(&w(WeightedStat::Mean, &skip), &[1.0, 1.0, 2.0, 2.0, 3.0, 3.0, 4.0, n]);
}

#[test]
fn definitions_of_shape() {
    let z = [0.0, 0.0, 0.0, 1.0];
    let last = |s| roll(&z, 4, s, &Options::new(1))[3];
    assert_eq!(last(Stat::Skew { unbiased: true }), 2.0);
    assert_eq!(last(Stat::Skew { unbiased: false }), (4.0f64 / 3.0).sqrt());
    assert_eq!(last(Stat::Kurt { unbiased: true }), 4.0);
    assert_eq!(last(Stat::Kurt { unbiased: false }), -2.0 / 3.0);
    // a symmetric window of small integers has skewness exactly 0
    assert_eq!(roll(&[1.0, 2.0, 4.0, 5.0], 4, Stat::Skew { unbiased: true }, &Options::new(1))[3], 0.0);
}

/// The largest total number of windows' rows is about 10^10 here: this ends quickly only if the pass is linear.
#[test]
fn monotone_bounds_are_linear() {
    let n = 200_000;
    let x: Vec<f64> = (0..n).map(|i| (i % 1000) as f64).collect();
    let o = Options { max_work: 3 * n as u64, ..Options::new(1) };
    for w in [1, 2, 1000, n / 2, n] {
        let b = Bounds::fixed(n, w, false, Closed::Right, 1, &mut never()).unwrap();
        rolling(&x, &b.start, &b.end, VAR, &o, &mut never()).unwrap();
    }
    // starts that only fall are linear too
    let start: Vec<usize> = (0..n).rev().collect();
    rolling(&x, &start, &vec![n; n], VAR, &o, &mut never()).unwrap();
    // long windows that jump about are not, and say so
    let end: Vec<usize> = (0..n).map(|i| if i % 2 == 0 { n } else { n - 1 }).collect();
    assert_eq!(rolling(&x, &vec![0; n], &end, VAR, &o, &mut never()), Err(Error::Work));
    assert_eq!(weighted(&x, &vec![1.0; 1000], 0, 1, WeightedStat::Mean, &o, &mut never()), Err(Error::Work));
}

#[test]
fn cancels() {
    let n = 100_000;
    let x = vec![1.0; n];
    let b = Bounds::fixed(n, 5000, false, Closed::Right, 1, &mut never()).unwrap();
    for after in [0, 1, 5, 30, 60] {
        let mut k = 0;
        let mut stop = || {
            k += 1;
            k > after
        };
        assert_eq!(rolling(&x, &b.start, &b.end, VAR, &Options::new(1), &mut stop), Err(Error::Cancelled));
        assert_eq!(k, after + 1);
        k = 0;
        let mut stop = || {
            k += 1;
            k > after
        };
        assert_eq!(weighted(&x, &vec![1.0; 100], 0, 1, WeightedStat::Sum, &Options::new(1), &mut stop), Err(Error::Cancelled));
    }
    assert_eq!(Bounds::expanding(n, 1, &mut || true), Err(Error::Cancelled));
}

/// Weights that cancel: W = 0 is decided exactly, and so is the sign of W
#[test]
fn weights_that_cancel() {
    let o = Options { infinite: Infinite::Propagate, ..Options::new(1) };
    let mean = |x: &[f64], w: &[f64]| *weighted(x, w, w.len() - 1, 1, WeightedStat::Mean, &o, &mut never()).unwrap().last().unwrap();
    let x = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
    let p = |k| 2f64.powi(k);
    // W = 0
    assert!(mean(&x, &[1.0, 1e-20, 1e-40, -1.0, -1e-20, -1e-40]).is_nan());
    assert!(mean(&x, &[1.0, p(-60), p(-120), -1.0, -p(-60), -p(-120)]).is_nan());
    assert!(mean(&x, &[1e300, 1.0, 1e-300, -1e300, -1.0, -1e-300]).is_nan());
    // W is not 0, though double-word sums lose it
    assert_eq!(mean(&[0.1; 6], &[1e300, 1.0, -2.0, -0.05530, -0.0, -1e300]), 0.1);
    assert_eq!(mean(&[0.1; 5], &[1.0, p(-60), p(-120), -1.0, -p(-60)]), 0.1);
    assert_eq!(mean(&[0.1; 5], &[1e300, -5e-324, 1.0, -1e300, -1.0]), 0.1);
    // the numerator cancels as well, and products leave the range of f64
    assert_eq!(mean(&[1e300, 1e-300, 1e300, 4.0], &[1e300, 1e-300, -1e300, 2.0]), 4.0);
    let sum = |x: &[f64], w: &[f64]| weighted(x, w, w.len() - 1, 1, WeightedStat::Sum, &o, &mut never()).unwrap()[w.len() - 1];
    assert_eq!(sum(&[1e300, 1e-300, 1e300, 4.0], &[1e300, 1e-300, -1e300, 2.0]), 8.0);
    // an infinite value: the sign of W counts
    let i = f64::INFINITY;
    assert_eq!(mean(&[1.0, i, 1.0, 1.0], &[1e300, 1.0, -1e300, -3.0]), -i);
    assert_eq!(mean(&[1.0, i, 1.0, 1.0], &[1e300, 1.0, -1e300, 3.0]), i);
}

/// The Callers table of SPEC.md for MATLAB, with the results that MathWorks' pages describe
#[test]
fn matlab_map() {
    let n = f64::NAN;
    let x = [1.0, n, n, n, 8.0, 7.0];
    let b = Bounds::fixed(6, 3, true, Closed::Right, 1, &mut never()).unwrap();
    let f = |s, o: &Options| rolling(&x, &b.start, &b.end, s, o, &mut never()).unwrap();
    let omit = |mp| Options { infinite: Infinite::Propagate, single_is_zero: true, ..Options::new(mp) };
    same(&f(Stat::Sum, &omit(0)), &[1.0, 1.0, 0.0, 8.0, 15.0, 15.0]);
    same(&f(Stat::Mean, &omit(0)), &[1.0, 1.0, n, 8.0, 7.5, 7.5]);
    same(&f(VAR, &omit(0)), &[0.0, 0.0, n, 0.0, 0.5, 0.5]);
    same(&f(Stat::Var { ddof: 0 }, &omit(0)), &[0.0, 0.0, n, 0.0, 0.25, 0.25]);
    let include = Options { missing: Missing::Propagate, ..omit(0) };
    same(&f(Stat::Sum, &include), &[n, n, n, n, n, 15.0]);
    same(&f(Stat::Sum, &Options { min_rows: 3, ..include }), &[n; 6]);
    same(&f(Stat::Sum, &Options { min_rows: 3, ..omit(0) }), &[n, 1.0, 0.0, 8.0, 15.0, n]);
    same(&f(Stat::Count, &Options { min_rows: 3, ..include }), &[n, 1.0, 0.0, 1.0, 2.0, n]);
    let w = weighted(&x, &[1.0; 3], 1, 1, WeightedStat::Sum, &Options { min_rows: 3, ..omit(0) }, &mut never()).unwrap();
    same(&w, &[n, 1.0, 0.0, 8.0, 15.0, n]);
    let c = rolling_pair(&x, &x, &b.start, &b.end, PairStat::Cov { ddof: 1 }, &omit(0), &mut never()).unwrap();
    same(&c, &[0.0, 0.0, n, 0.0, 0.5, 0.5]);
    let y = [1.0; 6];
    let c = rolling_pair(&y, &y, &b.start, &b.end, PairStat::Cov { ddof: 1 }, &Options { min_rows: 3, ..omit(0) }, &mut never()).unwrap();
    same(&c, &[n, 0.0, 0.0, 0.0, 0.0, n]);
}

fn cov(x: &[f64], y: &[f64], w: usize, ddof: usize, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    let b = Bounds::fixed(x.len(), w, false, Closed::Right, 1, &mut never()).unwrap();
    rolling_pair(x, y, &b.start, &b.end, PairStat::Cov { ddof }, o, cancel)
}

/// An infinity only where the exact result overflows, and with its sign
#[test]
fn infinities_are_right() {
    let (i, m, o) = (f64::INFINITY, f64::MAX, Options::new(1));
    let last = |x: &[f64], y: &[f64], ddof| *cov(x, y, x.len(), ddof, &o, &mut never()).unwrap().last().unwrap();
    let a = 2.4153359518857865e170;
    let (x, y) = ([-a, a, a, -a, 5.4e-15 * a], [a, a, -a, -a, 2.4e-19 * a]);
    // (by rational arithmetic; two words give -inf)
    assert_eq!(last(&x, &y, 0), 1.2097066716114778e307);
    assert_eq!(last(&x, &y.map(|v| -v), 0), -1.2097066716114778e307);
    let z = [-a, a, a, -a, 5.4e-14 * a];
    assert_eq!(last(&z, &y, 0), 1.2097066716114778e308);
    assert_eq!(last(&z.map(|v| 2.0 * v), &y, 0), i);
    assert_eq!(last(&z.map(|v| -2.0 * v), &y, 0), -i);
    assert_eq!(last(&[-m, m, m, -m, 1e292], &[m, m, -m, -m, -1e292], 0), -i);
    // the exact covariance is an ordinary number, or 0
    assert_eq!(last(&[-a, a, a, -a], &[a, a, -a, -a], 1), 0.0);
    let q = 2f64.powi(600);
    // n = 8, sum x = 8, sum y = -8, sum xy = -16: (8 * -16 + 64) / 64
    assert_eq!(last(&[-q, q, q, -q, 2.0, 2.0, 2.0, 2.0], &[q, q, -q, -q, -2.0, -2.0, -2.0, -2.0], 0), -1.0);
    // sums at the limit: MAX + 2^970 is the first to round to an infinity
    let sum = |v: &[f64]| roll(v, v.len(), Stat::Sum, &o)[v.len() - 1];
    let half = 2f64.powi(970);
    assert_eq!(sum(&[m, half]), i);
    assert_eq!(sum(&[m, half, -5e-324]), m);
    assert_eq!(sum(&[-m, -half, 5e-324]), -m);
    // weights >= 0
    let w = |x: &[f64], w: &[f64]| *weighted(x, w, w.len() - 1, 1, WeightedStat::Sum, &o, &mut never()).unwrap().last().unwrap();
    let (p, e) = (4.5e169, 3.6e170);
    let t = 1.0 + f64::EPSILON;
    // p e (t - 1)^2 > 0, about 3.6e308
    assert_eq!(w(&[p * t, -p, p, -p * t], &[e * t, e * t, e, e]), i);
    assert_eq!(w(&[f64::NAN, m, -m, 1.0], &[m, m, m, 3.0]), 3.0);
}

/// Huge results that are certain are not computed again; the others count as work, and can be cancelled
/// A window whose sum is small beside its terms has the same answer whatever the rest of the column holds
#[test]
fn cancelling_sums_are_the_windows_own() {
    let mut x = vec![0.0; 1000];
    (x[0], x[1], x[2]) = (1e60, -1e60, 1.0);
    let o = Options { infinite: Infinite::Propagate, missing: Missing::Propagate, ..Options::new(0) };
    let b = Bounds::around(1000, 250, 249, 1, &mut never()).unwrap();
    for far in [0.0, 1e300, -5e-324, f64::MAX, f64::INFINITY, f64::NAN] {
        x[999] = far;
        let get = |s| rolling(&x, &b.start, &b.end, s, &o, &mut never()).unwrap();
        let (sum, mean) = (get(Stat::Sum), get(Stat::Mean));
        assert!(sum[..251].iter().all(|v| *v == 1.0) && sum[251] == 1.0 - 1e60 && sum[252] == 1.0 && sum[253] == 0.0, "{far} {:?}", &sum[..4]);
        assert!(mean[0] == 0.004 && mean[250] == 0.002 && mean[252] == 0.002, "{far}");
    }
    // sums that no double word holds, against exact integers
    let mut r = Rng(12);
    for round in 0..300 {
        let n = 3 + r.below(60);
        let mut x: Vec<f64> = (0..n).map(|_| 10f64.powf([20.0, 60.0, 300.0][round % 3] * r.unit()) * (r.unit() - 0.5)).collect();
        for i in 0..n / 2 {
            let (j, v) = (r.below(n), x[i]);
            x[j] = -v;
        }
        let (mut start, mut end) = (vec![], vec![]);
        for _ in 0..n {
            let (s, e) = (r.below(n), 1 + r.below(n));
            start.push(s.min(e));
            end.push(s.max(e));
        }
        for (s, k) in [(Stat::Sum, roll_moments_check::Kind::Sum), (Stat::Mean, roll_moments_check::Kind::Mean)] {
            let out = rolling(&x, &start, &end, s, &Options::new(1), &mut never()).unwrap();
            let t = roll_moments_check::rolling(k, &x, &[], &start, &end, 1, &out).unwrap_or_else(|e| panic!("{s:?} {e:?} {x:?}"));
            assert!(t.1 == 0, "{s:?} {x:?}");
        }
    }
}

#[test]
fn exact_windows_cost() {
    let n = 20_000;
    let mut r = Rng(9);
    let x: Vec<f64> = (0..n).map(|_| 1e200 * r.unit()).collect();
    let o = Options { max_work: 3 * n as u64, ..Options::new(1) };
    let out = cov(&x, &x, 5000, 1, &o, &mut never()).unwrap();
    assert!(out[1..].iter().all(|v| *v == f64::INFINITY));
    // every window of these is in doubt
    let (x, y): (Vec<f64>, Vec<f64>) = (0..n).map(|i| [(-1e200, 1e200), (1e200, 1e200), (1e200, -1e200), (-1e200, -1e200)][i % 4]).unzip();
    assert_eq!(cov(&x, &y, 5000, 1, &o, &mut never()), Err(Error::Work));
    let mut k = 0;
    let mut stop = || {
        k += 1;
        k > 100
    };
    assert_eq!(cov(&x, &y, 5000, 1, &Options::new(1), &mut stop), Err(Error::Cancelled));
    let out = cov(&x, &y, 40, 1, &Options::new(1), &mut never()).unwrap();
    assert!(out[39..].iter().step_by(4).all(|v| *v == 0.0));
}

/// Huge rows among ordinary ones: only windows in real doubt are computed exactly, and these with sums that move along
#[test]
fn huge_rows_stay_linear() {
    let (n, w) = (30_000, 10_000);
    let mut r = Rng(10);
    let u: Vec<f64> = (0..n).map(|_| r.unit()).collect();
    let v: Vec<f64> = (0..n).map(|_| r.unit()).collect();
    let work = |k: usize| Options { max_work: (k * n) as u64, ..Options::new(1) };
    let calm = cov(&u, &v, w, 1, &work(3), &mut never()).unwrap();
    let m = f64::MAX;
    for at in [0, n / 2] {
        for (p, q) in [((at, 1e170), (at, 1e170)), ((at, m), (at, m)), ((at, 1e300), (at + 9, 1e40)), ((at, -1e200), (at, 1e250)), ((at, m), (at, 1.0))] {
            let (mut x, mut y) = (u.clone(), v.clone());
            (x[p.0], y[q.0]) = (p.1, q.1);
            let out = cov(&x, &y, w, 1, &work(3), &mut never()).unwrap();
            for i in (0..at).chain(at + 9 + w..n) {
                assert!(out[i] == calm[i] || i == 0, "{i}: {} {}", out[i], calm[i]);
            }
            // (every 1999th window against exact integers)
            for i in (1..n).step_by(1999) {
                let s = (i + 1).saturating_sub(w);
                roll_moments_check::window(roll_moments_check::Kind::Cov(1), &x[s..=i], &y[s..=i], out[i]).unwrap();
            }
        }
    }
    // four rows that cancel: all windows with them are in doubt
    let (mut x, mut y) = (u.clone(), v.clone());
    for (k, (p, q)) in [(-m, m), (m, m), (m, -m), (-m, -m)].into_iter().enumerate() {
        (x[n / 2 + k], y[n / 2 + k]) = (p, q);
    }
    let out = cov(&x, &y, w, 1, &work(3 + 2 + 64), &mut never()).unwrap();
    assert!(out[n / 2 + 3..n / 2 + w].iter().all(|v| v.is_finite()));
    for i in (n / 2 - 500..n).step_by(997) {
        let s = (i + 1).saturating_sub(w);
        roll_moments_check::window(roll_moments_check::Kind::Cov(1), &x[s..=i], &y[s..=i], out[i]).unwrap();
    }
    // windows that jump between the two ends start their exact sums again: not 2 n steps for each
    for (k, (p, q)) in [(-m, m), (m, m), (m, -m), (-m, -m)].into_iter().enumerate() {
        (x[k], y[k], x[n - 1 - k], y[n - 1 - k]) = (p, q, p, q);
    }
    let (start, end): (Vec<_>, Vec<_>) = (0..1000).map(|k| if k % 2 == 0 { (0, 10) } else { (n - 10, n) }).unzip();
    let cheap = Options { max_work: 1000 * (1 + 10 + 10 + 64), ..Options::new(1) };
    let out = rolling_pair(&x, &y, &start, &end, PairStat::Cov { ddof: 1 }, &cheap, &mut never()).unwrap();
    roll_moments_check::rolling(roll_moments_check::Kind::Cov(1), &x, &y, &start, &end, 1, &out).unwrap();
    // sums beside the limit, all in doubt
    let mut x: Vec<f64> = u.iter().map(|v| v - 0.5).collect();
    (x[0], x[1]) = (m, 2f64.powi(970));
    let b = Bounds::expanding(n, 1, &mut never()).unwrap();
    let out = rolling(&x, &b.start, &b.end, Stat::Sum, &work(3 + 2 + 64), &mut never()).unwrap();
    let mut rest = 0.0;
    for i in 2..n {
        rest += x[i];
        assert_eq!(out[i], if rest < 0.0 { m } else { f64::INFINITY }, "{i} {rest}");
    }
    // weights: the window's own terms decide
    let (mut x, mut a) = (u.clone(), vec![1.0; 100]);
    (x[0], a[0]) = (m, 1e300);
    let o = Options { max_work: (3 * 100 * n + n) as u64, ..Options::new(1) };
    let out = weighted(&x, &a, 99, 1, WeightedStat::Sum, &o, &mut never()).unwrap();
    assert!(out[99] == f64::INFINITY && out[100..].iter().all(|v| v.is_finite()));
}

/// Whether the sums are exact is a matter of the weights the caller gives, not of those that fall on a value (SPEC.md, "Values")
#[test]
fn one_negative_weight_makes_all_sums_exact() {
    let last = |x: &[f64], w: &[f64], s| *weighted(x, w, w.len() - 1, 1, s, &Options::new(1), &mut never()).unwrap().last().unwrap();
    let at = |x: &[f64], w: &[f64], before, s| *weighted(x, w, before, 1, s, &Options::new(1), &mut never()).unwrap().last().unwrap();
    let (sum, mean) = (WeightedStat::Sum, WeightedStat::Mean);
    let nan = f64::NAN;
    let x = [1e100, 1.0, -1e100];
    let w = [1.0, 1.0, 1.0, -1.0];
    // beyond the last row, before the first, on a NaN, on an infinity that counts as missing
    assert_eq!((at(&x, &w, 2, sum), at(&x, &w, 2, mean)), (1.0, 1.0 / 3.0));
    assert_eq!((last(&x, &[-1.0, 1.0, 1.0, 1.0], sum), last(&x, &[-1.0, 1.0, 1.0, 1.0], mean)), (1.0, 1.0 / 3.0));
    for gap in [nan, f64::INFINITY] {
        assert_eq!((last(&[1e100, 1.0, -1e100, gap], &w, sum), last(&[1e100, 1.0, -1e100, gap], &w, mean)), (1.0, 1.0 / 3.0));
    }
    assert_eq!(at(&[1e16, 0.04, -2.74, -1.5, 4.26, -1e16], &[1.0, 1.0, 1.0, 1.0, 1.0, 1.0, -1.0], 5, sum), 0.059999999999999575);
    // everyday decimals: the nearest f64 to (0.1 + 0.3 + 1.1) as the f64 are, and with weights
    assert_eq!(at(&[1e17, 0.1, 0.3, 1.1, -1e17], &[1.0, 1.0, 1.0, 1.0, 1.0, -0.1], 4, sum), 1.5);
    // all negative
    let x3 = [1e100, 0.3, -1e100];
    assert_eq!((last(&x3, &[-1.0; 3], sum), last(&x3, &[-1.0; 3], mean)), (-0.3, 0.3 / 3.0));
    assert_eq!((last(&[f64::MAX, f64::MAX], &[-1.0; 2], sum), last(&[f64::MAX, f64::MAX], &[-1.0; 2], mean)), (f64::NEG_INFINITY, f64::MAX));
    for zero in [0.0, -0.0, 1e-200] {
        let z = [zero, -zero];
        same(&[last(&z, &[-1.0; 2], sum), last(&z, &[-1.0; 2], mean), last(&z, &[1.0; 2], mean)], &[0.0; 3]);
        assert!(last(&z, &[-1.0; 2], mean).is_sign_positive() && last(&z, &[-1.0; 2], sum).is_sign_positive());
    }
    let inf = Options { infinite: Infinite::Propagate, ..Options::new(1) };
    let of = |x: &[f64], w: &[f64], before, s| *weighted(x, w, before, 1, s, &inf, &mut never()).unwrap().last().unwrap();
    assert_eq!((of(&[f64::INFINITY, 1.0], &[-1.0; 2], 1, sum), of(&[f64::INFINITY, 1.0], &[-1.0; 2], 1, mean)), (f64::NEG_INFINITY, f64::INFINITY));
    assert_eq!((of(&[f64::INFINITY, 1.0], &w, 1, sum), of(&[f64::INFINITY, 1.0], &w, 1, mean)), (f64::INFINITY, f64::INFINITY));
    // -0.0 is a weight of 0: no other path, and allowed for a variance
    let x: Vec<f64> = (0..50).map(|i| [0.1, 0.3, 1.1, 1e30, -1e30, 19.99][i % 6]).collect();
    for s in [sum, mean, WeightedStat::Var { ddof: 1 }] {
        let run = |z: f64| weighted(&x, &[1.1, 0.3, z, 0.1, 1.0], 2, 1, s, &Options::new(1), &mut never()).unwrap();
        same(&run(-0.0), &run(0.0));
    }
}

/// Also one far down a long list of weights, and one that is nearly 0
#[test]
fn a_negative_weight_anywhere_counts() {
    let x = [1e100, 1.0, -1e100];
    let last = |w: &[f64], s| weighted(&x, w, 2, 1, s, &Options::new(1), &mut never()).map(|v| v[2]);
    let (sum, mean) = (WeightedStat::Sum, WeightedStat::Mean);
    for len in [4, 4097, 10_000] {
        for at in [3, 100, 4095, 4096, 5000, 9999] {
            if at < len {
                for small in [-1.0, -0.1, -1e-300, -1e-310, -5e-324] {
                    let mut w = vec![1.0; len];
                    w[at] = small;
                    assert_eq!((last(&w, sum), last(&w, mean)), (Ok(1.0), Ok(1.0 / 3.0)), "{len} {at} {small}");
                    assert_eq!(last(&w, WeightedStat::Var { ddof: 1 }), Err(Error::Weight { index: at }), "{len} {at} {small}");
                }
            }
        }
    }
}

/// Values just below half a unit of the sum, all rounded the same way: without normalizing every 8 rows the errors grow with n^2.
/// `y` puts the exact sum next to a tie, by less than those errors and more than the bound that asks for integers
#[test]
fn rests_are_normalized() {
    let p = |k: i32| 2f64.powi(k);
    let n = 1024;
    // 1, then n values just below 2^-53 whose last bits are lost one by one
    let small = p(-53) * (1.0 - p(-44) - p(-53));
    for k in 80..100 {
        for beside in [p(-k), -p(-k)] {
            // 1 + 1024 small + y = 1 + 2^-43 + 2^-53 + beside
            let y = p(-53) + p(-87) + p(-96) + beside;
            let mut x = vec![0.0, 1.0, y];
            x.extend(vec![small; n]);
            // the sum after the centre, then the one in front of it
            for back in [true, false] {
                if !back {
                    x.reverse();
                }
                let b = if back { Bounds { start: vec![0, 0], end: vec![1, x.len()] } } else { Bounds { start: vec![0], end: vec![x.len()] } };
                let out = rolling(&x, &b.start, &b.end, Stat::Sum, &Options::new(1), &mut never()).unwrap();
                let far = roll_moments_check::rolling(roll_moments_check::Kind::Sum, &x, &[], &b.start, &b.end, 1, &out).unwrap().1;
                assert!(far == 0, "{k} {beside:e} {back}: not the nearest double");
            }
        }
    }
}

/// Sums whose terms are up to 2^2000 apart: what is left when the largest cancel is the nearest double too
#[test]
fn terms_far_apart_that_cancel() {
    for (a, b, c) in [(1e300, 1e-30, 1e-45), (1e300, 1e-30, 1e-60), (1e300, 1e-100, 1e-200), (1e250, 1e-40, 1e-120), (1e300, 3e-300, 2e-305)] {
        for x in [[a, b, -a, c], [b, a, c, -a], [c, a, b, -a], [a, -a, b, c]] {
            for (s, k) in [(Stat::Sum, roll_moments_check::Kind::Sum), (Stat::Mean, roll_moments_check::Kind::Mean)] {
                let (start, end) = ([0, 0, 0], [2, 3, 4]);
                let out = rolling(&x, &start, &end, s, &Options::new(1), &mut never()).unwrap();
                assert!(matches!(roll_moments_check::rolling(k, &x, &[], &start, &end, 1, &out), Ok((_, 0))), "{s:?} {x:?}: {out:?}");
            }
        }
    }
}

/// A row is missing if one of its two values is NaN, whatever the other one is
#[test]
fn nan_beside_an_infinity() {
    let o = Options { infinite: Infinite::Propagate, ..Options::new(1) };
    let (nan, inf) = (f64::NAN, f64::INFINITY);
    for other in [inf, -inf] {
        for (x, y) in [([1.0, nan, 2.0, 4.0], [1.0, other, 3.0, 5.0]), ([1.0, other, 2.0, 4.0], [1.0, nan, 3.0, 5.0])] {
            // the rows (1, 1), (2, 3), (4, 5): 3 * 27 - 7 * 9 = 18, over 9
            assert_eq!(rolling_pair(&x, &y, &[0], &[4], PairStat::Cov { ddof: 0 }, &o, &mut never()), Ok(vec![2.0]));
        }
    }
}

#[test]
fn single_values_weights_of_zero_and_empty_groups() {
    let w = |x: &[f64], w: &[f64], s, o: &Options| weighted(x, w, w.len() - 1, 1, s, o, &mut never()).unwrap();
    let o = Options { single_is_zero: true, ..Options::new(1) };
    assert_eq!(w(&[3.0], &[1.0], WeightedStat::Var { ddof: 1 }, &o), [0.0]);
    assert!(w(&[3.0], &[1.0], WeightedStat::Var { ddof: 2 }, &o)[0].is_nan());
    // a NaN counts as missing under a weight of 0 too
    let o = Options { missing: Missing::Propagate, ..Options::new(1) };
    assert!(w(&[f64::NAN, 1.0], &[0.0, 1.0], WeightedStat::Sum, &o)[1].is_nan());
    // an empty window may start anywhere
    let g = |s, e| (3, Bounds { start: vec![s], end: vec![e] });
    assert_eq!(Bounds::grouped(&[g(0, 3), g(!0, 2)]), Ok(Bounds { start: vec![0, 5], end: vec![3, 5] }));
}
