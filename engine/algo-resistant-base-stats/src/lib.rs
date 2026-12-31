//! Kernels for the gaps in MATLAB's base statistics (see SPEC.md).
//!
//! Every function takes finite sizes, returns errors as values and never panics; loops whose work can grow past
//! some milliseconds ask a [`Cancel`] now and then.

mod basic;
mod dd;
mod fill;
mod linalg;
mod lscov;
mod moving;
mod outliers;
mod quantile;
mod tdist;
mod trend;

pub use basic::MAD_SCALE;
pub use fill::{fill_outliers, Fill, Thresholds};
pub use lscov::{lscov, LsCov, Weighting};
pub use moving::{movmad, movmean_std, movmedian, Endpoints, Window};
pub use outliers::{gesd_table, grubbs_critical, is_outlier, GesdStep, Method, Outliers};
pub use tdist::{t_two_sided, t_upper_quantile};
pub use trend::{detrend, Trend};

/// What can go wrong.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// Two sizes don't fit each other.
    Shape(&'static str),
    /// An argument is outside its range.
    Argument(&'static str),
    /// NaN or infinite data where the function needs finite data.
    NotFinite(&'static str),
    /// There is no memory for the result or the work space.
    TooLarge(&'static str),
    /// The covariance matrix of `lscov` is not symmetric positive semidefinite.
    NotSemidefinite,
    /// The system `A x + T e = b` of `lscov` with a singular covariance matrix has no solution.
    Inconsistent,
    /// The caller asked to stop.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape(s) | Error::Argument(s) | Error::NotFinite(s) | Error::TooLarge(s) => f.write_str(s),
            Error::NotSemidefinite => f.write_str("the covariance matrix must be symmetric positive semidefinite"),
            Error::Inconsistent => f.write_str("the right-hand side is not in the range of [A T]"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// A question asked now and then in long loops: `true` stops the work with [`Error::Cancelled`].
#[derive(Clone, Copy)]
pub struct Cancel<'a>(Option<&'a dyn Fn() -> bool>);

impl<'a> Cancel<'a> {
    /// Never stop.
    pub const NEVER: Cancel<'static> = Cancel(None);

    pub fn new(ask: &'a dyn Fn() -> bool) -> Self {
        Cancel(Some(ask))
    }

    pub(crate) fn check(&self) -> Result<(), Error> {
        match self.0 {
            Some(f) if f() => Err(Error::Cancelled),
            _ => Ok(()),
        }
    }

    /// Counts work (in elementary operations) in `done` and asks once for about every million of them.
    #[inline]
    pub(crate) fn after(&self, done: &mut usize, work: usize) -> Result<(), Error> {
        *done += work;
        if *done < 1 << 20 {
            return Ok(());
        }
        *done = 0;
        self.check()
    }

    /// `check` at every 1024th step.
    #[inline]
    pub(crate) fn every(&self, i: usize) -> Result<(), Error> {
        if i & 1023 == 0 {
            self.check()
        } else {
            Ok(())
        }
    }
}

/// n m, when the computer's addresses reach so many items of type T.  Memory alone sets the limit.
pub(crate) fn room_for<T>(n: usize, m: usize, what: &'static str) -> Result<usize, Error> {
    match n.checked_mul(m) {
        Some(k) if k <= isize::MAX as usize / std::mem::size_of::<T>().max(1) => Ok(k),
        _ => Err(Error::TooLarge(what)),
    }
}

pub(crate) fn room(n: usize, m: usize, what: &'static str) -> Result<usize, Error> {
    room_for::<f64>(n, m, what)
}

/// An empty vector with room for n m items, or `TooLarge` when they are too many or there is no memory for them.
pub(crate) fn empty<T>(n: usize, m: usize, what: &'static str) -> Result<Vec<T>, Error> {
    let k = room_for::<T>(n, m, what)?;
    let mut v = Vec::new();
    v.try_reserve_exact(k).map_err(|_| Error::TooLarge(what))?;
    Ok(v)
}

/// The items of an iterator, which are at most n, or `TooLarge` as in [`empty`].
pub(crate) fn gathered<T>(n: usize, items: impl Iterator<Item = T>, what: &'static str) -> Result<Vec<T>, Error> {
    let mut v = empty(n, 1, what)?;
    v.extend(items);
    Ok(v)
}

/// n m copies of an item.
pub(crate) fn filled<T: Clone>(item: T, n: usize, m: usize, what: &'static str) -> Result<Vec<T>, Error> {
    let mut v = empty(n, m, what)?;
    v.resize(n * m, item);
    Ok(v)
}

/// A stable sort that asks `cancel`: short runs first, then neighbouring runs merged (which the library's sort does
/// in linear time, as it looks for runs).
pub(crate) fn sort_by<T>(v: &mut [T], cancel: Cancel, order: impl Fn(&T, &T) -> std::cmp::Ordering) -> Result<(), Error> {
    let mut run = 1 << 16;
    for c in v.chunks_mut(run) {
        cancel.check()?;
        c.sort_by(&order);
    }
    while run < v.len() {
        run *= 2;
        for c in v.chunks_mut(run) {
            cancel.check()?;
            c.sort_by(&order);
        }
    }
    Ok(())
}

/// Whether NaN values take part (and make the result NaN) or are left out.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum NanFlag {
    #[default]
    Include,
    Omit,
}
