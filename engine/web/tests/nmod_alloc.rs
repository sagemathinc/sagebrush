//! The nmod ops' peak live memory, measured by a counting allocator, at
//! each op's worst admitted request: within the op's closed-form bound
//! (nmod_ops::OPS, the request itself included); and refusals at a cap
//! allocate nothing size-dependent.
//! The counters are per thread, so a measurement sees only its own thread's allocations.

use sagebrush_web::nmod_ops::*;
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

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
static ALLOC: Counting = Counting;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

/// The growth of live memory during call(req), the reply included.
fn growth(req: &str) -> (usize, String) {
    let base = live();
    set_peak(base);
    let r = sagebrush_web::call(req);
    ((peak() - base) as usize, r)
}

fn csv(v: &[u64]) -> String {
    v.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")
}

const P: u64 = 9223372036854775783;
/// The longest reply text of the requests abi_frees_the_old_reply_first
/// makes (20 bytes an entry of its 400 x 401 echelon request).
const ENTRY_TEXT_BOUND: usize = 20 * 400 * 401;
const NTT_P: u64 = 4601552919265804289;

fn rand_poly(s: &mut u64, n: usize, p: u64) -> Vec<u64> {
    let mut v: Vec<u64> = (0..n).map(|_| rng(s) % p).collect();
    v[n - 1] = v[n - 1].max(1);
    v
}

fn peak_of(name: &str) -> usize {
    OPS.iter().find(|o| o.name == name).unwrap().peak
}

#[test]
fn peaks_within_bounds() {
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 0x2545f4914f6cdd1du64;
    // nmod_echelon: 400 x 401 random (every one of the first 400 columns
    // pivots), 19-digit entries, reduced, with the rows
    let m: Vec<Vec<u64>> = (0..400).map(|_| (0..401).map(|_| P - 1 - rng(&mut s) % 1000).collect()).collect();
    let text = m.iter().map(|r| csv(r)).collect::<Vec<_>>().join(";");
    let req = format!(r#"{{"fn":"nmod_echelon","p":"{}","rows":400,"cols":401,"m":"{}","reduced":true,"want_rows":true}}"#, P, text);
    drop((m, text));
    let (g, r) = growth(&req);
    assert!(r.starts_with("{\"ok\":{\"pivots\":\"0,1,2,"), "{}", &r[..100]);
    eprintln!("nmod_echelon: request {} + growth {} <= {}", req.len(), g, peak_of("nmod_echelon"));
    assert!(req.len() + g <= peak_of("nmod_echelon"));
    drop((req, r));
    // ... and at the 1024 x 1024 envelope (F4): every entry 19 digits, of
    // rank 1 (equal rows), so the elimination is short; the parse holds
    // R + 20 E + 8 E and the reply reserves its 20 E bound whatever its rows
    let row: Vec<u64> = (0..ECH_MAX_DIM).map(|_| P - 1 - rng(&mut s) % 1000).collect();
    let text = vec![csv(&row); ECH_MAX_DIM].join(";");
    let req = format!(r#"{{"fn":"nmod_echelon","p":"{}","rows":{n},"cols":{n},"m":"{}","reduced":true,"want_rows":true}}"#, P, text, n = ECH_MAX_DIM);
    drop((row, text));
    assert!(req.len() > ECH_MAX_TEXT - ECH_MAX_DIM * ECH_MAX_DIM);
    let (g, r) = growth(&req);
    assert!(r.starts_with("{\"ok\":{\"pivots\":\"0\","), "{}", &r[..100]);
    eprintln!("nmod_echelon 1024 x 1024: request {} + growth {} <= {}", req.len(), g, peak_of("nmod_echelon"));
    assert!(req.len() + g <= peak_of("nmod_echelon"));
    drop((req, r));
    // nmod_poly_mul at the cap: three primes, and an NTT prime's own table
    for p in [P, NTT_P] {
        let (a, b) = (rand_poly(&mut s, MUL_MAX_LEN, p), rand_poly(&mut s, MUL_MAX_LEN, p));
        let req = format!(r#"{{"fn":"nmod_poly_mul","p":"{}","a":"{}","b":"{}"}}"#, p, csv(&a), csv(&b));
        drop((a, b));
        let (g, r) = growth(&req);
        assert!(r.starts_with("{\"ok\":\""));
        eprintln!("nmod_poly_mul p={}: request {} + growth {} <= {}", p, req.len(), g, peak_of("nmod_poly_mul"));
        assert!(req.len() + g <= peak_of("nmod_poly_mul"));
    }
    // nmod_poly_divrem: Newton (ql = lb = 2^14 + 1, and ql = 2^15 - 59)
    // and the classical path's most work (lb = 59)
    for (p, la, lb) in [(P, DIV_MAX_LEN, (1 << 14) + 1), (NTT_P, DIV_MAX_LEN, (1 << 14) + 1), (P, DIV_MAX_LEN, 60), (P, DIV_MAX_LEN, 59)] {
        let (a, b) = (rand_poly(&mut s, la, p), rand_poly(&mut s, lb, p));
        let req = format!(r#"{{"fn":"nmod_poly_divrem","p":"{}","a":"{}","b":"{}"}}"#, p, csv(&a), csv(&b));
        drop((a, b));
        let (g, r) = growth(&req);
        assert!(r.starts_with("{\"ok\":{\"q\":"), "{}", &r[..r.len().min(100)]);
        eprintln!("nmod_poly_divrem p={} {}/{}: request {} + growth {} <= {}", p, la, lb, req.len(), g, peak_of("nmod_poly_divrem"));
        assert!(req.len() + g <= peak_of("nmod_poly_divrem"));
    }
    // nmod_poly_gcd: the half-gcd at the cap, with three primes' tables
    // and with an NTT prime's own (random inputs: gcd 1); just past
    // Euclid's cutoff (lb = 1001: the most remainders between half-gcds);
    // a common factor of half the cap; a = b at the cap (the longest
    // reply); and Euclid's most steps (lb = 1000, every step drops the
    // degree by one) and one long step (lb = 2)
    let mut gcd_cases = vec![];
    for (p, lb) in [(P, GCD_MAX_LEN), (NTT_P, GCD_MAX_LEN), (P, 1001), (P, 1000), (P, 2)] {
        let (a, b) = (rand_poly(&mut s, GCD_MAX_LEN, p), rand_poly(&mut s, lb, p));
        gcd_cases.push((p, a, b, "1".to_string()));
    }
    for p in [P, NTT_P] {
        let h = GCD_MAX_LEN / 2;
        let mut c = rand_poly(&mut s, h + 1, p);
        c[h] = 1;
        let (u, v) = (rand_poly(&mut s, h, p), rand_poly(&mut s, h, p));
        let m = sagebrush_arith::nmod::Modulus::new(p);
        let (a, b) = (sagebrush_arith::nmod_poly::mul(&c, &u, &m), sagebrush_arith::nmod_poly::mul(&c, &v, &m));
        assert_eq!((a.len(), b.len()), (GCD_MAX_LEN, GCD_MAX_LEN));
        // (u and v random: coprime but for a small chance the assert sees)
        gcd_cases.push((p, a, b, csv(&c)));
    }
    for p in [P, NTT_P] {
        let mut a = rand_poly(&mut s, GCD_MAX_LEN, p);
        a[GCD_MAX_LEN - 1] = 1;
        gcd_cases.push((p, a.clone(), a.clone(), csv(&a)));
    }
    for (p, a, b, want) in gcd_cases {
        let req = format!(r#"{{"fn":"nmod_poly_gcd","p":"{}","a":"{}","b":"{}"}}"#, p, csv(&a), csv(&b));
        let lb = b.len();
        drop((a, b));
        let (g, r) = growth(&req);
        assert_eq!(r, format!("{{\"ok\":\"{}\"}}", want), "p={} lb={}", p, lb);
        eprintln!("nmod_poly_gcd p={} {}/{}: request {} + growth {} <= {}", p, GCD_MAX_LEN, lb, req.len(), g, peak_of("nmod_poly_gcd"));
        assert!(req.len() + g <= peak_of("nmod_poly_gcd"), "p={} lb={}", p, lb);
    }
    // a Stop inside the half-gcd at the cap (in a product's transform, in
    // a division, in the gcd's own loop) frees everything the call
    // allocated: its tables and every frame's polynomials
    {
        use sagebrush_interrupt::hooks;
        let (a, b) = (rand_poly(&mut s, GCD_MAX_LEN, P), rand_poly(&mut s, GCD_MAX_LEN, P));
        let req = format!(r#"{{"fn":"nmod_poly_gcd","p":"{}","a":"{}","b":"{}"}}"#, P, csv(&a), csv(&b));
        drop((a, b));
        hooks::reset();
        hooks::trace();
        let full = sagebrush_web::call(&req);
        let (ntt, hg) = (hooks::traced("ntt"), hooks::traced("half-gcd"));
        hooks::reset();
        assert!(ntt.len() > 100 && hg.len() > 100, "{} {}", ntt.len(), hg.len());
        // (one Stop first, unmeasured, on a short request: the panic
        // machinery's one-time lazy state, so every Stop below must free
        // exactly what its call allocated)
        let (c, d) = (rand_poly(&mut s, 1500, P), rand_poly(&mut s, 1200, P));
        let warm = format!(r#"{{"fn":"nmod_poly_gcd","p":"{}","a":"{}","b":"{}"}}"#, P, csv(&c), csv(&d));
        hooks::arm_at(1);
        assert!(sagebrush_interrupt::catch(|| sagebrush_web::call(&warm)).is_err());
        hooks::reset();
        sagebrush_interrupt::clear();
        let stops = [ntt[0], ntt[ntt.len() / 4], ntt[ntt.len() / 2], hg[hg.len() / 2], *ntt.last().unwrap(), *hg.last().unwrap()];
        for &at in &stops {
            let base = live();
            hooks::arm_at(at);
            let stopped = sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err();
            hooks::reset();
            sagebrush_interrupt::clear();
            assert!(stopped, "no Stop at check {}", at);
            let after = live();
            eprintln!("nmod_poly_gcd Stop at check {}: live {} -> {}", at, base, after);
            assert_eq!(after, base, "nmod_poly_gcd: a Stop at check {} left {} bytes live", at, after - base);
        }
        assert_eq!(sagebrush_web::call(&req), full);
    }
    // refusals: an oversized request allocates only its error message; one
    // count over a cap allocates no more than serde's copy of the request
    for op in OPS.iter().skip(1) {
        let req = format!(r#"{{"fn":"{}","x":"{}"}}"#, op.name, "0".repeat(op.max_request));
        let (g, r) = growth(&req);
        assert!(r.contains("the request has") && g < 1024, "{}: {}", op.name, g);
    }
    let ones = |n: usize| vec!["1"; n].join(",");
    for (f, cap) in [("nmod_poly_mul", MUL_MAX_LEN), ("nmod_poly_divrem", DIV_MAX_LEN), ("nmod_poly_gcd", GCD_MAX_LEN)] {
        let req = format!(r#"{{"fn":"{}","p":"7","a":"{}","b":"1"}}"#, f, ones(cap + 1));
        let (g, r) = growth(&req);
        assert!(r.contains("more than") && g < req.len() + 16 * 1024, "{f}: {g}");
    }
    // a short request claiming 1025 rows (or columns) is refused after
    // serde and before any entry is parsed: nothing of the claimed size
    // (the entries' 8 E vector) is allocated
    for (r, c) in [(ECH_MAX_DIM + 1, 1), (1, ECH_MAX_DIM + 1), (ECH_MAX_DIM + 1, ECH_MAX_DIM + 1)] {
        let req = format!(r#"{{"fn":"nmod_echelon","p":"7","rows":{},"cols":{},"m":"0"}}"#, r, c);
        let (g, r) = growth(&req);
        assert!(r.contains("rows and cols") && g < req.len() + 16 * 1024, "{g}");
    }
}

fn stats() -> (u64, u64, u64) {
    let v: serde_json::Value = serde_json::from_str(&sagebrush_web::call(r#"{"fn":"ntt_cache_stats"}"#)).unwrap();
    let v = &v["ok"];
    (v[0].as_u64().unwrap(), v[1].as_u64().unwrap(), v[2].as_u64().unwrap())
}

/// The shared transform cache filled to its table-count policy (64
/// tables): a multimodular integer product needing more than 64 primes
/// (coefficients of about 2000 bits).
fn fill_count(s: &mut u64) {
    let c: Vec<String> = (0..16).map(|_| (0..32).map(|_| format!("{:019}", rng(s) % 10_000_000_000_000_000_000)).collect::<String>()).collect();
    // (zpoly::mul's multimodular product, through the shared cache: poly_mul
    // itself builds its own tables)
    let v: Vec<sagebrush_bigint::BigInt> = c.iter().map(|t| t.parse().unwrap()).collect();
    assert!(!sagebrush_arith::zpoly::mul(&v, &v).is_empty());
    let st = stats();
    eprintln!("shared cache, count policy: {:?}", st);
    assert_eq!(st.1, 64, "the shared cache at its 64-table policy");
}

/// The shared transform cache filled to its byte policy (2^28 bytes):
/// a multimodular integer product of length 2^20 (32 MiB tables) needing
/// 9 primes; eight tables remain, exactly 2^28 bytes.
fn fill_bytes(s: &mut u64) {
    let n = 1 << 19;
    let c: Vec<String> = (0..n).map(|_| (0..4).map(|_| format!("{:019}", rng(s) % 10_000_000_000_000_000_000)).collect::<String>() + "7").collect();
    let v: Vec<sagebrush_bigint::BigInt> = c.iter().map(|t| t.parse().unwrap()).collect();
    drop(c);
    assert!(!sagebrush_arith::zpoly::mul(&v, &v).is_empty());
    let st = stats();
    eprintln!("shared cache, byte policy: {:?}", st);
    assert_eq!((st.1, st.2), (8, 1 << 28), "the shared cache at its 2^28-byte policy");
}

/// The NTT-backed ops' worst requests.
fn ntt_requests(s: &mut u64) -> Vec<(&'static str, String)> {
    let mut v = vec![];
    for p in [P, NTT_P] {
        let (a, b) = (rand_poly(s, MUL_MAX_LEN, p), rand_poly(s, MUL_MAX_LEN, p));
        v.push(("nmod_poly_mul", format!(r#"{{"fn":"nmod_poly_mul","p":"{}","a":"{}","b":"{}"}}"#, p, csv(&a), csv(&b))));
        let (a, b) = (rand_poly(s, DIV_MAX_LEN, p), rand_poly(s, (1 << 14) + 1, p));
        v.push(("nmod_poly_divrem", format!(r#"{{"fn":"nmod_poly_divrem","p":"{}","a":"{}","b":"{}"}}"#, p, csv(&a), csv(&b))));
    }
    v
}

/// LIMIT-PR47-1: with the shared cache at each of its policy limits, every
/// NTT-backed op leaves (calls, tables, bytes) unchanged and stays within
/// its peak.  (Its own binary would be cleaner; here, after the peaks, the
/// counters are still exact: one test.)
fn ops_beside_full_cache() {
    let mut s = 0x9e3779b97f4a7c15u64;
    let reqs = ntt_requests(&mut s);
    for (state, fill) in [("count", fill_count as fn(&mut u64)), ("bytes", fill_bytes as fn(&mut u64))] {
        fill(&mut s);
        for (name, req) in &reqs {
            let before = stats();
            let (g, r) = growth(req);
            assert!(r.starts_with("{\"ok\":"), "{}", &r[..r.len().min(200)]);
            assert_eq!(stats(), before, "{} with the cache at its {} policy", name, state);
            assert!(req.len() + g <= peak_of(name), "{}: {} + {}", name, req.len(), g);
        }
    }
}

/// LIMIT-PR47-2: through the ABI (sb_alloc, sb_call), after a prior reply
/// larger than any nmod reply (20 ECH_MAX_ENTRIES bytes, about 3.2 MB:
/// an integer polynomial product of 8192 x 8192 coefficients of 100
/// digits, from another op): at the call's first allocation the old reply
/// is already freed, and the call's peak above the heap without it is
/// within the op's bound (the request excluded, already allocated).
// SAFETY (the ABI block below): `p` is a fresh `sb_alloc(req.len())` block, so
// copying `req.len()` bytes of the live `req` into it is in bounds; `sb_call`
// reads exactly those bytes, and `sb_free` returns the block with its length.
#[allow(unsafe_code)]
fn abi_frees_the_old_reply_first() {
    let mut s = 0x51u64;
    let abi = |req: &str| -> (usize, isize, isize, isize) {
        unsafe {
            let p = sagebrush_web::sb_alloc(req.len());
            std::ptr::copy_nonoverlapping(req.as_ptr(), p, req.len());
            let old = sagebrush_web::sb_reply_len();
            let base = live();
            // (the call's own maximum: it may free the old reply first and so stay below base)
            set_peak(isize::MIN);
            FIRST_LIVE.with(|f| f.set(0));
            FIRST_ARMED.with(|a| a.set(true));
            sagebrush_web::sb_call(p, req.len());
            FIRST_ARMED.with(|a| a.set(false));
            let peak = peak();
            sagebrush_web::sb_free(p, req.len());
            (old, base, FIRST_LIVE.with(Cell::get) - FIRST_SIZE.with(Cell::get), peak)
        }
    };
    // (a large prior reply: a product of hex coefficients, no leading zeros)
    let big: Vec<String> = (0..8192).map(|_| "1".to_string() + &(0..5).map(|_| format!("{:019}", rng(&mut s) % 10_000_000_000_000_000_000)).collect::<String>() + "12345").collect();
    let seed = format!(r#"{{"fn":"poly_mul","a":"{}","b":"{}"}}"#, big.join(","), big.join(","));
    drop(big);
    let m: Vec<Vec<u64>> = (0..400).map(|_| (0..401).map(|_| P - 1 - rng(&mut s) % (1 << 40)).collect()).collect();
    let ech = format!(
        r#"{{"fn":"nmod_echelon","p":"{}","rows":400,"cols":401,"m":"{}","reduced":true,"want_rows":true}}"#,
        P,
        m.iter().map(|r| csv(r)).collect::<Vec<_>>().join(";")
    );
    drop(m);
    let mut reqs: Vec<(&str, String)> = vec![("nmod_echelon", ech)];
    let (a, b) = (rand_poly(&mut s, GCD_MAX_LEN, P), rand_poly(&mut s, GCD_MAX_LEN, P));
    reqs.push(("nmod_poly_gcd", format!(r#"{{"fn":"nmod_poly_gcd","p":"{}","a":"{}","b":"{}"}}"#, P, csv(&a), csv(&b))));
    let (a, b) = (rand_poly(&mut s, DIV_MAX_LEN, P), rand_poly(&mut s, 59, P));
    reqs.push(("nmod_poly_divrem", format!(r#"{{"fn":"nmod_poly_divrem","p":"{}","a":"{}","b":"{}"}}"#, P, csv(&a), csv(&b))));
    reqs.extend(ntt_requests(&mut s));
    for (name, req) in &reqs {
        abi(&seed);
        let old = sagebrush_web::sb_reply_len();
        assert!(old > ENTRY_TEXT_BOUND, "a prior reply past every nmod reply: {} bytes", old);
        let (old2, base, first, peak) = abi(req);
        assert_eq!(old2, old);
        // (without the early free, the first allocation would see it live)
        assert!(first + old as isize <= base, "{}: the old reply ({} bytes) still live at the first allocation", name, old);
        // the call's peak above the heap at its first allocation (the old
        // reply freed, whatever its capacity)
        let g = (peak - first) as usize;
        eprintln!("{} via the ABI: old reply {} bytes, freed before the first allocation; then peak {} + request {} <= {}", name, old, g, req.len(), peak_of(name));
        assert!(req.len() + g <= peak_of(name), "{}", name);
    }
}

#[test]
fn seeded_states() {
    // (the counters are global: run after peaks_within_bounds, not beside it)
    let _guard = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
    abi_frees_the_old_reply_first();
    ops_beside_full_cache();
}

static SERIAL: std::sync::Mutex<()> = std::sync::Mutex::new(());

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
