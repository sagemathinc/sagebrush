//! What the checker must refuse, and that it accepts the right answers beside them, at seven scales.
use rrqr_check::*;

fn mk(r: usize, c: usize, rows: &[f64], f: f64) -> M {
    let d: Vec<Z> = (0..c).flat_map(|j| (0..r).map(move |i| (rows[i * c + j] * f, 0.0))).collect();
    M::new(r, c, &d).unwrap()
}
const SCALES: [f64; 7] = [1.0, 1e-300, 1e-160, 1e160, 1e300, 1e307, 1e-307];
const T: f64 = 1e-13;

// A = [a, b, c] with a = (3, 4, 0), b = (0, 0, 2), c = a / 2 + b / 4: rank 2, J = (0, 1), T = (1/2, 1/4)
const A: [f64; 9] = [3.0, 0.0, 1.5, 4.0, 0.0, 2.0, 0.0, 2.0, 0.5];
const ZERO: Claim = Claim { fro: 0.0, rel: 0.0, estimate: 0.0 };

#[test]
fn coefficients_and_indices() {
    for f in SCALES {
        let a = mk(3, 3, &A, f);
        let good = mk(2, 1, &[0.5, 0.25], 1.0);
        coefficients(&a, &[0, 1, 2], 2, &good, 1.0, T).unwrap();
        interp_error(&a, &[0, 1, 2], 2, &good, ZERO, T).unwrap();
        // an index twice, one out of range, one missing
        for idx in [&[0usize, 0, 2][..], &[0, 1, 3], &[0, 1], &[1, 1, 1]] {
            assert!(coefficients(&a, idx, 2, &good, 1.0, T).is_err());
            assert!(interp_error(&a, idx, 2, &good, ZERO, T).is_err());
        }
        // T for the other order of J, and for another J: columns 0 and 2 chosen, b = 4 c - 2 a
        assert!(coefficients(&a, &[1, 0, 2], 2, &good, 1.0, T).is_err());
        assert!(interp_error(&a, &[1, 0, 2], 2, &good, ZERO, T).is_err());
        let other = mk(2, 1, &[-2.0, 4.0], 1.0);
        coefficients(&a, &[0, 2, 1], 2, &other, 4.0, T).unwrap();
        assert!(coefficients(&a, &[0, 1, 2], 2, &other, 4.0, T).is_err());
        // an entry over f, by little
        assert!(coefficients(&a, &[0, 2, 1], 2, &other, 3.999999, T).is_err());
        assert!(coefficients(&a, &[0, 2, 1], 2, &other, f64::NAN, T).is_err());
        // T a little wrong, its sign, its shape
        for t in [[0.5 + 1e-11, 0.25], [0.5, 0.25 - 1e-11], [-0.5, 0.25], [0.0, 0.0]] {
            assert!(coefficients(&a, &[0, 1, 2], 2, &mk(2, 1, &t, 1.0), 1.0, T).is_err(), "{t:?} at {f:e}");
            assert!(interp_error(&a, &[0, 1, 2], 2, &mk(2, 1, &t, 1.0), ZERO, T).is_err());
        }
        assert!(coefficients(&a, &[0, 1, 2], 2, &mk(1, 2, &[0.5, 0.25], 1.0), 1.0, T).is_err());
        // T is right for the wrong error
        let n = a.norm().over(Ext::new(f, 0));
        for (x, r) in [(1e-3, 1e-3 / n), (1.0, 0.0), (0.0, 1e-3), (f64::NAN, 0.0), (f64::INFINITY, 0.0), (0.0, f64::NAN), (-1.0, 0.0)] {
            assert!(interp_error(&a, &[0, 1, 2], 2, &good, Claim { fro: x * f, rel: r, estimate: 0.0 }, T).is_err(), "{x} {r}");
        }
    }
    for x in [f64::NAN, f64::INFINITY] {
        assert!(M::new(1, 1, &[(x, 0.0)]).is_err() && M::new(1, 1, &[(0.0, x)]).is_err());
    }
}
#[test]
fn errors_claimed() {
    // k = 1 of diag(4, 3): the error is 3
    for f in SCALES {
        let a = mk(2, 2, &[4.0, 0.0, 0.0, 3.0], f);
        let t = mk(1, 1, &[0.0], 1.0);
        let c = |fro: f64, rel: f64, estimate: f64| interp_error(&a, &[0, 1], 1, &t, Claim { fro: fro * f, rel, estimate: estimate * f }, T);
        c(3.0, 0.6, 3.0).unwrap();
        c(3.0, 0.6, 1.0).unwrap();
        // the estimate over the 2-norm, or far under it; a smaller error than there is; the norm of something else
        for (x, y, z) in [(3.0, 0.6, 3.1), (3.0, 0.6, 0.5), (3.0, 0.6, f64::NAN), (2.9, 0.58, 2.9), (0.0, 0.0, 0.0), (3.0, 0.7, 3.0), (5.0, 1.0, 3.0)] {
            assert!(c(x, y, z).is_err(), "{x} {y} {z} at {f:e}");
        }
    }
}
#[test]
fn factorizations_and_bounds() {
    for f in SCALES {
        // A = Q R, Q a rotation by (3, 4) / 5
        let q = mk(2, 2, &[0.6, -0.8, 0.8, 0.6], 1.0);
        let a = mk(2, 2, &[3.0, 0.6 - 1.6, 4.0, 0.8 + 1.2], f);
        let (r11, r12, r22) = (mk(1, 1, &[5.0], f), mk(1, 1, &[1.0], f), mk(1, 1, &[2.0], f));
        let go = |q: &M, r11: &M, r12: &M, r22: &M, p: &[usize]| factorization(&a, &Parts { q, r11, r12, r22, p }, T);
        go(&q, &r11, &r12, &r22, &[0, 1]).unwrap();
        for p in [[1, 0], [0, 0], [0, 2]] {
            assert!(go(&q, &r11, &r12, &r22, &p).is_err());
        }
        assert!(go(&mk(2, 2, &[0.6, -0.8, 0.8, 0.6 + 1e-11], 1.0), &r11, &r12, &r22, &[0, 1]).is_err());
        assert!(go(&q, &mk(1, 1, &[5.0 + 1e-10], f), &r12, &r22, &[0, 1]).is_err());
        assert!(go(&q, &r11, &mk(1, 1, &[-1.0], f), &r22, &[0, 1]).is_err());
        assert!(go(&q, &r11, &r12, &mk(1, 1, &[2.0], f * 0.5), &[0, 1]).is_err());
        // a wrong small column beside a large one
        let b = mk(2, 2, &[1.0, 1e-20, 0.0, 1e-20], f);
        let id = mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0);
        let g = |x: f64| factorization(&b, &Parts { q: &id, r11: &mk(1, 1, &[1.0], f), r12: &mk(1, 1, &[1e-20], f), r22: &mk(1, 1, &[x], f), p: &[0, 1] }, T);
        if f > 1e-280 {
            g(1e-20).unwrap();
            assert!(g(1.001e-20).is_err());
        }
        // the inequalities: diag(100, 1) with its small column chosen
        let f = if f > 1e300 { f / 100.0 } else { f };
        let d = mk(2, 2, &[100.0, 0.0, 0.0, 1.0], f);
        let (big, small) = (mk(1, 1, &[100.0], f), mk(1, 1, &[1.0], f));
        bounds(&d, &big, &small, 1.0, T).unwrap();
        assert!(bounds(&d, &small, &big, 1.0, T).is_err() && bounds(&d, &small, &big, 2.0, T).is_err());
        assert!(bounds(&d, &big, &big, 2.0, T).is_err() && bounds(&d, &small, &small, 2.0, T).is_err());
        assert!(bounds(&d, &big, &small, f64::NAN, T).is_err() && bounds(&d, &big, &small, f64::INFINITY, T).is_err());
        // what an interchange gains: 100, or 1 / 100
        assert!((best_interchange(&d, &[1, 0], 1).unwrap() - 100.0).abs() < 1e-9);
        assert!((best_interchange(&d, &[0, 1], 1).unwrap() - 0.01).abs() < 1e-9);
        assert!(best_interchange(&mk(2, 2, &[1.0, 1.0, 0.0, 0.0], f), &[0, 1], 2).is_err());
    }
}
#[test]
fn two_sided() {
    // A = (1, 2)^T (1, 3) with the core A[1, 1] = 6
    for f in SCALES {
        let a = mk(2, 2, &[1.0, 3.0, 2.0, 6.0], f);
        let (core, s, t) = (mk(1, 1, &[6.0], f), mk(1, 1, &[0.5], 1.0), mk(1, 1, &[1.0 / 3.0], 1.0));
        skeleton(&a, &[1, 0], &[1, 0], &core, &s, &t, 1.0, ZERO, T).unwrap();
        assert!(skeleton(&a, &[0, 1], &[1, 0], &core, &s, &t, 1.0, ZERO, T).is_err());
        assert!(skeleton(&a, &[1, 1], &[1, 0], &core, &s, &t, 1.0, ZERO, T).is_err());
        // a core that isn't A's, by a few bits
        assert!(skeleton(&a, &[1, 0], &[1, 0], &mk(1, 1, &[6.00000000000001], f), &s, &t, 1.0, ZERO, T).is_err());
        assert!(skeleton(&a, &[1, 0], &[1, 0], &core, &t, &s, 1.0, ZERO, T).is_err());
        // S = T = 0 with its own error said rightly: sqrt(14), 2-norm (7 + sqrt(13))^(1/2) = 3.2566; and one of them wrong
        let n = a.norm().over(Ext::new(f, 0));
        let own = Claim { fro: 14f64.sqrt() * f, rel: 14f64.sqrt() / n, estimate: 3.0 * f };
        let no = mk(1, 1, &[0.0], 1.0);
        let e = skeleton(&a, &[1, 0], &[1, 0], &core, &no, &no, 1.0, own, T).unwrap_err();
        assert!(e.starts_with("T: "), "{e}");
        // (S = 0, T right: what is left is A's first row, (3, 1))
        let e = skeleton(&a, &[1, 0], &[1, 0], &core, &no, &t, 1.0, Claim { fro: 10f64.sqrt() * f, rel: 10f64.sqrt() / n, estimate: 3.0 * f }, T).unwrap_err();
        assert!(e.starts_with("S: "), "{e}");
        // the core A[0, 0]: S = 2, T = 3 are right and over f = 2
        let (core, s, t) = (mk(1, 1, &[1.0], f), mk(1, 1, &[2.0], 1.0), mk(1, 1, &[3.0], 1.0));
        skeleton(&a, &[0, 1], &[0, 1], &core, &s, &t, 3.0, ZERO, T).unwrap();
        assert!(skeleton(&a, &[0, 1], &[0, 1], &core, &s, &t, 2.0, ZERO, T).is_err());
    }
}
/// R11 = 2, R12 = 1, R22 = 3: W = r = 1/2, rho = (1/4 + 9/4)^(1/2), and a triangle of 2 x 2 with W = (1/2, 1), complex too.
#[test]
fn strong_or_not() {
    for f in SCALES.into_iter().filter(|f| *f < 1e307) {
        let (r11, r12, r22) = (mk(1, 1, &[2.0], f), mk(1, 1, &[1.0], f), mk(1, 1, &[3.0], f));
        let go = |strong, rho, g_measured, low: f64, lim| bounded(&r11, &r12, &r22, Bounded { strong, rho, g_measured, sigma_low: low * f }, lim, T);
        let (rho, g) = (2.5f64.sqrt(), 3.5f64.sqrt());
        assert!(go(true, rho, g, 2.0, 2.0).unwrap() && go(false, rho, g, 2.0, 1.5).unwrap() && go(true, rho, g, 2.0, f64::INFINITY).unwrap());
        // the flag; rho without its second part, 0, a little wrong, not a number; g and sigma_low wrong
        assert!(go(false, rho, g, 2.0, 2.0).is_err() && go(true, rho, g, 2.0, 1.5).is_err() && go(true, rho, g, 2.0, f64::NAN).is_err());
        for (r, h, l) in [(0.5, g, 2.0), (0.0, g, 2.0), (rho * (1.0 + 1e-11), g, 2.0), (f64::NAN, g, 2.0), (rho, 1.25f64.sqrt(), 2.0), (rho, f64::NAN, 2.0), (rho, g, 2.1), (rho, g, 1.9), (rho, g, 0.0), (rho, g, f64::NAN)] {
            assert!(go(true, r, h, l, 2.0).is_err(), "{r} {h} {l} at {f:e}");
        }
        // R11 = [1 i; 0 2], R12 = (1/2 + i, 2)^T: W = (1/2, 1); R11^-1 = [1 -i/2; 0 1/2], its rows' norms squared 5/4 and 1/4; R22 has no rows
        let r11 = M::new(2, 2, &[(f, 0.0), (0.0, 0.0), (0.0, f), (2.0 * f, 0.0)]).unwrap();
        let r12 = M::new(2, 1, &[(0.5 * f, f), (2.0 * f, 0.0)]).unwrap();
        let none = mk(0, 1, &[], 1.0);
        let c = |rho| Bounded { strong: true, rho, g_measured: 1.5, sigma_low: f / 1.5f64.sqrt() };
        assert!(bounded(&r11, &r12, &none, c(1.0), 1.0, T).unwrap() && bounded(&r11, &r12, &none, c(0.5), 1.0, T).is_err());
    }
    // a triangle whose W rounding errors decide isn't judged (R11^-1 = [1e16 -1e16; 0 1]), the flag is
    let (r11, r12) = (mk(2, 2, &[1e-16, 1.0, 0.0, 1.0], 1.0), mk(2, 1, &[1.0, 1.0], 1.0));
    let c = |strong| Bounded { strong, rho: 1.0, g_measured: 1.5, sigma_low: 1e-16 };
    assert!(!bounded(&r11, &r12, &mk(0, 1, &[], 1.0), c(true), 1.0, T).unwrap() && bounded(&r11, &r12, &mk(0, 1, &[], 1.0), c(false), 1.0, T).is_err());
}
#[test]
fn cur_middles() {
    // A = [2 1; 1 2], C its first column, R its first row: C^+ A R^+ = (C^H A R^H) / (|C|^2 |R|^2) = 14 / 25
    let a = |f: f64| mk(2, 2, &[2.0, 1.0, 1.0, 2.0], f);
    let e = |u: f64| ((2.0 - 4.0 * u).powi(2) + 2.0 * (1.0 - 2.0 * u).powi(2) + (2.0 - u).powi(2)).sqrt();
    for f in SCALES.into_iter().filter(|f| (1e-300..1e300).contains(f)) {
        let go = |u: f64, c: &[usize], r: &[usize], err: f64| {
            let two = singular_values(&mk(2, 2, &[2.0 - 4.0 * u, 1.0 - 2.0 * u, 1.0 - 2.0 * u, 2.0 - u], 1.0)).unwrap()[0].over(Ext::new(1.0, 0));
            cur(&a(f), c, r, &mk(1, 1, &[u], 1.0 / f), Claim { fro: err * f, rel: err / 10f64.sqrt(), estimate: 0.9 * two * f }, T)
        };
        let u = 14.0 / 25.0;
        let x = go(u, &[0], &[0], e(u)).unwrap();
        assert!(x.error <= x.by_columns.plus(x.by_rows) && x.size > Ext::ZERO);
        // the inverse of A[I, J] = 2, whose C U R meets A in that row and column, isn't the best; nor is one near it
        for v in [0.5, u + 1e-9, u - 1e-9, 0.0, 1.0 / u] {
            assert!(go(v, &[0], &[0], e(v)).is_err(), "{v}");
        }
        assert!(go(u, &[0], &[0], 0.9 * e(u)).is_err() && go(u, &[1], &[0], e(u)).is_err() && go(u, &[2], &[0], e(u)).is_err());
        assert!(cur(&a(f), &[0, 0], &[0], &mk(2, 1, &[u / 2.0, u / 2.0], 1.0 / f), Claim { fro: e(u) * f, rel: e(u) / 10f64.sqrt(), estimate: e(u) * f }, T).is_err());
    }
}
/// U made of rounding errors: C U R = 0.875 A, though its value in doubles is A. The numbers are what round 2's `cur` returned, with an error of 0.
#[test]
fn a_product_that_only_rounding_makes_right() {
    let a = mk(2, 2, &[-1.0, -3.0, -1.0, -3.0], 1.0);
    let u = mk(2, 2, &[712081624598817.8, -712081624598818.1, -2136244873796453.2, 2136244873796453.5], 1.0);
    let go = |fro: f64, rel: f64, estimate: f64| cur(&a, &[1, 0], &[0, 1], &u, Claim { fro, rel, estimate }, T);
    let n = 20f64.sqrt() / 8.0;
    go(n, 0.125, n).unwrap();
    for (x, r) in [(0.0, 0.0), (0.99 * n, 0.125), (n, 0.12), (1.01 * n, 0.125), (n, 0.13), (f64::NAN, 0.125)] {
        assert!(go(x, r, n).is_err(), "{x} {r}");
    }
    assert!(go(n, 0.125, 0.0).is_err() && go(n, 0.125, 1.01 * n).is_err());
    // the difference itself, exactly: with parts 2^-400 apart, and complex
    let one = |x: Z| M::new(1, 1, &[x]).unwrap();
    let e = exact_difference(&one((1.0, 0.0)), &one((1.0, 2f64.powi(-400))), &one((1.0, -(2f64.powi(-400)))), &one((1.0, 0.0)));
    assert_eq!(e.norm(), Ext::new(1.0, -800));
    let e = exact_difference(&one((0.0, 0.0)), &one((1e300, 0.0)), &one((1e300, 0.0)), &one((0.0, -1e-300)));
    assert!((e.norm().over(Ext::new(1e300, 0)) - 1.0).abs() < 1e-14);
    // (1 - i i = 2)
    let e = exact_difference(&one((1.0, 0.0)), &one((0.0, 1.0)), &one((1.0, 0.0)), &one((0.0, 1.0)));
    assert_eq!(e.norm(), Ext::new(2.0, 0));
}
#[test]
fn ranks_and_singular_values() {
    assert_eq!(integer_rank(&[vec![1, 2, 3], vec![2, 4, 6], vec![0, 1, 1]]), Some(2));
    assert_eq!(integer_rank(&[vec![0, 0], vec![0, 0]]), Some(0));
    assert_eq!(integer_rank(&[vec![0, 1], vec![1, 0], vec![1, 1]]), Some(2));
    assert_eq!(integer_rank(&vec![vec![i64::MAX, 1, 2], vec![3, i64::MAX, 5], vec![7, 8, i64::MAX]]), None);
    // all 3 x 3 matrices with entries -1, 0, 1: the values of A and A^H agree, and their squares add up to ||A||^2 (looked at inside)
    for code in 0..19683usize {
        let d: Vec<f64> = (0..9).map(|i| (code / 3usize.pow(i) % 3) as f64 - 1.0).collect();
        let a = mk(3, 3, &d, 1.0);
        let (s, t) = (singular_values(&a).unwrap(), singular_values(&a.adjoint()).unwrap());
        for (x, y) in s.iter().zip(&t) {
            assert!((x.over(Ext::new(1.0, 0)) - y.over(Ext::new(1.0, 0))).abs() < 1e-13, "{d:?}");
        }
        let det = d[0] * (d[4] * d[8] - d[5] * d[7]) - d[1] * (d[3] * d[8] - d[5] * d[6]) + d[2] * (d[3] * d[7] - d[4] * d[6]);
        let p = s.iter().fold(Ext::new(1.0, 0), |p, x| p.times(*x)).over(Ext::new(1.0, 0));
        assert!((p - det.abs()).abs() < 1e-13, "{d:?}");
    }
}
