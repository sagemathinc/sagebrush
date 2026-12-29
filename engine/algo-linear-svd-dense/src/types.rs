//! Matrices, complex numbers, errors.

use std::fmt;
use std::ops::{Add, Mul, Neg, Sub};

/// Why there is no answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SvdError {
    /// the data's length isn't rows * cols (or a count or an index is out of its range)
    Shape,
    /// A, or a factor asked for, has more bytes than an array can have, or the allocator refused an array
    TooLarge,
    /// the matrix has a NaN or an infinity
    NotFinite,
    /// QR iteration reached its limit of sweeps, 6 n^2 steps' worth, or a factor wasn't finite (neither was seen)
    NoConvergence,
    /// the cancel check said stop
    Cancelled,
    /// the question has no answer for an empty matrix (a condition number, or anything in R)
    Empty,
    /// `r_kappa` alone: the answer depends on entries that may be lost to underflow, some 2^1470 under
    /// the largest
    Range,
}

impl fmt::Display for SvdError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            SvdError::Shape => "the shape doesn't fit the data",
            SvdError::TooLarge => "the matrix is too large",
            SvdError::NotFinite => "the matrix has a NaN or an infinity",
            SvdError::NoConvergence => "the SVD did not converge",
            SvdError::Cancelled => "cancelled",
            SvdError::Empty => "not defined for an empty matrix",
            SvdError::Range => "the entries are too far apart in size",
        })
    }
}
impl std::error::Error for SvdError {}

/// A complex number.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}
impl Add for C64 {
    type Output = C64;
    #[inline(always)]
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C64 {
    type Output = C64;
    #[inline(always)]
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    #[inline(always)]
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Neg for C64 {
    type Output = C64;
    #[inline(always)]
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}

/// A zeroed array, or an error: never an abort for a size a caller can choose. The arrays used on the way are up to twice as large
/// as the largest of A, U and V.
pub fn zeros<T: Copy + Default>(n: usize) -> Result<Vec<T>, SvdError> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| SvdError::TooLarge)?;
    v.resize(n, T::default());
    Ok(v)
}

/// rows * cols, if an array of that many T can exist at all (isize::MAX bytes).
pub fn size<T>(rows: usize, cols: usize) -> Result<usize, SvdError> {
    match rows.checked_mul(cols) {
        Some(n) if n <= isize::MAX as usize / std::mem::size_of::<T>().max(1) => Ok(n),
        _ => Err(SvdError::TooLarge),
    }
}

/// A dense matrix, column by column: element (i, j) is `data()[i + j * rows()]`.
#[derive(Clone, Debug, PartialEq)]
pub struct Mat<T> {
    rows: usize,
    cols: usize,
    data: Vec<T>,
}

impl<T: Copy + Default> Mat<T> {
    /// From column-major data of exactly rows * cols elements.
    pub fn new(rows: usize, cols: usize, data: Vec<T>) -> Result<Mat<T>, SvdError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(SvdError::Shape);
        }
        Ok(Mat { rows, cols, data })
    }
    /// From row-major data (NumPy's default order) of exactly rows * cols elements.
    pub fn from_row_major(rows: usize, cols: usize, data: &[T]) -> Result<Mat<T>, SvdError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(SvdError::Shape);
        }
        let mut m = Mat::zeros(rows, cols)?;
        for j in 0..if rows == 0 { 0 } else { cols } {
            for i in 0..rows {
                m.data[i + j * rows] = data[i * cols + j];
            }
        }
        Ok(m)
    }
    pub fn zeros(rows: usize, cols: usize) -> Result<Mat<T>, SvdError> {
        Ok(Mat { rows, cols, data: zeros(size::<T>(rows, cols)?)? })
    }
    pub fn rows(&self) -> usize {
        self.rows
    }
    pub fn cols(&self) -> usize {
        self.cols
    }
    /// The elements, column by column.
    pub fn data(&self) -> &[T] {
        &self.data
    }
    pub fn data_mut(&mut self) -> &mut [T] {
        &mut self.data
    }
    pub fn into_data(self) -> Vec<T> {
        self.data
    }
    /// Element (i, j), if there is one.
    pub fn get(&self, i: usize, j: usize) -> Option<T> {
        if i < self.rows && j < self.cols {
            self.data.get(i + j * self.rows).copied()
        } else {
            None
        }
    }
    /// The first k columns.
    pub fn take_cols(mut self, k: usize) -> Mat<T> {
        let k = k.min(self.cols);
        self.data.truncate(k * self.rows);
        self.cols = k;
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// The largest array there can be, on both sides of the limit: nothing is allocated for that.
    #[test]
    fn the_limit_is_the_address_space() {
        let most = isize::MAX as usize / 8;
        assert_eq!((size::<f64>(most, 1), size::<C64>(most / 2, 1), size::<f64>(0, usize::MAX)), (Ok(most), Ok(most / 2), Ok(0)));
        let no = Err(SvdError::TooLarge);
        assert_eq!((size::<f64>(most + 1, 1), size::<C64>(most / 2 + 1, 1), size::<f64>(usize::MAX, 2)), (no, no, no));
        // (n = 11585 was the largest with vectors under an earlier cap of 2^27 elements)
        assert_eq!((size::<f64>(11586, 11586), zeros::<f64>(most + 1)), (Ok(134_235_396), Err(SvdError::TooLarge)));
    }
}
