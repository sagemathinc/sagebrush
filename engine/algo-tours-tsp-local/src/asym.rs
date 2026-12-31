//! Segment insertion without reversal, for asymmetric matrices. Every search looks at all places.

use crate::metric::{Closed, Metric, Num, Ticker};
use crate::search::SplitMix64;
use std::collections::VecDeque;

pub struct Directed<'m, 'c, 't, M: Metric> {
    pub t: Closed<'m, M>,
    pub order: Vec<u32>,
    pos: Vec<u32>,
    thr: M::C,
    /// The threshold with which all cities were last searched.
    searched: M::C,
    /// The cities at the places changed since the last kick.
    touched: Vec<u32>,
    gain: M::C,
    pub count: u64,
    pub ticker: &'t mut Ticker<'c>,
}

impl<'m, 'c, 't, M: Metric> Directed<'m, 'c, 't, M> {
    pub fn new(t: Closed<'m, M>, order: Vec<u32>, ticker: &'t mut Ticker<'c>) -> Self {
        let pos = vec![0; order.len()];
        let zero = M::C::ZERO;
        let mut s = Directed { t, order, pos, thr: zero, searched: zero, touched: vec![], gain: zero, count: 0, ticker };
        s.index();
        s
    }

    fn index(&mut self) {
        for (i, &c) in self.order.iter().enumerate() {
            self.pos[c as usize] = i as u32;
        }
    }

    fn at(&self, i: usize) -> u32 {
        self.order[i % self.order.len()]
    }

    /// Makes the best improving insertion of a segment that begins at s; returns the cities at the changed places.
    fn improve(&mut self, s: u32) -> Option<[u32; 6]> {
        let n = self.order.len();
        let i = self.pos[s as usize] as usize;
        let p = self.at(i + n - 1);
        if n < 3 || self.t.fixed_arc(p, s) {
            return None;
        }
        let dps = self.t.d(p, s);
        let mut segs = [None; 3];
        for (len, slot) in segs.iter_mut().enumerate().take(n - 2) {
            let (e, q) = (self.at(i + len), self.at(i + len + 1));
            if !self.t.fixed_arc(e, q) {
                *slot = Some((e, dps + self.t.d(e, q) - self.t.d(p, q)));
            }
        }
        let mut best = (self.thr, None);
        // the arc from place i + j to the next one, all outside the segment
        for j in 1..n - 1 {
            let (c, d) = (self.at(i + j), self.at(i + j + 1));
            if self.t.fixed_arc(c, d) {
                continue;
            }
            let part = self.t.d(c, d) - self.t.d(c, s);
            for (len, seg) in segs.iter().enumerate().take(j) {
                if let &Some((e, base)) = seg {
                    let g = base + part - self.t.d(e, d);
                    if g > best.0 {
                        best = (g, Some((len, j, e, c, d)));
                    }
                }
            }
        }
        let (g, Some((len, j, e, c, d))) = best else { return None };
        let q = self.at(i + len + 1);
        self.order.rotate_left(i);
        self.order[..=j].rotate_left(len + 1);
        self.index();
        self.gain = self.gain + g;
        self.count += 1;
        Some([p, s, e, q, c, d])
    }

    /// Works off the queue; false if cancelled.
    fn drain(&mut self, queue: &mut VecDeque<u32>) -> bool {
        let mut queued = vec![false; self.order.len()];
        queue.iter().for_each(|&c| queued[c as usize] = true);
        while let Some(s) = queue.pop_front() {
            queued[s as usize] = false;
            loop {
                if self.ticker.tick(self.order.len()) {
                    return false;
                }
                let Some(ends) = self.improve(s) else { break };
                self.touched.extend(ends);
                // (no more than a multiple of n, however many moves there are)
                if self.touched.len() > 4 * self.order.len() + 64 {
                    self.touched.sort_unstable();
                    self.touched.dedup();
                }
                for c in ends {
                    if !std::mem::replace(&mut queued[c as usize], true) {
                        queue.push_back(c);
                    }
                }
            }
        }
        true
    }

    /// Scans all insertions until none improves; false if cancelled.
    pub fn certify(&mut self, length: &dyn Fn(&[u32]) -> M::C) -> bool {
        loop {
            self.thr = M::C::threshold(length(&self.order));
            let before = self.count;
            if !self.drain(&mut (0..self.order.len() as u32).collect()) {
                return false;
            }
            self.touched.clear();
            if self.count == before {
                self.searched = self.thr;
                return true;
            }
        }
    }

    pub fn kick(&mut self, kicks: u64, seed: u64, length: &dyn Fn(&[u32]) -> M::C) -> u64 {
        let n = self.order.len();
        let mut shortest = length(&self.order);
        let mut rng = SplitMix64(seed);
        for done in 0..kicks {
            let (at, len) = kick_place(&mut rng, n);
            let (x, y, z) = (len[0], len[0] + len[1], len[0] + len[1] + len[2]);
            let ends = [at, at + 1, at + x, at + x + 1, at + y, at + y + 1, at + z, at + z + 1].map(|i| self.at(i));
            let [a, b1, b2, c1, c2, d1, d2, f] = ends;
            let t = &self.t;
            if t.fixed_arc(a, b1) || t.fixed_arc(b2, c1) || t.fixed_arc(c2, d1) || t.fixed_arc(d2, f) {
                continue;
            }
            let removed = t.d(a, b1) + t.d(b2, c1) + t.d(c2, d1) + t.d(d2, f);
            let new = t.d(a, d1) + t.d(d2, c1) + t.d(c2, b1) + t.d(b2, f);
            self.gain = removed - new;
            // as in search.rs
            let own = M::C::threshold(shortest);
            self.thr = M::C::threshold(shortest + new);
            let (old, count) = (self.order.clone(), self.count);
            self.order.rotate_left((at + 1) % n);
            let part = self.order[..z].to_vec();
            let turned = part[y..].iter().chain(&part[x..y]).chain(&part[..x]);
            self.order.iter_mut().zip(turned).for_each(|(o, &c)| *o = c);
            self.index();
            self.touched.clear();
            self.touched.extend(ends);
            let mut finished = self.drain(&mut ends.into_iter().collect());
            while finished && M::C::threshold(shortest - self.gain).outdates(self.thr) {
                let now = length(&self.order);
                self.gain = shortest - now;
                if !M::C::threshold(now).outdates(self.thr) {
                    break;
                }
                self.thr = M::C::threshold(now);
                self.touched.sort_unstable();
                self.touched.dedup();
                finished = self.drain(&mut self.touched.iter().copied().collect());
            }
            if !finished || !M::C::accept(self.gain, own, &mut shortest, || length(&self.order)) {
                self.order = old;
                self.index();
                self.count = count;
            }
            if !finished {
                return done;
            }
            if M::C::threshold(shortest).outdates(self.searched) {
                if !self.certify(length) {
                    return done + 1;
                }
                shortest = length(&self.order);
            }
        }
        kicks
    }
}

/// The place of a double bridge in a tour of n >= 8 nodes: the node before the first segment, and the
/// lengths of the three segments.
pub fn kick_place(rng: &mut SplitMix64, n: usize) -> (usize, [usize; 3]) {
    let longest = crate::search::KICK_SEGMENT.min((n - 2) / 3);
    (rng.below(n), [0; 3].map(|_| 1 + rng.below(longest)))
}
