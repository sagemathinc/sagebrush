//! Numerical differentiation with error estimates, and finite-difference weights with error bounds.
//! SPEC.md says what each function computes and which error figures are proved.

mod bounded;
mod complex;
mod float;
mod line;
mod multi;
mod scipy;
mod shared {
    /// the sprint's reviewed module, unchanged (PROVENANCE.md); not all of it is used here
    #[allow(dead_code)]
    pub mod dd;
}
mod weights;

pub use complex::{complex_step, Complex, ComplexStep};
pub use line::{derivative, Direction, Estimate, Options, Scheme, Status};
pub use multi::{hessian, jacobian, Matrix};
pub use scipy::{scipy_derivative, ScipyEstimate, ScipyOptions, ScipyStatus};
pub use weights::{fd_weights, hermite_weights, Weights};

/// What went wrong; `E` is the callback's own error.
#[derive(Clone, Debug, PartialEq)]
pub enum Error<E> {
    /// no nodes
    Empty,
    /// an argument is NaN or infinite
    NotFinite,
    /// these two nodes are equal
    Duplicate(usize, usize),
    /// a derivative of order k needs more than k data
    TooFewPoints,
    /// the order of the derivative (or of the formula) is outside the limits
    Order,
    /// larger than an address space
    Size,
    /// a result is outside the range of doubles
    Range,
    /// repeated nodes: the weights can't be computed with any digit in double-double numbers
    Precision,
    /// lower >= upper, a NaN bound, or x outside them
    Bounds,
    /// this option has no meaning (negative tolerance, a step that isn't positive, ...)
    Option(&'static str),
    /// the function returned an error
    Callback(E),
    /// the cancel check said stop
    Cancelled,
}
impl<E: std::fmt::Display> std::fmt::Display for Error<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "no points"),
            Error::NotFinite => write!(f, "an argument is NaN or infinite"),
            Error::Duplicate(i, j) => write!(f, "points {i} and {j} are equal"),
            Error::TooFewPoints => write!(f, "too few points for this derivative"),
            Error::Order => write!(f, "order outside the limits"),
            Error::Size => write!(f, "too large"),
            Error::Range => write!(f, "a result is outside the range of floating point"),
            Error::Precision => write!(f, "too many repeated nodes for the precision used"),
            Error::Bounds => write!(f, "x must lie within lower < upper"),
            Error::Option(n) => write!(f, "bad option: {n}"),
            Error::Callback(e) => write!(f, "{e}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl<E: std::fmt::Debug + std::fmt::Display> std::error::Error for Error<E> {}

/// Whether rows * cols numbers of this many bytes can be one array at all.
pub(crate) fn fits(rows: usize, cols: usize, bytes: usize) -> bool {
    rows as u128 * cols as u128 * bytes as u128 <= isize::MAX as u128
}

pub(crate) fn widen<E>(e: Error<std::convert::Infallible>) -> Error<E> {
    match e {
        Error::Empty => Error::Empty,
        Error::NotFinite => Error::NotFinite,
        Error::Duplicate(i, j) => Error::Duplicate(i, j),
        Error::TooFewPoints => Error::TooFewPoints,
        Error::Order => Error::Order,
        Error::Size => Error::Size,
        Error::Range => Error::Range,
        Error::Precision => Error::Precision,
        Error::Bounds => Error::Bounds,
        Error::Option(n) => Error::Option(n),
        Error::Callback(e) => match e {},
        Error::Cancelled => Error::Cancelled,
    }
}
