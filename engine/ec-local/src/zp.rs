//! Z with the p-adic valuation, p < 2^63: the smallest `Local`.

use crate::{finite, Finite, Local, Quad, Residue};
use num_integer::Integer;
use num_traits::{One, ToPrimitive, Zero};
use sagebrush_bigint::BigInt;

/// The integers modulo a prime p.
#[derive(Clone, Copy, Debug)]
pub struct Fp(pub u64);

impl Residue for Fp {
    type F = u64;

    fn characteristic(&self) -> u64 {
        self.0
    }
    fn int(&self, n: i64) -> u64 {
        (n as i128).rem_euclid(self.0 as i128) as u64
    }
    fn add(&self, x: &u64, y: &u64) -> u64 {
        ((*x as u128 + *y as u128) % self.0 as u128) as u64
    }
    fn sub(&self, x: &u64, y: &u64) -> u64 {
        if x >= y {
            x - y
        } else {
            self.0 - (y - x)
        }
    }
    fn mul(&self, x: &u64, y: &u64) -> u64 {
        ((*x as u128 * *y as u128) % self.0 as u128) as u64
    }
    fn inv(&self, x: &u64) -> u64 {
        debug_assert!(*x != 0);
        finite::pow(self, x, self.0 - 2)
    }
    fn is_zero(&self, x: &u64) -> bool {
        *x == 0
    }
    fn proot(&self, x: &u64) -> u64 {
        finite::proot(self, x)
    }
    fn is_square(&self, x: &u64) -> bool {
        finite::is_square(self, x)
    }
    fn quadratic(&self, a: &u64, b: &u64, c: &u64) -> Quad<u64> {
        finite::quadratic(self, a, b, c)
    }
    fn cubic_roots(&self, b: &u64, c: &u64, d: &u64) -> u32 {
        finite::cubic_roots(self, b, c, d)
    }
}

impl Finite for Fp {
    fn degree(&self) -> u32 {
        1
    }
}

/// Z at the prime p, with w = p.
pub struct Zp {
    field: Fp,
    p: BigInt,
}

impl Zp {
    /// p must be prime and below 2^63.
    pub fn new(p: u64) -> Zp {
        assert!((2..1 << 63).contains(&p));
        Zp { field: Fp(p), p: BigInt::from(p) }
    }
}

impl Local for Zp {
    type R = BigInt;
    type K = Fp;

    fn field(&self) -> &Fp {
        &self.field
    }
    fn int(&self, n: i64) -> BigInt {
        BigInt::from(n)
    }
    fn add(&self, x: &BigInt, y: &BigInt) -> BigInt {
        x + y
    }
    fn sub(&self, x: &BigInt, y: &BigInt) -> BigInt {
        x - y
    }
    fn mul(&self, x: &BigInt, y: &BigInt) -> BigInt {
        x * y
    }
    fn val(&self, x: &BigInt) -> Option<u32> {
        if x.is_zero() {
            return None;
        }
        let (mut x, mut v) = (x.clone(), 0);
        loop {
            let (q, r) = x.div_rem(&self.p);
            if !r.is_zero() {
                return Some(v);
            }
            x = q;
            v += 1;
        }
    }
    fn residue(&self, x: &BigInt, k: u32) -> u64 {
        self.shift(x, k).mod_floor(&self.p).to_u64().expect("a residue below p")
    }
    fn lift(&self, c: &u64, k: u32) -> BigInt {
        BigInt::from(*c) * self.power(k)
    }
    fn shift(&self, x: &BigInt, k: u32) -> BigInt {
        let (q, r) = x.div_rem(&self.power(k));
        assert!(r.is_zero(), "x is divisible by p^k");
        q
    }
}

impl Zp {
    fn power(&self, k: u32) -> BigInt {
        if k == 0 {
            BigInt::one()
        } else {
            self.p.pow(k)
        }
    }
}
