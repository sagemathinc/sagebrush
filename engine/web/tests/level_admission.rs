//! Level-sized requests are admitted before any level-sized allocation
//! (EN11c C1):
//! - dims with the trivial character needs no table of N entries;
//! - an explicit character's table is reserved first;
//! - rational_newforms reserves its cost model's peak bytes;
//! - estimate_newforms no longer allocates by the level.
//! The trivial fast path of dims agrees with the table path.  (A file of its
//! own: the ledger's fake rows are process-wide.)

use serde_json::Value;

fn call(req: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(req)).unwrap()
}

#[test]
fn level_sized_requests_are_admitted() {
    let held = sagebrush_web::sb_outstanding_bytes();

    // dims without chi: the trivial fast path equals the table path (chi =
    // the trivial character's own description, from `characters`)
    for n in [1u64, 2, 11, 12, 36, 37, 100, 196, 210, 243] {
        let chars = call(&format!(r#"{{"fn":"characters","n":{}}}"#, n));
        let triv = chars["ok"].as_array().unwrap().iter().find(|c| c["order"] == 1).unwrap()["chi"].clone();
        for k in [2, 3, 4, 6] {
            let fast = call(&format!(r#"{{"fn":"dims","n":{},"k":{}}}"#, n, k));
            let table = call(&format!(r#"{{"fn":"dims","n":{},"k":{},"chi":{}}}"#, n, k, triv));
            assert_eq!(fast, table, "N = {} k = {}", n, k);
        }
    }

    // the audit's level: dims answers from the factorization (it aborted the
    // process), and an explicit character is refused before its table
    let r = call(r#"{"fn":"dims","n":16493134047598}"#);
    assert!(r["ok"]["cusp"].as_u64().is_some(), "{}", r);
    let r = call(r#"{"fn":"dims","n":16493134047598,"chi":[1,[],[]]}"#);
    let e = r["error"].as_str().unwrap_or("");
    assert!(e.contains("character mod 16493134047598") && e.contains("refused"), "{}", r);

    // the largest prime below 2^64: factored at once (p * p no longer
    // overflows), so dims answers; rational_newforms' bound is capped before
    // its estimator runs
    let r = call(r#"{"fn":"dims","n":18446744073709551557}"#);
    assert_eq!(r["ok"]["cusp"].as_u64(), Some(1_537_228_672_809_129_296), "{}", r);
    // past 2^64 at a large weight: refused, not wrapped
    let r = call(r#"{"fn":"dims","n":18446744073709551557,"k":2147483646}"#);
    let e = r["error"].as_str().unwrap_or("");
    assert!(e.contains("passes 2^64"), "{}", r);
    let r = call(r#"{"fn":"dims","n":1099511627776,"k":1073741824}"#);
    let e = r["error"].as_str().unwrap_or("");
    assert!(e.contains("passes 2^64"), "{}", r);
    let r = call(r#"{"fn":"rational_newforms","n":11,"bound":1000000000000}"#);
    assert!(r["error"].as_str().unwrap_or("").contains("too large"), "{}", r);

    // estimate_newforms at the audit's level: no level-sized table
    let r = call(r#"{"fn":"estimate_newforms","n":1392623258}"#);
    assert!(r["ok"]["bytes"].as_f64().is_some(), "{}", r);

    // rational_newforms: refused at a small allowance before any work, then
    // answered (and released) with room
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(65536, 0, None)]));
    let r = call(r#"{"fn":"rational_newforms","n":11}"#);
    sagebrush_ledger::hooks::set_fake_rows(None);
    let e = r["error"].as_str().unwrap_or("");
    assert!(e.contains("rational_newforms") && e.contains("refused"), "{}", r);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "released after the refusal");
    sagebrush_ledger::hooks::set_fake_rows(Some(vec![(1 << 30, 0, None)]));
    let r = call(r#"{"fn":"rational_newforms","n":300000000}"#);
    let e = r["error"].as_str().unwrap_or("");
    assert!(e.contains("rational_newforms") && e.contains("refused"), "at 1 GiB, N = 3e8 is refused up front: {}", r);
    let r = call(r#"{"fn":"rational_newforms","n":11}"#);
    sagebrush_ledger::hooks::set_fake_rows(None);
    // (X0(11) has one newform)
    assert!(r["ok"].as_array().is_some_and(|a| a.len() == 1), "{}", r);
    assert_eq!(sagebrush_web::sb_outstanding_bytes(), held, "released once the reply is text");
}
