//! Matrices, complex numbers, errors. (From the pack nu.la-cod-lstsq, which has them from la.svd-dense; the errors are ours.)

use std::fmt;
use std::ops::{Add, Mul, Neg, Sub};

/// The largest number of elements of any single array: what a list of 32-bit indices can name, and up to where SPEC.md's bound on the rounding of a norm was
/// counted. Whether there is memory for them is the allocator's answer.
pub const MAX_ELEMS: usize = (1 << 31) - 2;

/// Why there is no answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RqError {
    /// the data's length isn't rows * cols, or the shapes of two arguments don't fit
    Shape,
    /// an array over [`MAX_ELEMS`] would be needed, or the allocator refused it
    TooLarge,
    /// the matrix has a NaN or an infinity
    NotFinite,
    /// the cancel check said stop
    Cancelled,
    /// a tolerance is NaN or negative
    Tolerance,
    /// the rank asked for is over min(m, n)
    Rank,
    /// f is NaN or under 1
    Factor,
    /// an index list isn't a permutation, or is too short
    Index,
    /// a number of the answer is over the largest double
    Overflow,
    /// the sizes in the matrix are too far apart to decide what was asked (see SPEC.md, Range)
    Range,
}

impl fmt::Display for RqError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            RqError::Shape => "the shapes don't fit",
            RqError::TooLarge => "the matrix is too large",
            RqError::NotFinite => "a NaN or an infinity in the matrix",
            RqError::Cancelled => "cancelled",
            RqError::Tolerance => "the tolerance must be a number that is not negative (it is NaN or below 0)",
            RqError::Rank => "the rank must be a whole number from 0 to min(m, n)",
            RqError::Factor => "the factor f must be at least 1 (it is NaN or below 1)",
            RqError::Index => "the index list isn't a permutation of the columns",
            RqError::Overflow => "a number of the answer is over the largest double",
            RqError::Range => "entries of the matrix are over 2^1800 apart in size: the rank can't be decided",
        })
    }
}
impl std::error::Error for RqError {}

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

/// A zeroed array, or an error: never an abort for a size a caller can choose.
pub(crate) fn zeros<T: Copy + Default>(n: usize) -> Result<Vec<T>, RqError> {
    if n > MAX_ELEMS {
        return Err(RqError::TooLarge);
    }
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| RqError::TooLarge)?;
    v.resize(n, T::default());
    Ok(v)
}

/// rows * cols, if an array of that size is allowed.
pub(crate) fn size(rows: usize, cols: usize) -> Result<usize, RqError> {
    match rows.checked_mul(cols) {
        Some(n) if n <= MAX_ELEMS => Ok(n),
        _ => Err(RqError::TooLarge),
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
    pub fn new(rows: usize, cols: usize, data: Vec<T>) -> Result<Mat<T>, RqError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(RqError::Shape);
        }
        Ok(Mat { rows, cols, data })
    }
    /// From row-major data (NumPy's default order) of exactly rows * cols elements.
    pub fn from_row_major(rows: usize, cols: usize, data: &[T]) -> Result<Mat<T>, RqError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(RqError::Shape);
        }
        let mut m = Mat::zeros(rows, cols)?;
        for j in 0..if rows == 0 { 0 } else { cols } {
            for i in 0..rows {
                m.data[i + j * rows] = data[i * cols + j];
            }
        }
        Ok(m)
    }
    pub(crate) fn zeros(rows: usize, cols: usize) -> Result<Mat<T>, RqError> {
        Ok(Mat { rows, cols, data: zeros(size(rows, cols)?)? })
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
    pub(crate) fn data_mut(&mut self) -> &mut [T] {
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
}
