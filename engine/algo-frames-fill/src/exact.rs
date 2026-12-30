//! Exact comparison and once-rounded interpolation (SPEC.md, section 7).

use std::cmp::Ordering;

/// Weights of a row at x against known rows at x0 < x1.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Weights {
    /// a = |x1 - x|, b = |x - x0|
    Int { a: u64, b: u64 },
    Float { x0: f64, x: f64, x1: f64 },
}

/// Where x lies: between x0 and x1, below x0, or above x1.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Side {
    Between,
    Below,
    Above,
}

/// (-1)^neg m 2^e
#[derive(Clone, Copy, Debug)]
pub(crate) struct Num {
    pub neg: bool,
    pub m: u64,
    pub e: i32,
}

impl Num {
    pub fn new(neg: bool, m: u64, e: i32) -> Num {
        if m == 0 {
            return Num { neg, m, e: 0 };
        }
        let z = m.trailing_zeros();
        Num { neg, m: m >> z, e: e + z as i32 }
    }
    /// `v` must be finite.
    pub fn of(v: f64) -> Num {
        let bits = v.to_bits();
        let (field, frac) = ((bits >> 52 & 0x7ff) as i32, bits & ((1 << 52) - 1));
        let neg = bits >> 63 == 1;
        if field == 0 {
            Num::new(neg, frac, -1074)
        } else {
            Num::new(neg, frac | 1 << 52, field - 1075)
        }
    }
}

fn low_exponent(v: &[Num]) -> i32 {
    v.iter().filter(|n| n.m != 0).map(|n| n.e).min().unwrap_or(0)
}

fn len64(v: u64) -> u32 {
    64 - v.leading_zeros()
}

const LIMBS: usize = 70;

/// A natural number below 2^4480; the largest one here has 4,198 bits.
#[derive(Clone)]
struct Big {
    n: usize,
    l: [u64; LIMBS],
}

impl Big {
    fn new(v: u64) -> Big {
        let mut l = [0; LIMBS];
        l[0] = v;
        Big { n: usize::from(v != 0), l }
    }
    fn from128(v: u128) -> Big {
        let mut b = Big::new(v as u64);
        b.l[1] = (v >> 64) as u64;
        b.trim(2);
        b
    }
    fn trim(&mut self, mut n: usize) {
        n = n.min(LIMBS);
        while n > 0 && self.l[n - 1] == 0 {
            n -= 1;
        }
        self.n = n;
    }
    fn bits(&self) -> u32 {
        if self.n == 0 {
            0
        } else {
            64 * (self.n as u32 - 1) + len64(self.l[self.n - 1])
        }
    }
    fn cmp(&self, o: &Big) -> Ordering {
        self.n.cmp(&o.n).then_with(|| self.l[..self.n].iter().rev().cmp(o.l[..o.n].iter().rev()))
    }
    fn times(&self, m: u64) -> Big {
        let mut r = Big::new(0);
        let mut carry = 0u128;
        for (d, s) in r.l.iter_mut().zip(self.l.iter()).take(self.n + 1) {
            let t = u128::from(*s) * u128::from(m) + carry;
            *d = t as u64;
            carry = t >> 64;
        }
        r.trim(self.n + 1);
        r
    }
    fn shl(&self, s: u32) -> Big {
        let (w, b) = ((s / 64) as usize, s % 64);
        let mut r = Big::new(0);
        let mut low = 0u64;
        for (d, v) in r.l.iter_mut().skip(w).zip(self.l.iter()).take(self.n + 1) {
            *d = if b == 0 { *v } else { v << b | low >> (64 - b) };
            low = *v;
        }
        r.trim(self.n + w + 1);
        r
    }
    /// floor(self / 2^s), and whether a set bit was dropped
    fn shr(&self, s: u32) -> (Big, bool) {
        let (w, b) = ((s / 64) as usize, s % 64);
        let mut r = Big::new(0);
        if w >= self.n {
            return (r, self.n > 0);
        }
        let mut lost = self.l[..w].iter().any(|v| *v != 0);
        for i in w..self.n {
            let hi = if i + 1 < self.n { self.l[i + 1] } else { 0 };
            r.l[i - w] = if b == 0 { self.l[i] } else { self.l[i] >> b | hi << (64 - b) };
        }
        lost |= b != 0 && self.l[w] << (64 - b) != 0;
        r.trim(self.n - w);
        (r, lost)
    }
    fn plus(&self, o: &Big) -> Big {
        let mut r = Big::new(0);
        let n = self.n.max(o.n) + 1;
        let mut carry = false;
        for ((d, x), y) in r.l.iter_mut().zip(self.l.iter()).zip(o.l.iter()).take(n) {
            let (t, c1) = x.overflowing_add(*y);
            let (t, c2) = t.overflowing_add(u64::from(carry));
            *d = t;
            carry = c1 | c2;
        }
        r.trim(n);
        r
    }
    /// |self - o|, and whether self < o
    fn minus(&self, o: &Big) -> (Big, bool) {
        let neg = self.cmp(o) == Ordering::Less;
        let (hi, lo) = if neg { (o, self) } else { (self, o) };
        let mut r = Big::new(0);
        let mut borrow = false;
        for ((d, x), y) in r.l.iter_mut().zip(hi.l.iter()).zip(lo.l.iter()).take(hi.n) {
            let (t, b1) = x.overflowing_sub(*y);
            let (t, b2) = t.overflowing_sub(u64::from(borrow));
            *d = t;
            borrow = b1 | b2;
        }
        r.trim(hi.n);
        (r, neg)
    }
}

/// p + q, or p - q, of signed numbers.
fn signed_sum(p: &Big, pn: bool, q: &Big, qn: bool) -> (Big, bool) {
    if pn == qn {
        (p.plus(q), pn)
    } else {
        let (d, less) = p.minus(q);
        (d, pn != less)
    }
}

/// |u - v| for finite doubles, all as integers over one power of two, with `w` over the same one.
fn far(u: f64, v: f64, w: f64) -> (Big, Big) {
    let t = [Num::of(u), Num::of(v), Num::of(w)];
    let e = low_exponent(&t);
    let b = |n: &Num| if n.m == 0 { Big::new(0) } else { Big::new(n.m).shl((n.e - e) as u32) };
    (signed_sum(&b(&t[0]), t[0].neg, &b(&t[1]), !t[1].neg).0, b(&t[2]))
}

/// Compares x - x0 with x1 - x, for x0 < x < x1, x finite.
pub(crate) fn nearer(x0: f64, x: f64, x1: f64) -> Ordering {
    // An infinite distance is longer than any finite one, even one that overflows below.
    match (x0.is_finite(), x1.is_finite()) {
        (true, true) => {}
        (true, false) => return Ordering::Less,
        (false, true) => return Ordering::Greater,
        (false, false) => return Ordering::Equal,
    }
    let (l, r) = (x - x0, x1 - x);
    match l.partial_cmp(&r) {
        // Rounding is monotone, so different rounded distances are ordered as the exact ones.
        Some(o) if o != Ordering::Equal => o,
        _ => match big_weights(x0, x, x1) {
            (a, b, _) => b.cmp(&a),
        },
    }
}

/// Is hi - lo <= d, exactly? For lo <= hi, d >= 0.
pub(crate) fn within(lo: f64, hi: f64, d: f64) -> bool {
    if lo == hi || d == f64::INFINITY {
        return true;
    }
    let s = hi - lo;
    if s != d || !s.is_finite() {
        return s < d;
    }
    let (size, d) = far(hi, lo, d);
    size.cmp(&d) != Ordering::Greater
}

fn big_weights(x0: f64, x: f64, x1: f64) -> (Big, Big, Big) {
    let t = [Num::of(x0), Num::of(x), Num::of(x1)];
    let e = low_exponent(&t);
    let [p0, p, p1] = t.map(|n| if n.m == 0 { Big::new(0) } else { Big::new(n.m).shl((n.e - e) as u32) });
    let d = |u: &Big, un: bool, v: &Big, vn: bool| signed_sum(u, un, v, !vn).0;
    (d(&p1, t[2].neg, &p, t[1].neg), d(&p, t[1].neg, &p0, t[0].neg), d(&p1, t[2].neg, &p0, t[0].neg))
}

/// |x1 - x|, |x - x0|, |x1 - x0| up to a common factor, if they fit.
fn small_weights(x0: f64, x: f64, x1: f64) -> Option<(u64, u64, u64)> {
    let t = [Num::of(x0), Num::of(x), Num::of(x1)];
    let e = low_exponent(&t);
    let mut v = [0i128; 3];
    for (d, n) in v.iter_mut().zip(t.iter()) {
        if n.m != 0 {
            let s = (n.e - e) as u32;
            if s + len64(n.m) > 125 {
                return None;
            }
            let m = i128::from(n.m) << s;
            *d = if n.neg { -m } else { m };
        }
    }
    let (a, b) = ((v[2] - v[1]).unsigned_abs(), (v[1] - v[0]).unsigned_abs());
    let c = (v[2] - v[0]).unsigned_abs();
    let z = (a | b).trailing_zeros().min(127);
    Some((u64::try_from(a >> z).ok()?, u64::try_from(b >> z).ok()?, u64::try_from(c >> z).ok()?))
}

/// The double nearest q 2^k (ties to even), for q >= 2^62; bit 0 of q may stand for "and a little more".
fn pack(neg: bool, q: u64, k: i32) -> f64 {
    let sign = u64::from(neg) << 63;
    let top = len64(q) as i32 - 1 + k;
    if top > 1023 {
        return f64::from_bits(sign | 0x7ff << 52);
    }
    let unit = (top - 52).max(-1074);
    let drop = unit - k;
    if !(1..=64).contains(&drop) {
        // drop >= 10 always; above 64 the value is below half of the least subnormal
        return f64::from_bits(sign);
    }
    let q = u128::from(q);
    let m = (q >> drop) as u64;
    let rest = q & ((1u128 << drop) - 1);
    let half = 1u128 << (drop - 1);
    let up = u64::from(rest > half || (rest == half && m & 1 == 1));
    let base = if top >= -1022 { ((top + 1022) as u64) << 52 } else { 0 };
    // A carry out of the fraction moves on to the next exponent, and to infinity after the last.
    f64::from_bits(sign | (base + m + up))
}

/// (s / c) 2^e rounded once, for s, c > 0.
fn quotient(neg: bool, s: u128, c: u64, e: i32) -> f64 {
    let want = len64(c) + 63;
    let have = 128 - s.leading_zeros();
    let (n, lost) = if have <= want { (s << (want - have), false) } else { (s >> (have - want), s << (128 - (have - want)) != 0) };
    let c = u128::from(c);
    let q = n / c;
    pack(neg, q as u64 | u64::from(lost || q * c != n), e + have as i32 - want as i32)
}

fn big_quotient(neg: bool, s: &Big, c: &Big, e: i32) -> f64 {
    let z = (64 - c.bits() % 64) % 64;
    let c = c.shl(z);
    let (want, have) = (c.bits() + 63, s.bits());
    let (n, lost) = if have <= want { (s.shl(want - have), false) } else { s.shr(have - want) };
    let l = c.n;
    if l == 0 || l >= LIMBS {
        return f64::NAN; // c > 0 is far below the array's size
    }
    let top = u128::from(n.l[l]) << 64 | u128::from(n.l[l - 1]);
    let mut q = u64::try_from(top / u128::from(c.l[l - 1])).unwrap_or(u64::MAX);
    let mut p = c.times(q);
    while p.cmp(&n) == Ordering::Greater {
        q -= 1;
        p = p.minus(&c).0;
    }
    pack(neg, q | u64::from(lost || p.cmp(&n) != Ordering::Equal), e + have as i32 - want as i32 + z as i32)
}

/// The line through (x0, y0), (x1, y1) at x, rounded once; the index in `w` must be finite.
pub(crate) fn line(y0: Num, y1: Num, w: Weights, side: Side) -> f64 {
    // The signs of the two terms: y0 (x1 - x) and y1 (x - x0), over x1 - x0 > 0.
    let (n0, n1) = (y0.neg != (side == Side::Above), y1.neg != (side == Side::Below));
    let e = low_exponent(&[y0, y1]);
    let (d0, d1) = (if y0.m == 0 { 0 } else { (y0.e - e) as u32 }, if y1.m == 0 { 0 } else { (y1.e - e) as u32 });
    let small = match w {
        Weights::Int { a, b } => Some((a, b)).and_then(|(a, b)| {
            let c = if side == Side::Between { a.checked_add(b)? } else { a.abs_diff(b) };
            Some((a, b, c))
        }),
        Weights::Float { x0, x, x1 } => small_weights(x0, x, x1),
    };
    if let Some((a, b, c)) = small {
        if (d0 + len64(y0.m)).max(d1 + len64(y1.m)) + len64(a | b) <= 126 && c != 0 {
            let (t0, t1) = ((i128::from(y0.m) << d0) * i128::from(a), (i128::from(y1.m) << d1) * i128::from(b));
            let s = if n0 { -t0 } else { t0 } + if n1 { -t1 } else { t1 };
            return if s == 0 { 0.0 } else { quotient(s < 0, s.unsigned_abs(), c, e) };
        }
    }
    let (a, b, c) = match w {
        Weights::Int { a, b } => {
            let c = if side == Side::Between { u128::from(a) + u128::from(b) } else { u128::from(a.abs_diff(b)) };
            (Big::new(a), Big::new(b), Big::from128(c))
        }
        Weights::Float { x0, x, x1 } => big_weights(x0, x, x1),
    };
    let (s, neg) = signed_sum(&a.times(y0.m).shl(d0), n0, &b.times(y1.m).shl(d1), n1);
    if s.n == 0 {
        0.0
    } else {
        big_quotient(neg, &s, &c, e)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_and_long_arithmetic_agree() {
        let mut r = 7u64;
        let mut next = || {
            r ^= r << 13;
            r ^= r >> 7;
            r ^= r << 17;
            r
        };
        for i in 0..200_000 {
            let s = (u128::from(next()) << 64 | u128::from(next())) >> (1 + next() % 126);
            let c = (next() >> (next() % 64)).max(1);
            let e = (next() % 2300) as i32 - 1250;
            if s != 0 {
                let (p, q) = (quotient(i % 2 == 0, s, c, e), big_quotient(i % 2 == 0, &Big::from128(s), &Big::new(c), e));
                assert_eq!(p.to_bits(), q.to_bits(), "{s} {c} {e}");
            }
        }
    }
}
