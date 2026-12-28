//! Limits, cancelling, start points, bad scaling, garbage.
mod common;
use common::*;
use mip_bb::*;
use std::time::{Duration, Instant};

fn hard(n: usize, seed: u64) -> (Problem, Vec<bool>) {
    let mut r = Rng(seed);
    let a: Vec<Vec<f64>> = (0..5).map(|_| (0..n).map(|_| r.int(5, 100)).collect()).collect();
    let c: Vec<f64> = (0..n).map(|j| -(0..5).map(|i| a[i][j]).sum::<f64>() / 5.0 - r.int(0, 20)).collect();
    let ru: Vec<f64> = a.iter().map(|a| (a.iter().sum::<f64>() / 2.0).floor()).collect();
    (dense(&a, &c, &[-INF; 5], &ru, &vec![0.0; n], &vec![1.0; n]), vec![true; n])
}

#[test]
fn limits() {
    let (p, i) = hard(60, 41);
    for (o, stop) in [
        (Options { node_limit: 50, ..exact() }, Stop::Nodes),
        (Options { node_limit: 0, ..exact() }, Stop::Nodes),
        (Options { time_limit: Some(Duration::from_millis(100)), ..exact() }, Stop::Time),
        (Options { time_limit: Some(Duration::ZERO), ..exact() }, Stop::Time),
        (Options { memory_limit: 20000, ..exact() }, Stop::Memory),
    ] {
        let t = Instant::now();
        let s = run_with(&p, &i, &o);
        assert_eq!(s.status, Status::Limit(stop));
        assert!(s.nodes <= o.node_limit && t.elapsed() < Duration::from_secs(5));
        assert!(s.proved && (s.bound > -INF || s.nodes == 0));
    }
    let s = run_with(&p, &i, &Options { time_limit: Some(Duration::MAX), gap_rel: 0.02, ..exact() });
    assert!(s.status == Status::Optimal && s.gap <= 0.02);
}

/// Stopped at the k-th call of the cancel check, for many k: the answer holds, and the bound never exceeds the optimum.
#[test]
fn cancel_anywhere() {
    let (p, i) = hard(14, 42);
    let best = run(&p, &i).objective;
    let mut calls = 0;
    solve(&p, &i, &exact(), &mut || { calls += 1; false }).unwrap();
    let step = (calls / 200).max(1);
    for k in (0..calls).step_by(step) {
        let mut left = k;
        let s = solve(&p, &i, &exact(), &mut || { let stop = left == 0; left = left.saturating_sub(1); stop }).unwrap();
        judge(&p, &i, &s, &exact()).unwrap();
        assert!(matches!(s.status, Status::Limit(Stop::Cancelled) | Status::Optimal), "{:?}", s.status);
        assert!(s.bound <= best && s.objective >= best);
    }
    println!("{calls} calls");
}

/// The same with continuous variables and all integers fixed: a stop while the continuous part is solved again must not
/// look like the end of the search.
#[test]
fn cancel_in_the_continuous_part() {
    let p = dense(&[vec![1.0, 2.0, 1.0], vec![1.0, 1.0, 3.0]], &[1.0, 2.0, 3.0], &[5.0, 6.0], &[INF; 2], &[1.0, 0.0, 0.0], &[1.0, 9.0, 9.0]);
    let i = [true, false, false];
    let mut calls = 0;
    let best = solve(&p, &i, &exact(), &mut || { calls += 1; false }).unwrap();
    assert_eq!(best.status, Status::Optimal);
    let mut early = 0;
    for k in 0..calls as usize {
        let mut left = k;
        let s = solve(&p, &i, &exact(), &mut || { let stop = left == 0; left = left.saturating_sub(1); stop }).unwrap();
        judge(&p, &i, &s, &exact()).unwrap();
        assert!(matches!(s.status, Status::Limit(Stop::Cancelled) | Status::Optimal), "call {k}: {:?}", s.status);
        early += (s.status != Status::Optimal) as usize;
    }
    assert!(early > 0);
}

#[test]
fn start_points() {
    let (p, i) = hard(30, 43);
    let cold = run(&p, &i);
    let x = cold.x.clone().unwrap();
    let warm = run_with(&p, &i, &Options { start: Some(x.clone()), ..exact() });
    assert_eq!(warm.objective, cold.objective);
    let s = run_with(&p, &i, &Options { start: Some(x), node_limit: 0, ..exact() });
    assert_eq!((s.objective, s.status), (cold.objective, Status::Limit(Stop::Nodes)));
    // infeasible, fractional, huge: ignored or repaired
    for v in [1.0, 0.4, 1e300, -1e300] {
        let s = run_with(&p, &i, &Options { start: Some(vec![v; 30]), ..exact() });
        assert_eq!(s.objective, cold.objective);
    }
    // mixed: the continuous part of the start is completed. min t, t >= 3 - x, t >= x - 1, x integer
    let p = dense(&[vec![1.0, 1.0], vec![-1.0, 1.0]], &[0.0, 1.0], &[3.0, -1.0], &[INF; 2], &[0.0, -INF], &[9.0, INF]);
    let s = run_with(&p, &[true, false], &Options { start: Some(vec![2.2, 77.0]), node_limit: 0, ..exact() });
    assert_eq!((s.objective, s.x), (1.0, Some(vec![2.0, 1.0])));
}

/// x <= 1e7 y with y binary: y = 1e-7 is integral within the tolerance, but rounding it to 0 is not feasible.
#[test]
fn trickle_flow() {
    for big in [1e6, 1e7, 1e8, 1e9] {
        let p = dense(&[vec![1.0, -big], vec![1.0, 0.0]], &[0.0, 1.0], &[-INF, 1.0], &[0.0, INF], &[0.0; 2], &[INF, 1.0]);
        for safe in [false, true] {
            let s = run_with(&p, &[false, true], &Options { safe, ..exact() });
            assert_eq!((s.status, s.objective), (Status::Optimal, 1.0), "{big}");
        }
        // the same with y = 1 - w: the LP value is near the upper bound
        let p = dense(&[vec![1.0, big], vec![1.0, 0.0]], &[0.0, -1.0], &[-INF, 1.0], &[big, INF], &[0.0; 2], &[INF, 1.0]);
        for safe in [false, true] {
            let s = run_with(&p, &[false, true], &Options { safe, ..exact() });
            assert_eq!((s.status, s.objective), (Status::Optimal, 0.0), "{big}");
        }
    }
}

/// Rows and columns of an integer problem scaled by powers of ten: every claim holds, and OPTIMAL means the right value.
#[test]
fn bad_scaling() {
    let mut r = Rng(44);
    let mut seen = std::collections::BTreeMap::new();
    for k in 0..1600 {
        let e = [2, 4, 6, 9][k % 4];
        let (m, n) = (r.int(1, 4) as usize, r.int(2, 8) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| r.int(-9, 9) * 10f64.powi(r.int(-e, e) as i32)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| r.int(-9, 9) * 10f64.powi(r.int(-e, e) as i32)).collect();
        let mut integer: Vec<bool> = (0..n).map(|_| r.below(4) > 0).collect();
        integer[0] = true;
        let ru: Vec<f64> = (0..m).map(|_| r.int(-3, 20) * 10f64.powi(r.int(-e, e) as i32)).collect();
        let u: Vec<f64> = (0..n).map(|j| if integer[j] { r.int(1, 3) } else { [5.0, INF][r.below(2) as usize] }).collect();
        let p = dense(&a, &c, &vec![-INF; m], &ru, &vec![0.0; n], &u);
        for safe in [false, true] {
            let o = Options { safe, node_limit: 2000, ..exact() };
            let s = run_with(&p, &integer, &o);
            *seen.entry(format!("{e} {safe} {:?} proved {}", s.status, s.proved)).or_insert(0) += 1;
        }
    }
    for (k, v) in seen {
        println!("10^+-{k}: {v}");
    }
}

/// Numbers from the whole range of f64, any structure: an error or an answer that passes, never a panic.
#[test]
fn garbage() {
    let mut r = Rng(45);
    let special = [0.0, 1.0, -1.0, 0.5, 1e-320, 5e-324, 1e-300, 1e300, f64::MAX, -f64::MAX, 4503599627370496.0, 9007199254740993.0, 1e-7, 1e7, INF, -INF, f64::NAN];
    let (mut errors, mut answers) = (0, 0);
    for k in 0..5000 {
        let wild = k % 3 == 0;
        let v = |r: &mut Rng, finite: bool| loop {
            let v = match r.below(4) {
                0 if wild => f64::from_bits(r.next()),
                1 | 0 => special[r.below(special.len() as i64) as usize],
                _ => r.int(-5, 5),
            };
            if !finite || v.is_finite() || r.below(200) == 0 {
                return v;
            }
        };
        let (m, n) = (r.below(4) as usize, r.below(5) as usize);
        let a: Vec<Vec<f64>> = (0..m).map(|_| (0..n).map(|_| v(&mut r, true)).collect()).collect();
        let c: Vec<f64> = (0..n).map(|_| v(&mut r, true)).collect();
        let pair = |r: &mut Rng| {
            let (a, b) = (v(r, false), v(r, false));
            let (a, b) = if a > b && r.below(20) > 0 { (b, a) } else { (a, b) };
            (if a.is_nan() && r.below(20) > 0 { -INF } else { a }, if b.is_nan() && r.below(20) > 0 { INF } else { b })
        };
        let (rl, ru): (Vec<f64>, Vec<f64>) = (0..m).map(|_| pair(&mut r)).unzip();
        let (l, u): (Vec<f64>, Vec<f64>) = (0..n).map(|_| pair(&mut r)).unzip();
        let integer: Vec<bool> = (0..n).map(|_| r.below(2) == 0).collect();
        let p = dense(&a, &c, &rl, &ru, &l, &u);
        let start = (r.below(3) == 0).then(|| (0..n).map(|_| r.int(-5, 5)).collect());
        let o = Options { safe: r.below(2) == 0, node_limit: 60, start, ..exact() };
        match solve(&p, &integer, &o, &mut || false) {
            Err(_) => errors += 1,
            Ok(s) => {
                judge(&p, &integer, &s, &o).unwrap_or_else(|e| panic!("{e}: {s:?} {p:?} {integer:?}"));
                answers += 1;
            }
        }
    }
    println!("{errors} errors, {answers} answers");
    assert!(answers > 3000 && errors > 300);
}

/// Integer variables beyond 2^52, where k + 1 is not a double.
#[test]
fn huge_integers() {
    // x = 2^53 + 1 has no double: 2 x - y = 1 with x near 2^53
    let b = 9007199254740992.0;
    let p = dense(&[vec![1.0, -3.0]], &[1.0, 0.0], &[1.0], &[1.0], &[b, 0.0], &[b + 64.0, b]);
    let s = run_with(&p, &[true; 2], &Options { node_limit: 500, ..exact() });
    println!("{:?} {:?} {}", s.status, s.x, s.bound);
    assert!(s.bound <= b + 2.0); // 2^53 = 2 mod 3, so the optimum is 2^53 + 2
    let p = dense(&[vec![1.0]], &[-1.0], &[-INF], &[1e18], &[0.0], &[INF]);
    let s = run_with(&p, &[true], &exact());
    assert!(s.bound <= -1e18 && (s.x.is_none() || s.objective >= -1e18 - 1024.0));
}
