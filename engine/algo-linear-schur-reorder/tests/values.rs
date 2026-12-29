//! Fixed expected values for every public function and every field of its result. Each has its origin beside it: a closed
//! form, or bench/values.py, which computes it with mpmath from the definitions (tests/common/fixed.rs holds its output).
//! Nothing here goes through check/.
#[path = "common/fixed.rs"]
mod fixed;
use fixed::*;
use schur_reorder::*;
use std::cell::Cell;

const U: f64 = f64::EPSILON / 2.0;
const H: f64 = std::f64::consts::FRAC_1_SQRT_2;

fn rows<const N: usize>(a: [[f64; N]; N]) -> Vec<f64> {
    (0..N * N).map(|i| a[i % N][i / N]).collect()
}
fn z(re: f64, im: f64) -> C64 {
    C64::new(re, im)
}
fn near(a: &[f64], b: &[f64], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (a - b).abs() <= tol), "{a:?} is not {b:?}");
}
fn near_z(a: &[C64], b: &[(f64, f64)], tol: f64) {
    assert!(a.len() == b.len() && a.iter().zip(b).all(|(a, b)| (*a - z(b.0, b.1)).abs() <= tol), "{a:?} is not {b:?}");
}
fn eye(n: usize) -> Vec<f64> {
    (0..n * n).map(|i| (i % (n + 1) == 0) as u8 as f64).collect()
}
/// x 2^e, exact unless the result is subnormal
fn scaled(x: f64, e: i32) -> f64 {
    x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}
/// The forms of bench/values.py.
fn real() -> Vec<f64> {
    rows([[1.0, 2.0, -1.0, 3.0], [0.0, 3.0, 1.0, -2.0], [0.0, 0.0, -2.0, 4.0], [0.0, 0.0, 0.0, 5.0]])
}
fn complex() -> Vec<C64> {
    let o = C64::ZERO;
    vec![z(1.0, 1.0), o, o, z(2.0, -1.0), z(-1.0, 2.0), o, z(0.0, 3.0), z(1.0, 1.0), z(2.0, -2.0)]
}
const REAL_KEYS: [f64; 4] = [1.0, 0.0, 2.0, 2.0];

/// Eigenvalues by hand: 3 +- i sqrt 6 from [3 2; -3 3]; 3 +- 2i from [4 -5; 1 2]; of [1 2; 3 4] (5 -+ sqrt 33) / 2.
#[test]
fn ordeig_values() {
    let t = rows([[7.0, 1.0, 1.0, 1.0, 1.0], [0.0, 3.0, 2.0, 1.0, 1.0], [0.0, -3.0, 3.0, 1.0, 1.0], [0.0, 0.0, 0.0, 4.0, -5.0], [0.0, 0.0, 0.0, 1.0, 2.0]]);
    let w = ordeig(&t, 5).unwrap();
    near_z(&w, &[(7.0, 0.0), (3.0, 6f64.sqrt()), (3.0, -6f64.sqrt()), (3.0, 2.0), (3.0, -2.0)], 1e-15);
    let r = 33f64.sqrt();
    near_z(&ordeig(&[1.0, 3.0, 2.0, 4.0], 2).unwrap(), &[((5.0 - r) / 2.0, 0.0), ((5.0 + r) / 2.0, 0.0)], 2e-15);
    assert_eq!(ordeig(&complex(), 3).unwrap(), [z(1.0, 1.0), z(-1.0, 2.0), z(2.0, -2.0)]);
}

/// Every field of a real result: fixed.rs. (The signs are those of SPEC.md, Conventions 4.)
#[test]
fn ordschur_real() {
    let h = 0.5;
    let q0 = rows([[h, h, h, h], [h, h, -h, -h], [h, -h, h, -h], [h, -h, -h, h]]);
    let x = ordschur_clusters(&real(), Some(&q0), 4, &REAL_KEYS, &never).unwrap();
    near(&x.t, &REAL_T, 4e-15);
    near(&x.q, &REAL_Q, 1e-15);
    assert_eq!(x.w, [z(-2.0, 0.0), z(5.0, 0.0), z(1.0, 0.0), z(3.0, 0.0)]);
    assert_eq!((x.n, x.m, x.from, x.moved), (4, 2, vec![2, 3, 0, 1], 0.0));
    assert!(x.backward_error < 10.0 * U && x.orthogonality < 10.0 * U);
    // the same exchanges by a selection
    let y = ordschur(&real(), Some(&q0), 4, &[false, false, true, true], &never).unwrap();
    assert_eq!((y.m, y.from, y.w), (2, vec![2, 3, 0, 1], x.w));
    near(&y.t, &REAL_T, 4e-15);
    near(&y.q, &REAL_Q, 1e-15);
    // without Q the result is W itself: Q0 W = Q', and Q0 is its own inverse
    let w = ordschur(&real(), None, 4, &[false, false, true, true], &never).unwrap().q;
    let back: Vec<f64> = (0..16).map(|i| (0..4).map(|k| q0[i % 4 + 4 * k] * w[k + 4 * (i / 4)]).sum()).collect();
    near(&back, &REAL_Q, 1e-15);
}

#[test]
fn ordschur_complex() {
    let x = ordschur_clusters(&complex(), None, 3, &[0.0, 1.0, 2.0], &never).unwrap();
    near_z(&x.t, &COMPLEX_T, 3e-15);
    near_z(&x.q, &COMPLEX_Q, 1e-15);
    assert_eq!(x.w, [z(2.0, -2.0), z(-1.0, 2.0), z(1.0, 1.0)]);
    assert_eq!((x.n, x.m, x.from, x.moved), (3, 1, vec![2, 1, 0], 0.0));
    assert!(x.backward_error < 10.0 * U && x.orthogonality < 10.0 * U);
    // [i, 3 + 4i; 0, 12 + i] by hand: 12 first, along (5, 12 (3 - 4i) / 5) / 13
    let x = ordschur(&[z(0.0, 1.0), C64::ZERO, z(3.0, 4.0), z(12.0, 1.0)], None, 2, &[false, true], &never).unwrap();
    assert_eq!((x.t, x.m, x.from), (vec![z(12.0, 1.0), C64::ZERO, z(3.0, 4.0), z(0.0, 1.0)], 1, vec![1, 0]));
    near_z(&x.q, &[(5.0 / 13.0, 0.0), (36.0 / 65.0, -48.0 / 65.0), (-36.0 / 65.0, -48.0 / 65.0), (5.0 / 13.0, 0.0)], 3e-16);
}

/// Pairs: what doesn't depend on signs, nor on which of b and c is the larger one.
#[test]
fn ordschur_pairs() {
    let p = rows([[1.0, 3.0, 1.0], [-2.0, 1.0, 2.0], [0.0, 0.0, 4.0]]);
    let x = ordschur(&p, None, 3, &[false, false, true], &never).unwrap();
    assert_eq!((x.m, &x.from[..], x.t[0], x.t[1], x.t[2]), (1, &[2, 0, 1][..], 4.0, 0.0, 0.0));
    near_z(&x.w, &[(4.0, 0.0), (1.0, 6f64.sqrt()), (1.0, -6f64.sqrt())], 3e-15);
    near(&[0, 1, 2].map(|i| x.q[i].abs()), &PAIR_FIRST, 1e-15);
    let mut b = [x.t[7].abs(), x.t[5].abs()];
    b.sort_by(f64::total_cmp);
    near(&b, &PAIR_BLOCK, 3e-15);
    near(&[x.t[3].hypot(x.t[6])], &[PAIR_ROW], 3e-15);
    assert!(x.t[4] == x.t[8] && x.t[5] * x.t[7] < 0.0 && x.moved < 10.0 * U);
    let d = rows([[1.0, 4.0, 1.0, 2.0], [-1.0, 1.0, 3.0, -1.0], [0.0, 0.0, -1.0, 1.0], [0.0, 0.0, -3.0, -1.0]]);
    for select in [[false, false, true, true], [false, false, false, true]] {
        let x = ordschur(&d, None, 4, &select, &never).unwrap();
        assert_eq!((x.m, &x.from[..]), (2, &[2, 3, 0, 1][..]));
        let r = 3f64.sqrt();
        near_z(&x.w, &[(-1.0, r), (-1.0, -r), (1.0, 2.0), (1.0, -2.0)], 3e-15);
        let p: Vec<f64> = (0..16).map(|i| x.q[i % 4] * x.q[i / 4] + x.q[4 + i % 4] * x.q[4 + i / 4]).collect();
        near(&p, &PAIRS_PROJECTOR, 1e-15);
    }
}

/// `backward_error`, `moved` and the fields of `Inaccurate`: near 2^-1030 the entries of T' are rounded to multiples of
/// 2^-1074, and this error, which fixed.rs has, is far above all others.
#[test]
fn errors_have_their_size() {
    let small = |x: &[f64], e: i32| x.iter().map(|x| scaled(*x, e)).collect::<Vec<f64>>();
    let small_z = |e: i32| complex().iter().map(|x| z(scaled(x.re, e), scaled(x.im, e))).collect::<Vec<C64>>();
    let x = ordschur_clusters(&small(&real(), -1033), None, 4, &REAL_KEYS, &never).unwrap();
    near(&[x.backward_error], &[REAL_SMALL_ERROR], 1e-15);
    let x = ordschur_clusters(&small_z(-1031), None, 3, &[0.0, 1.0, 2.0], &never).unwrap();
    near(&[x.backward_error], &[COMPLEX_SMALL_ERROR], 1e-15);
    let p = small(&rows([[1.0, 3.0, 1.0], [-2.0, 1.0, 2.0], [0.0, 0.0, 4.0]]), -1032);
    let x = ordschur(&p, None, 3, &[false, false, true], &never).unwrap();
    near(&[x.backward_error, x.moved], &[PAIR_SMALL_ERROR, PAIR_SMALL_MOVED], 1e-15);
    for (e, want) in [
        (ordschur_clusters(&small(&real(), -1041), None, 4, &REAL_KEYS, &never).map(|_| ()), REAL_TINY_ERROR),
        (ordschur_clusters(&small_z(-1039), None, 3, &[0.0, 1.0, 2.0], &never).map(|_| ()), COMPLEX_TINY_ERROR),
    ] {
        match e {
            Err(Error::Inaccurate { backward_error, orthogonality }) => {
                near(&[backward_error], &[want], 1e-15);
                assert!(orthogonality < 10.0 * U);
            }
            e => panic!("{e:?}"),
        }
    }
}

/// `orthogonality`: for Q = [1 d; 0 1] it is |d| sqrt(2 + d^2), here with d = 2^-47. Nothing is exchanged. Above the limit
/// of 200 u the same number comes with `NotUnitary`.
#[test]
fn orthogonality_has_its_size() {
    let t = [1.0, 0.0, 5.0, 2.0];
    let d = 2f64.powi(-47);
    let x = ordschur(&t, Some(&[1.0, 0.0, d, 1.0]), 2, &[true, false], &never).unwrap();
    near(&[x.orthogonality], &[d * 2f64.sqrt()], 1e-20);
    assert_eq!((x.backward_error, x.moved, x.t, x.q), (0.0, 0.0, t.to_vec(), vec![1.0, 0.0, d, 1.0]));
    let one = C64::ONE;
    let x = ordschur(&t.map(|x| z(x, 0.0)), Some(&[one, C64::ZERO, z(0.0, d), one]), 2, &[true, false], &never).unwrap();
    near(&[x.orthogonality], &[d * 2f64.sqrt()], 1e-20);
    match ordschur(&t, Some(&[1.0, 0.0, 1e-3, 1.0]), 2, &[true, false], &never) {
        Err(Error::NotUnitary(x)) => near(&[x], &[1e-3 * (2.0f64 + 1e-6).sqrt()], 1e-17),
        x => panic!("{x:?}"),
    }
}

/// Full matrices. For an upper triangular one the decomposition is the matrix itself, so the result is that of `ordschur`.
/// V diag(-1, 2, 3) V^-1 has the eigenvector (1, 0, 1) for -1.
#[test]
fn schur_sorted_values() {
    let x = schur_sorted(&real(), 4, &|w| w.re == -2.0 || w.re == 5.0, &never).unwrap();
    assert_eq!((x.n, x.m, &x.from[..], x.moved), (4, 2, &[2, 3, 0, 1][..], 0.0));
    near(&x.t.iter().map(|x| x.abs()).collect::<Vec<_>>(), &REAL_T.map(f64::abs), 4e-15);
    assert_eq!(x.w, [z(-2.0, 0.0), z(5.0, 0.0), z(1.0, 0.0), z(3.0, 0.0)]);
    let x = schur_sorted(&FULL, 3, &|w| w.re < 0.0, &never).unwrap();
    assert_eq!(x.m, 1);
    near(&[x.w[0].re, x.w[1].re + x.w[2].re, x.w[1].re * x.w[2].re], &[-1.0, 5.0, 6.0], 2e-14);
    near(&[0, 1, 2].map(|i| x.q[i].abs()), &[H, 0.0, H], 2e-15);
    near(&[x.t[3].hypot(x.t[6]).hypot(x.t[7])], &[FULL_REST], 1e-14);
    assert!(x.orthogonality < 30.0 * U && x.backward_error < 30.0 * U);
    let a: Vec<C64> = FULL.iter().map(|x| z(0.0, *x)).collect();
    let y = schur_sorted(&a, 3, &|w| w.im < 0.0, &never).unwrap();
    assert_eq!(y.m, 1);
    near_z(&y.w[..1], &[(0.0, -1.0)], 1e-14);
    near(&[0, 1, 2].map(|i| y.q[i].abs()), &[H, 0.0, H], 2e-15);
    near(&[y.t[3].abs().hypot(y.t[6].abs()).hypot(y.t[7].abs())], &[FULL_REST], 1e-14);
    // backward_error is that of A: the same small matrix as for `errors_have_their_size`
    let a: Vec<f64> = real().iter().map(|x| scaled(*x, -1033)).collect();
    let s = 2f64.powi(-1000) * 2f64.powi(-33);
    let x = schur_sorted(&a, 4, &|w| w.re == -2.0 * s || w.re == 5.0 * s, &never).unwrap();
    near(&[x.backward_error], &[REAL_SMALL_ERROR], 1e-15);
}

/// `ConditionLost` names the first eigenvalue on the wrong side. The condition is asked for 1, 2, 3 in this order when it
/// selects 3, so the new order is 3, 1, 2; afterwards it holds for the numbers in the list. The position is that in T'.
#[test]
fn condition_lost_position() {
    let a = rows([[1.0, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 0.0, 3.0]]);
    for (late, position) in [(vec![3.0, 2.0], 2), (vec![], 0), (vec![1.0, 2.0, 3.0], 1)] {
        let calls = Cell::new(0);
        let f = |w: C64| {
            calls.set(calls.get() + 1);
            if calls.get() <= 3 { w.re == 3.0 } else { late.contains(&w.re) }
        };
        assert_eq!(schur_sorted(&a, 3, &f, &never).map(|_| ()), Err(Error::ConditionLost(position)));
    }
}

/// s, sep and norm: fixed.rs; the means by hand. The estimate of sep is exact for these forms.
#[test]
fn cluster_condition_values() {
    let c = cluster_condition(&real(), 4, 3, &never).unwrap();
    near(&[c.s, c.sep, c.norm], &REAL_CONDITION, 1e-14);
    near_z(&[c.mean], &[(2.0 / 3.0, 0.0)], 1e-15);
    assert_eq!(cluster_condition(&real(), 4, 2, &never).unwrap().mean, z(2.0, 0.0));
    let d = rows([[1.0, 4.0, 1.0, 2.0], [-1.0, 1.0, 3.0, -1.0], [0.0, 0.0, -1.0, 1.0], [0.0, 0.0, -3.0, -1.0]]);
    let c = cluster_condition(&d, 4, 2, &never).unwrap();
    near(&[c.s, c.sep, c.norm], &PAIRS_CONDITION, 1e-14);
    assert_eq!(c.mean, z(1.0, 0.0));
    let c = cluster_condition(&complex(), 3, 1, &never).unwrap();
    near(&[c.s, c.sep, c.norm], &COMPLEX_CONDITION, 1e-14);
    assert_eq!(c.mean, z(1.0, 1.0));
    let c = cluster_condition(&complex(), 3, 2, &never).unwrap();
    near_z(&[c.mean], &[(0.0, 1.5)], 1e-15);
    // the whole form: s = 1 and sep = ||T||_1, the third column 3 + sqrt 2 + sqrt 8
    let c = cluster_condition(&complex(), 3, 3, &never).unwrap();
    near(&[c.s, c.sep, c.norm], &[1.0, 3.0 + 18f64.sqrt(), 3.0 + 18f64.sqrt()], 1e-14);
    near_z(&[c.mean], &[(2.0 / 3.0, 1.0 / 3.0)], 1e-15);
}

/// The complex form of [1 3; -2 1]: eigenvalues 1 +- i sqrt 6, and |t12| = |b + c| = 1, since ||T||_F stays:
/// 9 + 4 = 6 + 6 + |t12|^2.
#[test]
fn complex_form_of_a_pair() {
    let (t, q) = rsf2csf(&[1.0, -2.0, 3.0, 1.0], &eye(2), 2).unwrap();
    let mut im = [t[0].im, t[3].im];
    im.sort_by(f64::total_cmp);
    near(&im, &[-6f64.sqrt(), 6f64.sqrt()], 2e-15);
    near(&[t[0].re, t[3].re, t[1].abs(), t[2].abs()], &[1.0, 1.0, 0.0, 1.0], 2e-15);
    // the unit eigenvectors of the first matrix are (3, +-i sqrt 6) / sqrt 15
    near(&[q[0].abs(), q[1].abs()], &[0.6f64.sqrt(), 0.4f64.sqrt()], 1e-15);
}

/// The arithmetic of the two number types that the public traits offer.
#[test]
fn numbers() {
    let a = z(3.0, 4.0);
    assert_eq!((a.size(), a.over(z(0.0, 2.0)), a.root(), Num::conj(a), a.round(), a.scaled(-1)), (5.0, z(2.0, -1.5), z(2.0, 1.0), z(3.0, -4.0), 3.0, z(1.5, 2.0)));
    assert_eq!((<C64 as Num>::of(2.0), <C64 as Scalar>::new(1.0, 2.0), Scalar::parts(a), <C64 as Scalar>::COMPLEX), (z(2.0, 0.0), z(1.0, 2.0), (3.0, 4.0), true));
    let x = -9.0f64;
    assert_eq!((x.size(), x.over(2.0), 9.0f64.root(), Num::conj(x), Num::round(2.5f64), x.scaled(3)), (9.0, -4.5, 3.0, -9.0, 2.5, -72.0));
    assert_eq!((<f64 as Num>::of(2.0), <f64 as Scalar>::new(1.0, 2.0), Scalar::parts(x), <f64 as Scalar>::COMPLEX), (2.0, 1.0, (-9.0, 0.0), false));
    assert!(!never());
}

/// What the errors say.
#[test]
fn messages() {
    for (e, text) in [
        (Error::TooLarge, "the matrix is too large"),
        (Error::BadLength("T must have n^2 entries"), "wrong length: T must have n^2 entries"),
        (Error::NonFinite, "the input must not contain infs or NaNs"),
        (Error::NotSchur { row: 2, column: 1 }, "T is not a Schur form: nonzero entry in row 2, column 1 (from 0)"),
        (Error::NotUnitary(0.5), "the Schur vectors are not orthonormal: the norm of Q^H Q - I is 5e-1 (without a Q given, they are those of the Schur decomposition)"),
        (Error::CutsBlock, "the leading part doesn't end between two diagonal blocks"),
        (Error::Refused { row: 3, left: 0.5 }, "the diagonal blocks at row 3 (from 0) can't be exchanged with a small backward error"),
        (Error::Inaccurate { backward_error: 0.5, orthogonality: 0.25 }, "the reordered form is inaccurate: backward error 5e-1, orthogonality 2.5e-1 (which a Q given near its own limit can cause)"),
        (Error::ConditionLost(3), "after reordering, the eigenvalue at position 3 (from 0) no longer agrees with the sort condition"),
        (Error::Overflow, "the result has numbers beyond the range of doubles"),
        (Error::Cancelled, "cancelled"),
    ] {
        assert_eq!(e.to_string(), text);
    }
}

/// `Refused`: the place, and what the last attempt leaves (fixed.rs). A replaced pivot makes it, so it is far above rounding.
#[test]
fn refused_left() {
    #[rustfmt::skip]
    let t = [1.579850771307889, -2.0507253020882444e39, 0.0, 0.0, 9.028392135812485e-51, 1.579850771307889, 0.0, 0.0,
        -1.3693465440419616e38, 3.08057160334748e-43, 1.5798507713078893, -1.5511437242927795e-37,
        3.1305142864504573e-48, -8.736366477266253e-31, 1.1936193854974149e26, 1.5798507713078893];
    match ordschur(&t, None, 4, &[false, false, true, true], &never) {
        Err(Error::Refused { row: 0, left }) => near(&[left], &[REFUSED_LEFT], 1e-14),
        x => panic!("{x:?}"),
    }
}

/// Above 256 rows the two norms are put together from several bands. Two copies of the real form of fixed.rs at both ends of
/// a zero matrix, each ordered in itself, have the same relative error as one. Q with d in two places: sqrt(4 d^2 + 2 d^4).
#[test]
fn norms_over_two_bands() {
    let n = 300;
    let mut t = vec![0.0; n * n];
    let mut keys = vec![5.0; n];
    for (at, key) in [(0, 10.0), (n - 4, 0.0)] {
        for (i, x) in real().iter().enumerate() {
            t[at + i % 4 + (at + i / 4) * n] = scaled(*x, -1033);
        }
        (0..4).for_each(|i| keys[at + i] = key + REAL_KEYS[i]);
    }
    let x = ordschur_clusters(&t, None, n, &keys, &never).unwrap();
    assert_eq!((&x.from[..4], &x.from[n - 4..], x.m), (&[2, 3, 0, 1][..], &[n - 2, n - 1, n - 4, n - 3][..], 2));
    near(&[x.backward_error], &[REAL_SMALL_ERROR], 1e-15);
    let d = 2f64.powi(-47);
    let mut q = eye(n);
    (q[n], q[n * n - 2]) = (d, d);
    let x = ordschur(&vec![0.0; n * n], Some(&q), n, &vec![true; n], &never).unwrap();
    near(&[x.orthogonality], &[2.0 * d], 1e-20);
}

/// A complex Q0, here a permutation with phases: Q' = Q0 W has the rows of W, the first two exchanged and turned by i and -i.
#[test]
fn ordschur_complex_with_q() {
    let o = C64::ZERO;
    let q0 = [o, z(0.0, 1.0), o, z(0.0, -1.0), o, o, o, o, C64::ONE];
    let x = ordschur_clusters(&complex(), Some(&q0), 3, &[0.0, 1.0, 2.0], &never).unwrap();
    let w = COMPLEX_Q;
    let want: Vec<(f64, f64)> = (0..3).flat_map(|c| [(w[3 * c + 1].1, -w[3 * c + 1].0), (-w[3 * c].1, w[3 * c].0), w[3 * c + 2]]).collect();
    near_z(&x.q, &want, 1e-15);
    near_z(&x.t, &COMPLEX_T, 3e-15);
}

/// The real part of a pair is half the trace, here 71/128: the rounding errors of the two diagonal entries cancel in the mean,
/// and one entry alone is off by 1.58 u times the largest entry.
#[test]
fn mean_of_a_pair() {
    let w = ordeig(&[1.484375, -40.484375, 40.0, -0.375], 2).unwrap();
    near(&[w[0].re, w[1].re], &[71.0 / 128.0; 2], 1.2 * U * 40.484375);
}

/// A block that spans more than the range (SPEC.md, "Range"): 1e-200 counts as 0 beside -1e200, so the pair 0.5 +- 0.866 i is
/// given as 1 and 0, and `moved`, which starts from these two, is 0.
#[test]
fn a_pair_beyond_the_range_of_its_block() {
    let t = [0.0, -1e200, 1e-200, 1.0];
    assert_eq!(ordeig(&t, 2).unwrap(), [z(1.0, 0.0), z(0.0, 0.0)]);
    let x = ordschur(&t, None, 2, &[false, true], &never).unwrap();
    assert_eq!((x.m, x.w, x.moved), (1, vec![z(0.0, 0.0), z(1.0, 0.0)], 0.0));
    assert!(x.backward_error <= 2.0 * U);
}

/// Each region selects by its own border: the eigenvalues -1, 0, 1/2, 1, 2 of a diagonal matrix, which is its own Schur form.
#[test]
fn schur_sorted_by_region() {
    let d = [-1.0, 0.0, 0.5, 1.0, 2.0];
    let a: Vec<f64> = (0..25).map(|i| if i % 6 == 0 { d[i / 6] } else { 0.0 }).collect();
    for (g, from, m) in [
        (Region::LeftHalfPlane, [0, 1, 2, 3, 4], 1),
        (Region::RightHalfPlane, [1, 2, 3, 4, 0], 4),
        (Region::ClosedUnitDisk, [0, 1, 2, 3, 4], 4),
        (Region::OutsideClosedUnitDisk, [4, 0, 1, 2, 3], 1),
        (Region::OpenUnitDisk, [1, 2, 0, 3, 4], 2),
        (Region::OutsideOpenUnitDisk, [0, 3, 4, 1, 2], 3),
    ] {
        let x = schur_sorted(&a, 5, &|z| g.contains(z), &never).unwrap();
        assert_eq!((x.m, &x.from[..], x.w), (m, &from[..], from.map(|i| z(d[i], 0.0)).to_vec()), "{g:?}");
    }
}
