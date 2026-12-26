//! Robust Pade approximants from Taylor coefficients, and Floater-Hormann rational interpolation.
//! What is computed, and what is proved about it: SPEC.md.
mod fh;
mod pade;
mod plain;
mod scalar;
mod svd;

pub use fh::{FhOptions, FloaterHormann, NodeOrder, NonFinite, Repeated};
pub use pade::{Pade, PadeOptions, PadeTable, Scale, Status, Steps};
pub use plain::{PlainPade, ILL_CONDITIONED};
pub use scalar::{Scalar, C64};
pub use svd::Svd;

/// Returns true to stop the call, which then gives `Error::Cancelled`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The cancel check said stop.
    Cancelled,
    /// No nodes, or none left.
    Empty,
    /// Lengths or dimensions that don't fit together.
    Shape,
    /// The input value at this index is NaN or infinite.
    NonFinite(usize),
    /// Fewer than m + n + 1 Taylor coefficients.
    TooFewCoefficients { needed: usize, given: usize },
    /// tol is NaN, negative, or 1 or more.
    BadTolerance,
    /// More numbers than an address space has room for.
    TooLarge,
    /// `pade_plain`: a pivot (this column's) is exactly 0.
    Singular(usize),
    /// A result, or a rescaled input, doesn't fit a double.
    Range,
    /// The Jacobi sweeps didn't converge.
    NoConvergence,
    /// d is not less than the number of nodes (left).
    BadDegree { d: usize, nodes: usize },
    /// The node at this index (of the input) equals an earlier one.
    RepeatedNode(usize),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Cancelled => write!(f, "cancelled"),
            Error::Empty => write!(f, "no interpolation nodes"),
            Error::Shape => write!(f, "the dimensions don't fit together"),
            Error::NonFinite(i) => write!(f, "value {i} is not finite"),
            Error::TooFewCoefficients { needed, given } => write!(f, "{needed} Taylor coefficients are needed, {given} given"),
            Error::BadTolerance => write!(f, "the tolerance must satisfy 0 <= tol < 1"),
            Error::TooLarge => write!(f, "too large"),
            Error::Singular(j) => write!(f, "the matrix is singular (pivot {j} is 0)"),
            Error::Range => write!(f, "out of the range of double precision"),
            Error::NoConvergence => write!(f, "the singular value decomposition did not converge"),
            Error::BadDegree { d, nodes } => write!(f, "d must satisfy 0 <= d < {nodes}, it is {d}"),
            Error::RepeatedNode(i) => write!(f, "node {i} repeats an earlier one"),
        }
    }
}
impl std::error::Error for Error {}

/// Robust Pade approximant of type (m, n) (numerator degree m, denominator degree n); SPEC.md 1.1.
/// Look at the result's `status`. By default r is meant for |z| <= 1 (or the smaller disc the series is good in); `Scale::Auto` is
/// for that disc when it is larger. The coefficients should be good relative to their own sizes when they grow: SPEC.md 1.1.
pub fn pade(c: &[f64], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<Pade<f64>, Error> {
    pade::robust(c, m, n, opts, cancel)
}
/// [`pade`] for complex coefficients.
pub fn pade_complex(c: &[C64], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<Pade<C64>, Error> {
    pade::robust(c, m, n, opts, cancel)
}
/// All approximants of type (i, j), i <= m, j <= n; SPEC.md 1.3.
pub fn pade_table(c: &[f64], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<PadeTable<f64>, Error> {
    pade::table(c, m, n, opts, cancel)
}
/// [`pade_table`] for complex coefficients.
pub fn pade_table_complex(c: &[C64], m: usize, n: usize, opts: &PadeOptions, cancel: Cancel) -> Result<PadeTable<C64>, Error> {
    pade::table(c, m, n, opts, cancel)
}
/// SciPy's `pade(c, m, n)`: m is the degree of the DENOMINATOR, n (default len - 1 - m) of the numerator; SPEC.md 1.2.
pub fn pade_plain(c: &[f64], m: usize, n: Option<usize>, cancel: Cancel) -> Result<PlainPade<f64>, Error> {
    plain::plain(c, m, n, cancel)
}
/// [`pade_plain`] for complex coefficients.
pub fn pade_plain_complex(c: &[C64], m: usize, n: Option<usize>, cancel: Cancel) -> Result<PlainPade<C64>, Error> {
    plain::plain(c, m, n, cancel)
}
/// Whether to stop, asked after every so many rows (counted by i) of `len` numbers as make about 2^22.
/// (Columns, whose numbers lie far apart, count 16 times.)
pub(crate) fn look(i: usize, len: usize, cancel: Cancel) -> Result<(), Error> {
    let every = 1 + (1 << 22) / len.max(1);
    if i % every == every - 1 && cancel() { Err(Error::Cancelled) } else { Ok(()) }
}
/// The product of an array's dimensions, if so many numbers can be addressed: the only bound on sizes there is. (Memory is
/// the caller's business, time that of `cancel`.)
pub(crate) fn room<T>(dims: &[usize]) -> Result<usize, Error> {
    let n = dims.iter().try_fold(1usize, |n, d| n.checked_mul(*d)).ok_or(Error::TooLarge)?;
    match n.checked_mul(std::mem::size_of::<T>()) {
        Some(bytes) if bytes <= isize::MAX as usize => Ok(n),
        _ => Err(Error::TooLarge),
    }
}
/// Singular values, descending, of a row-major rows x cols matrix; min(rows, cols) of them.
pub fn singular_values(a: &[f64], rows: usize, cols: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    Ok(svd::svd(a, rows, cols, false, cancel)?.s)
}
/// [`singular_values`] of a complex matrix.
pub fn singular_values_complex(a: &[C64], rows: usize, cols: usize, cancel: Cancel) -> Result<Vec<f64>, Error> {
    Ok(svd::svd(a, rows, cols, false, cancel)?.s)
}
/// Thin singular value decomposition A = U diag(s) V*; SPEC.md 2.
pub fn svd(a: &[f64], rows: usize, cols: usize, cancel: Cancel) -> Result<Svd<f64>, Error> {
    svd::svd(a, rows, cols, true, cancel)
}
/// [`svd`] of a complex matrix.
pub fn svd_complex(a: &[C64], rows: usize, cols: usize, cancel: Cancel) -> Result<Svd<C64>, Error> {
    svd::svd(a, rows, cols, true, cancel)
}
