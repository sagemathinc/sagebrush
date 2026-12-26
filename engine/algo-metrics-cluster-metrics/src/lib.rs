//! Cluster validity measures: silhouette, Calinski-Harabasz, Davies-Bouldin, and measures of agreement of two partitions.
//! SPEC.md has the definitions, the conventions and the error statements.

mod emi;
mod exact;
mod external;
mod internal;
mod labels;
mod num;

pub use external::{Contingency, Mean, Rule};
pub use internal::{calinski_harabasz, davies_bouldin, silhouette, Data, Metric, Silhouette};

/// Largest number of points.
pub const MAX_POINTS: u64 = 1 << 31;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Shapes do not match, or there are no columns.
    Length,
    /// More than [`MAX_POINTS`] points.
    TooMany,
    /// An internal measure needs 2 to n-1 clusters.
    Clusters { clusters: usize, points: usize },
    /// This entry of the data is NaN or infinite.
    NotFinite(usize),
    /// This entry of the distance matrix is negative.
    Negative(usize),
    /// The distance of this point to itself is not 0.
    Diagonal(usize),
    /// `beta` must be finite and at least 0.
    Beta,
    /// This cell lies outside the table.
    Table(usize),
    /// The callback asked to stop.
    Cancelled,
    /// An allocation failed.
    Memory,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Length => write!(f, "the lengths of the arguments do not match"),
            Error::TooMany => write!(f, "more than {MAX_POINTS} points"),
            Error::Clusters { clusters, points } => {
                write!(f, "{clusters} clusters of {points} points: from 2 to n-1 clusters are needed")
            }
            Error::NotFinite(i) => write!(f, "entry {i} is not finite"),
            Error::Negative(i) => write!(f, "distance {i} is negative"),
            Error::Diagonal(i) => write!(f, "the distance of point {i} to itself is not 0"),
            Error::Beta => write!(f, "beta must be finite and not negative"),
            Error::Table(i) => write!(f, "cell {i} lies outside the table"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory => write!(f, "out of memory"),
        }
    }
}

impl std::error::Error for Error {}

/// Asks the callback once per 2^16 units of work.
pub(crate) struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    since: u64,
}

impl<'a> Poll<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Poll { cancel, since: 0 }
    }
    #[inline]
    pub fn tick(&mut self, units: usize) -> Result<(), Error> {
        self.since += units as u64;
        if self.since >= 1 << 16 {
            self.now()
        } else {
            Ok(())
        }
    }
    /// Runs `f` for 0..n, asking on the way if n is large.
    #[inline(always)]
    pub fn each(&mut self, n: usize, mut f: impl FnMut(usize)) -> Result<(), Error> {
        if n <= 1 << 14 {
            (0..n).for_each(f);
            return Ok(());
        }
        for from in (0..n).step_by(1 << 14) {
            let to = n.min(from + (1 << 14));
            (from..to).for_each(&mut f);
            self.tick(to - from)?;
        }
        Ok(())
    }
    pub fn now(&mut self) -> Result<(), Error> {
        self.since = 0;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub(crate) fn alloc<T: Clone>(v: T, n: usize) -> Result<Vec<T>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    out.resize(n, v);
    Ok(out)
}
