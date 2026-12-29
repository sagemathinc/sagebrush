//! Isolating eigenvalues by permutations, and the reduction to Hessenberg-triangular form.

use crate::pencil::{rot_cols, Pencil};
use crate::scalar::{norm, Scalar};
use crate::types::{Cancel, QzError};

/// Exchanges rows and columns so that H and T are upper triangular outside the active block lo..hi
/// (returned, half-open), as dggbal's JOB = 'P' does; Q and Z become the permutation matrices. A row of the
/// active block with at most one column in which H or T is nonzero goes to the bottom, then columns with at
/// most one such row go to the top. Counting makes it O(n^2) in all.
pub(crate) fn isolate<F: Scalar>(p: &mut Pencil<F>) -> (usize, usize) {
    let n = p.n;
    let (mut lo, mut hi) = (0, n);
    let nz = |p: &Pencil<F>, i: usize, j: usize| p.h(i, j) != F::ZERO || p.t(i, j) != F::ZERO;
    // rows
    let mut count: Vec<usize> = (0..n).map(|i| (0..n).filter(|&j| nz(p, i, j)).count()).collect();
    while hi > 0 {
        let Some(i) = (0..hi).rev().find(|&i| count[i] <= 1) else { break };
        let j = (0..hi).rev().find(|&j| nz(p, i, j)).unwrap_or(hi - 1);
        let l = hi - 1;
        for r in 0..hi {
            if nz(p, r, j) {
                count[r] -= 1;
            }
        }
        swap_rows(p, i, l);
        swap_cols(p, j, l);
        count.swap(i, l);
        hi = l;
    }
    // columns
    let mut count: Vec<usize> = (0..n).map(|j| (lo..hi).filter(|&i| nz(p, i, j)).count()).collect();
    while lo < hi {
        let Some(j) = (lo..hi).find(|&j| count[j] <= 1) else { break };
        let i = (lo..hi).find(|&i| nz(p, i, j)).unwrap_or(lo);
        for c in lo..hi {
            if nz(p, i, c) {
                count[c] -= 1;
            }
        }
        swap_rows(p, i, lo);
        swap_cols(p, j, lo);
        count.swap(j, lo);
        lo += 1;
    }
    (lo, hi)
}

fn swap_rows<F: Scalar>(p: &mut Pencil<F>, i: usize, k: usize) {
    if i == k {
        return;
    }
    let n = p.n;
    for m in [&mut p.h, &mut p.t] {
        m.chunks_exact_mut(n).for_each(|c| c.swap(i, k));
    }
    swap_col(&mut p.q, n, i, k);
}
fn swap_cols<F: Scalar>(p: &mut Pencil<F>, i: usize, k: usize) {
    if i == k {
        return;
    }
    let n = p.n;
    swap_col(&mut p.h, n, i, k);
    swap_col(&mut p.t, n, i, k);
    swap_col(&mut p.z, n, i, k);
}
fn swap_col<F: Scalar>(m: &mut [F], n: usize, i: usize, k: usize) {
    if !m.is_empty() {
        for r in 0..n {
            m.swap(r + i * n, r + k * n);
        }
    }
}

/// The reflector P = I - tau v v^H (Hermitian, v[0] = 1, tau real) with P x = beta e1, |beta| = ||x||.
/// With u = x0/|x0|: v = (x + u ||x|| e1) / (u (|x0| + ||x||)), tau = 2 / v^H v, beta = -u ||x||
/// (Golub and Van Loan 5.1.2; derivation in SPEC.md). x holds v[1..] on return, x[0] = 1. tau = 0 when
/// x[1..] = 0.
pub(crate) fn reflector<F: Scalar>(x: &mut [F]) -> (F, f64) {
    let Some((&x0, rest)) = x.split_first() else { return (F::ZERO, 0.0) };
    let m = x.iter().fold(0.0f64, |m, v| m.max(v.largest()));
    if rest.iter().all(|v| *v == F::ZERO) || !m.is_finite() {
        if let Some(f) = x.first_mut() {
            *f = F::ONE;
        }
        return (x0, 0.0);
    }
    // scaled by a power of 2, so that no quotient below leaves the range
    let e = crate::types::exponent(m);
    x.iter_mut().for_each(|v| *v = v.shift(-e));
    let nrm = norm(x);
    let y0 = x[0];
    let a0 = y0.modulus();
    let u = if y0 == F::ZERO { F::ONE } else { y0.phase() };
    let d = a0 + nrm;
    let uc = u.conj();
    x.iter_mut().for_each(|v| *v = (*v * uc).unscale(d));
    x[0] = F::ONE;
    // tau from v as it is rounded: P stays orthogonal to the last bit or so. (|x0| + ||x||)/||x|| is the same
    // number, but for vectors of length 1 the error of ||x|| has a bias, and Q and Z drift.)
    let mut s = 0.0;
    for v in x.iter().rev() {
        let z = v.c();
        s += z.re * z.re + z.im * z.im;
    }
    (-(u.scale(nrm)).shift(e), 2.0 / s)
}

/// col := (I - tau v v^H) col
#[inline]
fn reflect<F: Scalar>(v: &[F], tau: f64, col: &mut [F]) {
    let mut w = F::ZERO;
    for (a, b) in v.iter().zip(col.iter()) {
        w = w + a.conj() * *b;
    }
    let w = w.scale(tau);
    for (a, b) in v.iter().zip(col.iter_mut()) {
        *b = *b - *a * w;
    }
}

/// Moler and Stewart's reduction of the active block lo..hi: T = B becomes triangular by reflectors, then
/// H = A Hessenberg by rotations on rows, each followed by a rotation on columns that restores T.
///
/// The rotations of one column of A are gathered: those on rows depend on that column alone, so they are
/// applied to A, B and Q first, column by column; T is then upper Hessenberg, and the rotations on columns,
/// from the last row up, make it triangular again. Rotations on rows commute with those on columns, so this
/// is the usual reduction in another order, with every inner loop along columns.
pub(crate) fn hessenberg_triangular<F: Scalar>(p: &mut Pencil<F>, lo: usize, hi: usize, cancel: Cancel) -> Result<(), QzError> {
    let n = p.n;
    if hi <= lo + 1 {
        return Ok(());
    }
    // B = Q R
    let mut v = vec![F::ZERO; hi - lo];
    for j in lo..hi - 1 {
        if cancel() {
            return Err(QzError::Cancelled);
        }
        let v = &mut v[..hi - j];
        v.copy_from_slice(&p.t[j + j * n..hi + j * n]);
        let (beta, tau) = reflector(v);
        p.t[j + j * n..hi + j * n].iter_mut().for_each(|x| *x = F::ZERO);
        p.set_t(j, j, beta);
        if tau == 0.0 {
            continue;
        }
        for c in j + 1..n {
            reflect(v, tau, &mut p.t[j + c * n..hi + c * n]);
        }
        for c in lo..n {
            reflect(v, tau, &mut p.h[j + c * n..hi + c * n]);
        }
        if !p.q.is_empty() {
            // Q := Q P: w = Q v, Q -= tau w v^H
            let mut w = vec![F::ZERO; n];
            for (k, &vk) in v.iter().enumerate() {
                let col = &p.q[(j + k) * n..(j + k + 1) * n];
                w.iter_mut().zip(col).for_each(|(x, &y)| *x = *x + y * vk);
            }
            for (k, &vk) in v.iter().enumerate() {
                let f = vk.conj().scale(tau);
                let col = &mut p.q[(j + k) * n..(j + k + 1) * n];
                col.iter_mut().zip(&w).for_each(|(x, &y)| *x = *x - y * f);
            }
        }
    }
    // A to Hessenberg form
    let mut rot: Vec<(f64, F)> = vec![(1.0, F::ZERO); hi];
    for j in lo..hi.saturating_sub(2) {
        if cancel() {
            return Err(QzError::Cancelled);
        }
        for k in (j + 2..hi).rev() {
            let (c, s, r) = F::rotation(p.h(k - 1, j), p.h(k, j));
            p.set_h(k - 1, j, r);
            p.set_h(k, j, F::ZERO);
            rot[k] = (c, s);
        }
        for col in j + 1..n {
            rows_up(&mut p.h[col * n..(col + 1) * n], &rot, j + 2, hi);
            rows_up(&mut p.t[col * n..(col + 1) * n], &rot, j + 2, hi.min(col + 2));
        }
        if !p.q.is_empty() {
            for k in (j + 2..hi).rev() {
                let (c, s) = rot[k];
                rot_cols(&mut p.q, n, k - 1, k, c, s.conj(), 0, n);
            }
        }
        for k in (j + 2..hi).rev() {
            let (c, s, r) = F::rotation(p.t(k, k), p.t(k, k - 1));
            p.set_t(k, k, r);
            p.set_t(k, k - 1, F::ZERO);
            rot_cols(&mut p.t, n, k, k - 1, c, s, 0, k);
            rot_cols(&mut p.h, n, k, k - 1, c, s, 0, hi);
            if !p.z.is_empty() {
                rot_cols(&mut p.z, n, k, k - 1, c, s, 0, n);
            }
        }
    }
    Ok(())
}

/// The rotations rot[k] on rows (k-1, k), k from hi-1 down to lo, of one column.
#[inline]
fn rows_up<F: Scalar>(col: &mut [F], rot: &[(f64, F)], lo: usize, hi: usize) {
    if hi <= lo {
        return;
    }
    let mut low = col[hi - 1];
    for k in (lo..hi).rev() {
        let (c, s) = rot[k];
        let up = col[k - 1];
        col[k] = low.scale(c) - s.conj() * up;
        low = up.scale(c) + s * low;
    }
    col[lo - 1] = low;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The reflector of a vector near either end of the range is that of the same vector in the middle.
    #[test]
    fn a_reflector_doesn_t_depend_on_the_scale() {
        let x = [0.75, -1.25, 0.5];
        let mut y = x;
        let (b, tau) = reflector(&mut y);
        for e in [-1060, -1000, -300, 300, 1000, 1023] {
            let mut z = x.map(|v| v.shift(e));
            let (c, s) = reflector(&mut z);
            assert!(z == y && s == tau && c == b.shift(e), "{e}: {z:?} {y:?}");
        }
    }
}
