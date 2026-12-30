//! A growing call's memory (series_ops::Loan) in the memory ledger: what it
//! has allocated stays in the engine's share, beside what it may still
//! allocate, and in the room once; and nothing of it is left however the call
//! ends.  One test (the ledger's counts, its fake rows and the allocator's
//! counter are process-wide).

use sagebrush_interrupt::hooks as stop;
use sagebrush_ledger::hooks::set_fake_rows;
use sagebrush_ledger::{outstanding_bytes, reserve, resident_bytes, room_for, Operation};
use sagebrush_web::series_ops::loan;
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

struct Failing;

/// Fail the allocation of at least LARGE bytes that brings this to 0 (0: none).
static FAIL: AtomicUsize = AtomicUsize::new(0);
const LARGE: usize = 1 << 20;

fn fails(size: usize) -> bool {
    size >= LARGE && FAIL.load(Relaxed) > 0 && FAIL.fetch_sub(1, Relaxed) == 1
}

// SAFETY: every method forwards to `System` with the caller's own arguments
// or returns null, which GlobalAlloc allows; the counting only updates an
// atomic.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Failing {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if fails(l.size()) {
            return std::ptr::null_mut();
        }
        System.alloc(l)
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l);
    }
}

#[global_allocator]
static FAILING: Failing = Failing;

const GB: u64 = 1_000_000_000;
/// (its share, a quarter of it over 21/8, is 2 GB)
const FIGURE: u64 = 21 * GB;
const SHARE: u64 = 2 * GB;

fn row(used: u64, available: Option<u64>) {
    set_fake_rows(Some(vec![(FIGURE, used, available)]));
}

fn counts() -> (u64, u64) {
    (resident_bytes(), outstanding_bytes())
}

#[test]
fn a_loans_bytes_are_counted_while_it_lives() {
    // the room measured (native) and not (WebAssembly's row, whose usage
    // holds what is allocated): the allocated part counts once in each
    for available in [Some(20 * GB), None] {
        let row = move |used: u64| row(used, available.map(|a| a - used));
        row(0);
        assert!(reserve("one call", SHARE).is_ok());
        assert!(reserve("one call", SHARE + 1).is_err());
        let l = loan("a growing call").unwrap();
        assert_eq!(l.lend(GB, 0), Some(GB + GB / 4), "a quarter more: {available:?}");
        assert_eq!(counts(), (0, GB + GB / 4));
        row(GB);
        // (a quarter more is past the share: exactly what it needs, and
        // nothing of the first try left)
        assert_eq!(l.lend(SHARE, GB), Some(SHARE), "{available:?}");
        assert_eq!(counts(), (GB, GB), "{available:?}");
        assert_eq!(l.lend(SHARE + 1, GB), None, "refused where one call of that size is: {available:?}");
        assert_eq!(counts(), (GB, GB), "what it has is still counted: {available:?}");
        drop(l);
        assert_eq!(counts(), (0, 0), "{available:?}");

        // two calls on their own chains: each has the other's allocated
        // bytes, and those it may still allocate, against it
        row(0);
        let first = loan("a growing call").unwrap();
        assert!(first.lend(GB / 2, 0).is_some());
        row(GB / 2);
        assert_eq!(first.lend(GB, GB / 2), Some(GB + GB / 4));
        let (left, over) = std::thread::spawn(move || {
            let op = Operation::enter();
            let l = loan("another").unwrap();
            // (0.75 GB is left: of it 0.25 allocated, then the rest)
            assert!(l.lend(GB / 4, 0).is_some());
            row(3 * GB / 4);
            let left = l.lend(3 * GB / 4, GB / 4);
            let over = l.lend(3 * GB / 4 + 1, GB / 4);
            drop(l);
            assert!(op.finish().is_ok());
            (left, over)
        })
        .join()
        .unwrap();
        assert_eq!((left, over), (Some(3 * GB / 4), None), "{available:?}");
        assert_eq!(counts(), (GB / 2, 3 * GB / 4), "the first's own: {available:?}");
        drop(first);
        assert_eq!(counts(), (0, 0));
    }

    // the room falls between two requests: the first one's bytes stay counted
    row(0, Some(2 * GB));
    let l = loan("a growing call").unwrap();
    let first = l.lend(GB, 0).unwrap();
    row(0, Some(300_000_000));
    assert_eq!(l.lend(first + 1, 0), None);
    assert_eq!(counts(), (0, first));
    drop(l);
    assert_eq!(counts(), (0, 0));

    // the room holds what is still to be allocated, all of itself
    let room = room_for(3 * GB / 4);
    row(20 * GB, Some(3 * GB / 4));
    let l = loan("a growing call").unwrap();
    assert_eq!(l.lend(GB + room, GB), Some(GB + room));
    assert_eq!(l.lend(GB + room + 1, GB), None);
    drop(l);
    assert_eq!(counts(), (0, 0));

    // however a call ends, nothing of its loan is left
    let ones = vec!["1"; 480_000].join(",");
    let req = format!("{{\"fn\":\"zpoly_divrem\",\"a\":\"{ones}\",\"b\":\"{ones}\"}}");
    let call = || {
        stop::reset();
        let r = sagebrush_interrupt::catch(|| sagebrush_web::call(&req));
        sagebrush_interrupt::clear();
        r
    };
    set_fake_rows(Some(vec![(1 << 50, 0, None)]));
    let _ = call(); // (what a first call keeps for later ones)
    let base = counts();
    assert!(call().unwrap().starts_with("{\"ok\""));
    assert_eq!(counts(), base, "after an answer");
    let polls = stop::total();
    for at in [1, polls / 2, polls] {
        stop::reset();
        stop::arm_at(at);
        let r = sagebrush_interrupt::catch(|| sagebrush_web::call(&req));
        stop::reset();
        sagebrush_interrupt::clear();
        assert!(r.is_err(), "stopped at check {at} of {polls}");
        assert_eq!(counts(), base, "after a Stop at check {at} of {polls}");
    }
    let mut n = 0;
    loop {
        FAIL.store(n + 1, Relaxed);
        let r = call();
        if FAIL.swap(0, Relaxed) > 0 {
            break;
        }
        assert!(r.unwrap().contains("memory"), "large buffer {n}");
        assert_eq!(counts(), base, "after large buffer {n} could not be allocated");
        n += 1;
    }
    assert!(n >= 3, "only {n} large buffers");
    // (enough for the request's parse, too little for the division)
    let mut refused = 0;
    for mb in (64..=2048).step_by(64) {
        set_fake_rows(Some(vec![(mb << 20, 0, None)]));
        match call().unwrap() {
            r if r.starts_with("{\"ok\"") => {}
            r => {
                refused += r.contains("this division of polynomials") as usize;
                assert!(r.contains("memory"), "{mb} MiB: {r:.300}");
            }
        }
        assert_eq!(counts(), base, "after a refusal under {mb} MiB");
    }
    assert!(refused > 0, "no total refused the division's own memory");
    set_fake_rows(None);
}
