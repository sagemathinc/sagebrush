//! Alpha shapes in the plane and in space, with the whole filtration, by exact decisions. See SPEC.md.
//!
//! ```
//! use al_c_alpha_shape::{never, Filtration, Limits, ShapeOptions};
//! let square = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
//! let f = Filtration::new(&square, &Limits::default(), &never).unwrap();
//! let s = f.shape(1.0, &ShapeOptions::default(), &never).unwrap();
//! assert_eq!((s.measure, s.boundary_measure, s.num_regions()), (1.0, 4.0, 1));
//! ```
mod cloud;
mod complex;
mod delaunay;
mod num;
mod query;
mod rank;
mod ring;
mod shape;

pub use cloud::Scalar;
pub use complex::{AlphaComplex, Faces, Status};
pub use num::{Frac, Round};
pub use query::nearest;
pub use shape::Shape;

use cloud::Cloud;
use delaunay::{filled, reserve, sort_asking, Mesh, Ticker, NONE, PIECE};
pub use delaunay::usual_simplices;
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    BadDimension,
    NotFinite { index: usize },
    TooManyPoints,
    TooManySimplices,
    /// The fractions to compare take more than `Limits::exact_bytes`.
    ExactBytes,
    OutOfMemory,
    BadAlpha,
    BadThreshold,
    /// No critical value with this number.
    BadIndex,
    /// The points lie on a line or plane.
    Degenerate,
    Cancelled,
    /// A state that the proofs exclude.
    Internal,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::BadDimension => f.write_str("the dimension must be 2 or 3"),
            Error::NotFinite { index } => write!(f, "point {index} has a coordinate that is not finite"),
            Error::TooManyPoints => f.write_str("more than 2^31 - 2 points"),
            Error::TooManySimplices => f.write_str("the triangulation has more simplices than allowed"),
            Error::ExactBytes => f.write_str("the exact fractions take more memory than allowed"),
            Error::OutOfMemory => f.write_str("not enough memory"),
            Error::BadAlpha => f.write_str("alpha must be a number >= 0"),
            Error::BadThreshold => f.write_str("a threshold must be a number >= 0"),
            Error::BadIndex => f.write_str("no critical value has this number"),
            Error::Degenerate => f.write_str("the points lie in a line or plane"),
            Error::Cancelled => f.write_str("cancelled"),
            Error::Internal => f.write_str("internal error"),
        }
    }
}
impl std::error::Error for Error {}

/// A cancel function that never cancels.
pub fn never() -> bool {
    false
}

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// Simplices at one time, unbounded ones and freed slots included (32 bytes and more each). At most 2^31 - 1 counts, the
    /// range of their numbers, and that is the default: for a caller who must say beforehand how much memory is needed.
    pub max_simplices: usize,
    /// The most memory for the exact fractions of nearly equal radii, by a bound of what they take; no limit by default.
    pub exact_bytes: usize,
}
impl Default for Limits {
    fn default() -> Self {
        Limits { max_simplices: (1 << 31) - 1, exact_bytes: usize::MAX }
    }
}

/// First holes of measure <= `hole_threshold` are filled, then regions of measure <= `region_threshold` dropped.
#[derive(Clone, Copy, Debug, Default)]
pub struct ShapeOptions {
    pub hole_threshold: f64,
    pub region_threshold: f64,
}

/// The largest number of input points: the range of the numbers for them and for the steps.
pub const MAX_POINTS: usize = (1 << 31) - 2;

/// All alpha shapes of a point set.
pub struct Filtration<S, const D: usize> {
    cloud: Cloud<S>,
    /// input index of each distinct point
    name: Vec<u32>,
    /// distinct point of each input index
    distinct: Vec<u32>,
    mesh: Mesh,
    /// for each simplex the number of its critical value
    rank: Vec<u32>,
    /// for each critical value one simplex
    critical: Vec<u32>,
    meter: shape::Meter<D>,
    degenerate: bool,
    all_points: Option<u32>,
    one_region: Option<u32>,
}

impl<S: Scalar, const D: usize> Filtration<S, D> {
    pub fn new(points: &[[S; D]], limits: &Limits, cancel: &dyn Fn() -> bool) -> Result<Self, Error> {
        if D != 2 && D != 3 {
            return Err(Error::BadDimension);
        }
        if points.len() > MAX_POINTS {
            return Err(Error::TooManyPoints);
        }
        let tick = &mut Ticker::new(cancel);
        let mut all: Vec<([S; 3], u32)> = Vec::new();
        reserve(&mut all, points.len())?;
        for (i, p) in points.iter().enumerate() {
            tick.tick()?;
            let mut q = [S::zero(); 3];
            for (q, x) in q.iter_mut().zip(p) {
                if !x.finite() {
                    return Err(Error::NotFinite { index: i });
                }
                *q = x.clean();
            }
            all.push((q, i as u32));
        }
        sort_asking(&mut all, PIECE, tick, &|a, b| a.0.partial_cmp(&b.0).unwrap_or(Ordering::Equal).then(a.1.cmp(&b.1)))?;
        let (mut pts, mut name, mut distinct) = (Vec::new(), Vec::new(), filled(0, all.len())?);
        reserve(&mut pts, all.len())?;
        reserve(&mut name, all.len())?;
        for (q, i) in &all {
            tick.tick()?;
            if pts.last() != Some(q) {
                pts.push(*q);
                name.push(*i);
            }
            distinct[*i as usize] = pts.len() as u32 - 1;
        }
        drop(all);
        let cloud = Cloud::new(pts);
        tick.suit(&cloud);
        let mesh = delaunay::delaunay::<S, D>(&cloud, limits, tick)?;
        let degenerate = mesh.is_none();
        let mesh = mesh.unwrap_or(Mesh { v: Vec::new(), nb: Vec::new() });
        let r = rank::rank(
            mesh.v.len(),
            |t| complex::enclose(&cloud, D, &mesh.v[t as usize]),
            |t| complex::exact(&cloud, D, &mesh.v[t as usize]),
            limits.exact_bytes,
            tick,
        )?;
        let meter = shape::Meter::new(&cloud);
        let mut f = Filtration {
            cloud,
            name,
            distinct,
            mesh,
            rank: r.rank,
            critical: r.item,
            meter,
            degenerate,
            all_points: None,
            one_region: None,
        };
        f.landmarks(tick)?;
        Ok(f)
    }

    /// The first ranks at which all points are covered, and also one region is left.
    fn landmarks(&mut self, tick: &mut Ticker) -> Result<(), Error> {
        if self.degenerate {
            return Ok(());
        }
        let mut first = filled(NONE, self.name.len())?;
        for (v, &r) in self.mesh.v.iter().zip(&self.rank) {
            tick.tick()?;
            for &x in &v[..=D] {
                let y = &mut first[x as usize];
                *y = (*y).min(r);
            }
        }
        let all = first.iter().copied().max().unwrap_or(0);
        drop(first);
        self.all_points = Some(all);
        // simplices in the order of their ranks; union-find through the facets
        let m = self.rank.len();
        let mut order: Vec<u32> = Vec::new();
        reserve(&mut order, m)?;
        order.extend(0..m as u32);
        sort_asking(&mut order, PIECE, tick, &|&s, &t| self.rank[s as usize].cmp(&self.rank[t as usize]))?;
        let mut parent: Vec<u32> = Vec::new();
        reserve(&mut parent, m)?;
        parent.extend(0..m as u32);
        fn find(p: &mut [u32], mut x: u32) -> u32 {
            while p[x as usize] != x {
                p[x as usize] = p[p[x as usize] as usize];
                x = p[x as usize];
            }
            x
        }
        let mut regions = 0i64;
        for (i, &t) in order.iter().enumerate() {
            tick.tick()?;
            let r = self.rank[t as usize];
            regions += 1;
            for &x in &self.mesh.nb[t as usize][..=D] {
                // each facet is used once: by the later simplex, or both ways within a rank (harmless)
                if x != NONE && self.rank[x as usize] <= r {
                    let (a, b) = (find(&mut parent, t), find(&mut parent, x));
                    if a != b {
                        // x may come later in the same rank and be counted only then: the number is
                        // right at the end of each rank, and may be negative before
                        parent[a.max(b) as usize] = a.min(b);
                        regions -= 1;
                    }
                }
            }
            let last = order.get(i + 1).is_none_or(|&u| self.rank[u as usize] != r);
            if last && r >= all && regions == 1 {
                self.one_region = Some(r);
                break;
            }
        }
        Ok(())
    }

    /// The points do not span the plane or space; all shapes are empty.
    pub fn is_degenerate(&self) -> bool {
        self.degenerate
    }
    pub fn num_distinct_points(&self) -> usize {
        self.name.len()
    }
    /// The smallest input index of the same point.
    pub fn representative(&self, i: usize) -> Option<u32> {
        self.distinct.get(i).map(|&d| self.name[d as usize])
    }
    /// Full-dimensional simplices of the triangulation.
    pub fn num_simplices(&self) -> usize {
        self.mesh.v.len()
    }
    /// The D+1 vertices of simplex t, positively oriented.
    pub fn simplex(&self, t: usize) -> Option<[u32; 4]> {
        self.mesh.v.get(t).map(|v| v.map(|x| if x == NONE { NONE } else { self.name[x as usize] }))
    }
    /// The number of the critical value (circumradius) of simplex t.
    pub fn simplex_rank(&self, t: usize) -> Option<u32> {
        self.rank.get(t).copied()
    }
    pub fn num_critical(&self) -> usize {
        self.critical.len()
    }
    pub(crate) fn unscale(&self, mut f: Frac) -> Frac {
        f.exp += 2 * self.cloud.k as i64;
        f
    }
    /// The square of critical value k, exactly.
    pub fn critical_squared(&self, k: usize) -> Result<Frac, Error> {
        let &t = self.critical.get(k).ok_or(Error::BadIndex)?;
        Ok(self.unscale(complex::exact(&self.cloud, D, &self.mesh.v[t as usize])))
    }
    /// The smallest f64 that is >= critical value k.
    pub fn critical_alpha(&self, k: usize) -> Result<f64, Error> {
        let &t = self.critical.get(k).ok_or(Error::BadIndex)?;
        Ok(complex::radius_up(&self.cloud, D, &self.mesh.v[t as usize]))
    }
    /// All of them, ascending.
    pub fn critical_alphas(&self, cancel: &dyn Fn() -> bool) -> Result<Vec<f64>, Error> {
        let mut tick = self.ticker(cancel);
        let mut v = Vec::new();
        reserve(&mut v, self.critical.len())?;
        for k in 0..self.critical.len() {
            tick.tick()?;
            v.push(self.critical_alpha(k)?);
        }
        Ok(v)
    }
    /// The number of the first critical value at which every distinct point is a vertex of the shape.
    pub fn critical_all_points(&self) -> Option<usize> {
        self.all_points.map(|k| k as usize)
    }
    /// The number of the first critical value at which, in addition, there is one region.
    pub fn critical_one_region(&self) -> Option<usize> {
        self.one_region.map(|k| k as usize)
    }
    /// How many critical values are <= alpha (exact comparison).
    pub fn count_critical(&self, alpha: f64) -> Result<usize, Error> {
        if alpha.is_nan() || alpha < 0.0 {
            return Err(Error::BadAlpha);
        }
        if alpha == f64::INFINITY {
            return Ok(self.critical.len());
        }
        let a = Frac::square_of(alpha);
        let (mut lo, mut hi) = (0, self.critical.len());
        while lo < hi {
            let mid = lo + (hi - lo) / 2;
            if self.critical_squared(mid)?.compare(&a) == Ordering::Greater {
                hi = mid;
            } else {
                lo = mid + 1;
            }
        }
        Ok(lo)
    }
    fn make(&self, ranks: usize, o: &ShapeOptions, cancel: &dyn Fn() -> bool) -> Result<Shape, Error> {
        for t in [o.hole_threshold, o.region_threshold] {
            if t.is_nan() || t < 0.0 {
                return Err(Error::BadThreshold);
            }
        }
        shape::build(self, ranks as u32, o, &mut self.ticker(cancel))
    }
    fn ticker<'a>(&self, cancel: &'a dyn Fn() -> bool) -> Ticker<'a> {
        let mut t = Ticker::new(cancel);
        t.suit(&self.cloud);
        t
    }
    /// The alpha shape.
    pub fn shape(&self, alpha: f64, options: &ShapeOptions, cancel: &dyn Fn() -> bool) -> Result<Shape, Error> {
        self.make(self.count_critical(alpha)?, options, cancel)
    }
    /// The shape at the exact critical value k.
    pub fn shape_at(&self, k: usize, options: &ShapeOptions, cancel: &dyn Fn() -> bool) -> Result<Shape, Error> {
        if k >= self.critical.len() {
            return Err(Error::BadIndex);
        }
        self.make(k + 1, options, cancel)
    }
    /// Every simplex of every dimension with its interval.
    pub fn alpha_complex(&self, cancel: &dyn Fn() -> bool) -> Result<AlphaComplex<'_, S, D>, Error> {
        complex::build(self, &mut self.ticker(cancel))
    }
}

/// `Frac` has no public way to break den > 0:
/// ```compile_fail
/// let mut f = al_c_alpha_shape::Frac::zero();
/// f.exp = i64::MAX;
/// ```
#[cfg(doctest)]
struct FracIsClosed;
