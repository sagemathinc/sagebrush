//! Exchanging neighbouring diagonal blocks of a generalized Schur form, and sorting by exchanges.

use crate::pencil::Pencil;
use crate::qz;
use crate::scalar::Scalar;
use crate::types::{exponent, ldexp, Cancel, QzError, ULP};

/// What is left below the diagonal after an exchange may be at most this, relative to the Frobenius norm of the
/// two blocks together (dtgex2's bound, LAPACK 3.12.1).
const ACCEPT: f64 = 20.0 * ULP;

/// Exchanges the blocks of sizes n1 (at j) and n2 (at j + n1). Returns false, with nothing changed, when that
/// can't be done stably.
fn swap<F: Scalar>(p: &mut Pencil<F>, j: usize, n1: usize, n2: usize, cancel: Cancel) -> Result<bool, QzError> {
    // eigenvalues that are exactly infinite or 0 stay so: the zero moves with its 1 x 1 block
    let zeros = |p: &Pencil<F>, i: usize, size: usize| (size == 1 && p.t(i, i) == F::ZERO, size == 1 && p.h(i, i) == F::ZERO);
    let (first, second) = (zeros(p, j, n1), zeros(p, j + n1, n2));
    let ok = if n1 == 1 && n2 == 1 { swap_single(p, j) } else { F::swap_blocks(p, j, n1, n2) };
    if !ok {
        return Ok(false);
    }
    let end = j + n1 + n2;
    let m = |a: &[F]| (j..end).flat_map(|c| (j..end).map(move |r| (r, c))).fold(0.0f64, |x, (r, c)| x.max(a[r + c * p.n].largest()));
    let (small_h, small_t) = (ACCEPT * m(&p.h), ACCEPT * m(&p.t));
    for (i, (inf, zero)) in [(j, second), (j + n2, first)] {
        if inf && p.t(i, i).largest() <= small_t {
            p.set_t(i, i, F::ZERO);
        }
        if zero && p.h(i, i).largest() <= small_h {
            p.set_h(i, i, F::ZERO);
        }
    }
    // standard form for the 2 x 2 blocks at their new places (they may split into two real eigenvalues)
    for (at, size) in [(j, n2), (j + n2, n1)] {
        if size == 2 {
            let n = p.n;
            // T triangular first
            let (c, s, r) = F::rotation(p.t(at + 1, at + 1), p.t(at + 1, at));
            p.set_t(at + 1, at + 1, r);
            p.set_t(at + 1, at, F::ZERO);
            p.right(at + 1, at, c, s, 0, at + 2, at + 1);
            debug_assert!(at + 2 <= n);
            qz::iterate(p, at, at + 2, true, cancel)?;
        }
    }
    p.standard_signs(j, end, true);
    Ok(true)
}

/// Two 1 x 1 blocks (dtgex2, ztgex2): the first new right vector y solves (s22 T - t22 S) y = 0 in the first
/// row; the rows are then rotated to make the larger of the two products triangular.
fn swap_single<F: Scalar>(p: &mut Pencil<F>, j: usize) -> bool {
    let g = |m: &[F]| [m[j + j * p.n], m[j + (j + 1) * p.n], m[j + 1 + (j + 1) * p.n]];
    let (s0, t0) = (g(&p.h), g(&p.t));
    let e = |m: &[F; 3]| {
        let x = m.iter().fold(0.0f64, |m, v| m.max(v.largest()));
        if x > 0.0 { exponent(x) } else { 0 }
    };
    let (es, et) = (e(&s0), e(&t0));
    let ([s11, s12, s22], [t11, t12, t22]) = (s0.map(|v| v.shift(-es)), t0.map(|v| v.shift(-et)));
    // an eigenvalue (0, 0): any order is as good as any other, and none can be claimed
    let none = |s: F, t: F| s.largest() <= ACCEPT && t.largest() <= ACCEPT;
    if none(s11, t11) || none(s22, t22) {
        return false;
    }
    let f = s22 * t11 - t22 * s11;
    let g = s22 * t12 - t22 * s12;
    let (c, s, _) = F::rotation(g, f);
    // columns: y = c col1 - conj(s) col2 first, then s col1 + c col2
    let right = |a: F, b: F| (a.scale(c) - s.conj() * b, b.scale(c) + s * a);
    let (a11, a12) = right(s11, s12);
    let (a21, a22) = right(F::ZERO, s22);
    let (b11, b12) = right(t11, t12);
    let (b21, b22) = right(F::ZERO, t22);
    let (cl, sl, _) = if s22.modulus() * t11.modulus() >= s11.modulus() * t22.modulus() { F::rotation(a11, a21) } else { F::rotation(b11, b21) };
    let low = |x: F, y: F| (y.scale(cl) - sl.conj() * x).modulus();
    let size = |v: [F; 4]| v.iter().fold(0.0f64, |m, x| m.hypot(x.modulus()));
    if low(a11, a21) > ACCEPT * size([a11, a12, a21, a22]) || low(b11, b21) > ACCEPT * size([b11, b12, b21, b22]) {
        return false;
    }
    p.right(j + 1, j, c, s, 0, j + 2, j + 2);
    let hi = p.n;
    p.left(j, cl, sl, j, j, hi);
    p.set_h(j + 1, j, F::ZERO);
    p.set_t(j + 1, j, F::ZERO);
    true
}

/// A small dense matrix, at most 8 x 9, by rows.
type Small = [[f64; 9]; 8];

/// Solves the k x k system in m (right side in column k) by elimination with complete pivoting; pivots below
/// ulp times the largest entry are replaced by that.
fn solve(m: &mut Small, k: usize) -> [f64; 8] {
    let big = m.iter().take(k).flat_map(|r| r.iter().take(k)).fold(0.0f64, |a, v| a.max(v.abs()));
    let least = (ULP * big).max(1e-280);
    let mut order = [0usize, 1, 2, 3, 4, 5, 6, 7];
    for i in 0..k {
        let (mut r, mut c) = (i, i);
        for a in i..k {
            for b in i..k {
                if m[a][b].abs() > m[r][c].abs() {
                    (r, c) = (a, b);
                }
            }
        }
        m.swap(i, r);
        m.iter_mut().for_each(|row| row.swap(i, c));
        order.swap(i, c);
        if m[i][i].abs() < least {
            m[i][i] = least;
        }
        let pivot = m[i];
        for row in m.iter_mut().take(k).skip(i + 1) {
            let l = row[i] / pivot[i];
            for (x, y) in row.iter_mut().zip(&pivot).skip(i) {
                *x -= l * y;
            }
        }
    }
    let mut x = [0.0; 8];
    for i in (0..k).rev() {
        let s: f64 = (i + 1..k).map(|c| m[i][c] * x[order[c]]).sum();
        x[order[i]] = (m[i][k] - s) / m[i][i];
    }
    x
}

/// An orthogonal m x m matrix (by columns, in [[_; 4]; 4], first index the column) whose first k columns span
/// those of x; reflectors.
fn basis(mut x: [[f64; 4]; 2], m: usize, k: usize) -> [[f64; 4]; 4] {
    let mut u = [[0.0; 4]; 4];
    for (i, c) in u.iter_mut().enumerate() {
        c[i] = 1.0;
    }
    for i in 0..k {
        let mut v = [0.0; 4];
        v[i..m].copy_from_slice(&x[i][i..m]);
        let (_, tau) = crate::hess::reflector(&mut v[i..m]);
        let w = v;
        for col in x.iter_mut().take(k) {
            let d: f64 = tau * (i..m).map(|r| w[r] * col[r]).sum::<f64>();
            (i..m).for_each(|r| col[r] -= d * w[r]);
        }
        // u := u P
        for r in 0..m {
            let d: f64 = tau * (i..m).map(|c| u[c][r] * w[c]).sum::<f64>();
            (i..m).for_each(|c| u[c][r] -= d * w[c]);
        }
    }
    u
}

/// The exchange of real blocks of sizes n1, n2, one of them 2 (Kagstrom and Poromaa): with
/// S11 R - L S22 = S12 and T11 R - L T22 = T12, the columns of X = [-R; I] and Y = [-L; I] span the deflating
/// subspaces of the second block: S X = Y S22, T X = Y T22. Orthogonal bases of them come first in Z and Q.
pub(crate) fn swap_real_blocks(p: &mut Pencil<f64>, j: usize, n1: usize, n2: usize) -> bool {
    let (n, m) = (p.n, n1 + n2);
    if n1 == 0 || n2 == 0 || n1 > 2 || n2 > 2 || j + m > n {
        return false;
    }
    let take = |a: &[f64]| {
        let mut s = [[0.0f64; 4]; 4]; // by rows
        for (r, row) in s.iter_mut().enumerate().take(m) {
            for (c, v) in row.iter_mut().enumerate().take(m) {
                *v = a[j + r + (j + c) * n];
            }
        }
        let b = s.iter().flatten().fold(0.0f64, |m, v| m.max(v.abs()));
        let e = if b > 0.0 { exponent(b) } else { 0 };
        s.iter_mut().flatten().for_each(|v| *v = ldexp(*v, -e));
        s
    };
    let (s, t) = (take(&p.h), take(&p.t));
    // an eigenvalue (0, 0): see swap_single
    for (size, i) in [(n1, 0), (n2, n1)] {
        if size == 1 && s[i][i].abs() <= ACCEPT && t[i][i].abs() <= ACCEPT {
            return false;
        }
    }
    let k = n1 * n2;
    let mut sys: Small = [[0.0; 9]; 8];
    // unknowns: R(a, b) at a + b n1, L(a, b) at k + a + b n1
    for (eq, w) in [&s, &t].into_iter().enumerate() {
        for a in 0..n1 {
            for b in 0..n2 {
                let row = &mut sys[eq * k + a + b * n1];
                for i in 0..n1 {
                    row[i + b * n1] += w[a][i];
                }
                for i in 0..n2 {
                    row[k + a + i * n1] -= w[n1 + i][n1 + b];
                }
                row[2 * k] = w[a][n1 + b];
            }
        }
    }
    let x = solve(&mut sys, 2 * k);
    let big = x.iter().fold(1.0f64, |m, v| m.max(v.abs()));
    if !big.is_finite() {
        return false;
    }
    let (mut xr, mut xl) = ([[0.0; 4]; 2], [[0.0; 4]; 2]);
    for b in 0..n2 {
        for a in 0..n1 {
            xr[b][a] = -x[a + b * n1] / big;
            xl[b][a] = -x[k + a + b * n1] / big;
        }
        xr[b][n1 + b] = 1.0 / big;
        xl[b][n1 + b] = 1.0 / big;
    }
    let (zz, qq) = (basis(xr, m, n2), basis(xl, m, n2));
    // what would stay below the diagonal
    for w in [&s, &t] {
        let (mut low, mut all) = (0.0f64, 0.0f64);
        for r in 0..m {
            for c in 0..m {
                let mut v = 0.0;
                for a in 0..m {
                    for b in 0..m {
                        v += qq[r][a] * w[a][b] * zz[c][b];
                    }
                }
                all = all.hypot(v);
                if r >= n2 && c < n2 {
                    low = low.hypot(v);
                }
            }
        }
        // (written so that a NaN refuses)
        if !(low <= ACCEPT * all) {
            return false;
        }
    }
    // rows j..j+m from the left, columns from the right
    for a in [&mut p.h, &mut p.t] {
        cols(a, n, j, m, &zz, j + m);
        for c in j..n {
            let col = &mut a[c * n + j..c * n + j + m];
            let mut y = [0.0; 4];
            for (r, y) in y.iter_mut().enumerate().take(m) {
                *y = col.iter().zip(&qq[r]).map(|(x, q)| x * q).sum();
            }
            col.copy_from_slice(&y[..m]);
        }
        for c in 0..n2 {
            for r in n2..m {
                a[j + r + (j + c) * n] = 0.0;
            }
        }
    }
    if !p.q.is_empty() {
        cols(&mut p.q, n, j, m, &qq, n);
    }
    if !p.z.is_empty() {
        cols(&mut p.z, n, j, m, &zz, n);
    }
    true
}

/// Columns j..j+m, rows 0..hi, times u.
fn cols(a: &mut [f64], n: usize, j: usize, m: usize, u: &[[f64; 4]; 4], hi: usize) {
    for r in 0..hi {
        let mut y = [0.0; 4];
        for (c, y) in y.iter_mut().enumerate().take(m) {
            *y = (0..m).map(|i| a[r + (j + i) * n] * u[c][i]).sum();
        }
        for (c, y) in y.iter().enumerate().take(m) {
            a[r + (j + c) * n] = *y;
        }
    }
}

/// Moves blocks with larger keys to the top by exchanges of neighbours, keeping the order among equal keys;
/// `key[i]` belongs to row i, and both rows of a 2 x 2 block have the same key. Stops at the first exchange that
/// fails and returns its position.
pub(crate) fn sort<F: Scalar>(p: &mut Pencil<F>, key: &mut [usize], cancel: Cancel) -> Result<Option<usize>, QzError> {
    let n = p.n;
    let mut next = 0;
    while next < n {
        let size = 1 + usize::from(p.pair(next));
        let mut at = next;
        next += size;
        let mut split = false;
        while at > 0 && key[at - 1] < key[at] {
            if cancel() {
                return Err(QzError::Cancelled);
            }
            let up = if at > 1 && p.pair(at - 2) { 2 } else { 1 };
            // a 2 x 2 block may split on the way: then its first half goes on alone
            let here = 1 + usize::from(p.pair(at));
            split |= here < size;
            if !swap(p, at - up, up, here, cancel)? {
                return Ok(Some(at - up));
            }
            let (k1, k2) = (key[at - up], key[at]);
            key[at - up..at - up + here].iter_mut().for_each(|k| *k = k2);
            key[at - up + here..at + here].iter_mut().for_each(|k| *k = k1);
            at -= up;
        }
        if split {
            // the second half was left behind (every exchange removes an inversion: this ends)
            next = 0;
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pencil(n: usize, s: &[f64], t: &[f64]) -> Pencil<f64> {
        let one: Vec<f64> = (0..n * n).map(|i| f64::from(u8::from(i % (n + 1) == 0))).collect();
        Pencil { n, h: s.to_vec(), t: t.to_vec(), q: one.clone(), z: one }
    }

    /// The position of the refused exchange is that of the upper block.
    #[test]
    fn the_refused_exchange_is_named() {
        // eigenvalues 2, 3 and (0, 0), which can't be passed
        let mut p = pencil(3, &[2.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 3.0], &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0]);
        let before = (p.h.clone(), p.t.clone());
        assert_eq!(sort(&mut p, &mut [0, 0, 1], &|| false), Ok(Some(1)));
        assert_eq!((p.h, p.t), before);
    }

    /// A pivot that vanishes is replaced: the solution stays finite.
    #[test]
    fn a_singular_system_has_an_answer() {
        let mut m: Small = [[0.0; 9]; 8];
        (m[0][0], m[0][1], m[1][0], m[1][1]) = (1.0, 2.0, 2.0, 4.0);
        (m[0][2], m[1][2]) = (1.0, 0.0);
        assert!(solve(&mut m, 2).iter().all(|x| x.is_finite()));
        assert!(solve(&mut [[0.0; 9]; 8], 4).iter().all(|x| x.is_finite()));
    }
}
