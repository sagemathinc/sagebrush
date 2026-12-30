//! Polyhedra: exact conversion between inequalities and generators by the double description
//! method, canonical forms, redundancy, incidences, face numbers, volume and centroid. See SPEC.md.

mod bits;
mod canon;
mod dd;
mod faces;
mod meter;
mod num;
mod volume;

pub use canon::{from_h, from_v};
pub use sagebrush_bigint::{BigInt, BigRational, Sign};
pub use volume::Volume;

use bits::BitMat;

/// Exact rationals.
pub type Q = BigRational;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// The dimension is 0, or a square matrix of its size has no address.
    BadDimension(usize),
    /// A row has the wrong length.
    BadLength { list: &'static str, row: usize, found: usize, expected: usize },
    ZeroDenominator { list: &'static str, row: usize },
    /// A float is NaN or infinite.
    NotFinite,
    /// An intermediate cone needs at least `count` generators, more than the caller allows.
    TooManyRays { count: usize },
    TooMuchMemory { bytes: usize },
    TooManyFaces { count: usize },
    TooManySimplices { count: usize },
    Cancelled,
    Unbounded,
    NotFullDimensional { dim: isize },
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::BadDimension(d) => write!(f, "the dimension must be at least 1, and small enough for a square matrix in memory, not {d}"),
            Error::BadLength { list, row, found, expected } => {
                write!(f, "{list}, row {row}: {found} numbers instead of {expected}")
            }
            Error::ZeroDenominator { list, row } => write!(f, "{list}, row {row}: a denominator is zero"),
            Error::NotFinite => write!(f, "a number is not finite"),
            Error::TooManyRays { count } => write!(f, "the limit on rays is exceeded: at least {count} are needed"),
            Error::TooMuchMemory { bytes } => write!(f, "the limit on memory is exceeded: about {bytes} bytes are needed"),
            Error::TooManyFaces { count } => write!(f, "the limit on faces is exceeded: at least {count}"),
            Error::TooManySimplices { count } => write!(f, "the limit on simplices is exceeded: at least {count}"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Unbounded => write!(f, "the polyhedron is unbounded"),
            Error::NotFullDimensional { dim } => write!(f, "the polyhedron is not full-dimensional (dimension {dim})"),
        }
    }
}

impl std::error::Error for Error {}

/// The caller's caps; none by default.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Limits {
    /// Generators of any intermediate cone.
    pub max_rays: usize,
    /// Estimated bytes of each of the main arrays (SPEC.md, "Errors", says which); the process can use several times as much.
    pub max_bytes: usize,
    /// Faces visited by `f_vector` and `volume`.
    pub max_faces: usize,
    /// Simplices listed by `triangulation`.
    pub max_simplices: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { max_rays: usize::MAX, max_bytes: usize::MAX, max_faces: usize::MAX, max_simplices: usize::MAX }
    }
}

/// {x : b + a.x >= 0 for the inequalities, = 0 for the equations}; rows are `[b, a_1, ..., a_d]`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct HInput {
    pub dim: usize,
    pub inequalities: Vec<Vec<Q>>,
    pub equations: Vec<Vec<Q>>,
}

/// conv(points) + cone(rays) + span(lines).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct VInput {
    pub dim: usize,
    pub points: Vec<Vec<Q>>,
    pub rays: Vec<Vec<Q>>,
    pub lines: Vec<Vec<Q>>,
}

/// What an input row is good for (SPEC.md, "Reports").
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RowStatus {
    Needed,
    DuplicateOf(usize),
    Implicit,
    Redundant,
    Vacuous,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HReport {
    pub inequalities: Vec<RowStatus>,
    pub equations: Vec<RowStatus>,
    /// The largest number of generators (lines not counted) of an intermediate cone.
    pub peak_rays: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VReport {
    pub points: Vec<RowStatus>,
    pub rays: Vec<RowStatus>,
    pub lines: Vec<RowStatus>,
    /// There were rays or lines and no point, so the point 0 was put in. Whoever deletes rows by this report must
    /// then keep 0 as a point (SPEC.md, "Other results").
    pub origin_added: bool,
    pub peak_rays: usize,
}

/// A polyhedron with both descriptions in canonical form. Equal sets compare equal.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Polyhedron {
    ambient: usize,
    equations: Vec<Vec<Q>>,
    inequalities: Vec<Vec<BigInt>>,
    points: Vec<Vec<Q>>,
    rays: Vec<Vec<BigInt>>,
    lines: Vec<Vec<Q>>,
    /// Generators (points, then rays) by facets. Empty polyhedron: no rows.
    inc: BitMat,
}

impl Polyhedron {
    pub fn ambient_dim(&self) -> usize {
        self.ambient
    }
    pub fn is_empty(&self) -> bool {
        self.points.is_empty()
    }
    /// Affine dimension; -1 for the empty polyhedron.
    pub fn dim(&self) -> isize {
        if self.is_empty() {
            -1
        } else {
            self.ambient as isize - self.equations.len() as isize
        }
    }
    pub fn is_bounded(&self) -> bool {
        self.rays.is_empty() && self.lines.is_empty()
    }
    pub fn equations(&self) -> &[Vec<Q>] {
        &self.equations
    }
    pub fn inequalities(&self) -> &[Vec<BigInt>] {
        &self.inequalities
    }
    pub fn points(&self) -> &[Vec<Q>] {
        &self.points
    }
    pub fn rays(&self) -> &[Vec<BigInt>] {
        &self.rays
    }
    pub fn lines(&self) -> &[Vec<Q>] {
        &self.lines
    }
    /// Points by facets.
    pub fn incidence_points(&self) -> Vec<Vec<bool>> {
        (0..self.points.len()).map(|i| (0..self.inc.cols()).map(|j| self.inc.get(i, j)).collect()).collect()
    }
    /// Rays by facets.
    pub fn incidence_rays(&self) -> Vec<Vec<bool>> {
        let n = self.points.len();
        (0..self.rays.len()).map(|i| (0..self.inc.cols()).map(|j| self.inc.get(n + i, j)).collect()).collect()
    }
}

/// The dyadic rational that a finite f64 is.
pub fn rational_from_f64(x: f64) -> Result<Q, Error> {
    if !x.is_finite() {
        return Err(Error::NotFinite);
    }
    let bits = x.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i64;
    let frac = bits & ((1u64 << 52) - 1);
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1 << 52), exp - 1075) };
    let mut n = BigInt::from(m);
    if x < 0.0 {
        n = -n;
    }
    let p = BigInt::from(1) << (e.unsigned_abs() as usize);
    Ok(if e >= 0 { Q::from_integer(n * p) } else { Q::new(n, p) })
}
