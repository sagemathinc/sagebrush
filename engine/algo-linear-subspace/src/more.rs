//! The conventions of SciPy and MATLAB.

use crate::angles::{principal_angles, Span};
use crate::polar::{polar, How, PolarSide};
use svd_dense::{Mat, Scalar, SvdError};

type Cancel<'a> = &'a dyn Fn() -> bool;

/// `scipy.linalg.subspace_angles(A, B)`: the angles, descending, as many as the smaller of the two dimensions. `Err(Shape)` and
/// `Err(NotFinite)` are its ValueErrors.
///
/// **Dimensions are counted by SciPy's tolerance**, and a singular value near it can be counted wrongly, here and in SciPy, without
/// a sign in this result: [`principal_angles`] gives the same angles and says how near it was ([`crate::Angles::margin`]).
pub fn scipy_subspace_angles<T: Scalar>(a: &Mat<T>, b: &Mat<T>, cancel: Cancel) -> Result<Vec<f64>, SvdError> {
    Ok(principal_angles(a, b, Span::Scipy, cancel)?.theta)
}
/// MATLAB's `subspace(A, B)`: the largest principal angle, for subspaces of any two dimensions; 0 if one of them is {0}.
/// Dimensions are counted by SciPy's tolerance, with the same warning as at [`scipy_subspace_angles`]; MATLAB's page of `subspace`
/// states no tolerance.
pub fn matlab_subspace<T: Scalar>(a: &Mat<T>, b: &Mat<T>, cancel: Cancel) -> Result<f64, SvdError> {
    Ok(principal_angles(a, b, Span::Scipy, cancel)?.largest())
}
/// `scipy.linalg.polar(a, side)`: u and p. An entry of p over the largest double is infinite (SciPy: NaN), and no error; u is
/// right all the same. For a singular a, u is one of many, and mostly not SciPy's ([`crate::Polar::rcond`]).
pub fn scipy_polar<T: Scalar>(a: &Mat<T>, side: PolarSide, cancel: Cancel) -> Result<(Mat<T>, Mat<T>), SvdError> {
    let r = polar(a, side, How::Svd, cancel)?;
    Ok((r.u, r.p))
}
