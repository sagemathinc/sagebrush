//! Matrices, complex numbers, options, errors.

use std::fmt;
use std::ops::{Add, Mul, Neg, Sub};

/// Why there is no answer. Indices are 0-based and refer to the caller's matrix.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LdlError {
    /// the matrix is not square
    NotSquare,
    /// the data's length is not rows * cols, or the right-hand side has the wrong number of rows
    Shape,
    /// the allocator refused an array, or its size is beyond the address space
    TooLarge,
    /// a NaN or an infinity in the triangle that is read, or in a right-hand side
    NotFinite,
    /// a Hermitian matrix was announced, and this diagonal entry has a nonzero imaginary part
    ComplexDiagonal { index: usize },
    /// D is exactly singular: the 1x1 pivot number `pivot` (a position in D) is zero
    Singular { pivot: usize },
    /// a number of the answer is beyond the largest double
    Overflow,
    /// the cancel check said stop
    Cancelled,
    /// the question has no meaning for this matrix (the inertia of a complex symmetric one)
    NotHermitian,
}

impl fmt::Display for LdlError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            LdlError::NotSquare => f.write_str("the matrix must be square"),
            LdlError::Shape => f.write_str("the shape doesn't fit the data"),
            LdlError::TooLarge => f.write_str("the matrix is too large"),
            LdlError::NotFinite => f.write_str("the input has a NaN or an infinity"),
            LdlError::ComplexDiagonal { index } => write!(f, "diagonal entry {index} of a Hermitian matrix has a nonzero imaginary part"),
            LdlError::Singular { pivot } => write!(f, "the matrix is singular: pivot {pivot} is exactly zero"),
            LdlError::Overflow => f.write_str("a number of the answer is beyond the largest double"),
            LdlError::Cancelled => f.write_str("cancelled"),
            LdlError::NotHermitian => f.write_str("a complex symmetric matrix has no inertia"),
        }
    }
}
impl std::error::Error for LdlError {}

/// The triangle of A that is read. The other one is never looked at.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Triangle {
    Lower,
    Upper,
}

/// What the other triangle is taken to be. The two agree for real matrices.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Symmetry {
    /// A = A^H; the factorization is L D L^H
    Hermitian,
    /// A = A^T, without conjugation; the factorization is L D L^T
    Symmetric,
}

/// The pivoting rule.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pivoting {
    /// partial pivoting: at most two columns searched per step; |L| not bounded
    BunchKaufman,
    /// rook pivoting (bounded Bunch-Kaufman): every |L_ij| < 2.79. (Complex entries of equal modulus are ties only up to rounding: SPEC.md, "Pivoting".)
    Rook,
}

/// The end of the matrix at which elimination starts.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    /// from the first row on: P^T A P = L D L^H, L unit lower triangular (LAPACK's uplo = 'L')
    Forward,
    /// from the last row back: P^T A P = U D U^H, U unit upper triangular (LAPACK's uplo = 'U')
    Backward,
}

/// How to factor. The default: lower triangle, Hermitian, rook pivoting, forward, automatic blocks.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    pub triangle: Triangle,
    pub symmetry: Symmetry,
    pub pivoting: Pivoting,
    pub order: Order,
    /// panel width: 0 chooses, 1 is the unblocked code; more than 256 counts as 256
    pub block: usize,
    /// take the real part of a Hermitian diagonal instead of refusing an imaginary one
    pub ignore_imaginary_diagonal: bool,
}
impl Default for Options {
    fn default() -> Options {
        Options {
            triangle: Triangle::Lower,
            symmetry: Symmetry::Hermitian,
            pivoting: Pivoting::Rook,
            order: Order::Forward,
            block: 0,
            ignore_imaginary_diagonal: false,
        }
    }
}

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
pub(crate) fn zeros<T: Copy + Default>(n: usize) -> Result<Vec<T>, LdlError> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| LdlError::TooLarge)?;
    v.resize(n, T::default());
    Ok(v)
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
    pub fn new(rows: usize, cols: usize, data: Vec<T>) -> Result<Mat<T>, LdlError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(LdlError::Shape);
        }
        Ok(Mat { rows, cols, data })
    }
    /// From row-major data (NumPy's default order) of exactly rows * cols elements.
    pub fn from_row_major(rows: usize, cols: usize, data: &[T]) -> Result<Mat<T>, LdlError> {
        if rows.checked_mul(cols) != Some(data.len()) {
            return Err(LdlError::Shape);
        }
        let mut m = Mat::zeros(rows, cols)?;
        if !data.is_empty() {
            for (j, c) in m.data.chunks_exact_mut(rows).enumerate() {
                for (i, x) in c.iter_mut().enumerate() {
                    *x = data[i * cols + j];
                }
            }
        }
        Ok(m)
    }
    pub(crate) fn zeros(rows: usize, cols: usize) -> Result<Mat<T>, LdlError> {
        let n = rows.checked_mul(cols).ok_or(LdlError::TooLarge)?;
        Ok(Mat { rows, cols, data: zeros(n)? })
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

#[cfg(test)]
mod tests {
    use super::*;
    /// An array the address space has no room for is an error, not an abort; one of more than 2^27 elements is made.
    #[test]
    fn refused_by_the_allocator_only() {
        assert_eq!(zeros::<f64>(usize::MAX / 8), Err(LdlError::TooLarge));
        assert_eq!(Mat::<f64>::zeros(1 << (usize::BITS / 2), 1 << (usize::BITS / 2)).err(), Some(LdlError::TooLarge));
        assert_eq!(zeros::<u8>((1 << 27) + 1).map(|v| v.len()), Ok((1 << 27) + 1));
    }
}
