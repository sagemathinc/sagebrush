//! Sizes above what the first version took, complex numbers and the bound on the splits.
use sagebrush_cubature::*;
use std::cell::Cell;

const NO: &dyn Fn() -> bool = &|| false;

fn once() -> Control {
    Control { abs_tol: 1e300, max_evals: u64::MAX, ..Control::default() }
}

/// The product rules in as many variables as their points allow in a test: x0^4 x1^2 ... has a product for its integral.
#[test]
fn more_variables() {
    let f = |x: &[f64], y: &mut [f64]| y[0] = x[0].powi(4) * x[1].powi(2) + x[x.len() - 1].powi(6);
    let want = 1.0 / 15.0 + 1.0 / 7.0;
    for (n, rule, points) in [(5, BoxRule::Gk21, 21u64.pow(5)), (6, BoxRule::Gk15, 15u64.pow(6)), (21, BoxRule::GenzMalik, 1 + 2 * 21 * 22 + (1 << 21))] {
        let o = BoxOptions { control: once(), rule, points: vec![] };
        let r = integrate_box(pointwise::<()>(n, 1, f), 1, &vec![0.; n], &vec![1.; n], &o, NO).unwrap();
        assert_eq!(r.evals, points);
        assert!((r.estimate[0] - want).abs() <= r.roundoff[0] + 1e-14, "{n} {r:?}");
    }
    // the largest are taken too: the first call of f says no
    for (n, rule) in [(31, BoxRule::Auto), (8, BoxRule::Gk15), (7, BoxRule::Gk21)] {
        let o = BoxOptions { control: once(), rule, points: vec![] };
        assert_eq!(integrate_box(|_, _| Err("asked"), 1, &vec![0.; n], &vec![1.; n], &o, NO).unwrap_err(), CubatureError::Integrand("asked"));
    }
}

fn unit(n: usize) -> Vec<f64> {
    let mut v = vec![0.0; n * (n + 1)];
    for i in 0..n {
        v[(i + 1) * n + i] = 1.0;
    }
    v
}

#[test]
fn simplices_of_more_dimensions_and_higher_degree() {
    let fact = |n: usize| (1..=n).map(|k| k as f64).product::<f64>();
    // x0^p over the unit simplex: p! / (n + p)!  (roundoff leaves out the errors of the nodes, which these powers enlarge)
    for (n, s) in [(9, 3), (12, 4), (16, 2), (2, 9), (2, 12), (1, 12), (4, 11)] {
        let p = 2 * s + 1;
        let o = SimplexOptions { control: once(), s };
        let r = integrate_simplices(pointwise::<()>(n, 1, |x, y| y[0] = x[0].powi(p as i32)), 1, n, &unit(n), &o, NO).unwrap();
        assert_eq!(r.evals, simplex_points(n, s));
        let want = (p + 1..=n + p).fold(1.0, |a, k| a / k as f64);
        assert!((r.estimate[0] - want).abs() <= 1.01 * r.roundoff[0] + 1e-12 * want, "{n} {s} {want} {r:?}");
    }
    for n in [9, 13, 17] {
        assert!((simplex_volume(n, &unit(n)).unwrap() * fact(n) - 1.0).abs() < 1e-15);
        // an upper triangle of ones: the determinant is 1
        let v: Vec<f64> = (0..=n).flat_map(|i| (0..n).map(move |j| if i > 0 && j + 1 >= i { 3.0 } else { 0.0 })).collect();
        assert!((simplex_volume(n, &v).unwrap() * fact(n) / 3f64.powi(n as i32) - 1.0).abs() < 1e-15);
    }
    assert_eq!([1, 2, 8, 22].map(largest_s), LARGEST);
    // Stop is asked while the points and the volumes are made
    let asked = Cell::new(0);
    let stop = || { asked.set(asked.get() + 1); asked.get() > 5 };
    let o = SimplexOptions { control: once(), s: largest_s(20) };
    assert_eq!(integrate_simplices(|_, _| Err(()), 1, 20, &unit(20), &o, &stop).unwrap_err(), CubatureError::Cancelled);
    asked.set(0);
    let late = || { asked.set(asked.get() + 1); asked.get() > 60 };
    let o = SimplexOptions { control: once(), s: 1 };
    assert_eq!(integrate_simplices(|_, _| Err(()), 1, 17, &unit(17), &o, &late).unwrap_err(), CubatureError::Cancelled);
    assert_eq!(asked.get(), 61);
}
const LARGEST: [usize; 4] = [12, 12, 11, 10];

#[test]
fn complex_numbers_meet_their_own_tolerance() {
    // exp(i 30 x) / k and, second, a number whose imaginary part is nothing but rounding errors
    let f = |x: &[f64], y: &mut [f64]| {
        let (s, c) = (30.0 * x[0]).sin_cos();
        y[..4].copy_from_slice(&[c, s, (-9.0 * x[0]).exp(), 1e-18 * (99.0 * x[0]).sin()]);
    };
    let run = |norm, f: &dyn Fn(&[f64], &mut [f64])| {
        let o = BoxOptions { control: Control { norm, rel_tol: 1e-10, max_evals: 100_000, ..Control::default() }, ..Default::default() };
        integrate_box(pointwise::<()>(1, 4, f), 4, &[0.], &[1.], &o, NO).unwrap()
    };
    let r = run(Norm::Complex, &f);
    let want = [30f64.sin() / 30.0, (1.0 - 30f64.cos()) / 30.0, (1.0 - (-9f64).exp()) / 9.0];
    assert_eq!(r.status, Status::Converged);
    for k in 0..2 {
        let (e, z) = (r.error[2 * k].hypot(r.error[2 * k + 1]), r.estimate[2 * k].hypot(r.estimate[2 * k + 1]));
        assert!(e <= 1e-10 * z);
    }
    for (a, b) in r.estimate.iter().zip(want) {
        assert!((a - b).abs() < 1e-11);
    }
    // a number and its parts turned by i are the same work
    let turned = run(Norm::Complex, &|x, y| { let mut z = [0.0; 4]; f(x, &mut z); y.copy_from_slice(&[-z[1], z[0], -z[3], z[2]]); });
    assert_eq!((turned.evals, turned.estimate[1], turned.estimate[0]), (r.evals, r.estimate[0], -r.estimate[1]));
    // near the largest f64 the absolute value may lie above it
    let r = run(Norm::Complex, &|_, y| y.fill(1.7e308));
    assert_eq!((r.status, r.estimate[0]), (Status::Converged, 1.7e308));
}

#[test]
fn no_more_splits_than_allowed() {
    let run = |max_splits| {
        let o = BoxOptions { control: Control { max_splits, keep_regions: true, ..Control::default() }, ..Default::default() };
        integrate_box(pointwise::<()>(1, 1, |x, y| y[0] = x[0].sqrt()), 1, &[0.], &[1.], &o, NO).unwrap()
    };
    for k in [0, 1, 7] {
        let r = run(k);
        assert_eq!((r.splits, r.regions.unwrap().count as u64, r.status), (k, k + 1, Status::MaxEvals));
    }
    assert_eq!(run(u64::MAX).status, Status::Converged);
}
