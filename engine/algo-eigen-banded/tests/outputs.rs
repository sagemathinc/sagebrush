//! The outputs and refusals that tests/fixed.rs doesn't pin down, and the limits that SPEC.md states. Every number follows by hand from
//! the matrix, as said at the test, except those from `data` (check/gen_fixed.py, exact rational arithmetic).
mod data;
use sagebrush_la_banded::*;

const NC: Cancel = &no_cancel;

fn rel(got: f64, want: f64, tol: f64) {
    assert!((got - want).abs() <= tol * want.abs(), "{got:e}, expected {want:e}");
}
fn dense(m: usize, n: usize, a: &[f64]) -> BandMatrix {
    BandMatrix::from_dense(&MatView::col_major(a, m, n).unwrap()).unwrap()
}
fn t3(l: &[f64], d: &[f64], u: &[f64]) -> Tridiag {
    Tridiag::new(l.to_vec(), d.to_vec(), u.to_vec()).unwrap()
}
fn solved(f: &dyn Factor, b: &[f64], t: Trans) -> Vec<f64> {
    let mut x = b.to_vec();
    f.solve(&mut x, t, NC).unwrap();
    x
}

/// One column, a = 1: with a factorization of f instead of a, x after k corrections is 1 - (1 - 1/f)^(k+1), its backward error e/(2 - e), e = 1 - x.
#[test]
fn refinement_steps() {
    let one = dense(1, 1, &[1.0]);
    let r = |f: f64| solve_refined(&one, &BandLu::new(&dense(1, 1, &[f]), NC).unwrap(), &[1.0], Trans::No, NC).unwrap();
    // exact at once; errors 2^-20, 2^-40, 0; the limit of ten corrections; x = -1, then 3: no better, so the first is kept
    assert_eq!(r(1.0), Refined { x: vec![1.0], berr: vec![0.0], steps: vec![0] });
    assert_eq!(r(1.0 + 2f64.powi(-20)), Refined { x: vec![1.0], berr: vec![0.0], steps: vec![2] });
    let v = r(1.25);
    let e = 0.2f64.powi(11);
    assert_eq!(v.steps, [10]);
    rel(v.x[0], 1.0 - e, 1e-15);
    rel(v.berr[0], e / (2.0 - e), 1e-7);
    assert_eq!(r(-1.0), Refined { x: vec![-1.0], berr: vec![1.0], steps: vec![1] });
}

/// `LowRankLu` is the bordered system [B U; V' -I] with (b, 0): the same x and the same berr, bit for bit, and that berr is `backward_error`'s.
#[test]
fn low_rank_backward_error() {
    let b = dense(6, 6, &data::LOW_BB);
    let a = BorderedMatrix::new(b.clone(), 2, data::LOW_U.to_vec(), data::LOW_V.to_vec(), vec![-1.0, 0.0, 0.0, -1.0]).unwrap();
    let f = BorderedLu::new(&a, NC).unwrap();
    let g = LowRankLu::new(b, 2, data::LOW_U.to_vec(), data::LOW_V.to_vec(), NC).unwrap();
    for t in [Trans::No, Trans::Yes] {
        let r = g.solve_refined(&data::LOW_B, t, NC).unwrap();
        for c in 0..2 {
            let wide = [&data::LOW_B[6 * c..6 * c + 6], &[0.0; 2]].concat();
            let w = solve_refined(&a, &f, &wide, t, NC).unwrap();
            assert_eq!((&r.x[6 * c..6 * c + 6], r.berr[c], r.steps[c]), (&w.x[..6], w.berr[0], w.steps[0]));
            assert_eq!(r.berr[c], backward_error(&a, &w.x, &wide, t, NC).unwrap());
        }
    }
}

#[test]
fn a_raised_negative_pivot() {
    let a = BorderedMatrix::arrow(&[-1e-9], 1, vec![1.0], vec![1.0], vec![1.0]).unwrap();
    let f = BorderedLu::new(&a, NC).unwrap();
    assert_eq!(f.boosted(), 1);
    rel(f.small_rcond(), data::NEG_SMALL[0], 1e-13);
}

/// Rows first for the one, columns first for the other; the condition of the other scaling is 13 and 9 times larger.
#[test]
fn the_better_scaling() {
    for (rows, want) in [(data::ROWSFIRST, data::ROWSFIRST_RCOND), (data::COLSFIRST, data::COLSFIRST_RCOND)] {
        let a = CyclicBand::new(5, 1, 1, rows.to_vec()).unwrap();
        for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
            rel(CyclicLu::new(&a, m, NC).unwrap().rcond(), want[0], 1e-12);
        }
    }
}

#[test]
fn orders_zero_and_one() {
    let e = Tridiag::new(vec![], vec![], vec![]).unwrap();
    let f = TriLu::new(e.clone(), NC).unwrap();
    assert_eq!((rcond(&e, &f, false, NC), f.det().value()), (Ok(1.0), 1.0));
    assert_eq!(f.solve(&mut [1.0], Trans::No, NC), Err(Error::Shape("right-hand side for an empty matrix")));
    assert_eq!(solve_refined(&e, &f, &[], Trans::No, NC), Ok(Refined { x: vec![], berr: vec![], steps: vec![] }));
    let v = InverseBand { dl: vec![], d: vec![0.25], du: vec![], trace: 0.25 };
    assert_eq!(tridiag_inverse_band(&t3(&[], &[4.0], &[]), NC), Ok(v));
    assert_eq!(gather(&VecView::new(&[], 0, 9, -9).unwrap()).unwrap(), []);
}

/// Where an error says something is wrong: positions and numbers.
#[test]
fn places_in_errors() {
    // row 1, column 2 of a 2 by 3 array: position 1 + 2*2; of a dense 3 by 2 matrix (row 2, column 1): 2 + 1*3
    let mut ab = [0.0, 1.0, 1.0, 1.0, 1.0, 0.0];
    ab[3 + 2] = f64::NAN;
    let v = MatView::row_major(&ab, 2, 3).unwrap();
    assert_eq!(BandMatrix::from_lapack(3, 3, 0, 1, &v, Unused::Ignore), Err(Error::NonFinite { index: 5 }));
    let v = MatView::row_major(&ab, 3, 2).unwrap();
    assert_eq!(BandMatrix::from_dense(&v), Err(Error::NonFinite { index: 5 }));
    assert_eq!(BandMatrix::zeros(1, 1, 0, 0).unwrap().set(0, 0, f64::INFINITY), Err(Error::NonFinite { index: 0 }));
    let e = BorderedMatrix::arrow(&[1.0, f64::NAN], 0, vec![], vec![], vec![]).unwrap_err();
    assert_eq!(e, Error::NonFinite { index: 1 });
    // entry (1, 0) of the first lower block, (0, 1) of the last upper one
    let b = |l: Vec<f64>, u: Vec<f64>| BlockTri::new(1, 2, l, vec![1.0; 4], u, false).unwrap_err();
    assert_eq!(b(vec![0., 7., 0., 0.], vec![0.; 4]), Error::UnusedNonzero { row: 1, col: 0 });
    assert_eq!(b(vec![0.; 4], vec![0., 0., 7., 0.]), Error::UnusedNonzero { row: 0, col: 1 });
    // [1 1; 1 1]: the second pivot
    assert_eq!(ToeplitzTri::new(2, 1.0, 1.0, 1.0, NC).unwrap_err(), Error::ZeroPivot { index: 1 });
    let s = |x: &[f64]| SymBand::from_lapack(2, 1, &MatView::col_major(x, 2, 2).unwrap(), Uplo::Lower, Unused::Ignore).unwrap();
    assert_eq!(BandChol::new(&s(&[1., 1., 1., 0.]), NC).unwrap_err(), Error::NotPositiveDefinite { index: 1 });
    assert_eq!(BandChol::new(&s(&[0., 0., 1., 0.]), NC).unwrap_err(), Error::NotPositiveDefinite { index: 0 });
    // rows (-1, 2 + d, -1), cyclic: the inverse is positive with row sums 1/d, so rcond = d/(4 + d); d = 8 eps gives 2 eps, below the limit 6 eps
    let a = CyclicBand::tridiagonal(&[-1.0; 6], &[2.0 + 8.0 * f64::EPSILON; 6], &[-1.0; 6]).unwrap();
    for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
        match CyclicLu::new(&a, m, NC).unwrap_err() {
            Error::IllConditioned { rcond } => assert!(rcond > f64::EPSILON && rcond < 4.0 * f64::EPSILON, "{rcond:e}"),
            e => panic!("{e:?}"),
        }
    }
}

#[test]
fn wrong_shapes() {
    let v = MatView::row_major(&[1.0; 4], 2, 2).unwrap();
    let twice = Err(Error::Shape("a diagonal is given twice"));
    assert_eq!(BandMatrix::from_dia(2, 2, &[0, 0], &v, Unused::Ignore), twice);
    assert_eq!(BandMatrix::from_matlab(2, 2, &[1, 1], &v, Unused::Ignore), twice);
    assert_eq!(scatter(&[1.0, 2.0], &mut [0.0; 3], 0, 0), Err(Error::Shape("stride 0 for output")));
    let b = AbdBlock { nrows: 1, ncols: 1, shift: 2, data: vec![1.0] };
    assert_eq!(AbdMatrix::new(vec![b]), Err(Error::Shape("shift larger than the number of columns of a block")));
    let (t, f) = (t3(&[0.0], &[1.0; 2], &[0.0]), BandLu::new(&dense(1, 1, &[1.0]), NC).unwrap());
    let other = Error::Shape("matrix and factorization have different orders");
    assert_eq!(solve_refined(&t, &f, &[1.0; 2], Trans::No, NC), Err(other));
    assert_eq!(rcond(&t, &f, false, NC), Err(other));
}

/// The text of every error, with its numbers.
#[test]
fn messages() {
    let all = [
        (Error::NonFinite { index: 3 }, "NaN or infinity at position 3 of the input"),
        (Error::Shape("two lengths differ"), "two lengths differ"),
        (Error::TooLarge, "too large"),
        (Error::UnusedNonzero { row: 1, col: 2 }, "nonzero number at [1, 2], a place the layout doesn't use: shifted diagonal?"),
        (Error::ZeroPivot { index: 4 }, "singular matrix: pivot 4 is zero"),
        (Error::NotPositiveDefinite { index: 5 }, "not positive definite: pivot 5"),
        (Error::NotDominant { row: 6 }, "elimination without pivoting refused: row 6 isn't diagonally dominant"),
        (Error::IllConditioned { rcond: 0.5 }, "singular to working precision, rcond = 5e-1"),
        (Error::SmallMatrix { rcond: 0.25 }, "the bordered system is singular, or its band part too close to it: small matrix rcond = 2.5e-1"),
        (Error::TooManyTinyPivots, "the band part has more tiny pivots than border columns"),
        (Error::SingularBlock { block: 7 }, "diagonal block 7 became singular"),
        (Error::Growth { growth: 8.0 }, "block elimination is unstable here, growth 8e0"),
        (Error::Structure { block: 9 }, "too few or too many equations up to block 9"),
        (Error::Overflow, "the result doesn't fit into a double"),
        (Error::Cancelled, "cancelled"),
    ];
    for (e, s) in all {
        assert_eq!(e.to_string(), s);
    }
}

/// SPEC.md, `BlockTriLu`: `growth()` is relative to the largest block. [W h I; 0 I] with W Wilkinson's matrix of order 64 and h = 1e13:
/// |U_1| = 64, |A| = h, growth inside W 2^63, together 64/h 2^63 < 2^26; the plain x has no digit left. `BandLu` turns h I into
/// h L^-1, whose largest entry is 2^62 h: growth 2^62.
#[test]
fn growth_hidden_by_a_large_block() {
    let (m, h) = (64, 1e13);
    let eye = |v: f64| (0..m * m).map(|k| if k % (m + 1) == 0 { v } else { 0.0 }).collect::<Vec<_>>();
    let w: Vec<f64> =
        (0..m * m).map(|k| (k % m, k / m)).map(|(i, j)| if i == j || j == m - 1 { 1.0 } else if i > j { -1.0 } else { 0.0 }).collect();
    let a = BlockTri::new(2, m, vec![0.0; 2 * m * m], [w, eye(1.0)].concat(), [eye(h), eye(0.0)].concat(), false).unwrap();
    let f = BlockTriLu::new(&a, NC).unwrap();
    rel(f.growth(), 64.0 / h * 2f64.powi(63), 1e-14);
    let b = a.to_band().unwrap();
    rel(BandLu::new(&b, NC).unwrap().growth(), 2f64.powi(62), 1e-14);
    let x: Vec<f64> = (0..2 * m).map(|i| if i < m { (i % 5) as f64 - 2.0 + ((i + 1) % 2) as f64 / 8.0 } else { 0.0 }).collect();
    let y = b.matvec(&x, Trans::No).unwrap();
    let err = |v: &[f64]| v.iter().zip(&x).fold(0.0f64, |m, (a, b)| m.max((a - b).abs()));
    assert!(err(&solved(&f, &y, Trans::No)) > 0.5);
    assert!(err(&solve_refined(&a, &f, &y, Trans::No, NC).unwrap().x) < 1e-14);
}

/// SPEC.md, `BorderedLu`: ones above the diagonal of B and one in the corner make a permutation (condition 1), but every pivot of B is 0.
#[test]
fn a_good_matrix_the_border_method_refuses() {
    let n = 4;
    let mut b = BandMatrix::zeros(n, n, 0, 1).unwrap();
    let mut whole = vec![0.0; 25];
    for i in 0..n {
        if i + 1 < n {
            b.set(i, i + 1, 1.0).unwrap();
        }
        whole[i + (i + 1) * 5] = 1.0;
    }
    whole[4] = 1.0;
    let a = BorderedMatrix::new(b, 1, vec![0., 0., 0., 1.], vec![1., 0., 0., 0.], vec![0.0]).unwrap();
    assert_eq!(BorderedLu::new(&a, NC).unwrap_err(), Error::TooManyTinyPivots);
    assert_eq!(solved(&BandLu::new(&dense(5, 5, &whole), NC).unwrap(), &[1., 2., 3., 4., 5.], Trans::No), [5., 1., 2., 3., 4.]);
}

/// SPEC.md, `AbdMatrix`: a block may not end before the one above it; zeros at its end help. [2 1 1; 0 3 0; 0 0 4] x = (7, 6, 8).
#[test]
fn almost_block_diagonal_shape() {
    let b = |ncols, data: &[f64]| AbdBlock { nrows: 1, ncols, shift: 1, data: data.to_vec() };
    let bad = AbdMatrix::new(vec![b(3, &[2., 1., 1.]), b(1, &[3.]), b(1, &[4.])]);
    assert_eq!(bad, Err(Error::Shape("a block ends before the one above it")));
    let good = AbdMatrix::new(vec![b(3, &[2., 1., 1.]), b(2, &[3., 0.]), b(1, &[4.])]).unwrap();
    assert_eq!(solved(&AbdLu::new(&good, NC).unwrap(), &[7., 6., 8.], Trans::No), [1.5, 2., 2.]);
}

/// SPEC.md, "Singular": at rounding level the functions differ, and only `rcond` tells.
#[test]
fn singular_to_rounding_level() {
    // [a a; b b] is dominant and exactly singular; b/a a is rounded, so the last pivot isn't 0
    let a = t3(&[2.8], &[0.30000000000000004, 2.8], &[0.30000000000000004]);
    let f = Thomas::new(a.clone(), NC).unwrap();
    assert_eq!(f.evidence(), Evidence::DominantByRows);
    assert!(solved(&f, &[1.0, 0.0], Trans::No)[0].abs() > 1e15);
    assert!(rcond(&a, &f, false, NC).unwrap() < 1e-16);
    // one function meets a zero pivot, the other doesn't
    let a = t3(&[-0.07500000000000001, -0.1], &[-0.22499999999999998, 0.0125, 0.042857142857142844], &[0.125, 0.0125]);
    assert_eq!(tridiag_inverse_band(&a, NC), Err(Error::ZeroPivot { index: 2 }));
    assert!(rcond(&a, &TriLu::new(a.clone(), NC).unwrap(), false, NC).unwrap() < 1e-16);
}

/// SPEC.md, "Storage": a matrix without columns keeps kl, one without rows keeps ku and stores ku + 1 numbers per column.
#[test]
fn empty_matrices() {
    let a = BandMatrix::zeros(100_000, 0, 99_999, 0).unwrap();
    assert_eq!((a.rows(), a.cols(), a.kl(), a.as_lapack().len()), (100_000, 0, 99_999, 0));
    assert_eq!(a.transpose(), Err(Error::TooLarge));
    let v = MatView::col_major(&[], 0, 1000).unwrap();
    assert_eq!(BandMatrix::from_dense(&v).unwrap().as_lapack().len(), 1000);
}
