//! Error-free transformations, compensated sums, and numbers with a wide exponent range.
use crate::{Error, Poll};

/// `a + b = s + e` exactly.
#[inline]
pub(crate) fn two_sum(a: f64, b: f64) -> (f64, f64) {
    let s = a + b;
    let t = s - a;
    (s, (a - (s - t)) + (b - t))
}

/// Splits in halves of 26 bits: for |a| < 2^996.
#[inline]
fn halves(a: f64) -> (f64, f64) {
    let c = 134217729.0 * a;
    let h = c - (c - a);
    (h, a - h)
}

/// `a * b = p + e` exactly, without overflow or underflow.
#[inline]
pub(crate) fn two_prod(a: f64, b: f64) -> (f64, f64) {
    let p = a * b;
    let (ah, al) = halves(a);
    let (bh, bl) = halves(b);
    (p, ((ah * bh - p) + ah * bl + al * bh) + al * bl)
}

/// Double-double number for the hypergeometric weights.
#[derive(Clone, Copy)]
pub(crate) struct Dd(pub f64, pub f64);

impl Dd {
    #[inline]
    fn renorm(a: f64, b: f64) -> Dd {
        let s = a + b;
        Dd(s, b - (s - a))
    }
    #[inline]
    pub fn mul(self, o: Dd) -> Dd {
        let (p, e) = two_prod(self.0, o.0);
        Dd::renorm(p, e + (self.0 * o.1 + self.1 * o.0))
    }
    #[inline]
    pub fn div(self, o: Dd) -> Dd {
        let q = self.0 / o.0;
        let (p, e) = two_prod(q, o.0);
        let r = ((self.0 - p) - e) + self.1 - q * o.1;
        Dd::renorm(q, r / o.0)
    }
}

/// `a / b` correctly rounded (to even), for `a <= b < 2^127` and b > 0.
pub(crate) fn ratio(a: u128, b: u128) -> f64 {
    if a == 0 {
        return 0.0;
    }
    if a >= b {
        return 1.0;
    }
    // Quotient bits after the point: skip zeros, then take 54 and a sticky bit.
    let (mut rest, mut q, mut shift) = (a, 0u64, 0i32);
    while q < 1 << 53 {
        rest <<= 1;
        q <<= 1;
        if rest >= b {
            rest -= b;
            q |= 1;
        }
        shift += 1;
    }
    let q = q << 1 | u64::from(rest > 0);
    // 55 bits to 53 is one rounding, done by the conversion; the scaling is exact.
    q as f64 * 2f64.powi(-shift - 1)
}

/// Sum with the rounding errors kept apart.
#[derive(Clone, Copy, Default)]
pub(crate) struct Sum {
    s: f64,
    e: f64,
}

impl Sum {
    #[inline]
    pub fn add(&mut self, x: f64) {
        let (s, e) = two_sum(self.s, x);
        self.s = s;
        self.e += e;
    }
    #[inline]
    pub fn get(self) -> f64 {
        self.s + self.e
    }
}

/// `m * 2^(512 e)` with m = 0 or 2^-256 <= m < 2^256. Not negative.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Big {
    m: f64,
    e: i32,
}

const UP: f64 = f64::from_bits((1023 + 512) << 52);
const DOWN: f64 = f64::from_bits((1023 - 512) << 52);
const TOP: f64 = f64::from_bits((1023 + 256) << 52);
const LOW: f64 = f64::from_bits((1023 - 256) << 52);

impl Big {
    pub const ZERO: Big = Big { m: 0.0, e: 0 };
    #[inline]
    pub fn new(m: f64) -> Big {
        Big { m, e: 0 }.norm()
    }
    #[inline]
    fn norm(mut self) -> Big {
        if self.m == 0.0 {
            return Big::ZERO;
        }
        while self.m >= TOP {
            self.m *= DOWN;
            self.e += 1;
        }
        while self.m < LOW {
            self.m *= UP;
            self.e -= 1;
        }
        self
    }
    /// Twice the number.
    pub fn twice(self) -> Big {
        Big { m: self.m * 2.0, e: self.e }.norm()
    }
    /// The number times 2^(512 k).
    pub fn raised(self, k: i32) -> Big {
        if self.is_zero() { self } else { Big { m: self.m, e: self.e + k } }
    }
    pub fn is_zero(self) -> bool {
        self.m == 0.0
    }
    pub fn mul(self, o: Big) -> Big {
        Big { m: self.m * o.m, e: self.e + o.e }.norm()
    }
    /// The divisor is not 0.
    pub fn div(self, o: Big) -> Big {
        Big { m: self.m / o.m, e: self.e - o.e }.norm()
    }
    pub fn add(self, o: Big) -> Big {
        let (a, b) = if self.is_zero() || (!o.is_zero() && self.e < o.e) { (o, self) } else { (self, o) };
        match a.e - b.e {
            _ if b.is_zero() => a,
            0 => Big { m: a.m + b.m, e: a.e }.norm(),
            1 => Big { m: a.m + b.m * DOWN, e: a.e }.norm(),
            _ => a,
        }
    }
    pub fn less(self, o: Big) -> bool {
        match (self.is_zero(), o.is_zero()) {
            (_, true) => false,
            (true, false) => true,
            _ => (self.e, self.m) < (o.e, o.m),
        }
    }
    /// Largest number is infinity, smallest is 0.
    pub fn get(self) -> f64 {
        let mut m = self.m;
        for _ in 0..self.e.clamp(0, 4) {
            m *= UP;
        }
        for _ in 0..(-self.e).clamp(0, 4) {
            m *= DOWN;
        }
        m
    }
    /// `(b - a) / max(a, b)`, 0 when equal.
    pub fn silhouette(a: Big, b: Big) -> f64 {
        if a == b {
            0.0
        } else if a.less(b) {
            let e = b.e - a.e;
            (b.m - if e == 0 { a.m } else if e == 1 { a.m * DOWN } else { 0.0 }) / b.m
        } else {
            -Big::silhouette(b, a)
        }
    }
}

/// Compensated sum of numbers of any size: the terms of the largest exponent met and those of the next lower one, each with their
/// rounding errors. Smaller terms are below 2^-512 of the sum and are left out.
#[derive(Clone, Copy)]
pub(crate) struct BigSum {
    level: i32,
    near: Sum,
    below: Sum,
}

impl BigSum {
    pub fn new() -> Self {
        BigSum { level: i32::MIN / 2, near: Sum::default(), below: Sum::default() }
    }
    #[inline]
    pub fn add(&mut self, x: Big) {
        if x.e == self.level {
            self.near.add(x.m);
        } else if !x.is_zero() {
            self.other(x);
        }
    }
    /// A term that is not 0 and not of the present level.
    fn other(&mut self, x: Big) {
        if x.e > self.level {
            self.below = if x.e == self.level + 1 { self.near } else { Sum::default() };
            self.near = Sum::default();
            self.level = x.e;
            self.near.add(x.m);
        } else if x.e == self.level - 1 {
            self.below.add(x.m);
        }
    }
    pub fn get(self) -> Big {
        Big { m: self.near.get(), e: self.level }.norm().add(Big { m: self.below.get(), e: self.level - 1 }.norm())
    }
}

/// `x - y` as `(d, k)` with the difference `d * 2^k`, k = 0 or 1.
#[inline]
pub(crate) fn diff(x: f64, y: f64) -> (f64, bool) {
    let d = x - y;
    if d.is_finite() {
        (d, false)
    } else {
        (0.5 * x - 0.5 * y, true)
    }
}

/// Euclidean length and its square for any finite differences given by `at(j)`.
#[inline]
pub(crate) fn length(d: usize, at: impl Fn(usize) -> (f64, bool), poll: &mut Poll) -> Result<(Big, Big), Error> {
    let mut s = 0.0;
    let mut half = false;
    let mut top = 0.0f64;
    poll.each(d, |j| {
        let (v, h) = at(j);
        s += v * v;
        half |= h;
        top = top.max(v.abs());
    })?;
    // All squares are exact to rounding: no overflow, and nothing but negligible underflow.
    if !half && s < 1e300 && (top == 0.0 || s > 1e-270) {
        return Ok((Big::new(s.sqrt()), Big::new(s)));
    }
    // Scale by the largest difference, everything halved when one overflowed.
    let get = |j| {
        let (v, h) = at(j);
        if half && !h { 0.5 * v } else { v }
    };
    top = 0.0;
    poll.each(d, |j| top = top.max(get(j).abs()))?;
    if top == 0.0 {
        return Ok((Big::ZERO, Big::ZERO));
    }
    s = 0.0;
    poll.each(d, |j| s += (get(j) / top) * (get(j) / top))?;
    let mut unit = Big::new(top);
    if half {
        unit = unit.twice();
    }
    Ok((unit.mul(Big::new(s.sqrt())), unit.mul(unit).mul(Big::new(s))))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Squares that lose digits by underflow, and halved differences.
    #[test]
    fn lengths_of_tiny_and_huge_differences() {
        for e in [-1000, -540, -535, -530, -520, -512, -500, -450, 0, 450, 500, 1000] {
            let unit = 2f64.powi(e);
            let (l, s) = length(2, |j| (([3.0, 4.0][j] + 2f64.powi(-40)) * unit, false), &mut Poll::new(&mut || false)).unwrap();
            let want = (2.0 * (3.5f64 * 3.5 + 0.25) + 14.0 * 2f64.powi(-40)).sqrt();
            assert!((l.div(Big::new(unit)).get() / want - 1.0).abs() < 1e-15, "{e}");
            assert!((s.div(Big::new(unit)).div(Big::new(unit)).get() / (want * want) - 1.0).abs() < 1e-15, "{e}");
        }
    }

    #[test]
    fn quotients_are_correctly_rounded() {
        let mut s = 7u64;
        let mut rnd = || {
            s = s.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            s >> 11
        };
        // Where both fit in 53 bits the division of doubles is the reference.
        for i in 0..20_000 {
            let (a, b) = (rnd() >> (i % 40), (rnd() >> (i % 31)).max(1));
            let (a, b) = (a.min(b), a.max(b));
            assert_eq!(ratio(a.into(), b.into()), a as f64 / b as f64, "{a}/{b}");
            assert_eq!(ratio(u128::from(a) << 54, u128::from(b) << 54), a as f64 / b as f64);
        }
        // Halfway between 1/2 and its successor, and a little above.
        let b = 1u128 << 100;
        assert_eq!(ratio((b >> 1) + (b >> 54), b), 0.5);
        assert_eq!(ratio((b >> 1) + (b >> 54) + 1, b), 0.5 + 2f64.powi(-53));
    }
}
