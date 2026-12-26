//! The small points written down when the pack was passed: each test shows what SPEC.md now says about one of them. The numbers
//! are closed forms or exact small computations given beside the test.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;
use std::cell::Cell;

#[test]
fn cancel_is_asked_with_many_blocks() {
    // K blocks of order 1: the work outside the iteration is about K m, with a question per A_i in the start and one per 64
    // blocks in each of the passes over C - A*(y)
    let (k, m) = (4096, 200);
    let items: Vec<Item> = (0..k).flat_map(|b| [(0, b, 0, 0, 1.0), (1 + b % m, b, 0, 0, 1.0)]).collect();
    let p = problem(&data(&vec![(1, true); k], &vec![1.0; m], &items));
    let calls = Cell::new(0usize);
    let run = |limit: usize| {
        calls.set(0);
        solve(&p, &Options { max_iterations: 0, ..Options::default() }, &|| { calls.set(calls.get() + 1); calls.get() > limit }).map(|s| s.status)
    };
    assert_eq!(run(usize::MAX), Ok(Status::IterationLimit));
    let all = calls.get();
    assert!(all >= m + 3 * k / 64, "{all}");
    for limit in [all / 4, all / 2, all - 1] {
        assert_eq!((run(limit), calls.get()), (Err(Error::Cancelled), limit + 1));
    }
}

#[test]
fn a_dependent_row_can_be_refused_at_an_earlier_index() {
    // A2 - A1 = (2^61 - 1) A3: only A3 is dependent, but modulo p = 2^61 - 1 already A2 = A1. The problem is refused, at A2
    let big = 2f64.powi(61);
    for diag in [true, false] {
        let rows = [(1, 0, 0, 0, 1.0), (1, 0, 1, 1, 1.0), (2, 0, 0, 0, 1.0), (2, 0, 1, 1, big), (3, 0, 1, 1, 1.0)];
        let go = |m: usize, items: &[Item]| solve(&problem(&data(&[(2, diag)], &[2.0, 1.0 + big, 1.0][..m], items)), &Options { max_iterations: 0, ..Options::default() }, &|| false).map(|s| s.status);
        assert_eq!(go(3, &rows), Err(Error::Dependent { index: 2, distance: 0.0 }));
        // without A3 the first two are found independent
        assert_eq!(go(2, &rows[..4]), Ok(Status::IterationLimit));
    }
}

#[test]
fn what_an_eigenvalue_bound_loses() {
    // about 1e-9 of the size of the eigenvalue
    let f = |a: &[f64], n| least_eigenvalue_bound(a, n, &|| false).unwrap();
    for v in [-1.0, 1.0, -7.0, 1e6, -3e-50] {
        let loss = (v - f(&[v], 1)) / v.abs();
        assert!(loss > 0.99e-9 && loss < 1.01e-9, "{v}: {loss:e}");
    }
    // [[0, 2], [2, 3]]: -1 and 4
    let loss = -1.0 - f(&[0.0, 2.0, 2.0, 3.0], 2);
    assert!(loss > 0.99e-9 && loss < 1.01e-9, "{loss:e}");
    // lower_bound inherits it: minimise -x, x = 96: with y = 0 and trace 96 the bound is -96 less 96e-9 for a dense block, and
    // exact but for the last digits for a diagonal one
    for (diag, least, most) in [(false, 0.99e-9, 1.01e-9), (true, 0.0, 1e-14)] {
        let p = problem(&data(&[(1, diag)], &[96.0], &[(0, 0, 0, 0, -1.0), (1, 0, 0, 0, 1.0)]));
        let b = lower_bound(&p, &[0.0], &[96.0], &|| false).unwrap().bound;
        assert!(-1.0 - b / 96.0 >= least && -1.0 - b / 96.0 <= most, "{b}");
    }
}

/// minimise x1 + x2 + x3, t x1 - x2 = t, x3 = 1, x >= 0: the optimum 2 is at (1, 0, 1)
fn thin(t: f64) -> Data {
    data(&[(3, true)], &[t, 1.0], &[(0, 0, 0, 0, 1.0), (0, 0, 1, 1, 1.0), (0, 0, 2, 2, 1.0), (1, 0, 0, 0, t), (1, 0, 1, 1, -1.0), (2, 0, 2, 2, 1.0)])
}

#[test]
fn a_value_that_is_too_low() {
    for t in [1e-5, 1e-7, 1e-9] {
        let s = solved(&thin(t));
        assert!(matches!(s.status, Status::Optimal | Status::IllPosed), "{t:e} {:?}", s.status);
        assert!((s.primal_objective - 2.0).abs() < 5e-8 && (s.dual_objective - 2.0).abs() < 5e-8, "{t:e} {} {}", s.primal_objective, s.dual_objective);
    }
    // A limit of the checker, not of the solver: it compares with a feasible y only, so it lets the value 1 at x = (0, 0, 1) pass,
    // which is off the constraint by 1e-9. Values that may be too low are found only by the tests that know the optimum
    let (x, y, s) = (vec![vec![0.0, 0.0, 1.0]], [0.0, 1.0 - 1e-10], vec![vec![1.0, 1.0, 1e-10]]);
    assert!(thin(1e-9).check_optimal(&x, &y, &s, 1e-8).is_ok() && thin(1e-9).check_value(1.0, &y, &[0.0, 0.0], 1e-8).is_ok());
    for t in [1e-7, 1e-5] {
        assert!(thin(t).check_optimal(&x, &y, &s, 1e-8).is_err());
    }
}

#[test]
fn a_feasible_problem_whose_y_are_all_large() {
    // minimise -x1, x1 / 10^9 + x2 = 1: x = (5e8, 1/2) and y = -2e9, S = (1, 2e9) are strictly feasible, the optimum is -1e9.
    // Every feasible y is at most -1e9, so X = (1, tiny) counts as a certificate; it never says "proved"
    let d = data(&[(2, true)], &[1.0], &[(0, 0, 0, 0, -1.0), (1, 0, 0, 0, 1e-9), (1, 0, 1, 1, 1.0)]);
    let s = solved(&d);
    assert!(d.dual_feasible(&[-2e9]));
    assert_eq!(s.status, Status::DualInfeasible);
    let Some(Certificate::Dual { x, shortfall }) = &s.certificate else { panic!() };
    // y feasible => |y a| >= 1 / shortfall; here |y| can be 1e9
    assert!((x[0][0] - 1.0).abs() < 1e-14 && *shortfall >= 0.999e-9 && *shortfall <= 1e-8, "{shortfall:e}");
}

#[test]
fn a_linear_program_with_a_thin_optimal_face() {
    // minimise sum c_i x_i, sum x_i = 1, the costs a permutation of 1..n: the value is 1
    let n = 3000;
    let items: Vec<Item> = (0..n).flat_map(|i| [(0, 0, i, i, 1.0 + (7919 * i % n) as f64), (1, 0, i, i, 1.0)]).collect();
    let s = solve(&problem(&data(&[(n, true)], &[1.0], &items)), &Options::default(), &|| false).unwrap();
    assert_eq!(s.status, Status::Optimal);
    assert!((s.primal_objective - 1.0).abs() < 3e-8 && (s.dual_objective - 1.0).abs() < 3e-8);
}
