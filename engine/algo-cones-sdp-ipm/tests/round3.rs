//! The findings of the second round of reviews, and searches for more of the same kind.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

fn lp(dense: bool, a: &[&[f64]], b: &[f64], c: &[f64]) -> Data {
    let row = |k: usize, r: &[f64]| r.iter().enumerate().filter(|(_, v)| **v != 0.0).map(|(j, &v)| (k, 0, j, j, v)).collect::<Vec<Item>>();
    let mut items = row(0, c);
    a.iter().enumerate().for_each(|(k, r)| items.extend(row(k + 1, r)));
    data(&[(c.len(), !dense)], b, &items)
}

fn at(d: &Data, tolerance: f64) -> Solution {
    let s = solve(&problem(d), &Options { tolerance, ..Options::default() }, &|| false).unwrap();
    claim_at(d, &s, tolerance).unwrap_or_else(|e| panic!("{tolerance:e} {:?}: {e}", s.status));
    s
}

#[test]
fn underflow_does_not_make_a_certificate() {
    // minimise c0 x0 - x1, x0 + e x1 = 0: X = 0 is the only feasible point, y = -2 / e is strictly feasible. The iterates
    // shrink to 1e-160, and a norm of numbers of that size was 0
    let d = lp(false, &[&[1.0, 1e-6]], &[0.0], &[0.05, -1.0]);
    let s = at(&d, 1e-8);
    assert!(matches!(s.status, Status::Stalled | Status::IllPosed), "{:?}", s.status);
    for k in 0..19 {
        for e in [1e-7, 2e-7, 5e-7, 9e-7, 1e-6, 2e-6, 4e-6, 7e-6, 9e-6] {
            for dense in [false, true] {
                let s = at(&lp(dense, &[&[1.0, e]], &[0.0], &[0.05 + 0.05 * k as f64, -1.0]), 1e-8);
                // y feasible has the scaled size >= 1 / e: at the tolerance 1e-8 nothing may be claimed
                assert!(matches!(s.status, Status::Stalled | Status::IllPosed), "{k} {e} {dense} {:?}", s.status);
                assert!(!s.primal_interior);
            }
        }
    }
    // random ones at other tolerances: `claim_at` compares the shortfall with the tolerance
    let mut r = Rng(4);
    for round in 0..3000 {
        let tolerance = [1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-6][round % 6];
        let v = [r.unit(), r.unit(), r.unit(), r.unit()].map(|v| v * 10f64.powi(-(r.below(7) as i32)));
        at(&lp(round % 2 == 0, &[&[v[0], v[1]]], &[0.0], &[v[2], v[3]]), tolerance);
    }
}

#[test]
fn nearly_parallel_rows_without_an_interior_point() {
    // the second row minus 100 times the first is x1 = 0, so no feasible x is positive
    let s = at(&lp(false, &[&[0.0, 3.0, 7.0], &[1.0, 300.0, 700.0]], &[1.0, 100.0], &[1.0, 1.0, 3.0]), 1e-8);
    assert_eq!((s.status, s.primal_interior), (Status::IllPosed, false));
    assert!((s.primal_objective - 1.0 / 3.0).abs() < 1e-8);
    let mut r = Rng(12);
    let mut count = [0usize; 4];
    for round in 0..3000 {
        let n = 3 + r.below(3);
        let mut a: Vec<f64> = (0..n).map(|_| 1.0 + r.below(9) as f64).collect();
        a[0] = 0.0;
        let x: Vec<f64> = (0..n).map(|j| if j == 0 { 0.0 } else { r.below(6) as f64 }).collect();
        let k = if round % 2 == 0 { 10f64.powi(1 + r.below(6) as i32) } else { 2f64.powi(3 + r.below(18) as i32) };
        let mut a2: Vec<f64> = a.iter().map(|v| v * k).collect();
        a2[0] = 1.0;
        let c: Vec<f64> = (0..n).map(|_| 1.0 + r.below(9) as f64).collect();
        let b: f64 = a.iter().zip(&x).map(|(a, x)| a * x).sum();
        if b == 0.0 {
            continue;
        }
        let d = lp(round % 3 == 0, &[&a, &a2], &[b, k * b], &c);
        match solve(&problem(&d), &Options::default(), &|| false) {
            Err(Error::Dependent { .. }) => count[3] += 1,
            Err(e) => panic!("{round}: {e}"),
            Ok(s) => {
                claim(&d, &s).unwrap_or_else(|e| panic!("{round} {:?}: {e}", s.status));
                count[match s.status { Status::Optimal => 0, Status::IllPosed => 1, _ => 2 }] += 1;
                assert!(!s.primal_interior && s.status != Status::Optimal, "{round}: k = {k} {:?}", s.status);
            }
        }
    }
    println!("optimal, ill-posed, other, dependent: {count:?}");
    // the margin must not hide the interior points that are there: nearly parallel rows with x1 = 1 feasible
    for k in [10.0, 1e3, 1e5] {
        let s = at(&lp(false, &[&[0.0, 3.0, 7.0], &[1.0, 3.0 * k, 7.0 * k]], &[1.0, k + 1.0], &[1.0, 1.0, 3.0]), 1e-8);
        assert_eq!(s.status, Status::Optimal, "{k}");
        assert!((s.primal_objective - 4.0 / 3.0).abs() < 3e-7);
    }
}

#[test]
fn the_checker_does_not_hide_a_violation_behind_a_large_element() {
    // x1 = 1000, -x2 = 0: feasible; b'y = 1, but -A*(y) = diag(-1e-3, 1e11)
    for dense in [false, true] {
        let d = lp(dense, &[&[1.0, 0.0], &[0.0, -1.0]], &[1000.0, 0.0], &[1.0, 0.0]);
        assert!(d.check_primal_infeasible(&[1e-3, 1e11], 0.0).is_err());
        assert!(d.check_primal_infeasible(&[1e-3, 1e11], 0.9e-3).is_err());
        assert!(d.check_primal_infeasible(&[1e-3, 1e11], 1.1e-3).is_ok());
        // C = diag(-1, 1e5, 0), A1 = diag(-1e-4, 1, 0): y = 2e4 is feasible; <A1, X> = -1e-4
        let d = lp(dense, &[&[-1e-4, 1.0, 0.0]], &[1.0], &[-1.0, 1e5, 0.0]);
        let x = |v: [f64; 3]| if dense { vec![vec![v[0], 0.0, 0.0, 0.0, v[1], 0.0, 0.0, 0.0, v[2]]] } else { vec![v.to_vec()] };
        assert!(d.check_dual_infeasible(&x([1.0, 0.0, 1e11]), 0.0).is_err());
        assert!(d.check_dual_infeasible(&x([1.0, 0.0, 1e11]), 0.9e-4).is_err());
        assert!(d.check_dual_infeasible(&x([1.0, 0.0, 1e11]), 1.1e-4).is_ok());
        // X with an element -1e-3 beside 1e11
        assert!(d.check_dual_infeasible(&x([1.0, -1e-3, 1e11]), 1.0).is_err());
        // the same in the answer (X, y, S) and in the bound for the value
        let d = lp(dense, &[&[1.0, 0.0, 0.0]], &[1.0], &[1.0, 1e-3, 1e11]);
        assert!(d.check_value(1.0, &[1.0], &[0.5], 1e-8).is_ok());
        let d = lp(dense, &[&[1.0, 0.0, 0.0]], &[1.0], &[1.0, -1e-3, 1e11]);
        assert!(d.check_value(1.0, &[1.0], &[0.5], 1e-8).is_err());
        assert!(d.check_optimal(&x([1.0, -1e-15, 0.0]), &[1.0], &x([0.0, 0.0, 1e11]), 1e-2).is_err());
    }
    // not on the diagonal: [[1e11, 1e11], [1e11, 1e11 - 1e-3]] has the eigenvalue -5e-4
    let d = data(&[(2, false)], &[1.0], &[(1, 0, 0, 0, -1e11), (1, 0, 0, 1, -1e11), (1, 0, 1, 1, -(1e11 - 1e-3))]);
    assert!(d.check_primal_infeasible(&[1.0], 0.0).is_err());
    assert!(d.check_primal_infeasible(&[1.0], 4.9e-4).is_err());
    assert!(d.check_primal_infeasible(&[1.0], 5.1e-4).is_ok());
}

#[test]
fn cancel_is_asked_for_every_long_column() {
    // Diag(520) with 510 full A_i: a column costs m^2 / 2 multiplications; the question came once in 64 columns
    let (n, m) = (520, 510);
    let mut r = Rng(1);
    let mut e: Vec<Entry> = (0..n).map(|i| Entry { mat: 0, block: 0, row: i, col: i, value: 1.0 }).collect();
    (1..=m).for_each(|mat| e.extend((0..n).map(|i| Entry { mat, block: 0, row: i, col: i, value: r.unit() })));
    let p = Problem::new(&[Block::Diag(n)], &vec![1.0; m], &e).unwrap();
    let calls = std::cell::Cell::new(0);
    solve(&p, &Options { max_iterations: 1, ..Options::default() }, &|| { calls.set(calls.get() + 1); false }).unwrap();
    assert!(calls.get() > 2 * n, "{}", calls.get());
}
