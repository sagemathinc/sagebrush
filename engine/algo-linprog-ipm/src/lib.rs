//! Primal-dual interior point method (Mehrotra's predictor-corrector) for sparse linear programs
//!
//! ```text
//! minimise c'x   subject to   rl <= A x <= ru,   l <= x <= u,
//! ```
//!
//! infinite bounds allowed. See SPEC.md for the definitions, the statuses and what they prove.

mod chol;
mod ipm;
mod measure;
#[cfg(test)]
#[allow(dead_code)]
#[path = "../tests/numbers/mod.rs"]
mod numbers;
mod order;
mod scaled;

pub use measure::{farkas, measure, ray, Certificate, Measures};

/// A linear program; A is m x n by columns: column j holds `val[t]` in row `row[t]` for t in `ptr[j]..ptr[j + 1]`,
/// rows in any order, each at most once.
#[derive(Clone, Debug, Default)]
pub struct Lp {
    pub m: usize,
    pub n: usize,
    pub ptr: Vec<usize>,
    pub row: Vec<usize>,
    pub val: Vec<f64>,
    pub c: Vec<f64>,
    pub rl: Vec<f64>,
    pub ru: Vec<f64>,
    pub l: Vec<f64>,
    pub u: Vec<f64>,
}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// the tolerance of OPTIMAL's three tests, in [1e-12, 1e-2]
    pub eps: f64,
    /// the most iterations of one run
    pub max_iter: usize,
    /// the most memory, in bytes, for one Cholesky factor and its work space
    pub memory: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { eps: 1e-8, max_iter: 200, memory: 2 << 30 }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// the three tests hold for the returned x and y
    Optimal,
    /// `certificate` is a Farkas vector that passes [`farkas`]: no feasible x has all entries below 1e8 (none exists if the residual is 0)
    PrimalInfeasible,
    /// `certificate` is a ray that passes [`ray`]: no dual feasible y has all entries below 1e8 (none exists if the residual is 0)
    DualInfeasible,
    /// neither; x and y are the best iterate found
    Numerical,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// an array's length, a column pointer or a row index doesn't fit m and n, or a row is repeated in a column
    Shape(&'static str),
    /// a NaN, or an infinite number in A or c
    NotFinite(&'static str),
    /// a lower bound above its upper bound, or a lower bound +inf, or an upper bound -inf: the kind and the index
    Bounds(&'static str, usize),
    /// an option outside its range
    Option(&'static str),
    /// the Cholesky factor would need more than `Options::memory`
    TooLarge,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Shape(s) => write!(f, "sizes disagree: {s}"),
            Error::NotFinite(s) => write!(f, "not a finite number in {s}"),
            Error::Bounds(s, i) => write!(f, "impossible bounds of {s} {i}"),
            Error::Option(s) => write!(f, "option out of range: {s}"),
            Error::TooLarge => f.write_str("the Cholesky factor needs more memory than allowed"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Debug)]
pub struct Solution {
    pub status: Status,
    /// within [l, u] exactly
    pub x: Vec<f64>,
    /// row multipliers: y_i >= 0 presses on rl_i, y_i <= 0 on ru_i
    pub y: Vec<f64>,
    /// c - A'y as computed: z_j >= 0 presses on l_j, z_j <= 0 on u_j
    pub z: Vec<f64>,
    /// the objectives and residuals of (x, y) on the caller's data
    pub measures: Measures,
    /// a Farkas vector (length m) or a ray (length n), its largest entry in [1, 2); else empty
    pub certificate: Vec<f64>,
    /// interior point iterations, those of the auxiliary problems included
    pub iterations: usize,
    /// Cholesky factorisations
    pub factorisations: usize,
    /// stored entries of the Cholesky factor of the main run
    pub factor_entries: usize,
}

/// Solve the program. `cancel` is asked regularly; when it says true the answer is `Error::Cancelled`.
pub fn solve(lp: &Lp, opt: &Options, cancel: &dyn Fn() -> bool) -> Result<Solution, Error> {
    check(lp)?;
    if !(opt.eps >= 1e-12 && opt.eps <= 1e-2) {
        return Err(Error::Option("eps"));
    }
    ipm::solve(lp, opt, cancel)
}

/// The least `Options::memory` with which `solve` refuses no part of its work on this program, or a little more. It takes the
/// time of the analysis alone, and memory linear in the program's size. `Error::TooLarge`: more than the address space.
/// And the multiplications of one factorisation, of which an iteration takes one or two.
pub fn cost(lp: &Lp, cancel: &dyn Fn() -> bool) -> Result<(usize, f64), Error> {
    check(lp)?;
    ipm::cost(lp, cancel)
}

/// The memory of [`cost`] at most, for any program with m rows.
pub fn full_memory(m: usize) -> usize {
    ipm::full_memory(m)
}

/// The input checks of [`solve`].
pub fn check(lp: &Lp) -> Result<(), Error> {
    let nnz = lp.row.len();
    if lp.n.checked_add(1) != Some(lp.ptr.len()) || lp.ptr[0] != 0 || lp.ptr[lp.n] != nnz || lp.val.len() != nnz {
        return Err(Error::Shape("ptr, row, val"));
    }
    if lp.ptr.windows(2).any(|w| w[0] > w[1]) {
        return Err(Error::Shape("ptr decreases"));
    }
    if lp.c.len() != lp.n || lp.l.len() != lp.n || lp.u.len() != lp.n {
        return Err(Error::Shape("c, l, u"));
    }
    if lp.rl.len() != lp.m || lp.ru.len() != lp.m {
        return Err(Error::Shape("rl, ru"));
    }
    let mut seen = vec![usize::MAX; lp.m];
    for j in 0..lp.n {
        for &i in &lp.row[lp.ptr[j]..lp.ptr[j + 1]] {
            if i >= lp.m {
                return Err(Error::Shape("a row index"));
            }
            if seen[i] == j {
                return Err(Error::Shape("a row repeated in a column"));
            }
            seen[i] = j;
        }
    }
    if lp.val.iter().any(|v| !v.is_finite()) {
        return Err(Error::NotFinite("A"));
    }
    if lp.c.iter().any(|v| !v.is_finite()) {
        return Err(Error::NotFinite("c"));
    }
    for (lo, hi, what) in [(&lp.rl, &lp.ru, "row"), (&lp.l, &lp.u, "column")] {
        for (i, (&a, &b)) in lo.iter().zip(hi).enumerate() {
            if a.is_nan() || b.is_nan() {
                return Err(Error::NotFinite("the bounds"));
            }
            if a > b || a == f64::INFINITY || b == f64::NEG_INFINITY {
                return Err(Error::Bounds(what, i));
            }
        }
    }
    Ok(())
}
