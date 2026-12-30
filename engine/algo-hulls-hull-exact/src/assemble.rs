//! From vertices and cycles to the full output: normals, areas, volume, centroid, edges, lattice, equations.

use crate::frame::Frame;
use crate::hull2::{At, Raw};
use crate::num::{gcd3, gcd_u128, int, is_zero, q_int, ratio, rref, sgn, sqrt_f64, to_f64, Ring, Sum};
use crate::{BoundaryPoint, Edge, Facet, Hull, HullError, Lattice, Measures, Options, sort, Stop, STEPS};
use sagebrush_bigint::{gcd, BigInt, BigRational};

/// What the fan triangulation of the facets gives, in frame coordinates.
struct Terms<T> {
    /// Twice the vector area of each facet.
    normals: Vec<[T; 3]>,
    /// r = 3: six times the volume.  r = 2: twice the area of the projection along the axis `k`.
    total: T,
    /// total times (the number of corners) times (centroid - vertex 0)
    moment: [T; 3],
}

fn sub3<T: Ring>(a: &[T; 3], b: &[T; 3]) -> [T; 3] {
    [a[0].sub(&b[0]), a[1].sub(&b[1]), a[2].sub(&b[2])]
}

fn cross<T: Ring>(u: &[T; 3], v: &[T; 3]) -> [T; 3] {
    let c = |i: usize, j: usize| u[i].mul(&v[j]).sub(&u[j].mul(&v[i]));
    [c(1, 2), c(2, 0), c(0, 1)]
}

/// Fans from the first vertex of every cycle, and cones over them from vertex 0.
/// `flat`: the cycle is all of the hull, weights are the components `k` of the vector areas.
fn terms<T: Ring>(v: &[[T; 3]], cycles: &[Vec<u32>], flat: Option<usize>, measures: bool, stop: &mut Stop) -> Result<Terms<T>, HullError> {
    let mut normals = Vec::with_capacity(cycles.len());
    let mut total = Sum::new();
    let mut moment = [Sum::new(), Sum::new(), Sum::new()];
    let zero = [T::zero(), T::zero(), T::zero()];
    let origin = v.first().unwrap_or(&zero);
    for c in cycles {
        stop.step()?;
        let a = &v[c[0] as usize];
        let ra = sub3(a, origin);
        let mut e = sub3(&v[c[1] as usize], a);
        let mut n = [Sum::new(), Sum::new(), Sum::new()];
        for &q in &c[2..] {
            stop.exact(T::TREE)?;
            let g = sub3(&v[q as usize], a);
            let x = cross(&e, &g);
            if measures && (flat.is_some() || c[0] != 0) {
                let w = match flat {
                    Some(k) => x[k].clone(),
                    None => x[0].mul(&ra[0]).add(&x[1].mul(&ra[1])).add(&x[2].mul(&ra[2])),
                };
                for (k, m) in moment.iter_mut().enumerate() {
                    // the sum of the three corners, from vertex 0
                    let s = ra[k].add(&ra[k]).add(&ra[k]).add(&e[k]).add(&g[k]);
                    m.push(w.mul(&s), stop)?;
                }
                total.push(w, stop)?;
            }
            for (y, x) in n.iter_mut().zip(x) {
                y.push(x, stop)?;
            }
            e = g;
        }
        let [x, y, z] = n;
        normals.push([x.total(stop)?, y.total(stop)?, z.total(stop)?]);
    }
    let [x, y, z] = moment;
    Ok(Terms { normals, total: total.total(stop)?, moment: [x.total(stop)?, y.total(stop)?, z.total(stop)?] })
}

/// x of a frame coordinate X (over W = 1).
fn back(fr: &Frame, x: &BigRational, k: usize) -> BigRational {
    let n = &(x.numer() * &fr.scale_num[k]) + &(&fr.shift_num[k] * x.denom());
    if fr.den == int(1) && x.is_integer() {
        return q_int(n);
    }
    ratio(n, x.denom() * &fr.den)
}

/// n/4 for an integer n, in lowest terms.
fn quarter(n: BigInt) -> BigRational {
    match n.trailing_zeros() {
        None => q_int(n),
        Some(0) => BigRational::new_raw(n, int(4)),
        Some(1) => BigRational::new_raw(n >> 1u32, int(2)),
        Some(_) => q_int(n >> 2u32),
    }
}

struct Metric<'a, 'b> {
    fr: &'a Frame<'b>,
    /// scale_num[j] scale_num[k] for the entry i of a cross product
    pair: [BigInt; 3],
    den2: BigInt,
    unit: bool,
}

impl<'a, 'b> Metric<'a, 'b> {
    fn new(fr: &'a Frame<'b>) -> Self {
        let p = &fr.scale_num;
        let one = int(1);
        Metric {
            fr,
            pair: [&p[1] * &p[2], &p[2] * &p[0], &p[0] * &p[1]],
            den2: &fr.den * &fr.den,
            unit: fr.den == one && p.iter().all(|x| *x == one),
        }
    }

    /// The primitive normal and the squared area, from twice the vector area in frame coordinates.
    /// `long`: ask for a stop between the operations.
    fn facet3(&self, n: &[BigRational; 3], long: bool, stop: &mut Stop) -> Result<(Vec<BigInt>, BigRational), HullError> {
        // over a common denominator, in input coordinates
        let mut l = int(1);
        for x in n.iter().filter(|x| !x.is_integer()) {
            stop.exact(long)?;
            l = &l * &(x.denom() / &gcd(&l, x.denom()));
        }
        let mut g: [BigInt; 3] = [int(0), int(0), int(0)];
        for k in 0..3 {
            stop.exact(long)?;
            g[k] = n[k].numer() * &self.pair[k];
            if l != int(1) {
                g[k] = &g[k] * &(&l / n[k].denom());
            }
        }
        stop.exact(long)?;
        let sq = &(&(&g[0] * &g[0]) + &(&g[1] * &g[1])) + &(&g[2] * &g[2]);
        stop.exact(long)?;
        let d = &l * &self.den2;
        let area = if d == int(1) { quarter(sq) } else { ratio(sq, &(&d * &d) * &int(4)) };
        stop.exact(long)?;
        let c = gcd3(&g);
        stop.exact(long)?;
        let a = if c == int(1) || is_zero(&c) { g.to_vec() } else { g.iter().map(|x| x / &c).collect() };
        Ok((a, area))
    }

    fn offset(&self, a: &[BigInt], p: u32) -> BigRational {
        if !self.fr.integral() {
            let mut s = q_int(int(0));
            for (k, x) in a.iter().enumerate() {
                s = s.add(&q_int(x.clone()).mul(&self.fr.coord(p, k)));
            }
            return s;
        }
        let h = self.fr.hom(p);
        let mut s = int(0);
        for (k, x) in a.iter().enumerate() {
            s += x * &(&(&h[k] * &self.fr.scale_num[k]) + &self.fr.shift_num[k]);
        }
        if self.fr.den == int(1) {
            q_int(s)
        } else {
            ratio(s, self.fr.den.clone())
        }
    }
}

/// Facets from the vector areas.
fn facets3<T: Ring>(m: &Metric, raw: &mut Raw, t: &Terms<T>, stop: &mut Stop) -> Result<Vec<Facet>, HullError> {
    let mut out = Vec::with_capacity(raw.cycles.len());
    for (i, n) in t.normals.iter().enumerate() {
        let cycle = std::mem::take(&mut raw.cycles[i]);
        let (normal, area_squared) = m.facet3(&[n[0].to_q(), n[1].to_q(), n[2].to_q()], T::TREE, stop)?;
        let offset = m.offset(&normal, raw.vertices[cycle[0] as usize]);
        stop.exact(T::TREE)?;
        out.push(Facet { cycle, normal, offset, area: sqrt_f64(&area_squared), area_squared });
    }
    Ok(out)
}

/// The same for small integers with scale 1: |entries| < 2^61 (see `assemble`).
fn facets3_small(m: &Metric, raw: &mut Raw, t: &Terms<i128>, stop: &mut Stop) -> Result<Vec<Facet>, HullError> {
    let mut out = Vec::with_capacity(raw.cycles.len());
    for (i, n) in t.normals.iter().enumerate() {
        stop.step()?;
        let cycle = std::mem::take(&mut raw.cycles[i]);
        let g = gcd_u128(gcd_u128(n[0].unsigned_abs(), n[1].unsigned_abs()), n[2].unsigned_abs()).max(1) as i128;
        let area_squared = quarter(BigInt::from(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]));
        let normal: Vec<BigInt> = n.iter().map(|x| BigInt::from(x / g)).collect();
        let offset = m.offset(&normal, raw.vertices[cycle[0] as usize]);
        out.push(Facet { cycle, normal, offset, area: sqrt_f64(&area_squared), area_squared });
    }
    Ok(out)
}

struct Out {
    facets: Vec<Facet>,
    normal: Option<Vec<BigInt>>,
    measures: Option<Measures>,
}

/// Everything for rank 2 and 3 that needs the areas.
fn metric<T: Ring>(
    fr: &Frame,
    rank: i32,
    raw: &mut Raw,
    v: Vec<[T; 3]>,
    options: &Options,
    make: fn(&Metric, &mut Raw, &Terms<T>, &mut Stop) -> Result<Vec<Facet>, HullError>,
    stop: &mut Stop,
) -> Result<Out, HullError> {
    let m = Metric::new(fr);
    // the axis whose projection gives the weights of a flat hull
    let flat = if rank == 3 {
        None
    } else {
        let [a, b, c] = [raw.cycles[0][0], raw.cycles[0][1], raw.cycles[0][2]].map(|x| raw.vertices[x as usize]);
        Some(if fr.dim == 2 {
            2
        } else if fr.orient2(a, b, c, 1, 2) != 0 {
            0
        } else if fr.orient2(a, b, c, 2, 0) != 0 {
            1
        } else {
            2
        })
    };
    let t = terms(&v, &raw.cycles, flat, options.measures || rank == 2, stop)?;
    let facets = make(&m, raw, &t, stop)?;
    let measures = if options.measures {
        stop.now()?;
        let total = t.total.to_q();
        let corners = if rank == 3 { 4 } else { 3 };
        let below = total.mul(&q_int(int(corners)));
        let mut centroid = Vec::with_capacity(fr.dim);
        for k in 0..fr.dim {
            stop.now()?;
            let x = &t.moment[k].to_q() / &below;
            stop.now()?;
            let x = v[0][k].to_q().add(&x);
            centroid.push(if fr.integral() { back(fr, &x, k) } else { x });
        }
        stop.now()?;
        let (volume, measure_squared) = if rank == 3 {
            let s = &(&fr.scale_num[0] * &fr.scale_num[1]) * &fr.scale_num[2];
            let v = total.mul(&BigRational::new(s, &(&m.den2 * &fr.den) * &int(6)));
            stop.now()?;
            let sq = square(&v);
            (v, sq)
        } else if fr.dim == 2 {
            let v = total.mul(&BigRational::new(m.pair[2].clone(), &m.den2 * &int(2)));
            stop.now()?;
            let sq = square(&v);
            (v, sq)
        } else {
            (q_int(int(0)), facets[0].area_squared.clone())
        };
        Some(finish(volume, measure_squared, centroid, rank as usize == fr.dim, stop)?)
    } else {
        None
    };
    if rank == 3 {
        return Ok(Out { facets, normal: None, measures });
    }
    let mut facets = facets;
    let normal = facets.pop().map(|f| {
        raw.cycles[0] = f.cycle;
        f.normal
    });
    Ok(Out { facets: vec![], normal, measures })
}

/// x^2, in lowest terms as x is.
fn square(x: &BigRational) -> BigRational {
    BigRational::new_raw(x.numer() * x.numer(), x.denom() * x.denom())
}

fn finish(
    volume: BigRational,
    measure_squared: BigRational,
    centroid: Vec<BigRational>,
    full: bool,
    stop: &mut Stop,
) -> Result<Measures, HullError> {
    stop.now()?;
    let volume_f64 = to_f64(&volume);
    stop.now()?;
    let measure_f64 = if full { volume_f64 } else { sqrt_f64(&measure_squared) };
    let mut centroid_f64 = Vec::with_capacity(centroid.len());
    for x in &centroid {
        stop.now()?;
        centroid_f64.push(to_f64(x));
    }
    stop.now()?;
    Ok(Measures { volume_f64, measure_f64, centroid_f64, volume, measure_squared, centroid })
}

/// The edges of a polygon in the plane as facets.
fn facets2(fr: &Frame, raw: &Raw, cycle: &[u32], stop: &mut Stop) -> Result<Vec<Facet>, HullError> {
    let m = Metric::new(fr);
    let mut out = Vec::with_capacity(cycle.len());
    for (i, &u) in cycle.iter().enumerate() {
        stop.step()?;
        let v = cycle[(i + 1) % cycle.len()];
        let (p, q) = (raw.vertices[u as usize], raw.vertices[v as usize]);
        // the outward normal (dy, -dx) = g / d
        let (g, d) = if fr.integral() {
            let (a, b) = (fr.hom(p), fr.hom(q));
            let e = |k: usize| &(&b[k] - &a[k]) * &fr.scale_num[k];
            ([e(1), -e(0)], fr.den.clone())
        } else {
            let e = |k: usize| fr.coord(q, k).sub(&fr.coord(p, k));
            let (x, y) = (e(0), e(1));
            ([y.numer() * x.denom(), -(x.numer() * y.denom())], x.denom() * y.denom())
        };
        let c = gcd(&g[0], &g[1]);
        let sq = &(&g[0] * &g[0]) + &(&g[1] * &g[1]);
        let normal: Vec<BigInt> = if is_zero(&c) { g.to_vec() } else { g.iter().map(|x| x / &c).collect() };
        let area_squared = if m.unit && fr.integral() { q_int(sq) } else { ratio(sq, &d * &d) };
        let offset = m.offset(&normal, p);
        out.push(Facet { cycle: vec![u, v], normal, offset, area: sqrt_f64(&area_squared), area_squared });
    }
    Ok(out)
}

pub fn assemble(fr: &Frame, rank: i32, mut raw: Raw, options: &Options, stop: &mut Stop) -> Result<Hull, HullError> {
    let dim = fr.dim;
    let nv = raw.vertices.len();
    let zero = || q_int(int(0));
    let mut edges: Vec<Edge> = Vec::new();
    // combinatorics first: `metric` takes the cycles
    if rank == 1 {
        edges.push(Edge { vertices: [0, 1], facets: None });
    } else if rank == 2 {
        let c = &raw.cycles[0];
        for (i, &u) in c.iter().enumerate() {
            stop.step()?;
            let v = c[(i + 1) % c.len()];
            edges.push(Edge { vertices: [u.min(v), u.max(v)], facets: None });
        }
        sort(&mut edges, stop, |a, b| a.vertices.cmp(&b.vertices))?;
    } else if rank == 3 {
        edges.reserve_exact((3 * nv).saturating_sub(6));
        let mut half: Vec<(u64, u32)> = Vec::with_capacity(6 * nv);
        for (f, c) in raw.cycles.iter().enumerate() {
            for (i, &u) in c.iter().enumerate() {
                stop.step()?;
                let v = c[(i + 1) % c.len()];
                half.push(((u.min(v) as u64) << 32 | u.max(v) as u64, (f as u32) << 1 | (u > v) as u32));
            }
        }
        // by edge, direction u -> v first
        sort(&mut half, stop, |x, y| (x.0, x.1 & 1).cmp(&(y.0, y.1 & 1)))?;
        for h in half.chunks(2) {
            stop.step()?;
            match h {
                [a, b] if a.0 == b.0 && a.1 & 1 == 0 && b.1 & 1 == 1 => edges
                    .push(Edge { vertices: [(a.0 >> 32) as u32, a.0 as u32], facets: Some([a.1 >> 1, b.1 >> 1]) }),
                _ => return Err(HullError::Internal("edge")),
            }
        }
        if nv + raw.cycles.len() != edges.len() + 2 {
            return Err(HullError::Internal("Euler"));
        }
    }
    let nv64 = nv as u64;
    let f_vector = match rank {
        -1 => vec![1],
        0 => vec![1, 1],
        1 => vec![1, 2, 1],
        2 => vec![1, nv64, nv64, 1],
        _ => vec![1, nv64, edges.len() as u64, raw.cycles.len() as u64, 1],
    };
    stop.now()?;
    let lattice = if options.lattice { Some(lattice(rank, nv, &edges, &raw, stop)?) } else { None };
    let boundary = if options.boundary { Some(boundary(fr, &raw, &edges, stop)?) } else { None };

    let mut vertices = Vec::with_capacity(nv);
    for &p in &raw.vertices {
        stop.step()?;
        vertices.push(fr.rep[p as usize] as usize);
    }
    let mut hull = Hull {
        dim,
        rank,
        vertices,
        cycle: vec![],
        normal: None,
        facets: vec![],
        edges,
        f_vector,
        lattice,
        equations: vec![],
        measures: None,
        boundary,
    };
    let point = |p: u32| -> Vec<BigRational> { (0..dim).map(|k| fr.coord(p, k)).collect() };
    if rank < 2 {
        let pts: Vec<Vec<BigRational>> = raw.vertices.iter().map(|&p| point(p)).collect();
        let half = BigRational::new(int(1), int(2));
        let mut rows: Vec<Vec<BigRational>> = Vec::new();
        let (sq, centroid) = match pts.as_slice() {
            [a, b] => {
                let d: Vec<BigRational> = a.iter().zip(b).map(|(x, y)| y.sub(x)).collect();
                // a pivot of the direction gives a basis of its orthogonal space
                let p = d.iter().position(|x| sgn(x.numer()) != 0).unwrap_or(0);
                for j in (0..dim).filter(|&j| j != p) {
                    let mut r = vec![zero(); dim + 1];
                    r[j] = d[p].clone();
                    r[p] = -d[j].clone();
                    r[dim] = r[j].mul(&a[j]).add(&r[p].mul(&a[p]));
                    rows.push(r);
                }
                let sq = d.iter().fold(zero(), |s, x| s.add(&x.mul(x)));
                (sq, a.iter().zip(b).map(|(x, y)| x.add(y).mul(&half)).collect())
            }
            [a] => {
                for j in 0..dim {
                    let mut r = vec![zero(); dim + 1];
                    r[j] = q_int(int(1));
                    r[dim] = a[j].clone();
                    rows.push(r);
                }
                (q_int(int(1)), a.clone())
            }
            _ => {
                let mut r = vec![zero(); dim + 1];
                r[dim] = q_int(int(1));
                rows.push(r);
                (zero(), vec![])
            }
        };
        hull.equations = rref(rows);
        if options.measures {
            hull.measures = Some(finish(zero(), sq, centroid, false, stop)?);
        }
        return Ok(hull);
    }

    let out = if let (Some(g), true) = (&fr.grid, fr.kbits <= 30) {
        // From vertex 0 all entries are below 2^30 in absolute value.  The triangles of a fan have the same
        // orientation, so each entry of a sum of vector areas is at most twice an area in a square of side 2^30:
        // below 2^61, and the squares add up to less than 2^124.  The cones from vertex 0 have volume >= 0, so
        // `total` <= 6 2^90 and every partial sum of `moment` is at most 3 2^30 times that, below 2^125.
        let o = g[raw.vertices[0] as usize];
        let mut v: Vec<[i128; 3]> = Vec::with_capacity(nv);
        for &p in &raw.vertices {
            stop.step()?;
            let x = g[p as usize];
            v.push([x[0] as i128 - o[0] as i128, x[1] as i128 - o[1] as i128, x[2] as i128 - o[2] as i128]);
        }
        let unit = fr.den == int(1) && fr.scale_num.iter().all(|x| *x == int(1));
        let make = if unit { facets3_small } else { facets3::<i128> };
        let mut out = metric(fr, rank, &mut raw, v, options, make, stop)?;
        if let Some(m) = &mut out.measures {
            // `metric` took vertex 0 for the origin
            for (k, x) in m.centroid.iter_mut().enumerate() {
                *x = x.add(&BigRational::new(&int(o[k]) * &fr.scale_num[k], fr.den.clone()));
            }
            m.centroid_f64 = m.centroid.iter().map(to_f64).collect();
        }
        out
    } else if fr.integral() {
        let mut v: Vec<[BigInt; 3]> = Vec::with_capacity(nv);
        for &p in &raw.vertices {
            stop.step()?;
            let [x, y, z, _] = fr.hom(p);
            v.push([x, y, z]);
        }
        metric(fr, rank, &mut raw, v, options, facets3, stop)?
    } else {
        let mut v: Vec<[BigRational; 3]> = Vec::with_capacity(nv);
        for &p in &raw.vertices {
            stop.step()?;
            let c = |k: usize| if k < dim { fr.coord(p, k) } else { zero() };
            v.push([c(0), c(1), c(2)]);
        }
        metric(fr, rank, &mut raw, v, options, facets3, stop)?
    };
    hull.measures = out.measures;
    hull.facets = out.facets;
    if rank == 2 {
        let cycle = std::mem::take(&mut raw.cycles[0]);
        if dim == 2 {
            hull.facets = facets2(fr, &raw, &cycle, stop)?;
        } else if let Some(n) = out.normal {
            let p = point(raw.vertices[0]);
            let mut r: Vec<BigRational> = n.iter().map(|x| q_int(x.clone())).collect();
            r.push(n.iter().zip(&p).fold(zero(), |s, (a, x)| s.add(&q_int(a.clone()).mul(x))));
            hull.equations = rref(vec![r]);
            hull.normal = Some(n);
        }
        hull.cycle = cycle;
    }
    Ok(hull)
}

fn lattice(rank: i32, nv: usize, edges: &[Edge], raw: &Raw, stop: &mut Stop) -> Result<Lattice, HullError> {
    let nvu = nv as u32;
    let mut levels: Vec<Vec<Vec<u32>>> = vec![vec![vec![]]];
    let mut covers: Vec<Vec<[u32; 2]>> = Vec::new();
    if rank >= 0 {
        let (mut l, mut c) = (Vec::with_capacity(nv), Vec::with_capacity(nv));
        for i in 0..nvu {
            stop.step()?;
            l.push(vec![i]);
            c.push([0, i]);
        }
        levels.push(l);
        covers.push(c);
    }
    if rank >= 1 {
        let (mut l, mut c) = (Vec::with_capacity(edges.len()), Vec::with_capacity(2 * edges.len()));
        for (i, e) in edges.iter().enumerate() {
            stop.step()?;
            l.push(e.vertices.to_vec());
            c.extend(e.vertices.map(|v| [v, i as u32]));
        }
        sort(&mut c, stop, |a, b| a.cmp(b))?;
        levels.push(l);
        covers.push(c);
    }
    if rank == 3 {
        let mut l = Vec::with_capacity(raw.cycles.len());
        for c in &raw.cycles {
            stop.steps(c.len().min(STEPS))?;
            let mut c = c.clone();
            c.sort_unstable();
            l.push(c);
        }
        let mut c = Vec::with_capacity(2 * edges.len());
        for (i, e) in edges.iter().enumerate() {
            stop.step()?;
            let [f, g] = e.facets.unwrap_or([0, 0]);
            c.extend([[i as u32, f.min(g)], [i as u32, f.max(g)]]);
        }
        levels.push(l);
        covers.push(c);
    }
    if rank >= 2 {
        let last = levels.last().map_or(0, |l| l.len() as u32);
        let mut c = Vec::with_capacity(last as usize);
        for i in 0..last {
            stop.step()?;
            c.push([i, 0]);
        }
        levels.push(vec![(0..nvu).collect()]);
        covers.push(c);
    }
    Ok(Lattice { levels, covers })
}

fn boundary(fr: &Frame, raw: &Raw, edges: &[Edge], stop: &mut Stop) -> Result<Vec<BoundaryPoint>, HullError> {
    const NO: (u32, u32) = (u32::MAX, 0);
    let mut face = vec![NO; if fr.copies.is_empty() { 0 } else { fr.len() }];
    let mut out = Vec::new();
    for (p, at) in &raw.rest {
        stop.step()?;
        let (dim, idx) = match *at {
            At::Facet(f) => (2, f),
            At::Edge(u, v) => match edges.binary_search_by_key(&[u, v], |e| e.vertices) {
                Ok(e) => (1, e as u32),
                Err(_) => return Err(HullError::Internal("edge of a point")),
            },
        };
        if let Some(x) = face.get_mut(*p as usize) {
            *x = (dim, idx);
        }
        out.push(BoundaryPoint { index: fr.rep[*p as usize] as usize, dim, face: idx });
    }
    if !fr.copies.is_empty() {
        for (i, &p) in raw.vertices.iter().enumerate() {
            stop.step()?;
            face[p as usize] = (0, i as u32);
        }
        for &(id, p) in &fr.copies {
            stop.step()?;
            let (dim, idx) = face[p as usize];
            if dim != NO.0 {
                out.push(BoundaryPoint { index: id as usize, dim, face: idx });
            }
        }
    }
    sort(&mut out, stop, |a, b| a.index.cmp(&b.index))?;
    Ok(out)
}
