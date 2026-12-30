//! The kernels for kernel density estimates, mean shift: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod kde_meanshift;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    kde_meanshift::DENSITY,
    kde_meanshift::SAMPLE,
    kde_meanshift::LOO,
    kde_meanshift::BANDWIDTH,
    kde_meanshift::BINS,
    kde_meanshift::FLAT,
    kde_meanshift::GAUSS,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
