//! Boundary-value problems y' = f(x, y, p) + S y/(x - a), g(y(a), y(b), p) = 0 by three-stage Lobatto IIIA
//! collocation with control of the residual. SPEC.md has the definitions and what is not claimed.
//!
//! ```
//! use bvp_collocation::{solve, FnProblem, Guess, Options, Outside};
//! // Bratu: y'' + exp(y) = 0, y(0) = y(1) = 0
//! let mut problem = FnProblem::<()>::new(
//!     |_x, y, _p, _region, f| { f[0] = y[1]; f[1] = -y[0].exp(); Ok(()) },
//!     |ya, yb, _p, g| { g[0] = ya[0]; g[1] = yb[0]; Ok(()) },
//! );
//! let guess = Guess::constant(vec![0.0, 0.25, 0.5, 0.75, 1.0], &[0.0, 0.0], vec![]).unwrap();
//! let s = solve(&mut problem, &guess, &Options::solve_bvp()).unwrap();
//! assert!(s.converged());
//! assert!((s.eval(0.5, Outside::Refuse).unwrap().0[0] - 0.1405392144).abs() < 1e-4);
//! ```

mod guess;
mod linalg;
mod problem;
mod solver;
mod system;

pub use guess::{Counters, Extend, Guess, Outside, Solution, Status};
pub use problem::{fixed_ends, Bvp, Error, FnProblem, IntervalNorm, Options, Points, Weight};
pub use linalg::{Stop, Stopped};
pub use solver::{advance, estimate_error, solve, ErrorEstimate, Stage};
