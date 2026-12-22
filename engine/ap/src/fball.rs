//! Fixed-width balls for lfun's inner loops: a midpoint m 2^e with m an i128
//! of at most PREC significant bits, and a radius (sagebrush-ball's Mag, an
//! upper bound rounded up).  Every operation encloses its exact result: the
//! midpoint is computed exactly in a wider integer and truncated, the
//! truncation added to the radius, and the radii propagated as for
//! sagebrush-ball's Ball (|a| s + |b| r + r s for a product).  No
//! floating-point arithmetic.  For working precisions up to PREC - 8 bits;
//! above that lfun keeps the BigInt balls.

use sagebrush_ball::{Ball, CBall, Mag};
use sagebrush_bigint::BigInt;

/// Significant bits kept in a midpoint.
pub const PREC: u32 = 120;

#[derive(Clone, Copy, Debug)]
pub struct FBall {
    m: i128,
    e: i64,
    r: Mag,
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
    pub const ZERO: FBall = FBall { m: 0, e: 0, r: Mag::ZERO };

    pub fn one() -> FBall {
        FBall { m: 1, e: 0, r: Mag::ZERO }
    }

    pub fn from_i64(x: i64) -> FBall {
        FBall { m: x as i128, e: 0, r: Mag::ZERO }.norm()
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
        FBall { m, e: self.e + k as i64, r: self.r.add(Mag::pow2(self.e + k as i64)) }
    }

    pub fn from_ball(x: &Ball) -> FBall {
        let (m, e) = x.mid();
        let b = m.bits();
        let (m, e, err) = if b <= PREC as u64 {
            (m, e, Mag::ZERO)
        } else {
            let k = b - PREC as u64;
            // (toward zero for both signs: |error| < 2^(e + k))
            let neg = m.sign() == sagebrush_bigint::Sign::Minus;
            let a = if neg { -&m } else { m.clone() };
            let q = &a >> k;
            (if neg { -q } else { q }, e + k as i64, Mag::pow2(e + k as i64))
        };
        let mi = to_i128(&m);
        FBall { m: mi, e, r: x.rad().add(err) }
    }

    pub fn to_ball(&self) -> Ball {
        Ball::with_radius(from_i128(self.m), self.e, self.r)
    }

    pub fn rad(&self) -> Mag {
        self.r
    }

    pub fn upper_abs(&self) -> Mag {
        Mag::from_u128_up(uabs(self.m), self.e).add(self.r)
    }

    pub fn neg(&self) -> FBall {
        FBall { m: -self.m, e: self.e, r: self.r }
    }

    pub fn add_error(&self, err: Mag) -> FBall {
        FBall { m: self.m, e: self.e, r: self.r.add(err) }
    }

    pub fn add(&self, o: &FBall) -> FBall {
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
            (lo.m << (lo.e - e) as u32, Mag::ZERO)
        } else {
            let k = (e - lo.e).min(127) as u32;
            let q = if lo.m < 0 { -((-lo.m) >> k) } else { lo.m >> k };
            (q, Mag::pow2(e))
        };
        FBall { m: mh + ml, e, r: hi.r.add(lo.r).add(err) }.norm()
    }

    pub fn sub(&self, o: &FBall) -> FBall {
        self.add(&o.neg())
    }

    pub fn mul(&self, o: &FBall) -> FBall {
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
        let trunc = if k == 0 { Mag::ZERO } else { Mag::pow2(e) };
        let r = self.upper_abs_mid().mul(o.r).add(o.upper_abs_mid().mul(self.r)).add(self.r.mul(o.r)).add(trunc);
        FBall { m: if neg { -(q as i128) } else { q as i128 }, e, r }
    }

    fn upper_abs_mid(&self) -> Mag {
        Mag::from_u128_up(uabs(self.m), self.e)
    }

    /// x / k for an integer k != 0: (m 2^sh) / k truncated, with m 2^sh
    /// filling 126 bits, so the error is below one unit (2^(e-sh)); the
    /// radius divided by |k| (rounded up).
    pub fn div_i64(&self, k: i64) -> FBall {
        if self.m == 0 {
            return FBall { m: 0, e: self.e, r: self.r.div_u64(k.unsigned_abs()) };
        }
        let sh = 126 - bits(uabs(self.m));
        let q = (self.m << sh) / k as i128;
        let e = self.e - sh as i64;
        let r = self.r.div_u64(k.unsigned_abs()).add(Mag::pow2(e));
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

    pub fn add_error(&self, err: Mag) -> FCBall {
        FCBall { re: self.re.add_error(err), im: self.im.add_error(err) }
    }

    pub fn upper_abs(&self) -> Mag {
        let (a, b) = (self.re.upper_abs(), self.im.upper_abs());
        a.mul(a).add(b.mul(b)).sqrt()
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
                FBall { m, e: (s % 200) as i64 - 150, r: Mag::ZERO }.norm()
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
                assert!(f.rad() <= f.upper_abs().mul_2exp(-110).add(Mag::pow2(-400)), "op {}: {:?}", i, f);
            }
        }
    }

    #[test]
    fn conversions_round_trip_with_enclosure() {
        let x = Ball::from_i64(7).div_i64(3, 400);
        let f = FBall::from_ball(&x);
        assert!(f.to_ball().contains(&x));
        assert!(f.rad() <= Mag::pow2(-115));
    }
}
