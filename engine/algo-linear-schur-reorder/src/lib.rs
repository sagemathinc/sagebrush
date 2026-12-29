//! Reordering of Schur forms A = Q T Q^H, real (quasi-triangular) and complex: chosen eigenvalues first, or clusters in
//! descending order, with the backward error computed from the result; and estimates of how sensitive the leading
//! cluster and its invariant subspace are. See SPEC.md.
mod condition;
mod reorder;
mod scalar;
mod small;
mod twofold;

pub use condition::{cluster_condition, Condition};
pub use eig_dense::{never, rsf2csf, Cancel, EigError, C64};
pub use reorder::{ordeig, ordschur, ordschur_clusters, schur_sorted, Error, Region, Reordered};
pub use scalar::{Num, Scalar};

/// The number types whose Schur forms this crate reorders: f64 and [`C64`].
pub trait Field: small::Blocks + reorder::Decompose {}
impl Field for f64 {}
impl Field for C64 {}
