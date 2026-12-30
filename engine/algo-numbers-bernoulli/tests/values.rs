//! B_n against other ways of computing it, and the pieces against their definitions.

use ar_bernoulli::{bernoulli, testing, vsc_primes};
use num_integer::Integer;
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::{BigInt, BigRational};

const MEM: u64 = 1 << 34;

fn b(n: u64) -> BigRational {
    let (p, q) = bernoulli(n, MEM, &|| false).unwrap();
    assert!(q.is_positive());
    assert!(p.gcd(&q).is_one(), "B_{n} not in lowest terms");
    BigRational::new(p, q)
}

/// The defining recurrence sum_(k<=m) C(m+1, k) B_k = 0 (m >= 1), in rationals: an independent reference.
fn by_recurrence(n: usize) -> Vec<BigRational> {
    let mut out = vec![BigRational::one()];
    while out.len() <= n {
        let m = out.len();
        let mut s = BigRational::zero();
        let mut c = BigInt::one();
        for (k, bk) in out.iter().enumerate() {
            s += BigRational::from_integer(c.clone()) * bk;
            c = c * BigInt::from(m + 1 - k) / BigInt::from(k + 1);
        }
        out.push(-s / BigRational::from_integer(BigInt::from(m + 1)));
    }
    out
}

#[test]
fn small_values() {
    let q = |a: i64, d: i64| BigRational::new(BigInt::from(a), BigInt::from(d));
    assert_eq!(b(0), q(1, 1));
    assert_eq!(b(1), q(-1, 2));
    assert_eq!(b(2), q(1, 6));
    assert_eq!(b(3), q(0, 1));
    assert_eq!(b(4), q(-1, 30));
    assert_eq!(b(6), q(1, 42));
    assert_eq!(b(8), q(-1, 30));
    assert_eq!(b(10), q(5, 66));
    assert_eq!(b(12), q(-691, 2730));
    assert_eq!(b(14), q(7, 6));
    assert_eq!(b(101), q(0, 1));
}

#[test]
fn the_recurrence_up_to_400() {
    let r = by_recurrence(400);
    for n in 0..=400u64 {
        assert_eq!(b(n), r[n as usize], "n = {n}");
    }
}

/// Against the engine's tangent-number table (Brent and Harvey's TangentNumbers: another method altogether), every
/// even n up to 3000.
#[test]
fn the_tangent_numbers_up_to_3000() {
    let t = sagebrush_bigint::exact::bernoulli(3000);
    for n in (0..=3000u64).step_by(2) {
        assert_eq!(b(n), t[n as usize], "n = {n}");
    }
}

/// Kummer's congruence: for p prime, (p-1) not dividing m, m = m' (mod p-1): B_m/m = B_m'/m' (mod p).
/// B_m' with m' < p - 1 from the recurrence; here at n = 20000 and 50000 for the primes up to 300.
#[test]
fn kummer_at_large_n() {
    let small = by_recurrence(300);
    for n in [20_000u64, 50_000] {
        let (num, den) = bernoulli(n, MEM, &|| false).unwrap();
        let mut tried = 0;
        for p in 5u64..300 {
            if !(2..p).take_while(|d| d * d <= p).all(|d| p % d != 0) || n % (p - 1) == 0 || n % p == 0 {
                continue;
            }
            let m1 = n % (p - 1);
            if m1 == 0 || m1 % 2 == 1 {
                continue;
            }
            let pb = BigInt::from(p);
            let inv = |x: &BigInt| -> BigInt {
                let x = x.mod_floor(&pb);
                let e = num_integer::Integer::extended_gcd(&x, &pb);
                assert!(e.gcd.is_one());
                e.x.mod_floor(&pb)
            };
            let lhs = (&num * inv(&den) * inv(&BigInt::from(n))).mod_floor(&pb);
            let bm = &small[m1 as usize];
            let rhs = (bm.numer() * inv(bm.denom()) * inv(&BigInt::from(m1))).mod_floor(&pb);
            assert_eq!(lhs, rhs, "Kummer at n = {n}, p = {p}");
            tried += 1;
        }
        assert!(tried > 20);
    }
}

#[test]
fn denominators() {
    // von Staudt-Clausen by brute force: p prime with (p-1) | n
    for n in (2..=2000u64).step_by(2) {
        let want: Vec<u64> = (2..=n + 1).filter(|&p| (2..p).take_while(|d| d * d <= p).all(|d| p % d != 0) && n % (p - 1) == 0).collect();
        assert_eq!(vsc_primes(n, &|| false).unwrap(), want, "n = {n}");
    }
    assert_eq!(b(100).denom(), &BigInt::from(33330));
    assert_eq!(b(1000).denom(), &BigInt::from(342999030u64));
}

#[test]
fn pi_encloses_pi() {
    // 50 decimals of pi: 3.14159265358979323846264338327950288419716939937510...
    let digits: BigInt = "314159265358979323846264338327950288419716939937510".parse().unwrap();
    let ten50 = BigInt::from(10).pow(50);
    for w in [10u64, 100, 160, 1000, 5000] {
        let (lo, hi, e) = testing::pi_bounds(w);
        assert!(e < 0);
        let s = (-e) as usize;
        // lo 2^-s <= pi <= hi 2^-s, and digits/10^50 < pi < (digits+1)/10^50
        assert!(&lo * &ten50 < (&digits + 1u32) << s, "w = {w}");
        assert!(&hi * &ten50 > &digits << s, "w = {w}");
        assert!(&hi - &lo <= BigInt::from(64), "w = {w}: width {}", &hi - &lo);
    }
}

#[test]
fn chudnovsky_ratio_bound() {
    let (a, bb) = (BigInt::from(testing::CA), BigInt::from(testing::CB));
    let c3 = BigInt::from(640_320u64).pow(3);
    assert_eq!(&c3 / 24u32 * 24u32, c3);
    assert_eq!(&c3 / 24u32, BigInt::from(testing::C3_24));
    assert!(BigInt::from(1728) * (&a + &bb) << (testing::CHUD_BITS as usize) <= &a * &c3);
}

/// The split's T/Q against the series summed term by term from its definition with factorials.
#[test]
fn chudnovsky_split_matches_the_series() {
    let fact = |k: u64| -> BigInt { (1..=k).fold(BigInt::one(), |r, j| r * BigInt::from(j)) };
    let c3 = BigInt::from(640_320u64).pow(3);
    for kmax in [2u64, 3, 5, 9] {
        let (_, q, t) = testing::chud_split(1, kmax);
        let mut s = BigRational::zero();
        for k in 1..kmax {
            let num = fact(6 * k) * BigInt::from(testing::CA + testing::CB * k);
            let den = fact(3 * k) * fact(k).pow(3) * c3.pow(k as u32);
            let term = BigRational::new(num, den);
            s += if k % 2 == 1 { -term } else { term };
        }
        assert_eq!(BigRational::new(t, q), s, "K = {kmax}");
    }
}

#[test]
fn refuses_beyond_memory() {
    assert_eq!(bernoulli(1 << 40, MEM, &|| false), Err(ar_bernoulli::Error::TooLarge));
    assert_eq!(bernoulli(u64::MAX - 1, u64::MAX, &|| false), Err(ar_bernoulli::Error::TooLarge));
}

/// Stop at the first question, and at each of many later ones.
#[test]
fn stops() {
    let asked = std::cell::Cell::new(0u64);
    assert!(bernoulli(20000, MEM, &|| { asked.set(asked.get() + 1); false }).is_ok());
    let all = asked.get();
    assert!(all > 1000, "{all}");
    for at in [1, 2, all / 100, all / 3, all / 2, all - 1, all] {
        asked.set(0);
        let r = bernoulli(20000, MEM, &|| { asked.set(asked.get() + 1); asked.get() >= at });
        assert_eq!((r, asked.get()), (Err(ar_bernoulli::Error::Stopped), at));
    }
}
