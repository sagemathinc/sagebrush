//! Signed arithmetic at the native short-kernel boundaries.
use num_integer::Integer;
use num_traits::Num;
use sagebrush_bigint::{from_limbs, square, BigInt};

fn h(s: &str) -> BigInt {
    BigInt::from_str_radix(s, 16).unwrap()
}

// FLINT 3.6.0 fmpz via bench/bigint/mid/flint.c.
#[test]
fn signed_rows() {
    let a = h("-ffffffffffffffff");
    let b = h("8000000000000005");
    assert_eq!(&a + &b, h("-7ffffffffffffffa"));
    assert_eq!(&a - &b, h("-18000000000000004"));
    assert_eq!(&a * &(-&a), h("-fffffffffffffffe0000000000000001"));
    assert_eq!(a.div_rem(&h("-12d687")), (h("d96ed119268"), h("-8db27")));
    let c = from_limbs(true, &[!0; 3]);
    assert_eq!(
        &c * &(-&c),
        h("-fffffffffffffffffffffffffffffffffffffffffffffffe000000000000000000000000000000000000000000000001")
    );
    let d = from_limbs(true, &[!0; 4]);
    assert_eq!(
        d.div_rem(&from_limbs(false, &[11, 0, 0, 1 << 63])),
        (h("-1"), h("-7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff4"))
    );
}

// FLINT 3.6.0 fmpz. Carry out of the top word, or subtract
// magnitudes, at each length of the equal-width signed kernel.
#[test]
fn short_sums() {
    for n in 2..=4 {
        let a = from_limbs(true, &vec![!0; n]);
        let mut b = vec![0; n];
        b[0] = 1;
        b[n - 1] = 1;
        let b = from_limbs(false, &b);
        let mut diff = vec![!0; n];
        diff[0] -= 1;
        diff[n - 1] -= 1;
        let mut sum = vec![0; n + 1];
        sum[n - 1] = 1;
        sum[n] = 1;
        assert_eq!(&a + &b, from_limbs(true, &diff));
        assert_eq!(&a - &b, from_limbs(true, &sum));
    }
}

// FLINT 3.6.0 fmpz_tdiv_qr. Include both an inline quotient and a
// third quotient word after normalizing a two-word divisor.
#[test]
fn short_divisions() {
    let a = from_limbs(true, &[!0; 2]);
    let d = h("8000000000000003");
    assert_eq!(a.div_rem(&d), (h("-1fffffffffffffff4"), h("-23")));
    assert_eq!(
        a.div_rem(&h("80000000000000000000000000000003")),
        (h("-1"), h("-7ffffffffffffffffffffffffffffffc"))
    );
    let b = from_limbs(true, &[!0; 3]);
    let c = from_limbs(true, &[!0; 4]);
    assert_eq!(
        b.div_rem(&h("10000000000000001")),
        (h("-ffffffffffffffff0000000000000000"), h("-ffffffffffffffff"))
    );
    assert_eq!(c.div_rem(&d), (h("-1fffffffffffffff40000000000000047fffffffffffffe50"), h("-50f")));
    assert_eq!(
        c.div_rem(&h("10000000000000003")),
        (h("-fffffffffffffffd0000000000000008ffffffffffffffe5"), h("-50"))
    );
}

#[cfg(not(feature = "num-backend"))]
#[test]
fn against_dashu() {
    use dashu_base::DivRem;
    let mut seed = 0x9e3779b97f4a7c15u64;
    let mut words = |n: usize| -> Vec<u64> {
        (0..n)
            .map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                seed
            })
            .collect()
    };
    for n in 1..=17 {
        for i in 0..100 {
            let mut x = words(n);
            let mut y = words(n);
            match i % 10 {
                0 => {
                    x.fill(!0);
                    y.fill(!0);
                }
                1 => {
                    x.fill(0);
                    x[n - 1] = 1;
                }
                2 => y[n - 1] = 1,
                3 => x.fill(0),
                4 => y[n - 1] |= 1 << 63,
                _ => {}
            }
            for (neg, dneg) in [(false, false), (true, false), (false, true), (true, true)] {
                let a = from_limbs(neg, &x);
                let b = from_limbs(dneg, &y);
                assert_eq!((&a + &b).0, &a.0 + &b.0);
                assert_eq!((&a - &b).0, &a.0 - &b.0);
                assert_eq!((&a * &b).0, &a.0 * &b.0);
                assert_eq!(square(&a).0, &a.0 * &a.0);
                let (q, r) = a.div_rem(&b);
                assert_eq!((q.0, r.0), (&a.0).div_rem(&b.0));
            }
        }
    }
}

#[test]
fn normalized_divisor() {
    // FLINT 3.6.0, a nonzero normalization shift and a negative remainder.
    let a = from_limbs(true, &[!0; 8]);
    let d = h("2000000000000011");
    assert_eq!(a.div_rem(&d), (
        h("-7fffffffffffffbc000000000000241fffffffffffeccf00000000000a3207fffffffffa956bc000000002e09ec1fffffffe78aba8f000000"),
        h("-19fc99c80ffffff")));
}

#[cfg(not(feature = "num-backend"))]
#[test]
fn word_division_against_dashu() {
    use dashu_base::DivRem;
    let mut seed = 17u64;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for n in [2, 3, 4, 5, 6, 7, 8, 16, 17, 63, 64, 65, 511, 512, 513, 1024, 1025, 4095, 4096, 4097] {
        for i in 0..64 {
            let mut w: Vec<_> = (0..n).map(|_| next()).collect();
            if i % 3 == 0 {
                w.fill(!0);
            } else if i % 3 == 1 {
                w[n - 1] = 1;
            }
            let a = from_limbs(i & 1 != 0, &w);
            for d in [1, 2, 3, !0, 1 << i, (next() >> i) | 1] {
                let b = from_limbs(i & 2 != 0, &[d]);
                let (q, r) = a.div_rem(&b);
                assert_eq!((q.0, r.0), (&a.0).div_rem(&b.0));
            }
        }
    }
}

#[test]
fn narrow_top_divisor() {
    // FLINT 3.6.0
    let a = from_limbs(true, &[!0; 8]);
    let d = from_limbs(false, &[17, 0, 0, 1]);
    assert_eq!(
        a.div_rem(&d),
        (
            h("-ffffffffffffffffffffffffffffffffffffffffffffffef00000000000000000000000000000000"),
            h("-120ffffffffffffffffffffffffffffffff")
        )
    );
}

#[cfg(not(feature = "num-backend"))]
#[test]
fn short_quotients() {
    use dashu_base::DivRem;
    let mut seed = 31u64;
    let mut next = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for n in 2..=17 {
        for m in 1..=17 {
            for i in 0..64 {
                let mut w: Vec<_> = (0..n).map(|_| next()).collect();
                w[n - 1] = (next() >> i) | 1;
                let b = from_limbs(i & 1 == 0, &w);
                let x: Vec<_> = (0..m).map(|_| next()).collect();
                let a = from_limbs(i & 2 == 0, &x);
                let product = &a.0 * &b.0;
                for t in [&product - 1u64, product.clone(), &product + 1u64] {
                    let (q, r) = BigInt(t.clone()).div_rem(&b);
                    assert_eq!((q.0, r.0), (&t).div_rem(&b.0));
                }
            }
        }
    }
}

// The NTT route, including the new native crossovers, against dashu alone.
// Check real arithmetic and charging on both sides of each decision.
#[cfg(all(not(feature = "num-backend"), target_pointer_width = "64"))]
#[test]
fn native_transform_edges() {
    use sagebrush_bigint::{ntt::units, ntt_route, ntt_route_sqr};
    for n in [1535, 1536, 2048, 2049, 3071, 3072, 3907, 4000, 4001] {
        let mut w = vec![!0; n];
        let b = from_limbs(false, &w);
        w[n - 1] = 1;
        let a = from_limbs(true, &w);
        let start = units()[0];
        assert_eq!((&a * &b).0, &a.0 * &b.0);
        assert_eq!(units()[0] != start, ntt_route(n, n));
        let start = units()[0];
        assert_eq!(square(&a).0, &a.0 * &a.0);
        assert_eq!(units()[0] != start, ntt_route_sqr(n));
        assert_eq!(&a * &a, square(&a));
        let u = a.magnitude();
        assert_eq!((&u * &u).0, &u.0 * &u.0);
    }
}

// FLINT 3.6.0 output, run-length encoded at the first length of each band.
#[test]
fn all_ones_transform_rows() {
    for n in [1536, 3072] {
        let b = from_limbs(false, &vec![!0; n]);
        let a = -&b;
        let mut z = vec![0; 2 * n];
        z[0] = 1;
        z[n..].fill(!0);
        z[n] -= 1;
        assert_eq!(&a * &b, from_limbs(true, &z));
        assert_eq!(square(&a), from_limbs(false, &z));
    }
}
