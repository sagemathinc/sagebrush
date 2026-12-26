//! Best uniform approximation of a real function on an interval by polynomials and
//! rational functions, with a certificate. See SPEC.md for definitions and for what is
//! proved and what is not.

mod approx;
pub mod dd;
mod exact;
mod exchange;
mod int;
mod linalg;
mod trial;

pub use approx::Approx;
pub use dd::Dd;

use dd::{ilogb, ldexp};
use exchange::{alternant, choose, extrema, recall, Pt};
use std::cell::{Cell, RefCell};
use trial::{point, trial, NoTrial};

/// Largest m and k: up to here every index and length (at most 4(m+1)) fits in 32 bits.
pub const MAX_DEGREE: usize = (1 << 29) - 1;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    /// a or b is not finite, a >= b, or b-a or an endpoint is outside 2^-900 .. 2^1000.
    Interval,
    /// [a,b] holds too few doubles for the reference points.
    TooNarrow,
    /// m or k above [`MAX_DEGREE`].
    Degree,
    /// The tolerance is not in [1e-14, 0.5], or the relative error of f not in [0, 0.5].
    Tolerance,
    /// A break point is NaN or outside [a,b].
    Breakpoint,
    /// f returned NaN or an infinity here.
    FunctionNotFinite(f64),
    /// w returned NaN, an infinity or a value <= 0 here.
    WeightNotPositive(f64),
    /// The numbers left the range of doubles.
    Range,
    /// The cancel callback returned true.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, o: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Interval => write!(o, "the interval must satisfy a < b, with finite ends of moderate size"),
            Error::TooNarrow => write!(o, "the interval holds too few doubles for this degree"),
            Error::Degree => write!(o, "degree above the limit ({MAX_DEGREE})"),
            Error::Tolerance => write!(o, "tolerance outside its range"),
            Error::Breakpoint => write!(o, "break points must lie in the interval"),
            Error::FunctionNotFinite(x) => write!(o, "f is not finite at {x:e}"),
            Error::WeightNotPositive(x) => write!(o, "the weight is not positive and finite at {x:e}"),
            Error::Range => write!(o, "the numbers left the range of doubles"),
            Error::Cancelled => write!(o, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// The approximation problem.
pub struct Problem<'a> {
    /// f(x) as a double-double (`Dd::from` for a plain double).
    pub f: &'a dyn Fn(f64) -> Dd,
    /// The weight; None means 1.
    pub w: Option<&'a dyn Fn(f64) -> f64>,
    pub a: f64,
    pub b: f64,
    pub m: usize,
    pub k: usize,
    /// Points where f or w is not smooth (any order).
    pub breakpoints: &'a [f64],
}

pub struct Options<'a> {
    /// Wanted (U-L)/U.
    pub tol: f64,
    /// The callback's value v and the true f(x) differ by at most `f_rel_err`*|v|.
    /// 0 means: the function is what the callback returns.
    pub f_rel_err: f64,
    /// Exchange steps for one start of one type (at least 1); 20 times as many in all.
    pub max_iter: usize,
    /// Return true to stop.
    pub cancel: &'a dyn Fn() -> bool,
}

/// Asks `cancel` once in every few milliseconds of work that calls no function of the caller's.
pub(crate) struct Ticker<'a> {
    cancel: &'a dyn Fn() -> bool,
    done: Cell<usize>,
}

impl<'a> Ticker<'a> {
    /// Double-double operations between two questions.
    const EVERY: usize = 1 << 16;

    pub(crate) fn new(cancel: &'a dyn Fn() -> bool) -> Self {
        Ticker { cancel, done: Cell::new(0) }
    }

    /// `work` more operations are about to be done.
    #[inline]
    pub(crate) fn tick(&self, work: usize) -> Result<(), Error> {
        let done = self.done.get().saturating_add(work);
        if done < Self::EVERY {
            self.done.set(done);
            return Ok(());
        }
        self.done.set(0);
        if (self.cancel)() {
            return Err(Error::Cancelled);
        }
        Ok(())
    }
}

fn never() -> bool {
    false
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options { tol: 1e-10, f_rel_err: f64::EPSILON, max_iter: 60, cancel: &never }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// U - L <= tol U.
    Converged,
    /// U - L > tol U, but at most 40 max(f_rel_err, 1e-31) max|w f|: the stated accuracy of f.
    NoiseLimit,
    /// Neither, or r cannot be evaluated reliably; r is the best iterate. L is valid all the same.
    NotConverged,
    /// Rational case: no iterate of this type without poles was found; r is of lower type.
    Failed,
}

/// The result.
#[derive(Clone, Debug)]
pub struct Best {
    /// Its type is (m-defect, k-defect), or lower if `status` is `Failed`.
    pub r: Approx,
    pub defect: usize,
    /// Largest |w(f-r)| found (numerical).
    pub error: f64,
    /// Proved: lower <= E*. Zero if nothing could be proved.
    pub lower: f64,
    /// `error` padded; numerical, not proved. See [`prove_upper`].
    pub upper: f64,
    /// The m+k+2-defect alternation points.
    pub reference: Vec<f64>,
    /// w(f-r) there, from exact values of r, rounded.
    pub errors: Vec<f64>,
    /// f and w there, as returned by the callbacks.
    pub f_values: Vec<Dd>,
    pub w_values: Vec<f64>,
    /// Some(true): proved that the denominator has no zero in [a,b]. None: undecided.
    pub pole_free: Option<bool>,
    pub status: Status,
    /// Exchange steps, over all types tried.
    pub iterations: usize,
}

/// f and w scaled by powers of two, with checks.
struct Ctx<'a> {
    p: &'a Problem<'a>,
    cancel: &'a dyn Fn() -> bool,
    ef: i64,
    ew: i64,
    cuts: Vec<f64>,
    eta: f64,
    /// max w|f| seen (scaled)
    size: Cell<f64>,
    steps: Cell<usize>,
    /// no exchange steps after this many, over all types
    cap: usize,
    /// the tolerance asked for; runs with a larger one only prepare other runs
    tol: f64,
    seen: RefCell<Seen>,
}

/// The points where f was called.
#[derive(Default)]
struct Seen {
    x: Vec<f64>,
    full: bool,
}

/// `Seen` holds at least the points of the first 2 `MAX_SEEN` calls of f.
const MAX_SEEN: usize = 4_000;

impl Seen {
    fn push(&mut self, x: f64) {
        if self.full {
            return;
        }
        self.x.push(x);
        if self.x.len() == 2 * MAX_SEEN {
            self.once();
            self.full = self.x.len() > MAX_SEEN;
        }
    }

    /// Every point once, in order.
    fn once(&mut self) -> &[f64] {
        self.x.sort_by(f64::total_cmp);
        self.x.dedup();
        &self.x
    }
}

impl Ctx<'_> {
    fn f(&self, x: f64) -> Result<Dd, Error> {
        let v = (self.p.f)(x);
        if !v.is_finite() {
            return Err(Error::FunctionNotFinite(x));
        }
        self.seen.borrow_mut().push(x);
        // callers may pass an unnormalized pair
        Ok(Dd::sum(v.hi, v.lo).ldexp(-self.ef))
    }

    fn raw_w(&self, x: f64) -> Result<f64, Error> {
        let v = self.p.w.map_or(1.0, |w| w(x));
        if v > 0.0 && v.is_finite() {
            Ok(v)
        } else {
            Err(Error::WeightNotPositive(x))
        }
    }

    fn w(&self, x: f64) -> Result<f64, Error> {
        let v = ldexp(self.raw_w(x)?, -self.ew);
        if v > 1e-200 && v < 1e200 {
            Ok(v)
        } else {
            Err(Error::Range)
        }
    }

    /// The weighted error of r at z (scaled).
    fn error(&self, r: &Approx, z: f64) -> Result<Dd, Error> {
        let (f, w) = (self.f(z)?, self.w(z)?);
        self.size.set(self.size.get().max(w * f.hi.abs()));
        let e = (f - r.eval_dd(z)).scale(w);
        if e.is_finite() {
            Ok(e)
        } else {
            Err(Error::Range)
        }
    }

    /// Whether r has at a point where f was called an error larger than `max` and all of `ext`.
    /// If so, the point with the largest one is put into `ext` and returned.
    fn recall(&self, r: &Approx, ext: &mut Vec<Pt>, max: f64) -> Result<Option<Pt>, Error> {
        let xs = self.seen.borrow_mut().once().to_vec();
        recall(&mut |z| self.error(r, z), ext, &xs, max, self.cancel)
    }

    /// The extrema of w(f-r) (scaled), found from the reference x, each gap cut into `parts`;
    /// with `mesh` also at the ends of `MESH` equal parts of [a,b].
    fn extrema(&self, r: &Approx, x: &[f64], level: f64, parts: usize, mesh: bool) -> Result<Vec<Pt>, Error> {
        let mut cuts: Vec<f64> = x.iter().chain(&self.cuts).copied().collect();
        cuts.sort_by(f64::total_cmp);
        cuts.dedup();
        let inner: Vec<f64> = cuts
            .windows(2)
            .flat_map(|p| (1..parts).map(|i| p[0] + (p[1] - p[0]) * (i as f64 / parts as f64)))
            .map(|z| z + 0.0)
            .collect();
        cuts.extend(inner);
        if mesh {
            // the gaps between reference points can be long: bound the distance of the samples
            let half = (MESH / 2) as f64;
            cuts.extend((0..=MESH).map(|i| point(self.p.a, self.p.b, i as f64 / half - 1.0) + 0.0));
        }
        cuts.sort_by(f64::total_cmp);
        cuts.dedup();
        extrema(&mut |z| self.error(r, z), &cuts, &self.cuts, level, self.cancel)
    }

    fn noise(&self) -> f64 {
        self.eta.max(1e-31) * self.size.get()
    }

    /// Whether r in double-double arithmetic agrees with its exact value at the points x, so that
    /// the errors seen are those of r. A pole and a zero of r very close together spoil that.
    fn reliable(&self, r: &Approx, x: &[f64], allowed: f64) -> Result<bool, Error> {
        let ex = exact::Exact::new(r);
        for z in x {
            let pq = ex.at_f64(*z, self.cancel)?;
            let (f, w) = (self.f(*z)?, self.w(*z)?);
            let off = (f - r.eval_dd(*z)).scale(w).hi - exact::error_at(&pq, f, w, 0);
            if !(off.abs() <= allowed) {
                return Ok(false);
            }
        }
        Ok(true)
    }
}

struct Iterate {
    r: Approx,
    x: Vec<f64>,
    h: f64,
    max: f64,
    ext: Vec<Pt>,
    /// The value of `Ctx::steps` when `max` was found by the full search (every gap cut, the mesh, and all points
    /// where f was called); 0 if it was not. Every later step calls f at points not yet compared with r.
    searched: usize,
}

/// Maxima that agree to this are the same number up to rounding.
const TIE: f64 = 1e-12;

impl Iterate {
    /// The smaller error wins; between equal ones the larger lower bound.
    fn beats(&self, o: &Iterate) -> bool {
        self.max < o.max * (1.0 - TIE) || (self.max <= o.max * (1.0 + TIE) && self.h > o.h)
    }
}

struct Run {
    best: Option<Iterate>,
    /// the exchange ended by reaching the tolerance or the noise
    done: bool,
}

impl Run {
    fn beats(&self, o: &Run) -> bool {
        match (&self.best, &o.best) {
            (Some(x), Some(y)) => x.beats(y),
            (Some(_), None) => true,
            _ => false,
        }
    }
}

fn chebyshev_reference(a: f64, b: f64, n: usize) -> Vec<f64> {
    (0..n).map(|i| 0.0 + point(a, b, -(i as f64 * std::f64::consts::PI / (n - 1) as f64).cos())).collect()
}

fn increasing(x: &[f64]) -> bool {
    x.windows(2).all(|p| p[0] < p[1])
}

/// n points with the distribution of the points `x` (linear in the index).
fn respread(x: &[f64], n: usize) -> Vec<f64> {
    let top = x.len() - 1;
    (0..n)
        .map(|i| {
            let s = i as f64 * top as f64 / (n - 1) as f64;
            let j = (s as usize).min(top.saturating_sub(1));
            let t = s - j as f64;
            let (l, r) = (x[j], x[(j + 1).min(top)]);
            0.0 + (l + t * (r - l)).clamp(l, r)
        })
        .collect()
}

/// Where a lower type ended: its reference, and all extrema of nearly full size.
struct From {
    x: Vec<f64>,
    all: Vec<f64>,
}

impl From {
    fn new(it: &Iterate, cancel: &dyn Fn() -> bool) -> Result<From, Error> {
        let all = alternant(&it.ext, 0.9 * it.h, usize::MAX, cancel)?;
        Ok(From { x: it.x.clone(), all: all.iter().map(|p| p.x).collect() })
    }
}

/// First references to try for `len` points, given the final reference and all the large
/// extrema of a lower type: the same distribution, or one or two more points in one gap.
fn starts(from: Option<&From>, a: f64, b: f64, len: usize) -> Vec<Vec<f64>> {
    let Some(From { x, all }) = from else { return vec![chebyshev_reference(a, b, len)] };
    let mut out = vec![respread(x, len)];
    if all.len() > x.len() {
        out.push(respread(all, len));
    }
    if x.len() + 2 == len || x.len() + 1 == len {
        // the middle gaps first, then outwards
        let gaps = x.len() - 1;
        let mut order: Vec<usize> = (0..gaps).collect();
        order.sort_by_key(|i| (2 * i + 1).abs_diff(gaps));
        for i in order {
            let mut y = x.clone();
            let (l, d) = (x[i], x[i + 1] - x[i]);
            if x.len() + 2 == len {
                y.splice(i + 1..i + 1, [l + d / 3.0, l + d * (2.0 / 3.0)]);
            } else {
                y.insert(i + 1, l + 0.5 * d);
            }
            out.push(y);
        }
    }
    out
}

/// The exchange iteration for one type.
fn exchange(ctx: &Ctx, m: usize, k: usize, start: Vec<f64>, tol: f64, max_iter: usize) -> Result<Run, Error> {
    let (a, b) = (ctx.p.a, ctx.p.b);
    let mut best: Option<Iterate> = None;
    let mut good: Vec<f64> = Vec::new(); // last reference with a trial approximation
    let mut x = start;
    let mut damped = 0;
    let mut idle = 0;
    let mut top_h = 0.0f64;
    let mut lowest = f64::INFINITY; // the smallest maximum so far
    let mut parts = 1;
    let full = tol <= ctx.tol;
    let mut mesh = false;
    for _ in 0..max_iter {
        if ctx.steps.get() >= ctx.cap {
            break;
        }
        ctx.steps.set(ctx.steps.get().saturating_add(1));
        let mut f = Vec::with_capacity(x.len());
        let mut w = Vec::with_capacity(x.len());
        for z in &x {
            f.push(ctx.f(*z)?);
            w.push(ctx.w(*z)?);
        }
        let mut t = trial((a, b), (m, k), &x, &f, &w, ctx.cancel);
        if let Ok(s) = &t {
            if k > 0 && exact::pole_free(&s.r, ctx.cancel)? == Some(false) {
                t = Err(NoTrial::Poles);
            }
        }
        let t = match t {
            Ok(t) => t,
            Err(NoTrial::Stop(e)) => return Err(e),
            Err(_) => {
                // go only part of the way from the last reference that worked
                damped += 1;
                if good.is_empty() || damped > 8 {
                    break;
                }
                x = good.iter().zip(&x).map(|(g, z)| 0.0 + (g + 0.5 * (z - g))).collect();
                if !increasing(&x) {
                    break;
                }
                continue;
            }
        };
        damped = 0;
        let h = t.h.hi.abs();
        let mut max = h;
        let (ext, next, done, better) = loop {
            let mut ext = ctx.extrema(&t.r, &x, h, parts, mesh)?;
            max = ext.iter().map(|p| p.e.hi.abs()).fold(max, f64::max);
            let near = |max: f64| max - h <= 0.25 * tol * max || max - h <= 2.0 * ctx.noise();
            if mesh && near(max) {
                if let Some(p) = ctx.recall(&t.r, &mut ext, max)? {
                    max = p.e.hi.abs();
                }
            }
            let done = near(max);
            let next: Vec<f64> = choose(&x, t.h, &ext, ctx.cancel)?.iter().map(|p| p.x).collect();
            // the smaller maximum; if they are equal up to rounding, the larger lower bound
            let better = max < lowest * (1.0 - TIE)
                || (max <= lowest * (1.0 + TIE) && best.as_ref().map_or(true, |b| h > b.h));
            let progress = better || h > top_h * (1.0 + 1e-3 * tol);
            // before stopping, look for peaks between the samples; from then on always
            if parts == 1 && (done || next == x || (!progress && idle >= 6)) {
                parts = FINE;
                continue;
            }
            // and before the result is accepted, everywhere
            if done && full && !mesh {
                mesh = true;
                continue;
            }
            idle = if progress { 0 } else { idle + 1 };
            break (ext, next, done, better);
        };
        top_h = top_h.max(h);
        lowest = lowest.min(max);
        if done && k > 0 {
            let at: Vec<f64> = x.iter().chain(&next).copied().collect();
            if !ctx.reliable(&t.r, &at, ctx.noise().max(0.01 * tol * max))? {
                break;
            }
        }
        let same = next == x;
        if better || done {
            best = Some(Iterate { r: t.r, x: x.clone(), h, max, ext, searched: if full && done { ctx.steps.get() } else { 0 } });
        }
        if done {
            return Ok(Run { best, done: true });
        }
        if same || idle > 6 {
            break;
        }
        good = std::mem::replace(&mut x, next);
    }
    // stopped without meeting the test: accept it as the noise limit if it is close to that
    let done = best.as_ref().is_some_and(|b| b.max - b.h <= 32.0 * ctx.noise());
    Ok(Run { best, done })
}

/// Every gap is cut into this many parts for the finer search.
const FINE: usize = 4;

/// The finer search also cuts [a,b] into this many equal parts. With the samples of `exchange.rs`
/// no two neighbouring samples are then further apart than 0.217 (b-a)/256 < (b-a)/1100.
const MESH: usize = 256;

/// `NoiseLimit` is reported only for U - L up to this many times eta max|w f|.
const NOISE_FACTOR: f64 = 40.0;

/// Errors on a reference are nearly level when they agree to this.
const NEARLY: f64 = 1e-3;

/// Best approximation of type (m,k).
pub fn best(p: &Problem, opt: &Options) -> Result<Best, Error> {
    let (a, b, m, k) = (p.a + 0.0, p.b + 0.0, p.m, p.k); // never -0
    let small = ldexp(1.0, -900);
    let big = ldexp(1.0, 1000);
    if !(a < b && a.abs() <= big && b.abs() <= big && b - a >= small) {
        return Err(Error::Interval);
    }
    if m > MAX_DEGREE || k > MAX_DEGREE {
        return Err(Error::Degree);
    }
    if !(opt.tol >= 1e-14 && opt.tol <= 0.5 && opt.f_rel_err >= 0.0 && opt.f_rel_err <= 0.5) {
        return Err(Error::Tolerance);
    }
    if p.breakpoints.iter().any(|z| !(*z >= a && *z <= b)) {
        return Err(Error::Breakpoint);
    }
    let n = m + k + 2;
    let first = chebyshev_reference(a, b, n);
    if !increasing(&first) {
        return Err(Error::TooNarrow);
    }
    let mut cuts: Vec<f64> = p.breakpoints.iter().map(|z| z + 0.0).collect();
    cuts.extend([a, b]);
    cuts.sort_by(f64::total_cmp);
    cuts.dedup();
    let mut ctx =
        Ctx { p, cancel: opt.cancel, ef: 0, ew: 0, cuts, eta: opt.f_rel_err, size: Cell::new(0.0), steps: Cell::new(0), cap: usize::MAX, tol: opt.tol, seen: RefCell::default() };
    // the sizes of f and w
    let (mut fm, mut wm) = (0.0f64, 0.0f64);
    for z in first.iter().copied().chain((0..=64).map(|i| point(a, b, i as f64 / 32.0 - 1.0))) {
        fm = fm.max(ctx.f(z)?.hi.abs());
        wm = wm.max(ctx.raw_w(z)?);
    }
    ctx.ef = ilogb(fm);
    ctx.ew = ilogb(wm);
    let max_iter = opt.max_iter.max(1);
    ctx.cap = max_iter.saturating_mul(20);

    if k == 0 {
        let run = exchange(&ctx, m, 0, first, opt.tol, max_iter)?;
        let it = run.best.ok_or(Error::Range)?;
        return finish(&ctx, it, 0, n, opt);
    }
    // the iterates of lower types, in case the type asked for fails
    let mut lower: Option<Iterate> = None;
    let run = climb(&ctx, m, k, opt.tol, max_iter, &mut lower)?;
    if let Run { best: Some(it), done: true } = run {
        return finish(&ctx, it, 0, n, opt);
    }
    // a degenerate best approximation: of type (m-d,k-d) with m+k+2-d alternations
    let low = m.min(k);
    let mut near: Option<(Iterate, usize)> = None;
    for (ladder, d) in (1..=low).map(|d| (false, d)).chain((1..=low.min(2)).map(|d| (true, d))) {
        let r = if ladder {
            climb(&ctx, m - d, k - d, opt.tol, max_iter, &mut lower)?
        } else {
            exchange(&ctx, m - d, k - d, chebyshev_reference(a, b, n - 2 * d), opt.tol, max_iter)?
        };
        let Some(it) = r.best else { continue };
        let alt = alternant(&it.ext, it.h * (1.0 - NEARLY), n - d, ctx.cancel)?;
        if alt.len() == n - d {
            let h = alt.iter().map(|p| p.e.hi.abs()).fold(it.max, f64::min);
            let level = it.max - h <= (32.0 * ctx.noise()).max(0.25 * opt.tol * it.max);
            let it = Iterate { x: alt.iter().map(|p| p.x).collect(), h, ..it };
            if r.done && level {
                return finish(&ctx, it, d, n - d, opt);
            }
            // a lower bound, but not a level one: perhaps another type does better
            if near.as_ref().map_or(true, |(b, _)| it.beats(b)) {
                near = Some((it, d));
            }
            continue;
        }
        if r.done && it.max <= 32.0 * ctx.noise() {
            // f itself: there is nothing to alternate, any points will do for the reference
            let x = chebyshev_reference(a, b, n - d);
            if increasing(&x) {
                return finish(&ctx, Iterate { x, h: 0.0, searched: 0, ..it }, d, n - d, opt);
            }
        }
        keep(&mut lower, it);
    }
    // not solved: the iterate with the smallest error; but one with a good lower bound is not given up
    // for one without that is hardly better
    let mut pick: Option<(Iterate, usize, bool)> = None;
    let own = run.best.map(|it| {
        let bounded = it.h >= it.max * (1.0 - NEARLY);
        (it, 0, bounded)
    });
    for (it, d, bounded) in own.into_iter().chain(near.map(|(it, d)| (it, d, true))).chain(lower.map(|it| (it, 0, false))) {
        let wins = match &pick {
            None => true,
            Some((p, _, true)) if !bounded => it.max < p.max * (1.0 - NEARLY),
            Some((p, _, false)) if bounded => it.max * (1.0 - NEARLY) < p.max,
            Some((p, ..)) => it.beats(p),
        };
        if wins {
            pick = Some((it, d, bounded));
        }
    }
    let (it, d, _) = pick.ok_or(Error::Range)?;
    finish(&ctx, it, d, n - d, opt)
}

/// Remember the iterate with the smaller error.
fn keep(slot: &mut Option<Iterate>, it: Iterate) {
    if slot.as_ref().map_or(true, |l| it.beats(l)) {
        *slot = Some(it);
    }
}

/// The exchange for type (m,k), k > 0: from Chebyshev points, and if that fails with the type
/// raised step by step. Iterates of lower types go to `lower`.
fn climb(
    ctx: &Ctx,
    m: usize,
    k: usize,
    tol: f64,
    max_iter: usize,
    lower: &mut Option<Iterate>,
) -> Result<Run, Error> {
    let (a, b) = (ctx.p.a, ctx.p.b);
    let mut run = exchange(ctx, m, k, chebyshev_reference(a, b, m + k + 2), tol, max_iter)?;
    if run.done || k == 0 {
        return Ok(run);
    }
    let low = m.min(k);
    let coarse = tol.max(1e-2);
    let mut from: Option<From> = None;
    // one type from the starts that `from` suggests
    let stage = |mm: usize, kk: usize, tol: f64, from: Option<&From>, all: bool| -> Result<Run, Error> {
        let mut r = Run { best: None, done: false };
        let steps = if all { max_iter } else { max_iter.min(15) };
        // on the way up only the first two starts; a type that fails is skipped
        for start in starts(from, a, b, mm + kk + 2).into_iter().take(if all { usize::MAX } else { 2 }) {
            if increasing(&start) {
                let s = exchange(ctx, mm, kk, start, tol, steps)?;
                if s.done || s.beats(&r) {
                    r = s;
                }
                if r.done {
                    break;
                }
            }
        }
        Ok(r)
    };
    let mut merge = |r: Run| {
        if r.done || r.beats(&run) {
            run = r;
        }
        run.done
    };
    // (m-low, 0) .. (m-low, k-low), then along the diagonal
    let mut stages: Vec<(usize, usize)> = (0..k - low).map(|j| (0, j)).collect();
    stages.extend((0..low).map(|j| (m - low + j, k - low + j)));
    // For even f every second type of the diagonal is degenerate and fails: once a type
    // failed and the next one worked, go on in steps of two for as long as that works.
    let (mut i, mut step, mut failed) = (0, 1, false);
    while let Some(&(mm, kk)) = stages.get(i) {
        let r = stage(mm, kk, coarse, from.as_ref(), false)?;
        let done = r.done;
        if let Some(it) = r.best {
            if done {
                from = Some(From::new(&it, ctx.cancel)?);
            }
            keep(lower, it);
        }
        if done && failed {
            step = 2;
        } else if !done && step == 2 {
            step = 1;
            i -= 1; // the type that was skipped
            failed = false;
            continue;
        }
        failed = !done;
        i += step;
    }
    if merge(stage(m, k, tol, from.as_ref(), true)?) {
        return Ok(run);
    }
    // through a neighbour with one reference point less
    for (mm, kk) in [(m, k - 1), (m.saturating_sub(1), k)] {
        if (mm, kk) == (m, k) {
            continue;
        }
        let r = stage(mm, kk, coarse, from.as_ref(), true)?;
        let Some(it) = r.best else { continue };
        let next = From::new(&it, ctx.cancel)?;
        keep(lower, it);
        if r.done && merge(stage(m, k, tol, Some(&next), true)?) {
            break;
        }
    }
    Ok(run)
}

/// x * 2^e, rounded up if it is subnormal, and then one unit more (x >= 0): the unit covers the
/// rounding of a computed value of r, which is not small against such numbers.
fn ldexp_up(x: f64, e: i64) -> f64 {
    let y = ldexp(x, e);
    if x == 0.0 || y >= f64::MIN_POSITIVE {
        return y;
    }
    let up = if ldexp(y, -e) < x { 2 } else { 1 };
    f64::from_bits(y.to_bits() + up)
}

/// Undo the scaling and certify.
fn finish(ctx: &Ctx, it: Iterate, defect: usize, need: usize, opt: &Options) -> Result<Best, Error> {
    let back = ctx.ef + ctx.ew;
    let Iterate { r: mut scaled, x, h, mut max, searched, .. } = it;
    // The coefficients returned. Where they are subnormal they are rounded: then `scaled` is
    // changed to agree with them, because everything below must be true for what is returned.
    let mut r = scaled.clone();
    let mut changed = false;
    let mut unscale = |out: &mut [Dd], own: &mut [Dd], e: i64| -> Result<(), Error> {
        for (c, s) in out.iter_mut().zip(own) {
            *c = s.ldexp(e);
            if !c.is_finite() {
                return Err(Error::Range);
            }
            let again = c.ldexp(-e);
            changed |= again != *s;
            *s = again;
        }
        Ok(())
    };
    // where alpha alone would leave the range, beta takes a part of the factor
    let top = scaled.alpha.iter().map(|c| c.hi.abs()).fold(0.0, f64::max);
    let e = ilogb(top) + ctx.ef;
    let part = e.clamp(-900, 1000) - e;
    unscale(&mut r.alpha, &mut scaled.alpha, ctx.ef + part)?;
    unscale(&mut r.beta, &mut scaled.beta, part)?;
    if let (Some(c), Some(s)) = (&mut r.cheb, &mut scaled.cheb) {
        unscale(c, s, ctx.ef)?;
    }
    // the largest error once more, on a finer grid and to full accuracy
    if changed {
        max = 0.0;
    }
    // whether nothing has to be searched that was not searched before
    let known = searched == ctx.steps.get() && !changed;
    if !known || max - h > 1e-10 * max {
        let mut from = x.clone();
        // a peak that only an earlier call of f shows is searched once more, from there
        for _ in 0..4 {
            let mut ext = ctx.extrema(&scaled, &from, f64::INFINITY, FINE, !known)?;
            max = ext.iter().map(|p| p.e.hi.abs()).fold(max, f64::max);
            if known {
                break; // the rest was searched before
            }
            let Some(p) = ctx.recall(&scaled, &mut ext, max)? else { break };
            max = p.e.hi.abs();
            from.push(p.x);
        }
    }
    // the errors on the reference, exactly
    let mut pq = exact::Values::new(&r, &x);
    let (mut exact_errors, mut f_values, mut w_values) = (Vec::new(), Vec::new(), Vec::new());
    let mut guess = f64::INFINITY;
    let mut off = 0.0f64;
    for (i, z) in x.iter().enumerate() {
        let v = (ctx.p.f)(*z);
        let v = Dd::sum(v.hi, v.lo);
        if !v.is_finite() {
            return Err(Error::FunctionNotFinite(*z));
        }
        let w = ctx.raw_w(*z)?;
        let sw = ldexp(w, -ctx.ew);
        let e = exact::error_at(&*pq.at(i, ctx.cancel)?, v, w, -back);
        if !e.is_finite() {
            return Err(Error::Range);
        }
        let seen = (v.ldexp(-ctx.ef) - scaled.eval_dd(*z)).scale(sw).hi;
        off = off.max(if seen.is_finite() { (seen - e).abs() } else { f64::INFINITY });
        guess = guess.min(e.abs() * (1.0 - 4.0 * f64::EPSILON) - ctx.eta * sw * ldexp(v.hi.abs(), -ctx.ef));
        max = max.max(e.abs());
        exact_errors.push(e);
        f_values.push(v);
        w_values.push(w);
    }
    // if not, the errors seen between these points are not those of r
    let reliable = off <= ctx.noise().max(0.1 * opt.tol * max);
    let pole_free = exact::pole_free(&r, ctx.cancel)?;
    let mut lower = 0.0;
    if x.len() >= need {
        lower = exact::lower_bound(&mut pq, &x, &f_values, &w_values, ctx.eta, ldexp(guess, back), ctx.cancel)?;
    }
    let error = ldexp(max, back);
    let pad = ldexp(1.0, -40).min(0.25 * opt.tol);
    let upper = ldexp_up(max * (1.0 + pad) + ctx.eta * ctx.size.get(), back);
    if !upper.is_finite() {
        return Err(Error::Range);
    }
    let errors: Vec<f64> = exact_errors.iter().map(|e| ldexp(*e, back)).collect();
    let trusted = reliable && pole_free != Some(false);
    let status = if x.len() < need {
        Status::Failed
    } else if trusted && upper - lower <= opt.tol * upper {
        Status::Converged
    } else if trusted && ldexp(upper - lower, -back) <= NOISE_FACTOR * ctx.noise() {
        Status::NoiseLimit
    } else {
        Status::NotConverged
    };
    Ok(Best {
        r,
        defect,
        error,
        lower,
        upper,
        reference: x,
        errors,
        f_values,
        w_values,
        pole_free,
        status,
        iterations: ctx.steps.get(),
    })
}

/// A *proved* upper bound for max |w(f-r)| on [a,b], given a bound for the derivative.
///
/// `slope(l, r)` must return a number >= |d/dx (w(f-r))| almost everywhere on [l,r]; w(f-r)
/// must be absolutely continuous. Cells are halved, worst first, until the bound is at most
/// `target`, or `cells` cells are in use, or the worst cell cannot be halved; the bound reached is
/// returned in every case. The errors
/// at the cell ends are bounded in exact arithmetic, including `f_rel_err`.
/// Infinity is returned if the denominator is not proved to be free of zeros, if `best.r` holds a number
/// that is not finite or arrays of the wrong length, or if `slope` returns NaN or a negative number for
/// the whole interval (for a smaller cell the finite bound of the cell around it is kept).
pub fn prove_upper(
    p: &Problem,
    best: &Best,
    f_rel_err: f64,
    slope: &dyn Fn(f64, f64) -> f64,
    target: f64,
    cells: usize,
    cancel: &dyn Fn() -> bool,
) -> Result<f64, Error> {
    if !(0.0..=0.5).contains(&f_rel_err) {
        return Err(Error::Tolerance);
    }
    if best.r.a != p.a || best.r.b != p.b {
        return Err(Error::Interval);
    }
    if !best.r.is_whole() || best.pole_free != Some(true) || exact::pole_free(&best.r, cancel)? != Some(true) {
        return Ok(f64::INFINITY);
    }
    let cells = cells.max(1);
    let ex = exact::Exact::new(&best.r);
    let at = |x: f64| -> Result<f64, Error> {
        let v = (p.f)(x);
        let v = Dd::sum(v.hi, v.lo);
        if !v.is_finite() {
            return Err(Error::FunctionNotFinite(x));
        }
        let w = p.w.map_or(1.0, |w| w(x));
        if !(w > 0.0 && w.is_finite()) {
            return Err(Error::WeightNotPositive(x));
        }
        exact::error_above(&ex, x, v, w, f_rel_err, ((v - best.r.eval_dd(x)).hi.abs() + f_rel_err * v.hi.abs()) * w, cancel)
    };
    // |e(x)| <= (|e(l)| + |e(r)|)/2 + slope (r-l)/2; 1 + 2^-49 covers the five roundings
    let cell = |l: (f64, f64), r: (f64, f64)| -> CellBound {
        let s = slope(l.0, r.0);
        let bound = if s >= 0.0 {
            ((l.1 + r.1) + s * (r.0 - l.0)) * 0.5 * (1.0 + ldexp(1.0, -49)) + f64::MIN_POSITIVE
        } else {
            f64::INFINITY
        };
        CellBound { bound, l, r }
    };
    let mut heap = std::collections::BinaryHeap::new();
    heap.push(cell((p.a, at(p.a)?), (p.b, at(p.b)?)));
    // the largest bound of a cell that cannot be halved any more
    let mut stuck = 0.0f64;
    // every halving makes one cell more, also when a half is dropped from the heap later
    let mut used = 1;
    while let Some(top) = heap.peek() {
        // below `stuck` nothing can be gained
        if top.bound <= target.max(stuck) || used >= cells {
            break;
        }
        if cancel() {
            return Err(Error::Cancelled);
        }
        let Some(c) = heap.pop() else { break };
        let x = c.l.0 + 0.5 * (c.r.0 - c.l.0);
        if !(x > c.l.0 && x < c.r.0) {
            stuck = stuck.max(c.bound);
            continue;
        }
        used += 1;
        let mid = (x, at(x)?);
        // a half can not be worse than the whole
        let mut a = cell(c.l, mid);
        let mut b = cell(mid, c.r);
        a.bound = a.bound.min(c.bound);
        b.bound = b.bound.min(c.bound);
        heap.push(a);
        heap.push(b);
    }
    Ok(heap.peek().map_or(0.0, |c| c.bound).max(stuck))
}

struct CellBound {
    bound: f64,
    l: (f64, f64),
    r: (f64, f64),
}

impl PartialEq for CellBound {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o).is_eq()
    }
}
impl Eq for CellBound {}
impl PartialOrd for CellBound {
    fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for CellBound {
    fn cmp(&self, o: &Self) -> std::cmp::Ordering {
        self.bound.total_cmp(&o.bound)
    }
}
