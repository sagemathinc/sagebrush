//! Division by Newton's reciprocal: a = q d + r with 0 <= r < d (checked
//! here with dashu's own product), and dashu's division's answer, on random
//! integers and on the shapes that push an estimate to its edge.
#![cfg(not(feature = "num-backend"))]
use dashu_base::DivRem;
use dashu_int::{IBig, UBig};
use sagebrush_bigint::newton::{div_rem, newton_route, NEWTON_DIV_BITS};
use sagebrush_bigint::{BigInt, BigUint};

fn random(bits: usize, s: &mut u64) -> UBig {
    let mut w = vec![0u8; bits.div_ceil(8)];
    for b in w.iter_mut() {
        *s ^= *s << 13;
        *s ^= *s >> 7;
        *s ^= *s << 17;
        *b = (*s >> 32) as u8;
    }
    let x = UBig::from_le_bytes(&w) & ((UBig::ONE << bits) - UBig::ONE);
    x | (UBig::ONE << (bits - 1))
}
fn check(a: &UBig, d: &UBig, what: &str) {
    let (q, r) = div_rem(a, d);
    assert!(r < *d, "{what}: r >= d");
    assert!(&q * d + &r == *a, "{what}: a != q d + r");
    assert!((q, r) == a.div_rem(d), "{what}: not dashu's");
}

#[test]
fn random_sizes() {
    let mut s = 0x9E37_79B9_7F4A_7C15;
    // (below, at and above the reciprocal's base, and very unequal both ways)
    for ld in [1usize, 2, 63, 64, 65, 1000, 65535, 65536, 65537, 66000, 131071, 200_003] {
        for lq in [0usize, 1, 2, 63, 64, 65, 999, 65536, 65537, 140_000] {
            let d = random(ld, &mut s);
            check(&random(ld + lq, &mut s), &d, &format!("{} / {ld}", ld + lq));
        }
    }
    let d = random(70_001, &mut s);
    check(&random(1_000_003, &mut s), &d, "many blocks");
    // (a run of zero words inside the dividend, so inside the quotient too)
    check(&((random(80_000, &mut s) << 900_000) + random(500, &mut s)), &d, "zero words");
}

#[test]
fn edges() {
    let mut s = 0xD1B5_4A32_D192_ED03;
    let one = UBig::ONE;
    for k in [65_600usize, 70_000, 131_072, 131_137] {
        // the least and greatest divisors of k bits, and one of long runs
        let ds = [&one << (k - 1), (&one << (k - 1)) + &one, (&one << k) - &one, (&one << k) - (&one << (k / 2)), (&one << (k - 1)) + (&one << (k / 2)) - &one];
        for (i, d) in ds.iter().enumerate() {
            // (whole blocks, a bit past them, and past them by less and
            // by more than the piece dashu's division takes)
            for lq in [64usize, k / 2, k - 1, k, k + 1, k + k / 10, 2 * k + 5, 2 * k + k / 10, 2 * k + k / 5, 3 * k] {
                let q = random(lq, &mut s);
                let p = &q * d;
                for (j, a) in [&p - &one, p.clone(), &p + &one, &p + d - &one].iter().enumerate() {
                    check(a, d, &format!("k {k} divisor {i} quotient bits {lq} case {j}"));
                }
                // the greatest quotient of its length, and all ones over d
                check(&(((&one << lq) - &one) * d + d - &one), d, "greatest quotient");
                check(&((&one << (k + lq)) - &one), d, "all ones");
            }
        }
    }
}

#[test]
fn operators_and_signs() {
    let mut s = 0x2545_F491_4F6C_DD1D;
    const B: usize = NEWTON_DIV_BITS;
    let (la, ld) = (4 * B + 77, B + 3);
    assert!(newton_route(la, ld) && !newton_route(la, B - 1) && !newton_route(ld + B - 1, ld) && !newton_route(1, 2));
    // (either may be the longer: a quotient three times the least divisors,
    // twice those from 11/8 of the least length; its length is la - ld)
    assert!(newton_route(3 * B, 2 * B) && !newton_route(3 * B - 1, 2 * B));
    assert!(newton_route(4 * B, B) && !newton_route(4 * B - 1, B) && !newton_route(3 * B, B));
    assert!(newton_route(B / 8 * 27, B / 8 * 11) && !newton_route(B / 8 * 27 - 1, B / 8 * 11));
    let (a, d) = (random(la, &mut s), random(ld, &mut s));
    let big = |x: &UBig, neg: bool| {
        let v = BigInt::parse_bytes(format!("{x:x}").as_bytes(), 16).unwrap();
        if neg { -v } else { v }
    };
    for (na, nd) in [(false, false), (true, false), (false, true), (true, true)] {
        let (x, y) = (big(&a, na), big(&d, nd));
        let (ia, id) = (if na { -IBig::from(a.clone()) } else { IBig::from(a.clone()) }, if nd { -IBig::from(d.clone()) } else { IBig::from(d.clone()) });
        let (q, r) = (&ia).div_rem(&id);
        let show = |v: &IBig| format!("{v:x}");
        let same = |v: &BigInt, w: &IBig| assert!(v.to_str_radix(16) == show(w), "signs {na} {nd}");
        same(&(&x / &y), &q);
        same(&(&x % &y), &r);
        same(&(x.clone() / y.clone()), &q);
        same(&(x.clone() % &y), &r);
        let (mut u, mut v) = (x.clone(), x.clone());
        u /= &y;
        v %= y.clone();
        same(&u, &q);
        same(&v, &r);
        let t = num_integer::Integer::div_rem(&x, &y);
        same(&t.0, &q);
        same(&t.1, &r);
        // (floor division: x = q y + r, r zero or of y's sign and smaller)
        let (fq, fr) = num_integer::Integer::div_mod_floor(&x, &y);
        assert!(&fq * &y + &fr == x && (fr == BigInt::from(0) || (fr < BigInt::from(0)) == nd));
    }
    let ub = |x: &UBig| BigUint::parse_bytes(format!("{x:x}").as_bytes(), 16).unwrap();
    let (x, y, (q, r)) = (ub(&a), ub(&d), (&a).div_rem(&d));
    assert!(&x / &y == ub(&q) && &x % &y == ub(&r));
    assert!(num_integer::Integer::div_rem(&x, &y) == (ub(&q), ub(&r)));
    assert!(num_integer::Integer::div_floor(&x, &y) == ub(&q) && num_integer::Integer::mod_floor(&x, &y) == ub(&r));
}
