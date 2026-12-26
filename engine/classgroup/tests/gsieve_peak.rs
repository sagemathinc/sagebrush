// Checks that gsieve's ledger charges cover its peak live heap: with a
// counting allocator, live bytes during a run stay at or below st.charged,
// and st.charged stays at or below 2 * peak. Runs at 80, 112 and 144 bits
// by default; 192 bits is #[ignore]d and runs with --ignored. (Separate
// test binary: the global allocator counts every allocation in the process.)
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_classgroup::nf::factor::is_probable_prime;
use sagebrush_classgroup::nf::gsieve::{self, Options, Stats};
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

/// Maximum allowed ratio `st.charged / peak`, in tenths (20 = 2.0x).
const K10: u64 = 20;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn random(bits: u64, s: &mut u64) -> BigUint {
    let mut v = BigUint::from(1u32);
    for _ in 1..bits {
        v = (v << 1usize) + BigUint::from(rng(s) >> 63);
    }
    v
}

fn prime(n: &BigUint) -> bool {
    is_probable_prime(&BigInt::from(n.clone()))
}

static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn check(bits: u64) {
    let _g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    set_total(Some(Total { bytes: 1 << 40, status: TotalStatus::Observed, joint: false, uncertified: false }));
    let mut s = 0x1234_5678_9abc_def1u64 ^ bits;
    let one = BigUint::from(1u32);
    let two = BigUint::from(2u32);
    let (p, q) = loop {
        let q = (random(bits - 2, &mut s) << 1usize) + &one;
        let p = &two * &q + &one;
        if p.bits() == bits && prime(&q) && prime(&p) && gsieve::applies(&p, &q) {
            break (p, q);
        }
    };
    let g = BigUint::from(4u32);
    let x = random(bits + 32, &mut s) % &q;
    let h = g.modpow(&x, &p);
    let mut st = Stats::default();
    let base = live();
    set_peak(base);
    let got = gsieve::log_with(&h, &g, &p, &q, &Options::default(), &mut st).unwrap();
    let peak = (peak() - base) as u64;
    assert_eq!(got, Some(x), "{} bits: {:?}", bits, st);
    println!(
        "{} bits: peak {} bytes, charged {} ({:.2}x), reserved {} ({:.2}x)",
        bits,
        peak,
        st.charged,
        st.charged as f64 / peak as f64,
        st.reserved,
        st.reserved as f64 / peak as f64
    );
    assert!(
        peak <= st.charged && st.charged <= st.reserved,
        "{} bits: a peak of {} bytes, past the {} charged",
        bits,
        peak,
        st.charged
    );
    assert!(
        10 * st.charged <= K10 * peak,
        "{} bits: {} charged, more than {}/10 times the peak of {}",
        bits,
        st.charged,
        K10,
        peak
    );
}

#[test]
fn the_bound_covers_the_peak_80_112_and_144_bits() {
    check(80);
    check(112);
    check(144);
}

#[test]
#[ignore]
fn the_bound_covers_the_peak_192_bits() {
    check(192);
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
    }
    stop.store(true, Ordering::Relaxed);
    noise.join().unwrap();
}
