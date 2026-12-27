//! Rolling and expanding moments (engine/algo-windows-roll-moments), for lib/_packs/windows_roll_moments.py.

use algohost::*;
use roll_moments::{Bounds, Closed, Error, Infinite, Missing, Options, PairStat, Stat, WeightedStat};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::Bounds { .. } => own(0),
        Error::NotMonotone { .. } => own(1),
        Error::Weight { .. } => own(2),
        Error::TooLong => own(3),
        // (`Work` is the caller's own limit, and no call here sets one)
        Error::Length | Error::Step | Error::Span | Error::Work => HOST,
    }
}

fn closed(x: f64) -> Result<Closed, i32> {
    use Closed::*;
    [Right, Left, Both, Neither].get(x as usize).copied().ok_or(HOST)
}

fn options(min_periods: f64, min_rows: f64, nan: f64, inf: f64, single: f64) -> Options {
    Options {
        min_rows: min_rows as usize,
        missing: if nan != 0.0 { Missing::Propagate } else { Missing::Skip },
        infinite: if inf != 0.0 { Infinite::Propagate } else { Infinite::AsMissing },
        single_is_zero: single != 0.0,
        ..Options::new(min_periods as usize)
    }
}

/// How the windows of ROLL are given
const ARRAYS: f64 = 0.0;
const FIXED: f64 = 1.0;

/// A statistic of windows of rows, for each column.  Arrays: the columns one after the other; for a covariance (8) or a
/// correlation (9) the second column, else None; the windows' first rows and the rows after their last (uint32), or None.
/// Numbers: rows; columns; the windows: 0 as given, 1 the last p rows with the ends of `closed` (0 right, 1 left, 2 both,
/// 3 neither), around the row if `center`, 2 p rows before and q after it; p; q; center; closed; step; the statistic (0 count, 1 sum, 2 mean,
/// 3 var, 4 std, 5 sem, 6 skewness, 7 kurtosis); ddof, or for 6 and 7 whether the unbiased form; the least number of values, and
/// of rows; whether a NaN, and an infinity, counts; whether the spread of one value is 0; the most rows in a window, if they are
/// given.  Result: a row for each column.
pub const ROLL: Kernel = Kernel {
    name: "roll-moments",
    what: "A moving statistic",
    // n rows, m windows, c columns, k power sums; on wasm32 a usize has 4 bytes.
    // The bounds: 8 m (given ones are copied to usize).  The results: 8 m c, and one column's beside them if there are several.
    // Where a value isn't finite: the values left, 8 n a column (two for a pair), and the counts, 16 (n + 1).  The sums over the
    // front of a window: at most 24 k bytes for each of its values and one more, three times while the list grows (the old one,
    // less than what is wanted, and the new one, less than twice that).
    // A window that always begins at row 0 has only one front, made for the first window that is computed: that one holds
    // the least number of values, and at most a step and the q rows ahead more.
    need: |x, len| {
        let (&[n, c, how, p, q, _, _, step, stat, ddof, least, least_rows, _, _, _, longest], &[_, pair, given, _]) = (x, len) else { return Need::default() };
        let m = if how == ARRAYS { given } else { (n / step).ceil() };
        let rows = if how == ARRAYS {
            longest
        } else if how == FIXED {
            p + 1.0
        } else if p + 1.0 >= n {
            q + step + least.max(least_rows).max(ddof + 1.0).max(4.0)
        } else {
            p + q + 1.0
        }
        .min(n)
            + 1.0;
        let k = [1.0, 1.0, 1.0, 2.0, 2.0, 2.0, 3.0, 4.0, 5.0, 5.0].get(stat as usize).copied().unwrap_or(5.0);
        let (values, counts, front) = (8.0 * (n + pair), 16.0 * (n + 1.0), 24.0 * k * rows);
        let one = if c > 1.0 { 8.0 * m } else { 0.0 };
        Need {
            work: 8.0 * m + 8.0 * m * c + one + values + counts + 3.0 * front,
            largest: (8.0 * m * c).max(counts).max(2.0 * front),
            results: 8.0 * m * c,
        }
    },
    run: |call| {
        let [n, columns, how, p, q, center, ends, step, stat, ddof, least, least_rows, nan, inf, single, _] = call.numbers()?;
        let (n, columns, step) = (n as usize, columns as usize, step as usize);
        let (x, y) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let list = |v: Vec<u32>| v.into_iter().map(|i| i as usize).collect::<Vec<_>>();
        let bounds = if how == ARRAYS {
            Bounds { start: list(call.u32s(2)?), end: list(call.u32s(3)?) }
        } else if how == FIXED {
            Bounds::fixed(n, p as usize, center != 0.0, closed(ends)?, step, &mut stop).map_err(code)?
        } else {
            Bounds::around(n, p as usize, q as usize, step, &mut stop).map_err(code)?
        };
        let (Bounds { start, end }, o) = (&bounds, options(least, least_rows, nan, inf, single));
        let (m, ddof, unbiased) = (start.len(), ddof as usize, ddof != 0.0);
        if x.len() != n * columns {
            return Err(HOST);
        }
        let pair = match stat as usize {
            8 => Some(PairStat::Cov { ddof }),
            9 => Some(PairStat::Corr),
            _ => None,
        };
        if let Some(pair) = pair {
            let r = roll_moments::rolling_pair(&x, &y.ok_or(HOST)?, start, end, pair, &o, &mut stop).map_err(code)?;
            return call.give(Array::F64(r), &[1, m]);
        }
        let stat = match stat as usize {
            0 => Stat::Count,
            1 => Stat::Sum,
            2 => Stat::Mean,
            3 => Stat::Var { ddof },
            4 => Stat::Std { ddof },
            5 => Stat::Sem { ddof },
            6 => Stat::Skew { unbiased },
            7 => Stat::Kurt { unbiased },
            _ => return Err(HOST),
        };
        if columns == 1 {
            let r = roll_moments::rolling(&x, start, end, stat, &o, &mut stop).map_err(code)?;
            return call.give(Array::F64(r), &[1, m]);
        }
        let mut all = Vec::new();
        all.try_reserve_exact(m * columns).map_err(|_| MEMORY)?;
        for k in 0..columns {
            all.extend_from_slice(&roll_moments::rolling(&x[k * n..(k + 1) * n], start, end, stat, &o, &mut stop).map_err(code)?);
        }
        call.give(Array::F64(all), &[columns, m])
    },
};

/// int64s that came as pairs of uint32, the lower half first
fn i64s(halves: Vec<u32>) -> Vec<i64> {
    halves.chunks_exact(2).map(|h| (h[0] as u64 | (h[1] as u64) << 32) as i64).collect()
}

/// Windows by time.  Arrays (uint32): the times, sorted within each group, and the span, both int64 as pairs of halves; the
/// groups' numbers of rows, or None.  Numbers: center, closed as above, step.  Results: the windows' first rows and the rows after
/// their last.
pub const TIMES: Kernel = Kernel {
    name: "roll-moments-times",
    what: "The windows of a moving statistic",
    // (len: two numbers a row.  The times, 8 bytes a row; at most a window a row: a group's bounds, 8, and the results, 8)
    need: |_, len| {
        let &[halves, ..] = len else { return Need::default() };
        Need { work: 12.0 * halves, largest: 4.0 * halves, results: 4.0 * halves }
    },
    run: |call| {
        let [center, ends, step] = call.numbers()?;
        let (times, span) = (i64s(call.u32s(0)?), i64s(call.u32s(1)?));
        let groups = call.u32s_or_none(2)?.unwrap_or_else(|| vec![times.len() as u32]);
        let &[span] = span.as_slice() else { return Err(HOST) };
        let (ends, step) = (closed(ends)?, step as usize);
        if step == 0 || groups.iter().map(|&g| g as u64).sum::<u64>() != times.len() as u64 {
            return Err(HOST);
        }
        let windows = groups.iter().map(|&g| (g as usize).div_ceil(step)).sum();
        let (mut start, mut end) = (Vec::new(), Vec::new());
        start.try_reserve_exact(windows).map_err(|_| MEMORY)?;
        end.try_reserve_exact(windows).map_err(|_| MEMORY)?;
        let mut from = 0usize;
        for g in groups {
            let to = from + g as usize;
            let b = Bounds::time(&times[from..to], span, center != 0.0, ends, step, &mut stop).map_err(code)?;
            start.extend(b.start.iter().map(|&s| (from + s) as u32));
            end.extend(b.end.iter().map(|&e| (from + e) as u32));
            from = to;
        }
        call.give(Array::U32(start), &[windows])?;
        call.give(Array::U32(end), &[windows])
    },
};

/// A weighted statistic: weights[j] belongs to row i - before + j.  Arrays: the column, the weights.  Numbers: before; step; the
/// statistic (1 sum, 2 mean, 3 var, 4 std); ddof; the least number of values, and of rows; whether a NaN, and an infinity,
/// counts; whether the spread of one value is 0.  Result: a number for each row 0, step, 2 step ...
pub const WEIGHTED: Kernel = Kernel {
    name: "roll-moments-weighted",
    what: "A weighted moving statistic",
    // (each window is read where it is: only the results are made)
    need: |x, len| {
        let (&[_, step, ..], &[n, _]) = (x, len) else { return Need::default() };
        let results = 8.0 * (n / step).ceil();
        Need { work: results, largest: results, results }
    },
    run: |call| {
        let [before, step, stat, ddof, least, least_rows, nan, inf, single] = call.numbers()?;
        let (x, weights, ddof) = (call.f64s(0)?, call.f64s(1)?, ddof as usize);
        let stat = match stat as usize {
            1 => WeightedStat::Sum,
            2 => WeightedStat::Mean,
            3 => WeightedStat::Var { ddof },
            4 => WeightedStat::Std { ddof },
            _ => return Err(HOST),
        };
        let o = options(least, least_rows, nan, inf, single);
        call.give_f64s(roll_moments::weighted(&x, &weights, before as usize, step as usize, stat, &o, &mut stop).map_err(code)?)
    },
};
