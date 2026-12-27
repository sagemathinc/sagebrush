//! Integrals with a weight: QUADPACK's QAWO, QAWF, QAWC and QAWS. See SPEC.md.
mod adapt;
mod fade;
mod fourier;
mod rules;

pub use quad_adaptive_gk::{Options, LIMIT_MAX};

/// The largest |omega| * max(|a|, |b|).
pub const PHASE_MAX: f64 = (1u64 << 60) as f64;
/// The largest |omega| * max(|a|, |a + cycle|) in `qawf`.
pub const FOURIER_PHASE_MAX: f64 = (1u64 << 50) as f64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trig {
    /// cos(omega x)
    Cos,
    /// sin(omega x)
    Sin,
}

/// The logarithms in the weight of `qaws`; "lower" is the smaller end, also for a > b.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Log {
    None,
    /// log(x - lower)
    Lower,
    /// log(upper - x)
    Upper,
    Both,
}

/// The range of `qawf`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Ray {
    /// from a to infinity
    Above(f64),
    /// from minus infinity to b
    Below(f64),
}

/// QUADPACK's `ier` without 6 (bad input, which is an `Error` here).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Converged,
    /// `limit` subintervals; `qawf`: `limlst` cycles
    Limit,
    Roundoff,
    BadIntegrand,
    NoConvergence,
    /// also: the value isn't finite
    Divergent,
    /// `qawf`: a cycle had a status other than `Converged`
    BadCycle,
}

impl Status {
    pub fn code(self) -> i32 {
        if self == Status::BadCycle {
            7
        } else {
            self as i32
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error<E> {
    /// epsabs <= 0 with epsrel < 50 * 2^-52 (`qawf`: epsabs <= 0), or a NaN
    Tolerance,
    /// limit is 0, above LIMIT_MAX, or below 2 in `qaws`; limlst below 3 or above LIMIT_MAX
    BadLimit,
    /// an end is NaN or infinite
    Bound,
    /// omega is NaN or infinite, or the phase is above PHASE_MAX or FOURIER_PHASE_MAX, or a cycle isn't finite
    Omega,
    /// c is NaN, infinite or an end
    Pole,
    /// alpha or beta is NaN, infinite or <= -1
    Exponent,
    Memory,
    Cancelled,
    /// f's own error
    Integrand(E),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Integral {
    pub value: f64,
    /// the estimate of the absolute error; infinite if value isn't finite
    pub abserr: f64,
    /// number of calls of f
    pub neval: u64,
    pub status: Status,
    /// value is from the epsilon table, not the sum of rlist (`qawo` only)
    pub extrapolated: bool,
    /// values of f that were infinite or NaN
    pub nonfinite: u64,
    pub alist: Vec<f64>,
    pub blist: Vec<f64>,
    pub rlist: Vec<f64>,
    pub elist: Vec<f64>,
    /// indices from 0; elist[iord[i]] descends for i < ordered, unless a rule met a NaN; the rest means nothing
    pub iord: Vec<usize>,
    pub ordered: usize,
    /// `qawo`: how often each subinterval was halved
    pub level: Vec<u32>,
    /// `qawo`: the moments of each level that needed them
    pub moments: Vec<[f64; 25]>,
}

impl Integral {
    /// The number of subintervals.
    pub fn last(&self) -> usize {
        self.alist.len()
    }

    pub(crate) fn zero() -> Self {
        Integral {
            value: 0.0,
            abserr: 0.0,
            neval: 0,
            status: Status::Converged,
            extrapolated: false,
            nonfinite: 0,
            alist: vec![],
            blist: vec![],
            rlist: vec![],
            elist: vec![],
            iord: vec![],
            ordered: 0,
            level: vec![],
            moments: vec![],
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FourierOptions {
    pub epsabs: f64,
    /// the largest number of subintervals in one cycle
    pub limit: usize,
    /// the largest number of cycles
    pub limlst: usize,
}

impl Default for FourierOptions {
    fn default() -> Self {
        FourierOptions { epsabs: 1.49e-8, limit: 50, limlst: 50 }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fourier {
    pub value: f64,
    /// the estimate of the absolute error
    pub abserr: f64,
    pub neval: u64,
    pub status: Status,
    /// value is from the epsilon table, not a sum over cycles
    pub extrapolated: bool,
    pub nonfinite: u64,
    /// the length of a cycle; 0 for omega = 0
    pub cycle: f64,
    /// integral, error and status of each cycle
    pub rslst: Vec<f64>,
    pub erlst: Vec<f64>,
    pub ierlst: Vec<Status>,
}

fn check<E>(o: &Options, least: usize) -> Result<(), Error<E>> {
    if o.epsabs.is_nan() || o.epsrel.is_nan() || (o.epsabs <= 0.0 && o.epsrel < 50.0 * f64::EPSILON) {
        return Err(Error::Tolerance);
    }
    if o.limit < least || o.limit > LIMIT_MAX {
        return Err(Error::BadLimit);
    }
    Ok(())
}

fn finite<E>(x: &[f64], e: Error<E>) -> Result<(), Error<E>> {
    if x.iter().all(|v| v.is_finite()) {
        Ok(())
    } else {
        Err(e)
    }
}

/// `r` was made from the lower to the upper end.
fn directed(mut r: Integral, turned: bool) -> Integral {
    if turned {
        r.value = -r.value;
    }
    r
}

/// The integral of f(x) cos(omega x) or f(x) sin(omega x) from a to b, both finite. f is called at a and b.
pub fn qawo<E>(mut f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, omega: f64, trig: Trig, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o, 1)?;
    finite(&[a, b], Error::Bound)?;
    let phase = omega.abs() * f64::max(a.abs(), b.abs());
    if !omega.is_finite() || !(phase <= PHASE_MAX) {
        return Err(Error::Omega);
    }
    if a == b {
        return Ok(Integral::zero());
    }
    let mut rule = rules::Oscillatory::new(omega.abs(), trig == Trig::Sin);
    let mut r = adapt::qawo(&mut f, &mut rule, a.min(b), a.max(b), o, cancel)?;
    r.moments = rule.moments()?;
    Ok(directed(r, (a > b) != (trig == Trig::Sin && omega < 0.0)))
}

/// The Fourier integral of f(x) cos(omega x) or f(x) sin(omega x) over an infinite range.
pub fn qawf<E>(mut f: impl FnMut(f64) -> Result<f64, E>, range: Ray, omega: f64, trig: Trig, o: &FourierOptions, cancel: &dyn Fn() -> bool) -> Result<Fourier, Error<E>> {
    if !(o.epsabs > 0.0) {
        return Err(Error::Tolerance);
    }
    if o.limit == 0 || o.limit > LIMIT_MAX || o.limlst < 3 || o.limlst > LIMIT_MAX {
        return Err(Error::BadLimit);
    }
    let (Ray::Above(end) | Ray::Below(end)) = range;
    finite(&[end], Error::Bound)?;
    finite(&[omega], Error::Omega)?;
    let sine = trig == Trig::Sin;
    let mut r = match range {
        Ray::Above(a) => fourier::qawf(&mut f, a, omega.abs(), sine, o, cancel)?,
        Ray::Below(b) => fourier::qawf(&mut |x: f64| f(-x), -b, omega.abs(), sine, o, cancel)?,
    };
    // sin is odd: in omega, and in x where the range was reflected
    if sine && (omega < 0.0) != matches!(range, Ray::Below(_)) {
        r.value = -r.value;
        r.rslst.iter_mut().for_each(|v| *v = -*v);
    }
    Ok(r)
}

/// The principal value of the integral of f(x)/(x - c) from a to b, both finite. f can be called at a and b.
pub fn qawc<E>(mut f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, c: f64, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o, 1)?;
    finite(&[a, b], Error::Bound)?;
    if !c.is_finite() || c == a || c == b {
        return Err(Error::Pole);
    }
    if a == b {
        return Ok(Integral::zero());
    }
    let r = adapt::qawc(&mut f, a.min(b), a.max(b), c, o, cancel)?;
    Ok(directed(r, a > b))
}

/// The integral of f(x) (x - l)^alpha (u - x)^beta, times the logarithms chosen by `log`, from a to b, both finite;
/// l and u are the smaller and the larger end. f is called at a and b.
#[allow(clippy::too_many_arguments)]
pub fn qaws<E>(mut f: impl FnMut(f64) -> Result<f64, E>, a: f64, b: f64, alpha: f64, beta: f64, log: Log, o: &Options, cancel: &dyn Fn() -> bool) -> Result<Integral, Error<E>> {
    check(o, 2)?;
    finite(&[a, b], Error::Bound)?;
    finite(&[alpha, beta], Error::Exponent)?;
    if alpha <= -1.0 || beta <= -1.0 {
        return Err(Error::Exponent);
    }
    if a == b {
        return Ok(Integral::zero());
    }
    let rule = rules::Algebraic::new(a.min(b), a.max(b), alpha, beta, log);
    let r = adapt::qaws(&mut f, &rule, o, cancel)?;
    Ok(directed(r, a > b))
}

/// The integrals over [-1, 1] of T_k(x) cos(px) for even k and of T_k(x) sin(px) for odd k, k = 0 .. 24.
/// None unless 2 < |p| <= PHASE_MAX, where the formulas are meant to be used.
pub fn trig_moments(p: f64) -> Option<[f64; 25]> {
    if !(p.abs() > 2.0 && p.abs() <= PHASE_MAX) {
        return None;
    }
    let mut m = rules::trig_moments(p.abs(), 0.0);
    if p < 0.0 {
        m.iter_mut().skip(1).step_by(2).for_each(|v| *v = -*v);
    }
    Some(m)
}

/// The integrals over [-1, 1] of T_k(x) ((1 + x)/2)^alpha, and of the same times log((1 + x)/2), k = 0 .. 24.
/// None unless alpha > -1 is finite; also None above about 7.49e306, where 24 alpha overflows in the recurrence.
pub fn algebraic_moments(alpha: f64) -> Option<([f64; 25], [f64; 25])> {
    if !(alpha > -1.0 && alpha.is_finite()) {
        return None;
    }
    let (r, g) = rules::algebraic_moments(alpha, 2.0);
    r.iter().chain(&g).all(|v| v.is_finite()).then_some((r, g))
}
