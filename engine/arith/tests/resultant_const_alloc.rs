//! The resultant with a constant operand, c^e: the bytes the library admits
//! before the call (lib/_sage_poly.py: the larger of 5 times the result's
//! bound, for the result, its hex string and the reply, and
//! _resultant_pow_peak, mirrored here as `pow_peak`) cover the live heap the
//! engine's power reaches, by a counting allocator, and neither input is
//! copied.  One test (the counters are global).

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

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

use num_traits::{One, Zero};
use sagebrush_arith::zpoly::resultant;
use sagebrush_bigint::BigInt;

/// lib/_sage_poly.py's _resultant_pow_peak(c, e) for |c| of `cb` bits.
fn pow_peak(cb: u64, e: u64) -> u64 {
    if e == 0 {
        return 0;
    }
    let k = cb.div_ceil(64);
    let words = |j: u64| (j * cb).div_ceil(64);
    let (mut peak, mut j, mut cap) = (0, 1, k);
    let mut product = |la: u64, lb: u64| {
        let m = la + lb;
        let ntt = if la.min(lb) <= 128 { 0 } else { 64 * (m - 1).next_power_of_two() };
        (peak, cap) = (peak.max(8 * (k + cap + m) + ntt), m);
    };
    for i in (0..63 - e.leading_zeros()).rev() {
        product(words(j), words(j));
        j *= 2;
        if e >> i & 1 == 1 {
            product(words(j), k);
            j += 1;
        }
    }
    peak.max(8 * (k + 2 * cap + cap / 8 + 2))
}

/// (admitted bytes, observed peak bytes) of Res(c, x^e) and Res(x^e, c).
fn measure(c: &BigInt, e: usize) -> (u64, u64) {
    let mut x = vec![BigInt::zero(); e + 1];
    x[e] = BigInt::one();
    let one = [c.clone()];
    let mut seen = 0;
    for (a, b) in [(&one[..], &x[..]), (&x[..], &one[..])] {
        let base = LIVE.load(Relaxed);
        PEAK.store(base, Relaxed);
        let r = resultant(a, b);
        seen = seen.max((PEAK.load(Relaxed) - base) as u64);
        assert_eq!(r, num_traits::pow::pow(c.clone(), e));
    }
    let bound = c.bits() * e as u64 + 1;
    (pow_peak(c.bits(), e as u64).max(5 * bound / 8), seen)
}

#[test]
fn constant_resultant_admits_its_peak() {
    // (the library's own values, pinned in _resultant_pow_peak's doctest)
    assert_eq!(pow_peak(1025, 1024), 2_294_088);
    assert_eq!(pow_peak(2, 100000), 299_672);
    assert_eq!(pow_peak(100001, 1), 39_088);
    // (bits of c, e): the issue's three shapes, then both products, the
    // transform's padding on either side of a power of two, both signs
    let shapes = [
        (1025, 1024),
        (2, 100000),
        (100001, 1),
        (1, 100000),
        (64, 100),
        (64, 20000),
        (64, 50000),
        (333, 3001),
        (1000, 3000),
        (7, 300000),
        (8192, 16),
        (8193, 16),
        (262144, 8),
        (5, 1),
        (5, 2),
        (5, 3),
        (3, 0),
    ];
    for &(bits, e) in &shapes {
        for neg in [false, true] {
            let c: BigInt = (BigInt::one() << (bits - 1) as usize) + BigInt::from(bits as i64 % 7 * (bits > 3) as i64);
            let c = if neg { -c } else { c };
            let (admitted, peak) = measure(&c, e);
            println!("c of {bits} bits, x^{e}, neg {neg}: admitted {admitted} peak {peak} ratio {:.2}", peak as f64 / admitted as f64);
            assert!(peak <= admitted, "c of {bits} bits, x^{e}: peak {peak} > admitted {admitted}");
        }
    }
}
