//! Scoring metrics from ranks and probabilities: ROC, AUC, precision-recall, average precision, detection error curve, log loss, Brier score,
//! DCG and NDCG, top-k accuracy and the label ranking measures. SPEC.md has the definitions, the conventions and the error statements.

mod average;
mod loss;
mod num;
mod ranking;
mod rows;
mod sort;

pub use average::{average, multiclass_auc, Average, Averaged, Measure, Scheme};
pub use loss::{binary_brier, binary_log_loss, brier, log_loss, rows_off, Halve, LogLoss, Loss, Precision};
pub use ranking::{Curve, PartialAuc, Ranking, Score, Status};
pub use rows::{coverage, dcg, ndcg, ranking_average_precision, ranking_loss, top_k, Rows, Ties};

/// Largest number of cells of a matrix: one-vs-one keeps the numbers of rows in 32 bits.
pub const MAX_CELLS: usize = u32::MAX as usize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Shapes do not match, or there are no columns.
    Length,
    /// More than [`MAX_CELLS`] cells.
    TooMany,
    /// This score is NaN.
    Nan(usize),
    /// This weight is not 0 and not in [2^-200, 2^200].
    Weight(usize),
    /// This relevance is not 0 and not in [2^-200, 2^200].
    Relevance(usize),
    /// This probability is not in [0, 1].
    Probability(usize),
    /// The class of this row is not below the number of classes.
    Class(usize),
    /// At least two classes are needed.
    Classes,
    /// The limit of the false positive rate must be in [2^-200, 1].
    MaxFpr,
    /// `k` must be at least 1.
    K,
    /// There is no row of positive weight.
    Empty,
    /// The curve needs points of both classes.
    OneClass,
    /// The callback asked to stop.
    Cancelled,
    /// An allocation failed.
    Memory,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Length => write!(f, "the lengths of the arguments do not match"),
            Error::TooMany => write!(f, "more than {MAX_CELLS} cells"),
            Error::Nan(i) => write!(f, "score {i} is NaN"),
            Error::Weight(i) => write!(f, "weight {i} is neither 0 nor in [2^-200, 2^200]"),
            Error::Relevance(i) => write!(f, "relevance {i} is neither 0 nor in [2^-200, 2^200]"),
            Error::Probability(i) => write!(f, "probability {i} is not in [0, 1]"),
            Error::Class(i) => write!(f, "the class of row {i} is too large"),
            Error::Classes => write!(f, "at least two classes are needed"),
            Error::MaxFpr => write!(f, "the largest false positive rate must be in [2^-200, 1]"),
            Error::K => write!(f, "k must be at least 1"),
            Error::Empty => write!(f, "there is no point of positive weight"),
            Error::OneClass => write!(f, "all points belong to one class"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory => write!(f, "out of memory"),
        }
    }
}

impl std::error::Error for Error {}

/// Asks the callback once per 2^16 units of work.
pub(crate) struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    since: usize,
}

impl<'a> Poll<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Poll { cancel, since: 0 }
    }
    #[inline]
    pub fn tick(&mut self, units: usize) -> Result<(), Error> {
        self.since += units;
        if self.since >= 1 << 16 {
            self.since = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

pub(crate) fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    Ok(out)
}

pub(crate) fn alloc<T: Clone>(v: T, n: usize) -> Result<Vec<T>, Error> {
    let mut out = room(n)?;
    out.resize(n, v);
    Ok(out)
}

/// `rows * cols` cells, tested against the limit and the lengths given.
pub(crate) fn shape(rows: usize, cols: usize, lengths: &[usize], weights: Option<&[f64]>) -> Result<(), Error> {
    let cells = rows.checked_mul(cols).ok_or(Error::Length)?;
    if cols == 0 || lengths.iter().any(|&l| l != cells) || weights.is_some_and(|w| w.len() != rows) {
        return Err(Error::Length);
    }
    if cells > MAX_CELLS {
        return Err(Error::TooMany);
    }
    Ok(())
}

/// The index of the first entry that fails.
pub(crate) fn all<T>(x: &[T], ok: impl Fn(&T) -> bool, error: fn(usize) -> Error, poll: &mut Poll) -> Result<(), Error> {
    for (c, part) in x.chunks(1 << 16).enumerate() {
        if let Some(i) = part.iter().position(|v| !ok(v)) {
            return Err(error(c * (1 << 16) + i));
        }
        poll.tick(part.len())?;
    }
    Ok(())
}

/// 0 or of a size whose products neither overflow nor underflow.
pub(crate) fn usual(v: &f64) -> bool {
    *v == 0.0 || (*v >= 2f64.powi(-200) && *v <= 2f64.powi(200))
}

/// Weights are fine and not all 0; without weights there is at least one row.
pub(crate) fn weighed(rows: usize, weights: Option<&[f64]>, poll: &mut Poll) -> Result<(), Error> {
    if let Some(w) = weights {
        let some = std::cell::Cell::new(false);
        let ok = |w: &f64| {
            some.set(some.get() | (*w > 0.0));
            usual(w)
        };
        all(w, ok, Error::Weight, poll)?;
        if !some.get() {
            return Err(Error::Empty);
        }
    }
    if rows == 0 {
        return Err(Error::Empty);
    }
    Ok(())
}

#[cfg(all(test, target_pointer_width = "64"))]
mod tests {
    use super::*;
    /// More than 2^32 - 1 cells are refused by their number alone.
    #[test]
    fn too_many_cells() {
        let refused = |rows, cols| shape(rows, cols, &[rows * cols], None).err();
        assert_eq!(refused(MAX_CELLS, 1), None);
        assert_eq!(refused(MAX_CELLS + 1, 1), Some(Error::TooMany));
        assert_eq!(refused(1 << 16, 1 << 16), Some(Error::TooMany));
        assert_eq!(refused(1 << 16, (1 << 16) - 1), None);
    }
}
