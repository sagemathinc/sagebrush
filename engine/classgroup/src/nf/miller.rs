//! Miller primality proofs under GRH (the project's ERH convention).
//! See lib/_erh.py::miller_bound for the theorem and citation.

use super::cost::{limbs, m_big, prp_cost};
use super::factor::{strong_prp, FactorError};
use sagebrush_bigint::BigInt;
use sagebrush_poly::budget::{Budget, FactorLimit, Op};
use num_traits::{One, ToPrimitive, Zero};
use std::cell::Cell;

// The session's poly.work allowance, scoped to these proofs alone. A
// maximal order shares one remainder across all discriminant factors.
thread_local! {
    static WORK: Cell<Option<u64>> = const { Cell::new(None) };
}

pub fn with_work<T>(units: u64, f: impl FnOnce() -> T) -> T {
    struct Restore(Option<u64>);
    impl Drop for Restore {
        fn drop(&mut self) { WORK.set(self.0); }
    }
    let _r = Restore(WORK.replace(Some(units)));
    f()
}

pub(super) fn allowance() -> Budget {
    let b = Budget::default();
    if let Some(work) = WORK.get() {
        let mut policy = *b.limits();
        policy.work = work.min(policy.work);
        Budget::new(policy)
    } else {
        b
    }
}

const PRIME: Op = Op {
    name: "is_prime", internal: "is_prime: internal error",
    share: "this primality test's", outcome: "primality not proven",
};

#[derive(Debug)]
pub(super) enum Error {
    Limit(FactorLimit),
    Engine(sagebrush_ledger::EngineError),
}

impl From<FactorLimit> for Error {
    fn from(e: FactorLimit) -> Self { Self::Limit(e) }
}

impl From<Error> for FactorError {
    fn from(e: Error) -> Self {
        match e {
            Error::Limit(e) => e.message(&PRIME).into(),
            Error::Engine(e) => e.into(),
        }
    }
}

// 2^p times 2 atanh(x/y), rounded down at every step. As x/y <= 1/3,
// the term error is < 9/8. The final division costs < 1 more per term,
// and the tail after p terms is < 1 in these scaled units.
fn lower(x: BigInt, y: BigInt, p: u64) -> BigInt {
    let mut term = (&x << (p + 1)) / &y;
    let (xx, yy) = (&x * &x, &y * &y);
    let mut sum = BigInt::zero();
    for j in 0..p {
        sagebrush_interrupt::check();
        sum += &term / (2 * j + 1);
        term = term * &xx / &yy;
    }
    sum
}

// Enclose ln(n) = k ln(2) + ln(n / 2^k) using the two atanh series.
// For n > 1 the squared logarithm is transcendental, so the floors
// eventually agree. For n = 1 both floors are zero on the first pass.
fn bound(n: &BigInt, b: &Budget) -> Result<u64, Error> {
    let k = n.bits() - 1;
    let mut p = 32u64;
    loop {
        // Two series, charging products and divisions at the full width
        // of term * xx. The growing precision is admitted on every retry.
        let overflow = || b.refuse("work (overflow)", u64::MAX, b.work_left());
        let width = n.bits().checked_mul(2).and_then(|w| w.checked_add(p + 4)).ok_or_else(overflow)?;
        let work = m_big(limbs(width))
            .and_then(|m| m.checked_mul(8 * p as u128 + 8));
        b.debit(work.and_then(|w| w.try_into().ok()))?;
        let bytes = 32 * super::mem::big(width);
        let _room = b.reserve(Some(bytes))?;
        let _held = sagebrush_ledger::reserve("Miller bound", bytes).map_err(Error::Engine)?;
        let two = BigInt::one() << k;
        let lo = lower(1.into(), 3.into(), p) * k + lower(n - &two, n + &two, p);
        let hi = &lo + BigInt::from(k + 1) * (3 * p + 1);
        let floor = |x: &BigInt| (x * x) >> (2 * p - 1);
        let last = floor(&lo);
        if last == floor(&hi) {
            return last.min(n - 1u32).to_u64().ok_or_else(|| overflow().into());
        }
        p = p.checked_mul(2).ok_or_else(overflow)?;
    }
}

/// The same inclusive endpoint used by explicit proofs and maximal orders.
pub fn miller_bound(n: &BigInt) -> Result<u64, FactorError> {
    if n <= &BigInt::zero() {
        return Err("miller_bound requires a positive integer".into());
    }
    const BOUND: Op = Op {
        name: "miller_bound", internal: "miller_bound: internal error",
        share: "this bound's", outcome: "bound not computed",
    };
    bound(n, &allowance()).map_err(|e| match e {
        Error::Limit(e) => e.message(&BOUND).into(),
        Error::Engine(e) => e.into(),
    })
}

// One squaring and at most one multiply per exponent bit, including
// the final squarings; use factorization's modular product cost.
fn work(bits: u64, bases: u64) -> Option<u64> {
    m_big(limbs(bits))?.checked_mul(2 * (bits as u128 + 1))?.checked_mul(bases as u128)?.try_into().ok()
}

fn bases(n: &BigInt, last: u64, mut test: impl FnMut(&BigInt, &BigInt) -> bool) -> bool {
    (2..=last).all(|a| {
        sagebrush_interrupt::check_coarse();
        test(n, &BigInt::from(a))
    })
}

pub(super) fn prove(n: &BigInt, b: &Budget) -> Result<bool, Error> {
    if n.bits() <= 64 {
        return Ok(crate::api::is_prime(n));
    }
    if n <= &BigInt::zero() || (n % 2u32).is_zero() {
        return Ok(false);
    }
    // Sorenson and Webster, Strong pseudoprimes to twelve prime bases.
    // The strict endpoint itself passes all thirteen prime bases.
    let small = n < &BigInt::from(3_317_044_064_679_887_385_961_981u128);
    let last = if small { 0 } else { bound(n, b)? };
    b.debit(work(n.bits(), if small { 13 } else { last - 1 }))?;
    // Bases are streamed. Allow for the exponent, modulus, residues,
    // modular powering table and division scratch at twice the input width.
    let bytes = 64 * super::mem::big(2 * n.bits());
    let _room = b.reserve(Some(bytes))?;
    let _held = sagebrush_ledger::reserve("Miller primality test", bytes).map_err(Error::Engine)?;
    Ok(if small {
        [2u32, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41].iter().all(|&a| strong_prp(n, &a.into()))
    } else {
        bases(n, last, strong_prp)
    })
}

/// Prove primality or return the admission error. No probable-prime fallback.
pub fn is_prime_proven(n: &BigInt) -> Result<bool, FactorError> {
    let b = allowance();
    // A cheap negative answer remains available even if the whole Miller
    // run would not fit. Order factors have already passed this screen.
    if n.bits() > 64 {
        b.debit(prp_cost(n.bits()).and_then(|c| c.try_into().ok())).map_err(|e| e.message(&PRIME))?;
        let bytes = 64 * super::mem::big(2 * n.bits());
        let _room = b.reserve(Some(bytes)).map_err(|e| e.message(&PRIME))?;
        let _held = sagebrush_ledger::reserve("primality screen", bytes)?;
        if !crate::api::is_prime(n) {
            return Ok(false);
        }
    }
    prove(n, &b).map_err(Into::into)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exact_inclusive_endpoint() {
        // Sage 10.10, RealField(384). The last two inputs round to the
        // same binary64 value, but the floors differ.
        for (n, expected) in [
            (3_317_044_064_679_887_385_961_981u128, 6375),
            (5_735_810_255_125_460_509_068_411, 6499),
            (5_735_810_255_125_460_509_068_412, 6500),
        ] {
            let n = BigInt::from(n);
            let last = bound(&n, &allowance()).unwrap();
            assert_eq!(last, expected);
            let mut next = 2;
            assert!(bases(&n, last, |_, a| {
                assert_eq!(a.to_u64(), Some(next));
                next += 1;
                true
            }));
            assert_eq!(next, expected + 1);
        }
    }

    #[test]
    fn pseudoprimes_without_the_lucas_screen() {
        // Jaeschke-type p(2p-1). Each product passes the indicated
        // initial prime bases. Test Miller itself, independently of BPSW.
        for (p, count) in [(399165290221u64, 12), (1287836182261, 13),
                           (2000692653181, 8), (2001798717421, 8), (2002307472541, 9)] {
            let n = BigInt::from(p) * (2 * p - 1);
            for &a in &[2u32, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41][..count] {
                assert!(strong_prp(&n, &BigInt::from(a)));
            }
            assert!(!prove(&n, &allowance()).unwrap());
        }
    }

    #[test]
    fn refusal_and_release() {
        let n = (BigInt::one() << 89u64) - 1u32;
        let b = allowance();
        let before = b.work_left();
        assert!(prove(&n, &b).unwrap());
        let used = before - b.work_left();
        assert_eq!(b.live(), 0);
        with_work(used - 1, || assert!(matches!(prove(&n, &allowance()), Err(Error::Limit(_)))));
        with_work(used, || assert!(prove(&n, &allowance()).unwrap()));
        assert_eq!(allowance().work_left(), before);
        // The same admission boundary governs an exponent-one factor
        // in a maximal order. Refusal must preserve the assumption.
        let f = [-&n, BigInt::zero(), BigInt::one()];
        let assumptions = || super::super::order::maximal_order_assuming(&f).unwrap().2;
        assert_eq!(with_work(used - 1, assumptions), vec![n.clone()]);
        assert!(with_work(used, assumptions).is_empty());
        let mut policy = *b.limits();
        policy.memory = 0;
        assert!(matches!(prove(&n, &Budget::new(policy)), Err(Error::Limit(e)) if e.what == "memory"));
        assert!(work(u64::MAX, 2).is_none());
    }
}
