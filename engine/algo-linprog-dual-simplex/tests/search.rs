//! A random search for faults, not part of the usual tests. With assertions and a cancel check at every step of a
//! factorisation:
//! SECS=60 RUSTFLAGS="-C debug-assertions -C overflow-checks" CARGO_TARGET_DIR=... \
//!     cargo test --release --features lp_poll --test search -- --ignored --nocapture
mod common;
use common::*;
use lp_dual::*;
use std::time::{Duration, Instant};

/// One of four kinds of numbers: -3 to 3, decimals up to 9, 1 and 2, d 10^k with |k| <= 4; one problem in three has two
/// equal or nearly equal rows.
fn some(g: &mut Rng, large: bool) -> Problem {
    let (m, n) = if large { (g.int(10, 60), g.int(10, 80)) } else { (g.int(1, 6), g.int(1, 8)) };
    let (m, n) = (m as usize, n as usize);
    let kind = g.below(4);
    let sparse = 2 + g.below(if large { 8 } else { 3 });
    let num = |g: &mut Rng| match kind {
        0 => g.int(-3, 3),
        1 => g.int(-90, 90) / 10.0,
        2 => g.int(1, 2),
        _ => g.int(-9, 9) * 10f64.powi(g.int(-4, 4) as i32),
    };
    let mut a: Vec<Vec<f64>> =
        (0..m).map(|_| (0..n).map(|_| if g.below(sparse) == 0 { num(g) } else { 0.0 }).collect()).collect();
    if m > 1 && g.below(3) == 0 {
        let (i, k) = (g.below(m as i64) as usize, g.below(m as i64) as usize);
        let near = g.below(2) as f64;
        a[k] = a[i].iter().map(|v| v * (1.0 + near * g.int(-9, 9) * 1e-9)).collect();
    }
    let side = |g: &mut Rng, k: usize| -> (Vec<f64>, Vec<f64>) {
        (0..k)
            .map(|_| {
                let (x, y) = (num(g), num(g));
                [(x.min(y), x.max(y)), (x, INF), (-INF, x), (-INF, INF), (x, x), (0.0, INF)][g.below(6) as usize]
            })
            .unzip()
    };
    let ((rl, ru), (l, u)) = (side(g, m), side(g, n));
    let c: Vec<f64> = (0..n).map(|_| num(g)).collect();
    dense(&a, &c, &rl, &ru, &l, &u)
}

fn basis(g: &mut Rng, p: &Problem) -> Basis {
    let mut cols = vec![VarStatus::Basic; p.m];
    for _ in 0..p.n {
        let at = g.below(cols.len() as i64 + 1) as usize;
        cols.insert(at, [VarStatus::AtLower, VarStatus::AtUpper, VarStatus::Free][g.below(3) as usize]);
    }
    let rows = cols.split_off(p.n);
    Basis { cols, rows }
}

fn search(seed: u64, time: Duration, most: usize) {
    let mut g = Rng(seed);
    let begin = Instant::now();
    let (mut count, mut singular, mut done) = ([0usize; 8], 0, 0);
    while begin.elapsed() < time && done < most {
        done += 1;
        let large = g.below(3) == 0;
        let p = some(&mut g, large);
        let mut o = Options { scale: g.below(2) == 0, perturb: g.below(2) == 0, seed: g.next(), ..Options::default() };
        let start = basis(&mut g, &p);
        let from = if g.below(2) == 0 { Some(&start) } else { None };
        let mut calls = 0;
        let s = solve(&p, &o, from, &mut || {
            calls += 1;
            calls > 5_000_000
        })
        .unwrap();
        assert_ne!(s.status, Status::Cancelled, "endless: {p:?}");
        count[s.status as usize] += 1;
        singular += judge(&p, &s, &o).unwrap_or_else(|e| panic!("{e}: {s:?} for {p:?}")).contains("singular") as usize;
        // a stop at any call is obeyed at once
        let (at, mut k) = (g.below(calls) + 1, 0);
        let stopped = solve(&p, &o, from, &mut || {
            k += 1;
            k >= at
        })
        .unwrap();
        check_with(&p, &stopped, &o);
        // (in the last clean-up there is an optimal answer already)
        assert!(k == at && matches!(stopped.status, Status::Cancelled | Status::Optimal), "{p:?}");
        // an answer without a start is not lost by starting from any basis
        o.scale = !o.scale;
        let cold = solve(&p, &o, None, &mut || false).unwrap();
        check_with(&p, &cold, &o);
        for b in [&cold.basis, &s.basis, &stopped.basis] {
            let warm = solve(&p, &o, Some(b), &mut || false).unwrap();
            check_with(&p, &warm, &o);
            assert!(warm.status != Status::Numerical || cold.status == Status::Numerical, "{p:?}");
        }
    }
    println!("{done} problems, statuses in the order of `Status` {count:?}, singular bases {singular}");
}

fn side_by_side(seed: u64, time: Duration, most: usize) {
    let runs: Vec<_> = (0..4).map(|t| std::thread::spawn(move || search(seed + t, time, most))).collect();
    runs.into_iter().for_each(|r| r.join().unwrap());
}

#[test]
fn a_short_search() {
    side_by_side(500, Duration::from_secs(60), 500);
}

#[test]
#[ignore = "runs for SECS seconds"]
fn a_long_search() {
    let secs = std::env::var("SECS").ok().and_then(|s| s.parse().ok()).unwrap_or(60);
    side_by_side(9000 + secs, Duration::from_secs(secs), usize::MAX);
}
