//! Particle swarm, SPEC.md section 4.
use crate::{
    check_bounds, check_start, cma::unstarted, summary, Batch, Cancel, DrawSource, Draws, Error, Evaluator, Limits,
    Meter, Progress, Row, Solution, Stop, Table, MAX_CELLS, WIDE,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Topology {
    Global,
    /// Particles i-1, i, i+1.
    Ring,
    /// Random informants; their number grows while the best value does not improve.
    Adaptive,
}

#[derive(Debug, Clone, PartialEq)]
pub struct PsoOptions {
    pub swarm: usize,
    pub inertia: f64,
    /// Pull to the particle's own best.
    pub c1: f64,
    /// Pull to the best of its neighbourhood.
    pub c2: f64,
    pub topology: Topology,
    pub stall: usize,
    pub tol: f64,
    pub limits: Limits,
}

impl Default for PsoOptions {
    fn default() -> Self {
        PsoOptions {
            swarm: 40,
            inertia: 0.7298,
            c1: 1.49618,
            c2: 1.49618,
            topology: Topology::Adaptive,
            stall: 20,
            tol: 1e-6,
            limits: Limits::default(),
        }
    }
}

/// The constriction coefficient 2/|2 - phi - sqrt(phi^2 - 4 phi)| of Clerc and Kennedy; `None` unless 4 < phi < inf.
pub fn constriction(phi: f64) -> Option<f64> {
    // sqrt(phi) sqrt(phi - 4): no overflow
    (phi > 4.0 && phi.is_finite()).then(|| 2.0 / (phi - 2.0 + phi.sqrt() * (phi - 4.0).sqrt()))
}

pub fn minimize_pso(
    x0: Option<&[f64]>,
    lower: &[f64],
    upper: &[f64],
    options: &PsoOptions,
    source: DrawSource,
    f: &mut Batch,
    cancel: &mut Cancel,
) -> Result<Solution, Error> {
    let n = lower.len();
    check_bounds(n, lower, upper, true)?;
    if let Some(x) = x0 {
        check_start(x, lower, upper)?;
    }
    let limits = &options.limits;
    limits.check()?;
    let s = options.swarm;
    if s == 0 {
        return Err(Error::BadOption("swarm"));
    }
    if s > MAX_CELLS / n {
        return Err(Error::TooLarge);
    }
    if ![options.inertia, options.c1, options.c2].iter().all(|v| v.abs() <= 1e3) {
        return Err(Error::BadOption("inertia, c1, c2"));
    }
    let max_evals = limits.max_evals.unwrap_or(u64::MAX);
    let max_generations = limits.max_generations.unwrap_or(200 * n as u64);
    let mut progress = Progress::new(options.stall, options.tol, max_generations.min(max_evals / s as u64))?;
    let mut draws = Draws::new(source)?;

    if max_evals < s as u64 {
        return Err(Error::BadOption("max_evals below one generation"));
    }

    let mut x = vec![0.0; s * n];
    let mut v = vec![0.0; s * n];
    let mut meter = Meter::default();
    let ready = (|| {
        for (i, (xi, vi)) in x.chunks_exact_mut(n).zip(v.chunks_exact_mut(n)).enumerate() {
            meter.check(2 * n, cancel)?;
            let mut draw = || draws.uniform().ok_or(Stop::DrawsExhausted);
            for d in 0..n {
                xi[d] = match x0 {
                    Some(x0) if i == 0 => x0[d],
                    _ => (lower[d] + draw()? * (upper[d] - lower[d])).min(upper[d]),
                };
            }
            for d in 0..n {
                vi[d] = (lower[d] - xi[d]) + draw()? * (upper[d] - lower[d]);
            }
        }
        Ok(())
    })();
    if let Err(stop) = ready {
        return Ok(unstarted(x0.unwrap_or(lower), stop));
    }
    if cancel() {
        return Ok(unstarted(x0.unwrap_or(lower), Stop::Cancelled));
    }
    let mut eval = Evaluator::new(f, n);
    let mut table = Table::new(limits.table_rows);
    let mut generations = 0u64;
    let mut values = vec![0.0; s];
    let mut own = vec![f64::INFINITY; s];
    let mut own_x = x.clone();
    let least = (s / 4).max(2).min(s);
    let mut informants = least;
    let wide: Vec<usize> = (0..n).filter(|&d| upper[d] > lower[d]).collect();

    let mut stops = Vec::new();
    loop {
        let before = eval.best_f;
        eval.run(&x, &mut values);
        generations += 1;
        for i in 0..s {
            if values[i].is_finite() && values[i] < own[i] {
                own[i] = values[i];
                own_x[i * n..(i + 1) * n].copy_from_slice(&x[i * n..(i + 1) * n]);
            }
        }
        if generations > 1 {
            informants = if eval.best_f < before { least } else { (informants + least).min(s) };
        }
        let (gen_best, gen_median) = summary(&values);
        let mut speed = 0.0;
        for vi in v.chunks_exact(n) {
            speed += wide.iter().map(|&d| vi[d].abs() / (upper[d] - lower[d])).sum::<f64>();
        }
        table.push(Row {
            run: 0,
            generation: generations,
            evals: eval.evals,
            best: eval.best_f,
            gen_best,
            gen_median,
            spread: speed / (s * wide.len().max(1)) as f64,
            aux: match options.topology {
                Topology::Global => s,
                Topology::Ring => s.min(3),
                Topology::Adaptive => informants,
            } as f64,
        });
        if limits.hit(eval.best_f) {
            stops.push(Stop::Target);
        }
        if progress.stalled(eval.best_f) {
            stops.push(Stop::Stall);
        }
        if eval.evals.saturating_add(s as u64) > max_evals {
            stops.push(Stop::MaxEvals);
        }
        if generations >= max_generations {
            stops.push(Stop::MaxGenerations);
        }
        if cancel() {
            stops.push(Stop::Cancelled);
        }
        if !stops.is_empty() {
            break;
        }
        // the move: informants of particle i, then its uniforms
        let first = |a: usize, b: usize| if (own[b], b) < (own[a], a) { b } else { a };
        let global = (1..s).fold(0, first);
        let mut meter = Meter::default();
        let moved = (|| {
            for i in 0..s {
                meter.check(informants + 2 * n, cancel)?;
                let guide = match options.topology {
                    Topology::Global => global,
                    Topology::Ring => first(first(i, (i + s - 1) % s), (i + 1) % s),
                    Topology::Adaptive => {
                        let mut g = i;
                        for k in 1..=informants {
                            if k % (1 << 20) == 0 && cancel() {
                                return Err(Stop::Cancelled);
                            }
                            g = first(g, draws.index(s).ok_or(Stop::DrawsExhausted)?);
                        }
                        g
                    }
                };
                for d in 0..n {
                    let (Some(u1), Some(u2)) = (draws.uniform(), draws.uniform()) else {
                        return Err(Stop::DrawsExhausted);
                    };
                    let at = i * n + d;
                    // the factors are at most 1000
                    let s = if upper[d] - lower[d] > WIDE { 1.0 / 65536.0 } else { 1.0 };
                    let mut speed = (options.inertia * (v[at] * s)
                        + options.c1 * u1 * ((own_x[at] - x[at]) * s)
                        + options.c2 * u2 * ((own_x[guide * n + d] - x[at]) * s))
                        / s;
                    let mut to = x[at] + speed;
                    if to < lower[d] {
                        (to, speed) = (lower[d], 0.0);
                    } else if to > upper[d] {
                        (to, speed) = (upper[d], 0.0);
                    }
                    x[at] = to;
                    v[at] = speed;
                }
            }
            Ok(())
        })();
        if let Err(stop) = moved {
            stops.push(stop);
            break;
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
