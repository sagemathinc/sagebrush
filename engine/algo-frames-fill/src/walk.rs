//! Which rows may be filled, and between which known rows they lie (SPEC.md, section 2).

use crate::exact::{within, Side, Weights};
use std::cmp::Ordering;
use crate::{Area, Direction, Duplicates, End, FillError, Groups, Index, MaxGap, Rules};

pub(crate) struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: usize,
}

const STEP: usize = 1 << 15;

impl<'a> Poll<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Poll<'a> {
        Poll { cancel, left: 0 }
    }
    #[inline]
    pub fn tick(&mut self) -> Result<(), FillError> {
        if self.left == 0 {
            return self.ask();
        }
        self.left -= 1;
        Ok(())
    }
    #[cold]
    fn ask(&mut self) -> Result<(), FillError> {
        self.left = STEP;
        if (self.cancel)() {
            Err(FillError::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub(crate) fn reserve<T>(n: usize) -> Result<Vec<T>, FillError> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| FillError::Memory)?;
    Ok(v)
}

/// `n` copies of `x`, polling in between.
pub(crate) fn filled<T: Copy>(n: usize, x: T, poll: &mut Poll) -> Result<Vec<T>, FillError> {
    let mut v = reserve(n)?;
    while v.len() < n {
        poll.ask()?;
        v.resize(n.min(v.len() + (1 << 16)), x);
    }
    Ok(v)
}

/// Where a row that may be filled lies among the known rows. Members are row numbers.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Place {
    At(usize),
    Between { lo: usize, hi: usize, w: Weights },
    Line { lo: usize, hi: usize, w: Weights, side: Side },
}

pub(crate) trait Sink {
    fn put(&mut self, row: usize, place: Place);
}

trait Rows {
    fn len(&self) -> usize;
    fn row(&self, j: usize) -> usize;
}

struct All(usize);
impl Rows for All {
    fn len(&self) -> usize {
        self.0
    }
    #[inline]
    fn row(&self, j: usize) -> usize {
        j
    }
}
impl Rows for &[usize] {
    fn len(&self) -> usize {
        <[usize]>::len(self)
    }
    #[inline]
    fn row(&self, j: usize) -> usize {
        self[j]
    }
}

trait Key {
    fn less(&self, r: usize, s: usize) -> bool;
    fn weights(&self, lo: usize, r: usize, hi: usize) -> Weights;
    /// Is x[hi] - x[lo] at most the span?
    fn within(&self, lo: usize, hi: usize, g: MaxGap) -> bool;
}

impl Key for &[i64] {
    #[inline]
    fn less(&self, r: usize, s: usize) -> bool {
        self[r] < self[s]
    }
    #[inline]
    fn weights(&self, lo: usize, r: usize, hi: usize) -> Weights {
        Weights::Int { a: self[hi].abs_diff(self[r]), b: self[r].abs_diff(self[lo]) }
    }
    fn within(&self, lo: usize, hi: usize, g: MaxGap) -> bool {
        match g {
            MaxGap::Span(d) => self[hi].abs_diff(self[lo]) <= d,
            _ => false,
        }
    }
}
impl Key for &[f64] {
    #[inline]
    fn less(&self, r: usize, s: usize) -> bool {
        self[r] < self[s]
    }
    #[inline]
    fn weights(&self, lo: usize, r: usize, hi: usize) -> Weights {
        Weights::Float { x0: self[lo], x: self[r], x1: self[hi] }
    }
    fn within(&self, lo: usize, hi: usize, g: MaxGap) -> bool {
        match g {
            MaxGap::SpanFloat(d) => within(self[lo], self[hi], d),
            _ => false,
        }
    }
}

/// A gap in local row numbers: rows start..end, the known rows around it.
#[derive(Clone, Copy)]
struct Gap {
    start: usize,
    end: usize,
    before: Option<usize>,
    after: Option<usize>,
}

/// How rows of one group are placed.
trait Axis {
    fn place(&mut self, j: usize, gap: &Gap, poll: &mut Poll) -> Result<Option<Place>, FillError>;
    fn fits(&self, lo: usize, hi: usize, g: MaxGap) -> bool;
}

struct Steps<'a, R: Rows, M: Fn(usize) -> bool> {
    rows: &'a R,
    missing: &'a M,
    rules: &'a Rules,
    /// the outermost two known rows, for extrapolation; found once per group
    first: Option<Option<(usize, usize)>>,
    last: Option<Option<(usize, usize)>>,
}

impl<R: Rows, M: Fn(usize) -> bool> Axis for Steps<'_, R, M> {
    #[inline]
    fn place(&mut self, j: usize, gap: &Gap, poll: &mut Poll) -> Result<Option<Place>, FillError> {
        let row = |j| self.rows.row(j);
        let (side, near) = match (gap.before, gap.after) {
            (Some(l), Some(h)) => {
                return Ok(Some(Place::Between { lo: row(l), hi: row(h), w: Weights::Int { a: (h - j) as u64, b: (j - l) as u64 } }))
            }
            (None, Some(h)) => (Side::Below, h),
            (Some(l), None) => (Side::Above, l),
            (None, None) => return Ok(None),
        };
        match if side == Side::Below { self.rules.below } else { self.rules.above } {
            End::Leave => Ok(None),
            End::Hold => Ok(Some(Place::At(row(near)))),
            End::Extrapolate => {
                let known = if side == Side::Below { self.first } else { self.last };
                let pair = match known {
                    Some(p) => p,
                    None => {
                        let mut other = None;
                        let n = self.rows.len();
                        for s in 1..=if side == Side::Below { n - 1 - near } else { near } {
                            poll.tick()?;
                            let k = if side == Side::Below { near + s } else { near - s };
                            if !(self.missing)(row(k)) {
                                other = Some((near.min(k), near.max(k)));
                                break;
                            }
                        }
                        *(if side == Side::Below { &mut self.first } else { &mut self.last }) = Some(other);
                        other
                    }
                };
                Ok(pair.map(|(l, h)| Place::Line {
                    lo: self.rows.row(l),
                    hi: self.rows.row(h),
                    w: Weights::Int { a: h.abs_diff(j) as u64, b: l.abs_diff(j) as u64 },
                    side,
                }))
            }
        }
    }
    fn fits(&self, lo: usize, hi: usize, g: MaxGap) -> bool {
        match g {
            MaxGap::Span(d) => (hi - lo) as u64 <= d,
            _ => false,
        }
    }
}

struct Keys<'a, R: Rows, K: Key> {
    rows: &'a R,
    key: &'a K,
    rules: &'a Rules,
    /// known rows by index, equal ones in row order; never empty
    known: &'a [usize],
    /// the group's rows are in index order, so the two bounds only move forward
    sorted: bool,
    lo: usize,
    hi: usize,
    /// where `known` splits between its two smallest, and its two largest, distinct indexes; found once
    first: Option<usize>,
    last: Option<usize>,
}

impl<R: Rows, K: Key> Axis for Keys<'_, R, K> {
    fn place(&mut self, j: usize, _: &Gap, poll: &mut Poll) -> Result<Option<Place>, FillError> {
        let (r, known, key) = (self.rows.row(j), self.known, self.key);
        if self.sorted {
            while self.lo < known.len() && key.less(known[self.lo], r) {
                self.lo += 1;
                poll.tick()?;
            }
            self.hi = self.hi.max(self.lo);
            while self.hi < known.len() && !key.less(r, known[self.hi]) {
                self.hi += 1;
                poll.tick()?;
            }
        } else {
            self.lo = known.partition_point(|k| key.less(*k, r));
            self.hi = known.partition_point(|k| !key.less(r, *k));
        }
        let (lo, hi) = (self.lo, self.hi);
        if lo < hi {
            return Ok(Some(Place::At(if self.rules.duplicates == Duplicates::Last { known[hi - 1] } else { known[lo] })));
        }
        if lo > 0 && hi < known.len() {
            let (l, h) = (known[lo - 1], known[hi]);
            return Ok(Some(Place::Between { lo: l, hi: h, w: key.weights(l, r, h) }));
        }
        let (side, end) = if lo == 0 { (Side::Below, self.rules.below) } else { (Side::Above, self.rules.above) };
        let (first, last) = (known[0], known[known.len() - 1]);
        Ok(match end {
            End::Leave => None,
            End::Hold => Some(Place::At(if lo == 0 { first } else { last })),
            End::Extrapolate => {
                let cut = if lo == 0 {
                    *self.first.get_or_insert_with(|| known.partition_point(|k| !key.less(first, *k)))
                } else {
                    *self.last.get_or_insert_with(|| known.partition_point(|k| key.less(*k, last)))
                };
                (cut > 0 && cut < known.len()).then(|| {
                    let (l, h) = (known[cut - 1], known[cut]);
                    Place::Line { lo: l, hi: h, w: key.weights(l, r, h), side }
                })
            }
        })
    }
    fn fits(&self, lo: usize, hi: usize, g: MaxGap) -> bool {
        self.key.within(self.rows.row(lo), self.rows.row(hi), g)
    }
}

/// Finds the gaps of one group and hands every row that may be filled to the sink.
fn gaps<R: Rows, M: Fn(usize) -> bool, A: Axis, S: Sink>(rows: &R, missing: &M, rules: &Rules, axis: &mut A, sink: &mut S, poll: &mut Poll) -> Result<(), FillError> {
    let n = rows.len();
    let mut before = None;
    let mut j = 0;
    while j < n {
        poll.tick()?;
        if !missing(rows.row(j)) {
            before = Some(j);
            j += 1;
            continue;
        }
        let start = j;
        while j < n && missing(rows.row(j)) {
            j += 1;
            poll.tick()?;
        }
        let gap = Gap { start, end: j, before, after: (j < n).then_some(j) };
        gap_rows(rows, rules, &gap, axis, sink, poll)?;
    }
    Ok(())
}

#[inline]
fn gap_rows<R: Rows, A: Axis, S: Sink>(rows: &R, rules: &Rules, gap: &Gap, axis: &mut A, sink: &mut S, poll: &mut Poll) -> Result<(), FillError> {
    let m = gap.end - gap.start;
    let inside = gap.before.is_some() && gap.after.is_some();
    match rules.area {
        Some(Area::Inside) if !inside => return Ok(()),
        Some(Area::Outside) if inside => return Ok(()),
        _ => {}
    }
    match rules.max_gap {
        None => {}
        Some(MaxGap::Rows(k)) => {
            if m as u64 > k {
                return Ok(());
            }
        }
        Some(g) => {
            let fits = match (gap.before, gap.after) {
                (Some(l), Some(h)) => axis.fits(l, h, g),
                (Some(l), None) => m == 1 || axis.fits(l, gap.end - 1, g),
                (None, Some(h)) => m == 1 || axis.fits(gap.start, h, g),
                (None, None) => false,
            };
            if !fits {
                return Ok(());
            }
        }
    }
    let limit = usize::try_from(rules.limit.unwrap_or(u64::MAX)).unwrap_or(usize::MAX).min(m);
    let forward = if gap.before.is_some() && rules.direction != Direction::Backward { limit } else { 0 };
    let backward = if gap.after.is_some() && rules.direction != Direction::Forward { limit } else { 0 };
    let (head, tail) = (gap.start + forward, (gap.start + forward).max(gap.end - backward));
    for j in (gap.start..head).chain(tail..gap.end) {
        poll.tick()?;
        if let Some(p) = axis.place(j, gap, poll)? {
            sink.put(rows.row(j), p);
        }
    }
    Ok(())
}

/// Stable, and polls. `known` is in row order and has room for `room` rows; `spare` gets the same room, so that either can
/// serve a later, larger group after they have been swapped.
fn sort_known<K: Key>(known: &mut Vec<usize>, spare: &mut Vec<usize>, room: usize, key: &K, poll: &mut Poll) -> Result<(), FillError> {
    let n = known.len();
    let mut run = 1 << 10;
    for c in known.chunks_mut(run) {
        poll.ask()?;
        // The row number breaks ties, so this is the stable order; unlike sort_by, it never allocates.
        c.sort_unstable_by(|r, s| if key.less(*r, *s) { Ordering::Less } else if key.less(*s, *r) { Ordering::Greater } else { r.cmp(s) });
    }
    if run < n && spare.capacity() < room {
        *spare = reserve(room)?;
    }
    while run < n {
        spare.clear();
        for pair in known.chunks(run.saturating_mul(2)) {
            let (mut l, mut r) = pair.split_at(run.min(pair.len()));
            while let (Some(x), Some(y)) = (l.first(), r.first()) {
                poll.tick()?;
                if key.less(*y, *x) {
                    spare.push(*y);
                    r = &r[1..];
                } else {
                    spare.push(*x);
                    l = &l[1..];
                }
            }
            spare.extend_from_slice(l);
            spare.extend_from_slice(r);
        }
        std::mem::swap(known, spare);
        run = run.saturating_mul(2);
    }
    Ok(())
}

struct Scratch {
    /// rows in all groups together: no group needs more
    room: usize,
    known: Vec<usize>,
    spare: Vec<usize>,
}

fn by_key<R: Rows, K: Key, M: Fn(usize) -> bool, S: Sink>(
    rows: &R, key: &K, missing: &M, rules: &Rules, sink: &mut S, s: &mut Scratch, poll: &mut Poll,
) -> Result<(), FillError> {
    s.known.clear();
    let (mut sorted, mut known_sorted) = (true, true);
    for j in 0..rows.len() {
        poll.tick()?;
        let r = rows.row(j);
        if j > 0 && key.less(r, rows.row(j - 1)) {
            sorted = false;
            if matches!(rules.max_gap, Some(MaxGap::Span(_) | MaxGap::SpanFloat(_))) {
                return Err(FillError::NotSorted(r));
            }
        }
        if !missing(r) {
            if let Some(p) = s.known.last() {
                known_sorted &= !key.less(r, *p);
            }
            s.known.push(r);
        }
    }
    if !known_sorted {
        sort_known(&mut s.known, &mut s.spare, s.room, key, poll)?;
    }
    let refuse = match rules.duplicates {
        Duplicates::Refuse => true,
        Duplicates::RefuseIfMissing => s.known.len() < rows.len(),
        _ => false,
    };
    if refuse {
        for w in s.known.windows(2) {
            poll.tick()?;
            if !key.less(w[0], w[1]) {
                return Err(FillError::DuplicateIndex(w[1]));
            }
        }
    }
    if s.known.is_empty() {
        return Ok(());
    }
    let mut axis = Keys { rows, key, rules, known: &s.known, sorted, lo: 0, hi: 0, first: None, last: None };
    gaps(rows, missing, rules, &mut axis, sink, poll)
}

fn group<R: Rows, M: Fn(usize) -> bool, S: Sink>(
    rows: &R, index: Index, missing: &M, rules: &Rules, sink: &mut S, s: &mut Scratch, poll: &mut Poll,
) -> Result<(), FillError> {
    match index {
        Index::Position => gaps(rows, missing, rules, &mut Steps { rows, missing, rules, first: None, last: None }, sink, poll),
        Index::Int(x) => by_key(rows, &x, missing, rules, sink, s, poll),
        Index::Float(x) => by_key(rows, &x, missing, rules, sink, s, poll),
    }
}

/// Everything that can be refused before any output is made.
pub(crate) fn validate(n: usize, index: Index, groups: Option<Groups>, rules: &Rules, poll: &mut Poll) -> Result<(), FillError> {
    match index {
        Index::Position => {}
        Index::Int(x) if x.len() != n => return Err(FillError::Length),
        Index::Float(x) if x.len() != n => return Err(FillError::Length),
        Index::Int(_) => {}
        Index::Float(x) => {
            for (i, v) in x.iter().enumerate() {
                poll.tick()?;
                if v.is_nan() {
                    return Err(FillError::IndexNaN(i));
                }
            }
        }
    }
    match (rules.max_gap, index) {
        (None | Some(MaxGap::Rows(_)), _) | (Some(MaxGap::Span(_)), Index::Position | Index::Int(_)) => {}
        (Some(MaxGap::SpanFloat(d)), Index::Float(_)) if d >= 0.0 => {}
        _ => return Err(FillError::MaxGap),
    }
    if let Some(g) = groups {
        if g.codes.len() != n {
            return Err(FillError::Length);
        }
        for (i, c) in g.codes.iter().enumerate() {
            poll.tick()?;
            if usize::try_from(*c).is_ok_and(|c| c >= g.count) || (*c >= 0 && usize::try_from(*c).is_err()) {
                return Err(FillError::GroupCode(i));
            }
        }
    }
    Ok(())
}

/// Runs over all groups; the input has been validated.
pub(crate) fn walk<M: Fn(usize) -> bool, S: Sink>(
    n: usize, missing: M, index: Index, groups: Option<Groups>, rules: &Rules, sink: &mut S, poll: &mut Poll,
) -> Result<(), FillError> {
    let mut s = Scratch { room: n, known: Vec::new(), spare: Vec::new() };
    if !matches!(index, Index::Position) {
        s.known = reserve(n)?;
    }
    let Some(g) = groups else {
        return group(&All(n), index, &missing, rules, sink, &mut s, poll);
    };
    // Counting sort of the rows by code. next[c + 1] is where the next row of group c goes.
    let mut next = filled(g.count.checked_add(2).ok_or(FillError::Memory)?, 0usize, poll)?;
    let mut order = filled(n, 0usize, poll)?;
    for c in g.codes {
        poll.tick()?;
        if let Ok(c) = usize::try_from(*c) {
            next[c + 2] += 1;
        }
    }
    let mut sum = 0;
    for v in next.iter_mut() {
        poll.tick()?;
        sum += *v;
        *v = sum;
    }
    for (r, c) in g.codes.iter().enumerate() {
        poll.tick()?;
        if let Ok(c) = usize::try_from(*c) {
            order[next[c + 1]] = r;
            next[c + 1] += 1;
        }
    }
    for w in next.windows(2).take(g.count) {
        poll.tick()?;
        let rows = &order[w[0]..w[1]];
        if !rows.is_empty() {
            group(&rows, index, &missing, rules, sink, &mut s, poll)?;
        }
    }
    Ok(())
}
