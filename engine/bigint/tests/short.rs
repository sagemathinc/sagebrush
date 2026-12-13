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
    assert_eq!(&c * &(-&c), h("-fffffffffffffffffffffffffffffffffffffffffffffffe000000000000000000000000000000000000000000000001"));
    let d = from_limbs(true, &[!0; 4]);
    assert_eq!(d.div_rem(&from_limbs(false, &[11, 0, 0, 1 << 63])),
               (h("-1"), h("-7ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff4")));
}

#[cfg(not(feature = "num-backend"))]
#[test]
fn against_dashu() {
    use dashu_base::DivRem;
    let mut seed = 0x9e3779b97f4a7c15u64;
    let mut words = |n: usize| -> Vec<u64> {
        (0..n).map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        }).collect()
    };
    for n in 1..=17 {
        for i in 0..100 {
            let mut x = words(n);
            let mut y = words(n);
            match i % 10 {
                0 => { x.fill(!0); y.fill(!0); }
                1 => { x.fill(0); x[n-1] = 1; }
                2 => y[n-1] = 1,
                3 => x.fill(0),
                4 => y[n-1] |= 1 << 63,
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
