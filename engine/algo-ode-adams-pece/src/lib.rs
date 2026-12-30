//! Nonstiff initial value problems y' = f(t, y), y(t0) = y0, by the Adams PECE formulas of
//! Shampine and Gordon: order 1 to 12 (13 with local extrapolation), variable step. MATLAB's `ode113`,
//! R's `deSolve::ode(method = "adams")`. See SPEC.md. [`solve`] does it all, [`Integrator`] step by step.

mod formula;
mod step;

pub use formula::{coefficients, Coefficients, Piece, MAX_ORDER};
use step::{Attempt, Stepper};

/// The score at which a problem is reported as stiff: SPEC.md, "Stiffness".
pub const STIFF_STEPS: usize = 200;

#[derive(Clone, Debug, PartialEq)]
pub enum Tol {
    Scalar(f64),
    Vector(Vec<f64>),
}

/// The test |e| <= 1 of the local error estimate e; y at the start of the step.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Norm {
    /// |e_i| <= max(rtol |y_i|, atol_i) for each i (MATLAB)
    Max,
    /// 2-norm of e_i / max(rtol |y|_2, atol_i) (MATLAB's NormControl). Unknowns below rtol |y|_2 are not followed, like those below atol
    Whole,
    /// root mean square of e_i / (rtol |y_i| + atol_i) (deSolve)
    Rms,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Output {
    /// the start and the end of every step, with refine - 1 equally spaced values inside each step
    Steps { refine: usize },
    /// these times, in the order of integration, between t0 and tf; equal ones are allowed
    Times(Vec<f64>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    /// raised to 100 * 2^-52 (2.2e-14) if smaller, see `Solution::rtol`
    pub rtol: f64,
    /// Below atol_i an unknown is not followed: neither its size nor its SIGN is right there. If it grows again, it can
    /// end on another branch with `Ok`: y' = 500 ((t - 0.3) y - y^3), y(0) = 0.9, t to 1 ends at -0.836, not 0.836, at the defaults, and so do
    /// 18 of 56 runs of this family. If an unknown can do that, give a hundredth of its smallest |y| on the way, or 0. That doesn't help an unknown that leaves
    /// an equilibrium other than 0, and with `Norm::Whole` the same holds below rtol |y|_2, whatever its atol
    pub atol: Tol,
    pub norm: Norm,
    /// highest order k of the predictor, 1 to 12
    pub max_order: usize,
    /// upper bound for the first step tried (> 0 also when integrating backwards), but not below 4 spacings of t
    pub first_step: Option<f64>,
    /// None: a tenth of the interval. Anything narrower than this in f can be passed over unseen
    pub max_step: Option<f64>,
    /// most steps tried, rejected ones included; None: no limit
    pub max_steps: Option<u64>,
    pub output: Output,
    /// keep what [`Dense`] needs
    pub dense: bool,
    /// end the run with `Stop::Stiff` as soon as the problem looks stiff; otherwise only `Solution::stiff` says so
    pub stop_if_stiff: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            rtol: 1e-3,
            atol: Tol::Scalar(1e-6),
            norm: Norm::Max,
            max_order: MAX_ORDER,
            first_step: None,
            max_step: None,
            max_steps: None,
            output: Output::Steps { refine: 1 },
            dense: false,
            stop_if_stiff: false,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// accepted
    pub steps: u64,
    /// rejected by the error test
    pub rejected: u64,
    /// rejected because f or y was not finite
    pub failed: u64,
    /// values of f
    pub rhs: u64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepInfo {
    pub from: f64,
    pub to: f64,
    /// order k of the predictor; y has order k + 1
    pub order: usize,
    /// the norm of the local error estimate, at most 1
    pub error: f64,
    /// |h| times |f(t, y) - f(t, p)| / |y - p|, p the predicted y: at most
    /// |h| times the Lipschitz constant of f in the norm of the test. 0 if y - p is only rounding
    pub stiffness: f64,
}

/// Continuous output over all steps: y and y' are continuous.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Dense {
    pieces: Vec<Piece>,
}

impl Dense {
    /// The interval covered, None if no step was finished.
    pub fn range(&self) -> Option<(f64, f64)> {
        Some((self.pieces.first()?.range().0, self.pieces.last()?.range().1))
    }
    /// y(t) and y'(t); None outside `range` or if t is NaN. Not finite if a term overflows (|y| near 1e308).
    pub fn eval(&self, t: f64) -> Option<(Vec<f64>, Vec<f64>)> {
        let (a, b) = self.range()?;
        let i = self.pieces.partition_point(|p| if b > a { p.range().1 < t } else { p.range().1 > t });
        self.pieces.get(i)?.eval(t)
    }
    pub fn pieces(&self) -> &[Piece] {
        &self.pieces
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Solution {
    pub t: Vec<f64>,
    /// one row of n for each t
    pub y: Vec<Vec<f64>>,
    /// where the integration got to: tf unless it was stopped
    pub t_end: f64,
    pub y_end: Vec<f64>,
    pub steps: Vec<StepInfo>,
    pub stats: Stats,
    /// the relative tolerance used
    pub rtol: f64,
    /// the time when the score of steps of order <= 6 with |h| |df|/|dy| > 1/2 first reached 200 (one up for each, two down for any other).
    /// Usually stability holds the steps then, and a method for stiff problems may be faster; it need not be. Steps set by the tolerance can be counted
    /// too (y' = -y with atol 0 and rtol 1e-2), and reports start early (|f_y| times the time passed was 149 in one run): SPEC.md, "Stiffness"
    pub stiff: Option<f64>,
    pub dense: Option<Dense>,
}

/// Why the integration ended before tf.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// the error test failed with a step of 4 spacings of t (at least 2.2e-308), or max_step is below that
    StepTooSmall,
    /// f or y was not finite, down to the smallest step, or a value between two steps is not
    NotFinite,
    /// `max_steps`; `Solution::stiff` tells whether stiffness may be the reason
    MaxSteps,
    /// `stop_if_stiff`
    Stiff,
    /// max(rtol |y_i|, atol_i) is 0 and y_i changes: atol_i must be positive
    ZeroWeight,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadInput {
    /// n = 0
    Size,
    /// the length of atol or of a start value
    Length,
    /// not finite; rtol or atol < 0; a step size <= 0; an order outside 1..=12; refine = 0
    Value,
    /// output times outside [t0, tf] or not in the order of integration
    Times,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error<E> {
    /// the user's function returned this
    User(E),
    Input(BadInput),
    /// f is not finite at the start
    StartNotFinite,
    /// ended early; the solution up to there
    Stopped(Stop, Box<Solution>),
}

impl<E: std::fmt::Debug> std::fmt::Display for Error<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::User(e) => write!(f, "the user's function returned {e:?}"),
            Error::Input(b) => write!(f, "bad input: {b:?}"),
            Error::StartNotFinite => write!(f, "f is not finite at the start"),
            Error::Stopped(w, s) => {
                write!(f, "stopped at t = {:e}: {w:?}", s.t_end)?;
                match s.stiff {
                    Some(t) => write!(f, "; the problem looks stiff from t = {t:e} on: a method for stiff problems may be faster"),
                    None => Ok(()),
                }
            }
        }
    }
}
impl<E: std::fmt::Debug> std::error::Error for Error<E> {}

/// What [`Integrator::step`] did.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Progress {
    Step(StepInfo),
    /// tf was reached before; nothing was done
    AtEnd,
    Stopped(Stop),
}

/// The integration, one accepted step at a time; `output` and `dense` of the options are not used.
pub struct Integrator {
    s: Stepper,
    tf: f64,
    dir: f64,
    most: f64,
    max_steps: Option<u64>,
    stop_if_stiff: bool,
    stats: Stats,
    score: usize,
    stiff: Option<f64>,
    stopped: Option<Stop>,
}

/// 4 spacings of the numbers at t, and nothing subnormal
fn smallest(t: f64) -> f64 {
    (4.0 * (t.abs().next_up() - t.abs())).max(f64::MIN_POSITIVE)
}

impl Integrator {
    /// Two values of f; none if t0 = tf, one if an Euler step from y0 overflows.
    pub fn new<E>(mut f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>, t0: f64, tf: f64, y0: &[f64], o: &Options) -> Result<Integrator, Error<E>> {
        let bad = |b| Err(Error::Input(b));
        let n = y0.len();
        if n == 0 {
            return bad(BadInput::Size);
        }
        let atol = match &o.atol {
            Tol::Scalar(a) => vec![*a; n],
            Tol::Vector(v) if v.len() == n => v.clone(),
            Tol::Vector(_) => return bad(BadInput::Length),
        };
        let positive = |x: Option<f64>| x.is_none_or(|x| x > 0.0);
        let tol = |a: f64| a.is_finite() && a >= 0.0;
        let fine = (tf - t0).is_finite()
            && y0.iter().all(|x| x.is_finite())
            && tol(o.rtol)
            && atol.iter().all(|&a| tol(a))
            && (1..=MAX_ORDER).contains(&o.max_order)
            && positive(o.first_step)
            && positive(o.max_step);
        if !fine {
            return bad(BadInput::Value);
        }
        let span = tf - t0;
        // (by default a step is never held below what the spacing of t allows)
        let most = o.max_step.unwrap_or((0.1 * span.abs()).max(smallest(t0.abs().max(tf.abs())))).min(span.abs());
        let mut s = Stepper::new(t0, y0, o.rtol.max(100.0 * f64::EPSILON), atol, o.norm, o.max_order);
        if t0 != tf {
            if !s.start(&mut f).map_err(Error::User)? {
                return Err(Error::StartNotFinite);
            }
            let least = smallest(t0).min(span.abs());
            s.h = s.first_step(&mut f, tf, least, most.max(least)).map_err(Error::User)?.min(most).min(o.first_step.unwrap_or(f64::INFINITY));
        }
        let stats = Stats { rhs: s.calls, ..Stats::default() };
        Ok(Integrator { s, tf, dir: if tf >= t0 { 1.0 } else { -1.0 }, most, max_steps: o.max_steps, stop_if_stiff: o.stop_if_stiff, stats, score: 0, stiff: None, stopped: None })
    }

    /// Takes one step; `f` must be the same function as before.
    /// If it returns an error, t, y and `piece` are those before the step, and calling again tries on. After a refused try in the same step
    /// its counts and its smaller next step and order remain, so the run can differ from an uninterrupted one, within the same tolerance. After `Stopped` nothing more happens.
    pub fn step<E>(&mut self, f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>) -> Result<Progress, E> {
        self.step_or_stop(f, || Ok(()))
    }

    /// `step`, which also asks `stop` where it goes on for long without a call of `f`: before each try, and, with many
    /// unknowns, inside one. An error of `stop` is as one of `f`.
    pub fn step_or_stop<E>(&mut self, mut f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>, mut stop: impl FnMut() -> Result<(), E>) -> Result<Progress, E> {
        if let Some(w) = self.stopped {
            return Ok(Progress::Stopped(w));
        }
        let from = self.s.t();
        if from == self.tf {
            return Ok(Progress::AtEnd);
        }
        let r = self.try_step(&mut f, &mut stop, from);
        self.stats.rhs = self.s.calls;
        if let Ok(Progress::Stopped(w)) = r {
            self.stopped = Some(w);
        }
        r
    }

    fn try_step<E>(&mut self, f: &mut step::Fun<E>, stop: &mut dyn FnMut() -> Result<(), E>, from: f64) -> Result<Progress, E> {
        let left = (self.tf - from).abs();
        let floor = smallest(from);
        let mut fails = 0;
        let mut why = Stop::StepTooSmall;
        loop {
            // (a step below the floor is raised to it once; when that fails, or max_step forbids it, it is over)
            let mut size = self.s.h.min(self.most);
            if size < floor && size < left {
                if self.most < floor || fails > 0 && self.s.h_tried <= floor {
                    return Ok(Progress::Stopped(why));
                }
                size = floor;
            }
            let to = if size >= left {
                size = left;
                self.tf
            } else {
                if 2.0 * size > left {
                    size = 0.5 * left;
                }
                from + self.dir * size
            };
            if self.max_steps.is_some_and(|m| self.stats.steps + self.stats.rejected + self.stats.failed >= m) {
                return Ok(Progress::Stopped(Stop::MaxSteps));
            }
            stop()?;
            self.s.h_tried = size;
            match self.s.attempt(f, stop, to, size, true)? {
                Attempt::Done { error, hl } => {
                    self.stats.steps += 1;
                    let info = StepInfo { from, to, order: self.s.k_old, error, stiffness: hl };
                    self.judge(&info);
                    if self.stop_if_stiff && self.stiff.is_some() && to != self.tf {
                        self.stopped = Some(Stop::Stiff);
                    }
                    return Ok(Progress::Step(info));
                }
                Attempt::ZeroWeight => return Ok(Progress::Stopped(Stop::ZeroWeight)),
                Attempt::Refused => {
                    self.stats.rejected += 1;
                    fails += 1;
                    why = Stop::StepTooSmall;
                    self.s.refused(size, fails, false);
                }
                Attempt::NotFinite => {
                    self.stats.failed += 1;
                    fails += 1;
                    why = Stop::NotFinite;
                    self.s.refused(size, fails, true);
                }
            }
        }
    }

    /// SPEC.md, "Stiffness".
    fn judge(&mut self, i: &StepInfo) {
        let looks = i.order <= 6 && i.stiffness > 0.5;
        self.score = if looks { self.score + 1 } else { self.score.saturating_sub(2) };
        if self.score >= STIFF_STEPS && self.stiff.is_none() {
            self.stiff = Some(i.to);
        }
    }

    pub fn t(&self) -> f64 {
        self.s.t()
    }
    pub fn y(&self) -> &[f64] {
        &self.s.y
    }
    /// f(t, y) there; f isn't called for it
    pub fn yp(&self) -> &[f64] {
        &self.s.phi[..self.s.y.len()]
    }
    /// The polynomial of the last step, None before the first.
    pub fn piece(&self) -> Option<Piece> {
        (self.s.k_old > 0).then(|| self.s.piece())
    }
    pub fn stats(&self) -> Stats {
        self.stats
    }
    pub fn rtol(&self) -> f64 {
        self.s.rtol
    }
    pub fn stiff(&self) -> Option<f64> {
        self.stiff
    }
}

impl Solution {
    fn push(&mut self, t: f64, y: Vec<f64>) {
        self.t.push(t);
        self.y.push(y);
    }
}

/// Integrates y' = f(t, y), `f(t, y, out)`, from t0 to tf, in either direction. `out` is NaN on entry; a value that isn't
/// defined is left or written as NaN: the step is then made smaller. `Ok` means that tf was reached
/// and that every step passed the test of the LOCAL error estimate. It doesn't mean that the answer is within rtol: the
/// estimate can miss (single steps off by hundreds of tolerances have been measured where the solution bends sharply, by thousands at jumps of f), errors add up, a pulse in f
/// shorter than `max_step` can be passed over, and an unknown that was below its atol can come back with the wrong sign (SPEC.md, "Not claimed").
/// On a stiff problem it is slow, and `Solution::stiff` usually says so; `max_steps` can bound the work. All output is kept in memory; [`Integrator`] keeps none. `Err` from f ends the run (also the way to cancel it;
/// f isn't called while output times inside one step are filled, nor in tries whose predicted y overflows).
pub fn solve<E>(mut f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>, t0: f64, tf: f64, y0: &[f64], o: &Options) -> Result<Solution, Error<E>> {
    let n = y0.len();
    let (times, refine) = match &o.output {
        Output::Steps { refine } if *refine == 0 => return Err(Error::Input(BadInput::Value)),
        Output::Steps { refine } => (None, *refine),
        Output::Times(v) => {
            let s = if tf >= t0 { 1.0 } else { -1.0 };
            if v.iter().any(|&t| !(s * t >= s * t0 && s * t <= s * tf)) || v.windows(2).any(|p| s * p[0] > s * p[1]) {
                return Err(Error::Input(BadInput::Times));
            }
            (Some(&v[..]), 1)
        }
    };
    let mut g = Integrator::new(&mut f, t0, tf, y0, o)?;
    let mut sol = Solution {
        t: vec![],
        y: vec![],
        t_end: t0,
        y_end: vec![],
        steps: vec![],
        stats: Stats::default(),
        rtol: g.rtol(),
        stiff: None,
        dense: o.dense.then(Dense::default),
    };
    let mut next = 0;
    match times {
        None => sol.push(t0, y0.to_vec()),
        Some(v) => {
            while next < v.len() && v[next] == t0 {
                sol.push(v[next], y0.to_vec());
                next += 1;
            }
        }
    }
    let mut why = None;
    while why.is_none() {
        let info = match g.step(&mut f).map_err(Error::User)? {
            Progress::AtEnd => break,
            Progress::Stopped(w) => {
                why = Some(w);
                break;
            }
            Progress::Step(i) => i,
        };
        let (a, b) = (info.from, info.to);
        let inside = |t: f64| if b > a { t < b } else { t > b };
        sol.steps.push(info);
        let wanted = times.is_some_and(|v| next < v.len() && inside(v[next]));
        let piece = (refine > 1 || o.dense || wanted).then(|| g.piece()).flatten();
        if let Some(p) = &piece {
            let mut at = |t: f64| {
                let mut y = vec![0.0; n];
                p.fill(t, &mut y, None);
                // (the terms of the polynomial can overflow where its ends don't)
                if !step::finite(&y) {
                    why = Some(Stop::NotFinite);
                } else if why.is_none() {
                    sol.push(t, y);
                }
            };
            let mut last = a;
            for j in 1..refine {
                let t = a + (b - a) * (j as f64 / refine as f64);
                // (steps of a few spacings of t have no room for all)
                if t != last && inside(t) {
                    at(t);
                    last = t;
                }
            }
            while let Some(&t) = times.and_then(|v| v.get(next)).filter(|&&t| inside(t)) {
                at(t);
                next += 1;
            }
        }
        if why.is_some() {
            break;
        }
        match times {
            None => sol.push(b, g.y().to_vec()),
            Some(v) => {
                while next < v.len() && v[next] == b {
                    sol.push(b, g.y().to_vec());
                    next += 1;
                }
            }
        }
        if let (Some(p), Some(d)) = (piece, &mut sol.dense) {
            d.pieces.push(p);
        }
    }
    (sol.t_end, sol.y_end, sol.stats, sol.stiff) = (g.t(), g.y().to_vec(), g.stats(), g.stiff());
    match why {
        // (the last step reached tf, but its output did not fit: still an error)
        Some(w) => Err(Error::Stopped(w, Box::new(sol))),
        None => Ok(sol),
    }
}

/// The formula of order `order` on the given mesh, without any error control: for measuring orders. `start`:
/// y at the first `order` times. Returns y at all times.
pub fn fixed_order<E>(mut f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E>, order: usize, times: &[f64], start: &[Vec<f64>]) -> Result<Vec<Vec<f64>>, Error<E>> {
    let n = start.first().map_or(0, Vec::len);
    if n == 0 {
        return Err(Error::Input(BadInput::Size));
    }
    if !(1..=MAX_ORDER).contains(&order) || start.iter().flatten().chain(times).any(|x| !x.is_finite()) {
        return Err(Error::Input(BadInput::Value));
    }
    if start.len() != order || start.iter().any(|y| y.len() != n) || times.len() < order {
        return Err(Error::Input(BadInput::Length));
    }
    if !(times.windows(2).all(|w| w[0] < w[1]) || times.windows(2).all(|w| w[0] > w[1])) || !(times[times.len() - 1] - times[0]).is_finite() {
        return Err(Error::Input(BadInput::Times));
    }
    let mut s = Stepper::new(times[0], &start[0], 1.0, vec![0.0; n], Norm::Max, order);
    if !s.start(&mut f).map_err(Error::User)? {
        return Err(Error::StartNotFinite);
    }
    for i in 1..order {
        if !s.append(&mut f, times[i], &start[i]).map_err(Error::User)? {
            return Err(Error::StartNotFinite);
        }
    }
    s.k = order;
    let mut y = start.to_vec();
    for w in times.windows(2).skip(order - 1) {
        match s.attempt(&mut f, &mut || Ok(()), w[1], (w[1] - w[0]).abs(), false).map_err(Error::User)? {
            Attempt::Done { .. } => y.push(s.y.clone()),
            _ => {
                let sol = Solution { t: times[..y.len()].to_vec(), y, t_end: s.t(), y_end: s.y.clone(), steps: vec![], stats: Stats::default(), rtol: 0.0, stiff: None, dense: None };
                return Err(Error::Stopped(Stop::NotFinite, Box::new(sol)));
            }
        }
    }
    Ok(y)
}
