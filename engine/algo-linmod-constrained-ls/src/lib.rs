//! Linear least squares with equality, inequality and bound constraints, with a certificate (see SPEC.md).
//!
//! minimise (1/2) sum_i w_i (A x - b)_i^2 subject to E x = f, G x >= h, l <= x <= u.

mod certify;
mod dual;
mod exact;
mod la;
mod prep;
mod primal;
mod stats;
#[cfg(test)]
mod tests;

pub use certify::Certificate;
pub use stats::{NoStats, Stats};

/// The cancel check: `true` asks the computation to stop.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// Ask `cancel` after every few million operations: `more` is what the next step costs.
pub(crate) fn every(work: &mut usize, more: usize, cancel: Cancel) -> Result<(), Error> {
    *work = work.saturating_add(more);
    if *work > 4_000_000 {
        *work = 0;
        return poll(cancel);
    }
    Ok(())
}

/// The largest square work arrays, 2 (p + 1) p doubles, must fit the address space.
fn addressable(p: usize) -> bool {
    p.checked_add(1).and_then(|k| k.checked_mul(p)).is_some_and(|k| k <= isize::MAX as usize / 16)
}

/// The data. Matrices are row-major with `p` columns; an empty slice is an absent block.
#[derive(Clone, Copy, Debug, Default)]
pub struct Problem<'a> {
    pub p: usize,
    /// n x p, n = b.len() (n = 0 is allowed)
    pub a: &'a [f64],
    pub b: &'a [f64],
    /// positive weights; empty: all 1
    pub w: &'a [f64],
    pub e: &'a [f64],
    pub f: &'a [f64],
    pub g: &'a [f64],
    /// an entry may be -infinity (the row then constrains nothing)
    pub h: &'a [f64],
    /// lower bounds, -infinity allowed; empty: none
    pub l: &'a [f64],
    /// upper bounds, +infinity allowed; empty: none
    pub u: &'a [f64],
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Options {
    /// Compute the statistical output (equality constraints only).
    pub stats: bool,
    /// Stop after so many changes of the active set. None: no limit.
    pub max_changes: Option<usize>,
}

/// Input that is refused, and calls that end without an answer.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// Lengths that don't fit together (the name of the block).
    Shape(&'static str),
    /// Arrays of p x p numbers wouldn't fit the address space.
    TooLarge(&'static str),
    /// A NaN, or an infinity where none is allowed (the block, the position in it).
    NotFinite(&'static str, usize),
    /// A weight that isn't positive.
    Weight(usize),
    /// The numbers leave the range of a double although the data don't, or lose digits that matter by underflow.
    Range,
    Cancelled,
    /// A broken internal invariant.
    Internal,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape(s) => write!(f, "the size of {s} doesn't fit"),
            Error::TooLarge(s) => write!(f, "too large: {s}"),
            Error::NotFinite(s, i) => write!(f, "{s}: entry {i} is NaN or a forbidden infinity"),
            Error::Weight(i) => write!(f, "weight {i} is not positive"),
            Error::Range => write!(f, "the computation leaves the range of double precision"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Internal => write!(f, "internal error"),
        }
    }
}
impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    /// [`Options::max_changes`] was reached.
    Cap,
    /// The best point found misses the tolerances of an optimal answer (a ratio, or the excess over the minimum, which
    /// can be too large with all four ratios small), and no certificate of infeasibility passes its test either.
    Tolerance,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The four ratios are at most 1e-10, and the estimated excess of the objective over the minimum is small (SPEC.md).
    Optimal,
    /// [`Solution::certificate`] is present; `x` is empty.
    Infeasible,
    /// `x` is the best point found; the ratios say how good it is (empty and infinite if there is none).
    NotConverged(Reason),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Unique {
    Unique,
    PossiblyNotUnique,
}

/// An active inequality or bound.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Active {
    Row(usize),
    Lower(usize),
    Upper(usize),
}

/// Multipliers: of E (free sign), of G, and of the lower and upper bounds (all >= 0).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Multipliers {
    pub m: Vec<f64>,
    pub v: Vec<f64>,
    pub lower: Vec<f64>,
    pub upper: Vec<f64>,
}

/// The four largest ratios, each to be compared with 1e-10 (definitions in SPEC.md).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ratios {
    pub stationarity: f64,
    pub violation: f64,
    pub negativity: f64,
    pub complementarity: f64,
}

impl Ratios {
    pub(crate) const NONE: Ratios = Ratios { stationarity: f64::INFINITY, violation: f64::INFINITY, negativity: f64::INFINITY, complementarity: f64::INFINITY };
    pub fn max(&self) -> f64 {
        [self.stationarity, self.violation, self.negativity, self.complementarity].iter().fold(0.0, |m: f64, &x| if x.is_nan() { f64::INFINITY } else { m.max(x) })
    }
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<f64>,
    /// A'W(Ax - b) = E'm + G'v + lower - upper
    pub multipliers: Multipliers,
    pub active: Vec<Active>,
    /// (1/2) sum w_i (Ax - b)_i^2
    pub objective: f64,
    /// b - A x
    pub residuals: Vec<f64>,
    /// Changes of the active set.
    pub iterations: usize,
    pub ratios: Ratios,
    pub unique: Unique,
    /// Rows of E that follow from the other rows of E and the variables fixed by l = u.
    pub dependent_equalities: Vec<usize>,
    pub certificate: Option<Certificate>,
    /// When asked for.
    pub stats: Option<Result<Stats, NoStats>>,
}

/// Tolerance of the four conditions.
pub(crate) const TOL: f64 = 1e-10;

/// Solve the problem. `cancel` is asked between blocks of work.
pub fn solve(prob: &Problem, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    let s = prep::prepare(prob, cancel)?;
    let out = primal::run(&s, opt.max_changes.unwrap_or(usize::MAX), cancel)?;
    let mut sol = certify::finish(prob, &s, out, cancel)?;
    if opt.stats {
        sol.stats = Some(stats::compute(prob, &s, &sol, cancel)?);
    }
    Ok(sol)
}
