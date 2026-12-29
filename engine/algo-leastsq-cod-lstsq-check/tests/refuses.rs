//! What the checker must refuse, and that it accepts the right answers beside them, at five scales.
use lstsq_check::*;

fn mk(r: usize, c: usize, rows: &[f64], f: f64) -> M {
    let mut d = Vec::new();
    for j in 0..c {
        for i in 0..r {
            d.push((rows[i * c + j] * f, 0.0));
        }
    }
    M::new(r, c, &d).unwrap()
}
const SCALES: [f64; 7] = [1.0, 1e-300, 1e-160, 1e160, 1e300, 1e307, 1e-307];
const T: f64 = 1e-13;

#[test]
fn solutions() {
    // A = [1 1; 1 1], b = (1, 3): (1, 1) is the solution of least norm
    let h = 0.5f64.sqrt();
    for f in SCALES {
        for g in SCALES {
            let a = mk(2, 2, &[1.0, 1.0, 1.0, 1.0], f);
            let b = mk(2, 1, &[1.0, 3.0], g);
            // x = g / f (1, 1), where that's in range
            let k = g / f;
            if !(1e-280..1e280).contains(&k) {
                continue;
            }
            let (q1, null) = (mk(2, 1, &[h, h], 1.0), mk(2, 1, &[h, -h], 1.0));
            let x = |p: f64, q: f64| mk(2, 1, &[p, q], k);
            solution(&a, &b, &x(1.0, 1.0), T).unwrap();
            min_norm(&a, &b, &x(1.0, 1.0), &q1, &null, T).unwrap();
            // a null vector added: still least squares, but not of least norm
            for d in [1.0, 1e-6, 1e-11] {
                solution(&a, &b, &x(1.0 + d, 1.0 - d), T).unwrap();
                assert!(min_norm(&a, &b, &x(1.0 + d, 1.0 - d), &q1, &null, T).is_err());
            }
            // the basic solution
            assert!(min_norm(&a, &b, &x(2.0, 0.0), &q1, &null, T).is_err());
            // not least squares; and answers that are off by powers of ten
            for (p, q) in [(1.0 + 1e-10, 1.0), (0.0, 0.0), (1e-9, 1e-9), (1e9, 1e9), (-1.0, -1.0)] {
                assert!(solution(&a, &b, &x(p, q), T).is_err(), "{p} at {f:e}, {g:e}");
                assert!(min_norm(&a, &b, &x(p, q), &q1, &null, T).is_err());
            }
            // a wrong null space, a wrong range, a basis that isn't one
            assert!(min_norm(&a, &b, &x(1.0, 1.0), &q1, &q1, T).is_err());
            assert!(min_norm(&a, &b, &x(1.0, 1.0), &null, &null, T).is_err());
            assert!(min_norm(&a, &b, &x(1.0, 1.0), &mk(2, 1, &[1.0, 1.0], 1.0), &null, T).is_err());
        }
    }
    // x = 0 is right only if b is orthogonal to the range
    let a = mk(2, 1, &[1.0, 1.0], 1e-200);
    solution(&a, &mk(2, 1, &[1.0, -1.0], 1e200), &mk(1, 1, &[0.0], 1.0), T).unwrap();
    assert!(solution(&a, &mk(2, 1, &[1.0, -1.0 + 1e-9], 1e200), &mk(1, 1, &[0.0], 1.0), T).is_err());
    // not finite
    for x in [f64::NAN, f64::INFINITY] {
        assert!(M::new(1, 1, &[(x, 0.0)]).is_err());
        assert!(M::new(1, 1, &[(0.0, x)]).is_err());
    }
}
#[test]
fn factorizations() {
    // A = Q R with the rotation (3, 4) / 5; the first column is the longer
    for f in SCALES {
        let q = mk(2, 2, &[0.6, -0.8, 0.8, 0.6], 1.0);
        let r = mk(2, 2, &[5.0, 1.0, 0.0, 2.0], f);
        let a = mk(2, 2, &[3.0, 0.6 - 1.6, 4.0, 0.8 + 1.2], f);
        qr(&a, &q, &r, &[0, 1], T).unwrap();
        pivots(&r, 1e-9, 0.0).unwrap();
        for (x, y, p) in [
            (&q, &r, [1, 0]),
            (&q, &r, [0, 0]),
            (&mk(2, 2, &[0.6, -0.8, 0.8, 0.6 + 1e-11], 1.0), &r, [0, 1]),
            (&q, &mk(2, 2, &[5.0, 1.0, 0.0, 2.0 + 1e-11], f), [0, 1]),
            (&q, &mk(2, 2, &[5.0, 1.0, 1e-14, 2.0], f), [0, 1]),
            (&q, &mk(2, 2, &[5.0, 1.0, 0.0, 2.0], f * 0.5), [0, 1]),
        ] {
            assert!(qr(&a, x, y, &p, T).is_err());
        }
        assert!(pivots(&mk(2, 2, &[1.0, 3.0, 0.0, 2.0], f), 1e-9, 0.0).is_err());
        assert!(pivots(&mk(2, 3, &[5.0, 1.0, 1.0, 0.0, 1.0, 1.1], f), 1e-9, 0.0).is_err());
        assert!(pivots(&mk(2, 2, &[0.0, 0.0, 0.0, 1.0], f), 1e-9, 0.0).is_err());
        // a small column wrong beside a large one: each column is judged by its own size
        let two = |x: f64| M::new(2, 2, &[(1.0, 0.0), (0.0, 0.0), (0.0, 0.0), (x, 0.0)]).unwrap();
        let i = mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0);
        qr(&two(1e-200), &i, &two(1e-200), &[0, 1], T).unwrap();
        assert!(qr(&two(1e-200), &i, &two(2e-200), &[0, 1], T).is_err());
    }
}
#[test]
fn decompositions() {
    // diag(3, 1e-9) at rank 1 drops 1e-9
    for f in SCALES {
        let i = mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0);
        let a = mk(2, 2, &[3.0, 0.0, 0.0, 1e-9], f);
        let t = mk(1, 1, &[3.0], f);
        let c = CodParts { q: &i, t: &t, z: &i, p: &[0, 1] };
        let e = |x: f64| Ext::new(x, 0).times(Ext::new(f, 0));
        cod(&a, &c, e(1e-9), T).unwrap();
        // what was dropped, kept quiet or made up
        for x in [0.0, 2e-9, 1.0] {
            assert!(cod(&a, &c, e(x), T).is_err(), "{x} at {f:e}");
        }
        let t = mk(2, 2, &[3.0, 0.0, 0.0, 0.0], f);
        assert!(cod(&a, &CodParts { q: &i, t: &t, z: &i, p: &[0, 1] }, e(1e-9), T).is_err());
        let z = mk(2, 2, &[1.0, 1e-9, 0.0, 1.0], 1.0);
        assert!(cod(&a, &CodParts { q: &i, t: &mk(1, 1, &[3.0], f), z: &z, p: &[0, 1] }, e(1e-9), T).is_err());
    }
}
#[test]
fn ranks() {
    for f in SCALES {
        let r = mk(3, 3, &[1.0, 0.5, 0.5, 0.0, 0.1, 0.05, 0.0, 0.0, 1e-9], f);
        rank(&r, 2, 1e-6, 1.0).unwrap();
        // too large by one, too small by one
        assert!(rank(&r, 3, 1e-6, 100.0).is_err());
        assert!(rank(&r, 1, 1e-6, 100.0).is_err());
        assert!(rank(&r, 0, 1e-6, 100.0).is_err());
        rank(&r, 3, 1e-12, 1.0).unwrap();
        assert!(rank(&mk(2, 2, &[1.0, 0.0, 0.0, 0.0], f), 2, 0.0, 1.0).is_err());
        // [3 0; 4 5]: singular values sqrt(45) and sqrt(5)
        let s = singular_values(&mk(2, 2, &[3.0, 0.0, 4.0, 5.0], f));
        assert!((s[0].over(Ext::new(f, 0)) / 45f64.sqrt() - 1.0).abs() < 1e-14 && (s[1].over(s[0]) * 3.0 - 1.0).abs() < 1e-14);
    }
    // graded: the small ones to full relative accuracy
    let s = singular_values(&mk(2, 2, &[1.0, 1e-200, 0.0, 1e-200], 1.0));
    assert!((s[1].over(Ext::new(1e-200, 0)) - 1.0).abs() < 1e-14);
}
/// (From the pack nu.la-strong-rrqr-id's check/, which found the defect.) A sweep that exchanged two columns isn't the last one: it may have passed over a pair.
#[test]
fn singular_values_of_small_integer_matrices() {
    for code in 0..19683usize {
        let d: Vec<f64> = (0..9).map(|i| (code / 3usize.pow(i) % 3) as f64 - 1.0).collect();
        let t: Vec<f64> = (0..9).map(|i| d[i % 3 * 3 + i / 3]).collect();
        let v = |d: &[f64]| singular_values(&mk(3, 3, d, 1.0)).iter().map(|x| x.over(Ext::new(1.0, 0))).collect::<Vec<f64>>();
        let (x, y) = (v(&d), v(&t));
        assert!(x.iter().zip(&y).all(|(x, y)| (x - y).abs() < 1e-13), "{d:?}: {x:?} {y:?}");
        // the sum of the squares, and the product: ||A||^2 and |det A|
        let det = d[0] * (d[4] * d[8] - d[5] * d[7]) - d[1] * (d[3] * d[8] - d[5] * d[6]) + d[2] * (d[3] * d[7] - d[4] * d[6]);
        let squares: f64 = d.iter().map(|x| x * x).sum();
        assert!((x.iter().map(|x| x * x).sum::<f64>() - squares).abs() < 1e-12 && (x[0] * x[1] * x[2] - det.abs()).abs() < 1e-12, "{d:?}: {x:?}");
    }
}
#[test]
fn extended_numbers() {
    let (a, b) = (Ext::new(1e300, 0), Ext::new(1e-300, 0));
    let big = a.times(a).times(a);
    assert!(b.times(b) < b && b < a && a < big && !big.at_most(a) && Ext::ZERO < b.times(b) && !b.times(b).at_most(Ext::ZERO));
    assert!((big.over(a.times(a)) / 1e300 - 1.0).abs() < 1e-15);
    assert_eq!(a.plus(b), a);
    assert_eq!(Ext::new(1.5, 3).plus(Ext::new(0.5, 3)), Ext::new(2.0, 3));
    assert_eq!(Ext::new(5e-324, 0), Ext::new(1.0, -1074));
    assert!(std::panic::catch_unwind(|| Ext::new(f64::NAN, 0)).is_err());
}

/// 2^e x
fn two(x: f64, e: i32) -> f64 {
    x * 2f64.powi(e / 2) * 2f64.powi(e - e / 2)
}
#[test]
fn small_beside_large() {
    // a wrong entry in a small column must not hide behind a large one: columns 2^p and 2^q apart, wherever they are
    let (c, s) = (0.6, 0.8);
    let q = mk(2, 2, &[c, -s, s, c], 1.0);
    let i = mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0);
    let none = mk(2, 0, &[], 1.0);
    for big in [1019, 900, 664, 300, 0, -300] {
        for small in [-1000, -900, -432, -300, 0, 300, 900] {
            for k in [1.0, -1.7, 1.3] {
                let (f, g) = (two(1.0, big), two(k, small));
                // R = [5f 3g; 0 2g], A = Q R
                let r = |y: f64, z: f64| mk(2, 2, &[5.0 * f, 3.0 * y, 0.0, 2.0 * z], 1.0);
                let a = mk(2, 2, &[3.0 * f, (3.0 * c - 2.0 * s) * g, 4.0 * f, (3.0 * s + 2.0 * c) * g], 1.0);
                qr(&a, &q, &r(g, g), &[0, 1], T).unwrap();
                for (y, z) in [(1.0, 1.0 + 1e-10), (1.0, 5.4), (1.0, 0.0), (0.0, 1.0), (1.0, -1.0), (1.0 - 1e-10, 1.0), (0.0, 0.0)] {
                    assert!(qr(&a, &q, &r(y * g, z * g), &[0, 1], T).is_err(), "2^{big} {k} 2^{small}: {y} {z}");
                }
                // two right-hand sides of Q x = b; residual norms
                let b = mk(2, 2, &[c * f, -s * g, s * f, c * g], 1.0);
                let x = |y: f64, z: f64| mk(2, 2, &[f, y, 0.0, z], 1.0);
                solution(&q, &b, &x(0.0, g), T).unwrap();
                min_norm(&q, &b, &x(0.0, g), &i, &none, T).unwrap();
                for (y, z) in [(0.0, 5.0), (0.0, 0.0), (0.0, -1.0), (0.0, 1.0 + 1e-10), (1e-10, 1.0), (0.0, 1e10)] {
                    assert!(solution(&q, &b, &x(y * g, z * g), T).is_err(), "2^{big} {k} 2^{small}: {y} {z}");
                    assert!(min_norm(&q, &b, &x(y * g, z * g), &i, &none, T).is_err());
                }
                let q1 = mk(2, 1, &[c, s], 1.0);
                residual_norms(&b, &q1, &[0.0, g.abs()], T).unwrap();
                for w in [[0.0, 0.0], [0.0, 1.1 * g.abs()], [0.0, f64::INFINITY], [1e-3 * f, g.abs()], [0.0, f64::NAN]] {
                    assert!(residual_norms(&b, &q1, &w, T).is_err() || w[1] == g.abs() && w[0] == 0.0, "{w:?}");
                }
                // ranks at tolerance 0, and singular values
                let d = mk(2, 2, &[f, 0.0, 0.0, g], 1.0);
                rank(&d, 2, 0.0, 1.0).unwrap();
                assert!(rank(&d, 1, 0.0, 1.0).is_err() && rank(&d, 0, 0.0, 1.0).is_err());
                assert!(rank(&mk(2, 2, &[f, f, 0.0, 0.0], 1.0), 2, 0.0, 1.0).is_err());
                // [f g; 0 g]: the product of the singular values is f |g|
                let v = singular_values(&mk(2, 2, &[f, g, 0.0, g], 1.0));
                let e = Ext::new(f, 0).times(Ext::new(g.abs(), 0));
                assert!((v[0].times(v[1]).over(e) - 1.0).abs() < 1e-14, "2^{big} {k} 2^{small}: {v:?}");
            }
        }
    }
    // the pivots' order, with the violation in small entries under a large first row
    let r = |x: f64| mk(3, 3, &[1e200, 1.0, 1.0, 0.0, 1e-150, 0.0, 0.0, 0.0, x], 1.0);
    pivots(&r(1e-150), 1e-9, 0.0).unwrap();
    assert!(pivots(&r(1.1e-150), 1e-9, 0.0).is_err() && pivots(&r(1.1e-150), 1e-9, 1e-152).is_err());
    // solutions with each column of A at its own size, and residual norms true of x: A = [p q; 0 q], b = (1, 1), x = (0, 1/q)
    let i = mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0);
    for (p, q) in [(1e200, 1e-220), (1e150, 1e-220), (1e100, 1e-250), (1e302, 1e-30), (1.0, 1e-250), (3.0, 0.1), (1e-250, 1e250)] {
        let (a, b, x) = (mk(2, 2, &[p, q, 0.0, q], 1.0), mk(2, 1, &[1.0, 1.0], 1.0), |y: f64, z: f64| mk(2, 1, &[y / p, z / q], 1.0));
        solution_by_columns(&a, &b, &x(0.0, 1.0), T).unwrap();
        true_residuals(&a, &b, &x(0.0, 1.0), &[0.0], T).unwrap();
        for (y, z) in [(1.0, 1.0), (1e-10, 1.0), (0.0, 0.0), (0.0, 1.0 + 1e-10), (1.0, 0.0), (0.0, -1.0)] {
            assert!(solution_by_columns(&a, &b, &x(y, z), T).is_err(), "{p:e} {q:e} {y} {z}");
            assert!(true_residuals(&a, &b, &x(y, z), &[0.0], T).is_err(), "{p:e} {q:e} {y} {z}");
            let r = ((1.0 - y - z) * (1.0 - y - z) + (1.0 - z) * (1.0 - z)).sqrt();
            true_residuals(&a, &b, &x(y, z), &[r], T).unwrap();
            assert!(true_residuals(&a, &b, &x(y, z), &[r * 1.1 + 1e-12], T).is_err() && true_residuals(&a, &b, &x(y, z), &[f64::NAN], T).is_err());
        }
    }
    for t in [f64::NAN, -1.0, f64::INFINITY] {
        assert!(rank(&i, 2, t, 1.0).is_err() && rank(&i, 2, 0.0, t).is_err());
    }
    // the allowance for underflow
    let r = |x: f64, y: f64| mk(2, 2, &[x, 0.0, 0.0, y], 1.0);
    pivots(&r(1e-322, 3e-322), 1e-9, 1e-321).unwrap();
    assert!(pivots(&r(1e-322, 3e-321), 1e-9, 1e-321).is_err() && pivots(&r(1e-322, 3e-322), 1e-9, 0.0).is_err());
}
/// What `min_norm` can't see, as its text says: a rank that is too large. `rank` refuses it.
#[test]
fn a_rank_that_is_too_large_is_for_rank() {
    let ones = mk(2, 2, &[1.0; 4], 1.0);
    let (i, none) = (mk(2, 2, &[1.0, 0.0, 0.0, 1.0], 1.0), M::new(2, 0, &[]).unwrap());
    let b = mk(2, 1, &[2.0, 2.0], 1.0);
    // (1, 1) is the solution of least norm; at rank 2 every solution passes
    for x in [[1.0, 1.0], [1000002.0, -1000000.0]] {
        min_norm(&ones, &b, &mk(2, 1, &x, 1.0), &i, &none, T).unwrap();
    }
    let h = 0.5f64.sqrt();
    assert!(min_norm(&ones, &b, &mk(2, 1, &[1000002.0, -1000000.0], 1.0), &mk(2, 1, &[h, h], 1.0), &mk(2, 1, &[h, -h], 1.0), T).is_err());
    // R of ones(2, 2) is [-r2 -r2; 0 0]; with a rounding error in the corner too
    for e in [0.0, 1e-17] {
        let r = mk(2, 2, &[-2f64.sqrt(), -2f64.sqrt(), 0.0, e], 1.0);
        rank(&r, 1, 4.5e-16, 10.0).unwrap();
        assert!(rank(&r, 2, 4.5e-16, 10.0).is_err());
    }
}
