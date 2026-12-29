//! The driver: scaling, the shapes, and which algorithm.

use crate::bddc::bdsdc;
use crate::bdqr::bdsqr;
use crate::bidiag::{gebrd, Bidiagonal};
use crate::house::{apply_q, geqrf, largest, Reflectors};
use crate::jacobi::jacobi;
use crate::rot::Cols;
use crate::scalar::{exponent, ldexp, scale2, Ctx, Scalar};
use crate::types::{size, zeros, Mat, SvdError};

/// Which singular vectors to compute. With k = min(m, n):
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Vectors {
    /// none
    None,
    /// U is m x k, V is n x k
    Thin,
    /// U is m x m, V is n x n
    Full,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    /// bidiagonalization, then divide and conquer (QR iteration up to 25 x 25 and for values alone), as LAPACK's xGESDD
    DivideAndConquer,
    /// bidiagonalization, then implicit zero-shift QR iteration, as LAPACK's xGESVD
    QrIteration,
    /// one-sided Jacobi: small singular values of a matrix with graded columns to high relative accuracy; slower
    Jacobi,
}

/// A = U diag(s) V^H: s has min(m, n) entries, descending and nonnegative; `u` and `v` are None if not asked for.
#[derive(Clone, Debug, PartialEq)]
pub struct Svd<T> {
    pub s: Vec<f64>,
    pub u: Option<Mat<T>>,
    pub v: Option<Mat<T>>,
    /// The method asked for gave up, and another one computed this: QR iteration for divide and conquer, or divide and
    /// conquer for Jacobi. The answer is as good as that method's. [`bidiagonal_svd`] has no Jacobi method, and always
    /// sets this when asked for it.
    pub fallback: bool,
}

impl<T: Scalar> Svd<T> {
    /// V^H, as NumPy, SciPy and LAPACK return it.
    pub fn vh(&self) -> Result<Option<Mat<T>>, SvdError> {
        self.v.as_ref().map(conj_transpose).transpose()
    }
}

/// The conjugate transpose.
pub fn conj_transpose<T: Scalar>(a: &Mat<T>) -> Result<Mat<T>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let mut b = Mat::zeros(n, m)?;
    if m > 0 && n > 0 {
        ctrans(a.data(), m, m, n, b.data_mut());
    }
    Ok(b)
}
/// b (n x m) := a^H, a m x n with leading dimension lda; in square tiles.
fn ctrans<T: Scalar>(a: &[T], lda: usize, m: usize, n: usize, b: &mut [T]) {
    const B: usize = 16;
    let mut j0 = 0;
    while j0 < n {
        let j1 = (j0 + B).min(n);
        let mut i0 = 0;
        while i0 < m {
            let i1 = (i0 + B).min(m);
            for i in i0..i1 {
                for (j, x) in (j0..j1).zip(&mut b[i * n + j0..i * n + j1]) {
                    *x = a[i + j * lda].conj();
                }
            }
            i0 = i1;
        }
        j0 = j1;
    }
}

fn identity<T: Scalar>(n: usize) -> Result<Mat<T>, SvdError> {
    let mut m = Mat::zeros(n, n)?;
    for i in 0..n {
        m.data_mut()[i * n + i] = T::ONE;
    }
    Ok(m)
}

/// The singular value decomposition of any real or complex matrix of finite numbers. `cancel` is called now and then
/// (SPEC.md says how often); when it returns true the answer is `Err(Cancelled)`. A singular value over the largest
/// double comes back as infinity.
pub fn svd<T: Scalar>(a: &Mat<T>, vectors: Vectors, method: Method, cancel: &dyn Fn() -> bool) -> Result<Svd<T>, SvdError> {
    let Scaled { mut svd, e, .. } = svd_scaled(a, vectors, method, cancel)?;
    svd.s.iter_mut().for_each(|x| *x = ldexp(*x, e));
    Ok(svd)
}

/// The largest entry is brought to [2^TOP, 2^(TOP + 1)): squares of norms stay finite, and small entries as far as
/// possible from underflow.
const TOP: i32 = 464;
/// The SVD of 2^-e A, all of whose singular values are finite. Under `low`, 64 max(m, n)^2 2^-1022, a number of the scaled
/// problem may have lost digits, or all of itself, to underflow (or to QR iteration's absolute threshold, 6 n^2 2^-1022).
/// `tiny`: 2^-e A has, or lost, entries that aren't 0 but under `low`.
pub struct Scaled<T> {
    pub svd: Svd<T>,
    pub e: i32,
    pub low: f64,
    pub tiny: bool,
}
pub fn svd_scaled<T: Scalar>(a: &Mat<T>, vectors: Vectors, method: Method, cancel: &dyn Fn() -> bool) -> Result<Scaled<T>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let k = m.min(n);
    let want = vectors != Vectors::None;
    if m == 0 || n == 0 {
        let (u, v) = match vectors {
            Vectors::None => (None, None),
            Vectors::Thin => (Some(Mat::zeros(m, 0)?), Some(Mat::zeros(n, 0)?)),
            Vectors::Full => {
                size::<T>(m, m)?;
                size::<T>(n, n)?;
                (Some(identity(m)?), Some(identity(n)?))
            }
        };
        return Ok(Scaled { svd: Svd { s: Vec::new(), u, v, fallback: false }, e: 0, low: 0.0, tiny: false });
    }
    let (big, finite) = largest(a.data());
    if !finite {
        return Err(SvdError::NotFinite);
    }
    let cx = &mut Ctx::new(cancel);
    cx.check()?;
    // (refused before any work)
    if vectors == Vectors::Full {
        size::<T>(m, m)?;
        size::<T>(n, n)?;
    }
    size::<T>(k, k)?;
    // scaled by a power of two: exactly, but for entries below 2^-1486 of the largest
    let e = if big > 0.0 { exponent(big) - TOP } else { 0 };
    let low = 64.0 * (m.max(n) as f64).powi(2) * f64::MIN_POSITIVE;
    let small = ldexp(low, e);
    let tiny = a.data().iter().any(|x| [x.re(), x.im()].iter().any(|x| *x != 0.0 && x.abs() < small));
    cx.check()?;
    let wide = m < n;
    let (rows, cols) = if wide { (n, m) } else { (m, n) };
    let mut b = zeros::<T>(size::<T>(rows, cols)?)?;
    if wide {
        ctrans(a.data(), m, m, n, &mut b);
    } else {
        b.copy_from_slice(a.data());
    }
    cx.check()?;
    if e != 0 {
        b.iter_mut().for_each(|x| *x = scale2(*x, -e));
    }
    // now b = A or A^H is rows x cols, rows >= cols; its left vectors are wanted in `tall` columns
    let tall = match vectors {
        Vectors::None => 0,
        Vectors::Thin => cols,
        Vectors::Full => rows,
    };
    let done = if method == Method::Jacobi {
        let mut copy = zeros::<T>(b.len())?;
        copy.copy_from_slice(&b);
        match jacobi(cx, b, rows, cols, tall)? {
            Some(x) => Ok(x),
            None => {
                cx.fallback = true;
                Err(copy)
            }
        }
    } else {
        Err(b)
    };
    let (s, left, right) = match done {
        Ok((s, l, r)) => (s, l, r),
        Err(b) => reduce(cx, b, rows, cols, tall, wide, method == Method::QrIteration)?,
    };
    #[cfg(test)]
    let (s, left, right) = (spoiled(1, s), spoiled(2, left), spoiled(3, right));
    cx.check()?;
    // (the input is finite and scaled, so nothing overflows on the way; but a NaN must never pass for an answer)
    if !(largest(&s).1 && largest(&left).1 && largest(&right).1) {
        return Err(SvdError::NoConvergence);
    }
    let (u, v) = if want {
        let (l, r) = (Mat::new(rows, tall, left)?, Mat::new(cols, cols, right)?);
        if wide {
            (Some(r), Some(l))
        } else {
            (Some(l), Some(r))
        }
    } else {
        (None, None)
    };
    Ok(Scaled { svd: Svd { s, u, v, fallback: cx.fallback }, e, low, tiny })
}

/// The singular values alone.
pub fn singular_values<T: Scalar>(a: &Mat<T>, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, SvdError> {
    Ok(svd(a, Vectors::None, Method::DivideAndConquer, cancel)?.s)
}

/// B = L diag(s) R^H for a rows x cols B, rows >= cols: L's first `tall` columns and R (nothing for tall = 0).
/// `wide`: B is A^H, and the steps are those LAPACK takes for A itself, so that the signs are the same.
fn reduce<T: Scalar>(cx: &mut Ctx, mut b: Vec<T>, rows: usize, cols: usize, tall: usize, wide: bool, qr: bool) -> Result<(Vec<f64>, Vec<T>, Vec<T>), SvdError> {
    // a much taller matrix: QR first (Chan 1982), from LAPACK's crossover on
    let cross = if T::COMPLEX { cols as f64 * 17.0 / 9.0 } else { cols as f64 * 11.0 / 6.0 };
    let first = rows > cols && rows >= cross as usize;
    if !first {
        let bd = gebrd(cx, b, rows, cols)?;
        let (mut d, mut e) = diagonals(&bd)?;
        if tall == 0 {
            values(cx, &mut d, &mut e)?;
            return Ok((d, Vec::new(), Vec::new()));
        }
        // (for A^H = Q B P^H, A = P B^T Q^H and B^T is lower bidiagonal: its left vectors go with P)
        let (x, y) = bdsdc(cx, &mut d, &mut e, wide, qr)?;
        let (ql, pr) = if wide { (y, x) } else { (x, y) };
        let l = embed(cx, &bd.q(), &ql, cols, rows, tall)?;
        drop(ql);
        let r = embed(cx, &bd.p(), &pr, cols, cols, cols)?;
        return Ok((d, l, r));
    }
    let tau = geqrf(cx, &mut b, rows, cols)?;
    let mut r = zeros::<T>(cols * cols)?;
    for j in 0..cols {
        if wide {
            // L = R^H
            for i in 0..=j {
                r[i * cols + j] = b[j * rows + i].conj();
            }
        } else {
            r[j * cols..j * cols + j + 1].copy_from_slice(&b[j * rows..j * rows + j + 1]);
        }
    }
    let bd = gebrd(cx, r, cols, cols)?;
    let (mut d, mut e) = diagonals(&bd)?;
    if tall == 0 {
        values(cx, &mut d, &mut e)?;
        return Ok((d, Vec::new(), Vec::new()));
    }
    let (x, y) = bdsdc(cx, &mut d, &mut e, false, qr)?;
    let mut l = embed(cx, &bd.q(), &x, cols, cols, cols)?;
    let mut r = embed(cx, &bd.p(), &y, cols, cols, cols)?;
    if wide {
        std::mem::swap(&mut l, &mut r);
    }
    drop((x, y, bd));
    let l = embed_t(cx, &Reflectors { a: &b, lda: rows, m: rows, off: 0, tau: &tau }, &l, cols, rows, tall)?;
    Ok((d, l, r))
}

/// Q diag(X, I), its first `cs` columns, for a real k x k X.
fn embed<T: Scalar>(cx: &mut Ctx, q: &Reflectors<T>, x: &[f64], k: usize, rows: usize, cs: usize) -> Result<Vec<T>, SvdError> {
    let mut c = zeros::<T>(size::<T>(rows, cs)?)?;
    for (c, x) in c.chunks_exact_mut(rows).zip(x.chunks_exact(k)) {
        for (c, x) in c.iter_mut().zip(x) {
            *c = T::from_re(*x);
        }
    }
    for i in k..cs {
        c[i * rows + i] = T::ONE;
    }
    apply_q(cx, q, &mut c, rows, cs)?;
    Ok(c)
}
fn embed_t<T: Scalar>(cx: &mut Ctx, q: &Reflectors<T>, x: &[T], k: usize, rows: usize, cs: usize) -> Result<Vec<T>, SvdError> {
    let mut c = zeros::<T>(size::<T>(rows, cs)?)?;
    for (c, x) in c.chunks_exact_mut(rows).zip(x.chunks_exact(k)) {
        c[..k].copy_from_slice(x);
    }
    for i in k..cs {
        c[i * rows + i] = T::ONE;
    }
    apply_q(cx, q, &mut c, rows, cs)?;
    Ok(c)
}

/// Copies of the two diagonals, if they are finite.
fn diagonals<T>(b: &Bidiagonal<T>) -> Result<(Vec<f64>, Vec<f64>), SvdError> {
    if !(largest(&b.d).1 && largest(&b.e).1) {
        return Err(SvdError::NoConvergence);
    }
    let (mut d, mut e) = (zeros::<f64>(b.d.len())?, zeros::<f64>(b.e.len())?);
    d.copy_from_slice(&b.d);
    e.copy_from_slice(&b.e);
    Ok((d, e))
}

fn values(cx: &Ctx, d: &mut [f64], e: &mut [f64]) -> Result<(), SvdError> {
    let none = |a| Cols { a, ld: 0, rows: 0 };
    bdsqr(cx, d, e, &mut none(&mut []), &mut none(&mut []))
}

/// Which side of the diagonal a bidiagonal matrix's other entries are on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Upper,
    Lower,
}

/// The SVD of the real n x n bidiagonal matrix with diagonal `d` and off-diagonal `e` (n - 1 entries). With
/// [`Method::QrIteration`], or without vectors, every singular value has a small relative error, however graded the
/// matrix is (SPEC.md has the bound, and its floor); with [`Method::DivideAndConquer`] and vectors, an error small next to the largest.
/// There is no Jacobi method here: asked for it, this is divide and conquer (without vectors QR iteration), with
/// `fallback` set.
pub fn bidiagonal_svd(d: &[f64], e: &[f64], side: Side, vectors: bool, method: Method, cancel: &dyn Fn() -> bool) -> Result<Svd<f64>, SvdError> {
    let n = d.len();
    if e.len() != n.saturating_sub(1) {
        return Err(SvdError::Shape);
    }
    let ((b1, f1), (b2, f2)) = (largest(d), largest(e));
    if !(f1 && f2) {
        return Err(SvdError::NotFinite);
    }
    let cx = &mut Ctx::new(cancel);
    cx.check()?;
    if vectors {
        size::<f64>(n, n)?; // (refused before any work)
    }
    let big = b1.max(b2);
    // the largest entry goes to [2^1000, 2^1001): as far as possible from the smallest numbers, with room for the
    // products of the sweeps and for the norm, which is at most twice as large
    let k = if big > 0.0 { exponent(big) - 1000 } else { 0 };
    let (mut s, mut f) = (zeros::<f64>(n)?, zeros::<f64>(e.len())?);
    s.iter_mut().zip(d).for_each(|(s, d)| *s = ldexp(*d, -k));
    f.iter_mut().zip(e).for_each(|(s, d)| *s = ldexp(*d, -k));
    let (mut u, mut v) = (None, None);
    if vectors {
        let (x, y) = bdsdc(cx, &mut s, &mut f, side == Side::Lower, method == Method::QrIteration)?;
        #[cfg(test)]
        let (x, y) = (spoiled(2, x), spoiled(3, y));
        (u, v) = (Some(Mat::new(n, n, x)?), Some(Mat::new(n, n, y)?));
    } else {
        // (a lower bidiagonal matrix is the transpose of an upper one)
        values(cx, &mut s, &mut f)?;
    }
    #[cfg(test)]
    let mut s = spoiled(1, s);
    if !(largest(&s).1 && [&u, &v].iter().all(|x| x.as_ref().is_none_or(|x| largest(x.data()).1))) {
        return Err(SvdError::NoConvergence);
    }
    s.iter_mut().for_each(|x| *x = ldexp(*x, k));
    Ok(Svd { s, u, v, fallback: cx.fallback || method == Method::Jacobi })
}

#[cfg(test)]
thread_local! {
    /// which result gets a NaN in its last entry: 1 the values, 2 the left factor, 3 the right one, 0 none
    static SPOIL: std::cell::Cell<u8> = const { std::cell::Cell::new(0) };
}
#[cfg(test)]
fn spoiled<T: Scalar>(which: u8, mut x: Vec<T>) -> Vec<T> {
    if let (true, Some(x)) = (SPOIL.with(|s| s.get()) == which, x.last_mut()) {
        *x = T::from_re(f64::NAN);
    }
    x
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A NaN in any result is `NoConvergence`. No input is known to give one, so it is planted.
    #[test]
    fn a_nan_is_never_an_answer() {
        let a = Mat::new(3, 2, vec![1.0, 2.0, 3.0, 4.0, 5.0, 7.0]).unwrap();
        for (which, vectors) in [(1, false), (1, true), (2, true), (3, true)] {
            for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
                let v = if vectors { Vectors::Thin } else { Vectors::None };
                let run = || (svd(&a, v, me, &|| false).err(), bidiagonal_svd(&[1.0, 2.0], &[3.0], Side::Upper, vectors, me, &|| false).err());
                SPOIL.with(|s| s.set(which));
                let r = run();
                SPOIL.with(|s| s.set(0));
                assert_eq!(r, (Some(SvdError::NoConvergence), Some(SvdError::NoConvergence)), "{which} {vectors} {me:?}");
                assert_eq!(run(), (None, None));
            }
        }
    }
}
