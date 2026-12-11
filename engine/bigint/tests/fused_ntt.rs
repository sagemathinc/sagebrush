//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (`ntt_route`: by the two lengths) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. Words are the target's limbs: 64-bit words on 64-bit targets (crate::ntt), 32-bit
//! words on wasm32 and other 32-bit targets (crate::ntt32); the per-thread units count either transform's work. (The
//! dashu backend's routing: num-backend never uses this NTT. The 32-bit route is still the fixed one: 4096 words or
//! more on both sides, within the 32-bit transform's sizes)
#![cfg(all(any(target_pointer_width = "64", target_pointer_width = "32"), not(feature = "num-backend")))]

use sagebrush_bigint::ntt::units;
use sagebrush_bigint::{add_mul_assign, from_limbs, sub_mul_assign, BigInt};
#[cfg(target_pointer_width = "64")]
use sagebrush_bigint::{ntt_route, ntt_route_sqr};

/// Whether a product of n and m target words is the NTT's: `ntt_route` on 64-bit targets, 4096 words or more on
/// both sides on 32-bit ones.
fn route(n: usize, m: usize) -> bool {
    #[cfg(target_pointer_width = "64")]
    return ntt_route(n, m);
    #[cfg(target_pointer_width = "32")]
    return n.min(m) >= 4096;
}

/// Whether the square of an n-word integer is the NTT's: `ntt_route_sqr` on 64-bit targets (above 4000 words),
/// 4096 words or more on 32-bit ones.
fn route_sqr(n: usize) -> bool {
    #[cfg(target_pointer_width = "64")]
    return ntt_route_sqr(n);
    #[cfg(target_pointer_width = "32")]
    return n >= 4096;
}

/// The integer of `words` target words, each `w` (its low half on 32-bit targets, where a 64-bit limb is two words:
/// an odd count's top limb keeps only its low word).
fn words(neg: bool, words: usize, w: u64) -> BigInt {
    let per = (64 / usize::BITS) as usize;
    let mut limbs = vec![if per == 2 { (w & 0xffff_ffff) | (w << 32) } else { w }; words.div_ceil(per)];
    if !words.is_multiple_of(per) {
        *limbs.last_mut().unwrap() &= 0xffff_ffff;
    }
    let x = from_limbs(neg, &limbs);
    assert_eq!((x.bits() as usize).div_ceil(usize::BITS as usize), words, "{words} words");
    x
}

/// 2^((words - 1) * W), W the target's word width: exactly `words` words, the top one 1 (a size check that counts
/// bits rather than words sees one bit past (words - 1) whole words).
fn pow2(words: usize) -> BigInt {
    let bit = (words - 1) * usize::BITS as usize;
    let mut limbs = vec![0u64; bit / 64 + 1];
    *limbs.last_mut().unwrap() = 1 << (bit % 64);
    let x = from_limbs(false, &limbs);
    assert_eq!((x.bits() as usize).div_ceil(usize::BITS as usize), words, "2^{bit}: {words} words");
    x
}

/// Whether f did transform-product work (this thread's units).
fn ntt(f: &mut dyn FnMut()) -> bool {
    let u0 = units();
    f();
    units()[0].wrapping_sub(u0[0]) > 0
}

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let x0 = words(true, 5000, 0x1234_5678_9abc_def1);
    for (n, m) in [
        (4095usize, 4096usize),
        (4096, 4095),
        (4095, 5000),
        (5000, 4095),
        (4096, 4096),
        (4096, 6000),
        (6000, 4097),
        // the route between the thresholds: by the transform length's fill
        (1023, 1023),
        (2048, 2048),
        (2176, 2176),
        (3999, 3999),
        (4000, 4000),
        (12288, 3072),
        (16384, 1024),
    ] {
        let a = words(false, n, 0x5555_5555_5555_5555);
        let b = words(true, m, 0x3333_3333_3333_3333);
        let by_op = ntt(&mut || {
            let _ = &a * &b;
        });
        let (mut s, mut t) = (x0.clone(), x0.clone());
        let by_add = ntt(&mut || add_mul_assign(&mut s, &a, &b));
        let by_sub = ntt(&mut || sub_mul_assign(&mut t, &a, &b));
        let p: BigInt = &a * &b;
        assert_eq!(s, &x0 + &p, "x += a b at {n} x {m} words");
        assert_eq!(t, &x0 - &p, "x -= a b at {n} x {m} words");
        assert_eq!(by_op, route(n, m), "a * b at {n} x {m} words");
        assert_eq!(by_add, by_op, "add_mul_assign at {n} x {m} words");
        assert_eq!(by_sub, by_op, "sub_mul_assign at {n} x {m} words");
    }
}

#[test]
fn fused_squares_take_the_ntt_where_squares_do() {
    // x += a a and x -= a a with the same reference for both operands: the operator's a * a is the squaring kernel's
    // (sqr_ibig), with its own threshold, and the fused forms must route as it does; dense and power-of-two operands
    // (2^131040 on wasm32 is exactly 4096 words, 2^255936 natively 4000), into a zero and a nonzero x
    for n in [4000usize, 4001, 4095, 4096] {
        for (a, sq, what) in [
            (words(false, n, 0x5555_5555_5555_5555), None, "dense"),
            (words(true, n, 0x3333_3333_3333_3333), None, "dense negative"),
            (pow2(n), Some(pow2(2 * n - 1)), "power of two"),
        ] {
            let by_op = ntt(&mut || {
                let _ = &a * &a;
            });
            let p: BigInt = &a * &a;
            // (the distinct-operand product, not the squaring kernel, or the exact power)
            assert_eq!(p, sq.unwrap_or_else(|| &a * &a.clone()), "a a, {what} a of {n} words");
            assert_eq!(by_op, route_sqr(n), "a * a, {what} a of {n} words");
            for x0 in [BigInt::from(0), words(true, 5000, 0x1234_5678_9abc_def1)] {
                let (mut s, mut t) = (x0.clone(), x0.clone());
                let by_add = ntt(&mut || add_mul_assign(&mut s, &a, &a));
                let by_sub = ntt(&mut || sub_mul_assign(&mut t, &a, &a));
                assert_eq!(s, &x0 + &p, "x += a a, {what} a of {n} words");
                assert_eq!(t, &x0 - &p, "x -= a a, {what} a of {n} words");
                assert_eq!(by_add, by_op, "add_mul_assign(x, a, a), {what} a of {n} words");
                assert_eq!(by_sub, by_op, "sub_mul_assign(x, a, a), {what} a of {n} words");
            }
        }
    }
}

/// The routes' fixed points.  Products: never below 1024 words on the shorter side, always from 4096; from 4001 to
/// 4095 the NTT up to 16:1; from 1024 to 4000 only where the transform's cost is at most 0.65 of Toom-3's (12288 x
/// 3072 fills 15359 of 16384 points; 3968 x 3968 and 2048 x 2048 are too close to call, 2176 x 2176 needs 8192
/// points for 4351).  Squares: above 4000 words.
#[cfg(target_pointer_width = "64")]
#[test]
fn the_route_by_lengths() {
    for (a, b, want) in [
        (1023usize, 1023usize, false),
        (1023, 1 << 20, false),
        (4000, 4000, false),
        (4000, 4194, false),
        (4000, 1 << 20, false),
        (4001, 4001, true),
        // (above 4000 words: ours while la + lb - 1 <= 65536, its padded transform at most 32 times the shorter)
        (4001, 61536, true),
        (4001, 61537, false),
        (4001, 64016, false),
        (4001, 64017, false),
        (4001, 64032, false),
        (4050, 61487, true),
        (4050, 61488, false),
        (4095, 61442, true),
        (4095, 61443, false),
        (4095, 65535, false),
        (4001, 127073, false),
        (4096, 384000, true),
        (4096, 1 << 22, true),
        (2048, 2048, false),
        (2176, 2176, false),
        (3968, 3968, false),
        (12288, 3072, true),
        (12288, 1536, false),
        (65536, 1024, false),
    ] {
        assert_eq!(ntt_route(a, b), want, "{a} x {b}");
        assert_eq!(ntt_route(b, a), want, "{b} x {a}");
    }
    for (l, want) in [(1024usize, false), (2048, false), (3968, false), (4000, false), (4001, true), (4096, true)] {
        assert_eq!(sagebrush_bigint::ntt_route_sqr(l), want, "a square of {l} words");
    }
}
