//! Orthogonality, the addition theorem, Wronskians, recurrences, differences.
mod calls;
use calls::*;
const A: Branch = Branch::Auto;

/// Gauss's nodes and weights, by Newton's method on this crate's P_n: x -= P/P', w = 2/((1-x^2) P'^2), Abramowitz and Stegun
/// 25.4.29; `gauss_is_exact` checks them by what defines them.
fn gauss(n: i64) -> Vec<(f64, f64)> {
    (0..n)
        .map(|i| {
            let mut x = (std::f64::consts::PI * (i as f64 + 0.75) / (n as f64 + 0.5)).cos();
            for _ in 0..6 {
                let v = p(A, n, 0, x, Norm::None).unwrap();
                x -= v[0] / v[1];
            }
            let v = p(A, n, 0, x, Norm::None).unwrap();
            (x, 2.0 / ((1.0 - x) * (1.0 + x) * v[1] * v[1]))
        })
        .collect()
}

#[test]
fn gauss_is_exact() {
    // the integral of x^(2k), 2k < 2n
    for n in [1, 2, 7, 41] {
        let g = gauss(n);
        for k in 0..n as i32 {
            let s: f64 = g.iter().map(|(x, w)| w * x.powi(2 * k)).sum();
            assert!((s - 2.0 / (2 * k + 1) as f64).abs() < 1e-14, "{n} {k} {s}");
        }
    }
}

#[test]
fn orthogonality() {
    let g = gauss(41);
    let t: Vec<_> = g.iter().map(|(x, w)| (p_all(A, 40, 40, *x, Norm::Full).unwrap(), *w)).collect();
    for m in -40i64..41 {
        for a in m.unsigned_abs() as usize..41 {
            for b in a..41 {
                let s: f64 = t.iter().map(|(t, w)| w * t.get(a, m).unwrap()[0] * t.get(b, m).unwrap()[0]).sum();
                assert!((s - (a == b) as u8 as f64).abs() < 2e-13, "{m} {a} {b} {s}");
            }
        }
    }
    // on the sphere: Gauss in cos(theta), equal steps in phi (exact for |m - m'| < 24)
    let k = 24;
    let y: Vec<_> = gauss(9).iter().flat_map(|(x, w)| (0..k).map(move |j| (*x, *w, j))).map(|(x, w, j)| {
        let h = std::f64::consts::TAU / k as f64;
        (sph_harm_y_all(8, 8, x.acos(), j as f64 * h).unwrap(), w * h)
    }).collect();
    let mut worst = 0.0f64;
    for (n, m) in (0..9usize).flat_map(|n| (-(n as i64)..=n as i64).map(move |m| (n, m))) {
        for (l, k) in (0..9usize).flat_map(|n| (-(n as i64)..=n as i64).map(move |m| (n, m))) {
            let (mut re, mut im) = (0.0, 0.0);
            for (t, w) in &y {
                let (a, b) = (t.get(n, m).unwrap().y, t.get(l, k).unwrap().y);
                re += w * (a.0 * b.0 + a.1 * b.1);
                im += w * (a.0 * b.1 - a.1 * b.0);
            }
            worst = worst.max((re - ((n, m) == (l, k)) as u8 as f64).abs()).max(im.abs());
        }
    }
    assert!(worst < 1e-13, "{worst}");
}

#[test]
fn addition_theorem() {
    // DLMF 14.30.9
    let pts = [(0.3, 1.0), (2.9, -2.0), (1.5, 40.0), (0.0, 0.4), (1e-9, 3.0)];
    for l in [0i64, 1, 5, 60, 400] {
        for (t1, f1) in pts {
            for (t2, f2) in pts {
                let s: f64 = (-l..=l).map(|m| {
                    let (a, b) = (sph_harm_y(l, m, t1, f1).unwrap().y, sph_harm_y(l, m, t2, f2).unwrap().y);
                    a.0 * b.0 + a.1 * b.1
                }).sum();
                let (t1, f1, t2, f2): (f64, f64, f64, f64) = (t1, f1, t2, f2);
                let c = t1.cos() * t2.cos() + t1.sin() * t2.sin() * (f1 - f2).cos();
                let want = p(A, l, 0, c.clamp(-1.0, 1.0), Norm::None).unwrap()[0];
                let got = s * 4.0 * std::f64::consts::PI / (2 * l + 1) as f64;
                assert!((got - want).abs() < 1e-15 * (20 + l * l) as f64, "{l} {got} {want}");
            }
        }
    }
}

#[test]
fn wronskians_and_cross_products() {
    // DLMF 14.2.4, 14.2.10 (P Q' - P' Q) and 14.2.5, 14.2.11 (degrees n, n+1)
    for x in [1e-9f64, 0.3, -0.8, 0.99999, 1.00001, 1.3, 4.0, 60.0, -2.0] {
        for n in [0i64, 1, 2, 7, 30, 60] {
            for m in [0, 1, 2, n / 2, n] {
                if m > n {
                    continue;
                }
                let (a, b) = (p(A, n, m, x, Norm::None).unwrap(), q(A, n, m, x).unwrap());
                let h: f64 = ((n - m + 1)..=(n + m)).map(|j| j as f64).product();
                let s = if x.abs() > 1.0 && m % 2 == 1 { -1.0 } else { 1.0 };
                let w = s * h / ((1.0 - x) * (1.0 + x));
                let r = (a[0] * b[1] - a[1] * b[0]) / w - 1.0;
                let size = (a[0] * b[1] / w).abs() + 1.0;
                assert!(r.abs() < 1e-14 * size, "{x} {n} {m} {r} {size}");
                let (c, d) = (p(A, n + 1, m, x, Norm::None).unwrap(), q(A, n + 1, m, x).unwrap());
                let w = s * h / (n - m + 1) as f64;
                // x < -1: P_n^m Q_(n+1)^m changes sign with x
                let r = (c[0] * b[0] - a[0] * d[0]) / w - 1.0;
                assert!(r.abs() < 1e-14 * ((c[0] * b[0] / w).abs() + 1.0), "{x} {n} {m} {r}");
            }
        }
    }
}

#[test]
fn recurrence_in_the_degree() {
    // DLMF 14.10.3 for P and Q
    for x in [0.123, 0.9, 1.01, 3.0] {
        for (n, m) in [(3i64, 1i64), (20, 4), (21, 17), (900, 3), (40, 0)] {
            for f in [|n, m, x| p(A, n, m, x, Norm::None).unwrap()[0], |n, m, x| q(A, n, m, x).unwrap()[0]] {
                let v = [(n - m + 1) as f64 * f(n + 1, m, x), -(2 * n + 1) as f64 * x * f(n, m, x), (n + m) as f64 * f(n - 1, m, x)];
                if v.iter().all(|v| v.is_finite()) {
                    assert!((v[0] + v[1] + v[2]).abs() <= 1e-15 * v.iter().map(|v| v.abs()).sum::<f64>(), "{x} {n} {m} {v:?}");
                }
            }
        }
    }
}

#[test]
fn derivatives_are_differences() {
    let h = 1e-5;
    let d = |f: &dyn Fn(f64) -> f64, x: f64| (f(x + h) - f(x - h)) / (2.0 * h);
    for (n, m) in [(4i64, 0i64), (5, 1), (6, 2), (6, 3), (7, 7), (6, -2)] {
        for x in [0.2, -0.6, 1.5, -1.8] {
            for f in [&(|x| p(A, n, m, x, Norm::Full).unwrap()) as &dyn Fn(f64) -> [f64; 3], &|x| q(A, n, m, x).unwrap()] {
                let v = f(x);
                for i in 0..2 {
                    let e = d(&|x| f(x)[i], x);
                    assert!((e - v[i + 1]).abs() < 1e-6 * (v[i + 1].abs() + 100.0 * v[i].abs() + 1e-9), "{n} {m} {x} {i} {e} {v:?}");
                }
            }
        }
        for t in [0.5, -0.5, 4.0, 2.8] {
            let f = |t| sph_harm_y(n, m, t, 0.4).unwrap();
            let (e, v) = (d(&|t| f(t).grad[1].1, t), f(t).hess[1].1);
            assert!((e - v).abs() < 1e-7 * (1.0 + v.abs()));
            let (e, v) = (d(&|t| f(t).grad[0].0, t), f(t).hess[0].0);
            assert!((e - v).abs() < 1e-7 * (1.0 + v.abs()));
            let (e, v) = (d(&|s| sph_harm_y(n, m, t, s).unwrap().grad[1].0, 0.4), f(t).hess[2].0);
            assert!((e - v).abs() < 1e-7 * (1.0 + v.abs()));
        }
    }
}

#[test]
fn signs_of_the_angles() {
    // N is even in theta; Y(-phi) is the conjugate; and against the angle reduced by hand where that is exact enough
    for t in [0.3, 2.0, 100.0, 3e7, 4e7, 5e7, 1e15, 1e22, 3e100, 7e200, 1e300, 1.7e308] {
        for m in [0, 1, 2, 3] {
            let (a, b) = (sph_legendre_p(4, m, t).unwrap(), sph_legendre_p(4, m, -t).unwrap());
            assert_eq!([a[0], a[1], a[2]], [b[0], -b[1], b[2]], "{t} {m}");
            let (a, b) = (sph_harm_y(4, m, 0.9, t).unwrap().y, sph_harm_y(4, m, 0.9, -t).unwrap().y);
            assert_eq!(a, (b.0, -b.1), "{t} {m}");
        }
    }
    // cos(10^22) and sin(10^22), known to 17 digits (also check/, by integers)
    let (c, s) = (0.5232147853951389f64, -0.8522008497671888f64);
    let k = (0.75 / std::f64::consts::PI).sqrt();
    let y = sph_harm_y(1, 0, 1e22, 0.0).unwrap().y.0 / k;
    assert!((y - c).abs() < 1e-15);
    let y = sph_harm_y(1, 1, 1.0, -1e22).unwrap().y;
    let q = -(0.375 / std::f64::consts::PI).sqrt() * 1f64.sin();
    assert!((y.0 / q - c).abs() < 1e-15 && (y.1 / q + s).abs() < 1e-15);
}
