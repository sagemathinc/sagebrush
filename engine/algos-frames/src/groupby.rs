//! Group numbers, and one value per group or per row (engine/algo-frames-groupby), for lib/_packs/frames_groupby.py.
//!
//! A column of integers comes and goes as float64, which is how NumPy's int64 is kept here: a result that no double
//! holds is an error.  A group number is an int32's bits (-1: in no group).

use algohost::*;
use sagebrush_groupby as gb;
use sagebrush_groupby::{Agg, AggOptions, Cells, Column, Cum, Data, GroupOptions, Grouping, Key, KeyColumn, Nulls, Order, RankMethod, Values};

fn code(e: gb::Error) -> i32 {
    use gb::Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        // (the Python file's: lengths, codes and group numbers that don't fit; it makes no products of levels)
        Length { .. } | BadCode { .. } | BadId { .. } | TooManyGroups { .. } => HOST,
        KeyCount => own(0),
        TooManyRows => own(1),
        BadProbability => own(2),
        Overflow { .. } => own(3),
    }
}

/// How many cells are converted between two polls.
const STEP: usize = 1 << 16;

fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

fn convert<A: Copy, B>(from: &[A], f: impl Fn(A) -> B) -> Result<Vec<B>, i32> {
    let mut to = room(from.len())?;
    for part in from.chunks(STEP) {
        if stop() {
            return Err(STOPPED);
        }
        to.extend(part.iter().map(|&x| f(x)));
    }
    Ok(to)
}

/// Integers as doubles, if they are doubles.
fn doubles(x: &[i64]) -> Result<Vec<f64>, i32> {
    let exact = std::cell::Cell::new(true);
    let to = convert(x, |v| {
        // (2^63 - 1 becomes 2^63, and that 2^63 - 1 again)
        if v as f64 as i64 != v || v == i64::MAX {
            exact.set(false);
        }
        v as f64
    })?;
    if exact.get() { Ok(to) } else { Err(own(4)) }
}

fn flags(call: &mut Call, i: usize) -> Result<Option<Vec<bool>>, i32> {
    call.u8s_or_none(i)?.map(|v| convert(&v, |b| b != 0)).transpose()
}

fn grouping(call: &mut Call, groups: f64) -> Result<Grouping, i32> {
    let ids = convert(&call.u32s(0)?, |g| g as i32)?;
    Grouping::from_ids(ids, groups as usize, &stop).map_err(code)
}

/// A value column of a call: float64, int64 (which comes as float64), or bool (as uint8).
enum Held {
    F64(Vec<f64>),
    I64(Vec<i64>),
    Bool(Vec<bool>),
}

/// The value column of arrays i and i + 1 (1 for a valid cell, or None if all are); `whole`: 1 for integers.
fn column(call: &mut Call, i: usize, whole: f64) -> Result<(Held, Option<Vec<bool>>), i32> {
    let held = match call.array(i) {
        Some(Array::F64(v)) if whole == 1.0 => Held::I64(convert(&v, |x| x as i64)?),
        Some(Array::F64(v)) => Held::F64(v),
        Some(Array::U8(v)) => Held::Bool(convert(&v, |b| b != 0)?),
        _ => return Err(HOST),
    };
    Ok((held, flags(call, i + 1)?))
}

fn values((held, valid): &(Held, Option<Vec<bool>>)) -> Values<'_> {
    let cells = match held {
        Held::F64(v) => Cells::F64(v),
        Held::I64(v) => Cells::I64(v),
        Held::Bool(v) => Cells::Bool(v),
    };
    Values { cells, valid: valid.as_deref() }
}

/// Two results: the cells, as a value column comes in, and 1 for each valid one.
fn give(call: &mut Call, c: Column) -> Result<(), i32> {
    let Column { data, valid } = c;
    let n = valid.len();
    let cells = match data {
        Data::F64(v) => Array::F64(v),
        Data::I64(v) => Array::F64(doubles(&v)?),
        Data::Bool(v) => Array::U8(convert(&v, u8::from)?),
    };
    call.give(cells, &[n])?;
    call.give(Array::U8(convert(&valid, u8::from)?), &[n])
}

/// What the arrays of a call with a value column become beside them: the group numbers (int32), the first row of each
/// group, and for each of `columns` the cells, 8 bytes at most (a bool's become int64), and a flag.
fn read(n: f64, groups: f64, columns: f64) -> f64 {
    4.0 * n + 4.0 * groups + columns * 10.0 * n
}

/// `give`: the cells and their flags in the crate's form, and again as results.
fn written(cells: f64) -> f64 {
    18.0 * cells
}

/// Numbers the groups of equal keys.  Arrays: the keys, float64, one after the other, and a flag for each of their cells (0:
/// missing) or None.  Numbers: the rows, the keys, 1 to number the groups in the order of their keys (0: of their first rows), 1 to
/// leave out the rows with a missing key (0: missing is a key, the last one).  A NaN is missing.  Results: the group of each
/// row, the first row of each group.
pub const GROUP: Kernel = Kernel {
    name: "group",
    what: "group numbers",
    // With G <= n groups.  Numbering one column: the numbers 4 n; the first rows 4 G in a list that doubles (old and new
    // together 12 n); a hash table of entries of 16 bytes in such a list (48 n), and its heads, 4 bytes, at most 4 G of them
    // (16 n), or in place of the table a direct one of 4 (2 n + 1024).  So 80 n.  Then for sorted groups 24 G to sort, as much for the
    // merges, and the positions 4 G: less, as the table is gone.  From the second key on, these stand beside it: the groups so far
    // (4 n + 8 G), their positions (4 G) and the numbers of this key's values (4 n + 8 G), 28 n.  The results are made from
    // 12 n, when all else is gone.
    need: |x, len| {
        let (&[n, keys, ..], &[_, valid]) = (x, len) else { return Need::default() };
        let beside = if keys > 1.0 { 28.0 * n } else { 0.0 };
        Need {
            work: valid + 80.0 * n + beside + 128.0 * keys + 16384.0,
            largest: (32.0 * n).max(valid).max(64.0 * keys).max(8192.0),
            results: 8.0 * n,
        }
    },
    run: |call| {
        let [n, keys, sorted, drop] = call.numbers()?;
        let (n, count) = (n as usize, keys as usize);
        let cells = call.f64s_or_none(0)?.unwrap_or_default();
        let valid = flags(call, 1)?;
        let mut keys = room(count)?;
        for at in (0..count).map(|k| k * n..(k + 1) * n) {
            let key = Key::F64(cells.get(at.clone()).ok_or(HOST)?);
            let valid = valid.as_ref().map(|v| v.get(at).ok_or(HOST)).transpose()?;
            keys.push(KeyColumn { key, valid });
        }
        let options = GroupOptions {
            order: if sorted == 1.0 { Order::Sorted } else { Order::First },
            nulls: if drop == 1.0 { Nulls::Drop } else { Nulls::Own },
            nan_is_null: true,
        };
        let g = gb::group(n, &keys, &options, &stop).map_err(code)?;
        let ids = convert(g.ids(), |g| g as u32)?;
        call.give(Array::U32(ids), &[n])?;
        let first = convert(g.rep(), |r| r)?;
        call.give(Array::U32(first), &[g.groups()])
    },
};

/// The rows of each group.  Array: the group of each row.  Number: the groups.  Results: where each group's rows start
/// (and the end), and the rows, group by group, ascending in each.
pub const ROWS: Kernel = Kernel {
    name: "rows",
    what: "the rows of each group",
    // (the offsets as usize and as uint32, and the rows)
    need: |x, len| {
        let (&[groups], &[n]) = (x, len) else { return Need::default() };
        Need {
            work: read(n, groups, 0.0) + 8.0 * (groups + 1.0) + 4.0 * n,
            largest: 4.0 * n.max(groups + 1.0),
            results: 4.0 * (groups + 1.0) + 4.0 * n,
        }
    },
    run: |call| {
        let [groups] = call.numbers()?;
        let g = grouping(call, groups)?;
        let r = gb::ragged(&g, &stop).map_err(code)?;
        drop(g);
        let starts = convert(&r.offsets, |o| o as u32)?;
        let (m, n) = (starts.len(), r.perm.len());
        call.give(Array::U32(starts), &[m])?;
        call.give(Array::U32(r.perm), &[n])
    },
};

const NTH_ROW: f64 = 13.0;
const MEDIAN: f64 = 16.0;
const NUNIQUE: f64 = 17.0;

/// Aggregate number `which` (the order of _AGGREGATES in the Python file) with its parameter.
fn aggregate(which: f64, p: f64) -> Result<Agg, i32> {
    Ok(match which as u32 {
        0 => Agg::Size,
        1 => Agg::Count,
        2 => Agg::Sum,
        3 => Agg::Prod,
        4 => Agg::Mean,
        5 => Agg::Var { ddof: p as u32 },
        6 => Agg::Sd { ddof: p as u32 },
        7 => Agg::Skew,
        8 => Agg::Min,
        9 => Agg::Max,
        10 => Agg::IdxMin,
        11 => Agg::IdxMax,
        12 => Agg::Nth(p as i64),
        13 => Agg::NthRow(p as i64),
        14 => Agg::Any,
        15 => Agg::All,
        16 => Agg::Median,
        17 => Agg::Nunique,
        18 => Agg::First,
        19 => Agg::Last,
        _ => return Err(HOST),
    })
}

/// The greatest memory a group takes in a pass, in bytes: the variance's (its centres 40, sums 48 and moments 88, and
/// the largest state of the centres' own pass, 48, is gone by then).
const STATE: f64 = 176.0;

/// One value per group.  Arrays: the group of each row, the values, their flags or None.  Numbers: the groups, the
/// aggregate (as above) and its parameter (ddof, or the position), 1 for a group with a missing cell to be missing, the
/// least number of valid cells, 1 if the values are integers.  Results: the values and their flags.
pub const AGGREGATE: Kernel = Kernel {
    name: "aggregate",
    what: "a value per group",
    // Beside `read` and `written`: the states; the valid cells group by group (8 n) and offsets (4 G) for the median;
    // the rows by group (4 n + 4 G) for the k-th row; for the distinct values two numberings as in GROUP, of which the first
    // leaves 4 n + 8 n.
    need: |x, len| {
        let (&[groups, which, ..], &[n, ..]) = (x, len) else { return Need::default() };
        let own = if which == MEDIAN {
            8.0 * n
        } else if which == NTH_ROW {
            4.0 * n
        } else if which == NUNIQUE {
            92.0 * n + 16384.0
        } else {
            0.0
        };
        Need {
            work: read(n, groups, 1.0) + written(groups) + STATE * groups + own + 8.0,
            largest: (88.0 * groups).max(8.0 * n).max(if which == NUNIQUE { 32.0 * n + 8192.0 } else { 0.0 }),
            results: 9.0 * groups,
        }
    },
    run: |call| {
        let [groups, which, p, propagate, min_count, whole] = call.numbers()?;
        let (agg, options) = (aggregate(which, p)?, AggOptions { propagate: propagate == 1.0, min_count: min_count as usize });
        let g = grouping(call, groups)?;
        let v = column(call, 1, whole)?;
        let c = gb::aggregate(&g, values(&v), agg, &options, &stop).map_err(code)?;
        drop((g, v));
        give(call, c)
    },
};

/// Quantiles by linear interpolation, from one sort.  Arrays: as for `aggregate`, and the probabilities.  Numbers: the
/// groups, and the last three of `aggregate`.  Result: a row for each probability, a column for each group (NaN: missing).
pub const QUANTILES: Kernel = Kernel {
    name: "quantiles",
    what: "quantiles per group",
    // (the cells and as much for the merges of their sort; a state, 8, and an offset; a column with its flags for each
    // probability, and all together as the result)
    need: |x, len| {
        let (&[groups, ..], &[n, _, _, p]) = (x, len) else { return Need::default() };
        Need {
            work: read(n, groups, 1.0) + 16.0 * n + 12.0 * groups + 17.0 * p * groups + 64.0 * p + 8.0,
            largest: (8.0 * n).max(8.0 * p * groups).max(8.0 * groups),
            results: 8.0 * p * groups,
        }
    },
    run: |call| {
        let [groups, propagate, min_count, whole] = call.numbers()?;
        let options = AggOptions { propagate: propagate == 1.0, min_count: min_count as usize };
        let g = grouping(call, groups)?;
        let v = column(call, 1, whole)?;
        let p = call.f64s(3)?;
        let columns = gb::quantiles(&g, values(&v), &p, &options, &stop).map_err(code)?;
        drop((g, v));
        let mut all = room(p.len() * groups as usize)?;
        for c in columns {
            let Data::F64(x) = c.data else { return Err(HOST) };
            for part in x.chunks(STEP) {
                if stop() {
                    return Err(STOPPED);
                }
                all.extend_from_slice(part);
            }
        }
        call.give(Array::F64(all), &[p.len(), groups as usize])
    },
};

/// The most frequent value of each group, the smallest of them.  Arrays and numbers: as for `quantiles`, without
/// probabilities.  Results: the values, their flags, how often each occurs.
pub const MODE: Kernel = Kernel {
    name: "mode",
    what: "modes per group",
    // (as for the quantiles; the best and its count, 16, the count again as the result)
    need: |x, len| {
        let (&[groups, ..], &[n, ..]) = (x, len) else { return Need::default() };
        Need {
            work: read(n, groups, 1.0) + written(groups) + 16.0 * n + 36.0 * groups + 8.0,
            largest: 8.0 * n.max(groups),
            results: 17.0 * groups,
        }
    },
    run: |call| {
        let [groups, propagate, min_count, whole] = call.numbers()?;
        let options = AggOptions { propagate: propagate == 1.0, min_count: min_count as usize };
        let g = grouping(call, groups)?;
        let v = column(call, 1, whole)?;
        let (c, counts) = gb::mode(&g, values(&v), &options, &stop).map_err(code)?;
        drop((g, v));
        give(call, c)?;
        let counts = doubles(&counts)?;
        call.give_f64s(counts)
    },
};

/// Covariance or correlation of two columns, over the rows where both cells are valid.  Arrays: the group of each row,
/// the first column and its flags, the second and its flags.  Numbers: the groups, 1 for the correlation, ddof, the last two but
/// one of `aggregate`, and for each column 1 if it is of integers.  Result: a value per group (NaN: missing).
pub const PAIRS: Kernel = Kernel {
    name: "pairs",
    what: "covariances per group",
    // (a flag for each row; the first column's moments, 88, beside the second's STATE, then the products, 16; the result
    // with its flags is made when the second's sums and centres, 88, are gone)
    need: |x, len| {
        let (&[groups, ..], &[n, ..]) = (x, len) else { return Need::default() };
        Need {
            work: read(n, groups, 2.0) + n + (88.0 + STATE) * groups + 18.0 * groups,
            largest: (88.0 * groups).max(8.0 * n),
            results: 8.0 * groups,
        }
    },
    run: |call| {
        let [groups, correlation, ddof, propagate, min_count, first, second] = call.numbers()?;
        let options = AggOptions { propagate: propagate == 1.0, min_count: min_count as usize };
        let g = grouping(call, groups)?;
        let (x, y) = (column(call, 1, first)?, column(call, 3, second)?);
        let c = if correlation == 1.0 {
            gb::correlation(&g, values(&x), values(&y), &options, &stop)
        } else {
            gb::covariance(&g, values(&x), values(&y), ddof as u32, &options, &stop)
        };
        match c.map_err(code)?.data {
            Data::F64(v) => call.give_f64s(v),
            _ => Err(HOST),
        }
    },
};

/// The ring of a shift holds at most this many earlier rows of a group (engine/algo-frames-groupby, `with_earlier`).
const RING: f64 = 8.0;

/// One value per row.  Arrays: the group of each row, the values (or None for the first), their flags or None.  Numbers:
/// the groups, which (the order of _RUNNING in the Python file), its parameter, 1 if the values are integers.  Results: the
/// values and their flags.
pub const RUNNING: Kernel = Kernel {
    name: "running",
    what: "running values per group",
    // Beside `read` and `written` (n cells): a state per group, the z-score's the largest (as for the variance, and the
    // deviation 8); for the shifts by at most 8 rows 4 bytes a row and 1, for longer ones the rows by group (4 n + 4 G); for
    // the ranks the cells with their rows (16 n), as much for the merges, twice the rank (8 n), and the offsets.
    need: |x, len| {
        let (&[groups, which, p, _], &[n, ..]) = (x, len) else { return Need::default() };
        let own = match which as u32 {
            6..=8 if p.abs() <= RING => (4.0 * p.abs() + 1.0) * groups + 4.0 * n + 4.0,
            6..=8 => 4.0 * n + 4.0 * groups + 4.0,
            10.. => 40.0 * n + 4.0 * groups + 4.0,
            _ => 0.0,
        };
        Need {
            work: read(n, groups, 1.0) + written(n) + (STATE + 8.0) * groups + own,
            largest: (88.0 * groups).max(16.0 * n),
            results: 9.0 * n,
        }
    },
    run: |call| {
        let [groups, which, p, whole] = call.numbers()?;
        let g = grouping(call, groups)?;
        if which == 0.0 {
            let c = gb::cumcount(&g, &stop).map_err(code)?;
            drop(g);
            return give(call, c);
        }
        let held = column(call, 1, whole)?;
        let v = values(&held);
        let options = AggOptions::default();
        let rank = |method| gb::rank(&g, v, method, p == 1.0, &stop);
        let c = match which as u32 {
            1 => gb::cumulative(&g, v, Cum::Sum, &stop),
            2 => gb::cumulative(&g, v, Cum::Prod, &stop),
            3 => gb::cumulative(&g, v, Cum::Min, &stop),
            4 => gb::cumulative(&g, v, Cum::Max, &stop),
            5 => gb::zscore(&g, v, p as u32, &options, &stop),
            6 => gb::shift(&g, v, p as i64, &stop),
            7 => gb::diff(&g, v, p as i64, &stop),
            8 => gb::pct_change(&g, v, p as i64, &stop),
            10 => rank(RankMethod::Average),
            11 => rank(RankMethod::Min),
            12 => rank(RankMethod::Max),
            13 => rank(RankMethod::Dense),
            14 => rank(RankMethod::Ordinal),
            _ => return Err(HOST),
        }
        .map_err(code)?;
        drop((g, held));
        give(call, c)
    },
};
