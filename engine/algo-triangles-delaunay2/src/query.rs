//! The finished triangulation and the questions it answers.
use crate::insert::{order, push, reserve, Site, Ticker, NONE};
use crate::exact::Coord;
use crate::predicates::{circumcentre, compare_distance, orient};
use crate::{Error, Raw};
use std::collections::HashSet;

/// A circumcentre: the exact coordinates, each rounded once; `err` bounds the error of both.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Centre {
    pub x: f64,
    pub y: f64,
    pub err: f64,
}

fn centre<C: Coord>(t: [[C; 2]; 3]) -> Centre {
    let [x, y] = circumcentre(t[0], t[1], t[2]);
    let m = x.abs().max(y.abs());
    let err = if m.is_finite() {
        // half the distance to the next float above, computed as an exponent
        let e = ((m.to_bits() >> 52) as i64).max(1) - 1075;
        // half of the subnormal gap is not a float; its upper neighbour is
        if e <= -1074 {
            f64::from_bits(1)
        } else {
            crate::exact::pow2(e - 1)
        }
    } else {
        f64::INFINITY
    };
    Centre { x, y, err }
}

/// All sites on one line, or fewer than 3.
#[derive(Debug, Clone)]
pub struct Path<C> {
    pub(crate) order: Vec<u32>,
    pub(crate) line: Vec<[C; 2]>,
    pub(crate) safe: bool,
}

impl<C: Coord> Path<C> {
    /// The sites sorted by (x, y).
    pub fn sites(&self) -> &[u32] {
        &self.order
    }

    /// The nearest site, the smallest index among ties; `None` if there are no points.
    pub fn nearest(&self, q: [C; 2]) -> Result<Option<u32>, Error> {
        if !(q[0].finite() && q[1].finite()) {
            return Err(Error::NotFinite(0));
        }
        let Some(last) = self.line.len().checked_sub(1) else { return Ok(None) };
        let safe = self.safe && q[0].moderate() && q[1].moderate();
        // Along a line the squared distance is strictly convex: first i with d(i) <= d(i + 1).
        let (mut lo, mut hi) = (0, last);
        while lo < hi {
            let m = lo + (hi - lo) / 2;
            if compare_distance(q, self.line[m], self.line[m + 1], safe) <= 0 {
                hi = m;
            } else {
                lo = m + 1;
            }
        }
        let mut best = self.order[lo];
        if lo < last && compare_distance(q, self.line[lo], self.line[lo + 1], safe) == 0 {
            best = best.min(self.order[lo + 1]);
        }
        Ok(Some(best))
    }
}

#[derive(Debug, Clone)]
pub struct Triangulation<C> {
    points: Vec<[C; 2]>,
    triangles: Vec<[u32; 3]>,
    neighbours: Vec<[i32; 3]>,
    cells: Vec<u32>,
    hull: Vec<u32>,
    /// For every point the smallest triangle at it (`NONE` for duplicates).
    star: Vec<u32>,
    /// Sites in the order of the median tree, with its cuts.
    tree: Vec<Site<C>>,
    splits: Vec<C>,
    safe: bool,
}

impl<C: Coord> Triangulation<C> {
    pub(crate) fn assemble(
        points: &[[C; 2]],
        tree: Vec<Site<C>>,
        splits: Vec<C>,
        raw: Raw,
        safe: bool,
        ticker: &mut Ticker,
    ) -> Result<Self, Error> {
        let Raw { triangles: mut tri, neighbours: mut nb, cells, mut hull } = raw;
        let (n, m) = (points.len(), tri.len());
        // input indices, smallest first
        for (t, b) in tri.iter_mut().zip(&mut nb) {
            ticker.tick()?;
            *t = t.map(|v| tree[v as usize].id);
            let j = if t[0] < t[1] && t[0] < t[2] {
                0
            } else if t[1] < t[2] {
                1
            } else {
                2
            };
            t.rotate_left(j);
            b.rotate_left(j);
        }
        // sort: buckets by first index, then inside the buckets
        let mut start: Vec<u32> = reserve(n + 1)?;
        start.resize(n + 1, 0);
        for t in &tri {
            start[t[0] as usize + 1] += 1;
        }
        for i in 0..n {
            start[i + 1] += start[i];
        }
        let mut next: Vec<u32> = reserve(n)?;
        next.extend_from_slice(&start[..n]);
        let mut sorted: Vec<([u32; 3], u32)> = reserve(m)?;
        sorted.resize(m, ([0; 3], 0));
        for (i, t) in tri.iter().enumerate() {
            ticker.tick()?;
            let k = &mut next[t[0] as usize];
            sorted[*k as usize] = (*t, i as u32);
            *k += 1;
        }
        for i in 0..n {
            ticker.tick()?;
            sorted[start[i] as usize..start[i + 1] as usize].sort_unstable();
        }
        drop((start, next));
        let mut rank: Vec<i32> = reserve(m)?;
        rank.resize(m, 0);
        for (i, s) in sorted.iter().enumerate() {
            rank[s.1 as usize] = i as i32;
        }
        let mut triangles = tri;
        let mut neighbours: Vec<[i32; 3]> = reserve(m)?;
        let mut names: Vec<u32> = reserve(m)?;
        names.resize(m, NONE);
        let mut new_cells = reserve(m)?;
        let mut count = 0;
        let mut star: Vec<u32> = reserve(n)?;
        star.resize(n, NONE);
        for (i, &(t, old)) in sorted.iter().enumerate() {
            ticker.tick()?;
            triangles[i] = t;
            neighbours.push(nb[old as usize].map(|x| if x < 0 { -1 } else { rank[x as usize] }));
            let c = &mut names[cells[old as usize] as usize];
            if *c == NONE {
                *c = count;
                count += 1;
            }
            new_cells.push(*c);
            for v in t {
                let s = &mut star[v as usize];
                *s = (*s).min(i as u32);
            }
        }
        // hull from its lexicographically smallest site
        let mut low = 0;
        for i in 1..hull.len() {
            if order(&tree[hull[i] as usize].p, &tree[hull[low] as usize].p, 0).is_lt() {
                low = i;
            }
        }
        hull.rotate_left(low);
        for v in &mut hull {
            *v = tree[*v as usize].id;
        }
        let mut own = reserve(n)?;
        own.extend_from_slice(points);
        Ok(Triangulation { points: own, triangles, neighbours, cells: new_cells, hull, star, tree, splits, safe })
    }

    /// Counterclockwise, smallest index first, in increasing order.
    pub fn triangles(&self) -> &[[u32; 3]] {
        &self.triangles
    }
    /// Entry `j`: the triangle opposite vertex `j`, or -1.
    pub fn neighbours(&self) -> &[[i32; 3]] {
        &self.neighbours
    }
    /// The Delaunay cell of every triangle.
    pub fn cells(&self) -> &[u32] {
        &self.cells
    }
    /// All sites on the hull boundary, counterclockwise from the smallest in (x, y) order.
    pub fn hull(&self) -> &[u32] {
        &self.hull
    }

    #[inline(always)]
    fn at(&self, v: u32) -> [C; 2] {
        self.points[v as usize]
    }

    fn check(&self, q: [C; 2], i: usize) -> Result<bool, Error> {
        if q[0].finite() && q[1].finite() {
            Ok(self.safe && q[0].moderate() && q[1].moderate())
        } else {
            Err(Error::NotFinite(i))
        }
    }

    /// A site near `q`: search in the median tree with a bounded number of leaves. Only a guess.
    fn guess(&self, q: [C; 2], safe: bool, ticker: &mut Ticker) -> Result<u32, Error> {
        // squares, or lengths where squares could over- or underflow
        let size = |x: f64, y: f64| if safe { x * x + y * y } else { x.hypot(y) };
        let mut best = (f64::INFINITY, 0u32);
        // The tree has at most log2(MAX_POINTS) < 30 levels, each leaves at most one entry.
        let mut stack = [(0usize, 0usize, 0usize, 0.0f64); 48];
        stack[0] = (0, self.tree.len(), 0, 0.0);
        let mut top = 1;
        let mut leaves = 0;
        while top > 0 && leaves < 32 {
            ticker.tick()?;
            top -= 1;
            let (mut lo, mut hi, mut axis, far) = stack[top];
            if far >= best.0 && leaves > 0 {
                continue;
            }
            while hi - lo > 3 {
                ticker.tick()?;
                let mid = lo + (hi - lo) / 2;
                let d = q[axis].diff(self.splits[mid]);
                axis = 1 - axis;
                let other = if d < 0.0 { (mid, hi) } else { (lo, mid) };
                if d < 0.0 {
                    hi = mid;
                } else {
                    lo = mid;
                }
                if top < stack.len() {
                    stack[top] = (other.0, other.1, axis, size(d, 0.0));
                    top += 1;
                }
            }
            for (i, s) in self.tree[lo..hi].iter().enumerate() {
                let (x, y) = (s.p[0].diff(q[0]), s.p[1].diff(q[1]));
                let d = size(x, y);
                if d < best.0 || (leaves == 0 && i == 0) {
                    best = (d, s.id);
                }
            }
            leaves += 1;
        }
        Ok(best.1)
    }

    /// Call `f` with every neighbour of the site `v`.
    fn around(&self, v: u32, mut f: impl FnMut(u32)) {
        let first = self.star[v as usize] as usize;
        let slot = |t: usize| self.triangles[t].iter().position(|&x| x == v).unwrap_or(0);
        // counterclockwise; the last vertex of each triangle, then cross the edge to it
        let mut t = first;
        let mut round = false;
        for _ in 0..self.triangles.len() {
            let j = slot(t);
            f(self.triangles[t][(j + 2) % 3]);
            let next = self.neighbours[t][(j + 1) % 3];
            if next < 0 {
                break;
            }
            t = next as usize;
            if t == first {
                round = true;
                break;
            }
        }
        if round {
            return;
        }
        t = first;
        for _ in 0..self.triangles.len() {
            let j = slot(t);
            f(self.triangles[t][(j + 1) % 3]);
            let next = self.neighbours[t][(j + 2) % 3];
            if next < 0 {
                break;
            }
            t = next as usize;
        }
    }

    /// The smallest triangle that contains `q`, or else (`Err`) the hull triangle where the walk left the hull and
    /// the slot of the edge `q` is strictly beyond.
    fn walk(&self, q: [C; 2], safe: bool, ticker: &mut Ticker) -> Result<Result<i32, (usize, usize)>, Error> {
        let mut t = self.star[self.guess(q, safe, ticker)? as usize] as usize;
        let mut from = -1i32;
        'walk: for _ in 0..=self.triangles.len() {
            ticker.tick()?;
            let v = self.triangles[t];
            let nb = self.neighbours[t];
            let mut zeros = [false; 3];
            for j in 0..3 {
                // q was strictly beyond the edge just crossed
                if nb[j] >= 0 && nb[j] == from {
                    continue;
                }
                match orient(self.at(v[(j + 1) % 3]), self.at(v[(j + 2) % 3]), q, safe) {
                    0 => zeros[j] = true,
                    1 => {}
                    _ => {
                        if nb[j] < 0 {
                            return Ok(Err((t, j)));
                        }
                        from = t as i32;
                        t = nb[j] as usize;
                        continue 'walk;
                    }
                }
            }
            return Ok(Ok(match zeros {
                [false, false, false] => t as i32,
                [true, false, false] if nb[0] >= 0 => nb[0].min(t as i32),
                [false, true, false] if nb[1] >= 0 => nb[1].min(t as i32),
                [false, false, true] if nb[2] >= 0 => nb[2].min(t as i32),
                [false, true, true] => self.star[v[0] as usize] as i32,
                [true, false, true] => self.star[v[1] as usize] as i32,
                [true, true, false] => self.star[v[2] as usize] as i32,
                _ => t as i32,
            }));
        }
        Err(Error::Internal)
    }

    fn locate_from(&self, q: [C; 2], safe: bool, ticker: &mut Ticker) -> Result<i32, Error> {
        Ok(self.walk(q, safe, ticker)?.unwrap_or(-1))
    }

    fn nearest_from(&self, q: [C; 2], safe: bool, ticker: &mut Ticker) -> Result<u32, Error> {
        let mut v = self.guess(q, safe, ticker)?;
        let mut ties = Vec::new();
        for _ in 0..=self.points.len() {
            let mut best = v;
            ties.clear();
            let mut stop = Ok(());
            self.around(v, |w| {
                if stop.is_err() {
                    return;
                }
                stop = ticker.tick().and(ties.try_reserve(1).map_err(|_| Error::OutOfMemory));
                match compare_distance(q, self.at(w), self.at(best), safe) {
                    -1 => best = w,
                    0 => ties.push(w),
                    _ => {}
                }
            });
            stop?;
            if best != v {
                v = best;
                continue;
            }
            if ties.is_empty() {
                return Ok(v);
            }
            // all sites at this distance are connected by edges
            let mut seen: HashSet<u32> = HashSet::new();
            seen.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
            seen.insert(v);
            let mut low = v;
            while let Some(w) = ties.pop() {
                seen.try_reserve(1).map_err(|_| Error::OutOfMemory)?;
                if !seen.insert(w) {
                    continue;
                }
                low = low.min(w);
                let mut stop = Ok(());
                self.around(w, |x| {
                    if stop.is_ok() {
                        stop = ticker.tick();
                        if !seen.contains(&x) && compare_distance(q, self.at(x), self.at(v), safe) == 0 {
                            stop = stop.and(push(&mut ties, x));
                        }
                    }
                });
                stop?;
            }
            return Ok(low);
        }
        Err(Error::Internal)
    }

    /// The smallest triangle that contains `q` (boundary included), or -1 outside the hull.
    pub fn locate(&self, q: [C; 2]) -> Result<i32, Error> {
        let safe = self.check(q, 0)?;
        self.locate_from(q, safe, &mut Ticker::new(&mut || false))
    }

    /// The nearest site, the smallest index among ties.
    pub fn nearest(&self, q: [C; 2]) -> Result<u32, Error> {
        let safe = self.check(q, 0)?;
        self.nearest_from(q, safe, &mut Ticker::new(&mut || false))
    }

    pub fn locate_many(&self, q: &[[C; 2]], cancel: &mut dyn FnMut() -> bool) -> Result<Vec<i32>, Error> {
        let mut ticker = Ticker::new(cancel);
        let mut r = reserve(q.len())?;
        for (i, &q) in q.iter().enumerate() {
            let safe = self.check(q, i)?;
            r.push(self.locate_from(q, safe, &mut ticker)?);
        }
        Ok(r)
    }

    pub fn nearest_many(&self, q: &[[C; 2]], cancel: &mut dyn FnMut() -> bool) -> Result<Vec<u32>, Error> {
        let mut ticker = Ticker::new(cancel);
        let mut r = reserve(q.len())?;
        for (i, &q) in q.iter().enumerate() {
            let safe = self.check(q, i)?;
            r.push(self.nearest_from(q, safe, &mut ticker)?);
        }
        Ok(r)
    }

    /// The circumcentre of every triangle.
    pub fn circumcentres(&self, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Centre>, Error> {
        let mut ticker = Ticker::new(cancel);
        let mut r: Vec<Centre> = reserve(self.triangles.len())?;
        for (i, t) in self.triangles.iter().enumerate() {
            ticker.tick()?;
            // Triangles of one cell have the same centre. If they are not neighbours in the list it is computed
            // again, with the same result, because it is rounded from the exact value.
            r.push(match i.checked_sub(1) {
                Some(p) if self.cells[p] == self.cells[i] => r[p],
                _ => centre(t.map(|v| self.at(v))),
            });
        }
        Ok(r)
    }

    /// The Voronoi vertices: the centre of every cell, by cell number.
    pub fn voronoi_vertices(&self, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<Centre>, Error> {
        let mut ticker = Ticker::new(cancel);
        let mut r: Vec<Centre> = reserve(self.cells.iter().max().map_or(0, |&c| c as usize + 1))?;
        for (t, &c) in self.triangles.iter().zip(&self.cells) {
            ticker.tick()?;
            if c as usize == r.len() {
                r.push(centre(t.map(|v| self.at(v))));
            }
        }
        Ok(r)
    }

    /// The Voronoi regions, as (starts, cells): the region of point `i` has the vertices `cells[starts[i]..starts[i + 1]]`
    /// (numbers of cells) counterclockwise, and `u32::MAX` last if it is unbounded. Duplicates have none.
    pub fn regions(&self, cancel: &mut dyn FnMut() -> bool) -> Result<(Vec<u32>, Vec<u32>), Error> {
        let mut ticker = Ticker::new(cancel);
        let mut starts = reserve(self.points.len() + 1)?;
        // a cell for each corner of a triangle, and the end of each unbounded region
        let mut all: Vec<u32> = reserve(3 * self.triangles.len() + self.hull.len())?;
        starts.push(0);
        for v in 0..self.points.len() as u32 {
            ticker.tick()?;
            let first = self.star[v as usize];
            if first != NONE {
                let step = |t: usize, by: usize| {
                    let j = self.triangles[t].iter().position(|&x| x == v).unwrap_or(0);
                    self.neighbours[t][(j + by) % 3]
                };
                // clockwise to the hull, if `v` is on it, then once around
                let mut t = first as usize;
                let mut open = false;
                for _ in 0..self.triangles.len() {
                    ticker.tick()?;
                    let next = step(t, 2);
                    open = next < 0;
                    if open || next as u32 == first {
                        break;
                    }
                    t = next as usize;
                }
                let (from, begin) = (all.len(), t);
                for _ in 0..self.triangles.len() {
                    ticker.tick()?;
                    let c = self.cells[t];
                    if all.len() == from || all.last() != Some(&c) {
                        push(&mut all, c)?;
                    }
                    let next = step(t, 1);
                    if next < 0 || next as usize == begin {
                        break;
                    }
                    t = next as usize;
                }
                if open {
                    push(&mut all, NONE)?;
                } else if all.len() > from + 1 && all[from] == all[all.len() - 1] {
                    all.pop();
                }
            }
            starts.push(all.len() as u32);
        }
        Ok((starts, all))
    }
}

fn moderate<C: Coord>(p: [C; 2]) -> bool {
    p[0].moderate() && p[1].moderate()
}

/// What `locate` needs, for a caller that keeps a triangulation in arrays of its own between two calls.
impl Triangulation<f64> {
    /// The sites in the order of the median tree and the tree's cuts, for `from_parts`.
    pub fn tree(&self) -> (impl Iterator<Item = u32> + '_, &[f64]) {
        (self.tree.iter().map(|s| s.id), &self.splits)
    }

    /// The triangulation again, for `locate` and `locate_within` only (no hull, no cells). Numbers out of range, a coordinate
    /// that is not finite and a tree with something else than vertices are `Error::Internal`; arrays that are in range but no
    /// Delaunay triangulation give a useless answer or `Error::Internal`, and no panic.
    pub fn from_parts(
        points: Vec<[f64; 2]>,
        triangles: Vec<[u32; 3]>,
        neighbours: Vec<[i32; 3]>,
        order: &[u32],
        splits: Vec<f64>,
        cancel: &mut dyn FnMut() -> bool,
    ) -> Result<Self, Error> {
        let mut ticker = Ticker::new(cancel);
        let (n, m) = (points.len(), triangles.len());
        if neighbours.len() != m || splits.len() != order.len() || order.is_empty() || n > crate::MAX_POINTS || m > 2 * n {
            return Err(Error::Internal);
        }
        let mut star: Vec<u32> = reserve(n)?;
        star.resize(n, NONE);
        for (i, (t, b)) in triangles.iter().zip(&neighbours).enumerate() {
            ticker.tick()?;
            if b.iter().any(|&x| x < -1 || x >= m as i32) {
                return Err(Error::Internal);
            }
            for &v in t {
                let s = star.get_mut(v as usize).ok_or(Error::Internal)?;
                *s = (*s).min(i as u32);
            }
        }
        let mut tree = reserve(order.len())?;
        let mut safe = true;
        for &id in order {
            ticker.tick()?;
            if star.get(id as usize).is_none_or(|&s| s == NONE) {
                return Err(Error::Internal);
            }
            let p = points[id as usize];
            if !(p[0].is_finite() && p[1].is_finite()) {
                return Err(Error::Internal);
            }
            safe &= moderate(p);
            tree.push(Site { p, id });
        }
        Ok(Triangulation { points, triangles, neighbours, cells: Vec::new(), hull: Vec::new(), star, tree, splits, safe })
    }

    /// For each query a triangle in which its barycentric coordinates are all in [-tol, 1 + tol], or -1. With `tol` >= 0
    /// that is `locate`'s where `q` is in the hull; only outside it are the coordinates calculated, with rounding. With `tol` < 0 `locate`'s
    /// triangle has to pass. -1 also for a query that isn't finite or is farther than `tol` from the bounding box, and for NaN as `tol`.
    pub fn locate_within(&self, q: &[[f64; 2]], tol: f64, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<i32>, Error> {
        let mut ticker = Ticker::new(cancel);
        let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for s in &self.tree {
            for k in 0..2 {
                low[k] = low[k].min(s.p[k]);
                high[k] = high[k].max(s.p[k]);
            }
        }
        // A point with these coordinates is at most 2 tol times the triangle's diameter away from it.
        let reach = 2.02 * tol * (high[0] - low[0]).hypot(high[1] - low[1]);
        let mut r = reserve(q.len())?;
        for &q in q {
            ticker.tick()?;
            let near = (0..2).all(|k| q[k].is_finite() && q[k] >= low[k] - tol && q[k] <= high[k] + tol);
            if !near {
                r.push(-1);
                continue;
            }
            let safe = self.safe && moderate(q);
            r.push(match self.walk(q, safe, &mut ticker)? {
                Ok(t) if tol >= 0.0 || self.contains(t as usize, q, tol) => t,
                Err((t, j)) if tol > 0.0 => self.beside(q, t, j, tol, reach, &mut ticker)?,
                _ => -1,
            });
        }
        Ok(r)
    }

    fn contains(&self, t: usize, q: [f64; 2], tol: f64) -> bool {
        let [a, b, c] = self.triangles[t].map(|v| [self.at(v)[0] - q[0], self.at(v)[1] - q[1]]);
        let cross = |a: [f64; 2], b: [f64; 2]| a[0] * b[1] - a[1] * b[0];
        let parts = [cross(b, c), cross(c, a), cross(a, b)];
        let area = cross([b[0] - a[0], b[1] - a[1]], [c[0] - a[0], c[1] - a[1]]);
        parts.iter().all(|&p| p / area >= -tol && p / area <= 1.0 + tol)
    }

    /// A triangle that contains `q` within `tol`, where `q` is strictly beyond edge `j` of the hull triangle `t`.
    fn beside(&self, q: [f64; 2], t: usize, j: usize, tol: f64, reach: f64, ticker: &mut Ticker) -> Result<i32, Error> {
        let v = self.triangles[t];
        let (a, b) = (self.at(v[(j + 1) % 3]), self.at(v[(j + 2) % 3]));
        let (e, d) = ([b[0] - a[0], b[1] - a[1]], [q[0] - a[0], q[1] - a[1]]);
        let (x, y) = (e[1] * d[0], e[0] * d[1]);
        // the distance from the edge's line, less its rounding error: no triangle is nearer
        if x - y > reach * e[0].hypot(e[1]) + 1e-15 * (x.abs() + y.abs()) {
            return Ok(-1);
        }
        // around t first: on a nearly straight hull t may be a sliver that q misses by many times its height
        let mut close = [t; 32];
        let (mut done, mut found) = (0, 1);
        while done < found {
            let t = close[done];
            done += 1;
            if self.contains(t, q, tol) {
                return Ok(t as i32);
            }
            for &s in &self.neighbours[t] {
                if s >= 0 && found < close.len() && !close[..found].contains(&(s as usize)) {
                    close[found] = s as usize;
                    found += 1;
                }
            }
        }
        for t in 0..self.triangles.len() {
            ticker.tick()?;
            if self.contains(t, q, tol) {
                return Ok(t as i32);
            }
        }
        Ok(-1)
    }
}

#[cfg(test)]
mod tests {
    use crate::insert::Ticker;
    use crate::{delaunay, Shape};

    /// `guess` cannot change a result, only the time, so its quality is fixed here: on random points it finds the
    /// nearest site itself.
    #[test]
    fn the_guess_is_good() {
        let mut s = 3u64;
        let mut unit = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (s >> 11) as f64 / (1u64 << 53) as f64
        };
        for scale in [1.0, 1e-200] {
            let p: Vec<[f64; 2]> = (0..4000).map(|_| [unit() * scale, unit() * scale]).collect();
            let Shape::Triangulation(t) = delaunay(&p, &mut || false).unwrap().shape else { panic!() };
            let mut hits = 0;
            for _ in 0..1000 {
                let q = [unit() * scale, unit() * scale];
                let g = t.guess(q, t.safe, &mut Ticker::new(&mut || false)).unwrap();
                hits += (t.nearest(q) == Ok(g)) as u32;
            }
            assert_eq!(hits, 1000);
        }
    }

    /// The answers do not depend on the guess: with a tree of one site the walks start there. 5 x 4 grid, every start, every
    /// grid point and middle of an edge or square (coordinates doubled); compared with the definition.
    #[test]
    fn every_start_gives_the_same_answer() {
        let p: Vec<[i64; 2]> = (0..20).map(|i| i * 7 % 20).map(|i| [i % 5 * 2, i / 5 * 2]).collect();
        let Shape::Triangulation(mut t) = delaunay(&p, &mut || false).unwrap().shape else { panic!() };
        let area = |a: [i64; 2], b: [i64; 2], c: [i64; 2]| (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        for s in t.tree.clone() {
            t.tree = vec![s];
            for q in (0..99).map(|i| [i % 11 - 1, i / 11 - 1]) {
                let inside = |t: &[u32; 3]| (0..3).all(|j| area(p[t[j] as usize], p[t[(j + 1) % 3] as usize], q) >= 0);
                let place = t.triangles.iter().position(inside).map_or(-1, |i| i as i32);
                let near = (0..20).min_by_key(|&i| (p[i][0] - q[0]).pow(2) + (p[i][1] - q[1]).pow(2)).unwrap() as u32;
                assert_eq!((t.locate(q), t.nearest(q)), (Ok(place), Ok(near)), "{s:?} {q:?}");
            }
        }
    }
}
