//! The JSON dispatcher's "dlog" op: returns the logarithm as a decimal string
//! (via prefix scan, Pollard's rho, or index calculus) and reports invalid
//! arguments as {"error": ...}.
use serde_json::{json, Value};

fn call(req: Value) -> Value {
    serde_json::from_str(&sagebrush_web::call(&req.to_string())).unwrap()
}

#[test]
fn logarithms_as_decimal_strings() {
    // 2 has order 11 modulo 23 (the scan)
    assert_eq!(call(json!({"fn": "dlog", "h": "9", "g": "2", "p": "23", "q": "11"}))["ok"], json!("5"));
    assert_eq!(call(json!({"fn": "dlog", "h": 9, "g": 2, "p": 23, "q": 11}))["ok"], json!("5"));
    assert_eq!(call(json!({"fn": "dlog", "h": "1", "g": "2", "p": "23", "q": "11"}))["ok"], json!("0"));
    // h and g modulo p: -14 = 32 = 9 and 25 = 2
    assert_eq!(call(json!({"fn": "dlog", "h": "-14", "g": "2", "p": "23", "q": "11"}))["ok"], json!("5"));
    assert_eq!(call(json!({"fn": "dlog", "h": "32", "g": "25", "p": "23", "q": "11"}))["ok"], json!("5"));
    // p = 2 q + 1 with q = 1000000000061 (rho): 4^987654321 = 649007966595
    let (p, q) = ("2000000000123", "1000000000061");
    assert_eq!(call(json!({"fn": "dlog", "h": "649007966595", "g": "4", "p": p, "q": q}))["ok"], json!("987654321"));
    // p = 2 q + 1 with q = 2^100 + 955 (102 bits, index calculus): 4^987654321098765432109876543210
    let (p, q) = ("2535301200456458802993406412663", "1267650600228229401496703206331");
    assert_eq!(call(json!({"fn": "dlog", "h": "1179170018879111496081297642313", "g": "4", "p": p, "q": q}))["ok"], json!("987654321098765432109876543210"));
    // and a small logarithm, among the powers tried first
    assert_eq!(call(json!({"fn": "dlog", "h": "1048576", "g": "4", "p": p, "q": q}))["ok"], json!("10"));
    // p = 2 q + 1 with q = 2^220 + 11347 (222 bits, past index calculus and rho): a small logarithm
    let (p2, q2) = ("3369993333393829974333376885877453834204643052817571560137951303847", "1684996666696914987166688442938726917102321526408785780068975651923");
    assert_eq!(call(json!({"fn": "dlog", "h": "1048576", "g": "4", "p": p2, "q": q2}))["ok"], json!("10"));
    // the parser rejects an argument that is neither a string nor a small integer
    assert!(call(json!({"fn": "dlog", "h": "9", "g": "2", "p": "23", "q": 1.5})).get("error").is_some());
}

#[test]
fn invalid_inputs_return_errors() {
    for (req, what) in [
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "25", "q": "11"}), "p must be an odd prime"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "24", "q": "11"}), "p must be an odd prime"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "23", "q": "12"}), "q must be a prime below p"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "23", "q": "29"}), "q must be a prime below p"),
        (json!({"fn": "dlog", "h": "9", "g": "5", "p": "23", "q": "11"}), "g must have order q"),
        (json!({"fn": "dlog", "h": "9", "g": "1", "p": "23", "q": "11"}), "g must have order q"),
        (json!({"fn": "dlog", "h": "5", "g": "2", "p": "23", "q": "11"}), "h is not a power of g"),
        (json!({"fn": "dlog", "h": "0", "g": "2", "p": "23", "q": "11"}), "h is not a power of g"),
        (json!({"fn": "dlog", "h": "-9", "g": "2", "p": "23", "q": "11"}), "h is not a power of g"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "-23", "q": "11"}), "p must be an odd prime"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "23", "q": "-11"}), "q must be a prime below p"),
        (json!({"fn": "dlog", "h": "9", "g": "2", "p": "23"}), "missing integer argument"),
    ] {
        let r = call(req.clone());
        assert!(r.get("ok").is_none() && r["error"].as_str().is_some_and(|e| e.contains(what)), "{}: {}", req, r);
    }
}
