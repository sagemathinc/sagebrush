//! poly_mul and qpoly_mul past the caps they once had (a request of 2^24
//! bytes, a product of 2^25 bits, #25226): exact, by the memory there is, the
//! refusal the ledger's typed reply, and Stop heard inside one long
//! coefficient.
//!
//! One test (the ledger's total is the process's).

use sagebrush_bigint::BigInt;
use sagebrush_interrupt::hooks;
use sagebrush_ledger::{Total, TotalStatus};
use serde_json::Value;

fn total(bytes: u64) {
    sagebrush_ledger::set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

fn call(f: &str, a: &str, b: &str) -> Value {
    serde_json::from_str(&sagebrush_web::call(&format!(r#"{{"fn":"{}","a":"{}","b":"{}"}}"#, f, a, b))).unwrap()
}

#[test]
fn products_past_the_old_caps() {
    total(64 << 30);
    // sum 3^k x^k, squared: (k + 1) 3^k up to the middle, then (2l - 1 - k) 3^k
    let l = 2600usize;
    let mut p = vec![BigInt::from(1)];
    for k in 1..2 * l {
        p.push(&p[k - 1] * BigInt::from(3));
    }
    let hex = |x: &BigInt| x.to_str_radix(16);
    let f = p[..l].iter().map(hex).collect::<Vec<_>>().join(",");
    let square = |k: usize| BigInt::from(if k < l { k + 1 } else { 2 * l - 1 - k }) * &p[k];
    let want = (0..2 * l - 1).map(|k| hex(&square(k))).collect::<Vec<_>>().join(",");
    let r = call("poly_mul", &f, &f);
    assert!(r["ok"].as_str() == Some(&want), "poly_mul: {:.200}", r.to_string());
    // the same over Q, one factor halved: the odd coefficients keep the 2
    let half = p[..l].iter().map(|x| hex(x) + "/2").collect::<Vec<_>>().join(",");
    let want = (0..2 * l - 1)
        .map(|k| {
            let c = square(k);
            let h = &c / BigInt::from(2);
            if &h * BigInt::from(2) == c { hex(&h) } else { hex(&c) + "/2" }
        })
        .collect::<Vec<_>>()
        .join(",");
    let r = call("qpoly_mul", &half, &f);
    assert!(r["ok"].as_str() == Some(&want), "qpoly_mul: {:.200}", r.to_string());
    // a request past 2^24 bytes, one coefficient of 72 million bits: (2^n - 1)(2^n + 1) with signs
    let digits = 18_000_000usize;
    let r = call("poly_mul", &format!("-{},1", "f".repeat(digits)), "1,2");
    let c0 = format!("-{}", "f".repeat(digits));
    // 1 - 2 (16^d - 1) = -(2 16^d - 3) = -(1ff...fd)
    let c1 = format!("-1{}d", "f".repeat(digits - 1));
    assert!(r["ok"].as_str() == Some(&format!("{},{},2", c0, c1)), "one long coefficient");

    // Stop inside that coefficient's product: heard, and the next call works
    let req = format!(r#"{{"fn":"poly_mul","a":"{0}","b":"{0}"}}"#, "f".repeat(digits));
    let stopper = std::thread::spawn(|| {
        std::thread::sleep(std::time::Duration::from_millis(60));
        sagebrush_interrupt::request();
    });
    let t = std::time::Instant::now();
    assert!(sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err(), "stopped");
    assert!(t.elapsed().as_secs_f64() < 5.0, "Stop took {:?}", t.elapsed());
    stopper.join().unwrap();
    sagebrush_interrupt::clear();
    assert_eq!(call("poly_mul", "1,1", "-1,1")["ok"], "-1,0,1");

    // and while a long coefficient is only read (times 0, so there is no
    // product): the request's reader and the digits' check each poll once per
    // 2^20 digits, and a Stop at any of those polls ends the call
    let req = |op: &str| format!(r#"{{"fn":"{}","a":"0","b":"{}"}}"#, op, "f".repeat(digits));
    for op in ["poly_mul", "qpoly_mul"] {
        let req = req(op);
        hooks::reset();
        assert_eq!(sagebrush_web::call(&req), r#"{"ok":""}"#);
        let polls = hooks::total();
        assert!(polls >= 2 * (digits as u64 >> 20), "{}: {} polls", op, polls);
        for k in (1..polls).step_by(6).chain([polls]) {
            hooks::reset();
            hooks::arm_at(k);
            assert!(sagebrush_interrupt::catch(|| sagebrush_web::call(&req)).is_err(), "{}: a Stop at poll {} of {}", op, k, polls);
            sagebrush_interrupt::clear();
        }
        hooks::reset();
    }

    // the memory decides: with a small total, the ledger's typed refusal, before the product; a small one still works
    total(256 << 20);
    for op in ["poly_mul", "qpoly_mul"] {
        let r = call(op, &f, &f);
        assert_eq!(r["memory"]["what"], "this product of polynomials", "{}: {:.200}", op, r.to_string());
        assert!(r["memory"]["need"].as_u64().unwrap() > 64 << 20);
        assert_eq!(call(op, "1,1", "-1,1")["ok"], "-1,0,1");
    }
}
