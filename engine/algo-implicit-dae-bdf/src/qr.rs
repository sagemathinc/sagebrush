//! Householder QR with column pivoting, for the index test at the start: a copy
//! from the pack nu.implicit-consistent-ic (same author), derived in SPEC.md,
//! "Linear algebra". Entries are at most about 1.

use crate::{poll, Cancel, Cancelled};

/// See SPEC.md, "Remaining norms".
const RESUM: f64 = 1.0 / 1048576.0;

/// 2-norm without overflow or harmful underflow.
pub(crate) fn norm2(v: &[f64]) -> f64 {
    let big = v.iter().fold(0.0f64, |m, x| if x.is_nan() { f64::NAN } else { m.max(x.abs()) });
    if v.iter().any(|x| x.is_nan()) {
        return f64::NAN;
    }
    if big == 0.0 || !big.is_finite() {
        return big;
    }
    let s: f64 = v.iter().map(|x| (x / big) * (x / big)).sum();
    big * s.sqrt()
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    // (eight partial sums: the same result everywhere, and the compiler can use vectors)
    let mut s = [0.0; 8];
    let (p, q) = (a.chunks_exact(8), b.chunks_exact(8));
    let rest: f64 = p.remainder().iter().zip(q.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in p.zip(q) {
        for k in 0..8 {
            s[k] += x[k] * y[k];
        }
    }
    s.iter().sum::<f64>() + rest
}

/// `a` (m by n, column-major) times the permutation = Q R.
pub(crate) struct Qr {
    m: usize,
    a: Vec<f64>,
    tau: Vec<f64>,
    pub(crate) rank: usize,
}

impl Qr {
    /// The factorisation stops, and that
    /// is the rank, when the largest remaining column is at most `tol`
    /// times the largest column of `a`.
    pub(crate) fn new(mut a: Vec<f64>, m: usize, n: usize, tol: f64, cancel: &Cancel) -> Result<Qr, Cancelled> {
        let kmax = m.min(n);
        let mut tau = vec![0.0; kmax];
        // squares of the norms of the remaining parts of the columns, and
        // the size at which each must be summed again (SPEC.md, "Remaining norms")
        let mut left_sq: Vec<f64> = (0..n).map(|j| norm2(&a[j * m..(j + 1) * m]).powi(2)).collect();
        let mut floor: Vec<f64> = left_sq.iter().map(|t| t * RESUM).collect();
        let first = left_sq.iter().fold(0.0f64, |x, &y| x.max(y)).sqrt();
        let mut rank = kmax;
        for k in 0..kmax {
            poll(cancel)?;
            let mut p = k;
            for j in k + 1..n {
                if left_sq[j] > left_sq[p] {
                    p = j;
                }
            }
            if p != k {
                let (l, r) = a.split_at_mut(p * m);
                l[k * m..(k + 1) * m].swap_with_slice(&mut r[..m]);
                left_sq.swap(k, p);
                floor.swap(k, p);
            }
            let (left, right) = a.split_at_mut((k + 1) * m);
            let v = &mut left[k * m + k..];
            let alpha = norm2(v);
            if !(alpha > tol * first) {
                rank = k;
                break;
            }
            if alpha == 0.0 {
                continue;
            }
            // v = x + sign(x0) |x| e0, scaled so that v0 = 1
            let beta = if v[0] > 0.0 { -alpha } else { alpha };
            let v0 = v[0] - beta;
            for x in v[1..].iter_mut() {
                *x /= v0;
            }
            tau[k] = -v0 / beta;
            v[0] = beta;
            for (jj, c) in right.chunks_exact_mut(m).enumerate() {
                let c = &mut c[k..];
                let s = tau[k] * (c[0] + dot(&v[1..], &c[1..]));
                c[0] -= s;
                for (x, y) in c[1..].iter_mut().zip(&v[1..]) {
                    *x -= s * y;
                }
                let j = k + 1 + jj;
                left_sq[j] -= c[0] * c[0];
                if left_sq[j] < floor[j] {
                    left_sq[j] = c[1..].iter().map(|x| x * x).sum();
                    floor[j] = left_sq[j] * RESUM;
                }
            }
        }
        Ok(Qr { m, a, tau, rank })
    }

    /// |R_rr| / |R_11|, the size of the smallest pivot kept (1 at rank 0).
    pub(crate) fn last_pivot(&self) -> f64 {
        let r = |k: usize| self.a[k * self.m + k].abs();
        if self.rank == 0 { 1.0 } else { r(self.rank - 1) / r(0) }
    }

    fn reflect(&self, k: usize, x: &mut [f64]) {
        let v = &self.a[k * self.m + k + 1..(k + 1) * self.m];
        let s = self.tau[k] * (x[k] + dot(v, &x[k + 1..]));
        x[k] -= s;
        for (y, w) in x[k + 1..].iter_mut().zip(v) {
            *y -= s * w;
        }
    }
    /// x := Q x (the first `rank` reflections)
    pub(crate) fn q(&self, x: &mut [f64]) {
        for k in (0..self.rank).rev() {
            self.reflect(k, x);
        }
    }
}
