//! The size of the last allocation that failed. A failed allocation ends a
//! WebAssembly call without a word, so the module's allocator (live.rs) keeps
//! its size here and the host reads it (engine/web's sb_refused_bytes). In
//! every build, as engine/web is part of the native addon too; there nothing
//! writes it and it stays 0.

use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

#[cfg(any(test, target_arch = "wasm32", feature = "test-hooks"))]
pub(super) fn keep(size: usize) {
    NOT_GIVEN.store(size, Relaxed);
}

static NOT_GIVEN: AtomicUsize = AtomicUsize::new(0);

/// The size of the last allocation that failed; 0: none since it was forgotten.
pub fn not_given() -> usize {
    NOT_GIVEN.load(Relaxed)
}

pub fn forget_not_given() {
    NOT_GIVEN.store(0, Relaxed);
}
