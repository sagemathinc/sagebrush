//! Subspaces of R^m and C^m given by matrices: principal angles and distances; and the polar decomposition. See SPEC.md.
//!
//! The singular value decomposition and the QR factorization under them are the pack linear-svd-dense's.

pub mod angles;
mod inverse;
pub mod more;
pub mod polar;

pub use angles::{principal_angles, Angles, Span};
pub use polar::{polar, How, Polar, PolarSide};
pub use svd_dense::{bidiagonal_svd, conj_transpose, singular_values, svd, Mat, Method, Scalar, Side, Svd, SvdError, Vectors, C64};
