//! The kernels for parabolic cylinder and Coulomb functions: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod parabolic_cylinder;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    parabolic_cylinder::PAIRS,
    parabolic_cylinder::SEQUENCE,
    parabolic_cylinder::COMPLEX,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
