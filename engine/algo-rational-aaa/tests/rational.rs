//! Data from rational functions of low degree: the poles, residues and zeros are known, and there may be no others.
mod common;
use aaa::{aaa, never, CleanUp, Options, Rational, Scalar, C64};
use common::*;

fn c(re: f64, im: f64) -> C64 {
    C64::new(re, im)
}

/// f = k prod (z - q) / prod (z - p)
fn sample<T: Scalar>(z: &[T], k: T, q: &[T], p: &[T]) -> Vec<T> {
    z.iter()
        .map(|z| {
            let mut v = k;
            for i in 0..q.len().max(p.len()) {
                if i < q.len() {
                    v = v * (*z - q[i]);
                }
                if i < p.len() {
                    v = v.div(*z - p[i]);
                }
            }
            v
        })
        .collect()
}

/// distance from the nearest pole or zero found, for each one expected; and nothing else found
fn matches(found: &[C64], want: &[C64], eps: f64, tag: &str) {
    assert_eq!(found.len(), want.len(), "{tag}: {found:?}");
    for w in want {
        let d = found.iter().map(|f| (*f - *w).abs()).fold(f64::INFINITY, f64::min);
        assert!(d <= eps * (1.0 + w.abs()), "{tag}: {w:?} missed by {d:e}");
    }
}

#[test]
fn type_3_3() {
    let x = line(-1.0, 1.0, 100);
    let (q, p) = ([0.25, -3.0, 2.0], [1.5, -2.0, 4.0]);
    let f = sample(&x, 2.0, &q, &p);
    let (fit, pl, zl) = everything(&x, &f, Options::default(), "3,3");
    assert_eq!(fit.support.len(), 4);
    assert!(fit.converged && fit.clean_up == CleanUp::Clean);
    matches(&pl.list.iter().map(|p| p.value).collect::<Vec<_>>(), &p.map(|p| c(p, 0.0)), 1e-10, "poles");
    matches(&zl.list.iter().map(|p| p.value).collect::<Vec<_>>(), &q.map(|p| c(p, 0.0)), 1e-10, "zeros");
    for l in &pl.list {
        let i = (0..3).min_by(|&a, &b| (l.value.re - p[a]).abs().total_cmp(&(l.value.re - p[b]).abs())).unwrap();
        let mut res = 2.0;
        for j in 0..3 {
            res *= p[i] - q[j];
            if j != i {
                res /= p[i] - p[j];
            }
        }
        assert!((l.residue - c(res, 0.0)).abs() < 1e-9 * res.abs(), "{l:?} {res}");
        assert!(l.isolated && l.radius < 1e-9);
    }
    assert!((fit.r.at_infinity().value - 2.0).abs() < 1e-11);
}

#[test]
fn random_types_real_and_complex() {
    let mut g = Rng(1);
    for it in 0..400 {
        let d = 1 + g.below(5);
        let m = 2 * d + 2 + g.below(100);
        // poles and zeros at least 0.3 from each other and the poles 0.2 from the samples: well conditioned
        let mut pts: Vec<C64> = Vec::new();
        let real = it % 2 == 0;
        while pts.len() < 2 * d {
            let x = if real { c(1.3 * g.sym().signum() * (1.0 + 2.0 * g.unit()), 0.0) } else { polar(1.3 + 2.0 * g.unit(), 6.3 * g.unit()) };
            if pts.iter().all(|p| (*p - x).abs() > 0.3) {
                pts.push(x);
            } else if real && g.below(50) == 0 {
                pts.clear();
            }
        }
        let (p, q) = pts.split_at(d);
        let tag = format!("random {it} type {d}");
        // (some data don't determine the poles well: the disc says how well)
        if real {
            let x: Vec<f64> = (0..m).map(|_| g.sym()).collect();
            let re = |v: &[C64]| v.iter().map(|x| x.re).collect::<Vec<f64>>();
            let f = sample(&x, 1.7, &re(q), &re(p));
            let (fit, pl, zl) = everything(&x, &f, Options::default(), &tag);
            assert!(fit.converged && fit.support.len() <= d + 1, "{tag} {}", fit.support.len());
            if fit.support.len() == d + 1 && d <= 3 {
                matches(&pl.list.iter().map(|p| p.value).collect::<Vec<_>>(), p, 1e-4, &tag);
                matches(&zl.list.iter().map(|p| p.value).collect::<Vec<_>>(), q, 1e-4, &tag);
            }
        } else {
            let z: Vec<C64> = (0..m).map(|_| polar(g.unit().sqrt(), 6.3 * g.unit())).collect();
            let f = sample(&z, c(0.3, -1.1), q, p);
            let (fit, pl, zl) = everything(&z, &f, Options::default(), &tag);
            assert!(fit.converged && fit.support.len() <= d + 1, "{tag} {}", fit.support.len());
            if fit.support.len() == d + 1 && d <= 3 {
                matches(&pl.list.iter().map(|p| p.value).collect::<Vec<_>>(), p, 1e-6, &tag);
                matches(&zl.list.iter().map(|p| p.value).collect::<Vec<_>>(), q, 1e-6, &tag);
            }
        }
    }
}

#[test]
fn polynomials_have_their_poles_at_infinity() {
    let x = line(-1.0, 1.0, 65);
    let f: Vec<f64> = x.iter().map(|x| x * x).collect();
    let (fit, p, z) = everything(&x, &f, Options::default(), "x^2");
    assert!(fit.converged && fit.support.len() == 3);
    assert_eq!((p.list.len(), p.at_infinity), (0, 2), "{p:?}");
    // the double zero at 0, to the square root of rounding
    assert_eq!((z.list.len(), z.at_infinity), (2, 0), "{z:?}");
    assert!(z.list.iter().all(|z| z.value.abs() < 1e-7));
    assert_eq!(fit.r.at_infinity().bound, f64::INFINITY);
    // 1 / x^2: the other way round
    let f: Vec<f64> = x.iter().map(|x| (x + 3.0).powi(-2)).collect();
    let (_, p, z) = everything(&x, &f, Options::default(), "1/x^2");
    assert_eq!((p.list.len(), z.list.len()), (2, 0), "{p:?} {z:?}");
    assert!(p.list.iter().all(|p| (p.value - c(-3.0, 0.0)).abs() < 1e-5 && !p.isolated));
}

#[test]
fn constant_data() {
    for k in [0.0, 1.0, -0.1, 3e-300, 1e300, 5e-324] {
        for m in [2, 3, 17, 5000] {
            let x = line(0.0, 7.0, m);
            let (fit, p, z) = everything(&x, &vec![k; m], Options::default(), "constant");
            assert_eq!((fit.support.len(), fit.errors.len()), (1, 1));
            assert!(fit.converged && fit.max_error == 0.0 && fit.relative_error == 0.0 && fit.clean_up == CleanUp::NotRun);
            assert!(p.list.is_empty() && p.at_infinity == 0 && z.list.is_empty());
            assert_eq!(z.identically_zero, k == 0.0);
            assert_eq!(fit.r.eval(1234.5), k);
        }
    }
}

#[test]
fn zeros_at_samples_and_common_roots() {
    // f = (x - 1/4) / (x - 2): the sample 1/4 has the value 0
    let x = line(-1.0, 1.0, 9);
    let f = sample(&x, 1.0, &[0.25], &[2.0]);
    let (_, _, z) = everything(&x, &f, Options::default(), "zero at a sample");
    assert_eq!(z.list.len(), 1);
    assert!((z.list[0].value.re - 0.25).abs() < 1e-15);
    // support points with value 0 are zeros exactly
    let r = Rational::new(&[0.0, 1.0, 3.0], &[0.0, 2.0, 0.0], &[1.0, 1.0, -0.5]).unwrap();
    let (_, z) = checked_roots(&r, "exact zeros");
    assert_eq!(z.list.iter().map(|z| (z.value.re, z.radius, z.isolated)).collect::<Vec<_>>(), [(0.0, 0.0, true), (3.0, 0.0, true)]);
    // d = 1 / x + 1 / (x - 1): the pole 1/2; n = 1 / (x - 1) - 1 / x has no zero but infinity
    let r = Rational::new(&[0.0, 1.0], &[-1.0, 1.0], &[1.0, 1.0]).unwrap();
    let (p, z) = checked_roots(&r, "by hand");
    assert_eq!((p.list[0].value, p.list[0].residue), (c(0.5, 0.0), c(0.5, 0.0)));
    assert_eq!((z.list.len(), z.at_infinity), (0, 1));
}

#[test]
fn a_pole_closer_to_a_support_point_than_rounding() {
    // d = e / x + 1 / (x - 1) + 1 / (x + 2): a zero at about 2 e
    let e = 1e-25;
    let r = Rational::new(&[0.0, 1.0, -2.0], &[5.0, 7.0, 7.0], &[e, 1.0, 1.0]).unwrap();
    let (p, _) = checked_roots(&r, "near");
    let l = p.list.iter().min_by(|a, b| a.offset.abs().total_cmp(&b.offset.abs())).unwrap();
    assert!((l.offset.re / (2.0 * e) - 1.0).abs() < 1e-14, "{l:?}");
    // n / d' with n = 5 e / p + 7 (-1 + 1/2) = 5/2 - 7/2 = -1, d' = -e / p^2 = -1 / (4 e)
    assert!((l.residue.re / (4.0 * e) - 1.0).abs() < 1e-14, "{l:?}");
    assert!(l.isolated && l.radius < 1e-35);
    // seen from the samples it changes 7 to 5 at 0 and nothing else
    let v = r.influence(l, &[0.0, 1.0]);
    assert!((v - 2.0).abs() < 1e-14, "{v}");
    assert_eq!(r.eval(0.0), 5.0);
    assert!((r.eval(1e-10) - 7.0).abs() < 1e-9);
}

#[test]
fn clusters_of_poles() {
    // double and near double poles: found together, not said to be isolated when the discs meet
    let x = line(-1.0, 1.0, 60);
    for e in [0.0, 1e-12, 1e-6] {
        let f = sample(&x, 1.0, &[0.3], &[1.5, 1.5 + e, -2.0]);
        let (fit, p, _) = everything(&x, &f, Options::default(), "double");
        assert!(fit.converged);
        let near: Vec<_> = p.list.iter().filter(|p| (p.value - c(1.5, 0.0)).abs() < 1e-3).collect();
        assert_eq!(near.len(), 2, "{p:?}");
    }
}

#[test]
fn doublets_in_the_data_are_undone_or_removed() {
    // noise at 1e-13 and at 1e-6: the checks inside `everything`, and an honest flag
    let mut g = Rng(5);
    let x = line(-1.0, 1.0, 200);
    for (noise, mmax) in [(1e-13, 60), (1e-6, 40)] {
        let f: Vec<f64> = x.iter().map(|x| 1.0 / (1.0 + 25.0 * x * x) + noise * g.sym()).collect();
        let (fit, ..) = everything(&x, &f, Options { mmax, ..Options::default() }, "noise");
        assert_eq!(fit.converged, fit.relative_error <= 1e-13);
        let calm = aaa(&x, &f, Options { tol: 20.0 * noise, ..Options::default() }, &never).unwrap();
        assert!(calm.converged && calm.support.len() <= 5, "{} {}", calm.support.len(), calm.relative_error);
        let p = calm.r.poles(&never).unwrap();
        assert!(p.list.iter().any(|p| (p.value - c(0.0, 0.2)).abs() < 100.0 * noise), "{p:?}");
    }
}

#[test]
fn clean_up_is_undone_when_it_costs_too_much() {
    let x: Vec<f64> = line(-1.0, 1.0, 100);
    let (mut undone, mut removed) = (0, 0);
    let mut g = Rng(3);
    for it in 0..60 {
        let t = [1e-13, 1e-12, 1e-10][it % 3];
        let f: Vec<f64> = x.iter().map(|x| (2.0 * x).exp() * (1.0 + 1e-13 * g.sym())).collect();
        let o = Options { clean_up: Some(t), ..Options::default() };
        let raw = aaa(&x, &f, Options { clean_up: None, ..o }, &never).unwrap();
        let fit = checked(&x, &f, o, "undone");
        match fit.clean_up {
            CleanUp::Undone(n) => {
                assert!(n > 0);
                assert_eq!((&fit.support, fit.relative_error), (&raw.support, raw.relative_error));
                undone += 1;
            }
            CleanUp::Removed(n) => {
                assert!(fit.relative_error <= raw.relative_error.max(o.tol) + n as f64 * t * (1.0 + 1e-12));
                assert!(fit.support.len() < raw.support.len());
                removed += 1;
            }
            _ => assert_eq!(fit.support, raw.support),
        }
    }
    println!("undone {undone}, removed {removed}");
    assert!(undone > 3 && removed > 3);
}

#[test]
fn the_clean_up_tolerance_is_relative_to_the_values() {
    // the pole changes the samples by up to 2e-6, the values are 1.9: 1.5e-6 * 1.9 is more than that, 1e-6 * 1.9 is less
    let x = line(-1.0, 1.0, 40);
    let f: Vec<f64> = x.iter().map(|x| 1.9 + 1e-6 / (x - 1.5)).collect();
    let run = |t: f64, s: f64| {
        let f: Vec<f64> = f.iter().map(|f| f * s).collect();
        checked(&x, &f, Options { clean_up: Some(t), ..Options::default() }, "relative").clean_up
    };
    for s in [1.0, 1.3, 1e-200, 1e200] {
        assert!(matches!(run(1.5e-6, s), CleanUp::Removed(1)), "{s}");
        assert_eq!(run(1.0e-6, s), CleanUp::Clean, "{s}");
    }
    // and the unit of the points doesn't matter
    let f: Vec<f64> = x.iter().map(|x| 1.0 / (x - 1.5)).collect();
    let small: Vec<f64> = x.iter().map(|x| x * 1e-14).collect();
    assert_eq!(aaa(&small, &f, Options::default(), &never).unwrap().clean_up, CleanUp::Clean);
}

#[test]
fn discs_of_points_close_together() {
    // points in [1, 1.001], one pole at infinity: x^2 / (x - p). The discs scale with the distances.
    let p = 1.002;
    for s in [1e-3, 1.0] {
        let x: Vec<f64> = line(0.0, 1.0, 40).iter().map(|t| 1.0 + s * t).collect();
        let f: Vec<f64> = x.iter().map(|x| (x - 1.0) * (x - 1.0) / s / (x - (1.0 + (p - 1.0) / 1e-3 * s))).collect();
        let (fit, l, _) = everything(&x, &f, Options::default(), "close");
        assert!(fit.converged);
        assert_eq!((l.list.len(), l.at_infinity), (1, 1), "{l:?}");
        // one pole: the disc is that of d(p) with its rounding error, at least 26 U sum |T_j| wide
        let r = l.list[0];
        assert!(r.radius > 1e-16 * s && r.radius < 1e-10 * s, "{r:?}");
        let (z, w) = (fit.r.points(), fit.r.weights());
        let (mut sum, mut lead) = (0.0, 0.0);
        let q = z[r.support] + r.offset.re;
        for j in 0..z.len() {
            sum += (w[j] / (q - z[j])).abs();
            lead += w[j] * (z[j] - z[0]);
        }
        // P / prod (x - z_j) = d, and P = lead (x - p)
        let least: f64 = 24.0 * 1.1e-16 * sum * z.iter().map(|z| (q - z).abs()).product::<f64>() / lead.abs();
        assert!(r.radius > 0.9 * least && r.radius < 3.0 * least + 1e-15 * s, "{} {least}", r.radius);
    }
}
