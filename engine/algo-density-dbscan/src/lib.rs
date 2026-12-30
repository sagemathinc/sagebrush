//! DBSCAN with optional weights: core points, clusters, border points and noise, with labels numbered by the smallest core index.
//! The definitions, the arithmetic of `d <= eps` and the proofs are in SPEC.md.

mod exact;
mod grid;
mod metric;
mod pairs;
mod scan;
mod tree;
mod util;

use metric::{Chebyshev, IntSpace, Minkowski, Space, Sum};
use util::Ticker;

/// A distance on real coordinates.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Metric {
    Euclidean,
    Manhattan,
    Chebyshev,
    /// `p >= 1`; infinity is Chebyshev.
    Minkowski(f64),
}

/// How `d <= eps` is decided for f64 coordinates.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Arithmetic {
    /// The truth for the given f64 numbers (Euclidean, Manhattan, Chebyshev).
    Exact,
    /// Sums in f64 in coordinate order, compared with `eps*eps` or `eps`.
    Rounded,
}

/// The range search. The result does not depend on it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Search {
    Auto,
    Brute,
    Grid,
    Tree,
}

#[derive(Clone, Copy, Debug)]
pub struct Params {
    pub eps: f64,
    pub min_samples: usize,
    pub metric: Metric,
    pub arithmetic: Arithmetic,
    pub search: Search,
}

impl Params {
    /// Euclidean, exact comparison, automatic search.
    pub fn new(eps: f64, min_samples: usize) -> Self {
        Params { eps, min_samples, metric: Metric::Euclidean, arithmetic: Arithmetic::Exact, search: Search::Auto }
    }
}

/// A metric on integer points, given by the sum it compares with `eps^p`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum IntMetric {
    /// `sum |x_k - y_k|^p`, `p >= 1`: 1 is Manhattan, 2 is Euclidean.
    Power(u32),
    /// `max |x_k - y_k|`.
    Chebyshev,
}

/// `eps^p` (for Chebyshev: `eps`) as the rational `num/den`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct IntRadius {
    pub num: u128,
    pub den: u128,
}

/// Symmetric neighbour lists in compressed rows. With `distances`, an entry counts if its distance is `<= eps`; without, always.
#[derive(Clone, Copy, Debug)]
pub struct Graph<'a> {
    pub n: usize,
    pub indptr: &'a [usize],
    pub indices: &'a [usize],
    pub distances: Option<(&'a [f64], f64)>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Clustering {
    /// Cluster number of each point, -1 for noise.
    pub labels: Vec<i64>,
    /// Core points, ascending.
    pub core: Vec<usize>,
    pub n_clusters: usize,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    Shape,
    BadEps,
    BadMinSamples,
    BadP,
    /// Position in the coordinates, distances or weights.
    NonFinite(usize),
    Negative(usize),
    Asymmetric(usize, usize),
    Diagonal(usize),
    Duplicate(usize, usize),
    TooLarge,
    OutOfMemory,
    GridUnsupported,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape => f.write_str("the lengths of the input don't fit together"),
            Error::BadEps => f.write_str("eps must be a finite number > 0"),
            Error::BadMinSamples => f.write_str("min_samples must be at least 1 (and at most 2^53 with weights)"),
            Error::BadP => f.write_str("the Minkowski exponent must be at least 1"),
            Error::NonFinite(i) => write!(f, "the value at position {i} is not finite"),
            Error::Negative(i) => write!(f, "the distance at position {i} is negative"),
            Error::Asymmetric(i, j) => write!(f, "the distances of ({i}, {j}) and ({j}, {i}) differ"),
            Error::Diagonal(i) => write!(f, "the distance of point {i} to itself is not 0"),
            Error::Duplicate(i, j) => write!(f, "row {i} lists the neighbour {j} twice"),
            Error::TooLarge => f.write_str("the input is too large"),
            Error::OutOfMemory => f.write_str("not enough memory"),
            Error::GridUnsupported => f.write_str("the grid search can't be used for this input"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// Asked now and then in long loops; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = &'a mut dyn FnMut() -> bool;

fn admit(n: usize, min_samples: usize, weights: Option<&[f64]>) -> Result<(), Error> {
    if n >= u32::MAX as usize {
        return Err(Error::TooLarge);
    }
    if min_samples == 0 || (weights.is_some() && min_samples as u128 > 1 << 53) {
        return Err(Error::BadMinSamples);
    }
    if let Some(w) = weights {
        if w.len() != n {
            return Err(Error::Shape);
        }
        finite(w)?;
    }
    Ok(())
}

fn finite(v: &[f64]) -> Result<(), Error> {
    v.iter().position(|x| !x.is_finite()).map_or(Ok(()), |i| Err(Error::NonFinite(i)))
}

fn good_eps(eps: f64) -> Result<(), Error> {
    if eps > 0.0 && eps.is_finite() {
        Ok(())
    } else {
        Err(Error::BadEps)
    }
}

fn shape(len: usize, n: usize, d: usize) -> Result<(), Error> {
    if n > 0 && d == 0 {
        return Err(Error::Shape);
    }
    match n.checked_mul(d) {
        None => Err(Error::TooLarge),
        Some(m) if m != len => Err(Error::Shape),
        _ => Ok(()),
    }
}

/// DBSCAN of `n` points with `d` coordinates each, row by row in `points`.
// (inlined, so that a caller with one fixed `arithmetic` doesn't carry the searches compiled for the other)
#[inline]
pub fn dbscan(points: &[f64], n: usize, d: usize, params: &Params, weights: Option<&[f64]>, cancel: Cancel) -> Result<Clustering, Error> {
    good_eps(params.eps)?;
    let metric = match params.metric {
        Metric::Minkowski(p) if p.is_nan() || p < 1.0 => return Err(Error::BadP),
        Metric::Minkowski(1.0) => Metric::Manhattan,
        Metric::Minkowski(2.0) => Metric::Euclidean,
        Metric::Minkowski(p) if p.is_infinite() => Metric::Chebyshev,
        m => m,
    };
    admit(n, params.min_samples, weights)?;
    shape(points.len(), n, d)?;
    finite(points)?;
    if n == 0 {
        return Ok(Clustering { labels: vec![], core: vec![], n_clusters: 0 });
    }
    let exact = params.arithmetic == Arithmetic::Exact;
    let eps = params.eps;
    let safe = (metric::two_pow(-400)..=metric::two_pow(400)).contains(&eps);
    let grid_ok = safe || exact || metric != Metric::Euclidean;
    let job = Job { points, n, d, min: params.min_samples, search: params.search, weights, grid: grid_ok.then_some(eps) };
    let t = &mut Ticker::new(cancel);
    match metric {
        Metric::Euclidean if !exact => job.run(Sum::<true, false>::rounded(eps), t),
        Metric::Euclidean if safe => job.run(Sum::<true, false>::exact(eps, d), t),
        Metric::Euclidean => job.run(Sum::<true, true>::exact(eps, d), t),
        Metric::Manhattan if exact => job.run(Sum::<false, false>::exact(eps, d), t),
        Metric::Manhattan => job.run(Sum::<false, false>::rounded(eps), t),
        Metric::Chebyshev => job.run(Chebyshev::new(eps, exact), t),
        Metric::Minkowski(p) => job.run(Minkowski::new(eps, p), t),
    }
}

/// DBSCAN of integer points, with every comparison exact.
#[allow(clippy::too_many_arguments)]
pub fn dbscan_int(
    points: &[i64],
    n: usize,
    d: usize,
    metric: IntMetric,
    radius: IntRadius,
    min_samples: usize,
    search: Search,
    weights: Option<&[f64]>,
    cancel: Cancel,
) -> Result<Clustering, Error> {
    if radius.num == 0 || radius.den == 0 {
        return Err(Error::BadEps);
    }
    if metric == IntMetric::Power(0) {
        return Err(Error::BadP);
    }
    admit(n, min_samples, weights)?;
    shape(points.len(), n, d)?;
    if n == 0 {
        return Ok(Clustering { labels: vec![], core: vec![], n_clusters: 0 });
    }
    let job = Job { points, n, d, min: min_samples, search, weights, grid: None };
    job.run(IntSpace::new(metric, radius.num / radius.den), &mut Ticker::new(cancel))
}

/// DBSCAN from a full symmetric matrix of distances, `n*n` numbers.
pub fn dbscan_matrix(dist: &[f64], n: usize, eps: f64, min_samples: usize, weights: Option<&[f64]>, cancel: Cancel) -> Result<Clustering, Error> {
    good_eps(eps)?;
    admit(n, min_samples, weights)?;
    match n.checked_mul(n) {
        None => return Err(Error::TooLarge),
        Some(m) if m != dist.len() => return Err(Error::Shape),
        _ => {}
    }
    let t = &mut Ticker::new(cancel);
    for i in 0..n {
        t.tick(n)?;
        for j in 0..=i {
            let (a, b) = (dist[i * n + j], dist[j * n + i]);
            for (v, at) in [(a, i * n + j), (b, j * n + i)] {
                if !v.is_finite() {
                    return Err(Error::NonFinite(at));
                }
                if v < 0.0 {
                    return Err(Error::Negative(at));
                }
            }
            if a != b {
                return Err(Error::Asymmetric(j, i));
            }
        }
        if dist[i * n + i] != 0.0 {
            return Err(Error::Diagonal(i));
        }
    }
    scan::run(&mut pairs::Brute::new(n, 1, |i: usize, j: usize| dist[i * n + j] <= eps)?, n, min_samples, weights, t)
}

/// DBSCAN from symmetric neighbour lists.
pub fn dbscan_graph(graph: &Graph, min_samples: usize, weights: Option<&[f64]>, cancel: Cancel) -> Result<Clustering, Error> {
    if let Some((_, eps)) = graph.distances {
        good_eps(eps)?;
    }
    admit(graph.n, min_samples, weights)?;
    let t = &mut Ticker::new(cancel);
    scan::run(&mut pairs::Lists::new(graph, t)?, graph.n, min_samples, weights, t)
}

/// `Search::Auto` leaves the grid for the tree if it needs more pair tests than this per point, on average.
const GRID_PAIRS: u64 = 2048;

struct Job<'a, C> {
    points: &'a [C],
    n: usize,
    d: usize,
    min: usize,
    search: Search,
    weights: Option<&'a [f64]>,
    /// The radius, if a grid can be used.
    grid: Option<f64>,
}

impl<C: metric::Coord> Job<'_, C> {
    fn run<S: Space<C>>(&self, space: S, t: &mut Ticker) -> Result<Clustering, Error> {
        let Job { points, n, d, .. } = *self;
        let auto = self.search == Search::Auto;
        if self.search == Search::Brute || (auto && (n <= 64 || d > 16)) {
            let near = |i: usize, j: usize| space.near(&points[i * d..(i + 1) * d], &points[j * d..(j + 1) * d]);
            return scan::run(&mut pairs::Brute::new(n, d, near)?, n, self.min, self.weights, t);
        }
        if self.search == Search::Grid || (auto && d <= 3) {
            let plan = match self.grid {
                Some(eps) if d <= 3 => grid::Plan::new(points, d, eps, t)?,
                _ => None,
            };
            match plan {
                Some(p) if !auto || !p.coarse => {
                    let mut grid = grid::Grid::new(points, n, d, &space, p, t)?;
                    if !auto {
                        return scan::run(&mut grid, n, self.min, self.weights, t);
                    }
                    let enough = if self.weights.is_some() { usize::MAX } else { self.min };
                    if grid.least_pairs(enough, t)? <= GRID_PAIRS * n as u64 {
                        t.allow(GRID_PAIRS * points.len() as u64);
                        let r = scan::run(&mut grid, n, self.min, self.weights, t);
                        if !t.over {
                            return r;
                        }
                    }
                    // Crowded cells: start again with the tree.
                    (t.budget, t.over) = (None, false);
                }
                None if !auto => return Err(Error::GridUnsupported),
                _ => {}
            }
        }
        scan::run(&mut tree::Tree::new(points, n, d, &space, self.weights, t)?, n, self.min, self.weights, t)
    }
}
