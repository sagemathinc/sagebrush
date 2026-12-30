//! The two exact arithmetics.  Every geometric decision in this crate is one of the signs below.
//!
//! `Small`: coordinates are machine integers of absolute value at most 2^58.  Bounds: sums of two points
//! 2^59; differences of points or of sums 2^60; components of a cross product 2 * 2^120 = 2^121; the dot
//! product of such a normal with a difference is summed in two parts (`ndot`).
//! `Big`: big integers with an optional positive denominator per point, behind a floating-point filter.

use sagebrush_bigint::BigInt;
use std::cell::OnceCell;
use std::cmp::Ordering;
use std::rc::Rc;

/// Largest absolute value (as a power of two) of a `Small` coordinate.
pub const SMALL_BITS: u32 = 58;

pub trait Kernel {
    type P: Clone;
    type V: Clone;
    type N: Clone;
    /// Compare coordinate i.
    fn cmp(p: &Self::P, q: &Self::P, i: usize) -> Ordering;
    /// A positive multiple of q - p.
    fn diff(p: &Self::P, q: &Self::P) -> Self::V;
    fn add(p: &Self::P, q: &Self::P) -> Self::P;
    fn origin() -> Self::P;
    fn vsign(v: &Self::V, i: usize) -> Ordering;
    /// The sign of component k of v x w.
    fn cross2(v: &Self::V, w: &Self::V, k: usize) -> Ordering;
    fn cross(v: &Self::V, w: &Self::V) -> Self::N;
    fn nneg(n: &Self::N) -> Self::N;
    fn nsign(n: &Self::N, k: usize) -> Ordering;
    /// The sign of n . v.
    fn ndot(n: &Self::N, v: &Self::V) -> Ordering;
    /// The sign of n . (q - p).
    #[inline]
    fn above(n: &Self::N, p: &Self::P, q: &Self::P) -> Ordering {
        Self::ndot(n, &Self::diff(p, q))
    }
    /// The sign of component k of (b - a) x (c - b): the turn at b.
    #[inline]
    fn turn(a: &Self::P, b: &Self::P, c: &Self::P, k: usize) -> Ordering {
        Self::cross2(&Self::diff(a, b), &Self::diff(b, c), k)
    }
    fn nbig(n: &Self::N) -> [BigInt; 3];
    fn pbig(p: &Self::P) -> BigP;
    /// Roughly how many `Small` operations one operation costs (for the cancel check).
    fn weight(p: &Self::P) -> u32;
}

/// The number of `Small` operations that one product of numbers of this length costs, roughly.
/// (one product of k words: about k^2 word steps, less for long numbers)
pub fn cost(bits: u64) -> u32 {
    let b = bits.min(1 << 20) as u32 / 64;
    8 + b * b.min(64)
}

/// Unit tests count here the work with long numbers between two questions to `cancel`; otherwise this is nothing.
#[inline]
pub fn note(_x: &BigInt, _y: &BigInt) {
    #[cfg(test)]
    work::add((_x.bits().max(_y.bits()) / 64 + 1) * (_x.bits().min(_y.bits()) / 64 + 1).min(64));
}

#[cfg(test)]
pub mod work {
    use std::cell::Cell;
    thread_local! {
        /// since the last question; the most so far
        static WORK: Cell<(u64, u64)> = const { Cell::new((0, 0)) };
    }
    pub fn add(n: u64) {
        let (w, m) = WORK.get();
        WORK.set((w + n, m.max(w + n)));
    }
    pub fn asked() {
        WORK.set((0, WORK.get().1));
    }
    /// The most work between two questions since the last call of this function.
    pub fn most() -> u64 {
        WORK.replace((0, 0)).1
    }
}

pub fn nzero<K: Kernel>(n: &K::N) -> bool {
    (0..3).all(|k| K::nsign(n, k) == Ordering::Equal)
}

pub struct Small;

impl Kernel for Small {
    type P = [i64; 3];
    type V = [i64; 3];
    type N = [i128; 3];
    #[inline]
    fn cmp(p: &[i64; 3], q: &[i64; 3], i: usize) -> Ordering {
        p[i].cmp(&q[i])
    }
    #[inline]
    fn diff(p: &[i64; 3], q: &[i64; 3]) -> [i64; 3] {
        [q[0] - p[0], q[1] - p[1], q[2] - p[2]]
    }
    #[inline]
    fn add(p: &[i64; 3], q: &[i64; 3]) -> [i64; 3] {
        [q[0] + p[0], q[1] + p[1], q[2] + p[2]]
    }
    fn origin() -> [i64; 3] {
        [0; 3]
    }
    #[inline]
    fn vsign(v: &[i64; 3], i: usize) -> Ordering {
        v[i].cmp(&0)
    }
    #[inline]
    fn cross2(v: &[i64; 3], w: &[i64; 3], k: usize) -> Ordering {
        let (i, j) = ((k + 1) % 3, (k + 2) % 3);
        (v[i] as i128 * w[j] as i128).cmp(&(v[j] as i128 * w[i] as i128))
    }
    #[inline]
    fn cross(v: &[i64; 3], w: &[i64; 3]) -> [i128; 3] {
        let c = |i: usize, j: usize| v[i] as i128 * w[j] as i128 - v[j] as i128 * w[i] as i128;
        [c(1, 2), c(2, 0), c(0, 1)]
    }
    #[inline]
    fn nneg(n: &[i128; 3]) -> [i128; 3] {
        [-n[0], -n[1], -n[2]]
    }
    #[inline]
    fn nsign(n: &[i128; 3], k: usize) -> Ordering {
        n[k].cmp(&0)
    }
    /// n_i = h_i 2^64 + l_i with 0 <= l_i < 2^64 and |h_i| <= 2^57.  Low part: three products below
    /// 2^64 2^60, sum below 2^126.  High part: three products of at most 2^117, plus a carry.
    #[inline]
    fn ndot(n: &[i128; 3], v: &[i64; 3]) -> Ordering {
        let (mut hi, mut lo) = (0i128, 0i128);
        for i in 0..3 {
            hi += (n[i] >> 64) * v[i] as i128;
            lo += (n[i] as u64) as i128 * v[i] as i128;
        }
        hi += lo >> 64;
        if hi == 0 {
            (lo as u64).cmp(&0)
        } else {
            hi.cmp(&0)
        }
    }
    fn nbig(n: &[i128; 3]) -> [BigInt; 3] {
        [BigInt::from(n[0]), BigInt::from(n[1]), BigInt::from(n[2])]
    }
    fn pbig(p: &[i64; 3]) -> BigP {
        BigP { x: [BigInt::from(p[0]), BigInt::from(p[1]), BigInt::from(p[2])], w: None, near: UNKNOWN }
    }
    #[inline]
    fn weight(_: &[i64; 3]) -> u32 {
        1
    }
}

/// The point x / w; `None` is w = 1.
#[derive(Clone, Debug)]
pub struct BigP {
    pub x: [BigInt; 3],
    pub w: Option<BigInt>,
    /// The f64 nearest to the coordinates in the input's scale (the point times one positive unit), or NaN if not
    /// known.
    pub near: [f64; 3],
}

pub const UNKNOWN: [f64; 3] = [f64::NAN; 3];

/// Big integers behind a floating-point filter.
///
/// The filter.  Each vector v is replaced by v' = v 2^-s in f64, where s is such that |v'_i| <= 1; signs do not change.
/// Each entry has a relative error of at most 2^-50 plus an absolute one of at most 2^-1000 (underflow).  Products of
/// such numbers do not overflow.  With c' = v'_i w'_j - v'_j w'_i and m = |v'_i w'_j| + |v'_j w'_i| in f64 arithmetic
/// (relative error 2^-53 per operation, absolute 2^-1074 in a product that underflows), c' differs from the scaled
/// (v x w)_k by at most 2^-48 m + 2^-990, and with s = sum c'_k z'_k and M = sum m_k |z'_k|, s differs from the
/// scaled (v x w).z by at most 2^-47 M + 2^-980.  So |c'| > 2^-46 m + 2^-900, and |s| > 2^-46 M + 2^-900, decide the
/// sign.  Otherwise it is computed exactly.
///
/// `above` and `turn` first try the rounded coordinates p', q' (`BigP::near`), which saves forming q - p.  The
/// difference d = q'_k - p'_k has an error of at most 2^-51 (|q'_k| + |p'_k|) + 2^-1073, so at most 2^-51 g with
/// g = |q'_k| + |p'_k| + 2^-900.  Then sum c'_k d_k has an error of at most 2^-47 M + 2^-1000 with M = sum (m_k + 2^-900) g_k, and
/// d_i e_j - d_j e_i one of at most 2^-49 M + 2^-1000 with M = g_i h_j + g_j h_i.  An overflow makes M infinite (or NaN), and nothing is decided.
pub struct Big;

const SAFE: f64 = 1.0 / (1u64 << 46) as f64;
/// 2^-900
const TINY: f64 = f64::from_bits((1023 - 900) << 52);

/// 2^-k, for k >= 0; 0 from k = 1000 on.
fn half_pow(k: u64) -> f64 {
    if k < 1000 { f64::from_bits((1023 - k) << 52) } else { 0.0 }
}

fn sure(x: f64, size: f64) -> Option<Ordering> {
    let e = SAFE * size + TINY;
    if x > e {
        Some(Ordering::Greater)
    } else if -x > e {
        Some(Ordering::Less)
    } else {
        None
    }
}

#[derive(Clone)]
pub struct BigV {
    x: Rc<[BigInt; 3]>,
    f: [f64; 3],
}

impl BigV {
    fn new(x: [BigInt; 3]) -> BigV {
        let b = [0, 1, 2].map(|i| x[i].bits());
        let top = b[0].max(b[1]).max(b[2]);
        let f = [0, 1, 2].map(|i| {
            if top - b[i] >= 1000 {
                0.0
            } else if b[i] <= 512 {
                x[i].0.to_f64().value() * half_pow(b[i]) * half_pow(top - b[i])
            } else {
                // (the 64 leading bits)
                (&x[i] >> (b[i] as usize - 64)).0.to_f64().value() * half_pow(64) * half_pow(top - b[i])
            }
        });
        BigV { x: Rc::new(x), f }
    }
}

/// v x w, or its negative; exact on demand.
#[derive(Clone)]
pub struct BigN {
    v: BigV,
    w: BigV,
    neg: bool,
    /// v x w in f64, and the sizes m
    c: [f64; 3],
    m: [f64; 3],
    exact: OnceCell<Rc<[BigInt; 3]>>,
}

impl BigN {
    /// v x w (without `neg`)
    fn exact(&self) -> &[BigInt; 3] {
        self.exact.get_or_init(|| {
            let (v, w) = (&self.v.x, &self.w.x);
            let c = |i: usize, j: usize| {
                note(&v[i], &w[j]);
                note(&v[j], &w[i]);
                &v[i] * &w[j] - &v[j] * &w[i]
            };
            Rc::new([c(1, 2), c(2, 0), c(0, 1)])
        })
    }
    fn turn(&self, o: Ordering) -> Ordering {
        if self.neg { o.reverse() } else { o }
    }
}

fn times(a: &BigInt, w: &Option<BigInt>) -> BigInt {
    match w {
        None => a.clone(),
        Some(w) => {
            note(a, w);
            a * w
        }
    }
}

/// q - p times the product of the two denominators.
pub fn big_diff(p: &BigP, q: &BigP) -> [BigInt; 3] {
    if p.w.is_none() && q.w.is_none() {
        return [&q.x[0] - &p.x[0], &q.x[1] - &p.x[1], &q.x[2] - &p.x[2]];
    }
    let c = |i: usize| times(&q.x[i], &p.w) - times(&p.x[i], &q.w);
    [c(0), c(1), c(2)]
}

/// The product of the two denominators.
pub fn big_w(p: &BigP, q: &BigP) -> Option<BigInt> {
    match (&p.w, &q.w) {
        (None, None) => None,
        (Some(w), None) | (None, Some(w)) => Some(w.clone()),
        (Some(v), Some(_)) => Some(times(v, &q.w)),
    }
}

pub fn sgn(x: &BigInt) -> Ordering {
    use sagebrush_bigint::Sign;
    match x.sign() {
        Sign::Minus => Ordering::Less,
        Sign::NoSign => Ordering::Equal,
        Sign::Plus => Ordering::Greater,
    }
}

/// q'_k - p'_k and g (see `Big`).
#[inline]
fn near_diff(p: &BigP, q: &BigP, k: usize) -> (f64, f64) {
    (q.near[k] - p.near[k], q.near[k].abs() + p.near[k].abs() + TINY)
}

impl Kernel for Big {
    type P = BigP;
    type V = BigV;
    type N = BigN;
    fn cmp(p: &BigP, q: &BigP, i: usize) -> Ordering {
        // (rounding is nondecreasing: different values are in the order of the numbers)
        match p.near[i].partial_cmp(&q.near[i]) {
            Some(o) if o != Ordering::Equal => return o,
            _ => {}
        }
        if p.w.is_none() && q.w.is_none() {
            return p.x[i].cmp(&q.x[i]);
        }
        times(&p.x[i], &q.w).cmp(&times(&q.x[i], &p.w))
    }
    fn diff(p: &BigP, q: &BigP) -> BigV {
        BigV::new(big_diff(p, q))
    }
    fn add(p: &BigP, q: &BigP) -> BigP {
        let c = |i: usize| times(&p.x[i], &q.w) + times(&q.x[i], &p.w);
        BigP { x: [c(0), c(1), c(2)], w: big_w(p, q), near: UNKNOWN }
    }
    fn origin() -> BigP {
        BigP { x: [BigInt::from(0), BigInt::from(0), BigInt::from(0)], w: None, near: UNKNOWN }
    }
    fn vsign(v: &BigV, i: usize) -> Ordering {
        sgn(&v.x[i])
    }
    fn cross2(v: &BigV, w: &BigV, k: usize) -> Ordering {
        let (i, j) = ((k + 1) % 3, (k + 2) % 3);
        let (a, b) = (v.f[i] * w.f[j], v.f[j] * w.f[i]);
        sure(a - b, a.abs() + b.abs()).unwrap_or_else(|| {
            note(&v.x[i], &w.x[j]);
            note(&v.x[j], &w.x[i]);
            (&v.x[i] * &w.x[j]).cmp(&(&v.x[j] * &w.x[i]))
        })
    }
    fn cross(v: &BigV, w: &BigV) -> BigN {
        let p = |i: usize, j: usize| (v.f[i] * w.f[j], v.f[j] * w.f[i]);
        let p = [p(1, 2), p(2, 0), p(0, 1)];
        let (c, m) = (p.map(|(a, b)| a - b), p.map(|(a, b)| a.abs() + b.abs()));
        BigN { v: v.clone(), w: w.clone(), neg: false, c, m, exact: OnceCell::new() }
    }
    fn nneg(n: &BigN) -> BigN {
        BigN { neg: !n.neg, ..n.clone() }
    }
    fn nsign(n: &BigN, k: usize) -> Ordering {
        n.turn(sure(n.c[k], n.m[k]).unwrap_or_else(|| sgn(&n.exact()[k])))
    }
    fn ndot(n: &BigN, v: &BigV) -> Ordering {
        let s = n.c[0] * v.f[0] + n.c[1] * v.f[1] + n.c[2] * v.f[2];
        let m = n.m[0] * v.f[0].abs() + n.m[1] * v.f[1].abs() + n.m[2] * v.f[2].abs();
        n.turn(sure(s, m).unwrap_or_else(|| {
            let e = n.exact();
            (0..3).for_each(|k| note(&e[k], &v.x[k]));
            sgn(&(&e[0] * &v.x[0] + &e[1] * &v.x[1] + &e[2] * &v.x[2]))
        }))
    }
    fn above(n: &BigN, p: &BigP, q: &BigP) -> Ordering {
        let (mut s, mut m) = (0.0, 0.0);
        for k in 0..3 {
            let (d, g) = near_diff(p, q, k);
            s += n.c[k] * d;
            m += (n.m[k] + TINY) * g;
        }
        match sure(s, m) {
            Some(o) => n.turn(o),
            None => Big::ndot(n, &Big::diff(p, q)),
        }
    }
    fn turn(a: &BigP, b: &BigP, c: &BigP, k: usize) -> Ordering {
        let (i, j) = ((k + 1) % 3, (k + 2) % 3);
        let ((d0, g0), (d1, g1)) = (near_diff(a, b, i), near_diff(a, b, j));
        let ((e0, h0), (e1, h1)) = (near_diff(b, c, i), near_diff(b, c, j));
        sure(d0 * e1 - d1 * e0, g0 * h1 + g1 * h0).unwrap_or_else(|| Big::cross2(&Big::diff(a, b), &Big::diff(b, c), k))
    }
    fn nbig(n: &BigN) -> [BigInt; 3] {
        let e = n.exact().clone();
        if n.neg { e.map(|x| -x) } else { e }
    }
    fn pbig(p: &BigP) -> BigP {
        p.clone()
    }
    fn weight(p: &BigP) -> u32 {
        cost(p.x.iter().chain(&p.w).map(BigInt::bits).max().unwrap_or(0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `Small` against `Big` at the ends of the allowed range.
    #[test]
    fn small_agrees_with_big_at_the_limits() {
        let m = 1i64 << SMALL_BITS;
        // (sums of two points: twice the range)
        let vals = [-2 * m, -2 * m + 1, -m - 1, -m, -1, 0, 1, 2, m - 1, m, 2 * m - 1, 2 * m];
        let mut s = 7u64;
        let mut rnd = move || {
            s = s.wrapping_mul(5u64.pow(27)).wrapping_add(1);
            (s >> 33) as usize
        };
        let b = |v: &[i64; 3]| BigV::new([BigInt::from(v[0]), BigInt::from(v[1]), BigInt::from(v[2])]);
        let mut seen = [0usize; 3];
        for _ in 0..200_000 {
            let mut p = || {
                let mut v = [0i64; 3];
                for x in &mut v {
                    *x = vals[rnd() % vals.len()];
                }
                v
            };
            let (p0, p1, p2, p3) = (p(), p(), p(), p());
            let (u, v, w) = (Small::diff(&p0, &p1), Small::diff(&p0, &p2), Small::diff(&p0, &p3));
            let n = Small::cross(&u, &v);
            let nb = Big::cross(&b(&u), &b(&v));
            assert_eq!(Small::nbig(&n), Big::nbig(&nb));
            let d = Small::ndot(&n, &w);
            assert_eq!(d, Big::ndot(&nb, &b(&w)));
            assert_eq!(Small::ndot(&n, &u), Ordering::Equal);
            seen[(d as i8 + 1) as usize] += 1;
            for k in 0..3 {
                assert_eq!(Small::cross2(&u, &v, k), Big::cross2(&b(&u), &b(&v), k));
                assert_eq!(Small::cross2(&u, &v, k), Small::nsign(&n, k));
            }
        }
        assert!(seen.iter().all(|&c| c > 1000), "{seen:?}");
    }

    /// The filtered signs against plain exact ones, on vectors that are nearly or exactly dependent, from short
    /// to beyond the range of f64.
    #[test]
    fn filter() {
        let mut s = 9u64;
        let mut rnd = move || {
            s = s.wrapping_mul(5u64.pow(27)).wrapping_add(1);
            (s >> 20) as i64
        };
        let mut seen = [0usize; 3];
        let mut unsure = 0;
        for i in 0..60_000 {
            let sh = [0usize, 30, 60, 300, 1100][i % 5];
            let mut vec = |sh: usize| [0; 3].map(|_| (BigInt::from(rnd() - (1 << 43)) << sh) + BigInt::from(rnd() % 3 - 1));
            let (v, d) = (vec(sh), vec(0));
            // w = 3 v + small, z = v - 2 w + smaller or 0
            let w = [0, 1, 2].map(|k| &v[k] * 3 + &d[k]);
            let e = vec(0).map(|x| x >> (44 - (i / 5 % 4) * 14).min(63));
            let z = [0, 1, 2].map(|k| &v[k] - &w[k] * 2 + if i % 3 == 0 { BigInt::from(0) } else { e[k].clone() });
            let c = |i: usize, j: usize| &v[i] * &w[j] - &v[j] * &w[i];
            let n = [c(1, 2), c(2, 0), c(0, 1)];
            let dot = sgn(&(&n[0] * &z[0] + &n[1] * &z[1] + &n[2] * &z[2]));
            let (bv, bw, bz) = (BigV::new(v.clone()), BigV::new(w.clone()), BigV::new(z));
            let bn = Big::cross(&bv, &bw);
            assert_eq!(Big::ndot(&bn, &bz), dot);
            assert_eq!(Big::ndot(&Big::nneg(&bn), &bz), dot.reverse());
            unsure += bn.exact.get().is_some() as usize;
            seen[(dot as i8 + 1) as usize] += 1;
            for k in 0..3 {
                assert_eq!(Big::cross2(&bv, &bw, k), sgn(&n[k]));
                assert_eq!(Big::nsign(&Big::cross(&bv, &bw), k), sgn(&n[k]));
            }
            assert_eq!(Big::nbig(&bn), n);
        }
        assert!(seen.iter().all(|&c| c > 1000) && unsure > 1000, "{seen:?} {unsure}");
    }

    /// All entries of a vector are scaled by the same power of two, also when some have more than 512 bits and others not.
    #[test]
    fn one_scale() {
        let p = |k: usize| BigInt::from(1) << k;
        let f = |x: [BigInt; 3]| BigV::new(x).f;
        assert_eq!(f([p(500), p(520), -(p(530) + p(531))]), [2f64.powi(-32), 2f64.powi(-12), -0.75]);
        assert_eq!(f([p(511), p(512), p(513)]), [0.125, 0.25, 0.5]);
        assert_eq!(f([p(2000), -p(1001), p(1000)]), [0.5, -(2f64.powi(-1000)), 0.0]);
        assert_eq!(f([p(3), BigInt::from(-5), BigInt::from(0)]), [0.5, -0.3125, 0.0]);
        // the sign of a component with a short and a long entry in one vector: 5 2^511 - 2 2^512
        let (v, w) = (BigV::new([p(511), p(512), p(0)]), BigV::new([p(1), p(2) + p(0), p(0)]));
        assert_eq!(Big::cross2(&v, &w, 2), Ordering::Greater);
    }

    /// `above`, `turn` and `cmp` with rounded coordinates against the same without them: nearly degenerate points of all
    /// sizes, with and without denominators.
    #[test]
    fn near_filter() {
        use sagebrush_bigint::BigRational;
        let mut s = 5u64;
        let mut rnd = move || {
            s = s.wrapping_mul(5u64.pow(27)).wrapping_add(1);
            (s >> 20) as i64
        };
        let (mut seen, mut decided) = ([0usize; 3], 0);
        for i in 0..60_000 {
            // coordinates a t + b with small jumps, times 2^e, over w
            let e = [0i64, 40, -300, 900, -1040, 1010][i % 6];
            let line = [0; 3].map(|_| (rnd() % (1 << 30), rnd() % (1 << 30)));
            let mut pt = || {
                let (t, w) = (rnd() % 1000, 1 + 2 * (rnd() % 500));
                let j = (i / 6 % 3) as i64; // 0: exactly on the line
                let x = line.map(|(a, b)| BigInt::from((a * t + b) * w + rnd() % (1 + j)));
                let near = [0, 1, 2].map(|k| {
                    let (n, d) = (x[k].clone(), BigInt::from(w));
                    crate::input::nearest(&if e >= 0 { BigRational::new(n << e as usize, d) } else { BigRational::new(n, d << (-e) as usize) })
                });
                BigP { x, w: Some(BigInt::from(w)), near }
            };
            let p = [pt(), pt(), pt(), pt()];
            let q = p.clone().map(|p| BigP { near: UNKNOWN, ..p });
            let n = Big::cross(&Big::diff(&p[0], &p[1]), &Big::diff(&p[0], &p[2]));
            let o = Big::above(&n, &p[0], &p[3]);
            assert_eq!(o, Big::above(&n, &q[0], &q[3]));
            for k in 0..3 {
                let o = Big::turn(&p[0], &p[1], &p[2], k);
                assert_eq!(o, Big::turn(&q[0], &q[1], &q[2], k));
                assert_eq!(o, Big::cross2(&Big::diff(&p[0], &p[1]), &Big::diff(&p[1], &p[2]), k));
                assert_eq!(Big::cmp(&p[0], &p[1], k), Big::cmp(&q[0], &q[1], k));
                seen[(o as i8 + 1) as usize] += 1;
                let (i, j) = ((k + 1) % 3, (k + 2) % 3);
                let f = |k| (near_diff(&p[0], &p[1], k), near_diff(&p[1], &p[2], k));
                let (((d0, g0), (e0, h0)), ((d1, g1), (e1, h1))) = (f(i), f(j));
                decided += sure(d0 * e1 - d1 * e0, g0 * h1 + g1 * h0).is_some() as usize;
            }
        }
        assert!(seen.iter().all(|&c| c > 1000) && decided > 1000, "{seen:?} {decided}");
    }

    /// The assumption on the conversion to f64: relative error at most 2^-50.
    #[test]
    fn conversion() {
        let mut s = 3u64;
        for i in 0..20_000usize {
            let mut x = BigInt::from(1);
            for _ in 0..=i % 6 {
                s = s.wrapping_mul(5u64.pow(27)).wrapping_add(1);
                x = (x << 64) + BigInt::from(s);
            }
            x = x >> (i % 64);
            let f = x.0.to_f64().value();
            // f = m 2^k with an integer m, as f >= 2^53 or f = x
            let e = (f.to_bits() >> 52) as i64 - 1075;
            let m = BigInt::from((f.to_bits() & ((1 << 52) - 1)) | 1 << 52);
            let g = if e >= 0 { m << e as usize } else { m >> (-e) as usize };
            let d = &g - &x;
            let d = if sgn(&d) == Ordering::Less { -d } else { d };
            assert!((d << 50) <= x);
        }
        assert_eq!((BigInt::from(1) << 5000usize).0.to_f64().value(), f64::INFINITY);
    }
}
