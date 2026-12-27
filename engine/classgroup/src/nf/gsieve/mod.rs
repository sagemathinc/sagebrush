//! Discrete logarithms in the subgroup of prime order ell of (Z/p)^* by
//! index calculus over an imaginary quadratic field (the Gaussian integer
//! method), for a prime p of at most MAX_BITS bits.
//!
//! K = Q(sqrt(D)) is the first of the nine imaginary quadratic fields of
//! class number one in which p splits, f its defining polynomial and m a
//! root of f modulo p, so that omega -> m is a ring homomorphism from K's
//! integers to Z/p.  (T, V) is a shortest vector of the lattice T + V m = 0
//! (mod p): |T| and |V| are about sqrt(p).  For coprime c1 and c2,
//!     V (c1 + c2 m) = c1 V - c2 T (mod p),
//! an integer of about sqrt(p) on the right and the image of an element of
//! norm c1^2 + ... on the left.  Where both are smooth, the logarithms of
//! the rational primes, of the prime ideals of degree one and of V satisfy
//! a linear relation modulo ell (the field's units are roots of unity, whose
//! logarithms are 0 modulo a prime ell > 3).
//!
//! The steps: setup.rs chooses the field, m and (T, V); factorbase.rs lists
//! the primes; sieve.rs finds the pairs (c1, c2) by a line sieve on both
//! sides at once; linalg.rs solves the relations modulo ell; descent.rs
//! scales the solution so that the base's logarithm is 1 and writes the
//! target as a product of primes whose logarithms are known.
//!
//! From D. Coppersmith, A. M. Odlyzko and R. Schroeppel, "Discrete
//! logarithms in GF(p)" (1986); B. A. LaMacchia and A. M. Odlyzko,
//! "Computation of discrete logarithms in prime fields" (1991); R. Crandall
//! and C. Pomerance, "Prime Numbers: A Computational Perspective", section
//! 6.4.  The code is C. Swenson's rust-gsieve (MIT OR Apache-2.0), written
//! clean-room from those papers for Sagebrush, with the engine's Stop checks
//! and memory ledger (see NOTICE.md).

pub mod descent;
pub mod factorbase;
pub mod factorization;
pub mod held;
pub mod linalg;
pub mod modarith;
pub mod params;
pub mod relations;
pub mod setup;
pub mod sieve;
pub mod u256;

use factorbase::FactorBase;
use num_traits::Zero;
use sagebrush_bigint::BigUint;
use sagebrush_ledger::EngineError;
use u256::U256;

/// Maximum bit length of p: |T|, |V| and c1 V - c2 T fit in i128, and norms
/// fit in u64.
pub const MAX_BITS: u64 = 208;
/// Minimum bit length of p supported by the parameter table.
pub const MIN_BITS: u64 = 24;
/// Attempts made, each with a larger factor base and search box.
const ATTEMPTS: u32 = 4;
/// Relations collected beyond the unknowns.
const EXTRA: usize = 80;
/// Maximum number of random multiples h * g^k tried during target descent.
const DESCENT_TRIES: u64 = 3_000_000;

/// Why a run produced no logarithm.  The caller propagates `Memory` (a ledger
/// `Refusal`) and falls back to another method on the remaining variants.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GsieveError {
    NoFieldFound,
    InsufficientRelations,
    RankDeficient,
    Internal(String),
    Memory(EngineError),
}

impl From<EngineError> for GsieveError {
    fn from(e: EngineError) -> Self {
        GsieveError::Memory(e)
    }
}

impl std::fmt::Display for GsieveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            GsieveError::NoFieldFound => write!(f, "no imaginary quadratic field of class number one splits p"),
            GsieveError::InsufficientRelations => write!(f, "too few relations"),
            GsieveError::RankDeficient => write!(f, "the relations do not determine the logarithms"),
            GsieveError::Internal(s) => write!(f, "internal error: {s}"),
            GsieveError::Memory(e) => write!(f, "{e}"),
        }
    }
}

/// Overrides for `params::initial` (used in tests and tuning) and the sieve's
/// cache-block size.
#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// The two sides' sieve blocks together take 2^l1_cache_bits bytes
    /// (sieve::L1_CACHE_BITS; values outside it use
    /// sieve::DEFAULT_L1_CACHE_BITS).
    pub l1_cache_bits: u32,
    /// The factor base's bound.
    pub fb_bound: Option<u64>,
    /// c1 is sieved over [1, c1max].
    pub c1max: Option<u64>,
    /// c2 is sieved over [-c2max, c2max].
    pub c2max: Option<u64>,
}

impl Default for Options {
    fn default() -> Self {
        Options { l1_cache_bits: sieve::DEFAULT_L1_CACHE_BITS, fb_bound: None, c1max: None, c2max: None }
    }
}

/// What a run did.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// the attempts made: 1 unless one failed
    pub attempts: u32,
    /// the field's discriminant
    pub disc: i64,
    /// the last attempt's factor-base bound and search box
    pub b: u64,
    pub c1max: u64,
    pub c2max: u64,
    /// its unknowns and the relations collected for them
    pub unknowns: usize,
    pub relations: usize,
    /// the most bytes charged at once, and the most reserved with the ledger
    pub charged: u64,
    pub reserved: u64,
}

/// Whether `log` applies to `p` and `ell`: `p` has `MIN_BITS..=MAX_BITS` bits,
/// `ell > 3` divides `p - 1` once, and `p` splits in one of the nine
/// class-number-one fields.  (Whether it is faster than rho is the caller's
/// check.)
pub fn applies(p: &BigUint, ell: &BigUint) -> bool {
    let bits = p.bits() as u64;
    if !(MIN_BITS..=MAX_BITS).contains(&bits) || *ell <= BigUint::from(3u32) {
        return false;
    }
    let n = p - BigUint::from(1u32);
    if !(&n % ell).is_zero() || (&(n / ell) % ell).is_zero() {
        return false;
    }
    U256::from_biguint(p).is_some_and(|pu| setup::choose_field(pu).is_some())
}

/// Returns x in [0, ell) with g^x = h modulo p, for p an odd prime, ell a
/// prime, g of order ell and h a power of g (checked by the caller), when
/// applies(p, ell) holds. Returns Ok(None) when gsieve does not apply or no
/// attempt succeeds, so the caller can run another method. Reserves memory
/// from the engine's ledger as needed, returning Err on EngineError::Memory;
/// Stop interrupts the run.
pub fn log(h: &BigUint, g: &BigUint, p: &BigUint, ell: &BigUint) -> Result<Option<BigUint>, EngineError> {
    log_with(h, g, p, ell, &Options::default(), &mut Stats::default())
}

/// Like `log`, taking explicit `Options` and recording run counts in `stats`.
pub fn log_with(h: &BigUint, g: &BigUint, p: &BigUint, ell: &BigUint, opts: &Options, stats: &mut Stats) -> Result<Option<BigUint>, EngineError> {
    #[cfg(test)]
    crate::nf::siqs::tests::ledger_total();
    if !applies(p, ell) {
        return Ok(None);
    }
    let (Some(pu), Some(gu), Some(hu), Some(lu)) = (U256::from_biguint(p), U256::from_biguint(g), U256::from_biguint(h), U256::from_biguint(ell)) else {
        return Ok(None);
    };
    match solve(hu, gu, pu, lu, opts, stats) {
        Ok(x) => Ok(Some(x.to_biguint())),
        Err(GsieveError::Memory(e)) => Err(e),
        Err(_) => Ok(None),
    }
}

fn solve(h: U256, g: U256, p: U256, ell: U256, opts: &Options, stats: &mut Stats) -> Result<U256, GsieveError> {
    // (the first chunk is reserved before setup allocates anything)
    let mut first_held = Some(held::Held::new()?);
    let n = p.wrapping_sub(U256::ONE);
    let mut par = params::initial(p.bits() as u64);
    if let Some(b) = opts.fb_bound {
        par.b = b;
    }
    if let Some(c) = opts.c1max {
        par.c1max = c;
    }
    if let Some(c) = opts.c2max {
        par.c2max = c;
    }
    let setup = setup::build_setup(p)?;
    stats.disc = setup.field.d;
    let mut last = GsieveError::InsufficientRelations;
    for _ in 0..ATTEMPTS {
        if !box_fits(&setup, &par) {
            break;
        }
        sagebrush_interrupt::check_coarse();
        stats.attempts += 1;
        (stats.b, stats.c1max, stats.c2max) = (par.b, par.c1max, par.c2max);
        // (an attempt's memory is released when it ends)
        let mut held = match first_held.take() {
            Some(h) => h,
            None => held::Held::new()?,
        };
        let res = run_attempt(h, g, p, n, ell, &setup, &par, opts.l1_cache_bits, &mut held, stats);
        stats.charged = stats.charged.max(held.peak());
        stats.reserved = stats.reserved.max(held.reserved());
        drop(held);
        match res {
            // (the caller checks it too; here a wrong one is another attempt)
            Ok(x) if g.pow_mod(x, p) == h => return Ok(x),
            Ok(_) => last = GsieveError::Internal("the logarithm found does not check".into()),
            Err(GsieveError::Memory(e)) => return Err(GsieveError::Memory(e)),
            Err(e) => last = e,
        }
        par = params::escalate(&par);
    }
    Err(last)
}

/// Whether the sieve's i128 arithmetic holds every value of the box:
/// |c1 V - c2 T| <= c1max |V| + c2max |T| over c1 in [1, c1max] and c2 in
/// [-c2max, c2max].
fn box_fits(setup: &setup::Setup, par: &params::Params) -> bool {
    let (t, v) = (setup.t_coef.unsigned_abs(), setup.v_coef.unsigned_abs());
    let rat = (par.c1max as u128).checked_mul(v).zip((par.c2max as u128).checked_mul(t));
    rat.and_then(|(a, b)| a.checked_add(b)).is_some_and(|m| m <= i128::MAX as u128)
}

#[allow(clippy::too_many_arguments)]
fn run_attempt(
    h: U256,
    g: U256,
    p: U256,
    n: U256,
    ell: U256,
    setup: &setup::Setup,
    par: &params::Params,
    l1_cache_bits: u32,
    held: &mut held::Held,
    stats: &mut Stats,
) -> Result<U256, GsieveError> {
    let fb = FactorBase::build(&setup.field, par.b, par.b, held)?;
    let unknowns = fb.indep_cols();
    // (a large prime is below the square of the bound: a cofactor that
    // small is prime without a test)
    let lp_bound = if par.lp_mult > 0 {
        par.b.saturating_mul(par.lp_mult).min(par.b.saturating_mul(par.b).saturating_sub(1))
    } else {
        0
    };
    let mut rels = sieve::collect_relations_sieve_lp(setup, &fb, par.c1max, par.c2max, unknowns + EXTRA, l1_cache_bits, lp_bound, held)?;
    (stats.unknowns, stats.relations) = (unknowns, rels.len());
    if rels.len() < unknowns {
        return Err(GsieveError::InsufficientRelations);
    }
    relations::eliminate_split_ideals(&fb, &mut rels, held)?;
    relations::ramified_triple_relations(&fb, &mut rels, held)?;
    let table = descent::build_log_table(&rels, &fb, setup, g, p, n, ell, held)?;
    // (the relations are no longer needed while descending the target)
    let rel_bytes = held::bytes::<relations::Relation>(rels.capacity())
        + rels.iter().map(|r| held::bytes::<(usize, i64)>(r.capacity())).sum::<u64>();
    drop(rels);
    held.give(rel_bytes);
    descent::descend_log_mod_ell(h, g, p, n, setup, &table, &fb, DESCENT_TRIES, held)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use super::descent::SplitMix64;
    use super::held::Held;
    use crate::nf::factor::is_probable_prime;
    use sagebrush_bigint::BigInt;

    /// A reservation for a test, on the test binary's ledger total.
    pub(crate) fn held() -> Held {
        crate::nf::siqs::tests::ledger_total();
        Held::new().unwrap()
    }

    fn prime(n: U256) -> bool {
        is_probable_prime(&BigInt::from(n.to_biguint()))
    }

    /// A safe prime p = 2 q + 1 of `bits` bits, the element 4 of order q
    /// (or 9, where 4 is the target's base), a logarithm x and g^x.
    pub(crate) fn planted(bits: u32, seed: u64) -> (U256, U256, U256, U256, U256) {
        let mut rng = SplitMix64::new(seed ^ ((bits as u64) << 40) ^ 0x5173_a2f0);
        let half = U256::ONE.shl(bits - 2);
        let (p, q) = loop {
            let mut q = half.wrapping_add(half.random_below(&mut rng));
            q.0[0] |= 1;
            let p = q.shl1().0.wrapping_add(U256::ONE);
            if [3u64, 5, 7, 11, 13].iter().all(|&s| q.rem_u64(s) != 0 && p.rem_u64(s) != 0) && prime(q) && prime(p) {
                break (p, q);
            }
        };
        let g = U256::from_u64(4);
        let x = q.wrapping_sub(U256::ONE).random_below(&mut rng).wrapping_add(U256::ONE);
        (p, q, g, x, g.pow_mod(x, p))
    }

    fn solves(bits: u32, seed: u64) -> Stats {
        let (p, q, g, x, h) = planted(bits, seed);
        assert_eq!(p.bits(), bits);
        let mut st = Stats::default();
        let got = log_with(&h.to_biguint(), &g.to_biguint(), &p.to_biguint(), &q.to_biguint(), &Options::default(), &mut st);
        assert_eq!(got, Ok(Some(x.to_biguint())), "{} bits, seed {}", bits, seed);
        st
    }

    // Safe primes of 24 to 96 bits: one, two and (from 65 bits) wider limbs
    // for p and ell, with and without large primes (from 92 bits).
    #[test]
    fn logarithms_modulo_safe_primes() {
        for bits in [24u32, 32, 40, 48, 56, 64, 65, 72, 80, 96] {
            for seed in 1..=2 {
                let st = solves(bits, seed);
                assert!(st.attempts >= 1 && st.relations >= st.unknowns, "{} bits: {:?}", bits, st);
            }
        }
    }

    // 128 bits, where the target is written over the factor base by
    // special-q descent, and a 129-bit p: three limbs.
    #[test]
    fn logarithms_with_descent() {
        solves(128, 1);
        solves(129, 2);
    }

    // ell a factor of p - 1 well below p: p = c ell + 1 of 80 bits with ell
    // of 40, and of 100 bits with ell of 64.
    #[test]
    fn a_subgroup_below_the_group() {
        for (pbits, lbits) in [(80u32, 40u32), (100, 64)] {
            let mut rng = SplitMix64::new(pbits as u64);
            let (p, ell, c) = loop {
                let mut ell = U256::ONE.shl(lbits - 1).wrapping_add(U256::ONE.shl(lbits - 1).random_below(&mut rng));
                ell.0[0] |= 1;
                let mut c = U256::ONE.shl(pbits - lbits - 1).wrapping_add(U256::ONE.shl(pbits - lbits - 1).random_below(&mut rng));
                c.0[0] &= !1;
                let Some(p) = c.checked_mul(ell).and_then(|v| v.checked_add(U256::ONE)) else { continue };
                if p.bits() == pbits && prime(ell) && prime(p) && !c.rem(ell).is_zero() && setup::choose_field(p).is_some() {
                    break (p, ell, c);
                }
            };
            let g = (2u64..).map(|t| U256::from_u64(t).pow_mod(c, p)).find(|g| !g.is_one()).unwrap();
            let x = ell.random_below(&mut rng);
            let h = g.pow_mod(x, p);
            assert_eq!(log(&h.to_biguint(), &g.to_biguint(), &p.to_biguint(), &ell.to_biguint()), Ok(Some(x.to_biguint())), "{} {}", pbits, lbits);
        }
    }

    // A base that is not smooth: a prime beyond the factor base, of order
    // ell, so that the solution is scaled by a search.
    #[test]
    fn a_base_that_is_not_smooth() {
        let (p, q, _, x, _) = planted(48, 3);
        let mut g = U256::from_u64(140737488355789).rem(p);
        while !prime(g) || g.pow_mod(q, p) != U256::ONE {
            g = g.wrapping_add(U256::from_u64(2));
        }
        let h = g.pow_mod(x, p);
        assert_eq!(log(&h.to_biguint(), &g.to_biguint(), &p.to_biguint(), &q.to_biguint()), Ok(Some(x.to_biguint())));
    }

    // The box of every attempt fits the sieve's i128 arithmetic at MAX_BITS,
    // and a box that does not fit ends the run with no attempt and no
    // logarithm (the caller then runs rho).
    #[test]
    fn the_box_fits_the_arithmetic() {
        let (p, q, g, _, h) = planted(MAX_BITS as u32, 1);
        assert!(applies(&p.to_biguint(), &q.to_biguint()));
        let setup = setup::build_setup(p).unwrap();
        let mut par = params::initial(MAX_BITS);
        for _ in 0..ATTEMPTS {
            assert!(box_fits(&setup, &par), "{:?}", par);
            par = params::escalate(&par);
        }
        // (|T| is about 2^104, so c2max |T| passes 2^127)
        let opts = Options { c2max: Some(1 << 40), ..Options::default() };
        let mut st = Stats::default();
        let got = log_with(&h.to_biguint(), &g.to_biguint(), &p.to_biguint(), &q.to_biguint(), &opts, &mut st);
        assert_eq!((got, st.attempts), (Ok(None), 0));
    }

    // Where it does not apply: p outside MIN_BITS to MAX_BITS, ell <= 3, ell
    // not dividing p - 1, ell^2 dividing p - 1, and a p that no field splits.
    #[test]
    fn where_it_does_not_apply() {
        let b = |s: &str| s.parse::<BigUint>().unwrap();
        // 23 bits
        assert!(!applies(&b("4194319"), &b("2097159")));
        // 2^255 - 19 has 255 bits
        let p255 = (BigUint::from(1u32) << 255usize) - BigUint::from(19u32);
        assert!(!applies(&p255, &b("65147")));
        let (p, q, ..) = planted(40, 1);
        let (p, q) = (p.to_biguint(), q.to_biguint());
        assert!(applies(&p, &q));
        assert!(!applies(&p, &BigUint::from(2u32)));
        assert!(!applies(&p, &BigUint::from(3u32)));
        assert!(!applies(&p, &(&q + BigUint::from(2u32))));
        // p = 28 * 1000003^2 + 1 is prime: ell^2 divides p - 1
        assert!(is_probable_prime(&BigInt::from(b("28000168000253"))));
        assert!(!applies(&b("28000168000253"), &b("1000003")));
        assert_eq!(log(&b("5"), &b("4"), &b("28000168000253"), &b("1000003")), Ok(None));
        // a safe prime of 129 bits that is inert in all nine fields
        let (p, q, ..) = planted(129, 1);
        assert!(setup::R_LIST.iter().all(|&r| u256::kronecker_i64_u256(if r.rem_euclid(4) == 1 { r } else { 4 * r }, p) == -1));
        assert!(!applies(&p.to_biguint(), &q.to_biguint()));
        assert_eq!(log(&b("16"), &b("4"), &p.to_biguint(), &q.to_biguint()), Ok(None));
    }
}
