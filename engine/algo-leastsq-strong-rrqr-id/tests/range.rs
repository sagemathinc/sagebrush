//! Entries near the ends of the range, and columns of very different size.
mod common;
use common::*;
use rrqr_check as ck;
use strong_rrqr::*;

/// A times a power of two: the same choice, the same T bit for bit, and everything checked at that scale.
#[test]
fn every_scale() {
    let mut r = Rng(61);
    for kind in 0..KINDS {
        let a: Mat<f64> = family(&mut r, kind, 9, 12).0;
        let c: Mat<Z> = family(&mut r, kind, 8, 7).0;
        let base = interp(&a, Pick::Rank(5), Options::with_f(1.2), &never).unwrap();
        for e in [-900, -500, 0, 500, 900] {
            let b = scale(&a, e);
            let d = interp(&b, Pick::Rank(5), Options::with_f(1.2), &never).unwrap();
            assert!(d.idx == base.idx && d.t == base.t && d.error.rel == base.error.rel, "{kind} {e}");
            rrqr(&b, Pick::Rank(5), Options::with_f(1.2), false);
            rrqr(&scale(&c, e), Pick::Rank(4), Options::default(), false);
            decompositions(&b, Pick::Rank(4), Options::default(), "scaled");
            decompositions(&scale(&c, e), Pick::Tol(1e-5), Options::default(), "scaled");
        }
    }
}
/// The largest and the least doubles.
#[test]
fn the_ends_of_the_range() {
    let mut r = Rng(62);
    let a: Mat<f64> = mat(6, 8, |_, _| r.f() * 1.7e308);
    let d = interp(&a, Pick::Rank(4), Options::default(), &never).unwrap();
    ck::coefficients(&m(&a), &d.idx, d.k, &m(&d.t), 2.0, 1e-13).unwrap();
    // a column's norm is over the largest double, so R can't be written down; T can
    let b = Mat::from_row_major(2, 2, &[1.7e308, 1.0e308, 1.7e308, 1.7e308]).unwrap();
    let x = strong_rrqr(&b, Pick::Rank(1), Options::default(), &never).unwrap();
    assert_eq!(x.r11().unwrap_err(), RqError::Overflow);
    assert!(x.t().data()[0] > 0.7 && x.quality().rest_rel < 0.3 && x.quality().rest_fro.is_finite());
    // subnormal numbers: exact products of small integers with 2^-1074
    let t = 5e-324;
    let c = Mat::from_row_major(2, 3, &[4.0 * t, 2.0 * t, 0.0, 0.0, 0.0, 3.0 * t]).unwrap();
    let d = interp(&c, Pick::Tol(0.0), Options::default(), &never).unwrap();
    assert!(d.k == 2 && d.idx == [0, 2, 1] && d.t.data() == [0.5, 0.0] && d.error.fro == 0.0);
    // CUR's U is about 1 / A: over the range for a tiny A
    assert_eq!(cur(&c, Pick::Rank(1), Options::default(), &never).unwrap_err(), RqError::Overflow);
    let u = cur(&Mat::new(1, 1, vec![4.0f64]).unwrap(), Pick::Rank(1), Options::default(), &never).unwrap();
    assert_eq!(u.u.data(), [0.25]);
}
/// diag(1e300, 1, 1e-300) and the like: a small column is chosen or not at its own size, and where that can't be decided there is an error.
#[test]
fn columns_far_apart() {
    let diag = |d: &[f64]| mat(d.len(), d.len(), |i, j| if i == j { d[i] } else { 0.0 });
    let a = diag(&[1.0, 1e200, 1e-200]);
    for (pick, k) in [(Pick::Rank(3), 3), (Pick::Tol(0.0), 3), (Pick::Tol(1e-250), 2), (Pick::Tol(1e-100), 1), (Pick::Diagonal(1e-250), 2)] {
        let d = interp(&a, pick, Options::default(), &never).unwrap();
        assert!(d.k == k && d.idx == [1, 0, 2], "{pick:?} {d:?}");
        assert_eq!(d.error.fro, [1e200, 1.0, 1e-200, 0.0][k]);
    }
    // 1e600 apart: the small one is lost beside the large one. That matters only if it is asked for
    let a = diag(&[1e300, 1.0, 1e-300]);
    for (pick, want) in [
        (Pick::Rank(2), Ok(2)),
        (Pick::Tol(1e-250), Ok(1)),
        (Pick::Tol(1e-302), Ok(2)),
        (Pick::Tol(5e-324), Ok(2)),
        (Pick::Diagonal(1e-302), Ok(2)),
        (Pick::Tol(1e-10), Ok(1)),
        (Pick::Rank(3), Err(RqError::Range)),
        (Pick::Tol(0.0), Err(RqError::Range)),
        (Pick::Diagonal(0.0), Err(RqError::Range)),
    ] {
        for f in [1.0, 2.0] {
            assert_eq!(interp(&a, pick, Options::with_f(f), &never).map(|d| d.k), want, "{pick:?}");
            assert_eq!(interp_random(&a, pick, 3, Options::with_f(f), &never).map(|d| d.k), want, "{pick:?}");
        }
    }
    assert_eq!(front::scipy_estimate_rank(&a, 0.0, &never), Err(RqError::Range));
    // random columns 2^-400 to 2^400
    let mut r = Rng(63);
    for _ in 0..full(200, 50) {
        let e: Vec<i32> = (0..8).map(|_| r.below(800) as i32 - 400).collect();
        let b: Mat<f64> = random(&mut r, 9, 8);
        let a = mat(9, 8, |i, j| two(b.get(i, j).unwrap(), e[j]));
        for k in [2, 5, 8] {
            let x = rrqr(&a, Pick::Rank(k), Options::default(), true);
            assert_eq!(x.k(), k);
            decompositions(&a, Pick::Rank(k), Options::default(), "columns far apart");
        }
        // rows too
        let c = mat(8, 9, |i, j| two(b.get(j, i).unwrap(), e[i]));
        rrqr(&c, Pick::Rank(5), Options::default(), true);
    }
}
/// T of column pivoting up to 1e101: large, but in range, though R's entries are held near 2^900 and T's times those are not.
#[test]
fn large_coefficients_in_range() {
    let b = kahan(400, 0.8);
    let a = mat(400, 400, |i, j| b.get(i, j).unwrap() * (1.0 - 1e-6 * j as f64));
    let x = strong_rrqr(&a, Pick::Rank(399), Options::with_f(f64::INFINITY), &never).unwrap();
    // T's first entry is c (1 + c)^398 for the matrix without the factors 1 - 1e-6 j
    let t = x.t().data()[0].abs() / (0.8 * 1.8f64.powi(398));
    assert!((t - 1.0).abs() < 1e-3 && x.quality().rho >= x.t().data()[0].abs(), "{t}");
}
/// Kahan's matrix so large that R11^-1 R12 of the pivoted factorization passes the largest double.
#[test]
fn coefficients_that_overflow() {
    let (n, c) = (1250usize, 0.92f64);
    // Kahan's matrix times 2^1000: its rows shrink by 0.392 each, and 1250 of them just fit the doubles
    let l = (1.0 - c * c).sqrt().log2();
    let s: Vec<f64> = (0..n).map(|i| 1000.0 + i as f64 * l).map(|e| two((e - e.floor()).exp2(), e.floor() as i32)).collect();
    let a = mat(n, n, |i, j| s[i] * (1.0 - 1e-6 * j as f64) * if i == j { 1.0 } else if i < j { -c } else { 0.0 });
    let w = strong_rrqr(&a, Pick::Rank(n - 1), Options::with_f(f64::INFINITY), &never);
    assert_eq!(w.err(), Some(RqError::Overflow));
    if !full(true, false) {
        return;
    }
    let x = strong_rrqr(&a, Pick::Rank(n - 1), Options::with_f(2.0), &never).unwrap();
    println!("{:?}", x.quality());
    assert!(x.quality().strong && x.quality().swaps > 0 && x.t().data().iter().all(|t| t.abs() <= 2.0 + 1e-9));
    let d = interp(&a, Pick::Rank(n - 1), Options::default(), &never).unwrap();
    assert!(d.error.rel < 1e-15);
}
