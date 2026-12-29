//! Errors, options, powers of 2. `exponent`, `ldexp` and the cancel check are copied from
//! la.eig-dense (src/types.rs).

/// A cancel check: polled in every long loop; when it returns true the computation stops with
/// [`QzError::Cancelled`]. Pass `&never` for no cancellation.
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// The cancel check that never cancels.
pub fn never() -> bool {
    false
}

/// The working matrices have their largest entry in [2^LIFT, 2^(LIFT+1)), so that a block that is tiny beside the
/// rest keeps its digits: down to about 2^-1570 of the largest entry nothing becomes subnormal. Sums of n products
/// of such entries with vectors up to 2^300 stay below 2^1023.
pub(crate) const LIFT: i32 = 600;

/// Relative spacing 2^-52 (dlamch 'P').
pub(crate) const ULP: f64 = f64::EPSILON;
/// Smallest normal number (dlamch 'S').
pub(crate) const SAFMIN: f64 = f64::MIN_POSITIVE;

/// Errors are values; no routine panics.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum QzError {
    /// n * n is no `usize`: no buffer has that many entries
    TooLarge,
    /// a buffer does not hold exactly n*n entries (or n, for the vectors)
    BadLength,
    /// a NaN or an infinity in the input
    NonFinite,
    /// the QZ iteration reached its limit of 30 max(m, 10) steps (SPEC.md, section 3); the eigenvalues at the 0-based positions
    /// `index + 1 ..` had been found
    NoConvergence { index: usize },
    /// the cancel check returned true
    Cancelled,
    /// an argument that is not what the routine needs: a pair (S, T) that is not in generalized Schur form
    BadArgument,
    /// the input is finite but an entry of S, T is not representable in f64
    Overflow,
    /// a residual computed from the finished result is larger than the accepted bound (SPEC.md, "Acceptance"):
    /// the result is withheld
    Inaccurate,
}

impl core::fmt::Display for QzError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        match self {
            QzError::TooLarge => write!(f, "matrix order exceeds the address space"),
            QzError::BadLength => write!(f, "buffer length does not match the matrix order"),
            QzError::NonFinite => write!(f, "array must not contain infs or NaNs"),
            QzError::NoConvergence { index } => write!(f, "the QZ iteration did not converge (position {index})"),
            QzError::Cancelled => write!(f, "cancelled"),
            QzError::BadArgument => write!(f, "the pair is not in generalized Schur form"),
            QzError::Overflow => write!(f, "a result overflows the floating-point range"),
            QzError::Inaccurate => write!(f, "the residual of the result is too large"),
        }
    }
}

impl std::error::Error for QzError {}

/// floor(log2 |x|) for finite nonzero x (subnormals included).
pub(crate) fn exponent(x: f64) -> i32 {
    let bits = x.abs().to_bits();
    let ef = ((bits >> 52) & 0x7ff) as i32;
    if ef == 0 {
        // subnormal: x * 2^54 is normal
        let y = (x.abs() * 18014398509481984.0).to_bits();
        ((y >> 52) & 0x7ff) as i32 - 1023 - 54
    } else {
        ef - 1023
    }
}

/// 2^e for -1022 <= e <= 1023.
#[inline]
fn pow2(e: i32) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// x * 2^e, rounded once (|e| up to a few thousand).
#[inline]
pub(crate) fn ldexp(mut x: f64, mut e: i32) -> f64 {
    while e > 1000 {
        x *= pow2(1000);
        e -= 1000;
    }
    while e < -1000 {
        // (if this product is subnormal, the rest of the way takes it to 0)
        x *= pow2(-900);
        e += 900;
    }
    x * pow2(e)
}

/// Checks `n` and that `len == n*n`.
pub(crate) fn check_square(n: usize, len: usize) -> Result<(), QzError> {
    match n.checked_mul(n) {
        None => Err(QzError::TooLarge),
        Some(size) if size != len => Err(QzError::BadLength),
        Some(_) => Ok(()),
    }
}

/// What the test for a singular pencil found (SPEC.md, "Singular pencils"). A and B are scaled to Frobenius
/// norm 1 for it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Regularity {
    /// the largest value found of 1 / ||M^-1||_F, M = s A - c B with c^2 + s^2 = 1: up to rounding, every
    /// pencil (A + E, B + F) with (||E|| / ||A||)^2 + (||F|| / ||B||)^2 below its square is regular. A point where
    /// a diagonal entry of M's R factor is at most `tol` counts as 0, so with `singular` it is often 0
    pub distance: f64,
    /// the bound `distance` has to exceed: 10 n 2^-52
    pub tol: f64,
    /// true when `distance <= tol` at all sampled points: the pencil can't be told from a singular one, and
    /// **the eigenvalues must be taken as arbitrary** (SPEC.md, section 4, has two exceptions)
    pub singular: bool,
}

/// Residuals recomputed from the returned matrices, relative and in the Frobenius norm.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Backward {
    /// ||A - Q S Z^H|| / ||A||
    pub a: f64,
    /// ||B - Q T Z^H|| / ||B||
    pub b: f64,
    /// ||Q^H Q - I||
    pub q: f64,
    /// ||Z^H Z - I||
    pub z: f64,
}

impl Backward {
    pub fn max(&self) -> f64 {
        // (a NaN must not be lost, as f64::max would)
        [self.a, self.b, self.q, self.z].into_iter().fold(0.0, |m: f64, v| if v.is_nan() || m.is_nan() { f64::NAN } else { m.max(v) })
    }
}

/// How the eigenvectors are normalized.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Normalize {
    /// 2-norm 1 (scipy.linalg.eig)
    Two,
    /// the largest |re| + |im| is 1 (LAPACK's dggev and zggev)
    Max,
}

/// Options of [`crate::eig`] and [`crate::zeig`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EigOpts {
    pub left: bool,
    pub right: bool,
    pub normalize: Normalize,
}

impl Default for EigOpts {
    fn default() -> Self {
        EigOpts { left: false, right: true, normalize: Normalize::Two }
    }
}
