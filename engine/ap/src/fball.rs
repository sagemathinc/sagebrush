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

#[derive(Clone, Copy, Debug)]
pub struct FCBall {
    pub re: FBall,
    pub im: FBall,
}

impl FCBall {
    pub const ZERO: FCBall = FCBall { re: FBall::ZERO, im: FBall::ZERO };

    pub fn one() -> FCBall {
        FCBall { re: FBall::one(), im: FBall::ZERO }
    }

    pub fn from_cball(z: &CBall) -> FCBall {
        FCBall { re: FBall::from_ball(&z.re), im: FBall::from_ball(&z.im) }
    }

    pub fn to_cball(&self) -> CBall {
        CBall::new(self.re.to_ball(), self.im.to_ball())
    }

    pub fn real(x: FBall) -> FCBall {
        FCBall { re: x, im: FBall::ZERO }
    }

    pub fn add(&self, o: &FCBall) -> FCBall {
        FCBall { re: self.re.add(&o.re), im: self.im.add(&o.im) }
    }

    pub fn sub(&self, o: &FCBall) -> FCBall {
        FCBall { re: self.re.sub(&o.re), im: self.im.sub(&o.im) }
    }

    pub fn neg(&self) -> FCBall {
        FCBall { re: self.re.neg(), im: self.im.neg() }
    }

    pub fn mul(&self, o: &FCBall) -> FCBall {
        let (a, b, c, d) = (&self.re, &self.im, &o.re, &o.im);
        FCBall { re: a.mul(c).sub(&b.mul(d)), im: a.mul(d).add(&b.mul(c)) }
    }

    pub fn scale(&self, k: &FBall) -> FCBall {
        FCBall { re: self.re.mul(k), im: self.im.mul(k) }
    }

    pub fn div_i64(&self, k: i64) -> FCBall {
        FCBall { re: self.re.div_i64(k), im: self.im.div_i64(k) }
    }

    pub fn add_error(&self, err: f64) -> FCBall {
        FCBall { re: self.re.add_error(err), im: self.im.add_error(err) }
    }

    /// An upper bound for |z|: |re| + |im| (no square root).
    pub fn upper_abs(&self) -> f64 {
        up_add(self.re.upper_abs(), self.im.upper_abs())
    }
}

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
}
