//! Strictly convex quadratic programs by the dual active-set method of Goldfarb and Idnani:
//!
//! minimise (1/2) x'Gx - a'x subject to c_i'x = b_i for the first `me` constraints and c_i'x >= b_i for the others.
//!
//! SPEC.md states what is claimed; PROVENANCE.md names the source of each loop.
//! ```
//! use goldfarb_idnani::*;
//! let g = [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
//! let c = [1.0, 1.0, 1.0, 2.0, -1.0, 1.0, 0.0, 1.0, 2.0]; // one column per constraint
//! let p = Problem { a: &[1.0, 2.0, -1.0], c: Columns::Dense(&c), b: &[-4.0, 3.0, 1.0], me: 0 };
//! let s = solve(3, Hessian::Matrix(&g), &p, &Options::default())?;
//! assert_eq!(s.status, Status::Optimal);
//! assert!((s.objective + 48.0 / 29.0).abs() < 1e-15);
//! # Ok::<(), Error>(())
//! ```

mod active;
mod columns;
mod dw;
mod factor;
mod num;

pub use columns::{Columns, MAX_N};
pub use factor::{Factored, Hessian};

/// Largest magnitude accepted in G, C, a and b (its square root in a factor of G). Why these limits: SPEC.md, "Range".
pub const MAX_ABS: f64 = 1e100;
/// Smallest magnitude accepted in G, C, a and b, zeros apart (its square root on the diagonal of a factor of G).
pub const MIN_ABS: f64 = 1e-100;
/// The largest of all a_j / sqrt(g_jj) and b_i / max_j (c_ij / sqrt(g_jj)) may be this many times the smallest that isn't 0, up to a factor 4.
pub const MAX_SPREAD: f64 = 1e140;

/// The guard at the start: no product or quotient of two accepted entries overflows or vanishes.
pub(crate) fn outside(v: f64) -> bool {
    v != 0.0 && !(MIN_ABS..=MAX_ABS).contains(&v.abs())
}

/// Asked regularly; the answer `true` ends the computation with [`Error::Cancelled`].
pub type Cancel<'a> = Option<&'a dyn Fn() -> bool>;

pub(crate) fn poll(cancel: Cancel) -> Result<(), Error> {
    match cancel {
        Some(f) if f() => Err(Error::Cancelled),
        _ => Ok(()),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[non_exhaustive]
pub enum Error {
    /// A slice has the wrong length, or `me` exceeds the number of constraints.
    Dimension,
    /// More unknowns than `MAX_N`.
    TooLarge,
    /// An input is NaN or infinite.
    NotFinite,
    /// A nonzero input is outside `MIN_ABS` to `MAX_ABS`, a and b are further apart than `MAX_SPREAD`, or a result or its products
    /// are outside the range of f64.
    Range,
    /// Malformed sparse matrix.
    Sparse,
    /// G and G' differ here by more than 1e-12 sqrt(g_rr g_cc).
    NotSymmetric { row: usize, col: usize },
    /// The first pivot of the Cholesky factorisation (from 0) that is not positive beyond rounding; or, also when the factor is given, the first
    /// that makes g_jj (G^-1)_jj larger than 1e24 for some j: G is then too nearly singular for the residuals in doubled precision.
    NotPositiveDefinite { pivot: usize },
    /// The cancel function answered `true`.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension => write!(f, "array lengths do not match the dimensions"),
            Error::TooLarge => write!(f, "problem too large"),
            Error::NotFinite => write!(f, "input contains NaN or an infinity"),
            Error::Range => write!(f, "nonzero input outside 1e-100 to 1e100, sizes in a and b more than 1e140 apart, or a result outside the range of f64"),
            Error::Sparse => write!(f, "malformed sparse matrix"),
            Error::NotSymmetric { row, col } => write!(f, "G is not symmetric at ({row}, {col})"),
            Error::NotPositiveDefinite { pivot } => write!(f, "G is not positive definite: pivot {pivot}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// Everything but G. The number of constraints is `b.len()`.
#[derive(Clone, Copy, Debug)]
pub struct Problem<'a> {
    pub a: &'a [f64],
    pub c: Columns<'a>,
    pub b: &'a [f64],
    /// The first `me` constraints are equations.
    pub me: usize,
}

#[derive(Clone, Copy, Default)]
pub struct Options<'a> {
    /// Limit on the constraints tried plus the constraints dropped; default 1000 + 20 (n + m).
    pub max_changes: Option<usize>,
    pub cancel: Cancel<'a>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// The optimality conditions hold for the returned x and u, checked on the data: each to 4 eps times the terms in it
    /// (a row of G x - a - C u also to 2^-82 sqrt(g_jj) X, with X as in `stationarity`),
    /// `gap_ratio` <= 1e-10 and `sensitivity` <= 1e-6.
    Optimal,
    /// The same to 1e-10 only, `gap_ratio` <= 1e-6 and `sensitivity` <= 1e-3.
    Tolerable,
    /// `certificate` shows that there is no feasible x with max |x_j| < `radius`.
    Infeasible,
    /// The method ended, but its answer did not pass the final check: see `violation`, `stationarity`, `gap_ratio` and `sensitivity`.
    Inaccurate,
    /// `max_changes` was reached. x need not be feasible; `objective - gap` is still a lower bound.
    Limit,
}

/// w with w_i >= 0 for inequalities, C w = 0 up to rounding and b'w > 0.
#[derive(Clone, Debug)]
pub struct Certificate {
    pub w: Vec<f64>,
    /// b'w
    pub margin: f64,
    /// Every feasible x has max |x_j| >= b'w / sum_j |(C w)_j| >= radius. Infinite only when C w = 0 exactly.
    pub radius: f64,
}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    pub x: Vec<f64>,
    /// (1/2) x'Gx - a'x at the returned x.
    pub objective: f64,
    /// One multiplier per constraint, 0 outside `active` (`Limit`: but for the constraint that was entering): G x - a = C u.
    pub u: Vec<f64>,
    /// The working set at the end, in order of entry.
    pub active: Vec<usize>,
    /// G^-1 a
    pub unconstrained: Vec<f64>,
    pub added: usize,
    pub dropped: usize,
    /// Every equation that was tried and isn't in `active`: it depends on earlier ones up to rounding, or is 0 = 0. A rounded multiple of an equation
    /// with side 0 may be in `active` instead, with a status that isn't `Optimal`: SPEC.md, "An equation stated twice, with side 0".
    pub dependent: Vec<usize>,
    /// max_i of the violation of constraint i over sum_j |c_ij x_j| + |b_i|; constraints in `active` count as equations.
    pub violation: f64,
    /// max_j |(G x - a - C u)_j| over the sum of the absolute values of its terms and 2^-32 sqrt(g_jj) X, where X is max_k sqrt(g_kk) |x_k|
    /// or, if that is less, the smallest nonzero |a_k| / sqrt(g_kk) or |b_i| / sqrt(sum_k c_ik^2 / g_kk) of all the data.
    /// With a factor L given, the terms of G x are those of L (L'x).
    pub stationarity: f64,
    /// sum_i u_i (c_i'x - b_i) + (1/2) r'G^-1 r, r = G x - a - C u: no feasible point has an objective below `objective - gap`.
    /// Computed, not a rigorous bound, and worthless as one for a matrix G with g_jj (G^-1)_jj above 1e13 for some j: SPEC.md, "Why this is enough".
    pub gap: f64,
    /// (sum_i |u_i (c_i'x - b_i)| + (1/2) r'G^-1 r) / (D + |objective|), D the size of the data:
    /// max of a_j^2 / g_jj and, for i in `active`, b_i^2 / sum_j (c_ij^2 / g_jj).
    pub gap_ratio: f64,
    /// How far x moves when each b_i, i in `active`, moves by eps (sum_j |c_ij| (|x_j| + |x0_j|) + |b_i|), x0 = G^-1 a, in the direction of the sign of u_i (0 for a u_i that is 0 up to rounding: SPEC.md), with the same `active`:
    /// max_j |dx_j| / (|x_j| + 1e-6 max_k max(|x_k|, |x0_k|)), all x in units of 1 / sqrt(g_jj). Large when active normals are nearly dependent.
    pub sensitivity: f64,
    /// Present exactly when the status is `Infeasible`.
    pub certificate: Option<Certificate>,
}

/// Factors G and solves one problem.
pub fn solve(n: usize, g: Hessian, p: &Problem, o: &Options) -> Result<Solution, Error> {
    // the cheap checks first: no factorisation for a malformed problem
    active::Data::check(n, p)?;
    Factored::new(n, g, o.cancel)?.solve(p, o)
}

impl Factored<'_> {
    /// Solves a problem with this G. Cost: O(n^2 + entries of C) per constraint added, dropped or put aside as rounding (SPEC.md, "Cost").
    pub fn solve(&self, p: &Problem, o: &Options) -> Result<Solution, Error> {
        active::Data::check(self.n, p)?;
        active::run(self, p, o)
    }
}
