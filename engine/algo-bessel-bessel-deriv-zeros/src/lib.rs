//! Derivatives and zeros of Bessel functions, spherical Bessel functions and Riccati-Bessel functions of a real argument.
//! See SPEC.md.
mod debye;
mod deriv;
mod order;
mod scaled;
pub mod scipy;
mod spherical;
mod zeros;

pub use deriv::{derivative, derivative_or_stop, hankel_derivative, hankel_derivative_or_stop};
pub use order::Kind;
pub use spherical::{riccati, spherical, spherical_or_stop};
pub use zeros::{zero, zeros, Function, Zero};

/// Largest |nu|
pub const MAX_ORDER: f64 = 1099511627776.0;
/// Largest order of a derivative
pub const MAX_DERIVATIVE: usize = 1000;
/// Largest degree of a spherical function
pub const MAX_DEGREE: u64 = 1 << 39;
/// Largest index of a zero
pub const MAX_INDEX: u64 = 1 << 40;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Ok,
    /// Beyond the largest double: +-infinity
    Overflow,
    /// Not 0 but below the normal doubles
    Underflow,
    /// The limit from the right at x = 0, +-infinity
    Pole,
    /// Not real, or no limit: NaN
    Domain,
    /// A NaN argument: NaN
    Nan,
    /// An order, degree or derivative beyond the limits of this module: NaN
    TooLarge,
    /// No correct digits: NaN
    NoPrecision,
}

/// A value and an estimate of its absolute error
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Value {
    pub value: f64,
    pub error: f64,
    pub status: Status,
}
impl Value {
    pub(crate) fn nan(status: Status) -> Value {
        Value { value: f64::NAN, error: f64::NAN, status }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex {
    pub re: Value,
    pub im: Value,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Error {
    /// A negative or NaN order, or the index 0
    Argument,
    /// Beyond a limit of this module
    TooLarge,
    /// `stop` returned true
    Cancelled,
    /// The zero could not be enclosed
    NoConvergence,
    /// No memory for a list
    OutOfMemory,
}
impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Error::Argument => "argument out of range",
            Error::TooLarge => "too large for this function",
            Error::Cancelled => "cancelled",
            Error::NoConvergence => "no convergence",
            Error::OutOfMemory => "no memory for the list",
        })
    }
}
impl std::error::Error for Error {}

/// `f` with a `stop` that stays true once it was: what `f` then returns is worthless, and the call ends with `Error::Cancelled`
pub(crate) fn unless_stopped<R>(stop: &dyn Fn() -> bool, f: impl FnOnce(&dyn Fn() -> bool) -> R) -> Result<R, Error> {
    let stopped = std::cell::Cell::new(false);
    let r = f(&|| {
        stopped.set(stopped.get() || stop());
        stopped.get()
    });
    if stopped.get() { Err(Error::Cancelled) } else { Ok(r) }
}

/// An empty list with room for n
pub(crate) fn list<R>(n: usize) -> Result<Vec<R>, Error> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| Error::OutOfMemory)?;
    Ok(v)
}

/// To a double
pub(crate) fn finish(v: scaled::T) -> Value {
    let value = v.to_f64();
    if v.m.is_nan() {
        return Value::nan(Status::NoPrecision);
    }
    if value.is_infinite() {
        return Value { value, error: f64::INFINITY, status: Status::Overflow };
    }
    let error = scaled::ldexp(v.err, v.e) + 5e-324;
    let small = value.abs() < f64::MIN_POSITIVE && error < f64::MIN_POSITIVE && (v.m != 0.0 || v.err != 0.0);
    Value { value, error, status: if small { Status::Underflow } else { Status::Ok } }
}
