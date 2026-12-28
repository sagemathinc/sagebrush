//! Calibration of classifier scores: Platt's sigmoid, isotonic regression, temperature scaling, one-vs-rest, and calibration curves. SPEC.md has the definitions.

mod curve;
mod isotonic;
mod multi;
#[cfg(test)]
mod refusals;
mod sigmoid;
mod temperature;
mod util;

pub use curve::{calibration_curve, Bin, Bins, Convention, Curve};
pub use isotonic::{increases, isotonic_regression, Direction, Isotonic, IsotonicParams, Outside};
pub use multi::{Method, OneVsRest};
pub use sigmoid::Sigmoid;
pub use temperature::{default_range, Kind, Minimum, Temperature};

/// Returns true to stop the computation.
pub type Cancel<'c> = &'c mut dyn FnMut() -> bool;

/// Weights are 0 or in this range.
pub const WEIGHTS: (f64, f64) = (1e-100, 1e100);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// Lengths that do not fit, or no data.
    BadShape,
    /// NaN or an infinity in the data.
    NotFinite,
    /// A weight that is neither 0 nor in [`WEIGHTS`], or no positive weight.
    BadWeight,
    /// A label that is no class.
    BadLabel { row: usize },
    /// Scores that a function does not accept: probabilities outside [0, 1], logits beyond its range.
    OutOfRange,
    BadParameter(&'static str),
    /// With [`Outside::Refuse`]: a point outside the fitted range.
    Outside { row: usize },
    TooLarge,
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}
