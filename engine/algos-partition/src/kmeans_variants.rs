//! Mini-batch and bisecting k-means (engine/algo-partition-kmeans-variants), for
//! lib/_packs/partition_kmeans_variants.py.  What is random in them (batches, replacements, draws) comes in as arrays.

use algohost::*;
use kmeans_variants::{
    bisecting, mini_batch_from, Batches, BisectingOptions, Error, Largest, MiniBatchOptions, MiniBatchStop, Node, Points, Split,
    Stop, Tree,
};
use std::mem::size_of;

fn code(e: Error) -> i32 {
    match e {
        Error::Cancelled => STOPPED,
        Error::OutOfMemory => MEMORY,
        Error::Shape => own(0),
        Error::NotFinite => own(1),
        Error::NoClusters => own(2),
        Error::TooFewPoints => own(3),
        Error::BadWeight => own(4),
        Error::ZeroWeight => own(5),
        Error::WeightRange => own(6),
        Error::BadOption => own(7),
        Error::BadDraw => own(8),
        Error::EmptyBatch => own(9),
        Error::BadIndex => own(10),
        Error::BadPick => own(11),
        // (which one it is, the Python file finds)
        Error::ZeroRow(_) => own(12),
        Error::ZeroCenter(_) => own(13),
        Error::TooLarge => own(14),
    }
}

fn stopped_by(s: Stop) -> u32 {
    match s {
        Stop::Fixed => 0,
        Stop::Tolerance => 1,
        Stop::MaxIter => 2,
        Stop::Rounding => 3,
    }
}

/// Room for n numbers, or the code for no memory.
fn room<T>(n: usize) -> Result<Vec<T>, i32> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| MEMORY)?;
    Ok(v)
}

/// Stop is asked for after so many numbers of the loops of this file.
const PIECE: usize = 1 << 20;
fn go_on() -> Result<(), i32> {
    if stop() { Err(STOPPED) } else { Ok(()) }
}

/// The groups of eight centres that the search for the nearest of k makes where there are fewer than 8 columns, in bytes.
fn groups(k: f64, d: f64) -> f64 {
    if d < 8.0 { 8.0 * d * (k + 7.0) } else { 0.0 }
}

/// Mini-batch k-means from given centres, batches and replacements.  Arrays: the points, their weights or None, the
/// centres, their running weights or None, the batches' rows (one after the other), where each batch ends, the
/// replacements' positions.  Numbers: rows, columns, centres, tol, the steps without improvement to stop after or -1,
/// reassignment_ratio, 1 for steps with the points' weights, the rows gone by since the last test for light centres.
/// Results: labels, centres, running weights, [inertia, steps, why it stopped (0 no more batches, 1 tol, 2 no
/// improvement), smoothed inertia or NaN, replacements, the rows since the last test].
pub const MINI_BATCH: Kernel = Kernel {
    name: "mini_batch",
    what: "mini-batch k-means",
    // In the order of the code: the ends as usize; the positions seen (none longer than all rows); the points and the
    // weights scaled; of the centres they themselves, the ones before a step and their sums (8 + 8 + 16 for each number),
    // and their running weights, sums of weights, marks, list of light ones, marks of these (8 + 16 + 1 + 16 + 1); the mean variance (16 + 8 +
    // 8 for each column); the groups; the labels.
    need: |x, len| {
        let (&[n, d, k, ..], &[values, weights, _, _, rows, ends, _]) = (x, len) else { return Need::default() };
        Need {
            work: 4.0 * (ends + rows) + 8.0 * (values + weights) + 32.0 * k * d + 42.0 * k + 32.0 * d + groups(k, d) + 4.0 * n,
            largest: (8.0 * values).max(16.0 * k * d).max(16.0 * k).max(16.0 * d).max(groups(k, d)).max(4.0 * rows.max(ends)),
            results: 4.0 * n + 8.0 * k * d + 8.0 * k + 48.0,
        }
    },
    run: |call| {
        let [rows, columns, k, tol, patience, reassignment_ratio, weighted, since] = call.numbers()?;
        let (rows, columns, k) = (rows as usize, columns as usize, k as usize);
        let (values, weights, start, counts) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?, call.f64s_or_none(3)?);
        let (batch_rows, given, picks) = (call.u32s(4)?, call.u32s(5)?, call.u32s(6)?);
        let mut ends = room(given.len())?;
        for part in given.chunks(PIECE) {
            ends.extend(part.iter().map(|&e| e as usize));
            go_on()?;
        }
        drop(given);
        let options = MiniBatchOptions { tol, max_no_improvement: (patience >= 0.0).then_some(patience as u32), reassignment_ratio, weighted_steps: weighted == 1.0 };
        let r = mini_batch_from(
            &Points { values: &values, rows, columns },
            weights.as_deref(),
            &start,
            counts.as_deref(),
            since as usize,
            k,
            &Batches { rows: &batch_rows, ends: &ends, picks: &picks },
            &options,
            &mut stop,
        )
        .map_err(code)?;
        let why = match r.stop {
            MiniBatchStop::Batches => 0.0,
            MiniBatchStop::Tolerance => 1.0,
            MiniBatchStop::NoImprovement => 2.0,
        };
        call.give(Array::U32(r.labels), &[rows])?;
        call.give(Array::F64(r.centers), &[k, columns])?;
        call.give_f64s(r.counts)?;
        call.give_f64s(vec![r.inertia, r.steps as f64, why, r.smoothed.unwrap_or(f64::NAN), r.replaced as f64, r.since as f64])
    },
};

/// Bisecting k-means.  Arrays: the points, their weights or None, the draws (two for each trial of each of the k - 1
/// splits).  Numbers: rows, columns, clusters, 1 to split the leaf with the most points (else the one with the largest inertia), trials,
/// max_iter, tol, 1 if tol is a squared length.  Results, L the leaves: labels, centres, inertias, sizes, the L - 1 splits
/// (leaf, trial, its two rows, iterations, why it stopped: 0 fixed, 1 tol, 2 max_iter, 3 rounding), and the tree for
/// PREDICT: its nodes (two children, or the leaf's number and 2^32 - 1), their scaled centres, and [inertia, shift, top].
pub const BISECTING: Kernel = Kernel {
    name: "bisecting",
    what: "bisecting k-means",
    // The points and weights scaled; the rows' order, room to sort them, and labels (4 for each row each), and which side each is on in the best
    // trial, the present state and the next one (1 each); for each column the mean variance (32), and those three states with the next centres (3 (16 +
    // 32) + 16); for each leaf two nodes with their centres, the leaf (at most 40), the split; and the results: a centre, inertia and size (as usize,
    // then as u32), and split and nodes as numbers.
    need: |x, len| {
        let (&[n, d, k, ..], &[values, weights, _]) = (x, len) else { return Need::default() };
        let (node, split) = (size_of::<Node>() as f64, size_of::<Split>() as f64);
        Need {
            work: 8.0 * (values + weights) + 15.0 * n + 192.0 * d + k * (2.0 * (node + 8.0 * d) + 40.0 + split + 8.0 * d + 16.0 + 24.0 + 16.0),
            largest: (8.0 * values).max(16.0 * k * d).max(40.0 * k).max(32.0 * d).max(4.0 * n),
            results: 4.0 * n + k * (24.0 * d + 12.0 + 24.0 + 16.0) + 24.0,
        }
    },
    run: |call| {
        let [rows, columns, k, by_size, trials, max_iter, tol, absolute] = call.numbers()?;
        let (rows, columns) = (rows as usize, columns as usize);
        let (values, weights, draws) = (call.f64s(0)?, call.f64s_or_none(1)?, call.f64s(2)?);
        let options = BisectingOptions {
            split: if by_size == 1.0 { Largest::Size } else { Largest::Inertia },
            trials: trials as usize,
            max_iter: max_iter as u32,
            tol,
            absolute_tol: absolute == 1.0,
        };
        let r = bisecting(&Points { values: &values, rows, columns }, weights.as_deref(), k as usize, &draws, &options, &mut stop).map_err(code)?;
        drop((values, weights, draws));
        let leaves = r.sizes.len();
        let mut sizes = room(leaves)?;
        for part in r.sizes.chunks(PIECE) {
            sizes.extend(part.iter().map(|&s| s as u32));
            go_on()?;
        }
        let mut splits = room(6 * r.splits.len())?;
        for part in r.splits.chunks(PIECE) {
            for s in part {
                splits.extend([s.leaf as u32, s.trial as u32, s.start[0], s.start[1], s.iterations, stopped_by(s.stop)]);
            }
            go_on()?;
        }
        let count = r.splits.len();
        let (tree, centers, shift, top) = r.tree.into_parts();
        let mut nodes = room(2 * tree.len())?;
        for part in tree.chunks(PIECE) {
            for v in part {
                nodes.extend(match *v {
                    Node::Split(children) => children,
                    Node::Leaf(j) => [j, u32::MAX],
                });
            }
            go_on()?;
        }
        call.give(Array::U32(r.labels), &[rows])?;
        call.give(Array::F64(r.centers), &[leaves, columns])?;
        call.give_f64s(r.inertias)?;
        call.give(Array::U32(sizes), &[leaves])?;
        call.give(Array::U32(splits), &[count, 6])?;
        call.give(Array::U32(nodes), &[tree.len(), 2])?;
        call.give(Array::F64(centers), &[tree.len(), columns])?;
        call.give_f64s(vec![r.inertia, shift as f64, top])
    },
};

/// The leaves of new points.  Arrays: the points, and the nodes and scaled centres of BISECTING's tree.  Numbers: rows, columns, shift, top.
/// Results: for each point the leaf reached down the tree, and the leaf with the nearest centre.
pub const PREDICT: Kernel = Kernel {
    name: "bisecting_predict",
    what: "bisecting k-means: the prediction",
    // The nodes; marks of the nodes and of the leaves; the leaves' centres and their groups on the fit's scale, and all centres and these on two
    // other scales (while the last is made the one before it is still there); a row; the two results.
    need: |x, len| {
        let (&[n, d, ..], &[_, nodes, centers]) = (x, len) else { return Need::default() };
        let count = nodes / 2.0;
        let leaves = (count + 1.0) / 2.0;
        let search = 8.0 * leaves * d + groups(leaves, d);
        Need {
            work: size_of::<Node>() as f64 * count + count + leaves + 3.0 * search + 16.0 * centers + 8.0 * d + 8.0 * n,
            largest: (8.0 * centers).max(size_of::<Node>() as f64 * count).max(groups(leaves, d)).max(4.0 * n),
            results: 8.0 * n,
        }
    },
    run: |call| {
        let [rows, columns, shift, top] = call.numbers()?;
        let (rows, columns) = (rows as usize, columns as usize);
        let (values, given, centers) = (call.f64s(0)?, call.u32s(1)?, call.f64s(2)?);
        let mut nodes = room(given.len() / 2)?;
        for part in given.chunks(2 * PIECE) {
            nodes.extend(part.chunks_exact(2).map(|v| if v[1] == u32::MAX { Node::Leaf(v[0]) } else { Node::Split([v[0], v[1]]) }));
            go_on()?;
        }
        drop(given);
        // (parts that make no tree: a mistake of the Python file)
        let tree = Tree::from_parts(columns, nodes, centers, shift as i32, top, &mut stop).map_err(|e| match code(e) {
            c @ (STOPPED | MEMORY) => c,
            _ => HOST,
        })?;
        let (down, near) = tree.predict(&values, rows, &mut stop).map_err(code)?;
        call.give(Array::U32(down), &[rows])?;
        call.give(Array::U32(near), &[rows])
    },
};
