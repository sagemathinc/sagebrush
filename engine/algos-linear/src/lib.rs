//! The kernels for dense linear algebra: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod ldl_bk;
mod qz;
mod schur_reorder;
mod subspace;
mod svd_dense;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    ldl_bk::FACTORS,
    ldl_bk::SOLVE,
    qz::EIG,
    qz::SCHUR,
    qz::REORDER,
    qz::ORDEIG,
    schur_reorder::ORDER,
    schur_reorder::EIGENVALUES,
    schur_reorder::CONDITION,
    subspace::ANGLES,
    subspace::POLAR,
    svd_dense::SVD,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
