//! The Wright omega function on the complex plane, the Wright Bessel function Phi(a, b; x) for a, b, x >= 0 and its
//! logarithm: in doubles, and as balls that are proved to contain the value. SPEC.md has the definitions and proofs.
//!
//! ```
//! use wright::{log_wright_bessel, wright_bessel, wright_omega};
//! let never = &mut || false;
//! assert_eq!(wright_omega(0.0, 0.0), Ok((0.5671432904097838, 0.0)));
//! // Phi(1, 1; 1) = I_0(2)
//! assert!((wright_bessel(1.0, 1.0, 1.0, never).unwrap() - 2.2795853023360673).abs() < 1e-15);
//! assert!((log_wright_bessel(0.0, 1.0, 5.0, never).unwrap() - 5.0).abs() < 1e-15);
//! ```

mod ball;
mod dd;
#[cfg(test)]
mod dd_tests;
mod omega;
mod phi;
mod quad;
mod series;

pub use ball::{keep_constants, log_wright_bessel_ball, wright_bessel_ball, wright_omega_ball, MAX_PREC, MAX_PREC_OMEGA, MIN_PREC};
pub use omega::wright_omega;
pub use phi::{log_wright_bessel, wright_bessel};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// NaN or an infinity.
    NotFinite,
    /// a, b or x is negative.
    Negative,
    /// The precision asked for is outside MIN_PREC ..= MAX_PREC (MAX_PREC_OMEGA).
    Precision,
    /// The argument is outside the range of the ball functions (SPEC.md, section 5).
    Range,
    /// No method reaches the accuracy promised within the range of the arithmetic (SPEC.md, sections 5 and 6).
    Limit,
    /// `cancel` returned true.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::NotFinite => "the argument is not finite",
            Error::Negative => "a, b and x must not be negative",
            Error::Precision => "the precision is outside the range allowed",
            Error::Range => "the argument is out of the range of the ball functions",
            Error::Limit => "the accuracy promised can't be reached",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}

/// a, b, x finite and >= 0; -0.0 becomes 0.0.
pub(crate) fn arguments(a: f64, b: f64, x: f64) -> Result<(f64, f64, f64), Error> {
    if !(a.is_finite() && b.is_finite() && x.is_finite()) {
        return Err(Error::NotFinite);
    }
    if a < 0.0 || b < 0.0 || x < 0.0 {
        return Err(Error::Negative);
    }
    Ok((a.abs(), b.abs(), x.abs()))
}
