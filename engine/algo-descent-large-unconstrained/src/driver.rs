//! Validation, evaluation with counting and scaling, the shared parts of the outer loops, and the final report.

use crate::linesearch::{search, Rules};
use crate::lines::reach;
use crate::subproblem::symmetric;
use crate::vecs::*;
use crate::*;

const EPS: f64 = f64::EPSILON;

/// A checked Hessian.
pub(crate) enum Mat {
    Dense(Vec<f64>),
    Sparse { ptr: Vec<usize>, idx: Vec<usize>, val: Vec<f64> },
}

impl Mat {
    fn new(h: Hessian, n: usize, fs: i32) -> Result<Mat, Error> {
        match h {
            Hessian::Dense(mut a) => {
                if n.checked_mul(n) != Some(a.len()) {
                    return Err(Error::BadHessian("wrong length"));
                }
                if !inf_norm(&a).is_finite() {
                    return Err(Error::BadHessian("not finite"));
                }
                if fs != 0 {
                    a.iter_mut().for_each(|v| *v = scale2(*v, -fs));
                }
                Ok(Mat::Dense(symmetric(&a, n)?))
            }
            Hessian::Sparse { ptr, idx, mut val } => {
                if ptr.len() != n + 1 || ptr[0] != 0 || ptr[n] != idx.len() || idx.len() != val.len() {
                    return Err(Error::BadHessian("wrong length"));
                }
                if ptr.windows(2).any(|w| w[0] > w[1]) || idx.iter().any(|&j| j >= n) {
                    return Err(Error::BadHessian("bad index"));
                }
                if !inf_norm(&val).is_finite() {
                    return Err(Error::BadHessian("not finite"));
                }
                if fs != 0 {
                    val.iter_mut().for_each(|v| *v = scale2(*v, -fs));
                }
                // symmetry: A u and A'u for one pseudo-random u
                let mut rng = Rng(3);
                let u: Vec<f64> = (0..n).map(|_| rng.sym()).collect();
                let (mut r, mut c, mut s) = (vec![0.0; n], vec![0.0; n], vec![0.0; n]);
                for i in 0..n {
                    for k in ptr[i]..ptr[i + 1] {
                        r[i] += val[k] * u[idx[k]];
                        c[idx[k]] += val[k] * u[i];
                        s[i] += val[k].abs();
                        s[idx[k]] += val[k].abs();
                    }
                }
                let big = inf_norm(&val);
                if (0..n).any(|i| (r[i] - c[i]).abs() > 1e-8 * big + 1e-12 * s[i]) {
                    return Err(Error::BadHessian("not symmetric"));
                }
                Ok(Mat::Sparse { ptr, idx, val })
            }
        }
    }
    pub fn apply(&self, v: &[f64], out: &mut [f64]) {
        match self {
            Mat::Dense(a) => {
                for (o, row) in out.iter_mut().zip(a.chunks_exact(v.len())) {
                    *o = dot(row, v);
                }
            }
            Mat::Sparse { ptr, idx, val } => {
                for (i, o) in out.iter_mut().enumerate() {
                    *o = (ptr[i]..ptr[i + 1]).map(|k| val[k] * v[idx[k]]).sum();
                }
            }
        }
    }
    /// As a dense matrix.
    pub fn dense(self, n: usize) -> Vec<f64> {
        match self {
            Mat::Dense(a) => a,
            Mat::Sparse { ptr, idx, val } => {
                let mut a = vec![0.0; n * n];
                for i in 0..n {
                    for k in ptr[i]..ptr[i + 1] {
                        a[i * n + idx[k]] += 0.5 * val[k];
                        a[idx[k] * n + i] += 0.5 * val[k];
                    }
                }
                a
            }
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub(crate) enum HvSource {
    Unknown,
    Product,
    Matrix,
    Differences,
}

/// The problem with counting and scaling: internal values are the caller's times 2^-fs.
pub(crate) struct Ev<'a> {
    pub p: &'a mut dyn Problem,
    pub n: usize,
    pub bounds: Option<&'a Bounds>,
    pub fs: i32,
    pub counts: Counts,
    pub checking: bool,
    pub source: HvSource,
    pub mat: Option<Mat>,
    pub cancel: Option<&'a dyn Fn() -> bool>,
    pub unbounded: bool,
    /// A value or gradient lost digits in the scaling (underflow or overflow).
    pub lossy: bool,
}

impl<'a> Ev<'a> {
    pub fn new(p: &'a mut dyn Problem, n: usize, bounds: Option<&'a Bounds>, cancel: Option<&'a dyn Fn() -> bool>) -> Self {
        Ev {
            p,
            n,
            bounds,
            fs: 0,
            counts: Counts::default(),
            checking: false,
            source: HvSource::Unknown,
            mat: None,
            cancel,
            unbounded: false,
            lossy: false,
        }
    }
    pub fn cancelled(&self) -> bool {
        self.cancel.is_some_and(|c| c())
    }
    fn took(&mut self, f: usize, g: usize) {
        if self.checking {
            self.counts.check_f += f;
            self.counts.check_g += g;
        } else {
            self.counts.f += f;
            self.counts.g += g;
        }
    }
    fn inner(&mut self, f: f64) -> f64 {
        if f < -1e300 {
            self.unbounded = true;
            self.lossy = true;
            return f64::NEG_INFINITY;
        }
        let v = scale2(f, -self.fs);
        self.lossy |= f.is_finite() && scale2(v, self.fs) != f;
        v
    }
    fn scale_g(&self, g: &mut [f64]) {
        if self.fs != 0 {
            g.iter_mut().for_each(|v| *v = scale2(*v, -self.fs));
        }
    }
    pub fn value(&mut self, x: &[f64]) -> f64 {
        self.took(1, 0);
        let f = self.p.value(x);
        self.inner(f)
    }
    fn inner_g(&mut self, g: &mut [f64]) {
        if self.fs != 0 {
            let mut lost = false;
            for v in g {
                let w = scale2(*v, -self.fs);
                lost |= v.is_finite() && scale2(w, self.fs) != *v;
                *v = w;
            }
            self.lossy |= lost;
        }
    }
    pub fn gradient(&mut self, x: &[f64], g: &mut [f64]) {
        self.took(0, 1);
        self.p.gradient(x, g);
        self.inner_g(g);
    }
    pub fn value_gradient(&mut self, x: &[f64], g: &mut [f64]) -> f64 {
        self.took(1, 1);
        let f = self.p.value_gradient(x, g);
        self.inner_g(g);
        self.inner(f)
    }
    /// Set the unit 2^fs of f from its value and gradient at the start and convert both.
    fn set_unit(&mut self, f: &mut f64, g: &mut [f64]) {
        let gm = inf_norm(g);
        if gm > 0.0 && f.is_finite() {
            // within 2^+-800 the squares of the scaled gradient can be formed; f must not overflow
            self.fs = exponent(gm).clamp(-800, 800);
            if *f != 0.0 {
                self.fs = self.fs.max(exponent(*f) - 900);
            }
            self.inner_g(g);
            *f = self.inner(*f);
        }
    }
    pub fn hessian(&mut self, x: &[f64]) -> Result<Option<Mat>, Error> {
        match self.p.hessian(x) {
            None => Ok(None),
            Some(h) => {
                self.counts.h += 1;
                Mat::new(h, self.n, self.fs).map(Some)
            }
        }
    }
    pub fn clip(&self, x: &mut [f64]) {
        if let Some(b) = self.bounds {
            for i in 0..x.len() {
                x[i] = x[i].max(b.lower[i]).min(b.upper[i]);
            }
        }
    }
    /// Get ready for products at a new point.
    pub fn at_new_point(&mut self, x: &[f64]) -> Result<(), Error> {
        if self.source == HvSource::Matrix {
            self.mat = self.hessian(x)?;
            if self.mat.is_none() {
                return Err(Error::HessianMissing);
            }
        }
        Ok(())
    }
    /// Find out how products can be had. `x` is the current point.
    pub fn find_source(&mut self, x: &[f64]) -> Result<(), Error> {
        if self.source != HvSource::Unknown {
            return Ok(());
        }
        let mut v = vec![0.0; self.n];
        v[0] = 1.0;
        let mut out = vec![0.0; self.n];
        if self.p.hess_vec(x, &v, &mut out) {
            self.took_hv();
            self.source = HvSource::Product;
        } else if let Some(m) = self.hessian(x)? {
            self.mat = Some(m);
            self.source = HvSource::Matrix;
        } else {
            self.source = HvSource::Differences;
        }
        Ok(())
    }
    fn took_hv(&mut self) {
        if self.checking {
            self.counts.check_hv += 1;
        } else {
            self.counts.hv += 1;
        }
    }
    /// out := H(x) v, g the gradient at x. `false`: not available or not finite.
    pub fn hv(&mut self, x: &[f64], g: &[f64], v: &[f64], out: &mut [f64]) -> bool {
        self.took_hv();
        let ok = match self.source {
            HvSource::Product => {
                let ok = self.p.hess_vec(x, v, out);
                self.scale_g(out);
                ok
            }
            HvSource::Matrix => match &self.mat {
                Some(m) => {
                    m.apply(v, out);
                    true
                }
                None => false,
            },
            _ => self.difference(x, g, v, out),
        };
        ok && inf_norm(out).is_finite()
    }
    fn difference(&mut self, x: &[f64], g: &[f64], v: &[f64], out: &mut [f64]) -> bool {
        let vn = inf_norm(v);
        if vn == 0.0 {
            out.fill(0.0);
            return true;
        }
        let mut t = EPS.sqrt() * inf_norm(x).max(1.0) / vn;
        if let Some(b) = self.bounds {
            // the direction with more room
            let (mut fwd, mut bwd) = (f64::INFINITY, f64::INFINITY);
            for i in 0..x.len() {
                let (up, dn) = (b.upper[i] - x[i], x[i] - b.lower[i]);
                if v[i] > 0.0 {
                    fwd = fwd.min(up / v[i]);
                    bwd = bwd.min(dn / v[i]);
                } else if v[i] < 0.0 {
                    fwd = fwd.min(dn / -v[i]);
                    bwd = bwd.min(up / -v[i]);
                }
            }
            if fwd < t && bwd > fwd {
                t = -t.min(bwd);
            } else {
                t = t.min(fwd);
            }
            if t.abs() * vn < 1e-12 * inf_norm(x).max(1.0) {
                return false;
            }
        }
        let mut y: Vec<f64> = x.iter().zip(v).map(|(a, b)| a + t * b).collect();
        self.clip(&mut y);
        if !inf_norm(&y).is_finite() {
            return false;
        }
        self.gradient(&y, out);
        for (o, gi) in out.iter_mut().zip(g) {
            *o = (*o - gi) / t;
        }
        true
    }
    /// Internal value -> the caller's.
    pub fn outer(&self, v: f64) -> f64 {
        scale2(v, self.fs)
    }
}

pub(crate) enum Move {
    Done { s: Vec<f64>, y: Vec<f64>, sy: f64, alpha: f64, slope: f64 },
    Failed { change: f64 },
    Stop(Status),
}

/// The state of a run.
pub(crate) struct Run<'a, 'h> {
    pub ev: Ev<'a>,
    pub opt: &'a Options,
    #[allow(clippy::type_complexity)]
    pub callback: Option<&'h mut dyn FnMut(&Iterate) -> bool>,
    pub x: Vec<f64>,
    pub f: f64,
    pub g: Vec<f64>,
    pub iterations: usize,
    pub log: Vec<Step>,
    pub x_cap: f64,
    /// Largest component of the first gradient, without those that only push against a bound.
    pub g0: f64,
    pub warm: WarmStart,
    /// Length of the last step.
    pub moved: Option<f64>,
}

impl Run<'_, '_> {
    /// First trial length along a direction without a length of its own: the last step's, or the one of `reach`.
    pub fn trial_length(&self) -> f64 {
        let r = reach(&self.x);
        // (never so short that x + d rounds to x)
        self.moved.map_or(r, |s| s.clamp(1e-10 * r, r))
    }

    pub fn pg_norm(&self) -> f64 {
        let v = match self.ev.bounds {
            None => inf_norm(&self.g),
            Some(b) => {
                let mut m = 0.0f64;
                for i in 0..self.x.len() {
                    // in the caller's units, where the box and g are compared
                    let v = pg1(self.x[i], self.ev.outer(self.g[i]), b.lower[i], b.upper[i]).abs();
                    if v.is_nan() {
                        return v;
                    }
                    m = m.max(v);
                }
                return m;
            }
        };
        self.ev.outer(v)
    }

    pub fn small_gradient(&self) -> bool {
        self.pg_norm() <= self.opt.gtol
    }

    /// Limits that are looked at before an iteration.
    pub fn may_go_on(&self) -> Option<Status> {
        if self.small_gradient() {
            Some(Status::GradientSmall)
        } else if self.ev.cancelled() {
            Some(Status::Cancelled)
        } else if self.iterations >= self.opt.max_iterations {
            Some(Status::IterationLimit)
        } else if self.ev.counts.f >= self.opt.max_evaluations {
            Some(Status::EvaluationLimit)
        } else {
            None
        }
    }

    /// Bookkeeping after the state moved by `s` from the value `f_old`.
    pub fn stepped(&mut self, f_old: f64, s: &[f64], mut step: Step) -> Option<Status> {
        self.iterations += 1;
        self.moved = Some(norm2(s));
        if self.opt.keep_log {
            step.f_old = self.ev.outer(step.f_old);
            step.f_new = self.ev.outer(step.f_new);
            step.slope_old = self.ev.outer(step.slope_old);
            step.slope_new = self.ev.outer(step.slope_new);
            step.sy = self.ev.outer(step.sy);
            self.log.push(step);
        }
        let pg_norm = self.pg_norm();
        if let Some(cb) = self.callback.as_mut() {
            let it = Iterate { iteration: self.iterations, x: &self.x, f: scale2(self.f, self.ev.fs), pg_norm };
            if !cb(&it) {
                return Some(if pg_norm <= self.opt.gtol { Status::GradientSmall } else { Status::Stopped });
            }
        }
        if pg_norm <= self.opt.gtol {
            return Some(Status::GradientSmall);
        }
        let xn = inf_norm(&self.x);
        if self.ev.unbounded || xn > self.x_cap {
            return Some(Status::Unbounded);
        }
        let size = f_old.abs().max(self.f.abs()).max(scale2(1.0, -self.ev.fs));
        if self.opt.ftol > 0.0 && (f_old - self.f).abs() <= self.opt.ftol * size {
            return Some(Status::FunctionConverged);
        }
        if self.opt.xtol > 0.0 && inf_norm(s) <= self.opt.xtol * xn.max(1.0) {
            return Some(Status::StepSmall);
        }
        None
    }

    /// Is a change of f of this size lost in rounding? (Infinite: no trial gave evidence.)
    pub fn is_noise(&self, change: f64) -> bool {
        change <= 100.0 * self.opt.noise.max(EPS) * self.f.abs()
    }

    /// Line search from x along d with slope g'd = s0 < 0. `target`: the exact point for the step 1.
    pub fn line_step(&mut self, d: &[f64], s0: f64, first: f64, target: Option<&[f64]>, c2: f64, store_rule: bool) -> (Move, Option<Status>) {
        let n = self.x.len();
        let mut longest = self.opt.max_step / norm2(d);
        if let Some(b) = self.ev.bounds {
            for i in 0..n {
                if d[i] > 0.0 {
                    longest = longest.min((b.upper[i] - self.x[i]) / d[i]);
                } else if d[i] < 0.0 {
                    longest = longest.min((b.lower[i] - self.x[i]) / d[i]);
                }
            }
            if target.is_some() {
                longest = longest.max(1.0f64.min(self.opt.max_step / norm2(d)));
            }
        }
        if !(longest > 0.0) {
            return (Move::Failed { change: f64::INFINITY }, None);
        }
        // (one call is kept back: the best point may have to be evaluated again)
        let left = self.opt.max_evaluations.saturating_sub(self.ev.counts.f + 1).max(1);
        let rules = Rules { c1: self.opt.c1, c2, noise: self.opt.noise, max_evaluations: left.min(40) };
        let mut xt = vec![0.0; n];
        let mut gt = vec![0.0; n];
        let last = std::cell::Cell::new(0.0);
        // did any trial point with a finite f differ from x?
        let moved = std::cell::Cell::new(false);
        let (x, ev, f0) = (&self.x, &mut self.ev, self.f);
        let mut phi = |a: f64| -> Option<(f64, f64)> {
            if ev.cancelled() {
                return None;
            }
            match target {
                Some(t) if a == 1.0 => xt.copy_from_slice(t),
                _ => {
                    for i in 0..n {
                        xt[i] = x[i] + a * d[i];
                    }
                    if let Some(b) = ev.bounds {
                        for i in 0..n {
                            if d[i] > 0.0 && (b.upper[i] - x[i]) / d[i] <= a {
                                xt[i] = b.upper[i];
                            } else if d[i] < 0.0 && (b.lower[i] - x[i]) / d[i] <= a {
                                xt[i] = b.lower[i];
                            }
                        }
                    }
                }
            }
            ev.clip(&mut xt);
            last.set(a);
            if !inf_norm(&xt).is_finite() {
                // (the caller never sees such a point)
                gt.fill(f64::NAN);
                return Some((f64::NAN, f64::NAN));
            }
            let f = ev.value_gradient(&xt, &mut gt);
            moved.set(moved.get() || f.is_finite() && xt != *x);
            Some((f, dot(&gt, d)))
        };
        let Some(r) = search(&mut phi, f0, s0, first, longest, &rules) else {
            return (Move::Stop(Status::Cancelled), None);
        };
        if r.unbounded {
            // the point is returned: f there is what shows the status
            if inf_norm(&gt).is_finite() {
                self.x = xt;
                self.g = gt;
                self.f = r.f;
            }
            return (Move::Stop(Status::Unbounded), None);
        }
        let Some(kind) = r.kind else {
            if self.ev.counts.f + 1 >= self.opt.max_evaluations {
                return (Move::Stop(Status::EvaluationLimit), None);
            }
            return (Move::Failed { change: if moved.get() { r.change } else { f64::INFINITY } }, None);
        };
        if last.get() != r.alpha && phi(r.alpha).is_none() {
            return (Move::Stop(Status::Cancelled), None);
        }
        if !inf_norm(&gt).is_finite() {
            return (Move::Failed { change: r.change }, None);
        }
        let s: Vec<f64> = xt.iter().zip(&self.x).map(|(a, b)| a - b).collect();
        if inf_norm(&s) == 0.0 {
            return (Move::Failed { change: if moved.get() { r.change } else { f64::INFINITY } }, None);
        }
        let y: Vec<f64> = gt.iter().zip(&self.g).map(|(a, b)| a - b).collect();
        let sy = dot(&s, &y);
        // sy must stand out from the rounding of the two gradients in y = g - g_old; this doesn't depend on any unit
        let lost: f64 = (0..n).map(|i| s[i].abs() * (gt[i].abs() + self.g[i].abs())).sum();
        let stored = store_rule && sy > 4.0 * EPS * lost && sy.is_finite();
        self.x = xt;
        self.g = gt;
        self.f = r.f;
        let step =
            Step { kind, f_old: f0, f_new: r.f, slope_old: s0, slope_new: r.slope, alpha: r.alpha, sy, stored };
        let st = self.stepped(f0, &s, step);
        (Move::Done { s, y, sy: if stored { sy } else { 0.0 }, alpha: r.alpha, slope: s0 }, st)
    }

    /// The change of f a little way down the gradient: evidence when a method has no trial point of its own.
    pub fn probe(&mut self) -> f64 {
        let g = inward(&self.x, &self.g, self.ev.bounds);
        let t = 1e-7 * reach(&self.x) / norm2(&g);
        let mut xt: Vec<f64> = self.x.iter().zip(&g).map(|(x, g)| x - t * g).collect();
        self.ev.clip(&mut xt);
        if xt == self.x || !inf_norm(&xt).is_finite() {
            return f64::INFINITY;
        }
        let was = self.ev.unbounded;
        let c = (self.ev.value(&xt) - self.f).abs();
        self.ev.unbounded = was;
        if c.is_nan() { f64::INFINITY } else { c }
    }

    /// No acceptable step was found; `change`: of f in the last trials, infinite without one. `probe`: look at f once more.
    pub fn failure(&mut self, change: f64, probe: bool) -> Status {
        // (at a bound that holds the point back the gradient itself doesn't fall)
        let fallen = inf_norm(&inward(&self.x, &self.g, self.ev.bounds)) <= 1e-8 * self.g0;
        let mut change = change;
        if probe && !fallen {
            if self.ev.counts.f >= self.opt.max_evaluations {
                return Status::EvaluationLimit;
            }
            change = self.probe().max(if change.is_finite() { change } else { 0.0 });
        }
        if fallen || self.is_noise(change) { Status::NoProgress } else { Status::LineSearchFailed }
    }
}

/// g without the components that push x against a bound it lies on.
pub(crate) fn inward(x: &[f64], g: &[f64], bounds: Option<&Bounds>) -> Vec<f64> {
    let mut v = g.to_vec();
    if let Some(b) = bounds {
        for i in 0..v.len() {
            if g[i] > 0.0 && x[i] == b.lower[i] || g[i] < 0.0 && x[i] == b.upper[i] {
                v[i] = 0.0;
            }
        }
    }
    v
}

fn check_options(o: &Options) -> Result<(), Error> {
    let nonneg = |v: f64| v >= 0.0 && v.is_finite();
    let bad = |c: bool, name| if c { Ok(()) } else { Err(Error::BadOption(name)) };
    bad(nonneg(o.gtol), "gtol")?;
    bad(nonneg(o.ftol), "ftol")?;
    bad(nonneg(o.xtol), "xtol")?;
    bad(nonneg(o.noise) && o.noise < 0.1, "noise")?;
    bad(o.c1 > 0.0 && o.c1 < 0.5, "c1")?;
    let c2 = o.c2.unwrap_or(0.9);
    bad(c2 > o.c1 && c2 < 1.0, "c2")?;
    bad(o.max_step > 0.0, "max_step")?;
    bad(o.memory >= 1, "memory")?;
    bad(o.max_radius > 0.0 && o.max_radius.is_finite(), "max_radius")?;
    bad(o.initial_radius.is_none_or(|r| r > 0.0 && r <= o.max_radius), "initial_radius")?;
    bad(o.x_limit > 1.0, "x_limit")?;
    bad(o.inner_steps != Some(0), "inner_steps")?;
    bad(o.second_steps >= 1, "second_steps")
}

/// Working memory in numbers, or `TooLarge`.
fn check_memory(n: usize, o: &Options, matrix: bool) -> Result<(), Error> {
    let m = o.memory;
    let nn = || n.checked_mul(n);
    let need = match o.method {
        Method::TrustExact | Method::TrustDogleg => nn().and_then(|v| v.checked_mul(6)),
        Method::Cubic if matrix => nn().and_then(|v| v.checked_mul(6)),
        Method::Bfgs => nn(),
        Method::Lbfgs => m.checked_mul(2).and_then(|v| v.checked_add(8)?.checked_mul(n)),
        Method::LbfgsB => m.checked_mul(2).and_then(|v| v.checked_add(12)?.checked_mul(n)),
        _ => n.checked_mul(16),
    };
    match need {
        Some(v) if v <= o.max_doubles && fits(v) => Ok(()),
        _ => Err(Error::TooLarge),
    }
}

/// Does a pair of the warm start have s'y > 0 beyond rounding? Judged after scaling, so that no unit matters.
fn curved(s: &[f64], y: &[f64]) -> bool {
    let (sm, ym) = (inf_norm(s), inf_norm(y));
    if !(sm.is_finite() && ym.is_finite()) {
        return false;
    }
    let (es, ey) = (exponent(sm), exponent(ym));
    let (mut sy, mut size) = (0.0, 0.0);
    for (a, b) in s.iter().zip(y) {
        let t = scale2(*a, -es) * scale2(*b, -ey);
        sy += t;
        size += t.abs();
    }
    sy > EPS * size
}

/// Minimise `problem` from `x0`; see SPEC.md.
pub fn minimize(
    problem: &mut dyn Problem,
    x0: &[f64],
    bounds: Option<&Bounds>,
    options: &Options,
    hooks: Hooks,
) -> Result<Report, Error> {
    let n = problem.dim();
    if n == 0 || x0.len() != n {
        return Err(Error::Dimension);
    }
    if !inf_norm(x0).is_finite() {
        return Err(Error::NonFiniteInput);
    }
    check_options(options)?;
    let bounded = matches!(options.method, Method::LbfgsB | Method::ProjectedNewton);
    if let Some(b) = bounds {
        if b.lower.len() != n || b.upper.len() != n {
            return Err(Error::Dimension);
        }
        for i in 0..n {
            let (l, u) = (b.lower[i], b.upper[i]);
            if !(l <= u) || l == f64::INFINITY || u == f64::NEG_INFINITY {
                return Err(Error::BadBounds(i));
            }
        }
        if !bounded {
            return Err(Error::BoundsUnsupported);
        }
    }
    check_memory(n, options, false)?;
    if let Some(w) = &options.warm {
        let ok = w.radius.is_none_or(|r| r > 0.0 && r.is_finite())
            && w.sigma.is_none_or(|r| r > 0.0 && r.is_finite())
            && w.inverse.as_ref().is_none_or(|h| n.checked_mul(n) == Some(h.len()) && inf_norm(h).is_finite())
            && w.pairs.iter().all(|(s, y)| {
                s.len() == n && y.len() == n && curved(s, y)
            });
        if !ok {
            return Err(Error::BadWarmStart);
        }
    }
    let Hooks { callback, cancel } = hooks;
    let mut ev = Ev::new(problem, n, bounds, cancel);
    let mut x = x0.to_vec();
    ev.clip(&mut x);
    let start_projected = x != x0;
    let mut g = vec![0.0; n];
    let mut f = ev.value_gradient(&x, &mut g);
    if !inf_norm(&g).is_finite() || !(f.is_finite() || ev.unbounded) {
        return Err(Error::NonFiniteStart);
    }
    ev.set_unit(&mut f, &mut g);
    let x_cap = options.x_limit * inf_norm(&x).max(1.0);
    let g0 = inf_norm(&inward(&x, &g, bounds));
    let mut run = Run {
        ev,
        opt: options,
        callback,
        x,
        f,
        g0,
        g,
        iterations: 0,
        log: Vec::new(),
        x_cap,
        warm: WarmStart::default(),
        moved: None,
    };
    let mut check = None;
    let mut status = None;
    if run.ev.unbounded {
        run.f = f64::NEG_INFINITY;
        status = Some(Status::Unbounded);
    } else if options.check_gradient {
        let c = checks::gradient(&mut run.ev, &run.x, run.f, &run.g, options.check_components);
        if !c.ok {
            status = Some(Status::WrongGradient);
        }
        check = Some(c);
    }
    let mut status = match status {
        Some(s) => s,
        None => match options.method {
            Method::TrustExact | Method::TrustSteihaug | Method::TrustLanczos | Method::TrustDogleg => {
                trust::trust_region(&mut run)?
            }
            Method::Cubic => trust::cubic(&mut run)?,
            Method::LbfgsB => bounds::lbfgsb(&mut run)?,
            Method::ProjectedNewton => bounds::projected_newton(&mut run)?,
            _ => lines::line_methods(&mut run)?,
        },
    };
    if matches!(status, Status::NoProgress | Status::LineSearchFailed) {
        let c = checks::gradient(&mut run.ev, &run.x, run.f, &run.g, options.check_components);
        if !c.ok {
            status = Status::LineSearchFailed;
        }
        check = Some(c);
    }
    let second = if matches!(status, Status::Cancelled | Status::Unbounded | Status::WrongGradient) {
        checks::unchecked()
    } else {
        checks::second_order(&mut run)
    };
    let active = (0..n)
        .map(|i| match bounds {
            Some(b) if run.x[i] == b.lower[i] => -1,
            Some(b) if run.x[i] == b.upper[i] => 1,
            _ => 0,
        })
        .collect();
    let fs = run.ev.fs;
    let (mut f, mut g, mut pg_norm) = (scale2(run.f, fs), run.g.iter().map(|v| scale2(*v, fs)).collect::<Vec<_>>(), run.pg_norm());
    if run.ev.lossy {
        // some scaled number was inexact: report what the caller's code gives at x
        let mut g1 = vec![0.0; n];
        let f1 = run.ev.p.value_gradient(&run.x, &mut g1);
        run.ev.counts.check_f += 1;
        run.ev.counts.check_g += 1;
        if f1.is_finite() && inf_norm(&g1).is_finite() {
            (f, g) = (f1, g1);
            pg_norm = projected_gradient(&run.x, &g, bounds).map_or(pg_norm, |p| inf_norm(&p));
            if status == Status::GradientSmall && pg_norm > options.gtol {
                status = Status::NoProgress;
            }
        }
    }
    let mut warm = run.warm;
    if fs != 0 {
        warm.sigma = warm.sigma.map(|s| scale2(s, fs));
        for (_, y) in warm.pairs.iter_mut() {
            y.iter_mut().for_each(|v| *v = scale2(*v, fs));
        }
        if let Some(h) = warm.inverse.as_mut() {
            h.iter_mut().for_each(|v| *v = scale2(*v, -fs));
        }
    }
    // (a part that a later run would refuse is of no use: a radius shrunk to 0, a number lost in the caller's unit)
    let usable = |v: &f64| *v > 0.0 && v.is_finite();
    warm.radius = warm.radius.filter(usable);
    warm.sigma = warm.sigma.filter(usable);
    warm.pairs.retain(|(s, y)| curved(s, y));
    warm.inverse = warm.inverse.filter(|h| inf_norm(h).is_finite());
    Ok(Report {
        f,
        g,
        x: run.x,
        pg_norm,
        status,
        iterations: run.iterations,
        counts: run.ev.counts,
        active,
        start_projected,
        hv_by_differences: run.ev.source == HvSource::Differences,
        second,
        gradient_check: check,
        log: run.log,
        warm,
    })
}
