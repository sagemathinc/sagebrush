//! Rational arithmetic for the engines' loops (design/beat-sota-reuse.md): products and sums of reduced fractions by
//! Knuth's algorithms (TAOCP vol. 2, 4.5.1), whose gcds are only with the small common factors and whose results
//! come out reduced, where num-rational's sum takes an lcm and reduces the whole result by a gcd of its full size,
//! and its product reduces twice. The cross products of a sum are accumulated in place (add_mul_assign).
//!
//! Every input is a canonical BigRational (reduced, positive denominator), as Ratio::new and every result here makes
//! it; every result is one, exactly the value num-rational's operators give.

use crate::{add_mul_assign, BigRational};
use num_integer::Integer;
use num_traits::{One, Zero};

/// a b, reduced: the numerators' and the denominators' common factors removed before the products (n1/d1 * n2/d2 =
/// (n1/g1)(n2/g2) / ((d2/g1)(d1/g2)), g1 = gcd(n1, d2), g2 = gcd(n2, d1)).
pub fn mul(a: &BigRational, b: &BigRational) -> BigRational {
    let (an, ad, bn, bd) = (a.numer(), a.denom(), b.numer(), b.denom());
    if an.is_zero() || bn.is_zero() {
        return BigRational::zero();
    }
    let g1 = an.gcd(bd);
    let g2 = bn.gcd(ad);
    let n = match (g1.is_one(), g2.is_one()) {
        (true, true) => an * bn,
        (false, true) => (an / &g1) * bn,
        (true, false) => an * (bn / &g2),
        (false, false) => (an / &g1) * (bn / &g2),
    };
    let d = match (g1.is_one(), g2.is_one()) {
        (true, true) => ad * bd,
        (false, true) => ad * (bd / &g1),
        (true, false) => (ad / &g2) * bd,
        (false, false) => (ad / &g2) * (bd / &g1),
    };
    BigRational::new_raw(n, d)
}

/// a + b, reduced: with g = gcd(ad, bd), t = an (bd/g) + bn (ad/g) and g2 = gcd(t, g), the sum is
/// (t/g2) / ((ad/g)(bd/g2)), already in lowest terms.
pub fn add(a: &BigRational, b: &BigRational) -> BigRational {
    let (an, ad, bn, bd) = (a.numer(), a.denom(), b.numer(), b.denom());
    if an.is_zero() {
        return b.clone();
    }
    if bn.is_zero() {
        return a.clone();
    }
    let g = ad.gcd(bd);
    if g.is_one() {
        let mut n = an * bd;
        add_mul_assign(&mut n, bn, ad);
        return BigRational::new_raw(n, ad * bd);
    }
    let (adg, bdg) = (ad / &g, bd / &g);
    let mut t = an * &bdg;
    add_mul_assign(&mut t, bn, &adg);
    if t.is_zero() {
        return BigRational::zero();
    }
    let g2 = t.gcd(&g);
    if g2.is_one() {
        BigRational::new_raw(t, adg * bd)
    } else {
        BigRational::new_raw(t / &g2, adg * (bd / &g2))
    }
}

/// acc += x, reduced (see [`add`]).
pub fn add_assign(acc: &mut BigRational, x: &BigRational) {
    *acc = add(acc, x);
}

/// acc += a b, reduced (see [`mul`] and [`add`]).
pub fn add_mul_assign_q(acc: &mut BigRational, a: &BigRational, b: &BigRational) {
    let p = mul(a, b);
    *acc = add(acc, &p);
}

/// sum a_i b_i, reduced (see [`add_mul_assign_q`]); a and b of one length (a caller's error otherwise: it panics).
pub fn dot(a: &[BigRational], b: &[BigRational]) -> BigRational {
    assert_eq!(a.len(), b.len(), "rational::dot: vectors of lengths {} and {}", a.len(), b.len());
    let mut acc = BigRational::zero();
    for (x, y) in a.iter().zip(b) {
        add_mul_assign_q(&mut acc, x, y);
    }
    acc
}
