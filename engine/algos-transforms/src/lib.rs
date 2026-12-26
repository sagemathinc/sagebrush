//! The kernels for integral transforms, series, integral equations: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod hankel_abel;
mod laplace_inversion;
mod oscillatory_weighted;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    hankel_abel::FHT,
    hankel_abel::OFFSET,
    laplace_inversion::FRACTIONS,
    oscillatory_weighted::FINITE,
    oscillatory_weighted::FOURIER,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
