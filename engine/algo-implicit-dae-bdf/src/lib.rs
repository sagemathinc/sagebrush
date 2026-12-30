//! F(t, y, y') = 0 of index 0 or 1 by BDF of orders 1 to 5 with fixed
//! leading coefficient: see SPEC.md. [`solve`] serves MATLAB's `ode15i` and
//! R's `daspk`.

mod index;
mod lu;
mod qr;
mod start;
mod step;

use lu::Shape;
pub use step::{coefficients, Coefficients};
use step::{Fun, Halt, Piece, Stepper};

/// Whether the caller wants the work to stop: asked in every loop that can last.
pub type Cancel<'a> = dyn Fn() -> bool + 'a;
pub(crate) struct Cancelled;
pub(crate) fn poll(cancel: &Cancel) -> Result<(), Cancelled> {
    if cancel() {
        return Err(Cancelled);
    }
    Ok(())
}

#[derive(Clone, Debug, PartialEq)]
pub enum Tol {
    Scalar(f64),
    Vector(Vec<f64>),
}

/// The norm of the error test; e_i is divided by w_i = rtol_i |y_i| + atol_i.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Norm {
    /// root mean square (daspk)
    Rms,
    /// maximum (MATLAB)
    Max,
    /// 2-norm of e, w_i = rtol_i |y|_2 + atol_i (MATLAB's NormControl)
    Whole,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Filled {
    Both,
    Fy,
    Fyp,
}

pub type PartsFn<'a, E> = dyn FnMut(f64, &[f64], &[f64], &mut [f64], &mut [f64]) -> Result<Filled, E> + 'a;
pub type CombinedFn<'a, E> = dyn FnMut(f64, &[f64], &[f64], f64, &mut [f64]) -> Result<(), E> + 'a;

/// Matrices are zero on entry; dense ones n by n, row-major; banded ones
/// n rows of lower + upper + 1, entry (i, j) at i (lower + upper + 1) + j - i + lower.
pub enum Jacobian<'a, E> {
    Differences,
    /// (t, y, y', F_y, F_y'); what isn't filled is found by differences
    Parts(Box<PartsFn<'a, E>>),
    /// (t, y, y', a, F_y + a F_y'), as daspk's `jacres`. At the start it is called with a = 0, 1,
    /// 2^300 and 2^299 (2^66 and 2^65 if 2^300 overflows) to find F_y and F_y'
    Combined(Box<CombinedFn<'a, E>>),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Matrix {
    Dense,
    Banded { lower: usize, upper: usize },
}

#[derive(Clone, Debug, PartialEq)]
pub enum Output {
    /// the start, every step (each cut into `refine` equal parts, 1 or more), the end
    Steps { t0: f64, end: f64, refine: usize },
    /// these times: at least 2, strictly in order; the first is t0
    Times(Vec<f64>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    pub rtol: Tol,
    pub atol: Tol,
    pub norm: Norm,
    pub max_order: usize,
    /// size of the first step tried; None: chosen
    pub first_step: Option<f64>,
    pub max_step: Option<f64>,
    pub min_step: f64,
    /// at most this many steps in all, and between two output times
    pub max_steps: usize,
    pub max_steps_between: Option<usize>,
    pub matrix: Matrix,
    /// 1, 2 or 3 for each variable (daspk's `nind`): the errors of those of
    /// kind 2 and 3 are multiplied by h and h^2. No claim is made for them.
    /// Turns the index test off.
    pub variable_index: Option<Vec<u8>>,
    /// refuse a start whose `ratio` is larger (infinity: accept all)
    pub start_limit: f64,
    /// refuse a start where the linearised system has index 2 or more
    /// (dense matrices only)
    pub index_test: bool,
    /// whether a terminal event in the first step ends the run (in MATLAB it doesn't)
    pub first_step_ends: bool,
    /// keep what [`Dense`] needs
    pub dense: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            rtol: Tol::Scalar(1e-3),
            atol: Tol::Scalar(1e-6),
            norm: Norm::Rms,
            max_order: 5,
            first_step: None,
            max_step: None,
            min_step: 0.0,
            max_steps: usize::MAX,
            max_steps_between: None,
            matrix: Matrix::Dense,
            variable_index: None,
            start_limit: 10.0,
            index_test: true,
            first_step_ends: true,
            dense: false,
        }
    }
}

/// One event function: g(t, y, y') = 0, crossed upwards (1), downwards (-1) or either way (0)
/// in the direction of integration.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EventSpec {
    pub terminal: bool,
    pub direction: i8,
}
pub type EventFn<'a, E> = dyn FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E> + 'a;
pub struct Events<'a, E> {
    pub specs: Vec<EventSpec>,
    pub g: Box<EventFn<'a, E>>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Event {
    pub index: usize,
    pub t: f64,
    pub y: Vec<f64>,
    pub yp: Vec<f64>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub steps: usize,
    pub error_failures: usize,
    pub newton_failures: usize,
    pub f_evals: usize,
    pub jac_evals: usize,
    /// 1 if the user's Jacobian contradicted F and differences were used from then on
    pub jac_rejected: usize,
    pub lu: usize,
    pub solves: usize,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepInfo {
    /// the end of the step, its size and order; the last step before a
    /// terminal event is given whole, so it ends after the event
    pub t: f64,
    pub h: f64,
    pub order: usize,
}

/// Why the integration ended before its last time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// F_y + a F_y' stayed singular for ten step sizes: index 2 or more, or
    /// equations that don't determine y
    SingularMatrix,
    /// Newton's method failed for ten step sizes, or down to the smallest:
    /// possibly index 2 or more, or a wrong Jacobian. Or it kept failing for thousands of steps
    /// that got nowhere while y' grew: the solution may end there (SPEC.md, "A solution that ends")
    NoConvergence,
    /// the error test failed down to the smallest step (`min_step`, or 16 rounding
    /// units of t), or more than 20 steps passed it only at that smallest size though the step
    /// control wanted a smaller one: a singularity or a jump of the solution, a scale of time too
    /// short for the size of t, or possibly index 2 or more
    StepTooSmall,
    /// F or a Jacobian or an event function is not finite there
    NotFinite,
    MaxSteps,
    /// rtol |y_i| + atol_i became 0 (or infinite)
    ZeroWeight,
    /// the tolerances are below 100 units of rounding of y
    ToleranceTooSmall,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LocalIndex {
    Zero,
    One,
    Higher,
    NotTested,
}

/// The test of the initial values: `ratio` = max |F_i| / s_i,
/// s_i = sum_j |F_y ij| w_j + |F_y' ij| (rtol_j |y'_j| + atol_j).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Start {
    pub ratio: f64,
    pub index: LocalIndex,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum End {
    /// the last time was reached
    Reached,
    /// a terminal event (the last of `events`)
    Event,
    /// the sink asked for it
    Sink,
    /// `Error::Stopped` holds this solution up to where it got
    Stopped,
}

/// Continuous output: the interpolating polynomial of each step.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Dense {
    pieces: Vec<Piece>,
    stop: f64,
}

impl Dense {
    /// The interval covered, None if no step was finished.
    pub fn range(&self) -> Option<(f64, f64)> {
        self.pieces.first().map(|p| (p.hist[1], self.stop))
    }
    /// y(t) and y'(t); None outside `range` or if t is NaN.
    pub fn eval(&self, t: f64) -> Option<(Vec<f64>, Vec<f64>)> {
        let (a, b) = self.range()?;
        if !(t >= a.min(b) && t <= a.max(b)) {
            return None;
        }
        let up = b > a;
        let i = self.pieces.partition_point(|p| if up { p.hist[0] < t } else { p.hist[0] > t });
        let p = self.pieces.get(i).or(self.pieces.last())?;
        let n = p.phi.len() / (p.k + 1);
        let (mut y, mut yp) = (vec![0.0; n], vec![0.0; n]);
        p.eval(t, &mut y, &mut yp);
        Some((y, yp))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub t: Vec<f64>,
    /// one row of n for each t
    pub y: Vec<Vec<f64>>,
    pub yp: Vec<Vec<f64>>,
    pub events: Vec<Event>,
    pub end: End,
    pub steps: Vec<StepInfo>,
    pub stats: Stats,
    pub start: Start,
    pub dense: Option<Dense>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadInput {
    /// n = 0, or a matrix larger than the address space
    Size,
    /// an argument whose length isn't n
    Length,
    /// not finite; a negative tolerance or step; min_step > max_step; an order outside 1..=5;
    /// refine 0; a kind outside 1..=3; a direction outside -1..=1
    Value,
    /// fewer than two times, or times not strictly in order
    Times,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error<E> {
    /// the user's function returned this
    User(E),
    Input(BadInput),
    /// F or its Jacobian is not finite at the start
    StartNotFinite,
    /// (y0, y0') don't satisfy the equations: `ratio` > start_limit
    Inconsistent(Start),
    /// The start has index 2 or more by the index test, a decision by numerical ranks. It can be
    /// wrong, more often the larger the system and without a Jacobian (SPEC.md, "How often the index
    /// test errs"; also where a constant in F swallows y). Remedies: give the exact Jacobian of both
    /// parts; or, if the index is known to be 0 or 1, `index_test = false`. With the test off a
    /// singular problem or one of index 2 can end in `Ok` with wrong values.
    HigherIndex(Start),
    /// The index test needs F_y and F_y' apart, and `Jacobian::Combined` doesn't let them be separated:
    /// it is not finite at a = 2^66, not linear in a, or F_y' is so large that F_y is lost beside it at a = 1. Remedy: `Jacobian::Parts`.
    CombinedJacobian,
    /// `cancel` was true
    Cancelled,
    /// ended early; the solution up to there
    Stopped(Stop, Box<Solution>),
}

impl<E: std::fmt::Debug> std::fmt::Display for Error<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::User(e) => write!(f, "the user's function returned {e:?}"),
            Error::Input(b) => write!(f, "bad input: {b:?}"),
            Error::StartNotFinite => write!(f, "F or its Jacobian is not finite at the start"),
            Error::Inconsistent(s) => write!(f, "y0 and y0' don't satisfy the equations: the residual is {:.3e} times its scale; compute consistent initial values first", s.ratio),
            Error::HigherIndex(_) => write!(f, "the equations seem to have index 2 or more at the start (or to be singular), which this method can't solve. \
                The test can err, mostly without a Jacobian: give the exact Jacobian (F_y and F_y'). If the index is known to be at most 1, set index_test to false; \
                if it is not, the run may then return wrong values without an error"),
            Error::CombinedJacobian => write!(f, "F_y and F_y' can't be separated from the combined Jacobian (it is not finite for a large factor of F_y', or not linear in that factor, or F_y is lost beside F_y'), \
                so the index can't be tested: give the Jacobian as Jacobian::Parts, or set index_test to false"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Stopped(w, s) => write!(f, "stopped at t = {:e}: {w:?}", s.t.last().copied().unwrap_or(f64::NAN)),
        }
    }
}

impl<E: std::fmt::Debug> std::error::Error for Error<E> {}

impl<E> From<BadInput> for Error<E> {
    fn from(b: BadInput) -> Self {
        Error::Input(b)
    }
}

fn tolerances(t: &Tol, n: usize) -> Result<Vec<f64>, BadInput> {
    let v = match t {
        Tol::Scalar(a) => vec![*a; n],
        Tol::Vector(v) if v.len() == n => v.clone(),
        _ => return Err(BadInput::Length),
    };
    if v.iter().all(|x| x.is_finite() && *x >= 0.0) {
        Ok(v)
    } else {
        Err(BadInput::Value)
    }
}

fn shape(m: Matrix, n: usize) -> Result<Shape, BadInput> {
    // (the only bound is that a matrix, with its fill, has an address for each number)
    let fits = |width: Option<usize>| width.and_then(|w| w.checked_mul(n)).is_some_and(|k| k <= isize::MAX as usize / 8);
    if n == 0 {
        return Err(BadInput::Size);
    }
    match m {
        Matrix::Banded { lower, upper } if lower < n && upper < n => {
            if !fits(lower.checked_mul(2).and_then(|k| k.checked_add(upper + 1))) {
                return Err(BadInput::Size);
            }
            Ok(Shape { n, lo: lower, up: upper, dense: false })
        }
        Matrix::Banded { .. } => Err(BadInput::Value),
        Matrix::Dense if !fits(Some(n)) => Err(BadInput::Size),
        Matrix::Dense => Ok(Shape { n, lo: n - 1, up: n - 1, dense: true }),
    }
}

/// Root of g in the piece between a (value ga) and b (value gb), of
/// opposite signs or gb = 0: bisection and the secant in turn, until the ends are
/// neighbouring numbers or g is 0; returns the end on b's side.
fn root<E>(cancel: &Cancel, mut a: f64, mut ga: f64, mut b: f64, mut gb: f64, g: &mut dyn FnMut(f64) -> Result<f64, Halt<E>>) -> Result<f64, Halt<E>> {
    for i in 0..200 {
        poll(cancel)?;
        if gb == 0.0 {
            break;
        }
        let half = a + 0.5 * (b - a);
        if half == a || half == b {
            break;
        }
        let mut m = half;
        if i % 3 != 2 {
            // (a secant step, kept off the ends by a few units of rounding)
            let s = b - (b - a) * (gb / (gb - ga));
            let d = 2.0 * f64::EPSILON * a.abs().max(b.abs()) * (b - a).signum();
            let s = if (s - a) * d < d * d { a + d } else if (b - s) * d < d * d { b - d } else { s };
            if (s - a) * (b - s) > 0.0 {
                m = s;
            }
        }
        let v = g(m)?;
        if (v > 0.0) == (gb > 0.0) && v != 0.0 {
            (b, gb) = (m, v);
        } else if v == 0.0 {
            return Ok(m);
        } else {
            (a, ga) = (m, v);
        }
    }
    Ok(b)
}

/// A step that was taken, with the polynomial of its interval.
pub struct Step<'a> {
    pub info: StepInfo,
    /// where the solution ends in it: `info.t`, or a terminal event
    pub end: f64,
    /// the points of the polynomial, newest first (order + 1 of them), and its differences, n numbers for each point:
    /// SPEC.md, "Between the steps"
    pub hist: &'a [f64],
    pub phi: &'a [f64],
}

/// Where the results of [`solve_to`] go, one after the other: nothing is kept of them.
pub trait Sink<E> {
    /// The next output, the start first.
    fn row(&mut self, t: f64, y: &[f64], yp: &[f64]) -> Result<(), E>;
    /// An event, in order of time; before the outputs of its step.
    fn event(&mut self, index: usize, t: f64, y: &[f64], yp: &[f64]) -> Result<(), E>;
    /// A step, after its outputs; true ends the run there.
    fn step(&mut self, step: Step) -> Result<bool, E>;
}

/// How a run went whose start was accepted.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Run {
    pub end: Result<End, Stop>,
    /// the end of the last step taken
    pub t: f64,
    pub stats: Stats,
    pub start: Start,
}

/// The sink of [`solve`].
struct Keep(Solution);
impl<E> Sink<E> for Keep {
    fn row(&mut self, t: f64, y: &[f64], yp: &[f64]) -> Result<(), E> {
        self.0.t.push(t);
        self.0.y.push(y.to_vec());
        self.0.yp.push(yp.to_vec());
        Ok(())
    }
    fn event(&mut self, index: usize, t: f64, y: &[f64], yp: &[f64]) -> Result<(), E> {
        self.0.events.push(Event { index, t, y: y.to_vec(), yp: yp.to_vec() });
        Ok(())
    }
    fn step(&mut self, s: Step) -> Result<bool, E> {
        self.0.steps.push(s.info);
        if let Some(d) = &mut self.0.dense {
            d.stop = s.end;
            d.pieces.push(Piece { k: s.info.order, hist: s.hist.to_vec(), phi: s.phi.to_vec() });
        }
        Ok(false)
    }
}

/// `solve`'s cancel: an interrupt unwinds from there.
fn unwinds() -> bool {
    sagebrush_interrupt::check();
    false
}

/// Integrates F(t, y, y') = 0, `f(t, y, y', out)`, from (y0, yp0), and keeps the results.
pub fn solve<'b, E>(
    f: impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E>,
    jac: Jacobian<'b, E>,
    events: Option<Events<'_, E>>,
    y0: &[f64],
    yp0: &[f64],
    output: &Output,
    opt: &Options,
) -> Result<Solution, Error<E>>
where
    E: 'b,
{
    let t0 = match output {
        Output::Steps { t0, .. } => *t0,
        Output::Times(v) => v.first().copied().unwrap_or(f64::NAN),
    };
    let mut kept = Keep(Solution {
        t: vec![],
        y: vec![],
        yp: vec![],
        events: vec![],
        end: End::Stopped,
        steps: vec![],
        stats: Stats::default(),
        start: Start { ratio: 0.0, index: LocalIndex::NotTested },
        dense: opt.dense.then(|| Dense { pieces: vec![], stop: t0 }),
    });
    let run = solve_to(f, jac, events, y0, yp0, output, opt, &mut kept, &unwinds)?;
    let mut sol = kept.0;
    (sol.stats, sol.start) = (run.stats, run.start);
    match run.end {
        Ok(e) => {
            sol.end = e;
            Ok(sol)
        }
        Err(w) => Err(Error::Stopped(w, Box::new(sol))),
    }
}

/// [`solve`] with a sink for the results (`opt.dense` says nothing here); it ends with `Error::Cancelled` soon after `cancel` is true.
#[allow(clippy::too_many_arguments)]
pub fn solve_to<'b, E>(
    mut f: impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E>,
    jac: Jacobian<'b, E>,
    mut events: Option<Events<'_, E>>,
    y0: &[f64],
    yp0: &[f64],
    output: &Output,
    opt: &Options,
    sink: &mut dyn Sink<E>,
    cancel: &Cancel,
) -> Result<Run, Error<E>>
where
    E: 'b,
{
    let n = y0.len();
    let shape = shape(opt.matrix, n)?;
    if yp0.len() != n || opt.variable_index.as_ref().is_some_and(|k| k.len() != n) {
        return Err(BadInput::Length.into());
    }
    let (rtol, atol) = (tolerances(&opt.rtol, n)?, tolerances(&opt.atol, n)?);
    let good = |x: f64| x.is_finite() && x > 0.0;
    if y0.iter().chain(yp0).any(|x| !x.is_finite())
        || opt.first_step.is_some_and(|h| !good(h))
        || opt.max_step.is_some_and(|h| !(h > 0.0))
        || !(opt.min_step >= 0.0)
        || !(1..=5).contains(&opt.max_order)
        || !(opt.start_limit >= 0.0)
        || opt.max_step.is_some_and(|h| h < opt.min_step)
        || opt.variable_index.as_ref().is_some_and(|k| k.iter().any(|q| !(1..=3).contains(q)))
        || events.as_ref().is_some_and(|e| e.specs.iter().any(|s| !(-1..=1).contains(&s.direction)))
    {
        return Err(BadInput::Value.into());
    }
    let (t0, end, times, refine) = match output {
        Output::Steps { t0, end, refine } => {
            if *refine == 0 {
                return Err(BadInput::Value.into());
            }
            (*t0, *end, &[][..], *refine)
        }
        Output::Times(v) => {
            if v.len() < 2 || !(v.windows(2).all(|w| w[0] < w[1]) || v.windows(2).all(|w| w[0] > w[1])) {
                return Err(BadInput::Times.into());
            }
            (v[0], v[v.len() - 1], &v[..], 1)
        }
    };
    if !t0.is_finite() || !end.is_finite() || !(end - t0).is_finite() {
        return Err(BadInput::Value.into());
    }
    if t0 == end {
        return Err(BadInput::Times.into());
    }

    let mut s = Stepper::new(&mut f as &mut Fun<E>, jac, shape, t0, y0, yp0, 0.0, cancel);
    (s.rtol, s.atol, s.norm, s.kinds) = (rtol, atol, opt.norm, opt.variable_index.clone());
    (s.kmax, s.hmin, s.hmax) = (opt.max_order, opt.min_step, opt.max_step.unwrap_or(f64::INFINITY));
    let test = opt.index_test && opt.variable_index.is_none();
    let span = (end - t0).abs();
    // the first step: a thousandth of the interval, and a change of y by at most half a tolerance; but
    // no less than min_step, or than rounding of t0 allows
    let mut h = 1e-3 * span;
    let rate = if s.weigh(0.0) { s.size(s.yp.iter().copied()) } else { 0.0 };
    if h * rate > 0.5 {
        h = 0.5 / rate;
    }
    let h = opt.first_step.unwrap_or(h.max(s.hmin).max(32.0 * f64::EPSILON * t0.abs())).min(s.hmax).min(span);
    s.h = h.copysign(end - t0);
    let start = start::check(&mut s, h, test).map_err(|h| match h {
        Halt::User(e) => Error::User(e),
        Halt::Why(_) => Error::StartNotFinite,
        Halt::Mixed => Error::CombinedJacobian,
        Halt::Cancelled => Error::Cancelled,
    })?;
    if !(start.ratio <= opt.start_limit) {
        return Err(Error::Inconsistent(start));
    }
    if start.index == LocalIndex::Higher {
        return Err(Error::HigherIndex(start));
    }

    let end = match drive(&mut s, &mut events, end, times, refine, opt, sink) {
        Ok(e) => Ok(e),
        Err(Halt::Why(w)) => Err(w),
        Err(Halt::User(e)) => return Err(Error::User(e)),
        Err(Halt::Mixed) => return Err(Error::CombinedJacobian),
        Err(Halt::Cancelled) => return Err(Error::Cancelled),
    };
    Ok(Run { end, t: s.t, stats: s.stats, start })
}

fn drive<E>(s: &mut Stepper<E>, events: &mut Option<Events<E>>, end: f64, times: &[f64], refine: usize, opt: &Options, sink: &mut dyn Sink<E>) -> Result<End, Halt<E>> {
    let n = s.y.len();
    let dir = (end - s.t).signum();
    let specs = events.as_ref().map_or(vec![], |e| e.specs.clone());
    let mut call = |t: f64, y: &[f64], yp: &[f64], g: &mut [f64]| -> Result<(), Halt<E>> {
        if let Some(e) = events {
            g.fill(f64::NAN);
            (e.g)(t, y, yp, g).map_err(Halt::User)?;
            if g.iter().any(|x| !x.is_finite()) {
                return Err(Stop::NotFinite.into());
            }
        }
        Ok(())
    };
    let m = specs.len();
    let (mut before, mut after) = (vec![0.0; m], vec![0.0; m]);
    call(s.t, &s.y, &s.yp, &mut before)?;
    sink.row(s.t, &s.y, &s.yp).map_err(Halt::User)?;
    let cancel = s.cancel;
    // (the output before)
    let mut shown = s.t;
    let mut next = 1;
    let mut since = 0;
    let (mut y, mut yp) = (vec![0.0; n], vec![0.0; n]);
    while s.t != end {
        if s.stats.steps >= opt.max_steps || opt.max_steps_between.is_some_and(|k| since >= k) {
            return Err(Stop::MaxSteps.into());
        }
        let old = s.t;
        let piece = s.step(end, true)?;
        since += 1;
        let now = s.t;
        // events in (old, now], in order of time
        call(now, &s.y, &s.yp, &mut after)?;
        let mut found: Vec<(f64, usize)> = vec![];
        for i in 0..m {
            let (a, b) = (before[i], after[i]);
            let crossed = a != 0.0 && (b == 0.0 || (a > 0.0) != (b > 0.0));
            if !crossed || specs[i].direction != 0 && (specs[i].direction > 0) != (a < 0.0) {
                continue;
            }
            let mut g = vec![0.0; m];
            let te = root(cancel, old, a, now, b, &mut |t| {
                piece.eval(t, &mut y, &mut yp);
                call(t, &y, &yp, &mut g)?;
                Ok(g[i])
            })?;
            found.push((te, i));
        }
        found.sort_by(|a, b| (dir * a.0).total_cmp(&(dir * b.0)).then(a.1.cmp(&b.1)));
        let at = |t: f64, y: &mut [f64], yp: &mut [f64]| {
            if t == now {
                y.copy_from_slice(&s.y);
                yp.copy_from_slice(&s.yp);
            } else {
                piece.eval(t, y, yp);
            }
        };
        let mut last = now;
        let mut halt = false;
        for (te, i) in found {
            if halt && te != last {
                break;
            }
            at(te, &mut y, &mut yp);
            sink.event(i, te, &y, &yp).map_err(Halt::User)?;
            if specs[i].terminal && (opt.first_step_ends || s.stats.steps > 1) {
                halt = true;
                last = te;
            }
        }
        let upto = |t: f64| dir * t <= dir * last;
        if times.is_empty() {
            for j in 1..refine {
                let t = old + (now - old) * (j as f64 / refine as f64);
                poll(cancel)?;
                if !upto(t) {
                    break;
                }
                if t != last && t != shown {
                    at(t, &mut y, &mut yp);
                    sink.row(t, &y, &yp).map_err(Halt::User)?;
                    shown = t;
                }
            }
            at(last, &mut y, &mut yp);
            sink.row(last, &y, &yp).map_err(Halt::User)?;
            shown = last;
        } else {
            while next < times.len() && upto(times[next]) {
                poll(cancel)?;
                at(times[next], &mut y, &mut yp);
                sink.row(times[next], &y, &yp).map_err(Halt::User)?;
                shown = times[next];
                next += 1;
                since = 0;
            }
            if halt && shown != last {
                at(last, &mut y, &mut yp);
                sink.row(last, &y, &yp).map_err(Halt::User)?;
            }
        }
        let asked = sink.step(Step { info: StepInfo { t: now, h: now - old, order: piece.k }, end: last, hist: &piece.hist, phi: &piece.phi }).map_err(Halt::User)?;
        if halt {
            return Ok(End::Event);
        }
        if asked {
            return Ok(End::Sink);
        }
        std::mem::swap(&mut before, &mut after);
    }
    Ok(End::Reached)
}

/// BDF of fixed order and step size without error control, for orders of
/// convergence: `past` holds y at t0, t0 - h, ..., t0 - k h (k = its length
/// - 1). Returns y and y' at t0 + steps h. Newton's method is run to rounding level.
pub fn fixed_step<E>(mut f: impl FnMut(f64, &[f64], &[f64], &mut [f64]) -> Result<(), E>, t0: f64, h: f64, steps: usize, past: &[Vec<f64>]) -> Result<(Vec<f64>, Vec<f64>), Error<E>> {
    let n = past.first().map_or(0, |v| v.len());
    let shape = shape(Matrix::Dense, n)?;
    let k = past.len() - 1;
    if !(1..=5).contains(&k) || !h.is_finite() || h == 0.0 || !t0.is_finite() || past.iter().flatten().any(|x| !x.is_finite()) {
        return Err(BadInput::Value.into());
    }
    if past.iter().any(|v| v.len() != n) {
        return Err(BadInput::Length.into());
    }
    let mut s = Stepper::new(&mut f as &mut Fun<E>, Jacobian::Differences, shape, t0, &past[0], &vec![0.0; n], h, &unwinds);
    s.k = k;
    s.hist = (0..=k).map(|i| t0 - i as f64 * h).collect();
    // backward differences
    let mut d = past.to_vec();
    for i in 0..=k {
        s.phi[i].copy_from_slice(&d[0]);
        for j in 0..k - i {
            for q in 0..n {
                d[j][q] -= d[j + 1][q];
            }
        }
    }
    (s.rtol, s.atol, s.newton) = (vec![1e-12; n], vec![1e-12; n], 1e-2);
    for i in 1..=steps {
        s.step(t0 + i as f64 * h, false).map_err(|e| match e {
            Halt::User(e) => Error::User(e),
            Halt::Mixed => Error::CombinedJacobian,
            Halt::Cancelled => Error::Cancelled,
            Halt::Why(w) => Error::Stopped(w, Box::new(Solution { t: vec![s.t], y: vec![s.y.clone()], yp: vec![s.yp.clone()], events: vec![], end: End::Stopped, steps: vec![], stats: s.stats, start: Start { ratio: 0.0, index: LocalIndex::NotTested }, dense: None })),
        })?;
    }
    Ok((s.y.clone(), s.yp.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nothing but the address space bounds a matrix: 2^30 rows of 2^30 numbers of 8 bytes are 2^63 bytes, one row less fits.
    #[test]
    #[cfg(target_pointer_width = "64")]
    fn sizes() {
        let size = |m, n| shape(m, n).map(|s| s.n);
        assert_eq!(size(Matrix::Dense, 0), Err(BadInput::Size));
        assert_eq!((size(Matrix::Dense, (1 << 30) - 1), size(Matrix::Dense, 1 << 30)), (Ok((1 << 30) - 1), Err(BadInput::Size)));
        let band = |lower, upper| Matrix::Banded { lower, upper };
        assert_eq!((size(band(1, 1), 1 << 57), size(band(1 << 9, 1), 1 << 57)), (Ok(1 << 57), Err(BadInput::Size)));
        assert_eq!(size(band(3, 0), 3), Err(BadInput::Value));
    }
}
