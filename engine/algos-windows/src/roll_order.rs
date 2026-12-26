//! Rolling minimum, maximum, median, quantile and rank (engine/algo-windows-roll-order), for lib/_packs/windows_roll_order.py.

use algohost::*;
use roll_order::*;

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::Memory => MEMORY,
        Error::TooLong => own(0),
        Error::Quantile => own(1),
        Error::ZeroStep => own(2),
        Error::Width => own(3),
        Error::TimesDecrease { .. } => own(4),
        Error::BoundsDecrease { .. } => own(5),
        Error::BoundOutside { .. } => own(6),
        Error::Length { .. } => HOST,
    }
}

fn closed(x: f64) -> Result<Closed, i32> {
    [Closed::Right, Closed::Left, Closed::Both, Closed::Neither].get(x as usize).copied().ok_or(HOST)
}

/// `from`, `at` numbers at a time, each group made into one of `out`, with a question to `stop` every 2^16 of them.
fn convert<A, B>(from: &[A], at: usize, one: impl Fn(&[A]) -> B) -> Result<Vec<B>, i32> {
    let mut out = Vec::new();
    out.try_reserve_exact(from.len() / at).map_err(|_| MEMORY)?;
    for part in from.chunks(at << 16) {
        if stop() {
            return Err(STOPPED);
        }
        out.extend(part.chunks_exact(at).map(&one));
    }
    Ok(out)
}

/// A statistic of each window of each series.  Arrays: the series, one after the other (float64); the windows' starts and
/// ends (uint32) if they are listed.  Numbers, in this order:
///   rows of a series; the number of series; results of a series; the most rows a window has;
///   the windows: 0 fixed(a = rows, b = step), 1 around(a = before, b = after), 2 expanding, 3 listed; a; b;
///   centred; closed (0 right, 1 left, 2 both, 3 neither);
///   least observations; 1 if a missing value makes its window missing; 1 if infinities are missing;
///   the statistic: 0 min, 1 max, 2 median, 3 quantile, 4 rank;
///   q, and how (0 linear, 1 lower, 2 higher, 3 midpoint, 4 nearest), or for a rank: ties (0 average, 1 min, 2 max), ascending;
///   pct.
/// Result: a row for each series.
pub const ROLL: Kernel = Kernel {
    name: "roll-order",
    what: "A rolling statistic",
    // The results of all series and once more those of one: 8 bytes each.  Listed windows: their starts and ends as
    // usize, 4 bytes each here.  With W the most rows of a window, a chunk has m = min(2 max(W, 32), rows) rows of 20
    // bytes (a place, a sorted pair), 16 to merge runs and 8 for ties; and 3/16 for the bitmap and its tree.  The wedge
    // of min and max holds at most min(W, rows) entries of 16 bytes in a buffer that doubles, the old one beside it: 48.
    // As windows get longer these buffers are given up one by one for longer ones, and one that doesn't fit into what
    // is free by then goes to the heap's end: twice the sum.
    need: |x, len| {
        let (&[rows, series, results, widest, kind, .., ], &[_, listed, _]) = (x, len) else { return Need::default() };
        let w = widest.min(rows).max(32.0);
        let m = (2.0 * w).min(rows.max(64.0));
        let buffers = 2.0 * (48.0 * w).max(44.5 * m) + 1024.0;
        let bounds = if kind == 3.0 { 8.0 * listed } else { 0.0 };
        Need {
            work: 8.0 * results * (series + 1.0) + bounds + buffers,
            largest: (8.0 * results * series).max(32.0 * w),
            results: 8.0 * results * series,
        }
    },
    run: |call| {
        let [rows, series, results, _, kind, a, b, center, ends, least, propagate, infinite, stat, first, second, pct] = call.numbers()?;
        let (rows, series, results) = (rows as usize, series as usize, results as usize);
        let x = call.f64s(0)?;
        if rows.checked_mul(series) != Some(x.len()) {
            return Err(HOST);
        }
        let windows = match kind as u32 {
            0 => Windows::fixed(rows, a as usize, center != 0.0, closed(ends)?, b as usize).map_err(code)?,
            1 => Windows::around(rows, a as usize, b as usize),
            2 => Windows::expanding(rows),
            3 => {
                let wide = |v: Vec<u32>| convert(&v, 1, |i| i[0] as usize);
                let (start, end) = (wide(call.u32s(1)?)?, wide(call.u32s(2)?)?);
                Windows::listed(rows, start, end, &mut stop).map_err(code)?
            }
            _ => return Err(HOST),
        };
        if windows.len() != results {
            return Err(HOST);
        }
        let options = Options {
            min_periods: least as usize,
            missing: if propagate != 0.0 { Missing::Propagate } else { Missing::Omit },
            infinite_is_missing: infinite != 0.0,
        };
        let how = match second as u32 {
            0 => Interpolation::Linear,
            1 => Interpolation::Lower,
            2 => Interpolation::Higher,
            3 => Interpolation::Midpoint,
            _ => Interpolation::Nearest,
        };
        let rank = RankOptions {
            ties: match first as u32 {
                0 => Ties::Average,
                1 => Ties::Min,
                _ => Ties::Max,
            },
            ascending: second != 0.0,
            pct: pct != 0.0,
            of: RankOf::Last,
        };
        let mut all: Vec<f64> = Vec::new();
        all.try_reserve_exact(results.checked_mul(series).ok_or(MEMORY)?).map_err(|_| MEMORY)?;
        for i in 0..series {
            // (each asks `stop` at its start, and then at least once in 2^14 steps)
            let one = &x[i * rows..(i + 1) * rows];
            let got = match stat as u32 {
                0 => rolling_min(one, &windows, &options, &mut stop),
                1 => rolling_max(one, &windows, &options, &mut stop),
                2 => rolling_median(one, &windows, &options, &mut stop),
                3 => rolling_quantile(one, &windows, first, how, &options, &mut stop),
                4 => rolling_rank(one, &windows, &rank, &options, &mut stop),
                _ => return Err(HOST),
            };
            all.extend(got.map_err(code)?);
        }
        call.give(Array::F64(all), &[series, results])
    },
};

/// The rows of windows of a length in time.  Array (uint32): the times and, last, the width, each an int64 as its low and
/// its high half.  Numbers: centred, closed as above.  Results: the windows' starts and ends.
pub const TIMES: Kernel = Kernel {
    name: "roll-times",
    what: "Windows of a length in time",
    // (the times as i64: 8 bytes; starts and ends as usize, 4 bytes each here, and once more as results)
    need: |_, len| {
        let &[halves] = len else { return Need::default() };
        let rows = halves / 2.0;
        Need { work: 24.0 * rows, largest: 8.0 * rows, results: 8.0 * rows }
    },
    run: |call| {
        let [center, ends] = call.numbers()?;
        let halves = call.u32s(0)?;
        let mut times = convert(&halves, 2, |h| (u64::from(h[1]) << 32 | u64::from(h[0])) as i64)?;
        drop(halves);
        let width = times.pop().ok_or(HOST)?;
        let windows = Windows::time(&times, width, center != 0.0, closed(ends)?, &mut stop).map_err(code)?;
        let n = times.len();
        drop(times);
        let (mut start, mut end) = (Vec::new(), Vec::new());
        start.try_reserve_exact(n).map_err(|_| MEMORY)?;
        end.try_reserve_exact(n).map_err(|_| MEMORY)?;
        for r in 0..n {
            if r % (1 << 16) == 0 && stop() {
                return Err(STOPPED);
            }
            let (s, e) = windows.bounds(r).ok_or(HOST)?;
            start.push(s as u32);
            end.push(e as u32);
        }
        call.give(Array::U32(start), &[n])?;
        call.give(Array::U32(end), &[n])
    },
};
