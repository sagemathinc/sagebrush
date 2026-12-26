//! The SVD by its certificate: with |A - U S V*| and |U*U - I|, |V*V - I| small, Weyl's theorem bounds every singular value's error.
use pade_fh::*;
fn no() -> bool {
    false
}
struct R(u64);
impl R {
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 12) as f64 / (1u64 << 51) as f64 - 1.0
    }
}
fn mul(a: C64, b: C64) -> C64 {
    a * b
}
fn conj(a: C64) -> C64 {
    C64::new(a.re, -a.im)
}
/// Largest entry of A - U S V*, and of U*U - I and V*V - I over the columns with s > 0
fn defects(a: &[C64], d: &Svd<C64>) -> (f64, f64) {
    let k = d.s.len();
    let size = |x: C64| x.re.hypot(x.im);
    let mut worst = 0.0f64;
    for i in 0..d.rows {
        for j in 0..d.cols {
            let mut s = a[i * d.cols + j];
            for l in 0..k {
                s = s - mul(mul(d.u[i * k + l], C64::new(d.s[l], 0.0)), conj(d.v[j * k + l]));
            }
            worst = worst.max(size(s));
        }
    }
    let mut orth = 0.0f64;
    for (m, rows) in [(&d.u, d.rows), (&d.v, d.cols)] {
        for p in (0..k).filter(|p| d.s[*p] > 0.0) {
            for q in (0..k).filter(|q| d.s[*q] > 0.0) {
                let mut s = C64::new(if p == q { -1.0 } else { 0.0 }, 0.0);
                for i in 0..rows {
                    s = s + mul(conj(m[i * k + p]), m[i * k + q]);
                }
                orth = orth.max(size(s));
            }
        }
    }
    (worst, orth)
}
fn up(d: &Svd<f64>) -> Svd<C64> {
    let c = |v: &[f64]| v.iter().map(|x| C64::new(*x, 0.0)).collect();
    Svd { u: c(&d.u), s: d.s.clone(), v: c(&d.v), rows: d.rows, cols: d.cols }
}
#[test]
fn certificates() {
    let mut r = R(1);
    for (rows, cols) in [(1, 1), (1, 7), (7, 1), (5, 5), (20, 30), (30, 20), (60, 61)] {
        for kind in 0..6 {
            let a: Vec<C64> = (0..rows * cols)
                .map(|k| {
                    let (i, j) = (k / cols, k % cols);
                    let g = C64::new(r.f(), if kind == 1 { r.f() } else { 0.0 });
                    match kind {
                        0 | 1 => g,
                        2 => C64::new(1.0 / (i + j + 1) as f64, 0.0),                           // Hilbert
                        3 => C64::new(((i % 3) * (j % 2)) as f64, 0.0),                         // rank 1
                        4 => C64::new(g.re * 10f64.powi(-(3 * i as i32) - 2 * j as i32), 0.0),  // graded
                        _ => C64::new(if (i * 7 + j * 3) % 5 == 0 { g.re } else { 0.0 }, 0.0),  // many zeros
                    }
                })
                .collect();
            let c = svd_complex(&a, rows, cols, &no).unwrap();
            let re: Vec<f64> = a.iter().map(|x| x.re).collect();
            let all = [Some((c.clone(), a.clone())), if kind == 1 { None } else { Some((up(&svd(&re, rows, cols, &no).unwrap()), a.clone())) }];
            for (d, a) in all.into_iter().flatten() {
                let (e, o) = defects(&a, &d);
                let top = d.s[0];
                assert!(e <= 1e-14 * top * 5.0 && o < 1e-12, "{rows}x{cols} kind {kind}: {e:e} {o:e} {top}");
                assert!(d.s.windows(2).all(|p| p[0] >= p[1]) && d.s.len() == rows.min(cols));
            }
            let s = singular_values_complex(&a, rows, cols, &no).unwrap();
            assert!(s.iter().zip(&c.s).all(|(x, y)| (x - y).abs() <= 1e-14 * c.s[0]));
        }
    }
}
#[test]
fn known_values() {
    let s = singular_values(&[3.0, 0.0, 4.0, 5.0], 2, 2, &no).unwrap(); // 3 sqrt 5, sqrt 5
    assert!((s[0] - 45f64.sqrt()).abs() < 2e-15 * 7.0 && (s[1] - 5f64.sqrt()).abs() < 1e-15 * 3.0);
    // columns scaled apart: high relative accuracy (Jacobi's strength); diag(1, 1e-200) times a rotation-like matrix
    let s = singular_values(&[1.0, 1e-20, 1.0, -1e-20], 2, 2, &no).unwrap();
    assert!((s[0] / 2f64.sqrt() - 1.0).abs() < 1e-15 && (s[1] / (2f64.sqrt() * 1e-20) - 1.0).abs() < 1e-15);
    assert_eq!(singular_values(&[0.0; 6], 2, 3, &no).unwrap(), [0.0, 0.0]);
    assert!((singular_values(&[1e308, 1e308], 1, 2, &no).unwrap()[0] / (2f64.sqrt() * 1e308) - 1.0).abs() < 1e-15);
    assert_eq!(singular_values(&[f64::MAX; 4], 2, 2, &no), Err(Error::Range)); // 2 MAX
    assert_eq!(singular_values(&[5e-324], 1, 1, &no).unwrap(), [5e-324]);
}
#[test]
fn errors() {
    assert_eq!(singular_values(&[1.0], 1, 2, &no), Err(Error::Shape));
    assert_eq!(singular_values(&[1.0, f64::NAN], 1, 2, &no), Err(Error::NonFinite(1)));
    assert_eq!(singular_values(&[], usize::MAX, 2, &no), Err(Error::TooLarge));
    assert_eq!(singular_values(&[], 0, 5, &no), Ok(vec![]));
    assert_eq!(singular_values(&[1.0; 4], 2, 2, &|| true), Err(Error::Cancelled));
}
