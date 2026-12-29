//! Entries near the ends of the range of doubles, and values that span it.
mod common;
use common::*;
use svd_check::{count_below, verify_bidiagonal};
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, singular_values, svd, Mat, Method, Side, SvdError, Vectors, C64};

const FORMS: [(Side, bool); 4] = [(Side::Upper, false), (Side::Lower, false), (Side::Upper, true), (Side::Lower, true)];

/// The relative error SPEC.md allows (measured, see there): 60 n u.
fn rel(n: usize) -> f64 {
    30.0 * n as f64 * EPS
}
/// All four forms against the counts.
fn relative(name: &str, d: &[f64], e: &[f64]) {
    for (side, vectors) in FORMS {
        let s = bidiagonal_svd(d, e, side, vectors, Method::QrIteration, &never).unwrap().s;
        let n = d.len();
        // the floor of SPEC.md: under it a value has no relative error to speak of, but it must really be under it
        let floor = f64::MIN_POSITIVE.max(1e-290 * s[0]);
        let k = s.iter().take_while(|x| **x >= floor).count();
        assert!(count_below(d, e, floor * (1.0 + 1e-9)) >= n - k, "{name}");
        if k == n {
            verify_bidiagonal(d, e, &s, rel(n)).unwrap_or_else(|x| panic!("{name} {side:?} {vectors}: {x}"));
        }
        for (i, x) in s[..k].iter().enumerate() {
            let c = |f: f64| count_below(d, e, x * f);
            assert!(c(1.0 - rel(n)) <= n - 1 - i && c(1.0 + rel(n)) >= n - i, "{name} {side:?} {vectors} {n}: s[{i}] = {x:e}");
        }
    }
}

/// The first review's 3 x 3: s_2 is 1.39185e-305, and 1.38580e-305 came back.
#[test]
fn small_values_of_a_tiny_bidiagonal() {
    for last in [1e-135, 1e-100, 1e-20] {
        let d = [8.686938329501414e-306, 1.3858023350560177e-305, last];
        let e = [1.012832623849973e-306, 6.317611169140204e-304];
        relative("review", &d, &e);
        for (side, vectors) in FORMS {
            let s = bidiagonal_svd(&d, &e, side, vectors, Method::QrIteration, &never).unwrap().s;
            assert!((s[1] / 1.39185e-305 - 1.0).abs() < 1e-5, "{:e}", s[1]);
        }
    }
}

#[test]
fn relative_accuracy_at_every_scale() {
    let mut r = Rng(31);
    // sizes over 5 orders of magnitude, the largest from 1e-305 to 1e305
    for at in [-305, -300, -200, -160, -100, 0, 100, 160, 200, 300, 305] {
        for n in [2, 3, 10, 60, 200] {
            let mut one = |_| 10f64.powf(at as f64 - if at < -300 { 1.5 } else { 5.0 } * r.f());
            let (d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(&mut one).collect(), (1..n).map(&mut one).collect());
            relative(&format!("1e{at} n {n}"), &d, &e);
        }
    }
    // the review's: n = 60, 10^uniform(-306.5, -301), one entry far above
    for (k, top) in [(0, 1e-135), (30, 1e-100), (59, 1e-20), (17, 1.0), (0, 1e100)] {
        let mut one = |_| 10f64.powf(-306.5 + 5.5 * r.f());
        let (mut d, e): (Vec<f64>, Vec<f64>) = ((0..60).map(&mut one).collect(), (1..60).map(&mut one).collect());
        d[k] = top;
        relative(&format!("top {top:e}"), &d, &e);
    }
}
fn wide_range(n: usize, seed: u64, lo: f64, hi: f64) {
    let mut r = Rng(seed);
    let mut one = |_| 10f64.powf(lo + (hi - lo) * r.f());
    let (d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(&mut one).collect(), (1..n).map(&mut one).collect());
    relative(&format!("1e{lo} to 1e{hi}"), &d, &e);
}
/// The review's: n = 800, 10^uniform(-305, -135); and others of its kind.
#[test]
fn relative_accuracy_across_the_range() {
    wide_range(800, 32, -305.0, -135.0);
    for seed in 33..38 {
        wide_range(100, seed, -280.0, 280.0);
        wide_range(300, seed, -307.0, 300.0);
    }
    wide_range(800, 33, -280.0, 280.0);
    wide_range(300, 34, -300.0, 0.0);
    wide_range(300, 35, 0.0, 305.0);
}

/// The families the review measured, at the bound of SPEC.md: its largest numbers were 1123 u at n = 30 and 5742 u at n = 300.
#[test]
fn relative_accuracy_grows_with_n() {
    grows(&[30, 120], 30, 2);
}
#[test]
#[ignore = "a minute"]
fn relative_accuracy_grows_with_n_all() {
    grows(&[30, 120, 300], 300, 12);
}
fn grows(sizes: &[usize], small: usize, large: usize) {
    let mut r = Rng(36);
    for &n in sizes {
        for _ in 0..if n == 30 { small } else { large } {
            let mut one = |_| (0.5 + r.f()) * 10f64.powf(-10.0 * r.f());
            let (d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(&mut one).collect(), (1..n).map(&mut one).collect());
            relative("ten orders", &d, &e);
            let (mut d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(|_| r.gauss()).collect(), (1..n).map(|_| r.gauss()).collect());
            d[n / 3] *= 1e-3;
            relative("normal", &d, &e);
        }
    }
    // the ones matrix: s_k = 2 cos(k pi / (2n + 1)), the smallest from its complement
    for n in if small < 300 { [120usize, 200, 600] } else { [120, 800, 2000] } {
        for side in [Side::Upper, Side::Lower] {
            let s = bidiagonal_svd(&vec![1.0; n], &vec![1.0; n - 1], side, false, Method::QrIteration, &never).unwrap().s;
            for (k, x) in s.iter().enumerate() {
                let y = 2.0 * ((2 * (n - k) - 1) as f64 / (2 * n + 1) as f64 * std::f64::consts::FRAC_PI_2).sin();
                assert!((x / y - 1.0).abs() < rel(n), "{n} {k}: {x} {y}");
            }
        }
    }
    // a zero on the diagonal: one value is exactly 0
    let (mut d, e): (Vec<f64>, Vec<f64>) = ((0..120).map(|_| r.gauss()).collect(), (1..120).map(|_| r.gauss()).collect());
    d[50] = 0.0;
    for (side, vectors) in FORMS {
        let s = bidiagonal_svd(&d, &e, side, vectors, Method::QrIteration, &never).unwrap().s;
        assert!(s[119] <= 1e-300 && s[118] > 1e-7, "{:e} {:e}", s[118], s[119]);
        for (i, x) in s[..119].iter().enumerate() {
            let c = |f: f64| count_below(&d, &e, x * f);
            assert!(c(1.0 - rel(120)) <= 119 - i && c(1.0 + rel(120)) >= 120 - i, "{side:?} {vectors} s[{i}]");
        }
    }
}

/// The second review's search for bad matrices: 540 u off, c = 135 where random matrices stay under 60. SPEC.md quotes it.
#[test]
fn a_hard_bidiagonal() {
    let d = [0.601583720393953, 0.009315632857529855, 2.3026242630552214, 0.14748911349883875];
    let e = [1.6061075102701772e-5, 2.1481623248694084, 0.014019217328202905];
    for (side, vectors) in FORMS {
        let s = bidiagonal_svd(&d, &e, side, vectors, Method::QrIteration, &never).unwrap().s;
        verify_bidiagonal(&d, &e, &s, 164.0 * 4.0 * EPS / 2.0).unwrap();
    }
}

const M: f64 = 1.5e308;

/// Matrices whose norm is over the largest double. Their condition number is an ordinary
/// number, and NumPy gets it wrong.
#[test]
fn the_norm_overflows() {
    // (name, matrix, condition number, whether s_1 is over the largest double)
    let ones = build(3, 3, |_, _| 1.7e308);
    let had = Mat::new(2, 2, vec![M, M, M, -M]).unwrap();
    let row = Mat::new(1, 2, vec![M, M]).unwrap();
    let three = Mat::new(3, 3, vec![M, M, 0.0, M, -M, 0.0, 0.0, 0.0, 1e300]).unwrap();
    let cases = [
        ("ones", ones, f64::INFINITY, true),
        ("hadamard", had, 1.0, true),
        ("row", row, 1.0, true),
        ("three", three, M / 1e300 * 2f64.sqrt(), true),
        ("diagonal", Mat::new(2, 2, vec![1.7e308, 0.0, 0.0, 1.0]).unwrap(), 1.7e308, false),
    ];
    for (name, a, cond, over) in &cases {
        for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
            let r = svd(a, Vectors::Full, me, &never).unwrap();
            assert_eq!(r.s[0].is_infinite(), *over, "{name}");
            assert!(r.s.iter().all(|x| *x >= 0.0) && r.u.unwrap().data().iter().chain(r.v.unwrap().data()).all(|x| x.is_finite()));
        }
        for c in [numpy_cond(a, false, &never).unwrap(), matlab_cond(a, &never).unwrap()] {
            assert!(if cond.is_infinite() { c > 1e15 } else { (c / cond - 1.0).abs() < 1e-14 }, "{name}: {c:e}");
        }
        assert!((r_kappa(a, &never).unwrap() / cond - 1.0).abs() < 1e-14 || cond.is_infinite());
    }
    // complex: |1.7e308 (1 + i)| itself overflows
    let c = build(3, 3, |_, _| C64::new(1.7e308, 1.7e308));
    let r = svd(&c, Vectors::Full, Method::DivideAndConquer, &never).unwrap();
    assert!(r.s[0].is_infinite() && r.u.unwrap().data().iter().chain(r.v.unwrap().data()).all(|x| x.re.is_finite() && x.im.is_finite()));
}

#[test]
fn the_smallest_matrices() {
    let a = Mat::new(2, 2, vec![5e-324, 0.0, 0.0, 1e-323]).unwrap();
    assert_eq!(numpy_cond(&a, false, &never), Ok(2.0));
}

/// A 2^e has the vectors of A, and its values times 2^e.
#[test]
fn a_power_of_two_changes_nothing() {
    let mut r = Rng(37);
    for e in [-997, -531, 531, 997, 1015] {
        let f = 2f64.powi(e);
        for (m, n) in [(3, 3), (12, 7), (7, 12), (40, 40), (90, 30)] {
            // rank min(m, n) - 1
            let mut b = random::<f64>(&mut r, m, n).into_data();
            for i in 0..if m >= n { m } else { n } {
                if m >= n {
                    b[i] = b[i + m];
                } else {
                    b[i * m] = b[i * m + 1];
                }
            }
            let g = b.iter().fold(0.0f64, |a, x| a.max(x.abs()));
            // (scaled to [1/2, 1), for a like start)
            b.iter_mut().for_each(|x| *x /= g * 1.01);
            let a = Mat::new(m, n, b.clone()).unwrap();
            let c = Mat::new(m, n, b.iter().map(|x| x * f).collect()).unwrap();
            let k = m.min(n);
            for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
                let (x, y) = (svd(&a, Vectors::Full, me, &never).unwrap(), svd(&c, Vectors::Full, me, &never).unwrap());
                good("scaled", &c, &y, Vectors::Full, tol(m, n));
                assert!(x.s.iter().zip(&y.s).all(|(x, y)| (x * f - y).abs() <= 8.0 * k as f64 * EPS * f * a.data().len() as f64), "{me:?} 2^{e}");
            }
        }
    }
    assert_eq!(singular_values(&Mat::new(1, 1, vec![-f64::MAX]).unwrap(), &never), Ok(vec![f64::MAX]));
}

#[test]
fn kappa_skips_zeros() {
    let a = build(3, 3, |i, j| if i == j { [2.0, 1.0, 0.0][i] } else { 0.0 });
    assert_eq!((r_kappa(&a, &never), numpy_cond(&a, false, &never)), (Ok(2.0), Ok(f64::INFINITY)));
    let z = build(3, 2, |_, _| 0.0);
    // (known from a run of R only, SPEC.md: 0 for a zero matrix, an error for an empty one)
    assert_eq!(r_kappa(&z, &never), Ok(0.0));
    assert_eq!(r_kappa(&build(1, 1, |_, _| 0.0), &never), Ok(0.0));
    assert_eq!(r_kappa(&build(0, 2, |_, _| 0.0), &never), Err(SvdError::Empty));
}
