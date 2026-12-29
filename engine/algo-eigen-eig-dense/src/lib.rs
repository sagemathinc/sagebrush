//! Dense eigenproblems (see SPEC.md): balancing, Hessenberg reduction, small-bulge multishift QR with
//! aggressive early deflation, real and complex Schur forms, eigenvectors, eigenvalue condition numbers;
//! symmetric and Hermitian eigenproblems by tridiagonalization and divide and conquer.

mod types;
pub use types::{cancelled, check_square, never, BalanceJob, Balanced, C64, Cancel, EigError, EigOpts, MAX_N};

// internal kernels: not public (they take raw indices and trust their callers); the API below validates
mod balance;
mod blas;
mod hess;
mod house;
mod hqr;
mod real;
mod small;
mod trevc;
mod sym;
mod tridiag;
mod zbal;
mod zeig;
mod zhess;
mod zlaqr;
mod zqr;
mod zutil;
mod zvec;

pub mod frontend;

pub use balance::{balance_matlab, gebal};
pub use sym::{eigh, zeigh, Eigh, Uplo, ZEigh};
pub use tridiag::tridiag_eig;
pub use zbal::{zbalance_matlab, zgebal};
pub use zeig::{zcondeig, zeig, zeigvals, zschur, ZCondEig, ZEig, ZSchur};
pub use zhess::{zhessenberg, ZHess};
pub use real::{condeig, eig, eigvals, hessenberg, pack_complex, rsf2csf, schur, CondEig, Eig, Hess, Schur};

#[cfg(feature = "stats")]
pub use hqr::STATS;
