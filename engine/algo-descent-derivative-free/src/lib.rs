//! Local minimisation of f(x), x in R^n, from function values only.  See SPEC.md.
//!
//! Errors are values, nothing panics, and every evaluation asks the `cancel` function first.

mod eval;
mod la;
mod linear;
mod neldermead;
mod noise;
mod pattern;
mod powell;
mod quadratic;
mod trsbox;

pub use eval::{Common, Error, Evaluation, NoiseLevel, NoiseOptions, Outcome, Problem, Progress, Status, Watch};
pub use linear::{least_squares, minimize_constrained, minimize_constrained_watched, LinearOptions};
pub use neldermead::{nelder_mead, NelderMeadOptions};
pub use noise::{estimate_noise, NoiseEstimate};
pub use pattern::{pattern_search, Directions, LinearConstraints, PatternOptions, PatternOutcome};
pub use powell::{powell, powell_watched, PowellOptions};
pub use quadratic::{minimize_quadratic, minimize_quadratic_watched, QuadraticOptions};
