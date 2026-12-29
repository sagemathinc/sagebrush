//! Tall matrices whose columns are constant, whole or by groups of rows. All terms of a sum along such a column round the same way, so with running sums the error
//! grew like the number of rows (found by a review of nu.eig-rsvd; up to 7bcee16c91e441ab the residuals below were 100 times larger and more).
mod common;
use common::*;
use svd_dense::{svd, Mat, Method, Vectors, C64};

/// c in every entry (`groups` false); or c in the first column, and in the others c on one of n - 1 groups of rows: these add up to the first. The wide one is the transpose.
fn matrix<T: Entry>(m: usize, n: usize, c: T, groups: bool, wide: bool) -> Mat<T> {
    let at = |i: usize, j: usize| if !groups || j == 0 || i * (n - 1) / m == j - 1 { c } else { T::default() };
    if wide { build(n, m, |i, j| at(j, i)) } else { build(m, n, at) }
}
fn judge<T: Entry>(m: usize, n: usize, c: T, groups: bool, wide: bool) {
    let a = matrix(m, n, c, groups, wide);
    let name = format!("{m} x {n}, {c:?}, groups {groups}, wide {wide}");
    for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
        let r = svd(&a, Vectors::Thin, me, &never).unwrap();
        let q = good(&name, &a, &r, Vectors::Thin, 1000.0 * f64::EPSILON);
        assert!(q.residual < 40.0 * f64::EPSILON, "{name}, {me:?}: {:e}", q.residual);
        if !groups {
            let s1 = c.re().hypot(c.im()) * ((m * n) as f64).sqrt();
            assert!((r.s[0] / s1 - 1.0).abs() < 20.0 * f64::EPSILON, "{name}, {me:?}: {:e}", r.s[0] / s1 - 1.0);
        }
    }
}
#[test]
fn tall_columns() {
    judge(100_000, 3, 0.1, false, false);
    judge(30_000, 3, 0.001, true, true);
    judge(20_000, 3, C64::new(0.1, 0.1), false, true);
    judge(20_000, 3, C64::new(0.1, 0.1), true, false);
}
#[test]
#[ignore = "a minute"]
fn constant_columns_of_100000_rows() {
    for wide in [false, true] {
        for c in [0.1, 255.0] {
            judge(100_000, 3, c, false, wide);
        }
        judge(30_000, 8, 0.001, false, wide);
        judge(20_000, 3, C64::new(0.1, 0.1), false, wide);
    }
}
#[test]
#[ignore = "a minute"]
fn grouped_columns_of_100000_rows() {
    for wide in [false, true] {
        for c in [0.1, 1.0] {
            judge(100_000, 3, c, true, wide);
        }
        judge(30_000, 8, 0.001, true, wide);
        judge(20_000, 3, C64::new(0.1, 0.1), true, wide);
    }
}
