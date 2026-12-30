//! Complex numbers of ComplexField(p): two `Mp` parts of the same precision.
//!
//! Rewritten from public sources: R. Brent, P. Zimmermann, Modern Computer
//! Arithmetic (2.6.1, 3.1.8, 3.1.9); ISO/IEC 9899:TC3 draft N1256, Annex G
//! (G.5.1, G.6.4.1); NIST DLMF 4.2; the GNU MPFR manual (mpfr_pow_z); printed
//! answers of Sage 10.10.  The proofs are in
//! design/real-complex/symbolic.md, quoted as "S".
//!
//! Every part of a result is the exact value rounded once, to nearest, ties
//! to even.  A finite part outside the range of `Mp` is refused.

use crate::mpnum::{arith, refuse_range, round_int, round_q, Mp, Sp, MAX_EXP};
use num_traits::{One, Signed, ToPrimitive, Zero};
use sagebrush_bigint::{square, BigInt};
use std::f64::consts::LN_2;

#[derive(Clone, Debug)]
pub struct Mpc {
    pub re: Mp,
    pub im: Mp,
}

// ------------------------------------------------------------------ helpers

fn sgn(neg: bool) -> f64 {
    if neg {
        -1.0
    } else {
        1.0
    }
}

fn finite(x: &Mp) -> bool {
    x.sp == Sp::Fin
}

/// x 2^k for k >= 0.
fn shl(x: &BigInt, k: i64) -> BigInt {
    if k == 0 {
        x.clone()
    } else {
        x << k as usize
    }
}

/// a 2^i + b 2^j exactly, as (integer, exponent).
fn sum(a: &BigInt, i: i64, b: &BigInt, j: i64) -> (BigInt, i64) {
    let e = i.min(j);
    (shl(a, i - e) + shl(b, j - e), e)
}

/// Stand-ins for two parts x, y: the same kinds, signs and order of size.
/// The special values of * and / depend on nothing else (S 1).
fn stand_ins(x: &Mp, y: &Mp) -> (f64, f64) {
    let (mut u, mut v) = (kind(x), kind(y));
    if u.abs() == 1.0 && v.abs() == 1.0 {
        match abs(x).cmp_value(&abs(y)) {
            std::cmp::Ordering::Greater => u *= 2.0,
            std::cmp::Ordering::Less => v *= 2.0,
            std::cmp::Ordering::Equal => {}
        }
    }
    (u, v)
}

/// NaN, an infinity, a zero or 1, with the sign of x.
fn kind(x: &Mp) -> f64 {
    let size = match x.sp {
        Sp::NaN => return f64::NAN,
        Sp::Fin if x.is_zero() => 0.0,
        Sp::Fin => 1.0,
        _ => f64::INFINITY,
    };
    sgn(x.signbit()) * size
}

fn abs(x: &Mp) -> Mp {
    if x.signbit() {
        x.neg()
    } else {
        x.clone()
    }
}

/// G.5.1: an infinity becomes 1, anything else 0, with its sign.
fn boxed(x: f64) -> f64 {
    (if x.is_infinite() { 1.0f64 } else { 0.0 }).copysign(x)
}

fn nan_to_0(x: f64) -> f64 {
    if x.is_nan() {
        0.0
    } else {
        x
    }
}

/// z w with a part that is not finite (complexfield.md 9.2; G.5.1 paragraph 4).
fn mul_special((a, b): (f64, f64), (c, d): (f64, f64)) -> (f64, f64) {
    let r = (a * c - b * d, a * d + b * c);
    let iz = a.is_infinite() || b.is_infinite();
    let iw = c.is_infinite() || d.is_infinite();
    if !(r.0.is_nan() && r.1.is_nan() && (iz || iw)) {
        return r;
    }
    let f = |t: f64, inf: bool| if inf { boxed(t) } else { nan_to_0(t) };
    let (a, b, c, d) = (f(a, iz), f(b, iz), f(c, iw), f(d, iw));
    (f64::INFINITY * (a * c - b * d), f64::INFINITY * (a * d + b * c))
}

/// z/w with a part that is not finite, or w = 0 (the same places).
fn div_special((a, b): (f64, f64), (c, d): (f64, f64)) -> (f64, f64) {
    if c == 0.0 && d == 0.0 {
        let i = f64::INFINITY.copysign(c);
        return (i * a, i * b);
    }
    let quot = |a: f64, b: f64, c: f64, d: f64| (a * c + b * d, b * c - a * d);
    if c.is_finite() && d.is_finite() {
        let r = quot(a, b, c, d);
        if r.0.is_nan() && r.1.is_nan() && (a.is_infinite() || b.is_infinite()) {
            let r = quot(boxed(a), boxed(b), c, d);
            return (f64::INFINITY * r.0, f64::INFINITY * r.1);
        }
        return r;
    }
    if (c.is_infinite() || d.is_infinite()) && a.is_finite() && b.is_finite() {
        let r = quot(a, b, boxed(c), boxed(d));
        return (0.0 * r.0, 0.0 * r.1);
    }
    (f64::NAN, f64::NAN)
}

/// 1/z for z = 0, infinite or with a NaN (complexfield.md 9.2).
fn inv_special((c, d): (f64, f64)) -> (f64, f64) {
    if c.is_infinite() || d.is_infinite() {
        return (0.0 * sgn(c.is_sign_negative()), 0.0 * -sgn(d.is_sign_negative()));
    }
    (if c == 0.0 && d == 0.0 { f64::INFINITY.copysign(c) } else { f64::NAN }, f64::NAN)
}

/// log2 |n| for n != 0, from its top 64 bits.
fn log2_int(n: &BigInt) -> f64 {
    let n = n.abs();
    let s = n.bits().saturating_sub(64);
    (&n >> s as usize).to_f64().unwrap().log2() + s as f64
}

/// The last three bits of n (n mod 8, also for n < 0).
fn mod8(n: &BigInt) -> i64 {
    let r = (n % BigInt::from(8)).to_i64().unwrap();
    (r + 8) % 8
}

fn v2(n: &BigInt) -> u64 {
    n.trailing_zeros().unwrap_or(0)
}

/// Signs (-1, 0, 1) of the cosine and sine of j n pi/4.
fn direction(j: i64, n8: i64) -> (i32, i32) {
    let k = (j * n8).rem_euclid(8) as usize;
    ([1, 1, 0, -1, -1, -1, 0, 1][k], [0, 1, 1, 1, 0, -1, -1, -1][k])
}

/// j with arg(x + iy) = j pi/4 for a point on an axis or a diagonal, given by
/// the signs of its parts (not both 0).
fn octant(x: i32, y: i32) -> i64 {
    match (x, y) {
        (_, 0) => 2 - 2 * x as i64,
        (0, _) => 2 * y as i64,
        _ => y as i64 * (2 - x as i64),
    }
}

/// The sign of a zero part of z^n, n != 0 (complexfield.md 9.3): that of the first-order
/// term n z^(n-1) (the zero part of z) for z on an axis; + on a diagonal.
/// x, y are 0 or not, sx, sy their signs.
fn zero_sign((x, sx): (bool, f64), (y, sy): (bool, f64), n: &BigInt) -> f64 {
    if x && y {
        return 1.0;
    }
    let s = sgn(n.is_negative());
    let k = mod8(n) % 4;
    if !y {
        return if sx > 0.0 || k % 2 == 1 { s * sy } else { -s * sy };
    }
    match k {
        1 => s * sx,
        2 => s * sx * sy,
        3 => -s * sx,
        _ => -s * sx * sy,
    }
}

/// z^n, n not 0, 1, -1, for z = 0, infinite or with a NaN (complexfield.md 9.3).
fn pow_special(x: f64, y: f64, n: &BigInt) -> (f64, f64) {
    let pos = n.is_positive();
    let inf = x.is_infinite() || y.is_infinite();
    if x.is_nan() || y.is_nan() {
        return match (inf, pos) {
            (true, true) => (f64::INFINITY, f64::NAN),
            (true, false) => (0.0, 0.0),
            _ => (f64::NAN, f64::NAN),
        };
    }
    if !inf {
        return if pos { (0.0, 0.0) } else { (f64::INFINITY, f64::NAN) };
    }
    // the direction of z: only its infinite parts count
    let (a, b) = (boxed(x), boxed(y));
    let (c, s) = direction(octant(a as i32, b as i32), mod8(n));
    let (sx, sy) = (sgn(x.is_sign_negative()), sgn(y.is_sign_negative()));
    let mut zero = 0.0 * zero_sign((a != 0.0, sx), (b != 0.0, sy), n);
    if pos && ((x.is_finite() && x != 0.0) || (y.is_finite() && y != 0.0)) {
        // the limit (D12): the angle is off by about dt/R, a part is n |z|^n dt/R
        let dt = if a != 0.0 { sx * sy } else { -sx * sy };
        zero = f64::INFINITY * dt * (if c != 0 { c } else { -s }) as f64;
    }
    let r = if pos { f64::INFINITY } else { 0.0 };
    let part = |t: i32| if t == 0 { zero } else { r * t as f64 };
    (part(c), part(s))
}

// ------------------------------------------------------------------ powers

/// One part of a power, not 0: m 2^e rounded.
type Rounded = (BigInt, i64);

/// The value in [mid - r, mid + r] 2^f, not 0, rounded to p bits, if that is
/// decided; `twos` = V if it is an odd multiple of 2^V (S 2.8).
fn round_ball(mid: &BigInt, r: &BigInt, f: i64, p: u32, twos: Option<i64>) -> Option<Rounded> {
    let a = mid.abs();
    let hi = &a + r;
    if hi.bits() as i64 + f < -MAX_EXP - 1 {
        refuse_range();
    }
    let neg = |(m, e): Rounded| if mid.is_negative() { (-m, e) } else { (m, e) };
    let lo = &a - r;
    if lo.is_positive() {
        let (x, y) = (round_int(&lo, f, p), round_int(&hi, f, p));
        if x == y {
            return Some(neg(x));
        }
    }
    let k = twos? - f;
    if k <= r.bits() as i64 + 1 {
        return None;
    }
    // the ball is shorter than 2^V: it holds one multiple of 2^V, the value
    let q = if k > hi.bits() as i64 { BigInt::zero() } else { &hi >> k as usize };
    (q.is_positive() && shl(&q, k) >= lo).then(|| neg(round_int(&q, k + f, p)))
}

/// (a + bi)^n 2^(en), each part rounded to p bits, None for a part that is 0.
/// a, b not both 0, n != 0; lg = log2_abs of the base.  S 2.
fn power(a: &BigInt, b: &BigInt, e: i64, n: &BigInt, p: u32, lg: (f64, f64)) -> [Option<Rounded>; 2] {
    // the range (S 2.6)
    if lg.0 != 0.0 && log2_int(n) + lg.1 > ((MAX_EXP + 4) as f64).log2() {
        refuse_range();
    }
    let cut = match (a.is_zero(), b.is_zero()) {
        (true, _) => v2(b),
        (_, true) => v2(a),
        _ => v2(a).min(v2(b)),
    };
    let (a, b, e) = (a >> cut as usize, b >> cut as usize, e + cut as i64);
    let nn = n.abs();
    let bn = nn.bits();
    // w = (1+i)^t g, g = c + di up to a unit, c odd, d even
    let t = a.bit(0) && b.bit(0);
    let (g, h) = if t { ((&a + &b) >> 1usize, (&b - &a) >> 1usize) } else { (a.clone(), b.clone()) };
    let (c, d) = if g.bit(0) { (g, h) } else { (h, g) };
    // floor(k t/2) + k e, the twos of w^k 2^(ek) that both parts have
    let twos = |k: &BigInt| k * BigInt::from(e) + if t { k >> 1usize } else { BigInt::zero() };
    // on an axis or a diagonal: which parts are 0 (S 2.2)
    let sign = |x: &BigInt| x.is_positive() as i32 - x.is_negative() as i32;
    let dir = d.is_zero().then(|| direction(octant(sign(&a), sign(&b)), mod8(n)));
    if let Some((s1, s2)) = dir {
        if c.abs().is_one() {
            // a power of 2 times a unit (S 2.5); (1+i)^-1 = (1-i)/2: floor for n < 0, too
            let mut k = twos(&nn);
            if n.is_negative() {
                k = -k - BigInt::from((t && nn.bit(0)) as i32);
            }
            let Some(k) = k.to_i64().filter(|k| k.abs() <= 2 * MAX_EXP) else { refuse_range() };
            let part = |s: i32| (s != 0).then(|| round_int(&BigInt::from(s), k, p));
            return [part(s1), part(s2)];
        }
    }
    let want = dir.map_or([true, true], |(s1, s2)| [s1 != 0, s2 != 0]);
    // V for each part (S 2.1)
    let val: [Option<i64>; 2] = if n.is_negative() {
        [None, None]
    } else {
        let v = twos(&nn);
        let even = &v + BigInt::from(v2(&d) + v2(&nn));
        let odd_n = nn.bit(0);
        let re_odd = if t { odd_n || !nn.bit(1) } else { a.bit(0) || !odd_n };
        let im_odd = if t { odd_n || nn.bit(1) } else { !re_odd };
        [(if re_odd { &v } else { &even }).to_i64(), (if im_odd { &v } else { &even }).to_i64()]
    };
    let mut out = [None, None];
    let len = a.bits().max(b.bits());
    let short = nn.to_u64().and_then(|k| k.checked_mul(len)).is_some_and(|k| k <= 8 * p as u64 + 512);
    let r = radius(bn);
    let mut w = p as u64 + 16;
    loop {
        let m = if short { u64::MAX } else { w + bn };
        let (u, v, f, exact) = binary_power(&a, &b, e, &nn, m);
        let mut next = w + w / 2;
        if exact {
            let den = if n.is_negative() { square(&u) + square(&v) } else { BigInt::one() };
            let f = if n.is_negative() { -f } else { f };
            let v = if n.is_negative() { -v } else { v };
            return [want[0].then(|| round_q(&u, &den, p, f)), want[1].then(|| round_q(&v, &den, p, f))];
        }
        let (u, v, f) = if n.is_negative() { reciprocal(&u, &v, f, m) } else { (u, v, f) };
        for (i, x) in [&u, &v].into_iter().enumerate() {
            if want[i] && out[i].is_none() {
                out[i] = round_ball(x, &r, f, p, val[i]);
                next = next.max(p as u64 + 16 + m.saturating_sub(x.bits()));
            }
        }
        if (0..2).all(|i| !want[i] || out[i].is_some()) {
            return out;
        }
        w = next;
    }
}

/// The error of both `binary_power` and `reciprocal` with m = W + bn bits, W >= 16,
/// for an exponent of bn bits, in units of the last place (S 2.7).
fn radius(bn: u64) -> BigInt {
    BigInt::one() << (bn + 4) as usize
}

/// 1/((u + iv) 2^f) = (u - iv)/(u^2 + v^2) 2^-f to m bits.
fn reciprocal(u: &BigInt, v: &BigInt, f: i64, m: u64) -> (BigInt, BigInt, i64) {
    let den = square(u) + square(v);
    let s = (m + den.bits() - u.bits().max(v.bits())) as i64;
    (shl(u, s) / &den, -shl(v, s) / &den, -f - s)
}

/// (u, v, f, exact): u + iv times 2^f is ((a + bi) 2^e)^n, n >= 1, both parts
/// cut to m bits after each step (S 2.7); exact if nothing was cut.
fn binary_power(a: &BigInt, b: &BigInt, e: i64, n: &BigInt, m: u64) -> (BigInt, BigInt, i64, bool) {
    let mut exact = true;
    let mut cut = |u: &mut BigInt, v: &mut BigInt, f: &mut i64| {
        let len = u.bits().max(v.bits());
        if len > m {
            let s = (len - m) as usize;
            *u >>= s;
            *v >>= s;
            *f += s as i64;
            exact = false;
        }
    };
    let (mut a, mut b, mut e) = (a.clone(), b.clone(), e);
    cut(&mut a, &mut b, &mut e);
    let (mut u, mut v, mut f) = (a.clone(), b.clone(), e);
    for i in (0..n.bits() - 1).rev() {
        (u, v) = ((&u - &v) * (&u + &v), (&u * &v) << 1usize);
        f *= 2;
        if n.bit(i) {
            (u, v) = (&u * &a - &v * &b, &u * &b + &v * &a);
            f += e;
        }
        cut(&mut u, &mut v, &mut f);
    }
    (u, v, f, exact)
}

/// x^n rounded once.  Zeros, infinities, NaN: the MPFR manual, mpfr_pow_z.
pub fn pow_big(x: &Mp, n: &BigInt) -> Mp {
    let p = x.prec;
    if n.is_zero() {
        return Mp::fin(&BigInt::one(), 0, p);
    }
    if x.sp == Sp::NaN {
        return x.clone();
    }
    if !finite(x) || x.is_zero() {
        let s = if mod8(n) % 2 == 1 { sgn(x.signbit()) } else { 1.0 };
        let big = finite(x) == n.is_negative();
        return Mp::from_f64(s * if big { f64::INFINITY } else { 0.0 }, p);
    }
    let (s, l, _) = x.log2_abs();
    let [r, _] = power(&x.m, &BigInt::zero(), x.e, n, p, (s, l));
    let (m, e) = r.expect("a real power is not 0");
    Mp::fin(&m, e, p)
}

pub fn pow_int(x: &Mp, n: i64) -> Mp {
    pow_big(x, &BigInt::from(n))
}

// ------------------------------------------------------------------ Mpc

impl Mpc {
    pub fn new(re: Mp, im: Mp) -> Mpc {
        assert_eq!(re.prec, im.prec, "the parts have one precision");
        Mpc { re, im }
    }
    pub fn prec(&self) -> u32 {
        self.re.prec
    }
    /// x + 0i
    pub fn from_real(x: &Mp) -> Mpc {
        Mpc::new(x.clone(), Mp::zero(x.prec, false))
    }
    pub fn one(prec: u32) -> Mpc {
        Mpc::from_real(&Mp::fin(&BigInt::one(), 0, prec))
    }
    fn special(prec: u32, (re, im): (f64, f64)) -> Mpc {
        Mpc::new(Mp::from_f64(re, prec), Mp::from_f64(im, prec))
    }
    /// Each part rounded to prec bits.
    pub fn round_to(&self, prec: u32) -> Mpc {
        Mpc::new(self.re.round_to(prec), self.im.round_to(prec))
    }
    pub fn is_zero(&self) -> bool {
        self.re.is_zero() && self.im.is_zero()
    }
    fn is_finite(&self) -> bool {
        finite(&self.re) && finite(&self.im)
    }
    pub fn has_nan(&self) -> bool {
        self.re.sp == Sp::NaN || self.im.sp == Sp::NaN
    }
    pub fn neg(&self) -> Mpc {
        Mpc::new(self.re.neg(), self.im.neg())
    }
    pub fn conjugate(&self) -> Mpc {
        Mpc::new(self.re.clone(), self.im.neg())
    }
    /// z + w or z - w, part by part.
    pub fn add(&self, o: &Mpc, op: char) -> Mpc {
        assert!(op == '+' || op == '-', "add takes '+' or '-'");
        let p = self.prec();
        Mpc::new(arith(&self.re, &o.re, op, p), arith(&self.im, &o.im, op, p))
    }
    fn stand_ins(&self) -> (f64, f64) {
        stand_ins(&self.re, &self.im)
    }
    /// (ac - bd) + (ad + bc)i, each part an exact sum rounded once.
    pub fn mul(&self, o: &Mpc) -> Mpc {
        let p = self.prec();
        if !self.is_finite() || !o.is_finite() {
            return Mpc::special(p, mul_special(self.stand_ins(), o.stand_ins()));
        }
        let (a, b, c, d) = (&self.re, &self.im, &o.re, &o.im);
        let part = |(m, e): (BigInt, i64), zero: f64| if m.is_zero() { Mp::from_f64(zero, p) } else { Mp::fin(&m, e, p) };
        // the sign of a zero sum, from the zeros among its terms
        let (ka, kb, kc, kd) = (kind(a), kind(b), kind(c), kind(d));
        let re = sum(&(&a.m * &c.m), a.e + c.e, &-(&b.m * &d.m), b.e + d.e);
        let im = sum(&(&a.m * &d.m), a.e + d.e, &(&b.m * &c.m), b.e + c.e);
        Mpc::new(part(re, ka * kc - kb * kd), part(im, ka * kd + kb * kc))
    }
    /// c^2 + d^2 exactly.
    fn norm(&self) -> (BigInt, i64) {
        sum(&square(&self.re.m), 2 * self.re.e, &square(&self.im.m), 2 * self.im.e)
    }
    /// ((ac + bd) + (bc - ad)i)/(c^2 + d^2), each part one rounded quotient.
    pub fn div(&self, o: &Mpc) -> Mpc {
        let p = self.prec();
        if !self.is_finite() || !o.is_finite() || o.is_zero() {
            return Mpc::special(p, div_special(self.stand_ins(), o.stand_ins()));
        }
        let (a, b, c, d) = (&self.re, &self.im, &o.re, &o.im);
        let (n, f) = o.norm();
        let part = |(m, e): (BigInt, i64), zero: f64| {
            if m.is_zero() {
                return Mp::from_f64(zero, p);
            }
            let (m, e) = round_q(&m, &n, p, e - f);
            Mp::fin(&m, e, p)
        };
        let (ka, kb, kc, kd) = (kind(a), kind(b), kind(c), kind(d));
        let re = sum(&(&a.m * &c.m), a.e + c.e, &(&b.m * &d.m), b.e + d.e);
        let im = sum(&(&b.m * &c.m), b.e + c.e, &-(&a.m * &d.m), a.e + d.e);
        Mpc::new(part(re, ka * kc + kb * kd), part(im, kb * kc - ka * kd))
    }
    /// 1/z = (c - di)/(c^2 + d^2); zeros have the signs of c and -d.
    pub fn inv(&self) -> Mpc {
        let p = self.prec();
        if !self.is_finite() || self.is_zero() {
            return Mpc::special(p, inv_special(self.stand_ins()));
        }
        let (n, f) = self.norm();
        let part = |x: &Mp| {
            if x.is_zero() {
                return x.clone();
            }
            let (m, e) = round_q(&x.m, &n, p, x.e - f);
            Mp::fin(&m, e, p)
        };
        Mpc::new(part(&self.re), part(&self.im.neg()))
    }
    pub fn pow_int(&self, n: i64) -> Mpc {
        self.pow_big(&BigInt::from(n))
    }
    /// z^n, each part rounded once (S 2); z^0 = 1 for every z.
    pub fn pow_big(&self, n: &BigInt) -> Mpc {
        let p = self.prec();
        if n.is_zero() {
            return Mpc::one(p);
        }
        if n.abs().is_one() {
            return if n.is_positive() { self.clone() } else { self.inv() };
        }
        let (x, y) = (&self.re, &self.im);
        if !self.is_finite() || self.is_zero() {
            return Mpc::special(p, pow_special(kind(x), kind(y), n));
        }
        // (a zero's exponent says nothing)
        let e = match (x.is_zero(), y.is_zero()) {
            (true, _) => y.e,
            (_, true) => x.e,
            _ => x.e.min(y.e),
        };
        let int = |t: &Mp| if t.is_zero() { BigInt::zero() } else { shl(&t.m, t.e - e) };
        let (s, l, _) = self.log2_abs();
        let zero = zero_sign((!x.is_zero(), sgn(x.signbit())), (!y.is_zero(), sgn(y.signbit())), n);
        let [re, im] = power(&int(x), &int(y), e, n, p, (s, l)).map(|r| match r {
            Some((m, e)) => Mp::fin(&m, e, p),
            None => Mp::zero(p, zero < 0.0),
        });
        Mpc::new(re, im)
    }
    /// L = log2 |z| for finite z != 0: (sign of L, log2 |L|, t if one part is 0
    /// and |z| = 2^t).  Relative error of L below 2^-40 (S 3).
    pub fn log2_abs(&self) -> (f64, f64, Option<i64>) {
        if self.im.is_zero() {
            return self.re.log2_abs();
        }
        if self.re.is_zero() {
            return self.im.log2_abs();
        }
        let (s, e) = self.norm();
        // v 2^e = 2^k y, 1 <= y < 2: (k, log2 y)
        let split = |v: &BigInt| -> (i64, f64) {
            let b = v.bits();
            let cut = b.saturating_sub(64);
            let y = (v >> cut as usize).to_f64().unwrap();
            let k = b as i64 - 1;
            (k + e, y.log2() - (k - cut as i64) as f64)
        };
        let top = s.bits() as i64 + e;
        if e < 0 && (0..=1).contains(&top) {
            let d = &s - (BigInt::one() << (-e) as usize);
            let sign = sgn(d.is_negative());
            let (k, y) = split(&d.abs());
            if k < -47 {
                return (sign, k as f64 + (y - LN_2.log2() - 1.0), None);
            }
            let l = (sign * (k as f64 + y).exp2()).ln_1p() / LN_2 / 2.0;
            return (sign, l.abs().log2(), None);
        }
        let (k, y) = split(&s);
        let l = (k as f64 + y) / 2.0;
        (l.signum(), l.abs().log2(), None)
    }
    pub fn same_value(&self, o: &Mpc) -> bool {
        self.re.same_value(&o.re) && self.im.same_value(&o.im)
    }
    /// The two parts as text, "a + b" and the unit; a zero part is left out.
    fn text(&self, part: impl Fn(&Mp) -> String, unit: &str) -> String {
        let (x, y) = (&self.re, &self.im);
        if y.is_zero() {
            return part(x);
        }
        if x.is_zero() {
            return format!("{}{}", part(y), unit);
        }
        format!("{} {} {}{}", part(x), if y.signbit() { '-' } else { '+' }, part(&abs(y)), unit)
    }
    /// As Sage prints an element of ComplexField(prec).
    pub fn sage_str(&self) -> String {
        self.text(Mp::sage_str, "*I")
    }
    pub fn latex(&self) -> String {
        self.text(|x| x.latex().replace("infinity", "\\infty"), "i")
    }
    pub fn wire(&self) -> String {
        format!("{}|{}", self.re.wire(), self.im.wire())
    }
    /// The number a wire form gives, None if it is not one.
    pub fn from_wire(s: &str) -> Option<Mpc> {
        let (a, b) = s.split_once('|')?;
        let (re, im) = (part_from_wire(a)?, part_from_wire(b)?);
        (re.prec == im.prec).then(|| Mpc::new(re, im))
    }
}

/// Exactly the forms `Mp::wire` writes: p bits in the mantissa, in the range.
fn part_from_wire(s: &str) -> Option<Mp> {
    let (p, body) = s.split_once(':')?;
    let prec: u32 = p.parse().ok()?;
    if let Some((m, e)) = body.split_once('p') {
        let bits = BigInt::parse_bytes(m.trim_start_matches('-').as_bytes(), 16)?.bits();
        let top = e.parse::<i64>().ok()?.checked_add(bits as i64)?;
        if bits != prec as u64 || top.abs() > MAX_EXP {
            return None;
        }
    }
    Mp::from_wire(s).filter(|x| x.wire() == s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::err::catch;

    /// (m, e): m 2^e; a double for a zero, an infinity or NaN
    fn f(m: i64, e: i64, p: u32) -> Mp {
        Mp::fin(&BigInt::from(m), e, p)
    }
    fn c(re: f64, im: f64, p: u32) -> Mpc {
        Mpc::special(p, (re, im))
    }
    fn big(k: usize) -> BigInt {
        BigInt::one() << k
    }
    fn same(a: &Mpc, b: &Mpc) {
        assert!(a.same_value(b), "{} is not {}", a.wire(), b.wire());
    }
    fn refused(g: impl FnOnce() -> Mpc) {
        assert!(catch(g).is_err());
    }

    #[test]
    fn products_and_quotients() {
        // the parts cancel, and nothing is lost (complexfield.md 11)
        let z = Mpc::new(f((1 << 52) + 1, -52, 54), f(1, 0, 54));
        let w = Mpc::new(f((1 << 53) - 1, -53, 54), f(1, 0, 54));
        same(&z.mul(&w), &Mpc::new(f((1 << 52) - 1, -105, 54), Mp::fin(&(big(106) * 2 + big(53)), -106, 54)));
        // a tie goes to even: 3 * 3 = 9 is 8 at 3 bits; 1 * 5/3
        same(&c(3.0, 0.0, 3).mul(&c(3.0, 0.0, 3)), &c(8.0, 0.0, 3));
        same(&c(1.0, 2.0, 100).div(&c(3.0, 4.0, 100)), &Mpc::new(Mp::from_q(&BigInt::from(11), &BigInt::from(25), 100), Mp::from_q(&BigInt::from(2), &BigInt::from(25), 100)));
        same(&c(2.0, 0.0, 10).inv(), &c(0.5, -0.0, 10));
        same(&c(1.0, 0.0, 10).div(&c(2.0, 0.0, 10)), &c(0.5, 0.0, 10));
    }

    #[test]
    fn special_values() {
        let (i, n) = (f64::INFINITY, f64::NAN);
        same(&c(i, i, 9).mul(&c(1.0, 0.0, 9)), &c(i, i, 9));
        same(&c(1.0, 0.0, 9).div(&c(0.0, 0.0, 9)), &c(i, n, 9));
        same(&c(1.0, 2.0, 9).div(&c(i, 0.0, 9)), &c(0.0, 0.0, 9));
        same(&c(-0.0, 0.0, 9).inv(), &c(-i, n, 9));
        same(&c(2.0, i, 9).pow_int(2), &c(-i, i, 9));
        same(&c(i, 0.0, 9).pow_int(2), &c(i, 0.0, 9));
        same(&c(i, i, 9).pow_int(-3), &c(-0.0, -0.0, 9));
        same(&c(n, n, 9).pow_int(0), &c(1.0, 0.0, 9));
        same(&c(2.0, -0.0, 9).pow_int(3), &c(8.0, -0.0, 9));
        let r = |x: f64, k: i64| pow_int(&Mp::from_f64(x, 9), k).to_f64();
        assert!(r(-0.0, -3) == -i && r(-0.0, -2) == i && r(-i, 3) == -i && r(-i, 2) == i && r(n, 0) == 1.0);
        assert!(r(-0.0, 3).is_sign_negative() && r(-i, -3).is_sign_negative() && !r(-i, -2).is_sign_negative());
        let mixed = c(i, n, 9);
        assert!(mixed.has_nan() && !mixed.is_zero() && c(0.0, -0.0, 9).is_zero());
    }

    #[test]
    fn huge_exponents() {
        let i = c(0.0, 1.0, 100);
        same(&i.pow_big(&big(100)), &c(1.0, -0.0, 100));
        same(&i.pow_big(&(big(100) + 3)), &c(-0.0, -1.0, 100));
        assert!(i.pow_big(&(-big(100) - 1)).im.to_f64() == -1.0);
        refused(|| c(1.0, 1.0, 100).pow_big(&big(100)));
        refused(|| c(0.5, 0.25, 100).pow_big(&big(1_000_000)));
        // (1 + 2^-99)^(2^99) = e (1 - 2^-100 + ..)
        let e = pow_big(&Mp::fin(&(big(99) + 1), -99, 100), &big(99));
        assert!((e.to_f64() - std::f64::consts::E).abs() < 1e-15);
        // (1 + 2^-4000 i)^n: the imaginary part is n 2^-4000 less a little
        let z = Mpc::new(f(1, 0, 3), f(1, -4000, 3));
        same(&z.pow_int(15), &Mpc::new(f(1, 0, 3), f(14, -4000, 3)));
        assert!(z.pow_big(&big(3999)).re.to_f64() == 0.875);
    }

    /// The radius holds: against the exact power, W = 16; and it isn't idle.
    #[test]
    fn enclosures() {
        let mut used = BigInt::zero();
        for k in 2..400u64 {
            let (a, b, n) = (BigInt::from(k * 7919 % 4001 + 1), -BigInt::from(k * 6007 % 3989), BigInt::from(k));
            let (x, y, g, exact) = binary_power(&a, &b, 0, &n, u64::MAX);
            assert!(exact && g == 0);
            let (bn, d) = (n.bits(), square(&x) + square(&y));
            let (u, v, f, _) = binary_power(&a, &b, 0, &n, 16 + bn);
            let (s, t, h) = reciprocal(&u, &v, f, 16 + bn);
            for (u, x) in [(&u, &x), (&v, &y)] {
                let gap = (shl(u, f) - x).abs();
                assert!(gap <= shl(&radius(bn), f));
                used = used.max(gap >> f as usize);
            }
            for (s, x) in [(&s, &x), (&t, &-&y)] {
                assert!((s * &d - shl(x, -h)).abs() <= radius(bn) * &d);
            }
        }
        assert!(used > BigInt::from(30));
    }

    #[test]
    fn ends_of_the_range() {
        let two = |e: i64| Mpc::new(f(1, e, 24), f(1, e - 1, 24));
        assert_eq!(two(2047).pow_int(2).im.top(), MAX_EXP - 1);
        refused(|| two(2048).pow_int(2));
        refused(|| two(-2049).pow_int(2));
        refused(|| two(2048).mul(&two(2048)));
        refused(|| Mpc::new(f(1, 0, 24), f(1, -4097, 24)).div(&c(2.0, 0.0, 24)));
        // only the small part is out of the range
        refused(|| Mpc::new(f(1, -40, 24), f(1, -4097, 24)).pow_int(3));
        same(&c(1.0, 1.0, 24).pow_int(8191), &Mpc::new(f(1, 4095, 24), f(-1, 4095, 24)));
        refused(|| c(1.0, 1.0, 24).pow_int(8192));
        same(&c(1.0, 1.0, 24).pow_int(-8193), &Mpc::new(f(1, -4097, 24), f(-1, -4097, 24)));
    }

    #[test]
    fn logarithm() {
        assert_eq!(c(0.0, -8.0, 24).log2_abs(), (1.0, 3f64.log2(), Some(3)));
        assert_eq!(c(1.0, 0.0, 24).log2_abs().0, 0.0);
        assert_eq!(c(2.0, 2.0, 24).log2_abs().2, None);
        // |1 + 2^-4000 i|: L = 2^-8000/(2 ln 2)
        let (s, l, t) = Mpc::new(f(1, 0, 24), f(1, -4000, 24)).log2_abs();
        assert!(s == 1.0 && (l + 8001.0 + LN_2.log2()).abs() < 1e-11 && t.is_none());
    }

    #[test]
    fn wire_form() {
        let v = [f(5, -3, 100), f(-7, 90, 100), Mp::zero(100, true), Mp::zero(100, false), Mp::special(100, Sp::NaN), Mp::special(100, Sp::NegInf), Mp::special(100, Sp::PosInf)];
        for x in &v {
            for y in &v {
                let z = Mpc::new(x.clone(), y.clone());
                assert_eq!(z.wire(), format!("{}|{}", x.wire(), y.wire()));
                same(&Mpc::from_wire(&z.wire()).unwrap(), &z);
            }
        }
        assert_eq!(c(1.5, -0.0, 3).wire(), "3:6p-2|3:-0");
        for s in ["", "3:0", "3:0|", "3:0|4:0", "3:0|3:0|3:0", "3:1p0|3:0", "3:6p5000|3:0", "3:6p9223372036854775807|3:0", "3:+6p0|3:0", "3:--6p0|3:0", "3:06p0|3:0", "03:0|3:0", "x:0|3:0", "3:zp0|3:0"] {
            assert!(Mpc::from_wire(s).is_none(), "{s}");
        }
    }
}
