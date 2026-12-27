//! Adaptive piecewise Chebyshev approximation on an interval, with calculus. See SPEC.md.
mod cheb;
mod chop;
mod construct;
mod convert;
mod dct;
mod edge;
mod eig;
mod eval;
mod roots;
mod scalar;

pub use construct::{build, Options, Outcome};
pub use cheb::{Cheb, Extremum, Piece};
pub use chop::standard_chop;
pub use convert::{cheb_to_legendre, cheb_to_monomial, legendre_to_cheb, monomial_to_cheb};
pub use roots::RootCluster;
pub use scalar::{Scalar, C64};

/// Longest coefficient vector that `from_coeffs` takes, longest product and longest `max_len`: 2^30 + 1, the largest grid
/// whose transform has indices (up to 2n) in 32 bits. The bound of SPEC.md 4.1 holds up to there too. Each
/// `antiderivative` adds one coefficient, so its result can be longer.
pub const MAX_COEFFS: usize = (1 << 30) + 1;

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// a >= b, not finite, or too short to be resolved by doubles.
    BadInterval,
    BadOption(&'static str),
    BadBreakpoints,
    /// The callback returned NaN or an infinity at x.
    NonFinite { x: f64 },
    OutsideDomain,
    DomainMismatch,
    TooLarge,
    Overflow,
    NoConvergence,
    /// An inner approximation (complex 1-norm) wasn't resolved.
    Unresolved,
    Empty,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::BadInterval => write!(f, "the interval must satisfy a < b, finite, not too short"),
            Error::BadOption(s) => write!(f, "option out of range: {s}"),
            Error::BadBreakpoints => write!(f, "breakpoints must increase strictly inside the interval"),
            Error::NonFinite { x } => write!(f, "the function is not finite at {x:?}"),
            Error::OutsideDomain => write!(f, "point outside the domain"),
            Error::DomainMismatch => write!(f, "the domains differ"),
            Error::TooLarge => write!(f, "too many coefficients"),
            Error::Overflow => write!(f, "overflow"),
            Error::NoConvergence => write!(f, "the eigenvalue iteration did not converge"),
            Error::Unresolved => write!(f, "an inner approximation was not resolved"),
            Error::Empty => write!(f, "empty input"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Asked in long loops; `true` means stop.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// In unit tests: how many steps of the recurrences and transforms were done since `cancel` was asked last.
#[cfg(test)]
pub(crate) mod work {
    use std::cell::Cell;
    thread_local! {
        static NOW: Cell<usize> = const { Cell::new(0) };
        static MOST: Cell<usize> = const { Cell::new(0) };
    }
    pub(crate) fn add(n: usize) {
        NOW.set(NOW.get() + n);
    }
    pub(crate) fn asked() {
        MOST.set(MOST.get().max(NOW.replace(0)));
    }
    /// The longest stretch since the last call of this.
    pub(crate) fn longest() -> usize {
        asked();
        MOST.replace(0)
    }
}

#[inline(always)]
pub(crate) fn steps(_n: usize) {
    #[cfg(test)]
    work::add(_n);
}

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    #[cfg(test)]
    work::asked();
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}
