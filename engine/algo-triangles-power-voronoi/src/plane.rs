//! The Voronoi diagram of the whole plane as a graph: vertices, ridges and regions, without a window (SPEC.md, section 10).

use crate::cell::vertex;
use crate::geo::{Geo, NONE};
use crate::round::{sizes, U};
use crate::poll::Poll;
use crate::tri::{self, Built, Tri};
use crate::{input, Error, Window};

/// In place of a vertex: the ridge or region goes to infinity there.
pub const INFINITY: u32 = u32::MAX;

/// The diagram.  Sites are numbered as the caller's, vertices in the order in which the regions name them first.
#[derive(Clone, Debug, PartialEq)]
pub struct Plane {
    pub vertices: Vec<[f64; 2]>,
    /// The pairs i < j of sites with a common side, sorted.
    pub ridges: Vec<[u32; 2]>,
    /// The two ends of each ridge: the smaller number first, `INFINITY` before all.
    pub ends: Vec<[u32; 2]>,
    /// The region of site i has the corners `starts[i]..starts[i + 1]`, counterclockwise; `INFINITY` is the first one, once.
    pub starts: Vec<u32>,
    pub corners: Vec<u32>,
    /// The site at the same position whose region this is: itself, or the first of several (the others have no corners).
    pub owner: Vec<u32>,
}

/// How many units of rounding may keep apart what is joined.  (In space 32, algo-polygons-delaunay-nd: there more numbers are added.)
const SLACK: f64 = 12.0;
/// Two sites nearer than this many are taken as they are: moving one by a few units would turn their bisector.
const NEAR: f64 = 4096.0;

/// The class of the triangles at infinity.
const OUT: u32 = u32::MAX - 1;

/// The Voronoi diagram of the plane.  With `join`, vertices that a few units of rounding in the coordinates can keep apart are one
/// (points on a circle or of a turned grid), and hull triangles that are flat to that rounding have no vertex: a rule, SPEC.md, section 10.
/// Without, the diagram is the exact one of the numbers given.  Sites on one line give `Flat`.
pub fn voronoi(sites: &[[f64; 2]], join: bool, cancel: &mut dyn FnMut() -> bool) -> Result<Plane, Error> {
    let mut poll = Poll::new(cancel);
    let poll = &mut poll;
    let n = sites.len();
    // the box of the sites stands in for a window: it has no part in the diagram
    let (mut min, mut max) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    for p in sites {
        poll.spend(1)?;
        if !(p[0].is_finite() && p[1].is_finite()) {
            return Err(Error::NotFinite);
        }
        for t in 0..2 {
            min[t] = min[t].min(p[t]);
            max[t] = max[t].max(p[t]);
        }
    }
    if n < 3 || min[0] == max[0] || min[1] == max[1] {
        return Err(Error::Flat);
    }
    let p = input::from_f64(sites, None, &Window::Box { min, max }, poll)?;
    let g = &p.geo;

    // the first site of each position; `owner` in the inner numbers for now
    let mut ids: Vec<u32> = (0..n as u32).collect();
    poll.spend(n as u64)?;
    let outer = |i: u32| p.order[i as usize];
    ids.sort_unstable_by(|&i, &j| {
        let (a, b) = (i as usize, j as usize);
        g.cmp_x(a, b).then_with(|| g.cmp_y(a, b)).then(outer(i).cmp(&outer(j)))
    });
    let mut owner = vec![0u32; n];
    poll.spend(n as u64)?;
    let mut last = NONE;
    ids.retain(|&i| {
        let (a, b) = (i as usize, last as usize);
        let new = last == NONE || !(g.cmp_x(a, b).is_eq() && g.cmp_y(a, b).is_eq());
        if new {
            last = i;
        }
        owner[outer(i) as usize] = outer(last);
        new
    });
    let units = if join { Some(Rounding::new(g, n, poll)?) } else { None };
    if let Some(u) = &units {
        if flat(g, u, &ids, poll)? {
            return Err(Error::Flat);
        }
    }
    let Built::Tri(t) = tri::build(g, &ids, poll)? else { return Err(Error::Flat) };
    drop(ids);

    let (class, best) = classes(g, &t, units.as_ref(), poll)?;
    drop(units);
    let mut inner = vec![0u32; n];
    for (k, &i) in p.order.iter().enumerate() {
        inner[i as usize] = k as u32;
    }
    // each class's number as a vertex
    let mut name = vec![NONE; best.len()];
    // (a planar graph on n sites has at most 3n - 6 edges, and a region a corner for each of its ridges)
    let (mut vertices, mut ridges, mut ends) = (Vec::with_capacity(best.len()), Vec::with_capacity(3 * n), Vec::with_capacity(3 * n));
    let (mut starts, mut corners) = (Vec::with_capacity(n + 1), Vec::with_capacity(6 * n));
    let (mut nb, mut ts) = (Vec::new(), Vec::new());
    let (mut ring, mut mine): (Vec<u32>, Vec<([u32; 2], [u32; 2])>) = (Vec::new(), Vec::new());
    starts.push(0);
    for site in 0..n as u32 {
        poll.tick(g)?;
        if owner[site as usize] == site {
            let i = inner[site as usize] as usize;
            let open = t.star(i, &mut nb, &mut ts)?;
            poll.spend(nb.len() as u64)?;
            ring.clear();
            // the class between neighbour k and k + 1; for a site of the hull infinity lies between the last and the first
            ring.extend(ts.iter().map(|&t| class[t as usize]));
            if open {
                ring.push(OUT);
            }
            let m = ring.len();
            if m != nb.len() {
                return Err(Error::Internal("a star and its triangles"));
            }
            for &c in &ring {
                if c != OUT && name[c as usize] == NONE {
                    name[c as usize] = vertices.len() as u32;
                    let [a, b, c] = t.v[best[c as usize] as usize].map(|v| v as usize);
                    vertices.push(vertex(g, a, &g.row(a, b), &g.row(a, c), &p.scale, poll)?);
                }
            }
            let named = |c: u32| if c == OUT { INFINITY } else { name[c as usize] };
            mine.clear();
            for k in 0..m {
                let (before, after, j) = (ring[(k + m - 1) % m], ring[k], outer(nb[k]));
                if before != after && j > site {
                    let (a, b) = (named(before), named(after));
                    // (INFINITY + 1 is 0: first)
                    mine.push(([site, j], if a.wrapping_add(1) < b.wrapping_add(1) { [a, b] } else { [b, a] }));
                }
            }
            mine.sort_unstable();
            for &(r, e) in &mine {
                ridges.push(r);
                ends.push(e);
            }
            // the corners from infinity on, or from the first triangle's
            let from = ring.iter().position(|&c| c == OUT).unwrap_or(0);
            let first = corners.len();
            for k in 0..m {
                let c = named(ring[(from + k) % m]);
                if corners.len() == first || corners[corners.len() - 1] != c && c != INFINITY {
                    corners.push(c);
                }
            }
            while corners.len() > first + 1 && corners[corners.len() - 1] == corners[first] {
                corners.pop();
            }
        }
        starts.push(corners.len() as u32);
    }
    Ok(Plane { vertices, ridges, ends, starts, corners, owner })
}

fn step(g: &Geo, a: u32, b: u32) -> [f64; 2] {
    [g.x[b as usize] - g.x[a as usize], g.y[b as usize] - g.y[a as usize]]
}

fn cross(u: [f64; 2], v: [f64; 2]) -> f64 {
    u[0] * v[1] - u[1] * v[0]
}

fn dot(u: [f64; 2], v: [f64; 2]) -> f64 {
    u[0] * v[0] + u[1] * v[1]
}

/// The size of each coordinate of each site: U times that is a unit of its rounding (SPEC.md, section 10).
struct Rounding(Vec<f64>);
impl Rounding {
    fn new(g: &Geo, n: usize, poll: &mut Poll) -> Result<Rounding, Error> {
        poll.spend(4 * n as u64)?;
        // (as they are in `g`: times a power of 2, which changes no digits)
        let p: Vec<f64> = g.x[..n].iter().zip(&g.y[..n]).flat_map(|(&x, &y)| [x, y]).collect();
        let mut out = vec![0.0; 2 * n];
        sizes(&p, &p, 2, &mut out, &mut Vec::with_capacity(n));
        Ok(Rounding(out))
    }
    fn of(&self, i: u32) -> [f64; 2] {
        [self.0[2 * i as usize], self.0[2 * i as usize + 1]]
    }
    /// What can the rounding of the sites `who` change in a function whose derivatives by their coordinates are `by`?  Equal numbers in a column were
    /// rounded alike and move together.
    fn change<const N: usize>(&self, g: &Geo, who: [u32; N], by: [[f64; 2]; N]) -> f64 {
        let mut all = 0.0;
        for k in 0..2 {
            for i in 0..N {
                let like = |j: usize| {
                    let (a, b) = (who[i] as usize, who[j] as usize);
                    (if k == 0 { g.cmp_x(a, b) } else { g.cmp_y(a, b) }).is_eq()
                };
                if !(0..i).any(like) {
                    let (sum, size) = (i..N).filter(|&j| like(j)).fold((0.0f64, 0.0f64), |(s, m), j| (s + by[j][k], m.max(self.of(who[j])[k])));
                    all += sum.abs() * size;
                }
            }
        }
        SLACK * U * all
    }
    /// Is c on the line through a and b, but for rounding?
    fn on_line(&self, g: &Geo, a: u32, b: u32, c: u32) -> bool {
        let (ab, ac, bc) = (step(g, a, b), step(g, a, c), step(g, b, c));
        // (from c, which is between the others or not far from it: a far end's own rounding counts little so)
        cross(ac, bc).abs() < self.change(g, [a, b, c], [[-bc[1], bc[0]], [ac[1], -ac[0]], [-ab[1], ab[0]]]) || g.orient(a as usize, b as usize, c as usize) == 0
    }
}

/// Are all sites on the line through two that are far apart, but for rounding?
fn flat(g: &Geo, u: &Rounding, ids: &[u32], poll: &mut Poll) -> Result<bool, Error> {
    let (Some(&a), Some(&z)) = (ids.first(), ids.last()) else { return Ok(true) };
    let far = |i: u32| dot(step(g, a, i), step(g, a, i));
    // (the ids are sorted by x: the last is far from the first unless the line is upright)
    let mut b = z;
    for &i in ids {
        poll.spend(1)?;
        if far(i) > far(b) {
            b = i;
        }
    }
    let mut all = true;
    for &i in ids {
        poll.tick(g)?;
        all = all && u.on_line(g, a, b, i);
    }
    Ok(all)
}

/// The class of each triangle (one class, one vertex; `OUT` for those at infinity) and, of each class, the triangle whose
/// centre stands for it: the one with the largest area.
fn classes(g: &Geo, t: &Tri, join: Option<&Rounding>, poll: &mut Poll) -> Result<(Vec<u32>, Vec<u32>), Error> {
    let m = t.v.len();
    let mut class = vec![NONE; m];
    let mut todo: Vec<u32> = Vec::new();
    for k in 0..m {
        poll.spend(1)?;
        if t.alive(k) && t.v[k].contains(&t.inf) {
            class[k] = OUT;
            if join.is_some() {
                todo.push(k as u32);
            }
        }
    }
    while let Some(o) = todo.pop() {
        for k in 0..3 {
            poll.spend(1)?;
            let s = t.n[o as usize][k];
            if class[s as usize] == NONE && join.is_some_and(|u| flat_hull(g, u, t, &class, s, o)) {
                class[s as usize] = OUT;
                todo.push(s);
            }
        }
    }
    let mut best: Vec<u32> = Vec::new();
    let area = |k: u32| {
        let [a, b, c] = t.v[k as usize];
        cross(step(g, a, b), step(g, a, c))
    };
    for k in 0..m {
        poll.tick(g)?;
        if !t.alive(k) || class[k] != NONE {
            continue;
        }
        let c = best.len() as u32;
        best.push(k as u32);
        class[k] = c;
        todo.push(k as u32);
        while let Some(s) = todo.pop() {
            poll.tick(g)?;
            if area(s) > area(best[c as usize]) {
                best[c as usize] = s;
            }
            for e in 0..3 {
                let o = t.n[s as usize][e];
                if class[o as usize] == NONE && one_circle(g, t, s, o, join) {
                    class[o as usize] = c;
                    todo.push(o);
                }
            }
        }
    }
    Ok((class, best))
}

/// Triangle s beside o, which is at infinity: is the corner across from their edge between the edge's ends, and on it to the
/// rounding?  Then the edge's ends are no neighbours, but the corner is on the hull.  Not where a corner would lose its
/// last triangle.
fn flat_hull(g: &Geo, u: &Rounding, t: &Tri, class: &[u32], s: u32, o: u32) -> bool {
    let Some(k) = (0..3).find(|&k| t.n[s as usize][k] == o) else { return false };
    if (1..3).any(|e| class[t.n[s as usize][(k + e) % 3] as usize] == OUT) {
        return false;
    }
    let v = t.v[s as usize];
    let (c, a, b) = (v[k], v[(k + 1) % 3], v[(k + 2) % 3]);
    let d = step(g, a, b);
    dot(d, step(g, a, c)) > 0.0 && dot(d, step(g, b, c)) < 0.0 && u.on_line(g, a, b, c)
}

/// Do two finite neighbours have one centre: exactly, or (`join`) but for the rounding of the four corners (SPEC.md, section 10)?
fn one_circle(g: &Geo, t: &Tri, s: u32, o: u32, join: Option<&Rounding>) -> bool {
    let [a, b, c] = t.v[s as usize];
    let Some(&q) = t.v[o as usize].iter().find(|q| ![a, b, c].contains(q)) else { return false };
    let i = q as usize;
    let (ra, rb, rc) = (g.row(i, a as usize), g.row(i, b as usize), g.row(i, c as usize));
    if g.det(i, &ra, &rb, &rc) == 0 {
        return true;
    }
    let Some(u) = join else { return false };
    let (qa, qb, qc) = ([ra.a, ra.b], [rb.a, rb.b], [rc.a, rc.b]);
    let (ab, bc, ca) = (step(g, a, b), step(g, b, c), step(g, c, a));
    for (i, j, d) in [(q, a, qa), (q, b, qb), (q, c, qc), (a, b, ab), (b, c, bc), (c, a, ca)] {
        let (m, n) = (u.of(i), u.of(j));
        if (0..2).all(|k| d[k].abs() <= NEAR * U * m[k].max(n[k])) {
            return false;
        }
    }
    // twice the areas of the four triangles; the determinant is the sum of these times the squared distances from any point x
    // (the last is the sum of the others, but if q is far from them that would be nothing but rounding)
    let (ta, tb, tc, tq) = (cross(qb, qc), cross(qc, qa), cross(qa, qb), cross(ab, bc));
    // the centre, from q, of the smallest of the four circles: one of a flat triangle says nothing
    let long = |d: [f64; 2]| dot(d, d);
    let size = |l: [f64; 3], t: f64| l[0] / t * (l[1] / t) * l[2];
    let (la, lb, lc, lab, lbc, lca) = (long(qa), long(qb), long(qc), long(ab), long(bc), long(ca));
    let all = [(size([la, lb, lab], tc), qa, qb), (size([lb, lc, lbc], ta), qb, qc), (size([lc, la, lca], tb), qc, qa), (size([lab, lbc, lca], tq), ab, [-ca[0], -ca[1]])];
    let Some(k) = (0..4).filter(|&k| all[k].0.is_finite()).min_by(|&i, &j| all[i].0.total_cmp(&all[j].0)) else { return false };
    let (v, w) = (all[k].1, all[k].2);
    let (vv, ww, twice) = (dot(v, v), dot(w, w), 2.0 * cross(v, w));
    let mut x = [(w[1] * vv - v[1] * ww) / twice, (v[0] * ww - w[0] * vv) / twice];
    if k == 3 {
        x = [x[0] + qa[0], x[1] + qa[1]];
    }
    // seen from there all four are equally far, so only that counts which moves them to it or away
    let by = |t: f64, p: [f64; 2]| [t * (p[0] - x[0]), t * (p[1] - x[1])];
    let bound = u.change(g, [q, a, b, c], [by(-tq, [0.0; 2]), by(ta, qa), by(tb, qb), by(tc, qc)]);
    g.det_value(i, &ra, &rb, &rc, bound / 16.0).abs() < bound
}
