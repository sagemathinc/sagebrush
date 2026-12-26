//! The problem on a matrix of dissimilarities.
use crate::num::{limbs, Entry, Span, Sum, Wide};
use crate::{filled, filled_polling, room, Cancel, Clock, Clustering, Error, Gap, Start, Status, Swap, Values};

/// Weights as (m, e) with value m * 2^e, checked, and their span.
pub(crate) fn weights(w: Option<Values>, n: usize, clock: &mut Clock) -> Result<(Vec<(u64, i32)>, Span), Error> {
    fn read<T: Entry>(w: &[T], clock: &mut Clock) -> Result<(Vec<(u64, i32)>, Span), Error> {
        let (mut r, mut span) = (room(w.len())?, Span::EMPTY);
        for part in w.chunks(4096) {
            clock.tick(part.len())?;
            for &v in part {
                if !v.finite() {
                    return Err(Error::NotFinite);
                }
                if v.negative() {
                    return Err(Error::Negative);
                }
                span.add(v.magnitude());
                r.push(v.magnitude());
            }
        }
        Ok((r, span))
    }
    match w {
        Some(Values::Float(w)) => read(w, clock),
        Some(Values::Int(w)) => read(w, clock),
        None => Ok((filled_polling(n, (1, 0), clock)?, Span { low: 0, high: 1 })),
    }
}

/// A checked matrix of dissimilarities with weights.
#[derive(Clone, Debug)]
pub struct Problem<'a> {
    d: Values<'a>,
    n: usize,
    w: Vec<(u64, i32)>,
    symmetric: bool,
    int: bool,
    base: i32,
    limbs: usize,
    listed: usize,
}

/// What the algorithms read; T: type of the entries, S: type of the sums.
struct View<'v, T> {
    d: &'v [T],
    n: usize,
    w: &'v [(u64, i32)],
    symmetric: bool,
    int: bool,
    base: i32,
    listed: usize,
}

fn scan<T: Entry>(d: &[T], n: usize, clock: &mut Clock) -> Result<(Span, bool), Error> {
    let mut span = Span::EMPTY;
    for (i, row) in d.chunks_exact(n).enumerate() {
        clock.tick(2 * n)?;
        for &v in row {
            if !v.finite() {
                return Err(Error::NotFinite);
            }
            if v.negative() {
                return Err(Error::Negative);
            }
            span.add(v.magnitude());
        }
        if row[i].key() != 0 {
            return Err(Error::Diagonal);
        }
    }
    // (in tiles, for the cache)
    const TILE: usize = 64;
    for a in (0..n).step_by(TILE) {
        for b in (a..n).step_by(TILE) {
            clock.tick(TILE * TILE)?;
            for i in a..(a + TILE).min(n) {
                for j in b.max(i + 1)..(b + TILE).min(n) {
                    if d[i * n + j].key() != d[j * n + i].key() {
                        return Ok((span, false));
                    }
                }
            }
        }
    }
    Ok((span, true))
}

/// Calls f::<entry, sum>(&view, ...) with the types this problem needs.
macro_rules! call {
    ($p:expr, $f:ident($($a:expr),*)) => {
        match ($p.d, $p.limbs) {
            (Values::Float(d), 2) => $f::<f64, i128>(&$p.view(d), $($a),*),
            (Values::Float(d), 6) => $f::<f64, Wide<6>>(&$p.view(d), $($a),*),
            (Values::Float(d), _) => $f::<f64, Wide<68>>(&$p.view(d), $($a),*),
            (Values::Int(d), 2) => $f::<i64, i128>(&$p.view(d), $($a),*),
            (Values::Int(d), 6) => $f::<i64, Wide<6>>(&$p.view(d), $($a),*),
            (Values::Int(d), _) => $f::<i64, Wide<68>>(&$p.view(d), $($a),*),
        }
    };
}

impl<'a> Problem<'a> {
    /// `d` is n x n, row-major: d[i n + j] is the cost of serving point i from medoid j. Finite, >= 0, zero diagonal; it need not be symmetric.
    pub fn new(d: Values<'a>, n: usize, weights: Option<Values>, cancel: Cancel) -> Result<Self, Error> {
        let mut clock = Clock::new(cancel);
        if n == 0 || n.checked_mul(n) != Some(d.len()) || weights.is_some_and(|w| w.len() != n) {
            return Err(Error::BadShape);
        }
        let int = matches!(d, Values::Int(_)) && !matches!(weights, Some(Values::Float(_)));
        let (w, wspan) = self::weights(weights, n, &mut clock)?;
        let (span, symmetric) = match d {
            Values::Float(d) => scan(d, n, &mut clock)?,
            Values::Int(d) => scan(d, n, &mut clock)?,
        };
        let ((dl, db), (wl, wb)) = (span.get(), wspan.get());
        Ok(Problem { d, n, w, symmetric, int, base: dl + wl, limbs: limbs(db + wb, n), listed: usize::MAX })
    }
    /// List only the first `most` swaps of a run (their number is always counted): a run may make more than there is memory to list.
    pub fn list_swaps(mut self, most: usize) -> Self {
        self.listed = most;
        self
    }
    fn view<'v, T>(&'v self, d: &'v [T]) -> View<'v, T> {
        View { d, n: self.n, w: &self.w, symmetric: self.symmetric, int: self.int, base: self.base, listed: self.listed }
    }
    /// The number of points.
    pub fn points(&self) -> usize {
        self.n
    }
    /// The medoids of BUILD in the order they are chosen.
    pub fn build(&self, k: usize, cancel: Cancel) -> Result<Vec<usize>, Error> {
        call!(self, build(k, &mut Clock::new(cancel)))
    }
    /// SWAP as in the definition: O(k n^2) a round.
    pub fn pam(&self, start: Start, max_swaps: u64, cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, swap(start, Rule::Pam, max_swaps, &mut Clock::new(cancel)))
    }
    /// The same swaps as `pam`, O(n^2) a round.
    pub fn fast_pam1(&self, start: Start, max_swaps: u64, cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, swap(start, Rule::Fast, max_swaps, &mut Clock::new(cancel)))
    }
    /// Swaps as soon as a candidate improves.
    pub fn faster_pam(&self, start: Start, max_swaps: u64, cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, swap(start, Rule::Eager, max_swaps, &mut Clock::new(cancel)))
    }
    /// Alternates between assigning points and choosing the best medoid of each cluster.
    pub fn alternate(&self, start: Start, max_rounds: u64, cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, alternate(start, max_rounds, &mut Clock::new(cancel)))
    }
    /// The optimum, of equal ones the lexicographically smallest, by branch and bound with at most `max_nodes` nodes.
    pub fn exact(&self, k: usize, max_nodes: u64, cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, exact(k, max_nodes, &mut Clock::new(cancel)))
    }
    /// BUILD and FastPAM1 on each sample; the result that is best for all points, and the number of its sample.
    pub fn clara(&self, k: usize, samples: &[Vec<usize>], max_swaps: u64, cancel: Cancel) -> Result<(usize, Clustering), Error> {
        call!(self, clara(k, samples, max_swaps, &mut Clock::new(cancel)))
    }
    /// Labels and TD of given medoids.
    pub fn evaluate(&self, medoids: &[usize], cancel: Cancel) -> Result<Clustering, Error> {
        call!(self, evaluate(medoids, &mut Clock::new(cancel)))
    }
    /// The medoid gap of given medoids.
    pub fn gap(&self, medoids: &[usize], cancel: Cancel) -> Result<Gap, Error> {
        call!(self, gap(medoids, &mut Clock::new(cancel)))
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Rule {
    Pam,
    Fast,
    Eager,
}

/// Distances to a candidate, as keys, for all points.
enum Column<'c, T> {
    Row(&'c [T]),
    Keys(&'c [u64]),
}

/// Columns of a matrix that isn't symmetric are copied out of the rows, WIDTH at a time.
struct Columns {
    keys: Vec<u64>,
    first: Option<usize>,
}
const WIDTH: usize = 16;

impl Columns {
    fn new<T>(v: &View<T>) -> Result<Self, Error> {
        let size = if v.symmetric { 0 } else { v.n.checked_mul(WIDTH).ok_or(Error::OutOfMemory)? };
        Ok(Columns { keys: filled(size, 0)?, first: None })
    }
    fn get<'c, T: Entry>(&'c mut self, v: &View<'c, T>, x: usize, clock: &mut Clock) -> Result<Column<'c, T>, Error> {
        let n = v.n;
        if v.symmetric {
            return Ok(Column::Row(&v.d[x * n..(x + 1) * n]));
        }
        let first = x - x % WIDTH;
        if self.first != Some(first) {
            self.first = None;
            for (i, row) in v.d.chunks_exact(n).enumerate() {
                clock.tick(2 * WIDTH)?;
                for (j, &e) in row[first..n.min(first + WIDTH)].iter().enumerate() {
                    self.keys[j * n + i] = e.key();
                }
            }
            self.first = Some(first);
        }
        Ok(Column::Keys(&self.keys[(x - first) * n..(x - first + 1) * n]))
    }
}

impl<T: Entry> View<'_, T> {
    /// w_i d as a sum.
    #[inline(always)]
    fn term<S: Sum>(&self, i: usize, key: u64) -> S {
        if key == 0 {
            return S::ZERO;
        }
        let ((m, e), (w, f)) = (T::parts(key), self.w[i]);
        let p = m as u128 * w as u128;
        if p == 0 {
            return S::ZERO;
        }
        // (every value is a multiple of 2^base after its trailing zeros are gone)
        let shift = e + f - self.base;
        if shift >= 0 {
            S::put(p, shift as u32)
        } else {
            S::put(p >> -shift, 0)
        }
    }
    fn row(&self, i: usize) -> &[T] {
        &self.d[i * self.n..(i + 1) * self.n]
    }
    fn check(&self, medoids: &[usize], clock: &mut Clock) -> Result<Vec<bool>, Error> {
        if medoids.is_empty() || medoids.len() > self.n {
            return Err(Error::BadK);
        }
        distinct(medoids, self.n, clock)
    }
    fn given(&self, medoids: &[usize], clock: &mut Clock) -> Result<Vec<usize>, Error> {
        self.check(medoids, clock)?;
        let mut r = room(medoids.len())?;
        r.extend_from_slice(medoids);
        Ok(r)
    }
}

/// Marks of the indices, which must be different and below n.
fn distinct(x: &[usize], n: usize, clock: &mut Clock) -> Result<Vec<bool>, Error> {
    let mut is = filled(n, false)?;
    for &i in x {
        clock.tick(1)?;
        match is.get_mut(i) {
            None => return Err(Error::BadIndex),
            Some(true) => return Err(Error::Repeated),
            Some(b) => *b = true,
        }
    }
    Ok(is)
}

fn begin<T: Entry, S: Sum>(v: &View<T>, start: Start, clock: &mut Clock) -> Result<Vec<usize>, Error> {
    match start {
        Start::Build(k) => build::<T, S>(v, k, clock),
        Start::Given(m) => v.given(m, clock),
    }
}

/// Algorithm 1 of the paper, reading the matrix by rows.
fn build<T: Entry, S: Sum>(v: &View<T>, k: usize, clock: &mut Clock) -> Result<Vec<usize>, Error> {
    let n = v.n;
    if k == 0 || k > n {
        return Err(Error::BadK);
    }
    let mut medoids = room(k)?;
    let mut is = filled(n, false)?;
    let mut near = filled(n, u64::MAX)?;
    let mut sums = filled(n, S::ZERO)?;
    for c in 0..k {
        // sums[j]: total distance to j (first medoid), or minus the decrease that j brings
        for s in sums.iter_mut() {
            *s = S::ZERO;
        }
        for (i, &nd) in near.iter().enumerate() {
            clock.tick(n * (S::COST + (c == 0) as usize))?;
            if v.w[i].0 == 0 {
                continue;
            }
            let old: S = if c == 0 { S::ZERO } else { v.term(i, nd) };
            for (s, e) in sums.iter_mut().zip(v.row(i)) {
                let key = e.key();
                if key < nd {
                    *s = s.plus(v.term::<S>(i, key).minus(old));
                }
            }
        }
        let mut best: Option<(S, usize)> = None;
        for (j, &s) in sums.iter().enumerate() {
            clock.tick(S::COST)?;
            if !is[j] && best.is_none_or(|b| s < b.0) {
                best = Some((s, j));
            }
        }
        let Some((_, j)) = best else { return Err(Error::BadK) };
        is[j] = true;
        medoids.push(j);
        for (i, nd) in near.iter_mut().enumerate() {
            clock.tick(2)?;
            *nd = (*nd).min(v.d[i * n + j].key());
        }
    }
    Ok(medoids)
}

/// Nearest and second nearest medoid of every point. Without a second one its key is u64::MAX and its cost counts as 0:
/// the formulas for removing a medoid then still give the exact change of TD.
struct State<S> {
    medoids: Vec<usize>,
    is: Vec<bool>,
    near: Vec<u32>,
    second: Vec<u32>,
    dn: Vec<u64>,
    ds: Vec<u64>,
    wn: Vec<S>,
    ws: Vec<S>,
    loss: Vec<S>,
    td: S,
}

impl<S: Sum> State<S> {
    fn new<T: Entry>(v: &View<T>, medoids: Vec<usize>, clock: &mut Clock) -> Result<Self, Error> {
        let n = v.n;
        let is = v.check(&medoids, clock)?;
        let k = medoids.len();
        let mut s = State {
            medoids,
            is,
            near: filled(n, 0)?,
            second: filled(n, 0)?,
            dn: filled(n, u64::MAX)?,
            ds: filled(n, u64::MAX)?,
            wn: filled(n, S::ZERO)?,
            ws: filled(n, S::ZERO)?,
            loss: filled(k, S::ZERO)?,
            td: S::ZERO,
        };
        for i in 0..n {
            clock.tick(2 * k + 4 * S::COST)?;
            s.rescan(v, i);
            s.td = s.td.plus(s.wn[i]);
        }
        s.losses(clock)?;
        Ok(s)
    }
    fn rescan<T: Entry>(&mut self, v: &View<T>, i: usize) {
        let row = v.row(i);
        let (mut a, mut b) = ((u64::MAX, 0u32), (u64::MAX, 0u32));
        for (p, &m) in self.medoids.iter().enumerate() {
            let key = row[m].key();
            if key < a.0 {
                b = a;
                a = (key, p as u32);
            } else if key < b.0 {
                b = (key, p as u32);
            }
        }
        (self.dn[i], self.near[i]) = a;
        (self.ds[i], self.second[i]) = b;
        self.costs(v, i);
    }
    fn costs<T: Entry>(&mut self, v: &View<T>, i: usize) {
        self.wn[i] = v.term(i, self.dn[i]);
        self.ws[i] = if self.ds[i] == u64::MAX { S::ZERO } else { v.term(i, self.ds[i]) };
    }
    /// What removing each medoid costs, equation (9).
    fn losses(&mut self, clock: &mut Clock) -> Result<(), Error> {
        for l in self.loss.iter_mut() {
            *l = S::ZERO;
        }
        for ((&p, &a), &b) in self.near.iter().zip(&self.wn).zip(&self.ws) {
            clock.tick(2 * S::COST)?;
            let l = &mut self.loss[p as usize];
            *l = l.plus(b.minus(a));
        }
        Ok(())
    }
    /// The best medoid position to give up for one candidate, and the change of TD: lines 6 to 16 of Algorithm 3.
    fn candidate<T: Entry>(&self, v: &View<T>, keys: impl Iterator<Item = u64>, change: &mut [S]) -> (S, usize) {
        change.copy_from_slice(&self.loss);
        let mut shared = S::ZERO;
        for (i, (key, &ds)) in keys.zip(&self.ds).enumerate() {
            if key < ds {
                let t: S = v.term(i, key);
                let c = &mut change[self.near[i] as usize];
                if key < self.dn[i] {
                    shared = shared.plus(t.minus(self.wn[i]));
                    *c = c.plus(self.wn[i].minus(self.ws[i]));
                } else {
                    *c = c.plus(t.minus(self.ws[i]));
                }
            }
        }
        let mut best = (change[0], 0);
        for (p, &c) in change.iter().enumerate().skip(1) {
            if c < best.0 {
                best = (c, p);
            }
        }
        (best.0.plus(shared), best.1)
    }
    /// The same from equations (4) and (5), one medoid after the other.
    fn plain<T: Entry>(&self, v: &View<T>, x: usize, clock: &mut Clock) -> Result<(S, usize), Error> {
        let mut best: Option<(S, usize)> = None;
        for p in 0..self.medoids.len() {
            clock.tick(v.n * (S::COST + 1))?;
            let mut sum = S::ZERO;
            for i in 0..v.n {
                let key = v.d[i * v.n + x].key();
                let to = if self.near[i] as usize == p {
                    if key < self.ds[i] { v.term(i, key) } else { self.ws[i] }
                } else if key < self.dn[i] {
                    v.term(i, key)
                } else {
                    continue;
                };
                sum = sum.plus(to.minus(self.wn[i]));
            }
            if best.is_none_or(|b| sum < b.0) {
                best = Some((sum, p));
            }
        }
        best.ok_or(Error::BadK)
    }
    fn apply<T: Entry>(&mut self, v: &View<T>, x: usize, p: usize, change: S, clock: &mut Clock) -> Result<Swap, Error> {
        let removed = std::mem::replace(&mut self.medoids[p], x);
        self.is[removed] = false;
        self.is[x] = true;
        let q = p as u32;
        for i in 0..v.n {
            clock.tick(2 + S::COST)?;
            let key = v.d[i * v.n + x].key();
            let (dn, ds) = (self.dn[i], self.ds[i]);
            if self.near[i] == q {
                if key > ds {
                    clock.tick(2 * self.medoids.len())?;
                    self.rescan(v, i);
                    continue;
                }
                self.dn[i] = key;
            } else if key < dn {
                (self.ds[i], self.second[i]) = (dn, self.near[i]);
                (self.dn[i], self.near[i]) = (key, q);
            } else if key <= ds {
                (self.ds[i], self.second[i]) = (key, q);
            } else if self.second[i] == q {
                clock.tick(2 * self.medoids.len())?;
                self.rescan(v, i);
                continue;
            } else {
                continue;
            }
            self.costs(v, i);
        }
        self.losses(clock)?;
        self.td = self.td.plus(change);
        Ok(Swap { removed, added: x, td: self.td.round(v.base) })
    }
    fn finish<T: Entry>(mut self, v: &View<T>, status: Status, (swaps, swapped): (Vec<Swap>, u64), passes: u64, clock: &mut Clock) -> Result<Clustering, Error> {
        self.medoids.sort_unstable();
        let mut labels = room(v.n)?;
        for i in 0..v.n {
            clock.tick(2 * self.medoids.len())?;
            let row = v.row(i);
            let mut best = (u64::MAX, 0u32);
            for (p, &m) in self.medoids.iter().enumerate() {
                if row[m].key() < best.0 {
                    best = (row[m].key(), p as u32);
                }
            }
            labels.push(best.1);
        }
        let td_int = if v.int { self.td.int(v.base) } else { None };
        Ok(Clustering { medoids: self.medoids, labels, td: self.td.round(v.base), td_int, status, swaps, swapped, passes })
    }
}

fn swap<T: Entry, S: Sum>(v: &View<T>, start: Start, rule: Rule, max: u64, clock: &mut Clock) -> Result<Clustering, Error> {
    let medoids = begin::<T, S>(v, start, clock)?;
    let mut s = State::<S>::new(v, medoids, clock)?;
    let mut change = filled(s.medoids.len(), S::ZERO)?;
    let mut columns = Columns::new(v)?;
    let (mut swaps, mut swapped): (Vec<Swap>, u64) = (Vec::new(), 0);
    let mut passes = 0;
    // x of the last swap of the eager rule: once it comes round again, every other point was tried in vain
    let mut last = None;
    let status = 'all: loop {
        passes += 1;
        let mut best: Option<(S, usize, usize)> = None;
        for x in 0..v.n {
            if last == Some(x) {
                // (a pass that would stop before its first point isn't counted)
                passes -= (x == 0) as u64;
                break 'all Status::SwapOptimal;
            }
            if s.is[x] {
                clock.tick(1)?;
                continue;
            }
            let (c, p) = if rule == Rule::Pam {
                s.plain(v, x, clock)?
            } else {
                clock.tick(v.n + (s.medoids.len() + v.n / 8) * S::COST)?;
                match columns.get(v, x, clock)? {
                    Column::Row(r) => s.candidate(v, r.iter().map(|e| e.key()), &mut change),
                    Column::Keys(r) => s.candidate(v, r.iter().copied(), &mut change),
                }
            };
            if c >= best.map_or(S::ZERO, |b| b.0) {
                continue;
            }
            if rule != Rule::Eager {
                best = Some((c, x, p));
                continue;
            }
            if swapped >= max {
                break 'all Status::Limit;
            }
            let made = s.apply(v, x, p, c, clock)?;
            swapped += 1;
            if swaps.len() < v.listed {
                swaps.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
                swaps.push(made);
            }
            last = Some(x);
        }
        match best {
            Some(_) if swapped >= max => break Status::Limit,
            Some((c, x, p)) => {
                let made = s.apply(v, x, p, c, clock)?;
                swapped += 1;
                if swaps.len() < v.listed {
                    swaps.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
                    swaps.push(made);
                }
            }
            // (the eager rule without any swap so far)
            None if last.is_none() => break Status::SwapOptimal,
            None => {}
        }
    };
    s.finish(v, status, (swaps, swapped), passes, clock)
}

fn alternate<T: Entry, S: Sum>(v: &View<T>, start: Start, max: u64, clock: &mut Clock) -> Result<Clustering, Error> {
    let n = v.n;
    let mut medoids = begin::<T, S>(v, start, clock)?;
    medoids.sort_unstable();
    let mut is = v.check(&medoids, clock)?;
    let k = medoids.len();
    let mut label = filled(n, 0usize)?;
    let mut from = filled(k + 1, 0usize)?;
    let mut members = filled(n, 0usize)?;
    let mut sums = filled(n, S::ZERO)?;
    let mut passes = 0;
    let status = loop {
        passes += 1;
        // A medoid belongs to its own cluster: so the clusters are disjoint and not empty, and no point becomes the medoid of two.
        for i in 0..n {
            clock.tick(2 * k)?;
            let row = v.row(i);
            let mut best = (u64::MAX, 0);
            for (p, &m) in medoids.iter().enumerate() {
                if m == i {
                    best = (0, p);
                    break;
                }
                if row[m].key() < best.0 {
                    best = (row[m].key(), p);
                }
            }
            label[i] = best.1;
        }
        from.fill(0);
        for &l in &label {
            from[l + 1] += 1;
        }
        for p in 0..k {
            from[p + 1] += from[p];
        }
        // members of cluster p, ascending: members[from[p]..from[p + 1]]
        for (i, &l) in label.iter().enumerate() {
            clock.tick(4)?;
            members[from[l]] = i;
            from[l] += 1;
        }
        for p in (0..k).rev() {
            from[p + 1] = from[p];
        }
        from[0] = 0;
        let mut found = false;
        for p in 0..k {
            let c = &members[from[p]..from[p + 1]];
            let sums = &mut sums[..c.len()];
            for s in sums.iter_mut() {
                *s = S::ZERO;
            }
            for &i in c {
                clock.tick(c.len().saturating_mul(S::COST + 1))?;
                let row = v.row(i);
                for (s, &j) in sums.iter_mut().zip(c) {
                    *s = s.plus(v.term(i, row[j].key()));
                }
            }
            let old = c.binary_search(&medoids[p]).unwrap_or(0);
            let mut best = (sums[old], old);
            for (q, &s) in sums.iter().enumerate() {
                if s < best.0 {
                    best = (s, q);
                }
            }
            if best.1 != old {
                found = true;
                if passes > max {
                    break;
                }
                is[medoids[p]] = false;
                medoids[p] = c[best.1];
                is[medoids[p]] = true;
            }
        }
        if !found {
            break Status::Stable;
        }
        if passes > max {
            break Status::Limit;
        }
        // ascending again, so that ties go to the smallest index
        medoids.clear();
        for (i, _) in is.iter().enumerate().filter(|b| *b.1) {
            medoids.push(i);
        }
    };
    State::<S>::new(v, medoids, clock)?.finish(v, status, (Vec::new(), 0), passes, clock)
}

fn evaluate<T: Entry, S: Sum>(v: &View<T>, medoids: &[usize], clock: &mut Clock) -> Result<Clustering, Error> {
    let m = v.given(medoids, clock)?;
    State::<S>::new(v, m, clock)?.finish(v, Status::Evaluated, (Vec::new(), 0), 0, clock)
}

fn gap<T: Entry, S: Sum>(v: &View<T>, medoids: &[usize], clock: &mut Clock) -> Result<Gap, Error> {
    let m = v.given(medoids, clock)?;
    let s = State::<S>::new(v, m, clock)?;
    let mut values = room(v.n)?;
    // weights relative to a power of two near the largest one
    let top = v.w.iter().map(|w| w.1 + 64 - w.0.leading_zeros() as i32).zip(v.w).filter(|w| w.1 .0 != 0).map(|w| w.0).max().unwrap_or(0);
    let (mut sum, mut all) = (0.0, 0.0);
    for i in 0..v.n {
        clock.tick(16)?;
        let (a, b) = (s.dn[i], s.ds[i]);
        let g = if a == 0 || b == u64::MAX { 1.0 } else { T::difference(b, a) / T::value(b) };
        // (in two steps: 2^e alone would become 0 before the product does)
        let e = (v.w[i].1 - top).max(-1200);
        let w = v.w[i].0 as f64 * 2f64.powi(e / 2) * 2f64.powi(e - e / 2);
        sum += w * g;
        all += w;
        values.push(g);
    }
    Ok(Gap { values, mean: (all > 0.0).then(|| sum / all) })
}

fn clara<T: Entry, S: Sum>(v: &View<T>, k: usize, samples: &[Vec<usize>], max: u64, clock: &mut Clock) -> Result<(usize, Clustering), Error> {
    if k == 0 || k > v.n {
        return Err(Error::BadK);
    }
    if samples.is_empty() || samples.iter().any(|s| s.len() < k) {
        return Err(Error::BadSample);
    }
    for s in samples {
        clock.tick(v.n)?;
        distinct(s, v.n, clock)?;
    }
    let mut best: Option<(S, usize, Clustering)> = None;
    // (one buffer for the largest: matrices of growing sizes would leave holes that the next one doesn't fit into)
    let largest = samples.iter().map(Vec::len).max().unwrap_or(0);
    let mut d = room(largest.checked_mul(largest).ok_or(Error::OutOfMemory)?)?;
    for (number, sample) in samples.iter().enumerate() {
        let m = sample.len();
        let mut at = room(m)?;
        at.extend_from_slice(sample);
        at.sort_unstable();
        d.clear();
        let mut w = room(m)?;
        for &i in &at {
            clock.tick(2 * m)?;
            let row = v.row(i);
            d.extend(at.iter().map(|&j| row[j]));
            w.push(v.w[i]);
        }
        // (a part of a matrix that isn't symmetric is read by columns, even if it happens to be symmetric)
        let part = View { d: &d, n: m, w: &w, symmetric: v.symmetric, int: v.int, base: v.base, listed: v.listed };
        let mut r = swap::<T, S>(&part, Start::Build(k), Rule::Fast, max, clock)?;
        for x in r.medoids.iter_mut() {
            *x = at[*x];
        }
        for s in r.swaps.iter_mut() {
            (s.removed, s.added) = (at[s.removed], at[s.added]);
        }
        let state = State::<S>::new(v, r.medoids, clock)?;
        if best.as_ref().is_none_or(|b| state.td < b.0) {
            let status = if r.status == Status::Limit { Status::Limit } else { Status::Evaluated };
            best = Some((state.td, number, state.finish(v, status, (r.swaps, r.swapped), r.passes, clock)?));
        }
    }
    best.map(|b| (b.1, b.2)).ok_or(Error::BadSample)
}

fn exact<T: Entry, S: Sum>(v: &View<T>, k: usize, max: u64, clock: &mut Clock) -> Result<Clustering, Error> {
    let n = v.n;
    if k == 0 || k > n {
        return Err(Error::BadK);
    }
    // A good solution to prune with. It doesn't take part in ties: the first optimal set in lexicographic order is found again.
    let first = begin::<T, S>(v, Start::Build(k), clock)?;
    let mut best = State::<S>::new(v, first, clock)?.td;
    let mut found: Option<Vec<usize>> = None;
    // rest[j n + i]: the least distance from i to any of the points j, j + 1, ..., n - 1
    let mut rest = filled((n + 1) * n, u64::MAX)?;
    for j in (0..n).rev() {
        clock.tick(4 * n)?;
        for i in 0..n {
            rest[j * n + i] = rest[(j + 1) * n + i].min(v.d[i * n + j].key());
        }
    }
    // near[c n + i]: the least distance from i to the first c chosen points
    let mut near = filled((k + 1) * n, u64::MAX)?;
    let mut chosen: Vec<usize> = room(k)?;
    let mut nodes = 0u64;
    let mut next = 0;
    loop {
        let c = chosen.len();
        // Complete, no room for the points still to choose, or no hope: back to the last choice, and take the point after it.
        let mut back = c == k || n - next < k - c;
        if !back {
            clock.tick(n * (S::COST + 2))?;
            let (now, r) = (&near[c * n..(c + 1) * n], &rest[next * n..(next + 1) * n]);
            let mut bound = S::ZERO;
            for (i, (&a, &b)) in now.iter().zip(r).enumerate() {
                bound = bound.plus(v.term(i, a.min(b)));
            }
            back = bound > best || (found.is_some() && bound == best);
        }
        if back {
            match chosen.pop() {
                Some(x) => next = x + 1,
                None => break,
            }
            continue;
        }
        if nodes == max {
            return Err(Error::NodeLimit);
        }
        nodes += 1;
        clock.tick(n * (S::COST + 3))?;
        let (done, new) = near.split_at_mut((c + 1) * n);
        for (i, (a, b)) in done[c * n..].iter().zip(&mut new[..n]).enumerate() {
            *b = (*a).min(v.d[i * n + next].key());
        }
        chosen.push(next);
        next += 1;
        if chosen.len() == k {
            let mut td = S::ZERO;
            for (i, &a) in new[..n].iter().enumerate() {
                td = td.plus(v.term(i, a));
            }
            if td < best || (found.is_none() && td == best) {
                best = td;
                let mut f = room(k)?;
                f.extend_from_slice(&chosen);
                found = Some(f);
            }
        }
    }
    let m = found.ok_or(Error::BadK)?;
    State::<S>::new(v, m, clock)?.finish(v, Status::Optimal, (Vec::new(), 0), nodes, clock)
}
