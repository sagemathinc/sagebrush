//! Window bounds: row k of the result is computed from the input rows start[k] .. end[k] (end excluded).
use crate::{Error, Poll};

/// Which ends of the interval belong to the window. The default of pandas is `Right`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Closed {
    Right,
    Left,
    Both,
    Neither,
}

/// start[k] >= end[k] is an empty window.
#[derive(Clone, Debug, PartialEq, Eq, Default)]
pub struct Bounds {
    pub start: Vec<usize>,
    pub end: Vec<usize>,
}

fn room(rows: usize) -> Result<Bounds, Error> {
    let (mut start, mut end) = (Vec::new(), Vec::new());
    start.try_reserve_exact(rows).map_err(|_| Error::Memory)?;
    end.try_reserve_exact(rows).map_err(|_| Error::Memory)?;
    Ok(Bounds { start, end })
}
/// The number of rows 0, step, 2 step, ... below n
fn rows(n: usize, step: usize) -> Result<usize, Error> {
    if step == 0 {
        return Err(Error::Step);
    }
    Ok(n.div_ceil(step))
}

impl Bounds {
    /// Windows at rows i = 0, step, 2 step, ...: input rows i+first ..= i+last, cut to 0..n.
    fn relative(n: usize, first: i128, last: i128, step: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Bounds, Error> {
        let m = rows(n, step)?;
        let mut b = room(m)?;
        let mut poll = Poll::new(cancel, u64::MAX);
        let cut = |v: i128| v.clamp(0, n as i128) as usize;
        for i in (0..n).step_by(step) {
            poll.work(1)?;
            let (s, e) = (cut(i as i128 + first), cut(i as i128 + last + 1));
            b.start.push(s.min(e));
            b.end.push(e);
        }
        Ok(b)
    }

    /// pandas rolling(window, center=, closed=, step=) with an integer window.
    pub fn fixed(n: usize, window: usize, center: bool, closed: Closed, step: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Bounds, Error> {
        let w = window as i128;
        let last = if center { (w - 1).div_euclid(2).max(0) } else { 0 };
        let first = last - w + 1;
        let (a, b) = match closed {
            Closed::Right => (0, 0),
            Closed::Left => (1, 1),
            Closed::Both => (1, 0),
            Closed::Neither => (0, 1),
        };
        // (pandas' answer for the empty interval with both ends: the row before)
        let shift = (window == 0 && closed == Closed::Both) as i128;
        Bounds::relative(n, first - a - shift, last - b - shift, step, cancel)
    }

    /// The current row, `before` rows before it and `after` rows after it (MATLAB's [kb kf]).
    pub fn around(n: usize, before: usize, after: usize, step: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Bounds, Error> {
        Bounds::relative(n, -(before as i128), after as i128, step, cancel)
    }

    /// pandas expanding(): row i sees rows 0..=i.
    pub fn expanding(n: usize, step: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Bounds, Error> {
        Bounds::around(n, n, 0, step, cancel)
    }

    /// pandas rolling("3s") on a sorted index: `times` in any integer unit, nondecreasing or nonincreasing, `span` > 0 in
    /// the same unit. Without `center` row i sees the times in (t_i - span, t_i], but no row after i (it matters for equal
    /// times); with it those in (t_i - span/2, t_i + span/2]; the ends by `closed`.
    pub fn time(times: &[i64], span: i64, center: bool, closed: Closed, step: usize, cancel: &mut dyn FnMut() -> bool) -> Result<Bounds, Error> {
        if span <= 0 {
            return Err(Error::Span);
        }
        let n = times.len();
        let m = rows(n, step)?;
        let mut b = room(m)?;
        let mut poll = Poll::new(cancel, u64::MAX);
        let falling = matches!((times.first(), times.last()), (Some(a), Some(z)) if z < a);
        // (doubled, so that half a span is an integer)
        let t = |i: usize| 2 * if falling { -(times[i] as i128) } else { times[i] as i128 };
        for i in 1..n {
            poll.work(1)?;
            if t(i) < t(i - 1) {
                return Err(Error::NotMonotone { row: i });
            }
        }
        let (back, ahead) = if center { (span as i128, span as i128) } else { (2 * span as i128, 0) };
        let with_first = matches!(closed, Closed::Left | Closed::Both);
        let with_last = matches!(closed, Closed::Right | Closed::Both);
        let (mut s, mut e) = (0, 0);
        for i in (0..n).step_by(step) {
            let (lo, hi) = (t(i) - back, t(i) + ahead);
            while s < n && (t(s) < lo || (t(s) == lo && !with_first)) {
                poll.work(1)?;
                s += 1;
            }
            while e < n && (t(e) < hi || (t(e) == hi && with_last)) && (center || e <= i) {
                poll.work(1)?;
                e += 1;
            }
            poll.work(1)?;
            b.start.push(s.min(e));
            b.end.push(e);
        }
        Ok(b)
    }

    /// groupby().rolling(): the rows of the groups one after the other. Each item is a group's number of input rows and the
    /// bounds inside that group.
    pub fn grouped(groups: &[(usize, Bounds)]) -> Result<Bounds, Error> {
        let mut total = 0usize;
        for (_, g) in groups {
            if g.start.len() != g.end.len() {
                return Err(Error::Length);
            }
            total = total.checked_add(g.end.len()).ok_or(Error::TooLong)?;
        }
        let mut b = room(total)?;
        let mut base = 0usize;
        for (n, g) in groups {
            let next = base.checked_add(*n).ok_or(Error::TooLong)?;
            for (&s, &e) in g.start.iter().zip(&g.end) {
                if e > *n {
                    return Err(Error::Bounds { row: b.end.len() });
                }
                b.start.push(base + s.min(e));
                b.end.push(base + e);
            }
            base = next;
        }
        Ok(b)
    }
}
