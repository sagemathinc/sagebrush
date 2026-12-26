//! Extreme sizes, bad input, few points, and values near poles and at infinity.
mod common;
use aaa::{aaa, never, scipy_options, scipy_samples, AaaError, Options, Rational, Scalar, C64};
use common::*;

#[test]
fn powers_of_two_change_nothing_but_the_scale() {
    let x = line(-1.0, 1.0, 101);
    let f: Vec<f64> = x.iter().map(|x| (3.0 * x).tan()).collect();
    let (a, p, q) = everything(&x, &f, Options::default(), "plain");
    let two = |e: i32| 2f64.powi(e);
    for (ez, ef) in [(0, 900), (0, -960), (900, 0), (-960, 0), (-500, 500), (450, 450), (-3, 7)] {
        let xs: Vec<f64> = x.iter().map(|x| x * two(ez)).collect();
        let fs: Vec<f64> = f.iter().map(|x| x * two(ef)).collect();
        let (b, p2, q2) = everything(&xs, &fs, Options::default(), "scaled");
        assert_eq!((&a.support, a.r.weights(), a.relative_error, a.converged), (&b.support, b.r.weights(), b.relative_error, b.converged));
        assert_eq!(a.max_error * two(ef), b.max_error);
        assert!(b.errors.iter().zip(&a.errors).all(|(b, a)| *b == a * two(ef)));
        for (s, t) in p.list.iter().zip(&p2.list) {
            assert_eq!((s.value.re * two(ez), s.isolated, s.radius * two(ez)), (t.value.re, t.isolated, t.radius));
            assert_eq!(s.residue.re * two(ez) * two(ef), t.residue.re);
        }
        for (s, t) in q.list.iter().zip(&q2.list) {
            assert_eq!(s.value.im * two(ez), t.value.im);
        }
        assert_eq!(a.r.eval(0.1234) * two(ef), b.r.eval(0.1234 * two(ez)));
        assert_eq!(a.r.eval_bounded(0.1234).bound * two(ef), b.r.eval_bounded(0.1234 * two(ez)).bound);
    }
}

#[test]
fn values_from_1e_minus_300_to_1e300() {
    let z = circle(80);
    for s in [1e-300, 1e-160, 1e160, 1e300] {
        for t in [1e-300, 1e-160, 1e160, 1e300] {
            let zs: Vec<C64> = z.iter().map(|z| z.scale(s)).collect();
            let f: Vec<C64> = z.iter().map(|z| cexp(*z).div(*z - C64::new(1.2, 0.3)).scale(t)).collect();
            let tag = format!("{s:e} {t:e}");
            let (fit, p, _) = everything(&zs, &f, Options::default(), &tag);
            assert!(fit.converged, "{tag}");
            assert!(p.list.iter().any(|p| (p.value.div(C64::new(s, 0.0)) - C64::new(1.2, 0.3)).abs() < 1e-11), "{tag}");
        }
    }
    // values of very different size in one list
    let x = line(0.0, 1.0, 50);
    let f: Vec<f64> = (0..50).map(|i| 10f64.powi(6 * i - 150) * if i % 3 == 0 { -1.0 } else { 1.0 }).collect();
    checked(&x, &f, Options { mmax: 10, ..Options::default() }, "layered");
    // subnormal data, and the largest numbers
    let f: Vec<f64> = (0..50).map(|i| 5e-324 * (i % 7) as f64).collect();
    checked(&x, &f, Options { mmax: 10, ..Options::default() }, "subnormal");
    let f: Vec<f64> = (0..50).map(|i| if i % 2 == 0 { f64::MAX } else { -f64::MAX }).collect();
    checked(&x, &f, Options { mmax: 10, ..Options::default() }, "largest");
}

#[test]
fn clustered_points() {
    // sqrt at points down to 1e-15 and to 1e-100
    for (low, tol) in [(-15.0, 1e-13), (-100.0, 1e-13)] {
        let x: Vec<f64> = (0..300).map(|i| 10f64.powf(low * (1.0 - i as f64 / 299.0))).collect();
        let f: Vec<f64> = x.iter().map(|x| x.sqrt()).collect();
        let (fit, p, _) = everything(&x, &f, Options { tol, ..Options::default() }, "sqrt");
        // (the clean-up may cost a little of the tolerance)
        assert!(fit.relative_error < 1e-12, "{} {}", fit.relative_error, fit.support.len());
// the poles are on the branch cut, but for doublets that no sample feels
        assert!(p.list.iter().all(|p| p.value.re < 0.0 || fit.r.influence(p, &x) < 1e-12));
        assert!(p.list.iter().filter(|p| p.value.re < 0.0).count() > 25);
    }
    // closer than 2^-400 of the size of the points
    let e = aaa(&[1.0, 1e-200, 2e-200, -1.0], &[1.0, 5.0, -5.0, 0.0], Options::default(), &never).unwrap_err();
    assert!(matches!(e, AaaError::Spread { .. }), "{e}");
    assert_eq!(Rational::new(&[1.0, 1e-200, 2e-200], &[1.0; 3], &[1.0; 3]).unwrap_err(), AaaError::Spread { first: 1, second: 2 });
    // neighbouring numbers
    let x: Vec<f64> = (0..40).map(|i| 1.0 + i as f64 * f64::EPSILON).collect();
    let f: Vec<f64> = (0..40).map(|i| 1.0 / (i as f64 + 3.0)).collect();
    let (fit, p, _) = everything(&x, &f, Options::default(), "neighbours");
    assert!(fit.converged);
    let z = p.list[0].value.re;
    assert!((z - (1.0 - 3.0 * f64::EPSILON)).abs() < 1e-16, "{z}");
}

#[test]
fn bad_input() {
    let o = Options::default();
    let run = |z: &[f64], f: &[f64]| aaa(z, f, o, &never).unwrap_err();
    assert_eq!(run(&[], &[]), AaaError::TooFew);
    assert_eq!(run(&[1.0], &[1.0]), AaaError::TooFew);
    assert_eq!(run(&[1.0, 2.0], &[1.0]), AaaError::Length { points: 2, values: 1 });
    for bad in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(run(&[1.0, bad, 3.0], &[1.0, 2.0, 3.0]), AaaError::NotFinite { index: 1 });
        assert_eq!(run(&[1.0, 2.0, 3.0], &[1.0, 2.0, bad]), AaaError::NotFinite { index: 2 });
        let z = [C64::new(0.0, 0.0), C64::new(1.0, bad)];
        assert_eq!(aaa(&z, &z, o, &never).unwrap_err(), AaaError::NotFinite { index: 1 });
    }
    assert_eq!(run(&[1.0, 2.0, 3.0, 2.0, 2.0], &[1.0; 5]), AaaError::Duplicate { first: 1, second: 3 });
    assert_eq!(run(&[0.0, 1.0, -0.0], &[1.0; 3]), AaaError::Duplicate { first: 0, second: 2 });
    let z = [C64::new(0.0, 1.0), C64::new(-0.0, 1.0)];
    assert_eq!(aaa(&z, &z, o, &never).unwrap_err(), AaaError::Duplicate { first: 0, second: 1 });
    for t in [f64::NAN, -1.0, f64::INFINITY] {
        assert!(matches!(aaa(&[1.0, 2.0], &[1.0, 2.0], Options { tol: t, ..o }, &never), Err(AaaError::Option(_))));
        assert!(matches!(aaa(&[1.0, 2.0], &[1.0, 2.0], Options { clean_up: Some(t), ..o }, &never), Err(AaaError::Option(_))));
    }
    assert!(matches!(aaa(&[1.0, 2.0], &[1.0, 2.0], Options { mmax: 0, ..o }, &never), Err(AaaError::Option(_))));
    assert_eq!(aaa(&[1.0, 2.0], &[1.0, 2.0], o, &|| true).unwrap_err(), AaaError::Cancelled);
    assert_eq!(Rational::<f64>::new(&[], &[], &[]).unwrap_err(), AaaError::TooFew);
    assert_eq!(Rational::new(&[1.0], &[1.0], &[0.0]).unwrap_err(), AaaError::NoWeight);
    assert_eq!(Rational::new(&[1.0, 1.0], &[1.0; 2], &[1.0; 2]).unwrap_err(), AaaError::Duplicate { first: 0, second: 1 });
    assert_eq!(Rational::new(&[1.0, 2.0], &[1.0; 2], &[1.0, f64::NAN]).unwrap_err(), AaaError::NotFinite { index: 1 });
    assert_eq!(Rational::new(&[1.0, 2.0], &[1.0; 2], &[1.0]).unwrap_err(), AaaError::Length { points: 2, values: 1 });
}

#[test]
fn cancel_stops_everywhere() {
    use std::cell::Cell;
    let z = circle(60);
    let f: Vec<C64> = z.iter().map(|z| clog(C64::new(1.1, 0.0) - *z)).collect();
    let count = Cell::new(0usize);
    let fit = aaa(&z, &f, Options::default(), &|| {
        count.set(count.get() + 1);
        false
    })
    .unwrap();
    let total = count.get();
    assert!(total > 100);
    for stop in (0..total).step_by(total / 97 + 1) {
        let left = Cell::new(stop);
        let c = || {
            if left.get() == 0 {
                return true;
            }
            left.set(left.get() - 1);
            false
        };
        assert_eq!(aaa(&z, &f, Options::default(), &c).unwrap_err(), AaaError::Cancelled);
    }
    assert_eq!(fit.r.poles(&|| true).unwrap_err(), AaaError::Cancelled);
    assert_eq!(fit.r.zeros(&|| true).unwrap_err(), AaaError::Cancelled);
}

#[test]
fn few_points() {
    let (fit, ..) = everything(&[1.0, 2.0], &[3.0, 5.0], Options::default(), "two");
    assert!(!fit.converged && fit.support.len() == 1);
    // the first of the two equal errors
    assert_eq!((fit.support[0], fit.max_error, fit.relative_error), (0, 2.0, 0.4));
    // three points on a line: the line, with one pole at infinity
    let (fit, p, z) = everything(&[1.0, 2.0, 4.0], &[3.0, 5.0, 9.0], Options::default(), "three");
    assert!(fit.converged && fit.support.len() == 2);
    assert_eq!((p.at_infinity, z.list.len()), (1, 1));
    assert!((z.list[0].value.re + 0.5).abs() < 1e-14);
    // 1 / x at three points
    let (fit, p, _) = everything(&[1.0, 2.0, 4.0], &[1.0, 0.5, 0.25], Options::default(), "1/x");
    assert!(fit.converged && p.list[0].value.abs() < 1e-15 && (p.list[0].residue.re - 1.0).abs() < 1e-14);
    // every choice of up to 6 points with values 0, 1, 2
    for m in 2..=6u32 {
        for code in 0..3usize.pow(m) {
            let x: Vec<f64> = (0..m).map(f64::from).collect();
            let f: Vec<f64> = (0..m).map(|i| (code / 3usize.pow(i) % 3) as f64).collect();
            everything(&x, &f, Options::default(), &format!("few {f:?}"));
        }
    }
}

#[test]
fn values_at_special_points() {
    // d = 1 / x - 1 / (x - 1) .. : r = (2 (x - 1) - 6 x) / (x - 1 - 2 x) = (-4 x - 2) / (-x - 1) = (4 x + 2) / (x + 1)
    let r = Rational::new(&[0.0, 1.0], &[2.0, 3.0], &[1.0, -2.0]).unwrap();
    assert_eq!((r.eval(0.0), r.eval(1.0), r.eval(-0.0)), (2.0, 3.0, 2.0));
    assert_eq!(r.eval(3.0), 3.5);
    assert_eq!((r.eval(f64::INFINITY), r.eval(f64::NEG_INFINITY)), (4.0, 4.0));
    assert!(r.at_infinity().bound < 1e-13 && r.at_infinity().value == 4.0);
    assert!((r.eval(1e300) - 4.0).abs() < 1e-15 && (r.eval(-1e200) - 4.0).abs() < 1e-15);
    assert!(r.eval(f64::NAN).is_nan());
    let v = r.eval_bounded(-1.0);
    assert!(v.value.is_infinite() && v.bound.is_infinite());
    let v = r.eval_bounded(-1.0 + f64::EPSILON);
    assert!(v.value.abs() > 1e14 && v.bound > 0.01 * v.value.abs(), "{v:?}");
    let v = r.eval_complex(C64::new(0.0, 1.0));
    // (2 + 4 i) / (1 + i) = 3 + i
    assert!((v.value - C64::new(3.0, 1.0)).abs() <= v.bound && v.bound < 1e-13);
    assert_eq!(r.eval_complex(C64::new(1.0, 0.0)).value, C64::new(3.0, 0.0));
    // next to a support point, down to the smallest number
    for x in [1e-20, 1e-300, 5e-324, -5e-324] {
        assert!((r.eval(x) - 2.0).abs() < 1e-15, "{x}");
    }
    // the bound holds: compared with the closed form at many points
    let mut g = Rng(9);
    for _ in 0..20000 {
        let x = g.sym() * 10f64.powf(6.0 * g.sym());
        let v = r.eval_bounded(x);
        let t = (4.0 * x + 2.0) / (x + 1.0);
        let own = 4.0 * f64::EPSILON * ((4.0 * x).abs() + 2.0) / (x + 1.0).abs() + 4.0 * f64::EPSILON * t.abs();
        assert!((v.value - t).abs() <= v.bound + own, "{x} {v:?} {t}");
    }
    // a function with cancelling weights has no value at infinity, and one with weight 0 ignores that point
    let r = Rational::new(&[0.0, 1.0, 5.0], &[1.0, 2.0, 9.0], &[1.0, -1.0, 0.0]).unwrap();
    assert_eq!(r.points().len(), 2);
    assert!(r.eval(f64::INFINITY).is_infinite());
    assert!((r.eval(5.0) - 6.0).abs() < 1e-14);
    // huge and tiny weights: only their ratio counts
    for s in [1e-300, 1e300] {
        let q = Rational::new(&[0.0, 1.0], &[2.0, 3.0], &[s, -2.0 * s]).unwrap();
        assert!((q.eval(3.0) - 3.5).abs() < 1e-15);
        assert!((q.poles(&never).unwrap().list[0].value.re + 1.0).abs() < 1e-15);
    }
}

#[test]
fn division_of_complex_numbers() {
    let big = 1.2e308;
    let one = C64::new(1.0, 0.0);
    for s in [1e-308, 1e-160, 1.0, 1e160, big] {
        for (a, b) in [(1.0, 1.0), (1.0, -0.5), (1e-3, 1.0), (0.0, 1.0), (-1.0, 1e-20)] {
            let z = C64::new(a * s, b * s);
            assert!((z.div(z) - one).abs() < 1e-15, "{z:?}");
            let q = z.div(C64::new(s, 0.0));
            assert!((q - C64::new(a, b)).abs() < 1e-14 * q.abs(), "{z:?} {q:?}");
        }
    }
    assert_eq!(C64::new(0.0, 0.0).div(one), C64::new(0.0, 0.0));
}

#[test]
fn scipy_front_end() {
    let n = f64::NAN;
    let (z, f) = scipy_samples(&[3.0, 1.0, 2.0, 1.0, 5.0, 4.0], &[30.0, 10.0, n, 11.0, f64::INFINITY, 40.0], &never).unwrap();
    assert_eq!((z, f), (vec![1.0, 3.0, 4.0], vec![10.0, 30.0, 40.0]));
    let (z, f) = scipy_samples(&[C64::new(1.0, 2.0), C64::new(1.0, -2.0)], &[C64::new(1.0, 0.0), C64::new(2.0, 0.0)], &never).unwrap();
    assert_eq!((z[0].im, f[0].re), (-2.0, 2.0));
    assert_eq!(scipy_samples(&[1.0, n], &[1.0, 1.0], &never).unwrap_err(), AaaError::NotFinite { index: 1 });
    assert!(scipy_samples(&[1.0], &[1.0, 1.0], &never).is_err());
    assert!((scipy_options().tol / 1.818989403545856e-12 - 1.0).abs() < 1e-12);
}
