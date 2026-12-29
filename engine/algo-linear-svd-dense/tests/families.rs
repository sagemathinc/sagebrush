//! Many kinds of matrices, every method, every form, against the independent check.
mod common;
use common::*;
use svd_dense::{singular_values, svd, Mat, Method, Vectors, C64};

const METHODS: [Method; 3] = [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi];

fn kinds<T: Entry>(r: &mut Rng, m: usize, n: usize) -> Vec<(&'static str, Mat<T>)> {
    let k = m.min(n);
    let mut pick = |f: &mut dyn FnMut(&mut Rng, usize, usize) -> (f64, f64)| {
        build(m, n, |i, j| {
            let (a, b) = f(r, i, j);
            T::two(a, b)
        })
    };
    let mut v = vec![
        ("random", pick(&mut |r, _, _| (r.gauss(), r.gauss()))),
        ("integers", pick(&mut |r, _, _| ((r.next() % 5) as f64 - 2.0, (r.next() % 3) as f64 - 1.0))),
        ("zero", pick(&mut |_, _, _| (0.0, 0.0))),
        ("negative zero", pick(&mut |_, _, _| (-0.0, -0.0))),
        ("ones", pick(&mut |_, _, _| (1.0, 1.0))),
        ("identity", pick(&mut |_, i, j| ((i == j) as u8 as f64, 0.0))),
        ("one entry", pick(&mut |_, i, j| if (i, j) == (m - 1, n - 1) { (-2.0, 1.0) } else { (0.0, 0.0) })),
        ("imaginary", pick(&mut |r, _, _| (0.0, r.gauss()))),
        ("diagonal, equal pairs", pick(&mut |_, i, j| if i == j { (((i / 2) + 1) as f64, 0.0) } else { (0.0, 0.0) })),
        ("huge", pick(&mut |r, _, _| (r.gauss() * 1e305, r.gauss() * 1e305))),
        ("tiny", pick(&mut |r, _, _| (r.gauss() * 1e-290, r.gauss() * 1e-290))),
        ("rows from 1e-250 to 1e250", pick(&mut |r, i, _| (r.gauss() * 10f64.powi((i * 500 / m) as i32 - 250), 0.0))),
        ("columns from 1e200 down", pick(&mut |r, _, j| (r.gauss() * 10f64.powi(200 - (j * 400 / n) as i32), r.gauss() * 1e-200))),
        ("sizes all over", pick(&mut |r, _, _| (r.gauss() * 10f64.powi((r.next() % 600) as i32 - 300), 0.0))),
        ("upper bidiagonal", pick(&mut |r, i, j| if j == i || j == i + 1 { (r.gauss(), 0.0) } else { (0.0, 0.0) })),
        ("lower bidiagonal", pick(&mut |r, i, j| if j == i || i == j + 1 { (r.gauss(), 0.0) } else { (0.0, 0.0) })),
        ("hilbert", pick(&mut |_, i, j| (1.0 / (i + j + 1) as f64, 0.0))),
        ("kahan", pick(&mut |_, i, j| (if i > j { 0.0 } else { 0.93f64.powi(i as i32) * if i == j { 1.0 } else { -0.36 } }, 0.0))),
        ("wilkinson", pick(&mut |_, i, j| (if i == j { (i as f64 - k as f64 / 2.0).abs() } else if i.abs_diff(j) == 1 { 1.0 } else { 0.0 }, 0.0))),
    ];
    // of rank about a third, and a graded and a clustered spectrum, by products
    let p: Mat<T> = random(r, m, k);
    let q: Mat<T> = random(r, k, n);
    for (name, s) in [("low rank", 0), ("geometric", 1), ("two clusters", 2), ("nearly parallel", 3)] {
        let w: Vec<f64> = (0..k)
            .map(|i| match s {
                0 => (i <= k / 3) as u8 as f64,
                1 => 0.5f64.powi(i as i32),
                2 => [1.0, 1e-9][i % 2],
                _ => [1.0, 1e-14][(i > 0) as usize],
            })
            .collect();
        let a = build(m, n, |i, j| {
            let mut t = T::two(0.0, 0.0);
            for (l, w) in w.iter().enumerate() {
                t = t + p.get(i, l).unwrap() * q.get(l, j).unwrap() * T::two(*w, 0.0);
            }
            t
        });
        v.push((name, a));
    }
    v
}

fn all<T: Entry>(sizes: &[(usize, usize)], seed: u64, methods: &[Method]) {
    let mut r = Rng(seed);
    for &(m, n) in sizes {
        for (name, a) in kinds::<T>(&mut r, m, n) {
            let mut first: Option<Vec<f64>> = None;
            for &me in methods {
                for vectors in [Vectors::Thin, Vectors::Full] {
                    let label = format!("{name}, {me:?}, {vectors:?}");
                    let d = svd(&a, vectors, me, &never).unwrap();
                    // (entries under 2^-1022 of the largest are lost to scaling, and nothing else)
                    good(&label, &a, &d, vectors, tol(m, n));
                    let near = |s: &[f64], what: &str| {
                        for (x, y) in s.iter().zip(&d.s) {
                            assert!((x / d.s[0].max(1e-300) - y / d.s[0].max(1e-300)).abs() <= 2.0 * tol(m, n), "{label} {m} x {n}: {what}");
                        }
                    };
                    match &first {
                        None => first = Some(d.s.clone()),
                        Some(s) => near(s, "the methods differ"),
                    }
                    if vectors == Vectors::Thin {
                        let t = svd(&a, Vectors::None, me, &never).unwrap();
                        assert!(t.u.is_none() && t.v.is_none());
                        svd_check::values_ok(&t.s).unwrap();
                        near(&t.s, "values alone differ");
                        near(&singular_values(&a, &never).unwrap(), "singular_values differs");
                    }
                }
            }
        }
    }
}

#[test]
fn small_real() {
    let s: Vec<_> = (1..=8).flat_map(|m| (1..=8).map(move |n| (m, n))).collect();
    all::<f64>(&s, 1, &METHODS);
}
#[test]
fn small_complex() {
    let s: Vec<_> = (1..=8).flat_map(|m| (1..=8).map(move |n| (m, n))).collect();
    all::<C64>(&s, 2, &METHODS);
}
#[test]
fn around_some_switches_real() {
    all::<f64>(&[(26, 26), (33, 32), (32, 59), (1, 70), (70, 1)], 3, &METHODS);
}
#[test]
fn around_some_switches_complex() {
    all::<C64>(&[(26, 27), (61, 32), (1, 70)], 4, &METHODS);
}
#[test]
#[ignore = "a minute"]
fn around_the_switches_real() {
    // the divide size 25, QR's block 32, the crossover to QR first (11/6), one row or column
    all::<f64>(&[(25, 25), (26, 26), (27, 26), (26, 27), (33, 32), (32, 33), (59, 32), (32, 59), (57, 32), (1, 70), (70, 1), (70, 2), (2, 70), (53, 53), (9, 8), (8, 9), (17, 17)], 3, &METHODS);
}
#[test]
#[ignore = "a minute"]
fn around_the_switches_complex() {
    all::<C64>(&[(25, 25), (26, 26), (26, 27), (33, 32), (32, 33), (61, 32), (32, 61), (59, 32), (1, 70), (70, 1), (2, 70), (53, 53)], 4, &METHODS);
}
#[test]
#[ignore = "a minute"]
fn medium_real() {
    all::<f64>(&[(100, 100), (128, 65), (65, 129), (129, 129), (110, 90)], 5, &METHODS);
}
#[test]
#[ignore = "a minute"]
fn medium_complex() {
    all::<C64>(&[(80, 80), (100, 50), (60, 70)], 6, &METHODS);
}
#[test]
#[ignore = "a minute"]
fn larger() {
    // (past 400 the back transformation's blocks double)
    let mut r = Rng(7);
    for (m, n) in [(410, 405), (160, 330)] {
        let a = random::<f64>(&mut r, m, n);
        good("random", &a, &svd(&a, Vectors::Thin, Method::DivideAndConquer, &never).unwrap(), Vectors::Thin, tol(m, n));
    }
}

/// Matrices of rank one or two whose rounding noise Jacobi's sweeps can't settle: it hands them to divide and conquer. The
/// first review counted 12 such among 672.
#[test]
fn jacobi_hands_over() {
    hand_over(&[(60, 60), (30, 80)]);
}
#[test]
#[ignore = "a minute"]
fn jacobi_hands_over_large() {
    hand_over(&[(150, 100), (257, 256)]);
}
fn hand_over(sizes: &[(usize, usize)]) {
    let mut over = 0;
    let mut all: Vec<(&str, Mat<C64>)> = Vec::new();
    for &(m, n) in sizes {
        all.push(("ones", build(m, n, |_, _| C64::new(1.0, 1.0))));
        all.push(("two blocks", build(m, n, |i, j| if (i < m / 2) == (j < n / 2) { C64::new(1.0, 1.0) } else { C64::default() })));
        all.push(("checkerboard", build(m, n, |i, j| if (i + j) % 2 == 0 { C64::new(1.0, 1.0) } else { C64::default() })));
    }
    for (name, a) in &all {
        let r = svd(a, Vectors::Thin, Method::Jacobi, &never).unwrap();
        good(name, a, &r, Vectors::Thin, tol(a.rows(), a.cols()));
        over += r.fallback as usize;
        // the values alone, by the same rule
        let s = svd(a, Vectors::None, Method::Jacobi, &never).unwrap();
        assert!(s.s.iter().zip(&r.s).all(|(x, y)| (x - y).abs() <= 1e-13 * r.s[0]), "{name}");
    }
    println!("{over} of {} handed over", all.len());
}

/// The orthogonality of the all-ones matrices' factors, where the reflectors' rounding errors add up: under 30 max(m, n) u
/// (the first review saw up to 14.4), and up to 12 times NumPy's.
#[test]
fn ones_stay_orthogonal() {
    ones(&[(30, 30), (100, 60)]);
}
#[test]
#[ignore = "a minute"]
fn ones_stay_orthogonal_large() {
    ones(&[(100, 100), (300, 300), (300, 100)]);
    // identity + 1e-8 beside the diagonal: QR iteration's worst, up to 25 times NumPy's at n = 1000
    let a = build(400, 400, |i, j| if i == j { 1.0 } else if j == i + 1 { 1e-8 } else { 0.0 });
    good("near identity", &a, &svd(&a, Vectors::Thin, Method::QrIteration, &never).unwrap(), Vectors::Thin, tol(400, 400));
}
fn ones(sizes: &[(usize, usize)]) {
    for &(m, n) in sizes {
        let a = build(m, n, |_, _| 1.0);
        for me in METHODS {
            let r = svd(&a, Vectors::Thin, me, &never).unwrap();
            good("ones", &a, &r, Vectors::Thin, 15.0 * (m as f64 + 4.0) * EPS);
        }
    }
}
