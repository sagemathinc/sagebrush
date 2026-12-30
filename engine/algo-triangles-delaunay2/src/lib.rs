//! Planar Delaunay triangulation with exact decisions, a canonical tie rule, point location, nearest sites and
//! correctly rounded circumcentres. SPEC.md has the definitions and proofs.

mod insert;
mod exact;
mod predicates;
mod query;

pub use exact::Coord;
pub use query::{Centre, Path, Triangulation};

use insert::{order, push, reserve, sort, Builder, Site, Ticker, NONE};
use predicates::orient;

/// Largest number of input points: with fewer than 2n triangles, 4 times a triangle's number fits in 32 bits.
pub const MAX_POINTS: usize = (1 << 29) - 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Error {
    /// NaN or infinity in the point (or query) with this index.
    NotFinite(usize),
    TooManyPoints,
    OutOfMemory,
    Cancelled,
    /// A state that the proofs exclude.
    Internal,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::NotFinite(i) => write!(f, "point or query {i} has a coordinate that is not finite"),
            Error::TooManyPoints => write!(f, "more than {MAX_POINTS} points"),
            Error::OutOfMemory => f.write_str("out of memory"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Internal => f.write_str("internal error in the Delaunay triangulation"),
        }
    }
}
impl std::error::Error for Error {}

#[derive(Debug, Clone)]
pub struct Delaunay<C> {
    /// For every point the smallest index of an equal point.
    pub kept: Vec<u32>,
    pub shape: Shape<C>,
}

#[derive(Debug, Clone)]
pub enum Shape<C> {
    /// Fewer than 3 distinct points, or all collinear.
    Path(Path<C>),
    Triangulation(Triangulation<C>),
}

/// Triangulate. `cancel` is asked regularly; `true` stops with [`Error::Cancelled`].
pub fn delaunay<C: Coord>(points: &[[C; 2]], cancel: &mut dyn FnMut() -> bool) -> Result<Delaunay<C>, Error> {
    fits(points.len())?;
    let mut ticker = Ticker::new(cancel);
    let mut sites: Vec<Site<C>> = reserve(points.len())?;
    let mut safe = true;
    for (i, &p) in points.iter().enumerate() {
        ticker.tick()?;
        if !(p[0].finite() && p[1].finite()) {
            return Err(Error::NotFinite(i));
        }
        safe &= p[0].moderate() && p[1].moderate();
        sites.push(Site { p, id: i as u32 });
    }
    sort(&mut sites, &|a: &Site<C>, b: &Site<C>| order(&a.p, &b.p, 0).then(a.id.cmp(&b.id)), &mut ticker)?;
    let mut kept = reserve(points.len())?;
    kept.resize(points.len(), 0u32);
    let mut n = 0;
    for i in 0..sites.len() {
        ticker.tick()?;
        let s = sites[i];
        if n > 0 && order(&sites[n - 1].p, &s.p, 0).is_eq() {
            kept[s.id as usize] = sites[n - 1].id;
        } else {
            kept[s.id as usize] = s.id;
            sites[n] = s;
            n += 1;
        }
    }
    sites.truncate(n);

    let mut flat = true;
    for i in 2..n {
        ticker.tick()?;
        if orient(sites[0].p, sites[1].p, sites[i].p, safe) != 0 {
            flat = false;
            break;
        }
    }
    if flat {
        let mut order = reserve(n)?;
        let mut line = reserve(n)?;
        for s in &sites {
            order.push(s.id);
            line.push(s.p);
        }
        return Ok(Delaunay { kept, shape: Shape::Path(Path { order, line, safe }) });
    }

    let mut b = Builder::new(sites, safe, &mut ticker)?;
    let start = b.run()?;
    let raw = extract(&mut b, start)?;
    let (sites, splits) = b.finish();
    let t = Triangulation::assemble(points, sites, splits, raw, safe, &mut ticker)?;
    Ok(Delaunay { kept, shape: Shape::Triangulation(t) })
}

fn fits(points: usize) -> Result<(), Error> {
    if points > MAX_POINTS {
        return Err(Error::TooManyPoints);
    }
    Ok(())
}

/// Triangles with positions in `sites` as vertices, not yet sorted.
struct Raw {
    triangles: Vec<[u32; 3]>,
    neighbours: Vec<[i32; 3]>,
    cells: Vec<u32>,
    hull: Vec<u32>,
}

fn extract<C: Coord>(b: &mut Builder<C>, start: u32) -> Result<Raw, Error> {
    const OUTER: u32 = NONE - 1;
    let slots = b.edge_slots();
    // side[e]: triangle * 4 + slot of the triangle on the left of e
    let mut side: Vec<u32> = reserve(slots)?;
    side.resize(slots, NONE);
    let mut hull = Vec::new();
    let mut e = start;
    loop {
        b.tick()?;
        side[(e ^ 1) as usize] = OUTER;
        push(&mut hull, b.org(e))?;
        e = b.onext(e ^ 1);
        if e == start {
            break;
        }
        if hull.len() > slots {
            return Err(Error::Internal);
        }
    }
    // Interior edges with four cocircular points: find all, then remove them. What is left are the cells.
    let mut ties = Vec::new();
    for e in (0..slots as u32).step_by(2) {
        b.tick()?;
        if b.is_live(e) && side[e as usize] == NONE && side[(e ^ 1) as usize] == NONE {
            let (l, r) = (b.dest(b.lnext(e)), b.dest(b.oprev(e)));
            if b.circle(b.org(e), b.dest(e), l, r) == 0 {
                push(&mut ties, e)?;
            }
        }
    }
    for &e in &ties {
        b.tick()?;
        b.delete(e)?;
    }
    let count = 2 * b.sites.len() - 2 - hull.len();
    let mut triangles: Vec<[u32; 3]> = reserve(count)?;
    let mut neighbours: Vec<[i32; 3]> = reserve(count)?;
    let mut cells = reserve(count)?;
    let mut cell = 0;
    let mut face: Vec<u32> = Vec::new();
    for e in 0..slots as u32 {
        b.tick()?;
        if !b.is_live(e) || side[e as usize] != NONE {
            continue;
        }
        face.clear();
        let mut f = e;
        let mut low = 0;
        loop {
            b.tick()?;
            if order(&b.at(b.org(f)), &b.at(b.org(face.get(low).copied().unwrap_or(f))), 0).is_lt() {
                low = face.len();
            }
            push(&mut face, f)?;
            f = b.lnext(f);
            if f == e {
                break;
            }
            if face.len() > slots {
                return Err(Error::Internal);
            }
        }
        let k = face.len();
        if k < 3 || triangles.len() + (k - 2) > count {
            return Err(Error::Internal);
        }
        face.rotate_left(low);
        let first = triangles.len() as u32;
        side[face[0] as usize] = first * 4 + 2;
        side[face[k - 1] as usize] = (first + k as u32 - 3) * 4 + 1;
        for i in 1..k - 1 {
            b.tick()?;
            let t = triangles.len() as u32;
            triangles.push([b.org(face[0]), b.org(face[i]), b.org(face[i + 1])]);
            side[face[i] as usize] = t * 4;
            // across (v0, v[i+1]) and (v0, v[i]); the outer two are set below
            neighbours.push([-1, t as i32 + 1, t as i32 - 1]);
            cells.push(cell);
        }
        cell += 1;
    }
    if triangles.len() != count {
        return Err(Error::Internal);
    }
    for e in 0..slots {
        b.tick()?;
        let s = side[e];
        if s < OUTER {
            let r = side[e ^ 1];
            neighbours[(s / 4) as usize][(s % 4) as usize] = if r < OUTER { (r / 4) as i32 } else { -1 };
        }
    }
    Ok(Raw { triangles, neighbours, cells, hull })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_most_points() {
        assert_eq!((fits(MAX_POINTS), fits(MAX_POINTS + 1)), (Ok(()), Err(Error::TooManyPoints)));
        // the numbers that `extract` makes of triangles and slots stay below its two marks
        assert!((2 * MAX_POINTS as u64) * 4 + 3 < (NONE - 1) as u64 && 6 * MAX_POINTS as u64 <= (NONE - 1) as u64);
    }
}
