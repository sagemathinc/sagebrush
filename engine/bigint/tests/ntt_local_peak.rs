//! `ntt::mul_words_local`'s live bytes beyond its inputs, measured by a
//! counting allocator: within `mul_words_local_peak` = 64N + 8m (m = la + lb,
//! N = m - 1 padded to a power of two), the output included, at the
//! transform boundary m = N + 1 (where 72N would be 8 bytes short), inside
//! it, unbalanced, zero-length factors, and at poly_mul's largest corner (N =
//! 2^19); nothing left live after a product or a Stop.  Natively
//! this is the 64-bit path, under wasm32-wasip1 the 32-bit one.
//! The counters are per thread, so a measurement sees only its own thread's allocations.

use sagebrush_bigint::ntt::{mul_words_local, mul_words_local_peak};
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

/// Held by the tests that poll Stop while another arms it: the interrupt hooks
/// (hooks::arm_at) are process-wide, so a test polling in parallel could take
/// the Stop another test armed for itself.
static INTERRUPT_HOOKS: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn peak_within_64n_plus_8m() {
    let _hooks = INTERRUPT_HOOKS.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 11u64;
    let mut words = |n: usize| -> Vec<u64> {
        (0..n)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                s
            })
            .collect()
    };
    // (a first product sets up the interrupt state, which stays)
    let _ = mul_words_local(&words(3), &words(3));
    for (la, lb) in [(2usize, 1usize), (3, 2), (513, 512), (512, 512), (1 << 12, 7), ((1 << 15) + 1, 1 << 15), ((1 << 18) + 1, 1 << 18)] {
        let (a, b) = (words(la), words(lb));
        let base = live();
        set_peak(base);
        let z = mul_words_local(&a, &b);
        let grew = (peak() - base) as usize;
        let bound = mul_words_local_peak(la, lb).unwrap();
        let (m, n) = ((la + lb) as u64, ((la + lb - 1) as u64).next_power_of_two());
        assert_eq!(bound, 64 * n + 8 * m);
        assert_eq!(z.len(), la + lb);
        drop(z);
        // (checked before printing: the harness's captured output allocates)
        assert_eq!(live(), base, "{} x {}: memory left live", la, lb);
        eprintln!("{} x {}: {} bytes at the peak, bound {} ({} to spare)", la, lb, grew, bound, bound as i64 - grew as i64);
        assert!(grew as u64 <= bound, "{} x {}: {} bytes live, bound {}", la, lb, grew, bound);
        if m == n + 1 {
            // (the boundary where 72N would not be an upper bound)
            assert!(bound > 72 * n);
        }
    }
    // (zero-length factors: the zero product, its exact rule)
    for (la, lb) in [(0usize, 5usize), (4, 0), (0, 0)] {
        let (a, b) = (words(la), words(lb));
        let base = live();
        set_peak(base);
        let z = mul_words_local(&a, &b);
        let grew = (peak() - base) as usize;
        assert_eq!(z, vec![0u64; la + lb]);
        drop(z);
        assert_eq!(live(), base);
        assert!(grew as u64 <= mul_words_local_peak(la, lb).unwrap());
        assert_eq!(mul_words_local_peak(la, lb), Some(8 * (la + lb) as u64));
    }
    // (a Stop at the first, a middle and the last poll leaves nothing live,
    // where a panic unwinds; in WebAssembly a Stop traps and the host discards
    // the instance)
    #[cfg(panic = "unwind")]
    {
        use sagebrush_interrupt::hooks;
        let (a, b) = (words(1 << 14), words(1 << 14));
        hooks::reset();
        hooks::trace();
        let _ = mul_words_local(&a, &b);
        let polls = hooks::total();
        hooks::reset();
        // (a first Stop sets up the unwinding machinery's one-time state)
        hooks::arm_at(1);
        let _ = sagebrush_interrupt::catch(|| mul_words_local(&a, &b));
        hooks::reset();
        sagebrush_interrupt::clear();
        for at in [1, polls / 2, polls] {
            let base = live();
            hooks::reset();
            hooks::arm_at(at);
            let r = sagebrush_interrupt::catch(|| mul_words_local(&a, &b));
            hooks::reset();
            sagebrush_interrupt::clear();
            assert!(r.is_err(), "no Stop at poll {}", at);
            drop(r);
            assert_eq!(live(), base, "memory left live after a Stop at poll {}", at);
        }
    }
    // (the closed form fails closed on overflow)
    assert_eq!(mul_words_local_peak(usize::MAX, 1), None);
    assert_eq!(mul_words_local_peak(usize::MAX / 2 + 1, usize::MAX / 2), None);
}


/// (peak above the start, live above the start after) for making the table to
/// `n` in a fresh thread, after first making it to `first` (0: none).
#[cfg(not(target_family = "wasm"))]
fn bernoulli_measure(first: usize, n: usize) -> (u64, u64, usize) {
    use sagebrush_bigint::exact::{bernoulli_number, table_len, table_target};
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

/// The Bernoulli table's bytes (exact.rs): making the table to n (a fresh
/// thread for each n, so the table starts empty) peaks within
/// `table_bytes(n) + make_extra_bytes(n)`, and what stays live afterwards (the
/// table) within `table_bytes(n)`; growing an existing table (to
/// max(n, 2 len)) peaks within the old table plus the new one's bound.  From
/// n = 1,000 the bound is also within 3x of the peak.  Sizes between powers of
/// two included.
/// (Not on wasm, which has no threads to spawn.)
#[cfg(not(target_family = "wasm"))]
#[test]
fn bernoulli_table_within_its_bounds() {
    // (its recurrence polls Stop: never while peak_within_64n_plus_8m has one armed)
    let _hooks = INTERRUPT_HOOKS.lock().unwrap_or_else(|e| e.into_inner());
    use sagebrush_bigint::exact::{bernoulli_number, make_extra_bytes, table_bytes, table_target};
    for n in [2usize, 32, 40, 100, 254, 256, 258, 600, 1000, 1366, 2048, 2050, 3000] {
        let (peak, kept, t) = bernoulli_measure(0, n);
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
        let (peak, _, t) = bernoulli_measure(first, n);
        let bound = table_bytes(first).unwrap() + table_bytes(t).unwrap() + make_extra_bytes(t).unwrap();
        assert!(peak <= bound, "{first} then {n}: peak {peak} > {bound}");
    }
    // a huge n: the bounds are O(1) past 2^20 terms (an m-step sum would make
    // this test hang until its timeout) and far past any ledger; the largest
    // k still answers or overflows to None, never panics
    let (tb, mb) = (table_bytes(1_000_000_000).unwrap(), make_extra_bytes(1_000_000_000).unwrap());
    assert!(tb > 1 << 50 && mb > 1 << 50, "{tb} {mb}");
    assert!(table_bytes(usize::MAX - 1).is_none() || table_bytes(usize::MAX - 1).unwrap() > 1 << 50);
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

/// `hgcd::gcd_peak_bytes` / `xgcd_peak_bytes` bound the live bytes of gcd and
/// xgcd beyond their inputs, the outputs included, with the transforms'
/// tables built inside the call (both table caches emptied first): random
/// operands from 2^10 to 2^22 bits, consecutive Fibonacci numbers (every
/// quotient 1), a large common factor, unequal sizes, and the smaller
/// operand a bit short of a threshold, and sizes just past a transform
/// length.  For random operands of 2^20, 2^21 and 2^22 bits the bound is
/// also within 2.5x of the measurement (it isn't loose).
/// (The half-gcd's module only: num-backend has none.)
#[cfg(not(feature = "num-backend"))]
#[test]
fn gcd_and_xgcd_peaks_within_their_bounds() {
    // (gcd and xgcd poll Stop: never while peak_within_64n_plus_8m has one armed)
    let _hooks = INTERRUPT_HOOKS.lock().unwrap_or_else(|e| e.into_inner());
    use dashu_base::BitTest;
    use dashu_int::UBig;
    use sagebrush_bigint::hgcd::{gcd, gcd_peak_bytes, xgcd, xgcd_peak_bytes};
    let mut s = 0x6763_6470_6b73u64;
    let mut rand = |bits: usize| {
        let n = bits.div_ceil(8);
        let v: Vec<u8> = (0..n)
            .map(|_| {
                s ^= s << 13;
                s ^= s >> 7;
                s ^= s << 17;
                s as u8
            })
            .collect();
        (UBig::from_le_bytes(&v) >> (8 * n - bits)) | (UBig::ONE << (bits - 1))
    };
    // consecutive Fibonacci numbers (F(n+1), F(n)) of about `bits` bits, by
    // doubling: F(2k) = F(k)(2F(k+1) - F(k)), F(2k+1) = F(k)^2 + F(k+1)^2
    let fib = |bits: usize| {
        let n = (bits as f64 / 0.694_241_913_6) as u64; // log2 of the golden ratio
        let (mut f, mut g) = (UBig::ZERO, UBig::ONE); // F(k), F(k+1), k = 0
        for i in (0..64 - n.leading_zeros()).rev() {
            let (f2, g2) = (&f * (&g + &g - &f), &f * &f + &g * &g);
            (f, g) = if n >> i & 1 == 1 { (g2.clone(), &f2 + &g2) } else { (f2, g2) };
        }
        (g, f)
    };
    let mut cases: Vec<(String, UBig, UBig)> = Vec::new();
    for e in [10usize, 14, 18, 19, 20, 21, 22] {
        cases.push((format!("random 2^{e}"), rand(1 << e), rand(1 << e)));
    }
    // just past a transform length, where padding peaks (the worst measured:
    // xgcd at 17 2^16 bits, gcd at 43 2^16; and 45 2^16, a review's case)
    for bits in [17usize << 16, 43 << 16, 45 << 16] {
        cases.push((format!("random {bits} bits"), rand(bits), rand(bits)));
    }
    for e in [14usize, 17, 18, 20, 22] {
        let (f1, f0) = fib(1 << e);
        cases.push((format!("Fibonacci 2^{e}"), f1, f0));
    }
    // the smaller operand a bit short of a threshold: dashu's Lehmer just
    // below xgcd's half-gcd at 2^18, a half-gcd handing over just below it,
    // and gcd's half-gcd at 2^20
    for e in [18usize, 19, 20] {
        cases.push((format!("2^{e} and a bit fewer"), rand(1 << e), rand((1 << e) - 1)));
    }
    let g = rand(1 << 20);
    cases.push(("common factor 2^20 of 2^21".into(), &g * rand(1 << 20), &g * rand((1 << 20) - 7)));
    cases.push(("unequal 2^22 and 2^19".into(), rand(1 << 22), rand(1 << 19)));
    for (what, a, b) in &cases {
        for op in ["gcd", "xgcd"] {
            sagebrush_bigint::clear_transform_caches();
            let base = live();
            set_peak(base);
            if op == "gcd" {
                assert!(gcd(a, b) >= UBig::ONE);
            } else {
                assert!(xgcd(a, b).0 >= UBig::ONE);
            }
            let used = (peak() - base) as u64;
            let (ba, bb) = (a.bit_len() as u64, b.bit_len() as u64);
            let bound = if op == "gcd" { gcd_peak_bytes(ba, bb) } else { xgcd_peak_bytes(ba, bb) }.unwrap();
            println!("{op} {what}: {used} bytes = {:.2} x the larger operand's bytes; bound {bound}", used as f64 / (8 * ba.max(bb).div_ceil(64)) as f64);
            assert!(used <= bound, "{op} {what}: {used} bytes > bound {bound}");
            if what.starts_with("random 2^") && ba >= 1 << 20 {
                assert!(2 * bound <= 5 * used, "{op} {what}: bound {bound} more than 2.5 times the {used} bytes used");
            }
        }
    }
    assert_eq!(gcd_peak_bytes(u64::MAX, 1), None);
    assert_eq!(xgcd_peak_bytes(1, u64::MAX), None);
    assert_eq!(gcd_peak_bytes(0, 0), Some(64 << 10));
    // (the fixed part steps at 2^16 bits)
    assert_eq!(gcd_peak_bytes((1 << 16) - 1, 1), Some(1024 * 8 * 96 + (64 << 10)));
    assert_eq!(gcd_peak_bytes(1 << 16, 1), Some(1024 * 8 * 96 + (1 << 20)));
}
