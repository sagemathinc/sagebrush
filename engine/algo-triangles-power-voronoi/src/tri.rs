//! The lower hull of the lifted sites as a triangulation of the plane, by insertion in random order with buckets
//! (Mount, lecture 13 of the notes named in PROVENANCE.md, with whole cavities replaced instead of flips).

use crate::geo::{Geo, NONE};
use crate::poll::Poll;
use crate::Error;

const DEAD: u32 = u32::MAX - 1;

pub(crate) struct Tri {
    /// corners, counterclockwise; `inf` is the vertex at infinity
    pub v: Vec<[u32; 3]>,
    /// n[t][k]: the triangle across the side opposite corner k
    pub n: Vec<[u32; 3]>,
    pub inf: u32,
    /// one triangle at each site, or NONE when the site is not a vertex
    pub at: Vec<u32>,
}

/// What the insertion can end with.
pub(crate) enum Built {
    Tri(Tri),
    /// all sites on one line (or fewer than three): those on the lower hull, in order along the line
    Line(Vec<u32>),
}

/// A number below k <= 2^32 from the top half of a linear congruential generator modulo 2^64.  The multiplier is from Table 5
/// of Steele and Vigna (PROVENANCE.md); the increment is odd.
fn below(s: &mut u64, k: u64) -> usize {
    *s = s.wrapping_mul(0xd134_2543_de82_ef95).wrapping_add(1);
    (((*s >> 32) * k) >> 32) as usize
}

/// The hull of the sites `ids` (different positions).
pub(crate) fn build(g: &Geo, ids: &[u32], poll: &mut Poll) -> Result<Built, Error> {
    let mut ord: Vec<u32> = ids.to_vec();
    let mut seed = 20261224u64;
    for i in (1..ord.len()).rev() {
        let j = below(&mut seed, i as u64 + 1);
        ord.swap(i, j);
    }
    if ord.len() < 3 {
        return line(g, ord, poll);
    }
    let (a, b) = (ord[0], ord[1]);
    let mut third = None;
    for (k, &c) in ord.iter().enumerate().skip(2) {
        poll.tick(g)?;
        let o = g.orient(a as usize, b as usize, c as usize);
        if o != 0 {
            third = Some((k, o));
            break;
        }
    }
    let Some((k3, o)) = third else { return line(g, ord, poll) };
    let (a, b, c) = if o > 0 { (a, b, ord[k3]) } else { (b, a, ord[k3]) };
    let mut m = Builder::new(g, ids.len());
    m.start([a, b, c]);
    for (k, &p) in ord.iter().enumerate().skip(2) {
        poll.tick(g)?;
        if k != k3 {
            m.place_first(p);
        }
    }
    for (k, &p) in ord.iter().enumerate().skip(2) {
        poll.tick(g)?;
        if k != k3 {
            m.insert(p, poll)?;
        }
    }
    Ok(Built::Tri(m.finish()))
}

/// Collinear sites: sort along the line, lower hull of the lifted points (strict vertices only).
fn line(g: &Geo, mut ord: Vec<u32>, poll: &mut Poll) -> Result<Built, Error> {
    ord.sort_by(|&i, &j| g.cmp_x(i as usize, j as usize).then_with(|| g.cmp_y(i as usize, j as usize)));
    let mut st: Vec<u32> = Vec::with_capacity(ord.len());
    for &q in &ord {
        poll.tick(g)?;
        // the middle one of u, v, q stays only when it is strictly below the line u q
        while st.len() >= 2 && !g.below_line(st[st.len() - 2] as usize, q as usize, st[st.len() - 1] as usize) {
            st.pop();
            poll.tick(g)?;
        }
        st.push(q);
    }
    Ok(Built::Line(st))
}

struct Builder<'a> {
    g: &'a Geo,
    inf: u32,
    v: Vec<[u32; 3]>,
    n: Vec<[u32; 3]>,
    /// first waiting site of each triangle, and the next one after each site
    head: Vec<u32>,
    next: Vec<u32>,
    /// bucket of a site not yet inserted
    home: Vec<u32>,
    /// per triangle: 2 step + (conflict), of the last test
    mark: Vec<u64>,
    step: u64,
    free: Vec<u32>,
    /// position in the ring of the edge that starts at a vertex
    slot: Vec<u32>,
    killed: Vec<u32>,
    stack: Vec<u32>,
    /// (start, end, triangle outside) of the cavity's boundary edges
    edges: Vec<(u32, u32, u32)>,
    ring: Vec<u32>,
    fresh: Vec<u32>,
    half: Vec<bool>,
}

impl<'a> Builder<'a> {
    fn new(g: &'a Geo, n: usize) -> Self {
        let pts = g.x.len();
        Builder {
            g,
            inf: pts as u32,
            v: Vec::with_capacity(2 * n + 8),
            n: Vec::with_capacity(2 * n + 8),
            head: Vec::with_capacity(2 * n + 8),
            next: vec![NONE; pts + 1],
            home: vec![NONE; pts + 1],
            mark: Vec::with_capacity(2 * n + 8),
            step: 0,
            free: Vec::new(),
            slot: vec![NONE; pts + 1],
            killed: Vec::new(),
            stack: Vec::new(),
            edges: Vec::new(),
            ring: Vec::new(),
            fresh: Vec::new(),
            half: Vec::new(),
        }
    }

    fn start(&mut self, [a, b, c]: [u32; 3]) {
        let i = self.inf;
        // 0: the triangle; 1..3: the outsides of its sides b c, c a, a b
        // (into the room `new` reserved: that of all triangles but those of one large cavity)
        self.v.extend([[a, b, c], [c, b, i], [a, c, i], [b, a, i]]);
        self.n.extend([[1, 2, 3], [3, 2, 0], [1, 3, 0], [2, 1, 0]]);
        self.head.extend([NONE; 4]);
        self.mark.extend([0; 4]);
    }

    fn drop_in(&mut self, p: u32, t: u32) {
        self.next[p as usize] = self.head[t as usize];
        self.head[t as usize] = p;
        self.home[p as usize] = t;
    }

    fn place_first(&mut self, p: u32) {
        for t in 1..4u32 {
            let [a, b, _] = self.v[t as usize];
            if self.g.orient(a as usize, b as usize, p as usize) > 0 {
                self.drop_in(p, t);
                return;
            }
        }
        self.drop_in(p, 0);
    }

    /// Is the lifted q strictly below the plane of triangle t (for ghosts: outside the hull, or on its line and below)?
    fn conflict(&self, t: u32, q: u32) -> bool {
        let v = self.v[t as usize];
        let q = q as usize;
        if let Some(k) = v.iter().position(|&x| x == self.inf) {
            let (a, b) = (v[(k + 1) % 3] as usize, v[(k + 2) % 3] as usize);
            let o = self.g.orient(a, b, q);
            return o > 0 || (o == 0 && self.g.below_line(a, b, q));
        }
        let [a, b, c] = v;
        let (r, s, t) = (self.g.row(q, a as usize), self.g.row(q, b as usize), self.g.row(q, c as usize));
        self.g.det(q, &r, &s, &t) > 0
    }

    fn insert(&mut self, q: u32, poll: &mut Poll) -> Result<(), Error> {
        let t0 = self.home[q as usize];
        if t0 >= DEAD {
            return Err(Error::Internal("a site without a triangle"));
        }
        if !self.conflict(t0, q) {
            return Ok(()); // on or above the hull: hidden
        }
        self.step += 1;
        let (yes, no) = (2 * self.step + 1, 2 * self.step);
        self.killed.clear();
        self.edges.clear();
        self.mark[t0 as usize] = yes;
        self.stack.push(t0);
        while let Some(t) = self.stack.pop() {
            self.killed.push(t);
            poll.tick(self.g)?;
            for k in 0..3 {
                let o = self.n[t as usize][k];
                let m = self.mark[o as usize];
                let c = if m == yes {
                    true
                } else if m == no {
                    false
                } else {
                    let c = self.conflict(o, q);
                    self.mark[o as usize] = if c { yes } else { no };
                    if c {
                        self.stack.push(o);
                    }
                    c
                };
                if !c {
                    let v = self.v[t as usize];
                    self.edges.push((v[(k + 1) % 3], v[(k + 2) % 3], o));
                }
            }
        }
        // the boundary is one cycle around q
        let m = self.edges.len();
        for (k, e) in self.edges.iter().enumerate() {
            self.slot[e.0 as usize] = k as u32;
        }
        // start the ring after the vertex at infinity, if it is there
        let first = self.edges.iter().position(|e| e.0 == self.inf);
        let has_inf = first.is_some();
        let mut k = first.unwrap_or(0);
        self.ring.clear(); // ring[j]: index of the j-th edge
        for _ in 0..m {
            self.ring.push(k as u32);
            let s = self.slot[self.edges[k].1 as usize] as usize;
            if s >= m || self.edges[s].0 != self.edges[k].1 {
                return Err(Error::Internal("the boundary of a cavity is not closed"));
            }
            k = s;
        }
        if m < 3 || k != first.unwrap_or(0) {
            return Err(Error::Internal("the boundary of a cavity is not one cycle"));
        }
        // new triangles (q, a, b)
        self.fresh.clear();
        for _ in 0..m {
            let t = match self.free.pop() {
                Some(t) => t,
                None => {
                    self.v.push([0; 3]);
                    self.n.push([0; 3]);
                    self.head.push(NONE);
                    self.mark.push(0);
                    (self.v.len() - 1) as u32
                }
            };
            self.fresh.push(t);
        }
        for j in 0..m {
            let (a, b, o) = self.edges[self.ring[j] as usize];
            let t = self.fresh[j];
            self.v[t as usize] = [q, a, b];
            self.n[t as usize] = [o, self.fresh[(j + 1) % m], self.fresh[(j + m - 1) % m]];
            self.mark[t as usize] = 0;
            let vo = self.v[o as usize];
            // the corner of o off the side a b
            let k = (0..3).find(|&k| vo[k] != a && vo[k] != b);
            match k {
                Some(k) => self.n[o as usize][k] = t,
                None => return Err(Error::Internal("a side with two equal triangles")),
            }
        }
        self.rebucket(q, has_inf, poll)?;
        for &t in &self.killed {
            self.v[t as usize] = [DEAD; 3];
            self.free.push(t);
        }
        Ok(())
    }

    /// Is the angle at q from a to r in [0, pi)?
    fn first_half(&self, q: usize, a: usize, r: usize) -> bool {
        let o = self.g.orient(q, a, r);
        o > 0
            || (o == 0 && {
                let (ax, rx) = (self.g.cmp_x(a, q), self.g.cmp_x(r, q));
                ax == rx && self.g.cmp_y(a, q) == self.g.cmp_y(r, q)
            })
    }

    /// Move the sites of the killed triangles into the new ones around q.
    fn rebucket(&mut self, q: u32, has_inf: bool, poll: &mut Poll) -> Result<(), Error> {
        let g = self.g;
        let m = self.ring.len();
        let qi = q as usize;
        let start = |s: &Self, j: usize| s.edges[s.ring[j] as usize].0;
        self.half.clear();
        if !has_inf {
            let a0 = start(self, 0) as usize;
            self.half.push(true);
            for j in 1..m {
                poll.tick(g)?;
                let h = self.first_half(qi, a0, start(self, j) as usize);
                self.half.push(h);
            }
        }
        for i in 0..self.killed.len() {
            let t = self.killed[i];
            let mut p = self.head[t as usize];
            self.head[t as usize] = NONE;
            while p != NONE {
                poll.tick(g)?;
                let nx = self.next[p as usize];
                if p != q {
                    let r = p as usize;
                    let j = if has_inf {
                        // ring 0 is (inf, y), ring m-1 is (x, inf); the others are finite, from y round to x
                        let y = self.edges[self.ring[0] as usize].1 as usize;
                        let x = self.edges[self.ring[m - 1] as usize].0 as usize;
                        if g.orient(y, qi, r) > 0 {
                            0
                        } else if g.orient(qi, x, r) > 0 {
                            m - 1
                        } else if m == 2 {
                            return Err(Error::Internal("a site outside all triangles"));
                        } else {
                            let (mut lo, mut hi) = (1, m - 1);
                            while hi - lo > 1 {
                                let mid = (lo + hi) / 2;
                                if g.orient(qi, start(self, mid) as usize, r) >= 0 {
                                    lo = mid;
                                } else {
                                    hi = mid;
                                }
                            }
                            lo
                        }
                    } else {
                        let hr = self.first_half(qi, start(self, 0) as usize, r);
                        let (mut lo, mut hi) = (0, m);
                        while hi - lo > 1 {
                            let mid = (lo + hi) / 2;
                            let hm = self.half[mid];
                            let before = if hm != hr { hm } else { g.orient(qi, start(self, mid) as usize, r) >= 0 };
                            if before {
                                lo = mid;
                            } else {
                                hi = mid;
                            }
                        }
                        lo
                    };
                    let t = self.fresh[j];
                    self.drop_in(p, t);
                }
                p = nx;
            }
        }
        Ok(())
    }

    fn finish(self) -> Tri {
        let mut at = vec![NONE; self.inf as usize + 1];
        for (t, v) in self.v.iter().enumerate() {
            if v[0] != DEAD {
                for &c in v {
                    at[c as usize] = t as u32;
                }
            }
        }
        Tri { v: self.v, n: self.n, inf: self.inf, at }
    }
}

impl Tri {
    pub(crate) fn alive(&self, t: usize) -> bool {
        self.v[t][0] != DEAD
    }

    /// The neighbours of site i counterclockwise, starting after the vertex at infinity if that is one of them, and the
    /// triangles between them (triangle k lies between neighbour k and k + 1).  Returns whether infinity is a neighbour.
    pub(crate) fn star(&self, i: usize, nb: &mut Vec<u32>, ts: &mut Vec<u32>) -> Result<bool, Error> {
        nb.clear();
        ts.clear();
        let t0 = self.at[i];
        let mut t = t0;
        let mut inf_at = None;
        loop {
            let v = self.v[t as usize];
            let Some(k) = v.iter().position(|&x| x == i as u32) else {
                return Err(Error::Internal("a star that is not closed"));
            };
            let a = v[(k + 1) % 3];
            if a == self.inf {
                inf_at = Some(nb.len());
            }
            nb.push(a);
            ts.push(t);
            t = self.n[t as usize][(k + 1) % 3];
            if t == t0 {
                break;
            }
            if nb.len() > self.v.len() {
                return Err(Error::Internal("a star that is not closed"));
            }
        }
        if let Some(k) = inf_at {
            nb.rotate_left(k);
            ts.rotate_left(k);
            nb.remove(0);
            ts.remove(0);
            ts.pop();
        }
        Ok(inf_at.is_some())
    }
}
