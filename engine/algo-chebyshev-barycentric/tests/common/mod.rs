//! Helpers of the tests: random numbers, and the way from this crate's results to the independent check.
#![allow(dead_code)]
use int_barycentric::*;
use int_barycentric_check as check;
pub use check::Z;

pub const ALL: u64 = u64::MAX;

pub fn go() -> impl FnMut() -> bool {
    || false
}

pub struct Rng(pub u64);

impl Rng {
    pub fn bits(&mut self) -> u64 {
        // s <- 5^27 s + 1 mod 2^64, upper half mixed into the lower one: nothing depends on its quality
        self.0 = self.0.wrapping_mul(5u64.pow(27)).wrapping_add(1);
        self.0 ^ self.0 >> 32
    }
    /// In [-1, 1).
    pub fn unit(&mut self) -> f64 {
        (self.bits() >> 11) as f64 / (1u64 << 52) as f64 - 1.0
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.bits() % n as u64) as usize
    }
    pub fn shuffle<X>(&mut self, x: &mut [X]) {
        for i in (1..x.len()).rev() {
            x.swap(i, self.below(i + 1));
        }
    }
}

pub trait Number: Scalar {
    fn z(self) -> Z;
    fn random(r: &mut Rng) -> Self;
    fn from_real(x: f64) -> Self;
    fn scaled(self, x: f64) -> Self;
}

impl Number for f64 {
    fn z(self) -> Z {
        [self, 0.0]
    }
    fn random(r: &mut Rng) -> f64 {
        r.unit()
    }
    fn from_real(x: f64) -> f64 {
        x
    }
    fn scaled(self, x: f64) -> f64 {
        self * x
    }
}

impl Number for C64 {
    fn z(self) -> Z {
        [self.re, self.im]
    }
    fn random(r: &mut Rng) -> C64 {
        C64::new(r.unit(), r.unit())
    }
    fn from_real(x: f64) -> C64 {
        C64::new(x, 0.0)
    }
    fn scaled(self, x: f64) -> C64 {
        C64::new(self.re * x, self.im * x)
    }
}

pub fn zs<T: Number>(x: &[T]) -> Vec<Z> {
    x.iter().map(|x| x.z()).collect()
}

pub fn nodes<T: Number>(x: &[T]) -> Nodes<T> {
    Nodes::new(x, ALL, &mut go()).unwrap()
}

pub fn lagrange<T: Number>(x: &[T], f: &[T], columns: usize) -> Lagrange<T> {
    Lagrange::new(nodes(x), f, columns, ALL, &mut go()).unwrap()
}

/// Certifies values and derivatives against the exact interpolant of the data at binary64 nodes.
#[allow(clippy::too_many_arguments)]
pub fn certify<T: Number>(x: &[T], s: &[usize], f: &[T], columns: usize, at: &[T], order: usize, values: &[T], bounds: &[f64]) -> check::Report {
    let (zx, zf, za) = (zs(x), zs(f), zs(at));
    let on: Vec<_> = at.iter().map(|a| x.iter().position(|x| x == a)).collect();
    let case = check::Case { nodes: &check::exact(&zx), multiplicities: s, data: &zf, columns, points: &check::exact(&za), on: &on, order };
    check::check_values(&case, &zs(values), bounds).unwrap()
}

/// The same for one of the closed forms.
pub fn certify_family(kind: Family, n: usize, (a, b): (f64, f64), f: &[f64], at: &[f64], order: usize, values: &[f64], bounds: &[f64]) -> check::Report {
    let (zf, za) = (zs(f), zs(at));
    let rounded = family(kind, n, a, b).points().to_vec();
    let on: Vec<_> = at.iter().map(|a| rounded.iter().position(|x| x == a)).collect();
    let exact = check::family(kind as u8, n, a, b);
    let case = check::Case { nodes: &exact, multiplicities: &vec![1; n], data: &zf, columns: 1, points: &check::exact(&za), on: &on, order };
    check::check_values(&case, &zs(values), bounds).unwrap()
}

pub fn family(kind: Family, n: usize, a: f64, b: f64) -> Nodes<f64> {
    Nodes::family(kind, n, a, b, ALL, &mut go()).unwrap()
}

pub const FAMILIES: [Family; 3] = [Family::ChebyshevFirst, Family::ChebyshevSecond, Family::Equispaced];
/// An interval so narrow, far from 0, that the nodes are a few units in the last place apart (relative width 2^-51 to 2^-43).
pub fn narrow(r: &mut Rng) -> (f64, f64) {
    let a = (1.0 + r.unit().abs()) * 2f64.powi(r.below(60) as i32 - 30) * if r.below(2) == 0 { 1.0 } else { -1.0 };
    (a, a + a.abs() * 2f64.powi(-44 - r.below(8) as i32) * (1.0 + r.unit().abs()))
}

pub const FORMS: [Form; 2] = [Form::First, Form::Second];

pub fn same<T: Number>(a: &[T], b: &[T]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.z().map(f64::to_bits) == b.z().map(f64::to_bits))
}
