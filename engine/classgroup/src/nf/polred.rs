//! polredabs: a canonical defining polynomial of a number field K = Q[x]/(f).
//!
//! The output (in our words, after the documented definition of the
//! reference system's polredabs, whose source was not read):
//! 1. among the primitive elements of the maximal order O_K whose T2 norm
//!    sum_sigma |sigma(a)|^2 is minimal, take their characteristic
//!    polynomials;
//! 2. keep those of smallest |discriminant|;
//! 3. order x^n + a_1 x^(n-1) + ... + a_n by the sequence
//!    (|a_1|, a_1, |a_2|, a_2, ..., |a_n|, a_n), lexicographically, and
//!    return the smallest (so negative coefficients win ties: x^3 - 2, not
//!    x^3 + 2).
//!
//! Quadratic fields have a closed form (`quadratic`).  Method for the rest
//! (Cohen, GTM 138, 4.4.12; Cohen and Diaz y Diaz 1991): the maximal
//! order, an LLL basis for the T2 form, then Fincke-Pohst enumeration of the
//! elements of T2 at most the smallest T2 of a primitive element found among
//! the basis vectors and their sums.  Candidates are taken in increasing
//! (floating) T2; each one's characteristic polynomial is computed exactly,
//! and it is primitive exactly when that polynomial is squarefree.  Values
//! within a relative 1e-6 of the first primitive one are then compared with
//! certified enclosures of their T2 (from certified root disks of the
//! characteristic polynomial): two enclosures still overlapping at the last
//! precision tried are counted as equal, the one numerical judgement here.
//! Steps 2 and 3 are exact.

use crate::nf::bnf::short_vectors;
use crate::nf::embed::{lll, reduce_order, Embeddings};
use crate::nf::factor::FactorError;
use crate::nf::order::{maximal_order_assuming, Order};
use num_traits::{One, Signed, Zero};
use sagebrush_bigint::BigInt;

/// The result: `poly` monic (constant term first), and a root of it in K,
/// `alpha` / `den` over the power basis 1, x, ..., x^(n-1) of f's root.
pub struct Polred {
    pub poly: Vec<BigInt>,
    pub alpha: Vec<BigInt>,
    pub den: BigInt,
    /// primes the maximal order assumed (as the order computation reports)
    pub assumed: Vec<BigInt>,
}

/// The most elements of small T2 enumerated before refusing (a field with
/// many subfields has very many; the reference system documents the same
/// exponential behaviour).
pub const ENUM_LIMIT: usize = 200_000;

/// det(x I - A) of a square integer matrix, monic, constant term first
/// (Berkowitz: division free).  Test-only: an independent cross-check of the
/// shared multimodular characteristic polynomial the code uses.
#[cfg(test)]
pub fn charpoly(a: &[Vec<BigInt>]) -> Vec<BigInt> {
    let n = a.len();
    if n == 0 {
        return vec![BigInt::one()];
    }
    // v: coefficients, highest degree first
    let mut v: Vec<BigInt> = vec![BigInt::one(), -a[0][0].clone()];
    for k in 1..n {
        let mut col: Vec<BigInt> = vec![BigInt::one(), -a[k][k].clone()];
        let mut c: Vec<BigInt> = (0..k).map(|i| a[i][k].clone()).collect();
        for _ in 0..k {
            let rc: BigInt = (0..k).map(|i| &a[k][i] * &c[i]).sum();
            col.push(-rc);
            c = (0..k).map(|i| (0..k).map(|j| &a[i][j] * &c[j]).sum()).collect();
        }
        v = (0..k + 2).map(|i| (0..=i.min(k)).map(|j| &col[i - j] * &v[j]).sum()).collect();
    }
    v.reverse();
    v
}

/// The characteristic polynomial of x (order coordinates) over Q.
fn elt_charpoly(o: &Order, x: &[BigInt]) -> Vec<BigInt> {
    let n = o.n;
    let m: Vec<Vec<BigInt>> = (0..n).map(|i| {
        let mut e = vec![BigInt::zero(); n];
        e[i] = BigInt::one();
        o.mul(x, &e)
    }).collect();
    sagebrush_arith::zmat::charpoly(&sagebrush_arith::zmat::ZMat::from_rows(m))
}

fn is_squarefree(p: &[BigInt]) -> bool {
    let d = sagebrush_poly::squarefree(p);
    d.len() == 1 && d[0].1 == 1
}

/// (-1)^n P(-x): the characteristic polynomial of -a.
fn negate_root(p: &[BigInt]) -> Vec<BigInt> {
    let n = p.len() - 1;
    p.iter().enumerate().map(|(i, c)| if (n - i) % 2 == 1 { -c.clone() } else { c.clone() }).collect()
}

/// The ordering key S(P) = (|a_1|, a_1, ..., |a_n|, a_n), a_k the
/// coefficient of x^(n-k).
fn s_key(p: &[BigInt]) -> Vec<BigInt> {
    let n = p.len() - 1;
    let mut out = vec![];
    for k in 1..=n {
        let a = &p[n - k];
        out.push(a.abs());
        out.push(a.clone());
    }
    out
}

/// A certified enclosure [lo, hi] of T2 = sum |z|^2 over the roots of the
/// squarefree p, as fixed point numbers scaled by 2^(2 prec).
fn t2_enclosure(p: &[BigInt], prec: u32) -> Result<(BigInt, BigInt), String> {
    let iso = crate::nf::roots::isolate(p, prec)?;
    let q = iso.prec;
    let (mut lo, mut hi) = (BigInt::zero(), BigInt::zero());
    for r in &iso.roots {
        // |c| - rad <= |z| <= |c| + rad; |c|^2 exactly, |c| bounded by
        // the integer square roots below and above
        let c2 = &r.re * &r.re + &r.im * &r.im;
        let s = num_integer::Roots::sqrt(&c2);
        let s_up = if &s * &s == c2 { s.clone() } else { &s + 1 };
        let low = &s - &r.rad;
        if low.is_positive() {
            lo += &low * &low;
        }
        let high = &s_up + &r.rad;
        hi += &high * &high;
    }
    // scale both to 2^(2 prec): round lo down, hi up
    let sh = 2 * (q - prec.min(q)) as usize;
    let one = BigInt::one() << sh;
    Ok((&lo >> sh, (&hi + &one - 1) >> sh))
}

/// The quadratic case in closed form, no enumeration (the integers k, with
/// T2 = 2 k^2, would fill it for a large discriminant). With d the field's
/// discriminant, the integers outside Z of smallest T2 are, up to sign and
/// conjugation, sqrt(d)/2 for d even and (1 + sqrt(d))/2 for d odd (any other
/// element has a larger multiple of sqrt(d) or a larger rational part), so
/// P is x^2 - d/4 or x^2 - x - (d - 1)/4. Its root over f's root y, for
/// f = x^2 + b x + c of discriminant k^2 d: sqrt(d) = (2 y + b)/k.
fn quadratic(f: &[BigInt], o: &Order) -> Result<(Vec<BigInt>, Vec<BigInt>, BigInt), FactorError> {
    let (b, two, four) = (&f[1], BigInt::from(2), BigInt::from(4));
    let dk = o.disc()?;
    let df = b * b - &four * &f[0];
    // (the index k of Z[y]: the inverse of the basis' determinant)
    let k = num_integer::Roots::sqrt(&(&df / &dk)).abs();
    if &k * &k * &dk != df {
        return Err("polredabs: internal error: the index of a quadratic order".into());
    }
    let odd = num_integer::Integer::is_odd(&dk);
    let (poly, c0) = if odd {
        (vec![-((&dk - BigInt::one()) / &four), -BigInt::one(), BigInt::one()], b + &k)
    } else {
        (vec![-(&dk / &four), BigInt::zero(), BigInt::one()], b.clone())
    };
    Ok((poly, vec![c0, two.clone()], two * k))
}

/// polredabs of the monic integer polynomial f (constant term first,
/// irreducible).  A memory refusal stays typed (FactorError::Memory).
pub fn polredabs(f: &[BigInt]) -> Result<Polred, FactorError> {
    let n = f.len() - 1;
    if n == 0 {
        return Err("polredabs of a constant".into());
    }
    if n == 1 {
        return Ok(Polred { poly: vec![BigInt::zero(), BigInt::one()], alpha: vec![BigInt::zero()], den: BigInt::one(), assumed: vec![] });
    }
    let (o0, _, assumed) = maximal_order_assuming(f)?;
    if n == 2 {
        let (poly, alpha, den) = quadratic(f, &o0)?;
        return Ok(Polred { poly, alpha, den, assumed });
    }
    let o = reduce_order(&o0)?;
    let emb = Embeddings::new(&o)?;
    let ident: Vec<Vec<BigInt>> = (0..n).map(|i| (0..n).map(|j| BigInt::from((i == j) as i32)).collect()).collect();
    let red = lll(&ident, &emb);
    let g = emb.t2_gram(&red);
    if !g.iter().flatten().all(|x| x.is_finite()) {
        return Err("polredabs: the coefficients of this field's polynomial are too large for the floating T2 form; not available in sagebrush yet".into());
    }
    let elt = |c: &[i64]| -> Vec<BigInt> {
        (0..n).map(|k| c.iter().zip(&red).map(|(ci, r)| BigInt::from(*ci) * &r[k]).sum()).collect()
    };
    let qform = |c: &[i64]| -> f64 {
        let mut t = 0.0;
        for i in 0..n {
            for j in 0..n {
                t += c[i] as f64 * c[j] as f64 * g[i][j];
            }
        }
        t
    };
    // the bound: the smallest T2 of a primitive element among the basis
    // vectors and the sums and differences of two of them; failing those,
    // the (primitive) image of f's root
    let mut bound = f64::INFINITY;
    let mut tries: Vec<Vec<i64>> = (0..n).map(|i| (0..n).map(|j| (i == j) as i64).collect()).collect();
    for i in 0..n {
        for j in i + 1..n {
            for s in [1i64, -1] {
                tries.push((0..n).map(|k| if k == i { 1 } else if k == j { s } else { 0 }).collect());
            }
        }
    }
    for c in &tries {
        let t = qform(c);
        if t < bound && is_squarefree(&elt_charpoly(&o, &elt(c))) {
            bound = t;
        }
    }
    if !bound.is_finite() {
        // f's root y: its order coordinates are integral (O contains Z[y])
        let y: Vec<BigInt> = (0..n).map(|k| o.to_order[1][k].to_integer()).collect();
        let s = emb.sigma(&y);
        bound = s.iter().enumerate().map(|(j, z)| if j < emb.r1 { 1.0 } else { 2.0 } * (z.0 * z.0 + z.1 * z.1)).sum();
        bound *= 1.0 + 1e-9;
    }
    let mut cands = short_vectors(&g, bound * (1.0 + 1e-6) + 1e-9, ENUM_LIMIT + 1);
    if cands.len() > ENUM_LIMIT {
        return Err(format!("polredabs: more than {} elements of small T2 in this field (a field with many subfields); not available in sagebrush yet", ENUM_LIMIT).into());
    }
    // one of x, -x (the first nonzero coordinate positive)
    cands.retain(|c| c.iter().find(|&&v| v != 0).map_or(false, |&v| v > 0));
    let mut keyed: Vec<(f64, Vec<i64>)> = cands.into_iter().map(|c| (qform(&c), c)).collect();
    keyed.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    // the first primitive, then all within 1e-6 of it
    let mut ties: Vec<(Vec<i64>, Vec<BigInt>)> = vec![];
    let mut tmin = f64::INFINITY;
    for (t, c) in &keyed {
        if *t > tmin * (1.0 + 1e-6) + 1e-9 {
            break;
        }
        let p = elt_charpoly(&o, &elt(c));
        if is_squarefree(&p) {
            if ties.is_empty() {
                tmin = *t;
            }
            ties.push((c.clone(), p));
        }
    }
    if ties.is_empty() {
        return Err("polredabs: internal error: no primitive element within the bound".into());
    }
    // certified T2 comparison among the near ties
    // (a value whose enclosure lies wholly above the smallest upper bound is
    // larger than the minimum: dropped; what still overlaps at 512 bits is
    // counted as equal)
    let mut keep = ties;
    for prec in [128u32, 512] {
        if keep.len() == 1 {
            break;
        }
        let encl: Vec<(BigInt, BigInt)> = keep.iter().map(|(_, p)| t2_enclosure(p, prec)).collect::<Result<_, String>>()?;
        let min_hi = encl.iter().map(|e| e.1.clone()).min().unwrap();
        keep = keep.into_iter().zip(&encl).filter(|(_, e)| e.0 <= min_hi).map(|(k, _)| k).collect();
    }
    // both signs, then the smallest |disc|, then the smallest S(P)
    let mut polys: Vec<(Vec<BigInt>, Vec<i64>, bool)> = vec![];
    for (c, p) in &keep {
        polys.push((p.clone(), c.clone(), false));
        polys.push((negate_root(p), c.clone(), true));
    }
    let discs: Vec<BigInt> = polys.iter().map(|(p, _, _)| crate::nf::order::equation_disc(p).map(|d| d.abs())).collect::<Result<_, FactorError>>()?;
    let dmin = discs.iter().min().unwrap().clone();
    let best = polys.iter().zip(&discs).filter(|(_, d)| **d == dmin).map(|(p, _)| p)
        .min_by(|a, b| s_key(&a.0).cmp(&s_key(&b.0))).unwrap();
    let (poly, c, neg) = best.clone();
    // the root in power coordinates: sum x_k basis[k] / den, negated if chosen so
    let x = elt(&c);
    let mut alpha: Vec<BigInt> = (0..n).map(|k| x.iter().zip(&o.basis).map(|(xi, b)| xi * &b[k]).sum()).collect();
    if neg {
        alpha = alpha.into_iter().map(|a| -a).collect();
    }
    Ok(Polred { poly, alpha, den: o.den.clone(), assumed })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(v: &[i64]) -> Vec<BigInt> {
        v.iter().map(|&x| BigInt::from(x)).collect()
    }

    #[test]
    fn charpoly_small() {
        // [[1, 2], [3, 4]]: x^2 - 5x - 2
        let a = vec![b(&[1, 2]), b(&[3, 4])];
        assert_eq!(charpoly(&a), b(&[-2, -5, 1]));
        // companion of x^3 - 2: x^3 - 2
        let c = vec![b(&[0, 0, 2]), b(&[1, 0, 0]), b(&[0, 1, 0])];
        assert_eq!(charpoly(&c), b(&[-2, 0, 0, 1]));
    }

    #[test]
    fn shared_charpoly_agrees_with_berkowitz() {
        // the multiplication matrices of a few elements of a degree-6 order
        let f = b(&[13, -5, 0, 3, 0, -2, 1]);
        let (o, _, _) = maximal_order_assuming(&f).unwrap();
        for x in [b(&[0, 1, 0, 0, 0, 0]), b(&[1, -2, 3, 0, 1, 0]), b(&[5, 0, 0, -1, 2, 7])] {
            let m: Vec<Vec<BigInt>> = (0..6).map(|i| {
                let mut e = vec![BigInt::zero(); 6];
                e[i] = BigInt::one();
                o.mul(&x, &e)
            }).collect();
            assert_eq!(elt_charpoly(&o, &x), charpoly(&m));
        }
    }

    #[test]
    fn polredabs_basic() {
        // x^2 + 16 -> x^2 + 1; x^3 - 16 -> x^3 - 2 (negative coefficient wins)
        assert_eq!(polredabs(&b(&[16, 0, 1])).unwrap().poly, b(&[1, 0, 1]));
        assert_eq!(polredabs(&b(&[-16, 0, 0, 1])).unwrap().poly, b(&[-2, 0, 0, 1]));
        assert_eq!(polredabs(&b(&[16, 0, 0, 1])).unwrap().poly, b(&[-2, 0, 0, 1]));
    }

    #[test]
    fn quadratic_fields() {
        // every x^2 + b x + c, |b| <= 6, |c| <= 40: the root satisfies P
        // exactly, and P's discriminant is the field's
        for b1 in -6i64..=6 {
            for c1 in -40i64..=40 {
                let d = b1 * b1 - 4 * c1;
                let r = (d.max(0) as f64).sqrt().round() as i64;
                if d == 0 || (d > 0 && r * r == d) {
                    continue;
                }
                let q = polredabs(&b(&[c1, b1, 1])).unwrap();
                let (o, _, _) = maximal_order_assuming(&b(&[c1, b1, 1])).unwrap();
                let disc = &q.poly[1] * &q.poly[1] - BigInt::from(4) * &q.poly[0];
                assert_eq!(disc, o.disc().unwrap());
                // P((u + v y)/w) w^2 = 0 with y^2 = -b y - c
                let (u, v, w) = (&q.alpha[0], &q.alpha[1], &q.den);
                let c0 = u * u - v * v * c1 + &q.poly[1] * u * w + &q.poly[0] * w * w;
                let cy = BigInt::from(2) * u * v - v * v * b1 + &q.poly[1] * v * w;
                assert!(c0.is_zero() && cy.is_zero(), "{} {}", b1, c1);
            }
        }
        // a large one: the enumeration would list a million integers
        let n = BigInt::from(1_000_000_000_039i64);
        assert_eq!(polredabs(&[-n.clone(), BigInt::zero(), BigInt::one()]).unwrap().poly, vec![-n, BigInt::zero(), BigInt::one()]);
    }

    #[test]
    fn polredabs_canonical_under_tschirnhaus() {
        // x^4 - 3x^3 + 7x - 11 and the minimal polynomial of a^2 - a + 2
        // (computed separately) define one field: one answer
        let f = b(&[-11, 7, 0, -3, 1]);
        let p = polredabs(&f).unwrap();
        // the result is monic of degree 4 and its root lies in K: f has a
        // root that is a polynomial in alpha, checked by the Python layer;
        // here: the answer is stable when recomputed from itself
        let q = polredabs(&p.poly).unwrap();
        assert_eq!(p.poly, q.poly);
    }
}
