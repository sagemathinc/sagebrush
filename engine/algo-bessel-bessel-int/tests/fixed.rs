//! Every public function against fixed numbers (tests/fixed.txt, made by tools/gen_fixed.py: mpmath at 50 digits, each value by two
//! unlike methods, its Bessel functions and quadrature of the integrals DLMF 10.9.6-7, 10.32.4, 10.32.9), with and without the scale,
//! both signs of the order and, where defined, of the argument; both parts of the complex ones.
use spf_bessel_int::{self as b, matlab, r, scipy, Status, Value};
use std::collections::BTreeSet;

/// Within a unit in the last place of the rounded reference; no point is next to a zero
fn close(v: f64, w: f64, l: &str) {
    if w == 0.0 {
        assert!(v == 0.0 && v.is_sign_positive(), "{l}: {v:e}");
        return;
    }
    let ulp = f64::from_bits(w.abs().to_bits() + 1) - w.abs();
    assert!((v - w).abs() <= ulp, "{l}: {v:e}");
}
type Core = fn(f64, f64) -> Value;
type Two = fn(f64, f64) -> f64;
const CORE: [(&str, Core); 6] = [("j", b::j), ("y", b::y), ("i", b::i), ("k", b::k), ("i_scaled", b::i_scaled), ("k_scaled", b::k_scaled)];
const SCIPY: [(&str, Two); 9] =
    [("jv", scipy::jv), ("jn", scipy::jn), ("jve", scipy::jve), ("yv", scipy::yv), ("yve", scipy::yve), ("iv", scipy::iv), ("ive", scipy::ive), ("kv", scipy::kv), ("kve", scipy::kve)];
const INTEGER: [(&str, fn(i64, f64) -> f64); 2] = [("yn", scipy::yn), ("kn", scipy::kn)];
const FIXED: [(&str, fn(f64) -> f64); 12] = [
    ("j0", scipy::j0), ("j1", scipy::j1), ("y0", scipy::y0), ("y1", scipy::y1), ("i0", scipy::i0), ("i1", scipy::i1),
    ("k0", scipy::k0), ("k1", scipy::k1), ("i0e", scipy::i0e), ("i1e", scipy::i1e), ("k0e", scipy::k0e), ("k1e", scipy::k1e),
];
const R1: [(&str, Two); 2] = [("bessel_j", r::bessel_j), ("bessel_y", r::bessel_y)];
const R2: [(&str, fn(f64, f64, bool) -> f64); 2] = [("bessel_i", r::bessel_i), ("bessel_k", r::bessel_k)];
type Mat = fn(f64, f64, bool) -> matlab::Complex;
const MATLAB: [(&str, Mat); 4] = [("besselj", matlab::besselj), ("bessely", matlab::bessely), ("besseli", matlab::besseli), ("besselk", matlab::besselk)];

fn find<F: Copy>(t: &[(&str, F)], name: &str) -> Option<F> {
    t.iter().find(|p| p.0 == name).map(|p| p.1)
}
#[test]
fn every_public_function() {
    let mut seen = BTreeSet::new();
    for l in include_str!("fixed.txt").lines() {
        let t: Vec<&str> = l.split_whitespace().collect();
        let g = |i: usize| t[i].parse::<f64>().unwrap();
        let (nu, x, on, want) = (g(1), g(2), t[3] == "1", g(4));
        seen.insert((t[0], t[3], x < 0.0));
        let (module, name) = t[0].split_once("::").unwrap_or(("", t[0]));
        let v = match module {
            "" => {
                let v = find(&CORE, name).unwrap()(nu, x);
                assert_eq!(v.status, Status::Ok, "{l}");
                v.value
            }
            "scipy" => {
                if let Some(f) = find(&SCIPY, name) {
                    f(nu, x)
                } else if let Some(f) = find(&INTEGER, name) {
                    f(nu as i64, x)
                } else {
                    find(&FIXED, name).unwrap()(x)
                }
            }
            // (R's functions take the argument first)
            "r" => match find(&R1, name) {
                Some(f) => f(x, nu),
                _ => find(&R2, name).unwrap()(x, nu, on),
            },
            _ => {
                let v = find(&MATLAB, name).unwrap()(nu, x, on);
                close(v.im, g(5), l);
                v.re
            }
        };
        close(v, want, l);
    }
    // each function is there, with each value of its option, and those defined at x < 0 on both sides
    let has = |n: String, o: &str, neg: bool| assert!(seen.contains(&(n.as_str(), o, neg)), "{n} {o} {neg}");
    CORE.iter().for_each(|f| has(f.0.into(), "-", false));
    let names = SCIPY.iter().map(|f| f.0).chain(INTEGER.iter().map(|f| f.0)).chain(FIXED.iter().map(|f| f.0));
    names.for_each(|n| has(format!("scipy::{n}"), "-", false));
    R1.iter().for_each(|f| has(format!("r::{}", f.0), "-", false));
    for o in ["0", "1"] {
        R2.iter().for_each(|f| has(format!("r::{}", f.0), o, false));
        for (f, neg) in MATLAB.iter().flat_map(|f| [(f.0, false), (f.0, true)]) {
            has(format!("matlab::{f}"), o, neg);
        }
    }
}
/// The status beside a value that is finite but not a normal double, an infinity or a 0 (mpmath: K_0(710) = 2.1051e-310,
/// J_40(1e-7) = 1.1e-340, Y_40(1e-7) = -7.1e337, I_0(714) = 1.82e308)
#[test]
fn status_beside_the_value() {
    let is = |v: Value, w: f64, s: Status| assert!(v.value == w && v.status == s, "{v:?}, not {w:e} {s:?}");
    is(b::k(0.0, 710.0), 2.1050974555688514e-310, Status::Underflow);
    is(b::k(2.5, 710.0), 2.1143767163441675e-310, Status::Underflow);
    is(b::i_scaled(40.0, 1e-7), 0.0, Status::Underflow);
    is(b::j(40.0, 1e-7), 0.0, Status::Underflow);
    is(b::y(40.0, 1e-7), f64::NEG_INFINITY, Status::Overflow);
    is(b::i(0.0, 714.0), f64::INFINITY, Status::Overflow);
    is(b::k_scaled(40.0, 1e-7), f64::INFINITY, Status::Overflow);
    is(b::y(0.0, 0.0), f64::NEG_INFINITY, Status::Pole);
    for (v, s) in [(b::y(1.0, -1.0), Status::Domain), (b::k_scaled(f64::NAN, 1.0), Status::Nan), (b::j(1e300, 1.5e300), Status::NoPrecision)] {
        assert!(v.value.is_nan() && v.status == s, "{v:?}");
    }
}
