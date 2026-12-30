use std::fmt;

/// Why a call has no answer.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// The degree is larger than the limit of this function.
    Degree { max: usize, got: usize },
    /// An order m with |m| > l, or a degree outside the expansion.
    Order,
    /// A slice has the wrong length.
    Length { expected: usize, got: usize },
    /// A NaN or an infinity in the input (for a grid: a missing value; use `fit` for the values that exist).
    NonFinite { index: usize },
    /// A colatitude outside [0, pi] (or 180 degrees), or a latitude outside [-90, 90] degrees.
    Colatitude { index: usize },
    /// The grid can't resolve this degree: its largest degree is `max`.
    GridTooSmall { max: usize, got: usize },
    /// A grid with fewer latitudes or longitudes than its kind needs, or with more than the limit.
    GridShape,
    /// Two expansions in different normalisations or phase conventions.
    ConventionMismatch,
    /// Two expansions of different degree.
    DegreeMismatch,
    /// A parameter out of its range; the text says which.
    Parameter(&'static str),
    /// A result is too large for f64, or a coefficient in the unnormalised convention is too small for a normal f64 (SPEC.md,
    /// section 1: conversions, analysis, rotation, `fit` and the operators on expansions).
    Range,
    /// The points don't determine the coefficients; the condition number (infinity: fewer points than coefficients, or, for
    /// cross-validation, all points at one place).
    Undetermined { condition: f64 },
    /// More work or memory than the limit of this function.
    TooLarge,
    /// The allocation failed.
    Memory,
    /// An iteration did not converge.
    Convergence,
    /// The caller's cancel check asked to stop.
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Degree { max, got } => write!(f, "degree {got} is above the limit {max}"),
            Error::Order => f.write_str("degree or order outside the expansion"),
            Error::Length { expected, got } => write!(f, "expected {expected} values, got {got}"),
            Error::NonFinite { index } => write!(f, "value {index} is not finite (missing grid values: fit the scattered points instead)"),
            Error::Colatitude { index } => write!(f, "point {index}: colatitude or latitude out of range"),
            Error::GridTooSmall { max, got } => write!(f, "this grid determines degrees up to {max}, not {got}"),
            Error::GridShape => f.write_str("unusable number of latitudes or longitudes"),
            Error::ConventionMismatch => f.write_str("the expansions use different normalisations or phase conventions"),
            Error::DegreeMismatch => f.write_str("the expansions have different degrees"),
            Error::Parameter(s) => write!(f, "invalid parameter: {s}"),
            Error::Range => f.write_str("a result is outside the range of f64"),
            Error::Undetermined { condition } => write!(f, "the points do not determine the coefficients (condition number {condition:e})"),
            Error::TooLarge => f.write_str("the problem is above the size limit"),
            Error::Memory => f.write_str("out of memory"),
            Error::Convergence => f.write_str("an iteration did not converge"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}
