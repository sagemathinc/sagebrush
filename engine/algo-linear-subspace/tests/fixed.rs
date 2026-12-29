//! Fixed numbers for every public function and every output field, each with the options that change it.
//!
//! tests/fixed_cases.txt has matrices of small integers with the answers from an independent calculation in mpmath with 60 digits (tools/gen_fixed.py:
//! eigenvalues of A^H A, projectors, and the definitions in SPEC.md). Values given here in the text are exact.
mod common;
use common::*;
use la_subspace::more::{matlab_subspace, scipy_polar, scipy_subspace_angles};
use la_subspace::*;

struct Case {
    kind: &'static str,
    d: Vec<usize>,
    x: Vec<Vec<f64>>,
}
fn cases(kind: &str) -> Vec<Case> {
    let one = |l: &'static str| {
        let mut part = l.split('|');
        let mut head = part.next().unwrap().split_whitespace();
        Case { kind: head.next().unwrap(), d: head.map(|x| x.parse().unwrap()).collect(), x: part.map(|p| p.split_whitespace().map(hex).collect()).collect() }
    };
    include_str!("fixed_cases.txt").lines().map(one).filter(|c| c.kind == kind).collect()
}
fn mat<T: Scalar>(m: usize, n: usize, v: &[f64]) -> Mat<T> {
    let c = if T::COMPLEX { v.chunks_exact(2).map(|x| T::from_parts(x[0], x[1])).collect() } else { v.iter().map(|x| T::from_re(*x)).collect() };
    Mat::new(m, n, c).unwrap()
}
fn near(x: f64, y: f64, tol: f64) {
    assert!((x - y).abs() <= tol * y.abs().max(1e-300), "{x:e} instead of {y:e}");
}

/// theta, dim_a, dim_b, margin; largest, gap, chordal, geodesic; and the front ends for angles.
fn angles_of<T: Scalar>(c: &Case) {
    let (m, p, q) = (c.d[0], c.d[1], c.d[2]);
    let (a, b) = (mat::<T>(m, p, &c.x[0]), mat::<T>(m, q, &c.x[1]));
    let same = |x: &[f64]| {
        assert_eq!(x.len(), c.x[2].len());
        x.iter().zip(&c.x[2]).for_each(|(x, y)| near(*x, *y, 1e-13));
    };
    for (a, b, p, q) in [(&a, &b, p, q), (&b, &a, q, p)] {
        let t = principal_angles(a, b, Span::Scipy, &never).unwrap();
        same(&t.theta);
        assert_eq!((t.dim_a, t.dim_b), (p, q));
        for (x, y) in [t.gap(), t.chordal(), t.geodesic(), t.margin].iter().zip(&c.x[3]) {
            near(*x, *y, 1e-13);
        }
        near(t.largest(), c.x[2][0], 1e-13);
        same(&principal_angles(a, b, Span::Columns, &never).unwrap().theta);
        same(&scipy_subspace_angles(a, b, &never).unwrap());
        near(matlab_subspace(a, b, &never).unwrap(), c.x[2][0], 1e-13);
    }
}
#[test]
fn angles_and_distances() {
    let all = cases("angles");
    assert_eq!(all.len(), 6);
    for c in &all {
        if c.d[3] == 1 { angles_of::<C64>(c) } else { angles_of::<f64>(c) }
    }
}

/// u, p (both sides), rcond, fallback, steps, by both methods; `scipy_polar` on both sides; the singular values by every method.
fn polar_of<T: Scalar>(c: &Case) {
    let (m, n) = (c.d[0], c.d[1]);
    let (a, u) = (mat::<T>(m, n, &c.x[0]), mat::<T>(m, n, &c.x[1]));
    let s = &c.x[4];
    for (side, p) in [(PolarSide::Right, mat::<T>(n, n, &c.x[2])), (PolarSide::Left, mat::<T>(m, m, &c.x[3]))] {
        for how in [How::Svd, How::Newton] {
            let r = polar(&a, side, how, &never).unwrap();
            assert!(close(&r.u, &u) < 1e-13 && close(&r.p, &p) < 1e-13, "{m} x {n} {side:?} {how:?}: {:e} {:e}", close(&r.u, &u), close(&r.p, &p));
            assert!(!r.fallback);
            if how == How::Svd {
                near(r.rcond, s[s.len() - 1] / s[0], 1e-13);
                assert_eq!(r.steps, 0);
            } else {
                assert_eq!(r.steps as f64, c.x[5][1], "{m} x {n}");
                if c.x[5][0] > 0.0 {
                    near(r.rcond, c.x[5][0], 1e-13);
                }
            }
        }
        let (x, y) = scipy_polar(&a, side, &never).unwrap();
        assert!(close(&x, &u) < 1e-13 && close(&y, &p) < 1e-13);
    }
    singular_values(&a, &never).unwrap().iter().zip(s).for_each(|(x, y)| near(*x, *y, 1e-13));
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        for (v, cu, cv) in [(Vectors::None, 0, 0), (Vectors::Thin, m.min(n), m.min(n)), (Vectors::Full, m, n)] {
            let r = svd(&a, v, me, &never).unwrap();
            assert!(r.s.len() == s.len() && !r.fallback);
            r.s.iter().zip(s).for_each(|(x, y)| near(*x, *y, 1e-13));
            let vh = r.vh().unwrap();
            let (Some(w), Some(x), Some(vh)) = (r.u, r.v, vh) else {
                assert_eq!(v, Vectors::None);
                continue;
            };
            assert_eq!((w.rows(), w.cols(), x.rows(), x.cols()), (m, cu, n, cv));
            // A = U S V^H, and A V = U S
            let us = build(m, cv, |i, j| if j < s.len() { w.get(i, j).unwrap().scale(r.s[j]) } else { T::default() });
            assert!(close(&mul(&us, &vh), &a) < 1e-13 && close(&mul(&a, &x), &us) < 1e-13);
        }
    }
}
#[test]
fn polar_factors_and_singular_values() {
    let all = cases("polar");
    assert_eq!(all.len(), 16);
    for c in &all {
        if c.d[2] == 1 { polar_of::<C64>(c) } else { polar_of::<f64>(c) }
    }
}

/// The tolerance is max(m, n) eps s_1, also for more columns than rows: 8 eps here, and not 2 eps.
#[test]
fn tolerance_of_a_wide_matrix() {
    let one = real(2, 1, &[1.0, 0.0]);
    for (f, dim, margin) in [(5.0, 1, 1.6), (12.0, 2, 1.5)] {
        let a = build(2, 8, |i, j| if i != j { 0.0 } else if i == 0 { 1.0 } else { f * EPS });
        let r = principal_angles(&a, &one, Span::Scipy, &never).unwrap();
        assert_eq!((r.dim_a, r.dim_b), (dim, 1), "{f}");
        near(r.margin, margin, 1e-14);
    }
}

/// [1 1; 0 1]: singular values (sqrt 5 +- 1) / 2. Both sides of the diagonal, with and without vectors.
#[test]
fn bidiagonal() {
    let g = (5f64.sqrt() + 1.0) / 2.0;
    for (side, b) in [(Side::Upper, real(2, 2, &[1.0, 1.0, 0.0, 1.0])), (Side::Lower, real(2, 2, &[1.0, 0.0, 1.0, 1.0]))] {
        for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
            for vectors in [false, true] {
                let r = bidiagonal_svd(&[1.0, 1.0], &[1.0], side, vectors, me, &never).unwrap();
                near(r.s[0], g, 1e-15);
                near(r.s[1], g - 1.0, 1e-15);
                assert!(r.fallback == (me == Method::Jacobi) && r.u.is_some() == vectors);
                if let (Some(u), Some(vh)) = (&r.u, r.vh().unwrap()) {
                    assert!(close(&mul(&map(u, |_, j, x| x * r.s[j]), &vh), &b) < 1e-15);
                }
            }
        }
    }
    assert_eq!(bidiagonal_svd(&[1.0], &[1.0], Side::Upper, true, Method::QrIteration, &never), Err(SvdError::Shape));
    assert_eq!(bidiagonal_svd(&[1.0, f64::NAN], &[1.0], Side::Upper, true, Method::QrIteration, &never), Err(SvdError::NotFinite));
}

#[test]
fn matrices_and_numbers() {
    let v = [1.0, 2.0, 3.0, 4.0, 5.0, 6.0];
    let a = Mat::from_row_major(2, 3, &v).unwrap();
    assert_eq!(a.data(), [1.0, 4.0, 2.0, 5.0, 3.0, 6.0]);
    assert_eq!((a.rows(), a.cols(), a.get(1, 0), a.get(0, 2), a.get(2, 0), a.get(0, 3)), (2, 3, Some(4.0), Some(3.0), None, None));
    assert_eq!(a, Mat::new(2, 3, vec![1.0, 4.0, 2.0, 5.0, 3.0, 6.0]).unwrap());
    assert_eq!(conj_transpose(&a).unwrap().into_data(), v);
    assert_eq!((Mat::new(2, 3, v[..5].to_vec()), Mat::from_row_major(4, 2, &v)), (Err(SvdError::Shape), Err(SvdError::Shape)));
    let z = C64::new(3.0, 4.0);
    assert_eq!(conj_transpose(&Mat::new(1, 1, vec![z]).unwrap()).unwrap().data(), [C64::new(3.0, -4.0)]);
    let r = z.recip();
    assert!((r.re - 0.12).abs() < 1e-16 && (r.im + 0.16).abs() < 1e-16 && 4f64.recip() == 0.25);
    assert_eq!((z.conj(), z.scale(2.0), z.re(), z.im(), -z), (C64::new(3.0, -4.0), C64::new(6.0, 8.0), 3.0, 4.0, C64::new(-3.0, -4.0)));
    assert_eq!((z + z - z, z * C64::new(0.0, 1.0), C64::from_re(2.0), C64::ONE), (z, C64::new(-4.0, 3.0), C64::new(2.0, 0.0), C64::new(1.0, 0.0)));
    assert_eq!((C64::from_parts(1.0, 2.0), <f64 as Scalar>::from_parts(1.0, 2.0)), (C64::new(1.0, 2.0), 1.0));
    let e = [SvdError::Shape, SvdError::TooLarge, SvdError::NotFinite, SvdError::NoConvergence, SvdError::Cancelled, SvdError::Empty, SvdError::Range];
    assert!((0..7).all(|i| !e[i].to_string().is_empty() && (0..i).all(|j| e[i].to_string() != e[j].to_string())));
}

/// Every function that takes `cancel` asks it, and refuses what is too large before that.
#[test]
fn every_function_can_be_cancelled_and_refuses() {
    let stop = || true;
    let (a, b) = (real(3, 2, &[1.0, 2.0, 3.0, 4.0, 5.0, 7.0]), real(3, 1, &[1.0, 0.0, 1.0]));
    let c = SvdError::Cancelled;
    for span in [Span::Scipy, Span::Columns] {
        assert_eq!(principal_angles(&a, &b, span, &stop), Err(c));
    }
    assert_eq!((scipy_subspace_angles(&a, &b, &stop), matlab_subspace(&a, &b, &stop)), (Err(c), Err(c)));
    for side in [PolarSide::Right, PolarSide::Left] {
        assert_eq!(scipy_polar(&a, side, &stop), Err(c));
        for how in [How::Svd, How::Newton] {
            assert_eq!(polar(&a, side, how, &stop), Err(c));
        }
    }
    assert_eq!((singular_values(&a, &stop), bidiagonal_svd(&[1.0; 3], &[1.0; 2], Side::Lower, true, Method::DivideAndConquer, &stop)), (Err(c), Err(c)));
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        assert_eq!(svd(&a, Vectors::Thin, me, &stop), Err(c));
    }
    // no limit of ours: a P of over 2^27 elements is begun (and stopped here)
    let row = build(1, 11586, |_, _| 1.0);
    for how in [How::Svd, How::Newton] {
        assert_eq!(polar(&row, PolarSide::Right, how, &stop), Err(c));
    }
    // other numbers of rows; NaN
    let n = real(3, 1, &[1.0, f64::NAN, 0.0]);
    assert_eq!((scipy_subspace_angles(&a, &real(2, 1, &[1.0, 1.0]), &never), matlab_subspace(&a, &n, &never)), (Err(SvdError::Shape), Err(SvdError::NotFinite)));
    assert_eq!((scipy_polar(&n, PolarSide::Left, &never), singular_values(&n, &never)), (Err(SvdError::NotFinite), Err(SvdError::NotFinite)));
}
