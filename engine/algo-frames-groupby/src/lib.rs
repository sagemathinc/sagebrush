//! Group-by: dense group numbers from several key columns, and aggregates,
//! transforms and running functions per group.  Definitions: SPEC.md.

mod agg;
mod group;
mod num;
mod trans;
mod util;

pub use agg::{aggregate, correlation, covariance, mode, quantiles, Agg, AggOptions};
pub use group::{group, group_product, ragged, GroupOptions, Grouping, Key, KeyColumn, Level, Nulls, Order, Product, Ragged, MAX_ROWS, NO_ROW};
pub use trans::{broadcast, cumcount, cumulative, diff, pct_change, rank, shift, transform, zscore, Cum, RankMethod};

/// Asked now and then in long loops; `true` stops the call with [`Error::Cancelled`].
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// Never cancels.
pub fn never() -> bool {
    false
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// No key column.
    KeyCount,
    /// A column of the wrong length.
    Length { expected: usize, got: usize },
    /// More than [`MAX_ROWS`] rows, or more groups than fit.
    TooManyRows,
    /// A code not below the number of levels.
    BadCode { key: usize, row: usize },
    /// A group number outside -1..G-1.
    BadId { row: usize },
    /// A probability outside [0, 1].
    BadProbability,
    /// The cartesian product has more groups than allowed.
    TooManyGroups { limit: usize },
    /// An integer result outside i64 (the smallest such group).
    Overflow { group: usize },
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::KeyCount => write!(f, "group by needs at least one key column"),
            Error::Length { expected, got } => write!(f, "a column has {got} cells, expected {expected}"),
            Error::TooManyRows => write!(f, "too many rows or groups (the limit is {MAX_ROWS})"),
            Error::BadCode { key, row } => write!(f, "key {key}, row {row}: the code has no level"),
            Error::BadId { row } => write!(f, "row {row}: group number out of range"),
            Error::BadProbability => write!(f, "a probability must be in [0, 1]"),
            Error::TooManyGroups { limit } => write!(f, "the product of the levels has more than {limit} groups"),
            Error::Overflow { group } => write!(f, "integer overflow in group {group}"),
            Error::OutOfMemory => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// The cells of a value column.
#[derive(Clone, Copy, Debug)]
pub enum Cells<'a> {
    I64(&'a [i64]),
    /// NaN is a missing cell.
    F64(&'a [f64]),
    Bool(&'a [bool]),
}

/// A value column; `valid[i] == false` marks a missing cell.
#[derive(Clone, Copy, Debug)]
pub struct Values<'a> {
    pub cells: Cells<'a>,
    pub valid: Option<&'a [bool]>,
}

impl<'a> Values<'a> {
    pub fn i64(x: &'a [i64]) -> Self {
        Values { cells: Cells::I64(x), valid: None }
    }
    pub fn f64(x: &'a [f64]) -> Self {
        Values { cells: Cells::F64(x), valid: None }
    }
    pub fn bool(x: &'a [bool]) -> Self {
        Values { cells: Cells::Bool(x), valid: None }
    }
    pub fn with_valid(self, valid: &'a [bool]) -> Self {
        Values { valid: Some(valid), ..self }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Data {
    I64(Vec<i64>),
    F64(Vec<f64>),
    Bool(Vec<bool>),
}

/// An output column.  For f64, `valid[i]` is false exactly where the cell is NaN.
#[derive(Clone, Debug, PartialEq)]
pub struct Column {
    pub data: Data,
    pub valid: Vec<bool>,
}

impl Column {
    pub fn len(&self) -> usize {
        self.valid.len()
    }
    pub fn is_empty(&self) -> bool {
        self.valid.is_empty()
    }
    /// The column as input for another call.
    pub fn as_values(&self) -> Values<'_> {
        let cells = match &self.data {
            Data::I64(v) => Cells::I64(v),
            Data::F64(v) => Cells::F64(v),
            Data::Bool(v) => Cells::Bool(v),
        };
        Values { cells, valid: Some(&self.valid) }
    }
}
