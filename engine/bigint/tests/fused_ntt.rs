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

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let ntt = |f: &mut dyn FnMut()| {
        let u0 = units();
        f();
        units()[0].wrapping_sub(u0[0]) > 0
    };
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
