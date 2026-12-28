//! What a long call owes its caller: questions to `cancel`, and memory that is charged before it is asked from the system.
use crate::Error;

/// Units of work between two questions, at most.
pub const PERIOD: usize = 1 << 12;
/// Loops tell the meter at least this often, but for one pass over the rows of a node, or over the coefficients.
pub const PIECE: usize = 1 << 10;

pub struct Meter<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    since: usize,
    held: u64,
    max_bytes: u64,
}

impl<'a> Meter<'a> {
    /// Asks once at the start.
    pub fn new(max_bytes: u64, cancel: &'a mut dyn FnMut() -> bool) -> Result<Self, Error> {
        if cancel() {
            return Err(Error::Cancelled);
        }
        Ok(Meter { cancel, since: 0, held: 0, max_bytes })
    }

    /// Tells of `units` of work, at most `PIECE`, that come next.
    #[inline]
    pub fn work(&mut self, units: usize) -> Result<(), Error> {
        self.since += units;
        if self.since > PERIOD {
            self.since = units;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }

    /// Tells of any number of units: at most `PERIOD` go by without a question.
    pub fn long(&mut self, mut units: usize) -> Result<(), Error> {
        while units > PIECE {
            self.work(PIECE)?;
            units -= PIECE;
        }
        self.work(units)
    }

    /// An empty vector with room for `len`, charged first.
    pub fn room<X>(&mut self, len: usize) -> Result<Vec<X>, Error> {
        let bytes = (len as u64).checked_mul(std::mem::size_of::<X>() as u64).ok_or(Error::TooLarge)?;
        let needed = self.held.checked_add(bytes).ok_or(Error::TooLarge)?;
        if needed > self.max_bytes {
            return Err(Error::MemoryLimit { needed });
        }
        let mut v = Vec::new();
        v.try_reserve_exact(len).map_err(|_| Error::Allocation)?;
        self.held = needed;
        Ok(v)
    }

    /// `len` copies of `x`.
    pub fn filled<X: Copy>(&mut self, x: X, len: usize) -> Result<Vec<X>, Error> {
        let mut v = self.room(len)?;
        while v.len() < len {
            let to = len.min(v.len() + PIECE);
            self.work(to - v.len())?;
            v.resize(to, x);
        }
        Ok(v)
    }

    /// A copy with room for `more` further places.
    pub fn copied<X: Copy>(&mut self, x: &[X], more: usize) -> Result<Vec<X>, Error> {
        let mut v = self.room(x.len().checked_add(more).ok_or(Error::TooLarge)?)?;
        for piece in x.chunks(PIECE) {
            self.work(piece.len())?;
            v.extend_from_slice(piece);
        }
        Ok(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// However large one report is, a question goes with every 4096 units of it.
    #[test]
    fn long_reports() {
        let mut asked = 0;
        let mut cancel = || {
            asked += 1;
            false
        };
        Meter::new(0, &mut cancel).unwrap().long(PERIOD * 100).unwrap();
        assert!((100..=102).contains(&asked), "{asked}");
    }
}
