//! Problems with known answers, statuses, errors and warm starts. Every answer also passes lp-check.
mod common;
use common::*;
use lp_dual::*;

fn close(a: f64, b: f64) {
    assert!((a - b).abs() <= 1e-9 * (1.0 + b.abs()), "{a} is not {b}");
}

fn beale() -> Problem {
    dense(
        &[vec![0.25, -60.0, -1.0 / 25.0, 9.0], vec![0.5, -90.0, -1.0 / 50.0, 3.0]],
        &[-0.75, 150.0, -1.0 / 50.0, 6.0],
        &[-INF; 2],
        &[0.0; 2],
        &[0.0; 4],
        &[INF, INF, 1.0, INF],
    )
}

#[test]
fn beale_cycling_example() {
    for (scale, perturb) in [(true, true), (true, false), (false, true), (false, false)] {
        let p = beale();
        let s = solve(&p, &Options { scale, perturb, ..Options::default() }, None, &mut || false).unwrap();
        check(&p, &s);
        assert_eq!(s.status, Status::Optimal);
        close(s.objective, -0.05);
    }
}

#[test]
fn klee_minty() {
    // max sum 2^(n-j) x_j, 2 sum_{j<i} 2^(i-j) x_j + x_i <= 5^i: optimum 5^n
    for n in 1..=20usize {
        let mut a = vec![vec![0.0; n]; n];
        for i in 0..n {
            for j in 0..i {
                a[i][j] = 2f64.powi((i - j + 1) as i32);
            }
            a[i][i] = 1.0;
        }
        let c: Vec<f64> = (0..n).map(|j| -(2f64.powi((n - 1 - j) as i32))).collect();
        let b: Vec<f64> = (0..n).map(|i| 5f64.powi(i as i32 + 1)).collect();
        let s = run(&dense(&a, &c, &vec![-INF; n], &b, &vec![0.0; n], &vec![INF; n]));
        assert_eq!(s.status, Status::Optimal);
        close(s.objective, -(5f64.powi(n as i32)));
    }
}

#[test]
fn degenerate_transportation() {
    // cost |i - j| moves supply 1 at each i to demand 1 at each j: optimum 0; shifted demand by one place: n - 1 - ...
    let n = 12;
    for shift in 0..3usize {
        let (mut a, mut c) = (vec![vec![0.0; n * n]; 2 * n], Vec::new());
        for i in 0..n {
            for j in 0..n {
                a[i][i * n + j] = 1.0;
                a[n + j][i * n + j] = 1.0;
                c.push(((i as f64) - ((j + shift) as f64)).abs());
            }
        }
        let one = vec![1.0; 2 * n];
        let s = run(&dense(&a, &c, &one, &one, &vec![0.0; n * n], &vec![INF; n * n]));
        assert_eq!(s.status, Status::Optimal);
        // sum of the targets j + shift minus the sum of the sources is a lower bound that the shift map attains
        close(s.objective, (n * shift) as f64);
    }
}

#[test]
fn statuses() {
    let free = [-INF; 2];
    let top = [INF; 2];
    // x + y >= 1 and x + y <= 0, free variables
    let a = [vec![1.0, 1.0], vec![1.0, 1.0]];
    let s = run(&dense(&a, &[1.0, 2.0], &[1.0, -INF], &[INF, 0.0], &free, &top));
    assert_eq!(s.status, Status::Infeasible);
    assert!(matches!(s.proof, Proof::Farkas { radius, .. } if radius == INF));
    // min -x with x - y <= 1: unbounded, for free and for nonnegative variables
    for l in [[0.0; 2], free] {
        let s = run(&dense(&[vec![1.0, -1.0]], &[-1.0, 0.0], &[-INF], &[1.0], &l, &top));
        assert_eq!(s.status, Status::Unbounded);
        assert!(matches!(s.proof, Proof::Ray { defect, .. } if defect == 0.0));
    }
    // primal and dual infeasible: x - y >= 1, y - x >= 1, min -x - y
    let a = [vec![1.0, -1.0], vec![-1.0, 1.0]];
    let s = run(&dense(&a, &[-1.0, -1.0], &[1.0, 1.0], &top, &[0.0; 2], &top));
    assert_eq!(s.status, Status::Infeasible);
    // free variables with an optimum: min |x - 3| as t >= x - 3, t >= 3 - x
    let a = [vec![1.0, -1.0], vec![1.0, 1.0]];
    let s = run(&dense(&a, &[1.0, 0.0], &[-3.0, 3.0], &top, &free, &top));
    assert_eq!(s.status, Status::Optimal);
    close(s.x[1], 3.0);
    // crossed bounds
    let s = run(&dense(&[vec![1.0]], &[1.0], &[2.0], &[1.0], &[0.0], &[1.0]));
    assert_eq!(s.proof, Proof::CrossedRow(0));
    let s = run(&dense(&[vec![1.0]], &[1.0], &[0.0], &[1.0], &[2.0], &[1.0]));
    assert_eq!(s.proof, Proof::CrossedCol(0));
}

#[test]
fn signs_of_the_marginals() {
    // min x + 3y with x + y >= 2, x <= 1.5: y1 = 3 at the lower side, z_x = -2 at the upper bound
    let s = run(&dense(&[vec![1.0, 1.0]], &[1.0, 3.0], &[2.0], &[INF], &[0.0; 2], &[1.5, INF]));
    close(s.y[0], 3.0);
    close(s.z[0], -2.0);
    // max x with x <= 4 as a row: y = d optimum / d ru = -1
    let s = run(&dense(&[vec![1.0]], &[-1.0], &[-INF], &[4.0], &[-INF], &[INF]));
    close(s.y[0], -1.0);
}

#[test]
fn empty_shapes() {
    let s = run(&Problem { colptr: vec![0], ..Problem::default() });
    assert_eq!((s.status, s.objective), (Status::Optimal, 0.0));
    // no rows
    let s = run(&dense(&[], &[1.0, -1.0, 0.0], &[], &[], &[-2.0, 0.0, -INF], &[5.0, 3.0, INF]));
    assert_eq!((s.status, s.objective), (Status::Optimal, -5.0));
    let s = run(&dense(&[], &[-1.0], &[], &[], &[1.0], &[INF]));
    assert_eq!(s.status, Status::Unbounded);
    let s = run(&dense(&[], &[1.0], &[], &[], &[-INF], &[INF]));
    assert_eq!(s.status, Status::Unbounded);
    // no columns, and empty rows
    let s = run(&dense(&[vec![], vec![]], &[], &[-1.0, 0.0], &[0.0, 0.0], &[], &[]));
    assert_eq!(s.status, Status::Optimal);
    let s = run(&dense(&[vec![]], &[], &[1.0], &[2.0], &[], &[]));
    assert_eq!(s.status, Status::Infeasible);
    let s = run(&dense(&[vec![0.0, 0.0]], &[1.0, 1.0], &[-3.0], &[-1.0], &[0.0; 2], &[1.0; 2]));
    assert_eq!(s.status, Status::Infeasible);
}

#[test]
fn input_errors() {
    let go = |f: &dyn Fn(&mut Problem)| {
        let mut p = beale();
        f(&mut p);
        solve(&p, &Options::default(), None, &mut || false).unwrap_err()
    };
    assert_eq!(go(&|p| p.c[1] = f64::NAN), LpError::NotFinite("c", 1));
    assert_eq!(go(&|p| p.values[2] = INF), LpError::NotFinite("values", 2));
    assert_eq!(go(&|p| p.l[0] = f64::NAN), LpError::Bound("l", 0));
    assert_eq!(go(&|p| p.ru[1] = -INF), LpError::Bound("ru", 1));
    assert_eq!(go(&|p| p.rl[1] = INF), LpError::Bound("rl", 1));
    assert_eq!(go(&|p| p.rowind[0] = 2), LpError::RowIndex(0));
    assert_eq!(go(&|p| p.rowind[1] = 0), LpError::Duplicate { row: 0, col: 0 });
    assert_eq!(go(&|p| p.u.truncate(1)), LpError::Size("u"));
    assert_eq!(go(&|p| p.colptr[1] = 5), LpError::ColPtr(1));
    assert_eq!(go(&|p| p.colptr[4] = 7), LpError::ColPtr(4));
    assert_eq!(go(&|p| p.colptr[0] = 1), LpError::ColPtr(0));
    assert_eq!(go(&|p| p.m = usize::MAX), LpError::Size("m or n"));
    assert_eq!(go(&|p| p.n = usize::MAX), LpError::Size("m or n"));
    let p = beale();
    let b = Basis { cols: vec![VarStatus::Basic; 4], rows: vec![VarStatus::Basic; 2] };
    assert_eq!(solve(&p, &Options::default(), Some(&b), &mut || false).unwrap_err(), LpError::Basis);
    let o = Options { dual_tol: f64::NAN, ..Options::default() };
    assert_eq!(solve(&p, &o, None, &mut || false).unwrap_err(), LpError::Tolerance);
}

#[test]
fn limits_and_cancel() {
    let mut g = Rng(5);
    let p = random(&mut g, 40, 60);
    let whole = run(&p);
    assert!(whole.iterations > 10);
    let o = Options { max_iterations: 7, ..Options::default() };
    let s = solve(&p, &o, None, &mut || false).unwrap();
    assert_eq!((s.status, s.iterations), (Status::Limit, 7));
    check(&p, &s);
    assert!(s.residuals.primal.is_finite());
    // the basis of a stopped run is a good start
    let t = solve(&p, &Options::default(), Some(&s.basis), &mut || false).unwrap();
    check(&p, &t);
    close(t.objective, whole.objective);
    let mut calls = 0;
    let s = solve(&p, &Options::default(), None, &mut || {
        calls += 1;
        calls > 5
    })
    .unwrap();
    assert_eq!(s.status, Status::Cancelled);
    check(&p, &s);
    assert!(s.residuals.primal.is_finite());
    assert!(calls == 6);
}

/// A feasible and bounded problem with integral data and all kinds of bounds.
fn random(g: &mut Rng, m: usize, n: usize) -> Problem {
    let a: Vec<Vec<f64>> =
        (0..m).map(|_| (0..n).map(|_| if g.below(4) == 0 { g.int(-3, 3) } else { 0.0 }).collect()).collect();
    let x: Vec<f64> = (0..n).map(|_| g.int(-2, 2)).collect();
    let l: Vec<f64> = x.iter().map(|x| x - g.int(0, 2)).collect();
    let u: Vec<f64> = x.iter().map(|x| x + g.int(0, 4)).collect();
    let r: Vec<f64> = a.iter().map(|r| r.iter().zip(&x).map(|(a, x)| a * x).sum()).collect();
    let side = |g: &mut Rng, s: f64| r.iter().map(|r| if g.below(3) == 0 { s * INF } else { r + s * g.int(0, 1) }).collect();
    let (rl, ru): (Vec<f64>, Vec<f64>) = (side(g, -1.0), side(g, 1.0));
    let c: Vec<f64> = (0..n).map(|_| g.int(-5, 5)).collect();
    dense(&a, &c, &rl, &ru, &l, &u)
}

#[test]
fn warm_starts() {
    let mut g = Rng(99);
    let (mut cold, mut warm) = (0, 0);
    for _ in 0..150 {
        let (m, n) = (g.int(5, 40) as usize, g.int(5, 60) as usize);
        let mut p = random(&mut g, m, n);
        let first = run(&p);
        assert_eq!(first.status, Status::Optimal);
        // the same problem again takes no iteration
        let again = solve(&p, &Options::default(), Some(&first.basis), &mut || false).unwrap();
        check(&p, &again);
        assert_eq!(again.iterations, 0);
        // one bound moves, as in branch and bound; then one cost
        let j = g.below(n as i64) as usize;
        let old = p.u[j];
        p.u[j] = (first.x[j] - 0.5).floor().max(p.l[j]);
        for _ in 0..2 {
            let w = solve(&p, &Options::default(), Some(&first.basis), &mut || false).unwrap();
            check(&p, &w);
            let c = run(&p);
            assert_eq!(w.status, c.status);
            if c.status == Status::Optimal {
                close(w.objective, c.objective);
                cold += c.iterations;
                warm += w.iterations;
            }
            p.u[j] = old;
            p.c[j] -= 3.0;
        }
    }
    assert!(warm * 4 < cold, "{warm} {cold}");
}

#[test]
fn starting_bases_that_make_no_sense() {
    // singular, or with bounds that do not exist: repaired
    let p = dense(
        &[vec![1.0, 1.0, 1.0], vec![2.0, 2.0, 1.0]],
        &[1.0, 1.0, -1.0],
        &[1.0, -INF],
        &[4.0, 6.0],
        &[0.0, -INF, -INF],
        &[INF, 5.0, INF],
    );
    let whole = run(&p);
    use VarStatus::*;
    for cols in [[Basic, Basic, AtUpper], [Basic, Basic, Free], [Basic, AtLower, Basic]] {
        let b = Basis { cols: cols.to_vec(), rows: vec![AtUpper, AtLower] };
        let s = solve(&p, &Options::default(), Some(&b), &mut || false).unwrap();
        check(&p, &s);
        assert_eq!(s.status, whole.status);
    }
}

#[test]
fn iteration_counts_stay_low() {
    // no claim, but wrong weights or shifts show here first
    let mut g = Rng(8);
    let mut total = 0;
    for _ in 0..40 {
        let p = random(&mut g, 80, 120);
        total += run(&p).iterations;
    }
    println!("iterations {total}");
    assert!(total < 4500); // 3923 when written
}

#[test]
fn same_run_twice() {
    let p = random(&mut Rng(3), 50, 80);
    let (a, b) = (run(&p), run(&p));
    assert_eq!((a.iterations, a.x, a.y, a.basis), (b.iterations, b.x, b.y, b.basis));
}

#[test]
fn the_tolerances_are_used() {
    let solve_with = |p: &Problem, primal_tol: f64, dual_tol: f64| {
        let o = Options { primal_tol, dual_tol, ..Options::default() };
        let s = solve(p, &o, None, &mut || false).unwrap();
        check_with(p, &s, &o);
        s.status
    };
    // x >= 0 and x <= -1e-5 as a row: feasible within 1e-3 only
    let p = dense(&[vec![1.0]], &[1.0], &[-INF], &[-1e-5], &[0.0], &[INF]);
    assert_eq!(solve_with(&p, 1e-3, 1e-7), Status::Optimal);
    assert_eq!(solve_with(&p, 1e-7, 1e-3), Status::Infeasible);
    // min -1e-5 x over x >= 0 is unbounded for any dual tolerance: small costs are not taken for zeros
    let p = dense(&[vec![0.0]], &[-1e-5], &[-INF], &[INF], &[0.0], &[INF]);
    assert_eq!(solve_with(&p, 1e-7, 1e-3), Status::Unbounded);
    assert_eq!(solve_with(&p, 1e-3, 1e-7), Status::Unbounded);
    // violations of 1e-9 matter to a tolerance of 1e-10
    let p = dense(&[vec![1.0]], &[1.0], &[-INF], &[-1e-9], &[0.0], &[INF]);
    assert_eq!(solve_with(&p, 1e-7, 1e-7), Status::Optimal);
    assert_eq!(solve_with(&p, 1e-10, 1e-7), Status::Infeasible);
    let mut g = Rng(17);
    for round in 0..600 {
        let (m, n) = (g.int(3, 25) as usize, g.int(3, 30) as usize);
        let mut p = random(&mut g, m, n);
        p.values.iter_mut().for_each(|v| *v *= 1.0 + g.int(0, 1000) * 1e-5);
        let (a, b) = [(1e-3, 1e-3), (1e-10, 1e-10), (1e-5, 1e-9)][round % 3];
        solve_with(&p, a, b);
    }
}
