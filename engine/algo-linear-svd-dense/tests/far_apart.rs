//! Entries up to the whole range of doubles apart: the vectors stay orthonormal, and `cond` and `kappa` see the
//! small singular values, or give an error or infinity. The second reviews' inputs are here.
mod common;
use common::*;
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, singular_values, svd, Mat, Method, Side, SvdError, Vectors, C64};

const METHODS: [Method; 3] = [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi];

fn rows<const N: usize>(a: &[[f64; N]]) -> Mat<f64> {
    build(a.len(), N, |i, j| a[i][j])
}
fn transposed(a: &Mat<f64>) -> Mat<f64> {
    build(a.cols(), a.rows(), |i, j| a.get(j, i).unwrap())
}

#[test]
fn jacobi_near_underflow() {
    let t = 5e-324;
    let p = |x: i32| 2f64.powi(x);
    let mut all = vec![
        rows(&[[p(1000), 0.0, 0.0], [0.0, p(-74), p(-74)], [0.0, 0.0, 0.0]]),
        rows(&[[1.0, 0.0, 0.0], [0.0, t, t], [0.0, 0.0, 0.0]]),
        rows(&[[1e300, 0.0, 0.0], [0.0, 1e-20, 1e-20], [0.0, 0.0, 0.0]]),
        rows(&[[1e160, 0.0, 0.0], [0.0, 1e-155, 1e-155], [0.0, 0.0, 0.0]]),
        rows(&[[1e-161, 1.5e-161, 0.0], [0.0, 3e-161, 1.0], [0.0, 0.0, 1.5e-161]]),
        // the same at the new limit: subnormal after any scaling
        rows(&[[p(1023), 0.0, 0.0], [0.0, p(-515), p(-515)], [0.0, 0.0, 0.0]]),
        rows(&[[p(1023), 0.0, 0.0], [0.0, p(-514), p(-513)], [0.0, p(-513), p(-515)]]),
    ];
    for i in 0..all.len() {
        all.push(transposed(&all[i]));
    }
    for a in &all {
        for me in METHODS {
            for v in [Vectors::Thin, Vectors::Full] {
                good("near underflow", a, &svd(a, v, me, &never).unwrap(), v, tol(3, 3));
            }
        }
    }
}

/// Rows and columns graded, single entries anywhere, over 600 decades.
fn spanning<T: Entry>(seed: u64, count: usize) {
    let mut r = Rng(seed);
    let mut over = 0;
    for t in 0..count {
        let (m, n) = if t % 20 == 0 { (30 + (r.next() % 40) as usize, 30 + (r.next() % 40) as usize) } else { (1 + (r.next() % 9) as usize, 1 + (r.next() % 9) as usize) };
        let mut size = |k: usize| (0..k).map(|_| 600.0 * r.f()).collect::<Vec<f64>>();
        let (a, b) = (size(m), size(n));
        let kind = t % 4;
        let a = build(m, n, |i, j| {
            let d = match kind {
                0 => a[i],
                1 => b[j],
                2 => (a[i] + b[j]) / 2.0,
                _ => 600.0 * r.f(),
            };
            let f = 10f64.powf(300.0 - d);
            if r.next() % 4 == 0 {
                T::default()
            } else {
                T::two(r.gauss() * f, r.gauss() * f)
            }
        });
        for me in METHODS {
            let v = if t % 3 == 0 { Vectors::Full } else { Vectors::Thin };
            let s = svd(&a, v, me, &never).unwrap();
            over += (s.fallback && me == Method::Jacobi) as usize;
            assert!(!s.fallback || me == Method::Jacobi);
            good(&format!("spanning {seed} {t} {me:?}"), &a, &s, v, tol(m, n));
        }
    }
    println!("{over} of {count} handed over");
}
#[test]
fn six_hundred_decades() {
    spanning::<f64>(51, 300);
    spanning::<C64>(53, 150);
}
#[test]
#[ignore = "a minute"]
fn six_hundred_decades_all() {
    spanning::<f64>(51, 6000);
    spanning::<f64>(52, 6000);
    spanning::<C64>(53, 3000);
}

/// diag(x) with its rows and columns moved about.
fn moved(x: &[f64], shift: usize) -> Mat<f64> {
    let n = x.len();
    build(n, n, |i, j| if (i + shift) % n == j { x[i] } else { 0.0 })
}

#[test]
fn cond_and_kappa_reach_small_values() {
    for (big, small) in [(1e300, 1e-30), (1e200, 1e-200), (1e200, 1e-130), (1e100, 1e-250), (1.0, 5e-324), (1e140, 1e-300), (1e308, 1e-130)] {
        // 2 x 2; and 30 x 30, over the size where divide and conquer takes over, with and without a zero
        for (n, zeros) in [(2, 0), (3, 1), (30, 0), (30, 1), (41, 5)] {
            let mut x = vec![big; n - 1 - zeros];
            x.push(small);
            x.extend(vec![0.0; zeros]);
            for shift in [0, 1, n / 2] {
                let a = moved(&x, shift);
                let ratio = big / small;
                let k = r_kappa(&a, &never).unwrap();
                assert!(k == ratio || (k / ratio - 1.0).abs() < 1e-14, "{big:e} {small:e}: {k:e}");
                let want = if zeros > 0 { f64::INFINITY } else { ratio };
                for k in [numpy_cond(&a, false, &never).unwrap(), matlab_cond(&a, &never).unwrap()] {
                    assert!(k == want || (k / want - 1.0).abs() < 1e-14, "{big:e} {small:e}: {k:e}");
                }
                let c = numpy_cond(&a, true, &never).unwrap();
                let want = if zeros > 0 { 0.0 } else { small / big };
                assert!((c - want).abs() <= 1e-14 * want + 5e-324, "{c:e} {want:e}");
            }
        }
    }
    assert_eq!(singular_values(&moved(&[1e-30, 1e300], 0), &never), Ok(vec![1e300, 1e-30]));
}

/// Further apart than the scaled problem can hold: an answer only where it is sure.
#[test]
fn out_of_reach_is_an_error() {
    let c = &never;
    for n in [2usize, 30] {
        let mut x = vec![1e308; n - 1];
        x.push(1e-308);
        let a = moved(&x, 1);
        assert_eq!(r_kappa(&a, c), Err(SvdError::Range));
        assert_eq!((numpy_cond(&a, false, c), matlab_cond(&a, c), numpy_cond(&a, true, c)), (Ok(f64::INFINITY), Ok(f64::INFINITY), Ok(0.0)));
    }
    // the small entry beside a large one
    let a = rows(&[[1e308, 1e-308], [0.0, 1e308]]);
    assert_eq!(r_kappa(&a, c), Ok(1.0));
}

/// Known from a run of R only (SPEC.md): a zero matrix has kappa 0; an extent of zero is an error everywhere.
#[test]
fn as_r_does() {
    let c = &never;
    for (m, n) in [(1, 1), (2, 2), (3, 2)] {
        let z = build(m, n, |_, _| 0.0);
        assert_eq!(r_kappa(&z, c), Ok(0.0));
    }
    for (m, n) in [(0, 3), (3, 0), (0, 0)] {
        let z = build(m, n, |_, _| 0.0);
        assert_eq!(r_kappa(&z, c), Err(SvdError::Empty));
        assert_eq!(r_svd(&z, None, None, c).unwrap_err(), SvdError::Empty);
    }
}

/// There is no Jacobi method for bidiagonal matrices: another one answers, and says so.
#[test]
fn bidiagonal_jacobi_is_flagged() {
    let d: Vec<f64> = (0..60).map(|i| 10f64.powf(-(i as f64) / 2.0)).collect();
    let e: Vec<f64> = d[..59].iter().map(|x| 0.3 * x).collect();
    for v in [false, true] {
        assert!(bidiagonal_svd(&d, &e, Side::Upper, v, Method::Jacobi, &never).unwrap().fallback);
        let r = bidiagonal_svd(&d, &e, Side::Upper, v, Method::QrIteration, &never).unwrap();
        assert!(!r.fallback && (r.s[59] / 3.00e-30 - 1.0).abs() < 0.01);
    }
}
