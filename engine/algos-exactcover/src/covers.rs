//! Exact covers (engine/algo-exactcover-exact-cover), for lib/sagebrush/exact_cover.py.
//!
//! A problem is its primary items 0..primary, its secondary items after them, and its options as two uint32 arrays: the items of
//! all options in a row, and for each option where its items end.

use algohost::*;
use exact_cover::{Cursor, Error, Kind, PageLimits, Problem};

const LARGE: i32 = own(0);
const REPEATED: i32 = own(1);
const RANGE: i32 = own(2);

fn code(e: Error) -> i32 {
    match e {
        Error::TooLarge => LARGE,
        Error::RepeatedItem { .. } => REPEATED,
        Error::ItemOutOfRange { .. } => RANGE,
        Error::Cancelled => STOPPED,
        Error::MemoryLimit { .. } | Error::Allocation => MEMORY,
        Error::CursorProblem | Error::CursorKind | Error::CursorStep { .. } => HOST,
    }
}

/// What the options as slices, the problem and one call on it take, in bytes: (all of it, the largest vector).  All is every
/// vector the call ever makes, as if none's room were used again: what is given back lies in pieces that the next, longer
/// vector may not fit into.  With items i, options o and entries e these are
/// - the slices 8 o; in `Problem::new` 4 i + 4 (i + 1) + 4 (o + 1) + 4 e + 4 e + 4 o + 4 o + 8 (e + 1) + 4 o;
/// - the links 16 (i + e + 1) + 12 (i + 1);
/// - the path and a cursor's copy of it 8 p, the replay's 8 p, the numbers of a count (p / 2 + 3 digits of 8 bytes, twice) and
///   its result 12 p, for p primary items.
///
/// The memory grows by the whole length of a vector that the piece at its end is too short for, so up to the largest one more
/// is left there.
fn problem_bytes(primary: f64, secondary: f64, options: f64, entries: f64) -> (f64, f64) {
    let whole = |x: f64| x.min(u32::MAX as f64);
    if Problem::memory_words(whole(primary) as u32, whole(secondary) as u32, options as u64, entries as u64).is_none() {
        return (0.0, 0.0); // (too large to number, which the call itself says)
    }
    let items = primary + secondary;
    let largest = (16.0 * (items + entries + 1.0)).max(8.0 * options);
    (36.0 * items + 24.0 * options + 32.0 * entries + 28.0 * primary + 256.0 + largest, largest)
}

/// The words a page needs so that any solution fits.
fn page_words(words: f64, primary: f64, options: f64) -> f64 {
    words.max(primary.min(options) + 1.0)
}

fn problem(call: &mut Call, primary: f64, secondary: f64) -> Result<Problem, i32> {
    let (ends, items) = (call.u32s(0)?, call.u32s(1)?);
    if primary + secondary >= u32::MAX as f64 {
        return Err(LARGE);
    }
    let mut options: Vec<&[u32]> = Vec::new();
    options.try_reserve_exact(ends.len()).map_err(|_| MEMORY)?;
    let mut start = 0;
    for &end in &ends {
        options.push(items.get(start..end as usize).ok_or(HOST)?);
        start = end as usize;
    }
    Problem::new(primary as u32, secondary as u32, &options, u64::MAX, &mut stop).map_err(code)
}

/// The next solutions.  Arrays: the ends, the items; to go on: the path and the two halves of the problem's hash that the call
/// before gave, or None.  Numbers: primary, secondary, how many solutions at most, how many words they may take, and whether
/// each is ascending (1) or in the order of the search (0).  Gives the solutions in a row, where each ends, the path to go on
/// from, and [whether there is more, the hash's halves].
pub const SOLUTIONS: Kernel = Kernel {
    name: "solutions",
    what: "the exact covers",
    need: |numbers, len| {
        let page = 4.0 * page_words(numbers[3], numbers[0], len[0]);
        let (work, largest) = problem_bytes(numbers[0], numbers[1], len[0], len[1]);
        // (the vectors of a page grow by doubling: at most twice the content at last, and as much again before that; then
        // the arrays given back, and at the end the most that one of all these leaves unused)
        Need { work: work + 8.0 * page + 65536.0, largest: largest.max(2.0 * page), results: page + 4.0 * numbers[0].min(len[0]) + 64.0 }
    },
    run: |call| {
        let [primary, secondary, most, words, ascending] = call.numbers()?;
        let (path, hash) = (call.u32s_or_none(2)?, call.u32s_or_none(3)?);
        let p = problem(call, primary, secondary)?;
        let from = match (path, hash.as_deref()) {
            (Some(path), Some(&[low, high])) => Some(Cursor { kind: Kind::Solutions, problem: u64::from(high) << 32 | u64::from(low), path }),
            (None, None) => None,
            _ => return Err(HOST),
        };
        let limits = PageLimits { solutions: most as u64, nodes: u64::MAX, words: page_words(words, primary, p.options() as f64) as u64 };
        let page = if ascending != 0.0 { p.solutions(from.as_ref(), &limits, &mut stop) } else { p.solutions_as_found(from.as_ref(), &limits, &mut stop) }.map_err(code)?;
        let (mut row, mut ends) = (Vec::new(), Vec::new());
        ends.try_reserve_exact(page.solutions.len()).map_err(|_| MEMORY)?;
        row.try_reserve_exact(page.solutions.iter().map(<[u32]>::len).sum()).map_err(|_| MEMORY)?;
        for s in page.solutions.iter() {
            row.extend_from_slice(s);
            ends.push(row.len() as u32);
        }
        drop(page.solutions);
        let (n, m) = (row.len(), ends.len());
        call.give(Array::U32(row), &[n])?;
        call.give(Array::U32(ends), &[m])?;
        let more = page.next.is_some();
        let (path, hash) = page.next.map_or((Vec::new(), 0), |c| (c.path, c.problem));
        let k = path.len();
        call.give(Array::U32(path), &[k])?;
        call.give(Array::U32(vec![u32::from(more), hash as u32, (hash >> 32) as u32]), &[3])
    },
};

/// How many solutions there are.  Arrays: the ends, the items.  Numbers: primary, secondary.  Gives the number's digits in base
/// 2^32, the least first.
pub const COUNT: Kernel = Kernel {
    name: "count",
    what: "the number of exact covers",
    need: |numbers, len| {
        let (work, largest) = problem_bytes(numbers[0], numbers[1], len[0], len[1]);
        Need { work: work + 65536.0, largest, results: 4.0 * numbers[0] + 64.0 }
    },
    run: |call| {
        let [primary, secondary] = call.numbers()?;
        let p = problem(call, primary, secondary)?;
        let page = p.count(None, u64::MAX, &mut stop).map_err(code)?;
        let mut digits: Vec<u32> = Vec::new();
        digits.try_reserve_exact(2 * page.count.limbs().len()).map_err(|_| MEMORY)?;
        digits.extend(page.count.limbs().iter().flat_map(|&x| [x as u32, (x >> 32) as u32]));
        let n = digits.len();
        call.give(Array::U32(digits), &[n])
    },
};
