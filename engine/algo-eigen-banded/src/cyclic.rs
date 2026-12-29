//! Periodic band systems.
use crate::band::BandMatrix;
use crate::bordered::{BorderedLu, BorderedMatrix};
use crate::error::*;
use crate::lu::BandLu;
use crate::num::{columns, rcond_with, scale_in, scale_out, scaling, Factor, LinOp, Trans};

/// Order n; row i has `a[i (kl+ku+1) + kl + k]` in column (i + k) mod n for -kl <= k <= ku, summed where columns coincide.
#[derive(Debug, Clone, PartialEq)]
pub struct CyclicBand {
    n: usize,
    kl: usize,
    ku: usize,
    a: Vec<f64>,
}

impl CyclicBand {
    pub fn new(n: usize, kl: usize, ku: usize, a: Vec<f64>) -> Result<CyclicBand> {
        let w = kl.checked_add(ku).and_then(|s| s.checked_add(1)).ok_or(Error::TooLarge)?;
        if a.len() != size(n, w)? {
            return Err(Error::Shape("n rows of kl + ku + 1 coefficients are needed"));
        }
        all_finite(&a)?;
        if w <= n {
            return Ok(CyclicBand { n, kl, ku, a });
        }
        // several coefficients share a column: add them, so that later code sees each place once
        let mut s = zeros(size(n, n)?)?;
        for i in 0..n {
            for k in 0..w {
                // (i + k - kl) mod n - i, the new offset 0..n
                s[i * n + (k + n - kl % n) % n] += a[i * w + k];
            }
        }
        fits(&s)?;
        Ok(CyclicBand { n, kl: 0, ku: n.saturating_sub(1), a: s })
    }
    /// Row i: a[i] x[i-1] + b[i] x[i] + c[i] x[i+1], indices modulo n.
    pub fn tridiagonal(a: &[f64], b: &[f64], c: &[f64]) -> Result<CyclicBand> {
        if a.len() != b.len() || c.len() != b.len() {
            return Err(Error::Shape("three vectors of length n are needed"));
        }
        let mut v = zeros(size(b.len(), 3)?)?;
        for (i, r) in v.chunks_exact_mut(3).enumerate() {
            r.copy_from_slice(&[a[i], b[i], c[i]]);
        }
        CyclicBand::new(b.len(), 1, 1, v)
    }
    #[inline]
    fn row(&self, i: usize) -> impl Iterator<Item = (usize, f64)> + '_ {
        let (n, w) = (self.n, self.kl + self.ku + 1);
        // kl < n here
        self.a[i * w..(i + 1) * w].iter().enumerate().map(move |(k, &v)| ((i + k + n - self.kl) % n, v))
    }
}

impl LinOp for CyclicBand {
    fn order(&self) -> usize {
        self.n
    }
    fn entries(&self, f: &mut dyn FnMut(usize, usize, f64), stop: &mut dyn FnMut(usize) -> Result<()>) -> Result<()> {
        for i in 0..self.n {
            stop(self.kl + self.ku + 1)?;
            self.row(i).for_each(|(j, v)| f(i, j, v));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CyclicMethod {
    /// Reorder to an ordinary band matrix of twice the width: as stable as band LU.
    Folded,
    /// The last max(kl, ku) unknowns as border, with a checked small matrix; slower than `Folded` for tridiagonal.
    /// It refuses a good matrix whose leading band block is ill conditioned (`Growth`, `SmallMatrix`, ...); use `Folded` then.
    Bordered,
}

#[derive(Debug, Clone)]
enum Inner {
    Folded(BandLu),
    Bordered(BorderedLu),
}

/// Factorization of a cyclic band matrix.
#[derive(Debug, Clone)]
pub struct CyclicLu {
    n: usize,
    r: Vec<f64>,
    c: Vec<f64>,
    inner: Inner,
    rcond: f64,
}

/// The place of index i in the order 0, n-1, 1, n-2, ...
#[inline]
fn fold(i: usize, n: usize) -> usize {
    if 2 * i < n {
        2 * i
    } else {
        2 * (n - 1 - i) + 1
    }
}

impl CyclicLu {
    pub fn new(a: &CyclicBand, method: CyclicMethod, cancel: Cancel) -> Result<CyclicLu> {
        let n = a.n;
        let w = a.kl + a.ku + 1;
        let mut t = Ticker::new(cancel);
        let (r, c) = scaling(a, &mut t)?;
        let k = a.kl.max(a.ku).min(n);
        let mut sums = zeros(n)?;
        for i in 0..n {
            t.tick(w)?;
            for (j, v) in a.row(i) {
                sums[j] += (v * r[i] * c[j]).abs();
            }
        }
        let anorm = sums.iter().fold(0.0, |m: f64, v| m.max(*v));
        let inner = match method {
            CyclicMethod::Folded => {
                let k2 = k.saturating_mul(2);
                let mut b = BandMatrix::zeros(n, n, k2, k2)?;
                for i in 0..n {
                    t.tick(w)?;
                    for (j, v) in a.row(i) {
                        b.set(fold(i, n), fold(j, n), v * r[i] * c[j])?;
                    }
                }
                let lu = BandLu::new(&b, cancel)?;
                Inner::Folded(lu)
            }
            CyclicMethod::Bordered => {
                let m = n - k;
                let mut b = BandMatrix::zeros(m, m, a.kl, a.ku)?;
                let (mut e, mut f, mut g) = (zeros(size(m, k)?)?, zeros(size(m, k)?)?, zeros(size(k, k)?)?);
                for i in 0..n {
                    t.tick(w)?;
                    for (j, v) in a.row(i) {
                        let v = v * r[i] * c[j];
                        match (i < m, j < m) {
                            // outside the band only when the wrapped part reaches back into B
                            (true, true) if i <= j + b.kl() && j <= i + b.ku() => b.set(i, j, v)?,
                            (true, true) if v == 0.0 => {}
                            (true, true) => {
                                return Err(Error::Shape("too small an order for the bordered method, use Folded"))
                            }
                            (true, false) => e[(j - m) * m + i] = v,
                            (false, true) => f[(i - m) * m + j] = v,
                            (false, false) => g[(j - m) * k + i - m] = v,
                        }
                    }
                }
                Inner::Bordered(BorderedLu::new(&BorderedMatrix::new(b, k, e, f, g)?, cancel)?)
            }
        };
        let rcond = {
            let f: &dyn Factor = match &inner {
                Inner::Folded(f) => f,
                Inner::Bordered(f) => f,
            };
            rcond_with(n, anorm, Trans::No, &|x, t| f.solve(x, t, cancel))?
        };
        if rcond < 2.0 * w as f64 * f64::EPSILON {
            return Err(Error::IllConditioned { rcond });
        }
        Ok(CyclicLu { n, r, c, inner, rcond })
    }

    /// Estimated reciprocal condition number (1-norm) of the scaled matrix.
    pub fn rcond(&self) -> f64 {
        self.rcond
    }
}

impl Factor for CyclicLu {
    fn order(&self) -> usize {
        self.n
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let n = self.n;
        columns(n, b)?;
        all_finite(b)?;
        let (pre, post) = if trans == Trans::No { (&self.r, &self.c) } else { (&self.c, &self.r) };
        let mut y = zeros(n)?;
        for x in b.chunks_exact_mut(n.max(1)) {
            let k = scale_in(x, |i| pre[i], 0);
            match &self.inner {
                Inner::Folded(lu) => {
                    (0..n).for_each(|i| y[fold(i, n)] = x[i]);
                    lu.solve(&mut y, trans, cancel)?;
                    (0..n).for_each(|i| x[i] = y[fold(i, n)]);
                }
                Inner::Bordered(lu) => lu.solve(x, trans, cancel)?,
            }
            scale_out(x, |i| post[i], k);
        }
        fits(b)
    }
}
