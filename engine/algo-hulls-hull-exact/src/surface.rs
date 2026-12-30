//! The hull's boundary as other programs give it: simplices (edges in the plane, triangles in space) with their neighbours,
//! and the facets' planes in doubles.

use crate::num::{int, is_zero, sgn, to_f64};
use crate::{BigInt, BigRational, BoundaryPoint, Edge, Facet, Hull, HullError, Stop};

/// The boundary of a hull of full dimension d, as m simplices with d corners each.
#[derive(Clone, Debug, PartialEq)]
pub struct Surface {
    /// The vertices as input indices: counterclockwise in the plane, increasing in space.
    pub vertices: Vec<u32>,
    /// Input indices, d for each simplex, counterclockwise seen from outside.  In the plane simplex i goes from vertex i to
    /// vertex i + 1.  In space a facet is cut into the triangles at its lexicographically smallest vertex, one after the other.
    pub simplices: Vec<u32>,
    /// For each corner of each simplex the simplex on the other side of the edge (in the plane: the point) opposite.
    pub neighbors: Vec<u32>,
    /// For each simplex the outward unit normal u and c, with u.x + c = 0 on its facet and <= 0 on the hull; each number has
    /// an error of a few units in the last place.
    pub equations: Vec<f64>,
    /// The sum of the facets' areas (the perimeter in the plane).
    pub area: f64,
    /// For each point of `Hull::boundary`: its input index, a simplex of its facet, the nearest vertex of that facet.
    pub coplanar: Vec<u32>,
}

/// a/|a| and -b/|a|.
fn unit(a: &[BigInt], b: &BigRational) -> ([f64; 3], f64) {
    // the largest entry in absolute value
    let mut top = int(0);
    for x in a {
        let x = if sgn(x) < 0 { -x } else { x.clone() };
        if x > top {
            top = x;
        }
    }
    let over = |n: &BigInt, d: &BigInt| match (i128::try_from(n), i128::try_from(d)) {
        (Ok(n), Ok(d)) => n as f64 / d as f64,
        _ => to_f64(&BigRational::new_raw(n.clone(), d.clone())),
    };
    let mut u = [0.0; 3];
    for (y, x) in u.iter_mut().zip(a) {
        if !is_zero(x) {
            *y = over(x, &top);
        }
    }
    let norm = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
    // (0 - x, so that there is no -0)
    (u.map(|x| x / norm), 0.0 - over(b.numer(), &(b.denom() * &top)) / norm)
}

/// A sum with the rounding errors carried along (Neumaier).
#[derive(Default)]
struct Total(f64, f64);

impl Total {
    fn add(&mut self, x: f64) {
        let s = self.0 + x;
        self.1 += if self.0 >= x { (self.0 - s) + x } else { (x - s) + self.0 };
        self.0 = s;
    }
    fn get(&self) -> f64 {
        // (infinite: beyond the doubles)
        if self.0.is_finite() { self.0 + self.1 } else { self.0 }
    }
}

const BAD: HullError = HullError::Internal("surface");

/// The place of the edge between two vertices.
fn edge(edges: &[Edge], u: u32, v: u32) -> Result<usize, HullError> {
    edges.binary_search_by_key(&[u.min(v), u.max(v)], |e| e.vertices).map_err(|_| BAD)
}

/// The surface of a hull of the doubles `points`, with rank `dim` (else `HullError::Internal`).  `coplanar` is empty if the
/// hull was made without `Options::boundary`.
pub fn surface(points: &[f64], h: Hull, cancel: &mut dyn FnMut() -> bool) -> Result<Surface, HullError> {
    let stop = &mut Stop::new(cancel);
    let d = h.dim;
    if h.rank != d as i32 {
        return Err(BAD);
    }
    let Hull { vertices, cycle, facets, edges, boundary, .. } = h;
    let id = |v: u32| vertices[v as usize] as u32;
    // the first simplex of every facet
    let mut first = Vec::with_capacity(facets.len() + 1);
    let mut m = 0;
    for f in &facets {
        stop.step()?;
        first.push(m);
        m += (f.cycle.len() + 1 - d) as u32;
    }
    first.push(m);
    let coplanar = match boundary {
        Some(b) if !b.is_empty() => near(points, d, &vertices, &cycle, &facets, &edges, &first, &b, stop)?,
        _ => vec![],
    };
    let m = m as usize;
    let mut neighbors = Vec::with_capacity(m * d);
    if d == 2 {
        let k = m as u32;
        for i in 0..k {
            stop.step()?;
            neighbors.extend([(i + 1) % k, (i + k - 1) % k]);
        }
    } else {
        // the triangles at both sides of every edge: at the facet that has it from the smaller vertex to the larger first
        let mut sides = vec![[0u32; 2]; edges.len()];
        for (f, &t) in facets.iter().zip(&first) {
            let c = &f.cycle;
            for (i, &u) in c.iter().enumerate() {
                stop.step()?;
                let v = c[(i + 1) % c.len()];
                sides[edge(&edges, u, v)?][(u > v) as usize] = t + i.clamp(1, c.len() - 2) as u32 - 1;
            }
        }
        for (f, &t) in facets.iter().zip(&first) {
            let c = &f.cycle;
            let k = c.len() - 2;
            let across = |i: usize| -> Result<u32, HullError> {
                let (u, v) = (c[i], c[(i + 1) % c.len()]);
                Ok(sides[edge(&edges, u, v)?][(u < v) as usize])
            };
            for j in 0..k {
                stop.step()?;
                let t = t + j as u32;
                neighbors.push(across(j + 1)?);
                neighbors.push(if j + 1 == k { across(k + 1)? } else { t + 1 });
                neighbors.push(if j == 0 { across(0)? } else { t - 1 });
            }
        }
    }
    drop((edges, first));
    let mut simplices = Vec::with_capacity(m * d);
    let mut equations = Vec::with_capacity(m * (d + 1));
    let mut area = Total::default();
    for f in facets {
        // (its numbers may be long)
        stop.exact(f.offset.numer().bits() > 256)?;
        let (u, c) = unit(&f.normal, &f.offset);
        area.add(f.area);
        for j in 0..f.cycle.len() + 1 - d {
            stop.step()?;
            simplices.push(id(f.cycle[0]));
            simplices.extend(f.cycle[j + 1..j + d].iter().map(|&v| id(v)));
            equations.extend(&u[..d]);
            equations.push(c);
        }
    }
    let mut out: Vec<u32> = Vec::with_capacity(vertices.len());
    for i in 0..vertices.len() {
        stop.step()?;
        out.push(if d == 2 { id(cycle[i]) } else { vertices[i] as u32 });
    }
    if d == 3 {
        crate::sort(&mut out, stop, u32::cmp)?;
    }
    Ok(Surface { vertices: out, simplices, neighbors, equations, area: area.get(), coplanar })
}

/// `Surface::coplanar`.  Which facet a point is on is exact; the triangle in it and the nearest vertex are found in doubles.
#[allow(clippy::too_many_arguments)]
fn near(
    points: &[f64],
    d: usize,
    vertices: &[usize],
    cycle: &[u32],
    facets: &[Facet],
    edges: &[Edge],
    first: &[u32],
    boundary: &[BoundaryPoint],
    stop: &mut Stop,
) -> Result<Vec<u32>, HullError> {
    // a facet at every vertex
    let mut at = vec![0u32; vertices.len()];
    for (i, f) in facets.iter().enumerate() {
        for &v in &f.cycle[..if d == 2 { 1 } else { f.cycle.len() }] {
            stop.step()?;
            at[v as usize] = i as u32;
        }
    }
    let mut out = Vec::with_capacity(3 * boundary.len());
    for b in boundary {
        stop.step()?;
        let i = match b.dim {
            0 => at[b.face as usize],
            1 if d == 2 => {
                // the edges are the facets, in the order of the cycle: this one begins at one of its two ends
                let [u, v] = edges[b.face as usize].vertices;
                let i = at[u as usize];
                if cycle[(i as usize + 1) % cycle.len()] == v { i } else { at[v as usize] }
            }
            1 => edges[b.face as usize].facets.ok_or(BAD)?[0],
            _ => b.face,
        };
        let c = &facets[i as usize].cycle;
        // from the point, over the largest difference, so that no product overflows
        let corner = |v: u32| {
            let (p, q) = (b.index * d, vertices[v as usize] * d);
            let mut r = [0.0; 3];
            for k in 0..d {
                r[k] = points[q + k] * 0.25 - points[p + k] * 0.25;
            }
            r
        };
        let mut top = 0.0f64;
        for &v in c {
            stop.step()?;
            top = corner(v).iter().fold(top, |t, x| t.max(x.abs()));
        }
        let corner = |v: u32| corner(v).map(|x| x / top);
        let (mut best, mut nearest) = (f64::INFINITY, c[0]);
        for &v in c {
            stop.step()?;
            let r = corner(v);
            let s = r[0] * r[0] + r[1] * r[1] + r[2] * r[2];
            if s < best {
                (best, nearest) = (s, v);
            }
        }
        // the triangle that the point is inside, or least outside
        let mut j = 0;
        if d == 3 && c.len() > 3 {
            let n = unit(&facets[i as usize].normal, &facets[i as usize].offset).0;
            let turn = |a: [f64; 3], b: [f64; 3]| {
                n[0] * (a[1] * b[2] - a[2] * b[1]) + n[1] * (a[2] * b[0] - a[0] * b[2]) + n[2] * (a[0] * b[1] - a[1] * b[0])
            };
            let mut most = f64::NEG_INFINITY;
            let a = corner(c[0]);
            for k in 0..c.len() - 2 {
                stop.step()?;
                let (p, q) = (corner(c[k + 1]), corner(c[k + 2]));
                let s = turn(a, p).min(turn(p, q)).min(turn(q, a));
                if s > most {
                    (most, j) = (s, k as u32);
                }
            }
        }
        out.extend([b.index as u32, first[i as usize] + j, vertices[nearest as usize] as u32]);
    }
    Ok(out)
}
