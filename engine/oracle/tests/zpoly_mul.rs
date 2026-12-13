//! Signed integer products against FLINT 3.6, including non-normalized inputs.
use sagebrush_arith::zpoly::{mul, trim, ZPoly};
use sagebrush_bigint::BigInt;
use sagebrush_flint::FPoly;

fn check(a: &[BigInt], b: &[BigInt]) {
    let fa = FPoly::new(&trim(a.to_vec()));
    let fb = FPoly::new(&trim(b.to_vec()));
    assert_eq!(mul(a, b), fa.mul(&fb).coeffs());
    assert_eq!(mul(a, a), fa.mul(&fa).coeffs());
}

#[test]
fn structured_products() {
    let zero = BigInt::from(0);
    let power = BigInt::from(1) << 999usize;
    let high = (&power << 1usize) - BigInt::from(1);
    for len in [1, 15, 16, 17, 100, 1000] {
        let a = vec![-&high; len];
        let mut b: ZPoly = (0..2 * len + 1)
            .map(|i| match i % 4 {
                0 => zero.clone(),
                1 => -&power,
                2 => high.clone(),
                _ => -&high,
            })
            .collect();
        b.extend([zero.clone(), zero.clone()]);
        check(&a, &b);
    }
    check(&vec![high; 17], &vec![zero; 23]);
}

#[test]
fn random_products() {
    let mut s = 123456789u64;
    let mut poly = |len, bits: usize| -> ZPoly {
        (0..len)
            .map(|_| {
                let mut x = BigInt::from(1);
                for i in (1..bits).step_by(64) {
                    s ^= s << 13;
                    s ^= s >> 7;
                    s ^= s << 17;
                    let n = (bits - i).min(64);
                    x = (x << n) + BigInt::from(s >> (64 - n));
                }
                if s & 1 == 0 {
                    x
                } else {
                    -x
                }
            })
            .collect()
    };
    // At length 16 the signed bound is bits(a)+bits(b)+5.
    for (len, other, ab, bb) in [
        (16, 16, 89, 90),
        (16, 16, 90, 90),
        (16, 16, 90, 91),
        (16, 16, 1826, 1825),
        (16, 16, 1826, 1826),
        (16, 16, 1826, 1827),
        (16, 1025, 3651, 1),
        (100, 100, 1000, 1000),
        (1000, 1000, 1000, 1000),
    ] {
        check(&poly(len, ab), &poly(other, bb));
    }
}

#[test]
fn negative_power_of_two() {
    // FLINT 3.6, coefficient of x^15 in a * (-a).
    let a = vec![BigInt::from(1) << 999usize; 16];
    let b: ZPoly = a.iter().map(|x| -x).collect();
    let expected = -(BigInt::from(1) << 2002usize);
    let reference = FPoly::new(&a).mul(&FPoly::new(&b)).coeffs();
    assert_eq!(reference[15], expected);
    assert_eq!(mul(&a, &b), reference);
}
