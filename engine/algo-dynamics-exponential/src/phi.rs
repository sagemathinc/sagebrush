//! phi_0(z) = e^z, phi_k(z) = the integral over [0, 1] of e^{(1-s) z} s^{k-1} / (k-1)! ds, k = 1..4, of a number
//! and of a dense matrix.

use crate::cx::{c64, check_size, norm2, poll, C64, Cancel, Error};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// 1/k!, k = 0..19
pub(crate) const INV_FACT: [f64; 20] = {
    let mut t = [1.0; 20];
    let mut k = 1;
    let mut f = 1.0; // k! is exact in f64 up to 22!
    while k < 20 {
        f *= k as f64;
        t[k] = 1.0 / f;
        k += 1;
    }
    t
};

/// Below this modulus phi_4 comes from its power series and phi_3, phi_2 from phi_k = z phi_{k+1} + 1/k!;
/// above it, phi_2, phi_3, phi_4 come from phi_{k+1} = (phi_k - 1/k!)/z.
const SERIES_RADIUS: f64 = 2.5;

/// [phi_0(z), ..., phi_4(z)]. `Overflow` if a value isn't finite, `BadInput` for a non-finite z.
pub fn phi(z: C64) -> Result<[C64; 5], Error> {
    if !z.is_finite() {
        return Err(Error::BadInput("z is not finite"));
    }
    let ex = z.re.exp();
    // -0.0 and huge imaginary parts are fine: sin and cos reduce exactly
    let p0 = c64(ex * z.im.cos(), if z.im == 0.0 { 0.0 } else { ex * z.im.sin() });
    let r = z.abs();
    // e^z - 1 = expm1(x) - 2 e^x sin^2(y/2) + i e^x sin y: for x <= 0 both real terms are <= 0, nothing cancels,
    // so phi_1 keeps its relative accuracy also beside its zeros 2 pi i n
    let p1 = if r < 1e-20 {
        c64(1.0, 0.0)
    } else {
        let s = (0.5 * z.im).sin();
        // for x > 1 the difference itself is good to 2 eps |e^z - 1|, and doesn't overflow before e^z does
        let re = if z.re > 1.0 { p0.re - 1.0 } else { z.re.exp_m1() - 2.0 * ex * s * s };
        c64(re, p0.im).div(z)
    };
    let mut p = [p0, p1, C64::default(), C64::default(), C64::default()];
    if r <= SERIES_RADIUS {
        // phi_4 = sum z^n/(n+4)!; the 27th term is below 2.5^27/31! * 4! < 2e-22 relative to 1/4!
        let mut s = c64(1.0, 0.0);
        for n in (1..=26).rev() {
            s = z * s;
            let d = 1.0 / (n + 4) as f64;
            s = c64(1.0 + s.re * d, s.im * d);
        }
        p[4] = c64(s.re / 24.0, s.im / 24.0);
        for k in [3usize, 2] {
            let t = z * p[k + 1];
            p[k] = c64(INV_FACT[k] + t.re, t.im);
        }
    } else {
        for k in 1..4 {
            p[k + 1] = c64(p[k].re - INV_FACT[k], p[k].im).div(z);
        }
    }
    if p.iter().all(|v| v.is_finite()) {
        Ok(p)
    } else {
        Err(Error::Overflow)
    }
}

/// A square real matrix, column-major: entry (i, j) at `a[i + j n]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Matrix {
    pub(crate) n: usize,
    pub(crate) a: Vec<f64>,
}

impl Matrix {
    /// `a` has n^2 finite entries, column by column.
    pub fn new(n: usize, a: Vec<f64>) -> Result<Matrix, Error> {
        if n == 0 || check_size(&[n, n])? != a.len() {
            return Err(Error::BadInput("a matrix needs n >= 1 and n*n entries"));
        }
        if a.iter().any(|v| !v.is_finite()) {
            return Err(Error::BadInput("a matrix entry is not finite"));
        }
        Ok(Matrix { n, a })
    }
    /// The matrix with entries f(i, j).
    pub fn from_fn(n: usize, f: impl Fn(usize, usize) -> f64) -> Result<Matrix, Error> {
        let len = check_size(&[n, n])?;
        let mut a = Vec::with_capacity(len);
        for j in 0..n {
            for i in 0..n {
                a.push(f(i, j));
            }
        }
        Matrix::new(n, a)
    }
    pub fn dim(&self) -> usize {
        self.n
    }
    /// The entries, column by column.
    pub fn entries(&self) -> &[f64] {
        &self.a
    }
    /// y += r A x
    pub(crate) fn gemv(&self, r: f64, x: &[f64], y: &mut [f64]) {
        for (col, &v) in self.a.chunks_exact(self.n).zip(x) {
            let w = r * v;
            for (a, &b) in y.iter_mut().zip(col) {
                *a += w * b;
            }
        }
    }
    pub(crate) fn scaled(&self, r: f64) -> Matrix {
        Matrix { n: self.n, a: self.a.iter().map(|v| v * r).collect() }
    }
    fn finite(&self) -> bool {
        self.a.iter().all(|v| v.is_finite())
    }
    /// The 2-norm by power iteration from the largest column: never too large, exact for one column.
    fn norm2_estimate(&self) -> f64 {
        let mut y = self.a.chunks_exact(self.n).fold(&self.a[..0], |m, c| if m.is_empty() || norm2(c) > norm2(m) { c } else { m }).to_vec();
        let mut best = 0.0f64;
        for _ in 0..8 {
            let size = norm2(&y);
            best = best.max(size);
            if size == 0.0 || !size.is_finite() {
                break;
            }
            // x = A^T y, y = A x / |x|
            let mut x: Vec<f64> = self.a.chunks_exact(self.n).map(|c| c.iter().zip(&y).map(|(a, b)| a * (b / size)).sum()).collect();
            let len = norm2(&x);
            if len == 0.0 || !len.is_finite() {
                break;
            }
            x.iter_mut().for_each(|v| *v /= len);
            y.fill(0.0);
            self.gemv(1.0, &x, &mut y);
        }
        best
    }
    /// min(1-norm, infinity-norm)
    fn norm(&self) -> f64 {
        let mut rows = vec![0.0f64; self.n];
        let mut one = 0.0f64;
        for col in self.a.chunks_exact(self.n) {
            let mut s = 0.0;
            for (r, &v) in rows.iter_mut().zip(col) {
                *r += v.abs();
                s += v.abs();
            }
            one = one.max(s);
        }
        one.min(rows.iter().fold(0.0, |m, &v| m.max(v)))
    }
}

/// Up to this dimension a plain triple loop: the kernel's packing buffers alone would cost more.
const SMALL: usize = 24;

/// The columns of a product that are computed between two polls: about 2^25 multiplications, and not so few that packing
/// the left factor again each time would cost much.
fn slice(n: usize) -> usize {
    ((1 << 25) / n / n).max(24) / 24 * 24
}

/// Matrix products through the engine's kernel, with one scratch for a whole computation.
struct Products<'a> {
    kern: Kernel,
    scratch: Vec<f64>,
    cancel: Cancel<'a>,
}
impl Products<'_> {
    fn mul(&mut self, a: &Matrix, b: &Matrix) -> Result<Matrix, Error> {
        poll(self.cancel)?;
        let n = a.n;
        let mut c = vec![0.0; n * n];
        if n <= SMALL {
            for (cj, bj) in c.chunks_exact_mut(n).zip(b.a.chunks_exact(n)) {
                a.gemv(1.0, bj, cj);
            }
            return Ok(Matrix { n, a: c });
        }
        let (ma, mb) = (Mat::new(&a.a, n, n, n).ok_or(Error::TooLarge)?, Mat::new(&b.a, n, n, n).ok_or(Error::TooLarge)?);
        let step = slice(n);
        for (k, part) in c.chunks_mut(n * step).enumerate() {
            poll(self.cancel)?;
            if !self.kern.gemm_cols(&ma, &mb, part, n, k * step, (k * step + step).min(n), &mut self.scratch) {
                return Err(Error::TooLarge);
            }
        }
        Ok(Matrix { n, a: c })
    }
}

/// The phi functions of A/2 and of A.
pub(crate) struct PhiPair {
    pub half: Vec<Matrix>,
    pub full: Vec<Matrix>,
}

/// How much e^{xA} enlarges vectors, seen at x = 1 and at x = 1/2, 1/4, ..., down to |xA| <= 1. All values are at least 1.
pub(crate) struct Growth {
    /// the largest |e^{xA}|_2 (by power iteration, a little low)
    pub any: f64,
    /// what becomes of a relative error made at the time x on the way of e_1: the largest |e^{xA}|_2 |e^{xA} e_1| for x <= 1/2, and |e^A|_2
    pub twice: f64,
}
impl Growth {
    fn see(&mut self, e: &Matrix, last: bool) {
        let g = e.norm2_estimate().max(1.0);
        self.any = self.any.max(g);
        self.twice = self.twice.max(if last { g } else { g * norm2(&e.a[..e.n]).max(1.0) });
    }
}

/// phi_0..phi_p of A/2 and A: a Taylor polynomial of phi_q at A/2^s, the recurrence down to phi_0, and s
/// applications of the double-argument formula, the last from A/2 to A.
pub(crate) fn phi_pair(a: &Matrix, p: usize, cancel: Cancel) -> Result<PhiPair, Error> {
    phi_pair_watched(a, p, cancel, None)
}

/// [`phi_pair`], which also records the growth of the exponentials it passes.
pub(crate) fn phi_pair_watched(a: &Matrix, p: usize, cancel: Cancel, mut growth: Option<&mut Growth>) -> Result<PhiPair, Error> {
    let n = a.n;
    let q = p.clamp(3, 4);
    check_size(&[n, n])?;
    let norm = a.norm();
    if !norm.is_finite() {
        return Err(Error::Overflow);
    }
    // the smallest s >= 1 with |A|/2^s <= 1
    let (mut s, mut m) = (1u32, 0.5 * norm);
    while m > 1.0 {
        m *= 0.5;
        s += 1;
    }
    let mut pr = Products { kern: Kernel::selected(), scratch: vec![0.0; if n <= SMALL { 0 } else { scratch_len() }], cancel };
    // two factors: 2^-s alone may underflow
    let x = a.scaled(0.5f64.powi((s / 2) as i32)).scaled(0.5f64.powi((s - s / 2) as i32));
    let x2 = pr.mul(&x, &x)?;
    let x3 = pr.mul(&x2, &x)?;
    let x4 = pr.mul(&x2, &x2)?;
    // sum_{k <= 15} X^k/(k+q)!, four blocks by Horner's rule in X^4
    let block = |t: &mut Matrix, b: usize| {
        let c = |i: usize| INV_FACT[4 * b + i + q];
        for i in 0..n * n {
            t.a[i] += c(1) * x.a[i] + c(2) * x2.a[i] + c(3) * x3.a[i];
        }
        for i in 0..n {
            t.a[i * (n + 1)] += c(0);
        }
    };
    let mut t = Matrix { n, a: vec![0.0; n * n] };
    block(&mut t, 3);
    for b in (0..3).rev() {
        t = pr.mul(&t, &x4)?;
        block(&mut t, b);
    }
    let mut f = vec![t];
    for j in (0..q).rev() {
        let last = f.last().ok_or(Error::TooLarge)?;
        let mut g = pr.mul(&x, last)?;
        for i in 0..n {
            g.a[i * (n + 1)] += INV_FACT[j];
        }
        f.push(g);
    }
    f.reverse();
    f.truncate(p + 1);
    for _ in 1..s {
        if let Some(g) = growth.as_deref_mut() {
            g.see(&f[0], false);
        }
        f = double(&mut pr, &f)?;
    }
    let full = double(&mut pr, &f)?;
    if full.iter().chain(&f).all(|m| m.finite()) {
        if let Some(g) = growth {
            g.see(&f[0], false);
            g.see(&full[0], true);
        }
        Ok(PhiPair { half: f, full })
    } else {
        Err(Error::Overflow)
    }
}

/// phi_j(2X) = 2^-j (phi_0(X) phi_j(X) + sum_{k=1}^j phi_k(X)/(j-k)!)
fn double(pr: &mut Products, f: &[Matrix]) -> Result<Vec<Matrix>, Error> {
    let mut out = Vec::with_capacity(f.len());
    for j in 0..f.len() {
        let mut g = pr.mul(&f[0], &f[j])?;
        for k in 1..=j {
            let c = INV_FACT[j - k];
            for (a, &b) in g.a.iter_mut().zip(&f[k].a) {
                *a += c * b;
            }
        }
        let r = 0.5f64.powi(j as i32);
        g.a.iter_mut().for_each(|v| *v *= r);
        out.push(g);
    }
    Ok(out)
}

/// [phi_0(A), ..., phi_p(A)] of a dense matrix, 0 <= p <= 4.
pub fn phi_matrices(a: &Matrix, p: usize, cancel: Cancel) -> Result<Vec<Matrix>, Error> {
    if p > 4 {
        return Err(Error::BadInput("p is at most 4"));
    }
    Ok(phi_pair(a, p, cancel)?.full)
}
