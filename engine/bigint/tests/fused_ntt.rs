//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (4096 words or more on both sides) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. (64-bit targets: the per-thread units count the transform's work. The dashu backend's
//! routing: num-backend never uses this NTT)
#![cfg(all(target_pointer_width = "64", not(feature = "num-backend")))]

use sagebrush_bigint::ntt::units;
use sagebrush_bigint::{add_mul_assign, from_limbs, sub_mul_assign, BigInt};

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let ntt = |f: &mut dyn FnMut()| {
        let u0 = units();
        f();
        units()[0].wrapping_sub(u0[0]) > 0
    };
    let x0 = from_limbs(true, &vec![0x1234_5678_9abc_def1u64; 5000]);
    for (n, m) in [(4095usize, 5000usize), (5000, 4095), (4096, 4096), (4096, 6000), (6000, 4097)] {
        let a = from_limbs(false, &vec![0x5555_5555_5555_5555u64; n]);
        let b = from_limbs(true, &vec![0x3333_3333_3333_3333u64; m]);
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
