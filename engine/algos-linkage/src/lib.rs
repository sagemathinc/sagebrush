//! The kernels for records of two tables that mean the same: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod record_linkage;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    record_linkage::PAIRS,
    record_linkage::PATTERNS,
    record_linkage::SCORES,
    record_linkage::TEXTS,
    record_linkage::SOUNDEX,
    record_linkage::EM,
    record_linkage::MASSES,
    record_linkage::SPACE,
    record_linkage::WEIGHTS,
    record_linkage::RULE,
    record_linkage::ASSIGN,
    record_linkage::GREEDY,
    record_linkage::CLUSTERS,
    record_linkage::EVALUATE,
    record_linkage::FOUND,
    record_linkage::CHANCES,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
