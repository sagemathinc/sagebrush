//! Elementary helper functions that keep their digits next to the points where the obvious formula
//! cancels. The functions of the crate root have the names, arguments and special values of
//! `scipy.special` (SPEC.md lists where a value differs on purpose), and [`matlab`] has `sind`,
//! `cosd`, `tand`, `sinc` and `diric` with MATLAB's. Everything is a function of single doubles, uses
//! only `+ - * /`, `sqrt` and rounding, and gives the same bits on every machine.

mod angles;
// (a shared file, copied unchanged; not everything in it is used here)
#[allow(dead_code)]
mod dd;
mod elem;
mod owens;
mod powers;
mod simple;
mod tables;
mod turns;

pub use angles::sinc;
pub use owens::owens_t;
pub use powers::{boxcox, boxcox1p, inv_boxcox, inv_boxcox1p, powm1};
pub use simple::{
    cosm1, exprel, gammasgn, huber, log1mexp, log1pmx, logaddexp, logsumexp, pseudo_huber, radian, round, softplus, xlog1py, xlogy,
};

use angles::Tan;

/// Why there is no value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// MATLAB's `diric`: the order must be a positive integer.
    Order,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the order must be a positive integer")
    }
}
impl std::error::Error for Error {}

/// SciPy's value of a degree function at an argument that is not finite: 0 at the infinities.
fn not_finite(x: f64) -> f64 {
    if x.is_nan() { x } else { 0.0 }
}
/// The sine of x degrees. Signs of zeros as SciPy's: that of x at 360 k, the other one at 180 + 360 k.
pub fn sindg(x: f64) -> f64 {
    if !x.is_finite() {
        return not_finite(x);
    }
    angles::sin_deg(x).unwrap_or(if x % 360.0 == 0.0 { 0f64.copysign(x) } else { -0f64.copysign(x) })
}
/// The cosine of x degrees. The zeros at 90 + 360 k for x > 0, and at their negatives, are -0, the others 0.
pub fn cosdg(x: f64) -> f64 {
    if !x.is_finite() {
        return not_finite(x);
    }
    angles::cos_deg(x).unwrap_or(if x.abs() % 360.0 == 90.0 { -0.0 } else { 0.0 })
}
/// The tangent of x degrees: inf at every odd multiple of 90, a zero with the sign of x.
pub fn tandg(x: f64) -> f64 {
    if !x.is_finite() {
        return not_finite(x);
    }
    match angles::tan_deg(x) {
        Tan::Zero => 0f64.copysign(x),
        Tan::Pole => f64::INFINITY,
        Tan::Value(t, _) => t,
    }
}
/// The cotangent of x degrees: inf at every multiple of 180, a zero with the sign of x.
pub fn cotdg(x: f64) -> f64 {
    if !x.is_finite() {
        return not_finite(x);
    }
    match angles::tan_deg(x) {
        Tan::Zero => f64::INFINITY,
        Tan::Pole => 0f64.copysign(x),
        Tan::Value(_, c) => c,
    }
}
/// Dirichlet's kernel sin(n x/2)/(n sin(x/2)); NaN unless n is a positive integer and x is finite.
pub fn diric(x: f64, n: f64) -> f64 {
    if x.is_finite() && n.is_finite() && n >= 1.0 && n.floor() == n { angles::dirichlet(x, n) } else { f64::NAN }
}

/// MATLAB's functions of the same purpose.
pub mod matlab {
    use crate::angles::{self, Tan};
    use crate::Error;

    /// `sind(x)`: NaN at the infinities, every exact zero is +0 (a sine that underflows keeps its sign).
    pub fn sind(x: f64) -> f64 {
        if x.is_finite() { angles::sin_deg(x).unwrap_or(0.0) } else { f64::NAN }
    }
    /// `cosd(x)`: NaN at the infinities, every exact zero is +0.
    pub fn cosd(x: f64) -> f64 {
        if x.is_finite() { angles::cos_deg(x).unwrap_or(0.0) } else { f64::NAN }
    }
    /// `tand(x)`: NaN at the infinities, every exact zero is +0 (as for `sind`), and Inf with the sign of x at odd multiples of 90.
    pub fn tand(x: f64) -> f64 {
        if !x.is_finite() {
            return f64::NAN;
        }
        match angles::tan_deg(x) {
            Tan::Zero => 0.0,
            Tan::Pole => f64::INFINITY.copysign(x),
            Tan::Value(t, _) => t,
        }
    }
    /// `sinc(x)`, the same as SciPy's.
    pub fn sinc(x: f64) -> f64 {
        crate::sinc(x)
    }
    /// `diric(x, n)`; n must be a positive integer.
    pub fn diric(x: f64, n: f64) -> Result<f64, Error> {
        if n.is_finite() && n >= 1.0 && n.floor() == n { Ok(crate::diric(x, n)) } else { Err(Error::Order) }
    }
}
