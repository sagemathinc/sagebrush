//! The kernels for scores of a model, splits, calibration: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod calibration;
mod cluster_metrics;
mod rank_metrics;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    calibration::REGRESSION,
    calibration::ISOTONIC,
    calibration::VALUES,
    calibration::INCREASES,
    calibration::SIGMOID,
    calibration::SIGMOID_VALUES,
    calibration::TEMPERATURE,
    calibration::SOFTMAX,
    calibration::CURVE,
    cluster_metrics::SILHOUETTE,
    cluster_metrics::CENTROIDS,
    cluster_metrics::AGREEMENT,
    rank_metrics::CURVE,
    rank_metrics::AVERAGE,
    rank_metrics::PAIRS,
    rank_metrics::LOSS,
    rank_metrics::ROWS,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
