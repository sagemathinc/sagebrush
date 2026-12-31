//! Total-variation denoising: `line` (one dimension, exact), `path` (one dimension, every penalty at which two pieces join), `grid`
//! (two and three dimensions, sum of absolute differences, exact) and `isotropic` (the plane, with a bound for the error).
//! SPEC.md has the definitions and the proofs.

mod cut;
mod iso;
mod line;
mod path;
mod scale;

pub use cut::{grid, grid_words, GridPenalty, Near, Regions};
pub use iso::{isotropic, isotropic_words, Isotropic};
pub use line::{line, line_words, Line, Method, Penalty, Piece};
pub use path::{path, path_words, Join, Path};
pub use scale::{quotient, Step};

/// Asked regularly during a run; `true` stops it with `Error::Cancelled`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The lengths of the arguments don't fit together.
    Shape,
    /// A sample or a penalty is NaN or infinite, or a tolerance is NaN.
    NotFinite,
    /// A penalty or a tolerance is below zero.
    Negative,
    /// The exact sums of this data can need more than 127 bits (`line`, `path`, `grid`), or the samples are outside 2^-400 .. 2^400
    /// (`isotropic`).
    Range,
    /// 2^31 samples or more.
    Size,
    /// More than the caller's limit of 64-bit words would be needed.
    Limit { words: u128 },
    /// The allocator refused.
    Memory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}

/// Fewer than 2^31 samples, and the words needed within the limit.
pub(crate) fn admit(samples: u128, words: u128, limit: usize) -> Result<(), Error> {
    if samples >= 1 << 31 {
        return Err(Error::Size);
    }
    if words > limit as u128 {
        return Err(Error::Limit { words });
    }
    Ok(())
}

/// An empty list with room for n entries.
pub(crate) fn room<T>(n: u128) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(usize::try_from(n).map_err(|_| Error::Memory)?).map_err(|_| Error::Memory)?;
    Ok(v)
}

/// n copies of x.
pub(crate) fn filled<T: Copy>(n: u128, x: T, cancel: Cancel) -> Result<Vec<T>, Error> {
    let mut v = room(n)?;
    let n = v.capacity().min(n as usize);
    while v.len() < n {
        if cancel() {
            return Err(Error::Cancelled);
        }
        v.resize(n.min(v.len() + (1 << 18)), x);
    }
    Ok(v)
}

/// Asks `cancel` once in 4096 calls.
pub(crate) struct Clock<'a>(u32, Cancel<'a>);
impl<'a> Clock<'a> {
    pub(crate) fn new(cancel: Cancel<'a>) -> Self {
        Clock(0, cancel)
    }
    #[inline(always)]
    pub(crate) fn tick(&mut self) -> Result<(), Error> {
        self.0 = self.0.wrapping_add(1);
        if self.0 & 4095 == 1 && (self.1)() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
}
