//! The kernels for stems, phonetic codes, sentences, readability, languages: the area's wasm module (engine/algo-host says what a row of the table is).
//! Written by scripts/packs.mjs sync, from the files beside this one.
#![cfg(target_arch = "wasm32")]

mod phonetic_stem;

/// The module's kernels, a line each.
const KERNELS: &[algohost::Kernel] = &[
    phonetic_stem::CODES,
    phonetic_stem::SYLLABLES,
    phonetic_stem::COMPARE,
    phonetic_stem::TOKENS,
    phonetic_stem::SENTENCES,
    phonetic_stem::COUNTS,
    phonetic_stem::PROFILE,
    phonetic_stem::GUESS,
];

#[no_mangle]
// SAFETY: an export of the kernels' wasm ABI (no_mangle; the alg_ prefix keeps the symbol
// unique); no unsafe operation.
#[allow(unsafe_code)]
pub extern "C" fn alg_entry(op: u32, kernel: u32) -> i32 {
    algohost::entry(KERNELS, op, kernel)
}
