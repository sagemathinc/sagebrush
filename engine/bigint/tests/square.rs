//! A square by the squaring kernel (`&x * &x`, the same value by reference, and `square`) equals the general
//! product of x with a copy of itself (another value, so the general multiply), at the kernels' edges: one and two
//! words (inline), dashu's simple / Karatsuba / Toom-3 square thresholds (30 and 96 words), the multiply's own
//! thresholds (24 and 96 native words; 32 and 192 on wasm32's 32-bit words) and the NTT's (4096), signed and not.

use sagebrush_bigint::{from_limbs, square, BigInt, BigUint};

fn words(n: usize, seed: &mut u64) -> Vec<u64> {
    (0..n)
        .map(|_| {
            *seed ^= *seed << 13;
            *seed ^= *seed >> 7;
            *seed ^= *seed << 17;
            *seed
        })
        .collect()
}

const SIZES: [usize; 21] = [1, 2, 3, 4, 23, 24, 25, 29, 30, 31, 32, 33, 95, 96, 97, 191, 192, 193, 300, 4096, 4101];

#[test]
fn squares_equal_the_general_product() {
    let mut seed = 0x9e37_79b9_7f4a_7c15;
    for &n in &SIZES {
        for neg in [false, true] {
            let mut w = words(n, &mut seed);
            // (the top word nonzero, and once all ones: the carries' worst case)
            w[n - 1] |= 1 << 63;
            for w in [w.clone(), vec![u64::MAX; n]] {
                let x = from_limbs(neg, &w);
                let copy = x.clone();
                let general = &x * &copy;
                assert_eq!(&x * &x, general, "&x * &x at {n} words, negative {neg}");
                assert_eq!(square(&x), general, "square at {n} words, negative {neg}");
                assert_eq!(x.pow(2), general, "pow(2) at {n} words, negative {neg}");
                assert!(general >= BigInt::from(0));
                let u = x.magnitude().clone();
                let ucopy = u.clone();
                assert_eq!(&u * &u, &u * &ucopy, "unsigned &u * &u at {n} words");
            }
        }
    }
}

#[test]
fn squares_of_small_values() {
    for v in [0i64, 1, -1, 2, -3, i64::MAX, i64::MIN, 1 << 32, -(1 << 40)] {
        let x = BigInt::from(v);
        let expected = BigInt::from(v as i128 * v as i128);
        assert_eq!(&x * &x, expected, "{v}");
        assert_eq!(square(&x), expected, "{v}");
    }
    // (two words, a value past one word: the inline two-word square)
    let x = BigInt::from(u128::MAX >> 1);
    assert_eq!(square(&x), &x * &x.clone());
    let u = BigUint::from(u128::MAX);
    assert_eq!(&u * &u, &u * &u.clone());
}
