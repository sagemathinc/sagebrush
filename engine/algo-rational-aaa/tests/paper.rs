//! The examples of Nakatsukasa, Sete and Trefethen, with the numbers printed there.
mod common;
use aaa::{Options, Scalar, C64};
use common::*;
use std::f64::consts::PI;

#[test]
fn tan_on_a_spiral() {
    let z: Vec<C64> = (0..1000).map(|i| i as f64 / 999.0).map(|t| polar((t - 0.5).exp(), 15.0 * PI * t)).collect();
    let f: Vec<C64> = z.iter().map(|z| ctan(z.scale(PI / 2.0))).collect();
    let (fit, p, q) = everything(&z, &f, Options::default(), "tan");
    assert!(fit.converged);
    // section 4: the errors of the 12 steps
    let want = [2.49e1, 4.28e1, 1.71e1, 8.65e-2, 1.27e-2, 9.91e-4, 5.87e-5, 1.29e-6, 3.57e-8, 6.37e-10, 1.67e-11];
    assert_eq!(fit.errors.len(), 12);
    for (e, w) in fit.errors.iter().zip(want) {
        assert!((e / w - 1.0).abs() < 0.006, "{e} {w}");
    }
    let near = |list: Vec<C64>, x: f64| list.iter().map(|p| (*p - C64::new(x, 0.0)).abs()).fold(f64::INFINITY, f64::min);
    let poles: Vec<C64> = p.list.iter().map(|p| p.value).collect();
    let zeros: Vec<C64> = q.list.iter().map(|p| p.value).collect();
    for (x, e) in [(1.0, 1e-13), (-1.0, 1e-13), (3.0, 1e-6), (-3.0, 1e-6), (5.0, 1e-2), (-5.0, 1e-2)] {
        assert!(near(poles.clone(), x) < e, "{x}");
    }
    for (x, e) in [(0.0, 1e-12), (2.0, 1e-9), (-2.0, 1e-9), (4.0, 1e-3), (-4.0, 1e-3)] {
        assert!(near(zeros.clone(), x) < e, "{x}");
    }
    // tan(pi z / 2) has the residue -2 / pi at every pole
    for l in p.list.iter().filter(|p| (p.value.abs() - 1.0).abs() < 1e-3) {
        assert!((l.residue - C64::new(-2.0 / PI, 0.0)).abs() < 1e-11, "{:?}", l.residue);
    }
}

#[test]
fn exp_and_log_on_the_circle() {
    let z = circle(1000);
    let f: Vec<C64> = z.iter().map(|z| cexp(*z)).collect();
    let (fit, ..) = everything(&z, &f, Options::default(), "exp");
    assert!(fit.converged && fit.support.len() <= 8);
    let z = circle(256);
    let f: Vec<C64> = z.iter().map(|z| clog(C64::new(1.1, 0.0) - *z)).collect();
    let (fit, p, _) = everything(&z, &f, Options::default(), "log");
    assert!(fit.converged && fit.support.len() <= 17);
    // section 6.2: the poles line up along the branch cut [1.1, infinity)
    assert!(p.list.iter().all(|p| p.value.re > 1.1 && p.value.im.abs() < 0.05 * p.value.re), "{p:?}");
}

#[test]
fn modulus_and_gamma() {
    let x = line(-1.0, 1.0, 2001);
    let f: Vec<f64> = x.iter().map(|x| x.abs()).collect();
    let (fit, p, _) = everything(&x, &f, Options { mmax: 12, ..Options::default() }, "|x|");
    assert!(!fit.converged && fit.max_error < 3e-3 && fit.max_error > 1e-3);
    assert_eq!(fit.support.len(), 12);
    assert_eq!(p.list.len() + p.at_infinity, 11);
    // gamma on [-1.5, 1.5] through the recurrence, poles at 0, -1, -2 with residues 1, -1, 1/2
    let x = line(-1.5, 1.5, 100);
    let f: Vec<f64> = x.iter().map(|&x| gamma(x)).collect();
    let (fit, p, _) = everything(&x, &f, Options::default(), "gamma");
    assert!(fit.converged);
    for (at, res, e) in [(0.0, 1.0, 1e-12), (-1.0, -1.0, 1e-12), (-2.0, 0.5, 1e-5)] {
        let l = p.list.iter().min_by(|a, b| (a.value.re - at).abs().total_cmp(&(b.value.re - at).abs())).unwrap();
        assert!((l.value - C64::new(at, 0.0)).abs() < e && (l.residue - C64::new(res, 0.0)).abs() < 10.0 * e, "{l:?}");
    }
}

/// Gamma(x) = Gamma(x + 25) / (x (x + 1) .. (x + 24)), Stirling's series for the first.
fn gamma(x: f64) -> f64 {
    let y = x + 25.0;
    let s = 1.0 / (12.0 * y) - 1.0 / (360.0 * y.powi(3)) + 1.0 / (1260.0 * y.powi(5)) - 1.0 / (1680.0 * y.powi(7));
    let mut g = ((y - 0.5) * y.ln() - y + 0.5 * (2.0 * PI).ln() + s).exp();
    for i in (0..25).rev() {
        g /= x + i as f64;
    }
    g
}

#[test]
fn doublets_are_removed() {
    // section 5: log(2 + z^4) / (1 - 16 z^4), tolerance 0
    let z = circle(500);
    let f: Vec<C64> = z.iter().map(|&z| (z * z, z)).map(|(s, _)| s * s).map(|t| clog(C64::new(2.0, 0.0) + t).div(C64::new(1.0, 0.0) - t.scale(16.0))).collect();
    let o = Options { tol: 0.0, mmax: 50, clean_up: None };
    let dirty = checked(&z, &f, o, "doublets");
    let small = |r: &aaa::Rational<C64>| r.poles(&aaa::never).unwrap().list.iter().filter(|p| p.residue.abs() < 1e-14).count();
    assert!(small(&dirty.r) > 5);
    let clean = checked(&z, &f, Options { clean_up: Some(1e-13), ..o }, "cleaned");
    assert!(matches!(clean.clean_up, aaa::CleanUp::Removed(n) if n > 5), "{:?}", clean.clean_up);
    assert!(small(&clean.r) < small(&dirty.r) / 4, "{} {}", small(&clean.r), small(&dirty.r));
    assert!(clean.relative_error < 1e-12);
    let (p, _) = checked_roots(&clean.r, "cleaned");
    // f's poles are the fourth roots of 1/16
    for x in [C64::new(0.5, 0.0), C64::new(-0.5, 0.0), C64::new(0.0, 0.5), C64::new(0.0, -0.5)] {
        assert!(p.list.iter().any(|p| (p.value - x).abs() < 1e-11), "{x:?}");
    }
}
