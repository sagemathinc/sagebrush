//! Measures of a clustering (engine/algo-metrics-cluster-metrics), for lib/_packs/metrics_cluster_metrics.py.

use algohost::*;
use cluster_metrics::{Contingency, Data, Mean, Metric, Rule};

fn code(e: cluster_metrics::Error) -> i32 {
    use cluster_metrics::Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        Length => own(0),
        TooMany => own(1),
        Clusters { .. } => own(2),
        NotFinite(_) => own(3),
        Negative(_) => own(4),
        Diagonal(_) => own(5),
        Beta => own(6),
        Table(_) => own(7),
    }
}

/// The labels of array i.
fn labels(call: &mut Call, i: usize) -> Result<Vec<i64>, i32> {
    let given = call.u32s(i)?;
    let mut out = Vec::new();
    out.try_reserve_exact(given.len()).map_err(|_| MEMORY)?;
    for part in given.chunks(1 << 20) {
        out.extend(part.iter().map(|&l| i64::from(l)));
        if stop() {
            return Err(STOPPED);
        }
    }
    Ok(out)
}

/// The most clusters that n labels from 0 to `top` make.
fn most(n: f64, top: f64) -> f64 {
    n.min(top + 1.0)
}

/// What the numbering of n labels from 0 to `top` takes (src/labels.rs, `ids`): the labels as i64 (8 n), their numbers
/// (4 n), a count for each value (8 each) or, for few labels far apart, a list to sort (16 n); the sizes of the clusters,
/// 8 each, in a vector that grows by doubling.  Such a vector takes four times what it holds: it is up to twice as long,
/// the one it is copied from is there too, and the shorter ones before may lie where nothing else fits.
fn numbering(n: f64, top: f64) -> (f64, f64) {
    let table = if top <= 4.0 * n + 1024.0 { 8.0 * (top + 1.0) } else { 16.0 * n };
    (12.0 * n + table + 32.0 * most(n, top) + 64.0, table.max(8.0 * n).max(16.0 * most(n, top)))
}

/// The same with the points in the order of their clusters (`Clusters`): 4 n, and two starts for each cluster.
fn ordering(n: f64, top: f64) -> (f64, f64) {
    let (all, largest) = numbering(n, top);
    (all + 4.0 * n + 8.0 * (most(n, top) + 1.0), largest)
}

/// Silhouettes.  Arrays: the points in rows, or their distances (n by n); the labels.  Numbers: rows, columns, 0 Euclidean,
/// 1 squared Euclidean, 2 Manhattan, 3 distances given; the largest label; 1 if all numbers are below 2^-400 in size.
/// Results: one for each point, [their mean].
pub const SILHOUETTE: Kernel = Kernel {
    name: "silhouette",
    what: "Silhouettes",
    // beside the ordering: the silhouettes (8 n); a copy of the points in blocks, and 12 bytes for each cluster's place;
    // tiny numbers are multiplied first, in a copy
    need: |x, _| {
        let &[n, d, metric, top, tiny] = x else { return Need::default() };
        let (order, largest) = ordering(n, top);
        let blocks = if metric == 3.0 { 0.0 } else { 8.0 * n * d + 12.0 * most(n, top) };
        let lifted = if tiny == 1.0 { 8.0 * n * d } else { 0.0 };
        Need { work: order + 8.0 * n + blocks + lifted, largest: largest.max(blocks).max(lifted), results: 8.0 * n + 8.0 }
    },
    run: |call| {
        let [_, d, metric, _, _] = call.numbers()?;
        let (x, labels) = (call.f64s(0)?, labels(call, 1)?);
        let points = |metric| Data::Points { x: &x, d: d as usize, metric };
        let data = match metric as u32 {
            0 => points(Metric::Euclidean),
            1 => points(Metric::SquaredEuclidean),
            2 => points(Metric::Manhattan),
            3 => Data::Distances(&x),
            _ => return Err(HOST),
        };
        let s = cluster_metrics::silhouette(data, &labels, &mut stop).map_err(code)?;
        call.give_f64s(s.samples)?;
        call.give_f64s(vec![s.score])
    },
};

/// Indices from the centroids.  Arrays: the points in rows, the labels.  Numbers: rows, columns, 0 Calinski-Harabasz or
/// 1 Davies-Bouldin, the largest label, 1 if all numbers are below 2^-400 in size.  Result: [the index].
pub const CENTROIDS: Kernel = Kernel {
    name: "centroids",
    what: "An index from the centroids",
    // beside the ordering, with s = the clusters and all points together:
    // the centroids, 32 s d; what sums 128 columns without rounding, 568 bytes each, at most four times at once (300 kB);
    // a difference of centroids, 8 d; an order of the centroids, 4 s; two numbers of 16 bytes for each cluster;
    // in one column the exact sums of means that agree in three doubles, 584 bytes and a 4-byte rank each: in the worst
    // case all s, in vectors that grow by doubling (four times that, as in `numbering`)
    need: |x, _| {
        let &[n, d, _, top, tiny] = x else { return Need::default() };
        let (order, largest) = ordering(n, top);
        let s = most(n, top) + 1.0;
        let lifted = if tiny == 1.0 { 8.0 * n * d } else { 0.0 };
        Need {
            work: order + 32.0 * s * d + 300_000.0 + 8.0 * d + 36.0 * s + 2352.0 * s + lifted,
            largest: largest.max(32.0 * s * d).max(1168.0 * s).max(lifted),
            results: 8.0,
        }
    },
    run: |call| {
        let [_, d, index, _, _] = call.numbers()?;
        let (x, labels) = (call.f64s(0)?, labels(call, 1)?);
        let f = if index == 0.0 { cluster_metrics::calinski_harabasz } else { cluster_metrics::davies_bouldin };
        let v = f(&x, d as usize, &labels, &mut stop).map_err(code)?;
        call.give_f64s(vec![v])
    },
};

/// The table of two clusterings, and measures of their agreement.  Arrays: both labels, or None twice and the table's cells: their
/// rows, columns and counts.  Numbers: the measure, its option, the largest label of each (or the table's rows and columns).
/// 0 the nonempty cells (rows, columns, counts, [rows, columns] in use), 1 the pair confusion matrix as uint32 halves, the
/// lower first, 2 Rand, 3 adjusted Rand, 4 Fowlkes-Mallows, 5 mutual information, 6 homogeneity, completeness and V
/// (option: beta), 7 normalized and 8 adjusted mutual information (option: the mean), 9 expected mutual information.
pub const AGREEMENT: Kernel = Kernel {
    name: "agreement",
    what: "The agreement of two clusterings",
    // From labels: both numberings; a count for each cell of a small table or a key for each point (8 each); the cells,
    // 16 bytes, in a vector that grows by doubling.  From c cells: them as triples and sorted (32 c), the columns' names
    // (4 c), and the table (32 c).  Then the sorted sizes and how often each occurs, 8 and four times 16 bytes for each
    // row and column (9), or the cells once more as three arrays, 20 bytes (0).
    need: |x, len| {
        let (&[_, _, a, b], &[n, _, c, _, _]) = (x, len) else { return Need::default() };
        let (table, largest, cells, sums) = if c > 0.0 {
            (68.0 * c, 16.0 * c, c, 2.0 * c)
        } else {
            let ((one, x), (two, y)) = (numbering(n, a), numbering(n, b));
            let (space, sums) = (most(n, a) * most(n, b), most(n, a) + most(n, b));
            let (count, cells) = (8.0 * space.min(2.0 * n + 1024.0), space.min(n));
            (one + two + count + 64.0 * cells + 64.0, x.max(y).max(count).max(32.0 * cells), cells, sums)
        };
        Need { work: table + (72.0 * sums).max(20.0 * cells) + 256.0, largest: largest.max(32.0 * sums), results: 16.0 * cells + 64.0 }
    },
    run: |call| {
        let [measure, option, rows, columns] = call.numbers()?;
        let table = match (call.u32s_or_none(2)?, call.u32s_or_none(3)?, call.f64s_or_none(4)?) {
            (Some(i), Some(j), Some(count)) if i.len() == j.len() && i.len() == count.len() => {
                let mut cells = Vec::new();
                cells.try_reserve_exact(i.len()).map_err(|_| MEMORY)?;
                cells.extend(i.iter().zip(&j).zip(&count).map(|((&i, &j), &c)| (i as usize, j as usize, c as u64)));
                drop((i, j, count));
                Contingency::from_counts(rows as usize, columns as usize, &cells)
            }
            (None, None, None) => {
                let (a, b) = (labels(call, 0)?, labels(call, 1)?);
                Contingency::from_labels(&a, &b, &mut stop)
            }
            _ => return Err(HOST),
        }
        .map_err(code)?;
        let mean = || [Mean::Arithmetic, Mean::Geometric, Mean::Min, Mean::Max].get(option as usize).copied().ok_or(HOST);
        let value = match measure as u32 {
            0 => {
                let cells = table.cells();
                call.give_u32s(cells.iter().map(|c| c.0 as usize).collect())?;
                call.give_u32s(cells.iter().map(|c| c.1 as usize).collect())?;
                call.give_f64s(cells.iter().map(|c| c.2 as f64).collect())?;
                return call.give_u32s(vec![table.row_sums().len(), table.col_sums().len()]);
            }
            1 => {
                let halves = table.pair_confusion().into_iter().flatten().flat_map(|v| [v as u32, (v >> 32) as u32]);
                return call.give(Array::U32(halves.collect()), &[4, 2]);
            }
            2 => table.rand(),
            3 => table.adjusted_rand(),
            4 => table.fowlkes_mallows(),
            5 => table.mutual_info(&mut stop).map_err(code)?,
            6 => {
                let (h, c, v) = table.homogeneity_completeness_v(option, &mut stop).map_err(code)?;
                return call.give_f64s(vec![h, c, v]);
            }
            7 => table.normalized_mutual_info(mean()?, &mut stop).map_err(code)?,
            // (Exact: 0 where the agreement is that of chance; scikit-learn has the rounding error of a difference there)
            8 => table.adjusted_mutual_info(mean()?, Rule::Exact, &mut stop).map_err(code)?,
            9 => table.expected_mutual_info(&mut stop).map_err(code)?,
            _ => return Err(HOST),
        };
        call.give_f64s(vec![value])
    },
};
