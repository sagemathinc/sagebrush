use super::*;
use sagebrush_bigint::{BigInt, BigUint};

fn rng(s: &mut u64) -> u64 {
    *s ^= *s << 13;
    *s ^= *s >> 7;
    *s ^= *s << 17;
    *s
}

fn big(w: &[u64]) -> BigInt {
    BigInt::from(BigUint::from_slice_u64(w))
}

fn below(s: &mut u64, n: &[u64]) -> Vec<u64> {
    loop {
        let x: Vec<u64> = n.iter().map(|_| rng(s)).collect();
        // (the top word cut to n's length: accepted at least half the time)
        let mut x = x;
        let i = n.len() - 1;
        x[i] &= u64::MAX >> n[i].leading_zeros();
        if big(&x) < big(n) {
            return x;
        }
    }
}

/// 2^e - d in words.
fn pow2_minus(e: usize, d: u64) -> Vec<u64> {
    let mut w = vec![u64::MAX; e.div_ceil(64)];
    if e % 64 > 0 {
        *w.last_mut().unwrap() = (1 << (e % 64)) - 1;
    }
    w[0] -= d - 1;
    w
}

/// The product by integers, entry by entry, independent of the kernel.
fn reference(n: &[u64], a: &[u64], b: &[u64], r: usize, k: usize, c: usize) -> Vec<BigInt> {
    let (l, m) = (n.len(), big(n));
    let a: Vec<BigInt> = a.chunks(l).map(big).collect();
    let b: Vec<BigInt> = b.chunks(l).map(big).collect();
    let mut out = vec![];
    for i in 0..r {
        for j in 0..c {
            let mut s = BigInt::from(0);
            for t in 0..k {
                s += &a[i * k + t] * &b[t * c + j];
            }
            out.push(s % &m);
        }
    }
    out
}

fn check(n: &[u64], a: Vec<u64>, b: Vec<u64>, r: usize, k: usize, c: usize) {
    let want = reference(n, &a, &b, r, k, c);
    let got = mul_wide(n, a, b, r, k, c).unwrap();
    assert_eq!(got.len(), r * c * n.len());
    for (e, (g, w)) in got.chunks(n.len()).zip(&want).enumerate() {
        assert_eq!(&big(g), w, "{r}x{k}x{c}, {} bits, entry {e}", bit_len(n));
    }
}

/// Prime and composite, even and odd, at and just past each word's edge, and
/// with every normalizing shift of a word.
fn moduli() -> Vec<Vec<u64>> {
    let mut v = vec![
        vec![(1 << 63) + 29],       // the first prime above 2^63
        pow2_minus(64, 59),         // the last one below 2^64
        vec![1 << 63],
        vec![13, 1],                // 2^64 + 13, prime
        vec![0, 1],                 // 2^64
        pow2_minus(89, 1),
        pow2_minus(127, 1),
        pow2_minus(128, 159),
        vec![51, 0, 1],             // 2^128 + 51, prime
        pow2_minus(256, 189),
        pow2_minus(521, 1),
        pow2_minus(1024, 105),
    ];
    for e in 65..=96 {
        v.push(pow2_minus(e, 3));
    }
    v
}

#[test]
fn products_equal_the_integers() {
    let mut s = 0x9e37_79b9_7f4a_7c15u64;
    let shapes = [(1, 1, 1), (1, 9, 1), (7, 1, 5), (3, 4, 5), (8, 8, 8), (5, 40, 2), (1, 700, 1)];
    for n in moduli() {
        for &(r, k, c) in &shapes {
            let a: Vec<u64> = (0..r * k).flat_map(|_| below(&mut s, &n)).collect();
            let b: Vec<u64> = (0..k * c).flat_map(|_| below(&mut s, &n)).collect();
            check(&n, a, b, r, k, c);
        }
    }
}

#[test]
fn extreme_entries() {
    for n in moduli() {
        let mut top = n.clone();
        // n - 1 (with the borrow, for the powers of 2^64)
        for w in top.iter_mut() {
            let (x, borrow) = w.overflowing_sub(1);
            *w = x;
            if !borrow {
                break;
            }
        }
        let zero = vec![0; n.len()];
        for &(r, k, c) in &[(2, 3, 2), (1, 256, 1), (2, 1025, 1)] {
            // all n - 1: the bound k (n - 1)^2 attained
            check(&n, top.repeat(r * k), top.repeat(k * c), r, k, c);
            check(&n, zero.repeat(r * k), top.repeat(k * c), r, k, c);
            // a single nonzero product
            let mut a = zero.repeat(r * k);
            a[..n.len()].copy_from_slice(&top);
            check(&n, a, top.repeat(k * c), r, k, c);
        }
    }
}

#[test]
fn the_fast_route_agrees() {
    // (past the 32-bit kernel's crossover, 384: by Freivalds' check, exact
    // for a wrong product up to probability about 1/n)
    let mut s = 77u64;
    let n = pow2_minus(89, 1);
    let (r, k, c) = (386, 385, 384);
    let a: Vec<u64> = (0..r * k).flat_map(|_| below(&mut s, &n)).collect();
    let b: Vec<u64> = (0..k * c).flat_map(|_| below(&mut s, &n)).collect();
    let classical = mul_wide(&n, a.clone(), b.clone(), r, k, c).unwrap();
    let fast = super::super::with_fast_product(1 << 24, || mul_wide(&n, a.clone(), b.clone(), r, k, c)).unwrap();
    assert!(classical == fast);
    let md = big(&n);
    let of = |v: &[u64]| -> Vec<BigInt> { v.chunks(2).map(big).collect() };
    let (a, b, z) = (of(&a), of(&b), of(&fast));
    let times = |m: &[BigInt], v: &[BigInt]| -> Vec<BigInt> {
        m.chunks(v.len()).map(|row| row.iter().zip(v).fold(BigInt::from(0), |t, (x, y)| t + x * y) % &md).collect()
    };
    let x: Vec<BigInt> = (0..c).map(|_| big(&below(&mut s, &n))).collect();
    assert!(times(&a, &times(&b, &x)) == times(&z, &x));
}

#[test]
fn the_primes_bound_the_entries() {
    // the primes: distinct, below 2^31, k (p - 1)^2 < 2^64, their product
    // above 2 k (n - 1)^2, and not one more than the bound asks for by much
    for bits in [64u64, 65, 89, 128, 521, 4096] {
        for k in [1usize, 2, 7, 160, 1 << 12, 1 << 20, 1 << 25] {
            let mut ps = vec![];
            let np = each_prime(k, bits, |p| ps.push(p)).unwrap();
            assert_eq!(np, ps.len());
            assert!(np <= primes_bound(k, bits).unwrap() && primes_bound(k, bits).unwrap() <= np + 2 + np / 8);
            assert!(ps.windows(2).all(|w| w[0] > w[1]));
            let mut prod = BigInt::from(1);
            for &p in &ps {
                assert!(p < PRIME_CAP && crate::nmod::is_prime(p));
                assert!(k as u128 * (p as u128 - 1).pow(2) < 1 << 64);
                prod *= BigInt::from(p);
            }
            let bound = (BigInt::from(1) << (2 * bits as usize)) * BigInt::from(2 * k as u64);
            assert!(prod > bound, "{bits} bits, k = {k}");
            // (the last prime, the bound's rounding, and log2_floor's loss,
            // below 0.0861 bits a prime)
            let slack = 32 + 3 + (np as f64 * 0.0861).ceil() as usize;
            assert!(prod < bound << slack, "{bits} bits, k = {k}: {np} primes");
        }
    }
    // (every log2 bound is below the logarithm)
    for p in [3u64, 5, 1021, (1 << 28) - 57, (1 << 31) - 1, (1 << 27) + 29] {
        assert!(log2_floor(p) as f64 <= (p as f64).log2() * 4294967296.0);
        assert!(log2_floor(p) as f64 >= ((p as f64).log2() - 0.0861) * 4294967296.0);
    }
}

#[test]
fn the_32_bit_test_is_the_64_bit_one() {
    // every small number, the strong pseudoprimes to the base 2 or to 2 and
    // 7 among the tests' near misses, and stretches at the primes used
    let near = [2047, 3277, 4033, 314821, 3215031751, 2269093, 1373653, 25326001, 4294967291, 4294967295];
    let ranges = (0..200_000u64).chain(near).chain((1 << 29) - 100_000..1 << 29).chain((1 << 26) - 50_000..(1 << 26) + 50_000).chain((1 << 32) - 50_000..1 << 32);
    for n in ranges {
        assert_eq!(is_prime32(n), crate::nmod::is_prime(n), "{n}");
    }
}

#[test]
fn reduction_at_its_edges() {
    // v = 2^64 n - 1 and neighbours, random v, and digits that make the
    // quotient estimate too large
    let mut s = 5u64;
    for n in moduli() {
        let w = Wide::new(&n);
        let md = big(&n);
        let mut cases: Vec<BigInt> = vec![BigInt::from(0), md.clone(), &md - BigInt::from(1), (&md << 64usize) - BigInt::from(1), &md << 63usize, (&md << 32usize) - BigInt::from(1), &md << 32usize];
        for _ in 0..200 {
            cases.push(big(&below(&mut s, &n)) * BigInt::from(rng(&mut s)));
            let sparse = rng(&mut s) & rng(&mut s) & rng(&mut s);
            cases.push(&md * BigInt::from(sparse) + big(&below(&mut s, &n)));
            cases.push(&md * BigInt::from(!sparse) + &md - BigInt::from(1));
        }
        for x in cases {
            let mut v: Vec<u32> = halves(&x.to_biguint().unwrap().to_u64_digits()).collect();
            while v.last() == Some(&0) {
                v.pop();
            }
            v.resize(w.m + 2, 0);
            w.reduce(&mut v);
            v.push(0);
            let words: Vec<u64> = v.chunks(2).map(|h| u64::from(h[0]) | h.get(1).map_or(0, |&x| u64::from(x) << 32)).collect();
            let got = big(&words);
            assert_eq!(got, &x % &md, "{x} mod {md}");
        }
    }
}
