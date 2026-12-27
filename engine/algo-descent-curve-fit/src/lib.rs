//! Curve fitting with full inference.
//!
//! * [`Problem::fit`]: weighted nonlinear least squares and robust fits in a box, with linear parameters
//!   eliminated on request (variable projection), a certificate, and the covariance with a rank decision;
//! * on the result: t limits, profile limits, bands, errors of functions of the parameters, sandwich
//!   covariances, lack of fit, information criteria, runs test;
//! * [`fit_odr`]: errors in both variables, explicit and implicit models;
//! * [`multi_start`] and [`GlobalModel`]: many starts, and parameters shared between data sets.
//!
//! SPEC.md has the definitions. Errors are values; a panic of a callback passes through.


pub mod dist;
mod fit;
mod infer;
mod linalg;
mod lm;
mod model;
mod multi;
mod odr;

pub use fit::{Data, Errors, Fit, FitOptions, Nan, Problem, Scale, Separable, Status};
pub use infer::{Band, BandKind, Criteria, LackOfFit, Limit, LimitKind, Profile, ProfilePoint, Runs, Sandwich, R2_WARNING};
pub use linalg::Matrix;
pub use lm::{Certificate, Loss};
pub use model::{Model, PointModel, Rows};
pub use multi::{halton, multi_start, DataSet, GlobalModel, Minimum, MultiStart};
pub use odr::{fit_odr, OdrData, OdrFit, OdrOptions};

/// The entries of a matrix of doubles, if the address space can hold it.
pub(crate) fn entries(rows: usize, cols: usize) -> Result<usize, Error> {
    rows.checked_mul(cols).filter(|&l| l <= isize::MAX as usize / size_of::<f64>()).ok_or(Error::TooLarge)
}

/// Why there is no result.
#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// The lengths of the arguments do not fit together, or a fit does not belong to the problem; the text says which.
    Shape(&'static str),
    /// No data, no parameters, or a parameter number out of range.
    Empty(&'static str),
    /// NaN (or, also with `Nan::Omit`, an infinity) in the data, in this row.
    BadData { row: usize },
    /// An error (standard deviation) that is not positive and finite, or a negative one in x, in this row.
    BadSigma { row: usize },
    /// An option outside its range; the text says which.
    Option(&'static str),
    /// Absolute errors were asked for, but no errors were given.
    MissingErrors,
    /// A start value outside its bounds, or bounds with lower > upper.
    OutsideBounds { parameter: usize },
    /// The model, its derivative or the sum of squares is not finite at the start.
    NonFiniteStart,
    /// No derivative by differences: the bounds of this parameter are only a few rounding errors apart.
    NarrowBounds { parameter: usize },
    /// The values of the function or model have too few digits: a standard error from its derivative by differences could be
    /// wrong by more than 1 %. For a band, the row (else 0).
    RoughDerivative { row: usize },
    /// The model is not linear in the parameters that were marked as linear.
    NotLinear { parameter: usize },
    /// The caller's derivative with respect to this parameter disagrees with differences.
    WrongDerivative { parameter: usize },
    /// The scale of the residuals is zero, so that a robust loss has no unit.
    ZeroScale,
    /// This question has no answer for this fit (no degrees of freedom left, a fixed parameter, ...).
    NotAvailable(&'static str),
    /// An array would be larger than the address space.
    TooLarge,
    /// The caller's stop function returned true.
    Cancelled,
    /// The model callback reported an error.
    Model(String),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape(s) | Error::Empty(s) | Error::Option(s) | Error::NotAvailable(s) => f.write_str(s),
            Error::BadData { row } => write!(f, "the data are not finite in row {row}"),
            Error::BadSigma { row } => write!(f, "the standard deviation in row {row} is not a positive number"),
            Error::MissingErrors => f.write_str("absolute errors were asked for, but no standard deviations were given"),
            Error::OutsideBounds { parameter } => write!(f, "parameter {parameter} does not start inside its bounds"),
            Error::NonFiniteStart => f.write_str("the model, its derivative or the sum of squares is not finite at the start"),
            Error::NarrowBounds { parameter } => write!(f, "the bounds of parameter {parameter} are too close together for a difference derivative"),
            Error::RoughDerivative { row } => write!(f, "the values have too few digits for a derivative by differences (row {row})"),
            Error::NotLinear { parameter } => write!(f, "the model is not linear in parameter {parameter}"),
            Error::WrongDerivative { parameter } => write!(f, "the derivative given for parameter {parameter} disagrees with differences"),
            Error::ZeroScale => f.write_str("the scale of the residuals is zero"),
            Error::TooLarge => f.write_str("the problem is too large"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Model(s) => write!(f, "the model failed: {s}"),
        }
    }
}

impl std::error::Error for Error {}

/// A stop function that never stops.
pub fn never() -> bool {
    false
}
