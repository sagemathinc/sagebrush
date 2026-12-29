//! The polar decomposition: A = U P (right) or A = P U (left), P Hermitian positive semidefinite, U with orthonormal columns for
//! m >= n and orthonormal rows for m <= n. U is the same matrix on both sides.
//!
//! From the SVD A = W S V^H: U = W V^H, and P = V S V^H or W S W^H. Or by Newton's iteration X := (g X + X^-H / g) / 2 with
//! Higham's scaling (1986, algorithm Polar), on R of A = Q R if A isn't square; its answer is accepted only after his test (his
//! section 4): U^H U = I, U^H A Hermitian to rounding, and Cholesky's factorization of it exists; for A not square, also A = U P. If not, the SVD answers.

use crate::inverse::{adjoint, inverse, off_unitary, positive};
use svd_dense::parts::{apply_q, exponent, geqrf, largest, scale2, size, sq, svd_scaled, zeros, Ctx, Reflectors};
use svd_dense::{Mat, Method, Scalar, SvdError, Vectors};

/// Which side P is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PolarSide {
    /// A = U P, P n x n
    Right,
    /// A = P U, P m x m
    Left,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    /// from the singular value decomposition: any matrix
    Svd,
    /// Newton's iteration with scaling; the SVD if A is nearly singular or the answer fails its test
    Newton,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Polar<T> {
    /// m x n
    pub u: Mat<T>,
    /// exactly Hermitian, with a real diagonal; an entry over the largest double is infinite
    pub p: Mat<T>,
    /// The least singular value over the largest, as computed (0 for A = 0, 1 for an empty A); when Newton's iteration answered,
    /// a lower bound of it, too low by a factor of 2 min(m, n) at most. **U is determined by A only if A has full rank, and its error grows like
    /// max(m, n) eps / rcond**: with an rcond of max(m, n) eps or so U is one of many, and which one depends on rounding errors. (P is
    /// well determined always.) No rank is decided here.
    pub rcond: f64,
    /// Newton was asked for and the SVD answered
    pub fallback: bool,
    /// Newton's steps, 0 for the SVD
    pub steps: usize,
}

/// The polar decomposition of any matrix of finite numbers.
pub fn polar<T: Scalar>(a: &Mat<T>, side: PolarSide, how: How, cancel: &dyn Fn() -> bool) -> Result<Polar<T>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let np = if side == PolarSide::Right { n } else { m };
    // (refused before any work)
    size::<T>(np, np)?;
    let (big, finite) = largest(a.data());
    if !finite {
        return Err(SvdError::NotFinite);
    }
    if m == 0 || n == 0 {
        return Ok(Polar { u: Mat::zeros(m, n)?, p: Mat::zeros(np, np)?, rcond: 1.0, fallback: false, steps: 0 });
    }
    if how == How::Newton && big > 0.0 {
        if let Some(r) = newton(a, side, exponent(big), cancel)? {
            return Ok(r);
        }
    }
    let r = svd_scaled(a, Vectors::Thin, Method::DivideAndConquer, cancel)?;
    let (s, e, k) = (r.svd.s, r.e, m.min(n));
    let (w, v) = match (r.svd.u, r.svd.v) {
        (Some(u), Some(v)) => (u, v),
        _ => return Err(SvdError::Shape),
    };
    let cx = &mut Ctx::new(cancel);
    let vh = adjoint(v.data(), n, k)?;
    let mut u = zeros::<T>(size::<T>(m, n)?)?;
    T::gemm(cx, false, m, n, k, w.data(), m, &vh, k, &mut u, m)?;
    let (mut x, xh) = if side == PolarSide::Right { (v.into_data(), vh) } else { let h = adjoint(w.data(), m, k)?; (w.into_data(), h) };
    for (c, s) in x.chunks_exact_mut(np).zip(&s) {
        c.iter_mut().for_each(|x| *x = x.scale(*s));
    }
    let mut p = zeros::<T>(size::<T>(np, np)?)?;
    T::gemm(cx, false, np, np, k, &x, np, &xh, k, &mut p, np)?;
    hermitian(cx, &mut p, np, e)?;
    let rcond = match (s.first(), s.last()) {
        (Some(x), Some(y)) if *x > 0.0 => y / x,
        _ => 0.0,
    };
    if !largest(&u).1 {
        return Err(SvdError::NoConvergence);
    }
    Ok(Polar { u: Mat::new(m, n, u)?, p: Mat::new(np, np, p)?, rcond, fallback: how == How::Newton && big > 0.0, steps: 0 })
}

/// p := 2^e (p + p^H) / 2, exactly Hermitian; returns |(p - p^H) / 2|_F of the old p.
fn hermitian<T: Scalar>(cx: &Ctx, p: &mut [T], n: usize, e: i32) -> Result<f64, SvdError> {
    let mut t = 0.0;
    for j0 in (0..n).step_by(16) {
        cx.check()?;
        for i0 in (j0..n).step_by(16) {
            for j in j0..(j0 + 16).min(n) {
                for i in i0.max(j)..(i0 + 16).min(n) {
                    let (x, y) = (p[i + j * n], p[j + i * n].conj());
                    let d = sq((x - y).scale(0.5));
                    t += if i == j { d } else { 2.0 * d };
                    // (for i = j the imaginary parts cancel exactly)
                    let z = scale2((x + y).scale(0.5), e);
                    p[i + j * n] = z;
                    p[j + i * n] = if i == j { T::from_re(z.re()) } else { z.conj() };
                }
            }
        }
    }
    Ok(t.sqrt())
}

/// The largest column and row sums of |x|; for complex entries |re| + |im|, at most sqrt 2 more.
fn norms<T: Scalar>(x: &[T], n: usize) -> Result<(f64, f64), SvdError> {
    let mut row = zeros::<f64>(n)?;
    let mut one = 0.0f64;
    for c in x.chunks_exact(n) {
        let mut t = 0.0;
        for (r, x) in row.iter_mut().zip(c) {
            let v = x.re().abs() + x.im().abs();
            *r += v;
            t += v;
        }
        one = one.max(t);
    }
    Ok((one, row.iter().fold(0.0, |a, b| a.max(*b))))
}

/// A condition number over this goes to the SVD at once; for long matrices (from 2252 on), over 1 / (2 max(m, n) eps): there the
/// rounding errors of the QR factorization alone can change U altogether.
const MOST: f64 = 1e12;

/// Newton's iteration on 2^-e A; None if it doesn't apply or its answer isn't good.
fn newton<T: Scalar>(a: &Mat<T>, side: PolarSide, e: i32, cancel: &dyn Fn() -> bool) -> Result<Option<Polar<T>>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let cx = &mut Ctx::new(cancel);
    cx.check()?;
    // b = A or A^H, rows x k with rows >= k
    let (wide, rows, k) = (m < n, m.max(n), m.min(n));
    let mut b = if wide { adjoint(a.data(), m, n)? } else { let mut b = zeros::<T>(size::<T>(m, n)?)?; b.copy_from_slice(a.data()); b };
    b.iter_mut().for_each(|x| *x = scale2(*x, -e));
    let mut x = zeros::<T>(size::<T>(k, k)?)?;
    let mut qr = None;
    if rows > k {
        let mut f = zeros::<T>(b.len())?;
        f.copy_from_slice(&b);
        let tau = geqrf(cx, &mut f, rows, k)?;
        for (j, (x, f)) in x.chunks_exact_mut(k).zip(f.chunks_exact(rows)).enumerate() {
            x[..=j].copy_from_slice(&f[..=j]);
        }
        qr = Some((f, tau));
    } else {
        x.copy_from_slice(&b);
    }
    // the iteration
    let (mut near, mut steps, mut rcond) = (false, 0, 0.0);
    loop {
        if steps == 30 {
            return Ok(None);
        }
        let mut c = zeros::<T>(k * k)?;
        c.copy_from_slice(&x);
        let Some(y) = inverse(cx, c, k)? else { return Ok(None) };
        let ((x1, xi), (y1, yi)) = (norms(&x, k)?, norms(&y, k)?);
        let (nx, ny) = (x1.sqrt() * xi.sqrt(), y1.sqrt() * yi.sqrt());
        // (nx ny is at least the condition number, and at most 2 k times that: |x|_1 and |x|_inf are at most sqrt k |x|_2, and |re| +
        // |im| is at most sqrt 2 the modulus)
        if steps == 0 {
            if !(nx * ny <= MOST.min(0.5 / (rows as f64 * f64::EPSILON))) {
                return Ok(None);
            }
            rcond = (1.0 / (nx * ny)).min(1.0);
        }
        let g = if near { 1.0 } else { (ny / nx).sqrt() };
        let (g, h) = (0.5 * g, 0.5 / g);
        let y = adjoint(&y, k, k)?;
        let mut d = 0.0;
        for (x, y) in x.iter_mut().zip(&y) {
            let z = x.scale(g) + y.scale(h);
            d += sq(z - *x);
            *x = z;
        }
        steps += 1;
        let d = d.sqrt();
        // (|X - U| after an unscaled step of length d is under d^2 / 2 and rounding)
        if near && d <= 1e-8 {
            break;
        }
        if !d.is_finite() {
            return Ok(None);
        }
        near = near || d < 1e-2;
    }
    if let Some((f, tau)) = qr {
        let mut u = zeros::<T>(b.len())?;
        for (u, x) in u.chunks_exact_mut(rows).zip(x.chunks_exact(k)) {
            u[..k].copy_from_slice(x);
        }
        apply_q(cx, &Reflectors { a: &f, lda: rows, m: rows, off: 0, tau: &tau }, &mut u, rows, k)?;
        x = u;
    }
    let Some((xh, mut h)) = accepted(cx, &b, &x, rows, k)? else { return Ok(None) };
    let u = if wide { xh } else { x };
    let np = if side == PolarSide::Right { n } else { m };
    let p = if wide == (side == PolarSide::Left) {
        // (h is x^H b: U^H A for b = A, and U A^H = P for b = A^H and A = P U)
        h.iter_mut().for_each(|x| *x = scale2(*x, e));
        h
    } else {
        // the other side's P: A U^H for b = A, U^H A for b = A^H. Both are b x^H, and so, being Hermitian, x b^H. (Its skew part needs
        // no test of its own: b = x h + r gives x b^H = x h x^H + x r^H, and r is small.)
        let x = if wide { adjoint(&u, m, n)? } else { let mut x = zeros::<T>(u.len())?; x.copy_from_slice(&u); x };
        let bh = adjoint(&b, rows, k)?;
        let mut p = zeros::<T>(size::<T>(np, np)?)?;
        T::gemm(cx, false, np, np, k, &x, np, &bh, k, &mut p, np)?;
        hermitian(cx, &mut p, np, e)?;
        p
    };
    Ok(Some(Polar { u: Mat::new(m, n, u)?, p: Mat::new(np, np, p)?, rcond, fallback: false, steps }))
}

/// The test of x as the unitary factor of the rows x k matrix b, rows >= k: b = x h with x^H x = I and h Hermitian and positive
/// definite, to 20 (rows + 4) eps (Higham 1986, section 4). Returns x^H and h, or None.
#[allow(clippy::type_complexity)]
fn accepted<T: Scalar>(cx: &mut Ctx, b: &[T], x: &[T], rows: usize, k: usize) -> Result<Option<(Vec<T>, Vec<T>)>, SvdError> {
    let tol = 20.0 * (rows as f64 + 4.0) * f64::EPSILON;
    if !(off_unitary(cx, x, rows, k)? <= tol) {
        return Ok(None);
    }
    let xh = adjoint(x, rows, k)?;
    let mut h = zeros::<T>(k * k)?;
    T::gemm(cx, false, k, k, rows, &xh, k, b, rows, &mut h, k)?;
    let size_b = b.iter().map(|x| sq(*x)).sum::<f64>().sqrt();
    if !(hermitian(cx, &mut h, k, 0)? <= tol * size_b) || !positive(cx, &h, k)? {
        return Ok(None);
    }
    if rows > k {
        // (x^H b says nothing of a part of b outside x's range)
        let mut rest = zeros::<T>(b.len())?;
        rest.copy_from_slice(b);
        T::gemm(cx, true, rows, k, k, x, rows, &h, k, &mut rest, rows)?;
        if !(rest.iter().map(|x| sq(*x)).sum::<f64>().sqrt() <= tol * size_b) {
            return Ok(None);
        }
    }
    Ok(Some((xh, h)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use svd_dense::C64;
    fn ok(b: &[f64], x: &[f64], rows: usize, k: usize) -> bool {
        let c = |v: &[f64]| v.iter().map(|x| C64::new(0.0, *x)).collect::<Vec<_>>();
        let cx = &mut Ctx::new(&|| false);
        let r = accepted(cx, b, x, rows, k).unwrap().is_some();
        // (the same times i: i b = (i x) h)
        assert_eq!(r, accepted(cx, &c(b), &c(x), rows, k).unwrap().is_some());
        r
    }
    /// `hermitian` asks before each block of 16 columns, and stops at once.
    #[test]
    fn making_p_hermitian_can_be_cancelled() {
        for (n, blocks) in [(1, 1), (16, 1), (17, 2), (40, 3)] {
            for stop in 1..=blocks + 1 {
                let calls = std::cell::Cell::new(0);
                let ask = || { calls.set(calls.get() + 1); calls.get() == stop };
                let r = hermitian(&Ctx::new(&ask), &mut vec![1.0; n * n], n, 0);
                assert_eq!((r, calls.get()), if stop > blocks { (Ok(0.0), blocks) } else { (Err(SvdError::Cancelled), stop) }, "{n}");
            }
        }
    }
    /// It returns the norm of the skew part, and leaves the Hermitian one, times 2^e: [1+i, 2; 4i, 3] has (P - P^H) / 2 = [i, 1+2i; -1+2i, 0], of norm sqrt 11.
    #[test]
    fn the_skew_part() {
        let z = C64::new;
        let mut p = vec![z(1.0, 1.0), z(0.0, 4.0), z(2.0, 0.0), z(3.0, 0.0)];
        let t = hermitian(&Ctx::new(&|| false), &mut p, 2, 1).unwrap();
        assert!((t - 11f64.sqrt()).abs() < 1e-15);
        assert_eq!(p, [z(2.0, 0.0), z(2.0, 4.0), z(2.0, -4.0), z(6.0, 0.0)]);
    }
    /// The identity with x at (i, j) and (j, i) is positive definite for |x| < 1 alone, within a block of 48 columns and across two.
    #[test]
    fn positive_definite_or_not() {
        for (n, i, j) in [(2, 1, 0), (50, 49, 0), (50, 49, 48), (100, 97, 60)] {
            for (x, right) in [(0.999, true), (-0.999, true), (1.001, false), (-2.0, false)] {
                let mut h = vec![C64::default(); n * n];
                (0..n).for_each(|k| h[k + k * n] = C64::new(1.0, 0.0));
                (h[i + j * n], h[j + i * n]) = (C64::new(0.0, x), C64::new(0.0, -x));
                assert_eq!(positive(&mut Ctx::new(&|| false), &h, n), Ok(right), "{n} {i} {j} {x}");
            }
        }
    }
    /// Newton's answers pass a real test: each planted x fails one part of it, and passes the others.
    #[test]
    fn wrong_factors_are_not_accepted() {
        let b = [0.0, 3.0, -2.0, 0.0];
        assert!(ok(&b, &[0.0, 1.0, -1.0, 0.0], 2, 2));
        // x^H x isn't I, though x^H b is Hermitian and positive
        assert!(!ok(&b, &[0.0, 1.0 + 1e-13, -1.0, 0.0], 2, 2));
        assert!(!ok(&b, &[0.0, 2.0, -2.0, 0.0], 2, 2));
        // x^H b isn't Hermitian: the identity turned by a small angle
        let (s, c) = 1e-12f64.sin_cos();
        assert!(!ok(&[1.0, 0.0, 0.0, 1.0], &[c, s, -s, c], 2, 2) && ok(&[1.0, 0.0, 0.0, 1.0], &[1.0, 0.0, 0.0, 1.0], 2, 2));
        // x^H b is indefinite: one column's sign, or both
        assert!(!ok(&b, &[0.0, 1.0, 1.0, 0.0], 2, 2) && !ok(&b, &[0.0, -1.0, 1.0, 0.0], 2, 2));
        // b has a part outside x's range, 1e-12 of it
        assert!(!ok(&[1.0, 1e-12], &[1.0, 0.0], 2, 1) && ok(&[1.0, 0.0], &[1.0, 0.0], 2, 1));
        assert!(!ok(&b, &[f64::NAN, 1.0, -1.0, 0.0], 2, 2));
    }
}
