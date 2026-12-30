//! HDBSCAN (engine/algo-density-hdbscan), for lib/_packs/density_hdbscan.py.

use ::hdbscan::{Clustering, Convention, Metric, Params, Path, Search, Selection};
use algohost::*;

fn code(e: ::hdbscan::Error) -> i32 {
    use ::hdbscan::Error::*;
    match e {
        Cancelled => STOPPED,
        OutOfMemory => MEMORY,
        // (settings that the Python file never asks for)
        Shape | Unsupported => HOST,
        BadMinClusterSize => own(0),
        BadMinSamples => own(1),
        BadAlpha => own(2),
        BadEpsilon => own(3),
        BadP => own(4),
        NotANumber(_) => own(5),
        Negative(_) => own(6),
        Asymmetric(..) => own(7),
        Diagonal(_) => own(8),
        TooFewPoints => own(9),
        TooLarge => own(10),
        Overflow => own(11),
    }
}

/// Cluster points, or what an exactly symmetric matrix of distances describes.  Array: n rows of d finite coordinates,
/// or the n by n matrix (d = 0).  Numbers: n, d, the metric (0 Euclidean, 1 Manhattan, 2 Chebyshev, 3 Minkowski) and its p,
/// min_cluster_size, min_samples, alpha, epsilon, 1 for the leaves, 1 if one cluster may be all, the largest cluster
/// (0: any), the convention (0 merged, 1 and 2 scikit-learn's trees and brute force).
/// Results: each row's label + 3 and membership; the edges of the spanning tree, their two ends and their weights.
pub const FIT: Kernel = Kernel {
    name: "hdbscan",
    what: "HDBSCAN",
    // For n points in d dimensions, usize of 4 bytes, by the vectors that live together (each reserved at its full length):
    //  - of the points: the search tree 8nd + 4n, 12 for each of its at most n/3 + 1 nodes and two boxes of d numbers in
    //    each; or for d > 10 the columns 8nd.  Later the columns (again): 8nd and two points 16d, which can't go where the
    //    first were once a small vector has taken a piece of that place.  The rows being finite, they aren't copied
    //    themselves; nor is a matrix, being symmetric.
    //  - always: labels 8n, rows 4n, core distances 8n and 8n (alpha), edges 16n: 44n.
    //  - while the tree is built: at most 76n, and 12 for each node; the heap of the k nearest 8k, k <= n.
    //  - the hierarchy 24n; while it is made 52n more.
    //  - the condensed tree 64n, while it is made 16n more.
    //  - the selection: 16n, and 123 for each of at most n clusters.
    //  - memberships 8n.
    //    The last stage has the most: 44 + 24 + 64 + 139 + 8 = 279n; then the results, when most of it is gone.
    // The rest up to 320n is for what the heap loses between vectors.
    need: |x, _| {
        let &[n, d, ..] = x else { return Need::default() };
        let nodes = n / 3.0 + 1.0;
        let boxes = if d <= 10.0 { 16.0 * d * nodes } else { 0.0 };
        Need {
            work: 16.0 * n * d + boxes + 320.0 * n + 16.0 * d + 8192.0,
            largest: (8.0 * n * d).max(boxes).max(64.0 * n),
            results: 28.0 * n,
        }
    },
    run: |call| {
        let [n, d, metric, p, min_cluster_size, min_samples, alpha, epsilon, leaf, single, largest, convention] = call.numbers()?;
        let params = Params {
            metric: *[Metric::Euclidean, Metric::Manhattan, Metric::Chebyshev, Metric::Minkowski(p)].get(metric as usize).ok_or(HOST)?,
            min_cluster_size: min_cluster_size as usize,
            min_samples: Some(min_samples as usize),
            alpha,
            epsilon,
            selection: if leaf == 1.0 { Selection::Leaf } else { Selection::Eom },
            allow_single_cluster: single == 1.0,
            max_cluster_size: (largest > 0.0).then_some(largest as usize),
            scale_core: false,
            convention: *[Convention::Merged, Convention::ScikitLearn(Path::Prims), Convention::ScikitLearn(Path::Brute)].get(convention as usize).ok_or(HOST)?,
            search: Search::Auto,
        };
        let x = call.f64s(0)?;
        let made = if d == 0.0 { ::hdbscan::hdbscan_matrix(&x, n as usize, &params, &mut stop) } else { ::hdbscan::hdbscan(&x, n as usize, d as usize, &params, &mut stop) };
        drop(x);
        let Clustering { labels, probabilities, mst, .. } = made.map_err(code)?;
        let (rows, edges) = (labels.len(), mst.len());
        call.give(Array::U32(labels.into_iter().map(|l| (l + 3) as u32).collect()), &[rows])?;
        call.give_f64s(probabilities)?;
        call.give(Array::U32(mst.iter().flat_map(|e| [e.a as u32, e.b as u32]).collect()), &[edges, 2])?;
        call.give_f64s(mst.iter().map(|e| e.weight).collect())
    },
};
