//! Malformed symbolic serializations are a typed error, never a native panic
//! (Codex X08 P2-2).  The decoder (api::decode, the "S-expression" string the
//! hosts pass across the boundary) reads lengths and counts from its input:
//! each must be checked against the bytes that remain before it is used to
//! slice or to reserve, and a rational needs a nonzero denominator.  Every
//! failure is err::SymError::Value("malformed expression"); err::catch turns
//! that into an Err and resumes any other panic, so a native panic fails the
//! row.
use sagebrush_sym::{api, err, parse::parse};

fn malformed(s: &str) {
    let r = err::catch(|| api::decode(s));
    assert_eq!(r.err(), Some(err::SymError::Value("malformed expression".into())), "{s:?}");
}

#[test]
fn each_unchecked_length_or_count_is_a_typed_error() {
    err::install_quiet_hook();
    // a name longer than what remains (it was sliced past the end)
    malformed("s99:x");
    malformed("s18446744073709551615:x");
    malformed("F99:sin1{s1:x}");
    // a zero denominator (the rational was built from it)
    malformed("n1/0;");
    malformed("z1/1;0/0;");
    // a missing terminator (the read stepped past the end, then sliced from there)
    malformed("n1/2");
    malformed("A2{n1/2}{n1/3");
    // (a complex's first rational unterminated: the second read sliced from
    // one past the end)
    malformed("z1/2");
    // a count the remaining bytes can't hold (the items were reserved up front)
    malformed("A18446744073709551615{cp}");
    malformed("M99999999{cp}");
    malformed("F3:sin99999999{cp}");
    malformed("D1:f99999999,1{s1:x}");
    // a derivative index past u32 (it was truncated to another index)
    malformed("D1:f1,4294967296,1{s1:x}");
}

const EXPRS: [&str; 4] = ["x^2 + sin(y)/3 - 7/11", "exp(x*y) + 3/2*x", "cos(x)^(-1/2)", "x - y + 1"];

#[test]
fn every_truncation_and_byte_change_decodes_or_is_malformed() {
    err::install_quiet_hook();
    let mut cases = 0;
    for src in EXPRS {
        let e = parse(src);
        let s = api::encode(&e);
        // the encoding itself round-trips
        assert_eq!(api::encode(&api::decode(&s)), s, "{src}");
        let b = s.as_bytes();
        for n in 0..b.len() {
            if s.is_char_boundary(n) {
                let _ = err::catch(|| api::decode(&s[..n]));
                cases += 1;
            }
        }
        for i in 0..b.len() {
            for c in [b'0', b'9', b';', b'/', b':', b'{', b'}', b',', b'A', b's', b'n', b'z'] {
                let mut m = b.to_vec();
                m[i] = c;
                if let Ok(t) = std::str::from_utf8(&m) {
                    // Ok (another expression) or the typed error; a native
                    // panic resumes out of catch and fails the test
                    let _ = err::catch(|| api::decode(t));
                    cases += 1;
                }
            }
        }
    }
    assert!(cases > 500, "{cases}");
}
