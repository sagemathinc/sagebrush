//! Rolling minimum, maximum, median, quantile and rank over windows whose bounds never move back.
//! Definitions, error bounds, cost proofs and the mapping from pandas, R and MATLAB are in SPEC.md.
//! A missing result is NaN.

mod chunk;
mod interp;
mod windows;

pub use windows::{Closed, Windows};

use chunk::Chunk;
use std::collections::VecDeque;

/// Most rows a series may have.
pub const MAX_ROWS: usize = u32::MAX as usize - 1;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The cancel callback returned true.
    Cancelled,
    /// An allocation was refused.
    Memory,
    /// More than `MAX_ROWS` rows.
    TooLong,
    /// Two lengths that must agree do not.
    Length { expected: usize, found: usize },
    ZeroStep,
    /// A time width that is not positive.
    Width,
    TimesDecrease { row: usize },
    BoundsDecrease { result: usize },
    BoundOutside { result: usize },
    /// The quantile is NaN or outside [0, 1].
    Quantile,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory => write!(f, "out of memory"),
            Error::TooLong => write!(f, "more than {MAX_ROWS} rows"),
            Error::Length { expected, found } => write!(f, "lengths differ: {expected} and {found}"),
            Error::ZeroStep => write!(f, "step must be at least 1"),
            Error::Width => write!(f, "the width of a time window must be positive"),
            Error::TimesDecrease { row } => write!(f, "times decrease at row {row}"),
            Error::BoundsDecrease { result } => write!(f, "window bounds decrease at window {result}"),
            Error::BoundOutside { result } => write!(f, "window {result} ends outside the data"),
            Error::Quantile => write!(f, "the quantile must be in [0, 1]"),
        }
    }
}

impl std::error::Error for Error {}

/// What a missing value (NaN) does to a window that holds it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Missing {
    /// It is left out (pandas; MATLAB "omitnan").
    Omit,
    /// The result is missing (MATLAB "includenan").
    Propagate,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    /// The result is missing with fewer observations than this. 0 acts as 1.
    pub min_periods: usize,
    pub missing: Missing,
    /// Treat +inf and -inf as missing, as pandas does.
    pub infinite_is_missing: bool,
}

impl Default for Options {
    fn default() -> Options {
        Options { min_periods: 1, missing: Missing::Omit, infinite_is_missing: false }
    }
}

/// The value at position `h = q (m - 1)` among m sorted observations, between positions floor(h) and floor(h) + 1.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Interpolation {
    Linear,
    Lower,
    Higher,
    Midpoint,
    /// The nearer position; the even one when h is halfway.
    Nearest,
}

/// The rank that equal values share.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ties {
    Average,
    Min,
    Max,
}

/// Which value of the window is ranked.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RankOf {
    /// The window's last row (pandas, also for centred windows).
    Last,
    /// The row the result belongs to; missing when the window does not hold it.
    Row,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RankOptions {
    pub ties: Ties,
    pub ascending: bool,
    /// Divide by the number of observations.
    pub pct: bool,
    pub of: RankOf,
}

impl Default for RankOptions {
    fn default() -> RankOptions {
        RankOptions { ties: Ties::Average, ascending: true, pct: false, of: RankOf::Last }
    }
}

/// Counts work and asks the cancel callback: every `EVERY` steps, and no caller but the sort of one run
/// reports more than `EVERY` steps at once, so fewer than 2^14 steps pass between two questions.
struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: usize,
}

impl<'a> Poll<'a> {
    const EVERY: usize = 1 << 13;

    fn new(cancel: &'a mut dyn FnMut() -> bool) -> Result<Poll<'a>, Error> {
        if cancel() { Err(Error::Cancelled) } else { Ok(Poll { cancel, left: Self::EVERY }) }
    }

    #[inline]
    fn work(&mut self, n: usize) -> Result<(), Error> {
        if n < self.left {
            self.left -= n;
            return Ok(());
        }
        self.left = Self::EVERY;
        if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) }
    }
}

fn reserve<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    Ok(v)
}

fn sizes(n: usize, w: &Windows) -> Result<(), Error> {
    if n != w.rows() {
        return Err(Error::Length { expected: w.rows(), found: n });
    }
    if n > MAX_ROWS { Err(Error::TooLong) } else { Ok(()) }
}

fn is_missing(o: &Options) -> impl Fn(f64) -> bool {
    let inf = o.infinite_is_missing;
    move |v: f64| v.is_nan() || (inf && v.is_infinite())
}

/// Whether a window of `rows` rows with `seen` observations has a result.
fn enough(o: &Options, rows: usize, seen: usize) -> bool {
    seen >= o.min_periods.max(1) && (o.missing == Missing::Omit || seen == rows)
}

fn extreme(x: &[f64], w: &Windows, o: &Options, max: bool, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    sizes(x.len(), w)?;
    let mut poll = Poll::new(cancel)?;
    let missing = is_missing(o);
    let mut out = reserve(w.len())?;
    // Rows of the window that no later row beats, best first; the key is smaller for a better value.
    let mut wedge: VecDeque<(u64, u32)> = VecDeque::new();
    let (mut lo, mut hi, mut seen) = (0, 0, 0usize);
    for r in 0..w.len() {
        poll.work(1)?;
        let Some((s, e)) = w.bounds(r) else { break };
        for &v in &x[lo..s.min(hi).max(lo)] {
            poll.work(1)?;
            seen -= usize::from(!missing(v));
        }
        while wedge.front().is_some_and(|f| (f.1 as usize) < s) {
            poll.work(1)?;
            wedge.pop_front();
        }
        for i in hi.max(s)..e {
            poll.work(1)?;
            if missing(x[i]) {
                continue;
            }
            seen += 1;
            let k = if max { !chunk::key(x[i]) } else { chunk::key(x[i]) };
            while wedge.back().is_some_and(|b| b.0 >= k) {
                poll.work(1)?;
                wedge.pop_back();
            }
            if wedge.len() == wedge.capacity() {
                // moved by hand: growing in place may copy everything without a question
                let mut wider = VecDeque::new();
                wider.try_reserve_exact((2 * wedge.len()).max(64)).map_err(|_| Error::Memory)?;
                while let Some(f) = wedge.pop_front() {
                    poll.work(1)?;
                    wider.push_back(f);
                }
                wedge = wider;
            }
            wedge.push_back((k, i as u32));
        }
        (lo, hi) = (s, hi.max(e).max(s));
        out.push(match wedge.front() {
            Some(f) if enough(o, e - s, seen) => x[f.1 as usize],
            _ => f64::NAN,
        });
    }
    Ok(out)
}

/// The smallest observation of each window. -0 counts as smaller than +0.
pub fn rolling_min(x: &[f64], w: &Windows, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    extreme(x, w, o, false, cancel)
}

/// The largest observation of each window. +0 counts as larger than -0.
pub fn rolling_max(x: &[f64], w: &Windows, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    extreme(x, w, o, true, cancel)
}

/// Slide over all windows and evaluate those with enough observations.
fn each(x: &[f64], w: &Windows, o: &Options, ties: bool, cancel: &mut dyn FnMut() -> bool, eval: impl Fn(&Chunk, usize, usize, usize) -> f64) -> Result<Vec<f64>, Error> {
    sizes(x.len(), w)?;
    let mut poll = Poll::new(cancel)?;
    let missing = is_missing(o);
    let mut out = reserve(w.len())?;
    let mut set = Chunk::default();
    for r in 0..w.len() {
        poll.work(1)?;
        let Some((s, e)) = w.bounds(r) else { break };
        set.slide(x, s, e, &missing, ties, &mut poll)?;
        out.push(if enough(o, e - s, set.count()) { eval(&set, r, s, e) } else { f64::NAN });
    }
    Ok(out)
}

/// The median: the middle observation, or the correctly rounded mean of the middle two.
pub fn rolling_median(x: &[f64], w: &Windows, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    each(x, w, o, false, cancel, |set, _, _, _| {
        let last = set.count() - 1;
        let (a, b) = set.pair(last / 2, last % 2 == 1);
        if last % 2 == 1 { interp::midpoint(a, b) } else { a }
    })
}

/// The q-quantile of each window, 0 <= q <= 1.
pub fn rolling_quantile(x: &[f64], w: &Windows, q: f64, how: Interpolation, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    if !(0.0..=1.0).contains(&q) {
        return Err(Error::Quantile);
    }
    each(x, w, o, false, cancel, |set, _, _, _| {
        let h = q * (set.count() - 1) as f64;
        let i = h as usize;
        let f = h - i as f64;
        if f == 0.0 {
            return set.pair(i, false).0;
        }
        let one = |up: bool| set.pair(i + usize::from(up), false).0;
        match how {
            Interpolation::Lower => one(false),
            Interpolation::Higher => one(true),
            Interpolation::Nearest => one(f > 0.5 || (f == 0.5 && i % 2 == 1)),
            Interpolation::Midpoint => {
                let (a, b) = set.pair(i, true);
                interp::midpoint(a, b)
            }
            Interpolation::Linear => {
                let (a, b) = set.pair(i, true);
                interp::linear(a, b, f)
            }
        }
    })
}

/// The rank, from 1, of one value of each window among the window's observations.
pub fn rolling_rank(x: &[f64], w: &Windows, rank: &RankOptions, o: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, Error> {
    each(x, w, o, true, cancel, |set, r, s, e| {
        let row = match rank.of {
            RankOf::Last => e - 1,
            RankOf::Row => match w.row(r) {
                Some(i) if s <= i && i < e => i,
                _ => return f64::NAN,
            },
        };
        let Some((less, equal)) = set.less_equal(row) else { return f64::NAN };
        let before = if rank.ascending { less } else { set.count() - less - equal };
        let v = match rank.ties {
            Ties::Min => (before + 1) as f64,
            Ties::Max => (before + equal) as f64,
            Ties::Average => before as f64 + (equal + 1) as f64 * 0.5,
        };
        if rank.pct { v / set.count() as f64 } else { v }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 2^32 - 2 rows are accepted, one more is refused; no series is made, so this runs on any machine.
    #[test]
    fn row_limit() {
        let ask = |n| sizes(n, &Windows::expanding(n));
        assert_eq!(MAX_ROWS as u64, 4_294_967_294);
        assert_eq!((ask(MAX_ROWS), ask(MAX_ROWS + 1)), (Ok(()), Err(Error::TooLong)));
        assert_eq!(sizes(3, &Windows::expanding(2)), Err(Error::Length { expected: 2, found: 3 }));
    }
}
