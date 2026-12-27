//! Every public function and every output part by itself, with each option that changes it: tests/parts.txt, computed with mpmath at
//! 110 digits (scripts/parts.py). A part much smaller than the other shows faults that the modulus hides (tests/values.rs).
use spf_expint::*;
use std::collections::BTreeSet;
const INF: f64 = f64::INFINITY;

fn call(f: &str, a: &[f64]) -> Vec<f64> {
    let z = |i: usize| C64::new(a[i], a[i + 1]);
    let c = |v: C64| vec![v.re, v.im];
    let two = |(v, w): (f64, f64)| vec![v, w];
    let four = |(v, w): (C64, C64)| vec![v.re, v.im, w.re, w.im];
    let n = a[0] as i64;
    match f {
        "e1" => vec![e1(a[0])],
        "e1_scaled" => vec![e1_scaled(a[0])],
        "ei" => vec![ei(a[0])],
        "ei_scaled" => vec![ei_scaled(a[0])],
        "si" => vec![si(a[0])],
        "ci" => vec![ci(a[0])],
        "ssi" => vec![ssi(a[0])],
        "shi" => vec![shi(a[0])],
        "chi" => vec![chi(a[0])],
        "li" => vec![li(a[0])],
        "sici" => two(sici(a[0])),
        "shichi" => two(shichi(a[0])),
        "en" => vec![en(n, a[1])],
        "en_scaled" => vec![en_scaled(n, a[1])],
        "ep" => vec![ep(a[0], a[1])],
        "ep_scaled" => vec![ep_scaled(a[0], a[1])],
        "e1_c" => c(e1_c(z(0))),
        "ei_c" => c(ei_c(z(0))),
        "si_c" => c(si_c(z(0))),
        "ci_c" => c(ci_c(z(0))),
        "ssi_c" => c(ssi_c(z(0))),
        "shi_c" => c(shi_c(z(0))),
        "chi_c" => c(chi_c(z(0))),
        "li_c" => c(li_c(z(0))),
        "sici_c" => four(sici_c(z(0))),
        "shichi_c" => four(shichi_c(z(0))),
        "ep_c" => c(ep_c(a[0], z(1))),
        "scipy::exp1" => vec![scipy::exp1(a[0])],
        "scipy::exp1_c" => c(scipy::exp1_c(z(0))),
        "scipy::expi" => vec![scipy::expi(a[0])],
        "scipy::expi_c" => c(scipy::expi_c(z(0))),
        "scipy::expn" => vec![scipy::expn(n, a[1])],
        "scipy::expn_f" => vec![scipy::expn_f(a[0], a[1])],
        "scipy::sici" => two(scipy::sici(a[0])),
        "scipy::sici_c" => four(scipy::sici_c(z(0))),
        "scipy::shichi" => two(scipy::shichi(a[0])),
        "scipy::shichi_c" => four(scipy::shichi_c(z(0))),
        "matlab::expint" => c(matlab::expint(z(0))),
        "matlab::expint_n" => c(matlab::expint_n(a[0], z(1))),
        "matlab::ei" => c(matlab::ei(z(0))),
        "matlab::sinint" => c(matlab::sinint(z(0))),
        "matlab::cosint" => c(matlab::cosint(z(0))),
        "matlab::sinhint" => c(matlab::sinhint(z(0))),
        "matlab::coshint" => c(matlab::coshint(z(0))),
        "matlab::ssinint" => c(matlab::ssinint(z(0))),
        "matlab::logint" => c(matlab::logint(z(0))),
        "r::expint_e1" => vec![r::expint_e1(a[0], a[1] != 0.0)],
        "r::expint_e2" => vec![r::expint_e2(a[0], a[1] != 0.0)],
        "r::expint_en" => vec![r::expint_en(a[0], a[1], a[2] != 0.0)],
        "r::expint_ei" => vec![r::expint_ei(a[0], a[1] != 0.0)],
        _ => panic!("{f}"),
    }
}
fn ulp(x: f64) -> f64 {
    let x = x.abs();
    x.next_up() - x
}
#[test]
fn every_part_of_every_function() {
    let bits = |s: &str| s.split_whitespace().map(|h| f64::from_bits(u64::from_str_radix(h, 16).unwrap())).collect::<Vec<f64>>();
    let (mut names, mut bad) = (BTreeSet::new(), vec![]);
    for l in include_str!("parts.txt").lines() {
        let mut w = l.split('|');
        let (f, a) = w.next().unwrap().split_once(' ').unwrap();
        let (a, v) = (bits(a), bits(w.next().unwrap()));
        let tol: f64 = w.next().unwrap().trim().parse().unwrap();
        let g = call(f, &a);
        assert_eq!(g.len(), v.len());
        for (i, (x, y)) in g.iter().zip(&v).enumerate() {
            if !(x == y || (x - y).abs() <= tol * ulp(*y)) {
                bad.push(format!("{f} {a:?}, value {i}: {x:e}, not {y:e}, {:.1} ulp", (x - y).abs() / ulp(*y)));
            }
        }
        names.insert(f);
    }
    assert!(bad.is_empty(), "{} wrong:\n{}", bad.len(), bad.join("\n"));
    assert_eq!(names.len(), 50);
}
/// Overflowed parts of ep_c where two terms nearly cancel: only the sign can be wrong (scripts/signs.py, 60 digits).
#[test]
fn signs_next_to_the_cut_far_out() {
    assert_eq!(ep_c(1000.6666469042088, C64::new(-1000.0, 0.0)).re, -INF);
    assert_eq!(ep_c(1000.6666469242089, C64::new(-1000.0, 0.0)).re, INF);
    assert_eq!(ep_c(5000.666662706074, C64::new(-5000.0, 0.0)).re, -INF);
    assert_eq!(ep_c(5000.666662726075, C64::new(-5000.0, 0.0)).re, INF);
    assert_eq!(ep_c(18000.5, C64::new(-20001.0, 1.7045634924068365e-44)).im, -INF);
    assert_eq!(ep_c(18000.5, C64::new(-20001.0, 1.8466104501074063e-44)).im, INF);
}
#[test]
fn the_type() {
    let v = C64::new(1.5, -2.5);
    assert_eq!((v.re, v.im, v.conj()), (1.5, -2.5, C64 { re: 1.5, im: 2.5 }));
    assert!(!v.is_nan() && C64::NAN.re.is_nan() && C64::NAN.im.is_nan());
    assert!(C64::new(f64::NAN, 0.0).is_nan() && C64::new(0.0, f64::NAN).is_nan());
    assert_eq!(P_MIN, -10000.0);
    assert!(ep(P_MIN, 5.0) > 0.0 && ep(P_MIN.next_down(), 5.0).is_nan() && ep_c(P_MIN.next_down(), v).is_nan());
}
