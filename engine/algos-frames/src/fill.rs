//! Filling the gaps of columns (engine/algo-frames-fill), for lib/_packs/frames_fill.py.
//!
//! A call has `columns` columns of `rows` rows, one after the other in memory, which share the index and the groups.
//! Numbers, after the kernel's own: rows, columns, the number of groups (0: one group), the limit (-1: none), then small
//! codes: direction (0 forward, 1 backward, 2 both), area (0 all, 1 inside, 2 outside), largest gap (0 none, 1 in rows,
//! 2 in units of the index), its size, what happens below and above the known rows (0 leave, 1 hold, 2 extrapolate) and
//! which of equal indexes counts (0 first, 1 last, 2 refuse them, 3 refuse them in a group with a missing row).

use algohost::*;
use fill::*;

/// The errors of the Python side, in its order; the others are its own mistakes.
fn code(e: FillError) -> i32 {
    match e {
        FillError::Cancelled => STOPPED,
        FillError::Memory => MEMORY,
        FillError::IndexNaN(_) => own(0),
        FillError::DuplicateIndex(_) => own(1),
        _ => HOST,
    }
}

fn reserve<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

/// Rows handled between two polls.
const STEP: usize = 1 << 18;

/// Append `f` of each of `from`, polling in between.
fn extend<T: Copy, U>(to: &mut Vec<U>, from: &[T], f: impl Fn(T) -> U) -> Result<(), i32> {
    for (i, part) in from.chunks(STEP).enumerate() {
        if i > 0 && stop() {
            return Err(STOPPED);
        }
        to.extend(part.iter().map(|&x| f(x)));
    }
    Ok(())
}

fn converted<T: Copy, U>(from: &[T], f: impl Fn(T) -> U) -> Result<Vec<U>, i32> {
    let mut v = reserve(from.len())?;
    extend(&mut v, from, f)?;
    Ok(v)
}

/// What the columns share, and how they are filled.
struct Shared {
    rows: usize,
    columns: usize,
    /// None: a row's place in its group
    index: Option<Vec<f64>>,
    codes: Option<Vec<i64>>,
    count: usize,
    rules: Rules,
}

impl Shared {
    /// From arrays `at` (the index) and `at + 1` (the groups' codes as uint32, 2^32 - 1 for no group).
    fn take(call: &mut Call, at: usize, x: [f64; 11]) -> Result<Shared, i32> {
        let [rows, columns, count, limit, direction, area, gap, size, below, above, duplicates] = x;
        let rows = rows as usize;
        let index = call.f64s_or_none(at)?;
        let codes = match call.u32s_or_none(at + 1)? {
            None => None,
            Some(v) => Some(converted(&v, |c| if c == u32::MAX { -1 } else { i64::from(c) })?),
        };
        let end = |x| match x as u32 {
            0 => End::Leave,
            1 => End::Hold,
            _ => End::Extrapolate,
        };
        let max_gap = match (gap as u32, &index) {
            (0, _) => None,
            (1, _) => Some(MaxGap::Rows(size as u64)),
            (_, Some(_)) => Some(MaxGap::SpanFloat(size)),
            // (a distance in rows is whole: at most `size` is at most its floor)
            _ => Some(MaxGap::Span(size as u64)),
        };
        let rules = Rules {
            limit: (limit >= 0.0).then_some(limit as u64),
            direction: match direction as u32 {
                0 => Direction::Forward,
                1 => Direction::Backward,
                _ => Direction::Both,
            },
            area: match area as u32 {
                0 => None,
                1 => Some(Area::Inside),
                _ => Some(Area::Outside),
            },
            max_gap,
            below: end(below),
            above: end(above),
            duplicates: match duplicates as u32 {
                0 => Duplicates::First,
                1 => Duplicates::Last,
                2 => Duplicates::Refuse,
                _ => Duplicates::RefuseIfMissing,
            },
        };
        Ok(Shared { rows, columns: columns as usize, index, codes, count: count as usize, rules })
    }

    /// `rows * columns`, if `len` is that.
    fn cells(&self, len: usize) -> Result<usize, i32> {
        self.rows.checked_mul(self.columns).filter(|&n| n == len).ok_or(HOST)
    }

    fn index(&self) -> Index<'_> {
        self.index.as_deref().map_or(Index::Position, Index::Float)
    }

    fn groups(&self) -> Option<Groups<'_>> {
        self.codes.as_ref().map(|codes| Groups { codes, count: self.count })
    }

    /// Give each column's missing rows to `f`, with the pack's cancel.  The pack asks at least once a column, which for short
    /// columns is far more often than the host has to be asked.
    fn each(&self, missing: &[u8], mut f: impl FnMut(usize, &[bool], &mut dyn FnMut() -> bool) -> Result<(), i32>) -> Result<(), i32> {
        if missing.is_empty() {
            return Ok(());
        }
        let mut column: Vec<bool> = reserve(self.rows)?;
        let (step, mut due) = (self.rows.min(1 << 15) + 64, 1 << 15);
        let mut cancel = || {
            due += step;
            due >= 1 << 15 && {
                due = 0;
                stop()
            }
        };
        for (c, m) in missing.chunks_exact(self.rows).enumerate() {
            column.clear();
            extend(&mut column, m, |x| x != 0)?;
            f(c * self.rows, &column, &mut cancel)?;
        }
        Ok(())
    }
}

/// For each row the row of its column that its value is copied from.  Arrays: missing (uint8), index, groups.  Its own
/// number: 0 previous, 1 next, 2 nearest and the lower of two as near, 3 nearest and the upper.  Result (uint32, a row for a
/// column): the rows' numbers, 2^32 - 1 for none.
pub const SOURCE: Kernel = Kernel {
    name: "fill-source",
    what: "Filling gaps",
    // For a column of L rows the pack takes at most 32 L + 8 (groups + 2), or in one pass 8 L + 16 groups (its SPEC.md,
    // section 6); the column's missing rows are a byte each, the groups' codes 8 bytes each
    // once converted; the result has 4 bytes a cell.
    need: |x, len| {
        let (&[_, rows, _, count, ..], &[cells, _, codes]) = (x, len) else { return Need::default() };
        let groups = 16.0 * (count + 2.0);
        Need {
            work: 33.0 * rows + groups + 8.0 * codes + 4.0 * cells,
            largest: (8.0 * rows).max(groups).max(4.0 * cells),
            results: 4.0 * cells,
        }
    },
    run: |call| {
        let [copy, x @ ..] = call.numbers::<12>()?;
        let copy = match copy as u32 {
            0 => Copying::Previous,
            1 => Copying::Next,
            2 => Copying::Nearest(Tie::Lower),
            _ => Copying::Nearest(Tie::Upper),
        };
        let missing = call.u8s(0)?;
        let s = Shared::take(call, 1, x)?;
        let mut out: Vec<u32> = reserve(s.cells(missing.len())?)?;
        s.each(&missing, |_, m, cancel| {
            let from = fill_source(m, s.index(), s.groups(), copy, &s.rules, cancel).map_err(code)?;
            extend(&mut out, &from, |r| r as u32) // (-1 becomes 2^32 - 1)
        })?;
        call.give(Array::U32(out), &[s.columns, s.rows])
    },
};

/// Linear interpolation, each value the double nearest the exact one.  Arrays: values (float64), missing (uint8), index,
/// groups.  Results (a row for a column): the values, NaN where one stays missing, and what each is: 0 known, 1 filled,
/// 2 missing (uint8).
pub const LINEAR: Kernel = Kernel {
    name: "fill-linear",
    what: "Linear interpolation of gaps",
    // As above: the pack's 8 bytes a row for its answer are of doubles here, with a byte for the state; both are then
    // copied to the results, 9 bytes a cell.
    need: |x, len| {
        let (&[rows, _, count, ..], &[cells, _, _, codes]) = (x, len) else { return Need::default() };
        let groups = 8.0 * (count + 2.0);
        Need {
            work: 34.0 * rows + groups + 8.0 * codes + 9.0 * cells,
            largest: (8.0 * cells).max(groups),
            results: 9.0 * cells,
        }
    },
    run: |call| {
        let x = call.numbers::<11>()?;
        let (values, missing) = (call.f64s(0)?, call.u8s(1)?);
        let s = Shared::take(call, 2, x)?;
        let n = s.cells(missing.len())?;
        if values.len() != n {
            return Err(HOST);
        }
        let (mut out, mut state): (Vec<f64>, Vec<u8>) = (reserve(n)?, reserve(n)?);
        s.each(&missing, |at, m, cancel| {
            let v = values.get(at..at + s.rows).ok_or(HOST)?;
            let got = fill_linear(Values::Float(v), Some(m), s.index(), s.groups(), &s.rules, cancel).map_err(code)?;
            extend(&mut out, &got.values, |y| y)?;
            extend(&mut state, &got.state, |s| match s {
                State::Known => 0,
                State::Filled => 1,
                State::Missing => 2,
            })
        })?;
        call.give(Array::F64(out), &[s.columns, s.rows])?;
        call.give(Array::U8(state), &[s.columns, s.rows])
    },
};
