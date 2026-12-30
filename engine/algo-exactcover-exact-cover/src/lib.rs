//! Exact cover with secondary items, by dancing links (Knuth, arXiv
//! cs/0011047). SPEC.md has the definitions, the order of the solutions, the
//! meaning of a cursor and the proofs.
//!
//! ```
//! use exact_cover::{PageLimits, Problem};
//! // the matrix (3) of Knuth's paper, columns A..G as items 0..6
//! let options = [vec![2, 4, 5], vec![0, 3, 6], vec![1, 2, 5], vec![0, 3], vec![1, 6], vec![3, 4, 6]];
//! let mut go = || false; // the cancel check: true means stop
//! let p = Problem::new(7, 0, &options, 1 << 20, &mut go).unwrap();
//! let page = p.solutions(None, &PageLimits::default(), &mut go).unwrap();
//! assert_eq!(page.solutions.iter().collect::<Vec<_>>(), [&[0, 3, 4]]);
//! assert!(page.next.is_none());
//! ```

mod count;
#[cfg(test)]
mod gap_tests;
mod links;
mod problem;
mod replay;
mod search;

pub use count::Count;
pub use problem::Problem;
pub use search::{CountPage, Cursor, Kind, PageLimits, SolutionPage, Solutions, Stop};

use std::fmt;

/// Why a call gave no result. Nothing is partly changed: a [`Problem`] is
/// immutable, and every call builds its own search state.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// more items, options or entries than 32-bit links can number
    TooLarge,
    /// the declared bound on memory, in 32-bit words, is over the caller's limit
    MemoryLimit { needed: u64, limit: u64 },
    /// the allocator refused
    Allocation,
    /// an option holds an item that is not below primary + secondary
    ItemOutOfRange { option: usize, item: u32 },
    /// an option holds the same item twice
    RepeatedItem { option: usize, item: u32 },
    /// the cursor was made for a different problem
    CursorProblem,
    /// a solutions cursor given to `count`, or the reverse
    CursorKind,
    /// the cursor's option at this level is not a branch of the search tree;
    /// levels count from 0, so this is the index in `path`
    CursorStep { level: usize },
    /// the cancel check said stop
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::TooLarge => write!(f, "the exact cover problem is too large for 32-bit links"),
            Error::MemoryLimit { needed, limit } => write!(f, "the exact cover problem may need {needed} words of memory, over the limit of {limit}"),
            Error::Allocation => write!(f, "out of memory"),
            Error::ItemOutOfRange { option, item } => write!(f, "option {option} holds item {item}, which does not exist"),
            Error::RepeatedItem { option, item } => write!(f, "option {option} holds item {item} twice"),
            Error::CursorProblem => write!(f, "the cursor belongs to a different problem"),
            Error::CursorKind => write!(f, "the cursor belongs to the other kind of search (solutions or count)"),
            Error::CursorStep { level } => write!(f, "the cursor is not a position of this search (level {level})"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Units of work between two calls of the cancel check.
const INTERVAL: u64 = 1 << 14;

/// Entries of a new vector written between two calls of the cancel check.
const BLOCK: usize = 1 << 20;

/// The caller's cancel check, called about every INTERVAL units of work.
pub(crate) struct Gate<'a> {
    stop: &'a mut dyn FnMut() -> bool,
    left: u64,
}

impl<'a> Gate<'a> {
    /// Asks once at the start, so a call that is already cancelled does nothing.
    pub(crate) fn new(stop: &'a mut dyn FnMut() -> bool) -> Result<Self, Error> {
        if stop() {
            return Err(Error::Cancelled);
        }
        Ok(Gate { stop, left: INTERVAL })
    }

    #[inline]
    pub(crate) fn spend(&mut self, work: u64) -> Result<(), Error> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.ask()
    }

    /// Asks now, whatever is left of the interval.
    pub(crate) fn ask(&mut self) -> Result<(), Error> {
        self.left = INTERVAL;
        if (self.stop)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

#[cfg(test)]
thread_local! {
    /// the links and items gone through, counted where it happens and apart
    /// from the Gate, so that a test can see work the Gate is not told about
    pub(crate) static TOUCHED: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// Notes one link or item gone through; nothing outside the unit tests.
#[inline(always)]
pub(crate) fn touched() {
    #[cfg(test)]
    TOUCHED.with(|t| t.set(t.get() + 1));
}

/// An empty vector with room for exactly n entries, or an error.
pub(crate) fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Allocation)?;
    Ok(v)
}

/// n copies of x, or an error. Asks the cancel check before every block but
/// the first.
pub(crate) fn filled<T: Clone>(n: usize, x: T, gate: &mut Gate) -> Result<Vec<T>, Error> {
    let mut v = room(n)?;
    while v.len() < n {
        if !v.is_empty() {
            gate.ask()?;
        }
        v.resize(n.min(v.len() + BLOCK), x.clone());
    }
    Ok(v)
}

/// A copy, or an error. Asks like `filled`.
pub(crate) fn copied(from: &[u32], gate: &mut Gate) -> Result<Vec<u32>, Error> {
    let mut v = room(from.len())?;
    for part in from.chunks(BLOCK) {
        if !v.is_empty() {
            gate.ask()?;
        }
        v.extend_from_slice(part);
    }
    Ok(v)
}
