//! Exponential integrators for stiff semilinear systems u' = L u + N(t, u): see SPEC.md.

mod cx;
mod fft;
mod fixed;
mod krylov;
mod linear;
mod phi;
mod rosenbrock;
mod spectral;
mod tableau;

pub use cx::{c64, Cancel, Error, Scalar, C64, MAX_ELEMENTS};
pub use fft::Fft;
pub use fixed::{integrate, Method, Nonlinear, Options, Solution};
pub use krylov::{phi_action, KrylovOptions, KrylovResult};
pub use linear::{Csr, DiagScalar, Diagonal, LinearPart, Sparse, WithSolver};
pub use phi::{phi, phi_matrices, Matrix};
pub use rosenbrock::{integrate_rosenbrock, AdaptiveOptions, AdaptiveSolution, Jacobian, RosenbrockMethod, TimeDerivative};
pub use spectral::{allen_cahn, burgers, gray_scott, kdv, kuramoto_sivashinsky, schroedinger, Dealias, Field, Grid, Note, Spectral, SpectralSolution};
pub use tableau::{ark436, ars443, sbdf, ExpTableau, ImexTableau, Node, Row, Term};

/// The numbers the engine's matrix products need beside the matrices, for whoever adds up what a call takes.
pub const PACKING: usize = sagebrush_nd::gemm::scratch_len();
