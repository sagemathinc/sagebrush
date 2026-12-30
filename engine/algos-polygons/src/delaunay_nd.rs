//! Delaunay triangulations, Voronoi diagrams and convex hulls in any dimension (engine/algo-polygons-delaunay-nd), for
//! lib/_packs/polygons_delaunay_nd.py.
//!
//! How many cells there are is known only afterwards, so the caller says how many a call may make, `need` counts with that,
//! and a call that finds it isn't enough returns TOO_MANY_CELLS, for the caller to ask again with more.

use algohost::*;
use delaunay_nd::{Delaunay, Error, Limits};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Stopped => STOPPED,
        Memory => MEMORY,
        Dimension => HOST,
        NonFinite(_) => own(0),
        Flat { .. } => own(1),
        TooManyCells => own(2),
        TooMany => own(3),
        Internal => own(4),
        Parts => own(5),
    }
}

// What the calls take, in bytes, by engine/algo-polygons-delaunay-nd/src: n points in d dimensions, k = d + 1, c cells at one time.
// A list that grows doubles its room: up to twice what is in it, and while it is moved the old one too.
const SMALL: f64 = 1048576.0;

/// The points, sorted and scaled (16 d), their numbers and those of repeated ones (12); at the start the same less the first point (8 d), or
/// the order of insertion (40).
fn points(n: f64, d: f64) -> f64 {
    n * (24.0 * d + 56.0) + SMALL
}
/// Cells of k corners while they are made: corners, neighbours, marks and planes (8 k + 4 + 8 (d + 1)), grown, and lists of the free, the
/// removed, the new cells and the border (20), grown; then, the planes gone, everything again in order.
fn made(c: f64, k: f64, d: f64) -> f64 {
    c * (2.0 * (8.0 * k + 4.0 + 8.0 * (d + 1.0)) + 8.0 * (d + 1.0) + 60.0)
}

/// The triangulation.  Array: the points, a row each.  Numbers: how many, their dimension, the most cells.  Results: all cells' corners, `u32::MAX`
/// at infinity, and the cells across from them; [how many cells are finite: the first ones]; rows [point, the first one at its
/// place] for repeated points.
pub const TRIANGULATE: Kernel = Kernel {
    name: "delaunay-nd",
    what: "The triangulation",
    need: |x, _| {
        let &[n, d, c] = x else { return Need::default() };
        let k = d + 1.0;
        Need { work: points(n, d) + made(c, k, d) + 8.0 * k * c, largest: (16.0 * k * c).max(24.0 * n).max(8.0 * d * n), results: 8.0 * k * c + 8.0 * n + 8.0 }
    },
    run: |call| {
        let [_, d, cells] = call.numbers()?;
        let (x, d) = (call.f64s(0)?, d as usize);
        let t = Delaunay::new(&x, d, &Limits { cells: cells as usize }, &stop).map_err(code)?;
        let [corners, across] = t.parts().map_err(code)?;
        let slots = corners.len() / (d + 1);
        call.give(Array::U32(corners), &[slots, d + 1])?;
        call.give(Array::U32(across), &[slots, d + 1])?;
        call.give_f64s(vec![t.len() as f64])?;
        call.give(Array::U32(t.repeated().as_flattened().to_vec()), &[t.repeated().len(), 2])
    },
};

/// Where points are in a triangulation.  Arrays: its points, and all its cells and those across, as `delaunay-nd` gives them; the points looked
/// for, a row each.  Numbers: the dimension, the tolerance outside, 1 for the barycentric coordinates.  Results: the cell of each, `u32::MAX` for
/// none, and the coordinates, d + 1 a row, NaN for no cell.
pub const LOCATE: Kernel = Kernel {
    name: "delaunay-nd-locate",
    what: "The search in the triangulation",
    need: |x, len| {
        let (&[d, _, w], &[values, cells, _, asked]) = (x, len) else { return Need::default() };
        let (n, m) = (values / d, asked / d);
        let weights = 8.0 * (d + 1.0) * m * w;
        Need {
            work: points(n, d) + 8.0 * n + 8.0 * cells + 48.0 * cells / (d + 1.0) + 24.0 * m + weights,
            largest: (4.0 * cells).max(8.0 * d * n).max(24.0 * n).max(8.0 * m).max(weights),
            results: 4.0 * m + weights,
        }
    },
    run: |call| {
        let [d, tol, weights] = call.numbers()?;
        let (x, corners, across, q, d) = (call.f64s(0)?, call.u32s(1)?, call.u32s(2)?, call.f64s(3)?, d as usize);
        let mut t = Delaunay::from_parts(&x, d, &corners, &across, &stop).map_err(code)?;
        drop((x, corners, across));
        let f = t.locate(&q, tol, weights != 0.0, &stop).map_err(code)?;
        let m = f.cells.len();
        call.give(Array::U32(f.cells), &[m])?;
        call.give(Array::F64(f.weights), &[if weights != 0.0 { m } else { 0 }, d + 1])
    },
};

/// The Voronoi diagram.  Array: the points.  Numbers: how many, their dimension, the most cells, 1 to join vertices that rounding can keep
/// apart (SPEC.md, section 6).  Results: the vertices; for each ridge its two points; the starts of the ridges' vertices, and these, `u32::MAX` at infinity; the starts of
/// the points' regions, and their vertices; rows [point, the one whose region it shares] for points at the same place, or with `join` there but for rounding.
pub const VORONOI: Kernel = Kernel {
    name: "delaunay-nd-voronoi",
    what: "The Voronoi diagram",
    need: |x, _| {
        let &[n, d, c, _] = x else { return Need::default() };
        let k = d + 1.0;
        // For each cell: centres and marks (8 (d + 3) + 30), vertices (8 d), corners of classes both ways, sorted (32 k); its edges, d k / 2, in a list
        // (16) that is sorted into another, and what is found around them: vertices (4), ridges (16, one for d edges or more), both grown and copied.
        let diagram = c * (16.0 * d + 54.0 + 32.0 * k + d * k / 2.0 * 48.0 + k / 2.0 * 80.0);
        let results = c * (8.0 * d + d * k / 2.0 * 4.0 + 12.0 * k / 2.0 + 4.0 * k) + 12.0 * n;
        Need {
            // (the triangulation is made a second time if points are one but for rounding;
            // and the units of rounding, 8 d, twice then, with a column beside them)
            work: 2.0 * points(n, d) + 16.0 * d * n + 48.0 * n + 8.0 * k * c + made(c, k, d).max(16.0 * k * c + 8.0 * c + diagram),
            largest: (8.0 * k * d * c).max(16.0 * k * c).max(8.0 * (d + 3.0) * c).max(24.0 * n).max(8.0 * d * n),
            results,
        }
    },
    run: |call| {
        let [_, d, cells, join] = call.numbers()?;
        let (x, d) = (call.f64s(0)?, d as usize);
        let mut t = Delaunay::new(&x, d, &Limits { cells: cells as usize }, &stop).map_err(code)?;
        let v = t.voronoi(join != 0.0, &stop).map_err(code)?;
        let same = v.same.len();
        let (vertices, ridges, ends, regions, corners) = (v.vertices.len() / d, v.ridge_points.len(), v.ridge_vertices.len(), v.region_starts.len(), v.region_vertices.len());
        call.give(Array::F64(v.vertices), &[vertices, d])?;
        call.give(Array::U32(v.ridge_points.into_flattened()), &[ridges, 2])?;
        call.give(Array::U32(v.ridge_starts), &[ridges + 1])?;
        call.give(Array::U32(v.ridge_vertices), &[ends])?;
        call.give(Array::U32(v.region_starts), &[regions])?;
        call.give(Array::U32(v.region_vertices), &[corners])?;
        call.give(Array::U32(v.same.into_flattened()), &[same, 2])
    },
};

/// The convex hull.  Array: the points.  Numbers: how many, their dimension, the most facets, 1 for the points on the boundary.  Results: the vertices;
/// the facets' corners; the facets across from them; for each the outer normal and the offset; [volume, area]; rows [point, facet] for points on the
/// boundary that are no vertices.
pub const HULL: Kernel = Kernel {
    name: "delaunay-nd-hull",
    what: "The convex hull",
    need: |x, _| {
        let &[n, d, c, _] = x else { return Need::default() };
        // (twice the points: those of the hull again; for each point its place in a list and modulo a prime; for each facet the list of points outside,
        // 24, grown; the corners in doubt with their facets, grown)
        Need {
            work: 2.0 * points(n, d) + n * (4.0 * d + 20.0) + made(c, d, d) + c * (72.0 + 24.0 * d + 12.0 * d + 8.0),
            largest: (16.0 * (d + 1.0) * c).max(24.0 * d * c).max(24.0 * n).max(8.0 * d * n),
            results: c * (16.0 * d + 8.0) + 12.0 * n + 16.0,
        }
    },
    run: |call| {
        let [_, d, facets, on] = call.numbers()?;
        let (x, d) = (call.f64s(0)?, d as usize);
        let h = delaunay_nd::hull(&x, d, on != 0.0, &Limits { cells: facets as usize }, &stop).map_err(code)?;
        let (n, m, k) = (h.vertices.len(), h.simplices.len() / d, h.on.len());
        call.give(Array::U32(h.vertices), &[n])?;
        call.give(Array::U32(h.simplices), &[m, d])?;
        call.give(Array::U32(h.neighbors), &[m, d])?;
        call.give(Array::F64(h.equations), &[m, d + 1])?;
        call.give_f64s(vec![h.volume, h.area])?;
        call.give(Array::U32(h.on.into_flattened()), &[k, 2])
    },
};
