//! The kernels for triangulations: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod cdt;
mod delaunay2;
mod power_voronoi;
mod predicates;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    cdt::CDT,
    cdt::POLYGON,
    cdt::LOCATE,
    delaunay2::TRIANGLES,
    delaunay2::LOCATE,
    power_voronoi::PLANE,
    power_voronoi::CLIPPED,
    predicates::SIGNS,
    predicates::INPOLYGON,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
