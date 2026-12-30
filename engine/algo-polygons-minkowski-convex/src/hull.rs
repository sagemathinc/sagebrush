//! Convex hulls with exact signs: planar (sorting and one scan; Mount, CMSC 754, lecture 2) and spatial
//! (Quickhull; Barber, Dobkin, Huhdanpaa, section 2; SPEC.md P5 for degenerate input).

use crate::kernel::{nzero, Kernel};
use crate::{Ctl, Error};
use std::cmp::Ordering;
use std::collections::VecDeque;

/// A stable sort that can be cancelled: sorted runs, then merging.
pub fn sort_by<T: Copy>(v: &mut Vec<T>, weight: u32, ctl: &Ctl, cmp: impl Fn(&T, &T) -> Ordering) -> Result<(), Error> {
    let mut run = (4096 / weight.max(1)).max(1) as usize;
    for c in v.chunks_mut(run) {
        ctl.tick(4096.max(weight))?;
        c.sort_by(&cmp);
    }
    while run < v.len() {
        let mut out = Vec::with_capacity(v.len());
        for c in v.chunks(2 * run) {
            let (x, y) = c.split_at(run.min(c.len()));
            let (mut i, mut j) = (0, 0);
            while i < x.len() && j < y.len() {
                ctl.tick(weight)?;
                if cmp(&y[j], &x[i]) == Ordering::Less {
                    out.push(y[j]);
                    j += 1;
                } else {
                    out.push(x[i]);
                    i += 1;
                }
            }
            out.extend_from_slice(&x[i..]);
            out.extend_from_slice(&y[j..]);
        }
        *v = out;
        run *= 2;
    }
    Ok(())
}

fn lex<K: Kernel>(p: &K::P, q: &K::P, ax: &[usize]) -> Ordering {
    ax.iter().map(|&i| K::cmp(p, q, i)).find(|o| *o != Ordering::Equal).unwrap_or(Ordering::Equal)
}

/// The largest weight of the points.
pub fn weight_of<K: Kernel>(p: &[K::P]) -> u32 {
    p.iter().map(K::weight).max().unwrap_or(1)
}

/// The points in lexicographic order, one position (the first) for each different point.
pub fn distinct<K: Kernel>(p: &[K::P], w: u32, ctl: &Ctl) -> Result<Vec<u32>, Error> {
    let ax = [0, 1, 2];
    let mut v: Vec<u32> = (0..p.len() as u32).collect();
    sort_by(&mut v, w, ctl, |&i, &j| lex::<K>(&p[i as usize], &p[j as usize], &ax))?;
    let mut d: Vec<u32> = Vec::with_capacity(v.len());
    for i in v {
        ctl.tick(w)?;
        if !d.last().is_some_and(|&j| lex::<K>(&p[j as usize], &p[i as usize], &ax) == Ordering::Equal) {
            d.push(i);
        }
    }
    Ok(d)
}

/// The strict hull of the points `ids` seen along axis k, that is in the coordinates (k+1, k+2) mod 3, in
/// which they are different.  Counterclockwise there, from the lexicographic minimum there.
pub fn planar<K: Kernel>(p: &[K::P], ids: &[u32], k: usize, w: u32, ctl: &Ctl) -> Result<Vec<u32>, Error> {
    let ax = [(k + 1) % 3, (k + 2) % 3];
    let mut v = ids.to_vec();
    if v.len() < 2 {
        return Ok(v);
    }
    sort_by(&mut v, w, ctl, |&i, &j| lex::<K>(&p[i as usize], &p[j as usize], &ax))?;
    let mut h: Vec<u32> = Vec::new();
    let push = |h: &mut Vec<u32>, base: usize, i: u32| -> Result<(), Error> {
        while h.len() >= base + 2 {
            ctl.tick(w)?;
            let (a, b) = (&p[h[h.len() - 2] as usize], &p[h[h.len() - 1] as usize]);
            if K::turn(a, b, &p[i as usize], k) == Ordering::Greater {
                break;
            }
            h.pop();
        }
        h.push(i);
        Ok(())
    };
    for &i in &v {
        push(&mut h, 0, i)?;
    }
    let base = h.len() - 1;
    for &i in v.iter().rev().skip(1) {
        push(&mut h, base, i)?;
    }
    h.pop(); // (the first point again)
    Ok(h)
}

/// A hull in space.  Vertices are renumbered; `id` gives their positions in the input.
pub struct Hull<K: Kernel> {
    pub p: Vec<K::P>,
    pub id: Vec<u32>,
    /// linearly independent differences of points; their number is the dimension
    pub span: Vec<K::V>,
    /// Dimension 3: the facets with outward normals.  Dimension 2: the polygon twice, with both normals.
    /// The cycle is counterclockwise seen along `axis` (as in `planar`), whatever the sign of the normal.
    pub facets: Vec<Facet<K>>,
    pub edges: Vec<Edge>,
    pub w: u32,
}

pub struct Facet<K: Kernel> {
    pub n: K::N,
    pub axis: usize,
    pub cycle: Vec<u32>,
}

/// An edge and, for each facet at it, a vertex of the facet off the edge.
pub struct Edge {
    pub a: u32,
    pub b: u32,
    pub off: [Option<u32>; 2],
}

/// An axis on which the normal is not zero: the projection along it is one-to-one on the plane.
pub fn axis<K: Kernel>(n: &K::N) -> usize {
    (0..3).find(|&k| K::nsign(n, k) != Ordering::Equal).unwrap_or(0)
}

/// An axis along which a segment of this direction does not vanish.
pub fn line_axis<K: Kernel>(v: &K::V) -> usize {
    if K::vsign(v, 0) == Ordering::Equal && K::vsign(v, 1) == Ordering::Equal { 0 } else { 2 }
}

struct Tri<K: Kernel> {
    v: [u32; 3],
    /// neighbour across the edge v[i], v[i+1]
    adj: [u32; 3],
    n: K::N,
    out: Vec<u32>,
    alive: bool,
}

const NONE: u32 = u32::MAX;
const LOST: Error = Error::Internal("hull links");

struct Quick<'a, K: Kernel> {
    p: &'a [K::P],
    t: Vec<Tri<K>>,
    free: Vec<u32>,
    w: u32,
}

impl<K: Kernel> Quick<'_, K> {
    fn tri(&mut self, v: [u32; 3], adj: [u32; 3], ctl: &Ctl) -> Result<u32, Error> {
        ctl.tick(4 * self.w)?;
        let [a, b, c] = v.map(|i| &self.p[i as usize]);
        let n = K::cross(&K::diff(a, b), &K::diff(a, c));
        let t = Tri { v, adj, n, out: Vec::new(), alive: true };
        Ok(if let Some(i) = self.free.pop() {
            self.t[i as usize] = t;
            i
        } else {
            self.t.push(t);
            self.t.len() as u32 - 1
        })
    }
    fn above(&self, t: u32, i: u32) -> Ordering {
        let t = &self.t[t as usize];
        K::above(&t.n, &self.p[t.v[0] as usize], &self.p[i as usize])
    }
    /// Give each point to the first triangle it is strictly above.
    fn assign(&mut self, pts: impl Iterator<Item = u32>, to: &[u32], ctl: &Ctl) -> Result<(), Error> {
        for i in pts {
            for &t in to {
                ctl.tick(self.w)?;
                if self.above(t, i) == Ordering::Greater {
                    self.t[t as usize].out.push(i);
                    break;
                }
            }
        }
        Ok(())
    }

    /// `s`: four points not in one plane; `rest`: all points.
    fn run(&mut self, mut s: [u32; 4], rest: &[u32], ctl: &Ctl) -> Result<(), Error> {
        let d = |i: usize| K::diff(&self.p[s[0] as usize], &self.p[s[i] as usize]);
        if K::ndot(&K::cross(&d(1), &d(2)), &d(3)) == Ordering::Greater {
            s.swap(1, 2);
        }
        // now s[3] is below the triangle s0 s1 s2, which is counterclockwise from outside
        let [a, b, c, e] = s;
        self.tri([a, b, c], [1, 2, 3], ctl)?;
        self.tri([b, a, e], [0, 3, 2], ctl)?;
        self.tri([c, b, e], [0, 1, 3], ctl)?;
        self.tri([a, c, e], [0, 2, 1], ctl)?;
        self.assign(rest.iter().copied(), &[0, 1, 2, 3], ctl)?;
        // First in, first out.  Taking the newest triangle first makes prisms quadratic: the fan of one base below a
        // vertex of the other is then cut near its end each time, and all of its points are looked at again.
        let mut todo = VecDeque::from([0u32, 1, 2, 3]);
        // start_at[x]: the new triangle whose horizon edge starts at x
        let mut start_at = vec![NONE; self.p.len()];
        let mut seen: Vec<u8> = Vec::new(); // 1 visible, 2 not visible, for the current point
        while let Some(f) = todo.pop_front() {
            let out = &self.t[f as usize].out;
            if !self.t[f as usize].alive || out.is_empty() {
                continue;
            }
            // the point farthest above f
            let mut far = out[0];
            for &i in &out[1..] {
                ctl.tick(self.w)?;
                if K::above(&self.t[f as usize].n, &self.p[far as usize], &self.p[i as usize]) == Ordering::Greater {
                    far = i;
                }
            }
            // the visible triangles and the horizon
            seen.resize(self.t.len(), 0);
            let mut vis = vec![f];
            let mut touched = vec![f];
            let mut rim: Vec<(u32, u32, u32)> = Vec::new();
            seen[f as usize] = 1;
            let mut at = 0;
            while at < vis.len() {
                let t = vis[at];
                at += 1;
                for i in 0..3 {
                    let g = self.t[t as usize].adj[i];
                    if seen[g as usize] == 0 {
                        ctl.tick(self.w)?;
                        let up = self.above(g, far) == Ordering::Greater;
                        seen[g as usize] = if up { 1 } else { 2 };
                        touched.push(g);
                        if up {
                            vis.push(g);
                        }
                    }
                    if seen[g as usize] == 2 {
                        let v = self.t[t as usize].v;
                        rim.push((v[i], v[(i + 1) % 3], g));
                    }
                }
            }
            for t in touched {
                seen[t as usize] = 0;
            }
            // the points to hand on, and the slots to use again
            let mut pts = Vec::new();
            for &t in &vis {
                let t0 = &mut self.t[t as usize];
                t0.alive = false;
                // (taken, not emptied: the slot may wait long for its next triangle)
                pts.append(&mut std::mem::take(&mut t0.out));
            }
            let old = vis;
            // the cone from the horizon to the point
            let mut new = Vec::with_capacity(rim.len());
            for &(x, y, g) in &rim {
                let t = self.tri([x, y, far], [g, NONE, NONE], ctl)?;
                let gt = &mut self.t[g as usize];
                let i = (0..3).find(|&i| gt.v[i] == y && gt.v[(i + 1) % 3] == x).ok_or(LOST)?;
                gt.adj[i] = t;
                start_at[x as usize] = t;
                new.push(t);
            }
            for (&(_, y, _), &t) in rim.iter().zip(&new) {
                let u = start_at[y as usize];
                if u == NONE {
                    return Err(LOST);
                }
                self.t[t as usize].adj[1] = u;
                self.t[u as usize].adj[2] = t;
            }
            for &(x, _, _) in &rim {
                start_at[x as usize] = NONE;
            }
            self.free.extend(old);
            pts.retain(|&i| i != far);
            self.assign(pts.into_iter(), &new, ctl)?;
            todo.extend(new.iter().filter(|&&t| !self.t[t as usize].out.is_empty()));
            // Triangles that are gone stay in the queue until their turn.  They, and a slot's second entry, are dropped when
            // they are many, so the queue stays as short as the list of triangles.
            if todo.len() > 2 * self.t.len() + 64 {
                seen.resize(self.t.len(), 0);
                todo.retain(|&t| {
                    let t0 = &self.t[t as usize];
                    std::mem::replace(&mut seen[t as usize], 3) == 0 && t0.alive && !t0.out.is_empty()
                });
                seen.fill(0);
            }
        }
        Ok(())
    }

    /// The facets: groups of adjacent coplanar triangles, each replaced by its strict planar hull.
    fn facets(&self, ctl: &Ctl) -> Result<Vec<Facet<K>>, Error> {
        let mut done = vec![false; self.t.len()];
        let mut res = Vec::new();
        for f in 0..self.t.len() {
            if done[f] || !self.t[f].alive {
                continue;
            }
            done[f] = true;
            let mut group = vec![f as u32];
            let mut vs: Vec<u32> = Vec::new();
            let mut at = 0;
            while at < group.len() {
                let t = &self.t[group[at] as usize];
                at += 1;
                vs.extend(t.v);
                for g in t.adj {
                    if done.get(g as usize) == Some(&false) {
                        ctl.tick(self.w)?;
                        if self.t[g as usize].v.iter().all(|&i| self.above(f as u32, i) == Ordering::Equal) {
                            done[g as usize] = true;
                            group.push(g);
                        }
                    }
                }
            }
            vs.sort_unstable();
            vs.dedup();
            let n = self.t[f].n.clone();
            let axis = axis::<K>(&n);
            res.push(Facet { cycle: planar::<K>(self.p, &vs, axis, self.w, ctl)?, n, axis });
        }
        Ok(res)
    }
}

/// The hull of p (not empty).
pub fn hull<K: Kernel>(p: &[K::P], ctl: &Ctl) -> Result<Hull<K>, Error> {
    let w = weight_of::<K>(p);
    let ids = distinct::<K>(p, w, ctl)?;
    let (Some(&a), Some(&b)) = (ids.first(), ids.last()) else {
        return Err(Error::Internal("no points"));
    };
    let at = |i: u32| &p[i as usize];
    let mut span = Vec::new();
    let mut facets: Vec<Facet<K>> = Vec::new();
    let mut verts = vec![a];
    if a != b {
        verts.push(b);
        let v1 = K::diff(at(a), at(b));
        // a point off the line, and one off the plane; a middle one first, to start with a fat triangle
        let half = ids.len() / 2;
        let order = || ids[half..].iter().chain(&ids[..half]).copied();
        let mut plane = None;
        for i in order() {
            ctl.tick(w)?;
            let v = K::diff(at(a), at(i));
            let n = K::cross(&v1, &v);
            if !nzero::<K>(&n) {
                plane = Some((i, v, n));
                break;
            }
        }
        span.push(v1);
        if let Some((c, v2, n)) = plane {
            span.push(v2);
            let mut top = None;
            for i in order() {
                ctl.tick(w)?;
                let v = K::diff(at(a), at(i));
                if K::ndot(&n, &v) != Ordering::Equal {
                    top = Some((i, v));
                    break;
                }
            }
            if let Some((d, v3)) = top {
                span.push(v3);
                let mut q = Quick::<K> { p, t: Vec::new(), free: Vec::new(), w };
                q.run([a, b, c, d], &ids, ctl)?;
                facets = q.facets(ctl)?;
                verts = facets.iter().flat_map(|f| f.cycle.iter().copied()).collect();
                verts.sort_unstable();
                verts.dedup();
            } else {
                let axis = axis::<K>(&n);
                verts = planar::<K>(p, &ids, axis, w, ctl)?;
                let m = K::nneg(&n);
                facets.push(Facet { n, axis, cycle: verts.clone() });
                facets.push(Facet { n: m, axis, cycle: verts.clone() });
            }
        }
    }
    // number the vertices
    let mut num = vec![NONE; p.len()];
    for (k, &i) in verts.iter().enumerate() {
        num[i as usize] = k as u32;
    }
    for f in &mut facets {
        for i in &mut f.cycle {
            *i = num[*i as usize];
        }
    }
    let edges = edges(&facets, verts.len(), span.len(), ctl)?;
    Ok(Hull { p: verts.iter().map(|&i| at(i).clone()).collect(), id: verts, span, facets, edges, w })
}

fn edges<K: Kernel>(facets: &[Facet<K>], nv: usize, dim: usize, ctl: &Ctl) -> Result<Vec<Edge>, Error> {
    if dim == 1 {
        return Ok(vec![Edge { a: 0, b: 1, off: [None, None] }]);
    }
    // (for a flat hull the polygon once)
    let facets = if dim == 2 { &facets[..1] } else { facets };
    let mut e: Vec<[u32; 3]> = Vec::new();
    for f in facets {
        let c = &f.cycle;
        for i in 0..c.len() {
            let (x, y, z) = (c[i], c[(i + 1) % c.len()], c[(i + 2) % c.len()]);
            e.push([x.min(y), x.max(y), z]);
        }
    }
    sort_by(&mut e, 1, ctl, |x, y| x.cmp(y))?;
    let mut res: Vec<Edge> = Vec::with_capacity(3 * nv);
    for [a, b, z] in e {
        match res.last_mut() {
            Some(l) if l.a == a && l.b == b => {
                if l.off[1].is_some() {
                    return Err(LOST);
                }
                l.off[1] = Some(z);
            }
            _ => res.push(Edge { a, b, off: [Some(z), None] }),
        }
    }
    if dim == 3 && res.iter().any(|e| e.off[1].is_none()) {
        return Err(LOST);
    }
    Ok(res)
}
