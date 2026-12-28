//! The findings of the third round of reviews: which constraints are refused as dependent, and false certificates whose terms
//! cancel. The distances are exact values computed by `check/distance.py --fixed` (rationals, then 60 digits).
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

/// C = I, the rows as diagonals, b = A(I), which is then feasible
fn rows(dense: bool, a: &[&[f64]]) -> Data {
    let n = a[0].len();
    let mut items: Vec<Item> = (0..n).map(|j| (0, 0, j, j, 1.0)).collect();
    for (k, r) in a.iter().enumerate() {
        items.extend(r.iter().enumerate().filter(|(_, v)| **v != 0.0).map(|(j, &v)| (k + 1, 0, j, j, v)));
    }
    data(&[(n, !dense)], &a.iter().map(|r| r.iter().sum()).collect::<Vec<f64>>(), &items)
}

fn refused(d: &Data) -> Option<(usize, f64)> {
    match solve(&problem(d), &Options::default(), &|| false) {
        Ok(s) => {
            claim(d, &s).unwrap_or_else(|e| panic!("{:?}: {e}", s.status));
            None
        }
        Err(Error::Dependent { index, distance }) => Some((index, distance)),
        Err(e) => panic!("{e}"),
    }
}

#[test]
fn exactly_dependent_rows_are_refused() {
    for dense in [false, true] {
        // A3 = 3 A2 - 385 A1
        let a: [&[f64]; 3] = [&[-1.0, 3.0, -1.0], &[-128.0, 385.0, -128.0], &[1.0, 0.0, 1.0]];
        assert_eq!(refused(&rows(dense, &a)), Some((3, 0.0)));
        // the same with other right-hand sides: inconsistent
        let d = Data { b: vec![7.0, 899.0, 3.0], ..rows(dense, &a) };
        assert_eq!(refused(&d), Some((3, 0.0)));
        // A3 = A2 - A1, also with factors that are no powers of 2, and a row behind it
        for k in 1..=400 {
            let n = 250_000.0 * k as f64;
            assert_eq!(refused(&rows(dense, &[&[n, 0.0, 0.0], &[n, 1.0, 0.0], &[0.0, 1.0, 0.0]])), Some((3, 0.0)), "{n}");
        }
        assert_eq!(refused(&rows(dense, &[&[3.0, 0.0, 1.0], &[0.0, 1e-90, 0.0], &[3.0 * 4097.0, 0.0, 4097.0]])), Some((3, 0.0)));
        // four rows, each nearly in the span of those before it, then a combination of them
        let b = [6e7, 1.0, 5.0, 3.0];
        let all: [&[f64]; 5] = [&[b[0], 0.0, 0.0, 0.0, 0.0], &[b[0], b[1], 0.0, 0.0, 0.0], &[b[2], b[0], 1.0, 0.0, 0.0], &[b[3], 2.0, b[0], 1.0, 0.0], &[b[2] + b[3], b[0] + 2.0, b[0] + 1.0, 1.0, 0.0]];
        assert_eq!(refused(&rows(dense, &all)), Some((5, 0.0)));
        assert_eq!(refused(&rows(dense, &all[..4])), None);
    }
}

#[test]
fn independent_rows_far_from_the_span_are_accepted() {
    for dense in [false, true] {
        for a in [
            [&[1.0, 0.0, 0.0][..], &[1.0, 1e-6, 0.0], &[0.0, 1.0, 1e-3]],
            [&[1.0, 0.0, 0.0], &[1.0, 5e-8, 0.0], &[0.0, 1.0, 0.1]],
            [&[-3.0, -3.0, -1.0], &[-25165823.0, -25165824.0, -8388608.0], &[2.0, -1.0, 2.0]],
            [&[-3.0, -1.0, 0.0], &[-6291457.0, -2097152.0, 0.0], &[1048574.0, -262143.0, 1.0]],
            // the limit itself: at the distance 1.01e-9, behind a nearly parallel pair
            [&[3.0, 0.0, 0.0], &[6e7, 1.0, 0.0], &[0.0, 1.0, 1.01e-9]],
        ] {
            assert_eq!(refused(&rows(dense, &a)), None, "{a:?}");
        }
        for (n, t) in [(6e7, 0.5), (6e7, 0.1), (6e7, 0.3), (2e7, 0.1)] {
            assert_eq!(refused(&rows(dense, &[&[n, 0.0, 0.0, 0.0], &[n, 1.0, 0.0, 0.0], &[0.0, 1.0, t, 0.0]])), None);
        }
    }
}

#[test]
fn the_distance_is_right_behind_nearly_parallel_rows() {
    let near = |got: Option<(usize, f64)>, index, want: f64| assert!(got.is_some_and(|(i, d)| i == index && (d / want - 1.0).abs() < 1e-9), "{got:?} {want:e}");
    for dense in [false, true] {
        near(refused(&rows(dense, &[&[6e7, 0.0, 0.0], &[6e7, 1.0, 0.0], &[3.0, 1.0, 7e-10]])), 3, 2.2135943621178654e-10);
        near(refused(&rows(dense, &[&[3.0, 0.0, 0.0], &[6e7, 1.0, 0.0], &[0.0, 1.0, 9.9e-10]])), 3, 9.9e-10);
        let nested: [&[f64]; 4] = [&[6e7, 0.0, 0.0, 0.0], &[6e7, 1.0, 0.0, 0.0], &[5.0, 6e7, 1.0, 0.0], &[2.0, 3.0, 1.0, 5e-10]];
        near(refused(&rows(dense, &nested)), 4, 1.336306209562122e-10);
    }
    // off the diagonal: [[1, 1], [1, 0]], the same with 1 + 2^-27, and [[0, 1], [1, 4e-10]]
    let d = data(&[(2, false)], &[1.0; 3], &[(0, 0, 0, 0, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 0, 1, 1.0), (2, 0, 0, 0, 1.0), (2, 0, 0, 1, 1.0 + 0.5f64.powi(27)), (3, 0, 0, 1, 1.0), (3, 0, 1, 1, 4e-10)]);
    near(refused(&d), 3, 2.8284271247461902e-10);
}

#[test]
fn cancel_and_nearly_parallel_rows() {
    let d = rows(true, &[&[6e7, 0.0, 0.0, 0.0], &[6e7, 1.0, 0.0, 0.0], &[0.0, 1.0, 0.5, 0.0]]);
    let calls = std::cell::Cell::new(0u64);
    let run = |limit: u64| {
        calls.set(0);
        solve(&problem(&d), &Options { max_iterations: 0, ..Options::default() }, &|| { calls.set(calls.get() + 1); calls.get() > limit }).map(|s| s.status)
    };
    assert_eq!(run(u64::MAX), Ok(Status::IterationLimit));
    for k in 0..calls.get() {
        assert_eq!((run(k), calls.get()), (Err(Error::Cancelled), k + 1));
    }
}

#[test]
fn the_checker_refuses_certificates_whose_terms_cancel() {
    for dense in [false, true] {
        let x = |v: [f64; 3]| if dense { vec![vec![v[0], 0.0, 0.0, 0.0, v[1], 0.0, 0.0, 0.0, v[2]]] } else { vec![v.to_vec()] };
        // x1 = 1, x1 + x2 = 1 is feasible, b'y = 0
        let d = rows(dense, &[&[1.0, 0.0], &[1.0, 1.0]]);
        let d = Data { b: vec![1.0, 1.0], ..d };
        // x1 - x2 = 0, x3 = 1, C = diag(1, -1, 1): y = (1, 0) is feasible, <C, X> = 1e-9
        let e = Data { items: vec![(0, 0, 0, 0, 1.0), (0, 0, 1, 1, -1.0), (0, 0, 2, 2, 1.0), (1, 0, 0, 0, 1.0), (1, 0, 1, 1, -1.0), (2, 0, 2, 2, 1.0)], b: vec![0.0, 1.0], shape: vec![(3, !dense)] };
        for t in [1e10, 1e15, 1e16, 4e18] {
            assert!(d.check_primal_infeasible(&[t, -t], 0.0).unwrap_err().contains("b'y"));
            assert!(d.check_primal_infeasible(&[t, -t], 1e-9).is_err());
            assert!(e.check_dual_infeasible(&x([t, t, 1e-9]), 1e-8).unwrap_err().contains("<C,X>"));
        }
    }
    // C = [[1, -1], [-1, 1]] is psd, so y = 0 is feasible for X33 = 0; X has the eigenvalue -1/2
    let d = data(&[(3, false)], &[0.0], &[(0, 0, 0, 0, 1.0), (0, 0, 0, 1, -1.0), (0, 0, 1, 1, 1.0), (1, 0, 2, 2, 1.0)]);
    for t in [1.0, 1e10, 1e15] {
        assert!(d.check_dual_infeasible(&[vec![t, t + 0.5, 0.0, t + 0.5, t, 0.0, 0.0, 0.0, 0.0]], 1e-8).is_err(), "{t:e}");
    }
}
