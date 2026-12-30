//! Fixed numbers for every public function, option and output field. "(check)": computed by check/fixed.py, which goes through
//! all bases in fractions. "(run)": found by running this pack, to pin the path; the optimum beside it is known by construction.
//! Everything else is worked out in the comments.
use lp_crossover::*;
use sagebrush_bigint::{BigInt, BigRational as Q};
use Status::{Basic as B, Free as F, Lower as L, Upper as U};

const INF: f64 = f64::INFINITY;
const GIB: usize = 1 << 30;

fn go(p: &Problem, x: &[f64], y: &[f64]) -> Result<Crossover, Error> {
    crossover(p, x, y, &Options::default(), &|| false)
}
fn close(a: &[f64], b: &[f64]) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-13 * (1.0 + b.abs())), "{a:?} for {b:?}");
}
/// One row.
fn one(a: &[f64], c: &[f64], row: [f64; 2], l: &[f64], u: &[f64]) -> Problem {
    let n = a.len();
    Problem::new(1, n, &(0..=n).collect::<Vec<_>>(), &vec![0; n], a, c, &row[..1], &row[1..], l, u).unwrap()
}

const PTR: [usize; 6] = [0, 2, 5, 7, 9, 12];
const ROW: [usize; 12] = [0, 2, 0, 1, 2, 0, 1, 1, 2, 0, 1, 2];
const VAL: [f64; 12] = [-2.0, 4.0, 7.0, 5.0, -3.0, -2.0, -2.0, -2.0, 5.0, 3.0, -2.0, -4.0];
/// The main program of check/fixed.py: every kind of status, a unique optimum.
fn main_program() -> Problem {
    Problem::new(
        3, 5, &PTR, &ROW, &VAL, &[4.0, 0.0, -2.0, -7.0, -5.0], &[-1.0, -5.0, -3.0], &[8.0, 2.0, 3.0],
        &[-2.0, 0.0, 1.0, -1.0, -INF], &[-1.0, 4.0, 3.0, 3.0, INF],
    )
    .unwrap()
}

fn main_answer(r: &Crossover) {
    // (check)
    assert_eq!((&r.cols[..], &r.rows[..]), (&[L, B, U, U, B][..], &[U, L, B][..]));
    close(&r.x, &[-2.0, 41.0 / 29.0, 3.0, 3.0, 1.0 / 29.0]);
    close(&r.activity, &[8.0, -5.0, 76.0 / 29.0]);
    close(&r.y, &[-25.0 / 29.0, 35.0 / 29.0, 0.0]);
    close(&r.z, &[66.0 / 29.0, 0.0, -38.0 / 29.0, -133.0 / 29.0, 0.0]);
    close(&[r.objective], &[-1020.0 / 29.0]);
    assert!(r.primal_violation < 1e-14 && r.dual_violation < 1e-14);
}

#[test]
fn main_program_from_a_rounded_pair() {
    let p = main_program();
    assert_eq!((p.rows(), p.cols()), (3, 5));
    let r = go(&p, &[-2.0, 1.4, 3.0, 3.0, 0.03], &[-0.9, 1.2, 0.0]).unwrap();
    main_answer(&r);
    // 4 (-2) - 2 3 - 7 3 - 5 0.03
    close(&[r.input_objective], &[-35.15]);
    // x1, x4 and row 2 are the only ones strictly between their bounds, and are independent
    assert_eq!((r.primal_pushes, r.primal_pivots, r.dual_pushes, r.dual_pivots, r.cleanup_pivots), (0, 0, 0, 0, 0));
    assert_eq!((r.cleanup_share, r.far), (0.0, false));
}

#[test]
fn main_program_from_zero_and_the_limits() {
    let p = main_program();
    let r = go(&p, &[0.0; 5], &[0.0; 3]).unwrap();
    main_answer(&r);
    // (run)
    assert_eq!((r.primal_pushes, r.primal_pivots, r.dual_pushes, r.dual_pivots, r.cleanup_pivots), (0, 0, 0, 0, 2));
    assert_eq!((r.cleanup_share, r.far), (0.25, true));
    let with = |max_cleanup, far_share| crossover(&p, &[0.0; 5], &[0.0; 3], &Options { max_cleanup, far_share, ..Default::default() }, &|| false);
    assert!(!with(None, 0.25).unwrap().far);
    assert!(with(None, 0.249).unwrap().far);
    main_answer(&with(Some(2), 0.1).unwrap());
    match with(Some(1), 0.1) {
        Err(Error::NotOptimal { reason: Reason::PivotLimit, best }) => {
            assert!(best.primal_violation.max(best.dual_violation) > 0.1);
            assert_eq!(best.cleanup_pivots, 1);
        }
        r => panic!("{r:?}"),
    }
}

#[test]
fn primal_pushes() {
    // no rows: 0.3 of [0, 1] goes to 0, 0.8 to 1; -4 of (-inf, 2] to 2
    let p = Problem::new(0, 3, &[0; 4], &[], &[], &[0.0; 3], &[], &[], &[0.0, 0.0, -INF], &[1.0, 1.0, 2.0]).unwrap();
    let r = go(&p, &[0.3, 0.8, -4.0], &[]).unwrap();
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![L, U, U], vec![0.0, 1.0, 2.0], 3, 0));
    // x0 - 2 x1 = -0.5 from (0.5, 0.5), x <= (1, 0.875): x0 (distance 0.5) is basic; x1 on its way to 0.875 is blocked when x0 = 1
    let p = one(&[1.0, -2.0], &[2.0, -4.0], [-0.5, -0.5], &[0.0; 2], &[1.0, 0.875]);
    let r = go(&p, &[0.5, 0.5], &[2.0]).unwrap();
    assert_eq!((&r.cols[..], &r.rows[..], &r.x[..]), (&[U, B][..], &[L][..], &[1.0, 0.75][..]));
    assert_eq!((r.primal_pushes, r.primal_pivots, r.objective), (1, 1, -1.0));
    // x0 - 2 x1 = -0.5 from (0.5, 0.5), x1 >= 0.125: x0 (distance 0.5) is basic and blocks at 0 with x1 = 0.25
    let p = one(&[1.0, -2.0], &[0.0; 2], [-0.5, -0.5], &[0.0, 0.125], &[INF; 2]);
    let r = go(&p, &[0.5, 0.5], &[0.0]).unwrap();
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![L, B], vec![0.0, 0.25], 1, 1));
    // x0 + x1 = 3, both free: a line of solutions, so one of them stays nonbasic at 0
    let p = one(&[1.0, 1.0], &[0.0; 2], [3.0, 3.0], &[-INF; 2], &[INF; 2]);
    let r = go(&p, &[1.0, 2.0], &[0.0]).unwrap();
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![B, F], vec![3.0, 0.0], 1, 0));
    // a distance up to 0.01 tol = 1e-9 counts as none
    for (x, pushes) in [(0.9e-9, 0), (1.1e-9, 1)] {
        let p = Problem::new(0, 1, &[0; 2], &[], &[], &[0.0], &[], &[], &[0.0], &[1.0]).unwrap();
        assert_eq!(go(&p, &[x], &[]).unwrap().primal_pushes, pushes);
    }
}

#[test]
fn dual_pushes() {
    for s in [1.0, -1.0] {
        // x0 + 10 x1 = 0, s x >= 0, costs s (1, 8): only x = 0. From y = 0.7 s: z = s (0.3, 1), and x0 with the least |z| is basic.
        // On the way to z0 = 0 at y = s, z1 reaches 0 at y = 0.8 s and takes the place: z0 = 0.2 s
        let (l, u) = if s > 0.0 { ([0.0; 2], [INF; 2]) } else { ([-INF; 2], [0.0; 2]) };
        let p = one(&[1.0, 10.0], &[s, 8.0 * s], [0.0, 0.0], &l, &u);
        let r = go(&p, &[0.0; 2], &[0.7 * s]).unwrap();
        assert_eq!((r.cols, r.rows, r.dual_pushes, r.dual_pivots, r.cleanup_pivots), (vec![if s > 0.0 { L } else { U }, B], vec![L], 1, 1, 0));
        close(&r.y, &[0.8 * s]);
        close(&r.z, &[0.2 * s, 0.0]);
        // with cost 11 s for x1, z1 = 1 s at y = s: nothing blocks
        let p = one(&[1.0, 10.0], &[s, 11.0 * s], [0.0, 0.0], &l, &u);
        let r = go(&p, &[0.0; 2], &[0.7 * s]).unwrap();
        assert_eq!((r.cols[0], r.dual_pushes, r.dual_pivots), (B, 1, 0));
        close(&r.z, &[0.0, s]);
    }
}

#[test]
fn pushes_with_scaling() {
    // the first program of `dual_pushes` with column 1 times 100: z = (0.3, 100) at y = 0.7; again y stops at 0.8
    let p = one(&[1.0, 1000.0], &[1.0, 800.0], [0.0, 0.0], &[0.0; 2], &[INF; 2]);
    let r = go(&p, &[0.0; 2], &[0.7]).unwrap();
    assert_eq!((r.cols, r.dual_pushes, r.dual_pivots, r.cleanup_pivots), (vec![L, B], 1, 1, 0));
    close(&r.y, &[0.8]);
    close(&r.z, &[0.2, 0.0]);
    // 1000 x0 - 2 x1 = -0.5 from (0.0005, 0.5), x <= (0.001, 0.875): as in `primal_pushes`, but x1 is basic by its distance 0.375, and x0 goes to 0
    let p = one(&[1000.0, -2.0], &[0.0; 2], [-0.5, -0.5], &[0.0; 2], &[0.001, 0.875]);
    let r = go(&p, &[0.0005, 0.5], &[0.0]).unwrap();
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots, r.cleanup_pivots), (vec![L, B], vec![0.0, 0.25], 1, 0, 0));
}

#[test]
fn long_chains_of_pushes_need_no_clean_up() {
    // Primal: supplies 1..8 and demands 1..8 (total 36), x_ij = i j / 36 between 0 and 2 (4 for i = 8), every point optimal (cost u_i + v_j).
    // 64 variables and rank 15: 49 pushes; one row stays basic
    let k = 8;
    let row: Vec<usize> = (0..k * k).flat_map(|j| [j / k, k + j % k]).collect();
    let ptr: Vec<usize> = (0..=k * k).map(|j| 2 * j).collect();
    let cost: Vec<f64> = (0..k * k).map(|j| (j / k + 2 * (j % k)) as f64).collect();
    let side: Vec<f64> = (0..2 * k).map(|i| (i % k + 1) as f64).collect();
    let up: Vec<f64> = (0..k * k).map(|j| if j / k == 7 { 4.0 } else { 2.0 }).collect();
    let p = Problem::new(2 * k, k * k, &ptr, &row, &vec![1.0; 2 * k * k], &cost, &side, &side, &vec![0.0; k * k], &up).unwrap();
    let x: Vec<f64> = (0..k * k).map(|j| ((j / k + 1) * (j % k + 1)) as f64 / 36.0).collect();
    let y: Vec<f64> = (0..2 * k).map(|i| if i < k { i as f64 } else { 2.0 * (i - k) as f64 }).collect();
    let r = go(&p, &x, &y).unwrap();
    // sum of i times supply i plus 2 j times demand j, both from 0: 168 + 336
    close(&[r.objective], &[504.0]);
    assert_eq!((r.primal_pushes, r.cleanup_pivots), (49, 0));
    assert_eq!(r.primal_pivots, 11, "(run)");
    // Dual: Ax = 0, x >= 0, and z = c - A'y > 0 for the y given, so x = 0 is optimal and y is inside its feasible set.
    // Later pushes meet the variables that left earlier, so their z have to be right
    let (m, n) = (12, 30);
    let mut s = 5u64;
    let mut pivots = 0;
    for _ in 0..40 {
        let val: Vec<f64> = (0..m * n).map(|_| digits(&mut s)).collect();
        let y: Vec<f64> = (0..m).map(|_| digits(&mut s) + 0.5).collect();
        let c: Vec<f64> = (0..n).map(|j| digits(&mut s) + 5.0 + (0..m).map(|i| val[j * m + i] * y[i]).sum::<f64>()).collect();
        let ptr: Vec<usize> = (0..=n).map(|j| j * m).collect();
        let row: Vec<usize> = (0..m * n).map(|k| k % m).collect();
        let p = Problem::new(m, n, &ptr, &row, &val, &c, &vec![0.0; m], &vec![0.0; m], &vec![0.0; n], &vec![INF; n]).unwrap();
        let r = go(&p, &vec![0.0; n], &y).unwrap();
        assert_eq!((r.objective, r.primal_pushes, r.dual_pushes, r.cleanup_pivots), (0.0, 0, m, 0));
        pivots += r.dual_pivots;
    }
    assert_eq!(pivots, 310, "(run)");
}

#[test]
fn dependent_columns_stay_out_of_the_start() {
    // columns (1, 1), (2, 2), (1, -1) at x = (5, 4, 3), c = 0: x1 is left out and goes to 0, x0 becomes 5 + 2 4 = 13
    let p = Problem::new(2, 3, &[0, 2, 4, 6], &[0, 1, 0, 1, 0, 1], &[1.0, 1.0, 2.0, 2.0, 1.0, -1.0], &[0.0; 3], &[16.0, 10.0], &[16.0, 10.0], &[0.0; 3], &[INF; 3]).unwrap();
    let r = go(&p, &[5.0, 4.0, 3.0], &[0.0; 2]).unwrap();
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![B, L, B], vec![13.0, 0.0, 3.0], 1, 0));
}

#[test]
fn assignment_of_size_5() {
    // 25 variables at 1/5; the 10 rows have rank 9: 16 variables are pushed. One row stays basic, and its dual 1/2 is pushed to 0
    let row: Vec<usize> = (0..25).flat_map(|j| [j / 5, 5 + j % 5]).collect();
    let ptr: Vec<usize> = (0..26).map(|j| 2 * j).collect();
    let p = Problem::new(10, 25, &ptr, &row, &[1.0; 50], &[1.0; 25], &[1.0; 10], &[1.0; 10], &[0.0; 25], &[INF; 25]).unwrap();
    let r = go(&p, &[0.2; 25], &[0.5; 10]).unwrap();
    assert_eq!((r.primal_pushes, r.dual_pushes, r.cleanup_pivots), (16, 1, 0));
    assert!(r.x.iter().all(|v| *v == 0.0 || (v - 1.0).abs() < 1e-14));
    close(&[r.objective, r.input_objective], &[5.0, 5.0]);
    close(&r.activity, &[1.0; 10]);
    let e = ExactProblem::from_float(&p, GIB, &|| false).unwrap();
    let r = crossover_exact(&e, &vec![q(1, 5); 25], &vec![q(1, 2); 10], GIB, &|| false).unwrap();
    assert_eq!((r.primal_pushes, r.dual_pushes), (16, 1));
    assert!(r.primal_pivots <= 16 && r.dual_pivots <= 1);
    assert_eq!(r.x.iter().filter(|v| **v == q(1, 1)).count(), 5);
    assert_eq!(r.x.iter().filter(|v| **v == q(0, 1)).count(), 20);
    assert_eq!((r.objective, r.activity), (q(5, 1), vec![q(1, 1); 10]));
}

#[test]
fn the_tolerance() {
    let with = |p: &Problem, x: f64, tol| crossover(p, &[x], &vec![0.0; p.rows()], &Options { tol, ..Default::default() }, &|| false);
    // x = 1 and x <= 1 - 1e-5
    let p = one(&[1.0], &[0.0], [1.0, 1.0], &[0.0], &[1.0 - 1e-5]);
    let r = with(&p, 0.5, 1e-3).unwrap();
    assert!((r.primal_violation - 1e-5).abs() < 1e-15 && r.x == [1.0] && r.dual_violation == 0.0 && r.cleanup_share == 0.0);
    match with(&p, 0.5, 1e-7) {
        Err(Error::NotOptimal { reason: Reason::LooksInfeasible, best }) => assert!((best.primal_violation - 1e-5).abs() < 1e-15 && best.cleanup_share == 0.5),
        r => panic!("{r:?}"),
    }
    // cost -1e-5 at the lower bound of [0, 1]: one bound flip, unless the tolerance lets it pass
    let p = Problem::new(0, 1, &[0; 2], &[], &[], &[-1e-5], &[], &[], &[0.0], &[1.0]).unwrap();
    let r = with(&p, 0.0, 1e-3).unwrap();
    assert_eq!((r.dual_violation, r.objective, r.cleanup_pivots, r.cols[0]), (1e-5, 0.0, 0, L));
    let r = with(&p, 0.0, 1e-7).unwrap();
    assert_eq!((r.dual_violation, r.objective, r.cleanup_pivots, r.cols[0], r.cleanup_share), (0.0, -1e-5, 1, U, 1.0));
    // the allowance for rounding is 2^-44 times the size of the terms, here 2e12 2^-44 = 0.114
    for (by, good) in [(0.05, true), (0.2, false)] {
        let p = one(&[1.0], &[0.0], [1e12 + by, 1e12 + by], &[0.0], &[1e12]);
        assert_eq!(with(&p, 1e12, 1e-7).is_ok(), good, "{by}");
        let p = one(&[1.0], &[0.0], [1e12 - by, 1e12 - by], &[1e12], &[INF]);
        assert_eq!(with(&p, 1e12, 1e-7).is_ok(), good, "lower, {by}");
    }
    // a basic row counts its bound and its terms: 2^-44 (1e12 + 1e12) = 0.114; x = 1e12 is fixed, its cost 1 keeps it out of the basis
    for (by, good) in [(0.09, true), (0.2, false)] {
        let p = one(&[1.0], &[1.0], [1e12 + by, INF], &[1e12], &[1e12]);
        assert_eq!(with(&p, 1e12, 1e-7).is_ok(), good, "row, {by}");
    }
    // and for costs: c = 1e12 beside y = 1e12 + by, for x >= 0 with row 0 <= x
    for (by, good) in [(0.03, true), (0.2, false)] {
        let p = Problem::new(1, 2, &[0, 1, 2], &[0, 0], &[1.0, 1.0], &[1e12 + by, 1e12], &[1.0], &[1.0], &[0.0; 2], &[INF; 2]).unwrap();
        let r = crossover(&p, &[1.0, 0.0], &[1e12 + by], &Options::default(), &|| false).unwrap();
        assert_eq!(r.cleanup_pivots == 0, good, "{by}");
        assert_eq!(r.objective, if good { 1e12 + by } else { 1e12 });
    }
}

#[test]
fn small_distances_are_measured_beside_the_bound_and_the_cost() {
    // no rows: a distance up to 0.01 tol (1 + 1000) = 1.001e-6 from a bound of size 1000 counts as none, at either end
    for (x, pushes) in [(1000.0 + 0.9e-6, 0), (1000.0 + 1.1e-6, 1), (2000.0 - 1.9e-6, 0), (2000.0 - 2.1e-6, 1)] {
        let p = Problem::new(0, 1, &[0; 2], &[], &[], &[0.0], &[], &[], &[1000.0], &[2000.0]).unwrap();
        assert_eq!(go(&p, &[x], &[]).unwrap().primal_pushes, pushes, "{x}");
    }
    // x0 = 0 with cost 1000, x0 >= 0: x0 is basic with z0 = 1000 - y, which counts as 0 up to 1.001e-6; else it is pushed there
    for (z, pushes) in [(0.9e-6, 0), (1.1e-6, 1)] {
        let r = go(&one(&[1.0], &[1000.0], [0.0, 0.0], &[0.0], &[INF]), &[0.0], &[1000.0 - z]).unwrap();
        assert_eq!((r.cols[0], r.dual_pushes, r.y[0]), (B, pushes, 1000.0), "{z}");
    }
}

#[test]
fn tolerances_refer_to_the_original_units() {
    // 1024 x0 >= 1024 + 1e-5 with x0 = 1 fixed: the row, scaled by 2^-10, is off by 1e-5 in the units of the program, so by more than tol
    let p = one(&[1024.0], &[1.0], [1024.0 + 1e-5, INF], &[1.0], &[1.0]);
    match go(&p, &[1.0], &[0.0]) {
        Err(Error::NotOptimal { reason: Reason::LooksInfeasible, best }) => {
            assert_eq!((best.cleanup_share, best.far, best.x[0], best.activity[0]), (0.5, true, 1.0, 1024.0));
            assert!((best.primal_violation - 1e-5).abs() < 1e-12);
        }
        r => panic!("{r:?}"),
    }
    // x0 + 1024 x1 without limits, x in [0, 1], cost -1e-5 for x1 (scaled by 2^-5): one of the 3 variables has a wrong sign, one bound flip
    let r = go(&one(&[1.0, 1024.0], &[0.0, -1e-5], [-INF, INF], &[0.0; 2], &[1.0; 2]), &[0.0; 2], &[0.0]).unwrap();
    assert_eq!((r.cols, r.x, r.activity, r.objective), (vec![L, U], vec![0.0, 1.0], vec![1024.0], -1e-5));
    assert_eq!((r.cleanup_pivots, r.cleanup_share, r.far), (1, 1.0 / 3.0, true));
}

#[test]
fn small_costs_count_as_zero() {
    // minimise k (2 x0 + x1), x0 + x1 = 10^6, from x = (10^6, 0), y = 2 k. With k = 1e-8 the wrong sign z1 = -1e-8 is within tol, and the
    // objective is 0.02 instead of 0.01, as the bound in SPEC.md allows (1e-8 times 10^6); with k = 1 it is the optimum
    for (k, objective, violation) in [(1e-8, 0.02, 1e-8), (1.0, 1e6, 0.0)] {
        let p = one(&[1.0, 1.0], &[2.0 * k, k], [1e6, 1e6], &[0.0; 2], &[INF; 2]);
        let r = go(&p, &[1e6, 0.0], &[2.0 * k]).unwrap();
        close(&[r.objective, r.input_objective, r.dual_violation], &[objective, 2e6 * k, violation]);
    }
}

#[test]
fn violations_are_those_of_the_rounded_activity() {
    // x0 + x1 <= 2^13 with x0 = 2^13 and x1 = t fixed: exactly t too much. Neighbours of 2^13 are 2^-39 apart above it, so 2^-41 is lost in Ax
    for (t, seen) in [(2f64.powi(-41), 0.0), (2f64.powi(-38), 2f64.powi(-38))] {
        let p = one(&[1.0, 1.0], &[1.0, 1.0], [-INF, 8192.0], &[8192.0, t], &[8192.0, t]);
        let r = go(&p, &[8192.0, t], &[0.0]).unwrap();
        assert_eq!((r.rows[0], r.activity[0], r.primal_violation), (B, 8192.0 + seen, seen));
    }
    // 7 x0 = 29: 7 times the double next to 29/7, rounded, is the double after 29 (Python's fractions): a nonbasic row counts both directions
    let r = go(&one(&[7.0], &[0.0], [29.0, 29.0], &[0.0], &[INF]), &[4.0], &[0.0]).unwrap();
    assert_eq!((r.rows[0], r.x[0], r.activity[0], r.primal_violation), (L, 29.0 / 7.0, 29.0 + 2f64.powi(-48), 2f64.powi(-48)));
}

#[test]
fn bounds_that_differ_by_a_subnormal_number() {
    // -4 x0 - 4 x1 in [-21, -15], 3 x1 in [0, b], costs (3, -4, 0, -3), x <= (5, 3, 9, 7). With x1 = 0 the least is 3 (15/4) - 3 7 = -9.75.
    // For b = 5e-324 the call may end with `Numerical` (a known limit, SPEC.md), but not with a wrong basis
    let run = |b: f64| {
        let p = Problem::new(2, 4, &[0, 1, 3, 3, 3], &[0, 0, 1], &[-4.0, -4.0, 3.0], &[3.0, -4.0, 0.0, -3.0], &[-21.0, 0.0], &[-15.0, b], &[0.0; 4], &[5.0, 3.0, 9.0, 7.0]);
        go(&p.unwrap(), &[0.0; 4], &[0.0; 2])
    };
    for b in [0.0, 1e-300] {
        close(&[run(b).unwrap().objective], &[-9.75]);
    }
    match run(5e-324) {
        // (run); 15 = 3 5 at x = (5, 0, 0, 0), where the sign of z1 = -4 is wrong
        Err(Error::NotOptimal { reason: Reason::Numerical, best }) => {
            assert_eq!((best.x, best.objective, best.primal_violation, best.dual_violation), (vec![5.0, 0.0, 0.0, 0.0], 15.0, 0.0, 4.0));
        }
        r => panic!("{r:?}"),
    }
}

#[test]
fn pushes_go_by_the_distance_in_the_original_units() {
    // x0 + 1024 x1 + 16 x2 = 362 from (100, 1/4, 3/8), x <= (101, 1, 1); the columns are scaled by 32, 1/32, 2. x0 (distance 1) is basic.
    // x1 goes first (distance 1/4): x0 stops it at 101 and x1 is basic; then x2 goes to 0. In the other order there would be two exchanges
    let p = one(&[1.0, 1024.0, 16.0], &[0.0; 3], [362.0, 362.0], &[0.0; 3], &[101.0, 1.0, 1.0]);
    let r = go(&p, &[100.0, 0.25, 0.375], &[0.0]).unwrap();
    assert_eq!((r.cols, r.x), (vec![U, B, L], vec![101.0, 261.0 / 1024.0, 0.0]));
    assert_eq!((r.primal_pushes, r.primal_pivots, r.cleanup_pivots), (2, 1, 0));
}

#[test]
fn a_variable_with_a_reduced_cost_is_held() {
    // columns (16, 16), (16, 16 + e), (0, 2^-10) with e = 1.5e-8, x = (2, 1, 0), y = (1, 1), z = (0, 0, 1/2). x1 depends on x0 but for e / 16 < 1e-9,
    // so x0 and x2 are basic. Pushing x1 to 0 would move x2 by 2^10 e = 1.5e-5, but z2 > 0 holds it: x1 takes its place at once, and the point stays.
    // The empty column x3 = 0 has a subnormal cost, which can't be scaled exactly, so nothing is scaled
    let (a, t) = (16.0 + 1.5e-8, 2f64.powi(-10));
    let p = Problem::new(2, 4, &[0, 2, 4, 5, 5], &[0, 1, 0, 1, 1], &[16.0, 16.0, 16.0, a, t], &[32.0, 16.0 + a, 0.5 + t, 5e-324], &[48.0, 32.0 + a], &[48.0, 32.0 + a], &[0.0; 4], &[INF, INF, INF, 0.0]).unwrap();
    let r = go(&p, &[2.0, 1.0, 0.0, 0.0], &[1.0, 1.0]).unwrap();
    assert_eq!(r.cols, [B, B, L, L]);
    // the basis has the condition 4e9
    assert!((r.x[0] - 2.0).abs() < 1e-6 && (r.x[1] - 1.0).abs() < 1e-6 && r.x[2] == 0.0);
    close(&[r.objective], &[64.0 + 16.0 + a]);
    assert_eq!((r.primal_pushes, r.primal_pivots, r.dual_pushes, r.dual_pivots, r.cleanup_pivots), (1, 1, 0, 0, 0));
}

#[test]
fn the_primal_method_follows_the_entering_variable() {
    // minimise (x0 - 5 x1) / 8, x1 - x0 <= 2, x0 <= 4 (a row), 0 <= x1 <= 3, from 0: x1 enters and stops at 2; then x0 enters and stops at 1, when x1 = 3.
    // Row 0 has the dual -1/8: z = (1 - 1, -5 + 1) / 8. (The reduced costs are smaller than the distances from the bounds, so nothing is moved at first)
    let p = Problem::new(2, 2, &[0, 2, 3], &[0, 1, 0], &[-1.0, 1.0, 1.0], &[0.125, -0.625], &[-INF, -INF], &[2.0, 4.0], &[0.0; 2], &[INF, 3.0]).unwrap();
    let r = go(&p, &[0.0; 2], &[0.0; 2]).unwrap();
    assert_eq!((&r.cols[..], &r.rows[..], &r.x[..], &r.activity[..]), (&[B, U][..], &[U, B][..], &[1.0, 3.0][..], &[2.0, 1.0][..]));
    assert_eq!((r.y, r.z, r.objective, r.cleanup_pivots), (vec![-0.125, 0.0], vec![0.0, -0.5], -1.75, 2));
}

#[test]
fn a_long_stall_perturbs_the_costs() {
    // transportation, supplies 1..40 and demands 7 j mod 40 + 1, cost 1 everywhere, from x = 0 with y = 1/2: every reduced cost is 0, so the dual method
    // stalls from the start, and after 300 steps the costs are perturbed. The optimum is 1 + 2 + ... + 40 = 820
    let k = 40;
    let row: Vec<usize> = (0..k * k).flat_map(|j| [j / k, k + j % k]).collect();
    let ptr: Vec<usize> = (0..=k * k).map(|j| 2 * j).collect();
    let side: Vec<f64> = (0..2 * k).map(|i| if i < k { i + 1 } else { (i - k) * 7 % k + 1 } as f64).collect();
    let p = Problem::new(2 * k, k * k, &ptr, &row, &vec![1.0; 2 * k * k], &vec![1.0; k * k], &side, &side, &vec![0.0; k * k], &vec![INF; k * k]).unwrap();
    let r = go(&p, &vec![0.0; k * k], &vec![0.5; 2 * k]).unwrap();
    close(&[r.objective], &[820.0]);
    close(&r.activity, &side);
    assert_eq!(r.cleanup_pivots, 388, "(run)");
}

/// (check): programs with 0 <= x <= u, all with one optimal basis.
type Hard<'a> = (&'a [usize], &'a [usize], &'a [f64], &'a [f64], &'a [f64], &'a [f64], &'a [f64]);
fn hard((ptr, row, val, c, rl, ru, u): Hard, starts: &[&[f64]], cols: &[Status], rows: &[Status], x: &[f64], y: &[f64], best: f64) {
    let (m, n) = (rl.len(), c.len());
    let p = Problem::new(m, n, ptr, row, val, c, rl, ru, &vec![0.0; n], u).unwrap();
    for start in starts {
        let r = go(&p, start, &vec![0.0; m]).unwrap();
        assert_eq!((&r.cols[..], &r.rows[..]), (cols, rows));
        close(&r.x, x);
        close(&r.y, y);
        close(&[r.objective], &[best]);
    }
}

#[test]
fn small_pivots_are_taken_when_nothing_else_is_left() {
    // dual method: from 0, from a feasible point and from the optimum, always with y = 0
    hard(
        (&[0, 2, 4, 6], &[1, 2, 1, 2, 0, 2], &[0.0002, 100.0, 3000.0, 0.1, 2.0, 0.0014], &[2.0, -2000.0, -2.0], &[10000.0, -INF, -INF], &[INF, 100000.0, 10.0], &[0.0008, 200.0, 8000.0]),
        &[&[0.0; 3], &[0.0, 0.0, 5000.0], &[0.0, 30.0, 5000.0]],
        &[L, B, B], &[L, B, U], &[0.0, 30.0, 5000.0], &[13.0, 0.0, -20000.0], -70000.0,
    );
    // primal method: x1 = -0.0000257 when its small entry is passed over
    hard(
        (
            &[0, 3, 8, 11, 14, 18, 20], &[1, 2, 4, 0, 1, 2, 3, 4, 0, 2, 3, 0, 2, 3, 0, 1, 2, 3, 2, 4],
            &[5.0, 0.3, -0.08, -0.2, -0.0004, 60.0, 40.0, -0.0003, -0.0007, 1000.0, -0.0006, 3.0, -8000.0, -0.001, -7000.0, -2.0, -0.0008, 100.0, 0.0002, 1000.0],
            &[1.0, 0.6, 1.0, 1000.0, 0.03, -0.01], &[-0.9637316696018711, 799.9995539738087, -1838.5820001783623, 0.034055309565741015, 6999983.969999909],
            &[-0.930731669601871, 1000.0001539738087, -1338.5820001783623, 20.034095309565743, 6999984.07999991], &[200.0, 0.0003, 2000.0, 0.2, 0.003, 7000.0],
        ),
        &[&[0.0; 6]],
        &[B, U, L, B, B, B], &[L, L, B, L, U], &[159.99999983208193, 0.0003, 0.0, 0.19802047781569967, 0.00022253330043556715, 6999.996879999986],
        &[341.29692979522076, 0.19999984, 0.0, 23890.789385662254, -1e-5], 288.0206955237808,
    );
    // x0 >= x1, 1e-20 x0 + x1 <= 2, x1 <= 1, minimise -x0: x0 = 2e20, not unbounded
    let columns = |c0: f64, rl: [f64; 2], ru: [f64; 2], up: f64| Problem::new(2, 2, &[0, 2, 4], &[0, 1, 0, 1], &[1.0, 1e-20, -1.0, 1.0], &[c0, 0.0], &rl, &ru, &[0.0; 2], &[up, 1.0]).unwrap();
    let r = go(&columns(-1.0, [0.0, -INF], [INF, 2.0], INF), &[0.0; 2], &[0.0; 2]).unwrap();
    assert_eq!((r.cols, r.rows, r.cleanup_pivots), (vec![B, L], vec![B, U], 1));
    close(&r.x, &[2e20, 0.0]);
    // (check) infeasible, every basic solution violates a bound by 9/5 or more; an entry of 1.4e-17, all rounding, is no way out
    let p = Problem::new(
        4, 6, &[0, 3, 6, 9, 10, 12, 16], &[0, 1, 3, 0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2, 3], &[3.0, 4.0, 2.0, -3.0, -1.0, -1.0, -3.0, -4.0, -1.0, 1.0, 1.0, 4.0, 2.0, 2.0, 1.0, -3.0],
        &[0.0, 2.0, 4.0, 4.0, 2.0, -1.0], &[1.0, -INF, 2.0, -3.0], &[4.0, 4.0, INF, 3.0], &[-2.0, -2.0, -3.0, 1.0, -3.0, 2.0], &[3.0, 4.0, 4.0, 2.0, -2.0, 4.0],
    );
    let r = go(&p.unwrap(), &[31.0, -20.0, -0.5, -24.0, -34.0, 28.0], &[19.0, -39.0, 27.0, -35.0]);
    assert!(matches!(r, Err(Error::NotOptimal { reason: Reason::LooksInfeasible, .. })), "{r:?}");
    // 1e-20 x0 + x1 >= 2 with x0 <= 10: the small entry of x0, which costs 1, can't help, so nothing enters
    match go(&columns(1.0, [-INF, 2.0], [INF, INF], 10.0), &[0.0; 2], &[0.0; 2]) {
        Err(Error::NotOptimal { reason: Reason::LooksInfeasible, best }) => assert_eq!((best.x, best.cleanup_pivots), (vec![0.0, 2.0], 0)),
        r => panic!("{r:?}"),
    }
}

#[test]
fn solutions_are_refined() {
    // with one solve each, row 1 is off by 9.6e-6 and z1 by 1.3e-5
    hard(
        (
            &[0, 3, 6, 9, 12, 15], &[1, 2, 3, 1, 2, 3, 0, 2, 3, 0, 2, 3, 1, 2, 3],
            &[-1000.0, -0.0002, 0.4, 300.0, 80.0, -0.0002, -200.0, -9.0, 0.0002, 0.007, -0.003, -30.0, -6000.0, -4000.0, 9000.0],
            &[200.0, -90.0, 4.0, -0.002, 0.02], &[-INF, -21581611.41577145, -14259552.549589882, -INF],
            &[1.4100000000000001, -21581411.40977145, -14259352.479589881, 32078212.533496413], &[200.0, 0.8, 0.005, 200.0, 4000.0],
        ),
        &[&[0.0; 5]],
        &[B, U, L, U, B], &[B, U, B, U], &[192.22764803998493, 0.8, 0.0, 200.0, 3564.9039602885773], &[0.0, -0.20005334667022318, 0.0, -0.13336667555792656], 38444.42768720276,
    );
    hard(
        (
            &[0, 3, 8, 11, 14], &[2, 3, 4, 0, 1, 2, 3, 4, 2, 3, 5, 0, 1, 2],
            &[3.0, -0.0001, -500.0, -0.05, 5000.0, -0.0006, 1.0, -9000.0, 7000.0, -0.004, -5.0, 2e-5, 0.04, -0.0006], &[-0.1, -0.04, 0.2, 8000.0],
            &[0.007858529998200234, 16.17174129586075, 209999999.76946035, -120.06994448013735, -INF, -150000.004],
            &[0.9079485299982003, INF, 209999999.77046633, -119.99994348013736, 7.997621236246559, -149600.0], &[0.003, 0.0004, 30000.0, 500.0],
        ),
        &[&[0.0; 4]],
        &[U, B, B, B], &[B, L, U, U, B, B], &[0.003, 5.681973749913921e-5, 29999.999999968713, 397.1910652091263],
        &[0.0, 199991.42893918505, -571.4040543307243, -999957145.0787677, 0.0, 0.0], 3183528.5213707313,
    );
}

#[test]
fn objectives_beyond_the_doubles() {
    // no rows, x fixed: c'x and the same for the x given, by hand
    let run = |c: &[f64], at: &[f64], x: &[f64]| {
        let n = c.len();
        let r = go(&Problem::new(0, n, &vec![0; n + 1], &[], &[], c, &[], &[], at, at).unwrap(), x, &[]).unwrap();
        (r.objective, r.input_objective)
    };
    assert_eq!(run(&[1e200], &[1e200], &[1e200]), (INF, INF));
    assert_eq!(run(&[-1e200], &[1e200], &[-1e200]), (-INF, INF));
    assert_eq!(run(&[1e10], &[1.0], &[1e300]), (1e10, INF));
    // terms that cancel: 1e400 - 1e400, and 2^1023 + 2^1023 - 2^1023
    assert_eq!(run(&[1e200, -1e200], &[1e200, 1e200], &[1.0, 1.0]), (0.0, 0.0));
    let (c, x) = (2f64.powi(700), 2f64.powi(323));
    assert_eq!(run(&[c, c, -c], &[x; 3], &[x, x, -0.5 * x]), (2f64.powi(1023), INF));
    // rows: x0 + x1 >= 1e200, costs 1e120 and 2e120
    let p = one(&[1.0, 1.0], &[1e120, 2e120], [1e200, INF], &[0.0; 2], &[INF; 2]);
    let r = go(&p, &[1e200, 0.0], &[1e120]).unwrap();
    assert_eq!((r.cols, r.objective, r.input_objective), (vec![B, L], INF, INF));
}

/// Marsaglia's xorshift (13, 7, 17).
fn digits(state: &mut u64) -> f64 {
    *state ^= *state << 13;
    *state ^= *state >> 7;
    *state ^= *state << 17;
    ((*state >> 11) % 9) as f64 - 4.0
}

/// 40 rows, 80 columns: x* and y* are chosen, then costs and bounds that make them optimal.
#[test]
fn a_larger_program_and_its_path() {
    let (m, n) = (40, 80);
    let mut s = 77u64;
    let (mut ptr, mut row, mut val) = (vec![0], vec![], vec![]);
    for _ in 0..n {
        for i in 0..m {
            if digits(&mut s) > 2.0 {
                row.push(i);
                val.push(digits(&mut s));
            }
        }
        ptr.push(row.len());
    }
    let x: Vec<f64> = (0..n).map(|_| digits(&mut s)).collect();
    let y: Vec<f64> = (0..m).map(|_| digits(&mut s)).collect();
    let (mut act, mut c, mut l, mut u) = (vec![0.0; m], vec![], vec![], vec![]);
    for j in 0..n {
        let z = if j % 3 == 0 { 0.0 } else { digits(&mut s) };
        c.push(z + (ptr[j]..ptr[j + 1]).map(|k| val[k] * y[row[k]]).sum::<f64>());
        (ptr[j]..ptr[j + 1]).for_each(|k| act[row[k]] += val[k] * x[j]);
        l.push(if z > 0.0 { x[j] } else { x[j] - 2.0 });
        u.push(if z < 0.0 { x[j] } else { x[j] + 3.0 });
    }
    let rl: Vec<f64> = (0..m).map(|i| if y[i] > 0.0 { act[i] } else { act[i] - 5.0 }).collect();
    let ru: Vec<f64> = (0..m).map(|i| if y[i] < 0.0 { act[i] } else { act[i] + 5.0 }).collect();
    let p = Problem::new(m, n, &ptr, &row, &val, &c, &rl, &ru, &l, &u).unwrap();
    let best: f64 = x.iter().zip(&c).map(|(a, b)| a * b).sum();
    let counts = |r: &Crossover| (r.primal_pushes, r.primal_pivots, r.dual_pushes, r.dual_pivots, r.cleanup_pivots);
    let near = go(&p, &x, &y).unwrap();
    let zero = go(&p, &vec![0.0; n], &vec![0.0; m]).unwrap();
    let bent: Vec<f64> = x.iter().enumerate().map(|(j, v)| v + 0.125 * ((j * j % 7) as f64 - 3.0)).collect();
    let bent = go(&p, &bent, &vec![0.0; m]).unwrap();
    for r in [&near, &zero, &bent] {
        assert!((r.objective - best).abs() < 1e-9 * best.abs(), "{} {best}", r.objective);
    }
    // (run)
    assert_eq!(counts(&near), (2, 2, 0, 0, 0));
    assert_eq!(counts(&zero), (0, 0, 0, 0, 116));
    assert_eq!(counts(&bent), (0, 0, 0, 0, 130));
}

#[test]
fn errors_of_the_problem() {
    let new = |ptr: &[usize], row: &[usize], val: &[f64], c: &[f64], rl: &[f64], ru: &[f64], l: &[f64], u: &[f64]| Problem::new(2, 1, ptr, row, val, c, rl, ru, l, u).map(|_| ());
    let (z, i) = ([0.0; 2], [INF; 2]);
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[1.0], &z, &i, &[0.0], &[1.0]), Ok(()));
    assert!(matches!(new(&[0, 1], &[0], &[1.0], &[1.0, 1.0], &z, &i, &[0.0], &[1.0]), Err(Error::Shape(_))));
    assert!(matches!(new(&[0, 1], &[0], &[1.0], &[1.0], &z[..1], &i, &[0.0], &[1.0]), Err(Error::Shape(_))));
    assert!(matches!(new(&[0, 2], &[0], &[1.0], &[1.0], &z, &i, &[0.0], &[1.0]), Err(Error::Shape(_))));
    assert_eq!(new(&[0, 1], &[2], &[1.0], &[1.0], &z, &i, &[0.0], &[1.0]), Err(Error::IndexOutOfRange { index: 2, limit: 2 }));
    assert_eq!(new(&[0, 2], &[1, 1], &z, &[1.0], &z, &i, &[0.0], &[1.0]), Err(Error::RepeatedIndex { index: 1 }));
    assert_eq!(new(&[0, 1], &[0], &[INF], &[1.0], &z, &i, &[0.0], &[1.0]), Err(Error::NonFinite("the matrix")));
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[f64::NAN], &z, &i, &[0.0], &[1.0]), Err(Error::NonFinite("c")));
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[1.0], &z, &[1.0, f64::NAN], &[0.0], &[1.0]), Err(Error::NonFinite("a bound")));
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[1.0], &z, &i, &[2.0], &[1.0]), Err(Error::Bounds { index: 0 }));
    // row 1 is variable n + 1 = 2
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[1.0], &[0.0, INF], &i, &[0.0], &[1.0]), Err(Error::Bounds { index: 2 }));
    assert_eq!(new(&[0, 1], &[0], &[1.0], &[1.0], &[0.0, -INF], &[0.0, -INF], &[0.0], &[1.0]), Err(Error::Bounds { index: 2 }));
    // more rows than the million that was the limit once
    let m = 1_000_001;
    let many = Problem::new(m, 0, &[0], &[], &[], &[], &vec![0.0; m], &vec![0.0; m], &[], &[]);
    assert_eq!(many.map(|_| ()), Ok(()));
}

#[test]
fn errors_of_the_call() {
    let p = main_program();
    assert!(matches!(go(&p, &[0.0; 4], &[0.0; 3]), Err(Error::Shape(_))));
    assert!(matches!(go(&p, &[0.0; 5], &[0.0; 4]), Err(Error::Shape(_))));
    assert_eq!(go(&p, &[0.0, 0.0, f64::NAN, 0.0, 0.0], &[0.0; 3]), Err(Error::NonFinite("x")));
    assert_eq!(go(&p, &[0.0; 5], &[INF, 0.0, 0.0]), Err(Error::NonFinite("y")));
    // 7 y0 with y0 = 1e308
    assert_eq!(go(&p, &[0.0; 5], &[1e308, 0.0, 0.0]), Err(Error::Overflow));
    let with = |o: Options| crossover(&p, &[0.0; 5], &[0.0; 3], &o, &|| false);
    let d = Options::default();
    assert_eq!((d.tol, d.max_cleanup, d.far_share, d.max_entries), (1e-7, None, 0.1, lp_basis_lu::Options::default().max_entries));
    for tol in [0.0, 0.99e-10, 1.01e-3, f64::NAN] {
        assert!(matches!(with(Options { tol, ..d }), Err(Error::BadOption(_))));
    }
    for far_share in [-0.1, 1.1, f64::NAN] {
        assert!(matches!(with(Options { far_share, ..d }), Err(Error::BadOption(_))));
    }
    assert!(matches!(with(Options { max_entries: 0, ..d }), Err(Error::BadOption(_))));
    assert!(matches!(with(Options { max_entries: 2, ..d }), Err(Error::TooLarge { limit: 2, .. })));
    assert_eq!(crossover(&p, &[0.0; 5], &[0.0; 3], &d, &|| true), Err(Error::Cancelled));
    // x0 - x1 <= 1 with costs -1, -1 and no upper bounds
    let p = one(&[1.0, -1.0], &[-1.0, -1.0], [-INF, 1.0], &[0.0; 2], &[INF; 2]);
    let e = go(&p, &[0.0; 2], &[0.0]).unwrap_err();
    assert!(matches!(e, Error::NotOptimal { reason: Reason::LooksUnbounded, .. }));
    assert!(e.to_string().starts_with("no optimal basis (LooksUnbounded); the best one violates the primal by 0e0 and the dual by "));
    assert_eq!(Error::Bounds { index: 3 }.to_string(), "the bounds of variable 3 (rows after columns) admit no value");
}

// ------------------------------------------------------------------------------------------------ rational mode

fn q(a: i64, b: i64) -> Q {
    Q::new(BigInt::from(a), BigInt::from(b))
}
fn qs(v: &[(i64, i64)]) -> Vec<Q> {
    v.iter().map(|v| q(v.0, v.1)).collect()
}

/// (check): the main program with rows times 1/3, 5/7, 2 and columns times 1, 1/5, 3/2, 1, 7/3.
fn fractions() -> ExactProblem {
    let some = |v: &[(i64, i64)]| qs(v).into_iter().map(Some).collect::<Vec<_>>();
    let val = qs(&[(-2, 3), (8, 1), (7, 15), (5, 7), (-6, 5), (-1, 1), (-15, 7), (-10, 7), (10, 1), (7, 3), (-10, 3), (-56, 3)]);
    let (mut l, mut u) = (some(&[(-2, 1), (0, 1), (2, 3), (-1, 1)]), some(&[(-1, 1), (20, 1), (2, 1), (3, 1)]));
    l.push(None);
    u.push(None);
    let c = qs(&[(4, 1), (0, 1), (-3, 1), (-7, 1), (-35, 3)]);
    ExactProblem::new(3, 5, &PTR, &ROW, &val, &c, &some(&[(-1, 3), (-25, 7), (-6, 1)]), &some(&[(8, 3), (10, 7), (6, 1)]), &l, &u, GIB, &|| false).unwrap()
}

#[test]
fn exact_vertices() {
    let p = fractions();
    assert_eq!((p.rows(), p.cols()), (3, 5));
    let (x, act) = (qs(&[(-2, 1), (205, 29), (2, 1), (3, 1), (3, 203)]), qs(&[(8, 3), (-25, 7), (152, 29)]));
    let (y, z) = (qs(&[(-75, 29), (49, 29), (0, 1)]), qs(&[(66, 29), (0, 1), (-57, 29), (-133, 29), (0, 1)]));
    let want = ExactVertex { x: x.clone(), activity: act.clone(), y: y.clone(), z: z.clone(), objective: q(-1020, 29), primal_feasible: true, dual_feasible: true };
    assert_eq!(exact_vertex(&p, &[L, B, U, U, B], &[U, L, B], GIB, &|| false), Ok(want));
    let r = crossover_exact(&p, &x, &y, GIB, &|| false).unwrap();
    let want = ExactCrossover {
        cols: vec![L, B, U, U, B], rows: vec![U, L, B], x, activity: act, y, z, objective: q(-1020, 29),
        primal_pushes: 0, primal_pivots: 0, dual_pushes: 0, dual_pivots: 0,
    };
    assert_eq!(r, want);
    // (check) another basis of the main program, infeasible in both ways
    let p = ExactProblem::from_float(&main_program(), GIB, &|| false).unwrap();
    let v = exact_vertex(&p, &[B, B, B, L, F], &[L, L, L], GIB, &|| false).unwrap();
    let want = ExactVertex {
        x: qs(&[(11, 1), (14, 1), (77, 2), (-1, 1), (0, 1)]), activity: qs(&[(-1, 1), (-5, 1), (-3, 1)]),
        y: qs(&[(-4, 1), (5, 1), (-1, 1)]), z: qs(&[(0, 1), (0, 1), (0, 1), (8, 1), (13, 1)]), objective: q(-26, 1),
        primal_feasible: false, dual_feasible: false,
    };
    assert_eq!(v, want);
}

#[test]
fn feasibility_flags_look_at_each_side() {
    // no rows, x in [0, 1]: cost 1 at the upper bound and cost -1 at the lower one are wrong
    for (c, s, good) in [(1.0, L, true), (1.0, U, false), (-1.0, L, false), (-1.0, U, true), (0.0, U, true)] {
        let p = Problem::new(0, 1, &[0; 2], &[], &[], &[c], &[], &[], &[0.0], &[1.0]).unwrap();
        let v = exact_vertex(&ExactProblem::from_float(&p, GIB, &|| false).unwrap(), &[s], &[], GIB, &|| false).unwrap();
        assert_eq!((v.primal_feasible, v.dual_feasible), (true, good));
    }
    // x basic in the row 0 <= x <= 4 with cost c: y = c has to be >= 0 at the lower side, <= 0 at the upper one; x in [1, 5]
    for (c, s, primal, dual) in [(1.0, L, false, true), (-1.0, L, false, false), (1.0, U, true, false), (-1.0, U, true, true)] {
        let p = one(&[1.0], &[c], [0.0, 4.0], &[1.0], &[5.0]);
        let v = exact_vertex(&ExactProblem::from_float(&p, GIB, &|| false).unwrap(), &[B], &[s], GIB, &|| false).unwrap();
        assert_eq!((v.primal_feasible, v.dual_feasible, &v.y[0]), (primal, dual, &q(c as i64, 1)));
    }
}

#[test]
fn exact_pushes() {
    let e = |p: &Problem, x: &[Q], y: &[Q]| crossover_exact(&ExactProblem::from_float(p, GIB, &|| false).unwrap(), x, y, GIB, &|| false).unwrap();
    // the programs of `primal_pushes`
    let p = one(&[1.0, -2.0], &[2.0, -4.0], [-0.5, -0.5], &[0.0; 2], &[1.0, 0.875]);
    let r = e(&p, &[q(1, 2), q(1, 2)], &[q(2, 1)]);
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![U, B], qs(&[(1, 1), (3, 4)]), 1, 1));
    let p = one(&[1.0, -2.0], &[0.0; 2], [-0.5, -0.5], &[0.0, 0.125], &[INF; 2]);
    let r = e(&p, &[q(1, 2), q(1, 2)], &[q(0, 1)]);
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![L, B], qs(&[(0, 1), (1, 4)]), 1, 1));
    let p = one(&[1.0, 1.0], &[0.0; 2], [3.0, 3.0], &[-INF; 2], &[INF; 2]);
    let r = e(&p, &[q(1, 3), q(8, 3)], &[q(0, 1)]);
    assert_eq!((r.cols, r.x, r.primal_pushes, r.primal_pivots), (vec![B, F], qs(&[(3, 1), (0, 1)]), 1, 0));
    // and of `dual_pushes`
    for s in [1i64, -1] {
        let (l, u) = if s > 0 { ([0.0; 2], [INF; 2]) } else { ([-INF; 2], [0.0; 2]) };
        let p = one(&[1.0, 10.0], &[s as f64, 8.0 * s as f64], [0.0, 0.0], &l, &u);
        let r = e(&p, &qs(&[(0, 1), (0, 1)]), &[q(7 * s, 10)]);
        assert_eq!((r.cols, r.y, r.z, r.dual_pushes, r.dual_pivots), (vec![if s > 0 { L } else { U }, B], vec![q(4 * s, 5)], vec![q(s, 5), q(0, 1)], 1, 1));
    }
}

#[test]
fn exact_order_is_that_of_the_original_units() {
    // the row x0 / 7 is multiplied by 7 inside, but its distance and its dual count as given
    let new = |c, row: [i64; 2], l| {
        let side = |v: i64| Some(q(v, 1));
        ExactProblem::new(1, 1, &[0, 1], &[0], &[q(1, 7)], &[c], &[side(row[0])], &[side(row[1])], &[side(l)], &[side(20)], GIB, &|| false).unwrap()
    };
    // x0 = 7 in [4, 20] has the distance 3, the row 1 in [0, 10] the distance 1: x0 is basic, and stops the row on its way to 0 when x0 = 4
    let r = crossover_exact(&new(q(0, 1), [0, 10], 4), &[q(7, 1)], &[q(0, 1)], GIB, &|| false).unwrap();
    assert_eq!((r.cols, r.rows, r.x, r.activity), (vec![L], vec![B], vec![q(4, 1)], vec![q(4, 7)]));
    assert_eq!((r.primal_pushes, r.primal_pivots), (1, 1));
    // x0 / 7 = 0, x0 >= 0, cost 12/7, y = 5: z0 = 1 is less than 5, so x0 is basic and z0 goes to 0 at y = 12
    let r = crossover_exact(&new(q(12, 7), [0, 0], 0), &[q(0, 1)], &[q(5, 1)], GIB, &|| false).unwrap();
    assert_eq!((r.cols, r.rows, r.y, r.z), (vec![B], vec![L], vec![q(12, 1)], vec![q(0, 1)]));
    assert_eq!((r.dual_pushes, r.dual_pivots), (1, 0));
}

#[test]
fn doubles_are_taken_as_the_fractions_they_are() {
    // 0.1 = 3602879701896397 / 2^55; 2^60; the least subnormal number 2^-1074
    for (v, want) in [(0.1, q(3602879701896397, 1 << 55)), (-0.75, q(-3, 4)), (2f64.powi(60), q(1 << 60, 1)), (5e-324, Q::new(BigInt::from(1), BigInt::from(2).pow(1074)))] {
        let p = Problem::new(0, 1, &[0; 2], &[], &[], &[v], &[], &[], &[v], &[v]).unwrap();
        let r = exact_vertex(&ExactProblem::from_float(&p, GIB, &|| false).unwrap(), &[L], &[], GIB, &|| false).unwrap();
        assert_eq!((&r.x[0], &r.z[0]), (&want, &want));
    }
}

#[test]
fn exact_errors() {
    use ExactError::*;
    let p = fractions();
    let (x, y) = (qs(&[(-2, 1), (205, 29), (2, 1), (3, 1), (3, 203)]), qs(&[(-75, 29), (49, 29), (0, 1)]));
    let run = |x: &[Q], y: &[Q]| crossover_exact(&p, x, y, GIB, &|| false).map(|_| ());
    assert!(matches!(run(&x[1..], &y), Err(Shape(_))));
    assert!(matches!(run(&x, &y[1..]), Err(Shape(_))));
    let mut bad = x.clone();
    bad[1] = q(-1, 1000);
    assert_eq!(run(&bad, &y), Err(NotFeasible { index: 1 }));
    // x1 = 7 moves Ax by (7 - 205/29) (7/15, 5/7, -6/5) = -(2/29) (...): row 1 falls below -25/7, row 0 stays inside
    bad[1] = q(7, 1);
    assert_eq!(run(&bad, &y), Err(NotFeasible { index: 6 }));
    // y2 = 1 for a row between its bounds: z0 = 66/29 - 8 < 0 at the lower bound
    assert_eq!(run(&x, &[y[0].clone(), y[1].clone(), q(1, 1)]), Err(NotComplementary { index: 0 }));
    bad[1] = Q::new_raw(BigInt::from(1), BigInt::from(0));
    assert_eq!(run(&bad, &y), Err(ZeroDenominator));
    assert_eq!(crossover_exact(&p, &x, &y, GIB, &|| true).map(|_| ()), Err(Cancelled));
    // 3 x 3 places of at least 48 bytes
    assert!(matches!(crossover_exact(&p, &x, &y, 431, &|| false), Err(TooLarge { limit: 431, bytes }) if bytes >= 432));
    let v = |c: &[Status], r: &[Status]| exact_vertex(&p, c, r, GIB, &|| false).map(|_| ());
    assert!(matches!(v(&[L, B, U, U], &[U, L, B]), Err(Shape(_))));
    assert!(matches!(v(&[L, B, U, U, B], &[B, L, B]), Err(Shape(_))));
    assert_eq!(v(&[L, B, U, B, L], &[U, L, B]), Err(BadStatus { index: 4 }));
    assert_eq!(v(&[L, B, U, B, U], &[U, L, B]), Err(BadStatus { index: 4 }));
    assert_eq!(v(&[L, B, F, U, B], &[U, L, B]), Err(BadStatus { index: 2 }));
    assert_eq!(exact_vertex(&p, &[L, B, U, U, B], &[U, L, B], 431, &|| false).map(|_| ()), Err(TooLarge { bytes: p_bytes(&p), limit: 431 }));
    assert_eq!(exact_vertex(&p, &[L, B, U, U, B], &[U, L, B], GIB, &|| true).map(|_| ()), Err(Cancelled));
    // two equal columns
    let (o, z) = (q(1, 1), Some(q(0, 1)));
    let new = |ptr: &[usize], row: &[usize], val: &[Q], l: &[Option<Q>], u: &[Option<Q>]| ExactProblem::new(2, 2, ptr, row, val, &[o.clone(), o.clone()], &[z.clone(), None], &[z.clone(), None], l, u, GIB, &|| false);
    let (l, u) = ([z.clone(), z.clone()], [None, None]);
    let twice = new(&[0, 2, 4], &[0, 1, 0, 1], &vec![o.clone(); 4], &l, &u).unwrap();
    assert_eq!(exact_vertex(&twice, &[B, B], &[L, F], GIB, &|| false).map(|_| ()), Err(Singular));
    assert!(matches!(new(&[0, 2], &[0, 1], &vec![o.clone(); 2], &l, &u), Err(Shape(_))));
    assert_eq!(new(&[0, 1, 1], &[5], &[o.clone()], &l, &u).map(|_| ()), Err(IndexOutOfRange { index: 5, limit: 2 }));
    assert_eq!(new(&[0, 2, 2], &[1, 1], &vec![o.clone(); 2], &l, &u).map(|_| ()), Err(RepeatedIndex { index: 1 }));
    assert_eq!(new(&[0, 0, 0], &[], &[], &[z.clone(), Some(o.clone())], &[None, z.clone()]).map(|_| ()), Err(Bounds { index: 1 }));
    assert_eq!(Bounds { index: 1 }.to_string(), "the bounds of variable 1 (rows after columns) admit no value");
}

#[test]
fn memory_is_estimated_before_it_is_used() {
    let two = |k: u32| BigInt::from(2).pow(k);
    // one row with the entries 2^40/(2^61 - 1), 1/(2^31 - 1), 1/7. The common denominator gets 61, 92, 95 bits, so the 3 entries, 2 bounds and
    // the denominator itself grow by 6 (60 + 31 + 3) bits; with the 41 + 1 + 1 bits of the numerators 607, that is 75 bytes; and 3 x 48
    let val = [Q::new(two(40), two(61) - BigInt::from(1)), Q::new(BigInt::from(1), two(31) - BigInt::from(1)), q(1, 7)];
    let (none, c) = (vec![None; 3], vec![q(0, 1); 3]);
    let new = |limit, cancel: &dyn Fn() -> bool| ExactProblem::new(1, 3, &[0, 1, 2, 3], &[0; 3], &val, &c, &none[..1], &none[..1], &none, &none, limit, cancel).map(|_| ());
    assert_eq!(new(219, &|| false), Ok(()));
    assert_eq!(new(218, &|| false), Err(ExactError::TooLarge { bytes: 219, limit: 218 }));
    // the numerators and places alone
    assert_eq!(new(148, &|| false), Err(ExactError::TooLarge { bytes: 149, limit: 148 }));
    // asked once per entry in each of two passes
    for k in 0..=6 {
        let left = std::cell::Cell::new(k);
        let r = new(GIB, &|| { let n = left.get(); left.set(n - (n > 0) as i32); n == 0 });
        assert_eq!(r, if k < 6 { Err(ExactError::Cancelled) } else { Ok(()) });
    }
    let doubles = one(&[0.5, 0.25], &[0.0; 2], [0.0, 1.0], &[0.0; 2], &[1.0; 2]);
    assert!(matches!(ExactProblem::from_float(&doubles, 95, &|| false), Err(ExactError::TooLarge { bytes: 96, limit: 95 })));
    assert!(matches!(ExactProblem::from_float(&doubles, GIB, &|| true), Err(ExactError::Cancelled)));
    // 2^60 x0 in [0, 2^80], x0 in [0, 2^200], cost -2^100. The column counts 61 + 1 = 62 bits: 7 + 48 bytes for M.
    // x: 202 bits for x0 and 82 for the row, (4 62 + 2 284) / 8 + 48 = 150. z: 102 bits for the cost, 2 ((4 62 + 2 102) / 8 + 48) = 208
    let big = |k: u32| Some(Q::from_integer(two(k)));
    let z = Some(q(0, 1));
    let p = ExactProblem::new(1, 1, &[0, 1], &[0], &[big(60).unwrap()], &[-big(100).unwrap()], &[z.clone()], &[big(80)], &[z], &[big(200)], GIB, &|| false).unwrap();
    let at = |limit| exact_vertex(&p, &[B], &[U], limit, &|| false).map(|v| v.objective);
    assert_eq!(at(413), Ok(-big(120).unwrap()));
    assert_eq!(at(412), Err(ExactError::TooLarge { bytes: 413, limit: 412 }));
    // with x0 = 2^20 (22 bits) and y0 = -2^40 (42 bits): 55 + 155 + 2 115
    let at = |limit| crossover_exact(&p, &[big(20).unwrap()], &[-big(40).unwrap()], limit, &|| false).map(|v| v.objective);
    assert_eq!(at(440), Ok(-big(120).unwrap()));
    assert_eq!(at(439), Err(ExactError::TooLarge { bytes: 440, limit: 439 }));
    // 2^10 x0 >= 0, 2^20 x1 >= 0: columns of 11 + 1 and 21 + 1 bits, 34 together, so 4 (4 + 48) bytes for M; the number 0/1 has 1 bit,
    // and each number of x (2) and z (4) takes (4 34 + 2 2) / 8 + 48 = 65 bytes: 208 + 6 65 = 598
    let none = [None, None];
    let zero = [Some(q(0, 1)), Some(q(0, 1))];
    let p = ExactProblem::new(2, 2, &[0, 1, 2], &[0, 1], &[big(10).unwrap(), big(20).unwrap()], &[q(0, 1), q(0, 1)], &zero, &none, &none, &none, GIB, &|| false).unwrap();
    let at = |limit| exact_vertex(&p, &[B, B], &[L, L], limit, &|| false).map(|v| v.x);
    assert_eq!(at(598), Ok(vec![q(0, 1); 2]));
    assert_eq!(at(597), Err(ExactError::TooLarge { bytes: 598, limit: 597 }));
}

fn p_bytes(p: &ExactProblem) -> usize {
    match exact_vertex(p, &[L, B, U, U, B], &[U, L, B], 0, &|| false) {
        Err(ExactError::TooLarge { bytes, .. }) => bytes,
        r => panic!("{r:?}"),
    }
}
