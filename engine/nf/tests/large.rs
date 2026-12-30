//! Primes from 2^32 on (S11 to S13), checked by second ways: sum of e f = n, v_P(p) = e, sum over P | p of f_P v_P(x) =
//! v_p(N(x)), residue maps as ring maps with P in their kernel, lifts, supports against the norm. Fields and primes are
//! our own choice: ramified ones (x^2 - q, x^3 - q, x^4 - q), one where p divides the index of Z[theta] (x^2 - 5 p^2),
//! primes on both sides of 2^63 and the largest below 2^64.
use num_traits::{One, Zero};
use sagebrush_bigint::nmod::is_prime;
use sagebrush_bigint::BigInt;
use sagebrush_nf::{Elt, Field};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
}

fn next_prime(mut n: u64) -> u64 {
    while !is_prime(n) {
        n += 1;
    }
    n
}

fn vp(n: &BigInt, p: u64) -> u32 {
    let bp = BigInt::from(p);
    let (mut v, mut m) = (0, n.clone());
    while !m.is_zero() && (&m % &bp).is_zero() {
        m = &m / &bp;
        v += 1;
    }
    v
}

fn big(c: &[i64]) -> Vec<BigInt> {
    c.iter().map(|&x| BigInt::from(x)).collect()
}

/// Every check of the file for the primes above p in k; `n_primes` and `ef` (sorted) when known in advance.
fn check(k: &Field, p: u64, ef: Option<&[(u32, u32)]>, rng: &mut Rng) {
    let n = k.degree();
    let ps = k.primes_above(p).unwrap();
    let mut got: Vec<(u32, u32)> = ps.iter().map(|q| (q.e, q.f)).collect();
    got.sort();
    assert_eq!(got.iter().map(|(e, f)| e * f).sum::<u32>() as usize, n, "sum of e f at {}", p);
    if let Some(ef) = ef {
        assert_eq!(got, ef, "e and f at {}", p);
    }
    // the same order each time, and index() is the place
    let again = k.primes(p).unwrap();
    for (i, (q, r)) in ps.iter().zip(&again).enumerate() {
        assert_eq!(q.index(), i);
        assert_eq!(r.index(), i);
        assert_eq!(q.basis(), r.basis());
    }
    let pe = k.mul_int(&k.one(), &BigInt::from(p));
    for q in &ps {
        assert_eq!(q.p, p);
        assert_eq!(q.valuation(k, &pe), Some(q.e), "v_P(p) at {}", p);
        assert_eq!(q.valuation(k, q.uniformizer()), Some(1), "v_P(pi) at {}", p);
        // the rows of P's basis are in P, and some element of O isn't
        for row in q.basis() {
            assert!(q.valuation(k, &Elt::from_big(row.clone())).unwrap() >= 1);
        }
        assert!((0..n).any(|i| q.valuation(k, &k.basis_element(i)) == Some(0)));
    }
    // valuations against the norm, for random elements, elements times powers of p, and products of uniformizers
    for t in 0..40 {
        let bits = [8u32, 40, 62][t % 3];
        let mut x = Elt::S((0..n).map(|_| (rng.next() >> (64 - bits)) as i64 - (1i64 << (bits - 1))).collect());
        if x.is_zero() {
            continue;
        }
        if t % 4 == 1 {
            x = k.mul(&x, &k.pow(&pe, 1 + (t as u64 % 3)));
        }
        if t % 4 == 2 {
            for q in &ps {
                x = k.mul(&x, &k.pow(q.uniformizer(), rng.next() % 3));
            }
        }
        let vn = vp(&k.norm(&x), p);
        let s: u32 = ps.iter().map(|q| q.f * q.valuation(k, &x).unwrap()).sum();
        assert_eq!(s, vn, "valuations against the norm at {}, x = {:?}", p, x);
    }
    // for p > 2^63 - 1, p as an i64 would be p - 2^64: coordinates that are multiples of 2^64 - p (S13), and the ends of i64
    let mut special: Vec<Elt> = vec![Elt::S(vec![i64::MAX; n]), Elt::S(vec![i64::MIN; n]), Elt::S((0..n).map(|i| if i % 2 == 0 { i64::MAX } else { i64::MIN }).collect())];
    if p > i64::MAX as u64 {
        let d = p.wrapping_neg() as i64;
        for _ in 0..20 {
            special.push(Elt::S((0..n).map(|_| d * (1 + (rng.next() % 1000) as i64 % (i64::MAX / d))).collect()));
        }
        special.push(Elt::S((0..n).map(|i| if i == 0 { d } else { 0 }).collect()));
    }
    for x in &special {
        let s: u32 = ps.iter().map(|q| q.f * q.valuation(k, x).unwrap()).sum();
        assert_eq!(s, vp(&k.norm(x), p), "valuations against the norm at {}, x = {:?}", p, x);
    }
    // residue fields where q = p^f < 2^64: ring maps, P in the kernel, lifts
    for q in ps.iter().filter(|q| q.field().is_some()) {
        let ff = q.field().unwrap();
        for row in q.basis() {
            assert_eq!(q.reduce(k, &Elt::from_big(row.clone())), Some(0));
        }
        assert_eq!(q.reduce(k, &k.one()), Some(1));
        for t in 0..30 {
            let bits = [20u32, 62][t % 2];
            let x = Elt::S((0..n).map(|_| (rng.next() >> (64 - bits)) as i64 - (1i64 << (bits - 1))).collect());
            let y = Elt::S((0..n).map(|_| (rng.next() >> (64 - bits)) as i64 - (1i64 << (bits - 1))).collect());
            let (rx, ry) = (q.reduce(k, &x).unwrap(), q.reduce(k, &y).unwrap());
            assert_eq!(q.reduce(k, &k.mul(&x, &y)).unwrap(), ff.mul(rx, ry), "products at {}", p);
            assert_eq!(q.reduce(k, &k.add(&x, &y)).unwrap(), ff.add(rx, ry), "sums at {}", p);
            let c = rng.next() % ff.q();
            assert_eq!(q.reduce(k, &q.lift(k, c).unwrap()), Some(c));
            let kk = (t % 4) as u32;
            let z = q.lift_at(k, c, kk).unwrap();
            assert_eq!(q.reduce_div(k, &z, kk), Some(c), "lift_at at {}", p);
            if c != 0 {
                assert_eq!(q.valuation(k, &z), Some(kk));
            }
            // x / p^a d with v_P(x) >= e a: here x p^a / p^a d'
            let d = BigInt::from(1 + rng.next() % 1000) * BigInt::from(p);
            let xp = k.mul_int(&x, &d);
            let r = q.reduce_frac(k, &xp, &d).unwrap();
            assert_eq!(r, rx, "reduce_frac at {}", p);
        }
        // the residue of x against that of 2x / 2, where 2x is taken with big integers
        let two = BigInt::from(2);
        for x in &special {
            let r = q.reduce(k, x).unwrap();
            assert_eq!(q.reduce_frac(k, &k.mul_int(x, &two), &two), Some(r), "residue of {:?} at {}", x, p);
        }
    }
}

fn below_2_64() -> u64 {
    let mut p = u64::MAX;
    while !is_prime(p) {
        p -= 1;
    }
    p
}

#[test]
fn primes_from_2_32_in_small_fields() {
    let mut rng = Rng(0x5EED_0001);
    let primes = [next_prime(1 << 32), next_prime((1 << 32) + 1000), next_prime(1 << 40), next_prime(1 << 62),
        next_prime((1 << 63) - 1000), next_prime(1 << 63), below_2_64()];
    // x^2 + 1: split for p = 1 mod 4, else inert (f = 2, q >= 2^64: no residue field)
    let k = Field::new(&big(&[1, 0, 1])).unwrap();
    for &p in &primes {
        let ef: &[(u32, u32)] = if p % 4 == 1 { &[(1, 1), (1, 1)] } else { &[(1, 2)] };
        check(&k, p, Some(ef), &mut rng);
    }
    for f in [&[-2i64, 0, 0, 1][..], &[1, 1, 1, 1, 1], &[7, -2, 0, 0, 0, 1], &[3, 3, 0, 0, 0, 0, 1], &[40, 2, -3, 1]] {
        let k = Field::new(&big(f)).unwrap();
        for &p in &primes {
            check(&k, p, None, &mut rng);
        }
    }
}

#[test]
fn ramified_primes_from_2_32() {
    let mut rng = Rng(0x5EED_0002);
    for (bits, deg) in [(33u32, 2usize), (40, 3), (35, 4), (63, 2), (63, 3)] {
        let q = next_prime(1 << bits);
        let mut f = vec![BigInt::zero(); deg + 1];
        f[0] = -BigInt::from(q);
        f[deg] = BigInt::one();
        let k = Field::new(&f).unwrap();
        check(&k, q, Some(&[(deg as u32, 1)]), &mut rng);
    }
    let q = below_2_64();
    let k = Field::new(&[-BigInt::from(q), BigInt::zero(), BigInt::one()]).unwrap();
    check(&k, q, Some(&[(2, 1)]), &mut rng);
}

#[test]
fn p_dividing_the_index_of_z_theta() {
    // x^2 - 5 p^2 defines Q(sqrt 5); theta = p sqrt 5 has index p, so theta can't be used at p
    let mut rng = Rng(0x5EED_0003);
    for p in [next_prime(1 << 33), next_prime(1 << 63), below_2_64()] {
        let bp = BigInt::from(p);
        let k = Field::new(&[-(BigInt::from(5) * &bp * &bp), BigInt::zero(), BigInt::one()]).unwrap();
        // 5 is a square modulo p exactly when p = +-1 mod 5 (quadratic reciprocity)
        let ef: &[(u32, u32)] = if p % 5 == 1 || p % 5 == 4 { &[(1, 1), (1, 1)] } else { &[(1, 2)] };
        check(&k, p, Some(ef), &mut rng);
    }
}

#[test]
fn support_from_2_32() {
    // a + b i with a^2 + b^2 = p prime above 2^40: its support is one prime above p, with valuation 1
    let k = Field::new(&big(&[1, 0, 1])).unwrap();
    let (a, b) = (1i64 << 20..).flat_map(|a| (1i64..200).map(move |b| (a, b))).find(|&(a, b)| is_prime((a * a + b * b) as u64)).unwrap();
    let p = (a * a + b * b) as u64;
    let x = k.from_power(&big(&[a, b]), &BigInt::one()).unwrap();
    assert_eq!(k.norm(&x), BigInt::from(p));
    let sup = k.support(&x).unwrap();
    assert!(sup.large.is_empty());
    assert_eq!(sup.primes.len(), 1);
    let (q, v) = &sup.primes[0];
    assert_eq!((q.p, q.e, q.f, *v), (p, 1, 1, 1));
    assert_eq!(q.reduce(&k, &x), Some(0));
    // and the other prime above p doesn't divide x
    let other = k.primes(p).unwrap().into_iter().find(|r| r.index() != q.index()).unwrap();
    assert_eq!(other.valuation(&k, &x), Some(0));
}
