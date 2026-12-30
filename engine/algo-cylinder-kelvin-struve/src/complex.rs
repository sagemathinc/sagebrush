//! Complex numbers with double-double parts ([`C`]) and in doubles ([`F`]): the part of `src/complex.rs` of the pack
//! spf.bessel-complex that is needed here.
use crate::elem::*;
use crate::tables::TWO_PI_INV;

#[derive(Clone, Copy, Debug)]
pub struct C {
    pub re: D,
    pub im: D,
}
pub const fn c(re: D, im: D) -> C {
    C { re, im }
}
impl std::ops::Add for C {
    type Output = C;
    #[inline]
    fn add(self, o: C) -> C {
        c(self.re + o.re, self.im + o.im)
    }
}
impl std::ops::Sub for C {
    type Output = C;
    #[inline]
    fn sub(self, o: C) -> C {
        c(self.re - o.re, self.im - o.im)
    }
}
impl std::ops::Mul for C {
    type Output = C;
    #[inline]
    fn mul(self, o: C) -> C {
        c(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl C {
    pub const ZERO: C = c(D::ZERO, D::ZERO);
    pub const ONE: C = c(D::ONE, D::ZERO);
    /// Times a real number
    #[inline]
    pub fn by(self, o: D) -> C {
        c(self.re * o, self.im * o)
    }
    #[inline]
    pub fn byf(self, o: f64) -> C {
        c(self.re.mulf(o), self.im.mulf(o))
    }
    /// Times a power of two
    #[inline]
    pub fn scale(self, p: f64) -> C {
        c(self.re.scale(p), self.im.scale(p))
    }
    #[inline]
    pub fn plus(self, o: f64) -> C {
        c(self.re.addf(o), self.im)
    }
    /// 1/self, for a modulus in [2^-400, 2^400]
    pub fn recip(self) -> C {
        let n = (self.re.sqr() + self.im.sqr()).recip();
        c(self.re * n, -(self.im * n))
    }
    /// max(|re|, |im|)
    #[inline]
    pub fn top(self) -> f64 {
        self.re.0.abs().max(self.im.0.abs())
    }
    pub fn lead(self) -> F {
        F(self.re.0, self.im.0)
    }
}
/// i^v = (cos, sin)(v pi/2), |v| < 2^51: exact for an integer v
pub fn turn(v: D) -> C {
    let (q, f) = split_quarters(v);
    let (s, co) = sincos_quarter(q, f);
    c(co, s)
}
/// Radians to quarter turns
pub fn quarters(v: D) -> D {
    v * d(TWO_PI_INV)
}

/// A complex number in doubles
#[derive(Clone, Copy, Debug)]
pub struct F(pub f64, pub f64);
impl F {
    #[inline]
    pub fn mul(self, o: F) -> F {
        F(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
    #[inline]
    pub fn add(self, o: F) -> F {
        F(self.0 + o.0, self.1 + o.1)
    }
    #[inline]
    pub fn by(self, r: f64) -> F {
        F(self.0 * r, self.1 * r)
    }
    #[inline]
    pub fn top(self) -> f64 {
        self.0.abs().max(self.1.abs())
    }
    pub fn recip(self) -> F {
        let n = self.0 * self.0 + self.1 * self.1;
        F(self.0 / n, -self.1 / n)
    }
    pub fn dd(self) -> C {
        c(D(self.0, 0.0), D(self.1, 0.0))
    }
}
