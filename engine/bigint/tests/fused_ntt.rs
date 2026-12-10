//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (4096 words or more on both sides) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. Words are the target's limbs: 64-bit words on 64-bit targets (crate::ntt), 32-bit
//! words on wasm32 and other 32-bit targets (crate::ntt32); the per-thread units count either transform's work. (The
//! dashu backend's routing: num-backend never uses this NTT)
#![cfg(all(any(target_pointer_width = "64", target_pointer_width = "32"), not(feature = "num-backend")))]

use sagebrush_bigint::ntt::units;
use sagebrush_bigint::{add_mul_assign, from_limbs, sub_mul_assign, BigInt};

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
    for (n, m) in
        [(4095usize, 4096usize), (4096, 4095), (4095, 5000), (5000, 4095), (4096, 4096), (4096, 6000), (6000, 4097)]
    {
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
        assert_eq!(by_op, n.min(m) >= 4096, "a * b at {n} x {m} words");
        assert_eq!(by_add, by_op, "add_mul_assign at {n} x {m} words");
        assert_eq!(by_sub, by_op, "sub_mul_assign at {n} x {m} words");
    }
}

#[test]
fn fused_squares_take_the_ntt_where_squares_do() {
    // x += a a and x -= a a with the same reference for both operands: the operator's a * a is the squaring kernel's
    // (sqr_ibig), with its own threshold, and the fused forms must route as it does; dense and power-of-two operands
    // (2^131040 on wasm32 is exactly 4096 words), into a zero and a nonzero x
    for n in [4095usize, 4096] {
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
            assert_eq!(by_op, n >= 4096, "a * a, {what} a of {n} words");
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
