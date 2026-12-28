//! Compensated summation.

/// The sum of the values added, with the rounding errors kept apart, and the sum of their sizes.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Sum {
    s: f64,
    c: f64,
    pub size: f64,
}

/// a + b = s + e exactly: Ogita, Rump, Oishi (2005), Algorithm 3.1 (Knuth).
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let z = s - a;
    (s, (a - (s - z)) + (b - z))
}

impl Sum {
    /// One step of Ogita, Rump, Oishi (2005), Algorithm 4.1 (Sum2s).
    pub fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.s, x);
        self.s = s;
        self.c += e;
        self.size += x.abs();
    }

    pub fn value(&self) -> f64 {
        self.s + self.c
    }
}
