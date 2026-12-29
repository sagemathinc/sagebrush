//! Exact integer matrices that have zeros, or true singular values near an SVD's error, known but in the last test: every method, with and without vectors, is off by at most a small
//! multiple of max(m, n) eps s_1, and the factors pass the check. (The matrices are those of the reviews of the rank functions that this version leaves out.)
mod common;
use common::*;
use svd_dense::{svd, Mat, Method, Vectors, C64};

/// The values of `a` are `want`, then zeros, up to `units` max(m, n) eps s_1.
fn known<T: Entry>(what: &str, a: &Mat<T>, want: &[f64], units: f64) {
    let (m, n) = (a.rows(), a.cols());
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        for v in [Vectors::None, Vectors::Thin] {
            let r = svd(a, v, me, &never).unwrap();
            assert_eq!(r.s.len(), m.min(n));
            for (i, x) in r.s.iter().enumerate() {
                let y = want.get(i).copied().unwrap_or(0.0);
                assert!((x - y).abs() <= units * m.max(n) as f64 * EPS * want[0], "{what}, {me:?} {v:?}: s[{i}] = {x:e}, not {y:e}");
            }
            if v == Vectors::Thin {
                good(what, a, &r, v, tol(m, n));
            }
        }
    }
}
fn turned<T: Entry>(a: &Mat<T>) -> Mat<T> {
    build(a.cols(), a.rows(), |i, j| a.get(j, i).unwrap().conj())
}

/// x y^H, of one value |x| |y|: a computed second one was up to 3.3 eps s_1 until 7bcee16c91e441ab.
#[test]
fn small_matrices_of_rank_one() {
    type P = &'static [(f64, f64)];
    let cases: [(P, P); 9] = [
        (&[(1.0, -1.0), (6.0, 4.0), (7.0, 9.0)], &[(-7.0, 0.0), (5.0, -2.0)]),
        (&[(-1.0, 0.0), (1.0, -5.0), (6.0, 5.0)], &[(-8.0, -4.0), (-8.0, 5.0)]),
        (&[(1.0, 2.0), (-3.0, -3.0), (1.0, -1.0)], &[(2.0, 3.0), (1.0, 3.0), (-2.0, -2.0)]),
        (&[(0.0, 1.0), (-2.0, 3.0), (2.0, -3.0)], &[(-3.0, 2.0), (2.0, -3.0), (1.0, 0.0)]),
        (&[(-1.0, -1.0), (2.0, 4.0)], &[(-5.0, 4.0), (8.0, 9.0)]),
        (&[(-2.0, 2.0), (-7.0, -7.0)], &[(6.0, 5.0), (-3.0, -9.0)]),
        (&[(0.0, 0.0), (-1.0, 0.0), (5.0, 0.0)], &[(2.0, 0.0), (-1.0, 0.0), (-6.0, 0.0)]),
        (&[(0.0, 0.0), (1.0, 0.0), (5.0, 0.0)], &[(-1.0, 0.0), (1.0, 0.0), (6.0, 0.0)]),
        (&[(1.0, 0.0), (1.0, 0.0), (-8.0, 0.0)], &[(5.0, 0.0), (-6.0, 0.0), (1.0, 0.0)]),
    ];
    for (x, y) in cases {
        let z = |p: (f64, f64)| C64::new(p.0, p.1);
        let size = |x: P| x.iter().map(|p| p.0 * p.0 + p.1 * p.1).sum::<f64>().sqrt();
        let a = build(x.len(), y.len(), |i, j| z(x[i]) * z(y[j]));
        let s = size(x) * size(y);
        known(&format!("{x:?} {y:?}"), &a, &[s], 1.0);
        known(&format!("{x:?} {y:?} turned"), &turned(&a), &[s], 1.0);
    }
}
/// 3 x 3 of rank 2: the squares of the two values are the roots of t^2 - S t + P, S the sum of the entries' squares and P that of the 2 x 2 minors'.
#[test]
fn small_matrices_of_rank_two() {
    for x in [[[0.0, 1.0, -4.0], [1.0, 1.0, -3.0], [2.0, 1.0, -2.0]], [[-3.0, 6.0, 9.0], [3.0, 0.0, -1.0], [3.0, 6.0, 7.0]]] {
        let sum: f64 = x.iter().flatten().map(|x: &f64| x * x).sum();
        let mut minors = 0.0;
        for (i, k) in [(0, 1), (0, 2), (1, 2)] {
            for (j, l) in [(0, 1), (0, 2), (1, 2)] {
                minors += (x[i][j] * x[k][l] - x[i][l] * x[k][j]).powi(2);
            }
        }
        let t = (sum + (sum * sum - 4.0 * minors).sqrt()) / 2.0;
        let want = [t.sqrt(), (minors / t).sqrt()];
        for f in [1.0, 2f64.powi(900), 2f64.powi(-900)] {
            let a = build(3, 3, |i, j| x[i][j] * f);
            known(&format!("{x:?} times {f:e}"), &a, &want.map(|s| s * f), 1.0);
            known(&format!("{x:?} times {f:e}, turned"), &turned(&a), &want.map(|s| s * f), 1.0);
        }
    }
}
/// c everywhere, and d more in p rows and q columns: two values, by the 2 x 2 matrices of dot products (s_1^2 is their squares' sum up to a relative s_2^2 / s_1^2 < 1e-24).
#[test]
fn nearly_constant() {
    nearly(16);
}
#[test]
#[ignore = "a minute"]
fn nearly_constant_all() {
    nearly(64);
}
fn nearly(count: usize) {
    let mut r = Rng(85);
    let mut below = |n: usize| (r.next() >> 8) as usize % n;
    for t in 0..count {
        let (m, n) = [(100, 40), (40, 100), (60, 40), (50, 50), (120, 60), (100, 100), (200, 40), (300, 40)][t % 8];
        let c = [1e13, 5e13, 1e14, 2f64.powi(43), 2f64.powi(45), 255.0 * 2f64.powi(36), 1e13 + 1.0][t / 8 % 7];
        let (p, q) = [(1, 1), (2 + below(9), 2 + below(9)), (1, n / 2)][t % 3];
        let (i0, j0, d) = (below(m - p), below(n - q), 1.0 + below(9) as f64);
        let a = build(m, n, |i, j| c + if (i0..i0 + p).contains(&i) && (j0..j0 + q).contains(&j) { d } else { 0.0 });
        let (mf, nf, p, q) = (m as f64, n as f64, p as f64, q as f64);
        let s1 = (c * c * mf * nf + 2.0 * c * d * p * q + d * d * p * q).sqrt();
        let s2 = c * d * ((mf * p - p * p) * (nf * q - q * q)).sqrt() / s1;
        known(&format!("{t}: {m} x {n}, {c:e} + {d}"), &a, &[s1, s2], 0.5);
        if t % 5 == 0 {
            let z = build(m, n, |i, j| C64::new(a.get(i, j).unwrap(), a.get(i, j).unwrap()));
            known(&format!("{t}: {m} x {n}, complex"), &z, &[s1, s2].map(|s| s * 2f64.sqrt()), 0.5);
        }
    }
}
/// 17 terms, each 8 times under the one before, down to about 2e-15 s_1, and the rest 0.
#[test]
fn values_at_every_size() {
    let mut r = Rng(86);
    for (m, n) in [(60, 60), (90, 40), (40, 90), (250, 60), (60, 250)] {
        let k = 17;
        let mut f = |m: usize| -> Vec<Vec<f64>> { (0..k).map(|_| (0..m).map(|_| [1.0, -1.0][(r.next() >> 40) as usize % 2]).collect()).collect() };
        let (x, y) = (f(m), f(n));
        // (integers under 2^49)
        let a = build(m, n, |i, j| (0..k).map(|l| x[l][i] * y[l][j] * 2f64.powi(48 - 3 * l as i32)).sum::<f64>());
        for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
            let s = svd(&a, Vectors::Thin, me, &never).unwrap();
            good("every size", &a, &s, Vectors::Thin, tol(m, n));
            assert!(s.s[k] <= m.max(n) as f64 * EPS * s.s[0], "{me:?} {:e}", s.s[k] / s.s[0]);
        }
    }
}
