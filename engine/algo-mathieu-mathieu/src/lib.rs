//! Mathieu functions of integer order for real q: characteristic values, Fourier coefficients, the periodic functions ce_n and
//! se_n, and the radial (modified) functions of the first and second kind. See SPEC.md.
//!
//! [`Mathieu`] solves the eigenproblem once and then evaluates at many arguments. The module [`scipy`] has the calls of
//! `scipy.special` with their argument order and units.
mod angular;
mod bessel;
#[allow(dead_code)]
mod dd;
mod eigen;
mod elem;
mod ode;
mod radial;
#[rustfmt::skip]
mod tables;

use angular::{Angular, Place};
use dd::Dw;
use eigen::{solve, Class, Solved};
use elem::{dw, f, reduce, X};
use radial::Radial;

/// Asked now and then in long computations; true stops them with [`Error::Cancelled`]
pub type Cancel<'a> = &'a dyn Fn() -> bool;

/// The largest order, 2^26. With |q| <= [`MAX_Q`] every row of the matrix then has a frequency below 2^26.5, whose square is a double
pub const MAX_ORDER: u32 = 1 << 26;
/// The largest |q|, 2^49
pub const MAX_Q: f64 = (1u64 << 49) as f64;
/// The smallest |q| for the radial functions
pub const MIN_RADIAL_Q: f64 = 1e-250;
/// The largest number of Fourier coefficients, 2^25: the same bound on the frequencies of the rows
pub const MAX_COEFFICIENTS: usize = 1 << 25;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// An argument is NaN
    Nan,
    /// The order is above [`MAX_ORDER`], or 0 where the odd functions start at 1
    Order,
    /// |q| is above [`MAX_Q`]; for the radial functions also q = 0 or |q| below [`MIN_RADIAL_Q`]
    Parameter,
    /// z is infinite; for the radial functions sqrt|q| e^|z| is above 1e13
    Argument,
    /// More coefficients asked for than [`MAX_COEFFICIENTS`]
    Count,
    /// The caller's check said stop
    Cancelled,
    /// An internal check failed (the iteration, or the Wronskian of the two kinds). Not known to happen
    NoConvergence,
}
impl std::fmt::Display for Error {
    fn fmt(&self, o: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        o.write_str(match self {
            Error::Nan => "an argument is NaN",
            Error::Order => "the order is out of range",
            Error::Parameter => "the parameter q is out of range",
            Error::Argument => "the argument z is out of range",
            Error::Count => "too many coefficients",
            Error::Cancelled => "cancelled",
            Error::NoConvergence => "an internal check failed",
        })
    }
}
impl std::error::Error for Error {}

/// Even (a_n, ce_n, Mc_n, Ie_n, Ke_n) or odd (b_n, se_n, Ms_n, Io_n, Ko_n)
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Parity {
    Even,
    Odd,
}

/// A function and its derivative. A value beyond the doubles is an infinity with the right sign, one too small is 0 or subnormal
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pair {
    pub value: f64,
    pub derivative: f64,
}

/// Both radial functions at one argument
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Radials {
    /// q > 0: Mc^(1) or Ms^(1); q < 0: Ie or Io
    pub first: Pair,
    /// q > 0: Mc^(2) or Ms^(2); q < 0: Ke or Ko
    pub second: Pair,
}

fn never() -> bool {
    false
}
/// The question to `cancel` inside a loop over rows or orders, every 2^15th time (a few ms): short loops never ask
#[inline]
fn ask(k: usize, cancel: Cancel) -> Result<(), Error> {
    if k & 0x7fff == 0x7fff && cancel() { Err(Error::Cancelled) } else { Ok(()) }
}
fn check(parity: Parity, n: u32, q: f64) -> Result<(), Error> {
    if q.is_nan() {
        return Err(Error::Nan);
    }
    if n > MAX_ORDER || n == 0 && parity == Parity::Odd {
        return Err(Error::Order);
    }
    if q.abs() > MAX_Q {
        return Err(Error::Parameter);
    }
    Ok(())
}
/// The class and the row for |q| that belong to (parity, n, q): for q < 0 the odd orders exchange their parity (DLMF 28.2.26)
fn class(parity: Parity, n: u32, q: f64) -> (Class, usize) {
    let odd = n % 2 == 1;
    let even = (parity == Parity::Even) != (odd && q < 0.0);
    let c = match (even, odd) {
        (true, false) => Class::CosEven,
        (true, true) => Class::CosOdd,
        (false, true) => Class::SinOdd,
        (false, false) => Class::SinEven,
    };
    (c, (n as usize - c.off()) / 2)
}
fn pair(w: X, d: X) -> Pair {
    Pair { value: w.to_f64(), derivative: d.to_f64() }
}

/// a_n(q)
pub fn characteristic_a(n: u32, q: f64) -> Result<f64, Error> {
    characteristic_with_cancel(Parity::Even, n, q, &never)
}
/// b_n(q), n >= 1
pub fn characteristic_b(n: u32, q: f64) -> Result<f64, Error> {
    characteristic_with_cancel(Parity::Odd, n, q, &never)
}
/// a_n(q) or b_n(q)
pub fn characteristic_with_cancel(parity: Parity, n: u32, q: f64, cancel: Cancel) -> Result<f64, Error> {
    check(parity, n, q)?;
    if n == 0 && q.abs() < 1e-20 {
        return Ok(0.0 - q * (0.5 * q)); // (-q^2/2 (1 - 7 q^2/64 + ..), DLMF 28.6.1; rounded once)
    }
    let (c, m) = class(parity, n, q);
    Ok(solve(c, m, q.abs(), 0, cancel)?.lambda.hi)
}
/// [`Mathieu::coefficients`] without the preparation for the functions
pub fn coefficients_with_cancel(parity: Parity, n: u32, q: f64, count: Option<usize>, cancel: Cancel) -> Result<Vec<f64>, Error> {
    check(parity, n, q)?;
    let (c, m) = class(parity, n, q);
    coefficients(&solve(c, m, q.abs(), 0, cancel)?, q, count, cancel)
}

/// One pair (order, q), solved once
pub struct Mathieu {
    parity: Parity,
    n: u32,
    q: f64,
    ang: Angular,
}
impl Mathieu {
    pub fn new(parity: Parity, n: u32, q: f64) -> Result<Mathieu, Error> {
        Mathieu::with_cancel(parity, n, q, &never)
    }
    pub fn with_cancel(parity: Parity, n: u32, q: f64, cancel: Cancel) -> Result<Mathieu, Error> {
        check(parity, n, q)?;
        let (c, m) = class(parity, n, q);
        let ang = Angular::new(solve(c, m, q.abs(), 0, cancel)?, cancel)?;
        Ok(Mathieu { parity, n, q, ang })
    }
    /// a_n(q) or b_n(q)
    pub fn eigenvalue(&self) -> f64 {
        self.ang.solved().lambda.hi + 0.0 // (no -0)
    }
    /// The Fourier coefficients A_k or B_k, k = 0, 2, .. or 1, 3, .. or 2, 4, .. (DLMF 28.4.1-4): the first `count`, or, for
    /// None, those until the rest is below 2^-125 of the largest
    pub fn coefficients(&self, count: Option<usize>) -> Result<Vec<f64>, Error> {
        coefficients(self.ang.solved(), self.q, count, &never)
    }
    /// ce_n(z, q) or se_n(z, q) and its derivative; z in radians
    pub fn angular(&self, z: f64) -> Result<Pair, Error> {
        if z.is_nan() {
            return Err(Error::Nan);
        }
        if z.is_infinite() {
            return Err(Error::Argument);
        }
        let (k, r) = reduce(f(z));
        self.angular_at(k, r, &never)
    }
    /// The same at z degrees (exact at the multiples of 90); the derivative is that by z in radians
    pub fn angular_degrees(&self, z: f64) -> Result<Pair, Error> {
        self.angular_degrees_with_cancel(z, &never)
    }
    pub fn angular_degrees_with_cancel(&self, z: f64, cancel: Cancel) -> Result<Pair, Error> {
        if z.is_nan() {
            return Err(Error::Nan);
        }
        if z.is_infinite() {
            return Err(Error::Argument);
        }
        let v = z % 360.0; // (exact, and so is the difference: |v - 90 k| <= 45 has no more bits than v)
        let k = (v / 90.0).round();
        let r = dw(tables::PI_180).mul_f64(v - 90.0 * k);
        self.angular_at((k as i64).rem_euclid(4), r, cancel)
    }
    /// at z = k pi/2 + r, |r| <= pi/4, k in 0..4
    fn angular_at(&self, k: i64, r: Dw, cancel: Cancel) -> Result<Pair, Error> {
        let odd = self.n % 2 == 1;
        // w(z + pi) = (-1)^n w(z)
        let mut sv = if k >= 2 && odd { -1.0 } else { 1.0 };
        let mut sd = sv;
        let mut right = k % 2 == 1;
        if r.hi < 0.0 && !right || r.hi > 0.0 && right {
            // reflect at 0: even or odd by parity; at pi/2: the same times (-1)^n
            let even = (self.parity == Parity::Even) != (right && odd);
            if even { sd = -sd } else { sv = -sv }
        }
        let class = self.ang.solved().class;
        if self.q < 0.0 {
            // w(z, q) = (-1)^m v(pi/2 - z, -q), m = the row, v of the class for -q (DLMF 28.2.34-37)
            right = !right;
            if self.ang.solved().m % 2 == 1 {
                (sv, sd) = (-sv, -sd);
            }
            sd = -sd;
        }
        let r = r.abs();
        let (w, d) = self.ang.at(Place { r, right }, cancel)?;
        // a zero by symmetry is +0
        let zero = |b: bool| r.hi == 0.0 && b;
        let at_end = (class.is_cos() && class.off() == 1 || class == Class::SinEven) && right;
        let w = if zero(at_end || !class.is_cos() && !right) { X::ZERO } else { w.mulf(sv) };
        let d = if zero(!at_end && right || class.is_cos() && !right) { X::ZERO } else { d.mulf(sd) };
        Ok(pair(w, d))
    }
    /// The radial functions of this order and parity
    pub fn radial(&self) -> Result<RadialMathieu, Error> {
        RadialMathieu::new(self.parity, self.n, self.q)
    }
}
fn coefficients(s: &Solved, q: f64, count: Option<usize>, cancel: Cancel) -> Result<Vec<f64>, Error> {
    let n = count.unwrap_or(s.c.len());
    if n > MAX_COEFFICIENTS {
        return Err(Error::Count);
    }
    let more;
    let mut c = &s.c;
    if n > s.good {
        more = solve(s.class, s.m, s.t, n, cancel)?.c;
        c = &more;
    }
    // q < 0: (-1)^(m-k) (DLMF 28.4.17-20)
    let v = c.iter().take(n).enumerate();
    Ok(v.map(|(k, x)| if q < 0.0 && (k + s.m) % 2 == 1 { x.neg() } else { *x }.to_f64()).collect())
}

/// The radial functions of one (order, q)
pub struct RadialMathieu {
    rad: Radial,
}
impl RadialMathieu {
    pub fn new(parity: Parity, n: u32, q: f64) -> Result<RadialMathieu, Error> {
        RadialMathieu::with_cancel(parity, n, q, &never)
    }
    pub fn with_cancel(parity: Parity, n: u32, q: f64, cancel: Cancel) -> Result<RadialMathieu, Error> {
        check(parity, n, q)?;
        if q.abs() < MIN_RADIAL_Q {
            return Err(Error::Parameter);
        }
        let (c, m) = class(parity, n, q);
        let sol = solve(c, m, q.abs(), 0, cancel)?;
        Ok(RadialMathieu { rad: Radial::new(sol, q < 0.0, parity == Parity::Even, cancel)? })
    }
    /// a_n(q) or b_n(q)
    pub fn eigenvalue(&self) -> f64 {
        self.rad.solved().lambda.hi + 0.0
    }
    /// Both kinds with their derivatives at z
    pub fn at(&self, z: f64) -> Result<Radials, Error> {
        self.at_with_cancel(z, &never)
    }
    pub fn at_with_cancel(&self, z: f64, cancel: Cancel) -> Result<Radials, Error> {
        if z.is_nan() {
            return Err(Error::Nan);
        }
        let v = self.rad.at(z, cancel)?;
        Ok(Radials { first: pair(v[0], v[1]), second: pair(v[2], v[3]) })
    }
}

/// The calls of `scipy.special`, with its argument order; NaN where the crate has an error
pub mod scipy {
    use super::{Error, Mathieu, Pair, Parity, RadialMathieu};
    const NAN: Pair = Pair { value: f64::NAN, derivative: f64::NAN };
    fn order(m: f64) -> Option<u32> {
        (m >= 0.0 && m == m.trunc() && m <= super::MAX_ORDER as f64).then_some(m as u32)
    }
    /// a_m(q)
    pub fn mathieu_a(m: f64, q: f64) -> f64 {
        order(m).and_then(|n| super::characteristic_a(n, q).ok()).unwrap_or(f64::NAN)
    }
    /// b_m(q)
    pub fn mathieu_b(m: f64, q: f64) -> f64 {
        order(m).and_then(|n| super::characteristic_b(n, q).ok()).unwrap_or(f64::NAN)
    }
    /// ce_m(x degrees, q) and its derivative by the angle in radians
    pub fn mathieu_cem(m: f64, q: f64, x: f64) -> Pair {
        ang(Parity::Even, m, q, x)
    }
    /// se_m(x degrees, q) and its derivative by the angle in radians; (0, 0) for m = 0
    pub fn mathieu_sem(m: f64, q: f64, x: f64) -> Pair {
        if m == 0.0 {
            return if q.is_nan() || !x.is_finite() { NAN } else { Pair { value: 0.0, derivative: 0.0 } };
        }
        ang(Parity::Odd, m, q, x)
    }
    fn ang(p: Parity, m: f64, q: f64, x: f64) -> Pair {
        order(m).and_then(|n| Mathieu::new(p, n, q).and_then(|w| w.angular_degrees(x)).ok()).unwrap_or(NAN)
    }
    fn rad(p: Parity, m: f64, q: f64, x: f64, second: bool) -> Pair {
        if !(q > 0.0) {
            return NAN;
        }
        let v = order(m).and_then(|n| RadialMathieu::new(p, n, q).and_then(|w| w.at(x)).ok());
        v.map(|v| if second { v.second } else { v.first }).unwrap_or(NAN)
    }
    /// Mc^(1)_m(x, sqrt q) and its derivative
    pub fn mathieu_modcem1(m: f64, q: f64, x: f64) -> Pair {
        rad(Parity::Even, m, q, x, false)
    }
    /// Mc^(2)_m(x, sqrt q) and its derivative
    pub fn mathieu_modcem2(m: f64, q: f64, x: f64) -> Pair {
        rad(Parity::Even, m, q, x, true)
    }
    /// Ms^(1)_m(x, sqrt q) and its derivative
    pub fn mathieu_modsem1(m: f64, q: f64, x: f64) -> Pair {
        rad(Parity::Odd, m, q, x, false)
    }
    /// Ms^(2)_m(x, sqrt q) and its derivative
    pub fn mathieu_modsem2(m: f64, q: f64, x: f64) -> Pair {
        rad(Parity::Odd, m, q, x, true)
    }
    /// The coefficients A of ce_m, q >= 0
    pub fn mathieu_even_coef(m: f64, q: f64) -> Result<Vec<f64>, Error> {
        coef(Parity::Even, m, q)
    }
    /// The coefficients B of se_m, q >= 0
    pub fn mathieu_odd_coef(m: f64, q: f64) -> Result<Vec<f64>, Error> {
        coef(Parity::Odd, m, q)
    }
    fn coef(p: Parity, m: f64, q: f64) -> Result<Vec<f64>, Error> {
        let n = order(m).ok_or(Error::Order)?;
        if q < 0.0 {
            return Err(Error::Parameter);
        }
        Mathieu::new(p, n, q)?.coefficients(None)
    }
}

#[cfg(test)]
mod tests;
