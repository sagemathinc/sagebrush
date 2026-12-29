//! The error value and the scalar trait shared by the real and complex routines.

use crate::dense;
use eig_dense::{BalanceJob, Cancel, EigError, Uplo, C64};

/// Which argument an error is about.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    Q,
    R,
    E,
}

/// Errors are values; no routine panics.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    /// a matrix whose number of entries is no `usize` (or an order that la.eig-dense refuses)
    TooLarge,
    /// a slice shorter than its matrix needs
    BadLength,
    /// a NaN or an infinity in the input
    NonFinite,
    /// Q or R of a Riccati equation is not Hermitian (SPEC.md, "Input")
    NotHermitian(Which),
    /// R (CARE only) or E is singular to working precision
    SingularCoefficient(Which),
    /// a linear equation without a unique solution, to working precision
    Singular,
    /// the Schur form did not converge
    NoConvergence,
    /// the cancel check returned true
    Cancelled,
    /// a result is not representable in f64: too large
    Overflow,
    /// a result is too small for f64: X or K, scaled back, loses digits that matter, or all of them
    Underflow,
    /// a solution was computed, but its relative residual (linear equations) or the estimate of the error of X
    /// or K (Riccati equations) is too large to return it
    Inaccurate { residual: f64 },
    /// no finite stabilizing solution was found: there is none, or this method can't find it
    NoStabilizingSolution,
    /// a candidate was found, but the test of SPEC.md ("Certificate") fails: `kappa >= 1`. The
    /// closed loop has eigenvalues on, or too near, the imaginary axis or the unit circle, or is too far from normal,
    /// or the problem is too ill-conditioned for this method
    NotCertified { kappa: f64 },
}

impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            Error::TooLarge => write!(f, "matrix order too large"),
            Error::BadLength => write!(f, "a buffer is shorter than its matrix"),
            Error::NonFinite => write!(f, "array must not contain infs or NaNs"),
            Error::NotHermitian(w) => write!(f, "matrix {w:?} should be symmetric/hermitian"),
            Error::SingularCoefficient(w) => write!(f, "matrix {w:?} is numerically singular"),
            Error::Singular => write!(f, "the equation has no unique solution (to working precision)"),
            Error::NoConvergence => write!(f, "the Schur form did not converge"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Overflow => write!(f, "a result overflows the floating-point range"),
            Error::Underflow => write!(f, "a result underflows the floating-point range"),
            Error::Inaccurate { residual } => write!(f, "the computed solution is too inaccurate ({residual:e})"),
            Error::NoStabilizingSolution => write!(f, "failed to find a finite stabilizing solution"),
            Error::NotCertified { kappa } => {
                write!(f, "an approximate solution was found but could not be certified (kappa {kappa:e})")
            }
        }
    }
}

impl std::error::Error for Error {}

impl From<EigError> for Error {
    fn from(e: EigError) -> Error {
        match e {
            EigError::NonFinite => Error::NonFinite,
            EigError::NoConvergence { .. } => Error::NoConvergence,
            EigError::Cancelled => Error::Cancelled,
            EigError::Overflow => Error::Overflow,
            // (about an order or a length, which are right here: its bound of the order, while it has one)
            _ => Error::TooLarge,
        }
    }
}

/// The entries of an m x n matrix.
pub fn entries(m: usize, n: usize) -> Result<usize, Error> {
    m.checked_mul(n).ok_or(Error::TooLarge)
}

/// Polls the cancel check.
#[inline]
pub fn poll(c: Cancel) -> Result<(), Error> {
    if c() {
        Err(Error::Cancelled)
    } else {
        Ok(())
    }
}

/// A Schur form A = Z T Z^H and its eigenvalues in diagonal order.
pub struct SchurForm<T> {
    pub t: Vec<T>,
    pub z: Vec<T>,
    pub w: Vec<C64>,
}

/// f64 or C64.
pub trait Scalar:
    Copy
    + Default
    + PartialEq
    + core::fmt::Debug
    + core::ops::Add<Output = Self>
    + core::ops::Sub<Output = Self>
    + core::ops::Mul<Output = Self>
    + core::ops::Neg<Output = Self>
    + 'static
{
    fn real(x: f64) -> Self;
    fn conj(self) -> Self;
    fn re(self) -> f64;
    fn abs(self) -> f64;
    /// max(|re|, |im|)
    fn big(self) -> f64;
    fn scale(self, s: f64) -> Self;
    fn div(self, d: Self) -> Self;
    /// C := C - A B: A is m x k (lda), B is k x n (ldb), C is m x n (ldc)
    #[allow(clippy::too_many_arguments)]
    fn sub_mul(m: usize, n: usize, k: usize, a: &[Self], lda: usize, b: &[Self], ldb: usize, c: &mut [Self], ldc: usize);
    fn schur(a: &[Self], n: usize, cancel: Cancel) -> Result<SchurForm<Self>, Error>;
    /// eigenvalues of a Hermitian matrix (lower triangle), ascending
    fn herm_eigs(a: &[Self], n: usize, cancel: Cancel) -> Result<Vec<f64>, Error>;
}

impl Scalar for f64 {
    #[inline]
    fn real(x: f64) -> f64 {
        x
    }
    #[inline]
    fn conj(self) -> f64 {
        self
    }
    #[inline]
    fn re(self) -> f64 {
        self
    }
    #[inline]
    fn abs(self) -> f64 {
        f64::abs(self)
    }
    #[inline]
    fn big(self) -> f64 {
        f64::abs(self)
    }
    #[inline]
    fn scale(self, s: f64) -> f64 {
        self * s
    }
    #[inline]
    fn div(self, d: f64) -> f64 {
        self / d
    }
    fn sub_mul(m: usize, n: usize, k: usize, a: &[f64], lda: usize, b: &[f64], ldb: usize, c: &mut [f64], ldc: usize) {
        dense::dsub_mul(m, n, k, a, lda, b, ldb, c, ldc)
    }
    fn schur(a: &[f64], n: usize, cancel: Cancel) -> Result<SchurForm<f64>, Error> {
        let s = eig_dense::schur(a, n, true, cancel)?;
        let w = s.wr.iter().zip(&s.wi).map(|(&re, &im)| C64 { re, im }).collect();
        Ok(SchurForm { t: s.t, z: s.z.unwrap_or_default(), w })
    }
    fn herm_eigs(a: &[f64], n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        Ok(eig_dense::eigh(a, n, Uplo::Lower, false, cancel)?.w)
    }
}

impl Scalar for C64 {
    #[inline]
    fn real(x: f64) -> C64 {
        C64 { re: x, im: 0.0 }
    }
    #[inline]
    fn conj(self) -> C64 {
        C64::conj(self)
    }
    #[inline]
    fn re(self) -> f64 {
        self.re
    }
    #[inline]
    fn abs(self) -> f64 {
        C64::abs(self)
    }
    #[inline]
    fn big(self) -> f64 {
        self.re.abs().max(self.im.abs())
    }
    #[inline]
    fn scale(self, s: f64) -> C64 {
        C64::scale(self, s)
    }
    #[inline]
    fn div(self, d: C64) -> C64 {
        C64::div(self, d)
    }
    fn sub_mul(m: usize, n: usize, k: usize, a: &[C64], lda: usize, b: &[C64], ldb: usize, c: &mut [C64], ldc: usize) {
        dense::zsub_mul(m, n, k, a, lda, b, ldb, c, ldc)
    }
    fn schur(a: &[C64], n: usize, cancel: Cancel) -> Result<SchurForm<C64>, Error> {
        let s = eig_dense::zschur(a, n, true, cancel)?;
        Ok(SchurForm { t: s.t, z: s.z.unwrap_or_default(), w: s.w })
    }
    fn herm_eigs(a: &[C64], n: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
        Ok(eig_dense::zeigh(a, n, Uplo::Lower, false, cancel)?.w)
    }
}

/// The powers d_i that balance a square nonnegative matrix (its diagonal ignored) by A -> D^-1 A D.
pub fn balance_powers(mut a: Vec<f64>, n: usize, cancel: Cancel) -> Result<Vec<i32>, Error> {
    for i in 0..n {
        a[i + i * n] = 0.0;
    }
    let b = eig_dense::gebal(&mut a, n, BalanceJob::Scale, cancel)?;
    Ok(b.scale.iter().map(|&s| dense::exponent(s)).collect())
}
