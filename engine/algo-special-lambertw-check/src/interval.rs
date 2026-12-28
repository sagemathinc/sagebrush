//! Intervals with dyadic ends m 2^e, rounded outwards to p bits. Only integers of the engine are used.

use sagebrush_bigint::BigInt;
use std::cmp::Ordering;

/// m 2^e.
#[derive(Clone, Debug)]
pub struct Dy {
    pub m: BigInt,
    pub e: i64,
}

impl Dy {
    pub fn new(m: BigInt, e: i64) -> Dy {
        Dy { m, e }
    }
    pub fn int(x: i64) -> Dy {
        Dy::new(BigInt::from(x), 0)
    }
    pub fn from_f64(x: f64) -> Dy {
        let b = x.to_bits();
        let (f, t) = ((b & ((1 << 52) - 1)) as i64, ((b >> 52) & 0x7ff) as i64);
        assert!(t != 0x7ff, "not finite");
        let (m, e) = if t == 0 { (f, -1074) } else { (f | 1 << 52, t - 1075) };
        Dy::new(BigInt::from(if b >> 63 == 1 { -m } else { m }), e)
    }
    pub fn sign(&self) -> i32 {
        match self.m.cmp(&BigInt::from(0)) {
            Ordering::Less => -1,
            Ordering::Equal => 0,
            Ordering::Greater => 1,
        }
    }
    pub fn neg(&self) -> Dy {
        Dy::new(-&self.m, self.e)
    }
    /// floor(log2 |x|) + 1; very small for 0.
    pub fn top(&self) -> i64 {
        if self.sign() == 0 {
            i64::MIN / 4
        } else {
            self.e + self.m.bits() as i64
        }
    }
    pub fn scale(&self, k: i64) -> Dy {
        Dy::new(self.m.clone(), self.e + k)
    }
    pub fn cmp(&self, o: &Dy) -> Ordering {
        let (a, b) = (self.sign(), o.sign());
        if a != b || a == 0 {
            return a.cmp(&b);
        }
        let (s, t) = (self.top(), o.top());
        if s != t {
            return if a > 0 { s.cmp(&t) } else { t.cmp(&s) };
        }
        let e = self.e.min(o.e);
        (&self.m << (self.e - e) as u64).cmp(&(&o.m << (o.e - e) as u64))
    }
    pub fn le(&self, o: &Dy) -> bool {
        self.cmp(o) != Ordering::Greater
    }
    /// At most p bits, rounded up or down.
    fn round(&self, p: u64, up: bool) -> Dy {
        let n = self.m.bits();
        if n <= p {
            return self.clone();
        }
        let s = n - p;
        let negative = self.sign() < 0;
        let a = if negative { -&self.m } else { self.m.clone() };
        let mut q: BigInt = &a >> s;
        if up != negative && (&q << s) != a {
            q = q + BigInt::from(1);
        }
        Dy::new(if negative { -q } else { q }, self.e + s as i64)
    }
    fn add(&self, o: &Dy, p: u64, up: bool) -> Dy {
        let (a, b) = if self.top() >= o.top() { (self, o) } else { (o, self) };
        if b.sign() == 0 {
            return a.round(p, up);
        }
        let b = if a.top() - b.top() > p as i64 + 8 && a.e > b.e {
            // b replaced by a number of the same sign, on the safe side of it
            let far = Dy::new(BigInt::from(b.sign() as i64), a.top() - p as i64 - 8);
            if up == (b.sign() > 0) { far } else { Dy::int(0) }
        } else {
            b.clone()
        };
        if b.sign() == 0 {
            return a.round(p, up);
        }
        let e = a.e.min(b.e);
        Dy::new((&a.m << (a.e - e) as u64) + (&b.m << (b.e - e) as u64), e).round(p, up)
    }
    fn mul(&self, o: &Dy, p: u64, up: bool) -> Dy {
        Dy::new(&self.m * &o.m, self.e + o.e).round(p, up)
    }
    fn div(&self, o: &Dy, p: u64, up: bool) -> Dy {
        let negative = self.sign() * o.sign() < 0;
        let abs = |x: &Dy| if x.sign() < 0 { -&x.m } else { x.m.clone() };
        let (a, b) = (abs(self), abs(o));
        let k = (p + 4 + b.bits()).saturating_sub(a.bits());
        let a = a << k;
        let mut q = &a / &b;
        if up != negative && &q * &b != a {
            q = q + BigInt::from(1);
        }
        Dy::new(if negative { -q } else { q }, self.e - o.e - k as i64).round(p, up)
    }
}

fn least(v: Vec<Dy>) -> Dy {
    v.into_iter().reduce(|a, b| if a.le(&b) { a } else { b }).unwrap()
}
fn greatest(v: Vec<Dy>) -> Dy {
    v.into_iter().reduce(|a, b| if a.le(&b) { b } else { a }).unwrap()
}

#[derive(Clone, Debug)]
pub struct Iv {
    pub lo: Dy,
    pub hi: Dy,
}

impl Iv {
    pub fn new(lo: Dy, hi: Dy) -> Iv {
        assert!(lo.le(&hi), "an interval with its ends exchanged");
        Iv { lo, hi }
    }
    pub fn point(x: Dy) -> Iv {
        Iv { lo: x.clone(), hi: x }
    }
    pub fn int(x: i64) -> Iv {
        Iv::point(Dy::int(x))
    }
    pub fn neg(&self) -> Iv {
        Iv { lo: self.hi.neg(), hi: self.lo.neg() }
    }
    pub fn scale(&self, k: i64) -> Iv {
        Iv { lo: self.lo.scale(k), hi: self.hi.scale(k) }
    }
    pub fn add(&self, o: &Iv, p: u64) -> Iv {
        Iv { lo: self.lo.add(&o.lo, p, false), hi: self.hi.add(&o.hi, p, true) }
    }
    pub fn sub(&self, o: &Iv, p: u64) -> Iv {
        self.add(&o.neg(), p)
    }
    pub fn mul(&self, o: &Iv, p: u64) -> Iv {
        let all = |up| [(&self.lo, &o.lo), (&self.lo, &o.hi), (&self.hi, &o.lo), (&self.hi, &o.hi)].map(|(a, b)| a.mul(b, p, up)).to_vec();
        Iv { lo: least(all(false)), hi: greatest(all(true)) }
    }
    pub fn sqr(&self, p: u64) -> Iv {
        let s = self.mul(self, p);
        if self.has_0() { Iv { lo: Dy::int(0), hi: s.hi } } else { s }
    }
    pub fn div(&self, o: &Iv, p: u64) -> Option<Iv> {
        if o.has_0() {
            return None;
        }
        let all = |up| [(&self.lo, &o.lo), (&self.lo, &o.hi), (&self.hi, &o.lo), (&self.hi, &o.hi)].map(|(a, b)| a.div(b, p, up)).to_vec();
        Some(Iv { lo: least(all(false)), hi: greatest(all(true)) })
    }
    pub fn has_0(&self) -> bool {
        self.lo.sign() <= 0 && self.hi.sign() >= 0
    }
    /// 1 or -1 if every point has that sign, else 0.
    pub fn sign(&self) -> i32 {
        if self.lo.sign() > 0 {
            1
        } else if self.hi.sign() < 0 {
            -1
        } else {
            0
        }
    }
    pub fn inside(&self, o: &Iv) -> bool {
        o.lo.le(&self.lo) && self.hi.le(&o.hi)
    }
    pub fn apart(&self, o: &Iv) -> bool {
        self.hi.cmp(&o.lo) == Ordering::Less || o.hi.cmp(&self.lo) == Ordering::Less
    }
    /// A point in the middle.
    pub fn mid(&self, p: u64) -> Dy {
        self.lo.add(&self.hi, p, true).scale(-1)
    }
    /// An upper bound of the modulus.
    pub fn abs(&self) -> Dy {
        greatest(vec![self.lo.neg(), self.hi.clone()])
    }
    pub fn widen(&self, r: &Dy, p: u64) -> Iv {
        Iv { lo: self.lo.add(&r.neg(), p, false), hi: self.hi.add(r, p, true) }
    }
}

/// sum_j t^j / j! for |t| <= 1/2, or its even or odd terms with alternating signs (cos, sin).
fn taylor(t: &Iv, p: u64, step: i64, first: i64) -> Iv {
    let mut term = if first == 0 { Iv::int(1) } else { t.clone() };
    let mut sum = term.clone();
    let mut j = first;
    let factor = if step == 1 { t.clone() } else { t.sqr(p).neg() };
    loop {
        term = term.mul(&factor, p);
        for i in 1..=step {
            term = term.div(&Iv::int(j + i), p).unwrap();
        }
        j += step;
        sum = sum.add(&term, p);
        let size = term.abs();
        if size.top() < -(p as i64) - 4 {
            // the terms fall by more than half: the rest is below the last one
            return sum.widen(&size, p);
        }
    }
}

fn exp_point(x: &Dy, p: u64) -> Iv {
    let s = (x.top() + 8).max(0);
    let g = p + s as u64 + 16;
    let mut y = taylor(&Iv::point(x.scale(-s)), g, 1, 0);
    for _ in 0..s {
        y = y.sqr(g);
    }
    y
}

pub fn exp(x: &Iv, p: u64) -> Iv {
    Iv { lo: exp_point(&x.lo, p).lo, hi: exp_point(&x.hi, p).hi }
}

/// pi/4 = 44 atan 1/57 + 7 atan 1/239 - 12 atan 1/682 + 24 atan 1/12943 (Stoermer; tested below in integers).
pub const STOERMER: [(i64, i64); 4] = [(44, 57), (7, 239), (-12, 682), (24, 12943)];

pub fn pi(p: u64) -> Iv {
    let g = p + 16;
    let mut sum = Iv::int(0);
    for (c, q) in STOERMER {
        let t = Iv::int(1).div(&Iv::int(q), g).unwrap();
        let t2 = t.sqr(g).neg();
        let (mut power, mut atan, mut j) = (t.clone(), t, 1);
        loop {
            power = power.mul(&t2, g);
            j += 2;
            let term = power.div(&Iv::int(j), g).unwrap();
            atan = atan.add(&term, g);
            let size = term.abs();
            if size.top() < -(g as i64) - 4 {
                atan = atan.widen(&size, g);
                break;
            }
        }
        sum = sum.add(&atan.mul(&Iv::int(c), g), g);
    }
    sum.scale(2)
}

/// Enclosures of sin and cos: the value at the middle, widened by the half width.
pub fn sin_cos(x: &Iv, p: u64) -> (Iv, Iv) {
    let up = x.abs().top().max(0) as u64;
    let g = p + up + 40;
    let m = x.mid(g + 64);
    let half = Iv::point(x.hi.clone()).sub(&Iv::point(m.clone()), 64).abs();
    let half = greatest(vec![half, Iv::point(m.clone()).sub(&Iv::point(x.lo.clone()), 64).abs()]);
    // reduction by the integer nearest m / 2 pi, or one beside it
    let two_pi = pi(g).scale(1);
    let q = Iv::point(m.clone()).div(&two_pi, g).unwrap().lo;
    let q = q.add(&Dy::new(BigInt::from(1), -1), g, true);
    let n = if q.e >= 0 { q.m << q.e as u64 } else { q.m >> (-q.e) as u64 };
    let r = Iv::point(m).sub(&two_pi.mul(&Iv::point(Dy::new(n, 0)), g), g);
    let t = r.scale(-5);
    let (mut s, mut c) = (taylor(&t, g, 2, 1), taylor(&t, g, 2, 0));
    for _ in 0..5 {
        let d = s.mul(&c, g).scale(1);
        c = c.sqr(g).sub(&s.sqr(g), g);
        s = d;
    }
    (s.widen(&half, p), c.widen(&half, p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stoermer() {
        // the product of (q + i)^c is a positive multiple of 1 + i
        let (mut a, mut b) = (BigInt::from(1), BigInt::from(0));
        for (c, q) in STOERMER {
            for _ in 0..c.abs() {
                let s = BigInt::from(c.signum());
                let q = BigInt::from(q);
                (a, b) = (&a * &q - &b * &s, &a * &s + &b * &q);
            }
        }
        assert!(a == b && a > BigInt::from(0));
        // and the sum of the angles, about 0.785, is below pi
        let sum: f64 = STOERMER.iter().map(|(c, q)| *c as f64 / *q as f64).sum();
        assert!((sum - 0.785).abs() < 0.01);
    }

    #[test]
    fn against_std() {
        for x in [0.0, 1.0, -1.0, 0.3, 12.5, -40.0, 1e-9, 3.1415926, 100.0] {
            let i = Iv::point(Dy::from_f64(x));
            let near = |i: &Iv, y: f64| i.widen(&Dy::new(BigInt::from(1), -48 + Dy::from_f64(y).top().max(-20)), 200);
            let is = |i: Iv, y: f64| assert!(Iv::point(Dy::from_f64(y)).inside(&near(&i, y)) && i.sub(&i, 60).abs().top() < i.abs().top().max(0) - 90, "{x} {i:?}");
            is(exp(&i, 100), x.exp());
            let (s, c) = sin_cos(&i, 100);
            is(s, x.sin());
            is(c, x.cos());
        }
    }

    #[test]
    fn rounding_is_outwards() {
        let x = Dy::int(1000);
        assert!(x.round(3, true).cmp(&Dy::int(1024)) == Ordering::Equal && x.round(3, false).cmp(&Dy::int(896)) == Ordering::Equal);
        assert!(x.neg().round(3, true).cmp(&Dy::int(-896)) == Ordering::Equal && x.neg().round(3, false).cmp(&Dy::int(-1024)) == Ordering::Equal);
        let tiny = Dy::new(BigInt::from(1), -9000);
        for t in [tiny.clone(), tiny.neg()] {
            let s = Iv::int(1).add(&Iv::point(t.clone()), 50);
            // 1 + t is strictly between the ends, or one of them is 1 on the right side
            assert!(s.lo.cmp(&s.hi) == Ordering::Less);
            assert!(if t.sign() > 0 { s.lo.cmp(&Dy::int(1)) == Ordering::Equal } else { s.hi.cmp(&Dy::int(1)) == Ordering::Equal });
        }
        let third = Iv::int(1).div(&Iv::int(3), 60).unwrap();
        let one = third.mul(&Iv::int(3), 200);
        assert!(one.lo.cmp(&Dy::int(1)) == Ordering::Less && one.hi.cmp(&Dy::int(1)) == Ordering::Greater);
    }
}
