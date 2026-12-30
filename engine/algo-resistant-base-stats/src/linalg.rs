//! Householder QR with column pivoting, and Cholesky with diagonal pivoting.  Matrices are column-major.

use crate::dd::{exponent, ldexp, max_abs};
use crate::{filled, Cancel, Error};

pub(crate) const EPS: f64 = f64::EPSILON;

pub(crate) fn norm2(x: &[f64]) -> f64 {
    let top = max_abs(x);
    if top == 0.0 || !top.is_finite() {
        return top;
    }
    if top > 1e-140 && top < 1e140 {
        return x.iter().map(|v| v * v).sum::<f64>().sqrt();
    }
    let k = exponent(top);
    ldexp(x.iter().map(|&v| ldexp(v, -k)).map(|v| v * v).sum::<f64>().sqrt(), k)
}

pub(crate) fn dot(a: &[f64], b: &[f64]) -> f64 {
    let mut s = [0.0f64; 4];
    let (p, q) = (a.chunks_exact(4), b.chunks_exact(4));
    let rest: f64 = p.remainder().iter().zip(q.remainder()).map(|(x, y)| x * y).sum();
    for (x, y) in p.zip(q) {
        for k in 0..4 {
            s[k] += x[k] * y[k];
        }
    }
    s.iter().sum::<f64>() + rest
}

/// A P = Q R with |R_11| >= |R_22| >= ...; the factorization stops at the rank.
pub(crate) struct Qr {
    m: usize,
    a: Vec<f64>,
    tau: Vec<f64>,
    /// The column of A at each place.
    pub perm: Vec<usize>,
    pub rank: usize,
    /// After `level`: row i of R11 is stored over 2^level[i].
    level: Vec<i32>,
}

/// `solve` starts from numbers up to about 2^700: room for growth above, and for far smaller ones below.
const START: i32 = 700;

impl Qr {
    /// Columns whose remaining part is at most `tol` times the largest first column are taken as dependent.
    pub fn new(mut a: Vec<f64>, m: usize, n: usize, tol: f64, cancel: Cancel) -> Result<Qr, Error> {
        let mut perm: Vec<usize> = (0..n).collect();
        let mut tau = Vec::new();
        let mut first = 0.0;
        let mut rank = 0;
        let mut done = 0;
        while rank < m.min(n) {
            cancel.check()?;
            let k = rank;
            let (mut best, mut at) = (-1.0, k);
            for j in k..n {
                cancel.after(&mut done, m)?;
                let v = norm2(&a[j * m + k..(j + 1) * m]);
                if v > best {
                    (best, at) = (v, j);
                }
            }
            if k == 0 {
                first = best;
            }
            if !(best > tol * first) || best == 0.0 {
                break;
            }
            if at != k {
                perm.swap(at, k);
                for i in 0..m {
                    a.swap(at * m + i, k * m + i);
                }
            }
            let (head, tail) = a.split_at_mut((k + 1) * m);
            let v = &mut head[k * m + k..];
            let alpha = v[0];
            let beta = if alpha > 0.0 { -best } else { best };
            let t = (beta - alpha) / beta;
            let d = alpha - beta;
            v[1..].iter_mut().for_each(|x| *x /= d);
            v[0] = beta;
            for c in tail.chunks_exact_mut(m) {
                cancel.after(&mut done, m)?;
                reflect(&v[1..], t, &mut c[k..]);
            }
            tau.push(t);
            rank += 1;
        }
        Ok(Qr { m, a, tau, perm, rank, level: Vec::new() })
    }

    fn v(&self, k: usize) -> &[f64] {
        &self.a[k * self.m + k + 1..(k + 1) * self.m]
    }

    /// y := Q' y.
    pub fn qt(&self, y: &mut [f64]) {
        for k in 0..self.rank {
            reflect(self.v(k), self.tau[k], &mut y[k..]);
        }
    }

    /// y := Q y.
    pub fn q(&self, y: &mut [f64]) {
        for k in (0..self.rank).rev() {
            reflect(self.v(k), self.tau[k], &mut y[k..]);
        }
    }

    fn r(&self, i: usize, j: usize) -> f64 {
        self.a[j * self.m + i]
    }

    /// Divides each row of R11 by the power of 2 of its diagonal element, its largest: for `solve`.
    pub fn level(&mut self) {
        self.level = (0..self.rank).map(|i| exponent(self.r(i, i))).collect();
        for j in 0..self.rank {
            for i in 0..=j {
                self.a[j * self.m + i] = ldexp(self.a[j * self.m + i], -self.level[i]);
            }
        }
    }

    /// Solves R11 z = y after `level`, R11 the leading rank by rank part; of y the elements from `end` on are 0.  Leaves
    /// z 2^-k in y and returns k: rows of any sizes then cause no overflow on the way.
    pub fn solve(&self, y: &mut [f64], end: usize) -> i32 {
        let sizes = y[..end].iter().zip(&self.level).filter(|(v, _)| **v != 0.0).map(|(&v, e)| exponent(v) - e);
        let k = sizes.max().unwrap_or(0) - START;
        y[..end].iter_mut().zip(&self.level).for_each(|(v, e)| *v = ldexp(*v, -e - k));
        for i in (0..end).rev() {
            y[i] /= self.r(i, i);
            for l in 0..i {
                y[l] -= self.r(l, i) * y[i];
            }
        }
        k
    }

    /// Solves R11' z = y in place.
    pub fn solve_transposed(&self, y: &mut [f64]) {
        for i in 0..self.rank {
            let s: f64 = (0..i).map(|l| self.r(l, i) * y[l]).sum();
            y[i] = (y[i] - s) / self.r(i, i);
        }
    }

    /// Column j of R, its first `rank` entries, times y.
    pub fn r_column_dot(&self, j: usize, y: &[f64]) -> (f64, f64) {
        (0..self.rank).fold((0.0, 0.0), |(s, t), l| (s + self.r(l, j) * y[l], t + (self.r(l, j) * y[l]).abs()))
    }
}

fn reflect(v: &[f64], tau: f64, y: &mut [f64]) {
    let (y0, rest) = y.split_at_mut(1);
    let w = tau * (y0[0] + dot(v, rest));
    y0[0] -= w;
    rest.iter_mut().zip(v).for_each(|(y, v)| *y -= w * v);
}

/// P C P' = L L' for a symmetric positive semidefinite C, after an exact scaling of its diagonal to [1/2, 2):
/// C = T T' with T_{perm(i), j} = d_{perm(i)} L_ij.
pub(crate) struct Cholesky {
    pub m: usize,
    /// m by rank, lower trapezoidal.
    pub l: Vec<f64>,
    pub perm: Vec<usize>,
    pub d: Vec<f64>,
    pub rank: usize,
}

impl Cholesky {
    pub fn new(c: &[f64], m: usize, cancel: Cancel) -> Result<Cholesky, Error> {
        let mut d = vec![1.0; m];
        for i in 0..m {
            let v = c[i * m + i];
            if v < 0.0 {
                return Err(Error::NotSemidefinite);
            }
            // (2^k with v 4^-k in [1/2, 2))
            d[i] = ldexp(1.0, exponent(v).div_euclid(2));
        }
        let mut a = filled(0.0, m, m, "the covariance matrix is too large")?;
        let mut done = 0;
        for j in 0..m {
            cancel.after(&mut done, m)?;
            for i in 0..m {
                let (p, q) = (c[j * m + i], c[i * m + j]);
                let s = |v: f64| v / d[i] / d[j];
                if !((s(p) - s(q)).abs() <= 8.0 * EPS) {
                    return Err(Error::NotSemidefinite);
                }
                a[j * m + i] = s(p) / 2.0 + s(q) / 2.0;
            }
        }
        let tol = m as f64 * EPS * 2.0;
        let mut perm: Vec<usize> = (0..m).collect();
        let mut rank = 0;
        while rank < m {
            cancel.check()?;
            let k = rank;
            let (mut best, mut at) = (f64::NEG_INFINITY, k);
            for j in k..m {
                if a[j * m + j] > best {
                    (best, at) = (a[j * m + j], j);
                }
            }
            if best <= tol {
                break;
            }
            if at != k {
                perm.swap(at, k);
                for i in 0..m {
                    a.swap(k * m + i, at * m + i);
                }
                for j in 0..m {
                    a.swap(j * m + k, j * m + at);
                }
            }
            let p = best.sqrt();
            a[k * m + k] = p;
            a[k * m + k + 1..(k + 1) * m].iter_mut().for_each(|v| *v /= p);
            let (head, tail) = a.split_at_mut((k + 1) * m);
            let l = &head[k * m..];
            for (o, col) in tail.chunks_exact_mut(m).enumerate() {
                let j = k + 1 + o;
                cancel.after(&mut done, m)?;
                // (the whole trailing square, for the swaps above read both halves)
                col[k + 1..].iter_mut().zip(&l[k + 1..]).for_each(|(v, u)| *v -= u * l[j]);
            }
            rank += 1;
        }
        // (what is left must vanish)
        for j in rank..m {
            if a[j * m + rank..(j + 1) * m].iter().any(|v| v.abs() > 4.0 * tol) {
                return Err(Error::NotSemidefinite);
            }
        }
        for j in 0..rank {
            a[j * m..j * m + j].iter_mut().for_each(|v| *v = 0.0);
        }
        a.truncate(m * rank);
        Ok(Cholesky { m, l: a, perm, d, rank })
    }

    /// y := (P'L)^-1 y, when the rank is m: T^-1 of what y was before its rows were divided by d.
    pub fn whiten(&self, y: &mut [f64]) {
        let mut z: Vec<f64> = self.perm.iter().map(|&i| y[i]).collect();
        for j in 0..self.m {
            z[j] /= self.l[j * self.m + j];
            let t = z[j];
            z[j + 1..].iter_mut().zip(&self.l[j * self.m + j + 1..(j + 1) * self.m]).for_each(|(v, l)| *v -= t * l);
        }
        y.copy_from_slice(&z);
    }
}
