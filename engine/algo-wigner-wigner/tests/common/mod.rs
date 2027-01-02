#![allow(dead_code)]
use sagebrush_bigint::{from_limbs, gcd, BigInt};
use sf_wigner::*;
use sf_wigner_check::Claim;
use std::collections::BTreeMap;
use std::hash::{BuildHasher, BuildHasherDefault, DefaultHasher};

pub fn big(x: i64) -> BigInt {
    BigInt::from(x)
}

pub fn claim(x: &Exact) -> Claim {
    let int = |n: &Nat| from_limbs(false, n.words());
    Claim { negative: x.is_negative(), s: int(x.s()), n: int(x.n()), q: int(x.q()), over_sqrt_pi: x.over_sqrt_pi() }
}

pub fn never() -> impl FnMut() -> bool {
    || false
}

pub fn j3(j: [i32; 3], m: [i32; 3]) -> Exact {
    wigner_3j(j, m, &mut never()).unwrap()
}
pub fn cg(j: [i32; 3], m: [i32; 3]) -> Exact {
    clebsch_gordan(j, m, &mut never()).unwrap()
}
pub fn j6(j: [i32; 3], l: [i32; 3]) -> Exact {
    wigner_6j(j, l, &mut never()).unwrap()
}
pub fn j9(j: [[i32; 3]; 3]) -> Exact {
    wigner_9j(j, &mut never()).unwrap()
}

/// A sum of rational multiples of square roots of different squarefree numbers. These are linearly independent over
/// the rational numbers, so two sums are equal exactly if all their terms are.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Sum(BTreeMap<BigInt, (BigInt, BigInt)>);

impl Sum {
    pub fn int(x: i64) -> Sum {
        let mut s = Sum::default();
        s.add(big(1), big(x), big(1));
        s
    }
    pub fn of(x: &Exact) -> Sum {
        assert!(!x.over_sqrt_pi());
        Sum::from_claim(claim(x))
    }
    pub fn from_claim(c: Claim) -> Sum {
        let mut s = Sum::default();
        s.add(c.n, if c.negative { -c.s } else { c.s }, c.q);
        s
    }
    pub fn fraction(a: BigInt, b: BigInt) -> Sum {
        let mut s = Sum::default();
        s.add(big(1), a, b);
        s
    }
    /// (p, q) if this is the rational number p/q > 0
    pub fn rational(&self) -> (i64, i64) {
        assert_eq!(self.0.len(), 1);
        let (p, q) = &self.0[&big(1)];
        (p.to_string().parse().unwrap(), q.to_string().parse().unwrap())
    }
    /// sqrt(x), x > 0
    pub fn sqrt(x: i64) -> Sum {
        let (mut n, mut r, mut p) = (x, 1, 2);
        while p * p <= n {
            while n % (p * p) == 0 {
                n /= p * p;
                r *= p;
            }
            p += 1;
        }
        let mut s = Sum::default();
        s.add(big(n), big(r), big(1));
        s
    }
    fn add(&mut self, n: BigInt, a: BigInt, b: BigInt) {
        let (c, d) = self.0.remove(&n).unwrap_or((big(0), big(1)));
        let (x, y) = (a * &d + c * &b, b * d);
        if x != big(0) {
            let mut g = gcd(&x, &y);
            if y < big(0) {
                g = -g;
            }
            self.0.insert(n, (x / &g, y / &g));
        }
    }
    pub fn plus(&mut self, x: &Sum) {
        for (n, (a, b)) in &x.0 {
            self.add(n.clone(), a.clone(), b.clone());
        }
    }
    pub fn times(&self, x: &Sum) -> Sum {
        let mut r = Sum::default();
        for (n, (a, b)) in &self.0 {
            for (m, (c, d)) in &x.0 {
                let g = gcd(n, m);
                r.add(&(n / &g) * &(m / &g), a * c * &g, b * d);
            }
        }
        r
    }
    pub fn scaled(&self, a: i64, b: i64) -> Sum {
        let mut r = Sum::default();
        r.add(big(1), big(a), big(b));
        self.times(&r)
    }
}

/// Random numbers: the standard library's hash of a counter.
pub struct Random(pub u64);

impl Random {
    /// from a to b, both included
    pub fn range(&mut self, a: i32, b: i32) -> i32 {
        self.0 += 1;
        let h = BuildHasherDefault::<DefaultHasher>::default().hash_one(self.0);
        a + (h % (i64::from(b) - i64::from(a) + 1) as u64) as i32
    }
    /// a value with the parity of p
    pub fn even(&mut self, a: i32, b: i32, p: i32) -> i32 {
        let a = a + (a + p).rem_euclid(2);
        a + 2 * self.range(0, (b - a) / 2)
    }
    /// a side c <= max for the triangle a b c, if there is one
    pub fn side(&mut self, a: i32, b: i32, max: i32) -> Option<i32> {
        let (from, to) = ((a - b).abs(), (a + b).min(max));
        let to = to - (to + from) % 2;
        (from <= to).then(|| self.even(from, to, from))
    }
    /// a side common to the triangles (a, b, x) and (c, d, x)
    pub fn both(&mut self, a: i32, b: i32, c: i32, d: i32, max: i32) -> Option<i32> {
        let from = (a - b).abs().max((c - d).abs());
        let to = (a + b).min(c + d).min(max);
        let to = to - (to + from).rem_euclid(2);
        ((a + b + c + d) % 2 == 0 && from <= to).then(|| self.even(from, to, from))
    }
    pub fn three(&mut self, max: i32) -> ([i32; 3], [i32; 3]) {
        loop {
            let (a, b) = (self.range(0, max), self.range(0, max));
            let Some(c) = self.side(a, b, max) else { continue };
            let (x, y) = (self.even(-a, a, a), self.even(-b, b, b));
            if (x + y).abs() <= c {
                return ([a, b, c], [x, y, -x - y]);
            }
        }
    }
    pub fn six(&mut self, max: i32) -> [i32; 6] {
        loop {
            let (a, b, d) = (self.range(0, max), self.range(0, max), self.range(0, max));
            let Some(c) = self.side(a, b, max) else { continue };
            let Some(e) = self.side(d, c, max) else { continue };
            if let Some(f) = self.both(a, e, d, b, max) {
                return [a, b, c, d, e, f];
            }
        }
    }
    pub fn nine(&mut self, max: i32) -> [[i32; 3]; 3] {
        loop {
            let (a, b, d, e) = (self.range(0, max), self.range(0, max), self.range(0, max), self.range(0, max));
            let (Some(c), Some(f), Some(g), Some(h)) = (self.side(a, b, max), self.side(d, e, max), self.side(a, d, max), self.side(b, e, max)) else { continue };
            if let Some(i) = self.both(c, f, g, h, max) {
                return [[a, b, c], [d, e, f], [g, h, i]];
            }
        }
    }
}
