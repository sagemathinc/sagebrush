//! Measures with one value per row: DCG, NDCG, top-k accuracy, coverage error, label ranking loss and average precision.
use crate::num::{Dd, Mean};
use crate::sort::{key, run, sort};
use crate::{all, room, shape, usual, weighed, Error, Poll};

/// What tied scores mean.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ties {
    /// The mean over all orders of the tied columns.
    Average,
    /// The smaller column number comes first.
    First,
    /// The larger column number comes first.
    Last,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Rows {
    /// Weighted mean of the rows.
    pub mean: f64,
    pub rows: Vec<f64>,
}

fn rows(n: usize, weights: Option<&[f64]>, poll: &mut Poll, mut at: impl FnMut(usize, &mut Poll) -> Result<Dd, Error>) -> Result<Rows, Error> {
    let mut out = room(n)?;
    let mut m = Mean::default();
    for i in 0..n {
        let v = at(i, poll)?;
        out.push(v.0);
        let w = weights.map_or(1.0, |w| w[i]);
        if w > 0.0 {
            m.add(w, v);
        }
    }
    Ok(Rows { mean: m.get(), rows: out })
}

/// Columns in the order of falling value, ties by `last` or first column. The second number is the column or its complement.
fn order(v: &[f64], last: bool, out: &mut Vec<(u64, u64)>, poll: &mut Poll) -> Result<(), Error> {
    out.clear();
    for part in v.chunks(1 << 16) {
        let from = out.len();
        out.extend(part.iter().enumerate().map(|(j, &s)| {
            let j = (from + j) as u64;
            (key(s), if last { !j } else { j })
        }));
        poll.tick(part.len())?;
    }
    sort(out, poll)
}

/// Discounted sum of the gains in this order, `tied` columns sharing their mean gain.
fn discounted(gain: &[f64], order: &[(u64, u64)], discount: &[f64], last: bool, tied: bool, poll: &mut Poll) -> Result<Dd, Error> {
    let g = |j: u64| gain[if last { !j } else { j } as usize];
    let (mut sum, mut at) = (Dd::ZERO, 0);
    while at < discount.len() {
        let len = if tied { run(&order[at..], order[at].0, poll)? } else { 1 };
        if len == 1 {
            sum = sum.add(Dd::prod(g(order[at].1), discount[at]));
        } else {
            let mut all = Dd::ZERO;
            for part in order[at..at + len].chunks(1 << 16) {
                all = part.iter().fold(all, |s, o| s.plus(g(o.1)));
                poll.tick(part.len())?;
            }
            let d = discount[at..discount.len().min(at + len)].iter().fold(Dd::ZERO, |s, &d| s.plus(d));
            sum = sum.add(all.mul(d).div(Dd(len as f64, 0.0)));
        }
        at += len;
        poll.tick(len)?;
    }
    Ok(sum)
}

#[allow(clippy::too_many_arguments)]
fn gains(
    gain: &[f64],
    scores: &[f64],
    cols: usize,
    k: Option<usize>,
    ties: Ties,
    weights: Option<&[f64]>,
    normalize: bool,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Rows, Error> {
    let n = gain.len().checked_div(cols).ok_or(Error::Length)?;
    shape(n, cols, &[gain.len(), scores.len()], weights)?;
    if k == Some(0) {
        return Err(Error::K);
    }
    let poll = &mut Poll::new(cancel);
    all(gain, usual, Error::Relevance, poll)?;
    all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
    weighed(n, weights, poll)?;
    let mut discount = room(cols.min(k.unwrap_or(cols)))?;
    for r in 0..cols.min(k.unwrap_or(cols)) {
        discount.push(1.0 / (r as f64 + 2.0).log2());
        poll.tick(1)?;
    }
    let mut buffer = room(cols)?;
    let (last, tied) = (ties == Ties::Last, ties == Ties::Average);
    rows(n, weights, poll, |i, poll| {
        let g = &gain[i * cols..(i + 1) * cols];
        order(&scores[i * cols..(i + 1) * cols], last, &mut buffer, poll)?;
        let v = discounted(g, &buffer, &discount, last, tied, poll)?;
        if !normalize {
            return Ok(v);
        }
        order(g, false, &mut buffer, poll)?;
        let ideal = discounted(g, &buffer, &discount, false, false, poll)?;
        if ideal.0 == 0.0 {
            return Ok(Dd::ZERO);
        }
        let v = v.div(ideal);
        Ok(if v.0 >= 1.0 { Dd(1.0, 0.0) } else { v })
    })
}

/// Discounted cumulative gain of each row of relevances when its columns are ranked by the scores.
pub fn dcg(
    relevance: &[f64],
    scores: &[f64],
    cols: usize,
    k: Option<usize>,
    ties: Ties,
    weights: Option<&[f64]>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Rows, Error> {
    gains(relevance, scores, cols, k, ties, weights, false, cancel)
}

/// The same divided by the largest possible value, 0 when that is 0.
pub fn ndcg(
    relevance: &[f64],
    scores: &[f64],
    cols: usize,
    k: Option<usize>,
    ties: Ties,
    weights: Option<&[f64]>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Rows, Error> {
    gains(relevance, scores, cols, k, ties, weights, true, cancel)
}

/// Whether the score of the right class is among the `k` largest of its row.
pub fn top_k(
    y: &[usize],
    scores: &[f64],
    classes: usize,
    k: usize,
    ties: Ties,
    weights: Option<&[f64]>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Rows, Error> {
    if classes < 2 {
        return Err(Error::Classes);
    }
    shape(y.len(), classes, &[scores.len()], weights)?;
    if k == 0 {
        return Err(Error::K);
    }
    let poll = &mut Poll::new(cancel);
    all(y, |&c| c < classes, Error::Class, poll)?;
    all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
    weighed(y.len(), weights, poll)?;
    rows(y.len(), weights, poll, |i, poll| {
        let row = &scores[i * classes..(i + 1) * classes];
        poll.tick(classes)?;
        let s = row[y[i]];
        let above = row.iter().filter(|&&v| v > s).count();
        let same = |part: &[f64]| part.iter().filter(|&&v| v == s).count();
        let rank = match ties {
            Ties::Average => {
                let free = k.saturating_sub(above);
                let tied = same(row);
                return Ok(Dd(free.min(tied) as f64, 0.0).div(Dd(tied as f64, 0.0)));
            }
            Ties::First => above + same(&row[..y[i]]),
            Ties::Last => above + same(&row[y[i] + 1..]),
        };
        Ok(Dd(f64::from(u8::from(rank < k)), 0.0))
    })
}

fn labels(
    y: &[bool],
    scores: &[f64],
    cols: usize,
    weights: Option<&[f64]>,
    cancel: &mut dyn FnMut() -> bool,
    mut at: impl FnMut(&[bool], &[f64], &mut Poll) -> Result<Dd, Error>,
) -> Result<Rows, Error> {
    let n = y.len().checked_div(cols).ok_or(Error::Length)?;
    shape(n, cols, &[y.len(), scores.len()], weights)?;
    let poll = &mut Poll::new(cancel);
    all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
    weighed(n, weights, poll)?;
    rows(n, weights, poll, |i, poll| at(&y[i * cols..(i + 1) * cols], &scores[i * cols..(i + 1) * cols], poll))
}

/// How many columns must be taken, by falling score, to have all true ones.
pub fn coverage(y: &[bool], scores: &[f64], cols: usize, weights: Option<&[f64]>, cancel: &mut dyn FnMut() -> bool) -> Result<Rows, Error> {
    labels(y, scores, cols, weights, cancel, |y, s, poll| {
        poll.tick(y.len())?;
        let least = y.iter().zip(s).filter(|(y, _)| **y).map(|(_, &s)| s).reduce(f64::min);
        Ok(Dd(least.map_or(0, |m| s.iter().filter(|&&v| v >= m).count()) as f64, 0.0))
    })
}

/// Calls `f(true, false labels of this score, true, false labels of a score at least this)`; also returns the number of true labels.
fn levels(y: &[bool], s: &[f64], buffer: &mut Vec<(u64, u64)>, poll: &mut Poll, mut f: impl FnMut(u64, u64, u64, u64)) -> Result<(), Error> {
    buffer.clear();
    buffer.try_reserve(y.len()).map_err(|_| Error::Memory)?;
    order(s, false, buffer, poll)?;
    let (mut at, mut t, mut n) = (0, 0, 0);
    while at < buffer.len() {
        let len = run(&buffer[at..], buffer[at].0, poll)?;
        let mut hits = 0;
        for part in buffer[at..at + len].chunks(1 << 16) {
            hits += part.iter().filter(|o| y[o.1 as usize]).count() as u64;
            poll.tick(part.len())?;
        }
        t += hits;
        n += len as u64 - hits;
        f(hits, len as u64 - hits, t, n);
        at += len;
        poll.tick(len)?;
    }
    Ok(())
}

/// Share of the pairs of a true and a false column in which the false one has at least the score of the true one.
pub fn ranking_loss(y: &[bool], scores: &[f64], cols: usize, weights: Option<&[f64]>, cancel: &mut dyn FnMut() -> bool) -> Result<Rows, Error> {
    let mut buffer = Vec::new();
    labels(y, scores, cols, weights, cancel, |y, s, poll| {
        let (mut wrong, mut trues, mut falses) = (0u64, 0, 0);
        levels(y, s, &mut buffer, poll, |t, _, all_t, all_f| {
            wrong += t * all_f;
            (trues, falses) = (all_t, all_f);
        })?;
        let whole = |v: u64| Dd((v >> 32) as f64 * 2f64.powi(32), 0.0).plus((v & 0xffff_ffff) as f64);
        Ok(if trues * falses == 0 { Dd::ZERO } else { whole(wrong).div(whole(trues * falses)) })
    })
}

/// Mean over the true columns of the share of true ones among the columns with at least their score.
pub fn ranking_average_precision(
    y: &[bool],
    scores: &[f64],
    cols: usize,
    weights: Option<&[f64]>,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Rows, Error> {
    let mut buffer = Vec::new();
    labels(y, scores, cols, weights, cancel, |y, s, poll| {
        let (mut sum, mut trues, mut falses) = (Dd::ZERO, 0, 0);
        levels(y, s, &mut buffer, poll, |t, _, all_t, all_f| {
            if t > 0 {
                sum = sum.add(Dd::prod(t as f64, all_t as f64).div(Dd((all_t + all_f) as f64, 0.0)));
            }
            (trues, falses) = (all_t, all_f);
        })?;
        Ok(if trues == 0 || falses == 0 { Dd(1.0, 0.0) } else { sum.div(Dd(trues as f64, 0.0)) })
    })
}
