//! The other operations on polynomials over Z and Q past the caps they once
//! had (a request of 2^24 bytes, a coefficient of 2^23 digits, 2^28 word
//! operations, 64 MiB, #25247): each exact against a closed form, by the
//! memory there is, the refusal the ledger's typed reply, and Stop heard.
//!
//! One test (the ledger's total and Stop are the process's).

use sagebrush_arith::qpoly;
use sagebrush_bigint::BigInt;
use sagebrush_ledger::{hooks as ledger_hooks, Total, TotalStatus};
use serde_json::Value;

const C: i128 = 0xf123_4567_89ab_cdef;
/// More than 2^24 bytes of coefficients k C.
const N: i128 = 1_000_000;

fn total(bytes: u64) {
    sagebrush_ledger::set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

fn request(f: &str, a: &str, b: &str) -> String {
    if f == "qpoly_clear" {
        return format!(r#"{{"fn":"{}","a":"{}"}}"#, f, a);
    }
    format!(r#"{{"fn":"{}","a":"{}","b":"{}"}}"#, f, a, b)
}

fn call(f: &str, a: &str, b: &str) -> Value {
    let r = serde_json::from_str(&sagebrush_web::call(&request(f, a, b))).unwrap();
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0, "{}: what was reserved is released", f);
    r
}

fn hex(x: i128) -> String {
    format!("{}{:x}", if x < 0 { "-" } else { "" }, x.unsigned_abs())
}

/// The tokens f(0), ..., f(n - 1).
fn list(n: i128, f: impl Fn(i128) -> i128) -> String {
    (0..n).map(|k| hex(f(k))).collect::<Vec<_>>().join(",")
}

#[test]
fn operations_past_the_old_caps() {
    total(64 << 30);
    let a = list(N, |k| k * C);
    assert!(a.len() > 1 << 24);
    let is = |f: &str, b: &str, want: &str| {
        let t = std::time::Instant::now();
        let r = call(f, &a, b);
        eprintln!("{}: {:?}", f, t.elapsed());
        assert!(r["ok"].as_str() == Some(want), "{}: {:.300}", f, r.to_string());
    };
    is("qpoly_scale", "-3", &list(N, |k| -3 * k * C));
    is("qpoly_add", &list(N, |k| 5 - k), &list(N, |k| k * C + 5 - k));
    is("qpoly_sub", &list(N, |k| (k - 1) * C), &list(N, |_| C));
    is("qpoly_derivative", "1", &list(N - 1, |k| (k + 1) * (k + 1) * C));
    is("zpoly_fdiv", &hex(-C), &list(N, |k| -k));
    is("qpoly_eval", "1", &hex(C * (N * (N - 1) / 2)));
    is("poly_compose", "1", &hex(C * (N * (N - 1) / 2)));
    let r = call("qpoly_integral", &list(N, |k| (k + 1) * C), "1/2");
    assert!(r["ok"].as_str() == Some(&format!("1/2,{}", list(N, |_| C))), "qpoly_integral: {:.300}", r.to_string());
    let thirds = a.replace(',', "/3,") + "/3";
    let r = call("qpoly_clear", &thirds, "");
    assert!(r["ok"]["d"] == "3" && r["ok"]["c"].as_str() == Some(&a), "qpoly_clear: {:.300}", r.to_string());
    // (x + 1) q + 7 for q = sum k C x^k; over Q divided by (x + 1)/2
    let times = list(N + 1, |k| if k == 0 { 7 } else { (2 * k - 1) * C - if k == N { N * C } else { 0 } });
    let r = call("zpoly_divrem", &times, "1,1");
    assert!(r["ok"]["q"].as_str() == Some(&a) && r["ok"]["r"] == "7", "zpoly_divrem: {:.300}", r.to_string());
    let r = call("qpoly_divrem", &times, "1/2,1/2");
    assert!(r["ok"]["q"].as_str() == Some(&list(N, |k| 2 * k * C)) && r["ok"]["r"] == "7", "qpoly_divrem: {:.300}", r.to_string());

    // one coefficient of 72 million bits
    let long = format!("1{}", "0".repeat(18_000_000));
    let r = call("qpoly_scale", &long, "2");
    assert!(r["ok"].as_str() == Some(&format!("2{}", &long[1..])), "one long coefficient");

    // more than 2^28 word operations: sum x^k, k < n, at 1/3 is (3^n - 1) / (2 3^(n - 1))
    let n = 150_000usize;
    let ones = vec!["1"; n].join(",");
    let p = BigInt::from(3).pow(n as u32 - 1);
    let h = (&p * BigInt::from(3) - BigInt::from(1)) / BigInt::from(2);
    let r = call("qpoly_eval", &ones, "1/3");
    assert!(r["ok"].as_str() == Some(&format!("{}/{}", h.to_str_radix(16), p.to_str_radix(16))), "a long value");

    // Stop in that evaluation, a much longer one: heard, and the next call works
    let req = request("qpoly_eval", &vec!["1"; 20 * n].join(","), "1/3");
    let stopper = std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(600));
        sagebrush_interrupt::request();
    });
    let t = std::time::Instant::now();
    assert!(sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err(), "stopped");
    assert!(t.elapsed().as_secs_f64() < 5.0, "Stop took {:?}", t.elapsed());
    stopper.join().unwrap();
    sagebrush_interrupt::clear();
    assert_eq!(sagebrush_ledger::outstanding_bytes(), 0, "a Stop releases what was reserved");
    assert_eq!(call("qpoly_eval", "1,1", "1/2")["ok"], "3/2");

    // the memory decides: with less of it, the ledger's typed refusal of
    // 2.5 million coefficients, and small calls still work (none of the
    // process's own memory counted, so that the request's text fits)
    let a = vec!["1"; 2_500_000].join(",");
    ledger_hooks::set_fake_usage(Some((0, None)));
    total(700 << 20);
    for (f, a, b, what) in [
        ("qpoly_scale", &a, "2", "this multiple of a polynomial"),
        ("qpoly_add", &a, &a[..], "this sum of polynomials"),
        ("qpoly_sub", &a, "1", "this difference of polynomials"),
        ("qpoly_derivative", &a, "1", "this derivative of a polynomial"),
        ("qpoly_integral", &a, "1", "this integral of a polynomial"),
        ("zpoly_fdiv", &a, "3", "this floor division of a polynomial"),
        ("zpoly_divrem", &a, "1,1", "this division of polynomials"),
        ("qpoly_divrem", &a, "1/2,1/2", "this division of polynomials"),
    ] {
        let t = std::time::Instant::now();
        let r = call(f, a, b);
        eprintln!("{}: refused in {:?}", f, t.elapsed());
        assert_eq!(r["memory"]["what"], what, "{}: {:.300}", f, r.to_string());
        assert!(call(f, "2,3", "1").get("ok").is_some(), "{}", f);
    }

    // a phase before the word ledger (the lcm of the denominators) is asked
    // for at its closed form, before it runs
    let den = format!("1/3{}", "0".repeat(16_000_000));
    for (f, b, what) in [
        ("qpoly_mul", "1,1", "this product of polynomials"),
        ("qpoly_clear", "", "clearing a polynomial's denominators"),
        ("qpoly_eval", "1/2", "this value of a polynomial"),
        ("qpoly_divrem", "1", "this division of polynomials"),
    ] {
        let (fa, r) = (qpoly::scan_any(&den).unwrap(), request(f, &den, b).len() as u64);
        let pair = || qpoly::admit_a(&fa, &qpoly::scan_any(b).unwrap(), r, &qpoly::NO_CAPS).unwrap().unwrap().peak;
        let need = match f {
            "qpoly_mul" => pair(),
            "qpoly_divrem" => pair() - r,
            _ => qpoly::admit_clear(&fa, r, &qpoly::NO_CAPS).unwrap().unwrap().peak - r,
        };
        let r = call(f, &den, b);
        assert_eq!((r["memory"]["what"].as_str(), r["memory"]["need"].as_u64()), (Some(what), Some(need)), "{}: {:.300}", f, r.to_string());
    }
    ledger_hooks::set_fake_usage(None);
}
