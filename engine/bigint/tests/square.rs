//! A square by the squaring kernel (`&x * &x`, the same value by reference, and `square`) equals the general
//! product of x with a copy of itself (another value, so the general multiply), at the kernels' edges: one and two
//! words (inline), dashu's simple / Karatsuba / Toom-3 square thresholds (30 and 96 words), the multiply's own
//! thresholds (24 and 96 native words; 32 and 192 on wasm32's 32-bit words) and the NTT's routes (a square's above
//! 4000 words; a product's from 1024 words by the transform's fill; 4096 on wasm32), signed and not.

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

const SIZES: [usize; 27] =
    [1, 2, 3, 4, 23, 24, 25, 29, 30, 31, 32, 33, 95, 96, 97, 191, 192, 193, 300, 1023, 1024, 2048, 2176, 3999, 4000, 4096, 4101];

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

// (the NTT takes a square where `ntt_route_sqr` says, and the general product of x with a copy where `ntt_route`
// says, however high the top word's bit is;
// the per-thread units count the transform's work. The dashu backend's routing: num-backend never uses this NTT)
#[cfg(all(target_pointer_width = "64", not(feature = "num-backend")))]
#[test]
fn squares_take_the_ntt_where_products_do() {
    use sagebrush_bigint::ntt::units;
    use sagebrush_bigint::ntt_route_sqr;
    let ntt = |f: &dyn Fn() -> BigInt| {
        let u0 = units();
        let z = f();
        (units()[0].wrapping_sub(u0[0]) > 0, z)
    };
    let check = |n: usize, top: u64| {
        let mut w = vec![0x5555_5555_5555_5555u64; n];
        w[n - 1] = top;
        let x = from_limbs(false, &w);
        let copy = x.clone();
        let (by_square, sq) = ntt(&|| &x * &x);
        let (by_product, pr) = ntt(&|| &x * &copy);
        let (by_fn, sf) = ntt(&|| square(&x));
        assert_eq!(sq, pr, "{n} words");
        assert_eq!(sf, pr, "{n} words");
        assert_eq!(by_square, ntt_route_sqr(n), "&x * &x at {n} words, top word {top:#x}: the NTT {by_square}");
        assert_eq!(by_fn, by_square, "square at {n} words");
        assert_eq!(by_product, sagebrush_bigint::ntt_route(n, n), "the product at {n} words");
    };
    for (n, top) in [(4095usize, 1u64), (4096, 1), (4096, u64::MAX), (4097, 1)] {
        check(n, top);
    }
    // (the route between the thresholds: by the transform's fill; !0 is the all-ones top word)
    for (n, top) in [(1023usize, !0u64), (1024, 1), (2048, 1), (2176, !0), (3999, 1), (4000, 1)] {
        check(n, top);
    }
}

// (the same on wasm32, whose dashu words have 32 bits: the NTT (ntt32) from 4096 of them, for a signed square as
// for its product, and the square polls Stop inside it, in phase "bigint.ntt32", every check asking the host
// (check_coarse: a plain check asks the WebAssembly host only at a tick); a Stop there traps in WebAssembly, so the
// phase and kind of the polls is what this pins. Run with cargo test --target wasm32-wasip1, under Node's WASI)
#[cfg(all(target_pointer_width = "32", not(feature = "num-backend")))]
#[test]
fn signed_squares_take_the_ntt32_where_products_do() {
    use sagebrush_bigint::ntt::units;
    use sagebrush_interrupt::hooks;
    let ntt = |f: &dyn Fn() -> BigInt| {
        hooks::reset();
        let u0 = units();
        let z = f();
        let polls = hooks::counts().iter().find(|c| c.0 == "bigint.ntt32").map_or(0, |c| c.1);
        // (the checks that ask the host, of all the checks made)
        let host = (hooks::coarse(), hooks::total());
        hooks::reset();
        (units()[0].wrapping_sub(u0[0]) > 0, polls, host, z)
    };
    // (-((1 << bit) + k))
    let neg = |bit: usize, k: i64| -> BigInt {
        let p: BigInt = BigInt::from(1) << bit;
        -(p + BigInt::from(k))
    };
    // (32-bit words: 4095 * 32 = 131040 bits; -((1 << 131040) + 17) is the smallest-top-word value of 4096 words)
    let cases: [(usize, BigInt); 5] = [
        (4095, neg(131008, 17)),
        (4095, neg(131040, -1)),
        (4096, neg(131040, 17)),
        (4096, neg(131072, -1)),
        (4097, neg(131072, 17)),
    ];
    for (n, x) in cases {
        assert_eq!(x.bits().div_ceil(32), n as u64, "{n} words");
        let copy = x.clone();
        let (by_square, sq_polls, sq_host, sq) = ntt(&|| &x * &x);
        let (by_product, pr_polls, pr_host, pr) = ntt(&|| &x * &copy);
        let (by_fn, fn_polls, fn_host, sf) = ntt(&|| square(&x));
        let m = x.magnitude();
        assert_eq!(pr, BigInt::from(m.clone() * m), "{n} words");
        assert!(pr > BigInt::from(0), "{n} words");
        assert_eq!(sq, pr, "&x * &x at {n} words");
        assert_eq!(sf, pr, "square at {n} words");
        assert_eq!(x.pow(2), pr, "pow(2) at {n} words");
        assert_eq!(by_square, n >= 4096, "&x * &x at {n} words: the NTT {by_square}");
        assert_eq!(by_fn, by_square, "square at {n} words");
        assert_eq!(by_product, by_square, "the product at {n} words");
        // (Stop: polled inside the NTT exactly when it runs)
        assert_eq!(sq_polls > 0, n >= 4096, "&x * &x at {n} words: {sq_polls} polls in bigint.ntt32");
        assert_eq!(fn_polls > 0, n >= 4096, "square at {n} words: {fn_polls} polls in bigint.ntt32");
        assert_eq!(pr_polls > 0, n >= 4096, "the product at {n} words: {pr_polls} polls in bigint.ntt32");
        if n >= 4096 {
            for (what, (coarse, total)) in [("&x * &x", sq_host), ("square", fn_host), ("the product", pr_host)] {
                assert_eq!(coarse, total, "{what} at {n} words: {coarse} of {total} checks ask the host");
            }
        }
    }
}
