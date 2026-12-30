//! The problem, its evaluation with counting and limits, and the result types.

use crate::la::shifted;
use crate::noise::estimate_noise;
use std::cell::Cell;

/// The start and the box.  `lower` and `upper` may hold infinities; `None` means no bounds.
/// `scale` gives a typical size of each variable (positive); it is rounded to a power of two and the
/// methods then work in x_i / scale_i, so that all radii and x tolerances are in units of the scale.
#[derive(Debug, Clone, Copy, Default)]
pub struct Problem<'a> {
    pub x0: &'a [f64],
    pub lower: Option<&'a [f64]>,
    pub upper: Option<&'a [f64]>,
    pub scale: Option<&'a [f64]>,
}

/// Where the noise level of f comes from.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum NoiseLevel {
    /// No noise test.
    Off,
    /// The standard deviation of one value of f.
    Given(f64),
    /// Estimate it before the start from 7 values at this spacing (in scaled variables).
    Estimate(f64),
}

/// Re-evaluation and the stopping test at the noise level.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct NoiseOptions {
    /// Every value used is the mean of this many calls (at least 1).
    pub repeats: u32,
    pub level: NoiseLevel,
    /// Stop when the spread of the values of the current sample set is at most
    /// factor * level / sqrt(repeats).
    pub factor: f64,
}

impl Default for NoiseOptions {
    fn default() -> Self {
        NoiseOptions { repeats: 1, level: NoiseLevel::Off, factor: 4.0 }
    }
}

/// Limits and options shared by all methods.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Common {
    /// Largest number of calls of f (repeats included).  0 means 1000 (n + 1).
    pub max_evals: usize,
    /// Largest number of iterations.  0 means 10000 (n + 1).
    pub max_iters: usize,
    /// Stop as soon as a (feasible) value at most this is found.
    pub target: Option<f64>,
    /// Keep the first `trace` evaluated points in the outcome.
    pub trace: usize,
    pub noise: NoiseOptions,
}

impl Default for Common {
    fn default() -> Self {
        Common { max_evals: 0, max_iters: 0, target: None, trace: 0, noise: NoiseOptions::default() }
    }
}

impl Common {
    fn max_evals_for(&self, n: usize) -> usize {
        if self.max_evals == 0 { n.saturating_add(1).saturating_mul(1000) } else { self.max_evals }
    }
}

/// Why a run ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// The tolerances of the method are met (see SPEC.md for each method).
    Converged,
    /// The values of the current sample set differ by no more than the noise.
    NoiseLevel,
    /// The evaluation budget is used up.
    EvalLimit,
    /// The iteration limit is reached.
    IterLimit,
    /// A value at or below `target` was found.
    Target,
    /// `cancel` returned true.
    Cancelled,
    /// `watch` returned true.
    Stopped,
    /// The method cannot go on or cannot confirm its own tolerance test
    /// (collapsed simplex, unusable model, a step below the rounding unit of x); the point is the best found, nothing more is claimed.
    Stalled,
}

/// Input that is refused.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// n = 0, or vectors of different lengths.
    Dimension,
    /// The arrays would have more numbers than an address can count.
    TooLarge,
    /// A start, tolerance, radius, scale or other option is outside its range; the text names it.
    BadOption(&'static str),
    /// A bound is NaN, or lower > upper, or a bound leaves no finite value.
    BadBounds,
    /// f (or a constraint, or a residual) is not finite at the start.
    StartNotFinite,
    /// The start breaks a linear constraint.
    StartInfeasible,
    /// The given simplex has no volume inside the bounds.
    DegenerateSimplex,
    /// `cancel` returned true before the start was evaluated.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Dimension => f.write_str("empty or inconsistent dimensions"),
            Error::TooLarge => f.write_str("the problem has more numbers than can be addressed"),
            Error::BadOption(what) => write!(f, "option out of range: {what}"),
            Error::BadBounds => f.write_str("invalid bounds"),
            Error::StartNotFinite => f.write_str("the function is not finite at the start"),
            Error::StartInfeasible => f.write_str("the start violates a linear constraint"),
            Error::DegenerateSimplex => f.write_str("the initial simplex is degenerate"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// One evaluated point (the mean value if `repeats` > 1).
#[derive(Debug, Clone, PartialEq)]
pub struct Evaluation {
    pub x: Vec<f64>,
    /// +infinity where f was not finite.
    pub f: f64,
    /// Constraint violation (0 without constraints).
    pub violation: f64,
}

/// The result of a run.
#[derive(Debug, Clone, PartialEq)]
pub struct Outcome {
    /// The best point evaluated.
    pub x: Vec<f64>,
    pub f: f64,
    /// Largest constraint violation at x (0 without constraints).
    pub violation: f64,
    /// Constraint values at x, or residuals at x; empty for the other methods.
    pub values: Vec<f64>,
    pub status: Status,
    /// Calls of f, all repeats and the noise estimate included.
    pub evals: usize,
    pub iters: usize,
    /// Restarts (Nelder-Mead) or repairs of the interpolation set (models).
    pub restarts: usize,
    /// f at the start (after moving it into the box).
    pub f_start: f64,
    /// Final simplex size, poll step or trust-region bound, in scaled variables.
    pub radius: f64,
    /// Noise level of one value that was used; 0 if none.
    pub noise_level: f64,
    pub trace: Vec<Evaluation>,
    /// `powell` only: the last directions, rows over the free variables (scaled); empty for the other methods.
    pub directions: Vec<Vec<f64>>,
}

/// What a watcher is told after each iteration.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Progress<'a> {
    /// Where the search is: for `powell` the end of the round, for the models the best point evaluated.
    pub x: &'a [f64],
    pub f: f64,
    pub violation: f64,
    pub evals: usize,
    pub iters: usize,
}

/// Called after each iteration; true ends the run as [`Status::Stopped`].
pub type Watch<'f> = &'f mut dyn FnMut(&Progress<'_>) -> bool;

/// `cancel`, which stays true once it was: algebra that was broken off leaves a state that must not be used.
pub(crate) fn sticky<'a>(cancel: &'a dyn Fn() -> bool, hit: &'a Cell<bool>) -> impl Fn() -> bool + 'a {
    move || {
        hit.set(hit.get() || cancel());
        hit.get()
    }
}

/// Why the inner loop of a method was left.
pub(crate) type Stop = Status;

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Kind {
    Scalar,
    /// out = [f, c_1.., h_1..]: number of c (>= 0), and the violation counted as zero.
    Constrained { ineq: usize, ctol: f64 },
    /// out = residuals, f = sum of squares.
    Residuals,
}

pub(crate) type RawFn<'f> = &'f mut dyn FnMut(&[f64], &mut [f64]);

pub(crate) struct Ev<'f> {
    raw: RawFn<'f>,
    pub(crate) cancel: &'f dyn Fn() -> bool,
    pub(crate) watch: Option<Watch<'f>>,
    pub(crate) directions: Vec<Vec<f64>>,
    kind: Kind,
    full: Vec<f64>,
    free: Vec<usize>,
    scale: Vec<f64>,
    /// The method works in units of 2^zoom times the scale; `radius` and the noise spacing are translated.
    zoom: i32,
    real_lo: Vec<f64>,
    real_hi: Vec<f64>,
    /// Bounds and start of the free variables in scaled form.
    pub(crate) lo: Vec<f64>,
    pub(crate) hi: Vec<f64>,
    pub(crate) start: Vec<f64>,
    max_evals: usize,
    pub(crate) max_iters: usize,
    target: Option<f64>,
    trace_limit: usize,
    noise: NoiseOptions,
    pub(crate) noise_level: f64,
    threshold: f64,
    pub(crate) evals: usize,
    pub(crate) iters: usize,
    pub(crate) restarts: usize,
    pub(crate) radius: f64,
    /// Finite values so far at points that were not the best one already.
    pub(crate) others: usize,
    f_start: f64,
    /// Largest |f - f_start| of a finite value.
    spread: f64,
    best_x: Vec<f64>,
    best_f: f64,
    best_v: f64,
    best_out: Vec<f64>,
    trace: Vec<Evaluation>,
    buf: Vec<f64>,
    /// The points of the noise samples, where linear constraints rule out the line of `noise_line`; none if no line fits.
    pub(crate) samples: Option<Vec<Vec<f64>>>,
    /// Outputs of the last evaluation (means).
    pub(crate) out: Vec<f64>,
}

fn power_of_two(s: f64) -> f64 {
    // s is in [1e-150, 1e150]: the exponent field alone is the power of two below s.
    f64::from_bits(s.to_bits() & 0x7ff0_0000_0000_0000)
}

pub(crate) fn positive(v: f64) -> bool {
    v > 0.0 && v.is_finite()
}

pub(crate) fn nonnegative(v: f64) -> bool {
    v >= 0.0 && v.is_finite()
}

impl<'f> Ev<'f> {
    pub(crate) fn new(
        raw: RawFn<'f>,
        cancel: &'f dyn Fn() -> bool,
        kind: Kind,
        outputs: usize,
        p: &Problem<'_>,
        c: &Common,
    ) -> Result<Ev<'f>, Error> {
        let n = p.x0.len();
        if n == 0 {
            return Err(Error::Dimension);
        }
        for v in [p.lower, p.upper, p.scale].into_iter().flatten() {
            if v.len() != n {
                return Err(Error::Dimension);
            }
        }
        if p.x0.iter().any(|v| !v.is_finite()) {
            return Err(Error::BadOption("x0"));
        }
        let nz = c.noise;
        if nz.repeats == 0 {
            return Err(Error::BadOption("noise.repeats"));
        }
        if !positive(nz.factor) {
            return Err(Error::BadOption("noise.factor"));
        }
        match nz.level {
            NoiseLevel::Given(v) if !nonnegative(v) => return Err(Error::BadOption("noise.level")),
            NoiseLevel::Estimate(h) if !positive(h) => return Err(Error::BadOption("noise.level")),
            _ => {}
        }
        if c.target.is_some_and(|t| t.is_nan()) {
            return Err(Error::BadOption("target"));
        }
        if c.trace.min(c.max_evals_for(n)).checked_mul(n).is_none() {
            return Err(Error::TooLarge);
        }
        let real_lo = p.lower.map_or_else(|| vec![f64::NEG_INFINITY; n], |v| v.to_vec());
        let real_hi = p.upper.map_or_else(|| vec![f64::INFINITY; n], |v| v.to_vec());
        for i in 0..n {
            let (a, b) = (real_lo[i], real_hi[i]);
            if a.is_nan() || b.is_nan() || a > b || a == f64::INFINITY || b == f64::NEG_INFINITY {
                return Err(Error::BadBounds);
            }
        }
        let full: Vec<f64> = (0..n).map(|i| p.x0[i].max(real_lo[i]).min(real_hi[i])).collect();
        let free: Vec<usize> = (0..n).filter(|&i| real_lo[i] < real_hi[i]).collect();
        let mut scale = Vec::with_capacity(free.len());
        for &i in &free {
            let s = p.scale.map_or(1.0, |v| v[i]);
            if !(1e-150..=1e150).contains(&s) {
                return Err(Error::BadOption("scale"));
            }
            scale.push(power_of_two(s));
        }
        let map = |v: &[f64]| -> Vec<f64> { free.iter().zip(&scale).map(|(&i, s)| v[i] / s).collect() };
        let (lo, hi, start) = (map(&real_lo), map(&real_hi), map(&full));
        for k in 0..free.len() {
            let i = free[k];
            let lost = (lo[k].is_infinite() && real_lo[i].is_finite()) || (hi[k].is_infinite() && real_hi[i].is_finite());
            if lost || !start[k].is_finite() || lo[k] >= hi[k] {
                return Err(Error::BadOption("scale"));
            }
        }
        Ok(Ev {
            raw,
            cancel,
            watch: None,
            directions: Vec::new(),
            kind,
            best_x: full.clone(),
            full,
            free,
            scale,
            zoom: 0,
            real_lo,
            real_hi,
            lo,
            hi,
            start,
            max_evals: c.max_evals_for(n),
            max_iters: if c.max_iters == 0 { n.saturating_add(1).saturating_mul(10_000) } else { c.max_iters },
            target: c.target,
            trace_limit: c.trace,
            noise: nz,
            noise_level: 0.0,
            threshold: 0.0,
            evals: 0,
            iters: 0,
            restarts: 0,
            radius: 0.0,
            others: 0,
            f_start: f64::INFINITY,
            spread: 0.0,
            best_f: f64::INFINITY,
            best_v: f64::INFINITY,
            best_out: vec![f64::NAN; outputs],
            trace: Vec::new(),
            buf: vec![0.0; outputs],
            samples: None,
            out: vec![0.0; outputs],
        })
    }

    pub(crate) fn n(&self) -> usize {
        self.free.len()
    }

    /// Change the unit of all variables to 2^k, if that rounds no bound and no start.  Gives the k that is now in use.
    pub(crate) fn set_unit(&mut self, k: i32) -> i32 {
        let normal = |v: f64| v.is_infinite() || shifted(shifted(v, -k), k) == v;
        let exact = self.lo.iter().chain(&self.hi).chain(&self.start).all(|v| normal(*v));
        if self.zoom != 0 || !exact || !self.scale.iter().all(|s| positive(shifted(*s, k)) && shifted(shifted(*s, k), -k) == *s) {
            return self.zoom;
        }
        for v in self.scale.iter_mut() {
            *v = shifted(*v, k);
        }
        for v in self.lo.iter_mut().chain(self.hi.iter_mut()).chain(self.start.iter_mut()) {
            *v = shifted(*v, -k);
        }
        self.zoom = k;
        k
    }

    /// Move u into the box.
    pub(crate) fn clip(&self, u: &mut [f64]) {
        for ((v, a), b) in u.iter_mut().zip(&self.lo).zip(&self.hi) {
            if *v < *a {
                *v = *a;
            }
            if *v > *b {
                *v = *b;
            }
        }
    }

    fn to_full(&mut self, u: &[f64]) {
        for k in 0..self.free.len() {
            let i = self.free[k];
            self.full[i] = (u[k] * self.scale[k]).max(self.real_lo[i]).min(self.real_hi[i]);
        }
    }

    /// The point of f's own space for u.
    pub(crate) fn real_point(&mut self, u: &[f64]) -> Vec<f64> {
        self.to_full(u);
        self.full.clone()
    }

    pub(crate) fn scale(&self) -> &[f64] {
        &self.scale
    }

    pub(crate) fn free(&self) -> &[usize] {
        &self.free
    }

    fn call(&mut self) -> Result<(), Stop> {
        if (self.cancel)() {
            return Err(Status::Cancelled);
        }
        if self.evals >= self.max_evals {
            return Err(Status::EvalLimit);
        }
        self.evals += 1;
        for v in self.buf.iter_mut() {
            *v = f64::NAN;
        }
        (self.raw)(&self.full, &mut self.buf);
        Ok(())
    }

    fn reduce(kind: Kind, out: &[f64]) -> (f64, f64) {
        match kind {
            Kind::Scalar => (out[0], 0.0),
            Kind::Constrained { ineq, .. } => {
                let mut v = 0.0f64;
                for (i, &c) in out[1..].iter().enumerate() {
                    if !c.is_finite() {
                        return (f64::INFINITY, f64::INFINITY);
                    }
                    let w = if i < ineq { -c } else { c.abs() };
                    // Not `max`, which may turn 0 into -0.
                    if w > v {
                        v = w;
                    }
                }
                (out[0], v)
            }
            Kind::Residuals => (out.iter().map(|r| r * r).sum(), 0.0),
        }
    }

    /// Evaluate at u (moved into the box first).  Gives +infinity, without a call, at a point that is
    /// not finite, and +infinity for any value that is not finite.
    pub(crate) fn at(&mut self, u: &mut [f64]) -> Result<f64, Stop> {
        self.clip(u);
        if u.iter().any(|v| !v.is_finite()) {
            if (self.cancel)() {
                return Err(Status::Cancelled);
            }
            for v in self.out.iter_mut() {
                *v = f64::NAN;
            }
            return Ok(f64::INFINITY);
        }
        self.to_full(u);
        if self.full.iter().any(|v| !v.is_finite()) {
            for v in self.out.iter_mut() {
                *v = f64::NAN;
            }
            return Ok(f64::INFINITY);
        }
        let r = self.noise.repeats;
        let mut sum = vec![0.0; self.buf.len()];
        for _ in 0..r {
            self.call()?;
            for (s, b) in sum.iter_mut().zip(&self.buf) {
                *s += *b;
            }
        }
        for (o, s) in self.out.iter_mut().zip(&sum) {
            *o = if r == 1 { *s } else { *s / f64::from(r) };
        }
        self.record()
    }

    fn record(&mut self) -> Result<f64, Stop> {
        let (mut f, mut v) = Self::reduce(self.kind, &self.out);
        if !f.is_finite() || !v.is_finite() {
            f = f64::INFINITY;
            v = if v.is_finite() { v } else { f64::INFINITY };
        }
        if self.trace.len() < self.trace_limit {
            self.trace.push(Evaluation { x: self.full.clone(), f, violation: v });
        }
        if f.is_finite() && self.full != self.best_x {
            self.others += 1;
        }
        if f.is_finite() && self.f_start.is_finite() {
            self.spread = self.spread.max((f - self.f_start).abs());
        }
        let ctol = if let Kind::Constrained { ctol, .. } = self.kind { ctol } else { 0.0 };
        let better = if f == f64::INFINITY {
            false
        } else if v <= ctol {
            self.best_v > ctol || f < self.best_f
        } else {
            v < self.best_v || (v == self.best_v && f < self.best_f)
        };
        if better {
            self.best_f = f;
            self.best_v = v;
            self.best_x.copy_from_slice(&self.full);
            self.best_out.copy_from_slice(&self.out);
        }
        if f.is_finite() && v <= ctol && self.target.is_some_and(|t| f <= t) {
            return Err(Status::Target);
        }
        Ok(f)
    }

    /// Evaluate the start and set up the noise test.  The outer error is a refusal.
    pub(crate) fn begin(&mut self, u: &mut [f64]) -> Result<Result<f64, Stop>, Error> {
        if (self.cancel)() {
            return Err(Error::Cancelled);
        }
        let first = self.at(u);
        self.f_start = self.best_f;
        match first {
            // Also in the middle of the repeats: there is no value yet.
            Err(Status::Cancelled) => return Err(Error::Cancelled),
            Ok(f) if f.is_infinite() => return Err(Error::StartNotFinite),
            Err(Status::EvalLimit) if self.best_f.is_infinite() => return Err(Error::BadOption("max_evals")),
            _ => {}
        }
        if first.is_err() {
            return Ok(first);
        }
        let level = match self.noise.level {
            NoiseLevel::Off => 0.0,
            NoiseLevel::Given(v) => v,
            NoiseLevel::Estimate(h) => match self.sample_noise(u, h) {
                Ok(v) => v,
                Err(s) => return Ok(Err(s)),
            },
        };
        self.noise_level = level;
        self.threshold = self.noise.factor * level / f64::from(self.noise.repeats).sqrt();
        Ok(first)
    }

    /// Seven points from u at spacing h (less if the box is small) along a diagonal that points into the box.
    pub(crate) fn noise_line(&self, u: &[f64], h: f64) -> Vec<Vec<f64>> {
        let n = u.len();
        let mut dir = vec![0.0; n];
        let mut step = shifted(h, -self.zoom);
        for i in 0..n {
            let (up, down) = (self.hi[i] - u[i], u[i] - self.lo[i]);
            let c = 1.0 / (n as f64).sqrt();
            dir[i] = if up >= down { c } else { -c };
            step = step.min(up.max(down) / (6.0 * c));
        }
        let point = |k: i32| {
            let mut w: Vec<f64> = u.iter().zip(&dir).map(|(a, d)| a + f64::from(k) * step * d).collect();
            self.clip(&mut w);
            w
        };
        (0..7).map(point).collect()
    }

    /// The noise level from seven single values near u.
    fn sample_noise(&mut self, u: &[f64], h: f64) -> Result<f64, Stop> {
        if u.is_empty() {
            return Ok(0.0);
        }
        let mut vals = Vec::with_capacity(7);
        for w in self.samples.take().unwrap_or_else(|| self.noise_line(u, h)) {
            self.to_full(&w);
            if self.full.iter().any(|v| !v.is_finite()) {
                return Ok(0.0);
            }
            self.call()?;
            let (f, _) = Self::reduce(self.kind, &self.buf);
            vals.push(f);
        }
        Ok(estimate_noise(&vals).map_or(0.0, |e| e.level))
    }

    /// Is the spread of these values no more than the noise?
    pub(crate) fn is_noise(&self, vals: &[f64]) -> bool {
        if self.threshold <= 0.0 || vals.len() < 2 {
            return false;
        }
        let a = vals.iter().fold(f64::INFINITY, |m, v| m.min(*v));
        let b = vals.iter().fold(f64::NEG_INFINITY, |m, v| m.max(*v));
        b - a <= self.threshold
    }

    /// Does a step of this length change every coordinate of u?
    pub(crate) fn resolved(&self, u: &[f64], step: f64) -> bool {
        u.iter().all(|v| v + step != *v && v - step != *v)
    }

    /// Does the run end at u, with this violation above `ctol`, while the best point (by the rule of `record`) is another one,
    /// farther than 100 radii away?  Then the result is not the point to which the run converged.
    pub(crate) fn strays(&mut self, u: &[f64], violation: f64, radius: f64) -> bool {
        let Kind::Constrained { ctol, .. } = self.kind else { return false };
        self.to_full(u);
        let far = 100.0 * shifted(radius, self.zoom);
        violation > ctol && self.free.iter().zip(&self.scale).any(|(&i, s)| ((self.full[i] - self.best_x[i]) / s).abs() > far)
    }

    pub(crate) fn next_iter(&mut self) -> Result<(), Stop> {
        if (self.cancel)() {
            return Err(Status::Cancelled);
        }
        if self.iters >= self.max_iters {
            return Err(Status::IterLimit);
        }
        self.iters += 1;
        Ok(())
    }

    /// After a whole iteration of a model method: tell the watcher.
    pub(crate) fn watched(&mut self) -> Result<(), Stop> {
        let Some(watch) = &mut self.watch else { return Ok(()) };
        let now = Progress { x: &self.best_x, f: self.best_f, violation: self.best_v, evals: self.evals, iters: self.iters };
        if watch(&now) { Err(Status::Stopped) } else { Ok(()) }
    }

    /// The same at the point u with the value f.
    pub(crate) fn watched_at(&mut self, u: &[f64], f: f64) -> Result<(), Stop> {
        if self.watch.is_none() {
            return Ok(());
        }
        self.to_full(u);
        let now = Progress { x: &self.full, f, violation: 0.0, evals: self.evals, iters: self.iters };
        if self.watch.as_mut().is_some_and(|w| w(&now)) { Err(Status::Stopped) } else { Ok(()) }
    }

    pub(crate) fn finish(self, mut status: Status) -> Outcome {
        // Differences and sums of squares below the normal range have lost their digits: comparing such values shows nothing.
        let least = f64::MIN_POSITIVE / f64::EPSILON;
        let fall = (self.f_start - self.best_f).abs();
        let tiny = |d: f64| d > 0.0 && d < least;
        let squares = self.kind == Kind::Residuals && self.best_f < least && self.best_out.iter().any(|r| *r != 0.0);
        if status == Status::Converged && (squares || tiny(fall) || tiny(self.spread)) && self.n() > 0 {
            status = Status::Stalled;
        }
        let values = match self.kind {
            Kind::Scalar => Vec::new(),
            Kind::Constrained { .. } => self.best_out[1..].to_vec(),
            Kind::Residuals => self.best_out,
        };
        Outcome {
            x: self.best_x,
            f: self.best_f,
            violation: self.best_v,
            values,
            status,
            evals: self.evals,
            iters: self.iters,
            restarts: self.restarts,
            f_start: self.f_start,
            radius: shifted(self.radius, self.zoom),
            noise_level: self.noise_level,
            trace: self.trace,
            directions: self.directions,
        }
    }
}

/// Root of a monotone function g on [a, b] where g(a) and g(b) have opposite signs (Illinois rule).
/// Returns a point of the final bracket with -tol <= g <= 0, or its end with g <= 0 when the bracket
/// cannot shrink any more.
pub(crate) fn root(a: f64, ga: f64, b: f64, gb: f64, tol: f64, g: &mut dyn FnMut(f64) -> Option<f64>) -> Option<f64> {
    // (point, value, weight of the value in the interpolation)
    let (mut p, mut q) = if ga <= 0.0 { ((a, ga, 1.0), (b, gb, 1.0)) } else { ((b, gb, 1.0), (a, ga, 1.0)) };
    let mut side = 0;
    for _ in 0..200 {
        if p.1 >= -tol || (q.0 - p.0).abs() <= 1e-15 * p.0.abs().max(q.0.abs()) {
            break;
        }
        // Aim at -tol/2, inside the side that is returned.
        let (u, v) = ((p.1 + 0.5 * tol) * p.2, (q.1 + 0.5 * tol) * q.2);
        let mut c = p.0 - u * (q.0 - p.0) / (v - u);
        if !(c > p.0.min(q.0) && c < p.0.max(q.0)) {
            c = 0.5 * (p.0 + q.0);
        }
        let gc = g(c)?;
        if gc <= 0.0 {
            p = (c, gc, 1.0);
            if side == 1 {
                q.2 *= 0.5;
            }
            side = 1;
        } else {
            q = (c, gc, 1.0);
            if side == -1 {
                p.2 *= 0.5;
            }
            side = -1;
        }
    }
    Some(p.0)
}
