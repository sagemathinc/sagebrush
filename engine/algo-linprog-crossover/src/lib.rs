//! Crossover: from an approximate optimal pair (x, y) of a linear program to an optimal basis.
//!
//! The program is: minimise c'x subject to rl <= Ax <= ru and l <= x <= u. `SPEC.md` has the definitions, what is
//! proved, and the tolerances.
//!
//! ```
//! use lp_crossover::{crossover, Options, Problem, Status};
//! // minimise x0 + x1 subject to x0 + x1 = 1, 0 <= x; every feasible point is optimal
//! let p = Problem::new(1, 2, &[0, 1, 2], &[0, 0], &[1.0, 1.0], &[1.0, 1.0], &[1.0], &[1.0], &[0.0; 2], &[f64::INFINITY; 2]).unwrap();
//! let r = crossover(&p, &[0.5, 0.5], &[1.0], &Options::default(), &|| false).unwrap();
//! assert_eq!(r.x, vec![1.0, 0.0]);
//! assert_eq!(r.cols, vec![Status::Basic, Status::Lower]);
//! assert_eq!(r.primal_pushes, 1);
//! ```

mod certify;
mod crash;
mod exact;
mod push;
mod simplex;
mod work;

pub use exact::{crossover_exact, exact_vertex, ExactCrossover, ExactError, ExactProblem, ExactVertex};
use lp_basis_lu::ColMatrix;
use std::fmt;

/// Where a variable (a column) or an activity (a row) is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Status {
    Basic,
    /// Nonbasic at its lower bound; also used when both bounds are equal.
    Lower,
    /// Nonbasic at its upper bound.
    Upper,
    /// Nonbasic, without bounds, at 0.
    Free,
}

/// Why the clean-up ended without an optimal basis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    /// The dual simplex method found no entering variable: the program is probably infeasible. Not a proof.
    LooksInfeasible,
    /// The primal simplex method found no leaving variable: the program is probably unbounded. Not a proof.
    LooksUnbounded,
    /// `Options::max_cleanup` pivots were made.
    PivotLimit,
    /// Rounding errors kept the method from a basis that passes the final test.
    Numerical,
}

/// Why a call gave no optimal basis.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// A vector or the matrix has a wrong shape.
    Shape(&'static str),
    /// A NaN, or an infinite number where a finite one is needed. The text names the argument.
    NonFinite(&'static str),
    /// A lower bound above its upper bound, or +inf as a lower or -inf as an upper bound. For row i, `index` is n + i.
    Bounds { index: usize },
    /// A row index outside the matrix.
    IndexOutOfRange { index: usize, limit: usize },
    /// A row twice in one column.
    RepeatedIndex { index: usize },
    /// Too many rows or variables, or more entries in a basis and its factors than `Options::max_entries`.
    TooLarge { size: usize, limit: usize },
    /// An option outside its range.
    BadOption(&'static str),
    /// Ax or c - A'y, for the given pair or for every basis that was tried, leaves the range of double precision.
    Overflow,
    /// The caller asked to stop.
    Cancelled,
    /// No basis passed the final test. `best` is the basis with the least violations that was met.
    NotOptimal { reason: Reason, best: Box<Crossover> },
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Shape(s) => write!(f, "bad shape: {s}"),
            Error::NonFinite(s) => write!(f, "{s} has an entry that is not finite"),
            Error::Bounds { index } => write!(f, "the bounds of variable {index} (rows after columns) admit no value"),
            Error::IndexOutOfRange { index, limit } => write!(f, "index {index} is not below {limit}"),
            Error::RepeatedIndex { index } => write!(f, "index {index} is repeated"),
            Error::TooLarge { size, limit } => write!(f, "size {size} is over the limit {limit}"),
            Error::BadOption(s) => write!(f, "bad option: {s}"),
            Error::Overflow => f.write_str("the numbers leave the range of double precision"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::NotOptimal { reason, best } => write!(
                f,
                "no optimal basis ({reason:?}); the best one violates the primal by {:e} and the dual by {:e}",
                best.primal_violation, best.dual_violation
            ),
        }
    }
}

impl std::error::Error for Error {}

impl From<lp_basis_lu::Error> for Error {
    fn from(e: lp_basis_lu::Error) -> Self {
        use lp_basis_lu::Error as L;
        match e {
            L::IndexOutOfRange { index, limit } => Error::IndexOutOfRange { index, limit },
            L::RepeatedIndex { index } => Error::RepeatedIndex { index },
            L::NonFinite => Error::NonFinite("the matrix"),
            L::Shape(s) => Error::Shape(s),
            L::BadOption(s) => Error::BadOption(s),
            L::TooLarge { size, limit } => Error::TooLarge { size, limit },
            L::Cancelled => Error::Cancelled,
            // the other values are handled where they occur
            _ => Error::Overflow,
        }
    }
}

/// A linear program: minimise c'x subject to rl <= Ax <= ru, l <= x <= u. Bounds may be infinite.
#[derive(Debug, Clone)]
pub struct Problem {
    pub(crate) a: ColMatrix,
    pub(crate) c: Vec<f64>,
    pub(crate) rl: Vec<f64>,
    pub(crate) ru: Vec<f64>,
    pub(crate) l: Vec<f64>,
    pub(crate) u: Vec<f64>,
}

impl Problem {
    /// Column j of the m x n matrix A has the entries `ptr[j]..ptr[j + 1]` of `row` and `val`, in any order.
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        m: usize, n: usize, ptr: &[usize], row: &[usize], val: &[f64], c: &[f64], rl: &[f64], ru: &[f64], l: &[f64], u: &[f64],
    ) -> Result<Self, Error> {
        if c.len() != n || l.len() != n || u.len() != n {
            return Err(Error::Shape("c, l and u must have length n"));
        }
        if rl.len() != m || ru.len() != m {
            return Err(Error::Shape("rl and ru must have length m"));
        }
        if n.checked_add(m).is_none_or(|t| t >= u32::MAX as usize) {
            return Err(Error::TooLarge { size: n, limit: u32::MAX as usize - 1 });
        }
        if c.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFinite("c"));
        }
        let bounds = l.iter().chain(rl).zip(u.iter().chain(ru));
        for (index, (&lo, &up)) in bounds.enumerate() {
            if lo.is_nan() || up.is_nan() {
                return Err(Error::NonFinite("a bound"));
            }
            if lo > up || lo == f64::INFINITY || up == f64::NEG_INFINITY {
                return Err(Error::Bounds { index });
            }
        }
        let a = ColMatrix::new(m, n, ptr, row, val)?;
        Ok(Problem { a, c: c.to_vec(), rl: rl.to_vec(), ru: ru.to_vec(), l: l.to_vec(), u: u.to_vec() })
    }
    pub fn rows(&self) -> usize {
        self.a.rows()
    }
    pub fn cols(&self) -> usize {
        self.a.cols()
    }
}

/// Settings of `crossover`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    /// The largest violation of a bound or of a sign that the result may have, apart from an allowance for rounding (SPEC.md);
    /// in [1e-10, 1e-3].
    pub tol: f64,
    /// Limit for the pivots and bound flips of the clean-up; `None`: no limit.
    pub max_cleanup: Option<usize>,
    /// `Crossover::far` is set if more than this share of the variables is infeasible after the pushes; in [0, 1].
    pub far_share: f64,
    /// Limit for the entries of the factors of a basis, as `lp_basis_lu::Options::max_entries`.
    pub max_entries: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { tol: 1e-7, max_cleanup: None, far_share: 0.1, max_entries: lp_basis_lu::Options::default().max_entries }
    }
}

/// A basis, the point and the dual it defines, and how it was found.
#[derive(Debug, Clone, PartialEq)]
pub struct Crossover {
    /// The status of each column and each row. Exactly m of them together are `Basic`.
    pub cols: Vec<Status>,
    pub rows: Vec<Status>,
    /// The basic solution.
    pub x: Vec<f64>,
    /// Ax, computed from `x`.
    pub activity: Vec<f64>,
    /// The dual; 0 in basic rows.
    pub y: Vec<f64>,
    /// c - A'y, computed from `y`.
    pub z: Vec<f64>,
    /// c'x for the result and for the given x; +-inf if that is beyond the range of doubles.
    pub objective: f64,
    pub input_objective: f64,
    /// Variables pushed to a bound, and how many of these pushes changed the basis.
    pub primal_pushes: usize,
    pub primal_pivots: usize,
    /// Reduced costs of basic variables pushed to 0, and how many of these pushes changed the basis.
    pub dual_pushes: usize,
    pub dual_pivots: usize,
    /// Pivots and bound flips of the simplex methods after the pushes.
    pub cleanup_pivots: usize,
    /// The share of the n + m variables that violated a bound or a sign after the pushes, and whether it is above
    /// `Options::far_share`.
    pub cleanup_share: f64,
    pub far: bool,
    /// The largest violations in the result (SPEC.md), without any allowance.
    pub primal_violation: f64,
    pub dual_violation: f64,
}

/// Finds an optimal basis from an approximate optimal pair: `x` has length n, `y` length m, with c - A'y the reduced costs.
///
/// `cancel` is polled now and then; the call ends with `Error::Cancelled` when it returns true.
pub fn crossover(p: &Problem, x: &[f64], y: &[f64], opts: &Options, cancel: &dyn Fn() -> bool) -> Result<Crossover, Error> {
    if x.len() != p.cols() {
        return Err(Error::Shape("x must have length n"));
    }
    if y.len() != p.rows() {
        return Err(Error::Shape("y must have length m"));
    }
    if x.iter().any(|v| !v.is_finite()) {
        return Err(Error::NonFinite("x"));
    }
    if y.iter().any(|v| !v.is_finite()) {
        return Err(Error::NonFinite("y"));
    }
    if !(opts.tol >= 1e-10 && opts.tol <= 1e-3) {
        return Err(Error::BadOption("tol must be in [1e-10, 1e-3]"));
    }
    if !(opts.far_share >= 0.0 && opts.far_share <= 1.0) {
        return Err(Error::BadOption("far_share must be in [0, 1]"));
    }
    if opts.max_entries == 0 {
        return Err(Error::BadOption("max_entries must be positive"));
    }
    if cancel() {
        return Err(Error::Cancelled);
    }
    let mut w = work::Work::new(p, x, y, opts, cancel)?;
    w.crash()?;
    w.push_all()?;
    w.finish(x)
}
