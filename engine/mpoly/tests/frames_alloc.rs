//! Malformed framed requests allocate no more than their bytes warrant: the
//! counts they declare (arguments, terms, a big integer's words) are checked
//! against the bytes present before anything is allocated for them.  A
//! counting allocator measures each call's peak (a 64-bit host's lazy
//! commit would hide an oversized reservation; a wasm32 one cannot).

use sagebrush_mpoly::call_framed;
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

fn frame(op: &str, args: &[&[u8]]) -> Vec<u8> {
    let mut v = (op.len() as u32).to_le_bytes().to_vec();
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

fn record(flags: u8, len: u64, den: &[u8], rest: &[u8]) -> Vec<u8> {
    let mut v = b"MP1".to_vec();
    v.push(flags);
    v.extend_from_slice(&2u32.to_le_bytes());
    v.extend_from_slice(&8u32.to_le_bytes());
    v.extend_from_slice(&len.to_le_bytes());
    v.extend_from_slice(den);
    v.extend_from_slice(rest);
    v
}

/// The peak bytes allocated above those live before the call.
fn peak_of(req: &[u8]) -> (usize, Vec<u8>) {
    let base = live();
    set_peak(base);
    let r = call_framed(req);
    ((peak() - base) as usize, r)
}

#[test]
fn malformed_counts_allocate_within_their_bytes() {
    // (one thread for any parallel job, so every allocation a request makes is on this thread, the one counted)
    std::env::set_var("SAGEBRUSH_THREADS", "1");
    let one = [2u32.to_le_bytes().to_vec(), 1u64.to_le_bytes().to_vec()].concat();
    let mut table = frame("len", &[]);
    let k = table.len();
    table[k - 4..].copy_from_slice(&u32::MAX.to_le_bytes());
    let cases: Vec<(&str, Vec<u8>)> = vec![
        ("an argument table of 2^32 - 1", table),
        ("2^64 - 1 word terms", frame("len", &[&record(0, u64::MAX, &one, &[0; 32])])),
        ("2^40 big terms", frame("len", &[&record(1, 1 << 40, &one, &[0; 32])])),
        ("2^28 word terms in 32 bytes", frame("len", &[&record(0, 1 << 28, &one, &[0; 32])])),
        ("a denominator of 2^31 - 1 words", frame("len", &[&record(0, 0, &u32::MAX.to_le_bytes(), &[])])),
    ];
    for (what, req) in cases {
        let (peak, r) = peak_of(&req);
        assert_eq!(&r[..2], b"er", "{}: accepted", what);
        // (the reply's message and the parse's few small vectors)
        assert!(peak < 4096, "{}: {} bytes allocated for a {}-byte request", what, peak, req.len());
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

#[test]
fn divisible_generator_reduces_before_the_f4_matrix() {
    use sagebrush_mpoly::{call, QPoly};
    // The degrevlex phase before FGLM. Sage 10.10 gives three
    // (d + 1)-term polynomials and the cubic at both degrees.
    let measure = |d: usize| {
        let poly = |s: &[u8]| call("newp", &[b"2", b"32003", s]).unwrap().remove(0);
        let f = poly(format!("{d},0:1;0,0:2;1,0:5;2,0:-7").as_bytes());
        let g = poly(b"0,1:1;3,0:-1;2,0:4;1,0:1");
        let base = live();
        set_peak(base);
        let out = call("groebner", &[b"degrevlex", &f, &g]).unwrap();
        let bytes = peak() - base;
        let terms: Vec<_> = out.iter().map(|b| QPoly::from_bytes(b).unwrap().num.len()).collect();
        assert_eq!(terms, [d + 1, d + 1, d + 1, 4]);
        bytes
    };
    // Doubling the degree used to quadruple the matrix storage.
    let (a, b) = (measure(400), measure(800));
    assert!(b < 3 * a, "peak bytes: {a} -> {b}");
}
