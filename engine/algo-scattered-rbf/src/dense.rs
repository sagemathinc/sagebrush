//! Dense column-major steps: QR with column pivoting, the two-sided update Q^T K Q, blocked Cholesky, triangular solves.
//! Products go through the engine's `gemm`. Every matrix here is `ld` = its row count unless said otherwise.

use crate::eft::{axpy, dot};
use crate::{zeros, Cancel, Error};
use sagebrush_nd::cond::{cond_work_len, lacn2, trcon};
use sagebrush_nd::chol::{potrf, potrf_work_len};
use sagebrush_nd::gemm::{scratch_len, Kernel as Gemm, Mat};

/// Reflectors per block of the two-sided update.
const WY: usize = 32;
/// Columns per block of the Cholesky factorization and of the solves.
const NB: usize = 128;
/// Columns of a trailing update, or rows of K V, between two cancel checks.
const COLS: usize = 256;
/// Value columns solved for between two cancel checks.
const VALUES: usize = 16;

/// The buffers that are kept between systems (the local form solves many small ones).
pub(crate) struct Work {
    gemm: Gemm,
    scratch: Vec<f64>,
    a: Vec<f64>,
    b: Vec<f64>,
    c: Vec<f64>,
}

impl Work {
    pub(crate) fn new() -> Result<Work, Error> {
        let len = scratch_len().max(potrf_work_len(NB).ok_or(Error::Memory)?);
        Ok(Work { gemm: Gemm::selected(), scratch: zeros(len)?, a: Vec::new(), b: Vec::new(), c: Vec::new() })
    }
}

/// Makes `v` at least `len` long.
fn grow(v: &mut Vec<f64>, len: usize) -> Result<&mut [f64], Error> {
    if v.len() < len {
        v.try_reserve_exact(len - v.len()).map_err(|_| Error::Memory)?;
        v.resize(len, 0.0);
    }
    Ok(&mut v[..len])
}

/// C := C - A B (A: m x k, B: k x n, C: m x n with leading dimension ldc), with cancel checks.
#[allow(clippy::too_many_arguments)]
fn minus_product(g: Gemm, scratch: &mut [f64], a: &Mat, b: &[f64], ldb: usize, n: usize, c: &mut [f64], ldc: usize, cancel: Cancel) -> Result<(), Error> {
    let mut j = 0;
    while j < n {
        crate::check(cancel)?;
        let w = COLS.min(n - j);
        let b = Mat::new(&b[j * ldb..], a.cols(), w, ldb).ok_or(Error::Internal)?;
        if !g.gemm_update(a, &b, &mut c[j * ldc..], ldc, scratch) {
            return Err(Error::Internal);
        }
        j += w;
    }
    Ok(())
}

/// P Pi = Q R: the reflectors below the diagonal of `p` (unit first element implied) and `tau`, R on and above the
/// diagonal, `perm[j]` = the column of P that is column j of R.
pub(crate) struct Qr {
    pub n: usize,
    pub m: usize,
    p: Vec<f64>,
    tau: Vec<f64>,
    pub perm: Vec<usize>,
}

impl Qr {
    /// Householder QR of the n x m `p` (m <= n), at each step the column of the largest remaining norm first (computed
    /// afresh, not downdated). `Err(RankDeficient)` when the first pivot is 0 or a later one at most `tol` times the first.
    pub(crate) fn new(mut p: Vec<f64>, n: usize, m: usize, tol: f64, cancel: Cancel) -> Result<Qr, Error> {
        let mut tau = zeros(m)?;
        let mut perm: Vec<usize> = Vec::new();
        perm.try_reserve_exact(m).map_err(|_| Error::Memory)?;
        perm.extend(0..m);
        let mut first = 0.0;
        for k in 0..m {
            crate::check(cancel)?;
            let (mut best, mut at) = (-1.0, k);
            for j in k..m {
                let col = &p[j * n + k..(j + 1) * n];
                let s = dot(col, col);
                if s > best {
                    (best, at) = (s, j);
                }
            }
            if at != k {
                let (l, r) = p.split_at_mut(at * n);
                l[k * n..(k + 1) * n].swap_with_slice(&mut r[..n]);
                perm.swap(k, at);
            }
            let norm = best.max(0.0).sqrt();
            if k == 0 {
                first = norm;
            }
            // (written so that a NaN is refused too)
            if !(norm > if k == 0 { 0.0 } else { tol * first }) {
                return Err(Error::RankDeficient { rank: k, columns: m });
            }
            let (left, right) = p.split_at_mut((k + 1) * n);
            let v = &mut left[k * n + k..];
            let alpha = v[0];
            let beta = if alpha > 0.0 { -norm } else { norm };
            let t = (beta - alpha) / beta;
            let inv = 1.0 / (alpha - beta);
            v[1..].iter_mut().for_each(|x| *x *= inv);
            v[0] = 1.0;
            for col in right.chunks_exact_mut(n) {
                let col = &mut col[k..];
                let s = -t * dot(v, col);
                axpy(col, s, v);
            }
            v[0] = beta;
            tau[k] = t;
        }
        Ok(Qr { n, m, p, tau, perm })
    }

    /// The estimate of the 1-norm condition number of R (1 if m = 0; infinity rather than a NaN).
    pub(crate) fn condition(&self) -> Result<f64, Error> {
        if self.m == 0 {
            return Ok(1.0);
        }
        let norm = (0..self.m).map(|j| self.p[j * self.n..j * self.n + j + 1].iter().map(|v| v.abs()).sum::<f64>()).fold(0.0, f64::max);
        let mut work = zeros(cond_work_len(self.m).ok_or(Error::Memory)?)?;
        let c = 1.0 / trcon(&self.p, self.m, self.n, true, norm, &mut work);
        Ok(if c.is_nan() { f64::INFINITY } else { c })
    }

    fn reflect(&self, k: usize, x: &mut [f64]) {
        let v = &self.p[k * self.n + k + 1..(k + 1) * self.n];
        let (head, rest) = x[k..].split_at_mut(1);
        let s = -self.tau[k] * (head[0] + dot(v, rest));
        head[0] += s;
        axpy(rest, s, v);
    }

    /// x := Q^T x
    pub(crate) fn apply_t(&self, x: &mut [f64]) {
        (0..self.m).for_each(|k| self.reflect(k, x));
    }

    /// x := Q x
    pub(crate) fn apply(&self, x: &mut [f64]) {
        (0..self.m).rev().for_each(|k| self.reflect(k, x));
    }

    /// x := R^-1 x, x of length m (in R's column order)
    pub(crate) fn solve_r(&self, x: &mut [f64]) {
        for j in (0..self.m).rev() {
            let col = &self.p[j * self.n..j * self.n + j + 1];
            x[j] /= col[j];
            let t = -x[j];
            axpy(&mut x[..j], t, &col[..j]);
        }
    }

    /// K := Q^T K Q for the full symmetric n x n K. Only the trailing (n - m) x (n - m) block of the result is meant to
    /// be used: rows and columns before a block of reflectors are left as they are.
    ///
    /// For one block, Q_b = I - V T V^T, X = K V T, S = T^T V^T X, W = X - V S / 2: Q_b^T K Q_b = K - W V^T - V W^T.
    pub(crate) fn two_sided(&self, k: &mut [f64], w: &mut Work, cancel: Cancel) -> Result<(), Error> {
        let n = self.n;
        let mut p = 0;
        while p < self.m {
            let nb = WY.min(self.m - p);
            let r = n - p; // rows the block acts on
            // [W V] in a, [V W]^T in b, scratch for K V in c
            let a = grow(&mut w.a, 2 * nb * r)?;
            let bt = grow(&mut w.b, 2 * nb * r)?;
            let c = grow(&mut w.c, nb * r)?;
            let (aw, av) = a.split_at_mut(nb * r);
            for j in 0..nb {
                let col = &mut av[j * r..(j + 1) * r];
                col[..j].fill(0.0);
                col[j] = 1.0;
                col[j + 1..].copy_from_slice(&self.p[(p + j) * n + p + j + 1..(p + j + 1) * n]);
            }
            // T (upper triangular): T_jj = tau_j, T_(<j, j) = -tau_j T_(<j, <j) V_(<j)^T v_j
            let mut t = [0.0f64; WY * WY];
            for j in 0..nb {
                let tau = self.tau[p + j];
                let mut h = [0.0f64; WY];
                for i in 0..j {
                    h[i] = -tau * dot(&av[i * r..(i + 1) * r], &av[j * r..(j + 1) * r]);
                }
                for i in 0..j {
                    t[i + j * WY] = (i..j).map(|l| t[i + l * WY] * h[l]).sum();
                }
                t[j + j * WY] = tau;
            }
            // c = -K V (c is zeroed, then the product is subtracted)
            c.fill(0.0);
            for i in (0..r).step_by(COLS) {
                let km = Mat::new(&k[p * n + p + i..], COLS.min(r - i), r, n).ok_or(Error::Internal)?;
                minus_product(w.gemm, &mut w.scratch, &km, av, r, nb, &mut c[i..], r, cancel)?;
            }
            // aw = X = K V T
            for j in 0..nb {
                let col = &mut aw[j * r..(j + 1) * r];
                col.fill(0.0);
                for l in 0..=j {
                    axpy(col, -t[l + j * WY], &c[l * r..(l + 1) * r]);
                }
            }
            // S = T^T (V^T X), then W = X - V S / 2
            let mut s = [0.0f64; WY * WY];
            for j in 0..nb {
                let mut h = [0.0f64; WY];
                for (l, h) in h.iter_mut().enumerate().take(nb) {
                    *h = dot(&av[l * r..(l + 1) * r], &aw[j * r..(j + 1) * r]);
                }
                for i in 0..nb {
                    s[i + j * WY] = (0..=i).map(|l| t[l + i * WY] * h[l]).sum();
                }
            }
            for j in 0..nb {
                for l in 0..nb {
                    axpy(&mut aw[j * r..(j + 1) * r], -0.5 * s[l + j * WY], &av[l * r..(l + 1) * r]);
                }
            }
            for i in 0..r {
                let row = &mut bt[i * 2 * nb..(i + 1) * 2 * nb];
                for j in 0..nb {
                    row[j] = av[i + j * r];
                    row[nb + j] = aw[i + j * r];
                }
            }
            let am = Mat::new(a, r, 2 * nb, r).ok_or(Error::Internal)?;
            minus_product(w.gemm, &mut w.scratch, &am, bt, 2 * nb, r, &mut k[p * n + p..], n, cancel)?;
            p += nb;
        }
        Ok(())
    }
}

/// X := R^-T X for a small upper triangle R (nb x nb, leading dimension ldr), column by column.
fn small_forward(r: &[f64], ldr: usize, nb: usize, x: &mut [f64]) {
    for i in 0..nb {
        let col = &r[i * ldr..i * ldr + i + 1];
        x[i] = (x[i] - dot(&col[..i], &x[..i])) / col[i];
    }
}

/// A = R^T R from the upper triangle of the n x n `a` (leading dimension lda), right-looking by blocks of NB: R in the
/// upper triangle. `Ok(false)`: a pivot was not positive.
pub(crate) fn cholesky(a: &mut [f64], n: usize, lda: usize, w: &mut Work, cancel: Cancel) -> Result<bool, Error> {
    let mut p = 0;
    while p < n {
        crate::check(cancel)?;
        let nb = NB.min(n - p);
        let (left, right) = a.split_at_mut(((p + nb) * lda).min(a.len()));
        let diag = &mut left[p * lda + p..];
        match potrf(w.gemm, diag, nb, lda, &mut w.scratch) {
            Ok(None) => {}
            Ok(Some(_)) => return Ok(false),
            Err(_) => return Err(Error::Internal),
        }
        let rest = n - p - nb;
        if rest == 0 {
            return Ok(true);
        }
        // the block row R12 = R11^-T A12, kept twice: by columns (c) and transposed (b)
        let c = grow(&mut w.c, nb * rest)?;
        let b = grow(&mut w.b, nb * rest)?;
        for j in 0..rest {
            if j % COLS == 0 {
                crate::check(cancel)?;
            }
            let col = &mut right[j * lda + p..j * lda + p + nb];
            small_forward(diag, lda, nb, col);
            c[j * nb..(j + 1) * nb].copy_from_slice(col);
            for (i, &v) in col.iter().enumerate() {
                b[j + i * rest] = v;
            }
        }
        // A22 := A22 - R12^T R12, the upper triangle by blocks of columns
        let mut j = 0;
        while j < rest {
            crate::check(cancel)?;
            let k = NB.min(rest - j);
            let bm = Mat::new(b, j + k, nb, rest).ok_or(Error::Internal)?;
            let cm = Mat::new(&c[j * nb..], nb, k, nb).ok_or(Error::Internal)?;
            if !w.gemm.gemm_update(&bm, &cm, &mut right[j * lda + p + nb..], lda, &mut w.scratch) {
                return Err(Error::Internal);
            }
            j += k;
        }
        p += nb;
    }
    Ok(true)
}

/// X := (R^T R)^-1 X for the n x n upper triangle `r` (leading dimension ldr); X is n x k with leading dimension ldx.
#[allow(clippy::too_many_arguments)]
pub(crate) fn cholesky_solve(r: &[f64], n: usize, ldr: usize, x: &mut [f64], k: usize, ldx: usize, w: &mut Work, cancel: Cancel) -> Result<(), Error> {
    // R^T Y = X, downwards: X_p := R_pp^-T (X_p - R_(<p, p)^T X_(<p))
    let mut p = 0;
    while p < n {
        crate::check(cancel)?;
        let nb = NB.min(n - p);
        if p > 0 && k >= 4 {
            let b = grow(&mut w.b, nb * p)?;
            let c = grow(&mut w.c, p * k)?;
            for j in 0..nb {
                for (i, &v) in r[(p + j) * ldr..(p + j) * ldr + p].iter().enumerate() {
                    b[j + i * nb] = v;
                }
            }
            for j in 0..k {
                c[j * p..(j + 1) * p].copy_from_slice(&x[j * ldx..j * ldx + p]);
            }
            let bm = Mat::new(b, nb, p, nb).ok_or(Error::Internal)?;
            minus_product(w.gemm, &mut w.scratch, &bm, c, p, k, &mut x[p..], ldx, cancel)?;
        } else if p > 0 {
            for j in 0..k {
                let (head, tail) = x[j * ldx..j * ldx + p + nb].split_at_mut(p);
                for (i, t) in tail.iter_mut().enumerate() {
                    *t -= dot(&r[(p + i) * ldr..(p + i) * ldr + p], head);
                }
            }
        }
        for j in 0..k {
            if j % VALUES == 0 {
                crate::check(cancel)?;
            }
            small_forward(&r[p * ldr + p..], ldr, nb, &mut x[j * ldx + p..j * ldx + p + nb]);
        }
        p += nb;
    }
    // R X = Y, upwards: X_p := R_pp^-1 X_p, then X_(<p) := X_(<p) - R_(<p, p) X_p
    let mut end = n;
    while end > 0 {
        crate::check(cancel)?;
        let p = (end - 1) / NB * NB;
        let nb = end - p;
        for j in 0..k {
            if j % VALUES == 0 {
                crate::check(cancel)?;
            }
            let col = &mut x[j * ldx + p..j * ldx + end];
            for i in (0..nb).rev() {
                let rc = &r[(p + i) * ldr + p..(p + i) * ldr + p + i + 1];
                col[i] /= rc[i];
                let t = -col[i];
                axpy(&mut col[..i], t, &rc[..i]);
            }
        }
        if p > 0 && k >= 4 {
            let c = grow(&mut w.c, nb * k)?;
            for j in 0..k {
                c[j * nb..(j + 1) * nb].copy_from_slice(&x[j * ldx + p..j * ldx + end]);
            }
            let rm = Mat::new(&r[p * ldr..], p, nb, ldr).ok_or(Error::Internal)?;
            minus_product(w.gemm, &mut w.scratch, &rm, c, nb, k, x, ldx, cancel)?;
        } else if p > 0 {
            for j in 0..k {
                let (head, tail) = x[j * ldx..j * ldx + end].split_at_mut(p);
                for (i, &t) in tail.iter().enumerate() {
                    axpy(head, -t, &r[(p + i) * ldr..(p + i) * ldr + p]);
                }
            }
        }
        end = p;
    }
    Ok(())
}

/// The largest absolute column sum of the symmetric n x n matrix given by its upper triangle.
pub(crate) fn sym_norm1(a: &[f64], n: usize, lda: usize, cancel: Cancel) -> Result<f64, Error> {
    let mut sums = zeros(n)?;
    for j in 0..n {
        crate::check(cancel)?;
        let col = &a[j * lda..j * lda + j + 1];
        let mut s = 0.0;
        for (i, &v) in col[..j].iter().enumerate() {
            s += v.abs();
            sums[i] += v.abs();
        }
        sums[j] += s + col[j].abs();
    }
    Ok(sums.into_iter().fold(0.0, |m, v| if v > m || v.is_nan() { v } else { m }))
}

/// The engine's `pocon` (the reciprocal condition estimate of R^T R in the 1-norm, from the n x n upper triangle `r` and the
/// matrix's norm) with cancel checks: for a large matrix its triangular solves take seconds. The vectors are multiplied
/// by a power of two as there, 2^s with s the norm's exponent if that is negative; no norm here is near the end of the range.
pub(crate) fn cholesky_rcond(r: &[f64], n: usize, ldr: usize, norm: f64, cancel: Cancel) -> Result<f64, Error> {
    if norm == 0.0 {
        return Ok(0.0);
    }
    let mut work = zeros(cond_work_len(n).ok_or(Error::Memory)?)?;
    let (x, signs) = work.split_at_mut(n);
    let s = if norm.is_finite() { crate::system::exponent(norm).clamp(-900, 0) } else { 0 };
    let unit = crate::system::ldexp(1.0, s);
    let mut cancelled = false;
    let est = lacn2(n, x, signs, &mut |v: &mut [f64], _| {
        v.iter_mut().for_each(|x| *x *= unit);
        for i in 0..n {
            cancelled = cancelled || (i % COLS == 0 && cancel());
            if cancelled {
                return;
            }
            let col = &r[i * ldr..i * ldr + i + 1];
            v[i] = (v[i] - dot(&col[..i], &v[..i])) / col[i];
        }
        for i in (0..n).rev() {
            cancelled = cancelled || (i % COLS == 0 && cancel());
            if cancelled {
                return;
            }
            let col = &r[i * ldr..i * ldr + i + 1];
            v[i] /= col[i];
            let t = -v[i];
            axpy(&mut v[..i], t, &col[..i]);
        }
    });
    if cancelled {
        return Err(Error::Cancelled);
    }
    if !est.is_finite() || est == 0.0 {
        return Ok(0.0);
    }
    let norm = norm / unit;
    let c = (1.0 / est) / norm;
    Ok(if c.is_infinite() { (1.0 / norm) / est } else { c })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;

    /// The estimate is the engine's, up to rounding, for a norm of any size; and it asks for each 256 columns of each triangle.
    #[test]
    fn the_condition_estimate_is_the_engines() {
        for (n, size) in [(1usize, 1.0), (7, 1e-200), (300, 1.0), (300, 1e180), (600, 3e-5)] {
            // R = the triangle with 1 + i/n on the diagonal and size-free entries above, times sqrt(size)
            let f = f64::sqrt(size);
            let mut r = vec![f64::NAN; n * n];
            for j in 0..n {
                for i in 0..=j {
                    r[j * n + i] = f * if i == j { 1.0 + i as f64 / n as f64 } else { ((i * 7 + j * 3) % 11) as f64 / 40.0 - 0.1 };
                }
            }
            let norm = (0..n)
                .map(|j| (0..n).map(|i| dot(&r[j * n..j * n + i.min(j) + 1], &r[i * n..i * n + i.min(j) + 1]).abs()).sum::<f64>())
                .fold(0.0, f64::max);
            let mut work = vec![0.0; cond_work_len(n).unwrap()];
            let want = sagebrush_nd::cond::pocon(&r, n, n, norm, &mut work);
            let polls = Cell::new(0usize);
            let got = cholesky_rcond(&r, n, n, norm, &|| {
                polls.set(polls.get() + 1);
                false
            });
            let got = got.unwrap();
            assert!(want > 0.0 && (got / want - 1.0).abs() < 1e-9, "{n} {size} {got} {want}");
            assert!(polls.get() >= 2 * n.div_ceil(COLS), "{}", polls.get());
            assert_eq!(cholesky_rcond(&r, n, n, norm, &|| true), Err(Error::Cancelled));
        }
    }

    /// The most work between two cancel checks can't be timed in a test. What bounds it can be counted: a check for each 256
    /// rows of K V and each 16 value columns of a solve.
    #[test]
    fn checks_come_often_enough() {
        let polls = Cell::new(0usize);
        let count = || {
            polls.set(polls.get() + 1);
            false
        };
        let mut w = Work::new().unwrap();
        let n = 2049;
        let q = Qr::new(vec![1.0; n], n, 1, 1e-10, &|| false).unwrap();
        // K = I: Q^T I Q = I in the trailing block, whatever the pieces
        let mut k = vec![0.0; n * n];
        (0..n).for_each(|i| k[i * n + i] = 1.0);
        q.two_sided(&mut k, &mut w, &count).unwrap();
        assert!(polls.get() >= 2 * n.div_ceil(COLS), "{}", polls.get());
        for j in 1..n {
            for i in 1..n {
                assert!((k[j * n + i] - f64::from(u8::from(i == j))).abs() < 1e-14);
            }
        }
        // R = 2 I, 3 rows, many value columns: X / 4
        polls.set(0);
        let r = [2.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 2.0];
        let mut x = vec![1.0; 3 * 1000];
        cholesky_solve(&r, 3, 3, &mut x, 1000, 3, &mut w, &count).unwrap();
        assert!(x.iter().all(|&v| v == 0.25));
        assert!(polls.get() >= 2 * 1000usize.div_ceil(16), "{}", polls.get());
    }
}
