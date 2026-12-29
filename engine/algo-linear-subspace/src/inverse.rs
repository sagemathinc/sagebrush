//! The inverse of a square matrix, blocked, for Newton's iteration, and a Cholesky test for positive definiteness. The work is
//! in the matrix product; the blocks on the diagonal go by substitution.
//!
//! A = P^T L U by partial pivoting; U^-1 block column by block column; then X L = U^-1 is solved for X, last block column first,
//! and A^-1 = X P (Higham, Accuracy and Stability of Numerical Algorithms, 2nd ed., sections 9.3, 13.2 and 14.3).

use svd_dense::parts::{amax1, axpy, dotc, size, zeros, Ctx};
use svd_dense::{Scalar, SvdError};

const NB: usize = 48;

/// A^-1 for an n x n matrix; None if a pivot is 0 or something isn't finite. A is destroyed.
pub(crate) fn inverse<T: Scalar>(cx: &mut Ctx, mut a: Vec<T>, n: usize) -> Result<Option<Vec<T>>, SvdError> {
    let mut piv = zeros::<usize>(n)?;
    let mut buf = zeros::<T>(size::<T>(NB, n)?)?;
    let mut p = 0;
    while p < n {
        cx.check()?;
        let k = NB.min(n - p);
        // the panel
        for j in p..p + k {
            let (col, right) = a[j * n..].split_at_mut(n);
            let (mut best, mut at) = (-1.0, j);
            for (i, x) in col.iter().enumerate().skip(j) {
                let v = amax1(*x);
                // (amax1 skips a NaN in one part: ask for both)
                if !(x.re().is_finite() && x.im().is_finite()) {
                    return Ok(None);
                }
                if v > best {
                    (best, at) = (v, i);
                }
            }
            if best <= 0.0 {
                return Ok(None);
            }
            piv[j] = at;
            col.swap(j, at);
            let r = col[j].recip();
            if !(r.re().is_finite() && r.im().is_finite()) {
                return Ok(None);
            }
            col[j + 1..].iter_mut().for_each(|x| *x = *x * r);
            for c in right.chunks_exact_mut(n).take(p + k - j - 1) {
                c.swap(j, at);
                let x = c[j];
                axpy(&mut c[j + 1..], -x, &col[j + 1..]);
            }
            // (the panel's columns before this one; the others wait)
            for c in a[p * n..j * n].chunks_exact_mut(n) {
                c.swap(j, at);
            }
        }
        for c in a[..p * n].chunks_exact_mut(n) {
            (p..p + k).for_each(|j| c.swap(j, piv[j]));
        }
        let q = p + k;
        let (left, right) = a.split_at_mut(q * n);
        for (c, b) in right.chunks_exact_mut(n).zip(buf.chunks_exact_mut(k)) {
            for j in p..q {
                c.swap(j, piv[j]);
            }
            for j in p..q {
                let x = c[j];
                axpy(&mut c[j + 1..q], -x, &left[j * n + j + 1..j * n + q]);
            }
            b.copy_from_slice(&c[p..q]);
        }
        if q < n {
            T::gemm(cx, true, n - q, n - q, k, &left[p * n + q..], n, &buf, k, &mut right[q..], n)?;
        }
        p = q;
    }
    // x := U^-1
    let mut x = zeros::<T>(size::<T>(n, n)?)?;
    let mut small = zeros::<T>(NB * NB)?;
    p = 0;
    while p < n {
        cx.check()?;
        let k = NB.min(n - p);
        // the diagonal block's inverse, column by column
        small[..k * k].fill(T::default());
        for j in 0..k {
            for i in (0..=j).rev() {
                let mut t = if i == j { T::ONE } else { T::default() };
                for l in i + 1..=j {
                    t = t - a[p + i + (p + l) * n] * small[l + j * k];
                }
                small[i + j * k] = t * a[p + i + (p + i) * n].recip();
            }
        }
        let (left, right) = x.split_at_mut(p * n);
        if p > 0 {
            // - U11^-1 U12 U22^-1
            T::gemm(cx, false, p, k, p, left, n, &a[p * n..], n, &mut buf, p)?;
            T::gemm(cx, true, p, k, k, &buf, p, &small, k, right, n)?;
        }
        for (c, s) in right.chunks_exact_mut(n).zip(small[..k * k].chunks_exact(k)) {
            c[p..p + k].copy_from_slice(s);
        }
        p += k;
    }
    // x := x L^-1
    p = (n.max(1) - 1) / NB * NB;
    loop {
        cx.check()?;
        let k = NB.min(n - p);
        let (left, right) = x.split_at_mut((p + k) * n);
        let cur = &mut left[p * n..];
        if p + k < n {
            T::gemm(cx, true, n, k, n - p - k, right, n, &a[p * n + p + k..], n, cur, n)?;
        }
        for j in (0..k).rev() {
            let (c, later) = cur[j * n..].split_at_mut(n);
            for (l, y) in later.chunks_exact(n).enumerate() {
                axpy(c, -a[p + j + 1 + l + (p + j) * n], y);
            }
        }
        if p == 0 {
            break;
        }
        p -= NB;
    }
    // x := x P
    for j in (0..n).rev() {
        let q = piv[j];
        if q != j {
            let (l, r) = x.split_at_mut(q * n);
            l[j * n..(j + 1) * n].swap_with_slice(&mut r[..n]);
        }
    }
    Ok(if x.iter().all(|v| v.re().is_finite() && v.im().is_finite()) { Some(x) } else { None })
}

/// Whether Cholesky's factorization of the Hermitian n x n matrix h (its lower triangle) finds only positive pivots.
pub(crate) fn positive<T: Scalar>(cx: &mut Ctx, h: &[T], n: usize) -> Result<bool, SvdError> {
    let mut l = zeros::<T>(size::<T>(n, n)?)?;
    l.copy_from_slice(h);
    let mut buf = zeros::<T>(size::<T>(NB, n)?)?;
    let mut p = 0;
    while p < n {
        cx.check()?;
        let k = NB.min(n - p);
        let (left, cur) = l.split_at_mut(p * n);
        if p > 0 {
            for (j, c) in left.chunks_exact(n).enumerate() {
                for i in 0..k {
                    buf[j + i * p] = c[p + i].conj();
                }
            }
            T::gemm(cx, true, n - p, k, p, &left[p..], n, &buf, p, &mut cur[p..], n)?;
        }
        for j in 0..k {
            let (done, c) = cur.split_at_mut(j * n);
            let c = &mut c[p + j..n];
            for d in done.chunks_exact(n) {
                axpy(c, -d[p + j].conj(), &d[p + j..]);
            }
            let d = c[0].re();
            if !(d > 0.0 && d.is_finite()) {
                return Ok(false);
            }
            let r = 1.0 / d.sqrt();
            c.iter_mut().for_each(|x| *x = x.scale(r));
        }
        p += k;
    }
    Ok(true)
}

/// |Q^H Q - I|_F for the m x n matrix q.
pub(crate) fn off_unitary<T: Scalar>(cx: &mut Ctx, q: &[T], m: usize, n: usize) -> Result<f64, SvdError> {
    let mut g = zeros::<T>(size::<T>(n, n)?)?;
    let qh = adjoint(q, m, n)?;
    T::gemm(cx, false, n, n, m, &qh, n, q, m, &mut g, n)?;
    g.iter_mut().step_by(n + 1).for_each(|x| *x = *x - T::ONE);
    Ok(dotc(&g, &g).re().sqrt())
}

/// a^H (n x m) of the m x n matrix a, in square tiles.
pub(crate) fn adjoint<T: Scalar>(a: &[T], m: usize, n: usize) -> Result<Vec<T>, SvdError> {
    let mut b = zeros::<T>(size::<T>(m, n)?)?;
    for j0 in (0..n).step_by(16) {
        for i0 in (0..m).step_by(16) {
            for j in j0..(j0 + 16).min(n) {
                for i in i0..(i0 + 16).min(m) {
                    b[j + i * n] = a[i + j * m].conj();
                }
            }
        }
    }
    Ok(b)
}
