//! Fits of y = f(x, b) + error: the problem, the search, the covariance.

use crate::dist;
use crate::linalg::{dot, norm, Matrix, Svd};
use crate::lm::{active, cost, factor, gradient, minimise, reweight, Certificate, Loss, Residuals, Settings};
use crate::model::{typical_step, Evaluator, Model, Rows, Step, Steps};
use crate::Error;

/// The data: `x` holds n rows of `k` regressors, `y` the n responses, `sy` their standard deviations.
#[derive(Clone, Copy, Debug)]
pub struct Data<'a> {
    pub x: &'a [f64],
    pub k: usize,
    pub y: &'a [f64],
    pub sy: Option<&'a [f64]>,
}

/// What `sy` means.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Errors {
    /// Known up to a common factor, which is estimated from the residuals: covariance s^2 (J'WJ)^-1, t law.
    Relative,
    /// The standard deviations themselves: covariance (J'WJ)^-1, normal law.
    Absolute,
}

/// What to do with a row that contains NaN.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Nan {
    Error,
    Omit,
}

/// The unit of a robust loss, for the weighted residuals (y - f)/sy.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Scale {
    /// The number s in s^2 rho((r/s)^2).
    Fixed(f64),
    /// s = (tuning constant) * median|r| / 0.6745, found together with the fit.
    Mad(f64),
}

/// How the derivative of the projected residuals is formed when linear parameters are eliminated.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Separable {
    /// Golub and Pereyra's full derivative.
    Full,
    /// Kaufman's approximation: the second of the two terms is left out.
    Kaufman,
}

#[derive(Clone)]
pub struct FitOptions<'a> {
    pub errors: Errors,
    pub nan: Nan,
    pub loss: Loss,
    pub scale: Scale,
    /// (lower, upper) for every parameter; infinities allowed.
    pub bounds: Option<Vec<(f64, f64)>>,
    /// Parameters held at their start values.
    pub fixed: Vec<usize>,
    /// Parameters in which the model is linear, to be eliminated. The model is then evaluated with these set to 0 and to 1, so it
    /// must be in units where 1 counts: from about 1e12 times larger values on the steps are lost in rounding errors, and the
    /// fit ends as `Stalled` or its profile limits as `Edge` (SPEC.md, 4).
    pub linear: Vec<usize>,
    pub separable: Separable,
    pub geodesic: bool,
    pub max_iter: usize,
    /// The first trust radius, as a multiple of the scaled length |D b0| of the start. With an extreme one (1e-300) the search can stay at the
    /// start; the status is then `Stalled`.
    pub radius: f64,
    /// Relative offset below which a point counts as converged.
    pub offset_tol: f64,
    /// Singular values of the column-scaled Jacobian below this fraction of the largest count as zero.
    pub rank_tol: f64,
    /// Natural sizes of the parameters, for difference steps; found from the data when absent.
    pub typical: Option<Vec<f64>>,
    /// Compare the caller's derivative in b with differences at the start.
    pub check_derivative: bool,
    pub stop: &'a dyn Fn() -> bool,
}

impl Default for FitOptions<'_> {
    fn default() -> Self {
        FitOptions {
            errors: Errors::Relative,
            nan: Nan::Error,
            loss: Loss::Squared,
            scale: Scale::Fixed(1.0),
            bounds: None,
            fixed: Vec::new(),
            linear: Vec::new(),
            separable: Separable::Full,
            geodesic: false,
            max_iter: 1000,
            radius: 1.0,
            offset_tol: 1e-3,
            rank_tol: 1e-10,
            typical: None,
            check_derivative: false,
            stop: &crate::never,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The certificate passes: the point is stationary to within `offset_tol`. Look at `Fit::rank` too: if it is below `Fit::free`, a direction is
    /// undetermined here, and the point need not be a minimum (for example b0 exp(-b1 x) + b2 started at zeros, SPEC.md, 3).
    Converged,
    /// The certificate passes, and there are no more rows than free parameters: nothing is left to estimate errors from. With fewer rows
    /// than parameters this says nothing about the residuals: they need not be 0.
    Interpolates,
    /// The search ended, but the certificate does not pass.
    Stalled,
    /// The limit on iterations was reached and the certificate does not pass.
    IterationLimit,
}

/// The Jacobian at the solution, factored, with the rank decision.
#[derive(Clone, Debug)]
pub(crate) struct Factor {
    /// The parameters that have a column: neither fixed nor pressed against a bound.
    pub free: Vec<usize>,
    /// Norms of the columns of the weighted Jacobian.
    pub size: Vec<f64>,
    pub s: Vec<f64>,
    pub v: Matrix,
    pub rank: usize,
}

/// A rounding error is taken to be below this, relative to the number.
pub(crate) const ROUNDING: f64 = 4.0 * f64::EPSILON;

/// Residuals up to this many times their rounding errors are worth a correcting step.
const NEARLY: f64 = 1e3;

/// A component of a unit vector in the null space above this makes a parameter undetermined.
const NULL_TOL: f64 = 1e-6;

/// A difference derivative with a larger estimated relative error is not good enough for a certificate.
pub(crate) const ROUGH: f64 = 1e-3;

impl Factor {
    /// |S^-1 V' D^-1 g| for a gradient g in the parameters (its entries for `free`): the standard error of
    /// g'b in units of s; infinite if g has a component in an undetermined direction.
    pub fn length(&self, g: &[f64]) -> f64 {
        let c = self.parts(&self.free.iter().map(|&k| g[k]).collect::<Vec<_>>());
        let len = norm(&self.free.iter().zip(&self.size).map(|(&k, s)| g[k] / s).collect::<Vec<_>>());
        if len == 0.0 {
            return 0.0;
        }
        if c[self.rank..].iter().any(|c| c.abs() > NULL_TOL * len) {
            return f64::INFINITY;
        }
        norm(&c[..self.rank])
    }

    /// The components of V' D^-1 g along the singular directions, for the entries of g in `free`: divided by the singular value in the
    /// determined ones.
    pub fn parts(&self, g: &[f64]) -> Vec<f64> {
        let w: Vec<f64> = g.iter().zip(&self.size).map(|(g, s)| g / s).collect();
        (0..w.len()).map(|m| dot(self.v.col(m), &w) / if m < self.rank { self.s[m] } else { 1.0 }).collect()
    }

    /// Row a of (J'J)^+ J' in the determined directions, for position a in `free` and the matrix J that was factored: how the
    /// parameter follows the rows.
    pub fn solution_row(&self, jac: &Matrix, a: usize) -> Vec<f64> {
        let mut out = vec![0.0; jac.rows];
        let coef: Vec<f64> = (0..self.rank).map(|m| self.v.get(a, m) / self.size[a] / self.s[m]).collect();
        for k in 0..self.free.len() {
            let t = (0..self.rank).map(|m| coef[m] * self.v.get(k, m) / self.s[m]).sum::<f64>();
            for (o, j) in out.iter_mut().zip(jac.col(k)) {
                *o += t * (j / self.size[k]);
            }
        }
        out
    }

    /// How far an error of 1 in entry a of a gradient moves `length`, in the determined directions.
    pub fn reach(&self, a: usize) -> f64 {
        norm(&(0..self.rank).map(|m| self.v.get(a, m) / self.s[m]).collect::<Vec<_>>()) / self.size[a]
    }

    /// sigma * length(g); an undetermined direction stays infinite when sigma is 0.
    pub fn error(&self, sigma: f64, g: &[f64]) -> f64 {
        let l = self.length(g);
        if l.is_infinite() { l } else { sigma * l }
    }

    /// Entry (a, b) of sigma^2 (J'J)^+ for positions a, b in `free`; infinite or NaN where it is not determined.
    pub fn entry(&self, sigma: f64, a: usize, b: usize) -> f64 {
        let open = |a: usize| (self.rank..self.free.len()).any(|m| self.v.get(a, m).abs() > NULL_TOL);
        if open(a) || open(b) {
            return if a == b { f64::INFINITY } else { f64::NAN };
        }
        (0..self.rank).map(|m| (self.v.get(a, m) / self.s[m]) * (self.v.get(b, m) / self.s[m])).sum::<f64>() * (sigma / self.size[a]) * (sigma / self.size[b])
    }
}

/// The result of a fit. Vectors over the parameters have one entry for every parameter, fixed ones included.
#[derive(Clone, Debug)]
pub struct Fit {
    pub status: Status,
    pub params: Vec<f64>,
    /// sum ((y - f)/sy)^2 over the rows used.
    pub rss: f64,
    /// The minimised sum s^2 rho((r/s)^2); equal to `rss` for the squared loss.
    pub cost: f64,
    /// The rows of the data that were used (others had a NaN).
    pub rows: Vec<usize>,
    /// f(x_i, params), for the rows used.
    pub fitted: Vec<f64>,
    /// (y_i - f_i)/sy_i, for the rows used.
    pub residuals: Vec<f64>,
    /// Diagonal of the hat matrix, for the rows used; `None` if the fit interpolates.
    pub leverage: Option<Vec<f64>>,
    pub certificate: Certificate,
    pub iterations: usize,
    pub evaluations: usize,
    pub jacobians: usize,
    /// Rank of the weighted Jacobian in the free parameters.
    pub rank: usize,
    /// Number of parameters neither fixed nor pressed against a bound.
    pub free: usize,
    /// Parameters pressed against one of their bounds: they are held fixed in the inference.
    pub at_bound: Vec<usize>,
    /// Directions in parameter space (largest entry 1) along which the fit does not change to first order.
    pub undetermined: Vec<Vec<f64>>,
    /// Rows used less rank.
    pub dof: usize,
    /// Residual standard deviation sqrt(rss / dof); `None` without degrees of freedom.
    pub s: Option<f64>,
    /// The factor on (J'WJ)^-1 in `covariance`, as a standard deviation: s, 1 for absolute errors, or the one
    /// of the M-estimator for a robust loss. `None` if no errors can be given.
    pub sigma: Option<f64>,
    /// The scale s of the loss that was used.
    pub loss_scale: Option<f64>,
    /// Zero for fixed parameters and those at a bound; infinite variance for undetermined ones.
    pub covariance: Option<Matrix>,
    pub correlation: Option<Matrix>,
    /// Standard errors: 0 for fixed parameters, NaN for those at a bound, infinite for undetermined ones.
    pub std_errors: Option<Vec<f64>>,
    /// Degrees of freedom of the t law for limits; infinite (normal law) for absolute errors.
    pub nu: f64,
    pub(crate) factor: Factor,
    /// The weighted Jacobian in the free parameters.
    pub(crate) jac: Matrix,
    /// The size of every weighted row: of the datum or, if larger, of the fitted value.
    pub(crate) size: Vec<f64>,
    pub(crate) parameters: usize,
}

/// A point with its values, Jacobian and certificate, in the units of `Clean`.
pub(crate) struct Judged {
    pub f: Vec<f64>,
    /// w (f - y).
    pub r: Vec<f64>,
    /// The weighted Jacobian in the parameters `free`.
    pub jac: Matrix,
    pub free: Vec<usize>,
    pub at_bound: Vec<usize>,
    pub certificate: Certificate,
    /// The rank, counted with the weights of a robust loss.
    pub weighted_rank: usize,
    pub rough: f64,
    /// The norms of the errors of the columns of `jac`.
    pub errors: Vec<f64>,
    /// How far the errors of the values can move the sum of squares.
    pub blur: f64,
    /// The norm of the rounding errors of `r`.
    pub level: f64,
}

/// The columns `keep` of a matrix.
fn pick(m: &Matrix, keep: &[usize]) -> Result<Matrix, Error> {
    let mut out = Matrix::zeros(m.rows, keep.len())?;
    for (c, &from) in keep.iter().enumerate() {
        out.col_mut(c).copy_from_slice(m.col(from));
    }
    Ok(out)
}

/// A model with its data and options.
#[derive(Clone)]
pub struct Problem<'a> {
    pub model: &'a dyn Model,
    pub data: Data<'a>,
    pub options: FitOptions<'a>,
}

/// The rows in use, scaled so that the largest |y/sy| is about 1.
pub(crate) struct Clean {
    pub rows: Vec<usize>,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    /// 1/sy, times `unit`.
    pub w: Vec<f64>,
    pub unit: f64,
    /// 4 eps |w y|, row by row: the rounding errors of the data.
    pub floor: Vec<f64>,
}

impl Clean {
    pub fn rows<'b>(&'b self, k: usize) -> Rows<'b> {
        Rows::new(&self.x, self.y.len(), k).unwrap_or(crate::model::NO_ROWS)
    }

    /// Rounding errors of a residual of common size: the median, or the root mean square if that is 0. One row with a tiny
    /// sy does not count.
    fn typical_floor(&self) -> f64 {
        let m = mad(&self.floor);
        if m > 0.0 { m } else { norm(&self.floor) / (self.floor.len() as f64).sqrt() }
    }
}

/// What a search ends with, before any inference.
pub(crate) struct Core {
    pub b: Vec<f64>,
    pub iterations: usize,
    pub exhausted: bool,
    pub scale: f64,
    pub steps: Vec<Step>,
}

/// Residuals w (f - y) as a function of the parameters `which`, the others held.
struct Plain<'a, 'b> {
    ev: &'b mut Evaluator<'a>,
    x: Rows<'b>,
    c: &'b Clean,
    b: Vec<f64>,
    which: Vec<usize>,
    f: Vec<f64>,
    /// The parameters that `f` belongs to.
    at: Vec<f64>,
    steps: Vec<Step>,
    mode: Steps,
    bounds: Option<&'b [(f64, f64)]>,
}

/// The difference steps to begin with: those of the caller's natural sizes, or none.
fn first_steps(typical: &Option<Vec<f64>>, b: &[f64]) -> Vec<Step> {
    match typical {
        Some(t) => b.iter().zip(t).map(|(b, t)| typical_step(*b, *t)).collect(),
        None => vec![Step::default(); b.len()],
    }
}

/// Forget the steps that were learned; false if there are none.
fn refresh(steps: &mut [Step], mode: Steps) -> bool {
    let any = mode == Steps::Learn && steps.iter().any(|s| s.h > 0.0);
    if any {
        steps.fill(Step::default());
    }
    any
}

impl Residuals for Plain<'_, '_> {
    fn len(&self) -> usize {
        self.c.y.len()
    }
    fn dim(&self) -> usize {
        self.which.len()
    }
    fn refresh(&mut self) -> bool {
        refresh(&mut self.steps, self.mode)
    }
    fn resid(&mut self, t: &[f64], r: &mut [f64]) -> Result<bool, Error> {
        for (&k, v) in self.which.iter().zip(t) {
            self.b[k] = *v;
        }
        self.at.clear();
        let ok = self.ev.eval(self.x, &self.b, &mut self.f)?;
        self.at.clone_from(&self.b);
        for i in 0..r.len() {
            r[i] = self.c.w[i] * (self.f[i] - self.c.y[i]);
        }
        Ok(ok && r.iter().all(|v| v.is_finite()))
    }
    fn jac(&mut self, t: &[f64], r: &[f64]) -> Result<Option<Matrix>, Error> {
        for (&k, v) in self.which.iter().zip(t) {
            self.b[k] = *v;
        }
        // the values at t are mostly still there from the residuals
        let _ = r;
        if self.at != self.b {
            self.at.clear();
            if !self.ev.eval(self.x, &self.b, &mut self.f)? {
                return Ok(None);
            }
            self.at.clone_from(&self.b);
        }
        let j = self.ev.jac_b(self.x, &self.b, &self.f, &self.c.w, &self.which, &mut self.steps, self.mode, self.bounds)?;
        Ok(j.and_then(|j| weighted(j, &self.c.w)))
    }
}

/// diag(w) J; `None` if that is not finite.
fn weighted(mut j: Matrix, w: &[f64]) -> Option<Matrix> {
    for c in 0..j.cols {
        for (v, w) in j.col_mut(c).iter_mut().zip(w) {
            *v *= w;
        }
    }
    j.data.iter().all(|v| v.is_finite()).then_some(j)
}

/// Variable projection: the residual of the best linear parameters for given nonlinear ones.
struct Projected<'a, 'b> {
    ev: &'b mut Evaluator<'a>,
    x: Rows<'b>,
    c: &'b Clean,
    b: Vec<f64>,
    nonlinear: Vec<usize>,
    linear: Vec<usize>,
    kind: Separable,
    steps: Vec<Step>,
    mode: Steps,
    bounds: Option<&'b [(f64, f64)]>,
}

/// min |r0 + Phi c|: the columns' norms, Q (as the columns U of an orthonormal basis), and the solution.
struct Linear {
    c: Vec<f64>,
    size: Vec<f64>,
    u: Matrix,
    svd: Svd,
    rank: usize,
}

impl Projected<'_, '_> {
    /// Phi (weighted) and the weighted residual at c = 0, from the model at c = 0 and at the unit vectors.
    fn basis(&mut self) -> Result<Option<(Matrix, Vec<f64>)>, Error> {
        let n = self.c.y.len();
        let mut b = self.b.clone();
        for &k in &self.linear {
            b[k] = 0.0;
        }
        let mut f0 = vec![0.0; n];
        if !self.ev.eval(self.x, &b, &mut f0)? {
            return Ok(None);
        }
        let mut phi = Matrix::zeros(n, self.linear.len())?;
        let mut f = vec![0.0; n];
        for (c, &k) in self.linear.iter().enumerate() {
            b[k] = 1.0;
            let ok = self.ev.eval(self.x, &b, &mut f)?;
            b[k] = 0.0;
            if !ok {
                return Ok(None);
            }
            for (p, (a, z)) in phi.col_mut(c).iter_mut().zip(f.iter().zip(&f0)) {
                *p = a - z;
            }
        }
        let r0: Vec<f64> = (0..n).map(|i| self.c.w[i] * (f0[i] - self.c.y[i])).collect();
        Ok(weighted(phi, &self.c.w).filter(|_| r0.iter().all(|v| v.is_finite())).map(|p| (p, r0)))
    }

    /// Solve for the linear parameters at the nonlinear ones `t`, and leave them in `self.b`.
    fn solve(&mut self, t: &[f64]) -> Result<Option<Linear>, Error> {
        for (&k, v) in self.nonlinear.iter().zip(t) {
            self.b[k] = *v;
        }
        let Some((phi, r0)) = self.basis()? else { return Ok(None) };
        let (n, q) = (phi.rows, phi.cols);
        let fac = factor(phi.clone(), &r0, self.ev.stop)?;
        let rank = fac.rank(n.max(q) as f64 * f64::EPSILON, &[]);
        let mut c = vec![0.0; q];
        let mut u = Matrix::zeros(n, rank)?;
        for m in 0..rank {
            let s = fac.svd.s[m];
            for k in 0..q {
                let v = fac.svd.v.get(k, m) / fac.size[k] / s;
                for (x, p) in u.col_mut(m).iter_mut().zip(phi.col(k)) {
                    *x += v * p;
                }
            }
        }
        // orthonormal to working accuracy, whatever the condition of Phi: Gram-Schmidt twice
        for _ in 0..2 {
            for m in 0..rank {
                if (self.ev.stop)() {
                    return Err(Error::Cancelled);
                }
                let (left, right) = u.data.split_at_mut(m * n);
                let w = &mut right[..n];
                for prev in left.chunks_exact(n) {
                    let t = dot(prev, w);
                    for (x, y) in w.iter_mut().zip(prev) {
                        *x -= t * y;
                    }
                }
                let len = norm(w);
                if len > 0.0 {
                    for x in w.iter_mut() {
                        *x /= len;
                    }
                }
            }
        }
        for m in 0..rank {
            let z = -fac.projection(m) / fac.svd.s[m];
            for (k, v) in c.iter_mut().enumerate() {
                *v += z * fac.svd.v.get(k, m) / fac.size[k];
            }
        }
        for (&k, v) in self.linear.iter().zip(&c) {
            self.b[k] = *v;
        }
        Ok(c.iter().all(|v| v.is_finite()).then_some(Linear { c, size: fac.size, u, svd: fac.svd, rank }))
    }
}

/// w - U U'w
fn project_out(u: &Matrix, w: &mut [f64]) {
    for _ in 0..2 {
        for m in 0..u.cols {
            let t = dot(u.col(m), w);
            for (x, y) in w.iter_mut().zip(u.col(m)) {
                *x -= t * y;
            }
        }
    }
}

impl Residuals for Projected<'_, '_> {
    fn len(&self) -> usize {
        self.c.y.len()
    }
    fn dim(&self) -> usize {
        self.nonlinear.len()
    }
    fn refresh(&mut self) -> bool {
        refresh(&mut self.steps, self.mode)
    }
    fn resid(&mut self, t: &[f64], r: &mut [f64]) -> Result<bool, Error> {
        if self.solve(t)?.is_none() {
            return Ok(false);
        }
        let ok = self.ev.eval(self.x, &self.b, r)?;
        for i in 0..r.len() {
            r[i] = self.c.w[i] * (r[i] - self.c.y[i]);
        }
        Ok(ok && r.iter().all(|v| v.is_finite()))
    }
    fn jac(&mut self, t: &[f64], r: &[f64]) -> Result<Option<Matrix>, Error> {
        let Some(l) = self.solve(t)? else { return Ok(None) };
        let n = self.c.y.len();
        let mut f = vec![0.0; n];
        if !self.ev.eval(self.x, &self.b, &mut f)? {
            return Ok(None);
        }
        let b = self.b.clone();
        let whole = self.ev.jac_b(self.x, &b, &f, &self.c.w, &self.nonlinear, &mut self.steps, self.mode, self.bounds)?;
        let Some(mut j) = whole.and_then(|j| weighted(j, &self.c.w)) else { return Ok(None) };
        for k in 0..j.cols {
            project_out(&l.u, j.col_mut(k));
        }
        if self.kind == Separable::Kaufman {
            return Ok(Some(j));
        }
        // the second term, -U S^-1 V' (D_k' r): D_k has the columns d phi_m / d a_k = d f/d a_k (c = e_m) - (c = 0)
        let q = self.linear.len();
        let mut at = b.clone();
        for &k in &self.linear {
            at[k] = 0.0;
        }
        let mut dphi_r = Matrix::zeros(q, self.nonlinear.len())?;
        let mut zero: Option<Matrix> = None;
        for m in 0..=q {
            if m > 0 {
                at[self.linear[m - 1]] = 1.0;
            }
            let ok = self.ev.eval(self.x, &at, &mut f)?;
            let jm = if ok { self.ev.jac_b(self.x, &at, &f, &self.c.w, &self.nonlinear, &mut self.steps, Steps::Given, self.bounds)? } else { None };
            if m > 0 {
                at[self.linear[m - 1]] = 0.0;
            }
            let Some(jm) = jm.and_then(|j| weighted(j, &self.c.w)) else { return Ok(None) };
            if let Some(z) = &zero {
                for k in 0..self.nonlinear.len() {
                    let v = jm.col(k).iter().zip(z.col(k)).zip(r).map(|((a, b), r)| (a - b) * r).sum();
                    dphi_r.set(m - 1, k, v);
                }
            } else {
                zero = Some(jm);
            }
        }
        for k in 0..self.nonlinear.len() {
            for m in 0..l.rank {
                let z: f64 = (0..q).map(|c| l.svd.v.get(c, m) * dphi_r.get(c, k) / l.size[c]).sum::<f64>() / l.svd.s[m];
                for (x, u) in j.col_mut(k).iter_mut().zip(l.u.col(m)) {
                    *x -= z * u;
                }
            }
        }
        debug_assert_eq!(l.c.len(), q);
        Ok(j.data.iter().all(|v| v.is_finite()).then_some(j))
    }
}

/// median of |r|, divided by the 3/4 quantile of the normal law (statsmodels' `mad` about zero).
pub(crate) fn mad(r: &[f64]) -> f64 {
    const QUARTILE: f64 = 0.674_489_750_196_081_7;
    let mut a: Vec<f64> = r.iter().map(|v| v.abs()).collect();
    if a.is_empty() {
        return 0.0;
    }
    a.sort_by(f64::total_cmp);
    let h = a.len() / 2;
    let m = if a.len() % 2 == 1 { a[h] } else { 0.5 * (a[h - 1] + a[h]) };
    m / QUARTILE
}

impl<'a> Problem<'a> {
    pub fn new(model: &'a dyn Model, data: Data<'a>) -> Self {
        Problem { model, data, options: FitOptions::default() }
    }

    pub(crate) fn clean(&self, p: usize) -> Result<Clean, Error> {
        let d = &self.data;
        let n = d.y.len();
        if n == 0 {
            return Err(Error::Empty("there are no data"));
        }
        if p == 0 {
            return Err(Error::Empty("there are no parameters"));
        }
        if n.checked_mul(d.k) != Some(d.x.len()) {
            return Err(Error::Shape("x must have as many rows as y has entries"));
        }
        if d.sy.is_some_and(|s| s.len() != n) {
            return Err(Error::Shape("sy must have as many entries as y"));
        }
        crate::entries(n, p.max(d.k))?;
        let mut c = Clean { rows: vec![], x: vec![], y: vec![], w: vec![], unit: 1.0, floor: vec![] };
        for i in 0..n {
            let row = &d.x[i * d.k..(i + 1) * d.k];
            let sy = d.sy.map_or(1.0, |s| s[i]);
            if row.iter().chain([&d.y[i], &sy]).any(|v| v.is_nan()) {
                if self.options.nan == Nan::Omit {
                    continue;
                }
                return Err(Error::BadData { row: i });
            }
            if row.iter().any(|v| v.is_infinite()) || d.y[i].is_infinite() {
                return Err(Error::BadData { row: i });
            }
            if !(sy > 0.0 && sy.is_finite() && (1.0 / sy).is_finite()) {
                return Err(Error::BadSigma { row: i });
            }
            c.rows.push(i);
            c.x.extend_from_slice(row);
            c.y.push(d.y[i]);
            c.w.push(1.0 / sy);
        }
        if c.y.is_empty() {
            return Err(Error::Empty("every row has a NaN"));
        }
        let top = c.y.iter().zip(&c.w).map(|(y, w)| (y * w).abs()).fold(0.0, f64::max);
        if !top.is_finite() {
            return Err(Error::Option("y/sy overflows"));
        }
        if top > 0.0 {
            c.unit = 2f64.powi(-(top.log2().floor().clamp(-1000.0, 1000.0) as i32));
            for w in &mut c.w {
                *w *= c.unit;
            }
            if c.w.iter().any(|w| !w.is_finite() || *w == 0.0) {
                return Err(Error::Option("the ratios y/sy and 1/sy cannot be scaled into the range of doubles"));
            }
        }
        c.floor = c.y.iter().zip(&c.w).map(|(y, w)| ROUNDING * (y * w).abs()).collect();
        Ok(c)
    }

    /// Check the options against the number of parameters; returns which parameters move, linear ones apart.
    pub(crate) fn split(&self, b0: &[f64]) -> Result<(Vec<usize>, Vec<usize>), Error> {
        let (o, p) = (&self.options, b0.len());
        if b0.iter().any(|v| !v.is_finite()) {
            return Err(Error::Option("the start values must be finite"));
        }
        if o.fixed.iter().chain(&o.linear).any(|&k| k >= p) {
            return Err(Error::Empty("there is no parameter with this number"));
        }
        if let Some(w) = &o.bounds {
            if w.len() != p {
                return Err(Error::Shape("bounds must have one pair for every parameter"));
            }
            for (k, (lo, hi)) in w.iter().enumerate() {
                if !(b0[k] >= *lo && b0[k] <= *hi) {
                    return Err(Error::OutsideBounds { parameter: k });
                }
            }
        }
        if o.typical.as_ref().is_some_and(|t| t.len() != p || t.iter().any(|v| !(*v > 0.0 && v.is_finite()))) {
            return Err(Error::Option("typical needs one positive number for every parameter"));
        }
        if !(o.offset_tol > 0.0 && o.offset_tol.is_finite()) || !(o.rank_tol >= 0.0 && o.rank_tol < 1.0) || o.max_iter == 0 || !(o.radius > 0.0 && o.radius.is_finite()) {
            return Err(Error::Option("offset_tol, rank_tol, max_iter or radius is out of range"));
        }
        let (Scale::Fixed(s) | Scale::Mad(s)) = o.scale;
        if !(s > 0.0 && s.is_finite()) {
            return Err(Error::Option("the scale of the loss must be positive"));
        }
        let mut free = vec![true; p];
        for &k in &o.fixed {
            free[k] = false;
        }
        if let Some(w) = &o.bounds {
            // lower = upper is a fixed parameter
            for k in 0..p {
                free[k] &= w[k].0 < w[k].1;
            }
        }
        let mut linear: Vec<usize> = o.linear.iter().copied().filter(|&k| free[k]).collect();
        linear.sort_unstable();
        linear.dedup();
        if !linear.is_empty() {
            if o.loss != Loss::Squared {
                return Err(Error::Option("linear parameters can only be eliminated for the squared loss"));
            }
            if o.bounds.as_ref().is_some_and(|w| linear.iter().any(|&k| w[k].0 > f64::NEG_INFINITY || w[k].1 < f64::INFINITY)) {
                return Err(Error::Option("a parameter with bounds cannot be eliminated as linear"));
            }
        }
        let rest = (0..p).filter(|k| free[*k] && linear.binary_search(k).is_err()).collect();
        Ok((rest, linear))
    }

    /// All y zero: they give no unit, so take the size of the model at `b`. Only the range of doubles depends on it.
    pub(crate) fn settle(&self, ev: &mut Evaluator<'a>, c: &mut Clean, b: &[f64]) -> Result<(), Error> {
        if c.y.iter().any(|y| *y != 0.0) {
            return Ok(());
        }
        let mut f = vec![0.0; c.y.len()];
        if !ev.eval(c.rows(self.data.k), b, &mut f)? {
            return Err(Error::NonFiniteStart);
        }
        let top = f.iter().zip(&c.w).map(|(f, w)| (f * w).abs()).fold(0.0, f64::max);
        if top > 0.0 && top.is_finite() {
            let unit = 2f64.powi(-(top.log2().floor().clamp(-1000.0, 1000.0) as i32));
            if c.w.iter().all(|w| (w * unit).is_normal()) {
                c.unit = unit;
                c.w.iter_mut().for_each(|w| *w *= unit);
            }
        }
        Ok(())
    }

    pub(crate) fn evaluator(&self) -> Evaluator<'a> {
        Evaluator::new(self.model, self.options.stop)
    }

    /// Is f(c) = f(0) + sum c_m (f(e_m) - f(0))? Tried with the parameters set to numbers of no special kind,
    /// one alone, and one after the other on top of the earlier ones.
    fn check_linear(&self, ev: &mut Evaluator, x: Rows, b0: &[f64], linear: &[usize]) -> Result<(), Error> {
        let n = x.len();
        let mut b = b0.to_vec();
        for &k in linear {
            b[k] = 0.0;
        }
        let mut at = |b: &[f64]| -> Result<Vec<f64>, Error> {
            let mut f = vec![0.0; n];
            if ev.eval(x, b, &mut f)? { Ok(f) } else { Err(Error::NonFiniteStart) }
        };
        let f0 = at(&b)?;
        let (mut all, mut size): (_, Vec<f64>) = (f0.clone(), f0.iter().map(|v| v.abs()).collect());
        let mut both = b.clone();
        for (m, &k) in linear.iter().enumerate() {
            b[k] = 1.0;
            let one = at(&b)?;
            let v = -1.3 - (m as f64 * 0.618_034).fract();
            b[k] = v;
            let alone = at(&b)?;
            b[k] = 0.0;
            both[k] = v;
            let together = at(&both)?;
            for i in 0..n {
                let part = v * (one[i] - f0[i]);
                let here = f0[i].abs() + one[i].abs();
                all[i] += part;
                size[i] += 4.0 * here;
                if (alone[i] - f0[i] - part).abs() > 1e-9 * here || (together[i] - all[i]).abs() > 1e-9 * size[i] {
                    return Err(Error::NotLinear { parameter: k });
                }
            }
        }
        Ok(())
    }

    /// Compare the caller's derivative with differences.
    fn check_grad(&self, ev: &mut Evaluator, c: &Clean, x: Rows, b0: &[f64]) -> Result<(), Error> {
        struct Values<'m>(&'m dyn Model);
        impl Model for Values<'_> {
            fn eval(&self, x: Rows, b: &[f64], out: &mut [f64]) -> Result<(), String> {
                self.0.eval(x, b, out)
            }
        }
        let all: Vec<usize> = (0..b0.len()).collect();
        let mut f = vec![0.0; x.len()];
        if !ev.eval(x, b0, &mut f)? {
            return Err(Error::NonFiniteStart);
        }
        let mut given = Matrix::zeros(x.len(), b0.len())?;
        if !self.model.jac_b(x, b0, &mut given.data).map_err(Error::Model)? {
            return Ok(()); // no derivative was given
        }
        if given.data.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFiniteStart);
        }
        let values = Values(self.model);
        let mut plain = Evaluator::new(&values, self.options.stop);
        let bounds = self.options.bounds.as_deref();
        let mut steps = vec![Step::default(); b0.len()];
        for &k in &all {
            // one by one, for the error of each; a parameter held by equal bounds is not used and not checked
            if bounds.is_some_and(|w| w[k].0 == w[k].1) {
                continue;
            }
            let diff = plain.jac_b(x, b0, &f, &c.w, &[k], &mut steps, Steps::Search, bounds)?.ok_or(Error::NonFiniteStart)?;
            let gap: Vec<f64> = given.col(k).iter().zip(diff.col(0)).zip(&c.w).map(|((a, b), w)| (a - b) * w).collect();
            let col: Vec<f64> = diff.col(0).iter().zip(&c.w).map(|(a, w)| a * w).collect();
            let size: Vec<f64> = given.col(k).iter().zip(&c.w).map(|(a, w)| a * w).collect();
            if norm(&gap) > (1e-4 + 10.0 * plain.rough) * norm(&col).max(norm(&size)) {
                return Err(Error::WrongDerivative { parameter: k });
            }
        }
        Ok(())
    }

    /// The search alone.
    pub(crate) fn search(&self, ev: &mut Evaluator<'a>, c: &Clean, b0: &[f64]) -> Result<Core, Error> {
        let o = &self.options;
        let (rest, linear) = self.split(b0)?;
        let x = c.rows(self.data.k);
        let steps = first_steps(&o.typical, b0);
        let mode = if o.typical.is_some() { Steps::Given } else { Steps::Learn };
        let bounds = o.bounds.as_deref();
        let some: Option<Vec<(f64, f64)>> = bounds.map(|w| rest.iter().map(|&k| w[k]).collect());
        let start: Vec<f64> = rest.iter().map(|&k| b0[k]).collect();
        let mut set = Settings {
            loss: o.loss,
            scale: 1.0,
            geodesic: o.geodesic,
            max_iter: o.max_iter,
            radius: o.radius,
            floor: &c.floor,
            bounds: some.as_deref(),
            stop: o.stop,
        };
        if !linear.is_empty() {
            let mut f = Projected { ev, x, c, b: b0.to_vec(), nonlinear: rest, linear, kind: o.separable, steps, mode, bounds };
            let out = minimise(&mut f, &start, &set)?;
            f.solve(&out.t)?.ok_or(Error::NonFiniteStart)?;
            return Ok(Core { b: f.b, iterations: out.iterations, exhausted: out.exhausted, scale: 1.0, steps: f.steps });
        }
        let n = c.y.len();
        let mut f = Plain { ev, x, c, b: b0.to_vec(), which: rest, f: vec![0.0; n], at: vec![], steps, mode, bounds };
        let mut run = |t: &[f64], set: &Settings| minimise(&mut f, t, set);
        let mut out;
        match o.scale {
            _ if o.loss == Loss::Squared => out = run(&start, &set)?,
            Scale::Fixed(s) => {
                set.scale = s * c.unit;
                out = run(&start, &set)?;
            }
            Scale::Mad(tune) => {
                // least squares first; then scale and fit in turn until the scale stands still
                set.loss = Loss::Squared;
                out = run(&start, &set)?;
                set.loss = o.loss;
                let mut iterations = out.iterations;
                let mut r = vec![0.0; n];
                let mut settled = false;
                for _ in 0..200 {
                    f.resid(&out.t, &mut r)?;
                    let s = tune * mad(&r);
                    if s <= tune * c.typical_floor() {
                        return Err(Error::ZeroScale);
                    }
                    settled = (s - set.scale).abs() <= 1e-10 * s;
                    if settled {
                        break;
                    }
                    set.scale = s;
                    let t = out.t.clone();
                    out = minimise(&mut f, &t, &set)?;
                    iterations += out.iterations;
                }
                out.exhausted |= !settled;
                out.iterations = iterations;
            }
        }
        for (&k, v) in f.which.iter().zip(&out.t) {
            f.b[k] = *v;
        }
        Ok(Core { b: f.b, iterations: out.iterations, exhausted: out.exhausted, scale: set.scale, steps: f.steps })
    }

    /// Fit from the start `b0`.
    pub fn fit(&self, b0: &[f64]) -> Result<Fit, Error> {
        let o = &self.options;
        let mut c = self.clean(b0.len())?;
        self.split(b0)?;
        if o.errors == Errors::Absolute && self.data.sy.is_none() {
            return Err(Error::MissingErrors);
        }
        let mut ev = self.evaluator();
        self.settle(&mut ev, &mut c, b0)?;
        let x = c.rows(self.data.k);
        if o.check_derivative {
            self.check_grad(&mut ev, &c, x, b0)?;
        }
        let (_, linear) = self.split(b0)?;
        self.check_linear(&mut ev, x, b0, &linear)?;
        let core = self.search(&mut ev, &c, b0)?;
        self.conclude(&mut ev, &c, core)
    }

    /// The point `b` with its values, its Jacobian and its certificate.
    pub(crate) fn judge(&self, ev: &mut Evaluator<'a>, c: &Clean, b: &[f64], steps: &mut [Step], scale: f64) -> Result<Judged, Error> {
        let (o, n) = (&self.options, c.y.len());
        let x = c.rows(self.data.k);
        let (mut rest, linear) = self.split(b)?;
        rest.extend(&linear);
        rest.sort_unstable();
        let mut f = vec![0.0; n];
        if !ev.eval(x, b, &mut f)? {
            return Err(Error::NonFiniteStart);
        }
        let r: Vec<f64> = (0..n).map(|i| c.w[i] * (f[i] - c.y[i])).collect();
        let bounds = o.bounds.as_deref();
        let mode = if o.typical.is_some() { Steps::Given } else { Steps::Learn };
        let j = ev.jac_b(x, b, &f, &c.w, &rest, steps, mode, bounds)?.and_then(|j| weighted(j, &c.w)).ok_or(Error::NonFiniteStart)?;
        let errors: Vec<f64> = ev.errors.iter().enumerate().map(|(m, e)| e * norm(j.col(m))).collect();
        // the certificate is that of the loss that was minimised; the covariance starts from J itself
        let mut u: Vec<f64> = (0..n).map(|i| c.floor[i] + ROUNDING * (c.w[i] * f[i]).abs()).collect();
        // a value may be small because large terms cancel: b_k df/db_k shows them
        for (m, &k) in rest.iter().enumerate() {
            u.iter_mut().zip(j.col(m)).for_each(|(u, j)| *u += ROUNDING * (b[k] * j).abs());
        }
        let blur = r.iter().zip(&u).map(|(r, u)| u * (2.0 * r.abs() + u)).sum::<f64>() + ev.grain * (2.0 * norm(&r) + ev.grain);
        let (mut jw, mut rw, mut uw) = (j.clone(), r.clone(), u.clone());
        reweight(&mut jw, &mut rw, &mut uw, o.loss, scale);
        let t: Vec<f64> = rest.iter().map(|&k| b[k]).collect();
        let some: Option<Vec<(f64, f64)>> = bounds.map(|w| rest.iter().map(|&k| w[k]).collect());
        let pressed = active(&t, &gradient(&jw, &rw), some.as_deref());
        let keep: Vec<usize> = (0..rest.len()).filter(|&m| !pressed[m]).collect();
        // a robust loss multiplies no row by more than 1, so that these errors hold for the weighted columns, too
        let errors: Vec<f64> = keep.iter().map(|&m| errors[m]).collect();
        let (certificate, weighted_rank) = factor(pick(&jw, &keep)?, &rw, o.stop)?.certificate(o.rank_tol, &errors, &uw, (&r, &u), o.stop)?;
        drop(jw);
        let jac = pick(&j, &keep)?;
        let free = keep.iter().map(|&m| rest[m]).collect();
        let at_bound = (0..rest.len()).filter(|&m| pressed[m]).map(|m| rest[m]).collect();
        Ok(Judged { f, r, jac, free, at_bound, certificate, weighted_rank, rough: ev.rough, errors, blur, level: norm(&u) })
    }

    /// Residuals that are nearly rounding errors, but not quite, are what the errors of one linear solve leave (above all when
    /// parameters are eliminated). Up to three Gauss-Newton steps in all parameters correct them, each kept only if the sum falls
    /// or the certificate passes.
    fn correct(&self, ev: &mut Evaluator<'a>, c: &Clean, b: &mut Vec<f64>, end: &mut Judged, steps: &mut [Step]) -> Result<(), Error> {
        let o = &self.options;
        for _ in 0..3 {
            if end.certificate.passes(o.offset_tol) || norm(&end.r) > NEARLY * end.level {
                break;
            }
            let fac = factor(end.jac.clone(), &end.r, o.stop)?;
            let mut to = b.clone();
            for m in 0..fac.rank(o.rank_tol, &end.errors) {
                let z = fac.projection(m) / fac.svd.s[m];
                end.free.iter().enumerate().for_each(|(a, &k)| to[k] -= z * fac.svd.v.get(a, m) / fac.size[a]);
            }
            if let Some(w) = &o.bounds {
                to.iter_mut().zip(w).for_each(|(b, w)| *b = b.max(w.0).min(w.1));
            }
            let next = match self.judge(ev, c, &to, steps, 1.0) {
                Ok(next) => next,
                Err(Error::NonFiniteStart) => break,
                Err(e) => return Err(e),
            };
            if !next.certificate.passes(o.offset_tol) && norm(&next.r) >= norm(&end.r) {
                break;
            }
            (*b, *end) = (to, next);
        }
        Ok(())
    }

    /// Certificate, covariance and the rest, at the point the search ended with.
    fn conclude(&self, ev: &mut Evaluator<'a>, c: &Clean, core: Core) -> Result<Fit, Error> {
        let o = &self.options;
        let (n, p) = (c.y.len(), core.b.len());
        let mut b = core.b;
        let mut steps = core.steps;
        let mut end = self.judge(ev, c, &b, &mut steps, core.scale)?;
        if o.loss == Loss::Squared {
            self.correct(ev, c, &mut b, &mut end, &mut steps)?;
        }
        let Judged { f, r, jac, free, at_bound, certificate, weighted_rank, rough, errors, .. } = end;
        let fac = factor(jac.clone(), &r, o.stop)?;
        let rank = fac.rank(o.rank_tol, &errors);
        let factor = Factor { free, size: fac.size, s: fac.svd.s, v: fac.svd.v, rank };

        let m = factor.free.len();
        let undetermined = (rank..m)
            .map(|q| {
                let mut d = vec![0.0; p];
                for (a, &k) in factor.free.iter().enumerate() {
                    let v = factor.v.get(a, q);
                    d[k] = if v.abs() > NULL_TOL { v / factor.size[a] } else { 0.0 };
                }
                let top = d.iter().fold(0.0f64, |t, v| if v.abs() > t.abs() { *v } else { t });
                d.iter().map(|v| v / top).collect()
            })
            .collect();
        let dof = n - rank;
        let short = n < m || dof == 0;
        let s_unit = (dof > 0).then(|| norm(&r) / (dof as f64).sqrt());
        // the factor on (J'J)^+, in the units of the scaled residuals
        let robust = o.loss != Loss::Squared;
        let sigma_unit = if n < m {
            None
        } else if robust {
            if dof > 0 { m_estimator(&r, o.loss, core.scale, rank, dof) } else { None }
        } else if o.errors == Errors::Absolute {
            Some(c.unit)
        } else {
            s_unit
        };
        let nu = if o.errors == Errors::Absolute || robust { f64::INFINITY } else { dof as f64 };
        let (mut covariance, mut correlation, mut std_errors) = (None, None, None);
        if let Some(s) = sigma_unit {
            let mut se = vec![0.0; p];
            for &k in &at_bound {
                se[k] = f64::NAN;
            }
            let (mut cov, mut cor) = (Matrix::zeros(p, p)?, Matrix::zeros(p, p)?);
            let mut e = vec![0.0; p];
            let mut lengths = Vec::with_capacity(m);
            for &k in &factor.free {
                e[k] = 1.0;
                se[k] = factor.error(s, &e);
                lengths.push(factor.length(&e));
                e[k] = 0.0;
            }
            for (a, &ka) in factor.free.iter().enumerate() {
                if (o.stop)() {
                    return Err(Error::Cancelled);
                }
                for (z, &kz) in factor.free.iter().enumerate() {
                    cov.set(ka, kz, factor.entry(s, a, z));
                    // from the shape alone, so that it exists also when s is 0
                    let (la, lz) = (lengths[a], lengths[z]);
                    let q = if a == z { 1.0 } else { factor.entry(1.0 / la.max(lz), a, z) * (la.max(lz) / la) * (la.max(lz) / lz) };
                    cor.set(ka, kz, if la.is_finite() && lz.is_finite() { q.clamp(-1.0, 1.0) } else { f64::NAN });
                }
            }
            covariance = Some(cov);
            correlation = Some(cor);
            std_errors = Some(se);
        }
        // a loss that gives no weight to enough rows, or a derivative without digits, certifies nothing
        let sound = weighted_rank >= rank && rough <= ROUGH;
        let status = if sound && certificate.passes(o.offset_tol) && !(core.exhausted && matches!(o.scale, Scale::Mad(_)) && robust) {
            if short {
                Status::Interpolates
            } else {
                Status::Converged
            }
        } else if core.exhausted {
            Status::IterationLimit
        } else {
            Status::Stalled
        };
        // rows of U = J D^-1 V S^-1
        let leverage = if n < m || short {
            None
        } else {
            let mut h = vec![0.0; n];
            let mut u = vec![0.0; n];
            for q in 0..rank {
                if (o.stop)() {
                    return Err(Error::Cancelled);
                }
                u.fill(0.0);
                for a in 0..m {
                    let t = factor.v.get(a, q) / factor.s[q];
                    for (u, j) in u.iter_mut().zip(jac.col(a)) {
                        *u += t * (j / factor.size[a]);
                    }
                }
                for (h, u) in h.iter_mut().zip(&u) {
                    *h += u * u;
                }
            }
            h.iter_mut().for_each(|h| *h = h.min(1.0));
            Some(h)
        };
        let back = |v: f64| v / c.unit;
        let size = (0..n).map(|i| back(c.w[i] * c.y[i].abs().max(f[i].abs()))).collect();
        Ok(Fit {
            status,
            rss: back(back(dot(&r, &r))),
            cost: back(back(cost(&r, o.loss, core.scale))),
            rows: c.rows.clone(),
            residuals: r.iter().map(|v| back(-v)).collect(),
            fitted: f,
            leverage,
            certificate,
            iterations: core.iterations,
            evaluations: ev.evals,
            jacobians: ev.jacs,
            rank,
            free: m,
            at_bound,
            undetermined,
            dof,
            s: s_unit.map(back),
            sigma: sigma_unit.map(back),
            loss_scale: robust.then(|| back(core.scale)),
            covariance,
            correlation,
            std_errors,
            nu,
            factor: Factor { size: factor.size.iter().map(|s| back(*s)).collect(), ..factor },
            jac: Matrix { data: jac.data.iter().map(|v| back(*v)).collect(), ..jac },
            params: b,
            size,
            parameters: p,
        })
    }
}

/// The factor of an M-estimator's covariance on (X'X)^-1, as a standard deviation (Huber's first form, with
/// his small-sample factor; the `H1` of statsmodels' RLM). `None` if the mean of psi' is not positive.
fn m_estimator(r: &[f64], loss: Loss, scale: f64, rank: usize, dof: usize) -> Option<f64> {
    let n = r.len() as f64;
    let (mut psi2, mut d1, mut d2) = (0.0, 0.0, 0.0);
    for v in r {
        let u = v / scale;
        let [_, p, pp] = loss.at(u * u);
        psi2 += (p * u) * (p * u);
        let d = p + 2.0 * pp * u * u;
        d1 += d;
        d2 += d * d;
    }
    let mean = d1 / n;
    if !(mean > 0.0) {
        return None;
    }
    let var = (d2 / n - mean * mean).max(0.0);
    let k = 1.0 + rank as f64 / n * var / (mean * mean);
    Some(k * (psi2 / dof as f64).sqrt() * scale / mean)
}

impl Fit {
    /// The public vectors still have the lengths they were made with, and `n` rows of data belong to this fit.
    pub(crate) fn check(&self, n: usize) -> Result<(), Error> {
        let (rows, p) = (self.jac.rows, self.parameters);
        let square = |m: &Option<Matrix>| m.as_ref().is_none_or(|m| m.rows == p && m.cols == p && m.data.len() == p * p);
        let whole = self.params.len() == p
            && [self.residuals.len(), self.fitted.len(), self.rows.len(), n].iter().all(|l| *l == rows)
            && self.leverage.as_ref().is_none_or(|h| h.len() == rows)
            && self.std_errors.as_ref().is_none_or(|s| s.len() == p)
            && square(&self.covariance)
            && square(&self.correlation);
        if whole { Ok(()) } else { Err(Error::Shape("the fit does not belong to this problem")) }
    }

    /// b_j -+ q se_j at the confidence `level` (0 < level < 1); q from the t law, or the normal law for
    /// absolute errors and robust losses. NaN for parameters at a bound, infinite for undetermined ones.
    pub fn limits(&self, level: f64) -> Result<Vec<(f64, f64)>, Error> {
        crate::infer::check_level(level)?;
        let se = self.std_errors.as_ref().ok_or(Error::NotAvailable("this fit has no standard errors"))?;
        let q = dist::t_critical(1.0 - level, self.nu);
        Ok(self.params.iter().zip(se).map(|(b, s)| if *s == 0.0 { (*b, *b) } else { (b - q * s, b + q * s) }).collect())
    }
}

impl Fit {
    /// Smallest over largest singular value of the column-scaled Jacobian: small when the data hardly
    /// determine some combination of the parameters.
    pub fn sv_ratio(&self) -> f64 {
        match (self.factor.s.first(), self.factor.s.last()) {
            (Some(a), Some(b)) if *a > 0.0 => b / a,
            _ => 0.0,
        }
    }
}
