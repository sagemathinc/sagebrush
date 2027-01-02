//! The Riemann zeta function zeta(s) and zeta(s) - 1, the Hurwitz zeta function zeta(s, q) and the
//! polylogarithm Li_s(z), with the simple cases of Lerch's Phi, for real s and q and complex z, in double precision. Everything is
//! computed in double-double and rounded once; SPEC.md has the claims and the methods. A complex value is right
//! relative to its modulus: a part far smaller than the other can have no right digit and the wrong sign (see [`polylog`]).
//!
//! The functions in the root are the mathematical ones; [`scipy`] and [`matlab`] have those
//! systems' domains and values at poles.

mod api;
mod dd;
mod elem;
mod gam;
mod hurwitz;
mod lerch;
mod polylog;
mod tables;

pub use api::{hurwitz_zeta, lerch_phi, matlab, polylog, polylog_real, scipy, zeta, zetac};

/// A complex number.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}
