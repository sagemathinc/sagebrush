//! The kernels for circles, conics, skeletons, arrangements: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod alpha_shape;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    alpha_shape::SHAPE,
    alpha_shape::SPECTRUM,
    alpha_shape::REGIONS,
    alpha_shape::NEAREST,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
