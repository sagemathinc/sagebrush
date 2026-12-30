//! Exact convex hulls in the plane and in space (engine/algo-hulls-hull-exact), for lib/_packs/hulls_hull_exact.py.

use algohost::*;
use hull_exact::{Coords, HullError, Options};

fn code(e: HullError) -> i32 {
    use HullError::*;
    match e {
        Cancelled => STOPPED,
        Dimension(_) | Length | Denominator(_) => HOST,
        NotFinite(_) => own(0),
        TooManyPoints(_) => own(1),
        Internal(_) => own(2),
    }
}
/// The points don't span the plane or space.
const FLAT: i32 = own(3);

/// The bytes on the heap of a whole number of `bits` bits: none up to two words, else its words, an eighth and two more of
/// them, and the allocator's.
fn heap(bits: f64) -> f64 {
    if bits <= 64.0 { 0.0 } else { bits / 8.0 * 1.125 + 32.0 }
}

/// What the hull of n points takes, all of them vertices, when all coordinates are multiples of 2^low and below 2^high.
///
/// Exact numbers: the coordinates are taken as whole numbers of s bits, and normals as given back in units of
/// 2^min(low, 0), so of w = high - min(low, 0) bits for a coordinate and over a denominator of e = max(-low, 0) bits.
///
/// In space there are up to 2n facets, 3n edges and, with those of one insertion, 3n triangles.  For each point, in bytes (a
/// list that grows by doubling is counted three times: the old one and the new):
/// * always: approximation 24, grid 24, number 4, copies 16: 68
/// * insertion: triangles of 88, grown by an eighth, 561; four lists of numbers 24, visible triangles 24, free ones 24,
///   horizon 36, fan 81, marks 9
/// * merging: triangles 297, insertion's lists 84 + 4, marks and numbers of triangles and points 44, edges of half-edges 72,
///   cycles 72 + 96, walk 36, sorting 88, points on the boundary 48, others 48
/// * assembly: cycles 160, edges 60, boundary 64, corners 52, normals 96, facets 160 + 96, and their exact numbers.
/// So the insertion's 851, the merging's 957 or the assembly's 756, and the exact planes (kept with up to 3n triangles and n
/// sectors of a fan) or the facets' numbers.  The surface made of it takes less than the assembly did.
///
/// In the plane: always 68, chains and points on the boundary 100, edges 80, boundary 64, corners 52, facets 80 + 48.
///
/// A quarter more for what the allocator can't use again, and the numbers of a few single results.
fn hull(n: f64, d: f64, low: f64, high: f64) -> f64 {
    let (s, w, e) = (high - low, high - low.min(0.0), (-low).max(0.0));
    let single = 300.0 * (heap(4.0 * w + 8.0) + heap(4.0 * e + 4.0)) + 65536.0;
    let each = if d == 2.0 {
        492.0 + 3.0 * heap(s) + 2.0 * heap(w + 2.0) + 2.0 * heap(2.0 * w + 4.0) + heap(e + 1.0) + heap(2.0 * e + 1.0)
    } else {
        let plane = if s < 59.0 { 0.0 } else { 56.0 + 3.0 * heap(2.0 * s + 4.0) + heap(3.0 * s + 6.0) };
        let facet = 3.0 * (heap(2.0 * s + 4.0) + heap(2.0 * w + 4.0)) + heap(3.0 * w + 6.0) + heap(e + 1.0) + heap(4.0 * w + 8.0) + heap(4.0 * e + 4.0);
        (957.0 + 4.0 * plane).max(756.0 + 2.0 * facet + 3.0 * heap(s))
    };
    1.25 * n * each + single
}

/// The points that can be vertices or lie on the boundary, by a quick look: the hull of these is the hull of all, and needs memory
/// for these alone.  Array: the points, one after the other.  Numbers: how many, and their dimension, 2 or 3.
/// Results: their numbers, increasing, and [low, high]: the coordinates of these are multiples of 2^low and below 2^high.
pub const KEEP: Kernel = Kernel {
    name: "hull-exact-keep",
    what: "The convex hull",
    // (the approximation and it with a number, 24 + 32, and the result; and the hull of 26 points of any size)
    need: |x, _| {
        let &[n, d] = x else { return Need::default() };
        Need { work: 60.0 * n + hull(26.0, d, -1074.0, 1024.0), largest: 32.0 * n, results: 4.0 * n }
    },
    run: |call| {
        let [_, d] = call.numbers()?;
        let (points, d) = (call.f64s(0)?, d as usize);
        let keep = hull_exact::candidates(Coords::F64(&points), d, &mut stop).map_err(code)?;
        let mut span: Option<(i32, i32)> = None;
        for part in keep.chunks(1 << 16) {
            if stop() {
                return Err(STOPPED);
            }
            for &i in part {
                let i = i as usize * d;
                if let Some((e, m)) = hull_exact::exponents(&points[i..i + d]) {
                    let (e0, m0) = span.unwrap_or((e, m));
                    span = Some((e.min(e0), m.max(m0)));
                }
            }
        }
        let (low, high) = span.unwrap_or((0, 0));
        let n = keep.len();
        call.give(Array::U32(keep), &[n])?;
        call.give_f64s(vec![low as f64, high as f64])
    },
};

/// The hull.  Array: the points.  Numbers: how many, their dimension, low and high as above, 1 for the points on the boundary.
/// Results, with points by number: the vertices (counterclockwise in the plane, else increasing); the simplices, counterclockwise
/// from outside; their neighbours, each opposite a corner; for each the outward unit normal and the offset; [volume, area];
/// and rows [point, a simplex, nearest vertex] for the points on the boundary that are not vertices.
pub const HULL: Kernel = Kernel {
    name: "hull-exact",
    what: "The convex hull",
    need: |x, _| {
        let &[n, d, low, high, _] = x else { return Need::default() };
        Need {
            work: hull(n, d, low, high),
            // (the triangles; the facets)
            largest: if d == 2.0 { 80.0 * n } else { 297.0 * n + 5632.0 },
            results: if d == 2.0 { 56.0 * n } else { 128.0 * n } + 16.0,
        }
    },
    run: |call| {
        let [_, d, _, _, boundary] = call.numbers()?;
        let (points, d) = (call.f64s(0)?, d as usize);
        let options = Options { lattice: false, boundary: boundary != 0.0, ..Options::default() };
        let h = hull_exact::hull(Coords::F64(&points), d, &options, &mut stop).map_err(code)?;
        if h.rank < d as i32 {
            return Err(FLAT);
        }
        let volume = h.measures.as_ref().ok_or(HOST)?.volume_f64;
        let s = hull_exact::surface(&points, h, &mut stop).map_err(code)?;
        let (n, m, k) = (s.vertices.len(), s.simplices.len() / d, s.coplanar.len() / 3);
        call.give(Array::U32(s.vertices), &[n])?;
        call.give(Array::U32(s.simplices), &[m, d])?;
        call.give(Array::U32(s.neighbors), &[m, d])?;
        call.give(Array::F64(s.equations), &[m, d + 1])?;
        call.give_f64s(vec![volume, s.area])?;
        call.give(Array::U32(s.coplanar), &[k, 3])
    },
};
