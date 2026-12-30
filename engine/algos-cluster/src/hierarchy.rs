//! Hierarchical clustering (engine/algo-linkage), for lib/scipy/cluster/hierarchy.py.

use algohost::*;

fn code(e: linkage::Error) -> i32 {
    use linkage::Error::*;
    match e {
        Cancelled => STOPPED,
        TooFew => own(0),
        TooMany => own(1),
        BadShape => own(2),
        BadEntry(_) => own(3),
        TooLarge => own(4),
        BadMerge(_) => own(5),
        BadOption => own(6),
    }
}

fn give_rows(call: &mut Call, rows: Vec<[f64; 4]>) -> Result<(), i32> {
    let n = rows.len();
    call.give(Array::F64(rows.into_flattened()), &[n, 4])
}

/// Cluster n points.  Array: their condensed distances (dim = 0) or their coordinates.  Numbers: n, dim, method.
/// Result: the merges, in rows of four.
pub const LINKAGE: Kernel = Kernel {
    name: "linkage",
    what: "Hierarchical clustering",
    need: |x, _| {
        let &[n, dim, _] = x else { return Need::default() };
        let pairs = if dim > 0.0 { 4.0 * n * (n - 1.0) } else { 0.0 };
        Need { work: pairs + 512.0 * n, largest: pairs, results: 32.0 * n }
    },
    run: |call| {
        use linkage::Method::*;
        let [n, dim, method] = call.numbers()?;
        let method = *[Single, Complete, Average, Weighted, Centroid, Median, Ward].get(method as usize).ok_or(HOST)?;
        let x = call.f64s(0)?;
        let tree = if dim == 0.0 { linkage::linkage(n as usize, x, method, &mut stop) } else { linkage::linkage_points(dim as usize, &x, method, &mut stop) };
        give_rows(call, tree.map_err(code)?.rows())
    },
};

/// Work on a tree.  Arrays: its merges, in rows of four, and what the operation takes besides.  Numbers: the operation,
/// and its t.
/// 0 cut at the height t, 1 cut into at most t clusters, 2 cut where the second array's inconsistencies are at most t,
/// 3 undo the last t - 1 merges, 4 inconsistencies (depth t), 5 cophenetic distances, 6 leaves,
/// 7 the best order of the leaves for the second array's distances (merges, and the sum).
pub const TREE: Kernel = Kernel {
    name: "tree",
    what: "Work on a cluster tree",
    need: |x, len| {
        let (&[op, _], &[z, ..]) = (x, len) else { return Need::default() };
        let n = z / 4.0 + 1.0;
        let (tables, largest, results) = match op as u32 {
            5 => (4.0 * n * n, 4.0 * n * (n - 1.0), 4.0 * n * n),
            7 => (17.0 * n * n, 8.0 * n * n, 32.0 * n), // (two tables of n by n)
            _ => (0.0, 0.0, 32.0 * n),
        };
        Need { work: tables + 512.0 * n, largest, results }
    },
    run: |call| {
        let [op, t] = call.numbers()?;
        let rows = call.f64s(0)?;
        let tree = linkage::Tree::from_rows(rows.as_chunks::<4>().0).map_err(code)?;
        drop(rows);
        match op as u32 {
            0 => call.give_u32s(tree.cut_distance(t).map_err(code)?),
            1 => call.give_u32s(tree.cut_count(t as usize).map_err(code)?),
            2 => {
                let stats = call.f64s(1)?;
                call.give_u32s(tree.cut_inconsistent(stats.as_chunks::<4>().0, t).map_err(code)?)
            }
            3 => call.give_u32s(tree.cut_last_merges(t as usize).map_err(code)?),
            4 => give_rows(call, tree.inconsistent(t as usize, linkage::Formula::SciPy, &mut stop).map_err(code)?),
            5 => call.give_f64s(tree.cophenetic(&mut stop).map_err(code)?),
            6 => call.give_u32s(tree.leaves()),
            7 => {
                let d = call.f64s(1)?;
                let (best, sum) = tree.optimal_order(&d, &mut stop).map_err(code)?;
                give_rows(call, best.rows())?;
                call.give_f64s(vec![sum])
            }
            _ => Err(HOST),
        }
    },
};
