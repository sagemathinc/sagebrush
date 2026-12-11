// The first curves of ECM's schedule run ahead of the quadratic sieve, as
// many as factor::ECM_BEFORE_SIQS gives for the composite's size.  The
// memory ledger's total is set so low that the sieve's reservation is
// refused, which makes the route visible: a composite whose smaller prime
// those curves find is factored, and one they miss is the sieve's refusal.
// (A test binary of its own: the ledger's total is process-wide.)
use sagebrush_bigint::BigInt;
use sagebrush_classgroup::nf::ecm::{ecm_curves, SCHEDULE};
use sagebrush_classgroup::nf::factor::{ecm_before_siqs, factor_typed, FactorError, ECM_SEED};
use sagebrush_classgroup::nf::siqs::{MAX_BITS, MIN_BITS, WHAT};
use sagebrush_ledger::{outstanding_bytes, set_total, Total, TotalStatus};

fn product(p: &str, q: &str) -> (BigInt, BigInt, BigInt) {
    let (p, q): (BigInt, BigInt) = (p.parse().unwrap(), q.parse().unwrap());
    (&p * &q, p, q)
}

#[test]
fn the_curves_run_ahead_of_the_sieve() {
    set_total(Some(Total { bytes: 1 << 16, status: TotalStatus::Observed, joint: false, uncertified: false }));
    let before = outstanding_bytes();
    // a prime of 46 bits in 180, and one of 51 bits in 229
    for (p, q) in [
        ("63251524347899", "19301064408968898394999248048777355461029"),
        ("1979240203023137", "339523361269877773000899833385089833515920254567181273"),
    ] {
        let (n, p, q) = product(p, q);
        let bits = n.bits() as u64;
        assert!((MIN_BITS..=MAX_BITS).contains(&bits));
        // the factor is beyond the first level's 25 curves at 229 bits, so
        // the row's second level is what keeps the sieve from running
        let row = ecm_before_siqs(bits);
        if bits == 229 {
            assert!(row[0] == SCHEDULE[0].1 && row[1] > 0, "{:?}", row);
        }
        assert_eq!(factor_typed(&n), Ok(vec![(p, 1), (q, 1)]), "{}", n);
    }
    // two primes of 90 bits, 2^90 - 33 and 2^90 - 75: the row's curves find
    // neither, and the sieve is next
    let (n, _, _) = product("1237940039285380274899124191", "1237940039285380274899124149");
    assert_eq!(n.bits(), 180);
    match factor_typed(&n) {
        Err(FactorError::Memory(r)) => assert_eq!(r.what, WHAT),
        other => panic!("the sieve's refusal: {:?}", other),
    }
    assert_eq!(outstanding_bytes(), before);
}

// The 229-bit composite's 51-bit prime is found by a curve of the second
// level: with the first level alone the sieve would run.
#[test]
fn the_second_level_finds_what_the_first_misses() {
    let (n, p, _) = product("1979240203023137", "339523361269877773000899833385089833515920254567181273");
    let nu = n.to_biguint().unwrap();
    assert_eq!(ecm_curves(&nu, ECM_SEED, &[SCHEDULE[0].1]), None);
    assert_eq!(ecm_curves(&nu, ECM_SEED, &ecm_before_siqs(229)).map(BigInt::from), Some(p));
}
