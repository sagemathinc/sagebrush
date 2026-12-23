//! The binary nmod_mat_mul's peak live memory, measured by a counting
//! allocator: within its reservation (bin_ops::mat_mul_reservation: the
//! decoded factors, the product's peak under the fixed fast-route allowance
//! and the reply) and at least its largest phase; the fast route's extra
//! words shown needed where it is taken; the route and the units the same
//! under two different ledger states (the choice reads no free memory); the
//! ledger's boundary at exactly the reservation, and a refusal allocating
//! nothing but the error reply.  The counters are per thread, so a
//! measurement sees only its own thread's allocations.

use sagebrush_arith::cost::{metered, Meter};
use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_mat::{product_peak, Mat};
use sagebrush_web::bin_ops::{call_bin, mat_mul_reply_len, mat_mul_reservation, mat_mul_wide_reply_len, mat_mul_wide_reservation, MAT_MUL_FAST_ALLOWANCE};
use sagebrush_wire as wire;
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
static A: Counting = Counting;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

const P63: u64 = 9223372036854775783;

fn u641(w: &[u64]) -> Vec<u8> {
    let mut v = Vec::new();
    wire::put_u641(&mut v, w);
    v
}

fn mat1(rows: usize, cols: usize, words: &[u64]) -> Vec<u8> {
    let mut m = b"MAT1".to_vec();
    m.extend_from_slice(&(rows as u32).to_le_bytes());
    m.extend_from_slice(&(cols as u32).to_le_bytes());
    m.extend(u641(words));
    m
}

fn req(p: u64, r: usize, k: usize, c: usize, a: &[u64], b: &[u64]) -> Vec<u8> {
    frame("nmod_mat_mul", &[u641(&[p]), mat1(r, k, a), mat1(k, c, b)])
}

fn frame(op: &str, args: &[Vec<u8>]) -> Vec<u8> {
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(op.len() as u32).to_le_bytes());
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for x in args {
        v.extend_from_slice(&(x.len() as u32).to_le_bytes());
        v.extend_from_slice(x);
    }
    v
}

/// (growth of live memory during the call, the reply included; the first
/// allocation's size; the reply)
fn measured(q: &[u8]) -> (usize, usize, Vec<u8>) {
    let base = live();
    set_peak(base);
    FIRST_SIZE.with(|f| f.set(0));
    FIRST_ARMED.with(|a| a.set(true));
    let out = call_bin(q);
    FIRST_ARMED.with(|a| a.set(false));
    ((peak() - base) as usize, FIRST_SIZE.with(Cell::get) as usize, out)
}

fn random(s: &mut u64, n: usize, p: u64) -> Vec<u64> {
    (0..n).map(|_| rng(s) % p).collect()
}

#[test]
fn the_product_allocates_within_its_reservation_and_reads_no_free_memory() {
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let mut s = 0x2545_f491_4f6c_dd1du64;
    // (one call first per kernel class: the phases' names are registered
    // once, and the tally's thread-local is made)
    for p in [101u64, P63] {
        let w = req(p, 2, 2, 2, &[1, 2, 3, 4], &[1, 0, 0, 1]);
        assert!(matches!(wire::parse_reply(&call_bin(&w)), Ok(Ok(_))));
    }
    let held = sagebrush_web::sb_outstanding_bytes();
    // (r, k, c, p): thin both ways, non-square, the u64 kernel (101, 65537)
    // and the u128 kernel (P63), classical and fast (400^3 at 65537, 140^3
    // at P63)
    let cases = [
        (1usize, 4096usize, 1usize, 101u64),
        (4096, 1, 4096, 101),
        (64, 64, 64, P63),
        (300, 500, 200, 65537),
        (200, 500, 300, P63),
        (400, 400, 400, 65537),
        (140, 140, 140, P63),
    ];
    for &(r, k, c, p) in &cases {
        let (a, b) = (random(&mut s, r * k, p), random(&mut s, k * c, p));
        let q = req(p, r, k, c, &a, &b);
        let (g, first, out) = measured(&q);
        assert!(matches!(wire::parse_reply(&out), Ok(Ok(_))), "{r}x{k}x{c}");
        let bound = mat_mul_reservation(r, k, c, p).unwrap() as usize;
        let reply = mat_mul_reply_len(r, c).unwrap();
        let lower = (8 * (r * k + k * c) + 8 * r * c).max(8 * r * c + reply).saturating_sub(4096);
        eprintln!("{r}x{k}x{c} p={p}: lower {lower} <= growth {g} <= reservation {bound}");
        assert_eq!(first, 8 * r * k, "{r}x{k}x{c}: the first allocation is A's decode");
        assert!(g <= bound, "{r}x{k}x{c} p={p}: growth {g} > reservation {bound}");
        assert!(g >= lower, "{r}x{k}x{c} p={p}: growth {g} < the largest phase {lower}");
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "{r}x{k}x{c}: the reservation is released");
        // where the fast route is taken, its extra words are needed: the
        // bound without them fails
        let (_, extra) = product_peak(r, k, c, &Modulus::new(p), MAT_MUL_FAST_ALLOWANCE).unwrap();
        if (r, p) == (400, 65537) || (r, p) == (140, P63) {
            assert!(extra > 0, "{r}^3 takes the fast route");
            assert!(g > bound - 8 * extra as usize, "{r}^3: the fast route's extra words are needed");
        }
    }

    // GF(2) packs A directly, even for a one-word tail. Check the
    // packed reservation independently on both kernels and a second tile.
    for (r, k, c) in [(7usize, 65usize, 3usize), (129, 131, 65), (257, 2048, 1025)] {
        let q = req(2, r, k, c, &random(&mut s, r * k, 2), &random(&mut s, k * c, 2));
        let (g, first, out) = measured(&q);
        assert!(matches!(wire::parse_reply(&out), Ok(Ok(_))));
        assert_eq!(first, 8 * r * k.div_ceil(64));
        let need = mat_mul_reservation(r, k, c, 2).unwrap();
        assert!(g as u64 <= need);
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
        let bytes = held as u64 + need;
        let exact = 4 * (sagebrush_ledger::FRAG_NUM * bytes).div_ceil(sagebrush_ledger::FRAG_DEN);
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact, 0, None)]));
        assert!(matches!(wire::parse_reply(&call_bin(&q)), Ok(Ok(_))));
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact - 4, 0, None)]));
        let (g, first, out) = measured(&q);
        assert_eq!(wire::parse_reply(&out).unwrap(), Err((wire::Code::Cap as u16, 0)));
        assert_eq!((g, first), (wire::ERROR_REPLY_MAX, "nmod_mat_mul".len()));
        sagebrush_ledger::hooks::set_fake_rows(None);
    }

    // the route reads no free memory: the same request under two different
    // ledger states (fake rows: plenty, and nearly full but still admitting)
    // gives the same reply and the same units, the fast route's (fewer than
    // the classical product's)
    let (r, k, c, p) = (400, 400, 400, 65537);
    let (a, b) = (random(&mut s, r * k, p), random(&mut s, k * c, p));
    let q = req(p, r, k, c, &a, &b);
    let need = mat_mul_reservation(r, k, c, p).unwrap();
    let o = held as u64;
    let (num, den) = (sagebrush_ledger::FRAG_NUM, sagebrush_ledger::FRAG_DEN);
    let exact = 4 * (num * (o + need)).div_ceil(den);
    let mut runs = vec![];
    for limit in [1u64 << 40, exact] {
        sagebrush_ledger::hooks::set_fake_rows(Some(vec![(limit, 0, None)]));
        let mut meter = Meter::accounting(u64::MAX);
        let out = metered(&mut meter, || call_bin(&q));
        assert!(matches!(wire::parse_reply(&out), Ok(Ok(_))), "admitted at limit {limit}");
        runs.push((out, meter.units()));
    }
    sagebrush_ledger::hooks::set_fake_rows(None);
    assert_eq!(runs[0], runs[1], "the same reply and units under both ledger states");
    let m = Modulus::new(p);
    let mut classical = Meter::accounting(u64::MAX);
    metered(&mut classical, || Mat { rows: r, cols: k, m, d: a.clone() }.mul_classical(&Mat { rows: k, cols: c, m, d: b.clone() }));
    assert!(runs[0].1.total() < classical.units().total(), "400^3 took the fast route");

    // the ledger's boundary at exactly the reservation, and a refusal one
    // unit short allocating nothing but the ledger's record and the error
    // reply
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact, 0, None)]));
    assert!(matches!(wire::parse_reply(&call_bin(&q)), Ok(Ok(_))), "admitted at exactly its reservation");
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact - 4, 0, None)]));
    let (g, first, out) = measured(&q);
    assert_eq!(wire::parse_reply(&out).unwrap(), Err((wire::Code::Cap as u16, 0)), "refused one unit short");
    assert_eq!((g, first), (wire::ERROR_REPLY_MAX, "nmod_mat_mul".len()));
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    sagebrush_ledger::hooks::set_fake_rows(None);
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);

    the_wide_product_allocates_within_its_reservation(&mut s, held);
}

/// nmod_mat_mul_wide likewise (called from the test above: the ledger's
/// state is the process's).
fn the_wide_product_allocates_within_its_reservation(s: &mut u64, held: f64) {
    let wide = |n: &[u64], r: usize, k: usize, c: usize, s: &mut u64| {
        let l = n.len();
        // (entries below n: the top word below n's)
        let mut m = |e: usize| -> Vec<u64> { (0..e * l).map(|i| if i % l == l - 1 { rng(s) % n[l - 1] } else { rng(s) }).collect() };
        let (a, b) = (m(r * k), m(k * c));
        frame("nmod_mat_mul_wide", &[u641(n), mat1(r, k * l, &a), mat1(k, c * l, &b)])
    };
    let mut p521 = [u64::MAX; 9];
    p521[8] = 0x1ff;
    let moduli: [&[u64]; 3] = [&[u64::MAX - 58], &[u64::MAX, (1 << 25) - 1], &p521];
    assert!(matches!(wire::parse_reply(&call_bin(&wide(moduli[1], 2, 2, 2, s))), Ok(Ok(_))));
    for n in moduli {
        let l = n.len();
        for (r, k, c) in [(1usize, 1usize, 1usize), (1, 4096, 1), (300, 1, 300), (64, 50, 70), (400, 390, 385)] {
            if r * l > 1000 {
                continue;
            }
            let q = wide(n, r, k, c, s);
            let (g, first, out) = measured(&q);
            assert!(matches!(wire::parse_reply(&out), Ok(Ok(_))), "{l} words {r}x{k}x{c}");
            let bound = mat_mul_wide_reservation(r, k, c, n).unwrap() as usize;
            let reply = mat_mul_wide_reply_len(r, c, l).unwrap();
            let lower = (8 * l * (r * k + k * c) + 8 * r * c).max(8 * l * r * c + reply);
            eprintln!("{l} words {r}x{k}x{c}: lower {lower} <= growth {g} <= reservation {bound}");
            assert_eq!(first, 8 * l * r * k, "the first allocation is A's decode");
            assert!(lower <= g && g <= bound, "{l} words {r}x{k}x{c}: {lower} <= {g} <= {bound}");
            assert!(bound <= 5 * g / 4 + 16384, "{l} words {r}x{k}x{c}: the reservation {bound} is loose over {g}");
            assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "the reservation is released");
        }
    }
    // the ledger's boundary, and a refusal that allocates nothing but the
    // ledger's record and the error reply
    let n = moduli[1];
    let q = wide(n, 40, 50, 60, s);
    let need = mat_mul_wide_reservation(40, 50, 60, n).unwrap();
    let (num, den) = (sagebrush_ledger::FRAG_NUM, sagebrush_ledger::FRAG_DEN);
    let exact = 4 * (num * (held as u64 + need)).div_ceil(den);
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact, 0, None)]));
    assert!(matches!(wire::parse_reply(&call_bin(&q)), Ok(Ok(_))), "admitted at exactly its reservation");
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(exact - 4, 0, None)]));
    let (g, first, out) = measured(&q);
    assert_eq!(wire::parse_reply(&out).unwrap(), Err((wire::Code::Cap as u16, 0)), "refused one unit short");
    assert_eq!((g, first), (wire::ERROR_REPLY_MAX, "nmod_mat_mul_wide".len()));
    sagebrush_ledger::hooks::set_fake_rows(None);
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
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
