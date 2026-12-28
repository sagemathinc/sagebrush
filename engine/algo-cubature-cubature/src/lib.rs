//! Adaptive cubature of vector-valued functions over boxes (finite or infinite) and simplices.
//! SPEC.md has the definitions, limits and what is proved.

mod boxes;
mod engine;
mod num;
mod simplex;
mod tables;

pub use boxes::{integrate_box, BoxOptions, BoxRule};
pub use simplex::{integrate_simplices, largest_s, simplex_points, simplex_volume, SimplexOptions, MAX_SIMPLEX_N};

/// Largest number of components of an integrand: with more, their sums alone (80 bytes each) are larger than a wasm32
/// memory, and the products of sizes in this crate would no longer fit its usize.
pub const MAX_COMPONENTS: usize = 1 << 26;
/// Largest number of points in one integrand call.
pub const MAX_BATCH: usize = 4096;

/// How the error estimates of the components are compared with the tolerance.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Norm {
    /// Every component must meet its own tolerance.
    #[default]
    Individual,
    /// Sum of absolute values, of errors and of estimates.
    L1,
    /// Euclidean norm.
    L2,
    /// Largest absolute value.
    Max,
    /// The components are the real and imaginary parts of m / 2 complex numbers, one after the other.  Every number must meet
    /// its own tolerance, measured by absolute values.
    Complex,
}

/// Tolerances and limits shared by both integrators.
#[derive(Clone, Debug)]
pub struct Control {
    pub abs_tol: f64,
    pub rel_tol: f64,
    pub norm: Norm,
    /// No split is made that would take the number of integrand points above this.
    pub max_evals: u64,
    /// No more splits than this are made.
    pub max_splits: u64,
    /// Bound on the bytes of the regions (at least one is allowed).  SPEC.md, "Cost", says what comes on top.
    pub max_bytes: usize,
    /// Return the final regions.
    pub keep_regions: bool,
    /// One bisection may not reduce a region's error estimate by more than this factor (>= 4; infinity: off;
    /// None: chosen by the degree of the rule).  SPEC.md, "The guard".
    pub guard: Option<f64>,
}

impl Default for Control {
    fn default() -> Self {
        Control {
            abs_tol: 0.0,
            rel_tol: 1e-8,
            norm: Norm::Individual,
            max_evals: 5_000_000,
            max_splits: u64::MAX,
            max_bytes: 1 << 30,
            keep_regions: false,
            guard: None,
        }
    }
}

/// Why the refinement ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// error + roundoff is within the tolerance.
    Converged,
    /// In every component that misses its tolerance, the error estimate is already below the roundoff bound.
    RoundoffLimit,
    /// The next split would exceed `max_evals` or `max_splits`.
    MaxEvals,
    /// The next split would exceed `max_bytes`.
    MaxRegions,
    /// The tolerance is out of reach because of regions too small to be divided in floating point.
    Exhausted,
}

/// The final regions, `count` of them.
#[derive(Clone, Debug, Default)]
pub struct Regions {
    pub count: usize,
    /// Boxes: n lower then n upper limits, in the variables of integration (SPEC.md, "Infinite sides").
    /// Simplices: (n+1)^2 barycentric coordinates in units of 2^-52, one vertex per row, then the index of
    /// the simplex and the number of bisections.
    pub geometry: Vec<f64>,
    /// m values per region.
    pub estimate: Vec<f64>,
    pub error: Vec<f64>,
}

#[derive(Clone, Debug)]
pub struct Outcome {
    pub estimate: Vec<f64>,
    /// Sum over the regions of |high rule - low rule|, raised by the guard: an estimate, not a bound.
    pub error: Vec<f64>,
    /// Bound for the rounding errors of the summation (SPEC.md, "Rounding").
    pub roundoff: Vec<f64>,
    pub status: Status,
    pub evals: u64,
    pub splits: u64,
    pub regions: Option<Regions>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum CubatureError<E> {
    /// An argument is outside the range in SPEC.md.
    Invalid(&'static str),
    /// The starting regions alone need more points than `max_evals`; a budget of `needed` is enough for them.
    BudgetTooSmall { needed: u64 },
    /// The integrand gave a NaN or infinity (or left a value unset) at `point`.
    NotFinite { point: Vec<f64>, component: usize },
    /// A sum, or a point of an infinite box, is beyond the range of f64.
    Overflow,
    /// Memory could not be had, or the starting regions need more than `max_bytes`.
    OutOfMemory,
    Cancelled,
    /// The integrand's own error.
    Integrand(E),
}

impl<E: std::fmt::Display> std::fmt::Display for CubatureError<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CubatureError::Invalid(s) => write!(f, "invalid argument: {s}"),
            CubatureError::BudgetTooSmall { needed } => write!(f, "max_evals is too small: {needed} are enough for the starting regions"),
            CubatureError::NotFinite { point, component } => {
                write!(f, "the integrand is not finite at {point:?} (component {component})")
            }
            CubatureError::Overflow => f.write_str("overflow"),
            CubatureError::OutOfMemory => f.write_str("out of memory"),
            CubatureError::Cancelled => f.write_str("cancelled"),
            CubatureError::Integrand(e) => write!(f, "integrand: {e}"),
        }
    }
}

impl<E: std::fmt::Display + std::fmt::Debug> std::error::Error for CubatureError<E> {}

/// Turn a function of one point into the block form the integrators call.
pub fn pointwise<E>(n: usize, m: usize, mut f: impl FnMut(&[f64], &mut [f64])) -> impl FnMut(&[f64], &mut [f64]) -> Result<(), E> {
    move |x, y| {
        for (p, q) in x.chunks_exact(n.max(1)).zip(y.chunks_exact_mut(m.max(1))) {
            f(p, q);
        }
        Ok(())
    }
}
