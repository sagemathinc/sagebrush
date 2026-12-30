//! The kernels for functions as piecewise Chebyshev series: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod chebfun1d;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    chebfun1d::BUILD,
    chebfun1d::COMPOSE,
    chebfun1d::EVAL,
    chebfun1d::BOUND,
    chebfun1d::COMBINE,
    chebfun1d::CHANGE,
    chebfun1d::MEASURE,
    chebfun1d::ROOTS,
    chebfun1d::CONVERT,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
