//! The wasm module of the clustering and minimization kernels (wasm/sagebrush-algos.wasm), fetched at the first call
//! of one: the kernels themselves are engine/algo-*, each a crate without unsafe code or dependencies.  Slots,
//! callbacks and codes are engine/algo-host's, and the host's side is src/runtime/algos.ts, the one caller of the
//! exports.
#![cfg(target_arch = "wasm32")]

mod learn;
mod scipy;
