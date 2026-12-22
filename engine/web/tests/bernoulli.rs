// The "bernoulli" op: B_n in lowest terms in hexadecimal, from the shared
// table (engine/bigint exact.rs); the table's making admitted (refused, the
// typed "memory" reply, never an error text or a result, and the old table
// stays); the table, once made, held by one registered resident, replaced
// (not added to) when a longer table is made.  (A test binary of its own: the
// ledger's total is process-wide; one test, so the thread's table and the
// residents are this test's alone.)
use sagebrush_bigint::exact::{table_bytes, table_len};
use sagebrush_ledger::{resident_bytes, set_total, Total, TotalStatus};
use serde_json::{json, Value};

fn total(bytes: u64) {
    set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

fn call(req: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(req)).unwrap()
}

fn b(n: u64) -> Value {
    call(&format!(r#"{{"fn": "bernoulli", "n": {}}}"#, n))
}

#[test]
fn bernoulli_answers_admits_and_holds_its_table() {
    total(1 << 40);
    // (call runs the op on this thread: the table and the residents are this thread's)
    let r0 = resident_bytes();
    let want = [(0, "1", "1"), (1, "-1", "2"), (2, "1", "6"), (3, "0", "1"), (4, "-1", "1e"), (12, "-2b3", "aaa")];
    for (n, num, den) in want {
        let r = b(n);
        assert_eq!(r["ok"], json!({"num": num, "den": den}), "B_{}: {}", n, r);
    }
    // B_100's denominator, 33330
    assert_eq!(b(100)["ok"]["den"], json!(format!("{:x}", 33330)));
    let len = table_len();
    assert!(len > 100);
    let held = resident_bytes() - r0;
    assert!(held > 0 && held <= table_bytes(len - 1).unwrap(), "the resident holds the table: {} bytes", held);
    // inside the table: nothing made, the resident unchanged
    b(50);
    assert_eq!(resident_bytes() - r0, held);
    // a longer table replaces the resident (the new one's bound, not the sum)
    b(2 * len as u64 + 10);
    let len2 = table_len();
    assert_eq!(resident_bytes() - r0, table_bytes(len2 - 1).unwrap(), "one resident, the new table's");
    // refused: the typed memory reply, the table and its resident unchanged
    total(16 << 20);
    let r = b(20000);
    assert_eq!(r["memory"]["what"], "bernoulli", "{}", r);
    assert!(r.get("ok").is_none() && r.get("error").is_none(), "{}", r);
    assert_eq!(table_len(), len2);
    assert_eq!(resident_bytes() - r0, table_bytes(len2 - 1).unwrap());
    // a huge n is refused before anything is made (its bound is O(1), not a sum
    // over n/2 terms: with the sum, this call would hang until the test's timeout)
    let r = b(1_000_000_000);
    assert_eq!(r["memory"]["what"], "bernoulli", "{}", r);
    // and inside the table, still answered under that total
    assert!(b(len2 as u64 - 2).get("ok").is_some());
    total(1 << 40);
    // an odd n past 1 is 0 at once, however large, under any total
    total(16 << 20);
    assert_eq!(b(1_000_000_001)["ok"], json!({"num": "0", "den": "1"}));
    total(1 << 40);
    // a bad n is an error, not a memory reply
    let e = call(r#"{"fn": "bernoulli", "n": -2}"#);
    assert!(e.get("error").is_some() && e.get("memory").is_none(), "{}", e);
}
