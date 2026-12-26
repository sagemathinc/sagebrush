//! Rosenbrock methods for stiff systems M y' = f(t, y), M constant and nonsingular:
//! MATLAB's `ode23s` pair, ROS3P and Rodas5P. See SPEC.md. [`solve`] controls the
//! step size, [`solve_fixed`] takes equal steps.
//!
//! ```
//! use ode_rosenbrock::*;
//! let mut f = Fun(|t: f64, y: &[f64], out: &mut [f64]| out[0] = -1e6 * (y[0] - t.cos()));
//! let s = solve(&mut f, Method::Ode23s, 0.0, 1.0, &[0.0], &Options::default()).unwrap();
//! assert!((s.y_end[0] - 1f64.cos()).abs() < 1e-3);
//! ```

mod diff;
mod eig;
mod lu;
mod output;
mod step;
mod tables;

pub use output::Dense;
use output::Store;
use step::{Attempt, Look, Stepper};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Method {
    /// order 2, L-stable, two new values of f per step: MATLAB's `ode23s`; keeps order 2 with any Jacobian
    Ode23s,
    /// order 3, A-stable
    Ros3p,
    /// order 5, L-stable: for tight tolerances
    Rodas5p,
}

/// Coefficients in the common form of SPEC.md:
/// (M - h gamma f_y) K_i = f(t + alpha_i h, y + h sum a_ij K_j) + M sum c_ij K_j + h d_i f_t.
#[derive(Debug)]
pub struct Tableau {
    pub stages: usize,
    pub order: usize,
    /// the estimate is O(h^estimate_order)
    pub estimate_order: i32,
    pub gamma: f64,
    pub a: &'static [[f64; 8]],
    pub c: &'static [[f64; 8]],
    pub d: [f64; 8],
    pub alpha: [f64; 8],
    /// y1 = y + h sum m_i K_i
    pub m: [f64; 8],
    /// one or two estimates h sum e_i K_i; the larger one counts, component by component
    pub e: &'static [[f64; 8]],
    /// y(t + s h) = y + h sum_p s^(p+1) sum_i dense\[p\]\[i\] K_i
    pub dense: &'static [[f64; 8]],
    /// the stage whose f is f(t1, y1), if there is one
    pub last: Option<usize>,
    /// largest h gamma Re(lambda) at which a growing mode still grows at its rate to 10 %: ln R(z) >= 0.9 z and <= 1.1 z up to there
    pub growth_limit: f64,
    /// where the interpolant is tested too, if values inside the step are asked for
    pub probes: &'static [f64],
}

impl Method {
    pub fn tableau(self) -> &'static Tableau {
        match self {
            Method::Ode23s => &tables::ODE23S,
            Method::Ros3p => &tables::ROS3P,
            Method::Rodas5p => &tables::RODAS5P,
        }
    }
}

/// A step that was accepted, for [`System::step`].
pub struct Step<'a> {
    pub from: f64,
    pub to: f64,
    /// y at `from` and at `to`
    pub y: &'a [f64],
    pub y1: &'a [f64],
    /// the K_i of the common form: y(from + s (to - from)) = y + (to - from) sum_p s^(p+1) sum_i dense\[p\]\[i\] K_i, `dense` from [`Tableau`]
    pub k: &'a [Vec<f64>],
}

/// The equations. `out` and `jac` are zero on entry. A value that isn't defined is
/// written as NaN: the step is then made smaller. An `Err` ends the run and comes back, with one exception. f is also called away
/// from the solution: for differences, and for the growth check with some unknowns changed by up to 30 % of their size. In these
/// measurements of the growth check NaN and `Err` only mean that nothing is measured, so **an `Err` that is returned once can be
/// lost and the run ends `Ok`**. To stop a run (cancellation, an exception in a callback) return the `Err` again at every later call:
/// the next call outside a measurement ends the run, unless its last step was already done.
pub trait System {
    type Error;
    /// out = f(t, y)
    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), Self::Error>;
    /// jac\[i n + j\] = df_i/dy_j. Ok(false): not given, differences are used.
    fn jacobian(&mut self, _t: f64, _y: &[f64], _jac: &mut [f64]) -> Result<bool, Self::Error> {
        Ok(false)
    }
    /// out = df/dt. Ok(false): not given, differences are used.
    fn time_derivative(&mut self, _t: f64, _y: &[f64], _out: &mut [f64]) -> Result<bool, Self::Error> {
        Ok(false)
    }
    /// f where the solution itself doesn't go: for differences, the first step's size, the test of the Jacobian and the growth check.
    /// A caller whose f can fail there may write NaN instead.
    fn trial(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), Self::Error> {
        self.rhs(t, y, out)
    }
    /// Called after each accepted step. Ok(false) ends the run there, with `Ok`.
    fn step(&mut self, _step: &Step) -> Result<bool, Self::Error> {
        Ok(true)
    }
    /// Called about every 2 million operations of a long elimination or product: an `Err` ends the run and comes back.
    fn poll(&mut self) -> Result<(), Self::Error> {
        sagebrush_interrupt::check();
        Ok(())
    }
}

/// A right-hand side alone: `Fun(|t, y, out| ...)`.
pub struct Fun<F>(pub F);
impl<F: FnMut(f64, &[f64], &mut [f64])> System for Fun<F> {
    type Error = std::convert::Infallible;
    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), Self::Error> {
        (self.0)(t, y, out);
        Ok(())
    }
}

/// A right-hand side and its Jacobian f_y (row-major).
pub struct FunJac<F, J>(pub F, pub J);
impl<F: FnMut(f64, &[f64], &mut [f64]), J: FnMut(f64, &[f64], &mut [f64])> System for FunJac<F, J> {
    type Error = std::convert::Infallible;
    fn rhs(&mut self, t: f64, y: &[f64], out: &mut [f64]) -> Result<(), Self::Error> {
        (self.0)(t, y, out);
        Ok(())
    }
    fn jacobian(&mut self, t: f64, y: &[f64], jac: &mut [f64]) -> Result<bool, Self::Error> {
        (self.1)(t, y, jac);
        Ok(true)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Tol {
    Scalar(f64),
    Vector(Vec<f64>),
}

#[derive(Clone, Debug, PartialEq)]
pub enum Output {
    /// the start and the end of every step, with refine - 1 equally spaced values inside each step
    Steps { refine: usize },
    /// these times, in the order of integration, between t0 and tf; equal ones are allowed
    Times(Vec<f64>),
    /// nothing, nor the list of steps: [`System::step`] gets each step, and what it takes for granted, a finite interpolant, is tested
    None,
}

/// What an error estimate of y_i is compared with, y_i being the larger one of the two ends of the step.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Weight {
    /// atol_i + rtol |y_i|
    Sum,
    /// the larger one of atol_i and rtol |y_i|, as MATLAB documents it
    Larger,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    /// raised to 100 rounding units (2.2e-14) if smaller, see `Solution::rtol`
    pub rtol: f64,
    /// An unknown that is, or becomes on the way, far below its atol and then grows can end near 0 or with the wrong
    /// sign, with `Ok`, also at the default 1e-6 and from an ordinary start: y' = 500 ((t - 0.3) y - y^3), y(0) = 0.5
    /// ends at -0.836 with `Ode23s`, not +0.836. Growing oscillations that turn faster than about twice their rate of
    /// growth stay small, and chemical kinetics can end with large negative concentrations. Cure for the first two: atol
    /// at or below the smallest |y| that matters on the way, better a hundredth of it, or 0 (which can end the run early). A smaller rtol or
    /// `max_step` is none. Growth from below atol can also be missed beside very fast reactions (rates K with
    /// K |tf - t0| above about 1e15; then `Stats::unsure` is not 0), and for n > 32 already from K = 1e10 times the rate of growth,
    /// without a sign of it: give an exact Jacobian and a smaller atol. With a full mass matrix see `mass` (SPEC.md, "Known limits")
    pub atol: Tol,
    pub weight: Weight,
    /// M, row-major, n by n; None: the identity. **If M is not diagonal and there are fast reactions, growth from below atol can be
    /// missed: by `Ros3p` and `Rodas5p` whatever the Jacobian and atol, by `Ode23s` if atol is too large.** [`Solution::mass_doubt`]
    /// is set for all three. If such amounts matter: `Ode23s` with the Jacobian given and atol a hundredth of their size at the start; that is
    /// good for amounts of at least 100 times the rounding of the largest unknowns (2.2e-16 times their size), and not a proof.
    /// A caller who multiplies by M^-1 himself has the same loss and no flag
    pub mass: Option<Vec<f64>>,
    /// size of the first step tried (> 0 also when integrating backwards). None: chosen
    pub first_step: Option<f64>,
    /// the first step tried is not longer than this
    pub first_step_most: Option<f64>,
    /// None: a tenth of the interval (or 16 spacings of t, if that is longer)
    pub max_step: Option<f64>,
    /// most steps tried, rejected ones included. None: no limit
    pub max_steps: Option<usize>,
    pub output: Output,
    /// keep what [`Dense`] needs
    pub dense: bool,
    /// f doesn't depend on t: f_t = 0 without asking
    pub autonomous: bool,
    /// Jacobian by central differences. None: yes, but not for `Ode23s`
    pub central: Option<bool>,
    /// Refuse steps that pass over an exponential growth (SPEC.md, "Growth"). All modes for n <= 32, an estimate that can miss
    /// some above. Cost: an unstable mode limits the step also if it is not excited; one more Jacobian; f along slow
    /// modes beside fast ones; in time at most 1.2 times the run on the problems of RESULTS.md, but about 10 times with a
    /// mass matrix that is not symmetric and positive definite (n = 30, cheap f). With rates K so fast that rounding hides the
    /// slow ones (K |tf - t0| from about 1e15 on, with a full mass matrix and a Jacobian by differences from about 1e11 on) up to about
    /// 1000 more steps for doubt, see `Stats::unsure`; with f in single precision more
    pub growth_check: bool,
    /// compare the Jacobian at the start with difference quotients along one direction
    pub jacobian_check: bool,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            rtol: 1e-3,
            atol: Tol::Scalar(1e-6),
            weight: Weight::Sum,
            mass: None,
            first_step: None,
            first_step_most: None,
            max_step: None,
            max_steps: None,
            output: Output::Steps { refine: 1 },
            dense: false,
            autonomous: false,
            central: None,
            growth_check: true,
            jacobian_check: true,
        }
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    /// accepted
    pub steps: usize,
    /// rejected by the error test
    pub rejected: usize,
    /// rejected for another reason: f not finite, W singular, or the growth check
    pub failed: usize,
    /// times that the growth check made the next step shorter
    pub limited: usize,
    /// computations of eigenvalues for the growth check
    pub spectra: usize,
    /// Accepted steps in which slow growth can have been passed over: it could not be told from the errors of f_y or f, and
    /// a step that is safe in any case would have been too short (SPEC.md, "Growth"). If it is not 0, an unknown that
    /// started or fell below atol may be wrong: take a smaller atol, and give the Jacobian. For n > 32 it is always 0 and says nothing; with a full
    /// mass matrix it can be 0 in a wrong run, see [`Solution::mass_doubt`]
    pub unsure: usize,
    /// values of f, those for differences included
    pub rhs: usize,
    pub jacobians: usize,
    pub lu: usize,
    pub solves: usize,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepInfo {
    pub from: f64,
    pub to: f64,
    /// max_i |err_i| / (atol_i + rtol max(|y_i|, |ynew_i|)), or as `Options::weight` says
    pub error: f64,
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
    /// **Growth from below atol can have been missed, and nothing else need show it**: M is not diagonal. It says what kind of
    /// run this was, not that something was seen in it. If amounts below atol matter: `Ode23s` with the Jacobian given and atol a hundredth
    /// of their size at the start is best, for amounts of at least 100 times the rounding of the largest unknowns (2.2e-16 times their
    /// size); shares of competing amounts can still be off, and the flag stays set. For `Ros3p` and `Rodas5p` neither an exact Jacobian nor a small
    /// atol is a cure (SPEC.md, "A full mass matrix")
    pub mass_doubt: bool,
    /// the relative tolerance used
    pub rtol: f64,
    pub dense: Option<Dense>,
}

/// Why the integration ended before tf.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    /// the error test, or the growth check, failed down to 16 spacings of t
    StepTooSmall,
    /// W = M - h gamma f_y was singular down to the smallest step
    Singular,
    /// f, a derivative or the result was not finite down to the smallest step, or the Jacobian isn't
    NotFinite,
    /// `max_steps`
    MaxSteps,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BadInput {
    /// n = 0, or an n by n matrix is more than an address space holds
    Size,
    /// the length of atol or of the mass matrix
    Length,
    /// not finite; rtol <= 0; atol < 0; a step size <= 0; refine = 0; no steps
    Value,
    /// output times outside [t0, tf] or not in the order of integration
    Times,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Error<E> {
    /// the user's function returned this
    User(E),
    Input(BadInput),
    /// M is singular, or so nearly that a pivot is below n rounding units of the largest one
    MassSingular,
    /// f or its Jacobian is not finite at the start
    StartNotFinite,
    /// The Jacobian at the start contradicts f: along a direction v, row `row` of f_y v is `given`,
    /// but f changes at the rate `found`. A wrong Jacobian can hold the solution still without an
    /// error. If it is meant to be approximate, set `jacobian_check` to false. With differences: f is
    /// noisy or not smooth, and no length of the increments helped.
    Jacobian { row: usize, given: f64, found: f64 },
    /// ended early; the solution up to there
    Stopped(Stop, Box<Solution>),
}

impl<E: std::fmt::Debug> std::fmt::Display for Error<E> {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::User(e) => write!(f, "the user's function returned {e:?}"),
            Error::Input(b) => write!(f, "bad input: {b:?}"),
            Error::MassSingular => write!(f, "the mass matrix is singular"),
            Error::StartNotFinite => write!(f, "f or its Jacobian is not finite at the start"),
            Error::Jacobian { row, given, found } => write!(f, "the Jacobian contradicts f at the start: along one direction component {row} of f should change at the rate {given:e}, but changes at {found:e}; \
                check its signs, its units and its order (row by row). Set jacobian_check to false if it is approximate on purpose. If it was made by differences, f is too noisy or not smooth there"),
            Error::Stopped(w, s) => write!(f, "stopped at t = {:e}: {w:?}", s.t_end),
        }
    }
}
impl<E: std::fmt::Debug> std::error::Error for Error<E> {}

/// Checked input.
pub(crate) struct Plan {
    pub t0: f64,
    pub tf: f64,
    pub rtol: f64,
    pub atol: Vec<f64>,
    pub weight: Weight,
    pub mass: Option<Vec<f64>>,
    pub autonomous: bool,
    pub central: bool,
    pub growth: bool,
    pub check: bool,
    /// `Solution::mass_doubt`
    pub mass_doubt: bool,
    /// steps count whatever their error
    pub fixed: bool,
}

fn plan(method: Method, t0: f64, tf: f64, y0: &[f64], o: &Options) -> Result<Plan, BadInput> {
    let n = y0.len();
    if n == 0 || n.checked_mul(n).is_none_or(|q| q > isize::MAX as usize / 8) {
        return Err(BadInput::Size);
    }
    let atol = match &o.atol {
        Tol::Scalar(a) => vec![*a; n],
        Tol::Vector(v) if v.len() == n => v.clone(),
        Tol::Vector(_) => return Err(BadInput::Length),
    };
    if o.mass.as_ref().is_some_and(|m| m.len() != n * n) {
        return Err(BadInput::Length);
    }
    let positive = |x: Option<f64>| x.is_none_or(|x| x > 0.0 && !x.is_nan());
    let fine = (tf - t0).is_finite()
        && y0.iter().chain(o.mass.iter().flatten()).all(|x| x.is_finite())
        && o.rtol.is_finite()
        && o.rtol > 0.0
        && atol.iter().all(|a| a.is_finite() && *a >= 0.0)
        && positive(o.first_step)
        && positive(o.first_step_most)
        && positive(o.max_step);
    if !fine {
        return Err(BadInput::Value);
    }
    match &o.output {
        Output::Steps { refine: 0 } => return Err(BadInput::Value),
        Output::Times(v) => {
            let s = if tf >= t0 { 1.0 } else { -1.0 };
            let inside = v.iter().all(|&t| s * t >= s * t0 && s * t <= s * tf);
            if !inside || v.windows(2).any(|p| s * p[0] > s * p[1]) {
                return Err(BadInput::Times);
            }
        }
        _ => {}
    }
    Ok(Plan {
        t0,
        tf,
        rtol: o.rtol.max(100.0 * f64::EPSILON),
        atol,
        weight: o.weight,
        mass: o.mass.clone(),
        autonomous: o.autonomous,
        central: o.central.unwrap_or(method != Method::Ode23s),
        growth: o.growth_check,
        check: o.jacobian_check,
        mass_doubt: o.mass.as_ref().is_some_and(|m| (0..n * n).any(|k| k / n != k % n && m[k] != 0.0)),
        fixed: false,
    })
}

/// 16 spacings of the numbers at t.
fn smallest(t: f64) -> f64 {
    16.0 * (t.abs().next_up() - t.abs())
}

/// Integrates from t0 to tf (either direction) with step size control. `Ok`
/// means that tf was reached and every step passed the test of the LOCAL error estimate. It is no bound of the
/// global error, and the end can be on a wrong branch: an unknown that was far below its atol on the way can have
/// lost its size and even its sign, see [`Options::atol`]; growing oscillations from below atol are damped if they turn faster
/// than about twice their rate; and in one known network of reactions with ordinary starts (SPEC.md, seed 571)
/// the last bit of f decides whether the end is right or has concentrations of -2e4.
/// Slow growth from below atol beside very fast reactions can be missed too: look at [`Stats::unsure`]; for n > 32 there is no sign of it.
/// If amounts below atol matter: give an exact Jacobian ([`FunJac`]) and take a smaller atol. **With a mass matrix that is not diagonal
/// this does not cure `Ros3p` and `Rodas5p`** ([`Solution::mass_doubt`]): take `Ode23s` with the Jacobian given and atol
/// a hundredth of the amount at the start, if that is at least 100 times 2.2e-16 times the largest unknowns; the flag stays set.
/// SPEC.md, "Known limits", lists the problems.
pub fn solve<S: System>(system: &mut S, method: Method, t0: f64, tf: f64, y0: &[f64], options: &Options) -> Result<Solution, Error<S::Error>> {
    let p = plan(method, t0, tf, y0, options).map_err(Error::Input)?;
    let (rtol, span) = (p.rtol, (tf - t0).abs());
    let dir = if tf >= t0 { 1.0 } else { -1.0 };
    let mut out = Store::new(&options.output, options.dense, dir, t0, y0);
    let mut s = Stepper::new(system, method, p, y0)?;
    if t0 == tf {
        return Ok(out.finish(&s, rtol));
    }
    s.start()?;
    // a tenth of an interval of a few spacings of t would be too short for any step
    let longest = options.max_step.unwrap_or((0.1 * span).max(smallest(t0.abs().max(tf.abs())))).min(span);
    let mut h = match options.first_step {
        Some(h) => h,
        None => s.first_step(dir * span)?.abs(),
    };
    h = h.min(options.first_step_most.unwrap_or(f64::INFINITY)).max(smallest(t0)).min(longest);
    let mut again = false; // the last try was refused
    let mut tried = 0;
    let mut moves = false; // the last try showed that y doesn't rest
    let stopped = |w, s: &Stepper<S>, out: Store| Err(Error::Stopped(w, Box::new(out.finish(s, rtol))));
    loop {
        let left = (tf - s.t).abs();
        let floor = smallest(s.t);
        // a state in which nothing changes keeps itself exactly, however fast a disturbance of it would grow
        let rests = options.growth_check && !moves && s.rests();
        s.p.growth = options.growth_check && !rests;
        let cap = s.growth_cap(dir * h.min(left)).map_err(Error::User)?;
        if cap < h {
            s.stats.limited += 1;
            h = cap;
        }
        let (mut whole, mut size) = (left <= h, h.min(left));
        let mut half = false; // the last two steps, shorter than the smallest because one would be longer than `max_step`
        if !whole && left < 2.0 * h {
            size = 0.5 * left;
            half = size < floor && options.max_step.is_some_and(|m| left > m);
            whole = size < floor && !half;
        }
        if !whole && !half && size < floor {
            return stopped(Stop::StepTooSmall, &s, out);
        }
        if options.max_steps.is_some_and(|m| tried >= m) {
            return stopped(Stop::MaxSteps, &s, out);
        }
        tried += 1;
        let to = if whole { tf } else { s.t + dir * size };
        let used = (to - s.t).abs();
        let why = match s.attempt(to, to == tf, out.inside(to)).map_err(Error::User)? {
            Attempt::Done(_) if rests && s.y1 != s.y => {
                s.stats.failed += 1;
                moves = true;
                continue;
            }
            Attempt::Done(e) => {
                let factor = if e > 0.0 { 0.8 * e.powf(-1.0 / f64::from(s.tab.estimate_order)) } else { 5.0 };
                if e <= 1.0 {
                    let look = s.look_ahead(to, to == tf).map_err(Error::User)?;
                    if let Look::Growth(size) = look {
                        s.stats.failed += 1;
                        h = size;
                        again = true;
                        if h < floor {
                            return stopped(Stop::StepTooSmall, &s, out);
                        }
                        continue;
                    }
                    out.step(&s, to, e);
                    let on = s.tell(to).map_err(Error::User)?;
                    s.accept(to);
                    moves = false;
                    if to == tf || !on {
                        return Ok(out.finish(&s, rtol));
                    }
                    if let Look::NotFinite = look {
                        return stopped(Stop::NotFinite, &s, out);
                    }
                    h = (used * factor.clamp(0.2, if again { 1.0 } else { 5.0 })).min(longest);
                    again = false;
                    continue;
                }
                s.stats.rejected += 1;
                h = used * factor.clamp(0.1, if again { 0.5 } else { 0.9 });
                Stop::StepTooSmall
            }
            Attempt::Growth(longest) => {
                s.stats.failed += 1;
                h = longest;
                Stop::StepTooSmall
            }
            Attempt::NotFinite => {
                s.stats.failed += 1;
                h = 0.25 * used;
                Stop::NotFinite
            }
            Attempt::Singular => {
                s.stats.failed += 1;
                h = 0.5 * used;
                Stop::Singular
            }
        };
        again = true;
        if h < floor {
            return stopped(why, &s, out);
        }
    }
}

/// `steps` equal steps from t0 to tf without any error control: for measuring
/// orders and for callers with their own control. `StepInfo::error` says what the estimate was.
/// `first_step`, `max_step`, `max_steps` and `growth_check` are not used.
pub fn solve_fixed<S: System>(system: &mut S, method: Method, t0: f64, tf: f64, y0: &[f64], steps: usize, options: &Options) -> Result<Solution, Error<S::Error>> {
    let mut p = plan(method, t0, tf, y0, options).map_err(Error::Input)?;
    if steps == 0 {
        return Err(Error::Input(BadInput::Value));
    }
    p.growth = false;
    p.fixed = true;
    let (rtol, span) = (p.rtol, tf - t0);
    let mut out = Store::new(&options.output, options.dense, if tf >= t0 { 1.0 } else { -1.0 }, t0, y0);
    let mut s = Stepper::new(system, method, p, y0)?;
    if t0 == tf {
        return Ok(out.finish(&s, rtol));
    }
    s.start()?;
    for i in 1..=steps {
        let to = if i == steps { tf } else { t0 + span * (i as f64 / steps as f64) };
        let why = if to == s.t {
            Stop::StepTooSmall
        } else {
            match s.attempt(to, i == steps, false).map_err(Error::User)? {
                Attempt::Done(e) => {
                    out.step(&s, to, e);
                    let fine = i == steps || !matches!(s.look_ahead(to, false).map_err(Error::User)?, Look::NotFinite);
                    let on = s.tell(to).map_err(Error::User)?;
                    s.accept(to);
                    if !on {
                        return Ok(out.finish(&s, rtol));
                    }
                    if fine {
                        continue;
                    }
                    Stop::NotFinite
                }
                Attempt::Singular => Stop::Singular,
                _ => Stop::NotFinite,
            }
        };
        return Err(Error::Stopped(why, Box::new(out.finish(&s, rtol))));
    }
    Ok(out.finish(&s, rtol))
}
