//! The SVD of a real bidiagonal matrix by divide and conquer (Gu and Eisenstat 1995; the tree, the deflation rules and
//! the signs are those of LAPACK's dbdsdc, dlasd0, dlasd1, dlasd2 and dlasd3, on V's columns instead of V^T's rows).

use crate::bdqr::bdsqr;
use crate::rot::{lartg, Cols};
use crate::scalar::{nrm2, Ctx, Scalar};
use crate::secular;
use crate::types::{size, zeros, SvdError};

const EPS: f64 = f64::EPSILON / 2.0;
/// The largest problem given to QR iteration.
const SMALL: usize = 25;
/// How far, in units of k u |M|, the matrix that the roots belong to may be from the k x k matrix M they were computed for.
const MISSED: f64 = 32.0;

/// B = U diag(d) V^T for the n x n bidiagonal B with diagonal d and off-diagonal e, below the diagonal if `lower`:
/// (U, V), n x n; d is overwritten with the singular values, descending. With `qr`, QR iteration at every size.
pub(crate) fn bdsdc(cx: &mut Ctx, d: &mut [f64], e: &mut [f64], lower: bool, qr: bool) -> Result<(Vec<f64>, Vec<f64>), SvdError> {
    let n = d.len();
    let (mut u, mut v) = (zeros::<f64>(size::<f64>(n, n)?)?, zeros::<f64>(size::<f64>(n, n)?)?);
    for i in 0..n {
        (u[i * n + i], v[i * n + i]) = (1.0, 1.0);
    }
    if n == 0 {
        return Ok((u, v));
    }
    if n == 1 {
        u[0] = 1f64.copysign(d[0]);
        d[0] = d[0].abs();
        return Ok((u, v));
    }
    // (kept for the fallback)
    let (mut d0, mut e0) = (zeros::<f64>(n)?, zeros::<f64>(n - 1)?);
    let turned = if lower { to_other_side(d, e)? } else { Vec::new() };
    d0.copy_from_slice(d);
    e0.copy_from_slice(e);
    if n <= SMALL || qr {
        leaf(cx, d, e, 0, &mut u, &mut v, n, n)?;
    } else {
        match conquer(cx, d, e, &mut u, &mut v) {
            Err(SvdError::NoConvergence) => {
                // QR iteration on the same matrix
                cx.fallback = true;
                d.copy_from_slice(&d0);
                e.copy_from_slice(&e0);
                for (i, (u, v)) in u.chunks_exact_mut(n).zip(v.chunks_exact_mut(n)).enumerate() {
                    u.fill(0.0);
                    v.fill(0.0);
                    (u[i], v[i]) = (1.0, 1.0);
                }
                leaf(cx, d, e, 0, &mut u, &mut v, n, n)?;
            }
            r => r?,
        }
    }
    // descending, by a selection sort (one swap per vector)
    let (mut uc, mut vc) = (Cols { a: &mut u, ld: n, rows: n }, Cols { a: &mut v, ld: n, rows: n });
    for i in 0..n - 1 {
        let mut k = i;
        for j in i + 1..n {
            if d[j] > d[k] {
                k = j;
            }
        }
        if k != i {
            d.swap(i, k);
            uc.swap(i, k);
            vc.swap(i, k);
        }
    }
    // undo the rotations that made B upper bidiagonal: on U's rows, the last first
    for col in u.chunks_exact_mut(n) {
        for (j, &(c, s)) in turned.iter().enumerate().rev() {
            let t = col[j + 1];
            col[j + 1] = c * t + s * col[j];
            col[j] = c * col[j] - s * t;
        }
    }
    Ok((u, v))
}

/// Divide and conquer on the upper bidiagonal matrix of d and e, scaled to norm 1; u and v hold the identity.
fn conquer(cx: &mut Ctx, d: &mut [f64], e: &mut [f64], u: &mut [f64], v: &mut [f64]) -> Result<(), SvdError> {
    let n = d.len();
    let norm = d.iter().chain(e.iter()).fold(0.0f64, |a, x| a.max(x.abs()));
    if norm == 0.0 {
        d.fill(0.0); // (not -0)
        return Ok(());
    }
    d.iter_mut().for_each(|x| *x /= norm);
    e.iter_mut().for_each(|x| *x /= norm);
    let tiny = 0.9 * EPS;
    for x in d.iter_mut() {
        if x.abs() < tiny {
            *x = tiny.copysign(*x);
        }
    }
    // split where an off-diagonal entry is negligible
    let mut start = 0;
    for i in 0..n {
        if i + 1 < n && e[i].abs() >= tiny {
            continue;
        }
        let k = i + 1 - start;
        let at = start * n + start;
        if k == 1 && i + 1 == n {
            // (as in dbdsdc: only a last block of one row has its sign in U; an earlier one goes to QR iteration, which gives it to V)
            u[at] = 1f64.copysign(d[start]);
            d[start] = d[start].abs();
        } else {
            solve(cx, &mut d[start..=i], &mut e[start..i], 0, &mut u[at..], &mut v[at..], n)?;
        }
        start = i + 1;
    }
    d.iter_mut().for_each(|x| *x *= norm);
    Ok(())
}

/// Rotate a square lower (upper) bidiagonal matrix to upper (lower): the rotations, (c, s) of the planes (i, i + 1).
fn to_other_side(d: &mut [f64], e: &mut [f64]) -> Result<Vec<(f64, f64)>, SvdError> {
    let n = d.len();
    let mut cs = zeros::<(f64, f64)>(n - 1)?;
    for i in 0..n - 1 {
        let (c, s, r) = lartg(d[i], e[i]);
        d[i] = r;
        e[i] = s * d[i + 1];
        d[i + 1] *= c;
        cs[i] = (c, s);
    }
    Ok(cs)
}

/// QR iteration on the n x (n + sqre) upper bidiagonal block, its singular values ascending; u and v hold the identity in
/// the block.
#[allow(clippy::too_many_arguments)]
fn leaf(cx: &Ctx, d: &mut [f64], e: &mut [f64], sqre: usize, u: &mut [f64], v: &mut [f64], ld: usize, n: usize) -> Result<(), SvdError> {
    let (mut u, mut v) = (Cols { a: u, ld, rows: n }, Cols { a: v, ld, rows: n + sqre });
    if sqre == 1 {
        // the last column away by rotations on the right, then the lower bidiagonal matrix that leaves back to upper
        let mut cs = zeros::<(f64, f64)>(n)?;
        for i in 0..n {
            let (c, s, r) = lartg(d[i], e[i]);
            d[i] = r;
            cs[i] = (c, s);
            if i + 1 < n {
                e[i] = s * d[i + 1];
                d[i + 1] *= c;
            } else {
                e[i] = 0.0;
            }
        }
        v.sweep(0, &cs, false);
        let cs = to_other_side(d, &mut e[..n - 1])?;
        u.sweep(0, &cs, false);
    }
    bdsqr(cx, d, &mut e[..n - 1], &mut u, &mut v)?;
    for i in 0..n {
        let mut k = i;
        for j in i + 1..n {
            if d[j] < d[k] {
                k = j;
            }
        }
        if k != i {
            d.swap(i, k);
            u.swap(i, k);
            v.swap(i, k);
        }
    }
    Ok(())
}

/// The n x (n + sqre) problem of d and e (n - 1 + sqre entries) into the leading block of u and v. Unsorted.
fn solve(cx: &mut Ctx, d: &mut [f64], e: &mut [f64], sqre: usize, u: &mut [f64], v: &mut [f64], ld: usize) -> Result<(), SvdError> {
    let n = d.len();
    if n <= SMALL {
        return leaf(cx, d, e, sqre, u, v, ld, n);
    }
    // (the number of levels fixes the tree: every leaf at the same depth)
    let mut levels = 1;
    while (SMALL + 1) << levels <= n {
        levels += 1;
    }
    node(cx, d, e, sqre, u, v, ld, levels).map(|_| ())
}

/// Returns the order that sorts d ascending.
#[allow(clippy::too_many_arguments)]
fn node(cx: &mut Ctx, d: &mut [f64], e: &mut [f64], sqre: usize, u: &mut [f64], v: &mut [f64], ld: usize, level: usize) -> Result<Vec<usize>, SvdError> {
    let n = d.len();
    if level == 0 || n < 3 {
        leaf(cx, d, e, sqre, u, v, ld, n)?;
        return Ok((0..n).collect());
    }
    cx.check()?;
    let nl = n / 2;
    let at = (nl + 1) * ld + nl + 1;
    let (alpha, beta) = (d[nl], e[nl]);
    let ql = node(cx, &mut d[..nl], &mut e[..nl], 1, u, v, ld, level - 1)?;
    let qr = node(cx, &mut d[nl + 1..], &mut e[nl + 1..], sqre, &mut u[at..], &mut v[at..], ld, level - 1)?;
    merge(cx, d, alpha, beta, nl, sqre, u, v, ld, &ql, &qr)
}

/// One candidate of the merge: a singular value of a half, its entry of z, its column of U and V, and where the column of
/// U is nonzero (1 the upper part, 2 the lower part, 3 both).
#[derive(Clone, Copy)]
struct Cand {
    d: f64,
    z: f64,
    col: usize,
    kind: u8,
}

/// Join the SVDs of the two halves (nl and nr = n - nl - 1 rows) through the row (alpha at column nl, beta at nl + 1).
#[allow(clippy::too_many_arguments)]
fn merge(cx: &mut Ctx, d: &mut [f64], alpha: f64, beta: f64, nl: usize, sqre: usize, u: &mut [f64], v: &mut [f64], ld: usize, ql: &[usize], qr: &[usize]) -> Result<Vec<usize>, SvdError> {
    let n = d.len();
    let (m, nr, lo) = (n + sqre, n - nl - 1, nl + 1);
    d[nl] = 0.0;
    let norm = d.iter().fold(alpha.abs().max(beta.abs()), |a, x| a.max(x.abs()));
    d.iter_mut().for_each(|x| *x /= norm);
    let (alpha, beta) = (alpha / norm, beta / norm);
    let z1 = alpha * v[nl * ld + nl];
    let zm = if sqre == 1 { beta * v[(m - 1) * ld + lo] } else { 0.0 };
    // the candidates, ascending
    let mut c: Vec<Cand> = Vec::with_capacity(n - 1);
    let left = |i: usize| Cand { d: d[i], z: alpha * v[i * ld + nl], col: i, kind: 1 };
    let right = |i: usize| Cand { d: d[lo + i], z: beta * v[(lo + i) * ld + lo], col: lo + i, kind: 2 };
    let (mut i, mut j) = (0, 0);
    while i < nl || j < nr {
        if j == nr || (i < nl && d[ql[i]] <= d[lo + qr[j]]) {
            c.push(left(ql[i]));
            i += 1;
        } else {
            c.push(right(qr[j]));
            j += 1;
        }
    }
    let tol = 8.0 * EPS * c.last().map_or(0.0, |x| x.d.abs()).max(alpha.abs()).max(beta.abs());
    // deflation: a negligible z, or two values that agree to tol (rotated so that one z is zero)
    let (mut keep, mut gone): (Vec<Cand>, Vec<Cand>) = (Vec::with_capacity(n), Vec::new());
    let mut prev: Option<Cand> = None;
    {
        let (mut uc, mut vc) = (Cols { a: u, ld, rows: n }, Cols { a: v, ld, rows: m });
        for x in c {
            if x.z.abs() <= tol {
                gone.push(x);
                continue;
            }
            let mut x = x;
            if let Some(mut p) = prev {
                if (x.d - p.d).abs() <= tol {
                    let t = x.z.hypot(p.z);
                    let (co, si) = (x.z / t, -p.z / t);
                    x.z = t;
                    p.z = 0.0;
                    uc.rot(p.col, x.col, co, si);
                    vc.rot(p.col, x.col, co, si);
                    if x.kind != p.kind {
                        x.kind = 3;
                    }
                    gone.push(p);
                } else {
                    keep.push(p);
                }
            }
            prev = Some(x);
        }
        keep.extend(prev);
    }
    gone.reverse();
    let k = keep.len() + 1;
    let mut ds = zeros::<f64>(k)?;
    let mut z = zeros::<f64>(k)?;
    for (i, x) in keep.iter().enumerate() {
        (ds[i + 1], z[i + 1]) = (x.d, x.z);
    }
    if k > 1 && ds[1].abs() <= tol / 2.0 {
        ds[1] = tol / 2.0;
    }
    // z[0], and the rotation of V's column nl and its last column that takes z's last entry into it
    let (mut co, mut si) = (1.0, 0.0);
    z[0] = if sqre == 1 { z1.hypot(zm) } else { z1 };
    if z[0].abs() <= tol {
        z[0] = tol;
    } else if sqre == 1 {
        (co, si) = (z1 / z[0], zm / z[0]);
    }
    // the kept columns, grouped as first, 1, 3, 2, first: the upper parts use the first groups, the lower ones the last
    let order: Vec<usize> = [1u8, 3, 2].iter().flat_map(|t| keep.iter().enumerate().filter(move |x| x.1.kind == *t).map(|x| x.0)).collect();
    let n2 = keep.iter().filter(|x| x.kind == 2).count();
    let n1 = keep.iter().filter(|x| x.kind == 1).count();
    let (up, down) = (k - 1 - n2, k - 1 - n1);
    let nrs = nr + sqre;
    let mut u_top = zeros::<f64>(nl * up)?;
    let mut u_bot = zeros::<f64>(nr * down)?;
    let mut v_top = zeros::<f64>(lo * (up + 1))?;
    let mut v_bot = zeros::<f64>(nrs * (down + 1))?;
    for (i, &q) in order.iter().enumerate() {
        let col = keep[q].col * ld;
        if i < up {
            u_top[i * nl..(i + 1) * nl].copy_from_slice(&u[col..col + nl]);
            v_top[(i + 1) * lo..(i + 2) * lo].copy_from_slice(&v[col..col + lo]);
        }
        if i >= n1 {
            let i = i - n1;
            u_bot[i * nr..(i + 1) * nr].copy_from_slice(&u[col + lo..col + n]);
            v_bot[i * nrs..(i + 1) * nrs].copy_from_slice(&v[col + lo..col + m]);
        }
    }
    for i in 0..lo {
        v_top[i] = co * v[nl * ld + i];
    }
    if sqre == 1 {
        let (l, last) = v.split_at_mut((m - 1) * ld);
        for i in 0..lo {
            last[i] = -si * l[nl * ld + i];
        }
        for i in 0..nrs {
            v_bot[down * nrs + i] = si * last[lo + i];
            last[lo + i] *= co;
        }
    }
    // the deflated ones go last
    if !gone.is_empty() {
        let mut t = zeros::<f64>((n + m) * gone.len())?;
        for (x, t) in gone.iter().zip(t.chunks_exact_mut(n + m)) {
            t[..n].copy_from_slice(&u[x.col * ld..x.col * ld + n]);
            t[n..].copy_from_slice(&v[x.col * ld..x.col * ld + m]);
        }
        for (i, (x, t)) in gone.iter().zip(t.chunks_exact(n + m)).enumerate() {
            let at = (k + i) * ld;
            d[k + i] = x.d;
            u[at..at + n].copy_from_slice(&t[..n]);
            v[at..at + m].copy_from_slice(&t[n..]);
        }
    }
    // the new singular values, and the vectors of the middle matrix in the order of the groups
    if k == 1 {
        d[0] = z[0].abs();
        u[..n].fill(0.0);
        u[nl] = if z[0] > 0.0 { 1.0 } else { -1.0 };
        v[..lo].copy_from_slice(&v_top);
        v[lo..m].copy_from_slice(&v_bot);
    } else {
        let mut qu = zeros::<f64>(size::<f64>(k, k)?)?;
        let mut qv = zeros::<f64>((k + 1) * k)?;
        middle(cx, &ds, &z, &order, &mut d[..k], &mut qu, &mut qv)?;
        // U: the row of the middle is qu's row 0
        f64::gemm(cx, false, nl, k, up, &u_top, nl, &qu[1..], k, u, ld)?;
        for i in 0..k {
            u[i * ld + nl] = qu[i * k];
        }
        drop(u_top);
        if down > 0 {
            f64::gemm(cx, false, nr, k, down, &u_bot, nr, &qu[1 + n1..], k, &mut u[lo..], ld)?;
        } else {
            for i in 0..k {
                u[i * ld + lo..i * ld + n].fill(0.0);
            }
        }
        f64::gemm(cx, false, lo, k, up + 1, &v_top, lo, &qv, k + 1, v, ld)?;
        f64::gemm(cx, false, nrs, k, down + 1, &v_bot, nrs, &qv[1 + n1..], k + 1, &mut v[lo..], ld)?;
    }
    d.iter_mut().for_each(|x| *x *= norm);
    // d[..k] ascends, d[k..] descends, but for deflated values taken out of order
    let mut idx = Vec::with_capacity(n);
    let (mut i, mut j) = (0, n);
    while i < k || j > k {
        if j == k || (i < k && d[i] <= d[j - 1]) {
            idx.push(i);
            i += 1;
        } else {
            j -= 1;
            idx.push(j);
        }
    }
    // (one value out of order here made a later merge fail, and QR iteration answered)
    idx.sort_by(|a, b| d[*a].total_cmp(&d[*b]));
    Ok(idx)
}

/// The SVD of the middle matrix (first row z, diagonal ds below it): its singular values, ascending; the left vectors in
/// `qu` (k x k: row 0, then the rows of `order`) and the right ones in `qv` (k + 1 x k: the same, and row 0 again).
fn middle(cx: &Ctx, ds: &[f64], z: &[f64], order: &[usize], d: &mut [f64], qu: &mut [f64], qv: &mut [f64]) -> Result<(), SvdError> {
    #[cfg(test)]
    if FAIL.with(|f| f.get()) {
        return Err(SvdError::NoConvergence);
    }
    let k = ds.len();
    let rho = nrm2(z);
    let mut w = zeros::<f64>(k)?;
    for (w, z) in w.iter_mut().zip(z) {
        *w = (z / rho) * (z / rho);
    }
    // qu's columns first hold ds_j^2 - s_i^2
    for i in 0..k {
        if i % 64 == 0 {
            cx.check()?;
        }
        d[i] = secular::root(ds, &w, rho * rho, i, &mut qu[i * k..(i + 1) * k])?;
    }
    // the z whose exact singular values these are (Gu and Eisenstat's formula, from Loewner's)
    let mut zh = zeros::<f64>(k)?;
    zh.copy_from_slice(&qu[(k - 1) * k..]);
    for j in 0..k - 1 {
        if j % 64 == 0 {
            cx.check()?;
        }
        let c = &qu[j * k..(j + 1) * k];
        let (a, b) = (ds[j], ds[j + 1]);
        for i in 0..=j {
            zh[i] *= c[i] / ((ds[i] - b) * (ds[i] + b));
        }
        for i in j + 1..k {
            zh[i] *= c[i] / ((ds[i] - a) * (ds[i] + a));
        }
    }
    let mut miss = 0.0;
    for (h, z) in zh.iter_mut().zip(z) {
        *h = h.abs().sqrt().copysign(*z);
        miss += (*h - z) * (*h - z);
    }
    // what follows is the SVD of the matrix with zh for z, so the distance between them is the error made here: if any
    // root was wrong, it shows
    let miss = miss.sqrt() / (rho.max(ds[k - 1]) * EPS * k as f64);
    #[cfg(test)]
    MISS.with(|x| x.set(x.get().max(miss)));
    if !(miss <= MISSED) {
        return Err(SvdError::NoConvergence);
    }
    let (mut x, mut y) = (zeros::<f64>(k)?, zeros::<f64>(k)?);
    for i in 0..k {
        if i % 64 == 0 {
            cx.check()?;
        }
        let c = &mut qu[i * k..(i + 1) * k];
        for j in 0..k {
            x[j] = zh[j] / c[j];
            y[j] = ds[j] * x[j];
        }
        y[0] = -1.0;
        let (nx, ny) = (nrm2(&x), nrm2(&y));
        let r = &mut qv[i * (k + 1)..(i + 1) * (k + 1)];
        (c[0], r[0], r[k]) = (y[0] / ny, x[0] / nx, x[0] / nx);
        for (j, &q) in order.iter().enumerate() {
            c[j + 1] = y[q + 1] / ny;
            r[j + 1] = x[q + 1] / nx;
        }
    }
    Ok(())
}

#[cfg(test)]
thread_local! {
    /// the largest distance seen, in MISSED's unit
    static MISS: std::cell::Cell<f64> = const { std::cell::Cell::new(0.0) };
    /// makes every merge fail
    static FAIL: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scalar::dotc;
    use crate::{bidiagonal_svd, Method, Side};
    /// A merge that fails sends the same matrix to QR iteration, and says so.
    #[test]
    fn falls_back_to_qr() {
        for n in [26, 60, 131] {
            let d: Vec<f64> = (0..n).map(|i| ((i * 37 + 11) % 23) as f64 - 10.5).collect();
            let e: Vec<f64> = (1..n).map(|i| ((i * 29 + 5) % 19) as f64 - 8.5).collect();
            for side in [Side::Upper, Side::Lower] {
                let qr = bidiagonal_svd(&d, &e, side, true, Method::QrIteration, &|| false).unwrap();
                FAIL.with(|f| f.set(true));
                let r = bidiagonal_svd(&d, &e, side, true, Method::DivideAndConquer, &|| false).unwrap();
                FAIL.with(|f| f.set(false));
                assert!(r.fallback && !qr.fallback);
                assert_eq!((r.s, r.u, r.v), (qr.s, qr.u, qr.v));
            }
        }
    }
    /// Near the identity a deflated value could land out of order, a later merge then failed and QR iteration answered. The four seeds
    /// are those of 1 to 4,000 where it happened.
    #[test]
    fn near_the_identity() {
        let n = 200;
        for seed in [542u64, 1794, 1968, 2784] {
            // (the congruential generator of Knuth's MMIX)
            let mut z = seed;
            let mut next = || {
                z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (z >> 33) as f64 / (1u64 << 31) as f64
            };
            let mut a: Vec<f64> = (0..n * n).map(|_| 1e-15 * (next() + next() + next() + next() - 2.0) * 1.7).collect();
            for i in 0..n {
                a[i * n + i] += 1.0;
            }
            let r = crate::svd(&crate::Mat::new(n, n, a.clone()).unwrap(), crate::Vectors::Thin, Method::DivideAndConquer, &|| false).unwrap();
            assert!(!r.fallback, "{seed}");
            assert!(r.s.windows(2).all(|w| w[0] >= w[1]));
            // (such a list could also give wrong vectors without the flag)
            let (u, v) = (r.u.unwrap(), r.v.unwrap());
            let limit = 60.0 * (n as f64 + 4.0) * EPS;
            for i in 0..n {
                for j in 0..n {
                    let one = if i == j { 1.0 } else { 0.0 };
                    let (uu, vv) = (dotc(&u.data()[i * n..][..n], &u.data()[j * n..][..n]), dotc(&v.data()[i * n..][..n], &v.data()[j * n..][..n]));
                    assert!((uu - one).abs() <= limit && (vv - one).abs() <= limit, "{seed}: {i} {j} {uu} {vv}");
                    let usv: f64 = (0..n).map(|k| u.data()[k * n + i] * r.s[k] * v.data()[k * n + j]).sum();
                    assert!((usv - a[j * n + i]).abs() <= limit, "{seed}: {i} {j}");
                }
            }
        }
    }
    /// Two-scale matrices, the review's among them: no fallback, and how near the certificate's limit they come.
    #[test]
    fn the_certificate_holds() {
        // (the congruential generator of Knuth's MMIX)
        let mut z = 1u64;
        let mut next = || {
            z = z.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            z >> 33
        };
        for t in 0..3000u64 {
            let n = 26 + (next() % 80) as usize;
            let x = 10f64.powi(-((next() % 15) as i32));
            let mut one = |i: usize, o: usize| match t % 3 {
                0 if i % 2 == o => x,
                0 => 1.0,
                1 if next() % 3 == 0 => x,
                1 => 1.0,
                _ => (next() as f64 / 1e9 - 1.0) * if next() % 4 == 0 { x } else { 1.0 },
            };
            let d: Vec<f64> = (0..n).map(|i| one(i, 0)).collect();
            let e: Vec<f64> = (1..n).map(|i| one(i, 0)).collect();
            let r = bidiagonal_svd(&d, &e, Side::Upper, true, Method::DivideAndConquer, &|| false).unwrap();
            assert!(!r.fallback, "{t}");
        }
        let (most, steps) = (MISS.with(|x| x.get()), secular::STEPS.with(|x| x.get()));
        println!("{most} {steps}");
        assert!(most < MISSED / 4.0, "{most}");
        assert!(steps <= 60, "{steps}");
    }
}
