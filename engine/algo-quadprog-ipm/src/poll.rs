//! The cancel check, asked after a bounded amount of work.

use crate::Stop;
use std::cell::Cell;

/// Elementary steps between two questions: some hundredths of a second.
const STEPS: usize = 1 << 24;

pub struct Poll<'a> {
    stop: Stop<'a>,
    left: Cell<usize>,
    hit: Cell<bool>,
}

impl<'a> Poll<'a> {
    pub fn new(stop: Stop<'a>) -> Self {
        Poll { stop, left: Cell::new(STEPS), hit: Cell::new(false) }
    }
    /// Asks now. Once the answer was yes it stays yes, without asking again.
    pub fn ask(&self) -> bool {
        self.left.set(STEPS);
        if !self.hit.get() {
            self.hit.set((self.stop)());
        }
        self.hit.get()
    }
    /// After `work` more steps: asks if it is time.
    #[inline]
    pub fn tick(&self, work: usize) -> bool {
        match self.left.get().checked_sub(work) {
            Some(k) => {
                self.left.set(k);
                self.hit.get()
            }
            None => self.ask(),
        }
    }
    /// After a pass over `terms` terms of sums in twice the precision.
    pub fn pass(&self, terms: usize) -> bool {
        self.tick(terms.saturating_mul(16))
    }
    pub fn hit(&self) -> bool {
        self.hit.get()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn asks_in_time_and_never_after_a_yes() {
        let asked = Cell::new(0);
        let f = || {
            asked.set(asked.get() + 1);
            asked.get() == 3
        };
        let p = Poll::new(&f);
        for k in 0..64 {
            // 16 ticks between two questions, the first one after 16
            assert_eq!(p.tick(STEPS / 16), k >= 50, "{k}");
        }
        assert!(p.ask() && p.hit() && asked.get() == 3);
    }
}
