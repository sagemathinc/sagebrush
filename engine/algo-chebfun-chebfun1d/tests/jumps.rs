//! A zero that one piece has only at a breakpoint where the series jumps: p(e) is the value on the right, so on the left it is no root.
use sagebrush_chebfun1d::*;

const GO: Cancel = &|| false;

fn made(f: impl Fn(f64) -> f64, a: f64, b: f64, e: f64) -> Cheb<f64> {
    let opts = Options { breakpoints: vec![e], ..Options::default() };
    let mut call = |x: &[f64], y: &mut [f64]| {
        for (x, y) in x.iter().zip(y) {
            *y = f(*x);
        }
    };
    match build(&mut call, a, b, &opts, GO).unwrap() {
        Outcome::Resolved(p) => p,
        Outcome::Unresolved(_) => panic!("not resolved"),
    }
}

const ZERO: [(&str, fn(f64) -> f64); 9] = [
    ("x", |x| x),
    ("-x", |x| -x),
    ("x^2", |x| x * x),
    ("x^3", |x| x * x * x),
    ("x^4", |x| x * x * x * x),
    ("sin", f64::sin),
    ("1-cos", |x| 1.0 - x.cos()),
    ("expm1", f64::exp_m1),
    ("1e-9 x", |x| 1e-9 * x),
];

#[test]
fn zero_at_a_jump_belongs_to_the_right() {
    let mut bad = Vec::new();
    for (a, e, b) in [(-1.0, 0.0, 1.0), (-1.0, 0.0, 2.0), (10.0, 10.5, 11.0), (0.1, 0.4, 0.7), (-2.0, 1.0, 1.5)] {
        for (name, g) in ZERO {
            for other in [1.0, -1.0, 1e-6] {
                let left = made(|x| if x < e { g(x - e) } else { other }, a, b, e).roots(GO).unwrap();
                if !left.is_empty() {
                    bad.push(format!("left {name} {other} at {e}: {left:?}"));
                }
                let right = made(|x| if x < e { other } else { g(x - e) }, a, b, e).roots(GO).unwrap();
                if right.len() != 1 || (right[0].x - e).abs() > 1e-3 {
                    bad.push(format!("right {name} {other} at {e}: {right:?}"));
                }
            }
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// Others stay: a zero further off, a stretch of zeros, and one that both sides have.
#[test]
fn other_zeros_beside_a_breakpoint_stay() {
    for (d, n) in [(1e-3, 1), (1e-6, 1), (1e-9, 1), (1e-3, 2), (1e-6, 2), (1e-4, 3)] {
        let r = made(|x| if x < 0.0 { (x + d).powi(n) } else { 1.0 }, -1.0, 1.0, 0.0).roots(GO).unwrap();
        assert!(r.len() == 1 && (r[0].x + d).abs() < 1e-4 * d.max(1e-9) + 1e-11 && r[0].count == n as usize, "{d} {n}: {r:?}");
    }
    let r = made(|x| if x < 0.0 { 0.0 } else { 1.0 }, -1.0, 1.0, 0.0).roots(GO).unwrap();
    assert!(r.len() == 1 && r[0].flat && r[0].lo == -1.0 && r[0].hi == 0.0, "{r:?}");
    for f in [f64::sin, f64::abs, |x: f64| x * x] {
        let r = made(f, -1.0, 1.0, 0.0).roots(GO).unwrap();
        assert!(r.len() == 1 && r[0].x.abs() < 1e-7, "{r:?}");
    }
}

#[test]
fn complex_zero_at_a_jump() {
    let opts = Options { breakpoints: vec![0.0], ..Options::default() };
    for (left, right, n) in [(C64::new(1.0, 2.0), None, 1), (C64::new(1.0, 0.0), None, 1), (C64::new(1.0, 2.0), Some(C64::new(0.0, 1.0)), 0)] {
        let mut call = |x: &[f64], y: &mut [C64]| {
            for (&x, y) in x.iter().zip(y) {
                *y = match right {
                    Some(c) if x >= 0.0 => c,
                    _ => C64::new(left.re * x, left.im * x),
                };
            }
        };
        let Outcome::Resolved(p): Outcome<C64> = build(&mut call, -1.0, 1.0, &opts, GO).unwrap() else { panic!("not resolved") };
        assert_eq!(p.roots(GO).unwrap().len(), n);
    }
}
