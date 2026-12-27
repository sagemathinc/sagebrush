// SPDX-License-Identifier: MIT OR Apache-2.0
//! Real intervals "midpoint +- radius". One interface, two kinds: `Fix<N>`, N words on the stack (fast, up to a few
//! thousand bits), and `Big`, the engine's `Ball` (any precision). Every operation returns an interval that contains
//! the result for all numbers of the operands; an impossible one (division by an interval with 0) returns the whole line.
//! The operations stay out of line: each costs far more than its call, and the formulas are compiled for six kinds.
use sagebrush_ball::{Ball, Mag};
use sagebrush_bigint::{BigInt, Sign};
use std::sync::OnceLock;

use crate::{Error, Poll};

pub trait Num: Clone {
    fn from_ball(b: &Ball, p: u64) -> Self;
    fn to_ball(&self) -> Ball;
    /// |k| < 2^63.
    fn from_i64(k: i64) -> Self;
    fn add(&self, o: &Self, p: u64) -> Self;
    fn mul(&self, o: &Self, p: u64) -> Self;
    fn mul_i(&self, k: i64, p: u64) -> Self;
    fn div_i(&self, k: i64, p: u64) -> Self;
    fn div(&self, o: &Self, p: u64) -> Self;
    fn neg(&self) -> Self;
    /// self 2^k.
    fn shl(&self, k: i64) -> Self;
    /// An upper bound of |x| over the interval.
    fn hi(&self) -> Mag;
    /// A lower bound of |x| over the interval (0 if it contains 0).
    fn lo(&self) -> Mag;
    /// 1 or -1 if every number has that sign, else 0.
    fn sign(&self) -> i32;
    fn widen(&self, r: Mag) -> Self;
    fn rad(&self) -> Mag;
    /// The midpoint as an exact number.
    fn mid(&self) -> Self;
    /// The midpoint as (f, e), f 2^e with 1/2 <= |f| < 1, or (0, 0).
    fn frexp(&self) -> (f64, i64);

    fn zero() -> Self {
        Self::from_i64(0)
    }
    #[inline(never)]
    fn sub(&self, o: &Self, p: u64) -> Self {
        self.add(&o.neg(), p)
    }
    /// A finite double, exactly.
    #[inline(never)]
    fn from_f64(x: f64) -> Self {
        Self::from_ball(&Ball::from_f64_exact(x).unwrap_or_else(Ball::indeterminate), 128)
    }
    #[inline(never)]
    fn approx(&self) -> f64 {
        let (f, e) = self.frexp();
        ldexp(f, e)
    }
    /// Square root of a positive interval: Newton's method on midpoints gives s, and
    /// |s - sqrt a| = |s^2 - a|/(s + sqrt a) <= |s^2 - a|/s for every a > 0.
    #[inline(never)]
    fn sqrt(&self, p: u64) -> Self {
        if self.sign() != 1 {
            return if self.hi().is_zero() { Self::zero() } else { Self::zero().widen(Mag::INF) };
        }
        let (f, e) = self.frexp();
        let odd = e.rem_euclid(2);
        let mut s = Self::from_f64(ldexp(f, odd).sqrt()).shl((e - odd) / 2);
        let a = self.mid();
        let mut good = 50;
        while good < p {
            s = s.add(&a.div(&s, p), p).shl(-1).mid();
            good *= 2;
        }
        let d = s.mul(&s, p).sub(self, p);
        s.widen(d.hi().div(s.lo()))
    }
    #[inline(never)]
    fn pow(&self, mut k: u64, p: u64) -> Self {
        let (mut r, mut b) = (Self::from_i64(1), self.clone());
        while k > 0 {
            if k & 1 == 1 {
                r = r.mul(&b, p);
            }
            k >>= 1;
            if k > 0 {
                b = b.mul(&b, p);
            }
        }
        r
    }
}

/// x 2^k in doubles (to infinity or 0 where it must).
pub fn ldexp(mut x: f64, mut k: i64) -> f64 {
    while k > 1000 && x != 0.0 && x.is_finite() {
        x *= f64::from_bits((1000 + 1023) << 52);
        k -= 1000;
    }
    while k < -1000 && x != 0.0 && x.is_finite() {
        x *= f64::from_bits(23 << 52);
        k += 1000;
    }
    if x == 0.0 || !x.is_finite() {
        return x;
    }
    x * f64::from_bits(((k + 1023) as u64) << 52)
}

/// The bits of a positive finite double: x = m 2^e.
fn parts(x: f64) -> (u128, i64) {
    let b = x.to_bits();
    let (f, e) = (b & ((1 << 52) - 1), (b >> 52) as i64 & 0x7ff);
    if e == 0 { (f as u128, -1074) } else { ((f | 1 << 52) as u128, e - 1075) }
}
/// An upper bound, as a radius, of a number >= 0 that was computed in doubles with relative error below 10^-9.
pub fn mag_up(x: f64) -> Mag {
    if !(x >= 0.0 && x < 1e300) {
        return Mag::INF;
    }
    let (m, e) = parts(x * (1.0 + 1e-9));
    Mag::from_u128_up(m, e).max(Mag::pow2(-1000))
}
/// A lower bound of a number > 0 computed in doubles with relative error below 10^-9.
pub fn mag_down(x: f64) -> Mag {
    if !(x > 1e-290 && x < 1e300) {
        return Mag::ZERO;
    }
    let (m, e) = parts(x * (1.0 - 1e-9));
    Mag::from_u128_down(m, e)
}

/// m^k rounded up.
pub fn mag_pow(m: Mag, mut k: u64) -> Mag {
    let (mut r, mut b) = (Mag::from_u64(1), m);
    while k > 0 {
        if k & 1 == 1 {
            r = r.mul(b);
        }
        k >>= 1;
        if k > 0 {
            b = b.mul(b);
        }
    }
    r
}

/// log2 of a radius, roughly (choice of lengths only).
pub fn mag_lg(m: Mag) -> f64 {
    if m.is_zero() {
        -1e18
    } else if m.is_inf() {
        1e18
    } else {
        m.top() as f64
    }
}

/// A constant from tables.rs (word/2^3200 2^e), or from the engine when more bits are needed.
fn constant<T: Num>(cell: &'static OnceLock<Ball>, words: &[u64], e: i64, more: fn(u64) -> Ball, p: u64) -> T {
    let bits = 64 * words.len() as i64;
    if p as i64 + 16 > bits {
        return T::from_ball(&more(p + 16), p);
    }
    let make = || {
        let m = words.iter().rev().fold(BigInt::from(0), |b, &w| (b << 64u32) + w);
        Ball::with_radius(m, e - bits, Mag::pow2(e - bits))
    };
    T::from_ball(cell.get_or_init(make), p)
}
pub fn pi<T: Num>(p: u64) -> T {
    static C: OnceLock<Ball> = OnceLock::new();
    constant(&C, &crate::tables::PI, 2, sagebrush_ball::pi, p)
}
pub fn ln2<T: Num>(p: u64) -> T {
    static C: OnceLock<Ball> = OnceLock::new();
    constant(&C, &crate::tables::LN2, 0, sagebrush_ball::ln2, p)
}

/// (sin z, cos z) of an exact z >= 0.
pub fn sin_cos<T: Num>(z: &T, p: u64, poll: &mut Poll) -> Result<(T, T), Error> {
    let (_, e) = z.frexp();
    if e > 40 {
        let b = z.to_ball();
        let f = |v: Option<Ball>| T::from_ball(&v.unwrap_or_else(Ball::indeterminate), p);
        return Ok((f(b.sin(p)), f(b.cos(p))));
    }
    let half_pi = pi::<T>(p).shl(-1);
    let n = (z.approx() * std::f64::consts::FRAC_2_PI).round() as i64;
    let r = if n == 0 { z.clone() } else { z.sub(&half_pi.mul_i(n, p), p) };
    // Taylor: |r| < 1, so the terms fall and alternate and the tail is at most the first term left out
    let r2 = r.mul(&r, p);
    let (mut s, mut c) = (r.clone(), T::from_i64(1));
    let (mut ts, mut tc) = (r.clone(), T::from_i64(1));
    let floor = Mag::pow2(-(p as i64));
    let mut k = 1;
    loop {
        poll.tick(p)?;
        tc = tc.mul(&r2, p).div_i(-(2 * k - 1) * (2 * k), p);
        ts = ts.mul(&r2, p).div_i(-(2 * k) * (2 * k + 1), p);
        c = c.add(&tc, p);
        s = s.add(&ts, p);
        k += 1;
        if tc.hi() <= floor {
            // (relative for small r: |ts| <= |r| |tc|)
            let tail = tc.hi();
            c = c.widen(tail);
            s = s.widen(ts.hi().max(tail.mul(r.hi())));
            break;
        }
    }
    Ok(match n.rem_euclid(4) {
        0 => (s, c),
        1 => (c, s.neg()),
        2 => (s.neg(), c.neg()),
        _ => (c.neg(), s),
    })
}

/// ln x of a positive x: x = 2^k f with 0.7 < f < 1.42, ln f = 2 atanh((f-1)/(f+1)).
pub fn ln<T: Num>(x: &T, p: u64, poll: &mut Poll) -> Result<T, Error> {
    if x.sign() != 1 {
        return Ok(T::zero().widen(Mag::INF));
    }
    let (f, mut k) = x.frexp();
    if f < std::f64::consts::FRAC_1_SQRT_2 {
        k -= 1;
    }
    let one = T::from_i64(1);
    let y = x.shl(-k);
    let u = y.sub(&one, p).div(&y.add(&one, p), p);
    let u2 = u.mul(&u, p);
    let (mut s, mut t) = (u.clone(), u.clone());
    let floor = u.hi().mul(Mag::pow2(-(p as i64)));
    let mut j = 1;
    while !t.hi().is_zero() {
        poll.tick(p)?;
        t = t.mul(&u2, p);
        if t.hi() <= floor {
            // the rest is at most t (1 + u^2 + ...) <= 2 t, as u^2 < 1/2
            s = s.widen(t.hi().mul_2exp(1));
            break;
        }
        s = s.add(&t.div_i(2 * j + 1, p), p);
        j += 1;
    }
    let s = s.shl(1);
    Ok(if k == 0 { s } else { s.add(&ln2::<T>(p).mul_i(k, p), p) })
}

// ------------------------------------------------------------------ the engine's ball

#[derive(Clone, Debug)]
pub struct Big(Ball);

impl Num for Big {
    #[inline(never)]
    fn from_ball(b: &Ball, p: u64) -> Self {
        Big(b.rounded(p))
    }
    #[inline(never)]
    fn to_ball(&self) -> Ball {
        self.0.clone()
    }
    #[inline(never)]
    fn from_i64(k: i64) -> Self {
        Big(Ball::from_i64(k))
    }
    #[inline(never)]
    fn add(&self, o: &Self, p: u64) -> Self {
        Big(self.0.add(&o.0, p))
    }
    #[inline(never)]
    fn mul(&self, o: &Self, p: u64) -> Self {
        Big(self.0.mul(&o.0, p))
    }
    #[inline(never)]
    fn mul_i(&self, k: i64, p: u64) -> Self {
        Big(self.0.mul_i64(k, p))
    }
    #[inline(never)]
    fn div_i(&self, k: i64, p: u64) -> Self {
        self.div(&Big(Ball::from_i64(k)), p)
    }
    #[inline(never)]
    fn div(&self, o: &Self, p: u64) -> Self {
        Big(self.0.div(&o.0, p).unwrap_or_else(Ball::indeterminate))
    }
    #[inline(never)]
    fn neg(&self) -> Self {
        Big(self.0.neg())
    }
    #[inline(never)]
    fn shl(&self, k: i64) -> Self {
        Big(self.0.mul_2exp(k))
    }
    #[inline(never)]
    fn hi(&self) -> Mag {
        self.0.upper_abs()
    }
    fn lo(&self) -> Mag {
        self.0.lower_abs()
    }
    fn sign(&self) -> i32 {
        self.0.is_positive() as i32 - self.0.is_negative() as i32
    }
    #[inline(never)]
    fn widen(&self, r: Mag) -> Self {
        Big(self.0.add_error(r))
    }
    fn rad(&self) -> Mag {
        self.0.rad()
    }
    #[inline(never)]
    fn mid(&self) -> Self {
        let (m, e) = self.0.mid();
        Big(Ball::exact(m, e))
    }
    #[inline(never)]
    fn frexp(&self) -> (f64, i64) {
        let (m, e) = self.0.mid();
        let b = m.bits() as i64;
        if b == 0 {
            return (0.0, 0);
        }
        (Ball::exact(m, -b).to_f64_approx(), e + b)
    }
}

// ------------------------------------------------------------------ N words

/// (-1)^neg 0.m 2^e +- r: m has its top bit set (or is 0), least word first.
#[derive(Clone, Debug)]
pub struct Fix<const N: usize> {
    m: [u64; N],
    e: i64,
    neg: bool,
    r: Mag,
}

impl<const N: usize> Fix<N> {
    const BITS: i64 = 64 * N as i64;

    fn is_zero(&self) -> bool {
        self.m[N - 1] == 0
    }
    fn whole_line() -> Self {
        Fix { m: [0; N], e: 0, neg: false, r: Mag::INF }
    }
    /// One unit in the last place.
    fn ulp(e: i64) -> Mag {
        Mag::pow2(e - Self::BITS)
    }
    fn mid_up(&self) -> Mag {
        if self.is_zero() {
            Mag::ZERO
        } else {
            let low = self.m[..N - 1].iter().any(|&w| w != 0);
            Mag::from_u128_up(self.m[N - 1] as u128 + low as u128, self.e - 64)
        }
    }
    fn mid_down(&self) -> Mag {
        Mag::from_u128_down(self.m[N - 1] as u128, self.e - 64)
    }
    /// Shift left until the top bit is set.
    #[inline(never)]
    fn normal(mut m: [u64; N], mut e: i64, neg: bool, r: Mag) -> Self {
        let Some(top) = m.iter().rposition(|&w| w != 0) else {
            return Fix { m, e: 0, neg: false, r };
        };
        let w = N - 1 - top;
        if w > 0 {
            for i in (0..N).rev() {
                m[i] = if i >= w { m[i - w] } else { 0 };
            }
            e -= 64 * w as i64;
        }
        let s = m[N - 1].leading_zeros();
        if s > 0 {
            for i in (0..N).rev() {
                m[i] = (m[i] << s) | if i > 0 { m[i - 1] >> (64 - s) } else { 0 };
            }
            e -= s as i64;
        }
        Fix { m, e, neg, r }
    }
}

/// a >= b for equally long numbers.
fn geq(a: &[u64], b: &[u64]) -> bool {
    for (x, y) in a.iter().rev().zip(b.iter().rev()) {
        if x != y {
            return x > y;
        }
    }
    true
}

impl<const N: usize> Num for Fix<N> {
    #[inline(never)]
    fn from_ball(b: &Ball, _p: u64) -> Self {
        if !b.is_finite() {
            return Self::whole_line();
        }
        let b = b.rounded(Self::BITS as u64 - 2);
        let (m, e) = b.mid();
        let neg = m.sign() == Sign::Minus;
        let digits = m.magnitude().to_u64_digits();
        // (rounded to fewer bits than we have, so it fits)
        if digits.len() > N {
            return Self::whole_line();
        }
        let mut w = [0; N];
        w[..digits.len()].copy_from_slice(&digits);
        Self::normal(w, e + Self::BITS, neg, b.rad())
    }
    #[inline(never)]
    fn to_ball(&self) -> Ball {
        let mut b = BigInt::from(0);
        for &w in self.m.iter().rev() {
            b = (b << 64u32) + w;
        }
        if self.neg {
            b = -b;
        }
        Ball::with_radius(b, self.e - Self::BITS, self.r)
    }
    #[inline(never)]
    fn from_i64(k: i64) -> Self {
        let mut m = [0; N];
        m[N - 1] = k.unsigned_abs();
        Self::normal(m, 64, k < 0, Mag::ZERO)
    }
    #[inline(never)]
    fn add(&self, o: &Self, _p: u64) -> Self {
        let mut r = self.r.add(o.r);
        if self.is_zero() {
            return Fix { r, ..o.clone() };
        }
        if o.is_zero() {
            return Fix { r, ..self.clone() };
        }
        let (a, b) = if self.e >= o.e { (self, o) } else { (o, self) };
        let d = a.e - b.e;
        if d >= Self::BITS {
            return Fix { r: r.add(b.mid_up()), ..a.clone() };
        }
        // b shifted down by d bits, the bits that fall off counted as one unit
        let (w, s) = ((d / 64) as usize, (d % 64) as u32);
        let mut t = [0u64; N];
        let mut lost = b.m[..w].iter().any(|&x| x != 0);
        if s == 0 {
            t[..N - w].copy_from_slice(&b.m[w..]);
        } else {
            lost |= b.m[w] << (64 - s) != 0;
            for i in 0..N - w {
                t[i] = (b.m[i + w] >> s) | if i + w + 1 < N { b.m[i + w + 1] << (64 - s) } else { 0 };
            }
        }
        if lost {
            r = r.add(Self::ulp(a.e));
        }
        let mut m = a.m;
        if a.neg == b.neg {
            let mut c = false;
            for i in 0..N {
                let (x, c1) = m[i].overflowing_add(t[i]);
                let (x, c2) = x.overflowing_add(c as u64);
                m[i] = x;
                c = c1 | c2;
            }
            if c {
                if m[0] & 1 == 1 {
                    r = r.add(Self::ulp(a.e + 1));
                }
                for i in 0..N {
                    m[i] = (m[i] >> 1) | if i + 1 < N { m[i + 1] << 63 } else { 1 << 63 };
                }
                return Fix { m, e: a.e + 1, neg: a.neg, r };
            }
            return Fix { m, e: a.e, neg: a.neg, r };
        }
        let swap = !geq(&m, &t);
        let (x, y) = if swap { (&t, &m) } else { (&m, &t) };
        let mut z = [0u64; N];
        let mut c = false;
        for i in 0..N {
            let (v, c1) = x[i].overflowing_sub(y[i]);
            let (v, c2) = v.overflowing_sub(c as u64);
            z[i] = v;
            c = c1 | c2;
        }
        Self::normal(z, a.e, a.neg ^ swap, r)
    }
    #[inline(never)]
    fn mul(&self, o: &Self, _p: u64) -> Self {
        // |xy - ab| <= |a| s + |b| r + r s
        let mut r = Mag::ZERO;
        if !o.r.is_zero() {
            r = self.mid_up().mul(o.r);
        }
        if !self.r.is_zero() {
            r = r.add(o.mid_up().add(o.r).mul(self.r));
        }
        if self.is_zero() || o.is_zero() {
            return Fix { m: [0; N], e: 0, neg: false, r };
        }
        // the 2N-word product: low half in lo, high half in m
        let mut lo = [0u64; N];
        let mut m = [0u64; N];
        for i in 0..N {
            let mut c = 0u64;
            let x = self.m[i] as u128;
            for j in 0..N {
                let k = i + j;
                let at = if k < N { &mut lo[k] } else { &mut m[k - N] };
                let v = x * o.m[j] as u128 + *at as u128 + c as u128;
                *at = v as u64;
                c = (v >> 64) as u64;
            }
            m[i] = c;
        }
        let mut e = self.e + o.e;
        if m[N - 1] >> 63 == 0 {
            for i in (0..N).rev() {
                m[i] = (m[i] << 1) | if i > 0 { m[i - 1] >> 63 } else { lo[N - 1] >> 63 };
            }
            e -= 1;
        }
        // (exact products of short numbers stay exact)
        if lo[..N - 1].iter().any(|&w| w != 0) || lo[N - 1] << 1 != 0 || (e == self.e + o.e && lo[N - 1] != 0) {
            r = r.add(Self::ulp(e));
        }
        Fix { m, e, neg: self.neg != o.neg, r }
    }
    #[inline(never)]
    fn mul_i(&self, k: i64, _p: u64) -> Self {
        let q = k.unsigned_abs();
        let mut r = self.r.mul_u64(q);
        if q == 0 || self.is_zero() {
            return Fix { m: [0; N], e: 0, neg: false, r };
        }
        let mut m = [0u64; N];
        let mut c = 0u64;
        for i in 0..N {
            let v = self.m[i] as u128 * q as u128 + c as u128;
            m[i] = v as u64;
            c = (v >> 64) as u64;
        }
        let mut e = self.e;
        if c > 0 {
            let s = 64 - c.leading_zeros();
            let out = if s == 64 { m[0] } else { m[0] << (64 - s) };
            for i in 0..N {
                let up = if i + 1 < N { m[i + 1] } else { c };
                m[i] = if s == 64 { up } else { (m[i] >> s) | (up << (64 - s)) };
            }
            e += s as i64;
            if out != 0 {
                r = r.add(Self::ulp(e));
            }
        }
        Fix { m, e, neg: self.neg != (k < 0), r }
    }
    #[inline(never)]
    fn div_i(&self, k: i64, _p: u64) -> Self {
        let q = k.unsigned_abs();
        if q == 0 {
            return Self::whole_line();
        }
        let r = if self.r.is_zero() { Mag::ZERO } else { self.r.div_u64(q) };
        if self.is_zero() {
            return Fix { r, ..self.clone() };
        }
        let mut m = [0u64; N];
        let mut rem = 0u64;
        for i in (0..N).rev() {
            let v = ((rem as u128) << 64) | self.m[i] as u128;
            m[i] = (v / q as u128) as u64;
            rem = (v % q as u128) as u64;
        }
        // one word more, so that the shift brings in true digits
        let v = (rem as u128) << 64;
        let extra = (v / q as u128) as u64;
        let exact = v % q as u128 == 0;
        let mut f = Self::normal(m, self.e, self.neg != (k < 0), r);
        let s = self.e - f.e;
        let mut inexact = !exact;
        if (1..64).contains(&s) {
            f.m[0] |= extra >> (64 - s);
            inexact |= extra << s != 0;
        } else if s == 64 {
            f.m[0] = extra;
        } else {
            inexact |= extra != 0;
        }
        if inexact {
            f.r = f.r.add(Self::ulp(f.e));
        }
        f
    }
    #[inline(never)]
    fn div(&self, o: &Self, _p: u64) -> Self {
        let den = o.lo();
        if den.is_zero() || o.r.is_inf() || self.r.is_inf() {
            return Self::whole_line();
        }
        let mut r = Mag::ZERO;
        if !o.r.is_zero() || !self.r.is_zero() {
            // |x/y - a/b| <= (|a| s + |b| r)/(|b| (|b| - s)) = (|a/b| s + r)/(|b| - s)
            r = self.mid_up().div(o.mid_down()).mul(o.r).add(self.r).div(den);
        }
        if self.is_zero() {
            return Fix { m: [0; N], e: 0, neg: false, r };
        }
        // long division (Handbook of Applied Cryptography, 14.20): the remainder in u
        let v = &o.m;
        let (vh, vl) = (v[N - 1] as u128, if N > 1 { v[N - 2] as u128 } else { 0 });
        let mut u = self.m;
        let mut e = self.e - o.e;
        if geq(&u, v) {
            // a quotient >= 1: take its half, so that the first digit is right
            let out = u[0] & 1;
            for i in 0..N {
                u[i] = (u[i] >> 1) | if i + 1 < N { u[i + 1] << 63 } else { 0 };
            }
            e += 1;
            if out == 1 {
                // half a unit of the last place of u, below one unit of the quotient (v >= 1/2)
                r = r.add(Self::ulp(e));
            }
        }
        let mut q = [0u64; N];
        for j in (0..N).rev() {
            // u = u 2^64 (u < v always), one digit
            let n0 = if N > 1 { u[N - 2] } else { 0 };
            // digits of the shifted remainder, most significant first: u[N-1], u[N-2], ...
            let hi = ((u[N - 1] as u128) << 64) | n0 as u128;
            let mut qh = if u[N - 1] as u128 >= vh { u64::MAX as u128 } else { hi / vh };
            let mut rh = hi - qh * vh;
            let n1 = if N > 2 { u[N - 3] as u128 } else { 0 };
            while rh >> 64 == 0 && qh * vl > ((rh << 64) | n1) {
                qh -= 1;
                rh += vh;
            }
            // u 2^64 - qh v
            let (mut borrow, mut carry) = (0u64, 0u64);
            let mut w = [0u64; N];
            for i in 0..N {
                let pr = qh * v[i] as u128 + carry as u128;
                carry = (pr >> 64) as u64;
                let from = if i == 0 { 0 } else { u[i - 1] };
                let (x, b1) = from.overflowing_sub(pr as u64);
                let (x, b2) = x.overflowing_sub(borrow);
                w[i] = x;
                borrow = (b1 | b2) as u64;
            }
            // the word above ends as 0; a borrow from it says the digit was one too large
            let (x, b1) = u[N - 1].overflowing_sub(carry);
            let (_, b2) = x.overflowing_sub(borrow);
            if b1 | b2 {
                qh -= 1;
                let mut c = false;
                for i in 0..N {
                    let (x, c1) = w[i].overflowing_add(v[i]);
                    let (x, c2) = x.overflowing_add(c as u64);
                    w[i] = x;
                    c = c1 | c2;
                }
            }
            u = w;
            q[j] = qh as u64;
        }
        if u.iter().any(|&w| w != 0) {
            r = r.add(Self::ulp(e));
        }
        Self::normal(q, e, self.neg != o.neg, r)
    }
    #[inline(never)]
    fn neg(&self) -> Self {
        Fix { neg: !self.neg && !self.is_zero(), ..self.clone() }
    }
    #[inline(never)]
    fn shl(&self, k: i64) -> Self {
        Fix { e: if self.is_zero() { 0 } else { self.e + k }, r: self.r.mul_2exp(k), ..self.clone() }
    }
    #[inline(never)]
    fn hi(&self) -> Mag {
        self.mid_up().add(self.r)
    }
    fn lo(&self) -> Mag {
        if self.r.is_zero() {
            return self.mid_down();
        }
        if self.is_zero() || self.r.is_inf() {
            return Mag::ZERO;
        }
        // the top word minus the radius in units of that word, rounded against us
        let unit = self.e - 64;
        let q = self.r.div(Mag::pow2(unit));
        if q.top() > 64 {
            return Mag::ZERO;
        }
        let Some((qm, qe)) = q.to_dyadic() else { return Mag::ZERO };
        let qm = u64::try_from(&qm).unwrap_or(u64::MAX) as u128;
        let k = if qe >= 0 { qm << qe.min(64) } else if qe < -64 { 1 } else { (qm >> -qe) + 1 };
        let t = self.m[N - 1] as u128;
        if k >= t { Mag::ZERO } else { Mag::from_u128_down(t - k, unit) }
    }
    fn sign(&self) -> i32 {
        if self.lo().is_zero() {
            0
        } else if self.neg {
            -1
        } else {
            1
        }
    }
    #[inline(never)]
    fn widen(&self, r: Mag) -> Self {
        Fix { r: self.r.add(r), ..self.clone() }
    }
    fn rad(&self) -> Mag {
        self.r
    }
    #[inline(never)]
    fn mid(&self) -> Self {
        Fix { r: Mag::ZERO, ..self.clone() }
    }
    #[inline(never)]
    fn frexp(&self) -> (f64, i64) {
        if self.is_zero() {
            return (0.0, 0);
        }
        let f = (self.m[N - 1] >> 11) as f64 / (1u64 << 53) as f64;
        (if self.neg { -f } else { f }, self.e)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// xorshift
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        /// numbers with runs of 0 and 1 words, so that carries, borrows and digit corrections occur
        fn fix<const N: usize>(&mut self, wide: bool) -> Fix<N> {
            let mut m = [0u64; N];
            for w in m.iter_mut() {
                *w = match self.next() % 5 {
                    0 => 0,
                    1 => u64::MAX,
                    2 => 1 << (self.next() % 64),
                    _ => self.next(),
                };
            }
            if self.next() % 3 > 0 {
                m[N - 1] |= 1 << 63;
            }
            let e = (self.next() % 200) as i64 - 100;
            let r = if wide { Mag::from_u64(self.next() >> 34).mul_2exp(e - (self.next() % 300) as i64) } else { Mag::ZERO };
            Fix::normal(m, e, self.next() & 1 == 1, r)
        }
    }

    /// The ends and the middle of a ball, as exact numbers.
    fn points(x: &Ball) -> [Ball; 3] {
        let ((a, i), (b, j), (c, k)) = (x.lower(), x.mid(), x.upper());
        [Ball::exact(a, i), Ball::exact(b, j), Ball::exact(c, k)]
    }

    /// A result must not be much wider than the ball of the same operation in high precision.
    fn within(what: &str, got: &Ball, want: &Ball, slack: i64) {
        let (g, w) = (got.rad(), want.rad());
        let size = want.upper_abs().mul_2exp(-slack);
        assert!(g <= w.mul_u64(3).add(size), "{what} too wide: {g:?} {w:?}");
    }

    fn against_ball<const N: usize>(seed: u64) {
        let mut g = Rng(seed);
        let p = 64 * N as u64;
        let q = 3 * p + 700;
        let slack = p as i64 - 3;
        for i in 0..20000 {
            let (a, b): (Fix<N>, Fix<N>) = (g.fix(i % 2 == 0), g.fix(i % 3 == 0));
            let (x, y) = (a.to_ball(), b.to_ball());
            assert_eq!(a.neg().to_ball().mid(), x.neg().mid());
            for (u, v) in points(&x).iter().flat_map(|u| points(&y).map(|v| (u.clone(), v))) {
                assert!(a.mul(&b, p).to_ball().contains(&u.mul(&v, q)), "mul");
                if let (true, Some(w)) = (b.sign() != 0, u.div(&v, q)) {
                    assert!(a.div(&b, p).to_ball().contains(&w), "div");
                }
            }
            within("mul", &a.mul(&b, p).to_ball(), &x.mul(&y, q), slack);
            let s = a.add(&b, p).to_ball();
            assert!(s.contains(&x.add(&y, q)), "add");
            assert!(s.rad() <= x.rad().add(y.rad()).mul_u64(2).add(x.upper_abs().max(y.upper_abs()).mul_2exp(-slack)));
            let k = (g.next() >> (g.next() % 63 + 1)) as i64 * if g.next() & 1 == 1 { 1 } else { -1 };
            for u in points(&x) {
                assert!(a.mul_i(k, p).to_ball().contains(&u.mul_i64(k, q)), "mul_i");
                assert!(k == 0 || a.div_i(k, p).to_ball().contains(&u.div(&Ball::from_i64(k), q).unwrap()), "div_i");
            }
            within("mul_i", &a.mul_i(k, p).to_ball(), &x.mul_i64(k, q), slack);
            if k != 0 {
                within("div_i", &a.div_i(k, p).to_ball(), &x.div(&Ball::from_i64(k), q).unwrap(), slack);
            }
            let d = a.div(&b, p).to_ball();
            match y.contains_zero() {
                true => assert!(!d.is_finite()),
                false => {
                    if d.is_finite() {
                        assert!(d.contains(&x.mid_ball().div(&y.mid_ball(), q).unwrap()), "div");
                        assert!(d.overlaps(&x.div(&y, q).unwrap()));
                    }
                    if a.r.is_zero() && b.r.is_zero() {
                        within("div", &d, &x.div(&y, q).unwrap(), slack);
                    }
                }
            }
            // bounds
            assert!(a.hi() >= x.upper_abs().mul_down(Mag::from_u64(1)) && a.lo() <= x.lower_abs());
            assert!(a.sign() == 0 || (a.sign() > 0) == x.is_positive());
            if a.r.is_zero() && !a.is_zero() {
                assert!(a.sign() != 0);
            }
            if a.sign() == 1 {
                let s = a.sqrt(p);
                assert!(s.to_ball().contains(&x.mid_ball().sqrt(q).unwrap()), "sqrt");
                if a.r.is_zero() {
                    within("sqrt", &s.to_ball(), &x.sqrt(q).unwrap(), slack - 3);
                }
            }
        }
    }
    trait MidBall {
        fn mid_ball(&self) -> Ball;
    }
    impl MidBall for Ball {
        fn mid_ball(&self) -> Ball {
            let (m, e) = self.mid();
            Ball::exact(m, e)
        }
    }

    #[test]
    fn words_against_the_engines_ball() {
        against_ball::<3>(1);
        against_ball::<4>(2);
        against_ball::<6>(3);
        against_ball::<12>(4);
    }

    fn functions<T: Num>(p: u64) {
        for x in [1e-300, 1e-9, 0.3, 0.7853981633974483, 1.0, 1.5707963267948966, 3.0, 355.0, 1e9, 1e13, 1e300] {
            let (s, c) = sin_cos(&T::from_f64(x), p, &mut Poll::new(&mut || false)).unwrap();
            let b = Ball::from_f64_exact(x).unwrap();
            let (s, c) = (s.to_ball(), c.to_ball());
            assert!(s.overlaps(&b.sin(p + 80).unwrap()) && c.overlaps(&b.cos(p + 80).unwrap()), "{x}");
            assert!(s.rel_accuracy_bits() > p as i64 - 110 && c.rel_accuracy_bits() > p as i64 - 110, "{x}");
            let l = ln(&T::from_f64(x), p, &mut Poll::new(&mut || false)).unwrap().to_ball();
            assert!(l.overlaps(&b.log(p + 80).unwrap()), "{x}");
            assert!(x == 1.0 || l.rel_accuracy_bits() > p as i64 - 40);
        }
        let x = T::from_i64(3).div_i(7, p).widen(Mag::pow2(-60));
        for t in [-60i64, 60] {
            let y = Ball::from_i64(3).div_i64(7, p).add(&Ball::from_i64(t).div_i64(61, p).mul_2exp(-60), p);
            assert!(x.pow(5, p).to_ball().contains(&y.pow_i64(5, p + 80).unwrap()));
            assert!(x.sqrt(p).to_ball().contains(&y.sqrt(p + 80).unwrap()));
        }
        assert_eq!(T::from_f64(-0.75).approx(), -0.75);
        assert_eq!(T::from_i64(-(1 << 62)).approx(), -4611686018427387904.0);
    }

    /// A quotient that fits is exact: the last remainder is 0, so no radius is added.
    #[test]
    fn exact_quotients() {
        for (a, b, c) in [(21, 7, 3), (-1 << 40, 1 << 20, -1 << 20), (3 * 1_000_000_007, 3, 1_000_000_007)] {
            let q = Fix::<3>::from_i64(a).div(&Fix::from_i64(b), 192);
            assert!(q.r.is_zero() && q.sub(&Fix::from_i64(c), 192).is_zero(), "{a}/{b}");
        }
    }

    #[test]
    fn radii_from_doubles() {
        for x in [1.0, 0.1, 1e-200, 12345.678, 1e299] {
            let b = Ball::from_f64_exact(x).unwrap().upper_abs();
            assert!(mag_up(x) > b && mag_up(x) < b.mul(Mag::pow2(0).add(Mag::pow2(-28))));
            assert!(mag_down(x) < b && mag_down(x).mul(Mag::pow2(0).add(Mag::pow2(-28))) > b);
        }
        assert!(mag_up(f64::NAN).is_inf() && mag_up(-1.0).is_inf() && mag_up(f64::INFINITY).is_inf());
        assert!(mag_down(f64::NAN).is_zero() && mag_down(0.0).is_zero());
        assert!(mag_up(0.0) >= Mag::pow2(-1000));
    }

    #[test]
    fn constants_against_the_engine() {
        for p in [192, 3072, 3184, 3200] {
            let (a, b) = (pi::<Big>(p).to_ball(), ln2::<Big>(p).to_ball());
            assert!(a.overlaps(&sagebrush_ball::pi(3400)) && b.overlaps(&sagebrush_ball::ln2(3400)));
            assert!(a.rel_accuracy_bits() > p as i64 - 4 && b.rel_accuracy_bits() > p as i64 - 4);
        }
    }

    /// The series of sin, cos and ln cut off early (few bits asked for in wide words): the bounds for the rest must cover it.
    #[test]
    fn early_cuts_of_elementary_functions() {
        for x in [0.3, 0.7, 1.2, 2.0, 3.9, 5.0, 100.25] {
            let (b, z) = (Ball::from_f64_exact(x).unwrap(), Fix::<6>::from_f64(x));
            for p in [3, 8, 15, 40] {
                let (s, c) = sin_cos(&z, p, &mut Poll::new(&mut || false)).unwrap();
                assert!(s.to_ball().contains(&b.sin(600).unwrap()) && c.to_ball().contains(&b.cos(600).unwrap()), "{x} {p}");
                assert!(ln(&z, p, &mut Poll::new(&mut || false)).unwrap().to_ball().contains(&b.log(600).unwrap()), "{x} {p}");
            }
        }
    }

    #[test]
    fn functions_of_both_kinds() {
        functions::<Fix<3>>(192);
        functions::<Fix<6>>(384);
        functions::<Fix<48>>(3072);
        functions::<Fix<56>>(3584);
        functions::<Big>(500);
    }
}
