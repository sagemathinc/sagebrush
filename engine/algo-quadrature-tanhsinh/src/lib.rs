//! Integrals by double-exponential quadrature and sums of series, with the calls of `scipy.integrate.tanhsinh` and `nsum`.
//!
//! **A result is an estimate, also with [`Status::Converged`]:** the integrand or the terms are seen at finitely many points, and
//! what lies between them, or beyond them, can't be detected. SPEC.md begins with what that means and what a caller can do.

// (the pack nu.quad-tanh-sinh, of which not all is used here)
#[allow(dead_code)]
mod dequad;
mod many;
mod quad;
mod series;
mod sum;

pub use dequad::{MAX_LEVEL, MIN_LEVEL};
pub use many::{nsum_many, nsum_many_log, tanhsinh_many, tanhsinh_many_complex, tanhsinh_many_log};
pub use quad::room;

/// Returned by a function that wants to end the computation.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stop;

/// What ends a call without a result. What is wrong with one integral or one series is a [`Status`], not an `Error`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// The named option is out of range.
    Option(&'static str),
    /// Two arguments that must have the same length don't.
    Length,
    /// The function returned [`Stop`].
    Stopped,
    /// The cancel check returned true.
    Cancelled,
    /// `max_bytes` is not enough, or the allocator refused.
    Memory,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Option(name) => write!(f, "option {name} is out of range"),
            Error::Length => write!(f, "arguments of different lengths"),
            Error::Stopped => write!(f, "stopped by the function"),
            Error::Cancelled => write!(f, "cancelled"),
            Error::Memory => write!(f, "more memory needed than allowed"),
        }
    }
}

impl std::error::Error for Error {}

/// How a result came about. Only `Converged` is a success; with `NotFinite`, `Invalid` and `Spacing` value and error are NaN, with
/// the others they are the best ones found.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Status {
    /// The error estimate meets the tolerance. The estimate is no bound: see the first lines of SPEC.md.
    Converged,
    /// Every value seen was 0. The result 0 is right unless the function lives between or beyond the points.
    AllZero,
    /// The finest level, or `max_terms`, was reached while the results still improved.
    Limit,
    /// The finest level was reached and the results improve slowly: a kink, a jump, a singularity inside, fast oscillation.
    Slow,
    /// Rounding errors alone are estimated above the tolerance.
    Roundoff,
    /// What lies beyond the outermost points is estimated above the tolerance: the integral or series may diverge, or it
    /// converges too slowly, or a singularity at a limit is too strong.
    Ends,
    /// Series: the function between the terms, or far out, does not go with the terms; two ways to get the sum differ.
    Mismatch,
    /// The value is beyond the largest f64: +-infinity. (The functions for logarithms don't have this.)
    Overflow,
    /// The function (or a partial sum) is NaN or infinite at this x.
    NotFinite(f64),
    /// A limit is NaN, or the step or the limits of a series don't describe one.
    Invalid,
    /// The points can't be told apart in f64: no f64 between the limits, or a step below the distance of the f64 there, or 2^53 steps or more between finite limits.
    Spacing,
}

impl Status {
    /// Only `Converged`.
    pub fn success(self) -> bool {
        self == Status::Converged
    }

    /// `Converged` only if the error that is returned, after its last rounding, is not above the tolerance: else `Roundoff`.
    pub(crate) fn told(self, error: f64, goal: f64) -> Status {
        if self == Status::Converged && !(error <= goal) { Status::Roundoff } else { self }
    }

    /// The `status` of SciPy's result object: 0, -1 (invalid series), -2 (not converged), -3 (not finite).
    pub fn scipy(self) -> i32 {
        match self {
            Status::Converged => 0,
            Status::Invalid | Status::Spacing => -1,
            Status::NotFinite(_) | Status::Overflow => -3,
            _ => -2,
        }
    }
}

/// An integral or a sum.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Outcome<T> {
    pub value: T,
    /// Estimate of |value - true value|, no bound. For logarithms: its logarithm.
    pub error: f64,
    pub status: Status,
    /// Points at which the function was evaluated. (u64: a sum may have more than 2^32 terms where usize has 32 bits.)
    pub evaluations: u64,
    /// Integrals: the finest level that was needed (of the pieces' ones); 0 if there was no level.
    pub level: u32,
}

/// A complex number.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct Complex {
    pub re: f64,
    pub im: f64,
}

/// sign * exp(ln_abs): a real number given by its logarithm. 0 is `ln_abs` = -infinity, or `sign` = 0.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Log {
    pub ln_abs: f64,
    /// 1, -1 or 0
    pub sign: f64,
}

/// exp(ln_abs + i arg): a complex number given by its logarithm. 0 is `ln_abs` = -infinity.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Polar {
    pub ln_abs: f64,
    pub arg: f64,
}

/// Where an integrand is wanted: x = end + offset, before x was rounded. **Next to an `end` other than 0, x itself is often equal to `end`**: 1/sqrt(b - x) is
/// infinite there, 1/sqrt(-offset) is right.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct At {
    /// rounded; may be equal to `end`
    pub x: f64,
    /// The nearer end of the piece that x lies in: a, b or a split point (the finite one, if the other is infinite; 0 on the
    /// whole line).
    pub end: f64,
    /// x - end without cancellation; never 0 except at `end` = 0 of the whole line.
    pub offset: f64,
}

/// For integrals.
#[derive(Clone, Debug, PartialEq)]
pub struct Options {
    /// Converged: error <= max(atol, rtol |value|)
    pub atol: f64,
    pub rtol: f64,
    /// 3 <= min_level <= max_level <= [`MAX_LEVEL`]; on level n the step in the double-exponential variable is 2^-n. The higher
    /// `min_level`, the narrower what is missed; each level doubles the evaluations (SPEC.md has counts).
    pub min_level: u32,
    pub max_level: u32,
    /// The interval is split at these points, where they lie inside it. Name every place where something narrow, a jump, a
    /// kink or a singularity is expected. The default is 0.
    pub split: Vec<f64>,
    /// For tables, points and values.
    pub max_bytes: usize,
}

impl Default for Options {
    fn default() -> Options {
        Options { atol: 0.0, rtol: RTOL, min_level: 5, max_level: 10, split: vec![0.0], max_bytes: 64 << 20 }
    }
}

/// For series.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SumOptions {
    /// Converged: error <= max(atol, rtol |value|)
    pub atol: f64,
    pub rtol: f64,
    /// Terms added one by one, at most (and up to 64 more); 128 <= max_terms <= 2^51. A finite sum with no more terms than this
    /// is added up and nothing else.
    pub max_terms: u64,
    pub max_bytes: usize,
}

impl Default for SumOptions {
    fn default() -> SumOptions {
        SumOptions { atol: 0.0, rtol: RTOL, max_terms: 1 << 20, max_bytes: 64 << 20 }
    }
}

/// 2^-39 = 1.8e-12, the f64 epsilon to the power 3/4: SciPy's documented default for tanhsinh.
const RTOL: f64 = 1.0 / (1u64 << 39) as f64;

/// The terms of a series.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Signs {
    /// f(a) + f(a + step) + ...
    #[default]
    Plain,
    /// f(a) - f(a + step) + ...: the signs are not in f. For a = -infinity the term at b has the plus, for the whole line
    /// the term at 0.
    Alternating,
}

/// For functions that are asked for one point at a time: `cancel` is asked before each, too.
fn guarded<R>(cancel: &mut dyn FnMut() -> bool, go: impl FnOnce(&dyn Fn() -> Result<(), Stop>, &mut dyn FnMut() -> bool) -> Result<R, Error>) -> Result<R, Error> {
    let (cancel, hit) = (std::cell::RefCell::new(cancel), std::cell::Cell::new(false));
    let ask = || {
        hit.set((cancel.borrow_mut())());
        if hit.get() { Err(Stop) } else { Ok(()) }
    };
    let r = go(&ask, &mut || (cancel.borrow_mut())());
    r.map_err(|e| if hit.get() { Error::Cancelled } else { e })
}

fn each<P, T>(x: &[P], y: &mut [T], f: &mut dyn FnMut(&P) -> T, ask: &dyn Fn() -> Result<(), Stop>) -> Result<(), Stop> {
    for (x, y) in x.iter().zip(y) {
        ask()?;
        *y = f(x);
    }
    Ok(())
}

/// The integral of f from a to b.
pub fn tanhsinh(mut f: impl FnMut(f64) -> f64, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    guarded(cancel, |ask, cancel| tanhsinh_blocks(&mut |x, y| each(x, y, &mut |x| f(*x), ask), a, b, options, cancel))
}

/// The same, f getting many points at once and writing its values into the second argument.
pub fn tanhsinh_blocks(f: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop>, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    quad::kept(options.max_level, options.max_bytes, |tables| quad::real(f, a, b, options, tables, cancel))
}

/// The same for a complex integrand (of a real variable).
pub fn tanhsinh_complex(mut f: impl FnMut(f64) -> Complex, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<Complex>, Error> {
    let r = guarded(cancel, |ask, cancel| {
        let mut one = |p: &At| {
            let v = f(p.x);
            dequad::Complex { re: v.re, im: v.im }
        };
        quad::kept(options.max_level, options.max_bytes, |tables| quad::integral(&mut |x, y| each(x, y, &mut one, ask), a, b, options, dequad::Reach::X, tables, cancel))
    })?;
    Ok(Outcome { value: Complex { re: r.value.re, im: r.value.im }, error: r.error, status: r.plain(options), evaluations: r.evaluations, level: r.level })
}

/// The same for an integrand that needs the distance to the limits: with x alone, whatever happens within the last f64 next to a
/// limit other than 0 is lost, and a singularity there costs half of the digits or more.
pub fn tanhsinh_ends(mut f: impl FnMut(&At) -> f64, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    let r = guarded(cancel, |ask, cancel| {
        quad::kept(options.max_level, options.max_bytes, |tables| quad::integral(&mut |x, y| each(x, y, &mut f, ask), a, b, options, dequad::Reach::Dist, tables, cancel))
    })?;
    Ok(Outcome { value: r.value.re, error: r.error, status: r.plain(options), evaluations: r.evaluations, level: r.level })
}

/// The integral of an f given by its logarithm, and its logarithm. `options.atol` and `options.rtol` are logarithms here
/// (-infinity for 0), and so is `error`.
pub fn tanhsinh_log(mut f: impl FnMut(f64) -> Log, a: f64, b: f64, options: &Options, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<Log>, Error> {
    let (atol, rtol) = (options.atol, options.rtol);
    let (options, shift) = quad::from_logs(options)?;
    let mut one = |p: &At| {
        let v = f(p.x);
        let ln = v.ln_abs - shift;
        quad::scaled(ln, v.sign, 0.0)
    };
    let r = guarded(cancel, |ask, cancel| {
        quad::kept(options.max_level, options.max_bytes, |tables| quad::integral(&mut |x, y| each(x, y, &mut one, ask), a, b, &options, dequad::Reach::X, tables, cancel))
    })?;
    let value = if r.value.re.is_nan() { Log { ln_abs: f64::NAN, sign: f64::NAN } } else { Log { ln_abs: r.ln_abs + shift, sign: r.sign } };
    let error = r.ln_error + shift;
    Ok(Outcome { value, error, status: r.status.told(error, atol.max(rtol + value.ln_abs)), evaluations: r.evaluations, level: r.level })
}

/// The sum of f(a), f(a + step), f(a + 2 step), ..., at the exact a + k step for the f64 a and step, as far as b; b may be infinite, a may be -infinity (then the terms are those at b, b - step, ...), or
/// both (then those at 0, step, -step, ...). See [`Signs`].
///
/// f is called at the f64 next to a + k step, and `error` has an estimate of what that changes, from the differences of the terms added (SPEC.md, "Rounded x_k").
///
/// The number of terms is floor((b - a)/step) + 1 with the quotient in f64; if that was rounded up to a whole number, the last x lies behind b.
///
/// For an infinite series, or one of more than `max_terms` terms, f must be defined for all real x between a and b and vary smoothly
/// between and beyond the terms; with [`Signs::Alternating`] it is asked at the terms only.
pub fn nsum(mut f: impl FnMut(f64) -> f64, a: f64, b: f64, step: f64, signs: Signs, options: &SumOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    guarded(cancel, |ask, cancel| nsum_blocks(&mut |x, y| each(x, y, &mut |x| f(*x), ask), a, b, step, signs, options, cancel))
}

/// The same, f getting many points at once.
pub fn nsum_blocks(f: &mut dyn FnMut(&[f64], &mut [f64]) -> Result<(), Stop>, a: f64, b: f64, step: f64, signs: Signs, options: &SumOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<f64>, Error> {
    quad::kept(series::LEVEL, options.max_bytes, |tables| series::series(&mut |x, y| f(x, y), a, b, step, signs, options, tables, &mut || cancel()))
}

/// The sum of a series whose terms are given by their logarithms, and its logarithm. `options.atol` and `options.rtol` are logarithms here, and so
/// is `error`.
pub fn nsum_log(mut f: impl FnMut(f64) -> Log, a: f64, b: f64, step: f64, signs: Signs, options: &SumOptions, cancel: &mut dyn FnMut() -> bool) -> Result<Outcome<Log>, Error> {
    guarded(cancel, |ask, cancel| quad::kept(series::LEVEL, options.max_bytes, |tables| series::in_logs(&mut |x, y| each(x, y, &mut |x| f(*x), ask), a, b, step, signs, options, tables, cancel)))
}
