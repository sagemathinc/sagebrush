//! The classical bases, by the recurrence B_{j+1} = (A_j x + b_j) B_j - c_j B_{j-1} of DLMF 18.9.1, table 18.9.1.
use crate::num::{Dd, RealNum};

/// The basis B_0, B_1, ... of a fit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Basis {
    /// 1, x, x^2, ...
    Power,
    /// Chebyshev polynomials of the first kind.
    Chebyshev,
    Legendre,
    Laguerre,
    /// Physicists' Hermite polynomials H_n.
    Hermite,
    /// Probabilists' Hermite polynomials He_n.
    HermiteE,
}
impl Basis {
    /// (A_j, b_j, c_j) of B_{j+1} = (A_j x + b_j) B_j - c_j B_{j-1}.
    pub(crate) fn rec(self, j: usize) -> (Dd, Dd, Dd) { let (a, b, c, d) = self.ratios(j); let q = |v: f64| Dd::of(v).div(Dd::of(d)); (q(a), q(b), q(c)) }
    /// (d A_j, d b_j, d c_j, d), whole numbers.
    pub(crate) fn ratios(self, j: usize) -> (f64, f64, f64, f64) {
        let j = j as f64;
        match self {
            Basis::Power => (1.0, 0.0, 0.0, 1.0),
            Basis::Chebyshev => (if j == 0.0 { 1.0 } else { 2.0 }, 0.0, 1.0, 1.0),
            Basis::Legendre => (2.0 * j + 1.0, 0.0, j, j + 1.0),
            Basis::Laguerre => (-1.0, 2.0 * j + 1.0, j, j + 1.0),
            Basis::Hermite => (2.0, 0.0, 2.0 * j, 1.0),
            Basis::HermiteE => (1.0, 0.0, j, 1.0),
        }
    }
    /// The default domain and window of the numpy.polynomial class.
    pub fn numpy_domain(self) -> [f64; 2] { if self == Basis::Laguerre { [0.0, 1.0] } else { [-1.0, 1.0] } }
}
