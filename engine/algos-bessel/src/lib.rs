//! The kernels for Bessel functions of real numbers, their derivatives and zeros: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod bessel_deriv_zeros;
mod bessel_int;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    bessel_deriv_zeros::DERIVATIVE,
    bessel_deriv_zeros::HANKEL,
    bessel_deriv_zeros::SPHERICAL,
    bessel_deriv_zeros::RICCATI,
    bessel_deriv_zeros::ZEROS,
    bessel_int::VALUES,
    bessel_int::MATLAB,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
