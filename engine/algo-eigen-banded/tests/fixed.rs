//! Fixed numbers for every public function. `data` comes from check/gen_fixed.py (exact rational arithmetic);
//! other sources are named at the test.
mod data;
use data::*;
use sagebrush_la_banded::*;

const NC: Cancel = &no_cancel;

fn near(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    let size = want.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    for (i, (g, w)) in got.iter().zip(want).enumerate() {
        assert!((g - w).abs() <= tol * size, "entry {i}: {g:e}, expected {w:e}");
    }
}
/// relative, entry by entry
fn eachnear(got: &[f64], want: &[f64], tol: f64) {
    assert_eq!(got.len(), want.len());
    for (g, w) in got.iter().zip(want) {
        assert!((g - w).abs() <= tol * w.abs(), "{g:e}, expected {w:e}");
    }
}
fn dense(m: usize, n: usize, a: &[f64]) -> BandMatrix {
    BandMatrix::from_dense(&MatView::col_major(a, m, n).unwrap()).unwrap()
}
fn row_major(m: usize, n: usize, a: &BandMatrix) -> Vec<f64> {
    (0..m * n).map(|k| a.get(k / n, k % n)).collect()
}
fn check_det(d: Det, want: f64) {
    eachnear(&[d.value(), d.mantissa * 2f64.powi(d.exponent as i32), d.ln_abs()], &[want, want, want.abs().ln()], 1e-13);
    assert!(d.mantissa.abs() >= 0.5 && d.mantissa.abs() < 1.0);
}
/// plain and refined solves of A x = b, A' x = b, berr against `backward_error`, condition numbers
fn system(a: &dyn LinOp, f: &dyn Factor, b: &[f64], x: &[f64], xt: &[f64], info: &[f64]) {
    let n = a.order();
    assert_eq!(f.order(), n);
    for (t, want) in [(Trans::No, x), (Trans::Yes, xt)] {
        let mut y = b.to_vec();
        f.solve(&mut y, t, NC).unwrap();
        near(&y, want, 1e-12);
        let r = solve_refined(a, f, b, t, NC).unwrap();
        near(&r.x, want, 1e-15 * 4.0 / info[1].min(info[2]).sqrt());
        assert_eq!((r.berr.len(), r.steps.len()), (b.len() / n, b.len() / n));
        for c in 0..b.len() / n {
            let e = backward_error(a, &r.x[c * n..(c + 1) * n], &b[c * n..(c + 1) * n], t, NC).unwrap();
            assert_eq!(e, r.berr[c]);
            assert!(e < 5e-16 && r.steps[c] <= 3);
        }
    }
    eachnear(&[rcond(a, f, false, NC).unwrap(), rcond(a, f, true, NC).unwrap()], &info[1..], 1e-11);
}

#[test]
fn layouts() {
    // SciPy's documentation of scipy.sparse.spdiags
    let d = [1., 2., 3., 4., 1., 2., 3., 4., 1., 2., 3., 4.];
    let v = MatView::row_major(&d, 3, 4).unwrap();
    let a = BandMatrix::from_dia(4, 4, &[0, -1, 2], &v, Unused::Ignore).unwrap();
    assert_eq!(row_major(4, 4, &a), [1., 0., 3., 0., 1., 2., 0., 4., 0., 2., 3., 0., 0., 0., 3., 4.]);
    assert_eq!((a.rows(), a.cols(), a.kl(), a.ku()), (4, 4, 1, 2));
    assert_eq!(a.to_dia(&[0, -1, 2]).unwrap(), [1., 2., 3., 4., 1., 2., 3., 0., 0., 0., 3., 4.]);
    assert_eq!(
        BandMatrix::from_dia(4, 4, &[0, -1, 2], &v, Unused::MustBeZero),
        Err(Error::UnusedNonzero { row: 1, col: 3 })
    );
    // MATLAB's documentation of spdiags: B with columns 1..6, d = [-4 -2 -1 0 3 4 5], sizes 5x6 and 6x6
    let b: Vec<f64> = (0..42).map(|k| (k % 6 + 1) as f64).collect();
    let v = MatView::col_major(&b, 6, 7).unwrap();
    let off = [-4, -2, -1, 0, 3, 4, 5];
    let a = BandMatrix::from_matlab(5, 6, &off, &v, Unused::Ignore).unwrap();
    #[rustfmt::skip]
    assert_eq!(row_major(5, 6, &a), [1.,0.,0.,1.,1.,1., 2.,2.,0.,0.,2.,2., 3.,3.,3.,0.,0.,3., 0.,4.,4.,4.,0.,0., 5.,0.,5.,5.,5.,0.]);
    let a = BandMatrix::from_matlab(6, 6, &off, &v, Unused::Ignore).unwrap();
    #[rustfmt::skip]
    assert_eq!(row_major(6, 6, &a), [1.,0.,0.,4.,5.,6., 1.,2.,0.,0.,5.,6., 1.,2.,3.,0.,0.,6., 0.,2.,3.,4.,0.,0., 1.,0.,3.,4.,5.,0., 0.,2.,0.,4.,5.,6.]);
    // the same page: [Bout, d] = spdiags(A) of a 5x6 matrix
    #[rustfmt::skip]
    let a = [0.,5.,0.,10.,0.,0., 0.,0.,6.,0.,11.,0., 3.,0.,0.,7.,0.,12., 1.,4.,0.,0.,8.,0., 0.,2.,5.,0.,0.,9.];
    let a = BandMatrix::from_dense(&MatView::row_major(&a, 5, 6).unwrap()).unwrap();
    let bout = a.to_matlab(&[-3, -2, 1, 3]).unwrap();
    assert_eq!(bout, [0., 0., 0., 1., 2., 0., 0., 3., 4., 5., 5., 6., 7., 8., 9., 10., 11., 12., 0., 0.]);
    let v = MatView::col_major(&bout, 5, 4).unwrap();
    assert_eq!(BandMatrix::from_matlab(5, 6, &[-3, -2, 1, 3], &v, Unused::MustBeZero).unwrap(), a);
    // the diagonal -2 shifted by one
    let mut bad = bout.clone();
    bad[5..10].rotate_left(1);
    let v = MatView::col_major(&bad, 5, 4).unwrap();
    assert_eq!(
        BandMatrix::from_matlab(5, 6, &[-3, -2, 1, 3], &v, Unused::MustBeZero),
        Err(Error::UnusedNonzero { row: 1, col: 1 })
    );
}

#[test]
fn lapack_layout_and_strides() {
    // scipy.linalg.solve_banded's documentation: (1, 2) bands
    let ab = [0., 0., -1., -1., -1., 0., 2., 2., 2., 2., 5., 4., 3., 2., 1., 1., 1., 1., 1., 0.];
    let v = MatView::row_major(&ab, 4, 5).unwrap();
    let a = BandMatrix::from_lapack(5, 5, 1, 2, &v, Unused::MustBeZero).unwrap();
    let mut x = [0., 1., 2., 2., 3.];
    BandLu::new(&a, NC).unwrap().solve(&mut x, Trans::No, NC).unwrap();
    for (g, w) in x.iter().zip([-2.37288136, 3.93220339, -4., 4.3559322, -1.3559322]) {
        assert!((g - w).abs() < 1e-8);
    }
    assert_eq!(a.as_lapack()[..8], [0., 0., 5., 1., 0., 2., 4., 1.]);
    let mut c = ab;
    c[0] = 9.0;
    let v = MatView::row_major(&c, 4, 5).unwrap();
    assert!(matches!(BandMatrix::from_lapack(5, 5, 1, 2, &v, Unused::MustBeZero), Err(Error::UnusedNonzero { row: 0, col: 0 })));
    assert_eq!(BandMatrix::from_lapack(5, 5, 1, 2, &v, Unused::Ignore).unwrap(), a);
    // the same array back to front, with gaps
    let mut wide = [7.0; 41];
    for (k, v) in ab.iter().enumerate() {
        wide[40 - 2 * k] = *v;
    }
    let v = MatView::new(&wide, 4, 5, 40, -10, -2).unwrap();
    assert_eq!((v.rows(), v.cols(), v.get(2, 1), v.get(4, 0)), (4, 5, Some(4.0), None));
    assert_eq!(BandMatrix::from_lapack(5, 5, 1, 2, &v, Unused::MustBeZero).unwrap(), a);
    assert!(MatView::new(&wide, 4, 5, 37, -10, -2).is_err());
    let x = gather(&VecView::new(&[1., 2., 3., 4., 5.], 2, 4, -3).unwrap()).unwrap();
    assert_eq!(x, [5., 2.]);
    let mut y = [0.0; 5];
    scatter(&x, &mut y, 0, 4).unwrap();
    assert_eq!(y, [5., 0., 0., 0., 2.]);
    assert!(scatter(&x, &mut y, 1, 4).is_err());
    // symmetric: solveh_banded's two layouts of the same matrix [[9,2,-1,0],[2,8,3,-1],[-1,3,7,4],[0,-1,4,6]]
    let up = [0., 0., -1., -1., 0., 2., 3., 4., 9., 8., 7., 6.];
    let lo = [9., 8., 7., 6., 2., 3., 4., 0., -1., -1., 0., 0.];
    let f = |x: &[f64], u| {
        SymBand::from_lapack(4, 2, &MatView::row_major(x, 3, 4).unwrap(), u, Unused::MustBeZero).unwrap()
    };
    let (s, t) = (f(&up, Uplo::Upper), f(&lo, Uplo::Lower));
    assert_eq!(s, t);
    assert_eq!((s.order(), s.bandwidth(), s.get(1, 3), s.get(3, 1), s.get(0, 3)), (4, 2, -1., -1., 0.));
    assert_eq!(s.as_lower()[..4], [9., 2., -1., 8.]);
    assert_eq!(s.to_band().unwrap().to_dense().unwrap(), [9., 2., -1., 0., 2., 8., 3., -1., -1., 3., 7., 4., 0., -1., 4., 6.]);
}

#[test]
fn products_and_norms() {
    let (a, b) = (dense(4, 5, &OPS_A), dense(5, 3, &OPS_B));
    assert_eq!(a.to_dense().unwrap(), OPS_A);
    near(&a.mul(&b, NC).unwrap().to_dense().unwrap(), &OPS_AB, 1e-15);
    near(&a.matvec(&OPS_X, Trans::No).unwrap(), &OPS_AX, 1e-15);
    near(&a.matvec(&OPS_Y, Trans::Yes).unwrap(), &OPS_ATY, 1e-15);
    near(&a.transpose().unwrap().matvec(&OPS_Y, Trans::No).unwrap(), &OPS_ATY, 1e-15);
    let n = [Norm::One, Norm::Inf, Norm::Max, Norm::Frobenius].map(|w| a.norm(w).unwrap());
    eachnear(&n, &OPS_NORMS, 1e-15);
    let mut z = BandMatrix::zeros(3, 3, 0, 1).unwrap();
    z.set(0, 1, 3e300).unwrap();
    z.set(2, 2, 4e300).unwrap();
    assert!(z.set(1, 0, 1.0).is_err());
    eachnear(&[z.norm(Norm::Frobenius).unwrap(), z.get(0, 1)], &[5e300, 3e300], 1e-15);
}

#[test]
fn band_lu() {
    let a = dense(7, 7, &BAND_A);
    let f = BandLu::new(&a, NC).unwrap();
    system(&a, &f, &BAND_B, &BAND_X, &BAND_XT, &BAND_INFO);
    check_det(f.det(), BAND_INFO[0]);
    eachnear(&[f.growth()], &BAND_GROWTH, 1e-14);
    eachnear(&[BandLu::new(&dense(2, 2, &[2., -1., 2., 2.]), NC).unwrap().growth()], &[1.5], 1e-15);
    for (t, w) in [(Trans::No, BERR_N), (Trans::Yes, BERR_T)] {
        eachnear(&[backward_error(&a, &[1.0; 7], &BERR_B, t, NC).unwrap()], &w, 1e-14);
    }
    assert_eq!(BandLu::new(&dense(2, 2, &[1., 2., 2., 4.]), NC).unwrap_err(), Error::ZeroPivot { index: 1 });
    let d = BandLu::new(&dense(2, 2, &[0., 1., 1., 0.]), NC).unwrap().det();
    assert_eq!((d.value(), d.mantissa, d.exponent), (-1.0, -0.5, 1));
    // ln(1 + 2^-30), ln(1 - 2^-30) by mpmath
    for (d, w) in [(1.0 + 2f64.powi(-30), 9.313225741817976e-10), (1.0 - 2f64.powi(-30), -9.313225750491594e-10)] {
        eachnear(&[BandLu::new(&dense(1, 1, &[d]), NC).unwrap().det().ln_abs()], &[w], 1e-15);
    }
    // determinant 1e-400: only as mantissa and exponent
    let mut d = BandMatrix::zeros(4, 4, 0, 0).unwrap();
    (0..4).for_each(|i| d.set(i, i, 1e-100).unwrap());
    let d = BandLu::new(&d, NC).unwrap().det();
    assert_eq!((d.value(), d.exponent), (0.0, -1328));
    eachnear(&[d.ln_abs()], &[-921.0340371976183], 1e-14);
}

#[test]
fn refinement_in_doubled_precision() {
    // the factorization of a matrix 1e-3 away: slow start, right end
    let a = dense(7, 7, &BAND_A);
    let mut p = a.clone();
    p.set(3, 3, a.get(3, 3) + 1e-3).unwrap();
    let f = BandLu::new(&p, NC).unwrap();
    let r = solve_refined(&a, &f, &BAND_B, Trans::No, NC).unwrap();
    near(&r.x, &BAND_X, 1e-15);
    assert!(r.steps.iter().all(|s| *s >= 3 && *s <= 8) && r.berr.iter().all(|e| *e < 5e-16), "{r:?}");
    // second differences, n = 2000, x = (1, 2, 1, 2, ...): condition 1e6; then a residual of 2^-54, lost without doubled precision
    let n = 2000;
    let t = Tridiag::symmetric(vec![2.0 + 1.0 / 1048576.0; n], vec![-1.0; n - 1]).unwrap();
    let x: Vec<f64> = (0..n).map(|i| 1.0 + (i % 2) as f64 + (i % 7) as f64 / 8.0).collect();
    let b: Vec<f64> = (0..n)
        .map(|i| {
            let s = if i > 0 { x[i - 1] } else { 0.0 } + if i + 1 < n { x[i + 1] } else { 0.0 };
            2.0 * x[i] - s + x[i] / 1048576.0
        })
        .collect();
    let r = solve_refined(&t, &TriLu::new(t.clone(), NC).unwrap(), &b, Trans::No, NC).unwrap();
    near(&r.x, &x, 1e-10);
    assert!(r.berr[0] < 2.3e-16);
    let a = dense(1, 1, &[0.1]);
    eachnear(&[backward_error(&a, &[3.0], &[0.3], Trans::No, NC).unwrap()], &RESID, 1e-14);
}

#[test]
fn estimator_last_vector() {
    let a = dense(5, 5, &HIDE_A);
    let r = rcond(&a, &BandLu::new(&a, NC).unwrap(), false, NC).unwrap();
    eachnear(&[r], &HIDE_RCOND, 1e-15);
}

#[test]
fn cholesky() {
    let v = dense(6, 6, &CHOL_A);
    let low: Vec<f64> = (0..18).map(|k| if k / 3 + k % 3 < 6 { v.get(k / 3 + k % 3, k / 3) } else { 0.0 }).collect();
    let a = SymBand::from_lapack(6, 2, &MatView::col_major(&low, 3, 6).unwrap(), Uplo::Lower, Unused::MustBeZero).unwrap();
    let f = BandChol::new(&a, NC).unwrap();
    system(&a, &f, &CHOL_B, &CHOL_X, &CHOL_XT, &CHOL_INFO);
    eachnear(&[f.logdet(), f.trace_inverse(NC).unwrap()], &CHOL_LOG, 1e-13);
    near(&f.inverse_band(NC).unwrap().to_band().unwrap().to_dense().unwrap(), &CHOL_INV, 1e-13);
    let l: Vec<f64> = (0..36).map(|k| if k % 6 >= k / 6 { f.factor().get(k % 6, k / 6) } else { 0.0 }).collect();
    near(&l, &CHOL_L, 1e-14);
    let bad = [1., 2., 1., 0.];
    let bad = SymBand::from_lapack(2, 1, &MatView::col_major(&bad, 2, 2).unwrap(), Uplo::Lower, Unused::MustBeZero).unwrap();
    assert_eq!(BandChol::new(&bad, NC).unwrap_err(), Error::NotPositiveDefinite { index: 1 });
}

fn t3(l: &[f64], d: &[f64], u: &[f64]) -> Tridiag {
    Tridiag::new(l.to_vec(), d.to_vec(), u.to_vec()).unwrap()
}

#[test]
fn tridiagonal() {
    let a = t3(&TRI_DL, &TRI_D, &TRI_DU);
    assert_eq!((a.order(), a.diagonals()), (7, (&TRI_DL[..], &TRI_D[..], &TRI_DU[..])));
    let f = TriLu::new(a.clone(), NC).unwrap();
    system(&a, &f, &TRI_B, &TRI_X, &TRI_XT, &TRI_INFO);
    check_det(f.det(), TRI_INFO[0]);
    let v = tridiag_inverse_band(&a, NC).unwrap();
    near(&[v.dl, v.d, v.du, vec![v.trace]].concat(), &TRI_INV, 1e-13);
    // rows scaled by 2^i: column i of the inverse is divided by it
    let s = |x: &[f64], k: i32| x.iter().enumerate().map(|(i, v)| v * 2f64.powi(40 * (i as i32 + k))).collect::<Vec<_>>();
    let v = tridiag_inverse_band(&t3(&s(&TRI_DL, 1), &s(&TRI_D, 0), &s(&TRI_DU, 0)), NC).unwrap();
    near(&s(&v.d, 0), &TRI_INV[6..13], 1e-13);
    near(&s(&v.dl, 0), &TRI_INV[..6], 1e-13);
    near(&s(&v.du, 1), &TRI_INV[13..19], 1e-13);
    // nearly singular: the determinant 0.1*2.1 - 0.7*0.3 comes from rounding errors only
    let v = tridiag_inverse_band(&t3(&[0.3], &[0.1, 2.1], &[0.7]), NC).unwrap();
    eachnear(&[v.dl, v.d, v.du].concat(), &NEAR_INV, 1e-14);
    assert_eq!(tridiag_inverse_band(&t3(&[2.], &[1., 4.], &[2.]), NC), Err(Error::ZeroPivot { index: 1 }));
    // -u'' = 2 on (0, 1), u = x (1 - x), exact on the grid; determinant n + 1
    let n = 99;
    let a = Tridiag::symmetric(vec![2.0; n], vec![-1.0; n - 1]).unwrap();
    let f = TriLu::new(a, NC).unwrap();
    check_det(f.det(), 100.0);
    let mut b = vec![2e-4; n];
    f.solve(&mut b, Trans::No, NC).unwrap();
    let u: Vec<f64> = (1..100).map(|i| i as f64 / 100.0 * (1.0 - i as f64 / 100.0)).collect();
    near(&b, &u, 1e-13);
    assert_eq!(TriLu::new(t3(&[2.], &[1., 4.], &[2.]), NC).unwrap_err(), Error::ZeroPivot { index: 1 });
}

#[test]
fn thomas_and_constant() {
    let sets: [(&[f64], &[f64], &[f64], &[f64], &[f64], &[f64], &[f64], Evidence); 3] = [
        (&DOM_DL, &DOM_D, &DOM_DU, &DOM_B, &DOM_X, &DOM_XT, &DOM_INFO, Evidence::DominantByRows),
        (&DOMC_DL, &DOMC_D, &DOMC_DU, &DOMC_B, &DOMC_X, &DOMC_XT, &DOMC_INFO, Evidence::DominantByColumns),
        (&SPD_DL, &SPD_D, &SPD_DU, &SPD_B, &SPD_X, &SPD_XT, &SPD_INFO, Evidence::PositiveDefinite),
    ];
    for (l, d, u, b, x, xt, info, why) in sets {
        let a = t3(l, d, u);
        let f = Thomas::new(a.clone(), NC).unwrap();
        assert_eq!(f.evidence(), why);
        system(&a, &f, b, x, xt, info);
    }
    assert_eq!(Thomas::new(t3(&[1.], &[0., 0.], &[1.]), NC).unwrap_err(), Error::NotDominant { row: 0 });
    assert_eq!(Thomas::new(t3(&[2.], &[1., 1.], &[2.]), NC).unwrap_err(), Error::NotDominant { row: 0 });
    // |d| = |a| + |c| is enough; missing by less than half an ulp isn't
    let tiny = 2f64.powi(-60);
    let e = |x: f64| Thomas::new(t3(&[0.5, 0.0], &[1.0, 1.0, 1.0], &[0.0, 0.5 + x]), NC).map(|f| f.evidence());
    assert_eq!(e(0.0), Ok(Evidence::DominantByRows));
    let f = |x: f64| Thomas::new(t3(&[1.0, 1.0], &[1.0, 1.0, 1.0], &[0.25, x]), NC).map(|f| f.evidence());
    assert_eq!(f(tiny).unwrap_err(), Error::NotDominant { row: 1 });
    let f = ToeplitzTri::new(9, 1.0, -2.5, 1.25, NC).unwrap();
    for (t, w) in [(Trans::No, &CONST_X), (Trans::Yes, &CONST_XT)] {
        let mut x = CONST_B;
        f.solve(&mut x, t, NC).unwrap();
        near(&x, w, 1e-14);
        let mut y = CONST_B;
        Thomas::new(t3(&[1.0; 8], &[-2.5; 9], &[1.25; 8]), NC).unwrap().solve(&mut y, t, NC).unwrap();
        assert_eq!(x, y);
    }
    let f = ToeplitzTri::new(1000, 1.0, 4.0, 1.0, NC).unwrap();
    assert!(f.order() == 1000 && f.stored() > 5 && f.stored() < 40);
    assert_eq!(ToeplitzTri::new(5, 1.0, 1.5, 1.0, NC).unwrap_err(), Error::NotDominant { row: 1 });
}

#[test]
fn symmetric_tridiagonal() {
    let a = t3(&SPD_DL, &SPD_D, &SPD_DU);
    let f = SpdTri::new(SPD_D.to_vec(), SPD_DL.to_vec(), NC).unwrap();
    system(&a, &f, &SPD_B, &SPD_X, &SPD_XT, &SPD_INFO);
    eachnear(f.pivots(), &SPD_PIV[..7], 1e-13);
    eachnear(&[f.logdet()], &SPD_PIV[7..], 1e-13);
    assert_eq!(SpdTri::new(vec![1., 1.], vec![1.], NC).unwrap_err(), Error::NotPositiveDefinite { index: 1 });
    let a = t3(&IND_DL, &IND_D, &IND_DU);
    let f = SymTriLdl::new(IND_D.to_vec(), IND_DL.to_vec(), NC).unwrap();
    system(&a, &f, &IND_B, &IND_X, &IND_XT, &IND_INFO);
    check_det(f.det(), IND_INFO[0]);
    let neg = IND_EIG.iter().filter(|v| **v < 0.0).count();
    assert_eq!(f.inertia(), Inertia { positive: 7 - neg, negative: neg });
    // 2x2 pivots with nonzero diagonal
    let a = t3(&TWO_DL, &TWO_D, &TWO_DU);
    let f = SymTriLdl::new(TWO_D.to_vec(), TWO_DL.to_vec(), NC).unwrap();
    system(&a, &f, &TWO_B, &TWO_X, &TWO_XT, &TWO_INFO);
    check_det(f.det(), TWO_INFO[0]);
    // Bunch's test keeps growth small where a tiny 1x1 pivot would lose everything: x = (1, 1, 1)
    let f = SymTriLdl::new(vec![1e-20, 1., 1.], vec![1., 1.], NC).unwrap();
    let mut x = [1.0, 3.0, 2.0];
    f.solve(&mut x, Trans::No, NC).unwrap();
    near(&x, &[1.0; 3], 1e-15);
    assert_eq!(SymTriLdl::new(vec![0., 1.], vec![0.], NC).unwrap_err(), Error::ZeroPivot { index: 0 });
}

#[test]
fn batch() {
    let sets: [(&[f64], &[f64], &[f64], &[f64], &[f64]); 4] = [
        (&TRI_DL, &TRI_D, &TRI_DU, &TRI_B[..7], &TRI_X[..7]),
        (&DOM_DL, &DOM_D, &DOM_DU, &DOM_B[..7], &DOM_X[..7]),
        (&[1.0, 0.0, 1.0, 1.0, 1.0, 1.0], &[1.0, 1.0, 5.0, 5.0, 5.0, 5.0, 5.0], &[1.0, 0.0, 1.0, 1.0, 1.0, 1.0], &[1.0; 7], &[]),
        (&IND_DL, &IND_D, &IND_DU, &IND_B[..7], &IND_X[..7]),
    ];
    let mix = |k: usize, len: usize| -> Vec<f64> {
        (0..len * 4).map(|q| [sets[q % 4].0, sets[q % 4].1, sets[q % 4].2, sets[q % 4].3][k][q / 4]).collect()
    };
    let (mut l, mut d, mut u, mut b) = (mix(0, 6), mix(1, 7), mix(2, 6), mix(3, 7));
    let st = batch_solve(7, 4, &mut l, &mut d, &mut u, &mut b, NC).unwrap();
    assert_eq!(st, [BatchStatus::Solved, BatchStatus::Solved, BatchStatus::ZeroPivot { index: 1 }, BatchStatus::Solved]);
    for (s, set) in sets.iter().enumerate() {
        let x: Vec<f64> = (0..7).map(|i| b[i * 4 + s]).collect();
        if s == 2 {
            assert!(x.iter().all(|v| v.is_nan()));
            assert_eq!(TriLu::new(t3(set.0, set.1, set.2), NC).unwrap_err(), Error::ZeroPivot { index: 1 });
            continue;
        }
        near(&x, set.4, 1e-13);
        let mut y = set.3.to_vec();
        TriLu::new(t3(set.0, set.1, set.2), NC).unwrap().solve(&mut y, Trans::No, NC).unwrap();
        assert_eq!(x, y);
    }
    let mut b = [1e300];
    assert_eq!(batch_solve(1, 1, &mut [], &mut [1e-300], &mut [], &mut b, NC).unwrap(), [BatchStatus::Overflow]);
}

#[test]
fn cyclic() {
    for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
        let a = CyclicBand::new(8, 2, 1, CYC_ROWS.to_vec()).unwrap();
        let f = CyclicLu::new(&a, m, NC).unwrap();
        system(&a, &f, &CYC_B, &CYC_X, &CYC_XT, &CYC_INFO);
        eachnear(&[f.rcond()], &CYC_SCALED_RCOND, 1e-12);
        let a = CyclicBand::new(3, 2, 1, CYCS_ROWS.to_vec()).unwrap();
        system(&a, &CyclicLu::new(&a, m, NC).unwrap(), &CYCS_B, &CYCS_X, &CYCS_XT, &CYCS_INFO);
        // periodic second differences are singular
        for n in [3, 7, 10, 64, 1001] {
            let a = CyclicBand::tridiagonal(&vec![-1.0; n], &vec![2.0; n], &vec![-1.0; n]).unwrap();
            let e = CyclicLu::new(&a, m, NC).unwrap_err();
            assert!(matches!(e, Error::ZeroPivot { .. } | Error::IllConditioned { .. } | Error::SmallMatrix { .. }), "{e:?}");
        }
        // condition 4e13: refused only below 6 eps = 1.3e-15
        let a = CyclicBand::tridiagonal(&[-1.0; 8], &[2.0 + 1e-13; 8], &[-1.0; 8]).unwrap();
        let r = CyclicLu::new(&a, m, NC).unwrap().rcond();
        assert!(r > 1.5e-14 && r < 4e-14, "{r}");
        // rows, or columns, scaled by 2^(40 i): scaling finds the good matrix again
        for by_col in [false, true] {
            let s = |i: usize, k: usize| 2f64.powi(40 * (if by_col { (i + k + 6) % 8 } else { i }) as i32);
            let v: Vec<f64> = CYC_ROWS.iter().enumerate().map(|(q, v)| v * s(q / 4, q % 4)).collect();
            let f = CyclicLu::new(&CyclicBand::new(8, 2, 1, v).unwrap(), m, NC).unwrap();
            assert!(f.rcond() > 0.02);
            let mut b: Vec<f64> = CYC_B[..8].iter().enumerate().map(|(i, v)| if by_col { *v } else { v * s(i, 0) }).collect();
            f.solve(&mut b, Trans::No, NC).unwrap();
            let x: Vec<f64> = b.iter().enumerate().map(|(i, v)| if by_col { v * s(i, 2) } else { *v }).collect();
            near(&x, &CYC_X[..8], 1e-13);
        }
        // neither scaling the rows nor the columns alone is enough
        let e = 2f64.powi(-70);
        let a = CyclicBand::tridiagonal(&[0., 1., 0., 0.], &[1., e, 1., e], &[0., 0., 1., 0.]).unwrap();
        let mut b = [1.0, 2.0, 2.0, e];
        CyclicLu::new(&a, m, NC).unwrap().solve(&mut b, Trans::No, NC).unwrap();
        eachnear(&b, &[1.0, 1.0 / e, 1.0, 1.0], 1e-15);
        // a x[i-1] + b x[i] + c x[i+1], checked by hand on x = (1, 2, 3, 4)
        let a = CyclicBand::tridiagonal(&[1., 2., 3., 4.], &[9.; 4], &[-1., -2., -3., -4.]).unwrap();
        let mut b = [1. * 4. + 9. - 2., 2. + 18. - 6., 6. + 27. - 12., 12. + 36. - 4.];
        CyclicLu::new(&a, m, NC).unwrap().solve(&mut b, Trans::No, NC).unwrap();
        near(&b, &[1., 2., 3., 4.], 1e-15);
    }
}

#[test]
fn bordered() {
    // the band part has a zero row
    let a = BorderedMatrix::new(dense(6, 6, &BORD_BB), 2, BORD_E.to_vec(), BORD_F.to_vec(), BORD_G.to_vec()).unwrap();
    let f = BorderedLu::new(&a, NC).unwrap();
    assert_eq!(f.boosted(), 1);
    eachnear(&[f.small_rcond()], &BORD_SMALL, 1e-13);
    system(&a, &f, &BORD_B, &BORD_X, &BORD_XT, &BORD_INFO);
    let a = BorderedMatrix::arrow(&ARR_D, 2, BORD_E.to_vec(), BORD_F.to_vec(), BORD_G.to_vec()).unwrap();
    let f = BorderedLu::new(&a, NC).unwrap();
    assert_eq!(f.boosted(), 0);
    eachnear(&[f.small_rcond()], &ARR_SMALL, 1e-13);
    system(&a, &f, &ARR_B, &ARR_X, &ARR_XT, &ARR_INFO);
    let f = LowRankLu::new(dense(6, 6, &LOW_BB), 2, LOW_U.to_vec(), LOW_V.to_vec(), NC).unwrap();
    eachnear(&[f.small_rcond()], &LOW_SMALL, 1e-13);
    for (t, w) in [(Trans::No, &LOW_X), (Trans::Yes, &LOW_XT)] {
        let r = f.solve_refined(&LOW_B, t, NC).unwrap();
        near(&r.x, w, 1e-14);
        assert!(r.berr.len() == 2 && r.steps.len() == 2 && r.berr.iter().all(|e| *e < 5e-16));
    }
    // 1 + v'z = 0
    let one = || dense(1, 1, &[1.0]);
    let e = LowRankLu::new(one(), 1, vec![1.0], vec![-1.0], NC).unwrap_err();
    assert_eq!(e, Error::SmallMatrix { rcond: 0.0 });
    // S = 2^-52 from terms of size 1: nothing is left of it; 2^-48 is kept
    let e = |x: f64| LowRankLu::new(one(), 1, vec![1.0], vec![-1.0 + x], NC).map(|f| f.small_rcond());
    assert!(matches!(e(2f64.powi(-52)), Err(Error::SmallMatrix { .. })));
    eachnear(&[e(2f64.powi(-48)).unwrap()], &[2f64.powi(-49)], 1e-13);
    // a pivot of 1e-9 beside 1 is raised, one of 1e-7 isn't
    for (d, k) in [(1e-9, 1), (1e-7, 0)] {
        let a = BorderedMatrix::arrow(&[d], 1, vec![1.0], vec![1.0], vec![1.0]).unwrap();
        assert_eq!(BorderedLu::new(&a, NC).unwrap().boosted(), k);
    }
    // a column of size 1e-20 is only scaling
    let b = dense(2, 2, &[1., 1., 0., 1e-20]);
    let f = BorderedLu::new(&BorderedMatrix::new(b, 0, vec![], vec![], vec![]).unwrap(), NC).unwrap();
    let mut x = [1.0, 3.0];
    f.solve(&mut x, Trans::No, NC).unwrap();
    eachnear(&x, &[1.0, 2e20], 1e-15);
    // two tiny pivots, one border column: the second pass (8 eps) takes 1e-12, not 0
    let two = |d: f64| BorderedLu::new(&BorderedMatrix::arrow(&[d; 2], 1, vec![1., 2.], vec![1., 1.], vec![1.]).unwrap(), NC);
    assert_eq!(two(1e-12).unwrap().boosted(), 0);
    assert_eq!(two(0.0).unwrap_err(), Error::TooManyTinyPivots);
}

#[test]
fn blocks() {
    let a = BlockTri::new(4, 2, BLK_LO.to_vec(), BLK_DI.to_vec(), BLK_UP.to_vec(), false).unwrap();
    let f = BlockTriLu::new(&a, NC).unwrap();
    system(&a, &f, &BLK_B, &BLK_X, &BLK_XT, &BLK_INFO);
    eachnear(&[f.growth()], &BLK_GROWTH, 1e-13);
    let b = a.to_band().unwrap();
    assert_eq!((b.kl(), b.ku()), (3, 3));
    system(&b, &BandLu::new(&b, NC).unwrap(), &BLK_B, &BLK_X, &BLK_XT, &BLK_INFO);
    let a = BlockTri::new(4, 2, BLKC_LO.to_vec(), BLKC_DI.to_vec(), BLKC_UP.to_vec(), true).unwrap();
    let f = BlockCyclicLu::new(&a, NC).unwrap();
    system(&a, &f, &BLKC_B, &BLKC_X, &BLKC_XT, &BLKC_INFO);
    eachnear(&[f.small_rcond()], &BLKC_SMALL, 1e-13);
    assert!(BlockTriLu::new(&a, NC).is_err() && a.to_band().is_err());
    // one or two cyclic block rows: corner blocks fall on others and are added: [8] and [5 4; 3 7]
    for (l, d, u, b) in [(vec![1.], vec![5.], vec![2.], vec![8.]), (vec![1., 2.], vec![5., 7.], vec![3., 1.], vec![9., 10.])] {
        let a = BlockTri::new(d.len(), 1, l, d, u, true).unwrap();
        for f in [&BlockTriLu::new(&a, NC).unwrap() as &dyn Factor, &BlockCyclicLu::new(&a, NC).unwrap()] {
            let mut x = b.clone();
            f.solve(&mut x, Trans::No, NC).unwrap();
            near(&x, &vec![1.0; b.len()], 1e-15);
        }
    }
    // pivoting inside a block
    let a = BlockTri::new(1, 2, vec![0.; 4], vec![1e-20, 1., 1., 1.], vec![0.; 4], false).unwrap();
    let mut x = [1.0, 3.0];
    BlockTriLu::new(&a, NC).unwrap().solve(&mut x, Trans::No, NC).unwrap();
    near(&x, &[2.0, 1.0], 1e-15);
    // [[t, 1], [1, t]]: block LU fails for small t, band LU doesn't
    let t = |t: f64| BlockTri::new(2, 1, vec![0., 1.], vec![t, t], vec![1., 0.], false).unwrap();
    assert_eq!(BlockTriLu::new(&t(0.0), NC).unwrap_err(), Error::SingularBlock { block: 0 });
    assert!(matches!(BlockTriLu::new(&t(1e-5), NC), Err(Error::Growth { growth }) if (growth / 1e10 - 1.0).abs() < 1e-9));
    eachnear(&[BlockTriLu::new(&t(1e-3), NC).unwrap().growth()], &[1e6 - 1.0], 1e-9);
    BandLu::new(&t(0.0).to_band().unwrap(), NC).unwrap();
    assert!(BlockTri::new(1, 0, vec![], vec![], vec![], false).is_err());
}

/// Blocks of any order: 3 block rows of order 100, second differences of a grid (diagonal 4, neighbours -1), plain and cyclic; x is known.
#[test]
fn large_blocks() {
    let (nb, m) = (3, 100);
    let block = |f: &dyn Fn(usize, usize) -> f64| (0..m * m).map(|k| f(k % m, k / m)).collect::<Vec<f64>>();
    let one = block(&|i, j| if i == j { -1.0 } else { 0.0 });
    let mid = block(&|i, j| if i == j { 4.5 } else if i.abs_diff(j) == 1 { -1.0 } else { 0.0 });
    for cyclic in [false, true] {
        let row = |b: &[f64], out: usize| (0..nb).flat_map(|i| if i == out && !cyclic { vec![0.0; m * m] } else { b.to_vec() }).collect::<Vec<f64>>();
        let a = BlockTri::new(nb, m, row(&one, 0), row(&mid, nb), row(&one, nb - 1), cyclic).unwrap();
        let x: Vec<f64> = (0..nb * m).map(|i| (i % 7) as f64 - 3.0).collect();
        let mut b = vec![0.0; nb * m];
        a.entries(&mut |i, j, v| b[i] += v * x[j], &mut |_| Ok(())).unwrap();
        let asked = std::cell::Cell::new(0);
        let ask = || { asked.set(asked.get() + 1); false };
        if cyclic { BlockCyclicLu::new(&a, &ask).unwrap().solve(&mut b, Trans::No, NC).unwrap() } else { BlockTriLu::new(&a, &ask).unwrap().solve(&mut b, Trans::No, NC).unwrap() };
        near(&b, &x, 1e-13);
        // (a large block is not one step: about 3 m^3 operations a block row, asked every 2^16)
        assert!(asked.get() > 40, "{}", asked.get());
    }
}

/// Wilkinson's matrix: 1 on the diagonal and in the last column, -1 below the diagonal; elimination doubles the last column
/// at every step, so the growth is 2^(m-1) by hand, all of it inside one block.
#[test]
fn growth_inside_a_block() {
    let wilk = |m: usize| -> Vec<f64> {
        (0..m * m).map(|k| (k % m, k / m)).map(|(i, j)| if i == j || j == m - 1 { 1.0 } else if i > j { -1.0 } else { 0.0 }).collect()
    };
    let one = |m: usize| BlockTri::new(1, m, vec![0.0; m * m], wilk(m), vec![0.0; m * m], false).unwrap();
    for m in [2, 20, 27] {
        assert_eq!(BlockTriLu::new(&one(m), NC).unwrap().growth(), 2f64.powi(m as i32 - 1));
    }
    for m in [28, 64] {
        assert_eq!(BlockTriLu::new(&one(m), NC).unwrap_err(), Error::Growth { growth: 2f64.powi(m as i32 - 1) });
    }
    // it counts wherever the block stands, together with the growth between the blocks: 2 I, W, 2 I (m = 20) has 2^19;
    // a lower block 4 I beside U = 2 I gives max|L| = 2, and max|A| = max|U| = 20 (W's last row)
    let m = 20;
    let eye = |v: f64| (0..m * m).map(|k| if k % (m + 1) == 0 { v } else { 0.0 }).collect::<Vec<_>>();
    for (at, low, want) in [(0, 0.0, 19), (1, 0.0, 19), (2, 0.0, 19), (1, 4.0, 20)] {
        let mut d = [eye(2.0), eye(2.0), eye(2.0)];
        d[at] = wilk(m);
        let l = [eye(0.0), eye(low), eye(0.0)].concat();
        let a = BlockTri::new(3, m, l.clone(), d.concat(), vec![0.0; 3 * m * m], false).unwrap();
        assert_eq!(BlockTriLu::new(&a, NC).unwrap().growth(), 2f64.powi(want), "{at}");
    }
    // the pivots' rows can be smaller than the block: [2 2; 1 3] -> [2 2; 0 2]; that isn't growth below 1
    let a = BlockTri::new(1, 2, vec![0.0; 4], vec![2.0, 1.0, 2.0, 3.0], vec![0.0; 4], false).unwrap();
    assert_eq!(BlockTriLu::new(&a, NC).unwrap().growth(), 1.0);
    // the largest number of U beside the diagonal: [1 0 1; -1 1 1; -1 1 1/2] -> [1 0 1; 0 1 2; 0 0 -1/2]
    let a = BlockTri::new(1, 3, vec![0.0; 9], vec![1.0, -1.0, -1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 0.5], vec![0.0; 9], false).unwrap();
    assert_eq!(BlockTriLu::new(&a, NC).unwrap().growth(), 2.0);
    // where it is refused, band LU with refinement finds x; its own growth says what the plain solve can lose
    let a = one(64);
    let b = a.to_band().unwrap();
    let f = BandLu::new(&b, NC).unwrap();
    assert_eq!(f.growth(), 2f64.powi(63));
    let x: Vec<f64> = (0..64).map(|i| (i % 5) as f64 - 2.0 + if i % 2 == 0 { 0.125 } else { 0.0 }).collect();
    for t in [Trans::No, Trans::Yes] {
        let y = b.matvec(&x, t).unwrap();
        near(&solve_refined(&b, &f, &y, t, NC).unwrap().x, &x, 1e-13);
        // the same matrix for the two methods that report no growth
        let data = (0..64 * 64).map(|k| b.get(k / 64, k % 64)).collect();
        let c = AbdMatrix::new(vec![AbdBlock { nrows: 64, ncols: 64, shift: 64, data }]).unwrap();
        near(&solve_refined(&c, &AbdLu::new(&c, NC).unwrap(), &y, t, NC).unwrap().x, &x, 1e-13);
        let c = CyclicBand::new(64, 0, 63, (0..64 * 64).map(|k| b.get(k / 64, (k / 64 + k % 64) % 64)).collect()).unwrap();
        near(&solve_refined(&c, &CyclicLu::new(&c, CyclicMethod::Folded, NC).unwrap(), &y, t, NC).unwrap().x, &x, 1e-13);
    }
}

#[test]
fn almost_block_diagonal() {
    let mut at = 0;
    let blocks: Vec<AbdBlock> = [(3, 4, 2), (2, 4, 2), (3, 4, 4)]
        .iter()
        .map(|&(nrows, ncols, shift)| {
            let data = ABD_DATA[at..at + nrows * ncols].to_vec();
            at += nrows * ncols;
            AbdBlock { nrows, ncols, shift, data }
        })
        .collect();
    let a = AbdMatrix::new(blocks).unwrap();
    let f = AbdLu::new(&a, NC).unwrap();
    system(&a, &f, &ABD_B, &ABD_X, &ABD_XT, &ABD_INFO);
    check_det(f.det(), ABD_INFO[0]);
    // [[t, 1], [1, 1]]: the second row must be the first pivot; one interchange
    let one = |t: f64| AbdMatrix::new(vec![AbdBlock { nrows: 2, ncols: 2, shift: 2, data: vec![t, 1., 1., 1.] }]).unwrap();
    let f = AbdLu::new(&one(1e-20), NC).unwrap();
    let mut x = [1.0, 3.0];
    f.solve(&mut x, Trans::No, NC).unwrap();
    near(&x, &[2.0, 1.0], 1e-15);
    assert_eq!(AbdLu::new(&one(0.0), NC).unwrap().det().value(), -1.0);
    let b = |nrows, ncols, shift| AbdBlock { nrows, ncols, shift, data: vec![1.0; nrows * ncols] };
    assert_eq!(AbdLu::new(&AbdMatrix::new(vec![b(1, 3, 2), b(2, 1, 1)]).unwrap(), NC).unwrap_err(), Error::Structure { block: 0 });
    assert_eq!(AbdLu::new(&AbdMatrix::new(vec![b(2, 2, 2)]).unwrap(), NC).unwrap_err(), Error::ZeroPivot { index: 1 });
    // more equations than unknowns so far: singular by its shape, refused before any work
    let tall = AbdMatrix::new(vec![b(1, 1, 1), b(3, 2, 1), b(1, 1, 1), b(0, 1, 1), b(0, 1, 1)]);
    assert_eq!(AbdLu::new(&tall.unwrap(), NC).unwrap_err(), Error::Structure { block: 1 });
    // blocks without equations: ten columns wait for the end, nothing is stored for them on the way
    let first: Vec<f64> = (0..100).map(|k| if k % 11 == 0 { 9.0 } else { (k % 7) as f64 / 8.0 }).collect();
    let mut v = vec![AbdBlock { nrows: 10, ncols: 10, shift: 0, data: first }];
    v.extend((0..50).map(|_| b(0, 10, 0)));
    v.extend([b(0, 10, 4), b(0, 6, 6)]);
    let a = AbdMatrix::new(v).unwrap();
    let f = AbdLu::new(&a, NC).unwrap();
    // 4*10 + 6*4 numbers for the first stage, 6*6 for the second: count the decimal points
    assert_eq!(format!("{f:?}").matches('.').count(), 100, "{f:?}");
    for t in [Trans::No, Trans::Yes] {
        let mut x: Vec<f64> = (0..10).map(|i| i as f64 - 3.0).collect();
        let want = x.clone();
        let e: Vec<f64> = (0..100).map(|k| if k % 11 == 0 { 9.0 } else { (k % 7) as f64 / 8.0 }).collect();
        x = (0..10).map(|i| (0..10).map(|j| (if t == Trans::No { e[i * 10 + j] } else { e[j * 10 + i] }) * want[j]).sum()).collect();
        f.solve(&mut x, t, NC).unwrap();
        near(&x, &want, 1e-15 * 4.0);
    }
}

#[test]
fn eigenvalues() {
    let all = |d: &[f64], e: &[f64]| eigenvalues_in(d, e, f64::NEG_INFINITY, f64::INFINITY, NC).unwrap();
    near(&all(&IND_D, &IND_DL), &IND_EIG, 1e-15);
    // the entry's value: 2 - 2 cos(pi/6) = 2 - sqrt 3
    let (d, e) = ([2.0; 5], [-1.0; 4]);
    let v = eigenvalues_in(&d, &e, 0.0, 1.5, NC).unwrap();
    near(&v, &[0.2679491924311227, 1.0], 1e-15);
    // (lo, hi]: 2 is an eigenvalue
    let c = |x| sturm_count(&d, &e, x, NC).unwrap();
    assert_eq!((c(0.2), c(1.5), c(2.0 - 1e-9), c(2.0), c(9.0), c(f64::INFINITY)), (0, 2, 2, 3, 5, 5));
    assert_eq!(eigenvalues_in(&d, &e, 2.0, 3.5, NC).unwrap().len(), 1);
    assert_eq!(all(&[1.0, 1.0, 1.0], &[0.0, 0.0]).len(), 3);
    let s = 2f64.powi(700);
    let big = all(&d.map(|v| v * s), &e.map(|v| v * s));
    let small = all(&d.map(|v| v / s), &e.map(|v| v / s));
    let one = all(&d, &e);
    assert_eq!(big, one.iter().map(|v| v * s).collect::<Vec<_>>());
    assert_eq!(small, one.iter().map(|v| v / s).collect::<Vec<_>>());
    for (c, w) in [
        (Corner::Plain, &EIG_PLAIN),
        (Corner::OneMinus, &EIG_ONEM),
        (Corner::OnePlus, &EIG_ONEP),
        (Corner::BothMinus, &EIG_BOTHM),
        (Corner::BothPlus, &EIG_BOTHP),
        (Corner::Mixed, &EIG_MIXED),
    ] {
        near(&toeplitz_eigenvalues(5, 2.0, 1.0, 4.5, c).unwrap(), w, 1e-15);
    }
    // complex eigenvalues, whichever of the two is negative
    for (a, c) in [(2.0, -4.5), (-2.0, 4.5)] {
        assert_eq!(toeplitz_eigenvalues(5, a, 1.0, c, Corner::Plain), Err(Error::Shape("the off-diagonal entries must have the same sign")));
    }
    assert_eq!(MAX_ELEMENTS, 1 << 31);
}

/// Good matrices (condition below 10) whose part without the border has an inverse growing like 2^n and faster:
/// the plain solve must be right, or refuse.
#[test]
fn growing_band_part() {
    let x = |n: usize| (0..n).map(|i| (i * i % 11) as f64 - 4.0).collect::<Vec<_>>();
    // sum_k row[k] x[i + k], and the transpose
    let mul = |row: &[f64], x: &[f64], t: Trans| -> Vec<f64> {
        let n = x.len();
        let at = |i: usize, k: usize| if t == Trans::No { (i + k) % n } else { (i + n - k) % n };
        (0..n).map(|i| row.iter().enumerate().map(|(k, a)| a * x[at(i, k)]).sum()).collect()
    };
    let circulant = |row: &[f64], n: usize| CyclicBand::new(n, 0, row.len() - 1, row.repeat(n)).unwrap();
    for (row, n) in [(&[1.0, 2.0][..], 20), (&[1.0, 2.0], 32), (&[1.0, 2.0], 45), (&[0.125, 0.375, 1.25], 20), (&[0.125, 0.375, 1.25], 30)] {
        let a = circulant(row, n);
        for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
            let f = CyclicLu::new(&a, m, NC).unwrap();
            for t in [Trans::No, Trans::Yes] {
                let mut y = mul(row, &x(n), t);
                f.solve(&mut y, t, NC).unwrap();
                near(&y, &x(n), 1e-14);
            }
        }
    }
    // rows where b and all of x are zero but for rounding: |b - Ax| is then as large as |A||x| there (berr 0.05 for a right x),
    // and only small compared with the row's size. x[i-1] + 3 x[i] = b[i], x[i] = (3 i^2 + i) mod 7 - 3
    let a = CyclicBand::new(8, 1, 1, [1.0, 3.0, 0.0].repeat(8)).unwrap();
    let x0: Vec<f64> = (0..8).map(|i| ((3 * i * i + i) % 7) as f64 - 3.0).collect();
    let b: Vec<f64> = (0..8).map(|i| x0[(i + 7) % 8] + 3.0 * x0[i]).collect();
    let f = CyclicLu::new(&a, CyclicMethod::Bordered, NC).unwrap();
    let mut y = b.clone();
    f.solve(&mut y, Trans::No, NC).unwrap();
    near(&y, &x0, 1e-15);
    assert!(backward_error(&a, &y, &b, Trans::No, NC).unwrap() > 1e-3);
    // nothing can be saved here: refused; Folded doesn't mind
    for (row, n) in [(&[1.0, 2.0][..], 199), (&[0.1, 0.4, 1.25], 40), (&[0.1, 0.4, 1.25], 58)] {
        let a = circulant(row, n);
        assert!(matches!(CyclicLu::new(&a, CyclicMethod::Bordered, NC), Err(Error::Growth { growth }) if growth > 4096.0), "{n}");
        let mut y = mul(row, &x(n), Trans::No);
        CyclicLu::new(&a, CyclicMethod::Folded, NC).unwrap().solve(&mut y, Trans::No, NC).unwrap();
        near(&y, &x(n), 1e-14);
    }
    // the same circulant (1, 2) as a bordered and as a block-cyclic matrix
    for (n, good) in [(30, true), (45, true), (120, false)] {
        let mut b = BandMatrix::zeros(n - 1, n - 1, 0, 1).unwrap();
        for i in 0..n - 1 {
            b.set(i, i, 1.0).unwrap();
            if i > 0 {
                b.set(i - 1, i, 2.0).unwrap();
            }
        }
        let (mut e, mut f) = (vec![0.0; n - 1], vec![0.0; n - 1]);
        (e[n - 2], f[0]) = (2.0, 2.0);
        let b = BorderedLu::new(&BorderedMatrix::new(b, 1, e, f, vec![1.0]).unwrap(), NC).unwrap();
        let c = BlockTri::new(n, 1, vec![0.0; n], vec![1.0; n], vec![2.0; n], true).unwrap();
        let c = BlockCyclicLu::new(&c, NC).unwrap();
        for f in [&b as &dyn Factor, &c] {
            for t in [Trans::No, Trans::Yes] {
                let mut y = mul(&[1.0, 2.0], &x(n), t);
                match f.solve(&mut y, t, NC) {
                    Ok(()) => near(&y, &x(n), 1e-14),
                    Err(e) => assert!(!good && matches!(e, Error::Growth { .. }), "{n} {e:?}"),
                }
            }
        }
        if !good {
            // (integers hide it: every operation is exact)
            let y: Vec<f64> = x(n).iter().map(|v| v / 10.0).collect();
            assert!(matches!(b.solve(&mut y.clone(), Trans::No, NC), Err(Error::Growth { .. })));
            assert!(matches!(c.solve(&mut y.clone(), Trans::No, NC), Err(Error::Growth { .. })));
        }
    }
}

/// Small matrices whose test sums overflow: refused, not "condition 1". (Condition 1e178 by exact arithmetic.)
#[test]
fn small_matrix_overflow() {
    let (k1, k2, t) = (f64::from_bits(0x6141121f1c13fd92), f64::from_bits(0xe153ea79a0c1fd2a), 1e-160);
    let lower = vec![1., 0., 0., 1., 0., 0., 0., 0., 0., k2, k2, 0.];
    let diag = vec![3., 0., 0., 3., 7., 0., 0., 7., t, 0., 0., t];
    let upper = vec![0., 0., 0., 0., 1., 0., 0., 1., 0., k1, k1, 0.];
    let a = BlockTri::new(3, 2, lower, diag, upper, true).unwrap();
    assert_eq!(BlockCyclicLu::new(&a, NC).unwrap_err(), Error::SmallMatrix { rcond: 0.0 });
    let b = || dense(4, 4, &(0..16).map(|k| if k % 5 == 0 { 2f64.powi(-20) } else { 0.0 }).collect::<Vec<_>>());
    let (e, f) = (vec![0., 0., 1., -1., 1., -1., 0., 0.], vec![1., 1., 0., 0., 0., 0., 1., 1.]);
    let g = 2f64.powi(-1010);
    let a = BorderedMatrix::new(b(), 2, e, f, vec![g, 0., 0., g]).unwrap();
    assert_eq!(BorderedLu::new(&a, NC).unwrap_err(), Error::SmallMatrix { rcond: 0.0 });
}

/// Columns, whole matrices and right-hand sides near the ends of the range.
#[test]
fn far_from_one() {
    for (s, want) in [(1e-162, &COLS_162), (1e-200, &COLS_200)] {
        let v = tridiag_inverse_band(&t3(&[1., s, s], &[4., 5. * s, 6. * s, 7.], &[s, s, 1.]), NC).unwrap();
        eachnear(&[v.dl, v.d, v.du].concat(), want, 1e-14);
    }
    // second differences, n = 100: |A| = 4, |A^-1| = 50*51/2, whatever the factor
    for s in [1e-306, 1.0, 1e300, 4e307] {
        let a = Tridiag::symmetric(vec![2.0 * s; 100], vec![-s; 99]).unwrap();
        let f = TriLu::new(a.clone(), NC).unwrap();
        eachnear(&[rcond(&a, &f, false, NC).unwrap(), rcond(&a, &f, true, NC).unwrap()], &[1.0 / 5100.0; 2], 1e-12);
    }
    let a = Tridiag::symmetric(vec![2.4e-308; 5], vec![0.0; 4]).unwrap();
    assert_eq!(rcond(&a, &TriLu::new(a.clone(), NC).unwrap(), true, NC), Ok(1.0));
    let c = |s: f64| CyclicBand::tridiagonal(&[s; 6], &[4.0 * s; 6], &[s; 6]).unwrap();
    for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
        // the solution would be 1.7e309
        assert_eq!(CyclicLu::new(&c(1e-300), m, NC).unwrap().solve(&mut [1e10; 6], Trans::No, NC), Err(Error::Overflow));
        for s in [2f64.powi(-1000), 2f64.powi(1000)] {
            let mut x = [6.0 * s; 6];
            CyclicLu::new(&c(s), m, NC).unwrap().solve(&mut x, Trans::Yes, NC).unwrap();
            near(&x, &[1.0; 6], 1e-15);
        }
    }
    // numbers of very different size in one right-hand side: the solution for the large one alone
    for m in [CyclicMethod::Folded, CyclicMethod::Bordered] {
        let f = CyclicLu::new(&c(1.0), m, NC).unwrap();
        let (mut x, mut y) = ([1.0, 0.0, 0.0, 0.0, 0.0, 0.0], [1e250, 0.0, 0.0, 1e-250, 0.0, 0.0]);
        f.solve(&mut x, Trans::No, NC).unwrap();
        f.solve(&mut y, Trans::No, NC).unwrap();
        near(&y.map(|v| v / 1e250), &x, 1e-15);
    }
    let k = |v: f64| BlockTri::new(4, 1, vec![v; 4], vec![4.0 * v; 4], vec![v; 4], true).unwrap();
    for s in [2f64.powi(-1000), 2f64.powi(1000)] {
        let mut x = [6.0 * s; 4];
        BlockCyclicLu::new(&k(s), NC).unwrap().solve(&mut x, Trans::No, NC).unwrap();
        near(&x, &[1.0; 4], 1e-15);
    }
    // second differences plus 2^-30, times 2^-1000: x = (1, 1, 1, 1) from b = 2^-1030; b brought to 1 would give x = 2^1030
    let (s, d) = (2f64.powi(-1000), 2f64.powi(-30));
    let a = BlockTri::new(4, 1, vec![-s; 4], vec![(2.0 + d) * s; 4], vec![-s; 4], true).unwrap();
    let mut x = [d * s; 4];
    BlockCyclicLu::new(&a, NC).unwrap().solve(&mut x, Trans::No, NC).unwrap();
    near(&x, &[1.0; 4], 1e-6);
    // 2^-1040, below the normal range
    let d = Tridiag::symmetric(vec![2f64.powi(-600), 2f64.powi(-440)], vec![0.0]).unwrap();
    assert_eq!(TriLu::new(d, NC).unwrap().det().value(), f64::from_bits(1 << 34));
}

/// Numbers on the way beyond the range. The answers are exact rational arithmetic (`WIDE_*`) or whole numbers.
#[test]
fn determinant_of_wide_two_by_two_pivots() {
    for (k, (d, e)) in [
        (&[0.0, 1.7e308][..], &[0.5][..]),
        (&[0.0, 1.7e308], &[0.25]),
        (&[0.0, 1e300], &[1e-10]),
        (&[5e-322, 1e300], &[1e-10]),
        (&[5e-322, 1e300, 1.0], &[1e-10, 1.0]),
    ]
    .into_iter()
    .enumerate()
    {
        let f = SymTriLdl::new(d.to_vec(), e.to_vec(), NC).unwrap();
        eachnear(&[f.det().value(), f.det().ln_abs()], &[WIDE_DET[k], WIDE_LN[k]], 1e-13);
        assert_eq!(f.inertia(), Inertia { positive: d.len() - 1, negative: 1 });
        let g = TriLu::new(Tridiag::symmetric(d.to_vec(), e.to_vec()).unwrap(), NC).unwrap();
        eachnear(&[g.det().value()], &[WIDE_DET[k]], 1e-13);
    }
}

#[test]
fn overflow_is_not_called_singular() {
    let m = 1e308;
    // determinant 1; U[1, 1] = 2e308
    let (l, d, u) = ([1.0, 1.0], [-1.0, m, 0.0], [m, 1.0]);
    let rows = vec![-1., m, 0., 1., m, 1., 0., 1., 0.];
    let a = BandMatrix::from_dense(&MatView::row_major(&rows, 3, 3).unwrap()).unwrap();
    assert_eq!(TriLu::new(t3(&l, &d, &u), NC).unwrap_err(), Error::Overflow);
    assert_eq!(BandLu::new(&a, NC).unwrap_err(), Error::Overflow);
    let abd = AbdMatrix::new(vec![AbdBlock { nrows: 3, ncols: 3, shift: 3, data: rows }]).unwrap();
    assert_eq!(AbdLu::new(&abd, NC).unwrap_err(), Error::Overflow);
    let one = BlockTri::new(1, 3, vec![0.; 9], a.to_dense().unwrap(), vec![0.; 9], false).unwrap();
    assert_eq!(BlockTriLu::new(&one, NC).unwrap_err(), Error::Overflow);
    let st = batch_solve(3, 1, &mut l.to_vec(), &mut d.to_vec(), &mut u.to_vec(), &mut [1.0; 3], NC).unwrap();
    assert_eq!(st, [BatchStatus::Overflow]);
    // the same matrix with a row and column (0, 0, 0, 1) after it: the zero pivot isn't the last one
    let (l, d, u) = ([1.0, 1.0, 0.0], [-1.0, m, 0.0, 1.0], [m, 1.0, 0.0]);
    assert_eq!(TriLu::new(t3(&l, &d, &u), NC).unwrap_err(), Error::Overflow);
    let st = batch_solve(4, 1, &mut l.to_vec(), &mut d.to_vec(), &mut u.to_vec(), &mut [1.0; 4], NC).unwrap();
    assert_eq!(st, [BatchStatus::Overflow]);
    // symmetric, determinant 1e308, second pivot 2.7e308
    let f = SymTriLdl::new(vec![-m, 1.7e308, 0.0], vec![m, 1.0], NC);
    assert_eq!(f.unwrap_err(), Error::Overflow);
    // positive definite, 1.5e308 - 0.01/1e-310 = 5e307, but the multiplier is 1e309
    let (d, e) = (vec![1e-310, 1.5e308], vec![0.1]);
    assert_eq!(SpdTri::new(d.clone(), e.clone(), NC).unwrap_err(), Error::Overflow);
    assert_eq!(Thomas::new(Tridiag::symmetric(d, e).unwrap(), NC).unwrap_err(), Error::Overflow);
    // still said when it is true: 1 - 1e308^2 < 0 even though the square overflows
    assert_eq!(SpdTri::new(vec![1.0, 1.0], vec![m], NC).unwrap_err(), Error::NotPositiveDefinite { index: 1 });
    // a block whose row sum is 2e308: the growth can't be measured
    let wide = BlockTri::new(2, 2, vec![0.; 8], vec![1., 0., 0., 1., 1., 0., 0., 1.], vec![m, 0., m, 0., 0., 0., 0., 0.], false).unwrap();
    assert_eq!(BlockTriLu::new(&wide, NC).unwrap_err(), Error::Overflow);
}

#[test]
fn eigenvalues_of_the_zero_matrix() {
    assert_eq!(eigenvalues_in(&[0.0], &[], -0.0401603053652045, 0.28134492393559973, NC).unwrap(), [0.0]);
    assert_eq!(eigenvalues_in(&[0.0; 3], &[0.0; 2], -1.0, 0.0, NC).unwrap(), [0.0; 3]);
    assert!(eigenvalues_in(&[0.0; 3], &[0.0; 2], 0.0, 1.0, NC).unwrap().is_empty());
}

/// Limits and corrections that only show in special matrices. The answers follow by hand (exact numbers), as said at each.
#[test]
fn special_matrices() {
    // the inverse has 1-norm 12 (its second largest column 9), the matrix 16; the estimator needs its second sign vector to see 12
    let a = dense(4, 4, &[0., 5., -2., 9., 1., 3., 0., 4., 1., 0., 1., -1., 0., -2., 1., -3.]);
    eachnear(&[rcond(&a, &BandLu::new(&a, NC).unwrap(), false, NC).unwrap()], &[1.0 / 192.0], 1e-12);
    // [1 1 0; 1 1 1; 0 1 1]: determinant -1, eigenvalues 1 and 1 -+ sqrt 2; a 2x2 pivot first would be singular
    let f = SymTriLdl::new(vec![1.0; 3], vec![1.0; 2], NC).unwrap();
    assert_eq!((f.det().value(), f.inertia()), (-1.0, Inertia { positive: 2, negative: 1 }));
    let mut b = [3.0, 6.0, 5.0];
    f.solve(&mut b, Trans::No, NC).unwrap();
    near(&b, &[1.0, 2.0, 3.0], 1e-15);
    // diagonal 1, 2^54 (8 times): the trace of the inverse is 1 + 2^-51, a plain sum from the left gives 1
    let mut d = vec![2f64.powi(54); 9];
    d[0] = 1.0;
    let s = SymBand::from_lapack(9, 0, &MatView::row_major(&d, 1, 9).unwrap(), Uplo::Lower, Unused::MustBeZero).unwrap();
    let want = 1.0 + 2f64.powi(-51);
    assert_eq!(BandChol::new(&s, NC).unwrap().trace_inverse(NC), Ok(want));
    assert_eq!(tridiag_inverse_band(&t3(&[0.0; 8], &d, &[0.0; 8]), NC).unwrap().trace, want);
    // eigenvalues 3/2 (1 + 2 cos(k pi/4)); the entries' exponent is odd
    let r = 2f64.sqrt();
    near(&eigenvalues_in(&[1.5; 3], &[1.5; 2], -9.0, 9.0, NC).unwrap(), &[1.5 - 1.5 * r, 1.5, 1.5 + 1.5 * r], 1e-15);
    // no multipliers: the growth is max|U|/max|A| = 1
    let v = |x: f64| vec![x; 2];
    assert_eq!(BlockTriLu::new(&BlockTri::new(2, 1, v(0.0), v(2.0), v(0.0), false).unwrap(), NC).unwrap().growth(), 1.0);
    // any block order but 0
    let one = |m: usize| BlockTri::new(1, m, vec![0.0; m * m], vec![0.0; m * m], vec![0.0; m * m], false);
    assert!(one(65).is_ok());
    assert_eq!(one(0).unwrap_err(), Error::Shape("the block order must be at least 1"));
}

/// `from_columns` takes the numbers of `from_lapack` over; junk in the unused places is no part of the matrix.
#[test]
fn from_columns_is_from_lapack() {
    for (m, n) in [(0, 0), (1, 1), (5, 5), (3, 6), (6, 3), (2, 5), (7, 1), (1, 4)] {
        for kl in 0..m.max(1) {
            for ku in 0..n.max(1) {
                let w = kl + ku + 1;
                let a: Vec<f64> = (0..n * w).map(|i| i as f64 + 1.0).collect();
                let want = BandMatrix::from_lapack(m, n, kl, ku, &MatView::col_major(&a, w, n).unwrap(), Unused::Ignore).unwrap();
                let junk: Vec<f64> = (0..n * w)
                    .map(|k| {
                        let (r, j) = (k % w, k / w);
                        if r + j >= ku && r + j - ku < m { a[k] } else { f64::NAN }
                    })
                    .collect();
                assert_eq!(BandMatrix::from_columns(m, n, kl, ku, junk).unwrap(), want, "{m} {n} {kl} {ku}");
                if ku == 0 && m == n {
                    let v = MatView::col_major(&a, w, n).unwrap();
                    assert_eq!(SymBand::from_columns(n, kl, a.clone()).unwrap(), SymBand::from_lapack(n, kl, &v, Uplo::Lower, Unused::Ignore).unwrap());
                }
            }
        }
    }
    assert!(BandMatrix::from_columns(3, 3, 3, 0, vec![0.0; 12]).is_err() && BandMatrix::from_columns(3, 3, 1, 1, vec![0.0; 8]).is_err());
    assert_eq!(BandMatrix::from_columns(2, 2, 0, 0, vec![1.0, f64::INFINITY]), Err(Error::NonFinite { index: 1 }));
}
