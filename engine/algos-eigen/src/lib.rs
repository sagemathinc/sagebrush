//! The kernels for dense eigenvalues, banded matrices: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod banded;
mod eig_dense;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    banded::SOLVE,
    banded::SOLVE_DEFINITE,
    banded::CHOLESKY,
    banded::CHO_SOLVE,
    banded::EIGENVALUES,
    eig_dense::EIG,
    eig_dense::SCHUR,
    eig_dense::HESSENBERG,
    eig_dense::BALANCE,
    eig_dense::EIGH,
    eig_dense::TRIDIAGONAL,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
