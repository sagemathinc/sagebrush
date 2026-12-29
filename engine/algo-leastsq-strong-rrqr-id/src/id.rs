//! Interpolative decompositions: by columns, by rows, two-sided, and from a sketch. Every error is recomputed from the factors that are returned.

use crate::core::{check_arguments, factor, scaled, Options, Pick, Quality, Scaled};
use crate::residual::{product_error, Care, Product};
use crate::rng::Rng;
use crate::scalar::{nrm2_asked, Ctx, Scalar};
use crate::types::{size, Mat, RqError};

/// The size of the difference between A and what the returned factors give, computed from those. For `Cur::error` it is not under the true one but for the last roundings
/// (`Cur::projection_error` is formed in plain doubles and can be off by a few u ||A||_F); for the others rounding can hide 2^-24 ||A||_F at most (SPEC.md, "The error's own rounding").
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Error {
    /// Frobenius norm
    pub fro: f64,
    /// that divided by ||A||_F; 0 for A = 0
    pub rel: f64,
    /// an estimate of the 2-norm from below, by the power method; not a bound (`fro` is one, but for rounding)
    pub norm_estimate: f64,
}

/// A[:, idx[k..]] ~ A[:, idx[..k]] T.
#[derive(Clone, Debug, PartialEq)]
pub struct Interp<T> {
    /// the number of columns chosen
    pub k: usize,
    /// a permutation of 0..n; its first k entries are the chosen columns
    pub idx: Vec<usize>,
    /// k x (n - k); column j belongs to column idx[k + j] of A
    pub t: Mat<T>,
    pub error: Error,
    /// about the factorization that chose the columns: A's, or the sketch's if there is one
    pub quality: Quality,
    /// the number of rows of the sketch that was used; None: A itself was factored
    pub sketch: Option<usize>,
}
/// A[idx[k..], :] ~ S A[idx[..k], :].
#[derive(Clone, Debug, PartialEq)]
pub struct RowInterp<T> {
    pub k: usize,
    /// a permutation of 0..m
    pub idx: Vec<usize>,
    /// (m - k) x k
    pub s: Mat<T>,
    pub error: Error,
    pub quality: Quality,
}
/// A[rows, :][:, cols] ~ [I; S] core [I, T] with core = A[rows[..k], cols[..k]].
#[derive(Clone, Debug, PartialEq)]
pub struct Skeleton<T> {
    pub k: usize,
    pub rows: Vec<usize>,
    pub cols: Vec<usize>,
    pub core: Mat<T>,
    /// (m - k) x k
    pub s: Mat<T>,
    /// k x (n - k)
    pub t: Mat<T>,
    pub error: Error,
    /// of the choice of the columns, from A
    pub col_quality: Quality,
    /// of the choice of the rows, from the chosen columns
    pub row_quality: Quality,
}

/// Columns `idx` of a (columns of length m), one after the other.
pub(crate) fn take<T: Scalar>(cx: &Ctx, a: &[T], m: usize, idx: &[usize]) -> Result<Vec<T>, RqError> {
    let mut c = cx.zeros::<T>(size(m, idx.len())?)?;
    for (j, (c, p)) in c.chunks_exact_mut(m.max(1)).zip(idx).enumerate() {
        cx.ask(j, m)?;
        c.copy_from_slice(&a[p * m..(p + 1) * m]);
    }
    Ok(c)
}
/// The conjugate transpose of an m x n matrix.
pub(crate) fn adjoint<T: Scalar>(cx: &Ctx, a: &[T], m: usize, n: usize) -> Result<Vec<T>, RqError> {
    let mut b = cx.zeros::<T>(size(n, m)?)?;
    if b.is_empty() {
        return Ok(b);
    }
    // (in tiles of 16: the memory's sake)
    for i0 in (0..m).step_by(16) {
        for j0 in (0..n).step_by(16) {
            cx.ask(i0 / 16 * n.div_ceil(16) + j0 / 16, 256)?;
            for i in i0..m.min(i0 + 16) {
                for j in j0..n.min(j0 + 16) {
                    b[j + i * n] = a[i + j * m].conj();
                }
            }
        }
    }
    Ok(b)
}
/// A[:, idx[k..]] - A[:, idx[..k]] T, from the scaled A.
fn residual<T: Scalar>(cx: &mut Ctx, a: &[T], up: i32, m: usize, k: usize, idx: &[usize], t: &Mat<T>) -> Result<Error, RqError> {
    let rest = idx.len() - k;
    let c = take(cx, a, m, &idx[..k])?;
    let mut e = take(cx, a, m, &idx[k..])?;
    if k > 0 && m > 0 {
        T::gemm(cx, true, m, rest, k, &c, m, t.data(), k, &mut e, m)?;
    }
    let norm = nrm2_asked(cx.cancel, a)?;
    let own = |j: usize, c: &mut [T]| c.copy_from_slice(&a[idx[k + j] * m..(idx[k + j] + 1) * m]);
    product_error(cx, &own, (m, rest), &Product { x: &c, y: None, z: t.data(), k, l: k }, e, 0, up, norm, Care::Large)
}
pub(crate) fn finite_t<T: Scalar>(t: &Mat<T>) -> Result<(), RqError> {
    // (never seen; W is looked at before it is returned)
    if crate::house::largest(t.data()).1 {
        Ok(())
    } else {
        Err(RqError::Overflow)
    }
}

fn copy<T: Scalar>(cx: &Ctx, a: &[T]) -> Result<Vec<T>, RqError> {
    let mut b = cx.zeros::<T>(a.len())?;
    b.copy_from_slice(a);
    Ok(b)
}

fn by_columns<T: Scalar>(cx: &mut Ctx, m: usize, n: usize, s: Scaled<T>, pick: Pick, opts: Options) -> Result<Interp<T>, RqError> {
    let (up, small, a) = (s.up, s.small, s.a);
    let own = copy(cx, &a)?;
    let f = factor(cx, m, n, Scaled { a: own, up, small }, pick, opts, false)?;
    let k = f.k();
    let (idx, t, quality) = f.into_parts();
    finite_t(&t)?;
    let error = residual(cx, &a, up, m, k, &idx, &t)?;
    Ok(Interp { k, idx, t, error, quality, sketch: None })
}

/// The interpolative decomposition by columns, from the strong rank-revealing QR factorization of A.
pub fn interp<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, cancel: &dyn Fn() -> bool) -> Result<Interp<T>, RqError> {
    check_arguments(a.rows(), a.cols(), pick, opts)?;
    let s = scaled(a, cancel)?;
    by_columns(&mut Ctx::new(cancel), a.rows(), a.cols(), s, pick, opts)
}

/// Rows of the sketch over k.
const OVER: usize = 10;

/// The same from a sketch G A of k + 10 rows, G's entries random (uniform in [-1, 1)) and given by `seed`. `t` is right for the sketch, `quality` is about the
/// sketch, and only `error` is about A. For `Tol(eps)` the sketch grows until its own rule is met with 10 rows to spare; then `error.rel <= eps` is checked, and if it fails a
/// smaller tolerance is tried on the sketch, at last A itself. Whenever the sketch would have min(m, n) rows or more, and for `Diagonal`, A itself is factored: `sketch` is None.
pub fn interp_random<T: Scalar>(a: &Mat<T>, pick: Pick, seed: u64, opts: Options, cancel: &dyn Fn() -> bool) -> Result<Interp<T>, RqError> {
    let (m, n) = (a.rows(), a.cols());
    check_arguments(m, n, pick, opts)?;
    let s = scaled(a, cancel)?;
    let mut cx = Ctx::new(cancel);
    let most = m.min(n);
    let (mut l, mut eps) = match pick {
        Pick::Rank(k) => (k.saturating_add(OVER), 0.0),
        Pick::Tol(eps) => (32, eps),
        Pick::Diagonal(_) => (usize::MAX, 0.0),
    };
    let mut tries = 0;
    while l < most && tries < 6 {
        let g = sketch(&mut cx, &s.a, m, n, l, seed)?;
        let p = if let Pick::Tol(_) = pick { Pick::Tol(eps) } else { pick };
        // (the sketch holds the same scale; a rank that can't be decided there is decided on A)
        let f = match factor(&mut cx, l, n, Scaled { a: g, up: s.up, small: s.small }, p, opts, false) {
            Err(RqError::Range) => break,
            f => f?,
        };
        let k = f.k();
        if k + OVER > l {
            l = l.saturating_mul(2);
            continue;
        }
        let (idx, t, quality) = f.into_parts();
        finite_t(&t)?;
        let error = residual(&mut cx, &s.a, s.up, m, k, &idx, &t)?;
        match pick {
            Pick::Tol(want) if error.rel > want => {
                eps *= 0.5 * (want / error.rel);
                tries += 1;
            }
            _ => return Ok(Interp { k, idx, t, error, quality, sketch: Some(l) }),
        }
    }
    by_columns(&mut cx, m, n, s, pick, opts)
}
/// G A, G l x m.
fn sketch<T: Scalar>(cx: &mut Ctx, a: &[T], m: usize, n: usize, l: usize, seed: u64) -> Result<Vec<T>, RqError> {
    let mut rng = Rng(seed);
    let mut g = cx.zeros::<T>(size(l, m)?)?;
    for (j, g) in g.chunks_exact_mut(l).enumerate() {
        cx.ask(j, l)?;
        g.iter_mut().for_each(|g| *g = rng.entry());
    }
    let mut b = cx.zeros::<T>(size(l, n)?)?;
    T::gemm(cx, false, l, n, m, &g, l, a, m, &mut b, l)?;
    Ok(b)
}

/// The interpolative decomposition by rows: that of A^H by columns, turned back.
pub fn interp_rows<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, cancel: &dyn Fn() -> bool) -> Result<RowInterp<T>, RqError> {
    let (m, n) = (a.rows(), a.cols());
    check_arguments(m, n, pick, opts)?;
    let s = scaled(a, cancel)?;
    let mut cx = Ctx::new(cancel);
    let h = adjoint(&cx, &s.a, m, n)?;
    let r = by_columns(&mut cx, n, m, Scaled { a: h, up: s.up, small: s.small }, pick, opts)?;
    let st = adjoint(&cx, r.t.data(), r.k, m - r.k)?;
    Ok(RowInterp { k: r.k, s: Mat::new(m - r.k, r.k, st)?, idx: r.idx, error: r.error, quality: r.quality })
}

/// The two-sided decomposition of Cheng, Gimbutas, Martinsson and Rokhlin: columns first, then rows from the chosen columns. If nothing is left of those
/// after fewer rows, k goes down to that number.
pub fn skeleton<T: Scalar>(a: &Mat<T>, pick: Pick, opts: Options, cancel: &dyn Fn() -> bool) -> Result<Skeleton<T>, RqError> {
    let (m, n) = (a.rows(), a.cols());
    check_arguments(m, n, pick, opts)?;
    let s = scaled(a, cancel)?;
    let mut cx = Ctx::new(cancel);
    let mut pick = pick;
    let (k, (cols, t, col_quality), (rows, th, row_quality)) = loop {
        let own = copy(&cx, &s.a)?;
        let f = factor(&mut cx, m, n, Scaled { a: own, up: s.up, small: s.small }, pick, opts, false)?;
        let k = f.k();
        let by_cols = f.into_parts();
        let c = take(&cx, &s.a, m, &by_cols.0[..k])?;
        let ch = adjoint(&cx, &c, m, k)?;
        let f = factor(&mut cx, k, m, Scaled { a: ch, up: s.up, small: s.small }, Pick::Rank(k), opts, false)?;
        if f.k() == k {
            break (k, by_cols, f.into_parts());
        }
        // the chosen columns are dependent, with nothing left after rounding: some of them were chosen by rounding errors (two equal columns, say). With fewer, again.
        pick = Pick::Rank(f.k());
    };
    finite_t(&t)?;
    finite_t(&th)?;
    let sm = adjoint(&cx, th.data(), k, m - k)?;
    let mut core = Mat::zeros(k, k)?;
    for (j, p) in cols[..k].iter().enumerate() {
        for (i, q) in rows[..k].iter().enumerate() {
            core.data_mut()[i + j * k] = a.data()[p * m + q];
        }
    }
    // the error, in the order of `rows` and `cols`: [core, core T] is right above, then S times that is taken off below
    let mut top = cx.zeros::<T>(size(k, n)?)?;
    for (j, p) in cols[..k].iter().enumerate() {
        for (i, q) in rows[..k].iter().enumerate() {
            top[i + j * k] = s.a[p * m + q];
        }
    }
    let (left, right) = top.split_at_mut(k * k);
    if k > 0 {
        T::gemm(&mut cx, false, k, n - k, k, left, k, t.data(), k, right, k)?;
    }
    let mut e = cx.zeros::<T>(size(m, n)?)?;
    for (j, (e, p)) in e.chunks_exact_mut(m.max(1)).zip(&cols).enumerate() {
        cx.ask(j, m)?;
        for (i, (e, q)) in e.iter_mut().zip(&rows).enumerate() {
            let x = s.a[p * m + q];
            *e = if i < k { x - top[i + j * k] } else { x };
        }
    }
    if k > 0 && m > k {
        T::gemm(&mut cx, true, m - k, n, k, &sm, m - k, &top, k, &mut e[k..], m)?;
    }
    let norm = nrm2_asked(cancel, &s.a)?;
    // (the factors as in SPEC.md's table: [I; S], the core, [I, T])
    let (mut x, mut z) = (cx.zeros::<T>(size(m, k)?)?, cx.zeros::<T>(size(k, n)?)?);
    for i in 0..k {
        x[i * m + i] = T::ONE;
        z[i * k + i] = T::ONE;
        x[i * m + k..(i + 1) * m].copy_from_slice(&sm[i * (m - k)..(i + 1) * (m - k)]);
    }
    z[k * k..].copy_from_slice(t.data());
    let own = |j: usize, c: &mut [T]| c.iter_mut().zip(&rows).for_each(|(c, q)| *c = s.a[cols[j] * m + q]);
    let error = product_error(&mut cx, &own, (m, n), &Product { x: &x, y: Some(&top[..k * k]), z: &z, k, l: k }, e, 0, s.up, norm, Care::Large)?;
    Ok(Skeleton { k, rows, cols, core, s: Mat::new(m - k, k, sm)?, t, error, col_quality, row_quality })
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Turning one long row asks after every 2^22 entries' worth of work (each tile counts as 256), not once.
    #[test]
    fn a_row_is_turned_in_steps() {
        let q = std::cell::Cell::new(0);
        let c = || { q.set(q.get() + 1); false };
        let a: Vec<f64> = (0..1 << 20).map(|i| i as f64).collect();
        assert_eq!(adjoint(&Ctx::new(&c), &a, 1, 1 << 20).unwrap(), a);
        assert_eq!(q.get(), 4);
    }
}
