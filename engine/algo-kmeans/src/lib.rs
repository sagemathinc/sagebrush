//! k-means from given centres (Lloyd and Elkan, with identical results) and greedy k-means++ from given draws. Definitions: SPEC.md.

mod data;
mod elkan;
mod fit;
mod lloyd;
mod num;
mod seed;

pub use fit::kmeans;
pub use seed::{default_trials, plus_plus};

pub const MAX_ROWS: usize = 1 << 31;
pub const MAX_COLUMNS: usize = 1 << 31;
/// Most entries of the matrix of centres, and of each of Elkan's tables: what the address space holds. Memory is the
/// caller's to bound, and a long run is stopped by `cancel`.
pub const MAX_TABLE: usize = usize::MAX >> 3;

#[derive(Clone, Copy, Debug)]
pub enum Values<'a> {
    F64(&'a [f64]),
    F32(&'a [f32]),
}

#[derive(Clone, Copy, Debug)]
pub enum Points<'a> {
    /// Row by row.
    Dense { values: Values<'a>, rows: usize, columns: usize },
    /// Row i has entries `starts[i]..starts[i + 1]`, its column indices strictly increasing.
    Csr { starts: &'a [usize], indices: &'a [u32], values: Values<'a>, columns: usize },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Algorithm {
    Lloyd,
    Elkan,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    pub algorithm: Algorithm,
    pub max_iter: u32,
    /// Relative to the mean variance of the columns.
    pub tol: f64,
    /// Subtract the column means of dense input first, as scikit-learn does.
    pub center_columns: bool,
    /// scikit-learn's stop rule: its labels may not fit its centres when a cluster was empty.
    pub stop_on_equal_labels: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options { algorithm: Algorithm::Lloyd, max_iter: 300, tol: 1e-4, center_columns: false, stop_on_equal_labels: false }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// The labels repeated (and the centres did not change).
    Labels,
    Tolerance,
    MaxIter,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fit {
    pub labels: Vec<u32>,
    pub inertia: f64,
    /// k rows.
    pub centers: Vec<f64>,
    pub iterations: u32,
    pub stop: Stop,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    Shape,
    NotFinite,
    NoClusters,
    TooFewPoints,
    BadWeight,
    ZeroWeight,
    WeightRange,
    BadOption,
    BadDraw,
    TooLarge,
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::Shape => "the shapes of the input don't fit together",
            Error::NotFinite => "the points or centres have a NaN or an infinity",
            Error::NoClusters => "the number of clusters must be positive",
            Error::TooFewPoints => "there are fewer points than clusters",
            Error::BadWeight => "a weight is negative or not finite",
            Error::ZeroWeight => "all weights are zero",
            Error::WeightRange => "the positive weights are too far apart (more than 500 powers of two)",
            Error::BadOption => "max_iter must be positive, tol nonnegative and finite",
            Error::BadDraw => "the draws must be in [0, 1), trials for each further centre",
            Error::TooLarge => "the input is over the size limit",
            Error::OutOfMemory => "out of memory",
            Error::Cancelled => "cancelled",
        })
    }
}
impl std::error::Error for Error {}
