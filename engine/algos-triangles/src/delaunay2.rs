//! Planar Delaunay triangulation (engine/algo-triangles-delaunay2), for lib/_packs/triangles_delaunay2.py.

use algohost::*;
use sagebrush_delaunay2::{delaunay, Delaunay, Error, Shape, Triangulation};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::NotFinite(_) => own(0),
        Error::TooManyPoints => own(1),
        Error::Internal => own(2),
    }
}
/// All points on one line, or fewer than 3 different ones.
const FLAT: i32 = own(3);

fn reserve<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

/// Whole numbers in rows of N, as an array of their bits (-1: 2^32 - 1).
fn rows<const N: usize, T: Copy>(from: &[[T; N]], bits: impl Fn(T) -> u32) -> Result<Array, i32> {
    let mut v = reserve(N * from.len())?;
    v.extend(from.iter().flatten().map(|&x| bits(x)));
    Ok(Array::U32(v))
}

fn copy<T: Copy>(from: &[T]) -> Result<Vec<T>, i32> {
    let mut v = reserve(from.len())?;
    v.extend_from_slice(from);
    Ok(v)
}

/// The points of array 0, triangulated; their array is given back before the results are made.
fn triangulated(call: &mut Call) -> Result<(Vec<u32>, Triangulation<f64>), i32> {
    let given = call.f64s(0)?;
    let (points, rest) = given.as_chunks::<2>();
    if !rest.is_empty() {
        return Err(HOST);
    }
    let Delaunay { kept, shape } = delaunay(points, &mut stop).map_err(code)?;
    match shape {
        Shape::Triangulation(t) => Ok((kept, t)),
        Shape::Path(_) => Err(FLAT),
    }
}

/// A triangulation.  Array: the points' coordinates, x and y in turn.  Results (uint32, -1 as 2^32 - 1): the triangles, their
/// neighbours, for each point the first equal one, the sites in the order of the median tree, and (float64) its cuts.
pub const TRIANGLES: Kernel = Kernel {
    name: "delaunay2",
    what: "Delaunay triangulation",
    // (n points have fewer than 3 n edges and 2 n triangles.  While the triangles are read off the edges, a point has: 24 bytes
    // for its site, 4 for `kept`, 8 for the tree's cut, 72 for the edges, 24 for the list of free ones (at most 2 n: it doubles, so
    // old and new are there at once), 24 for the edges' sides, 12 for the hull and 24 for the list of ties, both doubling, 56
    // for the triangles with neighbours and cells, 12 for a face.  That is 260; sorting the triangles takes 200, the finished triangulation and the results 180.  A sample of 1024 sites)
    need: |_, len| {
        let &[c] = len else { return Need::default() };
        let n = c / 2.0;
        Need { work: 260.0 * n + 32768.0, largest: 72.0 * n, results: 64.0 * n }
    },
    run: |call| {
        let (kept, t) = triangulated(call)?;
        let m = t.triangles().len();
        call.give(rows(t.triangles(), |x| x)?, &[m, 3])?;
        call.give(rows(t.neighbours(), |x| x as u32)?, &[m, 3])?;
        let n = kept.len();
        call.give(Array::U32(kept), &[n])?;
        let (order, splits) = t.tree();
        let mut tree = reserve(splits.len())?;
        tree.extend(order);
        let k = tree.len();
        call.give(Array::U32(tree), &[k])?;
        call.give(Array::F64(copy(splits)?), &[k])
    },
};

/// The triangles that contain points.  Arrays: the coordinates of the points and of the queries, and what `delaunay2` gave: triangles, neighbours,
/// the tree and its cuts.  Number: SciPy's `tol`.  Result: a triangle for each query, -1 for none.
pub const LOCATE: Kernel = Kernel {
    name: "delaunay2-locate",
    what: "Locating points in a triangulation",
    // (the points, the triangles, the neighbours and the cuts are copied into rows, one array given back after another; a
    // triangle for each point, 4, and the tree, 24; the results)
    need: |_, len| {
        let &[c, q, t, b, k, s] = len else { return Need::default() };
        Need { work: 8.0 * c + 4.0 * (t + b) + 2.0 * c + 24.0 * k + 2.0 * q, largest: (24.0 * k).max(8.0 * c).max(8.0 * s), results: 2.0 * q }
    },
    run: |call| {
        fn chunks<const N: usize, A: Copy, B>(v: &[A], f: impl Fn([A; N]) -> B) -> Result<Vec<B>, i32> {
            let (rows, rest) = v.as_chunks::<N>();
            let mut out = reserve(rows.len())?;
            out.extend(rows.iter().map(|&r| f(r)));
            if rest.is_empty() { Ok(out) } else { Err(HOST) }
        }
        let [tol] = call.numbers()?;
        let points = chunks(&call.f64s(0)?, |p: [f64; 2]| p)?;
        let triangles = chunks(&call.u32s(2)?, |t: [u32; 3]| t)?;
        let neighbours = chunks(&call.u32s(3)?, |t: [u32; 3]| t.map(|x| x as i32))?;
        let (queries, order, splits) = (call.f64s(1)?, call.u32s(4)?, call.f64s(5)?);
        let t = Triangulation::from_parts(points, triangles, neighbours, &order, splits, &mut stop).map_err(code)?;
        drop(order);
        let (queries, rest) = queries.as_chunks::<2>();
        if !rest.is_empty() {
            return Err(HOST);
        }
        let found = t.locate_within(queries, tol, &mut stop).map_err(code)?;
        let n = found.len();
        // (the same bits, in place)
        call.give(Array::U32(found.into_iter().map(|x| x as u32).collect()), &[n])
    },
};
