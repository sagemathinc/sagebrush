//! Band LU with partial pivoting. Adapted from LAPACK 3.2: dgbtf2.f, dgbtrs.f.
use crate::band::{BandMatrix, Norm};
use crate::error::*;
use crate::num::{columns, Det, Factor, Trans};

/// PA = LU of a square band matrix.
#[derive(Debug, Clone)]
pub struct BandLu {
    n: usize,
    kl: usize,
    /// superdiagonals of U
    kv: usize,
    a: Vec<f64>,
    piv: Vec<usize>,
    growth: f64,
}

/// A pivot that was raised: (row of B, column, amount added).
pub(crate) type Boost = (usize, usize, f64);

/// Raise pivots below `tol * scale[row]`, at most `max` of them.
pub(crate) struct Boosting<'a> {
    pub scale: &'a [f64],
    pub tol: f64,
    pub max: usize,
    pub done: Vec<Boost>,
}

impl BandLu {
    pub fn new(a: &BandMatrix, cancel: Cancel) -> Result<BandLu> {
        Self::factor(a, None, cancel)
    }

    pub(crate) fn factor(b: &BandMatrix, mut boost: Option<&mut Boosting>, cancel: Cancel) -> Result<BandLu> {
        if b.rows() != b.cols() {
            return Err(Error::Shape("the matrix isn't square"));
        }
        let (n, kl, ku) = (b.cols(), b.kl(), b.ku());
        let kv = kl + ku;
        let ld = kv + kl + 1;
        let mut a = zeros(size(ld, n)?)?;
        for j in 0..n {
            let (lo, c) = b.col(j);
            a[j * ld + kv + lo - j..][..c.len()].copy_from_slice(c);
        }
        let mut piv = filled(n, 0usize)?;
        // the original row at each place, needed only for boosting
        let mut perm: Vec<usize> = if boost.is_some() { filled(n, 0)? } else { Vec::new() };
        perm.iter_mut().enumerate().for_each(|(i, p)| *p = i);
        let mut t = Ticker::new(cancel);
        let mut ju = 0; // last column touched so far
        for j in 0..n {
            let km = kl.min(n - 1 - j);
            let (left, right) = a.split_at_mut((j + 1) * ld);
            let cj = &mut left[j * ld + kv..][..km + 1];
            let mut p = 0;
            for i in 1..=km {
                if cj[i].abs() > cj[p].abs() {
                    p = i;
                }
            }
            if let Some(bo) = boost.as_deref_mut() {
                let row = perm[j + p];
                if cj[p].abs() < bo.tol * bo.scale[row] || cj[p] == 0.0 {
                    if bo.done.len() >= bo.max {
                        return Err(Error::TooManyTinyPivots);
                    }
                    let s = if bo.scale[row] == 0.0 { 1.0 } else { bo.scale[row] };
                    let new = cj[p] + s.copysign(cj[p]);
                    bo.done.push((row, j, new - cj[p]));
                    cj[p] = new;
                }
                perm.swap(j, j + p);
            }
            if cj[p] == 0.0 {
                return Err(zero_pivot(&a, j));
            }
            piv[j] = j + p;
            ju = ju.max((j + ku + p).min(n - 1));
            t.tick(1 + (ju - j) * km)?;
            cj.swap(0, p);
            let d = cj[0];
            let l = &mut cj[1..];
            l.iter_mut().for_each(|v| *v /= d);
            // column c = j + 1 + k: row j sits at kv + j - c
            for (k, col) in right.chunks_exact_mut(ld).take(ju - j).enumerate() {
                let part = &mut col[kv - 1 - k..][..km + 1];
                part.swap(0, p);
                let f = part[0];
                if f != 0.0 {
                    for (y, m) in part[1..].iter_mut().zip(l.iter()) {
                        *y -= f * m;
                    }
                }
            }
        }
        fits(&a)?;
        let mut umax = 0.0f64;
        for j in 0..n {
            for v in &a[j * ld + kv.saturating_sub(j)..=j * ld + kv] {
                umax = umax.max(v.abs());
            }
        }
        let amax = b.norm(Norm::Max)?;
        let growth = if amax > 0.0 { umax / amax } else { 1.0 };
        Ok(BandLu { n, kl, kv, a, piv, growth })
    }

    /// max|U| / max|A| (1 for n = 0).
    pub fn growth(&self) -> f64 {
        self.growth
    }

    pub fn det(&self) -> Det {
        let mut d = Det::one();
        let ld = self.kv + self.kl + 1;
        for j in 0..self.n {
            d.mul(self.a[j * ld + self.kv]);
            if self.piv[j] != j {
                d.negate();
            }
        }
        d
    }

    pub(crate) fn solve_unchecked(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, kl, kv) = (self.n, self.kl, self.kv);
        let ld = kv + kl + 1;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            let lower = |j: usize| &self.a[j * ld + kv + 1..][..kl.min(n - 1 - j)];
            // rows j - k .. j of column j of U, without the diagonal
            let upper = |j: usize| {
                let k = kv.min(j);
                (k, &self.a[j * ld + kv - k..j * ld + kv], self.a[j * ld + kv])
            };
            match trans {
                Trans::No => {
                    for j in 0..n {
                        t.tick(kl + 1)?;
                        x.swap(j, self.piv[j]);
                        let f = x[j];
                        for (y, l) in x[j + 1..].iter_mut().zip(lower(j)) {
                            *y -= f * l;
                        }
                    }
                    for j in (0..n).rev() {
                        let (k, u, d) = upper(j);
                        t.tick(k + 1)?;
                        x[j] /= d;
                        let f = x[j];
                        for (y, u) in x[j - k..j].iter_mut().zip(u) {
                            *y -= f * u;
                        }
                    }
                }
                Trans::Yes => {
                    for j in 0..n {
                        let (k, u, d) = upper(j);
                        t.tick(k + 1)?;
                        let s: f64 = x[j - k..j].iter().zip(u).map(|(x, u)| x * u).sum();
                        x[j] = (x[j] - s) / d;
                    }
                    for j in (0..n).rev() {
                        t.tick(kl + 1)?;
                        let s: f64 = x[j + 1..].iter().zip(lower(j)).map(|(x, l)| x * l).sum();
                        x[j] -= s;
                        x.swap(j, self.piv[j]);
                    }
                }
            }
        }
        Ok(())
    }
}

impl Factor for BandLu {
    fn order(&self) -> usize {
        self.n
    }
    fn solve(&self, b: &mut [f64], trans: Trans, cancel: Cancel) -> Result<()> {
        columns(self.n, b)?;
        all_finite(b)?;
        self.solve_unchecked(b, trans, cancel)?;
        fits(b)
    }
}
