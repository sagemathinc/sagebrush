//! Polygons with holes: the ring edges are the constraints, everything outside is dropped.

use crate::pred::{Coord, Pt};
use crate::{export, read_constraints, sort_points, Constraints, Error, Stats, Stop, Ticker, NONE};

/// The constrained Delaunay triangulation of a polygon with holes.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PolygonTriangulation {
    /// Indices count the points through all rings in order. Counterclockwise, smallest index first, sorted.
    pub triangles: Vec<[u32; 3]>,
    /// The triangle over the side opposite to corner k, or `NONE` if that side is a ring edge.
    pub neighbours: Vec<[u32; 3]>,
    /// For each point, the smallest index of an equal point (they differ for repeated points only).
    pub vertex_of: Vec<u32>,
    /// Number of distinct vertices.
    pub vertices: usize,
    pub stats: Stats,
}

/// `rings[0]` is the outer ring, the others are holes.
pub fn triangulate_polygon(rings: &[&[[f64; 2]]], cancel: &dyn Fn() -> bool) -> Result<PolygonTriangulation, Error> {
    polygon(rings, cancel)
}

/// The same for integer points; exact over the whole range of i64.
pub fn triangulate_polygon_i64(rings: &[&[[i64; 2]]], cancel: &dyn Fn() -> bool) -> Result<PolygonTriangulation, Error> {
    polygon(rings, cancel)
}

fn polygon<C: Coord>(rings: &[&[Pt<C>]], cancel: &dyn Fn() -> bool) -> Result<PolygonTriangulation, Error> {
    if rings.is_empty() {
        return Err(Error::NoRings);
    }
    crate::countable(rings.iter().try_fold(rings.len(), |s, r| s.checked_add(r.len())).unwrap_or(usize::MAX), 0)?;
    let tick = &mut Ticker::new(cancel);
    tick.tick()?;
    let points: Vec<Pt<C>> = rings.iter().flat_map(|r| r.iter().copied()).collect();
    let sorted = sort_points(&points, tick)?;
    // edges between consecutive different points; `first` holds the first point of each merged group
    let mut edges = Vec::with_capacity(points.len());
    let mut owner = vec![NONE; sorted.pts.len()]; // vertex -> ring
    let mut named = vec![NONE; sorted.pts.len()]; // vertex -> the point that brought it in
    let mut touch = None;
    let mut start = 0;
    let mut kept: Vec<usize> = Vec::new();
    for (ring, r) in rings.iter().enumerate() {
        kept.clear();
        tick.tick()?;
        for i in start..start + r.len() {
            tick.tick()?;
            if kept.last().is_none_or(|&j| sorted.rank[i] != sorted.rank[j]) {
                kept.push(i);
            }
        }
        while kept.len() > 1 && sorted.rank[kept[0]] == sorted.rank[kept[kept.len() - 1]] {
            kept.pop();
        }
        // three distinct vertices are needed; a, b, a, b has only two
        let (a, b) = (kept.first().map(|&i| sorted.rank[i]), kept.get(1).map(|&i| sorted.rank[i]));
        if !kept.iter().any(|&i| Some(sorted.rank[i]) != a && Some(sorted.rank[i]) != b) {
            return Err(Error::RingTooShort { ring });
        }
        for (k, &i) in kept.iter().enumerate() {
            tick.tick()?;
            let v = sorted.rank[i] as usize;
            if owner[v] != NONE {
                touch = touch.or(Some(Error::RingsTouch { edge: named[v] as usize, point: i }));
            } else {
                owner[v] = ring as u32;
                named[v] = i as u32;
            }
            edges.push([i, kept[(k + 1) % kept.len()]]);
        }
        start += r.len();
    }
    if let Some(e) = touch {
        return Err(e);
    }
    let from = |c: usize| edges[c][0];
    let segs = read_constraints(&sorted.rank, &edges, tick)?;
    if sorted.collinear(tick)? {
        return Err(on_an_edge(&crate::collinear(&sorted, segs, tick)?.constraints, &edges, tick)?
            .unwrap_or(Error::Internal("a collinear ring does not touch itself")));
    }
    let built = crate::build(&points, &sorted, segs, tick).map_err(|e| match e {
        Error::Crossing { first, second, x, y } => Error::Crossing { first: from(first), second: from(second), x, y },
        e => e,
    })?;
    if let Some(e) = on_an_edge(&built.report, &edges, tick)? {
        return Err(e);
    }
    // Now the rings are simple and disjoint, so every marked edge has both ends on one ring and each region
    // is entered through a single ring.
    let mut mesh = built.mesh;
    mesh.fan_cells(tick)?;
    let (region, entry) = mesh.regions(tick)?;
    let ring_of = |h: u32| owner[mesh.org[h as usize] as usize] as usize;
    let mut within = vec![NONE; rings.len()]; // ring -> region around it
    let mut enclosed = vec![NONE; rings.len()]; // ring -> region inside it
    for (r, &(parent, h)) in entry.iter().enumerate().skip(1) {
        tick.tick()?;
        let ring = ring_of(h);
        within[ring] = parent;
        enclosed[ring] = r as u32;
    }
    let body = enclosed[0];
    for (ring, &w) in within.iter().enumerate().skip(1) {
        tick.tick()?;
        if w == NONE {
            return Err(Error::Internal("a ring encloses no region"));
        }
        if w == body && within[0] == 0 {
            continue;
        }
        // the rings around this one, from the inside out
        let (mut in_outer, mut in_hole) = (false, false);
        let mut at = w;
        while at != 0 {
            tick.tick()?;
            let (parent, h) = entry[at as usize];
            if ring_of(h) == 0 {
                in_outer = true;
            } else {
                in_hole = true;
            }
            at = parent;
        }
        if !in_outer {
            return Err(Error::HoleOutside { ring });
        }
        if in_hole {
            return Err(Error::HoleInHole { ring });
        }
    }
    if within[0] != 0 {
        // some hole surrounds the outer ring, so it is not inside it and was refused above
        return Err(Error::Internal("the outer ring is not outermost"));
    }
    let keep: Vec<bool> = region.iter().map(|&r| r == body).collect();
    let out = export(&mesh, &sorted.index, &keep, tick)?;
    if out.triangles.len() + 2 != sorted.pts.len() + 2 * (rings.len() - 1) {
        return Err(Error::Internal("wrong number of triangles in a polygon"));
    }
    Ok(PolygonTriangulation {
        triangles: out.triangles,
        neighbours: out.neighbours,
        vertex_of: sorted.vertex_of(tick)?,
        vertices: sorted.pts.len(),
        stats: built.stats,
    })
}

/// The first edge with a vertex strictly inside.
fn on_an_edge(report: &Constraints, edges: &[[usize; 2]], tick: &mut Ticker) -> Result<Option<Error>, Stop> {
    for (c, e) in edges.iter().enumerate() {
        tick.tick()?;
        if let Some(&v) = report.split_vertices(c).first() {
            return Ok(Some(Error::RingsTouch { edge: e[0], point: v as usize }));
        }
    }
    Ok(None)
}
