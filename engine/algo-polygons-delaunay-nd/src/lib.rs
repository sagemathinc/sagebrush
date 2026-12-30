//! Delaunay triangulations, convex hulls and Voronoi diagrams of points in R^d, d >= 2, with exact combinatorics.
//! SPEC.md has the definitions, the proofs and what is not proved.

mod delaunay;
mod exact;
mod filter;
mod geo;
mod hull;
mod round;
mod sphere;
mod voronoi;

pub use delaunay::{Delaunay, Found};
pub use hull::{hull, Hull};
pub use voronoi::{Voronoi, INFINITY};

/// Why there is no result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The dimension is below 2 or above 2^16, or the coordinates aren't a whole number of points.
    Dimension,
    /// This input point has a coordinate that is infinite or not a number.
    NonFinite(usize),
    /// The points lie in an affine space of this dimension, less than that of the space (0 for one point; no points: 0 too).
    Flat { rank: usize },
    /// More cells at one time than `Limits::cells` allows.
    TooManyCells,
    /// More than 2^30 points, or determinants of more than 10^8 bits.
    TooMany,
    /// `from_parts` was given cells that are no triangulation of these points.
    Parts,
    /// No memory.
    Memory,
    /// `stop` said yes.
    Stopped,
    /// A contradiction that exact signs exclude.
    Internal,
}

impl From<std::collections::TryReserveError> for Error {
    fn from(_: std::collections::TryReserveError) -> Error {
        Error::Memory
    }
}

/// What a call may take.
#[derive(Clone, Copy, Debug)]
pub struct Limits {
    /// The most cells at one time, those at infinity and those that are being replaced included.  2^31 - 1 is the end in any case.
    pub cells: usize,
}
impl Default for Limits {
    fn default() -> Limits {
        Limits { cells: usize::MAX }
    }
}

/// The question whether to stop, asked after each block of work.
pub(crate) struct Poll<'a> {
    stop: &'a dyn Fn() -> bool,
    left: i64,
}
impl<'a> Poll<'a> {
    /// Units of about 10^-7 s between two questions.
    const BLOCK: i64 = 20_000;
    pub fn new(stop: &'a dyn Fn() -> bool) -> Poll<'a> {
        Poll { stop, left: 0 }
    }
    #[inline(always)]
    pub fn spend(&mut self, units: u64) -> Result<(), Error> {
        self.left = self.left.saturating_sub_unsigned(units);
        if self.left < 0 { self.ask() } else { Ok(()) }
    }
    #[cold]
    fn ask(&mut self) -> Result<(), Error> {
        self.left = Self::BLOCK;
        if (self.stop)() { Err(Error::Stopped) } else { Ok(()) }
    }
}

/// An empty list with room for n.
pub(crate) fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n)?;
    Ok(v)
}
pub(crate) fn filled<T: Clone>(n: usize, x: T) -> Result<Vec<T>, Error> {
    let mut v = room(n)?;
    v.resize(n, x);
    Ok(v)
}
pub(crate) fn push<T>(v: &mut Vec<T>, x: T) -> Result<(), Error> {
    v.try_reserve(1)?;
    v.push(x);
    Ok(())
}
/// The same sorted, for keys that begin with a number below n: by counting, then each part by `rest`, so that `stop` is asked in between.
pub(crate) fn sort<T: Copy>(v: Vec<T>, n: usize, first: impl Fn(&T) -> usize, rest: impl Fn(&mut [T]), poll: &mut Poll) -> Result<Vec<T>, Error> {
    let mut starts = filled(n + 1, 0usize)?;
    let block = Poll::BLOCK as usize;
    for part in v.chunks(block) {
        part.iter().for_each(|x| starts[first(x) + 1] += 1);
        poll.spend(block as u64 / 16)?;
    }
    for i in 0..n {
        starts[i + 1] += starts[i];
    }
    let mut out: Vec<T> = room(v.len())?;
    if let Some(&x) = v.first() {
        out.resize(v.len(), x);
    }
    let mut at = room(n)?;
    at.extend_from_slice(&starts[..n]);
    for part in v.chunks(block) {
        for x in part {
            let i = first(x);
            out[at[i]] = *x;
            at[i] += 1;
        }
        poll.spend(block as u64 / 8)?;
    }
    for i in 0..n {
        let part = &mut out[starts[i]..starts[i + 1]];
        if part.len() > 1 {
            rest(part);
            poll.spend(part.len() as u64 / 4)?;
        }
    }
    Ok(out)
}
/// Places among a cell's corners sorted by a key: few, so by insertion.
pub(crate) fn sort_few<K: Ord>(v: &mut [usize], key: impl Fn(usize) -> K) {
    for i in 1..v.len() {
        let mut j = i;
        while j > 0 && key(v[j - 1]) > key(v[j]) {
            v.swap(j - 1, j);
            j -= 1;
        }
    }
}
/// Lengthen v by n times x.
pub(crate) fn grow<T: Clone>(v: &mut Vec<T>, n: usize, x: T) -> Result<(), Error> {
    v.try_reserve(n)?;
    v.resize(v.len() + n, x);
    Ok(())
}
