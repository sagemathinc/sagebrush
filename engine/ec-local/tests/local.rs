//! Z at p, and F_q[t] at t for q = 2, 3, 4, 5, 9 (the field itself of
//! characteristic 2 and 3): the type, f and c don't change with the model.

use sagebrush_bigint::BigInt;
use sagebrush_ec_local::{finite, local_data, tate, zp::Fp, zp::Zp, Finite, Kodaira, Local, Model, Residue};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        // splitmix64
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n
    }
}

/// F_p[u]/(u^2 - g u - h), elements a + b p.
struct F2 {
    p: u64,
    g: u64,
    h: u64,
}
impl Residue for F2 {
    type F = u64;
    fn characteristic(&self) -> u64 {
        self.p
    }
    fn int(&self, n: i64) -> u64 {
        n.rem_euclid(self.p as i64) as u64
    }
    fn add(&self, x: &u64, y: &u64) -> u64 {
        let p = self.p;
        (x % p + y % p) % p + (x / p + y / p) % p * p
    }
    fn sub(&self, x: &u64, y: &u64) -> u64 {
        let p = self.p;
        (x % p + p - y % p) % p + (x / p + p - y / p) % p * p
    }
    fn mul(&self, x: &u64, y: &u64) -> u64 {
        let p = self.p;
        let (a, b, c, d) = (x % p, x / p, y % p, y / p);
        (a * c + b * d * self.h) % p + (a * d + b * c + b * d * self.g) % p * p
    }
    fn inv(&self, x: &u64) -> u64 {
        assert!(*x != 0);
        finite::pow(self, x, self.p * self.p - 2)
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
    fn quadratic(&self, a: &u64, b: &u64, c: &u64) -> sagebrush_ec_local::Quad<u64> {
        finite::quadratic(self, a, b, c)
    }
    fn cubic_roots(&self, b: &u64, c: &u64, d: &u64) -> u32 {
        finite::cubic_roots(self, b, c, d)
    }
}
impl Finite for F2 {
    fn degree(&self) -> u32 {
        2
    }
}

/// k[t] at t, with w = t: coefficients, constant term first, no zeros at the end.
struct Kt<K>(K);
impl<K: Residue<F = u64>> Kt<K> {
    fn trim(&self, mut x: Vec<u64>) -> Vec<u64> {
        while x.last() == Some(&0) {
            x.pop();
        }
        x
    }
}
impl<K: Residue<F = u64>> Local for Kt<K> {
    type R = Vec<u64>;
    type K = K;
    fn field(&self) -> &K {
        &self.0
    }
    fn int(&self, n: i64) -> Vec<u64> {
        self.trim(vec![self.0.int(n)])
    }
    fn add(&self, x: &Vec<u64>, y: &Vec<u64>) -> Vec<u64> {
        let at = |v: &Vec<u64>, i| v.get(i).copied().unwrap_or(0);
        self.trim((0..x.len().max(y.len())).map(|i| self.0.add(&at(x, i), &at(y, i))).collect())
    }
    fn sub(&self, x: &Vec<u64>, y: &Vec<u64>) -> Vec<u64> {
        let at = |v: &Vec<u64>, i| v.get(i).copied().unwrap_or(0);
        self.trim((0..x.len().max(y.len())).map(|i| self.0.sub(&at(x, i), &at(y, i))).collect())
    }
    fn mul(&self, x: &Vec<u64>, y: &Vec<u64>) -> Vec<u64> {
        let mut z = vec![0; x.len() + y.len()];
        for (i, a) in x.iter().enumerate() {
            for (j, b) in y.iter().enumerate() {
                z[i + j] = self.0.add(&z[i + j], &self.0.mul(a, b));
            }
        }
        self.trim(z)
    }
    fn val(&self, x: &Vec<u64>) -> Option<u32> {
        x.iter().position(|c| *c != 0).map(|v| v as u32)
    }
    fn residue(&self, x: &Vec<u64>, k: u32) -> u64 {
        assert!(self.divides(k, x));
        x.get(k as usize).copied().unwrap_or(0)
    }
    fn lift(&self, c: &u64, k: u32) -> Vec<u64> {
        let mut x = vec![0; k as usize];
        x.push(*c);
        self.trim(x)
    }
    fn shift(&self, x: &Vec<u64>, k: u32) -> Vec<u64> {
        assert!(self.divides(k, x));
        x.iter().skip(k as usize).copied().collect()
    }
}

/// A random change of model, then a_i times w^i: the local data stay, with one round more.
fn unchanged<L: Local>(l: &L, a: &Model<L::R>, random: &mut dyn FnMut() -> L::R, w: &L::R) -> Option<Kodaira> {
    let (d, min) = tate(l, a)?;
    assert_eq!(local_data(l, a).as_ref(), Some(&d));
    let (r, s, t) = (random(), random(), random());
    let b = a.change(l, &r, &s, &t);
    assert_eq!(tate(l, &b)?.0, d);
    let mut c = b.0.clone();
    for (x, i) in c.iter_mut().zip([1, 2, 3, 4, 6]) {
        for _ in 0..i {
            *x = l.mul(x, w);
        }
    }
    let scaled = tate(l, &Model(c))?.0;
    assert_eq!((scaled.kodaira, scaled.f, scaled.c, scaled.split, scaled.v_disc), (d.kodaira, d.f, d.c, d.split, d.v_disc));
    assert_eq!(scaled.rounds, d.rounds + 1);
    // the minimal model is one: the same data, no round, v(disc) as said
    let (e, _) = tate(l, &min.model)?;
    assert_eq!((e.kodaira, e.f, e.c, e.rounds), (d.kodaira, d.f, d.c, 0));
    assert_eq!(l.val(&min.model.invariants(l).disc), Some(d.v_disc));
    Some(d.kodaira)
}

fn all_types(seen: &std::collections::HashSet<Kodaira>, what: &str) {
    use Kodaira::*;
    for k in [I(0), I(1), I(2), I(3), II, III, IV, IStar(0), IStar(1), IStar(2), IStar(3), IVStar, IIIStar, IIStar] {
        assert!(seen.contains(&k), "{what}: no {k} among the random curves");
    }
}

fn over_z(p: u64) {
    let l = Zp::new(p);
    let mut rng = Rng(p);
    let mut seen = std::collections::HashSet::new();
    for _ in 0..20000 {
        let a = Model([0, 1, 2, 3, 4].map(|_| {
            let e = rng.below(8) as u32;
            BigInt::from(p).pow(e) * BigInt::from(rng.below(2 * p + 9) as i64 - p as i64)
        }));
        let mut random = || BigInt::from(rng.below(1000) as i64 - 500);
        seen.extend(unchanged(&l, &a, &mut random, &BigInt::from(p)));
    }
    all_types(&seen, &format!("Z at {p}"));
}

fn over_kt<K: Residue<F = u64>>(k: K, q: u64, seed: u64) {
    let l = Kt(k);
    let mut rng = Rng(seed);
    let mut seen = std::collections::HashSet::new();
    for _ in 0..20000 {
        let a = Model([0, 1, 2, 3, 4].map(|_| {
            let mut x = vec![0; rng.below(8) as usize];
            x.extend((0..rng.below(4)).map(|_| rng.below(q)));
            l.trim(x)
        }));
        let mut random = || l.trim((0..rng.below(5)).map(|_| rng.below(q)).collect());
        let w = l.lift(&l.field().int(1), 1);
        seen.extend(unchanged(&l, &a, &mut random, &w));
    }
    all_types(&seen, &format!("F_{q}[t]"));
}

// (a test for each ring: they run at the same time)
macro_rules! rings {
    ($($name:ident: $run:expr;)*) => { $(#[test] fn $name() { $run })* };
}
rings! {
    z_at_2: over_z(2);
    z_at_3: over_z(3);
    z_at_5: over_z(5);
    z_at_7: over_z(7);
    z_at_101: over_z(101);
    f2_t: over_kt(Fp(2), 2, 1);
    f3_t: over_kt(Fp(3), 3, 2);
    f5_t: over_kt(Fp(5), 5, 3);
    f4_t: over_kt(F2 { p: 2, g: 1, h: 1 }, 4, 4);
    f9_t: over_kt(F2 { p: 3, g: 0, h: 2 }, 9, 5);
}

/// Roots of quadratics and cubics against trying every element.
fn roots<K: Residue<F = u64>>(k: &K, q: u64) {
    use sagebrush_ec_local::{Cubic, Quad};
    let value = |c: &[u64], x| c.iter().rev().fold(0, |s, a| k.add(&k.mul(&s, &x), a));
    for b in 0..q {
        for c in 0..q {
            for a in 1..q {
                let n = (0..q).filter(|x| value(&[c, b, a], *x) == 0).count();
                let slope = |x| k.add(&k.mul(&k.scale(2, &a), &x), &b);
                match k.quadratic(&a, &b, &c) {
                    Quad::Split => assert_eq!(n, 2),
                    Quad::Inert => assert_eq!(n, 0),
                    Quad::Double(x) => assert!(n == 1 && value(&[c, b, a], x) == 0 && slope(x) == 0),
                }
            }
            for d in 0..q {
                let f = [d, c, b, 1];
                let zeros: Vec<u64> = (0..q).filter(|x| value(&f, *x) == 0).collect();
                // the multiplicity of the root x: the cubic is (T - x)(T^2 + (b + x) T + ...)
                let mult = |x: u64| {
                    let g1 = k.add(&b, &x);
                    let g0 = k.add(&c, &k.mul(&x, &g1));
                    1 + u32::from(value(&[g0, g1, 1], x) == 0) * (1 + u32::from(k.add(&x, &x) == k.neg(&g1)))
                };
                match k.cubic(&b, &c, &d) {
                    Cubic::Distinct(m) => assert!(m as usize == zeros.len() && zeros.iter().all(|x| mult(*x) == 1)),
                    Cubic::Double(x) => assert!(zeros.contains(&x) && mult(x) == 2),
                    Cubic::Triple(x) => assert!(zeros == [x] && mult(x) == 3),
                }
            }
        }
    }
}

#[test]
fn roots_by_trying() {
    for p in [2, 3, 5, 7, 11, 13] {
        roots(&Fp(p), p);
    }
    roots(&F2 { p: 2, g: 1, h: 1 }, 4);
    roots(&F2 { p: 3, g: 0, h: 2 }, 9);
    roots(&F2 { p: 5, g: 0, h: 2 }, 25);
}

#[test]
fn singular_is_none() {
    let l = Zp::new(2);
    let zero = Model([0, 0, 0, 0, 0].map(BigInt::from));
    assert!(tate(&l, &zero).is_none() && local_data(&l, &zero).is_none());
}
