//! Stiff systems M y' = f(t, y), M constant, by TR-BDF2 and two ESDIRK pairs with error control and
//! dense output: see SPEC.md. [`solve`] serves MATLAB's `ode23tb`.

mod drive;
mod index;
mod lu;
mod start;
mod step;
mod tableau;

pub use drive::solve;
pub use step::Dense;
pub use tableau::{Pair, Tableau};

#[derive(Clone, Debug, PartialEq)]
pub enum Tol {
    Scalar(f64),
    Vector(Vec<f64>),
}

/// The norm of the error test; e_i is divided by w_i = rtol_i max(|y_i| before, after) + atol_i.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Norm {
    /// largest |e_i / w_i| (MATLAB)
    Max,
    /// root mean square
    Rms,
}

/// f(t, y, out) writes f(t, y). An error of the caller's ends the run and comes back in [`Status::User`].
pub type Function<'a, E> = dyn FnMut(f64, &[f64], &mut [f64]) -> Result<(), E> + 'a;

pub struct Problem<'a, E> {
    pub f: Box<Function<'a, E>>,
    /// jac(t, y, out) writes df_i/dy_j to out\[i n + j\]; out is 0 on entry. None: differences of f
    pub jacobian: Option<Box<Function<'a, E>>>,
    /// M, n by n, row-major. None: the unit matrix
    pub mass: Option<Vec<f64>>,
    /// gets each step taken; true ends the run there, with [`Status::Ended`]. With it nothing is kept: `t`, `y`, `errors` and
    /// `dense` of the [`Solution`] stay empty, so the memory of a run doesn't grow with its steps
    pub watch: Option<Box<Watch<'a, E>>>,
    /// asked in every loop that can last; true ends the run with [`Status::Cancelled`]
    pub cancel: Box<dyn FnMut() -> bool + 'a>,
}

pub type Watch<'a, E> = dyn FnMut(&Step) -> Result<bool, E> + 'a;

/// A step taken.
pub struct Step<'s> {
    pub start: f64,
    pub end: f64,
    /// y at `end`
    pub y: &'s [f64],
    /// the interpolant: y(start + x h) = y(start) + sum x^(k+1) piece\[k n ..\]
    pub piece: &'s [f64],
}

impl<'a, E> Problem<'a, E> {
    pub fn new(f: impl FnMut(f64, &[f64], &mut [f64]) -> Result<(), E> + 'a) -> Self {
        Problem { f: Box::new(f), jacobian: None, mass: None, watch: None, cancel: Box::new(|| false) }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Output {
    /// from .0 to .1, in either direction; every step is an output
    Steps(f64, f64),
    /// these times, in order in either direction, repeats allowed; the first is the start
    Times(Vec<f64>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    pub pair: Pair,
    pub rtol: Tol,
    /// An unknown that is, or becomes, far below its atol and later grows can end near 0 or with the wrong sign, with
    /// [`Status::Done`], also with the default 1e-6: y' = 500 ((t - 0.3) y - y^3), y(0) = 0.5 ends at -0.836, not +0.836.
    /// Cure, at rtol 1e-3 or below: atol a hundredth of the smallest |y| on the way, or 0. A smaller atol above that is not
    /// reliable. It doesn't help if only a difference of large unknowns is small: use that as an unknown (SPEC.md, "Not claimed")
    pub atol: Tol,
    pub norm: Norm,
    /// size of the first step tried; None: chosen
    pub first_step: Option<f64>,
    /// the first step is not larger than this (MATLAB's `InitialStep`)
    pub first_limit: Option<f64>,
    /// None: a tenth of the interval, as in MATLAB
    pub max_step: Option<f64>,
    /// most steps tried, failed ones included; None: no limit
    pub max_steps: Option<u64>,
    /// keep what [`Dense`] needs
    pub dense: bool,
    /// this many equal steps without error control (to measure orders); a step whose iteration fails ends the run
    pub fixed_steps: Option<usize>,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            pair: Pair::TrBdf2,
            rtol: Tol::Scalar(1e-3),
            atol: Tol::Scalar(1e-6),
            norm: Norm::Max,
            first_step: None,
            first_limit: None,
            max_step: None,
            max_steps: None,
            dense: false,
            fixed_steps: None,
        }
    }
}

/// Why nothing was computed.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// n is 0, or a vector or matrix has another size
    Size,
    /// a number of y0 or M is not finite
    NotFinite,
    /// a time is not finite, times out of order or none, or an interval that overflows
    Times,
    /// rtol not in \[0, 1\], atol negative or not finite, or rtol < 1e-14 where atol = 0
    Tolerance,
    /// `first_step`, `first_limit` or `max_step` not positive, `fixed_steps` = 0
    Options,
}

/// How the run ended. Except for `Done`, the output holds what was reached before.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Status<E> {
    /// The last time was reached and every step passed its error test. No bound of the global error; the size and
    /// even the sign of an unknown that was far below its atol on the way can be wrong: see [`Options::atol`]
    Done,
    /// no step above the smallest one, 16 rounding units of t, passes the error test and the iteration
    StepTooSmall,
    /// f is not finite at the start, or for every step above the smallest one
    NonFinite,
    MaxSteps,
    /// `watch` said so
    Ended,
    /// `cancel` said so
    Cancelled,
    /// the caller's Jacobian is not finite
    JacobianNotFinite,
    /// M is singular and y0 violates the algebraic equations by more than the tolerance
    Inconsistent,
    /// M is singular and the system has index 2 or more at the start, or none (singular pencil); or, with J by
    /// differences, the atol of an algebraic unknown is too small to tell (about 1e-14 beside terms of size 1)
    HigherIndex,
    /// `fixed_steps`: the iteration of a step did not converge
    Iteration,
    User(E),
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Stats {
    pub steps: usize,
    /// failed error tests
    pub rejected: usize,
    /// steps whose iteration did not converge
    pub newton_failures: usize,
    /// calls of f, those for Jacobians included
    pub f_calls: usize,
    pub jacobians: usize,
    pub factorizations: usize,
    pub solves: usize,
}

#[derive(Clone, Debug)]
pub struct Solution<E> {
    pub t: Vec<f64>,
    /// y at `t`\[k\] is y\[k n .. (k + 1) n\]
    pub y: Vec<f64>,
    pub status: Status<E>,
    /// the time reached
    pub reached: f64,
    /// the size of the error estimate of each step, in tolerances
    pub errors: Vec<f64>,
    pub dense: Option<Dense>,
    pub stats: Stats,
}
