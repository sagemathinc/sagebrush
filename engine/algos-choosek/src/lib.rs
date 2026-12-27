//! The kernels for the number of clusters: gap statistic, consensus: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod choose_k;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    choose_k::GAP,
    choose_k::RULE,
    choose_k::CONSENSUS,
    choose_k::CALIBRATE,
    choose_k::DELTA,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
