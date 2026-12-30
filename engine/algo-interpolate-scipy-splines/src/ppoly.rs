//! Piecewise polynomials: conversion from a spline, evaluation, and the points where they take a value.
//!
//! What is reported (a NaN after the start of a piece that is constantly y, jumps over y) follows PPoly.solve of SciPy 1.18.1,
//! scipy/interpolate/_ppoly.pyx (read; the root finding here is a different one, see SPEC.md). `PPoly::from_spline` is adapted
//! from _interpolate.py (BSD 3-clause, LICENSE-SCIPY.txt).

use std::ops::Range;
use crate::fixed::Fixed;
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

/// A polynomial in some arithmetic, for |u| <= 1.
trait Form: Sized {
    /// The number of its coefficients.
    fn len(&self) -> usize;
    /// What a value costs, in operations with doubles for each coefficient.
    fn work(&self) -> usize;
    /// A value and a bound for its error.
    fn at(&self, u: f64) -> (f64, f64);
    /// No value is larger, up to a factor of the degree.
    fn size(&self) -> f64;
    /// The derivative divided by the second number, without coefficients that are 0 at its high end.
    fn slope(&self) -> Result<(Self, f64), Error>;
}

impl Form for Vec<f64> {
    fn len(&self) -> usize {
        self.len()
    }
    fn work(&self) -> usize {
        1
    }
    fn at(&self, u: f64) -> (f64, f64) {
        value(self, u)
    }
    fn size(&self) -> f64 {
        self.iter().fold(0.0, |m, c| m.max(c.abs()))
    }
    fn slope(&self) -> Result<(Vec<f64>, f64), Error> {
        // (1, or a power of 2 above the degree where the coefficients would come near to overflowing: then none of them grows)
        let most = self.len().next_power_of_two() as f64;
        let unit = if self.iter().any(|c| c.abs() > LARGE / most) { most } else { 1.0 };
        let mut d = room(self.len())?;
        d.extend(self.iter().enumerate().skip(1).map(|(j, c)| c / unit * j as f64));
        d.truncate(used(&d));
        Ok((d, unit))
    }
}

impl Form for Fixed {
    fn len(&self) -> usize {
        self.len()
    }
    fn work(&self) -> usize {
        4 + 2 * self.words()
    }
    fn at(&self, u: f64) -> (f64, f64) {
        self.value(u)
    }
    fn size(&self) -> f64 {
        self.size()
    }
    fn slope(&self) -> Result<(Fixed, f64), Error> {
        self.derivative()
    }
}

/// How many coefficients there are up to the last that isn't 0.
fn used(a: &[f64]) -> usize {
    a.iter().rposition(|&c| c != 0.0).map_or(0, |i| i + 1)
}

/// An empty list with room for n numbers.
fn room<T>(n: usize) -> Result<Vec<T>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::TooLarge)?;
    Ok(v)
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
fn refine<F: Form>(a: &F, (d, unit): (&F, f64), mut lo: f64, mut hi: f64, rising: bool, meter: &mut Meter) -> Result<f64, Error> {
    let mut u = lo + (hi - lo) * 0.5;
    // After 100 steps the interval is halved in the order of the doubles: then at most 64 more are left, also for a zero near 1e-300.
    for step in 0..200 {
        meter.tick(2 * a.len() * a.work())?;
        let v = a.at(u).0;
        if v == 0.0 {
            return Ok(u);
        }
        if (v < 0.0) == rising {
            lo = u;
        } else {
            hi = u;
        }
        let newton = u - v / d.at(u).0 / unit;
        let next = if step >= 100 {
            halfway(lo, hi)
        } else if step % 3 < 2 && newton > lo && newton < hi {
            newton
        } else {
            lo + (hi - lo) * 0.5
        };
        if next == u || next == lo || next == hi {
            return Ok(next);
        }
        u = next;
    }
    Ok(u)
}

/// Values that are below the rounding errors so far on both sides of an extremum can hide two zeros that aren't one.
const APART: f64 = 1.0 / 1024.0;

/// Whether the value v at u is no more than what the rounding of the place u can change, `bound` being its error: then it is 0 as
/// far as a place in doubles can tell. (`refine` ends at a double beside the zero, 2 U |u| from it at most. At a zero of any
/// multiplicity 8 U |u| further on the value changes by more than it is.)
fn zero_nearby<F: Form>(a: &F, u: f64, (lo, hi): (f64, f64), (v, bound): (f64, f64), meter: &mut Meter) -> Result<bool, Error> {
    let by = 8.0 * U * u.abs();
    for near in [u - by, u + by] {
        if near >= lo && near <= hi {
            meter.tick(a.len() * a.work())?;
            let (other, error) = a.at(near);
            if v.abs() <= (other - v).abs() + error + 2.0 * bound {
                return Ok(true);
            }
        }
    }
    Ok(false)
}

/// The zeros in the open interval (lo, hi), in order; the values at the ends are given (only their signs count, a zero there is
/// not reported). A zero without a change of sign is found when the value at the extremum is below the rounding errors, or at most
/// `touch` and either alone in that or no more than the rounding of the place makes it. None: the errors are so large that a zero
/// can have been missed (SPEC.md, section 6). `longer`: there are longer numbers to ask. `own`:
/// the value at the end where |u| = 1 isn't shared with another piece, whose rounding would count there too.
fn attempt<F: Form>(p: F, (lo, hi, at_lo, at_hi): (f64, f64, f64, f64), (touch, longer, own): (&dyn Fn(f64) -> f64, bool, bool), meter: &mut Meter) -> Result<Option<Vec<f64>>, Error> {
    // the polynomial and its derivatives: each one's zeros part the one before into monotone pieces. A list, not a recursion,
    // whose depth would be the degree
    let mut chain = vec![(p, 1.0)];
    while let Some((last, unit)) = chain.last_mut().filter(|(last, _)| last.len() >= 2) {
        meter.tick(last.len() * last.work())?;
        let (d, by) = last.slope()?;
        *unit = by;
        chain.push((d, 1.0));
    }
    let mut extrema: Vec<f64> = Vec::new();
    for level in (0..chain.len() - 1).rev() {
        let ((a, unit), (d, _)) = (&chain[level], &chain[level + 1]);
        let look = |u: f64, meter: &mut Meter| meter.tick(a.len() * a.work()).map(|()| a.at(u));
        // (what is lost of the one before: less than 2^-900 of its size counts as nothing, or x^1000 would have no zero at 0)
        let least = if level > 0 { chain[level - 1].0.size() * 2f64.powi(-900) } else { 0.0 };
        // Whether the values are above the rounding errors a little to the left and right of u: for the polynomial itself, APART
        // away; for a derivative, so near that the one before it can't change by more than its own errors in between.
        let narrow = |u: f64, bound: f64, meter: &mut Meter| -> Result<bool, Error> {
            let by = if level == 0 { APART } else { (chain[level - 1].0.at(u).1.max(least) / (bound * chain[level - 1].1) * 0.5).max(8.0 * U) };
            for v in [u - by, u + by] {
                if v > lo && v < hi {
                    let (v, bound) = look(v, meter)?;
                    // (also if one of them is NaN)
                    if !(v.abs() > bound) {
                        return Ok(false);
                    }
                }
            }
            Ok(true)
        };
        // whether numbers with more words are still too short to say that the polynomial's value is at most `touch` (0 with doubles)
        let coarse = |u: f64, bound: f64| level == 0 && touch(u) > 0.0 && bound > touch(u);
        // (place, value, whether that is more than `touch`)
        let mut cuts: Vec<(f64, f64, bool)> = room(extrema.len() + 2)?;
        // the last place where the value was below its rounding errors
        let mut unclear: Option<f64> = None;
        let last = extrema.len() + 1;
        for (i, &u) in [lo].iter().chain(&extrema).chain(&[hi]).enumerate() {
            let (v, bound) = look(u, meter)?;
            let v = if level > 0 || (i > 0 && i < last) { v } else if i == 0 { at_lo } else { at_hi };
            if !(v.abs() > bound) {
                // (two such places near each other can be one zero, whose place is as uncertain: it would come out twice)
                let alone = (i > 0 && i < last) || (own && u != 0.0);
                let twice = level == 0 && longer && alone && unclear.replace(u).is_some_and(|before| u - before < 2.0 * APART && u - before > 8.0 * U);
                if twice || coarse(u, bound) || !narrow(u, bound, meter)? {
                    return Ok(None);
                }
                cuts.push((u, if i > 0 && i < last { 0.0 } else { v }, false));
            } else {
                cuts.push((u, v, level > 0 || v.abs() > touch(u)));
            }
        }
        if level == 0 {
            for i in 1..last {
                let (u, v, clear) = cuts[i];
                if clear || v == 0.0 {
                    continue;
                }
                if cuts[i - 1].2 && cuts[i + 1].2 {
                    let far = |u: f64, meter: &mut Meter| -> Result<bool, Error> { Ok(u <= lo || u >= hi || look(u, meter)?.0.abs() > touch(u)) };
                    if far(u - APART, meter)? && far(u + APART, meter)? {
                        cuts[i].1 = 0.0;
                        continue;
                    }
                }
                let at = look(u, meter)?;
                if zero_nearby(a, u, (lo, hi), at, meter)? {
                    cuts[i].1 = 0.0;
                }
            }
        }
        let mut out = Vec::new();
        for (i, w) in cuts.windows(2).enumerate() {
            let ((p, vp, _), (q, vq, _)) = (w[0], w[1]);
            if (vp < 0.0 && vq > 0.0) || (vp > 0.0 && vq < 0.0) {
                let u = refine(a, (d, *unit), p, q, vq > 0.0, meter)?;
                let bound = look(u, meter)?.1;
                if coarse(u, bound) || (level > 0 && !narrow(u, bound, meter)?) {
                    return Ok(None);
                }
                out.push(u);
            }
            if vq == 0.0 && i + 1 < last {
                out.push(q);
            }
        }
        extrema = out;
    }
    Ok(Some(extrema))
}

/// One piece: its coefficients in doubles, and with more words.
struct Local<'a> {
    a: &'a [f64],
    fixed: &'a dyn Fn(usize) -> Result<Fixed, Error>,
}

impl Local<'_> {
    const WORDS: [usize; 5] = [2, 4, 8, 16, 32];

    fn doubles(&self, on: (f64, f64, f64, f64), own: bool, meter: &mut Meter) -> Result<Option<Vec<f64>>, Error> {
        let mut a = room(self.a.len())?;
        a.extend_from_slice(&self.a[..used(self.a)]);
        attempt(a, on, (&|_| 0.0, true, own), meter)
    }

    /// `attempt` with doubles, and where these can't tell, with longer and longer numbers.
    fn zeros_inside(&self, (lo, at_lo): (f64, f64), (hi, at_hi): (f64, f64), own: bool, meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let on = (lo, hi, at_lo, at_hi);
        if let Some(r) = self.doubles(on, own, meter)? {
            return Ok(r);
        }
        // (what half a unit in the last place of each coefficient changes)
        let touch = |u: f64| self.a.iter().rev().fold(0.0, |m, c| m * u.abs() + c.abs()) * U;
        for words in Self::WORDS {
            if let Some(r) = attempt((self.fixed)(words)?, on, (&touch, words < 32, own), meter)? {
                return Ok(r);
            }
        }
        Err(Error::Cancellation)
    }

    /// The value at u = 1 or -1 and the bound for its rounding errors: those of doubles, unless these can't tell the zeros from
    /// there to 0. And whether there can be a zero so near that place that a double can't tell them apart, although the value is
    /// above the bound: `solve` counts it when the search inside found none.
    fn end(&self, u: f64, meter: &mut Meter) -> Result<(f64, f64, bool), Error> {
        meter.tick(self.a.len())?;
        let (mut v, mut bound) = value(self.a, u);
        let on = if u < 0.0 { (u, 0.0, v, self.a[0]) } else { (0.0, u, self.a[0], v) };
        if v.abs() > bound || self.doubles(on, false, meter)?.is_some() {
            return Ok((v, bound, false));
        }
        for words in Self::WORDS {
            meter.tick(self.a.len() * words)?;
            let a = (self.fixed)(words)?;
            (v, bound) = a.value(u);
            if v.abs() > bound {
                let near = zero_nearby(&a, u, (-1.0, 1.0), (v, bound), meter)?;
                return Ok((v, bound, near));
            }
        }
        Ok((v, bound, false))
    }

    /// The zeros u with u < -1 (side = -1) or u > 1 (side = 1), in order, as `zeros_inside` gives them: the zeros of the reversed
    /// polynomial in 1/u.
    fn beyond(&self, side: f64, meter: &mut Meter) -> Result<Vec<f64>, Error> {
        let len = used(self.a).max(1);
        let b: Vec<f64> = self.a[..len].iter().rev().copied().collect();
        let fixed = |words| Ok((self.fixed)(words)?.reversed(len));
        let reversed = Local { a: &b, fixed: &fixed };
        let (at_one, bound, _) = reversed.end(side, meter)?;
        let at_one = if at_one.abs() <= bound { 0.0 } else { at_one };
        let inside = if side < 0.0 { reversed.zeros_inside((-1.0, at_one), (0.0, b[0]), true, meter)? } else { reversed.zeros_inside((0.0, b[0]), (1.0, at_one), true, meter)? };
        Ok(inside.iter().rev().map(|v| 1.0 / v).collect())
    }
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
            meter.tick(self.k + 1)?;
            let (small, near) = (touches.take(), found.take());
            let (x, h) = (self.x[s.i], s.h);
            let noise = noise.get(s.i).map_or(0.0, |v| v * unit);
            // (at u = 0 the value is the difference c - y itself: no other coefficient adds a rounding error)
            let start = a[0];
            // Two zeros are one if they are some rounding units apart and the polynomial is 0 up to rounding between them, not for
            // the distance alone: where the sites are large and the pieces short, many zeros lie as near as that.
            let same = |p: f64, q: f64, e: f64| ((q - p) * h).abs() <= 8.0 * U * h.max((x + q * h).abs()) && flat(&a, p, q, e);
            // Whether one of these two zeros is the one that lies at u = 1 or -1 as far as doubles can tell
            let found_at = |end: f64, before: Option<&f64>, after: Option<&f64>| {
                before.into_iter().chain(after).any(|&u| (u - end).abs() < APART && flat(&a, u, end, 0.0))
            };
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
                // (`unit` times the coefficients from which `a` was made; it is 1, or a power of 2)
                let powers: Vec<f64> = (0..=self.k).map(|j| self.c[((self.k - j) * self.pieces() + s.i) * self.dim + d] * unit).collect();
                let fixed = |words| Fixed::new(&powers[..used(&powers).max(1)], h, y * unit, words);
                let local = Local { a: &a, fixed: &fixed };
                let whole = value(&a, s.end).1;
                // (where the next piece goes on from the same value, a zero there is found with that one)
                let own = next.as_ref().is_none_or(|b| (value(&a, s.end).0 - b[0]).abs() > 256.0 * whole);
                let (mut end, bound, beside) = if s.end == 0.0 { (value(&a, 0.0).0, whole, false) } else { local.end(1.0, meter)? };
                let mut error = bound;
                let mut at_right = false;
                match &next {
                    // continuous up to rounding: both pieces use the same value
                    Some(b) if (end - b[0]).abs() <= 256.0 * whole => {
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
                    let (v, bound, beside) = local.end(-1.0, meter)?;
                    let v = if v.abs() <= bound { 0.0 } else { v };
                    let mut far = local.beyond(-1.0, meter)?;
                    let mut inner = local.zeros_inside((-1.0, v), (0.0, if s.end == 0.0 { end } else { start }), true, meter)?;
                    if v == 0.0 {
                        while far.last().is_some_and(|&u| same(u, -1.0, 0.0)) {
                            far.pop();
                        }
                        let again = inner.iter().take_while(|&&u| same(-1.0, u, 0.0)).count();
                        inner.drain(..again);
                        far.push(-1.0);
                    } else if far.last().zip(inner.first()).is_some_and(|(&p, &q)| same(p, q, 0.0)) {
                        // (found from both sides)
                        far.pop();
                    } else if beside && !found_at(-1.0, far.last(), inner.first()) {
                        far.push(-1.0);
                    }
                    for u in far.into_iter().chain(inner) {
                        push(&mut out, x + u * h);
                    }
                }
                let mut inside = if s.end == 0.0 { Vec::new() } else { local.zeros_inside((0.0, start), (1.0, end), own, meter)? };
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
                let mut far = if s.right { local.beyond(1.0, meter)? } else { Vec::new() };
                // A zero that lies at the right end as far as doubles can tell, and that wasn't found beside it
                if beside && own && end != 0.0 && !found_at(1.0, inside.last(), far.first()) {
                    end = 0.0;
                    at_right = true;
                }
                // (found from both sides)
                if end != 0.0 && inside.last().zip(far.first()).is_some_and(|(&p, &q)| same(p, q, 0.0)) {
                    far.remove(0);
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
                if end == 0.0 {
                    let again = far.iter().take_while(|&&u| same(1.0, u, 0.0)).count();
                    far.drain(..again);
                }
                for u in far {
                    push(&mut out, x + u * h);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_answer_where_no_length_is_enough() {
        // the Taylor polynomial of sin(40u), which is negative at 1, and a number of 64 bits whatever length is asked for
        let mut term = 1.0;
        let a: Vec<f64> = (0..100)
            .map(|j| {
                term *= if j > 0 { 40.0 / f64::from(j) } else { 1.0 };
                [0.0, term, 0.0, -term][j as usize % 4]
            })
            .collect();
        let mut asked = Vec::new();
        for enough in [false, true] {
            let lengths = std::cell::RefCell::new(Vec::new());
            let fixed = |words| {
                lengths.borrow_mut().push(words);
                Fixed::new(&a, 1.0, 0.0, if enough { words } else { 1 })
            };
            let mut never = || false;
            let r = Local { a: &a, fixed: &fixed }.zeros_inside((0.0, 0.0), (1.0, -1.0), true, &mut Meter::new(&mut never).unwrap());
            asked.push((r.map(|r| r.len()), lengths.into_inner().len()));
        }
        assert_eq!(asked[0], (Err(Error::Cancellation), Local::WORDS.len()));
        assert!(asked[1].0 == Ok(13) && asked[1].1 < 5, "{asked:?}");
    }
}
