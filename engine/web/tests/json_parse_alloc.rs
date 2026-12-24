//! A JSON request's parsed form (serde_json's Value tree) takes at most
//! json_tree_bound(text) bytes, whatever its structure: the costliest shapes
//! (long arrays of one-character scalars, of empty containers and strings,
//! of small objects; one past a power of two; objects of short keys, deep
//! nests, escaped strings, a matrix) and an nmod
//! request's one long string measured by a counting allocator, each
//! parse's peak above what was live.  call() reserves that bound before parsing: with no room, the
//! typed memory reply, nothing parsed.  The counters are per thread, so a
//! measurement sees only its own thread's allocations.

use sagebrush_web::{call, json_tree_bound};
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
// this thread's cells, which never allocate.  (realloc is GlobalAlloc's
// default: alloc, copy and dealloc, each counted.)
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
}

#[global_allocator]
static A: Counting = Counting;

// This test binary owns the allocator. The wasm ledger must still see
// page growth even though its own heap counter never starts.
#[cfg(target_arch = "wasm32")]
#[test]
fn custom_allocator_charges_committed_pages() {
    let pages = || core::arch::wasm32::memory_size::<0>() as u64 * sagebrush_ledger::PAGE;
    let before = pages();
    assert_eq!(sagebrush_ledger::live_estimate(), before);
    let block = vec![0u8; before as usize];
    assert!(pages() > before);
    assert_eq!(sagebrush_ledger::live_estimate(), pages());
    drop(std::hint::black_box(block));
}

fn repeat(open: &str, item: &str, close: &str, n: usize) -> String {
    let mut s = String::with_capacity(open.len() + n * (item.len() + 1) + close.len());
    s.push_str(open);
    for i in 0..n {
        if i > 0 {
            s.push(',');
        }
        s.push_str(item);
    }
    s.push_str(close);
    s
}

#[test]
fn a_parsed_request_fits_its_bound_and_is_reserved_first() {
    let n = 200_000;
    let mut shapes: Vec<(&str, String)> = vec![
        ("one-digit numbers", repeat("[", "0", "]", n)),
        ("empty arrays", repeat("[", "[]", "]", n)),
        ("empty objects", repeat("[", "{}", "]", n)),
        ("empty strings", repeat("[", "\"\"", "]", n)),
        ("one-character strings", repeat("[", "\"a\"", "]", n)),
        ("true", repeat("[", "true", "]", n)),
        ("nests of 100", repeat("[", &format!("{}{}", "[".repeat(100), "]".repeat(100)), "]", n / 100)),
        ("arrays of two", repeat("[", "[0,0]", "]", n)),
        // one past a power of two: the vector's last growth from 2^17
        ("2^17 + 1 numbers", repeat("[", "0", "]", (1 << 17) + 1)),
        // a B-tree leaf each, for one entry
        ("one-key objects", repeat("[", "{\"a\":0}", "]", n / 4)),
        ("six-key objects", repeat("[", "{\"a\":0,\"b\":0,\"c\":0,\"d\":0,\"e\":0,\"f\":0}", "]", n / 8)),
        // two leaves and an internal root
        ("twelve-key objects", repeat("[", &format!("{{{}}}", (0..12).map(|k| format!("\"{:x}\":0", k)).collect::<Vec<_>>().join(",")), "]", n / 16)),
        ("nests of 100 one-key objects", repeat("[", &format!("{}0{}", "{\"a\":".repeat(100), "}".repeat(100)), "]", n / 200)),
    ];
    // an object of distinct short keys
    let mut obj = String::from("{");
    for i in 0..n {
        if i > 0 {
            obj.push(',');
        }
        obj.push_str(&format!("\"{:x}\":0", i));
    }
    obj.push('}');
    shapes.push(("an object of short keys", obj));
    // a long escaped string (decoded through serde's scratch buffer)
    shapes.push(("one long escaped string", format!("[\"{}\"]", "\\u0041\\n".repeat(n))));
    // plain text then one escape: all of it goes through the scratch buffer
    shapes.push(("a long string ending in an escape", format!("[\"{}\\n\"]", "a".repeat(n * 8))));
    // a long string, an nmod request's matrix: its bound is about its size
    shapes.push(("one long string", format!("{{\"fn\":\"nmod_charpoly\",\"p\":\"7\",\"m\":\"{}\"}}", "0,".repeat(n * 4))));
    // a 1000 x 1000 matrix of small integers (its bound near its need, below)
    let row = repeat("[", "7", "]", 1000);
    shapes.push(("a 1000 x 1000 matrix", repeat("[", &row, "]", 1000)));
    let mut worst = 0.0f64;
    let mut matrix_share = 0.0f64;
    for (what, text) in &shapes {
        let base = live();
        set_peak(base);
        let v: serde_json::Value = serde_json::from_str(text).unwrap();
        let peak = (peak() - base) as usize;
        drop(v);
        let bound = json_tree_bound(text);
        let share = peak as f64 / bound as f64;
        eprintln!("{}: {} bytes of text, a peak of {}, the bound {} ({:.0}% of it)", what, text.len(), peak, bound, 100.0 * share);
        worst = worst.max(share);
        if what.starts_with("a 1000") {
            matrix_share = share;
        }
        assert!(peak as u64 <= bound, "{}: a peak of {} past the bound {}", what, peak, bound);
    }
    // (a string without escapes costs its own size: an nmod request near its
    // byte cap, or a long integer list, is not refused for a tree it doesn't
    // have)
    let long = &shapes.iter().find(|s| s.0 == "one long string").unwrap().1;
    assert!(json_tree_bound(long) < 2 * long.len() as u64);
    // (nor a matrix for a tree a few times its own)
    assert!(matrix_share >= 0.4, "a matrix's bound {:.1} times its peak", 1.0 / matrix_share);
    eprintln!("the costliest: {:.0}% of its bound", 100.0 * worst);
    // call() with no room for the parse (a 1 MB engine total: 256 KB to
    // share): a 400 KB request is the typed memory refusal, before parsing
    sagebrush_ledger::set_total(Some(sagebrush_ledger::Total { bytes: 1 << 20, status: sagebrush_ledger::TotalStatus::Observed, joint: false, uncertified: false }));
    let req = format!("{{\"fn\":\"no such function\",\"x\":{}}}", shapes[0].1);
    let base = live();
    set_peak(base);
    let r = call(&req);
    let peak = (peak() - base) as usize;
    sagebrush_ledger::set_total(None);
    let r: serde_json::Value = serde_json::from_str(&r).unwrap();
    assert!(r.get("memory").is_some(), "{}", r);
    assert_eq!(r["memory"]["what"], "a JSON request's parsed form");
    // (the reply itself, not the request's tree: a few KB)
    assert!(peak < 64 * 1024, "{} bytes allocated for a refused {}-byte request", peak, req.len());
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
