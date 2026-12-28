//! DBSCAN (engine/algo-density-dbscan), for lib/_packs/density_dbscan.py.

use algohost::*;
use dbscan::{Arithmetic, Clustering, Error, Graph, Metric, Params, Search};

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::Asymmetric(..) => own(0),
        Error::Diagonal(_) => own(1),
        Error::NonFinite(_) => own(2),
        Error::TooLarge => own(3),
        // (what the Python file has checked)
        _ => HOST,
    }
}

/// The two results of every kernel here: the labels (2^32 - 1 for noise) and the core points' numbers.
fn give(call: &mut Call, found: Result<Clustering, Error>) -> Result<(), i32> {
    let Clustering { labels, core, .. } = found.map_err(code)?;
    let n = labels.len();
    call.give(Array::U32(labels.into_iter().map(|l| l as u32).collect()), &[n])?;
    call.give_u32s(core)
}

/// The two passes and the results, for n points: the flags of the core points, the stack, the labels (8 bytes) and the core
/// points; then labels and core points again as they are given.
const PASSES: f64 = 1.0 + 4.0 + 8.0 + 4.0 + 8.0;

/// Points by their coordinates.  Arrays: the points row by row, their weights or None.  Numbers: rows, columns, eps,
/// min_samples (below 2^32), the metric (0 Euclidean, 1 Manhattan, 2 Chebyshev, 3 Minkowski), p.
pub const POINTS: Kernel = Kernel {
    name: "dbscan",
    what: "DBSCAN",
    // The tree: order 4 n, claimed n, coordinates 8 n d, a stack; at most n/4 + 1 nodes of 32 bytes with boxes of 16 d.
    // The grid (up to 3 columns): keys with numbers 16 n, order 4 n, cell of each point 4 n, coordinates 8 n d, and for at
    // most n cells a key of 8, a cell of 12 (one more), and 3^(d-1) runs of 8.  If it is given up, it is gone before the tree.
    // Brute force needs less than the tree.
    need: |x, _| {
        let &[n, d, ..] = x else { return Need::default() };
        let tree = 5.0 * n + 8.0 * n * d + (n / 4.0 + 1.0) * (32.0 + 16.0 * d) + 512.0;
        let runs = if d <= 3.0 { 8.0 * 3f64.powf(d - 1.0) * n } else { 0.0 };
        let grid = if d <= 3.0 { 44.0 * n + 12.0 + 8.0 * n * d + runs } else { 0.0 };
        Need { work: tree.max(grid) + PASSES * n, largest: (8.0 * n * d).max(16.0 * n).max((n / 4.0 + 1.0) * (16.0 * d).max(32.0)).max(runs), results: 8.0 * n }
    },
    run: |call| {
        let [n, d, eps, min_samples, metric, p] = call.numbers()?;
        let (points, weights) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let params = Params {
            eps,
            min_samples: min_samples as usize,
            metric: match metric as u32 {
                0 => Metric::Euclidean,
                1 => Metric::Manhattan,
                2 => Metric::Chebyshev,
                _ => Metric::Minkowski(p),
            },
            arithmetic: Arithmetic::Rounded,
            search: Search::Auto,
        };
        let found = dbscan::dbscan(&points, n as usize, d as usize, &params, weights.as_deref(), &mut stop);
        drop((points, weights));
        give(call, found)
    },
};

/// Points by all their distances.  Arrays: the full matrix, the weights or None.  Numbers: rows, eps, min_samples.
pub const MATRIX: Kernel = Kernel {
    name: "dbscan_matrix",
    what: "DBSCAN",
    // (the list of unclaimed points, 4 n)
    need: |x, _| {
        let &[n, ..] = x else { return Need::default() };
        Need { work: (4.0 + PASSES) * n, largest: 8.0 * n, results: 8.0 * n }
    },
    run: |call| {
        let [n, eps, min_samples] = call.numbers()?;
        let (matrix, weights) = (call.f64s(0)?, call.f64s_or_none(1)?);
        let found = dbscan::dbscan_matrix(&matrix, n as usize, eps, min_samples as usize, weights.as_deref(), &mut stop);
        drop((matrix, weights));
        give(call, found)
    },
};

/// Points by the lists of their neighbours, both ways.  Arrays: the lists' starts and the neighbours (compressed rows),
/// the weights or None.  Numbers: rows, min_samples.
pub const LISTS: Kernel = Kernel {
    name: "dbscan_lists",
    what: "DBSCAN",
    // (both arrays again as usize; the entries sorted, the neighbours kept, 4 each; for each row where it starts, how far
    // it is read, whether it is claimed)
    need: |x, len| {
        let (&[n, ..], &[starts, entries, _]) = (x, len) else { return Need::default() };
        Need { work: 4.0 * starts + 12.0 * entries + 9.0 * n + 4.0 + PASSES * n, largest: (4.0 * entries).max(8.0 * n), results: 8.0 * n }
    },
    run: |call| {
        let [n, min_samples] = call.numbers()?;
        let whole = |v: Vec<u32>| -> Vec<usize> { v.into_iter().map(|x| x as usize).collect() };
        let (indptr, indices, weights) = (whole(call.u32s(0)?), whole(call.u32s(1)?), call.f64s_or_none(2)?);
        let graph = Graph { n: n as usize, indptr: &indptr, indices: &indices, distances: None };
        let found = dbscan::dbscan_graph(&graph, min_samples as usize, weights.as_deref(), &mut stop);
        drop((indptr, indices, weights));
        give(call, found)
    },
};
