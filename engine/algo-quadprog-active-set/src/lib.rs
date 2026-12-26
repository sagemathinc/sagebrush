//! General dense quadratic programs: minimise (1/2) x'Hx + g'x subject to cl <= Ax <= cu, l <= x <= u, for symmetric H of
//! any inertia, by an inertia-controlling primal active-set method (Gill, Murray, Saunders, Wright, SIAM Review 33 (1991) 1-36).
//! What the verdicts mean, and what is proved, is in SPEC.md.

mod dense;
mod exact;
mod fact;
mod report;
mod solver;

pub use dense::Cancel;
use std::cell::Cell;
use std::fmt;

/// The data; matrices row-major. `x0`, if given, need not be feasible.
#[derive(Clone, Copy, Debug)]
pub struct Problem<'a> {
    pub n: usize,
    pub m: usize,
    pub h: &'a [f64],
    pub g: &'a [f64],
    pub a: &'a [f64],
    pub cl: &'a [f64],
    pub cu: &'a [f64],
    pub l: &'a [f64],
    pub u: &'a [f64],
    pub x0: Option<&'a [f64]>,
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// iterations of both phases together; `None`: 50 (n + m) + 1000
    pub max_iter: Option<usize>,
    /// relative feasibility tolerance the iteration starts with, in [1e-13, 1e-3]; the answer has to be right up to rounding
    pub feas_tol: f64,
    /// the same for multipliers and the reduced gradient
    pub opt_tol: f64,
}

impl Default for Options {
    fn default() -> Self {
        Options { max_iter: None, feas_tol: 1e-9, opt_tol: 1e-9 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// an array has the wrong length, or n = 0
    Dimension(&'static str),
    /// NaN, or an infinite entry where only finite ones are allowed
    NotFinite(&'static str),
    NotSymmetric { i: usize, j: usize },
    /// l > u or cl > cu: index j < n for a variable, n + i for row i
    BoundsCrossed { index: usize },
    /// a lower bound +inf or an upper bound -inf (index as above)
    InfiniteBound { index: usize },
    BadOption(&'static str),
    /// scaling the data leaves the range of doubles
    Range,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Dimension(s) => write!(f, "wrong length: {s}"),
            Error::NotFinite(s) => write!(f, "NaN or infinite entry in {s}"),
            Error::NotSymmetric { i, j } => write!(f, "H is not symmetric at ({i}, {j})"),
            Error::BoundsCrossed { index } => write!(f, "lower bound above upper bound at constraint {index}"),
            Error::InfiniteBound { index } => write!(f, "infinite bound on the wrong side at constraint {index}"),
            Error::BadOption(s) => write!(f, "bad option: {s}"),
            Error::Range => write!(f, "scaling the data leaves the range of doubles"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// What was proved about H.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Convexity {
    /// proved positive definite
    Definite,
    /// proved positive semidefinite (and singular, or definiteness was not decided)
    Semidefinite,
    /// proved: H + s diag(H) is positive semidefinite, for this s; H itself was not decided
    WithinRounding(f64),
    /// proved: H has a negative eigenvalue
    NotConvex,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Lower,
    Upper,
    Equal,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RayKind {
    /// d'Hd < 0
    NegativeCurvature,
    /// d'Hd = 0 and (Hx + g)'d < 0
    Linear,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Ray {
    pub d: Vec<f64>,
    pub kind: RayKind,
    /// the inequalities of the ray hold exactly for the given doubles; otherwise up to rounding
    pub exact: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Farkas {
    /// rows: > 0 uses cl, < 0 uses cu
    pub y: Vec<f64>,
    /// variables: > 0 uses l, < 0 uses u
    pub z: Vec<f64>,
    /// a proved lower bound of sum(y+ cl + y- cu) + sum(z+ l + z- u), less the residual at the finite bounds; > 0
    pub margin: f64,
    /// what y and z prove as they are, rounded: no feasible point has |x_j| <= radius * unit_j for all variables that lack a finite bound
    /// (inf: none at all). If it is finite, exact multipliers were proved to exist near y and z, so that there is none at all either
    pub radius: f64,
    /// the scale of each variable (powers of two)
    pub unit: Vec<f64>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Verdict {
    Global,
    NearGlobal,
    StrictLocal,
    KktPoint,
    Unbounded(Ray),
    Infeasible(Farkas),
    IterationLimit { feasible: bool },
    Unresolved,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Inertia {
    pub positive: usize,
    pub negative: usize,
    pub zero: usize,
}

/// Measured on the data as given, not scaled.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Residuals {
    /// largest violation of a row bound
    pub rows: f64,
    /// largest violation of a row bound, relative to sum |a_ij x_j| (at least 2^-1022; at most the largest double)
    pub rows_rel: f64,
    /// largest violation of a bound on a variable
    pub bounds: f64,
    /// max_j |(Hx + g - A'y - z)_j|
    pub stationarity: f64,
    /// max_j |(Hx + g - A'y - z)_j| / (|g_j| + (|H||x|)_j + (|A'||y|)_j + |z_j|)
    pub stationarity_rel: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub verdict: Verdict,
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub z: Vec<f64>,
    pub objective: f64,
    /// (constraint, side): j < n is variable j, n + i is row i; their normals are linearly independent up to rounding
    pub working_set: Vec<(usize, Side)>,
    /// of Z'HZ on the working set; all zero unless the verdict is one of the four KKT verdicts
    pub inertia: Inertia,
    pub convexity: Convexity,
    /// the sufficient condition (S) of SPEC.md holds for the numbers returned, up to the tolerances
    pub strict: bool,
    pub iterations: usize,
    pub residuals: Residuals,
}

/// Solves the problem. `cancel` is asked often; when it says true the answer is `Err(Cancelled)`.
pub fn solve(p: &Problem, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    check(p, opt)?;
    stoppable(cancel, &|c| solve_checked(p, opt, c))
}

/// Long passes over the data ask `cancel` too, and only leave early when it says true, with numbers that mean nothing. So a yes is
/// remembered: every later question gets it as well, and whatever `f` made of those numbers is not returned.
fn stoppable<T>(cancel: Cancel, f: &dyn Fn(Cancel) -> Result<T, Error>) -> Result<T, Error> {
    let stopped = Cell::new(false);
    let r = f(&|| {
        if !stopped.get() {
            stopped.set(cancel());
        }
        stopped.get()
    });
    if stopped.get() { Err(Error::Cancelled) } else { r }
}

fn solve_checked(p: &Problem, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    if p.x0.is_none() {
        return Ok(solver::run(p, opt, false, cancel)?.0);
    }
    let (s, far) = solver::run(p, opt, false, cancel)?;
    if !far || matches!(s.verdict, Verdict::Infeasible(_) | Verdict::IterationLimit { .. }) {
        return Ok(s);
    }
    // So far out rounding can hide that nothing is feasible: near 0 a proof of that would be found. For a semidefinite H the value does
    // not depend on the start, so all is solved again from 0, where nothing keeps x far out along a flat direction and the rounding
    // errors of the rows large; so is an answer that was refused.
    let flat = matches!(s.convexity, Convexity::Semidefinite | Convexity::WithinRounding(_)) && !matches!(s.verdict, Verdict::Unbounded(_));
    let again = flat || s.verdict == Verdict::Unresolved;
    let limit = opt.max_iter.unwrap_or(default_limit(p.n, p.m)).saturating_sub(s.iterations);
    let mut t = solver::run(&Problem { x0: None, ..*p }, &Options { max_iter: Some(limit), ..*opt }, !again, cancel)?.0;
    t.iterations += s.iterations;
    if again || matches!(t.verdict, Verdict::Infeasible(_)) {
        return Ok(t);
    }
    Ok(s)
}

/// The iterations allowed when the caller names no number.
pub(crate) fn default_limit(n: usize, m: usize) -> usize {
    n.saturating_add(m).saturating_mul(50).saturating_add(1000)
}

/// The convexity finding alone, for a symmetric H (row-major).
pub fn convexity(h: &[f64], n: usize, cancel: Cancel) -> Result<Convexity, Error> {
    if n == 0 || n.checked_mul(n) != Some(h.len()) {
        return Err(Error::Dimension("H"));
    }
    check_symmetry(h, n)?;
    stoppable(cancel, &|c| dense::convexity(h, n, c))
}

fn check(p: &Problem, opt: &Options) -> Result<(), Error> {
    let (n, m) = (p.n, p.m);
    if n == 0 {
        return Err(Error::Dimension("n = 0"));
    }
    for (v, len, name) in [
        (p.h, n.checked_mul(n), "H"),
        (p.g, Some(n), "g"),
        (p.a, m.checked_mul(n), "A"),
        (p.cl, Some(m), "cl"),
        (p.cu, Some(m), "cu"),
        (p.l, Some(n), "l"),
        (p.u, Some(n), "u"),
        (p.x0.unwrap_or(p.g), Some(n), "x0"),
    ] {
        if Some(v.len()) != len {
            return Err(Error::Dimension(name));
        }
    }
    for (v, name) in [(p.g, "g"), (p.a, "A"), (p.x0.unwrap_or(&[]), "x0")] {
        if v.iter().any(|t| !t.is_finite()) {
            return Err(Error::NotFinite(name));
        }
    }
    for (lo, hi, off) in [(p.l, p.u, 0), (p.cl, p.cu, n)] {
        for (i, (&a, &b)) in lo.iter().zip(hi).enumerate() {
            if a.is_nan() || b.is_nan() {
                return Err(Error::NotFinite("bounds"));
            }
            if a == f64::INFINITY || b == f64::NEG_INFINITY {
                return Err(Error::InfiniteBound { index: off + i });
            }
            if a > b {
                return Err(Error::BoundsCrossed { index: off + i });
            }
        }
    }
    for (t, name) in [(opt.feas_tol, "feas_tol"), (opt.opt_tol, "opt_tol")] {
        if !(1e-13..=1e-3).contains(&t) {
            return Err(Error::BadOption(name));
        }
    }
    check_symmetry(p.h, n)
}

/// H finite, and symmetric up to 1e-12 max|H|. Where (H + H')/2 is needed, `dense::mean` forms it from the data, after scaling:
/// before scaling, the half of a subnormal number would be rounded.
fn check_symmetry(h: &[f64], n: usize) -> Result<(), Error> {
    if h.iter().any(|t| !t.is_finite()) {
        return Err(Error::NotFinite("H"));
    }
    let big = dense::inf(h);
    for i in 0..n {
        for j in 0..i {
            let (a, b) = (h[i * n + j], h[j * n + i]);
            // halves: a - b cannot overflow then
            if a != b && (a * 0.5 - b * 0.5).abs() > 0.5e-12 * big {
                return Err(Error::NotSymmetric { i, j });
            }
        }
    }
    Ok(())
}
