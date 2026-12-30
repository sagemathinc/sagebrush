//! Multivariate kernel density with certified bounds, and mean shift clustering. See SPEC.md.

mod error;
mod exact;
pub mod fmath;
mod kde;
mod meanshift;
mod tree;

pub use error::Error;
pub use kde::{loo_grid, norm_const, scott, silverman, Density, Kde, Kernel, Loo};
pub use meanshift::{
    bin_seeds, estimate_bandwidth, mean_shift, mean_shift_gauss, FlatOptions, GaussOptions,
    GaussResult, MeanShift, Seeds,
};

/// Largest dimension: from 2^27 on the limbs of the exact comparisons (src/exact.rs) could overflow.
pub const MAX_DIM: usize = 1 << 26;
/// Largest number of points: they, and the nodes of the tree, are numbered by u32, whose last value marks a leaf.
pub const MAX_POINTS: usize = u32::MAX as usize - 1;

/// A cancel function: return true to stop. Asked every few thousand points of work.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// Never cancels.
pub fn never() -> bool {
    false
}
