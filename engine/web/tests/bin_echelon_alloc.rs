//! The binary nmod_echelon's peak live memory, measured by a counting
//! allocator: within its reservation (bin_ops::echelon_reservation, a
//! conservative sum) and at least its largest phase (the decoded matrix and
//! the pivots, with the elimination's accumulators or the reply, which never
//! coexist); each killed term of the sum shown necessary at a named shape;
//! the ledger's boundary at exactly the reservation; a refusal allocates
//! nothing but the error reply.  The counters are per thread, so a
//! measurement sees only its own thread's allocations.

use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_mat::Mat;
use sagebrush_web::bin_ops::{call_bin, echelon_reply_len, echelon_reservation};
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
const W: usize = std::mem::size_of::<usize>();

fn u641(w: &[u64]) -> Vec<u8> {
    let mut v = Vec::new();
    wire::put_u641(&mut v, w);
    v
}

fn req(p: u64, rows: usize, cols: usize, words: &[u64], flags: u64) -> Vec<u8> {
    frame("nmod_echelon", p, rows, cols, words, flags)
}

fn frame(op: &str, p: u64, rows: usize, cols: usize, words: &[u64], flags: u64) -> Vec<u8> {
    let mut m = b"MAT1".to_vec();
    m.extend_from_slice(&(rows as u32).to_le_bytes());
    m.extend_from_slice(&(cols as u32).to_le_bytes());
    m.extend(u641(words));
    let args = [u641(&[p]), m, u641(&[flags])];
    let mut v = wire::MAGIC.to_vec();
    v.extend_from_slice(&(op.len() as u32).to_le_bytes());
    v.extend_from_slice(op.as_bytes());
    v.extend_from_slice(&(args.len() as u32).to_le_bytes());
    for a in &args {
        v.extend_from_slice(&(a.len() as u32).to_le_bytes());
        v.extend_from_slice(a);
    }
    v
}

/// (growth of live memory during the call, the reply included; the first
/// allocation's size; the reply)
fn measured(r: &[u8]) -> (usize, usize, Vec<u8>) {
    let base = live();
    set_peak(base);
    FIRST_SIZE.with(|f| f.set(0));
    FIRST_ARMED.with(|a| a.set(true));
    let out = call_bin(r);
    FIRST_ARMED.with(|a| a.set(false));
    ((peak() - base) as usize, FIRST_SIZE.with(Cell::get) as usize, out)
}

fn pivots_of(r: &[u8]) -> usize {
    let ps = wire::parse_reply(r).unwrap().unwrap();
    wire::u641(wire::Arg { bytes: ps[0], offset: 0 }).unwrap().count
}

#[test]
fn the_echelon_allocates_within_its_reservation_and_at_least_its_largest_phase() {
    sagebrush_web::sb_set_memory_total((1u64 << 34) as f64, 0, 0);
    let mut s = 0x9e37_79b9_7f4a_7c15u64;
    // (one call first: the phases' names are registered once, the first
    // time each is entered, and the tally's thread-local is made)
    let warm = req(101, 2, 2, &[1, 2, 3, 4], 3);
    assert!(matches!(wire::parse_reply(&call_bin(&warm)), Ok(Ok(_))));
    let warm = req(9223372036854775783, 2, 2, &[1, 2, 3, 4], 3);
    assert!(matches!(wire::parse_reply(&call_bin(&warm)), Ok(Ok(_))));
    let held = sagebrush_web::sb_outstanding_bytes();
    // (rows, cols, p, want_rows): skinny both ways, square, wide and tall,
    // the u64-sum route (101) and the u128 route with its partial sums (P63)
    let cases = [
        (1usize, 4096usize, 101u64, true),
        (1, 4096, 101, false),
        (4096, 1, 101, true),
        (4096, 1, P63, false),
        (64, 64, 101, true),
        (64, 64, 101, false),
        (64, 64, P63, true),
        (300, 500, 101, false),
        (500, 300, P63, true),
        (1024, 1024, 101, false),
    ];
    for &(r, c, p, rows) in &cases {
        let w: Vec<u64> = (0..r * c).map(|_| rng(&mut s) % p).collect();
        let q = req(p, r, c, &w, if rows { 3 } else { 1 });
        let (g, first, out) = measured(&q);
        assert!(matches!(wire::parse_reply(&out), Ok(Ok(_))), "{r}x{c}");
        let bound = echelon_reservation(r, c, rows).unwrap() as usize;
        let k = pivots_of(&out);
        let reply = echelon_reply_len(r, c, k, rows).unwrap();
        let e = r * c;
        let lower = (8 * e + W * r.min(c) + (24 * c).max(reply)).saturating_sub(4096);
        eprintln!("{r}x{c} p={p} rows={rows}: lower {lower} <= growth {g} <= reservation {bound}");
        assert_eq!(first, 8 * e, "{r}x{c}: the first allocation is the decode");
        assert!(g <= bound, "{r}x{c} p={p}: growth {g} > reservation {bound}");
        assert!(g >= lower, "{r}x{c} p={p}: growth {g} < the largest phase {lower}");
        assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "{r}x{c}: the reservation is released");
        // the killed omitted-term mutants: without the term, the bound
        // fails at its named shape
        let without = |term: usize| bound - term;
        match (r, c, rows) {
            (64, 64, false) if p == 101 => assert!(g > without(8 * e), "8E is needed at 64x64"),
            (1, 4096, true) => assert!(g > without(32 * c), "32c is needed at 1x4096"),
            (64, 64, true) if p == 101 => {
                let full = echelon_reply_len(r, c, r.min(c), true).unwrap();
                assert!(g > without(full), "P is needed at 64x64 with rows")
            }
            _ => {}
        }
    }

    // the pivots: one allocation of exactly min(r, c) (the first of the
    // elimination's), in both routes
    for &(r, c) in &[(5usize, 9usize), (9, 5), (1, 4096), (700, 700)] {
        let mut a = Mat { rows: r, cols: c, m: Modulus::new(101), d: (0..r * c).map(|_| rng(&mut s) % 101).collect() };
        FIRST_SIZE.with(|f| f.set(0));
        FIRST_ARMED.with(|a| a.set(true));
        let _ = a.echelon(true, true);
        FIRST_ARMED.with(|a| a.set(false));
        assert_eq!(FIRST_SIZE.with(Cell::get) as usize, W * r.min(c), "{r}x{c}: the pivots' capacity");
    }

    // the ledger's boundary at exactly the reservation: one fake row of
    // usage 0 (natively the rows measure the process, so a live figure
    // can't give an exact boundary), admitting x iff
    // FRAG_NUM (outstanding + x) <= FRAG_DEN (limit / 4)
    let (r, c) = (40, 60);
    let w: Vec<u64> = (0..r * c).map(|_| rng(&mut s) % 101).collect();
    let q = req(101, r, c, &w, 3);
    let need = echelon_reservation(r, c, true).unwrap();
    let o = held as u64;
    let (num, den) = (sagebrush_ledger::FRAG_NUM, sagebrush_ledger::FRAG_DEN);
    let at = 4 * (num * (o + need)).div_ceil(den);
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(at, 0, None)]));
    assert!(matches!(wire::parse_reply(&call_bin(&q)), Ok(Ok(_))), "admitted at exactly its reservation");
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(at - 4, 0, None)]));
    let (g, first, out) = measured(&q);
    assert_eq!(wire::parse_reply(&out).unwrap(), Err((wire::Code::Cap as u16, 0)), "refused one unit short");
    // (the first allocation is the ledger's refusal record, which names
    // the op, freed before the error reply: never the decode)
    assert_eq!((g, first), (wire::ERROR_REPLY_MAX, "nmod_echelon".len()));
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    // A packed request at the exact no-table bound. The first attempt
    // at a table must give way to ordinary packed elimination.
    let (r, c) = (256, 129);
    let data: Vec<u64> = (0..r * 3).map(|i| rng(&mut s) & if i % 3 == 2 { 1 } else { !0 }).collect();
    let q = frame("gf2_reduce", c as u64, r, 3, &data, 3);
    let need = 8 * (data.len() + 2 * c) + echelon_reply_len(r, 3, c, true).unwrap() + 4096;
    let at = 4 * (num * (o + need as u64)).div_ceil(den);
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(at, 0, None)]));
    let (growth, _, slow) = measured(&q);
    assert!(matches!(wire::parse_reply(&slow), Ok(Ok(_))));
    assert!(growth <= need);
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(at - 4, 0, None)]));
    let (_, first, refused) = measured(&q);
    assert_eq!(wire::parse_reply(&refused).unwrap(), Err((wire::Code::Cap as u16, 0)));
    assert_eq!(first, "gf2_reduce".len());
    sagebrush_ledger::hooks::set_fake_rows(None);
    assert_eq!(call_bin(&q), slow);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held);
    let mut invalid = data.clone();
    invalid[2] |= 2;
    let bad = frame("gf2_reduce", c as u64, r, 3, &invalid, 3);
    assert_eq!(wire::parse_reply(&call_bin(&bad)).unwrap().unwrap_err().0, wire::Code::Domain as u16);
    let plain = sagebrush_arith::gf2_mat::Mat::from_words(r, c, data.clone()).unwrap().unpack();
    for flags in 0..4 {
        let compact = frame("gf2_echelon", c as u64, r, 3, &data, flags);
        assert_eq!(call_bin(&compact), call_bin(&req(2, r, c, &plain, flags)));
    }
    // Returning rows over GF(2): the packed matrix is freed before the reply,
    // so both forms of the request stay within the same reservation.
    for (r, c) in [(1usize, 4096usize), (4096, 1), (100_000, 1), (500, 300), (700, 700)] {
        let stride = c.div_ceil(64);
        let bits: Vec<u64> = (0..r * c).map(|_| rng(&mut s) & 1).collect();
        let mut packed = vec![0u64; r * stride];
        for (i, &b) in bits.iter().enumerate() {
            packed[i / c * stride + i % c / 64] |= b << (i % c % 64);
        }
        let bound = echelon_reservation(r, c, true).unwrap() as usize;
        for flags in [2, 3] {
            let (g, _, plain) = measured(&req(2, r, c, &bits, flags));
            assert!(g <= bound, "nmod_echelon {r}x{c} p=2: growth {g} > reservation {bound}");
            let (g, _, compact) = measured(&frame("gf2_echelon", c as u64, r, stride, &packed, flags));
            assert!(g <= bound, "gf2_echelon {r}x{c}: growth {g} > reservation {bound}");
            assert_eq!(plain, compact);
        }
    }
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
