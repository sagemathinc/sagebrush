//! `Db`: a double-double midpoint with a radius in f64. `S`: a `Db` times a power of two, so that nothing in the
//! calculation overflows or underflows. Every operation encloses the exact result (SPEC.md, "Rounding").
use crate::dd::Dw;
use crate::tables::*;

/// u^2 = 2^-106; the relative errors of the operations on `Dw` (dd.rs) are below 4, 6 and 10 of them.
const UU: f64 = 1.232595164407831e-32;
/// 1 + 2^-48: covers the roundings of a radius.
const UP: f64 = 1.0 + 3.552713678800501e-15;
/// Products and quotients below this size may have lost their low part.
const TINY: f64 = 1.1832913578315177e-271; // 2^-900

pub fn pow2(k: i64) -> f64 {
    if k < -1074 {
        0.0
    } else if k < -1022 {
        f64::from_bits(1u64 << (k + 1074))
    } else if k <= 1023 {
        f64::from_bits(((k + 1023) as u64) << 52)
    } else {
        f64::INFINITY
    }
}

/// The real numbers within `r` of `m`. A NaN or infinite radius means "nothing known".
#[derive(Clone, Copy, Debug)]
pub struct Db {
    pub m: Dw,
    pub r: f64,
}

impl Db {
    pub const ONE: Db = Db { m: Dw::ONE, r: 0.0 };
    /// A constant of tables.rs (off by at most 2^-106 of itself).
    pub fn c(m: Dw) -> Db {
        Db { m, r: m.hi.abs() * (2.0 * UU) }
    }
    pub fn f(x: f64) -> Db {
        Db { m: Dw::from_f64(x), r: 0.0 }
    }
    pub fn widen(self, r: f64) -> Db {
        Db { m: self.m, r: (self.r + r) * UP }
    }
    pub fn neg(self) -> Db {
        Db { m: self.m.neg(), r: self.r }
    }
    #[inline]
    pub fn add(self, o: Db) -> Db {
        let m = self.m.add(o.m);
        Db { m, r: (self.r + o.r + m.hi.abs() * (4.0 * UU)) * UP }
    }
    pub fn sub(self, o: Db) -> Db {
        self.add(o.neg())
    }
    #[inline]
    pub fn add_f(self, x: f64) -> Db {
        let m = self.m.add_f64(x);
        Db { m, r: (self.r + m.hi.abs() * (4.0 * UU)) * UP }
    }
    #[inline]
    fn small(self, exact_zero: bool) -> Db {
        if self.m.hi.abs() < TINY && !exact_zero { Db { m: self.m, r: (self.r + 2.0 * TINY) * UP } } else { self }
    }
    fn is_zero(self) -> bool {
        self.m.hi == 0.0 && self.r == 0.0
    }
    #[inline]
    pub fn mul(self, o: Db) -> Db {
        let m = self.m.mul(o.m);
        let (a, b) = (self.m.hi.abs(), o.m.hi.abs());
        Db { m, r: (a * o.r + b * self.r + self.r * o.r + a * b * (8.0 * UU)) * UP }.small(self.is_zero() || o.is_zero())
    }
    #[inline]
    pub fn mul_f(self, x: f64) -> Db {
        let m = self.m.mul_f64(x);
        Db { m, r: (self.r * x.abs() + m.hi.abs() * (4.0 * UU)) * UP }.small(self.is_zero() || x == 0.0)
    }
    #[inline]
    pub fn div(self, o: Db) -> Db {
        let m = self.m.div(o.m);
        let (q, b) = (m.hi.abs(), o.m.hi.abs());
        // |x/y - a/b| <= (r + |a/b| s) / (|b| - s); the lower bound of |b| - s is taken 2^-40 smaller
        let low = b * (1.0 - 9.1e-13) - o.r;
        if !(low > 0.0) {
            return Db { m: Dw::ZERO, r: f64::INFINITY };
        }
        Db { m, r: ((self.r + q * o.r * (1.0 + 1e-15)) / low + q * (12.0 * UU)) * UP }.small(self.is_zero())
    }
    /// times 2^k (|k| <= 1000)
    pub fn shl(self, k: i32) -> Db {
        Db { m: self.m.mul_pow2(k), r: self.r * pow2(k as i64) }
    }
}

/// `m` 2^`e`. Exponents stay within about 2^40.
#[derive(Clone, Copy, Debug)]
pub struct S {
    pub m: Db,
    pub e: i64,
}

fn exponent(x: f64) -> i64 {
    // floor(log2 x) for normal x (all it is used for); subnormal and 0: -1023
    ((x.to_bits() >> 52) & 0x7ff) as i64 - 1023
}

impl S {
    pub const ZERO: S = S { m: Db { m: Dw::ZERO, r: 0.0 }, e: 0 };
    pub const NOTHING: S = S { m: Db { m: Dw::ZERO, r: f64::INFINITY }, e: 0 };
    /// Any finite double, exactly.
    pub fn f(x: f64) -> S {
        // (scaled so that `mul_pow2` stays within its range of exponents)
        if x.abs() < 1e-200 {
            S::d(Db::f(x * pow2(600))).shl(-600)
        } else if x.abs() > 1e200 {
            S::d(Db::f(x * pow2(-600))).shl(600)
        } else {
            S::d(Db::f(x))
        }
    }
    /// m brought to a midpoint (or radius, if larger) in [1, 2)
    pub fn d(m: Db) -> S {
        S { m, e: 0 }.norm()
    }
    pub fn c(m: Dw) -> S {
        S::d(Db::c(m))
    }
    fn norm(self) -> S {
        if self.m.r.is_nan() {
            return S::NOTHING; // (0 times unknown; `max` below would drop the NaN and leave an exact 0)
        }
        let a = self.m.m.hi.abs().max(self.m.r);
        if a == 0.0 {
            return S::ZERO;
        }
        if !(a <= f64::MAX) || !(self.m.r <= f64::MAX) || self.e.abs() > 1 << 40 {
            return S::NOTHING;
        }
        // (values here lie in [2^-1000, 2^1000]: operands are normalized; anything smaller keeps its exponent)
        let k = exponent(a).max(-900);
        let r = if self.m.r > 0.0 { (self.m.r * pow2(-k)).max(f64::MIN_POSITIVE) } else { 0.0 };
        S { m: Db { m: self.m.m.mul_pow2(-k as i32), r }, e: self.e + k }
    }
    pub fn neg(self) -> S {
        S { m: self.m.neg(), e: self.e }
    }
    pub fn shl(self, k: i64) -> S {
        S { m: self.m, e: self.e + k }
    }
    pub fn mul(self, o: S) -> S {
        S { m: self.m.mul(o.m), e: self.e + o.e }.norm()
    }
    pub fn sqr(self) -> S {
        self.mul(self)
    }
    pub fn div(self, o: S) -> S {
        S { m: self.m.div(o.m), e: self.e - o.e }.norm()
    }
    pub fn add(self, o: S) -> S {
        if self.m.is_zero() {
            return o;
        }
        if o.m.is_zero() {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > 300 {
            // |b| < (2 + 2) 2^b.e
            return S { m: a.m.widen(pow2((2 - d).max(-1000))), e: a.e }.norm();
        }
        S { m: a.m.add(b.m.shl(-d as i32)), e: a.e }.norm()
    }
    pub fn sub(self, o: S) -> S {
        self.add(o.neg())
    }
    /// Add an unknown value of size at most r (r is itself a bound held in an S with radius 0 or not).
    pub fn widen(self, r: S) -> S {
        let top = S { m: Db { m: Dw::ZERO, r: (r.m.m.hi.abs() * (1.0 + 1e-15) + r.m.r) * UP }, e: r.e };
        if r.m.is_zero() { self } else { self.add(top) }
    }
    /// The value as a `Db`: below 2^-400 only "within 2^-398 of 0", above 2^400 nothing.
    pub fn db(self) -> Db {
        if self.m.is_zero() {
            self.m
        } else if self.e < -400 {
            Db { m: Dw::ZERO, r: pow2(-398) }
        } else if self.e > 400 {
            S::NOTHING.m
        } else {
            self.m.shl(self.e as i32)
        }
    }
    /// 1 or -1 where the sign is certain, else 0.
    pub fn sign(self) -> i32 {
        if self.m.m.hi.abs() * (1.0 - 1e-15) > self.m.r { if self.m.m.hi > 0.0 { 1 } else { -1 } } else { 0 }
    }
    pub fn is_zero(self) -> bool {
        self.m.is_zero()
    }
}

/// a_0 + a_1 x + ... for constants of tables.rs
pub fn horner(a: &[Dw], x: Db) -> Db {
    let mut s = Db::f(0.0);
    for (i, &c) in a.iter().rev().enumerate() {
        s = if i == 0 { Db::c(c) } else { s.mul(x).add(Db::c(c)) };
    }
    s
}

/// e^x. For |x| >= 2^30 the exponent is held at 2^31 or -2^31: far outside the doubles, and of the right side of 1.
pub fn exp(x: S) -> S {
    if x.is_zero() {
        return S::d(Db::ONE);
    }
    if x.e >= 30 && x.sign() != 0 {
        return S { m: Db::ONE, e: x.sign() as i64 * (1 << 31) };
    }
    let a = x.db();
    if !(a.r < 0.01) {
        return S::NOTHING;
    }
    let k = (a.m.hi / LN2.hi).round();
    let s = a.sub(Db::c(LN2).mul_f(k)).shl(-4);
    // |s| <= 0.36/16 (|a| < 2^30, so a/log 2 is rounded by at most 2^-22): the terms from s^15/15! on are below 2^-120
    if !(s.m.hi.abs() + s.r <= 0.0225) {
        return S::NOTHING;
    }
    let mut v = horner(&INVFACT[..15], s).widen(7.6e-37);
    for _ in 0..4 {
        v = v.mul(v);
    }
    S { m: v, e: k as i64 }.norm()
}

/// 1 - e^-x for x >= 0, with a small relative error however small x is.
pub fn one_minus_exp_neg(x: S) -> S {
    let a = x.db();
    if !(a.r < 0.001) {
        return S::NOTHING;
    }
    if !(a.m.hi >= -0.35) {
        return S::NOTHING;
    }
    if a.m.hi > 0.35 {
        return S::d(Db::ONE).sub(exp(x.neg()));
    }
    // x (1 - x/2! + x^2/3! - ...), 22 terms; the rest is below 0.36^22/23! < 2^-106
    x.mul(S::d(horner(&INVFACT[1..23], a.neg()).widen(7e-33)))
}

/// (cos t, sin t); the sine has a small relative error for small t. None for |t| >= 2^20.
pub fn cos_sin(t: S) -> Option<(S, S)> {
    if t.is_zero() {
        return Some((S::d(Db::ONE), S::ZERO));
    }
    if t.e >= 20 {
        return None;
    }
    let a = t.db();
    let k = (a.m.hi / PIO2.hi).round();
    let (r, rs) = if k == 0.0 { (a, t) } else { let r = a.sub(Db::c(PIO2).mul_f(k)); (r, S::d(r)) };
    reduced(r, rs, k)
}

/// The same for t = 2 x y with x and y exact doubles, x = a 2^i, y = b 2^j, 1 <= a, b < 2, 10 <= i + j < 50, so that
/// 2^11 <= t < 2^52 (else as `cos_sin`).
pub fn cos_sin_large(x: S, y: S) -> Option<(S, S)> {
    let e = x.e + y.e;
    if x.m.r != 0.0 || y.m.r != 0.0 || x.m.m.lo != 0.0 || y.m.m.lo != 0.0 || !(10..50).contains(&e) {
        return cos_sin(x.mul(y).shl(1));
    }
    let (r, k) = reduce_large(Dw::from_product(x.m.m.hi * pow2(e + 1), y.m.m.hi));
    reduced(r, S::d(r), k)
}

/// (r, k) with t = p = r + k pi/2 and |r| <= pi/4 + 2^-48, for a product p of two doubles, 2^11 <= p < 2^52 (SPEC.md,
/// "Reduction by pi/2").
pub fn reduce_large(p: Dw) -> (Db, f64) {
    // p - k pi/2 with pi/2 = P0 + P1 + P2 + (below 2^-160), for an integer k within 1.2 of 2p/pi: the leading parts differ by less
    // than a factor of 2, so their difference is exact
    let minus = |k: f64| {
        let q = PIO2_3.map(|c| Dw::from_product(k, c));
        let mut r = Db::f(p.hi - q[0].hi);
        for v in [p.lo, -q[0].lo, -q[1].hi, -q[1].lo, -q[2].hi] {
            r = r.add_f(v);
        }
        // k 2^-160 and q[2].lo, each below 2^-106
        r.widen(2.6e-32)
    };
    // near p = 2^52 the doubles about 2p/pi are 1/2 apart: this k can be the second nearest integer, or the third
    let k = (p.hi / PIO2.hi).round();
    let r = minus(k);
    let j = (r.m.hi / PIO2.hi).round();
    if j == 0.0 { (r, k) } else { (minus(k + j), k + j) }
}

/// The largest |r| for which the sums of `reduced` are proved.
const REDUCED: f64 = 0.79;

/// (cos, sin) of r + k pi/2; rs = r. None, never a wrong radius, if r isn't reduced.
pub fn reduced(r: Db, rs: S, k: f64) -> Option<(S, S)> {
    if !(r.r < 0.001) || !(r.m.hi.abs() <= REDUCED) {
        return None;
    }
    let q = r.mul(r).neg();
    // |r| <= 0.792: the first terms left out are r^30/30! and r^30/31! (relative to r), below 3.5e-36, and the series alternate
    let mut c = Db::c(INVFACT[28]);
    let mut s = Db::c(INVFACT[29]);
    for j in (0..14).rev() {
        c = c.mul(q).add(Db::c(INVFACT[2 * j]));
        s = s.mul(q).add(Db::c(INVFACT[2 * j + 1]));
    }
    let (c, s) = (S::d(c.widen(6e-36)), rs.mul(S::d(s.widen(6e-36))));
    Some(match (k as i64).rem_euclid(4) {
        0 => (c, s),
        1 => (s.neg(), c),
        2 => (c.neg(), s.neg()),
        _ => (s, c.neg()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use num_traits::Signed;
    use sagebrush_ball::{Ball, Mag};
    use sagebrush_bigint::BigInt;

    /// All numbers here are integers over 2^K: nothing is rounded.
    const K: u64 = 1200;

    /// x 2^K, for any finite double
    fn int(x: f64) -> BigInt {
        let e = (x.to_bits() >> 52) & 0x7ff;
        let part = (x.to_bits() & ((1 << 52) - 1)) as i64;
        let v = if e == 0 { BigInt::from(part) << (K - 1074) } else { BigInt::from(part | 1 << 52) << (K + e - 1075) };
        if x < 0.0 { -v } else { v }
    }
    fn mid(d: Db) -> BigInt {
        int(d.m.hi) + int(d.m.lo)
    }
    /// the smallest and the largest number of the ball
    fn ends(d: Db) -> [BigInt; 2] {
        [mid(d) - int(d.r), mid(d) + int(d.r)]
    }
    fn holds(d: Db, x: &BigInt) -> bool {
        (x - mid(d)).abs() <= int(d.r)
    }
    struct Random(u64);
    impl Random {
        /// uniform in [0, 1)
        fn unit(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (self.0 >> 11) as f64 / 9007199254740992.0
        }
        /// a double of size 2^e
        fn double(&mut self, e: i64) -> f64 {
            (1.0 + self.unit()) * pow2(e) * if self.unit() < 0.5 { -1.0 } else { 1.0 }
        }
        /// two full words of size 2^e; the radius is 0 or `r` times that size
        fn ball(&mut self, e: i64, r: f64) -> Db {
            let hi = self.double(e);
            Db { m: Dw::from_sum(hi, hi * pow2(-53) * (self.unit() - 0.5)), r: r * pow2(e) }
        }
    }

    /// Each operation by itself: what it gives for the ends of its operands lies in its ball. With exact operands the radius is that
    /// of the operation's own rounding; the last sizes lose the low words of products and quotients.
    #[test]
    fn every_operation_encloses() {
        let mut g = Random(3);
        for _ in 0..200 {
            for r in [0.0, pow2(-100), pow2(-50), 0.01] {
                for (i, j) in [(0, 0), (3, -2), (-40, 13), (-470, -480), (-500, -530), (-530, -540)] {
                    let (a, b, x) = (g.ball(i, r), g.ball(j, r), g.double(j));
                    let what = format!("{a:?} {b:?} {x:e}");
                    let (add, sub, mul, by) = (a.add(b), a.sub(b), a.mul(b), a.mul_f(x));
                    let (over, more) = (a.div(Db { m: b.m.mul_pow2(-2 * j as i32), r: b.r * pow2(-2 * j) }), a.add_f(x));
                    for p in ends(a) {
                        for q in ends(b) {
                            assert!(holds(add, &(&p + &q)), "sum: {what}");
                            assert!(holds(sub, &(&p - &q)), "difference: {what}");
                            // p q and the ball, both over 2^2K
                            assert!((&p * &q - (mid(mul) << K)).abs() <= int(mul.r) << K, "product: {what}");
                            // p/(q 2^-2j) = v with abs(v - m) <= r
                            let (n, q) = (&p << K, if j < 0 { &q << (-2 * j) as u64 } else { &q >> (2 * j) as u64 });
                            assert!((n - mid(over) * &q).abs() <= int(over.r) * q.abs(), "quotient: {what}");
                        }
                        assert!(holds(more, &(&p + int(x))), "sum with a double: {what}");
                        assert!((&p * int(x) - (mid(by) << K)).abs() <= int(by.r) << K, "product with a double: {what}");
                    }
                }
            }
        }
    }

    #[test]
    fn constants_and_tiny_values_enclose() {
        // pi/2 with 54 bits more; the rest is below 2^-160
        let more = PIO2_3.iter().fold(BigInt::from(0), |s, c| s + int(*c));
        for rest in [-pow2(-160), pow2(-160)] {
            assert!(holds(Db::c(PIO2), &(&more + int(rest))));
        }
        // a part of size 2^e, far below the sums it goes into
        for e in [-399, -400, -401, -402, -500, -1000] {
            for x in [1.5, -1.9375] {
                assert!(holds(S::f(x).shl(e).db(), &int(x * pow2(e))), "{x} {e}");
            }
        }
        assert_eq!(S::f(1.5).shl(401).db().r, f64::INFINITY);
    }

    /// A ball of the slow path keeps its radius and what its midpoint loses.
    #[test]
    fn balls_of_the_slow_path_are_enclosed() {
        let mut g = Random(4);
        for bits in [20u64, 53, 100, 110, 111, 150, 400] {
            for radius in [None, Some(-30i64), Some(-90), Some(-120), Some(-300)] {
                for _ in 0..50 {
                    let words = (0..8).fold(BigInt::from(1), |s, _| (s << 53u64) + BigInt::from((g.unit() * pow2(53)) as i64));
                    let m = words >> (425 - bits);
                    let m = if g.unit() < 0.5 { -m } else { m };
                    let b = Ball::exact(m.clone(), -(bits as i64));
                    let b = radius.map_or(b.clone(), |q| b.add_error(Mag::pow2(q)));
                    let r = radius.map_or(BigInt::from(0), |q| BigInt::from(1) << (K as i64 + q) as u64);
                    let (m, s) = (m << (K - bits), crate::slow::to_s(&b).db());
                    assert!(holds(s, &(&m - &r)) && holds(s, &(&m + &r)), "{b} {s:?}");
                }
            }
        }
    }
}
