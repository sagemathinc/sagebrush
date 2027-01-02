//! The functions as each user's documentation has them; the differences that remain are listed in SPEC.md.
use crate::complex as c;
use crate::complex::C64;
use crate::real as re;

/// `scipy.special`: the real and the complex loop of each ufunc.
pub mod scipy {
    use super::*;
    pub fn exp1(x: f64) -> f64 {
        re::e1(x)
    }
    pub fn exp1_c(z: C64) -> C64 {
        let v = c::e1_c(z);
        // (SciPy's zero imaginary part of a real argument is +0)
        if z.im == 0.0 { C64::new(v.re, v.im + 0.0) } else { v }
    }
    pub fn expi(x: f64) -> f64 {
        re::ei(x)
    }
    pub fn expi_c(z: C64) -> C64 {
        c::ei_c(z)
    }
    /// NaN for n < 0 or x < 0.
    pub fn expn(n: i64, x: f64) -> f64 {
        if n < 0 { f64::NAN } else { c::en(n, x) }
    }
    /// n given as a float is truncated (SciPy warns then: the caller does).
    pub fn expn_f(n: f64, x: f64) -> f64 {
        if n.is_nan() || n.trunc() < 0.0 { f64::NAN } else { c::ep(n.trunc(), x) }
    }
    pub fn sici(x: f64) -> (f64, f64) {
        re::sici(x)
    }
    /// ci on the negative axis is the upper side's for either sign of a zero imaginary part from |x| = 0.8 on; for smaller |x| the
    /// sign chooses the side. ci(0) = -inf + nan i.
    pub fn sici_c(z: C64) -> (C64, C64) {
        fix(z, c::sici_c(up(z)))
    }
    pub fn shichi(x: f64) -> (f64, f64) {
        re::shichi(x)
    }
    pub fn shichi_c(z: C64) -> (C64, C64) {
        fix(z, c::shichi_c(up(z)))
    }
    fn up(z: C64) -> C64 {
        C64::new(z.re, if z.im == 0.0 { 0.0 } else { z.im })
    }
    fn fix(z: C64, (s, t): (C64, C64)) -> (C64, C64) {
        if z.re == 0.0 && z.im == 0.0 {
            (z, C64::new(f64::NEG_INFINITY, f64::NAN))
        } else if z.im == 0.0 && z.im.is_sign_negative() && z.re < 0.0 && z.re > -0.8 {
            (s, C64::new(t.re, -t.im))
        } else {
            (s, t)
        }
    }
}

/// MATLAB. A real argument is given with im = 0; the result is complex where MATLAB's is (im != 0). On a cut the value
/// is the upper side's: MATLAB has no use for the sign of a zero imaginary part there.
pub mod matlab {
    use super::*;
    fn up(z: C64) -> C64 {
        C64::new(z.re, if z.im == 0.0 { 0.0 } else { z.im })
    }
    fn plus(z: C64) -> C64 {
        C64::new(z.re, z.im + 0.0)
    }
    fn zero(z: C64) -> bool {
        z.re == 0.0 && z.im == 0.0
    }
    const POLE: C64 = C64::new(f64::NEG_INFINITY, 0.0);
    pub fn expint(z: C64) -> C64 {
        plus(c::e1_c(up(z)))
    }
    /// expint(n, x) for real n.
    pub fn expint_n(n: f64, z: C64) -> C64 {
        plus(c::ep_c(n, up(z)))
    }
    pub fn ei(z: C64) -> C64 {
        plus(c::ei_c(up(z)))
    }
    pub fn sinint(z: C64) -> C64 {
        plus(c::si_c(z))
    }
    /// sinint(z) - pi/2
    pub fn ssinint(z: C64) -> C64 {
        if z.im == 0.0 && !z.is_nan() {
            return C64::new(re::ssi(z.re), 0.0);
        }
        c::ssi_c(z)
    }
    pub fn cosint(z: C64) -> C64 {
        if zero(z) { POLE } else { plus(c::ci_c(up(z))) }
    }
    pub fn sinhint(z: C64) -> C64 {
        plus(c::shi_c(z))
    }
    pub fn coshint(z: C64) -> C64 {
        if zero(z) { POLE } else { plus(c::chi_c(up(z))) }
    }
    pub fn logint(z: C64) -> C64 {
        if zero(z) { C64::new(0.0, 0.0) } else { plus(c::li_c(up(z))) }
    }
}

/// The calls of the CRAN package `expint`, by its reference manual. Invalid arguments give NaN (R's caller warns).
pub mod r {
    use super::*;
    /// x != 0; for x < 0 the real part, -Ei(-x)
    pub fn expint_e1(x: f64, scale: bool) -> f64 {
        if x == 0.0 {
            return f64::NAN;
        }
        match (x < 0.0, scale) {
            (false, false) => re::e1(x),
            (false, true) => re::e1_scaled(x),
            (true, false) => -re::ei(-x),
            (true, true) => -re::ei_scaled(-x),
        }
    }
    /// any x; for x < 0 the real part
    pub fn expint_e2(x: f64, scale: bool) -> f64 {
        if x >= 0.0 || x.is_nan() {
            return if scale { c::en_scaled(2, x) } else { c::en(2, x) };
        }
        if x == f64::NEG_INFINITY {
            return if scale { 0.0 } else { x };
        }
        if scale { c::e2_neg_scaled(x) } else { c::ep_c(2.0, C64::new(x, 0.0)).re }
    }
    /// The order is truncated towards 0 and must be >= 0; x < 0 for orders 0, 1, 2 only; x = 0 for orders from 2 on.
    pub fn expint_en(x: f64, order: f64, scale: bool) -> f64 {
        let n = order.trunc();
        if x.is_nan() || n.is_nan() || n < 0.0 || n > 2.0 && x < 0.0 || n == 0.0 && x == 0.0 {
            return f64::NAN;
        }
        if n == 1.0 {
            expint_e1(x, scale)
        } else if n == 2.0 {
            expint_e2(x, scale)
        } else if x < 0.0 {
            if scale { 1.0 / x } else if x == f64::NEG_INFINITY { x } else { c::ep_c(0.0, C64::new(x, 0.0)).re }
        } else if scale {
            c::ep_scaled(n, x)
        } else {
            c::ep(n, x)
        }
    }
    /// Ei(x), x != 0; scaled: e^-x Ei(x), as the manual's Ei(x) = -E1(-x) with E1 scaled by e^(-x)
    pub fn expint_ei(x: f64, scale: bool) -> f64 {
        if x == 0.0 { f64::NAN } else if scale { re::ei_scaled(x) } else { re::ei(x) }
    }
}
