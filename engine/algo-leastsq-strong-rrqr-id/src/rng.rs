//! A seeded generator: splitmix64 (Sebastiano Vigna's public-domain splitmix64.c, 2015).

use crate::scalar::Scalar;

pub(crate) struct Rng(pub u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = self.0;
        let z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        z ^ (z >> 31)
    }
    /// uniform in [-1, 1), a multiple of 2^-52
    fn unit(&mut self) -> f64 {
        (self.next() >> 11) as f64 / 4503599627370496.0 - 1.0
    }
    /// uniform in [-1, 1), or in the square of these for a complex entry
    pub fn entry<T: Scalar>(&mut self) -> T {
        let re = self.unit();
        T::from_parts(re, if T::COMPLEX { self.unit() } else { 0.0 })
    }
}
