//! Choosing the number of clusters: the gap statistic and consensus clustering from given resamples.
//! Definitions, conventions and limits are in SPEC.md.

mod consensus;
mod data;
mod gap;
mod kmeans;
mod linkage;
mod reference;
mod sweep;

pub use consensus::{delta, suggest_k, ConsensusMatrix, DeltaIndex, Distribution, Frac, MeanOver, Run};
pub use data::{within_dispersion, Dispersion, Matrix};
pub use gap::{choose, gap_from_labels, gap_from_ln_w, gap_statistic, Choice, GapCurve, GapResult, Rule, Status, Stop, StopReason};
pub use kmeans::{lloyd, maximin_starts, starts_from_uniforms, KMeans};
pub use linkage::{average_linkage, Merge, Partition};
pub use reference::{Reference, Scheme};
pub use sweep::{calibrate, consensus_for_k, consensus_sweep, Calibration, KSummary};

/// Everything that can go wrong. Bad input gives one of these, not a panic.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// No rows, no columns, no runs, or an empty list where one is needed.
    Empty(&'static str),
    /// A length that does not fit: what, wanted, got.
    Length(&'static str, usize, usize),
    /// NaN, infinite, or above 2^900 in size, at this row and column.
    BadValue(usize, usize),
    /// Beyond the range of an index or of the arithmetic (SPEC.md), or memory could not be had.
    TooLarge(&'static str),
    /// A parameter outside its range.
    BadParameter(&'static str),
    /// Row or item index out of range.
    BadIndex(usize),
    /// A labelling has more different labels than the k asked for: k, found.
    TooManyClusters(usize, usize),
    /// Run and item: the item is listed twice in the run with different labels.
    ConflictingLabels(usize, u32),
    /// A uniform draw outside [0,1] or NaN, in this reference set.
    BadDraw(usize),
    /// The curve has no point: W_1 = 0 for the data or for a reference set (all its rows are equal).
    EmptyCurve,
    /// No pair of items was ever sampled together.
    NoDefinedPair,
    /// The Jacobi sweeps did not converge.
    NoConvergence,
    /// Message of the caller's clustering or draw callback.
    Callback(String),
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty(w) => write!(f, "{w}: empty"),
            Error::Length(w, a, b) => write!(f, "{w}: length {b}, expected {a}"),
            Error::BadValue(i, j) => write!(f, "row {i}, column {j}: not a finite number of size at most 2^900"),
            Error::TooLarge(w) => write!(f, "too large: {w}"),
            Error::BadParameter(w) => write!(f, "bad parameter: {w}"),
            Error::BadIndex(i) => write!(f, "index {i} out of range"),
            Error::TooManyClusters(k, g) => write!(f, "{g} different labels for k = {k}"),
            Error::ConflictingLabels(r, i) => write!(f, "run {r}: item {i} has two different labels"),
            Error::BadDraw(b) => write!(f, "reference set {b}: a draw is not in [0,1]"),
            Error::EmptyCurve => write!(f, "W_1 = 0 for the data or a reference set: there is no gap curve"),
            Error::NoDefinedPair => write!(f, "no pair of items was sampled together"),
            Error::NoConvergence => write!(f, "principal axes: no convergence"),
            Error::Callback(m) => write!(f, "callback: {m}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Asked in long loops; `true` stops the computation with [`Error::Cancelled`].
pub type Cancel<'a> = &'a dyn Fn() -> bool;

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    if c() { Err(Error::Cancelled) } else { Ok(()) }
}

/// Asks `cancel` once per 2^22 units of work (about one multiplication each), whatever the shape of the loops.
pub(crate) struct Meter<'a> {
    cancel: Cancel<'a>,
    work: usize,
}

impl<'a> Meter<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Meter<'a> {
        Meter { cancel, work: 0 }
    }
    pub(crate) fn spend(&mut self, work: usize) -> Result<(), Error> {
        self.work += work;
        if self.work < 1 << 22 {
            return Ok(());
        }
        self.work = 0;
        poll(self.cancel)
    }
}

/// `n` copies of `v`; an allocation that fails is an error.
pub(crate) fn filled<T: Clone>(n: usize, v: T, what: &'static str) -> Result<Vec<T>, Error> {
    let mut a = Vec::new();
    a.try_reserve_exact(n).map_err(|_| Error::TooLarge(what))?;
    a.resize(n, v);
    Ok(a)
}
