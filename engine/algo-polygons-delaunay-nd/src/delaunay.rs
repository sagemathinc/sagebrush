//! Delaunay triangulation by insertion, and looking up points in it.

use crate::geo::{curve, Geo};
use crate::sphere::{Sphere, NONE};
use crate::{filled, room, Error, Limits, Poll};

/// The Delaunay triangulation of the distinct points among those given.
pub struct Delaunay {
    pub(crate) geo: Geo,
    /// finite cells first, each with its corners in ascending order of their input numbers but for the last two, which give
    /// it positive orientation; the cells in lexicographic order; then those at infinity
    pub(crate) sphere: Sphere,
    pub(crate) cells: usize,
}

/// Where query points are.
pub struct Found {
    /// The cell of each query, `u32::MAX` for none.
    pub cells: Vec<u32>,
    /// d + 1 barycentric coordinates for each, in the order of the cell's corners; NaN for no cell.  Empty if not asked for.
    pub weights: Vec<f64>,
}

impl Delaunay {
    /// `points`: n rows of d finite numbers.
    pub fn new(points: &[f64], d: usize, limits: &Limits, stop: &dyn Fn() -> bool) -> Result<Delaunay, Error> {
        let mut poll = Poll::new(stop);
        let mut geo = Geo::new(points, d, &mut poll)?;
        let mut first = geo.simplex(&mut poll)?;
        let order = geo.order(&first)?;
        let last = geo.point(first[d]).to_vec();
        if geo.orientation(&first, d, &last)? < 0 {
            first.swap(0, 1);
        }
        first.push(NONE);
        let mut t = Sphere::new(d + 1, &first, limits.cells)?;
        geo.planes_for(d + 2)?;
        for c in (0..d as u32 + 2).rev() {
            plane(&mut geo, &t, c);
        }
        let mut at = d as u32 + 1;
        for q in order {
            let start = walk(&mut geo, &t, at, q, &mut poll)?;
            t.search(start, &mut poll, |t, c| Ok((geo.conflict(t, c, q)?, geo.work())))?;
            t.replace(q, &mut poll)?;
            geo.planes_for(t.slots())?;
            for i in 0..t.new.len() {
                // (first the finite cells' planes; those at infinity need nothing of them but their corners)
                plane(&mut geo, &t, t.new[i]);
                poll.spend(1 + (d * d * d) as u64 / 32 + geo.work())?;
            }
            at = *t.new.iter().find(|&&c| !t.cell(c).contains(&NONE)).ok_or(Error::Internal)?;
        }
        geo.forget_planes();
        t.compact()?;
        let cells = arrange(&geo, &mut t, &mut poll)?;
        Ok(Delaunay { geo, sphere: t, cells })
    }
    /// How many cells there are.
    pub fn len(&self) -> usize {
        self.cells
    }
    /// Never: points without a cell are an error.
    pub fn is_empty(&self) -> bool {
        self.cells == 0
    }
    /// The corners of the cells, d + 1 for each, as numbers of input points.
    pub fn simplices(&self) -> Result<Vec<u32>, Error> {
        let k = self.geo.d + 1;
        let mut out = room(self.cells * k)?;
        out.extend(self.sphere.corners[..self.cells * k].iter().map(|&v| self.geo.name[v as usize]));
        Ok(out)
    }
    /// The cell opposite to each corner, `u32::MAX` across the hull.
    pub fn neighbors(&self) -> Result<Vec<u32>, Error> {
        let k = self.geo.d + 1;
        let mut out = room(self.cells * k)?;
        out.extend(self.sphere.across[..self.cells * k].iter().map(|&c| if c as usize >= self.cells { NONE } else { c }));
        Ok(out)
    }
    /// All cells, those at infinity too, to make the triangulation again without its work (`from_parts`): d + 1 corners each, and the
    /// cells across from them.  The first `len()` are those of `simplices`; in the others one corner is `u32::MAX`.
    pub fn parts(&self) -> Result<[Vec<u32>; 2], Error> {
        let mut corners = room(self.sphere.corners.len())?;
        corners.extend(self.sphere.corners.iter().map(|&v| if v == NONE { NONE } else { self.geo.name[v as usize] }));
        let mut across = room(self.sphere.across.len())?;
        across.extend_from_slice(&self.sphere.across);
        Ok([corners, across])
    }
    /// The triangulation again from its points and `parts`.  What is checked is that the lists fit together and have all points, not that the cells are
    /// Delaunay's: with other lists that pass, the results are wrong or an error, but there is no panic and no endless loop.
    pub fn from_parts(points: &[f64], d: usize, corners: &[u32], across: &[u32], stop: &dyn Fn() -> bool) -> Result<Delaunay, Error> {
        let mut poll = Poll::new(stop);
        let geo = Geo::new(points, d, &mut poll)?;
        let k = d + 1;
        let slots = corners.len() / k;
        if corners.len() % k != 0 || across.len() != corners.len() || slots < d + 2 || slots > i32::MAX as usize {
            return Err(Error::Parts);
        }
        let mut place = filled(points.len() / d, NONE)?;
        geo.name.iter().enumerate().for_each(|(i, &v)| place[v as usize] = i as u32);
        let mut own = room(corners.len())?;
        let mut missing = filled(geo.n, true)?;
        let mut cells = slots;
        for c in 0..slots {
            poll.spend(1)?;
            let mut infinite = 0;
            for &v in &corners[c * k..][..k] {
                let i = if v == NONE { NONE } else { *place.get(v as usize).ok_or(Error::Parts)? };
                if i == NONE && v != NONE {
                    return Err(Error::Parts);
                }
                infinite += (v == NONE) as usize;
                if v != NONE {
                    missing[i as usize] = false;
                }
                own.push(i);
            }
            if infinite == 1 {
                cells = cells.min(c);
            }
            if infinite != (c >= cells) as usize {
                return Err(Error::Parts);
            }
            for (i, &o) in across[c * k..][..k].iter().enumerate() {
                if o as usize >= slots || !across[o as usize * k..][..k].contains(&(c as u32)) {
                    return Err(Error::Parts);
                }
                // all corners in common but the i-th
                let other = &corners[o as usize * k..][..k];
                if corners[c * k..][..k].iter().enumerate().any(|(j, v)| other.contains(v) != (j != i)) {
                    return Err(Error::Parts);
                }
            }
        }
        if cells == 0 || cells == slots || missing.contains(&true) {
            return Err(Error::Parts);
        }
        let mut other = room(across.len())?;
        other.extend_from_slice(across);
        Ok(Delaunay { geo, sphere: Sphere::again(k, own, other)?, cells })
    }
    /// The input points that are at the place of one before them, each with the number of the first such point; ascending.
    pub fn repeated(&self) -> &[[u32; 2]] {
        &self.geo.again
    }

    /// For each query (d numbers): the cell that has it, of several the first; else, if `tol` > 0, of the cells behind the hull's
    /// facets that q is strictly outside of, the one whose least barycentric coordinate of q is largest, if that is
    /// at least -tol; else none.
    pub fn locate(&mut self, queries: &[f64], tol: f64, weights: bool, stop: &dyn Fn() -> bool) -> Result<Found, Error> {
        let d = self.geo.d;
        if queries.len() % d != 0 {
            return Err(Error::Dimension);
        }
        let mut poll = Poll::new(stop);
        let n = queries.len() / d;
        let keys = curve(queries, d)?;
        let mut order: Vec<(u64, u32)> = room(n)?;
        order.extend(keys.iter().zip(0..n as u32).map(|(&key, i)| (key, i)));
        drop(keys);
        order.sort_unstable();
        let mut found = Found { cells: filled(n, NONE)?, weights: filled(if weights { n * (d + 1) } else { 0 }, f64::NAN)? };
        // the diagonal of the box around the points
        let s = &self.geo.s;
        let diagonal: f64 = (0..d)
            .map(|j| {
                let side = |f: fn(f64, f64) -> f64| s.iter().skip(j).step_by(d).copied().fold(s[j], f);
                side(f64::max) - side(f64::min)
            })
            .map(|v| v * v)
            .sum::<f64>()
            .sqrt();
        // the first cell of each point
        let mut of_point = filled(self.geo.n, NONE)?;
        for c in (0..self.cells as u32).rev() {
            self.sphere.cell(c).iter().for_each(|&v| of_point[v as usize] = c);
        }
        poll.spend(self.cells as u64 / 8)?;
        let mut at = 0;
        let (mut w, mut best) = (vec![0.0; d + 1], vec![0.0; d + 1]);
        for (_, i) in order {
            let q = &queries[i as usize * d..][..d];
            if q.iter().any(|v| !v.is_finite()) {
                continue;
            }
            if let Some(v) = self.geo.find(q) {
                poll.spend(1)?;
                let c = of_point[v as usize];
                at = c;
                found.cells[i as usize] = c;
                if weights {
                    let w = &mut found.weights[i as usize * (d + 1)..][..d + 1];
                    w.iter_mut().zip(self.sphere.cell(c)).for_each(|(w, &x)| *w = if x == v { 1.0 } else { 0.0 });
                }
                continue;
            }
            let (c, inside) = self.descend(at, q, &mut poll)?;
            at = c;
            let hit = if inside {
                Some(self.least(c, q, &mut poll)?)
            } else if tol > 0.0 {
                self.nearly(c, q, tol, diagonal, &mut w, &mut best, &mut poll)?
            } else {
                None
            };
            if let Some(c) = hit {
                found.cells[i as usize] = c;
                if weights {
                    self.weights(c, q, &mut w)?;
                    if inside {
                        self.on_faces(c, q, &mut w)?;
                    }
                    found.weights[i as usize * (d + 1)..][..d + 1].copy_from_slice(&w);
                }
            }
            poll.spend(self.geo.work())?;
        }
        Ok(found)
    }
    /// From cell c towards q: the cell that has it and true, or one with a facet on the hull that q is strictly outside of and false.
    fn descend(&mut self, mut c: u32, q: &[f64], poll: &mut Poll) -> Result<(u32, bool), Error> {
        let mut w = vec![0.0; self.geo.d + 1];
        for _ in 0..=self.sphere.slots() {
            poll.spend(1 + (self.geo.d.pow(3) / 32) as u64)?;
            let Some(i) = leave(&mut self.geo, &self.sphere, c, q, &mut w)? else { return Ok((c, true)) };
            let o = self.sphere.around(c)[i];
            if o as usize >= self.cells {
                return Ok((c, false));
            }
            c = o;
        }
        Err(Error::Internal)
    }
    /// The first of all cells that have q, from one of them.
    fn least(&mut self, c: u32, q: &[f64], poll: &mut Poll) -> Result<u32, Error> {
        let d = self.geo.d;
        let (mut seen, mut at, mut w) = (vec![c], 0, vec![0.0; d + 1]);
        while let Some(&c) = seen.get(at) {
            at += 1;
            // (a face that has q is cut out by the facets where its coordinate is 0; the cells around it are connected
            // through such facets)
            let bound = self.approximate(c, q, &mut w);
            for i in 0..=d {
                if w[i] > bound {
                    continue;
                }
                let o = self.sphere.around(c)[i];
                if (o as usize) < self.cells && self.geo.orientation(self.sphere.cell(c), i, q)? == 0 && !seen.contains(&o) {
                    crate::push(&mut seen, o)?;
                }
            }
            poll.spend(1 + (d * d * d) as u64 / 32 + seen.len() as u64 / 32 + self.geo.work())?;
        }
        Ok(seen.into_iter().min().unwrap_or(c))
    }
    fn nearly(&mut self, c: u32, q: &[f64], tol: f64, diagonal: f64, w: &mut [f64], best: &mut [f64], poll: &mut Poll) -> Result<Option<u32>, Error> {
        let d = self.geo.d;
        // A cell that admits q is within d tol diagonal of q (a point p of the cell and one p' with q - p = N (p - p'), N the
        // sum of the negative coordinates, at most d tol).  If q is much farther than that from the plane of a facet of the hull that
        // it is outside of, it is as far from the hull.
        let bound = self.approximate(c, q, w);
        for i in 0..=d {
            if self.sphere.around(c)[i] as usize >= self.cells && w[i] < -bound {
                let len: f64 = (0..d)
                    .map(|k| {
                        let r = |i: usize| self.geo.inverse.r[k * d + i - 1];
                        let v: f64 = if i == 0 { (1..=d).map(r).sum() } else { r(i) };
                        v * v
                    })
                    .sum::<f64>()
                    .sqrt();
                if (-w[i] - bound) / len > 2.0 * d as f64 * tol * diagonal {
                    return Ok(None);
                }
            }
        }
        // all facets of the hull that q is strictly outside of; c has one
        let Delaunay { geo, sphere, cells } = self;
        let mut start = None;
        for j in 0..=d {
            let o = sphere.around(c)[j];
            if o as usize >= *cells && outside(geo, sphere, o, q)? {
                start = Some(o);
            }
        }
        let start = start.ok_or(Error::Internal)?;
        sphere.search(start, poll, |t, o| Ok((o as usize >= *cells && outside(geo, t, o, q)?, geo.work())))?;
        let mut hit: Option<(f64, u32)> = None;
        for b in 0..self.sphere.ball.len() {
            let o = self.sphere.ball[b];
            let Some(i) = self.sphere.cell(o).iter().position(|&v| v == NONE) else { continue };
            let c = self.sphere.around(o)[i];
            self.weights(c, q, best)?;
            let least = best.iter().copied().fold(f64::INFINITY, f64::min);
            if least >= -tol && hit.is_none_or(|(v, h)| least > v || least == v && c < h) {
                hit = Some((least, c));
            }
            poll.spend(1 + (d * d * d) as u64 / 32 + self.geo.work())?;
        }
        Ok(hit.map(|h| h.1))
    }
    /// The coordinates of a point of the closed cell: 0 exactly where it is on the facet, never negative.
    fn on_faces(&mut self, c: u32, q: &[f64], w: &mut [f64]) -> Result<(), Error> {
        for i in 0..w.len() {
            if w[i] <= 1e-13 {
                let s = self.geo.orientation(self.sphere.cell(c), i, q)?;
                if s != 0 && w[i] <= 0.0 {
                    // (inside, but too near for the computed ones)
                    return self.rounded(c, q, w);
                }
                w[i] = if s == 0 { 0.0 } else { w[i] };
            }
        }
        Ok(())
    }
    /// The barycentric coordinates of q in a cell, computed, and a bound of their errors.
    fn approximate(&mut self, c: u32, q: &[f64], w: &mut [f64]) -> f64 {
        weights(&mut self.geo, &self.sphere, c, q, w)
    }
    /// The same with errors below 1e-13 (1 + |w|), all of them.
    fn weights(&mut self, c: u32, q: &[f64], w: &mut [f64]) -> Result<(), Error> {
        let bound = self.approximate(c, q, w);
        let size = w.iter().fold(1.0f64, |s, v| s.max(v.abs()));
        if !(bound <= 1e-13 * size) {
            return self.rounded(c, q, w);
        }
        Ok(())
    }
    /// The same, each rounded from its exact value.
    fn rounded(&mut self, c: u32, q: &[f64], w: &mut [f64]) -> Result<(), Error> {
        let (d, geo) = (self.geo.d, &mut self.geo);
        let x = &geo.x;
        let corners = self.sphere.cell(c).iter().map(|&v| &x[v as usize * d..][..d]);
        w.copy_from_slice(&geo.exact.weights(d, corners.chain(std::iter::once(q)))?);
        Ok(())
    }
}

/// Is q strictly outside the hull's facet of this cell at infinity?
fn outside(geo: &mut Geo, t: &Sphere, o: u32, q: &[f64]) -> Result<bool, Error> {
    let i = t.cell(o).iter().position(|&v| v == NONE).ok_or(Error::Internal)?;
    Ok(geo.orientation(t.cell(o), i, q)? > 0)
}

fn weights(geo: &mut Geo, t: &Sphere, c: u32, q: &[f64], w: &mut [f64]) -> f64 {
    let d = geo.d;
    let corners = t.cell(c);
    if !geo.invert(corners) {
        w.iter_mut().for_each(|v| *v = f64::NAN);
        return f64::NAN;
    }
    let first = corners[0] as usize * d;
    // (q times the points' power of two: exact, or so small or large that TINY and infinity take care of it)
    let y: Vec<f64> = q.iter().zip(&geo.s[first..first + d]).map(|(q, p)| crate::geo::unscale(*q, -geo.shift) - p).collect();
    geo.inverse.weights(&y, w)
}

/// A facet of the finite cell c that strictly separates it from q; None if q is in the closed cell.
fn leave(geo: &mut Geo, t: &Sphere, c: u32, q: &[f64], w: &mut [f64]) -> Result<Option<usize>, Error> {
    let d = geo.d;
    let bound = weights(geo, t, c, q, w);
    let (mut least, mut at) = (0.0, None);
    for (i, &v) in w.iter().enumerate() {
        if v < -bound && v < least {
            (least, at) = (v, Some(i));
        }
    }
    if at.is_some() {
        return Ok(at);
    }
    for i in 0..=d {
        if !(w[i] > bound) && geo.orientation(t.cell(c), i, q)? < 0 {
            return Ok(Some(i));
        }
    }
    Ok(None)
}

/// A cell in conflict with the point q, from the finite cell c on (SPEC.md, section 3).
fn walk(geo: &mut Geo, t: &Sphere, mut c: u32, q: u32, poll: &mut Poll) -> Result<u32, Error> {
    let at = geo.point(q).to_vec();
    let mut w = vec![0.0; geo.d + 1];
    for _ in 0..=t.slots() {
        poll.spend(1 + (geo.d.pow(3) / 32) as u64)?;
        if geo.conflict(t, c, q)? {
            return Ok(c);
        }
        // (a cell at infinity that is reached is in conflict, and a cell with q in it too)
        let i = leave(geo, t, c, &at, &mut w)?.ok_or(Error::Internal)?;
        c = t.around(c)[i];
        if t.cell(c).contains(&NONE) {
            return Ok(c);
        }
    }
    Err(Error::Internal)
}

/// The plane of a new cell.
fn plane(geo: &mut Geo, t: &Sphere, c: u32) {
    match t.cell(c).iter().position(|&v| v == NONE) {
        None => geo.sphere_plane(t, c),
        Some(i) => {
            let facet: Vec<u32> = t.cell(c).iter().copied().filter(|&v| v != NONE).collect();
            // the corner of the cell behind that the facet lacks
            let inner: Vec<u32> = t.cell(t.around(c)[i]).iter().copied().filter(|v| !facet.contains(v)).collect();
            geo.facet_plane(c, &facet, &inner);
        }
    }
}

/// Put cells and their corners in the order that `Delaunay::sphere` promises; returns the number of the finite ones.
pub(crate) fn arrange(geo: &Geo, t: &mut Sphere, poll: &mut Poll) -> Result<usize, Error> {
    let k = t.k;
    let n = t.slots();
    let name = |v: u32| if v == NONE { NONE } else { geo.name[v as usize] };
    let mut by: Vec<usize> = Vec::with_capacity(k);
    let mut old = vec![(0, 0); k];
    for c in 0..n {
        let (corners, across) = (&mut t.corners[c * k..][..k], &mut t.across[c * k..][..k]);
        by.clear();
        by.extend(0..k);
        crate::sort_few(&mut by, |i| name(corners[i]));
        // an odd permutation: exchange the last two that aren't at infinity
        let odd = (0..k).flat_map(|i| (0..i).map(move |j| (j, i))).filter(|&(j, i)| by[j] > by[i]).count() % 2 == 1;
        if odd {
            let last = if corners[by[k - 1]] == NONE { k - 2 } else { k - 1 };
            by.swap(last - 1, last);
        }
        old.iter_mut().zip(corners.iter().zip(across.iter())).for_each(|(o, (&a, &b))| *o = (a, b));
        for (i, &j) in by.iter().enumerate() {
            (corners[i], across[i]) = old[j];
        }
        poll.spend(1)?;
    }
    let mut order: Vec<u32> = room(n)?;
    order.extend(0..n as u32);
    let key = |c: u32| t.cell(c).iter().map(|&v| name(v));
    // (names are numbers of the input, of which a hull may have few; the first corner of a cell is not at infinity)
    let points = geo.name.iter().max().map_or(0, |&v| v as usize + 1);
    let first = |c: &u32| name(t.cell(*c)[0]) as usize + if t.cell(*c).contains(&NONE) { points } else { 0 };
    let order = crate::sort(order, 2 * points, first, |part| part.sort_unstable_by(|&a, &b| key(a).cmp(key(b))), poll)?;
    let mut to = filled(n, 0u32)?;
    order.iter().enumerate().for_each(|(i, &c)| to[c as usize] = i as u32);
    let (mut corners, mut across) = (room(n * k)?, room(n * k)?);
    for &c in &order {
        corners.extend_from_slice(t.cell(c));
        across.extend(t.around(c).iter().map(|&o| to[o as usize]));
        poll.spend(1)?;
    }
    let cells = order.iter().position(|&c| t.cell(c).contains(&NONE)).unwrap_or(n);
    (t.corners, t.across) = (corners, across);
    Ok(cells)
}
