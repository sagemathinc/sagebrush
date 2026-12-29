//! One-sided Jacobi after a QR factorization with column pivoting (Drmac and Veselic 2008): A P = Q R, then rotations
//! from the right make the columns of X = R^H orthogonal, X J = W S, so A = (Q J) S (P W)^H. When A = C D with D diagonal
//! and C's columns of unit length, every singular value has a relative error of about cond(C) eps, however D is graded.
//! The sweeps have the pivoting, the rotation and the tolerance of LAPACK's dgesvj, `pivoted` is its dlaqp2 (PROVENANCE.md).

use crate::house::{apply_q, geqrf, larfg, Reflectors};
use crate::scalar::{axpy, dotc, exponent, nrm2, scale2, Ctx, Scalar};
use crate::types::{size, zeros, SvdError};

const EPS: f64 = f64::EPSILON / 2.0;
const SWEEPS: usize = 40;

/// The singular values, descending, and for `nu` > 0 the first nu columns of U (m x nu) and V (n x n).
pub(crate) type Triple<T> = (Vec<f64>, Vec<T>, Vec<T>);

/// For m >= n; None if the sweeps ran out before every pair of columns was orthogonal to rounding, or if the vectors
/// came out not orthonormal (columns near underflow have too few digits).
pub(crate) fn jacobi<T: Scalar>(cx: &mut Ctx, mut a: Vec<T>, m: usize, n: usize, nu: usize) -> Result<Option<Triple<T>>, SvdError> {
    let vectors = nu > 0;
    let (tau, perm) = pivoted(cx, &mut a, m, n)?;
    let mut x = zeros::<T>(size::<T>(n, n)?)?;
    for j in 0..n {
        for i in j..n {
            x[j * n + i] = a[i * m + j].conj();
        }
    }
    let mut jj = zeros::<T>(if vectors { n * n } else { 0 })?;
    if vectors {
        for i in 0..n {
            jj[i * n + i] = T::ONE;
        }
    }
    let mut nrm: Vec<f64> = x.chunks_exact(n.max(1)).map(nrm2).collect();
    let tol = EPS * (n as f64).sqrt().max(4.0);
    let mut worst = f64::INFINITY;
    // (sweeps in a row that didn't halve the least `worst` so far)
    let (mut least, mut idle) = (f64::INFINITY, 0);
    for _ in 0..SWEEPS {
        worst = 0.0f64;
        for p in 0..n {
            cx.check()?;
            // the largest remaining column first (de Rijk)
            let mut b = p;
            for q in p + 1..n {
                if nrm[q] > nrm[b] {
                    b = q;
                }
            }
            if b != p {
                nrm.swap(p, b);
                swap_cols(&mut x, n, p, b);
                if vectors {
                    swap_cols(&mut jj, n, p, b);
                }
            }
            for q in p + 1..n {
                if nrm[p] == 0.0 || nrm[q] == 0.0 {
                    continue;
                }
                let (l, r) = x.split_at_mut(q * n);
                let (xp, xq) = (&mut l[p * n..(p + 1) * n], &mut r[..n]);
                let h = cosine(xp, xq, nrm[p], nrm[q]);
                let c = h.re().hypot(h.im());
                if c <= tol {
                    continue;
                }
                worst = worst.max(c);
                let zeta = (nrm[q] / nrm[p] - nrm[p] / nrm[q]) / (2.0 * c);
                let t = 1f64.copysign(zeta) / (zeta.abs() + 1f64.hypot(zeta));
                let co = 1.0 / 1f64.hypot(t);
                // (the phase that makes x_p^H x_q real and positive)
                let ph = h.conj().scale(1.0 / c);
                turn(xp, xq, co, co * t, ph);
                (nrm[p], nrm[q]) = (nrm2(xp), nrm2(xq));
                if vectors {
                    let (l, r) = jj.split_at_mut(q * n);
                    turn(&mut l[p * n..(p + 1) * n], &mut r[..n], co, co * t, ph);
                }
            }
        }
        // (settled; or rounding noise that turning doesn't settle, as in matrices of rank one)
        idle = if worst <= 0.5 * least { 0 } else { idle + 1 };
        least = least.min(worst);
        if worst == 0.0 || idle == 6 {
            break;
        }
    }
    if worst > (n as f64) * EPS {
        return Ok(None);
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&i, &j| nrm[j].total_cmp(&nrm[i]));
    let s: Vec<f64> = idx.iter().map(|&i| nrm[i]).collect();
    if !vectors {
        return Ok(Some((s, Vec::new(), Vec::new())));
    }
    // W: the columns over their lengths, completed to a basis where the length is zero
    let rank = s.iter().take_while(|x| **x > 0.0).count();
    let mut w = zeros::<T>(n * n)?;
    for (k, &i) in idx.iter().enumerate().take(rank) {
        // (scaled first: near underflow the length is too coarse a number to divide by)
        let e = exponent(nrm[i]);
        let o = &mut w[k * n..(k + 1) * n];
        for (o, v) in o.iter_mut().zip(&x[i * n..(i + 1) * n]) {
            *o = scale2(*v, -e);
        }
        let r = 1.0 / nrm2(o);
        o.iter_mut().for_each(|o| *o = o.scale(r));
    }
    drop(x);
    if rank < n {
        let mut f = zeros::<T>(n * rank)?;
        f.copy_from_slice(&w[..n * rank]);
        let tau = geqrf(cx, &mut f, n, rank)?;
        for k in rank..n {
            w[k * n + k] = T::ONE;
        }
        apply_q(cx, &Reflectors { a: &f, lda: n, m: n, off: 0, tau: &tau }, &mut w[rank * n..], n, n - rank)?;
    }
    let mut v = zeros::<T>(n * n)?;
    for k in 0..n {
        for (i, &p) in perm.iter().enumerate() {
            v[k * n + p] = w[k * n + i];
        }
    }
    let mut u = zeros::<T>(size::<T>(m, nu)?)?;
    for k in 0..nu {
        if k < n {
            u[k * m..k * m + n].copy_from_slice(&jj[idx[k] * n..(idx[k] + 1) * n]);
        } else {
            u[k * m + k] = T::ONE;
        }
    }
    apply_q(cx, &Reflectors { a: &a, lda: m, m, off: 0, tau: &tau }, &mut u, m, nu)?;
    // (U's columns past n are the reflectors' alone)
    let limit = 40.0 * (m as f64 + 4.0) * EPS;
    if !(orthogonality(cx, &v, n, n)? <= limit && orthogonality(cx, &u[..m * n.min(nu)], m, n.min(nu))? <= limit) {
        return Ok(None);
    }
    Ok(Some((s, u, v)))
}

/// |Q^H Q - I|_F, as computed, for the m x n matrix q.
fn orthogonality<T: Scalar>(cx: &mut Ctx, q: &[T], m: usize, n: usize) -> Result<f64, SvdError> {
    let mut qh = zeros::<T>(m * n)?;
    for (j, c) in q.chunks_exact(m).enumerate() {
        for (i, x) in c.iter().enumerate() {
            qh[i * n + j] = x.conj();
        }
    }
    let mut g = zeros::<T>(n * n)?;
    T::gemm(cx, false, n, n, m, &qh, n, q, m, &mut g, n)?;
    for i in 0..n {
        g[i * n + i] = g[i * n + i] - T::ONE;
    }
    Ok(nrm2(&g))
}

fn swap_cols<T: Copy>(x: &mut [T], n: usize, p: usize, q: usize) {
    let (l, r) = x.split_at_mut(q * n);
    l[p * n..(p + 1) * n].swap_with_slice(&mut r[..n]);
}

/// x^H y / (|x| |y|), with no underflow on the way.
fn cosine<T: Scalar>(x: &[T], y: &[T], nx: f64, ny: f64) -> T {
    if nx > 1e-130 && ny > 1e-130 {
        return dotc(x, y).scale(1.0 / nx).scale(1.0 / ny);
    }
    let (ex, ey) = (exponent(nx), exponent(ny));
    let mut s = T::default();
    for (x, y) in x.iter().zip(y) {
        s = s + scale2(*x, -ex).conj() * scale2(*y, -ey);
    }
    s.scale(1.0 / crate::scalar::ldexp(nx, -ex)).scale(1.0 / crate::scalar::ldexp(ny, -ey))
}

/// (x, y) := (c x - s ph y, s x + c ph y)
fn turn<T: Scalar>(x: &mut [T], y: &mut [T], c: f64, s: f64, ph: T) {
    let (a, b) = (ph.scale(c), ph.scale(s));
    for (x, y) in x.iter_mut().zip(y) {
        let t = *x;
        *x = t.scale(c) - *y * b;
        *y = t.scale(s) + *y * a;
    }
}

/// A P = Q R (Businger and Golub 1965), in place as [`geqrf`]; column j of A P is column perm[j] of A. Adapted from LAPACK's dlaqp2,
/// with its two norms a column (here `nrm` and `at_last`) and its test for computing a norm anew.
fn pivoted<T: Scalar>(cx: &Ctx, a: &mut [T], m: usize, n: usize) -> Result<(Vec<T>, Vec<usize>), SvdError> {
    let mut tau = zeros::<T>(n)?;
    let mut perm: Vec<usize> = (0..n).collect();
    let mut nrm: Vec<f64> = a.chunks_exact(m.max(1)).map(nrm2).collect();
    let mut at_last = nrm.clone();
    for j in 0..n {
        cx.check()?;
        let mut b = j;
        for q in j + 1..n {
            if nrm[q] > nrm[b] {
                b = q;
            }
        }
        if b != j {
            swap_cols(a, m, j, b);
            perm.swap(j, b);
            nrm.swap(j, b);
            at_last.swap(j, b);
        }
        let (l, r) = a.split_at_mut((j + 1) * m);
        let v = &mut l[j * m + j..];
        let alpha = v[0];
        let (beta, t) = larfg(alpha, &mut v[1..]);
        tau[j] = t;
        v[0] = T::ONE;
        for (q, c) in r.chunks_exact_mut(m).enumerate() {
            let q = q + j + 1;
            if t != T::default() {
                let w = dotc(v, &c[j..]);
                axpy(&mut c[j..], -(t.conj() * w), v);
            }
            // the length of what is left: downdated while that is accurate, else computed
            if nrm[q] > 0.0 {
                let x = c[j].re().hypot(c[j].im()) / nrm[q];
                let f = ((1.0 - x) * (1.0 + x)).max(0.0);
                let g = nrm[q] / at_last[q];
                if f * g * g <= 1e-8 {
                    nrm[q] = nrm2(&c[j + 1..]);
                    at_last[q] = nrm[q];
                } else {
                    nrm[q] *= f.sqrt();
                }
            }
        }
        v[0] = T::from_re(beta);
    }
    Ok((tau, perm))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// What pivoting promises: |r_jj| is at least the length of every later column from row j down, though most lengths are only downdated.
    #[test]
    fn pivots_are_the_longest() {
        let (m, n) = (30, 24);
        let a: Vec<f64> = (0..m * n).map(|q| ((((q % m) * (q % m) + 3) * (q / m + 7) + (q / m) * (q / m) * 5) % 1009) as f64 - 500.0).collect();
        let mut r = a.clone();
        let (_, perm) = pivoted(&Ctx::new(&|| false), &mut r, m, n).unwrap();
        for j in 0..n {
            for q in j..n {
                assert!(nrm2(&r[q * m + j..q * m + q + 1]) <= r[j * m + j].abs() * (1.0 + 1e-14), "{j} {q}");
            }
            // (column j of A P is column perm[j] of A, and keeps its length)
            assert!((nrm2(&r[j * m..j * m + j + 1]) / nrm2(&a[perm[j] * m..(perm[j] + 1) * m]) - 1.0).abs() < 1e-14);
        }
    }
    /// (3, 4) and (4, 3) have the cosine 24 / 25, at every scale.
    #[test]
    fn cosines() {
        for (e, f) in [(0, 0), (-1000, 0), (-1000, -900), (-1060, -1060)] {
            let c = |a: f64, b: f64, e| [scale2(a, e), scale2(b, e)];
            let (x, y) = (c(3.0, 4.0, e), c(4.0, 3.0, f));
            assert!((cosine(&x, &y, nrm2(&x), nrm2(&y)) - 0.96).abs() < 1e-15, "{e} {f}");
        }
    }
}
