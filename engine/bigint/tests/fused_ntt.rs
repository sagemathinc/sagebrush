//! add_mul_assign and sub_mul_assign multiply an NTT-sized product (`ntt_route`: by the two lengths) by the engine's
//! NTT, as the operator `*` does (it polls Stop; dashu's own fused path would not), and give the operators' values on
//! both sides of the threshold. (Words are the target's limbs: 64-bit natively, 32-bit on wasm32, where the product
//! takes the 32-bit NTT; the per-thread units count either transform's work. The dashu backend's routing: num-backend
//! never uses this NTT)
#![cfg(not(feature = "num-backend"))]

use sagebrush_bigint::ntt::units;
#[cfg(target_pointer_width = "64")]
use sagebrush_bigint::ntt_route;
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

/// Whether the operator `*` takes the NTT for a product of n by m words: `ntt_route` natively; on wasm32 the 32-bit
/// NTT from 4096 words on the shorter side (within its domain, 2^23 words of product: every size here is).
fn route(n: usize, m: usize) -> bool {
    #[cfg(target_pointer_width = "64")]
    return ntt_route(n, m);
    #[cfg(target_pointer_width = "32")]
    return n.min(m) >= 4096;
}

#[test]
fn fused_products_take_the_ntt_where_products_do() {
    let ntt = |f: &mut dyn FnMut()| {
        let u0 = units();
        f();
        units()[0].wrapping_sub(u0[0]) > 0
    };
    let x0 = repeated(true, 5000, 0x1234_5678_9abc_def1);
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
        assert_eq!(by_op, route(n, m), "a * b at {n} x {m} words");
        assert_eq!(by_add, by_op, "add_mul_assign at {n} x {m} words");
        assert_eq!(by_sub, by_op, "sub_mul_assign at {n} x {m} words");
    }
}

/// The routes' fixed points.  Products: never below 1024 words on the shorter side, always from 4096; from 4001 to
/// 4095 the NTT up to 16:1; from 1024 to 4000 only where the transform's cost is at most 0.65 of Toom-3's (12288 x
/// 3072 fills 15359 of 16384 points; 3968 x 3968 and 2048 x 2048 are too close to call, 2176 x 2176 needs 8192
/// points for 4351).  Squares: above 4000 words.  (64-bit targets: wasm32 keeps its own 4096-word threshold)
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
