//! Linear and C1 cubic (Clough-Tocher) interpolation of scattered data on a
//! given triangulation.  Definitions, proofs and limits: SPEC.md.

mod boxes;
mod exact;
mod gradient;
mod interp;
mod tet;
mod tri;

pub use exact::{orient2d_sign, orient3d_sign};
pub use gradient::{estimate_gradients, GradientReport, DEFAULT_TOL};
pub use interp::{CubicInterp, Gradients, LinearInterp, Ordinates, Outside};
pub use tet::{TetLinear, TetMesh, TetOutside};
pub use tri::Triangulation;

/// Largest number of points: they are numbered in u32, whose last value means "none".
pub const MAX_POINTS: usize = u32::MAX as usize - 1;
/// Largest number of triangles: their sides are numbered 3 t + i in u32.
pub const MAX_TRIANGLES: usize = u32::MAX as usize / 3;
/// Largest number of tetrahedra: their faces are numbered 4 t + i in u32.
pub const MAX_TETRAHEDRA: usize = u32::MAX as usize / 4;
/// Largest absolute value of a coordinate, 2^1000.
pub const MAX_COORDINATE: f64 = f64::from_bits(((1000 + 1023) as u64) << 52);

/// Asked now and then in long loops; `true` stops the call with `Error::Cancelled`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// No triangle was given.
    Empty,
    TooLarge(&'static str),
    Memory,
    Cancelled,
    /// A coordinate of this point is NaN or infinite.
    NotFinite { point: usize },
    CoordinateTooLarge { point: usize },
    /// A corner index is not a point.
    Index { cell: usize, corner: usize },
    /// Exact area zero.
    Degenerate { cell: usize },
    Clockwise { cell: usize },
    /// The cells `first` and `second` lie on the same side of a common edge
    /// (face), or belong to an edge (face) of more than two cells.
    EdgeOverlap { first: usize, second: usize },
    NeighbourMismatch { cell: usize, corner: usize },
    /// A table does not have the length it should have.
    Shape { what: &'static str, expected: usize, got: usize },
    /// The tolerance is not between 1e-15 and 0.1.
    Tolerance,
    /// An edge at this vertex is shorter than 2^-600 of the whole.
    EdgeTooShort { point: usize },
    /// The residual test for estimated gradients was not met, or too many digits
    /// cancelled in a slope; the number is the residual or the relative loss.
    NotConverged { residual: f64 },
    /// An estimated gradient at this point is beyond the f64 range.
    GradientTooLarge { point: usize },
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "no triangles"),
            Error::TooLarge(w) => write!(f, "too many {w}"),
            Error::Memory => write!(f, "not enough memory"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::NotFinite { point } => write!(f, "point {point} has a coordinate that is not finite"),
            Error::CoordinateTooLarge { point } => write!(f, "point {point} has a coordinate above 2^1000"),
            Error::Index { cell, corner } => write!(f, "corner {corner} of cell {cell} is not a point"),
            Error::Degenerate { cell } => write!(f, "triangle {cell} has area zero"),
            Error::Clockwise { cell } => write!(f, "triangle {cell} is clockwise"),
            Error::EdgeOverlap { first, second } => write!(f, "cells {first} and {second} overlap along a common side"),
            Error::NeighbourMismatch { cell, corner } => write!(f, "neighbour {corner} of triangle {cell} is wrong"),
            Error::Shape { what, expected, got } => write!(f, "{what}: expected {expected} entries, got {got}"),
            Error::Tolerance => write!(f, "the tolerance must be between 1e-15 and 0.1"),
            Error::EdgeTooShort { point } => write!(f, "an edge at point {point} is too short for the size of the whole"),
            Error::NotConverged { residual } => write!(f, "the gradients are not accurate enough: relative residual or rounding loss {residual:e}"),
            Error::GradientTooLarge { point } => write!(f, "the gradient at point {point} is too large for a number"),
        }
    }
}

impl std::error::Error for Error {}

pub(crate) fn filled<T: Clone>(n: usize, v: T) -> Result<Vec<T>, Error> {
    let mut a = Vec::new();
    a.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    a.resize(n, v);
    Ok(a)
}

pub(crate) fn copied<T: Clone>(s: &[T]) -> Result<Vec<T>, Error> {
    let mut a = Vec::new();
    a.try_reserve_exact(s.len()).map_err(|_| Error::Memory)?;
    a.extend_from_slice(s);
    Ok(a)
}

/// The check of long loops: asks at every 1024th step.
#[inline]
pub(crate) fn tick(i: usize, cancel: Cancel) -> Result<(), Error> {
    if i & 1023 == 0 && cancel() {
        return Err(Error::Cancelled);
    }
    Ok(())
}

/// Asks `cancel` when 2^16 steps of work have added up.
#[inline]
pub(crate) fn pause(work: &mut usize, cancel: Cancel) -> Result<(), Error> {
    if *work >= 1 << 16 {
        *work = 0;
        if cancel() {
            return Err(Error::Cancelled);
        }
    }
    Ok(())
}

/// The numbers i < n with `keep(i)`.
pub(crate) fn numbers(n: usize, keep: &dyn Fn(usize) -> bool, cancel: Cancel) -> Result<Vec<u32>, Error> {
    let mut a = Vec::new();
    a.try_reserve_exact(n).map_err(|_| Error::Memory)?;
    for i in 0..n {
        tick(i, cancel)?;
        if keep(i) {
            a.push(i as u32);
        }
    }
    Ok(a)
}

/// Counts become sums: a[i] += a[i - 1].
pub(crate) fn add_up(a: &mut [u32], cancel: Cancel) -> Result<(), Error> {
    for i in 1..a.len() {
        tick(i, cancel)?;
        a[i] += a[i - 1];
    }
    Ok(())
}

/// rows * k, checked.
pub(crate) fn table_len(rows: usize, k: usize, what: &'static str) -> Result<usize, Error> {
    rows.checked_mul(k).ok_or(Error::TooLarge(what))
}
