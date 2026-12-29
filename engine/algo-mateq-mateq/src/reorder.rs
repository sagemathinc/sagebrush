//! Reordering a Schur form: adjacent diagonal blocks are swapped by the direct method of Bai and Demmel, with
//! one code for real (blocks of order 1 or 2, not standardized) and complex matrices (order 1).

use crate::trisyl::small_solve;
use crate::types::{poll, Error, Scalar};
use eig_dense::Cancel;

/// Swaps the diagonal blocks of orders p (at j) and q (at j + p) of the n x n matrix T, T := G^H T G and
/// Z := Z G with a unitary G of order p + q. Returns false, with T and Z untouched, if the block that should
/// become zero is larger than 10 eps times the largest entry of the two blocks. Adapted from dlaexc.f, LAPACK 3.12.0.
fn swap<T: Scalar>(t: &mut [T], z: &mut [T], n: usize, j: usize, p: usize, q: usize) -> bool {
    let nd = p + q;
    let mut d = [[T::default(); 4]; 4];
    let mut size = 0.0f64;
    for (r, row) in d.iter_mut().enumerate().take(nd) {
        for (c, v) in row.iter_mut().enumerate().take(nd) {
            *v = t[j + r + (j + c) * n];
            size = size.max(v.abs());
        }
    }
    if size == 0.0 {
        return true;
    }
    // T11 X - X T22 = T12
    let mut k = [[T::default(); 4]; 4];
    let mut x = [T::default(); 4];
    for c in 0..q {
        for r in 0..p {
            let row = r + c * p;
            for i in 0..p {
                k[row][i + c * p] = k[row][i + c * p] + d[r][i];
            }
            for i in 0..q {
                k[row][r + i * p] = k[row][r + i * p] - d[p + i][p + c];
            }
            x[row] = d[r][p + c];
        }
    }
    let smin = (f64::EPSILON * size).max(f64::MIN_POSITIVE / f64::EPSILON);
    small_solve(&mut k, &mut x, p * q, smin);
    // [-X; I] spans the invariant subspace of T22. Gram-Schmidt, twice, on it and then on the unit vectors
    // completes it to a unitary G (order at most 4).
    let mut g: [[T; 4]; 4] = [[T::default(); 4]; 4]; // g[c] is column c
    let mut have = 0;
    for cand in 0..q + nd {
        if have == nd {
            break;
        }
        let mut v = [T::default(); 4];
        if cand < q {
            for r in 0..p {
                v[r] = -x[r + cand * p];
            }
            v[p + cand] = T::real(1.0);
        } else {
            v[cand - q] = T::real(1.0);
        }
        let len = |v: &[T; 4]| {
            let m = v.iter().fold(0.0f64, |m, x| m.max(x.big()));
            if m == 0.0 { 0.0 } else { m * v.iter().map(|x| (x.abs() / m).powi(2)).sum::<f64>().sqrt() }
        };
        let l = len(&v);
        if !(l > 0.0 && l < f64::INFINITY) {
            return false;
        }
        v.iter_mut().for_each(|x| *x = x.scale(1.0 / l));
        for _ in 0..2 {
            for u in g.iter().take(have) {
                let s = u.iter().zip(&v).fold(T::default(), |s, (&a, &b)| s + a.conj() * b);
                v.iter_mut().zip(u).for_each(|(b, &a)| *b = *b - a * s);
            }
        }
        let l = len(&v);
        if l < if cand < q { 1e-12 } else { 0.4 } {
            if cand < q {
                return false;
            }
            continue;
        }
        v.iter_mut().for_each(|x| *x = x.scale(1.0 / l));
        // (once more after normalizing: the first pass may have cancelled)
        for u in g.iter().take(have) {
            let s = u.iter().zip(&v).fold(T::default(), |s, (&a, &b)| s + a.conj() * b);
            v.iter_mut().zip(u).for_each(|(b, &a)| *b = *b - a * s);
        }
        let l = len(&v);
        v.iter_mut().for_each(|x| *x = x.scale(1.0 / l));
        g[have] = v;
        have += 1;
    }
    if have < nd {
        return false;
    }
    // the test on a copy: rows q.. of G^H D G in columns 0..q
    let mut low = 0.0f64;
    for gc in g.iter().take(q) {
        let mut dg = [T::default(); 4];
        for (r, v) in dg.iter_mut().enumerate().take(nd) {
            *v = (0..nd).fold(T::default(), |s, i| s + d[r][i] * gc[i]);
        }
        for gr in g.iter().take(nd).skip(q) {
            low = low.max((0..nd).fold(T::default(), |s, i| s + gr[i].conj() * dg[i]).abs());
        }
    }
    if !(low <= 10.0 * f64::EPSILON * size) {
        return false;
    }
    // columns j..j+nd of T (rows 0..j+nd) and of Z, then rows j..j+nd of T
    for (a, rows) in [(&mut *t, j + nd), (&mut *z, n)] {
        let (_, tail) = a.split_at_mut(j * n);
        let mut it = tail.chunks_exact_mut(n);
        let cols: [&mut [T]; 4] = core::array::from_fn(|c| if c < nd { it.next().map_or(&mut [][..], |x| &mut x[..rows]) } else { &mut [][..] });
        for r in 0..rows {
            let old: [T; 4] = core::array::from_fn(|c| if c < nd { cols[c][r] } else { T::default() });
            for (c, gc) in g.iter().enumerate().take(nd) {
                let mut s = old[0] * gc[0];
                for i in 1..nd {
                    s = s + old[i] * gc[i];
                }
                cols[c][r] = s;
            }
        }
    }
    let gh: [[T; 4]; 4] = core::array::from_fn(|c| core::array::from_fn(|r| g[c][r].conj()));
    for col in t[j * n..].chunks_exact_mut(n) {
        let part = &mut col[j..j + nd];
        let mut old = [T::default(); 4];
        old[..nd].copy_from_slice(part);
        for (v, gc) in part.iter_mut().zip(&gh) {
            let mut s = gc[0] * old[0];
            for i in 1..nd {
                s = s + gc[i] * old[i];
            }
            *v = s;
        }
    }
    for c in 0..q {
        for r in q..nd {
            t[j + r + (j + c) * n] = T::default();
        }
    }
    true
}

/// Moves the diagonal blocks of T with `select(position)` true to the front, keeping their order. Returns the
/// order of the leading part, or None when a swap was refused. Adapted from dtrsen.f, LAPACK 3.12.0.
pub fn to_front<T: Scalar>(t: &mut [T], z: &mut [T], n: usize, select: &[bool], cancel: Cancel) -> Result<Option<usize>, Error> {
    let mut front = 0;
    let mut j = 0;
    while j < n {
        let b = if j + 1 < n && t[j + 1 + j * n] != T::default() { 2 } else { 1 };
        if select[j] {
            poll(cancel)?;
            let mut at = j;
            while at > front {
                poll(cancel)?;
                let p = if at >= front + 2 && t[at - 1 + (at - 2) * n] != T::default() { 2 } else { 1 };
                if !swap(t, z, n, at - p, p, b) {
                    return Ok(None);
                }
                at -= p;
            }
            front += b;
        }
        j += b;
    }
    Ok(Some(front))
}
