//! Polynomial least-squares fits in monomial and classical orthogonal bases, with the conventions of numpy.polyfit, numpy.polynomial, MATLAB polyfit/polyval and R poly. See SPEC.md.
mod basis;
mod big;
mod cut;
#[allow(dead_code)] // a shared file: see PROVENANCE.md
mod dd;
mod deep;
mod dense;
mod eval;
mod matlab;
mod num;
mod numpy;
mod orth;
mod space;

pub use basis::Basis;
pub use eval::{polyval, polyval_delta, series_eval};
pub use matlab::{matlab_polyfit, MatlabFit, RankDeficient, Stats};
pub use num::{Cdd, Dd, Num, RealNum, Scalar, Wide, C64, EPS};
pub use numpy::{map_params, numpy_polyfit, numpy_series_fit, Cov, CovError, Covariance, NumpyFit, Options, SeriesFit};
pub use orth::{orth_fit, r_poly, OrthFit, RPoly};

/// Asked every few milliseconds of work (at least once per 2^20 double-double operations or so); true stops the computation with `Error::Cancelled`.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// Why there is no result.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// lengths that don't fit together
    Dimension,
    /// no data
    Empty,
    /// an empty degree list, or a degree the data can't determine (`r_poly`)
    Degrees,
    /// `r_poly`: enough distinct nodes, but too close together for double-double arithmetic
    TooClose,
    /// NaN or infinity in the nodes or weights
    NotFinite,
    /// a domain or window that is not finite, or a domain of zero length (a window of zero length is allowed: all nodes become equal, so the fit has rank 1)
    Domain,
    /// rcond is NaN
    Rcond,
    /// an array of the computation would be beyond the address range
    TooLarge,
    /// a coefficient, an entry of R or of a covariance, or normr is beyond the range of doubles
    Range,
    /// the Jacobi method did not converge
    NoConvergence,
    Cancelled,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result { write!(f, "{self:?}") }
}
impl std::error::Error for Error {}

/// Sizes: m nodes, y with nrhs columns, top degree n. The only bound is the address range: an array has at most isize::MAX bytes.
pub(crate) fn sizes<S>(m: usize, y: usize, nrhs: usize, n: usize) -> Result<(), Error> {
    if m == 0 { return Err(Error::Empty); }
    let most = isize::MAX as usize / std::mem::size_of::<S>(); let fits = |a: usize, b: usize| a.checked_mul(b).is_some_and(|v| v <= most);
    if n >= most || !fits(m, n + 1) || !fits(m, nrhs) { return Err(Error::TooLarge); }
    if y != m * nrhs { return Err(Error::Dimension); }
    Ok(())
}
/// Counts double-double operations between the calls of `cancel`.
pub(crate) struct Poll<'a> { cancel: Cancel<'a>, n: std::cell::Cell<usize> }
impl<'a> Poll<'a> {
    pub fn new(cancel: Cancel<'a>) -> Self { Poll { cancel, n: std::cell::Cell::new(0) } }
    /// Before about `n` operations.
    #[inline]
    pub fn spend(&self, n: usize) -> Result<(), Error> { let t = self.n.get().saturating_add(n); if t < 1 << 20 { self.n.set(t); return Ok(()); } self.now() }
    pub fn now(&self) -> Result<(), Error> { self.n.set(0); if (self.cancel)() { Err(Error::Cancelled) } else { Ok(()) } }
}
/// 0..m in pieces, one call of `spend` for each.
pub(crate) fn pieces<'a>(m: usize, poll: &'a Poll) -> impl Iterator<Item = Result<std::ops::Range<usize>, Error>> + 'a { (0..m).step_by(1 << 17).map(move |a| { let r = a..(a + (1 << 17)).min(m); poll.spend(2 * r.len()).map(|_| r) }) }
/// Is S complex?
pub(crate) fn complex<S: Scalar>() -> bool { S::new(0.0, 1.0).parts().1 != 0.0 }
