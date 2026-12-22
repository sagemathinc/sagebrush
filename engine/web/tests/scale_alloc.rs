//! qpoly_scale's, qpoly_derivative's, qpoly_integral's, qpoly_add's,
//! qpoly_sub's and zpoly_fdiv's live memory, measured by a counting allocator (the
//! counters are per thread, so a measurement sees only its own thread's
//! allocations; natively and under wasm32-wasip1):
//! - the heap's peak during a call is within the ledger's prediction, 8
//!   (fixed rows + the ledger's high-water) bytes;
//! - the ledger's requirement admits and one word below refuses, the same on
//!   both targets (pinned constants); the meter's count likewise;
//! - writing the reply allocates nothing (emit, against its reservation);
//!   a copied reply (s = -1) allocates its reservation only;
//! - every allocation of a call, failed in turn, is the memory refusal,
//!   never an abort;
//! - the heap is back at its baseline after a success, after each refusal,
//!   after an allocation failure and after a Stop at the first and last poll
//!   of each phase.

use sagebrush_arith::coprime::Meter;
use sagebrush_arith::pscale::{self, Kind};
use sagebrush_arith::pdivrem::{DivFault, Words};
use sagebrush_arith::qpoly;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Counting;

thread_local! {
    // (per thread, so another thread's allocations never reach a measurement; const-initialized with no
    // destructor: safe to touch from the allocator, even while the thread exits; signed, since a thread may
    // free a block another thread allocated)
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
    /// this thread's successful allocations and reallocations
    static ALLOCS: Cell<usize> = const { Cell::new(0) };
    /// fail this thread's first allocation of at least this many bytes (0: none)
    static FAIL_FROM: Cell<usize> = const { Cell::new(0) };
    /// fail this thread's allocation whose ALLOCS count reaches this (0: none)
    static FAIL_AT: Cell<usize> = const { Cell::new(0) };
}

/// Whether this thread's allocation of `size` bytes is one the test asked to fail (each request, once).
fn refuse(size: usize) -> bool {
    let f = FAIL_FROM.try_with(Cell::get).unwrap_or(0);
    if f != 0 && size >= f {
        let _ = FAIL_FROM.try_with(|c| c.set(0));
        return true;
    }
    let n = FAIL_AT.try_with(Cell::get).unwrap_or(0);
    if n != 0 && ALLOCS.try_with(Cell::get).unwrap_or(0) + 1 >= n {
        let _ = FAIL_AT.try_with(|c| c.set(0));
        return true;
    }
    false
}

/// One more successful allocation or reallocation on this thread.
fn counted() {
    let _ = ALLOCS.try_with(|a| a.set(a.get() + 1));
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

fn allocs() -> usize {
    ALLOCS.with(Cell::get)
}

fn fail_from(size: usize) {
    FAIL_FROM.with(|c| c.set(size));
}

fn fail_at(n: usize) {
    FAIL_AT.with(|c| c.set(n));
}

// SAFETY: every method forwards to `System` with the caller's own arguments
// (or returns null for an allocation the test asks to fail, which the
// GlobalAlloc contract allows), so System's contract carries over; the
// counting only updates this thread's cells, which never allocate.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if refuse(l.size()) {
            return std::ptr::null_mut();
        }
        let p = System.alloc(l);
        if !p.is_null() {
            counted();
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
            counted();
            // (the old and new blocks may coexist while copying)
            let (old, new) = (l.size() as isize, new as isize);
            count(new - old, old.min(new));
        }
        q
    }
}

#[global_allocator]
static A: Counting = Counting;

fn scans<'a>(kind: Kind, a: &'a str, b: &'a str) -> (qpoly::Factor<'a>, qpoly::Factor<'a>) {
    let fb = if matches!(kind, Kind::Derivative | Kind::FloorDiv) { qpoly::scan_ints(b) } else { qpoly::scan(b) };
    (qpoly::scan(a).unwrap(), fb.unwrap())
}

/// One computed call on its own ledger and meter: the reply or the fault,
/// the ledger's requirement, the fixed rows, the high-water and the units
/// used.
fn call(kind: Kind, a: &str, b: &str, limit: Option<u64>, work: Option<u64>) -> (Result<String, DivFault>, u64, u64, u64, u64) {
    let (fa, fb) = scans(kind, a, b);
    let r = (a.len() + b.len() + 40) as u64;
    let Ok(Ok(plan)) = pscale::admit(kind, &fa, &fb, r, &qpoly::CAPS) else { panic!("not computed") };
    let led = Words::new(limit.unwrap_or(plan.limit));
    let mut m = Meter::new(work.unwrap_or(plan.work));
    let out = pscale::reply_on(&fa, &fb, &plan, &led, &mut m);
    assert_eq!(led.live(), 0, "the ledger holds words after the call");
    (out, led.required(), plan.fixed, led.high(), m.used())
}

/// The call with the k-th allocation from its start failed (0: none): the
/// outcome and the allocations made.
fn call_failing(kind: Kind, a: &str, b: &str, k: usize) -> (Result<String, DivFault>, usize) {
    let (fa, fb) = scans(kind, a, b);
    let r = (a.len() + b.len() + 40) as u64;
    let Ok(Ok(plan)) = pscale::admit(kind, &fa, &fb, r, &qpoly::CAPS) else { panic!("not computed") };
    let led = Words::new(plan.limit);
    let mut m = Meter::new(plan.work);
    let b0 = allocs();
    if k != 0 {
        fail_at(b0 + k);
    }
    let out = pscale::reply_on(&fa, &fb, &plan, &led, &mut m);
    fail_at(0);
    (out, allocs() - b0)
}

/// (the growth of live memory during f, the live bytes after it less
/// before it), f's result dropped inside.
fn measure<T>(f: impl FnOnce() -> T, keep: impl FnOnce(&T)) -> (usize, isize) {
    let base = live();
    set_peak(base);
    let r = f();
    keep(&r);
    let peak = (peak() - base) as usize;
    drop(r);
    (peak, live() - base)
}

#[test]
fn scale_peaks_caps_and_baselines() {
    let rat = (0..300).map(|i| format!("{:x}{}/{:x}", (i * 7919) % 1000 + 1, "9".repeat(60), (i % 13) * 977 + 1)).collect::<Vec<_>>().join(",");
    let wide = (0..300).map(|i| format!("{:x}{}", i + 1, "f".repeat(150))).collect::<Vec<_>>().join(",");
    let small = (0..3000).map(|i| format!("{:x}/{:x}", (i * 31) % 257 + 1, i % 7 + 2)).collect::<Vec<_>>().join(",");
    let big_s = format!("-{}/{}", "7".repeat(100), "b".repeat(90));
    let x399 = (0..400).map(|i| if i == 399 { "1" } else { "0" }).collect::<Vec<_>>().join(",");
    // (kind, input, b, the ledger's requirement: the same on both targets)
    let rat2 = (0..280).map(|i| format!("{:x}{}/{:x}", (i * 104_729) % 997 + 1, "5".repeat(50), (i % 11) * 1291 + 3)).collect::<Vec<_>>().join(",");
    let ints = (0..3000).map(|i| format!("{}{:x}", if i % 3 == 0 { "-" } else { "" }, (i * 7919) % 100_003 + 1)).collect::<Vec<_>>().join(",");
    let wide_neg = (0..300).map(|i| format!("{}{:x}{}", if i % 2 == 0 { "-" } else { "" }, i + 1, "f".repeat(150))).collect::<Vec<_>>().join(",");
    let big_d = format!("-{}", "9".repeat(40));
    let cases: [(&str, Kind, &str, &str, u64); 11] = [
        ("rational coefficients by a large rational", Kind::Scale, &rat, &big_s, 16_671),
        ("wide integers by 7/3", Kind::Scale, &wide, "7/3", 10_596),
        ("a 64th derivative", Kind::Derivative, &rat, "40", 9_612),
        ("a first derivative of 3000 coefficients", Kind::Derivative, &small, "1", 17_046),
        ("x^399, its 200th derivative: the largest F_j last", Kind::Derivative, &x399, "c8", 804),
        ("an integral of 3000 coefficients", Kind::Integral, &small, "-5/7", 17_111),
        ("a sum of two rational polynomials of unequal length", Kind::Add, &rat, &rat2, 5_433),
        ("a difference of 3000-term rational polynomials", Kind::Sub, &small, &rat2, 19_728),
        ("f - f: everything cancels", Kind::Sub, &rat, &rat, 1_191),
        ("a floor division of 3000 integers by -7", Kind::FloorDiv, &ints, "-7", 16_795),
        ("wide integers by a multi-limb divisor", Kind::FloorDiv, &wide_neg, &big_d, 7_848),
    ];
    // (a warm-up call: the interrupt hooks' phase names are a one-time global
    // allocation)
    let _ = call(Kind::Scale, &small, "1/3", None, None);
    for (what, kind, a, b, pinned) in cases {
        let (peak, after) = measure(|| call(kind, a, b, None, None), |x| assert!(x.0.is_ok(), "{}: {:?}", what, x.0));
        let (_, need, fixed, high, used) = call(kind, a, b, None, None);
        eprintln!("{}: measured {} bytes, predicted {} (fixed {} + high-water {} words; required {}; {} units)", what, peak, 8 * (fixed + high), fixed, high, need, used);
        assert!(peak as u64 <= 8 * (fixed + high), "{}: {} > {}", what, peak, 8 * (fixed + high));
        assert_eq!(after, 0, "{}: after the call", what);
        assert_eq!(need, pinned, "{}: the requirement is target-independent", what);
        assert!(call(kind, a, b, Some(need), None).0.is_ok(), "{}", what);
        let (_, after) = measure(|| call(kind, a, b, Some(need - 1), None), |x| assert_eq!(x.0.as_ref().unwrap_err(), &DivFault::Memory, "{}", what));
        assert_eq!(after, 0, "{}: after the ledger's refusal", what);
        assert!(call(kind, a, b, None, Some(used)).0.is_ok(), "{}", what);
        let (_, after) = measure(|| call(kind, a, b, None, Some(used - 1)), |x| assert_eq!(x.0.as_ref().unwrap_err(), &DivFault::Work, "{}", what));
        assert_eq!(after, 0, "{}: after the meter's refusal", what);
    }

    // the reply is written without allocating: emit against its reservation,
    // with a sign, a denominator, a zero and an integral coefficient
    {
        let (fa, fb) = scans(Kind::Scale, "3,0,-4/5,10", "5/6");
        let Ok(Ok(plan)) = pscale::admit(Kind::Scale, &fa, &fb, 64, &qpoly::CAPS) else { panic!() };
        let led = Words::new(plan.limit);
        let mut m = Meter::new(plan.work);
        let mp = pscale::compute(&fa, &fb, &plan, &led, &mut m).unwrap();
        let bytes = pscale::reply_bytes(&mp, &mut m).unwrap() as usize;
        let mut out = String::with_capacity(bytes);
        let before = allocs();
        pscale::emit(&mp, &mut out, &mut m).unwrap();
        assert_eq!(allocs(), before, "emit allocated");
        assert_eq!(out, "{\"ok\":\"5/2,0,-2/3,28/3\"}");
        assert_eq!((out.len(), out.capacity()), (bytes, bytes), "the reply fills its reservation exactly");
    }
    // a trimmed reply (the top coefficients cancel) is written without
    // allocating too, filling its exact reservation
    {
        let (fa, fb) = scans(Kind::Sub, "1,0,3,4,5,6", "0,0,2,4,5,6");
        let Ok(Ok(plan)) = pscale::admit(Kind::Sub, &fa, &fb, 64, &qpoly::CAPS) else { panic!() };
        let led = Words::new(plan.limit);
        let mut m = Meter::new(plan.work);
        let mp = pscale::compute(&fa, &fb, &plan, &led, &mut m).unwrap();
        let bytes = pscale::reply_bytes(&mp, &mut m).unwrap() as usize;
        let mut out = String::with_capacity(bytes);
        let before = allocs();
        pscale::emit(&mp, &mut out, &mut m).unwrap();
        assert_eq!(allocs(), before, "a trimmed emit allocated");
        assert_eq!(out, "{\"ok\":\"1,0,1\"}");
        assert_eq!((out.len(), out.capacity()), (bytes, bytes), "the trimmed reply fills its reservation exactly");
    }
    // a copied reply (s = -1): one allocation, its exact reservation
    {
        let (fa, fb) = scans(Kind::Scale, "3,0,-4/5,10", "-1");
        let before = allocs();
        let out = pscale::reply(Kind::Scale, &fa, &fb, 64, &qpoly::CAPS).unwrap();
        assert_eq!(allocs() - before, 1, "the copy allocated more than its reply");
        assert_eq!(out, "{\"ok\":\"-3,0,4/5,-10\"}");
        assert_eq!(out.len(), out.capacity());
    }

    // every allocation of a call, failed in turn, is the memory refusal
    // (never an abort), and the heap is back at its baseline
    for (kind, a, b) in [(Kind::FloorDiv, "-7,2,0,-1f,9", "-3"), (Kind::Scale, "1/2,3,-5/7,1,0,2/9,1", "-6/35"), (Kind::Derivative, "1/2,3,-5/7,1,0,2/9,1", "3"), (Kind::Integral, "1/2,3,-5/7,1,0,2/9,1", "4/3"), (Kind::Add, "1/2,3,-5/7,1,0,2/9,1", "1/6,-3,5/14,2/3"), (Kind::Sub, "1/2,3,-5/7", "1/2,3,-5/7,0,1/9")] {
        let k_total = {
            let (o, n) = call_failing(kind, a, b, 0);
            o.unwrap();
            n
        };
        assert!(k_total > 10, "{:?}: only {} allocations", kind, k_total);
        for k in 1..=k_total {
            let (_, after) = measure(|| call_failing(kind, a, b, k).0, |x| assert_eq!(x.as_ref().unwrap_err(), &DivFault::Memory, "{:?}: allocation {} of {}", kind, k, k_total));
            assert_eq!(after, 0, "{:?}: after failing allocation {} of {}", kind, k, k_total);
        }
        eprintln!("{:?}: each of {} allocations failed in turn: the memory refusal, at the baseline", kind, k_total);
    }

    // a Stop at the first and the last poll of each phase: back at the
    // baseline (a warm-up Stop first, for the unwinder's own allocations)
    #[cfg(panic = "unwind")]
    {
        use sagebrush_interrupt::hooks;
        let long = (0..100_000).map(|i| format!("{:x}/{:x}", i * 7 + 1, i % 97 + 2)).collect::<Vec<_>>().join(",");
        let mut first = true;
        let long_b = (0..100_000).map(|i| format!("{:x}/{:x}", i * 5 + 3, i % 89 + 3)).collect::<Vec<_>>().join(",");
        let long_ints = (0..100_000).map(|i| format!("{}{:x}", if i % 3 == 0 { "-" } else { "" }, i * 7 + 1)).collect::<Vec<_>>().join(",");
        for (kind, b) in [(Kind::Scale, "-15/22"), (Kind::Derivative, "3"), (Kind::Integral, "1/2"), (Kind::Add, long_b.as_str()), (Kind::Sub, long_b.as_str()), (Kind::FloorDiv, "-7")] {
            let long = if kind == Kind::FloorDiv { long_ints.clone() } else { long.clone() };
            hooks::reset();
            hooks::trace();
            let _ = call(kind, &long, b, None, None);
            let phases: Vec<(&str, Vec<u64>)> = ["scale compute", "scale trim", "scale bytes", "scale emit"].iter().map(|p| (*p, hooks::traced(p))).collect();
            hooks::reset();
            for (phase, idx) in &phases {
                assert!(!idx.is_empty(), "no poll in {}", phase);
                for at in [idx[0], *idx.last().unwrap()] {
                    for _ in 0..if first { 2 } else { 1 } {
                        hooks::reset();
                        hooks::arm_at(at);
                        let (_, after) = measure(|| sagebrush_interrupt::catch(|| call(kind, &long, b, None, None)), |x| assert!(x.is_err(), "no Stop at poll {} ({})", at, phase));
                        hooks::reset();
                        sagebrush_interrupt::clear();
                        assert!(first || after == 0, "{:?} {}: {} bytes after a Stop at poll {}", kind, phase, after, at);
                        first = false;
                    }
                }
            }
        }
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
