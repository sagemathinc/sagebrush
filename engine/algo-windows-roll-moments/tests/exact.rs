//! Every window of random and adversarial series against exact integer arithmetic (check/), for every statistic.
mod common;
use common::*;
use roll_moments::*;
use roll_moments_check as chk;
use roll_moments_check::Kind;

const NAN: f64 = f64::NAN;

/// Series that hurt: what each one is for is in its name
fn series(kind: usize, n: usize, r: &mut Rng) -> Vec<f64> {
    let mut u = |lo: f64, hi: f64| lo + (hi - lo) * r.unit();
    let mut v: Vec<f64> = match kind {
        0 => (0..n).map(|_| u(-1.0, 1.0)).collect(),
        1 => (0..n).map(|_| u(0.0, 6.0).floor()).collect(),
        // a large level with small noise
        2 => (0..n).map(|_| 1e9 + u(0.0, 1e-3)).collect(),
        3 => (0..n).map(|_| 1e15 + u(0.0, 8.0).floor()).collect(),
        // huge values that enter and leave
        4 => (0..n).map(|i| if i % 11 == 3 { 1e40 * u(-1.0, 1.0) } else { u(-1.0, 1.0) }).collect(),
        5 => (0..n).map(|i| if i % 13 == 5 { 1e300 } else if i % 13 == 7 { -1e300 } else { u(0.0, 1e-5) }).collect(),
        // constant stretches
        6 => (0..n).map(|i| if i / 9 % 2 == 0 { 0.1 } else { u(0.0, 3.0).floor() / 10.0 }).collect(),
        // every scale
        7 => (0..n).map(|_| u(-1.0, 1.0) * 10f64.powf(u(-307.0, 308.0))).collect(),
        8 => (0..n).map(|_| f64::from_bits((u(0.0, 9.0)) as u64)).collect(),
        9 => (0..n).map(|_| if u(0.0, 1.0) < 0.5 { f64::MAX } else { -f64::MAX }).collect(),
        // one unit in the last place apart
        10 => (0..n).map(|_| f64::from_bits(0.1f64.to_bits() + u(0.0, 3.0) as u64)).collect(),
        11 => (0..n).map(|i| i as f64).collect(),
        12 => (0..n).map(|i| 1.5f64.powi(i as i32 % 90)).collect(),
        // the ends of the range of the fast path
        13 => (0..n).map(|_| u(-1.0, 1.0).signum() * 2f64.powi(if u(0.0, 1.0) < 0.5 { 180 } else { -180 }) * u(1.0, 1.0)).collect(),
        14 => (0..n).map(|_| u(-1.0, 1.0).signum() * 2f64.powi(if u(0.0, 1.0) < 0.5 { 400 } else { -399 }) * u(0.5, 1.0)).collect(),
        // everyday decimals: prices in cents, tenths, and the same between two huge values
        16 => (0..n).map(|_| u(-5000.0, 20000.0).floor() / 100.0).collect(),
        17 => (0..n).map(|_| [0.1, 0.2, 0.3, 0.7, 1.1, 2.2, -0.1, -0.3, -1.1, 19.99][u(0.0, 10.0) as usize]).collect(),
        18 => (0..n).map(|i| if i % 6 == 1 { 1e16 } else if i % 6 == 5 { -1e16 } else { u(-500.0, 500.0).floor() / 100.0 }).collect(),
        // tiny, all of one scale
        _ => (0..n).map(|_| 1e-160 * u(1.0, 2.0)).collect(),
    };
    if r.below(3) == 0 {
        for a in &mut v {
            match r.below(12) {
                0 | 1 => *a = NAN,
                2 => *a = f64::INFINITY,
                3 => *a = f64::NEG_INFINITY,
                _ => {}
            }
        }
    }
    v
}
const KINDS: usize = 19;
/// ROLL_ROUNDS=50 for a longer run, with other series
fn more() -> usize {
    std::env::var("ROLL_ROUNDS").ok().and_then(|v| v.parse().ok()).unwrap_or(1)
}

const STATS: [(Stat, Kind); 14] = [
    (Stat::Sum, Kind::Sum),
    (Stat::Mean, Kind::Mean),
    (Stat::Var { ddof: 0 }, Kind::Var(0)),
    (Stat::Var { ddof: 1 }, Kind::Var(1)),
    (Stat::Var { ddof: 3 }, Kind::Var(3)),
    (Stat::Std { ddof: 0 }, Kind::Std(0)),
    (Stat::Std { ddof: 1 }, Kind::Std(1)),
    (Stat::Sem { ddof: 1 }, Kind::Sem(1)),
    (Stat::Sem { ddof: 2 }, Kind::Sem(2)),
    (Stat::Skew { unbiased: true }, Kind::Skew(true)),
    (Stat::Skew { unbiased: false }, Kind::Skew(false)),
    (Stat::Kurt { unbiased: true }, Kind::Kurt(true)),
    (Stat::Kurt { unbiased: false }, Kind::Kurt(false)),
    (Stat::Var { ddof: 2 }, Kind::Var(2)),
];
const PAIRS: [(PairStat, Kind); 3] = [(PairStat::Cov { ddof: 0 }, Kind::Cov(0)), (PairStat::Cov { ddof: 1 }, Kind::Cov(1)), (PairStat::Corr, Kind::Corr)];

fn bounds(n: usize, r: &mut Rng) -> Bounds {
    match r.below(6) {
        0 => Bounds::expanding(n, 1, &mut never()).unwrap(),
        // any bounds at all
        1 => {
            let mut b = Bounds::default();
            for _ in 0..n {
                b.start.push(r.below(n + 3));
                b.end.push(r.below(n + 1));
            }
            b
        }
        // monotone with jumps
        2 => {
            let (mut s, mut e, mut b) = (0, 0, Bounds::default());
            for _ in 0..n {
                s = (s + r.below(4)).min(n);
                e = (e + r.below(4)).min(n);
                b.start.push(s);
                b.end.push(e);
            }
            b
        }
        _ => {
            let c = [Closed::Right, Closed::Left, Closed::Both, Closed::Neither][r.below(4)];
            Bounds::fixed(n, r.below(20), r.below(2) == 0, c, 1 + r.below(3), &mut never()).unwrap()
        }
    }
}

#[test]
fn one_column() {
    let mut r = Rng(1);
    let mut worst = [(0.0f64, 0usize); STATS.len()];
    let mut windows = 0;
    for round in 0..60 * KINDS * more() {
        let n = r.below(70);
        let x = series(round % KINDS, n, &mut r);
        let b = bounds(n, &mut r);
        let mp = r.below(5);
        for (k, (stat, kind)) in STATS.into_iter().enumerate() {
            let out = rolling(&x, &b.start, &b.end, stat, &Options::new(mp), &mut never()).unwrap();
            let t = chk::rolling(kind, &x, &[], &b.start, &b.end, mp, &out).unwrap_or_else(|e| panic!("{stat:?} series {} {e:?} {x:?} {b:?}", round % KINDS));
            worst[k] = (worst[k].0.max(t.0), worst[k].1 + t.1);
            windows += out.len();
        }
    }
    assert!(worst[0].1 == 0, "a sum isn't the nearest f64");
    println!("{windows} windows of one column");
    for (s, w) in STATS.iter().zip(worst) {
        println!("{:?}: largest error over its bound {:.4}, not the nearest f64: {}", s.0, w.0, w.1);
    }
}

#[test]
fn two_columns() {
    let mut r = Rng(2);
    let mut seen = [(0usize, 0.0f64, 0usize); 3];
    for round in 0..40 * KINDS * more() {
        let n = r.below(60);
        let x = series(round % KINDS, n, &mut r);
        let other = r.below(KINDS);
        let y = match r.below(4) {
            0 => x.clone(),
            1 => x.iter().map(|v| -v).collect(),
            _ => series(other, n, &mut r),
        };
        let b = bounds(n, &mut r);
        let mp = r.below(4);
        for (k, (stat, kind)) in PAIRS.into_iter().enumerate() {
            let out = rolling_pair(&x, &y, &b.start, &b.end, stat, &Options::new(mp), &mut never()).unwrap();
            let t = chk::rolling(kind, &x, &y, &b.start, &b.end, mp, &out).unwrap_or_else(|e| panic!("{stat:?} {e:?} {x:?} {y:?} {b:?}"));
            assert!(stat != PairStat::Corr || out.iter().all(|c| c.is_nan() || c.abs() <= 1.0));
            seen[k] = (seen[k].0 + out.len(), seen[k].1.max(t.0), seen[k].2 + t.1);
        }
    }
    println!("cov 0, cov 1, corr (windows, largest error over its bound, not the nearest f64): {seen:?}");
}

#[test]
fn weights() {
    let mut r = Rng(3);
    let (mut windows, mut zero) = (0, 0);
    let kinds = [
        (WeightedStat::Sum, Kind::WSum),
        (WeightedStat::Mean, Kind::WMean),
        (WeightedStat::Var { ddof: 0 }, Kind::WVar(0)),
        (WeightedStat::Var { ddof: 1 }, Kind::WVar(1)),
        (WeightedStat::Std { ddof: 1 }, Kind::WStd(1)),
    ];
    for round in 0..40 * KINDS * more() {
        let n = r.below(40);
        let x = series(round % KINDS, n, &mut r);
        let mut w: Vec<f64> = (0..r.below(12))
            .map(|_| match r.below(5) {
                0 => 0.0,
                1 if round % 7 == 0 => 1e200,
                2 if round % 7 == 1 => 1e-300,
                _ if round % 3 == 0 => [0.1, 0.3, 1.1, 0.25, 0.7][r.below(5)],
                _ => r.unit(),
            })
            .collect();
        // both signs, and sums that cancel to 0 or nearly
        let signed = r.below(2) == 0;
        if signed {
            let spread = [0.0, 30.0, 600.0][r.below(3)];
            for v in &mut w {
                *v = v.min(1.0) * 10f64.powf(spread * (r.unit() - 0.5)) * if r.below(2) == 0 { 1.0 } else { -1.0 };
            }
            for _ in 0..r.below(6) * w.len().min(1) {
                let v = w[r.below(w.len())];
                w.insert(r.below(w.len() + 1), -v);
            }
        }
        let before = r.below(15);
        let mp = r.below(4);
        for (stat, kind) in kinds.into_iter().take(if signed { 2 } else { 5 }) {
            let out = weighted(&x, &w, before, 1, stat, &Options::new(mp), &mut never()).unwrap();
            assert_eq!(out.len(), n);
            windows += n;
            chk::weighted(kind, &x, &w, before, mp, &out).unwrap_or_else(|e| panic!("{stat:?} {e:?}: {x:?} {w:?} before {before}"));
            if signed && kind == Kind::WMean {
                // (NaN although enough values have a weight: it is their sum that is 0)
                zero += (0..n).filter(|i| out[*i].is_nan()).filter(|i| {
                    let on: Vec<f64> = (0..w.len()).filter(|k| (i + k).checked_sub(before).is_some_and(|j| j < n && x[j].is_finite())).map(|k| w[k]).collect();
                    on.len() >= mp && on.iter().any(|w| *w != 0.0)
                }).count();
            }
        }
    }
    println!("{windows} weighted windows; {zero} means with weights that cancel to exactly 0");
    assert!(zero > 100);
}

/// Huge terms that cancel, exactly or nearly: covariances and sums whose error bound is beyond f64
#[test]
fn huge_and_cancelling() {
    let mut r = Rng(6);
    let mut seen = [0usize; 4]; // -inf, +inf, 0, other
    let o = Options::new(1);
    for _ in 0..6000 * more() {
        let size = |r: &mut Rng, lo: f64, hi: f64| 2f64.powf(lo + (hi - lo) * r.unit());
        let (a, b) = (size(&mut r, 440.0, 1023.9), size(&mut r, 440.0, 1023.9));
        let small = [30.0, 200.0, 900.0][r.below(3)];
        // (x, y) with covariance 0 or nearly, then small values in between
        let (mut x, mut y) = (vec![], vec![]);
        for _ in 0..1 + r.below(3) {
            for (s, t) in [(-1.0, 1.0), (1.0, 1.0), (1.0, -1.0), (-1.0, -1.0)] {
                let at = r.below(x.len() + 1);
                let one = |r: &mut Rng, v: f64| if r.below(8) == 0 { f64::from_bits(v.to_bits() - 1) } else { v };
                x.insert(at, s * one(&mut r, a));
                y.insert(at, t * one(&mut r, b));
            }
        }
        for _ in 0..r.below(4) {
            let at = r.below(x.len() + 1);
            x.insert(at, (r.unit() - 0.5) * a * 2f64.powf(-small * r.unit()));
            y.insert(at, (r.unit() - 0.5) * b * 2f64.powf(-small * r.unit()));
        }
        let n = x.len();
        let mut count = |v: f64| seen[if v == f64::NEG_INFINITY { 0 } else if v == f64::INFINITY { 1 } else if v == 0.0 { 2 } else { 3 }] += 1;
        let b = Bounds::fixed(n, 1 + r.below(n + 4), false, Closed::Right, 1, &mut never()).unwrap();
        // windows in any order: the exact sums move both ways and start again
        let mut any = Bounds::default();
        for _ in 0..n {
            let (s, e) = (r.below(n + 1), r.below(n + 1));
            any.start.push(s.min(e));
            any.end.push(s.max(e));
        }
        let mut near = x.clone();
        for v in &mut near {
            *v = if r.below(3) == 0 { v.signum() * f64::MAX } else { v.signum() * 2f64.powi(968 + r.below(4) as i32) };
        }
        let out = rolling_pair(&x, &y, &any.start, &any.end, PairStat::Cov { ddof: 1 }, &o, &mut never()).unwrap();
        chk::rolling(Kind::Cov(1), &x, &y, &any.start, &any.end, 1, &out).unwrap_or_else(|e| panic!("{e:?} {x:?} {y:?}"));
        for b in [&any, &b] {
            let out = rolling(&near, &b.start, &b.end, Stat::Sum, &o, &mut never()).unwrap();
            let t = chk::rolling(Kind::Sum, &near, &[], &b.start, &b.end, 1, &out).unwrap_or_else(|e| panic!("{e:?} {near:?}"));
            assert!(t.1 == 0, "{near:?}");
        }
        for (stat, k) in PAIRS {
            let out = rolling_pair(&x, &y, &b.start, &b.end, stat, &o, &mut never()).unwrap();
            chk::rolling(k, &x, &y, &b.start, &b.end, 1, &out).unwrap_or_else(|e| panic!("{stat:?} {e:?} {x:?} {y:?}"));
            if stat == (PairStat::Cov { ddof: 1 }) {
                count(out[n - 1]);
            }
        }
        for (stat, k) in STATS {
            let out = rolling(&x, &b.start, &b.end, stat, &o, &mut never()).unwrap();
            chk::rolling(k, &x, &[], &b.start, &b.end, 1, &out).unwrap_or_else(|e| panic!("{stat:?} {e:?} {x:?}"));
        }
        // weights >= 0, and terms that cancel through the signs of x
        let w: Vec<f64> = y.iter().map(|v| v.abs()).collect();
        for (stat, k) in [(WeightedStat::Sum, Kind::WSum), (WeightedStat::Mean, Kind::WMean)] {
            let out = weighted(&x, &w, n - 1, 1, stat, &o, &mut never()).unwrap();
            for i in 0..n {
                chk::window(k, &x[..=i], &w[n - 1 - i..], out[i]).unwrap_or_else(|e| panic!("{stat:?} {} {e:?} {x:?} {w:?}", out[i]));
            }
            if k == Kind::WSum {
                count(out[n - 1]);
            }
        }
    }
    println!("covariances and weighted sums of huge cancelling terms, -inf, +inf, 0, other: {seen:?}");
    assert!(seen.iter().all(|k| *k > 100));
}

/// From 2^17 rows on the powers of n are computed in another way
#[test]
fn windows_beyond_2_17() {
    let mut r = Rng(5);
    let n = (1 << 17) + 40;
    let x: Vec<f64> = (0..n).map(|_| 100.0 + r.unit()).collect();
    let y: Vec<f64> = x.iter().map(|v| v * 0.5 + r.unit()).collect();
    let b = Bounds { start: vec![0, 0, 20], end: vec![(1 << 17) - 1, 1 << 17, n] };
    for (stat, k) in STATS {
        let out = rolling(&x, &b.start, &b.end, stat, &Options::new(1), &mut never()).unwrap();
        chk::rolling(k, &x, &[], &b.start, &b.end, 1, &out).unwrap();
    }
    for (stat, k) in PAIRS {
        let out = rolling_pair(&x, &y, &b.start, &b.end, stat, &Options::new(1), &mut never()).unwrap();
        chk::rolling(k, &x, &y, &b.start, &b.end, 1, &out).unwrap();
    }
}

/// Long windows: the bounds grow with n, and so do the errors allowed
#[test]
fn long_windows() {
    let mut r = Rng(4);
    for kind in [0, 2, 4, 6] {
        let n = 3000;
        let x: Vec<f64> = series(kind, n, &mut r).iter().map(|v| if v.is_finite() { *v } else { 0.5 }).collect();
        let y: Vec<f64> = x.iter().map(|v| v * 0.5 + r.unit()).collect();
        let b = Bounds::fixed(n, 1000, false, Closed::Right, 97, &mut never()).unwrap();
        for (stat, k) in STATS {
            let out = rolling(&x, &b.start, &b.end, stat, &Options::new(1), &mut never()).unwrap();
            chk::rolling(k, &x, &[], &b.start, &b.end, 1, &out).unwrap();
        }
        for (stat, k) in PAIRS {
            let out = rolling_pair(&x, &y, &b.start, &b.end, stat, &Options::new(1), &mut never()).unwrap();
            chk::rolling(k, &x, &y, &b.start, &b.end, 1, &out).unwrap();
        }
    }
}

/// On both sides of the fast path's range, 2^-180 to 2^180, and beyond it, where fourth powers leave the doubles
#[test]
fn shapes_of_large_and_small_values() {
    let mut r = Rng(48);
    let o = Options::new(1);
    for k in [170, 185, 200, 220, 260, 290, 350] {
        for size in [2f64.powi(k), 2f64.powi(-k)] {
            let x: Vec<f64> = (0..40).map(|_| (r.unit() - 0.3) * size).collect();
            let b = Bounds::fixed(40, 9, false, Closed::Right, 1, &mut never()).unwrap();
            for (stat, kind) in STATS.into_iter().filter(|s| matches!(s.0, Stat::Skew { .. } | Stat::Kurt { .. })) {
                let out = rolling(&x, &b.start, &b.end, stat, &o, &mut never()).unwrap();
                chk::rolling(kind, &x, &[], &b.start, &b.end, 1, &out).unwrap_or_else(|e| panic!("{stat:?} {size:e} {e:?}"));
            }
        }
    }
}
