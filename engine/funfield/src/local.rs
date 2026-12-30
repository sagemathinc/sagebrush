//! The places of k(t) as valuations for Tate's algorithm (engine/ec-local): R = k[t], w = pi (F3).
//! At t = 0 everything is read off the coefficients, so places of degree 1 are moved there, and the infinite one
//! (F5).  Other places divide by pi.

use sagebrush_ec_local::{finite, Finite, Local, Quad, Residue};

/// The roots that `Residue` asks for, as ec-local finds them in any finite field.
macro_rules! roots {
    () => {
        fn proot(&self, x: &Self::F) -> Self::F {
            finite::proot(self, x)
        }
        fn is_square(&self, x: &Self::F) -> bool {
            finite::is_square(self, x)
        }
        fn quadratic(&self, a: &Self::F, b: &Self::F, c: &Self::F) -> Quad<Self::F> {
            finite::quadratic(self, a, b, c)
        }
        fn cubic_roots(&self, b: &Self::F, c: &Self::F, d: &Self::F) -> u32 {
            finite::cubic_roots(self, b, c, d)
        }
    };
}
use sagebrush_fq::{poly::Poly, poly::Polys, Fq, ResidueField};

/// A residue field with less than 2^64 elements.
pub struct Word(pub ResidueField);

/// k[t]/(pi) for any k and any degree.
pub struct Tower {
    ring: Polys,
    pi: Poly,
}

/// A residue field that knows its elements as polynomials in t modulo pi.
pub trait Digits: Residue {
    fn read(&self, a: &[Fq]) -> Self::F;
    fn write(&self, x: &Self::F) -> Poly;
    /// The element whose coefficients are the digits of n to the base q = |k|.
    fn nth(&self, mut n: u64, q: u64) -> Self::F {
        let mut a = vec![];
        while n > 0 {
            a.push(n % q);
            n /= q;
        }
        self.read(&a)
    }
}

impl Residue for Word {
    type F = Fq;
    fn characteristic(&self) -> u64 {
        self.0.p()
    }
    fn int(&self, n: i64) -> Fq {
        self.0.from_int(n)
    }
    fn add(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.add(*x, *y)
    }
    fn sub(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.sub(*x, *y)
    }
    fn mul(&self, x: &Fq, y: &Fq) -> Fq {
        self.0.mul(*x, *y)
    }
    fn inv(&self, x: &Fq) -> Fq {
        self.0.inv(*x).expect("the inverse of 0")
    }
    fn is_zero(&self, x: &Fq) -> bool {
        *x == 0
    }
    roots!();
}

impl Finite for Word {
    fn degree(&self) -> u32 {
        self.0.f()
    }
}

/// (For k prime, where pi is the field's polynomial; for other k only constants are read, at places of degree 1.)
impl Digits for Word {
    fn read(&self, a: &[Fq]) -> Fq {
        self.0.pack(a)
    }
    fn write(&self, x: &Fq) -> Poly {
        let mut a = self.0.unpack(*x);
        while a.last() == Some(&0) {
            a.pop();
        }
        a
    }
}

impl Residue for Tower {
    type F = Poly;
    fn characteristic(&self) -> u64 {
        self.ring.field().p()
    }
    fn int(&self, n: i64) -> Poly {
        self.ring.trim(vec![self.ring.field().from_int(n)])
    }
    fn add(&self, x: &Poly, y: &Poly) -> Poly {
        self.ring.add(x, y)
    }
    fn sub(&self, x: &Poly, y: &Poly) -> Poly {
        self.ring.sub(x, y)
    }
    fn mul(&self, x: &Poly, y: &Poly) -> Poly {
        self.ring.rem(&self.ring.mul(x, y), &self.pi)
    }
    fn inv(&self, x: &Poly) -> Poly {
        self.ring.inv_mod(x, &self.pi).expect("the inverse of 0")
    }
    fn is_zero(&self, x: &Poly) -> bool {
        x.is_empty()
    }
    roots!();
}

impl Finite for Tower {
    fn degree(&self) -> u32 {
        self.ring.field().f() * (self.pi.len() as u32 - 1)
    }
}

impl Digits for Tower {
    fn read(&self, a: &[Fq]) -> Poly {
        a.to_vec()
    }
    fn write(&self, x: &Poly) -> Poly {
        x.clone()
    }
}

impl Tower {
    pub fn new(ring: &Polys, pi: &[Fq]) -> Tower {
        Tower { ring: ring.clone(), pi: pi.to_vec() }
    }
}

/// k[t] at t = 0.
pub struct AtZero<'a> {
    pub ring: &'a Polys,
    pub k: Word,
}

impl<'a> AtZero<'a> {
    pub fn new(ring: &'a Polys) -> AtZero<'a> {
        AtZero { ring, k: Word(ring.field().clone()) }
    }
}

/// k[t] at pi, a monic irreducible polynomial.
pub struct AtPi<'a, K> {
    ring: &'a Polys,
    pi: &'a [Fq],
    k: K,
}

impl<'a, K: Digits> AtPi<'a, K> {
    pub fn new(ring: &'a Polys, pi: &'a [Fq], k: K) -> AtPi<'a, K> {
        AtPi { ring, pi, k }
    }

    fn power(&self, n: u32) -> Poly {
        let (mut r, mut b, mut n) = (vec![1], self.pi.to_vec(), n);
        while n > 0 {
            if n & 1 == 1 {
                r = self.ring.mul(&r, &b);
            }
            n >>= 1;
            if n > 0 {
                b = self.ring.mul(&b, &b);
            }
        }
        r
    }
}

/// The residue field at pi in one word, if k is prime and it fits.
pub fn word(ring: &Polys, pi: &[Fq]) -> Option<Word> {
    (ring.field().f() == 1).then(|| ResidueField::new(ring.field().p(), pi.to_vec())).flatten().map(|k| Word(k.without_tables()))
}

macro_rules! ring_of_polynomials {
    () => {
        type R = Poly;
        fn int(&self, n: i64) -> Poly {
            self.ring.trim(vec![self.ring.field().from_int(n)])
        }
        fn add(&self, x: &Poly, y: &Poly) -> Poly {
            self.ring.add(x, y)
        }
        fn sub(&self, x: &Poly, y: &Poly) -> Poly {
            self.ring.sub(x, y)
        }
        fn mul(&self, x: &Poly, y: &Poly) -> Poly {
            self.ring.mul(x, y)
        }
        fn scale(&self, n: i64, x: &Poly) -> Poly {
            self.ring.scale(x, self.ring.field().from_int(n))
        }
    };
}

impl Local for AtZero<'_> {
    ring_of_polynomials!();
    type K = Word;
    fn field(&self) -> &Word {
        &self.k
    }
    fn val(&self, x: &Poly) -> Option<u32> {
        x.iter().position(|c| *c != 0).map(|v| v as u32)
    }
    fn residue(&self, x: &Poly, n: u32) -> Fq {
        debug_assert!(self.divides(n, x));
        x.get(n as usize).copied().unwrap_or(0)
    }
    fn lift(&self, c: &Fq, n: u32) -> Poly {
        if *c == 0 {
            return vec![];
        }
        let mut x = vec![0; n as usize];
        x.push(*c);
        x
    }
    fn shift(&self, x: &Poly, n: u32) -> Poly {
        debug_assert!(self.divides(n, x));
        x.get(n as usize..).unwrap_or(&[]).to_vec()
    }
}

impl<K: Digits> Local for AtPi<'_, K> {
    ring_of_polynomials!();
    type K = K;
    fn field(&self) -> &K {
        &self.k
    }
    fn val(&self, x: &Poly) -> Option<u32> {
        (!x.is_empty()).then(|| self.ring.remove(x, self.pi).0 as u32)
    }
    fn divides(&self, n: u32, x: &Poly) -> bool {
        n == 0 || x.is_empty() || self.ring.rem(x, &self.power(n)).is_empty()
    }
    fn residue(&self, x: &Poly, n: u32) -> K::F {
        self.k.read(&self.ring.rem(&self.shift(x, n), self.pi))
    }
    fn lift(&self, c: &K::F, n: u32) -> Poly {
        self.ring.mul(&self.k.write(c), &self.power(n))
    }
    fn shift(&self, x: &Poly, n: u32) -> Poly {
        if n == 0 { x.clone() } else { self.ring.exact(x, &self.power(n)).expect("divisible by that power") }
    }
}
