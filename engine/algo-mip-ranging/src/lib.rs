//! Sensitivity analysis and ranging for an optimal basis of a linear program. See SPEC.md.

mod core;
mod curve;
mod lu;
mod model;
mod num;
mod range;

pub use curve::{Curve, CurveEnd, Leg};
pub use model::{Basis, Error, Ext, Lp, Options, Side, Status, Var};
pub use num::{Num, Rat, Scalar};
pub use range::{Block, Derivatives, End, Hundred, Param, Range, Ranging, Unique};

/// A cancel function that never cancels.
pub fn never() -> bool {
    false
}
