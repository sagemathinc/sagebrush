//! The kernels for robust regression and location: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod base_stats;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    base_stats::OUTLIERS,
    base_stats::FILL,
    base_stats::MOVMAD,
    base_stats::LSCOV,
    base_stats::DETREND,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
