//! Discrete logarithms in the subgroup of prime order q of (Z/p)^*, for an
//! odd prime p of at most 1024 bits: the x in [0, q) with g^x = h.
//!
//! Below SCAN_BELOW the powers of g are tried in turn.  For larger q, dlog
//! tries a short prefix of powers and runs index calculus over an imaginary
//! quadratic field (nf/gsieve, subexponential in p) whenever p has at most
//! 208 bits, splits in one of the nine fields of class number one, q > 3
//! divides p - 1 once, and q >= gsieve_min_qbits(p.bits()).  Otherwise
//! (smaller q where rho finishes sooner, q^2 dividing p - 1, p inert in all
//! nine fields or above 208 bits, or a failed sieve), it tries about
//! sqrt(q) / 2^SCAN_FIRST_SHIFT powers and runs Pollard's rho, whose expected
//! time does not depend on x.
//!
//! In rho, a walk y -> y M_i moves through products g^a h^b: i is a function
//! of y alone, and the M_i = g^(a_i) h^(b_i) are WALKS fixed elements
//! (Teske's r-adding walk), so the exponents of y are known from how often
//! each M_i was used.  A walk comes back to a point it has been at, and two
//! ways of writing one point as g^a h^b give x.  Only distinguished points
//! are stored and compared: those whose mixed low limb ends in d zero bits,
//! with d chosen so that about 2^TABLE_BITS of them are met.  The table's
//! size then does not depend on q, and a repeat is seen at most about 2^d
//! steps after it happens.  A walk that goes round a cycle with no
//! distinguished point on it is noticed by its length, and the cycle itself
//! is the repeat.  About sqrt(pi q / 2) products are expected.
//!
//! From J. M. Pollard, "Monte Carlo methods for index computation (mod p)"
//! (1978); E. Teske, "Speeding up Pollard's rho method for computing
//! discrete logarithms" (1998); P. C. van Oorschot and M. J. Wiener,
//! "Parallel collision search with cryptanalytic applications" (1999); and,
//! for the index calculus, Coppersmith, Odlyzko and Schroeppel (1986) and
//! LaMacchia and Odlyzko (1991) (nf/gsieve).

use super::ecm::{Mont, E};
use super::factor::{is_probable_prime, FactorError};
use super::gsieve;
use num_integer::Integer;
use num_traits::{One, ToPrimitive, Zero};
use sagebrush_bigint::{BigInt, BigUint};
use std::collections::HashMap;

/// A subgroup of order below this is scanned: fewer products than this.
pub const SCAN_BELOW: u64 = 1 << 16;
/// Before rho, x is looked for below about sqrt(q) / 2^SCAN_FIRST_SHIFT:
/// an eighth of the square root, where rho is expected to take sqrt(pi q /
/// 2) products, about ten times as many.
const SCAN_FIRST_SHIFT: u64 = 3;
/// Before index calculus, x is looked for below
/// 2^min(gsieve_min_qbits / 2 - SCAN_FIRST_SHIFT, SCAN_SIEVE_BITS), so that
/// a small x is found at once and the scan is a small part of the sieve's
/// time at every p.
const SCAN_SIEVE_BITS: u64 = 20;
/// The elements a walk multiplies by.  Teske found walks over 16 or more to
/// take about as many steps as a random map; the top 5 bits of the mixed
/// low limb choose among 32.
const WALKS: usize = 32;
/// About 2^TABLE_BITS distinguished points are expected.
const TABLE_BITS: u64 = 10;
/// The points kept at most: one more and d grows by one, which drops half.
const TABLE_MAX: usize = 1 << 12;
/// A walk that meets no distinguished point in TRAP times the expected 2^d
/// steps is taken to be in a cycle without one.
const TRAP: u64 = 64;
/// The most zero bits a distinguished point is asked for: they stay below
/// the 5 bits that choose the multiplier.
const D_MAX: u32 = 58;
/// An odd multiplier that spreads the bits of a low limb: 2^64 over the
/// golden ratio (Knuth's multiplicative hashing).
const MIX: u64 = 0x9E37_79B9_7F4A_7C15;
/// The seed of the walks' exponents.  It is fixed, as rho's and ECM's are
/// in factor.rs: the engine has no source of entropy, and a fixed seed
/// makes a run repeatable.
const SEED: u64 = 0x243F_6A88_85A3_08D3;

/// What a run did: the powers of g tried in turn, sieve counts if index
/// calculus ran, and for Pollard's rho the walks' products, the
/// distinguished points met, the walks started, the cycles without a
/// distinguished point gone round, and at the end d and the points in the
/// table.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub scanned: u64,
    pub steps: u64,
    pub points: u64,
    pub walks: u32,
    pub cycles: u32,
    pub d: u32,
    pub table: usize,
    pub sieve: Option<gsieve::Stats>,
}

/// Minimum bit length of q for which dlog tries index calculus modulo a
/// `pbits`-bit prime p before Pollard's rho: below this, rho finishes sooner
/// in about sqrt(pi q / 2) products.
pub fn gsieve_min_qbits(pbits: u64) -> u64 {
    const CROSS: [(u64, u64); 11] = [
        (56, 34),
        (64, 36),
        (80, 41),
        (96, 46),
        (112, 49),
        (128, 51),
        (144, 55),
        (160, 58),
        (176, 61),
        (192, 64),
        (208, 67),
    ];
    if pbits <= CROSS[0].0 {
        return CROSS[0].1;
    }
    for w in CROSS.windows(2) {
        let ((p0, q0), (p1, q1)) = (w[0], w[1]);
        if pbits <= p1 {
            return q0 + ((q1 - q0) * (pbits - p0) + (p1 - p0) / 2) / (p1 - p0);
        }
    }
    CROSS[CROSS.len() - 1].1
}

/// The x in [0, q) with g^x = h modulo p, for p an odd prime of at most
/// 1024 bits, q a prime below p, g of order q and h a power of g.  h and g
/// are taken modulo p.  Each of those conditions is checked first and is an
/// error if false (the primes by Baillie-PSW beyond 2^64), so the search
/// always has an answer to find, and the x returned is checked.  The same
/// arguments give the same error every time.  Index calculus's time grows
/// subexponentially in p and rho's as sqrt(q), with nothing but Stop to end
/// either early: Stop interrupts it.
pub fn dlog(h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint) -> Result<BigUint, String> {
    dlog_typed(h, g, p, q).map_err(|e| e.to_string())
}

/// dlog, with a memory refusal from index calculus kept typed.
pub fn dlog_typed(h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint) -> Result<BigUint, FactorError> {
    dlog_with_typed(h, g, p, q, SEED, &mut Stats::default())
}

/// dlog with the walks' seed given and what the run did reported: `stats`
/// is cleared first, so it holds this run alone, and is left cleared by an
/// argument that fails its check.
pub fn dlog_with(h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint, seed: u64, stats: &mut Stats) -> Result<BigUint, String> {
    dlog_with_typed(h, g, p, q, seed, stats).map_err(|e| e.to_string())
}

/// dlog_with, with a memory refusal kept typed.
pub fn dlog_with_typed(h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint, seed: u64, stats: &mut Stats) -> Result<BigUint, FactorError> {
    #[cfg(test)]
    crate::nf::siqs::tests::ledger_total();
    solve(h, g, p, q, seed, TABLE_BITS, TABLE_MAX, true, stats)
}

/// As dlog_with, using only the scan and Pollard's rho (no index calculus).
pub fn dlog_rho_with(h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint, seed: u64, stats: &mut Stats) -> Result<BigUint, String> {
    solve(h, g, p, q, seed, TABLE_BITS, TABLE_MAX, false, stats).map_err(|e| e.to_string())
}

#[allow(clippy::too_many_arguments)]
fn solve(
    h: &BigUint,
    g: &BigUint,
    p: &BigUint,
    q: &BigUint,
    seed: u64,
    table_bits: u64,
    table_max: usize,
    allow_sieve: bool,
    stats: &mut Stats,
) -> Result<BigUint, FactorError> {
    *stats = Stats::default();
    let m = match Mont::new(p) {
        Some(m) if is_probable_prime(&BigInt::from(p.clone())) => m,
        _ => return Err("dlog: p must be an odd prime of at most 1024 bits".into()),
    };
    // (the order of an element divides p - 1: a q from p up is refused
    // before the test of its primality, whose time grows with its size)
    if q >= p || !is_probable_prime(&BigInt::from(q.clone())) {
        return Err("dlog: q must be a prime below p".into());
    }
    let (gm, hm, one) = (m.to_mont(g), m.to_mont(h), m.one());
    // (g^q = 1 with g not 1 and q prime: the order is q)
    if gm == one || m.pow(&gm, q) != one {
        return Err("dlog: g must have order q modulo p".into());
    }
    // ((Z/p)^* is cyclic, so its elements with h^q = 1 are the powers of g)
    if m.pow(&hm, q) != one {
        return Err("dlog: h is not a power of g modulo p".into());
    }
    // (x = 0 and x = 1 are seen at once)
    if hm == one {
        return Ok(BigUint::zero());
    }
    if hm == gm {
        return Ok(BigUint::one());
    }
    let x = match q.to_u64() {
        Some(q) if q < SCAN_BELOW => {
            let mut y = one;
            scan_from(&m, &gm, &hm, &mut y, 0, q, stats).unwrap_or_default()
        }
        _ => {
            let mut y = one;
            let first_rho = 1u64 << (q.bits() / 2).saturating_sub(SCAN_FIRST_SHIFT).min(63);
            let pbits = p.bits() as u64;
            let qbits = q.bits() as u64;
            let use_sieve = allow_sieve && qbits >= gsieve_min_qbits(pbits) && gsieve::applies(p, q);
            if use_sieve {
                let first_sieve = 1u64 << (gsieve_min_qbits(pbits) / 2).saturating_sub(SCAN_FIRST_SHIFT).min(SCAN_SIEVE_BITS);
                if let Some(x) = scan_from(&m, &gm, &hm, &mut y, 0, first_sieve, stats) {
                    x
                } else {
                    let (hr, gr) = (h % p, g % p);
                    let mut sst = gsieve::Stats::default();
                    // (if the ledger rejects the reservation, return the error instead of falling back to rho)
                    let got = gsieve::log_with(&hr, &gr, p, q, &gsieve::Options::default(), &mut sst).map_err(|e| match e {
                        sagebrush_ledger::EngineError::Memory(r) => FactorError::Memory(r),
                        e => FactorError::Message(e.to_string()),
                    })?;
                    stats.sieve = Some(sst);
                    match got {
                        Some(x) => x,
                        None => match scan_from(&m, &gm, &hm, &mut y, first_sieve, first_rho, stats) {
                            Some(x) => x,
                            None => rho(&m, &gm, &hm, q, seed, table_bits, table_max, stats),
                        },
                    }
                }
            } else {
                match scan_from(&m, &gm, &hm, &mut y, 0, first_rho, stats) {
                    Some(x) => x,
                    None => rho(&m, &gm, &hm, q, seed, table_bits, table_max, stats),
                }
            }
        }
    };
    if m.pow(&gm, &x) != hm {
        return Err("dlog: internal error (the logarithm found does not check)".into());
    }
    Ok(x)
}

/// The products between two checks for Stop: fewer for a longer modulus,
/// whose products take longer (their time grows as the square of the limbs).
fn batch(m: &Mont) -> u64 {
    let k = m.limbs() as u64;
    (2048 / (k * k)).clamp(8, 1024)
}

/// The least x in [start, stop) with g^x = h, starting from y = g^start;
/// y is left at g^stop if there is none.
fn scan_from(m: &Mont, g: &E, h: &E, y: &mut E, mut x: u64, stop: u64, stats: &mut Stats) -> Option<BigUint> {
    let batch = batch(m);
    while x < stop {
        sagebrush_interrupt::check();
        let b = batch.min(stop - x);
        if let Some(i) = scan_steps(m, g, h, y, b) {
            stats.scanned += i;
            return Some(BigUint::from(x + i));
        }
        stats.scanned += b;
        x += b;
    }
    None
}

/// The first i below n with y g^i = h, if any; y is left at y g^n if not.
/// (A function of its own, never inlined, as steps is.)
#[inline(never)]
fn scan_steps(m: &Mont, g: &E, h: &E, y: &mut E, n: u64) -> Option<u64> {
    for i in 0..n {
        if *y == *h {
            return Some(i);
        }
        *y = m.mul(y, g);
    }
    None
}

fn rng(state: &mut u64) -> u64 {
    *state ^= *state << 13;
    *state ^= *state >> 7;
    *state ^= *state << 17;
    *state
}

/// An exponent in [0, q) from the generator's next words.
fn below(q: &BigUint, state: &mut u64) -> BigUint {
    let words: Vec<u64> = q.to_u64_digits().iter().map(|_| rng(state)).collect();
    BigUint::from_slice_u64(&words) % q
}

/// The mask of the low d bits.
fn low(d: u32) -> u64 {
    (1u64 << d) - 1
}

/// At most n steps of the walk from y, stopping at a distinguished point:
/// the steps taken, and whether y is one.  counts[i] is how often mult[i]
/// was used.
///
/// A function of its own, never inlined: a WebAssembly host optimizes a
/// function only between its calls, so a loop kept in one long call would
/// stay in the host's first, slow code.
#[inline(never)]
fn steps(m: &Mont, mult: &[E; WALKS], y: &mut E, counts: &mut [u64; WALKS], mask: u64, n: u64) -> (u64, bool) {
    for i in 1..=n {
        let j = (y[0].wrapping_mul(MIX) >> 59) as usize;
        *y = m.mul(y, &mult[j]);
        counts[j] += 1;
        if y[0].wrapping_mul(MIX) & mask == 0 {
            return (i, true);
        }
    }
    (n, false)
}

/// At most n steps of the walk from y, stopping when it is at `target`:
/// the steps taken, and whether it is there.
#[inline(never)]
fn steps_to(m: &Mont, mult: &[E; WALKS], y: &mut E, counts: &mut [u64; WALKS], target: &E, n: u64) -> (u64, bool) {
    for i in 1..=n {
        let j = (y[0].wrapping_mul(MIX) >> 59) as usize;
        *y = m.mul(y, &mult[j]);
        counts[j] += 1;
        if y == target {
            return (i, true);
        }
    }
    (n, false)
}

/// (sum of counts[i] a[i], sum of counts[i] b[i]) modulo q: the exponents
/// of g and h in the product of the multipliers used.
fn exponents(counts: &[u64; WALKS], ea: &[BigUint], eb: &[BigUint], q: &BigUint) -> (BigUint, BigUint) {
    let (mut a, mut b) = (BigUint::zero(), BigUint::zero());
    for ((&c, ai), bi) in counts.iter().zip(ea).zip(eb) {
        let c = BigUint::from(c);
        a += &c * ai;
        b += &c * bi;
    }
    (a % q, b % q)
}

/// The x with a + x b = a2 + x b2 modulo the prime q, for b not b2.
fn solve_for_x(a: &BigUint, b: &BigUint, a2: &BigUint, b2: &BigUint, q: &BigUint) -> BigUint {
    let qi = BigInt::from(q.clone());
    let den = BigInt::from(b2.clone()) - BigInt::from(b.clone());
    let num = BigInt::from(a.clone()) - BigInt::from(a2.clone());
    let inv = den.modinv(&qi).unwrap_or_default();
    (num * inv).mod_floor(&qi).to_biguint().unwrap_or_default()
}

/// The x in [0, q) with g^x = h, for g of prime order q >= SCAN_BELOW and h
/// a power of g.
#[allow(clippy::too_many_arguments)]
fn rho(m: &Mont, g: &E, h: &E, q: &BigUint, seed: u64, table_bits: u64, table_max: usize, stats: &mut Stats) -> BigUint {
    let k = m.limbs();
    let mut s = seed | 1;
    let power = |a: &BigUint, b: &BigUint| m.mul(&m.pow(g, a), &m.pow(h, b));
    let (mut ea, mut eb) = (Vec::with_capacity(WALKS), Vec::with_capacity(WALKS));
    let mut mult = [m.one(); WALKS];
    for mi in mult.iter_mut() {
        // (two powers modulo p: milliseconds each for the longest p and q)
        sagebrush_interrupt::check_coarse();
        let (a, b) = (below(q, &mut s), below(q, &mut s));
        *mi = power(&a, &b);
        ea.push(a);
        eb.push(b);
    }
    // about sqrt(q) steps at one point in 2^d: 2^table_bits points
    let mut d = ((q.bits() / 2).saturating_sub(table_bits) as u32).min(D_MAX);
    let batch = batch(m);
    let mut table: HashMap<Box<[u64]>, (BigUint, BigUint)> = HashMap::new();
    let zero = BigUint::zero();
    loop {
        // a walk from g^a0 h^b0
        stats.walks += 1;
        let (a0, b0) = (below(q, &mut s), below(q, &mut s));
        let mut y = power(&a0, &b0);
        let mut counts = [0u64; WALKS];
        let mut since = 0u64;
        loop {
            sagebrush_interrupt::check();
            let (n, hit) = steps(m, &mult, &mut y, &mut counts, low(d), batch);
            stats.steps += n;
            since += n;
            if !hit {
                if since >> d <= TRAP {
                    continue;
                }
                // Once round the cycle the walk is taken to be in: the
                // multipliers used on the way multiply to 1, which is a
                // relation g^a h^b = 1.  (A cycle longer than the steps
                // that showed it, or none: another walk.)
                stats.cycles += 1;
                let (start, before) = (y, counts);
                let (mut left, mut round) = (since, false);
                while left > 0 && !round {
                    sagebrush_interrupt::check();
                    let (n, at) = steps_to(m, &mult, &mut y, &mut counts, &start, batch.min(left));
                    stats.steps += n;
                    left -= n;
                    round = at;
                }
                if round {
                    let mut used = [0u64; WALKS];
                    for ((u, c), c0) in used.iter_mut().zip(&counts).zip(&before) {
                        *u = c - c0;
                    }
                    let (a, b) = exponents(&used, &ea, &eb, q);
                    if !b.is_zero() {
                        stats.d = d;
                        stats.table = table.len();
                        return solve_for_x(&a, &b, &zero, &zero, q);
                    }
                }
                break;
            }
            since = 0;
            stats.points += 1;
            // y = g^a h^b
            let (a, b) = exponents(&counts, &ea, &eb, q);
            let (a, b) = ((a + &a0) % q, (b + &b0) % q);
            let key: Box<[u64]> = y[..k].into();
            if let Some((a2, b2)) = table.get(&key) {
                if *b2 == b {
                    // the same exponents (then a2 = a too): nothing learnt,
                    // and this walk would only repeat itself
                    break;
                }
                stats.d = d;
                stats.table = table.len();
                return solve_for_x(&a, &b, a2, b2, q);
            }
            table.insert(key, (a, b));
            if table.len() > table_max && d < D_MAX {
                d += 1;
                table.retain(|key, _| key[0].wrapping_mul(MIX) & low(d) == 0);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn big(s: &str) -> BigUint {
        s.parse().unwrap()
    }

    fn prime(n: &BigUint) -> bool {
        is_probable_prime(&BigInt::from(n.clone()))
    }

    /// The first prime q >= start with p = c q + 1 prime (c even), and an
    /// element of order q modulo p.
    fn group(start: &BigUint, c: &BigUint) -> (BigUint, BigUint, BigUint) {
        let mut q = start.clone();
        loop {
            let p = c * &q + BigUint::one();
            if prime(&q) && prime(&p) {
                let mut t = BigUint::from(2u32);
                loop {
                    let g = t.modpow(c, &p);
                    if !g.is_one() {
                        return (p, q, g);
                    }
                    t += BigUint::one();
                }
            }
            q += BigUint::one();
        }
    }

    // Small subgroups, below SCAN_BELOW: every x for q = 2, 3 and 11, and
    // six for q = 65521 (the largest prime below it), the ends of the range
    // among them.  x = 0 and 1 are answered before the scan, the others by
    // it in x products; no walk is taken.
    #[test]
    fn scans_small_subgroups() {
        for q in [2u32, 3, 11, 65521] {
            // the first p = c q + 1 that is prime
            let mut c = BigUint::from(2u32);
            while !prime(&(&c * BigUint::from(q) + BigUint::one())) {
                c += BigUint::from(2u32);
            }
            let (p, q, g) = group(&BigUint::from(q), &c);
            let qn = q.to_u64().unwrap();
            assert!(qn < SCAN_BELOW);
            let xs: Vec<u64> = if qn < 100 { (0..qn).collect() } else { vec![0, 1, 2, qn / 2, qn - 2, qn - 1] };
            for x in xs {
                let h = g.modpow(&BigUint::from(x), &p);
                let mut st = Stats::default();
                assert_eq!(dlog_with(&h, &g, &p, &q, 1, &mut st), Ok(BigUint::from(x)), "{} {}", q, x);
                assert_eq!(st, Stats { scanned: if x < 2 { 0 } else { x }, ..Stats::default() });
            }
        }
    }

    // From SCAN_BELOW up the powers of g below about sqrt(q) / 8 are tried
    // before rho: an x there takes x products and no walk, whatever q is,
    // and the first x past them takes a walk.  q = 2^100 + 955 (2^47
    // powers, far more than are reached here) and q of 41 bits (2^17).
    #[test]
    fn a_small_logarithm_is_found_by_the_scan() {
        let q100 = "1267650600228229401496703206331".parse::<BigUint>().unwrap();
        let (p, q, g) = group(&q100, &BigUint::from(2u32));
        assert_eq!((&q, p.bits()), (&q100, 102));
        for x in [2u64, 3, 1000, 123_457] {
            let h = g.modpow(&BigUint::from(x), &p);
            let mut st = Stats::default();
            assert_eq!(dlog_with(&h, &g, &p, &q, 1, &mut st), Ok(BigUint::from(x)));
            assert_eq!(st, Stats { scanned: x, ..Stats::default() });
        }
        let (p, q, g) = group(&(BigUint::one() << 40usize), &BigUint::from(2u32));
        assert_eq!(q.bits(), 41);
        let first = 1u64 << 17;
        for (x, walk) in [(first - 1, false), (first, true), (first + 1, true)] {
            let h = g.modpow(&BigUint::from(x), &p);
            let mut st = Stats::default();
            assert_eq!(dlog_rho_with(&h, &g, &p, &q, 1, &mut st), Ok(BigUint::from(x)));
            assert_eq!((st.scanned, st.walks >= 1, st.steps > 0), (if walk { first } else { x }, walk, walk), "{}", x);
        }
    }

    // The first p = c q + 1 that is prime, for c even, and an element of
    // order q modulo it.
    fn group_of(q: &BigUint) -> (BigUint, BigUint, BigUint) {
        let mut c = BigUint::from(2u32);
        while !prime(&(&c * q + BigUint::one())) {
            c += BigUint::from(2u32);
        }
        group(q, &c)
    }

    // Rho from SCAN_BELOW up: q = 65537, the first prime from there, and
    // one-limb safe primes with q of 17 to 41 bits.  x = 0 and 1 (answered
    // without a walk) and q - 1 are among the logarithms, and the walks'
    // products are counted against sqrt(pi q / 2).  (None of the other
    // logarithms is among the powers tried first.)
    #[test]
    fn rho_finds_logarithms() {
        let mut ratio = 0.0;
        let mut runs = 0;
        let mut groups = vec![group_of(&BigUint::from(65537u32))];
        for bits in [16usize, 17, 20, 24, 28, 32, 36, 40] {
            groups.push(group(&(BigUint::one() << bits), &BigUint::from(2u32)));
        }
        assert_eq!(groups[0].1.to_u64(), Some(SCAN_BELOW + 1));
        for (p, q, g) in groups {
            let mut s = q.bits();
            for i in 0..6 {
                let x = match i {
                    0 => BigUint::zero(),
                    1 => BigUint::one(),
                    2 => &q - BigUint::one(),
                    _ => below(&q, &mut s),
                };
                let h = g.modpow(&x, &p);
                let mut st = Stats::default();
                assert_eq!(dlog_rho_with(&h, &g, &p, &q, 7 + i, &mut st), Ok(x.clone()), "q = {}, x = {}", q, x);
                if i < 2 {
                    assert_eq!(st, Stats::default());
                    continue;
                }
                assert!(st.steps > 0 && st.walks >= 1);
                ratio += st.steps as f64 / (std::f64::consts::FRAC_PI_2 * q.to_f64().unwrap()).sqrt();
                runs += 1;
            }
        }
        // (the mean of 36 runs: a walk that did not behave as a random map,
        // or a table that missed repeats, would be far outside)
        let mean = ratio / runs as f64;
        assert!((0.7..1.4).contains(&mean), "{} times sqrt(pi q / 2) products", mean);
    }

    // A logarithm that makes a multiplier the identity: with x = -a/b for
    // the first multiplier g^a h^b, every point that chooses it stays where
    // it is.  The walk is seen to be going round (a cycle of one step), and
    // the multiplier's own exponents give x, in far fewer products than a
    // search.
    #[test]
    fn a_cycle_without_a_distinguished_point_gives_the_logarithm() {
        let (p, q, g) = group(&(BigUint::one() << 44usize), &BigUint::from(2u32));
        let seed = 11u64;
        let mut s = seed | 1;
        let (a, b) = (below(&q, &mut s), below(&q, &mut s));
        let qi = BigInt::from(q.clone());
        let x = (-BigInt::from(a) * BigInt::from(b).modinv(&qi).unwrap()).mod_floor(&qi).to_biguint().unwrap();
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(dlog_rho_with(&h, &g, &p, &q, seed, &mut st), Ok(x));
        // d = 12: the walk stays for TRAP 2^12 steps, then goes round once
        assert_eq!((st.walks, st.cycles, st.d), (1, 1, 12), "{:?}", st);
        assert!(st.steps < 2 * (TRAP << 12), "{:?}", st);
    }

    // The same answer with every seed, and the same run with the same seed.
    #[test]
    fn a_seed_fixes_the_run() {
        let (p, q, g) = group(&(BigUint::one() << 30usize), &BigUint::from(2u32));
        let x = big("777777777") % &q;
        let h = g.modpow(&x, &p);
        let run = |seed| {
            let mut st = Stats::default();
            assert_eq!(dlog_with(&h, &g, &p, &q, seed, &mut st), Ok(x.clone()));
            st
        };
        assert_eq!(run(3), run(3));
        assert_ne!(run(3).steps, run(4).steps);
        assert_eq!(dlog(&h, &g, &p, &q), Ok(x.clone()));
    }

    // A modulus that fills its limbs, with q a small factor of p - 1: 2, 4,
    // 8 and 16 limbs (1024 bits, the longest).
    #[test]
    fn longer_moduli() {
        for (limbs, qbits) in [(2usize, 34usize), (4, 30), (8, 26), (16, 22)] {
            let q0 = BigUint::one() << qbits;
            // c = 2^(64 limbs - qbits - 1) + 2 j: p has 64 limbs bits
            let mut c = BigUint::one() << (64 * limbs - qbits - 1);
            let (p, q, g) = loop {
                let q = {
                    let mut q = q0.clone();
                    while !prime(&q) {
                        q += BigUint::one();
                    }
                    q
                };
                if prime(&(&c * &q + BigUint::one())) {
                    break group(&q, &c);
                }
                c += BigUint::from(2u32);
            };
            assert_eq!(p.bits() as usize, 64 * limbs);
            let x = big("123456789123456789") % &q;
            let h = g.modpow(&x, &p);
            assert_eq!(dlog(&h, &g, &p, &q), Ok(x), "{} limbs", limbs);
        }
    }

    // A table of 16 points at most: d grows as the table fills, the table
    // ends within its bound though many more points were met, and the
    // answer is the same.  And with every point distinguished from the
    // start (2^40 expected, so d = 0) and none dropped.
    #[test]
    fn a_full_table_drops_half_its_points() {
        let (p, q, g) = group(&(BigUint::one() << 28usize), &BigUint::from(2u32));
        let x = big("98765432") % &q;
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(solve(&h, &g, &p, &q, 5, 40, 16, false, &mut st), Ok(x.clone()));
        assert!(st.d >= 6 && st.points > 64 && st.table <= 16, "{:?}", st);
        let mut all = Stats::default();
        assert_eq!(solve(&h, &g, &p, &q, 5, 40, usize::MAX, false, &mut all), Ok(x));
        assert_eq!((all.d, all.points, all.table as u64 + 1), (0, all.steps, all.steps));
    }

    // A repeat that says nothing: the walk is back at a point with the
    // exponents it had there.  With this seed the first walk meets one (one
    // run in q does), and a second walk from another point finds the
    // logarithm, the first walk's points still in the table.
    #[test]
    fn a_repeat_with_the_same_exponents_starts_another_walk() {
        let (p, q, g) = group_of(&BigUint::from(65537u32));
        let x = BigUint::from(12345u32);
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(dlog_with(&h, &g, &p, &q, 233692, &mut st), Ok(x));
        assert_eq!((st.walks, st.cycles, st.d), (2, 0, 0), "{:?}", st);
    }

    // dlog_with reports one run: a Stats used again holds the later run
    // alone, and a refused argument leaves it cleared.  h and g are taken
    // modulo p.
    #[test]
    fn stats_are_one_run_and_residues_are_reduced() {
        let (p, q, g) = group(&(BigUint::one() << 40usize), &BigUint::from(2u32));
        let x = BigUint::from(1u64 << 30);
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(dlog_rho_with(&h, &g, &p, &q, 1, &mut st), Ok(x.clone()));
        let walk = st.clone();
        assert!(walk.walks >= 1 && walk.steps > 0 && walk.table > 0);
        assert_eq!(dlog_with(&g.modpow(&BigUint::from(7u32), &p), &g, &p, &q, 1, &mut st), Ok(BigUint::from(7u32)));
        assert_eq!(st, Stats { scanned: 7, ..Stats::default() });
        assert_eq!(dlog_rho_with(&(&h + &p), &(&g + &p * 3u32), &p, &q, 1, &mut st), Ok(x));
        assert_eq!(st, walk);
        assert!(dlog_with(&h, &g, &(&p + BigUint::one()), &q, 1, &mut st).is_err());
        assert_eq!(st, Stats::default());
    }

    // What dlog refuses: each condition it states.
    #[test]
    fn refuses_what_it_cannot_solve() {
        let (p, q, g) = group(&BigUint::from(1_000_003u32), &BigUint::from(2u32));
        let h = g.modpow(&BigUint::from(5u32), &p);
        let err = |h: &BigUint, g: &BigUint, p: &BigUint, q: &BigUint| dlog(h, g, p, q).unwrap_err();
        let modulus = "dlog: p must be an odd prime of at most 1024 bits";
        assert_eq!(err(&h, &g, &(&p + BigUint::from(2u32)), &q), modulus);
        assert_eq!(err(&h, &g, &(&p + BigUint::one()), &q), modulus);
        assert_eq!(err(&h, &g, &BigUint::one(), &q), modulus);
        assert_eq!(err(&h, &g, &BigUint::from(2u32), &q), modulus);
        // 2^1279 - 1 is prime, and longer than 1024 bits
        assert_eq!(err(&h, &g, &((BigUint::one() << 1279usize) - BigUint::one()), &q), modulus);
        let order_prime = "dlog: q must be a prime below p";
        assert_eq!(err(&h, &g, &p, &(&q + BigUint::one())), order_prime);
        assert_eq!(err(&h, &g, &p, &p), order_prime);
        // (2^100003 + 1 is refused for its size, without a test of its primality)
        assert_eq!(err(&h, &g, &p, &((BigUint::one() << 100_003usize) + BigUint::one())), order_prime);
        let order = "dlog: g must have order q modulo p";
        assert_eq!(err(&h, &BigUint::one(), &p, &q), order);
        assert_eq!(err(&h, &BigUint::zero(), &p, &q), order);
        assert_eq!(err(&h, &p, &p, &q), order);
        // p - 1 has order 2, and q does not divide p - 1 = 2 q for the prime 7
        assert_eq!(err(&h, &(&p - BigUint::one()), &p, &q), order);
        assert_eq!(err(&h, &g, &p, &BigUint::from(7u32)), order);
        let power = "dlog: h is not a power of g modulo p";
        assert_eq!(err(&BigUint::zero(), &g, &p, &q), power);
        assert_eq!(err(&(&p - BigUint::one()), &g, &p, &q), power);
        // (h and g are reduced modulo p)
        assert_eq!(dlog(&(&h + &p), &(&g + &p), &p, &q), Ok(BigUint::from(5u32)));
    }

    // dlog uses index calculus on safe primes of 48, 80 and 102 bits, and
    // falls back to Pollard's rho when q is below gsieve_min_qbits(p.bits())
    // or q^2 divides p - 1.
    #[test]
    fn chooses_between_index_calculus_and_rho() {
        for bits in [48usize, 80, 101] {
            let (p, q, g) = group(&(BigUint::one() << bits), &BigUint::from(2u32));
            let mut s = bits as u64 + 17;
            let x = below(&q, &mut s);
            let h = g.modpow(&x, &p);
            let mut st = Stats::default();
            assert_eq!(dlog_with(&h, &g, &p, &q, 1, &mut st), Ok(x), "{} bits", bits);
            assert!(st.sieve.is_some() && st.walks == 0, "{} bits: {:?}", bits, st);
        }
        // p of 100 bits with q of 30 bits (below gsieve_min_qbits(100) = 47): rho runs
        let q0 = BigUint::one() << 29usize;
        let mut q = q0;
        while !prime(&q) {
            q += BigUint::one();
        }
        let mut c = BigUint::one() << 69usize;
        while !prime(&(&c * &q + BigUint::one())) {
            c += BigUint::from(2u32);
        }
        let (p, q, g) = group(&q, &c);
        assert!(gsieve::applies(&p, &q) && (q.bits() as u64) < gsieve_min_qbits(p.bits() as u64));
        let x = big("876543210") % &q;
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(dlog_with(&h, &g, &p, &q, 1, &mut st), Ok(x));
        assert!(st.sieve.is_none() && st.walks >= 1, "{:?}", st);

        // p = 4 q^2 + 1 (91 bits, splits in Q(i)) with q = 17592186044813 (45 bits >= gsieve_min_qbits(91) = 44):
        // q^2 divides p - 1, so gsieve::applies is false and rho runs
        let q = big("17592186044813");
        let c = BigUint::from(4u32) * &q;
        let p = &c * &q + BigUint::one();
        assert!((q.bits() as u64) >= gsieve_min_qbits(p.bits() as u64) && !gsieve::applies(&p, &q));
        let g = BigUint::from(2u32).modpow(&c, &p);
        let x = big("1234567890123");
        let h = g.modpow(&x, &p);
        let mut st = Stats::default();
        assert_eq!(dlog_with(&h, &g, &p, &q, 1, &mut st), Ok(x));
        assert!(st.sieve.is_none() && st.walks >= 1, "{:?}", st);
    }
}
