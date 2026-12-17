//! The wasm ledger and allocator over native System, with committed pages
//! held at their high-water mark. One test owns the global cache and heap.

#![cfg(not(target_arch = "wasm32"))]

use sagebrush_bigint::ntt::{cache_stats, conv_prime};
use sagebrush_ledger::{self as ledger, hooks, live, live_estimate, outstanding_bytes, Total, TotalStatus};
use sagebrush_web::{call, json_tree_bound};

#[global_allocator]
static ALLOC: live::LiveAllocator = live::LiveAllocator;

fn observed(bytes: u64) -> Total {
    Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }
}

fn fill() {
    let a = vec![1; 1 << 16];
    assert_eq!(conv_prime(&a, &a, 0)[a.len() - 1], a.len() as u64);
    assert_eq!(cache_stats().2, 4 << 20);
}

#[test]
fn reuse_evict_and_refuse() {
    hooks::set_fake_committed(Some(640 << 20));
    ledger::set_instance_total(Some(observed(1 << 32)));
    let req = format!(r#"{{"fn":"poly_divexact","a":"{}1","b":"1","wire":"csv"}}"#, "1,".repeat(1 << 17));
    let before = live_estimate();
    let reply = call(&req);
    assert!(reply.starts_with(r#"{"ok":"1,1,"#), "{}", &reply[..reply.len().min(300)]);
    let held = live_estimate();
    let len = reply.len() as u64;
    drop(reply);
    let freed = live_estimate();
    eprintln!("committed {}, live before {before}, with reply {held}, freed {freed}", 640 << 20);
    assert!(held >= freed + len && freed < 1 << 20);
    drop(req);

    // Sage 10.10: (1 + 2*x + x^2) // (1 + x) = 1 + x.
    let small = r#"{"fn":"poly_divexact","a":"1,2,1","b":"1,1","wire":"csv"}"#;
    let exact = r#"{"ok":"1,1"}"#;
    assert_eq!(call(small), exact);
    fill();
    assert_eq!(call(small), exact);
    assert_eq!(cache_stats().1, 1, "no eviction without pressure");
    ledger::set_total(Some(observed(16 << 20)));
    assert!(live_estimate() > 4 << 20);
    assert_eq!(call(small), exact, "the parse fits after eviction");
    assert_eq!(cache_stats().1, 0);
    assert_eq!(outstanding_bytes(), 0);

    // The same retry for a non-parse reservation, including grow.
    ledger::set_total(None);
    let mut r = ledger::reserve("first", 1024).unwrap();
    fill();
    ledger::set_total(Some(observed(16 << 20)));
    r.grow("second", 1024).unwrap();
    assert_eq!((cache_stats().1, outstanding_bytes()), (0, 2048));
    drop(r);

    // The input fits, its tree does not. Only the typed refusal is
    // allocated, no size-dependent parser or operation storage.
    let denied = format!(r#"{{"fn":"poly_divexact","a":[{}1],"b":"1"}}"#, "1,".repeat(600_000));
    let base = live_estimate();
    live::reset_peak();
    let reply = call(&denied);
    let peak = live::reset_peak() + ledger::PAGE - base;
    assert!(peak < 16 * 1024);
    let value: serde_json::Value = serde_json::from_str(&reply).unwrap();
    let m = &value["memory"];
    assert_eq!(m["what"], "a JSON request's parsed form");
    assert_eq!(m["row"], "shared");
    assert_eq!(m["need"], json_tree_bound(&denied));
    assert!(json_tree_bound(&denied) > 16 << 20);
    assert_eq!(m["outstanding"], 0);
    assert_eq!(outstanding_bytes(), 0);
    drop((value, reply));
    assert_eq!(live_estimate(), base);
    eprintln!("refusal peak {peak} bytes");
    drop(denied);

    // Page grants can reclaim too, but a new page (unlike a reused
    // block) must still fit above the committed high-water mark.
    hooks::set_fake_committed(Some(8 << 20));
    fill();
    let growth = ledger::reserve_growth("block", 100).unwrap();
    assert_eq!((cache_stats().1, growth.granted()), (0, 2 * ledger::PAGE));
    drop(growth);
    hooks::set_fake_committed(Some((16 << 20) - ledger::PAGE));
    assert_eq!(ledger::reserve_growth("block", 100).unwrap().granted(), ledger::PAGE);

    // A large host and no explicit instance row cannot lift wasm32.
    ledger::set_total(Some(observed(1 << 40)));
    ledger::set_instance_total(None);
    hooks::set_fake_committed(Some((1 << 32) - ledger::PAGE));
    assert_eq!(ledger::reserve_growth("block", 100).unwrap().granted(), ledger::PAGE);
    let bytes = (1 << 32) - live_estimate() + 1;
    assert!(matches!(ledger::reserve("past wasm32", bytes), Err(ledger::EngineError::Memory(r))
        if r.row == "instance" && r.total == 1 << 32 && r.need == bytes));
    assert_eq!(outstanding_bytes(), 0);
}
