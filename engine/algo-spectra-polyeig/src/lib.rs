//! Eigenvalues and eigenvectors of matrix polynomials P(z) = A_0 + z A_1 + ... + z^d A_d. See SPEC.md.

mod complete;
mod driver;
mod lu;
mod pencil;
mod refine;
mod scalar;
mod values;

pub use driver::{polyeig, Error, Options, Polyeig, Regularity};
pub use qz::{never, Cancel, QzError, C64};
pub use scalar::Scalar;
pub use svd_dense::SvdError;

/// What the two number types need beyond arithmetic.
pub trait Field: Scalar + driver::Lower {}
impl<T: Scalar + driver::Lower> Field for T {}
