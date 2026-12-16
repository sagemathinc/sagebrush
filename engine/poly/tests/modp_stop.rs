//! Stop inside each phase of the factorization modulo p (square-free
//! decomposition, distinct-degree, equal-degree), in its own test binary:
//! the interrupt flag and the check counters are process-wide.  Each
//! phase's checks are traced on a full run, then Stop is armed at the
//! middle one: the call unwinds with the interrupt, in that phase, leaving
//! no live reservation and no live allocation (this binary's allocator
//! counts every byte this thread allocates, after a full run has warmed up
//! what is created once, such as the phase names), and the next call gives
//! the same factorization.  The counters are per thread, so a measurement
//! sees only its own thread's allocations.

use num_traits::{One, Zero};
use sagebrush_bigint::BigInt;
use sagebrush_interrupt::hooks;
use sagebrush_poly::{try_factor_mod_with, Budget};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

// The counting allocator of engine/web/tests/nmod_alloc.rs, token for token
// (the same audited item in test/unsafe-allow-inventory.json): LIVE holds
// this thread's live bytes.
struct Counting;

thread_local! {
    // (per thread, so another thread's allocations never reach a measurement; const-initialized with no
    // destructor: safe to touch from the allocator, even while the thread exits; signed, since a thread may
    // free a block another thread allocated)
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
    /// Armed: the live bytes just after the next allocation are recorded in FIRST_LIVE, with its size in
    /// FIRST_SIZE.  (Unused here; kept so the allocator stays the audited one.)
    static FIRST_ARMED: Cell<bool> = const { Cell::new(false) };
    static FIRST_LIVE: Cell<isize> = const { Cell::new(0) };
    static FIRST_SIZE: Cell<isize> = const { Cell::new(0) };
}

/// After an allocation of `size` bytes: record it if the first-allocation probe is armed.
fn first(size: isize) {
    if FIRST_ARMED.try_with(|a| a.replace(false)).unwrap_or(false) {
        let _ = FIRST_LIVE.try_with(|f| f.set(live()));
        let _ = FIRST_SIZE.try_with(|f| f.set(size));
    }
}

/// This thread's live bytes grow by `grow`, with `transient` more bytes live at the moment (realloc's copy).
fn count(grow: isize, transient: isize) {
    let _ = LIVE.try_with(|live| {
        let now = live.get();
        // (a free never raises the peak: only what is live after an allocation, or both blocks during a realloc)
        if grow > 0 || transient > 0 {
            let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now + grow.max(0) + transient)));
        }
        live.set(now + grow);
    });
}

fn live() -> isize {
    LIVE.with(Cell::get)
}

fn peak() -> isize {
    PEAK.with(Cell::get)
}

fn set_peak(v: isize) {
    PEAK.with(|p| p.set(v));
}

// SAFETY: every method forwards to `System` with the caller's own arguments,
// so System's GlobalAlloc contract carries over; the counting only updates
// this thread's cells, which never allocate.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            count(l.size() as isize, 0);
            first(l.size() as isize);
        }
        p
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l);
        count(-(l.size() as isize), 0);
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, new: usize) -> *mut u8 {
        let q = System.realloc(p, l, new);
        if !q.is_null() {
            // (the old and new blocks may coexist while copying)
            let (old, new) = (l.size() as isize, new as isize);
            count(new - old, old.min(new));
        }
        q
    }
}

#[global_allocator]
static A: Counting = Counting;

/// (x^n - 1)^2 (x + 3): repeated factors for the square-free phase, then
/// pieces of several degrees, each with several factors to split.
fn input(n: usize) -> Vec<BigInt> {
    let mut a = vec![BigInt::zero(); n + 1];
    a[0] = -BigInt::one();
    a[n] = BigInt::one();
    let mut sq = vec![BigInt::zero(); 2 * n + 1];
    for (i, x) in a.iter().enumerate() {
        for (j, y) in a.iter().enumerate() {
            sq[i + j] += x * y;
        }
    }
    let mut f = vec![BigInt::zero(); 2 * n + 2];
    for (i, c) in sq.iter().enumerate() {
        f[i] += c * BigInt::from(3);
        f[i + 1] += c;
    }
    f
}

#[test]
fn stop_in_every_phase() {
    sagebrush_interrupt::clear();
    for (p, n) in [(65537u64, 120usize), (2, 105)] {
        let f = input(n);
        hooks::reset();
        hooks::trace();
        let full = try_factor_mod_with(&f, p, &Budget::default()).expect("within the default budget");
        let gap = hooks::max_gap_ns();
        let idx: Vec<(&str, Vec<u64>)> = ["sqf", "ddf", "edf"].iter().map(|&ph| (ph, hooks::traced(ph))).collect();
        hooks::reset();
        assert!(gap < 250_000_000, "p={}: {} ns between two checks", p, gap);
        // one unmeasured Stop first: the unwinding machinery allocates once
        // on its first use (16 bytes, kept for the thread's life)
        {
            let b = Budget::default();
            hooks::arm_at(idx[0].1[0]);
            let _ = sagebrush_interrupt::catch(|| try_factor_mod_with(&f, p, &b).map(|x| x.len()));
            hooks::reset();
            sagebrush_interrupt::clear();
        }
        for (ph, ix) in idx {
            assert!(!ix.is_empty(), "p={}: no checks in {}", p, ph);
            hooks::reset();
            let before = live();
            let (stopped, at, reserved) = {
                let b = Budget::default();
                hooks::arm_at(ix[ix.len() / 2]);
                let r = sagebrush_interrupt::catch(|| try_factor_mod_with(&f, p, &b).map(|x| x.len()));
                let at = hooks::stopped_in();
                hooks::reset();
                sagebrush_interrupt::clear();
                (r.is_err(), at, b.live())
            };
            let left = (live() - before) as i64;
            assert!(stopped, "p={}: not interrupted in {}", p, ph);
            assert_eq!(at, ph, "p={}: stopped in {} instead of {}", p, at, ph);
            assert_eq!(reserved, 0, "p={}: live reservation after Stop in {}", p, ph);
            assert_eq!(left, 0, "p={}: {} bytes still allocated after Stop in {}", p, left, ph);
            println!("STOP p={:5} {:3} {:6} checks, longest gap {:.3} ms (whole run)", p, ph, ix.len(), gap as f64 / 1e6);
        }
        // and the next call works normally
        assert_eq!(try_factor_mod_with(&f, p, &Budget::default()).unwrap(), full, "p={}: the next call", p);
    }
}

/// The control: a measurement on this thread is exact while another thread allocates and frees throughout.
/// (Not on wasm, which has no threads to spawn.)
#[cfg(not(target_family = "wasm"))]
#[test]
fn another_thread_allocating_does_not_reach_a_measurement() {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;
    let stop = Arc::new(AtomicBool::new(false));
    let started = Arc::new(AtomicBool::new(false));
    let noise = {
        let (stop, started) = (stop.clone(), started.clone());
        std::thread::spawn(move || {
            let mut held = Vec::new();
            while !stop.load(Ordering::Relaxed) {
                held.push(vec![0u8; 900]);
                if held.len() > 64 {
                    held.clear();
                }
                started.store(true, Ordering::Relaxed);
            }
        })
    };
    while !started.load(Ordering::Relaxed) {
        std::thread::yield_now();
    }
    for _ in 0..200 {
        let base = live();
        set_peak(base);
        let block = vec![1u8; 4096];
        std::thread::yield_now();
        drop(std::hint::black_box(block));
        assert_eq!((peak() - base, live() - base), (4096, 0), "another thread's allocations reached the measurement");
        // (a free never raises the peak: with the peak set below the live bytes, freeing a block leaves it
        // there, even with another block still live above it)
        let (kept, block) = (vec![1u8; 4096], vec![1u8; 4096]);
        set_peak(base);
        drop(std::hint::black_box(block));
        assert_eq!((peak() - base, live() - base), (0, 4096), "a free raised the peak");
        drop(std::hint::black_box(kept));
    }
    stop.store(true, Ordering::Relaxed);
    noise.join().unwrap();
}
