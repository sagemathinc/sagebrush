//! Sparse LU factors of a simplex basis, kept up to date by the Forrest-Tomlin rule.
//!
//! `SPEC.md` has the definitions, the guarantee on residuals and its proof.
//!
//! ```
//! use lp_basis_lu::{BasisLu, ColMatrix, Options};
//! let never = || false;
//! // A = [2 1; 0 3], basis = column 1 and the slack of row 0
//! let a = ColMatrix::new(2, 2, &[0, 1, 3], &[0, 0, 1], &[2.0, 1.0, 3.0]).unwrap();
//! let mut lu = BasisLu::factor(&a, &[1, 2], Options::default(), &never).unwrap();
//! let s = lu.ftran(&[5.0, 6.0], &never).unwrap();
//! assert_eq!(s.x, vec![2.0, 3.0]);
//! ```

mod factor;
mod lines;
mod second;
mod solve;
mod update;

use lines::Lines;
use std::collections::HashSet;
use std::fmt;
use std::sync::atomic::{AtomicU64, Ordering};

/// The largest number of rows accepted: the room of a line of n < m entries grows to 2n + 4, which must fit into 32 bits.
pub const MAX_ROWS: usize = (1 << 31) - 2;
/// The number of updates after which refactorisation is asked for.
pub const ASK_UPDATES: usize = 100;
/// The number of updates after which a further one is refused: with `MAX_ROWS` rows the places in the pivot order still fit into
/// 32 bits. It is no advice; `ASK_UPDATES` is.
pub const MAX_UPDATES: usize = 1 << 31;
/// A number for each state of a basis, never used twice, so that an `Entering` can't be used with another one.
pub(crate) fn next_stamp() -> u64 {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    NEXT.fetch_add(1, Ordering::Relaxed)
}
/// "No index".
pub(crate) const NONE: u32 = u32::MAX;

/// Why a call gave no result.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Error {
    /// A row, column, slot or basis number outside its range.
    IndexOutOfRange { index: usize, limit: usize },
    /// A row twice in one column or right-hand side, or a column twice in the basis.
    RepeatedIndex { index: usize },
    /// An infinite or NaN entry in the input.
    NonFinite,
    /// Lengths that don't fit, or column pointers that decrease.
    Shape(&'static str),
    /// An option outside its range.
    BadOption(&'static str),
    /// Too many rows or entries.
    TooLarge { size: usize, limit: usize },
    /// The basis is singular.
    Singular { rank: usize },
    /// The new pivot of an update is zero, or can't be told from zero.
    ZeroPivot { pivot: f64 },
    /// The result leaves the range of double precision.
    Overflow,
    /// The residual test failed, also after refinement.
    Residual { relative: f64 },
    /// Too many updates without a new factorisation.
    UpdateLimit,
    /// An `Entering` that was prepared with other factors: before an update or a `refactor`, or by another object (a clone is no other one until
    /// either changes).
    Stale,
    /// The caller asked to stop.
    Cancelled,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::IndexOutOfRange { index, limit } => write!(f, "index {index} is not below {limit}"),
            Error::RepeatedIndex { index } => write!(f, "index {index} is repeated"),
            Error::NonFinite => f.write_str("an entry is not finite"),
            Error::Shape(s) => write!(f, "bad shape: {s}"),
            Error::BadOption(s) => write!(f, "bad option: {s}"),
            Error::TooLarge { size, limit } => write!(f, "size {size} is over the limit {limit}"),
            Error::Singular { rank } => write!(f, "the basis is singular (rank {rank})"),
            Error::ZeroPivot { pivot } => write!(f, "the new pivot {pivot:e} is zero or can't be told from zero"),
            Error::Overflow => f.write_str("the result leaves the range of double precision"),
            Error::Residual { relative } => write!(f, "the relative residual {relative:e} is too large"),
            Error::UpdateLimit => f.write_str("too many updates; factor again"),
            Error::Stale => f.write_str("the entering column was prepared with other factors"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Counts work and polls the caller's cancel function about once per 2^17 units.
pub(crate) struct Ticker<'a> {
    cancel: &'a dyn Fn() -> bool,
    left: usize,
}

const TICK: usize = 1 << 17;

impl<'a> Ticker<'a> {
    /// Polls once at the start.
    pub fn new(cancel: &'a dyn Fn() -> bool) -> Result<Self, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        Ok(Ticker { cancel, left: TICK })
    }
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.left = TICK;
        if (self.cancel)() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
}

/// A sparse matrix by columns, checked once.
#[derive(Debug, Clone)]
pub struct ColMatrix {
    m: usize,
    n: usize,
    ptr: Vec<usize>,
    idx: Vec<u32>,
    val: Vec<f64>,
}

impl ColMatrix {
    /// Column j has the entries `ptr[j]..ptr[j + 1]` of `row` and `val`, in any order.
    pub fn new(m: usize, n: usize, ptr: &[usize], row: &[usize], val: &[f64]) -> Result<Self, Error> {
        if m > MAX_ROWS {
            return Err(Error::TooLarge { size: m, limit: MAX_ROWS });
        }
        if n.checked_add(m).is_none() || ptr.len().checked_sub(1) != Some(n) {
            return Err(Error::Shape("column pointers must have length n + 1"));
        }
        if ptr[0] != 0 || ptr[n] != row.len() || row.len() != val.len() {
            return Err(Error::Shape("the last column pointer, the rows and the values must agree"));
        }
        if ptr.windows(2).any(|w| w[0] > w[1]) {
            return Err(Error::Shape("the column pointers must not decrease"));
        }
        if let Some(&index) = row.iter().find(|&&i| i >= m) {
            return Err(Error::IndexOutOfRange { index, limit: m });
        }
        if val.iter().any(|v| !v.is_finite()) {
            return Err(Error::NonFinite);
        }
        let mut last = vec![usize::MAX; m];
        for j in 0..n {
            for &i in &row[ptr[j]..ptr[j + 1]] {
                if last[i] == j {
                    return Err(Error::RepeatedIndex { index: i });
                }
                last[i] = j;
            }
        }
        Ok(ColMatrix { m, n, ptr: ptr.to_vec(), idx: row.iter().map(|&i| i as u32).collect(), val: val.to_vec() })
    }
    pub fn rows(&self) -> usize {
        self.m
    }
    pub fn cols(&self) -> usize {
        self.n
    }
    /// The rows and values of column `j < n`, if there is one.
    pub fn column(&self, j: usize) -> Option<(&[u32], &[f64])> {
        if j >= self.n {
            return None;
        }
        let r = self.ptr[j]..self.ptr[j + 1];
        Some((&self.idx[r.clone()], &self.val[r]))
    }
}

/// Settings of `BasisLu::factor`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    /// The first pivot threshold, in (0, 1].
    pub tau: f64,
    /// An entry that a relative change of B by about this much can make zero is no pivot (SPEC.md, steps 2 and 3); in [0, 0.1].
    pub rank_tol: f64,
    /// Limit for the entries of B, and for those of the factors together with what is still to be eliminated. None by default: a caller
    /// whose memory is bounded sets one, and gets `TooLarge` instead of an allocation that fails.
    pub max_entries: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { tau: 0.1, rank_tol: 1e-13, max_entries: usize::MAX }
    }
}

/// How well a returned solution satisfies its equations, as computed.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Quality {
    /// max |r_i| over the scale used in the accepting test; at most 0.7e-9.
    pub relative: f64,
    /// max over the rows of |r_i| / (|a_i| + sum |b_ij x_j|). In a row whose true terms are all 0 the quotient is about 1 for
    /// any noise, so a value near 1 alone is no sign of a bad solution.
    pub rowwise: f64,
    /// Whether a refined solution, after one or two steps, was the one kept.
    pub refined: bool,
}

/// A dense solution.
#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub x: Vec<f64>,
    pub quality: Quality,
}

/// A sparse solution: its nonzero entries, in no particular order.
#[derive(Debug, Clone, PartialEq)]
pub struct SparseSolution {
    pub idx: Vec<u32>,
    pub val: Vec<f64>,
    pub quality: Quality,
}

/// What `BasisLu::prepare` computed for a column that may enter the basis. It can only be read, so `replace` can trust it:
///
/// ```compile_fail,E0616
/// use lp_basis_lu::{BasisLu, ColMatrix, Options};
/// let a = ColMatrix::new(2, 0, &[0], &[], &[]).unwrap();
/// let mut lu = BasisLu::factor(&a, &[0, 1], Options::default(), &|| false).unwrap();
/// let mut e = lu.prepare(&[0], &[2.0], &|| false).unwrap();
/// let taken = std::mem::take(&mut e.alpha.val);
/// ```
#[derive(Debug, Clone)]
pub struct Entering {
    pub(crate) stamp: u64,
    pub(crate) col: Vec<(u32, f64)>,
    /// (row, value, largest magnitude met) of the spike.
    pub(crate) spike: Vec<(u32, f64, f64)>,
    /// (row, how far B alpha - a may be from zero there).
    pub(crate) doubt: Vec<(u32, f64)>,
    pub(crate) alpha: SparseSolution,
}

impl Entering {
    /// alpha = B^-1 a, by slots.
    pub fn alpha(&self) -> &SparseSolution {
        &self.alpha
    }
}

/// What an update did, and whether it asks for a new factorisation. The flags describe this update only: once one for a
/// small pivot or a disagreement has been ignored, flags that are down later say nothing.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct UpdateInfo {
    pub pivot: f64,
    /// |d' - alpha_p d| / max(|d'|, |alpha_p d|).
    pub disagreement: f64,
    /// The disagreement is above 1e-7, or alpha_p itself is uncertain by more than that, relatively.
    pub ask_disagreement: bool,
    pub ask_small_pivot: bool,
    pub ask_fill: bool,
    pub ask_count: bool,
}

impl UpdateInfo {
    /// Whether any of the four reasons to factor again holds.
    pub fn refactor(&self) -> bool {
        self.ask_disagreement || self.ask_small_pivot || self.ask_fill || self.ask_count
    }
}

/// Facts about the last fresh factorisation.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FactorInfo {
    pub column_singletons: usize,
    pub row_singletons: usize,
    /// Rows left for the Markowitz step.
    pub nucleus: usize,
    /// The threshold of the factors that were kept.
    pub tau: f64,
    /// Entries of B, and of L and U together (the unit diagonal of L not counted).
    pub basis_entries: usize,
    pub factor_entries: usize,
}

/// The factors as plain lists, for an independent check. B = L R_1 ... R_k U.
#[derive(Debug, Clone, PartialEq)]
pub struct Factors {
    /// (pivot row, slot), in pivot order.
    pub order: Vec<(u32, u32)>,
    /// The pivot row of a column of L and its entries (row, multiplier) below the unit diagonal.
    pub l: Vec<(u32, Vec<(u32, f64)>)>,
    /// R_j = I + e_r mu': r and the entries of mu, oldest first.
    pub etas: Vec<(u32, Vec<(u32, f64)>)>,
    /// (pivot row, pivot, the other entries (slot, value) of its row of U), in pivot order.
    pub u: Vec<(u32, f64, Vec<(u32, f64)>)>,
}

/// The factors of a basis. See the crate's documentation.
#[derive(Debug, Clone)]
pub struct BasisLu {
    pub(crate) m: usize,
    pub(crate) opts: Options,
    pub(crate) info: FactorInfo,
    // the basis, by slots and by rows
    pub(crate) bcol: Lines,
    pub(crate) brow: Lines,
    // rows are the names of the unknowns inside the factors: slot_of[r] is the slot whose pivot is in row r
    pub(crate) rank: usize,
    pub(crate) slot_of: Vec<u32>,
    pub(crate) row_of: Vec<u32>,
    pub(crate) lcol: Lines,
    pub(crate) lrow: Lines,
    /// Rows with entries in `lcol` (`lrow`), in pivot order.
    pub(crate) lcol_seq: Vec<u32>,
    pub(crate) lrow_seq: Vec<u32>,
    pub(crate) ucol: Lines,
    pub(crate) urow: Lines,
    pub(crate) diag: Vec<f64>,
    /// Pivot order of U, with `NONE` where a row has moved to the end.
    pub(crate) order: Vec<u32>,
    pub(crate) pos: Vec<u32>,
    pub(crate) eta_row: Vec<u32>,
    pub(crate) etas: Lines,
    pub(crate) stamp: u64,
    pub(crate) work: solve::Work,
}

impl BasisLu {
    /// Factors the basis made of the columns `basis` of (A, I): number n + i is the slack of row i.
    /// `cancel` is polled now and then; the call ends with `Error::Cancelled` when it returns true.
    pub fn factor(a: &ColMatrix, basis: &[usize], opts: Options, cancel: &dyn Fn() -> bool) -> Result<Self, Error> {
        let mut t = Ticker::new(cancel)?;
        if !(opts.tau > 0.0 && opts.tau <= 1.0) {
            return Err(Error::BadOption("tau must be in (0, 1]"));
        }
        if !(opts.rank_tol >= 0.0 && opts.rank_tol <= 0.1) {
            return Err(Error::BadOption("rank_tol must be in [0, 0.1]"));
        }
        if opts.max_entries == 0 {
            return Err(Error::BadOption("max_entries must be positive"));
        }
        let (m, n) = (a.m, a.n);
        if basis.len() != m {
            return Err(Error::Shape("the basis must have as many columns as the matrix has rows"));
        }
        let mut seen = HashSet::with_capacity(m);
        let mut entries = 0usize;
        for &j in basis {
            if j >= n + m {
                return Err(Error::IndexOutOfRange { index: j, limit: n + m });
            }
            if !seen.insert(j) {
                return Err(Error::RepeatedIndex { index: j });
            }
            let count = a.column(j).map_or(1, |(_, val)| val.iter().filter(|&&v| v != 0.0).count());
            entries = entries.saturating_add(count);
            t.tick(a.column(j).map_or(1, |c| c.1.len() + 1))?;
        }
        drop(seen);
        if entries > opts.max_entries {
            return Err(Error::TooLarge { size: entries, limit: opts.max_entries });
        }
        let mut bcol = Lines::with_capacity(m, entries);
        for &j in basis {
            match a.column(j) {
                Some((idx, val)) => bcol.add_line(idx.iter().copied().zip(val.iter().copied()).filter(|e| e.1 != 0.0)),
                None => bcol.add_line(std::iter::once(((j - n) as u32, 1.0))),
            }
            t.tick(bcol.len(bcol.lines() - 1) + 1)?;
        }
        Self::from_columns(m, bcol, opts, &mut t)
    }

    /// Factors the current basis afresh. After an error the old factors are still there. A rank below `size()` is no error: look at `rank()`.
    pub fn refactor(&mut self, cancel: &dyn Fn() -> bool) -> Result<(), Error> {
        let mut t = Ticker::new(cancel)?;
        *self = Self::from_columns(self.m, self.bcol.compact(), self.opts, &mut t)?;
        Ok(())
    }

    /// The number of rows.
    pub fn size(&self) -> usize {
        self.m
    }
    /// The rank found; less than `size()` if the basis is (numerically) singular.
    pub fn rank(&self) -> usize {
        self.rank
    }
    pub fn info(&self) -> FactorInfo {
        self.info
    }
    /// Updates made since the last factorisation.
    pub fn updates(&self) -> usize {
        self.eta_row.len()
    }
    /// Entries now stored in L, U and the row etas (the unit diagonal of L not counted).
    pub fn entries(&self) -> usize {
        self.lcol.live() + self.urow.live() + self.rank + self.etas.live()
    }
    /// Rows without a pivot, increasing.
    pub fn unpivoted_rows(&self) -> Vec<usize> {
        (0..self.m).filter(|&i| self.slot_of[i] == NONE).collect()
    }
    /// Slots without a pivot, increasing. If the rank is right and the pivots are no rounding noise, their columns depend on the others.
    pub fn dependent_slots(&self) -> Vec<usize> {
        (0..self.m).filter(|&p| self.row_of[p] == NONE).collect()
    }
    /// (slot, row) pairs: put the slack of the row into the slot to repair the basis. In exact arithmetic the result is
    /// nonsingular; here a pivot can be rounding noise, so factor the new basis and, if it is still singular, repair again.
    pub fn slack_repair(&self) -> Vec<(usize, usize)> {
        self.dependent_slots().into_iter().zip(self.unpivoted_rows()).collect()
    }

    /// A copy of the factors as plain lists.
    pub fn factors(&self) -> Factors {
        let live = || self.order.iter().copied().filter(|&r| r != NONE);
        let list = |l: &Lines, k: usize| l.iter(k).collect::<Vec<_>>();
        Factors {
            order: live().map(|r| (r, self.slot_of[r as usize])).collect(),
            l: self.lcol_seq.iter().map(|&r| (r, list(&self.lcol, r as usize))).collect(),
            etas: self.eta_row.iter().enumerate().map(|(k, &r)| (r, list(&self.etas, k))).collect(),
            u: live()
                .map(|r| {
                    let row = self.urow.iter(r as usize).map(|(s, v)| (self.slot_of[s as usize], v)).collect();
                    (r, self.diag[r as usize], row)
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One poll at the start, then one for each 2^17 units of work.
    #[test]
    fn polls_follow_the_work() {
        let n = std::cell::Cell::new(0);
        let count = || { n.set(n.get() + 1); false };
        let mut t = Ticker::new(&count).unwrap();
        (0..4 * 131_072).for_each(|_| t.tick(1).unwrap());
        assert_eq!(n.get(), 5);
        let stop = || n.get() == 5;
        assert_eq!(Ticker { cancel: &stop, left: 1 }.tick(1), Err(Error::Cancelled));
    }
}
