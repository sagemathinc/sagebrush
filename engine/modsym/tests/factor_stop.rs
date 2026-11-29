//! exact::factor at the top of u64 (the review of EN11c C1): the largest
//! prime below 2^64 (2^64 - 59) is immediate, with no p * p overflow; a
//! product of primes near 2^20 and 2^32 asks a WebAssembly host for Stop
//! every 2^16 trial divisors (check_coarse, phase "modsym factor"), a Stop at
//! one of them stops it, and the next call gives the same factorization.
//! (A file of its own: the hooks and the Stop request are process-wide.)

use sagebrush_interrupt::{catch, hooks};
use sagebrush_modsym::exact::{factor, is_prime};

#[test]
fn factor_is_total_and_stoppable() {
    let top = 18_446_744_073_709_551_557u64;
    assert!(is_prime(top));
    assert_eq!(factor(top), vec![(top, 1)]);
    assert_eq!(factor(u64::MAX), vec![(3, 1), (5, 1), (17, 1), (257, 1), (641, 1), (65537, 1), (6700417, 1)]);
    assert_eq!(factor(0), vec![]);
    assert_eq!(factor(1), vec![]);

    let (p, q) = (1_048_573u64, 4_294_967_291u64);
    assert!(is_prime(p) && is_prime(q));
    let n = p * q;
    hooks::reset();
    hooks::trace();
    let want = factor(n);
    let (polls, coarse) = (hooks::traced("modsym factor"), hooks::coarse());
    hooks::reset();
    assert_eq!(want, vec![(p, 1), (q, 1)]);
    // the candidates 2, 3, 5, ..., p: 1 + (p - 1) / 2 of them, a host poll
    // every 2^16; then the cofactor q is prime and the division stops
    let candidates = 1 + (p - 1) / 2;
    assert_eq!((polls.len() as u64, coarse), (candidates >> 16, candidates >> 16));
    hooks::reset();
    hooks::arm_at(polls[polls.len() / 2]);
    let r = catch(|| factor(n));
    let phase = hooks::stopped_in();
    hooks::reset();
    sagebrush_interrupt::clear();
    assert!(r.is_err() && phase == "modsym factor", "stopped in {:?}", phase);
    assert_eq!(factor(n), want);
}
