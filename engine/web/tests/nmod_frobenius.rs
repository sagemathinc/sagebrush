//! nmod_frobenius through the JSON entry point: its answers (small cases
//! by hand, larger ones against nmod_mat's function and the charpoly op's
//! product), its refusals, each before the matrix is parsed, and the Stop
//! of a running call (in its own binary: the request flag is process-wide,
//! so this file has one test).

use sagebrush_arith::nmod::Modulus;
use sagebrush_arith::nmod_mat::Mat;
use sagebrush_web::call;
use sagebrush_web::nmod_ops::*;
use serde_json::Value;

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn reply(req: &str) -> Value {
    serde_json::from_str(&call(req)).unwrap()
}

fn ok(req: &str) -> String {
    let r = reply(req);
    r.get("ok").and_then(Value::as_str).unwrap_or_else(|| panic!("{} -> {}", &req[..req.len().min(200)], r)).to_string()
}

fn err(req: &str) -> String {
    let r = reply(req);
    r.get("error").and_then(Value::as_str).unwrap_or_else(|| panic!("{} -> {}", &req[..req.len().min(200)], r)).to_string()
}

fn text(m: &[u64], n: usize) -> String {
    (0..n).map(|i| m[i * n..(i + 1) * n].iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")).collect::<Vec<_>>().join(";")
}

fn pmul(a: &[u64], b: &[u64], m: &Modulus) -> Vec<u64> {
    let mut c = vec![0; a.len() + b.len() - 1];
    for (i, &x) in a.iter().enumerate() {
        for (j, &y) in b.iter().enumerate() {
            c[i + j] = m.add(c[i + j], m.mul(x, y));
        }
    }
    c
}

#[test]
fn nmod_frobenius_answers_refuses_and_stops() {
    let q = |m: &str, p: &str| format!(r#"{{"fn":"nmod_frobenius","m":"{}","p":"{}"}}"#, m, p);
    // by hand: a scalar matrix, a cyclic one, the 0 x 0 and 1 x 1 matrices,
    // a 63-bit prime, GF(2)
    assert_eq!(ok(&q("2,0;0,2", "7")), "5,1;5,1");
    assert_eq!(ok(&q("1,2;3,4", "7")), "5,2,1");
    assert_eq!(ok(&q("", "5")), "");
    assert_eq!(ok(&q("3", "5")), "2,1");
    assert_eq!(ok(&q("0,1;1,0", "9223372036854775783")), "9223372036854775782,0,1");
    assert_eq!(ok(&q("1,1,0;0,1,0;0,0,1", "2")), "1,1;1,0,1");
    assert_eq!(ok(&q("5,0,0;0,5,1;0,0,5", "101")), "96,1;25,91,1");
    // larger: the arith function's factors, monic, each dividing the next,
    // their product the charpoly op's
    let mut s = 0x9e37_79b9_7f4a_7c15u64;
    for &(p, n) in &[(2u64, 30usize), (3, 41), (65537, 50), (2305843009213693951, 33)] {
        let m = Modulus::new(p);
        for kind in 0..3 {
            let mut d: Vec<u64> = (0..n * n).map(|_| rng(&mut s) % p).collect();
            if kind == 1 {
                // diag(B, B) of the leading half
                let h = n / 2;
                let b = d.clone();
                d.iter_mut().for_each(|x| *x = 0);
                for i in 0..h {
                    for j in 0..h {
                        d[i * n + j] = b[i * n + j];
                        d[(h + i) * n + h + j] = b[i * n + j];
                    }
                }
            }
            if kind == 2 {
                // strictly upper triangular: nilpotent
                for i in 0..n {
                    for j in 0..=i {
                        d[i * n + j] = 0;
                    }
                }
            }
            let t = text(&d, n);
            let got = ok(&q(&t, &p.to_string()));
            let want = Mat { rows: n, cols: n, m, d }.invariant_factors().unwrap();
            let fs: Vec<Vec<u64>> = got.split(';').map(|f| f.split(',').map(|x| x.parse().unwrap()).collect()).collect();
            assert_eq!(fs, want);
            let mut prod = vec![1u64];
            for f in &fs {
                prod = pmul(&prod, f, &m);
            }
            let cp = reply(&format!(r#"{{"fn":"nmod_charpoly","m":"{}","p":"{}","wire":"csv"}}"#, t, p));
            let cp: Vec<u64> = cp["ok"].as_str().unwrap().split(',').map(|x| x.parse().unwrap()).collect();
            assert_eq!(prod, cp, "p = {p}, n = {n}, kind {kind}");
        }
    }
    // refusals, each with its own text
    for (bad, what) in [
        (q("1,2;3,4", "9"), "needs a prime p below 2^63"),
        (q("1,2;3,4", "9223372036854775837"), "needs a prime p below 2^63"),
        (q("1,2;3,7", "7"), "entries must be integers in [0, p)"),
        (q("1,2;-3,4", "7"), "entries must be integers in [0, p)"),
        (q("1,2;3", "7"), "a row with 1 entries, not 2"),
        (q("1,2,3;4,5,6", "7"), "more than 2 entries in a row"),
        (r#"{"fn":"nmod_frobenius","p":"7"}"#.to_string(), "needs the string 'm'"),
    ] {
        let e = err(&bad);
        assert!(e.starts_with("nmod_frobenius") && e.contains(what), "{bad}: {e}");
    }
    // past the row cap (a short text claiming 1025 rows): refused before
    // anything of that size, as is a text past its byte cap
    let e = err(&q(&vec!["0"; FROB_MAX_N + 1].join(";"), "7"));
    assert!(e.contains(&format!("{} rows, more than {}", FROB_MAX_N + 1, FROB_MAX_N)), "{e}");
    let e = err(&q(&"0".repeat(FROB_MAX_TEXT + 1), "7"));
    assert!(e.contains("the matrix text has"), "{e}");
    // Stop: requested before the call, the call stops (at the parse's
    // first check); and the next call works
    let n = 200;
    let t = text(&vec![0; n * n], n);
    sagebrush_interrupt::request();
    let r = sagebrush_interrupt::catch(|| call(&q(&t, "7")));
    sagebrush_interrupt::clear();
    assert!(r.is_err(), "stopped");
    assert_eq!(ok(&q("2,0;0,2", "7")), "5,1;5,1");
}
