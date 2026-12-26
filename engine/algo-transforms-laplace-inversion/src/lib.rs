//! Numerical inversion of the Laplace transform, and transforms of given functions. See SPEC.md.
//!
//! ```
//! use quad_laplace_inversion::{invert, Options, Status, C64};
//! let opts = Options { singularities: &[C64 { re: -1.0, im: 0.0 }], abscissa: Some(0.0), ..Options::default() };
//! let r = invert(&mut |s| C64::ONE / (s + C64::ONE), &[1.0], &opts).unwrap();
//! assert!((r.values[0].re - (-1.0f64).exp()).abs() < 1e-8);
//! assert_eq!(r.status[0], Status::Converged);
//! ```

mod auto;
mod complex;
mod contour;
mod dd;
mod forward;
mod fourier;
mod gaver;
mod rational;
mod weeks;

pub use auto::{final_value, initial_value, invert, invert_real_axis, Limit};
pub use complex::{c64, C64};
pub use contour::{talbot, talbot_interval, Contour, ContourKind};
pub use dd::{Cdd, Dd, LN2, PI, PI_2};
pub use forward::{forward, forward_samples, Tail, Transform};
pub use fourier::{dehoog, euler, euler_weights};
pub use gaver::{stehfest, stehfest_coefficients, stehfest_dd, wynn_rho, Acceleration, GaverResult};
pub use rational::{Pole, Rational};
pub use weeks::{weeks_expand, weeks_search, Weeks};

/// What went wrong with the input or with a callback.
#[derive(Debug, Clone, PartialEq)]
pub enum Error {
    /// A time is 0.
    TimeZero { index: usize },
    /// A time is negative, NaN, infinite, or so extreme that the nodes overflow.
    BadTime { index: usize },
    BadParameter(&'static str),
    TooLarge(&'static str),
    /// F(node) is NaN or infinite.
    NonFiniteTransform { node: C64, time_index: usize },
    /// f(t) is NaN or infinite.
    NonFiniteFunction { t: f64 },
    RootsNotConverged,
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::TimeZero { index } => write!(
                f,
                "times[{index}] is 0: the inversion formulas need t > 0; f(0+) is the limit of s F(s) for s -> infinity (initial value theorem), see initial_value"
            ),
            Error::BadTime { index } => write!(f, "times[{index}] is not a usable positive number"),
            Error::BadParameter(what) => write!(f, "bad parameter: {what}"),
            Error::TooLarge(what) => write!(f, "too large: {what}"),
            Error::NonFiniteTransform { node, time_index } => {
                write!(f, "F is not finite at the node s = {} + {}i (used for times[{time_index}])", node.re, node.im)
            }
            Error::NonFiniteFunction { t } => write!(f, "f is not finite at t = {t}"),
            Error::RootsNotConverged => f.write_str("the roots of the denominator did not converge"),
            Error::Cancelled => f.write_str("cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// How far one value can be trusted.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    /// The estimate is within the target, and the contour encloses every listed singularity. Only methods with a
    /// contour around the singularities (`talbot`, `talbot_interval`, `invert`), `Rational`, `forward_samples`, and the
    /// value 0 before a delay have this status. Not a proof.
    Converged,
    /// The estimate is within the target, but nothing confirms that the nodes see everything: no singularity was listed, or a listed one
    /// far left of the abscissa was left outside the contour, or `talbot_interval` had too few nodes to tell, or
    /// the method has no contour around the singularities (`euler`, `dehoog`, Weeks, the real-axis methods, the limits), or
    /// (`forward`) f is a callback. The value can be entirely wrong if f oscillates fast.
    Unverified,
    ToleranceNotMet,
    /// The listed singularity with this index lies on the wrong side of the contour for every allowed N, or so far
    /// from the real axis that the method does not resolve the oscillation it causes.
    SingularityOutside { index: usize },
    /// Only one of the methods reached the target, or only sums that share what they cannot see agree (the Fourier sums of
    /// `invert`). Nothing confirms the value: it can be wrong where f oscillates fast.
    SingleMethod,
    MethodsDisagree,
    /// t is the delay itself, where f may jump; the value is NaN.
    AtJump,
    /// The value, or a number needed on the way to it, overflows.
    OutOfRange,
}

/// Values at the given times.
#[derive(Debug, Clone, PartialEq)]
pub struct Inversion {
    pub values: Vec<C64>,
    /// Estimates of the absolute errors; not bounds.
    pub errors: Vec<f64>,
    pub status: Vec<Status>,
    /// Calls of F.
    pub evaluations: usize,
}

/// Options of all inversion methods; see SPEC.md. The contour methods evaluate F left of the abscissa: the callback must be the
/// analytic continuation there, with its branch cuts inside the contour (to the left): 1/(sqrt(s-i) sqrt(s+i)), not
/// 1/sqrt(s^2+1), whose cuts cross every contour without being seen.
#[derive(Clone, Copy)]
pub struct Options<'a> {
    pub abscissa: Option<f64>,
    pub singularities: &'a [C64],
    pub delay: f64,
    pub real: bool,
    pub abs_tol: f64,
    pub rel_tol: f64,
    /// Fixed number of nodes or order; its meaning depends on the method.
    pub n: Option<usize>,
    pub contour: ContourKind,
    /// Largest ratio of two times that share nodes (`talbot_interval`: default 50, `dehoog`: 10).
    pub window: Option<f64>,
    pub cancel: Option<&'a dyn Fn() -> bool>,
}

impl Default for Options<'_> {
    fn default() -> Self {
        Options {
            abscissa: None,
            singularities: &[],
            delay: 0.0,
            real: true,
            abs_tol: 1e-8,
            rel_tol: 1e-8,
            n: None,
            contour: ContourKind::Cotangent,
            window: None,
            cancel: None,
        }
    }
}

impl Options<'_> {
    pub(crate) fn check_cancel(&self) -> Result<(), Error> {
        match self.cancel {
            Some(c) if c() => Err(Error::Cancelled),
            _ => Ok(()),
        }
    }
    pub(crate) fn target(&self, v: C64) -> f64 {
        self.abs_tol.max(self.rel_tol * v.abs())
    }
    /// Checks everything that all methods share; gives the abscissa.
    pub(crate) fn validate(&self, times: &[f64]) -> Result<f64, Error> {
        for (index, &t) in times.iter().enumerate() {
            if t == 0.0 {
                return Err(Error::TimeZero { index });
            }
            if !(1e-290..=1e290).contains(&t) {
                return Err(Error::BadTime { index });
            }
        }
        if !(self.abs_tol >= 0.0 && self.rel_tol >= 0.0) || self.abs_tol.is_infinite() || self.rel_tol.is_infinite() {
            return Err(Error::BadParameter("tolerances must be finite and >= 0"));
        }
        if !(self.delay >= 0.0 && self.delay.is_finite()) {
            return Err(Error::BadParameter("delay must be finite and >= 0"));
        }
        if self.window.is_some_and(|w| !(1.0..=1e4).contains(&w)) {
            return Err(Error::BadParameter("window must be in 1..=1e4"));
        }
        if self.singularities.iter().any(|p| !p.is_finite()) {
            return Err(Error::BadParameter("singularities must be finite"));
        }
        let right = self.singularities.iter().map(|p| p.re).fold(f64::NEG_INFINITY, f64::max);
        match self.abscissa {
            Some(a) if !a.is_finite() => Err(Error::BadParameter("abscissa must be finite")),
            Some(a) if right > a => Err(Error::BadParameter("a singularity lies right of the abscissa")),
            Some(a) => Ok(a),
            None if self.singularities.is_empty() => Ok(0.0),
            None => Ok(right),
        }
    }
}

impl Inversion {
    pub(crate) fn blank(n: usize) -> Inversion {
        Inversion { values: vec![C64::ZERO; n], errors: vec![0.0; n], status: vec![Status::Converged; n], evaluations: 0 }
    }
    /// For methods whose nodes do not enclose the singularities: a list does not show that they see all of f.
    pub(crate) fn unconfirmed(&mut self, i: usize) {
        if self.status[i] == Status::Converged {
            self.status[i] = Status::Unverified;
        }
    }
    /// Stores a value; a non-finite one becomes `OutOfRange`.
    pub(crate) fn set(&mut self, i: usize, v: C64, e: f64, opts: &Options, bad: Option<Status>) {
        self.values[i] = v;
        self.errors[i] = e;
        self.status[i] = if !v.is_finite() || e.is_nan() {
            self.errors[i] = f64::INFINITY;
            Status::OutOfRange
        } else if let Some(b) = bad {
            b
        } else if e.is_finite() && e <= opts.target(v) {
            if opts.singularities.is_empty() { Status::Unverified } else { Status::Converged }
        } else {
            Status::ToleranceNotMet
        };
    }
}

/// Whether e^(pt) is below e^-37 e^(s0 t). That is no bound for its part of f, whose order and residue
/// are not known here: a method that ignores such a p must not say `Converged`. A listed p is never ignored for another reason.
pub(crate) fn damped(p: C64, s0: f64, t: f64) -> bool {
    (p.re - s0) * t < -37.0
}

/// The first listed singularity with |Im p| t > reach that is not `damped` at time t.
pub(crate) fn unreached(opts: &Options, s0: f64, t: f64, reach: f64) -> Option<Status> {
    let far = |p: &C64| p.im.abs() * t > reach && !damped(*p, s0, t);
    opts.singularities.iter().position(far).map(|index| Status::SingularityOutside { index })
}

/// Splits off the times at or before the delay. Gives the shifted times and their old positions; the others are
/// filled in `out`.
pub(crate) fn split_delay(times: &[f64], opts: &Options, out: &mut Inversion) -> (Vec<f64>, Vec<usize>) {
    let (mut ts, mut at) = (Vec::with_capacity(times.len()), Vec::with_capacity(times.len()));
    for (i, &t) in times.iter().enumerate() {
        if t > opts.delay {
            ts.push(t - opts.delay);
            at.push(i);
        } else if t == opts.delay {
            out.values[i] = c64(f64::NAN, 0.0);
            out.errors[i] = f64::INFINITY;
            out.status[i] = Status::AtJump;
        }
    }
    (ts, at)
}

/// Indices of `ts` in windows [a, b], b <= ratio * a, from the largest time down.
pub(crate) fn windows(ts: &[f64], ratio: f64) -> Vec<Vec<usize>> {
    let mut order: Vec<usize> = (0..ts.len()).collect();
    order.sort_by(|&a, &b| ts[b].total_cmp(&ts[a]));
    let mut out: Vec<Vec<usize>> = Vec::new();
    for i in order {
        match out.last_mut() {
            Some(w) if ts[w[0]] <= ratio * ts[i] => w.push(i),
            _ => out.push(vec![i]),
        }
    }
    out
}

/// F at a node, or the error that names the node.
pub(crate) fn eval(f: &mut dyn FnMut(C64) -> C64, s: C64, time_index: usize, count: &mut usize) -> Result<C64, Error> {
    if !s.is_finite() {
        return Err(Error::BadTime { index: time_index });
    }
    *count += 1;
    let v = f(s);
    if v.is_finite() {
        Ok(v)
    } else {
        Err(Error::NonFiniteTransform { node: s, time_index })
    }
}
