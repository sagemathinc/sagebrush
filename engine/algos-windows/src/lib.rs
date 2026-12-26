//! The kernels for rolling, expanding and exponentially weighted windows: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod roll_moments;
mod roll_order;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    roll_moments::ROLL,
    roll_moments::TIMES,
    roll_moments::WEIGHTED,
    roll_order::ROLL,
    roll_order::TIMES,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
