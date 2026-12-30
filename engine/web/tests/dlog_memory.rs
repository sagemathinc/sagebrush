// When the memory ledger rejects gsieve's reservation, the "dlog" op returns
// a {"memory": ...} reply instead of falling back to Pollard's rho. When the
// reservation succeeds, it returns {"ok": ...}. (Separate test binary: the
// ledger total is process-wide.)
use sagebrush_ledger::{set_total, Total, TotalStatus};
use serde_json::{json, Value};

fn total(bytes: u64) {
    set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

#[test]
fn a_refused_index_calculus_is_the_memory_reply() {
    // p = 2 q + 1 of 65 bits (splits in Q(sqrt(-7)), D = -7): 4^123456789012345 mod p
    let (p, q) = ("18446744073709554719", "9223372036854777359");
    let h = "10348178809132784384";
    let req = json!({"fn": "dlog", "h": h, "g": "4", "p": p, "q": q}).to_string();
    total(1 << 40);
    let ok: Value = serde_json::from_str(&sagebrush_web::call(&req)).unwrap();
    assert_eq!(ok["ok"], json!("123456789012345"), "{}", ok);

    total(1 << 16);
    let r: Value = serde_json::from_str(&sagebrush_web::call(&req)).unwrap();
    assert_eq!(r["memory"]["what"], "the index calculus for a discrete logarithm", "{}", r);
    assert!(r.get("ok").is_none() && r.get("error").is_none(), "{}", r);

    // the next call starts clean: a malformed request returns {"error": ...}, not {"memory": ...}
    let e: Value = serde_json::from_str(&sagebrush_web::call(r#"{"fn": "dlog"}"#)).unwrap();
    assert!(e.get("error").is_some() && e.get("memory").is_none(), "{}", e);

    total(1 << 40);
}
