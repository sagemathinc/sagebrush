//! The order-statistic structure: rows are cut into chunks of about two windows, each chunk is sorted once,
//! and the window is a set of ranks: a bitmap with a Fenwick tree over its words. Insert, delete, select
//! and count are O(log w). SPEC.md, "Cost", proves that all chunks together sort at most 4n + 64 rows.

use crate::{Error, Poll};

pub(crate) const MISSING: u32 = u32::MAX;
const LEAST: usize = 32; // a chunk covers at least twice this many rows, one or two words
const RUN: usize = 1 << 16; // sorted between two polls

/// Order-preserving map to integers; -0 comes just before +0.
pub(crate) fn key(x: f64) -> u64 {
    let b = x.to_bits();
    if b >> 63 == 1 { !b } else { b | 1 << 63 }
}

fn value(k: u64) -> f64 {
    f64::from_bits(if k >> 63 == 1 { k & !(1 << 63) } else { !k })
}

#[derive(Default)]
pub(crate) struct Chunk {
    /// rows covered: base..end
    base: usize,
    end: usize,
    /// row - base -> its place in `sorted`, or MISSING
    place: Vec<u32>,
    sorted: Vec<(u64, u32)>,
    spare: Vec<(u64, u32)>,
    /// place -> places of the first equal value and one past the last (only for ranks)
    ties: Vec<(u32, u32)>,
    bits: Vec<u64>,
    /// Fenwick tree over the popcounts of `bits`, 1-based
    tree: Vec<u32>,
    count: usize,
    lo: usize,
    hi: usize,
}

/// Empty v, with room for n. A buffer that is too small is dropped first, not grown: growing may copy it.
fn room<T>(v: &mut Vec<T>, n: usize) -> Result<(), Error> {
    v.clear();
    if v.capacity() < n {
        *v = Vec::new();
        v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    }
    Ok(())
}

fn refill<T: Clone>(v: &mut Vec<T>, n: usize, x: T, poll: &mut Poll) -> Result<(), Error> {
    room(v, n)?;
    while v.len() < n {
        let piece = (n - v.len()).min(Poll::EVERY);
        v.resize(v.len() + piece, x.clone());
        poll.work(piece)?;
    }
    Ok(())
}

fn append<T: Clone>(v: &mut Vec<T>, tail: &[T], poll: &mut Poll) -> Result<(), Error> {
    for piece in tail.chunks(Poll::EVERY) {
        v.extend_from_slice(piece);
        poll.work(piece.len())?;
    }
    Ok(())
}

impl Chunk {
    /// Make the set hold rows s..e (s <= e <= x.len(), neither ever decreasing).
    pub(crate) fn slide(&mut self, x: &[f64], s: usize, e: usize, missing: &impl Fn(f64) -> bool, ties: bool, poll: &mut Poll) -> Result<(), Error> {
        if e > self.end {
            self.rebuild(x, s, e, missing, ties, poll)?;
        }
        for r in self.lo..s.min(self.hi) {
            poll.work(1)?;
            self.flip(r, false);
        }
        for r in self.hi.max(s)..e {
            poll.work(1)?;
            self.flip(r, true);
        }
        self.lo = s;
        self.hi = self.hi.max(e).max(s);
        Ok(())
    }

    fn rebuild(&mut self, x: &[f64], s: usize, e: usize, missing: &impl Fn(f64) -> bool, ties: bool, poll: &mut Poll) -> Result<(), Error> {
        let size = (e - s).max(LEAST);
        (self.base, self.end) = (s, s.saturating_add(size.saturating_mul(2)).min(x.len()));
        let m = self.end - s;
        room(&mut self.sorted, m)?;
        refill(&mut self.place, m, MISSING, poll)?;
        for (i, &v) in x[s..self.end].iter().enumerate() {
            poll.work(1)?;
            if !missing(v) {
                self.sorted.push((key(v), i as u32));
            }
        }
        self.sort(poll)?;
        for (p, &(_, i)) in self.sorted.iter().enumerate() {
            poll.work(1)?;
            self.place[i as usize] = p as u32;
        }
        if ties {
            self.find_ties(poll)?;
        }
        let words = self.sorted.len().div_ceil(64);
        refill(&mut self.bits, words, 0, poll)?;
        refill(&mut self.tree, words + 1, 0, poll)?;
        self.count = 0;
        (self.lo, self.hi) = (s, s);
        Ok(())
    }

    /// Sort runs, then merge them pairwise, so that a cancel is seen within a run.
    fn sort(&mut self, poll: &mut Poll) -> Result<(), Error> {
        for run in self.sorted.chunks_mut(RUN) {
            run.sort_unstable_by_key(|p| p.0);
            poll.work(run.len())?;
        }
        let n = self.sorted.len();
        let mut run = RUN;
        while run < n {
            room(&mut self.spare, n)?;
            for pair in self.sorted.chunks(2 * run) {
                let (a, b) = pair.split_at(run.min(pair.len()));
                let (mut i, mut j) = (0, 0);
                while i < a.len() && j < b.len() {
                    poll.work(1)?;
                    let second = b[j].0 < a[i].0;
                    self.spare.push(if second { b[j] } else { a[i] });
                    j += usize::from(second);
                    i += usize::from(!second);
                }
                append(&mut self.spare, &a[i..], poll)?;
                append(&mut self.spare, &b[j..], poll)?;
            }
            std::mem::swap(&mut self.sorted, &mut self.spare);
            run *= 2;
        }
        Ok(())
    }

    fn find_ties(&mut self, poll: &mut Poll) -> Result<(), Error> {
        let n = self.sorted.len();
        refill(&mut self.ties, n, (0, 0), poll)?;
        let mut a = 0;
        while a < n {
            let v = value(self.sorted[a].0);
            let mut b = a + 1;
            poll.work(1)?;
            while b < n && value(self.sorted[b].0) == v {
                b += 1;
                poll.work(1)?;
            }
            for piece in self.ties[a..b].chunks_mut(Poll::EVERY) {
                piece.fill((a as u32, b as u32));
                poll.work(piece.len())?;
            }
            a = b;
        }
        Ok(())
    }

    fn flip(&mut self, row: usize, on: bool) {
        let p = self.place[row - self.base];
        if p == MISSING {
            return;
        }
        let (w, bit) = (p as usize / 64, 1u64 << (p % 64));
        self.bits[w] ^= bit;
        let mut i = w + 1;
        if on {
            self.count += 1;
            while i < self.tree.len() {
                self.tree[i] += 1;
                i += i & i.wrapping_neg();
            }
        } else {
            self.count -= 1;
            while i < self.tree.len() {
                self.tree[i] -= 1;
                i += i & i.wrapping_neg();
            }
        }
    }

    /// Observations in the window.
    pub(crate) fn count(&self) -> usize {
        self.count
    }

    /// Place of the k-th smallest observation, k < count.
    fn select(&self, mut k: usize) -> usize {
        let words = self.bits.len();
        let mut at = 0;
        let mut step = if words == 0 { 0 } else { 1 << words.ilog2() };
        while step > 0 {
            if at + step <= words && self.tree[at + step] as usize <= k {
                at += step;
                k -= self.tree[at] as usize;
            }
            step /= 2;
        }
        64 * at + select_bit(self.bits[at], k as u32)
    }

    /// The k-th smallest observation, and the next one if it is asked for (then k + 1 < count).
    pub(crate) fn pair(&self, k: usize, next: bool) -> (f64, f64) {
        let p = self.select(k);
        let a = value(self.sorted[p].0);
        if !next {
            return (a, a);
        }
        let above = self.bits[p / 64] & (!1u64 << (p % 64));
        let q = if above != 0 { p / 64 * 64 + above.trailing_zeros() as usize } else { self.select(k + 1) };
        (a, value(self.sorted[q].0))
    }

    fn below(&self, place: u32) -> usize {
        let w = place as usize / 64;
        let mut c = if place % 64 == 0 { 0 } else { (self.bits[w] & ((1 << (place % 64)) - 1)).count_ones() as usize };
        let mut i = w;
        while i > 0 {
            c += self.tree[i] as usize;
            i &= i - 1;
        }
        c
    }

    /// (observations smaller than row r, observations equal to it), or None if r is missing. r is in the window.
    pub(crate) fn less_equal(&self, r: usize) -> Option<(usize, usize)> {
        let p = self.place[r - self.base];
        if p == MISSING {
            return None;
        }
        let (a, b) = self.ties[p as usize];
        let less = self.below(a);
        Some((less, self.below(b) - less))
    }
}

/// Position of the k-th set bit of w, k < popcount(w).
fn select_bit(mut w: u64, mut k: u32) -> usize {
    let mut at = 0;
    let mut half = 32;
    while half >= 8 {
        let c = (w & ((1 << half) - 1)).count_ones();
        if k >= c {
            k -= c;
            w >>= half;
            at += half;
        }
        half /= 2;
    }
    for _ in 0..k {
        w &= w.wrapping_sub(1);
    }
    at + w.trailing_zeros() as usize
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The bound proved in SPEC.md, on adversarial listed windows.
    #[test]
    fn rows_sorted() {
        let mut s = 11u64;
        let mut below = |n: usize| {
            s ^= s << 13;
            s ^= s >> 7;
            s ^= s << 17;
            (s % n as u64) as usize
        };
        let mut most = 0.0f64;
        for round in 0..400 {
            let n = 1 + below(4000);
            let x = vec![1.0; n];
            let (mut a, mut b, mut total, mut widest) = (0, 0, 0, LEAST);
            let mut set = Chunk::default();
            let mut never = || false;
            let mut poll = Poll::new(&mut never).unwrap();
            while b < n {
                match round % 4 {
                    0 => { b += 1; a = (a + below(3)).min(b) }
                    1 => { b = (b + 1 + below(300)).min(n); a = a.max(b.saturating_sub(below(400))) }
                    // each window ends one row past the chunk made for the one before
                    2 => { b = (set.end + 1).min(n); a = a.max(set.base + below(2)) }
                    _ => { b = (set.end + 1).min(n); a = a.max(b - below(40).min(b)) }
                }
                let before = (set.base, set.end);
                set.slide(&x, a, b, &|_| false, true, &mut poll).unwrap();
                assert_eq!(set.count(), b - a);
                widest = widest.max(b - a);
                let bytes = 4 * set.place.capacity() + 16 * (set.sorted.capacity() + set.spare.capacity()) + 8 * (set.ties.capacity() + set.bits.capacity()) + 4 * set.tree.capacity();
                assert!(bytes <= 96 * widest, "{bytes} {widest}"); // no run is merged here: spare is empty
                if (set.base, set.end) != before {
                    total += set.end - set.base;
                }
            }
            assert!(total <= 4 * n + 64, "{total} {n}");
            most = most.max(total as f64 / n as f64);
        }
        assert!(most > 2.0, "{most}");
    }

    /// The memory bound where two sorted runs and more are merged, so that the spare buffer counts too.
    #[test]
    fn memory_with_merging() {
        let (w, n) = (50_000, 100_000);
        let x: Vec<f64> = (0..n).map(|i| (i * 7919 % n) as f64).collect();
        let (mut set, mut never) = (Chunk::default(), || false);
        let mut poll = Poll::new(&mut never).unwrap();
        set.slide(&x, 0, w, &|_| false, true, &mut poll).unwrap();
        assert!(set.end == n && set.spare.capacity() >= n);
        let bytes = 4 * set.place.capacity() + 16 * (set.sorted.capacity() + set.spare.capacity()) + 8 * (set.ties.capacity() + set.bits.capacity()) + 4 * set.tree.capacity();
        assert!(bytes <= 96 * w, "{bytes}");
    }
}
