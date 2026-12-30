//! The triangulation: checks, neighbours, exact location.

use crate::boxes::{Bx, Tree};
use crate::exact::area;
use crate::{add_up, copied, filled, numbers, pause, tick, Cancel, Error, MAX_COORDINATE, MAX_POINTS, MAX_TRIANGLES};
use std::sync::OnceLock;

pub(crate) const NONE: u32 = u32::MAX;

/// Checked points, counterclockwise triangles and their neighbours.
pub struct Triangulation {
    pub(crate) pts: Vec<[f64; 2]>,
    pub(crate) tri: Vec<[u32; 3]>,
    /// `nbr[t][i]`: across the edge opposite to corner i, or `NONE`.
    pub(crate) nbr: Vec<[u32; 3]>,
    /// The least triangle at each point, or `NONE`.
    pub(crate) least: Vec<u32>,
    pub(crate) lo: [f64; 2],
    pub(crate) hi: [f64; 2],
    convex: bool,
    grid: Grid,
    tri_tree: OnceLock<Tree<2>>,
    vertex_tree: OnceLock<Tree<2>>,
    edge_tree: OnceLock<Tree<2>>,
}

struct Grid {
    nx: usize,
    ny: usize,
    sx: f64,
    sy: f64,
    hint: Vec<u32>,
}

/// State of a series of queries.
pub(crate) struct Walker {
    last: u32,
    cell: usize,
    stack: Vec<u32>,
    /// Steps since `cancel` was last asked.
    pub(crate) work: usize,
}

pub(crate) fn check_points<const D: usize>(points: &[[f64; D]], cancel: Cancel) -> Result<(), Error> {
    if points.len() > MAX_POINTS {
        return Err(Error::TooLarge("points"));
    }
    for (point, p) in points.iter().enumerate() {
        tick(point, cancel)?;
        if p.iter().any(|x| !x.is_finite()) {
            return Err(Error::NotFinite { point });
        }
        if p.iter().any(|x| x.abs() > MAX_COORDINATE) {
            return Err(Error::CoordinateTooLarge { point });
        }
    }
    Ok(())
}

impl Triangulation {
    pub fn new(points: &[[f64; 2]], triangles: &[[u32; 3]], neighbours: Option<&[[i32; 3]]>, cancel: Cancel) -> Result<Self, Error> {
        if triangles.is_empty() {
            return Err(Error::Empty);
        }
        if triangles.len() > MAX_TRIANGLES {
            return Err(Error::TooLarge("triangles"));
        }
        if let Some(nb) = neighbours {
            if nb.len() != triangles.len() {
                return Err(Error::Shape { what: "neighbours", expected: triangles.len(), got: nb.len() });
            }
        }
        check_points(points, cancel)?;
        let n = points.len();
        let mut least = filled(n, NONE)?;
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        for (cell, t) in triangles.iter().enumerate() {
            tick(cell, cancel)?;
            if let Some(corner) = t.iter().position(|&v| v as usize >= n) {
                return Err(Error::Index { cell, corner });
            }
            let p = t.map(|v| points[v as usize]);
            let a = area(p[0], p[1], p[2]).m;
            if a == 0.0 {
                return Err(Error::Degenerate { cell });
            }
            if a < 0.0 {
                return Err(Error::Clockwise { cell });
            }
            for (&v, q) in t.iter().zip(&p) {
                let l = &mut least[v as usize];
                *l = (*l).min(cell as u32);
                for d in 0..2 {
                    lo[d] = lo[d].min(q[d]);
                    hi[d] = hi[d].max(q[d]);
                }
            }
        }
        let nbr = adjacency(n, triangles, cancel)?;
        if let Some(nb) = neighbours {
            for (cell, (a, b)) in nb.iter().zip(&nbr).enumerate() {
                tick(cell, cancel)?;
                for corner in 0..3 {
                    let own = if b[corner] == NONE { -1 } else { i64::from(b[corner]) };
                    if own != i64::from(a[corner]) {
                        return Err(Error::NeighbourMismatch { cell, corner });
                    }
                }
            }
        }
        let mut s = Triangulation {
            pts: copied(points)?,
            tri: copied(triangles)?,
            nbr,
            least,
            lo,
            hi,
            convex: false,
            grid: Grid { nx: 1, ny: 1, sx: 0.0, sy: 0.0, hint: Vec::new() },
            tri_tree: OnceLock::new(),
            vertex_tree: OnceLock::new(),
            edge_tree: OnceLock::new(),
        };
        s.convex = s.boundary_is_convex(cancel)?;
        if s.convex {
            s.grid = s.make_grid(cancel)?;
        } else {
            s.tri_tree(cancel)?;
        }
        Ok(s)
    }

    pub fn points(&self) -> &[[f64; 2]] {
        &self.pts
    }

    pub fn triangles(&self) -> &[[u32; 3]] {
        &self.tri
    }

    /// The triangle across the edge opposite to `corner`.
    pub fn neighbour(&self, cell: usize, corner: usize) -> Option<usize> {
        self.nbr.get(cell)?.get(corner).filter(|&&t| t != NONE).map(|&t| t as usize)
    }

    /// True if the boundary is one convex polygon; then the triangles cover
    /// it once and meet properly (SPEC.md, Proposition 1).
    pub fn is_convex(&self) -> bool {
        self.convex
    }

    pub(crate) fn corners(&self, t: usize) -> [[f64; 2]; 3] {
        self.tri[t].map(|v| self.pts[v as usize])
    }

    fn boundary_is_convex(&self, cancel: Cancel) -> Result<bool, Error> {
        // the boundary edge that leaves each vertex
        let mut next = filled(self.pts.len(), NONE)?;
        let mut count = 0usize;
        let mut start = NONE;
        for (t, nb) in self.nbr.iter().enumerate() {
            tick(t, cancel)?;
            for i in 0..3 {
                if nb[i] == NONE {
                    let (a, b) = (self.tri[t][(i + 1) % 3], self.tri[t][(i + 2) % 3]);
                    if next[a as usize] != NONE {
                        return Ok(false);
                    }
                    next[a as usize] = b;
                    start = a;
                    count += 1;
                }
            }
        }
        if start == NONE {
            return Ok(false);
        }
        // directions with dy > 0, or dy = 0 and dx > 0
        let upper = |a: [f64; 2], b: [f64; 2]| b[1] > a[1] || (b[1] == a[1] && b[0] > a[0]);
        let mut turns = 0;
        let mut a = start;
        for step in 0..count {
            tick(step, cancel)?;
            let b = next[a as usize];
            let c = if b == NONE { NONE } else { next[b as usize] };
            if c == NONE || (b == start && step + 1 != count) {
                return Ok(false);
            }
            let (p, q, r) = (self.pts[a as usize], self.pts[b as usize], self.pts[c as usize]);
            let (u, v) = (upper(p, q), upper(q, r));
            let o = area(p, q, r).m;
            if o < 0.0 || (o == 0.0 && u != v) {
                return Ok(false);
            }
            turns += usize::from(!u && v);
            a = b;
        }
        Ok(a == start && turns == 1)
    }

    fn make_grid(&self, cancel: Cancel) -> Result<Grid, Error> {
        let (w, h) = (self.hi[0] - self.lo[0], self.hi[1] - self.lo[1]);
        let cells = (self.tri.len() / 2).clamp(1, 1 << 22) as f64;
        let nx = (cells * (w / h)).sqrt().clamp(1.0, cells);
        let nx = if nx.is_finite() { nx as usize } else { 1 };
        let ny = ((cells / nx as f64) as usize).max(1);
        let scale = |n: usize, w: f64| {
            let s = n as f64 / w;
            if s.is_finite() { s } else { 0.0 }
        };
        let mut g = Grid { nx, ny, sx: scale(nx, w), sy: scale(ny, h), hint: filled(nx * ny, NONE)? };
        for t in 0..self.tri.len() {
            tick(t, cancel)?;
            let p = self.corners(t);
            let c = [0, 1].map(|d| p[0][d] / 3.0 + p[1][d] / 3.0 + p[2][d] / 3.0);
            let k = self.cell(&g, c);
            g.hint[k] = t as u32;
        }
        // empty cells take the hint of a cell before or after them
        let mut last = NONE;
        for pass in 0..2 {
            for i in 0..g.hint.len() {
                tick(i, cancel)?;
                let k = if pass == 0 { i } else { g.hint.len() - 1 - i };
                if g.hint[k] == NONE {
                    g.hint[k] = last;
                } else {
                    last = g.hint[k];
                }
            }
        }
        Ok(g)
    }

    #[inline]
    fn cell(&self, g: &Grid, q: [f64; 2]) -> usize {
        // casts saturate, and NaN becomes 0
        let x = (((q[0] - self.lo[0]) * g.sx) as usize).min(g.nx - 1);
        let y = (((q[1] - self.lo[1]) * g.sy) as usize).min(g.ny - 1);
        y * g.nx + x
    }

    pub(crate) fn walker(&self) -> Walker {
        Walker { last: 0, cell: usize::MAX, stack: Vec::new(), work: 0 }
    }

    /// The least triangle that contains q, or `None`.  Exact.
    #[inline]
    pub(crate) fn find(&self, q: [f64; 2], w: &mut Walker, cancel: Cancel) -> Result<Option<usize>, Error> {
        let inside = (0..2).all(|d| q[d] >= self.lo[d] && q[d] <= self.hi[d]);
        if !inside {
            return Ok(None); // also NaN
        }
        if self.convex {
            let cell = self.cell(&self.grid, q);
            if cell != w.cell {
                w.cell = cell;
                w.last = self.grid.hint[cell];
            }
            let r = self.walk(q, w);
            pause(&mut w.work, cancel)?;
            if let Some(r) = r {
                return Ok(r);
            }
        }
        self.search(q, w, cancel)
    }

    /// `None` if the walk was given up.
    #[inline]
    fn walk(&self, q: [f64; 2], w: &mut Walker) -> Option<Option<usize>> {
        let mut t = w.last as usize;
        let mut from = NONE;
        let cap = 64 + 4 * self.tri.len().isqrt();
        'step: for step in 0..cap {
            w.work += 1;
            let p = self.corners(t);
            let nb = self.nbr[t];
            let mut zero = [false; 3];
            for k in 0..3 {
                let i = (k + step) % 3;
                if nb[i] == from && from != NONE {
                    continue; // q is strictly on this side
                }
                let o = area(p[(i + 1) % 3], p[(i + 2) % 3], q).m;
                if o < 0.0 {
                    w.last = t as u32;
                    if nb[i] == NONE {
                        return Some(None);
                    }
                    from = t as u32;
                    t = nb[i] as usize;
                    continue 'step;
                }
                zero[i] = o == 0.0;
            }
            w.last = t as u32;
            let r = match zero {
                [false, false, false] => t as u32,
                [true, true, _] => self.least[self.tri[t][2] as usize],
                [_, true, true] => self.least[self.tri[t][0] as usize],
                [true, _, true] => self.least[self.tri[t][1] as usize],
                [true, _, _] => nb[0].min(t as u32),
                [_, true, _] => nb[1].min(t as u32),
                [_, _, true] => nb[2].min(t as u32),
            };
            return Some(Some(r as usize));
        }
        None
    }

    fn search(&self, q: [f64; 2], w: &mut Walker, cancel: Cancel) -> Result<Option<usize>, Error> {
        let tree = self.tri_tree(cancel)?;
        let mut best = NONE;
        tree.containing(q, &mut w.stack, &mut w.work, cancel, &mut |t| {
            if t < best {
                let p = self.corners(t as usize);
                if (0..3).all(|i| area(p[i], p[(i + 1) % 3], q).m >= 0.0) {
                    best = t;
                }
            }
        })?;
        Ok((best != NONE).then_some(best as usize))
    }

    fn tri_tree(&self, cancel: Cancel) -> Result<&Tree<2>, Error> {
        let make = || {
            let ids = numbers(self.tri.len(), &|_| true, cancel)?;
            Tree::new(ids, &|t| hull(&self.corners(t as usize)), cancel)
        };
        lazily(&self.tri_tree, make)
    }

    /// The tree of all points that belong to a triangle.
    pub(crate) fn vertex_tree(&self, cancel: Cancel) -> Result<&Tree<2>, Error> {
        let make = || {
            let ids = numbers(self.pts.len(), &|v| self.least[v] != NONE, cancel)?;
            Tree::new(ids, &|v| (self.pts[v as usize], self.pts[v as usize]), cancel)
        };
        lazily(&self.vertex_tree, make)
    }

    /// The tree of the boundary edges, numbered 3 t + i.
    pub(crate) fn edge_tree(&self, cancel: Cancel) -> Result<&Tree<2>, Error> {
        let make = || {
            let mut ids = Vec::new();
            for (t, nb) in self.nbr.iter().enumerate() {
                tick(t, cancel)?;
                for (i, &x) in nb.iter().enumerate() {
                    if x == NONE {
                        ids.try_reserve(1).map_err(|_| Error::Memory)?;
                        ids.push((3 * t + i) as u32);
                    }
                }
            }
            Tree::new(ids, &|e| hull(&self.edge(e)), cancel)
        };
        lazily(&self.edge_tree, make)
    }

    /// The ends of edge 3 t + i.
    pub(crate) fn edge(&self, e: u32) -> [[f64; 2]; 2] {
        let (t, i) = (e as usize / 3, e as usize % 3);
        let p = self.corners(t);
        [p[(i + 1) % 3], p[(i + 2) % 3]]
    }

    /// For each query the least triangle containing it, or -1.
    pub fn locate(&self, queries: &[[f64; 2]], cancel: Cancel) -> Result<Vec<i32>, Error> {
        crate::table_len(queries.len(), 1, "queries")?;
        let mut out = filled(queries.len(), -1i32)?;
        let mut w = self.walker();
        for (i, (&q, r)) in queries.iter().zip(&mut out).enumerate() {
            tick(i, cancel)?;
            if let Some(t) = self.find(q, &mut w, cancel)? {
                *r = t as i32;
            }
        }
        Ok(out)
    }
}

pub(crate) fn lazily<'a, T>(slot: &'a OnceLock<T>, make: impl FnOnce() -> Result<T, Error>) -> Result<&'a T, Error> {
    if let Some(t) = slot.get() {
        return Ok(t);
    }
    let t = make()?;
    Ok(slot.get_or_init(|| t))
}

pub(crate) fn hull<const D: usize, const K: usize>(p: &[[f64; D]; K]) -> Bx<D> {
    let mut b = ([f64::INFINITY; D], [f64::NEG_INFINITY; D]);
    for x in p {
        for d in 0..D {
            b.0[d] = b.0[d].min(x[d]);
            b.1[d] = b.1[d].max(x[d]);
        }
    }
    b
}

/// Neighbours of counterclockwise triangles.
fn adjacency(n: usize, tri: &[[u32; 3]], cancel: Cancel) -> Result<Vec<[u32; 3]>, Error> {
    // edges sorted by smaller end (counting), then larger end
    let mut start = filled(n + 1, 0u32)?;
    let ends = |t: &[u32; 3], i: usize| {
        let (a, b) = (t[(i + 1) % 3], t[(i + 2) % 3]);
        (a.min(b), a.max(b), a < b)
    };
    for (c, t) in tri.iter().enumerate() {
        tick(c, cancel)?;
        for i in 0..3 {
            start[ends(t, i).0 as usize + 1] += 1;
        }
    }
    add_up(&mut start, cancel)?;
    let mut at = copied(&start)?;
    let mut list = filled(3 * tri.len(), (0u32, 0u32, false))?;
    for (c, t) in tri.iter().enumerate() {
        tick(c, cancel)?;
        for i in 0..3 {
            let (a, b, up) = ends(t, i);
            let k = &mut at[a as usize];
            list[*k as usize] = (b, (3 * c + i) as u32, up);
            *k += 1;
        }
    }
    let mut nbr = filled(tri.len(), [NONE; 3])?;
    for v in 0..n {
        tick(v, cancel)?;
        let l = &mut list[start[v] as usize..start[v + 1] as usize];
        l.sort_unstable();
        for (k, w) in l.windows(2).enumerate() {
            tick(k + 1, cancel)?;
            let (x, y) = (w[0], w[1]);
            if x.0 != y.0 {
                continue;
            }
            let (s, t) = (x.1 as usize, y.1 as usize);
            if x.2 == y.2 || nbr[s / 3][s % 3] != NONE {
                return Err(Error::EdgeOverlap { first: s / 3, second: t / 3 });
            }
            nbr[s / 3][s % 3] = (t / 3) as u32;
            nbr[t / 3][t % 3] = (s / 3) as u32;
        }
    }
    Ok(nbr)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Walk (from everywhere) and exhaustive search on a grid with random
    /// diagonals and random flips; queries on corners, edges and beside them.
    #[test]
    fn walk_and_search_agree() {
        let n = 12u32;
        let mut s = 1u64;
        let mut rnd = |m: u64| {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 33) % m
        };
        let pts: Vec<[f64; 2]> = (0..n * n).map(|i| [f64::from(i % n), f64::from(i / n)]).collect();
        let mut tri = Vec::new();
        for y in 0..n - 1 {
            for x in 0..n - 1 {
                let a = y * n + x;
                let (b, c, d) = (a + 1, a + n + 1, a + n);
                if rnd(2) == 0 {
                    tri.extend([[a, b, c], [a, c, d]]);
                } else {
                    tri.extend([[a, b, d], [b, c, d]]);
                }
            }
        }
        for round in 0..20 {
            for _ in 0..300 * round {
                let nbr = |tri: &[[u32; 3]], t: usize, i: u32, j: u32| {
                    (0..tri.len()).find(|&s| s != t && tri[s].contains(&i) && tri[s].contains(&j))
                };
                let (t, k) = (rnd(tri.len() as u64) as usize, rnd(3) as usize);
                let [a, i, j] = [tri[t][k], tri[t][(k + 1) % 3], tri[t][(k + 2) % 3]];
                if let Some(o) = nbr(&tri, t, i, j) {
                    if let Some(&b) = tri[o].iter().find(|&&v| v != i && v != j) {
                        let p = |v: u32| pts[v as usize];
                        if area(p(a), p(i), p(b)).m > 0.0 && area(p(a), p(b), p(j)).m > 0.0 {
                            tri[t] = [a, i, b];
                            tri[o] = [a, b, j];
                        }
                    }
                }
                if round > 4 {
                    break;
                }
            }
            let t = Triangulation::new(&pts, &tri, None, &|| false).unwrap();
            assert!(t.is_convex());
            let mut w = t.walker();
            let mut done = 0;
            for _ in 0..5_000 {
                let c = |r: u64| r as f64 / 4.0 - 0.5;
                let mut q = [c(rnd(49)), c(rnd(49))];
                if rnd(4) == 0 {
                    q[0] = if rnd(2) == 0 { q[0].next_up() } else { q[0].next_down() };
                }
                w.last = rnd(tri.len() as u64) as u32;
                let slow = t.search(q, &mut w, &|| false).unwrap();
                if let Some(r) = t.walk(q, &mut w) {
                    done += 1;
                    assert_eq!(r, slow, "{q:?}");
                }
                assert_eq!(t.find(q, &mut w, &|| false).unwrap(), slow);
            }
            assert!(done > 2_500);
        }
    }
}
