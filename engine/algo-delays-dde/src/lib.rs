//! Delay differential equations y'(t) = f(t, y(t), y(t-L_1), ..., y(t-L_m)) with constant lags, by the (2,3) pair of
//! Bogacki and Shampine, its cubic interpolant, and mesh points on every low-order jump. See SPEC.md.

mod dense;
mod events;
mod past;
mod solver;
mod tableau;
mod tree;

use dense::Store;
pub use dense::StepView;
pub use past::Past;
pub use solver::solve;
pub use tree::Break;

/// f(t, y, z, dy): z[j*n..(j+1)*n] is y(t - lags[j]); dy is to be filled.
pub type LaggedFn<'a, E> = dyn FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a;
/// f(t, y, past, dy): asks `past` for the earlier values it needs.
pub type PastFn<'a, E> = dyn FnMut(f64, &[f64], &mut Past<'_, E>, &mut [f64]) -> Result<(), E> + 'a;
pub type HistoryFn<'a, E> = dyn FnMut(f64, &mut [f64]) -> Result<(), E> + 'a;
/// Asked between attempts, in the search for an event and while the breaks are computed; true ends the run with `Error::Cancelled`.
pub type StopFn<'a> = dyn FnMut() -> bool + 'a;
/// Called with every accepted mesh point; Ok(false) stops the run.
pub type StepFn<'a, E> = dyn FnMut(f64, &[f64]) -> Result<bool, E> + 'a;

/// The right-hand side, or the event functions (which fill `count` values instead of n).
pub enum Rhs<'a, E> {
    Lagged(&'a mut LaggedFn<'a, E>),
    Past(&'a mut PastFn<'a, E>),
}

/// y(t) before the start of the solution.
pub enum History<'a, E> {
    Constant(&'a [f64]),
    Function(&'a mut HistoryFn<'a, E>),
}

pub struct Events<'a, E> {
    pub g: Rhs<'a, E>,
    /// One entry for each event function: does its zero end the run?
    pub terminal: &'a [bool],
    /// Zeros to report: 0 all, positive only where g increases, negative only where it decreases.
    pub direction: &'a [i8],
}

pub struct Problem<'a, E> {
    /// Number of equations.
    pub n: usize,
    pub lags: &'a [f64],
    pub history: History<'a, E>,
    pub t0: f64,
    pub tf: f64,
    /// An earlier solution to continue from t0, a point of its range. `history` is then what lies before its start. One
    /// that is `Status::Paused` goes on where it was, as if it hadn't paused: the rest of the problem and the options
    /// must be the same.
    pub prior: Option<Solution>,
    pub events: Option<Events<'a, E>>,
    pub on_step: Option<&'a mut StepFn<'a, E>>,
    pub stop: Option<&'a mut StopFn<'a>>,
}

impl<'a, E> Problem<'a, E> {
    pub fn new(n: usize, lags: &'a [f64], history: History<'a, E>, t0: f64, tf: f64) -> Self {
        Problem { n, lags, history, t0, tf, prior: None, events: None, on_step: None, stop: None }
    }
}

/// The error norm of a step; the exact formulas are in SPEC.md, Method 5.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Norm {
    Max,
    Two,
    Rms,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Options {
    pub rtol: f64,
    /// One entry, or one for each equation (`Norm::Two`: one entry).
    pub atol: Vec<f64>,
    pub norm: Norm,
    /// None: (tf - t0) / 10.
    pub max_step: Option<f64>,
    pub initial_step: Option<f64>,
    /// y(t0) if it isn't the history's value there (InitialY), or, with a prior solution, not that solution's.
    pub y0: Option<Vec<f64>>,
    /// Known jumps of the history (t <= t0) and of f as a function of t.
    pub jumps: Vec<Break>,
    /// The caller's own bounds; none by default. On attempted steps,
    pub max_steps: usize,
    /// on distinct breaks,
    pub max_breaks: usize,
    /// and on the f64 values kept: 4n + 3 for a step, n + 2 for an event (a prior solution's included).
    pub max_stored: usize,
    /// Pause (`Status::Paused`) before the first attempt after the steps and events of this call have taken this many
    /// f64 values: 4n + 3 for a step, 2n + 19 for an event (`Solution::into_parts` holds it twice for a moment). It may
    /// be exceeded by one step and 4 events for each event function. None by default.
    pub pause: usize,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            rtol: 1e-3,
            atol: vec![1e-6],
            norm: Norm::Max,
            max_step: None,
            initial_step: None,
            y0: None,
            jumps: Vec::new(),
            max_steps: usize::MAX,
            max_breaks: usize::MAX,
            max_stored: usize::MAX,
            pause: usize::MAX,
        }
    }
}

impl Options {
    /// MATLAB's `Jumps`, which has no orders: up to t0 phi itself may jump, after it only y'.
    pub fn set_jumps(&mut self, times: &[f64], t0: f64) {
        self.jumps = times.iter().map(|&t| Break { t, order: (t > t0) as u8 }).collect();
    }
}

#[derive(Debug, Clone, PartialEq)]
pub enum Error<E> {
    /// An argument out of range; the text says which.
    Input(&'static str),
    /// More than `max_breaks` points where a low derivative jumps.
    TooManyBreaks,
    /// `Past::value` was asked for y(s) at s later than the current time t, or at an s that isn't finite.
    Future { t: f64, s: f64 },
    /// `Problem::stop` said so.
    Cancelled,
    /// What a user function returned.
    User(E),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Done,
    TerminalEvent,
    Stopped,
    MaxSteps,
    StepTooSmall,
    NonFinite,
    NonFiniteEvent,
    MemoryLimit,
    /// `Options::pause`: to be given back as `Problem::prior`.
    Paused,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Event {
    pub t: f64,
    /// Which event function, from 0.
    pub index: usize,
    pub y: Vec<f64>,
}

/// Counters of one run (a continued run starts again from 0).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Stats {
    pub steps: usize,
    /// Attempts rejected by the error test.
    pub rejected: usize,
    /// Attempts given up because the sweeps didn't settle, or a value wasn't finite.
    pub failed: usize,
    /// Sweeps beyond the first of an attempt.
    pub sweeps: usize,
    pub f_calls: usize,
    pub g_calls: usize,
    pub history_calls: usize,
    pub rtol_raised: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Solution {
    pub status: Status,
    pub stats: Stats,
    pub events: Vec<Event>,
    pub(crate) breaks: Vec<Break>,
    pub(crate) store: Store,
    /// Where a paused run was.
    pub(crate) rest: Option<Rest>,
}

/// What the loop of a run knows between two attempts, besides the solution so far.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Rest {
    pub a: f64,
    pub h: f64,
    pub piece: usize,
    pub attempts: usize,
    pub y: Vec<f64>,
    pub k: Vec<f64>,
    pub g: Vec<f64>,
    pub waiting: Vec<usize>,
}

/// A solution, paused or not, as plain numbers, for a caller that keeps it elsewhere between two calls.
pub struct Parts {
    /// Where the cubic of a step starts and ends, and where the step ends, for each step.
    pub t: Vec<f64>,
    /// y and y' at the start of the cubic, y and y' at its end, for each step.
    pub d: Vec<f64>,
    /// t, index and y for each event.
    pub events: Vec<f64>,
    /// t and order for each break.
    pub breaks: Vec<f64>,
    /// y and y' with which a run started that made no step, or nothing.
    pub tail: Vec<f64>,
    /// Where the run was, or nothing.
    pub rest: Vec<f64>,
    /// The start, and up to where the history is asked.
    pub start: [f64; 2],
    pub stats: Stats,
}

/// The mesh as MATLAB returns it: y[i*n..(i+1)*n] and yp belong to t[i].
#[derive(Debug, Clone, PartialEq)]
pub struct Mesh {
    pub t: Vec<f64>,
    pub y: Vec<f64>,
    pub yp: Vec<f64>,
}

impl Solution {
    pub fn into_parts(self) -> Parts {
        let mut events = Vec::with_capacity(self.events.len() * (self.store.n + 2));
        for e in self.events {
            events.extend([e.t, e.index as f64]);
            events.extend(e.y);
        }
        let mut rest = Vec::new();
        if let Some(r) = self.rest {
            rest = Vec::with_capacity(4 + r.y.len() + r.k.len() + r.g.len() + r.waiting.len());
            rest.extend([r.a, r.h, r.piece as f64, r.attempts as f64]);
            rest.extend(r.y.iter().chain(&r.k).chain(&r.g));
            rest.extend(r.waiting.iter().map(|&i| i as f64));
        }
        let Store { root, phi_end, tail, t, d, .. } = self.store;
        Parts {
            t: t.into_flattened(),
            d,
            events,
            breaks: self.breaks.iter().flat_map(|b| [b.t, b.order as f64]).collect(),
            tail: tail.map_or(Vec::new(), |(y, yp)| [y, yp].concat()),
            rest,
            start: [root, phi_end],
            stats: self.stats,
        }
    }
    /// The solution of n equations and `events` event functions that `into_parts` took apart. None: these aren't its parts.
    pub fn from_parts(n: usize, events: usize, p: Parts) -> Option<Solution> {
        let (steps, size) = (p.t.len() / 3, n.checked_mul(4)?);
        let whole = n > 0 && p.t.len() == 3 * steps && p.d.len() == steps.checked_mul(size)? && p.breaks.len() % 2 == 0;
        if !whole || p.events.len() % (n + 2) != 0 || !(p.tail.is_empty() || p.tail.len() == 2 * n) || (steps == 0 && p.tail.is_empty()) {
            return None;
        }
        let rest = if p.rest.is_empty() {
            None
        } else {
            let (&[a, h, piece, attempts], v) = p.rest.split_first_chunk()?;
            let (y, k, g, waiting) = (v.get(..n)?, v.get(n..2 * n)?, v.get(2 * n..2 * n + events)?, &v[2 * n + events..]);
            let waiting: Vec<usize> = waiting.iter().map(|&i| i as usize).collect();
            if waiting.iter().any(|&i| i >= events) {
                return None;
            }
            Some(Rest { a, h, piece: piece as usize, attempts: attempts as usize, y: y.to_vec(), k: k.to_vec(), g: g.to_vec(), waiting })
        };
        Some(Solution {
            status: if rest.is_some() { Status::Paused } else { Status::Done },
            stats: p.stats,
            events: p.events.chunks_exact(n + 2).map(|e| Event { t: e[0], index: e[1] as usize, y: e[2..].to_vec() }).collect(),
            breaks: p.breaks.chunks_exact(2).map(|b| Break { t: b[0], order: b[1] as u8 }).collect(),
            store: Store {
                n,
                root: p.start[0],
                phi_end: p.start[1],
                tail: (!p.tail.is_empty()).then(|| (p.tail[..n].to_vec(), p.tail[n..].to_vec())),
                t: p.t.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect(),
                d: p.d,
            },
            rest,
        })
    }
    pub fn n(&self) -> usize {
        self.store.n
    }
    pub fn start(&self) -> f64 {
        self.store.root
    }
    pub fn end(&self) -> f64 {
        self.store.end()
    }
    /// Where low derivatives may jump, up to the end, with the user's points before the start.
    pub fn breaks(&self) -> &[Break] {
        &self.breaks
    }
    pub fn step_count(&self) -> usize {
        self.store.t.len()
    }
    pub fn step(&self, i: usize) -> Option<StepView<'_>> {
        (i < self.step_count()).then(|| self.store.step(i))
    }
    pub fn mesh(&self) -> Mesh {
        let n = self.n();
        let k = self.step_count();
        let mut m = Mesh { t: Vec::with_capacity(k + 1), y: Vec::with_capacity((k + 1) * n), yp: Vec::with_capacity((k + 1) * n) };
        for i in 0..k {
            let s = self.store.step(i);
            m.t.push(s.t0);
            m.y.extend_from_slice(s.y0);
            m.yp.extend_from_slice(s.yp0);
        }
        let (mut y, mut yp) = (vec![0.0; n], vec![0.0; n]);
        self.eval(self.end(), Side::Right, Some(&mut y), Some(&mut yp));
        m.t.push(self.end());
        m.y.extend(y);
        m.yp.extend(yp);
        m
    }
    /// y(t) and y'(t); false, and nothing is written, if t isn't in [start, end]. At a jump, the limit from `side`.
    pub fn eval(&self, t: f64, side: Side, y: Option<&mut [f64]>, yp: Option<&mut [f64]>) -> bool {
        let inside = t >= self.start() && t <= self.end();
        if inside {
            let mut hint = usize::MAX;
            self.store.eval(t, side == Side::Left, &mut hint, y, yp);
        }
        inside
    }
    /// deval: the components `idx` (None: all) at the times ts, as rows of y and y'; the right limit at a jump.
    /// None if a time isn't in [start, end], or an index is too large.
    pub fn eval_many(&self, ts: &[f64], idx: Option<&[usize]>) -> Option<(Vec<f64>, Vec<f64>)> {
        let n = self.n();
        if idx.is_some_and(|v| v.iter().any(|&i| i >= n)) || !ts.iter().all(|&t| t >= self.start() && t <= self.end()) {
            return None;
        }
        let (mut y, mut yp) = (vec![0.0; n], vec![0.0; n]);
        let (mut a, mut b, mut hint) = (Vec::new(), Vec::new(), 0);
        for &t in ts {
            self.store.eval(t, false, &mut hint, Some(&mut y), Some(&mut yp));
            match idx {
                None => {
                    a.extend_from_slice(&y);
                    b.extend_from_slice(&yp);
                }
                Some(v) => {
                    a.extend(v.iter().map(|&i| y[i]));
                    b.extend(v.iter().map(|&i| yp[i]));
                }
            }
        }
        Some((a, b))
    }
}
