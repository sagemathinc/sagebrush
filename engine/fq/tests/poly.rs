//! Polynomials over F_q against slow second ways: products coefficient by coefficient, factors by trial division
//! with every monic polynomial, the number of irreducibles by its formula.

use sagebrush_fq::{poly::Polys, Fq, ResidueField};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn poly(&mut self, r: &Polys, len: usize) -> Vec<Fq> {
        r.trim((0..len).map(|_| self.next() % r.field().q()).collect())
    }
}

/// The first irreducible polynomial of degree f over F_p, by the test that `counts` checks.
fn field(p: u64, f: usize) -> ResidueField {
    if f == 1 {
        return ResidueField::prime(p);
    }
    let r = Polys::new(ResidueField::prime(p));
    let mut rng = Rng(p ^ f as u64);
    loop {
        let mut g = rng.poly(&r, f);
        g.resize(f, 0);
        g.push(1);
        if r.is_irreducible(&g) {
            return ResidueField::new(p, g).unwrap();
        }
    }
}

const FIELDS: [(u64, usize); 13] =
    [(2, 1), (3, 1), (5, 1), (2, 2), (2, 3), (3, 2), (5, 2), (3, 5), (2, 63), (3, 40), (65537, 3), ((1 << 61) - 1, 1), (4294967291, 1)];

fn slow_mul(r: &Polys, a: &[Fq], b: &[Fq]) -> Vec<Fq> {
    let k = r.field();
    let mut c = vec![0; a.len() + b.len()];
    for (i, s) in a.iter().enumerate() {
        for (j, t) in b.iter().enumerate() {
            c[i + j] = k.add(c[i + j], k.mul(*s, *t));
        }
    }
    r.trim(c)
}

#[test]
fn products_and_divisions() {
    for (n, (p, f)) in FIELDS.into_iter().enumerate() {
        let r = Polys::new(field(p, f));
        let mut rng = Rng(n as u64);
        // (the last lengths take Newton's way)
        for (la, lb) in [(0, 0), (0, 3), (1, 1), (1, 7), (2, 2), (5, 3), (9, 9), (30, 12), (40, 41), (130, 60), (99, 49), (98, 49), (97, 49), (33, 33), (65, 40), (130, 129), (402, 201), (401, 201), (430, 205)] {
            // (the slow product takes too long there for the longest)
            if f > 5 && la + lb > 200 {
                continue;
            }
            for _ in 0..if la + lb > 200 { 1 } else { 4 } {
                let (a, b) = (rng.poly(&r, la), rng.poly(&r, lb));
                let c = r.mul(&a, &b);
                assert_eq!(c, slow_mul(&r, &a, &b), "q = {p}^{f}");
                if b.is_empty() {
                    continue;
                }
                let (q, s) = r.divrem(&a, &b);
                assert!(s.len() < b.len());
                assert_eq!(r.add(&slow_mul(&r, &q, &b), &s), a, "q = {p}^{f}, lengths {la}, {lb}");
                assert_eq!(r.exact(&c, &b), Some(a.clone()));
                assert_eq!(r.sub(&r.add(&a, &b), &b), a);
                assert_eq!(r.add(&a, &r.neg(&a)), vec![]);
            }
        }
        // lacunary: remainders and quotients with zeros at the end
        let mut a = vec![0; 120];
        a.push(1);
        let mut b = vec![1];
        b.resize(60, 0);
        b.push(1);
        let (q, s) = r.divrem(&a, &b);
        assert_eq!(r.add(&slow_mul(&r, &q, &b), &s), a);
    }
}

#[test]
fn common_divisors() {
    for (n, (p, f)) in FIELDS.into_iter().enumerate() {
        let r = Polys::new(field(p, f));
        let mut rng = Rng(100 + n as u64);
        for _ in 0..12 {
            let (a, b, c) = (rng.poly(&r, 9), rng.poly(&r, 7), rng.poly(&r, 5));
            let (x, y) = (r.mul(&a, &c), r.mul(&b, &c));
            let g = r.gcd(&x, &y);
            let (h, s, t) = r.xgcd(&x, &y);
            assert_eq!(g, h);
            assert_eq!(r.add(&r.mul(&s, &x), &r.mul(&t, &y)), g);
            if x.is_empty() && y.is_empty() {
                assert!(g.is_empty());
                continue;
            }
            assert_eq!(g.last(), Some(&1));
            assert!(r.exact(&x, &g).is_some() && r.exact(&y, &g).is_some());
            assert!(c.is_empty() || r.exact(&g, &c).is_some());
            if b.len() > 1 {
                match r.inv_mod(&a, &b) {
                    Some(i) => assert_eq!(r.rem(&r.mul(&i, &a), &b), vec![1]),
                    None => assert_ne!(r.gcd(&a, &b), vec![1]),
                }
            }
        }
    }
}

/// Every monic polynomial of degree d.
fn monics(q: u64, d: u32) -> impl Iterator<Item = Vec<Fq>> {
    (0..q.pow(d)).map(move |mut n| {
        let mut a: Vec<Fq> = (0..d).map(|_| { let c = n % q; n /= q; c }).collect();
        a.push(1);
        a
    })
}

/// The monic irreducible factors by trial division, in the order of the monic polynomials.
fn slow_factor(r: &Polys, a: &[Fq]) -> Vec<(Vec<Fq>, usize)> {
    let mut a = r.monic(a);
    let mut out = vec![];
    let mut d = 1;
    while a.len() > 1 {
        if 2 * d as usize > a.len() - 1 {
            out.push((a, 1));
            break;
        }
        for g in monics(r.field().q(), d) {
            let mut e = 0;
            while let Some(b) = r.exact(&a, &g) {
                a = b;
                e += 1;
            }
            if e > 0 {
                out.push((g, e));
            }
        }
        d += 1;
    }
    let mut joined: Vec<(Vec<Fq>, usize)> = vec![];
    for (g, e) in out {
        match joined.iter_mut().find(|(h, _)| *h == g) {
            Some((_, n)) => *n += e,
            None => joined.push((g, e)),
        }
    }
    joined.sort_by(|(f, _), (g, _)| f.len().cmp(&g.len()).then_with(|| f.iter().rev().cmp(g.iter().rev())));
    joined
}

#[test]
fn factors_by_trial_division() {
    for (p, f, top) in [(2, 1, 9), (3, 1, 6), (5, 1, 4), (2, 2, 5), (2, 3, 3), (3, 2, 3)] {
        let r = Polys::new(field(p, f));
        let mut rng = Rng(p + f as u64);
        for d in 1..=top {
            let every = r.field().q().pow(d) <= 800;
            let some: Vec<_> = if every { monics(r.field().q(), d).collect() } else { (0..200).map(|_| { let mut a = rng.poly(&r, d as usize); a.resize(d as usize, 0); a.push(1); a }).collect() };
            for a in some {
                let want = slow_factor(&r, &a);
                assert_eq!(r.factor(&a), want, "q = {p}^{f}: {a:?}");
                assert_eq!(r.is_irreducible(&a), want.len() == 1 && want[0].1 == 1, "q = {p}^{f}: {a:?}");
            }
        }
    }
}

#[test]
fn counts() {
    // the irreducible polynomials of degree d: sum over e | d of e N_e = q^d
    for (p, f, top) in [(2, 1, 11), (3, 1, 7), (5, 1, 5), (2, 2, 5), (3, 2, 3)] {
        let r = Polys::new(field(p, f));
        let q = r.field().q();
        let n: Vec<u64> = (1..=top).map(|d| monics(q, d).filter(|a| r.is_irreducible(a)).count() as u64).collect();
        for d in 1..=top as usize {
            let sum: u64 = (1..=d).filter(|e| d % e == 0).map(|e| e as u64 * n[e - 1]).sum();
            assert_eq!(sum, q.pow(d as u32), "q = {q}, degree {d}");
        }
    }
}

#[test]
fn factors_with_exponents() {
    // products of known factors, the characteristic and its powers among the exponents
    for (n, (p, f)) in FIELDS.into_iter().enumerate() {
        let r = Polys::new(field(p, f));
        let mut rng = Rng(200 + n as u64);
        let small = if p < 10 { p as usize } else { 2 };
        for _ in 0..3 {
            let mut a = vec![1];
            for e in [1, 2, small, small + 1, small * small] {
                let g = rng.poly(&r, 4);
                if g.len() > 1 {
                    for _ in 0..e {
                        a = r.mul(&a, &g);
                    }
                }
            }
            let c = rng.next() % (r.field().q() - 1) + 1;
            let found = r.factor(&r.scale(&a, c));
            let mut b = vec![1];
            for (i, (g, e)) in found.iter().enumerate() {
                assert!(r.is_irreducible(g) && g.last() == Some(&1));
                assert!(found[..i].iter().all(|(h, _)| h != g));
                for _ in 0..*e {
                    b = r.mul(&b, g);
                }
                assert_eq!(r.remove(&a, g).0, *e);
            }
            assert_eq!(b, r.monic(&a), "q = {p}^{f}");
        }
        assert_eq!(r.factor(&[1]), vec![]);
    }
}

#[test]
fn exponents() {
    // the quick way against division after division
    for (p, f) in [(2, 1), (5, 1), (3, 2)] {
        let r = Polys::new(field(p, f));
        let mut rng = Rng(p);
        let b = vec![1, 1, 1];
        for e in 0..40 {
            let mut a = loop {
                let a = rng.poly(&r, 6);
                if !a.is_empty() {
                    break a;
                }
            };
            for _ in 0..e {
                a = r.mul(&a, &b);
            }
            let (mut slow, mut rest) = (0, a.clone());
            while let Some(q) = r.exact(&rest, &b) {
                rest = q;
                slow += 1;
            }
            assert!(slow >= e);
            assert_eq!(r.remove(&a, &b), (slow, rest), "q = {p}^{f}, exponent {e}");
        }
    }
}
