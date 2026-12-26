//! 0/1, bounded and unbounded knapsack in exact integers. See SPEC.md for the conventions and the proofs.

mod arena;
mod canon;
mod core;
mod fptas;
mod greedy;
mod reduce;
mod table;

pub use fptas::fptas;

use greedy::Greedy;
use reduce::Reduced;

/// Largest number of items accepted: a piece of an item's copies has a 32-bit number (`arena`), and an item can have 64 pieces.
pub const MAX_ITEMS: usize = 1 << 26;
/// `Method::Auto` takes a table of at most this many cells before it takes the core search.
const SMALL_TABLE: u128 = 1 << 18;

/// Upper bound of one item.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bound {
    Finite(u64),
    Unbounded,
}

/// Which exact method to run.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    Auto,
    Core,
    WeightTable,
    ProfitTable,
}

/// The method that produced the result; `Greedy` means that no search was made: the bounds met, or a limit came first.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Used {
    Greedy,
    Core,
    WeightTable,
    ProfitTable,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// `value` is the optimum.
    Optimal,
    /// From [`fptas`]: `value >= (1 - eps) * optimum`.
    Approximate,
    /// A limit was reached: `value <= optimum <= upper_bound` and nothing more.
    Limit,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The input slices have different lengths.
    Length,
    /// More than [`MAX_ITEMS`] items.
    TooManyItems,
    /// This item has weight 0, a positive profit and no bound.
    Unbounded(usize),
    /// The optimum does not fit in a `u128`.
    Overflow,
    /// `eps` is not in (0,1).
    Epsilon,
    /// The callback asked to stop.
    Cancelled,
    /// An allocation of size O(n) failed.
    Memory,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Length => write!(f, "profits, weights and bounds differ in length"),
            Error::TooManyItems => write!(f, "more than {MAX_ITEMS} items"),
            Error::Unbounded(j) => write!(f, "unbounded: item {j} has weight 0, positive profit and no bound"),
            Error::Overflow => write!(f, "the optimum does not fit in 128 bits"),
            Error::Epsilon => write!(f, "eps must satisfy 0 < eps < 1"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory => write!(f, "out of memory"),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy, Debug)]
pub struct Options {
    /// Return the optimal solution of least weight, and among those the lexicographically largest.
    pub canonical: bool,
    pub method: Method,
    /// Limit on table cells plus merged states.
    pub work_limit: u64,
    /// Limit in bytes on tables, state lists and history.
    pub memory_limit: u64,
}

impl Default for Options {
    fn default() -> Self {
        Options { canonical: false, method: Method::Auto, work_limit: u64::MAX, memory_limit: 5 << 28 }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Solution {
    pub value: u128,
    pub x: Vec<u64>,
    pub weight: u64,
    pub status: Status,
    pub upper_bound: u128,
    /// `x` is proved to be the canonical optimal solution.
    pub canonical: bool,
    pub method: Used,
    pub work: u64,
}

/// Why a search stopped early.
pub(crate) enum Stop {
    Limit,
    Cancel,
}

/// Work and memory accounting, and the cancel callback.
pub(crate) struct Meter<'a> {
    pub work: u64,
    work_limit: u64,
    pub memory_limit: u64,
    cancel: &'a mut dyn FnMut() -> bool,
    since: u64,
}

impl<'a> Meter<'a> {
    pub fn new(opt: &Options, cancel: &'a mut dyn FnMut() -> bool) -> Self {
        Meter { work: 0, work_limit: opt.work_limit, memory_limit: opt.memory_limit, cancel, since: 0 }
    }
    /// Admit `units` of work, or stop before doing any of it.
    pub fn admit(&mut self, units: u128) -> Result<(), Stop> {
        if units > (self.work_limit - self.work) as u128 {
            return Err(Stop::Limit);
        }
        self.work += units as u64;
        Ok(())
    }
    pub fn memory(&self, bytes: u128) -> Result<(), Stop> {
        if bytes > self.memory_limit as u128 {
            Err(Stop::Limit)
        } else {
            Ok(())
        }
    }
    /// Report `units` done; asks the callback once per 2^16.
    #[inline]
    pub fn tick(&mut self, units: u64) -> Result<(), Stop> {
        self.since += units;
        if self.since >= 1 << 16 {
            self.poll()
        } else {
            Ok(())
        }
    }
    pub fn poll(&mut self) -> Result<(), Stop> {
        self.since = 0;
        if (self.cancel)() {
            Err(Stop::Cancel)
        } else {
            Ok(())
        }
    }
}

/// A solution given by its change against the greedy one: profit, weight, and the count per group.
#[derive(Clone, Debug)]
pub(crate) struct Change {
    pub dp: i128,
    pub dw: i128,
    pub delta: Vec<(u32, i128)>,
}

/// A result of a search in the reduced problem.
pub(crate) struct Found {
    pub best: Change,
    /// Upper bound on the profit, as a difference to the greedy profit; `None` when `best` is optimal.
    pub open: Option<i128>,
    /// `best` has the least weight among the optimal solutions.
    pub least: bool,
    pub used: Used,
}

/// Maximize `sum profits[j]*x[j]` with `sum weights[j]*x[j] <= capacity` and `0 <= x[j] <= bounds[j]`.
///
/// `cancel` is polled during the search; when it returns true the result is `Error::Cancelled`.
pub fn solve(
    profits: &[u64],
    weights: &[u64],
    bounds: &[Bound],
    capacity: u64,
    options: &Options,
    cancel: &mut dyn FnMut() -> bool,
) -> Result<Solution, Error> {
    let mut meter = Meter::new(options, cancel);
    let red = reduce::reduce(profits, weights, bounds, capacity, options.canonical, &mut meter)?;
    solve_reduced(red, options, &mut meter)
}

pub(crate) fn solve_reduced(red: Reduced, options: &Options, meter: &mut Meter) -> Result<Solution, Error> {
    let gr = Greedy::new(&red, meter).map_err(reduce::stopped)?;
    let Some(brk) = gr.brk else {
        // Everything fits: the only solution with every group at its limit.
        let x = red.spread(&gr.count);
        return finish(&red, x, gr.profit, gr.weight, Status::Optimal, gr.profit, options.canonical, Used::Greedy, meter);
    };
    reduce::poll(meter)?;
    let start = greedy::heuristics(&red, &gr, brk, meter).map_err(reduce::stopped)?;
    reduce::poll(meter)?;
    let found = match search(&red, &gr, brk, start, options, meter) {
        Ok(f) => f,
        Err(Stop::Cancel) => return Err(Error::Cancelled),
        // A search reports its own limit through `open`.
        Err(Stop::Limit) => return Err(Error::Memory),
    };
    let mut count = gr.count.clone();
    for &(g, d) in &found.best.delta {
        let c = &mut count[g as usize];
        *c = (*c as i128 + d) as u64;
    }
    let value = add(gr.profit, found.best.dp);
    let weight = (gr.weight as i128 + found.best.dw) as u64;
    let (status, upper) = match found.open {
        None => (Status::Optimal, value),
        Some(u) => (Status::Limit, add(gr.profit, u)),
    };
    let mut canonical = false;
    let mut x = None;
    if options.canonical && status == Status::Optimal && found.least {
        match canon::canonical(&red, &gr, brk, found.best.dp, found.best.dw, meter) {
            Ok(y) => {
                canonical = y.is_some();
                x = y;
            }
            Err(Stop::Cancel) => return Err(Error::Cancelled),
            Err(Stop::Limit) => {}
        }
    }
    let x = x.unwrap_or_else(|| red.spread(&count));
    finish(&red, x, value, weight, status, upper, canonical, found.used, meter)
}

fn search(red: &Reduced, gr: &Greedy, brk: usize, start: Change, options: &Options, meter: &mut Meter) -> Result<Found, Stop> {
    let gap = gr.gap(red, brk);
    let closed = start.dp >= gap;
    if options.method == Method::Auto || options.method == Method::Core {
        if closed && !options.canonical {
            return Ok(Found { best: start, open: None, least: false, used: Used::Greedy });
        }
        if options.method == Method::Auto && !closed {
            let pieces = red.piece_count() as u128;
            let by_weight = pieces.saturating_mul(red.cap as u128 + 1);
            let by_profit = pieces.saturating_mul((gr.profit + gap as u128).saturating_add(1));
            if by_weight.min(by_profit) <= SMALL_TABLE {
                return table::table(red, gr, start, gap, by_weight <= by_profit, meter);
            }
        }
        return core::core(red, gr, brk, start, options.canonical, meter);
    }
    table::table(red, gr, start, gap, options.method == Method::WeightTable, meter)
}

/// `a + d`, where the sum is known to be a value between 0 and 2^128 - 1.
pub(crate) fn add(a: u128, d: i128) -> u128 {
    if d >= 0 {
        a.saturating_add(d as u128)
    } else {
        a.saturating_sub(d.unsigned_abs())
    }
}

#[allow(clippy::too_many_arguments)]
fn finish(
    red: &Reduced,
    mut x: Vec<u64>,
    value: u128,
    weight: u64,
    status: Status,
    upper: u128,
    canonical: bool,
    method: Used,
    meter: &Meter,
) -> Result<Solution, Error> {
    for &(j, c) in &red.fixed {
        x[j as usize] += c;
    }
    let value = value.checked_mul(red.unit_p as u128).and_then(|v| v.checked_add(red.base)).ok_or(Error::Overflow)?;
    Ok(Solution {
        value,
        x,
        weight: weight * red.unit_w + red.fixed_weight,
        status,
        upper_bound: upper.saturating_mul(red.unit_p as u128).saturating_add(red.base),
        canonical,
        method,
        work: meter.work,
    })
}
