use std::fmt;

/// Why a computation gave no result.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// NaN or infinity in the input, or returned by the callback, or an overflow of the result.
    NonFinite,
    /// A parameter is outside its range; the text names it.
    Domain(&'static str),
    /// Two lengths do not match, or an array is too short.
    Length,
    /// Beyond the range of an index or of the arithmetic; nothing was allocated.
    TooLarge,
    /// The grid is not a geometric progression.
    NotLogarithmic,
    /// A pole of the gamma function, a zero multiplier or a matrix that cannot be factored.
    Singular,
    /// The cancel check asked to stop.
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::NonFinite => f.write_str("NaN or infinity in the data, the callback's values or the result"),
            Error::Domain(what) => write!(f, "out of range: {what}"),
            Error::Length => f.write_str("array lengths do not fit"),
            Error::TooLarge => f.write_str("beyond the range of an index or of the arithmetic"),
            Error::NotLogarithmic => f.write_str("the grid is not logarithmic (constant ratio)"),
            Error::Singular => f.write_str("singular operator for these parameters"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Polled in long loops; `true` means stop.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A `Cancel` that never stops.
pub fn never() -> bool {
    false
}

pub(crate) fn poll(c: Cancel<'_>) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

pub(crate) fn finite(x: f64) -> Result<f64, Error> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err(Error::NonFinite)
    }
}

pub(crate) fn all_finite(v: &[f64]) -> Result<(), Error> {
    if v.iter().all(|x| x.is_finite()) {
        Ok(())
    } else {
        Err(Error::NonFinite)
    }
}
