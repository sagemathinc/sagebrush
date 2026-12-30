//! Complex numbers, the scalar trait of the steppers, the error type.

use std::ops::{Add, Mul, Neg, Sub};

/// A complex number in double precision.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

/// Shorthand for [`C64`].
pub const fn c64(re: f64, im: f64) -> C64 {
    C64 { re, im }
}

impl Add for C64 {
    type Output = C64;
    #[inline]
    fn add(self, o: C64) -> C64 {
        c64(self.re + o.re, self.im + o.im)
    }
}
impl Sub for C64 {
    type Output = C64;
    #[inline]
    fn sub(self, o: C64) -> C64 {
        c64(self.re - o.re, self.im - o.im)
    }
}
impl Mul for C64 {
    type Output = C64;
    #[inline]
    fn mul(self, o: C64) -> C64 {
        c64(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
}
impl Neg for C64 {
    type Output = C64;
    #[inline]
    fn neg(self) -> C64 {
        c64(-self.re, -self.im)
    }
}

impl C64 {
    pub fn conj(self) -> C64 {
        c64(self.re, -self.im)
    }
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    /// self / d. The quotient is formed by the larger part of `d`, so |d|^2 is never formed; operands near the
    /// largest numbers are quartered first, so no sum of two products overflows. d = 0 gives non-finite values.
    pub fn div(self, d: C64) -> C64 {
        const BIG: f64 = f64::MAX / 4.0;
        let quarter = |z: C64| if z.re.abs().max(z.im.abs()) > BIG { (z.times(0.25), 4.0) } else { (z, 1.0) };
        let ((a, up), (d, down)) = (quarter(self), quarter(d));
        if (up, down) != (1.0, 1.0) && a.is_finite() && d.is_finite() {
            return a.div(d).times(up / down);
        }
        if d.im == 0.0 {
            return c64(self.re / d.re, self.im / d.re);
        }
        if d.re.abs() >= d.im.abs() {
            let r = d.im / d.re;
            let q = d.re + d.im * r;
            c64((self.re + self.im * r) / q, (self.im - self.re * r) / q)
        } else {
            let r = d.re / d.im;
            let q = d.re * r + d.im;
            c64((self.re * r + self.im) / q, (self.im * r - self.re) / q)
        }
    }
}

/// What the steppers need of a number: real or complex.
pub trait Scalar: Copy + Add<Output = Self> + Sub<Output = Self> + 'static {
    const ZERO: Self;
    fn times(self, r: f64) -> Self;
    fn modulus(self) -> f64;
    fn finite(self) -> bool;
}
impl Scalar for f64 {
    const ZERO: f64 = 0.0;
    #[inline]
    fn times(self, r: f64) -> f64 {
        self * r
    }
    fn modulus(self) -> f64 {
        self.abs()
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
}
impl Scalar for C64 {
    const ZERO: C64 = c64(0.0, 0.0);
    #[inline]
    fn times(self, r: f64) -> C64 {
        c64(self.re * r, self.im * r)
    }
    fn modulus(self) -> f64 {
        self.abs()
    }
    fn finite(self) -> bool {
        self.is_finite()
    }
}

/// y += r x
pub(crate) fn axpy<S: Scalar>(r: f64, x: &[S], y: &mut [S]) {
    if r != 0.0 {
        for (a, &b) in y.iter_mut().zip(x) {
            *a = *a + b.times(r);
        }
    }
}

/// The 2-norm, scaled so that it neither overflows nor underflows before its value does.
pub(crate) fn norm2<S: Scalar>(x: &[S]) -> f64 {
    let m = x.iter().fold(0.0f64, |m, v| if v.finite() { m.max(v.modulus()) } else { f64::INFINITY });
    if m == 0.0 || !m.is_finite() {
        return m;
    }
    // dividing (not multiplying by 1/m) stays right for subnormal m
    m * x.iter().map(|v| (v.modulus() / m).powi(2)).sum::<f64>().sqrt()
}

pub(crate) fn all_finite<S: Scalar>(x: &[S]) -> bool {
    x.iter().all(|v| v.finite())
}

/// Every way a call can fail. Nothing here panics.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Error {
    /// an argument is outside its documented range (the text says which)
    BadInput(&'static str),
    /// an array would exceed [`MAX_ELEMENTS`]
    TooLarge,
    /// a coefficient e^{hL}, phi_k(hL) overflows (L has an eigenvalue of large positive real part, or h L does), or a
    /// result computed from finite numbers does
    Overflow,
    /// the solution, or a product with L, left the finite numbers in the step that started at `t` (blow-up or instability);
    /// from [`crate::phi_action`]: a product wasn't finite, `t` in [0, 1] is the part of `tau` that was done
    NonFinite { t: f64 },
    /// I - c h L is exactly singular (implicit-explicit methods)
    Singular,
    /// the adaptive step fell to rounding level at `t`
    StepTooSmall { t: f64 },
    /// more than `max_steps` steps are needed; the adaptive integrator stopped at `t`
    TooManySteps { t: f64 },
    /// the Krylov approximation didn't reach its tolerance within its limits, or rounding in
    /// the products with L alone may exceed it
    Krylov,
    /// an implicit method was asked of a linear part that has no solver ([`crate::WithSolver`] adds one)
    NeedSolver,
    /// the cancel callback returned true
    Cancelled,
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}
impl std::error::Error for Error {}

/// The most f64 values one array can have: no allocation may exceed `isize::MAX` bytes (2^28 - 1 values where a pointer
/// has 32 bits). Whether the memory for a call is there is the caller's to know.
pub const MAX_ELEMENTS: usize = isize::MAX as usize / 8;

/// The length of an array, a product of sizes; refuses one above [`MAX_ELEMENTS`].
pub(crate) fn check_size(parts: &[usize]) -> Result<usize, Error> {
    let mut p = 1usize;
    for &q in parts {
        p = p.checked_mul(q).ok_or(Error::TooLarge)?;
    }
    if p > MAX_ELEMENTS {
        return Err(Error::TooLarge);
    }
    Ok(p)
}

/// A cancel callback: return true to stop. It is asked once per step and per Krylov vector, and within
/// long matrix products, factorizations and transforms.
pub type Cancel<'a> = Option<&'a dyn Fn() -> bool>;

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    match c {
        Some(f) if f() => Err(Error::Cancelled),
        _ => Ok(()),
    }
}
