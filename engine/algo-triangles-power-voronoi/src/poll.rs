//! When to ask the caller's `cancel`: work is charged in units, and the question comes after each block of units.

use crate::geo::Geo;
use crate::Error;

/// Units between two questions.  One unit is about the work on one line or one f64 sign (well under a microsecond).
const BLOCK: i64 = 4096;

pub(crate) struct Poll<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: i64,
}

/// Units for a few products or a division of numbers with so many bits (schoolbook; too high for huge numbers, which only
/// means more questions).
pub(crate) fn units(bits: u64) -> u64 {
    let limbs = bits / 64;
    1 + limbs.saturating_mul(limbs) / 16
}

impl<'a> Poll<'a> {
    pub(crate) fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Poll { cancel, left: 0 }
    }

    /// Charge for work about to be done.
    #[inline]
    pub(crate) fn spend(&mut self, units: u64) -> Result<(), Error> {
        self.left = self.left.saturating_sub_unsigned(units);
        if self.left < 0 {
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
            self.left = BLOCK;
        }
        Ok(())
    }

    /// Charge one unit, and the exact signs taken since the last call.
    #[inline]
    pub(crate) fn tick(&mut self, g: &Geo) -> Result<(), Error> {
        self.spend(1 + g.work.take())
    }
}
