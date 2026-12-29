//! Principal angles against the check's second method, exact constructions and mpmath.
mod common;
use common::*;
use la_subspace::more::{matlab_subspace, scipy_subspace_angles};
use la_subspace::{principal_angles, Angles, Mat, Scalar, Span, SvdError, C64};
use std::f64::consts::FRAC_PI_2;
use subspace_check::{angles, compare, verify_angles};

fn ours<T: Scalar>(a: &Mat<T>, b: &Mat<T>, s: Span) -> Angles {
    principal_angles(a, b, s, &never).unwrap()
}
/// The angles to `tol`, both ways round.
fn good<T: Scalar>(name: &str, a: &Mat<T>, b: &Mat<T>, span: Span, tol: f64) -> f64 {
    let (m, p, q) = (a.rows(), a.cols(), b.cols());
    let mut w = 0.0f64;
    for (a, b, p, q) in [(a, b, p, q), (b, a, q, p)] {
        let t = ours(a, b, span);
        assert_eq!((t.dim_a, t.dim_b), (p, q), "{name}");
        w = w.max(verify_angles(m, p, &z(a), q, &z(b), &t.theta, tol).unwrap_or_else(|e| panic!("{name} {m} x {p}, {q}: {e}")));
    }
    w
}
/// Orthonormal bases of two spaces of dimensions p, q, with the angles th[..min(p, q)], and p + q <= m.
fn at_angles<T: Scalar>(r: &mut Rng, m: usize, p: usize, q: usize, th: &[f64]) -> (Mat<T>, Mat<T>) {
    let n = ortho::<T>(r, m, p + q);
    let g = |i: usize, j: usize| n.get(i, j).unwrap();
    (build(m, p, g), build(m, q, |i, j| if j < p.min(q) { g(i, j).scale(th[j].cos()) + g(i, p + j).scale(th[j].sin()) } else { g(i, p + j) }))
}
const SPANS: [Span; 2] = [Span::Scipy, Span::Columns];

fn mixed<T: Scalar>(seed: u64, dims: &[(usize, usize)]) {
    let mut r = Rng(seed);
    let mut worst = 0.0f64;
    for &(p, q) in dims {
        for m in [p + q, p + q + 1, 2 * (p + q) + 7] {
            for kind in 0..6 {
                let th: Vec<f64> = (0..p.min(q))
                    .map(|j| match kind {
                        0 => 10f64.powf(-16.0 * r.f()),
                        1 => FRAC_PI_2 - 10f64.powf(-16.0 * r.f()),
                        2 => if j % 2 == 0 { 1e-10 } else { 1.2 },
                        3 => 0.0,
                        4 => FRAC_PI_2,
                        _ => 0.7854 + 1e-4 * r.gauss(),
                    })
                    .collect();
                let (x, y) = at_angles::<T>(&mut r, m, p, q, &th);
                let t = tol(m, p + q);
                worst = worst.max(good("orthonormal", &x, &y, SPANS[kind % 2], t) / t);
                // mixed columns, condition 30
                let s = |r: &mut Rng, n: usize| with_values::<T>(r, n, n, &(0..n).map(|i| if i == 0 { 1.0 } else { 1.0 / 30.0 }).collect::<Vec<_>>());
                let (a, b) = (mul(&x, &s(&mut r, p)), mul(&y, &s(&mut r, q)));
                good("mixed", &a, &b, SPANS[kind % 2], 30.0 * t);
            }
        }
    }
    println!("orthonormal: worst {worst:.3} of the bound");
}
#[test]
fn every_size_of_angle() {
    let dims = [(1, 1), (2, 1), (2, 2), (3, 5), (5, 5), (8, 3)];
    mixed::<f64>(1, &dims);
    mixed::<C64>(2, &dims);
}
/// The sweep of the reviewed rounds.
#[test]
#[ignore = "long: cargo test -- --ignored"]
fn every_size_of_angle_all_sizes() {
    let dims = [(1, 1), (2, 1), (2, 2), (3, 5), (5, 5), (8, 3), (12, 12), (20, 9)];
    mixed::<f64>(1, &dims);
    mixed::<C64>(2, &dims);
}

/// SciPy 1.18.1 gives 0 for the small angle when another is over pi/4.
#[test]
fn a_small_angle_beside_a_large_one() {
    for (s, l) in [(1e-10f64, 1.2f64), (1e-10, 0.8), (1e-9, FRAC_PI_2 - 1e-9), (3e-14, 1.0)] {
        let a = real(4, 2, &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0]);
        let b = real(4, 2, &[s.cos(), 0.0, 0.0, l.cos(), s.sin(), 0.0, 0.0, l.sin()]);
        let t = scipy_subspace_angles(&a, &b, &never).unwrap();
        assert!((t[0] - l).abs() < 5e-16 && (t[1] / s - 1.0).abs() < 1e-2 && (t[1] - s).abs() < 5e-16, "{t:?}");
        assert_eq!(matlab_subspace(&a, &b, &never).unwrap(), t[0]);
    }
}

/// Condition numbers up to 1e12: the error grows with them, and no faster.
#[test]
fn ill_conditioned_columns() {
    let mut r = Rng(3);
    for k in 0..=12 {
        let c = 10f64.powi(k);
        for (m, p, q) in [(9, 3, 3), (20, 6, 4), (40, 12, 15)] {
            let v = |n: usize| (0..n).map(|i| c.powf(-(i as f64) / (n - 1) as f64)).collect::<Vec<_>>();
            let (a, b) = (with_values::<f64>(&mut r, m, p, &v(p)), with_values::<f64>(&mut r, m, q, &v(q)));
            good("ill", &a, &b, Span::Scipy, tol(m, p) * c);
            let (a, b) = (with_values::<C64>(&mut r, m, p, &v(p)), with_values::<C64>(&mut r, m, q, &v(q)));
            good("ill complex", &a, &b, Span::Scipy, tol(m, p) * c);
        }
    }
}
/// Columns of very different length: the error is that of the columns scaled to length 1.
#[test]
fn stretched_columns() {
    let mut r = Rng(4);
    // (the last two shapes: SciPy's SVD doesn't start with a QR factorization, and loses digits)
    for (m, p, q) in [(8, 3, 2), (30, 10, 10), (50, 5, 20), (12, 10, 1), (30, 26, 1)] {
        for i in 0..6 {
            let (a, b) = (random::<C64>(&mut r, m, p), random::<C64>(&mut r, m, q));
            // (a random matrix of these shapes has a condition number under 100 or so)
            let t = 100.0 * tol(m, p + q);
            for (span, wide) in [(Span::Scipy, 8.0), (Span::Columns, 295.0)] {
                let mut stretch = |a: &Mat<C64>| {
                    let f: Vec<f64> = (0..a.cols()).map(|_| 10f64.powf(wide * (r.f() - if wide > 10.0 { 0.5 } else { 0.0 }) * if i % 2 == 0 { 1.0 } else { 0.9 })).collect();
                    map(a, |_, j, x| x.scale(f[j]))
                };
                let (a, b) = (stretch(&a), stretch(&b));
                good("stretched", &a, &b, span, t);
            }
        }
    }
    // the least singular value between m eps and 4 m eps of the largest: every column counts, and all depends on how the basis is made
    let t = 2f64.powi(-49);
    let a = real(4, 3, &[0.0, 0.0, 1.0, -3.0, t, 0.0, -1.0, -2.0 * t, 0.0, -1.0, -3.0 * t, -3.0]);
    let b = real(4, 1, &[3.0, 1.0, 2.0, 3.0]);
    for span in SPANS {
        let x = ours(&a, &b, span);
        assert!(x.dim_a == 3 && (x.theta[0] - 0.59138808).abs() < 1e-8, "{x:?}");
    }
    let mut seen = 0;
    for _ in 0..3000 {
        let m = r.int(3, 12) as usize;
        let n = r.int(2, m as i64 - 1) as usize;
        let c = build(m, n, |_, _| r.int(-3, 3) as f64);
        let s = la_subspace::singular_values(&c, &never).unwrap();
        if s[n - 1] < 0.1 * s[0] {
            continue;
        }
        let f = 2f64.powi(r.int(-51, -45) as i32);
        let a = map(&c, |_, j, x| if j == n / 2 { x * f } else { x });
        let b = random::<f64>(&mut r, m, 1);
        let s = la_subspace::singular_values(&a, &never).unwrap();
        let least = s[n - 1] / s[0] / (m as f64 * EPS);
        if least > 1.01 {
            good("a short column", &a, &b, Span::Scipy, 20.0 * tol(m, n));
            seen += usize::from(least < 4.0);
        }
    }
    assert!(seen > 200, "{seen}");
    // [1 0; 0 1e-20; 0 0] against e2: SciPy's rank is 1 and the angle pi/2; by columns the plane has e2 in it
    let (a, b) = (real(3, 2, &[1.0, 0.0, 0.0, 1e-20, 0.0, 0.0]), real(3, 1, &[0.0, 1.0, 0.0]));
    let (s, c) = (ours(&a, &b, Span::Scipy), ours(&a, &b, Span::Columns));
    assert_eq!(scipy_subspace_angles(&a, &b, &never).unwrap(), [FRAC_PI_2]);
    assert!(s.theta == [FRAC_PI_2] && (s.dim_a, s.dim_b) == (1, 1) && s.margin > 1e4, "{s:?}");
    assert!(c.theta == [0.0] && (c.dim_a, c.dim_b) == (2, 1) && c.margin > 1e4, "{c:?}");
}
/// Integer matrices X G of known rank, wide and tall, whose range is exactly X's.
#[test]
fn rank_deficient() {
    let mut r = Rng(5);
    let mut done = 0;
    for i in 0..400 {
        let m = r.int(3, 24) as usize;
        let (p, q) = (r.int(1, m as i64 / 2) as usize, r.int(1, m as i64 / 2) as usize);
        let mut int = |m: usize, n: usize| build(m, n, |_, _| C64::new(r.int(-5, 5) as f64, if i % 2 == 0 { 0.0 } else { r.int(-5, 5) as f64 }));
        let (x, y) = (int(m, p), int(m, q));
        let (g, h) = (int(p, p + i % 7), int(q, q + i % 11));
        // (a few random X or G are deficient themselves, or badly conditioned)
        let Ok(want) = angles(m, p, &z(&x), q, &z(&y)) else { continue };
        let (a, b) = (mul(&x, &g), mul(&y, &h));
        let t = ours(&a, &b, SPANS[i / 2 % 2]);
        let k = |a: &Mat<C64>, r: usize| { let s = la_subspace::singular_values(a, &never).unwrap(); s[0] / s[r - 1] };
        let c = k(&a, p) + k(&b, q);
        if c > 1e6 {
            continue;
        }
        assert_eq!((t.dim_a, t.dim_b), (p, q), "{i}");
        compare(&t.theta, &want, c * tol(m, a.cols())).unwrap_or_else(|e| panic!("{i} {m} {p} {q}: {e}"));
        done += 1;
    }
    assert!(done >= 350, "{done}");
}
#[test]
fn spaces_that_must_meet() {
    let mut r = Rng(6);
    for (m, p, q) in [(5, 4, 3), (10, 8, 9), (6, 6, 2), (6, 6, 6), (40, 30, 25), (3, 2, 2)] {
        let (a, b) = (random::<f64>(&mut r, m, p), random::<f64>(&mut r, m, q));
        let t = ours(&a, &b, Span::Scipy);
        good("meeting", &a, &b, Span::Scipy, 1e4 * tol(m, p));
        assert!(t.theta[p.min(q) + m - p - q..].iter().all(|t| *t < 1e-14), "{:?}", t.theta);
    }
    // the same space, by other columns; and its complement
    for m in [2, 7, 30] {
        let q = ortho::<C64>(&mut r, m, m);
        let k = m / 2;
        let (x, y) = (build(m, k, |i, j| q.get(i, j).unwrap()), build(m, m - k, |i, j| q.get(i, k + j).unwrap()));
        let x2 = mul(&x, &random::<C64>(&mut r, k, k));
        assert!(ours(&x, &x2, Span::Scipy).largest() < 1e-12 && ours(&x, &x, Span::Scipy).largest() < tol(m, m));
        assert!(ours(&x, &y, Span::Scipy).theta.iter().all(|t| FRAC_PI_2 - t < tol(m, m)));
    }
}
#[test]
fn scales() {
    let mut r = Rng(7);
    let (a, b) = (random::<C64>(&mut r, 12, 4), random::<C64>(&mut r, 12, 3));
    let want = ours(&a, &b, Span::Scipy).theta;
    for (e, f) in [(-1000, 1000), (1015, 1015), (-1015, 0), (3, -500)] {
        let s = |a: &Mat<C64>, e: i32| map(a, |_, _, x| x.scale(2f64.powi(e)));
        for span in SPANS {
            assert_eq!(ours(&s(&a, e), &s(&b, f), span).theta, want, "{e} {f} {span:?}");
        }
    }
    // norms over the largest double, and subnormal entries
    let d = real(3, 1, &[1.0, 1.0, 0.0]);
    let third = (2.0f64 / 3.0).sqrt().acos();
    for x in [1.7e308, 1e-310] {
        let t = scipy_subspace_angles(&build(3, 1, |_, _| x), &d, &never).unwrap();
        assert!((t[0] - third).abs() < 5e-16);
    }
    let h = 1.5e308;
    assert_eq!(ours(&real(3, 2, &[h, h, h, -h, 0.0, 0.0]), &d, Span::Scipy).dim_a, 2);
}
#[test]
fn edges() {
    let (o, e) = (real(3, 2, &[0.0; 6]), real(3, 2, &[1.0, 0.0, 0.0, 1.0, 0.0, 0.0]));
    let none = Mat::<f64>::new(3, 0, vec![]).unwrap();
    for span in SPANS {
        for (a, b, d) in [(&o, &e, (0, 2)), (&e, &o, (2, 0)), (&o, &o, (0, 0)), (&none, &e, (0, 2)), (&none, &none, (0, 0))] {
            let t = ours(a, b, span);
            assert_eq!((t.theta.len(), t.dim_a, t.dim_b, t.largest()), (0, d.0, d.1, 0.0));
            assert_eq!(t.gap(), if d.0 == d.1 { 0.0 } else { 1.0 });
        }
        let flat = Mat::<f64>::new(0, 2, vec![]).unwrap();
        assert!(ours(&flat, &flat, span).theta.is_empty());
        let two = real(2, 2, &[1.0; 4]);
        assert_eq!(principal_angles(&e, &two, span, &never), Err(SvdError::Shape));
        for x in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let bad = real(3, 1, &[1.0, x, 0.0]);
            assert_eq!(principal_angles(&bad, &e, span, &never), Err(SvdError::NotFinite));
            assert_eq!(principal_angles(&e, &bad, span, &never), Err(SvdError::NotFinite));
            let bad = Mat::new(1, 1, vec![C64::new(1.0, x)]).unwrap();
            assert_eq!(principal_angles(&bad, &bad, span, &never), Err(SvdError::NotFinite));
        }
    }
    // the tolerance is SciPy's, 2 * 1.9 eps, also in `matlab_subspace`
    let (a, b) = (real(2, 2, &[1.9, 0.0, 0.0, 3.0 * EPS]), real(2, 1, &[0.0, 1.0]));
    assert_eq!((ours(&a, &b, Span::Scipy).dim_a, matlab_subspace(&a, &b, &never).unwrap()), (1, FRAC_PI_2));
}
/// The example of MATLAB's page: columns 2 to 4 and 5 to 8 of hadamard(8). And unit vectors: acos |a . b|.
#[test]
fn matlab_page() {
    let h = |i: usize, j: usize| if (i & j).count_ones() % 2 == 0 { 1.0 } else { -1.0 };
    let (a, b) = (build(8, 3, |i, j| h(i, j + 1)), build(8, 4, |i, j| h(i, j + 4)));
    assert!((matlab_subspace(&a, &b, &never).unwrap() - FRAC_PI_2).abs() < 1e-15);
    // a plane and its normal. (The third singular value is a rounding error)
    let (a, b) = (real(3, 3, &[-3.0, 6.0, 9.0, 3.0, 0.0, -1.0, 3.0, 6.0, 7.0]), real(3, 1, &[1.0, 2.0, -1.0]));
    assert!((matlab_subspace(&a, &b, &never).unwrap() - FRAC_PI_2).abs() < 1e-15);
    let mut r = Rng(8);
    for _ in 0..100 {
        let (x, y) = (ortho::<f64>(&mut r, 5, 1), ortho::<f64>(&mut r, 5, 1));
        let c: f64 = x.data().iter().zip(y.data()).map(|(x, y)| x * y).sum();
        assert!((matlab_subspace(&x, &y, &never).unwrap() - c.abs().acos()).abs() < 1e-13);
    }
}
#[test]
fn distances() {
    let mut r = Rng(9);
    let th = [0.3, 1.1, 1e-9];
    let (x, y) = at_angles::<C64>(&mut r, 9, 3, 3, &th);
    let t = ours(&x, &y, Span::Scipy);
    // |P_x - P_y|_F = sqrt 2 times the chordal distance, |P_x - P_y|_2 = the gap
    let p = |x: &Mat<C64>| mul(x, &la_subspace::conj_transpose(x).unwrap());
    let d = { let (p, q) = (p(&x), p(&y)); map(&p, |i, j, v| v - q.get(i, j).unwrap()) };
    let f = d.data().iter().map(|v| v.re * v.re + v.im * v.im).sum::<f64>().sqrt();
    let s = la_subspace::singular_values(&d, &never).unwrap()[0];
    assert!((f - 2f64.sqrt() * t.chordal()).abs() < 1e-14 && (s - t.gap()).abs() < 1e-14 && (s - 1.1f64.sin()).abs() < 1e-14);
    assert!((t.geodesic() - (0.09f64 + 1.21).sqrt()).abs() < 1e-14);
    let (x, y) = at_angles::<f64>(&mut r, 9, 3, 2, &th);
    let t = ours(&x, &y, Span::Scipy);
    assert!(t.gap() == 1.0 && (t.largest() - 1.1).abs() < 1e-14);
    // (of numbers whose squares underflow)
    let t = Angles { theta: vec![4e-200, 3e-200], dim_a: 2, dim_b: 2, margin: 1.0 };
    assert!((t.geodesic() / 5e-200 - 1.0).abs() < 1e-15 && (t.chordal() / 5e-200 - 1.0).abs() < 1e-15);
}
/// tests/mp_cases.txt, by mpmath; the check's method must agree with it too.
#[test]
fn mpmath() {
    let mut n = [0, 0];
    for l in include_str!("mp_cases.txt").lines() {
        let part: Vec<&str> = l.split('|').collect();
        let head: Vec<&str> = part[0].split_whitespace().collect();
        let num: Vec<Vec<f64>> = part[1..].iter().map(|p| p.split_whitespace().map(hex).collect()).collect();
        let d: Vec<usize> = head[1..].iter().map(|x| x.parse().unwrap()).collect();
        let c = *d.last().unwrap() == 1;
        let mat = |m: usize, n: usize, v: &[f64]| Mat::new(m, n, if c { v.chunks(2).map(|x| C64::new(x[0], x[1])).collect() } else { v.iter().map(|x| C64::new(*x, 0.0)).collect() }).unwrap();
        if head[0] == "angles" {
            let (a, b) = (mat(d[0], d[1], &num[0]), mat(d[0], d[2], &num[1]));
            compare(&angles(d[0], d[1], &z(&a), d[2], &z(&b)).unwrap(), &num[2], 4e-16).unwrap();
            for s in SPANS {
                // (condition numbers here are under 1e4)
                compare(&ours(&a, &b, s).theta, &num[2], 1e-12).unwrap();
            }
            n[0] += 1;
        } else {
            let (a, u, p) = (mat(d[0], d[1], &num[0]), mat(d[0], d[1], &num[1]), mat(d[1], d[1], &num[2]));
            for how in [la_subspace::How::Svd, la_subspace::How::Newton] {
                let r = la_subspace::polar(&a, la_subspace::PolarSide::Right, how, &never).unwrap();
                // (the last matrix, Hilbert's of order 5, has condition number 5e5)
                assert!(close(&r.u, &u) < if d[0] == 5 && !c { 1e-10 } else { 1e-13 } && close(&r.p, &p) < 1e-14, "{l}");
            }
            n[1] += 1;
        }
    }
    assert_eq!(n, [35, 11]);
}
/// `margin` is the least factor between a singular value and its matrix's tolerance, whichever branch finds it.
#[test]
fn margins() {
    let one = real(3, 1, &[1.0, 0.0, 0.0]);
    let t = 3.0 * EPS;
    for (f, dim, margin) in [(0.5, 1, 2.0), (0.9, 1, 1.0 / 0.9), (1.25, 2, 1.25), (3.0, 2, 3.0), (5.0, 2, 5.0), (1e6, 2, 1e6), (1e-6, 1, 1e6), (0.0, 1, 1.0 / t)] {
        let a = real(3, 2, &[1.0, 0.0, 0.0, f * t, 0.0, 0.0]);
        for (x, y) in [(&a, &one), (&one, &a)] {
            let r = ours(x, y, Span::Scipy);
            assert_eq!(r.dim_a.max(r.dim_b), dim, "{f}");
            assert!((r.margin / margin - 1.0).abs() < 1e-14, "{f} {}", r.margin);
        }
        // (the scale doesn't matter)
        assert!(ours(&map(&a, |_, _, x| x * 1e-200), &one, Span::Scipy).margin / margin < 1.0 + 1e-14);
        // columns scaled: two clear directions, whatever f is
        if f > 0.0 {
            assert!((ours(&a, &one, Span::Columns).margin * t - 0.75).abs() <= 0.25);
        }
    }
    // no singular value but 0
    let o = real(3, 2, &[0.0; 6]);
    assert_eq!(ours(&o, &o, Span::Scipy).margin, f64::INFINITY);
    // rank 2 exactly, with a least singular value of 1.2 times the tolerance: whatever is counted, `margin` says how near it was
    let c = 2.8e15;
    let r = ours(&real(2, 2, &[c, c, c, c + 6.0]), &real(2, 1, &[1.0, -1.0]), Span::Scipy);
    assert!(r.margin < 3.0, "{r:?}");
    // rank 1 exactly, and a rounding error over the tolerance (rare: one of a million such matrices): the wrong count shows in `margin` too
    let z = |a: f64, b: f64| C64::new(a, b);
    let a = Mat::new(2, 2, vec![z(7.0, 9.0), z(-98.0, 4.0), z(-9.0, 5.0), z(10.0, -88.0)]).unwrap();
    let r = ours(&a, &a, Span::Scipy);
    assert!(r.margin < 2.0, "{r:?}");
}
/// Long columns of equal or grouped numbers, whose sums all round the same way: the subspaces are known.
#[test]
fn long_constant_columns() {
    let m = 100000;
    for v in [0.1, 1.0, 255.0, 1e-3] {
        // (v, .., v) against a vector with a known angle to it: the first half only is v, 45 degrees
        let (a, b) = (build(m, 1, |_, _| v), build(m, 1, |i, _| if i < m / 2 { v } else { 0.0 }));
        let t = ours(&a, &b, Span::Scipy).theta[0];
        assert!((t - FRAC_PI_2 / 2.0).abs() < 1e-14, "{v}: {:e}", t - FRAC_PI_2 / 2.0);
        // groups of a fifth each: the span of three of them, by other columns, against two sums of groups
        let g = |i: usize| i * 5 / m;
        let x = build(m, 3, |i, j| if g(i) <= j { v } else { 0.0 });
        let y = build(m, 2, |i, j| if j == 0 { if g(i) < 2 { v } else { 0.0 } } else if g(i) == 2 || g(i) == 3 { C64::new(0.0, v).im } else { 0.0 });
        let t = ours(&x, &y, Span::Scipy);
        assert!((t.dim_a, t.dim_b) == (3, 2) && (t.theta[0] - FRAC_PI_2 / 2.0).abs() < 1e-14 && t.theta[1] < 1e-14, "{t:?}");
    }
}
/// Singular integer matrices, small: the dimension is the rank, by every rule. (The first three are the reviews'.)
#[test]
fn singular_integer_matrices() {
    // [[0, 1, -4], [1, 1, -3], [2, 1, -2]]: the plane and its normal
    let a = real(3, 3, &[0.0, 1.0, -4.0, 1.0, 1.0, -3.0, 2.0, 1.0, -2.0]);
    let t = scipy_subspace_angles(&a, &real(3, 1, &[1.0, -2.0, 1.0]), &never).unwrap();
    assert!(t.len() == 1 && (t[0] - FRAC_PI_2).abs() < 1e-15, "{t:?}");
    let known = [
        (a, 2),
        (real(3, 3, &[-2.0, 1.0, -1.0, 0.0, 0.0, 0.0, 6.0, -3.0, 3.0]), 1),
        (real(4, 4, &[2.0, 1.0, -2.0, 1.0, 4.0, 1.0, -6.0, 1.0, 6.0, 2.0, -8.0, 2.0, 0.0, 1.0, 2.0, 1.0]), 2),
        (real(4, 4, &[4.0, -4.0, 6.0, -6.0, 4.0, -4.0, 6.0, -6.0, 0.0, 0.0, 0.0, 0.0, -4.0, 4.0, -6.0, 6.0]), 1),
    ];
    for (a, k) in &known {
        for s in SPANS {
            assert_eq!(ours(a, a, s).dim_a, *k, "{a:?}");
        }
    }
    let mut r = Rng(11);
    for i in 0..60000 {
        let n = 2 + i % 3;
        let k = r.int(1, n as i64 - 1) as usize;
        let mut e = |c: bool| C64::new(r.int(-3, 3) as f64, if c { r.int(-3, 3) as f64 } else { 0.0 });
        // X G of rank k for certain: X has a unit lower, G a unit upper triangle in front
        let c = i % 2 == 0;
        let x = build(n, k, |i, j| if i == j { C64::new(1.0, 0.0) } else if i < j { C64::default() } else { e(c) });
        let g = build(k, n, |i, j| if i == j { C64::new(1.0, 0.0) } else if i > j { C64::default() } else { e(c) });
        let a = mul(&x, &g);
        let t = ours(&a, &x, SPANS[i / 2 % 2]);
        assert!((t.dim_a, t.dim_b) == (k, k) && t.largest() < 1e-12, "{a:?} {t:?}");
    }
}
/// No columns, one row, one number, more columns than rows, everything counted: the smallest shapes.
#[test]
fn smallest_shapes() {
    for span in SPANS {
        let (x, y) = (real(1, 1, &[-3.0]), real(1, 1, &[1e-300]));
        let t = ours(&x, &y, span);
        assert!(t.theta == [0.0] && (t.dim_a, t.dim_b) == (1, 1));
        let t = ours(&real(1, 4, &[0.0, 2.0, 0.0, 1.0]), &x, span);
        assert!(t.theta.len() == 1 && t.theta[0] < 1e-15 && t.dim_a == 1);
        // complex lines in C^2: (1, i) with (1, -i): orthogonal; with i (1, i): the same
        let l = |a: C64, b: C64| Mat::new(2, 1, vec![a, b]).unwrap();
        let (i, one) = (C64::new(0.0, 1.0), C64::new(1.0, 0.0));
        assert!((ours(&l(one, i), &l(one, -i), span).theta[0] - FRAC_PI_2).abs() < 1e-15);
        assert!(ours(&l(one, i), &l(i, -one), span).theta[0] < 1e-15);
    }
}
