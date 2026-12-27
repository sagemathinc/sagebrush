use crate::Error;

/// Counts work and asks the caller's cancel function about once per 2^16 units.
pub struct Ticker<'a> {
    cancel: &'a mut dyn FnMut() -> bool,
    left: usize,
    /// About the work done so far.
    done: u64,
    /// Stop with `Error::Cancelled` and set `over` when `done` is above this.
    pub budget: Option<u64>,
    pub over: bool,
}

const STEP: usize = 1 << 16;

impl<'a> Ticker<'a> {
    pub fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Ticker { cancel, left: 0, done: 0, budget: None, over: false }
    }
    #[inline]
    pub fn tick(&mut self, work: usize) -> Result<(), Error> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.ask(work)
    }
    /// Allows `work` more units from now on.
    pub fn allow(&mut self, work: u64) {
        self.budget = Some(self.done.saturating_add(work));
    }
    #[cold]
    fn ask(&mut self, work: usize) -> Result<(), Error> {
        self.left = STEP;
        self.done = self.done.saturating_add(work.max(STEP) as u64);
        if self.budget.is_some_and(|b| self.done > b) {
            self.over = true;
            return Err(Error::Cancelled);
        }
        if (self.cancel)() {
            Err(Error::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Sorts, asking on the way: a long slice is parted at its median until the pieces are short. No two elements may be equal
/// (or it must not matter which comes first).
pub fn sort_asking<T: Ord>(v: &mut [T], t: &mut Ticker) -> Result<(), Error> {
    t.tick(v.len())?;
    if v.len() <= 1 << 17 {
        v.sort_unstable();
        return Ok(());
    }
    let mid = v.len() / 2;
    v.select_nth_unstable(mid);
    let (a, b) = v.split_at_mut(mid);
    sort_asking(a, t)?;
    sort_asking(b, t)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_sorts_ask() {
        let n = 1 << 20;
        let mut v: Vec<u32> = (0..n).map(|k| (u64::from(k) * 7919 % u64::from(n)) as u32).collect();
        let mut asked = 0;
        let mut count = || {
            asked += 1;
            false
        };
        sort_asking(&mut v, &mut Ticker::new(&mut count)).unwrap();
        assert!(v.iter().copied().eq(0..n));
        // 1 + 2 + 4 + 8 pieces
        assert_eq!(asked, 15);
        assert_eq!(sort_asking(&mut v, &mut Ticker::new(&mut || true)), Err(Error::Cancelled));
    }
}
