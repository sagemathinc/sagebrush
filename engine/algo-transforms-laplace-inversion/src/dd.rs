//! Double-double arithmetic (about 31 digits) from error-free transformations
//! (Knuth's two-sum, Dekker's product), and complex numbers over it.

use crate::complex::C64;
use std::ops::{Add, Div, Mul, Neg, Sub};

/// An unevaluated sum of two doubles, |lo| <= ulp(hi)/2.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Dd {
    pub hi: f64,
    pub lo: f64,
}

// printed by check/gen_constants.py
pub const LN2: Dd = Dd { hi: 0.6931471805599453, lo: 2.3190468138462996e-17 };
pub const PI: Dd = Dd { hi: 3.141592653589793, lo: 1.2246467991473532e-16 };
pub const PI_2: Dd = Dd { hi: 1.5707963267948966, lo: 6.123233995736766e-17 };

/// Unit of the relative error of one operation, a little pessimistic.
pub const DD_EPS: f64 = 4.930380657631324e-32; // 2^-104

fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let v = s - a;
    (s, (a - (s - v)) + (b - v))
}
fn quick(a: f64, b: f64) -> Dd {
    let s = a + b;
    if !s.is_finite() {
        return Dd { hi: s, lo: 0.0 };
    }
    Dd { hi: s, lo: b - (s - a) }
}
fn split(a: f64) -> (f64, f64) {
    let t = 134217729.0 * a;
    let h = t - (t - a);
    (h, a - h)
}
fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    if !p.is_finite() {
        return (p, 0.0);
    }
    // the splitting of a factor above 1e290 would overflow: scale that factor (never both, p is finite) and the error back
    const DOWN: f64 = 1.0 / 18446744073709551616.0; // 2^-64
    if a.abs() > 1e290 {
        return (p, two_prod(a * DOWN, b).1 / DOWN);
    }
    if b.abs() > 1e290 {
        return (p, two_prod(a, b * DOWN).1 / DOWN);
    }
    let ((ah, al), (bh, bl)) = (split(a), split(b));
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

impl Dd {
    pub const ZERO: Dd = Dd { hi: 0.0, lo: 0.0 };
    pub const ONE: Dd = Dd { hi: 1.0, lo: 0.0 };

    pub const fn new(x: f64) -> Dd {
        Dd { hi: x, lo: 0.0 }
    }
    pub fn to_f64(self) -> f64 {
        self.hi + self.lo
    }
    pub fn abs(self) -> Dd {
        if self.hi < 0.0 || (self.hi == 0.0 && self.lo < 0.0) {
            -self
        } else {
            self
        }
    }
    pub fn is_finite(self) -> bool {
        self.hi.is_finite() && self.lo.is_finite()
    }
    /// The nearest double-double to an integer.
    pub fn from_i128(n: i128) -> Dd {
        let neg = n < 0;
        let mut m = n.unsigned_abs();
        let mut r = Dd::ZERO;
        let mut unit = 1.0;
        while m != 0 {
            r = r + Dd::new((m & 0xffff_ffff) as f64 * unit);
            unit *= 4294967296.0;
            m >>= 32;
        }
        if neg {
            -r
        } else {
            r
        }
    }
    pub fn sqrt(self) -> Dd {
        if self.hi <= 0.0 {
            return Dd::new(self.hi.sqrt());
        }
        let x = Dd::new(self.hi.sqrt());
        // one Newton step
        let half = Dd::new(0.5);
        (x + self / x) * half
    }
    fn times2(self, k: i32) -> Dd {
        // 2^k in two factors, so that neither overflows
        let a = 2f64.powi(k / 2);
        let b = 2f64.powi(k - k / 2);
        Dd { hi: self.hi * a * b, lo: self.lo * a * b }
    }
    pub fn exp(self) -> Dd {
        if !self.is_finite() || self.hi > 710.0 || self.hi < -745.0 {
            return Dd::new(self.hi.exp());
        }
        let k = (self.hi / LN2.hi).round();
        let r = (self - LN2 * Dd::new(k)).times2(-9);
        // e^r - 1 by Taylor, |r| < 7e-4
        let (mut term, mut s) = (r, r);
        for i in 2..11 {
            term = term * r / Dd::new(i as f64);
            s = s + term;
        }
        for _ in 0..9 {
            s = s + s + s * s;
        }
        (s + Dd::ONE).times2(k as i32)
    }
    /// (sin, cos). The absolute error grows like |x| 2^-104.
    pub fn sin_cos(self) -> (Dd, Dd) {
        if !self.is_finite() || self.hi.abs() > 1e15 {
            let (s, c) = self.hi.sin_cos();
            return (Dd::new(s), Dd::new(c));
        }
        let k = (self.hi / PI_2.hi).round();
        let r = self - PI_2 * Dd::new(k);
        let r2 = -(r * r);
        let (mut s, mut ts) = (r, r);
        let (mut c, mut tc) = (Dd::ONE, Dd::ONE);
        for i in 1..15 {
            let i = i as f64;
            tc = tc * r2 / Dd::new((2.0 * i - 1.0) * 2.0 * i);
            ts = ts * r2 / Dd::new(2.0 * i * (2.0 * i + 1.0));
            c = c + tc;
            s = s + ts;
        }
        match (k as i64).rem_euclid(4) {
            0 => (s, c),
            1 => (c, -s),
            2 => (-s, -c),
            _ => (-c, s),
        }
    }
}
impl From<f64> for Dd {
    fn from(x: f64) -> Dd {
        Dd::new(x)
    }
}
impl Add for Dd {
    type Output = Dd;
    fn add(self, o: Dd) -> Dd {
        let (s, e) = two_sum(self.hi, o.hi);
        if !s.is_finite() {
            return Dd::new(s);
        }
        let (t, f) = two_sum(self.lo, o.lo);
        let r = quick(s, e + t);
        quick(r.hi, r.lo + f)
    }
}
impl Neg for Dd {
    type Output = Dd;
    fn neg(self) -> Dd {
        Dd { hi: -self.hi, lo: -self.lo }
    }
}
impl Sub for Dd {
    type Output = Dd;
    fn sub(self, o: Dd) -> Dd {
        self + (-o)
    }
}
impl Mul for Dd {
    type Output = Dd;
    fn mul(self, o: Dd) -> Dd {
        let (p, e) = two_prod(self.hi, o.hi);
        if !p.is_finite() {
            return Dd::new(p);
        }
        quick(p, e + (self.hi * o.lo + self.lo * o.hi))
    }
}
impl Div for Dd {
    type Output = Dd;
    fn div(self, o: Dd) -> Dd {
        let q1 = self.hi / o.hi;
        if !q1.is_finite() || !o.hi.is_finite() {
            return Dd::new(q1);
        }
        let r = self - o * Dd::new(q1);
        let q2 = r.hi / o.hi;
        let r = r - o * Dd::new(q2);
        let q3 = r.hi / o.hi;
        quick(q1, q2) + Dd::new(q3)
    }
}

/// A complex double-double.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Cdd {
    pub re: Dd,
    pub im: Dd,
}

impl Cdd {
    pub const ZERO: Cdd = Cdd { re: Dd::ZERO, im: Dd::ZERO };
    pub const ONE: Cdd = Cdd { re: Dd::ONE, im: Dd::ZERO };

    pub fn to_c64(self) -> C64 {
        C64 { re: self.re.to_f64(), im: self.im.to_f64() }
    }
    pub fn abs(self) -> f64 {
        self.to_c64().abs()
    }
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    pub fn scale(self, a: Dd) -> Cdd {
        Cdd { re: self.re * a, im: self.im * a }
    }
    pub fn exp(self) -> Cdd {
        let r = self.re.exp();
        let (s, c) = self.im.sin_cos();
        Cdd { re: r * c, im: r * s }
    }
}
impl From<C64> for Cdd {
    fn from(z: C64) -> Cdd {
        Cdd { re: Dd::new(z.re), im: Dd::new(z.im) }
    }
}
impl Add for Cdd {
    type Output = Cdd;
    fn add(self, o: Cdd) -> Cdd {
        Cdd { re: self.re + o.re, im: self.im + o.im }
    }
}
impl Sub for Cdd {
    type Output = Cdd;
    fn sub(self, o: Cdd) -> Cdd {
        Cdd { re: self.re - o.re, im: self.im - o.im }
    }
}
impl Neg for Cdd {
    type Output = Cdd;
    fn neg(self) -> Cdd {
        Cdd { re: -self.re, im: -self.im }
    }
}
impl Mul for Cdd {
    type Output = Cdd;
    fn mul(self, o: Cdd) -> Cdd {
        Cdd { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
}
impl Div for Cdd {
    type Output = Cdd;
    fn div(self, o: Cdd) -> Cdd {
        if o.re.hi.abs() >= o.im.hi.abs() {
            let r = o.im / o.re;
            let d = o.re + o.im * r;
            Cdd { re: (self.re + self.im * r) / d, im: (self.im - self.re * r) / d }
        } else {
            let r = o.re / o.im;
            let d = o.re * r + o.im;
            Cdd { re: (self.re * r + self.im) / d, im: (self.im * r - self.re) / d }
        }
    }
}
