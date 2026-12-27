//! The binary entry point's allocations, by a counting allocator (S1, S2,
//! S3, S6): a refused request allocates nothing but its error reply (so
//! stage 1 and the validating pass allocate nothing); an admitted call's
//! first allocation is its decode, after its reservation; a refused
//! reservation allocates nothing but the error reply; and every admitted
//! call's peak live memory, its reply included, is within its
//! reservation.  The counters are per thread, so a measurement sees only
//! its own thread's allocations.

use sagebrush_arith::zpoly::{self, XgcdSize};
use sagebrush_bigint::BigInt;
use sagebrush_web::bin_ops::{call_bin, irreducible_reservation, powmod_reservation, reservation, IRRED_MAX_LEN, POWMOD_MAX_EXP, POWMOD_MAX_LEN};
use sagebrush_web::nmod_ops::{DIV_MAX_LEN, GCD_MAX_LEN, MUL_MAX_LEN};
use sagebrush_web::{call, xgcd_reservation};
use sagebrush_wire as wire;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::Mutex;

// The ledger (memory total, outstanding bytes) is process-wide; tests that read it run one at a time.
static LEDGER: Mutex<()> = Mutex::new(());

struct Counting;

thread_local! {
    // (per thread, so another thread's allocations never reach a measurement; const-initialized with no
    // destructor: safe to touch from the allocator, even while the thread exits; signed, since a thread may
    // free a block another thread allocated)
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
    /// Armed: the live bytes just after the next allocation are recorded in FIRST_LIVE, with its size in
    /// FIRST_SIZE.
    static FIRST_ARMED: Cell<bool> = const { Cell::new(false) };
    static FIRST_LIVE: Cell<isize> = const { Cell::new(0) };
    static FIRST_SIZE: Cell<isize> = const { Cell::new(0) };
}

/// After an allocation of `size` bytes: record it if the first-allocation probe is armed.
fn first(size: isize) {
    if FIRST_ARMED.try_with(|a| a.replace(false)).unwrap_or(false) {
        let _ = FIRST_LIVE.try_with(|f| f.set(live()));
        let _ = FIRST_SIZE.try_with(|f| f.set(size));
    }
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
            first(l.size() as isize);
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
static A: Counting = Counting;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

const P: u64 = 9223372036854775783;
const NTT_P: u64 = 4601552919265804289;

fn rand_poly(s: &mut u64, n: usize, p: u64) -> Vec<u64> {
    let mut v: Vec<u64> = (0..n).map(|_| rng(s) % p).collect();
    v[n - 1] = v[n - 1].max(1);
    v
}

fn u641(w: &[u64]) -> Vec<u8> {
    let mut v = Vec::new();
    wire::put_u641(&mut v, w);
    v
}

fn frame(op: &str, args: &[Vec<u8>]) -> Vec<u8> {
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(op.len() as u32).to_le_bytes());
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

fn req(op: &str, p: u64, polys: &[&[u64]]) -> Vec<u8> {
    let mut args = vec![u641(&[p])];
    args.extend(polys.iter().map(|q| u641(q)));
    frame(op, &args)
}

/// One call measured: (the growth of live memory, the reply included; the
/// size of its first allocation; the reply).
fn measured(r: &[u8]) -> (usize, usize, Vec<u8>) {
    let base = live();
    set_peak(base);
    FIRST_SIZE.with(|f| f.set(0));
    FIRST_ARMED.with(|a| a.set(true));
    let out = call_bin(r);
    FIRST_ARMED.with(|a| a.set(false));
    ((peak() - base) as usize, FIRST_SIZE.with(Cell::get) as usize, out)
}

fn is_ok(r: &[u8]) -> bool {
    matches!(wire::parse_reply(r), Ok(Ok(_)))
}

#[test]
fn binary_calls_allocate_only_within_their_reservation() {
    let _ledger = LEDGER.lock().unwrap_or_else(|e| e.into_inner());
    // a large total: nothing below is refused for memory except where set
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let mut s = 0x2545f4914f6cdd1du64;
    let small = rand_poly(&mut s, 50, 101);

    // -- refusals before the reservation allocate only their error reply
    // (stage 1 and the validating pass allocate nothing), and the reply
    // is the fixed bound's
    let good = req("nmod_poly_mul", 101, &[&small, &small]);
    let mut bad: Vec<Vec<u8>> = (0..good.len()).map(|c| good[..c].to_vec()).collect();
    let mut t = good.clone();
    t.push(0);
    bad.push(t);
    bad.push(frame("nmod_poly_none", &[]));
    bad.push(req("nmod_poly_mul", 100, &[&small, &small]));
    bad.push(req("nmod_poly_mul", 101, &[&small, &[1, 101]]));
    bad.push(req("nmod_poly_mul", 101, &[&small, &[1, 0]]));
    bad.push(req("nmod_poly_mul", 101, &[&vec![1; MUL_MAX_LEN + 1], &small]));
    bad.push(req("nmod_poly_mul", 101, &[&vec![1; MUL_MAX_LEN], &vec![1; MUL_MAX_LEN + 3]]));
    bad.push(req("factor_mod", 101, &[&small]));
    for (i, r) in bad.iter().enumerate() {
        let (g, first, out) = measured(r);
        assert!(!is_ok(&out), "{i}");
        assert_eq!((g, first), (wire::ERROR_REPLY_MAX, wire::ERROR_REPLY_MAX), "request {i}: only the error reply");
    }

    // -- admitted calls: the first allocation is the decode of the first
    // polynomial (after the reservation), and the peak, the reply
    // included, is within the reservation; nothing stays reserved
    let held = sagebrush_web::sb_outstanding_bytes();
    let mut cases: Vec<(&str, u64, usize, usize)> = vec![
        ("nmod_poly_mul", P, 1, 1),
        ("nmod_poly_mul", 101, 50, 7),
        ("nmod_poly_mul", P, MUL_MAX_LEN, MUL_MAX_LEN),
        ("nmod_poly_mul", NTT_P, MUL_MAX_LEN, MUL_MAX_LEN),
        ("nmod_poly_divrem", P, 1, 1),
        ("nmod_poly_divrem", P, DIV_MAX_LEN, (1 << 14) + 1),
        ("nmod_poly_divrem", NTT_P, DIV_MAX_LEN, (1 << 14) + 1),
        ("nmod_poly_divrem", P, DIV_MAX_LEN, 60),
        ("nmod_poly_divrem", P, DIV_MAX_LEN, 59),
        ("nmod_poly_resultant", P, 1, 1),
        ("nmod_poly_subresultants", P, 257, 257),
        ("nmod_poly_subresultants", 2, 257, 256),
        ("nmod_poly_resultant", P, GCD_MAX_LEN, GCD_MAX_LEN),
        ("nmod_poly_resultant", (1 << 61) - 1, 65537, 65536),
        ("nmod_poly_xgcd", P, 1, 1),
        ("nmod_poly_xgcd", 101, 1, 300),
        ("nmod_poly_xgcd", P, 1000, 1000),
        ("nmod_poly_xgcd", P, 20000, 1000),
        ("nmod_poly_xgcd", P, GCD_MAX_LEN, GCD_MAX_LEN),
        ("nmod_poly_xgcd", P, GCD_MAX_LEN - 1, 40000),
        ("nmod_poly_xgcd", NTT_P, 40000, GCD_MAX_LEN + 1),
        ("nmod_poly_xgcd", (1 << 61) - 1, 65537, 65536),
        ("nmod_poly_gcd", P, 1, 1),
        ("nmod_poly_gcd", P, 1000, 999),
        ("nmod_poly_gcd", P, GCD_MAX_LEN, GCD_MAX_LEN),
        ("nmod_poly_gcd", NTT_P, GCD_MAX_LEN, GCD_MAX_LEN - 1),
    ];
    for &(op, p, la, lb) in &cases {
        let a = rand_poly(&mut s, la, p);
        let b = rand_poly(&mut s, lb, p);
        let r = req(op, p, &[&a, &b]);
        let (g, first, out) = measured(&r);
        let bound = reservation(op, la, lb).unwrap() as usize;
        eprintln!("{op} p={p} {la}/{lb}: growth {g} <= reservation {bound}");
        assert!(is_ok(&out), "{op} {la}/{lb}: {:?}", wire::parse_reply(&out));
        assert_eq!(first, 8 * la, "{op} {la}/{lb}: the first allocation is the decode");
        assert!(g <= bound, "{op} {la}/{lb}: growth {g} > reservation {bound}");
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "{op}: the reservation is released");
    }
    cases.clear();

    // -- a refused reservation allocates nothing but the error reply: 1 MiB
    // of allowance (the native ledger without a measure checks against
    // the total / 4), and a product whose reservation is larger
    sagebrush_web::sb_set_memory_total((4u64 << 20) as f64, 0, 0);
    let (a, b) = (rand_poly(&mut s, MUL_MAX_LEN, P), rand_poly(&mut s, MUL_MAX_LEN, P));
    assert!(reservation("nmod_poly_mul", a.len(), b.len()).unwrap() > 1 << 20);
    let r = req("nmod_poly_mul", P, &[&a, &b]);
    let (g, first, out) = measured(&r);
    assert_eq!(wire::parse_reply(&out).unwrap(), Err((wire::Code::Cap as u16, 0)));
    // (the first allocation is the ledger's refusal record, which names
    // the op, freed before the error reply: never the decode)
    assert_eq!((g, first), (wire::ERROR_REPLY_MAX, "nmod_poly_mul".len()));
    // and a small call still runs
    let r = req("nmod_poly_mul", 101, &[&small, &small]);
    assert!(is_ok(&measured(&r).2));
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
}

/// The composite ops: the first allocation is the decode, after the
/// reservation, and the peak (the reply included) is within the reservation,
/// from tiny inputs to the caps.
#[test]
fn powmod_and_irreducibility_allocate_only_within_their_reservations() {
    let _ledger = LEDGER.lock().unwrap_or_else(|e| e.into_inner());
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let mut s = 0x9e3779b97f4a7c15u64;
    let held = sagebrush_web::sb_outstanding_bytes();
    let cases: Vec<(u64, usize, Vec<u64>, usize)> = vec![
        (P, 1, vec![5], 1),
        (101, 13, vec![12345], 7),
        (P, 3, vec![7], 2),
        (101, 117, vec![u64::MAX; 4], 59),
        (NTT_P, 2 * 2048 - 1, vec![P], 2048),
        (101, 10, vec![u64::MAX; POWMOD_MAX_EXP], 9),
        (P, 1000, vec![3], 999),
        (NTT_P, 3000, vec![P], 2048),
        (P, POWMOD_MAX_LEN, vec![3], POWMOD_MAX_LEN),
        (NTT_P, POWMOD_MAX_LEN, vec![2], POWMOD_MAX_LEN),
    ];
    for (p, la, e, lf) in &cases {
        let a = rand_poly(&mut s, *la, *p);
        let f = rand_poly(&mut s, *lf, *p);
        let r = frame("nmod_poly_powmod", &[u641(&[*p]), u641(&a), u641(e), u641(&f)]);
        let (g, first, out) = measured(&r);
        let bound = powmod_reservation(*la, e.len(), *lf).unwrap() as usize;
        eprintln!("powmod p={p} {la}/{}/{lf}: growth {g} <= reservation {bound}", e.len());
        assert!(is_ok(&out), "powmod {la}/{lf}: {:?}", wire::parse_reply(&out));
        assert_eq!(first, 8 * la, "powmod {la}/{lf}: the first allocation is the decode");
        assert!(g <= bound, "powmod {la}/{lf}: growth {g} > reservation {bound}");
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "powmod: the reservation is released");
    }
    // irreducibility: x^31 + x^3 + 1 (all 31 steps), random polynomials over
    // large primes, and the cap over GF(2) (one squaring per step; a random
    // f fails a gcd check well before the end)
    let mut tri = vec![0u64; 32];
    tri[0] = 1;
    tri[3] = 1;
    tri[31] = 1;
    let mut irr: Vec<(u64, Vec<u64>)> = vec![(2, tri), (P, rand_poly(&mut s, 300, P)), (NTT_P, rand_poly(&mut s, 600, NTT_P))];
    let mut big = rand_poly(&mut s, IRRED_MAX_LEN, 2);
    big[0] = 1;
    irr.push((2, big));
    for (p, f) in &irr {
        let mut f = f.clone();
        if f[0] == 0 {
            f[0] = 1;
        }
        let (g, first, out) = measured(&req("nmod_poly_is_irreducible", *p, &[&f]));
        let bound = irreducible_reservation(f.len()).unwrap() as usize;
        eprintln!("is_irreducible p={p} {}: growth {g} <= reservation {bound}", f.len());
        assert!(is_ok(&out), "is_irreducible {}: {:?}", f.len(), wire::parse_reply(&out));
        assert_eq!(first, 8 * f.len(), "is_irreducible {}: the first allocation is the decode", f.len());
        assert!(g <= bound, "is_irreducible {}: growth {g} > reservation {bound}", f.len());
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "is_irreducible: the reservation is released");
    }
}

fn int_poly(len: usize, words: usize, s: &mut u64) -> Vec<BigInt> {
    (0..len)
        .map(|i| {
            let mut x = BigInt::from((i * i + *s as usize % 97 + 1) as u64);
            for _ in 0..words {
                *s ^= *s << 13;
                *s ^= *s >> 7;
                *s ^= *s << 17;
                x = (x << 64usize) + BigInt::from(*s);
            }
            if i % 2 == 0 { x } else { -x }
        })
        .collect()
}

fn hex(p: &[BigInt]) -> String {
    p.iter().map(|c| c.to_str_radix(16)).collect::<Vec<_>>().join(",")
}

/// "poly_xgcd" (engine/web lib.rs, the text entry point): its live memory
/// stays within the reservations it makes, the reply included, over Z and
/// Q, from tiny inputs to results of megabytes; a refused reservation is
/// the typed memory reply; and nothing stays reserved.
#[test]
fn poly_xgcd_allocates_only_within_its_reservations() {
    let _ledger = LEDGER.lock().unwrap_or_else(|e| e.into_inner());
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let held = sagebrush_web::sb_outstanding_bytes();
    let mut s = 0x2545f4914f6cdd1du64;
    let d = BigInt::from(720720);
    for (la, lb, words) in [(2, 3, 0), (2, 2, 40), (1, 9, 30), (17, 17, 1), (3, 70, 2), (65, 60, 1), (120, 120, 3), (9, 8, 300)] {
        let (a, b) = (int_poly(la, words, &mut s), int_poly(lb, words, &mut s));
        let mut size = XgcdSize { count: 0, bits: 0 };
        zpoly::xgcd(&a, &b, &mut |z| { size = z; Ok(()) }).unwrap().expect("coprime");
        let bits = zpoly::max_bits(&a) + zpoly::max_bits(&b);
        for q in [false, true] {
            let mut req = format!("{{\"fn\":\"poly_xgcd\",\"a\":\"{}\",\"b\":\"{}\"", hex(&a), hex(&b));
            if q {
                req.push_str(&format!(",\"da\":\"{0:}\",\"db\":\"{0:}\"", d.to_str_radix(16)));
            }
            req.push('}');
            // (serde's copy of the request, before the op, then the op's two)
            let token = if q { 2 * size.bits + 2 * bits + 2 * d.bits() } else { size.bits };
            let bound = 2 * req.len() as u64 + 4096 + 64 * (hex(&a).len() + hex(&b).len()) as u64 + xgcd_reservation(size, token).unwrap();
            let base = live();
            set_peak(base);
            let out = call(&req);
            let growth = (peak() - base) as u64;
            assert!(out.starts_with("{\"ok\":["), "{la}/{lb}: {}", &out[..out.len().min(200)]);
            eprintln!("poly_xgcd {la}/{lb} words={words} q={q}: growth {growth} <= {bound}, reply {}", out.len());
            assert!(growth <= bound, "{la}/{lb} words={words} q={q}: growth {growth} > {bound}");
            assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
        }
    }
    // over Q with a common factor, up to a whole argument: the monic gcd is
    // the result's largest part, and the stages for coprime polynomials
    // reserve nothing for it
    for (la, lb, lh, words) in [(1, 1, 2, 0), (1, 1, 300, 40), (1, 3, 200, 20), (3, 2, 200, 20), (2, 9, 1000, 2)] {
        let h = int_poly(lh, words, &mut s);
        let (a, b) = (zpoly::mul(&int_poly(la, 1, &mut s), &h), zpoly::mul(&int_poly(lb, 1, &mut s), &h));
        let mut size = XgcdSize { count: 0, bits: 0 };
        let x = zpoly::xgcd_monic(&a, &b, &mut |z| { size = z; Ok(()) }).unwrap();
        let bits = zpoly::max_bits(&a) + zpoly::max_bits(&b);
        let token = 2 * (size.bits + bits + d.bits()) + 64;
        let text = 4096 + 8 * (x.h.len() + x.s.len() + x.t.len()) as u64 * (token.div_ceil(8) + 4);
        let req = format!("{{\"fn\":\"poly_xgcd\",\"a\":\"{}\",\"b\":\"{}\",\"da\":\"{2:}\",\"db\":\"{2:}\"}}", hex(&a), hex(&b), d.to_str_radix(16));
        let stage = if size.count > 0 { xgcd_reservation(size, token).unwrap() } else { 0 };
        let bound = 2 * req.len() as u64 + 4096 + 64 * (hex(&a).len() + hex(&b).len()) as u64 + stage.max(text);
        let base = live();
        set_peak(base);
        let out = call(&req);
        let growth = (peak() - base) as u64;
        assert!(out.starts_with("{\"ok\":["), "{}", &out[..out.len().min(200)]);
        eprintln!("poly_xgcd common {la}/{lb} * {lh} words={words}: growth {growth} <= {bound}, reply {}", out.len());
        assert!(growth <= bound);
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    }
    // (and the result is reserved: with a total that holds the input's
    // reservation but not the result's, the call is refused, not computed)
    let h = int_poly(2000, 1, &mut s);
    let one = format!("{{\"fn\":\"poly_xgcd\",\"a\":\"{0:}\",\"b\":\"{0:}\",\"da\":\"1\",\"db\":\"1\"}}", hex(&h));
    let input = 4096 + 128 * hex(&h).len() as u64;
    // (the ledger allows a quarter of the total)
    sagebrush_web::sb_set_memory_total((4 * (input + 65536)) as f64, 0, 0);
    let out = call(&one);
    assert!(!out.starts_with("{\"ok\"") && out.contains("memory"), "{}", &out[..out.len().min(300)]);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    // too large for the total: refused with the typed reply, not computed
    sagebrush_web::sb_set_memory_total((8u64 << 20) as f64, 0, 0);
    let (a, b) = (int_poly(200, 4, &mut s), int_poly(200, 4, &mut s));
    let out = call(&format!("{{\"fn\":\"poly_xgcd\",\"a\":\"{}\",\"b\":\"{}\"}}", hex(&a), hex(&b)));
    assert!(!out.starts_with("{\"ok\"") && out.contains("memory"), "{}", &out[..out.len().min(300)]);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    // malformed fields are errors, never a panic
    for (a, b, rest) in [("1", "2,x", ""), ("1,1", "2,1", ",\"da\":\"0\",\"db\":\"1\""), ("0", "2,1", ",\"da\":\"1\",\"db\":\"1\""), ("1", "1", ",\"da\":\"1,2\",\"db\":\"1\"")] {
        let out = call(&format!("{{\"fn\":\"poly_xgcd\",\"a\":\"{a}\",\"b\":\"{b}\"{rest}}}"));
        assert!(out.contains("\"error\""), "{out}");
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
