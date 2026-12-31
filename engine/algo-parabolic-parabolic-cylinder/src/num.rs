//! The arithmetic the methods are written over: a real number with a bound for its error ([`Re`]), as a
//! double-double with a running bound ([`E`], fast) or as a ball of any precision (`Ball`, slow), and
//! complex numbers over either ([`C`]).  Every operation returns an enclosure: the exact result for every
//! input within the inputs' bounds lies within the result's bound.  A failure (overflow, division by an
//! enclosure of 0) is a value whose bound is infinite or NaN, which `ok` reports.

use crate::consts;
use crate::tables::{self, Poly};
use crate::pair::{dw_div_dw, dw_plus_dw, dw_plus_fp, dw_times_dw, dw_times_fp, Pair};
use sagebrush_ball::{Ball, Mag};
use std::sync::OnceLock;

/// The tables of polynomials in tables.rs.
#[derive(Clone, Copy, Debug)]
pub enum Tab {
    A,
    C,
    R,
    EM,
    St,
}
type Exact = Vec<(Ball, Vec<Ball>)>;
impl Tab {
    pub fn polys(self) -> &'static [Poly] {
        match self {
            Tab::A => &tables::A,
            Tab::C => &tables::C,
            Tab::R => &tables::R,
            Tab::EM => &tables::EM,
            Tab::St => &tables::ST,
        }
    }
    /// denominators and numerators as exact balls
    fn exact(self) -> &'static Exact {
        static T: OnceLock<[Exact; 5]> = OnceLock::new();
        let all = T.get_or_init(|| {
            let int = |s: &str| s.parse::<sagebrush_bigint::BigInt>().map_or_else(|_| Ball::indeterminate(), |n| Ball::from_int(&n));
            [Tab::A, Tab::C, Tab::R, Tab::EM, Tab::St].map(|t| t.polys().iter().map(|q| (int(q.den), q.num.iter().map(|s| int(s)).collect())).collect())
        });
        &all[self as usize]
    }
}

/// Upper bounds of magnitudes.
pub trait Mg: Copy {
    /// an upper bound for x >= 0
    fn of(x: f64) -> Self;
    fn plus(self, o: Self) -> Self;
    fn times(self, o: Self) -> Self;
    /// log2, for decisions only (-inf for 0)
    fn lg(self) -> f64;
    /// at least 2^k
    fn two(k: f64) -> Self;
    fn shl(self, k: i32) -> Self {
        self.times(Self::two(k as f64))
    }
}

#[inline]
fn up(x: f64) -> f64 {
    x * (1.0 + 4.0 * f64::EPSILON) + f64::MIN_POSITIVE
}

/// x 2^k, in steps (exact unless the result is subnormal).
pub fn ldexp(mut x: f64, k: i64) -> f64 {
    let mut k = k.clamp(-5000, 5000);
    let p = |k: i64| f64::from_bits(((1023 + k) as u64) << 52);
    while k > 1000 {
        x *= p(1000);
        k -= 1000;
        if !x.is_finite() || x == 0.0 {
            return x;
        }
    }
    while k < -1000 {
        // (one rounding only: the steps before the last keep x normal, or it ends as 0)
        if x.abs() < 1e-290 {
            return x * 0.0;
        }
        let s = (-k - 1000).min(900).min(((lg(x.abs()) + 1000.0).max(1.0)) as i64);
        x *= p(-s);
        k += s;
    }
    if k < -1000 { x * 0.0 } else { x * p(k) }
}

/// At least x 2^k, for x >= 0: a result that is subnormal, or 0, is rounded up (`ldexp` rounds to nearest).
pub fn ldexp_up(x: f64, k: i64) -> f64 {
    let y = ldexp(x, k);
    if y >= 1e-290 || x == 0.0 || !(ldexp(y, k.saturating_neg()) < x) {
        return y;
    }
    f64::from_bits(y.to_bits() + 1)
}

/// log x for a positive double, to about 1e-15 relative or absolute; the same on every machine (no libm).
pub fn ln(x: f64) -> f64 {
    if x <= 0.0 {
        return f64::NEG_INFINITY;
    }
    if !x.is_finite() {
        return x;
    }
    let (y, b) = if x < f64::MIN_POSITIVE { (x * 18014398509481984.0, -54i64) } else { (x, 0) };
    let bits = y.to_bits();
    let mut e = ((bits >> 52) as i64) - 1023 + b;
    let mut m = f64::from_bits((bits & ((1 << 52) - 1)) | (1023 << 52));
    if m > std::f64::consts::SQRT_2 {
        m *= 0.5;
        e += 1;
    }
    // log m = 2 atanh s, |s| <= 0.1716
    let s = (m - 1.0) / (m + 1.0);
    let q = s * s;
    let mut t = 0.0;
    for k in (1..=10).rev() {
        t = (t + 1.0 / (2 * k + 1) as f64) * q;
    }
    e as f64 * consts::LN2.0 + 2.0 * s * (1.0 + t)
}
pub fn lg(x: f64) -> f64 {
    ln(x) / consts::LN2.0
}
/// atan t to about 1e-15 (no libm).
pub fn atan(t: f64) -> f64 {
    let a = t.abs();
    if a > 1.0 {
        return (consts::PI_2.0 - atan(1.0 / a)).copysign(t);
    }
    let r = |t: f64| t / (1.0 + (1.0 + t * t).sqrt());
    let s = r(r(a));
    let q = s * s;
    let mut u = 0.0;
    for k in (1..=12).rev() {
        u = (1.0 / (2 * k + 1) as f64 - u) * q;
    }
    (4.0 * s * (1.0 - u)).copysign(t)
}

fn pow(x: f64, n: usize) -> f64 {
    (0..n).fold(1.0, |p, _| p * x)
}

impl Mg for f64 {
    fn of(x: f64) -> f64 {
        x
    }
    #[inline]
    fn plus(self, o: f64) -> f64 {
        up(self + o)
    }
    #[inline]
    fn times(self, o: f64) -> f64 {
        up(self * o)
    }
    fn lg(self) -> f64 {
        if self.is_nan() { f64::INFINITY } else { lg(self) }
    }
    fn two(k: f64) -> f64 {
        if k.is_nan() || k > 1000.0 { f64::INFINITY } else { ldexp(1.0, k.ceil().max(-1000.0) as i64) }
    }
}
impl Mg for Mag {
    fn of(x: f64) -> Mag {
        Ball::from_f64_exact(x).map_or(Mag::INF, |b| b.upper_abs())
    }
    fn plus(self, o: Mag) -> Mag {
        self.add(o)
    }
    fn times(self, o: Mag) -> Mag {
        self.mul(o)
    }
    fn lg(self) -> f64 {
        match self.to_dyadic() {
            None => f64::INFINITY,
            Some(_) if self.is_zero() => f64::NEG_INFINITY,
            Some((m, _)) => {
                let f = m.to_u64_digits().1.iter().rev().fold(0.0, |s, &d| s * 18446744073709551616.0 + d as f64);
                self.top() as f64 - 32.0 + lg(f)
            }
        }
    }
    fn two(k: f64) -> Mag {
        if k.is_nan() || k > 1e15 { Mag::INF } else { Mag::pow2(k.ceil().max(-1e15) as i64) }
    }
}

/// A real number known to within a bound.
pub trait Re: Clone + Val<R = Self> {
    type M: Mg;
    /// a finite double, exactly
    fn f(x: f64) -> Self;
    /// the midpoint, roughly
    fn mid(&self) -> f64;
    fn div(&self, o: &Self, p: u64) -> Self;
    /// e^self = m 2^k
    fn exp(&self, p: u64) -> Sc<Self>;
    /// log self (self > 0)
    fn log(&self, p: u64) -> Self;
    fn sqrt(&self, p: u64) -> Self;
    /// (sin, cos)
    fn sincos(&self, p: u64) -> (Self, Self);
    fn pi(p: u64) -> Self;
    /// (sin pi self, cos pi self)
    fn sincospi(&self, p: u64) -> (Self, Self);
    /// 1/Gamma(self)
    fn rgamma(&self, p: u64) -> Sc<Self>;
    /// x + y exactly (a pair of doubles, or a ball without radius)
    fn sum2(x: f64, y: f64) -> Self;
    /// the midpoint alone, and the bound it had
    fn center(&self) -> Self;
    /// self / n for a double n that is a positive integer
    fn divn(&self, n: f64, p: u64) -> Self;
    /// self / (n (n - 1)), n >= 2 an integer
    fn div_nn(&self, n: f64, p: u64) -> Self {
        self.divn(n * (n - 1.0), p)
    }
    /// self n, n a double that is an integer
    fn muln(&self, n: f64, p: u64) -> Self;
    /// sum_i c_i t^i, c the j-th polynomial of a table of tables.rs
    fn poly(tab: Tab, j: usize, t: &Self, p: u64) -> Self;
    /// the argument of self + i y for y >= 0, not both 0
    fn arg(&self, y: &Self, p: u64) -> Self;
    /// the magnitude bound for the error
    fn rad(&self) -> Self::M;
    /// (mantissa, exponent, error of the pair relative to 2^exponent, rounding included)
    fn out(&self) -> (f64, i64, f64);
    fn bad() -> Self;
}

/// What sums and products need: a real, or a complex number over one.
pub trait Val: Clone {
    type R: Re;
    fn from_re(x: Self::R) -> Self;
    fn add(&self, o: &Self, p: u64) -> Self;
    fn sub(&self, o: &Self, p: u64) -> Self {
        self.add(&o.neg(), p)
    }
    fn mul(&self, o: &Self, p: u64) -> Self;
    fn scale(&self, k: &Self::R, p: u64) -> Self;
    fn neg(&self) -> Self;
    fn shift(&self, k: i64) -> Self;
    /// an upper bound of the absolute value
    fn size(&self) -> <Self::R as Re>::M;
    fn widen(&self, e: <Self::R as Re>::M) -> Self;
    /// accurate bits of the whole (for a complex number: relative to its absolute value)
    fn bits(&self) -> f64;
    fn ok(&self) -> bool;
    /// exactly 0
    fn is0(&self) -> bool;
    fn inv(&self, p: u64) -> Self;
}

/// v 2^e
#[derive(Clone, Debug)]
pub struct Sc<V> {
    pub v: V,
    pub e: i64,
}
impl<V: Val> Sc<V> {
    pub fn new(v: V) -> Self {
        Sc { v, e: 0 }
    }
    pub fn mul(&self, o: &Sc<V>, p: u64) -> Sc<V> {
        // (0 stays exact: the double-doubles' product allows for underflow)
        if self.v.is0() && o.v.ok() || o.v.is0() && self.v.ok() {
            return Sc { v: V::from_re(V::R::f(0.0)), e: 0 };
        }
        Sc { v: self.v.mul(&o.v, p), e: self.e.saturating_add(o.e) }.trim()
    }
    pub fn scale(&self, o: &Sc<V::R>, p: u64) -> Sc<V> {
        if self.v.is0() && o.v.ok() || o.v.is0() && self.v.ok() {
            return Sc { v: V::from_re(V::R::f(0.0)), e: 0 };
        }
        Sc { v: self.v.scale(&o.v, p), e: self.e.saturating_add(o.e) }.trim()
    }
    pub fn add(&self, o: &Sc<V>, p: u64) -> Sc<V> {
        if o.v.is0() {
            return self.clone();
        }
        if self.v.is0() {
            return o.clone();
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = b.e.saturating_sub(a.e);
        if d < -1_000_000 && b.v.ok() {
            // (beyond the balls' range of exponents: b is only an error)
            let l = b.v.size().lg() + d as f64 + 1.0;
            return Sc { v: a.v.widen(<<V as Val>::R as Re>::M::two(l * (1.0 - 1e-12))), e: a.e };
        }
        Sc { v: a.v.add(&b.v.shift(b.e.saturating_sub(a.e)), p), e: a.e }.trim()
    }
    /// The size of v near 1.
    pub fn trim(self) -> Sc<V> {
        let l = self.v.size().lg();
        if l.is_finite() && l.abs() > 60.0 {
            let k = l as i64;
            return Sc { v: self.v.shift(-k), e: self.e.saturating_add(k) };
        }
        self
    }
}

// ------------------------------------------------------------------------------------------ double-double

/// h + l with |error| <= r.  The steps on (h, l) are those of pair.rs; their relative errors, at most
/// 15 u^2 + 56 u^3 with u = 2^-53, are counted as 2^-100 = 64 u^2 (`mk`), and ETA covers underflow in products.
#[derive(Clone, Copy, Debug)]
pub struct E {
    pub h: f64,
    pub l: f64,
    pub r: f64,
}
const U: f64 = 7.888609052210118e-31; // 2^-100
const ETA: f64 = 1e-285;

impl E {
    #[inline]
    fn c(x: (f64, f64)) -> E {
        E { h: x.0, l: x.1, r: x.0.abs() * U }
    }
    #[inline]
    fn mk(h: f64, l: f64, r: f64) -> E {
        E { h, l, r: up(r + h.abs() * U) }
    }
    #[inline]
    fn p(&self) -> Pair {
        (self.h, self.l)
    }
    #[inline]
    fn addf(self, o: f64) -> E {
        let (h, l) = dw_plus_fp(self.p(), o);
        E::mk(h, l, self.r)
    }
    #[inline]
    fn mulf(self, o: f64) -> E {
        let (h, l) = dw_times_fp(self.p(), o);
        E::mk(h, l, self.r * o.abs() + ETA)
    }
    fn tables() -> &'static [Vec<E>; 2] {
        static T: OnceLock<[Vec<E>; 2]> = OnceLock::new();
        T.get_or_init(|| {
            // 2^(i/64) and 2^(j/4096): e^y by its Taylor series, y < 0.7, 40 terms (the tail < 2^-160)
            let e = |d: f64, i: usize| {
                let y = E::c(consts::LN2).mulf(i as f64 / d);
                let mut s = E::f(1.0);
                for k in (1..=40).rev() {
                    s = s.mul(&y, 0).div(&E::f(k as f64), 0).addf(1.0);
                }
                E { r: s.r + 1e-40, ..s }
            };
            [(0..64).map(|i| e(64.0, i)).collect(), (0..64).map(|i| e(4096.0, i)).collect()]
        })
    }
}

impl Val for E {
    type R = E;
    fn from_re(x: E) -> E {
        x
    }
    #[inline]
    fn add(&self, o: &E, _: u64) -> E {
        let (h, l) = dw_plus_dw(self.p(), o.p());
        E::mk(h, l, self.r + o.r)
    }
    #[inline]
    fn mul(&self, o: &E, _: u64) -> E {
        let (h, l) = dw_times_dw(self.p(), o.p());
        E::mk(h, l, up(self.h.abs() * o.r + self.r * (up(o.h.abs()) + o.r)) + ETA)
    }
    fn scale(&self, k: &E, p: u64) -> E {
        self.mul(k, p)
    }
    fn neg(&self) -> E {
        E { h: -self.h, l: -self.l, r: self.r }
    }
    fn shift(&self, k: i64) -> E {
        let k = k.clamp(-5000, 5000);
        let (h, l, r) = (ldexp(self.h, k), ldexp(self.l, k), ldexp(self.r, k));
        // (exact unless something became subnormal; `up` adds 2^-1022)
        E { h, l, r: if k < 0 && !(self.h == 0.0 && self.r == 0.0) { up(r) } else { r } }
    }
    fn size(&self) -> f64 {
        up(self.h.abs() + self.r)
    }
    fn widen(&self, e: f64) -> E {
        E { r: up(self.r + e), ..*self }
    }
    fn bits(&self) -> f64 {
        if !self.ok() { f64::NEG_INFINITY } else if self.r == 0.0 { 1e9 } else { lg(self.h.abs()) - lg(self.r) }
    }
    fn ok(&self) -> bool {
        self.r.is_finite() && self.h.is_finite() && self.l.is_finite()
    }
    fn is0(&self) -> bool {
        self.h == 0.0 && self.r == 0.0
    }
    fn inv(&self, p: u64) -> E {
        E::f(1.0).div(self, p)
    }
}

impl Re for E {
    type M = f64;
    #[inline]
    fn f(x: f64) -> E {
        E { h: x, l: 0.0, r: 0.0 }
    }
    fn mid(&self) -> f64 {
        self.h
    }
    #[inline]
    fn div(&self, o: &E, _: u64) -> E {
        let (h, l) = dw_div_dw(self.p(), o.p());
        let den = o.h.abs() * (1.0 - 1e-15) - o.r;
        if !(den > 0.0) {
            return E::bad();
        }
        E::mk(h, l, up((self.r + up(h.abs()) * 1.0000001 * o.r + ETA) / den) + ETA)
    }
    fn exp(&self, _: u64) -> Sc<E> {
        if self.h < -1e9 && self.r < 1.0 {
            return Sc { v: E { h: 0.0, l: 0.0, r: 1.0 }, e: -1_400_000_000 };
        }
        if !(self.h.abs() < 1e9 && self.r < 1e-3) {
            return Sc::new(E::bad());
        }
        let n = (self.h * (4096.0 / consts::LN2.0)).round();
        let ex = E { r: 0.0, ..*self };
        let y = ex.sub(&E::c(consts::LN2).mulf(n).mulf(1.0 / 4096.0), 0);
        let (n, t) = (n as i64, Self::tables());
        let (k, i) = (n.div_euclid(4096), n.rem_euclid(4096) as usize);
        // |y| <= 8.5e-5: 1 + y + y^2/2 + y^3/6 + y^4 (...) with the last part in doubles (its error
        // < 2^-52 y^4 < 2^-105); y^9/9! < 2^-140
        let f = y.h;
        let q = f * f * f * f * (1.0 / 24.0 + f * (1.0 / 120.0 + f * (1.0 / 720.0 + f * (1.0 / 5040.0 + f / 40320.0))));
        let y2 = y.mul(&y, 0);
        let s = y2.mul(&y, 0).div(&E::f(6.0), 0).addf(q).add(&y2.shift(-1), 0).add(&y, 0).addf(1.0);
        let v = s.mul(&t[0][i / 64], 0).mul(&t[1][i % 64], 0);
        // the input's error: e^(x+d) = e^x (1 + d'), |d'| <= r (1 + r)
        let r = up(v.r + up(v.h.abs() * 1.0001) * up(self.r * 1.002) + v.h.abs() * U);
        Sc { v: E { r, ..v }, e: k }
    }
    fn log(&self, _: u64) -> E {
        let lo = self.h * (1.0 - 1e-15) - self.r;
        if !(self.h >= 1e-280 && lo > 0.0 && self.ok()) {
            return E::bad();
        }
        // y + log(x e^-y) (PROVENANCE.md, "Logarithm of a pair"), y a double near log x: w = x e^-y - 1 is about 1e-13 at most
        let y = ln(self.h);
        let g = E::f(-y).exp(0);
        let w = E { r: 0.0, ..*self }.shift(g.e).mul(&g.v, 0).addf(-1.0);
        if !(w.h.abs() < 1e-10) {
            return E::bad();
        }
        // w - w^2/2, the rest below |w|^3
        let v = w.sub(&w.mul(&w, 0).shift(-1), 0).addf(y);
        v.widen(up(pow(w.h.abs(), 3) * 1.01 + up(self.r / lo)))
    }
    /// PROVENANCE.md, "Square root of a pair": s + (x - s^2) / (2 s), off by at most 2.1 u^2 s
    fn sqrt(&self, _: u64) -> E {
        if self.h == 0.0 && self.r == 0.0 {
            return *self;
        }
        let least = self.h * (1.0 - 1e-15) - self.r;
        if !(self.h > 1e-270 && self.h < 1e290 && least > 0.0) {
            return E::bad();
        }
        let s = self.h.sqrt();
        let x = E { r: 0.0, ..*self };
        let d = x.sub(&E::f(s).mulf(s), 0).div(&E::f(2.0 * s), 0);
        d.addf(s).widen(up(s * U) + up(self.r / least.sqrt()))
    }
    fn sincos(&self, _: u64) -> (E, E) {
        if !(self.h.abs() < 1e12) {
            return (E::bad(), E::bad());
        }
        let k = (self.h / consts::PI_2.0).round();
        let y = self.sub(&E::c(consts::PI_2).mulf(k), 0);
        let y2 = y.mul(&y, 0).neg();
        // |y| <= 0.79: Taylor to y^28 and y^29 (the rest < 1e-33)
        let (mut s, mut c) = (E::f(1.0), E::f(1.0));
        for j in (1..=14).rev() {
            let j = j as f64;
            c = c.mul(&y2, 0).div(&E::f(2.0 * j * (2.0 * j - 1.0)), 0).addf(1.0);
            s = s.mul(&y2, 0).div(&E::f(2.0 * j * (2.0 * j + 1.0)), 0).addf(1.0);
        }
        let (s, c) = (s.mul(&y, 0), c.widen(1e-33));
        let s = s.widen(up(1e-33 * y.h.abs()));
        match (k as i64).rem_euclid(4) {
            0 => (s, c),
            1 => (c, s.neg()),
            2 => (s.neg(), c.neg()),
            _ => (c.neg(), s),
        }
    }
    fn pi(_: u64) -> E {
        E::c(consts::PI)
    }
    fn sincospi(&self, _: u64) -> (E, E) {
        if !(self.h.abs() < 1e15) {
            return (E::bad(), E::bad());
        }
        let n = self.h.round();
        let (s, c) = self.addf(-n).mul(&E::c(consts::PI), 0).sincos(0);
        if (n as i64) % 2 == 0 { (s, c) } else { (s.neg(), c.neg()) }
    }
    fn rgamma(&self, p: u64) -> Sc<E> {
        if !(self.ok() && self.h.abs() < 1e15) {
            return Sc::new(E::bad());
        }
        if self.h < -30.0 {
            // 1/Gamma(x) = sin(pi x) Gamma(1 - x) / pi (DLMF 5.5.3)
            let g = self.neg().addf(1.0).rgamma(p);
            let v = self.sincospi(p).0.div(&E::c(consts::PI), 0).div(&g.v, 0);
            return Sc { v, e: -g.e }.trim();
        }
        let n = (24.0 - self.h).ceil().max(0.0) as i64;
        let mut q = E::f(1.0);
        for k in 0..n {
            q = q.mul(&self.addf(k as f64), 0);
        }
        let y = self.addf(n as f64);
        // log Gamma(y), y >= 24: the error is below the first term left out (DLMF 5.11(ii)), k = 18: < 1e-32
        let (iy, mut s) = (y.inv(0), E::c(consts::STIRLING[16]));
        let i2 = iy.mul(&iy, 0);
        for k in (0..16).rev() {
            s = s.mul(&i2, 0).add(&E::c(consts::STIRLING[k]), 0);
        }
        let last = consts::STIRLING[17].0.abs() * pow(iy.h, 35) * 1.01;
        let lny = y.log(0);
        let g = s.mul(&iy, 0).add(&E::c(consts::HALF_LN_2PI), 0).sub(&y, 0).add(&y.addf(-0.5).mul(&lny, 0), 0).widen(last);
        let x = g.neg().exp(0);
        Sc { v: x.v.mul(&q, 0), e: x.e }.trim()
    }
    fn sum2(x: f64, y: f64) -> E {
        let (h, l) = crate::pair::two_sum(x, y);
        E { h, l, r: 0.0 }
    }
    fn center(&self) -> E {
        E { r: 0.0, ..*self }
    }
    #[inline]
    fn divn(&self, n: f64, _: u64) -> E {
        let (h, l) = dw_div_dw(self.p(), (n, 0.0));
        E::mk(h, l, self.r / n + ETA)
    }
    #[inline]
    fn div_nn(&self, n: f64, _: u64) -> E {
        static T: OnceLock<Vec<E>> = OnceLock::new();
        let t = T.get_or_init(|| (0..512).map(|n| if n < 2 { E::f(0.0) } else { E::f(1.0).divn((n * (n - 1)) as f64, 0) }).collect());
        match t.get(n as usize) {
            Some(r) => self.mul(r, 0),
            None => self.divn(n * (n - 1.0), 0),
        }
    }
    #[inline]
    fn muln(&self, n: f64, _: u64) -> E {
        self.mulf(n)
    }
    fn poly(tab: Tab, j: usize, t: &E, _: u64) -> E {
        let c = tab.polys()[j].dd;
        let mut s = E::f(0.0);
        for (i, &x) in c.iter().enumerate().rev() {
            s = if i + 1 == c.len() { E::c(x) } else { s.mul(t, 0).add(&E::c(x), 0) };
        }
        s
    }
    fn arg(&self, y: &E, _: u64) -> E {
        let (x, y) = (*self, *y);
        let m = x.h.abs().max(y.h.abs());
        if !(m > 1e-140 && m < 1e140) {
            return E::bad();
        }
        let a = if x.h.abs() >= y.h.abs() {
            let t = atan(y.h / x.h);
            if x.h < 0.0 { t + consts::PI.0 } else { t }
        } else {
            consts::PI_2.0 - atan(x.h / y.h)
        };
        let (s, c) = E::f(a).sincos(0);
        // sin(true - a) = (y cos a - x sin a) / |z|
        let n = x.mul(&x, 0).add(&y.mul(&y, 0), 0).sqrt(0);
        let d = y.mul(&c, 0).sub(&x.mul(&s, 0), 0).div(&n, 0);
        if !(d.h.abs() < 1e-10 && d.r < 1e-10) {
            return E::bad();
        }
        d.addf(a).widen(up(pow(d.h.abs() + d.r, 3)))
    }
    fn rad(&self) -> f64 {
        self.r
    }
    fn out(&self) -> (f64, i64, f64) {
        (self.h, 0, if self.l == 0.0 && self.r == 0.0 { 0.0 } else { up(self.l.abs() + self.r) })
    }
    fn bad() -> E {
        E { h: f64::NAN, l: 0.0, r: f64::INFINITY }
    }
}

// ------------------------------------------------------------------------------------------ balls

impl Val for Ball {
    type R = Ball;
    fn from_re(x: Ball) -> Ball {
        x
    }
    fn add(&self, o: &Ball, p: u64) -> Ball {
        Ball::add(self, o, p)
    }
    fn mul(&self, o: &Ball, p: u64) -> Ball {
        Ball::mul(self, o, p)
    }
    fn scale(&self, k: &Ball, p: u64) -> Ball {
        Ball::mul(self, k, p)
    }
    fn neg(&self) -> Ball {
        Ball::neg(self)
    }
    fn shift(&self, k: i64) -> Ball {
        self.mul_2exp(k)
    }
    fn size(&self) -> Mag {
        self.upper_abs()
    }
    fn widen(&self, e: Mag) -> Ball {
        self.add_error(e)
    }
    fn bits(&self) -> f64 {
        if !self.is_finite() {
            return f64::NEG_INFINITY;
        }
        match self.rel_accuracy_bits() {
            i64::MAX => 1e9,
            i64::MIN => f64::NEG_INFINITY,
            b => b as f64 - 1.0,
        }
    }
    fn ok(&self) -> bool {
        self.is_finite()
    }
    fn is0(&self) -> bool {
        self.is_exact() && self.contains_zero()
    }
    fn inv(&self, p: u64) -> Ball {
        self.recip(p).unwrap_or_else(Ball::indeterminate)
    }
}

/// k as an i64, if |k| < 2^63
fn small_int(k: &sagebrush_bigint::BigInt) -> Option<i64> {
    let (s, d) = k.to_u64_digits();
    let a = match d[..] {
        [] => 0,
        [a] => i64::try_from(a).ok()?,
        _ => return None,
    };
    Some(if s == sagebrush_bigint::Sign::Minus { -a } else { a })
}

impl Re for Ball {
    type M = Mag;
    fn f(x: f64) -> Ball {
        Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate)
    }
    fn mid(&self) -> f64 {
        self.to_f64_approx()
    }
    fn div(&self, o: &Ball, p: u64) -> Ball {
        Ball::div(self, o, p).unwrap_or_else(Ball::indeterminate)
    }
    fn exp(&self, p: u64) -> Sc<Ball> {
        let l = self.size().lg();
        if l > 30.0 && l < 61.0 {
            // e^x = 2^k e^(x - k log 2), k beyond the balls' own range of exponents
            let q = p + 80;
            let l2 = sagebrush_ball::ln2(q);
            let k = Re::div(self, &l2, 80).to_fixed(0).and_then(|(k, _)| small_int(&k)).unwrap_or(0);
            let r = Ball::sub(self, &l2.mul_i64(k, q), q);
            let v = Ball::exp(&r, p).unwrap_or_else(Ball::indeterminate);
            return Sc { v, e: k }.trim();
        }
        if l >= 61.0 && self.is_negative() && self.rel_accuracy_bits() > 2 {
            // x < -2^59
            return Sc { v: Ball::zero().add_error(Mag::pow2(0)), e: -(1 << 59) };
        }
        Sc::new(Ball::exp(self, p).unwrap_or_else(Ball::indeterminate)).trim()
    }
    fn log(&self, p: u64) -> Ball {
        Ball::log(self, p).unwrap_or_else(Ball::indeterminate)
    }
    fn sqrt(&self, p: u64) -> Ball {
        Ball::sqrt(self, p).unwrap_or_else(Ball::indeterminate)
    }
    fn sincos(&self, p: u64) -> (Ball, Ball) {
        let g = |x: Option<Ball>| x.unwrap_or_else(Ball::indeterminate);
        (g(self.sin(p)), g(self.cos(p)))
    }
    fn pi(p: u64) -> Ball {
        sagebrush_ball::pi(p)
    }
    fn sincospi(&self, p: u64) -> (Ball, Ball) {
        let l = self.size().lg().clamp(0.0, 4096.0) as u64;
        Re::sincos(&Ball::mul(&Ball::pi(p + l + 8), self, p + l + 8), p)
    }
    fn rgamma(&self, p: u64) -> Sc<Ball> {
        let one = Ball::one();
        if self.is_positive() {
            return match sagebrush_ball::lgamma(self, p) {
                Some(l) => Re::exp(&Ball::neg(&l), p),
                None => Sc::new(Ball::indeterminate()),
            };
        }
        let g = Ball::sub(&one, self, p + 1100);
        if !g.is_positive() {
            return Sc::new(Ball::indeterminate());
        }
        let g = g.rgamma(p);
        let s = self.sincospi(p).0;
        Sc { v: Re::div(&Re::div(&s, &Ball::pi(p), p), &g.v, p), e: g.e.saturating_neg() }.trim()
    }
    fn sum2(x: f64, y: f64) -> Ball {
        Ball::add(&<Ball as Re>::f(x), &<Ball as Re>::f(y), 4400)
    }
    fn center(&self) -> Ball {
        if !self.is_finite() {
            return self.clone();
        }
        let (m, e) = Ball::mid(self);
        Ball::exact(m, e)
    }
    fn divn(&self, n: f64, p: u64) -> Ball {
        self.div_i64(n as i64, p)
    }
    fn muln(&self, n: f64, p: u64) -> Ball {
        self.mul_i64(n as i64, p)
    }
    fn poly(tab: Tab, j: usize, t: &Ball, p: u64) -> Ball {
        let (den, num) = &tab.exact()[j];
        let s = num.iter().rev().fold(Ball::zero(), |s, c| Ball::add(&Ball::mul(&s, t, p), c, p));
        Ball::div(&s, den, p).unwrap_or_else(Ball::indeterminate)
    }
    fn arg(&self, y: &Ball, p: u64) -> Ball {
        if y.is_exact() && y.contains_zero() {
            return if self.is_positive() { Ball::zero() } else if self.is_negative() { Ball::pi(p) } else { Ball::indeterminate() };
        }
        sagebrush_ball::CBall::new(self.clone(), y.clone()).log(p).map_or_else(Ball::indeterminate, |l| l.im)
    }
    fn rad(&self) -> Mag {
        Ball::rad(self)
    }
    fn out(&self) -> (f64, i64, f64) {
        let rl = self.rad().lg();
        // (a finite ball's radius is below 2^(2^50): the engine's limit)
        if !self.is_finite() {
            return (0.0, 0, f64::INFINITY);
        }
        // the midpoint's top 64 bits, the last one sticky, rounded to nearest by the conversion to a double
        let (m, e) = Ball::mid(self);
        let neg = m.sign() == sagebrush_bigint::Sign::Minus;
        let a = if neg { -m } else { m };
        let b = a.bits();
        if b == 0 {
            return if rl == f64::NEG_INFINITY { (0.0, 0, 0.0) } else { (0.0, rl as i64, 4.0) };
        }
        let s = b.saturating_sub(64);
        let mut q = (&a >> s).to_u64_digits().1.first().copied().unwrap_or(0);
        if a.trailing_zeros().unwrap_or(0) < s {
            q |= 1;
        }
        let k = e + s as i64;
        // (the pair is scaled to [1/2, 1])
        let w = 64 - q.leading_zeros() as i64;
        let v = ldexp(q as f64, -w);
        let exact = b <= 53;
        let r = self.rad().mul_2exp(-(k + w));
        if !r.is_zero() && r.lg() > 900.0 {
            // (|midpoint| < 2^-899 radius: as 0, with a bound that holds both)
            return (0.0, rl as i64, 4.0);
        }
        let r = if r.is_zero() { 0.0 } else { ldexp(1.0, (r.lg().floor() as i64 + 1).max(-900)) };
        (if neg { -v } else { v }, k + w, up(r + if exact { 0.0 } else { f64::EPSILON / 4.0 }))
    }
    fn bad() -> Ball {
        Ball::indeterminate()
    }
}

// ------------------------------------------------------------------------------------------ complex

#[derive(Clone, Debug)]
pub struct C<R> {
    pub re: R,
    pub im: R,
}
impl<R: Re> Val for C<R> {
    type R = R;
    fn from_re(x: R) -> Self {
        C { re: x, im: R::f(0.0) }
    }
    fn add(&self, o: &Self, p: u64) -> Self {
        C { re: self.re.add(&o.re, p), im: self.im.add(&o.im, p) }
    }
    fn mul(&self, o: &Self, p: u64) -> Self {
        C { re: self.re.mul(&o.re, p).sub(&self.im.mul(&o.im, p), p), im: self.re.mul(&o.im, p).add(&self.im.mul(&o.re, p), p) }
    }
    fn scale(&self, k: &R, p: u64) -> Self {
        C { re: self.re.mul(k, p), im: self.im.mul(k, p) }
    }
    fn neg(&self) -> Self {
        C { re: self.re.neg(), im: self.im.neg() }
    }
    fn shift(&self, k: i64) -> Self {
        C { re: self.re.shift(k), im: self.im.shift(k) }
    }
    fn size(&self) -> R::M {
        self.re.size().plus(self.im.size())
    }
    fn widen(&self, e: R::M) -> Self {
        C { re: self.re.widen(e), im: self.im.widen(e) }
    }
    fn bits(&self) -> f64 {
        if !self.ok() {
            return f64::NEG_INFINITY;
        }
        let e = self.re.rad().lg().max(self.im.rad().lg());
        if e == f64::NEG_INFINITY {
            return 1e9;
        }
        self.re.size().lg().max(self.im.size().lg()) - e - 1.0
    }
    fn ok(&self) -> bool {
        self.re.ok() && self.im.ok()
    }
    fn is0(&self) -> bool {
        self.re.is0() && self.im.is0()
    }
    fn inv(&self, p: u64) -> Self {
        let l = self.size().lg();
        if l.is_finite() && l.abs() > 200.0 {
            let k = l as i64;
            return self.shift(-k).inv(p).shift(-k);
        }
        let n = self.re.mul(&self.re, p).add(&self.im.mul(&self.im, p), p);
        C { re: self.re.div(&n, p), im: self.im.neg().div(&n, p) }
    }
}
impl<R: Re> C<R> {
    pub fn conj(&self) -> Self {
        C { re: self.re.clone(), im: self.im.neg() }
    }
    /// e^self
    pub fn exp(&self, p: u64) -> Sc<C<R>> {
        let m = self.re.exp(p);
        let (s, c) = self.im.sincos(p);
        Sc { v: C { re: c, im: s }.scale(&m.v, p), e: m.e }
    }
    /// log self, the imaginary part in [0, pi] (self.im >= 0)
    pub fn log(&self, p: u64) -> Self {
        let l = self.size().lg();
        if l.is_finite() && l.abs() > 200.0 {
            // log(z 2^-k) + k log 2: the squares stay in range
            let k = l as i64;
            let v = self.shift(-k).log(p);
            return C { re: v.re.add(&R::f(2.0).log(p + 16).mul(&R::f(k as f64), p + 16), p), im: v.im };
        }
        let n = self.re.mul(&self.re, p).add(&self.im.mul(&self.im, p), p);
        C { re: n.log(p).shift(-1), im: self.re.arg(&self.im, p) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each pair of doubles in the tables is the fraction beside it, to 104 bits.
    #[test]
    fn pairs_are_their_fractions() {
        let mut n = 0;
        for tab in [Tab::A, Tab::C, Tab::R, Tab::EM, Tab::St] {
            for (j, (q, (den, nums))) in tab.polys().iter().zip(tab.exact()).enumerate() {
                assert_eq!(q.dd.len(), nums.len(), "{tab:?} {j}");
                for (i, (&(h, l), num)) in q.dd.iter().zip(nums).enumerate() {
                    let pair = Ball::add(&Ball::f(h), &Ball::f(l), 4000);
                    let off = Ball::sub(&Ball::mul(&pair, den, 4000), num, 4000);
                    assert!(off.size().lg() <= num.size().lg() - 104.0, "{tab:?} {j} {i}: {h:?} {l:?}");
                    n += 1;
                }
            }
        }
        assert_eq!(n, 1306);
    }

    /// Steele, Lea and Flood 2014, figure 16: nextSeed with GOLDEN_GAMMA, then mix64variant13
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
            let mut z = self.0;
            z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
            z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
            z ^ (z >> 31)
        }
        fn unit(&mut self) -> f64 {
            (self.next() >> 11) as f64 / 9007199254740992.0
        }
        /// a double-double of size up to 2^s, with a full low part
        fn e(&mut self, s: i64) -> E {
            let k = (self.next() % (2 * s as u64 + 1)) as i64 - s;
            let h = ldexp(1.0 + self.unit(), k) * if self.next() & 1 == 0 { 1.0 } else { -1.0 };
            let (h, l) = crate::pair::fast_two_sum(h, h * (self.unit() - 0.5) * 1.1e-16);
            E { h, l, r: 0.0 }
        }
    }
    fn exact(x: &E) -> Ball {
        Ball::add(&<Ball as Re>::f(x.h), &<Ball as Re>::f(x.l), 4000)
    }
    /// |x - v| <= x.r, and x.r is not far above 2^-90 relative (`loose`: only the first)
    #[track_caller]
    fn holds(x: &E, v: &Ball, loose: bool) {
        assert!(x.ok(), "{x:?}");
        let d = Ball::sub(&exact(x), v, 4000);
        let r = <Ball as Re>::f(x.r);
        assert!(!Ball::sub(&d.abs(), &r, 4000).is_positive(), "{x:?} is not within its bound of {v}");
        assert!(loose || x.r <= x.h.abs() * 2f64.powi(-90) + 1e-280, "{x:?}: a wide bound");
    }

    #[test]
    fn double_double_operations_are_enclosures() {
        let mut g = Rng(7);
        for _ in 0..20000 {
            let (x, y) = (g.e(60), g.e(60));
            let (a, b) = (exact(&x), exact(&y));
            holds(&Val::add(&x, &y, 0), &Ball::add(&a, &b, 600), true);
            holds(&Val::mul(&x, &y, 0), &Ball::mul(&a, &b, 600), false);
            holds(&Re::div(&x, &y, 0), &Ball::div(&a, &b, 600).unwrap(), false);
            holds(&x.addf(y.h), &Ball::add(&a, &<Ball as Re>::f(y.h), 600), true);
            holds(&x.mulf(y.h), &Ball::mul(&a, &<Ball as Re>::f(y.h), 600), false);
            // cancellation
            let z = E { h: -x.h, l: y.l.min(x.h.abs() * 1e-17), r: 0.0 };
            holds(&Val::add(&x, &z, 0), &Ball::add(&a, &exact(&z), 600), true);
        }
    }

    #[test]
    fn double_double_functions_are_enclosures() {
        let mut g = Rng(8);
        for i in 0..4000 {
            let x = g.e(if i % 2 == 0 { 9 } else { 20 });
            let a = exact(&x);
            let v = Re::exp(&x, 0);
            let t = Ball::exp(&a, 300).unwrap().mul_2exp(-v.e);
            assert!(v.v.ok());
            holds(&v.v, &t, true);
            assert!(v.v.bits() > 75.0, "{v:?}");
            let p = E { h: x.h.abs(), l: x.l * x.h.signum(), r: 0.0 };
            let b = exact(&p);
            holds(&Re::log(&p, 0), &Ball::log(&b, 300).unwrap(), true);
            holds(&Re::sqrt(&p, 0), &Ball::sqrt(&b, 300).unwrap(), false);
            // (a large logarithm: there the square of log's correction counts)
            let z = g.e(900);
            let z = E { h: z.h.abs(), l: z.l * z.h.signum(), r: 0.0 };
            holds(&Re::log(&z, 0), &Ball::log(&exact(&z), 300).unwrap(), true);
            let (s, c) = Re::sincos(&x, 0);
            holds(&s, &a.sin(300).unwrap(), true);
            holds(&c, &a.cos(300).unwrap(), true);
            let y = g.e(9);
            let q = E { h: y.h.abs(), l: y.l * y.h.signum(), r: 0.0 };
            let u = Re::arg(&x, &q, 0);
            let w = Re::arg(&a, &exact(&q), 300);
            holds(&u, &w, true);
        }
    }

    #[test]
    fn errors_of_the_arguments_are_carried() {
        let mut g = Rng(9);
        for _ in 0..3000 {
            let mut x = g.e(4);
            x.r = x.h.abs() * 1e-20;
            // a point inside the enclosure, not its midpoint
            let t = E { r: 0.0, ..x.addf(x.r * (1.9 * g.unit() - 0.95)) };
            let a = exact(&t);
            let v = Re::exp(&x, 0);
            holds(&v.v, &Ball::exp(&a, 300).unwrap().mul_2exp(-v.e), true);
            if x.h > 0.0 {
                holds(&Re::log(&x, 0), &Ball::log(&a, 300).unwrap(), true);
                holds(&Re::sqrt(&x, 0), &Ball::sqrt(&a, 300).unwrap(), true);
            }
            let (s, c) = Re::sincos(&x, 0);
            holds(&s, &a.sin(300).unwrap(), true);
            holds(&c, &a.cos(300).unwrap(), true);
            let y = g.e(4);
            holds(&Re::div(&y, &x, 0), &Ball::div(&exact(&y), &a, 300).unwrap(), true);
            holds(&Val::mul(&y, &x, 0), &Ball::mul(&exact(&y), &a, 300), true);
        }
    }

    #[test]
    fn reciprocal_gamma() {
        let mut g = Rng(10);
        for i in 0..1500 {
            let x = (g.unit() - 0.5) * if i % 3 == 0 { 2000.0 } else { 90.0 };
            let v = <E as Re>::f(x).rgamma(0);
            let w = <Ball as Re>::f(x).rgamma(300);
            holds(&v.v, &w.v.mul_2exp(w.e - v.e), true);
            assert!(v.v.bits() > 80.0, "{x} {v:?}");
        }
        for (x, y) in [(1.0, 1.0), (2.0, 1.0), (4.0, 1.0 / 6.0), (0.5, 0.5641895835477563), (-0.5, -0.28209479177387814)] {
            let v = <E as Re>::f(x).rgamma(0);
            assert!((ldexp(v.v.h, v.e) - y).abs() <= 2e-16 * f64::abs(y));
        }
        assert_eq!(<E as Re>::f(-3.0).rgamma(0).v.h, 0.0);
    }

    /// Every operation with arguments and results down to the subnormal numbers.
    #[test]
    fn operations_near_underflow_are_enclosures() {
        let mut g = Rng(12);
        for _ in 0..40000 {
            let mut tiny = |lo: u64, n: u64| {
                let mut x = g.e(0);
                let k = -((lo + g.next() % n) as i64);
                x.h = ldexp(x.h, k);
                x.l = ldexp(x.l, k);
                x
            };
            let (x, y) = (tiny(300, 760), tiny(300, 760));
            let z = tiny(0, 60);
            let (a, b, c) = (exact(&x), exact(&y), exact(&z));
            holds(&Val::add(&x, &y, 0), &Ball::add(&a, &b, 4000), true);
            holds(&x.addf(y.h), &Ball::add(&a, &<Ball as Re>::f(y.h), 4000), true);
            holds(&Val::mul(&x, &y, 0), &Ball::mul(&a, &b, 4000), true);
            holds(&Val::mul(&x, &z, 0), &Ball::mul(&a, &c, 4000), true);
            holds(&x.mulf(z.h), &Ball::mul(&a, &<Ball as Re>::f(z.h), 4000), true);
            holds(&Re::div(&x, &z, 0), &Ball::div(&a, &c, 4000).unwrap(), true);
            let q = Re::div(&x, &y, 0);
            if q.ok() {
                holds(&q, &Ball::div(&a, &b, 4000).unwrap(), true);
            }
            // shifts into the subnormal range, of a value with a large bound of its own too
            for r in [0.0, 1e-3] {
                let w = E { r: x.h.abs() * r, ..x };
                let k = -(g.next() as i64 & 1023);
                let v = Val::shift(&w, k);
                let top = Ball::mul(&Ball::add(&a, &<Ball as Re>::f(w.r), 4000), &Ball::one(), 4000).mul_2exp(k);
                holds(&v, &top, true);
                assert!(v.size() >= ldexp(w.h.abs(), k));
            }
        }
        for _ in 0..40000 {
            let (x, k) = (g.unit() + 0.5, 900 + (g.next() % 300) as i64);
            let y = ldexp_up(x, -k);
            assert!(ldexp(y, 600) >= ldexp(x, 600 - k) && y > 0.0 && (y == ldexp(x, -k) || y.to_bits() == ldexp(x, -k).to_bits() + 1));
        }
    }

    /// `out` of a ball: both ends lie within the bound, which is finite whatever the radius is against the midpoint
    /// (a radius beyond every exponent of use: no bound).
    #[test]
    fn a_ball_as_doubles_keeps_its_bound() {
        let two = |k: i64| <Ball as Re>::f(1.0).mul_2exp(k);
        for m in [0.0, 1.0, -0.7, 5e-324] {
            for k in [-5000, -60, 0, 850, 899, 950, 1100, 5000, 1_000_000_000, 2_000_000_000_000_000] {
                let b = <Ball as Re>::f(m).add_error(Mag::pow2(k));
                let (v, e, r) = Re::out(&b);
                assert!(r > 0.0 && r.is_infinite() == (k > 1 << 50), "{m} 2^{k}: {v} {e} {r}");
                if r.is_infinite() {
                    continue;
                }
                for end in [two(k), two(k).neg()] {
                    let d = Ball::sub(&Ball::add(&<Ball as Re>::f(m), &end, 4000).mul_2exp(-e), &<Ball as Re>::f(v), 4000);
                    assert!(!Ball::sub(&d.abs(), &<Ball as Re>::f(r), 4000).is_positive(), "{m} 2^{k}: {v} {e} {r}");
                }
            }
        }
        assert_eq!(Re::out(&<Ball as Re>::f(1.0).add_error(Mag::INF)).2, f64::INFINITY);
    }

    #[test]
    fn plain_logarithm_arctangent_and_scaling() {
        for i in 1..2000 {
            let x = i as f64 * 0.013;
            assert!((ln(x) - x.ln()).abs() <= 4e-16 * x.ln().abs().max(1.0));
            assert!((atan(x) - x.atan()).abs() < 1e-15 && (atan(-x) + x.atan()).abs() < 1e-15);
        }
        assert_eq!(ldexp(1.0, -1074), 5e-324);
        assert_eq!(ldexp(1.0, -1076), 0.0);
        assert_eq!(ldexp(1.0, 1024), f64::INFINITY);
        assert_eq!(ldexp(5e-324, 1074), 1.0);
        assert_eq!(ldexp(0.75, -1073), 1e-323);
        assert_eq!(ldexp(3.0, i64::MAX), f64::INFINITY);
        assert_eq!(ldexp(3.0, i64::MIN), 0.0);
    }
}
