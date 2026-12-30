//! Quadratic assignment: for real n x n matrices A and B, a permutation p with a small (or large)
//! f(p) = sum over i, j of A[i,j] B[p(i),p(j)].
//!
//! `faq` and `two_opt` follow scipy.optimize.quadratic_assignment; `exact` finds the optimum for n <= 10.
//! Matrices are row by row in slices of n * n numbers. See SPEC.md.

mod assign;
mod exact;
mod exact_sum;
mod faq;
mod two_opt;

pub use exact::{exact, EXACT_MAX_N};
pub use exact_sum::ExactSum;
pub use faq::{faq, Faq, FaqOptions, Start};
pub use two_opt::{two_opt, TwoOpt, TwoOptOptions};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A or B doesn't have n * n entries.
    Shape,
    /// An entry of A or B is NaN or infinite.
    NotFinite,
    /// n is above EXACT_MAX_N for `exact`, or n * n beyond the address space.
    TooLarge,
    /// A pair of `partial_match` has an index past n, or an index comes twice.
    PartialMatch,
    /// The same for `partial_guess`.
    PartialGuess,
    /// `shuffle` or `fill` isn't a permutation of 0..(the number of free rows it is for).
    Order,
    /// The start isn't a doubly stochastic matrix of the free size (or isn't of numbers from 0 to 1, for uniforms).
    Start,
    /// The uniforms can't be balanced to a doubly stochastic matrix.
    NotBalanced,
    /// `max_iter` is 0, or `tol` isn't positive.
    Option,
    /// f(p) is beyond the largest f64.
    Overflow,
    /// No memory for the work arrays.
    Memory,
    /// The callback asked to stop.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Error::Shape => "A and B must be square and of equal size",
            Error::NotFinite => "A and B must contain finite numbers",
            Error::TooLarge => "the matrices are too large for this method",
            Error::PartialMatch => "the partial match must have distinct rows and columns below n",
            Error::PartialGuess => "the partial guess must have distinct rows and columns below n",
            Error::Order => "the order must be a permutation of the free positions",
            Error::Start => "the start must be a doubly stochastic matrix of the free size",
            Error::NotBalanced => "the start could not be balanced to a doubly stochastic matrix",
            Error::Option => "the number of iterations and the tolerance must be positive",
            Error::Overflow => "the value is too large for a double",
            Error::Memory => "out of memory",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}

/// Asks the caller's callback every STEP units of work whether to stop.
pub(crate) struct Poll<'a> {
    done: usize,
    cancel: &'a mut dyn FnMut() -> bool,
}

pub(crate) const STEP: usize = 1 << 20;

impl<'a> Poll<'a> {
    pub(crate) fn new(cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Poll { done: 0, cancel }
    }

    /// Report about `n` elementary steps.
    pub(crate) fn work(&mut self, n: usize) -> Result<(), Error> {
        self.done = self.done.saturating_add(n);
        if self.done >= STEP {
            self.done = 0;
            if (self.cancel)() {
                return Err(Error::Cancelled);
            }
        }
        Ok(())
    }

    /// `f` on the pieces of x in order, with a poll between them where they are many: for the passes over a whole matrix.
    pub(crate) fn pass(&mut self, x: &[f64], mut f: impl FnMut(&[f64])) -> Result<(), Error> {
        for piece in x.chunks(PIECE) {
            self.work(piece.len())?;
            f(piece);
        }
        Ok(())
    }
}

pub(crate) const PIECE: usize = 1 << 16;

pub(crate) fn filled<T: Clone>(n: usize, x: T) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    v.resize(n, x);
    Ok(v)
}

/// The checks shared by all methods.
pub(crate) fn admit(n: usize, a: &[f64], b: &[f64], poll: &mut Poll) -> Result<(), Error> {
    let size = n.checked_mul(n).ok_or(Error::TooLarge)?;
    if a.len() != size || b.len() != size {
        return Err(Error::Shape);
    }
    let mut finite = true;
    for x in [a, b] {
        poll.pass(x, |x| finite &= x.iter().all(|x| x.is_finite()))?;
    }
    if finite {
        Ok(())
    } else {
        Err(Error::NotFinite)
    }
}

/// p with p[i] = j for the pairs (i, j), NONE elsewhere, and which columns are taken.
pub(crate) fn place(n: usize, pairs: &[(usize, usize)], error: Error) -> Result<(Vec<usize>, Vec<bool>), Error> {
    let mut p = filled(n, NONE)?;
    let mut taken = filled(n, false)?;
    for &(i, j) in pairs {
        if i >= n || j >= n || p[i] != NONE || taken[j] {
            return Err(error);
        }
        p[i] = j;
        taken[j] = true;
    }
    Ok((p, taken))
}

pub(crate) const NONE: usize = usize::MAX;

/// Whether `order` is a permutation of 0..m.
pub(crate) fn is_order(order: &[usize], m: usize) -> Result<bool, Error> {
    let mut seen = filled(m, false)?;
    Ok(order.len() == m && order.iter().all(|&i| i < m && !std::mem::replace(&mut seen[i], true)))
}

/// 2^k as an f64, for the k of a normal number.
fn power(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// x times the power of two that takes its largest size into [1, 2) (x itself if it is all 0).
pub(crate) fn scaled(x: &[f64], poll: &mut Poll) -> Result<Vec<f64>, Error> {
    let mut most = 0.0f64;
    poll.pass(x, |x| most = x.iter().fold(most, |m, v| m.max(v.abs())))?;
    let mut out = filled(x.len(), 0.0)?;
    if most == 0.0 {
        return Ok(out);
    }
    // (a subnormal largest entry: into the normal range first)
    let lift = if most < f64::MIN_POSITIVE { power(60) } else { 1.0 };
    most *= lift;
    let k = (most.to_bits() >> 52) as i32 - 1023;
    // (2^-k in two factors: k may be 1023 or -1022)
    let (f, g) = (power(-(k / 2)), power(-(k - k / 2)));
    for (out, x) in out.chunks_mut(PIECE).zip(x.chunks(PIECE)) {
        poll.work(x.len())?;
        for (o, v) in out.iter_mut().zip(x) {
            *o = v * lift * f * g;
        }
    }
    Ok(out)
}

/// The least b such that every entry is an integer below 2^b in size, times one power of two.
pub(crate) fn width(x: &[f64], poll: &mut Poll) -> Result<u32, Error> {
    let (mut low, mut high) = (i32::MAX, i32::MIN);
    poll.pass(x, |x| {
        for v in x.iter().filter(|v| **v != 0.0) {
            let bits = v.abs().to_bits();
            let (e, m) = ((bits >> 52) as i32, bits & ((1 << 52) - 1));
            let (e, m) = if e == 0 { (1, m) } else { (e, m | 1 << 52) };
            low = low.min(e + m.trailing_zeros() as i32);
            high = high.max(e + 64 - m.leading_zeros() as i32);
        }
    })?;
    Ok(if low > high { 0 } else { (high - low) as u32 })
}

/// f(p), rounded once from the exact sum.
pub(crate) fn value(n: usize, a: &[f64], b: &[f64], p: &[usize], poll: &mut Poll) -> Result<f64, Error> {
    let mut sum = ExactSum::new();
    for (i, &r) in p.iter().enumerate() {
        poll.work(8 * n)?;
        let (row, image) = (&a[i * n..(i + 1) * n], &b[r * n..(r + 1) * n]);
        for (&x, &c) in row.iter().zip(p) {
            sum.add(x, image[c]);
        }
    }
    sum.round().ok_or(Error::Overflow)
}

/// f(p) = sum over i, j of A[i,j] B[p(i),p(j)], the exact sum rounded to the nearest f64.
pub fn objective(n: usize, a: &[f64], b: &[f64], p: &[usize], cancel: &mut dyn FnMut() -> bool) -> Result<f64, Error> {
    let poll = &mut Poll::new(cancel);
    admit(n, a, b, poll)?;
    if !is_order(p, n)? {
        return Err(Error::Order);
    }
    value(n, a, b, p, poll)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Worked out by hand: bits from the lowest one set to the highest.
    #[test]
    fn widths() {
        let least = f64::from_bits(1);
        for (x, bits) in [
            (&[0.0, -0.0][..], 0),
            (&[1.0], 1),
            (&[3.0, 4.0], 3),
            (&[-0.5, 8.0], 5),
            (&[1.0 + f64::EPSILON], 53),
            (&[least, 0.0], 1),
            (&[least, 5.0 * least], 3),
            (&[f64::MIN_POSITIVE, least], 53),
            (&[f64::MAX, least], 2098),
        ] {
            assert_eq!(width(x, &mut Poll::new(&mut || false)), Ok(bits), "{x:?}");
        }
    }

    #[test]
    fn scales() {
        let least = f64::from_bits(1);
        for (x, want) in [
            ([12.0, -3.0], [1.5, -0.375]),
            ([-f64::MAX, 0.0], [-2.0 + f64::EPSILON, 0.0]),
            ([f64::MIN_POSITIVE, 0.0], [1.0, 0.0]),
            ([3.0 * least, -least], [1.5, -0.5]),
            ([0.0, 0.0], [0.0, 0.0]),
        ] {
            assert_eq!(scaled(&x, &mut Poll::new(&mut || false)), Ok(want.to_vec()));
        }
    }
}
