//! (From the pack nu.sf-faddeeva, shortened; new: `sqrt`, `Num`, `Cx`.)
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
    /// Nothing known: a radius or midpoint that is infinite or NaN.
    #[inline]
    pub fn unknown(self) -> bool {
        !(self.r <= f64::MAX && self.m.hi.abs() <= f64::MAX && self.m.lo.abs() <= f64::MAX)
    }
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
    /// The square root (NaN, nothing known, unless the number is certainly positive).
    pub fn sqrt(self) -> Db {
        let a = self.m.hi;
        if !(a * (1.0 - 1e-15) > self.r) || !(a < f64::MAX) {
            return if self.is_zero() { self } else { Db { m: Dw::ZERO, r: f64::INFINITY } };
        }
        let m = self.m.sqrt();
        // |sqrt(a + d) - sqrt(a)| = |d|/(sqrt(a + d) + sqrt(a)) <= r/sqrt(a)
        Db { m, r: (self.r / m.hi * (1.0 + 1e-15) + m.hi * (4.0 * UU)) * UP }
    }
    /// times 2^k (|k| <= 1000)
    pub fn shl(self, k: i32) -> Db {
        let m = self.m.mul_pow2(k);
        // (2^-1022 more where a radius or a part of the midpoint may have been rounded below the normal numbers)
        let low = |v: f64, w: f64| v != 0.0 && w.abs() < f64::MIN_POSITIVE;
        let r = self.r * pow2(k as i64);
        Db { m, r: if low(self.r, r) || low(self.m.hi, m.hi) || low(self.m.lo, m.lo) { r + f64::MIN_POSITIVE } else { r } }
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
        // (first: `max` passes over a NaN, and an unknown value, such as 0 * infinity, must not become an exact 0)
        if self.m.unknown() || self.e.abs() > 1 << 40 {
            return S::NOTHING;
        }
        let a = self.m.m.hi.abs().max(self.m.r);
        if a == 0.0 {
            return S::ZERO;
        }
        // (values here lie in [2^-1000, 2^1000]: operands are normalized; anything smaller keeps its exponent)
        let k = exponent(a).max(-900);
        // (|k| <= 1000 is what `shl` can do; the largest doubles need two steps)
        let m = if k > 1000 { self.m.shl(-1000).shl((1000 - k) as i32) } else { self.m.shl(-k as i32) };
        S { m, e: self.e + k }
    }
    pub fn neg(self) -> S {
        S { m: self.m.neg(), e: self.e }
    }
    pub fn shl(self, k: i64) -> S {
        // (an unknown value stays in the one form that `db` and `add` know)
        if self.m.unknown() {
            return S::NOTHING;
        }
        S { m: self.m, e: self.e + k }
    }
    pub fn mul(self, o: S) -> S {
        if self.m.unknown() || o.m.unknown() {
            return S::NOTHING;
        }
        S { m: self.m.mul(o.m), e: self.e + o.e }.norm()
    }
    pub fn sqr(self) -> S {
        self.mul(self)
    }
    pub fn div(self, o: S) -> S {
        if self.m.unknown() || o.m.unknown() {
            return S::NOTHING;
        }
        S { m: self.m.div(o.m), e: self.e - o.e }.norm()
    }
    pub fn sqrt(self) -> S {
        if self.m.unknown() {
            return S::NOTHING;
        }
        let odd = self.e & 1;
        S { m: self.m.shl(odd as i32).sqrt(), e: (self.e - odd) / 2 }.norm()
    }
    pub fn add(self, o: S) -> S {
        // (first: below, an exact 0 and a term far smaller are passed over)
        if self.m.unknown() || o.m.unknown() {
            return S::NOTHING;
        }
        if self.m.is_zero() {
            return o;
        }
        if o.m.is_zero() {
            return self;
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d > 300 {
            // |b| < 8 2^b.e: midpoint and radius are below 2, or, from `widen`, the radius alone below 4 and a rounding
            return S { m: a.m.widen(pow2((3 - d).max(-1000))), e: a.e }.norm();
        }
        S { m: a.m.add(b.m.shl(-d as i32)), e: a.e }.norm()
    }
    pub fn sub(self, o: S) -> S {
        self.add(o.neg())
    }
    /// Add an unknown value of size at most r (r is itself a bound held in an S with radius 0 or not).
    pub fn widen(self, r: S) -> S {
        let top = S { m: Db { m: Dw::ZERO, r: (r.m.m.hi.abs() * (1.0 + 1e-15) + r.m.r) * UP }, e: r.e };
        if r.m.is_zero() && !self.m.unknown() { self } else { self.add(top) }
    }
    /// The value as a `Db`: below 2^-400 only "within 2^-398 of 0", above 2^400 nothing.
    pub fn db(self) -> Db {
        if self.m.unknown() {
            S::NOTHING.m
        } else if self.m.is_zero() {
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
        if !self.m.unknown() && self.m.m.hi.abs() * (1.0 - 1e-15) > self.m.r { if self.m.m.hi > 0.0 { 1 } else { -1 } } else { 0 }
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

/// e^x. For |x| of 2^30 and more the exponent is held at 2^31 or -2^31: far outside the doubles, and of the right side of 1.
pub fn exp(x: S) -> S {
    if x.is_zero() {
        return S::d(Db::ONE);
    }
    // (a radius up to half the midpoint: then |x| >= 2^(e-1); only the sign being certain says nothing about the size)
    if x.e >= 30 && x.sign() != 0 && x.m.r <= 0.5 * x.m.m.hi.abs() {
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

/// (cos t, sin t); the sine has a small relative error for small t. None for |t| >= 2^42.
pub fn cos_sin(t: S) -> Option<(S, S)> {
    if t.is_zero() {
        return Some((S::d(Db::ONE), S::ZERO));
    }
    if t.e >= 42 {
        return None;
    }
    let a = t.db();
    // (the quotient is off by less than 2^42 2^-52, so |r| < pi/4 + 0.0016; `reduced` refuses anything above 0.79)
    let k = (a.m.hi / PIO2.hi).round();
    let (r, rs) = if k == 0.0 { (a, t) } else { let r = a.sub(Db::c(PIO2).mul_f(k)); (r, S::d(r)) };
    reduced(r, rs, k)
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

/// What the series need of a number: `Db` (fast, for parts of ordinary size) and `S` (any size).
pub trait Num: Copy {
    const ZERO: Self;
    fn c(m: Dw) -> Self;
    fn from_s(s: S) -> Self;
    fn s(self) -> S;
    fn neg(self) -> Self;
    fn add(self, o: Self) -> Self;
    fn mul(self, o: Self) -> Self;
    /// add an unknown value of size at most r
    fn widen(self, r: S) -> Self;
    fn is_zero(self) -> bool;
}
impl Num for Db {
    const ZERO: Db = Db { m: Dw::ZERO, r: 0.0 };
    fn c(m: Dw) -> Db {
        Db::c(m)
    }
    fn from_s(s: S) -> Db {
        s.db()
    }
    fn s(self) -> S {
        S::d(self)
    }
    fn neg(self) -> Db {
        Db::neg(self)
    }
    #[inline]
    fn add(self, o: Db) -> Db {
        Db::add(self, o)
    }
    #[inline]
    fn mul(self, o: Db) -> Db {
        Db::mul(self, o)
    }
    fn widen(self, r: S) -> Db {
        let a = (r.m.m.hi.abs() + r.m.r) * (1.0 + 1e-15);
        // (a < 5: at the smallest exponent the bound is rounded up to 2^-1000)
        Db::widen(self, if r.is_zero() { 0.0 } else { a * pow2(r.e.max(-1000)) })
    }
    #[inline]
    fn is_zero(self) -> bool {
        Db::is_zero(self)
    }
}
impl Num for S {
    const ZERO: S = S::ZERO;
    fn c(m: Dw) -> S {
        S::c(m)
    }
    fn from_s(s: S) -> S {
        s
    }
    fn s(self) -> S {
        self
    }
    fn neg(self) -> S {
        S::neg(self)
    }
    fn add(self, o: S) -> S {
        S::add(self, o)
    }
    fn mul(self, o: S) -> S {
        S::mul(self, o)
    }
    fn widen(self, r: S) -> S {
        S::widen(self, r)
    }
    fn is_zero(self) -> bool {
        S::is_zero(self)
    }
}

/// A complex number. A part that is exactly 0 stays so, and costs nothing.
#[derive(Clone, Copy, Debug)]
pub struct Cx<T> {
    pub re: T,
    pub im: T,
}
pub type C = Cx<S>;

impl<T: Num> Cx<T> {
    pub const ZERO: Cx<T> = Cx { re: T::ZERO, im: T::ZERO };
    pub fn new(re: T, im: T) -> Cx<T> {
        Cx { re, im }
    }
    pub fn real(re: T) -> Cx<T> {
        Cx { re, im: T::ZERO }
    }
    #[inline]
    pub fn mul(self, o: Cx<T>) -> Cx<T> {
        if o.im.is_zero() {
            return self.scale(o.re);
        }
        if self.im.is_zero() {
            return o.scale(self.re);
        }
        Cx { re: self.re.mul(o.re).add(self.im.mul(o.im).neg()), im: self.re.mul(o.im).add(self.im.mul(o.re)) }
    }
    #[inline]
    pub fn scale(self, k: T) -> Cx<T> {
        Cx { re: self.re.mul(k), im: if self.im.is_zero() { self.im } else { self.im.mul(k) } }
    }
    pub fn add(self, o: Cx<T>) -> Cx<T> {
        Cx { re: self.re.add(o.re), im: if o.im.is_zero() { self.im } else { self.im.add(o.im) } }
    }
    pub fn neg(self) -> Cx<T> {
        Cx { re: self.re.neg(), im: self.im.neg() }
    }
    pub fn conj(self) -> Cx<T> {
        Cx { re: self.re, im: self.im.neg() }
    }
    pub fn i(self) -> Cx<T> {
        Cx { re: self.im.neg(), im: self.re }
    }
    pub fn from_c(c: C) -> Cx<T> {
        Cx { re: T::from_s(c.re), im: T::from_s(c.im) }
    }
    pub fn c(self) -> C {
        Cx { re: self.re.s(), im: self.im.s() }
    }
}

/// a_0 + a_1 x + ... + a_(n-1) x^(n-1), n >= 1
pub fn poly<T: Num>(a: &[Dw], n: usize, x: Cx<T>) -> Cx<T> {
    let mut s = Cx::real(T::c(a[n - 1]));
    for &c in a[..n - 1].iter().rev() {
        s = s.mul(x);
        s.re = s.re.add(T::c(c));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whatever is added to, multiplied with or scaled, an unknown value stays unknown, also when it is far smaller or beside an exact 0.
    #[test]
    fn unknown_stays_unknown() {
        let nan = f64::NAN;
        let raw = |hi: f64, r: f64, e: i64| S { m: Db { m: Dw { hi, lo: 0.0 }, r }, e };
        let none = |s: S| !(s.m.r <= f64::MAX) && s.sign() == 0 && !s.is_zero() && !(s.db().r <= f64::MAX);
        let mut unknown = vec![];
        for e in [-2000, -500, -301, 0, 301] {
            unknown.extend([raw(0.0, f64::INFINITY, e), raw(1.5, f64::INFINITY, e), raw(0.0, nan, e), raw(1.0, nan, e), raw(nan, 0.0, e), raw(f64::INFINITY, 0.0, e), raw(nan, 0.5, e)]);
        }
        for &u in &unknown {
            assert!(none(u.norm()) && none(S::d(u.m)) && none(u.sqr()) && none(u.sqrt()) && none(u.shl(-900)) && none(u.neg().norm()), "{u:?}");
            assert!(none(S { m: u.db(), e: 0 }.norm()) && none(exp(u)) && cos_sin(u).is_none(), "{u:?}");
            for e in [-900, -301, 0, 299, 300, 301, 302, 5000] {
                for v in [S::f(1.5).shl(e), raw(0.0, 1.0, e), S::ZERO] {
                    let w = [v.add(u), u.add(v), v.sub(u), u.sub(v), v.widen(u), u.widen(v), v.mul(u), u.mul(v), u.div(v), v.div(u)];
                    assert!(w.iter().all(|w| none(*w)), "{v:?} {u:?} {w:?}");
                }
                let w: Db = Num::widen(Db::ONE, u.shl(e));
                assert!(w.unknown());
            }
        }
    }

    /// What `add` passes over is in the radius, and a radius doesn't vanish by scaling.
    #[test]
    fn small_terms_stay_in_the_radius() {
        for d in [299, 300, 301, 302, 400, 900] {
            for small in [S::f(1.99).shl(-d), S { m: Db { m: Dw::from_f64(1.99), r: 1.9 }, e: -d }, S { m: Db { m: Dw::ZERO, r: 1.9 }, e: -d }] {
                let v = S::f(1.0).add(small);
                assert!(v.e == 0 && v.m.r >= (small.m.m.hi + small.m.r) * pow2(-d) || v.m.m.lo != 0.0, "{d} {small:?} {v:?}");
            }
        }
        let v = Db { m: Dw::from_f64(1.0), r: f64::MIN_POSITIVE }.shl(-300);
        assert!(v.r >= f64::MIN_POSITIVE);
        assert!(Db::f(1.0).shl(-300).r == 0.0 && S::f(5e-324).m.r == 0.0 && S::f(f64::MAX).m.r == 0.0);
    }

    /// The exponent is held only where the size is certain, not only the sign.
    #[test]
    fn exp_needs_the_size() {
        let x = |r: f64| S { m: Db { m: Dw::from_f64(1.0), r }, e: 30 };
        assert!(exp(x(1.0 - 1e-6)).m.unknown() && exp(x(0.75).neg()).m.unknown());
        assert!(exp(x(0.5)).e == 1 << 31 && exp(x(1e-9).neg()).e == -(1 << 31));
    }

    /// The reduction stops at 2^42, the sums at 0.79; up to there the result is right: cos^2 + sin^2 = 1 and the values of doubles.
    #[test]
    fn phases_end() {
        assert!(cos_sin(S::f(2f64.powi(42))).is_none() && cos_sin(S::f(-1e300)).is_none());
        assert!(reduced(Db::c(Dw::from_f64(0.791)), S::f(0.791), 0.0).is_none() && reduced(Db::c(Dw::from_f64(-0.791)), S::f(-0.791), 0.0).is_none());
        for t in [0.785, 0.786, 1e3, 4398046511103.0, -4398046511103.5] {
            let (c, s) = cos_sin(S::f(t)).unwrap();
            let v = |s: S| s.m.m.hi * pow2(s.e);
            assert!((v(c) - t.cos()).abs() < 4e-16 && (v(s) - t.sin()).abs() < 4e-16, "{t}");
        }
    }
}
