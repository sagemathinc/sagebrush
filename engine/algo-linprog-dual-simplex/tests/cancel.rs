//! The time between two calls of the cancel check, on problems whose single steps are long.
mod common;
use common::*;
use lp_dual::*;
use std::time::{Duration, Instant};

/// Solves with a cancel check that says stop after `due`. Returns the answer, the longest time without a call and the
/// time from `due` to the return.
fn timed(p: &Problem, start: Option<&Basis>, due: Duration) -> (Solution, Duration, Duration) {
    let begin = Instant::now();
    let (mut last, mut longest) = (begin, Duration::ZERO);
    let s = solve(p, &Options::default(), start, &mut || {
        let now = Instant::now();
        longest = longest.max(now - last);
        last = now;
        now - begin > due
    })
    .unwrap();
    (s, longest.max(last.elapsed()), begin.elapsed().saturating_sub(due))
}

/// One row over k columns with 0 <= x <= 1.
fn one_row(a: Vec<f64>, c: Vec<f64>, least: f64) -> Problem {
    let k = c.len();
    Problem {
        m: 1,
        n: k,
        colptr: (0..=k).collect(),
        rowind: vec![0; k],
        values: a,
        c,
        rl: vec![least],
        ru: vec![INF],
        l: vec![0.0; k],
        u: vec![1.0; k],
    }
}

#[test]
fn a_factorisation_can_be_cancelled() {
    // m random columns of 9 entries as the starting basis: the factors fill in, which takes 14 s for m = 6000
    let mut g = Rng(4);
    let m = 6000;
    let mut p = Problem { m, n: m, colptr: vec![0], ..Problem::default() };
    for j in 0..m {
        let mut rows = vec![j];
        while rows.len() < 9 {
            let i = g.below(m as i64) as usize;
            if !rows.contains(&i) {
                rows.push(i);
            }
        }
        for i in rows {
            p.rowind.push(i);
            p.values.push(1.0 + g.int(0, 4000) / 1000.0);
        }
        p.colptr.push(p.rowind.len());
    }
    p.c = vec![1.0; m];
    (p.rl, p.ru) = (vec![1.0; m], vec![1.0; m]);
    (p.l, p.u) = (vec![0.0; m], vec![INF; m]);
    let start = Basis { cols: vec![VarStatus::Basic; m], rows: vec![VarStatus::AtLower; m] };
    // two equal columns: the starting basis is singular, and the answer has the last basis that was
    // factored instead, here the logical one
    let (first, second) = (p.colptr[1], p.colptr[2]);
    p.rowind.copy_within(..first, first);
    p.values.copy_within(..first, first);
    assert!(second == 2 * first);
    let (s, gap, late) = timed(&p, Some(&start), Duration::from_millis(700));
    println!("longest time without a call {gap:?}, late {late:?}");
    assert_eq!((s.status, s.iterations), (Status::Cancelled, 0));
    check(&p, &s);
    assert!(s.basis.rows.iter().all(|b| *b == VarStatus::Basic));
    // some hundredths of a second on a quiet machine; the limit is for a busy one, and still far below the 14 s
    assert!(gap < Duration::from_secs(5) && late < Duration::from_secs(5), "{gap:?} {late:?}");
}

#[test]
fn a_ratio_test_with_many_groups() {
    // one iteration each; the groups were once found one by one, in 51 s and 119 s for twice as many columns
    let mut g = Rng(8);
    let k = 200_000;
    let mut unit = || g.int(0, 1 << 40) / (1u64 << 40) as f64;
    let knapsack = one_row((0..k).map(|_| 1.0 + unit()).collect(), (0..k).map(|_| unit()).collect(), 0.4 * k as f64);
    let costs = (0..k).map(|j| 10f64.powf(-6.0 + 12.0 * j as f64 / k as f64)).collect();
    let geometric = one_row(vec![1.0; k], costs, 0.9 * k as f64);
    // equal costs: the perturbation has to tell the columns apart
    let equal = one_row(vec![1.0; k / 4], vec![1.0; k / 4], 0.4 * (k / 4) as f64);
    for p in [knapsack, geometric, equal] {
        let (s, gap, _) = timed(&p, None, Duration::from_secs(60));
        println!("longest time without a call {gap:?}, iterations {}", s.iterations);
        assert_eq!(s.status, Status::Optimal);
        assert!(s.iterations < 2000);
        check(&p, &s);
        assert!(gap < Duration::from_secs(5), "{gap:?}");
        // the optimum of a one-row problem: the columns in the order of c / a, the last one in part
        let mut order: Vec<usize> = (0..p.n).collect();
        order.sort_by(|&i, &j| (p.c[i] / p.values[i]).total_cmp(&(p.c[j] / p.values[j])));
        let (mut left, mut best) = (p.rl[0], 0.0);
        for j in order {
            let x = (left / p.values[j]).min(1.0);
            best += p.c[j] * x;
            left -= p.values[j] * x;
            if left <= 0.0 {
                break;
            }
        }
        assert!((s.objective - best).abs() <= 1e-9 * best, "{} {best}", s.objective);
    }
}

#[test]
fn retries_with_many_columns() {
    // a line fit over raw Unix times in ms, for which no answer is found, next to many boxed columns under one budget
    // row. A retry once scanned all costs for every column: 6.8 s without a call
    let mut g = Rng(3);
    let n = 100_000;
    let mut a: Vec<Vec<(usize, f64)>> = vec![Vec::new(); 3];
    let mut p = Problem { m: 13, n: n + 3, colptr: vec![0], c: vec![0.0, 0.0, 1.0], ..Problem::default() };
    for i in 0..6 {
        let (t, y) = (1.7e12 + 60_000.0 * i as f64 + g.int(0, 30_000), 0.5 * i as f64 + g.int(-20, 20) / 10.0);
        for (row, e) in [(2 * i, -1.0), (2 * i + 1, 1.0)] {
            a[0].push((row, 1.0));
            a[1].push((row, t));
            a[2].push((row, e));
        }
        p.rl.extend([-INF, y]);
        p.ru.extend([y, INF]);
    }
    (p.l, p.u) = (vec![-INF, -INF, 0.0], vec![INF; 3]);
    for _ in 0..n {
        a.push(vec![(12, g.int(1, 9))]);
        p.c.push(-g.int(1, 99));
        p.l.push(0.0);
        p.u.push(1.0);
    }
    p.rl.push(-INF);
    p.ru.push(n as f64);
    for (i, v) in a.into_iter().flatten() {
        p.rowind.push(i);
        p.values.push(v);
    }
    p.colptr.extend((1..=3).map(|j| 12 * j));
    p.colptr.extend((1..=n).map(|j| 36 + j));
    let (s, gap, _) = timed(&p, None, Duration::from_secs(60));
    println!("{:?}, longest time without a call {gap:?}", s.status);
    // only a problem that no strategy solves needs every retry
    assert_eq!(s.status, Status::Numerical);
    check(&p, &s);
    assert!(gap < Duration::from_secs(5), "{gap:?}");
}

#[test]
fn a_long_chain() {
    // min sum x, x_i + x_(i+1) >= 1, x_m >= 1, x >= 0: m / 2. With equal rows taken in the order of their indices the
    // rows of the inverse get long, and the time grew with m^2: 16 s for twice this size, now 1 s. The order itself is held
    // fixed by the iteration counts of tests/fixed.rs
    let m = 20_000;
    let mut p = Problem { m, n: m, colptr: vec![0], ..Problem::default() };
    for j in 0..m {
        p.rowind.extend(j.saturating_sub(1)..=j);
        p.colptr.push(p.rowind.len());
    }
    p.values = vec![1.0; p.rowind.len()];
    (p.c, p.rl, p.ru, p.l, p.u) = (vec![1.0; m], vec![1.0; m], vec![INF; m], vec![0.0; m], vec![INF; m]);
    let begin = Instant::now();
    let (s, _, _) = timed(&p, None, Duration::from_secs(600));
    let time = begin.elapsed();
    println!("{time:?}, {} iterations", s.iterations);
    assert_eq!((s.status, s.objective), (Status::Optimal, m as f64 / 2.0));
    assert!(cfg!(debug_assertions) || time < Duration::from_secs(20), "{time:?}");
}
