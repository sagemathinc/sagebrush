//! SciPy's `pade`: q(0) = 1 and a linear system, no rank decisions (SPEC.md 1.2).
use crate::pade::eval;
use crate::scalar::Scalar;
use crate::{look, room, Cancel, Error};

/// `rcond` below this is flagged.
pub const ILL_CONDITIONED: f64 = f64::EPSILON;

/// p/q, coefficients ascending, q[0] = 1, nothing trimmed.
#[derive(Clone, Debug, PartialEq)]
pub struct PlainPade<T> {
    pub p: Vec<T>,
    pub q: Vec<T>,
    /// Reciprocal condition number (1-norm) of the whole system.
    pub rcond: f64,
    pub ill_conditioned: bool,
}
impl<T: Scalar> PlainPade<T> {
    /// p(z)/q(z).
    pub fn eval(&self, z: T) -> T {
        eval(&self.p, &self.q, z)
    }
}

/// Partial pivoting on a row-major m x m matrix; returns the row order.
fn lu<T: Scalar>(a: &mut [T], m: usize, cancel: Cancel) -> Result<Vec<usize>, Error> {
    let mut perm: Vec<usize> = (0..m).collect();
    for k in 0..m {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let mut p = k;
        for i in k + 1..m {
            if a[i * m + k].abs1() > a[p * m + k].abs1() {
                p = i;
            }
        }
        if a[p * m + k] == T::default() {
            return Err(Error::Singular(k));
        }
        if p != k {
            perm.swap(p, k);
            let (l, r) = a.split_at_mut(p * m);
            l[k * m..(k + 1) * m].swap_with_slice(&mut r[..m]);
        }
        let (l, r) = a.split_at_mut((k + 1) * m);
        let top = &l[k * m..];
        for (i, row) in r.chunks_exact_mut(m).enumerate() {
            look(i, m, cancel)?;
            let f = T::div(row[k], top[k]);
            row[k] = f;
            if f != T::default() {
                for (x, y) in row[k + 1..].iter_mut().zip(&top[k + 1..]) {
                    *x = *x - f * *y;
                }
            }
        }
    }
    Ok(perm)
}

/// Solves with the factors for s right-hand sides, x row-major m x s, already in the pivots' order.
fn solve<T: Scalar>(a: &[T], m: usize, x: &mut [T], s: usize, cancel: Cancel) -> Result<(), Error> {
    for k in (0..m).chain((0..m).rev().map(|k| k + m)) {
        if cancel() {
            return Err(Error::Cancelled);
        }
        let (back, k) = (k >= m, k % m);
        let (l, r) = x.split_at_mut(k * s);
        let (row, below) = r.split_at_mut(s);
        for j in if back { k + 1..m } else { 0..k } {
            look(j, s, cancel)?;
            let f = a[k * m + j];
            if f != T::default() {
                let other = if back { &below[(j - k - 1) * s..(j - k) * s] } else { &l[j * s..(j + 1) * s] };
                for (y, z) in row.iter_mut().zip(other) {
                    *y = *y - f * *z;
                }
            }
        }
        if back {
            for y in row.iter_mut() {
                *y = T::div(*y, a[k * m + k]);
            }
        }
    }
    Ok(())
}

pub(crate) fn plain<T: Scalar>(c: &[T], m: usize, n: Option<usize>, cancel: Cancel) -> Result<PlainPade<T>, Error> {
    let few = |needed| Error::TooFewCoefficients { needed, given: c.len() };
    let n = match n {
        Some(n) => n,
        None => c.len().checked_sub(m.saturating_add(1)).ok_or(few(m.saturating_add(1)))?,
    };
    let needed = m.checked_add(n).and_then(|x| x.checked_add(1)).ok_or(Error::TooLarge)?;
    if c.len() < needed {
        return Err(few(needed));
    }
    let c = &c[..needed];
    if let Some(i) = c.iter().position(|x| !x.finite()) {
        return Err(Error::NonFinite(i));
    }
    // row r, column j of B: -c_(r-1-j)
    let entry = |r: usize, j: usize| if r > j { -c[r - 1 - j] } else { T::default() };
    let mut a = Vec::with_capacity(room::<T>(&[m, m])?);
    for i in 0..m {
        a.extend((0..m).map(|j| entry(n + 1 + i, j)));
    }
    let mut size = 1.0f64;
    for j in 0..m {
        size = size.max(c[..needed - 1 - j].iter().map(|x| x.abs()).sum());
    }
    let mut q = vec![T::from_re(1.0)];
    let mut inv_size = 1.0f64;
    if m > 0 {
        let perm = lu(&mut a, m, cancel)?;
        let mut y: Vec<T> = perm.iter().map(|&i| c[n + 1 + i]).collect();
        solve(&a, m, &mut y, 1, cancel)?;
        q.append(&mut y);
        let mut inv = vec![T::default(); m * m];
        for (r, &i) in perm.iter().enumerate() {
            inv[r * m + i] = T::from_re(1.0);
        }
        solve(&a, m, &mut inv, m, cancel)?;
        // the inverse of [I B1; 0 B2] is [I, -B1 B2^-1; 0, B2^-1]
        let mut sums = vec![0.0f64; m];
        for row in inv.chunks_exact(m) {
            for (s, x) in sums.iter_mut().zip(row) {
                *s += x.abs();
            }
        }
        let mut row = vec![T::default(); m];
        for r in 0..=n {
            if cancel() {
                return Err(Error::Cancelled);
            }
            row.fill(T::default());
            for j in 0..m.min(r) {
                look(j, m, cancel)?;
                let f = entry(r, j);
                for (x, y) in row.iter_mut().zip(&inv[j * m..(j + 1) * m]) {
                    *x = *x + f * *y;
                }
            }
            for (s, x) in sums.iter_mut().zip(&row) {
                *s += x.abs();
            }
        }
        inv_size = sums.iter().fold(1.0, |s, x| if *x <= s { s } else { *x });
    }
    let mut p = Vec::with_capacity(n + 1);
    for r in 0..=n {
        if r % 1024 == 1023 && cancel() {
            return Err(Error::Cancelled);
        }
        p.push((0..m.min(r)).fold(c[r], |s, j| s - entry(r, j) * q[j + 1]));
    }
    if p.iter().chain(&q).any(|x| !x.finite()) {
        return Err(Error::Range);
    }
    let rcond = 1.0 / size / inv_size;
    // (a NaN or overflowing inverse: as badly conditioned as can be)
    let rcond = if rcond.is_finite() { rcond } else { 0.0 };
    Ok(PlainPade { p, q, rcond, ill_conditioned: rcond < ILL_CONDITIONED })
}
