//! What happens when the computer doesn't give the memory a call asks for.
//!
//! Rust's collections end the process when an allocation fails, and here the
//! process is the person's whole session.  So the addon holds spare memory that
//! it never touches (on most systems address space only): a small block, for the
//! session, and a large one while a call runs that uses more than a little
//! memory.  When an allocation fails, the large block is given back, or else
//! the small one, and the allocation asked for again.  If a new spare, or a
//! smaller one, can be had after that, or the small one is still held and is
//! as large as any block the call asked for, the call goes on; if not, it is
//! asked to stop, as Ctrl-C asks it: at its next check it unwinds, its memory is
//! freed, and the host is told "no_memory" (engine.rs), a MemoryError.  The next
//! call works.
//!
//! JavaScript makes the reply once the call is over, and ends the process when it
//! has no room for that: a call that couldn't be given the largest spare gives
//! the small one back as well, and the next call takes one again.
//!
//! What it does not cover: an allocation larger than what is left with the
//! spare given back (the spare grows with the largest block asked for, so that
//! a table that doubles fits), a call that takes the whole spare before its
//! next check, a call of small allocations only that starts with less than the
//! least of SMALLER left, and a system that ends processes instead of refusing
//! memory.

use std::alloc::{GlobalAlloc, Layout, System};
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, AtomicPtr, AtomicUsize, Ordering::SeqCst};

/// The spare's sizes, the largest the computer gives being taken.  A call that
/// can't be given even the least after a failed allocation has run short, and
/// so has one that can't be given a spare of its largest block yet: its next
/// block may be as large.
const BLOCK: usize = 64 << 20;
const SIZES: [usize; 5] = [BLOCK, 32 << 20, 16 << 20, 8 << 20, 4 << 20];
/// The session's small spare: for a call that runs short before its first large
/// allocation, and for one that still allocates on its way to a check.  Only
/// this one is held between calls, when JavaScript allocates.
const SMALL: usize = 4 << 20;
/// What the session holds while the computer doesn't give SMALL, the largest it does give.
const SMALLER: [usize; 4] = [2 << 20, 1 << 20, 512 << 10, 256 << 10];
/// The first allocation of a call at least this large makes the spare: small
/// calls, the most frequent, never pay for one.
pub const LARGE: usize = 64 << 10;
const ALIGN: usize = 4096;
/// How often a failed allocation is asked for again once the spare is back.
const TRIES: usize = 1000;

/// Whether a call is running; its spare and the session's, whose first word is
/// the size (null: none); whether the call has asked for its spare; the
/// largest block it asked for; and whether the call ran short.
static RUNNING: AtomicBool = AtomicBool::new(false);
static SPARE: AtomicPtr<usize> = AtomicPtr::new(null_mut());
static SESSION: AtomicPtr<usize> = AtomicPtr::new(null_mut());
static ASKED: AtomicBool = AtomicBool::new(false);
static LARGEST: AtomicUsize = AtomicUsize::new(0);
static SHORT: AtomicBool = AtomicBool::new(false);

pub struct Spared;

#[global_allocator]
static ALLOCATOR: Spared = Spared;

/// The call's spare's size (0: none), for the decision that needs no exact answer.
static HELD: AtomicUsize = AtomicUsize::new(0);
/// The session's spare's size (0: none), likewise.
static KEPT: AtomicUsize = AtomicUsize::new(0);

/// One running call: its shortage and its spare end with it, however it ends.
pub struct Call(());

impl Call {
    pub fn enter() -> Call {
        // (made once, and again after a shortage took it; one smaller than SMALL is replaced as soon as a larger one
        // can be had)
        let kept = KEPT.load(SeqCst);
        if kept < SMALL {
            if let Some(&s) = [SMALL].iter().chain(&SMALLER).find(|&&s| s > kept && hold(&SESSION, s)) {
                KEPT.store(s, SeqCst);
            }
        }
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
        LARGEST.store(0, SeqCst);
        if SHORT.swap(false, SeqCst) {
            sagebrush_interrupt::clear();
        }
        // (a call that couldn't be given the largest spare leaves little: the session's goes back too, since JavaScript
        // makes the reply next and ends the process when it has no room for it.  The next call takes one again)
        if ASKED.swap(false, SeqCst) && HELD.load(SeqCst) < BLOCK {
            KEPT.store(0, SeqCst);
            free(SESSION.swap(null_mut(), SeqCst));
        }
        give_back();
    }
}

fn layout(size: usize) -> Layout {
    // (a size too large for any layout gives a small one, which `hold` refuses: the allocator must not panic)
    Layout::from_size_align(size, ALIGN).unwrap_or(Layout::new::<usize>())
}

/// Put a new spare of `size` bytes in place of the one in `slot`; false, and
/// that one kept, when it can't be had.
#[allow(unsafe_code)]
fn hold(slot: &AtomicPtr<usize>, size: usize) -> bool {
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
    free(slot.swap(p, SeqCst));
    true
}

/// The call's spare made or replaced, `size` bytes.
fn hold_call(size: usize) -> bool {
    let ok = hold(&SPARE, size);
    if ok {
        HELD.store(size, SeqCst);
    }
    ok
}

/// Free a spare taken out of its slot; whether there was one.
#[allow(unsafe_code)]
fn free(p: *mut usize) -> bool {
    if p.is_null() {
        return false;
    }
    // SAFETY: `p` came out of its slot by a swap, so it is this caller's alone; `hold` made it with System and the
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
    // (once per call, and once per size below: a spare that can't be had isn't asked for again and again.  With none
    // the call goes on: what it needs may still fit, and the session's small spare is there.  With neither, the next
    // allocation that fails would end the process, so the call is asked to stop)
    if !ASKED.swap(true, SeqCst) && !SIZES.iter().any(|&s| hold_call(s)) && KEPT.load(SeqCst) == 0 {
        stop();
    }
    if LARGEST.fetch_max(size, SeqCst) < size && size > BLOCK / 2 {
        let _ = hold_call(size.saturating_mul(2));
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

/// After a failed allocation of `size`: the call's spare given back and the allocation
/// tried again, then the session's; when no new spare can be had after it and
/// the session's isn't there, or is smaller than a block the call may ask for
/// again, the call asked to stop.
fn failed(size: usize, again: impl Fn() -> *mut u8) -> *mut u8 {
    // (asked for more than once: glibc sorts at most 10,000 freed pieces per request, oldest first, so after a
    // computation that freed many the block just given back is reached only by a later request)
    let retry = || (0..TRIES).map(|_| again()).find(|p| !p.is_null()).unwrap_or(null_mut());
    let mut p = null_mut();
    if give_back() {
        p = retry();
    }
    if p.is_null() {
        KEPT.store(0, SeqCst);
        if free(SESSION.swap(null_mut(), SeqCst)) {
            p = retry();
        }
    }
    let least = LARGEST.fetch_max(size, SeqCst).max(size).min(BLOCK);
    if !SIZES.iter().any(|&s| s >= least && hold_call(s)) && KEPT.load(SeqCst) < least {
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
    failed(l.size(), || System.alloc(l))
}

// SAFETY: alloc_zeroed's own contract, passed on.
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
unsafe fn again_zeroed(l: Layout) -> *mut u8 {
    failed(l.size(), || System.alloc_zeroed(l))
}

// SAFETY: realloc's own contract, passed on (a failed realloc leaves `old` as it was).
#[cold]
#[inline(never)]
#[allow(unsafe_code)]
unsafe fn again_realloc(old: *mut u8, l: Layout, size: usize) -> *mut u8 {
    failed(size, || System.realloc(old, l, size))
}
