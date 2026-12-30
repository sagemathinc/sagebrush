//! Rolling and expanding moments in one pass, with an error bound that does not depend on what was in earlier windows.
//! Definitions, bounds and proofs: SPEC.md.
mod bounds;
mod num;
mod slide;
mod weighted;

pub use bounds::{Bounds, Closed};
pub use slide::{rolling, rolling_pair};
pub use weighted::{weighted, WeightedStat};

/// The most rows in one window whose covariance has to be computed in integers: its divisor n (n - ddof) fits the arithmetic
/// up to here. Nothing else has a limit on the rows.
pub const MAX_ROWS: usize = 1 << 28;

/// A statistic of one column. n is the number of values in the window that are not missing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stat {
    /// The number of values that aren't NaN; infinities always count. `min_periods` is compared with the number of rows of
    /// the window here. Both as in pandas.
    Count,
    Sum,
    Mean,
    /// Sum of squared deviations over n - ddof
    Var { ddof: usize },
    Std { ddof: usize },
    /// Standard error of the mean: Std / sqrt(n)
    Sem { ddof: usize },
    /// g1 = m3 / m2^(3/2), or with `unbiased` G1 = g1 sqrt(n(n-1))/(n-2) (pandas)
    Skew { unbiased: bool },
    /// Excess kurtosis g2 = m4/m2^2 - 3, or with `unbiased` G2 = ((n+1) g2 + 6)(n-1)/((n-2)(n-3)) (pandas)
    Kurt { unbiased: bool },
}

/// A statistic of two columns over the rows where neither is missing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PairStat {
    Cov { ddof: usize },
    Corr,
}

/// What a NaN does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Missing {
    /// It isn't there (pandas; na.rm=TRUE; "omitnan")
    Skip,
    /// Every window with a NaN gives NaN, except for Count, which never counts one (R and MATLAB by default)
    Propagate,
}

/// What an infinity does.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Infinite {
    /// The same as a NaN (pandas)
    AsMissing,
    /// A number: a sum or mean is infinite, or NaN when both signs are in the window; other statistics are NaN
    Propagate,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    /// Fewer values than this in a window give NaN.
    pub min_periods: usize,
    /// Fewer input rows than this in a window, missing or not, give NaN: the window's length asks for complete windows (R).
    pub min_rows: usize,
    pub missing: Missing,
    pub infinite: Infinite,
    /// Var, Std and Sem of one value with ddof = 1 are 0 instead of NaN (MATLAB)
    pub single_is_zero: bool,
    /// The caller's own limit on the rows of the input to visit, each time counted; without one, `cancel` ends a call. Monotone bounds need at most 2 n + the rows of the result, and
    /// if huge numbers cancel 2 n more and 64 for each window that has to be computed exactly (SPEC.md, "Infinities").
    pub max_work: u64,
}

impl Options {
    /// pandas' rules
    pub fn new(min_periods: usize) -> Options {
        Options { min_periods, min_rows: 0, missing: Missing::Skip, infinite: Infinite::AsMissing, single_is_zero: false, max_work: u64::MAX }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Slices that must have one length have different ones
    Length,
    /// A window ends after the last input row
    Bounds { row: usize },
    /// Times neither nondecreasing nor nonincreasing
    NotMonotone { row: usize },
    /// step = 0
    Step,
    /// A time span that isn't positive
    Span,
    /// More than `MAX_ROWS` rows in a window whose covariance has to be computed exactly, or more in several groups than can be counted
    TooLong,
    Memory,
    /// `max_work` passed: bounds that aren't monotone, or a long weighted window
    Work,
    /// A weight that isn't finite, or a negative one for a variance
    Weight { index: usize },
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Length => write!(f, "the columns or bounds have different lengths"),
            Error::Bounds { row } => write!(f, "window {row} ends after the last row"),
            Error::NotMonotone { row } => write!(f, "times must be sorted (row {row} is out of order)"),
            Error::Step => write!(f, "step must be at least 1"),
            Error::Span => write!(f, "the time span must be positive"),
            Error::TooLong => write!(f, "too many rows (more than {MAX_ROWS} in a window whose covariance is near the limit of a double)"),
            Error::Memory => write!(f, "not enough memory"),
            Error::Work => write!(f, "the windows need more work than the limit allows"),
            Error::Weight { index } => write!(f, "weight {index} is not finite, or is negative for a variance"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// Counts the work and asks the caller's cancel check about every 4096 steps.
pub(crate) struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: u64,
    tick: u64,
}
pub(crate) const CHUNK: usize = 4096;
impl<'a> Poll<'a> {
    pub(crate) fn new(cancel: &'a mut dyn FnMut() -> bool, max_work: u64) -> Poll<'a> {
        // (the first call asks)
        Poll { cancel, left: max_work, tick: CHUNK as u64 }
    }
    /// About to do k <= CHUNK steps.
    #[inline(always)]
    pub(crate) fn work(&mut self, k: usize) -> Result<(), Error> {
        let k = k as u64;
        if k > self.left {
            return Err(Error::Work);
        }
        self.left -= k;
        self.tick += k;
        if self.tick >= CHUNK as u64 {
            self.tick = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}
