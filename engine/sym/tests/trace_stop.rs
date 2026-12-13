// A Stop during integrate_steps leaves tracing off: later ordinary
// integrations retain nothing (A12-F1: tracing stayed on, and each later
// call kept its step tree).  A test binary of its own: it requests the
// process-wide Stop.  The counters are per thread, so a measurement
// sees only its own thread's allocations.
use sagebrush_interrupt as stop;
use sagebrush_sym::{integrate, parse};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Count;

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

// SAFETY: each method forwards to System with the caller's arguments and
// only adds the sizes System allocated or released to this thread's cells,
// which never allocate.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Count {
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
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 {
        let q = System.realloc(p, l, n);
        if !q.is_null() {
            // (the old and new blocks may coexist while copying)
            let (old, new) = (l.size() as isize, n as isize);
            count(new - old, old.min(new));
        }
        q
    }
}

#[global_allocator]
static A: Count = Count;

fn batch(f: &sagebrush_sym::Expr, n: usize) {
    for _ in 0..n {
        assert!(integrate::integrate(f, "x").is_some());
    }
}

#[test]
fn a_stopped_traced_integration_leaves_tracing_off() {
    let f = parse("x");
    stop::clear();
    batch(&f, 10);
    let a = live();
    batch(&f, 1000);
    assert_eq!(live(), a, "ordinary calls retain nothing");
    stop::request();
    let r = stop::catch(|| integrate::integrate_steps(&f, "x"));
    stop::clear();
    assert!(r.is_err(), "the Stop unwound the traced call");
    // (warm again: the unwind may have dropped caches; then the same check)
    batch(&f, 10);
    let b = live();
    batch(&f, 1000);
    assert_eq!(live(), b, "after a stopped trace, ordinary calls still retain nothing");
    // and a traced call still gives its answer and steps
    assert!(integrate::integrate_steps(&f, "x").is_some());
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
