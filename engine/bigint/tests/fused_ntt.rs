//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (`ntt_route`: by the two lengths) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. (64-bit targets: the per-thread units count the transform's work. The dashu backend's
//! routing: num-backend never uses this NTT)
#![cfg(all(target_pointer_width = "64", not(feature = "num-backend")))]

use sagebrush_bigint::ntt::units;
use sagebrush_bigint::{add_mul_assign, from_limbs, ntt_route, sub_mul_assign, BigInt};

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let ntt = |f: &mut dyn FnMut()| {
        let u0 = units();
        f();
        units()[0].wrapping_sub(u0[0]) > 0
    };
    let x0 = from_limbs(true, &vec![0x1234_5678_9abc_def1u64; 5000]);
    for (n, m) in [
        (4095usize, 5000usize),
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
        assert_eq!(by_op, ntt_route(n, m), "a * b at {n} x {m} words");
        assert_eq!(by_add, by_op, "add_mul_assign at {n} x {m} words");
        assert_eq!(by_sub, by_op, "sub_mul_assign at {n} x {m} words");
    }
}

/// The routes' fixed points.  Products: never below 1024 words on the shorter side, always from 4096; from 4001 to
/// 4095 the NTT up to 16:1; from 1024 to 4000 only where the transform's cost is at most 0.65 of Toom-3's (12288 x
/// 3072 fills 15359 of 16384 points; 3968 x 3968 and 2048 x 2048 are too close to call, 2176 x 2176 needs 8192
/// points for 4351).  Squares: above 4000 words.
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
