//! Functions of an angle in degrees, sinc, and Dirichlet's kernel.

use crate::elem::*;
use crate::tables::*;
use crate::turns::sin_half;

/// x = 90 q + d exactly, q mod 4 and |d| <= 45, for a finite x
fn quarter(x: f64) -> (u8, f64) {
    let r = x % 360.0;
    let q = (r / 90.0).round_ties_even();
    ((q as i32).rem_euclid(4) as u8, r - 90.0 * q)
}
/// Below this many degrees the sine is its argument, and pairs would run out of exponents
const SMALL: f64 = 1e-150;
/// sine and cosine of d degrees, |d| <= 45
fn sin_cos(d: f64) -> (f64, f64) {
    let a = d.abs();
    if a == 30.0 {
        return (0.5f64.copysign(d), ROOT3_HALF);
    }
    if a == 45.0 {
        return (ROOT_HALF.copysign(d), ROOT_HALF);
    }
    if a < SMALL {
        // sin t = t and cos t = 1; one rounding, also where the sine is subnormal
        return (DEG.0 * d, 1.0);
    }
    let (t, e) = times(DEG, d);
    // (the sign, for a sine that underflows)
    (sin_small(t, e).copysign(d), cos_small(t, e))
}
/// tangent and cotangent of d degrees, 0 < |d| <= 45
fn tan_cot(d: f64) -> (f64, f64) {
    let a = d.abs();
    if a == 45.0 {
        return (1f64.copysign(d), 1f64.copysign(d));
    }
    if a == 30.0 {
        return (ROOT_THIRD.copysign(d), ROOT3.copysign(d));
    }
    if a < SMALL {
        // (not 1/s: s may be subnormal)
        return (DEG.0 * d, 1.0 / DEG.0 / d);
    }
    let (s, c) = sin_cos(d);
    (s / c, c / s)
}
/// sin of x degrees for a finite x, None for an exact zero
pub(crate) fn sin_deg(x: f64) -> Option<f64> {
    let (q, d) = quarter(x);
    let (s, c) = sin_cos(d);
    if d == 0.0 && q % 2 == 0 { None } else { Some([s, c, -s, -c][q as usize]) }
}
/// cos of x degrees for a finite x, None for an exact zero
pub(crate) fn cos_deg(x: f64) -> Option<f64> {
    let (q, d) = quarter(x);
    let (s, c) = sin_cos(d);
    if d == 0.0 && q % 2 == 1 { None } else { Some([c, -s, -c, s][q as usize]) }
}
pub(crate) enum Tan {
    /// a multiple of 180 degrees
    Zero,
    /// an odd multiple of 90 degrees
    Pole,
    /// the tangent and its inverse
    Value(f64, f64),
}
pub(crate) fn tan_deg(x: f64) -> Tan {
    let (q, d) = quarter(x);
    if d == 0.0 {
        return if q % 2 == 0 { Tan::Zero } else { Tan::Pole };
    }
    let (t, c) = tan_cot(d);
    if q % 2 == 0 { Tan::Value(t, c) } else { Tan::Value(-c, -t) }
}

/// sin(pi x)/(pi x), 1 at 0 and exactly 0 at the other integers. NaN at the infinities.
pub fn sinc(x: f64) -> f64 {
    let x = x.abs();
    if !x.is_finite() {
        return NAN;
    }
    if x < 1e-9 {
        return 1.0;
    }
    let q = x.round_ties_even();
    let r = x - q;
    if r == 0.0 {
        return 0.0;
    }
    // sin(pi x) = (-1)^q sin(pi r), |r| <= 1/2; near 1/2 through the exact complement
    let a = r.abs();
    let s = if a <= 0.25 {
        let (t, e) = times(PI, a);
        sin_small(t, e)
    } else {
        let (t, e) = times(PI, 0.5 - a);
        cos_small(t, e)
    };
    let v = s / (PI.0 * x);
    if (r < 0.0) != (q % 2.0 != 0.0) { -v } else { v }
}
/// sin(n x/2)/(n sin(x/2)) for a finite x and an integer n >= 1
pub(crate) fn dirichlet(x: f64, n: f64) -> f64 {
    let x = x.abs();
    if n == 1.0 || x == 0.0 {
        return 1.0;
    }
    let t = 0.5 * n * x;
    if x < 1e-8 {
        // sin(x/2) = x/2 to 2^-55
        return if t < 1e-9 { 1.0 } else { sin_half(n, x) / t };
    }
    sin_half(n, x) / (n * sin_half(1.0, x))
}
