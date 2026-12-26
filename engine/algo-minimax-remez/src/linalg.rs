//! Small dense symmetric eigenproblems: cyclic Jacobi, first in doubles, then
//! in double-double from that start.

use crate::dd::Dd;
use crate::{Error, Ticker};
use std::ops::{Add, Div, Mul, Neg, Sub};

/// What the Jacobi rotation needs from its number type.
pub trait Real:
    Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> + Neg<Output = Self>
{
    const EPS: f64;
    fn of(x: f64) -> Self;
    fn hi(self) -> f64;
    fn root(self) -> Self;
}

impl Real for f64 {
    const EPS: f64 = 1.0e-17;
    fn of(x: f64) -> f64 {
        x
    }
    fn hi(self) -> f64 {
        self
    }
    fn root(self) -> f64 {
        self.sqrt()
    }
}

impl Real for Dd {
    const EPS: f64 = 1.0e-33;
    fn of(x: f64) -> Dd {
        Dd::from(x)
    }
    fn hi(self) -> f64 {
        self.hi
    }
    fn root(self) -> Dd {
        self.sqrt()
    }
}

/// Dense matrix, row by row.
#[derive(Clone, Debug)]
pub struct Mat<T> {
    pub rows: usize,
    pub cols: usize,
    pub v: Vec<T>,
}

impl<T: Real> Mat<T> {
    pub fn zeros(rows: usize, cols: usize) -> Mat<T> {
        Mat { rows, cols, v: vec![T::of(0.0); rows * cols] }
    }
    #[inline(always)]
    pub fn at(&self, i: usize, j: usize) -> T {
        self.v[i * self.cols + j]
    }
    #[inline(always)]
    pub fn set(&mut self, i: usize, j: usize, x: T) {
        self.v[i * self.cols + j] = x;
    }
}

/// Rotate until the off-diagonal part is negligible; `a` ends (nearly) diagonal and
/// the columns of `vecs` are multiplied by the same rotations.
fn jacobi<T: Real>(a: &mut Mat<T>, vecs: &mut Mat<T>, ticks: &Ticker) -> Result<(), Error> {
    let n = a.rows;
    let norm = a.v.iter().map(|x| x.hi().abs()).fold(0.0, f64::max);
    if !(norm > 0.0) || !norm.is_finite() {
        return Ok(());
    }
    for _sweep in 0..30 {
        let mut rotated = false;
        for p in 0..n {
            ticks.tick(n)?;
            for q in p + 1..n {
                let apq = a.at(p, q);
                if apq.hi().abs() <= T::EPS * norm {
                    continue;
                }
                rotated = true;
                ticks.tick(12 * n)?;
                let theta = (a.at(q, q) - a.at(p, p)) / (apq + apq);
                let one = T::of(1.0);
                let t = if theta.hi().abs() > 1e100 {
                    one / (theta + theta)
                } else {
                    let r = (theta * theta + one).root();
                    if theta.hi() < 0.0 {
                        -(one / (r - theta))
                    } else {
                        one / (r + theta)
                    }
                };
                let c = one / (t * t + one).root();
                let s = t * c;
                for i in 0..n {
                    let (x, y) = (a.at(i, p), a.at(i, q));
                    a.set(i, p, c * x - s * y);
                    a.set(i, q, s * x + c * y);
                }
                for i in 0..n {
                    let (x, y) = (a.at(p, i), a.at(q, i));
                    a.set(p, i, c * x - s * y);
                    a.set(q, i, s * x + c * y);
                }
                a.set(p, q, T::of(0.0));
                a.set(q, p, T::of(0.0));
                for i in 0..vecs.rows {
                    let (x, y) = (vecs.at(i, p), vecs.at(i, q));
                    vecs.set(i, p, c * x - s * y);
                    vecs.set(i, q, s * x + c * y);
                }
            }
        }
        if !rotated {
            break;
        }
    }
    Ok(())
}

/// Make the columns orthonormal (modified Gram-Schmidt, twice). False if a column is
/// (numerically) dependent on the others.
pub fn orthonormalize(q: &mut Mat<Dd>, ticks: &Ticker) -> Result<bool, Error> {
    // work on rows of the transpose, for locality
    let (n, r) = (q.cols, q.rows);
    let mut c: Vec<Vec<Dd>> = (0..n).map(|j| (0..r).map(|i| q.at(i, j)).collect()).collect();
    for j in 0..n {
        let (done, rest) = c.split_at_mut(j);
        let v = &mut rest[0];
        let before = dot(v, v).sqrt();
        if !(before.hi > 0.0) || !before.hi.is_finite() {
            return Ok(false);
        }
        for _ in 0..2 {
            for d in done.iter() {
                ticks.tick(2 * r)?;
                let s = dot(d, v);
                for (x, y) in v.iter_mut().zip(d) {
                    *x = *x - s * *y;
                }
            }
        }
        let norm = dot(v, v).sqrt();
        if !(norm.hi > 1e-26 * before.hi) {
            return Ok(false);
        }
        for x in v.iter_mut() {
            *x = *x / norm;
        }
    }
    for (j, col) in c.iter().enumerate() {
        for (i, x) in col.iter().enumerate() {
            q.set(i, j, *x);
        }
    }
    Ok(true)
}

pub fn dot(a: &[Dd], b: &[Dd]) -> Dd {
    a.iter().zip(b).fold(Dd::ZERO, |s, (x, y)| s + *x * *y)
}

/// Eigenvalues and an orthonormal matrix of eigenvectors (columns) of a symmetric matrix.
pub fn eigen(a: &Mat<Dd>, ticks: &Ticker) -> Result<(Vec<Dd>, Mat<Dd>), Error> {
    let n = a.rows;
    let mut d = Mat { rows: n, cols: n, v: a.v.iter().map(|x| x.hi).collect::<Vec<f64>>() };
    let mut v = Mat::<f64>::zeros(n, n);
    for i in 0..n {
        v.set(i, i, 1.0);
    }
    jacobi(&mut d, &mut v, ticks)?;
    let mut v = Mat { rows: n, cols: n, v: v.v.iter().map(|x| Dd::from(*x)).collect::<Vec<Dd>>() };
    let mut work = a.clone();
    if orthonormalize(&mut v, ticks)? {
        let mut av = Mat::<Dd>::zeros(n, n);
        for i in 0..n {
            for j in 0..n {
                ticks.tick(n)?;
                av.set(i, j, (0..n).fold(Dd::ZERO, |s, l| s + a.at(i, l) * v.at(l, j)));
            }
        }
        for i in 0..n {
            for j in i..n {
                ticks.tick(n)?;
                let x = (0..n).fold(Dd::ZERO, |s, l| s + v.at(l, i) * av.at(l, j));
                work.set(i, j, x);
                work.set(j, i, x);
            }
        }
    } else {
        v = Mat::zeros(n, n);
        for i in 0..n {
            v.set(i, i, Dd::ONE);
        }
    }
    jacobi(&mut work, &mut v, ticks)?;
    Ok(((0..n).map(|i| work.at(i, i)).collect(), v))
}
