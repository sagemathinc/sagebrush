//! The Voronoi diagram as a graph, from the Delaunay triangulation (SPEC.md, section 6).

use crate::exact::{two_product, two_sum, Dd};
use crate::filter::side;
use crate::geo::{unscale, Geo};
use crate::round::{self, Column, U};
use crate::sphere::NONE;
use crate::{filled, push, room, Delaunay, Error, Limits, Poll};

/// The vertex at infinity of `ridge_vertices` and `region_vertices`.
pub const INFINITY: u32 = u32::MAX;

/// Voronoi cells of points in R^d.
pub struct Voronoi {
    /// d coordinates for each vertex
    pub vertices: Vec<f64>,
    /// the pairs of points (input numbers, the smaller one first) whose cells have a common side of dimension d - 1; ascending
    pub ridge_points: Vec<[u32; 2]>,
    /// the vertices of ridge i are ridge_vertices[ridge_starts[i]..ridge_starts[i + 1]]: `INFINITY` first if the ridge is unbounded;
    /// in space in their order around the ridge, else ascending
    pub ridge_starts: Vec<u32>,
    pub ridge_vertices: Vec<u32>,
    /// the same for the cell of each input point, ascending but for `INFINITY`, which is first; no vertices for the points in `same`
    pub region_starts: Vec<u32>,
    pub region_vertices: Vec<u32>,
    /// the points that have no cell of their own, each with the one whose cell is theirs, the first at its place; with `join` also those that only
    /// rounding keeps from it.  Ascending.
    pub same: Vec<[u32; 2]>,
}

/// How many units of rounding may keep apart what is joined: spheres, hyperplanes and flat cells.
const SLACK: f64 = 32.0;
/// Two points nearer than this many units are one if they differ by `SAME` units of their own columns at most; else their cells are taken as they are, for
/// spheres and hyperplanes through both say nothing when they are moved.
const NEAR: f64 = 4096.0;
const SAME: f64 = 4.0;

/// The classes of joined cells.
struct Classes(Vec<u32>);
impl Classes {
    fn find(&mut self, mut a: u32) -> u32 {
        while self.0[a as usize] != a {
            let up = self.0[self.0[a as usize] as usize];
            self.0[a as usize] = up;
            a = up;
        }
        a
    }
    fn join(&mut self, a: u32, b: u32) {
        let (a, b) = (self.find(a), self.find(b));
        self.0[a.max(b) as usize] = a.min(b);
    }
}

impl Delaunay {
    /// The Voronoi diagram.  With `join` also vertices are one that only the rounding of the coordinates keeps apart (SPEC.md,
    /// section 6); without, exactly those that are equal.
    pub fn voronoi(&mut self, join: bool, stop: &dyn Fn() -> bool) -> Result<Voronoi, Error> {
        // (with coordinates of very different size the rule for joining needs the filter's numbers all the same)
        let old = if join { self.geo.rounded()? } else { None };
        let out = if join { self.joined(stop) } else { self.diagram(None, &mut [], &mut Poll::new(stop)).and_then(|v| v.ok_or(Error::Internal)) };
        self.geo.restore(old);
        out
    }
    fn joined(&mut self, stop: &dyn Fn() -> bool) -> Result<Voronoi, Error> {
        let mut poll = Poll::new(stop);
        let (sizes, columns) = sizes(&self.geo)?;
        let (first, near) = self.copies(&sizes, &columns, &mut poll)?;
        if first.is_empty() { self.with_sides(&sizes, near, &mut poll) } else { self.of_some(first, stop) }
    }
    /// The joined diagram of points none of which are one with another; the cells of those in `given` are taken as they are.
    fn with_sides(&mut self, sizes: &[f64], mut given: Vec<bool>, poll: &mut Poll) -> Result<Voronoi, Error> {
        // Every cell has a side, d of them at least.  If joining leaves a point without any, its cells are taken as they are.
        let wide = self.geo.wide();
        for round in 0..10 {
            let mut loose = filled(self.geo.n, false)?;
            let Some(v) = self.diagram(Some(&Rounding { sizes, wide: &wide, given: &given }), &mut loose, poll)? else {
                given.iter_mut().zip(&loose).for_each(|(g, l)| *g |= *l || round > 6);
                continue;
            };
            let mut bare = filled(self.geo.n + self.geo.again.len(), true)?;
            v.ridge_points.iter().flatten().for_each(|&p| bare[p as usize] = false);
            let bare = |i: usize| bare[self.geo.name[i] as usize];
            if (0..self.geo.n).all(|i| !bare(i)) {
                return Ok(v);
            }
            drop(v);
            let more = (0..self.geo.n).any(|i| bare(i) && !given[i]);
            // (points whose own cells were taken so already, or many rounds: then all; the exact diagram has a side for each)
            for (i, g) in given.iter_mut().enumerate() {
                *g |= bare(i) || !more || round > 6;
            }
        }
        Err(Error::Internal)
    }
    /// For each input point the first of those that are one with it but for rounding, empty if there are none; and the points that have another nearby.  Looked
    /// at are the ends of edges that differ by `NEAR` units at most, and what hangs together by them.  (A point's nearest neighbour is at the other end of an edge.)
    fn copies(&self, sizes: &[f64], columns: &[Column], poll: &mut Poll) -> Result<(Vec<u32>, Vec<bool>), Error> {
        let (geo, d) = (&self.geo, self.geo.d);
        let at = |v: u32| &geo.s[v as usize * d..][..d];
        let mut groups = Classes(room(geo.n)?);
        groups.0.extend(0..geo.n as u32);
        let mut near = filled(geo.n, false)?;
        for cell in (0..self.cells as u32).map(|c| self.sphere.cell(c)) {
            poll.spend(1 + (d * d) as u64 / 8)?;
            for (i, &a) in cell.iter().enumerate() {
                for &b in &cell[..i] {
                    let (p, q) = (at(a), at(b));
                    let size = |j: usize| sizes[a as usize * d + j].max(sizes[b as usize * d + j]);
                    if (0..d).all(|j| (p[j] - q[j]).abs() <= NEAR * U * size(j)) {
                        groups.join(a, b);
                        (near[a as usize], near[b as usize]) = (true, true);
                    }
                }
            }
        }
        // In a group each is one with the first that differs by so little in every column, measured by that column alone; whole numbers only if they are equal.
        let whole: Vec<bool> = (0..d).map(|j| geo.x.iter().skip(j).step_by(d).all(|v| v.fract() == 0.0)).collect();
        let one = |a: u32, b: u32| {
            let (p, q) = (at(a), at(b));
            let own = round::largest(p, columns, |_| true).max(round::largest(q, columns, |_| true));
            (0..d).all(|j| {
                let size = p[j].abs().max(q[j].abs()).max(round::least(columns[j].scale, own));
                geo.x[a as usize * d + j] == geo.x[b as usize * d + j] || !columns[j].exact && !whole[j] && (p[j] - q[j]).abs() <= SAME * U * size
            })
        };
        let mut members: Vec<(u32, u32)> = room(near.iter().filter(|v| **v).count())?;
        let mut inner = filled(geo.n + geo.again.len(), NONE)?;
        for i in 0..geo.n as u32 {
            inner[geo.name[i as usize] as usize] = i;
            if near[i as usize] {
                members.push((groups.find(i), geo.name[i as usize]));
            }
        }
        members.sort_unstable();
        let mut first = room(inner.len())?;
        first.extend(0..inner.len() as u32);
        let (mut firsts, mut any): (Vec<u32>, bool) = (Vec::new(), false);
        for group in members.chunk_by(|a, b| a.0 == b.0) {
            firsts.clear();
            for &(_, name) in group {
                poll.spend(1 + (firsts.len() * d) as u64 / 8)?;
                match firsts.iter().find(|&&f| one(inner[f as usize], inner[name as usize])) {
                    Some(&f) => (first[name as usize], any) = (f, true),
                    None => push(&mut firsts, name)?,
                }
            }
        }
        if !any {
            return Ok((Vec::new(), near));
        }
        geo.again.iter().for_each(|&[i, l]| first[i as usize] = first[l as usize]);
        Ok((first, near))
    }
    /// The joined diagram of the points that are their own `first`, and the others with those.
    fn of_some(&self, mut first: Vec<u32>, stop: &dyn Fn() -> bool) -> Result<Voronoi, Error> {
        let (geo, d) = (&self.geo, self.geo.d);
        let mut poll = Poll::new(stop);
        loop {
            let mut kept: Vec<u32> = room(first.len())?;
            kept.extend((0..).zip(&first).filter(|(i, f)| i == *f).map(|x| x.0));
            let mut points = filled(kept.len() * d, 0.0)?;
            for (i, name) in (0..).zip(&geo.name) {
                if let Ok(p) = kept.binary_search(name) {
                    points[p * d..][..d].copy_from_slice(geo.point(i));
                }
            }
            let mut t = Delaunay::new(&points, d, &Limits { cells: self.sphere.most }, stop)?;
            drop(points);
            t.geo.rounded()?;
            let (sizes, columns) = sizes(&t.geo)?;
            // (some of these may be one now: those that were between others, and with other sizes)
            let (again, near) = t.copies(&sizes, &columns, &mut poll)?;
            if !again.is_empty() {
                for f in &mut first {
                    *f = kept[again[kept.binary_search(f).map_err(|_| Error::Internal)?] as usize];
                }
                continue;
            }
            let mut v = t.with_sides(&sizes, near, &mut poll)?;
            v.ridge_points.iter_mut().flatten().for_each(|p| *p = kept[*p as usize]);
            let mut starts = room(first.len() + 1)?;
            starts.push(0);
            for i in 0..first.len() as u32 {
                starts.push(v.region_starts[kept.partition_point(|&k| k <= i)]);
            }
            v.region_starts = starts;
            v.same = room(first.len())?;
            v.same.extend((0..).zip(&first).filter(|(i, f)| i != *f).map(|(i, &f)| [i, f]));
            return Ok(v);
        }
    }
    /// The diagram; with `join` its vertices are joined, but not those of cells with a corner in `given`.  None if the classes don't fit together: if a
    /// thin cell's corners aren't all on one of the joined spheres or hyperplanes, or an edge would go that is no diagonal.  Then `loose` has the points concerned.
    fn diagram(&mut self, join: Option<&Rounding>, loose: &mut [bool], poll: &mut Poll) -> Result<Option<Voronoi>, Error> {
        let (d, cells) = (self.geo.d, self.cells as u32);
        let (geo, t) = (&mut self.geo, &self.sphere);
        let slots = t.slots() as u32;
        let cost = 1 + (d * d * d) as u64 / 16;

        // For each cell its centre minus the first corner, its bound, the radius, the volume, and `reach` of the corners; for a facet of the hull a
        // normal, its bound, and its `reach`.  And whether it is thin: flat but for the rounding of the coordinates.
        let k = d + 4;
        let mut more = vec![0.0; d];
        let mut planes: Vec<f64> = filled(slots as usize * k, f64::NAN)?;
        let (mut thin, mut solid) = (filled(slots as usize, false)?, join.is_none());
        for c in 0..slots {
            poll.spend(cost)?;
            let s = &mut planes[c as usize * k..][..k];
            let corners = base(geo, t.cell(c));
            // (how flat it is counts only with `join`)
            let mut flat = f64::INFINITY;
            if c < cells {
                if geo.invert(&corners) {
                    s[d] = geo.centre(&mut s[..d]);
                    s[d + 1] = norm(&s[..d]);
                    s[d + 2] = geo.inverse.det;
                    if let Some(j) = join {
                        (flat, s[d + 3]) = j.flat(geo, &corners, |i, k| s[k] - i.map_or(0.0, |i| geo.inverse.m[i * d + k]), |_| 1.0);
                    }
                } else if let Some(j) = join {
                    // (columns of very different size?)
                    if geo.invert_by(&corners, j.wide) {
                        flat = j.flat(geo, &corners, |_, _| 0.0, |k| j.wide[k]).0;
                    }
                }
            } else {
                s[d] = geo.normal(&corners, &mut s[..d]);
                if s[d].is_finite() {
                    if let Some(j) = join {
                        (flat, s[d + 3]) = j.flat(geo, &corners, |_, k| s[k], |_| 1.0);
                    }
                    let free = geo.free;
                    better(geo, &corners, Some(free), &mut s[..=d], &mut more);
                }
            }
            thin[c as usize] = join.is_some_and(|j| j.of(&corners)) && !(flat < 1.0);
            solid |= c < cells && flat < 1.0;
        }
        // (here the points in `given` count too: a flat set stays flat if one of its points is there again some last digits off)
        if !solid {
            return Err(Error::Flat { rank: d - 1 });
        }

        // One class: cells on one sphere, facets in one hyperplane, that are beside each other, or have only thin ones between them.
        let mut classes = Classes(room(slots as usize)?);
        classes.0.extend(0..slots);
        let mut seen = filled(slots as usize, NONE)?;
        let mut near: Vec<u32> = Vec::new();
        let mut w = vec![0.0; d + 1];
        for c in (0..slots).filter(|&c| !thin[c as usize]) {
            poll.spend(cost + geo.work())?;
            let mine = join.filter(|j| j.of(t.cell(c)));
            let corners = base(geo, t.cell(c));
            near.clear();
            push(&mut near, c)?;
            seen[c as usize] = c;
            let mut at = 0;
            // (is the inverse of c there, and its centre refined?)
            let mut ready = false;
            while let Some(&o) = near.get(at) {
                at += 1;
                poll.spend(1 + geo.work())?;
                if o != c && thin[o as usize] {
                    // on beyond a thin cell with a facet, not only the one that led here, in this sphere or plane
                    let mut on = 0;
                    let s = &mut planes[c as usize * k..][..k];
                    for q in finite(t.cell(o)) {
                        let has = t.cell(c).contains(&q);
                        on += (has || if c < cells { one_sphere(geo, &corners, s, q, mine, &mut w, &mut ready)? } else { one_plane(geo, t.cell(c), &corners, s, q, mine)? }) as usize;
                    }
                    if on < if c < cells { d } else { d - 1 } {
                        continue;
                    }
                }
                if o == c || thin[o as usize] {
                    for &x in t.around(o) {
                        // (what is thin once for a class; what isn't, once for a cell)
                        let old = seen[x as usize];
                        let known = old == c || thin[x as usize] && old != NONE && classes.find(old) == classes.find(c);
                        if !known && (x < cells) == (c < cells) {
                            seen[x as usize] = c;
                            push(&mut near, x)?;
                        }
                    }
                    continue;
                }
                // (the smaller sphere asks: its cell is the better known)
                let radius = |c: u32| {
                    let r = planes[c as usize * k + d + 1];
                    if r.is_nan() { f64::INFINITY } else { r }
                };
                if (radius(o), o) < (radius(c), c) {
                    continue;
                }
                let s = &mut planes[c as usize * k..][..k];
                let mut one = true;
                let both = mine.filter(|j| j.of(t.cell(o)));
                for q in finite(t.cell(o)) {
                    if t.cell(c).contains(&q) {
                        continue;
                    }
                    one = if c < cells { one_sphere(geo, &corners, s, q, both, &mut w, &mut ready)? } else { one_plane(geo, t.cell(c), &corners, s, q, both)? };
                    if !one {
                        break;
                    }
                }
                if one {
                    classes.join(c, o);
                }
            }
        }

        // the vertices: the classes of cells, each at the centre of its largest one
        let mut number = filled(slots as usize, INFINITY)?;
        let mut of: Vec<u32> = Vec::new();
        for c in (0..cells).filter(|&c| !thin[c as usize]) {
            let r = classes.find(c) as usize;
            if number[r] == INFINITY {
                number[r] = of.len() as u32;
                push(&mut of, c)?;
            } else {
                let volume = |c: u32| planes[c as usize * k + d + 2];
                let l = &mut of[number[r] as usize];
                if volume(c) > volume(*l) || volume(*l).is_nan() {
                    *l = c;
                }
            }
        }
        let mut vertices: Vec<f64> = room(of.len() * d)?;
        for &c in &of {
            poll.spend(cost + geo.work())?;
            let s = &planes[c as usize * k..][..k];
            let corners = base(geo, t.cell(c));
            let first = corners[0];
            let p = geo.s[first as usize * d..][..d].to_vec();
            let size = p.iter().chain(&s[..d]).fold(0.0f64, |m, v| m.max(v.abs()));
            let bound = if geo.invert(&corners) {
                let s = |i: usize| &geo.s[corners[i] as usize * d..][..d];
                geo.inverse.refine(s, None, &planes[c as usize * k..][..d], &mut w[..d])
            } else {
                f64::NAN
            };
            if bound <= 1e-17 * size {
                // (p + x + y rounded once, but for the rounding of its small part)
                vertices.extend(p.iter().zip(s).zip(&w).map(|((a, x), y)| {
                    let (h, l) = two_sum(*a, *x);
                    unscale(h + (l + y), geo.shift)
                }));
            } else {
                let x = geo.exact.centre(d, corners.iter().map(|&v| &geo.x[v as usize * d..][..d]))?;
                vertices.extend(geo.point(first).iter().zip(x).map(|(a, b)| a + b));
            }
        }

        // The corners of the classes, as pairs (class, point) and (point, class); and the points that need them: those of thin cells
        // and of classes of several cells.
        let mut special = filled(geo.n, false)?;
        let mut pairs: Vec<(u32, u32)> = room(slots as usize * (d + 1))?;
        for c in 0..slots {
            let r = classes.find(c);
            let corners = t.cell(c).iter().filter(|&&v| v != NONE);
            if thin[c as usize] || r != c {
                corners.clone().chain(t.cell(r).iter().filter(|&&v| v != NONE)).for_each(|&v| special[v as usize] = true);
            }
            if !thin[c as usize] {
                pairs.extend(corners.map(|&v| (r, v)));
            }
        }
        // (points that a hyperplane of the hull has but for rounding are in thin cells behind it)
        if thin.iter().any(|t| *t) {
            seen.fill(NONE);
            for c in (cells..slots).filter(|&c| !thin[c as usize]) {
                let mine = join.filter(|j| j.of(t.cell(c)));
                let own = base(geo, t.cell(c));
                let r = classes.find(c);
                near.clear();
                push(&mut near, c)?;
                let mut at = 0;
                while let Some(&o) = near.get(at) {
                    at += 1;
                    for &x in t.around(o) {
                        if !thin[x as usize] || seen[x as usize] == r {
                            continue;
                        }
                        let mut on = 0;
                        for v in finite(t.cell(x)) {
                            if t.cell(c).contains(&v) || one_plane(geo, t.cell(c), &own, &planes[c as usize * k..][..k], v, mine)? {
                                push(&mut pairs, (r, v))?;
                                special[v as usize] = true;
                                on += 1;
                            }
                        }
                        poll.spend(1 + geo.work())?;
                        if on >= d {
                            seen[x as usize] = r;
                            push(&mut near, x)?;
                        }
                    }
                }
            }
        }
        drop(planes);
        let mut pairs = crate::sort(pairs, slots as usize, |x| x.0 as usize, |part| part.sort_unstable(), poll)?;
        pairs.dedup();
        let mut classes_of: Vec<(u32, u32)> = room(pairs.len())?;
        classes_of.extend(pairs.iter().map(|&(r, v)| (v, r)));
        let classes_of = crate::sort(classes_of, geo.n, |x| x.0 as usize, |part| part.sort_unstable(), poll)?;
        let (corners, stars) = (Lists::new(&pairs, slots as usize)?, Lists::new(&classes_of, geo.n)?);

        // what is thin counts for nothing if one class has all its corners
        let mut whole = true;
        for c in (0..slots).filter(|&c| thin[c as usize]) {
            let v = finite(t.cell(c));
            let Some(few) = v.iter().map(|&i| stars.of(i)).min_by_key(|l| l.len()) else { return Err(Error::Internal) };
            poll.spend(1 + (few.len() * d) as u64 / 2)?;
            if !few.iter().any(|x| v.iter().all(|&i| pairs.binary_search(&(x.1, i)).is_ok())) {
                v.iter().for_each(|&i| loose[i as usize] = true);
                whole = false;
            }
        }
        if !whole {
            return Ok(None);
        }

        // the ridges: edges that are faces of the subdivision into classes, that is, all that their classes have in common
        let name = |v: u32| geo.name[v as usize];
        let mut edges: Vec<(u64, u32)> = room((slots as usize).checked_mul(d * (d + 1) / 2).ok_or(Error::Memory)?)?;
        for c in (0..slots).filter(|&c| !thin[c as usize]) {
            poll.spend(1)?;
            let v = finite(t.cell(c));
            for i in 0..v.len() {
                for j in 0..i {
                    let (a, b) = if name(v[i]) < name(v[j]) { (v[i], v[j]) } else { (v[j], v[i]) };
                    edges.push(((a as u64) << 32 | b as u64, c));
                }
            }
        }
        let edges = crate::sort(edges, geo.n, |x| (x.0 >> 32) as usize, |part| part.sort_unstable(), poll)?;
        let mut found: Vec<([u32; 2], u32, u32)> = Vec::new();
        let mut ends: Vec<u32> = Vec::new();
        let (mut roots, mut common): (Vec<u32>, Vec<u32>) = (Vec::new(), Vec::new());
        for edge in edges.chunk_by(|a, b| a.0 == b.0) {
            poll.spend(1 + edge.len() as u64 / 4)?;
            let (a, b) = ((edge[0].0 >> 32) as u32, edge[0].0 as u32);
            roots.clear();
            let general = !special[a as usize] && !special[b as usize];
            for &(_, c) in edge {
                push(&mut roots, if general { c } else { classes.find(c) })?;
            }
            if !general {
                // and the hyperplanes of the hull that have both ends but for rounding
                let outer = |v: u32| {
                    let x = stars.of(v);
                    &x[x.partition_point(|x| x.1 < cells)..]
                };
                let (few, other) = if outer(a).len() <= outer(b).len() { (outer(a), b) } else { (outer(b), a) };
                poll.spend(few.len() as u64 / 4)?;
                for &(_, r) in few {
                    if pairs.binary_search(&(r, other)).is_ok() {
                        push(&mut roots, r)?;
                    }
                }
                roots.sort_unstable();
                roots.dedup();
            }
            if roots.iter().all(|&r| r >= cells) {
                continue;
            }
            if !general {
                let Some(&r) = roots.iter().min_by_key(|&&r| corners.of(r).len()) else { continue };
                common.clear();
                for x in corners.of(r) {
                    push(&mut common, x.1)?;
                }
                for &r in &roots {
                    poll.spend(1 + common.len() as u64 / 16)?;
                    common.retain(|&v| pairs.binary_search(&(r, v)).is_ok());
                }
                if roots.len() < d || common.len() > 2 {
                    // This edge goes: it is only a diagonal of what the classes have in common.  The corners of that are on one sphere, and one of them is then in the
                    // ball over the edge, or on it.  If all are clearly outside, the classes don't fit together, and the edge is one.
                    let p = |v: u32| &geo.s[v as usize * d..][..d];
                    let dot = |c: u32, e: u32| (0..d).map(|j| (p(c)[j] - p(a)[j]) * (p(e)[j] - p(b)[j])).sum::<f64>();
                    if join.is_some() && common.iter().all(|&c| c == a || c == b || dot(c, c) > dot(b, a).abs() / 1024.0) {
                        (loose[a as usize], loose[b as usize], whole) = (true, true, false);
                    }
                    continue;
                }
            }
            let start = ends.len();
            if d == 3 && general {
                turn(t, edge[0].1, [a, b], |c| push(&mut ends, number[c as usize]))?;
            } else {
                if d == 3 && !chain([a, b], &mut roots, cells, |r| corners.of(r), poll)? {
                    around(geo, [a, b], &mut roots, cells, |r| corners.of(r));
                }
                ends.try_reserve(roots.len())?;
                ends.extend(roots.iter().map(|&r| number[r as usize]));
                if d != 3 {
                    ends[start..].sort_unstable();
                }
            }
            // infinity once, and first
            if let Some(i) = ends[start..].iter().position(|&v| v == INFINITY) {
                // (around an edge the facets at infinity are beside each other: from the last of them on)
                let i = if d == 3 && i == 0 && ends[ends.len() - 1] == INFINITY { ends.len() - start - 1 } else { i };
                ends[start..].rotate_left(i);
                let mut one = false;
                let mut at = start;
                for i in start..ends.len() {
                    if ends[i] != INFINITY || !one {
                        one |= ends[i] == INFINITY;
                        ends[at] = ends[i];
                        at += 1;
                    }
                }
                ends.truncate(at);
            }
            push(&mut found, ([name(a), name(b)], start as u32, u32::try_from(ends.len()).map_err(|_| Error::TooMany)?))?;
        }
        drop(edges);
        if !whole {
            return Ok(None);
        }
        let found = crate::sort(found, geo.n + geo.again.len(), |x| x.0[0] as usize, |part| part.sort_unstable(), poll)?;
        let mut out = Voronoi {
            vertices,
            ridge_points: room(found.len())?,
            ridge_starts: room(found.len() + 1)?,
            ridge_vertices: room(ends.len())?,
            region_starts: Vec::new(),
            region_vertices: Vec::new(),
            same: room(geo.again.len())?,
        };
        out.same.extend_from_slice(&geo.again);
        out.ridge_starts.push(0);
        for &(pair, a, b) in &found {
            out.ridge_points.push(pair);
            out.ridge_vertices.extend_from_slice(&ends[a as usize..b as usize]);
            out.ridge_starts.push(out.ridge_vertices.len() as u32);
        }
        drop((found, ends));

        // the regions
        let points = geo.n + geo.again.len();
        let mut place_of = filled(points, NONE)?;
        geo.name.iter().enumerate().for_each(|(i, &p)| place_of[p as usize] = i as u32);
        out.region_starts = room(points + 1)?;
        out.region_vertices = room(classes_of.len())?;
        out.region_starts.push(0);
        for &i in &place_of {
            if i != NONE {
                let start = out.region_vertices.len();
                let r = &mut out.region_vertices;
                // (one more, so that infinity is 0 and comes first)
                r.extend(stars.of(i).iter().map(|x| number[x.1 as usize].wrapping_add(1)));
                r[start..].sort_unstable();
                let infinite = r[start..].iter().take_while(|&&v| v == 0).count();
                if infinite > 1 {
                    r.drain(start + 1..start + infinite);
                }
                r[start..].iter_mut().for_each(|v| *v = v.wrapping_sub(1));
            }
            out.region_starts.push(u32::try_from(out.region_vertices.len()).map_err(|_| Error::TooMany)?);
        }
        Ok(Some(out))
    }
}

/// Sorted pairs, by their first number.
struct Lists<'a> {
    all: &'a [(u32, u32)],
    starts: Vec<u32>,
}
impl<'a> Lists<'a> {
    fn new(all: &'a [(u32, u32)], n: usize) -> Result<Lists<'a>, Error> {
        u32::try_from(all.len()).map_err(|_| Error::TooMany)?;
        let mut starts = filled(n + 1, 0u32)?;
        all.iter().for_each(|x| starts[x.0 as usize + 1] += 1);
        for i in 0..n {
            starts[i + 1] += starts[i];
        }
        Ok(Lists { all, starts })
    }
    fn of(&self, i: u32) -> &'a [(u32, u32)] {
        &self.all[self.starts[i as usize] as usize..self.starts[i as usize + 1] as usize]
    }
}

fn finite(cell: &[u32]) -> Vec<u32> {
    cell.iter().copied().filter(|&v| v != NONE).collect()
}
/// The same, the point nearest to the origin first: the others are taken relative to it, and a far one would cost them their digits.
fn base(geo: &Geo, cell: &[u32]) -> Vec<u32> {
    let mut v = finite(cell);
    let far = |v: u32| largest(&geo.s[v as usize * geo.d..][..geo.d]);
    if let Some(i) = (0..v.len()).min_by(|&i, &j| far(v[i]).total_cmp(&far(v[j]))) {
        v.swap(0, i);
    }
    v
}
fn largest(v: &[f64]) -> f64 {
    v.iter().fold(0.0, |m, x| m.max(x.abs()))
}
fn norm(v: &[f64]) -> f64 {
    v.iter().map(|v| v * v).sum::<f64>().sqrt()
}
fn place(list: &[u32], x: u32) -> Result<usize, Error> {
    list.iter().position(|&v| v == x).ok_or(Error::Internal)
}

/// All cells around an edge in space, in their order, from cell c.
fn turn(t: &crate::sphere::Sphere, c: u32, edge: [u32; 2], mut each: impl FnMut(u32) -> Result<(), Error>) -> Result<(), Error> {
    let mut others = t.cell(c).iter().copied().filter(|v| !edge.contains(v));
    let (Some(mut leave), Some(mut keep)) = (others.next(), others.next()) else { return Err(Error::Internal) };
    let mut at = c;
    for _ in 0..t.slots() {
        each(at)?;
        // through the facet opposite to `leave`; the new corner stays, the old `keep` is left next
        at = t.around(at)[place(t.cell(at), leave)?];
        let new = t.cell(at).iter().copied().find(|v| !edge.contains(v) && *v != keep).ok_or(Error::Internal)?;
        (leave, keep) = (keep, new);
        if at == c {
            return Ok(());
        }
    }
    Err(Error::Internal)
}

/// Sort the classes around an edge in space so that each has a third corner in common with the next, from one at infinity to the other if
/// there are any; false if that isn't possible.  (Two that are beside each other have a face in common, others only the edge.)
fn chain<'a>(edge: [u32; 2], roots: &mut Vec<u32>, cells: u32, corners: impl Fn(u32) -> &'a [(u32, u32)], poll: &mut Poll) -> Result<bool, Error> {
    let beside = |r: u32, s: u32| {
        let (a, b) = (corners(r), corners(s));
        let (few, many) = if a.len() < b.len() { (a, b) } else { (b, a) };
        few.iter().any(|x| !edge.contains(&x.1) && many.binary_search_by_key(&x.1, |y| y.1).is_ok())
    };
    // from a class at infinity, if there is one, over the finite ones
    roots.sort_unstable();
    let finite = roots.partition_point(|&r| r < cells);
    roots.rotate_left(finite);
    let old = roots.clone();
    let (mut order, mut rest): (Vec<u32>, Vec<u32>) = (vec![old[0]], old[1..].to_vec());
    while !rest.is_empty() {
        let last = order[order.len() - 1];
        poll.spend(rest.len() as u64 / 4)?;
        // (the other class at infinity comes when nothing else is left)
        let Some(i) = (0..rest.len()).find(|&i| (rest[i] < cells || rest.len() == 1) && beside(last, rest[i])) else {
            *roots = old;
            return Ok(false);
        };
        order.push(rest.swap_remove(i));
    }
    *roots = order;
    Ok(true)
}

/// Sort the classes around an edge in space by the direction of the mean of their corners, seen along the edge; those at infinity last.
/// (Each is convex and has the edge, so that its mean is between its two sides there.)
fn around<'a>(geo: &Geo, edge: [u32; 2], roots: &mut Vec<u32>, cells: u32, corners: impl Fn(u32) -> &'a [(u32, u32)]) {
    let p = |v: u32| &geo.s[v as usize * 3..][..3];
    let (a, b) = (p(edge[0]), p(edge[1]));
    let axis: Vec<f64> = b.iter().zip(a).map(|(b, a)| b - a).collect();
    let square: f64 = axis.iter().map(|v| v * v).sum();
    let from: Vec<(u32, [f64; 3])> = roots
        .iter()
        .map(|&r| {
            let set = corners(r);
            let mut m = [0.0; 3];
            set.iter().for_each(|x| (0..3).for_each(|j| m[j] += (p(x.1)[j] - a[j]) / set.len() as f64));
            let s = (0..3).map(|j| m[j] * axis[j]).sum::<f64>() / square;
            (0..3).for_each(|j| m[j] -= s * axis[j]);
            let len = norm(&m);
            (r, m.map(|v| v / len))
        })
        .collect();
    // the direction to start from: opposite to the mean of the finite ones if there is a gap, which is wider than a half turn
    let mut zero = [0.0; 3];
    from.iter().filter(|x| x.0 < cells).for_each(|x| (0..3).for_each(|j| zero[j] -= x.1[j]));
    if roots.iter().all(|&r| r < cells) || !(norm(&zero) > 0.0) {
        zero = from[0].1;
    }
    let side = [axis[1] * zero[2] - axis[2] * zero[1], axis[2] * zero[0] - axis[0] * zero[2], axis[0] * zero[1] - axis[1] * zero[0]];
    let (len, wide) = (norm(&zero), norm(&side));
    let angle = |m: &[f64; 3]| {
        let x = (0..3).map(|j| m[j] * zero[j]).sum::<f64>() / len;
        let y = (0..3).map(|j| m[j] * side[j]).sum::<f64>() / wide;
        let v = y.atan2(x);
        if v < 0.0 { v + std::f64::consts::TAU } else { v }
    };
    // (an angle is no negative number, so its bits ascend with it; what is at infinity comes last)
    let mut order: Vec<(u64, u32)> = from.iter().map(|x| ((angle(&x.1) + 0.0).to_bits() | u64::from(x.0 >= cells) << 63, x.0)).collect();
    order.sort_unstable();
    roots.clear();
    roots.extend(order.iter().map(|x| x.1));
}

/// What joining goes by: the size that each coordinate has at least, and the points whose cells are taken as they are.
struct Rounding<'a> {
    sizes: &'a [f64],
    wide: &'a [f64],
    given: &'a [bool],
}
impl Rounding<'_> {
    /// May these corners' cell be joined?
    fn of(&self, corners: &[u32]) -> bool {
        corners.iter().all(|&v| v == NONE || !self.given[v as usize])
    }
    /// By how much a.p changes at most, in units of rounding, when each coordinate of p moves by one unit of its size.
    fn moved(&self, geo: &Geo, p: u32, a: impl Fn(usize) -> f64) -> f64 {
        self.sizes[p as usize * geo.d..][..geo.d].iter().enumerate().map(|(k, size)| a(k).abs() * size).sum()
    }
    /// By how much the sum over i and k of a(i, k) p_ik changes at most, p_i the points `who`, in units of rounding.  Equal numbers in a column were rounded
    /// alike and move together.
    fn together(&self, geo: &Geo, who: &[u32], a: impl Fn(usize, usize) -> f64) -> f64 {
        let d = geo.d;
        let at = |i: usize, k: usize| who[i] as usize * d + k;
        let mut all = 0.0;
        for k in 0..d {
            for i in 0..who.len() {
                let like = |j: usize| geo.x[at(j, k)] == geo.x[at(i, k)];
                if !(0..i).any(like) {
                    let (sum, size) = (i..who.len()).filter(|&j| like(j)).fold((0.0f64, 0.0f64), |(s, m), j| (s + a(j, k), m.max(self.sizes[at(j, k)])));
                    all += sum.abs() * size;
                }
            }
        }
        all
    }
    /// For the cell, or facet of the hull, whose inverse is there: how nearly it is flat, 1 and more if rounding could make it so; and for `one_sphere` and
    /// `one_plane` the sum of (e_i + e_0) / height i over the corners but the first, e_i how far moving corner i moves what they look at, whose gradient there
    /// is `along(i - 1)`, or along(None) for the first.
    fn flat(&self, geo: &Geo, corners: &[u32], along: impl Fn(Option<usize>, usize) -> f64, by: impl Fn(usize) -> f64) -> (f64, f64) {
        let d = geo.d;
        // the gradients of the barycentric coordinates: the columns of the inverse, and minus their sum.  A cell can become flat if moving its corners
        // changes their own coordinates by 1 in all.
        let g = |i: usize, k: usize| geo.inverse.r[k * d + i - 1] * by(k);
        let n = corners.len();
        let all = self.together(geo, corners, |i, k| if i == 0 { -(1..n).map(|i| g(i, k)).sum::<f64>() } else { g(i, k) });
        let mut reach = 0.0;
        let first = self.moved(geo, corners[0], |k| along(None, k));
        for i in 1..n {
            reach += (first + self.moved(geo, corners[i], |k| along(Some(i - 1), k))) * (0..d).map(|k| g(i, k) * g(i, k)).sum::<f64>().sqrt();
        }
        (SLACK * U * all, reach)
    }
}

fn sizes(geo: &Geo) -> Result<(Vec<f64>, Vec<Column>), Error> {
    let mut sizes = filled(geo.x.len(), 0.0)?;
    let columns = round::sizes(&geo.x, &geo.s, geo.d, &mut sizes, &mut room(geo.n)?);
    Ok((sizes, columns))
}

/// One step of refinement for a cell's centre or, given its component 1, a facet's normal; the last number of `s` is the bound.
fn better(geo: &Geo, corners: &[u32], free: Option<usize>, s: &mut [f64], more: &mut [f64]) {
    let d = geo.d;
    let bound = geo.inverse.refine(|i| &geo.s[corners[i] as usize * d..][..d], free, &s[..d], more);
    if bound.is_finite() {
        s.iter_mut().zip(more.iter()).for_each(|(a, b)| *a += b);
        s[d] = bound + 2.0 * U * s[..d].iter().fold(0.0, |m, v| v.abs().max(m));
    }
}

/// Is q in the hyperplane of a cell at infinity?  `plane`: its normal and the bound, and at last what `Rounding::flat` gives.  `corners`: those of the cell
/// that are finite, as `base` has them.
fn one_plane(geo: &mut Geo, cell: &[u32], corners: &[u32], plane: &[f64], q: u32, join: Option<&Rounding>) -> Result<bool, Error> {
    let d = geo.d;
    let (n, bound) = (&plane[..d], plane[d]);
    let at = |v: u32| &geo.s[v as usize * d..][..d];
    if bound.is_finite() {
        let (known, far) = side(at(corners[0]), at(q), n, bound);
        if let Some(j) = join {
            // moving the points changes n.(q - p), q's coordinates being w in the facet, by at most the sum of |w_i| times what each changes
            let y: Vec<f64> = at(q).iter().zip(at(corners[0])).map(|(a, b)| a - b).collect();
            let own = j.moved(geo, q, |k| n[k]);
            let first = j.moved(geo, corners[0], |k| n[k]);
            // (first with a bound of the sum)
            let lost = U * 8.0 * y.iter().zip(n).map(|(y, n)| (y * n).abs()).sum::<f64>() + bound * y.iter().map(|v| v.abs()).sum::<f64>();
            if !(far.abs() > SLACK * U * (own + first + norm(&y) * plane[d + 3]) + lost) && geo.normal(corners, &mut vec![0.0; d]).is_finite() {
                let w: Vec<f64> = (0..d - 1).map(|i| (0..d).map(|k| y[k] * geo.inverse.r[k * d + i]).sum()).collect();
                let rest = 1.0 - w.iter().sum::<f64>();
                let part = |i: usize, k: usize| n[k] * if i == 0 { -rest } else if i < d { -w[i - 1] } else { 1.0 };
                let most = SLACK * U * j.together(geo, &[corners, &[q]].concat(), part);
                let far = if lost < most / 16.0 {
                    far
                } else {
                    let mut low = vec![0.0; d];
                    geo.inverse.refine(|i| &geo.s[corners[i] as usize * d..][..d], Some(geo.free), n, &mut low);
                    let mut sum = Dd(0.0, 0.0);
                    for ((y, x), l) in y.iter().zip(n).zip(&low) {
                        for b in [*x, *l] {
                            let (p, e) = two_product(*y, b);
                            sum = sum.plus(p).plus(e);
                        }
                    }
                    sum.0
                };
                if far.abs() < most {
                    return Ok(true);
                }
            }
        }
        if known.is_some() && !geo.flushed {
            return Ok(false);
        }
    }
    let at = geo.point(q).to_vec();
    Ok(geo.orientation(cell, place(cell, NONE)?, &at)? == 0)
}

/// Is q on the sphere of a finite cell?  `sphere`: what is known about it.  If `ready` the cell's inverse is there and the centre refined; else
/// that is done when it matters.  (The radius stays as it was: by it two cells agree which of them asks.)
fn one_sphere(geo: &mut Geo, cell: &[u32], sphere: &mut [f64], q: u32, join: Option<&Rounding>, w: &mut [f64], ready: &mut bool) -> Result<bool, Error> {
    let d = geo.d;
    let at = |v: u32| v as usize * d..(v as usize + 1) * d;
    if let Some(j) = join.filter(|_| sphere[d].is_finite()) {
        let y: Vec<f64> = geo.s[at(q)].iter().zip(&geo.s[at(cell[0])]).map(|(a, b)| a - b).collect();
        let distance = |x: &[f64]| y.iter().zip(x).map(|(y, x)| y * (y - 2.0 * x)).sum::<f64>().abs();
        // moving the points changes this by at most the sum of |w_i| times what each changes, 2 (p_i - x) moved
        let own = |x: &[f64]| j.moved(geo, q, |k| y[k] - x[k]);
        // (first with a bound of the sum: |w_i| <= |y| / (height i), and w_0 is 1 less the others)
        let x = &sphere[..d];
        let lost = |x: &[f64]| U * 8.0 * y.iter().zip(x).map(|(y, x)| y.abs() * (y.abs() + 2.0 * x.abs())).sum::<f64>();
        let most = SLACK * U * (own(x) + j.moved(geo, cell[0], |k| x[k]) + norm(&y) * sphere[d + 3]) + 2.0 * sphere[d] * y.iter().map(|v| v.abs()).sum::<f64>() + lost(x);
        if !(distance(x) > 1.1 * most) {
            if !*ready {
                *ready = true;
                geo.invert(cell);
                better(geo, cell, None, &mut sphere[..=d], &mut w[..d]);
            }
            geo.inverse.weights(&y, w);
            let x = &sphere[..d];
            // (corner i, or q at last, minus the centre, times its part)
            let part = |i: usize, k: usize| match i {
                0 => w[0] * x[k],
                i if i <= d => w[i] * (x[k] - geo.inverse.m[(i - 1) * d + k]),
                _ => y[k] - x[k],
            };
            let bound = SLACK * U * j.together(geo, &[cell, &[q]].concat(), part);
            let far = if lost(x) + 2.0 * sphere[d] * y.iter().map(|v| v.abs()).sum::<f64>() < bound / 16.0 || bound == 0.0 {
                distance(x)
            } else {
                // (one coordinate is so large beside the others' rounding that doubles can't tell)
                let mut low = vec![0.0; d];
                geo.inverse.refine(|i| &geo.s[cell[i] as usize * d..][..d], None, x, &mut low);
                let mut sum = Dd(0.0, 0.0);
                for ((y, x), l) in y.iter().zip(x).zip(&low) {
                    for (a, b) in [(*y, *y), (-2.0 * y, *x), (-2.0 * y, *l)] {
                        let (p, e) = two_product(a, b);
                        sum = sum.plus(p).plus(e);
                    }
                }
                sum.0.abs()
            };
            if far < bound {
                return Ok(true);
            }
        }
    }
    if crate::filter::sphere(&geo.s[at(cell[0])], &geo.s[at(q)], &sphere[..d], sphere[d]).is_some() && !geo.flushed {
        return Ok(false);
    }
    // exactly: the determinant is 0
    let point = |v: u32| &geo.x[at(v)];
    Ok(geo.exact.lifted(d, cell.iter().chain([&q]).map(|&v| point(v)))? == 0)
}
