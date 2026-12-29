//! The complex scalar. Copied from la.eig-dense, src/types.rs (its lines in PROVENANCE.md come along).

use crate::types::{exponent, ldexp};

/// A complex double, `re + i im`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const ONE: C64 = C64 { re: 1.0, im: 0.0 };
    #[inline]
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
    #[inline]
    pub fn conj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
    /// |re| + |im| (LAPACK's CABS1)
    #[inline]
    pub fn abs1(self) -> f64 {
        self.re.abs() + self.im.abs()
    }
    /// |z| without undue overflow
    #[inline]
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    #[inline]
    pub fn norm_sqr(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
    #[inline]
    pub fn scale(self, s: f64) -> C64 {
        C64 { re: self.re * s, im: self.im * s }
    }
    /// self / s for real s, by division (multiplying by 1/s overflows when s is subnormal)
    #[inline]
    pub fn unscale(self, s: f64) -> C64 {
        C64 { re: self.re / s, im: self.im / s }
    }
    /// self / |self| for self != 0, without overflow or underflow in |self| (scaled by a power of 2 first)
    pub fn unit(self) -> C64 {
        let m = self.re.abs().max(self.im.abs());
        if m == 0.0 || !m.is_finite() {
            return self.unscale(self.abs());
        }
        let e = exponent(m);
        let z = C64::new(ldexp(self.re, -e), ldexp(self.im, -e));
        z.unscale(z.abs())
    }
    #[inline]
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    /// self / d. Both operands are first scaled by powers of 2 so that their largest component lies in
    /// [1, 2); Smith's division of the scaled operands cannot overflow or underflow, and the quotient is
    /// scaled back once. So a quotient whose components are representable is returned as such over the whole
    /// range (plain Smith gives 0 for 1.2e308(1+i) / 1.2e308(1+i)): the error is a few ulps of |q|, plus an
    /// absolute 2^-1074 where a component is subnormal. Division by 0, and Inf or NaN operands, follow
    /// Smith's formula unscaled (IEEE results).
    pub fn div(self, d: C64) -> C64 {
        let dm = d.re.abs().max(d.im.abs());
        let am = self.re.abs().max(self.im.abs());
        if !(dm.is_finite() && am.is_finite()) || dm == 0.0 || am == 0.0 {
            return self.smith(d);
        }
        let (ed, ea) = (exponent(dm), exponent(am));
        let d1 = C64::new(ldexp(d.re, -ed), ldexp(d.im, -ed));
        let a1 = C64::new(ldexp(self.re, -ea), ldexp(self.im, -ea));
        let q = a1.smith(d1);
        C64::new(ldexp(q.re, ea - ed), ldexp(q.im, ea - ed))
    }
    #[inline]
    fn smith(self, d: C64) -> C64 {
        if d.re.abs() >= d.im.abs() {
            if d.re == 0.0 && d.im == 0.0 {
                return C64::new(self.re / 0.0, self.im / 0.0);
            }
            let r = d.im / d.re;
            let den = d.re + d.im * r;
            C64::new((self.re + self.im * r) / den, (self.im - self.re * r) / den)
        } else {
            let r = d.re / d.im;
            let den = d.re * r + d.im;
            C64::new((self.re * r + self.im) / den, (self.im * r - self.re) / den)
        }
    }
    /// principal square root; components near f64::MAX or subnormal are first scaled by an even power of 2,
    /// so |z| neither overflows nor loses its low bits
    pub fn sqrt(self) -> C64 {
        if self.re == 0.0 && self.im == 0.0 {
            return C64::ZERO;
        }
        let mx = self.re.abs().max(self.im.abs());
        if mx.is_finite() && (mx > f64::MAX * 0.125 || mx < 1e-300) {
            // sqrt(4^k z) = 2^k sqrt(z), exactly representable scalings
            let k = if mx > 1.0 { -2 } else { 300 };
            let s = C64::new(ldexp(self.re, 2 * k), ldexp(self.im, 2 * k)).sqrt_core();
            return C64::new(ldexp(s.re, -k), ldexp(s.im, -k));
        }
        self.sqrt_core()
    }
    fn sqrt_core(self) -> C64 {
        let m = self.abs();
        if self.re >= 0.0 {
            let t = (0.5 * (m + self.re)).sqrt();
            C64::new(t, self.im / (2.0 * t))
        } else {
            let t = (0.5 * (m - self.re)).sqrt();
            C64::new(self.im.abs() / (2.0 * t), if self.im < 0.0 { -t } else { t })
        }
    }
}

impl core::ops::Add for C64 {
    type Output = C64;
    #[inline]
    fn add(self, o: C64) -> C64 {
        C64::new(self.re + o.re, self.im + o.im)
    }
}
impl core::ops::Sub for C64 {
    type Output = C64;
    #[inline]
    fn sub(self, o: C64) -> C64 {
        C64::new(self.re - o.re, self.im - o.im)
    }
}
impl core::ops::Mul for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: C64) -> C64 {
        C64::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl core::ops::Neg for C64 {
    type Output = C64;
    #[inline]
    fn neg(self) -> C64 {
        C64::new(-self.re, -self.im)
    }
}
impl core::ops::AddAssign for C64 {
    #[inline]
    fn add_assign(&mut self, o: C64) {
        self.re += o.re;
        self.im += o.im;
    }
}
impl core::ops::SubAssign for C64 {
    #[inline]
    fn sub_assign(&mut self, o: C64) {
        self.re -= o.re;
        self.im -= o.im;
    }
}
