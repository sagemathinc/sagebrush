//! Convex hulls: Quickhull (Barber, Dobkin, Huhdanpaa) with exact signs, facets with more than d corners cut into simplices.

use crate::delaunay::arrange;
use crate::exact::{over_factorial, scale};
use crate::geo::Geo;
use crate::sphere::{Sphere, NONE};
use crate::{filled, room, Error, Limits, Poll};

/// The convex hull of points; numbers are those of the input, of equal points the first.
pub struct Hull {
    pub d: usize,
    /// the extreme points, ascending
    pub vertices: Vec<u32>,
    /// d corners for each facet: ascending but for the last two, which give it the orientation with
    /// det(p_1 - p_0, ..., p_{d-1} - p_0, q - p_0) > 0 for q outside; the facets in lexicographic order
    pub simplices: Vec<u32>,
    /// the facet opposite to each corner
    pub neighbors: Vec<u32>,
    /// for each facet the outer normal, of length 1, and the offset c: n.x + c = 0 on it
    pub equations: Vec<f64>,
    pub volume: f64,
    /// the volume of the boundary, of dimension d - 1
    pub area: f64,
    /// if asked for: the input points that are on the hull's boundary but no vertices (those equal to a vertex too), each with the
    /// first facet that has it
    pub on: Vec<[u32; 2]>,
}

/// The convex hull of n rows of d finite numbers.
pub fn hull(points: &[f64], d: usize, on: bool, limits: &Limits, stop: &dyn Fn() -> bool) -> Result<Hull, Error> {
    let mut poll = Poll::new(stop);
    let mut geo = Geo::new(points, d, &mut poll)?;
    let mut sphere = build(&mut geo, limits, &mut poll)?;
    let extreme = extreme(&mut geo, &sphere, &mut poll)?;
    let mut all = None;
    if let Some(extreme) = extreme {
        // again, from the vertices only
        let mut x: Vec<f64> = room(extreme.len() * d)?;
        extreme.iter().for_each(|&v| x.extend_from_slice(geo.point(v)));
        let mut few = Geo::new(&x, d, &mut poll)?;
        few.name.iter_mut().for_each(|i| *i = geo.name[extreme[*i as usize] as usize]);
        sphere = build(&mut few, limits, &mut poll)?;
        all = Some(std::mem::replace(&mut geo, few));
    }
    geo.forget_planes();
    sphere.compact()?;
    arrange(&geo, &mut sphere, &mut poll)?;
    let facets = sphere.slots();
    let mut equations = room(facets * (d + 1))?;
    let (mut area, mut n, mut more) = (Sum(0.0, 0), vec![0.0; d], vec![0.0; d]);
    let unit = geo.shift * (d as i64 - 1);
    let reference = inside(&mut geo, &mut poll)?;
    for c in 0..facets as u32 {
        poll.spend(1 + (d * d * d) as u64 / 32 + geo.work())?;
        let corners = sphere.cell(c);
        let mut bound = geo.normal(corners, &mut n);
        if bound.is_finite() {
            let s = |i: usize| &geo.s[corners[i] as usize * d..][..d];
            bound = geo.inverse.refine(s, Some(geo.free), &n, &mut more);
            n.iter_mut().zip(&more).for_each(|(a, b)| *a += b);
        }
        let len = n.iter().map(|v| v * v).sum::<f64>().sqrt();
        let (_, far) = crate::filter::side(&geo.s[corners[0] as usize * d..][..d], &reference, &n, bound);
        // (|det| of the inverse's matrix is the minor without the column `free`)
        let content = geo.inverse.det * len;
        // (the sign: the reference point is well inside, or the exact normal is taken)
        if bound <= 1e-17 * len && geo.inverse.alpha < 1e-12 && far.abs() > 1e-6 * len && content > 1e-250 {
            let len = if far > 0.0 { -len } else { len };
            n.iter_mut().for_each(|v| *v /= len);
            area.add(content, unit);
        } else {
            let (v, m, e) = geo.exact.normal(d, corners.iter().map(|&v| &geo.x[v as usize * d..][..d]))?;
            n.copy_from_slice(&v);
            area.add(m, e);
        }
        let p = &geo.s[corners[0] as usize * d..][..d];
        let offset: f64 = -n.iter().zip(p).map(|(a, b)| a * b).sum::<f64>();
        equations.extend_from_slice(&n);
        equations.push(crate::geo::unscale(offset, if geo.exact_only() { 0 } else { geo.shift }));
    }
    let apex = sphere.corners[0] as usize;
    let (v, e) = geo.exact.volume(d, &geo.x, apex, &sphere.corners, &mut |u| poll.spend(u))?;
    let (v, e) = over_factorial(v.0, e, d);
    let volume = scale(v, e).abs();
    let (area, e) = over_factorial(area.0, area.1, d - 1);
    let area = scale(area, e);
    let mut simplices = room(sphere.corners.len())?;
    simplices.extend(sphere.corners.iter().map(|&v| geo.name[v as usize]));
    let mut vertices = filled(points.len() / d, false)?;
    simplices.iter().for_each(|&v| vertices[v as usize] = true);
    let mut out = Hull {
        d,
        vertices: Vec::new(),
        simplices,
        neighbors: std::mem::take(&mut sphere.across),
        equations,
        volume,
        area,
        on: Vec::new(),
    };
    if on {
        out.on = boundary(all.as_mut().unwrap_or(&mut geo), &out, &vertices, &mut poll)?;
    }
    out.vertices = room(vertices.iter().filter(|v| **v).count())?;
    out.vertices.extend((0..vertices.len() as u32).filter(|&i| vertices[i as usize]));
    Ok(out)
}

/// A sum of positive numbers m 2^e.
struct Sum(f64, i64);
impl Sum {
    fn add(&mut self, m: f64, e: i64) {
        // (the larger exponent stays; what is lost of the other is below the rounding of the sum)
        if e > self.1 || self.0 == 0.0 {
            *self = Sum(m + scale(self.0, self.1 - e), e);
        } else {
            self.0 += scale(m, e - self.1);
        }
    }
}

/// A point inside, in scaled coordinates: the mean of d + 1 affinely independent ones.
fn inside(geo: &mut Geo, poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let d = geo.d;
    let corners = geo.simplex(poll)?;
    Ok((0..d).map(|j| corners.iter().map(|&v| geo.s[v as usize * d + j] / (d + 1) as f64).sum()).collect())
}

/// Quickhull over all points of `geo`.  Only points strictly outside a facet see it, so facets in one hyperplane stay beside each
/// other.
fn build(geo: &mut Geo, limits: &Limits, poll: &mut Poll) -> Result<Sphere, Error> {
    let d = geo.d;
    let mut first = geo.simplex(poll)?;
    let last = geo.point(first[d]).to_vec();
    // (the last corner is inside the facet of the others)
    if geo.orientation(&first, d, &last)? > 0 {
        first.swap(0, 1);
    }
    let mut t = Sphere::new(d, &first, limits.cells)?;
    // for each facet: its outside set as a list, and the farthest point in it
    let (mut head, mut far): (Vec<u32>, Vec<(f64, u32)>) = (Vec::new(), Vec::new());
    let mut next = filled(geo.n, NONE)?;
    let mut todo: Vec<u32> = Vec::new();
    let mut fresh: Vec<u32> = (0..d as u32 + 1).collect();
    let mut points: Vec<u32> = room(geo.n)?;
    points.extend((0..geo.n as u32).filter(|v| !first.contains(v)));
    loop {
        // the new facets get their planes, and the points at hand find one that they see
        let slots = t.slots();
        geo.planes_for(slots)?;
        let missing = slots - head.len();
        crate::grow(&mut head, missing, NONE)?;
        crate::grow(&mut far, missing, (0.0, NONE))?;
        for &c in &fresh {
            geo.facet_plane(c, t.cell(c), &first);
            poll.spend(1 + (d * d * d) as u64 / 32)?;
            head[c as usize] = NONE;
            far[c as usize] = (-1.0, NONE);
        }
        for &p in &points {
            for (tried, &c) in fresh.iter().enumerate() {
                let (above, height) = geo.above(t.cell(c), c, p)?;
                poll.spend(geo.work())?;
                if above {
                    next[p as usize] = head[c as usize];
                    head[c as usize] = p;
                    if height > far[c as usize].0 {
                        far[c as usize] = (height, p);
                    }
                    poll.spend(1 + tried as u64 / 16)?;
                    break;
                }
            }
            poll.spend(1 + geo.work())?;
        }
        for &c in &fresh {
            if head[c as usize] != NONE {
                crate::push(&mut todo, c)?;
            }
        }
        // (a facet may be listed again after its place was given to another: then that one has points too, or is passed over)
        let c = loop {
            match todo.pop() {
                None => return Ok(t),
                Some(c) if t.alive(c as usize) && head[c as usize] != NONE => break c,
                Some(_) => {}
            }
        };
        let q = far[c as usize].1;
        t.search(c, poll, |t, c| Ok((geo.above(t.cell(c), c, q)?.0, geo.work())))?;
        t.replace(q, poll)?;
        points.clear();
        for &c in &t.ball {
            let mut p = std::mem::replace(&mut head[c as usize], NONE);
            while p != NONE {
                if p != q {
                    points.push(p);
                }
                p = next[p as usize];
            }
        }
        std::mem::swap(&mut fresh, &mut t.new);
    }
}

/// The corners of the facets that are extreme points, ascending; None if all are.
fn extreme(geo: &mut Geo, t: &Sphere, poll: &mut Poll) -> Result<Option<Vec<u32>>, Error> {
    let d = geo.d;
    // A corner that isn't extreme has two facets in one hyperplane beside each other (SPEC.md, section 5).
    let mut doubt = filled(geo.n, false)?;
    let mut any = false;
    for c in (0..t.slots() as u32).filter(|&c| t.alive(c as usize)) {
        poll.spend(1 + geo.work())?;
        for (i, &o) in t.around(c).iter().enumerate().filter(|(_, &o)| o > c) {
            let back = t.around(o).iter().position(|&x| x == c).ok_or(Error::Internal)?;
            let q = t.cell(o)[back];
            if geo.on_plane(t.cell(c), c, q)? {
                any = true;
                (0..d).filter(|&j| j != i).for_each(|j| doubt[t.cell(c)[j] as usize] = true);
            }
        }
    }
    if !any {
        return Ok(None);
    }
    // the facets around each corner in doubt
    let mut stars: Vec<(u32, u32)> = Vec::new();
    for c in (0..t.slots() as u32).filter(|&c| t.alive(c as usize)) {
        for &v in t.cell(c).iter().filter(|&&v| doubt[v as usize]) {
            crate::push(&mut stars, (v, c))?;
        }
    }
    stars.sort_unstable();
    let mut keep = filled(geo.n, false)?;
    (0..t.slots() as u32).filter(|&c| t.alive(c as usize)).flat_map(|c| t.cell(c)).for_each(|&v| keep[v as usize] = true);
    let mut dropped = false;
    let mut facets: Vec<u32> = Vec::new();
    for star in stars.chunk_by(|a, b| a.0 == b.0) {
        facets.clear();
        star.iter().for_each(|&(_, c)| facets.extend_from_slice(t.cell(c)));
        if !geo.exact.normals_span(d, &geo.x, &facets, &mut |u| poll.spend(u))? {
            keep[star[0].0 as usize] = false;
            dropped = true;
        }
        poll.spend(1 + geo.work())?;
    }
    if !dropped {
        return Ok(None);
    }
    let mut out = Vec::new();
    for v in (0..geo.n as u32).filter(|&v| keep[v as usize]) {
        crate::push(&mut out, v)?;
    }
    Ok(Some(out))
}

/// The points on the boundary that aren't vertices.
fn boundary(geo: &mut Geo, h: &Hull, vertex: &[bool], poll: &mut Poll) -> Result<Vec<[u32; 2]>, Error> {
    let d = h.d;
    // the numbers in `geo` of the corners
    let mut place = filled(vertex.len(), NONE)?;
    geo.name.iter().enumerate().for_each(|(i, &v)| place[v as usize] = i as u32);
    let facets = h.simplices.len() / d;
    let mut corners = room(h.simplices.len())?;
    corners.extend(h.simplices.iter().map(|&v| place[v as usize]));
    geo.planes_for(facets)?;
    let inner = geo.simplex(poll)?;
    for c in 0..facets {
        geo.facet_plane(c as u32, &corners[c * d..][..d], &inner);
        poll.spend(1 + (d * d * d) as u64 / 32)?;
    }
    let mut first = filled(geo.n, NONE)?;
    for q in 0..geo.n as u32 {
        for (c, f) in corners.chunks_exact(d).enumerate() {
            if f.contains(&q) || geo.on_plane(f, c as u32, q)? {
                first[q as usize] = c as u32;
                break;
            }
        }
        poll.spend(1 + facets as u64 / 16 + geo.work())?;
    }
    let mut out = Vec::new();
    for q in (0..geo.n).filter(|&q| first[q] != NONE && !vertex[geo.name[q] as usize]) {
        crate::push(&mut out, [geo.name[q], first[q]])?;
    }
    for &[i, l] in &geo.again {
        if first[place[l as usize] as usize] != NONE {
            crate::push(&mut out, [i, first[place[l as usize] as usize]])?;
        }
    }
    out.sort_unstable();
    Ok(out)
}
