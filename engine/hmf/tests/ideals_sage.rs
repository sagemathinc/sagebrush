//! Ideal factorization, primes and totally positive generators against Sage
//! (black box): fixtures/sage-ideals.txt, 1015 random ideals over 11 real
//! quadratic fields (d = 2, 3, 5, 6, 7, 10, 15, 79, 106, 229, 10001), made by
//! fixtures/sage-ideals.sage. For each: the factorization (the same prime
//! ideals with the same exponents, each prime as found by primes_above) and
//! the totally positive generator of least trace, or none.

use sagebrush_bigint::BigInt;
use sagebrush_hmf::rqf::{QElt, QuadField};
use std::collections::HashMap;

#[test]
fn factorizations_and_generators_vs_sage() {
    let mut groups = HashMap::new();
    let (mut ideals, mut with_gen) = (0, 0);
    for l in include_str!("fixtures/sage-ideals.txt").lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
        let p: Vec<&str> = l.split('|').map(str::trim).collect();
        let d: i64 = p[0].parse().unwrap();
        let f = QuadField::new(d).unwrap();
        let big = |t: &str| t.parse::<BigInt>().unwrap();
        let g: Vec<BigInt> = p[1].split(|c: char| c == ' ' || c == ';').filter(|t| !t.is_empty()).map(big).collect();
        let gens: Vec<QElt> = [QElt { a: g[0].clone(), b: g[1].clone() }, QElt { a: g[2].clone(), b: g[3].clone() }].into_iter().filter(|x| !x.is_zero()).collect();
        let i = f.ideal(&gens).unwrap();
        let at = format!("d = {}, I = {:?}", d, i.hnf());
        // Sage's factorization, each prime located among primes_above
        let mut want = vec![];
        for t in p[2].split(';').map(str::trim).filter(|t| !t.is_empty()) {
            let v: Vec<i64> = t.split_whitespace().map(|x| x.parse().unwrap()).collect();
            let pr = f.primes_above(v[0]).unwrap().into_iter().find(|pr| f.contains(&pr.ideal(), &QElt::new(v[1], v[2])).unwrap()).expect("Sage's prime is among primes_above");
            want.push((pr.ideal().hnf(), v[3] as u32));
        }
        let mut got: Vec<_> = f.factor(&i).unwrap().into_iter().map(|(pr, e)| (pr.ideal().hnf(), e)).collect();
        want.sort();
        got.sort();
        assert_eq!(got, want, "{}", at);
        let cg = groups.entry(d).or_insert_with(|| f.class_group());
        let tpg = cg.totally_positive_generator(&i).unwrap();
        if p[3] == "none" {
            assert!(tpg.is_none(), "{}", at);
        } else {
            let v: Vec<BigInt> = p[3].split_whitespace().map(big).collect();
            let want = QElt { a: v[0].clone(), b: v[1].clone() };
            let got = tpg.expect("Sage found a totally positive generator");
            // the least trace is what is specified; Sage's tie-break is the
            // least (a, b), as ours
            assert_eq!(f.trace(&got), f.trace(&want), "{}", at);
            assert_eq!(got, want, "{}", at);
            with_gen += 1;
        }
        ideals += 1;
    }
    println!("{} ideals, {} with a totally positive generator", ideals, with_gen);
    assert!(ideals >= 1000);
}
