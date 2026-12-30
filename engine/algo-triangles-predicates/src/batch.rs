//! One sign per row of equally long point arrays, with a cancel check.

use crate::NonFinite;

/// The cancel callback is asked before the first row and then every so many rows.
pub const CANCEL_STRIDE: usize = 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BatchError {
    /// The point arrays differ in length.
    LengthMismatch,
    /// A coordinate of this row was NaN or infinite; no earlier row had one.
    NonFinite { row: usize },
    /// The cancel callback returned `true`.
    Cancelled,
    /// The result could not be allocated.
    OutOfMemory,
}

impl std::fmt::Display for BatchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            BatchError::LengthMismatch => f.write_str("the point arrays differ in length"),
            BatchError::NonFinite { row } => write!(f, "a coordinate of row {row} is NaN or infinite"),
            BatchError::Cancelled => f.write_str("cancelled"),
            BatchError::OutOfMemory => f.write_str("out of memory"),
        }
    }
}

impl std::error::Error for BatchError {}

fn run<P: Copy, const M: usize>(
    p: [&[P]; M],
    cancel: &mut dyn FnMut() -> bool,
    f: impl Fn([&P; M]) -> Result<i8, NonFinite>,
) -> Result<Vec<i8>, BatchError> {
    let n = p.first().map_or(0, |s| s.len());
    if p.iter().any(|s| s.len() != n) {
        return Err(BatchError::LengthMismatch);
    }
    let mut out = Vec::new();
    out.try_reserve_exact(n).map_err(|_| BatchError::OutOfMemory)?;
    let mut start = 0;
    loop {
        if cancel() {
            return Err(BatchError::Cancelled);
        }
        let end = n.min(start + CANCEL_STRIDE);
        // all slices have length n
        for row in start..end {
            out.push(f(p.map(|s| &s[row])).map_err(|NonFinite| BatchError::NonFinite { row })?);
        }
        if end == n {
            return Ok(out);
        }
        start = end;
    }
}

macro_rules! batch {
    ($name:ident, $int:ident, $d:literal, $f:ident, $fi:ident, $($p:ident)*) => {
        /// One sign per row; stops at the first row with a NaN or infinite coordinate.
        pub fn $name($($p: &[[f64; $d]]),*, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<i8>, BatchError> {
            run([$($p),*], cancel, |[$($p),*]| crate::$f($($p),*))
        }
        /// One sign per row.
        pub fn $int($($p: &[[i64; $d]]),*, cancel: &mut dyn FnMut() -> bool) -> Result<Vec<i8>, BatchError> {
            run([$($p),*], cancel, |[$($p),*]| Ok(crate::$fi($($p),*)))
        }
    };
}

batch!(orient2d_batch, orient2d_i64_batch, 2, orient2d, orient2d_i64, a b c);
batch!(orient3d_batch, orient3d_i64_batch, 3, orient3d, orient3d_i64, a b c d);
batch!(incircle_batch, incircle_i64_batch, 2, incircle, incircle_i64, a b c d);
batch!(insphere_batch, insphere_i64_batch, 3, insphere, insphere_i64, a b c d e);
