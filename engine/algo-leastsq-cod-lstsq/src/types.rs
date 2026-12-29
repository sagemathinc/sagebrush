//! Matrices, complex numbers, errors. (Taken over from the pack la.svd-dense, so that the two share one form.)

use std::fmt;
use std::ops::{Add, Mul, Neg, Sub};

/// Why there is no answer.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LsError {
    /// the data's length isn't rows * cols (or a count or an index is out of its range)
    Shape,
    /// an array over the address space would be needed, or the allocator refused it
    TooLarge,
    /// a matrix or a right-hand side has a NaN or an infinity
    NotFinite,
    /// the cancel check said stop
    Cancelled,
    /// a tolerance is NaN or outside its range
    Tolerance,
    /// the factorization is too deficient for what was asked (R's `solve`)
    Singular,
    /// the solution of the problem as posed is far outside the range of a double
    Overflow,
    /// there are no observations (R's `lm.fit`)
    Empty,
    /// singular values that aren't finite, nonnegative and descending
    BadSvd,
}

impl fmt::Display for LsError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            LsError::Shape => "the shapes don't fit",
            LsError::TooLarge => "the matrix is too large",
            LsError::NotFinite => "a NaN or an infinity in the data",
            LsError::Cancelled => "cancelled",
            LsError::Tolerance => "the tolerance is NaN or out of its range",
            LsError::Singular => "singular matrix",
            LsError::Overflow => "the solution is out of range",
            LsError::Empty => "0 cases",
            LsError::BadSvd => "not a singular value decomposition",
        })
    }
}
impl std::error::Error for LsError {}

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

/// A zeroed array, or an error: never an abort for a size a caller can choose. (More bytes than an address can count are refused here too.)
pub(crate) fn zeros<T: Copy + Default>(n: usize) -> Result<Vec<T>, LsError> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| LsError::TooLarge)?;
    v.resize(n, T::default());
    Ok(v)
}

/// rows * cols, if a usize holds it.
pub(crate) fn size(rows: usize, cols: usize) -> Result<usize, LsError> {
    rows.checked_mul(cols).ok_or(LsError::TooLarge)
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
    pub fn new(rows: usize, cols: usize, data: Vec<T>) -> Result<Mat<T>, LsError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(LsError::Shape);
        }
        Ok(Mat { rows, cols, data })
    }
    /// From row-major data (NumPy's default order) of exactly rows * cols elements.
    pub fn from_row_major(rows: usize, cols: usize, data: &[T]) -> Result<Mat<T>, LsError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(LsError::Shape);
        }
        let mut m = Mat::zeros(rows, cols)?;
        for j in 0..if rows == 0 { 0 } else { cols } {
            for i in 0..rows {
                m.data[i + j * rows] = data[i * cols + j];
            }
        }
        Ok(m)
    }
    pub(crate) fn zeros(rows: usize, cols: usize) -> Result<Mat<T>, LsError> {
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
