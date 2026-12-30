//! The kernels for simplicial complexes and their homology: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod complexes;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    complexes::FACETS,
    complexes::FACES,
    complexes::COUNTS,
    complexes::BOUNDARY,
    complexes::HOMOLOGY,
    complexes::PRODUCT,
    complexes::COLLAPSE,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
