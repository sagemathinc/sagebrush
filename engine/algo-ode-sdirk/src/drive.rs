//! Checks of the input, step sizes, outputs (SPEC.md, "Step size").

use crate::start::{start, Start};
use crate::step::{evaluate, tol, Dense, Halt, Stepper, Tried};
use crate::{Error, Options, Output, Problem, Solution, Status, Tol};

fn check<E>(p: &Problem<E>, y0: &[f64], times: &[f64], o: &Options) -> Result<(), Error> {
    let n = y0.len();
    let fits = |t: &Tol| !matches!(t, Tol::Vector(v) if v.len() != n);
    if n == 0 || p.mass.as_ref().is_some_and(|m| m.len() != n * n) || !fits(&o.rtol) || !fits(&o.atol) {
        return Err(Error::Size);
    }
    if y0.iter().chain(p.mass.iter().flatten()).any(|x| !x.is_finite()) {
        return Err(Error::NotFinite);
    }
    let (Some(first), Some(last)) = (times.first(), times.last()) else {
        return Err(Error::Times);
    };
    let forward = last >= first;
    if times.iter().any(|t| !t.is_finite()) || !(last - first).is_finite() || times.windows(2).any(|w| if forward { w[1] < w[0] } else { w[1] > w[0] }) {
        return Err(Error::Times);
    }
    for i in 0..n {
        let (r, a) = (tol(&o.rtol, i), tol(&o.atol, i));
        if !(0.0..=1.0).contains(&r) || !(a >= 0.0 && a.is_finite()) || (a == 0.0 && r < 1e-14) {
            return Err(Error::Tolerance);
        }
    }
    let positive = |x: Option<f64>| x.is_none_or(|x| x > 0.0);
    if !positive(o.first_step) || !positive(o.first_limit) || !positive(o.max_step) || o.fixed_steps == Some(0) {
        return Err(Error::Options);
    }
    Ok(())
}

/// Solves M y' = f(t, y), y(first time) = y0. SPEC.md has the definitions.
pub fn solve<E>(problem: &mut Problem<E>, y0: &[f64], output: &Output, options: &Options) -> Result<Solution<E>, Error> {
    let ends;
    let (times, all) = match output {
        Output::Steps(a, b) => {
            ends = [*a, *b];
            (&ends[..], true)
        }
        Output::Times(t) => (&t[..], false),
    };
    check(problem, y0, times, options)?;
    let n = y0.len();
    let (t0, tf) = (times[0], times[times.len() - 1]);
    let watched = problem.watch.is_some();
    let mut run = Run {
        s: Stepper::new(problem, options.pair.tableau(), &options.rtol, &options.atol, options.norm, t0, y0),
        o: options,
        times,
        all,
        next: 0,
        tf,
        t: vec![],
        y: vec![],
        errors: vec![],
        dense: (options.dense && !watched).then(|| Dense { n, degree: 0, t: vec![t0], y: y0.to_vec(), p: vec![] }),
    };
    if watched {
    } else if all {
        run.push(t0, y0);
    } else {
        run.repeat(t0, y0);
    }
    let status = if tf == t0 { Status::Done } else { match run.go() {
        Ok(status) => status,
        Err(Halt::User(e)) => Status::User(e),
        Err(Halt::Cancelled) => Status::Cancelled,
    } };
    Ok(Solution { t: run.t, y: run.y, status, reached: run.s.t, errors: run.errors, dense: run.dense, stats: run.s.stats })
}

struct Run<'p, 'a, E> {
    s: Stepper<'p, 'a, E>,
    o: &'p Options,
    times: &'p [f64],
    /// every step is an output
    all: bool,
    /// the next of `times`
    next: usize,
    tf: f64,
    t: Vec<f64>,
    y: Vec<f64>,
    errors: Vec<f64>,
    dense: Option<Dense>,
}

impl<E> Run<'_, '_, E> {
    fn push(&mut self, t: f64, y: &[f64]) {
        self.t.push(t);
        self.y.extend_from_slice(y);
    }

    /// The outputs at `t`, where y is known.
    fn repeat(&mut self, t: f64, y: &[f64]) {
        while self.times.get(self.next) == Some(&t) {
            self.push(t, y);
            self.next += 1;
        }
    }

    /// Smallest step at t: 16 rounding units of the larger end.
    fn least(&self, h: f64) -> f64 {
        16.0 * f64::EPSILON * self.s.t.abs().max((self.s.t + h).abs())
    }

    fn go(&mut self) -> Result<Status<E>, Halt<E>> {
        let span = self.tf - self.s.t;
        let dir = span.signum();
        let first = match start(&mut self.s, self.tf)? {
            Start::Step(h) => h,
            Start::NonFinite => return Ok(Status::NonFinite),
            Start::JacobianNotFinite => return Ok(Status::JacobianNotFinite),
            Start::Inconsistent => return Ok(Status::Inconsistent),
            Start::HigherIndex => return Ok(Status::HigherIndex),
        };
        let max = self.o.max_step.unwrap_or(0.1 * span.abs());
        let t0 = self.s.t;
        let power = 1.0 / self.s.tab.estimate_order as f64;
        let mut h = self.o.first_step.unwrap_or(first).min(self.o.first_limit.unwrap_or(f64::INFINITY));
        let mut last_error = 1.0f64;
        // J belongs to the present t and y; J is to be formed again
        let (mut fresh, mut stale) = (true, false);
        // failures of the present step
        let mut failures = 0;
        let mut infinite = false;
        let mut boost = 0;
        let mut tries = 0;
        while self.s.t != self.tf {
            self.s.pause()?;
            if self.o.max_steps == Some(tries) {
                return Ok(Status::MaxSteps);
            }
            tries += 1;
            let rest = (self.tf - self.s.t).abs();
            h = h.min(max);
            let least = self.least(dir * h).min(rest);
            h = h.max(least);
            let end = if let Some(m) = self.o.fixed_steps {
                let k = self.errors.len() + 1;
                if k >= m {
                    self.tf
                } else {
                    t0 + span * (k as f64 / m as f64)
                }
            } else if h >= rest * (1.0 - 1e-10) {
                h = rest;
                self.tf
            } else {
                h = h.min(0.5 * rest);
                self.s.t + dir * h
            };
            if end == self.s.t {
                return Ok(if infinite { Status::NonFinite } else { Status::StepTooSmall });
            }
            if stale {
                if !self.s.jacobian()? {
                    return Ok(Status::JacobianNotFinite);
                }
                (fresh, stale) = (true, false);
            }
            let tried = if self.s.factor((end - self.s.t) * self.s.tab.gamma)? { self.s.attempt(end)? } else { Tried::Diverged };
            let start = self.s.t;
            let tried = match tried {
                Tried::Done(e) if (e <= 1.0 || self.o.fixed_steps.is_some()) && !self.s.accept(end) => Tried::NotFinite,
                x => x,
            };
            let shrink = match tried {
                Tried::Done(e) if e <= 1.0 || self.o.fixed_steps.is_some() => {
                    if self.record(start, end, e)? {
                        return Ok(Status::Ended);
                    }
                    let e = e.max(1e-4);
                    let mut grow = 0.9 * e.powf(-0.7 * power) * last_error.powf(0.4 * power);
                    grow = grow.clamp(0.2, if failures > 0 { 1.0 } else { 5.0 });
                    // a small change isn't worth new factors
                    if !(1.0..1.15).contains(&grow) {
                        h *= grow;
                    }
                    last_error = e;
                    fresh = false;
                    stale = self.s.rate > 0.15;
                    self.s.plain = false;
                    if self.s.boost > 1.0 {
                        // a J from such large increments serves one step only
                        (boost, self.s.boost, stale) = (0, 1.0, true);
                    }
                    failures = 0;
                    infinite = false;
                    continue;
                }
                Tried::Done(e) => {
                    self.s.stats.rejected += 1;
                    infinite = false;
                    (0.9 * e.powf(-power)).clamp(0.1, 0.9)
                }
                bad => {
                    self.s.stats.newton_failures += 1;
                    self.s.slowest = 0.0;
                    infinite = matches!(bad, Tried::NotFinite);
                    if self.o.fixed_steps.is_some() {
                        return Ok(if infinite { Status::NonFinite } else { Status::Iteration });
                    }
                    if !fresh {
                        stale = true;
                        1.0
                    } else {
                        if !infinite && self.s.differences() {
                            // perhaps the increments of the differences were too large (|y| far below the tolerance,
                            // or f grows fast), or too small. The small ones stay until the next failure
                            const FACTORS: [f64; 4] = [1.0, 1e-2, 1e-4, 100.0];
                            boost = (boost + 1) % FACTORS.len();
                            self.s.boost = FACTORS[boost];
                            stale = true;
                        }
                        // a smaller h alone does not cure a bad first guess
                        self.s.plain = true;
                        0.25
                    }
                }
            };
            if shrink < 1.0 {
                if h <= least {
                    return Ok(if infinite { Status::NonFinite } else { Status::StepTooSmall });
                }
                failures += 1;
                h *= shrink;
            }
        }
        Ok(Status::Done)
    }

    /// Writes the outputs in the step just taken, or shows it. True: to end here.
    fn record(&mut self, start: f64, end: f64, error: f64) -> Result<bool, Halt<E>> {
        self.s.stats.steps += 1;
        if self.s.watched() {
            return self.s.show(start);
        }
        self.errors.push(error);
        let y = std::mem::take(&mut self.s.y);
        if self.all {
            self.push(end, &y);
        } else {
            // the y before the step
            let old = std::mem::take(&mut self.s.new);
            let mut v = vec![0.0; y.len()];
            while let Some(&t) = self.times.get(self.next) {
                let inside = if end > start { t < end } else { t > end };
                if !inside {
                    break;
                }
                if self.s.pause().is_err() {
                    self.s.y = y;
                    return Err(Halt::Cancelled);
                }
                evaluate(&old, self.s.last_piece(), (t - start) / (end - start), &mut v);
                self.push(t, &v);
                self.next += 1;
            }
            self.s.new = old;
            self.repeat(end, &y);
        }
        if let Some(d) = &mut self.dense {
            let p = self.s.last_piece();
            d.degree = p.len() / d.n;
            d.p.extend_from_slice(p);
            d.t.push(end);
            d.y.extend_from_slice(&y);
        }
        self.s.y = y;
        Ok(false)
    }
}
