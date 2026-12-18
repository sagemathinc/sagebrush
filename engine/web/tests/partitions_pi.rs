// partitions_p's per-thread pi: kept after a call as one ledger resident
// charged at least the bytes it holds, reused (no pi computed) by a later
// call that needs no more bits, replaced by a longer one, and never in the
// way of a call under a tight total.  (A test binary of its own: the
// ledger's total is process-wide; one test, so this thread's pi and the
// residents are this test's alone.)
use sagebrush_arith::partitions_hrr as hrr;
use sagebrush_ledger::{resident_bytes, set_total, Total, TotalStatus};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

struct Counting;

thread_local! {
    // (as series_alloc's: per thread, const-initialized, signed)
    static LIVE: Cell<isize> = const { Cell::new(0) };
    static PEAK: Cell<isize> = const { Cell::new(0) };
}

fn count(grow: isize, transient: isize) {
    let _ = LIVE.try_with(|live| {
        let now = live.get();
        if grow > 0 || transient > 0 {
            let _ = PEAK.try_with(|peak| peak.set(peak.get().max(now + grow.max(0) + transient)));
        }
        live.set(now + grow);
    });
}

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
            let (old, new) = (l.size() as isize, new as isize);
            count(new - old, old.min(new));
        }
        q
    }
}

#[global_allocator]
static ALLOC: Counting = Counting;

fn total(bytes: u64) {
    set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

/// Whether p(n) answered, the reply's head (for messages), and the call's
/// (peak growth, live bytes it left behind once its reply is dropped).
/// The bigint transform-table caches are emptied before and after the call:
/// their tables are reclaimable scratch, not the call's kept pi, and a
/// product routed through the NTT leaves them allocated (#16004: 405,264
/// bytes of tables counted as left by p(3e9) once medium products went
/// through the NTT).
fn p(n: u64) -> (bool, String, isize, isize) {
    sagebrush_bigint::clear_transform_caches();
    let base = LIVE.with(Cell::get);
    PEAK.with(|p| p.set(base));
    let r = sagebrush_web::call(&format!(r#"{{"fn": "partitions_p", "n": {n}}}"#));
    let peak = PEAK.with(Cell::get);
    let ok = r.starts_with(r#"{"ok":""#);
    let mut head = [0u8; 160];
    let len = r.len().min(head.len());
    head[..len].copy_from_slice(&r.as_bytes()[..len]);
    drop(r);
    sagebrush_bigint::clear_transform_caches();
    let live = LIVE.with(Cell::get);
    (ok, String::from_utf8_lossy(&head[..len]).into_owned(), peak - base, live - base)
}

#[test]
fn partitions_keeps_reuses_and_charges_its_pi() {
    total(1 << 40);
    let r0 = resident_bytes();
    let c0 = hrr::pi_computations();
    // the first call computes pi and keeps it: one resident, at least pi's bytes
    let n1 = 1_000_000_000u64;
    let (ok, r, _, left) = p(n1);
    assert!(ok, "{r}");
    assert!(hrr::pi_computations() > c0);
    let held = resident_bytes() - r0;
    assert!(held >= hrr::pi_precision(n1).unwrap() / 8, "the resident is below pi's bits: {held}");
    assert!(left > 0);
    // a smaller n reuses it: no pi computed, the resident and live bytes unchanged,
    // and its own peak within its own reservation
    for n in [100u64, 400, 10_000, 1_000_000] {
        let c = hrr::pi_computations();
        let (ok, r, grew, left) = p(n);
        assert!(ok, "n={n}: {r}");
        assert_eq!(hrr::pi_computations(), c, "n={n}: computed pi with a cached one");
        assert_eq!(resident_bytes() - r0, held, "n={n}");
        assert_eq!(left, 0, "n={n}: left {left} bytes");
        // (its reservation: its peak and one copy of the kept pi, the resident's bytes)
        assert!(grew as u64 <= hrr::peak_bytes(n).unwrap() + held, "n={n}: grew {grew} > its reservation");
        // and the kept pi is copied once, not twice (a small call's own peak is
        // under 5 KB, the kept pi's one copy under its charge, held)
        assert!(grew as u64 <= held + 12288, "n={n}: grew {grew}, more than one copy of the kept pi ({held})");
    }
    // a larger n replaces it: one resident, the new pi's, which grows by at
    // least what the call left allocated (its pi less the old one: the first
    // call's own count also holds the process's one-time setup)
    let n2 = 3_000_000_000u64;
    let (ok, r, _, left2) = p(n2);
    assert!(ok, "{r}");
    let held2 = resident_bytes() - r0;
    assert!(left2 > 0 && held2 >= held + left2 as u64, "the resident grew {} bytes, the call left {left2}", held2 - held);
    // a small cached pi never blocks a call: find the least total that admits
    // p(400) on a fresh thread (no pi kept), then on another fresh thread p(100)
    // (which keeps its small pi) and p(400) under that same total
    let fresh = |t: u64, ns: &'static [u64]| {
        std::thread::spawn(move || {
            total(t);
            let ok = ns.iter().all(|&n| p(n).0);
            total(1 << 40);
            ok
        })
        .join()
        .unwrap()
    };
    let (mut lo, mut hi) = (1u64, 1u64 << 30);
    assert!(fresh(hi, &[400]));
    while lo < hi {
        let mid = lo + (hi - lo) / 2;
        if fresh(mid, &[400]) {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    assert!(!fresh(lo - 1, &[400]), "the least total is {lo}");
    assert!(fresh(lo, &[100, 400, 400]), "p(400) refused after p(100) under the total that admits it alone ({lo})");
}
