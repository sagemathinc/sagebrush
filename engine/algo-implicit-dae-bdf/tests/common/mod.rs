#![allow(dead_code)]
/// xorshift64*, seeds given
pub struct Rng(pub u64);
impl Rng {
    pub fn u(&mut self) -> f64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as f64 / (1u64 << 53) as f64
    }
    /// in (-a, a)
    pub fn s(&mut self, a: f64) -> f64 {
        a * (2.0 * self.u() - 1.0)
    }
    pub fn below(&mut self, n: usize) -> usize {
        (self.u() * n as f64) as usize
    }
}
