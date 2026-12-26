//! Kelvin functions of order 0 with their derivatives and zeros, Struve functions H_nu and L_nu of real order, and the integrals of H_0
//! and L_0 that `scipy.special` has, for real arguments. See SPEC.md.
mod complex;
#[allow(dead_code)]
mod dd;
#[allow(dead_code)]
mod elem;
mod kelvin;
mod struve;
#[rustfmt::skip]
mod tables;
mod wide;

use elem::X;
use std::f64::consts::{FRAC_2_PI, FRAC_PI_2, FRAC_PI_4, PI};

/// What a value is
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Within the stated error
    Ok,
    /// Finite but beyond the largest double: an infinity of the right sign
    Overflow,
    /// Not 0, but 0 or subnormal as a double; a 0 has the sign of the true value (but ker, kei, ker', kei' beyond x = 2^40 are always +0)
    Underflow,
    /// The limit at a singularity, x -> 0 from above
    Pole,
    /// The limit at an infinite argument
    Limit,
    /// NaN: a NaN argument, or an argument where the function is not real, or an infinite one without a limit, or an infinite order
    Undefined,
    /// NaN: outside the range of this pack, |nu| <= 2^30, and |x| <= 2^40 for ber, bei, ber', bei'
    OutOfRange,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value {
    pub value: f64,
    pub status: Status,
}
const fn v(value: f64, status: Status) -> Value {
    Value { value, status }
}
const UNDEFINED: Value = v(f64::NAN, Status::Undefined);
const OUT_OF_RANGE: Value = v(f64::NAN, Status::OutOfRange);
const MAX_ORDER: f64 = 1073741824.0; // 2^30
const MAX_KELVIN: f64 = 1099511627776.0; // 2^40

fn finish(x: X) -> Value {
    let y = x.to_f64();
    let status = if y.is_nan() {
        return OUT_OF_RANGE;
    } else if y.is_infinite() {
        Status::Overflow
    } else if x.m.0 != 0.0 && y.abs() < f64::MIN_POSITIVE {
        Status::Underflow
    } else {
        Status::Ok
    };
    v(y, status)
}
fn finish_opt(x: Option<X>) -> Value {
    x.map_or(OUT_OF_RANGE, finish)
}
impl Value {
    fn negated_if(self, c: bool) -> Value {
        if c { v(-self.value, self.status) } else { self }
    }
}

/// The eight Kelvin functions of order 0 at one point
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Kelvin {
    pub ber: Value,
    pub bei: Value,
    pub ker: Value,
    pub kei: Value,
    pub berp: Value,
    pub beip: Value,
    pub kerp: Value,
    pub keip: Value,
}

/// All eight together, at the cost of one
pub fn kelvin(x: f64) -> Kelvin {
    use Status::*;
    let a = x.abs();
    let mut k = if x.is_nan() {
        [UNDEFINED; 8]
    } else if a == 0.0 {
        let inf = f64::INFINITY;
        [v(1.0, Ok), v(0.0, Ok), v(inf, Pole), v(-FRAC_PI_4, Ok), v(0.0, Ok), v(0.0, Ok), v(-inf, Pole), v(0.0, Ok)]
    } else if a.is_infinite() {
        let (n, z) = (UNDEFINED, v(0.0, Limit));
        [n, n, z, z, n, n, z, z]
    } else if a > MAX_KELVIN {
        // (e^(-x/sqrt 2): far below the doubles)
        let (n, z) = (OUT_OF_RANGE, v(0.0, Underflow));
        [n, n, z, z, n, n, z, z]
    } else {
        kelvin::all(a).map(finish)
    };
    if x < 0.0 {
        // ber, bei are even; ker, kei are not real there
        for i in [2, 3, 6, 7] {
            k[i] = UNDEFINED;
        }
        k[4] = k[4].negated_if(true);
        k[5] = k[5].negated_if(true);
    }
    Kelvin { ber: k[0], bei: k[1], ker: k[2], kei: k[3], berp: k[4], beip: k[5], kerp: k[6], keip: k[7] }
}
macro_rules! parts {
    ($($(#[$m:meta])* $n:ident;)*) => { $( $(#[$m])* pub fn $n(x: f64) -> Value { kelvin(x).$n } )* };
}
parts! {
    /// ber x
    ber;
    /// bei x
    bei;
    /// ker x
    ker;
    /// kei x
    kei;
    /// d/dx ber x
    berp;
    /// d/dx bei x
    beip;
    /// d/dx ker x
    kerp;
    /// d/dx kei x
    keip;
}

/// One of the eight Kelvin functions
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Which {
    Ber,
    Bei,
    Ker,
    Kei,
    Berp,
    Beip,
    Kerp,
    Keip,
}
/// The order in which `scipy.special.kelvin_zeros` returns them
pub const ALL: [Which; 8] = [Which::Ber, Which::Bei, Which::Ker, Which::Kei, Which::Berp, Which::Beip, Which::Kerp, Which::Keip];
/// The largest number of a zero
pub const MAX_ZERO: u64 = 1 << 36;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ZeroError {
    /// 0 zeros, or the zero number 0, was asked for
    NotPositive,
    /// A number beyond [`MAX_ZERO`]
    TooMany,
    /// The memory for the list is not there
    NoMemory,
    /// The callback asked to stop
    Stopped,
}
/// The m-th positive zero, m >= 1; that of ber', bei, bei' at 0 is not counted
pub fn zero(f: Which, m: u64) -> Result<f64, ZeroError> {
    match m {
        0 => Err(ZeroError::NotPositive),
        1..=MAX_ZERO => Ok(kelvin::zero(f as usize, m)),
        _ => Err(ZeroError::TooMany),
    }
}
/// The first nt positive zeros. `stop` is asked before every 64th
pub fn zeros(f: Which, nt: u64, stop: &mut dyn FnMut() -> bool) -> Result<Vec<f64>, ZeroError> {
    if nt == 0 {
        return Err(ZeroError::NotPositive);
    }
    if nt > MAX_ZERO {
        return Err(ZeroError::TooMany);
    }
    let mut o = Vec::new();
    // (more than an address space may hold, on 32 bits)
    let n = usize::try_from(nt).map_err(|_| ZeroError::NoMemory)?;
    o.try_reserve_exact(n).map_err(|_| ZeroError::NoMemory)?;
    for m in 1..=nt {
        if m % 64 == 1 && stop() {
            return Err(ZeroError::Stopped);
        }
        o.push(kelvin::zero(f as usize, m));
    }
    Ok(o)
}
/// The first nt zeros of all eight, in the order [`ALL`]
pub fn kelvin_zeros(nt: u64, stop: &mut dyn FnMut() -> bool) -> Result<[Vec<f64>; 8], ZeroError> {
    let mut o: [Vec<f64>; 8] = Default::default();
    for (o, f) in o.iter_mut().zip(ALL) {
        *o = zeros(f, nt, stop)?;
    }
    Ok(o)
}

/// What H and L have in common: the special arguments, and the sign for x < 0
fn order(nu: f64, x: f64, f: fn(f64, f64) -> Option<X>, at_infinity: f64) -> Value {
    if nu.is_nan() || x.is_nan() || nu.is_infinite() {
        return UNDEFINED;
    }
    // (x/2)^(nu + 1) is real for x < 0 if nu is an integer
    if x < 0.0 && nu != nu.trunc() {
        return UNDEFINED;
    }
    let flip = x < 0.0 && nu % 2.0 == 0.0;
    if x == 0.0 {
        return at_zero(nu);
    }
    if x.is_infinite() {
        return v(at_infinity, Status::Limit).negated_if(flip);
    }
    // (the limits above hold for every order)
    if nu.abs() > MAX_ORDER {
        return OUT_OF_RANGE;
    }
    finish_opt(f(nu, x.abs())).negated_if(flip)
}
/// The limit for x -> 0+ of (x/2)^(nu + 1)/(Gamma(3/2) Gamma(nu + 3/2)); for nu = -3/2, -5/2, .. it is that of J or I of the order -nu
fn at_zero(nu: f64) -> Value {
    // (nu + 3/2 itself would be rounded for a large order)
    let (whole, part) = (nu.floor(), nu - nu.floor());
    if nu > -1.0 || part == 0.5 {
        v(0.0, Status::Ok)
    } else if nu == -1.0 {
        v(FRAC_2_PI, Status::Ok)
    } else {
        // the sign of Gamma(nu + 3/2): the floor of its argument is whole + 1 or whole + 2
        let neg = (whole % 2.0 != 0.0) == (part > 0.5);
        v(if neg { -f64::INFINITY } else { f64::INFINITY }, Status::Pole)
    }
}
/// H_v(x)
pub fn struve(v: f64, x: f64) -> Value {
    // H_v - Y_v ~ (x/2)^(v - 1)/(sqrt(pi) Gamma(v + 1/2)), and Y_v -> 0
    let lim = if v > 1.0 {
        f64::INFINITY
    } else if v == 1.0 {
        FRAC_2_PI
    } else {
        0.0
    };
    order(v, x, struve::h, lim)
}
/// L_v(x)
pub fn modstruve(v: f64, x: f64) -> Value {
    order(v, x, struve::l, f64::INFINITY)
}

/// int_0^x H_0(t) dt, an even function
pub fn itstruve0(x: f64) -> Value {
    let a = x.abs();
    if x.is_nan() {
        UNDEFINED
    } else if a == 0.0 {
        v(0.0, Status::Ok)
    } else if a.is_infinite() {
        v(a, Status::Limit)
    } else {
        finish_opt(struve::int_h0(a))
    }
}
/// int_x^oo H_0(t)/t dt; for x < 0 it is pi - it2struve0(-x)
pub fn it2struve0(x: f64) -> Value {
    if x.is_nan() {
        UNDEFINED
    } else if x == 0.0 {
        v(FRAC_PI_2, Status::Ok)
    } else if x.is_infinite() {
        v(if x > 0.0 { 0.0 } else { PI }, Status::Limit)
    } else {
        let y = struve::int_h0_over_t(x.abs());
        finish_opt(if x < 0.0 { y.map(|y| y.neg().add(X::new(elem::d(tables::PI), 0))) } else { y })
    }
}
/// int_0^x L_0(t) dt, an even function
pub fn itmodstruve0(x: f64) -> Value {
    let a = x.abs();
    if x.is_nan() {
        UNDEFINED
    } else if a == 0.0 {
        v(0.0, Status::Ok)
    } else if a.is_infinite() {
        v(a, Status::Limit)
    } else if a > 720.0 {
        // (L_0 >= 0, and the value at 720 is beyond the doubles already)
        v(f64::INFINITY, Status::Overflow)
    } else {
        finish_opt(struve::int_l0(a))
    }
}
