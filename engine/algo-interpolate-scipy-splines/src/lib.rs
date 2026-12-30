//! Splines in one and two variables: evaluation and calculus, interpolation, least squares, smoothing with automatic knots,
//! roots. Definitions, error cases and what is proved: SPEC.md. Sources: PROVENANCE.md.

mod bivariate;
mod curve;
mod dd;
mod fixed;
mod interp;
mod ppoly;
mod qr;
mod smooth;
mod spline;

pub use bivariate::{bisplrep, rect_bivariate, Bivariate, GridFit, GridOptions, Surface, SurfaceOptions};
pub use curve::{interpolated_univariate, lsq_univariate, splprep, splrep, univariate, Fit, FitOptions};
pub use interp::{make_interp_spline, make_lsq_spline, periodic_knots, Boundary};
pub use ppoly::PPoly;
pub use smooth::{gcv_score, make_smoothing_spline, Lambda, Smoothed};
pub use spline::{BSpline, Beyond, Extent};

use std::fmt;

/// Called now and then; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;
/// Largest number of doubles in one array: an array's bytes are counted by an isize.
pub const MAX_CELLS: usize = isize::MAX as usize / 8;
const POLL: usize = 1 << 16;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// From the basis kernel: knots, points, singular band matrices.
    Basis(bspline::Error),
    /// The degree is not in the range of this function.
    Degree,
    /// Arrays whose lengths do not fit together.
    Length,
    /// Fewer data than the function needs.
    TooFew,
    /// A number that is NaN or infinite, at this index of its array.
    NotFinite(usize),
    /// Sites that do not increase (strictly, where that is needed), at this index.
    NotIncreasing(usize),
    /// A weight that is not allowed.
    Weight(usize),
    /// A smoothing factor or parameter that is negative or not finite.
    Smoothing,
    /// The interval given does not contain the data, or is empty.
    Bounds,
    /// Interior knots that do not increase strictly inside the interval.
    InteriorKnots,
    /// No data for this basis function: the least-squares problem has no unique solution.
    SchoenbergWhitney(usize),
    /// A zero pivot in this place; or rounding errors decide the solution, and this is the smallest pivot, for interpolation the
    /// equation that is furthest off, or a datum where large coefficients cancel (`rect_bivariate`: its row of the grid; `bisplrep`:
    /// or the point that is furthest off, if a simpler surface is better), or the site that makes a cross-validation score unknown.
    Singular(usize),
    /// The bound on the number of knots is too small, or contradicts s = 0.
    KnotLimit,
    /// The first and the last ordinate of a periodic spline differ.
    NotPeriodic,
    /// All points of a parametric curve coincide.
    NoLength,
    /// A knot of multiplicity above the degree: no derivative.
    NotDifferentiable,
    /// A point outside the interval, with the policy that forbids it.
    Outside(usize),
    /// eps or the number of iterations is out of range.
    Option,
    /// A result, or a number on the way to it, is not a finite double (in `PPoly::solve` also: all are too close to 0).
    Overflow,
    /// Large coefficients of a polynomial cancel, also in numbers of 2048 bits: rounding errors would decide which zeros it has.
    Cancellation,
    TooLarge,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

impl std::error::Error for Error {}

impl From<bspline::Error> for Error {
    fn from(e: bspline::Error) -> Error {
        match e {
            bspline::Error::Cancelled => Error::Cancelled,
            bspline::Error::TooLarge => Error::TooLarge,
            bspline::Error::Overflow(_) => Error::Overflow,
            bspline::Error::Degree => Error::Degree,
            e => Error::Basis(e),
        }
    }
}

/// How a fit with a smoothing factor ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// |fp - s| <= 0.001 s, or the least-squares spline on given knots.
    Fitted,
    /// An interpolating spline.
    Interpolating,
    /// The least-squares polynomial (periodic: constant) already has fp <= s.
    Polynomial,
    /// The bound on the number of knots was reached with fp > s.
    KnotLimit,
    /// f(p) was not between its bracketing values, because of rounding errors: a very small s, or very uneven sites.
    Impossible,
    /// 20 steps (or `maxit`) did not reach s.
    Iterations,
    /// Surface: more coefficients than data points would be needed.
    TooManyCoefficients,
    /// No interval can take another knot.
    NoKnot,
}

impl Status {
    /// FITPACK's number `ier` for this outcome. `NoKnot` has no number for curves and grids; 5 is what it is for surfaces.
    pub fn code(self) -> i32 {
        match self {
            Status::Fitted => 0,
            Status::Interpolating => -1,
            Status::Polynomial => -2,
            Status::KnotLimit => 1,
            Status::Impossible => 2,
            Status::Iterations => 3,
            Status::TooManyCoefficients => 4,
            Status::NoKnot => 5,
        }
    }
}

pub(crate) struct Meter<'a> {
    cancel: Cancel<'a>,
    spent: usize,
}

impl<'a> Meter<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Result<Self, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        Ok(Meter { cancel, spent: 0 })
    }

    pub(crate) fn tick(&mut self, units: usize) -> Result<(), Error> {
        self.spent = self.spent.saturating_add(units);
        if self.spent >= POLL {
            self.spent = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }

    /// The callback itself, for a routine of the basis kernel.
    pub(crate) fn raw(&mut self) -> bspline::Cancel<'_> {
        &mut *self.cancel
    }
}

/// a*b, if there can be an array of that many doubles.
pub(crate) fn cells(a: usize, b: usize) -> Result<usize, Error> {
    match a.checked_mul(b) {
        Some(c) if c <= MAX_CELLS => Ok(c),
        _ => Err(Error::TooLarge),
    }
}

pub(crate) fn zeros(len: usize) -> Result<Vec<f64>, Error> {
    cells(len, 1)?;
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::TooLarge)?;
    v.resize(len, 0.0);
    Ok(v)
}

pub(crate) fn finite_input(v: &[f64]) -> Result<(), Error> {
    match v.iter().position(|v| !v.is_finite()) {
        Some(i) => Err(Error::NotFinite(i)),
        None => Ok(()),
    }
}

pub(crate) fn finite_result(v: &[f64]) -> Result<(), Error> {
    if v.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(Error::Overflow)
    }
}

/// Values that are too large for a double become NaN, as points do where the basis functions themselves are too large.
pub(crate) fn no_infinities(v: &mut [f64]) {
    for v in v {
        if v.is_infinite() {
            *v = f64::NAN;
        }
    }
}

/// Finite and increasing (strictly, if asked).
pub(crate) fn increasing(x: &[f64], strictly: bool) -> Result<(), Error> {
    finite_input(x)?;
    match x.windows(2).position(|p| p[1] < p[0] || (strictly && p[1] == p[0])) {
        Some(i) => Err(Error::NotIncreasing(i + 1)),
        None => Ok(()),
    }
}
