//! Dense column-major kernels on top of the engine's matrix product: Cholesky, inverse, triangular solves,
//! and the step length by a Lanczos process. Every routine that can run long takes the cancel check.

use crate::Error;
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// The caller's stop request. It is asked between units of work that are short for ordinary sizes; the sort of all
/// data elements in `gram` is one unit.
pub(crate) type Cancel<'a> = &'a dyn Fn() -> bool;

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// A zeroed vector, or an error when the system has no memory for it.
pub(crate) fn zeros(len: usize) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::OutOfMemory)?;
    v.resize(len, 0.0);
    Ok(v)
}

/// n x n zeros; the product is checked, `usize` may have 32 bits
pub(crate) fn zeros_square(n: usize) -> Result<Vec<f64>, Error> {
    zeros(n.checked_mul(n).ok_or(Error::OutOfMemory)?)
}

/// A sum of products in twofold precision (Ogita, Rump, Oishi 2005, algorithm Dot2): the result is as good as if
/// computed with 106 bits and then rounded. For residuals, where the terms cancel.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum2 {
    hi: f64,
    lo: f64,
}

impl Sum2 {
    pub fn add(&mut self, v: f64) {
        let s = self.hi + v;
        let t = s - self.hi;
        self.lo += (self.hi - (s - t)) + (v - t);
        self.hi = s;
    }
    pub fn add_product(&mut self, a: f64, b: f64) {
        let p = a * b;
        self.add(p);
        self.lo += a.mul_add(b, -p);
    }
    pub fn value(self) -> f64 {
        let v = self.hi + self.lo;
        // after an overflow the error terms are NaN
        if v.is_nan() { self.hi } else { v }
    }
}

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0f64; 4];
    let (ca, cb) = (a.chunks_exact(4), b.chunks_exact(4));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for ((s, x), y) in s.iter_mut().zip(x).zip(y) {
            *s += x * y;
        }
    }
    s.iter().sum::<f64>() + tail
}

pub(crate) fn axpy(t: f64, x: &[f64], y: &mut [f64]) {
    for (y, x) in y.iter_mut().zip(x) {
        *y += t * x;
    }
}

/// The Euclidean norm. Where the squares would overflow or underflow it is computed from scaled elements: iterates
/// can shrink to 1e-160 and less (b = 0), and a norm of 0 there would make every test relative to it pass.
pub(crate) fn norm(a: &[f64]) -> f64 {
    let s = dot(a, a);
    if s > 1e-280 && s < f64::INFINITY {
        return s.sqrt();
    }
    let m = a.iter().fold(0.0f64, |m, x| if x.is_nan() { f64::INFINITY } else { m.max(x.abs()) });
    if s.is_nan() || m == 0.0 || !m.is_finite() {
        return if s.is_nan() { s } else { m };
    }
    m * a.iter().map(|x| (x / m) * (x / m)).sum::<f64>().sqrt()
}

/// The engine kernel and its scratch space.
pub(crate) struct Gemm {
    kern: Kernel,
    scratch: Vec<f64>,
}

/// Columns per call of the product, so that the cancel check comes round.
const COLS: usize = 96;
/// Block size of the Cholesky factorization and of the inverse.
const NB: usize = 64;

/// So few multiplications that a plain loop is best? Saturating: with a 32-bit `usize` the product overflows from order
/// 1626 on.
fn tiny(m: usize, k: usize, n: usize) -> bool {
    m.saturating_mul(k).saturating_mul(n) <= 512
}

impl Gemm {
    pub fn new() -> Result<Self, Error> {
        Ok(Gemm { kern: Kernel::selected(), scratch: zeros(scratch_len())? })
    }

    /// C := A B, A m x k, B k x n, all packed column-major (leading dimension = rows).
    #[allow(clippy::too_many_arguments)]
    pub fn mul(&mut self, a: &[f64], b: &[f64], c: &mut [f64], m: usize, k: usize, n: usize, cancel: Cancel) -> Result<(), Error> {
        if m == 0 || n == 0 {
            return Ok(());
        }
        if k == 0 {
            c.fill(0.0);
            return Ok(());
        }
        if tiny(m, k, n) {
            for (cj, bj) in c.chunks_exact_mut(m).zip(b.chunks_exact(k)) {
                cj.fill(0.0);
                for (ap, &t) in a.chunks_exact(m).zip(bj) {
                    axpy(t, ap, cj);
                }
            }
            return Ok(());
        }
        let am = Mat::new(a, m, k, m).ok_or(Error::Internal)?;
        for (cs, bs) in c.chunks_mut(COLS * m).zip(b.chunks(COLS * k)) {
            poll(cancel)?;
            let cols = bs.len() / k;
            let bm = Mat::new(bs, k, cols, k).ok_or(Error::Internal)?;
            if !self.kern.gemm_cols(&am, &bm, cs, m, 0, cols, &mut self.scratch) {
                return Err(Error::Internal);
            }
        }
        Ok(())
    }

    /// The Cholesky factor L (A = L L') of the symmetric A given by its lower triangle, in place. Blocked,
    /// left-looking. Only the lower triangle is read or written. `Some(j)`: pivot j was not positive (or NaN).
    pub fn chol(&mut self, a: &mut [f64], n: usize, cancel: Cancel) -> Result<Option<usize>, Error> {
        let mut row = Vec::new();
        let mut diag = Vec::new();
        for j0 in (0..n).step_by(NB) {
            poll(cancel)?;
            let j1 = (j0 + NB).min(n);
            let w = j1 - j0;
            let (left, right) = a.split_at_mut(j0 * n);
            if j0 > 0 {
                // row block L[j0..j1, 0..j0], transposed
                row.clear();
                row.resize(j0 * w, 0.0);
                for (p, lp) in left.chunks_exact(n).enumerate() {
                    for (q, &v) in lp[j0..j1].iter().enumerate() {
                        row[p + q * j0] = v;
                    }
                }
                let rm = Mat::new(&row, j0, w, j0).ok_or(Error::Internal)?;
                // the diagonal block, through a copy (its strictly upper part belongs to the caller)
                diag.clear();
                diag.resize(w * w, 0.0);
                for q in 0..w {
                    diag[q * w + q..(q + 1) * w].copy_from_slice(&right[q * n + j0 + q..q * n + j1]);
                }
                let lm = Mat::new(&left[j0..], w, j0, n).ok_or(Error::Internal)?;
                if !self.kern.gemm_update(&lm, &rm, &mut diag, w, &mut self.scratch) {
                    return Err(Error::Internal);
                }
                for q in 0..w {
                    right[q * n + j0 + q..q * n + j1].copy_from_slice(&diag[q * w + q..(q + 1) * w]);
                }
                if j1 < n {
                    let lm = Mat::new(&left[j1..], n - j1, j0, n).ok_or(Error::Internal)?;
                    if !self.kern.gemm_update(&lm, &rm, &mut right[j1..], n, &mut self.scratch) {
                        return Err(Error::Internal);
                    }
                }
            }
            // unblocked on the panel
            for q in 0..w {
                let (done, rest) = right.split_at_mut(q * n);
                let col = &mut rest[j0 + q..n];
                for lp in done.chunks_exact(n) {
                    let t = lp[j0 + q];
                    if t != 0.0 {
                        axpy(-t, &lp[j0 + q..n], col);
                    }
                }
                let d = col[0];
                if !(d > 0.0 && d < f64::INFINITY) {
                    return Ok(Some(j0 + q));
                }
                let r = d.sqrt();
                col[0] = r;
                for v in &mut col[1..] {
                    *v /= r;
                }
            }
        }
        Ok(None)
    }

    /// (L L')^-1, full symmetric, from the lower factor L.
    pub fn inverse(&mut self, l: &[f64], n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        // Y = L^-1 (lower), stored transposed as the upper triangular U = Y': column i of U is row i of Y.
        let mut y = zeros(n * n)?;
        for j0 in (0..n).step_by(NB) {
            poll(cancel)?;
            let j1 = (j0 + NB).min(n);
            let w = j1 - j0;
            // R = I[J, :] - L[J, 0..j0] Y[0..j0, :], transposed: rows 0..j1 of columns J of U
            let mut r = zeros(j1 * w)?;
            if j0 > 0 {
                let mut lt = zeros(j0 * w)?;
                for p in 0..j0 {
                    for q in 0..w {
                        lt[p + q * j0] = l[j0 + q + p * n];
                    }
                }
                let ym = Mat::new(&y[..j0 * n], j0, j0, n).ok_or(Error::Internal)?;
                let lm = Mat::new(&lt, j0, w, j0).ok_or(Error::Internal)?;
                if !self.kern.gemm_update(&ym, &lm, &mut r, j1, &mut self.scratch) {
                    return Err(Error::Internal);
                }
            }
            for q in 0..w {
                r[j0 + q + q * j1] = 1.0;
            }
            for q in 0..w {
                let (done, rest) = r.split_at_mut(q * j1);
                let col = &mut rest[..j1];
                for (p, cp) in done.chunks_exact(j1).enumerate() {
                    axpy(-l[j0 + q + (j0 + p) * n], cp, col);
                }
                let d = l[(j0 + q) * (n + 1)];
                for v in col.iter_mut() {
                    *v /= d;
                }
                y[(j0 + q) * n..(j0 + q) * n + j1].copy_from_slice(col);
            }
        }
        // the inverse is Y'Y = U U'
        let mut yt = zeros(n * n)?;
        transpose(&y, &mut yt, n);
        let mut inv = zeros(n * n)?;
        self.mul(&y, &yt, &mut inv, n, n, n, cancel)?;
        symmetrize(&mut inv, n);
        Ok(inv)
    }
}

pub(crate) fn transpose(a: &[f64], t: &mut [f64], n: usize) {
    const B: usize = 32;
    for j0 in (0..n).step_by(B) {
        for i0 in (0..n).step_by(B) {
            for j in j0..(j0 + B).min(n) {
                for i in i0..(i0 + B).min(n) {
                    t[j + i * n] = a[i + j * n];
                }
            }
        }
    }
}

/// A := (A + A') / 2
pub(crate) fn symmetrize(a: &mut [f64], n: usize) {
    const B: usize = 32;
    for j0 in (0..n).step_by(B) {
        for i0 in (j0..n).step_by(B) {
            for j in j0..(j0 + B).min(n) {
                for i in i0.max(j + 1)..(i0 + B).min(n) {
                    let v = 0.5 * (a[i + j * n] + a[j + i * n]);
                    a[i + j * n] = v;
                    a[j + i * n] = v;
                }
            }
        }
    }
}

/// x := L^-1 x for the leading k x k part of L (leading dimension n)
pub(crate) fn forward(l: &[f64], n: usize, k: usize, x: &mut [f64]) {
    for j in 0..k {
        let col = &l[j * n..j * n + k];
        let t = x[j] / col[j];
        x[j] = t;
        if t != 0.0 {
            axpy(-t, &col[j + 1..], &mut x[j + 1..k]);
        }
    }
}

/// x := L^-T x for the leading k x k part of L
pub(crate) fn backward(l: &[f64], n: usize, k: usize, x: &mut [f64]) {
    for j in (0..k).rev() {
        let col = &l[j * n..j * n + k];
        let s = dot(&col[j + 1..], &x[j + 1..k]);
        x[j] = (x[j] - s) / col[j];
    }
}

/// y := A x, A full n x n
pub(crate) fn matvec(a: &[f64], n: usize, x: &[f64], y: &mut [f64]) {
    y.fill(0.0);
    for (aj, &t) in a.chunks_exact(n).zip(x) {
        axpy(t, aj, y);
    }
}

/// The least eigenvalue of the symmetric tridiagonal matrix (d, e), by bisection on the Sturm count.
fn tridiag_min(d: &[f64], e: &[f64]) -> f64 {
    let k = d.len();
    let (mut lo, mut hi) = (f64::INFINITY, f64::INFINITY);
    for i in 0..k {
        let below = if i > 0 { e[i - 1].abs() } else { 0.0 };
        let above = if i + 1 < k { e[i].abs() } else { 0.0 };
        let r = below + above;
        lo = lo.min(d[i] - r);
        hi = hi.min(d[i]);
    }
    for _ in 0..60 {
        let mid = 0.5 * (lo + hi);
        if !(mid > lo && mid < hi) {
            break;
        }
        // is some eigenvalue < mid?
        let mut q = d[0] - mid;
        let mut neg = q < 0.0;
        for i in 1..k {
            if neg {
                break;
            }
            let p = if q == 0.0 { f64::MIN_POSITIVE } else { q };
            q = d[i] - mid - e[i - 1] * (e[i - 1] / p); // e * e could underflow
            neg = q < 0.0;
        }
        if neg {
            hi = mid;
        } else {
            lo = mid;
        }
    }
    lo
}

/// An estimate of the least eigenvalue of a symmetric operator on R^n by Lanczos with full
/// reorthogonalization (from above, up to rounding: Ritz values are Rayleigh quotients). It is only an estimate:
/// callers confirm by a Cholesky factorization.
pub(crate) fn lanczos_min(n: usize, steps: usize, tol: f64, cancel: Cancel, mut op: impl FnMut(&[f64], &mut [f64])) -> Result<f64, Error> {
    let kmax = steps.min(n);
    let mut q: Vec<Vec<f64>> = Vec::with_capacity(kmax);
    let (mut d, mut e) = (Vec::new(), Vec::new());
    // a fixed start vector with all components nonzero and no symmetry
    let mut v: Vec<f64> = (0..n).map(|i| 1.0 + 0.5 * ((i as f64) * 1.618_033_988 + 0.3).sin()).collect();
    let nv = norm(&v);
    v.iter_mut().for_each(|x| *x /= nv);
    let mut w = vec![0.0; n];
    let mut theta = f64::INFINITY;
    let mut calm = 0;
    for _ in 0..kmax {
        poll(cancel)?;
        op(&v, &mut w);
        let a = dot(&v, &w);
        d.push(a);
        q.push(std::mem::take(&mut v));
        for _ in 0..2 {
            for qi in &q {
                let t = dot(qi, &w);
                axpy(-t, qi, &mut w);
            }
        }
        let old = theta;
        theta = tridiag_min(&d, &e);
        if !theta.is_finite() {
            return Ok(f64::NAN);
        }
        if (old - theta).abs() <= tol * theta.abs() {
            calm += 1;
            if calm >= 3 {
                break;
            }
        } else {
            calm = 0;
        }
        let beta = norm(&w);
        let scale = d.iter().chain(&e).fold(0.0f64, |m, x| m.max(x.abs()));
        if beta <= 1e-13 * scale || beta == 0.0 {
            break;
        }
        e.push(beta);
        v = w.iter().map(|x| x / beta).collect();
    }
    Ok(theta)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_that_overflow() {
        // on a 64-bit machine what order 2048 is on a 32-bit one: the product of the sizes is 0 modulo 2^bits
        assert!(!tiny(1 << 22, 1 << 21, 1 << 21));
        assert!(tiny(8, 8, 8) && !tiny(8, 8, 9));
        assert_eq!(zeros_square(1 << (usize::BITS / 2)), Err(Error::OutOfMemory));
    }

    #[test]
    fn norms_of_tiny_and_huge_numbers() {
        for t in [1.0, 1e-170, 1e-300, 1e200] {
            assert!((norm(&[3.0 * t, 0.0, -4.0 * t]) / (5.0 * t) - 1.0).abs() < 1e-14);
        }
        assert_eq!((norm(&[0.0; 3]), norm(&[]), norm(&[1.0, f64::INFINITY])), (0.0, 0.0, f64::INFINITY));
        assert!(norm(&[f64::NAN, 1.0]).is_nan());
    }

    #[test]
    fn twofold_sums() {
        let mut s = Sum2::default();
        s.add_product(1e8 + 1.0, 1e8 - 1.0);
        s.add(-1e16);
        assert_eq!(s.value(), -1.0);
        s.add_product(1e200, 1e200);
        assert_eq!(s.value(), f64::INFINITY);
    }
}

/// can v be a pivot?
pub(crate) fn chol_ok(v: f64) -> bool {
    v > 0.0 && v < f64::INFINITY
}
