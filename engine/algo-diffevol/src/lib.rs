//! Differential evolution: a small value of f: R^n -> R over a box, by evolving a population of points.
//!
//! The steps, and the order in which random numbers are drawn, are those of scipy.optimize.differential_evolution
//! without its polishing. See SPEC.md.

mod evolve;
mod stats;

pub use evolve::minimize;

/// The largest population size times number of variables, and times number of constraints: what the address space
/// holds. Memory is the caller's to bound.
pub const MAX_CELLS: usize = usize::MAX >> 3;

/// What is minimized. A method that returns `None` stops the run with `Error::Cancelled`.
pub trait Problem {
    /// f(x). NaN counts as infinity.
    fn value(&mut self, x: &[f64]) -> Option<f64>;

    /// f at `out.len()` points, one after the other in `xs`: called instead of `value` for the initial population,
    /// and for all trials when `Updating::Deferred`.
    fn values(&mut self, xs: &[f64], out: &mut [f64]) -> Option<()> {
        let n = xs.len() / out.len().max(1);
        for (i, y) in out.iter_mut().enumerate() {
            *y = self.value(&xs[i * n..(i + 1) * n])?;
        }
        Some(())
    }

    /// The number of constraints.
    fn constraints(&self) -> usize {
        0
    }

    /// By how much x violates each constraint: 0 (or less) where it is met. NaN counts as infinity.
    /// f is not evaluated where a constraint is violated.
    fn violations(&mut self, _x: &[f64], _out: &mut [f64]) -> Option<()> {
        Some(())
    }

    /// Called after every generation; `true` ends the run with `Status::Stopped`.
    fn generation(&mut self, _now: &Progress) -> bool {
        false
    }

    /// Polled during the run; `true` ends it with `Error::Cancelled`.
    fn cancelled(&mut self) -> bool {
        false
    }
}

/// The random numbers of a run.
pub trait Source {
    /// Uniform in [0, 1).
    fn uniform(&mut self) -> f64;
    /// Uniform in 0..n, n >= 1; for the coordinate that is always mutated.
    fn below(&mut self, n: usize) -> usize;
    /// Uniform in 0..n, n >= 2; for the exchanges of a shuffle.
    fn below_in_shuffle(&mut self, n: usize) -> usize {
        self.below(n)
    }
}

/// How a mutant is made; x0 is the best member, r0 to r4 are different random members other than the target.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mutation {
    /// x0 + F (r0 - r1)
    Best1,
    /// x0 + F (r0 + r1 - r2 - r3)
    Best2,
    /// r0 + F (r1 - r2)
    Rand1,
    /// r0 + F (r1 + r2 - r3 - r4)
    Rand2,
    /// target + F (x0 - target + r0 - r1)
    CurrentToBest1,
    /// v + F (r1 - r2) with v = r0 + F (x0 - r0)
    RandToBest1,
}

/// The factor F; its values must be in [0, 2).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Factor {
    Constant(f64),
    /// Drawn uniformly between the two for each generation.
    Dither(f64, f64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Crossover {
    /// Each coordinate is taken from the mutant with the probability `recombination`, one always.
    Binomial,
    /// A cyclic run of coordinates, continued with the probability `recombination`.
    Exponential,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Updating {
    /// A better trial takes part in the same generation.
    Immediate,
    /// All trials are made from the old population, and evaluated together.
    Deferred,
}

#[derive(Clone, Copy, Debug)]
pub enum Init<'a> {
    LatinHypercube,
    Random,
    /// Members one after the other, at least 5, of n variables each; clipped to the bounds.
    Points(&'a [f64]),
    /// The same with every variable scaled to [0, 1].
    Unit(&'a [f64]),
}

#[derive(Clone, Copy, Debug)]
pub struct Options<'a> {
    pub mutation: Mutation,
    pub crossover: Crossover,
    /// The population has max(5, popsize * max(1, variables that are integers or have lo < hi)) members.
    pub popsize: usize,
    pub factor: Factor,
    /// In [0, 1].
    pub recombination: f64,
    pub tol: f64,
    pub atol: f64,
    pub maxiter: usize,
    /// f is never evaluated more often.
    pub maxfun: Option<u64>,
    pub init: Init<'a>,
    /// Takes the place of member 0.
    pub x0: Option<&'a [f64]>,
    pub updating: Updating,
    /// Empty, or for every variable whether it is an integer.
    pub integrality: &'a [bool],
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options {
            mutation: Mutation::Best1,
            crossover: Crossover::Binomial,
            popsize: 15,
            factor: Factor::Dither(0.5, 1.0),
            recombination: 0.7,
            tol: 0.01,
            atol: 0.0,
            maxiter: 1000,
            maxfun: None,
            init: Init::LatinHypercube,
            x0: None,
            updating: Updating::Immediate,
            integrality: &[],
        }
    }
}

/// The state after a generation.
#[derive(Clone, Copy, Debug)]
pub struct Progress<'a> {
    pub x: &'a [f64],
    pub fun: f64,
    pub nit: usize,
    pub nfev: u64,
    /// tol / (std / (|mean| + eps) + eps) of the energies, 0 while one is infinite.
    pub convergence: f64,
    /// Members one after the other, member 0 first.
    pub population: &'a [f64],
    pub energies: &'a [f64],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// std(energies) <= atol + tol |mean(energies)|, all of them finite.
    Converged,
    MaxIterations,
    MaxEvaluations,
    /// `Problem::generation` asked to stop.
    Stopped,
}

#[derive(Clone, Debug)]
pub struct Minimum {
    pub x: Vec<f64>,
    /// f(x); infinity if x violates a constraint.
    pub fun: f64,
    /// Generations begun.
    pub nit: usize,
    /// Points at which f was evaluated.
    pub nfev: u64,
    pub status: Status,
    /// Whether x meets all constraints.
    pub feasible: bool,
    /// The violations of x.
    pub violations: Vec<f64>,
    /// Members one after the other, x first.
    pub population: Vec<f64>,
    /// f of each member; infinity where a constraint is violated or the limit on evaluations was met.
    pub energies: Vec<f64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// No variables, or `hi`, `x0`, `integrality` or an initial population has the wrong length.
    Shape,
    /// A bound isn't finite, lo > hi, or hi - lo is too large for an f64.
    Bounds,
    /// An integer variable has no integer between its bounds.
    NoInteger,
    /// `factor` isn't in [0, 2), `recombination` isn't in [0, 1], or a tolerance isn't finite.
    Option,
    /// x0 or an initial population isn't finite, x0 is out of the bounds, or a scaled member isn't in [0, 1].
    Start,
    /// An initial population, or the 5 members of `Rand2`, are too few.
    TooFew,
    /// The population has more than `MAX_CELLS` numbers.
    TooLarge,
    /// The source gave a number out of its range.
    Source,
    Memory,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str(match self {
            Error::Shape => "the bounds, the start and the integrality must have the same number of variables, at least one",
            Error::Bounds => "the bounds must be finite, with lower <= upper",
            Error::NoInteger => "an integer variable has no integer between its bounds",
            Error::Option => "the mutation must be in [0, 2), the recombination in [0, 1], and the tolerances finite",
            Error::Start => "the start must be finite and within the bounds",
            Error::TooFew => "the population needs at least 5 members, 6 for rand2",
            Error::TooLarge => "the population is too large",
            Error::Source => "a random number is out of range",
            Error::Memory => "out of memory",
            Error::Cancelled => "cancelled",
        })
    }
}

impl std::error::Error for Error {}
