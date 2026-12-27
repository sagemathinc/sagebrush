//! HDBSCAN: core distances, a minimum spanning tree of the mutual reachability distance, the hierarchy, the condensed tree and the selection of clusters.
//! Definitions, guarantees and proofs are in SPEC.md.

mod boruvka;
mod condense;
mod hierarchy;
mod metric;
mod prim;
mod select;
mod util;

pub use condense::Row;
pub use hierarchy::Hierarchy;
use util::{filled, with_room, Ticker};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Metric {
    Euclidean,
    Manhattan,
    Chebyshev,
    /// `p >= 1`; infinity is Chebyshev.
    Minkowski(f64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Selection {
    /// The disjoint clusters with the largest total stability ("excess of mass").
    Eom,
    Leaf,
}

/// Which of scikit-learn's two ways to follow.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Path {
    /// `algorithm="kd_tree"` or `"ball_tree"`.
    Prims,
    /// `algorithm="brute"` and distance matrices.
    Brute,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Convention {
    /// Equal heights merge at once: independent of the order of the points and of the spanning tree.
    Merged,
    /// The binary tree and the rules of scikit-learn 1.9.1.
    ScikitLearn(Path),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Search {
    Auto,
    /// Prim's algorithm over all pairs.
    Prim,
    /// Boruvka's algorithm with a k-d tree; only for points and `Merged`.
    Tree,
}

#[derive(Clone, Copy, Debug)]
pub struct Params {
    pub metric: Metric,
    pub min_cluster_size: usize,
    /// None: `min_cluster_size`.
    pub min_samples: Option<usize>,
    pub alpha: f64,
    pub epsilon: f64,
    pub selection: Selection,
    pub allow_single_cluster: bool,
    pub max_cluster_size: Option<usize>,
    /// Whether `alpha` also divides the core distances (`Merged` only).
    pub scale_core: bool,
    pub convention: Convention,
    pub search: Search,
}

impl Default for Params {
    fn default() -> Self {
        Params {
            metric: Metric::Euclidean,
            min_cluster_size: 5,
            min_samples: None,
            alpha: 1.0,
            epsilon: 0.0,
            selection: Selection::Eom,
            allow_single_cluster: false,
            max_cluster_size: None,
            scale_core: false,
            convention: Convention::Merged,
            search: Search::Auto,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Edge {
    pub a: usize,
    pub b: usize,
    pub weight: f64,
}

/// Everything but `labels`, `probabilities` and `rows` numbers the usable points 0, 1, ...: point `i` is the input row `rows[i]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Clustering {
    /// Cluster, or -1 noise, -2 a row with an infinity, -3 a row with a NaN.
    pub labels: Vec<i64>,
    pub probabilities: Vec<f64>,
    pub rows: Vec<usize>,
    pub core_distances: Vec<f64>,
    pub mst: Vec<Edge>,
    pub hierarchy: Hierarchy,
    pub condensed: Vec<Row>,
    /// By cluster number minus the number of points; the root is first.
    pub stabilities: Vec<f64>,
    /// Cluster numbers, ascending: `selected[l]` has label `l`.
    pub selected: Vec<usize>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    Shape,
    BadMinClusterSize,
    BadMinSamples,
    BadAlpha,
    BadEpsilon,
    BadP,
    NotANumber(usize),
    Negative(usize),
    Asymmetric(usize, usize),
    Diagonal(usize),
    TooFewPoints,
    TooLarge,
    Overflow,
    OutOfMemory,
    Unsupported,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape => f.write_str("the lengths of the input don't fit together"),
            Error::BadMinClusterSize => f.write_str("min_cluster_size must be at least 2"),
            Error::BadMinSamples => f.write_str("min_samples must be between 1 and the number of points without NaN or infinity"),
            Error::BadAlpha => f.write_str("alpha must be a finite number > 0"),
            Error::BadEpsilon => f.write_str("epsilon must be a finite number >= 0"),
            Error::BadP => f.write_str("the Minkowski exponent must be at least 1"),
            Error::NotANumber(i) => write!(f, "the distance at position {i} is NaN"),
            Error::Negative(i) => write!(f, "the distance at position {i} is negative"),
            Error::Asymmetric(i, j) => write!(f, "the distances of ({i}, {j}) and ({j}, {i}) differ by more than rounding"),
            Error::Diagonal(i) => write!(f, "the distance of point {i} to itself is not 0"),
            Error::TooFewPoints => f.write_str("at least two points without NaN or infinity are needed"),
            Error::TooLarge => f.write_str("the input is too large"),
            Error::Overflow => f.write_str("a distance is larger than the largest f64"),
            Error::OutOfMemory => f.write_str("not enough memory"),
            Error::Unsupported => f.write_str("the tree search needs points and the convention Merged"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// Asked now and then in long loops; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

/// The largest relative difference of two entries that should be equal.
const ASYMMETRY: f64 = 1e-9;
/// Above this dimension `Auto` compares all pairs.
const TREE_DIMENSION: usize = 10;

fn admit(p: &Params) -> Result<Metric, Error> {
    if p.min_cluster_size < 2 {
        return Err(Error::BadMinClusterSize);
    }
    if !(p.alpha > 0.0 && p.alpha.is_finite()) {
        return Err(Error::BadAlpha);
    }
    if !(p.epsilon >= 0.0 && p.epsilon.is_finite()) {
        return Err(Error::BadEpsilon);
    }
    match p.metric {
        Metric::Minkowski(q) if q.is_nan() || q < 1.0 => Err(Error::BadP),
        Metric::Minkowski(1.0) => Ok(Metric::Manhattan),
        Metric::Minkowski(2.0) => Ok(Metric::Euclidean),
        Metric::Minkowski(q) if q.is_infinite() => Ok(Metric::Chebyshev),
        m => Ok(m),
    }
}

fn samples(p: &Params, n: usize) -> Result<usize, Error> {
    if n < 2 {
        return Err(Error::TooFewPoints);
    }
    // Node numbers go up to 2n.
    if n >= u32::MAX as usize / 2 {
        return Err(Error::TooLarge);
    }
    let k = p.min_samples.unwrap_or(p.min_cluster_size);
    if k == 0 || k > n {
        return Err(Error::BadMinSamples);
    }
    Ok(k)
}

/// HDBSCAN of `n` points with `d` coordinates each, row by row in `points`.
pub fn hdbscan(points: &[f64], n: usize, d: usize, params: &Params, cancel: Cancel) -> Result<Clustering, Error> {
    let metric = admit(params)?;
    if n > 0 && d == 0 {
        return Err(Error::Shape);
    }
    if n.checked_mul(d).ok_or(Error::TooLarge)? != points.len() {
        return Err(Error::Shape);
    }
    let merged = params.convention == Convention::Merged;
    if params.search == Search::Tree && !merged {
        return Err(Error::Unsupported);
    }
    let t = &mut Ticker::new(cancel);
    let mut state = filled(n, 0i64)?;
    let mut rows = with_room(n)?;
    for i in 0..n {
        t.tick(d)?;
        let x = &points[i * d..(i + 1) * d];
        if x.iter().any(|v| v.is_nan()) {
            state[i] = -3;
        } else if x.iter().any(|v| v.is_infinite()) {
            state[i] = -2;
        } else {
            rows.push(i);
        }
    }
    let kept;
    let points = if rows.len() == n {
        points
    } else {
        let mut v = with_room(rows.len() * d)?;
        for &i in &rows {
            t.tick(d)?;
            v.extend_from_slice(&points[i * d..(i + 1) * d]);
        }
        kept = v;
        &kept[..]
    };
    let k = samples(params, rows.len())?;
    let space = metric::Space { metric, d };
    let low = d <= TREE_DIMENSION;
    let tree = if params.search == Search::Tree || (params.search == Search::Auto && low) { Some(boruvka::Tree::new(points, space, t)?) } else { None };
    let mut core = match &tree {
        Some(tree) => tree.core_distances(k, t)?,
        None => prim::core_distances(&mut prim::Columns::new(points, space, t)?, rows.len(), k, t)?,
    };
    let raw = with_scaled(&mut core, params)?;
    let edges = match &tree {
        Some(tree) if merged => tree.spanning_tree(&core, params.alpha, t)?,
        _ => {
            drop(tree);
            prim::spanning_tree(&mut prim::Columns::new(points, space, t)?, &core, params.alpha, t)?
        }
    };
    // An infinite core distance shows here too: every point has an edge, not lighter than its core distance.
    if edges.iter().any(|e| e.weight.is_infinite()) {
        return Err(Error::Overflow);
    }
    finish(params, state, rows, raw.unwrap_or(core), edges, t)
}

/// HDBSCAN from a full matrix of distances, `n*n` numbers; `+inf` means no connection.
/// Two entries (i, j) and (j, i) may differ by 1e-9 of the larger one, which then counts for both.
pub fn hdbscan_matrix(dist: &[f64], n: usize, params: &Params, cancel: Cancel) -> Result<Clustering, Error> {
    admit(params)?;
    if n.checked_mul(n).ok_or(Error::TooLarge)? != dist.len() {
        return Err(Error::Shape);
    }
    if params.search == Search::Tree {
        return Err(Error::Unsupported);
    }
    let k = samples(params, n)?;
    let t = &mut Ticker::new(cancel);
    let mut symmetric = true;
    for i in 0..n {
        t.tick(n)?;
        for j in 0..=i {
            let (a, b) = (dist[i * n + j], dist[j * n + i]);
            for (v, at) in [(a, i * n + j), (b, j * n + i)] {
                if v.is_nan() {
                    return Err(Error::NotANumber(at));
                }
                if v < 0.0 {
                    return Err(Error::Negative(at));
                }
            }
            let larger = a.max(b);
            if a != b {
                if larger.is_infinite() || larger - a.min(b) > ASYMMETRY * larger {
                    return Err(Error::Asymmetric(j, i));
                }
                symmetric = false;
            }
            if larger.is_finite() && (larger / params.alpha).is_infinite() {
                return Err(Error::Overflow);
            }
        }
        if dist[i * n + i] != 0.0 {
            return Err(Error::Diagonal(i));
        }
    }
    let changed;
    let dist = if symmetric {
        dist
    } else {
        let mut m = with_room(n * n)?;
        for i in 0..n {
            t.tick(n)?;
            m.extend((0..n).map(|j| dist[i * n + j].max(dist[j * n + i])));
        }
        changed = m;
        &changed[..]
    };
    let mut source = prim::Matrix::new(dist, n)?;
    let mut core = prim::core_distances(&mut source, n, k, t)?;
    let raw = with_scaled(&mut core, params)?;
    let edges = prim::spanning_tree(&mut source, &core, params.alpha, t)?;
    let mut rows = with_room(n)?;
    rows.extend(0..n);
    finish(params, filled(n, 0)?, rows, raw.unwrap_or(core), edges, t)
}

/// Divides the core distances by alpha if the convention says so; then answers the original ones.
fn with_scaled(core: &mut [f64], p: &Params) -> Result<Option<Vec<f64>>, Error> {
    let scale = match p.convention {
        Convention::Merged => p.scale_core,
        Convention::ScikitLearn(path) => path == Path::Brute,
    };
    if !scale || p.alpha == 1.0 {
        return Ok(None);
    }
    let mut raw = with_room(core.len())?;
    raw.extend_from_slice(core);
    core.iter_mut().for_each(|c| *c /= p.alpha);
    Ok(Some(raw))
}

fn finish(p: &Params, mut labels: Vec<i64>, rows: Vec<usize>, core_distances: Vec<f64>, mst: Vec<Edge>, t: &mut Ticker) -> Result<Clustering, Error> {
    let hierarchy = hierarchy::build(&mst, p.convention, t)?;
    let condensed = condense::condense(&hierarchy, p.min_cluster_size, t)?;
    let flat = select::select(&condensed, rows.len(), p, t)?;
    let mut probabilities = filled(labels.len(), 0.0)?;
    for (l, m) in labels.iter().zip(&mut probabilities) {
        if *l == -3 {
            *m = f64::NAN;
        }
    }
    for (i, &row) in rows.iter().enumerate() {
        labels[row] = flat.labels[i];
        probabilities[row] = flat.memberships[i];
    }
    Ok(Clustering { labels, probabilities, rows, core_distances, mst, hierarchy, condensed, stabilities: flat.stabilities, selected: flat.selected })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::util::requests;

    /// Each loop asks for itself. The bounds lie a little below the numbers counted, 100, 608, 1738, 98, 13, 108, 11, 1, 5, 1: the order that `select_nth_unstable_by` leaves inside a leaf, which another
    /// version of Rust may change, moves the third by up to 6; a loop that no longer asks takes more away than the bounds allow. Not noticed: single requests before a pass over all points, one or two in each round of the tree search and one in `hierarchy::build`.
    #[test]
    fn requests_of_each_loop() {
        let n = 200_000;
        let mut state = 1u64;
        let points: Vec<f64> = (0..2 * n)
            .map(|_| {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                (state >> 11) as f64
            })
            .collect();
        let space = metric::Space { metric: Metric::Euclidean, d: 2 };
        let mut counted = vec![];
        let (mut tree, mut core, mut edges) = (None, vec![], vec![]);
        counted.push(requests(|t| Ok(tree = Some(boruvka::Tree::new(&points, space, t)?))));
        let tree = tree.unwrap();
        counted.push(requests(|t| Ok(core = tree.core_distances(5, t)?)));
        counted.push(requests(|t| Ok(edges = tree.spanning_tree(&core, 1.0, t)?)));
        // Different heights, equal heights, and the binary tree.
        let mut flat = edges.clone();
        flat.iter_mut().for_each(|e| e.weight = 1.0);
        let mut h = None;
        for (edges, convention) in [(&flat, Convention::Merged), (&edges, Convention::ScikitLearn(Path::Prims)), (&edges, Convention::Merged)] {
            counted.push(requests(|t| Ok(h = Some(hierarchy::build(edges, convention, t)?))));
        }
        // Clusters of 5 points, and one that everything falls out of.
        let h = h.unwrap();
        for m in [5, n / 3] {
            let mut rows = vec![];
            counted.push(requests(|t| Ok(rows = condense::condense(&h, m, t)?)));
            counted.push(requests(|t| select::select(&rows, n, &Params::default(), t).map(|_| ())));
        }
        let least = [99, 600, 1720, 92, 12, 102, 10, 1, 5, 1];
        assert!(counted.iter().zip(&least).all(|(c, l)| c >= l), "{counted:?}, at least {least:?} expected");
    }
}
