//! Voronoi and power diagrams of the plane (engine/algo-triangles-power-voronoi), for lib/_packs/triangles_power_voronoi.py.

use algohost::*;
use sagebrush_power_voronoi::{power_diagram, voronoi, Error, Side, Status, Window};

fn code(e: Error) -> i32 {
    use Error::*;
    match e {
        Cancelled => STOPPED,
        NotFinite => own(0),
        LengthMismatch => own(1),
        BadWindow => own(2),
        Flat => own(3),
        TooLarge(_) => own(4),
        Internal(_) => own(5),
    }
}

/// Bytes of the points as integers over a common denominator, `bits` long (the weights twice that): i64 and i128 to 60
/// bits, else numbers of the heap.  A BigInt has at most 16 bytes, and on the heap its words, an eighth and two words more,
/// and the allocator's: bits / 7 + 24.
fn integers(points: f64, bits: f64, weights: bool) -> f64 {
    let heap = |b: f64| b / 7.0 + 24.0;
    points * if bits <= 60.0 { 32.0 } else { 48.0 + 2.0 * heap(bits) + if weights { heap(2.0 * bits) } else { 0.0 } }
}

/// The Voronoi diagram of the whole plane.  Arrays: the points, x and y in turn.  Numbers: how many, 1 to join what
/// rounding can keep apart (SPEC.md, section 10), the bits of the points as integers.  Results: vertices, ridges (pairs of points), their two ends, the
/// starts of the regions, their corners, and each point's owner; 2^32 - 1 is the vertex at infinity.
pub const PLANE: Kernel = Kernel {
    name: "power_voronoi_plane",
    what: "A Voronoi diagram",
    // n points; a Vec that grows has room for twice what it holds, and its old half besides while it moves.
    // The points: 32 as f64 (x, y, and w with room for 2n), and the integers.  Reading them takes another 48 (scaled, twice),
    // renumbering 4 + one column of integers.
    // The triangulation: with 4 + 4 + 4 + 4 for order, ids, owners and the shuffled ids, it has 2n triangles, for a moment
    // 3n (a cavity's new ones), so room for 4n of 36 bytes, and 24 moving; 12 for next, home and slot; and the cavity's lists
    // (killed, stack, free: 2n of 4; edges: n of 12; ring, fresh: n of 4; half: n), twice, 90: 32 + 16 + 144 + 24 + 12 + 90 = 318.
    // The diagram: 32 + 12 for the points, 96 + 4 triangles, classes 12 + 16, inner 4, name 8, vertices 32, ridges, ends and
    // corners 24 each, starts 4, and one region of up to n corners (nb, ts, ring: 4; mine: 16), twice, and 4 moving: 352.
    // The units of rounding: 16, and 24 while they are made: 40.
    need: |x, _| {
        let &[n, _, bits] = x else { return Need::default() };
        let (n, whole) = (n + 4.0, integers(n + 4.0, bits, false));
        Need { work: (392.0 * n).max(120.0 * n + whole / 2.0) + whole + 8192.0 + 16.0 * bits, largest: 48.0 * n + 512.0, results: 112.0 * n }
    },
    run: |call| {
        let [n, join, _] = call.numbers()?;
        let points = call.f64s(0)?;
        let (sites, []) = points.as_chunks::<2>() else { return Err(HOST) };
        if sites.len() as f64 != n {
            return Err(HOST);
        }
        let d = voronoi(sites, join == 1.0, &mut stop).map_err(code)?;
        let (vertices, ridges) = (d.vertices.len(), d.ridges.len());
        call.give(Array::F64(d.vertices.into_flattened()), &[vertices, 2])?;
        call.give(Array::U32(d.ridges.into_flattened()), &[ridges, 2])?;
        call.give(Array::U32(d.ends.into_flattened()), &[ridges, 2])?;
        for v in [d.starts, d.corners, d.owner] {
            let k = v.len();
            call.give(Array::U32(v), &[k])?;
        }
        Ok(())
    },
};

/// The power diagram in a convex window.  Arrays: the sites, x and y in turn, their weights or None, the window's corners.
/// Numbers: how many sites and corners, the bits of the sites as integers.  Results: the starts of the cells, their corners,
/// their sides (a site's number, or n + that of a side of the window), each site's status (0 a cell, 1 at another's place, 2
/// hidden, 3 outside the window), the site at whose place it is (or itself), area, centroid and second moment of each cell (NaN
/// for none), and the pairs of neighbours.
pub const CLIPPED: Kernel = Kernel {
    name: "power_voronoi",
    what: "A power diagram",
    // n sites, m corners of the window, p = n + m points.
    // The points: 32 p as f64, the integers, 24 n for order, inner, status, ids and the shuffled ids, 104 m for the window.
    // The second triangulation, without the hidden sites, beside the first: 258 n + 12 p and 100 n + 4 p (PLANE), 4 n for its
    // ids, and one plane cell of up to n sides (nb, ts: 4, four lists of rows of 56 bytes), twice: 464 n.  In all 850 n + 48 p.
    // The cells have at most 6n + m sides together (Euler: 3n ridges, seen twice, and pieces of the boundary).  Triangles
    // 100 n + 4 p, inside, at, starts, measures 51 n, corners 16 and sides 8 bytes, twice and the corners once more while they
    // move, 384 n + 64 m, pairs 48 n; one cell of up to p sides: nb, ts 16 n, five lists of rows and one of flags, twice, 562 p,
    // numbers of 48 bytes, twice and once, 144 p; and, where those don't decide, big integers: 3 of 3 bits + 4 and 4 of the bits
    // and as many of the fraction, which has 128 and is doubled until the measures of the thinnest cell are known.
    // In all 623 n + 168 m + 746 p.
    need: |x, len| {
        let (&[n, m, bits], &[_, weights, _]) = (x, len) else { return Need::default() };
        let (p, long) = (n + m, bits.max(60.0));
        let whole = integers(p, bits, weights > 0.0);
        let exact = 3.0 * (40.0 + 3.0 * long / 7.0) + 4.0 * (40.0 + (9.0 * long + 256.0) / 7.0);
        let cells = 623.0 * n + 168.0 * m + (746.0 + exact) * p;
        Need {
            work: (850.0 * n + 104.0 * m + 48.0 * p).max(cells) + whole + 8192.0 + 64.0 * bits,
            largest: (192.0 * n + 32.0 * m).max(112.0 * p) + 512.0,
            results: 188.0 * n + 20.0 * m + 64.0,
        }
    },
    run: |call| {
        let [n, m, _] = call.numbers()?;
        let (points, weights, corners) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?);
        let ((sites, []), (window, [])) = (points.as_chunks::<2>(), corners.as_chunks::<2>()) else { return Err(HOST) };
        if sites.len() as f64 != n || window.len() as f64 != m {
            return Err(HOST);
        }
        let n = sites.len();
        let d = power_diagram(sites, weights.as_deref(), &Window::Polygon(window.to_vec()), &mut stop).map_err(code)?;
        let side = |s: &Side| match *s {
            Side::Site(j) => j as u32,
            Side::Window(e) => (n + e) as u32,
        };
        let status = |(i, s): (usize, &Status)| match *s {
            Status::Cell => (0, i as u32),
            Status::Duplicate(j) => (1, j as u32),
            Status::Hidden => (2, i as u32),
            Status::Outside => (3, i as u32),
        };
        let k = d.vertices.len();
        call.give_u32s(d.starts)?;
        call.give(Array::F64(d.vertices.into_flattened()), &[k, 2])?;
        call.give(Array::U32(d.sides.iter().map(side).collect()), &[k])?;
        drop(d.sides);
        let (kinds, owners) = d.status.iter().enumerate().map(status).unzip();
        call.give(Array::U32(kinds), &[n])?;
        call.give(Array::U32(owners), &[n])?;
        let measures: Vec<[f64; 4]> =
            d.measures.iter().map(|c| c.as_ref().map_or([f64::NAN; 4], |c| [c.area, c.centroid[0], c.centroid[1], c.second_moment])).collect();
        call.give(Array::F64(measures.into_flattened()), &[n, 4])?;
        let pairs: Vec<[u32; 2]> = d.neighbours.iter().map(|&(i, j)| [i as u32, j as u32]).collect();
        let k = pairs.len();
        call.give(Array::U32(pairs.into_flattened()), &[k, 2])
    },
};
