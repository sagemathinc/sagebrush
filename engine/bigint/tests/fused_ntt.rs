//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (4096 words or more on both sides) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. (Words are the target's limbs: 64-bit natively, 32-bit on wasm32, where the product
//! takes the 32-bit NTT; the per-thread units count either transform's work. The dashu backend's routing: num-backend
//! never uses this NTT)
#![cfg(not(feature = "num-backend"))]

use sagebrush_bigint::ntt::units;
use sagebrush_bigint::{add_mul_assign, from_limbs, sub_mul_assign, BigInt};

/// The integer of n words of the target's width (u64 natively, u32 on wasm32), each w's low word, negated if neg.
fn repeated(neg: bool, n: usize, w: u64) -> BigInt {
    #[cfg(target_pointer_width = "64")]
    return from_limbs(neg, &vec![w; n]);
    #[cfg(target_pointer_width = "32")]
    {
        let w = w as u32 as u64;
        let mut limbs = vec![w | w << 32; n / 2];
        if n % 2 == 1 {
            limbs.push(w);
        }
        from_limbs(neg, &limbs)
    }
}

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let ntt = |f: &mut dyn FnMut()| {
        let u0 = units();
        f();
        units()[0].wrapping_sub(u0[0]) > 0
    };
    let x0 = repeated(true, 5000, 0x1234_5678_9abc_def1);
    for (n, m) in [(4095usize, 5000usize), (5000, 4095), (4096, 4096), (4096, 6000), (6000, 4097)] {
        let a = repeated(false, n, 0x5555_5555_5555_5555);
        let b = repeated(true, m, 0x3333_3333_3333_3333);
        let by_op = ntt(&mut || {
            let _ = &a * &b;
        });
        let (mut s, mut t) = (x0.clone(), x0.clone());
        let by_add = ntt(&mut || add_mul_assign(&mut s, &a, &b));
        let by_sub = ntt(&mut || sub_mul_assign(&mut t, &a, &b));
        let p: BigInt = &a * &b;
        assert_eq!(s, &x0 + &p, "x += a b at {n} x {m} words");
        assert_eq!(t, &x0 - &p, "x -= a b at {n} x {m} words");
        // (on wasm32 the NTT also needs the product within its domain, 2^23 words: these sizes are)
        assert_eq!(by_op, n.min(m) >= 4096, "a * b at {n} x {m} words");
        assert_eq!(by_add, by_op, "add_mul_assign at {n} x {m} words");
        assert_eq!(by_sub, by_op, "sub_mul_assign at {n} x {m} words");
    }
}
