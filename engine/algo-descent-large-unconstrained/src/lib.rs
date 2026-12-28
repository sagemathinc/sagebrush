//! Smooth minimisation with derivatives, with or without bounds. SPEC.md has the definitions.

mod bounds;
mod checks;
mod driver;
mod lines;
mod linesearch;
mod subproblem;
mod trust;
mod vecs;

pub use checks::{check_gradient, smallest_curvature};
pub use driver::minimize;
pub use linesearch::{line_search, SearchOutcome};
pub use subproblem::{
    cubic_exact, cubic_lanczos, trs_dogleg, trs_dogleg_until, trs_exact, trs_lanczos, trs_steihaug, LanczosOptions, Operator, SubOptions,
};

/// The symmetric matrix of second derivatives, all of it (both triangles).
#[derive(Debug, Clone, PartialEq)]
pub enum Hessian {
    /// n x n numbers, row by row.
    Dense(Vec<f64>),
    /// Compressed sparse rows: row i has the columns `idx[ptr[i]..ptr[i + 1]]` and the values at the same places.
    /// Repeated columns are added.
    Sparse { ptr: Vec<usize>, idx: Vec<usize>, val: Vec<f64> },
}

/// What is minimised. Only `dim`, `value` and `gradient` are required.
pub trait Problem {
    fn dim(&self) -> usize;
    fn value(&mut self, x: &[f64]) -> f64;
    fn gradient(&mut self, x: &[f64], g: &mut [f64]);
    /// Both at one point; override it when they share work.
    fn value_gradient(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        self.gradient(x, g);
        self.value(x)
    }
    fn hessian(&mut self, _x: &[f64]) -> Option<Hessian> {
        None
    }
    /// out := H(x) v; `false` if there is no such product.
    fn hess_vec(&mut self, _x: &[f64], _v: &[f64], _out: &mut [f64]) -> bool {
        false
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Method {
    TrustExact,
    TrustSteihaug,
    TrustLanczos,
    TrustDogleg,
    Cubic,
    Bfgs,
    Lbfgs,
    NewtonCg,
    CgHagerZhang,
    CgPolakRibiere,
    LbfgsB,
    ProjectedNewton,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SecondCheck {
    /// Run it if the problem has `hess_vec` or `hessian`.
    Auto,
    /// Also with differences of gradients.
    Always,
    Never,
}

/// Lower and upper bounds; infinities are allowed on their own sides.
#[derive(Debug, Clone, PartialEq)]
pub struct Bounds {
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
}

/// State a later run can start from.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct WarmStart {
    pub radius: Option<f64>,
    pub sigma: Option<f64>,
    /// (s, y), oldest first.
    pub pairs: Vec<(Vec<f64>, Vec<f64>)>,
    /// n x n inverse BFGS matrix, row by row.
    pub inverse: Option<Vec<f64>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Options {
    pub method: Method,
    /// Stop when the largest component of the projected gradient is at most this.
    pub gtol: f64,
    /// Relative decrease of f at which to stop; 0 switches the test off.
    pub ftol: f64,
    /// Relative step at which to stop; 0 switches the test off.
    pub xtol: f64,
    pub max_iterations: usize,
    /// Limit on calls of f during the minimisation. The calls of the two checks (`Counts::check_f`) come on top.
    pub max_evaluations: usize,
    /// Relative noise of f assumed by the line searches.
    pub noise: f64,
    /// Sufficient decrease.
    pub c1: f64,
    /// Curvature; `None`: 0.9, and 0.1 for conjugate gradients.
    pub c2: Option<f64>,
    /// Longest step |x_new - x| of a line search.
    pub max_step: f64,
    /// Pairs kept by the limited-memory methods.
    pub memory: usize,
    pub initial_radius: Option<f64>,
    pub max_radius: f64,
    pub x_limit: f64,
    /// Check the gradient at the start and don't minimise if it is wrong.
    pub check_gradient: bool,
    /// Components a gradient check may look at.
    pub check_components: usize,
    pub second_check: SecondCheck,
    pub second_steps: usize,
    /// Inner steps of the CG and Lanczos subproblem solvers; `None`: 2 n, at most 1000 (Lanczos: at most 300). A given number is
    /// used as it is: with a huge one and a product H v that isn't symmetric CG can go on for as many steps (`cancel` is asked in each).
    pub inner_steps: Option<usize>,
    /// Keep one [`Step`] per accepted step.
    pub keep_log: bool,
    /// Numbers of working memory allowed; by default there is no limit.
    pub max_doubles: usize,
    pub warm: Option<WarmStart>,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            method: Method::Lbfgs,
            gtol: 1e-5,
            ftol: 0.0,
            xtol: 0.0,
            max_iterations: 15000,
            max_evaluations: 50000,
            noise: 1e-13,
            c1: 1e-4,
            c2: None,
            max_step: f64::INFINITY,
            memory: 10,
            initial_radius: None,
            max_radius: 1e100,
            x_limit: 1e50,
            check_gradient: false,
            check_components: 1000,
            second_check: SecondCheck::Auto,
            second_steps: 60,
            inner_steps: None,
            keep_log: false,
            max_doubles: usize::MAX,
            warm: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    Dimension,
    NonFiniteInput,
    BadBounds(usize),
    BadOption(&'static str),
    NonFiniteStart,
    HessianMissing,
    BadHessian(&'static str),
    BoundsUnsupported,
    TooLarge,
    BadWarmStart,
    Cancelled,
    NotConverged,
    /// The answer lies outside the range of doubles.
    OutOfRange,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension => f.write_str("the lengths of the arguments don't agree, or n = 0"),
            Error::NonFiniteInput => f.write_str("an argument has an infinite or undefined entry"),
            Error::BadBounds(i) => write!(f, "component {i} has no point between its bounds"),
            Error::BadOption(s) => write!(f, "option {s} is out of range"),
            Error::NonFiniteStart => f.write_str("the function or its gradient isn't finite at the start"),
            Error::HessianMissing => f.write_str("this method needs the Hessian matrix"),
            Error::BadHessian(s) => write!(f, "bad Hessian: {s}"),
            Error::BoundsUnsupported => f.write_str("this method doesn't take bounds"),
            Error::TooLarge => f.write_str("the problem needs more memory than max_doubles allows"),
            Error::BadWarmStart => f.write_str("the warm start doesn't fit the problem"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::NotConverged => f.write_str("the subproblem solver didn't reach its tolerance"),
            Error::OutOfRange => f.write_str("the answer lies outside the range of doubles"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    GradientSmall,
    FunctionConverged,
    StepSmall,
    NoProgress,
    LineSearchFailed,
    WrongGradient,
    Unbounded,
    IterationLimit,
    EvaluationLimit,
    Stopped,
    Cancelled,
}

/// Why a step was accepted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StepKind {
    Strong,
    Approximate,
    AtBound,
    Decrease,
    Projected,
    Ratio,
}

/// One accepted step.
#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub kind: StepKind,
    pub f_old: f64,
    pub f_new: f64,
    /// g'd at the old point (d the direction; for trust regions d is the step).
    pub slope_old: f64,
    /// g'd at the new point.
    pub slope_new: f64,
    /// Step length along d (1 for trust regions).
    pub alpha: f64,
    /// s'y of the step.
    pub sy: f64,
    /// Whether the pair (s, y) went into a quasi-Newton matrix.
    pub stored: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Counts {
    pub f: usize,
    pub g: usize,
    pub hv: usize,
    /// Calls of `hessian`, also the one that the second-order check makes at the last point.
    pub h: usize,
    pub check_f: usize,
    pub check_g: usize,
    pub check_hv: usize,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GradientCheck {
    pub ok: bool,
    /// Components looked at (some may have had no room for a difference).
    pub checked: usize,
    /// The component with the largest error relative to its tolerance.
    pub worst: usize,
    pub given: f64,
    pub difference: f64,
    pub tolerance: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Minimum,
    Saddle,
    Degenerate,
    NoFreeVariables,
    NotChecked,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SecondOrder {
    pub verdict: Verdict,
    /// Smallest Ritz value.
    pub lambda: f64,
    /// |H v - lambda v| on the free variables, |v| = 1.
    pub residual: f64,
    pub tolerance: f64,
    pub steps: usize,
    /// v; empty if not checked.
    pub direction: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Report {
    pub x: Vec<f64>,
    pub f: f64,
    pub g: Vec<f64>,
    pub pg_norm: f64,
    pub status: Status,
    pub iterations: usize,
    pub counts: Counts,
    /// -1 at the lower bound, 1 at the upper bound, 0 free.
    pub active: Vec<i8>,
    pub start_projected: bool,
    pub hv_by_differences: bool,
    pub second: SecondOrder,
    pub gradient_check: Option<GradientCheck>,
    pub log: Vec<Step>,
    pub warm: WarmStart,
}

/// What a callback sees after each accepted step.
pub struct Iterate<'a> {
    pub iteration: usize,
    pub x: &'a [f64],
    pub f: f64,
    pub pg_norm: f64,
}

/// `callback` returns `false` to stop. `cancel` is polled in every loop and returns `true` to stop.
#[derive(Default)]
pub struct Hooks<'a> {
    #[allow(clippy::type_complexity)]
    pub callback: Option<&'a mut dyn FnMut(&Iterate) -> bool>,
    pub cancel: Option<&'a dyn Fn() -> bool>,
}

/// Evidence for a subproblem's solution (SPEC.md, Definitions).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Certificate {
    pub residual: f64,
    pub complementarity: f64,
    pub psd_shift: f64,
    pub gap: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SubKind {
    /// The minimiser lies inside the region.
    Interior,
    /// On the boundary (for the cubic problem: the ordinary case).
    Boundary,
    /// Completed with an eigenvector.
    HardCase,
    /// Steihaug: stopped on the boundary at a direction of negative curvature.
    NegativeCurvature,
    /// Steps used up.
    Limit,
}

#[derive(Debug, Clone, PartialEq)]
pub struct SubSolution {
    pub p: Vec<f64>,
    pub mu: f64,
    /// Value of the model at p (at most 0).
    pub value: f64,
    pub kind: SubKind,
    /// `None` where the solver has no factorisation of B + mu I.
    pub certificate: Option<Certificate>,
    /// Factorisations, or products with B.
    pub work: usize,
}

/// (Pg)_i = min(g_i, x_i - l_i) for g_i > 0, max(g_i, x_i - u_i) for g_i < 0.
pub fn projected_gradient(x: &[f64], g: &[f64], bounds: Option<&Bounds>) -> Result<Vec<f64>, Error> {
    if x.len() != g.len() {
        return Err(Error::Dimension);
    }
    let Some(b) = bounds else { return Ok(g.to_vec()) };
    if b.lower.len() != x.len() || b.upper.len() != x.len() {
        return Err(Error::Dimension);
    }
    Ok((0..x.len()).map(|i| pg1(x[i], g[i], b.lower[i], b.upper[i])).collect())
}

pub(crate) fn pg1(x: f64, g: f64, l: f64, u: f64) -> f64 {
    if g > 0.0 {
        g.min(x - l)
    } else if g < 0.0 {
        g.max(x - u)
    } else {
        g
    }
}
