//! Numbers with a wide exponent, and exp and ln made only of + - x / on f64: the same bits on every IEEE machine.

use super::dd::Dw;

// (these constants: tools/constants.py)
const LN2: [f64; 3] = [0.6931471805599453, 2.3190468138462996e-17, 5.707708438416212e-34];
const PER_LN2: f64 = 1.4426950408889634;
pub(crate) const HALF_PI: Dw = Dw { hi: 1.5707963267948966, lo: 6.123233995736766e-17 };
/// 1/k! for k = 0..=6 as pairs, and for k = 7..=11 as single numbers.
const PER_FACTORIAL: [(f64, f64); 7] = [(1.0, 0.0), (1.0, 0.0), (0.5, 0.0), (0.16666666666666666, 9.25185853854297e-18), (0.041666666666666664, 2.3129646346357427e-18), (0.008333333333333333, 1.1564823173178714e-19), (0.001388888888888889, -5.300543954373577e-20)];
const PER_FACTORIAL_TAIL: [f64; 5] = [0.0001984126984126984, 2.48015873015873e-05, 2.7557319223985893e-06, 2.755731922398589e-07, 2.505210838544172e-08];

/// 2^k for -1022 <= k <= 1023.
fn pow2(k: i64) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// x = m 2^e with 1 <= |m| < 2; (0, 0) for zero. x is finite.
pub(crate) fn split(x: f64) -> (f64, i64) {
    if x == 0.0 {
        return (0.0, 0);
    }
    let (x, shift) = if x.abs() < f64::MIN_POSITIVE { (x * pow2(64), 64) } else { (x, 0) };
    let bits = x.to_bits();
    let e = ((bits >> 52) & 0x7ff) as i64 - 1023;
    (f64::from_bits((bits & !(0x7ff << 52)) | (1023 << 52)), e - shift)
}

/// m 2^e rounded once, for m = 0 or 2^-60 <= |m| < 2^60; infinite or zero outside the range of f64.
pub(crate) fn join(m: f64, e: i64) -> f64 {
    let (m, k) = split(m);
    let e = e + k;
    if m == 0.0 {
        0.0
    } else if e > 1023 {
        m * f64::INFINITY
    } else if e >= -1022 {
        m * pow2(e)
    } else if e >= -1080 {
        // (the first product is exact, the second rounds)
        m * f64::MIN_POSITIVE * pow2(e + 1022)
    } else {
        m * 0.0
    }
}

/// m 2^(-down) for down >= 0; 0 instead once down > 1000.
pub(crate) fn lower(m: f64, down: i64) -> f64 {
    if down == 0 {
        m
    } else if down <= 1000 {
        m * pow2(-down)
    } else {
        0.0
    }
}

/// m 2^e, 1 <= |m| < 2, or m = 0 (then e = 0).
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Xf {
    pub m: f64,
    pub e: i64,
}

impl Xf {
    pub const ZERO: Xf = Xf { m: 0.0, e: 0 };

    pub fn new(m: f64, e: i64) -> Xf {
        let (m, k) = split(m);
        if m == 0.0 {
            Xf::ZERO
        } else {
            Xf { m, e: e + k }
        }
    }

    pub fn value(self) -> f64 {
        join(self.m, self.e)
    }

    pub fn mul(self, o: Xf) -> Xf {
        Xf::new(self.m * o.m, self.e + o.e)
    }

    /// For numbers >= 0.
    pub fn add(self, o: Xf) -> Xf {
        if self.m == 0.0 {
            return o;
        }
        if o.m == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        Xf::new(a.m + lower(b.m, a.e - b.e), a.e)
    }

    /// self / o as f64 (o > 0).
    pub fn over(self, o: Xf) -> f64 {
        join(self.m / o.m, self.e - o.e)
    }

    /// self <= o, for numbers >= 0.
    pub fn at_most(self, o: Xf) -> bool {
        if self.m == 0.0 || o.m == 0.0 {
            return self.m == 0.0;
        }
        self.e < o.e || (self.e == o.e && self.m <= o.m)
    }
}

/// A pair of f64 times 2^e, the high part in [1, 2).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Xd {
    pub d: Dw,
    pub e: i64,
}

impl Xd {
    pub fn new(d: Dw, e: i64) -> Xd {
        let (_, k) = split(d.hi);
        Xd { d: d.mul_pow2(-(k as i32)), e: e + k }
    }

    pub fn mul(self, o: Xd) -> Xd {
        Xd::new(self.d.mul(o.d), self.e + o.e)
    }

    pub fn recip(self) -> Xd {
        Xd::new(Dw::ONE.div(self.d), -self.e)
    }

    /// self + sign o; a smaller number below 2^-300 of the larger is dropped.
    pub fn plus(self, sign: f64, o: Xd) -> Xd {
        let o = Xd { d: o.d.mul_f64(sign), e: o.e };
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let down = a.e - b.e;
        if down > 300 {
            return a;
        }
        Xd::new(a.d.add(b.d.mul_pow2(-(down as i32))), a.e)
    }

    pub fn round(self) -> Xf {
        Xf::new(self.d.hi, self.e)
    }
}

/// exp(x) for |x| <= 2^40; relative error below 2^-90 (measured in tests/nodes.rs, argued in SPEC.md).
pub(crate) fn exp(x: Dw) -> Xd {
    let k = (x.hi * PER_LN2).round();
    let mut r = x;
    for c in LN2 {
        let p = Dw::from_product(k, c);
        r = r.sub_f64(p.hi).sub_f64(p.lo);
    }
    // |r| < 0.35; the series at s = r/64, then six squarings
    let s = r.mul_pow2(-6);
    let mut tail = 0.0;
    for c in PER_FACTORIAL_TAIL.iter().rev() {
        tail = tail * s.hi + c;
    }
    let mut p = Dw::from_f64(tail);
    for &(hi, lo) in PER_FACTORIAL.iter().rev() {
        p = p.mul(s).add(Dw::new(hi, lo));
    }
    for _ in 0..6 {
        p = p.sqr();
    }
    Xd::new(p, k as i64)
}

/// ln(m) for 1 <= m < 2^0.5 or 2^-0.5 <= m < 1, within a few units of 2^-53.
fn ln_near_one(m: f64) -> f64 {
    let z = (m - 1.0) / (m + 1.0);
    let zz = z * z;
    let mut s = 0.0;
    let mut k = 23.0;
    while k > 0.0 {
        s = s * zz + 1.0 / k;
        k -= 2.0;
    }
    2.0 * z * s
}

/// ln(x), x > 0, as a pair; absolute error below 2^-90 (1 + |ln x|).
pub(crate) fn ln(x: Xd) -> Dw {
    let (d, e) = if x.d.hi > std::f64::consts::SQRT_2 { (x.d.mul_pow2(-1), x.e + 1) } else { (x.d, x.e) };
    let y = ln_near_one(d.hi);
    // one Newton step: ln d = y + ln(1 + r), r = d exp(-y) - 1 of size 2^-50, and ln(1 + r) = r up to r^2/2
    let q = exp(Dw::from_f64(-y));
    let r = d.mul(q.d.mul_pow2(q.e as i32)).sub_f64(1.0);
    let near = Dw::from_f64(y).add(r);
    let e = e as f64;
    near.add(Dw::from_product(e, LN2[1])).add(Dw::from_product(e, LN2[0]))
}

/// log2 of a number > 0, for the error estimate: a few correct units of 2^-50 are plenty.
pub(crate) fn log2(x: f64) -> f64 {
    let (m, e) = split(x);
    let (m, e) = if m > std::f64::consts::SQRT_2 { (m / 2.0, e + 1) } else { (m, e) };
    ln_near_one(m) * PER_LN2 + e as f64
}

/// log2(a / b) for a, b > 0.
pub(crate) fn log2_of(a: Xf, b: Xf) -> f64 {
    log2(a.m) - log2(b.m) + (a.e - b.e) as f64
}

/// 2^y as f64, |y| <= 2^30.
pub(crate) fn exp2(y: f64) -> f64 {
    exp(Dw::from_product(y, LN2[0])).round().value()
}
