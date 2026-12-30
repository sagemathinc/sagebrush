//! Systems of nonlinear equations F(x) = 0 and fixed points x = G(x): globalised Newton (line search or dogleg, with
//! bounds, with deflation), Broyden, Newton-Krylov, Anderson acceleration. See SPEC.md for the definitions.

mod broyden;
mod ctx;
mod fixed;
mod krylov;
mod la;
mod newton;
mod sparse;

pub use fixed::{fixed_point, steffensen, wegstein, FixedPointOptions, ScalarOptions};
pub use sparse::{color_columns, Pattern};

use std::fmt;

/// Why a callback did not give a value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EvalError {
    /// Not defined at this point. A solver tries a shorter step.
    NotFinite,
    /// This callback is not provided.
    Unsupported,
    /// Stop everything.
    Abort,
}

/// The equations. Only `f` is required.
pub trait Problem {
    /// F(x), or G(x) for the fixed-point functions.
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError>;
    /// F at k points: `xs` and `out` hold k vectors, one after the other.
    fn f_columns(&mut self, xs: &[f64], k: usize, out: &mut [f64]) -> Result<(), EvalError> {
        let n = (xs.len() / k.max(1)).max(1);
        for (x, o) in xs.chunks_exact(n).zip(out.chunks_exact_mut(n)) {
            match self.f(x, o) {
                Err(EvalError::NotFinite) => o.fill(f64::NAN),
                r => r?,
            }
        }
        Ok(())
    }
    /// F(re + i im) for the complex step.
    fn f_complex(&mut self, _re: &[f64], _im: &[f64], _ore: &mut [f64], _oim: &mut [f64]) -> Result<(), EvalError> {
        Err(EvalError::Unsupported)
    }
    /// J(x) by columns: n^2 values, or the nonzeros in the order of the pattern.
    fn jacobian(&mut self, _x: &[f64], _out: &mut [f64]) -> Result<(), EvalError> {
        Err(EvalError::Unsupported)
    }
    /// J(x) v.
    fn jv(&mut self, _x: &[f64], _v: &[f64], _out: &mut [f64]) -> Result<(), EvalError> {
        Err(EvalError::Unsupported)
    }
    /// Told of every step taken: the point reached, F there, and the step's factor or radius (`TraceRow::control`). An error stops
    /// the run with `Error::Aborted`; the solver does not call F again.
    fn accepted(&mut self, _x: &[f64], _f: &[f64], _control: f64) -> Result<(), EvalError> {
        Ok(())
    }
    /// An approximation of J(x)^-1 v.
    fn precondition(&mut self, _x: &[f64], _v: &[f64], _out: &mut [f64]) -> Result<(), EvalError> {
        Err(EvalError::Unsupported)
    }
}

struct FnProblem<C>(C);

impl<C: FnMut(&[f64], &mut [f64])> Problem for FnProblem<C> {
    fn f(&mut self, x: &[f64], out: &mut [f64]) -> Result<(), EvalError> {
        (self.0)(x, out);
        Ok(())
    }
}

/// A problem from a closure that writes F(x) into its second argument.
pub fn from_fn<C: FnMut(&[f64], &mut [f64])>(c: C) -> impl Problem {
    FnProblem(c)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    NewtonLineSearch,
    NewtonDogleg,
    Broyden,
    BroydenLimited,
    NewtonKrylov,
}

/// Where the Jacobian comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Derivative {
    Forward,
    Complex,
    User,
}

#[derive(Clone, Debug)]
pub struct Options {
    pub method: Method,
    pub derivative: Derivative,
    /// Nonzeros of the Jacobian: coloured differences, and a banded factorisation when that is cheaper.
    pub pattern: Option<Pattern>,
    /// Stop when max |F_i| / typf_i <= tol_f. The only way to `Converged`. Not relative: where F is a difference of numbers of size 1e6,
    /// rounding leaves about 1e-10, and `typf` or a larger `tol_f` is needed; else a zero ends as `StepTooSmall`.
    pub tol_f: f64,
    /// Stop when max |s_i| / max(|x_i|, typx_i) <= tol_x.
    pub tol_x: f64,
    /// Tolerance of the local-minimum test.
    pub tol_g: f64,
    pub max_iter: usize,
    /// Largest number of evaluations of F (a complex one counts as one). A trial point that is not finite counts, too, though F is not called there.
    pub max_evals: usize,
    /// Typical sizes of x and F; empty: all 1.
    pub typx: Vec<f64>,
    pub typf: Vec<f64>,
    /// Bounds; empty: none. Infinite entries are allowed.
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
    /// Points handed to `f_columns` at a time.
    pub batch: usize,
    /// Dogleg: the first radius is this factor times |D x0| (or the factor itself when x0 = 0).
    pub trust_factor: f64,
    /// Dogleg: weigh the variables by the column norms of J.
    pub auto_scale: bool,
    /// Broyden: a new Jacobian after this many steps; 0: 2n.
    pub broyden_restart: usize,
    /// Limited-memory Broyden: number of pairs kept.
    pub memory: usize,
    /// Newton-Krylov: GMRES(m), the largest number of its cycles for a step, and the forcing terms.
    pub gmres_m: usize,
    pub gmres_cycles: usize,
    pub eta0: f64,
    pub eta_max: f64,
    pub ew_gamma: f64,
    pub ew_alpha: f64,
    /// Use `Problem::jv` instead of differences.
    pub user_jv: bool,
    /// Use `Problem::precondition` (Newton-Krylov, limited-memory Broyden).
    pub use_preconditioner: bool,
    /// Matrix-free methods: when a step fails and n is at most this, form J once for the local-minimum test. Only then is `pattern` used by them.
    pub diagnose_max_n: usize,
    /// Evaluate J at the result for `error_estimate` and `condition`.
    pub final_jacobian: bool,
    /// Known solutions to stay away from, the power p and the shift sigma. A multiple zero is known only roughly, and
    /// `solve` can come back to it: compare the result with these. `find_solutions` does so.
    pub deflate: Vec<Vec<f64>>,
    pub deflation_power: f64,
    pub deflation_shift: f64,
    /// Number of trace rows kept.
    pub trace_max: usize,
    /// Bytes of workspace allowed; the default is no limit of its own.
    pub max_memory: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            method: Method::NewtonLineSearch,
            derivative: Derivative::Forward,
            pattern: None,
            tol_f: 1e-10,
            tol_x: 1e-14,
            tol_g: 1e-6,
            max_iter: 400,
            max_evals: 1_000_000,
            typx: Vec::new(),
            typf: Vec::new(),
            lower: Vec::new(),
            upper: Vec::new(),
            batch: 1,
            trust_factor: 100.0,
            auto_scale: true,
            broyden_restart: 0,
            memory: 20,
            gmres_m: 30,
            gmres_cycles: 20,
            eta0: 0.5,
            eta_max: 0.9,
            ew_gamma: 0.9,
            ew_alpha: 2.0,
            user_jv: false,
            use_preconditioner: false,
            diagnose_max_n: 200,
            final_jacobian: true,
            deflate: Vec::new(),
            deflation_power: 2.0,
            deflation_shift: 1.0,
            trace_max: 1000,
            max_memory: usize::MAX,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The residual is at most `tol_f`.
    Converged,
    /// The step is below `tol_x`, or no acceptable step exists, and the residual is above `tol_f`.
    StepTooSmall,
    /// |F| passes the test for a local minimum (SPEC.md) and the residual is above `tol_f`. A saddle or a very flat place can pass as well.
    /// Beside a zero of F with a singular J rounding can keep the residual above `tol_f`. Such runs mostly end with `StepTooSmall`, and so do true
    /// minima with so small an |F|. But beside such a zero, or exactly at it, this status can still come where constants cancel inside F, F has a
    /// second zero near 0 or 2x, or the zero lies at a bound (examples in SPEC.md). The residual tells: compare it with the rounding of F's own
    /// terms before a point is thrown away.
    LocalMinimum,
    IterationLimit,
    EvaluationLimit,
    /// F or its derivatives are not finite at the start or wherever the solver tried to go.
    NonFinite,
    /// GMRES made no progress.
    LinearSolveFailed,
}

/// What produced a step.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StepKind {
    Start,
    Newton,
    /// Levenberg's perturbed step.
    Perturbed,
    Dogleg,
    Broyden,
    /// Projected Newton step.
    Projected,
    /// Newton step in the variables that are not at a bound.
    Reduced,
    /// Projected gradient.
    Gradient,
    Krylov,
    /// Plain (mixed) fixed-point step.
    Plain,
    /// Anderson, Steffensen or Wegstein step.
    Accelerated,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TraceRow {
    pub iteration: usize,
    pub kind: StepKind,
    /// max |F_i| / typf_i after the step
    pub residual: f64,
    /// max |s_i| / max(|x_i|, typx_i)
    pub step: f64,
    /// The factor of the line search; for the dogleg the radius after the step; for `fixed_point` the mixing used; for
    /// scalars the q of x+ = q x + (1 - q) g(x).
    pub control: f64,
    /// Evaluations of F so far.
    pub evaluations: usize,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Counts {
    /// Evaluations of F, all of them.
    pub f: usize,
    /// Those spent on difference Jacobians (or complex steps).
    pub f_for_jacobian: usize,
    pub jacobians: usize,
    /// Products J v.
    pub jv: usize,
    /// Groups of columns in the last difference Jacobian (n without a pattern).
    pub colors: usize,
    /// Broyden: Jacobians or restarts after the first; Anderson: histories dropped.
    pub restarts: usize,
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub x: Vec<f64>,
    /// F(x), or G(x) - x.
    pub f: Vec<f64>,
    /// max |f_i| / typf_i
    pub residual: f64,
    pub status: Status,
    /// Some x_i equals a finite bound.
    pub at_bound: bool,
    pub error_estimate: Option<f64>,
    pub condition: Option<f64>,
    pub iterations: usize,
    pub counts: Counts,
    pub trace: Vec<TraceRow>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    InvalidInput(&'static str),
    Unsupported(&'static str),
    TooLarge,
    Cancelled,
    Aborted,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::InvalidInput(t) => write!(f, "invalid input: {t}"),
            Error::Unsupported(t) => write!(f, "not supported: {t}"),
            Error::TooLarge => f.write_str("the workspace would exceed max_memory"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Aborted => f.write_str("stopped by the callback"),
        }
    }
}

impl std::error::Error for Error {}

/// Looks for a zero of F from x0. `cancel` is asked before every call of a callback that evaluates F (once for the up to `batch` points
/// of one `f_columns`) and in the long loops.
pub fn solve(
    p: &mut dyn Problem,
    x0: &[f64],
    o: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    let mut c = ctx::Ctx::new(p, x0, o, cancel)?;
    let start = c.start(x0);
    let run = start.and_then(|()| match o.method {
        Method::NewtonLineSearch if c.bounded() => newton::bounded(&mut c),
        Method::NewtonLineSearch => newton::line_search(&mut c),
        Method::NewtonDogleg => newton::dogleg(&mut c),
        Method::Broyden => broyden::dense(&mut c),
        Method::BroydenLimited => broyden::limited(&mut c),
        Method::NewtonKrylov => krylov::newton_krylov(&mut c),
    });
    c.finish(run)
}

/// Up to `max` different zeros from the same start: each search is deflated by those found before (and by
/// `o.deflate`). `max` above 1 needs `NewtonLineSearch` without bounds. The last entry is the search that failed, if one did. A multiple zero is known only roughly, and the
/// deflated equations still have it: a result nearer to an earlier one, or to one in `o.deflate`, than ten times the sum of their
/// error estimates (or than 1e-5 relative) is left out and ends the search. For the ones in `o.deflate` the estimates
/// are computed here (F and one Jacobian each, when the first search converges) and used up to 1e-3 (relative); no `counts` holds these evaluations.
pub fn find_solutions(
    p: &mut dyn Problem,
    x0: &[f64],
    max: usize,
    o: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Vec<Solution>, Error> {
    let bounded = !(o.lower.is_empty() && o.upper.is_empty());
    if max > 1 && (bounded || o.method != Method::NewtonLineSearch) {
        return Err(Error::Unsupported("more than one solution needs NewtonLineSearch without bounds"));
    }
    let mut o = o.clone();
    let mut out: Vec<Solution> = Vec::new();
    let mut known: Option<Vec<Solution>> = None;
    while out.len() < max {
        let s = solve(p, x0, &o, cancel)?;
        let ok = s.status == Status::Converged;
        let same = |t: &Solution| {
            let e = 10.0 * (s.error_estimate.unwrap_or(0.0) + t.error_estimate.unwrap_or(0.0));
            let typ = |i: usize| o.typx.get(i).copied().unwrap_or(1.0);
            s.x.iter().zip(&t.x).enumerate().all(|(i, (a, b))| (a - b).abs() <= e.max(1e-5 * b.abs().max(typ(i))))
        };
        if ok && known.is_none() {
            // no steps: only F and the error estimate at each of them
            let still = Options { max_iter: 0, deflate: Vec::new(), ..o.clone() };
            let mut at = o.deflate.iter().map(|r| solve(p, r, &still, cancel)).collect::<Result<Vec<_>, _>>()?;
            // a large estimate tells nothing about a zero: the point is none
            let size = |x: &[f64]| x.iter().enumerate().fold(0.0f64, |m, (i, v)| m.max(v.abs()).max(o.typx.get(i).copied().unwrap_or(1.0)));
            at.iter_mut().for_each(|t| t.error_estimate = t.error_estimate.filter(|e| *e <= 1e-3 * size(&t.x)));
            known = Some(at);
        }
        if ok && out.iter().chain(known.iter().flatten()).any(same) {
            break;
        }
        o.deflate.push(s.x.clone());
        out.push(s);
        if !ok || o.deflate.last().is_some_and(|r| r == x0) {
            break;
        }
    }
    Ok(out)
}

/// J(x) as the solvers form it, by columns (n^2 values, zeros outside the pattern), and the counts.
/// `None` when it is not finite.
pub fn jacobian(
    p: &mut dyn Problem,
    x: &[f64],
    o: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Option<Vec<f64>>, Counts), Error> {
    let mut c = ctx::Ctx::new(p, x, o, cancel)?;
    c.full_jacobian(x)
}
