//! Basin hopping. Adapted from SciPy 1.18.1, scipy/optimize/_basinhopping.py; see PROVENANCE.md.

use crate::{copied, Draw, Error, Local, Minimum, Source, Status};

/// The answer of the caller's own test of a step.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Test {
    /// The step is accepted if the Metropolis test accepts it too.
    Pass,
    Reject,
    /// The step is accepted, without the Metropolis test.
    Force,
}

/// What is minimized. `None` ends the run with `Error::Cancelled`.
pub trait Surface {
    /// A local minimization from x: writes the point to `out`. Only a result with `success` can become the best one: a
    /// minimizer that always stops at a limit of its own must still say `success` where its result is to count.
    fn minimize(&mut self, x: &[f64], out: &mut [f64]) -> Option<Local>;

    /// The caller's test of a step, before the Metropolis test.
    fn test(&mut self, _new: (&[f64], f64), _old: (&[f64], f64)) -> Test {
        Test::Pass
    }

    /// Called after the first minimization and after each step; `true` ends the run with `Status::Stopped`, but not after the first.
    fn hopped(&mut self, _x: &[f64], _fun: f64, _accepted: bool) -> bool {
        false
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Hopping {
    pub niter: u64,
    /// T, 0 or more: at 0 (and below 5.6e-309, where 1/T is infinite) no rise is accepted.
    pub temperature: f64,
    /// Each coordinate is moved by a uniform number from -stepsize to stepsize; 0 or more.
    pub stepsize: f64,
    /// The step size changes each time so many steps are done; at least 1.
    pub interval: u64,
    /// Stop if there is no new best minimum for more iterations than this.
    pub niter_success: Option<u64>,
    /// In (0, 1).
    pub target_accept_rate: f64,
    /// In (0, 1).
    pub stepwise_factor: f64,
}

impl Default for Hopping {
    fn default() -> Self {
        Hopping {
            niter: 100,
            temperature: 1.0,
            stepsize: 0.5,
            interval: 50,
            niter_success: None,
            target_accept_rate: 0.5,
            stepwise_factor: 0.9,
        }
    }
}

/// A minimum: its point, its value (infinity for what isn't finite), and whether the minimizer succeeded.
struct Basin {
    x: Vec<f64>,
    fun: f64,
    success: bool,
}

impl Basin {
    fn copy(&mut self, other: &Basin) {
        self.x.copy_from_slice(&other.x);
        (self.fun, self.success) = (other.fun, other.success);
    }
}

struct Count {
    nfev: u64,
    failures: u64,
}

fn quench(f: &mut dyn Surface, x: &[f64], out: &mut Basin, count: &mut Count) -> Result<(), Error> {
    out.x.copy_from_slice(x);
    let r = f.minimize(x, &mut out.x).ok_or(Error::Cancelled)?;
    count.nfev = count.nfev.saturating_add(r.evaluations);
    let finite = r.fun.is_finite() && out.x.iter().all(|x| x.is_finite());
    out.fun = if finite { r.fun } else { f64::INFINITY };
    out.success = r.success && finite;
    count.failures += u64::from(!out.success);
    if !out.x.iter().all(|x| x.is_finite()) {
        out.x.copy_from_slice(x);
    }
    Ok(())
}

pub fn basin_hopping(f: &mut dyn Surface, x0: &[f64], options: &Hopping, source: &mut dyn Source) -> Result<Minimum, Error> {
    if x0.is_empty() {
        return Err(Error::Shape);
    }
    if x0.iter().any(|x| !x.is_finite()) {
        return Err(Error::Start);
    }
    let share = |x: f64| x > 0.0 && x < 1.0;
    let size = |x: f64| x >= 0.0 && x.is_finite();
    if !(size(options.temperature)
        && size(2.0 * options.stepsize)
        && options.interval > 0
        && share(options.target_accept_rate)
        && share(options.stepwise_factor))
    {
        return Err(Error::Option);
    }
    let mut draw = Draw(source);
    let basin = || Ok(Basin { x: copied(x0)?, fun: f64::INFINITY, success: false });
    let (mut now, mut new, mut best) = (basin()?, basin()?, basin()?);
    let mut start = copied(x0)?;
    let mut count = Count { nfev: 0, failures: 0 };
    quench(f, x0, &mut now, &mut count)?;
    best.copy(&now);
    f.hopped(&now.x, now.fun, true);

    let beta = 1.0 / options.temperature;
    let mut stepsize = options.stepsize;
    let (mut accepted, mut idle) = (0u64, 0u64);
    let (mut nit, mut status) = (0, Status::Completed);
    while nit < options.niter {
        nit += 1;
        if nit % options.interval == 0 {
            let changed = if accepted as f64 / nit as f64 > options.target_accept_rate {
                stepsize / options.stepwise_factor
            } else {
                stepsize * options.stepwise_factor
            };
            if (2.0 * changed).is_finite() {
                stepsize = changed;
            }
        }
        for (s, x) in start.iter_mut().zip(&now.x) {
            *s = (x + (-stepsize + 2.0 * stepsize * draw.uniform()?)).clamp(-f64::MAX, f64::MAX);
        }
        quench(f, &start, &mut new, &mut count)?;
        let test = f.test((&new.x, new.fun), (&now.x, now.fun));
        let accept = test == Test::Force || {
            let rise = new.fun - now.fun;
            // a fall, or equal values, also of infinity and at temperature 0
            let chance = if new.fun <= now.fun { 1.0 } else { (-rise * beta).exp() };
            let metropolis = draw.uniform()? <= chance && chance > 0.0 && (new.success || !now.success);
            metropolis && test == Test::Pass
        };
        let mut progress = false;
        if accept {
            accepted += 1;
            now.copy(&new);
            if new.success && (new.fun < best.fun || !best.success) {
                best.copy(&new);
                progress = true;
            }
        }
        if f.hopped(&new.x, new.fun, accept) {
            status = Status::Stopped;
            break;
        }
        idle = if progress { 0 } else { idle + 1 };
        if options.niter_success.is_some_and(|limit| idle > limit) {
            status = Status::NoProgress;
            break;
        }
    }
    Ok(Minimum { x: best.x, fun: best.fun, nit, nfev: count.nfev, status, success: best.success, failures: count.failures })
}
