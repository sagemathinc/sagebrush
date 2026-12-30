//! One ranking of positive and negative points: curves and areas.
use crate::num::{ratio, Dd};
use crate::sort::{key, run, score, sort, Record};
use crate::{all, room, shape, weighed, Error, Poll};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Defined,
    OnlyPositives,
    OnlyNegatives,
}

/// A value and whether both classes were there.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Score {
    pub value: f64,
    pub status: Status,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PartialAuc {
    /// Area under the curve up to the given false positive rate.
    pub area: f64,
    /// 1/2 for chance, 1 for the largest possible area.
    pub standardized: f64,
    pub status: Status,
}

/// Points of a curve. ROC: x = false positive rate, y = true positive rate. Precision-recall: x = recall, y = precision, one point more than
/// thresholds. Detection error: x = false positive rate, y = false negative rate.
#[derive(Clone, Debug, PartialEq)]
pub struct Curve {
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub thresholds: Vec<f64>,
    pub status: Status,
}

/// Cumulated weights; the low parts are kept only when they are not all 0.
struct Sums {
    hi: Vec<f64>,
    lo: Vec<f64>,
}

impl Sums {
    fn at(&self, i: usize) -> Dd {
        Dd(self.hi[i], self.lo.get(i).copied().unwrap_or(0.0))
    }
    /// Value before threshold `i`.
    fn before(&self, i: usize) -> Dd {
        if i == 0 {
            Dd::ZERO
        } else {
            self.at(i - 1)
        }
    }
    fn push(&mut self, v: Dd, exact: bool) {
        self.hi.push(v.0);
        if !exact {
            self.lo.push(v.1);
        }
    }
}

/// This threshold has positive points.
const POSITIVE: u8 = 1;
/// The step into this threshold equals the step before.
const SAME: u8 = 2;

/// Weights of the positive and negative points at or above each distinct score.
pub struct Ranking {
    thresholds: Vec<f64>,
    tp: Sums,
    fp: Sums,
    flags: Vec<u8>,
    /// All weights are whole and add up to at most 2^53.
    exact: bool,
}

trait Point: Record {
    fn new(score: f64, weight: f64) -> Self;
    fn weight(&self) -> f64;
}
impl Point for u64 {
    fn new(score: f64, _: f64) -> Self {
        key(score)
    }
    fn weight(&self) -> f64 {
        1.0
    }
}
impl Point for (u64, u64) {
    fn new(score: f64, weight: f64) -> Self {
        (key(score), weight.to_bits())
    }
    fn weight(&self) -> f64 {
        f64::from_bits(self.1)
    }
}

impl Ranking {
    pub fn new(y: &[bool], scores: &[f64], weights: Option<&[f64]>, cancel: &mut dyn FnMut() -> bool) -> Result<Ranking, Error> {
        Self::with(y.len(), scores, |i| y[i], weights, &mut Poll::new(cancel))
    }

    /// Checked construction with labels from a function.
    pub(crate) fn with(n: usize, scores: &[f64], y: impl Fn(usize) -> bool, weights: Option<&[f64]>, poll: &mut Poll) -> Result<Ranking, Error> {
        shape(n, 1, &[scores.len()], weights)?;
        all(scores, |s| !s.is_nan(), Error::Nan, poll)?;
        weighed(n, weights, poll)?;
        Self::from_points(n, |i| (y(i), scores[i], weights.map_or(1.0, |w| w[i])), weights.is_some(), poll)
    }

    /// From checked points `(positive, score, weight)`, at least one of positive weight.
    pub(crate) fn from_points(n: usize, at: impl Fn(usize) -> (bool, f64, f64), weighted: bool, poll: &mut Poll) -> Result<Ranking, Error> {
        if weighted {
            Self::build::<(u64, u64)>(n, at, poll)
        } else {
            Self::build::<u64>(n, at, poll)
        }
    }

    fn build<T: Point>(n: usize, at: impl Fn(usize) -> (bool, f64, f64), poll: &mut Poll) -> Result<Ranking, Error> {
        let mut size = [0usize; 2];
        let (mut whole, mut total) = (true, Dd::ZERO);
        for i in 0..n {
            let (y, _, w) = at(i);
            size[usize::from(y)] += usize::from(w > 0.0);
            whole &= w.fract() == 0.0;
            total = total.plus(w);
            poll.tick(1)?;
        }
        let exact = whole && total.plus(-(2f64.powi(53))).0 <= 0.0;
        let (mut neg, mut pos): (Vec<T>, Vec<T>) = (room(size[0])?, room(size[1])?);
        for i in 0..n {
            let (y, s, w) = at(i);
            if w > 0.0 {
                if y { &mut pos } else { &mut neg }.push(T::new(s, w));
            }
            poll.tick(1)?;
        }
        sort(&mut neg, poll)?;
        sort(&mut pos, poll)?;
        let mut count = 0;
        walk(&pos, &neg, poll, |_, _, _, _| {
            count += 1;
            Ok(())
        })?;
        let low = if exact { 0 } else { count };
        let mut out = Ranking {
            thresholds: room(count)?,
            tp: Sums { hi: room(count)?, lo: room(low)? },
            fp: Sums { hi: room(count)?, lo: room(low)? },
            flags: room(count)?,
            exact,
        };
        let (mut tp, mut fp, mut last) = (Dd::ZERO, Dd::ZERO, (Dd::ZERO, Dd::ZERO));
        walk(&pos, &neg, poll, |k, p, n, poll| {
            // The step is summed by itself, and also point by point into the total.
            let step = (sum(Dd::ZERO, p, poll)?, sum(Dd::ZERO, n, poll)?);
            tp = sum(tp, p, poll)?;
            fp = sum(fp, n, poll)?;
            out.thresholds.push(score(k));
            out.tp.push(tp, exact);
            out.fp.push(fp, exact);
            out.flags.push(if p.is_empty() { 0 } else { POSITIVE } | if step == last { SAME } else { 0 });
            last = step;
            Ok(())
        })?;
        Ok(out)
    }

    /// The distinct scores, falling.
    pub fn thresholds(&self) -> &[f64] {
        &self.thresholds
    }
    /// Weight of the positive points at or above each threshold.
    pub fn tp(&self) -> &[f64] {
        &self.tp.hi
    }
    /// Weight of the negative points at or above each threshold.
    pub fn fp(&self) -> &[f64] {
        &self.fp.hi
    }
    fn len(&self) -> usize {
        self.thresholds.len()
    }
    pub(crate) fn positives(&self) -> Dd {
        self.tp.before(self.len())
    }
    fn negatives(&self) -> Dd {
        self.fp.before(self.len())
    }
    pub fn status(&self) -> Status {
        if self.negatives().0 == 0.0 {
            Status::OnlyPositives
        } else if self.positives().0 == 0.0 {
            Status::OnlyNegatives
        } else {
            Status::Defined
        }
    }

    pub fn roc(&self, drop: bool, cancel: &mut dyn FnMut() -> bool) -> Result<Curve, Error> {
        let poll = &mut Poll::new(cancel);
        let last = self.len() - 1;
        let keep = |i: usize| !drop || i == 0 || i == last || self.flags[i + 1] & SAME == 0;
        let mut out = self.curve(count(0..last + 1, keep, poll)? + 1)?;
        out.x.push(0.0 / self.negatives().0);
        out.y.push(0.0 / self.positives().0);
        out.thresholds.push(f64::INFINITY);
        for i in 0..=last {
            poll.tick(1)?;
            if keep(i) {
                // 0/0 is the NaN of a class that is not there.
                out.x.push(self.fp.hi[i] / self.negatives().0);
                out.y.push(self.tp.hi[i] / self.positives().0);
                out.thresholds.push(self.thresholds[i]);
            }
        }
        Ok(out)
    }

    fn curve(&self, n: usize) -> Result<Curve, Error> {
        Ok(Curve { x: room(n)?, y: room(n)?, thresholds: room(n)?, status: self.status() })
    }

    pub fn auc(&self, cancel: &mut dyn FnMut() -> bool) -> Result<Score, Error> {
        self.auc_with(&mut Poll::new(cancel))
    }

    pub(crate) fn auc_with(&self, poll: &mut Poll) -> Result<Score, Error> {
        let status = self.status();
        if status != Status::Defined {
            return Ok(Score { value: f64::NAN, status });
        }
        let value = if self.exact {
            let (mut twice, mut t, mut f) = (0u128, 0u64, 0u64);
            for (&a, &b) in self.tp.hi.iter().zip(&self.fp.hi) {
                let (a, b) = (a as u64, b as u64);
                twice += u128::from(b - f) * u128::from(a + t);
                (t, f) = (a, b);
                poll.tick(1)?;
            }
            ratio(twice, 2 * u128::from(t) * u128::from(f))
        } else {
            self.area(self.negatives(), poll)?.div(self.positives().mul(self.negatives())).0.min(1.0)
        };
        Ok(Score { value, status })
    }

    /// Area in units of weight up to `limit` on the axis of the false positives, 0 < limit <= N.
    fn area(&self, limit: Dd, poll: &mut Poll) -> Result<Dd, Error> {
        let mut twice = Dd::ZERO;
        for i in 0..self.len() {
            poll.tick(1)?;
            let (f0, f1, t0, t1) = (self.fp.before(i), self.fp.at(i), self.tp.before(i), self.tp.at(i));
            if f1.sub(limit).0 <= 0.0 {
                twice = twice.add(f1.sub(f0).mul(t0.add(t1)));
            } else {
                let r = limit.sub(f0);
                let t = t0.add(t1.sub(t0).mul(r).div(f1.sub(f0)));
                twice = twice.add(r.mul(t0.add(t)));
                break;
            }
        }
        Ok(Dd(0.5 * twice.0, 0.5 * twice.1))
    }

    pub fn partial_auc(&self, max_fpr: f64, cancel: &mut dyn FnMut() -> bool) -> Result<PartialAuc, Error> {
        self.partial_auc_with(max_fpr, &mut Poll::new(cancel))
    }

    pub(crate) fn partial_auc_with(&self, max_fpr: f64, poll: &mut Poll) -> Result<PartialAuc, Error> {
        if !(max_fpr >= 2f64.powi(-200) && max_fpr <= 1.0) {
            return Err(Error::MaxFpr);
        }
        let status = self.status();
        if status != Status::Defined {
            return Ok(PartialAuc { area: f64::NAN, standardized: f64::NAN, status });
        }
        let limit = self.negatives().mul(Dd(max_fpr, 0.0));
        let area = self.area(limit, poll)?;
        // The share of the largest area, then 1/2 (1 + (share - f/2)/(1 - f/2)) = (1 + share - f)/(2 - f).
        let share = area.div(self.positives().mul(limit));
        let standardized = Dd(1.0, 0.0).add(share).plus(-max_fpr).div(Dd(2.0, 0.0).plus(-max_fpr)).0;
        Ok(PartialAuc {
            area: area.div(self.positives().mul(self.negatives())).0.min(max_fpr),
            standardized: standardized.clamp(0.0, 1.0),
            status,
        })
    }

    /// With `drop`: whether threshold `i` differs in TP from one of its neighbours, `first` and `last` always.
    fn changes(&self, i: usize, first: bool, last: bool) -> bool {
        first || last || (self.flags[i] | self.flags[i + 1]) & POSITIVE != 0
    }

    pub fn precision_recall(&self, drop: bool, cancel: &mut dyn FnMut() -> bool) -> Result<Curve, Error> {
        let poll = &mut Poll::new(cancel);
        let last = self.len() - 1;
        let keep = |i: usize| !drop || self.changes(i, i == 0, i == last);
        let mut out = self.curve(count(0..last + 1, keep, poll)? + 1)?;
        let all = self.positives().0;
        for i in (0..=last).rev() {
            poll.tick(1)?;
            if keep(i) {
                out.x.push(if all == 0.0 { 1.0 } else { self.tp.hi[i] / all });
                out.y.push(self.tp.hi[i] / self.tp.at(i).add(self.fp.at(i)).0);
                out.thresholds.push(self.thresholds[i]);
            }
        }
        out.x.push(0.0);
        out.y.push(1.0);
        Ok(out)
    }

    pub fn average_precision(&self, cancel: &mut dyn FnMut() -> bool) -> Result<Score, Error> {
        self.average_precision_with(&mut Poll::new(cancel))
    }

    pub(crate) fn average_precision_with(&self, poll: &mut Poll) -> Result<Score, Error> {
        let status = self.status();
        if status == Status::OnlyNegatives {
            return Ok(Score { value: 0.0, status });
        }
        let mut sum = Dd::ZERO;
        for i in 0..self.len() {
            poll.tick(1)?;
            if self.flags[i] & POSITIVE != 0 {
                let t = self.tp.at(i);
                sum = sum.add(t.sub(self.tp.before(i)).mul(t).div(t.add(self.fp.at(i))));
            }
        }
        Ok(Score { value: sum.div(self.positives()).0.min(1.0), status })
    }

    pub fn det(&self, drop: bool, cancel: &mut dyn FnMut() -> bool) -> Result<Curve, Error> {
        let poll = &mut Poll::new(cancel);
        if self.status() != Status::Defined {
            return Err(Error::OneClass);
        }
        let (all, last) = (self.positives(), self.len() - 1);
        // Point i + 1 belongs to threshold i, point 0 is (0, 0). Both searches end: there are positives and negatives.
        let start = self.fp.hi.partition_point(|&f| f == 0.0);
        let stop = (0..=last).rev().find(|&i| self.flags[i] & POSITIVE != 0).unwrap_or(last) + 1;
        let keep = |p: usize| p == start || p == stop || !drop || self.changes(p - 1, false, p - 1 == last);
        let mut out = self.curve(count(start..stop + 1, keep, poll)?)?;
        for p in (start..=stop).rev() {
            poll.tick(1)?;
            if keep(p) {
                out.x.push(self.fp.before(p).0 / self.negatives().0);
                out.y.push(all.sub(self.tp.before(p)).0 / all.0);
                out.thresholds.push(if p == 0 { f64::INFINITY } else { self.thresholds[p - 1] });
            }
        }
        Ok(out)
    }
}

/// How many of these points are kept.
fn count(points: std::ops::Range<usize>, keep: impl Fn(usize) -> bool, poll: &mut Poll) -> Result<usize, Error> {
    let mut n = 0;
    for i in points {
        n += usize::from(keep(i));
        poll.tick(1)?;
    }
    Ok(n)
}

/// Sum of the weights of a run of points, added to `start`.
fn sum<T: Point>(start: Dd, points: &[T], poll: &mut Poll) -> Result<Dd, Error> {
    let mut s = start;
    for part in points.chunks(1 << 16) {
        s = part.iter().fold(s, |s, p| s.plus(p.weight()));
        if part.len() == 1 << 16 {
            poll.tick(part.len())?;
        }
    }
    Ok(s)
}

/// Calls `f` with each distinct key and its positive and negative points.
fn walk<T: Point>(pos: &[T], neg: &[T], poll: &mut Poll, mut f: impl FnMut(u64, &[T], &[T], &mut Poll) -> Result<(), Error>) -> Result<(), Error> {
    let (mut p, mut n) = (0, 0);
    while p < pos.len() || n < neg.len() {
        let k = pos.get(p).map_or(u64::MAX, |r| r.key()).min(neg.get(n).map_or(u64::MAX, |r| r.key()));
        let (p1, n1) = (p + run(&pos[p..], k, poll)?, n + run(&neg[n..], k, poll)?);
        f(k, &pos[p..p1], &neg[n..n1], poll)?;
        poll.tick(p1 - p + n1 - n)?;
        (p, n) = (p1, n1);
    }
    Ok(())
}
