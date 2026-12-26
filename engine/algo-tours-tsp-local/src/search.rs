//! Local search on symmetric instances: 2-opt, Or-opt, Lin-Kernighan chains, kicks, certification.

use crate::metric::{Closed, Metric, Num, Ticker};
use crate::tour::Tour;
use std::collections::VecDeque;

#[derive(Clone, Copy)]
pub struct Moves {
    pub two: bool,
    pub or: bool,
    pub lk: bool,
}

/// How many alternatives a Lin-Kernighan search tries on its first levels; one on the others.
const BREADTH: [usize; 2] = [5, 3];
const MAX_BREADTH: usize = 5;
/// A log after a kick may have this many steps more than the tour has cities.
const LOG: usize = 1000;
/// The longest segment moved by a double bridge.
pub const KICK_SEGMENT: usize = 30;

#[derive(Clone, Copy)]
enum Move {
    /// Edges (a,b), (c,d) become (a,c), (b,d).
    Two([u32; 4]),
    /// The segment s..e between p and q goes between c and d, s next to c.
    Segment { p: u32, s: u32, e: u32, q: u32, c: u32, d: u32 },
}

/// A step of a chain: the path end e is joined to c, the edge (x,c) goes, x is the new end.
#[derive(Clone, Copy)]
struct Step<C> {
    value: C,
    c: u32,
    x: u32,
}

/// The first two steps of a chain at once, where the first alone gives no path. e is joined to c, c loses
/// its other neighbour t4, t4 is joined to t5, and t5 loses t6, the new end.
#[derive(Clone, Copy)]
struct Double<C> {
    value: C,
    c: u32,
    t4: u32,
    t5: u32,
    t6: u32,
    after: bool,
}

/// Keeps the best few items by value, first come first served among equals.
struct Few<T, C> {
    v: Vec<(C, T)>,
    cap: usize,
}
impl<T, C: Num> Few<T, C> {
    fn new(cap: usize) -> Self {
        Few { v: Vec::with_capacity(cap + 1), cap }
    }
    fn offer(&mut self, value: C, t: T) {
        if self.v.len() == self.cap && !self.v.last().is_some_and(|w| value > w.0) {
            return;
        }
        let at = self.v.iter().position(|w| value > w.0).unwrap_or(self.v.len());
        self.v.insert(at, (value, t));
        self.v.truncate(self.cap);
    }
}

pub struct Search<'m, 'c, 't, M: Metric> {
    t: Closed<'m, M>,
    points: Option<&'m [[f64; 3]]>,
    lists: Vec<u32>,
    k: usize,
    moves: Moves,
    max_depth: usize,
    pub tour: Tour,
    thr: M::C,
    /// The threshold with which all cities were last searched.
    searched: M::C,
    queue: VecDeque<u32>,
    queued: Vec<bool>,
    /// 2-opt steps since the last commit point, for undoing.
    log: Vec<[u32; 4]>,
    /// How long the log after a kick may get.
    longest: usize,
    /// The tour before a kick, and the cities of the steps since then, once the log has become long.
    shelved: Option<(Tour, Vec<u32>)>,
    /// Edges added by the current chain.
    added: Vec<(u32, u32)>,
    gain: M::C,
    pub count: u64,
    pub ticker: &'t mut Ticker<'c>,
}

impl<'m, 'c, 't, M: Metric> Search<'m, 'c, 't, M> {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        t: Closed<'m, M>,
        points: Option<&'m [[f64; 3]]>,
        lists: Vec<u32>,
        k: usize,
        moves: Moves,
        max_depth: usize,
        order: Vec<u32>,
        ticker: &'t mut Ticker<'c>,
    ) -> Self {
        let nodes = t.nodes();
        Search {
            t,
            points,
            lists,
            k,
            moves,
            max_depth,
            tour: Tour::new(order),
            thr: M::C::ZERO,
            searched: M::C::ZERO,
            queue: VecDeque::new(),
            queued: vec![false; nodes],
            log: vec![],
            longest: LOG + nodes,
            shelved: None,
            added: vec![],
            gain: M::C::ZERO,
            count: 0,
            ticker,
        }
    }

    /// The listed neighbour number i of c; the joint, when there is one, comes first.
    #[inline]
    fn near(&self, c: u32, i: usize) -> Option<u32> {
        let joint = (self.t.joint != crate::metric::NONE) as usize;
        if c == self.t.joint {
            return None;
        }
        if i < joint {
            return Some(self.t.joint);
        }
        if i - joint < self.k {
            Some(self.lists[c as usize * self.k + i - joint])
        } else {
            None
        }
    }

    fn push(&mut self, c: u32) {
        if !std::mem::replace(&mut self.queued[c as usize], true) {
            self.queue.push_back(c);
        }
    }

    fn apply(&mut self, m: [u32; 4]) {
        self.tour.two_opt(m);
        self.log.push(m);
    }

    fn undo_to(&mut self, mark: usize) {
        while self.log.len() > mark {
            if let Some([a, b, c, d]) = self.log.pop() {
                self.tour.two_opt([a, c, b, d]);
            }
        }
    }

    /// Empties a long log, so that a search after a kick needs no more memory than a multiple of n: keeps the tour
    /// it would lead back to, and its cities by their first appearance.
    fn shelve(&mut self) {
        let (old, mut cities) = self.shelved.take().unwrap_or_else(|| {
            let mut old = Tour::new(self.tour.order().to_vec());
            self.log.iter().rev().for_each(|&[a, b, c, d]| old.two_opt([a, c, b, d]));
            self.tour.steps += std::mem::take(&mut old.steps);
            (old, vec![])
        });
        let mut seen = vec![false; self.tour.len()];
        cities.iter().for_each(|&c| seen[c as usize] = true);
        for c in self.log.drain(..).flatten() {
            if !std::mem::replace(&mut seen[c as usize], true) {
                cities.push(c);
            }
        }
        self.shelved = Some((old, cities));
    }

    /// Accepts everything logged since `mark`.
    fn commit(&mut self, mark: usize, gain: M::C) {
        self.gain = self.gain + gain;
        self.count += 1;
        for i in mark..self.log.len() {
            for c in self.log[i] {
                self.push(c);
            }
        }
    }

    // ---- 2-opt and Or-opt moves at a city ----

    /// The distance from b within which SPEC.md's argument needs its partners c.
    fn radius(&self, b: u32) -> M::C {
        let mut r = M::C::ZERO;
        for forward in [false, true] {
            let a = self.tour.step(b, forward);
            if self.t.fixed(a, b) {
                continue;
            }
            let dab = self.t.d(a, b);
            r = if dab > r { dab } else { r };
            if self.moves.or {
                for base in self.segments(a, b, forward).into_iter().flatten().map(|s| s.2) {
                    r = if base > r { base } else { r };
                }
            }
        }
        r
    }

    /// The segments of 1, 2, 3 cities that begin at s, next to p, as (e, q, gain of taking it out). `toward_p` is
    /// the direction from s to p. None where the segment is too long or its edge is fixed.
    #[inline]
    fn segments(&self, p: u32, s: u32, toward_p: bool) -> [Option<(u32, u32, M::C)>; 3] {
        let mut out = [None; 3];
        let dps = self.t.d(p, s);
        let mut e = s;
        for (len, slot) in out.iter_mut().enumerate() {
            let q = self.tour.step(e, !toward_p);
            if len + 3 > self.tour.len() || q == p {
                break;
            }
            if !self.t.fixed(e, q) {
                *slot = Some((e, q, dps + self.t.d(e, q) - self.t.d(p, q)));
            }
            e = q;
        }
        out
    }

    /// The best move that adds an edge from b to one of `cands` (sorted by cost if `sorted`).
    fn best_move(
        &self,
        b: u32,
        cands: &mut dyn Iterator<Item = u32>,
        sorted: bool,
        steps: &mut usize,
    ) -> Option<(M::C, Move)> {
        let t = &self.t;
        let tour = &self.tour;
        let mut best: Option<(M::C, Move)> = None;
        let mut offer = |g: M::C, m: Move| {
            if g > best.as_ref().map_or(self.thr, |x| x.0) {
                best = Some((g, m));
            }
        };
        let sides = [false, true].map(|fw| {
            let a = tour.step(b, fw);
            let ok = !t.fixed(a, b);
            let segs = if ok && self.moves.or { self.segments(a, b, fw) } else { [None; 3] };
            (fw, a, ok, t.d(a, b), segs)
        });
        let far = self.radius(b);
        // is x among s and the len cities that follow it away from p?
        let inside = |x: u32, s: u32, len: usize, toward_p: bool| tour.offset(s, x, !toward_p) <= len;
        for c in cands {
            let dbc = t.d(b, c);
            *steps += 1;
            if dbc >= far {
                if sorted {
                    break;
                }
                continue;
            }
            if c == b {
                continue;
            }
            let around = [tour.pred(c), tour.succ(c)];
            let dc = [t.d(c, around[0]), t.d(c, around[1])];
            for &(fw, a, ok, dab, ref segs) in &sides {
                if !ok {
                    continue;
                }
                let near = dbc < dab;
                if near && self.moves.two {
                    let d = around[fw as usize];
                    if d != b && c != a && !t.fixed(c, d) {
                        offer(dab + dc[fw as usize] - dbc - t.d(a, d), Move::Two([a, b, d, c]));
                    }
                }
                if !self.moves.or {
                    continue;
                }
                for (len, s) in segs.iter().enumerate() {
                    let &Some((e, q, base)) = s else { continue };
                    if !(near || dbc < base) || inside(c, b, len, fw) {
                        continue;
                    }
                    for side in 0..2 {
                        let d = around[side];
                        if inside(d, b, len, fw) || t.fixed(c, d) {
                            continue;
                        }
                        let g = base + dc[side] - dbc - t.d(e, d);
                        offer(g, Move::Segment { p: a, s: b, e, q, c, d });
                    }
                }
                if near {
                    // a segment that begins at c goes between b and a
                    for toward_p in [false, true] {
                        let p = around[toward_p as usize];
                        if t.fixed(p, c) {
                            continue;
                        }
                        for (len, s) in self.segments(p, c, toward_p).iter().enumerate() {
                            let &Some((e, q, base)) = s else { continue };
                            if inside(a, c, len, toward_p) || inside(b, c, len, toward_p) {
                                continue;
                            }
                            let g = base + dab - dbc - t.d(e, a);
                            offer(g, Move::Segment { p, s: c, e, q, c: b, d: a });
                        }
                    }
                }
            }
        }
        best
    }

    fn perform(&mut self, m: Move) {
        match m {
            Move::Two(m) => self.apply(m),
            Move::Segment { p, s, e, q, c, d } => {
                // p s..e q .. u v becomes p u..q e..s v, then p q..u e..s v, then p q..u s..e v
                let forward = self.tour.succ(p) == s;
                let (u, v) = if self.tour.step(c, forward) == d { (c, d) } else { (d, c) };
                self.apply([p, s, u, v]);
                if u != q {
                    self.apply([p, u, q, e]);
                }
                if u == c && s != e {
                    self.apply([u, e, s, v]);
                }
            }
        }
    }

    /// One improving 2-opt or Or-opt move at b from the neighbour lists.
    fn local_move(&mut self, b: u32) -> bool {
        let mut steps = 0;
        let found = {
            let mut i = 0;
            let mut it = std::iter::from_fn(|| {
                i += 1;
                self.near(b, i - 1)
            });
            self.best_move(b, &mut it, true, &mut steps)
        };
        self.ticker.tick(1 + steps);
        let Some((g, m)) = found else { return false };
        let mark = self.log.len();
        self.perform(m);
        self.commit(mark, g);
        true
    }

    // ---- Lin-Kernighan chains ----

    fn is_added(&self, u: u32, v: u32) -> bool {
        self.added.iter().any(|&(x, y)| (x, y) == (u, v) || (x, y) == (v, u))
    }

    /// The best steps from the path t1 .. e, where `g` = removed minus added so far.
    fn steps_from(&self, t1: u32, e: u32, g: M::C, floor: M::C, cap: usize) -> Few<Step<M::C>, M::C> {
        let mut few = Few::new(cap);
        // the path runs from e away from t1; x is the neighbour of c on the side of e
        let forward = self.tour.succ(t1) == e;
        let mut i = 0;
        while let Some(c) = self.near(e, i) {
            i += 1;
            let left = g - self.t.d(e, c);
            if !(left > floor) {
                break;
            }
            let x = self.tour.step(c, !forward);
            if c == t1 || x == e || self.t.fixed(x, c) || self.is_added(x, c) {
                continue;
            }
            let value = left + self.t.d(x, c);
            few.offer(value, Step { value, c, x });
        }
        few
    }

    fn doubles_from(&mut self, t1: u32, e: u32, g: M::C) -> Few<Double<M::C>, M::C> {
        let mut few = Few::new(MAX_BREADTH);
        let forward = self.tour.succ(t1) == e;
        let mut i = 0;
        while let Some(c) = self.near(e, i) {
            i += 1;
            let left = g - self.t.d(e, c);
            if !(left > self.thr) {
                break;
            }
            if c == t1 || self.tour.step(c, !forward) == e {
                continue;
            }
            let t4 = self.tour.step(c, forward);
            if self.t.fixed(c, t4) {
                continue;
            }
            let left = left + self.t.d(c, t4);
            let reach = self.tour.offset(e, c, forward);
            let mut j = 0;
            while let Some(t5) = self.near(t4, j) {
                j += 1;
                let left = left - self.t.d(t4, t5);
                if !(left > self.thr) {
                    break;
                }
                if t5 == c || self.tour.offset(e, t5, forward) > reach {
                    continue;
                }
                for after in [true, false] {
                    if !after && t5 == e {
                        continue;
                    }
                    let t6 = self.tour.step(t5, after == forward);
                    if (!after && t6 == e) || self.t.fixed(t5, t6) {
                        continue;
                    }
                    let value = left + self.t.d(t5, t6);
                    few.offer(value, Double { value, c, t4, t5, t6, after });
                }
            }
            if self.ticker.tick(1 + j) {
                break;
            }
        }
        few
    }

    /// Follows the best steps from the end e. If a tour better than `best` comes up, or `best` was
    /// already an improvement, the best one is committed.
    fn deepen(&mut self, t1: u32, mut e: u32, mut g: M::C, base: usize, mut best: M::C) -> bool {
        let mut best_at = self.log.len();
        let mut found = best > self.thr;
        while self.added.len() < self.max_depth {
            let few = self.steps_from(t1, e, g, best, 1);
            let Some(&(_, Step { value, c, x })) = few.v.first() else { break };
            self.apply([t1, e, x, c]);
            self.added.push((e, c));
            // (each candidate is looked for among the added edges)
            let looked = self.k + self.k * self.added.len() / 16;
            let stop = self.ticker.tick(looked + std::mem::take(&mut self.tour.steps));
            (e, g) = (x, value);
            let closed = g - self.t.d(e, t1);
            if closed > best {
                best = closed;
                best_at = self.log.len();
                found = true;
            }
            if stop {
                break;
            }
        }
        if found {
            self.undo_to(best_at);
            self.commit(base, best);
        }
        found
    }

    /// After a step to the end e: go on from there. Commits and returns true on success.
    fn go_on(&mut self, t1: u32, e: u32, g: M::C, base: usize, level: usize) -> bool {
        let closed = g - self.t.d(e, t1);
        if closed > self.thr {
            return self.deepen(t1, e, g, base, closed);
        }
        if level < BREADTH.len() {
            self.level(t1, e, g, base, level)
        } else {
            self.deepen(t1, e, g, base, self.thr)
        }
    }

    fn level(&mut self, t1: u32, e: u32, g: M::C, base: usize, level: usize) -> bool {
        if self.added.len() >= self.max_depth {
            return false;
        }
        let few = self.steps_from(t1, e, g, self.thr, BREADTH[level]);
        if self.ticker.tick(self.k + std::mem::take(&mut self.tour.steps)) {
            return false;
        }
        let (mark, kept) = (self.log.len(), self.added.len());
        for &(_, Step { value, c, x }) in &few.v {
            self.apply([t1, e, x, c]);
            self.added.push((e, c));
            if self.go_on(t1, x, value, base, level + 1) {
                return true;
            }
            self.undo_to(mark);
            self.added.truncate(kept);
        }
        if level > 0 {
            return false;
        }
        let few = self.doubles_from(t1, e, g);
        if self.ticker.hit {
            return false;
        }
        for &(_, Double { value, c, t4, t5, t6, after }) in &few.v {
            if after {
                // t1 e..t5 t6..c t4 becomes t1 t6..c e..t5 t4
                self.apply([t1, e, c, t4]);
                if t6 != c {
                    self.apply([t1, c, t6, t5]);
                }
                if t5 != e {
                    self.apply([c, t5, e, t4]);
                }
            } else {
                // t1 e..t6 t5..c t4 becomes t1 t6..e c..t5 t4
                self.apply([t1, e, t6, t5]);
                self.apply([e, t5, c, t4]);
            }
            self.added.extend([(e, c), (t4, t5)]);
            if self.go_on(t1, t6, value, base, level + 2) {
                return true;
            }
            self.undo_to(mark);
            self.added.truncate(kept);
        }
        false
    }

    fn chain(&mut self, t1: u32) -> bool {
        for e in [self.tour.succ(t1), self.tour.pred(t1)] {
            if self.t.fixed(t1, e) {
                continue;
            }
            self.added.clear();
            let g = self.t.d(t1, e);
            if g > self.thr && self.level(t1, e, g, self.log.len(), 0) {
                return true;
            }
        }
        false
    }

    // ---- the drivers ----

    /// Works off the queue. False if cancelled; the tour is then still a valid, improved one.
    fn drain(&mut self, keep_log: bool) -> bool {
        while let Some(c) = self.queue.pop_front() {
            self.queued[c as usize] = false;
            loop {
                if self.ticker.tick(1 + std::mem::take(&mut self.tour.steps)) {
                    return false;
                }
                let better = self.moves.lk && self.chain(c) || self.local_move(c);
                if !keep_log {
                    self.log.clear();
                } else if self.log.len() > self.longest {
                    self.shelve();
                }
                if !better {
                    break;
                }
            }
        }
        true
    }

    /// The search from the neighbour lists, over all cities, again if the tour became so much shorter that the
    /// threshold is outdated. `length` recomputes the tour length. False if cancelled.
    pub fn descend(&mut self, length: &dyn Fn(&[u32]) -> M::C) -> bool {
        self.thr = M::C::threshold(length(self.tour.order()));
        loop {
            for i in 0..self.tour.len() {
                self.push(self.tour.at(i));
            }
            if !self.drain(false) {
                return false;
            }
            self.searched = self.thr;
            let now = M::C::threshold(length(self.tour.order()));
            if !now.outdates(self.thr) {
                return true;
            }
            self.thr = now;
        }
    }

    /// Scans the whole neighbourhood of 2-opt and Or-opt moves until nothing is found. False if cancelled.
    pub fn certify(&mut self, length: &dyn Fn(&[u32]) -> M::C) -> bool {
        let mut cands: Vec<u32> = vec![];
        loop {
            self.thr = M::C::threshold(length(self.tour.order()));
            let mut clean = true;
            for b in 0..self.t.m.n() as u32 {
                loop {
                    let mut steps = 0;
                    let r = self.radius(b);
                    let found = if let (Some(tree), Some(p)) = (self.t.m.tree(), self.points) {
                        cands.clear();
                        if self.t.joint != crate::metric::NONE {
                            cands.push(self.t.joint);
                        }
                        let p = &p[b as usize];
                        steps += tree.visit(|n| self.t.m.lo(n.near(p)) < r, |c| cands.push(c));
                        self.best_move(b, &mut cands.iter().copied(), false, &mut steps)
                    } else {
                        self.best_move(b, &mut (0..self.t.nodes() as u32), false, &mut steps)
                    };
                    if self.ticker.tick(1 + steps + std::mem::take(&mut self.tour.steps)) {
                        return false;
                    }
                    let Some((g, m)) = found else { break };
                    clean = false;
                    self.log.clear();
                    self.perform(m);
                    self.commit(0, g);
                    if !self.drain(false) {
                        return false;
                    }
                }
            }
            if clean {
                return true;
            }
        }
    }

    /// `kicks` double bridges, each followed by a local search. Returns how many were done.
    pub fn kick(&mut self, kicks: u64, seed: u64, length: &dyn Fn(&[u32]) -> M::C) -> u64 {
        let n = self.tour.len();
        let mut shortest = length(self.tour.order());
        let mut rng = SplitMix64(seed);
        for done in 0..kicks {
            // (a kick that is kept has the length computed again)
            if self.ticker.tick(20 + n / 4) {
                return done;
            }
            let (at, len) = crate::asym::kick_place(&mut rng, n);
            // a | b1..b2 | c1..c2 | d1..d2 | f becomes a | d1..d2 | c1..c2 | b1..b2 | f
            let a = self.tour.at(at);
            let (b1, b2) = (self.tour.at(at + 1), self.tour.at(at + len[0]));
            let (c1, c2) = (self.tour.at(at + len[0] + 1), self.tour.at(at + len[0] + len[1]));
            let sum = len[0] + len[1] + len[2];
            let (d1, d2) = (self.tour.at(at + len[0] + len[1] + 1), self.tour.at(at + sum));
            let f = self.tour.at(at + sum + 1);
            let t = &self.t;
            if t.fixed(a, b1) || t.fixed(b2, c1) || t.fixed(c2, d1) || t.fixed(d2, f) {
                continue;
            }
            let removed = t.d(a, b1) + t.d(b2, c1) + t.d(c2, d1) + t.d(d2, f);
            let new = t.d(a, d1) + t.d(d2, c1) + t.d(c2, b1) + t.d(b2, f);
            // the kicked tour is at most this long; its edges can be longer than the whole old tour
            let own = M::C::threshold(shortest);
            self.thr = M::C::threshold(shortest + new);
            self.log.clear();
            self.shelved = None;
            self.gain = removed - new;
            let count = self.count;
            self.apply([a, b1, d2, f]);
            if d1 != d2 {
                self.apply([a, d2, d1, c2]);
            }
            if c1 != c2 {
                self.apply([d2, c2, c1, b2]);
            }
            if b1 != b2 {
                self.apply([c2, b2, b1, f]);
            }
            let ends = [a, b1, b2, c1, c2, d1, d2, f];
            ends.into_iter().for_each(|c| self.push(c));
            let mut finished = self.drain(true);
            // without the long new edges the threshold is too large, and the gain computed with them inexact
            while finished && M::C::threshold(shortest - self.gain).outdates(self.thr) {
                let now = length(self.tour.order());
                self.gain = shortest - now;
                if !M::C::threshold(now).outdates(self.thr) {
                    break;
                }
                self.thr = M::C::threshold(now);
                ends.into_iter().for_each(|c| self.push(c));
                let cities = self.shelved.as_ref().map_or(vec![], |s| s.1.clone());
                cities.into_iter().for_each(|c| self.push(c));
                for i in 0..self.log.len() {
                    self.log[i].into_iter().for_each(|c| self.push(c));
                }
                finished = self.drain(true);
            }
            if !finished || !M::C::accept(self.gain, own, &mut shortest, || length(self.tour.order())) {
                match self.shelved.take() {
                    Some((old, _)) => self.tour = old,
                    None => self.undo_to(0),
                }
                self.count = count;
            }
            if !finished {
                return done;
            }
            if M::C::threshold(shortest).outdates(self.searched) {
                if !self.descend(length) {
                    return done + 1;
                }
                shortest = length(self.tour.order());
            }
        }
        kicks
    }
}

/// Steele, Lea and Flood's generator, with the output function mix64variant13.
pub struct SplitMix64(pub u64);
impl SplitMix64 {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    /// A number below n, by the high half of a product.
    pub fn below(&mut self, n: usize) -> usize {
        ((self.next() as u128 * n as u128) >> 64) as usize
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metric::{MatrixOf, NONE};

    /// A log that is put away at once: a kick that is not kept still leads back to the old tour, and one that is kept
    /// to a tour of the length it was counted with.
    #[test]
    fn shelved_logs() {
        let n = 60;
        let mut rng = SplitMix64(5);
        let mut a = vec![0.0; n * n];
        for i in 0..n {
            for j in 0..i {
                // (some edges are so long that a kick with one is followed by a second search)
                let x = if rng.below(4) == 0 { 1e9 } else { 1.0 + rng.below(1000) as f64 / 7.0 };
                (a[i * n + j], a[j * n + i]) = (x, x);
            }
        }
        let m = MatrixOf { n, a: &a };
        let t = Closed { m: &m, joint: NONE, start: NONE, end: NONE };
        let length = |o: &[u32]| (0..n).map(|i| t.d(o[i], o[(i + 1) % n])).sum::<f64>();
        let mut never = || false;
        let mut ticker = Ticker::new(&mut never);
        let lists = crate::tree::neighbor_lists(&m, None, 10, &mut |_| false).unwrap();
        let moves = Moves { two: true, or: true, lk: true };
        let mut s = Search::new(t, None, lists, 10, moves, 50, (0..n as u32).collect(), &mut ticker);
        s.longest = 0;
        assert!(s.descend(&length));
        let edges = |o: &[u32]| {
            let mut e: Vec<_> = (0..n).map(|i| (o[i].min(o[(i + 1) % n]), o[i].max(o[(i + 1) % n]))).collect();
            e.sort_unstable();
            e
        };
        let (mut kept, mut refused, first) = (0, 0, length(s.tour.order()));
        for seed in 0..500 {
            let (before, old) = (length(s.tour.order()), edges(s.tour.order()));
            assert_eq!(s.kick(1, seed, &length), 1);
            if length(s.tour.order()) < before {
                kept += 1;
            } else {
                assert_eq!(edges(s.tour.order()), old);
                refused += 1;
            }
        }
        assert!(kept > 2 && refused > 100 && length(s.tour.order()) < first, "{kept} {refused}");
    }

    /// The outputs for the seed 1234567, from the generator written out in check/reference.py.
    #[test]
    fn splitmix64() {
        let mut r = SplitMix64(1234567);
        let want = [
            6457827717110365317,
            3203168211198807973,
            9817491932198370423,
            4593380528125082431,
            16408922859458223821,
        ];
        assert_eq!([0; 5].map(|_| r.next()), want);
    }
}
