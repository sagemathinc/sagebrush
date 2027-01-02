//! Checks a value of 2F1(a, b; c; z) by another method: the differential
//! equation z(1-z) F'' + (c - (a+b+1) z) F' - a b F = 0 is integrated by
//! Taylor steps from |w| <= 1/4 to z, the whole way and for every z, twice,
//! by different starting points and step lengths, in an arithmetic of its own
//! (`W`: integers of 192 bits with an exponent). The two results' difference measures their error (a
//! measurement, not a proof), and when it is not far below the claimed error
//! the answer is `Undecided`. No gamma function, no transformation formula, no
//! special case for integer differences. At z = 1: `gauss`, by the recurrence
//! in c. Meant for |a|, |b|, |c| up to about 50. A small part beside a large
//! one is often `Undecided`. Since both walks can err alike, a third one is
//! spoiled on purpose at every sum, by 1e-28 of the sum's largest term (far
//! more than `W`'s errors), and what becomes of that counts as noise too.

use std::ops::{Add, Mul, Neg, Sub};

/// A number (-1)^neg m 2^e: m an integer of 192 bits (three limbs, the lowest
/// first) with its top bit set, or 0. Every result is cut off below its 192nd
/// bit. No floating-point operation takes part in it, and none of src/'s
/// steps. Schoolbook integer arithmetic; the algorithm numbers below are those
/// of R. P. Brent, P. Zimmermann, "Modern Computer Arithmetic" (0.5.9, 2010).
/// The bounds are derived in PROVENANCE.md and tested below against exact
/// integers.
#[derive(Clone, Copy, Debug)]
struct W {
    neg: bool,
    m: [u64; 3],
    e: i64,
}
/// The 64 bits of x from bit `at` up (0 outside x).
fn bits(x: &[u64], at: i64) -> u64 {
    let limb = |i: i64| usize::try_from(i).ok().and_then(|i| x.get(i)).copied().unwrap_or(0);
    let (q, r) = (at.div_euclid(64), at.rem_euclid(64));
    if r == 0 { limb(q) } else { limb(q) >> r | limb(q + 1) << (64 - r) }
}
impl W {
    const ZERO: W = W { neg: false, m: [0; 3], e: 0 };
    /// x 2^e, cut to its 192 leading bits.
    fn cut(neg: bool, x: &[u64], e: i64) -> W {
        let Some(i) = x.iter().rposition(|&l| l != 0) else { return W::ZERO };
        let low = 64 * i as i64 + 63 - x[i].leading_zeros() as i64 - 191;
        W { neg, m: [bits(x, low), bits(x, low + 64), bits(x, low + 128)], e: e + low }
    }
    /// A finite double, exactly.
    fn new(x: f64) -> W {
        let b = x.to_bits();
        let (k, f) = ((b >> 52 & 0x7ff) as i64, b & ((1 << 52) - 1));
        W::cut(x < 0.0, &[if k == 0 { f } else { f | 1 << 52 }], k.max(1) - 1075)
    }
    /// The value to about 2^-53 of itself; infinite or 0 outside a double's range.
    fn f(self) -> f64 {
        let k = (self.e + 128).clamp(-2400, 2400) as i32;
        let v = self.m[2] as f64 * 2f64.powi(k / 3) * 2f64.powi(k / 3) * 2f64.powi(k - 2 * (k / 3));
        if self.neg { -v } else { v }
    }
    fn is_zero(self) -> bool {
        self.m[2] == 0
    }
    /// self/n for an integer n > 0, limb by limb from the top (long division,
    /// Algorithm 1.6 with a divisor of one word).
    fn over_int(self, n: u64) -> W {
        let (mut q, mut r) = ([0; 4], 0u128);
        for i in (0..4).rev() {
            let t = r << 64 | if i > 0 { self.m[i - 1] as u128 } else { 0 };
            (q[i], r) = ((t / n as u128) as u64, t % n as u128);
        }
        W::cut(self.neg, &q, self.e - 64)
    }
    /// self/o, bit by bit (Algorithm 1.6 in base 2): r starts as one mantissa; whenever the other fits
    /// in r it is taken off and the quotient gets a 1. None for o = 0.
    fn over(self, o: W) -> Option<W> {
        if o.is_zero() {
            return None;
        }
        let d = [o.m[0], o.m[1], o.m[2], 0];
        let mut r = [self.m[0], self.m[1], self.m[2], 0];
        let mut q = [0u64; 4];
        for _ in 0..193 {
            let fits = r.iter().rev().ge(d.iter().rev());
            if fits {
                r = minus(r, d);
            }
            // (r < d here, so 2r is below 2^193)
            r = [r[0] << 1, r[1] << 1 | r[0] >> 63, r[2] << 1 | r[1] >> 63, r[3] << 1 | r[2] >> 63];
            q = [q[0] << 1 | fits as u64, q[1] << 1 | q[0] >> 63, q[2] << 1 | q[1] >> 63, q[3] << 1 | q[2] >> 63];
        }
        Some(W::cut(self.neg != o.neg, &q, self.e - o.e - 192))
    }
}
/// x - y for x >= y (Algorithm 1.1 with a borrow).
fn minus(x: [u64; 4], y: [u64; 4]) -> [u64; 4] {
    let (mut z, mut borrow) = ([0; 4], false);
    for i in 0..4 {
        let (t, a) = x[i].overflowing_sub(y[i]);
        let (t, b) = t.overflowing_sub(borrow as u64);
        (z[i], borrow) = (t, a || b);
    }
    z
}
fn d(x: f64) -> W {
    W::new(x)
}
impl Add for W {
    type Output = W;
    /// The smaller operand is moved to the larger one's place, with 64 bits
    /// kept below it; then Algorithm 1.1.
    fn add(self, o: W) -> W {
        let key = |w: &W| (!w.is_zero(), w.e, w.m[2], w.m[1], w.m[0]);
        let (a, b) = if key(&self) >= key(&o) { (self, o) } else { (o, self) };
        if b.is_zero() {
            return a;
        }
        // (in units of 2^(a.e - 64))
        let x = [0, a.m[0], a.m[1], a.m[2]];
        let k = (a.e - b.e).min(1000) - 64;
        let y = [bits(&b.m, k), bits(&b.m, k + 64), bits(&b.m, k + 128), bits(&b.m, k + 192)];
        if a.neg != b.neg {
            return W::cut(a.neg, &minus(x, y), a.e - 64);
        }
        let (mut z, mut carry) = ([0; 5], 0u128);
        for i in 0..4 {
            carry += x[i] as u128 + y[i] as u128;
            z[i] = carry as u64;
            carry >>= 64;
        }
        z[4] = carry as u64;
        W::cut(a.neg, &z, a.e - 64)
    }
}
impl Neg for W {
    type Output = W;
    fn neg(self) -> W {
        W { neg: !self.neg, ..self }
    }
}
impl Sub for W {
    type Output = W;
    fn sub(self, o: W) -> W {
        self + -o
    }
}
impl Mul for W {
    type Output = W;
    /// All nine products of limbs (Algorithm 1.2), then the cut.
    fn mul(self, o: W) -> W {
        let mut z = [0u64; 6];
        for i in 0..3 {
            let mut carry = 0u128;
            for j in 0..3 {
                carry += self.m[i] as u128 * o.m[j] as u128 + z[i + j] as u128;
                z[i + j] = carry as u64;
                carry >>= 64;
            }
            z[i + 3] = carry as u64;
        }
        W::cut(self.neg != o.neg, &z, self.e + o.e)
    }
}

#[derive(Clone, Copy, Debug)]
struct Z(W, W);
impl Add for Z {
    type Output = Z;
    fn add(self, o: Z) -> Z {
        Z(self.0 + o.0, self.1 + o.1)
    }
}
impl Sub for Z {
    type Output = Z;
    fn sub(self, o: Z) -> Z {
        Z(self.0 - o.0, self.1 - o.1)
    }
}
impl Mul for Z {
    type Output = Z;
    fn mul(self, o: Z) -> Z {
        Z(self.0 * o.0 - self.1 * o.1, self.0 * o.1 + self.1 * o.0)
    }
}
impl Z {
    fn new(x: f64, y: f64) -> Z {
        Z(d(x), d(y))
    }
    fn by(self, k: W) -> Z {
        Z(self.0 * k, self.1 * k)
    }
    fn inv(self) -> Option<Z> {
        let n = self.0 * self.0 + self.1 * self.1;
        Some(Z(self.0.over(n)?, (-self.1).over(n)?))
    }
    fn abs(self) -> f64 {
        self.0.f().hypot(self.1.f())
    }
}

/// The series at |w| <= 1/4: None if 5000 terms don't do.
/// Also the largest term over the sum: what rounding is magnified by.
fn start(a: W, b: W, c: W, w: Z) -> Option<(Z, f64)> {
    let mut t = Z::new(1.0, 0.0);
    let mut s = t;
    let mut big = 1.0f64;
    let size = a.f().abs() + b.f().abs() + c.f().abs();
    for n in 0..5000 {
        let k = d(n as f64);
        let (x, y) = (a + k, b + k);
        if x.is_zero() || y.is_zero() {
            return Some((s, big / s.abs()));
        }
        t = (t * w).by((x * y).over((c + k) * d(n as f64 + 1.0))?);
        s = s + t;
        big = big.max(t.abs());
        if n as f64 > 2.0 * size + 5.0 && t.abs() < 1e-34 * s.abs() {
            return Some((s, big / s.abs()));
        }
    }
    None
}

/// F and F' at w + v from those at w, and each one's largest term over it.
fn hop(a: W, b: W, c: W, w: Z, v: Z, y: Z, dy: Z) -> Option<(Z, Z, f64, f64)> {
    let one = Z::new(1.0, 0.0);
    let i = (w * (one - w)).inv()?;
    let e = v * i;
    let g = (one - w - w) * e;
    let h = (Z(c, d(0.0)) - w.by(a + b + d(1.0))) * e;
    let vv = v * e;
    let (mut p, mut q) = (y, dy * v);
    let (mut s, mut ds) = (p + q, q);
    let (mut big, mut dbig) = (p.abs().max(q.abs()), q.abs());
    let size = a.f().abs() + b.f().abs() + c.f().abs();
    for n in 0..5000 {
        let k = d(n as f64);
        let part = |z: Z, n: u64| Z(z.0.over_int(n), z.1.over_int(n));
        let r = part((p * vv).by((a + k) * (b + k)), n + 1) - q * (g.by(k) + h);
        let r = part(r, n + 2);
        s = s + r;
        ds = ds + r.by(d(n as f64 + 2.0));
        (big, dbig) = (big.max(r.abs()), dbig.max(r.abs() * (n as f64 + 2.0)));
        (p, q) = (q, r);
        if n as f64 > 2.0 * size + 5.0 && (p.abs() + q.abs()) * (n as f64) < 1e-34 * s.abs() {
            return Some((s, ds * v.inv()?, big / s.abs(), dbig / ds.abs()));
        }
    }
    None
}

/// F(z) along straight lines from 0, past 1 on the given side (1 above, -1
/// below), the first point at modulus r0, steps of `len` times the distance
/// to the nearer singular point. With `noise`, every sum is made wrong by
/// that much of its largest term, F and F' in opposite senses.
fn walk(p: [f64; 3], z: (f64, f64), side: f64, r0: f64, len: f64, noise: f64) -> Option<Z> {
    let [a, b, c] = p.map(d);
    let up = if z.1 != 0.0 { z.1.signum() } else { side };
    let mut stops = vec![z];
    if z.0 >= 1.0 && z.1.abs() < z.0 {
        stops.insert(0, (0.6, 0.8 * up));
    }
    let m = stops[0].0.hypot(stops[0].1);
    let mut w = if m <= r0 { stops[0] } else { (stops[0].0 / m * r0, stops[0].1 / m * r0) };
    let at = Z::new(w.0, w.1);
    let spoil = |z: Z, k: f64| if noise == 0.0 || !k.is_finite() { z } else { z + z * Z::new(noise * k, noise * k) };
    let (y0, k) = start(a, b, c, at)?;
    let mut y = spoil(y0, k);
    let mut dy = if p[0] == 0.0 || p[1] == 0.0 {
        Z::new(0.0, 0.0)
    } else {
        let (y1, k) = start(a + d(1.0), b + d(1.0), c + d(1.0), at)?;
        spoil(y1.by((a * b).over(c)?), -k)
    };
    for t in stops {
        let mut n = 0;
        while w != t {
            let (dx, dv) = (t.0 - w.0, t.1 - w.1);
            let far = dx.hypot(dv);
            let r = len * w.0.hypot(w.1).min((1.0 - w.0).hypot(w.1));
            let q = if far <= r { t } else { (w.0 + dx * (r / far), w.1 + dv * (r / far)) };
            // (the difference of two points, to 190 bits)
            let v = Z::new(q.0, q.1) - Z::new(w.0, w.1);
            let (y1, dy1, k, l) = hop(a, b, c, Z::new(w.0, w.1), v, y, dy)?;
            (y, dy) = (spoil(y1, k), spoil(dy1, -l));
            w = q;
            n += 1;
            if n > 3000 {
                return None;
            }
        }
    }
    (y.0.f().is_finite() && y.1.f().is_finite()).then_some(y)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Verdict {
    /// Within the claimed error.
    Accept,
    /// Further away: the distance, and the claimed error.
    Refuse(f64, f64),
    /// This check isn't accurate enough here (or z is singular).
    Undecided,
}

fn judge(y: Z, other: Z, noisy: Z, v: (f64, f64), err: (f64, f64)) -> Verdict {
    // (each part alone: the two walks' difference, the noisy one's, and a floor)
    let floor = 1e-28 * y.abs();
    let mut out = Verdict::Accept;
    for (p, q, r, v, e) in [(y.0, other.0, noisy.0, v.0, err.0), (y.1, other.1, noisy.1, v.1, err.1)] {
        let unsure = 8.0 * (p - q).f().abs() + 2.0 * (p - r).f().abs() + floor;
        // (a value of infinity is infinitely far)
        let gap = if v.is_finite() { (p - d(v)).f().abs() } else { f64::INFINITY };
        if !(gap.is_finite() && unsure.is_finite()) {
            return Verdict::Undecided;
        }
        if gap > (e + unsure) * (1.0 + 1e-9) {
            return Verdict::Refuse(gap, e);
        }
        // accepted only if an error twice as large would have been seen
        if unsure > 0.5 * e && gap + unsure > e && !(gap == 0.0 && e == 0.0) {
            out = Verdict::Undecided;
        }
    }
    out
}

/// Is |re - Re F| <= err.0 and |im - Im F| <= err.1? `side`: which value on
/// the cut z > 1, 1.0 for F(x + i0), -1.0 for F(x - i0).
pub fn check(a: f64, b: f64, c: f64, z: (f64, f64), side: f64, value: (f64, f64), err: (f64, f64)) -> Verdict {
    let p = [a, b, c];
    if p.iter().chain([&z.0, &z.1]).any(|x| !x.is_finite()) || value.0.is_nan() || value.1.is_nan() {
        return Verdict::Undecided;
    }
    if z == (1.0, 0.0) {
        let Some((y, w)) = gauss(a, b, c, 200).zip(gauss(a, b, c, 260)) else { return Verdict::Undecided };
        return judge(Z(y, d(0.0)), Z(w, d(0.0)), Z(w, d(0.0)), value, err);
    }
    if z == (0.0, 0.0) {
        return judge(Z::new(1.0, 0.0), Z::new(1.0, 0.0), Z::new(1.0, 0.0), value, err);
    }
    match (walk(p, z, side, 0.25, 0.4, 0.0), walk(p, z, side, 0.17, 0.3, 0.0), walk(p, z, side, 0.25, 0.4, 1e-28)) {
        (Some(y), Some(w), Some(n)) => judge(y, w, n, value, err),
        _ => Verdict::Undecided,
    }
}

/// F(a, b; c; 1) for c - a - b > 0 from F(c) = (c-a)(c-b)/(c (c-a-b)) F(c+1)
/// (DLMF 15.5.18 at z = 1), `up` times, and the series at c + up, whose
/// terms fall like up! n!/(up+n)! for the first `up` of them.
fn gauss(a: f64, b: f64, c: f64, up: u32) -> Option<W> {
    let top = c + up as f64;
    if !(c - a - b > 1e-9 && a.abs().max(b.abs()).max(c.abs()) < 50.0) {
        return None;
    }
    let (a, b, c) = (d(a), d(b), d(c));
    let mut f = d(1.0);
    for j in 0..up {
        let e = c + d(j as f64);
        let den = e * (e - a - b);
        f = f * ((e - a) * (e - b)).over(den)?;
    }
    let (mut t, mut s) = (d(1.0), d(1.0));
    for n in 0..up {
        let k = d(n as f64);
        t = t * ((a + k) * (b + k)).over((c + d(up as f64) + k) * d(n as f64 + 1.0))?;
        s = s + t;
        if t.f().abs() < 1e-34 * s.f().abs() {
            return Some(f * s);
        }
    }
    (top > 0.0 && t.f().abs() < 1e-30 * s.f().abs()).then_some(f * s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sagebrush_bigint::BigInt;

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        /// Often with limbs of zeros or ones, so that carries go all the way.
        fn w(&mut self, e: i64) -> W {
            let mut m = [0; 3];
            for l in &mut m {
                *l = match self.next() >> 40 & 3 {
                    0 => 0,
                    1 => u64::MAX,
                    _ => self.next(),
                };
            }
            m[2] |= 1 << 63;
            W { neg: self.next() >> 50 & 1 == 1, m, e }
        }
    }
    /// x 2^-low, an integer.
    fn int(x: W, low: i64) -> BigInt {
        let m = x.m.iter().rev().fold(BigInt::from(0), |s, &l| (s << 64u64) + BigInt::from(l));
        let m = if x.m == [0; 3] { m } else { m << (x.e - low) as u64 };
        if x.neg { -m } else { m }
    }
    fn abs(x: BigInt) -> BigInt {
        if x < BigInt::from(0) { -x } else { x }
    }
    fn normal(x: W) -> bool {
        x.m[2] >> 63 == 1 || x.m == [0; 3]
    }

    #[test]
    fn arithmetic_against_exact_integers() {
        let mut r = Rng(3);
        for i in 0..200000u64 {
            // exponents near each other, and up to 300 bits apart
            let far = if i % 2 == 0 { 3 } else { 300 };
            let ex = (r.next() % (2 * far + 1)) as i64 - far as i64;
            let (x, mut y) = (r.w(ex), r.w(0));
            if i % 16 == 0 {
                // nearly equal: deep cancellation
                y = W { neg: !x.neg, m: [x.m[0] ^ (r.next() & 7), x.m[1], x.m[2]], ..x };
            }
            const LOW: i64 = -1000;
            let (a, b) = (int(x, LOW), int(y, LOW));
            // the sum: within 2^-190 of the larger operand; a difference at equal exponents exact
            let s = x + y;
            let err = abs(int(s, LOW) - (&a + &b));
            let top = if abs(a.clone()) > abs(b.clone()) { abs(a.clone()) } else { abs(b.clone()) };
            assert!(normal(s) && (err.clone() << 190u64) <= top, "{x:?} + {y:?} = {s:?}");
            if x.neg != y.neg && x.e == y.e {
                assert!(err == BigInt::from(0), "{x:?} + {y:?} = {s:?}");
            }
            assert!((x - x).is_zero() && !(x + W::ZERO - x).neg);
            // the product: cut off, within 2^-191
            let p = x * y;
            let (exact, got) = (abs(&a * &b), abs(int(p, 2 * LOW)));
            assert!(normal(p) && got <= exact && (&exact - &got) << 191u64 < exact && p.neg == (x.neg != y.neg), "{x:?} * {y:?} = {p:?}");
            // the quotients q: q y <= x < (q + its last bit) y
            let n = if i % 3 == 0 { r.next() | 1 } else { r.next() % 6000 + 1 };
            let yn = W::cut(false, &[n], 0);
            for (q, y) in [(x.over(y).unwrap(), y), (x.over_int(n), yn)] {
                let up = W { m: [0, 0, 1 << 63], e: q.e - 191, ..q };
                let (q1, u1, y1) = (abs(int(q, LOW)), abs(int(up, LOW)), abs(int(y, LOW)));
                let x1 = abs(a.clone()) << (-LOW) as u64;
                assert!(normal(q) && &q1 * &y1 <= x1 && x1 < (q1 + u1) * y1 && q.neg == (x.neg != y.neg), "{x:?} / {y:?} = {q:?}");
            }
        }
        assert!(d(1.0).over(W::ZERO).is_none());
    }

    #[test]
    fn doubles_go_in_and_out() {
        let mut r = Rng(4);
        for i in 0..200000 {
            // every exponent, subnormals often
            let b = if i % 4 == 0 { r.next() & (1 << 63 | ((1 << 52) - 1)) } else { r.next() };
            let x = f64::from_bits(b);
            if !x.is_finite() {
                continue;
            }
            // (53 bits: the way back is exact too)
            assert!(d(x).f() == x && normal(d(x)), "{x:e}");
            if x != 0.0 && x.abs() >= 1.0 && x.abs() < 1e15 {
                // its value from another conversion: x 2^52 is an integer
                assert!(int(d(x), -400) == BigInt::from((x * 2f64.powi(52)) as i128) << 348u64, "{x:e}");
            }
        }
    }
}
