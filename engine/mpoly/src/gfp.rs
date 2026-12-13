//! A dense prime-field gcd route when Brown's evaluation lane declines.
//! If both inputs have full total degree in one variable, evaluating the
//! others preserves the degree of every factor. Lift a univariate gcd
//! through any input where it is coprime to its cofactor, then check that
//! it divides both inputs. The image degree bounds the true gcd's degree.

use crate::hensel::{self, SP};
use crate::order::Packing;
use crate::{bits_for, exact_prime_cofactor, gcd, Coeffs, QPoly, ZPoly};
use num_traits::One;
use sagebrush_arith::nmod_poly as up;
use sagebrush_bigint::nmod::Modulus;
use sagebrush_bigint::BigInt;

pub(super) fn hensel_gcd(a: &QPoly, b: &QPoly) -> Result<Option<(QPoly, QPoly)>, String> {
    let n = a.num.n;
    let ad = a.num.degrees();
    let bd = b.num.degrees();
    let maxd = ad.iter().chain(&bd).copied().max().unwrap_or(0);
    // The same spare exponent space as the two-factor Hensel lift.
    let bits = bits_for(maxd.saturating_mul(3)) + 1;
    if n == 0 || n as u64 * u64::from(bits) > 64 {
        return Ok(None);
    }

    let total = |f: &ZPoly| {
        let pk = Packing { n, bits: f.bits };
        f.exps.iter().map(|&w| pk.degree(w)).max().unwrap_or(0)
    };
    let (da, db) = (total(&a.num), total(&b.num));
    let Some(v) = (0..n).find(|&i| ad[i] == da && bd[i] == db) else {
        return Ok(None);
    };

    let pk = Packing { n, bits };
    let (a_num, b_num) = (a.num.repack(bits), b.num.repack(bits));
    let words: Vec<_> = a_num.exps.iter().chain(&b_num.exps).copied().collect();
    let _dense = crate::reserve_dense("polynomial gcd", crate::dense_slots(&pk, &words), 8 * 8)?;
    let md = Modulus::new(a.p);
    let (ap, bp) = (gcd::reduce(&a_num, a.p), gcd::reduce(&b_num, b.p));
    let ys: Vec<_> = (0..n).filter(|&i| i != v).collect();
    let degrees: Vec<_> = ad.iter().zip(&bd).map(|(&a, &b)| a.max(b)).collect();
    let mut state = a.p ^ 0x9e37_79b9_7f4a_7c15;
    let mut point = vec![0; n];
    for _ in 0..4 {
        let powers: Vec<_> = degrees.iter().enumerate().map(|(i, &d)| {
            if i == v {
                return vec![];
            }
            let mut power = 1;
            (0..=d).map(|_| {
                let out = power;
                power = md.mul(power, point[i]);
                out
            }).collect::<Vec<_>>()
        }).collect();
        let image = |f: &SP, d: u64| {
            let mut u = vec![0; d as usize + 1];
            for &(w, c) in f {
                let c = ys.iter().fold(c, |c, &i| md.mul(c, powers[i][pk.exp(w, i) as usize]));
                let slot = &mut u[pk.exp(w, v) as usize];
                *slot = md.add(*slot, c);
            }
            u
        };
        let (ai, bi) = (image(&ap, da), image(&bp, db));
        let h = up::monic(&up::gcd(&ai, &bi, &md), &md);
        if h.len() == 1 {
            return Ok(Some((from_words(&pk, vec![(0, 1)], a.p), b.clone())));
        }
        for (f, img) in [(&bp, &bi), (&ap, &ai)] {
            let q = up::divrem(img, &h, &md).0;
            if up::gcd(&h, &q, &md).len() != 1 {
                continue;
            }
            let shifted = ys.iter().fold(f.clone(), |f, &i| hensel::taylor_shift(&pk, &f, i, point[i], &md));
            let ds: Vec<_> = ys.iter().map(|&i| hensel::deg(&pk, f, i)).collect();
            let lcs = [vec![(0, 1)], vec![(0, *q.last().unwrap())]];
            let Some(lifted) = hensel::lift(&pk, &md, &shifted, v, &ys, &ds, &[h.clone(), q], &lcs) else {
                continue;
            };
            let g = ys.iter().fold(lifted[0].clone(), |f, &i| hensel::taylor_shift(&pk, &f, i, md.neg(point[i]), &md));
            let g = from_words(&pk, g, a.p);
            let gd = g.num.degrees();
            if gd.iter().enumerate().any(|(i, d)| *d > ad[i] || *d > bd[i]) {
                continue;
            }
            if let Some(c) = exact_prime_cofactor(b, &g)? {
                if exact_prime_cofactor(a, &g)?.is_some() {
                    return Ok(Some((g, c)));
                }
            }
        }
        for &i in &ys {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            point[i] = (state >> 32) % a.p;
        }
    }
    Ok(None)
}

fn from_words(pk: &Packing, f: SP, p: u64) -> QPoly {
    let (exps, coeffs) = f.into_iter().map(|(w, c)| (w, c as i64)).unzip();
    let num = ZPoly { n: pk.n, bits: pk.bits, exps, coeffs: Coeffs::Small(coeffs) };
    QPoly { num, den: BigInt::one(), p }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dense_lift_returns_the_second_cofactor() {
        // The dense lift row in the Sage 10.10 corpus.
        let p = |s| QPoly::modp(QPoly::from_text(2, s).unwrap().num, 7);
        let h = p("2,0:1;0,1:1;0,0:1");
        let u = p("1,0:1;0,1:1;0,0:1");
        let v = p("1,0:1;0,1:2;0,0:2");
        let f = h.mul(&u).unwrap();
        let g = h.mul(&v).unwrap();
        let (d, c) = hensel_gcd(&f, &g).unwrap().unwrap();
        assert!(d.equals(&h));
        assert!(c.equals(&v));
    }
}
