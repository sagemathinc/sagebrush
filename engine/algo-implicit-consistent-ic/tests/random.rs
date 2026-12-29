//! Random problems against the independent certificate and a second method.
mod common;
use common::Rng;
use consistent_ic_check::{min_norm_step, verify, Claim};
use implicit_consistent_ic::*;
use std::convert::Infallible;

fn mat(r: &mut Rng, n: usize) -> Vec<Vec<f64>> {
    (0..n).map(|_| (0..n).map(|_| r.s(1.0)).collect()).collect()
}
fn mul(a: &[Vec<f64>], x: &[f64]) -> Vec<f64> {
    a.iter().map(|r| r.iter().zip(x).map(|(p, q)| p * q).sum()).collect()
}

/// A y' + B y = b, any mask with at most n kept: one step, the weighted
/// least-norm one.
#[test]
fn linear_is_one_least_norm_step() {
    let mut r = Rng(0x9E3779B97F4A7C15);
    let mut worst = 0.0f64;
    for case in 0..400 {
        let n = 1 + r.below(12);
        let (a, b) = (mat(&mut r, n), mat(&mut r, n));
        let c: Vec<f64> = (0..n).map(|_| r.s(3.0)).collect();
        let z0: Vec<f64> = (0..2 * n).map(|_| r.s(4.0)).collect();
        let mut keep = vec![false; 2 * n];
        for _ in 0..r.below(n) {
            keep[r.below(2 * n)] = true;
        }
        let f = |_: f64, y: &[f64], p: &[f64]| -> Vec<f64> { mul(&a, p).iter().zip(mul(&b, y)).zip(&c).map(|((u, v), w)| u + v - w).collect() };
        let user = case % 2 == 0;
        let j = &mut |_: f64, _: &[f64], _: &[f64], fy: &mut [f64], fp: &mut [f64]| -> Result<Filled, Infallible> {
            fy.copy_from_slice(&b.concat());
            fp.copy_from_slice(&a.concat());
            Ok(Filled::Both)
        };
        let o = Options { max_iter: 1, rtol: 1e-9, atol: Atol::Scalar(1e-9), ..Options::default() };
        let s = consistent(|t, y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> { out.copy_from_slice(&f(t, y, p)); Ok(()) }, if user { Some(j) } else { None }, 0.0, &z0[..n], &keep[..n], &z0[n..], &keep[n..], &o).unwrap();
        let w: Vec<f64> = z0.iter().zip(&keep).map(|(x, k)| if *k { 0.0 } else { x.abs().max(1.0) }).collect();
        let jac: Vec<Vec<f64>> = (0..n).map(|i| [&b[i][..], &a[i][..]].concat()).collect();
        let d = min_norm_step(&jac, &w, &f(0.0, &z0[..n], &z0[n..])).unwrap();
        let z = [&s.y[..], &s.yp[..]].concat();
        let size = d.iter().fold(1.0f64, |m, x| m.max(x.abs()));
        for k in 0..2 * n {
            let e = (z[k] - z0[k] - d[k]).abs() / size;
            worst = worst.max(e);
        }
        verify(&mut |t, y, p| f(t, y, p), &Claim { t0: 0.0, guess: (&z0[..n], &z0[n..]), keep: (&keep[..n], &keep[n..]), rtol: 1e-9, atol: &vec![1e-9; n], result: (&s.y, &s.yp) }).unwrap();
        assert_eq!(s.iterations, 1);
    }
    println!("largest difference of steps {worst:e}");
    assert!(worst < 1e-6);
}

/// Nonlinear index-1 systems with a known consistent point; the guess is
/// that point with the free components disturbed.
#[test]
fn nonlinear() {
    let mut r = Rng(77);
    let (mut ok, mut its) = (0, 0);
    for case in 0..600 {
        let n = 1 + r.below(8);
        let na = r.below(n);
        let (a, b, g) = (mat(&mut r, n), mat(&mut r, n), mat(&mut r, n));
        let row = |i: usize| 10f64.powi((i as i32 * 3 + case) % 9 - 4);
        let y: Vec<f64> = (0..n).map(|_| r.s(2.0)).collect();
        let p: Vec<f64> = (0..n).map(|_| r.s(2.0)).collect();
        let raw = |y: &[f64], p: &[f64]| -> Vec<f64> {
            let (u, v) = (mul(&a, p), mul(&b, y));
            (0..n).map(|i| {
                let nl: f64 = (0..n).map(|k| g[i][k] * (y[k] * y[(k + 1) % n] + if i >= na { p[k].powi(3) } else { y[k].sin() })).sum();
                row(i) * (v[i] + 3.0 * y[i] + 0.3 * nl + if i >= na { u[i] + 3.0 * p[i] } else { 0.0 })
            }).collect()
        };
        let c = raw(&y, &p);
        let f = |_: f64, y: &[f64], p: &[f64]| -> Vec<f64> { raw(y, p).iter().zip(&c).map(|(u, v)| u - v).collect() };
        // keep the last n - na of y (or none)
        let keep: Vec<bool> = (0..n).map(|i| i >= na && case % 3 != 0).collect();
        let g0: Vec<f64> = (0..n).map(|i| if keep[i] { y[i] } else { y[i] + r.s(0.5) }).collect();
        let p0: Vec<f64> = p.iter().map(|x| x + r.s(0.5)).collect();
        let atol: Vec<f64> = (0..n).map(|i| 10f64.powi(-6 - (i % 4) as i32)).collect();
        let o = Options { rtol: 1e-6, atol: Atol::Vector(atol.clone()), ..Options::default() };
        match consistent(|t, y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> { out.copy_from_slice(&f(t, y, p)); Ok(()) }, None, 0.0, &g0, &keep, &p0, &[], &o) {
            Ok(s) => {
                let none = vec![false; n];
                let q = verify(&mut |t, y, p| f(t, y, p), &Claim { t0: 0.0, guess: (&g0, &p0), keep: (&keep, &none), rtol: 1e-6, atol: &atol, result: (&s.y, &s.yp) }).unwrap();
                assert!(q <= 1.01);
                ok += 1;
                its += s.iterations;
            }
            Err(Error::NotConverged(_, b)) => assert!(b.ratio > 1.0),
            Err(e) => panic!("{e:?}"),
        }
    }
    println!("{ok} of 600 solved, {:.2} steps on average", its as f64 / ok as f64);
    assert!(ok >= 560);
}

/// A larger system, and rank deficiency found among scaled rows.
#[test]
fn larger_and_deficient() {
    let mut r = Rng(5);
    let n = 120;
    let (a, b) = (mat(&mut r, n), mat(&mut r, n));
    // the last row of (A, B) is a combination of two others: consistent, then not
    for shift in [0.0, 1.0] {
        let f = |y: &[f64], p: &[f64]| -> Vec<f64> {
            let mut v: Vec<f64> = mul(&a, p).iter().zip(mul(&b, y)).map(|(u, w)| u + w - 1.0).collect();
            v[n - 1] = 1e5 * (v[0] - 2.0 * v[1] + shift);
            v
        };
        let s = consistent(|_, y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> { out.copy_from_slice(&f(y, p)); Ok(()) }, None, 0.0, &vec![0.5; n], &[], &vec![0.0; n], &[], &Options::default());
        match s {
            Ok(s) => assert!(shift == 0.0 && s.rank == n - 1 && s.resnorm < 1e-6),
            Err(Error::NotConverged(why, s)) => assert!(shift == 1.0 && why == Reason::Singular && s.rank == n - 1, "{why:?} {}", s.rank),
            Err(e) => panic!("{e:?}"),
        }
    }
}

/// Extreme values, wrong Jacobians, F that is NaN in places: never a panic,
/// and Ok only with a point that passes and keeps what was to be kept.
/// (packcheck's fuzz can't make the closures, so this stands in for it.)
#[test]
fn hostile_values() {
    let mut r = Rng(4242);
    let odd = [0.0, -0.0, 1.0, -1.0, 1e-320, 1e-300, 1e300, -1e308, f64::MAX, f64::MIN_POSITIVE, 1e16, 1e-9, f64::NAN, f64::INFINITY];
    let (mut ok, mut err) = (0, 0);
    for case in 0..60_000 {
        let n = 1 + r.below(4);
        let few = case % 3 != 0;
        let mut v = |k: usize| -> Vec<f64> { (0..k).map(|_| if few && r.below(12) != 0 { r.s(3.0) } else { odd[r.below(odd.len())] }).collect() };
        let (y, p, m, j) = (v(n), v(n), v(3 * n * n), v(2 * n * n));
        let tol = v(2 + n);
        let keep: Vec<bool> = (0..2 * n).map(|_| r.below(3) == 0).collect();
        let kind = r.below(4);
        let f = |y: &[f64], p: &[f64], out: &mut [f64]| -> Result<(), Infallible> {
            for i in 0..n {
                out[i] = (0..n).map(|k| m[i * n + k] * y[k] + m[(n + i) * n + k] * p[k] + m[(2 * n + i) * n + k] * match kind { 0 => 1.0, 1 => y[k] * y[k], 2 => p[k].sqrt(), _ => y[k].exp() }).sum();
            }
            Ok(())
        };
        let o = Options { rtol: tol[0].abs(), atol: if case % 2 == 0 { Atol::Scalar(tol[1].abs()) } else { Atol::Vector(tol[2..].iter().map(|x| x.abs()).collect()) }, max_iter: 20, ..Options::default() };
        let jf = &mut |_: f64, _: &[f64], _: &[f64], a: &mut [f64], b: &mut [f64]| -> Result<Filled, Infallible> { a.copy_from_slice(&j[..n * n]); b.copy_from_slice(&j[n * n..]); Ok([Filled::Both, Filled::Fy, Filled::Fyp][case % 3]) };
        match consistent(|_, y: &[f64], p: &[f64], out: &mut [f64]| f(y, p, out), if case % 5 == 0 { Some(jf) } else { None }, 0.0, &y, &keep[..n], &p, &keep[n..], &o) {
            Ok(s) => {
                ok += 1;
                let (z, z0) = ([&s.y[..], &s.yp[..]].concat(), [&y[..], &p[..]].concat());
                let mut out = vec![0.0; n];
                f(&s.y, &s.yp, &mut out).unwrap();
                assert_eq!(out, s.residual);
                assert!(s.ratio <= 1.0 && (0..n).all(|i| out[i].abs() <= s.scale[i] && s.scale[i].is_finite()), "case {case} {s:?}");
                assert!((0..2 * n).all(|i| z[i].is_finite() && (!keep[i] || z[i].to_bits() == z0[i].to_bits())));
            }
            Err(Error::NotConverged(_, b)) => {
                err += 1;
                assert!(b.ratio > 1.0, "case {case} {b:?}");
            }
            Err(_) => err += 1,
        }
        let alg = &keep[..n];
        if let Ok(s) = semi_explicit(|_, y: &[f64], out: &mut [f64]| f(y, &p, out), None, 0.0, &y, alg, &o) {
            assert!(s.ratio <= 1.0 && (0..n).all(|i| s.yp[i].is_finite() && (alg[i] || s.y[i].to_bits() == y[i].to_bits())));
        }
    }
    println!("{ok} solved, {err} errors");
    assert!(ok > 5000);
}
