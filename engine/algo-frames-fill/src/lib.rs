//! Filling gaps in ordered data: copy the previous, next or nearest known row, or interpolate linearly with one rounding.
//! SPEC.md has the definitions; the names below are its names.

mod exact;
mod linear;
mod names;
mod walk;

pub use linear::{fill_linear, fill_linear_int};
pub use names::{matlab_method, pandas_method, Method, Plan};

use exact::{nearer, Weights};
use std::cmp::Ordering;
use walk::{filled, validate, walk, Place, Poll, Sink};

/// What rows are measured by.
#[derive(Clone, Copy, Debug)]
pub enum Index<'a> {
    /// 0, 1, 2, ... inside each group
    Position,
    Int(&'a [i64]),
    Float(&'a [f64]),
}

/// Integer codes 0..count, one per row; negative: in no group.
#[derive(Clone, Copy, Debug)]
pub struct Groups<'a> {
    pub codes: &'a [i64],
    pub count: usize,
}

#[derive(Clone, Copy, Debug)]
pub enum Values<'a> {
    Float(&'a [f64]),
    Int(&'a [i64]),
}

impl<'a> Index<'a> {
    pub fn int(x: &'a [i64]) -> Index<'a> {
        Index::Int(x)
    }
    pub fn float(x: &'a [f64]) -> Index<'a> {
        Index::Float(x)
    }
}

impl<'a> Values<'a> {
    pub fn int(v: &'a [i64]) -> Values<'a> {
        Values::Int(v)
    }
    pub fn float(v: &'a [f64]) -> Values<'a> {
        Values::Float(v)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Direction {
    Forward,
    Backward,
    Both,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Area {
    Inside,
    Outside,
}

/// Longer gaps are left alone.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum MaxGap {
    /// in missing rows (zoo)
    Rows(u64),
    /// in units of the index, for Position and Int (MATLAB)
    Span(u64),
    SpanFloat(f64),
}

/// What happens beyond the known rows.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum End {
    Leave,
    Hold,
    /// linear only
    Extrapolate,
}

/// Which of several known rows with the same index counts for a missing row at that index.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Duplicates {
    First,
    Last,
    /// an error if two known rows of a group share an index
    Refuse,
    /// the same, but only in a group with a missing row (pandas slinear and zero)
    RefuseIfMissing,
}

/// Which side wins when both are equally near.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tie {
    Lower,
    Upper,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Copying {
    Previous,
    Next,
    Nearest(Tie),
}

/// Rounding of i64 results.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Round {
    Down,
    TowardZero,
    NearestEven,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Rules {
    pub limit: Option<u64>,
    pub direction: Direction,
    pub area: Option<Area>,
    pub max_gap: Option<MaxGap>,
    pub below: End,
    pub above: End,
    pub duplicates: Duplicates,
}

impl Rules {
    /// pandas `ffill`, zoo `na.locf`: with `Copying::Previous` and `Index::Position`.
    pub fn ffill() -> Rules {
        Rules { above: End::Hold, below: End::Leave, ..Rules::interpolate() }
    }
    /// pandas `bfill`: with `Copying::Next` and `Index::Position`.
    pub fn bfill() -> Rules {
        Rules { above: End::Leave, below: End::Hold, direction: Direction::Backward, ..Rules::interpolate() }
    }
    /// pandas `interpolate` with method linear, index, values or time.
    pub fn interpolate() -> Rules {
        Rules { limit: None, direction: Direction::Forward, area: None, max_gap: None, below: End::Hold, above: End::Hold, duplicates: Duplicates::Last }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State {
    Known,
    Filled,
    Missing,
}

/// Values where `state` is `Missing` are NaN (f64) or 0 (i64).
#[derive(Clone, PartialEq, Debug)]
pub struct Filled<T> {
    pub values: Vec<T>,
    pub state: Vec<State>,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum FillError {
    Length,
    IndexNaN(usize),
    GroupCode(usize),
    DuplicateIndex(usize),
    NotSorted(usize),
    MaxGap,
    Extrapolate,
    FloatIndex,
    /// a smooth or statistical method, which this kernel does not have
    OtherPack(String),
    UnknownMethod,
    Memory,
    Cancelled,
}

impl std::fmt::Display for FillError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FillError::Length => write!(f, "the arrays differ in length"),
            FillError::IndexNaN(r) => write!(f, "the index is missing in row {r}"),
            FillError::GroupCode(r) => write!(f, "the group code in row {r} is out of range"),
            FillError::DuplicateIndex(r) => write!(f, "the index of row {r} is repeated"),
            FillError::NotSorted(r) => write!(f, "a largest gap in index units needs a sorted index; row {r} is out of order"),
            FillError::MaxGap => write!(f, "the largest gap must be a nonnegative number of the index's type"),
            FillError::Extrapolate => write!(f, "only linear interpolation can extrapolate"),
            FillError::FloatIndex => write!(f, "integer interpolation needs an integer index"),
            FillError::OtherPack(m) => write!(f, "method {m} is not a gap fill of this kernel"),
            FillError::UnknownMethod => write!(f, "unknown method"),
            FillError::Memory => write!(f, "not enough memory"),
            FillError::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for FillError {}

struct Sources {
    out: Vec<i64>,
    copy: Copying,
}

impl Sink for Sources {
    #[inline]
    fn put(&mut self, row: usize, place: Place) {
        let from = match place {
            Place::At(r) => r,
            Place::Between { lo, hi, w } => {
                let low = match self.copy {
                    Copying::Previous => true,
                    Copying::Next => false,
                    Copying::Nearest(tie) => {
                        let o = match w {
                            Weights::Int { a, b } => b.cmp(&a),
                            Weights::Float { x0, x, x1 } => nearer(x0, x, x1),
                        };
                        o == Ordering::Less || (o == Ordering::Equal && tie == Tie::Lower)
                    }
                };
                if low {
                    lo
                } else {
                    hi
                }
            }
            Place::Line { .. } => return,
        };
        self.out[row] = from as i64;
    }
}

/// The commonest case, ffill and bfill, in one pass without sorting by group: the last known row met and the rows since.
fn carry(missing: &[bool], groups: Option<Groups>, limit: Option<u64>, back: bool, poll: &mut Poll) -> Result<Vec<i64>, FillError> {
    let n = missing.len();
    let limit = limit.unwrap_or(u64::MAX);
    let mut out = filled(n, -1i64, poll)?;
    let mut seen = filled(groups.map_or(1, |g| g.count), (-1i64, 0u64), poll)?;
    let mut one = (-1i64, 0u64);
    for i in 0..n {
        poll.tick()?;
        let r = if back { n - 1 - i } else { i };
        let last = match groups {
            None => &mut one,
            Some(g) => match usize::try_from(g.codes[r]) {
                Ok(c) => &mut seen[c],
                Err(_) => continue,
            },
        };
        let m = missing[r];
        *last = if m { (last.0, last.1 + 1) } else { (r as i64, 0) };
        out[r] = if last.1 <= limit { last.0 } else { -1 };
    }
    Ok(out)
}

/// For every row, the row its value comes from: itself if known, -1 if it stays missing. `cancel` returns true to stop.
pub fn fill_source(
    missing: &[bool], index: Index, groups: Option<Groups>, copy: Copying, rules: &Rules, cancel: &mut dyn FnMut() -> bool,
) -> Result<Vec<i64>, FillError> {
    let mut poll = Poll::new(cancel);
    let n = missing.len();
    if rules.below == End::Extrapolate || rules.above == End::Extrapolate {
        return Err(FillError::Extrapolate);
    }
    validate(n, index, groups, rules, &mut poll)?;
    if matches!(index, Index::Position) && rules.area.is_none() && rules.max_gap.is_none() {
        match (copy, rules.direction, rules.below, rules.above) {
            (Copying::Previous, Direction::Forward, _, End::Hold) => return carry(missing, groups, rules.limit, false, &mut poll),
            (Copying::Next, Direction::Backward, End::Hold, _) => return carry(missing, groups, rules.limit, true, &mut poll),
            _ => {}
        }
    }
    let mut s = Sources { out: filled(n, -1i64, &mut poll)?, copy };
    for (r, (o, m)) in s.out.iter_mut().zip(missing).enumerate() {
        poll.tick()?;
        if !m && groups.is_none_or(|g| g.codes[r] >= 0) {
            *o = r as i64;
        }
    }
    walk(n, |r| missing[r], index, groups, rules, &mut s, &mut poll)?;
    Ok(s.out)
}
