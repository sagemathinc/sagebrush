//! Householder QR with column pivoting, and the least squares solution of
//! least 2-norm by a second QR when the rank is not full. The formulas are
//! derived in SPEC.md, "Linear algebra". Entries are at most about 1 (the
//! callers scale the rows), so squares don't overflow.

/// Asked at least every 50 ms or so whether to give up; true ends the call with [`Stopped`].
pub(crate) type Cancel<'a> = dyn FnMut() -> bool + 'a;

/// The caller asked to stop.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Stopped;

pub(crate) fn poll(cancel: &mut Cancel) -> Result<(), Stopped> {
    if cancel() { Err(Stopped) } else { Ok(()) }
}

/// Entries of a matrix that are gone through between two polls, at most (a few ms).
const POLL_ENTRIES: usize = 1 << 20;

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
    n: usize,
    a: Vec<f64>,
    tau: Vec<f64>,
    perm: Vec<usize>,
    pub(crate) rank: usize,
}

impl Qr {
    /// With column pivoting; the factorisation stops, and that
    /// is the rank, when the largest remaining column is at most `tol`
    /// times the largest column of `a`.
    pub(crate) fn new(a: Vec<f64>, m: usize, n: usize, tol: f64, cancel: &mut Cancel) -> Result<Qr, Stopped> {
        Qr::with(a, m, n, tol, true, cancel)
    }

    fn with(mut a: Vec<f64>, m: usize, n: usize, tol: f64, pivot: bool, cancel: &mut Cancel) -> Result<Qr, Stopped> {
        let kmax = m.min(n);
        let mut tau = vec![0.0; kmax];
        let mut perm: Vec<usize> = (0..n).collect();
        // squares of the norms of the remaining parts of the columns, and
        // the size at which each must be summed again (SPEC.md, "Remaining norms")
        let mut left_sq: Vec<f64> = (0..n).map(|j| norm2(&a[j * m..(j + 1) * m])).map(|x| x * x).collect();
        let mut floor: Vec<f64> = left_sq.iter().map(|t| t * RESUM).collect();
        let first = left_sq.iter().fold(0.0f64, |x, &y| x.max(y)).sqrt();
        let mut rank = kmax;
        for k in 0..kmax {
            poll(cancel)?;
            let mut entries = 0;
            if pivot {
                let mut p = k;
                for j in k + 1..n {
                    if left_sq[j] > left_sq[p] {
                        p = j;
                    }
                }
                if p != k {
                    let (l, r) = a.split_at_mut(p * m);
                    l[k * m..(k + 1) * m].swap_with_slice(&mut r[..m]);
                    perm.swap(k, p);
                    left_sq.swap(k, p);
                    floor.swap(k, p);
                }
            }
            let (left, right) = a.split_at_mut((k + 1) * m);
            let v = &mut left[k * m + k..];
            let alpha = norm2(v);
            if pivot && !(alpha > tol * first) {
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
                entries += c.len();
                if entries > POLL_ENTRIES {
                    entries = 0;
                    poll(cancel)?;
                }
                let s = tau[k] * (c[0] + dot(&v[1..], &c[1..]));
                c[0] -= s;
                for (x, y) in c[1..].iter_mut().zip(&v[1..]) {
                    *x -= s * y;
                }
                if pivot {
                    let j = k + 1 + jj;
                    left_sq[j] -= c[0] * c[0];
                    if left_sq[j] < floor[j] {
                        left_sq[j] = c[1..].iter().map(|x| x * x).sum();
                        floor[j] = left_sq[j] * RESUM;
                    }
                }
            }
        }
        Ok(Qr { m, n, a, tau, perm, rank })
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
    /// x := Q^T x
    pub(crate) fn qt(&self, x: &mut [f64]) {
        for k in 0..self.rank {
            self.reflect(k, x);
        }
    }

    /// `self` factors A^T, with A of size n by m. Returns the u of least
    /// 2-norm among those minimising |A u - b|, and |A u|.
    pub(crate) fn min_norm(&self, b: &[f64], cancel: &mut Cancel) -> Result<(Vec<f64>, f64), Stopped> {
        let (m, n, r) = (self.m, self.n, self.rank);
        let mut c: Vec<f64> = self.perm.iter().map(|&p| b[p]).collect();
        let mut u = vec![0.0; m];
        if r == 0 {
            return Ok((u, 0.0));
        }
        let au;
        if r == n {
            // R^T v = c
            for i in 0..n {
                let col = &self.a[i * m..i * m + i + 1];
                let s = dot(&col[..i], &c[..i]);
                c[i] = (c[i] - s) / col[i];
            }
            u[..n].copy_from_slice(&c);
            au = norm2(b);
        } else {
            // L v ~ c, L = [R11 R12]^T, n by r, of full rank
            let mut l = vec![0.0; n * r];
            for i in 0..n {
                for j in 0..r.min(i + 1) {
                    l[j * n + i] = self.a[i * m + j];
                }
            }
            let f = Qr::with(l, n, r, 0.0, false, cancel)?;
            f.qt(&mut c);
            au = norm2(&c[..r]);
            for i in (0..r).rev() {
                let s: f64 = (i + 1..r).map(|j| f.a[j * n + i] * c[j]).sum();
                let d = f.a[i * n + i];
                c[i] = if d == 0.0 { 0.0 } else { (c[i] - s) / d };
            }
            u[..r].copy_from_slice(&c[..r]);
        }
        self.q(&mut u);
        Ok((u, au))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// B P = Q R, and every pivot is within 1e-3 of the largest remaining
    /// column (all of them summed afresh from R), on 300 matrices whose
    /// columns nearly agree at scales down to 1e-12.
    #[test]
    fn pivots_are_the_largest_remaining_columns() {
        let mut s = 1u64;
        let mut u = || {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s >> 11) as f64 / (1u64 << 52) as f64 - 1.0
        };
        let mut full = 0;
        for case in 0..300usize {
            let n = 2 + case % 30;
            let m = n + case % 7;
            let base: Vec<f64> = (0..m).map(|_| u()).collect();
            let mut b = vec![0.0; m * n];
            for j in 0..n {
                let e = 10f64.powi(-((j * case) as i32 % 13));
                for i in 0..m {
                    b[j * m + i] = base[i] + e * u();
                }
            }
            let f = Qr::new(b.clone(), m, n, 1e-14, &mut || false).unwrap();
            full += (f.rank == n) as usize;
            for k in 0..f.rank {
                let fresh = |j: usize| norm2(&(k..=j.min(f.rank - 1)).map(|i| f.a[j * m + i]).collect::<Vec<_>>());
                let big = (k..n).map(fresh).fold(0.0, f64::max);
                assert!(f.a[k * m + k].abs() >= big * (1.0 - 1e-3), "case {case} step {k}");
            }
            for j in 0..n {
                let mut x = vec![0.0; m];
                for i in 0..=j.min(f.rank - 1) {
                    x[i] = f.a[j * m + i];
                }
                f.q(&mut x);
                for i in 0..m {
                    assert!((x[i] - b[f.perm[j] * m + i]).abs() < 1e-12, "case {case}");
                }
            }
        }
        assert!(full > 250, "{full}");
    }
}
