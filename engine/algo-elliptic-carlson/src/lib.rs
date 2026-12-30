//! Carlson's symmetric elliptic integrals RF, RC, RJ, RD, RG for real and complex arguments, and
//! Legendre's incomplete integrals F, E, Pi (parameter m = k^2, factor 1 - n sin^2), with error
//! bounds. Definitions, domains, proofs: SPEC.md.
//!
//! ```
//! let v = sf_carlson::rf(1.0, 2.0, 0.0).unwrap();
//! assert_eq!(v.value, 1.3110287771460598);
//! assert!(v.err < 1.2e-16);
//! ```

pub mod ball;
mod core;
#[allow(dead_code)]
mod dd;
mod double;
pub mod dw;
mod legendre;
mod num;
pub mod scipy;

pub use dd::Dw;
pub use double::{ellip_e, ellip_f, ellip_pi, ellip_pi_plus, rc, rc_c, rd, rd_c, rf, rf_c, rg, rg_c, rj, rj_c};

/// A complex double.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
}

impl From<f64> for C64 {
    fn from(re: f64) -> C64 {
        C64 { re, im: 0.0 }
    }
}

/// A value and its bound: |exact - value| <= err. Beyond the largest double: +-inf, err = inf.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Val {
    pub value: f64,
    pub err: f64,
}

/// A complex value with a bound for each part.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CVal {
    pub value: C64,
    pub err_re: f64,
    pub err_im: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// Two of x, y, z are 0: the integral diverges.
    TwoZeros,
    /// RC(x, 0), RD(x, y, 0), RJ(x, y, z, 0).
    Pole,
    /// An argument on (-oo, 0) where no principal value is defined.
    OnCut,
    /// A ball argument contains a point of the cut (or a forbidden 0) and others.
    ReachesCut,
    /// NaN, or an infinity without a limit value.
    NotFinite,
    /// m sin^2 phi > 1.
    Domain,
    /// Legendre's integral to phi is infinite.
    Divergent,
    /// Precision or exponent outside the supported range.
    Range,
    /// No enclosure: RJ outside the proved domain, balls too wide, or the precision limit reached.
    Undetermined,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::TwoZeros => "two of x, y, z are zero",
            Error::Pole => "the last argument is zero",
            Error::OnCut => "an argument is on the negative real axis",
            Error::ReachesCut => "a ball argument reaches the negative real axis",
            Error::NotFinite => "an argument is not finite",
            Error::Domain => "m sin(phi)^2 > 1",
            Error::Divergent => "the integral diverges",
            Error::Range => "precision or exponent out of range",
            Error::Undetermined => "undetermined",
        })
    }
}

impl std::error::Error for Error {}
