//! Factoring integers: trial division, Miller-Rabin, perfect powers,
//! Pollard-Brent rho, the elliptic curve method (ecm.rs) and the quadratic
//! sieve (siqs.rs).

use sagebrush_bigint::BigInt;
use num_traits::{One, Signed, ToPrimitive, Zero};

/// Whether n is prime: proven below 2^64 (is_prime_u64 is deterministic
/// there); beyond, Baillie-PSW (a strong probable-prime test to base 2 and
/// a strong Lucas test with Selfridge's parameters), with no known
/// counterexample, but not a proof.  Miller-Rabin to fixed bases alone is
/// not enough: Arnault's 1318-bit composite passes the first 20 primes as
/// bases (the systematic review's ARITH finding).  "Composite" is proven.
pub fn is_probable_prime(n: &BigInt) -> bool {
    let n = n.abs();
    if n < BigInt::from(2) {
        return false;
    }
    if let Some(m) = n.to_u64() {
        return crate::relations::is_prime_u64(m);
    }
    for p in [2u32, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71] {
        if (&n % p).is_zero() {
            return false;
        }
    }
    strong_prp(&n, &BigInt::from(2)) && strong_lucas_prp(&n)
}

/// The strong probable-prime test to base a (odd n > a).
pub(super) fn strong_prp(n: &BigInt, a: &BigInt) -> bool {
    let nm1: BigInt = n - 1;
    let s = nm1.trailing_zeros().unwrap();
    let d = &nm1 >> s;
    let mut x = a.modpow(&d, n);
    if x.is_one() || x == nm1 {
        return true;
    }
    for _ in 1..s {
        sagebrush_interrupt::check();
        x = (&x * &x) % n;
        if x == nm1 {
            return true;
        }
    }
    false
}

/// The Jacobi symbol (a / n), n odd and positive.
fn jacobi(a: &BigInt, n: &BigInt) -> i32 {
    use num_integer::Integer;
    let (mut a, mut n) = (a.mod_floor(n), n.clone());
    let mut r = 1;
    while !a.is_zero() {
        while a.is_even() {
            a >>= 1usize;
            let m8 = (&n % 8u32).to_u32().unwrap();
            if m8 == 3 || m8 == 5 {
                r = -r;
            }
        }
        std::mem::swap(&mut a, &mut n);
        if (&a % 4u32).to_u32() == Some(3) && (&n % 4u32).to_u32() == Some(3) {
            r = -r;
        }
        a = a.mod_floor(&n);
    }
    if n.is_one() { r } else { 0 }
}

/// The strong Lucas probable-prime test with Selfridge's parameters: D the
/// first of 5, -7, 9, -11, ... with (D/n) = -1, P = 1, Q = (1 - D)/4 (odd n,
/// no small factors).
fn strong_lucas_prp(n: &BigInt) -> bool {
    use num_integer::Integer;
    let mut d = 5i64;
    loop {
        let j = jacobi(&BigInt::from(d), n);
        if j == -1 {
            break;
        }
        if j == 0 && BigInt::from(d.abs()) != *n {
            return false;
        }
        d = if d > 0 { -d - 2 } else { -d + 2 };
        if d == 13 {
            let r = num_integer::Roots::sqrt(n);
            if &r * &r == *n {
                return false; // a square never gets (D/n) = -1
            }
        }
    }
    let (p, q) = (BigInt::one(), BigInt::from((1 - d) / 4));
    let dd = BigInt::from(d);
    let mut k: BigInt = n + 1;
    let s = k.trailing_zeros().unwrap();
    k >>= s;
    let half = |x: BigInt| -> BigInt { (if x.is_odd() { x + n } else { x } >> 1usize).mod_floor(n) };
    let (mut u, mut v, mut qk) = (BigInt::one(), p.clone(), q.mod_floor(n));
    let bits = k.bits();
    for i in (0..bits - 1).rev() {
        if i % 16 == 0 {
            sagebrush_interrupt::check();
        }
        // double: U_2k = U_k V_k, V_2k = V_k^2 - 2 Q^k
        u = (&u * &v).mod_floor(n);
        v = (&v * &v - &qk * BigInt::from(2)).mod_floor(n);
        qk = (&qk * &qk).mod_floor(n);
        if k.bit(i) {
            // add one: U_(k+1) = (P U + V)/2, V_(k+1) = (D U + P V)/2
            let (nu, nv) = (&p * &u + &v, &dd * &u + &p * &v);
            u = half(nu);
            v = half(nv);
            qk = (&qk * &q).mod_floor(n);
        }
    }
    if u.is_zero() || v.is_zero() {
        return true;
    }
    for _ in 1..s {
        sagebrush_interrupt::check();
        v = (&v * &v - &qk * BigInt::from(2)).mod_floor(n);
        if v.is_zero() {
            return true;
        }
        qk = (&qk * &qk).mod_floor(n);
    }
    false
}

// The pipeline's fixed parameters, named so that the estimator
// (nf/cost.rs) models exactly what runs here.
/// Trial division by the primes below this bound.
pub const TRIAL_BOUND: u64 = 1 << 16;
/// One Pollard-Brent rho attempt's iterations.
pub const RHO_ITERS: u64 = 1 << 20;
const RHO_SEED: u64 = 0x9E37_79B9;
/// The seed of every ECM run here: the curves before the sieve are the
/// first of the schedule that follows it.
pub const ECM_SEED: u64 = 0x2545_F491_4F6C_DD1D;
/// Rho and ECM work modulo at most this many bits.
pub const SPLIT_BITS_MAX: u64 = 1024;

/// The curves of ECM's schedule run before the quadratic sieve: for a
/// composite of at least `.0` bits and fewer than the next row's, `.1[i]`
/// curves at ecm::SCHEDULE[i]; none below the first row.
///
/// The target is a quarter of the sieve's time: a row is the longest prefix
/// of the schedule that took at most that at the row's first size in the
/// timings beside the rows, so that a composite without a small factor pays
/// about a quarter more there.  The share is a property of those timings:
/// on another machine a curve's time and the sieve's are in another ratio,
/// and the curves can take more than a quarter.  The times are medians over
/// fresh processes of the WebAssembly engine under Node 24 on a
/// Threadripper 3970X: the sieve on products of two primes of equal size,
/// and the row's curves, run after rho, modulo a prime of the row's largest
/// size (beside each row: the sieve's seconds, then the curves').  A curve
/// takes 3.4, 15 and 65 ms at the three levels modulo 2 limbs, 5.4, 25 and
/// 107 ms modulo 3, and 7.7, 36 and 156 ms modulo 4, and a process's first
/// curve about 5 ms more.
///
/// A prefix of the schedule finds a factor at the same curve as ECM alone.
/// No level's count falls from one row to the next: the estimator
/// (nf/cost.rs) gives the largest cofactor's row as a bound for the smaller
/// ones.
pub const ECM_BEFORE_SIQS: [(u64, [usize; 3]); 13] = [
    (130, [1, 0, 0]),     // 0.046, 0.009
    (140, [3, 0, 0]),     // 0.085, 0.019
    (150, [6, 0, 0]),     // 0.14, 0.035
    (160, [10, 0, 0]),    // 0.23, 0.053
    (170, [22, 0, 0]),    // 0.48, 0.11
    (180, [25, 4, 0]),    // 0.91, 0.23
    (190, [25, 7, 0]),    // 1.9, 0.45
    (200, [25, 20, 0]),   // 3.6, 0.90
    (210, [25, 49, 0]),   // 7.8, 1.9
    (220, [25, 90, 0]),   // 14, 3.4
    (230, [25, 90, 30]),  // 32, 7.8
    (240, [25, 90, 63]),  // 53, 12.8
    (250, [25, 90, 192]), // 134, 32.5
];

/// The row of ECM_BEFORE_SIQS for a composite of `bits` bits.
pub fn ecm_before_siqs(bits: u64) -> [usize; 3] {
    ECM_BEFORE_SIQS.iter().rev().find(|&&(b, _)| bits >= b).map_or([0; 3], |&(_, curves)| curves)
}

/// A nontrivial factor of a composite n (no factors below 2^16): a perfect
/// power's root, then Pollard-Brent rho (in Montgomery arithmetic; factors
/// up to ~10^12).  Then, for n of siqs::MIN_BITS to siqs::MAX_BITS bits,
/// the first curves of ECM's schedule (ECM_BEFORE_SIQS) and the quadratic
/// sieve; otherwise, or if the sieve finds nothing, the elliptic curve
/// method with bounds that keep growing until it succeeds (Stop
/// interrupts).  None only when no method applies: rho and ECM work on at
/// most 1024 bits.
fn split(n: &BigInt) -> Result<Option<BigInt>, FactorError> {
    for k in (2..=n.bits() as u32 / 16).rev() {
        let r = num_integer::Roots::nth_root(n, k);
        if r.pow(k) == *n {
            return Ok(Some(r));
        }
    }
    let Some(nu) = n.to_biguint() else { return Ok(None) };
    if let Some(d) = super::ecm::rho(&nu, RHO_ITERS, RHO_SEED) {
        return Ok(Some(BigInt::from(d)));
    }
    let bits = n.bits() as u64;
    if (super::siqs::MIN_BITS..=super::siqs::MAX_BITS).contains(&bits) {
        if let Some(d) = super::ecm::ecm_curves(&nu, ECM_SEED, &ecm_before_siqs(bits)) {
            return Ok(Some(BigInt::from(d)));
        }
        // (a refused reservation is the error: memory never picks the route)
        let d = super::siqs::siqs(&nu, 1).map_err(FactorError::from)?;
        if let Some(d) = d {
            return Ok(Some(BigInt::from(d)));
        }
    }
    Ok(super::ecm::ecm_until_found(&nu, ECM_SEED).map(BigInt::from))
}

/// Why factor_typed gave no factorization: the memory ledger refused a
/// reservation (the quadratic sieve's), typed so that the host raises its
/// MemoryError, or a message.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum FactorError {
    Memory(sagebrush_ledger::Refusal),
    Message(String),
}

// (the typed error carried up the class group's paths to the engine call:
// a message converts into it, and it into its message, so a path that
// keeps String still compiles; only the paths typed end to end keep a
// refusal typed)
// (the ledger's typed refusal stays typed; another engine error is its message)
impl From<sagebrush_ledger::EngineError> for FactorError {
    fn from(e: sagebrush_ledger::EngineError) -> Self {
        match e {
            sagebrush_ledger::EngineError::Memory(r) => FactorError::Memory(r),
            e => FactorError::Message(e.to_string()),
        }
    }
}

impl From<String> for FactorError {
    fn from(m: String) -> Self {
        FactorError::Message(m)
    }
}

impl From<&str> for FactorError {
    fn from(m: &str) -> Self {
        FactorError::Message(m.to_string())
    }
}

impl From<FactorError> for String {
    fn from(e: FactorError) -> Self {
        e.to_string()
    }
}

impl std::fmt::Display for FactorError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            FactorError::Memory(r) => write!(f, "{}", sagebrush_ledger::EngineError::Memory(r.clone())),
            FactorError::Message(m) => f.write_str(m),
        }
    }
}

/// The factorization of |n| > 0 as sorted (prime, exponent) pairs; the
/// primes are probable primes (Miller-Rabin to 20 bases: proven below
/// 3.3e24).  A composite is never reported as a prime: one that cannot be
/// split (beyond 1024 bits, where rho and ECM do not apply) is an error.
pub fn factor(n: &BigInt) -> Result<Vec<(BigInt, u32)>, String> {
    factor_typed(n).map_err(|e| e.to_string())
}

/// factor, with a memory refusal kept typed.
pub fn factor_typed(n: &BigInt) -> Result<Vec<(BigInt, u32)>, FactorError> {
    let mut n = n.abs();
    let mut out: Vec<(BigInt, u32)> = vec![];
    let push = |p: BigInt, out: &mut Vec<(BigInt, u32)>| {
        if let Some(e) = out.iter_mut().find(|(q, _)| *q == p) {
            e.1 += 1;
        } else {
            out.push((p, 1));
        }
    };
    for p in crate::arith::primes_up_to(TRIAL_BOUND) {
        let bp = BigInt::from(p);
        if &bp * &bp > n {
            break;
        }
        while (&n % p).is_zero() {
            n /= p;
            push(bp.clone(), &mut out);
        }
    }
    let mut stack = vec![];
    if n > BigInt::one() {
        stack.push(n);
    }
    while let Some(m) = stack.pop() {
        sagebrush_interrupt::check();
        if is_probable_prime(&m) {
            push(m, &mut out);
        } else if let Some(d) = split(&m)? {
            stack.push(&m / &d);
            stack.push(d);
        } else {
            return Err(FactorError::Message(format!("cannot factor a composite of {} bits: rho and ECM work on at most 1024 bits", m.bits())));
        }
    }
    out.sort();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn factors() {
        let n: BigInt = "1000000000000000000000000000000000000321".parse().unwrap();
        assert_eq!(factor(&n).unwrap(), vec![(n.clone(), 1)]);
        let p: BigInt = "1000000007".parse().unwrap();
        let q: BigInt = "998244353".parse().unwrap();
        let m = &p * &q * &q * BigInt::from(12);
        assert_eq!(factor(&m).unwrap(), vec![(BigInt::from(2), 2), (BigInt::from(3), 1), (q, 2), (p, 1)]);
        assert!(!is_probable_prime(&"3825123056546413051".parse().unwrap()));
        // Arnault's 1318-bit strong pseudoprime to the first 20 prime
        // bases, p (313 (p - 1) + 1) (353 (p - 1) + 1): composite
        let p: BigInt = "29674495668685510550154174642905332730771991799853043350995075531276838753171770199594238596428121188033664754218345562493168782883".parse().unwrap();
        let arnault = &p * (&p * 313u32 - 312u32) * (&p * 353u32 - 352u32);
        assert!(!is_probable_prime(&arnault));
        // strong Lucas pseudoprimes are caught by base 2 and vice versa;
        // primes pass: 2^127 - 1, 2^521 - 1, 10^100 + 267
        for s in ["170141183460469231731687303715884105727", "6864797660130609714981900799081393217269435300143305409394463459185543183397656052122559640661454554977296311391480858037121987999716643812574028291115057151"] {
            assert!(is_probable_prime(&s.parse().unwrap()), "{}", s);
        }
        assert!(is_probable_prime(&(num_traits::pow(BigInt::from(10), 100) + 267u32)));
        assert!(!is_probable_prime(&(num_traits::pow(BigInt::from(10), 100) + 1u32)));
    }

    // A composite that cannot be split is an error, never a "prime" (the correctness review's
    // audit, F1: (2^521 - 1)(2^607 - 1) came back as one prime factor).
    #[test]
    fn unsplittable_composite_is_an_error() {
        let one = BigInt::one();
        let n = ((&one << 521usize) - &one) * ((&one << 607usize) - &one);
        assert!(!is_probable_prime(&n));
        let e = factor(&n).unwrap_err();
        assert!(e.contains("1128 bits"), "{}", e);
    }

    // Composites in the quadratic sieve's range, balanced and not, through
    // the whole pipeline.
    #[test]
    fn factors_in_the_sieve_range() {
        // 2^80 - 65 and 2^80 - 143; 2^61 - 1 and 2^89 - 1 and 2^31 - 1;
        // 1000003^2 times 2^89 - 1
        let cases: [&[(&str, u32)]; 3] = [
            &[("1208925819614629174706033", 1), ("1208925819614629174706111", 1)],
            &[("2147483647", 1), ("2305843009213693951", 1), ("618970019642690137449562111", 1)],
            &[("1000003", 2), ("618970019642690137449562111", 1)],
        ];
        for want in cases {
            let want: Vec<(BigInt, u32)> = want.iter().map(|&(p, e)| (p.parse().unwrap(), e)).collect();
            let n: BigInt = want.iter().map(|(p, e)| p.pow(*e)).product();
            assert!((super::super::siqs::MIN_BITS..=super::super::siqs::MAX_BITS).contains(&(n.bits() as u64)));
            assert_eq!(factor(&n).unwrap(), want);
        }
    }

    // The curves before the sieve: rows by rising size within the sieve's
    // range, each a prefix of ECM's schedule, and no level's count falling
    // from one row to the next.
    #[test]
    fn the_curves_before_the_sieve_are_prefixes_that_only_grow() {
        use super::super::{ecm::SCHEDULE, siqs};
        let mut last = (0u64, [0usize; 3]);
        for &(bits, curves) in &ECM_BEFORE_SIQS {
            assert!(bits > last.0 && (siqs::MIN_BITS..=siqs::MAX_BITS).contains(&bits), "{}", bits);
            for i in 0..3 {
                assert!(last.1[i] <= curves[i] && curves[i] <= SCHEDULE[i].1, "{} {:?}", bits, curves);
                // a level's curves only after all of the level before
                assert!(i == 0 || curves[i] == 0 || curves[i - 1] == SCHEDULE[i - 1].1, "{} {:?}", bits, curves);
            }
            assert!(curves[0] > 0, "{}", bits);
            assert_eq!(ecm_before_siqs(bits), curves);
            assert_eq!(ecm_before_siqs(bits - 1), last.1);
            last = (bits, curves);
        }
        assert_eq!(ecm_before_siqs(0), [0; 3]);
        assert_eq!(ecm_before_siqs(u64::MAX), last.1);
    }

    // Products of a prime of 46 or 51 bits and a larger one, of 180 and 229
    // bits: rho misses the smaller prime and the row's curves find it.
    // (That split runs those curves ahead of the sieve is
    // tests/ecm_before_siqs.rs, where the sieve's memory is refused.)
    #[test]
    fn a_small_factor_is_found_before_the_sieve() {
        for (p, q) in [
            ("63251524347899", "19301064408968898394999248048777355461029"),
            ("1979240203023137", "339523361269877773000899833385089833515920254567181273"),
        ] {
            let (p, q): (BigInt, BigInt) = (p.parse().unwrap(), q.parse().unwrap());
            let n = &p * &q;
            let nu = n.to_biguint().unwrap();
            assert_eq!(super::super::ecm::rho(&nu, RHO_ITERS, RHO_SEED), None);
            let g = super::super::ecm::ecm_curves(&nu, ECM_SEED, &ecm_before_siqs(n.bits() as u64));
            assert_eq!(g.map(BigInt::from), Some(p.clone()), "{}", n);
            assert_eq!(factor(&n).unwrap(), vec![(p, 1), (q, 1)]);
        }
    }

    // Every factor reported is a probable prime and the product is n.
    #[test]
    fn factors_are_prime_and_multiply_back() {
        for s in ["340282366920938463463374607431768211457", "1000000016000000063", "18446744073709551617", "99999999999999999999999999999999"] {
            let n: BigInt = s.parse().unwrap();
            let f = factor(&n).unwrap();
            let mut prod = BigInt::one();
            for (p, e) in &f {
                assert!(is_probable_prime(p), "{} in {}", p, s);
                prod *= p.pow(*e);
            }
            assert_eq!(prod, n);
        }
    }
}
