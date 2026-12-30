//! Dual annealing. Adapted from SciPy 1.18.1, scipy/optimize/_dual_annealing.py; see PROVENANCE.md.

use crate::visit::{acceptance, temperature, Visiting};
use crate::{copied, Draw, Error, Local, Minimum, Source, Status};

/// Where a new best point comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Found {
    Annealing,
    /// The local search from the best point.
    LocalSearch,
    /// The local search from the best point of the chain, made after long without improvement.
    ChainSearch,
    /// A random point from which the annealing started again.
    Restart,
}

/// What is minimized. A method that returns `None` ends the run with `Error::Cancelled`.
pub trait Landscape {
    fn value(&mut self, x: &[f64]) -> Option<f64>;

    /// A local minimization from x: writes the point to `out`. It is used only if it is within the bounds and its value is
    /// below `fun`. `fun` is the value to beat: f(x) in a search from the best point, but in one from the chain's point it can
    /// be the value of an earlier point, so it can't replace an evaluation at x.
    fn search(&mut self, x: &[f64], fun: f64, out: &mut [f64]) -> Option<Local>;

    /// Called for each point better than all before, but not for the start of the run; `true` ends the run with `Status::Stopped`.
    fn best(&mut self, _x: &[f64], _fun: f64, _by: Found) -> bool {
        false
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Annealing<'a> {
    pub maxiter: u64,
    /// Positive and finite.
    pub initial_temp: f64,
    /// In (0, 1): below initial_temp times this the annealing starts again.
    pub restart_temp_ratio: f64,
    /// q_v, in (1, 3).
    pub visit: f64,
    /// q_a, finite and below 1.
    pub accept: f64,
    /// At least 1. Checked after each evaluation and each local search, so only a local search can exceed it.
    pub maxfun: u64,
    pub no_local_search: bool,
    /// The start, instead of a random point.
    pub x0: Option<&'a [f64]>,
}

impl Default for Annealing<'_> {
    fn default() -> Self {
        Annealing {
            maxiter: 1000,
            initial_temp: 5230.0,
            restart_temp_ratio: 2e-5,
            visit: 2.62,
            accept: -5.0,
            maxfun: 10_000_000,
            no_local_search: false,
            x0: None,
        }
    }
}

/// Steps are at most this long.
const LONGEST: f64 = 1e8;
/// No nearer to a lower bound than this, or than this part of the width in a box where that is less.
const NEAREST: f64 = 1e-10;
const NEAREST_PART: f64 = 1e-3;
/// Random starts tried after one without a finite value.
const STARTS: usize = 1000;

struct State<'a> {
    f: &'a mut dyn Landscape,
    draw: Draw<'a>,
    lo: &'a [f64],
    hi: &'a [f64],
    options: &'a Annealing<'a>,
    nfev: u64,
    /// The current point.
    x: Vec<f64>,
    fun: f64,
    best_x: Vec<f64>,
    best: f64,
    /// The point from which the chain search starts, and its value. SciPy moves the point more often than the value.
    chain_x: Vec<f64>,
    chain: f64,
    trial: Vec<f64>,
    /// Iterations since the last improvement, and after how many the chain search is due.
    idle: u64,
    patience: u64,
}

pub fn dual_annealing(
    f: &mut dyn Landscape,
    lo: &[f64],
    hi: &[f64],
    options: &Annealing,
    source: &mut dyn Source,
) -> Result<Minimum, Error> {
    let n = lo.len();
    if n == 0 || hi.len() != n || options.x0.is_some_and(|x| x.len() != n) {
        return Err(Error::Shape);
    }
    if !lo.iter().zip(hi).all(|(a, b)| a < b && a.is_finite() && (2.0 * (b - a)).is_finite()) {
        return Err(Error::Bounds);
    }
    let positive = |x: f64| x > 0.0 && x.is_finite();
    let (q, ratio) = (options.visit, options.restart_temp_ratio);
    if !(positive(options.initial_temp)
        && positive(ratio)
        && ratio < 1.0
        && q > 1.0
        && q < 3.0
        && options.accept.is_finite()
        && options.accept < 1.0
        && options.maxfun > 0)
    {
        return Err(Error::Option);
    }
    if let Some(x0) = options.x0 {
        if !x0.iter().zip(lo.iter().zip(hi)).all(|(x, (a, b))| a <= x && x <= b) {
            return Err(Error::Start);
        }
    }
    let mut s = State {
        f,
        draw: Draw(source),
        lo,
        hi,
        options,
        nfev: 0,
        x: copied(options.x0.unwrap_or(lo))?,
        fun: f64::INFINITY,
        best_x: copied(lo)?,
        best: f64::INFINITY,
        chain_x: copied(lo)?,
        chain: f64::INFINITY,
        trial: copied(lo)?,
        idle: 0,
        patience: 1000,
    };
    s.start(options.x0.is_none())?;
    s.chain_x.copy_from_slice(&s.x);
    s.chain = s.fun;
    let (nit, status) = s.run()?;
    Ok(Minimum {
        x: s.best_x,
        fun: s.best,
        nit,
        nfev: s.nfev,
        status,
        success: status == Status::Completed,
        failures: 0,
    })
}

impl State<'_> {
    /// f there, with infinity for what isn't finite.
    fn value(&mut self, trial: bool) -> Result<f64, Error> {
        let y = self.f.value(if trial { &self.trial } else { &self.x }).ok_or(Error::Cancelled)?;
        self.nfev = self.nfev.saturating_add(1);
        Ok(if y.is_finite() { y } else { f64::INFINITY })
    }

    fn full(&self) -> bool {
        self.nfev >= self.options.maxfun
    }

    /// A current point with a finite value: this one, or else random ones.
    fn start(&mut self, random: bool) -> Result<(), Error> {
        for k in 0..=STARTS {
            if random || k > 0 {
                for ((x, a), b) in self.x.iter_mut().zip(self.lo).zip(self.hi) {
                    *x = (a + (b - a) * self.draw.uniform()?).min(*b);
                }
            }
            self.fun = self.value(false)?;
            if self.fun < f64::INFINITY {
                if self.fun < self.best {
                    self.best = self.fun;
                    self.best_x.copy_from_slice(&self.x);
                }
                return Ok(());
            }
            if self.full() {
                break;
            }
        }
        // after the first start there is a best point to go on from
        if self.best == f64::INFINITY {
            return Err(Error::NotFinite);
        }
        self.fun = self.best;
        self.x.copy_from_slice(&self.best_x);
        Ok(())
    }

    /// Coordinate i after a step from the current point, within the bounds.
    fn moved(&self, i: usize, step: f64) -> f64 {
        let (lo, width) = (self.lo[i], self.hi[i] - self.lo[i]);
        let past = (step + self.x[i] - lo) % width + width;
        let mut x = past % width + lo;
        let nearest = NEAREST.min(NEAREST_PART * width);
        if (x - lo).abs() < nearest {
            x += nearest;
        }
        // rounding
        x.clamp(lo, self.hi[i])
    }

    /// The trial of the j-th step of a chain: all coordinates change in the first n, one in each of the others.
    fn visit(&mut self, law: Visiting, j: usize) -> Result<(), Error> {
        let n = self.x.len();
        if j < n {
            for i in 0..n {
                let (g1, g2) = (self.draw.normal()?, self.draw.normal()?);
                self.trial[i] = law.step(g1, g2);
            }
            let (up, down) = (self.draw.uniform()?, self.draw.uniform()?);
            for i in 0..n {
                let s = self.trial[i];
                let s = if s > LONGEST { LONGEST * up } else if s < -LONGEST { -LONGEST * down } else { s };
                self.trial[i] = self.moved(i, s);
            }
        } else {
            self.trial.copy_from_slice(&self.x);
            let (g1, g2) = (self.draw.normal()?, self.draw.normal()?);
            let mut s = law.step(g1, g2);
            if s.abs() > LONGEST {
                s = LONGEST.copysign(s) * self.draw.uniform()?;
            }
            self.trial[j - n] = self.moved(j - n, s);
        }
        Ok(())
    }

    fn accept_trial(&mut self, y: f64) {
        self.fun = y;
        self.x.copy_from_slice(&self.trial);
    }

    /// The point `trial` becomes the best one; whether the caller stops.
    fn improve(&mut self, y: f64, by: Found) -> bool {
        self.best = y;
        self.best_x.copy_from_slice(&self.trial);
        self.idle = 0;
        self.f.best(&self.best_x, y, by)
    }

    /// A local search from the best point or the chain's. Leaves its result in `trial`, or the start if that is no worse.
    fn search(&mut self, by: Found) -> Result<f64, Error> {
        let (x, fun) = if by == Found::LocalSearch { (&self.best_x, self.best) } else { (&self.chain_x, self.chain) };
        self.trial.copy_from_slice(x);
        let r = self.f.search(x, fun, &mut self.trial).ok_or(Error::Cancelled)?;
        self.nfev = self.nfev.saturating_add(r.evaluations);
        let inside = self.trial.iter().zip(self.lo.iter().zip(self.hi)).all(|(x, (a, b))| a <= x && x <= b);
        if r.fun < fun && r.fun.is_finite() && inside {
            return Ok(r.fun);
        }
        self.trial.copy_from_slice(x);
        Ok(fun)
    }

    /// Iterations completed, and why the run ended.
    fn run(&mut self) -> Result<(u64, Status), Error> {
        let o = self.options;
        let coldest = o.initial_temp * o.restart_temp_ratio;
        // `step` counts from the last restart
        let (mut nit, mut step) = (0, 0);
        while nit < o.maxiter {
            if self.full() {
                return Ok((nit, Status::MaxEvaluations));
            }
            let t = temperature(o.initial_temp, o.visit, step);
            if t < coldest {
                let before = self.best;
                self.start(true)?;
                if self.best < before {
                    self.idle = 0;
                    if self.f.best(&self.best_x, self.best, Found::Restart) {
                        return Ok((nit, Status::Stopped));
                    }
                }
                step = 0;
                continue;
            }
            if let Some(status) = self.iteration(step, t)? {
                return Ok((nit, status));
            }
            nit += 1;
            step += 1;
        }
        Ok((nit, Status::Completed))
    }

    fn iteration(&mut self, step: u64, t: f64) -> Result<Option<Status>, Error> {
        let law = Visiting::new(self.options.visit, t);
        let cold = t / (step as f64 + 1.0);
        let mut improved = step == 0;
        self.idle += 1;
        for j in 0..2 * self.x.len() {
            self.visit(law, j)?;
            let y = self.value(true)?;
            if y < self.fun {
                self.accept_trial(y);
                if y < self.best {
                    improved = true;
                    if self.improve(y, Found::Annealing) {
                        return Ok(Some(Status::Stopped));
                    }
                }
            } else {
                let p = acceptance(self.options.accept, y - self.fun, cold);
                if self.draw.uniform()? <= p && p > 0.0 {
                    self.accept_trial(y);
                    self.chain_x.copy_from_slice(&self.x);
                }
                if self.idle >= self.patience && (j == 0 || self.fun < self.chain) {
                    self.chain = self.fun;
                    self.chain_x.copy_from_slice(&self.x);
                }
            }
            if self.full() {
                return Ok(Some(Status::MaxEvaluations));
            }
        }
        if self.options.no_local_search {
            return Ok(None);
        }
        if improved {
            let y = self.search(Found::LocalSearch)?;
            if y < self.best {
                if self.improve(y, Found::LocalSearch) {
                    return Ok(Some(Status::Stopped));
                }
                self.accept_trial(y);
            }
            if self.full() {
                return Ok(Some(Status::MaxEvaluations));
            }
        }
        if self.idle >= self.patience {
            let y = self.search(Found::ChainSearch)?;
            self.chain = y;
            self.chain_x.copy_from_slice(&self.trial);
            self.idle = 0;
            self.patience = self.x.len() as u64;
            if y < self.best {
                if self.improve(y, Found::ChainSearch) {
                    return Ok(Some(Status::Stopped));
                }
                self.accept_trial(y);
            }
            if self.full() {
                return Ok(Some(Status::MaxEvaluations));
            }
        }
        Ok(None)
    }
}
