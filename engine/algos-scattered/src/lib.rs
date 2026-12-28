//! The kernels for scattered data and the sphere: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod rbf;
mod scattered;
mod sphere_lebedev;
mod spherical_harmonics;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    rbf::FIT,
    rbf::VALUES,
    rbf::LOCAL,
    scattered::TRIANGULATE,
    scattered::GRADIENTS,
    scattered::EVALUATE,
    scattered::TREE,
    scattered::NEAREST,
    sphere_lebedev::LEBEDEV,
    spherical_harmonics::LEGENDRE_AT,
    spherical_harmonics::LEGENDRE_TABLE,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
