//! The kernels for cone programs: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod sdp_ipm;
mod socp_ipm;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    sdp_ipm::SOLVE,
    socp_ipm::PLAN,
    socp_ipm::SOLVE,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
