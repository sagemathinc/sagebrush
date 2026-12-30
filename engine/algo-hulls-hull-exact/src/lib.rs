//! Exact convex hulls of points in the plane and in 3-space (SPEC.md).
//!
//! ```
//! use hull_exact::{hull, Coords, Options};
//! let cube: Vec<i64> = (0..8).flat_map(|i| [i & 1, i >> 1 & 1, i >> 2 & 1]).collect();
//! let h = hull(Coords::I64(&cube), 3, &Options::default(), &mut || false).unwrap();
//! assert_eq!(h.f_vector, [1, 8, 12, 6, 1]);
//! assert_eq!(h.measures.unwrap().volume_f64, 1.0);
//! ```
//!
//! The helpers of `num` expect checked arguments (no denominator 0), so they are not public:
//! ```compile_fail,E0603
//! use hull_exact::num;
//! ```

mod assemble;
mod frame;
mod hull2;
mod hull3;
mod num;
mod surface;

pub use frame::{candidates, exponents};
pub use hull3::Work;
pub use sagebrush_bigint::{BigInt, BigRational};
pub use surface::{surface, Surface};

/// The largest number of points that the numbering holds.  Points have 32-bit numbers, of which the last means "none".  In
/// space the half-edges have too: three for each of fewer than 3n triangles (at most 2n - 4 of a hull, and those of
/// one insertion, made before the ones they replace are given back).
pub const fn max_points(dim: usize) -> usize {
    match dim {
        2 => u32::MAX as usize - 1,
        _ => u32::MAX as usize / 9,
    }
}

/// The coordinates, point after point.
#[derive(Clone, Copy, Debug)]
pub enum Coords<'a> {
    I64(&'a [i64]),
    F64(&'a [f64]),
    Rat(&'a [BigRational]),
}

impl Coords<'_> {
    pub fn len(&self) -> usize {
        match self {
            Coords::I64(v) => v.len(),
            Coords::F64(v) => v.len(),
            Coords::Rat(v) => v.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum HullError {
    Dimension(usize),
    Length,
    NotFinite(usize),
    Denominator(usize),
    TooManyPoints(usize),
    Cancelled,
    Internal(&'static str),
}

impl std::fmt::Display for HullError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            HullError::Dimension(d) => write!(f, "the dimension must be 2 or 3, not {d}"),
            HullError::Length => write!(f, "the number of coordinates is not a multiple of the dimension"),
            HullError::NotFinite(i) => write!(f, "coordinate {i} is not finite"),
            HullError::Denominator(i) => write!(f, "coordinate {i} has a denominator that is not positive"),
            HullError::TooManyPoints(n) => write!(f, "{n} points are too many"),
            HullError::Cancelled => write!(f, "cancelled"),
            HullError::Internal(s) => write!(f, "internal error: {s}"),
        }
    }
}

impl std::error::Error for HullError {}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// The seed of the insertion order in 3-space; the result does not depend on it.
    pub seed: u64,
    pub measures: bool,
    pub lattice: bool,
    pub boundary: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options { seed: 1, measures: true, lattice: true, boundary: true }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Facet {
    pub cycle: Vec<u32>,
    pub normal: Vec<BigInt>,
    pub offset: BigRational,
    pub area_squared: BigRational,
    pub area: f64,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Edge {
    pub vertices: [u32; 2],
    pub facets: Option<[u32; 2]>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Lattice {
    pub levels: Vec<Vec<Vec<u32>>>,
    pub covers: Vec<Vec<[u32; 2]>>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Measures {
    pub volume: BigRational,
    pub volume_f64: f64,
    pub measure_squared: BigRational,
    pub measure_f64: f64,
    pub centroid: Vec<BigRational>,
    pub centroid_f64: Vec<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct BoundaryPoint {
    pub index: usize,
    pub dim: u32,
    pub face: u32,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Hull {
    pub dim: usize,
    pub rank: i32,
    pub vertices: Vec<usize>,
    pub cycle: Vec<u32>,
    pub normal: Option<Vec<BigInt>>,
    pub facets: Vec<Facet>,
    pub edges: Vec<Edge>,
    pub f_vector: Vec<u64>,
    pub lattice: Option<Lattice>,
    pub equations: Vec<Vec<BigRational>>,
    pub measures: Option<Measures>,
    pub boundary: Option<Vec<BoundaryPoint>>,
}

/// The caller's cancel check.
pub(crate) struct Stop<'c> {
    f: &'c mut dyn FnMut() -> bool,
    /// The steps since the last ask, of all loops together: a counter for each loop would let many short inner
    /// loops pass without an ask.
    steps: usize,
}

/// The most steps between two asks.
pub(crate) const STEPS: usize = 1024;

impl<'c> Stop<'c> {
    fn new(f: &'c mut dyn FnMut() -> bool) -> Self {
        Stop { f, steps: 0 }
    }
    /// Before one step of a loop.
    #[inline]
    fn step(&mut self) -> Result<(), HullError> {
        self.steps(1)
    }
    /// Before k <= STEPS steps.
    #[inline]
    fn steps(&mut self, k: usize) -> Result<(), HullError> {
        if self.steps + k > STEPS {
            self.now()?;
        }
        self.steps += k;
        Ok(())
    }
    /// Before an operation on exact numbers; `long`: they may be long.
    fn exact(&mut self, long: bool) -> Result<(), HullError> {
        if long {
            self.now()
        } else {
            self.step()
        }
    }
    fn now(&mut self) -> Result<(), HullError> {
        self.steps = 0;
        if (self.f)() {
            Err(HullError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// The length of the runs that `sort` leaves to the standard library.
const RUN: usize = 1 << 14;

/// Sort, asking for a stop on the way: runs by the standard library, which can't be interrupted, then merged in pairs.
/// Equal elements may change places.
pub(crate) fn sort<T: Clone>(v: &mut Vec<T>, stop: &mut Stop, cmp: impl Fn(&T, &T) -> std::cmp::Ordering) -> Result<(), HullError> {
    for run in v.chunks_mut(RUN) {
        stop.now()?;
        run.sort_unstable_by(&cmp);
    }
    let n = v.len();
    if n <= RUN {
        return Ok(());
    }
    let mut out: Vec<T> = Vec::with_capacity(n);
    let mut width = RUN;
    while width < n {
        out.clear();
        for pair in v.chunks(2 * width) {
            let (mut a, mut b) = pair.split_at(width.min(pair.len()));
            while let (Some(x), Some(y)) = (a.first(), b.first()) {
                stop.step()?;
                if cmp(y, x).is_lt() {
                    out.push(y.clone());
                    b = &b[1..];
                } else {
                    out.push(x.clone());
                    a = &a[1..];
                }
            }
            out.extend_from_slice(a);
            out.extend_from_slice(b);
        }
        std::mem::swap(v, &mut out);
        width *= 2;
    }
    Ok(())
}

/// The convex hull (SPEC.md).  `cancel` is asked as SPEC.md, "Cancel", says; when it returns true the call ends with
/// `HullError::Cancelled`.
pub fn hull(points: Coords, dim: usize, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Hull, HullError> {
    hull_counted(points, dim, options, cancel).map(|x| x.0)
}

/// As [`hull`], with the counts of the 3-dimensional algorithm (zero when it did not run).
pub fn hull_counted(
    points: Coords,
    dim: usize,
    options: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<(Hull, Work), HullError> {
    let mut stop = Stop::new(cancel);
    let mut fr = frame::Frame::new(points, dim, &mut stop)?;
    let mut work = Work::default();
    let (rank, raw) = if dim == 2 {
        let raw = hull2::planar(&fr, 0, 1, options.boundary, &mut stop)?;
        (raw.vertices.len().min(3) as i32 - 1, raw)
    } else {
        match hull3::span(&fr, &mut stop)? {
            hull3::Span::Line => {
                let n = fr.len() as u32;
                let vertices = if n < 2 { (0..n).collect() } else { vec![0, n - 1] };
                (vertices.len() as i32 - 1, hull2::Raw { vertices, cycles: vec![], rest: vec![] })
            }
            hull3::Span::Plane([a, b, c]) => {
                // project along the first axis on which the normal is not 0: this keeps the orientation as seen
                // from the side of the normal with a positive entry there
                let (i, j) = if fr.orient2(a, b, c, 1, 2) != 0 {
                    (1, 2)
                } else if fr.orient2(a, b, c, 2, 0) != 0 {
                    (2, 0)
                } else {
                    (0, 1)
                };
                (2, hull2::planar(&fr, i, j, options.boundary, &mut stop)?)
            }
            hull3::Span::Space(s) => {
                let (raw, w) = hull3::solid(&mut fr, s, options.seed, options.boundary, &mut stop)?;
                work = w;
                (3, raw)
            }
        }
    };
    assemble::assemble(&fr, rank, raw, options, &mut stop).map(|h| (h, work))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn point_limits() {
        assert_eq!((max_points(2), max_points(3)), (4_294_967_294, 477_218_588));
        assert!(9 * max_points(3) as u64 <= u32::MAX as u64);
        for dim in [2, 3] {
            let n = max_points(dim);
            assert_eq!(frame::count(n, dim), Ok(()));
            assert_eq!(frame::count(n + 1, dim), Err(HullError::TooManyPoints(n + 1)));
        }
    }

    #[test]
    fn sorting_in_runs() {
        let mut x = 1u64;
        for n in [0, 1, RUN - 1, RUN, RUN + 1, 2 * RUN, 2 * RUN + 1, 5 * RUN + 7] {
            let mut v: Vec<(u64, usize)> = Vec::new();
            for i in 0..n {
                x = x * 48271 % 0x7fff_ffff;
                v.push((x % 1000, i));
            }
            let start = v.clone();
            let mut want = v.clone();
            want.sort_unstable();
            let asks = std::cell::Cell::new(0);
            let mut f = || {
                asks.set(asks.get() + 1);
                false
            };
            sort(&mut v, &mut Stop::new(&mut f), |a, b| a.cmp(b)).unwrap();
            assert!(v == want && asks.get() >= n.div_ceil(RUN) + if n >= 2 * RUN { n / STEPS / 2 } else { 0 });
            // stopped at any ask
            for k in [0, 1, asks.get() / 2, asks.get()] {
                let mut left = k as i64;
                let mut f = || {
                    left -= 1;
                    left < 0
                };
                let done = sort(&mut start.clone(), &mut Stop::new(&mut f), |a, b| a.cmp(b));
                assert_eq!(done.is_err(), k < asks.get(), "{n} {k}");
            }
        }
    }

    /// Loops of any lengths, one inside the other: never more than STEPS steps without an ask.
    #[test]
    fn steps_of_short_loops_add_up() {
        let asks = std::cell::Cell::new(0usize);
        let mut f = || {
            asks.set(asks.get() + 1);
            false
        };
        let mut stop = Stop::new(&mut f);
        let (mut since, mut before) = (0, 0);
        for i in 0..5000 {
            for k in [i % 7, i % 1025, 1, STEPS] {
                stop.steps(k).unwrap();
                if asks.get() > before {
                    (before, since) = (asks.get(), 0);
                }
                since += k;
                assert!(since <= STEPS);
            }
        }
    }
}
