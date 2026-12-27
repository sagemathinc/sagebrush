//! Sagebrush's numerics core: dense f64 kernels on column-major storage (design: numerics-core r4.2).
//!
//! The operation and blocking layers ([`gemm`]) are written once; under them, one small microkernel per
//! target ([`micro`]): portable scalar, WebAssembly SIMD128, AVX2+FMA (x86-64, detected) and NEON (aarch64),
//! each enabled only once a CI host executes it (r4.2 §12); AVX-512 later.
//!
//! Determinism (r4.2 §7): every element of a product is summed in the same order (k in blocks of
//! [`gemm::KC`], in order; within a block p = 0, 1, ...; then added into C) whatever the thread count, the
//! column partition and the tile shape. Kernels without FMA give the bits of the portable scalar kernel;
//! kernels with a fused multiply-add give the bits of the scalar `mul_add` kernel ([`micro`]). So a result is
//! bit-identical across thread counts on one backend and kernel.
#![cfg_attr(all(target_arch = "wasm32", not(feature = "library")), no_std)]

pub mod boundary;
pub mod chol;
pub mod cond;
pub mod gemm;
pub mod lu;
pub mod micro;
pub mod qr;
mod reflect;
mod scale;
pub mod solve;
pub mod trinv;
#[cfg(all(target_arch = "wasm32", not(feature = "library")))]
pub mod wasm;
