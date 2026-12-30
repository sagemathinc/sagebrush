//! Second ways of computing (S10): products against polynomials mod f, valuations against the norm, residue maps as
//! ring maps.
use num_integer::Integer;
use num_traits::{ToPrimitive, Zero};
use sagebrush_bigint::BigInt;
use sagebrush_nf::{Elt, Field, ResidueField};

fn poly(c: &[i64]) -> Vec<BigInt> {
    c.iter().map(|&x| BigInt::from(x)).collect()
}

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn small(&mut self, r: i64) -> i64 {
        (self.next() % (2 * r as u64 + 1)) as i64 - r
    }
}

/// Fields: a prime that divides every index (x^3 - 3x^2 + 2x + 40 = x(x - 1)(x - 2) + 40: 2 splits into three
/// primes of norm 2, and F_2 has only two elements), theta of index 11 (x^3 - 3 * 11^2), cyclotomic, Eisenstein at 3, ramified.
const FIELDS: &[&[i64]] = &[
    &[13, 0, 1],
    &[-119, 0, 1],
    &[40, 2, -3, 1],
    &[-363, 0, 0, 1],
    &[-2, 0, 0, 0, 1],
    &[1, 1, 1, 1, 1],
    &[7, -2, 0, 0, 0, 1],
    &[3, 3, 0, 0, 0, 0, 1],
    &[-2, 0, 0, 0, 0, 0, 0, 0, 1],
];

fn vp(n: &BigInt, p: u64) -> u32 {
    let bp = BigInt::from(p);
    let (mut v, mut m) = (0, n.clone());
    while !m.is_zero() && (&m % &bp).is_zero() {
        m = &m / &bp;
        v += 1;
    }
    v
}

fn random_elt(k: &Field, rng: &mut Rng, r: i64) -> Elt {
    Elt::S((0..k.degree()).map(|_| rng.small(r)).collect())
}

#[test]
fn products_against_polynomials() {
    let mut rng = Rng(12345);
    for f in FIELDS {
        let fz = poly(f);
        let k = Field::new(&fz).unwrap();
        for t in 0..60 {
            // small, then 40-bit, then 62-bit coordinates (i128 path, then big integers)
            let r = [9i64, 1 << 40, (1 << 62) - 1][t % 3];
            let (x, y) = (random_elt(&k, &mut rng, r), random_elt(&k, &mut rng, r));
            let xy = k.mul(&x, &y);
            let (a, da) = k.to_power(&x);
            let (b, db) = k.to_power(&y);
            let ab = sagebrush_classgroup::nf::order::polmulmod(&a, &b, &fz);
            let expect = k.from_power(&ab, &(&da * &db)).unwrap();
            assert_eq!(xy, expect, "{:?}", f);
            assert_eq!(k.mul(&y, &x), xy);
            assert_eq!(k.sub(&k.add(&x, &y), &y), x);
            // the small form exactly when every coordinate fits
            if let Elt::B(c) = &xy {
                assert!(c.iter().any(|v| v.to_i64().is_none()));
            }
        }
    }
}

#[test]
fn valuations_against_norms() {
    let mut rng = Rng(777);
    for f in FIELDS {
        let k = Field::new(&poly(f)).unwrap();
        for p in [2u64, 3, 5, 7, 11, 13, 29, 31, 97] {
            let ps = k.primes_above(p).unwrap();
            assert_eq!(ps.iter().map(|q| q.e * q.f).sum::<u32>() as usize, k.degree(), "{:?} {}", f, p);
            for _ in 0..40 {
                let mut x = random_elt(&k, &mut rng, 30);
                if x.is_zero() {
                    continue;
                }
                // make some valuations large
                if rng.next().is_multiple_of(3) {
                    x = k.mul(&x, &k.pow(ps[0].uniformizer(), rng.next() % 20));
                }
                let total: u32 = ps.iter().map(|q| q.f * q.valuation(&k, &x).unwrap()).sum();
                assert_eq!(total, vp(&k.norm(&x), p), "{:?} {} {:?}", f, p, x);
                for q in &ps {
                    let v = q.valuation(&k, &x).unwrap();
                    for kk in [0, v / 2, v] {
                        let y = q.div_tau(&k, &x, kk).unwrap();
                        assert_eq!(q.valuation(&k, &y), Some(v - kk));
                    }
                    assert!(q.div_tau(&k, &x, v + 1).is_none());
                    assert!(q.reduce_div(&k, &x, v + 1).is_none());
                }
            }
            assert_eq!(ps[0].valuation(&k, &k.zero()), None);
        }
    }
}

#[test]
fn residue_maps() {
    let mut rng = Rng(4242);
    for f in FIELDS {
        let k = Field::new(&poly(f)).unwrap();
        for p in [2u64, 3, 5, 7, 31, 4294967291] {
            for q in k.primes_above(p).unwrap() {
                let Some(ff) = q.field() else { continue };
                assert_eq!(ff.q(), p.pow(q.f));
                for _ in 0..30 {
                    let (x, y) = (random_elt(&k, &mut rng, 1 << 40), random_elt(&k, &mut rng, 1 << 40));
                    let (rx, ry) = (q.reduce(&k, &x).unwrap(), q.reduce(&k, &y).unwrap());
                    assert_eq!(q.reduce(&k, &k.mul(&x, &y)).unwrap(), ff.mul(rx, ry));
                    assert_eq!(q.reduce(&k, &k.add(&x, &y)).unwrap(), ff.add(rx, ry));
                    assert_eq!(q.reduce(&k, &q.lift(&k, rx).unwrap()).unwrap(), rx);
                    // x / d for d divisible by p, by p^2, and negative
                    let bp = BigInt::from(p);
                    for d in [&bp * BigInt::from(3), -(&bp * &bp * BigInt::from(5)), BigInt::from(-7)] {
                        assert_eq!(q.reduce_frac(&k, &k.mul_int(&x, &d), &d), Some(rx));
                    }
                    if p != 7 {
                        assert_eq!(q.reduce_frac(&k, &k.mul_int(&x, &BigInt::from(-2)), &BigInt::from(-7)), Some(ff.div(ff.mul(rx, ff.from_int(2)), ff.from_int(7)).unwrap()));
                    }
                    let c = rng.next() % ff.q();
                    let kk = (rng.next() % 7) as u32;
                    let z = q.lift_at(&k, c, kk).unwrap();
                    assert!(z.is_zero() || q.valuation(&k, &z).unwrap() >= kk);
                    assert_eq!(q.reduce_div(&k, &z, kk), Some(c));
                }
                for r in q.basis() {
                    assert_eq!(q.reduce(&k, &Elt::from_big(r.clone())), Some(0));
                }
                assert_eq!(q.reduce(&k, &k.one()), Some(1));
                assert_eq!(q.reduce(&k, q.uniformizer()), Some(0));
                if ff.q() <= 1000 {
                    for c in ff.elements() {
                        assert_eq!(q.reduce(&k, &q.lift(&k, c).unwrap()), Some(c));
                    }
                }
            }
        }
    }
}

/// x divided by its whole support is a unit away from the large primes: the norm is the product of the norms.
#[test]
fn supports_against_norms() {
    let mut rng = Rng(5150);
    for f in FIELDS {
        let k = Field::new(&poly(f)).unwrap();
        for t in 0..30 {
            let x = random_elt(&k, &mut rng, if t % 2 == 0 { 20 } else { 100_000 });
            if x.is_zero() {
                continue;
            }
            let s = k.support(&x).unwrap();
            let mut left = k.norm(&x);
            for (q, v) in &s.primes {
                assert!(*v >= 1);
                left = &left / num_traits::pow(q.norm(), *v as usize);
            }
            for p in &s.large {
                assert!(*p >= BigInt::from(1u64 << 32));
                while (&left % p).is_zero() {
                    left = &left / p;
                }
            }
            assert!(left == BigInt::from(1) || left == BigInt::from(-1), "{:?} {:?}", f, x);
        }
        assert!(k.support(&k.zero()).is_err());
        assert!(k.support(&k.one()).unwrap().primes.is_empty());
        let (a, b) = (k.primes(7).unwrap(), k.primes(7).unwrap());
        assert!(std::sync::Arc::ptr_eq(&a[0], &b[0]));
    }
}

/// The word routes at their edges: coordinates i64::MIN and i64::MAX and just past them, small and large p, against the
/// norm and against x + p y, whose residue is that of x.
#[test]
fn extreme_coordinates() {
    let mut rng = Rng(31337);
    for f in FIELDS {
        let k = Field::new(&poly(f)).unwrap();
        for p in [2u64, 3, 65537, 4294967291] {
            for q in k.primes_above(p).unwrap() {
                for t in 0..24 {
                    let edge = [i64::MIN, i64::MAX, i64::MIN + 1, -1, 1, 0, 1 << 31, 1 << 62];
                    let mut x = Elt::S((0..k.degree()).map(|_| edge[(rng.next() % 8) as usize]).collect());
                    if t % 3 == 1 {
                        x = k.mul(&x, q.uniformizer());
                    }
                    if x.is_zero() {
                        continue;
                    }
                    let v = q.valuation(&k, &x).unwrap();
                    assert!(v * q.f <= vp(&k.norm(&x), p));
                    assert_eq!(v == 0, q.div_tau(&k, &x, 1).is_none());
                    let y = random_elt(&k, &mut rng, i64::MAX / 4);
                    let far = k.add(&x, &k.mul_int(&y, &BigInt::from(p)));
                    assert_eq!(q.reduce(&k, &x), q.reduce(&k, &far));
                    if let Some(r) = q.reduce(&k, &x) {
                        assert_eq!(r == 0, v > 0);
                    }
                }
            }
        }
    }
}

#[test]
fn a_prime_that_divides_every_index() {
    // the 2-adic roots of x(x - 1)(x - 2) + 40 are near 0, 1 and 2 (Hensel: f' is 2, -1, 2 there and f = 40)
    let k = Field::new(&poly(&[40, 2, -3, 1])).unwrap();
    let ps = k.primes_above(2).unwrap();
    assert_eq!(ps.iter().map(|q| (q.e, q.f)).collect::<Vec<_>>(), [(1, 1); 3]);
}

#[test]
fn primes_up_to_a_norm() {
    let k = Field::new(&poly(&[13, 0, 1])).unwrap();
    let ps = k.primes_up_to(100).unwrap();
    // norms <= 100 in Q(sqrt -13): count by Dedekind-Kummer with the discriminant -52 by hand
    let mut want = 0;
    for p in 2u64..=100 {
        if !sagebrush_bigint::nmod::is_prime(p) {
            continue;
        }
        let d = (-52i64).rem_euclid(p as i64) as u64;
        let split = p != 2 && p != 13 && (1..p).any(|x| x * x % p == d);
        want += if p == 2 || p == 13 { 1 } else if split { 2 } else if p * p <= 100 { 1 } else { 0 };
    }
    assert_eq!(ps.len(), want);
    assert!(ps.windows(2).all(|w| w[0].norm_u64() <= w[1].norm_u64()));
}

#[test]
fn shared_across_threads() {
    fn both<T: Send + Sync>() {}
    both::<Field>();
    both::<sagebrush_nf::Prime>();
    both::<ResidueField>();
    both::<Elt>();
    let _ = BigInt::from(3).is_odd();
}
