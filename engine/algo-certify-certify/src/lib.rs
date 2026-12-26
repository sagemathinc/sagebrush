//! Exact rational certificates for linear programming answers. SPEC.md has the definitions and the proofs.
//!
//! The LP is: minimise c'x subject to rl <= A x <= ru, xl <= x <= xu, with rational data. A claim about it (a basis, a
//! primal-dual pair, a Farkas vector, a ray) is untrusted input; the functions decide it in exact arithmetic.

mod basis;
mod certs;
mod lift;
mod lp;
mod lu;
mod num;
mod repair;
mod safe;

pub use basis::{basic_solution, check_basis, BasicSolution, BasisVerdict, Status};
pub use certs::{
    check_farkas, check_pair, check_ray, exact_bound, BoundVerdict, DualViolation, FarkasVerdict, PairVerdict, PrimalViolation,
    RayVerdict,
};
pub use lp::{Lp, Side, Var};
pub use num::{q_from_f64, q_to_interval, Ctl, Error, Limits, Vector, Q};
pub use repair::{repair, Outcome, Repair, RepairOptions};
/// The integers of a [`Q`], for callers that bring them in and out as limbs.
pub use sagebrush_bigint::{from_limbs, BigInt, Sign};
pub use safe::{safe_bound, FloatLp, SafeBound};
