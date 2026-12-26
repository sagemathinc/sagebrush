//! Adaptive quadrature as MATLAB documents it for quadgk, integral, integral2, integral3 and quad2d. SPEC.md has the definitions,
//! PROVENANCE.md the sources (two papers of L. F. Shampine, 2008).

mod adapt;
mod multi;
mod path;
mod rule;
mod tiled;
mod value;

pub use multi::{integral2, integral3, Limit, Method, Nested, Nodes};
pub use rule::{G3, G7, K15, K7, X15, X7};
pub use tiled::{quad2d, Options2};
pub use value::{Point, Value, C64};

// The bounds are those of the address space and of an index: a list has at most isize::MAX bytes, a value at most 16.
/// Largest number of components of an integrand: the 15 points of a subinterval have that many values each
pub const DIM_MAX: usize = isize::MAX as usize / (15 * 16);
/// A segment between waypoints has four legs, which are numbered in 32 bits; there may be one waypoint more, 0
pub const WAYPOINTS_MAX: usize = (1 << 30) - 3;
/// Largest number of subintervals times components: a subinterval is 24 bytes in a list that doubles as it grows
pub const VALUES_MAX: usize = isize::MAX as usize / 48;

/// What an integrand returns to end the computation; the caller keeps the reason
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Stop;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Error {
    /// limits, waypoints or tolerances that make no sense, 0 components or 0 calls
    Domain,
    /// a size beyond the address space
    TooLarge,
    /// the integrand was infinite or NaN in the first step, at this point: real and imaginary part, or the last two
    /// coordinates of a double or triple integral ([x, 0] or a point nearby if a sum is what is too large)
    NonFinite { at: [f64; 2] },
    /// double and triple integrals: no inner integral of the outermost first step has a digit (each failed, with an error
    /// of more than half of its value), so that the rest, which would take very long, can't have one
    Hopeless,
    /// the integrand, or a limit that is a function, returned `Stop`
    Stopped,
    /// the closure asked to stop
    Cancelled,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}
impl From<Stop> for Error {
    fn from(_: Stop) -> Error {
        Error::Stopped
    }
}

/// How a computation ended
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    Converged,
    /// the next step needs more subintervals than allowed: this many
    IntervalLimit { needed: usize },
    /// tiled method: `max_evals` reached; whether the error estimate is within the tolerance all the same
    EvalLimit { passes: bool },
    /// what is left are pieces too short for the arithmetic
    Short,
    /// an infinite or NaN value after the first step; the result is that of the step before
    NonFinite,
    /// the errors of the inner integrals are too large
    Inner,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Options<P> {
    pub abs_tol: f64,
    pub rel_tol: f64,
    pub waypoints: Vec<P>,
    /// most subintervals in one step, after the first
    pub max_intervals: usize,
    /// number of components of the integrand
    pub dim: usize,
    /// the caller's class is single: a relative tolerance is at least 100 * 2^-23 instead of 100 * 2^-52
    pub single: bool,
}
impl<P> Options<P> {
    /// The documented defaults of MATLAB's quadgk
    pub fn quadgk() -> Self {
        Options { abs_tol: 1e-10, rel_tol: 1e-6, waypoints: Vec::new(), max_intervals: 650, dim: 1, single: false }
    }
    /// .. for class single
    pub fn quadgk_single() -> Self {
        Options { abs_tol: 1e-5, rel_tol: 1e-4, single: true, ..Self::quadgk() }
    }
    /// The documented defaults of MATLAB's integral (which has no option for the 650)
    pub fn integral() -> Self {
        Self::quadgk()
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Integral<V> {
    pub q: Vec<V>,
    /// the largest of `errs`
    pub err: f64,
    /// estimated bound of the error of each component
    pub errs: Vec<f64>,
    pub status: Status,
    /// subintervals used in all steps together
    pub intervals: u64,
    /// calls of the integrand
    pub calls: u64,
    /// points at which the integrand was evaluated
    pub evals: u64,
}

pub(crate) fn tolerance_ok(t: f64) -> bool {
    t >= 0.0
}
/// 100 eps, below which no relative tolerance is taken
pub(crate) fn raise(rel_tol: f64, single: bool) -> f64 {
    let floor = 100.0 * if single { f32::EPSILON as f64 } else { f64::EPSILON };
    if rel_tol > 0.0 {
        rel_tol.max(floor)
    } else {
        0.0
    }
}

/// The integral of `f` from `a` to `b`: MATLAB's quadgk and integral. `f(x, y)` fills y[i * dim + c] with component c of
/// the integrand at x[i].
pub fn integral<P: Point, V: Value<P>>(
    f: &mut dyn FnMut(&[P], &mut [V]) -> Result<(), Stop>,
    a: P,
    b: P,
    opts: &Options<P>,
    cancel: &dyn Fn() -> bool,
) -> Result<Integral<V>, Error> {
    if !tolerance_ok(opts.abs_tol) || !tolerance_ok(opts.rel_tol) || opts.dim == 0 {
        return Err(Error::Domain);
    }
    if opts.dim > DIM_MAX || opts.waypoints.len() > WAYPOINTS_MAX {
        return Err(Error::TooLarge);
    }
    let path = P::path(a, b, &opts.waypoints, cancel)?;
    let set = adapt::Settings {
        abs_tol: opts.abs_tol,
        rel_tol: raise(opts.rel_tol, opts.single),
        max_intervals: opts.max_intervals,
        dim: opts.dim,
        tested: opts.dim,
    };
    adapt::run(&mut |x: &[P], _: &[f64], y: &mut [V]| f(x, y).map_err(Error::from), &path, &set, cancel)
}

#[cfg(test)]
mod tests {
    use super::raise;
    #[test]
    fn floors() {
        // 100 * 2^-52 and 100 * 2^-23, exactly; 0 stays 0; larger ones are left alone
        assert_eq!((raise(1e-20, false), raise(1e-20, true)), (2.220446049250313e-14, 1.1920928955078125e-5));
        assert_eq!((raise(0.0, true), raise(1e-3, true), raise(1e-3, false)), (0.0, 1e-3, 1e-3));
    }
}
