//! Shared by the tests: matrices, a small generator of random numbers, and the check.
#![allow(dead_code)]
use svd_check::{verify, Report, Z};
use svd_dense::{Mat, Scalar, Svd, Vectors, C64};

pub fn never() -> bool {
    false
}
pub const EPS: f64 = f64::EPSILON;

/// SplitMix64 (Steele, Lea and Flood 2014; the constants of S. Vigna's public-domain splitmix64.c).
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E3779B97F4A7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58476D1CE4E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D049BB133111EB);
        z ^ (z >> 31)
    }
    /// in [0, 1)
    pub fn f(&mut self) -> f64 {
        (self.next() >> 11) as f64 / (1u64 << 53) as f64
    }
    /// normal, by Box and Muller's formula
    pub fn gauss(&mut self) -> f64 {
        (-2.0 * (1.0 - self.f()).ln()).sqrt() * (std::f64::consts::TAU * self.f()).cos()
    }
}

/// An entry made of two reals.
pub trait Entry: Scalar {
    fn two(a: f64, b: f64) -> Self;
}
impl Entry for f64 {
    fn two(a: f64, _: f64) -> f64 {
        a
    }
}
impl Entry for C64 {
    fn two(a: f64, b: f64) -> C64 {
        C64::new(a, b)
    }
}

pub fn build<T: Entry>(m: usize, n: usize, mut f: impl FnMut(usize, usize) -> T) -> Mat<T> {
    let mut d = Vec::new();
    for j in 0..n {
        for i in 0..m {
            d.push(f(i, j));
        }
    }
    Mat::new(m, n, d).unwrap()
}
pub fn random<T: Entry>(r: &mut Rng, m: usize, n: usize) -> Mat<T> {
    build(m, n, |_, _| T::two(r.gauss(), r.gauss()))
}
pub fn z<T: Scalar>(a: &Mat<T>) -> Vec<Z> {
    a.data().iter().map(|x| (x.re(), x.im())).collect()
}

/// The shapes `vectors` promises, and the check to `tol`.
pub fn good<T: Scalar>(name: &str, a: &Mat<T>, r: &Svd<T>, vectors: Vectors, tol: f64) -> Report {
    let (m, n) = (a.rows(), a.cols());
    let k = m.min(n);
    let (u, v) = (r.u.as_ref().unwrap(), r.v.as_ref().unwrap());
    let want = if vectors == Vectors::Full { (m, n) } else { (k, k) };
    assert_eq!((u.rows(), v.rows(), (u.cols(), v.cols())), (m, n, want), "{name}");
    verify(m, n, &z(a), u.cols(), &z(u), &r.s, v.cols(), &z(v), tol).unwrap_or_else(|e| panic!("{name} {m} x {n}: {e}"))
}
/// The bound the tests hold the check to: 30 k eps, k the longer side + 4 (the residual and U^H U - I in the
/// Frobenius norm).
pub fn tol(m: usize, n: usize) -> f64 {
    30.0 * (m.max(n) as f64 + 4.0) * EPS
}
