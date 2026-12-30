//! What came with taking out the limits on sizes and steps: lengths with any prime factor, factorizations in panels, and
//! Stop within one product, factorization or transform.

use nu_ode_exponential::*;
use std::cell::Cell;

fn wave(n: usize) -> Vec<C64> {
    (0..n).map(|i| c64((1.0 + (i * i % 97) as f64).sin(), (0.3 * i as f64).cos())).collect()
}

/// A cancel callback that says stop at its k-th question.
fn after(k: u32, asked: &Cell<u32>) -> impl Fn() -> bool + '_ {
    move || {
        asked.set(asked.get() + 1);
        asked.get() >= k
    }
}

/// Lengths with prime factors above 31, against the defining sum.
#[test]
fn transforms_of_any_length() {
    for n in [1usize, 37, 82, 97, 101 * 4, 41 * 43, 1009] {
        let x = wave(n);
        let mut y = x.clone();
        assert!(Fft::new(n).unwrap().transform(&mut y, false));
        for k in 0..n {
            let mut s = c64(0.0, 0.0);
            for (j, &v) in x.iter().enumerate() {
                let a = -2.0 * std::f64::consts::PI * ((j * k % n) as f64 / n as f64);
                s = s + v * c64(a.cos(), a.sin());
            }
            assert!((s - y[k]).abs() < 1e-13 * n as f64, "{n} {k}");
        }
        assert!(Fft::new(n).unwrap().transform(&mut y, true));
        assert!(x.iter().zip(&y).all(|(a, b)| (a.times(n as f64) - *b).abs() < 1e-13 * n as f64), "{n}");
    }
    // a periodic problem on such a grid: u_t = u_xx for cos x
    let g = Grid::line(74, 0.0, 2.0 * std::f64::consts::PI);
    let p = burgers(g, 0.5, Dealias::TwoThirds).unwrap();
    let u = vec![g.sample(|x, _| 1e-9 * x.cos())];
    let s = p.solve(Method::Krogstad4, &u, 0.0, &[1.0], 0.1, &Options::default()).unwrap();
    assert!((s.values[0][0][0] / 1e-9 - (-0.5f64).exp()).abs() < 1e-9);
}

fn matrix(n: usize) -> Matrix {
    // no diagonal dominance: rows are interchanged
    Matrix::from_fn(n, |i, j| ((i * 7919 + j * 104729 + i * j) % 1009) as f64 / 500.0 - 1.0).unwrap()
}

/// The factorization in panels (from order 257 on): (I - g A) x = b.
#[test]
fn factorizations_in_panels() {
    for n in [256usize, 257, 300, 384, 401] {
        let a = matrix(n);
        let x: Vec<f64> = (0..n).map(|i| (i as f64).sin()).collect();
        let mut ax = vec![0.0; n];
        LinearPart::apply(&a, &x, &mut ax);
        let mut b: Vec<f64> = x.iter().zip(&ax).map(|(x, y)| x - 0.7 * y).collect();
        let f = a.factor(0.7, None).unwrap();
        a.solve(&f, &mut b).unwrap();
        let off = b.iter().zip(&x).fold(0.0f64, |m, (p, q)| m.max((p - q).abs()));
        assert!(off < 1e-9, "{n} {off}");
    }
    // I - A with an empty column in the second panel
    let a = Matrix::from_fn(300, |i, j| if i == j && j == 100 { 1.0 } else { 0.0 }).unwrap();
    assert_eq!(a.factor(1.0, None).err(), Some(Error::Singular));
}

#[test]
fn stop_within_one_step() {
    let asked = Cell::new(0);
    assert_eq!(matrix(700).factor(0.7, Some(&after(20, &asked))).err(), Some(Error::Cancelled));
    asked.set(0);
    // the 7th question comes within the first product
    let a = Matrix::from_fn(1500, |i, j| if i == j { 1.0 } else { 0.0 }).unwrap();
    assert_eq!(phi_matrices(&a, 1, Some(&after(7, &asked))).err(), Some(Error::Cancelled));
    asked.set(0);
    let n = 5003;
    assert_eq!(Fft::new(n).unwrap().transform_polled(&mut wave(n), false, Some(&after(2, &asked))), Err(Error::Cancelled));
    // within N of a periodic problem: Cancelled, not NonFinite
    asked.set(0);
    let g = Grid::plane(64, 64, 1.0, 1.0);
    let p = allen_cahn(g, 0.01, Dealias::Off).unwrap();
    let r = p.solve(Method::Etd1, &[g.sample(|x, _| x)], 0.0, &[1.0], 0.1, &Options { cancel: Some(&after(50, &asked)), ..Default::default() });
    assert_eq!(r.err(), Some(Error::Cancelled));
}

/// Spaces of more than 100 dimensions: a rotation of 150 pairs in one substep.
#[test]
fn large_krylov_spaces() {
    let n = 300;
    let mut mv = |x: &[f64], y: &mut [f64]| {
        for i in 0..n / 2 {
            let w = 60.0 * (i + 1) as f64 / 150.0;
            (y[2 * i], y[2 * i + 1]) = (-w * x[2 * i + 1], w * x[2 * i]);
        }
    };
    let b: Vec<f64> = (0..n).map(|i| if i % 2 == 0 { 1.0 } else { 0.0 }).collect();
    let r = phi_action(&mut mv, n, 1.0, &[&b], 1e-10, &KrylovOptions { max_dim: 160, ..Default::default() }, None).unwrap();
    assert_eq!(r.substeps, 1);
    assert!(r.products > 60 && r.products < 160, "{}", r.products);
    for i in 0..n / 2 {
        let w = 60.0 * (i + 1) as f64 / 150.0;
        assert!((r.value[2 * i] - w.cos()).abs() < 1e-10 && (r.value[2 * i + 1] - w.sin()).abs() < 1e-10);
    }
}
