//! Global minimisation of a function in a box: DIRECT, multistart by
//! single-linkage clustering, certified interval branch and bound, and the
//! one-dimensional method of Piyavskii and Shubert.  See SPEC.md.
//!
//! No function here panics on any input (a panic of the caller's own
//! function passes through); errors are values; every long loop asks the
//! caller's `cancel`.

mod certified;
mod direct;
mod iv;
mod local;
mod multistart;
mod piyavskii;
mod tape;

pub use certified::{certified, Certified, CertifiedOptions, CertifiedStop, Discarded, KeptBox, Reason};
pub use direct::{
    direct, direct_polished, direct_watched, potentially_optimal, Cell, DirectOptions, DirectResult, DirectStop, Progress,
    SizeMeasure, Ties,
};
pub use iv::Iv;
pub use local::{polish, LocalOptions, LocalResult};
pub use multistart::{
    critical_distance, expected_minima, halton, multistart, unseen_share, Minimum, MultistartOptions, MultistartResult,
    MultistartStop,
};
pub use piyavskii::{piyavskii, PiyavskiiOptions, PiyavskiiResult};
pub use tape::{Enclosure, Node, Op, Tape};

/// What a result claims about the global minimum.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Claim {
    /// The best point found; nothing is proved about the rest of the box.
    NoCertificate,
    /// The enclosure of the minimum is proved (given the stated assumptions).
    Enclosure,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error {
    /// lo and hi (or x0) have different lengths, or no variable at all.
    Shape,
    /// The Halton index would pass 2^64 - 1 (`skip` and the sample together).
    TooLarge(&'static str),
    /// lo[i] > hi[i].
    CrossedBounds(usize),
    /// A bound (or start point) that is NaN or infinite.
    NonFiniteBound(usize),
    /// An option outside its range.
    BadOption(&'static str),
    /// A tape operand that is not a node of the tape, or a variable out of range.
    BadTape(&'static str),
    /// No evaluation gave a finite value (the number of evaluations made).
    NoFeasiblePoint(usize),
    /// Piyavskii-Shubert needs a finite value everywhere; it got none at x.
    NonFiniteValue(f64),
    /// |f(x1) - f(x2)| > L |x1 - x2| + 2 `f_err`: the given constant is not a Lipschitz constant,
    /// or `f_err` does not cover the rounding of f.
    LipschitzViolated { x1: f64, x2: f64 },
    /// The caller's `cancel` returned true.
    Cancelled,
    /// The allocator refused.
    OutOfMemory,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape => write!(f, "the bounds must have the same nonzero length"),
            Error::TooLarge(w) => write!(f, "too large: {w}"),
            Error::CrossedBounds(i) => write!(f, "lower bound above upper bound for variable {i}"),
            Error::NonFiniteBound(i) => write!(f, "bound of variable {i} is not finite"),
            Error::BadOption(w) => write!(f, "option out of range: {w}"),
            Error::BadTape(w) => write!(f, "bad expression: {w}"),
            Error::NoFeasiblePoint(n) => write!(f, "none of the {n} sampled points has a finite value"),
            Error::NonFiniteValue(x) => write!(f, "no finite value at {x}"),
            Error::LipschitzViolated { x1, x2 } => write!(f, "the Lipschitz constant is too small, or f_err does not cover the rounding of f: see {x1} and {x2}"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::OutOfMemory => write!(f, "out of memory"),
        }
    }
}
impl std::error::Error for Error {}

/// The box, checked: finite, not crossed, one variable or more.
pub(crate) fn check_box(lo: &[f64], hi: &[f64]) -> Result<(), Error> {
    if lo.is_empty() || lo.len() != hi.len() {
        return Err(Error::Shape);
    }
    for i in 0..lo.len() {
        if !lo[i].is_finite() || !hi[i].is_finite() {
            return Err(Error::NonFiniteBound(i));
        }
        if lo[i] > hi[i] {
            return Err(Error::CrossedBounds(i));
        }
    }
    Ok(())
}

/// (b - a)/(hi - lo) for lo <= a <= b <= hi, without overflow; 0 if lo = hi.  Halves only
/// where they are exact: half of the smallest double would be 0.
pub(crate) fn fraction(a: f64, b: f64, lo: f64, hi: f64) -> f64 {
    let w = hi - lo;
    if w == 0.0 {
        0.0
    } else if w.is_finite() {
        (b - a) / w
    } else {
        (b * 0.5 - a * 0.5) / (hi * 0.5 - lo * 0.5)
    }
}

/// lo + t (hi - lo) without overflow, inside [lo, hi]; exactly hi for t = 1.
pub(crate) fn lerp(lo: f64, hi: f64, t: f64) -> f64 {
    if t >= 1.0 {
        return hi; // lo + (hi - lo) may round below hi
    }
    let w = hi - lo;
    let x = if w.is_finite() { lo + t * w } else { lo * (1.0 - t) + hi * t };
    x.clamp(lo, hi)
}
