//! The pair test `d(x,y) <= eps` of each metric, and the matching test for a box. The bounds and their proofs are in SPEC.md.
use crate::{exact, IntMetric};
use std::cmp::Ordering;

pub trait Coord: Copy + PartialOrd {
    fn order(self, other: Self) -> Ordering;
    fn width(lo: Self, hi: Self) -> f64;
    fn real(self) -> f64;
}
impl Coord for f64 {
    fn order(self, other: f64) -> Ordering {
        self.total_cmp(&other)
    }
    fn width(lo: f64, hi: f64) -> f64 {
        hi - lo
    }
    fn real(self) -> f64 {
        self
    }
}
impl Coord for i64 {
    fn order(self, other: i64) -> Ordering {
        self.cmp(&other)
    }
    fn width(lo: i64, hi: i64) -> f64 {
        hi.abs_diff(lo) as f64
    }
    fn real(self) -> f64 {
        self as f64
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    /// Every point of the box is within eps.
    In,
    /// None is.
    Out,
    Mixed,
}

pub trait Space<C> {
    fn near(&self, x: &[C], y: &[C]) -> bool;
    /// For the points y with `lo <= y <= hi` in every coordinate: what `near(x, y)` is known to be.
    fn boxed(&self, x: &[C], lo: &[C], hi: &[C]) -> Side;
}

/// 2^k for `-1022 <= k <= 1023`.
pub fn two_pow(k: i32) -> f64 {
    f64::from_bits(((k + 1023) as u64) << 52)
}

/// Two factors whose product is the power of two that takes `eps` into [1, 2).
fn unit_scale(eps: f64) -> (f64, f64) {
    let (x, shift) = if eps < two_pow(-1000) { (eps * two_pow(100), 100) } else { (eps, 0) };
    let k = (x.to_bits() >> 52) as i32 - 1023 - shift;
    (two_pow(-(k / 2)), two_pow(-(k - k / 2)))
}

/// The coordinate difference to the nearest side of an interval, 0 inside.
fn gap(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo {
        x - lo
    } else if x > hi {
        x - hi
    } else {
        0.0
    }
}
fn far(x: f64, lo: f64, hi: f64) -> f64 {
    (x - lo).abs().max((x - hi).abs())
}

/// Sums of squares, or of absolute values. `SCALED`: the differences are multiplied by a power of two first.
pub struct Sum<const SQUARE: bool, const SCALED: bool> {
    eps: f64,
    /// A computed sum `<= yes` is near, `> no` is not; between them the exact test decides.
    yes: f64,
    no: f64,
    scale: (f64, f64),
    /// Add in coordinate order.
    ordered: bool,
}

const LANES: usize = 8;

impl<const SQUARE: bool, const SCALED: bool> Sum<SQUARE, SCALED> {
    pub fn rounded(eps: f64) -> Self {
        let t = if SQUARE { eps * eps } else { eps };
        Sum { eps, yes: t, no: t, scale: (1.0, 1.0), ordered: true }
    }
    pub fn exact(eps: f64, d: usize) -> Self {
        let scale = if SCALED { unit_scale(eps) } else { (1.0, 1.0) };
        let e = eps * scale.0 * scale.1;
        let t = if SQUARE { e * e } else { e };
        let band = (d as f64 + 8.0) * f64::EPSILON;
        // One more step outwards for a threshold among the subnormal numbers, where the band rounds away.
        Sum { eps, yes: (t * (1.0 - band)).next_down(), no: (t * (1.0 + band)).next_up(), scale, ordered: false }
    }
    #[inline(always)]
    fn term(&self, diff: f64) -> f64 {
        let v = if SCALED { diff * self.scale.0 * self.scale.1 } else { diff };
        if SQUARE {
            v * v
        } else {
            v.abs()
        }
    }
    /// The same additions in the same order for points and boxes: the monotone bounds need that.
    #[inline(always)]
    fn sum(&self, d: usize, diff: impl Fn(usize) -> f64) -> f64 {
        if self.ordered || d < LANES {
            return (0..d).fold(0.0, |s, k| s + self.term(diff(k)));
        }
        let mut lane = [0.0; LANES];
        let whole = d - d % LANES;
        for k in (0..whole).step_by(LANES) {
            for (l, s) in lane.iter_mut().enumerate() {
                *s += self.term(diff(k + l));
            }
        }
        let tail = (whole..d).fold(0.0, |s, k| s + self.term(diff(k)));
        lane.iter().fold(tail, |s, x| s + x)
    }
}

impl<const SQUARE: bool, const SCALED: bool> Space<f64> for Sum<SQUARE, SCALED> {
    #[inline(always)]
    fn near(&self, x: &[f64], y: &[f64]) -> bool {
        let d = x.len();
        let y = &y[..d];
        let s = self.sum(d, |k| x[k] - y[k]);
        if s <= self.yes {
            true
        } else if s > self.no {
            false
        } else if self.ordered {
            // `rounded`: yes == no, so this is only met if both are infinite, which `s <= yes` has taken.
            false
        } else if SQUARE {
            exact::squares_within(x, y, self.eps)
        } else {
            exact::gaps_within(x, y, self.eps)
        }
    }
    #[inline]
    fn boxed(&self, x: &[f64], lo: &[f64], hi: &[f64]) -> Side {
        let d = x.len();
        let (lo, hi) = (&lo[..d], &hi[..d]);
        if self.sum(d, |k| gap(x[k], lo[k], hi[k])) > self.no {
            Side::Out
        } else if self.sum(d, |k| far(x[k], lo[k], hi[k])) <= self.yes {
            Side::In
        } else {
            Side::Mixed
        }
    }
}

pub struct Chebyshev {
    eps: f64,
    exact: bool,
}
impl Chebyshev {
    pub fn new(eps: f64, exact: bool) -> Self {
        Chebyshev { eps, exact }
    }
}
impl Space<f64> for Chebyshev {
    #[inline]
    fn near(&self, x: &[f64], y: &[f64]) -> bool {
        x.iter().zip(y).all(|(&a, &b)| {
            let g = (a - b).abs();
            g < self.eps || (g == self.eps && (!self.exact || exact::gaps_within(&[a], &[b], self.eps)))
        })
    }
    fn boxed(&self, x: &[f64], lo: &[f64], hi: &[f64]) -> Side {
        let mut side = Side::In;
        for ((&a, &l), &h) in x.iter().zip(lo).zip(hi) {
            if gap(a, l, h).abs() > self.eps {
                return Side::Out;
            }
            if far(a, l, h) >= self.eps {
                side = Side::Mixed;
            }
        }
        side
    }
}

pub struct Minkowski {
    eps: f64,
    p: f64,
    scale: (f64, f64),
    limit: f64,
}

/// Above this exponent the powers of numbers in [1,2) could overflow.
const LARGE: f64 = 512.0;

fn power(a: f64, p: f64) -> f64 {
    if p > LARGE || p.fract() != 0.0 {
        return a.powf(p);
    }
    let (mut n, mut base, mut r) = (p as u32, a, 1.0);
    loop {
        if n & 1 == 1 {
            r *= base;
        }
        n >>= 1;
        if n == 0 {
            return r;
        }
        base *= base;
    }
}

impl Minkowski {
    pub fn new(eps: f64, p: f64) -> Self {
        let scale = unit_scale(eps);
        let limit = if p > LARGE { 1.0 } else { power(eps * scale.0 * scale.1, p) };
        Minkowski { eps, p, scale, limit }
    }
}
impl Space<f64> for Minkowski {
    fn near(&self, x: &[f64], y: &[f64]) -> bool {
        let gaps = || x.iter().zip(y).map(|(&a, &b)| (a - b).abs());
        if gaps().any(|g| g > self.eps) {
            return false;
        }
        let s = if self.p > LARGE {
            gaps().fold(0.0, |s, g| s + power(g / self.eps, self.p))
        } else {
            gaps().fold(0.0, |s, g| s + power(g * self.scale.0 * self.scale.1, self.p))
        };
        s <= self.limit
    }
    fn boxed(&self, x: &[f64], lo: &[f64], hi: &[f64]) -> Side {
        if x.iter().zip(lo).zip(hi).any(|((&a, &l), &h)| gap(a, l, h).abs() > self.eps) {
            Side::Out
        } else {
            Side::Mixed
        }
    }
}

pub struct IntSpace {
    metric: IntMetric,
    limit: u128,
}
impl IntSpace {
    pub fn new(metric: IntMetric, limit: u128) -> Self {
        IntSpace { metric, limit }
    }
    /// Whether the sum (or maximum) for these gaps is at most the limit. A sum beyond u128 is not.
    fn within(&self, mut gaps: impl Iterator<Item = u64>) -> bool {
        match self.metric {
            IntMetric::Chebyshev => gaps.all(|g| g as u128 <= self.limit),
            IntMetric::Power(p) => {
                let mut s = 0u128;
                gaps.all(|g| {
                    let term = if p == 2 { Some(g as u128 * g as u128) } else { (g as u128).checked_pow(p) };
                    match term.and_then(|v| s.checked_add(v)) {
                        Some(v) => {
                            s = v;
                            v <= self.limit
                        }
                        None => false,
                    }
                })
            }
        }
    }
}
impl Space<i64> for IntSpace {
    fn near(&self, x: &[i64], y: &[i64]) -> bool {
        self.within(x.iter().zip(y).map(|(a, b)| a.abs_diff(*b)))
    }
    fn boxed(&self, x: &[i64], lo: &[i64], hi: &[i64]) -> Side {
        let sides = || x.iter().zip(lo).zip(hi);
        let gap = |((a, l), h): ((&i64, &i64), &i64)| if a < l { l.abs_diff(*a) } else if a > h { a.abs_diff(*h) } else { 0 };
        if !self.within(sides().map(gap)) {
            Side::Out
        } else if self.within(sides().map(|((a, l), h)| a.abs_diff(*l).max(a.abs_diff(*h)))) {
            Side::In
        } else {
            Side::Mixed
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scaling() {
        for eps in [f64::from_bits(1), 1e-310, f64::MIN_POSITIVE, 1e-200, 0.3, 1.0, 1.9, 2.0, 1e200, f64::MAX] {
            let (a, b) = unit_scale(eps);
            let v = eps * a * b;
            assert!((1.0..2.0).contains(&v), "{eps} {v}");
            assert_eq!(v / a / b, eps);
        }
    }

    /// The band of SPEC.md: (2d + 16) 2^-53 on each side, and one more f64 outwards.
    #[test]
    fn undecided_band() {
        let u = 2f64.powi(-53);
        let e = Sum::<true, false>::exact(1.0, 2);
        assert_eq!((e.yes, e.no), (1.0 - 21.0 * u, 1.0 + 22.0 * u));
        let m = Sum::<false, false>::exact(2.0, 4);
        assert_eq!((m.yes, m.no), (2.0 - 50.0 * u, 2.0 + 52.0 * u));
        let r = Sum::<true, false>::rounded(3.0);
        assert_eq!((r.yes, r.no), (9.0, 9.0));
    }

    #[test]
    fn integer_powers() {
        assert_eq!(power(3.0, 5.0), 243.0);
        assert_eq!(power(1.5, 1.0), 1.5);
        assert_eq!(power(7.0, 3.0), 343.0);
    }
}
