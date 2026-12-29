//! CUR: A ~ C U R with C some columns of A, R some rows, and U = C^+ A R^+, the best U in the Frobenius norm for these C and R.

use crate::core::{check_arguments, factor, in_range, scaled, Options, Pick, Quality, Scaled, StrongRrqr};
use crate::id::{adjoint, take, Error};
use crate::residual::{error_of, product_error, Care, Product, LOW};
use crate::scalar::{nrm2, nrm2_asked, scale2, Ctx, Scalar};
use crate::tri::{inverse, solve_upper};
use crate::types::{size, Mat, RqError};

#[derive(Clone, Debug, PartialEq)]
pub struct Cur<T> {
    /// the columns of C, in pivot order
    pub cols: Vec<usize>,
    /// the rows of R, in pivot order
    pub rows: Vec<usize>,
    /// cols.len() x rows.len()
    pub u: Mat<T>,
    /// of A - C U R for the U returned. `fro` and `rel` include a bound for the rounding errors of the difference itself: they are not below the true ones, but for the last roundings
    /// (SPEC.md); with k past the rank they can be far above them
    pub error: Error,
    /// of A - (C C^+) A (R^+ R), computed with orthonormal bases of C's and R's ranges: what the choice of columns and rows costs, without U's conditioning
    pub projection_error: Error,
    /// ||R11||_F ||R11^-1||_F for C's triangle: at least the condition number of C and at most cols.len() times it, but for rounding
    pub cond_c: f64,
    /// the same for R
    pub cond_r: f64,
    pub col_quality: Quality,
    pub row_quality: Quality,
}

/// ||r||_F ||r^-1||_F for the triangle
fn cond<T: Scalar>(cx: &mut Ctx, f: &StrongRrqr<T>) -> Result<f64, RqError> {
    let r = f.r11_scaled();
    let x = inverse(cx, r, f.k(), |_| 1.0)?;
    let (a, b) = (nrm2(r), nrm2(&x));
    Ok(if f.k() == 0 { 1.0 } else if a.is_finite() && b.is_finite() { a * b } else { f64::INFINITY })
}

/// Columns by the strong rank-revealing QR factorization of A (by `pick`), as many rows by that of A^H, and U.
pub fn cur<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, cancel: &dyn Fn() -> bool) -> Result<Cur<T>, RqError> {
    let (m, n) = (a.rows(), a.cols());
    check_arguments(m, n, pick, opts)?;
    let s = scaled(a, cancel)?;
    let mut cx = Ctx::new(cancel);
    let cx = &mut cx;
    let ah = adjoint(cx, &s.a, m, n)?;
    let fc = {
        let mut w = cx.zeros::<T>(s.a.len())?;
        w.copy_from_slice(&s.a);
        factor(cx, m, n, Scaled { a: w, up: s.up, small: s.small }, pick, opts, true)?
    };
    let kc = fc.k();
    let fr = factor(cx, n, m, Scaled { a: ah, up: s.up, small: s.small }, Pick::Rank(kc), opts, true)?;
    let kr = fr.k();
    // B = Qc^H A Qr = [R11 R12] P^T Qr, with C = Qc R11 and R^H = Qr R11'
    let mut top = cx.zeros::<T>(size(kc, n)?)?;
    if kc > 0 {
        for (j, p) in fc.perm().iter().enumerate() {
            cx.ask(j, kc)?;
            let from = if j < kc { &fc.r11_scaled()[j * kc..(j + 1) * kc] } else { &fc.rest_scaled()[(j - kc) * m..(j - kc) * m + kc] };
            top[p * kc..(p + 1) * kc].copy_from_slice(from);
        }
    }
    let (qc, qr) = (fc.q(kc, cancel)?, fr.q(kr, cancel)?);
    let mut b = cx.zeros::<T>(size(kc, kr)?)?;
    let some = kc > 0 && kr > 0;
    if some {
        T::gemm(cx, false, kc, kr, n, &top, kc, qr.data(), n, &mut b, kc)?;
    }
    let norm = nrm2_asked(cancel, &s.a)?;
    // A - Qc B Qr^H
    let bh = adjoint(cx, &b, kc, kr)?;
    let mut e = cx.zeros::<T>(size(m, n)?)?;
    e.copy_from_slice(&s.a);
    if some {
        let mut y = cx.zeros::<T>(size(n, kc)?)?;
        T::gemm(cx, false, n, kc, kr, qr.data(), n, &bh, kr, &mut y, n)?;
        let y = adjoint(cx, &y, n, kc)?;
        T::gemm(cx, true, m, n, kc, qc.data(), m, &y, kc, &mut e, m)?;
    }
    let projection_error = error_of(cx, &e, m, n, s.up, norm)?;
    // U = R11^-1 B R11'^-H, held 2^up too small
    solve_upper(cx, fc.r11_scaled(), kc, kc, &mut b, kc, kr)?;
    let mut bh = adjoint(cx, &b, kc, kr)?;
    solve_upper(cx, fr.r11_scaled(), kr, kr, &mut bh, kr, kc)?;
    let mut u = adjoint(cx, &bh, kr, kc)?;
    u.iter_mut().for_each(|x| *x = scale2(*x, s.up));
    let u = in_range(Mat::new(kc, kr, u)?)?;
    // A - C U R from the U returned, its last rounding included: (C 2^(up - 600)) (U 2^-up) (R 2^up)
    let us = {
        let mut w = cx.zeros::<T>(u.data().len())?;
        w.iter_mut().zip(u.data()).for_each(|(w, u)| *w = scale2(*u, -s.up));
        w
    };
    e.iter_mut().zip(&s.a).for_each(|(e, a)| *e = scale2(*a, LOW));
    let c = take(cx, &s.a, m, &fc.perm()[..kc])?;
    let mut r = cx.zeros::<T>(size(kr, n)?)?;
    if some {
        for (j, r) in r.chunks_exact_mut(kr).enumerate() {
            cx.ask(j, kr)?;
            r.iter_mut().zip(fr.perm()).for_each(|(r, i)| *r = s.a[j * m + i]);
        }
        let mut low = cx.zeros::<T>(c.len())?;
        low.iter_mut().zip(&c).for_each(|(l, c)| *l = scale2(*c, LOW));
        let mut cu = cx.zeros::<T>(size(m, kr)?)?;
        T::gemm(cx, false, m, kr, kc, &low, m, &us, kc, &mut cu, m)?;
        T::gemm(cx, true, m, n, kr, &cu, m, &r, kr, &mut e, m)?;
    }
    let error = product_error(cx, &|j, c| c.copy_from_slice(&s.a[j * m..(j + 1) * m]), (m, n), &Product { x: &c, y: Some(&us), z: &r, k: kc, l: kr }, e, LOW, s.up, norm, Care::Every)?;
    let (cond_c, cond_r) = (cond(cx, &fc)?, cond(cx, &fr)?);
    let (mut cols, _, col_quality) = fc.into_parts();
    let (mut rows, _, row_quality) = fr.into_parts();
    cols.truncate(kc);
    rows.truncate(kr);
    Ok(Cur { cols, rows, u, error, projection_error, cond_c, cond_r, col_quality, row_quality })
}
