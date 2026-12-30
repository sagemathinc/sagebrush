//! Pairs of doubles and exp, log, sin/cos, atan2 on them. The steps are those of
//! [JMP] M. Joldes, J.-M. Muller, V. Popescu, ACM TOMS 44(2), 2017 (hal-01351529v3),
//! [ORO] T. Ogita, S. M. Rump, S. Oishi, SIAM J. Sci. Comput. 26(6), 2005, 1955-1988,
//! [LLMPR] V. Lefevre, N. Louvet, J.-M. Muller, J. Picot, L. Rideau, ACM TOMS 49(1), 2023 (hal-03482567v2);
//! u = 2^-53, the bounds are the papers', without underflow and overflow.
//! Only + - * / and sqrt of f64 are used (and fma if the build has it), so results don't depend on the machine.
use crate::tables as T;
use std::ops::{Add, Div, Mul, Neg, Sub};

/// h + l, |l| <= ulp(h)/2. A relative error of a few 2^-104 per operation, for results away from the ends of the range.
#[derive(Clone, Copy, Debug)]
pub struct Dd {
    pub h: f64,
    pub l: f64,
}
pub const fn dd(x: (f64, f64)) -> Dd {
    Dd { h: x.0, l: x.1 }
}
pub const ZERO: Dd = Dd { h: 0.0, l: 0.0 };
pub const ONE: Dd = Dd { h: 1.0, l: 0.0 };

/// TwoSum, [ORO] Algorithm 3.1: a + b = x + y exactly, x = fl(a + b).
#[inline(always)]
pub fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let x = a + b;
    let z = x - a;
    let y = (a - (x - z)) + (b - z);
    (x, y)
}
/// Fast2Sum, [JMP] Algorithm 1: the same if a = 0, b = 0 or a's exponent is at least b's.
#[inline(always)]
fn quick(a: f64, b: f64) -> Dd {
    let s = a + b;
    let z = s - a;
    Dd { h: s, l: b - z }
}
/// TwoProductFMA, [ORO] Algorithm 3.5: a b = x + y exactly, x = fl(a b), if nothing underflows.
#[cfg(target_feature = "fma")]
#[inline(always)]
pub fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    (x, a.mul_add(b, -x))
}
/// Split, [ORO] Algorithm 3.2: a = x + y with at most 26 bits in each; factor = 2^27 + 1.
#[cfg(not(target_feature = "fma"))]
#[inline(always)]
fn split(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let x = c - (c - a);
    (x, a - x)
}
/// TwoProduct, [ORO] Algorithm 3.3: a b = x + y exactly, x = fl(a b), for |a|, |b| < 2^995 and a product above 2^-969 (there the
/// same value as the fma form).
#[cfg(not(target_feature = "fma"))]
#[inline(always)]
pub fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let x = a * b;
    let (a1, a2) = split(a);
    let (b1, b2) = split(b);
    let y = a2 * b2 - (((x - a1 * b1) - a2 * b1) - a1 * b2);
    (x, y)
}
impl Dd {
    #[inline(always)]
    pub fn new(x: f64) -> Dd {
        Dd { h: x, l: 0.0 }
    }
    #[inline(always)]
    pub fn f64(self) -> f64 {
        self.h + self.l
    }
    /// DWTimesFP2, [JMP] Algorithm 8: relative error at most 3u^2.
    #[inline(always)]
    pub fn mul_f(self, y: f64) -> Dd {
        let (ch, c1) = two_prod(self.h, y);
        let c2 = self.l * y;
        let c3 = c1 + c2;
        quick(ch, c3)
    }
    /// DWTimesFP1, [JMP] Algorithm 7: relative error at most 1.5u^2 + 4u^3.
    #[inline(always)]
    fn mul_f1(self, y: f64) -> Dd {
        let (ch, c1) = two_prod(self.h, y);
        let c2 = self.l * y;
        let t = quick(ch, c2);
        let t2 = t.l + c1;
        quick(t.h, t2)
    }
    /// DWPlusFP, [JMP] Algorithm 4: relative error at most 2u^2.
    #[inline(always)]
    pub fn add_f(self, y: f64) -> Dd {
        let (sh, sl) = two_sum(self.h, y);
        let v = self.l + sl;
        quick(sh, v)
    }
    /// DWDivFP3, [JMP] Algorithm 15: relative error at most 3u^2.
    #[inline(always)]
    pub fn div_f(self, y: f64) -> Dd {
        let th = self.h / y;
        let (ph, pl) = two_prod(th, y);
        let dh = self.h - ph;
        let dt = dh - pl;
        let d = dt + self.l;
        let tl = d / y;
        quick(th, tl)
    }
    pub fn sqr(self) -> Dd {
        self * self
    }
    /// times 2^k exactly, for |k| < 1000 and no underflow
    pub fn scale(self, k: i32) -> Dd {
        let s = pow2(k);
        Dd { h: self.h * s, l: self.l * s }
    }
    pub fn abs(self) -> Dd {
        if self.h < 0.0 { -self } else { self }
    }
}
impl Neg for Dd {
    type Output = Dd;
    #[inline(always)]
    fn neg(self) -> Dd {
        Dd { h: -self.h, l: -self.l }
    }
}
/// AccurateDWPlusDW, [JMP] Algorithm 6: relative error at most 3u^2/(1 - 4u).
impl Add for Dd {
    type Output = Dd;
    #[inline(always)]
    fn add(self, y: Dd) -> Dd {
        let (sh, sl) = two_sum(self.h, y.h);
        let (th, tl) = two_sum(self.l, y.l);
        let c = sl + th;
        let v = quick(sh, c);
        let w = tl + v.l;
        quick(v.h, w)
    }
}
impl Sub for Dd {
    type Output = Dd;
    #[inline(always)]
    fn sub(self, b: Dd) -> Dd {
        self + (-b)
    }
}
/// DWTimesDW1, [JMP] Algorithm 10: relative error at most 7u^2.
impl Mul for Dd {
    type Output = Dd;
    #[inline(always)]
    fn mul(self, y: Dd) -> Dd {
        let (ch, c1) = two_prod(self.h, y.h);
        let t1 = self.h * y.l;
        let t2 = self.l * y.h;
        let c2 = t1 + t2;
        let c3 = c1 + c2;
        quick(ch, c3)
    }
}
/// DWDivDW2, [JMP] Algorithm 17: relative error at most 15u^2 + 56u^3.
impl Div for Dd {
    type Output = Dd;
    #[inline(always)]
    fn div(self, y: Dd) -> Dd {
        let th = self.h / y.h;
        let r = y.mul_f1(th);
        let ph = self.h - r.h;
        let dl = self.l - r.l;
        let d = ph + dl;
        let tl = d / y.h;
        quick(th, tl)
    }
}
/// SQRTDWtoDW, [LLMPR] Algorithm 8: relative error at most (25/8) u^2 (Theorem 3.6); 0 for x <= 0. Its line 5, x.h - s^2 with one rounding by
/// fma, is done with [ORO]'s product, s^2 = p + e: x.h - p is exact (Sterbenz), and so is the rest, as the remainder of a rounded
/// root is a double; so the value is the same.
pub fn sqrt(x: Dd) -> Dd {
    if x.h <= 0.0 {
        return ZERO;
    }
    let s = x.h.sqrt();
    let (p, e) = two_prod(s, s);
    let r1 = (x.h - p) - e;
    let r2 = x.l + r1;
    let sl = r2 / (2.0 * s);
    quick(s, sl)
}

/// 2^k for -1022 <= k <= 1023 (clamped)
#[inline(always)]
pub fn pow2(k: i32) -> f64 {
    f64::from_bits(((k.clamp(-1022, 1023) + 1023) as u64) << 52)
}
/// x 2^k with one rounding (the scaled value is rounded once, at the last step), for any k.
pub fn ldexp(x: f64, k: i32) -> f64 {
    if (-1021..=1023).contains(&k) && (x == 0.0 || (x * pow2(k)).abs() >= f64::MIN_POSITIVE) {
        return x * pow2(k);
    }
    if k > 0 {
        let k = k.min(3000);
        let a = k / 3;
        return x * pow2(a) * pow2(a) * pow2(k - 2 * a);
    }
    // (up to the last factor nothing is subnormal: x's exponent is brought to 0 first)
    let (m, e) = frexp(x);
    let k = (k.max(-5000)) + e;
    if k < -1080 { 0.0 * x } else if k < -1000 { m * pow2(k + 200) * pow2(-200) } else { m * pow2(k) }
}
/// (h + l) 2^k as one f64: h + l is rounded once if the result is normal.
pub fn round_scaled(a: Dd, k: i32) -> f64 {
    ldexp(a.h + a.l, k)
}
/// x = m 2^e with 1 <= |m| < 2; (x, 0) for 0, inf, NaN.
pub fn frexp(x: f64) -> (f64, i32) {
    let b = x.to_bits();
    let e = ((b >> 52) & 0x7ff) as i32;
    if e == 0x7ff || x == 0.0 {
        return (x, 0);
    }
    if e == 0 {
        let (m, k) = frexp(x * pow2(64));
        return (m, k - 64);
    }
    (f64::from_bits((b & !(0x7ff << 52)) | (1023 << 52)), e - 1023)
}

/// e^(x + xl) = v 2^k, for |x| <= 20000 (so that n L1 is exact; the callers' bound): v to about 2^-65 (v.h + v.l), v in [0.99, 2.01].
pub fn exp_fast(x: f64, xl: f64) -> (Dd, i32) {
    let n = (x * T::INV_LN2_64[0]).round_ties_even();
    let (h, l) = two_sum(x - n * T::LN2_64[0], -n * T::LN2_64[1]);
    let l = l + (xl - n * T::LN2_64[2]);
    let i = n as i64;
    let (t, k) = (dd(T::EXP2[(i & 63) as usize]), (i >> 6) as i32);
    // e^r - 1 - r, r = h + l, |r| <= 0.0055
    let q = h * h * (0.5 + h * (1.0 / 6.0 + h * (1.0 / 24.0 + h * (1.0 / 120.0 + h * (1.0 / 720.0)))));
    let r = quick(h, l + l * h + q);
    let p = t * r;
    (t + p, k)
}
/// The same to about 2^-100. For |x| > 20000 (1, +-60000): no double, and no product of two, keeps that from overflow or 0.
pub fn exp(x: Dd) -> (Dd, i32) {
    if x.h.abs() > 20000.0 {
        return (ONE, if x.h > 0.0 { 60000 } else { -60000 });
    }
    let n = (x.h * T::INV_LN2_64[0]).round_ties_even();
    let r = x.add_f(-n * T::LN2_64[0]) - dd((T::LN2_64[1], T::LN2_64[2])).mul_f(n);
    let i = n as i64;
    let (t, k) = (dd(T::EXP2[(i & 63) as usize]), (i >> 6) as i32);
    let mut s = dd(T::INV_FACT[12]);
    for j in (1..12).rev() {
        s = s * r + dd(T::INV_FACT[j]);
    }
    (t + t * (s * r), k)
}

/// exp for |x| <= 4e8 without that limit, to about (1 + |x|) 2^-104.
pub fn exp_wide(x: Dd) -> (Dd, i32) {
    let n = (x.h / T::LN2.0).round_ties_even();
    if !(n.abs() < 6e8) {
        return (ONE, if x.h > 0.0 { 600_000_000 } else { -600_000_000 });
    }
    let (v, k) = exp(x - dd(T::LN2).mul_f(n));
    (v, k + n as i32)
}

/// 1/k, k >= 1
#[inline(always)]
pub fn inv(k: usize) -> Dd {
    match T::INV.get(k) {
        Some(&v) => dd(v),
        None => ONE / Dd::new(k as f64),
    }
}

/// log(1 + r) for |r| < 0.0082, relatively accurate.
fn log1p_small(r: Dd) -> Dd {
    let mut s = dd(T::INV[16]);
    for j in (1..16).rev() {
        s = dd(T::INV[j]) - s * r;
    }
    s * r
}
/// x = 2^e c^-1 (1 + r): (e, index, r), x > 0 finite
#[inline(always)]
fn log_reduce(x: f64) -> (f64, usize, Dd) {
    let (m, e) = frexp(x);
    let i = ((m.to_bits() >> 45) & 127) as usize;
    let (p, q) = two_prod(m, T::LN_C[i]);
    let e = if i >= 53 { e + 1 } else { e };
    (e as f64, i, quick(p - 1.0, q))
}
/// log x for finite x > 0, relatively accurate to about 2^-100 (also next to 1).
pub fn log(x: f64) -> Dd {
    let (e, i, r) = log_reduce(x);
    let t = dd(T::LN_L[i]) + log1p_small(r);
    if e == 0.0 { t } else { dd(T::LN2).mul_f(e) + t }
}
/// log x to about 2^-68, relatively accurate next to 1 too.
pub fn log_fast(x: f64) -> Dd {
    let (e, i, r) = log_reduce(x);
    let h = r.h;
    let (p, q) = two_prod(h, h);
    let t = h * p * (1.0 / 3.0 - h * (0.25 - h * (0.2 - h * (1.0 / 6.0 - h * (1.0 / 7.0 - h * (0.125 - h / 9.0))))));
    let (s, u) = two_sum(h, -0.5 * p);
    let w = quick(s, u + (r.l - 0.5 * q - r.l * h + t));
    if e == 0.0 && T::LN_L[i].0 == 0.0 { w } else { dd(T::LN2).mul_f(e) + dd(T::LN_L[i]) + w }
}
/// log of a pair, x.h > 0 finite.
pub fn log_dd(x: Dd) -> Dd {
    // (in units of 2^e, so that x.l isn't subnormal garbage)
    let r = Dd::new(x.l) / Dd::new(x.h);
    log(x.h) + (r - r.sqr().mul_f(0.5))
}
/// log(1 + u) for u.h > -0.5, relatively accurate.
pub fn log1p(u: Dd) -> Dd {
    if u.h.abs() < 0.0078 { log1p_small(u) } else { log_dd(u.add_f(1.0)) }
}

/// atan2(y, x) for |x|, |y| in [2^-900, 2^900] or one of them 0, not both.
pub fn atan2(y: Dd, x: Dd) -> Dd {
    let (ay, ax) = (y.abs(), x.abs());
    let swap = ay.h > ax.h;
    let t = if swap { ax / ay } else { ay / ax };
    let j = (t.h * 16.0).round_ties_even();
    let c = j / 16.0;
    let u = t.add_f(-c) / t.mul_f(c).add_f(1.0);
    let v = u.sqr();
    let mut s = dd(T::INV[23]);
    for k in (0..11).rev() {
        s = dd(T::INV[2 * k + 1]) - s * v;
    }
    let mut a = dd(T::ATAN[(j as usize).min(16)]) + s * u;
    if swap {
        a = dd(T::PI_2) - a;
    }
    if x.h < 0.0 {
        a = dd(T::PI) - a;
    }
    if y.h < 0.0 { -a } else { a }
}

/// x = q pi/2 + r, |r| <= pi/4 (1 + tiny): (q mod 4, r), r relatively accurate to about 2^-100; any finite x >= 0.
fn reduce(x: f64) -> (u32, Dd) {
    if x < 0.785 {
        return (0, Dd::new(x));
    }
    if x < 1e6 {
        let n = (x * T::INV_PI_2[0]).round_ties_even();
        let (p, q) = two_prod(n, T::PI_2.0);
        // (x - p is exact)
        let r = Dd::new(x - p).add_f(-q) - dd(two_prod(n, T::PI_2.1));
        return ((n as u64 & 3) as u32, r.add_f(-n * T::PI_2_TAIL.0));
    }
    // Payne and Hanek (1983): x = m 2^s with an integer m < 2^53, s = e - 52. Of 2/pi's bits those of weight 2^(2-s) and more
    // give multiples of 4 and are skipped; the next 256 leave an error below 2^(53 - 254).
    let (f, e) = frexp(x);
    let m = (f.to_bits() & ((1 << 52) - 1)) | (1 << 52);
    let s = e - 52; // -33 .. 971
    // word i covers the weights 2^(-64 i - 1) .. 2^(-64 i - 64)
    let skip = (s - 2).max(0) as usize;
    let (w, b) = (skip / 64, skip % 64);
    let at = |i: usize| T::TWO_OVER_PI.get(i).copied().unwrap_or(0);
    let g = |i: usize| if b == 0 { at(w + i) } else { at(w + i) << b | at(w + i + 1) >> (64 - b) };
    // y = m * (0.g0 g1 g2 g3) 2^(s - skip), wanted mod 4
    let mut p = [0u64; 5];
    let mut c = 0u128;
    for i in (0..4).rev() {
        c += g(i) as u128 * m as u128;
        p[i + 1] = c as u64;
        c >>= 64;
    }
    p[0] = c as u64;
    // shift left by s - skip (2 when s >= 2, else s) so that p[0] is the integer part
    let sh = s - skip as i32;
    if sh > 0 {
        for i in 0..5 {
            p[i] = p[i] << sh | p.get(i + 1).copied().unwrap_or(0) >> (64 - sh);
        }
    } else if sh < 0 {
        for i in (0..5).rev() {
            p[i] = p[i] >> -sh | if i > 0 { p[i - 1] << (64 + sh) } else { 0 };
        }
    }
    let mut q = p[0];
    let neg = p[1] >> 63 == 1;
    if neg {
        q = q.wrapping_add(1);
        let mut carry = true;
        for i in (1..5).rev() {
            let (v, o) = (!p[i]).overflowing_add(carry as u64);
            p[i] = v;
            carry = o;
        }
    }
    // the fraction p[1..5] / 2^256: 32 bits at a time, exactly, from the smallest
    let mut r = ZERO;
    for i in (1..5).rev() {
        let u = pow2(-64 * i as i32);
        r = Dd::new((p[i] >> 32) as f64 * 4294967296.0 * u).add_f((p[i] & 0xffff_ffff) as f64 * u) + r;
    }
    let r = r * dd(T::PI_2);
    ((q & 3) as u32, if neg { -r } else { r })
}
/// The two values at |x| = q pi/2 + r, r = neg ? -(..) : +(..), from those at |r|.
#[inline(always)]
fn turn(x: f64, q: u32, neg: bool, s: Dd, c: Dd) -> (Dd, Dd) {
    let s = if neg { -s } else { s };
    let (s, c) = match q {
        0 => (s, c),
        1 => (c, -s),
        2 => (-s, -c),
        _ => (-c, s),
    };
    (if x < 0.0 { -s } else { s }, c)
}
/// (sin x, cos x) for any finite x, each to about 2^-63 of itself.
pub fn sincos_fast(x: f64) -> (Dd, Dd) {
    let (q, r) = reduce(x.abs());
    let ar = r.abs();
    let j = (ar.h * (32.0 / T::PI.0)).round_ties_even();
    let t = if j == 0.0 { ar } else { ar - dd(T::PI).mul_f(j / 32.0) };
    let v = t.h * t.h;
    let a = quick(t.h, t.l + t.h * v * (-1.0 / 6.0 + v * (1.0 / 120.0 - v * (1.0 / 5040.0 - v * (1.0 / 362880.0)))));
    let (p, e) = two_prod(t.h, t.h);
    let b = quick(1.0, -0.5 * p);
    let b = quick(b.h, b.l + (v * v * (1.0 / 24.0 - v * (1.0 / 720.0 - v * (1.0 / 40320.0))) - 0.5 * e - t.h * t.l));
    let j = (j as usize).min(8);
    let (sj, cj) = (dd(T::SIN[j]), dd(T::COS[j]));
    let (s, c) = if j == 0 { (a, b) } else { (sj * b + cj * a, cj * b - sj * a) };
    turn(x, q, r.h < 0.0, s, c)
}
/// (sin x, cos x) for any finite x, each relatively accurate to about 2^-98.
pub fn sincos(x: f64) -> (Dd, Dd) {
    let (q, r) = reduce(x.abs());
    let ar = r.abs();
    let j = (ar.h * (32.0 / T::PI.0)).round_ties_even();
    let t = if j == 0.0 { ar } else { ar - dd(T::PI).mul_f(j / 32.0) };
    let v = t.sqr();
    let (mut a, mut b) = (dd(T::INV_FACT[17]), dd(T::INV_FACT[16]));
    for k in (0..8).rev() {
        a = dd(T::INV_FACT[2 * k + 1]) - a * v;
        b = dd(T::INV_FACT[2 * k]) - b * v;
    }
    let a = a * t;
    let j = (j as usize).min(8);
    let (sj, cj) = (dd(T::SIN[j]), dd(T::COS[j]));
    let (s, c) = if j == 0 { (a, b) } else { (sj * b + cj * a, cj * b - sj * a) };
    turn(x, q, r.h < 0.0, s, c)
}

/// A complex pair of pairs.
#[derive(Clone, Copy, Debug)]
pub struct Cd {
    pub re: Dd,
    pub im: Dd,
}
impl Cd {
    pub const ZERO: Cd = Cd { re: ZERO, im: ZERO };
    pub const ONE: Cd = Cd { re: ONE, im: ZERO };
    #[inline(always)]
    pub fn new(x: f64, y: f64) -> Cd {
        Cd { re: Dd::new(x), im: Dd::new(y) }
    }
    pub fn real(x: Dd) -> Cd {
        Cd { re: x, im: ZERO }
    }
    #[inline(always)]
    pub fn mul_d(self, a: Dd) -> Cd {
        Cd { re: self.re * a, im: self.im * a }
    }
    pub fn mul_f(self, a: f64) -> Cd {
        Cd { re: self.re.mul_f(a), im: self.im.mul_f(a) }
    }
    pub fn scale(self, k: i32) -> Cd {
        Cd { re: self.re.scale(k), im: self.im.scale(k) }
    }
    /// times i
    pub fn i(self) -> Cd {
        Cd { re: -self.im, im: self.re }
    }
    /// max(|re|, |im|): |z| to within sqrt 2
    #[inline(always)]
    pub fn size(self) -> f64 {
        self.re.h.abs().max(self.im.h.abs())
    }
    #[inline(always)]
    pub fn recip(self) -> Cd {
        let n = Dd { h: 1.0, l: 0.0 } / (self.re.sqr() + self.im.sqr());
        Cd { re: self.re * n, im: -(self.im * n) }
    }
}
impl Neg for Cd {
    type Output = Cd;
    fn neg(self) -> Cd {
        Cd { re: -self.re, im: -self.im }
    }
}
impl Add for Cd {
    type Output = Cd;
    #[inline(always)]
    fn add(self, b: Cd) -> Cd {
        Cd { re: self.re + b.re, im: self.im + b.im }
    }
}
impl Sub for Cd {
    type Output = Cd;
    #[inline(always)]
    fn sub(self, b: Cd) -> Cd {
        Cd { re: self.re - b.re, im: self.im - b.im }
    }
}
impl Mul for Cd {
    type Output = Cd;
    #[inline(always)]
    fn mul(self, b: Cd) -> Cd {
        Cd { re: self.re * b.re - self.im * b.im, im: self.re * b.im + self.im * b.re }
    }
}
/// log z for z != 0 with |z| in [2^-1000, 2^900] (principal; im = +-0 on the negative axis counts by its sign);
/// relatively accurate in each part, also next to 1.
pub fn clog(z: Cd) -> Cd {
    let (_, e) = frexp(z.size());
    // (near 1 nothing is scaled; elsewhere the scaled |z|^2 is in [1, 8))
    let near = (z.re.h * z.re.h + z.im.h * z.im.h - 1.0).abs() < 0.25;
    let re = if near {
        let u = z.re.add_f(-1.0) * z.re.add_f(1.0) + z.im.sqr();
        log1p(u).mul_f(0.5)
    } else {
        // (in two steps, as 2^-e may not be a double)
        let w = z.scale(-(e / 2)).scale(e / 2 - e);
        log_dd(w.re.sqr() + w.im.sqr()).mul_f(0.5) + dd(T::LN2).mul_f(e as f64)
    };
    let w = z.scale(-(e / 2)).scale(e / 2 - e);
    let mut im = if w.im.h.abs() < 1e-290 && w.re.h != 0.0 {
        // (the quotient could lose its low part: only its size matters)
        let t = z.im.h / z.re.h.abs();
        if z.re.h > 0.0 { Dd::new(t.abs()) } else { dd(T::PI) - Dd::new(t.abs()) }
    } else {
        atan2(w.im.abs(), w.re)
    };
    if z.im.h.is_sign_negative() {
        im = -im;
    }
    Cd { re, im }
}
