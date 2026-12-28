//! The kernels for integration in one variable: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod adaptive_gk;
mod fixed_rules;
mod quadgk;
mod tanhsinh;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    adaptive_gk::QUAD,
    fixed_rules::CUMULATIVE_SIMPSON,
    fixed_rules::ROMB,
    fixed_rules::ROMB_TABLE,
    fixed_rules::NEWTON_COTES,
    quadgk::LINE,
    quadgk::NESTED,
    tanhsinh::TANHSINH,
    tanhsinh::NSUM,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
