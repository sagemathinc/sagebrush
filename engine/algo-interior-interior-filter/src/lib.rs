//! Nonlinear programs `minimise f(x) subject to cl <= c(x) <= cu, xl <= x <= xu` by the primal-dual interior
//! point method with a filter line search of Wächter and Biegler (Math. Programming 106 (2006) 25-57).
//!
//! Lagrangian `f(x) - y'c(x) - z'x`: a multiplier is >= 0 at a lower side and <= 0 at an upper side.
//! See SPEC.md for what each status claims. [`fmincon`] has MATLAB's problem form and signs.

mod fmincon;
mod ipm;
pub mod ldl;
mod problem;
mod qn;

pub use fmincon::{fmincon, trust_constr_multipliers, Fmincon, FminconOutput, FminconResult, Lambda, Linear, Nonlcon, NonlconFn, LagHessFn};
pub use problem::{Counts, HessFn, Pattern, Problem, ScalarFn, VecFn};

use ipm::{End, Solver};
use problem::{outside, top, Base, Halt, Hm};

/// How the Hessian of the Lagrangian is had.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum HessianMode {
    /// The user's function; without one, BFGS (at most 200 free variables: a dense matrix; else limited memory, 10 pairs).
    #[default]
    Auto,
    /// Damped BFGS even if there is a function (dense up to 500 free variables).
    Bfgs,
    /// Damped BFGS with this many pairs (at least 1).
    LimitedBfgs(usize),
    /// Differences of the given gradient and Jacobian, columns grouped by the pattern.
    Differences,
}

/// Tolerances and limits.
#[derive(Debug, Clone, PartialEq)]
pub struct Options {
    /// The scaled KKT error (6).
    pub tol: f64,
    /// Largest violation of a constraint, in the user's own units.
    pub viol_tol: f64,
    /// Largest entry of grad f - J'y - z (rounding added), in the user's own units.
    pub dual_tol: f64,
    /// Largest product of a multiplier and the distance to its side, in the user's own units.
    pub compl_tol: f64,
    /// Iterations, the restoration phase's included.
    pub max_iter: usize,
    /// Calls of f (those for differences included); tested once per iteration.
    pub max_evals: usize,
    /// First barrier parameter.
    pub mu0: f64,
    /// How far from a side the start is moved, relative to the side's size (at most 1e-2, the paper's).
    pub push: f64,
    /// Relative widening of the sides of inequality constraints (35); at most half of `viol_tol`.
    pub relax_c: f64,
    /// The same for bounds on x. 0: the user's functions are never called outside the bounds.
    pub relax_x: f64,
    /// Count a violation within the relaxation as a distance too when a multiplier is multiplied with it (MATLAB's
    /// measure; false: only what is beyond the relaxation).
    pub strict_compl: bool,
    /// f and c are scaled down where a gradient at the start is larger than this (0: no scaling).
    pub scale_max: f64,
    pub hessian: HessianMode,
    /// Stop when f at a feasible point is below this.
    pub objective_limit: f64,
    /// Stop when some |x_i| of a variable that isn't fixed is above this.
    pub diverge: f64,
    /// Stop after five steps in a row with all |dx_i| / (1 + |x_i|) below this.
    pub step_tol: f64,
    /// Most numbers (8 bytes each) that a factorisation may hold at one time: the caller's to set where memory is
    /// short (default: no limit). SPEC.md, "Cost", has the memory in all.
    pub max_factor: usize,
    /// Return [`Solution::hess`], a full matrix (n^2 numbers).
    pub full_hess: bool,
}

impl Default for Options {
    fn default() -> Options {
        Options {
            tol: 1e-8,
            viol_tol: 1e-6,
            dual_tol: 1e-6,
            compl_tol: 1e-6,
            max_iter: 3000,
            max_evals: usize::MAX,
            mu0: 0.1,
            push: 1e-2,
            relax_c: 1e-8,
            relax_x: 0.0,
            strict_compl: false,
            scale_max: 100.0,
            hessian: HessianMode::Auto,
            objective_limit: -1e20,
            diverge: 1e20,
            step_tol: 0.0,
            max_factor: usize::MAX,
            full_hess: true,
        }
    }
}

/// Why there is no result at all.
#[derive(Debug, Clone, PartialEq)]
pub enum Error<E> {
    /// What the user's function returned, unchanged.
    User(E),
    BadInput(&'static str),
    /// A NaN or infinity from the user's functions at the start (moved inside the bounds).
    NonFiniteStart(&'static str),
    /// More numbers in a factorisation than [`Options::max_factor`], or a size beyond the range of an index.
    TooLarge,
    /// The cancel check said stop.
    Cancelled,
}

/// How a run ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// The returned x, y, z pass the test of [`Options`] (a KKT point to the tolerance, not a proof of a minimum).
    Converged,
    /// A stationary point of the constraints' weighted violation, which is not 0 there; y and z certify it.
    LocallyInfeasible,
    /// Some variable that isn't fixed passed [`Options::diverge`].
    Diverging,
    /// f passed [`Options::objective_limit`] at a feasible point.
    ObjectiveLimit,
    IterationLimit,
    EvaluationLimit,
    /// The callback asked for the end.
    Stopped,
    /// No further progress: steps at rounding level or below `step_tol`, or the restoration failed.
    Stalled,
    /// A derivative was NaN or infinite where the functions are finite.
    DerivativeFailure,
}

/// The tested quantities, computed from the returned x, y and z.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Report {
    /// Largest violation of a side of c or of a bound.
    pub violation: f64,
    /// Largest |grad f - J'y - z| over the variables that aren't fixed, plus a bound of the sum's own rounding (for
    /// `LocallyInfeasible`: the same with |J'y + z|).
    pub dual_infeasibility: f64,
    /// Largest |multiplier| * distance to its side (see [`Options::strict_compl`]).
    pub complementarity: f64,
    /// max(f_scale * dual / dual_scale, c_scale_i * violation_i beyond the relaxation, f_scale * compl / compl_scale).
    pub scaled_error: f64,
    pub dual_scale: f64,
    pub compl_scale: f64,
    pub f_scale: f64,
    pub c_scale: Vec<f64>,
}

/// The feasible iterate with the smallest f.
#[derive(Debug, Clone, PartialEq)]
pub struct BestFeasible {
    pub x: Vec<f64>,
    pub f: f64,
    pub violation: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<f64>,
    pub f: f64,
    pub c: Vec<f64>,
    /// Multipliers of the constraints; for `LocallyInfeasible` the certificate (SPEC.md); 0, like z, where the run ended with a certificate that failed
    /// its test (`Stalled`).
    pub y: Vec<f64>,
    /// Multipliers of the bounds. NaN at a fixed variable if its derivatives aren't known.
    pub z: Vec<f64>,
    /// NaN at a fixed variable if there is no function for the gradient (a difference would leave the bounds).
    pub grad: Vec<f64>,
    /// Jacobian entries at x in the pattern's order. NaN in a fixed variable's column, as for the gradient.
    pub jac: Vec<f64>,
    /// The Hessian of f - y'c at x (given or by differences), or the BFGS matrix: full, by rows; empty without
    /// [`Options::full_hess`]. For fixed variables: NaN where differences don't give it, 0 with BFGS.
    pub hess: Vec<f64>,
    pub report: Report,
    /// The sign of the curvature of the Lagrangian at the returned x with the returned multipliers, in the directions
    /// that the constraints and the sides with a multiplier leave free. Some(true): positive in all. Some(false):
    /// negative in one. None: undecided, as always without Converged or without a Hessian from the user
    /// (`HessianMode::Differences` included). It isn't a proof about the problem: x and the multipliers have errors, so
    /// Some(false) can come up at a minimum and Some(true) at one that isn't strict. SPEC.md, "Output".
    pub second_order: Option<bool>,
    pub best_feasible: Option<BestFeasible>,
    pub counts: Counts,
    /// The last step's length (2-norm of the change of x).
    pub last_step: f64,
    pub mu: f64,
}

/// What the callback sees after each iteration.
#[derive(Debug, Clone, PartialEq)]
pub struct IterInfo {
    pub iteration: usize,
    pub x: Vec<f64>,
    /// 1-norm of the (scaled) constraint residuals.
    pub theta: f64,
    /// Scaled KKT error.
    pub error: f64,
    pub mu: f64,
    pub step: f64,
    pub restoration: bool,
    /// if [`Hooks::wants_state`], and not in the restoration phase
    pub state: Option<State>,
}

/// The multipliers and the derivatives at an iterate, as [`Solution`] has them at the end.
#[derive(Debug, Clone, PartialEq)]
pub struct State {
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub grad: Vec<f64>,
    pub jac: Vec<f64>,
}

/// The cancel check (true: give up, `Error::Cancelled`) and the callback (true: stop, `Status::Stopped`).
pub trait Hooks {
    fn cancelled(&mut self) -> bool {
        false
    }
    fn iterate(&mut self, _info: &IterInfo) -> bool {
        false
    }
    /// Whether `iterate` looks at [`IterInfo::state`].
    fn wants_state(&self) -> bool {
        false
    }
}

/// No cancel check, no callback.
pub struct NoHooks;
impl Hooks for NoHooks {}

/// Hooks from two closures.
pub struct WithHooks<C, I> {
    pub cancel: C,
    pub iterate: I,
}
impl<C: FnMut() -> bool, I: FnMut(&IterInfo) -> bool> Hooks for WithHooks<C, I> {
    fn cancelled(&mut self) -> bool {
        (self.cancel)()
    }
    fn iterate(&mut self, info: &IterInfo) -> bool {
        (self.iterate)(info)
    }
}

/// Keeps the best feasible point and the last step on the way.
struct Watch<'h> {
    user: &'h mut dyn Hooks,
    last: Vec<f64>,
    step: f64,
}
impl Hooks for Watch<'_> {
    fn cancelled(&mut self) -> bool {
        self.user.cancelled()
    }
    fn iterate(&mut self, info: &IterInfo) -> bool {
        if self.last.len() == info.x.len() {
            self.step = info.x.iter().zip(&self.last).map(|(a, b)| (a - b) * (a - b)).sum::<f64>().sqrt();
        }
        self.last.clone_from(&info.x);
        self.user.iterate(info)
    }
    fn wants_state(&self) -> bool {
        self.user.wants_state()
    }
}

fn lift<E>(h: Halt<E>) -> Error<E> {
    match h {
        Halt::User(e) => Error::User(e),
        Halt::Cancelled => Error::Cancelled,
        Halt::TooLarge => Error::TooLarge,
    }
}

/// The gradient of f at x (inside the bounds; NaN if it can't be had there) and the calls it took.
fn gradient_at<E>(prob: &mut Problem<'_, E>, x: &[f64], opts: &Options, hooks: &mut dyn Hooks) -> Result<(Vec<f64>, Counts), Error<E>> {
    match Base::new(prob, x, opts, hooks) {
        Ok((mut b, _)) => {
            b.first(x).map_err(Error::User)?;
            Ok((b.gval.clone(), b.cnt.clone()))
        }
        Err(Error::NonFiniteStart(_)) => Ok((vec![f64::NAN; x.len()], Counts::default())),
        Err(e) => Err(e),
    }
}

/// Solve the problem from `x0` (moved inside the bounds first).
pub fn solve<E>(prob: &mut Problem<'_, E>, x0: &[f64], opts: &Options, hooks: &mut dyn Hooks) -> Result<Solution, Error<E>> {
    let pos = |v: f64| v.is_finite() && v > 0.0;
    if !(pos(opts.tol) && pos(opts.viol_tol) && pos(opts.dual_tol) && pos(opts.compl_tol) && pos(opts.mu0) && pos(opts.push)) {
        return Err(Error::BadInput("tolerances, push and mu0 must be positive and finite"));
    }
    let nonneg = |v: f64| v.is_finite() && v >= 0.0;
    if !(nonneg(opts.relax_c) && nonneg(opts.relax_x) && nonneg(opts.scale_max) && nonneg(opts.step_tol) && opts.diverge > 0.0 && !opts.objective_limit.is_nan()) {
        return Err(Error::BadInput("an option is negative or NaN"));
    }
    if opts.mu0 > 1e10 || opts.relax_c > 1.0 || opts.relax_x > 1.0 {
        return Err(Error::BadInput("mu0 above 1e10, or a relaxation above 1"));
    }
    let (mut b, w0) = Base::new(prob, x0, opts, hooks)?;
    let mut watch = Watch { user: hooks, last: vec![], step: 0.0 };
    if watch.cancelled() {
        return Err(Error::Cancelled);
    }
    if b.free.is_empty() {
        return all_fixed(&mut b, opts);
    }
    let own_hessian = b.hm == Hm::Exact;
    let (mut w0, mut mu0, mut z0) = (w0, opts.mu0, None);
    let (end, w, lam, zl, zu, second, mu, qnb) = loop {
        let (end, mut w, lam, mut zl, mut zu, second, mu, qnb) = {
            let mut s = Solver::new(&mut b, w0, mu0, z0, opts, &mut watch).map_err(lift)?;
            s.multipliers().map_err(lift)?;
            let mut end = s.run(None).map_err(lift)?;
            // (whatever ended the run: the claim is about the values that are returned)
            if matches!(end, End::Stalled | End::IterationLimit | End::EvaluationLimit) && s.passes().map_err(lift)? {
                end = End::Converged;
            }
            let second = if end == End::Converged && own_hessian { s.second_order().map_err(lift)? } else { None };
            (end, s.point().to_vec(), s.lam.clone(), s.zl.clone(), s.zu.clone(), second, s.mu, if opts.full_hess { s.dense_qn().map_err(lift)? } else { vec![] })
        };
        if end != End::Rescale {
            break (end, w, lam, zl, zu, second, mu, qnb);
        }
        // (each round makes a factor that is at most 1 ten times larger, so there are finitely many)
        let t = b.rescale(&mut w, &mut zl, &mut zu, opts);
        (w0, mu0, z0) = (w, (mu * t).min(opts.mu0), Some((zl, zu)));
    };
    let status = match end {
        End::Converged => Status::Converged,
        End::Infeasible => Status::LocallyInfeasible,
        End::Diverging => Status::Diverging,
        End::ObjectiveLimit => Status::ObjectiveLimit,
        End::IterationLimit => Status::IterationLimit,
        End::EvaluationLimit => Status::EvaluationLimit,
        End::Stopped => Status::Stopped,
        End::Stalled | End::Found | End::Rescale => Status::Stalled,
        End::DerivativeFailure => Status::DerivativeFailure,
    };
    finish(&mut b, status, &w, &lam, &zl, &zu, second, mu, watch.step, qnb, opts).map_err(Error::User)
}

#[allow(clippy::too_many_arguments)]
fn finish<E>(b: &mut Base<'_, '_, E>, mut status: Status, w: &[f64], lam: &[f64], zl: &[f64], zu: &[f64], second: Option<bool>, mu: f64, step: f64, qnb: Vec<f64>, opts: &Options) -> Result<Solution, E> {
    let (x, mut y, mut z, mut report) = ipm::report(b, w, lam, zl, zu, opts)?;
    if status == Status::LocallyInfeasible {
        // y = -(d violation / d c), z = -J'y
        let nf = b.free.len();
        for i in 0..b.m {
            y[i] = -lam[i] * b.dc[i];
        }
        let (mut r, mut size, mut terms) = (vec![0.0; b.nx], vec![0.0; b.nx], vec![0usize; b.nx]);
        if let Some(p) = &b.prob.jac_pattern {
            for ((&i, &j), a) in p.rows.iter().zip(&p.cols).zip(&b.jval) {
                let t = if y[i] == 0.0 { 0.0 } else { a * y[i] };
                r[j] += t;
                size[j] += t.abs();
                terms[j] += 1;
            }
        }
        z.iter_mut().for_each(|v| *v = 0.0);
        let mut worst = 0.0f64;
        for (q, &j) in b.free.iter().enumerate() {
            z[j] = zl[q] - zu[q];
            worst = top(worst, (r[j] + z[j]).abs() + ipm::rounding(terms[j], size[j] + z[j].abs()));
        }
        // the slack rows: an inequality's multiplier may only push from its violated side
        for (s, &i) in b.ineq.iter().enumerate() {
            worst = top(worst, (-lam[i] - (zl[nf + s] - zu[nf + s])).abs() * b.dc[i]);
        }
        // the weights' own size: that of the violated constraints (tiny weights would make any point stationary)
        let mut weight = 0.0f64;
        for i in 0..b.m {
            if outside(b.cval[i], b.prob.cl[i], b.prob.cu[i]) > opts.tol {
                weight = weight.max(b.dc[i]);
            }
        }
        report.dual_infeasibility = worst;
        if !(worst <= 1e-6 * weight.min(1.0)) || !(report.violation > opts.tol) {
            // the certificate fails its test, and it was never a multiplier: 0 instead, and all of the report for that
            status = Status::Stalled;
            let (y0, z0) = (vec![0.0; lam.len()], vec![0.0; zl.len()]);
            (_, y, z, report) = ipm::report(b, w, &y0, &z0, &z0, opts)?;
        }
    }
    let hess = if opts.full_hess { full_hessian(b, &x, &y, &qnb)? } else { vec![] };
    // (hess_at may have been the last to use the caches: x is unchanged, so they still hold)
    // (the returned point isn't noted on the way if the run ended there; with equal f it is the one to give)
    if b.best.as_ref().is_none_or(|k| b.fval <= k.f) && report.violation <= opts.viol_tol && b.fval.is_finite() {
        b.best = Some(BestFeasible { x: x.clone(), f: b.fval, violation: report.violation });
    }
    Ok(Solution {
        status,
        f: b.fval,
        c: b.cval.clone(),
        y,
        z,
        grad: b.gval.clone(),
        jac: b.jval.clone(),
        hess,
        report,
        second_order: second,
        best_feasible: b.best.clone(),
        counts: b.cnt,
        last_step: step,
        mu,
        x,
    })
}

/// `Solution::hess`: the Hessian at x with the multipliers y, or the BFGS matrix `qnb` of the free variables.
fn full_hessian<E>(b: &mut Base<'_, '_, E>, x: &[f64], y: &[f64], qnb: &[f64]) -> Result<Vec<f64>, E> {
    let mut h = vec![0.0; b.nx * b.nx];
    match b.hess_at(x, y)? {
        Some(v) if ipm::exact(b.hm) => {
            if let Some(p) = &b.prob.hess_pattern {
                for ((&i, &j), a) in p.rows.iter().zip(&p.cols).zip(&v) {
                    h[i * b.nx + j] += a;
                    if i != j {
                        h[j * b.nx + i] += a;
                    }
                }
            }
        }
        _ => {
            let k = b.free.len();
            if qnb.len() == k * k {
                for (p, &i) in b.free.iter().enumerate() {
                    for (q, &j) in b.free.iter().enumerate() {
                        // (the limited form's product isn't symmetric to the last bit)
                        h[i * b.nx + j] = (0.5 * qnb[p * k + q] + 0.5 * qnb[q * k + p]) / b.df;
                    }
                }
            }
        }
    }
    Ok(h)
}

/// Nothing to vary: only whether the constraints hold.
fn all_fixed<E>(b: &mut Base<'_, '_, E>, opts: &Options) -> Result<Solution, Error<E>> {
    let ns = b.ineq.len();
    let w: Vec<f64> = b.ineq.iter().map(|&i| b.cval[i] * b.dc[i]).collect();
    let (lam, z) = (vec![0.0; b.m], vec![0.0; ns]);
    let mut s = finish(b, Status::Converged, &w, &lam, &z, &z, None, 0.0, 0.0, vec![], opts).map_err(Error::User)?;
    if !(ipm::over_tol(&s.report, opts) <= 1.0) {
        // (every direction is fixed, so the point is stationary; the certificate is the violation's gradient)
        s.status = Status::LocallyInfeasible;
        for i in 0..b.m {
            let (l, u) = (b.prob.cl[i], b.prob.cu[i]);
            s.y[i] = if s.c[i] < l { b.dc[i] } else if s.c[i] > u { -b.dc[i] } else { 0.0 };
        }
        s.z.fill(0.0);
        s.report.dual_infeasibility = 0.0;
        if !s.c.iter().all(|v| v.is_finite()) {
            return Err(Error::NonFiniteStart("a constraint"));
        }
        // (the one made above was for multipliers 0)
        if opts.full_hess {
            s.hess = full_hessian(b, &s.x, &s.y, &[]).map_err(Error::User)?;
        }
        s.counts = b.cnt;
    }
    Ok(s)
}
