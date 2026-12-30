//! Finite fields F_q = F_p[t]/(g), q = p^f < 2^64, an element packed in one word as c_0 + c_1 p + ... + c_(f-1) p^(f-1)
//!: 0 and 1 are 0 and 1, and for f = 1 the word is the residue itself.
//! For f >= 2 and q <= 4096 a product is a look-up in tables of logarithms, made at the first product.
pub mod poly;

use sagebrush_bigint::nmod::{is_prime, Modulus};
use std::sync::OnceLock;

/// Up to this q, products for f >= 2 go through tables of logarithms (at most 24 KB a field).
const TABLE_Q: u64 = 4096;
const REDUCIBLE: &str = "the modulus of this finite field isn't irreducible";

/// An element of a [`ResidueField`].
pub type Fq = u64;

/// The roots of a monic quadratic over F_q.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum QuadRoots {
    None,
    Double(Fq),
    Two(Fq, Fq),
}

#[derive(Clone, Debug)]
pub struct ResidueField {
    p: u64,
    f: u32,
    q: u64,
    m: Modulus,
    /// g monic of degree f, constant term first (f + 1 coefficients); [0, 1] when f = 1
    g: Vec<u64>,
    /// p = 2: g as bits, t^f included (f <= 63)
    bits: u64,
    logs: OnceLock<Logs>,
    /// never make `logs`
    plain: bool,
    /// q - 1 = 2^s t with t odd, and z^t for a nonsquare z
    two_part: OnceLock<(u32, u64, Fq)>,
}

/// exp[i] = w^i for 0 <= i < 2(q-1), log[w^i] = i for 0 <= i < q-1 (log[0] unused), w a generator of F_q^*.
#[derive(Clone, Debug)]
struct Logs {
    exp: Vec<u16>,
    log: Vec<u16>,
}

impl ResidueField {
    /// F_p[t]/(g). The caller has to know that g is irreducible modulo p: it isn't checked here, and if it's false, this is no field;
    /// a division, root or product may then panic. None if p isn't prime, g isn't monic of degree f >= 1 with all
    /// coefficients below p (constant term first), or p^f >= 2^64. Every element given to a method has to be < q.
    pub fn new(p: u64, g: Vec<u64>) -> Option<ResidueField> {
        if g.len() < 2 || g[g.len() - 1] != 1 || g.iter().any(|&c| c >= p) || !is_prime(p) {
            return None;
        }
        let f = u32::try_from(g.len() - 1).ok()?;
        let q = p.checked_pow(f)?;
        let bits = if p == 2 { g.iter().rev().fold(0, |b, &c| b << 1 | c) } else { 0 };
        Some(ResidueField { p, f, q, m: Modulus::new(p), g, bits, logs: OnceLock::new(), plain: false, two_part: OnceLock::new() })
    }

    /// The same field, never with tables, which cost some q products: for a field that is used for fewer than some hundred
    /// products, as the residue fields of the places of many curves are.
    pub fn without_tables(self) -> ResidueField {
        ResidueField { plain: true, ..self }
    }

    /// F_p; panics if p isn't prime.
    pub fn prime(p: u64) -> ResidueField {
        ResidueField::new(p, vec![0, 1]).expect("p is prime")
    }

    pub fn p(&self) -> u64 {
        self.p
    }

    pub fn f(&self) -> u32 {
        self.f
    }

    pub fn q(&self) -> u64 {
        self.q
    }

    /// Arithmetic modulo p.
    pub fn modulus(&self) -> &Modulus {
        &self.m
    }

    /// The defining polynomial g of t (monic, constant term first).
    pub fn modulus_poly(&self) -> &[u64] {
        &self.g
    }

    pub fn from_int(&self, c: i64) -> Fq {
        self.m.from_i64(c)
    }

    /// The coordinates c_0, ..., c_(f-1) of an element.
    pub fn unpack(&self, mut a: Fq) -> Vec<u64> {
        let mut out = Vec::with_capacity(self.f as usize);
        for _ in 0..self.f {
            out.push(a % self.p);
            a /= self.p;
        }
        out
    }

    /// The element of coordinates c_0, ..., c_(f-1), each below p.
    pub fn pack(&self, c: &[u64]) -> Fq {
        c.iter().rev().fold(0u64, |acc, &d| acc * self.p + d)
    }

    pub fn add(&self, a: Fq, b: Fq) -> Fq {
        if self.f == 1 {
            return self.m.add(a, b);
        }
        if self.p == 2 {
            return a ^ b;
        }
        self.digits(a, b, |s, t| self.m.add(s, t))
    }

    pub fn neg(&self, a: Fq) -> Fq {
        if self.f == 1 {
            return self.m.neg(a);
        }
        if self.p == 2 {
            return a;
        }
        self.digits(0, a, |s, t| self.m.sub(s, t))
    }

    /// op on each pair of coordinates.
    #[inline(always)]
    fn digits(&self, mut a: Fq, mut b: Fq, op: impl Fn(u64, u64) -> u64) -> Fq {
        let (mut r, mut place) = (0, 1);
        for i in 0..self.f {
            r += op(a % self.p, b % self.p) * place;
            a /= self.p;
            b /= self.p;
            if i + 1 < self.f {
                place *= self.p;
            }
        }
        r
    }

    pub fn sub(&self, a: Fq, b: Fq) -> Fq {
        if self.f == 1 {
            return self.m.sub(a, b);
        }
        if self.p == 2 {
            return a ^ b;
        }
        self.digits(a, b, |s, t| self.m.sub(s, t))
    }

    pub fn mul(&self, a: Fq, b: Fq) -> Fq {
        if self.f == 1 {
            return self.m.mul(a, b);
        }
        if let Some(l) = self.logs() {
            if a == 0 || b == 0 {
                return 0;
            }
            return l.exp[l.log[a as usize] as usize + l.log[b as usize] as usize] as Fq;
        }
        self.mul_poly(a, b)
    }

    /// The product by polynomials, for f >= 2.
    fn mul_poly(&self, mut a: Fq, mut b: Fq) -> Fq {
        if self.p == 2 {
            // Horner over the bits of b, from the top one: r <- t r + b_i a modulo g. r < 2^f <= 2^63 before each step
            let mut r = 0u64;
            for i in (0..64 - b.leading_zeros()).rev() {
                r <<= 1;
                r ^= self.bits & (r >> self.f).wrapping_neg();
                r ^= a & (b >> i & 1).wrapping_neg();
            }
            return r;
        }
        if self.f == 2 {
            // p < 2^32; with c = a_1 b_1: (a_0 b_0 - c g_0) + (a_0 b_1 + a_1 b_0 - c g_1) t
            let (a0, a1, b0, b1) = (a % self.p, a / self.p, b % self.p, b / self.p);
            let c = self.m.reduce(a1 * b1);
            // each term is at most (p - 1) p < 2^64, a sum of three below 2^66
            let r0 = a0 as u128 * b0 as u128 + c as u128 * (self.p - self.g[0]) as u128;
            let r1 = a0 as u128 * b1 as u128 + a1 as u128 * b0 as u128 + c as u128 * (self.p - self.g[1]) as u128;
            return self.m.reduce_u128(r0) + self.p * self.m.reduce_u128(r1);
        }
        // f >= 3, so p^2 < 2^43 (p^3 < 2^64), and f <= 40 (p >= 3): the at most 2f terms below p^2 of a coefficient sum below 2^50
        let f = self.f as usize;
        let (mut x, mut y, mut r) = ([0u64; 40], [0u64; 40], [0u64; 79]);
        for i in 0..f {
            (x[i], y[i]) = (a % self.p, b % self.p);
            a /= self.p;
            b /= self.p;
        }
        for i in 0..f {
            for j in 0..f {
                r[i + j] += x[i] * y[j];
            }
        }
        // t^f = -(g_0 + ... + g_(f-1) t^(f-1))
        for d in (f..2 * f - 1).rev() {
            let c = self.m.reduce(r[d]);
            if c != 0 {
                for k in 0..f {
                    r[d - f + k] += c * (self.p - self.g[k]);
                }
            }
        }
        r[..f].iter().rev().fold(0, |acc, &c| acc * self.p + self.m.reduce(c))
    }

    /// The tables, for f >= 2 and q <= [`TABLE_Q`]. An element whose powers first return to 1 after q - 1 steps generates F_q^*;
    /// there is one if g is irreducible.
    #[inline(always)]
    fn logs(&self) -> Option<&Logs> {
        if self.q > TABLE_Q || self.f == 1 || self.plain {
            return None;
        }
        Some(self.logs.get_or_init(|| {
            let n = self.q as usize - 1;
            let mut exp = Vec::with_capacity(2 * n);
            for w in 2..self.q {
                exp.clear();
                let mut x = 1;
                while exp.len() < n {
                    exp.push(x as u16);
                    x = self.mul_poly(x, w);
                    if x <= 1 {
                        break;
                    }
                }
                if x == 1 && exp.len() == n {
                    let mut log = vec![0; n + 1];
                    for (i, &x) in exp.iter().enumerate() {
                        log[x as usize] = i as u16;
                    }
                    exp.extend_from_within(..);
                    return Logs { exp, log };
                }
            }
            panic!("{REDUCIBLE}")
        }))
    }

    pub fn sqr(&self, a: Fq) -> Fq {
        self.mul(a, a)
    }

    pub fn pow(&self, a: Fq, mut e: u64) -> Fq {
        if let Some(l) = self.logs() {
            if a == 0 {
                return (e == 0) as Fq;
            }
            // both factors are below 4096
            let n = self.q - 1;
            return l.exp[(l.log[a as usize] as u64 * (e % n) % n) as usize] as Fq;
        }
        let mut r = 1;
        let mut b = a;
        while e > 0 {
            if e & 1 == 1 {
                r = self.mul(r, b);
            }
            e >>= 1;
            if e > 0 {
                b = self.mul(b, b);
            }
        }
        r
    }

    /// 1/a, for a != 0.
    pub fn inv(&self, a: Fq) -> Option<Fq> {
        if a == 0 {
            return None;
        }
        if self.f == 1 {
            return self.m.inv(a);
        }
        if let Some(l) = self.logs() {
            return Some(l.exp[self.q as usize - 1 - l.log[a as usize] as usize] as Fq);
        }
        if self.p == 2 {
            return Some(self.inv2(a));
        }
        let b = self.pow(a, self.q - 2);
        assert!(self.mul(a, b) == 1, "{REDUCIBLE}");
        Some(b)
    }

    /// 1/a for p = 2 and a != 0 by Euclid's algorithm on polynomials over F_2: s_i a = r_i modulo g throughout, and
    /// deg s_0 + deg r_1 <= f, deg s_1 + deg r_0 <= f, so every word fits and the result has degree below f.
    fn inv2(&self, a: Fq) -> Fq {
        let (mut r0, mut s0, mut r1, mut s1) = (self.bits, 0u64, a, 1u64);
        while r1 != 1 {
            assert!(r1 != 0, "{REDUCIBLE}");
            if r0.leading_zeros() > r1.leading_zeros() {
                (r0, s0, r1, s1) = (r1, s1, r0, s0);
                continue;
            }
            let d = r1.leading_zeros() - r0.leading_zeros();
            r0 ^= r1 << d;
            s0 ^= s1 << d;
            if r0 <= 1 {
                (r0, s0, r1, s1) = (r1, s1, r0, s0);
            }
        }
        s1
    }

    pub fn div(&self, a: Fq, b: Fq) -> Option<Fq> {
        self.inv(b).map(|bi| self.mul(a, bi))
    }

    pub fn is_square(&self, a: Fq) -> bool {
        self.p == 2 || a == 0 || self.pow(a, (self.q - 1) / 2) == 1
    }

    /// The p-th root (the inverse of Frobenius): a^(q/p).
    pub fn frobenius_root(&self, a: Fq) -> Fq {
        self.pow(a, self.q / self.p)
    }

    /// A square root, if a is a square (Tonelli-Shanks for p odd, a^(q/2) for p = 2); checked by squaring.
    pub fn sqrt(&self, a: Fq) -> Option<Fq> {
        if a == 0 {
            return Some(0);
        }
        let r = if self.p == 2 {
            self.pow(a, self.q / 2)
        } else {
            if !self.is_square(a) {
                return None;
            }
            let &(s, t, mut c) = self.two_part.get_or_init(|| {
                let s = (self.q - 1).trailing_zeros();
                let t = (self.q - 1) >> s;
                // a nonsquare, in the fixed order of packed words. For f odd a nonsquare of F_p stays one in F_q (its
                // square root would lie in F_(p^2), not inside F_q); for f even all of F_p are squares: begin at t
                let from = if self.f % 2 == 1 { 2 } else { self.p };
                let z = (from..self.q).find(|&z| !self.is_square(z)).expect("F_q has nonsquares for q odd");
                (s, t, self.pow(z, t))
            });
            let mut x = self.pow(a, t.div_ceil(2));
            let mut b = self.pow(a, t);
            let mut m = s;
            while b != 1 {
                let mut i = 0;
                let mut bb = b;
                while bb != 1 {
                    bb = self.sqr(bb);
                    i += 1;
                    // b has order 2^i with i < m in a field
                    assert!(i < m, "{REDUCIBLE}");
                }
                let mut w = c;
                for _ in 0..m - i - 1 {
                    w = self.sqr(w);
                }
                x = self.mul(x, w);
                c = self.sqr(w);
                b = self.mul(b, c);
                m = i;
            }
            x
        };
        assert_eq!(self.sqr(r), a, "square root check");
        Some(r)
    }

    /// The roots of T^2 + b T + c , each checked by substitution.
    pub fn quadratic_roots(&self, b: Fq, c: Fq) -> QuadRoots {
        let out = if self.p != 2 {
            let disc = self.sub(self.sqr(b), self.mul(self.from_int(4), c));
            let half = self.inv(2).unwrap();
            if disc == 0 {
                QuadRoots::Double(self.mul(self.neg(b), half))
            } else {
                match self.sqrt(disc) {
                    None => QuadRoots::None,
                    Some(r) => QuadRoots::Two(self.mul(self.sub(r, b), half), self.mul(self.neg(self.add(r, b)), half)),
                }
            }
        } else if b == 0 {
            QuadRoots::Double(self.sqrt(c).unwrap())
        } else {
            // T = b U, U^2 + U = c / b^2: linear over F_2 on the bits of the packed word (p = 2: one bit per coordinate)
            let d = self.div(c, self.sqr(b)).unwrap();
            match self.solve_artin_schreier(d) {
                None => QuadRoots::None,
                Some(u0) => QuadRoots::Two(self.mul(b, u0), self.mul(b, u0 ^ 1)),
            }
        };
        let check = |t: Fq| self.add(self.add(self.sqr(t), self.mul(b, t)), c) == 0;
        match out {
            QuadRoots::None => {}
            QuadRoots::Double(t) => assert!(check(t), "quadratic root check"),
            QuadRoots::Two(s, t) => assert!(check(s) && check(t) && s != t, "quadratic roots check"),
        }
        out
    }

    /// A U with U^2 + U = d in characteristic 2, or None (Gaussian elimination over F_2 on bit vectors).
    fn solve_artin_schreier(&self, d: Fq) -> Option<Fq> {
        let f = self.f as usize;
        // rows: (L(e_j) as bits, e_j as bits); reduce d by them
        let mut rows: Vec<(u64, u64)> = (0..f).map(|j| {
            let e = 1u64 << j;
            (self.sqr(e) ^ e, e)
        }).collect();
        let mut basis: Vec<(u64, u64)> = vec![];
        for r in rows.drain(..) {
            let mut r = r;
            for &(v, w) in &basis {
                if r.0 & (1u64 << (63 - v.leading_zeros())) != 0 {
                    r = (r.0 ^ v, r.1 ^ w);
                }
            }
            if r.0 != 0 {
                // keep the basis reduced at the new pivot
                let piv = 1u64 << (63 - r.0.leading_zeros());
                for b in basis.iter_mut() {
                    if b.0 & piv != 0 {
                        *b = (b.0 ^ r.0, b.1 ^ r.1);
                    }
                }
                basis.push(r);
            }
        }
        let (mut t, mut u) = (d, 0u64);
        for &(v, w) in &basis {
            if t & (1u64 << (63 - v.leading_zeros())) != 0 {
                t ^= v;
                u ^= w;
            }
        }
        if t == 0 { Some(u) } else { None }
    }

    /// All q elements, 0 first.
    pub fn elements(&self) -> impl Iterator<Item = Fq> {
        0..self.q
    }
}
