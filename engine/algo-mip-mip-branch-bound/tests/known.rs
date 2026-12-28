//! Problems with known answers.
mod common;
use common::*;
use mip_bb::*;

fn covering(rows: &[Vec<usize>], n: usize) -> Problem {
    let a: Vec<Vec<f64>> = rows.iter().map(|r| (0..n).map(|j| r.contains(&j) as i32 as f64).collect()).collect();
    dense(&a, &vec![1.0; n], &vec![1.0; rows.len()], &vec![INF; rows.len()], &vec![0.0; n], &vec![1.0; n])
}

/// The lines of the affine space over F_3 of dimension d.
fn lines(d: u32) -> Vec<Vec<usize>> {
    let n = 3usize.pow(d);
    let third = |a: usize, b: usize| (0..d).map(|k| 3usize.pow(k)).map(|q| (6 - a / q % 3 - b / q % 3) % 3 * q).sum::<usize>();
    let mut v = Vec::new();
    for a in 0..n {
        for b in a + 1..n {
            let c = third(a, b);
            if c > b {
                v.push(vec![a, b, c]);
            }
        }
    }
    v
}

#[test]
fn steiner_triples_and_caps() {
    assert_eq!(lines(3).len(), 117);
    for d in [1, 2] {
        // all subsets
        let (v, n) = (lines(d), 3usize.pow(d));
        let least = (0..1u32 << n).filter(|b| v.iter().all(|r| r.iter().any(|j| b >> j & 1 == 1))).map(u32::count_ones).min();
        assert_eq!(least, Some([1, 5][d as usize - 1]));
    }
    // d = 3: stein27 of MIPLIB without its redundant row, optimum 18
    for (d, value) in [(1, 1.0), (2, 5.0), (3, 18.0)] {
        let p = covering(&lines(d), 3usize.pow(d));
        let s = run(&p, &vec![true; p.n]);
        assert_eq!((s.status, s.objective, s.bound, s.proved), (Status::Optimal, value, value, true));
        println!("dimension {d}: {} nodes", s.nodes);
    }
}

#[test]
fn knapsack_against_dynamic_programming() {
    let mut r = Rng(21);
    for k in 0..200 {
        let n = 5 + k % 30;
        let w: Vec<f64> = (0..n).map(|_| r.int(1, 60)).collect();
        let v: Vec<f64> = w.iter().map(|w| if k % 2 == 0 { r.int(1, 60) } else { w + r.int(0, 8) }).collect();
        let cap = (w.iter().sum::<f64>() / 2.0).floor();
        let mut best = vec![0.0f64; cap as usize + 1];
        for j in 0..n {
            for c in (w[j] as usize..best.len()).rev() {
                best[c] = best[c].max(best[c - w[j] as usize] + v[j]);
            }
        }
        let c: Vec<f64> = v.iter().map(|v| -v).collect();
        let p = dense(&[w], &c, &[-INF], &[cap], &vec![0.0; n], &vec![1.0; n]);
        let s = run(&p, &vec![true; n]);
        assert_eq!((s.status, s.objective, s.proved), (Status::Optimal, -best[cap as usize], true));
    }
}

/// p-median: y_j open, x_ij continuous. The best set of p sites by enumeration.
#[test]
fn p_median() {
    let mut r = Rng(22);
    for _ in 0..25 {
        let (n, k) = (r.int(4, 8) as usize, r.int(1, 3) as usize);
        let d: Vec<Vec<f64>> = (0..n).map(|_| (0..n).map(|_| r.int(0, 40)).collect()).collect();
        let mut best = INF;
        for bits in (0..1u32 << n).filter(|b| b.count_ones() as usize == k) {
            let near = |i: usize| (0..n).filter(|j| bits >> j & 1 == 1).map(|j| d[i][j]).fold(INF, f64::min);
            best = best.min((0..n).map(near).sum());
        }
        // columns: y, then x by rows
        let cols = n + n * n;
        let mut a = Vec::new();
        let (mut rl, mut ru) = (Vec::new(), Vec::new());
        a.push((0..cols).map(|t| (t < n) as i32 as f64).collect::<Vec<_>>());
        (rl.push(k as f64), ru.push(k as f64));
        for i in 0..n {
            a.push((0..cols).map(|t| (t >= n && (t - n) / n == i) as i32 as f64).collect());
            (rl.push(1.0), ru.push(1.0));
            for j in 0..n {
                a.push((0..cols).map(|t| if t == n + i * n + j { 1.0 } else if t == j { -1.0 } else { 0.0 }).collect());
                (rl.push(-INF), ru.push(0.0));
            }
        }
        let c: Vec<f64> = (0..cols).map(|t| if t < n { 0.0 } else { d[(t - n) / n][(t - n) % n] }).collect();
        let mut u = vec![1.0; n];
        u.resize(cols, INF);
        let p = dense(&a, &c, &rl, &ru, &vec![0.0; cols], &u);
        let integer: Vec<bool> = (0..cols).map(|t| t < n).collect();
        for safe in [false, true] {
            let s = run_with(&p, &integer, &Options { safe, ..exact() });
            assert_eq!(s.status, Status::Optimal);
            assert!((s.objective - best).abs() < 1e-6 && s.proved);
        }
    }
}

#[test]
fn parity() {
    // 2x + 2y = 3: the relaxation is feasible
    let p = dense(&[vec![2.0, 2.0]], &[1.0, 0.0], &[3.0], &[3.0], &[0.0; 2], &[10.0; 2]);
    let s = run(&p, &[true; 2]);
    assert_eq!((s.status, s.proved, s.bound), (Status::Infeasible, true, INF));
    // without bounds the tree is infinite: the limit ends it, and no bound is claimed that is wrong
    let p = dense(&[vec![2.0, 2.0]], &[1.0, 1.0], &[3.0], &[3.0], &[-INF; 2], &[INF; 2]);
    let s = run_with(&p, &[true; 2], &Options { node_limit: 300, ..exact() });
    assert_eq!((s.status, s.nodes, s.x.is_none()), (Status::Limit(Stop::Nodes), 300, true));
    assert!(s.bound <= 2.0); // 1.5 rounded up
}

/// 2 sum x_i + z = n odd, z minimal: 1. Without cuts a node with fewer than (n - 1) / 2 fixed variables has LP value 0.
#[test]
fn jeroslow() {
    let mut last = 0;
    for n in [3usize, 5, 7, 9, 11] {
        let mut row = vec![2.0; n];
        row.push(1.0);
        let mut c = vec![0.0; n];
        c.push(1.0);
        let p = dense(&[row], &c, &[n as f64], &[n as f64], &vec![0.0; n + 1], &vec![1.0; n + 1]);
        // any point has z = 1; the cost is put on a continuous copy, so that rounding up does not end the search at once
        let mut a = vec![0.0; n + 2];
        (a[n], a[n + 1]) = (1.0, -1.0);
        let mut q = dense(&[a], &vec![0.0; n + 2], &[0.0], &[0.0], &vec![0.0; n + 2], &vec![1.0; n + 2]);
        q.c[n + 1] = 1.0;
        let mut rows = vec![2.0; n];
        rows.extend([1.0, 0.0]);
        let mut e = vec![0.0; n + 2];
        (e[n], e[n + 1]) = (1.0, -1.0);
        let q = dense(&[rows, e], &q.c, &[n as f64, 0.0], &[n as f64, 0.0], &q.l, &q.u);
        let s = run(&p, &vec![true; n + 1]);
        assert_eq!((s.status, s.objective), (Status::Optimal, 1.0));
        let mut integer = vec![true; n + 1];
        integer.push(false);
        let s = run(&q, &integer);
        assert_eq!((s.status, s.objective, s.proved), (Status::Optimal, 1.0, true));
        println!("n = {n}: {} nodes", s.nodes);
        assert!(s.nodes >= last);
        last = s.nodes;
    }
    assert!(last > 100);
}

#[test]
fn statuses() {
    // unbounded relaxation, and an integer point: the ray goes on from it
    let p = dense(&[vec![1.0, -2.0]], &[-1.0, 0.0], &[-INF], &[1.0], &[0.0; 2], &[INF; 2]);
    let s = run(&p, &[true; 2]);
    assert_eq!((s.status, s.bound), (Status::UnboundedRelaxation, -INF));
    assert!(s.ray.is_some());
    // no columns, no rows
    let s = run(&dense(&[], &[], &[], &[], &[], &[]), &[]);
    assert_eq!((s.status, s.objective, s.x), (Status::Optimal, 0.0, Some(vec![])));
    let s = run(&dense(&[vec![], vec![]], &[], &[-1.0, 1.0], &[1.0, 2.0], &[], &[]), &[]);
    assert_eq!((s.status, s.proved), (Status::Infeasible, true));
    // only bounds
    let s = run(&dense(&[], &[-1.5, 2.0, 0.0], &[], &[], &[0.5, -2.5, 3.0], &[7.9, 5.0, 3.0]), &[true, true, false]);
    assert_eq!((s.status, s.objective, s.x), (Status::Optimal, -14.5, Some(vec![7.0, -2.0, 3.0])));
    // a pure LP
    let s = run(&dense(&[vec![1.0, 2.0], vec![3.0, 1.0]], &[-1.0, -1.0], &[-INF; 2], &[4.0, 6.0], &[0.0; 2], &[INF; 2]), &[false; 2]);
    assert_eq!((s.status, s.nodes), (Status::Optimal, 1));
    assert!((s.objective + 2.8).abs() < 1e-12);
}

#[test]
fn errors() {
    let ok = dense(&[vec![1.0, 1.0]], &[1.0, 1.0], &[1.0], &[2.0], &[0.0; 2], &[1.0; 2]);
    let go = |p: &Problem, i: &[bool], o: &Options| solve(p, i, o, &mut || false).map(|s| s.status);
    let i = [true, false];
    let o = Options::default();
    assert_eq!(go(&ok, &i, &o), Ok(Status::Optimal));
    let with = |f: &dyn Fn(&mut Problem)| {
        let mut p = ok.clone();
        f(&mut p);
        go(&p, &i, &o).unwrap_err()
    };
    assert_eq!(with(&|p| p.l[1] = 2.0), MipError::CrossedCol(1));
    assert_eq!(with(&|p| p.rl[0] = 3.0), MipError::CrossedRow(0));
    assert_eq!(with(&|p| (p.l[0], p.u[0]) = (0.2, 0.8)), MipError::NoInteger(0));
    for f in [&(|p: &mut Problem| p.c[0] = f64::NAN) as &dyn Fn(&mut Problem), &|p| p.values[1] = INF, &|p| p.l[0] = f64::NAN,
        &|p| p.u[0] = -INF, &|p| p.ru[0] = f64::NAN, &|p| p.colptr[1] = 9, &|p| p.rowind[0] = 1, &|p| p.m = 7, &|p| p.n = 7]
    {
        let e = with(f);
        assert!(matches!(e, MipError::Lp(_)) && !e.to_string().is_empty(), "{e:?}");
    }
    assert_eq!(go(&ok, &[true], &o), Err(MipError::Size("integer")));
    for (gap_rel, gap_abs) in [(1.0, 0.0), (-0.1, 0.0), (f64::NAN, 0.0), (0.0, -1.0), (0.0, INF), (0.0, f64::NAN)] {
        assert_eq!(go(&ok, &i, &Options { gap_rel, gap_abs, ..o.clone() }), Err(MipError::Gap));
    }
    assert_eq!(go(&ok, &i, &Options { start: Some(vec![0.0]), ..o.clone() }), Err(MipError::Size("start")));
    assert_eq!(go(&ok, &i, &Options { start: Some(vec![0.0, f64::NAN]), ..o.clone() }), Err(MipError::Start(1)));
}
