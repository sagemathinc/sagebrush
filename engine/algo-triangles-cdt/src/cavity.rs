//! Retriangulation of one side of the cavity left by inserting a segment.
//!
//! The cavity is a chain c[0], ..., c[m-1] with its interior to the left; the new segment closes it from c[m-1]
//! to c[0]. A vertex may occur several times (dangling edges), so all work is done on positions in the chain.
//! Large cavities: Shewchuk and Brown, Fig. 5 (CavityCDT). Small ones, and any result of the first method
//! that fails its check: gift-wrapping (Shewchuk, Lecture Notes, section 3.9, which credits
//! Anglada).

use crate::pred::{cross, incircle, orient, Coord, Pt};
use crate::{Stop, Ticker};

/// In `Local::adj`, EDGE + i stands for the chain edge from position i to its successor (i = m-1: the segment).
pub(crate) const EDGE: u32 = 1 << 31;
const NONE: u32 = u32::MAX;

/// Up to this number of chain vertices gift-wrapping is used. The unit tests send every cavity through the
/// other method.
const SMALL: usize = if cfg!(test) { 3 } else { 24 };

/// Triangles over chain positions, with the adjacency of their half-edges.
#[derive(Default)]
pub(crate) struct Local {
    pub org: Vec<u32>,
    pub adj: Vec<u32>,
    // work space
    outer: Vec<u32>,
    prev: Vec<u32>,
    next: Vec<u32>,
    perm: Vec<u32>,
    stack: Vec<u32>,
    jobs: Vec<(u32, u32, u32)>,
}

#[derive(Default, Clone, Copy, Debug)]
pub(crate) struct Counts {
    /// Cavities retriangulated by CavityCDT.
    pub large: u64,
    /// Those of them whose result failed the check and was redone by gift-wrapping.
    pub redone: u64,
}

struct Chain<'a, C> {
    pts: &'a [Pt<C>],
    c: &'a [u32],
}

impl<C: Coord> Chain<'_, C> {
    fn p(&self, i: u32) -> Pt<C> {
        self.pts[self.c[i as usize] as usize]
    }
    fn orient(&self, i: u32, j: u32, k: u32) -> i32 {
        orient(self.p(i), self.p(j), self.p(k))
    }
    fn incircle(&self, i: u32, j: u32, k: u32, l: u32) -> i32 {
        incircle(self.p(i), self.p(j), self.p(k), self.p(l))
    }
    /// Position i sees its triangle over the edge from position u to position w (counterclockwise u, w, i)
    /// between its two chain edges.
    fn opens_to(&self, i: u32, u: u32) -> bool {
        let (n, q) = (self.c[i as usize + 1], self.c[i as usize - 1]);
        let d = self.c[u as usize];
        if n == q || d == n {
            return true;
        }
        if d == q {
            return false;
        }
        let o = self.p(i);
        let p = |v: u32| self.pts[v as usize];
        let (nd, dq) = (orient(o, p(n), p(d)), orient(o, p(d), p(q)));
        match orient(o, p(n), p(q)) {
            s if s > 0 => nd > 0 && dq > 0,
            s if s < 0 => !(nd < 0 && dq < 0),
            _ => nd > 0,
        }
    }
}

fn nxt(h: u32) -> u32 {
    if h % 3 == 2 {
        h - 2
    } else {
        h + 1
    }
}
fn prv(h: u32) -> u32 {
    if h % 3 == 0 {
        h + 2
    } else {
        h - 1
    }
}

impl Local {
    /// Fills `org` and `adj` with the constrained Delaunay triangulation of the chain.
    pub(crate) fn fill<C: Coord>(
        &mut self,
        pts: &[Pt<C>],
        c: &[u32],
        rng: &mut u64,
        counts: &mut Counts,
        tick: &mut Ticker,
    ) -> Result<(), Stop> {
        let ch = Chain { pts, c };
        if c.len() > SMALL {
            counts.large += 1;
            self.random_insertion(&ch, rng, tick)?;
            if self.check(&ch, tick)? {
                return Ok(());
            }
            counts.redone += 1;
        }
        self.gift_wrap(&ch, tick)?;
        if self.check(&ch, tick)? {
            Ok(())
        } else {
            Err(Stop::Internal("a cavity could not be retriangulated"))
        }
    }

    /// Every triangle counterclockwise and every inner edge locally Delaunay. With the adjacency of a
    /// triangulated polygon, which both methods keep, this proves the result (SPEC.md, section 5).
    fn check<C: Coord>(&self, ch: &Chain<C>, tick: &mut Ticker) -> Result<bool, Stop> {
        if self.org.len() != 3 * (ch.c.len() - 2) {
            return Ok(false);
        }
        for (t, v) in self.org.chunks_exact(3).enumerate() {
            tick.tick()?;
            if ch.orient(v[0], v[1], v[2]) <= 0 {
                return Ok(false);
            }
            for k in 0..3 {
                let h = (3 * t + k) as u32;
                let o = self.adj[h as usize];
                if o < h && ch.incircle(v[0], v[1], v[2], self.org[prv(o) as usize]) > 0 {
                    return Ok(false);
                }
            }
        }
        Ok(true)
    }

    fn gift_wrap<C: Coord>(&mut self, ch: &Chain<C>, tick: &mut Ticker) -> Result<(), Stop> {
        self.org.clear();
        self.adj.clear();
        self.jobs.clear();
        // (lo, hi, h): triangulate positions lo..=hi under the edge hi -> lo, whose reverse is half-edge h
        self.jobs.push((0, ch.c.len() as u32 - 1, EDGE + ch.c.len() as u32 - 1));
        while let Some((lo, hi, back)) = self.jobs.pop() {
            let mut best = NONE;
            for i in lo + 1..hi {
                tick.tick()?;
                if best == NONE || ch.c[i as usize] == ch.c[best as usize] || ch.incircle(hi, lo, best, i) > 0 {
                    // the same vertex can occur several times: take the copy that faces the edge
                    if ch.orient(hi, lo, i) > 0 && ch.opens_to(i, hi) {
                        best = i;
                    }
                }
            }
            if best == NONE {
                return Err(Stop::Internal("gift-wrapping found no vertex"));
            }
            let h = self.org.len() as u32;
            self.org.extend([hi, lo, best]);
            self.adj.extend([back, NONE, NONE]);
            if back < EDGE {
                self.adj[back as usize] = h;
            }
            // half-edge lo -> best closes the part lo..=best, best -> hi the part best..=hi
            for (a, b, e) in [(lo, best, h + 1), (best, hi, h + 2)] {
                if b == a + 1 {
                    self.adj[e as usize] = EDGE + a;
                } else {
                    self.jobs.push((a, b, e));
                }
            }
        }
        Ok(())
    }

    fn link(&mut self, h: u32, o: u32) {
        self.adj[h as usize] = o;
        if o >= EDGE {
            self.outer[(o - EDGE) as usize] = h;
        } else {
            self.adj[o as usize] = h;
        }
    }

    /// Replaces the edge v -> w (half-edge h, apex u) by u -> x, x the apex on the other side. Afterwards the
    /// triangle of h is (u, v, x) and that of its old reverse is (u, x, w). Returns the half-edges v -> x and x -> w.
    fn flip(&mut self, h: u32) -> (u32, u32) {
        let o = self.adj[h as usize];
        let (ta, tb) = (h - h % 3, o - o % 3);
        let (u, v) = (self.org[prv(h) as usize], self.org[h as usize]);
        let (w, x) = (self.org[o as usize], self.org[prv(o) as usize]);
        let (uv, wu) = (self.adj[prv(h) as usize], self.adj[nxt(h) as usize]);
        let (vx, xw) = (self.adj[nxt(o) as usize], self.adj[prv(o) as usize]);
        for (t, tri) in [(ta, [u, v, x]), (tb, [u, x, w])] {
            self.org[t as usize..t as usize + 3].copy_from_slice(&tri);
        }
        self.link(ta, uv);
        self.link(ta + 1, vx);
        self.link(tb + 1, xw);
        self.link(tb + 2, wu);
        self.link(ta + 2, tb);
        (ta + 1, tb + 1)
    }

    fn random_insertion<C: Coord>(&mut self, ch: &Chain<C>, rng: &mut u64, tick: &mut Ticker) -> Result<(), Stop> {
        let m = ch.c.len();
        let last = m as u32 - 1;
        self.org.clear();
        self.adj.clear();
        self.outer.clear();
        self.outer.resize(m, NONE);
        self.prev.clear();
        self.prev.extend((0..m as u32).map(|i| i.wrapping_sub(1)));
        self.next.clear();
        self.next.extend(1..=m as u32);
        self.perm.clear();
        self.perm.extend(1..last);
        // i is strictly nearer to the line of the segment than j
        let nearer = |i: u32, j: u32| cross(ch.p(last), ch.p(0), ch.p(j), ch.p(i)) < 0;
        for i in (1..self.perm.len()).rev() {
            let j = loop {
                tick.tick()?;
                let j = (crate::random(rng) % (i as u64 + 1)) as usize;
                let v = self.perm[j];
                if !(nearer(v, self.prev[v as usize]) && nearer(v, self.next[v as usize])) {
                    break j;
                }
            };
            self.perm.swap(i, j);
            let v = self.perm[i] as usize;
            let (a, b) = (self.prev[v], self.next[v]);
            self.next[a as usize] = b;
            self.prev[b as usize] = a;
        }
        let v = self.perm[0];
        self.org.extend([0, v, last]);
        self.adj.extend([NONE; 3]);
        self.link(0, EDGE);
        self.link(1, EDGE + v);
        self.link(2, EDGE + last);
        for i in 1..self.perm.len() {
            let u = self.perm[i];
            let (p, n) = (self.prev[u as usize], self.next[u as usize]);
            let across = self.outer[p as usize];
            let t = self.org.len() as u32;
            self.org.extend([u, n, p]);
            self.adj.extend([NONE; 3]);
            self.link(t, EDGE + u);
            self.link(t + 1, across);
            self.link(t + 2, EDGE + p);
            let mut crossed = false;
            self.stack.clear();
            self.stack.push(t + 1);
            while let Some(h) = self.stack.pop() {
                tick.tick()?;
                let o = self.adj[h as usize];
                if o >= EDGE {
                    continue;
                }
                let (v, w, x) = (self.org[h as usize], self.org[o as usize], self.org[prv(o) as usize]);
                let enclosed = ch.incircle(w, v, x, u) > 0;
                if enclosed || ch.orient(u, v, w) <= 0 {
                    crossed |= !enclosed;
                    let (a, b) = self.flip(h);
                    self.stack.extend([b, a]);
                }
            }
            if crossed {
                // Some triangles were removed only because an edge at u cuts them. In place of the paper's second
                // use of Chew's algorithm: Lawson flips, starting from all edges at u.
                let mut h = self.outer[u as usize];
                while h < EDGE {
                    tick.tick()?;
                    self.stack.push(h);
                    h = self.adj[prv(h) as usize];
                }
                self.lawson(ch, tick)?;
            }
        }
        Ok(())
    }

    /// Flips edges that are not locally Delaunay, starting from those on the stack.
    fn lawson<C: Coord>(&mut self, ch: &Chain<C>, tick: &mut Ticker) -> Result<(), Stop> {
        while let Some(h) = self.stack.pop() {
            tick.tick()?;
            let o = self.adj[h as usize];
            if o >= EDGE {
                continue;
            }
            let (a, b, c) = (self.org[h as usize], self.org[nxt(h) as usize], self.org[prv(h) as usize]);
            if ch.incircle(a, b, c, self.org[prv(o) as usize]) > 0 {
                let (e, f) = self.flip(h);
                self.stack.extend([e, prv(e), f, nxt(f)]);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{never, random, triangulate_i64, Outcome};

    /// The two halves of the second attempt, which no input is known to need: the check refuses a wrong
    /// triangulation, and gift-wrapping alone gives the same triangles as random insertion on a large cavity.
    #[test]
    fn the_check_refuses_and_gift_wrapping_replaces() {
        // a convex chain; no four points of y = x^2 with x >= 0 are cocircular
        let pts: Vec<Pt<i64>> = (0..40i64).map(|i| [i, i * i]).collect();
        let c: Vec<u32> = (0..40).collect();
        let ch = Chain { pts: &pts, c: &c };
        let tick = &mut Ticker::new(&never);
        let sorted = |l: &Local| {
            let mut t: Vec<Vec<u32>> = l.org.chunks(3).map(|t| t.to_vec()).collect();
            t.iter_mut().for_each(|t| t.sort_unstable());
            t.sort_unstable();
            t
        };
        let (mut a, mut b) = (Local::default(), Local::default());
        assert!(a.random_insertion(&ch, &mut 1, tick).is_ok() && b.gift_wrap(&ch, tick).is_ok());
        assert_eq!(sorted(&a), sorted(&b));
        assert!(matches!(a.check(&ch, tick), Ok(true)) && matches!(b.check(&ch, tick), Ok(true)));
        // an edge flipped: counterclockwise, but not Delaunay
        let h = (0..a.adj.len() as u32).find(|&h| a.adj[h as usize] < EDGE).unwrap();
        a.flip(h);
        assert!(a.org.chunks(3).all(|t| ch.orient(t[0], t[1], t[2]) > 0));
        assert!(matches!(a.check(&ch, tick), Ok(false)));
        // a clockwise triangle, and one too few
        b.org.swap(0, 1);
        assert!(matches!(b.check(&ch, tick), Ok(false)));
        b.org.truncate(b.org.len() - 3);
        assert!(matches!(b.check(&ch, tick), Ok(false)));
    }

    /// Constraints among the points of small integer grids: cocircular and collinear vertices, dangling edges.
    /// With the threshold lowered, no cavity may need the second method.
    #[test]
    fn random_insertion_alone_is_enough() {
        let mut s = 4242u64;
        let (mut large, mut crossed) = (0, 0);
        for round in 0..6000u64 {
            let m = [4, 6, 9, 30, 1000][round as usize % 5];
            let n = 8 + random(&mut s) % 60;
            let pts: Vec<[i64; 2]> =
                (0..n).map(|_| [(random(&mut s) % (3 * m)) as i64, (random(&mut s) % m) as i64]).collect();
            let mut cons: Vec<[usize; 2]> = Vec::new();
            for _ in 0..12 {
                let c = [(random(&mut s) % n) as usize, (random(&mut s) % n) as usize];
                cons.push(c);
                match triangulate_i64(&pts, &cons, &never) {
                    Ok(Outcome::Triangulation(t)) => {
                        large += t.stats.large_cavities;
                        assert_eq!(t.stats.redone, 0, "{pts:?} {cons:?}");
                    }
                    Ok(_) => {}
                    Err(crate::Error::Crossing { .. }) => {
                        crossed += 1;
                        cons.pop();
                    }
                    Err(e) => panic!("{e}"),
                }
            }
        }
        assert!(large > 10000 && crossed > 1000, "{large} {crossed}");
    }
}
