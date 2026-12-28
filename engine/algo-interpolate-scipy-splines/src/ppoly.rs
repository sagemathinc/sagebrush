//! Piecewise polynomials: conversion from a spline, evaluation, and the points where they take a value.
//!
//! What is reported (a NaN after the start of a piece that is constantly y, jumps over y) follows PPoly.solve of SciPy 1.18.1,
//! scipy/interpolate/_ppoly.pyx (read; the root finding here is a different one, see SPEC.md). `PPoly::from_spline` is adapted
//! from _interpolate.py (BSD 3-clause, LICENSE-SCIPY.txt).

use std::ops::Range;
use crate::{cells, finite_result, increasing, zeros, BSpline, Cancel, Error, Meter};

/// On [x_i, x_{i+1}]: sum_j c[(k-j) * pieces * dim + i * dim + d] (s - x_i)^j for component d; highest power first.
#[derive(Clone, Debug)]
pub struct PPoly {
    c: Vec<f64>,
    x: Vec<f64>,
    k: usize,
    dim: usize,
}

const U: f64 = f64::EPSILON / 2.0;

/// The value of sum_j a_j u^j, |u| <= 1, and a bound for the rounding errors in it and in its coefficients, also where these are
/// too small for a full double.
fn value(a: &[f64], u: f64) -> (f64, f64) {
    let (mut v, mut m) = (0.0, 0.0);
    for &c in a.iter().rev() {
        v = v * u + c;
        m = m * u.abs() + c.abs();
    }
    (v, m * (4 * a.len()) as f64 * U + a.len() as f64 * f64::from_bits(1))
}

/// Polynomials whose coefficients are at most this have finite values and bounds for |u| <= 1.
const LARGE: f64 = f64::MAX / 16777216.0;

/// The derivative divided by the second number, which is 1 unless the coefficients would come near to overflowing.
fn slope(a: &[f64]) -> (Vec<f64>, f64) {
    let unit = if a.iter().any(|c| c.abs() > LARGE / 128.0) { 128.0 } else { 1.0 };
    (a.iter().enumerate().skip(1).map(|(j, c)| c / unit * j as f64).collect(), unit)
}

/// c * h^j, without a detour over numbers that are too large or too small.
fn times_power(c: f64, h: f64, j: usize) -> f64 {
    let power = (0..j).fold(1.0, |p, _| p * h);
    if c == 0.0 || (1e-250..1e250).contains(&power) {
        c * power
    } else {
        (0..j).fold(c, |c, _| c * h)
    }
}

/// The double in the middle between lo < hi when all doubles are counted in order.
fn halfway(lo: f64, hi: f64) -> f64 {
    let place = |v: f64| if v < 0.0 { -((-v).to_bits() as i64) } else { v.abs().to_bits() as i64 };
    let (a, b) = (place(lo) as i128, place(hi) as i128);
    let m = (a + b).div_euclid(2) as i64;
    if m < 0 { -f64::from_bits(m.unsigned_abs()) } else { f64::from_bits(m as u64) }
}

/// The zero between lo and hi of a function that is monotone there and has different signs there; d * unit is its derivative.
fn refine(a: &[f64], (d, unit): (&[f64], f64), mut lo: f64, mut hi: f64, rising: bool) -> f64 {
    let mut u = lo + (hi - lo) * 0.5;
    // After 100 steps the interval is halved in the order of the doubles: then at most 64 more are left, also for a zero near 1e-300.
    for step in 0..200 {
        let v = value(a, u).0;
        if v == 0.0 {
            return u;
        }
        if (v < 0.0) == rising {
            lo = u;
        } else {
            hi = u;
        }
        let newton = u - v / value(d, u).0 / unit;
        let next = if step >= 100 {
            halfway(lo, hi)
        } else if step % 3 < 2 && newton > lo && newton < hi {
            newton
        } else {
            lo + (hi - lo) * 0.5
        };
        if next == u || next == lo || next == hi {
            return next;
        }
        u = next;
    }
    u
}

/// The zeros in the open interval (lo, hi), in order; the values at the ends are given (only their signs count, a zero there is
/// not reported). A zero without a change of sign is found when the value at the extremum is below the rounding errors.
fn zeros_inside(a: &[f64], lo: f64, hi: f64, at_lo: f64, at_hi: f64) -> Vec<f64> {
    let trimmed = |a: &[f64]| a[..a.iter().rposition(|&c| c != 0.0).map_or(0, |i| i + 1)].to_vec();
    // the polynomial and its derivatives down to degree 1: each one's zeros part the one before into monotone pieces. A list, not
    // a recursion, whose depth would be the degree
    let mut chain = Vec::new();
    let mut next = trimmed(a);
    while next.len() >= 2 {
        let (d, unit) = slope(&next);
        let after = if next.len() > 2 { trimmed(&d) } else { Vec::new() };
        chain.push((next, d, unit));
        next = after;
    }
    let mut extrema: Vec<f64> = Vec::new();
    for level in (0..chain.len()).rev() {
        let (a, d, unit) = &chain[level];
        let (at_lo, at_hi) = if level == 0 { (at_lo, at_hi) } else { (value(a, lo).0, value(a, hi).0) };
        let mut out = Vec::new();
        let (mut p, mut vp) = (lo, at_lo);
        for i in 0..=extrema.len() {
            let (q, vq) = match extrema.get(i) {
                Some(&q) => {
                    let (v, bound) = value(a, q);
                    (q, if v.abs() <= bound { 0.0 } else { v })
                }
                None => (hi, at_hi),
            };
            if (vp < 0.0 && vq > 0.0) || (vp > 0.0 && vq < 0.0) {
                out.push(refine(a, (d, *unit), p, q, vq > 0.0));
            }
            if vq == 0.0 && i < extrema.len() {
                out.push(q);
            }
            (p, vp) = (q, vq);
        }
        extrema = out;
    }
    extrema
}

/// Where `solve` looks at piece i: from its left end (or minus infinity) to its right end (or infinity), in the variable
/// u = (x - x_i) / h.
struct Stretch {
    i: usize,
    h: f64,
    /// the u of its right end: 0 for a piece of length 0 whose polynomial goes on to the left, or that is one point
    end: f64,
    empty: bool,
    left: bool,
    right: bool,
}

impl PPoly {
    /// Breakpoints x (not decreasing, first < last), degree k, `dim` components, (k+1) * (x.len()-1) * dim coefficients.
    pub fn new(c: &[f64], x: &[f64], k: usize, dim: usize) -> Result<PPoly, Error> {
        if x.len() < 2 {
            return Err(Error::TooFew);
        }
        if dim == 0 || c.len() != cells(cells(k + 1, x.len() - 1)?, dim)? {
            return Err(Error::Length);
        }
        increasing(x, false)?;
        crate::finite_input(c)?;
        if x[0] == x[x.len() - 1] {
            return Err(Error::Bounds);
        }
        Ok(PPoly { c: c.to_vec(), x: x.to_vec(), k, dim })
    }

    /// The pieces between all neighbouring knots, also where knots coincide or lie outside the interval of the spline.
    pub fn from_spline(spline: &BSpline, cancel: Cancel) -> Result<PPoly, Error> {
        let mut meter = Meter::new(cancel)?;
        PPoly::some_pieces(spline, 0..spline.knots().len() - 1, &mut meter)
    }

    fn some_pieces(spline: &BSpline, range: Range<usize>, meter: &mut Meter) -> Result<PPoly, Error> {
        let (t, k, dim, pieces) = (spline.knots(), spline.degree(), spline.dim(), range.len());
        let mut c = zeros(cells(cells(k + 1, pieces)?, dim)?)?;
        for (at, i) in range.clone().enumerate() {
            meter.tick((k + 1) * (k + 1) * (k + 1))?;
            let (offset, rows) = spline.basis().basis_all(t[i], k, true)?;
            let offset = crate::spline::last_step(spline.basis(), t[i], offset);
            let mut factorial = 1.0;
            for (m, row) in rows.chunks_exact(k + 1).enumerate() {
                if m > 0 {
                    factorial *= m as f64;
                }
                let out = &mut c[((k - m) * pieces + at) * dim..][..dim];
                for (h, a) in row.iter().zip(spline.coefficients()[offset * dim..].chunks_exact(dim)) {
                    meter.tick(dim)?;
                    for (o, a) in out.iter_mut().zip(a) {
                        *o += h * a;
                    }
                }
                for o in out {
                    *o /= factorial;
                }
            }
        }
        finite_result(&c)?;
        Ok(PPoly { c, x: t[range.start..=range.end].to_vec(), k, dim })
    }

    pub fn coefficients(&self) -> &[f64] {
        &self.c
    }

    pub fn breakpoints(&self) -> &[f64] {
        &self.x
    }

    pub fn degree(&self) -> usize {
        self.k
    }

    pub fn dim(&self) -> usize {
        self.dim
    }

    fn pieces(&self) -> usize {
        self.x.len() - 1
    }

    /// The derivative of order `nu`, one row per point. Without `extrapolate`, NaN outside [x_0, x_last]. NaN also for a value too large for
    /// a double. Limits from the right at breakpoints.
    pub fn eval(&self, xs: &[f64], nu: usize, extrapolate: bool, cancel: Cancel) -> Result<Vec<f64>, Error> {
        let mut out = zeros(cells(xs.len(), self.dim)?)?;
        let mut meter = Meter::new(cancel)?;
        let pieces = self.pieces();
        for (&x, out) in xs.iter().zip(out.chunks_exact_mut(self.dim)) {
            meter.tick(self.dim)?;
            if x.is_nan() || (!extrapolate && (x < self.x[0] || x > self.x[pieces])) {
                out.fill(f64::NAN);
                continue;
            }
            let i = self.x.partition_point(|&v| v <= x).saturating_sub(1).min(pieces - 1);
            let s = x - self.x[i];
            for (d, o) in out.iter_mut().enumerate() {
                meter.tick((self.k + 1) * (nu.min(self.k) + 1))?;
                for j in (nu..=self.k).rev() {
                    let falling: f64 = (j - nu + 1..=j).map(|v| v as f64).product();
                    *o = *o * s + falling * self.c[((self.k - j) * pieces + i) * self.dim + d];
                }
            }
        }
        crate::no_infinities(&mut out);
        Ok(out)
    }

    /// `solve` for y = 0.
    pub fn roots(&self, jumps: bool, extrapolate: bool, cancel: Cancel) -> Result<Vec<Vec<f64>>, Error> {
        self.solve(0.0, jumps, extrapolate, cancel)
    }

    /// For each component the points where it is y, in order. A piece that is y everywhere gives its left end and a NaN. With
    /// `jumps`, also the breakpoints where the function jumps from one side of y to the other. With `extrapolate`, also the
    /// points outside where the first or last polynomial is y.
    pub fn solve(&self, y: f64, jumps: bool, extrapolate: bool, cancel: Cancel) -> Result<Vec<Vec<f64>>, Error> {
        self.solve_with(y, jumps, extrapolate, &[], &mut Meter::new(cancel)?)
    }

    /// `noise`: for each piece how large rounding errors made its values, if that is known.
    fn solve_with(&self, y: f64, jumps: bool, extrapolate: bool, noise: &[f64], meter: &mut Meter) -> Result<Vec<Vec<f64>>, Error> {
        crate::finite_input(&[y])?;
        let on = self.stretches(extrapolate);
        (0..self.dim).map(|d| self.solve_one(d, y, (jumps, extrapolate), &on, noise, meter)).collect()
    }

    /// The pieces that have a length, and those of length 0 at the two ends that say what the function is there: the last one from
    /// the last breakpoint on, the first one to the left of the first breakpoint, as in `eval`.
    fn stretches(&self, extrapolate: bool) -> Vec<Stretch> {
        let last = self.pieces() - 1;
        let long = |i: usize| self.x[i] < self.x[i + 1];
        let mut out: Vec<Stretch> = (0..=last)
            .filter(|&i| long(i))
            .map(|i| Stretch { i, h: self.x[i + 1] - self.x[i], end: 1.0, empty: false, left: extrapolate && i == 0, right: extrapolate && i == last })
            .collect();
        // (such a piece has no length of its own to measure in: it takes that of its neighbour)
        if let Some(h) = out.last().filter(|_| !long(last)).map(|s| s.h) {
            out.push(Stretch { i: last, h, end: if extrapolate { 1.0 } else { 0.0 }, empty: true, left: false, right: extrapolate });
        }
        if let Some(h) = out.first().filter(|_| extrapolate && !long(0)).map(|s| s.h) {
            out.insert(0, Stretch { i: 0, h, end: 0.0, empty: true, left: true, right: false });
        }
        out
    }

    /// Coefficients of piece i minus y in the variable (x - x_i) / h, lowest power first.
    fn scaled(&self, &Stretch { i, h, .. }: &Stretch, d: usize, y: f64) -> Result<Vec<f64>, Error> {
        finite_result(&[h])?;
        let mut a = Vec::with_capacity(self.k + 1);
        let mut lost = false;
        for j in 0..=self.k {
            let c = self.c[((self.k - j) * self.pieces() + i) * self.dim + d];
            let v = times_power(c, h, j);
            lost |= v.abs() < f64::MIN_POSITIVE && c.abs() >= f64::MIN_POSITIVE;
            a.push(v);
        }
        a[0] -= y;
        finite_result(&a)?;
        // a coefficient too small for a double matters only when all of them are small
        if lost && a.iter().all(|v| v.abs() < 1e-290) {
            return Err(Error::Overflow);
        }
        Ok(a)
    }

    fn solve_one(&self, d: usize, y: f64, (jumps, extrapolate): (bool, bool), on: &[Stretch], noise: &[f64], meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let mut out = Vec::new();
        let Some(first) = on.first() else { return Err(Error::Bounds) };
        // one unit for all pieces, so that sums of coefficients are finite
        let mut unit = 1.0;
        for s in on {
            meter.tick(self.k + 1)?;
            if self.scaled(s, d, y)?.iter().any(|v| v.abs() > LARGE) {
                unit = 1.0 / 16777216.0;
            }
        }
        let piece = |s: &Stretch| -> Result<Vec<f64>, Error> { Ok(self.scaled(s, d, y)?.iter().map(|v| v * unit).collect()) };
        let mut a = piece(first)?;
        // set if the value at the left end of the piece is only rounding, but not 0, and no zero was found close to it on the left
        let mut touches: Option<f64> = None;
        // set if one was found so close that the values from there on are only rounding: up to this
        let mut found: Option<f64> = None;
        for (n, s) in on.iter().enumerate() {
            meter.tick((self.k + 1).pow(3) * 32)?;
            let (small, near) = (touches.take(), found.take());
            let (x, h) = (self.x[s.i], s.h);
            let noise = noise.get(s.i).map_or(0.0, |v| v * unit);
            // (at u = 0 the value is the difference c - y itself: no other coefficient adds a rounding error)
            let start = a[0];
            // Two zeros are one if they are some rounding units apart and the polynomial is 0 up to rounding between them, not for
            // the distance alone: where the sites are large and the pieces short, many zeros lie as near as that.
            let same = |p: f64, q: f64, e: f64| ((q - p) * h).abs() <= 8.0 * U * h.max((x + q * h).abs()) && flat(&a, p, q, e);
            let next = match on.get(n + 1) {
                Some(s) => Some(piece(s)?),
                None => None,
            };
            if a.iter().all(|&c| c == 0.0) {
                push(&mut out, x);
                if !s.empty {
                    out.push(f64::NAN);
                }
            } else {
                let (mut end, bound) = value(&a, s.end);
                let mut error = bound;
                let mut at_right = false;
                match &next {
                    // continuous up to rounding: both pieces use the same value
                    Some(b) if (end - b[0]).abs() <= 256.0 * bound => {
                        error = bound + (end - b[0]).abs();
                        end = b[0];
                        // both pieces must get away from this value, or it is no more special than its neighbours
                        let moves = |a: &[f64]| a[1..].iter().any(|v| v.abs() > error);
                        if end != 0.0 && end.abs() <= error && moves(&a) && moves(b) {
                            touches = Some(error);
                        }
                    }
                    Some(b) => {
                        if end.abs() <= bound {
                            end = 0.0;
                        }
                        at_right = end == 0.0 || (jumps && ((end < 0.0 && b[0] > 0.0) || (end > 0.0 && b[0] < 0.0)));
                    }
                    None => {
                        if end.abs() <= bound {
                            end = 0.0;
                            at_right = true;
                        }
                    }
                }
                if s.left {
                    let (v, bound) = value(&a, -1.0);
                    let v = if v.abs() <= bound { 0.0 } else { v };
                    let mut far = beyond(&a, -1.0);
                    let mut inner = zeros_inside(&a, -1.0, 0.0, v, if s.end == 0.0 { end } else { start });
                    if v == 0.0 {
                        while far.last().is_some_and(|&u| same(u, -1.0, 0.0)) {
                            far.pop();
                        }
                        let again = inner.iter().take_while(|&&u| same(-1.0, u, 0.0)).count();
                        inner.drain(..again);
                        far.push(-1.0);
                    }
                    for u in far.into_iter().chain(inner) {
                        push(&mut out, x + u * h);
                    }
                }
                let mut inside = if s.end == 0.0 { Vec::new() } else { zeros_inside(&a, 0.0, 1.0, start, end) };
                // The zero of the piece before at its right end, or the one at the left end of this piece, found again
                if let Some(e) = near.or((start == 0.0).then_some(noise)) {
                    let again = inside.iter().take_while(|&&u| same(0.0, u, e)).count();
                    inside.drain(..again);
                }
                // a zero as near to the left end as 1e-15 and a rounding unit of the piece, where y is c up to rounding: that end
                if n == 0 && !extrapolate && start != 0.0 && start.abs() <= 4.0 * U * unit * y.abs() {
                    if let Some(u) = inside.first_mut().filter(|u| **u * h <= 8.0 * U * h.min(1.0)) {
                        *u = 0.0;
                    }
                }
                if s.end == 1.0 || !s.left {
                    if start == 0.0 {
                        push(&mut out, x);
                    }
                    // A zero without change of sign at a breakpoint. If the values from it to the next zero found are all that
                    // small, it is that one.
                    if small.is_some_and(|e| inside.first().is_none_or(|&u| !flat(&a, 0.0, u, e))) {
                        push(&mut out, x);
                    }
                }
                // Zeros so near the right end that the values between are only rounding: the breakpoint is that zero
                if end == 0.0 && s.end == 1.0 {
                    while inside.last().is_some_and(|&u| same(u, 1.0, error.max(noise))) {
                        inside.pop();
                    }
                }
                let last = inside.last().copied().or((start == 0.0 && s.end == 1.0).then_some(0.0));
                if end != 0.0 {
                    touches = touches.filter(|&e| last.is_none_or(|u| !flat(&a, u, s.end, e)));
                    let e = error.max(noise);
                    found = last.filter(|&u| same(u, s.end, e)).map(|_| e);
                }
                for u in inside {
                    push(&mut out, x + u * h);
                }
                if at_right {
                    push(&mut out, if s.empty { x + s.end * h } else { self.x[s.i + 1] });
                }
                if s.right {
                    let mut far = beyond(&a, 1.0);
                    if end == 0.0 {
                        let again = far.iter().take_while(|&&u| same(1.0, u, 0.0)).count();
                        far.drain(..again);
                    }
                    for u in far {
                        push(&mut out, x + u * h);
                    }
                }
            }
            if let Some(b) = next {
                a = b;
            }
        }
        Ok(out)
    }
}

/// Whether the polynomial is 0 up to rounding (its own, or `error` if that is more) between two zeros: then these can be one.
fn flat(a: &[f64], from: f64, to: f64, error: f64) -> bool {
    let middle = 0.5 * from + 0.5 * to;
    // (further out the value may have no double, and is none of rounding)
    middle.abs() <= 2.0 && {
        let (v, bound) = value(a, middle);
        v.abs() <= bound.max(error)
    }
}

/// Adds a point. (Two zeros whose places round to one double are one point, as in SciPy.)
fn push(out: &mut Vec<f64>, r: f64) {
    if r.is_finite() && out.last() != Some(&r) {
        out.push(r);
    }
}

/// The zeros u with u < -1 (side = -1) or u > 1 (side = 1), in order, as `zeros_inside` gives them: the zeros of the reversed polynomial in 1/u.
fn beyond(a: &[f64], side: f64) -> Vec<f64> {
    let degree = a.iter().rposition(|&c| c != 0.0).unwrap_or(0);
    let b: Vec<f64> = a[..=degree].iter().rev().copied().collect();
    let (at_one, bound) = value(&b, side);
    let at_one = if at_one.abs() <= bound { 0.0 } else { at_one };
    let inside = if side < 0.0 { zeros_inside(&b, -1.0, 0.0, at_one, b[0]) } else { zeros_inside(&b, 0.0, 1.0, b[0], at_one) };
    inside.iter().rev().map(|v| 1.0 / v).collect()
}

impl BSpline {
    /// The points of the interval where a spline of degree 3 with one component is 0, in order: SciPy's sproot. A piece that is 0
    /// everywhere adds nothing.
    pub fn sproot(&self, cancel: Cancel) -> Result<Vec<f64>, Error> {
        if self.degree() != 3 {
            return Err(Error::Degree);
        }
        if self.dim() != 1 {
            return Err(Error::Length);
        }
        let (n, t, c) = (self.count(), self.knots(), self.coefficients());
        let mut meter = Meter::new(cancel)?;
        // Only the pieces of the interval itself, and only where the coefficients don't all have the same sign: the basis
        // functions are not negative and their sum is 1.
        let open = |i: usize| {
            let c = &c[i - 3..=i];
            !(c.iter().all(|&v| v > 0.0) || c.iter().all(|&v| v < 0.0))
        };
        let mut out: Vec<f64> = Vec::new();
        let start = self.interval().0;
        let mut i = 3;
        while i < n {
            meter.tick(4)?;
            if !open(i) {
                i += 1;
                continue;
            }
            let from = i;
            while i < n && open(i) {
                i += 1;
            }
            // (a piece of length 0 here says nothing: its neighbours go on through that knot)
            let Some(to) = (from..i).rev().find(|&j| t[j] < t[j + 1]) else { continue };
            // A piece that is 0 everywhere is reported as its left end and a NaN. That end is a zero of the piece before, unless
            // there is none or it is 0 everywhere too: then no other zero lies between the two NaNs.
            let (mut since, mut first) = (0, true);
            // (the coefficients of the pieces have rounding errors of the size of the spline's)
            let noise: Vec<f64> = (from..=to).map(|i| c[i - 3..=i].iter().fold(0.0, |m: f64, v| m.max(v.abs())) * 16.0 * U).collect();
            for r in PPoly::some_pieces(self, from..to + 1, &mut meter)?.solve_with(0.0, false, false, &noise, &mut meter)?.concat() {
                if r.is_nan() {
                    if since == 1 && (!first || out.last() == Some(&start)) {
                        out.pop();
                    }
                    (since, first) = (0, false);
                } else {
                    // (only the same double is the same zero: between two stretches the spline isn't 0)
                    push(&mut out, r);
                    since += 1;
                }
            }
        }
        Ok(out)
    }
}
