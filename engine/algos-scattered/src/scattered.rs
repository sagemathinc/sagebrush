//! Interpolation of scattered data (engine/algo-scattered-scattered), for lib/_packs/scattered_scattered.py.
//!
//! The Python object of an interpolator keeps what took time to make (the triangulation, the k-d tree, the gradients) as
//! arrays and gives it back at each call.  The points come scaled already, if they are to be.

use algohost::*;
use scattered::{Error, Gradients, Interp2, Interp3, Kept, KeptTree, Nearest2, Nearest3, Options, Outside, Rule};

fn code(e: Error) -> i32 {
    match e {
        Error::Interrupted => STOPPED,
        Error::Memory => MEMORY,
        Error::Empty => own(0),
        Error::Length => own(1),
        Error::NonFinite(_) => own(2),
        Error::Degenerate { rank } => own(3 + rank as u32), // (3, 4, 5: a point, a line, a plane)
        Error::TooLarge => own(6),
        Error::Option(_) => own(7),
        Error::Duplicate(..) | Error::Internal(_) => own(8),
    }
}

/// Points of D numbers, row after row.
fn rows<const D: usize>(x: &[f64]) -> Result<&[[f64; D]], i32> {
    match x.as_chunks() {
        (rows, []) => Ok(rows),
        _ => Err(HOST),
    }
}

/// The triangulation of arrays i to i + 2.
fn kept<const K: usize>(call: &mut Call, i: usize, finite: f64) -> Result<Kept<K>, i32> {
    let cells = |v: Vec<u32>| v.as_chunks().0.to_vec();
    Ok(Kept { vertex: call.u32s(i)?, cells: cells(call.u32s(i + 1)?), across: cells(call.u32s(i + 2)?), finite: finite as usize })
}

fn give<const K: usize>(call: &mut Call, k: Kept<K>) -> Result<(), i32> {
    let (n, cells) = (k.vertex.len(), k.cells.len());
    call.give(Array::U32(k.vertex), &[n])?;
    call.give(Array::U32(k.cells.into_flattened()), &[cells, K])?;
    call.give(Array::U32(k.across.into_flattened()), &[cells, K])?;
    call.give_f64s(vec![k.finite as f64])
}

// What the calls need, in bytes, for n points in d dimensions, k = d + 1.  An array made by pushing m numbers one after
// another counts four times: up to twice as much room as numbers, and as much again in the pieces it grew out of.
// Integers and expansions of the exact signs are small and short-lived: SMALL.
const SMALL: f64 = 1048576.0;

/// The distinct points and nv values for each, with the order they are sorted by: the points with 0.0 for -0.0 (d), the order
/// and the merge's copy (4 + 4), vertices (4), first points (4), points (d), values, scaled points (d).
fn sorted(n: f64, d: f64) -> f64 {
    n * (8.0 * d + 12.0 + 4.0 * (4.0 + 8.0 * d + 8.0) + 8.0 * d) + SMALL
}

/// An `Interp` made again from a triangulation of c cells: first points (4), points and scaled points, both twice (32 d), values;
/// the cells copied (8 k), a grid of starts and its finer copy, of ceil(0.8 n^(1/d))^d boxes; and at a query on the rim, the
/// cells that were met (a hash set of 4 bytes, at most 7/8 full, doubling: 24), those to go on from (16) and those that admit it.
fn again(n: f64, d: f64, c: f64, nv: f64) -> f64 {
    let (k, boxes) = (d + 1.0, (0.8 * n.powf(1.0 / d) + 1.0).powf(d));
    n * (4.0 + 32.0 * d + 8.0 * nv) + 8.0 * nv + c * (8.0 * k + 24.0 + 4.0 * (16.0 + 16.0 + 8.0 * k)) + 8.0 * boxes + SMALL
}

/// The Delaunay triangulation.  Array: the points.  Numbers: how many, their dimension (2 or 3), the room for cells, those at
/// infinity included.  Results: the vertex of each point, the cells' vertices, the cells across, [the finite ones' number].
/// Error 6: more cells.  (In the plane 3 n are enough: n points have 2 n - 2, and one more point replaces fewer than n.)
pub const TRIANGULATE: Kernel = Kernel {
    name: "scattered-triangulate",
    what: "The triangulation",
    need: |x, _| {
        let &[n, d, c] = x else { return Need::default() };
        let k = d + 1.0;
        // the values (8, and 32 as pushed: in `sorted`); the order of insertion, twice (32) and without its keys (4); the cells, their
        // neighbours and marks, taken at once (8 k + 4); at an insertion those replaced, at most half of the cells, those free, both pushed
        // (4 each), the new ones (4) and the border (8); at the end two tables of numbers (8)
        let m = if d == 2.0 { n } else { c };
        Need {
            work: sorted(n, d) + 44.0 * n + c * (8.0 * k + 4.0 + 8.0) + 4.0 * m * (2.0 + 4.0 + 4.0 + 8.0) + 8.0 * k * c,
            largest: (4.0 * k * c).max(16.0 * m).max(16.0 * d * n),
            results: 4.0 * n + 8.0 * k * c,
        }
    },
    run: |call| {
        let ([_, d, cells], points) = (call.numbers()?, call.f64s(0)?);
        let options = Options { max_cells: cells as usize, at_once: true, ..Options::default() };
        if d == 2.0 {
            let k = Interp2::triangulate(rows(&points)?, &options, &stop).map_err(code)?;
            give(call, k)
        } else {
            let k = Interp3::triangulate(rows(&points)?, &options, &stop).map_err(code)?;
            give(call, k)
        }
    },
};

/// The gradients of the Clough-Tocher interpolant.  Arrays: the points of the plane, their triangulation (three arrays), the
/// values (a row for each point).  Numbers: points, cells, finite cells, columns, tol, maxiter.  Results: four numbers for each vertex and
/// column, [1 if they converged].
pub const GRADIENTS: Kernel = Kernel {
    name: "scattered-gradients",
    what: "The gradients at the points",
    need: |x, _| {
        let &[n, c, _, nv, ..] = x else { return Need::default() };
        // at most 6 n directed edges.  The order (8) and its inverse (4), points (16), where edges begin (8); the edges as pairs (8) and
        // their ends (4); a column's values (8), its unknowns, right-hand sides and frames (32 + 32 + 16 + 16), the system (40 + 24 + 16 an
        // edge, 64 a vertex), of which there are two for a moment if the columns lack different values; the edges of one vertex (40, pushed)
        let systems = if nv > 1.0 { 2.0 } else { 1.0 };
        Need {
            work: again(n, 2.0, c, nv) + n * (36.0 + 6.0 * 12.0 + 104.0 + 160.0) + systems * n * (6.0 * 80.0 + 64.0) + 64.0 * n * nv,
            largest: (240.0 * n).max(32.0 * n * nv).max(8.0 * n * nv),
            results: 32.0 * n * nv,
        }
    },
    run: |call| {
        let [_, _, finite, nv, tol, maxiter] = call.numbers()?;
        let (points, k, values) = (call.f64s(0)?, kept::<3>(call, 1, finite)?, call.f64s(4)?);
        let f = Interp2::from_kept(k, rows(&points)?, &values, nv as usize, &Options::default(), &stop).map_err(code)?;
        let g = f.gradients(tol, maxiter as usize, &stop).map_err(code)?;
        drop(f);
        let parts = g.parts();
        let vertices = parts.len() / 4 / nv as usize;
        call.give(Array::F64(parts), &[vertices, nv as usize, 4])?;
        call.give_f64s(vec![g.converged as u32 as f64])
    },
};

/// The interpolant.  Arrays: the points, their triangulation (three arrays), the values (a row for each point), the queries, the gradients
/// for the cubic one or None for the linear.  Numbers: points, their dimension, cells, finite cells, columns, queries, the value outside, the
/// tolerance there.  Result: a row for each query.
pub const EVALUATE: Kernel = Kernel {
    name: "scattered-evaluate",
    what: "The interpolation",
    need: |x, len| {
        let (&[n, d, c, _, nv, q, ..], &[_, _, _, _, _, _, g]) = (x, len) else { return Need::default() };
        let results = 8.0 * nv * q;
        Need { work: again(n, d, c, nv) + 8.0 * g + results, largest: results.max(32.0 * (8.0 + d) * c).max(8.0 * nv * n), results }
    },
    run: |call| {
        let [_, d, _, finite, nv, q, fill, tol] = call.numbers()?;
        let (points, columns) = (call.f64s(0)?, nv as usize);
        let outside = Outside { rule: Rule::Fill(fill), tol };
        let options = Options::default();
        let out = if d == 2.0 {
            let (k, values, queries) = (kept::<3>(call, 1, finite)?, call.f64s(4)?, call.f64s(5)?);
            let f = Interp2::from_kept(k, rows(&points)?, &values, columns, &options, &stop).map_err(code)?;
            match call.f64s_or_none(6)? {
                Some(g) => f.cubic(&Gradients::from_parts(&g), rows(&queries)?, &outside, &stop),
                None => f.linear(rows(&queries)?, &outside, &stop),
            }
        } else {
            let (k, values, queries) = (kept::<4>(call, 1, finite)?, call.f64s(4)?, call.f64s(5)?);
            let f = Interp3::from_kept(k, rows(&points)?, &values, columns, &options, &stop).map_err(code)?;
            f.linear(rows(&queries)?, &outside, &stop)
        };
        call.give(Array::F64(out.map_err(code)?), &[q as usize, columns])
    },
};

/// The k-d tree.  Array: the points.  Numbers: how many, their dimension (2 or 3).  Results: the vertex of each point, the vertices
/// in the tree's order, the axes and the places of its cuts.
pub const TREE: Kernel = Kernel {
    name: "scattered-tree",
    what: "The tree of the points",
    need: |x, _| {
        let &[n, d] = x else { return Need::default() };
        // the values (8); the order (4), the points in it (8 d), fewer than n / 2 + 1 cuts (16, pushed) and their two parts (9, pushed)
        Need { work: sorted(n, d) + n * (12.0 + 8.0 * d + 50.0), largest: 16.0 * d * n, results: 13.0 * n + 16.0 }
    },
    run: |call| {
        let ([_, d], points) = (call.numbers()?, call.f64s(0)?);
        let options = Options::default();
        let t = if d == 2.0 { Nearest2::tree(rows(&points)?, &options, &stop) } else { Nearest3::tree(rows(&points)?, &options, &stop) };
        let KeptTree { vertex, order, axis, cut } = t.map_err(code)?;
        for a in [Array::U32(vertex), Array::U32(order)] {
            let n = if let Array::U32(v) = &a { v.len() } else { 0 };
            call.give(a, &[n])?;
        }
        let n = axis.len();
        call.give(Array::U8(axis), &[n])?;
        call.give_f64s(cut)
    },
};

/// The nearest point's number for each query.  Arrays: the points, their tree (four arrays), the queries, all finite.  Numbers: points,
/// their dimension, queries.
pub const NEAREST: Kernel = Kernel {
    name: "scattered-nearest",
    what: "The search for the nearest points",
    need: |x, _| {
        let &[n, d, q] = x else { return Need::default() };
        // the values, twice (16); first points (4), points and scaled points (16 d); in the tree's order (8 d), the cuts (16 for at most n / 2)
        Need { work: n * (28.0 + 24.0 * d) + 12.0 * q + SMALL, largest: (8.0 * d * n).max(8.0 * q), results: 4.0 * q }
    },
    run: |call| {
        let ([n, d, _], points) = (call.numbers()?, call.f64s(0)?);
        let t = KeptTree { vertex: call.u32s(1)?, order: call.u32s(2)?, axis: call.u8s(3)?, cut: call.f64s(4)? };
        let (queries, options, values) = (call.f64s(5)?, Options::default(), vec![0.0; n as usize]);
        let found = if d == 2.0 {
            let f = Nearest2::from_kept(t, rows(&points)?, &values, 1, &options, &stop).map_err(code)?;
            f.indices(rows(&queries)?, &stop)
        } else {
            let f = Nearest3::from_kept(t, rows(&points)?, &values, 1, &options, &stop).map_err(code)?;
            f.indices(rows(&queries)?, &stop)
        };
        let found: Option<Vec<u32>> = found.map_err(code)?.into_iter().map(|i| i.map(|i| i as u32)).collect();
        let found = found.ok_or(HOST)?;
        let q = found.len();
        call.give(Array::U32(found), &[q])
    },
};
