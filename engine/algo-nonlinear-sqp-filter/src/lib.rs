//! Nonlinear programming: minimise f(x) subject to cl <= c(x) <= cu, xl <= x <= xu, by a trust-region SQP method with a filter
//! (Fletcher, Leyffer), a second-order correction, a restoration phase and warm starts of the active set.
//! What each status means, and what is not claimed, is in SPEC.md.

mod filter;
mod linalg;
mod model;
mod solver;

pub use filter::{BETA, GAMMA, UPPER};
pub use nu_qp_active_set::{Cancel, Side};
pub use solver::{DELTA_MIN, OBJECTIVE_LIMIT, SIGMA, SWITCH};

use std::fmt;

/// Why a callback gives no value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fail {
    /// the function is not defined here: a trial step is shortened. A value that is NaN or infinite counts as this
    Undefined,
    /// give up
    Stop,
}

/// The problem's functions. They are only called at points with xl <= x <= xu. Arrays come filled with 0; matrices are row-major.
pub trait Nlp {
    fn objective(&mut self, x: &[f64]) -> Result<f64, Fail>;
    fn gradient(&mut self, x: &[f64], g: &mut [f64]) -> Result<(), Fail>;
    /// `c` has m entries. Not called if m = 0.
    fn constraints(&mut self, x: &[f64], c: &mut [f64]) -> Result<(), Fail>;
    /// `j` is m x n: row i is the gradient of c_i. Not called if m = 0.
    fn jacobian(&mut self, x: &[f64], j: &mut [f64]) -> Result<(), Fail>;
    /// `w` is n x n: sigma f''(x) - sum_i y_i c_i''(x), both triangles. Only called with `Hessian::Exact`.
    fn hessian(&mut self, x: &[f64], sigma: f64, y: &[f64], w: &mut [f64]) -> Result<(), Fail> {
        let _ = (x, sigma, y, w);
        Err(Fail::Stop)
    }
    /// Before each quadratic program of the restoration phase: it has `variables` (those of the problem, and one for each constraint that
    /// a step can violate) and `rows`, and its solver takes some 9 variables^2 + 2 variables rows numbers. False: there is no room for that, and `solve`
    /// returns `Error::Cancelled`.
    fn room(&mut self, variables: usize, rows: usize) -> bool {
        let _ = (variables, rows);
        true
    }
}

/// Bounds; infinite sides are `+-inf`, equal sides are equations. n = xl.len(), m = cl.len().
#[derive(Clone, Copy, Debug)]
pub struct Bounds<'a> {
    pub cl: &'a [f64],
    pub cu: &'a [f64],
    pub xl: &'a [f64],
    pub xu: &'a [f64],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Hessian {
    /// from the callback
    Exact,
    /// Powell's damped BFGS update
    Bfgs,
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    pub hessian: Hessian,
    /// stationarity, relative to 1 + max|f'|, in [1e-14, 1]
    pub tol_stat: f64,
    /// largest violation of one constraint, absolute, in [1e-14, 1]
    pub tol_feas: f64,
    /// largest |multiplier| times distance from its bound, absolute, in [1e-14, 1]
    pub tol_comp: f64,
    /// subproblems of both phases together, see `Counts::iterations`
    pub max_iter: usize,
    /// first radius of the trust region; `None`: max(1, |x0|), at most 1e20
    pub delta0: Option<f64>,
    pub second_order_correction: bool,
    /// keep all of `Solution::history`; otherwise only its last record, so that memory does not grow with `max_iter`
    pub history: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options { hessian: Hessian::Exact, tol_stat: 1e-8, tol_feas: 1e-8, tol_comp: 1e-8, max_iter: 1000, delta0: None, second_order_correction: true, history: true }
    }
}

/// What a run leaves for the next one on a problem of the same shape.
#[derive(Clone, Debug, PartialEq)]
pub struct Warm {
    /// multipliers of the constraints; those with the wrong sign are taken as 0
    pub y: Vec<f64>,
    /// as `Solution::active`
    pub active: Vec<(usize, Side)>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// an array has the wrong length, or n = 0
    Dimension(&'static str),
    /// NaN, or an infinite entry where only finite ones are allowed
    NotFinite(&'static str),
    /// lower above upper: index j < n for a variable, n + i for constraint i
    BoundsCrossed { index: usize },
    /// a lower bound +inf or an upper bound -inf (index as above)
    InfiniteBound { index: usize },
    BadOption(&'static str),
    /// an active constraint of `Warm` does not exist, or is named twice
    BadWarm,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Dimension(s) => write!(f, "wrong length: {s}"),
            Error::NotFinite(s) => write!(f, "NaN or infinite entry in {s}"),
            Error::BoundsCrossed { index } => write!(f, "lower bound above upper bound at constraint {index}"),
            Error::InfiniteBound { index } => write!(f, "infinite bound on the wrong side at constraint {index}"),
            Error::BadOption(s) => write!(f, "bad option: {s}"),
            Error::BadWarm => write!(f, "bad active set in the warm start"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Callback {
    Objective,
    Gradient,
    Constraints,
    Jacobian,
    Hessian,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Limit {
    /// `max_iter` trial steps
    Iterations,
    /// a point with violation <= tol_feas and f <= `OBJECTIVE_LIMIT`: the problem may be unbounded below
    Objective,
}

/// A stationary point of h, the sum of the violations. No proof that the problem is infeasible.
#[derive(Clone, Debug, PartialEq)]
pub struct Infeasibility {
    /// multipliers of the restoration problem: J'nu + z = 0 up to `stationarity`; nu_i = 1 below cl_i, -1 above cu_i, between
    /// 0 and 1 at cl_i, between -1 and 0 at cu_i, between -1 and 1 on an equation that holds, 0 elsewhere
    pub nu: Vec<f64>,
    /// >= 0 at xl, <= 0 at xu
    pub z: Vec<f64>,
    /// max |J'nu + z|
    pub stationarity: f64,
    /// largest product of a distance and the multiplier that should be 0 there
    pub complementarity: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Status {
    /// a KKT point within the three tolerances
    Converged,
    LocallyInfeasible(Infeasibility),
    Limit(Limit),
    /// a callback said `Stop`, or gave no finite value at the start, or a Hessian that is not symmetric
    CallbackError(Callback),
    /// no step was accepted down to the smallest radius, or 20 in a row changed nothing but rounding errors. Usual reasons: the accuracy is
    /// exhausted, the derivatives are wrong, or the point has no multipliers. No claim
    Stalled,
}

/// Measured at `x` with `y` and `z`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Residuals {
    /// max |f' - J'y - z|
    pub stationarity: f64,
    /// largest violation of one constraint (NaN if c was not obtained)
    pub violation: f64,
    /// largest |multiplier| times distance from its bound, over inequalities
    pub complementarity: f64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    pub objective: usize,
    pub gradient: usize,
    pub constraints: usize,
    pub jacobian: usize,
    pub hessian: usize,
    /// quadratic programs given to the active-set solver
    pub qp: usize,
    /// subproblems solved with the previous active set, by one factorisation
    pub reused: usize,
    /// second-order corrections tried
    pub corrections: usize,
    /// times the restoration phase was entered
    pub restorations: usize,
    /// subproblems of both phases that were followed by a trial step, or gave none; what `max_iter` limits
    pub iterations: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Start,
    /// f had to fall by a part of the prediction
    Descent,
    /// only the filter was asked; the point left went into the filter
    Feasibility,
    /// a step of the restoration phase, not acceptable to the filter or with incompatible linearised constraints
    Restoring,
    /// the last step of a restoration phase; acceptable to the filter
    Restored,
}

/// An accepted point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Record {
    pub kind: Kind,
    /// sum of the violations
    pub h: f64,
    /// f (NaN while restoring where f is not defined)
    pub f: f64,
    /// predicted decrease of f, or of h in the restoration phase
    pub predicted: f64,
    /// max |step|
    pub step: f64,
    /// radius of the trust region the step was computed with
    pub radius: f64,
    /// the step is a second-order correction
    pub corrected: bool,
    /// number of filter entries after this step
    pub entries: usize,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<f64>,
    /// >= 0 where only cl_i is finite, <= 0 where only cu_i is
    pub y: Vec<f64>,
    /// >= 0 at (or near) xl, <= 0 at xu, any sign if xl = xu, else 0
    pub z: Vec<f64>,
    /// f(x) (NaN if it was not obtained)
    pub objective: f64,
    /// c(x) (NaN if it was not obtained)
    pub c: Vec<f64>,
    /// (constraint, side) of the last subproblem: j < n is variable j, n + i is constraint i; the side of an equation is `Equal`
    pub active: Vec<(usize, Side)>,
    /// `Converged` and exact Hessian: v'Wv > 0 for all v != 0 normal to the gradients of the equations and of the
    /// constraints whose multipliers are clearly not 0, up to rounding (SPEC.md)
    pub strict: bool,
    pub residuals: Residuals,
    pub counts: Counts,
    /// the filter at the end: (h, f)
    pub filter: Vec<(f64, f64)>,
    pub history: Vec<Record>,
    /// radius of the trust region at the end
    pub radius: f64,
}

impl Solution {
    pub fn warm(&self) -> Warm {
        Warm { y: self.y.clone(), active: self.active.clone() }
    }
}

/// Solves the problem from `x0` (moved into the bounds). `cancel` is asked often; when it says true the answer is `Err(Cancelled)`.
pub fn solve(nlp: &mut dyn Nlp, b: &Bounds, x0: &[f64], warm: Option<&Warm>, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    check(b, x0, warm, opt)?;
    solver::run(nlp, b, x0, warm, opt, cancel)
}

fn check(b: &Bounds, x0: &[f64], warm: Option<&Warm>, opt: &Options) -> Result<(), Error> {
    let (n, m) = (b.xl.len(), b.cl.len());
    if n == 0 {
        return Err(Error::Dimension("n = 0"));
    }
    if b.xu.len() != n {
        return Err(Error::Dimension("xu"));
    }
    if b.cu.len() != m {
        return Err(Error::Dimension("cu"));
    }
    if x0.len() != n {
        return Err(Error::Dimension("x0"));
    }
    if x0.iter().any(|v| !v.is_finite()) {
        return Err(Error::NotFinite("x0"));
    }
    for (lo, hi, off) in [(b.xl, b.xu, 0), (b.cl, b.cu, n)] {
        for (i, (&l, &u)) in lo.iter().zip(hi).enumerate() {
            if l.is_nan() || u.is_nan() {
                return Err(Error::NotFinite("bounds"));
            }
            if l == f64::INFINITY || u == f64::NEG_INFINITY {
                return Err(Error::InfiniteBound { index: off + i });
            }
            if l > u {
                return Err(Error::BoundsCrossed { index: off + i });
            }
        }
    }
    for (t, name) in [(opt.tol_stat, "tol_stat"), (opt.tol_feas, "tol_feas"), (opt.tol_comp, "tol_comp")] {
        if !(1e-14..=1.0).contains(&t) {
            return Err(Error::BadOption(name));
        }
    }
    if opt.delta0.is_some_and(|d| !(1e-10..=1e10).contains(&d)) {
        return Err(Error::BadOption("delta0"));
    }
    if let Some(w) = warm {
        if w.y.len() != m {
            return Err(Error::Dimension("warm.y"));
        }
        if w.y.iter().any(|v| !v.is_finite()) {
            return Err(Error::NotFinite("warm.y"));
        }
        let mut seen = vec![false; n + m];
        for &(c, _) in &w.active {
            if c >= n + m || seen[c] {
                return Err(Error::BadWarm);
            }
            seen[c] = true;
        }
    }
    Ok(())
}
