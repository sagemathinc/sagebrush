//! The Bernoulli table's bytes (exact.rs), measured by a counting allocator:
//! making the table to n (a fresh thread for each n, so the table starts
//! empty) allocates at most `table_bytes(n) + make_extra_bytes(n)` at its
//! peak, and what stays live afterwards (the table) is at most
//! `table_bytes(n)`; growing an existing table (to max(n, 2 len)) peaks
//! within the old table plus the new one's bound.  For n of 1,000 or more the
//! bound is also within 3x of the peak (it isn't loose).  Sizes between powers
//! of two included.  The counters are per thread.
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


use sagebrush_bigint::exact::{bernoulli_number, make_extra_bytes, table_bytes, table_len, table_target};

/// (peak above the start, live above the start after) for making the table to
/// `n` in a fresh thread, after first making it to `first` (0: none).
fn measure(first: usize, n: usize) -> (u64, u64, usize) {
    std::thread::spawn(move || {
        if first > 0 {
            drop(bernoulli_number(first));
        }
        let base = live();
        set_peak(base);
        let target = table_target(n).expect("a table to make");
        drop(bernoulli_number(n));
        assert_eq!(table_len(), target + 1);
        ((peak() - base) as u64, (live() - base) as u64, target)
    })
    .join()
    .unwrap()
}

#[test]
fn bernoulli_table_within_its_bounds() {
    for n in [2usize, 32, 40, 100, 254, 256, 258, 600, 1000, 1366, 2048, 2050, 3000] {
        let (peak, kept, t) = measure(0, n);
        let (table, extra) = (table_bytes(t).unwrap(), make_extra_bytes(t).unwrap());
        println!("n {n}: peak {peak} bound {} kept {kept} table bound {table}", table + extra);
        assert!(peak <= table + extra, "n {n}: peak {peak} > {} + {}", table, extra);
        assert!(kept <= table, "n {n}: the table keeps {kept} > {table}");
        if n >= 1000 {
            assert!(table + extra <= 3 * peak, "n {n}: bound {} more than 3x the peak {peak}", table + extra);
        }
    }
    // growing: the old table stays live while the new one is made (to max(n, 2 len))
    for (first, n) in [(100usize, 120usize), (600, 700), (1000, 2500)] {
        let (peak, _, t) = measure(first, n);
        let bound = table_bytes(first).unwrap() + table_bytes(t).unwrap() + make_extra_bytes(t).unwrap();
        assert!(peak <= bound, "{first} then {n}: peak {peak} > {bound}");
    }
    // a huge n: the bounds come at once (no m-step sum) and far past any
    // ledger; the largest k still answers or overflows to None, never panics
    let t0 = std::time::Instant::now();
    let (tb, mb) = (table_bytes(1_000_000_000).unwrap(), make_extra_bytes(1_000_000_000).unwrap());
    assert!(tb > 1 << 50 && mb > 1 << 50, "{tb} {mb}");
    assert!(table_bytes(usize::MAX - 1).is_none() || table_bytes(usize::MAX - 1).unwrap() > 1 << 50);
    assert!(t0.elapsed() < std::time::Duration::from_millis(500), "{:?}", t0.elapsed());
    // past the exact sum's last term the bound only grows (m term(m) >= the sum)
    let m = 1usize << 20;
    assert!(table_bytes(2 * m + 2).unwrap() >= table_bytes(2 * m).unwrap());
    // inside the table, nothing is made; odd past 1, nothing either
    std::thread::spawn(|| {
        drop(bernoulli_number(500));
        assert_eq!(table_target(400), None);
        assert_eq!(table_target(1001), None);
        assert_eq!(table_target(1002), Some(1002));
    })
    .join()
    .unwrap();
}
