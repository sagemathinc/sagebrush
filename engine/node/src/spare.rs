//! What happens when the computer doesn't give the memory a call asks for.
//!
//! Rust's collections end the process when an allocation fails, and here the
//! process is the person's whole session.  So the addon holds spare memory that
//! it never touches (on most systems address space only): a small block, for the
//! session, and a large one while a call runs that uses more than a little
//! memory.  When an allocation fails, the large block is given back, or else
//! the small one, and the allocation asked for again.  If a new spare, or a
//! smaller one, can be had after that, nothing happened; if not, the call is
//! asked to stop, as Ctrl-C asks it: at its next check it unwinds, its memory is
//! freed, and the host is told "no_memory" (engine.rs), a MemoryError.  The next
//! call works.
//!
//! A session that has given its small block back and can't have it again holds a
//! smaller one, and its calls stop sooner: once malloc has no room for four times
//! the largest block asked for.
//!
//! A large text reply is handed over only when JavaScript has room for its own copy; for that the small block is
//! given back too.
//!
//! What it does not cover: an allocation larger than what is left with the
//! spare given back (the spare grows with the largest block asked for, so that
//! a table that doubles fits), a call that takes the whole spare before its
//! next check, a session that starts with less than SMALL left, a call of small
//! allocations only that starts with less than the least of SMALLER left, and a
//! system that ends processes instead of refusing memory.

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
/// What a session that has held SMALL, and lost it, holds while it can't have it again: the largest it can have.
const SMALLER: [usize; 4] = [2 << 20, 1 << 20, 512 << 10, 256 << 10];
/// What a call has to be left beside its own spare.
const WORK: usize = 1 << 20;
/// What JavaScript has to be left beside its copy of a reply: V8 may enlarge its heap as it makes the string, by up
/// to about this much, and ends the process when it can't.
const JS: usize = 2 << 20;
/// The first allocation of a call at least this large makes the spare: small
/// calls, the most frequent, never pay for one.
pub const LARGE: usize = 64 << 10;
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
/// Whether the session has held SMALL.  One that never could goes on without: it started with less than that left, and
/// what little it does may fit, but not beside a spare.
static ONCE: AtomicBool = AtomicBool::new(false);

/// One running call: its shortage and its spare end with it, however it ends.
pub struct Call(());

impl Call {
    pub fn enter() -> Call {
        // (made once, and again after it was given back; a smaller one is replaced as soon as a larger can be had)
        let kept = KEPT.load(SeqCst);
        if kept < SMALL && !keep(SMALL) && ONCE.load(SeqCst) {
            keep(kept + 1);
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
        ASKED.store(false, SeqCst);
        give_back();
    }
}

/// A block for a spare, on Unix from the system, not from malloc: glibc's malloc takes a freed block of up to 32 MiB as
/// a sign to keep such blocks from then on, and what the process frees later doesn't go back to JavaScript.
#[allow(unsafe_code)]
fn take(size: usize) -> *mut usize {
    #[cfg(unix)]
    {
        // SAFETY: a new private mapping, at an address the system chooses: no existing memory is touched.
        let p = unsafe { libc::mmap(null_mut(), size, libc::PROT_READ | libc::PROT_WRITE, libc::MAP_PRIVATE | libc::MAP_ANON, -1, 0) };
        if p == libc::MAP_FAILED {
            null_mut()
        } else {
            p.cast()
        }
    }
    #[cfg(not(unix))]
    match Layout::from_size_align(size, 4096) {
        // SAFETY: `size` is not zero.
        Ok(l) if size > 0 => unsafe { System.alloc(l) }.cast(),
        _ => null_mut(),
    }
}

/// Give back what `take(size)` gave.
#[allow(unsafe_code)]
fn put(p: *mut usize, size: usize) {
    // SAFETY: `p` is a mapping of `size` bytes that `take` made and nothing uses any more.
    #[cfg(unix)]
    unsafe {
        libc::munmap(p.cast(), size);
    }
    // SAFETY: `take` made `p` with System and this layout, and nothing uses it any more.
    #[cfg(not(unix))]
    if let Ok(l) = Layout::from_size_align(size, 4096) {
        unsafe { System.dealloc(p.cast(), l) }
    }
}

/// Put a new spare of `size` bytes in place of the one in `slot`; false, and
/// that one kept, when it can't be had.
#[allow(unsafe_code)]
fn hold(slot: &AtomicPtr<usize>, size: usize) -> bool {
    let p = take(size);
    if p.is_null() {
        return false;
    }
    // SAFETY: a fresh block of at least one word (every size is at least the least of SMALLER), aligned to a page.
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
    // SAFETY: `p` came out of its slot by a swap, so it is this caller's alone; `hold` wrote its size in its first word.
    let size = unsafe { p.read() };
    put(p, size);
    true
}

/// The session's spare made or replaced, the largest of its sizes that can be had, not less than `least`.
fn keep(least: usize) -> bool {
    match [SMALL].iter().chain(&SMALLER).find(|&&s| s >= least && hold(&SESSION, s)) {
        Some(&s) => {
            KEPT.store(s, SeqCst);
            ONCE.fetch_or(s == SMALL, SeqCst);
            true
        }
        None => false,
    }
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
    // the call goes on: what it needs may still fit, and the session's small spare is there.  A spare that leaves less
    // than WORK is none: the call would have to have it back at once, and be stopped)
    if !ASKED.swap(true, SeqCst) {
        let _ = SIZES.iter().any(|&s| hold_call(s));
        if HELD.load(SeqCst) == SMALL && !free_for(WORK) {
            give_back();
        }
    }
    if LARGEST.fetch_max(size, SeqCst) < size {
        if size > BLOCK / 2 {
            let _ = hold_call(size.saturating_mul(2));
        }
        // (a session that has lost SMALL, and has less now or nothing: a block much larger than this one would end the
        // process, so there has to be room for one)
        if KEPT.load(SeqCst) < SMALL && HELD.load(SeqCst) == 0 && ONCE.load(SeqCst) && !malloc_gives(size.saturating_mul(4)) {
            stop();
        }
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
    malloc_gives(bytes)
}

/// Whether malloc gives `bytes`, from the system or from what was freed before.
#[allow(unsafe_code)]
fn malloc_gives(bytes: usize) -> bool {
    let Ok(l) = Layout::from_size_align(bytes.max(1), 16) else {
        return false;
    };
    // SAFETY: a layout of a size that isn't zero, and the block given back with the same.
    unsafe {
        // (kept from the optimizer, which may drop an unused allocation and take it as given)
        let p = std::hint::black_box(System.alloc(l));
        if p.is_null() {
            return false;
        }
        System.dealloc(p, l);
    }
    true
}

/// Whether the system gives `bytes` beside all that is held.
fn free_for(bytes: usize) -> bool {
    let p = take(bytes);
    if !p.is_null() {
        put(p, bytes);
    }
    !p.is_null()
}

/// Whether the system has room for JavaScript's copy of a reply of `bytes`, beside the reply itself, with the
/// session's spare given back for it when it has to be (the next call makes a new one).
pub fn room_for_js(bytes: usize) -> bool {
    let need = bytes.saturating_add(JS);
    if free_for(need) {
        return true;
    }
    KEPT.store(0, SeqCst);
    free(SESSION.swap(null_mut(), SeqCst)) && free_for(need)
}

/// After a failed allocation of `size`: the call's spare given back and the allocation
/// tried again, then the session's.  The call is asked to stop when that didn't
/// help, or when it is left with no spare as large as a block it may ask for
/// again: neither a new one, nor a smaller one for the session.
fn failed(size: usize, again: impl Fn() -> *mut u8) -> *mut u8 {
    // (asked for more than once: glibc sorts at most 10,000 freed pieces per request, oldest first, so after a
    // computation that freed many the block just given back is reached only by a later request)
    let retry = || (0..TRIES).map(|_| again()).find(|p| !p.is_null()).unwrap_or(null_mut());
    let kept = KEPT.load(SeqCst);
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
    if p.is_null() {
        stop();
    } else if !SIZES.iter().any(|&s| s >= least && hold_call(s)) {
        // (a smaller one for the session only in place of a smaller one: a call that has used all of SMALL has run short)
        if !(kept > 0 && kept < SMALL && keep(least)) {
            stop();
        }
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
