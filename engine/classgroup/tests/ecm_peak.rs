// The estimate's memory bounds for ECM cover the real peaks: with a counting
// allocator, the bytes live while the curves before the quadratic sieve run
// never pass the bound of the stage reached, and the bytes live while a
// prime table is built never pass cost::table_peak.  Each bound is at most
// twice its peak (so it is neither too small nor needlessly large).  The
// doubling levels' table (10^8) is #[ignore]d (about 200 MB) and runs with
// --ignored.  (A test binary of its own: it counts every allocation of the
// process.)
use sagebrush_bigint::BigUint;
use sagebrush_classgroup::arith::primes_up_to;
use sagebrush_classgroup::nf::cost::{factor_estimate, levels, table_peak, MODEL_LAST_B1};
use sagebrush_classgroup::nf::ecm::{ecm_curves, DOUBLING_TABLE_MAX, STAGE2_D};
use sagebrush_classgroup::nf::factor::{ecm_before_siqs, ECM_SEED, TRIAL_BOUND};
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

/// What a bound may be at most, in tenths of its peak: twice it.
const K10: u128 = 20;

/// The peak of `f` above the bytes live when it starts, and its result.
fn measured<T>(f: impl FnOnce() -> T) -> (u128, T) {
    let base = live();
    set_peak(base);
    let r = f();
    ((peak() - base) as u128, r)
}

fn covers(what: &str, peak: u128, bound: u128) {
    println!("{}: peak {} bytes, bound {} ({:.2}x)", what, peak, bound, bound as f64 / peak as f64);
    assert!(peak <= bound, "{}: a peak of {} bytes, past the bound of {}", what, peak, bound);
    assert!(10 * bound <= K10 * peak, "{}: a bound of {}, more than {}/10 times the peak of {}", what, bound, K10, peak);
}

// A composite of 230 bits that no curve before the sieve splits, so all
// three levels run.  The curves up to each level run in turn, each run with
// its earlier levels as factor() runs them, and each peak is held against
// the bound of the last stage reached.  The peak is that of building the
// level's own table: the earlier level's table is freed first.
#[test]
fn each_stage_before_the_sieve_fits_its_bound() {
    let n: BigUint = "1725436586697640946858688965569211418591169765574644078814405326866853".parse().unwrap();
    let bits = n.bits() as u64;
    assert_eq!(bits, 230);
    let row = ecm_before_siqs(bits);
    assert!(row.iter().all(|&c| c > 0), "{:?}", row);
    let estimate = factor_estimate(bits);
    let stages: Vec<_> = estimate.stages.iter().filter(|s| s.name.starts_with("ECM before the quadratic sieve")).collect();
    assert_eq!(stages.len(), row.len());
    let lv = levels(MODEL_LAST_B1);
    for (i, stage) in stages.iter().enumerate() {
        let (peak, found) = measured(|| ecm_curves(&n, ECM_SEED, &row[..=i]));
        assert_eq!(found, None);
        covers(&stage.name, peak, stage.memory.unwrap());
        let (alone, _) = measured(|| primes_up_to(lv[i].table));
        assert_eq!(peak, alone, "{}: more is live than the level's own table", stage.name);
    }
}

fn table(x: u64) {
    let (peak, primes) = measured(|| primes_up_to(x));
    assert!(primes.last().is_some_and(|&p| p <= x));
    covers(&format!("the primes up to {}", x), peak, table_peak(x));
}

// Trial division's table and the fixed levels' tables.
#[test]
fn the_table_bound_covers_the_sieve_of_eratosthenes() {
    table(TRIAL_BOUND);
    let mut tables: Vec<u64> = levels(MODEL_LAST_B1).iter().filter(|l| l.fixed).map(|l| l.table).collect();
    tables.dedup();
    assert_eq!(tables.len(), 4, "{:?}", tables);
    for x in tables {
        table(x);
    }
}

#[test]
#[ignore]
fn the_table_bound_covers_the_doubling_levels_table() {
    table(DOUBLING_TABLE_MAX + STAGE2_D);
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
