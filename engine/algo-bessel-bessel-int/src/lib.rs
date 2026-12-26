//! Bessel functions J, Y, I, K of real order and real argument, and the scaled I e^-|x|, K e^x. See SPEC.md.
//!
//! [`j`], [`y`], [`i`], [`k`], [`i_scaled`], [`k_scaled`] return a [`Value`]: the double and how it came about. The
//! modules [`scipy`], [`r`] and [`matlab`] wrap them with the argument order, the domain and the special values of
//! each system's calls.
#[allow(dead_code)]
mod dd;
mod elem;
mod kernel;
mod low;
#[rustfmt::skip]
mod tables;

use elem::{d, sincos_quarter, split_quarters, D, X};

/// What a value is
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Within the stated error, or the exact limit
    Ok,
    /// The true value is finite but beyond the largest double: +-infinity
    Overflow,
    /// The true value is not 0 but below the normal doubles: 0 or subnormal, with an absolute error of at most 2^-1074
    Underflow,
    /// The function has a pole here: the limit from the right, +-infinity
    Pole,
    /// Not real here (x < 0 with a non-integer order, or Y, K at x < 0), or no limit (an infinite order at an infinite
    /// argument, J or I at order -infinity): NaN
    Domain,
    /// A NaN argument: NaN
    Nan,
    /// Order and argument so large that the phase or the exponent has no correct digits in the arithmetic used: NaN
    /// (never for |order| < 2^44)
    NoPrecision,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value {
    pub value: f64,
    pub status: Status,
}
use Status::*;
fn val(value: f64, status: Status) -> Value {
    Value { value, status }
}
fn nan(s: Status) -> Value {
    val(f64::NAN, s)
}
fn finish(v: X, fine: bool) -> Value {
    if !fine || v.m.0.is_nan() {
        return nan(NoPrecision);
    }
    let r = v.to_f64();
    val(r, if r.is_infinite() { Overflow } else if r.abs() < f64::MIN_POSITIVE && v.m.0 != 0.0 { Underflow } else { Ok })
}
fn is_int(v: f64) -> bool {
    v == v.trunc()
}
fn is_odd(v: f64) -> bool {
    v % 2.0 != 0.0
}
/// (sin, cos) of pi a, exact zeros and ones included, a >= 0 finite
fn sincos_pi(a: f64) -> (D, D) {
    let (q, f) = split_quarters(D(a % 2.0 * 2.0, 0.0));
    sincos_quarter(q, f)
}
/// The same with an exponent for the sine: for tiny a it is pi a (1 - pi^2 a^2/6 + ..) and the cosine 1 - pi^2 a^2/2, so pi a and 1 to
/// 2^-590 below 2^-300, and products with the double a itself could leave the range where they are exact
fn turn_pi(a: f64) -> (X, D) {
    if a > 0.0 && a < elem::pow2(-300) {
        return (X::of(a, d(tables::PI)), D::ONE);
    }
    let (s, c) = sincos_pi(a);
    (X { m: s, e: 0 }, c)
}
/// The sign of 1/Gamma(1 - a), a > 0 not an integer: the sign of J_-a and I_-a at 0+
fn sign_at_zero(a: f64) -> f64 {
    if a.floor() % 2.0 == 0.0 { 1.0 } else { -1.0 }
}
fn odd_sign(v: Value, neg: bool) -> Value {
    if neg { val(-v.value, v.status) } else { v }
}

/// J_nu(x)
pub fn j(nu: f64, x: f64) -> Value {
    if nu.is_nan() || x.is_nan() {
        return nan(Nan);
    }
    if x.is_sign_negative() && x != 0.0 || x == 0.0 && x.is_sign_negative() && nu.is_finite() && is_int(nu) {
        if !(nu.is_finite() && is_int(nu)) {
            return nan(Domain);
        }
        return odd_sign(j(nu, -x), is_odd(nu));
    }
    let a = nu.abs();
    if a.is_infinite() {
        return if x.is_infinite() || nu < 0.0 { nan(Domain) } else { val(0.0, if x == 0.0 { Ok } else { Underflow }) };
    }
    if x.is_infinite() {
        return val(0.0, Ok);
    }
    let int = is_int(nu);
    let flip = nu < 0.0 && int && is_odd(nu);
    if x == 0.0 {
        return if a == 0.0 {
            val(1.0, Ok)
        } else if nu > 0.0 || int {
            odd_sign(val(0.0, Ok), flip)
        } else {
            val(f64::INFINITY * sign_at_zero(a), Pole)
        };
    }
    if a <= 1.0 && int {
        return odd_sign(val(low::j01(a == 1.0, x), Ok), flip).under(x);
    }
    let (v, _, f) = jy_real(nu, x, true, false);
    finish(v, f)
}
/// Y_nu(x)
pub fn y(nu: f64, x: f64) -> Value {
    if nu.is_nan() || x.is_nan() {
        return nan(Nan);
    }
    if x < 0.0 {
        return nan(Domain);
    }
    let a = nu.abs();
    if a.is_infinite() {
        return if x.is_infinite() || nu < 0.0 { nan(Domain) } else { val(f64::NEG_INFINITY, if x == 0.0 { Pole } else { Overflow }) };
    }
    if x.is_infinite() {
        return val(0.0, Ok);
    }
    let int = is_int(nu);
    let flip = nu < 0.0 && int && is_odd(nu);
    let c = if nu > 0.0 || int { D::ONE } else { sincos_pi(a).1 };
    if x == 0.0 {
        // (Y_-a = sin(pi a) J_a + cos(pi a) Y_a: with cos = 0 it is +-J_a, which vanishes)
        return if c.0 == 0.0 { val(0.0, Ok) } else { val(if (c.0 > 0.0) != flip { f64::NEG_INFINITY } else { f64::INFINITY }, Pole) };
    }
    if a <= 1.0 && int {
        return odd_sign(finish_f(low::y01(a == 1.0, x)), flip);
    }
    let (_, v, f) = jy_real(nu, x, false, true);
    finish(v, f)
}
/// J_nu and Y_nu, unrounded, for any finite order and 0 < x < infinity
fn jy_real(nu: f64, x: f64, want_j: bool, want_y: bool) -> (X, X, bool) {
    let a = nu.abs();
    if nu >= 0.0 {
        return kernel::jy(a, x, want_j, want_y);
    }
    if is_int(nu) {
        let (j, y, f) = kernel::jy(a, x, want_j, want_y);
        return if is_odd(nu) { (j.neg(), y.neg(), f) } else { (j, y, f) };
    }
    // from DLMF 10.2.3: J_-a = cos(pi a) J_a - sin(pi a) Y_a, Y_-a = sin(pi a) J_a + cos(pi a) Y_a
    let (j, y, f) = kernel::jy(a, x, true, true);
    let (s, c) = turn_pi(a);
    (j.mul(c).add(y.mulx(s.neg())), j.mulx(s).add(y.mul(c)), f)
}
/// I_nu, unrounded, for any finite order and 0 < x < infinity
fn i_real(nu: f64, x: f64, scaled: bool) -> (X, bool) {
    let a = nu.abs();
    let (v, f) = kernel::i(a, x, scaled);
    if nu >= 0.0 || is_int(nu) {
        return (v, f);
    }
    // DLMF 10.27.2: I_-a = I_a + (2/pi) sin(pi a) K_a
    let (w, g) = kernel::k(a, x, if scaled { -1.0 } else { 0.0 });
    (v.add(w.mulx(turn_pi(a).0.mul(d(tables::TWO_PI_INV)))), f && g)
}
fn finish_f(v: f64) -> Value {
    val(v, if v.is_infinite() { Overflow } else { Ok })
}
impl Value {
    /// (J_1(x) = x/2 may underflow)
    fn under(self, x: f64) -> Value {
        if self.value.abs() < f64::MIN_POSITIVE && x < 1.0 { val(self.value, Underflow) } else { self }
    }
}
fn i_any(nu: f64, x: f64, scaled: bool) -> Value {
    if nu.is_nan() || x.is_nan() {
        return nan(Nan);
    }
    if x < 0.0 || x == 0.0 && x.is_sign_negative() && nu.is_finite() && is_int(nu) {
        if !(nu.is_finite() && is_int(nu)) {
            return nan(Domain);
        }
        return odd_sign(i_any(nu, -x, scaled), is_odd(nu));
    }
    let a = nu.abs();
    if a.is_infinite() {
        return if x.is_infinite() || nu < 0.0 { nan(Domain) } else { val(0.0, if x == 0.0 { Ok } else { Underflow }) };
    }
    if x.is_infinite() {
        return val(if scaled { 0.0 } else { f64::INFINITY }, Ok);
    }
    let int = is_int(nu);
    if x == 0.0 {
        return if a == 0.0 {
            val(1.0, Ok)
        } else if nu > 0.0 || int {
            val(0.0, Ok)
        } else {
            val(f64::INFINITY * sign_at_zero(a), Pole)
        };
    }
    if a <= 1.0 && int {
        return finish_f(low::i01(a == 1.0, x, scaled)).under(x);
    }
    let (v, f) = i_real(nu, x, scaled);
    finish(v, f)
}
/// I_nu(x)
pub fn i(nu: f64, x: f64) -> Value {
    i_any(nu, x, false)
}
/// I_nu(x) e^-|x|
pub fn i_scaled(nu: f64, x: f64) -> Value {
    i_any(nu, x, true)
}
fn k_any(nu: f64, x: f64, scaled: bool) -> Value {
    if nu.is_nan() || x.is_nan() {
        return nan(Nan);
    }
    if x < 0.0 {
        return nan(Domain);
    }
    let a = nu.abs();
    if x.is_infinite() {
        return if a.is_infinite() { nan(Domain) } else { val(0.0, Ok) };
    }
    if x == 0.0 {
        return val(f64::INFINITY, Pole);
    }
    if a.is_infinite() {
        return val(f64::INFINITY, Overflow);
    }
    if a <= 1.0 && is_int(a) {
        let v = low::k01(a == 1.0, x, scaled);
        return if v.abs() < f64::MIN_POSITIVE { val(v, Underflow) } else { finish_f(v) };
    }
    let (v, f) = kernel::k(a, x, if scaled { 1.0 } else { 0.0 });
    finish(v, f)
}
/// K_nu(x)
pub fn k(nu: f64, x: f64) -> Value {
    k_any(nu, x, false)
}
/// K_nu(x) e^x
pub fn k_scaled(nu: f64, x: f64) -> Value {
    k_any(nu, x, true)
}

/// `scipy.special`: the order first; NaN at an infinite argument where SciPy has it (all but K and the four scaled
/// functions of fixed order). The other differences from SciPy are in SPEC.md.
pub mod scipy {
    macro_rules! two {
        ($($(#[$m:meta])* $n:ident $f:ident $inf:expr;)*) => { $( $(#[$m])* pub fn $n(v: f64, x: f64) -> f64 { if $inf && x.is_infinite() { f64::NAN } else { crate::$f(v, x).value } } )* };
    }
    macro_rules! one {
        ($($n:ident $f:ident $v:literal $inf:expr;)*) => { $( pub fn $n(x: f64) -> f64 { if $inf && x.is_infinite() { f64::NAN } else { crate::$f($v, x).value } } )* };
    }
    two! {
        jv j true;
        /// The same function as `jv`
        jn j true;
        yv y true;
        iv i true;
        kv k false;
        /// jv e^-|Im x| = jv
        jve j true;
        /// yv e^-|Im x| = yv
        yve y true;
        ive i_scaled true;
        kve k_scaled true;
    }
    one! {
        j0 j 0.0 true; j1 j 1.0 true; y0 y 0.0 true; y1 y 1.0 true;
        i0 i 0.0 true; i1 i 1.0 true; k0 k 0.0 false; k1 k 1.0 false;
        i0e i_scaled 0.0 false; i1e i_scaled 1.0 false; k0e k_scaled 0.0 false; k1e k_scaled 1.0 false;
    }
    /// An order as a double, or NaN if it is none (beyond 2^53): the nearest double would be another order, often of other parity
    fn order(n: i64) -> f64 {
        let v = n as f64;
        if v as i128 == n as i128 { v } else { f64::NAN }
    }
    /// Integer orders; NaN for one that is no double (|n| > 2^53)
    pub fn yn(n: i64, x: f64) -> f64 {
        yv(order(n), x)
    }
    /// Integer orders; NaN for one that is no double (|n| > 2^53)
    pub fn kn(n: i64, x: f64) -> f64 {
        kv(order(n), x)
    }
}

/// R's `besselJ(x, nu)` and so on: the argument first, NaN for every x < 0 and for an infinite order
pub mod r {
    fn go(x: f64, nu: f64, f: fn(f64, f64) -> crate::Value) -> f64 {
        if x < 0.0 || nu.is_infinite() { f64::NAN } else { f(nu, x).value }
    }
    pub fn bessel_j(x: f64, nu: f64) -> f64 {
        go(x, nu, crate::j)
    }
    pub fn bessel_y(x: f64, nu: f64) -> f64 {
        go(x, nu, crate::y)
    }
    /// times e^-x if `expon_scaled`
    pub fn bessel_i(x: f64, nu: f64, expon_scaled: bool) -> f64 {
        go(x, nu, if expon_scaled { crate::i_scaled } else { crate::i })
    }
    /// times e^x if `expon_scaled`
    pub fn bessel_k(x: f64, nu: f64, expon_scaled: bool) -> f64 {
        go(x, nu, if expon_scaled { crate::k_scaled } else { crate::k })
    }
}

/// MATLAB's `besselj(nu, Z, scale)` and so on for real Z: complex for Z < 0, on the branch arg Z = pi
pub mod matlab {
    use super::*;
    #[derive(Clone, Copy, Debug, PartialEq)]
    pub struct Complex {
        pub re: f64,
        pub im: f64,
    }
    fn re(v: Value) -> Complex {
        Complex { re: v.value, im: 0.0 }
    }
    const NAN: Complex = Complex { re: f64::NAN, im: f64::NAN };
    /// The two parts, each rounded once (NaN where there are no digits). A part that is exactly 0 (cos or sin of pi nu is) is +0;
    /// one that underflows keeps its sign
    fn two(re: X, im: X, fine: bool) -> Complex {
        Complex { re: part(re, fine), im: part(im, fine) }
    }
    fn part(v: X, fine: bool) -> f64 {
        if v.m.0 == 0.0 && fine { 0.0 } else { finish(v, fine).value }
    }
    /// (sin, cos) of pi nu
    fn turn(nu: f64) -> (X, D) {
        let (s, c) = turn_pi(nu.abs());
        (if nu < 0.0 { s.neg() } else { s }, c)
    }
    /// Z < 0 and an order that is not an integer
    fn off_axis(nu: f64, z: f64) -> bool {
        z < 0.0 && !(nu.is_finite() && is_int(nu))
    }
    /// J (the scale e^-|Im Z| is 1 for real Z, so `scale` changes nothing)
    pub fn besselj(nu: f64, z: f64, _scale: bool) -> Complex {
        if !off_axis(nu, z) {
            return re(j(nu, z));
        }
        if !nu.is_finite() {
            return NAN;
        }
        if z.is_infinite() {
            return Complex { re: 0.0, im: 0.0 };
        }
        // DLMF 10.11.1: e^(i pi nu) J_nu(-z)
        let (v, _, f) = jy_real(nu, -z, true, false);
        let (s, c) = turn(nu);
        two(v.mul(c), v.mulx(s), f)
    }
    /// I, times e^-|Z| if `scale`
    pub fn besseli(nu: f64, z: f64, scale: bool) -> Complex {
        if !off_axis(nu, z) {
            return re(if scale { i_scaled(nu, z) } else { i(nu, z) });
        }
        if !nu.is_finite() {
            return NAN;
        }
        // DLMF 10.34.1: e^(i pi nu) I_nu(-z)
        let (s, c) = turn(nu);
        if z.is_infinite() {
            let far = |t: D| if t.0 == 0.0 { 0.0 } else { t.0 * if scale { 0.0 } else { f64::INFINITY } };
            return Complex { re: far(c), im: far(s.m) };
        }
        let (v, f) = i_real(nu, -z, scale);
        two(v.mul(c), v.mulx(s), f)
    }
    /// Y (`scale` changes nothing for real Z)
    pub fn bessely(nu: f64, z: f64, _scale: bool) -> Complex {
        if !(z < 0.0) {
            return re(y(nu, z));
        }
        if !nu.is_finite() {
            return NAN;
        }
        if z.is_infinite() {
            return Complex { re: 0.0, im: 0.0 };
        }
        let (a, x) = (nu.abs(), -z);
        let (j, y, f) = kernel::jy(a, x, true, true);
        let (s, c) = turn_pi(a);
        if nu >= 0.0 {
            // DLMF 10.11.2, m = 1: e^(-i pi nu) Y_nu(x) + 2 i cos(pi nu) J_nu(x)
            two(y.mul(c), j.mul(c.scale(2.0)).add(y.mulx(s.neg())), f)
        } else {
            // the same at nu = -a, in J_a and Y_a (jy_real): the real part is cos(pi a) Y_a + sin(pi a) J_a turned by e^(i pi a),
            // the imaginary part (1 + cos^2) J_a - sin cos Y_a. Combined before rounding, so that no infinities meet
            let r = j.mulx(s).add(y.mul(c));
            two(r.mul(c), j.mul((c * c).addf(1.0)).add(y.mulx(s.mul(c).neg())), f)
        }
    }
    /// K, times e^Z if `scale`
    pub fn besselk(nu: f64, z: f64, scale: bool) -> Complex {
        if !(z < 0.0) {
            return re(if scale { k_scaled(nu, z) } else { k(nu, z) });
        }
        if !nu.is_finite() {
            return NAN;
        }
        if z.is_infinite() {
            // (cos(pi nu) K and -pi I)
            let c = turn(nu).1.0;
            return Complex { re: if c == 0.0 { 0.0 } else { c * 0.0 }, im: if scale { -0.0 } else { f64::NEG_INFINITY } };
        }
        // DLMF 10.34.2, m = 1: e^(-i pi a) K_a(x) - i pi I_a(x), and K is even in the order: a = |nu|.
        // e^Z = e^-x is the scale of I; K takes it directly
        let (a, x) = (nu.abs(), -z);
        let (s, c) = turn_pi(a);
        let (k, f) = kernel::k(a, x, if scale { -1.0 } else { 0.0 });
        let (i, g) = kernel::i(a, x, scale);
        // (a part doesn't need the digits of K where K is multiplied by an exact 0)
        Complex { re: part(k.mul(c), f || c.0 == 0.0), im: part(k.mulx(s.neg()).add(i.mul(-d(tables::PI))), g && (f || s.m.0 == 0.0)) }
    }
}

#[cfg(test)]
mod tests;
