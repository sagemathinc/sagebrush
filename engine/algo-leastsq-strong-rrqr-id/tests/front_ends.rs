//! scipy.linalg.interpolative: what SciPy 1.18.1 printed (tools/probe.py), and where we differ. tools/compare.py does thousands more.
mod common;
use common::*;
use strong_rrqr::front::*;
use strong_rrqr::*;

fn diag(d: &[f64]) -> Mat<f64> {
    mat(d.len(), d.len(), |i, j| if i == j { d[i] } else { 0.0 })
}
#[test]
fn as_scipy() {
    let a = diag(&[3.0, 2.0, 1.0]);
    // eps_or_k: k
    for (e, k) in [(0.0, 3), (0.999, 1), (1.0, 1), (1.5, 1), (2.0, 2), (3.0, 3), (0.4, 2)] {
        for rand in [None, Some(1)] {
            let d = scipy_interp_decomp(&a, e, rand, &never).unwrap();
            assert!(d.k == k && d.idx == [0, 1, 2] && d.t.rows() == k && d.t.cols() == 3 - k && d.t.data().iter().all(|x| *x == 0.0), "{e}");
        }
    }
    // the tolerance is relative to the longest column: equal doesn't count
    for (v, k) in [(0.05, 1), (0.0500001, 2), (0.0499999, 1)] {
        assert_eq!(scipy_interp_decomp(&diag(&[1.0, v]), 0.05, None, &never).unwrap().k, k);
        assert_eq!(scipy_estimate_rank(&diag(&[1.0, v]), 0.05, &never).unwrap(), k);
    }
    // so the error can be over eps ||A||_F: eight columns of 0.04 are left at eps = 0.05; our Tol(0.05) takes 6 more
    let b = diag(&[1.0, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04, 0.04]);
    let d = scipy_interp_decomp(&b, 0.05, None, &never).unwrap();
    assert!(d.k == 1 && d.error.rel > 0.11);
    let d = interp(&b, Pick::Tol(0.05), Options::default(), &never).unwrap();
    assert!(d.k == 8 && d.error.rel < 0.05);
    let w = Mat::from_row_major(2, 3, &[1.0, 2.0, 3.0, 3.0, 4.0, 9.0]).unwrap();
    let d = scipy_interp_decomp(&w, 2.0, None, &never).unwrap();
    assert_eq!(d.idx, [2, 1, 0]);
    assert!((d.t.data()[0] - 1.0 / 3.0).abs() < 1e-15 && d.t.data()[1].abs() < 1e-15);
}
#[test]
fn not_as_scipy() {
    // SciPy at 1e300 and at 1e-300: idx [0, 1, 2], proj (1.4, 3), with warnings or without; its squares of norms overflow or underflow
    let w = |f: f64| Mat::from_row_major(2, 3, &[f, 2.0 * f, 3.0 * f, 3.0 * f, 4.0 * f, 9.0 * f]).unwrap();
    for f in [1.0, 1e300, 1e-300] {
        let d = scipy_interp_decomp(&w(f), 1.0, None, &never).unwrap();
        assert!(d.idx[0] == 2 && d.t.data().iter().all(|x| x.abs() < 1.0));
    }
    // SciPy: k = 1 and proj full of NaN
    let z = diag(&[0.0, 0.0, 0.0]);
    for e in [0.1, 2.0] {
        let d = scipy_interp_decomp(&z, e, None, &never).unwrap();
        assert!(d.k == 0 && d.t.rows() == 0 && d.t.cols() == 3);
    }
    let a = diag(&[3.0, 2.0, 1.0]);
    for (e, x) in [(f64::NAN, RqError::Tolerance), (-1.0, RqError::Tolerance), (-0.5, RqError::Tolerance), (4.0, RqError::Rank), (f64::INFINITY, RqError::Rank)] {
        assert_eq!(scipy_interp_decomp(&a, e, None, &never).err(), Some(x));
        assert_eq!(scipy_interp_decomp(&a, e, Some(3), &never).err(), Some(x));
    }
    let n = Mat::new(1, 2, vec![f64::NAN, 1.0]).unwrap();
    assert_eq!(scipy_interp_decomp(&n, 1.0, None, &never).err(), Some(RqError::NotFinite));
    // |proj| <= 2 where SciPy's pivoted QR gives 5e3 and more
    let k = kahan_kept(40, 0.4);
    let d = scipy_interp_decomp(&k, 39.0, None, &never).unwrap();
    let p = interp(&k, Pick::Rank(39), Options::with_f(f64::INFINITY), &never).unwrap();
    let top = |t: &Mat<f64>| t.data().iter().fold(0.0f64, |a, x| a.max(x.abs()));
    assert!(top(&d.t) <= 2.0 && top(&p.t) > 5e3, "{}", top(&p.t));
    assert_eq!(scipy_estimate_rank(&a, f64::NAN, &never), Err(RqError::Tolerance));
}
#[test]
fn reconstruction() {
    let mut r = Rng(81);
    let a: Mat<Z> = family(&mut r, 1, 9, 11).0;
    let d = scipy_interp_decomp(&a, 1e-10, None, &never).unwrap();
    let b = scipy_reconstruct_skel_matrix(&a, d.k, &d.idx).unwrap();
    let p = scipy_reconstruct_interp_matrix(&d.idx, &d.t).unwrap();
    let c = scipy_reconstruct_matrix_from_id(&b, &d.idx, &d.t, &never).unwrap();
    let e = times(&b, &p);
    for i in 0..99 {
        for x in [c.data()[i] - a.data()[i], e.data()[i] - a.data()[i]] {
            assert!(x.re().abs() < 1e-12 && x.im().abs() < 1e-12);
        }
    }
    // the chosen columns come back as they are
    for (j, &q) in d.idx[..d.k].iter().enumerate() {
        assert!((0..9).all(|i| c.get(i, q) == a.get(i, q) && p.get(j, q) == Some(C64::new(1.0, 0.0))));
    }
    let t = Mat::new(1, 2, vec![0.5, 0.25]).unwrap();
    for (idx, e) in [(&[0usize, 1][..], RqError::Shape), (&[0, 1, 1], RqError::Index), (&[0, 1, 3], RqError::Index)] {
        assert_eq!(scipy_reconstruct_interp_matrix(idx, &t).err(), Some(e));
        assert_eq!(scipy_reconstruct_matrix_from_id(&mat(2, 1, |_, _| 1.0), idx, &t, &never).err(), Some(e));
    }
    assert_eq!(scipy_reconstruct_skel_matrix(&a, 3, &[0, 1]).err(), Some(RqError::Index));
    assert_eq!(scipy_reconstruct_skel_matrix(&a, 1, &[11]).err(), Some(RqError::Index));
}
#[test]
fn spectral_norms() {
    let a = diag(&[3.0, 2.0, 1.0]);
    for e in [-1060, -500, 0, 500, 1020] {
        let x = scipy_estimate_spectral_norm(&scale(&a, e), 60, 5, &never).unwrap();
        assert!((two(x, -e) / 3.0 - 1.0).abs() < 1e-9, "{e} {x:e}");
    }
    assert_eq!(scipy_estimate_spectral_norm(&a, 0, 5, &never).unwrap(), 0.0);
}
/// `scipy_idx_proj` gives the bits of `scipy_interp_decomp`, and its errors.
#[test]
fn idx_and_proj_alone() {
    fn one<T: Scalar + PartialEq>(m: usize, n: usize, e: f64, a: Mat<T>) {
        let b = scipy_interp_decomp(&a, e, None, &never).map(|d| (d.idx, d.t));
        assert_eq!(scipy_idx_proj(a, e, &never), b, "{m} x {n}, {e}");
    }
    for (m, n) in [(1, 1), (1, 9), (9, 1), (30, 40), (40, 30), (60, 60), (0, 3), (3, 0)] {
        for e in [0.0, 1e-3, 0.3, 1.0, 2.7, 9.0, 25.0, -1.0, f64::NAN] {
            let x = |i: usize, j: usize| 1.0 / (1.0 + (3 * i + 5 * j) as f64) + if i == j { 0.01 } else { 0.0 };
            one(m, n, e, mat(m, n, x));
            one(m, n, e, mat(m, n, |i, j| C64::new(x(i, j), x(j, i + 1))));
            // (too far apart to decide)
            one(m, n, e, mat(m, n, |i, j| if i == j { [1e300, 1.0, 1e-300][i % 3] } else { 0.0 }));
        }
    }
    let k = kahan_kept(40, 0.4);
    one(40, 40, 39.0, k);
}
