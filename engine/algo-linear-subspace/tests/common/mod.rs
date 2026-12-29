//! Shared by the tests: random numbers, matrices, and the checks.
#![allow(dead_code)]
use la_subspace::{Mat, Scalar, C64};
use subspace_check::Z;

pub fn never() -> bool {
    false
}
pub const EPS: f64 = f64::EPSILON;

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
    pub fn gauss(&mut self) -> f64 {
        (-2.0 * (1.0 - self.f()).ln()).sqrt() * (std::f64::consts::TAU * self.f()).cos()
    }
    /// lo..=hi
    pub fn int(&mut self, lo: i64, hi: i64) -> i64 {
        lo + (self.next() % (hi - lo + 1) as u64) as i64
    }
}
pub fn build<T: Scalar>(m: usize, n: usize, mut f: impl FnMut(usize, usize) -> T) -> Mat<T> {
    let mut d = Vec::new();
    for j in 0..n {
        for i in 0..m {
            d.push(f(i, j));
        }
    }
    Mat::new(m, n, d).unwrap()
}
pub fn real(m: usize, n: usize, rows: &[f64]) -> Mat<f64> {
    Mat::from_row_major(m, n, rows).unwrap()
}
pub fn random<T: Scalar>(r: &mut Rng, m: usize, n: usize) -> Mat<T> {
    build(m, n, |_, _| T::from_parts(r.gauss(), r.gauss()))
}
pub fn z<T: Scalar>(a: &Mat<T>) -> Vec<Z> {
    a.data().iter().map(|x| (x.re(), x.im())).collect()
}
pub fn map<T: Scalar>(a: &Mat<T>, mut f: impl FnMut(usize, usize, T) -> T) -> Mat<T> {
    build(a.rows(), a.cols(), |i, j| f(i, j, a.get(i, j).unwrap()))
}
pub fn mul<T: Scalar>(a: &Mat<T>, b: &Mat<T>) -> Mat<T> {
    build(a.rows(), b.cols(), |i, j| (0..a.cols()).fold(T::default(), |t, l| t + a.get(i, l).unwrap() * b.get(l, j).unwrap()))
}
/// a double as Python's float.hex writes it
pub fn hex(s: &str) -> f64 {
    let (neg, s) = s.strip_prefix('-').map_or((false, s), |s| (true, s));
    let (m, e) = s.strip_prefix("0x").unwrap().split_once('p').unwrap();
    let v = u64::from_str_radix(&m.replace('.', ""), 16).unwrap() as f64 * 2f64.powi(e.parse::<i32>().unwrap() - if m.contains('.') { 4 * (m.len() as i32 - 2) } else { 0 });
    if neg { -v } else { v }
}
/// n orthonormal columns of length m (Gram and Schmidt, twice)
pub fn ortho<T: Scalar>(r: &mut Rng, m: usize, n: usize) -> Mat<T> {
    let mut q: Vec<Vec<T>> = Vec::new();
    for _ in 0..n {
        let mut v: Vec<T> = (0..m).map(|_| T::from_parts(r.gauss(), r.gauss())).collect();
        for _ in 0..3 {
            for u in &q {
                let c = u.iter().zip(&v).fold(T::default(), |t, (u, v)| t + u.conj() * *v);
                v.iter_mut().zip(u).for_each(|(v, u)| *v = *v - c * *u);
            }
            let l = v.iter().map(|x| x.re() * x.re() + x.im() * x.im()).sum::<f64>().sqrt();
            v.iter_mut().for_each(|x| *x = x.scale(1.0 / l));
        }
        q.push(v);
    }
    Mat::new(m, n, q.concat()).unwrap()
}
/// W diag(s) V^H for random W and V: a matrix with about these singular values
pub fn with_values<T: Scalar>(r: &mut Rng, m: usize, n: usize, s: &[f64]) -> Mat<T> {
    let (w, v) = (ortho::<T>(r, m, s.len()), ortho::<T>(r, n, s.len()));
    let ws = map(&w, |_, j, x| x.scale(s[j]));
    mul(&ws, &la_subspace::conj_transpose(&v).unwrap())
}
pub fn close<T: Scalar>(a: &Mat<T>, b: &Mat<T>) -> f64 {
    assert_eq!((a.rows(), a.cols()), (b.rows(), b.cols()));
    a.data().iter().zip(b.data()).map(|(x, y)| (*x - *y).re().hypot((*x - *y).im())).fold(0.0, |s, x| if x.is_nan() { f64::NAN } else { f64::max(s, x) })
}
/// The bound of the certificates: 20 (k + 4) eps for the longer side k.
pub fn tol(m: usize, n: usize) -> f64 {
    20.0 * (m.max(n) as f64 + 4.0) * EPS
}
/// Both kinds of entries.
pub fn both(f: fn(bool)) {
    f(false);
    f(true);
}
pub type C = C64;
