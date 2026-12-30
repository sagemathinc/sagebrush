//! Simulated annealing, SPEC.md section 6.
use crate::math::{exp, ln, pow};
use crate::{
    check_bounds, check_start, cma::unstarted, key, median, note, reflect, summary, Batch, Cancel, DrawSource, Draws, Error,
    Evaluator, Limits, Meter, Progress, Row, Solution, Stop, Table, BLOCK, MAX_CELLS, WIDE,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Schedule {
    /// T0 ln 2/ln(k+1), Gaussian steps.
    Boltzmann,
    /// T0/k, Cauchy steps.
    Fast,
}

impl Schedule {
    /// The temperature at index k >= 1.
    pub fn temperature(self, t0: f64, k: f64) -> f64 {
        match self {
            Schedule::Boltzmann => t0 * std::f64::consts::LN_2 / ln(k + 1.0),
            Schedule::Fast => t0 / k,
        }
    }

    /// The index with this temperature, in [1, 1e300].
    pub fn index(self, t0: f64, t: f64) -> f64 {
        let k = match self {
            Schedule::Boltzmann => pow(2.0, t0 / t) - 1.0,
            Schedule::Fast => t0 / t,
        };
        // max first: a NaN gives 1
        k.max(1.0).min(1e300)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct SaOptions {
    pub schedule: Schedule,
    pub chains: usize,
    /// Step unit per coordinate; `None`: half the width, or max(1, |x0|) if a bound is infinite.
    pub scale: Option<Vec<f64>>,
    pub step_temperature: f64,
    /// Start of the acceptance temperature; `None`: from 20 trial points.
    pub temperature: Option<f64>,
    /// Accepted moves between re-annealings; 0: never.
    pub reanneal: u64,
    /// `None`: 500 n; `usize::MAX`: no limit.
    pub stall: Option<usize>,
    pub tol: f64,
    pub limits: Limits,
}

impl Default for SaOptions {
    fn default() -> Self {
        SaOptions {
            schedule: Schedule::Fast,
            chains: 1,
            scale: None,
            step_temperature: 1.0,
            temperature: None,
            reanneal: 100,
            stall: None,
            tol: 1e-6,
            limits: Limits::default(),
        }
    }
}

struct Chain {
    x: Vec<f64>,
    f: f64,
    best_x: Vec<f64>,
    best: f64,
    k: Vec<f64>,
    /// The acceptance temperature of index 1.
    t0: f64,
    k_accept: f64,
    accepted: u64,
}

impl Chain {
    /// Back to the best point, if it is above that.  The acceptance temperature is then at most the height it was at, and
    /// at most `most` times what it was; its index stays.
    fn back(&mut self, schedule: Schedule, most: f64) {
        if self.f > self.best {
            let hot = schedule.temperature(self.t0, self.k_accept);
            self.t0 *= ((self.f - self.best) / hot).min(most);
            self.f = self.best;
            self.x.copy_from_slice(&self.best_x);
        }
    }
}

struct Space<'a> {
    lo: &'a [f64],
    hi: &'a [f64],
    scale: Vec<f64>,
}

impl Space<'_> {
    /// One candidate from x with the step temperatures t.
    fn step(&self, schedule: Schedule, x: &[f64], t: impl Fn(usize) -> f64, draws: &mut Draws, out: &mut [f64]) -> Option<()> {
        let shrink = match schedule {
            Schedule::Fast => draws.normal()?.abs(),
            Schedule::Boltzmann => 1.0,
        };
        for (i, o) in out.iter_mut().enumerate() {
            let z = draws.normal()?;
            let size = match schedule {
                Schedule::Fast => t(i) / shrink,
                Schedule::Boltzmann => t(i).sqrt(),
            };
            let to = x[i] + self.scale[i] * size * z;
            let (l, u) = (self.lo[i], self.hi[i]);
            let to = if to.is_finite() {
                reflect(to, l, u)
            } else if u - l > WIDE && u - l < f64::INFINITY {
                // a wide box: the same step in units of 2^400
                let s = 1.0 / pow(2.0, 400.0);
                let to = x[i] * s + self.scale[i] * s * size * z;
                if to.is_finite() { (reflect(to, l * s, u * s) / s).max(l).min(u) } else { x[i] }
            } else {
                x[i]
            };
            *o = if to.is_finite() { to } else { x[i] };
        }
        Some(())
    }
}

/// Simulated annealing from `x0`; bounds may be infinite.
pub fn minimize_sa(
    x0: &[f64],
    lower: &[f64],
    upper: &[f64],
    options: &SaOptions,
    source: DrawSource,
    f: &mut Batch,
    cancel: &mut Cancel,
) -> Result<Solution, Error> {
    let n = x0.len();
    check_bounds(n, lower, upper, false)?;
    check_start(x0, lower, upper)?;
    let limits = &options.limits;
    limits.check()?;
    let chains = options.chains;
    if chains == 0 {
        return Err(Error::BadOption("chains"));
    }
    if chains > MAX_CELLS / n || n > MAX_CELLS / 20 {
        return Err(Error::TooLarge);
    }
    let scale = match &options.scale {
        Some(s) if s.len() != n => return Err(Error::BadLength("scale")),
        Some(s) if s.iter().any(|v| !(*v > 0.0 && v.is_finite())) => return Err(Error::BadOption("scale")),
        Some(s) => s.clone(),
        None => (0..n)
            .map(|i| {
                let half = 0.5 * (upper[i] - lower[i]);
                if half.is_finite() {
                    half
                } else {
                    x0[i].abs().max(1.0)
                }
            })
            .collect(),
    };
    let step0 = options.step_temperature;
    if !(step0 > 0.0 && step0 <= 1e100) {
        return Err(Error::BadOption("step_temperature"));
    }
    if options.temperature.is_some_and(|t| !(t > 0.0 && t.is_finite())) {
        return Err(Error::BadOption("temperature"));
    }
    let max_evals = limits.max_evals.unwrap_or(3000 * n as u64);
    let max_generations = limits.max_generations.unwrap_or(u64::MAX);
    let most = max_generations.min(max_evals / chains as u64);
    let mut progress = Progress::new(options.stall.unwrap_or(500usize.saturating_mul(n)), options.tol, most)?;
    let schedule = options.schedule;
    let mut draws = Draws::new(source)?;
    let space = Space { lo: lower, hi: upper, scale };

    if cancel() {
        return Ok(unstarted(x0, Stop::Cancelled));
    }
    let mut eval = Evaluator::new(f, n);
    let mut first = [0.0];
    eval.run(x0, &mut first);
    let f0 = key(first[0]);
    let mut stops = Vec::new();

    let mut temperature = options.temperature.unwrap_or(1.0);
    if options.temperature.is_none() && !limits.hit(eval.best_f) {
        if max_evals < 21 {
            stops.push(Stop::MaxEvals);
        } else {
            let mut points = vec![0.0; 20 * n];
            let mut values = vec![0.0; 20];
            let drawn: Option<()> =
                points.chunks_exact_mut(n).try_for_each(|row| space.step(schedule, x0, |_| step0, &mut draws, row));
            if drawn.is_none() {
                stops.push(Stop::DrawsExhausted);
            } else {
                eval.run(&points, &mut values);
                let mut up: Vec<f64> = values.iter().map(|v| v - f0).filter(|d| *d > 0.0 && d.is_finite()).collect();
                if !up.is_empty() {
                    // (not their mean: Cauchy steps have none, and one long step would set the temperature)
                    temperature = (median(&mut up) / ln(1.25)).min(f64::MAX);
                }
            }
        }
    }

    // the best of the points so far: a chain from x0 could go on improving far above a lucky one of the 20, as if stalled
    let (from, f0) = (eval.best_x.clone(), key(eval.best_f));
    let mut state: Vec<Chain> = (0..chains)
        .map(|_| Chain {
            x: from.clone(),
            f: f0,
            best_x: from.clone(),
            best: f0,
            k: vec![1.0; n],
            t0: temperature,
            k_accept: 1.0,
            accepted: 0,
        })
        .collect();
    let mut points = vec![0.0; chains * n];
    let mut values = vec![0.0; chains];
    let mut table = Table::new(limits.table_rows);
    let mut generations = 0u64;
    let mut stalled = false;
    loop {
        if limits.hit(eval.best_f) {
            note(&mut stops, Stop::Target);
        }
        if stalled {
            note(&mut stops, Stop::Stall);
        }
        if eval.evals.saturating_add(chains as u64) > max_evals {
            note(&mut stops, Stop::MaxEvals);
        }
        if generations >= max_generations {
            note(&mut stops, Stop::MaxGenerations);
        }
        if cancel() {
            note(&mut stops, Stop::Cancelled);
        }
        if !stops.is_empty() {
            break;
        }
        let mut meter = Meter::default();
        let drawn = state.iter().zip(points.chunks_exact_mut(n)).try_for_each(|(c, row)| {
            meter.check(4 * n, cancel)?;
            space
                .step(schedule, &c.x, |i| schedule.temperature(step0, c.k[i]), &mut draws, row)
                .ok_or(Stop::DrawsExhausted)
        });
        if let Err(stop) = drawn {
            stops.push(stop);
            break;
        }
        eval.run(&points, &mut values);
        generations += 1;
        let (gen_best, gen_median) = summary(&values);
        table.push(Row {
            run: 0,
            generation: generations,
            evals: eval.evals,
            best: eval.best_f,
            gen_best,
            gen_median,
            spread: schedule.temperature(state[0].t0, state[0].k_accept),
            aux: state[0].k.iter().map(|&k| schedule.temperature(step0, k)).fold(0.0, f64::max),
        });
        for (c, chain) in state.iter_mut().enumerate() {
            let Some(u) = draws.uniform() else {
                stops.push(Stop::DrawsExhausted);
                break;
            };
            let new = key(values[c]);
            let hot = schedule.temperature(chain.t0, chain.k_accept);
            let accept = if new.is_finite() {
                !chain.f.is_finite() || new <= chain.f || u < exp(-(new - chain.f) / hot)
            } else {
                !chain.f.is_finite()
            };
            if accept {
                chain.x.copy_from_slice(&points[c * n..(c + 1) * n]);
                chain.f = new;
                chain.accepted += 1;
                if new < chain.best {
                    chain.best = new;
                    chain.best_x.copy_from_slice(&chain.x);
                }
            }
            for k in &mut chain.k {
                *k += 1.0;
            }
            chain.k_accept += 1.0;
        }
        for chain in state.iter_mut() {
            if options.reanneal == 0 || chain.accepted < options.reanneal || !stops.is_empty() {
                continue;
            }
            if eval.evals.saturating_add(n as u64) > max_evals {
                stops.push(Stop::MaxEvals);
                break;
            }
            if cancel() {
                stops.push(Stop::Cancelled);
                break;
            }
            chain.accepted = 0;
            let mut out = vec![0.0; n];
            let block = (BLOCK / n).clamp(1, n);
            let mut trial = vec![0.0; block * n];
            for (b, some) in out.chunks_mut(block).enumerate() {
                if b > 0 && cancel() {
                    stops.push(Stop::Cancelled);
                    break;
                }
                let rows = &mut trial[..some.len() * n];
                for (i, row) in (b * block..).zip(rows.chunks_exact_mut(n)) {
                    row.copy_from_slice(&chain.best_x);
                    let h = 1e-6 * space.scale[i];
                    let up = row[i] + h;
                    let to = if up <= upper[i] { up } else { row[i] - h };
                    let to = to.max(lower[i]).min(upper[i]);
                    row[i] = if to.is_finite() { to } else { row[i] };
                }
                eval.run(rows, some);
            }
            if !stops.is_empty() {
                break;
            }
            // the change over the same relative step h/scale in every coordinate
            let slope: Vec<f64> = out.iter().map(|v| (v - chain.best).abs() / 1e-6).collect();
            let steepest = slope.iter().copied().filter(|s| s.is_finite()).fold(0.0, f64::max);
            if steepest > 0.0 {
                for (k, s) in chain.k.iter_mut().zip(&slope) {
                    let t = schedule.temperature(step0, *k);
                    let new = if *s > 0.0 && s.is_finite() { t * (steepest / s) } else { step0 };
                    // the index is at least 1, so the temperature at most step0
                    *k = schedule.index(step0, new);
                }
            }
            chain.back(schedule, 1.0);
        }
        stalled = progress.stalled(eval.best_f);
        if stalled {
            // a chain that is still above its best point has not settled: colder from there, and the count begins anew
            for chain in state.iter_mut().filter(|c| c.f - c.best > options.tol * c.best.abs().max(1.0)) {
                chain.back(schedule, 0.5);
                stalled = false;
            }
            if !stalled {
                progress.restart();
            }
        }
    }
    let (table, table_truncated) = table.finish();
    let mut solution = Solution {
        x: eval.best_x.clone(),
        f: eval.best_f,
        violation: 0.0,
        evals: eval.evals,
        constraint_evals: 0,
        generations,
        stops,
        runs: vec![],
        table,
        table_truncated,
        mean: vec![],
        polish: None,
    };
    if let Some(p) = &limits.polish {
        p.run(&mut solution, lower, upper, &[], &mut |points, values, _| eval.run_counted(points, values), cancel);
    }
    Ok(solution)
}
