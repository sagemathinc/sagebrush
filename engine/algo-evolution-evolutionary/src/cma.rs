//! CMA-ES after Hansen's tutorial (arXiv:1604.00772), SPEC.md section 3.
use std::collections::VecDeque;

use crate::eig::{sym_eig, EigError};
use crate::math::{axpy, dot, exp, ln, pow};
use crate::{
    check_bounds, check_start, compare, key, median, note, ranked, summary, Batch, Cancel, Draws, DrawSource, Error, Evaluator, Limits, Row,
    Run, Solution, Stop, Table, Meter, MAX_CELLS,
};

/// 4 + floor(3 ln n)
pub fn default_lambda(n: usize) -> usize {
    4 + (3.0 * ln(n.max(1) as f64)).floor() as usize
}

/// The strategy parameters (Table 1 of the tutorial).  [`Cma::new`] refuses values outside the ranges of SPEC.md section 3.
#[derive(Debug, Clone, PartialEq)]
pub struct CmaParams {
    pub lambda: usize,
    pub mu: usize,
    /// lambda weights; the first mu are positive and sum to 1.
    pub weights: Vec<f64>,
    pub mu_eff: f64,
    pub c_sigma: f64,
    pub d_sigma: f64,
    pub c_c: f64,
    pub c_1: f64,
    pub c_mu: f64,
    pub chi_n: f64,
    /// Generations between two eigen-decompositions.
    pub eig_gap: u64,
}

impl CmaParams {
    pub fn new(n: usize, lambda: usize, active: bool, diagonal: bool) -> Result<Self, Error> {
        if n == 0 {
            return Err(Error::Empty);
        }
        if lambda > MAX_CELLS / n {
            return Err(Error::TooLarge);
        }
        if lambda < 2 {
            return Err(Error::BadOption("lambda"));
        }
        let nf = n as f64;
        let mu = lambda / 2;
        let half = ln((lambda as f64 + 1.0) / 2.0);
        let raw: Vec<f64> = (1..=lambda).map(|i| half - ln(i as f64)).collect();
        let mass = |w: &[f64]| {
            let s: f64 = w.iter().sum();
            let q: f64 = w.iter().map(|v| v * v).sum();
            s * s / q
        };
        let mu_eff = mass(&raw[..mu]);
        let mu_eff_neg = mass(&raw[mu..]);
        let c_sigma = (mu_eff + 2.0) / (nf + mu_eff + 5.0);
        let d_sigma = 1.0 + 2.0 * (((mu_eff - 1.0) / (nf + 1.0)).sqrt() - 1.0).max(0.0) + c_sigma;
        let c_c = (4.0 + mu_eff / nf) / (nf + 4.0 + 2.0 * mu_eff / nf);
        let mut c_1 = 2.0 / ((nf + 1.3) * (nf + 1.3) + mu_eff);
        let mut c_mu =
            (1.0 - c_1).min(2.0 * (0.25 + mu_eff + 1.0 / mu_eff - 2.0) / ((nf + 2.0) * (nf + 2.0) + mu_eff));
        if diagonal {
            let faster = (nf + 1.5) / 3.0;
            c_1 *= faster;
            c_mu = (1.0 - c_1).min(c_mu * faster);
        }
        let plus: f64 = raw[..mu].iter().sum();
        let minus: f64 = -raw[mu..].iter().sum::<f64>();
        let scale = if active {
            (1.0 + c_1 / c_mu)
                .min(1.0 + 2.0 * mu_eff_neg / (mu_eff + 2.0))
                .min((1.0 - c_1 - c_mu).max(0.0) / (nf * c_mu))
        } else {
            0.0
        };
        let weights =
            raw.iter().enumerate().map(|(i, w)| if i < mu { w / plus } else { scale * w / minus }).collect();
        let chi_n = nf.sqrt() * (1.0 - 1.0 / (4.0 * nf) + 1.0 / (21.0 * nf * nf));
        let eig_gap = ((1.0 / (10.0 * nf * (c_1 + c_mu))).floor() as u64).max(1);
        Ok(CmaParams { lambda, mu, weights, mu_eff, c_sigma, d_sigma, c_c, c_1, c_mu, chi_n, eig_gap })
    }

    /// The ranges of SPEC.md section 3 for `n` variables; written so that a NaN fails.
    fn check(&self, n: usize) -> Result<(), Error> {
        let (nf, slack) = (n as f64, 1e-9);
        if self.lambda < 2 || self.weights.len() != self.lambda || self.mu == 0 || self.mu > self.lambda {
            return Err(Error::BadLength("weights"));
        }
        let rate = |c: f64| c > 0.0 && c <= 1.0;
        let (plus, minus) = self.weights.split_at(self.mu);
        let sum: f64 = plus.iter().sum();
        let taken = -minus.iter().sum::<f64>() * nf * self.c_mu;
        let squares: f64 = plus.iter().map(|w| w * w).sum();
        let chi = nf.sqrt() * (1.0 - 1.0 / (4.0 * nf) + 1.0 / (21.0 * nf * nf));
        let gap = ((1.0 / (10.0 * nf * (self.c_1 + self.c_mu))).floor() as u64).max(1);
        for (good, what) in [
            (rate(self.c_sigma), "c_sigma"),
            (self.d_sigma > 0.0 && self.d_sigma.is_finite(), "d_sigma"),
            (rate(self.c_c), "c_c"),
            (self.c_1 >= 0.0 && self.c_1 <= 1.0, "c_1"),
            (self.c_mu >= 0.0 && self.c_mu <= 1.0 - self.c_1, "c_mu"),
            (plus.iter().all(|w| *w > 0.0) && (sum - 1.0).abs() <= slack, "positive weights"),
            (
                minus.iter().all(|w| *w <= 0.0 && w.is_finite()) && taken <= (1.0 - self.c_1 - self.c_mu).max(0.0) + slack,
                "negative weights",
            ),
            ((self.mu_eff * squares - 1.0).abs() <= slack, "mu_eff"),
            ((self.chi_n / chi - 1.0).abs() <= 0.01, "chi_n"),
            (self.eig_gap >= 1 && self.eig_gap <= gap, "eig_gap"),
        ] {
            if !good {
                return Err(Error::BadOption(what));
            }
        }
        Ok(())
    }
}

/// The bare iteration: [`Cma::ask`], evaluate [`Cma::samples`], [`Cma::tell`].
#[derive(Debug, Clone)]
pub struct Cma {
    n: usize,
    diagonal: bool,
    params: CmaParams,
    mean: Vec<f64>,
    sigma: f64,
    /// Full: n x n; diagonal: n.
    cov: Vec<f64>,
    p_sigma: Vec<f64>,
    p_c: Vec<f64>,
    generation: u64,
    /// Full: the symmetric root of C; diagonal: its diagonal.
    root: Vec<f64>,
    /// Square roots of the eigenvalues (ascending when full) and their vectors (rows; empty if diagonal).
    axes: Vec<f64>,
    vectors: Vec<f64>,
    decomposed: Option<u64>,
    first_scale: f64,
    z: Vec<f64>,
    y: Vec<f64>,
    x: Vec<f64>,
    asked: bool,
    last: Vec<f64>,
    recent: VecDeque<f64>,
    bests: VecDeque<f64>,
    medians: VecDeque<f64>,
    failed: bool,
}

impl Cma {
    pub fn new(params: CmaParams, diagonal: bool, mean: &[f64], sigma: f64, scales: Option<&[f64]>) -> Result<Self, Error> {
        let n = mean.len();
        if n == 0 {
            return Err(Error::Empty);
        }
        let lambda = params.lambda;
        if (!diagonal && n > MAX_CELLS / n) || lambda > MAX_CELLS / n {
            return Err(Error::TooLarge);
        }
        params.check(n)?;
        if mean.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFinite("mean"));
        }
        if !(sigma > 0.0 && sigma.is_finite()) {
            return Err(Error::BadOption("sigma0"));
        }
        let mut variances = vec![1.0; n];
        if let Some(s) = scales {
            if s.len() != n {
                return Err(Error::BadLength("scales"));
            }
            for (v, s) in variances.iter_mut().zip(s) {
                *v = s * s;
                if !(*s > 0.0 && *v >= f64::MIN_POSITIVE && v.is_finite()) {
                    return Err(Error::BadOption("scales"));
                }
            }
        }
        let first_scale = sigma * variances.iter().copied().fold(0.0, f64::max).sqrt();
        let cov = if diagonal {
            variances
        } else {
            let mut c = vec![0.0; n * n];
            for (i, v) in variances.iter().enumerate() {
                c[i * n + i] = *v;
            }
            c
        };
        Ok(Cma {
            n,
            diagonal,
            params,
            mean: mean.to_vec(),
            sigma,
            cov,
            p_sigma: vec![0.0; n],
            p_c: vec![0.0; n],
            generation: 0,
            root: Vec::new(),
            axes: Vec::new(),
            vectors: Vec::new(),
            decomposed: None,
            first_scale,
            z: Vec::new(),
            y: Vec::new(),
            x: Vec::new(),
            asked: false,
            last: Vec::new(),
            recent: VecDeque::new(),
            bests: VecDeque::new(),
            medians: VecDeque::new(),
            failed: false,
        })
    }

    /// Read only: [`Cma::new`] has checked them.
    ///
    /// ```compile_fail,E0616
    /// use nu_opt_evolutionary::*;
    /// let p = CmaParams::new(3, 7, true, false).unwrap();
    /// let mut c = Cma::new(p, false, &[0.1, 0.2, 0.3], 0.5, None).unwrap();
    /// c.params.mu = 100;
    /// ```
    pub fn params(&self) -> &CmaParams {
        &self.params
    }

    pub fn mean(&self) -> &[f64] {
        &self.mean
    }

    pub fn sigma(&self) -> f64 {
        self.sigma
    }

    /// C: n x n row-major, or its diagonal in the diagonal variant.
    pub fn cov(&self) -> &[f64] {
        &self.cov
    }

    pub fn p_sigma(&self) -> &[f64] {
        &self.p_sigma
    }

    pub fn p_c(&self) -> &[f64] {
        &self.p_c
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    /// The lambda points of the last `ask`, by rows; none before the first.
    pub fn samples(&self) -> &[f64] {
        &self.x
    }

    /// The longest over the shortest axis at the last decomposition (1 before the first).
    pub fn axis_ratio(&self) -> f64 {
        let (lo, hi) = self.extreme_axes();
        if self.axes.is_empty() {
            1.0
        } else {
            hi / lo
        }
    }

    fn extreme_axes(&self) -> (f64, f64) {
        self.axes.iter().fold((f64::INFINITY, 0.0), |(a, b), &v| (v.min(a), v.max(b)))
    }

    fn variance(&self, i: usize) -> f64 {
        if self.diagonal {
            self.cov[i]
        } else {
            self.cov[i * self.n + i]
        }
    }

    fn decompose(&mut self, cancel: &mut Cancel) -> Result<(), Stop> {
        let n = self.n;
        if self.diagonal {
            if self.cov.iter().any(|v| !(*v > 0.0 && v.is_finite())) {
                return Err(Stop::NumericalFailure);
            }
            self.axes = self.cov.iter().map(|v| v.sqrt()).collect();
            self.root = self.axes.clone();
        } else {
            let eig = sym_eig(n, &self.cov, cancel).map_err(|e| match e {
                EigError::Cancelled => Stop::Cancelled,
                _ => Stop::NumericalFailure,
            })?;
            if eig.values[0] <= 0.0 {
                return Err(Stop::ConditionCov);
            }
            self.axes = eig.values.iter().map(|v| v.sqrt()).collect();
            self.root = vec![0.0; n * n];
            // row i of the root = sum over k of (v_ki d_k) v_k, lower triangle, then mirrored
            for i in 0..n {
                if cancel() {
                    return Err(Stop::Cancelled);
                }
                let row = &mut self.root[i * n..i * n + i + 1];
                for (v, d) in eig.vectors.chunks_exact(n).zip(&self.axes) {
                    axpy(v[i] * d, &v[..=i], row);
                }
            }
            mirror(n, &mut self.root);
            self.vectors = eig.vectors;
        }
        self.decomposed = Some(self.generation);
        Ok(())
    }

    /// Draws the next generation.  `Err` names why it can't: nothing may be told then.
    pub fn ask(&mut self, draws: &mut Draws, cancel: &mut Cancel) -> Result<(), Stop> {
        self.asked = false;
        if self.failed {
            return Err(Stop::NumericalFailure);
        }
        let due = match self.decomposed {
            None => true,
            Some(g) => self.diagonal || self.generation - g >= self.params.eig_gap,
        };
        if due {
            self.decompose(cancel)?;
        }
        let n = self.n;
        for v in [&mut self.z, &mut self.y, &mut self.x] {
            v.resize(n * self.params.lambda, 0.0);
        }
        let mut meter = Meter::default();
        for some in self.z.chunks_mut(1 << 16) {
            meter.check(4 * some.len(), cancel)?;
            for z in some {
                *z = draws.normal().ok_or(Stop::DrawsExhausted)?;
            }
        }
        let mut meter = Meter::default();
        for ((z, y), x) in self.z.chunks_exact(n).zip(self.y.chunks_exact_mut(n)).zip(self.x.chunks_exact_mut(n)) {
            meter.check(if self.diagonal { n } else { n * n }, cancel)?;
            for i in 0..n {
                y[i] = if self.diagonal { self.root[i] * z[i] } else { dot(&self.root[i * n..(i + 1) * n], z) };
                x[i] = self.mean[i] + self.sigma * y[i];
            }
        }
        if self.x.iter().any(|v| !v.is_finite()) {
            return Err(Stop::NumericalFailure);
        }
        self.asked = true;
        Ok(())
    }

    /// The update from the ranking values of the points of the last `ask` (smaller is better).
    /// After an error nothing has changed, so `tell` can be called again.
    pub fn tell(&mut self, values: &[f64], cancel: &mut Cancel) -> Result<(), Error> {
        if !self.asked {
            return Err(Error::BadOption("tell without ask"));
        }
        if values.len() != self.params.lambda {
            return Err(Error::BadLength("values"));
        }
        let generation = self.generation + 1;
        let (mut mean, mut cov) = (self.mean.clone(), self.cov.clone());
        let (mut p_sigma, mut p_c) = (self.p_sigma.clone(), self.p_c.clone());
        let (n, p) = (self.n, &self.params);
        let nf = n as f64;
        let order = ranked(p.lambda, |i, j| compare(key(values[i]), key(values[j])), cancel).map_err(|_| Error::Cancelled)?;

        let mut step = vec![0.0; n];
        let mut white = vec![0.0; n];
        let mut meter = Meter::default();
        for (&k, &w) in order.iter().zip(&p.weights[..p.mu]) {
            meter.check(2 * n, cancel).map_err(|_| Error::Cancelled)?;
            axpy(w, &self.y[k * n..(k + 1) * n], &mut step);
            axpy(w, &self.z[k * n..(k + 1) * n], &mut white);
        }
        axpy(self.sigma, &step, &mut mean);

        let cs = p.c_sigma;
        let a = (cs * (2.0 - cs) * p.mu_eff).sqrt();
        for (v, w) in p_sigma.iter_mut().zip(&white) {
            *v = (1.0 - cs) * *v + a * w;
        }
        let length = dot(&p_sigma, &p_sigma).sqrt();
        let sigma = self.sigma * exp(cs / p.d_sigma * (length / p.chi_n - 1.0));
        let warm = (1.0 - pow(1.0 - cs, 2.0 * generation as f64)).sqrt();
        let h = length / warm < (1.4 + 2.0 / (nf + 1.0)) * p.chi_n;

        let cc = p.c_c;
        let b = if h { (cc * (2.0 - cc) * p.mu_eff).sqrt() } else { 0.0 };
        for (v, s) in p_c.iter_mut().zip(&step) {
            *v = (1.0 - cc) * *v + b * s;
        }
        let total: f64 = p.weights.iter().sum();
        let missing = if h { 0.0 } else { cc * (2.0 - cc) };
        let keep = 1.0 + p.c_1 * missing - p.c_1 - p.c_mu * total;
        // the terms factor * v v^T
        let mut terms: Vec<(f64, &[f64])> = vec![(p.c_1, &p_c)];
        for (&k, &w) in order.iter().zip(&p.weights) {
            let y = &self.y[k * n..(k + 1) * n];
            if w > 0.0 {
                terms.push((p.c_mu * w, y));
            } else if w < 0.0 {
                let z = &self.z[k * n..(k + 1) * n];
                let square = dot(z, z);
                if square > 0.0 {
                    terms.push((p.c_mu * w * nf / square, y));
                }
            }
        }
        if self.diagonal {
            for v in &mut cov {
                *v *= keep;
            }
            let mut meter = Meter::default();
            for (f, v) in terms {
                meter.check(n, cancel).map_err(|_| Error::Cancelled)?;
                for (c, x) in cov.iter_mut().zip(v) {
                    *c += f * x * x;
                }
            }
        } else {
            let mut meter = Meter::default();
            for i in 0..n {
                meter.check(terms.len() * (i + 1), cancel).map_err(|_| Error::Cancelled)?;
                let row = &mut cov[i * n..i * n + i + 1];
                for c in row.iter_mut() {
                    *c *= keep;
                }
                for (f, v) in &terms {
                    axpy(f * v[i], &v[..=i], row);
                }
            }
            mirror(n, &mut cov);
        }
        self.asked = false;
        self.generation = generation;
        (self.mean, self.cov, self.p_sigma, self.p_c) = (mean, cov, p_sigma, p_c);
        self.sigma = sigma;
        self.failed = !(sigma > 0.0 && sigma.is_finite())
            || self.mean.iter().any(|v| !v.is_finite())
            || (0..self.n).any(|i| !self.variance(i).is_finite());

        let (best, middle) = summary(values);
        let ratio = 30.0 * nf / self.params.lambda as f64;
        push(&mut self.recent, best, 10 + ratio.ceil() as usize);
        push(&mut self.bests, best, 20_000);
        push(&mut self.medians, middle, 20_000);
        self.last = values.iter().map(|&v| key(v)).collect();
        Ok(())
    }

    /// The stopping rules that hold after the last `tell`.
    pub fn stops(&self, tol_fun: f64, tol_x: f64) -> Vec<Stop> {
        let mut out = Vec::new();
        if self.generation == 0 {
            return out;
        }
        if self.failed {
            return vec![Stop::NumericalFailure];
        }
        let n = self.n;
        let ratio = 30.0 * n as f64 / self.params.lambda as f64;
        let full = self.recent.len() == 10 + ratio.ceil() as usize;
        if full && range(self.recent.iter().chain(&self.last)) < tol_fun {
            out.push(Stop::TolFun);
        }
        if (0..n).all(|i| {
            self.sigma * self.variance(i).max(0.0).sqrt() < tol_x && self.sigma * self.p_c[i].abs() < tol_x
        }) {
            out.push(Stop::TolX);
        }
        let (lo, hi) = self.extreme_axes();
        if self.sigma * hi > 1e4 * self.first_scale {
            out.push(Stop::TolXUp);
        }
        let axis = (self.generation % n as u64) as usize;
        let reach = 0.1 * self.sigma * self.axes[axis];
        let unmoved = if self.diagonal {
            self.mean[axis] + reach == self.mean[axis]
        } else {
            let b = &self.vectors[axis * n..(axis + 1) * n];
            self.mean.iter().zip(b).all(|(m, b)| m + reach * b == *m)
        };
        if unmoved {
            out.push(Stop::NoEffectAxis);
        }
        if (0..n).any(|i| {
            let m = self.mean[i];
            m + 0.2 * self.sigma * self.variance(i).max(0.0).sqrt() == m
        }) {
            out.push(Stop::NoEffectCoord);
        }
        if (hi / lo) * (hi / lo) > 1e14 {
            out.push(Stop::ConditionCov);
        }
        if full && range(self.recent.iter()) == 0.0 {
            out.push(Stop::EqualFunValues);
        }
        let window = (0.2 * self.generation as f64).ceil().max((120.0 + ratio).ceil()).min(20_000.0) as usize;
        if self.generation >= window as u64
            && no_progress(&self.bests, window)
            && no_progress(&self.medians, window)
        {
            out.push(Stop::Stagnation);
        }
        out
    }
}

fn mirror(n: usize, a: &mut [f64]) {
    for i in 0..n {
        for j in 0..i {
            a[j * n + i] = a[i * n + j];
        }
    }
}

fn push(q: &mut VecDeque<f64>, v: f64, cap: usize) {
    if q.len() == cap {
        q.pop_front();
    }
    q.push_back(v);
}

fn range<'a>(v: impl Iterator<Item = &'a f64>) -> f64 {
    let (lo, hi) = v.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &v| (a.min(v), b.max(v)));
    if lo == hi {
        0.0
    } else {
        hi - lo
    }
}

/// The median of the last 30% of the window is not smaller than that of the first 30%.
fn no_progress(q: &VecDeque<f64>, window: usize) -> bool {
    let k = window * 3 / 10;
    let from = q.len() - window.min(q.len());
    let mut first: Vec<f64> = q.range(from..from + k).copied().collect();
    let mut last: Vec<f64> = q.range(q.len() - k..).copied().collect();
    median(&mut last) >= median(&mut first)
}

/// `x` folded into [l, u] (the bounds may be infinite; if not, 2(u-l) must be finite); the identity inside.
pub fn reflect(x: f64, l: f64, u: f64) -> f64 {
    if x >= l && x <= u {
        return x;
    }
    let r = if l.is_finite() && u.is_finite() {
        let w = u - l;
        if w == 0.0 {
            return l;
        }
        // one mirror at the nearer bound: exact relative to the distance from it, not only to the width
        if x < l && l - x <= w {
            return (l + (l - x)).min(u);
        }
        if x > u && x - u <= w {
            return (u - (x - u)).max(l);
        }
        let t = if (x - l).is_finite() {
            (x - l).rem_euclid(2.0 * w)
        } else {
            2.0 * (0.5 * x - 0.5 * l).rem_euclid(w)
        };
        l + if t > w { 2.0 * w - t } else { t }
    } else if x < l {
        l + (l - x)
    } else {
        u - (x - u)
    };
    // rounding only; max and min keep l <= r <= u also for a NaN x
    r.max(l).min(u)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoundMode {
    /// f at the clipped point plus a quadratic penalty with adapted weights.
    Penalty,
    /// f at the reflected point.
    Reflect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Restarts {
    None,
    /// The population doubles at every restart.
    Ipop { max_restarts: u32 },
    /// The bi-population rule.
    Bipop { max_restarts: u32 },
}

#[derive(Debug, Clone, PartialEq)]
pub struct CmaOptions {
    /// `None`: [`default_lambda`].
    pub lambda: Option<usize>,
    /// Negative weights in the covariance update.
    pub active: bool,
    /// `None`: diagonal for n > 200.
    pub diagonal: Option<bool>,
    /// Initial standard deviations relative to `sigma0`.
    pub scales: Option<Vec<f64>>,
    pub bounds: BoundMode,
    pub tol_fun: f64,
    /// `None`: 1e-12 sigma0.
    pub tol_x: Option<f64>,
    pub restarts: Restarts,
    pub limits: Limits,
}

impl Default for CmaOptions {
    fn default() -> Self {
        CmaOptions {
            lambda: None,
            active: true,
            diagonal: None,
            scales: None,
            bounds: BoundMode::Penalty,
            tol_fun: 1e-12,
            tol_x: None,
            restarts: Restarts::None,
            limits: Limits::default(),
        }
    }
}

/// The adapted weights of the boundary penalty.
struct Penalty {
    /// The weights of the squares of lengths in units of `unit`, so that no square leaves the range of f64.
    gamma: Vec<f64>,
    /// The power of two next below sigma when the weights were set.
    unit: f64,
    set: bool,
    spreads: VecDeque<f64>,
}

impl Penalty {
    /// Adds the penalties of the samples of `cma` to `raw`.
    fn apply(&mut self, cma: &Cma, points: &[f64], raw: &[f64], lo: &[f64], hi: &[f64]) -> Vec<f64> {
        let (n, p) = (cma.n, &cma.params);
        let nf = n as f64;
        let mut finite: Vec<f64> = raw.iter().copied().filter(|v| v.is_finite()).collect();
        if finite.len() >= 2 {
            let mut quantile = |q: f64| {
                let at = q * (finite.len() - 1) as f64;
                let i = (at.floor() as usize).min(finite.len() - 2);
                let t = at - i as f64;
                let (_, &mut low, above) = finite.select_nth_unstable_by(i, f64::total_cmp);
                let high = above.iter().copied().min_by(f64::total_cmp).unwrap_or(low);
                (1.0 - t) * low + t * high
            };
            let cap = ((20.0 + 3.0 * nf) / p.lambda as f64).ceil().max(1.0) as usize;
            push(&mut self.spreads, quantile(0.75) - quantile(0.25), cap);
        }
        let outside = |j: usize| (lo[j] - cma.mean[j]).max(cma.mean[j] - hi[j]).max(0.0);
        let variance: Vec<f64> = (0..n).map(|j| cma.variance(j)).collect();
        if !self.set && cma.generation >= 1 && (0..n).any(|j| outside(j) > 0.0) {
            let mut s: Vec<f64> = self.spreads.iter().copied().collect();
            let delta = if s.is_empty() { 0.0 } else { median(&mut s) };
            let unit = f64::from_bits(cma.sigma.to_bits() & (0x7ff << 52)).max(f64::MIN_POSITIVE);
            let s = cma.sigma / unit;
            let g = 2.0 * delta / (s * s * (variance.iter().sum::<f64>() / nf));
            if g > 0.0 {
                self.gamma.fill(g.min(1e300));
                self.unit = unit;
                self.set = true;
            }
        }
        if !self.set {
            return raw.to_vec();
        }
        let reach = cma.sigma * (nf.sqrt() / p.mu_eff).max(1.0);
        let grow = pow(1.1, (p.mu_eff / (10.0 * nf)).max(1.0));
        let logs: Vec<f64> = variance.iter().map(|&v| ln(v)).collect();
        let mean_log = logs.iter().sum::<f64>() / nf;
        let mut factor = vec![0.0; n];
        for j in 0..n {
            if outside(j) > reach * variance[j].sqrt() {
                self.gamma[j] = (self.gamma[j] * grow).min(1e300);
            }
            factor[j] = self.gamma[j] / exp(0.9 * (logs[j] - mean_log));
        }
        let rows = points.chunks_exact(n).zip(cma.x.chunks_exact(n));
        raw.iter()
            .zip(rows)
            .map(|(&f, (inside, x))| {
                let square = |j: usize| {
                    let d = (inside[j] - x[j]) / self.unit;
                    factor[j] * d * d
                };
                let q: f64 = (0..n).map(square).sum();
                f + q / nf
            })
            .collect()
    }
}

/// lambda 2^k, if it is at most `limit`.
fn doubled(lambda: usize, k: u32, limit: usize) -> Option<usize> {
    1usize.checked_shl(k).and_then(|m| lambda.checked_mul(m)).filter(|&l| l <= limit)
}

/// CMA-ES from `x0` with initial step size `sigma0`; bounds may be infinite.
#[allow(clippy::too_many_arguments)]
pub fn minimize_cma(
    x0: &[f64],
    sigma0: f64,
    lower: &[f64],
    upper: &[f64],
    options: &CmaOptions,
    source: DrawSource,
    f: &mut Batch,
    cancel: &mut Cancel,
) -> Result<Solution, Error> {
    let n = x0.len();
    check_bounds(n, lower, upper, false)?;
    check_start(x0, lower, upper)?;
    let limits = &options.limits;
    limits.check()?;
    if !(sigma0 > 0.0 && sigma0.is_finite()) {
        return Err(Error::BadOption("sigma0"));
    }
    let tol_x = options.tol_x.unwrap_or(1e-12 * sigma0);
    if options.tol_fun.is_nan() {
        return Err(Error::BadOption("tol_fun"));
    }
    if tol_x.is_nan() {
        return Err(Error::BadOption("tol_x"));
    }
    let diagonal = options.diagonal.unwrap_or(n > 200);
    let lambda0 = options.lambda.unwrap_or_else(|| default_lambda(n));
    let scales = options.scales.as_deref();
    let start = |lambda: usize, mean: &[f64], sigma: f64| {
        Cma::new(CmaParams::new(n, lambda, options.active, diagonal)?, diagonal, mean, sigma, scales)
    };
    let mut cma = start(lambda0, x0, sigma0)?;
    let mut draws = Draws::new(source)?;
    let max_evals = limits.max_evals.unwrap_or(10_000 * n as u64);
    let max_generations = limits.max_generations.unwrap_or(u64::MAX);
    let boxed = lower.iter().chain(upper).all(|v| v.is_finite());

    let mut eval = Evaluator::new(f, n);
    let mut table = Table::new(limits.table_rows);
    let mut runs: Vec<Run> = Vec::new();
    let mut generations = 0u64;
    let mut stops;
    // of the bi-population rule: evaluations per regime, number of large restarts
    let (mut large_evals, mut small_evals, mut doublings) = (0u64, 0u64, 0u32);
    let mut small = false;
    let mut sigma = sigma0;

    if cancel() {
        return Ok(unstarted(x0, Stop::Cancelled));
    }
    let mut first = [0.0];
    eval.run(x0, &mut first);

    'runs: loop {
        let lambda = cma.params.lambda;
        let mut run = Run { lambda, sigma0: sigma, small, evals: 0, generations: 0, best: f64::INFINITY, stops: vec![] };
        let mut penalty = Penalty { gamma: vec![0.0; n], unit: 1.0, set: false, spreads: VecDeque::new() };
        // made at the first generation: a population that the budget doesn't allow needs none
        let (mut points, mut raw) = (Vec::new(), Vec::new());
        // true: the whole call ends here
        let finished = loop {
            // a rule of the table allows a restart, a limit of the whole call does not;
            // MaxEvals is one of this population only when a rule holds too
            let ruled = if run.stops.is_empty() { cma.stops(options.tol_fun, tol_x) } else { vec![] };
            let restartable = !ruled.is_empty();
            run.stops.extend(ruled);
            let mut over = false;
            for (holds, stop) in [
                (limits.hit(eval.best_f), Stop::Target),
                (eval.evals.saturating_add(lambda as u64) > max_evals, Stop::MaxEvals),
                (generations >= max_generations, Stop::MaxGenerations),
                (cancel(), Stop::Cancelled),
            ] {
                if holds {
                    note(&mut run.stops, stop);
                    over |= stop != Stop::MaxEvals;
                }
            }
            if !run.stops.is_empty() {
                break over || !restartable;
            }
            if let Err(stop) = cma.ask(&mut draws, cancel) {
                run.stops.push(stop);
                break matches!(stop, Stop::Cancelled | Stop::DrawsExhausted);
            }
            points.resize(n * lambda, 0.0);
            raw.resize(lambda, 0.0);
            for (i, (p, &x)) in points.iter_mut().zip(cma.samples()).enumerate() {
                let (l, u) = (lower[i % n], upper[i % n]);
                *p = match options.bounds {
                    BoundMode::Penalty => x.max(l).min(u),
                    BoundMode::Reflect => reflect(x, l, u),
                };
            }
            if points.iter().any(|v| !v.is_finite()) {
                run.stops.push(Stop::NumericalFailure);
                break false;
            }
            eval.run(&points, &mut raw);
            generations += 1;
            run.evals += lambda as u64;
            run.generations += 1;
            let told = match options.bounds {
                BoundMode::Penalty => cma.tell(&penalty.apply(&cma, &points, &raw, lower, upper), cancel),
                BoundMode::Reflect => cma.tell(&raw, cancel),
            };
            match told {
                Err(Error::Cancelled) => run.stops.push(Stop::Cancelled),
                other => other?,
            }
            let (gen_best, gen_median) = summary(&raw);
            run.best = run.best.min(gen_best);
            table.push(Row {
                run: runs.len() as u32,
                generation: generations,
                evals: eval.evals,
                best: eval.best_f,
                gen_best,
                gen_median,
                spread: cma.sigma(),
                aux: cma.axis_ratio(),
            });
        };
        if small {
            small_evals += run.evals;
        } else if !runs.is_empty() {
            large_evals += run.evals;
        }
        stops = run.stops.clone();
        runs.push(run);
        let allowed = match options.restarts {
            Restarts::None => break 'runs,
            Restarts::Ipop { max_restarts } | Restarts::Bipop { max_restarts } => max_restarts,
        };
        // a run that could not evaluate anything would fail again
        if finished || runs.last().is_some_and(|r| r.evals == 0) {
            break;
        }
        if runs.len() as u64 > allowed as u64 {
            stops.push(Stop::MaxRestarts);
            break;
        }
        let bipop = matches!(options.restarts, Restarts::Bipop { .. });
        small = bipop && small_evals < large_evals;
        let limit = MAX_CELLS / n;
        let grown = |k: u32| doubled(lambda0, k, limit);
        let next;
        if small {
            let (Some(u1), Some(u2)) = (draws.uniform(), draws.uniform()) else {
                stops.push(Stop::DrawsExhausted);
                break;
            };
            let ratio = grown(doublings).unwrap_or(limit) as f64 / (2.0 * lambda0 as f64);
            next = ((lambda0 as f64 * pow(ratio, u1 * u1)).floor() as usize).clamp(2, limit);
            sigma = sigma0 * pow(10.0, -2.0 * u2);
        } else {
            doublings += 1;
            sigma = sigma0;
            match grown(doublings) {
                Some(l) => next = l,
                None => {
                    stops.push(Stop::PopulationLimit);
                    break;
                }
            }
        }
        let mut mean = x0.to_vec();
        if boxed {
            for (i, m) in mean.iter_mut().enumerate() {
                let Some(u) = draws.uniform() else {
                    stops.push(Stop::DrawsExhausted);
                    break 'runs;
                };
                *m = (lower[i] + u * (upper[i] - lower[i])).min(upper[i]);
            }
        }
        if sigma <= 0.0 {
            note(&mut stops, Stop::NumericalFailure);
            break;
        }
        cma = start(next, &mean, sigma)?;
    }

    let mean = (0..n)
        .map(|i| match options.bounds {
            BoundMode::Penalty => cma.mean[i].max(lower[i]).min(upper[i]),
            BoundMode::Reflect => reflect(cma.mean[i], lower[i], upper[i]),
        })
        .collect();
    let (table, table_truncated) = table.finish();
    let mut solution = Solution {
        x: eval.best_x.clone(),
        f: eval.best_f,
        violation: 0.0,
        evals: eval.evals,
        constraint_evals: 0,
        generations,
        stops,
        runs,
        table,
        table_truncated,
        mean,
        polish: None,
    };
    if let Some(p) = &limits.polish {
        p.run(&mut solution, lower, upper, &[], &mut |points, values, _| eval.run_counted(points, values), cancel);
    }
    Ok(solution)
}

/// The answer of a call that was cancelled before its first evaluation.
pub(crate) fn unstarted(x0: &[f64], stop: Stop) -> Solution {
    Solution {
        x: x0.to_vec(),
        f: f64::INFINITY,
        violation: 0.0,
        evals: 0,
        constraint_evals: 0,
        generations: 0,
        stops: vec![stop],
        runs: vec![],
        table: vec![],
        table_truncated: false,
        mean: vec![],
        polish: None,
    }
}

#[cfg(test)]
mod tests {
    use super::doubled;

    /// A population ends at what the address space holds, not before and not by a wrapped product.
    #[test]
    fn a_population_ends_at_the_address_space() {
        let limit = usize::MAX / 3;
        assert_eq!((doubled(5, 0, limit), doubled(5, 40, limit)), (Some(5), Some(5 << 40)));
        assert_eq!((doubled(5, usize::BITS - 3, limit), doubled(5, usize::BITS - 1, limit)), (None, None));
        assert_eq!((doubled(5, usize::BITS, limit), doubled(1, usize::BITS - 2, limit)), (None, Some(1 << (usize::BITS - 2))));
    }
}
