//! Lambert W on every branch: W_k(z) as a ball that is proved to contain the value, at 53 to 100000 bits, its
//! derivative and its Taylor coefficients, and correctly rounded doubles. SPEC.md has the definitions and the proofs.
//!
//! ```
//! use lambertw::{lambertw_f64, real_f64};
//! assert_eq!(real_f64(0, 1.0, &mut || false), Ok(0.5671432904097838));
//! assert_eq!(real_f64(-1, -0.1, &mut || false), Ok(-3.577152063957297));
//! assert_eq!(lambertw_f64(1, 1.0, 0.0, &mut || false), Ok((-1.5339133197935745, 4.375185153061898)));
//! ```

mod ball;
mod double;
mod elem;
mod num;
mod step;
mod target;
mod taylor;
mod trial;

pub use ball::{derivative, lambertw};
pub use double::{lambertw_f64, real_f64};
pub use taylor::{taylor, MAX_TERMS};

/// The precisions that can be asked for, in bits.
pub const MIN_PREC: u64 = 53;
pub const MAX_PREC: u64 = 100_000;
/// The largest working precision. (The engine's long products are safe below 256000 bits, on wasm32 for factors
/// below 128000 bits: no factor here has more than MAX_WP + 200 bits, no dividend more than twice that.)
pub(crate) const MAX_WP: u64 = 112_000;
/// A part of z is 0, or its modulus is at least 2^(-MAX_EXPONENT - 1) and below 2^MAX_EXPONENT.
pub const MAX_EXPONENT: i64 = 1 << 36;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// NaN or an infinity in a double, a ball with an infinite radius.
    NotFinite,
    /// The precision asked for is outside MIN_PREC ..= MAX_PREC.
    Precision,
    /// A part of z, or its radius, is outside the range that MAX_EXPONENT gives, or a Taylor coefficient is too large.
    Range,
    /// z = 0 on a branch k != 0, where |W_k(z)| has the limit infinity.
    Pole,
    /// The ball z meets a branch point of W_k, or has points on both sides of a cut.
    Undetermined,
    /// The value is not real (`real_f64`).
    NotReal,
    /// The number of Taylor coefficients is not in 1 ..= MAX_TERMS.
    Terms,
    /// The largest working precision is not enough.
    PrecisionLimit,
    /// No trial value could be proved. Not known to happen.
    NoTrialValue,
    /// `cancel` returned true.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::NotFinite => "the argument is not finite",
            Error::Precision => "the precision is not between 53 and 100000 bits",
            Error::Range => "the exponent of the argument is out of range",
            Error::Pole => "W_k(0) is infinite for k != 0",
            Error::Undetermined => "the argument meets a branch point or both sides of a cut",
            Error::NotReal => "the value is not real",
            Error::Terms => "the number of coefficients is not between 1 and 1000",
            Error::PrecisionLimit => "the largest working precision is not enough",
            Error::NoTrialValue => "no trial value could be proved",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}

/// The caller's cancel question; once it has said yes it isn't asked again.
pub(crate) struct Stop<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    hit: bool,
}

impl<'a> Stop<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Stop<'a> {
        Stop { cancel, hit: false }
    }

    pub fn ask(&mut self) -> bool {
        self.hit = self.hit || (self.cancel)();
        self.hit
    }

    pub fn check(&mut self) -> Result<(), Error> {
        if self.ask() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}
