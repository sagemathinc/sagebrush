//! Each error, the options, and calls that are stopped.
mod common;
use common::*;
use polyeig::*;
use std::cell::Cell;

#[test]
fn input_that_makes_no_sense() {
    let o = Options::default();
    let run = |a: &[&[f64]], n: usize| polyeig(a, n, o, &never);
    assert_eq!(run(&[], 1), Err(Error::Degree));
    assert_eq!(run(&[&[1.0]], 1), Err(Error::Degree));
    assert_eq!(run(&[&[1.0], &[1.0, 2.0]], 1), Err(Error::BadLength));
    assert_eq!(run(&[&[1.0], &[1.0]], 2), Err(Error::BadLength));
    for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        assert_eq!(run(&[&[1.0], &[x], &[2.0]], 1), Err(Error::NonFinite));
        assert_eq!(polyeig(&[&[C64::ONE], &[C64::new(0.0, x)]], 1, o, &never), Err(Error::NonFinite));
    }
    assert_eq!(run(&[&[0.0; 4], &[0.0; 4]], 2), Err(Error::Zero));
    // no order is too large in itself: this one lacks its numbers
    assert_eq!(run(&[&[1.0], &[1.0]], 5000), Err(Error::BadLength));
    assert_eq!(run(&[&[1.0], &[1.0]], 1 << 30), Err(Error::TooLarge));
    assert_eq!(run(&[&[1.0], &[1.0], &[1.0]], usize::MAX), Err(Error::TooLarge));
    let many: Vec<&[f64]> = vec![&[]; 5000];
    assert_eq!(run(&many, 0).map(|r| r.degree), Ok(4999));
    for t in [f64::NAN, -1e-9, 1.0, f64::INFINITY] {
        assert_eq!(polyeig(&[&[1.0], &[1.0]], 1, Options { rank_tol: Some(t), ..o }, &never), Err(Error::BadTolerance));
    }
    // sizes further apart than the range allows
    assert_eq!(run(&[&[1e-300], &[1e300], &[1e-300]], 1), Err(Error::Overflow));
    let e = polyeig(&[&[1.0], &[1.0], &[1.0]], 1, Options { scale: Some(5000), ..o }, &never);
    assert_eq!(e, Err(Error::Overflow));
    for e in [Error::Degree, Error::Zero, Error::Overflow, Error::Qz(QzError::Inaccurate), Error::Svd(SvdError::NoConvergence)] {
        assert!(!e.to_string().is_empty());
    }
}

#[test]
fn nothing() {
    let r = polyeig::<f64>(&[&[], &[], &[]], 0, Options { left: true, ..Options::default() }, &never).unwrap();
    assert!(r.z.is_empty() && r.x.is_empty() && !r.regularity.singular && r.worst == 0.0 && r.degree == 2);
}

#[test]
fn stopped() {
    let mut r = Rng(3);
    for (n, d, kind) in [(7, 2, 3), (6, 3, 3), (5, 1, 0), (6, 3, 5)] {
        let a = polynomial(&mut r, n, d, kind, true);
        let a = reals(&a);
        let o = Options { left: true, ..Options::default() };
        let calls = Cell::new(0usize);
        let whole = polyeig(&refs(&a), n, o, &|| {
            calls.set(calls.get() + 1);
            false
        })
        .unwrap();
        let total = calls.get();
        assert!(total > 10);
        for stop in 0..total {
            let left = Cell::new(stop);
            let e = polyeig(&refs(&a), n, o, &|| {
                left.set(left.get().wrapping_sub(1));
                left.get() == usize::MAX || left.get() > usize::MAX / 2
            });
            assert_eq!(e, Err(Error::Cancelled), "{stop} of {total}");
        }
        // (as text: kappa has NaNs)
        assert_eq!(format!("{whole:?}"), format!("{:?}", polyeig(&refs(&a), n, o, &never).unwrap()));
    }
}

/// Without left vectors the rest is the same, and the vectors' columns are empty.
#[test]
fn options() {
    let mut r = Rng(8);
    let a = polynomial(&mut r, 6, 3, 0, true);
    let a = reals(&a);
    let o = Options::default();
    let x = polyeig(&refs(&a), 6, o, &never).unwrap();
    let y = polyeig(&refs(&a), 6, Options { left: true, ..o }, &never).unwrap();
    assert!(x.y.is_empty() && x.eta_left.is_empty() && x.kappa.is_empty() && x.chordal.is_empty() && x.z == y.z && x.x == y.x);
    assert!(y.y.len() == 6 * 18 && y.kappa.len() == 18);
    // a rank tolerance: diag(1, 1e-3) counts as singular with 1e-2
    let p: [&[f64]; 3] = [&[1.0, 0.0, 0.0, 1e-3], &[0.5, 0.1, 0.2, 0.3], &[1.0, 0.0, 0.0, 1.0]];
    let (x, y) = (polyeig(&p, 2, Options { rank_tol: Some(1e-2), ..o }, &never).unwrap(), polyeig(&p, 2, o, &never).unwrap());
    assert!(x.zeros == 1 && x.z[0] == C64::ZERO && y.zeros == 0 && y.z[0] != C64::ZERO);
    // the backward error shows what was given up: ||A_0 e_2|| / ||A_0||
    assert!((x.eta[0] - 1e-3).abs() < 1e-12);
    // also where squares of the residual's entries vanish next to the largest coefficient
    let q: [&[f64]; 3] = [p[0], &[1e200, 0.0, 0.0, 1e200], p[2]];
    let x = polyeig(&q, 2, Options { rank_tol: Some(1e-2), ..o }, &never).unwrap();
    assert!(x.zeros == 1 && (x.eta[0] - 1e-3).abs() < 1e-12, "{:?}", x.eta);
    let p: [&[f64]; 3] = [&[1.0, 0.0, 0.0, 0.0], &[0.5, 0.1, 0.2, 0.3], &[1.0, 0.0, 0.0, 1.0]];
    assert_eq!(polyeig(&p, 2, Options { rank_tol: Some(0.0), ..o }, &never).unwrap().zeros, 1);
    // another scaling, the same eigenvalues
    let z = polyeig(&refs(&a), 6, Options { scale: Some(5), refine: false, ..o }, &never).unwrap();
    assert_eq!((z.scale, z.scalings, z.refined), (5, 1, 0));
}

/// Entries from 5e-324 to 6e287 in one matrix, found by examples/fuzz: a QZ algorithm may give up here in every scaling. That has to be
/// an error, and was a panic.
#[test]
fn qz_fails_everywhere() {
    let m = f64::MIN_POSITIVE;
    let a = [
        0.0, -0.2660473580181981, -5.905391215555652e287, 2.0, 0.0, 2.0, 0.7425327273380662, 0.21732633921789946, 1.0, 1.0, m, 0.0, 0.0, 1.0, 0.6727807712873934, 1.0, 0.36634030335654977, m,
        -5.532434917536979e-198, 0.8934891005648165, 2.0, -2.0, -4.149134858284163e-74, 2.0, 1.0775887236924109e-172,
    ];
    let b = [
        -4.857913946296155e-183, 0.746418574122975, -8.0408908031727e-35, -4.38474785293201e-160, -5e-324, 5.841522098236569e-253, -0.0, -0.04867882698665871, 2.0, 0.08714836355069289, -1.0, 0.0, 0.0,
        0.0, 0.017439448120607937, 0.0, 0.6935648187921115, 0.5153783514714727, 0.0, 0.4146378668942954, -1.0, -0.9295551354506879, 0.5200993307873953, 1.0, -0.38143154452454886,
    ];
    for left in [false, true] {
        let r = polyeig(&[&a, &b], 5, Options { left, refine: false, ..Options::default() }, &never);
        assert!(matches!(r, Ok(_) | Err(Error::Qz(_))), "{r:?}");
    }
}

/// P(z) = [0, -z - z^3; 0, z^2] and [-2 z^4, 0; -z, 0], singular: a left vector of NaNs used to be returned with the backward error 0. And 1500
/// more small integer polynomials, most of them singular.
#[test]
fn vectors_are_vectors() {
    let mut list = vec![(2, vec![vec![0.0; 4], vec![0., 0., -1., 0.], vec![0., 0., 0., 1.], vec![0., 0., -1., 0.]]), (2, vec![vec![0.0; 4], vec![0., -1., 0., 0.], vec![0.0; 4], vec![0.0; 4], vec![-2., 0., 0., 0.]])];
    let mut r = Rng(5);
    for _ in 0..1500 {
        let (n, d, zeros) = (2 + r.below(3), 2 + r.below(3), 1 + r.below(6));
        list.push((n, (0..=d).map(|i| (0..n * n).map(|_| if r.below(7) < zeros || (i == 0 && zeros > 3) { 0.0 } else { r.below(5) as f64 - 2.0 }).collect()).collect()));
    }
    let mut singular = 0;
    for (n, a) in &list {
        for refine in [false, true] {
            let x = match polyeig(&refs(a), *n, Options { left: true, refine, ..Options::default() }, &never) {
                Err(Error::Zero) => continue,
                x => x.unwrap(),
            };
            singular += x.regularity.singular as u32;
            let unit = |v: &[C64]| v.chunks(*n).all(|v| (v.iter().map(|z| z.norm_sqr()).sum::<f64>() - 1.0).abs() < 1e-13);
            assert!(unit(&x.x) && unit(&x.y), "{a:?} {:?} {:?}", x.x, x.y);
            // the backward errors are those of the vectors returned: ||y^H P(z)|| against the definition, |z| <= 1
            assert!(x.eta.iter().chain(&x.eta_left).chain(&x.chordal).all(|e| *e >= 0.0) && x.worst >= x.eta_left.iter().fold(0.0, |m, e| e.max(m)));
        }
    }
    assert!(singular > 500, "{singular}");
}
