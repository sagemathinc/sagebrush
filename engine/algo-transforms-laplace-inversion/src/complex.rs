//! Complex doubles: the little that the methods need.

use std::ops::{Add, AddAssign, Div, Mul, Neg, Sub};

/// A complex number with double parts.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

/// `C64 { re, im }`.
pub const fn c64(re: f64, im: f64) -> C64 {
    C64 { re, im }
}

impl C64 {
    pub const ZERO: C64 = c64(0.0, 0.0);
    pub const ONE: C64 = c64(1.0, 0.0);
    pub const I: C64 = c64(0.0, 1.0);

    pub fn conj(self) -> C64 {
        c64(self.re, -self.im)
    }
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    pub fn scale(self, a: f64) -> C64 {
        c64(self.re * a, self.im * a)
    }
    /// The exponential. A real argument gives a real result, also on overflow.
    pub fn exp(self) -> C64 {
        let r = self.re.exp();
        if self.im == 0.0 {
            return c64(r, 0.0);
        }
        if r == 0.0 {
            return C64::ZERO;
        }
        let (s, c) = self.im.sin_cos();
        c64(r * c, r * s)
    }
    /// The principal square root.
    pub fn sqrt(self) -> C64 {
        let m = self.abs();
        if m == 0.0 {
            return C64::ZERO;
        }
        if m < f64::MIN_POSITIVE {
            // half of a subnormal number is rounded, half of the smallest one to 0
            return self.scale(2f64.powi(108)).sqrt().scale(2f64.powi(-54));
        }
        // halves first: re + |z| can overflow
        let a = (0.5 * self.re.abs() + 0.5 * m).sqrt();
        let b = 0.5 * self.im.abs() / a;
        let (x, y) = if self.re >= 0.0 { (a, b) } else { (b, a) };
        c64(x, if self.im.is_sign_negative() { -y } else { y })
    }
    /// The principal logarithm.
    pub fn ln(self) -> C64 {
        c64(self.abs().ln(), self.im.atan2(self.re))
    }
    pub fn recip(self) -> C64 {
        C64::ONE / self
    }
}

impl Add for C64 {
    type Output = C64;
    fn add(self, o: C64) -> C64 {
        c64(self.re + o.re, self.im + o.im)
    }
}
impl AddAssign for C64 {
    fn add_assign(&mut self, o: C64) {
        *self = *self + o;
    }
}
impl Sub for C64 {
    type Output = C64;
    fn sub(self, o: C64) -> C64 {
        c64(self.re - o.re, self.im - o.im)
    }
}
impl Neg for C64 {
    type Output = C64;
    fn neg(self) -> C64 {
        c64(-self.re, -self.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    fn mul(self, o: C64) -> C64 {
        c64(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Div for C64 {
    type Output = C64;
    /// Division by the larger part of the divisor first, so that |o|^2 is never formed.
    fn div(self, o: C64) -> C64 {
        if o.re.abs() >= o.im.abs() {
            let r = o.im / o.re;
            let d = o.re + o.im * r;
            c64((self.re + self.im * r) / d, (self.im - self.re * r) / d)
        } else {
            let r = o.re / o.im;
            let d = o.re * r + o.im;
            c64((self.re * r + self.im) / d, (self.im * r - self.re) / d)
        }
    }
}
impl From<f64> for C64 {
    fn from(x: f64) -> C64 {
        c64(x, 0.0)
    }
}
