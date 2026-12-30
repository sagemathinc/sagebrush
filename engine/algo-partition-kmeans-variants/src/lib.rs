//! Mini-batch, bisecting and spherical k-means. Whatever is random is an input: batches, replacements, uniform draws. Definitions: SPEC.md.

mod bisecting;
mod data;
mod mini_batch;
mod num;
mod spherical;

pub use bisecting::{bisecting, Bisecting, BisectingOptions, Largest, Node, Split, Tree};
pub use mini_batch::{mini_batch, mini_batch_from, picks_needed, Batches, MiniBatch, MiniBatchOptions, MiniBatchStop};
pub use spherical::{spherical, Spherical, SphericalOptions};

/// Most rows: labels and the numbers of rows are u32.
pub const MAX_ROWS: u64 = 1 << 32;
/// Most leaves of a bisection: the 2 k - 1 nodes of its tree are numbered in u32.
pub const MAX_LEAVES: u64 = 1 << 31;
/// Most squares in one sum of weighted squares, rows * columns: each is below 2^975 (`Weights::new`), so that the sum stays below 2^1023.
pub const MAX_SQUARES: u128 = 1 << 48;

/// n points, row by row.
#[derive(Clone, Copy, Debug)]
pub struct Points<'a> {
    pub values: &'a [f64],
    pub rows: usize,
    pub columns: usize,
}

/// Why an iteration ended (bisecting: the 2-means run; spherical).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// Another step would not change the centres.
    Fixed,
    Tolerance,
    MaxIter,
    /// Rounding would have emptied one of the two clusters: the state before that is returned.
    Rounding,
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
    EmptyBatch,
    BadIndex,
    BadPick,
    ZeroRow(usize),
    ZeroCenter(usize),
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
            Error::BadOption => "an option is out of its range",
            Error::BadDraw => "there must be two draws in [0, 1) for each trial of each split",
            Error::EmptyBatch => "a batch has no rows",
            Error::BadIndex => "a batch has a row that does not exist",
            Error::BadPick => "the replacements must be different positions in their batch, as many as SPEC.md asks for",
            Error::ZeroRow(i) => return write!(f, "row {i} is zero and has no direction"),
            Error::ZeroCenter(j) => return write!(f, "start centre {j} is zero and has no direction"),
            Error::TooLarge => "the input is over the size limit",
            Error::OutOfMemory => "out of memory",
            Error::Cancelled => "cancelled",
        })
    }
}
impl std::error::Error for Error {}
