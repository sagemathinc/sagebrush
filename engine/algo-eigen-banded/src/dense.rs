//! Small dense LU with partial pivoting, column-major.
use crate::error::*;
use crate::num::{inv_pow2, Trans};

#[derive(Debug, Clone)]
pub(crate) struct DenseLu {
    n: usize,
    a: Vec<f64>,
    piv: Vec<usize>,
    /// max|U| / max|A|
    pub growth: f64,
}

impl DenseLu {
    /// `Err(ZeroPivot)` for an exactly zero pivot.
    pub fn new(n: usize, mut a: Vec<f64>, t: &mut Ticker) -> Result<DenseLu> {
        let mut piv = filled(n, 0usize)?;
        let amax = a.iter().fold(0.0f64, |m, v| m.max(v.abs()));
        for j in 0..n {
            t.tick((n - j) * (n - j))?;
            let mut p = j;
            for i in j + 1..n {
                if a[i + j * n].abs() > a[p + j * n].abs() {
                    p = i;
                }
            }
            piv[j] = p;
            let d = a[p + j * n];
            if d == 0.0 {
                return Err(zero_pivot(&a, j));
            }
            if p != j {
                // the multipliers stay where they are: solve() swaps step by step
                for c in j..n {
                    a.swap(j + c * n, p + c * n);
                }
            }
            for i in j + 1..n {
                a[i + j * n] /= d;
            }
            let (left, right) = a.split_at_mut((j + 1) * n);
            let l = &left[j * n + j + 1..(j + 1) * n];
            for col in right.chunks_exact_mut(n) {
                let f = col[j];
                if f != 0.0 {
                    for (y, m) in col[j + 1..].iter_mut().zip(l) {
                        *y -= f * m;
                    }
                }
            }
        }
        fits(&a)?;
        let umax = a.iter().enumerate().filter(|(k, _)| k % n <= k / n).fold(0.0f64, |m, (_, v)| m.max(v.abs()));
        let growth = if amax > 0.0 { umax / amax } else { 1.0 };
        Ok(DenseLu { n, a, piv, growth })
    }

    pub fn solve(&self, b: &mut [f64], trans: Trans) {
        let (n, a) = (self.n, &self.a);
        for x in b.chunks_exact_mut(n.max(1)) {
            match trans {
                Trans::No => {
                    for j in 0..n {
                        x.swap(j, self.piv[j]);
                        let f = x[j];
                        for i in j + 1..n {
                            x[i] -= f * a[i + j * n];
                        }
                    }
                    for j in (0..n).rev() {
                        x[j] /= a[j + j * n];
                        let f = x[j];
                        for i in 0..j {
                            x[i] -= f * a[i + j * n];
                        }
                    }
                }
                Trans::Yes => {
                    for j in 0..n {
                        let mut s = x[j];
                        for i in 0..j {
                            s -= a[i + j * n] * x[i];
                        }
                        x[j] = s / a[j + j * n];
                    }
                    for j in (0..n).rev() {
                        let mut s = x[j];
                        for i in j + 1..n {
                            s -= a[i + j * n] * x[i];
                        }
                        x[j] = s;
                        x.swap(j, self.piv[j]);
                    }
                }
            }
        }
    }
}

/// The checked small matrix S of the bordered methods, scaled by powers of two and factored.
/// S is a difference, known to about eps W, W = the sum of the absolute values of its terms; so
/// rcond = 1 / | |S^-1| W |_inf (after scaling) tells whether anything is left of it. It works for order 1 too.
#[derive(Debug, Clone)]
pub(crate) struct Checked {
    n: usize,
    r: Vec<f64>,
    c: Vec<f64>,
    lu: Option<DenseLu>,
    pub rcond: f64,
}

impl Checked {
    pub fn new(n: usize, mut a: Vec<f64>, w: &[f64], t: &mut Ticker) -> Result<Checked> {
        fits(&a)?;
        fits(w)?;
        let (mut r, mut c) = (zeros(n)?, zeros(n)?);
        for j in 0..n {
            for i in 0..n {
                r[i] = r[i].max(a[i + j * n].abs());
            }
        }
        r.iter_mut().for_each(|v| *v = inv_pow2(*v));
        for j in 0..n {
            for i in 0..n {
                a[i + j * n] *= r[i];
                c[j] = c[j].max(a[i + j * n].abs());
            }
            c[j] = inv_pow2(c[j]);
            for i in 0..n {
                a[i + j * n] *= c[j];
            }
        }
        if n == 0 {
            return Ok(Checked { n, r, c, lu: None, rcond: 1.0 });
        }
        let lu = match DenseLu::new(n, a, t) {
            Ok(lu) => lu,
            Err(Error::ZeroPivot { .. }) => return Err(Error::SmallMatrix { rcond: 0.0 }),
            Err(e) => return Err(e),
        };
        let mut inv = zeros(size(n, n)?)?;
        (0..n).for_each(|i| inv[i * n + i] = 1.0);
        for col in inv.chunks_exact_mut(n) {
            t.tick(n * n)?;
            lu.solve(col, Trans::No);
        }
        let wsum: Vec<f64> = (0..n).map(|i| (0..n).map(|j| w[i + j * n] * r[i] * c[j]).sum::<f64>()).collect();
        let rows = |i: usize| (0..n).map(|k| inv[i + k * n].abs() * wsum[k]).sum::<f64>();
        // a NaN or an infinity in any row gives 0; f64::max alone would drop a NaN
        let worst = (0..n).map(rows).fold(0.0f64, |m, v| if v.is_finite() { m.max(v) } else { f64::INFINITY });
        let rc = (1.0 / worst).min(1.0);
        if rc < 4.0 * n as f64 * f64::EPSILON {
            return Err(Error::SmallMatrix { rcond: rc });
        }
        Ok(Checked { n, r, c, lu: Some(lu), rcond: rc })
    }

    /// One right-hand side.
    pub fn solve(&self, x: &mut [f64], trans: Trans) {
        let Some(lu) = &self.lu else { return };
        let (pre, post) = if trans == Trans::No { (&self.r, &self.c) } else { (&self.c, &self.r) };
        for i in 0..self.n {
            x[i] *= pre[i];
        }
        lu.solve(x, trans);
        for i in 0..self.n {
            x[i] *= post[i];
        }
    }
}
