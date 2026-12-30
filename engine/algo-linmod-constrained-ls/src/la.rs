//! Dense linear algebra for this pack: column-major matrices, blocked Householder QR in the compact WY form
//! (Schreiber and Van Loan, as restated by Joffrain et al. 2006, section 2), QR with column pivoting, triangular
//! solves. Matrix products go through the frozen engine's `sagebrush-nd` GEMM.

use crate::{every, Cancel, Error};
use sagebrush_nd::gemm::{scratch_len, Kernel, Mat};

/// Columns factored together before the rest of the matrix is updated.
const NB: usize = 32;
/// The rows of a taller matrix taken at once in a product, so that `cancel` is asked in between and copies stay small.
const TALL: usize = 8192;

/// The dot product, in eight interleaved partial sums.
pub fn dot(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len().min(b.len());
    let (a, b) = (&a[..n], &b[..n]);
    let mut s = [0.0f64; 8];
    let (ca, cb) = (a.chunks_exact(8), b.chunks_exact(8));
    let tail: f64 = ca.remainder().iter().zip(cb.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in ca.zip(cb) {
        for ((s, x), y) in s.iter_mut().zip(x).zip(y) {
            *s += x * y;
        }
    }
    (s[0] + s[4]) + (s[1] + s[5]) + ((s[2] + s[6]) + (s[3] + s[7])) + tail
}

/// y := y + t x
pub fn axpy(t: f64, x: &[f64], y: &mut [f64]) {
    if t != 0.0 {
        for (y, x) in y.iter_mut().zip(x) {
            *y += t * x;
        }
    }
}

/// The 2-norm, without overflow or harmful underflow (a NaN or an infinity gives a non-finite result).
pub fn norm(v: &[f64]) -> f64 {
    let big = v.iter().fold(0.0f64, |m, x| if x.is_nan() { f64::NAN } else if m.is_nan() { m } else { m.max(x.abs()) });
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    if big > 1e-140 && big < 1e140 {
        return dot(v, v).sqrt();
    }
    big * v.iter().map(|x| (x / big) * (x / big)).sum::<f64>().sqrt()
}

/// A column-major matrix.
#[derive(Clone, Debug)]
pub struct M {
    pub d: Vec<f64>,
    pub r: usize,
    pub c: usize,
}

impl M {
    pub fn zeros(r: usize, c: usize) -> M {
        M { d: vec![0.0; r * c], r, c }
    }
    pub fn col(&self, j: usize) -> &[f64] {
        &self.d[j * self.r..(j + 1) * self.r]
    }
    pub fn col_mut(&mut self, j: usize) -> &mut [f64] {
        &mut self.d[j * self.r..(j + 1) * self.r]
    }
    pub fn at(&self, i: usize, j: usize) -> f64 {
        self.d[j * self.r + i]
    }
    pub fn t(&self) -> M {
        let mut o = M::zeros(self.c, self.r);
        const B: usize = 32;
        for jb in (0..self.c).step_by(B) {
            for ib in (0..self.r).step_by(B) {
                for j in jb..(jb + B).min(self.c) {
                    for i in ib..(ib + B).min(self.r) {
                        o.d[i * self.c + j] = self.d[j * self.r + i];
                    }
                }
            }
        }
        o
    }
    /// The columns `idx`, in that order.
    pub fn cols(&self, idx: &[usize]) -> M {
        let mut o = M::zeros(self.r, idx.len());
        for (k, &j) in idx.iter().enumerate() {
            o.col_mut(k).copy_from_slice(self.col(j));
        }
        o
    }
    /// M v
    pub fn mul(&self, v: &[f64]) -> Vec<f64> {
        let mut o = vec![0.0; self.r];
        for (j, &t) in v.iter().enumerate().take(self.c) {
            axpy(t, self.col(j), &mut o);
        }
        o
    }
    /// M v for a long M
    pub fn image(&self, v: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let (mut o, mut work) = (vec![0.0; self.r], 0);
        for (j, &t) in v.iter().enumerate().take(self.c) {
            every(&mut work, self.r, cancel)?;
            axpy(t, self.col(j), &mut o);
        }
        Ok(o)
    }
    /// |M| |v|, entry by entry
    pub fn abs_mul(&self, v: &[f64]) -> Vec<f64> {
        let mut o = vec![0.0; self.r];
        for (j, &t) in v.iter().enumerate().take(self.c) {
            o.iter_mut().zip(self.col(j)).for_each(|(o, a)| *o += (a * t).abs());
        }
        o
    }
    /// M' v
    pub fn tmul(&self, v: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut work = 0;
        (0..self.c).map(|j| every(&mut work, self.r, cancel).map(|()| dot(self.col(j), v))).collect()
    }
}

/// C := C - A B, C given with its leading dimension; in blocks of rows, `cancel` asked between them.
fn sub_product(a: &M, b: &M, c: &mut [f64], ldc: usize, scratch: &mut Vec<f64>, cancel: Cancel) -> Result<(), Error> {
    if a.r == 0 || a.c == 0 || b.c == 0 {
        return Ok(());
    }
    if scratch.len() < scratch_len() {
        scratch.resize(scratch_len(), 0.0);
    }
    let rows = (128_000_000 / a.c / b.c).clamp(64, TALL).next_multiple_of(64);
    let mb = Mat::new(&b.d, b.r, b.c, b.r).ok_or(Error::Internal)?;
    for i in (0..a.r).step_by(rows) {
        if i > 0 {
            crate::poll(cancel)?;
        }
        let ma = Mat::new(&a.d[i..], rows.min(a.r - i), a.c, a.r).ok_or(Error::Internal)?;
        if !Kernel::selected().gemm_update(&ma, &mb, &mut c[i..], ldc, scratch) {
            return Err(Error::Internal);
        }
    }
    Ok(())
}

/// W := W - A B, A given by its columns, as many as B has rows.
fn sub_product_t(a: &[f64], b: &M, w: &mut M, scratch: &mut Vec<f64>) -> Result<(), Error> {
    if scratch.len() < scratch_len() {
        scratch.resize(scratch_len(), 0.0);
    }
    let k = w.r;
    match (Mat::new(a, k, b.r, k), Mat::new(&b.d, b.r, b.c, b.r)) {
        (Some(ma), Some(mb)) if Kernel::selected().gemm_update(&ma, &mb, &mut w.d, k, scratch) => Ok(()),
        _ => Err(Error::Internal),
    }
}

/// A B
pub fn product(a: &M, b: &M, cancel: Cancel) -> Result<M, Error> {
    let mut o = M::zeros(a.r, b.c);
    let mut scratch = Vec::new();
    let step = 128;
    for j in (0..b.c).step_by(step) {
        crate::poll(cancel)?;
        let k = step.min(b.c - j);
        let part = M { d: b.d[j * b.r..(j + k) * b.r].to_vec(), r: b.r, c: k };
        sub_product(a, &part, &mut o.d[j * a.r..(j + k) * a.r], a.r.max(1), &mut scratch, cancel)?;
    }
    o.d.iter_mut().for_each(|x| *x = -*x);
    Ok(o)
}

/// Householder vector for `x`: on return x[0] is the new leading entry, x[1..] the vector's tail (its first entry is
/// 1); the result is tau, H = I - tau v v'.
fn reflector(x: &mut [f64]) -> f64 {
    let Some((alpha, tail)) = x.split_first_mut() else { return 0.0 };
    let t = norm(tail);
    if t == 0.0 {
        return 0.0;
    }
    let beta = -alpha.hypot(t).copysign(*alpha);
    let tau = (beta - *alpha) / beta;
    let scale = 1.0 / (*alpha - beta);
    if scale.is_finite() {
        tail.iter_mut().for_each(|v| *v *= scale);
    } else {
        let d = *alpha - beta;
        tail.iter_mut().for_each(|v| *v /= d);
    }
    *alpha = beta;
    tau
}

/// Apply I - tau v v' (v = (1, tail)) to one column.
fn reflect(tau: f64, tail: &[f64], c: &mut [f64]) {
    if tau == 0.0 {
        return;
    }
    if let Some((c0, ct)) = c.split_first_mut() {
        let s = tau * (*c0 + dot(tail, ct));
        *c0 -= s;
        axpy(-s, tail, ct);
    }
}

/// A = Q R, the reflectors below the diagonal of `a`, R on and above it.
pub struct Qr {
    pub a: M,
    tau: Vec<f64>,
    /// For each block of NB reflectors: V (dense, unit lower trapezoidal, rows from the block's first), and T. Only where
    /// they were asked for: `apply` and `apply_t` need them, and they take as much memory as the matrix.
    blocks: Vec<(usize, M, M)>,
}

impl Qr {
    /// The factor for `tvec`, `vec` and `r`.
    pub fn new(a: M, cancel: Cancel) -> Result<Qr, Error> {
        Qr::make(a, false, cancel)
    }
    /// The factor that can also be applied to a matrix.
    pub fn with_blocks(a: M, cancel: Cancel) -> Result<Qr, Error> {
        Qr::make(a, true, cancel)
    }
    fn make(mut a: M, keep: bool, cancel: Cancel) -> Result<Qr, Error> {
        let k = a.r.min(a.c);
        let r = a.r;
        let mut q = Qr { a: M::zeros(0, 0), tau: vec![0.0; k], blocks: Vec::new() };
        // (already triangular: Q = I)
        if (0..a.c).all(|j| a.col(j).iter().skip(j + 1).all(|&x| x == 0.0)) {
            q.a = a;
            return Ok(q);
        }
        let (mut scratch, mut work) = (Vec::new(), 0);
        for j0 in (0..k).step_by(NB) {
            crate::poll(cancel)?;
            let j1 = (j0 + NB).min(k);
            for j in j0..j1 {
                let (left, right) = a.d.split_at_mut((j + 1) * r);
                let x = &mut left[j * r + j..];
                let tau = reflector(x);
                q.tau[j] = tau;
                for c in 0..j1 - j - 1 {
                    every(&mut work, 2 * r, cancel)?;
                    reflect(tau, &x[1..], &mut right[c * r + j..(c + 1) * r]);
                }
            }
            if j1 == a.c && !keep {
                break;
            }
            let block = make_block(&a, &q.tau, j0, j1, cancel)?;
            if j1 < a.c {
                let c = &mut a.d[j1 * r..];
                apply_block(&block, c, r, true, &mut scratch, cancel)?;
            }
            if keep {
                q.blocks.push(block);
            }
        }
        q.a = a;
        Ok(q)
    }
    /// The number of reflectors.
    pub fn k(&self) -> usize {
        self.tau.len()
    }
    /// B := Q' B
    pub fn apply_t(&self, b: &mut M, cancel: Cancel) -> Result<(), Error> {
        let mut scratch = Vec::new();
        let r = b.r;
        for bl in &self.blocks {
            apply_block(bl, &mut b.d, r, true, &mut scratch, cancel)?;
        }
        Ok(())
    }
    /// B := Q B
    pub fn apply(&self, b: &mut M, cancel: Cancel) -> Result<(), Error> {
        let mut scratch = Vec::new();
        let r = b.r;
        for bl in self.blocks.iter().rev() {
            apply_block(bl, &mut b.d, r, false, &mut scratch, cancel)?;
        }
        Ok(())
    }
    /// v := Q' v
    pub fn tvec(&self, v: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let mut work = 0;
        for j in 0..self.k() {
            every(&mut work, 2 * self.a.r, cancel)?;
            reflect(self.tau[j], &self.a.col(j)[j + 1..], &mut v[j..]);
        }
        Ok(())
    }
    /// v := Q v
    pub fn vec(&self, v: &mut [f64], cancel: Cancel) -> Result<(), Error> {
        let mut work = 0;
        for j in (0..self.k()).rev() {
            every(&mut work, 2 * self.a.r, cancel)?;
            reflect(self.tau[j], &self.a.col(j)[j + 1..], &mut v[j..]);
        }
        Ok(())
    }
    /// The same factor, able to be applied to a matrix.
    pub fn blocked(mut self, cancel: Cancel) -> Result<Qr, Error> {
        for j0 in (0..self.k()).step_by(NB) {
            self.blocks.push(make_block(&self.a, &self.tau, j0, (j0 + NB).min(self.k()), cancel)?);
        }
        Ok(self)
    }
    /// R, with min(r, c) rows.
    pub fn r(&self) -> M {
        let k = self.k();
        let mut o = M::zeros(k, self.a.c);
        for j in 0..self.a.c {
            let h = k.min(j + 1);
            o.col_mut(j)[..h].copy_from_slice(&self.a.col(j)[..h]);
        }
        o
    }
}

fn make_block(a: &M, tau: &[f64], j0: usize, j1: usize, cancel: Cancel) -> Result<(usize, M, M), Error> {
    let k = j1 - j0;
    let mut work = 0;
    let mut v = M::zeros(a.r - j0, k);
    for c in 0..k {
        let col = v.col_mut(c);
        col[c] = 1.0;
        col[c + 1..].copy_from_slice(&a.col(j0 + c)[j0 + c + 1..]);
    }
    // T[0..c, c] = -tau_c T[0..c, 0..c] V[:, 0..c]' v_c
    let mut t = M::zeros(k, k);
    for c in 0..k {
        let tc = tau[j0 + c];
        let w = (0..c).map(|i| every(&mut work, v.r, cancel).map(|()| dot(&v.col(i)[c..], &v.col(c)[c..]))).collect::<Result<Vec<f64>, _>>()?;
        for i in 0..c {
            let s: f64 = (i..c).map(|l| t.at(i, l) * w[l]).sum();
            t.d[c * k + i] = -tc * s;
        }
        t.d[c * k + c] = tc;
    }
    Ok((j0, v, t))
}

/// C := (I - V T V') C, or its transpose, on the rows from the block's first; `c` holds whole columns of `r` rows.
fn apply_block(bl: &(usize, M, M), c: &mut [f64], r: usize, trans: bool, scratch: &mut Vec<f64>, cancel: Cancel) -> Result<(), Error> {
    let (j0, v, t) = bl;
    let k = v.c;
    if r == 0 || k == 0 {
        return Ok(());
    }
    let vt = v.t();
    for part in c.chunks_mut(r * 128) {
        crate::poll(cancel)?;
        let nc = part.len() / r;
        // W = -V' C, then C := C - V (-op(T) W)
        let mut w = M::zeros(k, nc);
        for i in (0..r - j0).step_by(TALL) {
            crate::poll(cancel)?;
            let rows = TALL.min(r - j0 - i);
            let mut sub = M::zeros(rows, nc);
            for j in 0..nc {
                sub.col_mut(j).copy_from_slice(&part[j * r + j0 + i..j * r + j0 + i + rows]);
            }
            sub_product_t(&vt.d[i * k..(i + rows) * k], &sub, &mut w, scratch)?;
        }
        for j in 0..nc {
            let x = w.col_mut(j);
            if trans {
                for i in (0..k).rev() {
                    x[i] = -(0..=i).map(|l| t.at(l, i) * x[l]).sum::<f64>();
                }
            } else {
                for i in 0..k {
                    x[i] = -(i..k).map(|l| t.at(i, l) * x[l]).sum::<f64>();
                }
            }
        }
        sub_product(v, &w, &mut part[*j0..], r, scratch, cancel)?;
    }
    Ok(())
}

/// QR with column pivoting (at each step the remaining column of largest norm, the smallest index on a tie), stopped
/// where that norm is at most `least`. Returns the factor (without its blocks), the permutation and the rank.
pub fn qr_pivoted(mut a: M, least: f64, cancel: Cancel) -> Result<(Qr, Vec<usize>, usize), Error> {
    let (r, c) = (a.r, a.c);
    let mut perm: Vec<usize> = (0..c).collect();
    let mut nrm: Vec<f64> = (0..c).map(|j| norm(a.col(j))).collect();
    let mut exact = nrm.clone();
    let (mut tau, mut work) = (Vec::new(), 0);
    for j in 0..r.min(c) {
        if j % 16 == 0 {
            crate::poll(cancel)?;
        }
        let mut p = j;
        for i in j + 1..c {
            // (nearly equal norms count as a tie, so that rounding doesn't choose)
            if nrm[i] > nrm[p] * (1.0 + 1e-12) {
                p = i;
            }
        }
        if p != j {
            let (lo, hi) = a.d.split_at_mut(p * r);
            lo[j * r..(j + 1) * r].swap_with_slice(&mut hi[..r]);
            perm.swap(p, j);
            nrm.swap(p, j);
            exact.swap(p, j);
        }
        let now = norm(&a.col(j)[j..]);
        if now <= least {
            break;
        }
        let (left, right) = a.d.split_at_mut((j + 1) * r);
        let x = &mut left[j * r + j..];
        let t = reflector(x);
        tau.push(t);
        for i in j + 1..c {
            every(&mut work, 2 * r, cancel)?;
            let col = &mut right[(i - j - 1) * r + j..(i - j) * r];
            reflect(t, &x[1..], col);
            // downdate the norm; recompute it where the subtraction has cancelled
            let q = if nrm[i] > 0.0 { (col[0] / nrm[i]).abs().min(1.0) } else { 1.0 };
            nrm[i] *= ((1.0 - q) * (1.0 + q)).max(0.0).sqrt();
            if nrm[i] <= 1e-6 * exact[i] {
                nrm[i] = norm(&col[1..]);
                exact[i] = nrm[i];
            }
        }
    }
    let rank = tau.len();
    Ok((Qr { a, tau, blocks: Vec::new() }, perm, rank))
}

/// Solve U x = b, U the leading n x n upper triangle of `u`.
pub fn usolve(u: &M, n: usize, x: &mut [f64]) {
    for j in (0..n).rev() {
        x[j] /= u.at(j, j);
        let t = x[j];
        axpy(-t, &u.col(j)[..j], &mut x[..j]);
    }
}

/// Solve U' x = b.
pub fn utsolve(u: &M, n: usize, x: &mut [f64]) {
    for j in 0..n {
        let s = dot(&u.col(j)[..j], &x[..j]);
        x[j] = (x[j] - s) / u.at(j, j);
    }
}

/// The inverse of the leading n x n upper triangle.
pub fn uinverse(u: &M, n: usize, cancel: Cancel) -> Result<M, Error> {
    let (mut o, mut work) = (M::zeros(n, n), 0);
    for j in 0..n {
        if j % 16 == 0 {
            crate::poll(cancel)?;
        }
        every(&mut work, j * j / 2, cancel)?;
        let x = o.col_mut(j);
        x[j] = 1.0;
        for k in (0..=j).rev() {
            x[k] /= u.at(k, k);
            let t = x[k];
            axpy(-t, &u.col(k)[..k], &mut x[..k]);
        }
    }
    Ok(o)
}

/// Frobenius norm of the leading n x n upper triangle.
pub fn fro_upper(u: &M, n: usize) -> f64 {
    norm(&(0..n).map(|j| norm(&u.col(j)[..=j])).collect::<Vec<_>>())
}

/// x 2^e, correct also where 2^e itself is out of range.
pub fn ldexp(mut x: f64, mut e: i32) -> f64 {
    while e > 1000 {
        x *= 2f64.powi(1000);
        e -= 1000;
        if x == 0.0 || !x.is_finite() {
            return x;
        }
    }
    // (one rounding: go down in steps only while the value stays normal)
    while e < -1000 {
        let y = x * 2f64.powi(-900);
        if y == 0.0 {
            return y;
        }
        x = y;
        e += 900;
    }
    x * 2f64.powi(e)
}

/// The exponent e with 2^e <= |x| < 2^(e+1), for finite nonzero x.
pub fn ilogb(x: f64) -> i32 {
    let e = ((x.to_bits() >> 52) & 0x7ff) as i32;
    if e == 0 {
        return ilogb(x * 2f64.powi(64)) - 64;
    }
    e - 1023
}
