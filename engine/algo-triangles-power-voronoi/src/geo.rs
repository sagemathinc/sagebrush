//! The points (sites, then window vertices) as f64 with error bounds and as exact integers, and the exact signs of the
//! determinants every decision is made of.

use crate::num::{sgn_big, Ball, I256, U};
use crate::poll::{units, Poll};
use crate::Error;
use sagebrush_bigint::BigInt;
use std::cell::Cell;
use std::cmp::Ordering;

pub(crate) enum Ints {
    /// |x|, |y| < 2^60, |w| < 2^120
    Small { x: Vec<i64>, y: Vec<i64>, w: Vec<i128> },
    Big { x: Vec<BigInt>, y: Vec<BigInt>, w: Vec<BigInt> },
}

pub(crate) struct Geo {
    /// approximations of the exact integers times 2^scale (weights: times 2^(2 scale))
    pub x: Vec<f64>,
    pub y: Vec<f64>,
    pub w: Vec<f64>,
    /// the approximations are exact
    pub exact: bool,
    pub ints: Ints,
    /// how often the f64 test did not decide (statistics)
    pub fallbacks: Cell<u64>,
    /// units of work (`Poll`) of the exact signs since the last question, and those of one such sign
    pub work: Cell<u64>,
    pub sign_units: u64,
}

pub(crate) const NONE: u32 = u32::MAX;

/// The half-plane a X + b Y <= c in the coordinates X = 2 (x - p_i), for a fixed site i: the points at least as near (in
/// power) to i as to the site p, or, with q, the points left of the directed line from point p to point q.
/// The entries are approximations; ma, mb, mc bound the terms they were summed from.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Row {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    ma: f64,
    mb: f64,
    mc: f64,
    pub p: u32,
    pub q: u32,
}

struct RowS {
    a: i128,
    b: i128,
    c: i128,
}

pub(crate) struct RowB {
    pub a: BigInt,
    pub b: BigInt,
    pub c: BigInt,
}

/// Absolute error allowed for underflow in a sum of two products.
const TINY: f64 = 1e-290;
/// The same where a sum with underflow is multiplied again, for rows with c up to HUGE (SPEC.md, section 5.5).
const TINY3: f64 = 1e-180;
const HUGE: f64 = 1e90;

#[inline]
fn sg(x: f64) -> i32 {
    (x > 0.0) as i32 - (x < 0.0) as i32
}

#[inline]
fn si(x: i128) -> i32 {
    x.signum() as i32
}

fn pick<T: Clone>(v: &mut [T], order: &[u32]) {
    let w: Vec<T> = order.iter().map(|&i| v[i as usize].clone()).collect();
    for (a, b) in v.iter_mut().zip(w) {
        *a = b;
    }
}

impl Geo {
    pub(crate) fn new(x: Vec<f64>, y: Vec<f64>, w: Vec<f64>, exact: bool, ints: Ints) -> Geo {
        let sign_units = match &ints {
            Ints::Small { .. } => 1,
            Ints::Big { x, y, w } => {
                let c = x.iter().chain(y).map(|v| v.bits()).max().unwrap_or(0);
                units(c.max(w.iter().map(|v| v.bits()).max().unwrap_or(0) / 2))
            }
        };
        Geo { x, y, w, exact, ints, fallbacks: Cell::new(0), work: Cell::new(0), sign_units }
    }

    /// Renumber the first n points so that near points are near in memory: sort by x, cut into runs of about 4 sqrt(n)
    /// points, sort each run by y.  Returns the old numbers in the new order.  (No result depends on it.)
    pub(crate) fn renumber(&mut self, n: usize, poll: &mut Poll) -> Result<Vec<u32>, Error> {
        let mut order: Vec<u32> = (0..n as u32).collect();
        let by = |v: &[f64], i: u32, j: u32| v[i as usize].total_cmp(&v[j as usize]).then(i.cmp(&j));
        order.sort_unstable_by(|&i, &j| by(&self.x, i, j));
        poll.spend(n as u64)?;
        for run in order.chunks_mut(4 * n.isqrt() + 1) {
            poll.spend(run.len() as u64)?;
            run.sort_unstable_by(|&i, &j| by(&self.y, i, j));
        }
        for v in [&mut self.x, &mut self.y, &mut self.w] {
            pick(v, &order);
            poll.spend(n as u64)?;
        }
        match &mut self.ints {
            Ints::Small { x, y, w } => {
                pick(x, &order);
                pick(y, &order);
                poll.spend(n as u64)?;
                pick(w, &order);
            }
            Ints::Big { x, y, w } => {
                for v in [x, y, w] {
                    pick(v, &order);
                    poll.spend(n as u64)?;
                }
            }
        }
        Ok(order)
    }

    #[inline]
    fn miss(&self) {
        self.fallbacks.set(self.fallbacks.get() + 1);
        self.work.set(self.work.get() + self.sign_units);
    }

    #[inline]
    fn cmp(&self, f: &[f64], i: usize, j: usize, is_x: bool) -> Ordering {
        if self.exact {
            return f[i].partial_cmp(&f[j]).unwrap_or(Ordering::Equal);
        }
        match (&self.ints, is_x) {
            (Ints::Small { x, .. }, true) => x[i].cmp(&x[j]),
            (Ints::Small { y, .. }, false) => y[i].cmp(&y[j]),
            (Ints::Big { x, .. }, true) => x[i].cmp(&x[j]),
            (Ints::Big { y, .. }, false) => y[i].cmp(&y[j]),
        }
    }

    #[inline]
    pub(crate) fn cmp_x(&self, i: usize, j: usize) -> Ordering {
        self.cmp(&self.x, i, j, true)
    }

    #[inline]
    pub(crate) fn cmp_y(&self, i: usize, j: usize) -> Ordering {
        self.cmp(&self.y, i, j, false)
    }

    pub(crate) fn cmp_w(&self, i: usize, j: usize) -> Ordering {
        match &self.ints {
            Ints::Small { w, .. } => w[i].cmp(&w[j]),
            Ints::Big { w, .. } => w[i].cmp(&w[j]),
        }
    }

    /// The sign of the turn a, b, c (1: counterclockwise).
    #[inline]
    pub(crate) fn orient(&self, a: usize, b: usize, c: usize) -> i32 {
        let (x, y) = (&self.x, &self.y);
        let l = (x[b] - x[a]) * (y[c] - y[a]);
        let r = (y[b] - y[a]) * (x[c] - x[a]);
        let d = l - r;
        let e = if self.exact {
            4.0 * U * (l.abs() + r.abs())
        } else {
            16.0 * U
                * ((x[b].abs() + x[a].abs()) * (y[c].abs() + y[a].abs()) + (y[b].abs() + y[a].abs()) * (x[c].abs() + x[a].abs()))
        } + TINY;
        if d > e {
            return 1;
        }
        if d < -e {
            return -1;
        }
        self.miss();
        match &self.ints {
            Ints::Small { x, y, .. } => {
                let f = |v: &[i64], i: usize, j: usize| v[i] as i128 - v[j] as i128;
                si(f(x, b, a) * f(y, c, a) - f(y, b, a) * f(x, c, a))
            }
            Ints::Big { x, y, .. } => {
                sgn_big(&((&x[b] - &x[a]) * (&y[c] - &y[a]) - (&y[b] - &y[a]) * (&x[c] - &x[a])))
            }
        }
    }

    /// The half-plane of site i against site j.
    #[inline]
    pub(crate) fn row(&self, i: usize, j: usize) -> Row {
        let (a, b) = (self.x[j] - self.x[i], self.y[j] - self.y[i]);
        let dw = self.w[i] - self.w[j];
        let s = a * a + b * b;
        let (ma, mb, mw) = if self.exact {
            (a.abs(), b.abs(), dw.abs())
        } else {
            (self.x[j].abs() + self.x[i].abs(), self.y[j].abs() + self.y[i].abs(), self.w[i].abs() + self.w[j].abs())
        };
        Row { a, b, c: s + dw, ma, mb, mc: ma * ma + mb * mb + mw, p: j as u32, q: NONE }
    }

    /// The half-plane left of the line from point p to point q, seen from site i.
    #[inline]
    pub(crate) fn side(&self, i: usize, p: usize, q: usize) -> Row {
        let (x, y) = (&self.x, &self.y);
        let (a, b) = (y[q] - y[p], x[p] - x[q]);
        let (u, v) = (x[p] - x[i], y[p] - y[i]);
        let (ma, mb, mu, mv) = if self.exact {
            (a.abs(), b.abs(), u.abs(), v.abs())
        } else {
            (y[q].abs() + y[p].abs(), x[q].abs() + x[p].abs(), x[p].abs() + x[i].abs(), y[p].abs() + y[i].abs())
        };
        Row { a, b, c: 2.0 * (a * u + b * v), ma, mb, mc: 2.0 * (ma * mu + mb * mv), p: p as u32, q: q as u32 }
    }

    fn row_small(x: &[i64], y: &[i64], w: &[i128], i: usize, r: &Row) -> RowS {
        let f = |v: &[i64], i: usize, j: usize| v[i] as i128 - v[j] as i128;
        let p = r.p as usize;
        if r.q == NONE {
            let (a, b) = (f(x, p, i), f(y, p, i));
            RowS { a, b, c: a * a + b * b + w[i] - w[p] }
        } else {
            let q = r.q as usize;
            let (a, b) = (f(y, q, p), f(x, p, q));
            RowS { a, b, c: 2 * (a * f(x, p, i) + b * f(y, p, i)) }
        }
    }

    fn row_of(x: &[BigInt], y: &[BigInt], w: &[BigInt], i: usize, r: &Row) -> RowB {
        let p = r.p as usize;
        if r.q == NONE {
            let (a, b) = (&x[p] - &x[i], &y[p] - &y[i]);
            let c = &a * &a + &b * &b + &w[i] - &w[p];
            RowB { a, b, c }
        } else {
            let q = r.q as usize;
            let (a, b) = (&y[q] - &y[p], &x[p] - &x[q]);
            let c = (&a * (&x[p] - &x[i]) + &b * (&y[p] - &y[i])) << 1usize;
            RowB { a, b, c }
        }
    }

    /// The exact entries as big integers.
    pub(crate) fn row_big(&self, i: usize, r: &Row) -> RowB {
        match &self.ints {
            Ints::Small { x, y, w } => {
                let s = Self::row_small(x, y, w, i, r);
                RowB { a: BigInt::from(s.a), b: BigInt::from(s.b), c: BigInt::from(s.c) }
            }
            Ints::Big { x, y, w } => Self::row_of(x, y, w, i, r),
        }
    }

    pub(crate) fn xy_big(&self, i: usize) -> (BigInt, BigInt) {
        match &self.ints {
            Ints::Small { x, y, .. } => (BigInt::from(x[i]), BigInt::from(y[i])),
            Ints::Big { x, y, .. } => (x[i].clone(), y[i].clone()),
        }
    }

    /// Signs of a and b.
    #[inline]
    pub(crate) fn normal_signs(&self, i: usize, r: &Row) -> (i32, i32) {
        if self.exact {
            return (sg(r.a), sg(r.b));
        }
        let p = r.p as usize;
        let s = |o: Ordering| o as i32;
        if r.q == NONE {
            (s(self.cmp_x(p, i)), s(self.cmp_y(p, i)))
        } else {
            let q = r.q as usize;
            (s(self.cmp_y(q, p)), s(self.cmp_x(p, q)))
        }
    }

    /// The sign of a1 b2 - a2 b1.
    #[inline]
    pub(crate) fn cross(&self, i: usize, r: &Row, s: &Row) -> i32 {
        let d = r.a * s.b - s.a * r.b;
        let e = 16.0 * U * (r.ma * s.mb + s.ma * r.mb) + TINY;
        if d > e {
            return 1;
        }
        if d < -e {
            return -1;
        }
        self.miss();
        match &self.ints {
            Ints::Small { x, y, w } => {
                let (r, s) = (Self::row_small(x, y, w, i, r), Self::row_small(x, y, w, i, s));
                si(r.a * s.b - s.a * r.b)
            }
            Ints::Big { x, y, w } => {
                let (r, s) = (Self::row_of(x, y, w, i, r), Self::row_of(x, y, w, i, s));
                sgn_big(&(&r.a * &s.b - &s.a * &r.b))
            }
        }
    }

    /// The sign of k1 c2 - k2 c1, k the entry a (or b).
    pub(crate) fn minor_c(&self, i: usize, r: &Row, s: &Row, use_a: bool) -> i32 {
        let (k1, k2, m1, m2) = if use_a { (r.a, s.a, r.ma, s.ma) } else { (r.b, s.b, r.mb, s.mb) };
        let d = k1 * s.c - k2 * r.c;
        let e = 40.0 * U * (m1 * s.mc + m2 * r.mc) + TINY3;
        let e = if r.mc.max(s.mc) > HUGE { f64::INFINITY } else { e };
        if d > e {
            return 1;
        }
        if d < -e {
            return -1;
        }
        self.miss();
        match &self.ints {
            Ints::Small { x, y, w } => {
                let (r, s) = (Self::row_small(x, y, w, i, r), Self::row_small(x, y, w, i, s));
                let (k1, k2) = if use_a { (r.a, s.a) } else { (r.b, s.b) };
                I256::mul(k1, s.c).add(I256::mul(-k2, r.c)).sign()
            }
            Ints::Big { x, y, w } => {
                let (r, s) = (Self::row_of(x, y, w, i, r), Self::row_of(x, y, w, i, s));
                let (k1, k2) = if use_a { (&r.a, &s.a) } else { (&r.b, &s.b) };
                sgn_big(&(k1 * &s.c - k2 * &r.c))
            }
        }
    }

    /// The f64 determinant of three rows and its error bound.
    #[inline]
    fn det_f(&self, r: &Row, s: &Row, t: &Row) -> (f64, f64) {
        let (st1, st2) = (s.a * t.b, t.a * s.b);
        let (tr1, tr2) = (t.a * r.b, r.a * t.b);
        let (rs1, rs2) = (r.a * s.b, s.a * r.b);
        let d = r.c * (st1 - st2) + s.c * (tr1 - tr2) + t.c * (rs1 - rs2);
        let e = if self.exact {
            16.0 * U
                * (r.mc * (st1.abs() + st2.abs()) + s.mc * (tr1.abs() + tr2.abs()) + t.mc * (rs1.abs() + rs2.abs()))
        } else {
            40.0 * U
                * (r.mc * (s.ma * t.mb + t.ma * s.mb) + s.mc * (t.ma * r.mb + r.ma * t.mb) + t.mc * (r.ma * s.mb + s.ma * r.mb))
        } + TINY3;
        (d, if r.mc.max(s.mc).max(t.mc) > HUGE { f64::INFINITY } else { e })
    }

    /// The determinant of the three rows of sites itself: with an error of at most `few` where double-words give that.
    pub(crate) fn det_value(&self, i: usize, r: &Row, s: &Row, t: &Row, few: f64) -> f64 {
        let (d, e) = self.det_f(r, s, t);
        if e <= few || !self.exact {
            return d;
        }
        let [r, s, t] = [r, s, t].map(|r| self.row_ball(i, r));
        let part = |r: &[Ball; 3], s: &[Ball; 3], t: &[Ball; 3]| r[2].mul(s[0].mul(t[1]).sub(t[0].mul(s[1])));
        part(&r, &s, &t).add(part(&s, &t, &r)).add(part(&t, &r, &s)).h
    }

    /// Is the determinant of the three rows certainly positive (f64 only)?
    #[inline]
    pub(crate) fn det_surely_positive(&self, r: &Row, s: &Row, t: &Row) -> bool {
        let (d, e) = self.det_f(r, s, t);
        d > e
    }

    /// The sign of the determinant of the three rows (a, b, c).
    /// For three sites in counterclockwise order: is i strictly inside their orthogonal circle (1) or outside (-1)?
    /// For cross(r, s) > 0: is the common point of the lines r and s strictly inside the half-plane t (1) or strictly
    /// outside (-1)?
    #[inline]
    pub(crate) fn det(&self, i: usize, r: &Row, s: &Row, t: &Row) -> i32 {
        let (d, e) = self.det_f(r, s, t);
        if d > e {
            return 1;
        }
        if d < -e {
            return -1;
        }
        self.miss();
        match &self.ints {
            Ints::Small { x, y, w } => {
                let f = |r| Self::row_small(x, y, w, i, r);
                let (r, s, t) = (f(r), f(s), f(t));
                I256::ZERO
                    .add(I256::mul(r.c, s.a * t.b - t.a * s.b))
                    .add(I256::mul(s.c, t.a * r.b - r.a * t.b))
                    .add(I256::mul(t.c, r.a * s.b - s.a * r.b))
                    .sign()
            }
            Ints::Big { x, y, w } => {
                let f = |r| Self::row_of(x, y, w, i, r);
                let (r, s, t) = (f(r), f(s), f(t));
                let d = &r.c * (&s.a * &t.b - &t.a * &s.b)
                    + &s.c * (&t.a * &r.b - &r.a * &t.b)
                    + &t.c * (&r.a * &s.b - &s.a * &r.b);
                sgn_big(&d)
            }
        }
    }

    /// For collinear points u, v, q (u != v): is the lifted q strictly below the line through the lifted u and v?
    pub(crate) fn below_line(&self, u: usize, v: usize, q: usize) -> bool {
        let (r, s) = (self.row(u, v), self.row(u, q));
        let (sa, sb) = self.normal_signs(u, &r);
        if sa != 0 {
            self.minor_c(u, &r, &s, true) * sa < 0
        } else {
            self.minor_c(u, &r, &s, false) * sb < 0
        }
    }

    /// The row as double-word numbers; only for exact approximations.
    pub(crate) fn row_ball(&self, i: usize, r: &Row) -> [Ball; 3] {
        let (x, y, w) = (&self.x, &self.y, &self.w);
        let p = r.p as usize;
        if r.q == NONE {
            let (a, b) = (Ball::diff(x[p], x[i]), Ball::diff(y[p], y[i]));
            let c = a.mul(a).add(b.mul(b)).add(Ball::diff(w[i], w[p]));
            [a, b, c]
        } else {
            let q = r.q as usize;
            let (a, b) = (Ball::diff(y[q], y[p]), Ball::diff(x[p], x[q]));
            let c = a.mul(Ball::diff(x[p], x[i])).add(b.mul(Ball::diff(y[p], y[i]))).scale(2.0);
            [a, b, c]
        }
    }
}
