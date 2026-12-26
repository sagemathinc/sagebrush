//! The findings of the fourth round of reviews: independent rows whose elements add up to 0, zero rows behind dependent ones, and
//! iterates that leave the range of the doubles in the given units. Which rows are independent is seen from their zeros or
//! was decided by exact elimination; the indices are positions in the lists below.
mod common;
use common::*;
use nu_cone_sdp_ipm::*;

/// C = I, b = 0, the rows as diagonals of a `Diag` or `Dense` block: the refusal, if there is one
fn refused(dense: bool, a: &[Vec<f64>]) -> Option<(usize, f64)> {
    let n = a[0].len();
    let mut items: Vec<Item> = (0..n).map(|j| (0, 0, j, j, 1.0)).collect();
    for (k, r) in a.iter().enumerate() {
        items.extend(r.iter().enumerate().filter(|(_, v)| **v != 0.0).map(|(j, &v)| (k + 1, 0, j, j, v)));
    }
    let d = data(&[(n, !dense)], &vec![0.0; a.len()], &items);
    match solve(&problem(&d), &Options { max_iterations: 0, ..Options::default() }, &|| false) {
        Ok(_) => None,
        Err(Error::Dependent { index, distance }) => Some((index, distance)),
        Err(e) => panic!("{e}"),
    }
}

/// m rows, row i holds `d` from column i on
fn differences(m: usize, d: &[f64]) -> Vec<Vec<f64>> {
    (0..m).map(|i| (0..m + d.len() - 1).map(|j| if j >= i && j < i + d.len() { d[j - i] } else { 0.0 }).collect()).collect()
}

#[test]
fn independent_rows_with_sums_0_are_accepted() {
    for dense in [false, true] {
        for n in [100_000.0, 1_048_576.0] {
            // the last row has the only element in its last column
            let a = vec![vec![n, -n, 0.0, 0.0], vec![n + 1.0, -n, -1.0, 0.0], vec![0.0, 0.0, 1.0, -1.0]];
            assert_eq!(refused(dense, &a[..2]), None, "{n}");
            assert_eq!(refused(dense, &a), None, "{n}");
            // dependent rows with sums 0 are still refused: A4 = A2 - A1
            let mut b = a.clone();
            b.push(vec![1.0, 0.0, -1.0, 0.0]);
            assert_eq!(refused(dense, &b), Some((4, 0.0)), "{n}");
        }
    }
    // k-th differences: each row has a column that no earlier one has
    let (third, fourth) = ([1.0, -3.0, 3.0, -1.0], [1.0, -4.0, 6.0, -4.0, 1.0]);
    for (m, d) in [(120, &third[..]), (60, &fourth[..]), (120, &fourth[..])] {
        let mut a = differences(m, d);
        assert_eq!(refused(false, &a), None, "{m} {d:?}");
        // the first dependent row is found behind them: the sum of rows 1 and 3
        a.push(a[0].iter().zip(&a[2]).map(|(p, q)| p + q).collect());
        assert_eq!(refused(false, &a), Some((m + 1, 0.0)), "{m} {d:?}");
    }
}

#[test]
fn zero_rows_are_refused_in_their_turn() {
    let (one, two, three) = (vec![1.0, 1.0, 0.0], vec![2.0, 2.0, 0.0], vec![0.0, 1.0, 1.0]);
    let near = vec![1.0, 1.0, 1e-10];
    let zero = vec![0.0; 3];
    for dense in [false, true] {
        for (a, want) in [
            (vec![&one, &two, &zero], 2),
            (vec![&one, &two, &zero, &zero, &three], 2),
            (vec![&one, &three, &zero, &two], 3),
            (vec![&one, &zero, &two], 2),
            (vec![&zero, &one, &two], 1),
            (vec![&zero], 1),
        ] {
            assert_eq!(refused(dense, &a.iter().map(|r| r.to_vec()).collect::<Vec<_>>()), Some((want, 0.0)), "{a:?}");
        }
        // a nearly dependent row before the zero row: 1e-10 / sqrt 2
        let got = refused(dense, &[one.clone(), near.clone(), zero.clone()]);
        assert!(got.is_some_and(|(i, d)| i == 2 && (d * 2f64.sqrt() / 1e-10 - 1.0).abs() < 1e-9), "{got:?}");
    }
}

/// X, y, S and all numbers reported are finite, and X and S (here diagonal) positive definite
fn sound(d: &Data, tolerance: f64) -> Solution {
    let p = problem(d);
    let s = solve(&p, &Options { tolerance, ..Options::default() }, &|| false).unwrap();
    assert!(s.x.iter().chain(&s.s).flatten().all(|v| *v > 0.0 && v.is_finite()), "{:?}: {:?} {:?}", s.status, s.x, s.s);
    assert!(s.y.iter().chain(&s.measures.dimacs).chain(&[s.primal_objective, s.dual_objective]).all(|v| v.is_finite()), "{s:?}");
    assert!(lower_bound(&p, &s.y, &vec![1.0; p.blocks().len()], &|| false).is_ok());
    s
}

#[test]
fn what_is_returned_is_finite_and_definite() {
    // elements (matrix, position, value) of diagonal problems. In the first X33 occurs neither in a constraint nor in C and
    // grew beyond the doubles; then an X, a y with an S that became infinite, and three S that became 0
    type Case<'a> = (f64, &'a [f64], &'a [(usize, usize, f64)]);
    let cases: [Case; 7] = [
        (1e-2, &[0.0, 2.0000000000000004e94], &[(0, 0, -2e53), (0, 1, 2e-4), (0, 2, 0.0), (1, 0, -9.999999999999998e-67), (1, 1, -1e26), (2, 0, 1e-93)]),
        (1e-8, &[-1e40, 0.0], &[(0, 0, 1.0000000000000001e-24), (0, 1, -1e-36), (1, 0, -1e-35), (2, 0, -10.0), (2, 2, -1e55)]),
        (1e-2, &[1e32, 0.0, -9.999999999999998e-76], &[(0, 0, -1e26), (0, 1, 1e23), (0, 2, 1e-44), (1, 0, 1e-96), (1, 1, 1e61), (1, 2, -1e5), (2, 0, -1e21), (2, 1, -1e15), (2, 2, 1.0000000000000002e95), (3, 0, 1e-21), (3, 2, -9.999999999999998e-88)]),
        (1e-12, &[1e-40, 0.0], &[(0, 1, -1.0000000000000001e-23), (1, 0, 1e-4), (1, 1, 1e-53), (2, 0, -1e48), (2, 1, 1e40)]),
        (1e-8, &[1e-36, 0.0], &[(0, 0, 9.999999999999998e-88), (1, 0, 9.999999999999998e-89), (2, 0, 9.999999999999999e-34), (2, 1, -1e24)]),
        (1e-2, &[-1e-14, 0.0], &[(0, 0, 1e-52), (1, 0, -1e-16), (1, 1, -1e10), (2, 0, -1.0000000000000001e49), (2, 1, 1e56)]),
        (1e-8, &[1e100], &[(0, 0, 1e100), (1, 0, 1e-100)]),
    ];
    for (tolerance, b, items) in cases {
        let n = items.iter().map(|i| i.1).max().unwrap() + 1;
        let d = data(&[(n, true)], b, &items.iter().map(|&(k, j, v)| (k, 0, j, j, v)).collect::<Vec<_>>());
        let s = sound(&d, tolerance);
        let start = solve(&problem(&d), &Options { tolerance, max_iterations: 0, ..Options::default() }, &|| false).unwrap();
        // the start is returned only in the last case: the others got further, though their last iterates can't be returned
        assert_eq!(s.x == start.x, b == [1e100], "{:?}", s.x);
    }
}
