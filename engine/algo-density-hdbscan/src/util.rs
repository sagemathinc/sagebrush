use crate::Error;

/// Counts work and asks the caller's cancel function about once per 2^16 units.
pub struct Ticker<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: usize,
}

pub const STEP: usize = 1 << 16;

impl<'a> Ticker<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Ticker { cancel, left: 0 }
    }
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.ask()
    }
    #[cold]
    fn ask(&mut self) -> Result<(), Error> {
        self.left = STEP;
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

pub fn with_room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

pub fn filled<T: Clone>(n: usize, x: T) -> Result<Vec<T>, Error> {
    let mut v = with_room(n)?;
    v.resize(n, x);
    Ok(v)
}

/// The number of requests that `f` makes.
#[cfg(test)]
pub fn requests(f: impl FnOnce(&mut Ticker) -> Result<(), Error>) -> usize {
    let mut asked = 0;
    let mut cancel = || {
        asked += 1;
        false
    };
    f(&mut Ticker::new(&mut cancel)).unwrap();
    asked
}
