//! Exact signs of the determinants `orient2d`, `orient3d`, `incircle` and `insphere`
//! for points with finite `f64` or arbitrary `i64` coordinates.  See SPEC.md for the
//! definitions, the exponent windows and the proofs.
//!
//! Signs are `i8` values `-1`, `0`, `1`.

mod batch;
mod expansion;
mod filter;
mod float;
mod integer;
mod kernel;
pub mod stages;
mod wide;

pub use batch::{
    incircle_batch, incircle_i64_batch, insphere_batch, insphere_i64_batch, orient2d_batch, orient2d_i64_batch,
    orient3d_batch, orient3d_i64_batch, BatchError, CANCEL_STRIDE,
};
pub use expansion::{Expansion, ExpansionError, MAX_COMPONENTS};
pub use float::{
    incircle, incircle_staged, insphere, insphere_staged, orient2d, orient2d_staged, orient3d, orient3d_staged, Stage,
};
pub use integer::{incircle_i64, insphere_i64, orient2d_i64, orient3d_i64};

/// A coordinate was NaN or infinite.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NonFinite;

impl std::fmt::Display for NonFinite {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("a coordinate is NaN or infinite")
    }
}

impl std::error::Error for NonFinite {}
