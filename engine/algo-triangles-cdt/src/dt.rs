//! Delaunay triangulation of lexicographically sorted distinct points by divide and conquer
//! (Guibas and Stolfi 1985, section 9, Fig. 23). The dual half of their quad-edge records is left out: the ring
//! of edges around each origin (`onext`, `oprev`) is all the algorithm uses.

use crate::pred::{incircle, orient, Coord, Pt};
use crate::{Stop, Ticker};

const DEAD: u32 = u32::MAX;

/// A directed edge; its reverse is the record with index ^ 1.
#[derive(Clone, Copy)]
struct Edge {
    org: u32,
    onext: u32,
    oprev: u32,
}

pub(crate) struct Edges<'a, C> {
    pts: &'a [Pt<C>],
    e: Vec<Edge>,
    free: Vec<u32>,
}

/// All triangles of a triangulation with ghosts: half-edge h of triangle h / 3 goes from `org[h]` to the origin
/// of the next one, `adj[h]` is its reverse. The ghost triangles join each hull edge to the vertex `pts.len()`.
pub(crate) struct Halves {
    pub org: Vec<u32>,
    pub adj: Vec<u32>,
}

impl<'a, C: Coord> Edges<'a, C> {
    fn org(&self, e: u32) -> u32 {
        self.e[e as usize].org
    }
    fn dest(&self, e: u32) -> u32 {
        self.org(e ^ 1)
    }
    fn onext(&self, e: u32) -> u32 {
        self.e[e as usize].onext
    }
    fn oprev(&self, e: u32) -> u32 {
        self.e[e as usize].oprev
    }
    fn lnext(&self, e: u32) -> u32 {
        self.oprev(e ^ 1)
    }
    fn p(&self, v: u32) -> Pt<C> {
        self.pts[v as usize]
    }
    fn make(&mut self, a: u32, b: u32) -> u32 {
        let e = match self.free.pop() {
            Some(e) => e,
            None => {
                let e = self.e.len() as u32;
                self.e.push(Edge { org: 0, onext: e, oprev: e });
                self.e.push(Edge { org: 0, onext: e + 1, oprev: e + 1 });
                e
            }
        };
        self.e[e as usize] = Edge { org: a, onext: e, oprev: e };
        self.e[e as usize + 1] = Edge { org: b, onext: e + 1, oprev: e + 1 };
        e
    }
    fn splice(&mut self, a: u32, b: u32) {
        let (an, bn) = (self.onext(a), self.onext(b));
        self.e[a as usize].onext = bn;
        self.e[b as usize].onext = an;
        self.e[an as usize].oprev = b;
        self.e[bn as usize].oprev = a;
    }
    /// A new edge from the end of a to the start of b, all three with the same left face.
    fn connect(&mut self, a: u32, b: u32) -> u32 {
        let e = self.make(self.dest(a), self.org(b));
        let l = self.lnext(a);
        self.splice(e, l);
        self.splice(e ^ 1, b);
        e
    }
    fn delete(&mut self, e: u32) {
        let (p, q) = (self.oprev(e), self.oprev(e ^ 1));
        self.splice(e, p);
        self.splice(e ^ 1, q);
        self.e[(e & !1) as usize].org = DEAD;
        self.free.push(e & !1);
    }
    /// x is strictly to the left of the edge.
    fn left_of(&self, x: u32, e: u32) -> bool {
        orient(self.p(x), self.p(self.org(e)), self.p(self.dest(e))) > 0
    }

    /// Points lo..hi (at least two). Returns the counterclockwise hull edge out of the leftmost point and the
    /// clockwise hull edge out of the rightmost one.
    fn build(&mut self, lo: u32, hi: u32, tick: &mut Ticker) -> Result<(u32, u32), Stop> {
        if hi - lo == 2 {
            let a = self.make(lo, lo + 1);
            return Ok((a, a ^ 1));
        }
        if hi - lo == 3 {
            let a = self.make(lo, lo + 1);
            let b = self.make(lo + 1, lo + 2);
            self.splice(a ^ 1, b);
            let s = orient(self.p(lo), self.p(lo + 1), self.p(lo + 2));
            if s == 0 {
                return Ok((a, b ^ 1));
            }
            let c = self.connect(b, a);
            return Ok(if s > 0 { (a, b ^ 1) } else { (c ^ 1, c) });
        }
        let mid = lo + (hi - lo) / 2;
        let (mut ldo, mut ldi) = self.build(lo, mid, tick)?;
        let (mut rdi, mut rdo) = self.build(mid, hi, tick)?;
        // lower common tangent
        loop {
            tick.tick()?;
            if self.left_of(self.org(rdi), ldi) {
                ldi = self.lnext(ldi);
            } else if self.left_of(self.org(ldi), rdi ^ 1) {
                rdi = self.onext(rdi ^ 1);
            } else {
                break;
            }
        }
        let mut base = self.connect(rdi ^ 1, ldi);
        if self.org(ldi) == self.org(ldo) {
            ldo = base ^ 1;
        }
        if self.org(rdi) == self.org(rdo) {
            rdo = base;
        }
        // base goes from right to left; rise until it is the upper common tangent
        loop {
            tick.tick()?;
            let (l, r) = (self.dest(base), self.org(base));
            let (pl, pr) = (self.p(l), self.p(r));
            let above = |s: &Self, e: u32| orient(s.p(s.dest(e)), pl, pr) > 0;
            let mut lc = self.onext(base ^ 1);
            let lvalid = above(self, lc);
            if lvalid {
                loop {
                    tick.tick()?;
                    let t = self.onext(lc);
                    if incircle(pl, pr, self.p(self.dest(lc)), self.p(self.dest(t))) <= 0 {
                        break;
                    }
                    self.delete(lc);
                    lc = t;
                }
            }
            let mut rc = self.oprev(base);
            let rvalid = above(self, rc);
            if rvalid {
                loop {
                    tick.tick()?;
                    let t = self.oprev(rc);
                    if incircle(pl, pr, self.p(self.dest(rc)), self.p(self.dest(t))) <= 0 {
                        break;
                    }
                    self.delete(rc);
                    rc = t;
                }
            }
            if !lvalid && !rvalid {
                break;
            }
            let right = !lvalid
                || (rvalid && incircle(self.p(self.dest(lc)), pl, pr, self.p(self.dest(rc))) > 0);
            base = if right { self.connect(rc, base ^ 1) } else { self.connect(base ^ 1, lc ^ 1) };
        }
        Ok((ldo, rdo))
    }
}

/// `pts` sorted lexicographically, distinct, not all on one line.
pub(crate) fn delaunay<C: Coord>(pts: &[Pt<C>], tick: &mut Ticker) -> Result<Halves, Stop> {
    let n = pts.len();
    let mut d = Edges { pts, e: Vec::with_capacity(6 * n), free: Vec::new() };
    let (le, _) = d.build(0, n as u32, tick)?;
    // The left face of each directed edge becomes one triangle; the outer face becomes one ghost per edge.
    let ghost = n as u32;
    let mut half = vec![DEAD; d.e.len()]; // directed edge -> half-edge
    let mut org = Vec::with_capacity(6 * n);
    let mut hull = Vec::new();
    let first = le ^ 1;
    let mut e = first;
    loop {
        tick.tick()?;
        half[e as usize] = org.len() as u32;
        org.extend([d.org(e), d.dest(e), ghost]);
        hull.push(e);
        e = d.lnext(e);
        if e == first {
            break;
        }
    }
    let k = hull.len();
    for e in 0..d.e.len() as u32 {
        tick.tick()?;
        if d.org(e & !1) == DEAD || half[e as usize] != DEAD {
            continue;
        }
        let (f, g) = (d.lnext(e), d.lnext(d.lnext(e)));
        if d.lnext(g) != e {
            return Err(Stop::Internal("a face of the Delaunay triangulation is not a triangle"));
        }
        for x in [e, f, g] {
            half[x as usize] = org.len() as u32;
            org.push(d.org(x));
        }
    }
    let mut adj = vec![DEAD; org.len()];
    for (e, &h) in half.iter().enumerate() {
        tick.tick()?;
        if h != DEAD {
            adj[h as usize] = half[e ^ 1];
        }
    }
    // ghost i has half-edges a->b, b->ghost, ghost->a; the next ghost starts at b
    for i in 0..k {
        tick.tick()?;
        let j = (i + 1) % k;
        adj[3 * i + 1] = (3 * j + 2) as u32;
        adj[3 * j + 2] = (3 * i + 1) as u32;
    }
    Ok(Halves { org, adj })
}
