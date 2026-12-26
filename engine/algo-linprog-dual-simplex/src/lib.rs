//! Bounded dual simplex method for sparse linear programs. See SPEC.md for what is claimed.
//!
//! ```
//! use lp_dual::{solve, Options, Problem, Status};
//! // max x + y with x + 2y <= 4, 3x + y <= 6, x, y >= 0
//! let inf = f64::INFINITY;
//! let p = Problem {
//!     m: 2, n: 2,
//!     colptr: vec![0, 2, 4], rowind: vec![0, 1, 0, 1], values: vec![1.0, 3.0, 2.0, 1.0],
//!     c: vec![-1.0, -1.0], rl: vec![-inf; 2], ru: vec![4.0, 6.0], l: vec![0.0; 2], u: vec![inf; 2],
//! };
//! let s = solve(&p, &Options::default(), None, &mut || false).unwrap();
//! assert_eq!(s.status, Status::Optimal);
//! assert!((s.objective + 2.8).abs() < 1e-12);
//! ```

#[allow(dead_code)] // the shared file as it is; `parts` is not used here
mod exact;
mod lu;
mod mat;
mod problem;
mod proof;
mod simplex;
mod solve;

pub use problem::*;
pub use solve::solve;
