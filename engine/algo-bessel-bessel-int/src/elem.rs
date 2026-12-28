//! Pairs of doubles ([`D`], a thin wrapper of the shared module `dd.rs`, whose algorithms and bounds are the published ones named
//! there), the elementary functions the kernels need, and [`X`], a pair with a separate exponent. No call into the platform's
//! libm: the bits are the same on every machine. SPEC.md, "Derivations" 3 to 8, has the reductions, the constants and the errors.
use crate::dd::{fast_two_sum, two_sum, Dw};
use crate::tables::{ATAN_T, COS_T, EXP_T, INV_FACT, INV_ODD, LN2, LOG_T, PI_2, SIN_T, TWO_OVER_PI, T_MINUS_ATAN};
use std::ops::{Add, Mul, Neg, Sub};

/// hi + lo with hi the double nearest to it
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct D(pub f64, pub f64);

#[inline(always)]
fn of(v: Dw) -> D {
    D(v.hi, v.lo)
}
/// The nearest integer (ties to even) for |x| < 2^51, without a call into libm: 3/2 2^52 + x lies in [2^52, 2^53], where the
/// doubles are the integers, so the sum is rounded to one; the difference is exact
#[inline(always)]
pub fn nearest(x: f64) -> f64 {
    const C: f64 = 6755399441055744.0; // (3/2 2^52)
    (x + C) - C
}
pub const fn d(t: (f64, f64)) -> D {
    D(t.0, t.1)
}
impl Neg for D {
    type Output = D;
    #[inline(always)]
    fn neg(self) -> D {
        D(-self.0, -self.1)
    }
}
impl Add for D {
    type Output = D;
    #[inline(always)]
    fn add(self, o: D) -> D {
        of(self.w().add(o.w()))
    }
}
impl Sub for D {
    type Output = D;
    #[inline(always)]
    fn sub(self, o: D) -> D {
        of(self.w().sub(o.w()))
    }
}
impl Mul for D {
    type Output = D;
    #[inline(always)]
    fn mul(self, o: D) -> D {
        of(self.w().mul(o.w()))
    }
}
impl D {
    pub const ONE: D = D(1.0, 0.0);
    pub const ZERO: D = D(0.0, 0.0);
    #[inline(always)]
    fn w(self) -> Dw {
        Dw::new(self.0, self.1)
    }
    /// a + b, exactly
    #[inline(always)]
    pub fn sum(a: f64, b: f64) -> D {
        of(Dw::from_sum(a, b))
    }
    /// a b, exactly (while its low part is not below 2^-1074)
    #[inline(always)]
    pub fn prod(a: f64, b: f64) -> D {
        of(Dw::from_product(a, b))
    }
    #[inline(always)]
    pub fn addf(self, b: f64) -> D {
        of(self.w().add_f64(b))
    }
    #[inline(always)]
    pub fn mulf(self, b: f64) -> D {
        of(self.w().mul_f64(b))
    }
    #[inline(always)]
    pub fn div(self, o: D) -> D {
        of(self.w().div(o.w()))
    }
    /// By a double
    #[inline(always)]
    pub fn divf(self, b: f64) -> D {
        of(self.w().div_f64(b))
    }
    #[inline(always)]
    pub fn recip(self) -> D {
        D::ONE.div(self)
    }
    #[inline(always)]
    pub fn sqr(self) -> D {
        of(self.w().sqr())
    }
    /// By a power of two
    #[inline(always)]
    pub fn scale(self, p: f64) -> D {
        D(self.0 * p, self.1 * p)
    }
    /// The nearest double
    #[inline(always)]
    pub fn val(self) -> f64 {
        self.0
    }
    pub fn abs(self) -> D {
        if self.0 < 0.0 { -self } else { self }
    }
    /// The square root of a number >= 0
    #[inline(always)]
    pub fn sqrt(self) -> D {
        of(self.w().sqrt())
    }
    /// The cube root of a positive number in [2^-900, 2^900], relative error below 2^-100: SPEC.md, "Derivations" 3
    pub fn cbrt(self) -> D {
        // a third of the bits' value, with the bias put back (682 = 2/3 1023) and 148/4096 taken off: within 4.4 %
        let b = self.0.to_bits();
        let mut y = f64::from_bits(b / 3 + ((682u64 << 52) - (148 << 40)));
        // three of Halley's steps in f64: 4.4e-2, 7e-5, 3e-13, below an ulp
        for _ in 0..3 {
            let c = y * y * y;
            y *= (c + 2.0 * self.0) / (2.0 * c + self.0);
        }
        // one of Newton's, with the residue in D
        let r = self - D::prod(y, y).mulf(y);
        D::quick(y, r.0 / (3.0 * y * y))
    }
    /// a + b, exactly, for |a| >= |b|
    #[inline(always)]
    fn quick(a: f64, b: f64) -> D {
        let (s, e) = fast_two_sum(a, b);
        D(s, e)
    }
}

/// sum_k c[k] t^k in D
#[inline]
pub fn horner(c: &[(f64, f64)], t: D) -> D {
    let mut s = D::ZERO;
    for &q in c.iter().rev() {
        s = s * t + d(q);
    }
    s
}
/// sum_k c[k] t^k, the first n coefficients in D, the rest in f64, whose error enters times t^n; |c[k+1] t| <= |c[k]|/2
#[inline(always)]
pub fn horner_split(c: &[(f64, f64)], n: usize, t: D) -> D {
    let (a, b) = c.split_at(n.min(c.len()));
    let mut s = 0.0;
    for &q in b.iter().rev() {
        s = s * t.0 + q.0;
    }
    let mut s = D(s, 0.0);
    for &q in a.iter().rev() {
        s = d(q) + s * t;
    }
    s
}

/// (m, e): x = m 2^e, m in [1, 2), for x finite and > 0
pub fn frexp1(x: f64) -> (f64, i64) {
    let (x, k) = if x < f64::MIN_POSITIVE { (x * 18014398509481984.0, -54) } else { (x, 0) };
    let b = x.to_bits();
    (f64::from_bits(b & 0x000f_ffff_ffff_ffff | 1023 << 52), (b >> 52) as i64 - 1023 + k)
}
/// 2^e for -1022 <= e <= 1023 (clamped)
#[inline]
pub fn pow2(e: i64) -> f64 {
    f64::from_bits(((e.clamp(-1022, 1023) + 1023) as u64) << 52)
}

/// ln(1 + r), relative error about 2^-100, |r| < 2^-7
fn ln1p_small(r: D) -> D {
    let s = r.div(r.addf(2.0));
    let t = s.sqr();
    horner_split(&INV_ODD[..7], 3, t) * s.scale(2.0)
}
/// ln x for x > 0 (normal): absolute error 2^-100 max(1, |ln x|), and relative error 2^-98 next to 1
pub fn ln(x: D) -> D {
    let (_, mut e) = frexp1(x.0);
    let mut m = x.scale(pow2(-e));
    if m.0 >= 1.41421356 {
        m = m.scale(0.5);
        e += 1;
    }
    let i = nearest(m.0 * 128.0) as i64;
    let (c, h, l) = LOG_T[(i - 89).clamp(0, LOG_T.len() as i64 - 1) as usize];
    let y = ln1p_small(m.mulf(c).addf(-1.0));
    if c == 1.0 && e == 0 {
        return y;
    }
    d(LN2).mulf(e as f64) + (D(h, l) + y)
}
/// ln(1 + r) for r > -1/2, relative error about 2^-98
pub fn ln1p(r: D) -> D {
    if r.0.abs() < 0.0078 { ln1p_small(r) } else { ln(r.addf(1.0)) }
}
/// (m, k): exp(x) = m 2^k with m in [0.99, 2.01]; relative error 2^-75 + 2^-104 |x|
#[inline]
pub fn exp(x: D) -> (D, i64) {
    exp_n(x, 3)
}
/// The same with n terms of the series in D: relative error 2^(-53 - 7.5 n)/n! instead of 2^-75, down to 2^-100 at n = 7.
/// Any x: m > 0 always, and k is the true exponent for |x| < 2^60; from there on +-2^61, further out than all of those
/// (SPEC.md, "Derivations" 4). A NaN gives m = NaN
fn exp_n(x: D, terms: usize) -> (D, i64) {
    if x.0.abs() >= pow2(60) {
        return (D::ONE, if x.0 > 0.0 { 1 << 61 } else { -(1 << 61) });
    }
    // first a multiple of 2^20 ln 2, so that n below stays small
    let (mut x, mut k) = (x, 0.0);
    if x.0.abs() >= pow2(20) {
        k = nearest(x.0 * (1.4426950408889634 / 1048576.0)) * 1048576.0; // (1/ln 2)
        x = x - d(LN2).mulf(k);
    }
    let n = nearest(x.0 * 92.332482616893656877); // (64/ln 2)
    let r = x - d(LN2).mulf(n * 0.015625);
    let n = n as i64;
    let e = horner_split(&INV_FACT[..12], terms, r);
    (e * d(EXP_T[(n & 63) as usize]), k as i64 + (n >> 6))
}
/// exp(x) for |x| < 700
pub fn expd(x: D) -> D {
    let (m, k) = exp(x);
    m.scale(pow2(k))
}
/// The same to 2^-100
pub fn expd_full(x: D) -> D {
    let (m, k) = exp_n(x, 7);
    m.scale(pow2(k))
}
/// (sin t, cos t) for |t| <= 0.8, relative error about 2^-78
pub fn sincos_small(t: D) -> (D, D) {
    let neg = t.0 < 0.0;
    let t = t.abs();
    let j = nearest(t.0 * 32.0).min(26.0);
    let r = t.addf(-j * 0.03125);
    let q = -r.sqr();
    // (1/k! by halves: the odd and the even ones)
    let f = |o: usize, n: usize, a: usize| {
        let mut s = 0.0;
        for k in (a..n).rev() {
            s = s * q.0 + INV_FACT[2 * k + o].0;
        }
        let mut s = D(s, 0.0);
        for k in (0..a).rev() {
            s = d(INV_FACT[2 * k + o]) + s * q;
        }
        s
    };
    let (s, c) = (f(1, 8, 2) * r, f(0, 8, 2));
    let j = j as usize;
    let (s, c) = if j == 0 {
        (s, c)
    } else {
        let (sj, cj) = (d(SIN_T[j]), d(COS_T[j]));
        (sj * c + cj * s, cj * c - sj * s)
    };
    (if neg { -s } else { s }, c)
}
/// (sin, cos) of (q + f) pi/2, |f| <= 0.51
pub fn sincos_quarter(q: i64, f: D) -> (D, D) {
    let (s, c) = sincos_small(f * d(PI_2));
    match q & 3 {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    }
}
/// atan y for y >= 0, relative error about 2^-98
pub fn atan(y: D) -> D {
    if y.0 > 1.0 {
        return d(PI_2) - atan(y.recip());
    }
    let j = nearest(y.0 * 32.0).min(32.0);
    let c = j * 0.03125;
    let r = if j == 0.0 { y } else { y.addf(-c).div(y.mulf(c).addf(1.0)) };
    let q = -r.sqr();
    let s = horner_split(&INV_ODD[..10], 5, q) * r;
    if j == 0.0 { s } else { d(ATAN_T[j as usize]) + s }
}
/// t - atan t for 1/4 <= t < 125/32, to about 2^-102 of itself: with c = j/32 <= t and r = (t - c)/(1 + t c), atan t = atan c + atan r, so
/// it is (c - atan c) + (t - c - r) + (r - atan r), t - c - r = r t c, all three >= 0. (The difference itself loses t/(t - atan t), up to 48)
pub fn t_minus_atan(t: D) -> D {
    // (t.1 < 0 can put t just below j/32: r is then -2^-53 at most, and harmless)
    let j = (t.0 * 32.0).floor().min(124.0);
    let c = j * 0.03125;
    let tc = t.mulf(c);
    let r = t.addf(-c).div(tc.addf(1.0));
    let q = r.sqr();
    // r - atan r = r^3 (1/3 - r^2/5 + ..), r <= 1/32: the terms left out are below 2^-108 of r^3
    d(T_MINUS_ATAN[j as usize]) + r * tc + r * q * horner_split(&INV_ODD[1..12], 5, -q)
}
/// x 2/pi modulo 4 as (q, f), |f| <= 1/2, for any finite x >= 0: Payne and Hanek's reduction with exact integers. The error of f
/// is below 2^-190 + 2^-105 |f| for x >= 2^-128: SPEC.md, "Derivations" 7
pub fn quarter_turns(x: f64) -> (i64, D) {
    if x == 0.0 {
        return (0, D::ZERO);
    }
    let (m, e) = frexp1(x);
    let m = (m * 4503599627370496.0) as u64; // (2^52: an integer of 53 bits)
    let e = e - 52; // (x = m 2^e)
    if e < -180 {
        let v = d(crate::tables::TWO_PI_INV).mulf(x);
        return (0, v);
    }
    // the words of 2/pi from bit `from` on (bits before weigh 4 or more after the product): e - 2 >= from
    let from = (e - 2).max(-192).div_euclid(64);
    let w = |i: i64| if i < 0 { 0u64 } else { TWO_OVER_PI.get(i as usize).copied().unwrap_or(0) };
    // p = m * (5 words) as 6 words, most significant first: value p 2^(e - 64 (from + 5))
    let mut p = [0u64; 6];
    let mut c = 0u128;
    for i in (0..5).rev() {
        c += m as u128 * w(from + i as i64) as u128;
        p[i + 1] = c as u64;
        c >>= 64;
    }
    p[0] = c as u64;
    // the point stands after bit (384 - (64 (from + 5) - e)) from the top
    let int = 384 - (64 * (from + 5) - e); // (between 66 and 130 for e >= -190: 64 + (e - 64 from))
    let bit = |i: i64| if (0..384).contains(&i) { p[(i / 64) as usize] >> (63 - i % 64) & 1 } else { 0 };
    let word = |i: i64| -> u64 {
        // (64 bits from bit i on)
        let (k, s) = (i.div_euclid(64), i.rem_euclid(64));
        let g = |k: i64| if (0..6).contains(&k) { p[k as usize] } else { 0 };
        if s == 0 { g(k) } else { g(k) << s | g(k + 1) >> (64 - s) }
    };
    let mut q = (bit(int - 2) << 1 | bit(int - 1)) as i64;
    let mut f = [word(int), word(int + 64), word(int + 128)];
    let neg = f[0] >> 63 == 1;
    if neg {
        q += 1;
        // two's complement: 1 - f
        let mut c = true;
        for v in f.iter_mut().rev() {
            let (a, b) = (!*v).overflowing_add(c as u64);
            *v = a;
            c = b;
        }
    }
    // (f as 192 bits after the point, to D)
    let mut z = 0;
    while z < 128 && f[0] >> 63 == 0 {
        let k = if f[0] == 0 { 64 } else { f[0].leading_zeros() };
        if k == 64 {
            f = [f[1], f[2], 0];
        } else {
            f = [f[0] << k | f[1] >> (64 - k), f[1] << k | f[2] >> (64 - k), f[2] << k];
        }
        z += k;
    }
    let top = (f[0] >> 11) as f64;
    let low = ((f[0] & 0x7ff) << 42 | f[1] >> 22) as f64;
    let v = D::quick(top * pow2(-53), low * pow2(-106)).scale(pow2(-(z as i64)));
    (q & 3, if neg { -v } else { v })
}
/// v modulo 4 as (q, f), |f| <= 1/2, for |v| < 2^51
pub fn split_quarters(v: D) -> (i64, D) {
    let n = nearest(v.0);
    let mut f = v.addf(-n);
    let mut q = n as i64;
    if f.0 > 0.5 {
        f = f.addf(-1.0);
        q += 1;
    } else if f.0 < -0.5 {
        f = f.addf(1.0);
        q -= 1;
    }
    (q & 3, f)
}

/// m 2^e, for products that leave the range of f64. m is 0, or 2^-500 < |m| < 2^500.
#[derive(Clone, Copy, Debug)]
pub struct X {
    pub m: D,
    pub e: i64,
}
impl X {
    pub const ZERO: X = X { m: D::ZERO, e: 0 };
    pub fn new(m: D, e: i64) -> X {
        if m.0 == 0.0 {
            return X::ZERO;
        }
        let k = ((m.0.to_bits() >> 52 & 0x7ff) as i64) - 1023;
        X { m: m.scale(pow2(-k / 2)).scale(pow2(-(k - k / 2))), e: e + k }
    }
    pub fn neg(self) -> X {
        X { m: -self.m, e: self.e }
    }
    /// (|o| in [2^-400, 2^400], or 0)
    pub fn mul(self, o: D) -> X {
        X { m: self.m * o, e: self.e }
    }
    pub fn mulx(self, o: X) -> X {
        X { m: self.m * o.m, e: self.e + o.e }
    }
    /// c/sqrt of a positive number
    pub fn rsqrt(self, c: D) -> X {
        let o = self.e & 1;
        X { m: c.div(self.m.scale(pow2(o)).sqrt()), e: -(self.e - o) / 2 }
    }
    /// 1/self as a double
    pub fn inv(self) -> f64 {
        1.0 / self.m.0 * pow2(-self.e)
    }
    /// The positive double x, times m
    pub fn of(x: f64, m: D) -> X {
        let (a, e) = frexp1(x);
        X { m: m.mulf(a), e }
    }
    /// Divided by the positive double x
    pub fn over(self, x: f64) -> X {
        let (a, e) = frexp1(x);
        X { m: self.m.div(D(a, 0.0)), e: self.e - e }
    }
    /// times exp(a)
    pub fn mul_exp(self, a: D) -> X {
        if a.0 == 0.0 {
            return self;
        }
        let (m, k) = exp(a);
        X { m: self.m * m, e: self.e + k }
    }
    pub fn add(self, o: X) -> X {
        if self.m.0 == 0.0 {
            return o;
        }
        if o.m.0 == 0.0 {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        if a.e - b.e > 900 {
            return a;
        }
        X::new(a.m + b.m.scale(pow2(b.e - a.e)), a.e)
    }
    /// Rounded once to f64: infinite past the largest finite double, gradual underflow below 2^-1022
    pub fn to_f64(self) -> f64 {
        let D(h, l) = self.m;
        if h == 0.0 {
            return 0.0 * h;
        }
        let k = ((h.to_bits() >> 52 & 0x7ff) as i64) - 1023;
        let t = self.e + k; // (2^t <= |value| < 2^(t+1))
        if t > 1024 {
            return f64::INFINITY.copysign(h);
        }
        if t < -1076 {
            return 0f64.copysign(h);
        }
        let (h, l) = (h * pow2(-k), l * pow2(-k));
        if t >= -1022 {
            let v = h + l;
            return v * pow2(t / 2) * pow2(t - t / 2);
        }
        // (subnormal: round at the unit 2^-1074, which is 2^(-1074-t) here, by adding 2^52 units; |h| is less than that)
        let c = pow2(-1074 - t + 52);
        let c = c.copysign(h);
        let (s, e) = two_sum(c, h);
        // (h was taken to the nearest unit, a tie to even; only at a tie can l change that)
        let mut r = s - c;
        if e.abs() * 2.0 == pow2(-1074 - t) && e * l > 0.0 {
            r += 2.0 * e;
        }
        // (r = 0 has lost its sign)
        ((r * pow2(-1074 - t).recip()) * f64::from_bits(1)).copysign(h)
    }
}
