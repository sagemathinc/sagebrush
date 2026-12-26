//! The polynomial ops whose memory is lent ([`Lender`]), against a counting
//! allocator: what the lender is told is allocated is what is, whatever is
//! allocated past [`UNASKED`] was asked for, and a buffer that can't be
//! allocated is told to the lender, never an abort.  One test (the counters
//! are global).

use sagebrush_arith::ledger::{Lender, Lent, REFUSED, UNASKED};
use sagebrush_arith::{pdivrem, peval, qpoly};
use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::{Cell, RefCell};
use std::rc::Rc;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

struct Counting;

static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);
/// Fail the allocation of at least LARGE bytes that brings this to 0 (0: none).
static FAIL: AtomicUsize = AtomicUsize::new(0);
const LARGE: usize = 1 << 20;

fn fails(size: usize) -> bool {
    size >= LARGE && FAIL.load(Relaxed) > 0 && FAIL.fetch_sub(1, Relaxed) == 1
}

// SAFETY: every method forwards to `System` with the caller's own arguments
// or returns null, which GlobalAlloc allows; the counting only updates
// atomics.
#[allow(unsafe_code)]
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        if fails(l.size()) {
            return std::ptr::null_mut();
        }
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
}

#[global_allocator]
static COUNTING: Counting = Counting;

/// Lends what is asked and a quarter more; what it was asked, the bytes allocated then, and
/// whether it was told of a failure.
#[derive(Default)]
struct Book {
    base: usize,
    asked: RefCell<Vec<(u64, u64, u64)>>,
    failed: Cell<bool>,
}

impl Lender for Book {
    fn lend(&self, need: u64, live: u64) -> Option<u64> {
        let real = LIVE.load(Relaxed).saturating_sub(self.base) as u64;
        self.asked.borrow_mut().push((need, live, real));
        Some(need + need / 4)
    }
    fn failed(&self, _bytes: u64) {
        self.failed.set(true);
    }
}

fn run(op: &str, a: &str, b: &str, lender: Lent) -> Result<String, String> {
    let r = (a.len() + b.len()) as u64;
    let fa = qpoly::scan_any(a).unwrap();
    match op {
        "clear" => qpoly::clear_reply_lent(&fa, r, &qpoly::NO_CAPS, lender),
        "eval" => peval::reply_lent(&fa, &qpoly::scan_any(b).unwrap(), r, &qpoly::NO_CAPS, lender),
        "divrem over Q" => pdivrem::reply_q_lent(&fa, &qpoly::scan_any(b).unwrap(), r, &qpoly::NO_CAPS, lender),
        "divrem over Z" => pdivrem::reply_z_lent(&qpoly::scan_ints_any(a).unwrap(), &qpoly::scan_ints_any(b).unwrap(), r, &qpoly::NO_CAPS, lender),
        "compose" => qpoly::compose_reply(&fa, &qpoly::scan_any(b).unwrap(), r, |_| Ok(())),
        "mul" => qpoly::reply_reserved(&fa, &qpoly::scan_any(b).unwrap(), r, &qpoly::NO_CAPS, |_| Ok(())),
        _ => unreachable!(),
    }
}

/// A call, its lender, and the most it allocated at once.
fn booked(op: &str, a: &str, b: &str) -> (Result<String, String>, Rc<Book>, usize) {
    let base = LIVE.load(Relaxed);
    let book = Rc::new(Book { base, ..Book::default() });
    PEAK.store(base, Relaxed);
    let r = run(op, a, b, Some(Rc::<Book>::clone(&book)));
    (r, book, PEAK.load(Relaxed) - base)
}

#[test]
fn lent_memory_is_what_is_allocated() {
    // each large buffer in turn can't be allocated: the refusal, told to the
    // lender (a composition's and a product's caller types it by its text;
    // past their denominators they compute on big integers)
    let zeros = |n| "0".repeat(n);
    let halves = format!("1/1{},1", zeros(3_000_000));
    let long = format!("1{},1/3", zeros(3_000_000));
    for (op, a, b, most) in [
        ("clear", &long, "", usize::MAX),
        ("clear", &halves, "", usize::MAX),
        ("eval", &halves, "2", usize::MAX),
        ("divrem over Q", &halves, "2,1", usize::MAX),
        ("divrem over Z", &format!("1{},1,1", zeros(9_000_000)), "2,1", usize::MAX),
        ("compose", &halves, "2", 4),
        ("mul", &halves, "2", 4),
    ] {
        let base = LIVE.load(Relaxed);
        let mut n = 0;
        while n < most {
            FAIL.store(n + 1, Relaxed);
            let book = Rc::new(Book { base, ..Book::default() });
            let r = run(op, a, b, Some(Rc::<Book>::clone(&book)));
            let done = FAIL.swap(0, Relaxed) > 0;
            if done {
                assert!(r.is_ok(), "{op}: {:.200}", r.unwrap_err());
                break;
            }
            assert_eq!(r.err().as_deref(), Some(REFUSED), "{op}, large buffer {n}");
            assert!(book.failed.get() || most == 4, "{op}, large buffer {n}: told to the lender");
            drop(book);
            // (but for the few bytes a first call keeps)
            assert!(LIVE.load(Relaxed) < base + 4096, "{op}, large buffer {n}: all freed");
            n += 1;
        }
        eprintln!("{op}: {n} large buffers");
        assert!(n >= 3, "{op}: only {n} large buffers");
    }

    // more than UNASKED is asked for, with what is allocated then: the
    // divisor and the window of a division, an lcm kept in a longer buffer
    let ones = |n| vec!["1"; n].join(",");
    let f = ones(480_000);
    let unlike = format!("1{}{}", zeros(16_500_000), ",1/ffffffffffffffff".repeat(250_000));
    for (op, a, b) in [("divrem over Z", &f, &f[..]), ("divrem over Q", &f, &f), ("eval", &unlike, "1"), ("clear", &unlike, "")] {
        let (r, book, peak) = booked(op, a, b);
        assert!(r.is_ok(), "{op}");
        let asked = book.asked.borrow();
        eprintln!("{op}: peak {peak}, asked {asked:?}");
        assert!(peak as u64 <= UNASKED || !asked.is_empty(), "{op}: {peak} bytes and nothing asked");
        for &(need, live, real) in asked.iter() {
            assert!(live <= real + 4096 && real <= live + live / 8 + (1 << 20), "{op}: {need} asked with {live} said to be allocated, {real} really");
        }
    }

    // a dividend of lower degree is its own remainder: nothing is asked for
    // the divisor it never uses
    let b = format!("1/1{}{},1", zeros(262_144), ",0".repeat(8191));
    let (r, book, peak) = booked("divrem over Q", "1", &b);
    assert_eq!(r.as_deref(), Ok("{\"ok\":{\"q\":\"\",\"r\":\"1\"}}"));
    assert!(book.asked.borrow().is_empty() && peak < 4 << 20, "{peak} bytes, asked {:?}", book.asked.borrow());
}
