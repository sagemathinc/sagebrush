//! Reference solutions by the method of steps with Taylor series, for polynomial f and polynomial histories.
//! Between two sums t0 + (lags) the solution is analytic; on each such piece, cut to a short length, it is expanded
//! to degree `DEG`, and the delayed series are the earlier pieces' polynomials re-expanded.

pub const DEG: usize = 24;

#[derive(Debug, Clone, Copy)]
pub enum Var {
    /// t - t0
    Time,
    /// y_k(t)
    Y(usize),
    /// y_k(t - lags[j])
    Z(usize, usize),
}

/// dy_i/dt gets c times the product of the variables.
#[derive(Debug, Clone)]
pub struct Term {
    pub i: usize,
    pub c: f64,
    pub vars: Vec<Var>,
}

pub struct Taylor {
    pub t: Vec<f64>,
    pub end: f64,
    /// For each piece and component, coefficients in t - (piece's start).
    pub c: Vec<Vec<[f64; DEG + 1]>>,
    pub t0: f64,
    /// phi_k(t) as a polynomial in t - t0.
    pub phi: Vec<Vec<f64>>,
}

fn horner(c: &[f64], x: f64) -> f64 {
    c.iter().rev().fold(0.0, |s, c| s * x + c)
}

/// p(x + d) as a series in x.
fn shift(p: &[f64], d: f64) -> [f64; DEG + 1] {
    let mut c = [0.0; DEG + 1];
    c[..p.len()].copy_from_slice(p);
    for i in 0..DEG {
        for j in (i..DEG).rev() {
            c[j] += d * c[j + 1];
        }
    }
    c
}

impl Taylor {
    /// Pieces are at most `len` long: `len` times the size of f's derivatives should be well below 1.
    pub fn solve(terms: &[Term], lags: &[f64], phi: &[Vec<f64>], y0: &[f64], t0: f64, tf: f64, len: f64) -> Taylor {
        let n = y0.len();
        // every sum of lags up to tf
        let mut pts = vec![0.0f64];
        let mut i = 0;
        while i < pts.len() {
            for l in lags {
                let p = pts[i] + l;
                if p < tf - t0 && !pts.iter().any(|q| (q - p).abs() < 1e-11) {
                    pts.push(p);
                }
            }
            i += 1;
        }
        pts.push(tf - t0);
        pts.sort_by(f64::total_cmp);
        let mut s = Taylor { t: vec![], end: tf, c: vec![], t0, phi: phi.to_vec() };
        let mut y = y0.to_vec();
        for w in pts.windows(2) {
            let k = ((w[1] - w[0]) / len).ceil().max(1.0) as usize;
            for q in 0..k {
                let a = w[0] + (w[1] - w[0]) * q as f64 / k as f64;
                let b = w[0] + (w[1] - w[0]) * (q + 1) as f64 / k as f64;
                let z: Vec<Vec<[f64; DEG + 1]>> = lags.iter().map(|l| (0..n).map(|k| s.series(k, a - l, 0.5 * (b - a))).collect()).collect();
                let mut time = [0.0; DEG + 1];
                (time[0], time[1]) = (a, 1.0);
                let mut c = vec![[0.0; DEG + 1]; n];
                for (c, y) in c.iter_mut().zip(&y) {
                    c[0] = *y;
                }
                for d in 0..DEG {
                    let mut dy = vec![0.0; n];
                    for term in terms {
                        // coefficient d of the product
                        let mut p = [0.0; DEG + 1];
                        p[0] = term.c;
                        for v in &term.vars {
                            let u = match *v { Var::Time => &time, Var::Y(k) => &c[k], Var::Z(k, j) => &z[j][k] };
                            let mut r = [0.0; DEG + 1];
                            for i in 0..=d {
                                r[i] = (0..=i).map(|j| p[j] * u[i - j]).sum();
                            }
                            p = r;
                        }
                        dy[term.i] += p[d];
                    }
                    for (c, v) in c.iter_mut().zip(dy) {
                        c[d + 1] = v / (d + 1) as f64;
                    }
                }
                for (y, c) in y.iter_mut().zip(&c) {
                    *y = horner(c, b - a);
                }
                s.t.push(t0 + a);
                s.c.push(c);
            }
        }
        s
    }
    /// The series of y_k around s = t0 + x, using the piece that holds x + inside.
    fn series(&self, k: usize, x: f64, inside: f64) -> [f64; DEG + 1] {
        if x + inside < 0.0 || self.t.is_empty() {
            return shift(&self.phi[k], x);
        }
        let i = self.t.partition_point(|t| t - self.t0 <= x + inside).max(1) - 1;
        shift(&self.c[i][k], x - (self.t[i] - self.t0))
    }
    pub fn y(&self, k: usize, t: f64) -> f64 {
        if t < self.t0 {
            return horner(&self.phi[k], t - self.t0);
        }
        let i = self.t.partition_point(|x| *x <= t).max(1) - 1;
        horner(&self.c[i][k], t - self.t[i])
    }
}
