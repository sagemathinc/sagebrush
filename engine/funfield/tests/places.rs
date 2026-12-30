//! Places of k(t) by second ways: division after division, the degree of a principal divisor, homomorphisms, the
//! infinite place as s = 0, the number of places by its formula.

use sagebrush_bigint::BigUint;
use sagebrush_funfield::{count_places, places, Element, Fq, Place, PlaceError, Poly, Polys, RationalField, ResidueField};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn poly(&mut self, k: &RationalField, len: usize) -> Poly {
        let n = self.next() as usize % (len + 1);
        k.ring().trim((0..n).map(|_| self.next() % k.constants().q()).collect())
    }
    fn element(&mut self, k: &RationalField, len: usize) -> Element {
        loop {
            let (a, b) = (self.poly(k, len), self.poly(k, len));
            if let Some(x) = k.element(&a, &b) {
                return x;
            }
        }
    }
}

fn fields() -> Vec<RationalField> {
    let f = |p, g: &[u64]| RationalField::new(ResidueField::new(p, g.to_vec()).unwrap());
    vec![f(2, &[0, 1]), f(3, &[0, 1]), f(5, &[0, 1]), f(2, &[1, 1, 1]), f(2, &[1, 1, 0, 1]), f(3, &[1, 0, 1]), f(5, &[2, 0, 1]), f((1 << 61) - 1, &[0, 1])]
}

/// Some places of small degree, the infinite one and one of degree 11.
fn some(k: &RationalField, rng: &mut Rng) -> Vec<Place> {
    let mut out = vec![Place::Infinite];
    let mut degrees = vec![1, 1, 2, 3, 4, 11];
    while let Some(d) = degrees.last() {
        let mut a: Poly = (0..*d).map(|_| rng.next() % k.constants().q()).collect();
        a.push(1 + rng.next() % (k.constants().q() - 1));
        if let Ok(p) = Place::finite(k.ring(), &a) {
            assert_eq!(p.degree(), *d);
            out.push(p);
            degrees.pop();
        }
    }
    out
}

/// v_P by its definition.
fn slow(r: &Polys, p: &Place, x: &Element) -> Option<i64> {
    if x.is_zero() {
        return None;
    }
    let Place::Finite(pi) = p else { return Some(x.den().len() as i64 - x.num().len() as i64) };
    let count = |a: &[Fq]| {
        let (mut a, mut n) = (a.to_vec(), 0);
        while let Some(b) = r.exact(&a, pi) {
            a = b;
            n += 1;
        }
        n
    };
    Some(count(x.num()) - count(x.den()))
}

#[test]
fn valuations_and_divisors() {
    for (n, k) in fields().iter().enumerate() {
        let mut rng = Rng(n as u64);
        let ps = some(k, &mut rng);
        for _ in 0..60 {
            let (mut x, mut y) = (rng.element(k, 7), rng.element(k, 7));
            // zeros and poles at the places of the list
            for p in &ps {
                let e = (rng.next() % 7) as i64 - 3;
                let w = p.lift(k, &[1], e).unwrap();
                assert_eq!(slow(k.ring(), p, &w), Some(e));
                x = k.mul(&x, &w);
                if rng.next() % 2 == 0 {
                    y = k.mul(&y, &w);
                }
            }
            let (s, m) = (k.add(&x, &y), k.mul(&x, &y));
            let all = k.valuations(&ps, &x);
            for (p, v) in ps.iter().zip(all) {
                assert_eq!(v, slow(k.ring(), p, &x));
                assert_eq!(v, p.valuation(k, &x));
                let w = p.valuation(k, &y);
                assert_eq!(p.valuation(k, &m), v.zip(w).map(|(a, b)| a + b));
                if let (Some(a), Some(b)) = (v, w) {
                    match p.valuation(k, &s) {
                        Some(c) if a == b => assert!(c >= a),
                        c => assert!(c == Some(a.min(b)) || (a == b && c.is_none())),
                    }
                }
            }
            let Some(d) = k.divisor(&x) else {
                assert!(x.is_zero());
                continue;
            };
            assert_eq!(d.iter().map(|(p, e)| e * p.degree() as i64).sum::<i64>(), 0);
            for (p, e) in &d {
                assert_ne!(*e, 0);
                assert_eq!(slow(k.ring(), p, &x), Some(*e));
            }
            assert!(d.windows(2).all(|w| w[0].0.order(&w[1].0).is_lt()));
            for p in &ps {
                assert_eq!(slow(k.ring(), p, &x).unwrap(), d.iter().find(|(o, _)| o == p).map_or(0, |(_, e)| *e));
            }
            let i = k.divisor(&k.inv(&x).unwrap()).unwrap();
            assert_eq!(i, d.into_iter().map(|(p, e)| (p, -e)).collect::<Vec<_>>());
        }
    }
}

#[test]
fn residues_and_lifts() {
    for (n, k) in fields().iter().enumerate() {
        let mut rng = Rng(50 + n as u64);
        let r = k.ring();
        for p in some(k, &mut rng) {
            let modulus = match &p {
                Place::Finite(pi) => pi.clone(),
                // the residue field is k: constants multiply as they are
                Place::Infinite => vec![0, 1],
            };
            let w = p.uniformizer(k);
            assert_eq!(p.valuation(k, &w), Some(1));
            assert_eq!(p.residue(k, &w, 1), Some(vec![1]));
            for _ in 0..40 {
                let c = r.rem(&rng.poly(k, 12), &modulus);
                let e = (rng.next() % 9) as i64 - 4;
                let x = p.lift(k, &c, e).unwrap();
                assert_eq!(p.residue(k, &x, e), Some(c.clone()));
                assert!(c.is_empty() || p.valuation(k, &x) == Some(e));
                // one more digit doesn't change this one, and x less its lift goes up
                let y = k.add(&x, &p.lift(k, &[1], e + 1).unwrap());
                assert_eq!(p.residue(k, &y, e), Some(c));

                let (a, b) = (rng.element(k, 9), rng.element(k, 9));
                let (Some(i), Some(j)) = (p.valuation(k, &a), p.valuation(k, &b)) else { continue };
                let (u, v) = (p.residue(k, &a, i).unwrap(), p.residue(k, &b, j).unwrap());
                assert!(!u.is_empty() && !v.is_empty());
                assert_eq!(p.residue(k, &a, i + 1), None);
                assert_eq!(p.residue(k, &a, i - 1), Some(vec![]));
                assert_eq!(p.residue(k, &k.mul(&a, &b), i + j), Some(r.rem(&r.mul(&u, &v), &modulus)));
                let m = i.min(j);
                let sum = r.add(&p.residue(k, &a, m).unwrap(), &p.residue(k, &b, m).unwrap());
                assert_eq!(p.residue(k, &k.add(&a, &b), m), Some(sum));
                let less = k.add(&a, &k.neg(&p.lift(k, &u, i).unwrap()));
                assert!(p.valuation(k, &less).is_none_or(|v| v > i));
            }
            assert_eq!(p.residue(k, &k.polynomial(&[]), 5), Some(vec![]));
        }
        assert_eq!(Place::Infinite.lift(k, &[0, 1], 0), None);
    }
}

#[test]
fn infinity_as_s_equal_to_0() {
    for (n, k) in fields().iter().enumerate() {
        let mut rng = Rng(90 + n as u64);
        let zero = Place::finite(k.ring(), &[0, 1]).unwrap();
        for _ in 0..200 {
            let x = rng.element(k, 9);
            // x(1/s) = s^(deg den - deg num) rev(num)/rev(den)
            let rev = |a: &[Fq]| a.iter().rev().copied().collect::<Vec<_>>();
            let mut y = k.element(&rev(x.num()), &rev(x.den())).unwrap();
            if !x.is_zero() {
                y = k.mul(&y, &zero.lift(k, &[1], x.den().len() as i64 - x.num().len() as i64).unwrap());
            }
            assert_eq!(Place::Infinite.valuation(k, &x), zero.valuation(k, &y));
            for e in -3..4 {
                assert_eq!(Place::Infinite.residue(k, &x, e), zero.residue(k, &y, e));
            }
        }
    }
}

#[test]
fn all_places_of_a_degree() {
    for (k, top) in fields().iter().zip([10, 6, 5, 5, 3, 3, 2]) {
        for d in 1..=top {
            let (all, next) = places(k, d, None, usize::MAX);
            assert!(next.is_none());
            let q = k.constants().q();
            let n = all.len() + usize::from(d == 1);
            assert_eq!(BigUint::from(n), count_places(q, d as u32), "q = {q}, degree {d}");
            assert!(all.windows(2).all(|w| w[0].order(&w[1]).is_lt()));
            // in pieces: the same
            let (mut got, mut at) = (vec![], None);
            loop {
                let (some, next) = places(k, d, at, 37);
                got.extend(some);
                at = next;
                if at.is_none() {
                    break;
                }
            }
            assert_eq!(got, all);
        }
    }
    // sum over e | d of e N_e = q^d, far beyond 2^64
    let sum: BigUint = (1..=60u32).filter(|e| 60 % e == 0).map(|e| (count_places(9, e) - BigUint::from(u32::from(e == 1))) * BigUint::from(e)).sum();
    assert_eq!(sum, BigUint::from(9u32).pow(60));
}

#[test]
fn what_gives_no_place() {
    for k in fields() {
        let r = k.ring();
        assert_eq!(Place::finite(r, &[]), Err(PlaceError::Constant));
        assert_eq!(Place::finite(r, &[1]), Err(PlaceError::Constant));
        assert_eq!(Place::finite(r, &[1, 0, 0]), Err(PlaceError::Constant));
        let a = Place::finite(r, &[1, 1]).unwrap();
        assert_eq!(Place::finite(r, &r.mul(&[1, 1], &[1, 1])), Err(PlaceError::Reducible));
        // not monic: the same place
        let c = k.constants().q() - 1;
        assert_eq!(Place::finite(r, &r.scale(&[1, 1], c)), Ok(a));
        assert!(k.divisor(&k.polynomial(&[])).is_none() && k.inv(&k.polynomial(&[])).is_none() && k.element(&[1], &[0]).is_none());
        assert_eq!(k.divisor(&k.polynomial(&[1])), Some(vec![]));
    }
}
