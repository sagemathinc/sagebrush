//! Global minimization around a local minimizer that the caller has: dual annealing in a box, and basin hopping.
//!
//! The rules, and the order in which random numbers are drawn, are those of scipy.optimize.dual_annealing and
//! scipy.optimize.basinhopping. See SPEC.md.

mod anneal;
mod hop;
mod visit;

pub use anneal::{dual_annealing, Annealing, Found, Landscape};
pub use hop::{basin_hopping, Hopping, Surface, Test};
pub use visit::{acceptance, temperature, visiting_step};

/// The random numbers of a run.
pub trait Source {
    /// Uniform in [0, 1).
    fn uniform(&mut self) -> f64;
    /// Standard normal.
    fn normal(&mut self) -> f64;
}

/// What a local minimizer found; it writes the point itself where it is told.
#[derive(Clone, Copy, Debug)]
pub struct Local {
    pub fun: f64,
    /// How often it evaluated the function.
    pub evaluations: u64,
    /// Whether it says that it converged. Basin hopping asks for it, dual annealing doesn't.
    pub success: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The number of iterations asked for is done.
    Completed,
    /// `maxfun` is reached.
    MaxEvaluations,
    /// Basin hopping: no new best minimum for `niter_success` iterations.
    NoProgress,
    /// The caller's callback asked to stop.
    Stopped,
}

#[derive(Clone, Debug)]
pub struct Minimum {
    pub x: Vec<f64>,
    pub fun: f64,
    /// Iterations completed; for basin hopping, begun.
    pub nit: u64,
    /// Evaluations, those of the local minimizer included.
    pub nfev: u64,
    pub status: Status,
    /// Basin hopping: whether the local minimizer succeeded at x. Dual annealing: whether all iterations were done.
    pub success: bool,
    /// Basin hopping: how often the local minimizer didn't succeed.
    pub failures: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// No variables, or `hi` or `x0` has the wrong length.
    Shape,
    /// A bound isn't finite, lo >= hi, or 2 (hi - lo) is too large for an f64.
    Bounds,
    /// A parameter is out of its range; see `Annealing` and `Hopping`.
    Option,
    /// x0 isn't finite, or not within the bounds.
    Start,
    /// f isn't finite at the start, and wasn't at 1000 random points.
    NotFinite,
    /// The source gave a number out of its range.
    Source,
    Memory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Error::Shape => "the bounds and the start must have the same number of variables, at least one",
            Error::Bounds => "the bounds must be finite, with lower < upper",
            Error::Option => "a parameter is out of its range",
            Error::Start => "the start must be finite and within the bounds",
            Error::NotFinite => "the function has no finite value at the start",
            Error::Source => "a random number is out of range",
            Error::Memory => "out of memory",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}

pub(crate) fn copied(x: &[f64]) -> Result<Vec<f64>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(x.len()).map_err(|_| Error::Memory)?;
    v.extend_from_slice(x);
    Ok(v)
}

/// The caller's source with its range checked.
pub(crate) struct Draw<'a>(pub(crate) &'a mut dyn Source);

impl Draw<'_> {
    pub(crate) fn uniform(&mut self) -> Result<f64, Error> {
        Some(self.0.uniform()).filter(|u| (0.0..1.0).contains(u)).ok_or(Error::Source)
    }

    pub(crate) fn normal(&mut self) -> Result<f64, Error> {
        Some(self.0.normal()).filter(|g| g.is_finite()).ok_or(Error::Source)
    }
}
