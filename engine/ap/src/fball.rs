//! Fixed-width balls for lfun's inner loops: a midpoint m 2^e with m an i128
//! of at most PREC significant bits, and a radius (an f64 upper bound).  Every operation encloses its exact result: the
//! midpoint is computed exactly in a wider integer and truncated, the
//! truncation added to the radius, and the radii propagated as for
//! sagebrush-ball's Ball (|a| s + |b| r + r s for a product).  Radii are
//! f64 upper bounds: every radius operation is rounded to nearest and then
//! moved up by f64::next_up, which bounds the exact result from above for
//! non-negative operands (also across underflow, and overflow gives
//! infinity).  Midpoints use no floating point.  For working precisions up to PREC - 8 bits;
//! above that lfun keeps the BigInt balls.

use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

/// Significant bits kept in a midpoint.
pub const PREC: u32 = 120;

#[derive(Clone, Copy, Debug)]
pub struct FBall {
    m: i128,
    e: i64,
    r: f64,
}

/// 2^e as an f64 upper bound (the smallest subnormal below its range,
/// infinity above).
pub(crate) fn p2(e: i64) -> f64 {
    if e > 1023 {
        f64::INFINITY
    } else if e >= -1022 {
        f64::from_bits(((e + 1023) as u64) << 52)
    } else if e >= -1074 {
        f64::from_bits(1u64 << (e + 1074))
    } else {
        f64::from_bits(1)
    }
}

pub(crate) fn up_add(a: f64, b: f64) -> f64 {
    (a + b).next_up()
}

pub(crate) fn up_mul(a: f64, b: f64) -> f64 {
    (a * b).next_up()
}

/// |x| 2^e, rounded up: x's top 53 bits, plus one unit if any lower bit
/// is set (an exact double), times 2^(e + shift) (exact or rounded up).
fn up_abs(x: u128, e: i64) -> f64 {
    if x == 0 {
        return 0.0;
    }
    let b = bits(x);
    let (top, sh) = if b <= 53 {
        (x as u64, 0)
    } else {
        let k = b - 53;
        let t = (x >> k) as u64;
        (if x & ((1u128 << k) - 1) != 0 { t + 1 } else { t }, k as i64)
    };
    let ee = e + sh;
    let (e1, e2) = (ee / 2, ee - ee / 2);
    let v = top as f64; // exact: top <= 2^53
    if (-1000..=1000).contains(&ee) {
        // (one exact scaling: no rounding in range)
        v * p2(ee)
    } else {
        up_mul(up_mul(v, p2(e1)), p2(e2))
    }
}

/// A Mag as an f64 upper bound.
pub fn mag_up(m: Mag) -> f64 {
    if m.is_zero() {
        return 0.0;
    }
    if m.is_inf() {
        return f64::INFINITY;
    }
    match m.to_dyadic() {
        Some((mm, e)) => {
            use num_traits::ToPrimitive;
            up_abs(mm.to_u64().map(|x| x as u128).unwrap_or(u128::MAX), e)
        }
        None => f64::INFINITY,
    }
}

/// An f64 >= 0 as a Mag (exactly, or infinity).
pub fn to_mag(r: f64) -> Mag {
    if r == 0.0 {
        return Mag::ZERO;
    }
    if !r.is_finite() {
        return Mag::INF;
    }
    let bits = r.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i64;
    let frac = bits & ((1u64 << 52) - 1);
    let (mm, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    Mag::from_u128_up(mm as u128, e)
}

/// |x| as u128 (|x| < 2^127 always holds here).
fn uabs(x: i128) -> u128 {
    x.unsigned_abs()
}

/// A BigInt below 2^127 in magnitude as an i128 (by its two 64-bit halves).
fn to_i128(m: &BigInt) -> i128 {
    use num_traits::ToPrimitive;
    let neg = m.sign() == sagebrush_bigint::Sign::Minus;
    let a = if neg { -m } else { m.clone() };
    let hi = (&a >> 64u64).to_u64().expect("below 2^127");
    let lo = (&a - (BigInt::from(hi) << 64u64)).to_u64().expect("the low half");
    let u = ((hi as i128) << 64) | lo as i128;
    if neg {
        -u
    } else {
        u
    }
}

fn from_i128(x: i128) -> BigInt {
    let u = x.unsigned_abs();
    let b = (BigInt::from((u >> 64) as u64) << 64u64) + BigInt::from(u as u64);
    if x < 0 {
        -b
    } else {
        b
    }
}

fn bits(x: u128) -> u32 {
    128 - x.leading_zeros()
}

/// a * b as (hi, lo), exactly.
fn mul_wide(a: u128, b: u128) -> (u128, u128) {
    let (a1, a0) = (a >> 64, a & u64::MAX as u128);
    let (b1, b0) = (b >> 64, b & u64::MAX as u128);
    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;
    let mid = (p00 >> 64) + (p01 & u64::MAX as u128) + (p10 & u64::MAX as u128);
    let lo = (p00 & u64::MAX as u128) | (mid << 64);
    let hi = p11 + (p01 >> 64) + (p10 >> 64) + (mid >> 64);
    (hi, lo)
}

impl FBall {
    pub const ZERO: FBall = FBall { m: 0, e: 0, r: 0.0 };

    pub fn one() -> FBall {
        FBall { m: 1, e: 0, r: 0.0 }
    }

    pub fn from_i64(x: i64) -> FBall {
        FBall { m: x as i128, e: 0, r: 0.0 }.norm()
    }

    /// Truncates the midpoint to PREC bits (toward zero: the error is below
    /// one unit of the last place kept).
    fn norm(self) -> FBall {
        let b = bits(uabs(self.m));
        if b <= PREC {
            return self;
        }
        let k = b - PREC;
        let m = if self.m < 0 { -((-self.m) >> k) } else { self.m >> k };
        FBall { m, e: self.e + k as i64, r: up_add(self.r, p2(self.e + k as i64)) }
    }

    pub fn from_ball(x: &Ball) -> FBall {
        let (m, e) = x.mid();
        let b = m.bits();
        let (m, e, err) = if b <= PREC as u64 {
            (m, e, 0.0)
        } else {
            let k = b - PREC as u64;
            // (toward zero for both signs: |error| < 2^(e + k))
            let neg = m.sign() == sagebrush_bigint::Sign::Minus;
            let a = if neg { -&m } else { m.clone() };
            let q = &a >> k;
            (if neg { -q } else { q }, e + k as i64, p2(e + k as i64))
        };
        let mi = to_i128(&m);
        FBall { m: mi, e, r: up_add(mag_up(x.rad()), err) }
    }

    pub fn to_ball(&self) -> Ball {
        Ball::with_radius(from_i128(self.m), self.e, to_mag(self.r))
    }

    pub fn rad(&self) -> f64 {
        self.r
    }

    /// An upper bound for |x| over the ball.
    pub fn upper_abs(&self) -> f64 {
        up_add(up_abs(uabs(self.m), self.e), self.r)
    }

    pub fn neg(&self) -> FBall {
        FBall { m: -self.m, e: self.e, r: self.r }
    }

    pub fn add_error(&self, err: f64) -> FBall {
        FBall { m: self.m, e: self.e, r: up_add(self.r, err) }
    }

    pub fn add(&self, o: &FBall) -> FBall {
        if o.is_exact_zero() {
            return *self;
        }
        if self.m == 0 {
            return o.add_error(self.r);
        }
        if o.m == 0 {
            return self.add_error(o.r);
        }
        // hi: the one with the higher top bit; aligned so its midpoint fills
        // 126 bits (exact), lo shifted to the same exponent, exact unless it
        // reaches below it (then truncated: error below 2^e); the sum stays
        // below 2^127
        let top = |x: &FBall| bits(uabs(x.m)) as i64 + x.e;
        let (hi, lo) = if top(self) >= top(o) { (self, o) } else { (o, self) };
        let sh = 126 - bits(uabs(hi.m));
        let e = hi.e - sh as i64;
        let mh = hi.m << sh;
        let (ml, err) = if lo.e >= e {
            (lo.m << (lo.e - e) as u32, 0.0)
        } else {
            let k = (e - lo.e).min(127) as u32;
            let q = if lo.m < 0 { -((-lo.m) >> k) } else { lo.m >> k };
            (q, p2(e))
        };
        FBall { m: mh + ml, e, r: up_add(up_add(hi.r, lo.r), err) }.norm()
    }

    pub fn sub(&self, o: &FBall) -> FBall {
        self.add(&o.neg())
    }

    pub fn is_exact_zero(&self) -> bool {
        self.m == 0 && self.r == 0.0
    }

    pub fn mul(&self, o: &FBall) -> FBall {
        if self.is_exact_zero() || o.is_exact_zero() {
            return FBall::ZERO;
        }
        let (a, b) = (uabs(self.m), uabs(o.m));
        let neg = (self.m < 0) != (o.m < 0);
        let (hi, lo) = mul_wide(a, b);
        let pb = if hi == 0 { bits(lo) } else { 128 + bits(hi) };
        let k = pb.saturating_sub(PREC);
        let q = if k == 0 {
            lo
        } else if k >= 128 {
            hi >> (k - 128)
        } else {
            (lo >> k) | (hi << (128 - k))
        };
        let e = self.e + o.e + k as i64;
        let trunc = if k == 0 { 0.0 } else { p2(e) };
        let r = if self.r == 0.0 && o.r == 0.0 {
            trunc
        } else {
            up_add(up_add(up_add(up_mul(self.upper_abs_mid(), o.r), up_mul(o.upper_abs_mid(), self.r)), up_mul(self.r, o.r)), trunc)
        };
        FBall { m: if neg { -(q as i128) } else { q as i128 }, e, r }
    }

    fn upper_abs_mid(&self) -> f64 {
        up_abs(uabs(self.m), self.e)
    }

    /// x / k for an integer k != 0: (m 2^sh) / k truncated, with m 2^sh
    /// filling 126 bits, so the error is below one unit (2^(e-sh)); the
    /// radius divided by |k| (rounded up).
    pub fn div_i64(&self, k: i64) -> FBall {
        if self.m == 0 {
            return FBall { m: 0, e: self.e, r: (self.r / k.unsigned_abs() as f64).next_up() };
        }
        let sh = 126 - bits(uabs(self.m));
        let q = (self.m << sh) / k as i128;
        let e = self.e - sh as i64;
        let r = up_add((self.r / k.unsigned_abs() as f64).next_up(), p2(e));
        FBall { m: q, e, r }.norm()
    }

    pub fn mul_i64(&self, k: i64) -> FBall {
        self.mul(&FBall::from_i64(k))
    }
}

/// The operations lfun's fixed-width inner loops need, for FBall (an i128
/// midpoint, 120 bits) and FBall3 (three 64-bit limbs, 184 bits).
pub trait FNum: Copy + std::fmt::Debug + 'static {
    /// The largest working precision this width takes.
    const MAX_WP: u64;
    fn zero() -> Self;
    fn one() -> Self;
    fn from_i64(x: i64) -> Self;
    fn from_ball(x: &Ball) -> Self;
    fn to_ball(&self) -> Ball;
    fn add(&self, o: &Self) -> Self;
    fn neg(&self) -> Self;
    fn mul(&self, o: &Self) -> Self;
    fn div_i64(&self, k: i64) -> Self;
    fn add_error(&self, err: f64) -> Self;
    fn upper_abs(&self) -> f64;
    fn sub(&self, o: &Self) -> Self {
        self.add(&o.neg())
    }
    fn mul_i64(&self, k: i64) -> Self {
        self.mul(&Self::from_i64(k))
    }
}

impl FNum for FBall {
    const MAX_WP: u64 = PREC as u64 - 8;
    fn zero() -> Self {
        FBall::ZERO
    }
    fn one() -> Self {
        FBall::one()
    }
    fn from_i64(x: i64) -> Self {
        FBall::from_i64(x)
    }
    fn from_ball(x: &Ball) -> Self {
        FBall::from_ball(x)
    }
    fn to_ball(&self) -> Ball {
        FBall::to_ball(self)
    }
    fn add(&self, o: &Self) -> Self {
        FBall::add(self, o)
    }
    fn neg(&self) -> Self {
        FBall::neg(self)
    }
    fn mul(&self, o: &Self) -> Self {
        FBall::mul(self, o)
    }
    fn div_i64(&self, k: i64) -> Self {
        FBall::div_i64(self, k)
    }
    fn add_error(&self, err: f64) -> Self {
        FBall::add_error(self, err)
    }
    fn upper_abs(&self) -> f64 {
        FBall::upper_abs(self)
    }
}

// ------------------------------------------------------------ three limbs

/// Significant bits FBall3 keeps (of 192: headroom for alignment).
pub const PREC3: u32 = 184;

/// A ball with a midpoint (-1)^neg mag 2^e, mag three little-endian 64-bit
/// limbs of at most PREC3 bits, and an f64 radius rounded up: the same
/// rules as FBall, for working precisions FBall cannot reach.
#[derive(Clone, Copy, Debug)]
pub struct FBall3 {
    neg: bool,
    mag: [u64; 3],
    e: i64,
    r: f64,
}

type L3 = [u64; 3];

fn bits3(a: &L3) -> u32 {
    for i in (0..3).rev() {
        if a[i] != 0 {
            return 64 * i as u32 + 64 - a[i].leading_zeros();
        }
    }
    0
}

fn shr3(a: &L3, k: u32) -> L3 {
    if k >= 192 {
        return [0; 3];
    }
    let (w, b) = ((k / 64) as usize, k % 64);
    let mut out = [0u64; 3];
    for (i, o) in out.iter_mut().enumerate() {
        let j = i + w;
        if j < 3 {
            let lo = a[j] >> b;
            let hi = if b > 0 && j + 1 < 3 { a[j + 1] << (64 - b) } else { 0 };
            *o = lo | hi;
        }
    }
    out
}

/// a << k, for a shift that keeps the value below 2^192.
fn shl3(a: &L3, k: u32) -> L3 {
    if k == 0 {
        return *a;
    }
    let (w, b) = ((k / 64) as usize, k % 64);
    let mut out = [0u64; 3];
    for i in (0..3).rev() {
        if i >= w {
            let j = i - w;
            let hi = a[j] << b;
            let lo = if b > 0 && j >= 1 { a[j - 1] >> (64 - b) } else { 0 };
            out[i] = hi | lo;
        }
    }
    out
}

fn cmp3(a: &L3, b: &L3) -> std::cmp::Ordering {
    for i in (0..3).rev() {
        if a[i] != b[i] {
            return a[i].cmp(&b[i]);
        }
    }
    std::cmp::Ordering::Equal
}

fn add3(a: &L3, b: &L3) -> L3 {
    let mut out = [0u64; 3];
    let mut c = 0u128;
    for i in 0..3 {
        let s = a[i] as u128 + b[i] as u128 + c;
        out[i] = s as u64;
        c = s >> 64;
    }
    out
}

/// a - b for a >= b.
fn sub3(a: &L3, b: &L3) -> L3 {
    let mut out = [0u64; 3];
    let mut borrow = 0i128;
    for i in 0..3 {
        let d = a[i] as i128 - b[i] as i128 - borrow;
        if d < 0 {
            out[i] = (d + (1i128 << 64)) as u64;
            borrow = 1;
        } else {
            out[i] = d as u64;
            borrow = 0;
        }
    }
    out
}

/// |a| 2^e rounded up (the top 53 bits, plus one unit if any lower bit is set).
fn up_abs3(a: &L3, e: i64) -> f64 {
    let b = bits3(a);
    if b == 0 {
        return 0.0;
    }
    if b <= 53 {
        return up_abs(a[0] as u128, e);
    }
    let k = b - 53;
    let t = shr3(a, k)[0];
    let low_set = cmp3(&shl3(&shr3(a, k), k), a) != std::cmp::Ordering::Equal;
    up_abs(if low_set { t as u128 + 1 } else { t as u128 }, e + k as i64)
}

impl FBall3 {
    fn norm(mut self) -> FBall3 {
        let b = bits3(&self.mag);
        if b > PREC3 {
            let k = b - PREC3;
            self.mag = shr3(&self.mag, k);
            self.e += k as i64;
            self.r = up_add(self.r, p2(self.e));
        }
        self
    }

    fn is_exact_zero(&self) -> bool {
        self.mag == [0; 3] && self.r == 0.0
    }

    fn mid_abs(&self) -> f64 {
        up_abs3(&self.mag, self.e)
    }
}

impl FNum for FBall3 {
    const MAX_WP: u64 = PREC3 as u64 - 8;

    fn zero() -> Self {
        FBall3 { neg: false, mag: [0; 3], e: 0, r: 0.0 }
    }

    fn one() -> Self {
        FBall3 { neg: false, mag: [1, 0, 0], e: 0, r: 0.0 }
    }

    fn from_i64(x: i64) -> Self {
        FBall3 { neg: x < 0, mag: [x.unsigned_abs(), 0, 0], e: 0, r: 0.0 }
    }

    fn from_ball(x: &Ball) -> Self {
        use num_traits::ToPrimitive;
        let (m, e) = x.mid();
        let neg = m.sign() == sagebrush_bigint::Sign::Minus;
        let mut a = if neg { -&m } else { m.clone() };
        let b = a.bits();
        let (e, err) = if b > PREC3 as u64 {
            let k = b - PREC3 as u64;
            a = &a >> k;
            (e + k as i64, p2(e + k as i64))
        } else {
            (e, 0.0)
        };
        let l2 = (&a >> 128u64).to_u64().expect("below 2^192");
        let rest = &a - (BigInt::from(l2) << 128u64);
        let l1 = (&rest >> 64u64).to_u64().expect("the middle limb");
        let l0 = (&rest - (BigInt::from(l1) << 64u64)).to_u64().expect("the low limb");
        FBall3 { neg, mag: [l0, l1, l2], e, r: up_add(mag_up(x.rad()), err) }
    }

    fn to_ball(&self) -> Ball {
        let m = (BigInt::from(self.mag[2]) << 128u64) + (BigInt::from(self.mag[1]) << 64u64) + BigInt::from(self.mag[0]);
        Ball::with_radius(if self.neg { -m } else { m }, self.e, to_mag(self.r))
    }

    fn neg(&self) -> Self {
        FBall3 { neg: !self.neg, ..*self }
    }

    fn add_error(&self, err: f64) -> Self {
        FBall3 { r: up_add(self.r, err), ..*self }
    }

    fn upper_abs(&self) -> f64 {
        up_add(self.mid_abs(), self.r)
    }

    fn add(&self, o: &Self) -> Self {
        if o.is_exact_zero() {
            return *self;
        }
        if self.mag == [0; 3] {
            return o.add_error(self.r);
        }
        if o.mag == [0; 3] {
            return self.add_error(o.r);
        }
        let top = |x: &FBall3| bits3(&x.mag) as i64 + x.e;
        let (hi, lo) = if top(self) >= top(o) { (self, o) } else { (o, self) };
        // hi filled to 190 bits (exact); lo at the same exponent, exact unless
        // it reaches below it (truncated: error below 2^e); sums stay below 2^191
        let sh = 190 - bits3(&hi.mag);
        let e = hi.e - sh as i64;
        let mh = shl3(&hi.mag, sh);
        let (ml, err) = if lo.e >= e { (shl3(&lo.mag, (lo.e - e) as u32), 0.0) } else { (shr3(&lo.mag, (e - lo.e).min(192) as u32), p2(e)) };
        let r = up_add(up_add(hi.r, lo.r), err);
        let (neg, mag) = if hi.neg == lo.neg {
            (hi.neg, add3(&mh, &ml))
        } else if cmp3(&mh, &ml) != std::cmp::Ordering::Less {
            (hi.neg, sub3(&mh, &ml))
        } else {
            (lo.neg, sub3(&ml, &mh))
        };
        FBall3 { neg, mag, e, r }.norm()
    }

    fn mul(&self, o: &Self) -> Self {
        if self.is_exact_zero() || o.is_exact_zero() {
            return Self::zero();
        }
        // the six-limb product, exactly
        let mut p = [0u64; 6];
        for i in 0..3 {
            let mut c = 0u128;
            for j in 0..3 {
                let t = self.mag[i] as u128 * o.mag[j] as u128 + p[i + j] as u128 + c;
                p[i + j] = t as u64;
                c = t >> 64;
            }
            p[i + 3] = c as u64;
        }
        let mut pb = 0u32;
        for i in (0..6).rev() {
            if p[i] != 0 {
                pb = 64 * i as u32 + 64 - p[i].leading_zeros();
                break;
            }
        }
        let k = pb.saturating_sub(PREC3);
        // p >> k into three limbs
        let (w, b) = ((k / 64) as usize, k % 64);
        let mut q = [0u64; 3];
        for (i, qi) in q.iter_mut().enumerate() {
            let j = i + w;
            if j < 6 {
                let lo = p[j] >> b;
                let hi = if b > 0 && j + 1 < 6 { p[j + 1] << (64 - b) } else { 0 };
                *qi = lo | hi;
            }
        }
        let e = self.e + o.e + k as i64;
        let trunc = if k == 0 { 0.0 } else { p2(e) };
        let r = if self.r == 0.0 && o.r == 0.0 {
            trunc
        } else {
            up_add(up_add(up_add(up_mul(self.mid_abs(), o.r), up_mul(o.mid_abs(), self.r)), up_mul(self.r, o.r)), trunc)
        };
        FBall3 { neg: self.neg != o.neg, mag: q, e, r }
    }

    fn div_i64(&self, k: i64) -> Self {
        let d = k.unsigned_abs();
        let r0 = (self.r / d as f64).next_up();
        if self.mag == [0; 3] {
            return FBall3 { r: r0, ..*self };
        }
        // fill to 190 bits, then long division by d (truncated: error below
        // one unit, 2^e)
        let sh = 190 - bits3(&self.mag);
        let a = shl3(&self.mag, sh);
        let e = self.e - sh as i64;
        let mut q = [0u64; 3];
        let mut rem = 0u128;
        for i in (0..3).rev() {
            let cur = (rem << 64) | a[i] as u128;
            q[i] = (cur / d as u128) as u64;
            rem = cur % d as u128;
        }
        FBall3 { neg: self.neg != (k < 0), mag: q, e, r: up_add(r0, p2(e)) }.norm()
    }
}

/// A complex ball of two fixed-width balls.
#[derive(Clone, Copy, Debug)]
pub struct FC<T: FNum> {
    pub re: T,
    pub im: T,
}

impl<T: FNum> FC<T> {
    pub fn zero() -> Self {
        FC { re: T::zero(), im: T::zero() }
    }

    pub fn one() -> Self {
        FC { re: T::one(), im: T::zero() }
    }

    pub fn from_cball(z: &CBall) -> Self {
        FC { re: T::from_ball(&z.re), im: T::from_ball(&z.im) }
    }

    pub fn to_cball(&self) -> CBall {
        CBall::new(self.re.to_ball(), self.im.to_ball())
    }

    pub fn real(x: T) -> Self {
        FC { re: x, im: T::zero() }
    }

    pub fn add(&self, o: &Self) -> Self {
        FC { re: self.re.add(&o.re), im: self.im.add(&o.im) }
    }

    pub fn sub(&self, o: &Self) -> Self {
        FC { re: self.re.sub(&o.re), im: self.im.sub(&o.im) }
    }

    pub fn mul(&self, o: &Self) -> Self {
        let (a, b, c, d) = (&self.re, &self.im, &o.re, &o.im);
        FC { re: a.mul(c).sub(&b.mul(d)), im: a.mul(d).add(&b.mul(c)) }
    }

    pub fn scale(&self, k: &T) -> Self {
        FC { re: self.re.mul(k), im: self.im.mul(k) }
    }

    pub fn div_i64(&self, k: i64) -> Self {
        FC { re: self.re.div_i64(k), im: self.im.div_i64(k) }
    }

    pub fn add_error(&self, err: f64) -> Self {
        FC { re: self.re.add_error(err), im: self.im.add_error(err) }
    }

    /// An upper bound for |z|: |re| + |im|.
    pub fn upper_abs(&self) -> f64 {
        up_add(self.re.upper_abs(), self.im.upper_abs())
    }
}

/// The two-limb complex ball.
pub type FCBall = FC<FBall>;

#[cfg(test)]
mod tests {
    use super::*;

    /// A few hundred random operations: every FBall result contains the
    /// exact result (computed with BigInt balls at high precision from the
    /// same exact midpoints).
    #[test]
    fn operations_enclose_the_exact_results() {
        let mut seed = 0x9e37_79b9_7f4a_7c15u64;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        for _ in 0..400 {
            let mk = |r: u64, s: u64| {
                let m = ((r as i128) << 50) ^ (s as i128);
                let m = if r & 1 == 1 { -m } else { m };
                FBall { m, e: (s % 200) as i64 - 150, r: 0.0 }.norm()
            };
            let (a, b) = (mk(rnd(), rnd()), mk(rnd(), rnd()));
            let (ab, bb) = (a.to_ball(), b.to_ball());
            let wp = 1000;
            let k = (rnd() % 1000) as i64 + 1;
            let checks = [
                (a.add(&b), ab.add(&bb, wp)),
                (a.sub(&b), ab.sub(&bb, wp)),
                (a.mul(&b), ab.mul(&bb, wp)),
                (a.div_i64(k), ab.div_i64(k, wp)),
                (a.mul(&b).add(&a).mul(&b), ab.mul(&bb, wp).add(&ab, wp).mul(&bb, wp)),
            ];
            for (i, (f, x)) in checks.iter().enumerate() {
                assert!(f.to_ball().contains(x), "op {}: {:?} does not contain {}", i, f, x);
                // and is tight: within about 2^-110 relatively
                assert!(f.rad() <= f.upper_abs() * p2(-110) + p2(-400), "op {}: {:?}", i, f);
            }
        }
    }

    #[test]
    fn magnitude_bounds_are_upper_bounds() {
        let mut x = 0x1234_5678_9abc_def0_1357_9bdf_0246_8aceu128 >> 7;
        for i in 0..2000i64 {
            x = x.wrapping_mul(0x2545_f491_4f6c_dd1d) >> (i % 70) as u32;
            let e = (i * 37) % 2400 - 1200;
            let up = up_abs(x, e);
            assert!(to_mag(up) >= Mag::from_u128_down(x, e), "{} 2^{}: {}", x, e, up);
        }
        assert_eq!(up_abs(0, 5), 0.0);
        assert_eq!(up_abs(3, -1), 1.5);
    }

    #[test]
    fn conversions_round_trip_with_enclosure() {
        let x = Ball::from_i64(7).div_i64(3, 400);
        let f = FBall::from_ball(&x);
        assert!(f.to_ball().contains(&x));
        assert!(f.rad() <= p2(-115));
        // radii survive the conversions as upper bounds
        let y = Ball::from_i64(1).div_i64(3, 60);
        let g = FBall::from_ball(&y);
        assert!(g.to_ball().contains(&y));
        assert_eq!(to_mag(0.0), Mag::ZERO);
        assert!(mag_up(Mag::pow2(-1100)) > 0.0 && mag_up(Mag::pow2(2000)).is_infinite());
    }

    #[test]
    fn three_limb_operations_enclose_the_exact_results() {
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let mut rnd = || {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            seed
        };
        let wp = 2000;
        for _ in 0..400 {
            let mut mk = || {
                let m = (BigInt::from(rnd()) << 120u64) + (BigInt::from(rnd()) << 60u64) + BigInt::from(rnd());
                let m = if rnd() & 1 == 1 { -m } else { m };
                let e = (rnd() % 300) as i64 - 200;
                FBall3::from_ball(&Ball::exact(m, e))
            };
            let (a, b) = (mk(), mk());
            let (ab, bb) = (a.to_ball(), b.to_ball());
            let k = (rnd() % 100_000) as i64 + 1;
            let checks = [
                (a.add(&b), ab.add(&bb, wp)),
                (a.sub(&b), ab.sub(&bb, wp)),
                (a.mul(&b), ab.mul(&bb, wp)),
                (a.div_i64(k), ab.div_i64(k, wp)),
                (a.div_i64(-k), ab.div_i64(-k, wp)),
                (a.mul(&b).add(&a).mul(&b).sub(&a), ab.mul(&bb, wp).add(&ab, wp).mul(&bb, wp).sub(&ab, wp)),
            ];
            for (i, (f, x)) in checks.iter().enumerate() {
                assert!(f.to_ball().contains(x), "op {}: {:?} does not contain {}", i, f, x);
                assert!(f.r <= f.upper_abs() * p2(-170) + p2(-600), "op {}: {:?}", i, f);
            }
        }
        // limb helpers at the boundaries
        let x = [u64::MAX, u64::MAX, (1u64 << 60) - 1];
        assert_eq!(bits3(&x), 188);
        assert_eq!(shr3(&shl3(&x, 3), 3), x);
        assert_eq!(sub3(&add3(&x, &x), &x), x);
    }
}
