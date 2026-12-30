//! The kernels for complex Bessel, Hankel, Kelvin and Struve functions: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod bessel_complex;
mod kelvin_struve;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    bessel_complex::BESSEL,
    kelvin_struve::VALUES,
    kelvin_struve::KELVIN,
    kelvin_struve::ZEROS,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
