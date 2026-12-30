//! Errors are values; nothing in this crate panics on input.

use std::fmt;

#[derive(Debug, Clone, PartialEq)]
pub enum BirchError {
    /// Threshold not finite or not > 0 (or a rebuild threshold below the current one).
    BadThreshold,
    /// Branching factor below 2.
    BadBranching,
    /// Dimension 0.
    BadDimension,
    /// A batch whose dimension differs from the tree's.
    DimensionMismatch { expected: usize, got: usize },
    /// Buffer lengths, number of weights or CSR structure inconsistent.
    BadShape(String),
    /// NaN or infinite coordinate.
    NonFinite { row: usize, col: usize },
    /// Finite coordinate of absolute value above 1e145.
    OutOfRange { row: usize, col: usize },
    /// Weight NaN or outside [1e-100, 1e100]; in the Ward step a size outside [1e-100, 1e120].
    BadWeight { row: usize },
    /// max_entries = 0.
    BadLimit,
    /// Caller labels of the wrong length.
    BadLabels(String),
    /// k = 0 in the Ward step.
    BadK,
    /// A size or round count above a stated bound.
    TooLarge(String),
    /// The next step would pass the memory bound; `inserted` points of the batch are in the tree.
    TreeFull { inserted: usize },
    /// A computed weight or sum of squares became infinite.
    Overflow,
    /// The cancel callback returned true; `inserted` points of the batch are in the tree.
    Cancelled { inserted: usize },
    /// An earlier insertion ended in the middle of a point (cancelled in a long split, or `Overflow`).
    Broken,
    /// An internal invariant failed (never expected; reported instead of panicking).
    Internal(&'static str),
}

impl fmt::Display for BirchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            BirchError::BadThreshold => write!(f, "threshold must be finite and > 0 (and not below the current one for a rebuild)"),
            BirchError::BadBranching => write!(f, "branching factor must be >= 2"),
            BirchError::BadDimension => write!(f, "dimension must be >= 1"),
            BirchError::DimensionMismatch { expected, got } => write!(f, "dimension {got} differs from the tree's {expected}"),
            BirchError::BadShape(m) => write!(f, "bad shape: {m}"),
            BirchError::NonFinite { row, col } => write!(f, "non-finite value at row {row}, column {col}"),
            BirchError::OutOfRange { row, col } => write!(f, "value of absolute value > 1e145 at row {row}, column {col}"),
            BirchError::BadWeight { row } => write!(f, "bad weight at row {row}"),
            BirchError::BadLimit => write!(f, "max_entries must be >= 1"),
            BirchError::BadLabels(m) => write!(f, "bad labels: {m}"),
            BirchError::BadK => write!(f, "k must be >= 1"),
            BirchError::TooLarge(m) => write!(f, "too large: {m}"),
            BirchError::TreeFull { inserted } => write!(f, "tree full after {inserted} points of the batch"),
            BirchError::Overflow => write!(f, "a weight or sum of squares overflowed"),
            BirchError::Cancelled { inserted } => write!(f, "cancelled after {inserted} points"),
            BirchError::Broken => write!(f, "an earlier insertion was cut off in the middle of a point"),
            BirchError::Internal(m) => write!(f, "internal error: {m}"),
        }
    }
}

impl std::error::Error for BirchError {}
