//! The CF-tree of BIRCH (engine/algo-partition-birch), for lib/_packs/partition_birch.py.

use al_l_birch::*;
use algohost::*;

fn code(e: BirchError) -> i32 {
    use BirchError::*;
    match e {
        Cancelled { .. } => STOPPED,
        TreeFull { .. } => own(0),
        BadThreshold => own(1),
        BadBranching => own(2),
        NonFinite { .. } => own(3),
        OutOfRange { .. } => own(4),
        Overflow => own(5),
        DimensionMismatch { .. } => own(6),
        BadK => own(7),
        TooLarge(_) => MEMORY,
        // (weights, limits and callers' labels aren't passed; shapes are the Python file's)
        BadDimension | BadShape(_) | BadWeight { .. } | BadLimit | BadLabels(_) | Broken | Internal(_) => HOST,
    }
}

/// The points of arrays 0 (values), 1 and 2 (row starts and column indices, if sparse), given to `f`, and freed after it.
fn with_points<T>(call: &mut Call, rows: f64, columns: f64, f: impl FnOnce(Points) -> Result<T, BirchError>) -> Result<T, i32> {
    let data = &call.f64s(0)?[..];
    let (rows, cols) = (rows as usize, columns as usize);
    match (call.u32s_or_none(1)?, call.u32s_or_none(2)?) {
        (Some(starts), Some(indices)) => {
            let indptr = &starts.into_iter().map(|s| s as usize).collect::<Vec<_>>()[..];
            let indices = &indices.into_iter().map(|s| s as usize).collect::<Vec<_>>()[..];
            f(Points::Csr { indptr, indices, data, rows, cols })
        }
        _ => f(Points::Dense { data, rows, cols }),
    }
    .map_err(code)
}

/// What `with_points` and the check of the points take: row starts and column indices once more, a mark for each column.
fn for_points(columns: f64, starts: f64, indices: f64) -> f64 {
    if starts > 0.0 { 4.0 * (starts + indices + columns) } else { 0.0 }
}

/// Insert points into a tree.  Arrays: the points (0 to 2, above) and the tree as the last call gave it (3 to 8, or None).
/// Numbers: rows, columns, threshold, branching factor, the tree's leaves, and the bytes the tree may take.  Results: the
/// tree (al_l_birch::Parts: each node's number of entries, the links of the entries that aren't in a leaf, the entries' n and
/// S, their means and the means' low parts), and [leaves, height, the tree's bytes].  Error 0: the bytes don't suffice.
///
/// How large a tree gets isn't known before (the worst case, a node for each pair of points, is far from the usual one), so
/// its caller says what it may take and asks again with more.
pub const TREE: Kernel = Kernel {
    name: "birch",
    what: "The tree of BIRCH",
    // The tree: at most the bytes given, by its own count (Tree::counted_bytes: 16 d + 176 an entry, 328 a node, 12 an id in
    // this module), which has room for spare capacity, lists while they grow and the allocator's share.  The arrays it is
    // given back in (16 d + 20 an entry, and 12 a node with the order they are written in) are smaller.  Beside them: an id for
    // each row, a few features (8 vectors of d numbers), and for one node, which has at most L entries of 56 bytes, the list
    // that grows (2 L, beside the L it had) or is split (L).
    need: |x, len| {
        let (&[n, d, _, b, _, room], &[values, starts, indices, _, _, entries, ..]) = (x, len) else { return Need::default() };
        let l = b.min(n + entries).min(room / 176.0) + 1.0;
        Need {
            work: 2.0 * room + 4.0 * n + 64.0 * d + 256.0 * l + 4096.0 + for_points(d, starts, indices),
            // (its means are less than half of the bytes; a single node's list, with its spare capacity, 112 of 176)
            largest: (8.0 * values).max(0.65 * room).max(4.0 * n).max(8.0 * d),
            results: room,
        }
    },
    run: |call| {
        let [rows, columns, threshold, branching, leaves, room] = call.numbers()?;
        let params = Params { threshold, branching: branching as usize, form: FeatureForm::Betula };
        let mut tree = match call.u32s_or_none(3)? {
            None => Tree::new(params),
            Some(counts) => {
                let parts = Parts { dim: columns as usize, leaves: leaves as usize, counts, links: call.u32s(4)?, n: call.f64s(5)?, s: call.f64s(6)?, mean: call.f64s(7)?, low: call.f64s(8)? };
                Tree::from_parts(params, &parts, &stop)
            }
        }
        .map_err(code)?;
        tree.set_max_bytes(room as u64);
        with_points(call, rows, columns, |p| tree.insert_batch(p, None, &stop).map(drop))?;
        let (height, bytes) = (tree.height(), tree.counted_bytes());
        let p = tree.to_parts(&stop).map_err(code)?;
        drop(tree);
        let (d, entries) = (p.dim, p.n.len());
        let (nodes, links) = (p.counts.len(), p.links.len());
        call.give(Array::U32(p.counts), &[nodes])?;
        call.give(Array::U32(p.links), &[links])?;
        call.give_f64s(p.n)?;
        call.give_f64s(p.s)?;
        call.give(Array::F64(p.mean), &[entries, d])?;
        call.give(Array::F64(p.low), &[entries, d])?;
        call.give_f64s(vec![p.leaves as f64, height as f64, bytes as f64])
    },
};

/// The nearest centre of each point, the first on ties.  Arrays: the points (0 to 2), the centres and their low parts.
/// Numbers: rows, columns.
pub const NEAREST: Kernel = Kernel {
    name: "birch_nearest",
    what: "The nearest subclusters",
    // (the centres packed in eights with their low parts; an index of 8 bytes for each row, and the result's of 4)
    need: |x, len| {
        let (&[n, d], &[values, starts, indices, means, _]) = (x, len) else { return Need::default() };
        let packed = 16.0 * (means + 8.0 * d);
        Need {
            work: packed + 12.0 * n + 8.0 * d + 1024.0 + for_points(d, starts, indices),
            largest: packed.max(8.0 * values).max(8.0 * n),
            results: 4.0 * n,
        }
    },
    run: |call| {
        let [rows, columns] = call.numbers()?;
        let (means, low) = (call.f64s(3)?, call.f64s(4)?);
        let near = with_points(call, rows, columns, |p| nearest_means(p, &means, &low, &stop))?;
        call.give_u32s(near.into_iter().map(|i| i.ok_or(HOST)).collect::<Result<_, _>>()?)
    },
};

/// Ward's clusters of the centres, each of size 1, numbered by their first centre.  Arrays: the centres and their low parts.
/// Numbers: centres, columns, clusters.
pub const WARD: Kernel = Kernel {
    name: "birch_ward",
    what: "Ward's clustering of the subclusters",
    // (for each centre: two sizes, two flags, a merge of 16 bytes and half of one for the sort, the chain, a parent, two
    // labels and the result's)
    need: |x, _| {
        let &[m, d, _] = x else { return Need::default() };
        Need { work: 64.0 * m + 1024.0, largest: (8.0 * m * d).max(16.0 * m), results: 4.0 * m }
    },
    run: |call| {
        let [m, d, k] = call.numbers()?;
        let labels = ward_labels_low(call.f64s(0)?, call.f64s(1)?, &vec![1.0; m as usize], d as usize, k as usize, &stop).map_err(code)?;
        call.give_u32s(labels)
    },
};
