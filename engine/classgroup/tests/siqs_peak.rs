// The quadratic sieve's bound covers its real peak: with a counting
// allocator, the bytes live during a run never pass what the sieve charged
// against its reservation, and the charges are at most twice that peak (so
// the bound is neither too small nor needlessly large).  90, 150 and 200
// bits here; 249 bits is #[ignore]d (about two minutes) and runs with
// --ignored.  (A test binary of its own: it counts every allocation of the
// process.)
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_classgroup::nf::factor::is_probable_prime;
use sagebrush_classgroup::nf::siqs::{params, siqs_with, Stats};
use sagebrush_ledger::{set_total, Total, TotalStatus};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Counting;

thread_local! {
    // (per thread, so another thread's allocations never reach a measurement; const-initialized with no
    // destructor: safe to touch from the allocator, even while the thread exits; signed, since a thread may
    // free a block another thread allocated)
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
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
static ALLOC: Counting = Counting;

/// What the bound may be at most, in tenths of the peak: twice it (1.38 at
/// 90 bits, 1.40 at 150, 1.28 at 200 and 1.21 at 249, measured).
const K10: u64 = 20;

fn prime(bits: u64, s: &mut u64) -> BigUint {
    loop {
        let mut v = BigUint::from(1u32);
        for _ in 1..bits {
            *s ^= *s << 13;
            *s ^= *s >> 7;
            *s ^= *s << 17;
            v = (v << 1usize) + BigUint::from(*s >> 63);
        }
        if v.bits() == bits && (&v % 2u32) == BigUint::from(1u32) && is_probable_prime(&BigInt::from(v.clone())) {
            return v;
        }
    }
}

/// The tests take this, one at a time (each is long; the counts are per thread either way).
static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn check(bits: u64) {
    let _g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    set_total(Some(Total { bytes: 1 << 40, status: TotalStatus::Observed, joint: false, uncertified: false }));
    let mut s = 0x1234_5678_9abc_def1u64 ^ bits;
    let n = prime(bits / 2, &mut s) * prime(bits - bits / 2, &mut s);
    let mut st = Stats::default();
    let base = live();
    set_peak(base);
    let g = siqs_with(&n, &params(n.bits() as u64), 1, &mut st).unwrap();
    let peak = (peak() - base) as u64;
    assert!(g.is_some(), "{} bits: {:?}", bits, st);
    println!("{} bits: peak {} bytes, charged {} ({:.2}x), reserved {} ({:.2}x)", bits, peak, st.charged, st.charged as f64 / peak as f64, st.reserved, st.reserved as f64 / peak as f64);
    // (the bound itself, before the reservation rounds it up to chunks)
    assert!(peak <= st.charged && st.charged <= st.reserved, "{} bits: a peak of {} bytes, past the {} charged", bits, peak, st.charged);
    assert!(10 * st.charged <= K10 * peak, "{} bits: {} charged, more than {}/10 times the peak of {}", bits, st.charged, K10, peak);
}

#[test]
fn the_bound_covers_the_peak_90_150_and_200_bits() {
    check(90);
    check(150);
    check(200);
}

#[test]
#[ignore]
fn the_bound_covers_the_peak_249_bits() {
    check(249);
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
