//! What happens when the computer doesn't give the memory a call asks for.
//!
//! Rust's collections end the process when an allocation fails, and here the
//! process is the person's whole session.  So while a call runs that uses more
//! than a little memory, and after it, the addon holds a spare block it never
//! touches (on most systems address space only).  When an allocation fails, the spare is
//! given back and the allocation asked for again.  If a new spare, or a smaller
//! one, can be had after that, nothing happened; if not, the call is asked to stop, as
//! Ctrl-C asks it: at its next check it unwinds, its memory is freed, and the
//! host is told "no_memory" (engine.rs), a MemoryError.  The next call works.
//!
//! What it does not cover: an allocation larger than what is left with the
//! spare given back (the spare grows with the largest block asked for, so that
//! a table that doubles fits), a call that takes the whole spare before its
//! next check, and a system that ends processes instead of refusing memory.

use std::alloc::{GlobalAlloc, Layout, System};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicUsize, Ordering::SeqCst};

/// The spare's sizes, the largest the computer gives being taken: a call that
/// can't be given even the least has run short.
const BLOCK: usize = 64 << 20;
const SIZES: [usize; 3] = [BLOCK, 32 << 20, 16 << 20];
/// The first allocation of a call at least this large makes the spare: small
/// calls, the most frequent, never pay for one.
pub const LARGE: usize = 64 << 10;
const ALIGN: usize = 4096;
/// How often a failed allocation is asked for again once the spare is back.
const TRIES: usize = 1000;

/// Whether a call is running; its spare, whose first word is its size (null:
/// none); the largest allocation the spare was grown for; and whether the
/// call ran short.
static RUNNING: AtomicBool = AtomicBool::new(false);
static SPARE: AtomicPtr<usize> = AtomicPtr::new(null_mut());
static GROWN: AtomicUsize = AtomicUsize::new(BLOCK / 2);
static SHORT: AtomicBool = AtomicBool::new(false);

pub struct Spared;

#[global_allocator]
static ALLOCATOR: Spared = Spared;

/// The spare's size (0: none), for the decisions that need no exact answer.
static HELD: AtomicUsize = AtomicUsize::new(0);

/// One running call: its shortage ends with it, however it ends, and so does
/// a spare of any size but the usual one, which stays for the next call.
pub struct Call(());

impl Call {
    pub fn enter() -> Call {
        RUNNING.store(true, SeqCst);
        Call(())
    }

    /// Whether the call was asked to stop because memory ran short.
    pub fn short(&self) -> bool {
        SHORT.load(SeqCst)
    }
}

impl Drop for Call {
    fn drop(&mut self) {
        RUNNING.store(false, SeqCst);
        GROWN.store(BLOCK / 2, SeqCst);
        if SHORT.swap(false, SeqCst) {
            sagebrush_interrupt::clear();
        }
        if HELD.load(SeqCst) != BLOCK {
            give_back();
        }
    }
}

fn layout(size: usize) -> Layout {
    // (a size too large for any layout gives a small one, which `hold` refuses: the allocator must not panic)
    Layout::from_size_align(size, ALIGN).unwrap_or(Layout::new::<usize>())
}

/// Put a new spare of `size` bytes in place of the present one; false, and the
/// present one kept, when it can't be had.
#[allow(unsafe_code)]
fn hold(size: usize) -> bool {
    let l = layout(size);
    if l.size() != size {
        return false;
    }
    // SAFETY: `size` is not zero (every caller's is at least the least of SIZES).
    let p = unsafe { System.alloc(l) } as *mut usize;
    if p.is_null() {
        return false;
    }
    // SAFETY: a fresh block of at least one word, aligned to ALIGN.
    unsafe { p.write(size) };
    free(SPARE.swap(p, SeqCst));
    HELD.store(size, SeqCst);
    true
}

/// Free a spare taken out of SPARE; whether there was one.
#[allow(unsafe_code)]
fn free(p: *mut usize) -> bool {
    if p.is_null() {
        return false;
    }
    // SAFETY: `p` came out of SPARE by a swap, so it is this caller's alone; `hold` made it with System and the
    // layout of the size in its first word.
    unsafe { System.dealloc(p.cast(), layout(p.read())) };
    true
}

fn give_back() -> bool {
    HELD.store(0, SeqCst);
    free(SPARE.swap(null_mut(), SeqCst))
}

/// After an allocation of `size` >= LARGE: the call's spare made, or made
/// larger for a block that may be asked for again at twice its size.
#[cold]
#[inline(never)]
fn large(size: usize) {
    if !RUNNING.load(SeqCst) || SHORT.load(SeqCst) {
        return;
    }
    if SPARE.load(SeqCst).is_null() && !SIZES.iter().any(|&s| hold(s)) {
        return stop();
    }
    // (once per size: a spare that can't be had isn't asked for again and again)
    if GROWN.fetch_max(size, SeqCst) < size {
        let _ = hold(size.saturating_mul(2));
    }
}

/// The running call asked to stop at its next check, for want of memory.
fn stop() {
    if RUNNING.load(SeqCst) {
        SHORT.store(true, SeqCst);
        sagebrush_interrupt::request();
    }
}

/// Whether the computer gives `bytes` now (asked for and given straight back):
/// before a large request is worked on, whose first steps take a few times
/// its size with no check between them.
pub fn room(bytes: usize) -> bool {
    if HELD.load(SeqCst) >= bytes {
        return true;
    }
    let mut v: Vec<u8> = Vec::new();
    let ok = v.try_reserve_exact(bytes).is_ok();
    // (kept from the optimizer, which may drop an unused allocation and take it as given)
    std::hint::black_box(&v);
    ok
}

/// After a failed allocation: the spare given back and the allocation tried
/// again; when no new spare can be had after it, the call asked to stop.
fn failed(again: impl Fn() -> *mut u8) -> *mut u8 {
    if !give_back() {
        return null_mut();
    }
    // (asked for more than once: glibc sorts at most 10,000 freed pieces per request, oldest first, so after a
    // computation that freed many the block just given back is reached only by a later request)
    let p = (0..TRIES).map(|_| again()).find(|p| !p.is_null()).unwrap_or(null_mut());
    if !SIZES.iter().any(|&s| hold(s)) {
        stop();
    }
    p
}

// SAFETY: every block is System's, from a call with the same layout, and every contract is passed on unchanged: a
// failed first try leaves nothing allocated (or, for realloc, the old block as it was), so it can be asked again.
// Nothing here allocates through this allocator or panics: atomics, System, and Stop's request (a store).
// (The retries are functions of their own, given plain numbers, so that an allocation that succeeds costs two
// comparisons.)
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Spared {
    #[inline]
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        given(System.alloc(l), l.size(), || again_alloc(l))
    }

    #[inline]
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 {
        given(System.alloc_zeroed(l), l.size(), || again_zeroed(l))
    }

    #[inline]
    unsafe fn realloc(&self, old: *mut u8, l: Layout, size: usize) -> *mut u8 {
        given(System.realloc(old, l, size), size, || again_realloc(old, l, size))
    }

    #[inline]
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
}

/// An allocation of `size` as it came, or tried again when it failed.
#[inline(always)]
fn given(p: *mut u8, size: usize, again: impl FnOnce() -> *mut u8) -> *mut u8 {
    if p.is_null() {
        return again();
    }
    if size >= LARGE {
        large(size);
    }
    p
}

// SAFETY: (this and the two below) alloc's own contract, passed on.
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
unsafe fn again_alloc(l: Layout) -> *mut u8 {
    failed(|| System.alloc(l))
}

// SAFETY: alloc_zeroed's own contract, passed on.
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
unsafe fn again_zeroed(l: Layout) -> *mut u8 {
    failed(|| System.alloc_zeroed(l))
}

// SAFETY: realloc's own contract, passed on (a failed realloc leaves `old` as it was).
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
unsafe fn again_realloc(old: *mut u8, l: Layout, size: usize) -> *mut u8 {
    failed(|| System.realloc(old, l, size))
}
