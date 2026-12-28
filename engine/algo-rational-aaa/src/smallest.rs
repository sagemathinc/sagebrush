//! A right singular vector for the smallest singular value: Householder QR of the tall matrix, then one-sided Jacobi
//! rotations on the triangle.

use crate::scalar::{axpy, exponent, nrm2, Scalar, U};
use crate::types::{cancelled, filled, AaaError, Cancel, Polls};

const SWEEPS: usize = 60;

/// R of the QR factorization of A's columns in the given order (Householder reflections as in LAPACK's dgeqr2 and dlarfg), n x n, columns consecutive. `a` holds the columns, m rows
/// each, m >= n, and is overwritten.
fn triangle<T: Scalar>(a: &mut [T], m: usize, n: usize, order: &[usize], cancel: Cancel) -> Result<Vec<T>, AaaError> {
    let mut r = filled(n * n, T::default())?;
    let mut v = filled(m, T::default())?;
    let mut polls = Polls::new(cancel);
    for j in 0..n {
        cancelled(cancel)?;
        let col = &a[order[j] * m..(order[j] + 1) * m];
        let len = nrm2(&col[j..]);
        for (r, x) in r[j * n..j * n + j].iter_mut().zip(col.iter()) {
            *r = *x;
        }
        if len == 0.0 {
            continue;
        }
        // The reflection I - 2 v v^H / (v^H v) takes x to -phase(x_0) |x| e_0 when v = x + phase(x_0) |x| e_0. With x
        // brought to length about 1 first, v^H v = 2 |x| (|x| + |x_0|) doesn't leave the range.
        let e = exponent(len);
        let v = &mut v[..m - j];
        for (v, x) in v.iter_mut().zip(&col[j..]) {
            *v = x.ldexp(-e);
        }
        let len1 = nrm2(v);
        let x0 = v[0].abs();
        let phase = if x0 == 0.0 { T::from_f64(1.0) } else { v[0].scale(1.0 / x0) };
        // (x0 below 1e-308 would make 1 / x0 infinite)
        let phase = if phase.finite() { phase } else { T::from_f64(1.0) };
        v[0] = v[0] + phase.scale(len1);
        r[j * n + j] = -phase.scale(len);
        let t = 2.0 / T::dotc(v, v).re();
        for &k in &order[j + 1..] {
            polls.did(2 * m)?;
            let c = &mut a[k * m..(k + 1) * m];
            let h = T::dotc(v, &c[j..]);
            axpy(-h.scale(t), v, &mut c[j..]);
        }
    }
    Ok(r)
}

/// x := c x - s conj(ph) y, y := s ph x + c y, for the columns x and y.
fn turn<T: Scalar>(x: &mut [T], y: &mut [T], c: f64, s: f64, ph: T) {
    let (p, q) = (ph.scale(s), ph.conj().scale(s));
    for (x, y) in x.iter_mut().zip(y) {
        let (a, b) = (*x, *y);
        *x = a.scale(c) - q * b;
        *y = p * a + b.scale(c);
    }
}

/// A right singular vector for the smallest singular value and, if that value is at rounding level, a second choice.
pub(crate) struct Smallest<T> {
    /// ||w|| = 1 and ||A w|| = the smallest singular value, up to rounding.
    pub w: Vec<T>,
    /// If the smallest singular value s_n is at most 2 n U s_1: a unit vector y with ||A y|| <= 3 sqrt(n) max(2 U s_1,
    /// s_n), so as good as w for all that rounding can tell, but not sparse. SPEC.md, "A singular Loewner matrix".
    pub mixed: Option<Vec<T>>,
}

/// For the m x n matrix A whose columns, `rows` entries each, are in `a` (overwritten); if m < n it is taken as filled
/// up with zero rows. The largest entry of each vector (the first of them) is real and positive.
pub(crate) fn smallest<T: Scalar>(a: &mut [T], rows: usize, n: usize, cancel: Cancel) -> Result<Smallest<T>, AaaError> {
    let mut found = None;
    let r = if rows >= n {
        // the longest columns first: R's rows are then graded, which makes the sweeps below few
        let mut order: Vec<usize> = (0..n).collect();
        let mut len = Vec::with_capacity(n);
        let mut polls = Polls::new(cancel);
        for column in a.chunks_exact(rows) {
            polls.did(4 * rows)?;
            len.push(nrm2(column));
        }
        order.sort_by(|&i, &j| len[j].total_cmp(&len[i]));
        let r = triangle(a, rows, n, &order, cancel)?;
        let back = |x: &[T]| {
            let mut w = x.to_vec();
            for (x, &j) in x.iter().zip(&order) {
                w[j] = *x;
            }
            w
        };
        found = from_left(&r, n, cancel)?.map(|(x, y)| (back(&sharpen(&r, x, n)), y.map(|y| back(&y))));
        // (R with its columns back in their places)
        let mut r0 = filled(n * n, T::default())?;
        for (c, &j) in r.chunks_exact(n).zip(&order) {
            r0[j * n..(j + 1) * n].copy_from_slice(c);
        }
        r0
    } else {
        let mut r = filled(n * n, T::default())?;
        for j in 0..n {
            r[j * n..j * n + rows].copy_from_slice(&a[j * rows..(j + 1) * rows]);
        }
        r
    };
    let (mut w, mut mixed) = match found {
        Some(f) => f,
        None => from_right(r, n, cancel)?,
    };
    if w.iter().any(|w| !w.finite()) {
        return Err(AaaError::NoConvergence);
    }
    normalise(&mut w);
    if let Some(y) = &mut mixed {
        normalise(y);
    }
    Ok(Smallest { w, mixed: mixed.filter(|y| y.iter().all(|y| y.finite())) })
}

type Two<T> = (Vec<T>, Option<Vec<T>>);

/// Rotations from the left: R^H J = W S, so R W = J S, and the shortest column of R^H J is a multiple of w.
/// None if that column is zero (R singular to the last digit) or if the sweeps don't settle.
fn from_left<T: Scalar>(r: &[T], n: usize, cancel: Cancel) -> Result<Option<Two<T>>, AaaError> {
    let mut x = filled(n * n, T::default())?;
    for j in 0..n {
        for i in 0..=j {
            x[i * n + j] = r[j * n + i].conj();
        }
    }
    let Some(len) = sweeps(&mut x, None, n, cancel)? else {
        return Ok(None);
    };
    let k = shortest(&len);
    if len[k] == 0.0 {
        return Ok(None);
    }
    for (x, l) in x.chunks_exact_mut(n).zip(&len) {
        let e = exponent(*l);
        let s = 1.0 / crate::scalar::ldexp(*l, -e);
        x.iter_mut().for_each(|x| *x = x.ldexp(-e).scale(s));
    }
    Ok(Some((x[k * n..(k + 1) * n].to_vec(), mix(&x, &len, n))))
}

/// Rotations from the right: R V = U S, w the column of V that belongs to the shortest column of U S.
fn from_right<T: Scalar>(mut r: Vec<T>, n: usize, cancel: Cancel) -> Result<Two<T>, AaaError> {
    let mut v = filled(n * n, T::default())?;
    for j in 0..n {
        v[j * n + j] = T::from_f64(1.0);
    }
    let Some(len) = sweeps(&mut r, Some(&mut v), n, cancel)? else {
        return Err(AaaError::NoConvergence);
    };
    let k = shortest(&len);
    Ok((v[k * n..(k + 1) * n].to_vec(), mix(&v, &len, n)))
}

/// If the least length s_n is at rounding level: the sum of all columns v_j with factors c_j min(1, t / s_j), c_j
/// without a pattern in [1/2, 3/2), t = max(2 U s_1, s_n).
fn mix<T: Scalar>(v: &[T], len: &[f64], n: usize) -> Option<Vec<T>> {
    let (big, least) = len.iter().fold((0.0f64, f64::INFINITY), |(b, l), x| (b.max(*x), l.min(*x)));
    if n < 2 || least > 2.0 * n as f64 * U * big {
        return None;
    }
    let t = least.max(2.0 * U * big);
    let mut w = vec![T::default(); n];
    for (j, v) in v.chunks_exact(n).enumerate() {
        // (the multiples of the golden ratio modulo 1 are spread evenly)
        let c = 0.5 + ((j + 1) as f64 * 0.618_033_988_749_895).fract();
        axpy(T::from_f64(if len[j] <= t { c } else { c * (t / len[j]) }), v, &mut w);
    }
    (nrm2(&w) > 0.0).then_some(w)
}

/// The first of the smallest entries.
fn shortest(len: &[f64]) -> usize {
    (1..len.len()).fold(0, |k, j| if len[j] < len[k] { j } else { k })
}

/// One step of inverse iteration, w := (R^H R)^-1 w by two triangular systems. The sweeps give each entry of w with an
/// error relative to |w|; the small entries, those of A's long columns, get theirs relative to themselves here (SPEC.md,
/// "The weights"). Left as it was if the solution leaves the range.
fn sharpen<T: Scalar>(r: &[T], mut w: Vec<T>, n: usize) -> Vec<T> {
    let mut y = w.clone();
    let unit = |y: &mut [T]| {
        let e = exponent(nrm2(y).max(f64::MIN_POSITIVE));
        y.iter_mut().for_each(|y| *y = y.ldexp(-e));
    };
    unit(&mut y);
    for i in 0..n {
        let s = T::dotc(&r[i * n..i * n + i], &y[..i]);
        y[i] = (y[i] - s).div(r[i * n + i].conj());
    }
    unit(&mut y);
    for i in (0..n).rev() {
        y[i] = y[i].div(r[i * n + i]);
        let (head, tail) = y.split_at_mut(i);
        axpy(-tail[0], &r[i * n..i * n + i], head);
    }
    if y.iter().all(|y| y.finite()) && nrm2(&y) > 0.0 {
        unit(&mut y);
        w = y;
    }
    w
}

/// Turns pairs of columns of x (n x n), and those of v with them, until all are orthogonal to rounding; the lengths of
/// the columns. None if they don't settle.
fn sweeps<T: Scalar>(x: &mut [T], mut v: Option<&mut [T]>, n: usize, cancel: Cancel) -> Result<Option<Vec<f64>>, AaaError> {
    let mut len: Vec<f64> = x.chunks_exact(n).map(nrm2).collect();
    let tol = U * (n as f64).sqrt().max(4.0);
    // A column of a rank deficient matrix loses 16 digits in each sweep, down to numbers without digits, whose angles
    // never settle. 1e-60 times the shortest column to begin with is nothing for any purpose here: 0 from there on.
    // So is 1e-280 times the longest, whatever the shortest was: below that the quotient of two lengths over the cosine
    // leaves the range, and near 1e-308 the entries have no digits left to become orthogonal (SPEC.md, "The weights").
    let (short, long) = len.iter().filter(|l| **l > 0.0).fold((f64::INFINITY, 0.0f64), |(s, b), l| (s.min(*l), b.max(*l)));
    let least = (1e-60 * short).max(1e-280 * long).max(1e-290);
    let mut polls = Polls::new(cancel);
    for _ in 0..SWEEPS {
        let mut worst = 0.0f64;
        for p in 0..n {
            cancelled(cancel)?;
            // the longest remaining column first
            let mut b = p;
            for q in p + 1..n {
                if len[q] > len[b] {
                    b = q;
                }
            }
            if b != p {
                len.swap(p, b);
                swap(x, n, p, b);
                if let Some(v) = v.as_deref_mut() {
                    swap(v, n, p, b);
                }
            }
            for q in p + 1..n {
                if len[p] == 0.0 || len[q] == 0.0 {
                    continue;
                }
                polls.did(4 * n)?;
                let (l, r) = x.split_at_mut(q * n);
                let (xp, xq) = (&mut l[p * n..(p + 1) * n], &mut r[..n]);
                // h = cosine of the angle between the two columns, times a phase
                let h = cosine(xp, xq, len[p], len[q]);
                let c = h.abs();
                if c <= tol {
                    continue;
                }
                worst = worst.max(c);
                // tan(2 theta) = 2 |h| lp lq / (lq^2 - lp^2), the smaller angle; t = tan(theta)
                let zeta = (len[q] / len[p] - len[p] / len[q]) / (2.0 * c);
                let t = 1f64.copysign(zeta) / (zeta.abs() + 1f64.hypot(zeta));
                let co = 1.0 / 1f64.hypot(t);
                let ph = h.scale(1.0 / c);
                turn(xp, xq, co, co * t, ph);
                len[p] = nrm2(xp);
                len[q] = nrm2(xq);
                for (l, x) in [(p, xp), (q, xq)] {
                    if len[l] < least {
                        len[l] = 0.0;
                        x.fill(T::default());
                    }
                }
                if let Some(v) = v.as_deref_mut() {
                    let (l, r) = v.split_at_mut(q * n);
                    turn(&mut l[p * n..(p + 1) * n], &mut r[..n], co, co * t, ph);
                }
            }
        }
        // (angles this small are settled by the turns just made)
        if worst <= (n as f64) * 4.0 * U {
            return Ok(Some(len));
        }
    }
    Ok(None)
}

/// x^H y / (lx ly), without leaving the range.
fn cosine<T: Scalar>(x: &[T], y: &[T], lx: f64, ly: f64) -> T {
    let p = lx * ly;
    if p > 1e-250 && p < 1e250 {
        return T::dotc(x, y).scale(1.0 / p);
    }
    let (ex, ey) = (exponent(lx), exponent(ly));
    let mut s = T::default();
    for (x, y) in x.iter().zip(y) {
        s = s + x.ldexp(-ex).conj() * y.ldexp(-ey);
    }
    s.scale(1.0 / (crate::scalar::ldexp(lx, -ex) * crate::scalar::ldexp(ly, -ey)))
}

fn swap<T: Scalar>(x: &mut [T], n: usize, p: usize, q: usize) {
    let (l, r) = x.split_at_mut(q * n);
    l[p * n..(p + 1) * n].swap_with_slice(&mut r[..n]);
}

/// Length 1, the largest entry (the first of them) real and positive.
pub(crate) fn normalise<T: Scalar>(w: &mut [T]) {
    let (mut k, mut big) = (0, 0.0);
    for (i, x) in w.iter().enumerate() {
        if x.abs() > big {
            (k, big) = (i, x.abs());
        }
    }
    if big == 0.0 {
        return;
    }
    let ph = w[k].conj().scale(1.0 / big);
    for x in w.iter_mut() {
        *x = *x * ph;
    }
    w[k] = T::from_f64(w[k].abs());
    let s = 1.0 / nrm2(w);
    for x in w.iter_mut() {
        *x = x.scale(s);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::never;

    /// After the sweeps the columns are orthogonal to rounding, their lengths are the ones returned, and the product of
    /// the rotations takes the matrix to them.
    #[test]
    fn columns_are_orthogonal_after_the_sweeps() {
        let mut s = 1u64;
        let mut unit = move || {
            s = s.wrapping_mul(0xd1342543de82ef95).wrapping_add(0x9e3779b97f4a7c15);
            (s >> 11) as f64 / (1u64 << 53) as f64 - 0.5
        };
        for it in 0..300 {
            let n = 2 + it % 7;
            let a: Vec<f64> = (0..n * n).map(|_| unit()).collect();
            let (mut x, mut v) = (a.clone(), vec![0.0; n * n]);
            (0..n).for_each(|j| v[j * n + j] = 1.0);
            let len = sweeps(&mut x, Some(&mut v), n, &never).unwrap().unwrap();
            for p in 0..n {
                assert!((nrm2(&x[p * n..(p + 1) * n]) - len[p]).abs() < 1e-15);
                for q in 0..p {
                    let c = f64::dotc(&x[p * n..(p + 1) * n], &x[q * n..(q + 1) * n]) / (len[p] * len[q]);
                    // (4 n U is what the last sweep may have seen; its turns leave no more than rounding)
                    assert!(c.abs() < 3e-15, "{it}: {c:e}");
                }
                for i in 0..n {
                    let av: f64 = (0..n).map(|k| a[k * n + i] * v[p * n + k]).sum();
                    assert!((av - x[p * n + i]).abs() < 1e-14, "{it}");
                }
            }
        }
    }
}
