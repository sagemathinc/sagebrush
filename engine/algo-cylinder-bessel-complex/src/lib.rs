//! Bessel functions J, Y, I, K, H1, H2 of real order and complex argument, and their scaled forms. See SPEC.md.
//!
//! [`j`], [`y`], [`i`], [`k`], [`h1`], [`h2`] and the same with `_scaled` return a [`Value`]: the complex number and how it
//! came about. The modules [`scipy`] and [`matlab`] have the names, argument orders and scalings of those systems.
mod complex;
#[allow(dead_code)]
mod dd;
#[allow(dead_code)]
mod elem;
mod kernel;
#[rustfmt::skip]
mod tables;

use complex::{c, power_of_i_sin_cos, Xy};
use elem::{d, D, X};
use kernel::{pair, power_of_i, At, Tagged};

/// re + i im
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
}
impl Complex {
    pub const fn new(re: f64, im: f64) -> Complex {
        Complex { re, im }
    }
    pub fn conj(self) -> Complex {
        Complex { re: self.re, im: -self.im }
    }
}
/// What a value is
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Within the stated error
    Ok,
    /// A part (or both) is finite but beyond the largest double: that part is an infinity of the right sign
    Overflow,
    /// No part overflows, and a part that is not 0 is returned as 0 or subnormal: it is below the normal doubles, or so far below the
    /// other part that it was lost (SPEC.md, "Claimed": its error is an absolute one)
    Underflow,
    /// z = 0 is a singularity: the limit of each part for z -> 0 along the positive real axis
    Pole,
    /// An infinite order or argument: NaN
    Infinite,
    /// A NaN argument: NaN
    Nan,
    /// |order| > 2^44: NaN
    NoPrecision,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value {
    pub value: Complex,
    pub status: Status,
}
fn nan(status: Status) -> Value {
    Value { value: Complex::new(f64::NAN, f64::NAN), status }
}
/// `exact`: a part that comes out as 0 is 0 by the definition of the function; otherwise it was lost
fn finish(v: Xy, conj: bool, exact: bool) -> Value {
    let (re, im) = (v.re.to_f64(), v.im.to_f64());
    if re.is_nan() || im.is_nan() {
        return nan(Status::NoPrecision);
    }
    let small = |x: f64, t: &X| (t.m.0 != 0.0 || !exact) && x.abs() < f64::MIN_POSITIVE;
    let status = if re.is_infinite() || im.is_infinite() {
        Status::Overflow
    } else if small(re, &v.re) || small(im, &v.im) {
        Status::Underflow
    } else {
        Status::Ok
    };
    // (an exact 0 is +0)
    let zero = |x: f64, t: &X| if t.m.0 == 0.0 { 0.0 } else { x };
    let (re, im) = (zero(re, &v.re), zero(im, &v.im));
    let im = if conj && v.im.m.0 != 0.0 { -im } else { im };
    Value { value: Complex::new(re, im), status }
}

#[derive(Clone, Copy, PartialEq)]
enum Fun {
    J,
    Y,
    H1,
    H2,
    I,
    K,
}
use Fun::*;

/// r c i^(a |nu| + b) times J (or H1), or its conjugate
struct Term {
    h: bool,
    conj: bool,
    r: D,
    a: i32,
    b: i32,
}

/// The value for z = 0
fn at_zero(f: Fun, nu: f64) -> Value {
    let a = nu.abs();
    let int = a == a.trunc();
    // 1/Gamma(1 - a) has this sign, a > 0 not an integer
    let sign = if a.floor() % 2.0 == 0.0 { 1.0 } else { -1.0 };
    // J_nu(0+), which is I_nu(0+) too
    let j = if a == 0.0 {
        1.0
    } else if nu > 0.0 || int {
        0.0
    } else {
        sign * f64::INFINITY
    };
    // Y_-a = sin(pi a) J_a + cos(pi a) Y_a
    let y = if nu >= 0.0 {
        f64::NEG_INFINITY
    } else {
        let cos = power_of_i(a, 2, 0).re.0;
        if cos == 0.0 { 0.0 } else { -cos.signum() * f64::INFINITY }
    };
    let (re, im) = match f {
        J | I => (j, 0.0),
        Y => (y, 0.0),
        H1 => (j, y),
        H2 => (j, 0.0 - y),
        K => (f64::INFINITY, 0.0),
    };
    let pole = re.is_infinite() || im.is_infinite();
    Value { value: Complex::new(re, im), status: if pole { Status::Pole } else { Status::Ok } }
}

fn eval(f: Fun, nu: f64, z: Complex, scaled: bool) -> Value {
    if nu.is_nan() || z.re.is_nan() || z.im.is_nan() {
        return nan(Status::Nan);
    }
    if nu.is_infinite() || z.re.is_infinite() || z.im.is_infinite() {
        return nan(Status::Infinite);
    }
    let a = nu.abs();
    if a > 17592186044416.0 {
        return nan(Status::NoPrecision); // (2^44)
    }
    if z.re == 0.0 && z.im == 0.0 {
        return at_zero(f, nu);
    }
    let neg = nu < 0.0;
    let one = D::ONE;
    // sin and cos of pi a, exact zeros and ones included
    let (sin, cos) = power_of_i_sin_cos(a);
    let mut t: Vec<Term> = Vec::with_capacity(4);
    // `flip`: the value wanted is the conjugate of the sum
    let (at, flip) = if f == I || f == K {
        // Z = i conj(z) for Im z >= 0 (arg z = pi on the cut), i z below: DLMF 10.27.6, 10.27.8 with -pi <= ph <= pi/2
        let flip = z.im > 0.0 || z.im == 0.0 && z.re < 0.0;
        let left = z.re < 0.0;
        let s = if !scaled { (0, 0) } else if f == I { (0, 1) } else if left { (1, 1) } else { (-1, -1) };
        if f == I {
            // I_-a = I_a + (2/pi) sin(pi a) K_a, and (2/pi) K_a = i^(a + 1) H1_a at the point of the right half-plane
            if !neg {
                t.push(Term { h: false, conj: left, r: one, a: -1, b: 0 });
            } else if !left {
                t.push(Term { h: false, conj: false, r: one, a: -1, b: 0 });
                t.push(Term { h: true, conj: false, r: sin, a: 1, b: 1 });
            } else {
                // (the conjugate of H2 = 2J - H1 there; 1 + 2 i sin(pi a) i^(2a) = i^(4a))
                t.push(Term { h: false, conj: true, r: one, a: 3, b: 0 });
                t.push(Term { h: true, conj: true, r: -sin, a: 1, b: 1 });
            }
        } else {
            let h = d(tables::PI_2);
            if left {
                t.push(Term { h: false, conj: true, r: h.scale(2.0), a: 1, b: 1 });
                t.push(Term { h: true, conj: true, r: -h, a: 1, b: 1 });
            } else {
                t.push(Term { h: true, conj: false, r: h, a: 1, b: 1 });
            }
        }
        (At { x: z.im.abs(), y: z.re.abs(), al: s.0, be: s.1 }, flip)
    } else {
        // below the real axis: the conjugate, with H1 and H2 exchanged (DLMF 10.11.9)
        let flip = z.im < 0.0;
        let g = if !flip { f } else if f == H1 { H2 } else if f == H2 { H1 } else { f };
        let s = if !scaled {
            (0, 0)
        } else {
            match g {
                H1 => (-1, -1),
                H2 => (1, 1),
                _ => (0, 1),
            }
        };
        // for the order -a: DLMF 10.4.6, and J_-a = i^(-2a) J_a + i sin(pi a) H1_a, Y_-a = i (J_-a - H1_-a)
        let e = if neg { 2 } else { 0 };
        match g {
            H1 => t.push(Term { h: true, conj: false, r: one, a: e, b: 0 }),
            H2 => {
                t.push(Term { h: false, conj: false, r: D(2.0, 0.0), a: -e, b: 0 });
                t.push(Term { h: true, conj: false, r: -one, a: -e, b: 0 });
            }
            J => {
                t.push(Term { h: false, conj: false, r: one, a: -e, b: 0 });
                if neg {
                    t.push(Term { h: true, conj: false, r: sin, a: 0, b: 1 });
                }
            }
            _ => {
                t.push(Term { h: false, conj: false, r: one, a: -e, b: 1 });
                t.push(Term { h: true, conj: false, r: if neg { -cos } else { -one }, a: 0, b: 1 });
            }
        }
        if z.re < 0.0 {
            // Z = e^(pi i) conj(V), V in the first quadrant: J(Z) = i^(2a) conj J(V), H1(Z) = -i^(-2a) conj H1(V) (10.11.1, 10.11.5)
            for k in t.iter_mut() {
                k.conj = true;
                if k.h {
                    k.r = -k.r;
                    k.a -= 2;
                } else {
                    k.a += 2;
                }
            }
        }
        (At { x: z.re.abs(), y: z.im.abs(), al: s.0, be: s.1 }, flip)
    };
    t.retain(|k| k.r.0 != 0.0);
    let (vj, vh) = pair(a, &at, t.iter().any(|k| !k.h), t.iter().any(|k| k.h));
    let mut s = Xy::ZERO;
    for k in &t {
        let v: Tagged = if k.h { vh } else { vj };
        let (v, tag) = if k.conj { (v.v.conj(), -v.tag) } else { (v.v, v.tag) };
        s = s.add(v.mul(power_of_i(a, k.a + tag, k.b)).mul(c(k.r, D::ZERO)));
    }
    if z.im == 0.0 && z.re > 0.0 && f != H1 && f != H2 {
        // real there by definition. (In the sum the imaginary parts cancel only to rounding, where 4 nu is an odd integer)
        s.im = elem::X::ZERO;
    }
    // parts are 0 only on the axes, and for e^(-+iz) H on the real axis only at the orders +-1/2 (sqrt(2/(pi z)) times a power of i)
    let wave = scaled && (f == H1 || f == H2);
    finish(s, flip, z.re == 0.0 || z.im == 0.0 && (!wave || a == 0.5))
}

macro_rules! functions {
    ($($(#[$m:meta])* $n:ident $f:ident $s:literal;)*) => { $( $(#[$m])* pub fn $n(nu: f64, z: Complex) -> Value { eval($f, nu, z, $s) } )* };
}
functions! {
    /// J_nu(z)
    j J false;
    /// Y_nu(z)
    y Y false;
    /// I_nu(z)
    i I false;
    /// K_nu(z)
    k K false;
    /// H1_nu(z) = J + iY
    h1 H1 false;
    /// H2_nu(z) = J - iY
    h2 H2 false;
    /// J_nu(z) e^(-|Im z|)
    j_scaled J true;
    /// Y_nu(z) e^(-|Im z|)
    y_scaled Y true;
    /// I_nu(z) e^(-|Re z|)
    i_scaled I true;
    /// K_nu(z) e^z
    k_scaled K true;
    /// H1_nu(z) e^(-iz)
    h1_scaled H1 true;
    /// H2_nu(z) e^(iz)
    h2_scaled H2 true;
}

/// The calls of `scipy.special` for complex z
pub mod scipy {
    use super::Complex;
    macro_rules! calls {
        ($($n:ident $f:ident;)*) => { $( pub fn $n(v: f64, z: Complex) -> Complex { super::$f(v, z).value } )* };
    }
    calls! {
        jv j; yv y; iv i; kv k; hankel1 h1; hankel2 h2;
        jve j_scaled; yve y_scaled; ive i_scaled; kve k_scaled; hankel1e h1_scaled; hankel2e h2_scaled;
    }
}
/// MATLAB's calls for complex Z; `scale` is their last argument, 0 or 1
pub mod matlab {
    use super::Complex;
    macro_rules! calls {
        ($($n:ident $f:ident $g:ident;)*) => { $( pub fn $n(nu: f64, z: Complex, scale: bool) -> Complex { if scale { super::$g(nu, z) } else { super::$f(nu, z) }.value } )* };
    }
    calls! { besselj j j_scaled; bessely y y_scaled; besseli i i_scaled; besselk k k_scaled; }
    /// `besselh(nu, K, Z, scale)`: the kind K is 1 or 2, None for another
    pub fn besselh(nu: f64, kind: i32, z: Complex, scale: bool) -> Option<Complex> {
        match (kind, scale) {
            (1, false) => Some(super::h1(nu, z).value),
            (1, true) => Some(super::h1_scaled(nu, z).value),
            (2, false) => Some(super::h2(nu, z).value),
            (2, true) => Some(super::h2_scaled(nu, z).value),
            _ => None,
        }
    }
}
