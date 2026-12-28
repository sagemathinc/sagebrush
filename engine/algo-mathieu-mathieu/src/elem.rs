//! What the kernels need on top of `dd.rs`: [`X`], a double-double with a separate exponent, and exp, ln, sin, cos of
//! double-doubles to about 100 bits. The reductions and errors are in SPEC.md, "Elementary functions".
use crate::dd::{two_product, Dw};
use crate::tables::{LN2, PI_2, TWO_OVER_PI, TWO_PI};

pub const fn dw(c: [f64; 2]) -> Dw {
    Dw::new(c[0], c[1])
}
pub const fn f(x: f64) -> Dw {
    Dw::from_f64(x)
}
/// 2^e for -1022 <= e <= 1023; e is clamped to that range
pub fn pow2(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// m 2^(256 e). Either m = 0 (then e = 0), or 2^-128 <= |m| < 2^128 after `norm`; NaN and infinities stay as they are.
#[derive(Clone, Copy, Debug)]
pub struct X {
    pub m: Dw,
    pub e: i64,
}
const BIG: f64 = f64::from_bits((1023 + 128) << 52);
const SMALL: f64 = f64::from_bits((1023 - 128) << 52);
const UP: f64 = f64::from_bits((1023 + 256) << 52);
const DOWN: f64 = f64::from_bits((1023 - 256) << 52);

fn times(m: Dw, p: f64) -> Dw {
    Dw::new(m.hi * p, m.lo * p)
}
impl X {
    pub const ZERO: X = X { m: Dw::ZERO, e: 0 };
    pub const ONE: X = X { m: Dw::ONE, e: 0 };
    #[inline]
    fn norm(mut m: Dw, mut e: i64) -> X {
        let mut a = m.hi.abs();
        if a >= SMALL && a < BIG {
            return X { m, e };
        }
        if a == 0.0 || !a.is_finite() {
            return X { m, e: 0 };
        }
        while a >= BIG {
            m = times(m, DOWN);
            a *= DOWN;
            e += 1;
        }
        while a < SMALL {
            m = times(m, UP);
            a *= UP;
            e -= 1;
        }
        X { m, e }
    }
    pub fn new(m: Dw) -> X {
        X::norm(m, 0)
    }
    /// m 2^k
    pub fn scaled(m: Dw, k: i64) -> X {
        X::norm(times(m, pow2(k.rem_euclid(256))), k.div_euclid(256))
    }
    pub fn is_zero(self) -> bool {
        self.m.hi == 0.0
    }
    #[inline]
    pub fn neg(self) -> X {
        X { m: self.m.neg(), e: self.e }
    }
    pub fn abs(self) -> X {
        X { m: self.m.abs(), e: self.e }
    }
    #[inline]
    pub fn mul(self, o: X) -> X {
        X::norm(self.m.mul(o.m), self.e + o.e)
    }
    #[inline]
    pub fn mulf(self, o: f64) -> X {
        X::norm(self.m.mul_f64(o), self.e)
    }
    pub fn div(self, o: X) -> X {
        X::norm(self.m.div(o.m), self.e - o.e)
    }
    #[inline]
    pub fn add(self, o: X) -> X {
        if self.m.hi == 0.0 {
            return o;
        }
        if o.m.hi == 0.0 {
            return self;
        }
        match self.e - o.e {
            0 => X::norm(self.m.add(o.m), self.e),
            1 => X::norm(self.m.add(times(o.m, DOWN)), self.e),
            -1 => X::norm(times(self.m, DOWN).add(o.m), o.e),
            d if d > 0 => self,
            _ => o,
        }
    }
    pub fn sub(self, o: X) -> X {
        self.add(o.neg())
    }
    /// The double-double at the exponent 256 e of another number; what is below 2^-384 of that is 0
    pub fn at(self, e: i64) -> Dw {
        if self.is_zero() {
            return Dw::ZERO; // (its exponent says nothing)
        }
        match self.e - e {
            0 => self.m,
            -1 => times(self.m, DOWN),
            1 => times(self.m, UP),
            d if d < 0 => Dw::ZERO,
            _ => Dw::from_f64(f64::NAN),
        }
    }
    pub fn to_f64(self) -> f64 {
        if self.m.hi == 0.0 || !self.m.hi.is_finite() {
            return self.m.hi;
        }
        // (only the last product can round or overflow: 2^-128 2^-768 is a normal number)
        let s = if self.e > 0 { UP } else { DOWN };
        let mut v = self.m.hi;
        for _ in 0..self.e.unsigned_abs().min(6) {
            v *= s;
        }
        v
    }
    /// log2 of the absolute value, roughly; -infinity for 0
    pub fn log2(self) -> f64 {
        self.m.hi.abs().log2() + 256.0 * self.e as f64
    }
}

/// e^x for |x| <= 2^45: x = k ln 2 + r, then the Taylor series of e^s - 1 at s = r/256 and eight doublings
/// e^(2s) - 1 = (e^s - 1)(e^s - 1 + 2)
pub fn exp(x: Dw) -> X {
    let k = (x.hi / LN2[0]).round();
    let mut r = x;
    for c in LN2 {
        let (p, e) = two_product(k, c);
        r = r.sub(Dw::new(p, e));
    }
    let s = times(r, 1.0 / 256.0);
    // |s| < 0.00136: the first term left out is s^13/13! < 2^-155
    let mut v = Dw::ONE;
    for j in (2..=12).rev() {
        v = s.mul(v).div_f64(j as f64).add_f64(1.0);
    }
    v = s.mul(v);
    for _ in 0..8 {
        v = v.mul(v.add_f64(2.0));
    }
    X::scaled(v.add_f64(1.0), k as i64)
}
/// ln x for a normal x > 0: one step from the double y = ln x.hi, with d = x e^-y - 1: ln x = y + d - d^2/2 + O(d^3), |d| < 2^-40
pub fn ln(x: X) -> Dw {
    let k = 256 * x.e;
    let y = x.m.hi.ln();
    let d = X::new(x.m).mul(exp(f(-y))).to_dw().sub_f64(1.0);
    let v = d.sub(times(d.sqr(), 0.5)).add_f64(y);
    let mut r = v;
    for c in LN2 {
        let (p, e) = two_product(k as f64, c);
        r = r.add(Dw::new(p, e));
    }
    r
}
impl X {
    /// As a double-double; loses the exponent range
    pub fn to_dw(self) -> Dw {
        match self.e {
            0 => self.m,
            1..=3 => times(self.m, pow2(256 * self.e)),
            -3..=-1 => times(self.m, pow2(256 * self.e)),
            e if e < 0 => Dw::ZERO,
            _ => Dw::from_f64(self.m.hi * f64::INFINITY),
        }
    }
}
/// (sin r, cos r) for |r| <= pi/4 + 1e-10, by their Taylor series
pub fn sincos(r: Dw) -> (Dw, Dw) {
    let q = r.sqr().neg();
    // r^29/29! and r^28/28! are below 2^-105 of the values
    let (mut s, mut c) = (Dw::ONE, Dw::ONE);
    for j in (1..=13).rev() {
        let j = 2.0 * j as f64;
        s = q.mul(s).div_f64(j * (j + 1.0)).add_f64(1.0);
        c = q.mul(c).div_f64(j * (j - 1.0)).add_f64(1.0);
    }
    (r.mul(s), c)
}
/// x 2/pi modulo 4 as (k, g), |g| <= 1/2, for any finite x: the product of the 53 bits of x with 320 bits of 2/pi, exact
/// integers (Payne and Hanek's reduction; adapted from `quarter_turns` of the pack spf.bessel-int)
fn quarters(x: f64) -> (i64, Dw) {
    if x < 0.0 {
        let (k, g) = quarters(-x);
        return ((4 - k) & 3, g.neg());
    }
    if x < 0.5 {
        return (0, dw(TWO_PI).mul_f64(x)); // (x 2/pi < 1/2)
    }
    let bits = x.to_bits();
    let m = (bits & ((1 << 52) - 1)) | 1 << 52;
    let e = (bits >> 52) as i64 - 1075; // (x = m 2^e, e >= -53)
    let from = (e - 2).max(-192).div_euclid(64);
    let w = |i: i64| if i < 0 { 0u64 } else { TWO_OVER_PI.get(i as usize).copied().unwrap_or(0) };
    let mut p = [0u64; 6];
    let mut c = 0u128;
    for i in (0..5).rev() {
        c += m as u128 * w(from + i as i64) as u128;
        p[i + 1] = c as u64;
        c >>= 64;
    }
    p[0] = c as u64;
    let int = 384 - (64 * (from + 5) - e);
    let bit = |i: i64| if (0..384).contains(&i) { p[(i / 64) as usize] >> (63 - i % 64) & 1 } else { 0 };
    let word = |i: i64| -> u64 {
        let (k, s) = (i.div_euclid(64), i.rem_euclid(64));
        let g = |k: i64| if (0..6).contains(&k) { p[k as usize] } else { 0 };
        if s == 0 { g(k) } else { g(k) << s | g(k + 1) >> (64 - s) }
    };
    let mut q = (bit(int - 2) << 1 | bit(int - 1)) as i64;
    let mut v = [word(int), word(int + 64), word(int + 128)];
    let neg = v[0] >> 63 == 1;
    if neg {
        q += 1;
        let mut c = true;
        for x in v.iter_mut().rev() {
            let (a, b) = (!*x).overflowing_add(c as u64);
            *x = a;
            c = b;
        }
    }
    // the 192 bits as five exact pieces, summed from the smallest up
    let mut g = Dw::ZERO;
    for (i, x) in v.iter().enumerate().rev() {
        let u = pow2(-64 * (i as i64 + 1));
        g = g.add_f64((x & 0xffff_ffff) as f64 * u).add_f64((x >> 32) as f64 * 4294967296.0 * u);
    }
    (q & 3, if neg { g.neg() } else { g })
}
/// x = k pi/2 + r modulo 2 pi with k in 0..4 and |r| <= pi/4 (about), for any finite x
pub fn reduce(x: Dw) -> (i64, Dw) {
    let (mut k, g) = quarters(x.hi);
    let mut g = g.add(dw(TWO_PI).mul_f64(x.lo));
    if g.hi.abs() > 0.5 {
        let n = g.hi.round();
        g = g.add_f64(-n);
        k = (k + n as i64).rem_euclid(4);
    }
    (k, g.mul(dw(PI_2)))
}
/// (sin x, cos x)
pub fn sincos_any(x: Dw) -> (Dw, Dw) {
    let (k, r) = reduce(x);
    let (s, c) = sincos(r);
    match k {
        0 => (s, c),
        1 => (c, s.neg()),
        2 => (s.neg(), c.neg()),
        _ => (c.neg(), s),
    }
}
