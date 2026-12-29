//! The integer gcd ops when an allocation of the arithmetic's is refused, as the native engine's allocator refuses it
//! (engine/node/src/spare.rs): the big-integer library's panic is the call's Stop when the call was asked to stop,
//! and stays the panic it was when it wasn't.  And the text of a list of primes: refused, the memory reply.  The
//! next call works.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;

/// The least block of this thread's that is refused, once (0: none), of words or of bytes, and whether the refusal asks for a Stop.
struct Refusing;

thread_local! {
    static FROM: Cell<usize> = const { Cell::new(0) };
    static ALIGN: Cell<usize> = const { Cell::new(8) };
    static ASKS: Cell<bool> = const { Cell::new(false) };
}

#[global_allocator]
static ALLOCATOR: Refusing = Refusing;

#[allow(unsafe_code)]
// SAFETY: System's own blocks and contracts, passed on; a refusal allocates nothing.
unsafe impl GlobalAlloc for Refusing {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        let from = FROM.try_with(Cell::get).unwrap_or(0);
        if from != 0 && l.size() >= from && l.align() == ALIGN.try_with(Cell::get).unwrap_or(8) {
            let _ = FROM.try_with(|c| c.set(0));
            if ASKS.try_with(Cell::get).unwrap_or(false) {
                sagebrush_interrupt::request();
            }
            return std::ptr::null_mut();
        }
        System.alloc(l)
    }

    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        System.dealloc(p, l)
    }
}

/// (a Stop is asked of the process: one test at a time)
static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[test]
fn a_refused_block_of_the_gcds_is_a_stop_when_one_was_asked_for() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let status = sagebrush_ledger::TotalStatus::Observed;
    sagebrush_ledger::set_total(Some(sagebrush_ledger::Total { bytes: 1 << 40, status, joint: false, uncertified: false }));
    let digits = |d: &str| d.to_string() + &"123456789abcdef0".repeat(4096);
    for f in ["zz_gcd", "zz_xgcd", "zz_invmod"] {
        let req = format!(r#"{{"fn": "{}", "a": "{}", "{}": "{}"}}"#, f, digits("6"), if f == "zz_invmod" { "m" } else { "b" }, digits("5"));
        let whole = sagebrush_web::call(&req);
        assert!(whole.starts_with(r#"{"ok""#), "{}", &whole[..whole.len().min(200)]);
        for asks in [true, false] {
            // (blocks of words: the text's own are of bytes)
            ASKS.with(|c| c.set(asks));
            FROM.with(|c| c.set(16 << 10));
            let end = std::panic::catch_unwind(|| sagebrush_web::call(&req)).expect_err("the refusal ends the call");
            assert_eq!(FROM.with(|c| c.replace(0)), 0, "a block was refused");
            sagebrush_interrupt::clear();
            assert_eq!(end.is::<sagebrush_interrupt::Interrupted>(), asks, "{}", f);
            assert_eq!(end.downcast_ref::<&str>() == Some(&"out of memory"), !asks, "{}", f);
            assert_eq!(sagebrush_web::call(&req), whole, "{}: the next call", f);
        }
    }
}

#[test]
fn a_refused_text_of_primes_is_the_memory_reply() {
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    let status = sagebrush_ledger::TotalStatus::Observed;
    sagebrush_ledger::set_total(Some(sagebrush_ledger::Total { bytes: 1 << 40, status, joint: false, uncertified: false }));
    // (three segments of the sieve: the text grows twice)
    let req = r#"{"fn": "primes", "start": 0, "stop": 10000000}"#;
    let whole = sagebrush_web::call(req);
    assert!(whole.starts_with(r#"{"ok":[2,3,5,"#) && whole.ends_with(",9999991]}"), "{}", &whole[..40]);
    ALIGN.with(|c| c.set(1));
    for from in [1 << 20, 3 << 20, 5 << 20] {
        FROM.with(|c| c.set(from));
        let r = sagebrush_web::call(req);
        assert_eq!(FROM.with(|c| c.replace(0)), 0, "a block was refused");
        assert!(r.starts_with(r#"{"memory":"#) && r.contains("a list of primes"), "{}", &r[..r.len().min(300)]);
        assert!(sagebrush_web::call(req) == whole, "the next call");
    }
}
