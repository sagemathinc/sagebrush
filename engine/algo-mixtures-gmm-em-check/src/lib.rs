//! Independent check of a fitted Gaussian mixture. It shares no code with the crate under test: moments are raw sums (not centred) and
//! densities come from L D L^T of the covariance with forward substitution, all in double-double arithmetic.

use std::ops::{Add, Div, Mul, Neg, Sub};

#[derive(Clone, Copy, Debug, Default)]
pub struct D(pub f64, pub f64);

fn quick(a: f64, b: f64) -> D {
    let s = a + b;
    D(s, b - (s - a))
}

impl Add for D {
    type Output = D;
    fn add(self, o: D) -> D {
        let s = self.0 + o.0;
        let t = s - self.0;
        let e = (self.0 - (s - t)) + (o.0 - t);
        quick(s, e + (self.1 + o.1))
    }
}
impl Neg for D {
    type Output = D;
    fn neg(self) -> D {
        D(-self.0, -self.1)
    }
}
impl Sub for D {
    type Output = D;
    fn sub(self, o: D) -> D {
        self + -o
    }
}
impl Mul for D {
    type Output = D;
    fn mul(self, o: D) -> D {
        let p = self.0 * o.0;
        let e = self.0.mul_add(o.0, -p);
        quick(p, e + (self.0 * o.1 + self.1 * o.0))
    }
}
impl Div for D {
    type Output = D;
    fn div(self, o: D) -> D {
        let q = self.0 / o.0;
        let r = self - o * D(q, 0.0);
        let q2 = r.0 / o.0;
        let r = r - o * D(q2, 0.0);
        quick(q, q2) + D(r.0 / o.0, 0.0)
    }
}

pub fn d(x: f64) -> D {
    D(x, 0.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    Full,
    Tied,
    Diag,
    Spherical,
}

/// Parameters with one full covariance matrix per component, whatever the kind.
#[derive(Clone, Debug)]
pub struct Params {
    pub weights: Vec<D>,
    pub means: Vec<Vec<D>>,
    pub cov: Vec<Vec<D>>,
}

pub struct Problem<'a> {
    pub x: &'a [f64],
    pub n: usize,
    pub d: usize,
    pub k: usize,
    pub shape: Shape,
    pub reg: f64,
    pub floor: f64,
    pub tol: f64,
    pub max_iter: usize,
    pub weight: Option<&'a [f64]>,
}

/// What is claimed about a fit.
#[derive(Clone, Debug)]
pub struct Claim {
    pub weights: Vec<f64>,
    pub means: Vec<f64>,
    pub cov: Vec<f64>,
    pub factors: Vec<f64>,
    pub history: Vec<f64>,
    pub lower_bound: f64,
    pub final_bound: f64,
    pub total_weight: f64,
    pub n_iter: u64,
    pub converged: bool,
    pub labels: Vec<usize>,
    /// ln p and responsibilities of the training points under the final parameters.
    pub log_prob: Vec<f64>,
    pub resp: Vec<f64>,
    pub n_parameters: u64,
    pub aic: f64,
    pub bic: f64,
}

/// Covariances (or precisions) in the storage of `shape`, spread out to one d x d matrix per component.
pub fn spread(shape: Shape, k: usize, dim: usize, cov: &[f64]) -> Result<Vec<Vec<D>>, String> {
    let want = [k * dim * dim, dim * dim, k * dim, k][shape as usize];
    if cov.len() != want {
        return Err(format!("{} covariance numbers instead of {want}", cov.len()));
    }
    Ok((0..k)
        .map(|c| {
            let at = |i: usize, j: usize| match shape {
                Shape::Full => cov[(c * dim + i) * dim + j],
                Shape::Tied => cov[i * dim + j],
                Shape::Diag if i == j => cov[c * dim + i],
                Shape::Spherical if i == j => cov[c],
                _ => 0.0,
            };
            (0..dim * dim).map(|t| d(at(t / dim, t % dim))).collect()
        })
        .collect())
}

/// S = L D L^T; an error if S is not positive definite.
fn ldl(s: &[D], n: usize) -> Result<(Vec<D>, Vec<D>), String> {
    let mut l = vec![D::default(); n * n];
    let mut diag: Vec<D> = Vec::new();
    for j in 0..n {
        let mut v = s[j * n + j];
        for (t, dt) in diag.iter().enumerate() {
            v = v - l[j * n + t] * l[j * n + t] * *dt;
        }
        if !(v.0 > 0.0) {
            return Err(format!("the covariance is not positive definite (pivot {j} is {})", v.0));
        }
        for i in j + 1..n {
            let mut w = s[i * n + j];
            for (t, dt) in diag.iter().enumerate() {
                w = w - l[i * n + t] * l[j * n + t] * *dt;
            }
            l[i * n + j] = w / v;
        }
        diag.push(v);
    }
    Ok((l, diag))
}

/// The inverse by Gauss-Jordan without pivoting, for positive definite matrices.
pub fn inverse(a: &[D], n: usize) -> Vec<D> {
    let mut a = a.to_vec();
    for p in 0..n {
        let v = d(1.0) / a[p * n + p];
        a[p * n + p] = d(1.0);
        for j in 0..n {
            a[p * n + j] = a[p * n + j] * v;
        }
        for i in (0..n).filter(|&i| i != p) {
            let f = a[i * n + p];
            a[i * n + p] = d(0.0);
            for j in 0..n {
                a[i * n + j] = a[i * n + j] - f * a[p * n + j];
            }
        }
    }
    a
}

/// ln(weight * density) for every point and component, row major.
pub fn log_terms(p: &Params, x: &[f64], dim: usize) -> Result<Vec<f64>, String> {
    let k = p.weights.len();
    let mut out = vec![0.0; x.len() / dim * k];
    for c in 0..k {
        let (l, diag) = ldl(&p.cov[c], dim)?;
        let ln_det: f64 = diag.iter().map(|v| v.0.ln()).sum();
        for (r, row) in x.chunks_exact(dim).enumerate() {
            let mut z: Vec<D> = Vec::with_capacity(dim);
            let mut q = d(0.0);
            for i in 0..dim {
                let mut v = d(row[i]) - p.means[c][i];
                for (j, zj) in z.iter().enumerate() {
                    v = v - l[i * dim + j] * *zj;
                }
                z.push(v);
                q = q + v * v / diag[i];
            }
            out[r * k + c] = p.weights[c].0.ln() - 0.5 * (dim as f64 * (2.0 * std::f64::consts::PI).ln() + ln_det + q.0);
        }
    }
    Ok(out)
}

/// ln p and the responsibilities of one point from its log terms; -inf and zeros if every density underflows.
pub fn normalise(l: &[f64]) -> (f64, Vec<f64>) {
    let top = l.iter().fold(f64::NEG_INFINITY, |a, &b| a.max(b));
    if top == f64::NEG_INFINITY {
        return (top, vec![0.0; l.len()]);
    }
    let e: Vec<f64> = l.iter().map(|v| (v - top).exp()).collect();
    let s: f64 = e.iter().sum();
    (top + s.ln(), e.iter().map(|v| v / s).collect())
}

fn log2(v: f64) -> i32 {
    v.log2().floor() as i32
}

fn lift(v: f64, e: i32) -> f64 {
    v * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}

/// Mean log-likelihood and responsibilities. Points of weight 0 do not count.
pub fn expect(p: &Params, x: &[f64], dim: usize, weight: Option<&[f64]>) -> Result<(f64, Vec<f64>), String> {
    let k = p.weights.len();
    let l = log_terms(p, x, dim)?;
    let top = weight.map_or(0, |w| log2(w.iter().fold(0.0, |a: f64, &b| a.max(b))));
    let (mut s, mut total, mut resp) = (d(0.0), d(0.0), Vec::with_capacity(l.len()));
    for (i, row) in l.chunks_exact(k).enumerate() {
        let (v, r) = normalise(row);
        let w = weight.map_or(1.0, |w| lift(w[i], -top));
        if w > 0.0 {
            s = s + d(v / 1e30) * d(w);
            total = total + d(w);
        }
        resp.extend(r);
    }
    Ok(((s / total).0 * 1e30, resp))
}

/// The start that belongs to the responsibilities R, which must be admissible: entries >= 0, rows summing to 1 within 1e-8.
pub fn start(q: &Problem, resp: &[f64]) -> Result<Params, String> {
    if resp.len() != q.n * q.k {
        return Err("R has the wrong size".into());
    }
    for (i, row) in resp.chunks_exact(q.k).enumerate() {
        let sum = row.iter().fold(d(0.0), |a, &b| a + d(b)).0;
        if !row.iter().all(|&v| v >= 0.0) || !((sum - 1.0).abs() <= 1e-8) {
            return Err(format!("row {i} of R is not a distribution (sum {sum})"));
        }
    }
    Ok(maximize(q, resp))
}

/// The M-step from its definition, with raw moments. Each component is computed in its own unit, a power of two.
pub fn maximize(q: &Problem, resp: &[f64]) -> Params {
    let (n, dim, k) = (q.n, q.d, q.k);
    let zero = d(0.0);
    let (mut mass, mut unit, mut means, mut cov) = (vec![], vec![], vec![], vec![]);
    for c in 0..k {
        let weight = |i: usize| q.weight.map_or(1.0, |w| w[i]);
        let top = (0..n).filter(|&i| resp[i * k + c] > 0.0 && weight(i) > 0.0).map(|i| log2(resp[i * k + c]) + log2(weight(i))).max().unwrap_or(0);
        let top = if q.floor > 0.0 { top.max(-1000) } else { top };
        let (mut raw, mut s1, mut s2) = (zero, vec![zero; dim], vec![zero; dim * dim]);
        for i in 0..n {
            let (r, w) = (resp[i * k + c], weight(i));
            if r == 0.0 || w == 0.0 {
                continue;
            }
            let (a, b) = (log2(r), log2(w));
            let r = d(lift(r, -a)) * d(lift(w, -b)) * d(lift(1.0, a + b - top));
            raw = raw + r;
            let row = &q.x[i * dim..(i + 1) * dim];
            for a in 0..dim {
                let t = r * d(row[a]);
                s1[a] = s1[a] + t;
                for b in 0..dim {
                    s2[a * dim + b] = s2[a * dim + b] + t * d(row[b]);
                }
            }
        }
        let m = raw + d(lift(q.floor, -top));
        let mu: Vec<D> = s1.iter().map(|v| *v / m).collect();
        for a in 0..dim {
            for b in 0..dim {
                let v = s2[a * dim + b] - mu[a] * s1[b] - s1[a] * mu[b] + raw * mu[a] * mu[b];
                s2[a * dim + b] = v / m;
            }
        }
        mass.push(m);
        unit.push(top);
        means.push(mu);
        cov.push(s2);
    }
    let common = mass.iter().zip(&unit).map(|(m, u)| log2(m.0) + u).max().unwrap_or(0);
    let mass: Vec<D> = mass.iter().zip(&unit).map(|(m, u)| *m * d(lift(1.0, u - common))).collect();
    let total = mass.iter().fold(zero, |a, b| a + *b);
    if q.shape == Shape::Tied {
        let mut pooled = vec![zero; dim * dim];
        for (s, m) in cov.iter().zip(&mass) {
            for (p, v) in pooled.iter_mut().zip(s) {
                *p = *p + *v * *m / total;
            }
        }
        cov = vec![pooled; k];
    }
    for s in &mut cov {
        let trace = (0..dim).fold(zero, |a, j| a + s[j * dim + j]);
        for a in 0..dim {
            for b in 0..dim {
                let v = &mut s[a * dim + b];
                match q.shape {
                    Shape::Diag if a != b => *v = zero,
                    Shape::Spherical => *v = if a == b { trace / d(dim as f64) } else { zero },
                    _ => {}
                }
                if a == b {
                    *v = *v + d(q.reg);
                }
            }
        }
    }
    Params { weights: mass.iter().map(|m| *m / total).collect(), means, cov }
}

fn near(what: &str, got: f64, want: f64, scale: f64, tol: f64) -> Result<(), String> {
    if (got - want).abs() <= tol * scale || got == want {
        Ok(())
    } else {
        Err(format!("{what}: {got:e} instead of {want:e}"))
    }
}

/// Results for points: ln p, and responsibilities with labels if claimed.
pub struct Scores<'a> {
    pub log_prob: &'a [f64],
    pub posterior: Option<(&'a [f64], &'a [usize])>,
}

/// Checks `score_samples` and `posterior` for the points x. `tol` is relative to max(1, |ln p|) for ln p. For responsibility c it is multiplied by
/// 1 + r_c sum_{j != c} r_j (|l_c| + |l_j|): what relative errors `tol` of the terms l do to r_c. A component with r_j = 0 adds nothing, however far.
/// Labels: the largest term wins. If the claimed responsibilities of the label and of an earlier component are equal, the label is wrong, unless
/// the terms computed here are different and in favour of the label.
pub fn verify_scores(p: &Params, x: &[f64], dim: usize, weight: Option<&[f64]>, claim: &Scores, tol: f64) -> Result<(), String> {
    let k = p.weights.len();
    let n = x.len() / dim;
    if claim.log_prob.len() != n || claim.posterior.is_some_and(|(r, l)| r.len() != n * k || l.len() != n) {
        return Err("wrong sizes".into());
    }
    for (i, row) in log_terms(p, x, dim)?.chunks_exact(k).enumerate() {
        let (v, r) = normalise(row);
        near(&format!("ln p of point {i}"), claim.log_prob[i], v, v.abs().max(1.0), tol)?;
        let Some((resp, labels)) = claim.posterior else { continue };
        let (resp, label) = (&resp[i * k..(i + 1) * k], labels[i]);
        if v == f64::NEG_INFINITY {
            if weight.is_none_or(|w| w[i] > 0.0) || label != 0 || resp.iter().any(|&v| v != 0.0) {
                return Err(format!("point {i} has no posterior"));
            }
            continue;
        }
        // Sums over the components with r_j > 0, so that no term -inf enters.
        let used = || (0..k).filter(|&j| r[j] > 0.0);
        for c in 0..k {
            let moved: f64 = if r[c] > 0.0 { used().filter(|&j| j != c).map(|j| r[c] * r[j] * (row[c].abs() + row[j].abs())).sum() } else { 0.0 };
            near(&format!("responsibility {c} of point {i}"), resp[c], r[c], 1.0 + moved, tol)?;
        }
        near("sum of the responsibilities", resp.iter().sum(), 1.0, 1.0, 1e-14 * k as f64)?;
        if label >= k {
            return Err(format!("label {label} of point {i}"));
        }
        let top = row.iter().fold(f64::NEG_INFINITY, |a, &b| a.max(b));
        let earlier = (0..label).any(|j| resp[j] == resp[label] && row[j] >= row[label]);
        if row[label] < top - tol * (1.0 + top.abs().max(row[label].abs())) || resp.iter().any(|&v| v > resp[label]) || earlier {
            return Err(format!("label {label} of point {i}"));
        }
    }
    Ok(())
}

/// The means are stored as f64 numbers, so each is off by up to about u |mean|. Relative to the smallest conditional standard deviation this is
/// what a right fit may differ by, whatever the arithmetic.
fn resolution(p: &Params, dim: usize) -> Result<f64, String> {
    let mut worst = 0.0f64;
    for (mu, s) in p.means.iter().zip(&p.cov) {
        for (m, v) in mu.iter().zip(ldl(s, dim)?.1) {
            worst = worst.max(m.0.abs() / v.0.sqrt());
        }
    }
    Ok(worst * f64::EPSILON / 2.0)
}

/// Checks a claimed fit started at `start` (see `start`), by its internal identities and by replaying the whole iteration. `tol` is relative for
/// the parameters (means and covariances against the standard deviations) and for log-likelihoods relative to max(1, |value|); to it is added 64 times
/// the resolution of the means, so that right fits far from the origin pass.
pub fn verify(q: &Problem, start: &Params, claim: &Claim, tol: f64) -> Result<(), String> {
    let (n, dim, k) = (q.n, q.d, q.k);
    if claim.weights.len() != k || claim.means.len() != k * dim || claim.labels.len() != n {
        return Err("wrong sizes".into());
    }
    if !claim.weights.iter().chain(&claim.means).chain(&claim.cov).chain(&claim.factors).chain(&claim.history).all(|v| v.is_finite()) {
        return Err("a number is not finite".into());
    }
    near("sum of the weights", claim.weights.iter().sum(), 1.0, 1.0, if claim.history.is_empty() { 1e-8 } else { 1e-14 * k as f64 })?;
    let own = Params {
        weights: claim.weights.iter().map(|&v| d(v)).collect(),
        means: claim.means.chunks_exact(dim).map(|m| m.iter().map(|&v| d(v)).collect()).collect(),
        cov: spread(q.shape, k, dim, &claim.cov)?,
    };
    let factors = spread(q.shape, k, dim, &claim.factors)?;
    for (c, (s, p)) in own.cov.iter().zip(&factors).enumerate() {
        ldl(s, dim).map_err(|e| format!("component {c}: {e}"))?;
        for i in 0..dim {
            for j in 0..dim {
                if s[i * dim + j].0 != s[j * dim + i].0 {
                    return Err(format!("component {c}: the covariance is not symmetric"));
                }
                if (j < i && p[i * dim + j].0 != 0.0) || !(p[i * dim + i].0 > 0.0) {
                    return Err(format!("component {c}: the factor is not upper triangular with positive diagonal"));
                }
                let mut v = d(0.0);
                for a in 0..dim {
                    for b in 0..dim {
                        v = v + p[a * dim + i] * s[a * dim + b] * p[b * dim + j];
                    }
                }
                near("P^T S P", v.0, if i == j { 1.0 } else { 0.0 }, 1.0, tol)?;
            }
        }
    }
    // Nothing is replayed up to here: the tolerance is `tol` for everything that follows from the claimed parameters alone.
    let (bound, _) = expect(&own, q.x, dim, q.weight)?;
    near("final bound", claim.final_bound, bound, bound.abs().max(1.0), tol)?;
    verify_scores(&own, q.x, dim, q.weight, &Scores { log_prob: &claim.log_prob, posterior: Some((&claim.resp, &claim.labels)) }, tol)?;
    let w = q.weight.map_or(n as f64, |w| w.iter().fold(d(0.0), |a, &b| a + d(b)).0);
    near("total weight", claim.total_weight, w, w, 1e-14)?;
    // The replay.
    if claim.n_iter != claim.history.len() as u64 || claim.history.len() > q.max_iter {
        return Err("wrong number of iterations".into());
    }
    let mut p = start.clone();
    let mut far = resolution(&p, dim)?.max(resolution(&own, dim)?);
    for (t, &h) in claim.history.iter().enumerate() {
        let (bound, resp) = expect(&p, q.x, dim, q.weight)?;
        near(&format!("history[{t}]"), h, bound, bound.abs().max(1.0), tol + 64.0 * far)?;
        p = maximize(q, &resp);
        far = far.max(resolution(&p, dim)?);
        let stop = t > 0 && (h - claim.history[t - 1]).abs() < q.tol;
        let end = t + 1 == claim.history.len();
        if stop && !end || end && (claim.converged != stop || (!stop && t + 1 < q.max_iter)) {
            return Err(format!("wrong stop at iteration {}", t + 1));
        }
    }
    if claim.history.is_empty() && (claim.converged || q.max_iter > 0) {
        return Err("no iteration was made".into());
    }
    if claim.lower_bound != claim.history.last().copied().unwrap_or(f64::NEG_INFINITY) {
        return Err("the lower bound is not the last entry of the history".into());
    }
    let wide = tol + 64.0 * far;
    for c in 0..k {
        near("weight", claim.weights[c], p.weights[c].0, p.weights[c].0, wide)?;
        for a in 0..dim {
            let sd = p.cov[c][a * dim + a].0.sqrt();
            near("mean", claim.means[c * dim + a], p.means[c][a].0, sd, wide)?;
            for b in 0..dim {
                near("covariance", own.cov[c][a * dim + b].0, p.cov[c][a * dim + b].0, sd * p.cov[c][b * dim + b].0.sqrt(), wide)?;
            }
        }
    }
    // Free parameters: K - 1 weights, K d means, and the covariances.
    let sym = (1..=dim).sum::<usize>();
    let count = k - 1 + k * dim + [k * sym, sym, k * dim, k][q.shape as usize];
    if claim.n_parameters != count as u64 {
        return Err(format!("{} parameters instead of {count}", claim.n_parameters));
    }
    let total = 2.0 * w * bound;
    let size = total.abs() + 1.0 + count as f64 * w.ln().abs();
    near("AIC", claim.aic, 2.0 * count as f64 - total, size.max(w), 4.0 * tol)?;
    near("BIC", claim.bic, count as f64 * w.ln() - total, size.max(w), 4.0 * tol)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn double_double() {
        let third = d(1.0) / d(3.0);
        let r = third * d(3.0) - d(1.0);
        assert!(r.0.abs() < 1e-31);
        let big = d(1e16) + d(1.0) - d(1e16);
        assert_eq!(big.0, 1.0);
        let q = D(1.0, 1e-20) * D(1.0, 1e-20) - d(1.0);
        assert!((q.0 - 2e-20).abs() < 1e-30);
    }

    /// The standard normal in two correlated coordinates, worked by hand: S = [[2, 1], [1, 2]], det 3, inverse [[2, -1], [-1, 2]] / 3.
    #[test]
    fn density_by_hand() {
        let p = Params { weights: vec![d(1.0)], means: vec![vec![d(1.0), d(-1.0)]], cov: vec![vec![d(2.0), d(1.0), d(1.0), d(2.0)]] };
        let l = log_terms(&p, &[2.0, 1.0], 2).unwrap()[0];
        // (1, 2): (2 - 4 + 8) / 3 = 2
        let want = -(2.0 * std::f64::consts::PI).ln() - 0.5 * 3f64.ln() - 1.0;
        assert!((l - want).abs() < 1e-15);
    }

    #[test]
    fn indefinite_is_refused() {
        let p = Params { weights: vec![d(1.0)], means: vec![vec![d(0.0); 2]], cov: vec![vec![d(1.0), d(2.0), d(2.0), d(1.0)]] };
        assert!(log_terms(&p, &[0.0, 0.0], 2).is_err());
    }
}
