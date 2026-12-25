//! The integer characteristic polynomial's memory: the bytes
//! `zmat::charpoly_reserved` reserves before reduction cover the live heap
//! it reaches from then on, by a counting allocator. This includes runs where
//! many wide primes succeed by the cyclic-vector route before one falls back
//! to Hessenberg, with every earlier residue still held. One test (the
//! counters are global).

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use sagebrush_arith::zmat::{charpoly, charpoly_reserved, ZMat};
use sagebrush_bigint::BigInt;

struct Counting;

static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

// SAFETY: every method forwards to `System` with the caller's own arguments,
// so System's GlobalAlloc contract carries over; the counting only updates
// atomics.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let p = System.alloc(l);
        if !p.is_null() {
            let live = LIVE.fetch_add(l.size(), Relaxed) + l.size();
            PEAK.fetch_max(live, Relaxed);
        }
        p
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l);
        LIVE.fetch_sub(l.size(), Relaxed);
    }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, new: usize) -> *mut u8 {
        let q = System.realloc(p, l, new);
        if !q.is_null() {
            // (the old and new blocks may coexist while copying)
            PEAK.fetch_max(LIVE.load(Relaxed) + new, Relaxed);
            if new >= l.size() {
                LIVE.fetch_add(new - l.size(), Relaxed);
            } else {
                LIVE.fetch_sub(l.size() - new, Relaxed);
            }
        }
        q
    }
}

#[global_allocator]
static COUNTING: Counting = Counting;

/// (bytes reserved, live-heap peak above the level at the reservation)
fn measure(a: &ZMat) -> (u64, u64) {
    let base = AtomicUsize::new(0);
    let reserved = AtomicUsize::new(0);
    let c = charpoly_reserved(a, |bytes| {
        let live = LIVE.load(Relaxed);
        base.store(live, Relaxed);
        PEAK.store(live, Relaxed);
        reserved.store(bytes as usize, Relaxed);
        Ok::<_, ()>(())
    })
    .unwrap();
    let peak = PEAK.load(Relaxed) - base.load(Relaxed);
    drop(c);
    (reserved.load(Relaxed) as u64, peak as u64)
}

fn zm(n: usize, f: impl Fn(usize, usize) -> i64) -> ZMat {
    ZMat { rows: n, cols: n, d: (0..n * n).map(|k| BigInt::from(f(k / n, k % n))).collect() }
}

#[test]
fn charpoly_reserves_its_peak() {
    // Wide primes: 2^41 on the diagonal, 1 below it, and one large entry,
    // so the bound needs over a hundred word primes. Most residues succeed
    // by the cyclic-vector route; the last falls back to Hessenberg while
    // all earlier residues are held.
    let n = 160;
    let wide = zm(n, |i, j| {
        if i == j {
            1 << 41
        } else if i == 1 && j == 0 {
            4611686018427383243
        } else if i == j + 1 {
            1
        } else {
            0
        }
    });
    // (Sage 10.10: (x - 2^41)^160; the constant term is 2^(41*160))
    let c = charpoly(&wide);
    assert_eq!(c.len(), n + 1);
    assert_eq!(c[0], BigInt::from(1) << (41 * n));
    let mut s = 0x9e3779b97f4a7c15u64;
    let mut rnd = move || {
        s ^= s << 13;
        s ^= s >> 7;
        s ^= s << 17;
        (s % 199) as i64 - 99
    };
    let random: Vec<i64> = (0..60 * 60).map(|_| rnd()).collect();
    let narrow = zm(60, |i, j| random[i * 60 + j]);
    let sparse = zm(120, |i, j| if (i * 7 + j * 3) % 11 == 0 { (i as i64 % 5) - 2 } else { 0 });
    for (name, a) in [("wide 160", &wide), ("narrow random 60", &narrow), ("sparse 120", &sparse)] {
        let (reserved, peak) = measure(a);
        println!("{name}: reserved {reserved} peak {peak} ratio {:.2}", reserved as f64 / peak.max(1) as f64);
        assert!(reserved >= peak, "{name}: reserved {reserved} < peak {peak}");
    }
}
