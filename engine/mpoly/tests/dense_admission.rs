//! The dense images of a gcd or a factorization are admitted by the memory
//! ledger before any is made (Codex EN11d C6/C7).  gcd(x^(2^31) - 1, x - 2)
//! resized a vector to 2^31 + 1 slots (16 GiB: an abort natively, a trap in
//! wasm32, where an exponent `as usize` truncated); factor(x^(10^8)*y + y)
//! grew past 3 GiB under a 1 GiB total (and ignored a Stop in content_in,
//! which made one pass over the terms per degree up to 10^8: now one pass).
//! Each is now a refusal, an error naming the operation, within a 1 GiB
//! total; the controls below it still compute.
use sagebrush_bigint::BigInt;
use sagebrush_mpoly::{factor, factor_p, gcd, ZPoly};

fn one_gib() {
    sagebrush_ledger::set_total(Some(sagebrush_ledger::Total { bytes: 1 << 30, status: sagebrush_ledger::TotalStatus::Observed, joint: false, uncertified: false }));
}

/// sum c x^e (one variable)
fn x(t: &[(u64, i64)]) -> ZPoly {
    ZPoly::from_terms(1, t.iter().map(|&(e, c)| (vec![e], BigInt::from(c))).collect()).unwrap()
}

/// sum c x^e y^f
fn xy(t: &[(u64, u64, i64)]) -> ZPoly {
    ZPoly::from_terms(2, t.iter().map(|&(e, f, c)| (vec![e, f], BigInt::from(c))).collect()).unwrap()
}

fn refused(r: Result<impl std::fmt::Debug, String>, what: &str) {
    match r {
        Err(e) => assert!(e.starts_with(what) && e.contains("do not fit"), "{e}"),
        Ok(v) => panic!("{what}: {v:?}"),
    }
}

#[test]
fn a_gcd_dense_past_the_allowance_is_refused() {
    one_gib();
    refused(gcd::gcd_z(&x(&[(1 << 31, 1), (0, -1)]), &x(&[(1, 1), (0, -2)])), "polynomial gcd");
    refused(gcd::gcd_z(&x(&[(1 << 32, 1), (0, -1)]), &x(&[(1, 1), (0, -2)])), "polynomial gcd");
    refused(gcd::gcd_z(&x(&[((1 << 32) + 1, 1), (1, -1)]), &x(&[(1, 1), (0, -3)])), "polynomial gcd");
    let p = (1u64 << 61) - 1;
    refused(gcd::gcd_p(&x(&[(1 << 31, 1), (0, -1)]), &x(&[(1, 1), (0, -2)]), p), "polynomial gcd");
    // controls: the report's, and one dense in the tens of thousands
    assert_eq!(gcd::gcd_z(&x(&[(5, 1), (0, -1)]), &x(&[(1, 1), (0, -1)])).unwrap().to_text(), x(&[(1, 1), (0, -1)]).to_text());
    let g = gcd::gcd_z(&x(&[(60000, 1), (0, -1)]), &x(&[(40000, 1), (0, -1)])).unwrap();
    assert_eq!(g.to_text(), x(&[(20000, 1), (0, -1)]).to_text());
    // many terms of high degree: the slots are the dense vector's, not one
    // per term ((x^99999 + ... + x^99000 + 2) (x^3 + 5) and (x^3 + 5) (x + 1))
    let mut many: Vec<(u64, i64)> = (99000..100000).map(|e| (e, 1)).collect();
    many.push((0, 2));
    let h = x(&[(3, 1), (0, 5)]);
    let a = x(&many).mul(&h).unwrap();
    let g = gcd::gcd_z(&a, &h.mul(&x(&[(1, 1), (0, 1)])).unwrap()).unwrap();
    assert_eq!(g.to_text(), h.to_text());
}

#[test]
fn a_factorization_dense_past_the_allowance_is_refused() {
    one_gib();
    refused(factor::factor_z(&xy(&[(100_000_000, 1, 1), (0, 1, 1)])), "polynomial factorization");
    refused(factor_p::factor_p(&xy(&[(1 << 29, 1, 1), (0, 1, 1)]), 1_000_003), "polynomial factorization");
    // control: y (x^12 + 1) = y (x^4 + 1) (x^8 - x^4 + 1)
    let (c, fs) = factor::factor_z(&xy(&[(12, 1, 1), (0, 1, 1)])).unwrap();
    assert_eq!(c, BigInt::from(1));
    let mut got: Vec<String> = fs.iter().map(|(f, e)| format!("{}^{}", f.to_text(), e)).collect();
    got.sort();
    let mut want: Vec<String> = [xy(&[(0, 1, 1)]), xy(&[(4, 0, 1), (0, 0, 1)]), xy(&[(8, 0, 1), (4, 0, -1), (0, 0, 1)])].iter().map(|f| format!("{}^1", f.to_text())).collect();
    want.sort();
    assert_eq!(got, want);
}
