//! Band Cholesky, lower storage. The factorization is adapted from LAPACK 3.3.1 dpbtf2.f.
use crate::band::SymBand;
use crate::error::*;
use crate::num::{columns, two_sum, Det, Factor, Trans};

/// A = L L' of a symmetric positive definite band matrix.
#[derive(Debug, Clone)]
pub struct BandChol {
    l: SymBand,
}

impl BandChol {
    pub fn new(a: &SymBand, cancel: Cancel) -> Result<BandChol> {
        let (n, w) = (a.n, a.w);
        let ld = w + 1;
        let mut l = SymBand { n, w, a: copied(&a.a)? };
        let mut t = Ticker::new(cancel);
        for j in 0..n {
            let km = w.min(n - 1 - j);
            t.tick(1 + km * km)?;
            let (left, right) = l.a.split_at_mut((j + 1) * ld);
            let c = &mut left[j * ld..][..km + 1];
            if !(c[0] > 0.0) {
                return Err(Error::NotPositiveDefinite { index: j });
            }
            c[0] = c[0].sqrt();
            let d = c[0];
            c[1..].iter_mut().for_each(|v| *v /= d);
            for k in 1..=km {
                let f = c[k];
                if f != 0.0 {
                    for (y, x) in right[(k - 1) * ld..].iter_mut().zip(&c[k..]) {
                        *y -= f * x;
                    }
                }
            }
        }
        fits(&l.a)?;
        Ok(BandChol { l })
    }

    /// The factor L.
    pub fn factor(&self) -> &SymBand {
        &self.l
    }

    /// ln det A.
    pub fn logdet(&self) -> f64 {
        let mut d = Det::one();
        for c in self.l.a.chunks_exact(self.l.w + 1) {
            d.mul(c[0]);
        }
        2.0 * d.ln_abs()
    }

    /// The entries of A^-1 inside the band of A (SPEC.md: Hutchinson and de Hoog's recursion).
    pub fn inverse_band(&self, cancel: Cancel) -> Result<SymBand> {
        let (n, w) = (self.l.n, self.l.w);
        let ld = w + 1;
        let mut z = SymBand::zeros(n, w)?;
        let mut m = zeros(ld)?;
        let mut t = Ticker::new(cancel);
        for j in (0..n).rev() {
            let km = w.min(n - 1 - j);
            t.tick(1 + km * km)?;
            let c = &self.l.a[j * ld..][..km + 1];
            for k in 1..=km {
                m[k] = c[k] / c[0];
            }
            // Z[j+i, j] = -sum_k Z[j+i, j+k] m[k]
            for i in 1..=km {
                let mut s = 0.0;
                for k in 1..=km {
                    let (hi, lo) = (i.max(k), i.min(k));
                    s += z.a[(j + lo) * ld + hi - lo] * m[k];
                }
                z.a[j * ld + i] = -s;
            }
            let s: f64 = (1..=km).map(|k| m[k] * z.a[j * ld + k]).sum();
            z.a[j * ld] = 1.0 / c[0] / c[0] - s;
        }
        fits(&z.a)?;
        Ok(z)
    }

    /// The trace of A^-1.
    pub fn trace_inverse(&self, cancel: Cancel) -> Result<f64> {
        let z = self.inverse_band(cancel)?;
        let s = sum2(z.a.iter().step_by(z.w + 1));
        fits(&[s])?;
        Ok(s)
    }
}

/// A sum with its rounding errors added back.
pub(crate) fn sum2<'a>(x: impl Iterator<Item = &'a f64>) -> f64 {
    let (mut s, mut e) = (0.0, 0.0);
    for v in x {
        let (t, d) = two_sum(s, *v);
        s = t;
        e += d;
    }
    s + e
}

impl Factor for BandChol {
    fn order(&self) -> usize {
        self.l.n
    }
    /// A is symmetric: `trans` makes no difference.
    fn solve(&self, b: &mut [f64], _trans: Trans, cancel: Cancel) -> Result<()> {
        let (n, w) = (self.l.n, self.l.w);
        columns(n, b)?;
        all_finite(b)?;
        let mut t = Ticker::new(cancel);
        for x in b.chunks_exact_mut(n.max(1)) {
            let col = |j: usize| &self.l.a[j * (w + 1)..][..w.min(n - 1 - j) + 1];
            for j in 0..n {
                t.tick(w + 1)?;
                let c = col(j);
                x[j] /= c[0];
                let f = x[j];
                for (y, l) in x[j + 1..].iter_mut().zip(&c[1..]) {
                    *y -= f * l;
                }
            }
            for j in (0..n).rev() {
                t.tick(w + 1)?;
                let c = col(j);
                let s: f64 = x[j + 1..].iter().zip(&c[1..]).map(|(x, l)| x * l).sum();
                x[j] = (x[j] - s) / c[0];
            }
        }
        fits(b)
    }
}
