//! Mixed-integer linear programming by branch and bound. See SPEC.md for what is claimed.
//!
//! ```
//! use mip_bb::{solve, Options, Problem, Status};
//! // max 5x + 4y with 6x + 4y <= 24, x + 2y <= 6, x, y >= 0 integers
//! let inf = f64::INFINITY;
//! let p = Problem {
//!     m: 2, n: 2,
//!     colptr: vec![0, 2, 4], rowind: vec![0, 1, 0, 1], values: vec![6.0, 1.0, 4.0, 2.0],
//!     c: vec![-5.0, -4.0], rl: vec![-inf; 2], ru: vec![24.0, 6.0], l: vec![0.0; 2], u: vec![inf; 2],
//! };
//! let s = solve(&p, &[true, true], &Options::default(), &mut || false).unwrap();
//! assert_eq!(s.status, Status::Optimal);
//! assert_eq!((s.objective, s.x), (-20.0, Some(vec![4.0, 0.0])));
//! ```

mod bound;
#[allow(dead_code)] // the shared file as it is
mod exact;
mod search;
mod types;

pub use lp_dual::Problem;
pub use search::solve;
pub use types::*;
