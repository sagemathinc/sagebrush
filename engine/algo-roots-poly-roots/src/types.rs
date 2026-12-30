//! Complex numbers, options, results and errors.
use core::ops::{Add, Mul, Neg, Sub};

/// A complex number with binary64 components.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct C64 {
    pub re: f64,
    pub im: f64,
}

impl C64 {
    pub const ZERO: C64 = C64 { re: 0.0, im: 0.0 };
    pub const ONE: C64 = C64 { re: 1.0, im: 0.0 };
    pub const fn new(re: f64, im: f64) -> C64 {
        C64 { re, im }
    }
    pub fn conj(self) -> C64 {
        C64 { re: self.re, im: -self.im }
    }
    /// The modulus, without spurious overflow.
    pub fn abs(self) -> f64 {
        self.re.hypot(self.im)
    }
    /// |re| + |im|.
    pub fn abs1(self) -> f64 {
        self.re.abs() + self.im.abs()
    }
    pub fn is_finite(self) -> bool {
        self.re.is_finite() && self.im.is_finite()
    }
    pub fn is_zero(self) -> bool {
        self.re == 0.0 && self.im == 0.0
    }
    pub fn scale(self, s: f64) -> C64 {
        C64 { re: self.re * s, im: self.im * s }
    }
    /// The quotient by Smith's method (no spurious overflow for operands of moderate size).
    pub fn div(self, d: C64) -> C64 {
        if d.re.abs() >= d.im.abs() {
            let t = d.im / d.re;
            let s = d.re + d.im * t;
            C64::new((self.re + self.im * t) / s, (self.im - self.re * t) / s)
        } else {
            let t = d.re / d.im;
            let s = d.re * t + d.im;
            C64::new((self.re * t + self.im) / s, (self.im * t - self.re) / s)
        }
    }
    /// The principal square root.
    pub fn sqrt(self) -> C64 {
        if self.is_zero() {
            return C64::ZERO;
        }
        let m = self.abs();
        let t = ((self.re.abs() * 0.5) + (m * 0.5)).sqrt();
        if self.re >= 0.0 {
            C64::new(t, self.im * 0.5 / t)
        } else {
            C64::new(self.im.abs() * 0.5 / t, if self.im.is_sign_negative() { -t } else { t })
        }
    }
}
impl Add for C64 {
    type Output = C64;
    fn add(self, o: C64) -> C64 {
        C64 { re: self.re + o.re, im: self.im + o.im }
    }
}
impl Sub for C64 {
    type Output = C64;
    fn sub(self, o: C64) -> C64 {
        C64 { re: self.re - o.re, im: self.im - o.im }
    }
}
impl Mul for C64 {
    type Output = C64;
    fn mul(self, o: C64) -> C64 {
        C64 { re: self.re * o.re - self.im * o.im, im: self.re * o.im + self.im * o.re }
    }
}
impl Neg for C64 {
    type Output = C64;
    fn neg(self) -> C64 {
        C64 { re: -self.re, im: -self.im }
    }
}

/// Polled during long loops; return `true` to stop with [`Error::Cancelled`].
pub type Cancel<'a> = Option<&'a dyn Fn() -> bool>;

pub(crate) fn poll(c: Cancel) -> Result<(), Error> {
    match c {
        Some(f) if f() => Err(Error::Cancelled),
        _ => Ok(()),
    }
}

/// How the starting values are computed.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Method {
    /// Dense up to degree 75, structured above.
    #[default]
    Auto,
    /// Balanced companion matrix and Hessenberg QR, in NumPy's order; O(n^3).
    Dense,
    /// Rotator-factored companion matrix; O(n^2) time, O(n) storage.
    Structured,
    /// Points on the circles of the Newton polygon (what the others fall back to).
    Polygon,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Options {
    pub method: Method,
    /// Refine the eigenvalues (default). Without it they are returned as computed, with the same diagnostics.
    pub polish: bool,
}
impl Default for Options {
    fn default() -> Self {
        Options { method: Method::Auto, polish: true }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Error {
    /// A coefficient is NaN or infinite (its position in the input).
    NonFinite { index: usize },
    /// The matrix of `Method::Dense` would be larger than an address space.
    TooLarge { degree: usize, limit: usize },
    /// A root is larger than binary64 can hold.
    RootOverflow,
    /// The iterations reached their limit.
    NoConvergence,
    /// The caller's `cancel` returned true.
    Cancelled,
}
impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter) -> core::fmt::Result {
        match self {
            Error::NonFinite { index } => write!(f, "coefficient {index} is NaN or infinite"),
            Error::TooLarge { degree, limit } => write!(f, "degree {degree} is above the limit {limit}"),
            Error::RootOverflow => write!(f, "a root is too large for binary64"),
            Error::NoConvergence => write!(f, "the root iterations did not converge"),
            Error::Cancelled => write!(f, "cancelled"),
        }
    }
}
impl std::error::Error for Error {}

/// The roots and what is known about each. All the vectors have the same length. See SPEC.md §1.
#[derive(Clone, Debug, PartialEq)]
pub struct Roots {
    pub roots: Vec<C64>,
    pub radius: Vec<f64>,
    pub cluster: Vec<usize>,
    pub multiplicity: Vec<usize>,
    pub backward_error: Vec<f64>,
    pub condition: Vec<f64>,
    pub set_backward_error: f64,
    /// `None` for the zero polynomial (or no coefficients).
    pub degree: Option<usize>,
    /// Every `backward_error` is at the rounding level (SPEC.md §4). If false, some values are not good roots, but
    /// what is proved still holds: read `radius` and `cluster`.
    pub converged: bool,
    pub method: Method,
    pub polished: bool,
}
impl Roots {
    /// Every imaginary part is zero (NumPy then returns a real array).
    pub fn all_real(&self) -> bool {
        self.roots.iter().all(|r| r.im == 0.0)
    }
    /// The same roots in another order: `order[k]` is the old index of the new k-th. Not a permutation: unchanged.
    pub fn reordered(&self, order: &[usize]) -> Roots {
        let n = self.roots.len();
        let mut seen = vec![false; n];
        let ok = order.len() == n && order.iter().all(|&i| i < n && !core::mem::replace(&mut seen[i], true));
        if !ok {
            return self.clone();
        }
        fn p<T: Copy>(v: &[T], o: &[usize]) -> Vec<T> {
            o.iter().filter_map(|&i| v.get(i).copied()).collect()
        }
        Roots {
            roots: p(&self.roots, order),
            radius: p(&self.radius, order),
            cluster: p(&self.cluster, order),
            multiplicity: p(&self.multiplicity, order),
            backward_error: p(&self.backward_error, order),
            condition: p(&self.condition, order),
            ..self.clone()
        }
    }
}
