//! The residue rings O_F / P^e for a prime P of a real quadratic field F
//! (rqf.rs): the representation of residue.rs, for any w^2 = t w + n.
//! With P^e = Z A + Z (B + C w) in Hermite normal form, every residue has
//! a unique representative x + y w with 0 <= x < A and 0 <= y < C (C = 1
//! for split and ramified P, so residues are integers modulo A = p^e for
//! split P; C = A = p^e for inert P).

use crate::field::inv_mod;
use crate::residue::Res;
use crate::rqf::{QElt, QPrime, QuadField, Splitting};
use num_integer::Integer;
use num_traits::ToPrimitive;
use sagebrush_bigint::BigInt;

pub const MAX_LOCAL: u64 = 1 << 31;

/// The fields are private to the crate: a ring is made only by `new`, from
/// a prime of its field.
#[derive(Clone, Debug)]
pub struct QLocalRing {
    pub(crate) f: QuadField,
    pub(crate) prime: QPrime,
    pub(crate) e: u32,
    /// The HNF (A, B, C) of P^e.
    pub(crate) a: u64,
    pub(crate) b: u64,
    pub(crate) c: u64,
    /// #O_F/P^e = A C.
    pub(crate) card: u64,
    /// The residue field size N(P).
    pub(crate) q: u64,
}

impl QLocalRing {
    /// O_F/P^e for a prime P of f (an error for anything else: the prime is
    /// looked up among f.primes_above(P.p), so a QPrime whose public fields
    /// were altered is refused) with N(P)^e < 2^31.
    pub fn new(f: &QuadField, prime: QPrime, e: u32) -> Result<QLocalRing, String> {
        if e == 0 {
            return Err("the exponent must be positive".into());
        }
        f.check(&prime.ideal)?;
        let prime = f.primes_above(prime.p)?.into_iter().find(|q| *q == prime).ok_or("not a prime of this field")?;
        let card = (prime.norm as u128).checked_pow(e).filter(|&c| c < MAX_LOCAL as u128);
        if card.is_none() {
            return Err(format!("O_F/P^e with N(P) = {}, e = {} has more than 2^31 elements", prime.norm, e));
        }
        let mut h = prime.ideal;
        for _ in 1..e {
            h = f.ideal_mul(&h, &prime.ideal)?;
        }
        let (a, b, c) = h.hnf();
        debug_assert_eq!((a * c) as u128, card.unwrap());
        Ok(QLocalRing { f: *f, prime, e, a: a as u64, b: b as u64, c: c as u64, card: (a * c) as u64, q: prime.norm as u64 })
    }
    pub fn prime(&self) -> QPrime {
        self.prime
    }
    pub fn exponent(&self) -> u32 {
        self.e
    }
    /// #O_F/P^e.
    pub fn card(&self) -> u64 {
        self.card
    }
    /// The canonical representative of u (u from another ring, or built by
    /// hand, is reduced first, so the products below cannot overflow).
    #[inline]
    fn canon(&self, u: Res) -> Res {
        if u.0 < self.a && u.1 < self.c {
            u
        } else {
            self.reduce(u.0 as i128, u.1 as i128)
        }
    }

    /// The reduction of x + y w (any x, y: x is reduced modulo A first).
    #[inline]
    pub fn reduce(&self, x: i128, y: i128) -> Res {
        let (a, c) = (self.a as i128, self.c as i128);
        // y = k c + yr with 0 <= yr < c; div_euclid, not (y - yr) / c, which
        // overflows at y = i128::MIN (HARD-D16-1)
        let yr = y.rem_euclid(c);
        let k = y.div_euclid(c);
        // |k mod A| < A and B < A < 2^31
        let xr = (x.rem_euclid(a) - (k % a) * self.b as i128).rem_euclid(a);
        Res(xr as u64, yr as u64)
    }
    pub fn from_qelt(&self, x: &QElt) -> Res {
        // reduce modulo A C first (A C lies in P^e), so the coordinates fit
        let m = BigInt::from(self.card);
        let x0 = x.a.mod_floor(&m).to_i128().unwrap();
        let y0 = x.b.mod_floor(&m).to_i128().unwrap();
        self.reduce(x0, y0)
    }
    /// The canonical representative x + y w (0 <= x < A, 0 <= y < C) as an
    /// element of O_F; a residue out of range is reduced first.
    pub fn lift(&self, x: Res) -> QElt {
        let x = self.canon(x);
        QElt::new(x.0 as i64, x.1 as i64)
    }
    pub fn zero(&self) -> Res {
        Res(0, 0)
    }
    pub fn one(&self) -> Res {
        self.reduce(1, 0)
    }
    pub fn add(&self, u: Res, v: Res) -> Res {
        self.reduce(u.0 as i128 + v.0 as i128, u.1 as i128 + v.1 as i128)
    }
    pub fn sub(&self, u: Res, v: Res) -> Res {
        self.reduce(u.0 as i128 - v.0 as i128, u.1 as i128 - v.1 as i128)
    }
    pub fn neg(&self, u: Res) -> Res {
        self.reduce(-(u.0 as i128), -(u.1 as i128))
    }
    /// (x + y w)(s + r w) = x s + n y r + (x r + y s + t y r) w; the
    /// coordinates are below 2^31 and |n| < 2^40, so this fits in i128.
    pub fn mul(&self, u: Res, v: Res) -> Res {
        let (u, v) = (self.canon(u), self.canon(v));
        let (x, y, s, r) = (u.0 as i128, u.1 as i128, v.0 as i128, v.1 as i128);
        let yr = y * r;
        self.reduce(x * s + self.f.n as i128 * yr, x * r + y * s + self.f.t as i128 * yr)
    }
    pub fn pow(&self, u: Res, mut e: u64) -> Res {
        let (mut r, mut x) = (self.one(), u);
        while e > 0 {
            if e & 1 == 1 {
                r = self.mul(r, x);
            }
            x = self.mul(x, x);
            e >>= 1;
        }
        r
    }
    /// Whether u lies in the maximal ideal P.
    pub fn in_p(&self, u: Res) -> bool {
        self.f.in_ideal(&self.prime.ideal, &self.lift(u))
    }
    pub fn is_unit(&self, u: Res) -> bool {
        !self.in_p(u)
    }
    /// The inverse of a unit: u^-1 = conj(u) N(u)^-1. N(u) is prime to p:
    /// for split P the representative u is an integer, and otherwise P is
    /// the only prime above p.
    pub fn inv(&self, u: Res) -> Option<Res> {
        let u = self.canon(u);
        if self.in_p(u) {
            return None;
        }
        let (x, y) = (u.0 as i128, u.1 as i128);
        let (t, n) = (self.f.t as i128, self.f.n as i128);
        let nm = (x * x + t * x * y - n * y * y).rem_euclid(self.a as i128) as u64;
        let ninv = inv_mod(nm, self.a)? as i128;
        // conj(x + y w) = x + t y - y w
        let v = self.reduce((x + t * y) * ninv, -y * ninv);
        debug_assert_eq!(self.mul(u, v), self.one());
        Some(v)
    }
    /// Elements are indexed by x + A y, 0 <= i < A C (i is taken modulo A C).
    pub fn element(&self, i: u64) -> Res {
        let i = i % self.card;
        Res(i % self.a, i / self.a)
    }

    /// Distinct roots in the residue field O_F/P (this ring must have e = 1)
    /// of T^2 - s T + n, if there are two.
    pub fn distinct_roots(&self, s: Res, n: Res) -> Option<(Res, Res)> {
        assert_eq!(self.e, 1);
        let (s, n) = (self.canon(s), self.canon(n));
        let f = |x: Res| self.add(self.sub(self.mul(x, x), self.mul(s, x)), n);
        if self.q <= 64 || self.prime.p == 2 {
            let roots: Vec<Res> = (0..self.card).map(|i| self.element(i)).filter(|&x| f(x) == self.zero()).collect();
            return if roots.len() == 2 { Some((roots[0], roots[1])) } else { None };
        }
        // odd characteristic: T = (s +- sqrt(s^2 - 4n)) / 2
        let d = self.sub(self.mul(s, s), self.mul(self.reduce(4, 0), n));
        if d == self.zero() {
            return None;
        }
        let r = self.sqrt(d)?;
        let half = self.inv(self.reduce(2, 0)).unwrap();
        let (x1, x2) = (self.mul(self.add(s, r), half), self.mul(self.sub(s, r), half));
        debug_assert!(f(x1) == self.zero() && f(x2) == self.zero());
        Some((x1, x2))
    }

    /// A square root of d in the residue field O_F/P, if one exists (the root 0
    /// of 0 included). This ring must have e = 1 and odd residue field size q
    /// (both asserted); d out of range is reduced first.
    ///
    /// Rewritten from public sources: Shoup, "A Computational Introduction
    /// to Number Theory and Algebra" (v2), section 12.5.1, stated there for
    /// Z/p but using only that the unit group of the finite field is cyclic
    /// of even order q - 1 (Shoup, Theorem 7.29: a finite subgroup of the
    /// units of a field is cyclic), so it holds in O_F/P with q = p or p^2.
    /// d is a square iff d = 0 or d^((q-1)/2) = 1 (cyclic group of even
    /// order). With q - 1 = 2^h m, m odd, and c a non-square, c' = c^m has
    /// order 2^h and d^m = c'^x with x even; x is found bit by bit (Shoup,
    /// section 11.2.3), and r = c'^(x/2) d^-((m-1)/2) has r^2 = d. The
    /// non-square is the first element(i), i = 1, 2, ..., with c^((q-1)/2)
    /// = -1, so the root is deterministic. Checked at the end.
    pub fn sqrt(&self, d: Res) -> Option<Res> {
        assert_eq!(self.e, 1, "sqrt needs a residue field (e = 1)");
        assert!(self.q % 2 == 1, "sqrt needs odd q");
        let d = self.canon(d);
        if d == self.zero() {
            return Some(self.zero());
        }
        let one = self.one();
        let minus_one = self.neg(one);
        let half = (self.q - 1) / 2;
        if self.pow(d, half) != one {
            return None;
        }
        let (mut h, mut m) = (0u32, self.q - 1);
        while m % 2 == 0 {
            m /= 2;
            h += 1;
        }
        // a non-square: half of the q - 1 units are, so the search ends
        let mut i = 1;
        let c = loop {
            let c = self.element(i);
            if c != self.zero() && self.pow(c, half) == minus_one {
                break c;
            }
            i += 1;
        };
        let c1 = self.pow(c, m);
        let c1inv = self.inv(c1).expect("a unit");
        let mut cur = self.pow(d, m); // d^m c'^-x
        let mut x: u64 = 0;
        let mut cinv_2i = c1inv; // c'^-(2^i)
        for k in 0..h {
            if self.pow(cur, 1u64 << (h - 1 - k)) != one {
                x |= 1u64 << k;
                cur = self.mul(cur, cinv_2i);
            }
            cinv_2i = self.mul(cinv_2i, cinv_2i);
        }
        let dinv = self.inv(d).expect("a nonzero element of a field");
        let r = self.mul(self.pow(c1, x / 2), self.pow(dinv, (m - 1) / 2));
        assert!(cur == one && self.mul(r, r) == d, "internal error: a square root failed its check");
        Some(r)
    }

    pub fn kind(&self) -> Splitting {
        self.prime.kind
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arithmetic_agrees_with_o_f() {
        for d in [2i64, 3, 13, 17, 106, 401] {
            let f = QuadField::new(d).unwrap();
            for p in [2i64, 3, 5, 7, 11, 13, 53] {
                for pr in f.primes_above(p).unwrap() {
                    for e in 1..=3u32 {
                        if (pr.norm as u128).pow(e) > 20000 {
                            continue;
                        }
                        let r = QLocalRing::new(&f, pr, e).unwrap();
                        let mut ideal = pr.ideal;
                        for _ in 1..e {
                            ideal = f.ideal_mul(&ideal, &pr.ideal).unwrap();
                        }
                        let xs: Vec<QElt> = (0..r.card).step_by(((r.card / 30) as usize).max(1)).map(|i| r.lift(r.element(i))).chain([QElt::new(-7, 12345), QElt::new(99991, -3)]).collect();
                        for x in &xs {
                            for y in &xs {
                                let (u, v) = (r.from_qelt(x), r.from_qelt(y));
                                assert!(f.in_ideal(&ideal, &f.sub(&r.lift(r.mul(u, v)), &f.mul(x, y))));
                                assert!(f.in_ideal(&ideal, &f.sub(&r.lift(r.add(u, v)), &f.add(x, y))));
                            }
                            let u = r.from_qelt(x);
                            assert_eq!(r.in_p(u), f.in_ideal(&pr.ideal, x));
                            match r.inv(u) {
                                Some(v) => assert_eq!(r.mul(u, v), r.one()),
                                None => assert!(r.in_p(u)),
                            }
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn square_roots() {
        let f = QuadField::new(13).unwrap();
        for p in [3i64, 5, 7, 11, 101, 1009] {
            for pr in f.primes_above(p).unwrap() {
                let k = QLocalRing::new(&f, pr, 1).unwrap();
                for i in 0..k.card.min(300) {
                    let x = k.element(i);
                    let s = k.mul(x, x);
                    let r = k.sqrt(s).unwrap();
                    assert_eq!(k.mul(r, r), s);
                }
            }
        }
    }

    /// sqrt is Some exactly at the squares, listed by squaring everything.
    #[test]
    fn non_squares_have_no_root() {
        let f = QuadField::new(13).unwrap();
        for p in [3i64, 5, 7, 11, 13, 17, 41, 97, 257] {
            for pr in f.primes_above(p).unwrap() {
                let k = QLocalRing::new(&f, pr, 1).unwrap();
                if k.card > 10000 {
                    continue;
                }
                let squares: std::collections::HashSet<Res> = (0..k.card).map(|i| k.mul(k.element(i), k.element(i))).collect();
                assert_eq!(squares.len() as u64, (k.card + 1) / 2);
                for i in 0..k.card {
                    let x = k.element(i);
                    match k.sqrt(x) {
                        Some(r) => assert_eq!(k.mul(r, r), x),
                        None => assert!(!squares.contains(&x)),
                    }
                }
            }
        }
    }

    #[test]
    fn forged_inputs() {
        let f = QuadField::new(13).unwrap();
        let mut p = f.primes_above(3).unwrap()[0];
        let r = QLocalRing::new(&f, p, 2).unwrap();
        // residues out of range are reduced, never overflowing
        let big = crate::residue::Res(u64::MAX, u64::MAX);
        let x = r.mul(big, big);
        assert_eq!(x, r.mul(r.reduce(u64::MAX as i128, u64::MAX as i128), r.reduce(u64::MAX as i128, u64::MAX as i128)));
        // reduce(i128::MIN, i128::MIN) is congruent to MIN + MIN w modulo P^2
        let m = r.reduce(i128::MIN, i128::MIN);
        let exact = QElt { a: BigInt::from(i128::MIN), b: BigInt::from(i128::MIN) };
        let p2 = f.ideal_mul(&p.ideal, &p.ideal).unwrap();
        assert!(m.0 < r.a && m.1 < r.c && f.in_ideal(&p2, &f.sub(&r.lift(m), &exact)));
        // an altered prime, and a prime of another field, are refused
        p.norm = 2;
        assert!(QLocalRing::new(&f, p, 1).is_err());
        let q = QuadField::new(5).unwrap().primes_above(11).unwrap()[0];
        assert!(QLocalRing::new(&f, q, 1).is_err());
    }

    #[test]
    fn extreme_inputs() {
        // HARD-D16-1 (the hardening review): every entry point at i128::MIN, i128::MAX and
        // u64::MAX agrees with the exact big-integer reduction, in ramified,
        // inert and split rings (the test runs in debug builds too, where an
        // overflow would panic)
        let f = QuadField::new(13).unwrap();
        let ram = QLocalRing::new(&f, f.primes_above(13).unwrap()[0], 3).unwrap();
        // the reviewer's case: 13^3 ramified, reduce(0, i128::MIN)
        assert_eq!(ram.reduce(0, i128::MIN), Res(156, 2));
        let rings = [
            ram,
            QLocalRing::new(&f, f.primes_above(2).unwrap()[0], 3).unwrap(), // inert
            QLocalRing::new(&f, f.primes_above(5).unwrap()[0], 2).unwrap(), // inert
            QLocalRing::new(&f, f.primes_above(3).unwrap()[1], 4).unwrap(), // split
        ];
        let vals = [i128::MIN, i128::MIN + 1, -1, 0, 1, i128::MAX - 1, i128::MAX];
        let exact = |r: &QLocalRing, x: i128, y: i128| r.from_qelt(&QElt { a: BigInt::from(x), b: BigInt::from(y) });
        for r in &rings {
            for &x in &vals {
                for &y in &vals {
                    let e = exact(r, x, y);
                    assert!(e.0 < r.a && e.1 < r.c);
                    assert_eq!(r.reduce(x, y), e, "reduce({}, {})", x, y);
                }
            }
            // residues built by hand, out of range
            let forged = [Res(u64::MAX, u64::MAX), Res(u64::MAX, 0), Res(0, u64::MAX), Res(r.a, r.c)];
            for &u in &forged {
                let cu = exact(r, u.0 as i128, u.1 as i128);
                assert_eq!(r.lift(u), r.lift(cu));
                assert_eq!(r.in_p(u), r.in_p(cu));
                assert_eq!(r.is_unit(u), r.is_unit(cu));
                assert_eq!(r.inv(u), r.inv(cu));
                assert_eq!(r.neg(u), r.neg(cu));
                for &v in &forged {
                    let cv = exact(r, v.0 as i128, v.1 as i128);
                    assert_eq!(r.add(u, v), r.add(cu, cv));
                    assert_eq!(r.sub(u, v), r.sub(cu, cv));
                    assert_eq!(r.mul(u, v), r.mul(cu, cv));
                }
                assert_eq!(r.pow(u, 5), r.pow(cu, 5));
            }
            assert_eq!(r.element(u64::MAX), r.element(u64::MAX % r.card));
        }
        // the residue field functions, on residues built by hand
        let k = QLocalRing::new(&f, f.primes_above(5).unwrap()[0], 1).unwrap();
        let zero_forged = Res(k.a, k.c);
        assert_eq!(k.sqrt(zero_forged), Some(k.zero()));
        for &u in &[Res(u64::MAX, u64::MAX), Res(u64::MAX, 0), zero_forged] {
            let cu = k.from_qelt(&QElt { a: BigInt::from(u.0), b: BigInt::from(u.1) });
            assert_eq!(k.sqrt(u), k.sqrt(cu));
            assert_eq!(k.distinct_roots(u, zero_forged), k.distinct_roots(cu, k.zero()));
        }
        // from_qelt at the extremes of big integers
        let r = &rings[0];
        let huge = QElt { a: BigInt::from(i128::MIN) * BigInt::from(i128::MAX), b: BigInt::from(i128::MAX) * BigInt::from(3) };
        let u = r.from_qelt(&huge);
        assert!(u.0 < r.a && u.1 < r.c && f.in_ideal(&f.ideal_mul(&r.prime.ideal, &f.ideal_mul(&r.prime.ideal, &r.prime.ideal).unwrap()).unwrap(), &f.sub(&r.lift(u), &huge)));
    }
}
