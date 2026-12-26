//! Agglomerative clustering in the conventions of `scipy.cluster.hierarchy`. See SPEC.md.

mod builder;
mod cut;
mod order;
mod stats;
mod tree;

pub use builder::{linkage, linkage_points, Method};
pub use stats::{correlation, Formula};
pub use tree::{Merge, Tree};

use std::fmt;

/// Most points for what has a number for every pair of points: the products n^2 stay in a usize (65535 points with
/// 32-bit addresses, where the pairs alone would take four times the address space). Memory is the caller's to bound.
pub const MAX_POINTS: usize = usize::MAX.isqrt();
/// Most points of a tree.
pub const MAX_LEAVES: usize = 1 << 30;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Fewer than 2 points.
    TooFew,
    /// More points than the function admits.
    TooMany,
    /// An array of the wrong length, or dimension 0.
    BadShape,
    /// NaN, infinite or negative entry (for points: NaN or infinite) at this index.
    BadEntry(usize),
    /// A distance too large for the method.
    TooLarge,
    /// This row is not a merge of a valid tree.
    BadMerge(usize),
    /// A number of clusters out of range, or a NaN threshold.
    BadOption,
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::TooFew => write!(f, "at least 2 points are needed"),
            Error::TooMany => write!(f, "too many points for the address space"),
            Error::BadShape => write!(f, "the array has the wrong length"),
            Error::BadEntry(i) => write!(f, "entry {i} is NaN, infinite or negative"),
            Error::TooLarge => write!(f, "a distance is too large"),
            Error::BadMerge(i) => write!(f, "row {i} is not a merge of a valid tree"),
            Error::BadOption => write!(f, "number of clusters or threshold out of range"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// Steps between two polls, about.
const STEPS: usize = 1 << 14;

/// Polls the caller's cancel function about once per `STEPS` steps.
struct Ticker<'c> {
    cancel: &'c mut dyn FnMut() -> bool,
    left: usize,
}
impl<'c> Ticker<'c> {
    fn new(cancel: &'c mut dyn FnMut() -> bool) -> Self {
        Ticker { cancel, left: 0 }
    }
    fn tick(&mut self, steps: usize) -> Result<(), Error> {
        if self.left > steps {
            self.left -= steps;
            return Ok(());
        }
        self.left = STEPS;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Where the pairs (i, j), j > i, of n points begin: pair (i, j) is entry `row(n, i) + j - 1`.
#[inline]
fn row(n: usize, i: usize) -> usize {
    i * (2 * n - i - 3) / 2
}

/// The entry of the pair i != j.
#[inline]
fn pair(n: usize, i: usize, j: usize) -> usize {
    let (i, j) = if i < j { (i, j) } else { (j, i) };
    row(n, i) + j - 1
}

/// Checks a condensed vector for n points: numbers from 0 to `limit`.
fn check_condensed(n: usize, d: &[f64], limit: f64, ticker: &mut Ticker) -> Result<(), Error> {
    if d.len() != n * (n - 1) / 2 {
        return Err(Error::BadShape);
    }
    check_entries(d, |x| x.is_finite() && x >= 0.0, ticker)?;
    for part in d.chunks(STEPS) {
        if part.iter().any(|&x| x > limit) {
            return Err(Error::TooLarge);
        }
        ticker.tick(part.len())?;
    }
    Ok(())
}

fn check_entries(v: &[f64], good: impl Fn(f64) -> bool, ticker: &mut Ticker) -> Result<(), Error> {
    for (k, part) in v.chunks(STEPS).enumerate() {
        if let Some(i) = part.iter().position(|&x| !good(x)) {
            return Err(Error::BadEntry(k * STEPS + i));
        }
        ticker.tick(part.len())?;
    }
    Ok(())
}

/// 2^e for a normal exponent.
fn pow2(e: i32) -> f64 {
    f64::from_bits(((1023 + e) as u64) << 52)
}
