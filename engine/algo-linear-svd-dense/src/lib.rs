//! Dense singular value decomposition, real (f64) and complex ([`C64`]). See SPEC.md.
//!
//! [`svd`] is the decomposition; [`front`] has the conventions of NumPy, SciPy, MATLAB and R.

mod bddc;
mod bdqr;
mod bidiag;
pub mod front;
mod house;
mod jacobi;
mod rot;
mod scalar;
mod secular;
mod svd;
mod types;

/// The steps that the pack linear-subspace (angles between subspaces, the polar decomposition) is built on: not an interface.
#[doc(hidden)]
pub mod parts {
    pub use crate::house::{apply_q, geqrf, largest, Reflectors};
    pub use crate::scalar::{amax1, axpy, dotc, exponent, scale2, sq, Ctx};
    pub use crate::svd::svd_scaled;
    pub use crate::types::{size, zeros};
}

pub use scalar::Scalar;
pub use svd::{bidiagonal_svd, conj_transpose, singular_values, svd, Method, Side, Svd, Vectors};
pub use types::{Mat, SvdError, C64};
