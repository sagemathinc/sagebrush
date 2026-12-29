//! The iterations end as soon as they should. A wrong shift, angle or step can still end at the right answer, only later: so the number of questions to `cancel`, which goes with
//! the work and is the same on every run, is held near what was counted when the numbers were settled.
mod common;
use common::*;
use std::cell::Cell;
use svd_dense::{bidiagonal_svd, svd, Mat, Method, Side, Vectors, C64};

fn asked(f: impl FnOnce(&dyn Fn() -> bool)) -> usize {
    let n = Cell::new(0);
    f(&|| {
        n.set(n.get() + 1);
        false
    });
    n.get()
}
/// QR iteration, down and up: a question for each 2^20 entries touched.
#[test]
fn sweeps_of_qr_iteration() {
    let n = 1500;
    let mut r = Rng(91);
    let (mut d, mut e): (Vec<f64>, Vec<f64>) = ((0..n).map(|i| (2.0 + r.gauss()) * 1.002f64.powi(-(i as i32))).collect(), (1..n).map(|i| r.gauss() * 1.002f64.powi(-(i as i32))).collect());
    for name in ["down", "up"] {
        let k = asked(|c| drop(bidiagonal_svd(&d, &e, Side::Upper, false, Method::QrIteration, c).unwrap()));
        println!("{name} {k}");
        assert!(k <= 23, "{name}: {k}"); // (22)
        d.reverse();
        e.reverse();
    }
}
/// Two columns are orthogonal after one rotation: 4 questions around the passes over whole arrays, 2 columns of pivoting, and 2 in each of two sweeps, the second of which finds nothing to do.
#[test]
fn one_rotation_for_two_columns() {
    let a = Mat::new(3, 2, vec![1.0, 2.0, 3.0, 4.0, -5.0, 7.0]).unwrap();
    assert_eq!(asked(|c| drop(svd(&a, Vectors::None, Method::Jacobi, c).unwrap())), 10);
    let a = Mat::new(2, 2, vec![C64::new(1.0, 2.0), C64::new(3.0, 4.0), C64::new(-5.0, 7.0), C64::new(1.0, 1.0)]).unwrap();
    assert_eq!(asked(|c| drop(svd(&a, Vectors::None, Method::Jacobi, c).unwrap())), 10);
}
/// Jacobi's sweeps: one question for each column of each.
#[test]
fn sweeps_of_jacobi() {
    let a = random::<f64>(&mut Rng(92), 60, 50);
    let k = asked(|c| drop(svd(&a, Vectors::None, Method::Jacobi, c).unwrap()));
    println!("{k}");
    assert!(k <= 500, "{k}"); // (451)
}
