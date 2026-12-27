//! The public functions: special values, signs of zeros, and the rounding to doubles.

use crate::dd::{round, Dd, Scaled};
use crate::hurwitz::{hurwitz, riemann, riemann_c};
use crate::C64;

const INF: f64 = f64::INFINITY;
const NAN: f64 = f64::NAN;
fn out(x: Scaled<Dd>) -> f64 {
    round(x.v, x.e)
}

/// zeta(s): inf at 1, NaN at -inf.
pub fn zeta(s: f64) -> f64 {
    if s == 1.0 {
        INF
    } else if s == INF {
        1.0
    } else if !s.is_finite() {
        NAN
    } else {
        out(riemann(s))
    }
}

/// zeta(s) - 1, relatively accurate for large s.
pub fn zetac(s: f64) -> f64 {
    if s == 1.0 {
        INF
    } else if s == INF {
        0.0
    } else if !s.is_finite() {
        NAN
    } else {
        out(riemann_c(s))
    }
}

/// zeta(s, q) = sum over k >= 0 of (q+k)^-s, continued in s. For q <= 0 the terms with q + k < 0 are
/// kept, so s must be an integer there: NaN otherwise. inf at s = 1 and at the poles in q.
pub fn hurwitz_zeta(s: f64, q: f64) -> f64 {
    if s.is_nan() || q.is_nan() || s == -INF || q == -INF {
        return NAN;
    }
    let whole = s == s.floor();
    if q < 0.0 && (!whole || s == INF) {
        return NAN;
    }
    if s == 1.0 {
        return INF;
    }
    if s == INF {
        return if q > 1.0 { 0.0 } else if q == 1.0 { 1.0 } else { INF };
    }
    if q == INF {
        // q^(1-s)/(s-1)
        return if s > 1.0 { 0.0 } else { -INF };
    }
    if q <= 0.0 && s > 0.0 && q == q.floor() {
        return INF;
    }
    hurwitz(s, q).map_or(NAN, out)
}

/// Li_s(z), continued from |z| < 1 to the plane cut along [1, inf). On the cut an imaginary part +0
/// is the upper side and -0 the lower one. Li_s(conj z) = conj Li_s(z) for every z.
///
/// The error is relative to the modulus |Li_s(z)|, not to each part: **a part far smaller than the other can have
/// no right digit and the wrong sign**, and nothing in the result shows it. `polylog(90.5, 500i)` has the real part
/// +2.2e-16 where -1.4e-22 is right, beside an imaginary part of 500. Exactly real z has no such error in the part that
/// is 0. SPEC.md, Claims, has the bounds.
pub fn polylog(s: f64, z: C64) -> C64 {
    let c = |re, im| C64 { re, im };
    let (x, y) = (z.re, z.im.abs());
    if s.is_nan() || x.is_nan() || y.is_nan() {
        return c(NAN, NAN);
    }
    let v = if x == 0.0 && y == 0.0 {
        c(x, y)
    } else if x.is_infinite() || y == INF {
        at_infinity(s, x, y)
    } else if s == INF {
        c(x, y)
    } else if x == 1.0 && y == 0.0 {
        c(if s > 1.0 { zeta(s) } else { INF }, y)
    } else if s < -1099511627776.0 {
        // (beyond -2^40 every value with |z| > 2^-1074 overflows or has lost its phase)
        if y == 0.0 && 0.0 < x && x < 1.0 { c(INF, y) } else { c(NAN, NAN) }
    } else {
        match crate::polylog::polylog(s, x, y) {
            Some((a, b)) => c(out(a), out(b)),
            None => c(NAN, NAN),
        }
    };
    if z.im.is_sign_negative() { c(v.re, -v.im) } else { v }
}
/// From -log(-z)^s/Gamma(s+1) and, for s < 0, -(+-)Li_s(1/z); y >= 0.
fn at_infinity(s: f64, x: f64, y: f64) -> C64 {
    if s.is_infinite() {
        return C64 { re: NAN, im: NAN };
    }
    if s < 0.0 {
        // zeros with the signs of -1/Gamma(s+1) and 1/Gamma(s), which agree; +0 for an integer s, where they depend on the way
        let zero = if s == s.floor() || s.floor() % 2.0 == 0.0 { 0.0 } else { -0.0 };
        return C64 { re: zero, im: zero };
    }
    if s == 0.0 {
        return C64 { re: -1.0, im: 0.0 };
    }
    // the imaginary part is (pi - arg z) log|z|^(s-1)/Gamma(s) in the limit
    let a = std::f64::consts::PI - y.atan2(x);
    C64 { re: -INF, im: if a == 0.0 || s < 1.0 { 0.0 } else if s == 1.0 { a } else { INF } }
}

/// Lerch's Phi(z, s, a) = sum over k >= 0 of z^k (k+a)^-s and its continuation in z, for a > 0 in the cases
/// |z| <= 1/2; z = 1; z = -1 (s >= -1000, or a large against |s|); and a = 1 (s >= -2^40), which is Li_s(z)/z with the
/// sides of the cut as in [`polylog`]. `None` for any other argument, one that is not finite, and for |z| <= 1/2 and a
/// other than 1 where the terms cancel so far that the modulus would be doubtful, or are too many.
///
/// For a = 1 there is a value also where they cancel, with the error of Li_s(z) divided by |z|: next to a zero of the
/// function that is absolute, and the value can have no right digit. `lerch_phi(-0.06184002609577732, -12, 1)` has ten.
/// The same holds for z = -1 and s < 0 next to a zero in a: there the error is absolute, below 2^-64 max(|Phi|, a^-s, 2 Gamma(1-s) pi^(s-1))
/// beside the rounding, and 2^-88 of that for s <= -9.
///
/// Elsewhere the error is relative to the modulus |Phi|, not to each part: **a part far smaller than the other can have no right
/// digit and the wrong sign**, and nothing in the result shows it, `None` neither. An example is at [`polylog`]:
/// for a = 1 it is the same function divided by z. SPEC.md, Claims, has the bounds.
pub fn lerch_phi(z: C64, s: f64, a: f64) -> Option<C64> {
    let (x, y) = (z.re, z.im.abs());
    if !(x.is_finite() && y.is_finite() && s.is_finite() && a.is_finite() && a > 0.0) {
        return None;
    }
    let (re, im) = if x == 1.0 && y == 0.0 {
        (if s > 1.0 { hurwitz_zeta(s, a) } else { INF }, 0.0)
    } else if x == -1.0 && y == 0.0 {
        (out(crate::lerch::alternating(s, a)?), 0.0)
    } else {
        let (re, im) = crate::lerch::lerch(x, y, s, a)?;
        (out(re), if y == 0.0 && x < 1.0 { 0.0 } else { out(im) })
    };
    Some(C64 { re, im: if z.im.is_sign_negative() { -im } else { im } })
}

/// Li_s(x) for real x <= 1; NaN for x > 1, where it is not real. Next to a zero of the function the error is absolute
/// (SPEC.md, Claims), so next to one a value can have no right digit. (The zeros at x = -1, even s < 0, are exact.)
pub fn polylog_real(s: f64, x: f64) -> f64 {
    if x > 1.0 { NAN } else { polylog(s, C64 { re: x, im: 0.0 }).re }
}

/// scipy.special's `zeta(x)`, `zeta(x, q)` and `zetac(x)` for real arguments.
pub mod scipy {
    use super::*;
    pub use super::zetac;

    /// `zeta(x)` or `zeta(x, q)`: with q, NaN for x < 1.
    pub fn zeta(x: f64, q: Option<f64>) -> f64 {
        let Some(q) = q else { return super::zeta(x) };
        if x == 1.0 {
            return INF;
        }
        if x.is_nan() || q.is_nan() || x < 1.0 {
            return NAN;
        }
        if q <= 0.0 && q == q.floor() {
            return INF;
        }
        hurwitz_zeta(x, q)
    }
}

/// MATLAB's `zeta(z)`, `hurwitzZeta(s, a)` and `polylog(n, x)` for real arguments.
pub mod matlab {
    use super::*;
    pub use super::{hurwitz_zeta, zeta};

    /// `polylog(n, x)`: on the cut the limit from below, as MATLAB's documentation says.
    ///
    /// The error is relative to the modulus, not to each part. For real x, as here, both parts were right to 0.51 ulp
    /// wherever they were measured, except next to zeros; but **for complex z, with [`super::polylog`], a part far
    /// smaller than the other can have no right digit and the wrong sign**: `polylog(90.5, 500i)` has the real part
    /// +2.2e-16 where -1.4e-22 is right.
    pub fn polylog(n: f64, x: f64) -> C64 {
        let v = super::polylog(n, C64 { re: x, im: -0.0 });
        if x > 1.0 || v.im.is_nan() { v } else { C64 { re: v.re, im: 0.0 } }
    }
}
