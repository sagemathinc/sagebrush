//! Live wasm heap blocks. The initial pages cover the module, stack and
//! initial heap slack. Capture them *before* the first allocation, even
//! when the first ledger read comes after a large host input allocation.

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

static BASE: AtomicU64 = AtomicU64::new(0);
static HEAP: AtomicU64 = AtomicU64::new(0);

pub struct LiveAllocator;

// The web integration tests link the library without cfg(test), but
// enable test-hooks through their dev-dependency and own their allocators.
#[cfg(all(target_arch = "wasm32", target_os = "unknown", feature = "wasm-live",
          not(any(feature = "test-hooks", feature = "ledger-audit"))))]
#[global_allocator]
static ALLOC: LiveAllocator = LiveAllocator;

fn baseline() -> u64 {
    let base = BASE.load(Relaxed);
    if base != 0 {
        return base;
    }
    #[cfg(target_arch = "wasm32")]
    let base = super::growth::paged_committed().unwrap_or(0);
    // The native test binary installs the same allocator over System.
    #[cfg(not(target_arch = "wasm32"))]
    let base = super::PAGE;
    BASE.store(base, Relaxed);
    base
}

pub(super) fn usage(resident: u64) -> Option<u64> {
    if BASE.load(Relaxed) == 0 {
        // Without this allocator (e.g. WASI tests), keep charging all
        // committed pages. Only the allocator initializes BASE on wasm.
        #[cfg(target_arch = "wasm32")]
        return super::growth::paged_committed().map(|c| c.saturating_add(resident));
        #[cfg(not(target_arch = "wasm32"))]
        return None; // fake pages without a counting allocator
    }
    Some(baseline().saturating_add(HEAP.load(Relaxed).max(resident)))
}

#[cfg(not(target_arch = "wasm32"))]
static PEAK: AtomicU64 = AtomicU64::new(0);

#[cfg(not(target_arch = "wasm32"))]
pub fn reset_peak() -> u64 {
    PEAK.swap(HEAP.load(Relaxed), Relaxed)
}

fn add(n: usize) {
    HEAP.fetch_add(n as u64, Relaxed);
    #[cfg(not(target_arch = "wasm32"))]
    PEAK.fetch_max(HEAP.load(Relaxed), Relaxed);
}

#[cfg(test)]
static FAIL_NEXT_REALLOC: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

// SAFETY: forward the original pointer, layout and size to System. Only
// infallible atomics and memory.size surround it, with no locks, allocation
// or callbacks. Failed realloc leaves the original block fully counted.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for LiveAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        baseline();
        let p = System.alloc(layout);
        if !p.is_null() {
            add(layout.size());
        } else {
            super::not_given::keep(layout.size());
        }
        p
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        baseline();
        let p = System.alloc_zeroed(layout);
        if !p.is_null() {
            add(layout.size());
        } else {
            super::not_given::keep(layout.size());
        }
        p
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        System.dealloc(ptr, layout);
        HEAP.fetch_sub(layout.size() as u64, Relaxed);
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        #[cfg(test)]
        let fail = FAIL_NEXT_REALLOC.swap(false, Relaxed);
        #[cfg(not(test))]
        let fail = false;
        let p = if fail { std::ptr::null_mut() } else { System.realloc(ptr, layout, size) };
        if !p.is_null() {
            add(size);
            HEAP.fetch_sub(layout.size() as u64, Relaxed);
        } else {
            super::not_given::keep(size);
        }
        p
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
#[allow(unsafe_code)]
fn failed_realloc_keeps_the_original_block_counted() {
    // Native unit tests use System globally. Only this block goes through
    // LiveAllocator. Restore the baseline for the synthetic page tests.
    let _g = super::tests::SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let layout = Layout::from_size_align(64, 8).unwrap();
    // SAFETY: the block is nonempty, doubling preserves alignment, and a
    // null realloc leaves the original pointer and layout valid to free.
    unsafe {
        let ptr = LiveAllocator.alloc(layout);
        assert!(!ptr.is_null());
        let before = HEAP.load(Relaxed);
        FAIL_NEXT_REALLOC.store(true, Relaxed);
        assert!(LiveAllocator.realloc(ptr, layout, 128).is_null());
        let after = HEAP.load(Relaxed);
        LiveAllocator.dealloc(ptr, layout);
        let freed = usage(0);
        BASE.store(0, Relaxed);
        reset_peak();
        assert_eq!(before, 64);
        assert_eq!(after, before);
        assert_eq!(super::not_given(), 128);
        super::forget_not_given();
        assert_eq!(super::not_given(), 0);
        assert_eq!(freed, Some(super::PAGE));
    }
}
