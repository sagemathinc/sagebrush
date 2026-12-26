//! Semidefinite programs in standard form by an infeasible primal-dual predictor-corrector interior point method
//! with the HKM direction, and rigorous lower bounds for the optimal value. See SPEC.md.
//!
//! ```
//! use nu_cone_sdp_ipm::{solve, Block, Entry, Options, Problem, Status};
//! // the least eigenvalue of [[2, 1], [1, 2]]: minimise <C, X>, trace X = 1
//! let e = |mat, row, col, value| Entry { mat, block: 0, row, col, value };
//! let p = Problem::new(&[Block::Dense(2)], &[1.0],
//!     &[e(0, 0, 0, 2.0), e(0, 0, 1, 1.0), e(0, 1, 1, 2.0), e(1, 0, 0, 1.0), e(1, 1, 1, 1.0)]).unwrap();
//! let s = solve(&p, &Options::default(), &|| false).unwrap();
//! assert_eq!(s.status, Status::Optimal);
//! assert!((s.primal_objective - 1.0).abs() < 1e-7);
//! ```

mod dense;
mod depend;
mod problem;
mod rigor;
mod schur;
mod sdpa;
mod solver;

pub use problem::{Block, Entry, Problem, MAX_ABS, MIN_ABS};
pub use rigor::{least_eigenvalue_bound, lower_bound, lower_bound_from_interior, prove_primal_infeasible, LowerBound};
pub use sdpa::read_sdpa;
pub use solver::{solve, Certificate, Measures, Options, Solution, Status, MAX_BLOCK};

/// Why a call was refused or stopped.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// no block, no constraint, or a block of size 0
    Empty,
    /// this entry (by position in the list) has a matrix, block, row or column that does not exist, or is off the
    /// diagonal of a `Diag` block
    BadIndex { entry: usize },
    /// NaN or infinity in this matrix (0 = C) or in b_mat
    NotFinite { mat: usize },
    /// a nonzero magnitude outside 1e-100..=1e100 in this matrix (0 = C) or in b_mat
    OutOfRange { mat: usize },
    /// the two triangles disagree here
    Unsymmetric { mat: usize, block: usize, row: usize, col: usize },
    /// the same element twice
    Duplicate { mat: usize, block: usize, row: usize, col: usize },
    /// A_index (from 1) is a combination of A_1..A_(index-1), or nearly one. `distance` > 0: a combination of them was
    /// computed at this distance from A_index / ||A_index||. `distance` = 0: A_index is 0, or dependent on them modulo the
    /// prime 2^61 - 1. Exactly dependent A_i are always refused, at the first dependent one or, by accident, at an earlier one
    /// (SPEC.md, section 4)
    Dependent { index: usize, distance: f64 },
    /// the estimate of the memory needed is above the cap, or a dense block is above [`MAX_BLOCK`]
    Memory { needed: u64, cap: u64 },
    /// the system refused the memory
    OutOfMemory,
    /// an argument of the wrong length, or a value not allowed there
    BadArgument(&'static str),
    /// a line of an SDPA file that can't be read (from 1)
    Syntax { line: usize },
    /// the cancel check said stop
    Cancelled,
    /// a bug: the engine's kernel refused a layout
    Internal,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "no block, no constraint, or a block of size 0"),
            Error::BadIndex { entry } => write!(f, "entry {entry}: no such matrix, block, row or column"),
            Error::NotFinite { mat } => write!(f, "NaN or infinity in the data of matrix {mat}"),
            Error::OutOfRange { mat } => write!(f, "a nonzero outside 1e-100..1e100 in the data of matrix {mat}"),
            Error::Unsymmetric { mat, block, row, col } => write!(f, "matrix {mat} is not symmetric (block {block}, row {row}, column {col})"),
            Error::Duplicate { mat, block, row, col } => write!(f, "matrix {mat}: element given twice (block {block}, row {row}, column {col})"),
            Error::Dependent { index, distance } => write!(f, "constraint {index} depends linearly on those before it (relative distance {distance:.1e})"),
            Error::Memory { needed, cap } if needed <= cap => write!(f, "a dense block is larger than {MAX_BLOCK}"),
            Error::Memory { needed, cap } => write!(f, "needs about {needed} bytes, the cap is {cap}"),
            Error::OutOfMemory => write!(f, "out of memory"),
            Error::BadArgument(s) => write!(f, "{s}"),
            Error::Syntax { line } => write!(f, "line {line} can't be read"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Internal => write!(f, "internal error"),
        }
    }
}

impl std::error::Error for Error {}
