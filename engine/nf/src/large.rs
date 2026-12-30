//! The prime ideals above a prime p from 2^32 on (and below 2^64), by Kummer-Dedekind (S11, S12): an alpha in O with
//! p prime to [O : Z[alpha]], its minimal polynomial g modulo p and g's factors over F_p.
use crate::prime::{inverse, vec_mat};
use crate::{Elt, FactorError, Field};
use num_traits::Zero;
use sagebrush_bigint::nmod::Modulus;
use sagebrush_bigint::BigInt;
use sagebrush_classgroup::nf::prime::PrimeIdeal;
use sagebrush_classgroup::nf::zlin::hnf;
use sagebrush_fq::poly::Polys;
use sagebrush_fq::ResidueField;

/// sum c_k a^k for c over F_p, with the powers a^k given; coordinates reduced into (-p/2, p/2].
fn eval(k: &Field, c: &[u64], pw: &[Elt], p: &BigInt) -> Elt {
    let mut out = vec![BigInt::zero(); k.degree()];
    for (&ck, a) in c.iter().zip(pw) {
        if ck != 0 {
            for (o, x) in out.iter_mut().zip(a.to_big()) {
                *o += x * ck;
            }
        }
    }
    k.reduce_mod(&Elt::from_big(out), p)
}

/// The prime ideals above p, in the order of the factors of g (by degree, then by coefficients).
pub(crate) fn decompose(k: &Field, p: u64) -> Result<Vec<PrimeIdeal>, FactorError> {
    let n = k.degree();
    let m = Modulus::new(p);
    let bp = BigInt::from(p);
    let ring = Polys::new(ResidueField::prime(p));
    // first the root theta of the field's polynomial (integral, as it is monic), then small elements in a fixed order
    let theta = if n >= 2 {
        let mut c = vec![BigInt::zero(); n];
        c[1] = BigInt::from(1);
        k.from_power(&c, &BigInt::from(1)).expect("the polynomial is monic")
    } else {
        k.one()
    };
    let mut seed = 0x2545_F491_4F6C_DD1Du64 ^ p;
    // (no bound on the tries: S11 shows that such an alpha exists for p >= n, and that a try fails with probability
    // at most n(n - 1) / (2p); Stop ends the search)
    for attempt in 0usize.. {
        sagebrush_interrupt::check();
        let alpha = if attempt == 0 {
            theta.clone()
        } else {
            let c = (0..n).map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                BigInt::from(seed % p)
            }).collect();
            k.reduce_mod(&Elt::from_big(c), &bp)
        };
        // 1, alpha, ..., alpha^n modulo p
        let mut pw = vec![k.one()];
        for _ in 0..n {
            let next = k.reduce_mod(&k.mul(pw.last().unwrap(), &alpha), &bp);
            pw.push(next);
        }
        let rows: Vec<Vec<u64>> = pw[..n].iter().map(|x| k.order_coords_mod(x, p)).collect();
        // invertible modulo p exactly when p doesn't divide [O : Z[alpha]] (S11)
        let Some(inv) = inverse(&m, &rows) else { continue };
        let c = vec_mat(&m, &k.order_coords_mod(&pw[n], p), &inv);
        let mut g: Vec<u64> = c.iter().map(|&x| m.neg(x)).collect();
        g.push(1);
        let factors = ring.factor(&g);
        let mut out = Vec::with_capacity(factors.len());
        for (i, (gi, e)) in factors.iter().enumerate() {
            sagebrush_interrupt::check();
            // h = g / gi modulo p: the other factors with their exponents, and gi^(e - 1) (S12)
            let mut h = vec![1u64];
            for (j, (gj, ej)) in factors.iter().enumerate() {
                for _ in 0..(if i == j { ej - 1 } else { *ej }) {
                    h = ring.mul(&h, gj);
                }
            }
            let pi = eval(k, gi, &pw, &bp);
            let beta = eval(k, &h, &pw, &bp);
            // P = pO + pi O: the rows p w_j and pi w_j generate it as a group
            let mut gens: Vec<Vec<BigInt>> = (0..n).map(|j| (0..n).map(|l| if j == l { bp.clone() } else { BigInt::zero() }).collect()).collect();
            gens.extend((0..n).map(|j| k.mul(&pi, &k.basis_element(j)).to_big()));
            let basis = hnf(&gens);
            let e = u32::try_from(*e).map_err(|_| "an exponent beyond 2^32")?;
            let f = u32::try_from(gi.len() - 1).map_err(|_| "a degree beyond 2^32")?;
            out.push(PrimeIdeal { p, e, f, pi: pi.to_big(), beta: beta.to_big(), basis });
        }
        return Ok(out);
    }
    unreachable!("the tries go on until one succeeds")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Prime;

    /// Below 2^32 both ways apply: the ideals must be the same (the same HNF basis), with the same valuations.
    #[test]
    fn as_sagebrush_classgroup_below_2_32() {
        let fields: &[&[i64]] = &[&[1, 0, 1], &[-119, 0, 1], &[-2, 0, 0, 1], &[-363, 0, 0, 1], &[1, 1, 1, 1, 1], &[7, -2, 0, 0, 0, 1], &[3, 3, 0, 0, 0, 0, 1]];
        let mut seed = 99u64;
        for f in fields {
            let fz: Vec<BigInt> = f.iter().map(|&c| BigInt::from(c)).collect();
            let k = Field::new(&fz).unwrap();
            for p in [11u64, 13, 17, 101, 1_000_003, 2_147_483_647, 4_294_967_291] {
                if p <= k.degree() as u64 {
                    continue;
                }
                let mine = decompose(&k, p).unwrap();
                let theirs = sagebrush_classgroup::nf::prime::decompose(k.order(), k.discriminant(), p).unwrap();
                assert_eq!(mine.len(), theirs.len(), "number of primes above {} in {:?}", p, f);
                for q in &mine {
                    let r = theirs.iter().find(|r| r.basis == q.basis).unwrap_or_else(|| panic!("a prime above {} in {:?}", p, f));
                    assert_eq!((q.e, q.f), (r.e, r.f));
                    let (a, b) = (Prime::new(&k, q.clone(), 0).unwrap(), Prime::new(&k, r.clone(), 0).unwrap());
                    for _ in 0..30 {
                        let x = Elt::S((0..k.degree()).map(|_| {
                            seed ^= seed << 13;
                            seed ^= seed >> 7;
                            seed ^= seed << 17;
                            (seed % 2001) as i64 - 1000
                        }).collect());
                        let x = k.mul(&x, &k.pow(a.uniformizer(), seed % 4));
                        assert_eq!(a.valuation(&k, &x), b.valuation(&k, &x));
                    }
                }
            }
        }
    }
}
