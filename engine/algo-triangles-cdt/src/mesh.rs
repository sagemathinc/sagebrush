//! The triangulation with ghosts, insertion of runs into it, the tie rule and the flags.

use crate::cavity::{Counts, Local, EDGE};
use crate::pred::{incircle, orient, Coord, Pt};
use crate::{random, Stop, Ticker};

const NONE: u32 = u32::MAX;

#[derive(Clone)]
pub(crate) struct Mesh<'a, C> {
    pub pts: &'a [Pt<C>],
    /// Origin of each half-edge; three per triangle, counterclockwise. `ghost()` is the vertex at infinity.
    pub org: Vec<u32>,
    pub adj: Vec<u32>,
    pub mark: Vec<bool>,
    /// A half-edge out of each vertex.
    out: Vec<u32>,
}

pub(crate) fn nxt(h: u32) -> u32 {
    if h % 3 == 2 {
        h - 2
    } else {
        h + 1
    }
}
pub(crate) fn prv(h: u32) -> u32 {
    if h % 3 == 0 {
        h + 2
    } else {
        h - 1
    }
}

/// Why an insertion stopped.
pub(crate) enum Halt {
    Stop(Stop),
    /// A run crosses another one away from every vertex.
    Crossing,
}

impl From<Stop> for Halt {
    fn from(s: Stop) -> Halt {
        Halt::Stop(s)
    }
}

/// What lies in the direction of the target.
enum Seen {
    /// An edge along the segment.
    Edge(u32),
    /// The segment enters the triangle of this half-edge and leaves it through the opposite side.
    Through(u32),
}

/// Turns counterclockwise about v, looking for the direction to b.
struct Turn {
    v: u32,
    b: u32,
    h: u32,
    /// Side of the end of h, relative to the line v b.
    side: i32,
}

/// Work space of the insertions.
#[derive(Default)]
struct Work {
    left: Vec<(u32, u32)>,
    right: Vec<(u32, u32)>,
    dead: Vec<u32>,
    chain: Vec<u32>,
    local: Local,
    remap: Vec<u32>,
}

/// A chain edge of a cavity before the change: its half-edge inside, the reverse, the mark.
struct Rim {
    old: u32,
    twin: u32,
    mark: bool,
    new: u32,
}

impl<'a, C: Coord> Mesh<'a, C> {
    pub(crate) fn new(pts: &'a [Pt<C>], halves: crate::dt::Halves, tick: &mut Ticker) -> Result<Self, Stop> {
        let mut out = vec![NONE; pts.len()];
        for (h, &v) in halves.org.iter().enumerate() {
            tick.tick()?;
            if let Some(o) = out.get_mut(v as usize) {
                *o = h as u32;
            }
        }
        let mark = vec![false; halves.org.len()];
        Ok(Mesh { pts, org: halves.org, adj: halves.adj, mark, out })
    }
    pub(crate) fn ghost(&self) -> u32 {
        self.pts.len() as u32
    }
    fn org(&self, h: u32) -> u32 {
        self.org[h as usize]
    }
    fn adj(&self, h: u32) -> u32 {
        self.adj[h as usize]
    }
    fn p(&self, v: u32) -> Pt<C> {
        self.pts[v as usize]
    }
    pub(crate) fn is_ghost(&self, t: u32) -> bool {
        let g = self.ghost();
        self.org[3 * t as usize..3 * t as usize + 3].contains(&g)
    }

    /// Side of x relative to the line v -> b; `None` if x is on it in the direction of b.
    fn side(&self, v: u32, b: u32, x: u32) -> Option<i32> {
        if x == self.ghost() {
            return Some(0);
        }
        match orient(self.p(v), self.p(b), self.p(x)) {
            0 if (x > v) == (b > v) => None,
            s => Some(s),
        }
    }

    fn turn(&self, v: u32, b: u32) -> Result<Turn, Seen> {
        let h = self.out[v as usize];
        match self.side(v, b, self.org(nxt(h))) {
            None => Err(Seen::Edge(h)),
            Some(side) => Ok(Turn { v, b, h, side }),
        }
    }

    fn step(&self, t: &mut Turn) -> Option<Seen> {
        let q = prv(t.h);
        let left = self.adj(q);
        match self.side(t.v, t.b, self.org(q)) {
            None => return Some(Seen::Edge(left)),
            Some(s) => {
                if t.side < 0 && s > 0 {
                    return Some(Seen::Through(t.h));
                }
                t.side = s;
                t.h = left;
            }
        }
        None
    }

    /// Finds the start of the segment from v to b at either end, turning about both in step (Shewchuk and Brown,
    /// section 7). The flag is true if it was found at b, looking towards v.
    fn locate(&self, v: u32, b: u32, tick: &mut Ticker) -> Result<(Seen, bool), Stop> {
        let mut at_v = match self.turn(v, b) {
            Ok(t) => t,
            Err(s) => return Ok((s, false)),
        };
        let mut at_b = match self.turn(b, v) {
            Ok(t) => t,
            Err(s) => return Ok((s, true)),
        };
        for _ in 0..=self.org.len() {
            tick.tick()?;
            if let Some(s) = self.step(&mut at_v) {
                return Ok((s, false));
            }
            if let Some(s) = self.step(&mut at_b) {
                return Ok((s, true));
            }
        }
        Err(Stop::Internal("no triangle in the direction of a constraint"))
    }

    /// Inserts the runs in random order and returns the list of vertices on each.
    pub(crate) fn insert_runs(
        &mut self,
        runs: &[(u32, u32)],
        counts: &mut Counts,
        tick: &mut Ticker,
    ) -> Result<Vec<Vec<u32>>, Halt> {
        let mut lists = vec![Vec::new(); runs.len()];
        let mut order: Vec<u32> = (0..runs.len() as u32).collect();
        let mut rng = 88172645463325252u64; // the start value of Marsaglia's example
        for i in (1..order.len()).rev() {
            tick.tick()?;
            order.swap(i, (random(&mut rng) % (i as u64 + 1)) as usize);
        }
        let mut work = Work { remap: vec![NONE; if runs.is_empty() { 0 } else { self.org.len() }], ..Work::default() };
        for &r in &order {
            let (mut v, mut b) = runs[r as usize];
            let (mut head, mut tail) = (vec![v], vec![b]);
            while v != b {
                tick.tick()?;
                let (seen, at_b) = self.locate(v, b, tick)?;
                let (from, to) = if at_b { (b, v) } else { (v, b) };
                let w = match seen {
                    Seen::Edge(h) => {
                        self.mark[h as usize] = true;
                        let o = self.adj(h);
                        self.mark[o as usize] = true;
                        self.org(o)
                    }
                    Seen::Through(h) => self.cut(from, to, h, &mut work, &mut rng, counts, tick)?,
                };
                if w == to {
                    break;
                }
                if at_b {
                    b = w;
                    tail.push(w);
                } else {
                    v = w;
                    head.push(w);
                }
            }
            head.extend(tail.iter().rev());
            lists[r as usize] = head;
        }
        Ok(lists)
    }

    /// Inserts the piece from v towards b that starts through the triangle of h; returns its other end.
    #[allow(clippy::too_many_arguments)]
    fn cut(
        &mut self,
        v: u32,
        b: u32,
        h: u32,
        work: &mut Work,
        rng: &mut u64,
        counts: &mut Counts,
        tick: &mut Ticker,
    ) -> Result<u32, Halt> {
        let Work { left, right, dead, chain, local, remap } = work;
        left.clear();
        right.clear();
        dead.clear();
        // left: half-edges towards v; right: half-edges away from v; both with the cavity on their left
        dead.push(h / 3);
        right.push((v, h));
        left.push((v, prv(h)));
        let mut e = nxt(h); // the crossed edge, from the right side to the left side
        let w = loop {
            tick.tick()?;
            if self.mark[e as usize] {
                return Err(Halt::Crossing);
            }
            let t = self.adj(e);
            dead.push(t / 3);
            let (to_x, from_x) = (nxt(t), prv(t));
            let x = self.org(from_x);
            if x == self.ghost() || dead.len() > self.org.len() / 3 {
                return Err(Stop::Internal("a constraint left the hull").into());
            }
            let s = orient(self.p(v), self.p(b), self.p(x));
            if s >= 0 {
                left.push((self.org(nxt(from_x)), from_x));
            }
            if s <= 0 {
                right.push((self.org(to_x), to_x));
            }
            match s {
                0 => break x,
                1 => e = to_x,
                _ => e = from_x,
            }
        };
        // Left chain from w to v, right chain from v to w.
        left.reverse();
        let mut rims: Vec<Rim> = Vec::with_capacity(left.len() + right.len());
        for &(_, h) in left.iter().chain(right.iter()) {
            tick.tick()?;
            rims.push(Rim { old: h, twin: self.adj(h), mark: self.mark[h as usize], new: NONE });
        }
        let mut base = [NONE; 2];
        let (mut slot, mut rim0) = (0, 0);
        for (side, edges) in [&*left, &*right].into_iter().enumerate() {
            chain.clear();
            if side == 0 {
                // the pairs hold the end of each half-edge
                chain.push(w);
                chain.extend(edges.iter().map(|e| e.0));
            } else {
                chain.extend(edges.iter().map(|e| e.0));
                chain.push(w);
            }
            local.fill(self.pts, chain, rng, counts, tick)?;
            let count = local.org.len() / 3;
            let slots = dead.get(slot..slot + count).ok_or(Stop::Internal("a cavity has the wrong size"))?;
            let global = |l: u32| 3 * slots[l as usize / 3] + l % 3;
            for l in 0..local.org.len() as u32 {
                tick.tick()?;
                let (g, o) = (global(l), local.adj[l as usize]);
                let x = chain[local.org[l as usize] as usize];
                self.org[g as usize] = x;
                self.out[x as usize] = g;
                self.mark[g as usize] = false;
                if o < EDGE {
                    self.adj[g as usize] = global(o);
                } else if (o - EDGE) as usize == edges.len() {
                    base[side] = g;
                } else {
                    rims[rim0 + (o - EDGE) as usize].new = g;
                }
            }
            slot += count;
            rim0 += edges.len();
        }
        if slot != dead.len() || base.contains(&NONE) || rims.iter().any(|r| r.new == NONE) {
            return Err(Stop::Internal("a cavity has the wrong size").into());
        }
        // A twin may itself have been inside the cavity (an edge with the cavity on both sides).
        for r in &rims {
            remap[r.old as usize] = r.new;
        }
        for r in &rims {
            tick.tick()?;
            let t = match remap[r.twin as usize] {
                NONE => r.twin,
                t => t,
            };
            self.adj[r.new as usize] = t;
            self.adj[t as usize] = r.new;
            self.mark[r.new as usize] = r.mark;
        }
        for r in &rims {
            remap[r.old as usize] = NONE;
        }
        self.adj[base[0] as usize] = base[1];
        self.adj[base[1] as usize] = base[0];
        self.mark[base[0] as usize] = true;
        self.mark[base[1] as usize] = true;
        Ok(w)
    }

    /// The tie rule: each cell of cocircular triangles becomes the fan from its smallest vertex.
    pub(crate) fn fan_cells(&mut self, tick: &mut Ticker) -> Result<(), Stop> {
        let g = self.ghost();
        let mut flat = vec![false; self.org.len()];
        let mut any = false;
        for h in 0..self.org.len() as u32 {
            let o = self.adj(h);
            tick.tick()?;
            if o < h || self.mark[h as usize] {
                continue;
            }
            let (a, b, c, d) = (self.org(h), self.org(nxt(h)), self.org(prv(h)), self.org(prv(o)));
            if a != g && b != g && c != g && d != g && incircle(self.p(a), self.p(b), self.p(c), self.p(d)) == 0 {
                flat[h as usize] = true;
                flat[o as usize] = true;
                any = true;
            }
        }
        if !any {
            return Ok(());
        }
        let mut seen = vec![false; self.org.len() / 3];
        let mut cell = Vec::new();
        let mut rim: Vec<(u32, u32, u32, bool)> = Vec::new();
        for t0 in 0..seen.len() as u32 {
            tick.tick()?;
            if seen[t0 as usize] || !(0..3).any(|k| flat[(3 * t0 + k) as usize]) {
                continue;
            }
            cell.clear();
            cell.push(t0);
            seen[t0 as usize] = true;
            let mut i = 0;
            let mut low = (NONE, NONE);
            while i < cell.len() {
                tick.tick()?;
                for h in 3 * cell[i]..3 * cell[i] + 3 {
                    if !flat[h as usize] {
                        low = low.min((self.org(h), h)); // a side of the cell
                        continue;
                    }
                    let t = self.adj(h) / 3;
                    if !seen[t as usize] {
                        seen[t as usize] = true;
                        cell.push(t);
                    }
                }
                i += 1;
            }
            if cell.iter().all(|&t| self.org[3 * t as usize..3 * t as usize + 3].contains(&low.0)) {
                continue;
            }
            // the sides of the cell in order, from its smallest vertex
            rim.clear();
            let mut h = low.1;
            loop {
                tick.tick()?;
                rim.push((self.org(h), h, self.adj(h), self.mark[h as usize]));
                h = nxt(h);
                while flat[h as usize] {
                    h = nxt(self.adj(h));
                }
                if h == low.1 || rim.len() > cell.len() + 2 {
                    break;
                }
            }
            if rim.len() != cell.len() + 2 {
                return Err(Stop::Internal("a cell of cocircular vertices is not a polygon"));
            }
            let k = cell.len();
            for (i, &t) in cell.iter().enumerate() {
                let tri = [low.0, rim[i + 1].0, rim[i + 2].0];
                self.org[3 * t as usize..3 * t as usize + 3].copy_from_slice(&tri);
                let mut set = |h: u32, r: &(u32, u32, u32, bool)| {
                    self.adj[h as usize] = r.2;
                    self.adj[r.2 as usize] = h;
                    self.mark[h as usize] = r.3;
                };
                set(3 * t + 1, &rim[i + 1]);
                if i == 0 {
                    set(3 * t, &rim[0]);
                }
                if i + 1 == k {
                    set(3 * t + 2, &rim[k + 1]);
                } else {
                    let u = cell[i + 1];
                    self.adj[3 * t as usize + 2] = 3 * u;
                    self.adj[3 * u as usize] = 3 * t + 2;
                    self.mark[3 * t as usize + 2] = false;
                    self.mark[3 * u as usize] = false;
                }
            }
        }
        Ok(())
    }

    /// Joins triangles over unmarked edges. Returns the region of each triangle, and for each region the pair
    /// (region from which it was first reached, the marked half-edge crossed). Region 0 is outside the hull.
    #[allow(clippy::type_complexity)]
    pub(crate) fn regions(&self, tick: &mut Ticker) -> Result<(Vec<u32>, Vec<(u32, u32)>), Stop> {
        let nt = self.org.len() / 3;
        let mut region = vec![NONE; nt];
        let mut from = vec![(NONE, NONE)];
        let g = self.ghost();
        let start = self.org.iter().position(|&v| v == g).unwrap_or(0) as u32 / 3;
        let mut border: Vec<(u32, u32)> = vec![(NONE, 3 * start)]; // (region it is seen from, half-edge inside)
        let mut stack = Vec::new();
        let mut head = 0;
        while let Some(&(parent, h)) = border.get(head) {
            head += 1;
            tick.tick()?;
            if region[h as usize / 3] != NONE {
                continue;
            }
            let id = if parent == NONE {
                0
            } else {
                from.push((parent, h));
                from.len() as u32 - 1
            };
            region[h as usize / 3] = id;
            stack.push(h / 3);
            while let Some(t) = stack.pop() {
                tick.tick()?;
                for e in 3 * t..3 * t + 3 {
                    let o = self.adj(e);
                    if region[o as usize / 3] != NONE {
                        continue;
                    }
                    if self.mark[e as usize] {
                        border.push((id, o));
                    } else {
                        region[o as usize / 3] = id;
                        stack.push(o / 3);
                    }
                }
            }
        }
        Ok((region, from))
    }
}
