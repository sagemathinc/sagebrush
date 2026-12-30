//! New subspaces over real quadratic fields against Magma (black box), for
//! the rewritten defnew.rs, defweightnew.rs and definite::new_charpoly:
//! fixtures/magma-newspace.txt, made by fixtures/magma-newspace.m (one run
//! per field; see its header for the line formats). Fields Q(sqrt d), d = 2,
//! 3, 5, 6, 7, 10, 13, 15: narrow class number 2 with class number 1 (3, 6,
//! 7), class number 2 (10, and 15 with h+ = 4), levels with squares and cubes
//! of primes, ramified primes in the level.
//!
//! For every level in weight 2: the cusp dimension and the new dimension;
//! the identity sum over M | N of d(N/M) dim S_2(M)^new = dim S_2(N) (this
//! is how the code finds the new dimensions, so it checks only the
//! bookkeeping; the new dimensions themselves are compared with Magma at
//! every level); and the characteristic polynomial of T_P on the new
//! subspace, P the first prime of norm <= 13 not dividing N, by
//! Newspaces::new_charpoly and by definite::new_charpoly. In weight (4, 4)
//! the same through WeightNewspaces, in weights (2, 4) and (4, 2) the
//! dimensions (Magma's k_i is at its i-th infinite place; the F line says
//! where sqrt d is positive, and Sagebrush puts k1 at sqrt d -> -sqrt d).

use sagebrush_bigint::BigInt;
use sagebrush_hmf::definite::new_charpoly;
use sagebrush_hmf::defnew::Newspaces;
use sagebrush_hmf::defweightnew::WeightNewspaces;
use sagebrush_hmf::quatalg::{MaximalOrder, QuatAlg};
use sagebrush_hmf::rqf::{QElt, QIdeal, QPrime, QuadField};
use sagebrush_hmf::weight::Weight;
use std::collections::HashMap;

fn nums(s: &str) -> Vec<i64> {
    s.split(|c: char| c == ' ' || c == ';').filter(|t| !t.is_empty()).map(|t| t.parse::<i64>().unwrap()).collect()
}

fn prime(f: &QuadField, q: &[i64]) -> QPrime {
    f.primes_above(q[0]).unwrap().into_iter().find(|pr| f.contains(&pr.ideal(), &QElt::new(q[1], q[2])).unwrap()).unwrap()
}

/// The number of divisors of the ideal I/J (J | I), from the factorizations.
fn tau_quotient(f: &QuadField, i: &QIdeal, j: &QIdeal) -> usize {
    let q = f.ideal_div(i, j).unwrap().unwrap();
    f.factor(&q).unwrap().iter().map(|(_, e)| *e as usize + 1).product()
}

#[test]
fn new_subspaces_vs_magma() {
    let mut orders: HashMap<i64, MaximalOrder> = HashMap::new();
    let mut sign: HashMap<i64, bool> = HashMap::new();
    let (mut levels, mut polys, mut weight_polys, mut weight_dims, mut errors) = (0, 0, 0, 0, 0);
    let mut fields = std::collections::HashSet::new();
    for l in include_str!("fixtures/magma-newspace.txt").lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
        let (kind, rest) = l.split_at(1);
        let p: Vec<&str> = rest.split('|').map(str::trim).collect();
        let d: i64 = p[0].parse().unwrap();
        let f = QuadField::new(d).unwrap();
        if kind == "F" {
            sign.insert(d, p[1] == "+");
            continue;
        }
        if kind == "E" {
            errors += 1;
            continue;
        }
        let o = orders.entry(d).or_insert_with(|| MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap()).clone();
        let g = nums(p[1]);
        let level = f.ideal(&[QElt::new(g[0], g[1]), QElt::new(g[2], g[3])]).unwrap();
        let k = nums(p[2]);
        let (cusp, new): (usize, usize) = (p[3].parse().unwrap(), p[4].parse().unwrap());
        let at = format!("d = {}, N = {:?}, k = {:?}", d, level.hnf(), k);
        fields.insert(d);
        if k == [2, 2] {
            let ns = Newspaces::new(&o, &level).unwrap();
            assert_eq!(ns.top().cusp_dimension(), cusp, "{}", at);
            assert_eq!(ns.new_dimension().unwrap(), new, "{}", at);
            let nd = ns.new_dimensions().unwrap();
            let total: usize = nd.iter().map(|(m, n)| tau_quotient(&f, &level, m) * n).sum();
            assert_eq!(total, cusp, "{}", at);
            levels += 1;
            let q = nums(p[5]);
            if q[0] == 0 {
                continue;
            }
            let pr = prime(&f, &q);
            let want: Vec<BigInt> = p[6].split_whitespace().map(|t| t.parse().unwrap()).collect();
            assert_eq!(ns.new_charpoly(&vec![(pr, 1)]).unwrap(), want, "{}", at);
            assert_eq!(new_charpoly(&o, &level, &pr).unwrap(), want, "{} (definite::new_charpoly)", at);
            polys += 1;
        } else {
            // Magma's (k1, k2) at its places; ours puts k1 at sqrt d -> -sqrt d
            let (k1, k2) = if sign[&d] { (k[1] as u32, k[0] as u32) } else { (k[0] as u32, k[1] as u32) };
            let wn = WeightNewspaces::new(&o, &level, Weight::new(k1, k2).unwrap()).unwrap();
            assert_eq!(wn.top().dimension(), cusp, "{}", at);
            assert_eq!(wn.new_dimension().unwrap(), new, "{}", at);
            let nd = wn.new_dimensions().unwrap();
            let total: usize = nd.iter().map(|(m, n)| tau_quotient(&f, &level, m) * n).sum();
            assert_eq!(total, cusp, "{}", at);
            weight_dims += 1;
            if kind == "N" {
                let q = nums(p[5]);
                if q[0] == 0 {
                    continue;
                }
                let pr = prime(&f, &q);
                let want: Vec<QElt> = p[6].split_whitespace().map(|t| QElt { a: t.parse().unwrap(), b: BigInt::from(0) }).collect();
                assert_eq!(wn.new_charpoly(&vec![(pr, 1)]).unwrap(), want, "{}", at);
                weight_polys += 1;
            }
        }
    }
    println!("{} fields, {} levels in weight 2, {} new polynomials, {} weight spaces, {} new polynomials in weight (4, 4), {} Magma errors skipped", fields.len(), levels, polys, weight_dims, weight_polys, errors);
    assert!(fields.len() >= 6 && levels >= 200, "{} fields, {} levels", fields.len(), levels);
    assert!(polys >= 100 && weight_dims >= 50 && weight_polys >= 5);
}

/// A prime dividing the level is refused by all three functions, never
/// answered: Q(sqrt 5), level (2) P31, P = (2). There U_2 on the two old copies
/// of the form of level P31 (a_2 = -3, Dembele 2005, Example 3.4) has
/// polynomial x^2 + 3 x + 4, not (x + 3)^2, so dividing out powers would be
/// wrong (CITATIONS.md, correction 1); the cusp space shows it.
#[test]
fn primes_dividing_the_level_are_refused() {
    let f = QuadField::new(5).unwrap();
    let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
    let p2 = f.primes_above(2).unwrap()[0];
    let p31 = f.primes_above(31).unwrap()[0];
    let n = f.ideal_mul(&p2.ideal(), &p31.ideal()).unwrap();
    assert!(new_charpoly(&o, &n, &p2).unwrap_err().contains("must not divide the level"));
    let ns = Newspaces::new(&o, &n).unwrap();
    assert!(ns.new_charpoly(&vec![(p2, 1)]).unwrap_err().contains("not dividing the level"));
    assert!(ns.new_charpoly(&vec![(p31, 1)]).unwrap_err().contains("not dividing the level"));
    let wn = WeightNewspaces::new(&o, &n, Weight::new(2, 4).unwrap()).unwrap();
    assert!(wn.new_charpolys(&vec![(p2, 1)]).unwrap_err().contains("not dividing the level"));
    let b = |v: &[i64]| v.iter().map(|&x| BigInt::from(x)).collect::<Vec<_>>();
    let low = Newspaces::new(&o, &p31.ideal()).unwrap();
    assert_eq!(low.new_charpoly(&vec![(p2, 1)]).unwrap(), b(&[3, 1]));
    let mut u2 = ns.top().cusp_charpoly(&p2).unwrap();
    assert_eq!(u2.len(), 3 + ns.new_dimension().unwrap());
    // divide by the monic x^2 + 3 x + 4: no remainder
    while u2.len() > 2 {
        let c = u2.pop().unwrap();
        let k = u2.len() - 2;
        u2[k] -= &c * BigInt::from(4);
        u2[k + 1] -= &c * BigInt::from(3);
    }
    assert_eq!(u2, b(&[0, 0]));
}

/// The newspaces of an ideal of another field are refused.
#[test]
fn ideals_of_another_field_are_refused() {
    let f = QuadField::new(5).unwrap();
    let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
    let g = QuadField::new(13).unwrap();
    let p3 = g.primes_above(3).unwrap()[0];
    assert!(Newspaces::new(&o, &p3.ideal()).is_err());
    assert!(WeightNewspaces::new(&o, &p3.ideal(), Weight::new(2, 4).unwrap()).is_err());
    assert!(new_charpoly(&o, &f.unit_ideal(), &p3).is_err());
}

/// Weights other than (2, 2) at levels P Q against an answer that involves no
/// old forms: Magma's new subspace from the quaternion algebra ramified at P
/// and Q (Jacquet-Langlands; fixtures/magma-newspace-jl.m). Here S_k(P Q) has 4
/// copies of S_k(1) and 2 of each new subspace at P and at Q. In non-parallel
/// weight Magma's coefficients lie in a copy of F fixed only up to
/// conjugation, so each coefficient c is compared through Tr(c) and Tr(c^2),
/// which determine it up to conjugation.
#[test]
fn weight_new_subspaces_vs_ramified_algebras() {
    let mut orders: HashMap<i64, MaximalOrder> = HashMap::new();
    let mut sign: HashMap<i64, bool> = HashMap::new();
    let (mut spaces, mut polys, mut split) = (0, 0, 0);
    for l in include_str!("fixtures/magma-newspace-jl.txt").lines().filter(|l| !l.starts_with('#')) {
        let (kind, rest) = l.split_at(1);
        let p: Vec<&str> = rest.split('|').map(str::trim).collect();
        let d: i64 = p[0].parse().unwrap();
        let f = QuadField::new(d).unwrap();
        if kind == "F" {
            sign.insert(d, p[1] == "+");
            continue;
        }
        assert_eq!(kind, "J");
        let o = orders.entry(d).or_insert_with(|| MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap()).clone();
        let g = nums(p[1]);
        let level = f.ideal(&[QElt::new(g[0], g[1]), QElt::new(g[2], g[3])]).unwrap();
        let k = nums(p[2]);
        let (k1, k2) = if sign[&d] { (k[1] as u32, k[0] as u32) } else { (k[0] as u32, k[1] as u32) };
        let (cusp, new): (usize, usize) = (p[3].parse().unwrap(), p[4].parse().unwrap());
        let at = format!("d = {}, N = {:?}, k = {:?}", d, level.hnf(), k);
        let wn = WeightNewspaces::new(&o, &level, Weight::new(k1, k2).unwrap()).unwrap();
        assert_eq!(wn.top().dimension(), cusp, "{}", at);
        assert_eq!(wn.new_dimension().unwrap(), new, "{}", at);
        spaces += 1;
        split += (0 < new && new < cusp) as usize;
        if new == 0 {
            continue;
        }
        let pr = prime(&f, &nums(p[5]));
        let got: Vec<(BigInt, BigInt)> = wn.new_charpoly(&vec![(pr, 1)]).unwrap().iter().map(|c| (f.trace(c), f.trace(&f.mul(c, c)))).collect();
        let want: Vec<(BigInt, BigInt)> = p[6]
            .split(';')
            .map(|t| {
                let v: Vec<BigInt> = t.split_whitespace().map(|x| x.parse().unwrap()).collect();
                (v[0].clone(), v[1].clone())
            })
            .collect();
        assert_eq!(got, want, "{}", at);
        polys += 1;
    }
    assert_eq!((spaces, polys, split), (78, 76, 74));
}

/// Over Q(sqrt 5), in other weights, against the separate code for that field
/// (weightnew.rs, run as a black box), at every level of norm <= 81, levels
/// with squares and cubes of primes included. New dimensions, and the new
/// characteristic polynomial of T_P as the product of that code's
/// polynomials of a_P over its newform orbits.
#[test]
fn weight_new_subspaces_vs_the_sqrt5_code() {
    use sagebrush_hmf::field::{ideals_of_bounded_norm, primes_of_bounded_norm};
    use sagebrush_hmf::fpoly;
    let f = QuadField::new(5).unwrap();
    let o = MaximalOrder::new(&QuatAlg::unramified(f).unwrap()).unwrap();
    let (mut dims, mut polys, mut square) = (0, 0, 0);
    for n in ideals_of_bounded_norm(81) {
        let level = f.principal(&QElt::new(n.gen.a, n.gen.b)).unwrap();
        let p = primes_of_bounded_norm(11).into_iter().find(|p| !n.factors.iter().any(|(q, _)| q == p)).unwrap();
        let q = f.factor(&f.principal(&QElt::new(p.gen.a, p.gen.b)).unwrap()).unwrap()[0].0;
        for (k1, k2) in [(2, 4), (4, 2), (4, 4)] {
            let w = Weight::new(k1, k2).unwrap();
            let ours = WeightNewspaces::new(&o, &level, w).unwrap();
            let theirs = sagebrush_hmf::weightnew::WeightNewspaces::new(n.clone(), w).unwrap();
            let at = format!("N = {:?}, k = {:?}", level.hnf(), w.k);
            let d = theirs.new_dimension().unwrap();
            assert_eq!(ours.new_dimension().unwrap(), d, "{}", at);
            dims += 1;
            if d == 0 {
                continue;
            }
            let orbits = theirs.newform_orbits().unwrap();
            let mut want = vec![fpoly::FInt::one()];
            for cp in theirs.orbit_charpolys(&orbits, &[p.clone()]).unwrap() {
                want = fpoly::mul(&want, &cp[0]);
            }
            let want: Vec<QElt> = want.into_iter().map(|c| QElt { a: c.a, b: c.b }).collect();
            assert_eq!(ours.new_charpoly(&vec![(q, 1)]).unwrap(), want, "{}", at);
            polys += 1;
            square += n.factors.iter().any(|(_, e)| *e > 1) as usize;
        }
    }
    println!("{} dimensions, {} polynomials, {} of them at levels with a square", dims, polys, square);
    assert!(polys >= 40 && square >= 10);
}
