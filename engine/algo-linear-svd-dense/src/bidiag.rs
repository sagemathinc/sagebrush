//! Reduction to upper bidiagonal form, A = Q B P^H, B real, for m >= n (Golub and Kahan 1965), blocked as in Dongarra,
//! Sorensen and Hammarling's scheme (LAPACK's xGEBRD): in a panel, A stays as it was at the panel's start and the
//! current matrix is A - V Y^H - X U^H; the rest is updated once per panel by one matrix product.
//!
//! The two matrix-vector products of a step, y = A^H v and x = A u, go through the matrix once instead of twice (Howell,
//! Demmel, Fulton, Hammarling and Marmol 2008): u is, up to its scale and its first entry, the row r = conj(a_j) - y, so
//! as soon as four columns have given their entries of y they can add their part of A r, still in the cache. Then
//! A u = (A r - beta A e_1) / (r_1 - beta). That difference costs accuracy: a value that should be 0 came out at up to 4 eps |A| for 3 x 3,
//! over the usual tolerance max(m, n) eps |A|. So up to [`UNBLOCKED`] columns, where it isn't
//! slower, `gebd2` applies the reflectors one by one.

use crate::house::{larfg, Reflectors};
use crate::scalar::{axpy, dotc, gemv_add, gemv_h, Ctx, Scalar};
use crate::types::{zeros, SvdError};

/// The reduction: d and e of B, and the reflectors of Q (below a's diagonal) and of P (in `pu`, n x n, the j-th in
/// column j with its 1 at row j + 1).
pub(crate) struct Bidiagonal<T> {
    pub d: Vec<f64>,
    pub e: Vec<f64>,
    pub a: Vec<T>,
    pub pu: Vec<T>,
    pub tauq: Vec<T>,
    pub taup: Vec<T>,
    pub m: usize,
    pub n: usize,
}

impl<T> Bidiagonal<T> {
    pub fn q(&self) -> Reflectors<'_, T> {
        Reflectors { a: &self.a, lda: self.m, m: self.m, off: 0, tau: &self.tauq }
    }
    pub fn p(&self) -> Reflectors<'_, T> {
        Reflectors { a: &self.pu, lda: self.n, m: self.n, off: 1, tau: &self.taup }
    }
}

/// Up to so many columns the reduction is unblocked. It would be a little faster up to about 80, but not for a matrix of low rank: what is left of that shrinks by 2^-52
/// or so a step, from 2^464, and comes to the subnormal numbers, which are slow, after about 29 (100 x 100 all ones: 10 ms for 0.8).
const UNBLOCKED: usize = 32;

/// The reduction without blocks (LAPACK's dgebd2): each reflector is applied to the rest of the matrix before the next one is formed. A matrix with at
/// most one nonzero entry in each row and column keeps its zeros.
fn gebd2<T: Scalar>(cx: &mut Ctx, mut a: Vec<T>, m: usize, n: usize) -> Result<Bidiagonal<T>, SvdError> {
    let (mut d, mut e) = (zeros::<f64>(n)?, zeros::<f64>(n.saturating_sub(1))?);
    let (mut tauq, mut taup) = (zeros::<T>(n)?, zeros::<T>(n.saturating_sub(1))?);
    let (mut pu, mut x) = (zeros::<T>(n * n)?, zeros::<T>(m)?);
    for j in 0..n {
        cx.check()?;
        let (left, right) = a.split_at_mut((j + 1) * m);
        let v = &mut left[j * m + j..];
        (d[j], tauq[j]) = larfg(v[0], &mut v[1..]);
        v[0] = T::ONE;
        if j + 1 == n {
            break;
        }
        let u = &mut pu[j * n + j + 1..(j + 1) * n];
        for (c, u) in right.chunks_exact_mut(m).zip(u.iter_mut()) {
            let y = tauq[j] * dotc(&c[j..], v);
            axpy(&mut c[j..], -y.conj(), v);
            *u = c[j].conj();
        }
        (e[j], taup[j]) = larfg(u[0], &mut u[1..]);
        u[0] = T::ONE;
        if taup[j] != T::default() {
            let x = &mut x[j + 1..];
            x.fill(T::default());
            gemv_add(x, right, m, j + 1, u);
            for (c, u) in right.chunks_exact_mut(m).zip(u.iter()) {
                axpy(&mut c[j + 1..], -(taup[j] * u.conj()), x);
            }
        }
    }
    Ok(Bidiagonal { d, e, a, pu, tauq, taup, m, n })
}

pub(crate) fn gebrd<T: Scalar>(cx: &mut Ctx, mut a: Vec<T>, m: usize, n: usize) -> Result<Bidiagonal<T>, SvdError> {
    if n <= UNBLOCKED {
        return gebd2(cx, a, m, n);
    }
    // (measured: flat between 8 and 32, the smaller blocks a little better for the smaller matrices)
    let nb = if n <= 128 { 8 } else { 24 };
    let (mut d, mut e) = (zeros::<f64>(n)?, zeros::<f64>(n.saturating_sub(1))?);
    let (mut tauq, mut taup) = (zeros::<T>(n)?, zeros::<T>(n.saturating_sub(1))?);
    let mut pu = zeros::<T>(n * n)?;
    let (mut xb, mut yb) = (zeros::<T>(m * nb)?, zeros::<T>(n * nb)?);
    let (mut corr, mut r, mut c1, mut c2) = (zeros::<T>(n)?, zeros::<T>(n)?, [T::default(); 32], [T::default(); 32]);
    let mut vx = zeros::<T>(2 * m * nb)?;
    let mut yu = zeros::<T>(2 * n * nb)?;
    let mut p = 0;
    while p < n {
        let k = nb.min(n - p);
        for j in p..p + k {
            cx.check()?;
            let l = j - p;
            let (left, right) = a.split_at_mut((j + 1) * m);
            let (left, col) = left.split_at_mut(j * m);
            let v = &mut col[j..];
            // the current column j
            if l > 0 {
                for q in 0..l {
                    c1[q] = -yb[j + q * n].conj();
                    c2[q] = -pu[j + (p + q) * n].conj();
                }
                gemv_add(v, left, m, p * m + j, &c1[..l]);
                gemv_add(v, &xb, m, j, &c2[..l]);
            }
            let alpha = v[0];
            let (beta, tq) = larfg(alpha, &mut v[1..]);
            d[j] = beta;
            tauq[j] = tq;
            v[0] = T::ONE;
            if j + 1 == n {
                break;
            }
            let v = &*v;
            let nr = n - j - 1; // the columns to the right
            // what V Y^H + X U^H take from A^H v, and the current row j, conjugated
            let (corr, r) = (&mut corr[..nr], &mut r[..nr]);
            corr.fill(T::default());
            for (i, r) in r.iter_mut().enumerate() {
                *r = right[i * m + j].conj();
            }
            if l > 0 {
                gemv_h(&mut c1[..l], left, m, p * m + j, v);
                gemv_h(&mut c2[..l], &xb, m, j, v);
                gemv_add(corr, &yb, n, j + 1, &c1[..l]);
                gemv_add(corr, &pu, n, p * n + j + 1, &c2[..l]);
                for q in 0..l {
                    c1[q] = -left[(p + q) * m + j].conj();
                    c2[q] = -xb[j + q * m].conj();
                }
                gemv_add(r, &yb, n, j + 1, &c1[..l]);
                gemv_add(r, &pu, n, p * n + j + 1, &c2[..l]);
            }
            // y = tauq (A^H v - corr), r = r - y, x = A r, in one pass
            let mr = m - j - 1; // the rows below
            let y = &mut yb[l * n + j + 1..(l + 1) * n];
            let x = &mut xb[l * m + j + 1..(l + 1) * m];
            x.fill(T::default());
            let mut i = 0;
            while i + 4 <= nr {
                let c = |q: usize| &right[(i + q) * m + j..(i + q + 1) * m];
                let t = T::dot4([c(0), c(1), c(2), c(3)], v);
                let mut g = [T::default(); 4];
                for q in 0..4 {
                    y[i + q] = tq * (t[q] - corr[i + q]);
                    r[i + q] = r[i + q] - y[i + q];
                    g[q] = r[i + q];
                }
                T::axpy4(x, [&c(0)[1..], &c(1)[1..], &c(2)[1..], &c(3)[1..]], g);
                i += 4;
            }
            while i < nr {
                let c = &right[i * m + j..(i + 1) * m];
                y[i] = tq * (dotc(c, v) - corr[i]);
                r[i] = r[i] - y[i];
                axpy(x, r[i], &c[1..]);
                i += 1;
            }
            let alpha = r[0];
            let (beta, tp) = larfg(alpha, &mut r[1..]);
            e[j] = beta;
            taup[j] = tp;
            r[0] = T::ONE;
            pu[j * n + j + 1..(j + 1) * n].copy_from_slice(r);
            if tp == T::default() {
                x.fill(T::default());
                continue;
            }
            if beta.abs() > 1e-280 {
                axpy(x, T::from_re(-beta), &right[j + 1..m]);
                let s = (alpha - T::from_re(beta)).recip();
                x.iter_mut().for_each(|x| *x = *x * s);
            } else {
                // (r was near underflow: x from u itself)
                x.fill(T::default());
                gemv_add(x, right, m, j + 1, r);
            }
            debug_assert_eq!(x.len(), mr);
            // the rest of the current matrix's product: - V (Y^H u) - X (U^H u)
            gemv_h(&mut c1[..=l], &yb, n, j + 1, r);
            gemv_h(&mut c2[..l], &pu, n, p * n + j + 1, r);
            let (xl, xr) = xb.split_at_mut(l * m);
            let x = &mut xr[j + 1..m];
            for c in c1[..=l].iter_mut().chain(&mut c2[..l]) {
                *c = -*c;
            }
            gemv_add(x, left, m, p * m + j + 1, &c1[..l]);
            axpy(x, c1[l], &col[j + 1..]);
            gemv_add(x, xl, m, j + 1, &c2[..l]);
            x.iter_mut().for_each(|x| *x = *x * tp);
        }
        let q = p + k;
        if q < n {
            // A[q.., q..] -= [V X] [Y U]^H
            let (mm, nn) = (m - q, n - q);
            let (left, right) = a.split_at_mut(q * m);
            for i in 0..k {
                vx[i * mm..(i + 1) * mm].copy_from_slice(&left[(p + i) * m + q..(p + i + 1) * m]);
                vx[(k + i) * mm..(k + i + 1) * mm].copy_from_slice(&xb[i * m + q..(i + 1) * m]);
                for c in 0..nn {
                    yu[i + c * 2 * k] = yb[q + c + i * n].conj();
                    yu[k + i + c * 2 * k] = pu[q + c + (p + i) * n].conj();
                }
            }
            T::gemm(cx, true, mm, nn, 2 * k, &vx, mm, &yu, 2 * k, &mut right[q..], m)?;
        }
        p = q;
    }
    Ok(Bidiagonal { d, e, a, pu, tauq, taup, m, n })
}
