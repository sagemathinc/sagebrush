//! Singular values against mpmath (tests/mp_cases.txt, written by tools/gen_mp.py), and bidiagonal matrices against the
//! check's Sturm counts.
mod common;
use common::*;
use svd_check::{count_below, verify_bidiagonal};
use svd_dense::{bidiagonal_svd, singular_values, svd, Mat, Method, Side, Vectors, C64};

struct Case {
    name: String,
    kind: String,
    complex: bool,
    m: usize,
    n: usize,
    a: Vec<f64>,
    s: Vec<f64>,
}
fn cases() -> Vec<Case> {
    let hex = |t: &str| t.split_whitespace().map(|x| f64::from_bits(u64::from_str_radix(x, 16).unwrap())).collect::<Vec<f64>>();
    include_str!("mp_cases.txt")
        .lines()
        .map(|l| {
            let p: Vec<&str> = l.split('|').collect();
            let h: Vec<&str> = p[0].split_whitespace().collect();
            Case { name: h[0].into(), kind: h[1].into(), complex: h[2] == "1", m: h[3].parse().unwrap(), n: h[4].parse().unwrap(), a: hex(p[1]), s: hex(p[2]) }
        })
        .collect()
}
fn values(c: &Case, v: Vectors, me: Method) -> Vec<f64> {
    if c.complex {
        let a = Mat::new(c.m, c.n, c.a.chunks_exact(2).map(|x| C64::new(x[0], x[1])).collect()).unwrap();
        svd(&a, v, me, &never).unwrap().s
    } else {
        svd(&Mat::new(c.m, c.n, c.a.clone()).unwrap(), v, me, &never).unwrap().s
    }
}

#[test]
fn dense_values_absolute() {
    let mut seen = 0;
    for c in cases().iter().filter(|c| c.kind != "bidiag") {
        for me in [Method::DivideAndConquer, Method::QrIteration, Method::Jacobi] {
            for v in [Vectors::None, Vectors::Thin] {
                let s = values(c, v, me);
                assert_eq!(s.len(), c.s.len());
                for (i, (x, y)) in s.iter().zip(&c.s).enumerate() {
                    // (a unit of the least subnormal too, where the values themselves are rounded)
                    let err = (x - y).abs();
                    assert!(err <= 6.0 * EPS * c.s[0] || err <= 1e-323, "{} {me:?} {v:?}: s[{i}] = {x:e}, not {y:e}", c.name);
                }
                seen += 1;
            }
        }
    }
    assert!(seen >= 200, "{seen}");
}

#[test]
fn jacobi_gets_graded_columns_to_relative_accuracy() {
    let (mut worst, mut other, mut seen) = (0.0f64, 0.0f64, 0);
    for c in cases().iter().filter(|c| c.kind == "cols") {
        for v in [Vectors::None, Vectors::Thin] {
            for (x, y) in values(c, v, Method::Jacobi).iter().zip(&c.s) {
                worst = worst.max((x / y - 1.0).abs());
            }
        }
        for (x, y) in values(c, Vectors::None, Method::DivideAndConquer).iter().zip(&c.s) {
            other = other.max((x / y - 1.0).abs());
        }
        seen += 1;
    }
    assert_eq!(seen, 8);
    assert!(worst < 2e-14, "{worst:e}");
    // (and it is not that every method would)
    assert!(other > 1e-3, "{other:e}");
}

#[test]
fn bidiagonal_values_relative() {
    let mut seen = 0;
    for c in cases().iter().filter(|c| c.kind == "bidiag") {
        let (d, e) = c.a.split_at(c.n);
        verify_bidiagonal(d, e, &c.s, 1e-15 * c.n as f64).unwrap();
        for (side, vectors) in [(Side::Upper, false), (Side::Lower, false), (Side::Upper, true), (Side::Lower, true)] {
            let r = bidiagonal_svd(d, e, side, vectors, Method::QrIteration, &never).unwrap();
            for (i, (x, y)) in r.s.iter().zip(&c.s).enumerate() {
                assert!((x / y - 1.0).abs() < 200.0 * EPS, "{} {side:?} {vectors}: s[{i}] = {x:e}, not {y:e}", c.name);
            }
            if vectors {
                let a = build(c.n, c.n, |i, j| if i == j { d[i] } else if (i + 1, j) == (j, i + 1) && side == Side::Upper { e[i] } else if (j + 1, i) == (i, j + 1) && side == Side::Lower { e[j] } else { 0.0 });
                good(&c.name, &a, &r, Vectors::Full, tol(c.n, c.n));
            }
        }
        seen += 1;
    }
    assert!(seen >= 7);
}

#[test]
fn bidiagonal_random_graded_against_counts() {
    let mut r = Rng(11);
    let mut seen = 0;
    for t in 0..300 {
        let n = 2 + (r.next() % 60) as usize;
        let span = [0, 5, 40, 150][t % 4];
        let mut one = |_| (1.0 + r.f()) * 10f64.powi(-((r.next() % (span + 1)) as i32)) * if r.next() % 2 == 0 { 1.0 } else { -1.0 };
        let d: Vec<f64> = (0..n).map(&mut one).collect();
        let e: Vec<f64> = (0..n - 1).map(&mut one).collect();
        for vectors in [false, true] {
            let s = bidiagonal_svd(&d, &e, Side::Upper, vectors, Method::QrIteration, &never).unwrap().s;
            // (all but the values under the smallest normal number)
            if count_below(&d, &e, 1e-307) == 0 {
                verify_bidiagonal(&d, &e, &s, 30.0 * n as f64 * EPS).unwrap_or_else(|x| panic!("{n} {span}: {x}"));
                seen += 1;
            }
        }
        let s = bidiagonal_svd(&d, &e, Side::Lower, true, Method::DivideAndConquer, &never).unwrap();
        let q = bidiagonal_svd(&d, &e, Side::Lower, false, Method::DivideAndConquer, &never).unwrap();
        for (x, y) in s.s.iter().zip(&q.s) {
            assert!((x - y).abs() <= 1e-14 * q.s[0]);
        }
    }
    assert!(seen >= 450, "{seen}");
}

#[test]
fn values_of_a_known_family() {
    // the n x n upper bidiagonal matrix of ones: s_k = 2 cos(k pi / (2 n + 1))
    for n in [2usize, 26, 77, 300, 1000] {
        let (d, e) = (vec![1.0; n], vec![1.0; n - 1]);
        for (v, me) in [(false, Method::QrIteration), (true, Method::DivideAndConquer)] {
            let s = bidiagonal_svd(&d, &e, Side::Upper, v, me, &never).unwrap().s;
            for (k, x) in s.iter().enumerate() {
                let y = 2.0 * ((k + 1) as f64 * std::f64::consts::PI / (2 * n + 1) as f64).cos();
                assert!((x - y).abs() < 1e-14, "{n} {k} {x} {y}");
            }
        }
    }
    let a = build(4, 4, |i, j| if i == j || j == i + 1 { 1.0 } else { 0.0 });
    assert!((singular_values(&a, &never).unwrap()[0] - 1.8793852415718169).abs() < 1e-15);
}

#[test]
fn divide_and_conquer_under_stress() {
    stress(72);
}
#[test]
#[ignore = "a minute"]
fn divide_and_conquer_under_stress_all() {
    stress(600);
}
fn stress(count: usize) {
    // entries from a few sizes, so that values repeat, z entries vanish and blocks split in every combination
    let mut r = Rng(12);
    let sets: [&[f64]; 6] = [&[1.0, 0.0], &[1.0, 1e-8, 1e-16], &[1.0, 2.0, 0.5], &[1.0, 1e-300, 0.0], &[1.0, 1.0 + 1e-15, 1e-15], &[1.0, 1e-5, 1e5, 1e-10]];
    for t in 0..count {
        let n = 26 + (r.next() % 70) as usize;
        let (sd, se) = (sets[t % 6], sets[(t / 6) % 6]);
        let mut one = |s: &[f64]| s[(r.next() % s.len() as u64) as usize] * if r.next() % 2 == 0 { 1.0 } else { -1.0 };
        let d: Vec<f64> = (0..n).map(|_| one(sd)).collect();
        let e: Vec<f64> = (0..n - 1).map(|_| one(se)).collect();
        let side = if t % 2 == 0 { Side::Upper } else { Side::Lower };
        let a = build(n, n, |i, j| if i == j { d[i] } else if side == Side::Upper && j == i + 1 { e[i] } else if side == Side::Lower && i == j + 1 { e[j] } else { 0.0 });
        let r = bidiagonal_svd(&d, &e, side, true, Method::DivideAndConquer, &never).unwrap();
        good(&format!("stress {t}"), &a, &r, Vectors::Full, 0.2 * tol(n, n));
        assert!(!r.fallback);
        // the values against counts: divide and conquer's to 15 eps s_1, QR iteration's relative to themselves
        let q = bidiagonal_svd(&d, &e, side, false, Method::QrIteration, &never).unwrap();
        for (i, (x, y)) in r.s.iter().zip(&q.s).enumerate() {
            let b = 15.0 * EPS * r.s[0];
            assert!(count_below(&d, &e, x + b) >= n - i && (*x <= b || count_below(&d, &e, x - b) <= n - 1 - i), "stress {t}: {x:e}");
            let f = 30.0 * n as f64 * EPS;
            if *y > 1e-290 {
                assert!(count_below(&d, &e, y * (1.0 + f)) >= n - i && count_below(&d, &e, y * (1.0 - f)) <= n - 1 - i, "stress {t}: {y:e}");
            }
        }
    }
}
