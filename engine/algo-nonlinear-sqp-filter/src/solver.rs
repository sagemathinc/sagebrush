//! The iteration: trust region, filter, second-order correction and restoration phase.

use crate::filter::{slack, Filter};
use crate::linalg::{axpy, curved, dot, inf, less_jt, mul, poll};
use crate::model::{kkt, kkt_restoration, signed, tame, violations, Answer, Frame, Kkt, Point, Step};
use crate::{Bounds, Callback, Cancel, Counts, Error, Fail, Hessian, Infeasibility, Kind, Limit, Nlp, Options, Record, Residuals, Side, Solution, Status, Warm};

/// f, or h in the restoration phase, has to fall by this part of the predicted decrease
pub const SIGMA: f64 = 0.1;
/// f has to fall if the predicted decrease is more than SWITCH h^2
pub const SWITCH: f64 = 1e-4;
/// the iteration ends when the radius is below this
pub const DELTA_MIN: f64 = 1e-20;
/// f below this at a point that meets the constraints ends the iteration
pub const OBJECTIVE_LIMIT: f64 = -1e20;

/// after an accepted step the radius is at least this times max(1, |x|)
const RESET: f64 = 1e-6;
const DELTA_MAX: f64 = 1e20;
/// so many steps in a row that change f or h by no more than rounding errors end the iteration
const IDLE: usize = 20;

/// for `strict`, a multiplier counts as nonzero if its term in the gradient is more than CLEAR (1 + |f'|)
const CLEAR: f64 = 1e-6;

/// Why the iteration ends early.
enum Halt {
    Callback(Callback),
    Error(Error),
}

impl From<Error> for Halt {
    fn from(e: Error) -> Self {
        Halt::Error(e)
    }
}

/// The callbacks, counted and with their values checked. `None`: not defined there.
struct Calls<'a> {
    nlp: &'a mut dyn Nlp,
    b: &'a Bounds<'a>,
    counts: Counts,
    cancel: Cancel<'a>,
}

fn checked(r: Result<(), Fail>, v: &[f64], who: Callback) -> Result<bool, Halt> {
    match r {
        Err(Fail::Stop) => Err(Halt::Callback(who)),
        Err(Fail::Undefined) => Ok(false),
        Ok(()) => Ok(v.iter().all(|t| t.is_finite())),
    }
}

impl Calls<'_> {
    fn objective(&mut self, x: &[f64]) -> Result<Option<f64>, Halt> {
        poll(self.cancel)?;
        self.counts.objective += 1;
        let mut f = 0.0;
        let r = self.nlp.objective(x).map(|v| f = v);
        Ok(checked(r, &[f], Callback::Objective)?.then_some(f))
    }

    /// c and h
    fn constraints(&mut self, x: &[f64]) -> Result<Option<(Vec<f64>, f64)>, Halt> {
        let mut c = vec![0.0; self.b.cl.len()];
        if c.is_empty() {
            return Ok(Some((c, 0.0)));
        }
        poll(self.cancel)?;
        self.counts.constraints += 1;
        let r = self.nlp.constraints(x, &mut c);
        if !checked(r, &c, Callback::Constraints)? {
            return Ok(None);
        }
        let h: f64 = violations(&c, self.b.cl, self.b.cu).sum();
        Ok(h.is_finite().then_some((c, h)))
    }

    fn gradient(&mut self, x: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        poll(self.cancel)?;
        self.counts.gradient += 1;
        let mut g = vec![0.0; x.len()];
        let r = self.nlp.gradient(x, &mut g);
        Ok(checked(r, &g, Callback::Gradient)?.then_some(g))
    }

    fn jacobian(&mut self, x: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        let mut j = vec![0.0; x.len() * self.b.cl.len()];
        if j.is_empty() {
            return Ok(Some(j));
        }
        poll(self.cancel)?;
        self.counts.jacobian += 1;
        let r = self.nlp.jacobian(x, &mut j);
        Ok(checked(r, &j, Callback::Jacobian)?.then_some(j))
    }

    fn hessian(&mut self, x: &[f64], sigma: f64, y: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        poll(self.cancel)?;
        self.counts.hessian += 1;
        let n = x.len();
        let mut w = vec![0.0; n * n];
        let r = self.nlp.hessian(x, sigma, y, &mut w);
        if !checked(r, &w, Callback::Hessian)? {
            return Ok(None);
        }
        let big = inf(&w);
        for i in 0..n {
            for j in 0..i {
                let (a, b) = (0.5 * w[i * n + j], 0.5 * w[j * n + i]);
                if (a - b).abs() > 0.5e-10 * big {
                    return Err(Halt::Callback(Callback::Hessian));
                }
                if a != b {
                    w[i * n + j] = a + b;
                    w[j * n + i] = a + b;
                }
            }
        }
        Ok(Some(w))
    }
}

/// B := B - Bss'B/s'Bs + rr'/s'r with Powell's r = t q + (1 - t) Bs, t = 1 if s'q >= 0.2 s'Bs, else 0.8 s'Bs/(s'Bs - s'q).
/// Before the first update B is scaled to q'q/s'q, if that is positive.
pub fn bfgs(w: &mut Vec<f64>, s: &[f64], q: &[f64], first: bool) {
    let n = s.len();
    let sq = dot(s, q);
    if first {
        let t = dot(q, q) / sq;
        if t > 1e-8 && t < 1e8 {
            identity(w, n, t);
        }
    }
    let bs = mul(w, s);
    let sbs = dot(s, &bs);
    let t = if sq >= 0.2 * sbs { 1.0 } else { 0.8 * sbs / (sbs - sq) };
    let r: Vec<f64> = q.iter().zip(&bs).map(|(q, b)| t * q + (1.0 - t) * b).collect();
    let sr = dot(s, &r);
    if !(sbs > 0.0 && sr > 0.0) {
        return;
    }
    let mut v = w.clone();
    for i in 0..n {
        for j in 0..=i {
            let e = v[i * n + j] - bs[i] / sbs * bs[j] + r[i] / sr * r[j];
            v[i * n + j] = e;
            v[j * n + i] = e;
        }
    }
    if v.iter().all(|e| e.is_finite()) {
        *w = v;
    } else {
        identity(w, n, 1.0);
    }
}

fn identity(w: &mut Vec<f64>, n: usize, t: f64) {
    w.clear();
    w.resize(n * n, 0.0);
    w.iter_mut().step_by(n + 1).for_each(|v| *v = t);
}

fn moved(x: &[f64], d: &[f64], b: &Bounds) -> Vec<f64> {
    x.iter().zip(d).zip(b.xl.iter().zip(b.xu)).map(|((x, d), (l, u))| (x + d).max(*l).min(*u)).collect()
}

struct Run<'a> {
    calls: Calls<'a>,
    b: &'a Bounds<'a>,
    opt: &'a Options,
    p: Point,
    y: Vec<f64>,
    w: Vec<f64>,
    active: Vec<(usize, Side)>,
    filter: Filter,
    history: Vec<Record>,
    radius: f64,
    /// updates of the BFGS matrix so far
    updates: usize,
    /// accepted steps in a row whose predicted decrease is no more than rounding errors
    idle: usize,
}

/// After a phase.
enum Next {
    Restore,
    Optimise,
    End(Status),
}

impl Run<'_> {
    fn measure(&self, y: &[f64]) -> Kkt {
        kkt(&self.p.x, &self.p.c, &self.p.g, &self.p.j, y, self.b, self.goal(), self.opt.tol_comp)
    }

    /// largest residual of the gradient at the end
    fn goal(&self) -> f64 {
        self.opt.tol_stat * (1.0 + inf(&self.p.g))
    }

    fn converged(&self, y: &[f64]) -> bool {
        let k = self.measure(y);
        let o = self.opt;
        k.stationarity <= self.goal() && k.violation <= o.tol_feas && k.complementarity <= o.tol_comp
    }

    /// Rows that contradict each other by no more than this count as compatible, in both phases.
    fn widen(&self) -> f64 {
        0.1 * self.opt.tol_feas
    }

    fn violation(&self) -> f64 {
        violations(&self.p.c, self.b.cl, self.b.cu).fold(0.0, f64::max)
    }

    /// What rounding errors of the constraints may hide in h.
    fn grain(&self) -> f64 {
        self.p.c.iter().zip(violations(&self.p.c, self.b.cl, self.b.cu)).filter(|t| t.1 > 0.0).map(|(c, v)| slack(*c, v)).sum()
    }

    /// One more trial step, or the end.
    fn count(&mut self) -> Option<Status> {
        if self.calls.counts.iterations >= self.opt.max_iter {
            return Some(Status::Limit(Limit::Iterations));
        }
        self.calls.counts.iterations += 1;
        None
    }

    fn shrink(&mut self, step: f64) -> Option<Status> {
        self.radius = 0.5 * if step > 0.0 { self.radius.min(step) } else { self.radius };
        (self.radius < DELTA_MIN).then_some(Status::Stalled)
    }

    fn enlarge(&mut self, step: f64) {
        if step >= 0.999_999 * self.radius {
            self.radius *= 2.0;
        }
        self.radius = self.radius.max(RESET * inf(&self.p.x).max(1.0)).min(DELTA_MAX);
    }

    fn record(&mut self, kind: Kind, predicted: f64, step: f64, radius: f64, corrected: bool) {
        if !self.opt.history {
            self.history.clear();
        }
        self.history.push(Record { kind, h: self.p.h, f: self.p.f, predicted, step, radius, corrected, entries: self.filter.entries.len() });
    }

    /// Hessian of the Lagrangian at x, exact
    fn exact(&mut self, x: &[f64], y: &[f64]) -> Result<Option<Vec<f64>>, Halt> {
        self.calls.hessian(x, 1.0, y)
    }

    /// The step's subproblem: with the previous active set if that solves it, else by the active-set solver.
    fn step(&mut self) -> Result<Answer, Halt> {
        let cancel = self.calls.cancel;
        let frame = Frame::new(&self.p, self.b, self.radius);
        if let Some(s) = frame.reuse(&self.w, &self.active, cancel)? {
            self.calls.counts.reused += 1;
            return Ok(Answer::Step(s));
        }
        let widen = self.widen();
        let first = frame.solve(&self.w, widen, &mut self.calls.counts, cancel)?;
        match first {
            Answer::Failed => {}
            Answer::Step(Step { sure: false, predicted, ref d, .. }) if predicted <= 0.0 && inf(d) <= 1e-8 * self.radius => {}
            _ => return Ok(first),
        }
        Ok(frame.solve(&tame(&self.w, self.p.x.len()), widen, &mut self.calls.counts, cancel)?)
    }

    /// Tries x + d. True if it was accepted.
    fn attempt(&mut self, s: &Step, d: &[f64], corrected: bool, bent: &mut Option<Vec<f64>>) -> Result<bool, Halt> {
        let x = moved(&self.p.x, d, self.b);
        let Some((c, h)) = self.calls.constraints(&x)? else { return Ok(false) };
        if h > 0.0 {
            *bent = Some(c.clone());
        }
        // f is not needed where h alone refuses the point
        if h > self.filter.upper {
            return Ok(false);
        }
        let Some(f) = self.calls.objective(&x)? else { return Ok(false) };
        let descent = s.predicted > SWITCH * self.p.h * self.p.h || self.p.h == 0.0;
        if !self.filter.accepts(h, f, Some((self.p.h, self.p.f))) || descent && !(self.p.f - f >= SIGMA * s.predicted - slack(f, self.p.f)) {
            return Ok(false);
        }
        let (Some(g), Some(j)) = (self.calls.gradient(&x)?, self.calls.jacobian(&x)?) else { return Ok(false) };
        let mut y = s.y.clone();
        signed(&mut y, self.b);
        let next = Point { x, f, c, h, g, j };
        if self.opt.hessian == Hessian::Exact {
            let Some(w) = self.exact(&next.x, &y)? else { return Ok(false) };
            self.w = w;
        } else {
            let mut q = less_jt(&next.g, &next.j, &y);
            axpy(-1.0, &less_jt(&self.p.g, &self.p.j, &y), &mut q);
            let e: Vec<f64> = next.x.iter().zip(&self.p.x).map(|(a, b)| a - b).collect();
            bfgs(&mut self.w, &e, &q, self.updates == 0);
            self.updates += 1;
        }
        self.idle = if descent && s.predicted <= slack(f, self.p.f) { self.idle + 1 } else { 0 };
        if !descent {
            self.filter.add(self.p.h, self.p.f);
        }
        self.p = next;
        self.y = y;
        self.active = s.active.clone();
        let (step, radius) = (inf(d), self.radius);
        self.enlarge(step);
        self.record(if descent { Kind::Descent } else { Kind::Feasibility }, s.predicted, step, radius, corrected);
        Ok(true)
    }

    fn optimise(&mut self) -> Result<Next, Halt> {
        loop {
            if self.converged(&self.y) {
                return Ok(Next::End(Status::Converged));
            }
            if self.p.f <= OBJECTIVE_LIMIT && self.violation() <= self.opt.tol_feas {
                return Ok(Next::End(Status::Limit(Limit::Objective)));
            }
            // until a step is accepted
            loop {
                if let Some(s) = self.count() {
                    return Ok(Next::End(s));
                }
                let s = match self.step()? {
                    Answer::Step(s) => s,
                    Answer::Incompatible => return Ok(Next::Restore),
                    Answer::Failed => {
                        if let Some(s) = self.shrink(0.0) {
                            return Ok(Next::End(s));
                        }
                        continue;
                    }
                };
                // the new multipliers may be all that was missing
                let mut y = s.y.clone();
                signed(&mut y, self.b);
                if self.converged(&y) {
                    self.y = y;
                    self.active = s.active;
                    if self.opt.hessian == Hessian::Exact {
                        let x = self.p.x.clone();
                        let y = self.y.clone();
                        self.w = self.exact(&x, &y)?.unwrap_or_default();
                    }
                    return Ok(Next::End(Status::Converged));
                }
                if self.idle >= IDLE || moved(&self.p.x, &s.d, self.b) == self.p.x {
                    return Ok(Next::End(Status::Stalled));
                }
                let mut bent = None;
                if self.attempt(&s, &s.d, false, &mut bent)? {
                    break;
                }
                if let (true, Some(c)) = (self.opt.second_order_correction, bent) {
                    let frame = Frame::new(&self.p, self.b, self.radius);
                    let d = frame.correct(&self.w, &s, &c, &mut self.calls.counts, self.calls.cancel)?;
                    if let Some(d) = d.filter(|d| *d != s.d) {
                        self.calls.counts.corrections += 1;
                        if self.attempt(&s, &d, true, &mut None)? {
                            break;
                        }
                    }
                }
                if let Some(s) = self.shrink(inf(&s.d)) {
                    return Ok(Next::End(s));
                }
            }
        }
    }

    /// Minimises h until a point is acceptable to the filter and its linearised constraints have a common point in the trust region.
    fn restore(&mut self) -> Result<Next, Halt> {
        let (n, m) = (self.p.x.len(), self.b.cl.len());
        self.calls.counts.restorations += 1;
        self.filter.add(self.p.h, self.p.f);
        let mut nu: Vec<f64> = (0..m).map(|i| if self.p.c[i] < self.b.cl[i] { 1.0 } else if self.p.c[i] > self.b.cu[i] { -1.0 } else { 0.0 }).collect();
        let exact = self.opt.hessian == Hessian::Exact;
        let mut w = vec![0.0; n * n];
        let mut fresh = true;
        // W was formed again for the point where the iteration is
        let mut renewed = false;
        if exact {
            let x = self.p.x.clone();
            // without second derivatives the first step is that of the linear model
            w = self.calls.hessian(&x, 0.0, &nu)?.unwrap_or(w);
        }
        loop {
            if let Some(s) = self.count() {
                return Ok(Next::End(s));
            }
            let cancel = self.calls.cancel;
            let frame = Frame::new(&self.p, self.b, self.radius);
            let mut relief = frame.relieve(&w, None, self.calls.nlp, &mut self.calls.counts, cancel)?;
            if !relief.as_ref().is_some_and(|r| r.sure || r.predicted > 0.0) {
                relief = frame.relieve(&tame(&w, n), None, self.calls.nlp, &mut self.calls.counts, cancel)?;
            }
            let Some(r) = relief else {
                if let Some(s) = self.shrink(0.0) {
                    return Ok(Next::End(s));
                }
                continue;
            };
            let steps = self.history.last().is_some_and(|r| r.kind == Kind::Restoring);
            if steps && r.left <= self.widen().max(1e-10 * self.p.h) && self.p.f.is_finite() && self.filter.accepts(self.p.h, self.p.f, None) {
                if let Some(next) = self.resume()? {
                    // this pass took no step
                    self.calls.counts.iterations -= 1;
                    return Ok(next);
                }
            }
            nu = r.nu;
            if let Some(end) = self.stationary(&nu) {
                // The multipliers belong to this point, W to those before. With the right W there may be a direction in which h falls.
                if exact && !renewed {
                    let x = self.p.x.clone();
                    renewed = true;
                    w = self.calls.hessian(&x, 0.0, &nu)?.unwrap_or(w);
                    continue;
                }
                if !(exact && r.predicted > 1e-8 * self.p.h && self.radius > 1e-6) {
                    return Ok(Next::End(end));
                }
            }
            let mut done;
            // the difference of two sums can be negative by rounding
            let predicted = r.predicted.max(0.0);
            if self.idle < IDLE && moved(&self.p.x, &r.d, self.b) != self.p.x {
                let mut bent = None;
                done = self.relax(&r.d, predicted, false, &mut nu, &mut w, &mut fresh, &mut bent)?;
                if let (false, true, Some(c)) = (done, self.opt.second_order_correction, bent) {
                    let bend: Vec<f64> = mul(&self.p.j, &r.d).iter().zip(c.iter().zip(&self.p.c)).map(|(a, (c1, c0))| c1 - c0 - a).collect();
                    let again = Frame::new(&self.p, self.b, self.radius).relieve(&w, Some(&bend), self.calls.nlp, &mut self.calls.counts, cancel)?;
                    if let Some(q) = again {
                        self.calls.counts.corrections += 1;
                        done = self.relax(&q.d, predicted, true, &mut nu, &mut w, &mut fresh, &mut None)?;
                    }
                }
            } else {
                return Ok(Next::End(Status::Stalled));
            }
            if done {
                renewed = false;
            } else {
                if let Some(s) = self.shrink(inf(&r.d)) {
                    return Ok(Next::End(s));
                }
            }
        }
    }

    /// Ends the restoration phase, if f has derivatives here.
    fn resume(&mut self) -> Result<Option<Next>, Halt> {
        let x = self.p.x.clone();
        let Some(g) = self.calls.gradient(&x)? else { return Ok(None) };
        let y = vec![0.0; self.y.len()];
        if self.opt.hessian == Hessian::Exact {
            let Some(w) = self.exact(&x, &y)? else { return Ok(None) };
            self.w = w;
        }
        self.p.g = g;
        self.y = y;
        self.active.clear();
        if let Some(r) = self.history.last_mut() {
            r.kind = Kind::Restored;
        }
        Ok(Some(Next::Optimise))
    }

    /// Is this a stationary point of h with h > 0?
    fn stationary(&self, nu: &[f64]) -> Option<Status> {
        let violation = self.violation();
        let mut nu = nu.to_vec();
        let (k, size) = kkt_restoration(&self.p, &mut nu, self.b, self.opt.tol_feas, self.opt.tol_stat, self.opt.tol_comp);
        if !(k.stationarity <= self.opt.tol_stat * (1.0 + size) && k.complementarity <= self.opt.tol_comp) || violation <= self.opt.tol_feas {
            return None;
        }
        Some(Status::LocallyInfeasible(Infeasibility { nu, z: k.z, stationarity: k.stationarity, complementarity: k.complementarity }))
    }

    /// Tries x + d in the restoration phase. True if it was accepted.
    #[allow(clippy::too_many_arguments)]
    fn relax(&mut self, d: &[f64], predicted: f64, corrected: bool, nu: &mut Vec<f64>, w: &mut Vec<f64>, fresh: &mut bool, bent: &mut Option<Vec<f64>>) -> Result<bool, Halt> {
        let x = moved(&self.p.x, d, self.b);
        let Some((c, h)) = self.calls.constraints(&x)? else { return Ok(false) };
        *bent = Some(c.clone());
        if !(self.p.h - h >= SIGMA * predicted - self.grain()) {
            return Ok(false);
        }
        let Some(j) = self.calls.jacobian(&x)? else { return Ok(false) };
        if self.opt.hessian == Hessian::Exact {
            let Some(v) = self.calls.hessian(&x, 0.0, nu)? else { return Ok(false) };
            *w = v;
        } else {
            let zero = vec![0.0; x.len()];
            let mut q = less_jt(&zero, &j, nu);
            axpy(-1.0, &less_jt(&zero, &self.p.j, nu), &mut q);
            let e: Vec<f64> = x.iter().zip(&self.p.x).map(|(a, b)| a - b).collect();
            if !*fresh || dot(&e, &q) > 0.0 {
                bfgs(w, &e, &q, *fresh);
                *fresh = false;
            }
        }
        let f = self.calls.objective(&x)?.unwrap_or(f64::NAN);
        self.idle = if predicted <= self.grain() { self.idle + 1 } else { 0 };
        self.p = Point { x, f, c, h, g: Vec::new(), j };
        let (step, radius) = (inf(d), self.radius);
        self.enlarge(step);
        self.record(Kind::Restoring, predicted, step, radius, corrected);
        Ok(true)
    }

    fn go(&mut self) -> Result<Status, Halt> {
        loop {
            if let Next::End(s) = self.optimise()? {
                return Ok(s);
            }
            if let Next::End(s) = self.restore()? {
                return Ok(s);
            }
        }
    }
}

pub fn run(nlp: &mut dyn Nlp, b: &Bounds, x0: &[f64], warm: Option<&Warm>, opt: &Options, cancel: Cancel) -> Result<Solution, Error> {
    let (n, m) = (b.xl.len(), b.cl.len());
    let x = moved(x0, &vec![0.0; n], b);
    let mut y = warm.map_or(vec![0.0; m], |w| w.y.clone());
    signed(&mut y, b);
    let radius = opt.delta0.unwrap_or(inf(&x).clamp(1.0, DELTA_MAX));
    let empty = Point { x, f: f64::NAN, c: vec![0.0; m], h: 0.0, g: Vec::new(), j: Vec::new() };
    let mut r = Run {
        calls: Calls { nlp, b, counts: Counts::default(), cancel },
        b,
        opt,
        p: empty,
        y,
        w: Vec::new(),
        active: warm.map_or(Vec::new(), |w| w.active.clone()),
        filter: Filter::new(0.0),
        history: Vec::new(),
        radius,
        updates: 0,
        idle: 0,
    };
    let status = match start(&mut r).and_then(|()| r.go()) {
        Ok(s) => s,
        Err(Halt::Callback(c)) => Status::CallbackError(c),
        Err(Halt::Error(e)) => return Err(e),
    };
    finish(r, status)
}

/// The values at the start; all of them are needed.
fn start(r: &mut Run) -> Result<(), Halt> {
    let x = r.p.x.clone();
    let need = Halt::Callback;
    // no value yet, also not if the callback fails
    r.p.c.fill(f64::NAN);
    (r.p.c, r.p.h) = r.calls.constraints(&x)?.ok_or(need(Callback::Constraints))?;
    r.p.f = r.calls.objective(&x)?.ok_or(need(Callback::Objective))?;
    r.p.g = r.calls.gradient(&x)?.ok_or(need(Callback::Gradient))?;
    r.p.j = r.calls.jacobian(&x)?.ok_or(need(Callback::Jacobian))?;
    if r.opt.hessian == Hessian::Exact {
        let y = r.y.clone();
        r.w = r.exact(&x, &y)?.ok_or(need(Callback::Hessian))?;
    } else {
        identity(&mut r.w, x.len(), 1.0);
    }
    r.filter = Filter::new(r.p.h);
    let radius = r.radius;
    r.record(Kind::Start, 0.0, 0.0, radius, false);
    Ok(())
}

fn finish(mut r: Run, status: Status) -> Result<Solution, Error> {
    let (n, m) = (r.b.xl.len(), r.b.cl.len());
    let whole = r.p.g.len() == n && r.p.j.len() == n * m;
    let k = if whole {
        r.measure(&r.y)
    } else {
        // no gradient of f here: y and z say nothing
        r.y = vec![0.0; m];
        r.active.clear();
        Kkt { z: vec![0.0; n], stationarity: f64::NAN, violation: if r.p.c.iter().any(|c| c.is_nan()) { f64::NAN } else { r.violation() }, complementarity: 0.0 }
    };
    let strict = status == Status::Converged && r.opt.hessian == Hessian::Exact && r.w.len() == n * n && {
        // a multiplier near 0 does not hold its constraint
        let least = CLEAR * (1.0 + inf(&r.p.g));
        let fixed: Vec<usize> = (0..n).filter(|&j| k.z[j].abs() > least || r.b.xl[j] == r.b.xu[j]).collect();
        let rows: Vec<usize> = (0..m).filter(|&i| r.y[i].abs() * inf(&r.p.j[i * n..][..n]) > least || r.b.cl[i] == r.b.cu[i]).collect();
        curved(&r.w, n, &r.p.j, &fixed, &rows, r.calls.cancel)?
    };
    Ok(Solution {
        status,
        objective: r.p.f,
        strict,
        residuals: Residuals { stationarity: k.stationarity, violation: k.violation, complementarity: k.complementarity },
        z: k.z,
        x: r.p.x,
        y: r.y,
        c: r.p.c,
        active: r.active,
        counts: r.calls.counts,
        filter: r.filter.entries,
        history: r.history,
        radius: r.radius,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn powell() {
        // B = I, s = (1, 0), q = (2, 1): B + qq'/2 - ss'
        let mut w = vec![1.0, 0.0, 0.0, 1.0];
        bfgs(&mut w, &[1.0, 0.0], &[2.0, 1.0], false);
        assert_eq!(w, [2.0, 1.0, 1.0, 1.5]);
        // s'q = -1 < 0.2: t = 0.8/2 = 0.4, r = 0.4 q + 0.6 s = (0.2, 0.4), s'r = 0.2
        let mut w = vec![1.0, 0.0, 0.0, 1.0];
        bfgs(&mut w, &[1.0, 0.0], &[-1.0, 1.0], false);
        for (a, b) in w.iter().zip([0.2, 0.4, 0.4, 1.8]) {
            assert!((a - b).abs() < 1e-15, "{w:?}");
        }
        // the first time: B = q'q/s'q I = 2.5 I, then B - 2.5 ss' + qq'/2
        let mut w = vec![1.0, 0.0, 0.0, 1.0];
        bfgs(&mut w, &[1.0, 0.0], &[2.0, 1.0], true);
        assert_eq!(w, [2.0, 1.0, 1.0, 3.0]);
        // q'q/s'q = 1/1024 is taken as a scale, 2^-30 is not: there t = 0.8/(1 - 2^-30) and s'r = 0.2
        let mut w = vec![1.0, 0.0, 0.0, 1.0];
        bfgs(&mut w, &[1.0, 0.0], &[1.0 / 1024.0, 0.0], true);
        assert_eq!(w, [1.0 / 1024.0, 0.0, 0.0, 1.0 / 1024.0]);
        let mut w = vec![1.0, 0.0, 0.0, 1.0];
        bfgs(&mut w, &[1.0, 0.0], &[0.5f64.powi(30), 0.0], true);
        assert!((w[0] - 0.2).abs() < 1e-15 && w[1..] == [0.0, 0.0, 1.0], "{w:?}");
    }
}
