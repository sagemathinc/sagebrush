//! Shared by the tests: a `cancel` with patience, and random numbers (xorshift, Marsaglia 2003).
#![allow(dead_code)]
use std::cell::Cell;

thread_local!(static ASKED: Cell<u32> = const { Cell::new(0) });
/// Says no 100000 times on a thread, then yes: a run that would never end becomes `Error::Cancelled`, and its test fails. All tests of
/// a file together ask less than 10000 times.
pub const GO: tv::Cancel = &|| {
    ASKED.set(ASKED.get() + 1);
    ASKED.get() > 100_000
};

pub struct Rng(pub u64);
impl Rng {
    pub fn draw(&mut self) -> u64 {
        // the seed changes the start value of the paper
        let mut z = self.0 ^ 88172645463325252;
        z ^= z << 13;
        z ^= z >> 7;
        z ^= z << 17;
        self.0 = z ^ 88172645463325252;
        z
    }
    pub fn unit(&mut self) -> f64 {
        (self.draw() >> 11) as f64 / (1u64 << 53) as f64
    }
}
