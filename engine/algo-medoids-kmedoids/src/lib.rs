//! k-medoids: PAM, FastPAM1, FasterPAM, alternation, CLARA, exact search, and the line. See SPEC.md.
mod dist;
mod line;
mod matrix;
mod num;
pub use dist::{distances, Metric};
pub use line::line;
pub use matrix::Problem;

/// Called regularly; `true` stops the computation with `Error::Cancelled`.
pub type Cancel<'c> = &'c mut dyn FnMut() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A length does not fit n (or d), or n = 0 or d = 0.
    BadShape,
    /// k = 0 or k > n.
    BadK,
    NotFinite,
    /// A negative dissimilarity or weight.
    Negative,
    /// d(i, i) is not 0.
    Diagonal,
    /// A medoid or sample index is not below n.
    BadIndex,
    /// A medoid or sample index occurs twice.
    Repeated,
    /// A sample has fewer than k points, or there is no sample.
    BadSample,
    /// `line`: 2^32 points or more (its tables hold u32).
    TooLarge,
    /// A distance is above the largest double.
    Overflow,
    /// The exact search used its nodes up: there is no result.
    NodeLimit,
    OutOfMemory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}

/// Numbers of the input. Every f64 is taken as exactly the number it is.
#[derive(Clone, Copy, Debug)]
pub enum Values<'a> {
    Float(&'a [f64]),
    Int(&'a [i64]),
}

impl Values<'_> {
    pub fn len(&self) -> usize {
        match self {
            Values::Float(x) => x.len(),
            Values::Int(x) => x.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[derive(Clone, Copy, Debug)]
pub enum Start<'a> {
    /// The k medoids of BUILD, in the order they were chosen.
    Build(usize),
    /// These medoids, in this order.
    Given(&'a [usize]),
}

/// What is known about the medoids returned.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Nothing: they were given, or are the best of CLARA's samples.
    Evaluated,
    /// No exchange of one medoid for one other point lowers TD.
    SwapOptimal,
    /// One more round of the alternation changes nothing. An exchange may still lower TD.
    Stable,
    /// No k-subset has a lower TD.
    Optimal,
    /// The limit on swaps or rounds was reached while an improvement was at hand.
    Limit,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Swap {
    pub removed: usize,
    pub added: usize,
    /// TD after the swap, rounded to nearest.
    pub td: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Clustering {
    /// Ascending.
    pub medoids: Vec<usize>,
    /// For each point the position in `medoids` of the nearest one, the smallest position on ties.
    pub labels: Vec<u32>,
    /// The exact TD rounded to nearest, ties to even (infinity above the range of doubles).
    pub td: f64,
    /// The exact TD if all input is `Values::Int` (or no weights) and it is below 2^127.
    pub td_int: Option<i128>,
    pub status: Status,
    /// The swaps in order, the first ones only if there were more than `Problem::list_swaps` allows.
    pub swaps: Vec<Swap>,
    /// How many swaps were made.
    pub swapped: u64,
    pub passes: u64,
}

/// 1 - d1/d2 with the distances to the nearest and second nearest medoid.
#[derive(Clone, Debug, PartialEq)]
pub struct Gap {
    pub values: Vec<f64>,
    /// Weighted mean; `None` if all weights are 0.
    pub mean: Option<f64>,
}

const PERIOD: usize = 1 << 18;

/// Polls once at the start and then after each PERIOD steps of work.
pub(crate) struct Clock<'c> {
    cancel: Cancel<'c>,
    done: usize,
}

impl<'c> Clock<'c> {
    fn new(cancel: Cancel<'c>) -> Self {
        Clock { cancel, done: PERIOD }
    }
    fn tick(&mut self, work: usize) -> Result<(), Error> {
        self.done = self.done.saturating_add(work);
        if self.done >= PERIOD {
            self.done = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }
}

/// n copies of v, or `OutOfMemory`.
pub(crate) fn filled<T: Clone>(n: usize, v: T) -> Result<Vec<T>, Error> {
    let mut r = room(n)?;
    r.resize(n, v);
    Ok(r)
}

/// `filled` with a poll for each PERIOD entries, for arrays that take long to write.
pub(crate) fn filled_polling<T: Clone>(n: usize, v: T, clock: &mut Clock) -> Result<Vec<T>, Error> {
    let mut r = room(n)?;
    while r.len() < n {
        let more = PERIOD.min(n - r.len());
        clock.tick(more)?;
        r.resize(r.len() + more, v.clone());
    }
    Ok(r)
}

pub(crate) fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut r = Vec::new();
    r.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(r)
}

/// Sorts by an order without equal elements: blocks, then merges, with polls.
pub(crate) fn sort_polling<T: Copy>(v: &mut Vec<T>, less: impl Fn(&T, &T) -> bool, clock: &mut Clock) -> Result<(), Error> {
    const BLOCK: usize = 1 << 12;
    for b in v.chunks_mut(BLOCK) {
        clock.tick(16 * b.len())?;
        b.sort_unstable_by(|a, b| if less(a, b) { std::cmp::Ordering::Less } else { std::cmp::Ordering::Greater });
    }
    let n = v.len();
    if n <= BLOCK {
        return Ok(());
    }
    let mut to = room(n)?;
    let mut size = BLOCK;
    while size < n {
        for pair in v.chunks(2 * size) {
            let (mut a, mut b) = pair.split_at(size.min(pair.len()));
            while let (Some(x), Some(y)) = (a.first(), b.first()) {
                clock.tick(4)?;
                if less(y, x) {
                    to.push(*y);
                    b = &b[1..];
                } else {
                    to.push(*x);
                    a = &a[1..];
                }
            }
            to.extend_from_slice(a);
            to.extend_from_slice(b);
        }
        std::mem::swap(v, &mut to);
        to.clear();
        size = size.saturating_mul(2);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sorting() {
        let mut s = 1u64;
        for n in [0, 1, 2, 4095, 4096, 4097, 8192, 8193, 12289, 50_000] {
            let mut v: Vec<(u64, usize)> = (0..n)
                .map(|i| {
                    s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
                    (s >> 52, i)
                })
                .collect();
            let mut w = v.clone();
            w.sort();
            sort_polling(&mut v, |a, b| a < b, &mut Clock::new(&mut || false)).unwrap();
            assert!(v == w, "{n}");
        }
        // a million points: polls all along, not only at the ends
        let mut polls = 0;
        let mut v: Vec<usize> = (0..1 << 20).rev().collect();
        sort_polling(&mut v, |a, b| a < b, &mut Clock::new(&mut || { polls += 1; false })).unwrap();
        assert!(polls >= 100 && v[0] == 0 && v.is_sorted(), "{polls} polls");
    }
    #[test]
    fn arrays() {
        assert_eq!(filled(3, 7u8), Ok(vec![7; 3]));
        // more bytes than an address space has: an error, not an abort
        assert_eq!(filled(usize::MAX, 0u64), Err(Error::OutOfMemory));
        assert_eq!(room::<u64>(usize::MAX), Err(Error::OutOfMemory));
        let mut polls = 0;
        let mut count = || {
            polls += 1;
            false
        };
        assert_eq!(filled_polling(3 * PERIOD + 1, 9u8, &mut Clock::new(&mut count)), Ok(vec![9; 3 * PERIOD + 1]));
        assert_eq!(polls, 3);
        assert_eq!(filled_polling(usize::MAX, 0u64, &mut Clock::new(&mut || false)), Err(Error::OutOfMemory));
        for stop in 1..=3 {
            let mut seen = 0;
            let mut cancel = || {
                seen += 1;
                seen == stop
            };
            assert_eq!(filled_polling(3 * PERIOD, 9u8, &mut Clock::new(&mut cancel)), Err(Error::Cancelled));
        }
    }
}
