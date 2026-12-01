//! An allocation the engine's allocator can't satisfy, remembered for the
//! host.  In WebAssembly a failed allocation is Rust's alloc-error abort, an
//! `unreachable` trap that the host (src/runtime/engine.ts) already catches
//! and recovers from by retiring the instance; with the failed size recorded
//! here, read back through `sb_alloc_failed`, the host raises a MemoryError
//! naming the bytes instead of an untyped RuntimeError (William, Dec 1 2026:
//! a memory guard only turns an abort into a MemoryError).

use std::alloc::{GlobalAlloc, Layout};
use std::sync::atomic::{AtomicU64, Ordering::Relaxed};

/// The size of the last allocation that failed, 0 when none since the last
/// [`take`].
static FAILED: AtomicU64 = AtomicU64::new(0);

/// An allocator that forwards every call to `A` and records the size of a
/// request `A` refuses (a null pointer), changing nothing else.
pub struct Recording<A>(pub A);

// SAFETY: every method forwards its arguments unchanged to the inner
// allocator, whose GlobalAlloc contract therefore carries over; `note` only
// reads the returned pointer and stores a size in this module's own atomic.
#[allow(unsafe_code)]
unsafe impl<A: GlobalAlloc> GlobalAlloc for Recording<A> {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        note(unsafe { self.0.alloc(l) }, l.size())
    }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        note(unsafe { self.0.alloc_zeroed(l) }, l.size())
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        unsafe { self.0.dealloc(p, l) }
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        note(unsafe { self.0.realloc(p, l, n) }, n)
    }
}

fn note(p: *mut u8, size: usize) -> *mut u8 {
    if p.is_null() {
        FAILED.store(size as u64, Relaxed);
    }
    p
}

/// The size of the last failed allocation, cleared: 0 when there was none.
pub fn take() -> u64 {
    FAILED.swap(0, Relaxed)
}

#[cfg(target_arch = "wasm32")]
#[global_allocator]
static ALLOC: Recording<std::alloc::System> = Recording(std::alloc::System);

#[cfg(test)]
mod tests {
    use super::*;

    /// An inner allocator that refuses everything over 1 KiB.
    struct Small;
    // SAFETY: test only; forwards what it accepts to System, refuses (null)
    // what it doesn't, as the GlobalAlloc contract allows.
    #[allow(unsafe_code)]
    unsafe impl GlobalAlloc for Small {
        unsafe fn alloc(&self, l: Layout) -> *mut u8 {
            if l.size() > 1024 { std::ptr::null_mut() } else { unsafe { std::alloc::System.alloc(l) } }
        }
        unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
            unsafe { std::alloc::System.dealloc(p, l) }
        }
    }

    #[test]
    #[allow(unsafe_code)]
    fn a_refused_request_is_recorded_once() {
        let a = Recording(Small);
        let small = Layout::from_size_align(64, 8).unwrap();
        // SAFETY: a valid non-zero layout; the block is freed with the same layout
        let p = unsafe { a.alloc(small) };
        assert!(!p.is_null());
        assert_eq!(take(), 0);
        // SAFETY: as above; the inner allocator refuses it (null), nothing to free
        let q = unsafe { a.alloc(Layout::from_size_align(1 << 20, 8).unwrap()) };
        assert!(q.is_null());
        assert_eq!(take(), 1 << 20);
        assert_eq!(take(), 0);
        // SAFETY: p came from this allocator with this layout
        unsafe { a.dealloc(p, small) };
    }
}
