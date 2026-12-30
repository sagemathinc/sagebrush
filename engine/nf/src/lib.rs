//! The arithmetic of the maximal order O of a number field K = Q[x]/(f), for loops over many elements and primes
//! (curves over number fields, class groups, descent). The order and the decomposition of primes come from
//! sagebrush-classgroup (for p < 2^32; from 2^32 on, by Kummer-Dedekind here); this crate adds what is done many times: products in machine words where they fit,
//! prime ideals prepared once (valuation, division by tau, reduction, lift), and residue fields in one word.
//! Every statement it relies on is proved in STEPS.md beside this crate, S1 to S10.
//!
//! Integral elements are coordinates over the integral basis ([`Elt`]). A fraction is the caller's pair of an
//! element and an integer denominator.

mod elt;
mod large;
mod prime;

pub use elt::Elt;
pub use sagebrush_fq::{Fq, QuadRoots, ResidueField};
pub use prime::Prime;
pub use sagebrush_classgroup::nf::factor::FactorError;

use num_integer::Integer;
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::{BigInt, BigRational};
use std::collections::HashMap;
use std::sync::{Arc, PoisonError, RwLock};
use sagebrush_classgroup::nf::order::{maximal_order_assuming, Order};

/// A number field with its maximal order.
pub struct Field {
    order: Order,
    n: usize,
    /// the table c_ijk at (i n + j) n + k, when every entry fits in an i64
    table: Option<Vec<i64>>,
    /// the most bits of an entry of the table
    tbits: u32,
    disc: BigInt,
    assumed: Vec<BigInt>,
    /// primes prepared by [`Field::primes`], shared by all threads
    cache: RwLock<HashMap<u64, Vec<Arc<Prime>>>>,
}

/// The rational primes whose prepared ideals are kept; past it the cache starts anew (own choice: what a batch meets
/// again are small primes, and nothing is refused).
const CACHED: usize = 1 << 16;

/// The prime ideals dividing an element, from [`Field::support`].
pub struct Support {
    /// the primes above p < 2^64 that divide it, with their valuations (>= 1), by p
    pub primes: Vec<(Arc<Prime>, u32)>,
    /// the prime factors p >= 2^64 of its norm, whose prime ideals this crate doesn't decompose yet
    pub large: Vec<BigInt>,
}

pub(crate) fn bits_i64(x: i64) -> u32 {
    64 - x.unsigned_abs().leading_zeros()
}

pub(crate) fn lg(n: usize) -> u32 {
    usize::BITS - n.leading_zeros()
}

impl Field {
    /// The field of f (monic, integral, irreducible, constant term first) and its maximal order.
    pub fn new(f: &[BigInt]) -> Result<Field, FactorError> {
        if f.len() < 2 || !f.last().is_some_and(|c| c.is_one()) {
            return Err("the polynomial must be monic of degree at least 1, constant term first".into());
        }
        let (order, _, assumed) = maximal_order_assuming(f)?;
        let n = order.n;
        let disc = order.disc()?;
        let mut tbits = 0;
        let mut table = Some(Vec::with_capacity(n * n * n));
        for i in 0..n {
            for j in 0..n {
                for k in 0..n {
                    let c = &order.mult[i][j][k];
                    tbits = tbits.max(c.bits() as u32);
                    match (c.to_i64(), table.as_mut()) {
                        (Some(v), Some(t)) => t.push(v),
                        _ => table = None,
                    }
                }
            }
        }
        Ok(Field { order, n, table, tbits, disc, assumed, cache: RwLock::default() })
    }

    pub fn degree(&self) -> usize {
        self.n
    }

    /// The discriminant of the maximal order.
    pub fn discriminant(&self) -> &BigInt {
        &self.disc
    }

    /// Factors of the discriminants that are only probable primes (the maximal order assumes them prime); usually none.
    pub fn assumed_primes(&self) -> &[BigInt] {
        &self.assumed
    }

    /// The order of sagebrush-classgroup underneath (its basis, table and conversions).
    pub fn order(&self) -> &Order {
        &self.order
    }

    pub fn zero(&self) -> Elt {
        Elt::S(vec![0; self.n])
    }

    pub fn one(&self) -> Elt {
        Elt::from_big(self.order.one())
    }

    /// The element w_i of the integral basis.
    pub fn basis_element(&self, i: usize) -> Elt {
        Elt::S((0..self.n).map(|j| (i == j) as i64).collect())
    }

    pub fn int(&self, c: i64) -> Elt {
        self.mul_int(&self.one(), &BigInt::from(c))
    }

    /// The element of power-basis coordinates num / den, if it is integral.
    pub fn from_power(&self, num: &[BigInt], den: &BigInt) -> Option<Elt> {
        assert_eq!(num.len(), self.n, "one coordinate for each power of the generator");
        let v: Vec<BigRational> = num.iter().map(|c| BigRational::new(c.clone(), den.clone())).collect();
        let x = self.order.from_power(&v);
        if x.iter().all(|c| c.is_integer()) {
            Some(Elt::from_big(x.into_iter().map(|c| c.to_integer()).collect()))
        } else {
            None
        }
    }

    /// Power-basis coordinates of x as (numerators, denominator), in lowest terms.
    pub fn to_power(&self, x: &Elt) -> (Vec<BigInt>, BigInt) {
        let xb = x.to_big();
        let mut num: Vec<BigInt> = (0..self.n).map(|j| (0..self.n).map(|i| &xb[i] * &self.order.basis[i][j]).sum()).collect();
        let mut den = self.order.den.clone();
        let g = num.iter().fold(den.clone(), |g, c| g.gcd(c));
        if !g.is_one() && !g.is_zero() {
            for c in num.iter_mut() {
                *c = &*c / &g;
            }
            den = &den / &g;
        }
        (num, den)
    }

    pub fn add(&self, x: &Elt, y: &Elt) -> Elt {
        if let (Elt::S(a), Elt::S(b)) = (x, y) {
            if let Some(v) = a.iter().zip(b).map(|(s, t)| s.checked_add(*t)).collect::<Option<Vec<_>>>() {
                return Elt::S(v);
            }
        }
        Elt::from_big(x.to_big().iter().zip(y.to_big()).map(|(s, t)| s + t).collect())
    }

    pub fn neg(&self, x: &Elt) -> Elt {
        match x {
            Elt::S(a) if a.iter().all(|&c| c != i64::MIN) => Elt::S(a.iter().map(|c| -c).collect()),
            _ => Elt::from_big(x.to_big().into_iter().map(|c| -c).collect()),
        }
    }

    pub fn sub(&self, x: &Elt, y: &Elt) -> Elt {
        if let (Elt::S(a), Elt::S(b)) = (x, y) {
            if let Some(v) = a.iter().zip(b).map(|(s, t)| s.checked_sub(*t)).collect::<Option<Vec<_>>>() {
                return Elt::S(v);
            }
        }
        Elt::from_big(x.to_big().iter().zip(y.to_big()).map(|(s, t)| s - t).collect())
    }

    pub fn mul_int(&self, x: &Elt, c: &BigInt) -> Elt {
        if let (Elt::S(a), Some(c)) = (x, c.to_i64()) {
            if let Some(v) = a.iter().map(|s| s.checked_mul(c)).collect::<Option<Vec<_>>>() {
                return Elt::S(v);
            }
        }
        Elt::from_big(x.to_big().into_iter().map(|s| s * c).collect())
    }

    /// x / d if d divides every coordinate (d != 0), else None.
    pub fn div_int(&self, x: &Elt, d: &BigInt) -> Option<Elt> {
        assert!(!d.is_zero(), "division by zero");
        if let (Elt::S(a), Some(d)) = (x, d.to_i64()) {
            if d != -1 {
                return if a.iter().all(|s| s % d == 0) { Some(Elt::S(a.iter().map(|s| s / d).collect())) } else { None };
            }
        }
        let xb = x.to_big();
        if xb.iter().all(|s| (s % d).is_zero()) {
            Some(Elt::from_big(xb.into_iter().map(|s| s / d).collect()))
        } else {
            None
        }
    }

    /// The gcd of the coordinates (0 for x = 0).
    pub fn content(&self, x: &Elt) -> BigInt {
        x.to_big().iter().fold(BigInt::zero(), |g, c| g.gcd(c))
    }

    /// x y: in i128 when the bound of S1 allows it, else with big integers.
    pub fn mul(&self, x: &Elt, y: &Elt) -> Elt {
        let n = self.n;
        if let (Elt::S(a), Elt::S(b), Some(t)) = (x, y, &self.table) {
            let ba = a.iter().map(|&c| bits_i64(c)).max().unwrap_or(0);
            let bb = b.iter().map(|&c| bits_i64(c)).max().unwrap_or(0);
            if ba + bb + self.tbits + 2 * lg(n) < 127 {
                let mut acc = vec![0i128; n];
                for i in 0..n {
                    if a[i] == 0 {
                        continue;
                    }
                    for j in 0..n {
                        if b[j] == 0 {
                            continue;
                        }
                        let xy = a[i] as i128 * b[j] as i128;
                        let row = &t[(i * n + j) * n..(i * n + j + 1) * n];
                        for (o, &c) in acc.iter_mut().zip(row) {
                            *o += xy * c as i128;
                        }
                    }
                }
                return Elt::from_i128(&acc);
            }
        }
        Elt::from_big(self.order.mul(&x.to_big(), &y.to_big()))
    }

    pub fn sqr(&self, x: &Elt) -> Elt {
        self.mul(x, x)
    }

    pub fn pow(&self, x: &Elt, mut e: u64) -> Elt {
        let mut r = self.one();
        let mut b = x.clone();
        while e > 0 {
            if e & 1 == 1 {
                r = self.mul(&r, &b);
            }
            e >>= 1;
            if e > 0 {
                b = self.sqr(&b);
            }
        }
        r
    }

    pub fn norm(&self, x: &Elt) -> BigInt {
        self.order.norm(&x.to_big())
    }

    pub fn trace(&self, x: &Elt) -> BigInt {
        self.order.trace(&x.to_big())
    }

    /// The prime ideals above the prime p, each prepared (residue field when p^f < 2^64), always in the same order
    /// ([`Prime::index`]).
    pub fn primes_above(&self, p: u64) -> Result<Vec<Prime>, FactorError> {
        if !sagebrush_bigint::nmod::is_prime(p) {
            return Err(format!("{} is not prime", p).into());
        }
        let ps = if p < 1 << 32 {
            sagebrush_classgroup::nf::prime::decompose(&self.order, &self.disc, p)?
        } else {
            large::decompose(self, p)?
        };
        ps.into_iter().enumerate().map(|(i, q)| Prime::new(self, q, i)).collect()
    }

    /// [`Field::primes_above`], prepared once and kept for the next caller, on any thread.
    pub fn primes(&self, p: u64) -> Result<Vec<Arc<Prime>>, FactorError> {
        // (a Stop unwinds outside the lock, and what is stored is whole: a poisoned lock is as good)
        if let Some(ps) = self.cache.read().unwrap_or_else(PoisonError::into_inner).get(&p) {
            return Ok(ps.clone());
        }
        let ps: Vec<Arc<Prime>> = self.primes_above(p)?.into_iter().map(Arc::new).collect();
        let mut c = self.cache.write().unwrap_or_else(PoisonError::into_inner);
        if c.len() >= CACHED {
            c.clear();
        }
        Ok(c.entry(p).or_insert(ps).clone())
    }

    /// The prime ideals dividing x != 0, from the factorization of its norm (P divides x only if p divides N(x)).
    pub fn support(&self, x: &Elt) -> Result<Support, FactorError> {
        if x.is_zero() {
            return Err("zero has no factorization".into());
        }
        let mut out = Support { primes: vec![], large: vec![] };
        for (p, _) in sagebrush_classgroup::nf::factor::factor_typed(&self.norm(x).abs())? {
            match p.to_u64() {
                None => out.large.push(p),
                Some(p) => {
                    for q in self.primes(p)? {
                        match q.valuation(self, x) {
                            Some(v) if v > 0 => out.primes.push((q, v)),
                            _ => {}
                        }
                    }
                }
            }
        }
        Ok(out)
    }

    /// All prime ideals of norm at most `bound`, by norm, then by p. Stoppable (one check for each rational prime).
    pub fn primes_up_to(&self, bound: u64) -> Result<Vec<Prime>, FactorError> {
        let mut out = vec![];
        let mut p = 2u64;
        while p <= bound {
            if sagebrush_bigint::nmod::is_prime(p) {
                sagebrush_interrupt::check();
                for q in self.primes_above(p)? {
                    if p.checked_pow(q.f).is_some_and(|nq| nq <= bound) {
                        out.push(q);
                    }
                }
            }
            match p.checked_add(1) {
                Some(next) => p = next,
                None => break,
            }
        }
        out.sort_by_key(|q| (q.norm_u64(), q.p));
        Ok(out)
    }

    pub(crate) fn order_coords_mod(&self, x: &Elt, p: u64) -> Vec<u64> {
        match x {
            Elt::S(a) => a.iter().map(|&c| (c as i128).rem_euclid(p as i128) as u64).collect(),
            Elt::B(a) => a.iter().map(|c| c.mod_floor(&BigInt::from(p)).to_u64().unwrap()).collect(),
        }
    }

    /// Coordinates reduced into (-m/2, m/2] modulo the integer m > 0 (x changed by an element of mO).
    pub fn reduce_mod(&self, x: &Elt, m: &BigInt) -> Elt {
        let half: BigInt = m / BigInt::from(2);
        Elt::from_big(x.to_big().into_iter().map(|c| {
            let r = c.mod_floor(m);
            if r > half { r - m } else { r }
        }).collect())
    }
}
