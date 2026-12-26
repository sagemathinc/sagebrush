//! Which rows each window holds. All kinds reduce to half-open row ranges `[start, end)` whose starts
//! and ends never decrease from one result to the next (SPEC.md, "Windows").

use crate::{Error, Poll};

/// Which ends of the interval belong to the window. For row counts the unmodified (`Right`) window has
/// `window` rows; `Both` has one more and `Neither` one fewer, as in pandas.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Closed {
    Right,
    Left,
    Both,
    Neither,
}

impl Closed {
    fn left(self) -> bool {
        matches!(self, Closed::Left | Closed::Both)
    }
    fn right(self) -> bool {
        matches!(self, Closed::Right | Closed::Both)
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Kind {
    /// `[i + 1 + ahead - size - open_left, i + 1 + ahead - open_right)`, i = result * step
    Offset { from: i128, to: i128, step: usize, results: usize },
    Expanding,
    Listed { start: Vec<usize>, end: Vec<usize> },
}

/// The windows of one series of `rows` rows.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Windows {
    rows: usize,
    kind: Kind,
}

impl Windows {
    /// pandas `rolling(window, center=, closed=, step=)` with an integer window.
    /// Result number r belongs to row `r * step`.
    pub fn fixed(rows: usize, window: usize, center: bool, closed: Closed, step: usize) -> Result<Windows, Error> {
        if step == 0 {
            return Err(Error::ZeroStep);
        }
        // pandas ends a window of 0 rows one row early: with Closed::Both it holds the row before.
        let ahead = match window {
            0 => -1,
            _ if center => (window - 1) as i128 / 2,
            _ => 0,
        };
        let from = 1 + ahead - window as i128 - i128::from(closed.left());
        let to = 1 + ahead - i128::from(!closed.right());
        Ok(Windows { rows, kind: Kind::Offset { from, to, step, results: rows.div_ceil(step) } })
    }

    /// The row itself with `before` rows before it and `after` rows after it, cut off at both ends
    /// (MATLAB `movmin(x, [kb kf])`).
    pub fn around(rows: usize, before: usize, after: usize) -> Windows {
        Windows { rows, kind: Kind::Offset { from: -(before as i128), to: after as i128 + 1, step: 1, results: rows } }
    }

    /// Row i sees rows 0..=i (pandas `expanding()`).
    pub fn expanding(rows: usize) -> Windows {
        Windows { rows, kind: Kind::Expanding }
    }

    /// Windows given by the caller: result r covers rows `start[r]..end[r]`; `start[r] >= end[r]` is an
    /// empty window. Both lists must be non-decreasing and at most `rows`.
    pub fn listed(rows: usize, start: Vec<usize>, end: Vec<usize>, cancel: &mut dyn FnMut() -> bool) -> Result<Windows, Error> {
        if start.len() != end.len() {
            return Err(Error::Length { expected: start.len(), found: end.len() });
        }
        let mut poll = Poll::new(cancel)?;
        let (mut s0, mut e0) = (0, 0);
        for (r, (&s, &e)) in start.iter().zip(&end).enumerate() {
            poll.work(1)?;
            if s > rows || e > rows {
                return Err(Error::BoundOutside { result: r });
            }
            if s < s0 || e < e0 {
                return Err(Error::BoundsDecrease { result: r });
            }
            (s0, e0) = (s, e);
        }
        Ok(Windows { rows, kind: Kind::Listed { start, end } })
    }

    /// Windows of a length in time (pandas `rolling("5s", center=, closed=)`), times in any one integer
    /// unit, non-decreasing. Not centred: rows up to and including row i, or only earlier times when the
    /// right end is open. Centred: every row within half a width, compared exactly also for odd widths.
    pub fn time(times: &[i64], width: i64, center: bool, closed: Closed, cancel: &mut dyn FnMut() -> bool) -> Result<Windows, Error> {
        if width <= 0 {
            return Err(Error::Width);
        }
        let n = times.len();
        let mut poll = Poll::new(cancel)?;
        for (i, p) in times.windows(2).enumerate() {
            poll.work(1)?;
            if p[1] < p[0] {
                return Err(Error::TimesDecrease { row: i + 1 });
            }
        }
        let (mut start, mut end) = (crate::reserve(n)?, crate::reserve(n)?);
        // Twice the distances, so that half an odd width stays an integer.
        let w = i128::from(width);
        let (back, ahead) = if center { (w, w) } else { (2 * w, 0) };
        let (mut s, mut e) = (0usize, 0usize);
        for (i, &t) in times.iter().enumerate() {
            poll.work(1)?;
            let twice = |j: usize| 2 * (i128::from(times[j]) - i128::from(t));
            // ends by the first row past the right end; each pointer only moves forward
            while s < n && (if closed.left() { twice(s) < -back } else { twice(s) <= -back }) {
                s += 1;
                poll.work(1)?;
            }
            if !center && closed.right() {
                e = i + 1;
            } else {
                while e < n && (if closed.right() { twice(e) <= ahead } else { twice(e) < ahead }) {
                    e += 1;
                    poll.work(1)?;
                }
            }
            start.push(s);
            end.push(e);
        }
        Ok(Windows { rows: n, kind: Kind::Listed { start, end } })
    }

    /// Rows of the series.
    pub fn rows(&self) -> usize {
        self.rows
    }

    /// Number of results.
    pub fn len(&self) -> usize {
        match &self.kind {
            Kind::Offset { results, .. } => *results,
            Kind::Expanding => self.rows,
            Kind::Listed { start, .. } => start.len(),
        }
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// The row that result r belongs to. For listed windows this is r itself.
    pub fn row(&self, r: usize) -> Option<usize> {
        let step = if let Kind::Offset { step, .. } = self.kind { step } else { 1 };
        if r < self.len() { r.checked_mul(step) } else { None }
    }

    /// `(start, end)` of result r, `start <= end <= rows`; `None` past the last result.
    pub fn bounds(&self, r: usize) -> Option<(usize, usize)> {
        if r >= self.len() {
            return None;
        }
        let (s, e) = match &self.kind {
            Kind::Offset { from, to, step, .. } => {
                let i = r as i128 * *step as i128;
                let cut = |v: i128| v.clamp(0, self.rows as i128) as usize;
                (cut(i + from), cut(i + to))
            }
            Kind::Expanding => (0, r + 1),
            Kind::Listed { start, end } => (start[r], end[r]),
        };
        Some((s, e.max(s)))
    }
}
