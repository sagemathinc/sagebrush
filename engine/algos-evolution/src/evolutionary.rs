//! CMA-ES, particle swarm, genetic algorithm and simulated annealing (engine/algo-evolution-evolutionary), for
//! lib/_packs/evolution_evolutionary.py.
//!
//! Functions of every kernel: the values at the rows of X; the genetic algorithm's second: their violations.
//!
//! The numbers of every kernel end with the same nine (`Common`): the seed's upper and lower 32 bits, the most
//! evaluations and generations, the target, the rows of the table to keep, the polish's first step, last step and most
//! evaluations.  NaN: none, or the method's default.
//!
//! Results: x, [f, violation, evaluations, those of the constraint, generations, 1 if rows of the table are missing, the
//! polish's evaluations (NaN: no polish), the value before it], the numbers of the reasons to stop (as `Stop` lists them),
//! the table (run, generation, evaluations, best, the generation's best and median, spread, aux).

use algohost::*;
use nu_opt_evolutionary::*;
use std::cell::Cell;

const F64: f64 = 8.0;
/// Bytes of a table's row, a CMA-ES run with its reasons, an index.
const ROW: f64 = 64.0;
const RUN: f64 = 128.0;
const INDEX: f64 = 4.0;
/// The numbers in a block of trial points (SPEC.md section 1), but for its last row.
const BLOCK: f64 = 4194304.0;
/// A list that doubles as it grows holds at most this many times its numbers, the old one still there.
const GROWN: f64 = 3.0;

fn code(e: Error) -> i32 {
    match e {
        Error::Empty => own(0),
        Error::TooLarge => own(1),
        Error::BadBounds(_) => own(2),
        Error::StartOutside(_) => own(3),
        Error::NonFinite(_) => own(4),
        Error::BadLength(_) => own(5),
        Error::BadOption(_) => own(6),
        Error::Cancelled => STOPPED,
    }
}

fn some(v: f64) -> Option<f64> {
    (!v.is_nan()).then_some(v)
}

fn count(v: f64) -> Option<usize> {
    some(v).map(|v| v as usize)
}

/// The numbers every kernel's end with.
struct Common([f64; 9]);

impl Common {
    fn of(numbers: &[f64]) -> Option<Common> {
        numbers.last_chunk().map(|&n| Common(n))
    }

    fn seed(&self) -> DrawSource<'static> {
        DrawSource::Seed((self.0[0] as u64) << 32 | self.0[1] as u64)
    }

    fn limits(&self) -> Limits {
        let [.., evals, generations, target, rows, step, tol, tries] = self.0;
        Limits {
            max_evals: some(evals).map(|v| v as u64),
            max_generations: some(generations).map(|v| v as u64),
            target: some(target),
            table_rows: rows as usize,
            polish: some(step).map(|step| Polish { step, tol, max_evals: tries as u64 }),
        }
    }

    /// The most generations of a run whose generations have `each` evaluations; the arguments: the method's defaults.
    fn generations(&self, evals: f64, generations: f64, each: f64) -> f64 {
        let [_, _, e, g, ..] = self.0;
        (some(e).unwrap_or(evals) / each + 1.0).min(some(g).unwrap_or(generations))
    }

    /// What every method needs beside its own arrays: the history of the best values for `stall` (none if the run can't be
    /// that long; a `stall` that `usize` can't hold is then `usize::MAX`, no limit, and one that a run can reach is refused here), the table (as it grows,
    /// or complete with its result), the points of a block of the polish (with a constraint, those that satisfy it once
    /// more) and some vectors of n.  `points`: the numbers of the largest array the method itself gives its function.
    fn need(&self, work: f64, points: f64, n: f64, stall: f64, generations: f64, copies: f64) -> Need {
        let [.., rows, step, _, _] = self.0;
        let rows = rows.min(generations);
        let history = if stall < generations { GROWN * F64 * (stall + 8.0) } else { 0.0 };
        let tries = if step.is_nan() { 0.0 } else { block(2.0 * n, n) };
        Need {
            work: work + history + GROWN * ROW * (rows + 4.0) + F64 * (copies * tries + 32.0 * n + 64.0),
            largest: (F64 * points.max(tries).max(4.0 * n)).max(2.0 * ROW * (rows + 4.0)).max(history),
            results: F64 * (2.0 * points.max(tries) + 4.0 * n + 32.0) + ROW * rows,
        }
    }
}

/// The numbers of a block out of `rows` trial points of n.
fn block(rows: f64, n: f64) -> f64 {
    (rows * n).min(BLOCK.max(n))
}

/// Runs a method with the caller's functions.  When one of them raised, nothing more is evaluated and the method ends as
/// if cancelled; neither has a result.
fn with<T>(run: impl FnOnce(&mut Batch, &mut Batch, &mut Cancel) -> Result<T, Error>, stops: impl Fn(&T) -> &[Stop]) -> Result<T, i32> {
    let failed = Cell::new(false);
    let ask = |i: u32, points: &[f64], values: &mut [f64]| {
        if !failed.get() && callback(i, points, values.len(), values).is_none() {
            failed.set(true);
        }
    };
    let done = run(&mut |x, y| ask(0, x, y), &mut |x, y| ask(1, x, y), &mut || failed.get() || stop()).map_err(code)?;
    if failed.get() || stops(&done).contains(&Stop::Cancelled) { Err(STOPPED) } else { Ok(done) }
}

fn give_stops(call: &mut Call, stops: &[Stop]) -> Result<(), i32> {
    let stops: Vec<u32> = stops.iter().map(|&s| s as u32).collect();
    let n = stops.len();
    call.give(Array::U32(stops), &[n])
}

fn give_table(call: &mut Call, table: Vec<Row>) -> Result<(), i32> {
    let rows = table.len();
    let mut out = Vec::with_capacity(8 * rows);
    for r in table {
        out.extend([r.run as f64, r.generation as f64, r.evals as f64, r.best, r.gen_best, r.gen_median, r.spread, r.aux]);
    }
    call.give(Array::F64(out), &[rows, 8])
}

/// The results of every kernel but the permutations'.
fn give(call: &mut Call, s: Solution) -> Result<(), i32> {
    let (tries, before) = s.polish.map_or((f64::NAN, f64::NAN), |p| (p.evals as f64, p.before));
    call.give_f64s(s.x)?;
    call.give_f64s(vec![
        s.f,
        s.violation,
        s.evals as f64,
        s.constraint_evals as f64,
        s.generations as f64,
        s.table_truncated as u32 as f64,
        tries,
        before,
    ])?;
    give_stops(call, &s.stops)?;
    give_table(call, s.table)
}

/// CMA-ES.  Arrays: the start, the lower and upper bounds, the initial deviations relative to sigma0 or None.  Numbers:
/// sigma0, the population, 1 for negative weights, 1 for a diagonal covariance, 1 for reflection at the bounds, tol_fun,
/// tol_x (NaN: 1e-12 sigma0), the most restarts, 1 for the bi-population rule, and the common nine.  More results: the
/// final mean; the runs (population, sigma0, 1 if small, evaluations, generations, best, the reasons to stop as bits).
pub const CMA: Kernel = Kernel {
    name: "cma",
    what: "CMA-ES",
    // The matrix (n^2 numbers, or n of a diagonal one) is there five times: C, its root and its eigenvectors, and in a
    // decomposition two of the solver's or the new root and vectors; the update has a copy of C instead.  A population l:
    // z, y, x and the points in the box, 4 l n; values, penalized values, the ranking (2 arrays of indices), weights, the
    // last values, and the update's terms (16 bytes each, a growing list).  The largest population: it doubles at a
    // restart, and one that the evaluations left don't allow is not made; those before it have had at least l - l0.  The
    // smaller ones together are no larger, and what they leave may lie in pieces too small for it: twice, with restarts.  The
    // histories: 20000 bests and medians, 10 + 30 n/l and (20 + 3 n)/l values, windows of 12000 for their medians.
    need: |x, len| {
        let (&[_, population, _, diagonal, _, _, _, restarts, _, ..], &[n, ..], Some(common)) = (x, len, Common::of(x)) else {
            return Need::default();
        };
        let evals = some(common.0[2]).unwrap_or(1e4 * n);
        let most = (population * 2f64.powf(restarts.min(1000.0))).min((evals + population) / 2.0).max(population);
        let matrix = if diagonal != 0.0 { n } else { n * n };
        let generations = common.generations(1e4 * n, f64::INFINITY, population);
        let runs = (restarts + 1.0).min(evals / population + 2.0);
        let histories = 2.0 * generations.min(20000.0) + 33.0 * n / population + 60.0;
        let times = if restarts > 0.0 { 2.0 } else { 1.0 };
        let work = F64 * (5.0 * matrix + times * most * (4.0 * n + 18.0) + GROWN * histories + 12000.0) + (GROWN + 1.0) * RUN * runs;
        let need = common.need(work, most * n, n, f64::INFINITY, generations, 1.0);
        Need { largest: need.largest.max(F64 * matrix).max(2.0 * RUN * runs).max(32.0 * most).max(F64 * 40000.0), results: need.results + RUN * runs, ..need }
    },
    run: |call| {
        let [sigma0, population, active, diagonal, reflected, tol_fun, tol_x, restarts, bipop, ..] = call.numbers::<18>()?;
        let common = Common::of(&call.numbers).ok_or(HOST)?;
        let (x0, lo, hi) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let max_restarts = restarts as u32;
        let options = CmaOptions {
            lambda: Some(population as usize),
            active: active != 0.0,
            diagonal: Some(diagonal != 0.0),
            scales: call.f64s_or_none(3)?,
            bounds: if reflected != 0.0 { BoundMode::Reflect } else { BoundMode::Penalty },
            tol_fun,
            tol_x: some(tol_x),
            restarts: match (max_restarts, bipop != 0.0) {
                (0, _) => Restarts::None,
                (_, false) => Restarts::Ipop { max_restarts },
                (_, true) => Restarts::Bipop { max_restarts },
            },
            limits: common.limits(),
        };
        let mut s = with(|f, _, cancel| minimize_cma(&x0, sigma0, &lo, &hi, &options, common.seed(), f, cancel), |s| &s.stops)?;
        let (mean, runs) = (std::mem::take(&mut s.mean), std::mem::take(&mut s.runs));
        give(call, s)?;
        call.give_f64s(mean)?;
        let rows = runs.len();
        let mut out = Vec::with_capacity(7 * rows);
        for r in runs {
            let bits: u32 = r.stops.iter().map(|&s| 1 << s as u32).sum();
            out.extend([r.lambda as f64, r.sigma0, r.small as u32 as f64, r.evals as f64, r.generations as f64, r.best, bits as f64]);
        }
        call.give(Array::F64(out), &[rows, 7])
    },
};

/// Particle swarm.  Arrays: the lower and upper bounds, a start point or None.  Numbers: the swarm, the inertia, the pulls
/// to a particle's own and its neighbours' best, the neighbours (0 all, 1 a ring, 2 random ones), stall, tol, and the common nine.
pub const PARTICLE_SWARM: Kernel = Kernel {
    name: "particle_swarm",
    what: "Particle swarm optimization",
    // Points, velocities and best points, 3 s n; values, best values and a copy for the median, 3 s.
    need: |x, len| {
        let (&[swarm, _, _, _, _, stall, _, ..], &[n, ..], Some(common)) = (x, len, Common::of(x)) else { return Need::default() };
        let generations = common.generations(f64::INFINITY, 200.0 * n, swarm);
        common.need(F64 * swarm * (3.0 * n + 4.0), swarm * n, n, stall, generations, 1.0)
    },
    run: |call| {
        let [swarm, inertia, c1, c2, topology, stall, tol, ..] = call.numbers::<16>()?;
        let common = Common::of(&call.numbers).ok_or(HOST)?;
        let (lo, hi, x0) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let options = PsoOptions {
            swarm: swarm as usize,
            inertia,
            c1,
            c2,
            topology: *[Topology::Global, Topology::Ring, Topology::Adaptive].get(topology as usize).ok_or(HOST)?,
            stall: stall as usize,
            tol,
            limits: common.limits(),
        };
        let s = with(|f, _, cancel| minimize_pso(x0.as_deref(), &lo, &hi, &options, common.seed(), f, cancel), |s| &s.stops)?;
        give(call, s)
    },
};

fn selection(k: f64) -> Selection {
    count(k).map_or(Selection::StochasticUniform, Selection::Tournament)
}

/// Genetic algorithm.  Arrays: the lower and upper bounds, a start point or None, which variables are integers (uint32) or
/// None.  Numbers: the population, the elite, the tournaments' size (NaN: stochastic uniform selection), the crossover (0
/// scattered, 1 blend, 2 simulated binary) and its parameter, the fraction of pairs crossed, the mutation (0 polynomial, 1
/// power), its parameter, its probability, the exponent for integers, stall, tol, 1 if there is a constraint, and the common nine.
pub const GENETIC: Kernel = Kernel {
    name: "genetic",
    what: "Genetic algorithm",
    // Two generations, 2 p n; values, violations and copies of the elite's, 4 p; ranks (2 numbers), 2 arrays of indices (1
    // number together), the parents (indices, a growing list), the median's copy.  With a constraint: the points that
    // satisfy it, their indices (a growing list) and values.
    need: |x, len| {
        let (&[population, elite, _, _, _, _, _, _, _, _, stall, _, constraint, ..], &[n, ..], Some(common)) = (x, len, Common::of(x)) else {
            return Need::default();
        };
        let each = (population - elite).max(1.0);
        let generations = common.generations(f64::INFINITY, 100.0 * n, each);
        let work = population * (F64 * ((2.0 + constraint) * n + 9.0) + 2.0 * GROWN * INDEX);
        common.need(work + 32.0 * n, population * n, n, stall, generations, 1.0 + constraint)
    },
    run: |call| {
        let [population, elite, tournament, crossover, spread, fraction, mutation, strength, probability, power, stall, tol, constraint, ..] =
            call.numbers::<22>()?;
        let common = Common::of(&call.numbers).ok_or(HOST)?;
        let (lo, hi, x0) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?);
        let options = GaOptions {
            population: Some(population as usize),
            elite: Some(elite as usize),
            selection: selection(tournament),
            crossover: *[Crossover::Scattered, Crossover::Blend(spread), Crossover::Sbx(spread)].get(crossover as usize).ok_or(HOST)?,
            crossover_fraction: fraction,
            mutation: if mutation == 0.0 { Mutation::Polynomial(strength) } else { Mutation::Power(strength) },
            mutation_probability: some(probability),
            integer: call.u32s_or_none(3)?.unwrap_or_default().iter().map(|&w| w != 0).collect(),
            integer_power: power,
            stall: stall as usize,
            tol,
            limits: common.limits(),
        };
        let s = with(
            |f, g, cancel| {
                let g = (constraint != 0.0).then_some(g);
                minimize_ga(x0.as_deref(), &lo, &hi, &options, common.seed(), f, g, cancel)
            },
            |s| &s.stops,
        )?;
        give(call, s)
    },
};

/// Genetic algorithm over the orders of 0..n-1.  Arrays: a first order (uint32).  Numbers: the population, the elite, the
/// tournaments' size (NaN: stochastic uniform selection), the fraction of pairs crossed, 0 to exchange two entries or 1 to
/// reverse a part, its probability, stall, tol, and the common nine (no polish).  Its first result is uint32.
pub const GENETIC_ORDER: Kernel = Kernel {
    name: "genetic_order",
    what: "Genetic algorithm",
    // Two generations of indices, 2 p n; the orders as the function gets them, p n numbers; the rest as above.
    need: |x, len| {
        let (&[population, elite, _, _, _, _, stall, _, ..], &[n, ..], Some(common)) = (x, len, Common::of(x)) else { return Need::default() };
        let each = (population - elite).max(1.0);
        let generations = common.generations(f64::INFINITY, 100.0 * n, each);
        let work = population * ((2.0 * INDEX + F64) * n + F64 * 9.0 + GROWN * INDEX);
        common.need(work, population * n, n, stall, generations, 0.0)
    },
    run: |call| {
        let [population, elite, tournament, fraction, reverse, probability, stall, tol, ..] = call.numbers::<17>()?;
        let common = Common::of(&call.numbers).ok_or(HOST)?;
        let start = call.u32s(0)?;
        let options = PermOptions {
            population: Some(population as usize),
            elite: Some(elite as usize),
            selection: selection(tournament),
            crossover_fraction: fraction,
            mutation: if reverse != 0.0 { PermMutation::Inversion } else { PermMutation::Swap },
            mutation_probability: probability,
            stall: stall as usize,
            tol,
            limits: common.limits(),
        };
        let mut points = Vec::new();
        let s = with(
            |f, _, cancel| {
                let mut orders = |rows: &[u32], values: &mut [f64]| {
                    // (the first generation has the most)
                    points.clear();
                    points.reserve_exact(rows.len());
                    points.extend(rows.iter().map(|&v| v as f64));
                    f(&points, values)
                };
                ga_permutation(start.len(), Some(&start), &options, common.seed(), &mut orders, cancel)
            },
            |s| &s.stops,
        )?;
        let n = s.order.len();
        call.give(Array::U32(s.order), &[n])?;
        call.give_f64s(vec![s.f, 0.0, s.evals as f64, 0.0, s.generations as f64, s.table_truncated as u32 as f64, f64::NAN, f64::NAN])?;
        give_stops(call, &s.stops)?;
        give_table(call, s.table)
    },
};

/// Simulated annealing.  Arrays: the start, the lower and upper bounds, the step units or None.  Numbers: 1 for the Boltzmann
/// schedule, the chains, the step temperature, the temperature (NaN: from 20 trial points), the accepted moves between
/// re-annealings (0: never), stall (NaN: 500 n), tol, and the common nine.
pub const ANNEALING: Kernel = Kernel {
    name: "annealing",
    what: "Simulated annealing",
    // Of each chain its point, best point and indices, 3 n, and 14 numbers with the lists' own; the candidates and two arrays
    // of values, c (n + 2); 20 first points; a block of the re-annealing's.
    need: |x, len| {
        let (&[_, chains, _, _, reanneal, stall, _, ..], &[n, ..], Some(common)) = (x, len, Common::of(x)) else { return Need::default() };
        let generations = common.generations(3000.0 * n, f64::INFINITY, chains);
        let again = if reanneal > 0.0 { block(n, n) } else { 0.0 };
        let work = F64 * (chains * (4.0 * n + 16.0) + 20.0 * n + again + 64.0);
        common.need(work, (chains * n).max(20.0 * n).max(again), n, some(stall).unwrap_or(500.0 * n), generations, 1.0)
    },
    run: |call| {
        let [boltzmann, chains, step, temperature, reanneal, stall, tol, ..] = call.numbers::<16>()?;
        let common = Common::of(&call.numbers).ok_or(HOST)?;
        let (x0, lo, hi) = (call.f64s(0)?, call.f64s(1)?, call.f64s(2)?);
        let options = SaOptions {
            schedule: if boltzmann != 0.0 { Schedule::Boltzmann } else { Schedule::Fast },
            chains: chains as usize,
            scale: call.f64s_or_none(3)?,
            step_temperature: step,
            temperature: some(temperature),
            reanneal: reanneal as u64,
            stall: count(stall),
            tol,
            limits: common.limits(),
        };
        let s = with(|f, _, cancel| minimize_sa(&x0, &lo, &hi, &options, common.seed(), f, cancel), |s| &s.stops)?;
        give(call, s)
    },
};
