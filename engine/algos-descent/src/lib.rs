//! The kernels for minimizing and curve fitting: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod curve_fit;
mod derivative_free;
mod large_unconstrained;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    curve_fit::FIT,
    derivative_free::POWELL,
    derivative_free::QUADRATIC,
    derivative_free::CONSTRAINED,
    large_unconstrained::STEP,
    large_unconstrained::KRYLOV,
    large_unconstrained::BOUNDED,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
