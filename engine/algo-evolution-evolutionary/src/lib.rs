//! Population methods for box-bounded black-box minimisation: CMA-ES with
//! restarts, particle swarm, a real/integer/permutation genetic algorithm and
//! simulated annealing.  SPEC.md defines every step, the order of the random
//! draws included; no method claims a global optimum.

mod cma;
mod eig;
mod ga;
mod math;
mod polish;
mod pso;
mod rng;
mod sa;

pub use cma::{default_lambda, minimize_cma, reflect, BoundMode, Cma, CmaOptions, CmaParams, Restarts};
pub use eig::{sym_eig, EigError, SymEig};
pub use ga::{
    blend, ga_permutation, minimize_ga, order_crossover, polynomial_mutation, power_mutation, sbx, Crossover,
    GaOptions, Mutation, PermMutation, PermOptions, PermSolution, Selection,
};
pub use polish::Polish;
pub use pso::{constriction, minimize_pso, PsoOptions, Topology};
pub use rng::{DrawSource, Draws};
pub use sa::{minimize_sa, SaOptions, Schedule};

/// The objective: rows of points, one value to fill per row (pre-filled with NaN).
pub type Batch<'a> = dyn FnMut(&[f64], &mut [f64]) + 'a;
/// Asked before every generation and inside long ones; `true` ends the run with [`Stop::Cancelled`].
pub type Cancel<'a> = dyn FnMut() -> bool + 'a;

/// The numbers that one array can hold in the address space.
pub(crate) const MAX_CELLS: usize = isize::MAX as usize / 8;
/// Trial points of the polish and of the re-annealing are given to the objective in blocks of about this many numbers,
/// so that n of them need no n x n array.
pub(crate) const BLOCK: usize = 1 << 22;

#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// No variables.
    Empty,
    /// A size limit of SPEC.md section 1.
    TooLarge,
    /// The bounds of this coordinate.
    BadBounds(usize),
    /// This coordinate of the start is outside the bounds (or not an integer where it must be).
    StartOutside(usize),
    NonFinite(&'static str),
    BadLength(&'static str),
    BadOption(&'static str),
    /// Only from [`Cma::tell`]: cancelled, nothing was changed.
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Empty => write!(f, "the problem has no variables"),
            Error::TooLarge => write!(f, "the problem or the population is too large"),
            Error::BadBounds(i) => write!(f, "unusable bounds for coordinate {i}"),
            Error::StartOutside(i) => write!(f, "coordinate {i} of the start violates its bounds"),
            Error::NonFinite(w) => write!(f, "{w} must be finite"),
            Error::BadLength(w) => write!(f, "{w} has the wrong length"),
            Error::BadOption(w) => write!(f, "option out of range: {w}"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}

impl std::error::Error for Error {}

/// Why a run ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    TolFun,
    TolX,
    TolXUp,
    NoEffectAxis,
    NoEffectCoord,
    ConditionCov,
    EqualFunValues,
    Stagnation,
    Target,
    Stall,
    MaxEvals,
    MaxGenerations,
    MaxRestarts,
    PopulationLimit,
    NumericalFailure,
    DrawsExhausted,
    Cancelled,
}

impl Stop {
    pub fn name(self) -> &'static str {
        match self {
            Stop::TolFun => "TolFun",
            Stop::TolX => "TolX",
            Stop::TolXUp => "TolXUp",
            Stop::NoEffectAxis => "NoEffectAxis",
            Stop::NoEffectCoord => "NoEffectCoord",
            Stop::ConditionCov => "ConditionCov",
            Stop::EqualFunValues => "EqualFunValues",
            Stop::Stagnation => "Stagnation",
            Stop::Target => "Target",
            Stop::Stall => "Stall",
            Stop::MaxEvals => "MaxEvals",
            Stop::MaxGenerations => "MaxGenerations",
            Stop::MaxRestarts => "MaxRestarts",
            Stop::PopulationLimit => "PopulationLimit",
            Stop::NumericalFailure => "NumericalFailure",
            Stop::DrawsExhausted => "DrawsExhausted",
            Stop::Cancelled => "Cancelled",
        }
    }
}

/// One row of the generation table (SPEC.md section 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Row {
    pub run: u32,
    pub generation: u64,
    pub evals: u64,
    pub best: f64,
    pub gen_best: f64,
    pub gen_median: f64,
    pub spread: f64,
    pub aux: f64,
}

/// One CMA-ES run between restarts.
#[derive(Debug, Clone, PartialEq)]
pub struct Run {
    pub lambda: usize,
    pub sigma0: f64,
    /// A run of the small regime of the bi-population rule.
    pub small: bool,
    pub evals: u64,
    pub generations: u64,
    /// The smallest finite value of this run, else +inf.
    pub best: f64,
    pub stops: Vec<Stop>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Polished {
    pub name: &'static str,
    /// The points it tried.  With constraints f is not called at the infeasible ones, so this can exceed [`Solution::evals`].
    pub evals: u64,
    /// The value before the polish.
    pub before: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub x: Vec<f64>,
    pub f: f64,
    pub violation: f64,
    pub evals: u64,
    pub constraint_evals: u64,
    pub generations: u64,
    pub stops: Vec<Stop>,
    pub runs: Vec<Run>,
    pub table: Vec<Row>,
    pub table_truncated: bool,
    pub mean: Vec<f64>,
    pub polish: Option<Polished>,
}

/// The options every method has.
#[derive(Debug, Clone, PartialEq)]
pub struct Limits {
    /// `None`: the default of the method.
    pub max_evals: Option<u64>,
    pub max_generations: Option<u64>,
    /// Stop when the best value is <= this.
    pub target: Option<f64>,
    /// Rows of the generation table to keep.
    pub table_rows: usize,
    pub polish: Option<Polish>,
}

impl Default for Limits {
    fn default() -> Self {
        Limits { max_evals: None, max_generations: None, target: None, table_rows: 10_000, polish: None }
    }
}

impl Limits {
    pub(crate) fn check(&self) -> Result<(), Error> {
        if self.max_evals == Some(0) {
            return Err(Error::BadOption("max_evals"));
        }
        if self.max_generations == Some(0) {
            return Err(Error::BadOption("max_generations"));
        }
        if self.target.is_some_and(f64::is_nan) {
            return Err(Error::BadOption("target"));
        }
        match &self.polish {
            Some(p) => p.check(),
            None => Ok(()),
        }
    }

    pub(crate) fn hit(&self, best: f64) -> bool {
        self.target.is_some_and(|t| best <= t)
    }
}

/// Adds a reason once.
pub(crate) fn note(stops: &mut Vec<Stop>, stop: Stop) {
    if !stops.contains(&stop) {
        stops.push(stop);
    }
}

/// For the loops inside one generation: asks `cancel` whenever 2^20 units of work (draws, products) are done.
#[derive(Default)]
pub(crate) struct Meter(usize);

impl Meter {
    pub(crate) fn check(&mut self, work: usize, cancel: &mut Cancel) -> Result<(), Stop> {
        self.0 = self.0.saturating_add(work);
        if self.0 >= 1 << 20 {
            self.0 = 0;
            if cancel() {
                return Err(Stop::Cancelled);
            }
        }
        Ok(())
    }
}

/// The indices 0..n in a stable order; asks `cancel` between parts of the work.
pub(crate) fn ranked(
    n: usize,
    order: impl Fn(usize, usize) -> std::cmp::Ordering,
    cancel: &mut Cancel,
) -> Result<Vec<usize>, Stop> {
    const RUN: usize = 1 << 16;
    let mut meter = Meter::default();
    let mut now: Vec<usize> = (0..n).collect();
    for run in now.chunks_mut(RUN) {
        meter.check(4 * run.len(), cancel)?;
        run.sort_by(|&i, &j| order(i, j));
    }
    let mut width = RUN;
    while width < n {
        let mut next = Vec::with_capacity(n);
        for pair in now.chunks(width.saturating_mul(2)) {
            let (mut a, mut b) = pair.split_at(width.min(pair.len()));
            while let (Some(&i), Some(&j)) = (a.first(), b.first()) {
                meter.check(1, cancel)?;
                // of equals the first run's first
                if order(j, i) == std::cmp::Ordering::Less {
                    next.push(j);
                    b = &b[1..];
                } else {
                    next.push(i);
                    a = &a[1..];
                }
            }
            next.extend_from_slice(a);
            next.extend_from_slice(b);
        }
        now = next;
        width = width.saturating_mul(2);
    }
    Ok(now)
}

/// Lower and upper bounds, checked.
pub(crate) fn check_bounds(n: usize, lo: &[f64], hi: &[f64], finite: bool) -> Result<(), Error> {
    if n == 0 {
        return Err(Error::Empty);
    }
    if lo.len() != n || hi.len() != n {
        return Err(Error::BadLength("bounds"));
    }
    for i in 0..n {
        let (l, u) = (lo[i], hi[i]);
        let both = l.is_finite() && u.is_finite();
        let open = l.is_finite() || l == f64::NEG_INFINITY;
        let shut = u.is_finite() || u == f64::INFINITY;
        if !open || !shut || l > u || (finite && !both) || (both && !(2.0 * (u - l)).is_finite()) {
            return Err(Error::BadBounds(i));
        }
    }
    Ok(())
}

pub(crate) fn check_start(x0: &[f64], lo: &[f64], hi: &[f64]) -> Result<(), Error> {
    if x0.len() != lo.len() {
        return Err(Error::BadLength("x0"));
    }
    if x0.iter().any(|v| !v.is_finite()) {
        return Err(Error::NonFinite("x0"));
    }
    match (0..x0.len()).find(|&i| x0[i] < lo[i] || x0[i] > hi[i]) {
        Some(i) => Err(Error::StartOutside(i)),
        None => Ok(()),
    }
}

/// Beyond this width sums of a few multiples of it can leave the range of f64: they are formed in smaller units,
/// powers of two, so that nothing else changes.
pub(crate) const WIDE: f64 = 1e300;

/// The ranking value: anything not finite is last.
#[inline]
pub(crate) fn key(f: f64) -> f64 {
    if f.is_finite() {
        f
    } else {
        f64::INFINITY
    }
}

/// Order of two values that are not NaN (0 and -0 are equal).
pub(crate) fn compare(a: f64, b: f64) -> std::cmp::Ordering {
    a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
}

/// Best has improved by no more than tol max(1, |now|) since `then`.
pub(crate) fn stalled(then: f64, now: f64, tol: f64) -> bool {
    then.is_finite() && now.is_finite() && then - now <= tol * now.abs().max(1.0)
}

/// Median; the mean of the middle two for an even count.  `v` is reordered.
pub(crate) fn median(v: &mut [f64]) -> f64 {
    let n = v.len();
    if n == 0 {
        return f64::INFINITY;
    }
    let (left, &mut m, _) = v.select_nth_unstable_by(n / 2, f64::total_cmp);
    if n % 2 == 1 {
        return m;
    }
    let below = left.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if below == m {
        m
    } else {
        0.5 * below + 0.5 * m
    }
}

/// The last best values, for [`stalled`] over `span` generations.
pub(crate) struct Progress {
    span: usize,
    tol: f64,
    /// Whether the run can last longer than `span`: if not, nothing is kept, nor for `usize::MAX`, which is no limit (a run
    /// can have more generations than a 32-bit `usize` counts).
    used: bool,
    bests: std::collections::VecDeque<f64>,
}

impl Progress {
    /// `most`: the generations the run has at most.
    pub(crate) fn new(span: usize, tol: f64, most: u64) -> Result<Self, Error> {
        if span == 0 {
            return Err(Error::BadOption("stall"));
        }
        if tol.is_nan() {
            return Err(Error::BadOption("tol"));
        }
        Ok(Progress { span, tol, used: span != usize::MAX && (span as u64) < most, bests: Default::default() })
    }

    /// Forgets the generations so far.
    pub(crate) fn restart(&mut self) {
        self.bests.clear();
    }

    /// Adds the best of a generation; true if it is within tol of the one `span` generations ago.
    pub(crate) fn stalled(&mut self, best: f64) -> bool {
        if !self.used {
            return false;
        }
        self.bests.push_back(best);
        if self.bests.len() <= self.span {
            return false;
        }
        self.bests.pop_front().is_some_and(|then| stalled(then, best, self.tol))
    }
}

pub(crate) struct Table {
    rows: Vec<Row>,
    cap: usize,
    truncated: bool,
}

impl Table {
    pub(crate) fn new(cap: usize) -> Self {
        Table { rows: Vec::new(), cap, truncated: false }
    }

    pub(crate) fn push(&mut self, row: Row) {
        if self.rows.len() < self.cap {
            self.rows.push(row);
        } else {
            self.truncated = true;
        }
    }

    pub(crate) fn finish(self) -> (Vec<Row>, bool) {
        (self.rows, self.truncated)
    }
}

/// Smallest value and median of a generation of raw values.
pub(crate) fn summary(values: &[f64]) -> (f64, f64) {
    let mut k: Vec<f64> = values.iter().map(|&v| key(v)).collect();
    let best = k.iter().copied().fold(f64::INFINITY, f64::min);
    (best, median(&mut k))
}

/// Calls the objective, counts, and keeps the best point.
pub(crate) struct Evaluator<'a, 'b> {
    f: &'a mut Batch<'b>,
    n: usize,
    pub(crate) evals: u64,
    pub(crate) best_x: Vec<f64>,
    pub(crate) best_f: f64,
}

impl<'a, 'b> Evaluator<'a, 'b> {
    pub(crate) fn new(f: &'a mut Batch<'b>, n: usize) -> Self {
        Evaluator { f, n, evals: 0, best_x: Vec::new(), best_f: f64::INFINITY }
    }

    pub(crate) fn run(&mut self, points: &[f64], values: &mut [f64]) {
        if values.is_empty() {
            return;
        }
        values.fill(f64::NAN);
        (self.f)(points, values);
        self.evals += values.len() as u64;
        if self.best_x.is_empty() {
            self.best_x = points[..self.n].to_vec();
        }
        for (p, &v) in points.chunks_exact(self.n).zip(values.iter()) {
            if v.is_finite() && v < self.best_f {
                self.best_f = v;
                self.best_x.copy_from_slice(p);
            }
        }
    }

    /// [`Self::run`] for the polish: (evaluations, constraint evaluations).
    pub(crate) fn run_counted(&mut self, points: &[f64], values: &mut [f64]) -> (u64, u64) {
        self.run(points, values);
        (values.len() as u64, 0)
    }
}
