//! Differential evolution (engine/algo-diffevol), for lib/_packs/diffevol.py.

use algohost::*;
use diffevol::{Crossover, Factor, Init, Mutation, Options, Progress, Status, Updating};

fn code(e: diffevol::Error) -> i32 {
    use diffevol::Error::*;
    match e {
        Cancelled => STOPPED,
        Memory => MEMORY,
        Shape => own(0),
        Bounds => own(1),
        NoInteger => own(2),
        Option => own(3),
        Start => own(4),
        TooFew => own(5),
        TooLarge => own(6),
        Source => own(7),
    }
}

/// The function that is minimized and its constraints, the caller's.
struct Problem {
    constraints: usize,
    watched: bool,
}

impl diffevol::Problem for Problem {
    fn value(&mut self, x: &[f64]) -> Option<f64> {
        let mut y = [0.0];
        self.values(x, &mut y)?;
        Some(y[0])
    }

    fn values(&mut self, xs: &[f64], out: &mut [f64]) -> Option<()> {
        callback(0, xs, out.len(), out)
    }

    fn constraints(&self) -> usize {
        self.constraints
    }

    fn violations(&mut self, x: &[f64], out: &mut [f64]) -> Option<()> {
        callback(1, x, 1, out)
    }

    fn generation(&mut self, now: &Progress) -> bool {
        if !self.watched {
            return stop();
        }
        let known = [now.fun, now.nit as f64, now.nfev as f64, now.convergence];
        let all = [now.x, &known, now.energies, now.population].concat();
        let mut enough = [0.0];
        callback(2, &all, 1, &mut enough).is_none() || enough[0] != 0.0
    }

    fn cancelled(&mut self) -> bool {
        stop()
    }
}

/// The caller's NumPy generator.
struct Draws;

impl diffevol::Source for Draws {
    fn uniform(&mut self) -> f64 {
        uniform()
    }

    fn below(&mut self, n: usize) -> usize {
        below(n)
    }

    fn below_in_shuffle(&mut self, n: usize) -> usize {
        below_in_shuffle(n)
    }
}

/// Minimize over a box.  Arrays: its lower and upper ends, a population scaled to [0, 1] or None, a start point or None,
/// which variables are integers (uint32) or None.  Numbers: the mutation, 1 for exponential crossover, popsize, the two
/// factors (the second NaN: constant), recombination, tol, atol, maxiter, maxfun (negative: none), 1 for deferred updating,
/// the kind of start (0 Latin hypercube, 1 random, 2 the given population), the number of constraints, the members, 1 if
/// the third function is called.  Functions: the values at the rows of X; the constraints' violations at x; after each
/// generation, with x, [fun, nit, nfev, convergence], the energies and the population in one row, 1 to stop.
/// Results: x, [fun, nit, nfev, status (0 converged, 1 maxiter, 2 maxfun, 3 stopped), feasible], population, energies.
pub const MINIMIZE: Kernel = Kernel {
    name: "diffevol",
    what: "Differential evolution",
    // (engine/algo-diffevol/SPEC.md: up to 4 n + 11 numbers a member, the results, and those of the constraints; and what
    // the third function gets)
    need: |x, len| {
        let (&[.., constraints, members, watched], &[n, ..]) = (x, len) else { return Need::default() };
        Need {
            work: 8.0 * members * ((5.0 + watched) * n + 6.0 * constraints + 25.0) + 128.0 * n,
            largest: 8.0 * (members * (n + 1.0).max(constraints) + n + 4.0),
            results: 16.0 * members * (n + 1.0),
        }
    },
    run: |call| {
        use Mutation::*;
        let [mutation, exponential, popsize, f0, f1, recombination, tol, atol, maxiter, maxfun, deferred, start, constraints, _, watched] = call.numbers()?;
        let (lo, hi, members, x0) = (call.f64s(0)?, call.f64s(1)?, call.f64s_or_none(2)?, call.f64s_or_none(3)?);
        let whole: Vec<bool> = call.u32s_or_none(4)?.unwrap_or_default().iter().map(|&w| w != 0).collect();
        let options = Options {
            mutation: *[Best1, Best2, Rand1, Rand2, CurrentToBest1, RandToBest1].get(mutation as usize).ok_or(HOST)?,
            crossover: if exponential != 0.0 { Crossover::Exponential } else { Crossover::Binomial },
            popsize: popsize as usize,
            factor: if f1.is_nan() { Factor::Constant(f0) } else { Factor::Dither(f0, f1) },
            recombination,
            tol,
            atol,
            maxiter: maxiter as usize,
            maxfun: (maxfun >= 0.0).then_some(maxfun as u64),
            init: match (start as u32, &members) {
                (0, _) => Init::LatinHypercube,
                (1, _) => Init::Random,
                (2, Some(m)) => Init::Unit(m),
                _ => return Err(HOST),
            },
            x0: x0.as_deref(),
            updating: if deferred != 0.0 { Updating::Deferred } else { Updating::Immediate },
            integrality: &whole,
        };
        let mut problem = Problem { constraints: constraints as usize, watched: watched != 0.0 };
        let m = diffevol::minimize(&mut problem, &lo, &hi, &options, &mut Draws).map_err(code)?;
        let status = match m.status {
            Status::Converged => 0.0,
            Status::MaxIterations => 1.0,
            Status::MaxEvaluations => 2.0,
            Status::Stopped => 3.0,
        };
        let size = m.energies.len();
        call.give_f64s(m.x)?;
        call.give_f64s(vec![m.fun, m.nit as f64, m.nfev as f64, status, m.feasible as u32 as f64])?;
        call.give(Array::F64(m.population), &[size, lo.len()])?;
        call.give_f64s(m.energies)
    },
};
