//! Matrices with entries of two sizes, 1 and a tiny x: the first review found divide and conquer giving up on them (its
//! root finder went round in a circle). Every input of that review is here. `Svd::fallback` must stay false: the answers
//! come from divide and conquer itself and not from its stand-in.
mod common;
use common::*;
use svd_dense::front::*;
use svd_dense::{bidiagonal_svd, svd, Mat, Method, Side, Svd, Vectors, C64};

const DC: Method = Method::DivideAndConquer;

/// d = x, 1, x, 1, ...; e = 1, x, 1, x, ...
fn alternating(n: usize, x: f64) -> (Vec<f64>, Vec<f64>) {
    ((0..n).map(|i| if i % 2 == 0 { x } else { 1.0 }).collect(), (1..n).map(|i| if i % 2 == 1 { 1.0 } else { x }).collect())
}
fn dense(d: &[f64], e: &[f64], side: Side) -> Mat<f64> {
    let n = d.len();
    build(n, n, |i, j| {
        if i == j {
            d[i]
        } else if side == Side::Upper && j == i + 1 {
            e[i]
        } else if side == Side::Lower && i == j + 1 {
            e[j]
        } else {
            0.0
        }
    })
}
/// The check in plain arithmetic, for thousands of cases: |B V - U S|_F by B's two diagonals, and |Q^T Q - I|_F.
fn quick(name: &str, d: &[f64], e: &[f64], side: Side, r: &Svd<f64>) {
    let n = d.len();
    assert!(!r.fallback, "{name}: divide and conquer gave up");
    let (u, v) = (r.u.as_ref().unwrap().data(), r.v.as_ref().unwrap().data());
    let mut t = 0.0;
    for j in 0..n {
        let (u, v) = (&u[j * n..(j + 1) * n], &v[j * n..(j + 1) * n]);
        for i in 0..n {
            let mut x = d[i] * v[i] - u[i] * r.s[j];
            if side == Side::Upper && i + 1 < n {
                x += e[i] * v[i + 1];
            } else if side == Side::Lower && i > 0 {
                x += e[i - 1] * v[i - 1];
            }
            t += x * x;
        }
        assert!(j == 0 || r.s[j] <= r.s[j - 1]);
    }
    let norm = d.iter().chain(e).map(|x| x * x).sum::<f64>().sqrt();
    let b = 6.0 * (n as f64 + 4.0) * EPS;
    assert!(t.sqrt() <= b * norm, "{name}: residual {:e}", t.sqrt() / norm);
    for q in [u, v] {
        let mut t = 0.0;
        for i in 0..n {
            for j in 0..=i {
                let mut s = [0.0; 8];
                let (x, y) = (&q[i * n..(i + 1) * n], &q[j * n..(j + 1) * n]);
                for (x, y) in x.chunks(8).zip(y.chunks(8)) {
                    for (s, (x, y)) in s.iter_mut().zip(x.iter().zip(y)) {
                        *s += x * y;
                    }
                }
                let w = s.iter().sum::<f64>() - (i == j) as u8 as f64;
                t += 2.0 * w * w;
            }
        }
        assert!(t.sqrt() <= 1.5 * b, "{name}: orthogonality {:e}", t.sqrt());
    }
}
fn sizes(xs: &[f64], step: usize) {
    for (i, &x) in xs.iter().enumerate() {
        for n in (26 + i..=400).step_by(step) {
            let (d, e) = alternating(n, x);
            let side = if n % 5 == 0 { Side::Lower } else { Side::Upper };
            let r = bidiagonal_svd(&d, &e, side, true, DC, &never).unwrap();
            quick(&format!("n {n}, x {x:e}"), &d, &e, side, &r);
            if n % 61 == 0 || n == 30 {
                good("alternating", &dense(&d, &e, side), &r, Vectors::Full, 0.5 * tol(n, n));
            }
        }
    }
}
const XS: [f64; 10] = [1e-7, 1e-8, 1e-9, 1e-10, 1e-12, 1e-14, 1e-3, 1e-5, 1e-6, 0.0];
#[test]
fn alternating_at_some_sizes() {
    sizes(&XS, 151);
}
#[test]
#[ignore = "a minute"]
fn alternating_at_every_size() {
    for x in XS {
        sizes(&[x], 1);
    }
}

#[test]
fn the_52_by_52_through_every_front_end() {
    let (d, e) = alternating(52, 1e-9);
    let a = dense(&d, &e, Side::Upper);
    let t = tol(52, 52);
    let r = svd(&a, Vectors::Full, DC, &never).unwrap();
    assert!(!r.fallback);
    good("dense 52", &a, &r, Vectors::Full, t);
    // NumPy: s_1 = 1.4142135623730954, s_52 = 4.19e-11
    let s = numpy_svd(&a, true, &never).unwrap().s;
    assert!((s[0] - 1.4142135623730954).abs() < 1e-14 && (s[51] - 4.19e-11).abs() < 1e-12, "{:e} {:e}", s[0], s[51]);
    assert!(!matlab_svd(&a, Economy::No, &never).unwrap().fallback);
    assert!(!r_svd(&a, None, None, &never).unwrap().fallback);
    // times i; times a diagonal of phases; wide, [B 0]
    let b = build(52, 52, |i, j| C64::new(0.0, a.get(i, j).unwrap()));
    let c = build(52, 52, |i, j| C64::new((i as f64).cos(), (i as f64).sin()).scale_by(a.get(i, j).unwrap()));
    let w = build(52, 112, |i, j| a.get(i, j).unwrap_or(0.0));
    for a in [&b, &c] {
        let r = svd(a, Vectors::Full, DC, &never).unwrap();
        assert!(!r.fallback);
        good("complex 52", a, &r, Vectors::Full, t);
    }
    let r = svd(&w, Vectors::Full, DC, &never).unwrap();
    assert!(!r.fallback);
    good("wide 52", &w, &r, Vectors::Full, tol(52, 112));
}
trait By {
    fn scale_by(self, x: f64) -> Self;
}
impl By for C64 {
    fn scale_by(self, x: f64) -> C64 {
        C64::new(self.re * x, self.im * x)
    }
}

/// Q1 B Q2 for random orthogonal Q1 and Q2.
fn rotated(from: u64, to: u64) {
    let xs = [1e-3, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-14];
    for t in from..to {
        let mut r = Rng(1000 + t);
        let n = 26 + (t * 13 % 104) as usize;
        let (d, e) = alternating(n, xs[(t % 10) as usize]);
        let mut q = || svd(&random::<f64>(&mut r, n, n), Vectors::Thin, DC, &never).unwrap().u.unwrap();
        let (p, q) = (q(), q());
        let b = |i: usize, j: usize| {
            // row i of P times B, times column j of Q
            (0..n).map(|k| p.get(i, k).unwrap() * (d[k] * q.get(k, j).unwrap() + if k + 1 < n { e[k] * q.get(k + 1, j).unwrap() } else { 0.0 })).sum::<f64>()
        };
        let a = build(n, n, b);
        let r = svd(&a, Vectors::Thin, DC, &never).unwrap();
        assert!(!r.fallback, "{t}");
        good(&format!("rotated {t}"), &a, &r, Vectors::Thin, 0.5 * tol(n, n));
    }
}
#[test]
fn rotated_some() {
    rotated(0, 20);
}
#[test]
#[ignore = "a minute"]
fn rotated_all() {
    rotated(20, 800);
}

#[test]
fn random_two_scale_bidiagonals() {
    random_bidiagonals(500);
}
#[test]
#[ignore = "a minute"]
fn random_two_scale_bidiagonals_all() {
    random_bidiagonals(20000);
}
fn random_bidiagonals(count: usize) {
    let mut r = Rng(77);
    for t in 0..count {
        let n = 26 + (r.next() % 80) as usize;
        let x = 10f64.powi(-((r.next() % 14) as i32) - 1);
        let mut one = |_| if r.next() % 3 == 0 { x } else { 1.0 };
        let (d, e): (Vec<f64>, Vec<f64>) = ((0..n).map(&mut one).collect(), (1..n).map(&mut one).collect());
        let side = if t % 2 == 0 { Side::Upper } else { Side::Lower };
        quick(&format!("random {t}"), &d, &e, side, &bidiagonal_svd(&d, &e, side, true, DC, &never).unwrap());
    }
}

#[test]
fn other_two_scale_matrices() {
    others(2);
}
#[test]
#[ignore = "a minute"]
fn other_two_scale_matrices_all() {
    others(160);
}
fn others(count: usize) {
    let mut r = Rng(78);
    for t in 0..count {
        let n = 30 + (r.next() % 90) as usize;
        let x = 10f64.powi(-((t % 14) as i32) - 1);
        let (d, e) = alternating(n, x);
        let b = dense(&d, &e, Side::Upper);
        let mut perm: Vec<usize> = (0..n).collect();
        for i in (1..n).rev() {
            perm.swap(i, (r.next() % (i as u64 + 1)) as usize);
        }
        let sign: Vec<f64> = (0..n).map(|_| if r.next() % 2 == 0 { 1.0 } else { -1.0 }).collect();
        let mut coin = |k: u64| r.next() % k == 0;
        let all = [
            ("signed and permuted", build(n, n, |i, j| sign[i] * b.get(perm[i], j).unwrap())),
            ("tridiagonal", build(n, n, |i, j| if i.abs_diff(j) > 1 { 0.0 } else if coin(2) { x } else { 1.0 })),
            ("sparse", build(n, n, |_, _| if coin(20) { 1.0 } else if coin(5) { x } else { 0.0 })),
            ("laplacian + x", build(n, n, |i, j| x + if i == j { 2.0 } else if i.abs_diff(j) == 1 { -1.0 } else { 0.0 })),
            ("identity + x noise", build(n, n, |i, j| (i == j) as u8 as f64 + x * r.gauss())),
            ("alternate columns", build(n, n, |_, j| r.gauss() * if j % 2 == 0 { x } else { 1.0 })),
        ];
        for (name, a) in all {
            let s = svd(&a, Vectors::Thin, DC, &never).unwrap();
            assert!(!s.fallback, "{name} {t}");
            good(&format!("{name} {t}"), &a, &s, Vectors::Thin, 0.5 * tol(n, n));
        }
    }
    // 5 x 5 Wilkinson blocks (diagonal 2, 1, 0, 1, 2, ones beside it) glued by 1e-6
    let n = 300;
    let a = build(n, n, |i, j| {
        let (lo, hi) = (i.min(j), i.max(j));
        match hi - lo {
            0 => (i % 5).abs_diff(2) as f64,
            1 if hi % 5 == 0 => 1e-6,
            1 => 1.0,
            _ => 0.0,
        }
    });
    let s = svd(&a, Vectors::Thin, DC, &never).unwrap();
    assert!(!s.fallback);
    good("glued", &a, &s, Vectors::Thin, 0.5 * tol(n, n));
}
