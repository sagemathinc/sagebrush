//! Cost types, the three kinds of instances, and the joint city of a path.

use crate::tree::Tree;
use std::ops::{Add, Sub};

/// i64 (exact, sums bounded by the entry check) or finite f64.
pub trait Num: Copy + PartialOrd + Add<Output = Self> + Sub<Output = Self> {
    const ZERO: Self;
    /// Bound on the rounding error of a few additions of total size `mag`.
    fn slack(mag: Self) -> Self;
    /// Half of the eps of SPEC.md for a tour of this length.
    fn threshold(length: Self) -> Self;
    /// Is the threshold `self` less than half of `used`, so that a search with `used` has to be repeated?
    fn outdates(self, used: Self) -> bool;
    /// May a kicked tour that is shorter by `gain` replace the old one, of length `shortest`? A kick can add
    /// an edge longer than the whole tour, so for f64 the gain is not trusted: the length is computed.
    fn accept(gain: Self, thr: Self, shortest: &mut Self, length: impl Fn() -> Self) -> bool;
}

impl Num for i64 {
    const ZERO: i64 = 0;
    fn slack(_: i64) -> i64 {
        0
    }
    fn threshold(_: i64) -> i64 {
        0
    }
    fn outdates(self, _: i64) -> bool {
        false
    }
    fn accept(gain: i64, _: i64, _: &mut i64, _: impl Fn() -> i64) -> bool {
        gain >= 0
    }
}

impl Num for f64 {
    const ZERO: f64 = 0.0;
    fn slack(mag: f64) -> f64 {
        mag.abs() * 1e-15
    }
    fn threshold(length: f64) -> f64 {
        length * 0.5e-12
    }
    fn outdates(self, used: f64) -> bool {
        2.0 * self < used
    }
    fn accept(gain: f64, thr: f64, shortest: &mut f64, length: impl Fn() -> f64) -> bool {
        if gain > thr {
            let l = length();
            if l < *shortest {
                *shortest = l;
                return true;
            }
        }
        false
    }
}

/// Total order on costs without NaN.
pub fn cmp<C: Num>(a: C, b: C) -> std::cmp::Ordering {
    a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
}

/// Costs with their usual order, for sorting and heaps.
#[derive(Clone, Copy)]
pub struct Key<C>(pub C);
impl<C: Num> PartialEq for Key<C> {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o).is_eq()
    }
}
impl<C: Num> Eq for Key<C> {}
impl<C: Num> PartialOrd for Key<C> {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl<C: Num> Ord for Key<C> {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        cmp(self.0, o.0)
    }
}

pub trait Metric {
    type C: Num;
    fn n(&self) -> usize;
    fn d(&self, i: u32, j: u32) -> Self::C;
    fn tree(&self) -> Option<&Tree> {
        None
    }
    /// Lower and upper bound of the cost of a pair whose computed Euclidean distance bound is `e`.
    fn lo(&self, _e: f64) -> Self::C {
        Self::C::ZERO
    }
    fn hi(&self, _e: f64) -> Self::C {
        Self::C::ZERO
    }
}

pub struct MatrixOf<'a, C> {
    pub n: usize,
    pub a: &'a [C],
}
impl<C: Num> Metric for MatrixOf<'_, C> {
    type C = C;
    fn n(&self) -> usize {
        self.n
    }
    #[inline]
    fn d(&self, i: u32, j: u32) -> C {
        self.a[i as usize * self.n + j as usize]
    }
}

/// Euclidean norm; the squares are scaled if they could leave the normal range.
#[inline]
pub fn norm(x: f64, y: f64, z: f64) -> f64 {
    let s = x * x + y * y + z * z;
    if (1e-290..=1e300).contains(&s) {
        s.sqrt()
    } else {
        norm_scaled(x, y, z)
    }
}

#[cold]
fn norm_scaled(x: f64, y: f64, z: f64) -> f64 {
    let m = x.abs().max(y.abs()).max(z.abs());
    if m == 0.0 {
        return 0.0;
    }
    // exact powers of two, 2^600 and 2^-600
    let (up, down) = (f64::from_bits((1023 + 600) << 52), f64::from_bits((1023 - 600) << 52));
    let (f, back) = if m > 1.0 { (down, up) } else { (up, down) };
    let (x, y, z) = (x * f, y * f, z * f);
    (x * x + y * y + z * z).sqrt() * back
}

#[inline]
pub fn dist(p: &[f64; 3], q: &[f64; 3]) -> f64 {
    norm(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}

pub struct Plain<'a> {
    pub p: &'a [[f64; 3]],
    pub tree: &'a Tree,
}
impl Metric for Plain<'_> {
    type C = f64;
    fn n(&self) -> usize {
        self.p.len()
    }
    #[inline]
    fn d(&self, i: u32, j: u32) -> f64 {
        dist(&self.p[i as usize], &self.p[j as usize])
    }
    fn tree(&self) -> Option<&Tree> {
        Some(self.tree)
    }
    fn lo(&self, e: f64) -> f64 {
        e * (1.0 - 1e-14)
    }
    fn hi(&self, e: f64) -> f64 {
        e * (1.0 + 1e-14)
    }
}

pub struct Rounded<'a> {
    pub p: &'a [[f64; 3]],
    pub tree: &'a Tree,
}
#[inline]
pub fn nint(e: f64) -> i64 {
    (e + 0.5).floor() as i64
}
impl Metric for Rounded<'_> {
    type C = i64;
    fn n(&self) -> usize {
        self.p.len()
    }
    #[inline]
    fn d(&self, i: u32, j: u32) -> i64 {
        nint(dist(&self.p[i as usize], &self.p[j as usize]))
    }
    fn tree(&self) -> Option<&Tree> {
        Some(self.tree)
    }
    fn lo(&self, e: f64) -> i64 {
        nint(e * (1.0 - 1e-14))
    }
    fn hi(&self, e: f64) -> i64 {
        nint(e * (1.0 + 1e-14))
    }
}

/// The closed tour that is searched: the cities, and for a path also the joint.
pub struct Closed<'m, M> {
    pub m: &'m M,
    /// Index of the joint, or u32::MAX.
    pub joint: u32,
    pub start: u32,
    pub end: u32,
}

pub const NONE: u32 = u32::MAX;

impl<M> Clone for Closed<'_, M> {
    fn clone(&self) -> Self {
        *self
    }
}
impl<M> Copy for Closed<'_, M> {}

impl<M: Metric> Closed<'_, M> {
    pub fn nodes(&self) -> usize {
        self.m.n() + (self.joint != NONE) as usize
    }
    #[inline]
    pub fn d(&self, i: u32, j: u32) -> M::C {
        if i == self.joint || j == self.joint {
            M::C::ZERO
        } else {
            self.m.d(i, j)
        }
    }
    /// Is the edge u -> v (or its reverse, if symmetric) one that must stay?
    #[inline]
    pub fn fixed(&self, u: u32, v: u32) -> bool {
        if self.joint == NONE {
            return false;
        }
        let x = if u == self.joint {
            v
        } else if v == self.joint {
            u
        } else {
            return false;
        };
        x == self.start || x == self.end
    }
    /// The same for arcs of an asymmetric tour.
    pub fn fixed_arc(&self, u: u32, v: u32) -> bool {
        self.joint != NONE && ((u == self.joint && v == self.start) || (v == self.joint && u == self.end))
    }
}

/// Polls the caller's cancel function about once per 50000 steps; stays true once hit.
pub struct Ticker<'c> {
    cancel: &'c mut dyn FnMut() -> bool,
    left: usize,
    pub hit: bool,
}
impl<'c> Ticker<'c> {
    pub fn new(cancel: &'c mut dyn FnMut() -> bool) -> Self {
        Ticker { cancel, left: 0, hit: false }
    }
    #[inline]
    pub fn tick(&mut self, steps: usize) -> bool {
        if self.left > steps {
            self.left -= steps;
        } else if !self.hit {
            self.left = 50_000;
            self.hit = (self.cancel)();
        }
        self.hit
    }
}
