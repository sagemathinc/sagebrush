//! The kernels for interpolation and splines: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod bspline;
mod gridded_nd;
mod piecewise_cubic;
mod scipy_splines;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    bspline::DESIGN,
    bspline::INTERPOLATE,
    bspline::LEAST_SQUARES,
    gridded_nd::FIT,
    gridded_nd::EVAL,
    piecewise_cubic::CURVE,
    piecewise_cubic::INTEGRAL,
    piecewise_cubic::SUMS,
    scipy_splines::FIT,
    scipy_splines::LSQ,
    scipy_splines::INTERPOLATE,
    scipy_splines::SMOOTH,
    scipy_splines::GRID,
    scipy_splines::SURFACE,
    scipy_splines::ROOTS,
    scipy_splines::SPROOT,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
