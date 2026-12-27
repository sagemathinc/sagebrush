// Memory reservations for gsieve go through the engine's ledger: one 1 MiB
// chunk at the start, then whole chunks as relations and tables grow. When
// the ledger rejects a reservation at the start or mid-run, dlog_typed
// returns FactorError::Memory instead of falling back to Pollard's rho, and
// dropping Held releases every chunk. Two runs on the same input and budget
// fail at the same point. (Separate test binary: the ledger total and fake
// usage hook are process-wide.)
use sagebrush_bigint::{BigInt, BigUint};
use sagebrush_classgroup::nf::dlog::{dlog, dlog_typed};
use sagebrush_classgroup::nf::factor::{is_probable_prime, FactorError};
use sagebrush_classgroup::nf::gsieve::{self, held::WHAT, Options, Stats};
use sagebrush_ledger::{hooks, outstanding_bytes, set_total, EngineError, Total, TotalStatus};

fn total(bytes: u64) {
    set_total(Some(Total { bytes, status: TotalStatus::Observed, joint: false, uncertified: false }));
}

/// Smallest total whose share admits `bytes` when fake usage is 0:
/// phi * (O + x) <= total / 4 with phi = 21/8.
fn admitting(bytes: u64) -> u64 {
    (bytes * 21).div_ceil(8) * 4
}

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn safe_prime(bits: u64, s: &mut u64) -> (BigUint, BigUint) {
    let one = BigUint::from(1u32);
    let two = BigUint::from(2u32);
    loop {
        let mut q = BigUint::from(1u32);
        for _ in 1..bits - 2 {
            q = (q << 1usize) + BigUint::from(rng(s) >> 63);
        }
        q = (q << 1usize) + &one;
        let p = &two * &q + &one;
        if p.bits() == bits
            && is_probable_prime(&BigInt::from(q.clone()))
            && is_probable_prime(&BigInt::from(p.clone()))
            && gsieve::applies(&p, &q)
        {
            return (p, q);
        }
    }
}

#[test]
fn the_index_calculus_runs_only_when_its_memory_is_admitted() {
    let mut s = 0x5173_a2f0_1234_5678u64;
    let (p, q) = safe_prime(80, &mut s);
    let g = BigUint::from(4u32);
    let x: BigUint = "12345678901234567890123".parse::<BigUint>().unwrap() % &q;
    let h = g.modpow(&x, &p);

    total(1 << 40);
    let before = outstanding_bytes();
    assert_eq!(gsieve::log(&h, &g, &p, &q), Ok(Some(x.clone())));
    assert_eq!(outstanding_bytes(), before, "released when the index calculus returns");
    assert_eq!(dlog_typed(&h, &g, &p, &q), Ok(x.clone()));

    // a total far below the process's own usage: refused up front
    total(1 << 16);
    match gsieve::log(&h, &g, &p, &q) {
        Err(EngineError::Memory(r)) => assert_eq!(r.what, WHAT),
        other => panic!("{:?}", other),
    }
    match dlog_typed(&h, &g, &p, &q) {
        Err(FactorError::Memory(r)) => assert_eq!(r.what, WHAT),
        other => panic!("refused, not searched by rho: {:?}", other),
    }
    assert!(dlog(&h, &g, &p, &q).unwrap_err().starts_with(WHAT));
    assert_eq!(outstanding_bytes(), before);

    // mid-run: the share admits the first 1 MiB chunk and no more, which a
    // 136-bit safe prime's relations and factor base outgrow
    let (p2, q2) = safe_prime(136, &mut s);
    let x2: BigUint = "987654321098765432109876543210987654321".parse::<BigUint>().unwrap() % &q2;
    let h2 = g.modpow(&x2, &p2);
    hooks::set_fake_usage(Some((0, None)));
    total(admitting(1 << 20));
    let mut runs = vec![];
    for _ in 0..2 {
        let mut st = Stats::default();
        match gsieve::log_with(&h2, &g, &p2, &q2, &Options::default(), &mut st) {
            Err(EngineError::Memory(r)) => {
                assert_eq!(r.what, WHAT);
                runs.push((r.need, st.b, st.relations, st.charged, st.reserved));
            }
            other => panic!("refused mid-run: {:?}", other),
        }
        assert!(st.charged > 0 && st.reserved == (1 << 20), "refused after starting, on the first growth: {:?}", st);
        assert_eq!(outstanding_bytes(), before, "every chunk released");
    }
    assert_eq!(runs[0], runs[1], "the same input on the same allowance is refused at the same place");
    match dlog_typed(&h2, &g, &p2, &q2) {
        Err(FactorError::Memory(r)) => assert_eq!(r.what, WHAT),
        other => panic!("refused mid-run, not searched by rho: {:?}", other),
    }
    hooks::set_fake_usage(None);
    total(1 << 40);
}
