//! The composition's memory: the peak it reserves on the ledger before
//! computing covers the live heap it reaches, by a counting allocator, and
//! stays within a small factor of it, so a composition that fits is not
//! refused.  One test (the counters are global).

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use sagebrush_arith::qpoly::{compose_reply, scan};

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

/// Hex rational tokens, constant term first: `len` coefficients of about
/// `bits` bits from a fixed generator, denominators `den` (1 for integers).
fn poly(len: usize, bits: u32, den: u64, seed: u64) -> String {
    let mut x = seed;
    let mut out = Vec::with_capacity(len);
    for i in 0..len {
        let mut digits = String::new();
        for _ in 0..bits.div_ceil(60).max(1) {
            x = x.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            digits.push_str(&format!("{:015x}", x >> 4));
        }
        let keep = (bits as usize).div_ceil(4).max(1);
        let mut c = digits[digits.len() - keep..].trim_start_matches('0').to_string();
        if c.is_empty() || i + 1 == len {
            c = format!("{}1", c);
        }
        let sign = if x & 1 == 1 { "-" } else { "" };
        out.push(if den == 1 { format!("{sign}{c}") } else { format!("{sign}{c}/{den:x}") });
    }
    out.join(",")
}

/// (reserved bytes for the composition, observed peak bytes). Every
/// reservation is requested before the heap outgrows the earlier ones, and
/// a request past `cap` bytes in all is refused, as the ledger would.
fn measure_capped(a: &str, b: &str, cap: u64) -> (Result<String, String>, u64, u64) {
    let (fa, fb) = (scan(a).unwrap(), scan(b).unwrap());
    let mut reserved = 0u64;
    let base = LIVE.load(Relaxed);
    PEAK.store(base, Relaxed);
    let reply = compose_reply(&fa, &fb, (a.len() + b.len()) as u64, |bytes| {
        let peak = (PEAK.load(Relaxed) - base) as u64;
        assert!(peak <= reserved, "the heap reached {peak} bytes before reserving past {reserved}");
        if reserved + bytes > cap {
            return Err("ledger cap".to_string());
        }
        reserved += bytes;
        Ok::<(), String>(())
    });
    let peak = (PEAK.load(Relaxed) - base) as u64;
    (reply, reserved, peak)
}

fn measure(a: &str, b: &str) -> (u64, u64) {
    let (reply, reserved, peak) = measure_capped(a, b, u64::MAX);
    assert!(reply.is_ok(), "{:?}", reply.err());
    drop(reply);
    (reserved, peak)
}

#[test]
fn composition_reserves_its_peak_within_a_small_factor() {
    // (deg f + 1, deg g + 1, coefficient bits, denominators)
    let shapes = [
        (129, 17, 63, 1),
        (1025, 5, 8, 1),
        (1025, 5, 63, 1),
        (513, 2, 20, 1),
        (257, 2, 600, 1),
        (65, 65, 20, 1),
        (129, 17, 20, 9),
        (300, 3, 30, 5),
        (33, 33, 63, 1),
        (2049, 3, 1, 1),
        (9, 300, 40, 3),
        (20001, 1, 1, 1),
        (4001, 2, 1, 1),
    ];
    for &(na, nb, bits, den) in &shapes {
        let a = poly(na, bits, den, 1 + na as u64);
        let b = poly(nb, bits, den, 7 + nb as u64);
        let (reserved, peak) = measure(&a, &b);
        println!("shape {na}x{nb} {bits} bits den {den}: reserved {reserved} peak {peak} ratio {:.2}", reserved as f64 / peak as f64);
        assert!(reserved >= peak, "{na}x{nb}: reserved {reserved} < peak {peak}");
        assert!(reserved <= 5 * peak, "{na}x{nb}: reserved {reserved} > 5 x peak {peak}");
    }
    // A very sparse outer polynomial, an affine inner one (x + c) and a
    // constant one: (outer, inner) as tokens.
    let sparse = format!("{}1", "0,".repeat(4000));
    let dense = poly(4097, 20, 1, 4098);
    let affine = poly(257, 20, 1, 258);
    let cases = [
        ("x^4000 o 1+x+x^2", sparse.clone(), "1,1,1".to_string()),
        ("x^4000 o 3-x", sparse, "3,-1".to_string()),
        ("4097 terms o x+1", dense.clone(), "1,1".to_string()),
        ("4097 terms o x+3", dense.clone(), "3,1".to_string()),
        ("4097 terms o 3", dense, "3".to_string()),
        ("257 terms o x+1", affine.clone(), "1,1".to_string()),
        ("257 terms o 5-x", affine.clone(), "5,-1".to_string()),
        ("257 terms o x/3+1/2", affine, "1/2,1/3".to_string()),
    ];
    for (name, a, b) in &cases {
        let (reserved, peak) = measure(a, b);
        println!("{name}: reserved {reserved} peak {peak} ratio {:.2}", reserved as f64 / peak as f64);
        assert!(reserved >= peak, "{name}: reserved {reserved} < peak {peak}");
        assert!(reserved <= 5 * peak, "{name}: reserved {reserved} > 5 x peak {peak}");
    }
    // A long inner polynomial under a small cap is refused before it is
    // cleared: 1 + x^2 composed with 1 + x + ... + x^131071, 1 MB.
    let long = vec!["1"; 131072].join(",");
    let (reply, reserved, peak) = measure_capped("1,0,1", &long, 1_000_000);
    assert_eq!(reply, Err("ledger cap".to_string()));
    assert!(peak <= reserved, "refused at {peak} bytes with {reserved} reserved");
}
