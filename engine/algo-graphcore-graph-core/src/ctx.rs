//! Errors, the memory limit and the cancel check.

use std::fmt;

/// Everything that can go wrong. No operation panics.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The result would have more than `MAX_VERTICES` vertices.
    TooManyVertices { n: u128 },
    /// The result would have more than `MAX_EDGES` edges.
    TooManyEdges { m: u128 },
    /// The input array `what` has `got` entries, not `expected`.
    Length { what: &'static str, expected: u64, got: u64 },
    /// Entry `index` of the input names `vertex`, which is not in `0..n`.
    Vertex { index: u64, vertex: u32, n: u32 },
    /// Entry `index` of a vertex list repeats an earlier entry.
    Duplicate { index: u64, vertex: u32 },
    /// The weight of this edge is NaN.
    NanWeight { edge: u32 },
    /// Undirected adjacency lists in which `v` is not listed at `u` as often
    /// as `u` is at `v`.
    Asymmetric { u: u32, v: u32 },
    /// A directed and an undirected operand.
    MixedDirection,
    /// The call asks for `needed` bytes and may use `limit`.
    Limit { needed: u64, limit: u64 },
    /// The allocator refused.
    Alloc,
    /// The cancel check said stop.
    Cancelled,
    /// Refused bytes: what is wrong, and where.
    Wire { offset: u64, fault: WireFault },
}

/// Why `decode` refused its input.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WireFault {
    /// Shorter than the header, or not the length the header implies.
    Length,
    Magic,
    Version,
    /// A flag bit without a meaning in this version is set.
    Flags,
    VertexCount,
    EdgeCount,
    /// An endpoint is not in `0..n`.
    Endpoint,
    /// An undirected edge written with its larger end first.
    Order,
    /// A NaN or a negative zero.
    Weight,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Error::TooManyVertices { n } => write!(f, "too many vertices: {n}"),
            Error::TooManyEdges { m } => write!(f, "too many edges: {m}"),
            Error::Length { what, expected, got } => write!(f, "{what}: expected {expected} entries, got {got}"),
            Error::Vertex { index, vertex, n } => write!(f, "entry {index}: vertex {vertex} is not in 0..{n}"),
            Error::Duplicate { index, vertex } => write!(f, "entry {index}: vertex {vertex} is repeated"),
            Error::NanWeight { edge } => write!(f, "the weight of edge {edge} is NaN"),
            Error::Asymmetric { u, v } => write!(f, "adjacency lists are not symmetric at {u}, {v}"),
            Error::MixedDirection => write!(f, "one graph is directed and the other is not"),
            Error::Limit { needed, limit } => write!(f, "asks for {needed} bytes, the limit is {limit}"),
            Error::Alloc => write!(f, "out of memory"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Wire { offset, fault } => write!(f, "bad graph encoding at byte {offset}: {fault:?}"),
        }
    }
}

impl std::error::Error for Error {}

/// What the caller allows one call: bytes of memory, and a check that
/// returns true to stop it.
#[derive(Clone, Copy)]
pub struct Ctx<'a> {
    max_bytes: u64,
    cancel: &'a dyn Fn() -> bool,
}

impl<'a> Ctx<'a> {
    pub fn new(max_bytes: u64, cancel: &'a dyn Fn() -> bool) -> Ctx<'a> {
        Ctx { max_bytes, cancel }
    }

    /// Refuses a need over the limit. Called before every allocation phase.
    pub(crate) fn admit(&self, needed: u64) -> Result<(), Error> {
        if needed > self.max_bytes {
            return Err(Error::Limit { needed, limit: self.max_bytes });
        }
        Ok(())
    }

    /// Starts counting steps; asks the cancel check once at once.
    pub(crate) fn work(&self) -> Result<Work<'a>, Error> {
        let mut w = Work { left: 1, cancel: self.cancel };
        w.tick()?;
        Ok(w)
    }
}

/// The largest block of steps, and the steps allowed after a block before
/// the next question: two questions are at most 2 * STRIDE - 1 steps apart.
const STRIDE: u32 = 1 << 14;

pub(crate) struct Work<'a> {
    left: u32,
    cancel: &'a dyn Fn() -> bool,
}

impl Work<'_> {
    /// One step of a loop.
    #[inline]
    pub(crate) fn tick(&mut self) -> Result<(), Error> {
        self.steps(1)
    }

    /// `k` steps at once, k at most `STRIDE`; asks, if it does, before them.
    #[inline]
    fn steps(&mut self, k: u32) -> Result<(), Error> {
        if self.left > k {
            self.left -= k;
            #[cfg(test)]
            crate::step_tests::count(k);
            return Ok(());
        }
        if (self.cancel)() {
            self.left = 1; // stays cancelled if asked again
            return Err(Error::Cancelled);
        }
        self.left = STRIDE;
        #[cfg(test)]
        crate::step_tests::count(k);
        Ok(())
    }
}

/// An empty vector with room for exactly `len` entries.
pub(crate) fn room<T>(len: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(len).map_err(|_| Error::Alloc)?;
    Ok(v)
}

/// `len` copies of `x`. One step per entry, like every other loop.
pub(crate) fn filled<T: Copy>(len: usize, x: T, work: &mut Work) -> Result<Vec<T>, Error> {
    let mut v = room(len)?;
    fill_up(&mut v, len, x, work)?;
    Ok(v)
}

/// Appends copies of `x` up to the length `len`, for which there is room.
pub(crate) fn fill_up<T: Copy>(v: &mut Vec<T>, len: usize, x: T, work: &mut Work) -> Result<(), Error> {
    while v.len() < len {
        let k = (len - v.len()).min(STRIDE as usize);
        work.steps(k as u32)?;
        v.resize(v.len() + k, x);
    }
    Ok(())
}

pub(crate) fn copied<T: Copy>(s: &[T], work: &mut Work) -> Result<Vec<T>, Error> {
    let mut v = room(s.len())?;
    for part in s.chunks(STRIDE as usize) {
        work.steps(part.len() as u32)?;
        v.extend_from_slice(part);
    }
    Ok(v)
}
