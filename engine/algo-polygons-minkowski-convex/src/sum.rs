//! The sums on the grid: merging by angle in a plane, and the facets in space (SPEC.md, "Method").

use crate::hull::{self, axis, line_axis, planar, sort_by, Hull};
use crate::kernel::{nzero, Kernel};
use crate::{Ctl, Error, Side, MAX_PAIRS};
use std::cmp::Ordering;

pub struct Core<K: Kernel> {
    pub v: Vec<K::P>,
    /// positions in the input lists
    pub pair: Vec<(u32, u32)>,
    pub shape: Shape<K>,
}

pub enum Shape<K: Kernel> {
    Point,
    Segment,
    Flat(Face<K>),
    Solid(Vec<Face<K>>),
}

pub struct Face<K: Kernel> {
    pub n: K::N,
    pub cycle: Vec<u32>,
    pub a: Vec<u32>,
    pub b: Vec<u32>,
}

/// Which half of the angles, counted from the one just after "straight down".
fn half<K: Kernel>(v: &K::V, x: usize, y: usize) -> bool {
    match K::vsign(v, x) {
        Ordering::Greater => false,
        Ordering::Less => true,
        Ordering::Equal => K::vsign(v, y) == Ordering::Less,
    }
}

/// The order of two directions seen along axis k, by angle from just after "straight down".
pub fn by_angle<K: Kernel>(v: &K::V, w: &K::V, k: usize) -> Ordering {
    let (x, y) = ((k + 1) % 3, (k + 2) % 3);
    half::<K>(v, x, y).cmp(&half::<K>(w, x, y)).then_with(|| K::cross2(w, v, k))
}

/// The edge vectors of a cycle (none for a point).
pub fn sides<K: Kernel>(p: &[K::P], c: &[u32], w: u32, ctl: &Ctl) -> Result<Vec<K::V>, Error> {
    if c.len() < 2 {
        return Ok(Vec::new());
    }
    let mut res = Vec::with_capacity(c.len());
    for (&i, &j) in c.iter().zip(c.iter().skip(1).chain(c.first())) {
        ctl.tick(w)?;
        res.push(K::diff(&p[i as usize], &p[j as usize]));
    }
    Ok(res)
}

/// The sum of two convex polygons in parallel planes, both as given by `planar` along axis k: pairs of
/// vertices, in the same order (Toussaint, theorem 4.5).
fn merge<K: Kernel>(pa: &[K::P], ca: &[u32], pb: &[K::P], cb: &[u32], k: usize, w: u32, ctl: &Ctl) -> Result<Vec<(u32, u32)>, Error> {
    let (ea, eb) = (sides::<K>(pa, ca, w, ctl)?, sides::<K>(pb, cb, w, ctl)?);
    let (mut i, mut j) = (0, 0);
    let mut res = Vec::with_capacity(ea.len() + eb.len() + 1);
    loop {
        res.push((ca[i % ca.len()], cb[j % cb.len()]));
        ctl.tick(w)?;
        let o = match (ea.get(i), eb.get(j)) {
            (None, None) => break,
            (Some(_), None) => Ordering::Less,
            (None, Some(_)) => Ordering::Greater,
            (Some(v), Some(w)) => by_angle::<K>(v, w, k),
        };
        i += (o != Ordering::Greater) as usize;
        j += (o != Ordering::Less) as usize;
    }
    if res.len() > 1 {
        res.pop(); // (the start again)
    }
    Ok(res)
}

/// The hull in the plane: one entry per vertex, counterclockwise from the lexicographic minimum.  Also gives
/// the largest weight of the points.
pub fn hull2<K: Kernel>(p: &[K::P], ctl: &Ctl) -> Result<(Vec<u32>, u32), Error> {
    let w = hull::weight_of::<K>(p);
    let ids = hull::distinct::<K>(p, w, ctl)?;
    Ok((planar::<K>(p, &ids, 2, w, ctl)?, w))
}

/// The vertices of the plane sum in order.
pub fn sum2<K: Kernel>(a: &[K::P], b: &[K::P], ctl: &Ctl) -> Result<Core<K>, Error> {
    let ((ha, wa), (hb, wb)) = (hull2::<K>(a, ctl)?, hull2::<K>(b, ctl)?);
    let w = wa.max(wb);
    let pair = merge::<K>(a, &ha, b, &hb, 2, w, ctl)?;
    let mut v = Vec::with_capacity(pair.len());
    for &(i, j) in &pair {
        ctl.tick(w)?;
        v.push(K::add(&a[i as usize], &b[j as usize]));
    }
    Ok(Core { v, pair, shape: Shape::Point })
}

/// The points of h extreme in direction n.
fn face<K: Kernel>(h: &Hull<K>, n: &K::N, ctl: &Ctl) -> Result<Vec<u32>, Error> {
    let mut best = vec![0u32];
    for i in 1..h.p.len() {
        ctl.tick(h.w)?;
        match K::above(n, &h.p[best[0] as usize], &h.p[i]) {
            Ordering::Greater => best = vec![i as u32],
            Ordering::Equal => best.push(i as u32),
            Ordering::Less => {}
        }
    }
    Ok(best)
}

/// Collects facets as cycles of pairs of hull vertices.
struct Build<'a, K: Kernel> {
    a: &'a Hull<K>,
    b: &'a Hull<K>,
    num: Vec<u32>,
    pair: Vec<(u32, u32)>,
    faces: Vec<Face<K>>,
    /// the most pairs
    most: u64,
}

impl<K: Kernel> Build<'_, K> {
    fn add(&mut self, n: K::N, k: usize, pairs: &[(u32, u32)], mut a: Vec<u32>, mut b: Vec<u32>) -> Result<(), Error> {
        let nb = self.b.p.len();
        let mut cycle = Vec::with_capacity(pairs.len());
        for &(i, j) in pairs {
            let s = &mut self.num[i as usize * nb + j as usize];
            if *s == u32::MAX {
                if self.pair.len() as u64 >= self.most {
                    return Err(Error::TooManyVertices);
                }
                *s = self.pair.len() as u32;
                self.pair.push((i, j));
            }
            cycle.push(*s);
        }
        if K::nsign(&n, k) == Ordering::Less {
            cycle.reverse();
            a.reverse();
            b.reverse();
        }
        for i in &mut a {
            *i = self.a.id[*i as usize];
        }
        for j in &mut b {
            *j = self.b.id[*j as usize];
        }
        self.faces.push(Face { n, cycle, a, b });
        Ok(())
    }

    /// Number the vertices lexicographically and put cycles and facets in order.
    fn finish(self, w: u32, ctl: &Ctl) -> Result<(Vec<K::P>, Vec<(u32, u32)>, Vec<Face<K>>), Error> {
        let mut p = Vec::with_capacity(self.pair.len());
        for &(i, j) in &self.pair {
            ctl.tick(w)?;
            p.push(K::add(&self.a.p[i as usize], &self.b.p[j as usize]));
        }
        let ord = hull::distinct::<K>(&p, hull::weight_of::<K>(&p), ctl)?;
        if ord.len() != p.len() {
            return Err(Error::Internal("two pairs with one sum"));
        }
        let mut num = vec![0u32; p.len()];
        for (k, &i) in ord.iter().enumerate() {
            num[i as usize] = k as u32;
        }
        let mut faces = self.faces;
        for f in &mut faces {
            ctl.tick(f.cycle.len() as u32)?;
            for i in &mut f.cycle {
                *i = num[*i as usize];
            }
            let at = (0..f.cycle.len()).min_by_key(|&i| f.cycle[i]).unwrap_or(0);
            f.cycle.rotate_left(at);
        }
        let mut order: Vec<u32> = (0..faces.len() as u32).collect();
        sort_by(&mut order, 4, ctl, |&i, &j| faces[i as usize].cycle.cmp(&faces[j as usize].cycle))?;
        let mut slots: Vec<Option<Face<K>>> = faces.into_iter().map(Some).collect();
        let faces = order.iter().filter_map(|&i| slots[i as usize].take()).collect();
        let v = ord.iter().map(|&i| p[i as usize].clone()).collect();
        let pair = ord
            .iter()
            .map(|&i| self.pair[i as usize])
            .map(|(i, j)| (self.a.id[i as usize], self.b.id[j as usize]))
            .collect();
        Ok((v, pair, faces))
    }
}

/// What the directions of both hulls span.
enum Span<K: Kernel> {
    Zero,
    Line(K::V),
    Plane(K::N),
    All,
}

fn span<K: Kernel>(a: &[K::V], b: &[K::V]) -> Span<K> {
    let mut all = a.iter().chain(b);
    let Some(v) = all.next() else { return Span::Zero };
    let Some(n) = all.map(|w| K::cross(v, w)).find(|n| !nzero::<K>(n)) else { return Span::Line(v.clone()) };
    if a.iter().chain(b).any(|w| K::ndot(&n, w) != Ordering::Equal) {
        return Span::All;
    }
    Span::Plane(n)
}

/// The sum in space, of at most `most` vertices.
pub fn sum3<K: Kernel>(a: &[K::P], b: &[K::P], most: u64, ctl: &Ctl) -> Result<Core<K>, Error> {
    let (a, b) = (&hull::hull::<K>(a, ctl)?, &hull::hull::<K>(b, ctl)?);
    let count = a.p.len() as u64 * b.p.len() as u64;
    if count > MAX_PAIRS {
        return Err(Error::TooManyPairs);
    }
    let w = a.w.max(b.w);
    let mut r = Build { a, b, num: vec![u32::MAX; count as usize], pair: Vec::new(), faces: Vec::new(), most };
    let (na, nb) = (a.p.len() as u32, b.p.len() as u32);
    let flat = |k: usize| -> Result<_, Error> {
        let ca = planar::<K>(&a.p, &(0..na).collect::<Vec<_>>(), k, w, ctl)?;
        let cb = planar::<K>(&b.p, &(0..nb).collect::<Vec<_>>(), k, w, ctl)?;
        let m = merge::<K>(&a.p, &ca, &b.p, &cb, k, w, ctl)?;
        Ok((m, ca, cb))
    };
    match span::<K>(&a.span, &b.span) {
        Span::Zero | Span::Line(_) if na > 2 || nb > 2 => return Err(Error::Internal("span")),
        Span::Zero => {
            r.pair.push((0, 0));
            let (v, pair, _) = r.finish(w, ctl)?;
            return Ok(Core { v, pair, shape: Shape::Point });
        }
        Span::Line(v) => {
            r.pair = flat(line_axis::<K>(&v))?.0;
            let (v, pair, _) = r.finish(w, ctl)?;
            return Ok(Core { v, pair, shape: Shape::Segment });
        }
        Span::Plane(n) => {
            let k = axis::<K>(&n);
            let n = if K::nsign(&n, k) == Ordering::Less { K::nneg(&n) } else { n };
            let (m, ca, cb) = flat(k)?;
            r.add(n, k, &m, ca, cb)?;
            let (v, pair, mut faces) = r.finish(w, ctl)?;
            let f = faces.pop().ok_or(Error::Internal("flat"))?;
            return Ok(Core { v, pair, shape: Shape::Flat(f) });
        }
        Span::All => {}
    }
    // facets of A with the opposite faces of B, and the other way round
    for f in &a.facets {
        let cb = planar::<K>(&b.p, &face(b, &f.n, ctl)?, f.axis, w, ctl)?;
        let m = merge::<K>(&a.p, &f.cycle, &b.p, &cb, f.axis, w, ctl)?;
        r.add(f.n.clone(), f.axis, &m, f.cycle.clone(), cb)?;
    }
    for f in &b.facets {
        let ca = planar::<K>(&a.p, &face(a, &f.n, ctl)?, f.axis, w, ctl)?;
        if ca.len() > 2 {
            continue; // found above
        }
        let m = merge::<K>(&a.p, &ca, &b.p, &f.cycle, f.axis, w, ctl)?;
        r.add(f.n.clone(), f.axis, &m, ca, f.cycle.clone())?;
    }
    // pairs of edges
    let prep = |h: &Hull<K>| -> Result<Vec<(K::V, Vec<K::V>)>, Error> {
        let p = |i: u32| &h.p[i as usize];
        let mut res = Vec::with_capacity(h.edges.len());
        for e in &h.edges {
            ctl.tick(4 * w)?;
            res.push((K::diff(p(e.a), p(e.b)), e.off.iter().flatten().map(|&i| K::diff(p(e.a), p(i))).collect()));
        }
        Ok(res)
    };
    let (pa, pb) = (prep(a)?, prep(b)?);
    for (e, (ve, oe)) in a.edges.iter().zip(&pa) {
        for (f, (vf, of)) in b.edges.iter().zip(&pb) {
            ctl.tick(4 * w)?;
            let n = K::cross(ve, vf);
            let mut s = Ordering::Equal;
            let one_side = oe.iter().chain(of).all(|v| {
                let t = K::ndot(&n, v);
                let ok = t != Ordering::Equal && (s == Ordering::Equal || s == t);
                s = t;
                ok
            });
            // (if e and f are parallel, n = 0 and all signs are 0; there is a sign to look at, since the
            // sum has dimension 3)
            if !one_side || s == Ordering::Equal {
                continue;
            }
            let quad = if s == Ordering::Less {
                [(e.a, f.a), (e.b, f.a), (e.b, f.b), (e.a, f.b)]
            } else {
                [(e.a, f.a), (e.a, f.b), (e.b, f.b), (e.b, f.a)]
            };
            let n = if s == Ordering::Less { n } else { K::nneg(&n) };
            // (`add` reverses a cycle if n is negative on the axis; this one is already seen from outside)
            let k = axis::<K>(&n);
            let mut q = quad;
            if K::nsign(&n, k) == Ordering::Less {
                q.reverse();
            }
            r.add(n, k, &q, vec![e.a, e.b], vec![f.a, f.b])?;
        }
    }
    let (v, pair, faces) = r.finish(w, ctl)?;
    Ok(Core { v, pair, shape: Shape::Solid(faces) })
}

/// Where 0 lies in the polygon c (as given by `planar` along axis k), 0 being in its plane.  A polygon
/// with area is seen as full-dimensional.
fn locate_flat<K: Kernel>(c: &[&K::P], k: usize, ctl: &Ctl) -> Result<Side, Error> {
    let o = K::origin();
    let (x, y) = ((k + 1) % 3, (k + 2) % 3);
    match c {
        [] => Err(Error::Internal("no vertices")),
        [p] => Ok(if K::cmp(p, &o, x).then(K::cmp(p, &o, y)) == Ordering::Equal { Side::On } else { Side::Out }),
        [p, q] => {
            let on_line = K::cross2(&K::diff(p, q), &K::diff(p, &o), k) == Ordering::Equal;
            let between = |i| {
                let (s, t) = (K::cmp(p, &o, i), K::cmp(&o, q, i));
                s == t || s == Ordering::Equal || t == Ordering::Equal
            };
            Ok(if on_line && between(x) && between(y) { Side::On } else { Side::Out })
        }
        _ => {
            let w = c.iter().map(|p| K::weight(p)).max().unwrap_or(1);
            let mut res = Side::In;
            for (p, q) in c.iter().zip(c.iter().skip(1).chain(c.first())) {
                ctl.tick(w)?;
                match K::cross2(&K::diff(p, q), &K::diff(p, &o), k) {
                    Ordering::Less => return Ok(Side::Out),
                    Ordering::Equal => res = Side::On,
                    Ordering::Greater => {}
                }
            }
            Ok(res)
        }
    }
}

pub fn locate2<K: Kernel>(s: &Core<K>, ctl: &Ctl) -> Result<Side, Error> {
    locate_flat::<K>(&s.v.iter().collect::<Vec<_>>(), 2, ctl)
}

pub fn locate3<K: Kernel>(s: &Core<K>, ctl: &Ctl) -> Result<Side, Error> {
    let o = K::origin();
    let height = |f: &Face<K>| K::ndot(&f.n, &K::diff(&s.v[f.cycle[0] as usize], &o));
    match &s.shape {
        Shape::Point => {
            let zero = (0..3).all(|i| K::cmp(&s.v[0], &o, i) == Ordering::Equal);
            Ok(if zero { Side::On } else { Side::Out })
        }
        Shape::Segment => {
            let c: Vec<_> = s.v.iter().collect();
            let on = (0..3).try_fold(true, |on, k| Ok(on && locate_flat::<K>(&c, k, ctl)? != Side::Out))?;
            Ok(if on { Side::On } else { Side::Out })
        }
        Shape::Flat(f) => {
            if height(f) != Ordering::Equal {
                return Ok(Side::Out);
            }
            // (the normal is positive on its axis, so the cycle is counterclockwise along it)
            let c: Vec<_> = f.cycle.iter().map(|&i| &s.v[i as usize]).collect();
            Ok(if locate_flat::<K>(&c, axis::<K>(&f.n), ctl)? == Side::Out { Side::Out } else { Side::On })
        }
        Shape::Solid(fs) => {
            // (the normal may come from other vertices than the first of the facet)
            let w = hull::weight_of::<K>(&s.v);
            let mut res = Side::In;
            for f in fs {
                ctl.tick(4 * w)?;
                match height(f) {
                    Ordering::Greater => return Ok(Side::Out),
                    Ordering::Equal => res = Side::On,
                    Ordering::Less => {}
                }
            }
            Ok(res)
        }
    }
}
