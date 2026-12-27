//! Sample quantiles of the nine Hyndman-Fan types, weighted quantiles, the
//! five-number summary, and binning into classes.  Definitions, error cases
//! and proofs are in SPEC.md.

mod big;
mod classes;
mod exact;
mod quantile;
mod select;
mod weighted;

pub use classes::{
    classify, equal_count_edges, equal_width_edges, equal_width_edges_of, given_edges, labels, Classes, Closed, Duplicates, Edges,
    Labels, MAX_CLASSES,
};
pub use quantile::{five_number, position, quantiles, FiveNumber, Options, Position, QuantileType, Quantiles};
pub use weighted::{weighted_interpolated, weighted_inverse_cdf, WeightedQuantiles};

/// The most values any function takes: 2^47.
pub const MAX_LEN: u64 = 1 << 47;

/// Returns `true` to stop the computation.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A probability.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Prob {
    /// The exact value of the `f64`.
    Float(f64),
    /// The exact fraction numerator / denominator.
    Ratio(u64, u64),
}

/// What to do with NaN in the data.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum NanPolicy {
    #[default]
    Error,
    Drop,
}

/// Whether there was anything to compute from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Ok,
    /// No data were left: the values are NaN.
    Empty,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// The probability with this index is NaN, outside [0, 1], or has denominator 0.
    BadProbability(usize),
    /// The interpolation constant `a` is not in [0, 1].
    BadConstant,
    /// The type is not 1..=9.
    BadType,
    /// x at this index is NaN.
    NanInData(usize),
    /// The value with this index lies strictly between -inf and +inf.
    OppositeInfinities(usize),
    LengthMismatch,
    /// The weight at this index is negative, NaN or infinite.
    BadWeight(usize),
    /// No data where some are needed.
    Empty,
    TooLarge,
    /// The number of classes is 0 or above `MAX_CLASSES`.
    BadClassCount,
    /// The range is not finite or has no width.
    BadRange,
    /// The edge at this index is NaN.
    NanEdge(usize),
    /// The edge at this index is below the one before.
    EdgesNotIncreasing(usize),
    /// The edge at this index equals the one before.
    DuplicateEdges(usize),
    TooFewEdges,
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::BadProbability(i) => write!(f, "probability {i} is not in [0, 1]"),
            Error::BadConstant => write!(f, "the interpolation constant is not in [0, 1]"),
            Error::BadType => write!(f, "the quantile type must be 1 to 9"),
            Error::NanInData(i) => write!(f, "value {i} is NaN"),
            Error::OppositeInfinities(i) => write!(f, "result {i} lies between -inf and inf"),
            Error::LengthMismatch => write!(f, "values and weights differ in length"),
            Error::BadWeight(i) => write!(f, "weight {i} is negative or not finite"),
            Error::Empty => write!(f, "no data"),
            Error::TooLarge => write!(f, "too many values"),
            Error::BadClassCount => write!(f, "the number of classes is out of range"),
            Error::BadRange => write!(f, "the range is not finite or has no width"),
            Error::NanEdge(i) => write!(f, "edge {i} is NaN"),
            Error::EdgesNotIncreasing(i) => write!(f, "edge {i} is below the one before"),
            Error::DuplicateEdges(i) => write!(f, "edge {i} equals the one before"),
            Error::TooFewEdges => write!(f, "fewer than two different edges"),
            Error::OutOfMemory => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// How many elements a loop handles between two questions to `cancel`.
pub(crate) const BLOCK: usize = 1 << 16;

pub(crate) fn ask(cancel: Cancel) -> Result<(), Error> {
    if cancel() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// An empty vector with room for `n` elements.
pub(crate) fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

/// n copies of v.
pub(crate) fn filled<T: Clone>(n: usize, v: T, cancel: Cancel) -> Result<Vec<T>, Error> {
    let mut out = room(n)?;
    while out.len() < n {
        ask(cancel)?;
        out.resize(n.min(out.len() + BLOCK), v.clone());
    }
    Ok(out)
}

pub(crate) fn check_len(n: usize) -> Result<(), Error> {
    if n as u64 > MAX_LEN {
        Err(Error::TooLarge)
    } else {
        Ok(())
    }
}
