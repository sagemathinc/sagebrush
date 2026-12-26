//! The functions with the arguments and special values of SciPy and MATLAB. The status is dropped here: where a value could not be
//! found to its bound the result is NaN.
use crate::{eval_real, plain, Func, Real, Status, C64};

fn real(r: Real) -> f64 {
    if r.status == Status::Uncertain { f64::NAN } else { r.value }
}

/// `scipy.special`
pub mod scipy {
    use super::*;
    pub fn wofz(z: C64) -> C64 {
        crate::w(z)
    }
    pub fn erf(x: f64) -> f64 {
        real(eval_real(Func::Erf, x))
    }
    pub fn erfc(x: f64) -> f64 {
        real(eval_real(Func::Erfc, x))
    }
    pub fn erfcx(x: f64) -> f64 {
        real(eval_real(Func::Erfcx, x))
    }
    pub fn erfi(x: f64) -> f64 {
        real(eval_real(Func::Erfi, x))
    }
    pub fn dawsn(x: f64) -> f64 {
        real(eval_real(Func::Dawson, x))
    }
    pub fn erf_c(z: C64) -> C64 {
        crate::erf(z)
    }
    pub fn erfc_c(z: C64) -> C64 {
        crate::erfc(z)
    }
    pub fn erfcx_c(z: C64) -> C64 {
        crate::erfcx(z)
    }
    pub fn erfi_c(z: C64) -> C64 {
        crate::erfi(z)
    }
    pub fn dawsn_c(z: C64) -> C64 {
        crate::dawson(z)
    }
    /// (S(x), C(x)), in SciPy's order; +0 at x = -0, as there
    pub fn fresnel(x: f64) -> (f64, f64) {
        let (c, s) = crate::fresnel(x);
        (real(s) + 0.0, real(c) + 0.0)
    }
    /// sigma = gamma = 0 gives inf at x = 0 and 0 elsewhere. A negative width gives NaN (SciPy returns a number without meaning).
    pub fn voigt_profile(x: f64, sigma: f64, gamma: f64) -> f64 {
        if sigma == 0.0 && gamma == 0.0 && !x.is_nan() {
            return if x == 0.0 { f64::INFINITY } else { 0.0 };
        }
        crate::voigt(x, sigma, gamma).map_or(f64::NAN, real)
    }
}

/// MATLAB: `erf`, `erfc`, `erfcx` (real arguments); Symbolic Math Toolbox at double input: `erfi`, `dawson`, `fresnelc`, `fresnels`.
pub mod matlab {
    use super::*;
    pub use super::scipy::{erf, erfc, erfcx, erfi};
    pub fn dawson(z: C64) -> C64 {
        plain(crate::eval(Func::Dawson, z))
    }
    pub fn fresnelc(x: f64) -> f64 {
        real(crate::fresnel(x).0)
    }
    pub fn fresnels(x: f64) -> f64 {
        real(crate::fresnel(x).1)
    }
}
