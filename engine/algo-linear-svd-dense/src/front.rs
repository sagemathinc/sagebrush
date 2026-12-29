//! What each front end's functions return: shapes, and what happens on empty input, NaN and infinities
//! (SPEC.md has the table and its sources).

use crate::scalar::Scalar;
use crate::svd::{singular_values, svd, svd_scaled, Method, Scaled, Svd, Vectors};
use crate::types::{Mat, SvdError};

type Cancel<'a> = &'a dyn Fn() -> bool;
const DC: Method = Method::DivideAndConquer;

/// U, s and V^H, as NumPy and SciPy return them.
#[derive(Clone, Debug, PartialEq)]
pub struct Usvh<T> {
    pub u: Mat<T>,
    pub s: Vec<f64>,
    pub vh: Mat<T>,
}

/// `numpy.linalg.svd(a, full_matrices)` and `scipy.linalg.svd(a, full_matrices)`.
pub fn numpy_svd<T: Scalar>(a: &Mat<T>, full_matrices: bool, cancel: Cancel) -> Result<Usvh<T>, SvdError> {
    let r = svd(a, if full_matrices { Vectors::Full } else { Vectors::Thin }, DC, cancel)?;
    let vh = r.vh()?;
    match (r.u, vh) {
        (Some(u), Some(vh)) => Ok(Usvh { u, s: r.s, vh }),
        _ => Err(SvdError::Shape),
    }
}
/// `numpy.linalg.svdvals(a)` and `scipy.linalg.svdvals(a)`.
pub fn numpy_svdvals<T: Scalar>(a: &Mat<T>, cancel: Cancel) -> Result<Vec<f64>, SvdError> {
    singular_values(a, cancel)
}

/// The SVD of 2^-e A without vectors, for ratios of its singular values, all of them finite: a matrix whose
/// norm is over the largest double has a condition number like any other.
fn values<T: Scalar>(a: &Mat<T>, cancel: Cancel) -> Result<Scaled<T>, SvdError> {
    svd_scaled(a, Vectors::None, DC, cancel)
}
impl<T> Scaled<T> {
    /// Whether the least singular value may owe its size, or its being 0, to underflow.
    fn unsure(&self) -> bool {
        self.tiny && self.svd.s.last().is_some_and(|x| *x < self.low)
    }
}
fn first(s: &[f64]) -> f64 {
    s.first().copied().unwrap_or(0.0)
}

/// `numpy.linalg.cond(a)` (p None or 2), or with `inverse` p = -2: s_max / s_min, or s_min / s_max. 0/0 is infinite.
/// No tolerance: it is infinite (0 for p = -2) only if the least computed value is 0, or if the ratio is out of the range. A singular matrix usually gives a number near 1 / eps.
pub fn numpy_cond<T: Scalar>(a: &Mat<T>, inverse: bool, cancel: Cancel) -> Result<f64, SvdError> {
    // (a value under `low` is over 2^1420 below the first and gives a ratio out of the range, whether underflow touched it or not)
    let s = values(a, cancel)?.svd.s;
    let (big, small) = match (s.first(), s.last()) {
        (Some(x), Some(y)) => (*x, *y),
        _ => return Err(SvdError::Empty),
    };
    let r = if inverse { small / big } else { big / small };
    Ok(if r.is_nan() { f64::INFINITY } else { r })
}

/// MATLAB's economy options.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Economy {
    /// `svd(A)`
    No,
    /// `svd(A, "econ")`: thin, for a tall or a wide A
    Econ,
    /// `svd(A, 0)`: thin for m > n, else as `svd(A)`
    Zero,
}

/// MATLAB's `[U, S, V] = svd(A, ...)`; `s` is S's diagonal, and S is m x n, or min(m, n) square for an economy form.
/// A NaN or an infinity in A gives NaN throughout, of the usual shapes.
pub fn matlab_svd<T: Scalar>(a: &Mat<T>, economy: Economy, cancel: Cancel) -> Result<Svd<T>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    let thin = economy == Economy::Econ || (economy == Economy::Zero && m > n);
    match svd(a, if thin { Vectors::Thin } else { Vectors::Full }, DC, cancel) {
        Err(SvdError::NotFinite) => {
            let k = m.min(n);
            let (cu, cv) = if thin { (k, k) } else { (m, n) };
            Ok(Svd { s: vec![f64::NAN; k], u: Some(nans(m, cu)?), v: Some(nans(n, cv)?), fallback: false })
        }
        r => r,
    }
}
/// MATLAB's `s = svd(A)`: a column of min(m, n) values, all NaN if A has a NaN or an infinity.
pub fn matlab_svdvals<T: Scalar>(a: &Mat<T>, cancel: Cancel) -> Result<Vec<f64>, SvdError> {
    match singular_values(a, cancel) {
        Err(SvdError::NotFinite) => Ok(vec![f64::NAN; a.rows().min(a.cols())]),
        r => r,
    }
}
fn nans<T: Scalar>(m: usize, n: usize) -> Result<Mat<T>, SvdError> {
    let mut a = Mat::zeros(m, n)?;
    a.data_mut().fill(T::from_re(f64::NAN));
    Ok(a)
}

/// MATLAB's `cond(A)`: s_max / s_min as computed, so infinite for a singular matrix only if s_min comes out as 0 (see [`numpy_cond`]); NaN if A has a NaN or an infinity, 0 for an empty A.
pub fn matlab_cond<T: Scalar>(a: &Mat<T>, cancel: Cancel) -> Result<f64, SvdError> {
    match numpy_cond(a, false, cancel) {
        Err(SvdError::Empty) => Ok(0.0),
        Err(SvdError::NotFinite) => Ok(f64::NAN),
        r => r,
    }
}

/// R's `svd(x, nu, nv)`: d, u (m x nu) and v (n x nv); the defaults are nu = nv = min(m, n). None for a count of 0.
/// Refused: a NaN, NA or infinity (`NotFinite`), as R's help page says; an extent of zero (`Empty`), known from a run of R only; nu > m or nv > n (`Shape`),
/// which the help page doesn't allow for.
pub fn r_svd<T: Scalar>(a: &Mat<T>, nu: Option<usize>, nv: Option<usize>, cancel: Cancel) -> Result<Svd<T>, SvdError> {
    let (m, n) = (a.rows(), a.cols());
    if m == 0 || n == 0 {
        return Err(SvdError::Empty);
    }
    let k = m.min(n);
    let (nu, nv) = (nu.unwrap_or(k), nv.unwrap_or(k));
    if nu > m || nv > n {
        return Err(SvdError::Shape);
    }
    let vectors = match (nu, nv) {
        (0, 0) => Vectors::None,
        _ if nu <= k && nv <= k => Vectors::Thin,
        _ => Vectors::Full,
    };
    let r = svd(a, vectors, DC, cancel)?;
    let cut = |x: Option<Mat<T>>, c: usize| x.filter(|_| c > 0).map(|x| x.take_cols(c));
    Ok(Svd { s: r.s, u: cut(r.u, nu), v: cut(r.v, nv), fallback: r.fallback })
}
/// R's `kappa(x, exact = TRUE)`: the largest singular value over the smallest one that isn't zero. A computed value counts as
/// zero only if it is exactly 0; so a singular matrix usually gives a number near 1 / eps.
/// 0 for a zero matrix, and `Err(Empty)` for an empty one: R's help page doesn't say, both are known from a run of R only. `Err(Range)` if a computed value is 0 and A has nonzero entries so far below the
/// largest that they may have underflowed (SPEC.md, deviation 3). A value that underflows as a product of larger entries comes back as 0, and
/// is left out: [[1e300, 1e65], [1e65, 0]] has s = 1e300, 1e-170 and gives 1 (what the help page's rule gives once the least value has underflowed; that R
/// does so is known from a run only).
pub fn r_kappa<T: Scalar>(a: &Mat<T>, cancel: Cancel) -> Result<f64, SvdError> {
    let r = values(a, cancel)?;
    let s = &r.svd.s;
    if s.is_empty() {
        return Err(SvdError::Empty);
    }
    match s.iter().rev().find(|x| **x > 0.0) {
        // (one under `low` gives infinity: the ratio is out of the range)
        Some(x) if *x < r.low || !r.unsure() => Ok(first(s) / x),
        Some(_) => Err(SvdError::Range),
        None => Ok(0.0),
    }
}
