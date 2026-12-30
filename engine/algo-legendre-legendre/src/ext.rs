// SPDX-License-Identifier: MIT OR Apache-2.0
//! Double-word numbers with a 64-bit exponent (own code): m 2^e, 1 <= |m.hi| < 2, or zero, or infinite.
use crate::dd::Dw;
use crate::{Error, Stop};

#[derive(Clone, Copy, Debug)]
pub struct Ext {
    pub m: Dw,
    pub e: i64,
}

/// 2^k as a double, -1022 <= k <= 1023.
pub fn pow2(k: i64) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// floor(log2 |a|) of a normal double.
fn expo(a: f64) -> i64 {
    ((a.to_bits() >> 52) & 0x7ff) as i64 - 1023
}

impl Ext {
    pub const ZERO: Ext = Ext { m: Dw::ZERO, e: 0 };
    pub const ONE: Ext = Ext { m: Dw::ONE, e: 0 };

    /// An infinity with the sign of s.
    pub fn inf(s: f64) -> Ext {
        Ext { m: Dw::from_f64(if s < 0.0 { f64::NEG_INFINITY } else { f64::INFINITY }), e: 0 }
    }
    /// m 2^e. m is finite; where m is below 2^-900 it must be a single double (lo = 0).
    pub fn new(mut m: Dw, mut e: i64) -> Ext {
        if m.hi == 0.0 {
            return Ext::ZERO;
        }
        if m.hi.abs() < pow2(-900) {
            m = m.mul_pow2(600);
            e -= 600;
        }
        let k = expo(m.hi);
        if k > 900 {
            m = m.mul_pow2(-600);
            e += 600;
        }
        let k = expo(m.hi);
        Ext { m: m.mul_pow2(-(k as i32)), e: e + k }
    }
    pub fn from_f64(a: f64) -> Ext {
        Ext::new(Dw::from_f64(a), 0)
    }
    pub fn from_dw(a: Dw) -> Ext {
        Ext::new(a, 0)
    }
    pub fn is_zero(self) -> bool {
        self.m.hi == 0.0
    }
    pub fn neg(self) -> Ext {
        Ext { m: self.m.neg(), e: self.e }
    }
    /// -self if c.
    pub fn neg_if(self, c: bool) -> Ext {
        if c { self.neg() } else { self }
    }
    pub fn mul(self, o: Ext) -> Ext {
        Ext::new(self.m.mul(o.m), self.e + o.e)
    }
    pub fn mul_f64(self, a: f64) -> Ext {
        Ext::new(self.m.mul_f64(a), self.e)
    }
    /// Division by a nonzero number.
    pub fn div(self, o: Ext) -> Ext {
        Ext::new(self.m.div(o.m), self.e - o.e)
    }
    pub fn div_f64(self, a: f64) -> Ext {
        Ext::new(self.m.div_f64(a), self.e)
    }
    pub fn add(self, o: Ext) -> Ext {
        if self.is_zero() {
            return o;
        }
        if o.is_zero() {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > 220 {
            return a;
        }
        Ext::new(a.m.add(b.m.mul_pow2(-(d as i32))), a.e)
    }
    pub fn sub(self, o: Ext) -> Ext {
        self.add(o.neg())
    }
    /// Square root of a number >= 0.
    pub fn sqrt(self) -> Ext {
        if self.e & 1 == 0 {
            Ext::new(self.m.sqrt(), self.e / 2)
        } else {
            Ext::new(self.m.mul_pow2(1).sqrt(), (self.e - 1) / 2)
        }
    }
    /// self^k by squaring (0^0 = 1).
    pub fn powi(self, mut k: u64) -> Ext {
        let (mut r, mut b) = (Ext::ONE, self);
        while k > 0 {
            if k & 1 == 1 {
                r = r.mul(b);
            }
            k >>= 1;
            if k > 0 {
                b = b.mul(b);
            }
        }
        r
    }
    /// As a pair on the exponent e: m 2^(self.e - e); below 2^-500 it is dropped.
    pub fn at(self, e: i64) -> Dw {
        let d = self.e - e;
        if d < -500 { Dw::ZERO } else { self.m.mul_pow2(d.min(900) as i32) }
    }
    /// The nearest double to m.hi + m.lo, times 2^e: one rounding, also among the subnormals. A zero is +0;
    /// a nonzero number that rounds to zero keeps its sign.
    pub fn to_f64(self) -> f64 {
        #[cfg(test)]
        LOG.with(|l| l.borrow_mut().push(self));
        let h = self.m.hi;
        if h == 0.0 {
            return 0.0;
        }
        if h.is_infinite() {
            return h;
        }
        if self.e > 1023 {
            return if h < 0.0 { f64::NEG_INFINITY } else { f64::INFINITY };
        }
        if self.e >= -1022 {
            return h * pow2(self.e);
        }
        // h = +-q 2^-52; the unit of the result is 2^-1074, so q is shifted right by s = -1022 - e >= 1
        let q = (h.to_bits() & ((1 << 52) - 1)) | (1 << 52);
        let s = -1022 - self.e;
        let r = if s > 53 {
            0
        } else {
            let half = 1u64 << (s - 1);
            let (r, rem) = (q >> s, q & ((half << 1) - 1));
            let lo = if h < 0.0 { -self.m.lo } else { self.m.lo };
            let up = rem > half || (rem == half && (lo > 0.0 || (lo == 0.0 && r & 1 == 1)));
            r + up as u64
        };
        let v = f64::from_bits(r);
        if h < 0.0 { -v } else { v }
    }
}

/// a (a+1) ... b as a double-word number with exponent (1 if a > b). 1 <= a, b <= 2^25.
pub fn product(a: u64, b: u64, stop: Stop) -> Result<Ext, Error> {
    let mut r = Ext::ONE;
    let mut p = 1.0f64; // an exact integer below 2^53
    for j in a..=b {
        crate::rec::poll(j, stop)?;
        if p >= pow2(28) {
            r = r.mul_f64(p);
            p = 1.0;
        }
        p *= j as f64;
    }
    Ok(r.mul_f64(p))
}

#[cfg(test)]
thread_local! {
    /// what was rounded, for the tests in lib.rs
    pub static LOG: std::cell::RefCell<Vec<Ext>> = const { std::cell::RefCell::new(Vec::new()) };
}

#[cfg(test)]
mod tests {
    use super::*;
    fn prod(a: u64, b: u64) -> Ext {
        product(a, b, &mut || false).unwrap()
    }
    #[test]
    fn rounds_once_among_the_subnormals() {
        let tiny = |k: u64| f64::from_bits(k);
        for (m, e, down, tie, up) in [(1.5, -1074, 1, 2, 2), (1.25, -1073, 2, 2, 3), (1.75, -1073, 3, 4, 4), (1.0, -1075, 0, 0, 1)] {
            for (lo, k) in [(-1e-20, down), (0.0, tie), (1e-20, up)] {
                let v = Ext { m: Dw::new(m, lo), e };
                assert_eq!((v.to_f64(), v.neg().to_f64()), (tiny(k), -tiny(k)), "{m} {e} {lo}");
            }
        }
        // the largest subnormal and a half goes to the smallest normal number
        let v = Ext { m: Dw::from_f64(2.0 - 2f64.powi(-52)), e: -1023 };
        assert_eq!(v.to_f64(), f64::MIN_POSITIVE);
        assert_eq!(Ext { m: Dw::ONE, e: -1076 }.to_f64(), 0.0);
        assert_eq!(Ext { m: Dw::ONE, e: i64::MIN / 2 }.to_f64(), 0.0);
        assert_eq!(Ext { m: Dw::ONE, e: 1024 }.to_f64(), f64::INFINITY);
        assert_eq!(Ext { m: Dw::from_f64(-1.5), e: 1023 }.to_f64(), -1.5 * pow2(1023));
    }
    #[test]
    fn products_and_powers() {
        assert_eq!(prod(3, 2).to_f64(), 1.0);
        assert_eq!(prod(1, 20).to_f64(), 2432902008176640000.0);
        assert_eq!(prod(1, 170).to_f64(), 7.257415615307999e306);
        // hi + lo is the exact product while that has at most 106 bits
        for (a, b) in [((1u64 << 20) - 2, (1u64 << 20) + 1), (999_983, 999_987), (1, 26), (3, 29)] {
            let (v, p) = (prod(a, b), (a..=b).map(|j| j as i128).product::<i128>());
            let int = |t: f64| (t * pow2(112)) as i128;
            assert_eq!(int(v.m.hi) + int(v.m.lo), p << (112 - v.e), "{a} {b}");
        }
        assert_eq!(Ext::from_f64(-3.0).powi(33).to_f64(), -5559060566555523.0);
        assert_eq!(Ext::ZERO.powi(0).to_f64(), 1.0);
        assert_eq!(Ext::from_f64(5e-324).mul(Ext::from_f64(pow2(1000))).to_f64(), pow2(-74));
    }
}
