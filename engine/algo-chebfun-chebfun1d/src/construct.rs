//! Adaptive construction (SPEC.md 2).

use crate::cheb::{derivative_t, Cheb, Piece};
use crate::chop::standard_chop;
use crate::dct::{cheb_point, coeffs_to_values, values_to_coeffs};
use crate::edge::detect_edge;
use crate::eval::{clenshaw_d, U};
use crate::scalar::Scalar;
use crate::{poll, Cancel, Error, MAX_COEFFS};

#[derive(Clone, Debug)]
pub struct Options {
    /// Relative tolerance, 2^-52 <= eps < 1.
    pub eps: f64,
    /// Most coefficients per piece, 17 ..= `MAX_COEFFS`.
    pub max_len: usize,
    /// Interior breakpoints, increasing.
    pub breakpoints: Vec<f64>,
    /// Split pieces that 129 samples don't resolve.
    pub split: bool,
    /// At least one more than there are breakpoints.
    pub max_pieces: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options { eps: f64::EPSILON, max_len: 65537, breakpoints: Vec::new(), split: false, max_pieces: 1000 }
    }
}

/// The caller has to say what happens when f isn't resolved.
#[derive(Clone, Debug)]
#[must_use]
pub enum Outcome<S> {
    Resolved(Cheb<S>),
    /// The best attempt; at least one piece found no plateau within the limits.
    Unresolved(Cheb<S>),
}

impl<S> Outcome<S> {
    pub fn resolved(self) -> Option<Cheb<S>> {
        match self {
            Outcome::Resolved(p) => Some(p),
            Outcome::Unresolved(_) => None,
        }
    }
    pub fn is_resolved(&self) -> bool {
        matches!(self, Outcome::Resolved(_))
    }
}

/// Two fixed test points: 2 {k g} - 1 for k = 1, 2, where {} is the fractional part and g = (sqrt(5) - 1)/2.
fn test_points() -> [f64; 2] {
    let g = 0.5 * (5f64.sqrt() - 1.0);
    [1.0, 2.0].map(|k: f64| 2.0 * (k * g).fract() - 1.0)
}

const SPLIT_LEN: usize = 129;
/// A series found on a coarser grid than this is compared with f on this one.
const CHECK_N: usize = 256;
/// Breakpoints are only known up to this times max(|e|, width).
const ZONE: f64 = 128.0 * U;
/// Most that noise of the callback may add to the error at a sample, relative to the largest |f|, beside the rounding of x.
const NOISE: f64 = 1024.0 * f64::EPSILON;

pub(crate) fn hscale(a: f64, b: f64) -> f64 {
    a.abs().max(b.abs())
}

pub(crate) fn check_interval(a: f64, b: f64) -> Result<(), Error> {
    // halves, so that the width can't overflow
    let half = b / 2.0 - a / 2.0;
    if !(a.is_finite() && b.is_finite() && a < b) || half < hscale(a, b) * 2f64.powi(-41) || half < 2f64.powi(-961) {
        return Err(Error::BadInterval);
    }
    Ok(())
}

/// Pieces of [a, b] are never shorter than twice this, also next to 0.
pub(crate) fn least_half_width(a: f64, b: f64) -> f64 {
    (hscale(a, b) * 2f64.powi(-300)).max(2f64.powi(-1000))
}

struct Builder<'a, S> {
    f: &'a mut dyn FnMut(&[f64], &mut [S]),
    cancel: Cancel<'a>,
    eps: f64,
    /// largest |f| seen
    vs: f64,
    domain: (f64, f64),
}

#[derive(Clone)]
struct Part<S> {
    a: f64,
    b: f64,
    /// ends that are interior to the domain
    inner: (bool, bool),
    c: Vec<S>,
    tol: f64,
    ok: bool,
    err: f64,
    /// the breakpoint at b was put there by the splitting
    auto_right: bool,
    /// how often in a row this is what was left after cutting less than 2 % off an end
    trimmed: u8,
}

struct Attempt<S> {
    c: Vec<S>,
    tol: f64,
    ok: bool,
    err: f64,
}

/// Samples on one grid.
struct Grid<S> {
    v: Vec<S>,
    c: Vec<S>,
    /// largest |f| and largest |f - f(b)|
    vloc: f64,
    varies: f64,
}

struct Accepted {
    cut: usize,
    /// what the test allows apart from the rounding of x
    err: f64,
}

pub(crate) fn map_x(a: f64, b: f64, t: f64) -> f64 {
    (a * (0.5 * (1.0 - t)) + b * (0.5 * (1.0 + t))).clamp(a, b)
}

pub(crate) fn map_t(a: f64, b: f64, x: f64) -> f64 {
    let (a, b, x) = (a / 2.0, b / 2.0, x / 2.0);
    (((x - a) - (b - x)) / (b - a)).clamp(-1.0, 1.0)
}

impl<S: Scalar> Builder<'_, S> {
    fn sample(&mut self, x: &[f64]) -> Result<Vec<S>, Error> {
        poll(self.cancel)?;
        let mut y = vec![S::default(); x.len()];
        (self.f)(x, &mut y);
        for (&x, y) in x.iter().zip(&y) {
            if !y.finite() {
                return Err(Error::NonFinite { x });
            }
            self.vs = self.vs.max(y.abs());
        }
        if !self.vs.is_finite() {
            return Err(Error::Overflow);
        }
        Ok(y)
    }

    fn x_at(&self, a: f64, b: f64, inner: (bool, bool), t: f64) -> f64 {
        let nudge = hscale(a, b) * f64::EPSILON * 2.0;
        let x = map_x(a, b, t);
        let lo = if inner.0 { a + nudge } else { a };
        let hi = if inner.1 { b - nudge } else { b };
        x.clamp(lo, hi)
    }

    /// What a kink that isn't exactly at the breakpoint e, but within ZONE, can do to the error between the two:
    /// twice the distance times the steeper of the slopes of f on both sides.
    /// `half` is half the width of the piece; the width itself can overflow.
    fn misplaced(&mut self, e: f64, half: f64) -> Result<f64, Error> {
        let size = (e.abs() / 2.0).max(half);
        let d = (half * 2f64.powi(-19)).max(e.abs() * 2f64.powi(-40));
        let (l, r) = ((e - d).max(self.domain.0), (e + d).min(self.domain.1));
        let y = self.sample(&[l, e, r])?;
        let slope = |y: S, z: S, d: f64| if d > 0.0 { y.sub(z).abs() / d } else { 0.0 };
        Ok(4.0 * ZONE * size * slope(y[0], y[1], e - l).max(slope(y[1], y[2], r - e)))
    }

    /// Whether errors `r[j]` at the points cos(pi j/n) are at most `most[j]`, plus `misplaced` close to interior breakpoints.
    fn within(&mut self, a: f64, b: f64, inner: (bool, bool), r: &[f64], most: &[f64], near: &mut [Option<f64>; 2]) -> Result<bool, Error> {
        let n = r.len() - 1;
        let half = b / 2.0 - a / 2.0;
        for (j, (r, most)) in r.iter().zip(most).enumerate() {
            if *r <= *most {
                continue;
            }
            let right = 2 * j < n;
            let e = if right { b } else { a };
            let s = (0.5 * std::f64::consts::PI * j.min(n - j) as f64 / n as f64).sin();
            if !(if right { inner.1 } else { inner.0 }) || s * s * half > ZONE * (e.abs() / 2.0).max(half) {
                return Ok(false);
            }
            let k = right as usize;
            let extra = match near[k] {
                Some(x) => x,
                None => self.misplaced(e, half)?,
            };
            near[k] = Some(extra);
            if !(*r <= *most + extra) {
                return Ok(false);
            }
        }
        Ok(true)
    }

    /// Steps 3 and 4 on given samples. `extra` is what the second try may allow for rounding in x, else infinite.
    /// `fine` keeps f on the grid of CHECK_N once it is known.
    fn judge(&mut self, a: f64, b: f64, inner: (bool, bool), g: &Grid<S>, tol: f64, extra: f64, fine: &mut Vec<S>) -> Result<Option<Accepted>, Error> {
        let c = &g.c;
        let cut = standard_chop(c, tol);
        if cut >= c.len() {
            return Ok(None);
        }
        if let Some(r) = self.fits(a, b, inner, g, cut, extra, fine)? {
            return Ok(Some(r));
        }
        // A large constant with a small tail looks like a plateau from the start on every grid. So try once more, cutting
        // where all of the rest is below the tolerance, if that is in the first half.
        let mut rest = 0.0;
        let small = c.iter().rev().take_while(|z| {
            rest += z.abs();
            rest <= 32.0 * self.eps * self.vs
        });
        let longer = c.len() - small.count();
        if longer <= cut || longer > c.len() / 2 {
            return Ok(None);
        }
        self.fits(a, b, inner, g, longer, extra, fine)
    }

    /// Step 4 for the first `cut` coefficients.
    #[allow(clippy::too_many_arguments)]
    fn fits(&mut self, a: f64, b: f64, inner: (bool, bool), g: &Grid<S>, cut: usize, extra: f64, fine: &mut Vec<S>) -> Result<Option<Accepted>, Error> {
        let c = &g.c;
        let n = c.len() - 1;
        // what a series that decays geometrically to 1/100 of the tolerance in `cut` steps has left, twice
        let geometric = 0.02 * cut as f64 / (100.0 / self.eps).ln();
        let base = (64.0 + geometric) * self.eps * self.vs;
        // the dropped part and the slope of the rest at the samples
        let mut tail = c.to_vec();
        tail[..cut].fill(S::default());
        let tail: Vec<f64> = coeffs_to_values(&tail, n, self.cancel)?.iter().map(|z| z.abs()).collect();
        let mut sorted = tail.clone();
        let mid = *sorted.select_nth_unstable_by(n / 2, f64::total_cmp).1;
        let scale = 8.0 * U * (hscale(a, b) / (b / 2.0 - a / 2.0));
        let cancel = self.cancel;
        let slope = |n: usize| -> Result<Vec<f64>, Error> { Ok(coeffs_to_values(&derivative_t(&c[..cut]), n, cancel)?.iter().map(|z| z.abs()).collect()) };
        // noise may be spread over the samples, but not above what the callback or the rounding of x can explain
        let at_samples = slope(n)?;
        let steepest = at_samples.iter().fold(0.0f64, |m, d| m.max(*d));
        let noise = (20.0 * mid).min(NOISE * self.vs + scale * steepest);
        let allowed = |slope: f64| base + (scale * slope + noise).min(extra);
        let mut near = [None; 2];
        let most: Vec<f64> = at_samples.iter().map(|d| allowed(*d)).collect();
        if !self.within(a, b, inner, &tail, &most, &mut near)? {
            return Ok(None);
        }
        let x = test_points().map(|t| self.x_at(a, b, inner, t));
        let y = self.sample(&x)?;
        for (&x, &y) in x.iter().zip(&y) {
            let (p, dp) = clenshaw_d(&c[..cut], map_t(a, b, x));
            if !(p.sub(y).abs() <= allowed(dp.abs())) {
                return Ok(None);
            }
        }
        if n < CHECK_N {
            let step = CHECK_N / n;
            if fine.is_empty() {
                let new = |j: &usize| j % step != 0;
                let x: Vec<f64> = (0..=CHECK_N).filter(new).map(|j| self.x_at(a, b, inner, cheb_point(j, CHECK_N))).collect();
                let mut y = self.sample(&x)?.into_iter();
                *fine = (0..=CHECK_N).map(|j| if j % step == 0 { g.v[j / step] } else { y.next().unwrap_or_default() }).collect();
            }
            let p = coeffs_to_values(&c[..cut], CHECK_N, cancel)?;
            let r: Vec<f64> = p.iter().zip(&*fine).map(|(p, y)| p.sub(*y).abs()).collect();
            let most: Vec<f64> = slope(CHECK_N)?.iter().map(|d| allowed(*d)).collect();
            if !self.within(a, b, inner, &r, &most, &mut near)? {
                return Ok(None);
            }
        }
        Ok(Some(Accepted { cut, err: base + noise.min(extra) }))
    }

    fn attempt(&mut self, a: f64, b: f64, inner: (bool, bool), max_len: usize) -> Result<Attempt<S>, Error> {
        let mut n = 16;
        let mut fine: Vec<S> = Vec::new();
        let mut last: Option<Grid<S>> = None;
        let mut kept: Vec<Grid<S>> = Vec::new();
        // rounding x to a double moves f by about this factor times eps
        let loose = hscale(a, b) / (b - a);
        let keep = loose > 1.0 && self.eps < 2f64.powi(-26);
        let done = |g: &Grid<S>, tol: f64, r: Accepted| Attempt { c: g.c[..r.cut].to_vec(), tol: tol.min(1.0), ok: true, err: r.err };
        while n < max_len {
            let v = if n <= CHECK_N && !fine.is_empty() {
                fine.iter().step_by(CHECK_N / n).copied().collect()
            } else {
                let old = last.as_ref().map(|g| &g.v);
                let x: Vec<f64> = (if old.is_none() { 0..=n } else { 0..=n / 2 - 1 })
                    .map(|j| self.x_at(a, b, inner, cheb_point(if old.is_none() { j } else { 2 * j + 1 }, n)))
                    .collect();
                let y = self.sample(&x)?;
                match old {
                    None => y,
                    Some(v) => {
                        let mut w = Vec::with_capacity(n + 1);
                        for (p, q) in v.iter().zip(&y) {
                            w.push(*p);
                            w.push(*q);
                        }
                        w.extend(v.last());
                        w
                    }
                }
            };
            let c = values_to_coeffs(&v, self.cancel)?;
            if c.iter().any(|z| !z.finite()) {
                return Err(Error::Overflow);
            }
            let vloc = v.iter().fold(0.0f64, |m, z| m.max(z.abs()));
            // rounding x moves f in proportion to how much f varies on the piece, not to its size
            let varies = v.iter().fold(0.0f64, |m, z| m.max(z.sub(v[0]).abs()));
            let g = Grid { v, c, vloc, varies };
            let tol = if vloc > 0.0 { self.eps * (self.vs / vloc) } else { 1.0 };
            if let Some(r) = self.judge(a, b, inner, &g, tol, f64::INFINITY, &mut fine)? {
                return Ok(done(&g, tol, r));
            }
            if let Some(old) = last.replace(g).filter(|_| keep) {
                kept.push(old);
            }
            n *= 2;
        }
        if keep {
            for g in kept.iter().chain(&last) {
                let moved = (self.eps * loose).min(2f64.powi(-26)) * g.varies;
                let tol = (self.eps * self.vs).max(moved) / g.vloc.max(f64::MIN_POSITIVE);
                if let Some(r) = self.judge(a, b, inner, g, tol, 256.0 * moved, &mut fine)? {
                    return Ok(done(g, tol, r));
                }
            }
        }
        Ok(Attempt { c: last.map_or(Vec::new(), |g| g.c), tol: self.eps, ok: false, err: 64.0 * self.eps * self.vs })
    }

    fn part(&mut self, a: f64, b: f64, inner: (bool, bool), auto_right: bool, max_len: usize) -> Result<Part<S>, Error> {
        let t = self.attempt(a, b, inner, max_len)?;
        Ok(Part { a, b, inner, c: t.c, tol: t.tol, ok: t.ok, err: t.err, auto_right, trimmed: 0 })
    }

    fn split_point(&mut self, p: &Part<S>) -> Result<(f64, bool), Error> {
        let (a, b) = (self.x_at(p.a, p.b, p.inner, -1.0), self.x_at(p.a, p.b, p.inner, 1.0));
        let (vs, w) = (self.vs, b / 2.0 - a / 2.0);
        // normalised values, so that differences don't overflow
        let s = crate::scalar::pow2_scale(vs);
        let mut g = |x: &[f64]| Ok(self.sample(x)?.iter().map(|z| (z.re() * s, z.im() * s)).collect());
        let e = if w.is_finite() && b - a < f64::INFINITY { detect_edge(&mut g, a, b)? } else { None };
        let least = (1e-14 * (b - a)).max(hscale(p.a, p.b) * 2f64.powi(-39));
        let half = (p.a + (p.b / 2.0 - p.a / 2.0), false);
        Ok(match e {
            Some(_) if p.trimmed >= 3 => half,
            Some(e) if (e - p.a < least || p.b - e < least) && 0.01 * (p.b - p.a) < least => half,
            Some(e) if e - p.a < least => (p.a + 0.01 * (p.b - p.a), true),
            Some(e) if p.b - e < least => (p.b - 0.01 * (p.b - p.a), true),
            Some(e) => (e, false),
            None => half,
        })
    }
}

fn finish<S: Scalar>(parts: Vec<Part<S>>) -> Outcome<S> {
    let ok = parts.iter().all(|p| p.ok);
    let pieces = parts.into_iter().map(|p| Piece { a: p.a, b: p.b, c: p.c, tol: p.tol, err: p.err }).collect();
    let p = Cheb { pieces };
    if ok {
        Outcome::Resolved(p)
    } else {
        Outcome::Unresolved(p)
    }
}

/// Approximate f on [a, b]. The callback fills the second slice with f at the points of the first.
pub fn build<S: Scalar>(
    f: &mut dyn FnMut(&[f64], &mut [S]),
    a: f64,
    b: f64,
    opts: &Options,
    cancel: Cancel,
) -> Result<Outcome<S>, Error> {
    check_interval(a, b)?;
    if !(opts.eps >= f64::EPSILON && opts.eps < 1.0) {
        return Err(Error::BadOption("eps"));
    }
    if !(17..=MAX_COEFFS).contains(&opts.max_len) {
        return Err(Error::BadOption("max_len"));
    }
    // (also refuses 0)
    if opts.breakpoints.len() >= opts.max_pieces {
        return Err(Error::BadOption("max_pieces"));
    }
    let least = least_half_width(a, b);
    let mut ends = vec![a];
    ends.extend(&opts.breakpoints);
    ends.push(b);
    if ends.windows(2).any(|w| !(w[1] / 2.0 - w[0] / 2.0 >= (hscale(w[0], w[1]) * 2f64.powi(-41)).max(least))) {
        return Err(Error::BadBreakpoints);
    }
    let mut s = Builder { f, cancel, eps: opts.eps, vs: 0.0, domain: (a, b) };
    let count = ends.len() - 1;
    // the global scale first
    if count > 1 {
        for (i, w) in ends.windows(2).enumerate() {
            let inner = (i > 0, i + 1 < count);
            let x: Vec<f64> = (0..=16).map(|j| s.x_at(w[0], w[1], inner, cheb_point(j, 16))).collect();
            s.sample(&x)?;
        }
    }
    let first_len = if opts.split { opts.max_len.min(SPLIT_LEN) } else { opts.max_len };
    let mut done: Vec<Part<S>> = Vec::new();
    for (i, w) in ends.windows(2).enumerate() {
        done.push(s.part(w[0], w[1], (i > 0, i + 1 < count), false, first_len)?);
    }
    if !opts.split {
        return Ok(finish(done));
    }
    // splitting: `todo` is a stack with the leftmost piece on top
    let mut todo: Vec<Part<S>> = done.drain(..).rev().collect();
    while let Some(p) = todo.pop() {
        poll(cancel)?;
        if p.ok {
            done.push(p);
            continue;
        }
        if done.len() + todo.len() + 2 > opts.max_pieces || p.b - p.a < (hscale(p.a, p.b) * 2f64.powi(-38)).max(200.0 * least) {
            // give up on this piece, go on with the others
            done.push(p);
            continue;
        }
        let (e, end) = s.split_point(&p)?;
        let mut left = s.part(p.a, e, (p.inner.0, true), true, first_len)?;
        let mut right = s.part(e, p.b, (true, p.inner.1), p.auto_right, first_len)?;
        if end || (e - p.a).min(p.b - e) < 0.02 * (p.b - p.a) {
            let big = if e - p.a > p.b - e { &mut left } else { &mut right };
            big.trimmed = p.trimmed + 1;
        }
        todo.push(right);
        todo.push(left);
    }
    // merge across automatic breakpoints where one piece is enough
    let mut out: Vec<Part<S>> = Vec::new();
    for p in done {
        let joined = match out.last() {
            Some(q) if q.auto_right && q.ok && p.ok => {
                let (qa, qi) = (q.a, q.inner.0);
                Some(s.part(qa, p.b, (qi, p.inner.1), p.auto_right, first_len)?).filter(|m| m.ok)
            }
            _ => None,
        };
        if joined.is_some() {
            out.pop();
        }
        out.push(joined.unwrap_or(p));
    }
    Ok(finish(out))
}
