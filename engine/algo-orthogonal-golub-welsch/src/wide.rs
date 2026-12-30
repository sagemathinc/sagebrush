//! Floating-point numbers with 384 bits, on integers: only for the recurrence at a prescribed node (SPEC.md, 3.3) and for the
//! recurrence coefficients of the named weights. Schoolbook algorithms; results are cut off, not rounded.

use crate::dd::Dw;
use crate::elem::{frexp, ldexp};

const K: usize = 6;
/// bound for the relative error of one operation (for sums: relative to the larger operand), with room to spare
pub(crate) const EPS: f64 = 4.060706939705039e-115; // 2^-380

/// (-1)^neg m 2^(e - 384), m = sum of m[i] 2^(64 i), the top bit set; or zero: all m[i] = 0
#[derive(Clone, Copy, Debug)]
pub(crate) struct Wide {
    neg: bool,
    e: i64,
    m: [u64; K],
}

impl Wide {
    pub(crate) const ZERO: Wide = Wide { neg: false, e: 0, m: [0; K] };

    pub(crate) fn new(x: f64) -> Wide {
        if x == 0.0 {
            return Wide::ZERO;
        }
        let (m, e) = frexp(x);
        let mut r = Wide { neg: x < 0.0, e: e + 1, m: [0; K] };
        r.m[K - 1] = (m.to_bits() << 11) | (1 << 63);
        r
    }

    pub(crate) fn from_dw(x: Dw) -> Wide {
        Wide::new(x.hi).add(Wide::new(x.lo))
    }

    pub(crate) fn is_zero(&self) -> bool {
        self.m[K - 1] == 0
    }

    pub(crate) fn negative(&self) -> bool {
        self.neg && !self.is_zero()
    }

    /// floor(log2 |x|) of x != 0
    pub(crate) fn exponent(&self) -> i64 {
        self.e - 1
    }

    pub(crate) fn neg(self) -> Wide {
        Wide { neg: !self.neg, ..self }
    }

    /// x 2^k
    pub(crate) fn scale(self, k: i64) -> Wide {
        Wide { e: self.e + k, ..self }
    }

    /// x 2^k to 64 bits and then to the nearest double
    pub(crate) fn to_f64(self, k: i64) -> f64 {
        let x = ldexp(self.m[K - 1] as f64, self.e - 64 + k);
        if self.neg {
            -x
        } else {
            x
        }
    }

    /// x 2^k
    pub(crate) fn to_dw(self, k: i64) -> Dw {
        let h = self.to_f64(-self.e); // up to 1 in absolute value
        let l = self.scale(-self.e).sub(Wide::new(h)).to_f64(0);
        let r = Dw::from_sum(h, l);
        Dw::new(ldexp(r.hi, self.e + k), ldexp(r.lo, self.e + k))
    }

    pub(crate) fn add(self, y: Wide) -> Wide {
        if self.is_zero() {
            return y;
        }
        if y.is_zero() {
            return self;
        }
        let (a, b) = if self.e >= y.e { (self, y) } else { (y, self) };
        let d = a.e - b.e;
        if d >= 64 * K as i64 {
            return a;
        }
        let (w, s) = ((d / 64) as usize, (d % 64) as u32);
        let at = |i: usize| if i < K { b.m[i] } else { 0 };
        let mut t = [0u64; K];
        for (i, x) in t.iter_mut().enumerate() {
            *x = at(i + w) >> s;
            if s > 0 {
                *x |= at(i + w + 1) << (64 - s);
            }
        }
        let mut r = a;
        if a.neg == b.neg {
            let mut c = false;
            for (x, y) in r.m.iter_mut().zip(t) {
                let (u, c1) = x.overflowing_add(y);
                let (u, c2) = u.overflowing_add(u64::from(c));
                *x = u;
                c = c1 | c2;
            }
            if c {
                for i in 0..K {
                    r.m[i] = (r.m[i] >> 1) | (if i + 1 < K { r.m[i + 1] } else { 1 } << 63);
                }
                r.e += 1;
            }
            return r;
        }
        let less = r.m.iter().rev().lt(t.iter().rev()); // only for d = 0
        let (p, q) = if less { (t, r.m) } else { (r.m, t) };
        r.neg ^= less;
        let mut c = false;
        for i in 0..K {
            let (u, c1) = p[i].overflowing_sub(q[i]);
            let (u, c2) = u.overflowing_sub(u64::from(c));
            r.m[i] = u;
            c = c1 | c2;
        }
        let Some(top) = (0..K).rev().find(|&i| r.m[i] != 0) else { return Wide::ZERO };
        let (w, s) = (K - 1 - top, r.m[top].leading_zeros());
        let m = r.m;
        let at = |i: usize| if i >= w { m[i - w] } else { 0 };
        for i in 0..K {
            r.m[i] = at(i) << s;
            if s > 0 && i > 0 {
                r.m[i] |= at(i - 1) >> (64 - s);
            }
        }
        r.e -= 64 * w as i64 + i64::from(s);
        r
    }

    pub(crate) fn sub(self, y: Wide) -> Wide {
        self.add(y.neg())
    }

    pub(crate) fn mul(self, y: Wide) -> Wide {
        if self.is_zero() || y.is_zero() {
            return Wide::ZERO;
        }
        let mut p = [0u64; 2 * K];
        for i in 0..K {
            let mut c = 0u128;
            for j in 0..K {
                c += u128::from(self.m[i]) * u128::from(y.m[j]) + u128::from(p[i + j]);
                p[i + j] = c as u64;
                c >>= 64;
            }
            p[i + K] = c as u64;
        }
        let mut r = Wide { neg: self.neg != y.neg, e: self.e + y.e, m: [0; K] };
        let s = p[2 * K - 1].leading_zeros(); // 0 or 1
        for i in 0..K {
            r.m[i] = if s == 0 { p[i + K] } else { (p[i + K] << 1) | (p[i + K - 1] >> 63) };
        }
        r.e -= i64::from(s);
        r
    }

    /// x / y for y != 0, by Newton's method for 1/y: 52, 104, 208, 416 bits
    pub(crate) fn div(self, y: Wide) -> Wide {
        let mut z = Wide::new(1.0 / y.to_f64(-y.e)).scale(-y.e);
        for _ in 0..3 {
            z = z.add(z.mul(Wide::new(1.0).sub(y.mul(z))));
        }
        self.mul(z)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arithmetic() {
        let w = Wide::new;
        let same = |x: Wide, y: Wide| x.sub(y).is_zero();
        // (2^200 + 3) (2^200 - 3) = 2^400 - 9 is one bit pattern too long; (2^150 + 3) (2^150 - 3) = 2^300 - 9 fits
        let (x, y) = (w(1.0).scale(150).add(w(3.0)), w(1.0).scale(150).sub(w(3.0)));
        assert!(same(x.mul(y), w(1.0).scale(300).sub(w(9.0))) && same(y.mul(x.neg()), w(9.0).sub(w(1.0).scale(300))));
        assert!(same(x.sub(y), w(6.0)) && same(y.sub(x), w(-6.0)) && y.sub(x).negative() && !x.sub(x).negative());
        assert!(same(x.add(y), w(2.0).scale(150)) && same(x.add(y.neg()), w(6.0)) && same(x, x.add(w(0.0))) && same(x, w(0.0).add(x)));
        // carries through all words
        let all = w(1.0).sub(w(1.0).scale(-383));
        assert!(same(all.add(w(1.0).scale(-383)), w(1.0)) && same(w(1.0).sub(all), w(1.0).scale(-383)) && all.exponent() == -1);
        assert!(same(w(1.0).add(w(1.0).scale(-384)), w(1.0)) && same(w(1.0).add(w(1.0).scale(-400)), w(1.0)));
        // quotients: x / y y = x to the last bits
        for (a, b) in [(1.0, 3.0), (-7.5, 1e300), (5e-324, 0.1), (1.0, 1.0 - 2f64.powi(-53)), (1.7976931348623157e308, -5e-324)] {
            let q = w(a).div(w(b));
            let r = q.mul(w(b)).sub(w(a));
            assert!(r.is_zero() || r.exponent() < w(a).exponent() - 380, "{a} {b}");
            assert!(((q.to_f64(0) - a / b) / (a / b)).abs() < 3e-16 || !(a / b).is_normal());
        }
        // to one and two doubles
        for x in [1.0, -0.1, 5e-324, 1.7976931348623157e308, 3e-310] {
            assert_eq!((w(x).to_f64(0), w(x).to_dw(0).hi, w(x).to_dw(0).lo), (x, x, 0.0));
        }
        let third = w(1.0).div(w(3.0)).to_dw(0);
        assert_eq!((third.hi, third.lo), (0.3333333333333333, 1.850371707708594e-17));
        let near = w(1.0).add(w(-1.0).scale(-70)).to_dw(3);
        assert_eq!((near.hi, near.lo), (8.0, -(2f64.powi(-67))));
        assert_eq!(EPS, 2f64.powi(-380));
    }
}
