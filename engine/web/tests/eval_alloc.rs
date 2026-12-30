//! qpoly_eval's live memory after the lcm phase, measured by a counting
//! allocator (the counters are per thread, so a measurement sees only its
//! own thread's allocations; natively and under wasm32-wasip1):
//! - the heap's peak during Horner and the reply is within the ledger's
//!   prediction, 8 (fixed rows + the ledger's high-water) bytes;
//! - the ledger's requirement admits and one word below refuses, the same on
//!   both targets (pinned constants); the meter's count likewise;
//! - writing the reply allocates nothing (emit, against its reservation);
//! - every allocation after the lcm, failed in turn, is the memory refusal,
//!   never an abort;
//! - the heap is back at its baseline after a success, after each refusal,
//!   after an allocation failure and after a Stop at the first and last poll
//!   of each phase.

use sagebrush_arith::coprime::Meter;
use sagebrush_arith::pdivrem::{DivFault, Words};
use sagebrush_arith::{peval, qpoly};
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

/// The lcm phase on the call's meter, then the rest on its own ledger: the
/// reply or the fault, the ledger's requirement, the fixed rows, the
/// high-water and the units used (the lcm's included).
fn call(a: &str, v: &str, limit: Option<u64>, work: Option<u64>) -> (Result<String, DivFault>, u64, u64, u64, u64) {
    let (fa, fv) = (qpoly::scan(a).unwrap(), qpoly::scan(v).unwrap());
    let r = (a.len() + v.len() + 40) as u64;
    let Ok(Ok(plan)) = peval::admit(&fa, &fv, r, &qpoly::CAPS) else { panic!("not computed") };
    let mut m = Meter::new(work.unwrap_or(plan.work));
    let d = peval::clear(&fa, &plan, &mut m).unwrap();
    let (bound, fixed, lim) = peval::admit_b(&fa, &fv, &d, &plan, r, &qpoly::CAPS).unwrap();
    let led = Words::new(limit.unwrap_or(lim));
    let out = peval::reply_on(&fa, &fv, &d, &plan, bound, &led, &mut m);
    assert_eq!(led.live(), 0, "the ledger holds words after the call");
    (out, led.required(), fixed, led.high(), m.used())
}

/// The call with the k-th allocation after the lcm failed (0: none): the
/// outcome and the allocations made after the lcm.
fn call_failing(a: &str, v: &str, k: usize) -> (Result<String, DivFault>, usize) {
    let (fa, fv) = (qpoly::scan(a).unwrap(), qpoly::scan(v).unwrap());
    let r = (a.len() + v.len() + 40) as u64;
    let Ok(Ok(plan)) = peval::admit(&fa, &fv, r, &qpoly::CAPS) else { panic!("not computed") };
    let mut m = Meter::new(plan.work);
    let d = peval::clear(&fa, &plan, &mut m).unwrap();
    let (bound, _, lim) = peval::admit_b(&fa, &fv, &d, &plan, r, &qpoly::CAPS).unwrap();
    let led = Words::new(lim);
    let b0 = allocs();
    if k != 0 {
        fail_at(b0 + k);
    }
    let out = peval::reply_on(&fa, &fv, &d, &plan, bound, &led, &mut m);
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
fn eval_peaks_caps_and_baselines() {
    let harmonic = (0..400).map(|i| format!("1/{:x}", i + 1)).collect::<Vec<_>>().join(",");
    let wide = (0..300).map(|i| format!("{:x}{}", i + 1, "f".repeat(150))).collect::<Vec<_>>().join(",");
    let rat = (0..300).map(|i| format!("{:x}{}/{:x}", (i * 7919) % 1000 + 1, "9".repeat(60), (i % 13) * 977 + 1)).collect::<Vec<_>>().join(",");
    let zeros = format!("1/3,-2/5{}", ",0".repeat(5000));
    let big_v = format!("-{}/{}", "e7".repeat(40), "9".repeat(70));
    // (a, v, the ledger's requirement with room and the least limit that is
    // enough, for a long value less: the same on both targets)
    let ones = vec!["1"; 40].join(",");
    let long_v = format!("-{}/{}", "e7".repeat(3000), "9".repeat(6001));
    let cases: [(&str, &str, &str, (u64, u64)); 7] = [
        ("a_i = 1/(i+1) at -7/3", &harmonic, "-7/3", (267, 267)),
        ("a_i = 1/(i+1) at a multi-limb point", &harmonic, &big_v, (29_752, 17_325)),
        ("wide integers at an integer (q = 1)", &wide, "-123456789abcdef0123", (1_158, 1_158)),
        ("rational coefficients at 3/4", &rat, "3/4", (178, 178)),
        ("trailing zeros stepped over", &zeros, "b/2", (20, 20)),
        ("a cancellation to zero: 2 - 6x at 1/3", "2,-6", "1/3", (13, 13)),
        ("1 + x + ... at a long point, by transforms", &ones, &long_v, (253_725, 94_732)),
    ];
    // (a warm-up call: the interrupt hooks' phase names are a one-time global
    // allocation)
    let _ = call(&rat, "1/3", None, None);
    for (what, a, v, (pinned, least)) in cases {
        let (peak, after) = measure(|| call(a, v, None, None), |x| assert!(x.0.is_ok(), "{}: {:?}", what, x.0));
        let (_, need, fixed, high, used) = call(a, v, None, None);
        eprintln!("{}: measured {} bytes, predicted {} (fixed {} + high-water {} words; required {}; {} units)", what, peak, 8 * (fixed + high), fixed, high, need, used);
        assert!(peak as u64 <= 8 * (fixed + high), "{}: {} > {}", what, peak, 8 * (fixed + high));
        assert_eq!(after, 0, "{}: after the call", what);
        assert_eq!(need, pinned, "{}: the requirement is target-independent", what);
        assert!(call(a, v, Some(need), None).0.is_ok(), "{}", what);
        for limit in [least - 1, least, (least + need) / 2, need - 1] {
            let mut fits = 0;
            let (peak, after) = measure(
                || call(a, v, Some(limit), Some(u64::MAX)),
                |x| match &x.0 {
                    Ok(_) => fits = x.2 + x.3,
                    Err(e) => assert_eq!(e, &DivFault::Memory, "{}", what),
                },
            );
            assert_eq!(after, 0, "{}: after a call within {} words", what, limit);
            assert_eq!(fits > 0, limit >= least, "{}: {} of {} words", what, limit, need);
            assert!(fits == 0 || peak as u64 <= 8 * fits, "{}: {} > {}", what, peak, 8 * fits);
        }
        assert!(call(a, v, None, Some(used)).0.is_ok(), "{}", what);
        let (_, after) = measure(|| call(a, v, None, Some(used - 1)), |x| assert_eq!(x.0.as_ref().unwrap_err(), &DivFault::Work, "{}", what));
        assert_eq!(after, 0, "{}: after the meter's refusal", what);
    }

    // the reply is written without allocating beyond its exact reservation:
    // one allocation of exactly the reply's bytes once Horner is done
    {
        let before = allocs();
        let (out, _, _, _, _) = call("1,0,1", "-1/3", None, None);
        let out = out.unwrap();
        assert!(allocs() > before);
        assert_eq!(out, "{\"ok\":\"a/9\"}");
        assert_eq!(out.len(), out.capacity(), "the reply fills its reservation exactly");
    }

    // every allocation after the lcm, failed in turn, is the memory refusal
    // (never an abort), and the heap is back at its baseline
    for (a, v) in [("1/2,3,-5/7,1,0,2/9,1", "-6/35"), ("1,2,3", "1/3"), ("4,-1,7,0,0", "5")] {
        let k_total = {
            let (o, n) = call_failing(a, v, 0);
            o.unwrap();
            n
        };
        assert!(k_total > 10, "{}: only {} allocations", a, k_total);
        for k in 1..=k_total {
            let (_, after) = measure(|| call_failing(a, v, k).0, |x| assert_eq!(x.as_ref().unwrap_err(), &DivFault::Memory, "{}: allocation {} of {}", a, k, k_total));
            assert_eq!(after, 0, "{}: after failing allocation {} of {}", a, k, k_total);
        }
        eprintln!("{} at {}: each of {} allocations failed in turn: the memory refusal, at the baseline", a, v, k_total);
    }

    // a long point: a refused allocation, whichever it is, is answered by
    // smaller transforms or by the plain rule, the reply's own apart
    let square = "f".repeat(10_000);
    for (a, v) in [("1,0,1", square.as_str()), (ones.as_str(), long_v.as_str()), ("1,2,6", &format!("{}/2", "b".repeat(9_000)))] {
        let (want, k_total) = call_failing(a, v, 0);
        let want = want.unwrap();
        let mut refused = 0;
        // (each of the first and last ones, 40 between)
        let ks = (1..=k_total).filter(|&k| k <= 30 || k + 10 > k_total || k % (k_total / 40).max(1) == 0);
        for k in ks {
            let (_, after) = measure(
                || call_failing(a, v, k).0,
                |x| match x {
                    Ok(x) => assert!(x == &want, "allocation {} of {}", k, k_total),
                    Err(e) => {
                        assert_eq!(e, &DivFault::Memory, "allocation {} of {}", k, k_total);
                        refused += 1;
                    }
                },
            );
            assert_eq!(after, 0, "after failing allocation {} of {}", k, k_total);
        }
        eprintln!("a long point: {} of {} allocations refused end the call", refused, k_total);
        // (the point and the top coefficient read, and the reply)
        assert!(refused <= 10 && k_total > 25, "{} of {}", refused, k_total);
        for size in [1 << 13, 1 << 14, 1 << 15] {
            fail_from(size);
            let (got, _) = call_failing(a, v, 0);
            fail_from(0);
            assert!(got.unwrap() == want, "the first allocation of {} bytes or more refused", size);
        }
    }

    // a Stop at the first and the last poll of each phase: back at the
    // baseline (a warm-up Stop first, for the unwinder's own allocations)
    #[cfg(panic = "unwind")]
    {
        use sagebrush_interrupt::hooks;
        let long = (0..1500).map(|i| format!("1/{:x}", i + 1)).collect::<Vec<_>>().join(",");
        let mut first = true;
        hooks::reset();
        hooks::trace();
        let _ = call(&long, "-7/3", None, None);
        let phases: Vec<(&str, Vec<u64>)> = ["eval clear", "eval horner", "eval emit"].iter().map(|p| (*p, hooks::traced(p))).collect();
        hooks::reset();
        for (phase, idx) in &phases {
            assert!(!idx.is_empty(), "no poll in {}", phase);
            for at in [idx[0], *idx.last().unwrap()] {
                for _ in 0..if first { 2 } else { 1 } {
                    hooks::reset();
                    hooks::arm_at(at);
                    let (_, after) = measure(|| sagebrush_interrupt::catch(|| call(&long, "-7/3", None, None)), |x| assert!(x.is_err(), "no Stop at poll {} ({})", at, phase));
                    hooks::reset();
                    sagebrush_interrupt::clear();
                    assert!(first || after == 0, "{}: {} bytes after a Stop at poll {}", phase, after, at);
                    first = false;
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
