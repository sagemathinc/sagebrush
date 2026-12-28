//! Errors, options and the cancel check.

use std::fmt;

/// Called often in long loops; true stops the work with `AaaError::Cancelled`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// A cancel check that never stops.
pub fn never() -> bool {
    false
}

#[derive(Clone, Debug, PartialEq)]
pub enum AaaError {
    /// The lists of points and values differ in length.
    Length { points: usize, values: usize },
    /// Fewer than two samples (or, for `Rational::new`, no support point).
    TooFew,
    /// The point, value or weight with this index is NaN or infinite.
    NotFinite { index: usize },
    /// Two samples at the same point, first < second.
    Duplicate { first: usize, second: usize },
    /// Two points are closer than 2^-400 times the largest |point| (largest component): their quotients could overflow.
    Spread { first: usize, second: usize },
    /// A tolerance is NaN, negative or infinite, or the largest number of support points is 0.
    Option(&'static str),
    /// All weights are zero.
    NoWeight,
    /// `poles`, `zeros`: the weights (for zeros: weights times values) differ in size by more than 2^900. The roots next to
    /// the points with the small ones can't be told from these points in f64.
    Range,
    /// An inner iteration didn't settle. Nothing is returned then, rather than a doubtful result.
    NoConvergence,
    Memory,
    Cancelled,
}

impl fmt::Display for AaaError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AaaError::Length { points, values } => write!(f, "{points} points but {values} values"),
            AaaError::TooFew => write!(f, "too few points"),
            AaaError::NotFinite { index } => write!(f, "entry {index} is NaN or infinite"),
            AaaError::Duplicate { first, second } => write!(f, "samples {first} and {second} are at the same point"),
            AaaError::Spread { first, second } => write!(f, "points {first} and {second} are too close for the size of the points"),
            AaaError::Option(what) => write!(f, "{what}"),
            AaaError::NoWeight => write!(f, "all weights are zero"),
            AaaError::Range => write!(f, "the weights, or weights times values, differ too much in size"),
            AaaError::NoConvergence => write!(f, "an inner iteration did not converge"),
            AaaError::Memory => write!(f, "not enough memory"),
            AaaError::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for AaaError {}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Options {
    /// Stop when the largest error on the samples is at most `tol` times the largest |value|.
    pub tol: f64,
    /// Largest number of support points; (M + 1) / 2 (rounded down) also limits it.
    pub mmax: usize,
    /// Remove spurious poles, those that change no sample by more than this times the largest |value|; None: don't look.
    pub clean_up: Option<f64>,
}

impl Default for Options {
    fn default() -> Options {
        Options { tol: 1e-13, mmax: 100, clean_up: Some(1e-13) }
    }
}

pub(crate) fn cancelled(c: Cancel) -> Result<(), AaaError> {
    if c() {
        Err(AaaError::Cancelled)
    } else {
        Ok(())
    }
}

/// A vector of n copies; an error, not an abort, when there is no memory.
pub(crate) fn filled<T: Copy>(n: usize, x: T) -> Result<Vec<T>, AaaError> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| AaaError::Memory)?;
    v.resize(n, x);
    Ok(v)
}

/// How many samples between two cancel checks in a pass over all of them.
pub(crate) const CHUNK: usize = 1 << 18;

/// A pass over 0..n in chunks, with a cancel check before each.
pub(crate) fn pass(n: usize, cancel: Cancel, mut each: impl FnMut(usize) -> Result<(), AaaError>) -> Result<(), AaaError> {
    for start in (0..n).step_by(CHUNK) {
        cancelled(cancel)?;
        (start..n.min(start + CHUNK)).try_for_each(&mut each)?;
    }
    Ok(())
}

/// The cancel check for loops with short rounds: asked once in about a million units of work.
pub(crate) struct Polls<'a> {
    cancel: Cancel<'a>,
    left: usize,
}

impl<'a> Polls<'a> {
    const EVERY: usize = 1 << 20;

    pub fn new(cancel: Cancel<'a>) -> Polls<'a> {
        Polls { cancel, left: Polls::EVERY }
    }

    /// After `work` more units (about a multiplication and an addition each).
    pub fn did(&mut self, work: usize) -> Result<(), AaaError> {
        if work < self.left {
            self.left -= work;
            return Ok(());
        }
        self.left = Polls::EVERY;
        cancelled(self.cancel)
    }
}

/// Sorts indices, no two of which compare as equal: pieces, which are then merged, so that the cancel check is asked in between.
pub(crate) fn sort_polled(idx: &mut Vec<usize>, less: impl Fn(usize, usize) -> bool, cancel: Cancel) -> Result<(), AaaError> {
    const PIECE: usize = 1 << 16;
    for piece in idx.chunks_mut(PIECE) {
        cancelled(cancel)?;
        // (in place: a stable sort takes memory without asking)
        piece.sort_unstable_by(|&i, &j| less(j, i).cmp(&less(i, j)));
    }
    if idx.len() <= PIECE {
        return Ok(());
    }
    let (n, mut to, mut width) = (idx.len(), filled(idx.len(), 0usize)?, PIECE);
    while width < n {
        for start in (0..n).step_by(2 * width) {
            let (mid, end) = ((start + width).min(n), (start + 2 * width).min(n));
            let (mut a, mut b) = (start, mid);
            for (k, to) in to[start..end].iter_mut().enumerate() {
                if k % PIECE == 0 {
                    cancelled(cancel)?;
                }
                let first = b == end || (a < mid && !less(idx[b], idx[a]));
                *to = idx[if first { a } else { b }];
                if first {
                    a += 1;
                } else {
                    b += 1;
                }
            }
        }
        std::mem::swap(idx, &mut to);
        width *= 2;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_are_merged() {
        for n in [0, 1, 65536, 65537, 200_000, 262_145] {
            let key = |i: usize| (i as u64).wrapping_mul(0xd1342543de82ef95) >> 7;
            let mut idx: Vec<usize> = (0..n).collect();
            sort_polled(&mut idx, |i, j| (key(i), i) < (key(j), j), &never).unwrap();
            let mut want: Vec<usize> = (0..n).collect();
            want.sort_by_key(|&i| (key(i), i));
            assert!(idx == want, "{n}");
        }
        assert_eq!(sort_polled(&mut vec![1, 0], |i, j| i < j, &|| true), Err(AaaError::Cancelled));
    }
}
