//! Quasi-discrete Hankel transform of Guizar-Sicairos and Gutierrez-Vega (SPEC.md section 4).

use crate::error::{all_finite, finite, poll, Cancel, Error};
use crate::special::{bessel_zeros, jv};

/// Distance of `T T` from the identity.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Defect {
    /// Largest absolute entry of `T T - I`.
    pub max: f64,
    /// Frobenius norm of `T T - I`.
    pub frobenius: f64,
}

#[derive(Debug, Clone)]
pub struct Qdht {
    nu: f64,
    r_max: f64,
    k_max: f64,
    r: Vec<f64>,
    k: Vec<f64>,
    /// `abs J_(nu+1)(j_n)`
    w: Vec<f64>,
    t: Vec<f64>,
}

impl Qdht {
    /// Order `nu` in [-1/2, 1000], `n >= 1` nodes, radius `r_max`.
    pub fn new(nu: f64, n: usize, r_max: f64, cancel: Cancel<'_>) -> Result<Qdht, Error> {
        if !r_max.is_finite() {
            return Err(Error::NonFinite);
        }
        if !(1e-150..=1e150).contains(&r_max) {
            return Err(Error::Domain("r_max must lie in [1e-150, 1e150]"));
        }
        if n == 0 {
            return Err(Error::Length);
        }
        let size = n.checked_mul(n).ok_or(Error::TooLarge)?;
        let mut z = bessel_zeros(nu, n + 1, cancel)?;
        let s = z.pop().ok_or(Error::Length)?;
        let w: Vec<f64> = z.iter().map(|&j| jv(nu + 1.0, j).abs()).collect();
        let mut t = vec![0.0; size];
        for i in 0..n {
            for j in 0..=i {
                if j % 256 == 0 {
                    poll(cancel)?;
                }
                let v = 2.0 * jv(nu, z[i] * z[j] / s) / (w[i] * w[j] * s);
                t[i * n + j] = v;
                t[j * n + i] = v;
            }
        }
        all_finite(&t)?;
        let r = z.iter().map(|j| r_max * (j / s)).collect();
        let k = z.iter().map(|j| j / r_max).collect();
        Ok(Qdht { nu, r_max, k_max: s / r_max, r, k, w, t })
    }

    /// `abs J_(nu+1)(j_n)`: with the nodes and the matrix all that `from_parts` needs.
    pub fn weights(&self) -> &[f64] {
        &self.w
    }

    /// The nodes, the weights and the matrix, moved out.
    pub fn into_parts(self) -> (Vec<f64>, Vec<f64>, Vec<f64>, Vec<f64>) {
        (self.r, self.k, self.w, self.t)
    }

    /// The plan again from what `r`, `k`, `k_max`, `weights` and `matrix` gave.
    pub fn from_parts(nu: f64, r_max: f64, k_max: f64, r: Vec<f64>, k: Vec<f64>, weights: Vec<f64>, matrix: Vec<f64>) -> Result<Qdht, Error> {
        let n = r.len();
        if n == 0 || k.len() != n || weights.len() != n || n.checked_mul(n) != Some(matrix.len()) {
            return Err(Error::Length);
        }
        Ok(Qdht { nu, r_max, k_max, r, k, w: weights, t: matrix })
    }

    /// Nodes `r_n`.
    pub fn r(&self) -> &[f64] {
        &self.r
    }

    /// Nodes `k_m`.
    pub fn k(&self) -> &[f64] {
        &self.k
    }

    /// The band limit `K = j_(N+1)/R`.
    pub fn k_max(&self) -> f64 {
        self.k_max
    }

    /// The symmetric matrix T, by rows.
    pub fn matrix(&self) -> &[f64] {
        &self.t
    }

    fn apply(&self, f: &[f64], from: f64, to: f64, cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        let n = self.r.len();
        if f.len() != n {
            return Err(Error::Length);
        }
        all_finite(f)?;
        // F_m = (abs J_m / to) sum_n T_mn f_n from / abs J_n
        let g: Vec<f64> = f.iter().zip(&self.w).map(|(f, w)| f / w).collect();
        let ratio = from / to;
        let mut out = Vec::with_capacity(n);
        for (i, (row, w)) in self.t.chunks_exact(n).zip(&self.w).enumerate() {
            if i % 256 == 0 {
                poll(cancel)?;
            }
            out.push(row.iter().zip(&g).map(|(t, g)| t * g).sum::<f64>() * w * ratio);
        }
        all_finite(&out)?;
        Ok(out)
    }

    /// `F(k_m) ~ int_0^R f(r) J_nu(k_m r) r dr` from `f(r_n)`.
    pub fn forward(&self, f: &[f64], cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        self.apply(f, self.r_max, self.k_max, cancel)
    }

    /// `f(r_n) ~ int_0^K F(k) J_nu(k r_n) k dk` from `F(k_m)`.
    pub fn inverse(&self, f: &[f64], cancel: Cancel<'_>) -> Result<Vec<f64>, Error> {
        self.apply(f, self.k_max, self.r_max, cancel)
    }

    /// The norms of `T T - I`; O(N^3).
    pub fn defect(&self, cancel: Cancel<'_>) -> Result<Defect, Error> {
        let n = self.r.len();
        let (mut max, mut sq) = (0.0_f64, 0.0);
        for i in 0..n {
            let a = &self.t[i * n..(i + 1) * n];
            for j in 0..=i {
                if j % 256 == 0 {
                    poll(cancel)?;
                }
                let b = &self.t[j * n..(j + 1) * n];
                let d = a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>() - if i == j { 1.0 } else { 0.0 };
                max = max.max(d.abs());
                sq += if i == j { d * d } else { 2.0 * d * d };
            }
        }
        Ok(Defect { max, frobenius: sq.sqrt() })
    }

    /// The Fourier-Bessel series `(2/R^2) sum_m F(k_m) J_nu(k_m r) / J_(nu+1)(j_m)^2` at `0 <= r <= R`.
    pub fn eval_at(&self, transform: &[f64], r: f64, cancel: Cancel<'_>) -> Result<f64, Error> {
        if transform.len() != self.k.len() {
            return Err(Error::Length);
        }
        all_finite(transform)?;
        if !r.is_finite() {
            return Err(Error::NonFinite);
        }
        if !(0.0..=self.r_max).contains(&r) || (self.nu < 0.0 && self.k[0] * r == 0.0) {
            // the product may underflow: J_nu(0) is infinite, not 0
            return Err(Error::Domain("r must lie in [0, r_max], and k r be > 0 for negative order"));
        }
        // (-0 is where an empty sum of floats starts)
        let mut s = -0.0;
        for (i, ((f, k), w)) in transform.iter().zip(&self.k).zip(&self.w).enumerate() {
            if i % 256 == 0 {
                poll(cancel)?;
            }
            s += f / (w * w) * jv(self.nu, k * r);
        }
        finite(2.0 * s / self.r_max / self.r_max)
    }

    /// Values at the nodes `r_n` from samples at increasing points, by the cubic through the four nearest samples
    /// (the first cubic also below the first sample); 0 beyond the last sample.
    pub fn sample(&self, x: &[f64], y: &[f64]) -> Result<Vec<f64>, Error> {
        if x.len() != y.len() || x.len() < 4 {
            return Err(Error::Length);
        }
        all_finite(x)?;
        all_finite(y)?;
        if x[0] < 0.0 || x.windows(2).any(|w| w[1] <= w[0]) {
            return Err(Error::Domain("sample points must be >= 0 and increasing"));
        }
        let last = x[x.len() - 1];
        let out: Vec<f64> = self
            .r
            .iter()
            .map(|&r| {
                if r > last {
                    return 0.0;
                }
                let i = x.partition_point(|&v| v <= r).saturating_sub(2).min(x.len() - 4);
                let mut s = 0.0;
                for a in i..i + 4 {
                    let mut l = y[a];
                    for b in i..i + 4 {
                        if a != b {
                            l *= (r - x[b]) / (x[a] - x[b]);
                        }
                    }
                    s += l;
                }
                s
            })
            .collect();
        all_finite(&out)?;
        Ok(out)
    }
}
