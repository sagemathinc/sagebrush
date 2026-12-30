//! A million entries (run with --release --ignored --nocapture; see RESULTS.md).
use sagebrush_lp_ipm::*;

/// A staircase: `stages` blocks, each linked to the next, planted optimum 0-1 pattern; the factor stays sparse.
fn staircase(stages: usize) {
    let (m0, n0) = (25usize, 50usize);
    let mut g = 88172645463325252u64;
    let mut next = |k: usize| {
        g ^= g << 13;
        g ^= g >> 7;
        g ^= g << 17;
        (g % k as u64) as usize
    };
    let (m, n) = (stages * m0, stages * n0);
    let mut p = Lp { m, n, ptr: vec![0], rl: vec![0.0; m], ..Lp::default() };
    let y: Vec<f64> = (0..m).map(|_| next(7) as f64 - 3.0).collect();
    let mut value = 0.0;
    for j in 0..n {
        let s = j / n0;
        let mut rows: Vec<usize> = (0..4).map(|_| s * m0 + next(m0)).collect();
        if s + 1 < stages {
            rows.push((s + 1) * m0 + next(m0));
            rows.push((s + 1) * m0 + next(m0));
        }
        rows.sort_unstable();
        rows.dedup();
        let (x, z) = if next(2) == 0 { (1.0 + next(5) as f64, 0.0) } else { (0.0, 1.0 + next(5) as f64) };
        let mut c = z;
        for i in rows {
            let v = 1.0 + next(5) as f64;
            p.row.push(i);
            p.val.push(v);
            p.rl[i] += v * x;
            c += v * y[i];
        }
        p.ptr.push(p.row.len());
        p.c.push(c);
        value += c * x;
    }
    p.ru = p.rl.clone();
    p.l = vec![0.0; n];
    p.u = vec![f64::INFINITY; n];
    let t = std::time::Instant::now();
    // the longest time between two questions whether to stop
    let (last, gap) = (std::cell::Cell::new(t), std::cell::Cell::new(0.0f64));
    let ask = || {
        gap.set(gap.get().max(last.get().elapsed().as_secs_f64()));
        last.set(std::time::Instant::now());
        false
    };
    let s = solve(&p, &Options::default(), &ask).expect("an answer");
    println!("{m} x {n}, {} entries: {:?} in {:.1} s, {} iterations, {} entries in L, cancel asked at least every {:.2} s", p.row.len(), s.status, t.elapsed().as_secs_f64(), s.iterations, s.factor_entries, gap.get());
    assert_eq!(s.status, Status::Optimal);
    assert!((s.measures.primal - value).abs() <= 1e-7 * (1.0 + value.abs()));
}

#[test]
fn staircases() {
    for stages in [1, 10, 100, 400] {
        staircase(stages);
    }
}

#[test]
#[ignore]
fn a_million_entries() {
    staircase(4000);
}

/// A wide dense program: 150 dense columns kept apart beside 20,000 rows of a sparse part.
#[test]
#[ignore]
fn many_dense_columns() {
    let (m, k) = (20_000usize, 150usize);
    let mut p = Lp { m, n: m + k, ptr: vec![0], rl: vec![0.0; m], ..Lp::default() };
    // planted: x = 1 in the first k (dense) columns, x_i = 1 for even rows' own columns; y = 1
    for j in 0..m + k {
        let (x, z) = if j < k || j % 2 == 0 { (1.0, 0.0) } else { (0.0, 1.0) };
        let rows: Vec<usize> = if j < k { (0..m).filter(|i| (i * (j + 3) / 7 + j) % 4 == 0).collect() } else { vec![j - k] };
        let mut c = z;
        for i in rows {
            let v = 1.0 + ((i * 31 + j * 17) % 5) as f64;
            p.row.push(i);
            p.val.push(v);
            p.rl[i] += v * x;
            c += v;
        }
        p.ptr.push(p.row.len());
        p.c.push(c);
    }
    let value: f64 = p.rl.iter().sum();
    p.ru = p.rl.clone();
    p.l = vec![0.0; m + k];
    p.u = vec![f64::INFINITY; m + k];
    let t = std::time::Instant::now();
    let (last, gap) = (std::cell::Cell::new(t), std::cell::Cell::new(0.0f64));
    let ask = || {
        gap.set(gap.get().max(last.get().elapsed().as_secs_f64()));
        last.set(std::time::Instant::now());
        false
    };
    let s = solve(&p, &Options::default(), &ask).expect("an answer");
    println!("{m} x {}, {} entries, {k} dense columns: {:?} in {:.1} s, {} iterations, {} entries in L, cancel asked at least every {:.2} s", m + k, p.row.len(), s.status, t.elapsed().as_secs_f64(), s.iterations, s.factor_entries, gap.get());
    assert_eq!(s.status, Status::Optimal);
    assert!((s.measures.primal - value).abs() <= 1e-7 * (1.0 + value.abs()));
}

/// Solve and print the time and the longest time between two questions whether to cancel.
fn timed(p: &Lp, what: &str) -> Solution {
    let t = std::time::Instant::now();
    let (last, gap) = (std::cell::Cell::new(t), std::cell::Cell::new(0.0f64));
    let ask = || {
        gap.set(gap.get().max(last.get().elapsed().as_secs_f64()));
        last.set(std::time::Instant::now());
        false
    };
    let s = solve(p, &Options::default(), &ask).expect("an answer");
    println!("{what}, {} x {}, {} entries: {:?} in {:.1} s, {} iterations, {} factorisations, {} entries in L, cancel asked at least every {:.2} s, {:?}", p.m, p.n, p.row.len(), s.status, t.elapsed().as_secs_f64(), s.iterations, s.factorisations, s.factor_entries, gap.get(), s.measures);
    s
}

/// A relaxed multiple-choice knapsack: k groups of two variables, each summing to 1, and one budget row over all.
fn budget(k: usize) {
    let mut g = 88172645463325252u64;
    let mut next = |k: u64| {
        g ^= g << 13;
        g ^= g >> 7;
        g ^= g << 17;
        g % k
    };
    let n = 2 * k;
    let mut p = Lp { m: k + 1, n, ptr: vec![0], rl: vec![1.0; k], ru: vec![1.0; k], l: vec![0.0; n], u: vec![f64::INFINITY; n], ..Lp::default() };
    for j in 0..n {
        p.row.extend([j / 2, k]);
        p.val.extend([1.0, 1.0 + next(20) as f64]);
        p.ptr.push(p.row.len());
        p.c.push(-1.0 - next(30) as f64);
    }
    p.rl.push(f64::NEG_INFINITY);
    p.ru.push(8.0 * k as f64);
    let s = timed(&p, "budget row");
    assert_eq!(s.status, Status::Optimal);
    assert!(s.factor_entries < 4 * k, "no fill");
}

#[test]
fn a_long_budget_row() {
    budget(20_000);
}

#[test]
#[ignore]
fn a_long_budget_row_with_a_million_entries() {
    budget(250_000);
}

/// 5 entries per column in a cyclic band, planted optimum. (Another program of this kind ended as `Numerical`: RESULTS.md.)
fn band(m: usize) -> Solution {
    let mut g = 0x9e3779b97f4a7c15u64;
    let mut next = |k: u64| {
        g ^= g << 13;
        g ^= g >> 7;
        g ^= g << 17;
        g % k
    };
    let n = 2 * m;
    let mut p = Lp { m, n, ptr: vec![0], rl: vec![0.0; m], l: vec![0.0; n], u: vec![f64::INFINITY; n], ..Lp::default() };
    let y: Vec<f64> = (0..m).map(|_| next(7) as f64 - 3.0).collect();
    let mut value = 0.0;
    for j in 0..n {
        let mut rows: Vec<usize> = (0..5).map(|_| (j / 2 + next(20) as usize) % m).collect();
        rows.sort_unstable();
        rows.dedup();
        let (x, z) = if next(2) == 0 { (1.0 + next(5) as f64, 0.0) } else { (0.0, 1.0 + next(5) as f64) };
        let mut c = z;
        for i in rows {
            let v = next(9) as f64 - 4.0;
            p.row.push(i);
            p.val.push(v);
            p.rl[i] += v * x;
            c += v * y[i];
        }
        p.ptr.push(p.row.len());
        p.c.push(c);
        value += c * x;
    }
    p.ru = p.rl.clone();
    let s = timed(&p, "cyclic band");
    assert!(s.status != Status::Optimal || (s.measures.primal - value).abs() <= 1e-7 * (1.0 + value.abs()));
    s
}

#[test]
fn a_cyclic_band() {
    assert_eq!(band(3000).status, Status::Optimal);
}

#[test]
#[ignore]
fn a_cyclic_band_with_a_million_entries() {
    assert_eq!(band(100_000).status, Status::Optimal);
}
