// The integer gcd ops (zz_gcd, zz_xgcd, zz_invmod): hexadecimal in and out,
// the checked results, and the call's reservation refused as the typed
// "memory" reply, never an error text or a result.  (A test binary of its
// own: the ledger's total is process-wide.)
use sagebrush_bigint::BigInt;
use sagebrush_ledger::{set_total, Total, TotalStatus};
use serde_json::Value;

/// The ledger's total is process-wide and a binary's tests run in
/// parallel: each test holds this lock throughout.
static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn total(bytes: u64) {
    set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

fn call(req: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(req)).unwrap()
}

fn hx(x: &BigInt) -> String {
    x.to_str_radix(16)
}

fn big(v: &Value) -> BigInt {
    BigInt::parse_bytes(v.as_str().unwrap().as_bytes(), 16).unwrap()
}

/// An odd pseudo-random integer of exactly `bits` bits.
fn rand(bits: usize, s: &mut u64) -> BigInt {
    let mut v: Vec<u8> = (0..bits.div_ceil(8))
        .map(|_| {
            *s ^= *s << 13;
            *s ^= *s >> 7;
            *s ^= *s << 17;
            *s as u8
        })
        .collect();
    let (top, last) = ((bits - 1) % 8, v.len() - 1);
    v[last] &= ((1u16 << (top + 1)) - 1) as u8;
    v[last] |= 1 << top;
    v[0] |= 1;
    BigInt::from_bytes_le(sagebrush_bigint::Sign::Plus, &v)
}

#[test]
fn gcd_ops_answer_in_hexadecimal() {
    let _l = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    total(1 << 40);
    let r = call(r#"{"fn": "zz_xgcd", "a": "f0", "b": "2e"}"#);
    assert_eq!(r["ok"], serde_json::json!({"g": "2", "s": "-9", "t": "2f"}), "{}", r);
    let r = call(r#"{"fn": "zz_gcd", "a": "-f0", "b": "2e"}"#);
    assert_eq!(r["ok"], serde_json::json!({"g": "2"}), "{}", r);
    let r = call(r#"{"fn": "zz_invmod", "a": "3", "m": "7"}"#);
    assert_eq!(r["ok"], serde_json::json!({"inv": "5"}), "{}", r);
    let r = call(r#"{"fn": "zz_invmod", "a": "-3", "m": "7"}"#);
    assert_eq!(r["ok"], serde_json::json!({"inv": "2"}), "{}", r);
    let r = call(r#"{"fn": "zz_invmod", "a": "2", "m": "4"}"#);
    assert_eq!(r["ok"], serde_json::json!({"inv": null}), "{}", r);
    for bad in [
        r#"{"fn": "zz_invmod", "a": "2", "m": "0"}"#,
        r#"{"fn": "zz_invmod", "a": "2", "m": "-7"}"#,
        r#"{"fn": "zz_gcd", "a": "12", "b": "xyz"}"#,
        r#"{"fn": "zz_gcd", "a": "12"}"#,
        r#"{"fn": "zz_xgcd", "a": 12, "b": "1"}"#,
    ] {
        let e = call(bad);
        assert!(e.get("error").is_some() && e.get("memory").is_none() && e.get("ok").is_none(), "{}: {}", bad, e);
    }
}

#[test]
fn large_operands_take_the_half_gcd_and_check() {
    let _l = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    total(1 << 40);
    let mut s = 0x7a67_6364u64;
    // 2^18 bits and up: the half-gcd's sizes
    for bits in [1usize << 18, (1 << 19) + 77] {
        let g0 = rand(1000, &mut s);
        let (a, b) = (&rand(bits, &mut s) * &g0, &rand(bits - 5, &mut s) * &g0);
        let r = call(&format!(r#"{{"fn": "zz_xgcd", "a": "{}", "b": "-{}"}}"#, hx(&a), hx(&b)));
        let o = &r["ok"];
        let (g, x, y) = (big(&o["g"]), big(&o["s"]), big(&o["t"]));
        let nb = BigInt::from(0u32) - &b;
        assert_eq!(&(&x * &a) + &(&y * &nb), g, "s a + t b = g at {} bits", bits);
        assert_eq!(sagebrush_bigint::gcd(&a, &b), g);
        assert!(g >= g0 && (&g % &g0) == BigInt::from(0u32));
        let r = call(&format!(r#"{{"fn": "zz_gcd", "a": "{}", "b": "{}"}}"#, hx(&a), hx(&b)));
        assert_eq!(big(&r["ok"]["g"]), g);
        let m = rand(bits, &mut s);
        let a1 = rand(bits - 3, &mut s);
        let r = call(&format!(r#"{{"fn": "zz_invmod", "a": "{}", "m": "{}"}}"#, hx(&a1), hx(&m)));
        match &r["ok"]["inv"] {
            Value::Null => assert!(sagebrush_bigint::gcd(&a1, &m) != BigInt::from(1u32)),
            v => assert_eq!(&(&big(v) * &a1) % &m, BigInt::from(1u32)),
        }
    }
}

#[test]
fn a_refused_reservation_is_the_memory_reply() {
    let _l = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut s = 0x6d656d6fu64;
    let (a, b) = (rand(1 << 20, &mut s), rand(1 << 20, &mut s));
    for f in ["zz_gcd", "zz_xgcd", "zz_invmod"] {
        let k = if f == "zz_invmod" { "m" } else { "b" };
        let req = format!(r#"{{"fn": "{}", "a": "{}", "{}": "{}"}}"#, f, hx(&a), k, hx(&b));
        // a total whose allowance (a quarter) admits the request's parse
        // (about 0.5 MB) but not the call (over 16 MiB at 2^20 bits)
        total(16 << 20);
        let r = call(&req);
        assert_eq!(r["memory"]["what"], f, "{}", r);
        assert!(r["memory"]["need"].as_u64().unwrap() > 16 << 20, "{}", r);
        assert!(r.get("ok").is_none() && r.get("error").is_none(), "{}", r);
        // admitted, the answer
        total(1 << 40);
        let r = call(&req);
        assert!(r.get("ok").is_some(), "{}: {}", f, r);
    }
    // nothing stays reserved once a call has returned (its reservation is
    // held until the reply's text is written, then released)
    total(1 << 40);
    let r = call(&format!(r#"{{"fn": "zz_gcd", "a": "{}", "b": "{}"}}"#, hx(&a), hx(&a)));
    assert!(r.get("ok").is_some(), "{}", r);
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0, "a reservation outlived the call");
    total(16 << 20);
    let r = call(&format!(r#"{{"fn": "zz_xgcd", "a": "{}", "b": "{}"}}"#, hx(&a), hx(&b)));
    assert!(r.get("memory").is_some(), "{}", r);
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0, "a refused call left a reservation");
    total(1 << 40);
    // the next call starts clean: an error is an error again
    let e = call(r#"{"fn": "zz_gcd", "a": "12"}"#);
    assert!(e.get("error").is_some() && e.get("memory").is_none(), "{}", e);
}
