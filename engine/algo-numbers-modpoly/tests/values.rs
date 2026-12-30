//! Phi_2 is in every textbook; the heights are those of Table 1 in Bröker and Sutherland (the number of bits of the largest
//! coefficient); Phi_l(X, X) is a product of class polynomials.
use ec_modpoly::{modular_polynomial, need_bytes, place, Error};
use num_traits::Zero;
use sagebrush_bigint::BigInt;

const MEM: u64 = 4 << 30;

fn big(x: i64) -> BigInt {
    BigInt::from(x)
}

/// Phi_l(x, y) from the half that is kept.
fn value(l: usize, phi: &[BigInt], x: &BigInt, y: &BigInt) -> BigInt {
    (0..l + 2).rev().fold(BigInt::zero(), |sum, a| {
        sum * x + (0..l + 2).rev().fold(BigInt::zero(), |s, b| s * y + &phi[place(a.max(b), a.min(b))])
    })
}

#[test]
fn level_2() {
    let want = [-157464000000000, 8748000000, 40773375, -162000, 1488, -1, 1, 0, 0, 0].map(big);
    assert_eq!(modular_polynomial(2, MEM, &|| false).unwrap(), want);
}

#[test]
fn heights_are_the_papers() {
    for (l, bits) in [(2, 48), (3, 71), (5, 157), (7, 220), (11, 421), (13, 496), (17, 705), (19, 796), (23, 1025)] {
        let phi = modular_polynomial(l, MEM, &|| false).unwrap();
        assert_eq!(phi.iter().map(|c| c.bits()).max(), Some(bits), "{l}");
    }
}

/// Curves with an endomorphism of norm l: Phi_l(j, j) = 0. Rational j by discriminant (Cox, Primes of the form x^2 + n y^2, section 12),
/// and l a norm from the order: x^2 + |D| y^2 = 4 l.
#[test]
fn complex_multiplication() {
    let j = [
        (3, 0), (4, 1728), (7, -3375), (8, 8000), (11, -32768), (12, 54000), (16, 287496), (19, -884736), (27, -12288000), (28, 16581375),
        (43, -884736000), (67, -147197952000), (163, -262537412640768000i64),
    ];
    let mut zeros = 0;
    for l in [2u64, 3, 5, 7, 11, 13, 17, 41, 43, 47] {
        let phi = modular_polynomial(l, MEM, &|| false).unwrap();
        for (d, j) in j {
            let norm = (0..).take_while(|y| d * y * y <= 4 * l).any(|y: u64| (4 * l - d * y * y).isqrt().pow(2) == 4 * l - d * y * y);
            assert_eq!(value(l as usize, &phi, &big(j), &big(j)).is_zero(), norm, "l = {l}, D = -{d}");
            zeros += usize::from(norm);
        }
    }
    assert!(zeros > 30, "{zeros}");
}

/// Discriminants -4 and -16, -3 and -12, -3 and -27, -7 and -28 are joined by an isogeny of degree 2, 2, 3, 2.
#[test]
fn between_orders() {
    for (l, x, y) in [(2, 1728, 287496), (2, 0, 54000), (3, 0, -12288000), (2, -3375, 16581375)] {
        let phi = modular_polynomial(l, MEM, &|| false).unwrap();
        assert!(value(l as usize, &phi, &big(x), &big(y)).is_zero());
        assert!(!value(l as usize, &phi, &big(x), &big(y + 1)).is_zero());
    }
}

#[test]
fn refusals() {
    for l in [0, 1, 4, 9, 91] {
        assert_eq!(modular_polynomial(l, MEM, &|| false), Err(Error::NotPrime));
    }
    assert_eq!(modular_polynomial(101, 1 << 20, &|| false), Err(Error::TooLarge));
    assert_eq!(modular_polynomial(18446744073709551557, u64::MAX, &|| false), Err(Error::TooLarge));
    assert_eq!(need_bytes(u64::MAX), None);
}

#[test]
fn stops() {
    let asked = std::cell::Cell::new(0u64);
    assert!(modular_polynomial(11, MEM, &|| { asked.set(asked.get() + 1); false }).is_ok());
    let all = asked.get();
    for at in 1..=all {
        asked.set(0);
        let r = modular_polynomial(11, MEM, &|| { asked.set(asked.get() + 1); asked.get() >= at });
        assert_eq!((r, asked.get()), (Err(Error::Stopped), at));
    }
}
