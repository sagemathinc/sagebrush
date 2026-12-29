//! The generalized eigenproblem A x = lambda B x by the QZ algorithm (see SPEC.md): real and complex
//! generalized Schur form, eigenvalues as pairs (alpha, beta), eigenvectors, reordering.

mod blas;
mod c64;
mod cplx;
mod front;
mod hess;
mod pencil;
mod qz;
mod real;
mod regular;
mod reorder;
mod scalar;
mod types;
mod vecs;

pub use blas::release;
pub use c64::C64;
pub use front::{
    eig, eigvals, ordeig, ordqz, pack_pairs, qz, reorder, values, zeig, zeigvals, zordeig, zordqz, zqz, zreorder, Eig, Eigvals, Region, Reordered,
    Schur,
};
pub use types::{never, Backward, Cancel, EigOpts, Normalize, QzError, Regularity};
