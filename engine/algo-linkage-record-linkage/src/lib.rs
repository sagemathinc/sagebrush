//! Finding duplicate and matching records: blocking, comparison vectors,
//! Fellegi-Sunter weights by EM, decision rule, resolution and evaluation.
//! SPEC.md has the definitions.
mod blocking;
mod compare;
mod evaluate;
mod model;
mod resolve;
mod rule;
mod strings;
mod table;

pub use blocking::{blocking_stats, BlockStats, Blocker, Key, Pass};
pub use compare::{random_agreement, random_levels, Agreement, Comparator, Comparer, FieldSpec, PatternCounts, TermFrequency};
pub use evaluate::{best_f, evaluate, for_each_threshold, sweep, Evaluation};
pub use model::{em, EmOptions, EmResult, FieldModel, Model, Score, Warning};
pub use resolve::{clusters, greedy, one_to_one, Assignment, Clusters, ScoredPair};
pub use rule::{decision_rule, estimated_masses, pattern_space, Rule};
pub use strings::{jaro, jaro_winkler, levenshtein, levenshtein_similarity, soundex, Measure, TextComparer};
pub use table::{Column, Date, Table};

/// Asked in long loops; `true` stops the call with [`Error::Cancelled`].
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A [`Cancel`] that never stops.
pub fn never() -> bool {
    false
}

#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// Lengths, columns or types that do not fit together.
    Shape(&'static str),
    /// A parameter outside its range.
    Range(&'static str),
    /// A fixed limit of SPEC.md section 1 is passed.
    TooLarge(&'static str),
    /// More pairs than allowed; there are at least this many.
    TooManyPairs(u128),
    /// The same pair was given twice.
    DuplicatePair(u32, u32),
    /// A pattern has probability 0 under both classes.
    ImpossiblePattern(u64),
    /// A check of the result failed.
    Numerical(&'static str),
    Memory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape(s) => write!(f, "shape: {s}"),
            Error::Range(s) => write!(f, "out of range: {s}"),
            Error::TooLarge(s) => write!(f, "too large: {s}"),
            Error::TooManyPairs(n) => write!(f, "too many pairs: at least {n}"),
            Error::DuplicatePair(i, j) => write!(f, "pair ({i}, {j}) given twice"),
            Error::ImpossiblePattern(c) => write!(f, "pattern {c} has probability 0 in both classes"),
            Error::Numerical(s) => write!(f, "numerical check failed: {s}"),
            Error::Memory => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

pub(crate) fn reserve<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    Ok(v)
}

/// Asks `cancel` at every 65 536th step of a loop.
pub(crate) fn tick(step: usize, cancel: Cancel) -> Result<(), Error> {
    if step % 65_536 == 65_535 && cancel() {
        return Err(Error::Cancelled);
    }
    Ok(())
}

/// Sorts, and asks `cancel` meanwhile. A long list is split at its median, in linear time, until the parts are short;
/// equal items may change places.
pub(crate) fn sort<T>(v: &mut [T], order: &impl Fn(&T, &T) -> std::cmp::Ordering, cancel: Cancel) -> Result<(), Error> {
    if v.len() <= 1 << 14 {
        v.sort_unstable_by(order);
        return Ok(());
    }
    if cancel() {
        return Err(Error::Cancelled);
    }
    let middle = v.len() / 2;
    let (low, _, high) = v.select_nth_unstable_by(middle, order);
    sort(low, order, cancel)?;
    sort(high, order, cancel)
}

/// Compensated sum (Neumaier 1974): `c` collects the exact error of each
/// addition. A sum outside the f64 range gives NaN or an infinity: callers check.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum {
    s: f64,
    c: f64,
}

impl Sum {
    pub fn add(&mut self, x: f64) {
        let t = self.s + x;
        self.c += if self.s.abs() >= x.abs() { (self.s - t) + x } else { (x - t) + self.s };
        self.s = t;
    }
    pub fn get(&self) -> f64 {
        self.s + self.c
    }
}
