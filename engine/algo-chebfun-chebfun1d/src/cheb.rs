//! Piecewise Chebyshev series and their calculus (SPEC.md 3).

use crate::construct::{build, check_interval, hscale, least_half_width, map_t, map_x, Options, Outcome};
use crate::dct::{cheb_point, coeffs_to_values, values_to_coeffs};
use crate::eval::{clenshaw, clenshaw_bound, clenshaw_many};
use crate::roots::{complex_roots, series_roots};
use crate::scalar::{pow2_scale, Scalar, C64};
use crate::{poll, Cancel, Error, MAX_COEFFS};

/// p(x) = sum c_k T_k((2x-a-b)/(b-a)) on [a, b]; c_0 is not halved.
#[derive(Clone, Debug, PartialEq)]
pub struct Piece<S> {
    pub(crate) a: f64,
    pub(crate) b: f64,
    pub(crate) c: Vec<S>,
    pub(crate) tol: f64,
    /// Estimate, not proved, of how far p can be from what it stands for, absolute. Only used at breakpoints, to tell
    /// a jump of f from one that the approximation made.
    pub(crate) err: f64,
}

impl<S: Scalar> Piece<S> {
    /// A piece as `interval`, `coeffs`, `tol` and `err` gave it.
    pub fn from_parts(a: f64, b: f64, c: Vec<S>, tol: f64, err: f64) -> Self {
        Piece { a, b, c, tol, err }
    }
    /// The estimate of its error (SPEC.md 3.1, breakpoints).
    pub fn err(&self) -> f64 {
        self.err
    }
    pub fn interval(&self) -> (f64, f64) {
        (self.a, self.b)
    }
    pub fn coeffs(&self) -> &[S] {
        &self.c
    }
    /// Tolerance relative to the largest value on the piece.
    pub fn tol(&self) -> f64 {
        self.tol
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Cheb<S> {
    /// at least one, adjacent, ascending
    pub(crate) pieces: Vec<Piece<S>>,
}

/// A largest or smallest value and where it is taken.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Extremum {
    pub x: f64,
    pub value: f64,
}

fn abs_sum<S: Scalar>(c: &[S]) -> f64 {
    c.iter().map(|z| z.abs()).sum()
}

pub(crate) fn largest<S: Scalar>(c: &[S]) -> f64 {
    c.iter().fold(0.0, |m, z| m.max(z.re().abs()).max(z.im().abs()))
}

/// Drop trailing coefficients whose absolute sum is at most `thr`.
fn trim<S: Scalar>(c: &mut Vec<S>, thr: f64) {
    let mut sum = 0.0;
    while c.len() > 1 {
        sum += c[c.len() - 1].abs();
        if !(sum <= thr) {
            break;
        }
        c.pop();
    }
}

fn finite<S: Scalar>(c: Vec<S>) -> Result<Vec<S>, Error> {
    if c.iter().all(|z| z.finite()) {
        Ok(c)
    } else {
        Err(Error::Overflow)
    }
}

/// z s t for s, t > 0, where only the result has to be in range. If one factor is above 1 and the other below, their
/// product is in range; otherwise the partial results are monotone.
fn rescale<S: Scalar>(z: S, s: f64, t: f64) -> S {
    if (s > 1.0) != (t > 1.0) {
        z.scale(s * t)
    } else {
        z.scale(s).scale(t)
    }
}

/// The series on [t0, t1], a part of [-1, 1], as a series of the same degree.
fn restrict<S: Scalar>(c: &[S], t0: f64, t1: f64, cancel: Cancel) -> Result<Vec<S>, Error> {
    if (t0 <= -1.0 && t1 >= 1.0) || c.len() == 1 {
        return Ok(c.to_vec());
    }
    let n = (c.len() - 1).next_power_of_two();
    let t: Vec<f64> = (0..=n).map(|j| map_x(t0, t1, cheb_point(j, n))).collect();
    let mut r = values_to_coeffs(&clenshaw_many(c, &t, cancel)?, cancel)?;
    r.truncate(c.len());
    finite(r)
}

fn product<S: Scalar>(p: &[S], q: &[S], cancel: Cancel) -> Result<Vec<S>, Error> {
    let deg = p.len() + q.len() - 2;
    if deg >= MAX_COEFFS {
        return Err(Error::TooLarge);
    }
    poll(cancel)?;
    let (sp, sq) = (pow2_scale(largest(p)), pow2_scale(largest(q)));
    let p: Vec<S> = p.iter().map(|z| z.scale(sp)).collect();
    let q: Vec<S> = q.iter().map(|z| z.scale(sq)).collect();
    let mut r = if p.len().min(q.len()) <= 16 {
        crate::steps(p.len() * q.len());
        // T_i T_j = (T_{i+j} + T_{|i-j|})/2
        let mut r = vec![S::default(); deg + 1];
        for (i, &x) in p.iter().enumerate() {
            for (j, &y) in q.iter().enumerate() {
                let z = x.mul(y).scale(0.5);
                r[i + j] = r[i + j].add(z);
                r[i.abs_diff(j)] = r[i.abs_diff(j)].add(z);
            }
        }
        r
    } else {
        let n = deg.next_power_of_two();
        let (u, v) = (coeffs_to_values(&p, n, cancel)?, coeffs_to_values(&q, n, cancel)?);
        let w: Vec<S> = u.iter().zip(&v).map(|(x, y)| x.mul(*y)).collect();
        poll(cancel)?;
        let mut r = values_to_coeffs(&w, cancel)?;
        r.truncate(deg + 1);
        r
    };
    trim(&mut r, f64::EPSILON * abs_sum(&p) * abs_sum(&q));
    finite(r.iter().map(|z| rescale(*z, 1.0 / sp, 1.0 / sq)).collect())
}

/// Integral of the series over [-1, 1].
fn integral_t<S: Scalar>(c: &[S]) -> S {
    let mut s = S::default();
    for (k, z) in c.iter().enumerate().step_by(2).rev() {
        let k = k as f64;
        s = s.add(z.scale(2.0 / (1.0 - k * k)));
    }
    s
}

/// Antiderivative in t with value 0 at -1, times h.
fn antiderivative_t<S: Scalar>(c: &[S], h: f64) -> Vec<S> {
    let n = c.len();
    let at = |k: usize| c.get(k).copied().unwrap_or_default();
    let mut r = vec![S::default(); n + 1];
    let mut c0 = S::default();
    for k in (1..=n).rev() {
        let left = if k == 1 { at(0) } else { at(k - 1).scale(0.5) };
        r[k] = left.sub(at(k + 1).scale(0.5)).scale(1.0 / k as f64).scale(h);
        c0 = if k % 2 == 1 { c0.add(r[k]) } else { c0.sub(r[k]) };
    }
    r[0] = c0;
    r
}

pub(crate) fn derivative_t<S: Scalar>(c: &[S]) -> Vec<S> {
    let n = c.len() - 1;
    if n == 0 {
        return vec![S::default()];
    }
    let mut d = vec![S::default(); n + 2];
    for k in (1..=n).rev() {
        d[k - 1] = d[k + 1].add(c[k].scale(2.0 * k as f64));
    }
    d.truncate(n);
    d[0] = d[0].scale(0.5);
    d
}

fn half_width<S>(p: &Piece<S>) -> f64 {
    p.b / 2.0 - p.a / 2.0
}

/// Ends, both series, tolerance, both error estimates.
type Cell<S> = (f64, f64, Vec<S>, Vec<S>, f64, (f64, f64));

impl<S: Scalar> Cheb<S> {
    /// One piece from given coefficients (not empty, finite). `tol` of the piece is 2^-52.
    pub fn from_coeffs(a: f64, b: f64, c: Vec<S>) -> Result<Self, Error> {
        check_interval(a, b)?;
        if c.is_empty() {
            return Err(Error::Empty);
        }
        if c.len() > MAX_COEFFS {
            return Err(Error::TooLarge);
        }
        let err = f64::EPSILON * largest(&c);
        Ok(Cheb { pieces: vec![Piece { a, b, c: finite(c)?, tol: f64::EPSILON, err }] })
    }

    /// The series that was taken apart into these pieces.
    pub fn from_pieces(pieces: Vec<Piece<S>>) -> Result<Self, Error> {
        if pieces.is_empty() || pieces.iter().any(|p| p.c.is_empty()) {
            return Err(Error::Empty);
        }
        if pieces.iter().any(|p| !(p.a.is_finite() && p.b.is_finite() && p.a < p.b)) || pieces.windows(2).any(|w| w[0].b != w[1].a) {
            return Err(Error::BadBreakpoints);
        }
        if pieces.iter().any(|p| !(p.tol > 0.0 && p.err >= 0.0) || p.c.iter().any(|z| !z.finite())) {
            return Err(Error::Overflow);
        }
        Ok(Cheb { pieces })
    }

    pub fn pieces(&self) -> &[Piece<S>] {
        &self.pieces
    }

    pub fn domain(&self) -> (f64, f64) {
        match (self.pieces.first(), self.pieces.last()) {
            (Some(p), Some(q)) => (p.a, q.b),
            _ => (0.0, 0.0),
        }
    }

    /// Interior breakpoints.
    pub fn breakpoints(&self) -> Vec<f64> {
        self.pieces.iter().skip(1).map(|p| p.a).collect()
    }

    /// Number of coefficients in all pieces.
    pub fn len(&self) -> usize {
        self.pieces.iter().map(|p| p.c.len()).sum()
    }

    pub fn is_empty(&self) -> bool {
        self.pieces.is_empty()
    }

    /// Half the width of the domain.
    fn half(&self) -> f64 {
        let (a, b) = self.domain();
        b / 2.0 - a / 2.0
    }

    fn index(&self, x: f64) -> Result<usize, Error> {
        let (a, b) = self.domain();
        if !(x >= a && x <= b) {
            return Err(Error::OutsideDomain);
        }
        Ok(self.pieces.partition_point(|p| p.a <= x).saturating_sub(1))
    }

    pub fn eval(&self, x: f64) -> Result<S, Error> {
        let p = &self.pieces[self.index(x)?];
        let v = clenshaw(&p.c, map_t(p.a, p.b, x));
        if v.finite() {
            Ok(v)
        } else {
            Err(Error::Overflow)
        }
    }

    /// Values at many points, in any order.
    pub fn eval_many(&self, x: &[f64], cancel: Cancel) -> Result<Vec<S>, Error> {
        let mut groups: Vec<Vec<usize>> = vec![Vec::new(); self.pieces.len()];
        for (i, &x) in x.iter().enumerate() {
            if i % (1 << 18) == (1 << 18) - 1 {
                poll(cancel)?;
            }
            groups[self.index(x)?].push(i);
        }
        let mut out = vec![S::default(); x.len()];
        for (p, g) in self.pieces.iter().zip(&groups) {
            let t: Vec<f64> = g.iter().map(|&i| map_t(p.a, p.b, x[i])).collect();
            for (&i, y) in g.iter().zip(clenshaw_many(&p.c, &t, cancel)?) {
                out[i] = y;
            }
        }
        finite(out)
    }

    /// `f` gives the new coefficients and by how much an error can grow.
    fn map(&self, f: impl Fn(&Piece<S>) -> (Vec<S>, f64)) -> Result<Self, Error> {
        let pieces = self
            .pieces
            .iter()
            .map(|p| {
                let (c, grow) = f(p);
                Ok(Piece { a: p.a, b: p.b, c: finite(c)?, tol: p.tol, err: (p.err * grow).min(f64::MAX) })
            })
            .collect::<Result<_, Error>>()?;
        Ok(Cheb { pieces })
    }

    pub fn scale(&self, s: S) -> Result<Self, Error> {
        self.map(|p| (p.c.iter().map(|z| z.mul(s)).collect(), s.abs()))
    }

    /// Both operands on the union of the breakpoints.
    fn aligned(&self, o: &Self, cancel: Cancel) -> Result<Vec<Cell<S>>, Error> {
        let (a, b) = self.domain();
        if o.domain() != (a, b) {
            return Err(Error::DomainMismatch);
        }
        let mut e = self.breakpoints();
        e.extend(o.breakpoints());
        e.sort_by(f64::total_cmp);
        // breakpoints that rounding has moved apart count as one
        let apart = |x: f64, y: f64| (y / 2.0 - x / 2.0) >= (hscale(x, y) * 2f64.powi(-41)).max(least_half_width(a, b));
        let mut ends = vec![a];
        for x in e {
            if apart(ends[ends.len() - 1], x) && apart(x, b) {
                ends.push(x);
            }
        }
        ends.push(b);
        let mut out = Vec::with_capacity(ends.len());
        for w in ends.windows(2) {
            poll(cancel)?;
            let mid = w[0] + (w[1] / 2.0 - w[0] / 2.0);
            let (p, q) = (&self.pieces[self.index(mid)?], &o.pieces[o.index(mid)?]);
            let cut = |p: &Piece<S>| restrict(&p.c, map_t(p.a, p.b, w[0]), map_t(p.a, p.b, w[1]), cancel);
            out.push((w[0], w[1], cut(p)?, cut(q)?, p.tol.max(q.tol), (p.err, q.err)));
        }
        Ok(out)
    }

    fn sum(&self, o: &Self, minus: bool, cancel: Cancel) -> Result<Self, Error> {
        let mut pieces = Vec::new();
        for (a, b, p, q, tol, (ep, eq)) in self.aligned(o, cancel)? {
            let n = p.len().max(q.len());
            let at = |c: &[S], k: usize| c.get(k).copied().unwrap_or_default();
            let mut c: Vec<S> = (0..n)
                .map(|k| if minus { at(&p, k).sub(at(&q, k)) } else { at(&p, k).add(at(&q, k)) })
                .collect();
            trim(&mut c, f64::EPSILON * (abs_sum(&p) + abs_sum(&q)).min(f64::MAX));
            pieces.push(Piece { a, b, c: finite(c)?, tol, err: (ep + eq).min(f64::MAX) });
        }
        Ok(Cheb { pieces })
    }

    pub fn add(&self, o: &Self, cancel: Cancel) -> Result<Self, Error> {
        self.sum(o, false, cancel)
    }

    pub fn sub(&self, o: &Self, cancel: Cancel) -> Result<Self, Error> {
        self.sum(o, true, cancel)
    }

    pub fn mul(&self, o: &Self, cancel: Cancel) -> Result<Self, Error> {
        let mut pieces = Vec::new();
        for (a, b, p, q, tol, (ep, eq)) in self.aligned(o, cancel)? {
            let err = (ep * abs_sum(&q) + eq * abs_sum(&p)).min(f64::MAX);
            pieces.push(Piece { a, b, c: product(&p, &q, cancel)?, tol, err });
        }
        Ok(Cheb { pieces })
    }

    /// Approximate h(p(x)); the breakpoints of p are added to those in `opts`, and `max_pieces` is raised to fit them.
    pub fn compose<T: Scalar>(
        &self,
        h: &mut dyn FnMut(&[S], &mut [T]),
        opts: &Options,
        cancel: Cancel,
    ) -> Result<Outcome<T>, Error> {
        let (a, b) = self.domain();
        // of two that are too close the one of p stays, since p may jump there
        let close = |x: f64, y: f64| (x / 2.0 - y / 2.0).abs() < (hscale(x, y) * 2f64.powi(-41)).max(least_half_width(a, b));
        let mut e = self.breakpoints();
        let own = e.len();
        let mut more = opts.breakpoints.clone();
        more.sort_by(f64::total_cmp);
        for x in more {
            // both parts ascend, so only the neighbours count
            let k = e[..own].partition_point(|y| *y < x);
            let near = [k.checked_sub(1), (k < own).then_some(k), (e.len() > own).then(|| e.len() - 1)];
            if !near.into_iter().flatten().any(|i| close(x, e[i])) {
                e.push(x);
            }
        }
        e.sort_by(f64::total_cmp);
        let max_pieces = opts.max_pieces.max(e.len() + 1);
        let opts = Options { breakpoints: e, max_pieces, ..opts.clone() };
        let mut failed = None;
        let r = build(
            &mut |x: &[f64], y: &mut [T]| match self.eval_many(x, cancel) {
                Ok(v) => h(&v, y),
                Err(e) => {
                    failed = Some(e);
                    y.fill(T::from_parts(f64::NAN, 0.0));
                }
            },
            a,
            b,
            &opts,
            cancel,
        );
        match failed {
            Some(e) => Err(e),
            None => r,
        }
    }

    pub fn integral(&self) -> Result<S, Error> {
        let (q, s) = self.normalised();
        let h = self.half();
        let sum = q.pieces.iter().fold(S::default(), |s, p| s.add(integral_t(&p.c).scale(half_width(p) / h)));
        let r = rescale(sum, h, 1.0 / s);
        if r.finite() {
            Ok(r)
        } else {
            Err(Error::Overflow)
        }
    }

    /// Continuous antiderivative that is 0 at the left end.
    pub fn antiderivative(&self) -> Result<Self, Error> {
        let (mut start, mut err) = (S::default(), 0.0);
        let mut pieces = Vec::with_capacity(self.pieces.len());
        for p in &self.pieces {
            let mut c = antiderivative_t(&p.c, half_width(p));
            c[0] = c[0].add(start);
            start = c.iter().rev().fold(S::default(), |s, z| s.add(*z));
            err += p.err * half_width(p) * 2.0 + f64::EPSILON * largest(&c);
            pieces.push(Piece { a: p.a, b: p.b, c: finite(c)?, tol: p.tol, err: err.min(f64::MAX) });
        }
        Ok(Cheb { pieces })
    }

    /// Piecewise derivative; jumps give nothing.
    pub fn derivative(&self) -> Result<Self, Error> {
        self.map(|p| {
            let s = pow2_scale(largest(&p.c));
            let c: Vec<S> = p.c.iter().map(|z| z.scale(s)).collect();
            let d = derivative_t(&c).into_iter().map(|z| rescale(z, 1.0 / half_width(p), 1.0 / s)).collect();
            // Markov's inequality
            (d, (c.len() as f64).powi(2) / half_width(p))
        })
    }

    /// Scaled by a power of two so that the largest coefficient is near 1, and that power.
    pub(crate) fn normalised(&self) -> (Self, f64) {
        let m = self.pieces.iter().fold(0.0f64, |m, p| m.max(largest(&p.c)));
        let s = pow2_scale(m);
        let f = |p: &Piece<S>| Piece { c: p.c.iter().map(|z| z.scale(s)).collect(), err: p.err * s, ..*p };
        (Cheb { pieces: self.pieces.iter().map(f).collect() }, s)
    }

    /// (integral of |p|^2)^(1/2)
    pub fn norm2(&self, cancel: Cancel) -> Result<f64, Error> {
        let (q, s) = self.normalised();
        let mut sum = 0.0;
        // the width is split off as a square root so that it can't overflow
        let h = self.half();
        for p in &q.pieces {
            let bar: Vec<S> = p.c.iter().map(|z| S::from_parts(z.re(), -z.im())).collect();
            sum += integral_t(&product(&p.c, &bar, cancel)?).re().max(0.0) * (half_width(p) / h);
        }
        in_range(sum.sqrt() * h.sqrt() / s)
    }
}

fn in_range(x: f64) -> Result<f64, Error> {
    if x.is_finite() {
        Ok(x)
    } else {
        Err(Error::Overflow)
    }
}

/// Points t of one piece where a largest or smallest value can be: critical points, ends, Chebyshev points.
fn extremal_points(c: &[f64], cancel: Cancel) -> Result<Vec<f64>, Error> {
    let mut t = vec![-1.0, 1.0];
    if c.len() > 1 {
        let d = derivative_t(c);
        for r in series_roots(&finite(d)?, 2.0 * f64::EPSILON, 1.0, false, cancel)? {
            t.push(r.t);
            if !r.certified {
                t.extend([r.lo, r.hi]);
            }
        }
        let n = (c.len() - 1).max(16).next_power_of_two();
        let v = coeffs_to_values(c, n, cancel)?;
        let best = |sign: f64| (0..=n).max_by(|&i, &j| (sign * v[i]).total_cmp(&(sign * v[j])));
        t.extend(best(1.0).into_iter().chain(best(-1.0)).map(|j| cheb_point(j, n)));
    }
    Ok(t)
}

impl Cheb<f64> {
    /// Value at x and a proved bound for its rounding error as a value at the rounded t (SPEC.md 4.1).
    /// `Overflow` if either isn't finite.
    pub fn eval_bound(&self, x: f64) -> Result<(f64, f64), Error> {
        let p = &self.pieces[self.index(x)?];
        let (v, e) = clenshaw_bound(&p.c, map_t(p.a, p.b, x));
        Ok((in_range(v)?, in_range(e)?))
    }

    /// `min` and `max` in one search.
    pub fn extrema(&self, cancel: Cancel) -> Result<(Extremum, Extremum), Error> {
        let (q, s) = self.normalised();
        let mut lo = Extremum { x: self.domain().0, value: f64::INFINITY };
        let mut hi = Extremum { x: self.domain().0, value: f64::NEG_INFINITY };
        for p in &q.pieces {
            let t = extremal_points(&p.c, cancel)?;
            for (&t, v) in t.iter().zip(clenshaw_many(&p.c, &t, cancel)?) {
                let e = Extremum { x: map_x(p.a, p.b, t), value: v };
                if v < lo.value {
                    lo = e;
                }
                if v > hi.value {
                    hi = e;
                }
            }
        }
        lo.value = in_range(lo.value / s)?;
        hi.value = in_range(hi.value / s)?;
        Ok((lo, hi))
    }

    pub fn max(&self, cancel: Cancel) -> Result<Extremum, Error> {
        Ok(self.extrema(cancel)?.1)
    }

    pub fn min(&self, cancel: Cancel) -> Result<Extremum, Error> {
        Ok(self.extrema(cancel)?.0)
    }

    /// Largest |p|.
    pub fn norm_inf(&self, cancel: Cancel) -> Result<f64, Error> {
        let (lo, hi) = self.extrema(cancel)?;
        Ok(lo.value.abs().max(hi.value.abs()))
    }

    /// Integral of |p|, by the antiderivative between the roots.
    pub fn norm1(&self, cancel: Cancel) -> Result<f64, Error> {
        let (q, s) = self.normalised();
        let mut sum = 0.0;
        for p in &q.pieces {
            let mut t = vec![-1.0];
            t.extend(series_roots(&p.c, 2.0 * f64::EPSILON, 1.0, false, cancel)?.iter().filter(|r| !r.flat).map(|r| r.t));
            t.push(1.0);
            let v = clenshaw_many(&antiderivative_t(&p.c, 1.0), &t, cancel)?;
            sum += v.windows(2).map(|w| (w[1] - w[0]).abs()).sum::<f64>() * (half_width(p) / self.half());
        }
        in_range(rescale(sum, self.half(), 1.0 / s))
    }
}

impl Cheb<C64> {
    /// Largest |p|.
    pub fn norm_inf(&self, cancel: Cancel) -> Result<f64, Error> {
        let (q, s) = self.normalised();
        let mut best = 0.0f64;
        for p in &q.pieces {
            let bar: Vec<C64> = p.c.iter().map(|z| C64::new(z.re, -z.im)).collect();
            let sq: Vec<f64> = product(&p.c, &bar, cancel)?.iter().map(|z| z.re).collect();
            let t = extremal_points(&sq, cancel)?;
            best = clenshaw_many(&p.c, &t, cancel)?.iter().fold(best, |m, z| m.max(z.abs()));
        }
        in_range(best / s)
    }

    /// Integral of |p|: |p| is itself approximated piecewise, with breakpoints at the roots of p.
    pub fn norm1(&self, cancel: Cancel) -> Result<f64, Error> {
        let (q, s) = self.normalised();
        let mut sum = 0.0;
        for p in &q.pieces {
            let mut e: Vec<f64> = complex_roots(&p.c, p.tol, p.err, 1.0, cancel)?.iter().filter(|r| !r.flat).map(|r| r.t).collect();
            e.retain(|t| 1.0 - t.abs() > 1e-9);
            e.dedup_by(|x, y| *x - *y < 1e-9);
            // (between the roots |p| is smooth: more pieces than these beyond them are spent on noise)
            let max_pieces = e.len() + 10_000;
            let opts = Options { eps: 2f64.powi(-48), breakpoints: e, split: true, max_pieces, ..Options::default() };
            let mut failed = None;
            let mut f = |t: &[f64], y: &mut [f64]| match clenshaw_many(&p.c, t, cancel) {
                Ok(v) => y.iter_mut().zip(v).for_each(|(y, v)| *y = v.abs()),
                Err(e) => {
                    failed = Some(e);
                    y.fill(f64::NAN);
                }
            };
            let r = build(&mut f, -1.0, 1.0, &opts, cancel);
            if let Some(e) = failed {
                return Err(e);
            }
            let r = r?.resolved().ok_or(Error::Unresolved)?;
            sum += r.integral()? * (half_width(p) / self.half());
        }
        in_range(rescale(sum, self.half(), 1.0 / s))
    }
}
