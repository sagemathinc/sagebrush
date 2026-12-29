//! Banded, tridiagonal, cyclic, bordered, block-tridiagonal and almost block diagonal linear systems.
//! Definitions, error cases and what is proved: SPEC.md. Sources: PROVENANCE.md.

mod abd;
mod band;
mod block;
mod bordered;
mod chol;
mod cyclic;
mod dense;
mod eig;
mod error;
mod lu;
mod num;
mod tri;
mod view;

pub use abd::{AbdBlock, AbdLu, AbdMatrix};
pub use band::{BandMatrix, Norm, SymBand, Uplo};
pub use block::{BlockCyclicLu, BlockTri, BlockTriLu};
pub use bordered::{BorderedLu, BorderedMatrix, LowRankLu};
pub use chol::BandChol;
pub use cyclic::{CyclicBand, CyclicLu, CyclicMethod};
pub use eig::{eigenvalues_in, sturm_count, toeplitz_eigenvalues, Corner};
pub use error::{no_cancel, Cancel, Error, Result, MAX_ELEMENTS};
pub use lu::BandLu;
pub use num::{backward_error, rcond, solve_refined, Det, Factor, LinOp, Refined, Trans};
pub use tri::{
    batch_solve, tridiag_inverse_band, BatchStatus, Evidence, Inertia, InverseBand, SpdTri, SymTriLdl, Thomas,
    ToeplitzTri, TriLu, Tridiag,
};
pub use view::{gather, scatter, MatView, Unused, VecView};
