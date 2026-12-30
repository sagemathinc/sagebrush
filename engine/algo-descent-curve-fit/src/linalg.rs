//! The few dense kernels the fits need: safe norms, Householder QR, and the one-sided Jacobi SVD.

use crate::Error;

/// A dense matrix, stored by columns.
#[derive(Clone, Debug, PartialEq)]
pub struct Matrix {
    pub rows: usize,
    pub cols: usize,
    /// Entry (i, j) is `data[j * rows + i]`.
    pub data: Vec<f64>,
}

impl Matrix {
    pub(crate) fn zeros(rows: usize, cols: usize) -> Result<Matrix, Error> {
        let len = crate::entries(rows, cols)?;
        Ok(Matrix { rows, cols, data: vec![0.0; len] })
    }
    /// Entry (i, j); `None` if there is none.
    pub fn entry(&self, i: usize, j: usize) -> Option<f64> {
        if i < self.rows && j < self.cols { self.data.get(j.checked_mul(self.rows)?.checked_add(i)?).copied() } else { None }
    }
    #[inline]
    pub(crate) fn get(&self, i: usize, j: usize) -> f64 {
        self.data[j * self.rows + i]
    }
    #[inline]
    pub(crate) fn set(&mut self, i: usize, j: usize, v: f64) {
        self.data[j * self.rows + i] = v;
    }
    pub(crate) fn col(&self, j: usize) -> &[f64] {
        &self.data[j * self.rows..(j + 1) * self.rows]
    }
    pub(crate) fn col_mut(&mut self, j: usize) -> &mut [f64] {
        &mut self.data[j * self.rows..(j + 1) * self.rows]
    }
}

pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    // four sums: the compiler can use vector registers
    let (ca, cb) = (a.chunks_exact(4), b.chunks_exact(4));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    let mut s = [0.0f64; 4];
    for (x, y) in ca.zip(cb) {
        for k in 0..4 {
            s[k] += x[k] * y[k];
        }
    }
    (s[0] + s[1]) + (s[2] + s[3]) + tail
}

/// The Euclidean norm; no overflow or underflow unless the result itself does. NaN stays NaN.
pub fn norm(v: &[f64]) -> f64 {
    let s = dot(v, v);
    if s > 1e-280 && s < 1e300 {
        return s.sqrt();
    }
    let m = v.iter().fold(0.0f64, |m, x| if x.is_nan() { f64::NAN } else if m.is_nan() { m } else { m.max(x.abs()) });
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    m * v.iter().map(|x| (x / m) * (x / m)).sum::<f64>().sqrt()
}

/// The norm of the products v_i w_i.
pub fn norm_of_products(v: &[f64], w: &[f64]) -> f64 {
    let mut s = [0.0f64; 4];
    let (cv, cw) = (v.chunks_exact(4), w.chunks_exact(4));
    let tail: f64 = cv.remainder().iter().zip(cw.remainder()).map(|(x, y)| (x * y) * (x * y)).sum();
    for (x, y) in cv.zip(cw) {
        for k in 0..4 {
            s[k] += (x[k] * y[k]) * (x[k] * y[k]);
        }
    }
    let s = (s[0] + s[1]) + (s[2] + s[3]) + tail;
    if s > 1e-280 && s < 1e300 {
        return s.sqrt();
    }
    norm(&v.iter().zip(w).map(|(x, y)| x * y).collect::<Vec<_>>())
}

/// 2^200: brings the least doubles to where they have all their digits.
const LIFT: f64 = (1u128 << 100) as f64 * (1u128 << 100) as f64;

/// Householder QR of a matrix with at least as many rows as columns. `a` keeps the reflectors below
/// the diagonal; the triangle R is returned, and Q' has been applied to `rhs`.
pub fn qr(a: &mut Matrix, rhs: &mut [f64], stop: &dyn Fn() -> bool) -> Result<Matrix, Error> {
    let (n, p) = (a.rows, a.cols);
    let mut r = Matrix::zeros(p, p)?;
    for j in 0..p {
        if stop() {
            return Err(Error::Cancelled);
        }
        let (left, right) = a.data.split_at_mut((j + 1) * n);
        let v = &mut left[j * n + j..];
        let mut len = norm(v);
        if len == 0.0 {
            // the reflector is the identity; row j of R is still made of what the later columns have there
            for (k, c) in right.chunks_exact(n).enumerate() {
                r.data[(j + 1 + k) * p + j] = c[j];
            }
            continue;
        }
        // numbers near the end of the range have too few digits for a unit vector: enlarge them (exactly) first
        let tiny = len < 1e-280;
        if tiny {
            v.iter_mut().for_each(|x| *x *= LIFT);
            len = norm(v);
        }
        let alpha = if v[0] > 0.0 { -len } else { len };
        r.data[j * p + j] = if tiny { alpha / LIFT } else { alpha };
        v[0] -= alpha;
        let vn = norm(v);
        for x in v.iter_mut() {
            *x /= vn;
        }
        let reflect = |w: &mut [f64]| {
            let t = 2.0 * dot(v, w);
            for (x, y) in w.iter_mut().zip(v.iter()) {
                *x -= t * y;
            }
        };
        for (k, c) in right.chunks_exact_mut(n).enumerate() {
            reflect(&mut c[j..]);
            r.data[(j + 1 + k) * p + j] = c[j];
        }
        reflect(&mut rhs[j..]);
    }
    Ok(r)
}

/// w := Q w, for the reflectors that `qr` left in `a`.
pub fn reflect_back(a: &Matrix, w: &mut [f64]) {
    for j in (0..a.cols).rev() {
        let v = &a.col(j)[j..];
        let t = 2.0 * dot(v, &w[j..]);
        for (x, y) in w[j..].iter_mut().zip(v) {
            *x -= t * y;
        }
    }
}

/// M = U diag(s) V' for a square M: s descending; a column of U that belongs to s = 0 is zero.
pub struct Svd {
    pub u: Matrix,
    pub s: Vec<f64>,
    pub v: Matrix,
}

/// One-sided Jacobi: rotate the columns of M until they are orthogonal.
pub fn svd(m: &Matrix, stop: &dyn Fn() -> bool) -> Result<Svd, Error> {
    let p = m.cols;
    let mut a = m.clone();
    let mut v = Matrix::zeros(p, p)?;
    for j in 0..p {
        v.set(j, j, 1.0);
    }
    for _sweep in 0..60 {
        let mut rotated = false;
        for i in 0..p {
            // a row of rotations costs O(p^2): in small problems the evaluations are asked often enough
            if p > 50 && stop() {
                return Err(Error::Cancelled);
            }
            for j in i + 1..p {
                let (x, y) = (norm(a.col(i)), norm(a.col(j)));
                if x == 0.0 || y == 0.0 {
                    continue;
                }
                let c = a.col(i).iter().zip(a.col(j)).map(|(s, t)| (s / x) * (t / y)).sum::<f64>();
                if c.abs() <= 4.0 * f64::EPSILON || !c.is_finite() {
                    continue;
                }
                // tan of the angle that makes the two columns orthogonal
                let zeta = (y / x - x / y) / (2.0 * c);
                let t = if zeta.is_finite() { zeta.signum() / (zeta.abs() + (1.0f64).hypot(zeta)) } else { 0.0 };
                if t == 0.0 {
                    continue;
                }
                rotated = true;
                let cs = 1.0 / (1.0f64).hypot(t);
                let sn = cs * t;
                for w in [&mut a, &mut v] {
                    let rows = w.rows;
                    let (l, r) = w.data.split_at_mut(j * rows);
                    for (s, q) in l[i * rows..(i + 1) * rows].iter_mut().zip(&mut r[..rows]) {
                        let (s0, q0) = (*s, *q);
                        *s = cs * s0 - sn * q0;
                        *q = sn * s0 + cs * q0;
                    }
                }
            }
        }
        if !rotated {
            break;
        }
    }
    let len: Vec<f64> = (0..p).map(|j| norm(a.col(j))).collect();
    let mut order: Vec<usize> = (0..p).collect();
    order.sort_by(|&i, &j| len[j].total_cmp(&len[i]));
    let mut out = Svd { u: Matrix::zeros(p, p)?, s: Vec::with_capacity(p), v: Matrix::zeros(p, p)? };
    for (k, &j) in order.iter().enumerate() {
        out.s.push(len[j]);
        out.v.col_mut(k).copy_from_slice(v.col(j));
        if len[j] > 0.0 {
            for (x, y) in out.u.col_mut(k).iter_mut().zip(a.col(j)) {
                *x = y / len[j];
            }
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Q R = A, and Q takes Q'rhs back to rhs, for what `qr` leaves.
    fn verify(cols: &[&[f64]]) {
        let (n, p) = (cols[0].len(), cols.len());
        let a = Matrix { rows: n, cols: p, data: cols.concat() };
        let (mut q, start) = (a.clone(), (0..n).map(|i| 1.0 + (i * i % 5) as f64).collect::<Vec<_>>());
        let mut rhs = start.clone();
        let r = qr(&mut q, &mut rhs, &crate::never).unwrap();
        for j in 0..p {
            let mut c = r.col(j).to_vec();
            assert!(c[j + 1..].iter().all(|v| *v == 0.0));
            c.resize(n, 0.0);
            reflect_back(&q, &mut c);
            for (x, y) in c.iter().zip(a.col(j)) {
                assert!((x - y).abs() <= 1e-14 * norm(a.col(j)), "column {j}: {x:e} is not {y:e}");
            }
        }
        reflect_back(&q, &mut rhs);
        assert!(rhs.iter().zip(&start).all(|(x, y)| (x - y).abs() < 1e-13), "{rhs:?}");
    }

    #[test]
    fn a_zero_column_keeps_its_row_of_r() {
        let (o, a, b, e) = ([0.0; 5], [1.0; 5], [0.0, 1.0, 2.0, 3.0, 5.0], [1.0, 0.0, 0.0, 0.0, 0.0]);
        for cols in [&[&o[..], &a, &b][..], &[&a, &o, &b], &[&a, &b, &o], &[&o, &o, &a, &b], &[&e, &e, &a, &b], &[&a, &e, &o, &b]] {
            verify(cols);
        }
        // by hand: R = (0, 3; 0, 4) for the columns (0, 0, 0), (3, 4, 0)
        let mut m = Matrix { rows: 3, cols: 2, data: vec![0.0, 0.0, 0.0, 3.0, 4.0, 0.0] };
        assert_eq!(qr(&mut m, &mut [0.0; 3], &crate::never).unwrap().data, [0.0, 0.0, 3.0, -4.0]);
    }

    #[test]
    fn a_reflector_of_the_least_numbers_is_orthogonal() {
        for t in [5e-324, 1.5e-323, 1e-318, 1e-300, 1e-270] {
            let d = [1.0, t, t, -t, 2.0 * t];
            verify(&[&[1.0, 0.0, 0.0, 0.0, 0.0], &d, &[1.0; 5], &[0.0, 1.0, 2.0, 3.0, 5.0]]);
            // by hand: what is left of d has the length t sqrt(1 + 1 + 1 + 4)
            let mut m = Matrix { rows: 5, cols: 2, data: [[1.0, 0.0, 0.0, 0.0, 0.0], d].concat() };
            let last = qr(&mut m, &mut [0.0; 5], &crate::never).unwrap().get(1, 1).abs();
            assert!((last - 7f64.sqrt() * t).abs() <= 1e-14 * t + 5e-324, "{last:e}");
        }
    }
}
