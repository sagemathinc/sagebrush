//! Divide and conquer after Guibas and Stolfi, section 9.
use crate::exact::Coord;
use crate::predicates::{incircle, orient};
use crate::Error;
use std::cmp::Ordering;

pub(crate) const NONE: u32 = u32::MAX;

/// A directed edge; its reverse has the index `e ^ 1`. The face links of the quad-edge structure are not needed.
#[derive(Clone, Copy)]
struct Edge {
    org: u32,
    /// Next edge around `org`, counterclockwise and clockwise.
    onext: u32,
    oprev: u32,
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct Site<C> {
    pub p: [C; 2],
    pub id: u32,
}

/// Order by (x, y) for axis 0 and by (y, x) for axis 1.
#[inline(always)]
pub(crate) fn order<C: Coord>(a: &[C; 2], b: &[C; 2], axis: usize) -> Ordering {
    a[axis].order(b[axis]).then_with(|| a[1 - axis].order(b[1 - axis]))
}

pub(crate) fn reserve<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

/// `Vec::push` with an error instead of an abort.
#[inline(always)]
pub(crate) fn push<T>(v: &mut Vec<T>, x: T) -> Result<(), Error> {
    if v.len() == v.capacity() {
        v.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
    }
    v.push(x);
    Ok(())
}

/// A counter in front of the caller's cancel check.
pub(crate) struct Ticker<'a> {
    left: u32,
    cancel: &'a mut dyn FnMut() -> bool,
}

impl<'a> Ticker<'a> {
    pub(crate) fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Ticker { left: 1, cancel }
    }
    #[inline(always)]
    pub(crate) fn tick(&mut self) -> Result<(), Error> {
        self.left -= 1;
        if self.left == 0 {
            self.left = 1024;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

/// Longest run given to a library sort or selection, which have no cancel check: some ten milliseconds.
const BLOCK: usize = 1 << 17;

/// `select_nth_unstable_by` with the cancel check: partitions around a pivot from a sample, close to the place `k`, until a
/// block is left. `cmp` is a total order without ties. If the sample misleads 64 times, the library does the rest.
pub(crate) fn select<T: Copy>(s: &mut [T], k: usize, cmp: &impl Fn(&T, &T) -> Ordering, ticker: &mut Ticker) -> Result<(), Error> {
    const SAMPLE: usize = 1024;
    let (mut lo, mut hi) = (0, s.len());
    let mut sample = Vec::new();
    for _ in 0..64 {
        let n = hi - lo;
        if n <= BLOCK {
            break;
        }
        if sample.capacity() == 0 {
            sample = reserve(SAMPLE)?;
        }
        sample.clear();
        sample.extend((0..SAMPLE).map(|i| s[lo + i * (n / SAMPLE)]));
        // two standard deviations towards the middle, so that `k` stays in the smaller part
        let rank = (k - lo) / (n / SAMPLE + 1);
        let rank = if rank < SAMPLE / 2 { rank + 32 } else { rank - 32 };
        let pivot = *sample.select_nth_unstable_by(rank, cmp).1;
        let mut m = lo;
        for i in lo..hi {
            ticker.tick()?;
            let x = s[i];
            s[i] = s[m];
            s[m] = x;
            m += cmp(&x, &pivot).is_lt() as usize;
        }
        if k < m {
            hi = m;
        } else {
            lo = m;
        }
    }
    s[lo..hi].select_nth_unstable_by(k - lo, cmp);
    Ok(())
}

/// `sort_unstable_by` with the cancel check; `cmp` as in `select`.
pub(crate) fn sort<T: Copy>(s: &mut [T], cmp: &impl Fn(&T, &T) -> Ordering, ticker: &mut Ticker) -> Result<(), Error> {
    ticker.tick()?;
    if s.len() <= BLOCK {
        s.sort_unstable_by(cmp);
        return Ok(());
    }
    let mid = s.len() / 2;
    select(s, mid, cmp, ticker)?;
    let (a, b) = s.split_at_mut(mid);
    sort(a, cmp, ticker)?;
    sort(b, cmp, ticker)
}

pub(crate) struct Builder<'a, 't, C> {
    pub sites: Vec<Site<C>>,
    /// `splits[mid]`: the coordinate at which the range with middle `mid` was cut.
    pub splits: Vec<C>,
    edges: Vec<Edge>,
    free: Vec<u32>,
    safe: bool,
    ticker: &'t mut Ticker<'a>,
}

impl<'a, 't, C: Coord> Builder<'a, 't, C> {
    pub(crate) fn new(sites: Vec<Site<C>>, safe: bool, ticker: &'t mut Ticker<'a>) -> Result<Self, Error> {
        let n = sites.len();
        let mut splits = reserve(n)?;
        splits.resize(n, C::ORIGIN);
        // a planar graph on n vertices has fewer than 3n edges
        let edges = reserve(6 * n)?;
        Ok(Builder { sites, splits, edges, free: Vec::new(), safe, ticker })
    }

    /// The sites in the order of the median tree and its cuts; the edges' memory is given back.
    pub(crate) fn finish(self) -> (Vec<Site<C>>, Vec<C>) {
        (self.sites, self.splits)
    }

    #[inline(always)]
    pub(crate) fn tick(&mut self) -> Result<(), Error> {
        self.ticker.tick()
    }

    #[inline(always)]
    pub(crate) fn org(&self, e: u32) -> u32 {
        self.edges[e as usize].org
    }
    #[inline(always)]
    pub(crate) fn dest(&self, e: u32) -> u32 {
        self.org(e ^ 1)
    }
    #[inline(always)]
    pub(crate) fn onext(&self, e: u32) -> u32 {
        self.edges[e as usize].onext
    }
    #[inline(always)]
    pub(crate) fn oprev(&self, e: u32) -> u32 {
        self.edges[e as usize].oprev
    }
    /// Next edge counterclockwise around the face on the left of `e`.
    #[inline(always)]
    pub(crate) fn lnext(&self, e: u32) -> u32 {
        self.oprev(e ^ 1)
    }
    pub(crate) fn edge_slots(&self) -> usize {
        self.edges.len()
    }
    pub(crate) fn is_live(&self, e: u32) -> bool {
        self.org(e) != NONE
    }
    #[inline(always)]
    pub(crate) fn at(&self, v: u32) -> [C; 2] {
        self.sites[v as usize].p
    }
    #[inline(always)]
    fn ccw(&self, a: u32, b: u32, c: u32) -> bool {
        orient(self.at(a), self.at(b), self.at(c), self.safe) > 0
    }
    #[inline(always)]
    pub(crate) fn circle(&self, a: u32, b: u32, c: u32, d: u32) -> i32 {
        incircle(self.at(a), self.at(b), self.at(c), self.at(d), self.safe)
    }

    fn make_edge(&mut self, a: u32, b: u32) -> Result<u32, Error> {
        let e = match self.free.pop() {
            Some(e) => e,
            None => {
                let e = self.edges.len() as u32;
                push(&mut self.edges, Edge { org: NONE, onext: e, oprev: e })?;
                push(&mut self.edges, Edge { org: NONE, onext: e ^ 1, oprev: e ^ 1 })?;
                e
            }
        };
        self.edges[e as usize] = Edge { org: a, onext: e, oprev: e };
        self.edges[(e ^ 1) as usize] = Edge { org: b, onext: e ^ 1, oprev: e ^ 1 };
        Ok(e)
    }

    /// Put the isolated end `e` directly after `x` (counterclockwise) around their common origin.
    #[inline(always)]
    fn insert_after(&mut self, x: u32, e: u32) {
        let y = self.onext(x);
        self.edges[x as usize].onext = e;
        self.edges[y as usize].oprev = e;
        let r = &mut self.edges[e as usize];
        r.oprev = x;
        r.onext = y;
    }

    /// A new edge from the end of `a` to the start of `b`, with the same left face as both.
    fn connect(&mut self, a: u32, b: u32) -> Result<u32, Error> {
        let e = self.make_edge(self.dest(a), self.org(b))?;
        let x = self.lnext(a);
        self.insert_after(x, e);
        self.insert_after(b, e ^ 1);
        Ok(e)
    }

    pub(crate) fn delete(&mut self, e: u32) -> Result<(), Error> {
        for d in [e, e ^ 1] {
            let Edge { onext, oprev, .. } = self.edges[d as usize];
            self.edges[oprev as usize].onext = onext;
            self.edges[onext as usize].oprev = oprev;
            self.edges[d as usize].org = NONE;
        }
        push(&mut self.free, e & !1)
    }

    /// Triangulate all sites. Returns a counterclockwise hull edge (the outer face on its right).
    /// At least 2 sites.
    pub(crate) fn run(&mut self) -> Result<u32, Error> {
        self.solve(0, self.sites.len(), 0)
    }

    /// Depth of the recursion: log2 of the number of sites.
    fn solve(&mut self, lo: usize, hi: usize, axis: usize) -> Result<u32, Error> {
        self.ticker.tick()?;
        let n = hi - lo;
        if n <= 3 {
            return self.leaf(lo, hi);
        }
        let mid = lo + n / 2;
        select(&mut self.sites[lo..hi], mid - lo, &|a: &Site<C>, b: &Site<C>| order(&a.p, &b.p, axis), self.ticker)?;
        self.splits[mid] = self.sites[mid].p[axis];
        let l = self.solve(lo, mid, 1 - axis)?;
        let r = self.solve(mid, hi, 1 - axis)?;
        self.merge(l, r, axis)
    }

    fn leaf(&mut self, lo: usize, hi: usize) -> Result<u32, Error> {
        self.sites[lo..hi].sort_unstable_by(|a, b| order(&a.p, &b.p, 0));
        let s = lo as u32;
        let a = self.make_edge(s, s + 1)?;
        if hi - lo < 3 {
            return Ok(a);
        }
        let b = self.make_edge(s + 1, s + 2)?;
        self.insert_after(a ^ 1, b);
        if self.ccw(s, s + 1, s + 2) {
            self.connect(b, a)?;
            Ok(a)
        } else if self.ccw(s, s + 2, s + 1) {
            Ok(self.connect(b, a)? ^ 1)
        } else {
            Ok(a)
        }
    }

    /// From the hull edge `e`, the counterclockwise hull edge out of the largest (`want` = Greater) or smallest
    /// vertex. Along the hull the order has one maximum and one minimum, so climbing finds it.
    fn climb(&mut self, mut e: u32, axis: usize, want: Ordering) -> Result<u32, Error> {
        let better = |s: &Self, a: u32, b: u32| order(&s.at(a), &s.at(b), axis) == want;
        if better(self, self.dest(e), self.org(e)) {
            while better(self, self.dest(e), self.org(e)) {
                self.ticker.tick()?;
                e = self.onext(e ^ 1);
            }
        } else {
            loop {
                self.ticker.tick()?;
                let p = self.oprev(e) ^ 1;
                if !better(self, self.org(p), self.org(e)) {
                    break;
                }
                e = p;
            }
        }
        Ok(e)
    }

    /// Join two triangulations separated by a line; names as in the paper.
    fn merge(&mut self, l: u32, r: u32, axis: usize) -> Result<u32, Error> {
        let l = self.climb(l, axis, Ordering::Greater)?;
        let mut ldi = self.oprev(l);
        let mut rdi = self.climb(r, axis, Ordering::Less)?;
        // On axis 1 the lower half plays "left": after a clockwise quarter turn it is on the left.
        loop {
            self.ticker.tick()?;
            if self.ccw(self.org(rdi), self.org(ldi), self.dest(ldi)) {
                ldi = self.lnext(ldi);
            } else if self.ccw(self.org(ldi), self.dest(rdi), self.org(rdi)) {
                rdi = self.onext(rdi ^ 1);
            } else {
                break;
            }
        }
        let first = self.connect(rdi ^ 1, ldi)?;
        let mut base = first;
        loop {
            self.ticker.tick()?;
            let (bo, bd) = (self.org(base), self.dest(base));
            let mut lc = self.onext(base ^ 1);
            let mut ld = self.dest(lc);
            let lv = self.ccw(ld, bd, bo);
            if lv {
                loop {
                    let t = self.onext(lc);
                    let td = self.dest(t);
                    if self.circle(bd, bo, ld, td) <= 0 {
                        break;
                    }
                    self.ticker.tick()?;
                    self.delete(lc)?;
                    lc = t;
                    ld = td;
                }
            }
            let mut rc = self.oprev(base);
            let mut rd = self.dest(rc);
            let rv = self.ccw(rd, bd, bo);
            if rv {
                loop {
                    let t = self.oprev(rc);
                    let td = self.dest(t);
                    if self.circle(bd, bo, rd, td) <= 0 {
                        break;
                    }
                    self.ticker.tick()?;
                    self.delete(rc)?;
                    rc = t;
                    rd = td;
                }
            }
            base = match (lv, rv) {
                (false, false) => return Ok(first ^ 1),
                (true, true) if self.circle(ld, bd, bo, rd) > 0 => self.connect(rc, base ^ 1),
                (false, true) => self.connect(rc, base ^ 1),
                _ => self.connect(base ^ 1, lc ^ 1),
            }?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Sorting and selecting above one block: the library's results, on data in and out of order, and cancelled within.
    #[test]
    fn long_sorts() {
        let n = 3 * BLOCK + 17;
        let mut seed = 5u64;
        let mut draw = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            seed >> 20
        };
        let random: Vec<u64> = (0..n).map(|i| (draw() << 20) | i as u64).collect();
        let sets = [random, (0..n as u64).collect(), (0..n as u64).rev().collect(), (0..n as u64).map(|i| (i % 7) << 32 | i).collect()];
        for s in sets {
            let mut want = s.clone();
            want.sort_unstable();
            let mut got = s.clone();
            sort(&mut got, &u64::cmp, &mut Ticker::new(&mut || false)).unwrap();
            assert!(got == want);
            for k in [0, 1, n / 3, n / 2, n - 1] {
                let mut got = s.clone();
                select(&mut got, k, &u64::cmp, &mut Ticker::new(&mut || false)).unwrap();
                assert_eq!(got[k], want[k]);
                assert!(got[..k].iter().all(|x| *x < want[k]) && got[k..].iter().all(|x| *x >= want[k]));
            }
            let mut asked = 0;
            sort(&mut s.clone(), &u64::cmp, &mut Ticker::new(&mut || { asked += 1; false })).unwrap();
            assert!(asked > n / 1024, "{asked}");
            let mut left = 100;
            let cancelled = sort(&mut s.clone(), &u64::cmp, &mut Ticker::new(&mut || { left -= 1; left == 0 }));
            assert_eq!(cancelled, Err(Error::Cancelled));
        }
    }
}
